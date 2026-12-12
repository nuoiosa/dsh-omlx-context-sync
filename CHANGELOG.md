# Changelog

## v1.2.0 — 2026-12-12

- Published to npm as `@nuoiosa/dsh-omlx-context-sync` (package and bundle
  patch row renamed from `@local/omlx-context-sync`; installs that reference
  the old name must reinstall).
- README install sections now include the npm spec next to the git spec.

## v1.1.1 — 2026-12-12

- Code-hygiene refactor: the check loop is split into three focused pieces —
  `resolveTarget` (locate the profile row and provider), `computeChanges`
  (pure diff between configured models and the server listing), and
  `applyWindowChanges` (write through `edit()`). No behavior change.
- The entry-replacement retry no longer depends on DSH error wording: any
  `edit()` failure now retries once with a re-fetched row, since the change
  callback re-derives from disk and is idempotent.
- Skip and backoff windows are now config: `skipWindowMs` (default 2000) and
  `errorBackoffMs` (default 5000) replace the previous hard-coded values.

## v1.1.0 — 2026-12-08

- Diagnostics are now opt-in: new `debug` config field (default `false`)
  controls the per-check `/tmp/omlx-context-sync-debug.json` file.
- Sanity guard: reported `max_model_len` values outside
  `minContextWindow`..`maxContextWindow` (default 1024..8000000) are ignored
  with a one-time warning instead of being written to the profile.
- Misconfiguration now logs a one-time actionable warning (missing profile
  row, missing provider models, missing baseURL) instead of failing silently.
- Added CHANGELOG, Discover detail page (`docs/DETAIL.md` + preview image),
  and the awesome-list badge in the README.
- Locale descriptions updated: the plugin checks at request time, it does
  not poll on an interval.

## v1.0.0 — 2026-12-06

- Initial release: request-time `contextWindow` sync for configured oMLX
  provider models, driven by `agent/pre-step` and `llm/stream` waterfall
  hooks with a small debounce and in-flight dedup.
