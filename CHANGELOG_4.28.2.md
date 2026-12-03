# GeoFS ATC Desk 4.28.2

## One frequency per service and flexible Tower gameplay

- Airport frequency list now keeps exactly one canonical published frequency per normalized service, rather than exposing every sector/frequency row. Canonical source-type priority and stable numeric frequency ordering make the selection deterministic.
- Added `DIR` / `DIRECTOR` as a distinct service, separate from Approach and Departure, with a matching AI role profile and human-presence service code.
- Tower runway operations still block when current GeoFS multiplayer data positively places another aircraft on the runway surface.
- Missing/stale multiplayer snapshots or missing runway geometry no longer automatically block a GeoFS role-play operation. When the runway is listed in the chart and aircraft state matches the request, the AI may issue the simulated game instruction with an explicit incomplete-data caution.
- Traffic close to, but not on, the mapped runway surface produces a caution rather than an automatic block.
- Kept hard checks for unknown/unlisted runway identifiers, incompatible aircraft ground/air state, and positively detected runway-surface occupancy.
- Updated parser, client service profile, Worker service registry, presence protocol, fallback replies and regression tests.

- Added a `workerBuild` marker to the Worker health check and AI request responses to make stale Cloudflare deployments easy to identify.
- Made the AI role-play tone more cooperative and less procedural for ordinary requests; it reuses supplied context, avoids repetitive questions and prefers concise, useful next steps. Runway clearance decisions remain deterministic.

## Worker 4.28.3 follow-up

- Exposed `workerBuild: "4.28.3"` on `/health` and AI responses.

## Worker 4.28.4 follow-up

- Recognizes `departure clearance` and `clearance for departure` on Tower as takeoff-clearance requests, and blocks them unless GeoFS telemetry positively reports the aircraft on the ground.
- Keeps unknown/stale snapshot and runway-geometry diagnostics internal. Pilot-facing runway clearances, traffic advisories and go-around acknowledgements use concise radio-style wording without simulation-mode or missing-data labels.
- Changes the positive responses to natural phrasing such as `cleared for takeoff` and `cleared to land`.
- Keeps the Tampermonkey userscript at 4.28.2; only the Worker component has a separate follow-up build.

## Scope

All instructions remain fictional GeoFS role-play. Permissive fallback is only for gameplay and does not provide real-world runway, traffic or separation assurance.