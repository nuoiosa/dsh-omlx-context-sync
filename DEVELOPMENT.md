# Development guide

Maintainer guide. The code is the spec — read `index.js` and its header
comments for behavior. This file only records what the code cannot tell you.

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

## DSH facts relied on (not derivable from this repo)

- The pi-ai adapter re-reads profile facts per request, so config edits reach
  the next request without a restart (`dsh-llm-pi-ai` adapter). `contextWindow`
  falls back to `base ?? 1_000_000` when unset (`dsh-llm-pi-ai` catalog).
- `agent/pre-step` fires before the call is prepared and the request is logged
  only afterwards — which is why syncing in pre-step fixes the *same* request.
- Hook delivery: `{ global: true }` bypasses context filters in Cordis event
  dispatch; without it the `llm/stream` listener could be excluded.

## Pitfalls

- **Never compare against `entry.options.config`** (Loader memory) — it goes
  stale after external file edits. Use `configEditor.configuration()`, which
  re-reads from disk.
- **Derive config inside the `edit()` change callback**, never outside: the
  callback receives the freshly reconciled `current`.

## Workflow

1. Edit files here (the profile links this directory via
   `~/.dsh/profiles/<profile>/node_modules/@local/omlx-context-sync`).
2. Restart DSH.
3. Verify: `omlx-context-sync:` lines in the session log, or with
   `debug: true` the `/tmp/omlx-context-sync-debug.json` snapshot (`build`,
   `trigger`, `stage`, `diskModels`, `listings`, `changes`). `request/context`
   log entries show the window the adapter actually resolved.
4. Control test: set a wrong `contextWindow` in the profile patch file, send
   a message to the oMLX model, confirm the file is corrected and the request
   resolves the corrected value.

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Debug file missing / old `build` | Expected with `debug: false` (default); otherwise code changed without restart, or the row is disabled/errored |
| `stage: edited` but value reverts | Another writer (GUI/user) overwrote; check who edited |
| Sync works but GUI shows old window | GUI reads per request; check the `request/context` log value |
| HTTP 409 from oMLX right after a limit change | oMLX reloads the model when `max_model_len` changes; not a plugin failure |

Warning texts themselves are actionable (they name the missing row/provider or
list available rows) — read the session log first.

## Publishing

Published at `https://github.com/nuoiosa/dsh-omlx-context-sync` (git spec
`github:nuoiosa/dsh-omlx-context-sync`) and on npm as
`@nuoiosa/dsh-omlx-context-sync`. Release flow: bump version + CHANGELOG,
commit, tag, push, `npm publish`. See `LINKS.md` for the full link index.
After any rename/re-publish, existing installs must be reinstalled (the row
references the package name).