# GeoFS ATC Desk 4.28.2

**GeoFS Beta 4.0 · userscript 4.28.2 · Worker 4.28.4 · one frequency per service**

> GeoFS role-play only. All clearances, vectors, frequencies, runway checks and traffic advisories in this package are fictional game outputs and have no real-world validity.

## Package contents

- `GeoFS_ATC_Desk_v4.28.2.user.js` — Tampermonkey userscript.
- `ai-worker/worker.mjs` — Cloudflare Worker (build 4.28.4).
- `ai-worker/wrangler.toml` — existing Worker bindings and limits.
- `tests/userscript-static.test.mjs` — static client checks.
- `tests/frequency-parser.test.mjs` — one-frequency-per-service and alias tests.
- `tests/worker-simulation-atc.test.mjs` — Worker regression tests.
- `AI_ATC_SETUP_v4.28.2.md` — installation and verification instructions.
- `CHANGELOG_4.28.2.md` — release notes.

## Main changes

- Exactly one canonical published frequency per normalized service is shown for each airport.
- `DIR` is mapped to a distinct `DIRECTOR` service.
- Tower treats missing multiplayer data or runway geometry as an internal uncertainty, not a radio-script disclosure. Positive runway-surface occupancy still blocks the operation; nearby traffic may produce a brief caution.
- Tower recognizes departure-clearance wording as a takeoff request and refuses it while the aircraft is airborne.
- The AI uses a more cooperative role-play tone: it reuses known context, avoids unnecessary follow-up questions and prefers useful game guidance over blunt refusals.
- Worker health and request responses include `workerBuild` so outdated Cloudflare deployments can be identified.
- AI, panel, human-position priority, conversation memory and Worker request flow remain intact.

## Install

Replace `ai-worker/worker.mjs` in the connected GitHub repository and deploy the Cloudflare Worker. Then replace the Tampermonkey script with `GeoFS_ATC_Desk_v4.28.2.user.js` and reload GeoFS Beta 4.0. No new secret, binding or Durable Object migration is required.

## Local verification

Run with Node.js 20+:

```bash
node --check GeoFS_ATC_Desk_v4.28.2.user.js
node --check ai-worker/worker.mjs
node tests/userscript-static.test.mjs
node tests/frequency-parser.test.mjs
node tests/worker-simulation-atc.test.mjs
```

These are local regression tests, not a live GeoFS/Cloudflare end-to-end certification.