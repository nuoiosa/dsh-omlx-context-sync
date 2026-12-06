# oMLX context sync

Keeps the `contextWindow` of the models configured for the oMLX provider in
line with what the local oMLX server actually serves.

## Why

oMLX reports each model's capacity as `max_model_len` in `GET /v1/models`.
DSH does not read that field: a configured model without an explicit
`contextWindow` falls back to the default 1,000,000 tokens, which can be far
larger than the real window (for example 300,000). This plugin checks the
listing right before each request and rewrites the provider config whenever
the values diverge, so compaction and overflow detection use the real window.

## Behavior

- **Request-time trigger, no polling daemon.** Two waterfall hooks fire for
  requests routed to the configured provider:
  - `agent/pre-step` runs before a step's call is prepared, so the very
    request that follows an oMLX change already resolves the corrected
    window — no one-request lag.
  - `llm/stream` is the catch-all for oMLX calls outside agent steps (e.g.
    compaction).
  Both triggers share one in-flight check (concurrent callers wait for it) and
  skip when a check completed within the last 2 seconds (5 after an error).
  Non-matching providers pass through untouched.
- The check fetches `GET {provider baseURL}/models`, compares the listing with
  the on-disk profile patch config (read through the config editor's
  `configuration()` view, so manual file edits are noticed even when the
  loader's in-memory state is stale), and rewrites divergent `contextWindow`
  values through `configEditor.edit` — validated, file-locked, atomic.
- A check adds roughly one localhost listing fetch plus one profile-directory
  read to the start of each matching request (single-digit milliseconds
  normally); the edit path runs only when values actually diverge.
- Updates only models already listed in the provider config and present in the
  oMLX listing with a positive-integer `max_model_len`. Never adds models,
  never touches models missing from the listing, never edits any other field.
- If the edit's internal reconcile replaced the entry (a concurrent file
  edit), the row is re-fetched and the write retried once.
- If oMLX is unreachable or the config shape is unexpected, the check logs a
  warning and the request proceeds with the current value.
- While no request is sent, nothing syncs: a changed oMLX limit becomes
  visible in DSH with the next request.
- Debug build: each check writes diagnostics to
  `/tmp/omlx-context-sync-debug.json` (stage, trigger, disk values, listings,
  changes, errors). Remove the `writeDebug` calls for a quiet build.

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `entryId` | `llm-pi-ai` | Profile patch row that holds the provider config |
| `providerId` | `omlx` | Provider key inside that row; also the request route filter |
| `requestTimeoutMs` | `2000` | Listing request timeout |

## Limitations

- oMLX is the source of truth: a manually chosen `contextWindow` that
  differs from the server's `max_model_len` is overwritten on the next
  matching request.
- The plugin declares no Config schema, so its fields are applied
  defensively in code rather than validated at activation.
- Only the pi-ai provider plugin row is supported (the row that materializes
  `providers` entries).