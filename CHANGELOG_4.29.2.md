# GeoFS ATC Desk 4.29.2

## Ground taxi protection

- Fixed a pilot-panel path that could ignore a server-side Ground refusal and still display a locally calculated taxi route.
- The pilot panel now checks ground contact before calculating any taxi or pushback route.
- The Worker repeats the check before generating an answer. Its response includes an explicit `groundBlocked` flag, which the client must honour.
- Added airport elevation to aircraft-state validation. When elevation is available, ground contact is accepted only when aircraft altitude is within 150 ft of airport elevation; this catches stale or incorrect on-ground flags.
- Added regression coverage for taxi to runway 31R while airborne, including the case where the on-ground flag incorrectly reports true.

## Natural ATC wording

- Removed pilot-facing mentions of GeoFS, simulators, games and simulation.
- Replaced the generic runway-operation refusal with a short request to clarify the operation.
- Added a Worker-level reply sanitizer so model-generated wording cannot reintroduce those terms in radio replies.
- The internal scope and validation boundaries remain unchanged.

## Airport frequency directory

- Retained the 4.29.1 airport frequency directory, one listed channel per service, with direct COM1 tuning from the pilot panel.

## Compatibility

- Userscript and Worker build: 4.29.2.
- No new Cloudflare binding, secret, Durable Object or migration is required. Keep the existing airport coordinator binding and v3 migration.
- All actions remain limited to the GeoFS Beta 4.0 project.
