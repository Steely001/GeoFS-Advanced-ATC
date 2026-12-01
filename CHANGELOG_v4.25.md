# Changelog — GeoFS ATC Desk 4.25.0

## Private AI voice delivery

- AI Ground/Tower replies no longer use GeoFS multiplayer chat or `multiplayer.setChatMessage`.
- Added a dedicated Worker-backed recipient-keyed WebSocket channel using a Durable Object.
- AI messages appear only as local ATC voice and the top-of-screen subtitle on the addressed pilot's simulator client.
- The pilot client checks the recipient key, message age, and currently tuned COM1 frequency before playback.
- AI private messages expire after 30 seconds; a short server queue handles connection startup races.
- Added per-recipient, per-IP, daily and monthly private-delivery limits.
- Human ATC transmissions remain frequency-wide and continue to use the existing GeoFS chat/COM transport.
- Legacy targeted AI chat packets are suppressed from chat display for compatibility, but new AI replies never create them.
- Updated Worker deployment with `AI_PRIVATE_CHANNEL` Durable Object binding and migration `v2`.

## Preserved behavior

- Human ATC has priority over AI; the client re-checks human ownership after model latency and before private delivery.
- Ground/Tower scope and existing safety restrictions are unchanged.
- Pilot-originated frequency-tagged requests are still detected from the existing GeoFS chat path.

## Verification

- Node syntax checks for userscript and Worker.
- Worker unit tests include private-delivery validation, recipient routing, and origin rejection.
- These local tests do not replace a live Cloudflare deployment or a two-account GeoFS multiplayer test.
