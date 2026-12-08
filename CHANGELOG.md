# Changelog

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
