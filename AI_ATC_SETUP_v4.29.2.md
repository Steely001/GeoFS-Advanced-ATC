# GeoFS ATC Desk 4.29.2 — deployment and installation

**GeoFS Beta 4.0 · userscript 4.29.2 · AI Worker 4.29.2**

## 1. Deploy the Cloudflare Worker

This release updates the existing Worker only. No new Durable Object, binding or migration is introduced. Deploy the updated Worker while retaining all existing configuration files:

- **ai-worker/worker.mjs** (updated in 4.29.2)
- Keep **ai-worker/airport-traffic-coordinator.mjs** and **ai-worker/wrangler.toml** from the current deployed configuration unchanged.

The existing binding is **AIRPORT_TRAFFIC_COORDINATOR**, class **GeoFSAirportTrafficCoordinator**, created by the **v3** migration. This release adds no binding, Durable Object class or migration. Keep the existing **AI_RATE_LIMITER**, **AI_PRIVATE_CHANNEL** and **AIRPORT_TRAFFIC_COORDINATOR** bindings, the existing **v3** migration and **GEMINI_API_KEY** secret.

From the repository's **ai-worker** directory, deploy with Wrangler:

~~~bash
npx wrangler deploy
~~~

Or deploy through the existing Cloudflare Git integration, making sure the updated worker.mjs is included in the deployed revision. Do not remove or rename any existing Durable Object bindings or migrations.

After deployment, open the Worker health endpoint:

**https://geofs-atc-ai.streamingfidelis.workers.dev/health**

Confirm all of the following:

- **ok: true**
- **workerBuild: "4.29.2"**
- **privatePanelChannel: true**
- **airportTrafficCoordinator: true**

The last field confirms that the existing Durable Object binding is available. If it is false, restore the current Worker bindings and v3 migration before testing.

## 2. Install the simulator userscript

1. Open Tampermonkey and replace the old GeoFS ATC Desk script with the complete contents of **GeoFS_ATC_Desk_v4.29.2.user.js**.
2. Disable older copies, especially 4.28.3.
3. Fully reload GeoFS Beta 4.0 and sign in.
4. Tune COM1 to a listed airport service frequency.
5. Open the AI ATC panel and confirm that the Worker connection is reported as ready.

The endpoint is already configured in the published userscript. No player-specific token or Gemini key belongs in the userscript.

## 3. Pilot safeguards and airport frequency directory

- Ground taxi and pushback requests are refused unless the aircraft reports ground contact and its altitude is within 150 ft of airport elevation when that elevation is available. The pilot panel checks before generating a route; the Worker repeats the check before calling the language model.
- A Worker refusal is authoritative: the pilot panel displays it directly and never replaces it with a locally calculated taxi route.
- The simulator AI ATC panel shows the supported frequencies found for the identified airport, with one canonical channel per service. Select **TUNE** beside a service to switch the native COM1 radio directly.
- The directory is based on the airport frequency database bundled from OurAirports; services or channels absent from that source are not invented.
- Radio replies use natural controller wording and do not mention the simulator or the fact that the interaction is a simulation.

## 4. How the coordination behaves

### Departure queue

On the Tower frequency, ask for a departure sequence and include the runway, for example:

**Tower, request departure sequence runway 09L.**

The reply gives the current queue position. When you later request a simulated takeoff or line-up operation, the shared coordinator checks your position, other runway operations, fresh ground tracks and predicted GeoFS traffic conflicts.

### Arrival queue

On Approach, Director or Tower, ask to join the arrival sequence and include the runway, for example:

**Approach, request arrival sequence runway 09L.**

A landing-clearance request on Tower also creates or refreshes the arrival entry if one does not already exist. The shared runway lock remains active after touchdown until fresh telemetry confirms the aircraft has left the charted runway segment.

### Live updates

While the pilot remains in the supported airport/service area, the simulator sends a small heartbeat every 10 seconds. It sends already-available aircraft and multiplayer data to **/v1/telemetry**; this endpoint does not call Gemini. Queue position changes and fresh conflict alerts can be announced privately as voice and subtitles. A one-minute per-target cooldown prevents repetitive conflict announcements.

## 5. Verification

With two or more GeoFS clients running userscript 4.29.2 at the same airport:

1. Have two aircraft request the same runway's departure sequence. They should receive positions 1 and 2.
2. Have the second aircraft request a simulated takeoff first. Tower should tell it to hold.
3. Have the first aircraft complete its departure in the simulator. The next heartbeat should remove its entry and move the second aircraft to the front of the queue.
4. Repeat with an arrival request. The arrival runway slot should remain active after touchdown until the aircraft moves clear of the runway segment.
5. Test a fresh converging multiplayer track. The coordinator should return a GeoFS conflict alert; old/stale snapshots must not be presented as a current conflict.
6. Confirm that a human controller on the exact service/frequency suppresses AI announcements for that position.

The repository includes tests for FIFO sequencing, departure/arrival sequencing, runway occupancy, conflict prediction, stale snapshots, heartbeat throttling and the Worker telemetry endpoint. Run the commands in **README_4.29.2.md**. A successful GitHub commit does not itself mean that the Worker has been deployed or that a live GeoFS session has been tested.

## Scope and limitations

This system is a multiplayer game coordinator, not a real-world ATC system. Queue order is first-requested per physical runway and is shared by departures and arrivals; reciprocal runway directions share the same sequence and lock; it does not calculate real-world arrival/departure priorities, wake turbulence or procedural separation. Queue membership requires an explicit pilot request. A missing or stale multiplayer snapshot cannot establish that traffic is absent or guarantee runway safety. Intersecting-runway interactions and chart inaccuracies may not be represented. Do not use any output for real aviation.
