# GeoFS ATC Desk 4.31.1 — deployment and installation

GeoFS Beta 4.0 · userscript 4.31.1 · AI Worker 4.31.1

## 1. Deploy the updated Worker

From the existing Worker project:

    cd ai-worker
    npx wrangler deploy

Keep the existing airport-traffic-coordinator.mjs, wrangler.toml, Durable Object bindings/migrations and GEMINI_API_KEY secret unchanged. This release adds no new binding, migration or secret.

Open:

https://geofs-atc-ai.streamingfidelis.workers.dev/health

Confirm:
- ok: true
- workerBuild: "4.31.1"
- privatePanelChannel: true
- airportTrafficCoordinator: true

## 2. Install the matching userscript

1. Disable the previous GeoFS ATC Desk 4.31.0 copy in Tampermonkey.
2. Install the Raw version of GeoFS_ATC_Desk_v4.31.1.user.js.
3. Fully reload GeoFS Beta 4.0 simulator and Live Map tabs.
4. Sign in, enable multiplayer, load the airport chart/frequencies and tune COM1 to the desired service.

Userscript:

https://raw.githubusercontent.com/Steely001/GeoFS-Advanced-ATC/main/GeoFS_ATC_Desk_v4.31.1.user.js

## 3. Ground contact and departure without a flight plan

1. Load an airport chart and wait for its METAR and frequency directory.
2. Tune COM1 to the listed Ground frequency.
3. Keep the aircraft on the airport surface. Ground-contact detection now accepts the GeoFS boolean and numeric representations.
4. With a clear METAR wind, the addon may select a charted departure runway. If the available information is ambiguous, expect one private message asking you to confirm the runway.
5. The addon must also have a chart-verified taxi route and a published Tower frequency. If the chart route cannot be verified or Tower is absent, it reports the specific blocker instead of silently starting an incomplete sequence.
6. Without an active flight plan, Departure can give an initial instruction but must ask for the destination/route before continuing waypoint-specific guidance.

A complete taxi route ends at a charted holding point. A partial route ends at its last mapped node and does not advance to Tower.

## 4. Approach runway clarification and automatic vectors

Send a request with an actual charted runway identifier, for example:

Approach, request vectors to runway 16L. Please provide the full vector sequence.

If Approach first asks which runway to use, answer with the real charted runway:

Runway 16L.

The Worker now recognizes that answer as a continuation of the pending vector request and still requires the structured approachPlan. It validates the runway and schedule against the loaded airport chart.

You should receive the initial vector first. The remaining two or three updates are delivered later when the aircraft reaches their distance triggers; they are not meant to arrive immediately one after another.

If a selected runway is already supplied and valid, Approach should not ask for it again.

## 5. Gemini error diagnostics

The Worker retries one transient upstream HTTP 503/504 response. It does not retry HTTP 429 quota/rate-limit responses.

If generation still fails, the panel includes a diagnostic such as Gemini API HTTP 503, Gemini API HTTP 429, or a model-response parsing message. This distinguishes an upstream generation failure from local GeoFS state detection.

Google documents 503 as temporary service unavailability and 429 as a rate/quota exhaustion response:
https://ai.google.dev/gemini-api/docs/generate-content/api-errors

## 6. Performance and limitations

- The airport traffic heartbeat remains at 10 seconds.
- No new high-rate map/network polling loop is added.
- The flight plan remains read-only; the addon does not command the autopilot.
- Airport route and runway decisions require chart data; unclear data result in a prompt or a stop at the last verified stage.
- Multiplayer traffic is a game snapshot and may be incomplete or stale.

These features are for GeoFS role-play only and are not real-world ATC instructions or flight guidance.
