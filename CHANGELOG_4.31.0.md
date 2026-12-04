# GeoFS ATC Desk 4.31.0

## Proactive Approach and departure workflow

- Approach now requests a simulated heading correction when the airport coordinator identifies a converging multiplayer traffic conflict.
- The conflict request receives the current flight plan and destination; vectors are limited by a five-minute per-airport cooldown.
- After two consecutive conflict-free telemetry heartbeats, Approach resumes a chart-validated vector sequence to the destination runway.
- GeoFS flight-plan waypoints are read from the simulator and included in Worker requests and telemetry; the reader does not modify the route or autopilot.
- A local departure session can start on Ground when an active plan, DPT runway and verified chart route are available.
- Ground taxi instructions lead to a charted holding point or stop at a verified partial-route endpoint.
- At the charted hold the client switches to published Tower and joins the shared departure sequence; takeoff clearance remains an explicit pilot request.
- After airborne state is confirmed, the client switches to Departure, advances instructions along the flight-plan waypoints, then hands off to Control when the departure phase is complete.
- Human ATC priority, COM1 changes, plan changes and missing chart/traffic evidence stop or pause proactive instructions.
- No new high-frequency map polling, Durable Object binding, migration or secret is introduced.

All behaviours are limited to GeoFS role-play and are not real-world ATC guidance.
