# GeoFS ATC Desk 4.31.0

GeoFS Beta 4.0 · userscript 4.31.0 · AI Worker 4.31.0

This release extends the proactive Approach-vector behaviour to multiplayer traffic conflicts and creates a continuous flight-plan-aware departure session.

## Proactive Approach conflict avoidance

- The existing 10-second airport telemetry heartbeat reports fresh aircraft tracks to the shared airport coordinator.
- When the coordinator predicts a converging game-traffic conflict, Approach receives a proactive Worker request with the current traffic picture and the active flight plan.
- The pilot receives a suggested heading vector, and an altitude adjustment when useful, through the existing private voice/subtitle channel.
- Repeated corrections for the same unresolved airport traffic picture are rate-limited.
- After two consecutive heartbeats no longer report the conflict, Approach is asked to resume vectors to the destination runway. The normal chart-validated approach vector schedule then resumes.
- If live game data cannot support a defensible vector, the AI reports the uncertainty instead of inventing a heading.

## Continuous departure support

When the simulator is tuned to Ground and has a usable flight plan and charted route, the client automatically starts a local departure session:

1. Ground issues the verified chart-based taxi route and stops at a mapped holding point. A partial route stops at its last mapped taxiway node.
2. At the holding point the client switches to the listed Tower frequency and joins the shared departure queue. Tower reports sequence position; it never issues an automatic takeoff clearance.
3. After the aircraft is positively detected airborne, the client switches to Departure and provides route-aware vectors to successive waypoints.
4. When the departure phase is complete, the client switches to the airport's published Control frequency when one is available.

Human-controller presence, frequency changes, flight-plan changes and missing chart/traffic evidence are handled as session boundaries. No new rapid map-polling loop is added.

## GeoFS flight-plan context

The simulator-side reader includes the GeoFS flight plan's ordered waypoints, identifiers/types, coordinates, altitude/speed targets and heading where available. Worker instructions use the active route and destination; the add-on does not modify the flight plan or control the autopilot. Departure and arrival runways are inferred from the charted geometry and the DPT/DST waypoint when that information supports a clear match.

## Files and upgrade

- GeoFS_ATC_Desk_v4.31.0.user.js — simulator userscript.
- ai-worker/worker.mjs — Worker build, flight-plan schema, proactive role prompts and validation.
- tests/worker-simulation-atc.test.mjs — proactive conflict vector and flight-plan regression tests.
- tests/userscript-static.test.mjs — client flight-plan and departure-session checks.
- AI_ATC_SETUP_v4.31.0.md — deployment and installation guide.

Deploy the updated Worker and install the new 4.31.0 userscript together. Keep the existing Wrangler configuration, Durable Object bindings/migrations, and GEMINI_API_KEY secret; this release adds no new Durable Object, binding, migration or secret.

All actions are for GeoFS role-play only. Multiplayer conflict alerts are game heuristics, not real-world separation assurance or flight guidance.
