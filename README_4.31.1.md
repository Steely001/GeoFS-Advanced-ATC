# GeoFS ATC Desk 4.31.1

GeoFS Beta 4.0 · userscript 4.31.1 · AI Worker 4.31.1

## Bug fixes

- GeoFS ground contact is now normalized from both boolean and numeric representations (true, 1, or "1"), including simulator animation values and the aircraft instance. The existing altitude-to-airport-elevation check remains in place. This prevents a grounded aircraft from being misclassified as airborne by Ground.
- A pilot's runway answer now continues a pending Approach vector request when Approach just asked which runway to use. The Worker keeps the required structured approachPlan response for that clarification, validates it against the selected runway and chart, and returns the first vector plus later distance-triggered updates.
- The selected runway is passed explicitly in the model context, so Approach is told not to ask for it again when a valid charted runway has already been selected.
- Approach plan generation has a larger structured-output allowance to reduce truncated schedules.
- A transient Gemini 503 or 504 gets one short retry. If generation still fails, the pilot panel now receives a diagnostic HTTP status or model-response error instead of only a generic failure message.
- Ground now reports when the airport frequency directory has no Tower entry instead of silently abandoning automatic departure setup.

## Expected behaviour

### Ground without a flight plan

With COM1 on a published Ground frequency, the aircraft on the airport surface, multiplayer active and the airport chart loaded, the addon reads ground contact and attempts to select a departure runway from a clear METAR wind and the chart geometry. If the runway cannot be selected confidently, it sends one prompt asking the pilot to confirm the runway. If the taxi network cannot verify a route, it explains why rather than inventing one.

### Approach runway clarification

Send one request such as:

Approach, request vectors to runway 16L. Please provide the full vector sequence.

If Approach asks which runway, reply with the actual runway, for example:

Runway 16L.

The reply should contain the initial vector and arm two or three further updates. Those later updates are delivered when the aircraft reaches their validated distance triggers; they are not sent immediately as a block.

### Gemini errors

The panel may display a diagnostic such as Gemini API HTTP 503 or Gemini API HTTP 429. These indicate an upstream generation/availability or quota problem rather than a GeoFS ground-contact failure. The Worker does not retry quota errors.

## Install and deploy

Deploy the Worker using the existing Cloudflare configuration:

    cd ai-worker
    npx wrangler deploy

Check the health endpoint and confirm workerBuild: "4.31.1":

https://geofs-atc-ai.streamingfidelis.workers.dev/health

Install the matching userscript in Tampermonkey:

https://raw.githubusercontent.com/Steely001/GeoFS-Advanced-ATC/main/GeoFS_ATC_Desk_v4.31.1.user.js

Disable the previous 4.31.0 copy and fully reload both GeoFS Beta 4.0 tabs. Keep the existing Durable Object bindings, migrations and GEMINI_API_KEY secret; this release adds no new binding, migration or secret.

All functionality is limited to GeoFS role-play and is not real-world ATC or flight guidance.
