# GeoFS ATC Desk 4.28.3

**GeoFS Beta 4.0 · userscript 4.28.3 · AI Worker 4.28.5**

> GeoFS role-play only. All ATC messages, handoffs and radio tuning are in-simulator functions.

## Package contents

- `GeoFS_ATC_Desk_v4.28.3.user.js` — Tampermonkey userscript.
- `ai-worker/worker.mjs` — Cloudflare AI Worker, build 4.28.5.
- `tests/userscript-static.test.mjs` — client behavior and handoff validation checks.
- `tests/frequency-parser.test.mjs` — one-frequency-per-service and alias tests.
- `tests/worker-simulation-atc.test.mjs` — Worker regression tests, including bidirectional handoffs.
- `AI_ATC_SETUP_v4.28.3.md` — installation and verification instructions.
- `CHANGELOG_4.28.3.md` — release notes.

## Main changes

- Exactly one canonical published frequency per normalized ATC service.
- Director remains separate from Approach and Departure.
- Flexible Tower role-play with deterministic aircraft-state checks and concise radio replies.
- More cooperative AI responses without exposing internal diagnostics.
- Automatic frequency handoffs: when the AI directs the pilot to another listed service, the Worker returns a structured destination and the userscript changes native COM1, then refreshes the AI station context.
- No frequency is invented. Handoffs to services absent from the airport frequency directory do not tune the radio.

## Install

Update the Cloudflare Worker and replace the old Tampermonkey script with `GeoFS_ATC_Desk_v4.28.3.user.js`. No new secret, binding or Durable Object migration is required.

## Local verification

Run with Node.js 20+:

```bash
node --check GeoFS_ATC_Desk_v4.28.3.user.js
node --check ai-worker/worker.mjs
node tests/userscript-static.test.mjs
node tests/frequency-parser.test.mjs
node tests/worker-simulation-atc.test.mjs
```

The tests use mocked model responses. A live COM1 handoff test still requires GeoFS Beta 4.0.