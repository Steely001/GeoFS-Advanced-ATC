import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../GeoFS_ATC_Desk_v4.32.0.user.js', import.meta.url), 'utf8');
const services = [
  'CLEARANCE', 'GROUND', 'TOWER', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL',
  'ATIS', 'WEATHER', 'FLIGHT SERVICE', 'RADIO OUTLET', 'CTAF', 'UNICOM', 'RAMP'
];
const setMatch = source.match(/const AI_ATC_SUPPORTED_SERVICES = new Set\(\[([\s\S]*?)\]\);/);
assert.ok(setMatch, 'AI service set should exist');
for (const service of services) assert.ok(setMatch[1].includes(`'${service}'`), `Missing client service ${service}`);
const profilesMatch = source.match(/const AI_ATC_SERVICE_PROFILES = Object\.freeze\(\{([\s\S]*?)\n  \}\);/);
assert.ok(profilesMatch, 'Service profiles should exist');
for (const service of services) {
  const key = service.includes(' ') ? `'${service}'` : service;
  assert.ok(profilesMatch[1].includes(`${key}:`), `Missing software profile ${service}`);
}
assert.match(source, /function atcPresenceStationKey\(station\)[\s\S]*?atcPresenceServiceName\(station\.service\)/,
  'Human-owner lookup must normalize the service key, including Flight Service and Radio Outlet');
assert.match(source, /\.slice\(-9, -1\)[\s\S]*?role: entry\.kind === 'pilot' \? 'user' : 'model'/,
  'AI panel should send recent same-frequency conversation context');
assert.match(source, /profile\.requiresChart && !chart/,
  'Only chart-dependent services should be blocked when no chart is available');
assert.match(source, /simulationMode: 'GEOFS_ROLEPLAY'/,
  'Pilot requests must be explicitly marked as GeoFS-only simulation');
assert.match(source, /onGround: isAiAircraftConfirmedOnAirportGround\(liveAircraft, stationContext\)/,
  'Pilot requests must transmit the airport-elevation-validated ground-contact state');
assert.match(source, /animation\.groundContact, animation\.onGround, aircraft\.groundContact, aircraft\.onGround\][\s\S]*?value === true \|\| value === 1 \|\| value === '1'/,
  'GeoFS ground contact must accept both boolean true and numeric 1 representations');
assert.match(source, /onGround: isAiAircraftConfirmedOnAirportGround\(aircraft, context\)/,
  'Coordination heartbeats must use the same validated ground-contact state');
assert.match(source, /isAiAircraftConfirmedOnAirportGround\(liveAircraft, stationContext\)/,
  'The pilot panel must confirm local ground contact before calculating a taxi route');
assert.match(source, /normalizedResult\.groundBlocked === true/,
  'The pilot panel must honour a Worker ground block and never format a taxi route over it');
assert.match(source, /Math\.abs\(Number\(aircraft\.altitudeFt\) - airportElevationFt\) > 150/,
  'The ground-contact check must compare aircraft altitude with airport elevation');
assert.match(source, /async function loadAiPilotAirportFrequencyDirectory/,
  'The pilot frequency directory must load independently from COM1 tuning');
