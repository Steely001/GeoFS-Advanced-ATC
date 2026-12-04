# GeoFS ATC Desk 4.31.0 — deployment and installation

GeoFS Beta 4.0 · userscript 4.31.0 · AI Worker 4.31.0

## 1. Deploy the updated Worker

Deploy the updated ai-worker/worker.mjs using the existing Cloudflare Worker project:

    cd ai-worker
    npx wrangler deploy

Keep ai-worker/airport-traffic-coordinator.mjs, ai-worker/wrangler.toml, all existing Durable Object bindings/migrations and the GEMINI_API_KEY secret unchanged. This release adds no new Durable Object class, binding, migration or secret.

Open the existing Worker health endpoint:

    https://geofs-atc-ai.streamingfidelis.workers.dev/health

Confirm:
- ok: true
- workerBuild: "4.31.0"
- privatePanelChannel: true
- airportTrafficCoordinator: true

The 4.31.0 userscript refuses to enable the new AI workflow against an older Worker build.

## 2. Install the userscript

1. Open Tampermonkey.
2. Disable the previous GeoFS ATC Desk copy.
3. Install the Raw version of GeoFS_ATC_Desk_v4.31.0.user.js from this repository.
4. Fully reload the GeoFS Beta 4.0 simulator and Live Map tabs.
5. Sign in, enable multiplayer and tune COM1 to a published airport frequency.

## 3. Flight-plan-aware Approach

1. Load the destination airport chart and GeoFS flight plan before entering the Approach service area.
2. Tune COM1 to the airport's published Approach frequency.
3. The addon reads the current flight plan without modifying it. When a converging multiplayer conflict is identified, Approach proactively requests a simulated heading correction using the tracks and the active route.
4. After two consecutive 10-second coordination updates no longer report that conflict, Approach is asked to resume vectors to the destination runway and its ordinary automatic vector sequence continues.

A vector is not generated when current multiplayer data cannot confirm a useful correction. Conflict monitoring uses game-only heuristics; it is not guaranteed surveillance or real-world separation assurance.

## 4. Continuous Ground-to-Departure session

For the automatic sequence, use an airport with a valid chart/taxi network and tune COM1 to Ground while the aircraft is confirmed on the ground. An active GeoFS flight plan with a DPT waypoint is preferred. If no plan is loaded, the client can use a clear METAR wind direction and charted runway geometry to select the runway; when the available information cannot support a clear choice, it asks you to confirm the intended runway.

1. Ground: once the charted runway and route are resolved, the client privately sends the taxi route. A complete route ends at a charted holding point. If only a partial route is verifiable, the client tells the pilot to stop at the mapped endpoint; it will not infer a holding point or runway entry.
2. Tower: after the aircraft reaches a charted holding point, the client switches COM1 to the published Tower frequency and joins the airport departure queue. Tower reports sequence position and holds the aircraft short. The client never issues takeoff clearance automatically; explicitly request the simulated clearance when ready.
3. Departure: once GeoFS telemetry confirms the aircraft is airborne and climbing away, COM1 switches to the published Departure frequency where available. When a flight plan is loaded, the AI uses it to provide heading and altitude/speed targets for the next waypoint and advances the leg as waypoints are reached. Without a flight plan, it does not invent a destination; it requests the destination/route needed for further route-specific guidance.
4. Control: once the departure phase completes (software threshold: 20 NM from the airport and 3,000 ft above airport elevation, or 10,000 ft above airport elevation), the client hands off to the published Control frequency when available.

Human controller presence takes priority. A controller taking over the current position stops the automatic AI session. A change to the flight plan during Ground taxi stops the current session so the taxi route can be recalculated from the new route. A manual COM1 change to an unrelated service also ends the session.

## 5. Performance and limitations

- The traffic and airport-coordinator heartbeat remains at 10 seconds. The departure monitor runs locally on the existing context timer; it does not create an additional map/network polling loop.
- The flight plan is read-only. The addon does not insert, delete or move waypoints and does not command the GeoFS autopilot.
- No SID/STAR, taxiway, holding point, destination or frequency is invented.
- If the flight plan, airport chart, runway match or taxi route is incomplete, automation stops at the last verified stage and asks only for the information needed to continue.
- Multiplayer traffic is a game snapshot and may be incomplete or stale. These features are for GeoFS role-play only, not real-world ATC instructions or flight guidance.

## 6. Verification

GitHub Actions runs syntax checks and repository regression suites covering the Worker, airport coordinator, traffic avoidance, flight-plan context and pilot-side departure session.

A repository merge does not deploy the Cloudflare Worker or prove a live GeoFS session. After deployment, verify the Worker health endpoint and then test in GeoFS Beta 4.0.
