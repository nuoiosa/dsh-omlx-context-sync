/**
 * oMLX context sync — request-time trigger.
 *
 * Keeps the `contextWindow` of the models configured for the oMLX provider in
 * line with what the local oMLX server actually serves. Instead of polling on
 * an interval, the sync runs when a request is about to be sent:
 *
 * - `agent/pre-step` (waterfall) fires before a step's call is prepared, so
 *   the very request that follows an oMLX change already resolves the
 *   corrected window — no one-request lag.
 * - `llm/stream` (waterfall) is the catch-all for oMLX calls made outside
 *   agent steps (e.g. compaction); both triggers share one in-flight check
 *   and skip when a check just completed.
 *
 * Detection reads the profile patch file from disk through the config editor's
 * `configuration()` view (fresh, independent of Loader in-memory state);
 * updates go through `edit()`, which re-reconciles from disk, validates,
 * writes atomically, and restarts only the provider fiber. Models missing
 * from the listing are never touched, and no model is added. Reported
 * `max_model_len` values outside [minContextWindow, maxContextWindow] never
 * reach the profile (sanity guard).
 *
 * Zero imports by design: a linked local bundle must not rely on resolving
 * @deepseek-ai packages from the workspace, so everything here runs on
 * injected services (configEditor) and Node globals (fetch).
 *
 * v6: diagnostics are opt-in — set `debug: true` in the row config to write
 * per-check diagnostics to /tmp/omlx-context-sync-debug.json.
 */

const DEFAULTS = {
  /** Profile patch row whose config holds the provider (the pi-ai provider plugin). */
  entryId: 'llm-pi-ai',
  /** Provider key inside that row's `providers` map; also the request route filter. */
  providerId: 'omlx',
  /** Milliseconds before a listing request is abandoned (localhost: generous). */
  requestTimeoutMs: 2000,
  /** Write per-check diagnostics to /tmp/omlx-context-sync-debug.json. */
  debug: false,
  /** Sanity guard: reported max_model_len below this is ignored. */
  minContextWindow: 1024,
  /** Sanity guard: reported max_model_len above this is ignored. */
  maxContextWindow: 8000000,
}

const DEBUG_FILE = '/tmp/omlx-context-sync-debug.json'

export const inject = ['configEditor', 'llm']

async function writeDebug(payload) {
  try {
    const fs = await import('node:fs')
    fs.writeFileSync(DEBUG_FILE, JSON.stringify({ ...payload, time: new Date().toISOString() }, null, 2))
  } catch {
    /* diagnostics are best-effort */
  }
}

function log(ctx, level, message) {
  try {
    const text = 'omlx-context-sync: ' + message
    if (level === 'info') ctx.logger?.info?.(text)
    else if (level === 'warn') ctx.logger?.warn?.(text)
    else ctx.logger?.debug?.(text)
  } catch {
    /* logging is best-effort */
  }
}

async function fetchListings(baseURL, timeoutMs, minContext, maxContext, warn) {
  const url = String(baseURL).replace(/\/+$/, '') + '/models'
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error('listing request failed with HTTP ' + response.status)
  const body = await response.json()
  const rows = Array.isArray(body?.data) ? body.data : []
  const listings = new Map()
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || row.id.length === 0) continue
    const length = row.max_model_len
    if (!Number.isInteger(length) || length <= 0) continue
    if (length < minContext || length > maxContext) {
      // Implausible values never reach the profile; the model keeps its
      // configured window until the server reports a sane one.
      warn(`guard:${row.id}`, `ignoring implausible max_model_len ${length} for model "${row.id}" (allowed ${minContext}..${maxContext})`)
      continue
    }
    listings.set(row.id, length)
  }
  return listings
}

