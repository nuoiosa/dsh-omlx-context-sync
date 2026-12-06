# Development guide

Internal guide for maintaining or extending this bundle. User-facing docs:
`README.md`.

## What this is

A DeepSeek Harness (DSH) bundle plugin that keeps the `contextWindow` of
configured oMLX provider models equal to the `max_model_len` the local oMLX
server reports in `GET /v1/models`. It checks at request time (no polling
daemon) and fixes the profile config through the official config-editor API.

## File map

| File | Role |
| --- | --- |
| `index.js` | The plugin (zero-import ESM; `apply` + `inject`) |
| `cordis.patch.yml` | Bundle patch: inserts the plugin row into the profile with its config |
| `package.json` | Package manifest; `dsh.bundle.patch` points at the patch file |
| `README.md` | User-facing behavior/config/limitations (also the GUI detail page) |
| `locale/en.json`, `locale/ru.json` | Display names |
| `icon.svg` | Plugin icon |

## How it plugs into DSH

A DSH profile composes an empty root `cordis.yml`, then every installed
bundle layer, then the user patch layer (`~/.dsh/profiles/<profile>/cordis.patch.yml`).
This bundle's `cordis.patch.yml` inserts one row:

```yaml
- insert:
    - id: omlx-context-sync
      name: '@local/omlx-context-sync'
      config:
        providerId: omlx
        entryId: llm-pi-ai
```

The row's `config` reaches `apply(ctx, config)` verbatim.

## Plugin design (v5)

- **Triggers, not polling.** Two Cordis waterfall hooks:
  - `agent/pre-step` — fires before a step's call is prepared, so the request
    that follows an oMLX change already resolves the corrected window. The
    payload carries `modelSelection.provider`; only matching routes sync.
  - `llm/stream` — catch-all for oMLX calls outside agent steps (e.g.
    compaction). Registered with `{ global: true }` so the context filter
    cannot exclude it.
  Both share one in-flight check and skip when a check completed <2s ago
  (<5s after an error).
- **Detection reads disk, not memory.** `configEditor.configuration()`
  re-reads the profile directory and returns each addressable row's own patch
  config as `override`. The Loader's in-memory `entry.options.config` can be
  stale after external file edits — never compare against it.
- **Writes go through `configEditor.edit(entry, change)`.** It re-reconciles
  the Loader from disk, validates, file-locks, writes atomically, restarts
  only the provider fiber, and rolls back on failure. The `change` callback
  receives fresh `current`; derive the new config inside it (never outside).
- **Entry-replacement retry.** If a concurrent disk edit lands between
  fetching the row and `edit()`, the internal reconcile can replace entry
  objects and `edit()` throws (`no longer available` / `changed during
  reload` / `no longer active`). Re-fetch via `configuration()` and retry
  once.
- **Never break the request.** Every check runs inside try/catch; failures
  log a warning and the request proceeds with the current value.

## Constraints you must not break

1. **Zero imports.** A linked local bundle resolves from the workspace
   realpath, which has no `node_modules` with `@deepseek-ai/*`. Everything
   runs on injected services (`configEditor`, `llm`) and globals
   (`fetch`, dynamic `import('node:fs')` for the debug file only). Adding a
   package import will fail at load with `MODULE_NOT_FOUND`.
2. **Code and bundle-config changes need an app restart.** The module loader
   caches module jobs by URL, and HMR does not hot-reload linked bundle code.
   After editing `index.js` or `cordis.patch.yml`: restart DSH.
3. **No Config schema export.** Declaring `export const Config` would require
   importing schemastery (see rule 1). Config fields are applied defensively
   in code (`DEFAULTS` + spread).
4. **oMLX is the source of truth.** A manual `contextWindow` that differs
   from `max_model_len` is overwritten on the next matching request. That is
   intentional; document any change.

## Key DSH facts relied on (source pointers)

- Adapter re-reads profile facts per request — config changes reach the next
  request without restart (`dsh-llm-pi-ai/src/index.ts`, `adapter.ts`
  "each operation reads the current profiles").
- `contextWindow` resolution: `entry.contextWindow ?? base ?? 1_000_000`
  (`dsh-llm-pi-ai/src/catalog.ts`).
- `configEditor` service: `entries()`, `configuration()`, `edit()`
  (`dsh-config-editor/src/index.ts`).
- `agent/pre-step` payload `{ messages, turn, step, signal, modelSelection }`
  (`dsh-agent-loop/src/agent.ts` `preStep()`); request/context is logged from
  the prepared call afterwards, so pre-step sync fixes the same request.
- `llm/stream` waterfall (`dsh-llm/src/index.ts`); listener patterns in
  `dsh-session-checkpoint-policy` and `dsh-session-title`.
- Event delivery: hooks are filtered by `hook.global || !filter || ...`
  (`cordis/src/events.ts`); `global: true` bypasses scope filters.

## Development workflow

1. Edit files here (the profile links this directory:
   `~/.dsh/profiles/<profile>/node_modules/@local/omlx-context-sync`).
2. Restart DSH.
3. Verify:
   - `/tmp/omlx-context-sync-debug.json` — last check: `build`, `trigger`
     (`pre-step`/`stream`), `stage` (`in-sync`/`edited`/`error`/`no-row`/...),
     `diskModels`, `listings`, `changes`.
   - Session log: `request/context` entries show the `contextWindow` the
     adapter actually resolved per request.
4. Control test: set a wrong `contextWindow` in the profile patch file, send
   a message to the oMLX model, confirm the file is corrected and the request
   resolves the corrected value.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Debug file missing / old `build` | Code changed without restart, or plugin row disabled/errored |
| `stage: no-row` | `entryId` wrong, or the pi-ai row is not addressable in the profile |
| `stage: no-provider` | Provider config not in the profile patch row (`override` empty) |
| `stage: error` with fetch failure | oMLX unreachable; requests proceed with current values |
| `stage: edited` but value reverts | Another writer (GUI/user) overwrote; check who edited |
| Sync works but GUI shows old window | GUI reads per request; check `request/context` log value |

## Publishing & installing for others

- **Git (recommended for sharing):** published at
  `https://github.com/nuoiosa/dsh-omlx-context-sync`. Others install with the
  bundle installer using a git spec: `github:nuoiosa/dsh-omlx-context-sync`
  (also accepts `git+https://...`, `git+ssh://...`, GitLab/Bitbucket
  shorthand). The plugin manager clones it with pnpm and applies
  `dsh.bundle.patch`.
- **npm registry:** rename the package to an unscoped (or owned-scoped) name,
  bump `version`, `npm publish`, then others install by package spec. Keep
  `files` in `package.json` accurate.
- **Official DSH catalog:** submit upstream to the DeepSeek Harness project
  for inclusion in the official bundle catalog.
- After any rename/re-publish, existing installs must be reinstalled (the row
  references the package name).

## Known limitations

- Request-time only: while no request is sent, a changed oMLX limit is not
  reflected until the next request.
- Only the pi-ai provider row named by `entryId` is supported.
- Models missing from the oMLX listing keep their configured value; new
  models are never added.
- oMLX reloads the model when `max_model_len` changes; requests during the
  reload get HTTP 409 from the server (not a plugin failure).