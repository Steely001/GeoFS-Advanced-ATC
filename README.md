# GeoFS ATC Desk

**A multiplayer ATC console and airport-surface toolkit for GeoFS Beta 4.0.**

GeoFS ATC Desk adds a controller-oriented panel to the GeoFS Live Map, with multiplayer chat, frequency-aware virtual COM, airport surface diagrams, METAR/ATIS tools, radar data blocks and range-and-bearing measurements.

> **Current userscript:** `4.31.1`  
> **Current AI Worker build:** `4.31.1`  
> **Target platform:** GeoFS **Beta 4.0**  
> **Userscript manager:** Tampermonkey  
> **Project scope:** flight simulation and ATC role-play only.  
> **Release details:** [README_4.31.1.md](README_4.31.1.md) · [installation and verification](AI_ATC_SETUP_v4.31.1.md) · [changelog](CHANGELOG_4.31.1.md)

---

## Table of contents

- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [How the COM system works](#how-the-com-system-works)
- [Fixed local ATC voice](#fixed-local-atc-voice)
- [Human ATC presence and position takeover](#human-atc-presence-and-position-takeover)
- [Multi-service AI ATC, traffic conflicts and runway sequencing](#multi-service-ai-atc-traffic-conflicts-and-runway-sequencing)
- [AI Worker deployment](#ai-worker-deployment)
- [Interface guide](#interface-guide)
- [Data sources and attribution](#data-sources-and-attribution)
- [Performance and network behaviour](#performance-and-network-behaviour)
- [Known limitations](#known-limitations)
- [Troubleshooting](#troubleshooting)
- [Contributing and bug reports](#contributing-and-bug-reports)

---

## Features

### 1. Multiplayer ATC chat

- Receives and displays GeoFS multiplayer chat in the Live Map console.
- Sends controller messages through the GeoFS Beta 4.0 multiplayer update interface.
- Shows connection status, last update age, player count and server response time.
- Includes **UPDATE NOW** and **CLEAR CHAT** controls.
- Supports public chat messages and frequency-tagged ATC transmissions.
- Splits long messages at word boundaries to respect GeoFS message-length constraints. The composer accepts up to 240 characters; individual GeoFS chat segments are limited to 70 characters.
- Uses a two-second chat polling interval under normal conditions, with automatic back-off when the server responds with a rate-limit error.

### 2. Airport COM frequency directory

When an airport is loaded using its four-character ICAO code, ATC Desk also retrieves the airport's published communication frequencies.

The frequency selector can include these service categories when records are available:

- Tower
- Ground
- Approach / Arrival
- Departure
- Clearance Delivery
- ATIS
- Weather (AWOS / ASOS)
- Control / Center
- Flight Service
- Radio Outlet
- CTAF
- UNICOM
- Ramp

**One frequency is displayed per service category.** Multiple records and common aliases are grouped into a single service entry (for example, Approach and Arrival). If the source lists several sectors or duplicate records for the same service, ATC Desk chooses one representative record using a deterministic priority and sorting order. It does not show all sectors as separate selectable channels.

Selecting a service automatically fills the COM frequency field. A valid frequency can also be entered manually in the range `118.000–136.975 MHz`.

#### Frequency colours

| Service | Colour |
|---|---|
| Tower | <span style="color:#ff7777">Red</span> `#ff7777` |
| Approach | <span style="color:#b88aff">Violet</span> `#b88aff` |
| Departure | <span style="color:#60c7f2">Cyan</span> `#60c7f2` |
| Ground | <span style="color:#67dfa0">Green</span> `#67dfa0` |
| Clearance | <span style="color:#ffd166">Yellow</span> `#ffd166` |
| ATIS / Weather | <span style="color:#d8a0ff">Lilac</span> `#d8a0ff` |
| Control / Flight Service / Radio Outlet | <span style="color:#83aaff">Blue</span> `#83aaff` |
| CTAF / UNICOM | <span style="color:#ffb86b">Orange</span> `#ffb86b` |
| Ramp | <span style="color:#9fd0c8">Mint</span> `#9fd0c8` |

Pilot messages carry frequency metadata when available. In the ATC console, the currently selected channel receives a stronger colour highlight; messages on other channels remain visible and distinguishable.

### 3. Virtual COM voice bridge

The userscript has two complementary modes:

- **Live Map (`map.php`):** the controller writes a message and selects a COM frequency. The message remains readable in multiplayer chat and includes frequency metadata for compatible ATC Desk simulator clients.
- **Simulator (`geofs.php`):** the script reads the pilot's native GeoFS COM1 frequency and tags outgoing pilot chat with that frequency when the message fits within GeoFS's message-length limit.

On the simulator side, human ATC transmissions are spoken only when their COM frequency matches the pilot's native COM1 and remain readable in GeoFS chat. Since 4.25, AI replies use a separate recipient-keyed WebSocket channel: they appear only as local ATC voice and a top-of-screen subtitle, never as chat messages.

**The current release keeps the controller voice to one automatically selected local English voice.** Players have no voice selector or tuning controls. ATC Desk ranks voices exposed by the browser/operating system, preferring Natural/Neural voices, then Google US English and established platform voices. It applies one fixed speech profile, aviation-aware pronunciation and opening/closing radio squelch effects. No external TTS service, API key, token, server or additional account is required.

### 4. Airport surface charts

Enter an ICAO code in **AIRPORT → AIRPORT SURFACE** and press **LOAD** to request the airport diagram.

Where chart data is available, the map can show:

- Aprons and paved surfaces
- Runway surfaces, runway centre lines and runway-end designators
- Named taxiway segments and labels
- Gates / parking stands
- Holding points, but only when their coordinates are explicitly included in the chart data
- Extended runway centre lines projected 10 NM beyond each runway threshold, with distance ticks and 5 NM / 10 NM labels

Use the layer checkboxes to show or hide individual groups. **+**, **−** and **FIT AIRPORT** control the map view. Labels are laid out dynamically to reduce overlap as the map is moved or zoomed.

Airport charts are loaded on demand by ICAO code. The loader tries the jsDelivr mirror first and then the GitHub raw source.

### 5. METAR weather panel

Loading an ICAO airport also triggers a METAR request, independently of whether an airport surface chart is available.

The weather panel displays, when reported:

- Wind direction, speed and gusts
- Visibility
- QNH / altimeter setting
- Temperature and dew point
- Cloud layers
- Flight category
- Raw METAR text and observation time

METAR data refreshes automatically every 60 seconds. **REFRESH METAR** requests an updated report immediately. If a refresh fails but an earlier report is available, the previous observation is retained and its age/source status remains visible.

### 6. ATIS message builder

The ATIS builder uses the currently loaded decoded METAR to prepare a text report.

1. Load an airport and wait for its METAR.
2. Enter the active runway.
3. Add optional remarks if required.
4. Review the generated ATIS preview.
5. Press **PUBLISH ATIS TO CHAT**.

The information letter advances automatically (`A`, `B`, `C` … `Z`, then back to `A`). Published ATIS text is sent as ordinary public GeoFS chat and is split into GeoFS-sized messages when necessary. The active runway is entered by the controller; it is not inferred automatically.

### 7. Radar map styling and zoom

The **RADAR** tab provides:

- **Dark radar:** applies a high-contrast filter to the map's raster tile pane while keeping GeoFS aircraft markers and ATC overlays clear.
- **Hide roads & geographic background:** hides the underlying raster tile layer set. Details baked into those tiles cannot be separated individually, so the complete background layer is hidden.
- **Hide non-aviation overlays:** hides separately identifiable non-aviation vector layers where the map exposes enough metadata to classify them.
- **Deep zoom:** extends the Leaflet map zoom limit to level 21. When the base imagery has no tiles at that level, Leaflet enlarges the last available native tile level; this does not create additional source imagery detail.

### 8. Live radar Data Blocks

Data Blocks add information labels around the existing native GeoFS aircraft markers. They do not replace the aircraft icons or add another player-marker layer.

A block can show:

- Callsign
- Aircraft type
- Altitude in hundreds of feet (for example, `030`)
- Vertical trend (`↑`, `↓` or `=`), derived from recent altitude samples over approximately five seconds
- Speed and heading

The renderer uses native multiplayer map positions and update-packet metadata. Labels are redrawn locally on a canvas; this drawing loop does not make additional network requests. A spatial collision check moves labels where possible and suppresses only overlapping labels when the map is too crowded.

The **Show data blocks** checkbox toggles the labels. **Show projected leader lines** displays a projected path based on available speed and course/heading data. The projection can be set to **1 min** or **2 min**. These lines are estimates, not route or trajectory predictions.

### 9. RBL — Range & Bearing Line

The **TOOLS** tab includes a two-point measurement tool:

1. Press **SET POINT A**, then click a position on the map.
2. Press **SET POINT B**, then click a second position.
3. The tool draws the line and reports range in nautical miles, true bearing and magnetic bearing.

Clicking near a multiplayer aircraft can snap a point to that aircraft. If a selected aircraft moves, its point is updated with the latest multiplayer position. Magnetic bearing uses an external magnetic-declination lookup; if that service is unavailable, enter a manual variation in the advanced field (**east positive, west negative**). **CLEAR** removes the measurement.

---

## Installation

### Requirements

- A browser with the [Tampermonkey](https://www.tampermonkey.net/) userscript manager installed.
- A signed-in GeoFS account with access to **GeoFS Beta 4.0**.
- An internet connection for GeoFS multiplayer and the external chart, frequency and weather data sources.

This release targets these GeoFS Beta 4.0 pages:

- Live Map: `https://beta.geo-fs.com/pages/map.php`
- Simulator: `https://beta.geo-fs.com/geofs.php`

It is not intended for GeoFS 3.9 or the stable GeoFS site.

### Install from this GitHub repository

1. Install Tampermonkey in your browser.
2. Open [`GeoFS_ATC_Desk_v4.31.1.user.js`](GeoFS_ATC_Desk_v4.31.1.user.js) in this repository.
3. Open the **Raw** view. Tampermonkey should display its userscript installation page.
4. Select **Install**.
5. Sign in to GeoFS Beta 4.0 and reload the Live Map.
6. Open the simulator page as well when you want to use the pilot-side COM voice integration.

Once this repository is published, the direct installation URL will follow this pattern:

```text
https://raw.githubusercontent.com/Steely001/GeoFS-Advanced-ATC/main/GeoFS_ATC_Desk_v4.31.1.user.js
```

The direct URL above installs the current userscript release.

### Updating from an earlier release

1. Disable or remove older GeoFS ATC Desk userscripts in Tampermonkey.
2. Install the new version from the repository's Raw view.
3. Fully reload the GeoFS Live Map and simulator tabs.

Do not run multiple ATC Desk versions at the same time. Version 4.31.1 contains duplicate-version guards for earlier releases.

---

## Quick start

### Controller setup

1. Open GeoFS Beta 4.0 and sign in.
2. Open the Live Map. The ATC Desk panel appears in the upper-right corner.
3. Select **AIRPORT** and enter the airport's ICAO code (for example, `KMIA`).
4. Press **LOAD**. METAR, published COM frequencies and the airport surface chart are requested independently.
5. For AI Ground/Tower, make sure the project maintainer has deployed and configured the companion Worker (see [AI Worker deployment](#ai-worker-deployment)); keep at least one signed-in Live Map tab open after the airport chart and frequencies load.
6. Select **COMMS**. Choose a service from the channel dropdown, or enter a frequency manually.
7. Type a message and press **SEND**.
   - Leave the COM frequency blank for ordinary public chat.
   - Set a valid COM frequency to send readable chat with virtual COM voice metadata.
8. Open **ATC**, select the service you are staffing and press **TAKE CONTROL**. Confirm that the panel reports **YOU CONTROL**.
9. Press **RELEASE CONTROL** before leaving the position.
10. Use **RADAR** for traffic labels and map styling, and **TOOLS** for RBL measurements.

### Pilot setup

1. Install the same userscript.
2. Sign in and open GeoFS Beta 4.0's simulator page.
3. Tune the simulator's native **COM1** radio to the frequency used by the controller.
4. The fixed ATC voice is selected automatically when the browser voice list becomes available. There are no player voice settings.
5. Interact with the simulator once to unlock browser audio. Human ATC transmissions on the tuned COM1 frequency are spoken and remain readable in normal GeoFS chat. AI replies are different: they are voice-and-subtitle only and are never added to chat. A small read-only indicator shows the selected standard voice.

**Important:** Selecting a frequency in the Live Map ATC Desk does not remotely tune a pilot's COM1. Each pilot must tune their own native simulator radio.

---

## How the COM system works

GeoFS multiplayer chat is still the transport. ATC Desk attaches a COM frequency marker to messages; compatible ATC Desk clients interpret that marker locally.

- **Text:** human ATC messages remain readable in GeoFS multiplayer chat and are not hidden from players tuned to a different frequency. AI-generated replies are excluded from this chat path and are delivered privately as voice plus the top subtitle.
- **Voice:** the simulator-side script plays a controller transmission only when the pilot's native COM1 matches the message's COM frequency. Speech is generated locally through the browser/operating-system Speech Synthesis voices.
- **ATC console highlighting:** pilot messages are highlighted when their frequency matches the controller console's currently selected channel. Other messages remain in the chat history.
- **Pilot frequency tagging:** the simulator-side script reads GeoFS COM1 and adds its frequency marker to outgoing pilot chat when the resulting message remains within the supported message length.
- **Public messages:** an empty frequency field sends a normal public chat message without virtual COM voice routing.

This is a role-play communication layer built on chat metadata. It is not a real radio transmitter, a voice conference system or a simulation of radio propagation.

---

## Fixed local ATC voice

ATC Desk 4.25 uses one fixed local voice profile. Players cannot select a different voice or change its speed, pitch, volume, pronunciation rules or radio effects.

### Automatic voice selection

The addon inspects the English voices exposed by the browser/operating system and selects one using a fixed quality-priority score:

1. Voices explicitly identified as **Natural**, **Neural**, **Premium** or **Enhanced**.
2. Newer Microsoft natural voices when exposed by the system.
3. Google US English when available.
4. Established English platform voices (for example, common Apple voices).
5. Other English voices, preferring en-US and then other English locales.

The selected voice is displayed in a small read-only **ATC VOICE · FIXED STANDARD** indicator. Old voice preferences saved by previous releases are deliberately ignored.

### Fixed speech profile

All pilots use the same addon-controlled settings: English (US) target language, 0.93 speech rate, neutral pitch, full speech volume, aviation pronunciation normalization enabled, and radio opening/closing effects enabled.

Aviation normalization covers common airline callsigns, phonetic letters, runway designators, headings, flight levels, altitude instructions, QNH/QFE, squawk codes, time groups and COM frequencies. For human ATC transmissions, the original message remains unchanged in chat and subtitles; only the spoken copy is normalized. AI replies have no chat copy and are displayed in the top subtitle.

### Radio sound effects and technical limitation

Short, filtered VHF-style squelch/static bursts play immediately before and after the spoken message. The Web Speech API sends synthesized speech directly to the system audio output and does not expose a PCM stream for this userscript to process. Therefore the addon cannot apply a true 300–3400 Hz equalizer or dynamic compressor to the speech itself. The radio bursts are separate sound effects, not filtering of the voice.

### Important voice consistency note

The addon does not let players choose the voice, but local speech voices are supplied by each player's browser and operating system. The automatic priority is the same for everyone; the exact voice can differ between devices if they expose different voice inventories. If every player must hear the exact same identical voice, a shared neural TTS service or a bundled speech engine would be required. The local speech voice remains independent of the optional AI Worker: ATC voice playback itself requires no TTS cloud service, token or separate endpoint.

If no English voice is exposed, subtitles remain available. Human ATC text remains available in chat; AI replies remain voice/subtitle-only and will not be copied into chat. Spoken audio may not work until an English system voice is installed and the browser is restarted.

The implementation uses the browser's [SpeechSynthesis `getVoices()` API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/getVoices) and listens for the [`voiceschanged` event](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis/voiceschanged_event). The browser/OS supplies the actual voice synthesis engine.

## Human ATC presence and position takeover

Version 4.23 introduced human controller presence and per-position takeover. Version 4.29.0 adds a shared Cloudflare airport coordinator for multi-service AI role-play, traffic conflict alerts and runway departure/arrival queues.

### Controller workflow

1. Open the **ATC** tab on the Live Map.
2. Load an airport in **AIRPORT** so its published frequency positions are available.
3. Select one position (for example, Tower, Ground or Approach). The selection also tunes the ATC Desk COM field to that frequency.
4. Press **TAKE CONTROL**. The client sends a claim through GeoFS multiplayer chat and waits five seconds for competing claims to arrive and be arbitrated.
5. When the claim is accepted, the panel shows **YOU CONTROL** and sends a presence heartbeat every 10 seconds.
6. Press **RELEASE CONTROL** when finished. If the controller disconnects or stops sending heartbeats, the position expires after 35 seconds and returns to an unstaffed state.

A controller can hold one position at a time. Changing airport or tuning away from the controlled service releases the position. The ATC roster displays each airport service as either occupied by a human controller or unstaffed.

### Handover model and current scope

- Presence is tracked **per airport, service and frequency**. A human Tower controller does not take Approach or Ground offline.
- Human presence has priority by design. Version 4.24 checks the human owner before an AI request and again after the model response.
- Simultaneous claims are compared using GeoFS server time and a deterministic controller/session tie-break. Because the current implementation uses the multiplayer chat transport rather than a dedicated authoritative lock server, this is a best-effort distributed lease, not a guaranteed server-side reservation.
- Human-presence and AI control frames are filtered by version 4.25+ clients. For the shared 4.29.0 traffic picture and proactive alerts, all participating pilots should use userscript 4.29.0.
- If the AI Worker is configured and the 4.29.0 airport coordinator is online, supported AI services can share traffic and runway-sequence state directly through Cloudflare. A Live Map dispatcher tab is not required for pilot requests.

This feature is for GeoFS simulation and role-play only. It must not be used for real-world air traffic control.

## Multi-service AI ATC, traffic conflicts and runway sequencing

The private AI panel is served directly by the project's Cloudflare Worker. Gemini is used for conversational role-play; deterministic checks and the shared airport coordinator handle runway sequence state and in-game traffic conflicts.

### Per-airport coordination (4.29.0)

The Worker creates one SQLite-backed Durable Object for each airport ICAO. It stores:

- Recent pilot telemetry and fresh multiplayer tracks.
- Explicit departure and arrival queue requests, ordered by request time for each physical runway; reciprocal directions such as 09L and 27R share one sequence and runway lock.
- A shared runway-operation lock so two Tower requests cannot simultaneously receive a simulated runway operation on the same runway.
- Short-lived leases so abandoned queue entries and stale operations do not remain indefinitely.

Pilots join the queue by making an explicit request and including the runway. Examples:

- Tower: “request departure sequence runway 09L”
- Approach or Tower: “request arrival sequence runway 09L”

A landing-clearance request on Tower also creates or refreshes an arrival entry. A takeoff-clearance request creates or refreshes a departure entry. Queue order is FIFO per physical runway; reciprocal directions share the same sequence, and arrivals and departures share the order by request time. This is a simple game sequencing model, not an algorithm for real-world arrival/departure priorities.

### Traffic conflict monitoring

Simulator clients send a compact telemetry heartbeat every 10 seconds while a supported airport/service context is active. The endpoint updates the shared Durable Object without calling Gemini and does not change the Live Map refresh rate.

The coordinator checks fresh multiplayer positions, altitude, speed and heading to identify converging game traffic. It can return a conflict alert and hold a simulated runway request. Stale tracks are not treated as current evidence. A runway lock for a departure is released after a fresh airborne phase change; an arrival lock remains through touchdown until fresh telemetry confirms the aircraft has left the charted runway segment. Queue position changes and conflict advisories can be announced through the private AI voice/subtitle channel.

### Proactive Approach traffic avoidance (4.31.1)

Approach no longer waits for a pilot to ask for a new vector when the airport coordinator detects converging GeoFS multiplayer tracks. On a fresh conflict, the pilot-side client requests an immediate game-only heading correction from the Worker. The request includes the other aircraft's current track, projected conflict data, the active flight plan and the current destination. Approach uses those data to suggest a corrective heading and, when useful, an altitude target while keeping the route and destination in view.

The existing 10-second telemetry heartbeat drives this process; it does not add a fast map-polling loop. A five-minute per-airport cooldown prevents repeated vectors for the same unresolved traffic picture. After two consecutive heartbeat updates no longer show the conflict, the client asks Approach to resume the arrival sequence toward the selected destination runway and starts a fresh chart-validated vector plan.

A vector is not generated when the coordinator cannot confirm a current conflict or when the Worker cannot validate a useful heading. In that case the panel reports that the conflict remains unconfirmed and does not invent an avoidance vector. Human Approach control always takes priority. These are game-only advisories based on incomplete multiplayer tracks; they do not guarantee conflict detection or separation.

### Flight-plan-aware instructions (4.31.1)

When the GeoFS flight plan is loaded, the simulator client reads its ordered waypoints and includes them with AI requests and telemetry. The reader uses the GeoFS flight-plan controller exposed by the simulator, and sends the waypoint identifier/type, coordinates, altitude target, speed target and heading when available. It is read-only: ATC Desk does not change the route, insert waypoints, or operate the autopilot.

The AI uses the active route to preserve the pilot's destination, select the next waypoint, respect available altitude/speed targets, infer a departure runway from the DPT waypoint and, for arrivals, infer a destination runway from the DST waypoint and charted runway geometry. If the plan is absent or does not contain enough information, the AI must not invent destinations or waypoints; it uses information explicitly supplied by the pilot or asks one essential clarification.

### Continuous departure support (4.31.1)

When COM1 is tuned to Ground, the aircraft is positively confirmed on the ground, and the airport chart provides a connected taxi route, the client starts a local departure session. It prefers a usable DPT waypoint from the active GeoFS flight plan; when no plan is loaded, it may use a clear METAR wind direction and charted runway geometry to select a departure runway. If neither source supports a clear runway choice, it asks for one confirmation:

1. **Ground:** sends the chart-derived taxi route automatically. A complete route ends at a charted holding point. A partial route ends at a charted taxiway node; the session stops there and does not imply runway entry.
2. **Tower:** on reaching a charted holding point, the client automatically tunes the published Tower frequency and joins the shared departure sequence. Tower reports sequence status and keeps the aircraft holding short. It does not issue takeoff clearance automatically; the pilot must explicitly request the simulated takeoff operation.
3. **Departure:** after GeoFS telemetry positively confirms the aircraft airborne and climbing away from the airport, COM1 switches to the published Departure frequency when available. Departure then provides route-aware vectors and targets for the next flight-plan waypoint. The client advances to the following waypoint as each leg is completed.
4. **Control:** when the departure phase is complete (software threshold: at least 20 NM from the airport and 3,000 ft above airport elevation, or 10,000 ft above airport elevation), the client hands off to the listed Control frequency when available.

The session checks for a flight-plan change, COM1 change, human controller takeover, touchdown, missing chart route and expiry. It runs locally on the existing context monitor and airport telemetry heartbeat; no new Live Map polling loop is created. If the route is incomplete or a required frequency is not published, the client stops at the last verified stage rather than inventing the next instruction.

### Human controller priority and private replies

- A human controller on the exact service/frequency takes priority. Proactive AI conflict and queue announcements are suppressed while that position is staffed.
- AI replies are voice/subtitle only and are not posted to GeoFS shared chat.
- Only the addressed simulator client with the matching multiplayer identity and tuned COM1 receives the private reply.
- The current userscript performs the 10-second telemetry heartbeat locally. It does not create a new rapid map-polling loop.

### Important limitations

- Queue membership is explicit: the system does not infer a departure intention solely because an aircraft is parked near a taxiway or runway.
- Sequence order is first-requested per physical runway; reciprocal directions share the same queue and lock, and departures and arrivals are sequenced by request time. The system does not model real-world arrival/departure priority, wake turbulence or published separation procedures.
- Conflict alerts use coarse GeoFS gameplay heuristics, not real-world separation minima. They depend on fresh multiplayer data and do not guarantee that every conflict is detected.
- Intersecting-runway coordination, closures, temporary restrictions and all airport surface traffic rules are not modelled.
- Occupancy checks require fresh, confirmed ground telemetry for another aircraft. A missing or stale snapshot cannot prove that a runway is clear.
- All actions and messages are for GeoFS role-play only and have no real-world validity.

## AI Worker deployment

The AI feature requires a project-maintained Cloudflare Worker. The Gemini credential stays in the Worker secret; it is never placed in the userscript.

For version 4.31.1, deploy the updated `ai-worker/worker.mjs` while retaining the existing `ai-worker/airport-traffic-coordinator.mjs`, `ai-worker/wrangler.toml`, all Durable Object bindings and migrations. This release adds no Durable Object class, binding, migration or secret.

After deployment, the Worker health endpoint must report `workerBuild: "4.31.1"` and `airportTrafficCoordinator: true`. The matching 4.31.1 userscript checks the Worker build before enabling AI. See [AI_ATC_SETUP_v4.31.1.md](AI_ATC_SETUP_v4.31.1.md) for deployment, installation and automatic-vector verification.

The starter Worker limits are 12 requests per pilot per hour, 30 per IP per hour, 500 requests per day and 5,000 per month across the community. The 10-second telemetry endpoint does not call Gemini and has its own per-pilot Durable Object throttle. These request caps are not guaranteed spend caps; the maintainer should also monitor provider usage and configure budget alerts. CORS origin checks and a pseudonymous player hash are not authentication; the public endpoint is not abuse-proof.

## Interface guide

| Tab | Main controls | Purpose |
|---|---|---|
| **RADAR** | Dark radar, hide background, hide non-aviation overlays, Data Blocks, leader lines, 1/2 min projection | Traffic picture and map presentation |
| **AIRPORT** | ICAO, Load, Clear, chart layer toggles, zoom, Fit Airport | Airport diagram, runway/taxiway/gate labels, METAR/frequency load trigger |
| **TOOLS** | Set Point A, Set Point B, Clear, magnetic variation override | Range and bearing measurement |
| **COMMS** | Chat, channel selector, COM frequency, Send, Update Now, Clear Chat, METAR refresh, ATIS builder | Controller communications and weather/ATIS tools |
| **ATC** | Position selector, Take Control, Release Control, controller roster | Human controller presence and per-position ownership |

The panel can be collapsed using the **ATC DESK** button. The active tab is remembered locally. The last airport ICAO, tuned frequency and ATIS information letter are also stored in browser local storage where applicable.

---

## Data sources and attribution

ATC Desk retrieves data from independent third-party sources. Availability, coverage and accuracy depend on those providers.

| Data | Source | Use in ATC Desk |
|---|---|---|
| Airport communication frequencies | [OurAirports frequency CSV](https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv) and [data dictionary](https://ourairports.com/help/data-dictionary.html) | One representative frequency per service category |
| Airport diagrams | [GeoFsRampRadar charts](https://github.com/machpoint82/GeoFsRampRadar) | Runways, taxiways, gates, pavements and chart-supplied holding points |
| METAR | [Datamask Aviation API](https://www.datamask.org/api-docs), sourced from public aviation weather feeds including NOAA NWS OPMET | Raw and decoded airport weather |
| Magnetic declination | [randomapi.dev](https://randomapi.dev/) magnetic-declination endpoint | Automatic magnetic bearing in the RBL tool |
| Multiplayer transport | GeoFS Beta 4.0 multiplayer services | Chat exchange and player/map updates |

The GeoFsRampRadar chart repository identifies its chart data as MIT-licensed. That licence applies to the referenced chart project/data as stated by its maintainer; it does **not** automatically define the licence for this ATC Desk userscript.

OurAirports documents its frequency CSV as a community-maintained dataset. Its frequency type field is not a fully controlled vocabulary, and a single airport can have multiple records for a service. ATC Desk's one-frequency-per-service selection is a convenience for role-play, not an authoritative assignment of operational sectors.

METAR API attribution: **NOAA NWS · Datamask Aviation**. See the [Datamask API documentation](https://www.datamask.org/api-docs) for endpoint details and its own usage/safety notice.

---

## Performance and network behaviour

- Chat polling is normally scheduled every **2 seconds**.
- Human ATC presence heartbeats are queued every **10 seconds** while a position is held; remote leases expire after **35 seconds** without a heartbeat.
- The native GeoFS multiplayer map updater is configured for **1050 ms**. ATC Desk uses the native GeoFS aircraft markers and taps the native map response for Data Block positioning; it does not draw duplicate aircraft icons.
- Data Blocks redraw locally every **250 ms** and do not issue their own network requests.
- METAR refreshes every **60 seconds** for the currently loaded ICAO.
- The airport frequency CSV is downloaded on demand and cached in memory for the current page session.
- Airport chart JSON is downloaded only when an ICAO chart is requested.
- The RBL magnetic-declination lookup is requested when a magnetic bearing is needed and cached locally in memory for up to six hours per location/date key.
- HTTP 429 responses from the GeoFS multiplayer service trigger an automatic polling back-off.

External requests may fail because of provider outages, network connectivity, CORS policy changes or missing airport records. The status text in each panel reports the relevant loading/error state.

---

## Known limitations

- Airport frequency records are sourced from OurAirports, not from an official GeoFS frequency feed. They may be incomplete, outdated or grouped differently from current local procedures. Verify them against current official AIP charts or other authorised publications; do not use this dataset for real-world operations.
- One frequency per service intentionally hides additional sectors and duplicate entries. The chosen frequency is a deterministic representative, not necessarily the frequency appropriate for every position or phase of flight.
- Airport diagram coverage varies by ICAO. Hold-short markers are drawn only when the chart source provides their coordinates.
- Hiding the geographic background removes the raster tile layer as a whole; individual roads or labels baked into those tiles cannot be hidden separately.
- Deep zoom can enlarge the last available raster tile level; it does not provide higher-resolution source imagery.
- Data Block labels can be hidden when many aircraft are close together. The underlying native GeoFS aircraft markers remain visible.
- Leader lines are simple short-term projections from available speed and course/heading data. They do not account for future turns, wind, navigation routes or ATC clearances.
- Voice playback depends on browser speech-synthesis support, an available English voice and user-gesture audio unlocking. All players get the same automatic voice-priority policy and fixed speech profile, but the exact selected voice can differ by operating system/browser voice inventory. Radio effects are separate squelch/static bursts; the addon cannot equalize or compress the native speech audio because the Web Speech API does not expose that audio stream. Voice playback is supplemental. Human ATC text remains available in the shared chat; AI replies are intentionally voice/subtitle-only and have no chat record.
- On the simulator page, ATC Desk sets the native GeoFS AI ATC level to zero while the human-ATC voice bridge is active. It saves the previous ATC level/enabled state and attempts to restore it when the page is unloaded. If the page is forcibly terminated, verify your simulator ATC preference after reopening GeoFS.
- The script relies on GeoFS Beta 4.0 internal JavaScript APIs, which may change without notice.

**Not for real-world aviation use.** This project is a flight-simulation and role-play aid. It is not certified for navigation, separation, flight planning, operational weather decisions or real ATC communications. Always use authorised, current aviation publications and services for real operations.

---

### AI coordination deployment and limitations

- AI coordination requires Worker 4.29.0, the AIRPORT_TRAFFIC_COORDINATOR binding and the v3 SQLite migration. An older Worker intentionally fails the new client health check.
- All participating pilots should use userscript 4.29.0 for their own telemetry to contribute to the shared airport picture.
- The coordinator receives one heartbeat every 10 seconds per active simulator client. It is designed to avoid extra map polling and does not call Gemini for telemetry.
- A queue entry must be explicitly requested. It expires after three minutes without refresh; temporary runway-operation locks expire after two minutes without fresh telemetry.
- The coordinator is shared by ICAO and uses the runway geometry supplied by the loaded chart. Missing or inaccurate charts can limit occupancy checks.
- Multiplayer snapshots can be incomplete or stale. The coordinator never treats stale traffic as proof that no traffic exists.
- The public Worker endpoint uses CORS, validation and rate limits, but CORS and a pseudonymous player hash are not authentication.
- All controller and pilot instructions are GeoFS game role-play only. They are not real-world ATC instructions or separation assurance.

## Troubleshooting

### The panel does not appear

- Confirm that Tampermonkey is enabled and GeoFS ATC Desk is enabled in its dashboard.
- Confirm that the page URL is one of the GeoFS Beta 4.0 pages listed in [Installation](#installation).
- Sign in to GeoFS Beta 4.0, then fully reload the page.
- Disable older or duplicate ATC Desk versions.

### The panel says that GeoFS APIs or the session are missing

The script needs a signed-in GeoFS session and the Beta 4.0 multiplayer interfaces. Sign in first, wait for the page to finish loading, and reload the page. A simulator-only tab does not replace the Live Map controller session.

### Airport frequencies are missing

- Check that the ICAO code is exactly four characters.
- Try loading the airport again after checking your connection.
- Some airports have no frequency records in the public dataset.
- If no records are returned, enter a valid COM frequency manually.

### The airport diagram is missing

Chart coverage is not universal. The ICAO may not have a JSON diagram in the community chart repository. METAR and frequency requests are independent of chart availability, so those panels may still load.

### METAR is unavailable

The upstream service may have no report for the requested station or may be temporarily unavailable. Use **REFRESH METAR** later and consult an authorised weather source for operational information.

### ATC voice is not playing

- Make sure the simulator-side userscript is installed and active on `geofs.php`.
- Confirm that the pilot's native COM1 matches the frequency selected by the controller.
- Click or press a key in the simulator to unlock audio.
- Check the read-only **ATC VOICE** indicator. If it reports that no English system voice is available, install an English text-to-speech voice through the operating system and restart the browser.
- Inspect the browser console for `Fixed local ATC voice selected` or speech synthesis errors if playback does not start.
- Check that the pilot's native COM1 matches the ATC transmission frequency.
- Remember that public chat messages without a COM frequency are not routed to virtual COM voice.

### Chat or map updates are delayed

Check the status line and server response time. GeoFS may respond slowly or rate-limit requests. The script increases its retry delay after HTTP 429 responses; avoid running duplicate userscript versions or adding a second map polling loop.

---

## Contributing and bug reports

Bug reports are most useful when they include:

- ATC Desk version (currently `4.31.1`)
- GeoFS page type (`map.php` or `geofs.php`)
- Browser and userscript manager versions
- Airport ICAO, if the issue concerns airport data
- Steps to reproduce the issue
- Relevant console error text, with account identifiers, session IDs and other private information removed

Feature suggestions are welcome. Please keep requests specific and indicate whether they affect the Live Map controller, the simulator-side pilot integration, or both.

---

## Project status

GeoFS ATC Desk is an independent community userscript. It is not affiliated with or endorsed by GeoFS, OurAirports, Datamask Aviation or the maintainers of GeoFsRampRadar. Third-party names and services belong to their respective owners.


## Automatic Approach vector updates

Version 4.31.1 lets Approach prepare a short, chart-validated sequence of follow-on vectors with the first vector request. The pilot receives each update automatically when the aircraft reaches its planned distance from the charted runway threshold; no repeated prompt or additional Gemini request is needed. The sequence stops on COM frequency change, human-controller takeover, touchdown, a significant move away from the planned arrival, or session expiry. The plan is rejected when the requested runway or threshold is not in the loaded chart.

These instructions are for GeoFS role-play only. They are not real-world ATC procedures or flight guidance.

## AI ATC delivery: private voice only

AI-generated replies do **not** use GeoFS multiplayer chat. The simulator-side ATC Desk panel sends a bounded private request to the Cloudflare Worker. Validated replies and automatically triggered Approach vector updates are routed through the recipient-keyed private channel and delivered locally as speech/subtitles. The airport coordinator continues to handle proactive traffic and queue advisories. The pilot sees the ATC subtitle and hears the fixed ATC voice; AI replies are not inserted into the public GeoFS chat.

Human ATC transmissions are unchanged: human controller messages continue to use the normal frequency-wide COM/chat path. Pilot requests are still detected from the existing frequency-tagged GeoFS pilot chat messages; those pilot-originated messages may remain visible in chat. This change suppresses **AI outbound replies**, not pilot-originated requests or human ATC messages.

The current AI integration requires Worker 4.31.1, the existing `AI_PRIVATE_CHANNEL` binding and `v2` migration, plus the existing `AIRPORT_TRAFFIC_COORDINATOR` binding and `v3` migration. See [AI_ATC_SETUP_v4.31.1.md](AI_ATC_SETUP_v4.31.1.md).
