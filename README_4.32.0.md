# GeoFS ATC Desk 4.32.0

This release focuses on predictable Approach vectors and quieter traffic-conflict handling for GeoFS Beta 4.0.

## Main changes

- Request vectors once using a normal call such as "Approach, request vectors to runway 13L".
- When the selected runway and both charted runway ends are available, the Worker calculates the first heading and distance triggers deterministically.
- The simulator client recalculates follow-on headings from the live aircraft position whenever each trigger distance is reached.
- The vector schedule adapts to the aircraft's distance from the runway threshold.
- Multiplayer traffic tracks with UNKNOWN callsigns or missing motion data no longer generate conflict alerts.
- A traffic avoidance heading is sent only when the deterministic projection confirms an improvement; otherwise the client stays quiet.

## Install

1. Deploy the Worker by following AI_ATC_SETUP_v4.32.0.md.
2. Install the GeoFS_ATC_Desk_v4.32.0.user.js from the project's Raw view.
3. Disable older ATC Desk copies and reload both GeoFS Beta 4.0 tabs.

See the main project README for all features and known limitations. This is GeoFS role-play software, not real-world ATC guidance.