assert.match(source, /candidates\.sort\(\(a, b\) => a\.distanceNm - b\.distanceNm/,
  'The directory should auto-detect the nearest airport with listed frequencies');
assert.match(source, /frequencies loaded\. Select a service below to tune COM1/i,
  'A manually selected airport must show frequencies before the player tunes COM1');
assert.match(source, /renderAiPilotAirportFrequencyDirectory/,
  'The pilot AI ATC panel must show the selected airport frequency directory');
assert.match(source, /tuneNativeCom1Frequency\(frequency\)/,
  'The pilot can tune COM1 directly from the listed airport frequencies');
assert.match(source, /trafficSnapshot: getGeoFsSimulationTrafficSnapshot\(liveAircraft\)/,
  'AI request must include the current GeoFS multiplayer traffic snapshot');
assert.match(source, /runwayGeometry/,
  'AI request must include chart runway geometry for simulation traffic checks');
assert.match(source, /frequencies,/,
  'AI airport context must include listed frequencies for simulated handoffs');
assert.match(source, /freshMultiplayerData/,
  'Traffic snapshot must be based on recent multiplayer updates');
assert.doesNotMatch(source, /SIMULATION ONLY · NOT REAL ATC|CLOUDFLARE AI ONLINE|GeoFS SIM ATC · PRIVATE CHANNEL/i,
  'The requested diagnostic and brand banners must not appear in the visible UI');
assert.match(source, /UNIC:\s*\{ service: 'UNICOM'/, 'UNIC aliases must map to UNICOM');
assert.match(source, /APN:\s*\{ service: 'RAMP'/, 'APN aliases must map to Ramp');
assert.match(source, /WX:\s*\{ service: 'WEATHER'/, 'WX aliases must map to Weather');
assert.match(source, /APPCH:\s*\{ service: 'APPROACH'/, 'Approach aliases must be recognized');
assert.match(source, /Not listed in OurAirports:/, 'Missing service frequencies must be explicitly reported');
assert.match(source, /if \(!unique\.has\(item\.service\)\) unique\.set\(item\.service, item\)/, 'Only one canonical frequency per service must be retained');
assert.match(source, /DIR:\s*\{ service: 'DIRECTOR'/, 'Director frequency must map to its own service');
assert.match(source, /getAtcPresenceOwner\(\{ icao, service: aiPresenceService\(service\), frequency \}\)/,
  'The pilot-side request must check the human owner for the exact service/frequency');

assert.doesNotMatch(source, /Roads baked into raster tiles cannot be isolated/i, 'Raster explanation must be absent from Live Map UI');
assert.doesNotMatch(source, /Dark high-contrast style on/i, 'Radar diagnostic phrase must be absent from Live Map UI');
assert.doesNotMatch(source, /Human ATC always has priority on the exact service\/frequency/i, 'Long ATC explanatory paragraph must be absent from Live Map UI');
assert.doesNotMatch(source, /gaf20-theme-status|gaf20-theme-note|gaf24-ai-status|gaf23-atc-note/, 'Removed Live Map status nodes must not be created');
assert.doesNotMatch(source, /Cloudflare AI ONLINE/i, 'The old Cloudflare online banner must not be present');

assert.ok(!source.includes('airport airport ATC frequency'), 'No duplicated status label');
console.log('PASS: 14 client service profiles, human-presence normalization, per-service chart gating and conversation context.');
assert.match(source, /function getValidatedAiHandoff\(handoff, airport, currentService\)/,
  'The client must validate a handoff against the loaded airport frequency directory');
assert.match(source, /async function tuneNativeCom1Frequency\(frequencyValue\)/,
  'The client must tune the native GeoFS COM1 radio');
assert.match(source, /updateAiPilotPanelFrequency\(handoffTarget\.frequency, icao\)/,
  'A successful handoff must update the active AI frequency and preserve the current airport');
assert.match(source, /getValidatedAiHandoff\(normalizedResult\.handoff, airport, service\)/,
  'Only a validated Worker handoff may change COM1');
console.log('PASS: native COM1 handoff validation and automatic frequency switching.');

assert.match(source, /getValidatedAiHandoff\(\{ service: redirectService, frequency: target\.frequency \}, airport, service\)/,
  'Client-side Ground/Ramp redirects must use the same validated auto-handoff path');
assert.match(source, /state\.aiPilotPreferredStationIcao/,
  'The current airport should be preserved across the COM1 frequency change');

assert.match(source, /sendAiAirportCoordinationHeartbeat/,
  'The simulator must periodically send lightweight traffic updates to the airport coordinator');
assert.match(source, /function validateClientApproachPlan\(plan, airport, aircraft, distanceNm, initialReply\)/,
  'Approach follow-on vectors must be validated against a charted runway and current aircraft position');
assert.match(source, /APPROACH_VECTOR_MONITOR_MS = 1000/,
  'Approach vector schedules must be checked locally without repeated model requests');
assert.match(source, /const target = destinationPoint\([\s\S]*?session\.approachBearing \+ 180[\s\S]*?step\.targetDistanceNm[\s\S]*?const liveHeading = target[\s\S]*?initialBearingDegrees\(aircraft\.lat, aircraft\.lon/,
  'Every scheduled Approach vector must be recalculated from the live aircraft position on the approach side of the threshold');
assert.match(source, /plan\.initialTargetDistanceNm[\s\S]*?targetDistanceNm/,
  'Approach schedules must contain distance targets rather than static model-generated headings');
assert.match(source, /filter\(item => \{[\s\S]*?UNKNOWN[\s\S]*?\}\)\.slice\(0, 3\)/,
  'Unidentified multiplayer tracks must not create visible Approach conflict alerts');
assert.match(source, /aircraft\.lat == null \|\| aircraft\.lon == null/,
  'Scheduled vector delivery must depend on fresh aircraft position rather than unrelated speed or altitude fields');
assert.doesNotMatch(source, /!Number\.isFinite\(aircraft\.altitudeFt\) \|\| aircraft\.speedKnots == null/,
  'Missing optional telemetry fields must not silently block distance-triggered vector updates');
assert.match(source, /async function advanceApproachVectorSession\(\)/,
  'Approach must automatically deliver each scheduled vector when its distance trigger is reached');
assert.match(source, /deliverAiPanelMessage\([\s\S]*?session\.frequency[\s\S]*?stepReply/,
  'Automatic Approach updates must use the existing private radio delivery channel');
assert.match(source, /state\.approachVectorSession[\s\S]*?result\.approachPlan/,
  'A validated plan returned by the Worker must start a local automatic vector session');
assert.match(source, /getAtcPresenceOwner\([\s\S]*?aiPresenceService\('APPROACH'\)/,
  'Automatic vectors must stop when a human Approach controller takes over');
assert.match(source, /APPROACH_VECTOR_SESSION_TTL_MS/,
  'Approach sessions must have a finite lifetime');
assert.match(source, /stopApproachVectorSession\(\);[\s\S]*?state\.aiPanelLastFrequency = frequency/,
  'A COM frequency change must cancel the previous Approach schedule');
assert.match(source, /stopApproachVectorSession\(\);[\s\S]*?stopAiPrivateChannel\(\)/,
  'Approach session timers must be cleared when the userscript unloads');
assert.match(source, /workerBuild !== '4\.32\.0'/,
  'The pilot client must require the matching Worker build before enabling the new plan contract');
assert.match(source, /AI_AIRPORT_COORDINATION_HEARTBEAT_MS = 10000/,
  'Coordination telemetry must not run on the Live Map refresh cycle');
assert.match(source, /getAiApiUrl\('\/v1\/telemetry'\)/,
  'The pilot client must use the dedicated low-cost telemetry endpoint');
assert.match(source, /AI_AIRPORT_COORDINATION_ALERT_COOLDOWN_MS = 60000/,
  'Traffic conflict voice alerts must be rate-limited per target');
assert.match(source, /airportTrafficCoordinator !== true/,
  'The client must require the shared airport Durable Object before enabling the AI workflow');
console.log('PASS: periodic GeoFS traffic coordination heartbeats and proactive game-only alerts.');

assert.match(source, /function getLocalAiFlightPlanData\(activeIndexOverride = null\)/,
  'The pilot client must read the active GeoFS flight plan without modifying it');
assert.match(source, /flightPlan: getLocalAiFlightPlanData\(\)/,
  'The flight plan must be included in normal AI requests');
assert.match(source, /function deriveFlightPlanDepartureRunway\(plan, chart, waypointType = 'DPT'\)/,
  'Departure and arrival runways should be derived from DPT/DST flight-plan waypoints and chart geometry');
assert.match(source, /function deriveMetarDepartureRunway\(chart, metar, aircraft\)/,
  'When no flight plan is loaded, a departure runway may be selected only from a clear METAR wind and chart geometry');
assert.match(source, /sendAiDepartureSetupPrompt\([\s\S]*?Please confirm the intended runway/,
  'The pilot must receive one proactive clarification when neither the flight plan nor METAR identifies a runway');
assert.doesNotMatch(source, /!flightPlan\?\.available \|\| !stationContext\.chart/,
  'A loaded flight plan is preferred but must not be a hard prerequisite for Ground departure assistance');
assert.match(source, /async function sendProactiveAiPanelRequest\(proactiveIntent, pilotMessage, options = \{\}\)/,
  'The pilot client must support automatic Worker requests without manual pilot prompts');
assert.match(source, /AI_TRAFFIC_VECTOR_COOLDOWN_MS = 60 \* 1000/,
  'Proactive conflict vectors must be rate-limited per conflicting aircraft');
assert.match(source, /const vectorKey = context\.icao \+ ':' \+ other/,
  'A new conflicting aircraft should not be hidden by another traffic target cooldown');
assert.match(source, /sendProactiveAiPanelRequest\([\s\S]*?'traffic_avoidance'/,
  'Approach conflict alerts must trigger an automatic vector request');
assert.match(source, /'approach_resume'[\s\S]*?Resume vectors to runway/,
  'Approach must resume the destination runway sequence after a conflict clears');
assert.match(source, /function startAiDepartureSession\(stationContext, aircraft, flightPlan\)/,
  'A departure session must start automatically from Ground when a charted route and flight plan are available');
assert.match(source, /async function advanceAiDepartureSession\(\)/,
  'Departure guidance must progress automatically through Ground, Tower, Departure and Control');
assert.match(source, /startAiDepartureSession\(context, aircraft, flightPlan\)/,
  'Ground telemetry must activate proactive departure assistance');
assert.match(source, /if \(state\.aiDepartureSession\) void advanceAiDepartureSession\(\)/,
  'The departure session must be monitored locally without an additional map poll');
assert.match(source, /session\.groundRoute\.routeLevel !== 'complete'/,
  'A partial taxi route must stop short instead of implying a runway holding point');
assert.match(source, /flightPlanSignature\(flightPlan\)/,
  'Changes to the active flight plan must be detected during the departure session');
assert.match(source, /workerBuild !== '4\.32\.0'/,
  'The userscript must require the matching 4.32.0 Worker build');
console.log('PASS: proactive traffic avoidance, flight-plan context and continuous departure session coverage.');
