# GeoFS ATC Desk 4.30.0

## Automatic Approach vectoring

- Approach can return a first vector plus two or three validated follow-on vectors in one Worker response.
- The pilot-side userscript monitors the charted runway threshold locally and sends each follow-on instruction automatically at its distance trigger.
- Automatic updates use the existing private panel/radio channel and do not call Gemini again.
- Sessions stop on COM1 frequency change, human Approach takeover, touchdown, an aircraft moving materially away from the planned arrival, or a 20-minute expiry.
- Worker validation rejects plans that refer to an unlisted runway, missing threshold geometry, implausible trigger spacing, invalid headings or invalid altitudes.
- No new Durable Object binding, migration or secret is required.

All behavior remains confined to GeoFS role-play and has no real-world aviation validity.
