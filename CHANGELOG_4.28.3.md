# GeoFS ATC Desk 4.28.3

## Automatic ATC frequency handoffs

- Added structured handoff metadata to the AI Worker response: canonical service plus its single listed airport frequency.
- The Worker recognizes direct instructions such as contact, tune, switch, change, transfer and handoff, then selects only the frequency found in the loaded airport directory.
- The userscript validates the target against the airport context and automatically tunes the native GeoFS COM1 radio.
- After tuning, the AI panel refreshes the active station context while preserving the airport used for the handoff.
- If a service has no published frequency, no switch is performed. If GeoFS does not confirm the radio change, the pilot is told the exact listed frequency to select manually.
- Added regression tests for Ground → Tower, Tower → Ground, Ground go-around redirects, canonical frequency selection and missing target services.

## Worker 4.28.5

- Exposes `workerBuild: "4.28.5"` on `/health` and AI responses.

## Scope

All ATC instructions and frequency transfers are GeoFS role-play functions only; they do not have real-world validity.