export function apply(ctx, config) {
  const cfg = { ...DEFAULTS, ...(config && typeof config === 'object' ? config : {}) }
  /** Concurrent triggers share one in-flight check. */
  let inflight
  let checks = 0
  /** Timestamp of the last completed check; errors back off longer. */
  let lastDone = 0
  let lastErrored = false
  /** Diagnostics are opt-in (debug defaults to false). */
  const debugWrite = cfg.debug === true ? writeDebug : async () => {}
  /** Misconfiguration warnings fire once per key until a check succeeds. */
  const warned = new Set()
  const warnOnce = (key, message) => {
    if (warned.has(key)) return
    warned.add(key)
    log(ctx, 'warn', message)
  }

  void debugWrite({ stage: 'apply', cfg, build: 'v6' })

  const shouldSkip = () => Date.now() - lastDone < (lastErrored ? 5000 : 2000)

  const runSync = async (trigger) => {
    checks += 1
    const diag = { stage: 'check', check: checks, build: 'v6', trigger, cfg }
    let errored = false
    try {
      const editor = ctx.get('configEditor')
      if (editor === undefined) {
        await debugWrite({ ...diag, stage: 'no-editor' })
        return
      }
      // Disk-fresh view: configuration() re-reads the profile directory and
      // returns each addressable row's own patch config as `override`.
      const rows = editor.configuration()
      const row = rows.find(candidate => candidate.entry?.options?.id === cfg.entryId)
      if (row === undefined) {
        const rowIds = rows.map(candidate => candidate.entry?.options?.id).filter(Boolean)
        await debugWrite({ ...diag, stage: 'no-row', rowIds })
        warnOnce('no-row', `profile row "${cfg.entryId}" not found — check the entryId config (available rows: ${rowIds.slice(0, 8).join(', ') || 'none'})`)
        return
      }
      const provider = row.override?.providers?.[cfg.providerId]
      if (provider === undefined || !Array.isArray(provider.models)) {
        await debugWrite({ ...diag, stage: 'no-provider', overrideKeys: Object.keys(row.override ?? {}) })
        warnOnce('no-provider', `row "${cfg.entryId}" has no providers["${cfg.providerId}"].models — check the providerId/entryId config`)
        return
      }
      diag.diskModels = provider.models.map(model => ({ id: model?.id, contextWindow: model?.contextWindow }))
      const baseURL = provider.baseURL ?? provider.baseUrl
      if (typeof baseURL !== 'string' || baseURL.length === 0) {
        await debugWrite({ ...diag, stage: 'no-baseurl' })
        warnOnce('no-baseurl', `provider "${cfg.providerId}" has no baseURL — cannot fetch the model listing`)
        return
      }
      diag.baseURL = baseURL
      const listings = await fetchListings(baseURL, cfg.requestTimeoutMs, cfg.minContextWindow, cfg.maxContextWindow, warnOnce)
      diag.listings = Object.fromEntries(listings)
      const changes = []
      for (const model of provider.models) {
        if (!model || typeof model !== 'object') continue
        const reported = listings.get(model.id)
        if (reported !== undefined && reported !== model.contextWindow) {
          changes.push(`${model.id}: ${model.contextWindow ?? 'unset'} -> ${reported}`)
        }
      }
      diag.changes = changes
      if (changes.length === 0) {
        warned.clear()
        await debugWrite({ ...diag, stage: 'in-sync' })
        return
      }
      const change = (current) => {
        const freshProvider = current?.providers?.[cfg.providerId]
        if (freshProvider === undefined || !Array.isArray(freshProvider.models)) return current
        const models = freshProvider.models.map((model) => {
          const reported = model && typeof model === 'object' ? listings.get(model.id) : undefined
          return reported === undefined ? model : { ...model, contextWindow: reported }
        })
        return {
          ...current,
          providers: {
            ...current.providers,
            [cfg.providerId]: { ...freshProvider, models },
          },
        }
      }
      try {
        await editor.edit(row.entry, change)
      } catch (firstError) {
        // edit() reconciles the Loader from disk before reading `current`; if
        // that reconcile replaced entry objects (e.g. a concurrent file edit
        // landed in between), the entry we hold is stale and edit() throws.
        // Re-fetch the row and retry once — the retry's reconcile is then a
        // no-op, so the fresh entry stays valid through the write.
        const message = firstError instanceof Error ? firstError.message : String(firstError)
        if (!/no longer available|changed during reload|no longer active/.test(message)) throw firstError
        diag.retry = message
        const rows2 = editor.configuration()
        const row2 = rows2.find(candidate => candidate.entry?.options?.id === cfg.entryId)
        if (row2 === undefined) throw firstError
        await editor.edit(row2.entry, change)
      }
      diag.stage = 'edited'
      warned.clear()
      await debugWrite(diag)
      log(ctx, 'info', `updated context window(s): ${changes.join('; ')}`)
    } catch (error) {
      errored = true
      diag.stage = 'error'
      diag.error = error instanceof Error ? `${error.message}\n${(error.stack ?? '').slice(0, 600)}` : String(error)
      await debugWrite(diag)
      log(ctx, 'warn', `sync failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      lastDone = Date.now()
      lastErrored = errored
    }
  }

  const syncOnce = (trigger) => {
    if (inflight !== undefined) return inflight
    inflight = runSync(trigger).finally(() => { inflight = undefined })
    return inflight
  }

  // Same-request fix: agent steps check before their call is prepared, so the
  // step following an oMLX change already resolves the corrected window.
  // The check never breaks the step: errors are contained inside runSync.
  ctx.on('agent/pre-step', async (payload, next) => {
    if (payload?.modelSelection?.provider === cfg.providerId && !shouldSkip()) {
      try {
        await syncOnce('pre-step')
      } catch {
        /* never break the step because of a sync problem */
      }
    }
    return next()
  })

  // Catch-all for oMLX calls outside agent steps (e.g. compaction). Skips
  // when a check just completed (the pre-step trigger already covered it).
  ctx.on('llm/stream', (options, next) => {
    if (options?.provider !== cfg.providerId || shouldSkip()) return next()
    return (async function* () {
      try {
        await syncOnce('stream')
      } catch {
        /* never break the stream because of a sync problem */
      }
      yield* next()
    })()
  }, { global: true })
}
