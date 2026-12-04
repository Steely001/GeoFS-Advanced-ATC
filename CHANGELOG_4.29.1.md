# GeoFS ATC Desk 4.29.1

## Ground state validation

- Ground taxi and pushback actions are now blocked unless GeoFS positively reports ground contact.
- Added a client-side check before route generation and a server-side Worker check before the AI model is called.
- The pilot request now transmits the current `onGround` value instead of omitting it.
- Added a regression test proving an airborne aircraft cannot receive a taxi route, even when a chart route is available.

## Airport frequency directory

- Added an always-visible airport frequency directory to the pilot AI ATC panel once the airport has been identified.
- Shows the published supported services and their canonical frequency, one entry per service.
- Each entry can tune the native GeoFS COM1 radio directly; the active frequency is clearly marked.
- The directory uses only the channels present in the airport frequency database. It does not fabricate missing services or frequencies.

## Compatibility and scope

- Userscript and Worker build: 4.29.1.
- Retains the 4.29.0 Durable Object binding and v3 migration; no new Cloudflare binding or secret is required.
- Existing queue sequencing, private replies, automatic handoffs and human-controller priority are retained.
- All actions remain GeoFS Beta 4.0 simulation role-play only.
