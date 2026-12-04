# GeoFS ATC Desk 4.32.0

## Deterministic Approach vectors and cleaner traffic alerts

- A single request such as "Approach, request vectors to runway 13L" starts the vector sequence when the runway and its two charted ends are available.
- The Worker now calculates the first heading and a set of threshold-distance triggers from chart geometry and the aircraft's current position. It no longer depends on Gemini returning a complete list of future headings.
- The simulator client checks distance triggers every second and recalculates each subsequent heading from the latest aircraft position toward the runway centreline extended on the approach side.
- The number and spacing of updates adapt to the remaining distance; very close to the runway, the system does not invent unnecessary intermediate turns.
- The airport coordinator ignores unknown or incomplete multiplayer tracks when detecting conflicts.
- Traffic avoidance is deterministic: an avoidance heading is sent only when all identified conflicts show a sufficient improvement in projected distance. If the available tracks are insufficient, no technical or UNKNOWN warning is shown to the pilot.
- The existing human-controller priority, 10-second telemetry heartbeat, private delivery channel and runway-chart validation remain in place.

No new Durable Object, binding, migration or secret is introduced. Deploy the updated Worker and install the matching 4.32.0 userscript.

All functionality is limited to GeoFS role-play.
