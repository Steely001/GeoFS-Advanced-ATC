# GeoFS ATC Desk 4.30.0

**GeoFS Beta 4.0 · userscript 4.30.0 · AI Worker 4.30.0**

This release adds proactive, automatic Approach vector updates.

## What changes

When a pilot asks Approach for vectors and the runway can be identified from the current request or recent conversation, the Worker returns an immediate vector and a chart-validated sequence of two or three later vectors. The simulator-side userscript stores the schedule and monitors the aircraft's distance from the exact charted runway threshold. Each follow-on message is delivered automatically at its trigger distance through the existing private panel/radio channel. The scheduled updates do not make additional Gemini requests.

A sequence is bounded to a single pilot, airport, Approach frequency and charted runway. It is cancelled when COM1 changes, a human Approach controller takes over, the aircraft touches down, it moves materially away from the planned arrival, or the 20-minute session limit is reached. If runway geometry is missing or the model's schedule fails validation, the client does not start an automatic sequence.

## Files

- `GeoFS_ATC_Desk_v4.30.0.user.js` — new simulator userscript.
- `ai-worker/worker.mjs` — Worker response schema, Approach prompt and plan validation.
- `tests/worker-simulation-atc.test.mjs` — valid/invalid plan regression tests.
- `tests/userscript-static.test.mjs` — client lifecycle regression tests.
- `AI_ATC_SETUP_v4.30.0.md` — deployment and installation.

## Upgrade notes

Deploy the updated Worker file and install the new 4.30.0 userscript. Keep the existing Wrangler configuration, `AI_RATE_LIMITER`, `AI_PRIVATE_CHANNEL`, `AIRPORT_TRAFFIC_COORDINATOR`, all migrations and the `GEMINI_API_KEY` secret. This release adds no Durable Object resources.

The Worker health endpoint must show `workerBuild: "4.30.0"` and `airportTrafficCoordinator: true`.

All features are for GeoFS role-play only and have no real-world aviation validity.
