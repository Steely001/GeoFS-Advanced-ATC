# GeoFS ATC Desk

**A multiplayer ATC console and airport-surface toolkit for GeoFS Beta 4.0.**

GeoFS ATC Desk adds a controller-oriented panel to the GeoFS Live Map, with multiplayer chat, frequency-aware virtual COM, airport surface diagrams, METAR/ATIS tools, radar data blocks and range-and-bearing measurements.

> **Current userscript:** `4.28.3`  
> **Current AI Worker build:** `4.28.5`  
> **Target platform:** GeoFS **Beta 4.0**  
> **Userscript manager:** Tampermonkey  
> **Project scope:** flight simulation and ATC role-play only.  
> **Release details:** [README_4.28.3.md](README_4.28.3.md) · [installation and verification](AI_ATC_SETUP_v4.28.3.md) · [changelog](CHANGELOG_4.28.3.md)

---

## Table of contents

- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [How the COM system works](#how-the-com-system-works)
- [Fixed local ATC voice](#fixed-local-atc-voice)
- [Human ATC presence and position takeover](#human-atc-presence-and-position-takeover)
- [Hybrid AI Ground and Tower](#hybrid-ai-ground-and-tower)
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
2. Open [`GeoFS_ATC_Desk_v4.25.user.js`](GeoFS_ATC_Desk_v4.25.user.js) in this repository.
3. Open the **Raw** view. Tampermonkey should display its userscript installation page.
4. Select **Install**.
5. Sign in to GeoFS Beta 4.0 and reload the Live Map.
6. Open the simulator page as well when you want to use the pilot-side COM voice integration.

Once this repository is published, the direct installation URL will follow this pattern:

```text
https://raw.githubusercontent.com/<GITHUB-OWNER>/<REPOSITORY-NAME>/main/GeoFS_ATC_Desk_v4.25.user.js
```

Replace the two placeholders with the actual GitHub owner and repository name.

### Updating from an earlier release

1. Disable or remove older GeoFS ATC Desk userscripts in Tampermonkey.
2. Install the new version from the repository's Raw view.
3. Fully reload the GeoFS Live Map and simulator tabs.

Do not run multiple ATC Desk versions at the same time. Version 4.25 contains duplicate-version guards for earlier releases.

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

Version 4.23 introduced human controller presence and per-position takeover. Version 4.24 builds on that lease system with a companion AI dispatcher for unstaffed Ground and Tower services.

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
- Human-presence and AI-dispatcher control frames are filtered by version 4.25+ clients. Older addon versions may display internal control frames; all participants should update to 4.25.
- If the AI Worker is configured and an eligible Live Map dispatcher is online, an unstaffed Ground or Tower position may be handled by the AI. Approach, Departure and Center/Control remain unstaffed unless a human takes them.

This feature is for GeoFS simulation and role-play only. It must not be used for real-world air traffic control.

## Hybrid AI Ground and Tower

Version 4.24 introduced an optional AI dispatcher for unstaffed **GROUND** and **TOWER** positions. The model is Gemini 3.5 Flash-Lite, called through a project-maintained Cloudflare Worker. The Gemini key stays in the Worker secret; it is never placed in the userscript or distributed to pilots.

### How the AI dispatcher works

1. A signed-in Live Map session loads an airport's frequency list and airport surface chart.
2. The configured AI Worker is checked through its `/health` endpoint.
3. Eligible Live Map sessions elect one dispatcher for that airport using the `GAF24` multiplayer control frame.
4. The elected session watches frequency-tagged pilot messages on the loaded airport's Ground and Tower channels.
5. Before calling the model, it checks that no human owns the exact airport/service/frequency position.
6. It sends a short, bounded context to the Worker: airport ICAO, service, frequency, callsign, pilot request, fresh aircraft data, chart facts and METAR where available.
7. After the model responds, the dispatcher checks human presence again. If a human has taken over while the model was processing, the AI response is discarded.
8. The reply is sent as a targeted virtual-COM packet. Only the addressed ATC Desk simulator client whose COM1 matches the frequency plays the voice.

One Live Map tab acts as the dispatcher for one airport. Its heartbeat is sent every 10 seconds; the lease expires after 35 seconds if the tab closes or stops communicating. Another eligible Live Map session can then be elected. The dispatcher is a browser tab, not an always-on server process.

### Supported services and limits

| Service | AI role in 4.25 |
|---|---|
| Ground | Can acknowledge requests and, when a route can be traced through the loaded community taxi-network graph to a matching holding point, construct a chart-derived taxi-to-holding-point message ending in **HOLD SHORT**. If no path is found, it asks for missing information and tells the pilot to remain in position. |
| Tower | Informational acknowledgements only. It does not issue takeoff, landing, line-up, runway-entry, runway-crossing, runway-vacating or go-around clearances. Those requests require a human Tower controller. |
| Approach / Departure / Control | Not AI-operated in this release. A human controller can still take these positions. |
| Emergencies / distress | The AI does not handle emergency traffic and refers the pilot to a human controller. |

AI requests are considered only when the pilot's multiplayer aircraft data is fresh and within the local service-range checks (Ground: 2.5 NM / 2,500 ft; Tower: 12 NM / 12,000 ft). The client also applies a per-pilot response cooldown.

**Ground route limitation:** the route finder uses the loaded community chart's graph and holding-point data. It does not validate live traffic, runway occupancy, airport closures, one-way taxi restrictions or official airport procedures. Treat any route as an in-simulator chart-derived suggestion only. The AI is not an operational controller.

### Private AI voice and on-screen subtitle

AI replies include the COM frequency plus a pseudonymous recipient hash. ATC Desk 4.25+ simulator clients receive the reply through a dedicated recipient-keyed WebSocket and check the matching identity plus native COM1 before playback.

AI replies do not travel through GeoFS shared multiplayer chat. Only the addressed simulator client receives the AI message through the Worker-backed private voice channel; it appears as speech and a top subtitle. Human ATC messages remain frequency-wide chat/COM broadcasts. Pilot-originated requests are still detected from the existing frequency-tagged GeoFS chat messages and may remain visible.

### Human takeover behaviour

- If a human owns the exact position, the AI does not send a reply on that position.
- If a human takes over while the model is responding, the dispatcher checks again and drops the AI reply.
- If a human releases the position or their presence lease expires, the position becomes eligible for AI replies again, provided the Worker and airport data remain available.

## AI Worker deployment

The AI feature is **not ready immediately after installing the unconfigured source userscript**. The project maintainer must deploy the companion Worker once and replace the placeholder `AI_ATC_ENDPOINT` in the community userscript with the deployed URL. After the maintainer publishes that configured build, pilots do not need a personal token, API key, cloud account or extra setup.

See [`AI_ATC_SETUP.md`](AI_ATC_SETUP.md) for the full setup. In brief:

1. Create a Gemini API key for the project and store it as the Cloudflare Worker secret `GEMINI_API_KEY`.
2. Deploy `worker.mjs` using the included `wrangler.toml` and its SQLite-backed rate limiter.
3. Replace `https://YOUR-AI-WORKER.workers.dev/v1/respond` in the userscript with the deployed Worker URL.
4. Publish the configured userscript and have all participants install version 4.25 or later.
5. Keep at least one signed-in Live Map session open with the airport's frequencies and chart loaded.

The starter Worker limits are 12 requests per pilot per hour, 30 per IP per hour, 500 requests per day and 5,000 per month across the community. These are request caps, not guaranteed spend caps; the maintainer should also monitor provider usage and configure budget alerts. CORS origin checks are not authentication, and the pseudonymous player hash is not a cryptographic identity. The public endpoint is rate-limited but not abuse-proof.

The Gemini free tier may use submitted content to improve Google products; the paid tier states that submitted content is not used for product improvement. Review the current [Gemini API pricing and data-use terms](https://ai.google.dev/gemini-api/docs/pricing) before public deployment. The Worker sends role-play chat text and limited game context only; users should not include personal or sensitive information in simulator chat.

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

### Hybrid AI ATC limitations

- AI is optional and requires a project-maintained Worker. The repository userscript intentionally contains a placeholder Worker URL until the maintainer deploys the service.
- One Live Map browser tab must remain open with the airport frequency list and chart loaded; it acts as the airport dispatcher. This is not a standalone always-on server.
- The AI supports Ground and Tower only. Tower is informational and does not issue runway-operation clearances. Approach, Departure and Control are not AI-operated.
- The Ground route graph does not validate live traffic, runway occupancy, closures, one-way restrictions or official procedures. It is for GeoFS role-play only.
- AI replies are voice/subtitle only and are not posted to GeoFS chat. Pilot-originated requests and human ATC messages retain their existing chat behavior.
- The Worker uses a public endpoint with CORS, validation and rate limits. CORS and a pseudonymous player hash are not authentication; the endpoint is not abuse-proof.
- Position arbitration and dispatcher election use leases over GeoFS multiplayer chat, not a dedicated authoritative locking service. The five-second settlement and deterministic ordering are best-effort.
- All controllers and pilots should use ATC Desk 4.25+ so the internal GAF23/GAF24 frames are filtered and the private AI voice channel is available.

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

- ATC Desk version (currently `4.25.0`)
- GeoFS page type (`map.php` or `geofs.php`)
- Browser and userscript manager versions
- Airport ICAO, if the issue concerns airport data
- Steps to reproduce the issue
- Relevant console error text, with account identifiers, session IDs and other private information removed

Feature suggestions are welcome. Please keep requests specific and indicate whether they affect the Live Map controller, the simulator-side pilot integration, or both.

---

## Project status

GeoFS ATC Desk is an independent community userscript. It is not affiliated with or endorsed by GeoFS, OurAirports, Datamask Aviation or the maintainers of GeoFsRampRadar. Third-party names and services belong to their respective owners.


## AI ATC delivery: private voice only

Starting with **4.25**, AI-generated replies do **not** use GeoFS multiplayer chat. The elected Live Map AI dispatcher sends the validated reply to the companion Cloudflare Worker, which routes it through a dedicated recipient-keyed WebSocket channel. Only the simulator client connected under the matching pseudonymous GeoFS player key can receive it. The pilot hears the fixed ATC voice and sees the top-of-screen ATC subtitle; the AI reply is not inserted into the public chat or the ATC Desk chat log.

Human ATC transmissions are unchanged: human controller messages continue to use the normal frequency-wide COM/chat path. Pilot requests are still detected from the existing frequency-tagged GeoFS pilot chat messages; those pilot-originated messages may remain visible in chat. This change suppresses **AI outbound replies**, not pilot-originated requests or human ATC messages.

The private voice channel requires the updated 4.25 Worker deployment, including the `AI_PRIVATE_CHANNEL` Durable Object binding and the `v2` migration. See [AI_ATC_SETUP.md](AI_ATC_SETUP.md).
