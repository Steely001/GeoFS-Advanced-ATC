# GeoFS ATC Desk 4.29.0

## Shared airport traffic coordination

- Added GeoFSAirportTrafficCoordinator, a SQLite-backed Durable Object instantiated per airport ICAO.
- Added the AIRPORT_TRAFFIC_COORDINATOR binding and v3 SQLite migration in ai-worker/wrangler.toml.
- Added shared FIFO queue entries for departures and arrivals per physical runway, grouping reciprocal directions into the same queue and operation lock, with per-pilot queue status and bounded queue size.
- Added runway-operation locks shared by Tower requests. Departure locks release on a fresh airborne phase change; arrival locks remain until the aircraft is confirmed on the ground and outside the runway segment.
- Added freshness checks for runway occupancy and predicted traffic conflicts. Old multiplayer tracks are not treated as current evidence.
- Added queue lease refresh through pilot heartbeats, and expiry for abandoned requests and stale operation locks.

## Proactive telemetry

- Added POST /v1/telemetry. The endpoint uses the same bounded GeoFS request validation and updates the Durable Object without calling Gemini.
- Added simulator telemetry heartbeat every 10 seconds, with a 7-second request timeout.
- Added queue-position change announcements and proactive GeoFS traffic conflict alerts as private speech/subtitles.
- Added per-target alert cooldown and suppressed proactive AI announcements when a human controller owns the current position.
- Removed heading/avoidance-vector suggestions from generic traffic alerts; the AI now reports the conflict and refers the pilot to the relevant in-game controller position.

## Safety and compatibility

- Worker and userscript version: 4.29.0.
- Health check now requires the new coordinator binding and version before the client enables the AI integration.
- Existing frequency selection, automatic COM1 handoffs, private AI reply delivery and human-controller priority are retained.
- Added tests for coordinator queues, runway locks, arrival vacating, fresh/stale traffic, heartbeat throttling and Worker telemetry routing.

All logic and messages are GeoFS game role-play only and are not real-world ATC instructions.
