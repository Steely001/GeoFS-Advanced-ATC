# GeoFS ATC Desk 4.31.1

## Ground, Approach and Gemini reliability fixes

- Normalize GeoFS ground-contact flags when exposed as boolean true or numeric/string 1, while retaining the airport-elevation validation.
- Treat a runway answer following an Approach runway clarification as a continuation of the pending vector request.
- Supply the selected runway explicitly to Gemini and require a structured automatic Approach vector plan on clarification turns.
- Increase the structured response token allowance for Approach plans.
- Retry one transient Gemini HTTP 503/504 response and surface a safe diagnostic status when model generation still fails.
- Report when no Tower frequency is present in the airport frequency directory rather than failing silently during Ground departure setup.

No new Durable Object, binding, migration or secret is introduced. CI covers the runway clarification continuation, userscript ground-contact normalization, Worker build and static regressions.

All functionality is limited to GeoFS role-play.
