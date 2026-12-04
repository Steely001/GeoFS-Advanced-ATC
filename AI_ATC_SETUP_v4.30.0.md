# GeoFS ATC Desk 4.30.0 — deployment and installation

**GeoFS Beta 4.0 · userscript 4.30.0 · AI Worker 4.30.0**

## 1. Deploy the updated Worker

Deploy the updated `ai-worker/worker.mjs` from the repository using the existing Cloudflare Worker project:

```bash
cd ai-worker
npx wrangler deploy
```

Keep the current `ai-worker/wrangler.toml`, `ai-worker/airport-traffic-coordinator.mjs`, Durable Object bindings and migrations unchanged. In particular, retain:

- `AI_RATE_LIMITER`
- `AI_PRIVATE_CHANNEL`
- `AIRPORT_TRAFFIC_COORDINATOR`
- Existing migrations `v1`, `v2` and `v3`
- The existing `GEMINI_API_KEY` Worker secret

Version 4.30.0 adds no Durable Object class, binding, migration or secret.

After deployment, open:

`https://geofs-atc-ai.streamingfidelis.workers.dev/health`

Confirm:

- `ok: true`
- `workerBuild: "4.30.0"`
- `privatePanelChannel: true`
- `airportTrafficCoordinator: true`

Do not install the new userscript against the older Worker build; the client deliberately checks for the matching release.

## 2. Install the userscript

1. Open Tampermonkey.
2. Disable the previous GeoFS ATC Desk copy.
3. Open `GeoFS_ATC_Desk_v4.30.0.user.js` from this repository and install its Raw version.
4. Fully reload the GeoFS Beta 4.0 simulator page.
5. Sign in, enable multiplayer, and tune COM1 to the listed Approach frequency for the airport.

The Gemini API key stays in the Cloudflare Worker secret and must never be copied into the userscript.

## 3. Automatic Approach vector sequence

1. Load the destination airport chart and use a supported Approach frequency.
2. Ask Approach for vectors for the intended charted runway. The first response provides the current vector and, when valid runway threshold geometry is available, a short sequence of follow-on instructions.
3. Continue flying the in-game aircraft. The userscript checks its current position locally once per second and sends each next vector when the aircraft reaches the plan's distance trigger. You do not need to ask for a new vector each time.
4. The panel status shows whether automatic vectoring is active and how many updates are planned.

The sequence is cancelled automatically if the pilot changes COM1, a human Approach controller takes over, the aircraft touches down, the aircraft moves materially away from the planned arrival, or the session expires. A new manual ATC request also replaces any previous automatic sequence. If the runway is not listed in the loaded chart or has no threshold coordinates, the initial reply may still be delivered but no automatic sequence is started.

The follow-on messages use the existing private delivery channel and do not generate additional Gemini calls. The one-second monitor is local and does not change the Live Map refresh rate or multiplayer polling cadence.

## 4. Verification

The repository CI checks cover:

- Valid Approach plans tied to charted runway geometry.
- Rejection of plans for unlisted runways.
- Worker JSON response schema and prompt requirements.
- Client-side validation, automatic distance-triggered delivery and session cancellation.

Run the repository CI checks with Node.js 20+ (the workflow runs the same commands automatically on the pull request).

A GitHub commit does not deploy the Cloudflare Worker or prove the live GeoFS session has been tested. After merging, deploy the Worker, install the new userscript and verify the health endpoint before testing in GeoFS.

## Scope

All AI instructions and automatic updates are for GeoFS role-play only. They are not real-world ATC clearances, approach procedures, or flight guidance.
