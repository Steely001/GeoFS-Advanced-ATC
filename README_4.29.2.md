# GeoFS ATC Desk 4.29.2

**GeoFS Beta 4.0 · userscript 4.29.2 · AI Worker 4.29.2**

This release preserves the airport frequency directory and adds a strict Ground movement gate, protects server refusals from client-side route formatting, and removes simulator/game disclaimers from pilot-facing radio replies.

## What is new

- A SQLite-backed Durable Object stores traffic tracks, departure/arrival queue entries and temporary runway-operation locks for each ICAO airport.
- Pilots can join a departure queue through Tower or an arrival queue through Approach, Director or Tower by stating the runway.
- Departure and arrival requests use one first-requested sequence per physical runway. Reciprocal directions such as 09L and 27R share the same queue and runway-operation lock, while each pilot still sees the requested direction.
- A runway slot is shared: departure operations release after a fresh airborne state; arrival operations remain active after touchdown until the aircraft is confirmed clear of the runway segment.
- Fresh multiplayer tracks are checked for in-game converging traffic. The Worker can hold a simulated runway request when the game telemetry predicts a conflict.
- Simulator clients send a lightweight telemetry heartbeat every 10 seconds. It does not call Gemini and does not change the Live Map refresh cycle.
- Queue positions and conflict advisories can be announced privately as voice/subtitles. Advisories are rate-limited and suppressed while a human controller owns the active position.
- Ground rejects taxi, startup and pushback requests unless GeoFS confirms ground contact; the same check is repeated in the Worker before Gemini is called.
- The pilot AI ATC panel displays the airport's listed supported frequencies, one per service, and lets the player tune native COM1 with one click.
- Existing one-frequency-per-service selection, private AI replies, COM1 handling and human-controller priority are retained.

## Important limits

The sequence is maintained per runway by request time, not by a real-world arrival/departure separation algorithm. A pilot must explicitly request to join a queue; the system does not infer a departure intention merely from an aircraft waiting near a runway. Conflict alerts use coarse GeoFS gameplay heuristics and the latest available multiplayer data. They are not real-world separation minima or a guarantee that every conflict will be detected. Intersecting-runway coordination and real airport operating procedures are not modelled.

All participating pilots should use userscript 4.29.2. The coordination feature becomes active only after Cloudflare reports **workerBuild: "4.29.2"** and **airportTrafficCoordinator: true** at /health.

## Files

- **GeoFS_ATC_Desk_v4.29.2.user.js** — simulator userscript.
- **ai-worker/worker.mjs** — Cloudflare Worker.
- **ai-worker/airport-traffic-coordinator.mjs** — per-airport Durable Object.
- **ai-worker/wrangler.toml** — adds binding AIRPORT_TRAFFIC_COORDINATOR and SQLite migration v3.
- **AI_ATC_SETUP_v4.29.2.md** — deployment and installation.
- **CHANGELOG_4.29.2.md** — release notes.

## Local checks

Run from the repository root with Node.js 20+:

~~~bash
node --check ai-worker/worker.mjs
node --check ai-worker/airport-traffic-coordinator.mjs
node --check GeoFS_ATC_Desk_v4.29.2.user.js
node tests/airport-traffic-coordinator.test.mjs
node tests/worker-airport-coordinator.test.mjs
node tests/worker-simulation-atc.test.mjs
node tests/userscript-static.test.mjs
node tests/frequency-parser.test.mjs
~~~

Everything here is for GeoFS role-play only and has no real-world aviation validity.
