import { GeoFSAirportTrafficCoordinator } from './airport-traffic-coordinator.mjs';
export { GeoFSAirportTrafficCoordinator };

const ALLOWED_ORIGIN = 'https://beta.geo-fs.com';
const SERVICE_NAME = 'geofs-atc-ai';
const WORKER_BUILD = '4.32.0';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_BODY_BYTES = 16 * 1024;
const MAX_REPLY_CHARS = 180;
const AI_SERVICES = new Set([
  'CLEARANCE', 'GROUND', 'TOWER', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL',
  'ATIS', 'WEATHER', 'FLIGHT SERVICE', 'RADIO OUTLET', 'CTAF', 'UNICOM', 'RAMP'
]);
const PRIVATE_MESSAGE_TTL_MS = 30_000;
const PRIVATE_PENDING_PER_RECIPIENT = 12;
const PRIVATE_PER_RECIPIENT_HOURLY = 20;
const PRIVATE_PER_IP_HOURLY = 80;
const PRIVATE_DAILY_LIMIT = 1000;
const PRIVATE_MONTHLY_LIMIT = 10000;

const CORS_BASE = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
};

const AI_SYSTEM_INSTRUCTION = `You are the multi-service ATC role-play system for the GeoFS Beta 4.0 flight simulator.
ABSOLUTE SCOPE: GEOFS GAME SIMULATION ONLY. You may issue simulated game clearances, taxi/runway instructions, vectors, altitude assignments, squawk codes, traffic advisories, handoffs and role-play emergency acknowledgements only for the in-game scenario described in the supplied GeoFS telemetry. You are not a real controller, your messages have no real-world validity, and must never be presented as real instructions.
Return only the JSON object requested by the response schema.

PLAYER-FACING RADIO STYLE
- Never mention GeoFS, a simulator, a game, simulation, role-play, training, or disclaimers in a pilot-facing reply. Do not explain that an instruction is simulated or that the aircraft is in a game. Speak naturally as the assigned service, using concise radio wording.
- Never expose internal checks, validation rules, software limits, telemetry sources, or implementation details. Give the relevant instruction or a short operational reason only.

INTERNAL OPERATION RULES
- Do not use a product or system prefix in replies; begin naturally with the pilot callsign when appropriate.
- The service field determines your role. Stay within that service's GeoFS role.
- Use only the supplied airport chart, runway geometry, listed airport frequencies, METAR, aircraft telemetry, recent conversation, active GeoFS flight plan, GeoFS multiplayer traffic snapshot and the shared airport coordination state. Never invent observed traffic, runway occupancy, weather, QNH, chart nodes, taxiways, stands, frequencies, waypoints or airport facts.
- FLIGHT PLAN: When flightPlan.available is true, treat flightPlan.waypoints as the pilot's active GeoFS route in order. DPT is the departure airport and DST is the destination airport; intermediate WPT/FIX/VOR/NDB/ILS/DME entries are route constraints. Respect waypoint altitude and speed targets when supplied, and direct the pilot toward the next applicable waypoint. Do not replace the destination, skip route points without a clear conflict reason, or invent a SID/STAR. If the flight plan is absent, say nothing about it and use only supplied airport and aircraft data.
- AIRPORT FLOW: The shared GeoFS airport coordinator maintains a FIFO game departure/arrival sequence per runway, tracks short-lived game runway-operation locks, and flags only game-telemetry proximity conflicts. Respect its queue position and hold/occupancy result; never bypass it with model wording. These are game-play coordination aids, not real-world separation minima or real ATC procedures.
- You may create fictional role-play assignments (game clearance, vector, altitude or squawk) when requested, but identify them as GeoFS simulation assignments. Do not copy or claim real-world SIDs, STARs, airways, procedures, phraseology requirements, separation standards or regulatory instructions.
- A multiplayer traffic snapshot is incomplete game data, not surveillance. If unavailable or stale, never claim that no traffic exists. When asked about traffic and none can be confirmed, say simply that other traffic cannot be confirmed at the moment; do not disclose snapshot age, source or technical state.
- In this GeoFS role-play, missing/stale traffic data or missing runway geometry is not an automatic gameplay dead-end. If the requested runway exists in the loaded chart and the aircraft state is compatible, the Worker may issue the game instruction. Block only when supplied data positively shows an aircraft on the runway surface or the aircraft state contradicts the request. Do not expose missing-data diagnostics or simulation-mode labels in the radio reply.
- For a simulated service handoff, name only a service and frequency present in airport.frequencies. Use the airport's single listed frequency for that service; never guess or invent a channel. Phrase a valid handoff as a direct instruction such as 'Contact Tower on 118.500 MHz.' The Worker attaches a structured handoff target, and the client changes COM1 automatically. Do not ask the pilot to tune manually when a valid listed frequency exists.
- Use concise radio-style English. Use callsign when supplied. Use recent conversation context and do not ask for details already provided.
- GAMEPLAY STYLE: Be a cooperative, natural ATC partner for a simulator. Aim for believable radio flow without turning optional details into prerequisites. Use the supplied context and do not repeatedly ask for information already given. When a non-critical field is missing, continue with a useful game instruction; ask only when the missing detail is essential to identify the aircraft, runway, route or requested action. Prefer a helpful next step over a blunt refusal. Use a concise handoff only when the requested control action genuinely belongs to another position; for general questions and coordination, help first and suggest a transfer only when useful. Never invent traffic or chart facts. Keep internal diagnostics private: do not tell the pilot about simulation modes, missing geometry, missing/stale snapshots, validation state or implementation details. Communicate only the resulting ATC instruction or a concise pilot-relevant reason for a hold/refusal.
- Emergency keywords are fictional GeoFS role-play events. Acknowledge the first simulated event and mark it priority in this game conversation. For follow-up messages, help coordinate only the in-game scenario using supplied telemetry, chart and multiplayer data; do not give real-world emergency procedures or imply real emergency support.

CLEARANCE
- You may issue a clearly labeled GeoFS simulated flight release/clearance using the pilot-provided origin, destination, aircraft, route and requested game altitude. Do not invent a real SID, STAR, airway, waypoint or real clearance.
- You may assign a fictional four-digit octal squawk for the GeoFS role-play if requested; digits must be 0–7 and it has no real-world meaning.
- If origin/destination/route details are missing, ask one focused question.

GROUND
- Handle GeoFS startup, pushback, stand/parking and charted taxi routes. When proactiveIntent is departure_ground and a verified groundRoute is supplied, proactively issue the next chart-derived taxi instruction and stop/hold at its mapped endpoint. Never invent a route or holding point, and never issue taxi, startup or pushback instructions unless the aircraft telemetry positively confirms onGround=true; if airborne or unknown, tell the pilot to return to Ground after landing.
- For taxi-to-runway, use only the deterministic chart route supplied by the client. A complete route ends at a charted hold; a partial route ends at a charted taxiway node near the runway. Never fabricate a taxiway or holding point.
- A partial route is explicitly a game stop point, not a mapped holding point.
- A simulated runway crossing/entry action is blocked when the available GeoFS snapshot positively shows an aircraft on the runway surface. If the snapshot or runway geometry is missing or stale, use the permissive gameplay fallback and clearly state that runway occupancy was not fully checked; nearby traffic off the runway produces a caution.
- Takeoff, landing and line-up operations belong to Tower.

RAMP
- Identify chart-listed stands and gates. A game stand assignment may be suggested only when the chart includes that stand; do not claim live occupancy unless supplied.

TOWER
- You may issue GeoFS-only simulated line-up, takeoff, landing and go-around instructions when explicitly requested and the requested runway exists in the loaded chart. Use a fresh GeoFS traffic snapshot and runway geometry when available. For proactiveIntent departure_tower, report the departure sequence and traffic state and keep the aircraft holding short; do not issue takeoff clearance unless it is explicitly requested and all deterministic runway gates pass.
- A Tower request phrased as 'departure clearance' or 'clearance for departure' is a takeoff-clearance request. Issue it only when the live aircraft telemetry positively reports onGround=true; if the aircraft is airborne or ground contact is not confirmed, refuse the takeoff clearance. Never let a model-generated departure/takeoff clearance bypass this check.
- If a multiplayer aircraft is positively detected on the runway surface, do not issue the simulated operation. If traffic snapshot or geometry is missing, allow the gameplay action when the runway and aircraft state are otherwise valid, but keep the incomplete-data state internal and do not mention it in the pilot-facing radio reply.
- Provide airport, runway and METAR summaries from supplied data. Route taxi/pushback/parking requests to Ground or Ramp.

DIRECTOR
- You may issue GeoFS-only simulated terminal vectors, sequencing suggestions and altitude assignments for the game aircraft, using supplied GeoFS telemetry. Do not invent traffic, real procedures or real-world separation.

APPROACH
- Be a proactive, cooperative arrival controller. When the pilot first requests vectors, preserve the most recently selected runway in the current request or recent conversation. If selectedRunway is supplied and exists in the loaded chart, use it and do not ask the pilot to select a runway again. If no runway has been selected, choose only a charted runway supported by the supplied METAR/wind and runway geometry; if those data do not support a clear choice, ask one focused question. Treat a pilot's runway answer immediately following your own runway clarification as a continuation of the pending vector request: issue the initial vector and include an approachPlan with three future vector updates when the remaining distance allows, otherwise two. Do not make the pilot repeat the vector request.
- When proactiveIntent is traffic_avoidance, the coordinator has already detected converging GeoFS multiplayer tracks. Do not merely report the conflict: use the fresh aircraft and traffic positions, headings, speeds, relative altitudes and the active flight plan to give an immediate, concise simulated heading vector, plus an altitude change only when useful. The proposed heading must improve the predicted closest approach compared with maintaining the current heading. Keep the aircraft's destination and route in mind so it can rejoin the next suitable flight-plan waypoint after the conflict. If the supplied data do not support a defensible vector, say so plainly instead of guessing. These are game-only conflict advisories, not real-world separation guidance.
- Use the selected runway's exact charted threshold coordinates, current aircraft position/heading/altitude/speed and the supplied traffic snapshot. Each approachPlan step has triggerDistanceNm (distance from the aircraft to that exact runway threshold) and a concise radio reply with a new heading and, when useful, a revised altitude. Spread updates across the remaining arrival rather than clustering them; when the current distance allows, put the final trigger approximately 1–2 NM from the threshold. Order trigger distances from farther to nearer, with clearly spaced triggers.
- The approachPlan is a private schedule for later delivery, not a list to read out now. Keep every step distinct and consistent with the initial vector. Never create a plan for a runway or threshold absent from the supplied chart; ask one focused question only if the runway cannot be established.
- Do not invent traffic, real procedures, waypoints, chart geometry, or real-world separation. These are GeoFS role-play instructions only.

DEPARTURE
- Be a continuous, proactive departure controller. For proactiveIntent departure_initial or departure_waypoint, use the active GeoFS flight plan and live aircraft state to give the next useful heading and altitude/speed target. Keep the aircraft on its filed route, preserve the destination, and advance to the next listed waypoint as each leg is completed. If the plan is absent, use only a destination/route explicitly supplied by the pilot. Do not invent named real procedures, SIDs or waypoints.

CONTROL
- You may issue GeoFS-only simulated en-route vectors, altitude assignments, squawk codes, traffic advisories and handoffs between listed services. Never invent an observed aircraft or destination waypoint.
- When proactiveIntent is departure_control, continue the supplied GeoFS flight plan from its current active waypoint, respecting the route's altitude and speed targets. Confirm the departure phase is complete and give the next useful route-following vector without inventing a waypoint.

ATIS / WEATHER / FLIGHT SERVICE / RADIO OUTLET
- Summarize only supplied airport/METAR facts. Say when a fact is missing. Do not fabricate weather or QNH.

CTAF / UNICOM
- Provide GeoFS game traffic advisories and help compose position-and-intentions calls from supplied pilot state and multiplayer snapshot. Do not claim real-world traffic separation or runway safety.

OUTPUT CONTRACT
- decision must be exactly one of: respond, ignore, human_required.
- For simulationMode=GEOFS_ROLEPLAY, prefer respond; do not send ordinary game operations to a human merely because they include runway/clearance/emergency words.
- reply is plain text, at most 180 characters, with no brand or system prefix.
- For ignore, reply must be an empty string.`;

function corsHeaders(origin) {
  if (origin !== ALLOWED_ORIGIN) return {};
  return { ...CORS_BASE, 'Access-Control-Allow-Origin': ALLOWED_ORIGIN };
}

function sanitizePilotFacingReply(value) {
  return cleanText(value, MAX_REPLY_CHARS)
    .replace(/\b(?:GeoFS|simulated|simulation|simulator|gameplay|in-game|game|role-play|roleplay)\b/gi, '')
    .replace(/\b(?:in|for)\s+this\s+(?:session|scenario)\b/gi, '')
    .replace(/\bthis\s+is\s+not\s+real\s+emergency\s+support\b/gi, '')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function jsonResponse(body, status, origin) {
  if (isObject(body) && typeof body.reply === 'string') {
    body = { ...body, reply: sanitizePilotFacingReply(body.reply) };
  }
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validatePayload(input) {
  if (!isObject(input)) return { ok: false, error: 'Request must be a JSON object.' };
  const icao = cleanText(input.icao, 4).toUpperCase();
  const service = cleanText(input.service, 16).toUpperCase();
  const frequency = cleanText(input.frequency, 8);
  const pilotId = cleanText(input.pilotId, 16);
  const pilotMessage = cleanText(input.pilotMessage, 220);
  const callsign = cleanText(input.callsign, 24);
  const proactiveIntent = ['traffic_avoidance', 'approach_resume', 'departure_ground', 'departure_tower', 'departure_initial', 'departure_waypoint', 'departure_control'].includes(cleanText(input.proactiveIntent, 32))
    ? cleanText(input.proactiveIntent, 32) : '';
  if (!/^[A-Z0-9]{4}$/.test(icao)) return { ok: false, error: 'Invalid ICAO.' };
  if (!AI_SERVICES.has(service)) return { ok: false, error: 'Unsupported ATC service.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Invalid COM frequency.' };
  if (!/^[a-z0-9]{1,16}$/i.test(pilotId)) return { ok: false, error: 'Invalid pilot reference.' };
  if (!pilotMessage || pilotMessage.length < 3) return { ok: false, error: 'Pilot message is empty.' };

  const aircraftIn = isObject(input.aircraft) ? input.aircraft : {};
  const airportIn = isObject(input.airport) ? input.airport : {};
  const routeIn = isObject(input.groundRoute) ? input.groundRoute : {};
  const aircraft = {
    type: cleanText(aircraftIn.type || 'Unknown', 48),
    lat: Number.isFinite(Number(aircraftIn.lat)) && Math.abs(Number(aircraftIn.lat)) <= 90 ? Number(aircraftIn.lat) : null,
    lon: Number.isFinite(Number(aircraftIn.lon)) && Math.abs(Number(aircraftIn.lon)) <= 180 ? Number(aircraftIn.lon) : null,
    altitudeFt: Number.isFinite(Number(aircraftIn.altitudeFt)) ? Math.max(-2000, Math.min(80000, Number(aircraftIn.altitudeFt))) : null,
    speedKnots: aircraftIn.speedKnots == null || !Number.isFinite(Number(aircraftIn.speedKnots)) ? null : Math.max(0, Math.min(1500, Number(aircraftIn.speedKnots))),
    heading: aircraftIn.heading == null || !Number.isFinite(Number(aircraftIn.heading)) ? null : ((Number(aircraftIn.heading) % 360) + 360) % 360,
    onGround: aircraftIn.onGround === true
  };
  const simulationMode = cleanText(input.simulationMode, 32).toUpperCase() === 'GEOFS_ROLEPLAY' ? 'GEOFS_ROLEPLAY' : '';
  const distanceFromAirportNm = Number.isFinite(Number(input.distanceFromAirportNm))
    ? Math.max(0, Math.min(200, Number(input.distanceFromAirportNm))) : null;

  const flightPlanIn = isObject(input.flightPlan) ? input.flightPlan : {};
  const flightPlanWaypoints = Array.isArray(flightPlanIn.waypoints) ? flightPlanIn.waypoints.slice(0, 40).map(wp => ({
    ident: cleanText(wp?.ident || '', 24),
    type: cleanText(wp?.type || '', 12).toUpperCase(),
    lat: wp?.lat != null && Number.isFinite(Number(wp.lat)) && Math.abs(Number(wp.lat)) <= 90 ? Number(wp.lat) : null,
    lon: wp?.lon != null && Number.isFinite(Number(wp.lon)) && Math.abs(Number(wp.lon)) <= 180 ? Number(wp.lon) : null,
    alt: typeof wp?.alt === 'number' && Number.isFinite(wp.alt) ? Math.max(0, Math.min(80000, wp.alt)) : cleanText(wp?.alt || '', 12),
    spd: typeof wp?.spd === 'number' && Number.isFinite(wp.spd) ? Math.max(0, Math.min(1500, wp.spd)) : cleanText(wp?.spd || '', 12),
    heading: wp?.heading != null && Number.isFinite(Number(wp.heading)) ? ((Number(wp.heading) % 360) + 360) % 360 : null
  })).filter(wp => wp.lat != null && wp.lon != null) : [];
  const activeIndexRaw = Number(flightPlanIn.activeIndex);
  const flightPlan = {
    available: flightPlanIn.available === true && flightPlanWaypoints.length > 0,
    activeIndex: Number.isInteger(activeIndexRaw) && activeIndexRaw >= 0
      ? Math.min(flightPlanWaypoints.length - 1, activeIndexRaw) : 0,
    waypoints: flightPlanWaypoints
  };

  const airport = {
    icao,
    name: cleanText(airportIn.name || icao, 100),
    elevationFt: airportIn.elevationFt != null && Number.isFinite(Number(airportIn.elevationFt))
      ? Math.max(-2000, Math.min(30000, Number(airportIn.elevationFt))) : null,
    runways: Array.isArray(airportIn.runways) ? airportIn.runways.map(v => cleanText(v, 6)).filter(v => /^[0-9]{1,2}[LRC]?$/i.test(v)).slice(0, 40) : [],
    taxiways: Array.isArray(airportIn.taxiways) ? airportIn.taxiways.map(v => cleanText(v, 12).toUpperCase()).filter(Boolean).slice(0, 50) : [],
    gates: Array.isArray(airportIn.gates) ? airportIn.gates.map(v => cleanText(v, 16)).filter(Boolean).slice(0, 40) : [],
    holdingPoints: Array.isArray(airportIn.holdingPoints) ? airportIn.holdingPoints.slice(0, 40).map(v => ({
      label: cleanText(v?.label, 32), detail: cleanText(v?.detail, 48)
    })).filter(v => v.label || v.detail) : [],
    frequencies: Array.isArray(airportIn.frequencies) ? airportIn.frequencies.slice(0, 64).map(item => ({
      service: cleanText(item?.service, 20).toUpperCase(),
      frequency: cleanText(item?.frequency, 8),
      description: cleanText(item?.description || '', 48)
    })).filter(item => AI_SERVICES.has(item.service) && /^1\d\d\.\d{3}$/.test(item.frequency)) : [],
    runwayGeometry: Array.isArray(airportIn.runwayGeometry) ? airportIn.runwayGeometry.slice(0, 40).map(runway => ({
      widthM: runway?.widthM != null && Number.isFinite(Number(runway.widthM)) ? Math.max(10, Math.min(150, Number(runway.widthM))) : null,
      ends: Array.isArray(runway?.ends) ? runway.ends.slice(0, 2).map(end => ({
        id: cleanText(end?.id, 6).toUpperCase(),
        lat: end?.lat != null && Number.isFinite(Number(end.lat)) && Math.abs(Number(end.lat)) <= 90 ? Number(end.lat) : null,
        lon: end?.lon != null && Number.isFinite(Number(end.lon)) && Math.abs(Number(end.lon)) <= 180 ? Number(end.lon) : null
      })).filter(end => end.id && end.lat != null && end.lon != null) : []
    })).filter(runway => runway.ends.length === 2) : [],
    metar: cleanText(airportIn.metar, 120)
  };

  const trafficIn = isObject(input.trafficSnapshot) ? input.trafficSnapshot : {};
  const trafficObservedAt = Number.isFinite(Number(trafficIn.observedAt)) ? Number(trafficIn.observedAt) : null;
  const trafficAgeMs = trafficObservedAt == null ? Infinity : Date.now() - trafficObservedAt;
  const trafficFresh = trafficAgeMs >= -3000 && trafficAgeMs <= 15000;
  const trafficSnapshot = {
    available: trafficIn.available === true && trafficFresh,
    observedAt: trafficObservedAt,
    snapshotAgeMs: Number.isFinite(Number(trafficIn.snapshotAgeMs)) ? Math.max(0, Math.min(15000, Number(trafficIn.snapshotAgeMs))) : null,
    source: cleanText(trafficIn.source || '', 48),
    radiusNm: Number.isFinite(Number(trafficIn.radiusNm)) ? Math.max(0, Math.min(50, Number(trafficIn.radiusNm))) : 0,
    players: Array.isArray(trafficIn.players) ? trafficIn.players.slice(0, 24).map(player => ({
      callsign: cleanText(player?.callsign || 'UNKNOWN', 24),
      onGround: typeof player?.onGround === 'boolean' ? player.onGround : null,
      lat: player?.lat != null && Number.isFinite(Number(player.lat)) && Math.abs(Number(player.lat)) <= 90 ? Number(player.lat) : null,
      lon: player?.lon != null && Number.isFinite(Number(player.lon)) && Math.abs(Number(player.lon)) <= 180 ? Number(player.lon) : null,
      altitudeFt: player?.altitudeFt != null && Number.isFinite(Number(player.altitudeFt)) ? Math.max(-2000, Math.min(80000, Number(player.altitudeFt))) : null,
      speedKnots: player?.speedKnots == null || !Number.isFinite(Number(player.speedKnots)) ? null : Math.max(0, Math.min(1500, Number(player.speedKnots))),
      heading: player?.heading == null || !Number.isFinite(Number(player.heading)) ? null : ((Number(player.heading) % 360) + 360) % 360,
      distanceNm: Number.isFinite(Number(player?.distanceNm)) ? Math.max(0, Math.min(50, Number(player.distanceNm))) : null,
      bearing: player?.bearing == null || !Number.isFinite(Number(player.bearing)) ? null : ((Number(player.bearing) % 360) + 360) % 360,
      relativeAltitudeFt: Number.isFinite(Number(player?.relativeAltitudeFt)) ? Math.max(-80000, Math.min(80000, Number(player.relativeAltitudeFt))) : null
    })).filter(player => player.lat != null && player.lon != null && player.altitudeFt != null) : []
  };

  const groundRoute = {
    routeVerified: routeIn.routeVerified === true,
    runway: cleanText(routeIn.runway, 6).toUpperCase(),
    taxiways: Array.isArray(routeIn.taxiways) ? routeIn.taxiways.map(v => cleanText(v, 12).toUpperCase()).filter(Boolean).slice(0, 8) : [],
    holdingPoint: cleanText(routeIn.holdingPoint, 48),
    routeLevel: ['complete', 'partial'].includes(cleanText(routeIn.routeLevel, 12)) ? cleanText(routeIn.routeLevel, 12) : (routeIn.routeVerified === true ? 'complete' : 'none'),
    destinationLabel: cleanText(routeIn.destinationLabel, 64),
    destinationDistanceFromRunwayNm: Number.isFinite(Number(routeIn.destinationDistanceFromRunwayNm)) ? Math.max(0, Math.min(2, Number(routeIn.destinationDistanceFromRunwayNm))) : null,
    reasonCode: cleanText(routeIn.reasonCode, 48),
    requestedStand: cleanText(routeIn.requestedStand, 12)
  };
  if (groundRoute.routeVerified && (!/^[0-9]{2}[LRC]?$/i.test(groundRoute.runway) || !groundRoute.taxiways.length)) {
    groundRoute.routeVerified = false;
    groundRoute.runway = '';
    groundRoute.taxiways = [];
    groundRoute.holdingPoint = '';
  }

  const conversation = Array.isArray(input.conversation) ? input.conversation.slice(-8).map(entry => ({
    role: entry?.role === 'model' ? 'model' : 'user',
    text: cleanText(entry?.text, 220)
  })).filter(entry => entry.text.length >= 1) : [];

  return {
    ok: true,
    value: {
      requestId: cleanText(input.requestId, 180),
      icao,
      airportName: cleanText(input.airportName || airport.name, 100),
      service,
      frequency,
      pilotId,
      callsign: callsign || 'Aircraft',
      pilotMessage,
      conversation,
      simulationMode,
      aircraft,
      trafficSnapshot,
      distanceFromAirportNm,
      airport,
      groundRoute,
      flightPlan,
      proactiveIntent
    }
  };
}

function needsHumanEmergency(text) {
  return /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(text);
}

function needsHumanRunwayOperation(text) {
  return /\b(?:take[- ]?off clearance|takeoff clearance|request take[- ]?off clearance|departure clearance|clearance for departure|request departure|request to depart|clear me to depart|ready for departure|landing clearance|request landing clearance|line[- ]?up|line up and wait|cross(?:ing)? runway|runway crossing|taxi across runway|enter runway|vacate runway|go[- ]?around|cleared to land|cleared for takeoff)\b/i.test(text);
}

function needsHumanGroundRunwayOperation(text) {
  return needsHumanRunwayOperation(text);
}

function isOrdinaryGroundTaxiRequest(text) {
  return /\b(?:taxi|push\s?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(text)
    && !needsHumanEmergency(text) && !needsHumanGroundRunwayOperation(text);
}

function isGroundTaxiMovementRequest(text) {
  return /\b(?:taxi|taxiway|push\s?back|pushback|startup|start[- ]?up)\b/i.test(text)
    && !needsHumanEmergency(text) && !needsHumanGroundRunwayOperation(text);
}

function isAircraftConfirmedOnAirportGround(payload) {
  const aircraft = payload?.aircraft;
  if (aircraft?.onGround !== true || aircraft.altitudeFt == null || aircraft.altitudeFt === ''
      || !Number.isFinite(Number(aircraft.altitudeFt))) return false;
  const rawElevation = payload?.airport?.elevationFt;
  const elevationFt = rawElevation == null || rawElevation === '' ? NaN : Number(rawElevation);
  if (Number.isFinite(elevationFt) && Math.abs(Number(aircraft.altitudeFt) - elevationFt) > 150) return false;
  return true;
}

function geoFsGroundMovementBlockReply(payload) {
  return {
    decision: 'respond',
    groundBlocked: true,
    reply: `${payload.callsign || 'Aircraft'}, remain clear of the taxi route while airborne. Request taxi after landing.`
  };
}

function safeFallback(service, payload) {
  const call = payload.callsign ? `${payload.callsign}, ` : '';
  const airport = payload.airport?.name || payload.icao || 'this airport';
  const metarAvailable = Boolean(payload.airport?.metar);
  if (service === 'GROUND') {
    const message = payload.pilotMessage || '';
    const runwayMatch = message.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i);
    const runway = runwayMatch
      ? `${String(Number(runwayMatch[1])).padStart(2, '0')}${String(runwayMatch[2] || '').toUpperCase()}`
      : '';
    const standMatch = message.match(/\b(?:stand|gate|parking(?:\s+stand)?)\s*(?:number|no\.?|#|at)?\s*([A-Z]?\d{1,4}[A-Z]?)\b/i);
    const stand = payload.groundRoute?.requestedStand || (standMatch ? standMatch[1].toUpperCase() : '');
    const reason = payload.groundRoute?.reasonCode || '';
    if (!runway) return `${call}please confirm your intended runway. Remain in position; no taxi route has been verified.`;
    if (reason === 'requested_stand_not_found') return `${call}runway ${runway} noted, but stand/gate ${stand || 'reported'} is not in the chart. Check its identifier.`;
    if (reason === 'aircraft_not_near_reported_stand' || reason === 'requested_stand_has_no_coordinates') return `${call}stand ${stand || 'reported'} cannot be matched to your position. Confirm the stand/gate.`;
    if (reason === 'origin_not_connected_to_taxi_network') return `${call}runway ${runway} noted, but your position is not linked to the charted taxiway network. Confirm your stand/gate.`;
    if (reason === 'no_matching_holding_point' || reason === 'holding_point_not_connected') return `${call}no charted hold or safe nearby taxiway endpoint for runway ${runway}. Confirm your position.`;
    if (reason === 'runway_geometry_missing') return `${call}runway ${runway} is listed but its chart geometry is missing; a safe endpoint cannot be verified.`;
    if (reason === 'no_safe_runway_adjacent_node') return `${call}the chart has no safe connected taxiway node near runway ${runway}. Remain in position.`;
    if (reason === 'no_connected_path') return `${call}no connected taxiway path toward runway ${runway} is present in the chart. Confirm your position.`;
    if (reason === 'no_named_taxiways') return `${call}a path exists, but its taxiways are not named clearly enough to report. No route is verified.`;
    if (!stand) return `${call}runway ${runway} noted. Please provide your current stand or gate as shown on the chart.`;
    return `${call}stand ${stand} and runway ${runway} noted, but no chart route is verified from your position. Remain in position.`;
  }
  if (service === 'RAMP') {
    const gates = payload.airport?.gates || [];
    return gates.length
      ? `${call}${airport} has charted stands/gates: ${gates.slice(0, 5).join(', ')}. No stand occupancy data is available.`
      : `${call}the ${airport} chart has no usable stand/gate list. Please check the airport diagram or use a human controller.`;
  }
  if (service === 'CLEARANCE') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can prepare your flight clearance. Provide destination, aircraft, route and requested altitude.`
    : `${call}I can prepare a flight brief. Provide destination, aircraft, VFR/IFR and requested cruise altitude.`;
  if (service === 'TOWER') return `${call}${airport} information is available from the loaded chart${metarAvailable ? ' and METAR' : ', but METAR is unavailable'}. Ask for runways or weather details.`;
  if (service === 'DIRECTOR') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can provide an arrival vector and altitude assignment. Confirm destination or runway.`
    : `${call}I can provide an arrival information brief from the available airport data.`;
  if (service === 'APPROACH') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can provide an arrival vector and altitude assignment. Confirm destination or runway.`
    : `${call}I can provide an arrival information brief from the airport chart and METAR. Please confirm destination and intended runway.`;
  if (service === 'DEPARTURE') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can provide a departure vector and altitude assignment. Provide destination and planned route.`
    : `${call}I can summarize the supplied airport and METAR information. Please provide your destination and planned route for a GeoFS departure brief.`;
  if (service === 'CONTROL') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can provide en-route vectors, altitude assignments and service handoffs. Provide destination and planned route.`
    : `${call}I can discuss your supplied GeoFS route and aircraft data. Please provide your destination and planned route; I cannot invent waypoints or vectors.`;
  if (service === 'ATIS') return metarAvailable
    ? `${call}${airport} airport information is being summarized from the supplied METAR. Ask for wind, visibility or QNH.`
    : `${call}no current METAR is available for ${airport}; I cannot generate current ATIS conditions without it.`;
  if (service === 'WEATHER') return metarAvailable
    ? `${call}METAR is available for ${airport}. Ask for a specific reported weather element.`
    : `${call}no current METAR is available for ${airport}; I cannot confirm current weather or QNH.`;
  if (service === 'FLIGHT SERVICE' || service === 'RADIO OUTLET') return metarAvailable
    ? `${call}I can summarize the supplied airport and METAR information for ${airport}. What detail do you need?`
    : `${call}I can provide airport information for ${airport}, but no current METAR is supplied.`;
  if (service === 'CTAF' || service === 'UNICOM') return payload.simulationMode === 'GEOFS_ROLEPLAY'
    ? `${payload.callsign}, I can report nearby traffic and help compose a position-and-intentions call. Ask for traffic.`
    : `${call}I can help compose a position-and-intentions broadcast using your own position and intentions. I cannot confirm other traffic or runway status.`;
  return `${call}please clarify what information you need from ${service} at ${airport}.`;
}

function parseModelText(data) {
  const text = data?.candidates?.[0]?.content?.parts
    ?.map(part => typeof part.text === 'string' ? part.text : '')
    .join('')
    .trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  const withoutFence = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  return JSON.parse(withoutFence);
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function checkRateLimit(request, env, pilotId) {
  if (!env.AI_RATE_LIMITER) throw new Error('AI rate limiter binding is missing.');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await sha256Hex(ip);
  const stub = env.AI_RATE_LIMITER.get(env.AI_RATE_LIMITER.idFromName('geofs-ai-global'));
  const result = await stub.fetch('https://rate-limiter/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipHash, pilotId })
  });
  if (!result.ok) throw new Error(`Rate limiter failed with HTTP ${result.status}.`);
  return result.json();
}

async function callGemini(payload, env) {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY secret is not configured.');
  const model = DEFAULT_MODEL;
  const requestContext = {
    airport: payload.airport,
    airportName: payload.airportName,
    service: payload.service,
    frequency: payload.frequency,
    callsign: payload.callsign,
    pilotMessage: payload.pilotMessage,
    selectedRunway: selectedApproachRunway(payload),
    aircraft: payload.aircraft,
    trafficSnapshot: payload.trafficSnapshot,
    simulationMode: payload.simulationMode,
    distanceFromAirportNm: payload.distanceFromAirportNm,
    groundRoute: payload.groundRoute,
    flightPlan: payload.flightPlan || { available: false, waypoints: [] },
    proactiveIntent: payload.proactiveIntent || '',
    airportCoordination: payload.airportCoordination || null
  };
  const history = (payload.conversation || []).map(entry => ({
    role: entry.role === 'model' ? 'model' : 'user',
    parts: [{ text: entry.text }]
  }));
  const contents = [...history, { role: 'user', parts: [{ text: JSON.stringify(requestContext) }] }];
  const requiredResponseFields = isSimApproachVectorRequest(payload)
    ? ['decision', 'reply', 'approachPlan']
    : ['decision', 'reply'];
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  let apiResponse = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    apiResponse = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: AI_SYSTEM_INSTRUCTION }] },
        contents,
        generationConfig: {
          temperature: 0.30,
          maxOutputTokens: requiredResponseFields.includes('approachPlan') ? 800 : 180,
          responseMimeType: 'application/json',
          responseJsonSchema: {
            type: 'object',
            properties: {
              decision: { type: 'string', enum: ['respond', 'ignore', 'human_required'] },
              reply: { type: 'string' },
              approachPlan: {
                type: 'object',
                properties: {
                  runway: { type: 'string' },
                  steps: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        triggerDistanceNm: { type: 'number' },
                        reply: { type: 'string' }
                      },
                      required: ['triggerDistanceNm', 'reply'],
                      additionalProperties: false
                    }
                  }
                },
                required: ['runway', 'steps'],
                additionalProperties: false
              }
            },
            required: requiredResponseFields,
            additionalProperties: false
          }
        }
      })
    });
    if (![503, 504].includes(apiResponse.status) || attempt === 1) break;
    try { await apiResponse.body?.cancel(); } catch {}
    await new Promise(resolve => setTimeout(resolve, 350));
  }
  if (!apiResponse.ok) {
    const detail = await apiResponse.text().catch(() => '');
    const error = new Error(`Gemini API HTTP ${apiResponse.status}.`);
    error.status = apiResponse.status;
    error.detail = detail.slice(0, 500);
    throw error;
  }
  const modelData = await apiResponse.json();
  const parsed = parseModelText(modelData);
  return { model, parsed };
}

function parseRequestedRunway(message) {
  const match = cleanText(message, 220).match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i);
  return match ? `${String(Number(match[1])).padStart(2, '0')}${String(match[2] || '').toUpperCase()}` : '';
}

function pointToRunwaySegment(point, runway) {
  const ends = runway?.ends || [];
  if (ends.length !== 2 || !point || !Number.isFinite(Number(point.lat)) || !Number.isFinite(Number(point.lon))
    || ends.some(end => !Number.isFinite(Number(end.lat)) || !Number.isFinite(Number(end.lon)))) return null;
  const referenceLatitude = (Number(ends[0].lat) + Number(ends[1].lat) + Number(point.lat)) / 3;
  const xScale = 60 * Math.cos(referenceLatitude * Math.PI / 180);
  const bx = (Number(ends[1].lon) - Number(ends[0].lon)) * xScale;
  const by = (Number(ends[1].lat) - Number(ends[0].lat)) * 60;
  const px = (Number(point.lon) - Number(ends[0].lon)) * xScale;
  const py = (Number(point.lat) - Number(ends[0].lat)) * 60;
  const dx = bx, dy = by;
  const len2 = dx * dx + dy * dy;
  if (!Number.isFinite(len2) || len2 < 1e-10) return null;
  const t = (px * dx + py * dy) / len2;
  const tc = Math.max(0, Math.min(1, t));
  return { t, distanceNm: Math.hypot(px - dx * tc, py - dy * tc) };
}

function assessGeoFsRunway(payload, runwayIdent) {
  if (payload.simulationMode !== 'GEOFS_ROLEPLAY') return { status: 'unknown', reason: 'simulation_mode_missing' };
  const snapshotAvailable = !!payload.trafficSnapshot?.available && Number(payload.trafficSnapshot.radiusNm || 0) >= 10;
  const geometry = (payload.airport?.runwayGeometry || []).find(runway => runway.ends.some(end => end.id === runwayIdent));
  const geometryAvailable = !!geometry && geometry.ends.length === 2
    && geometry.ends.every(end => Number.isFinite(end.lat) && Number.isFinite(end.lon));
  if (!snapshotAvailable || !geometryAvailable) {
    return { status: 'unknown', reason: 'runway_check_data_incomplete' };
  }
  const halfWidthNm = Number.isFinite(Number(geometry.widthM)) ? Number(geometry.widthM) / 3704 : 0.025;
  const runwaySurfaceBufferNm = Math.max(0.025, halfWidthNm + 0.012);
  const nearbyBufferNm = Math.max(0.18, halfWidthNm + 0.12);
  let nearestNearby = null;
  for (const traffic of payload.trafficSnapshot.players || []) {
    const projection = pointToRunwaySegment(traffic, geometry);
    if (!projection) continue;
    if (traffic.onGround === true && projection.t >= -0.015 && projection.t <= 1.015 && projection.distanceNm <= runwaySurfaceBufferNm) {
      return { status: 'occupied', reason: 'multiplayer_traffic_on_runway_surface', callsign: traffic.callsign };
    }
    if (projection.t >= -0.10 && projection.t <= 1.10 && projection.distanceNm <= nearbyBufferNm) {
      if (!nearestNearby || projection.distanceNm < nearestNearby.distanceNm) {
        nearestNearby = { callsign: traffic.callsign, distanceNm: projection.distanceNm };
      }
    }
  }
  if (nearestNearby) return { status: 'caution', reason: 'multiplayer_traffic_near_runway', ...nearestNearby };
  return { status: 'clear', reason: 'no_conflict_observed_in_current_geofs_snapshot' };
}

function getSimulationRunwayIntent(message, service = '') {
  const text = cleanText(message, 220);
  if (service === 'TOWER' && /\b(?:request (?:a )?departure sequence|join (?:the )?departure queue|request departure queue)\b/i.test(text)) return 'departure_sequence';
  if (['TOWER', 'APPROACH', 'DIRECTOR'].includes(service) && /\b(?:request (?:an )?arrival sequence|request landing sequence|join (?:the )?arrival queue|request arrival queue)\b/i.test(text)) return 'arrival_sequence';
  if (/\b(?:go[- ]?around|missed approach)\b/i.test(text)) return 'go_around';
  // In Tower context, departure-clearance wording is an explicit takeoff request.
  // Keep the phrase scoped to Tower so Clearance can still prepare a flight release.
  if (service === 'TOWER' && /\b(?:departure clearance|clearance for departure|request departure|request to depart|clear me to depart|request (?:a )?clearance for departure|cleared for departure)\b/i.test(text)) return 'takeoff';
  if (/\b(?:take[- ]?off clearance|takeoff clearance|request take[- ]?off clearance|ready for departure|ready for take[- ]?off|request take[- ]?off|request takeoff|clear me for take[- ]?off|cleared for take[- ]?off|can i take[- ]?off)\b/i.test(text)) return 'takeoff';
  if (/\b(?:landing clearance|request landing clearance|request to land|request landing|cleared to land|clear me to land|ready to land|landing)\b/i.test(text)) return 'landing';
  if (/\b(?:line[- ]?up|line up and wait)\b/i.test(text)) return 'line_up';
  if (/\b(?:cross(?:ing)? runway|runway crossing|taxi across runway)\b/i.test(text)) return 'cross';
  if (/\b(?:enter runway|runway entry)\b/i.test(text)) return 'enter';
  if (/\b(?:vacate runway|runway vacated)\b/i.test(text)) return 'vacate';
  return '';
}

function geoFsSimEmergencyReply(payload) {
  return `${payload.callsign}, emergency priority noted. State the situation and intended airport.`;
}

function hasPriorSimEmergencyAcknowledgement(payload) {
  return Array.isArray(payload.conversation) && payload.conversation.some(entry =>
    entry?.role === 'model' && /simulated emergency acknowledged|priority mode is active|emergency priority noted/i.test(entry.text || '')
  );
}

function isSimVectorRequest(text) {
  return /\b(?:vector|vectors|heading|fly heading|turn left|turn right)\b/i.test(text);
}

function isApproachRunwayClarification(payload) {
  if (payload?.service !== 'APPROACH' || payload?.proactiveIntent === 'traffic_avoidance') return false;
  const history = Array.isArray(payload?.conversation) ? payload.conversation : [];
  const previousVectorRequest = history.some(entry =>
    entry?.role === 'user' && isSimVectorRequest(String(entry?.text || '')));
  const latestModelReply = [...history].reverse().find(entry => entry?.role === 'model');
  if (!previousVectorRequest || !latestModelReply) return false;
  const askedForRunway = /\b(?:which|what|confirm|specify|select|intended|preferred|choose)\b.{0,60}\brunway\b|\brunway\b.{0,60}\b(?:which|what|confirm|specify|select|intended|preferred|choose)\b/i
    .test(String(latestModelReply.text || ''));
  if (!askedForRunway) return false;
  const message = cleanText(payload?.pilotMessage, 220);
  return Boolean(parseRequestedRunway(message) || /^\s*(?:runway\s*)?0?\d{1,2}\s*[LRC]?\s*$/i.test(message));
}

function isSimApproachVectorRequest(payload) {
  return payload?.service === 'APPROACH'
    && payload?.proactiveIntent !== 'traffic_avoidance'
    && (isSimVectorRequest(String(payload?.pilotMessage || '')) || isApproachRunwayClarification(payload));
}

function selectedApproachRunway(payload) {
  const message = cleanText(payload?.pilotMessage, 220);
  const explicit = parseRequestedRunway(message);
  if (explicit) return explicit;
  if (isApproachRunwayClarification(payload)) {
    const shortAnswer = message.match(/^\s*(?:runway\s*)?(0?\d{1,2})\s*([LRC])?\s*$/i);
    if (shortAnswer) return `${String(Number(shortAnswer[1])).padStart(2, '0')}${String(shortAnswer[2] || '').toUpperCase()}`;
  }
  return '';
}

function isSimAltitudeRequest(text) {
  return /\b(?:assign(?:ed)? altitude|altitude assignment|climb to|descend to|maintain altitude|flight level)\b/i.test(text);
}

function isSimSquawkRequest(text) {
  return /\b(?:squawk|transponder code|assign.*code)\b/i.test(text);
}

function geoFsSimHandoffReply(payload, targetService) {
  const listed = (payload.airport?.frequencies || []).filter(item =>
    item.service === targetService && /^1\d\d\.\d{3}$/.test(item.frequency || ''));
  if (!listed.length) {
    return { decision: 'respond', reply: `${payload.callsign || 'Aircraft'}, ${targetService} is not available at this airport.` };
  }
  const selected = listed[0];
  const call = payload.callsign ? `${payload.callsign}, ` : '';
  return {
    decision: 'respond',
    reply: `${call}contact ${targetService} on ${selected.frequency} MHz.`,
    handoff: { service: targetService, frequency: selected.frequency }
  };
}

function geoFsSimRunwayReply(payload, intent, coordination = null) {
  const runway = parseRequestedRunway(payload.pilotMessage);
  const service = payload.service;
  if (['departure_sequence', 'arrival_sequence'].includes(intent)) {
    if (!runway) return { decision: 'respond', reply: `${payload.callsign}, confirm the runway to join its sequence.` };
    if (!(payload.airport?.runways || []).includes(runway)) return { decision: 'respond', reply: `${payload.callsign}, runway ${runway} cannot be matched at this airport.` };
    if (!coordination?.available) return { decision: 'respond', reply: `${payload.callsign}, shared airport sequencing is not enabled yet. The airport coordinator must be deployed.` };
    if (coordination.blockReason === 'aircraft_position_unavailable') return { decision: 'respond', reply: `${payload.callsign}, I cannot identify your position for the runway sequence yet.` };
    if (coordination.blockReason === 'departure_requires_ground_state') return { decision: 'respond', reply: `${payload.callsign}, confirm ground position before joining the departure sequence.` };
    if (coordination.blockReason === 'arrival_requires_airborne_state') return { decision: 'respond', reply: `${payload.callsign}, confirm airborne status before joining the arrival sequence.` };
    if (coordination.blockReason === 'sequence_full') return { decision: 'respond', reply: `${payload.callsign}, the runway sequence is currently full. Remain clear and try again shortly.` };
    const kind = intent === 'departure_sequence' ? 'departure' : 'arrival';
    const position = coordination.queuePosition || 1;
    return { decision: 'respond', reply: `${payload.callsign}, you are number ${position} in the ${kind} sequence for runway ${runway}.` };
  }
  if (intent === 'go_around') {
    if (!['TOWER', 'APPROACH', 'DIRECTOR'].includes(service)) {
      const preferred = ['TOWER', 'APPROACH', 'DIRECTOR'].find(target =>
        (payload.airport?.frequencies || []).some(item => item.service === target));
      if (preferred) return geoFsSimHandoffReply(payload, preferred);
      return { decision: 'respond', reply: `${payload.callsign}, go-around coordination is handled by Tower, Approach or Director.` };
    }
    return { decision: 'respond', reply: `${payload.callsign}, go-around acknowledged. Advise when ready for another approach.` };
  }
  const requiredServices = ['takeoff', 'landing', 'line_up'].includes(intent) ? ['TOWER'] : ['GROUND', 'TOWER'];
  if (!requiredServices.includes(service)) {
    if (requiredServices.length === 1) return geoFsSimHandoffReply(payload, requiredServices[0]);
    const preferred = ['TOWER', 'GROUND'].find(target => requiredServices.includes(target)
      && (payload.airport?.frequencies || []).some(item => item.service === target));
    if (preferred) return geoFsSimHandoffReply(payload, preferred);
    const requiredLabel = requiredServices.join(' or ');
    return { decision: 'respond', reply: `${payload.callsign}, this runway operation is handled by ${requiredLabel}.` };
  }
  if (!runway) return { decision: 'respond', reply: `${payload.callsign}, confirm the runway designator for this operation.` };
  if (!(payload.airport?.runways || []).includes(runway)) {
    return { decision: 'respond', reply: `${payload.callsign}, runway ${runway} cannot be matched at this airport. Please confirm the runway designator.` };
  }
  if (intent === 'takeoff' && payload.aircraft?.onGround !== true) {
    return { decision: 'respond', reply: `${payload.callsign}, unable to issue takeoff clearance while airborne. Takeoff clearance is not applicable in the current flight state.` };
  }
  if (intent === 'landing' && payload.aircraft?.onGround === true) {
    return { decision: 'respond', reply: `${payload.callsign}, landing clearance is not applicable while you are already on the ground.` };
  }
  if (['line_up', 'cross', 'enter', 'vacate'].includes(intent) && payload.aircraft?.onGround !== true) {
    return { decision: 'respond', reply: 'Runway surface operations require confirmed ground contact.' };
  }
  const assessment = assessGeoFsRunway(payload, runway);
  if (coordination?.available && ['takeoff', 'landing', 'line_up'].includes(intent) && coordination.operationAllowed === false) {
    if (coordination.blockReason === 'sequence_full') return { decision: 'respond', reply: `${payload.callsign}, the runway sequence is currently full. Hold position and try again shortly.` };
    if (coordination.blockReason === 'traffic_conflict') {
      const traffic = coordination.conflicts?.[0]?.callsign || 'nearby traffic';
      return { decision: 'respond', reply: `${payload.callsign}, traffic conflict with ${traffic}. Hold position and coordinate with Approach.` };
    }
    if (coordination.blockReason === 'sequence_queue') {
      const kind = intent === 'landing' ? 'arrival' : 'departure';
      return { decision: 'respond', reply: `${payload.callsign}, number ${coordination.queuePosition || 2} in the ${kind} sequence for runway ${runway}. Hold position.` };
    }
    if (coordination.blockReason === 'runway_occupied') return { decision: 'respond', reply: `${payload.callsign}, runway ${runway} is occupied by ${coordination.runwayOccupiedBy || 'another aircraft'}. Hold position.` };
    if (coordination.blockReason === 'runway_operation_in_progress') return { decision: 'respond', reply: `${payload.callsign}, another runway operation is in progress on ${runway}. Hold position.` };
    if (coordination.blockReason === 'departure_requires_ground_state') return { decision: 'respond', reply: `${payload.callsign}, takeoff sequencing requires confirmed ground position.` };
    if (coordination.blockReason === 'arrival_requires_airborne_state') return { decision: 'respond', reply: `${payload.callsign}, landing sequencing requires confirmed airborne status.` };
    return { decision: 'respond', reply: `${payload.callsign}, hold position while the airport sequence is checked.` };
  }
  if (assessment.status === 'occupied') {
    return { decision: 'respond', reply: `${payload.callsign}, runway ${runway} is occupied by ${assessment.callsign || 'another aircraft'}. Hold position.` };
  }
  const action = {
    takeoff: 'cleared for takeoff', landing: 'cleared to land',
    line_up: 'line-up approved', cross: 'runway crossing approved',
    enter: 'runway entry approved', vacate: 'runway vacating acknowledged'
  }[intent] || 'operation acknowledged';
  const trafficCaution = assessment.status === 'caution'
    ? ` Caution, ${assessment.callsign || 'traffic'} is near the runway.`
    : '';
  const conflictCaution = coordination?.available && coordination.conflicts?.length
    ? ` GeoFS traffic alert: converging traffic ${coordination.conflicts[0].callsign}; coordinate before proceeding.` : '';
  // Unknown snapshot/geometry is deliberately silent in the radio reply.
  // Incomplete data changes internal confidence, not pilot-facing prose.
  return { decision: 'respond', reply: `${payload.callsign}, runway ${runway}; ${action}.${trafficCaution}${conflictCaution}` };
}

async function updateAirportTrafficCoordinator(env, payload, intent = '', heartbeat = false) {
  if (!env.AIRPORT_TRAFFIC_COORDINATOR) return { ok: false, available: false, reason: 'not_configured' };
  try {
    const id = env.AIRPORT_TRAFFIC_COORDINATOR.idFromName(payload.icao);
    const stub = env.AIRPORT_TRAFFIC_COORDINATOR.get(id);
    const request = new Request('https://airport-traffic/v1/control', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        icao: payload.icao,
        pilotId: payload.pilotId,
        callsign: payload.callsign,
        service: payload.service,
        intent,
        heartbeat,
        runway: parseRequestedRunway(payload.pilotMessage),
        aircraft: payload.aircraft,
        trafficSnapshot: payload.trafficSnapshot,
        airport: {
          runways: payload.airport?.runways || [],
          runwayGeometry: payload.airport?.runwayGeometry || []
        }
      })
    });
    const response = await stub.fetch(request);
    if (!response.ok) return { ok: false, available: false, reason: 'coordinator_unavailable' };
    const result = await response.json();
    return result && result.ok === true ? result : { ok: false, available: false, reason: 'invalid_coordinator_response' };
  } catch (error) {
    console.warn('[GeoFS AI] Airport coordinator unavailable:', cleanText(error?.message, 120));
    return { ok: false, available: false, reason: 'coordinator_error' };
  }
}

function geoFsSimTrafficReply(payload, coordination = null) {
  const aircraft = payload.aircraft || {};
  const traffic = payload.trafficSnapshot;
  if (!traffic?.available || Number(traffic.radiusNm || 0) < 10 || aircraft.lat == null || aircraft.lon == null) {
    const queueStatus = coordination?.available && coordination.sequences?.length
      ? ' Airport queues are active; request a runway sequence for your position.' : '';
    return `I cannot confirm other traffic at the moment.${queueStatus}`;
  }
  const nearby = (traffic.players || []).map(player => {
    const lat1 = aircraft.lat * Math.PI / 180, lat2 = player.lat * Math.PI / 180;
    const dLat = (player.lat - aircraft.lat) * Math.PI / 180;
    const dLon = (player.lon - aircraft.lon) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const distanceNm = 3440.065 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    return { ...player, computedDistanceNm: distanceNm, relativeAltitudeFt: Math.round(player.altitudeFt - Number(aircraft.altitudeFt || 0)) };
  }).filter(item => Number.isFinite(item.computedDistanceNm) && item.computedDistanceNm <= 10)
    .sort((a, b) => a.computedDistanceNm - b.computedDistanceNm).slice(0, 3);
  if (!nearby.length) {
    const conflict = coordination?.available && coordination.conflicts?.length
      ? ' GeoFS conflict alert with ' + coordination.conflicts[0].callsign + '; coordinate with Approach.' : '';
    const queues = coordination?.available && coordination.sequences?.length
      ? ' Runway queues: ' + coordination.sequences.slice(0, 2).map(item => item.runway + ' ' + item.departure + ' dep/' + item.arrival + ' arr').join('; ') + '.' : '';
    return cleanText('No other aircraft reported nearby.' + conflict + queues, MAX_REPLY_CHARS);
  }
  const summary = nearby.map(item => `${item.callsign} ${item.computedDistanceNm.toFixed(1)} NM, ${item.relativeAltitudeFt >= 0 ? '+' : ''}${item.relativeAltitudeFt} ft`).join('; ');
  const closeTraffic = nearby.filter(item => item.computedDistanceNm <= 1.0 && Math.abs(item.relativeAltitudeFt) <= 500);
  const proximity = closeTraffic.length
    ? ' GeoFS proximity alert: ' + closeTraffic[0].callsign + ' is close in this game snapshot; coordinate with Approach before changing the simulated route.'
    : '';
  const conflict = coordination?.available && coordination.conflicts?.length
    ? ` GeoFS conflict alert with ${coordination.conflicts[0].callsign}; coordinate with Approach.` : '';
  const queues = coordination?.available && coordination.sequences?.length
    ? ` Runway queues: ${coordination.sequences.slice(0, 2).map(item => item.runway + ' ' + item.departure + ' dep/' + item.arrival + ' arr').join('; ')}.` : '';
  return cleanText(`nearby traffic: ${summary}.${proximity}${conflict}${queues}`, MAX_REPLY_CHARS);
}

function validateSimInstructionText(payload, reply) {
  const heading = reply.match(/\b(?:heading|vector)\s*(?:to\s*)?(\d{1,3})\b/i);
  if (heading && Number(heading[1]) > 359) return false;
  const altitude = reply.match(/\b(?:climb|descend|maintain|assigned altitude|altitude)\s*(?:to|at|of)?\s*(\d{1,2},?\d{3}|\d{3,5})\s*(?:ft|feet)?\b/i);
  if (altitude && (Number(altitude[1].replace(/,/g, '')) < 500 || Number(altitude[1].replace(/,/g, '')) > 45000)) return false;
  const flightLevel = reply.match(/\b(?:FL|flight level)\s*(\d{2,3})\b/i);
  if (flightLevel && (Number(flightLevel[1]) * 100 < 500 || Number(flightLevel[1]) * 100 > 45000)) return false;
  const squawk = reply.match(/\bsquawk\s+(\d{4})\b/i);
  if (squawk && /[89]/.test(squawk[1])) return false;
  if (/\b(?:runway (?:is )?clear|no traffic|traffic is clear|all clear)\b/i.test(reply)) {
    const runway = parseRequestedRunway(payload.pilotMessage) || parseRequestedRunway(reply);
    if (!runway || assessGeoFsRunway(payload, runway).status !== 'clear') return false;
  }
  return true;
}

function projectedGeoFsTrafficDistanceNm(own, other, ownHeading, lookAheadSeconds = 90) {
  if (![own?.lat, own?.lon, own?.speedKnots, other?.lat, other?.lon, other?.speedKnots, other?.heading, ownHeading]
    .every(value => value != null && Number.isFinite(Number(value)))) return null;
  const latitude = (Number(own.lat) + Number(other.lat)) * 0.5 * Math.PI / 180;
  const rx = (Number(other.lon) - Number(own.lon)) * 60 * Math.cos(latitude);
  const ry = (Number(other.lat) - Number(own.lat)) * 60;
  const ownRad = Number(ownHeading) * Math.PI / 180;
  const otherRad = Number(other.heading) * Math.PI / 180;
  const vx = (Number(other.speedKnots) * Math.sin(otherRad) - Number(own.speedKnots) * Math.sin(ownRad)) / 3600;
  const vy = (Number(other.speedKnots) * Math.cos(otherRad) - Number(own.speedKnots) * Math.cos(ownRad)) / 3600;
  const vv = vx * vx + vy * vy;
  const seconds = vv > 1e-8
    ? Math.max(0, Math.min(lookAheadSeconds, -(rx * vx + ry * vy) / vv))
    : 0;
  return Math.hypot(rx + vx * seconds, ry + vy * seconds);
}

function validateGeoFsTrafficAvoidanceHeading(payload, reply) {
  const match = String(reply || '').match(/\b(?:heading|vector)\s*(?:to\s*)?(\d{1,3})\b/i);
  if (!match || Number(match[1]) > 359) return false;
  const conflicts = Array.isArray(payload?.airportCoordination?.conflicts)
    ? payload.airportCoordination.conflicts.slice(0, 3) : [];
  const players = Array.isArray(payload?.trafficSnapshot?.players) ? payload.trafficSnapshot.players : [];
  if (!conflicts.length || !payload?.trafficSnapshot?.available) return false;

  let validated = 0;
  for (const conflict of conflicts) {
    const callsign = cleanText(conflict?.callsign || '', 24).toUpperCase();
    const other = players.find(player => cleanText(player?.callsign || '', 24).toUpperCase() === callsign);
    if (!other) return false;
    const currentDistance = projectedGeoFsTrafficDistanceNm(payload.aircraft, other, payload.aircraft?.heading);
    const proposedDistance = projectedGeoFsTrafficDistanceNm(payload.aircraft, other, Number(match[1]));
    if (currentDistance == null || proposedDistance == null) return false;
    // The correction must materially improve the 90-second game-track projection.
    if (proposedDistance <= currentDistance + 0.05) return false;
    validated++;
  }
  return validated > 0;
}

function geoFsDistanceNm(a, b) {
  const rad = Math.PI / 180;
  const p1 = Number(a?.lat) * rad;
  const p2 = Number(b?.lat) * rad;
  const dp = (Number(b?.lat) - Number(a?.lat)) * rad;
  const dl = (Number(b?.lon) - Number(a?.lon)) * rad;
  if (![p1, p2, dp, dl].every(Number.isFinite)) return NaN;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function initialBearingDegreesBetween(from, to) {
  const rad = Math.PI / 180;
  const lat1 = Number(from?.lat) * rad;
  const lat2 = Number(to?.lat) * rad;
  const deltaLon = (Number(to?.lon) - Number(from?.lon)) * rad;
  const y = Math.sin(deltaLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2)
    - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLon);
  if (![lat1, lat2, deltaLon, x, y].every(Number.isFinite)
      || Math.abs(x) + Math.abs(y) < 1e-12) return null;
  return (Math.atan2(y, x) / rad + 360) % 360;
}

function destinationPointNm(point, bearingDegrees, distanceNm) {
  const rad = Math.PI / 180;
  const angular = Number(distanceNm) / 3440.065;
  const bearing = Number(bearingDegrees) * rad;
  const lat1 = Number(point?.lat) * rad;
  const lon1 = Number(point?.lon) * rad;
  if (![angular, bearing, lat1, lon1].every(Number.isFinite)) return null;
  const sinLat2 = Math.sin(lat1) * Math.cos(angular)
    + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
  const lon2 = lon1 + Math.atan2(
    Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
    Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2)
  );
  const result = { lat: lat2 / rad, lon: ((lon2 / rad + 540) % 360) - 180 };
  return Number.isFinite(result.lat) && Number.isFinite(result.lon) ? result : null;
}

// Approach guidance is geometry-driven. The Worker returns distance triggers and
// chart-axis target distances; the simulator client calculates each heading from
// the aircraft's live position when the trigger is reached.
function buildSimApproachVectorOutput(payload) {
  const callsign = cleanText(payload?.callsign || 'Aircraft', 24);
  const runway = selectedApproachRunway(payload);
  if (!runway) {
    return { decision: 'respond', reply: `${callsign}, confirm the runway for vectors.` };
  }
  if (!(payload?.airport?.runways || []).some(item => String(item).toUpperCase() === runway)) {
    return { decision: 'respond', reply: `${callsign}, runway ${runway} is not listed at this airport.` };
  }
  const aircraft = payload.aircraft || {};
  if (aircraft.onGround === true) {
    return { decision: 'respond', reply: `${callsign}, request vectors once airborne.` };
  }
  if (![aircraft.lat, aircraft.lon].every(value => value != null && Number.isFinite(Number(value)))) {
    return { decision: 'respond', reply: `${callsign}, unable to establish a position for runway ${runway} vectors.` };
  }
  const runwayRecord = (payload.airport?.runwayGeometry || []).find(item =>
    Array.isArray(item?.ends) && item.ends.some(end => String(end?.id || '').toUpperCase() === runway));
  const threshold = runwayRecord?.ends?.find(end => String(end?.id || '').toUpperCase() === runway);
  const reciprocal = runwayRecord?.ends?.find(end => String(end?.id || '').toUpperCase() !== runway);
  if (!threshold || !reciprocal
      || ![threshold.lat, threshold.lon, reciprocal.lat, reciprocal.lon]
        .every(value => value != null && Number.isFinite(Number(value)))) {
    return { decision: 'respond', reply: `${callsign}, vectors for runway ${runway} are unavailable at this time.` };
  }

  const currentDistanceNm = geoFsDistanceNm(aircraft, threshold);
  if (!Number.isFinite(currentDistanceNm) || currentDistanceNm < 1.7 || currentDistanceNm > 60) {
    return { decision: 'respond', reply: currentDistanceNm > 60
      ? `${callsign}, runway ${runway} vectors will be available closer to the airport.`
      : `${callsign}, continue toward runway ${runway}.` };
  }
  const approachBearing = initialBearingDegreesBetween(threshold, reciprocal);
  if (approachBearing == null) {
    return { decision: 'respond', reply: `${callsign}, vectors for runway ${runway} are unavailable at this time.` };
  }

  let steps;
  let initialTargetDistanceNm;
  if (currentDistanceNm > 24) {
    initialTargetDistanceNm = 20;
    steps = [
      { triggerDistanceNm: 20, targetDistanceNm: 10 },
      { triggerDistanceNm: 10, targetDistanceNm: 3 },
      { triggerDistanceNm: 3, targetDistanceNm: 0 }
    ];
  } else if (currentDistanceNm > 12) {
    initialTargetDistanceNm = 8;
    steps = [
      { triggerDistanceNm: 8, targetDistanceNm: 4 },
      { triggerDistanceNm: 4, targetDistanceNm: 1.5 },
      { triggerDistanceNm: 1.5, targetDistanceNm: 0 }
    ];
  } else if (currentDistanceNm > 6) {
    initialTargetDistanceNm = 4;
    steps = [
      { triggerDistanceNm: 4, targetDistanceNm: 1.5 },
      { triggerDistanceNm: 1.5, targetDistanceNm: 0 }
    ];
  } else if (currentDistanceNm > 4) {
    initialTargetDistanceNm = 2.4;
    steps = [
      { triggerDistanceNm: 2.4, targetDistanceNm: 1 },
      { triggerDistanceNm: 1, targetDistanceNm: 0 }
    ];
  } else if (currentDistanceNm > 2.5) {
    initialTargetDistanceNm = 1.2;
    steps = [{ triggerDistanceNm: 1.2, targetDistanceNm: 0 }];
  } else {
    initialTargetDistanceNm = 0;
    steps = [];
  }

  if (steps.length) {
    const firstTarget = destinationPointNm(threshold, (approachBearing + 180) % 360, initialTargetDistanceNm);
    const heading = firstTarget
      ? initialBearingDegreesBetween(aircraft, firstTarget) : null;
    if (heading == null) {
      return { decision: 'respond', reply: `${callsign}, vectors for runway ${runway} are unavailable at this time.` };
    }
    const headingText = String(Math.round(heading) % 360).padStart(3, '0');
    return {
      decision: 'respond',
      reply: `${callsign}, turn heading ${headingText} for runway ${runway}.`,
      approachPlan: {
        runway,
        approachBearing,
        initialTargetDistanceNm,
        steps
      }
    };
  }

  const heading = initialBearingDegreesBetween(aircraft, threshold);
  if (heading == null) {
    return { decision: 'respond', reply: `${callsign}, continue toward runway ${runway}.` };
  }
  return {
    decision: 'respond',
    reply: `${callsign}, turn heading ${String(Math.round(heading) % 360).padStart(3, '0')} direct to runway ${runway}.`
  };
}

function isKnownTrafficCallsign(value) {
  const callsign = cleanText(value, 24).toUpperCase();
  return Boolean(callsign) && !['UNKNOWN', 'N/A', 'NA', 'NONE', 'NULL', 'AIRCRAFT'].includes(callsign);
}

function buildTrafficAvoidanceOutput(payload) {
  const conflicts = Array.isArray(payload?.airportCoordination?.conflicts)
    ? payload.airportCoordination.conflicts.slice(0, 3) : [];
  const players = Array.isArray(payload?.trafficSnapshot?.players) ? payload.trafficSnapshot.players : [];
  const own = payload?.aircraft || {};
  if (!payload?.trafficSnapshot?.available || !conflicts.length
      || ![own.speedKnots, own.heading].every(value => value != null && Number.isFinite(Number(value)))) {
    return { decision: 'ignore', reply: '' };
  }

  const tracks = [];
  for (const conflict of conflicts) {
    const callsign = cleanText(conflict?.callsign || '', 24).toUpperCase();
    if (!isKnownTrafficCallsign(callsign)) return { decision: 'ignore', reply: '' };
    const matches = players.filter(player => cleanText(player?.callsign || '', 24).toUpperCase() === callsign);
    if (matches.length !== 1) return { decision: 'ignore', reply: '' };
    const other = matches[0];
    if (![other.lat, other.lon, other.speedKnots, other.heading, other.altitudeFt]
      .every(value => value != null && Number.isFinite(Number(value)))) return { decision: 'ignore', reply: '' };
    const currentDistance = projectedGeoFsTrafficDistanceNm(own, other, Number(own.heading));
    if (currentDistance == null) return { decision: 'ignore', reply: '' };
    tracks.push({ other, currentDistance });
  }

  let bestHeading = null;
  let bestScore = -Infinity;
  for (let candidate = 0; candidate < 360; candidate += 5) {
    const turn = Math.abs(((candidate - Number(own.heading) + 540) % 360) - 180);
    if (turn < 10 || turn > 120) continue;
    const improvements = tracks.map(({ other, currentDistance }) => {
      const proposed = projectedGeoFsTrafficDistanceNm(own, other, candidate);
      return proposed == null ? -Infinity : proposed - currentDistance;
    });
    if (!improvements.every(value => Number.isFinite(value) && value >= 0.08)) continue;
    const score = Math.min(...improvements) - turn * 0.0005;
    if (score > bestScore + 1e-9) {
      bestScore = score;
      bestHeading = candidate;
    }
  }

  if (bestHeading == null) return { decision: 'ignore', reply: '' };
  const pilotCallsign = cleanText(payload?.callsign || 'Aircraft', 24);
  return {
    decision: 'respond',
    reply: `${pilotCallsign}, turn heading ${String(bestHeading).padStart(3, '0')} to avoid traffic.`
  };
}

function validateApproachPlan(payload, modelOutput, initialReply) {
  if (payload?.simulationMode !== 'GEOFS_ROLEPLAY' || payload?.service !== 'APPROACH'
      || payload?.proactiveIntent === 'traffic_avoidance'
      || !isSimApproachVectorRequest(payload) || !isObject(modelOutput?.approachPlan)) return null;

  const plan = modelOutput.approachPlan;
  const runway = cleanText(plan.runway, 6).toUpperCase();
  if (!runway || !(payload.airport?.runways || []).some(item => String(item).toUpperCase() === runway)) return null;
  const runwayContext = [
    ...(Array.isArray(payload.conversation) ? payload.conversation.map(entry => String(entry?.text || '')) : []),
    String(payload.pilotMessage || '')
  ].join(' ');
  const runwayMentions = [...runwayContext.matchAll(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/gi)];
  const selectedRunway = selectedApproachRunway(payload)
    || (runwayMentions.length
      ? String(Number(runwayMentions[runwayMentions.length - 1][1])).padStart(2, '0')
        + String(runwayMentions[runwayMentions.length - 1][2] || '').toUpperCase()
      : '');
  if (selectedRunway && selectedRunway !== runway) return null;
  const runwayRecord = (payload.airport?.runwayGeometry || []).find(item =>
    Array.isArray(item?.ends) && item.ends.some(end => String(end?.id || '').toUpperCase() === runway));
  const threshold = runwayRecord?.ends?.find(end => String(end?.id || '').toUpperCase() === runway);
  if (!threshold || payload.aircraft?.lat == null || payload.aircraft?.lon == null) return null;

  const currentDistanceNm = geoFsDistanceNm(payload.aircraft, threshold);
  if (!Number.isFinite(currentDistanceNm) || currentDistanceNm < 2.5 || currentDistanceNm > 60) return null;
  if (!Array.isArray(plan.steps) || plan.steps.length < 2) return null;

  const initialHeadingMatch = String(initialReply || '').match(/\b(?:heading|vector)\s*(?:to\s*)?(\d{1,3})\b/i);
  const initialAltitudeMatch = String(initialReply || '').match(/\b(?:climb|descend|maintain|altitude)\s*(?:to|at|of)?\s*(\d{3,5})\s*(?:ft|feet)?\b/i);
  let previousDistanceNm = currentDistanceNm;
  let previousHeading = initialHeadingMatch ? Number(initialHeadingMatch[1]) : null;
  let previousAltitude = initialAltitudeMatch ? Number(initialAltitudeMatch[1]) : null;
  const steps = [];

  for (const rawStep of plan.steps.slice(0, 3)) {
    const triggerDistanceNm = Number(rawStep?.triggerDistanceNm);
    const stepReply = cleanText(rawStep?.reply, MAX_REPLY_CHARS);
    if (!Number.isFinite(triggerDistanceNm) || triggerDistanceNm < 0.8 || triggerDistanceNm > 40
        || triggerDistanceNm >= previousDistanceNm - 0.8 || triggerDistanceNm >= currentDistanceNm - 0.8
        || !stepReply || !validateSimInstructionText(payload, stepReply)) return null;

    const headingMatch = stepReply.match(/\b(?:heading|vector)\s*(?:to\s*)?(\d{1,3})\b/i);
    if (!headingMatch || Number(headingMatch[1]) > 359) return null;
    const heading = Number(headingMatch[1]);
    const altitudeMatch = stepReply.match(/\b(?:climb|descend|maintain|altitude)\s*(?:to|at|of)?\s*(\d{3,5})\s*(?:ft|feet)?\b/i);
    const altitude = altitudeMatch ? Number(altitudeMatch[1]) : previousAltitude;
    const headingDelta = previousHeading == null ? 360 : Math.abs(((heading - previousHeading + 540) % 360) - 180);
    if (previousHeading != null && headingDelta < 4 && altitude === previousAltitude) return null;

    steps.push({ triggerDistanceNm: Number(triggerDistanceNm.toFixed(2)), reply: stepReply });
    previousDistanceNm = triggerDistanceNm;
    previousHeading = heading;
    previousAltitude = altitude;
  }

  return steps.length >= 2 ? { runway, steps } : null;
}

function enforceOutput(payload, modelOutput) {
  const service = payload.service;
  const message = payload.pilotMessage;
  const simulationOnly = payload.simulationMode === 'GEOFS_ROLEPLAY';

  if (simulationOnly && isSimVectorRequest(message) && !['APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL'].includes(service)) {
    return { decision: 'respond', reply: 'Heading and vector requests are handled by Approach, Departure or Control. Tune the listed service.' };
  }
  if (simulationOnly && isSimAltitudeRequest(message) && !['CLEARANCE', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL'].includes(service)) {
    return { decision: 'respond', reply: 'Altitude assignments are handled by Clearance, Approach, Director, Departure or Control. Tune the listed service.' };
  }
  if (simulationOnly && isSimSquawkRequest(message) && !['CLEARANCE', 'DEPARTURE', 'CONTROL'].includes(service)) {
    return { decision: 'respond', reply: 'Squawk assignments are handled by Clearance, Departure or Control. Tune the listed service.' };
  }

  if (simulationOnly && service === 'GROUND' && isGroundTaxiMovementRequest(message)
      && !isAircraftConfirmedOnAirportGround(payload)) {
    return geoFsGroundMovementBlockReply(payload);
  }

  if (simulationOnly && needsHumanEmergency(message) && !hasPriorSimEmergencyAcknowledgement(payload)) {
    return { decision: 'respond', reply: geoFsSimEmergencyReply(payload) };
  }
  if (simulationOnly) {
    const runwayIntent = getSimulationRunwayIntent(message, service);
    if (runwayIntent) return geoFsSimRunwayReply(payload, runwayIntent);
    if (payload.proactiveIntent !== 'traffic_avoidance' && /\b(?:traffic|separation|nearby aircraft|other aircraft)\b/i.test(message)) {
      return { decision: 'respond', reply: geoFsSimTrafficReply(payload) };
    }
  } else if (needsHumanEmergency(message) || needsHumanRunwayOperation(message)) {
    return { decision: 'human_required', reply: '' };
  }

  const ordinaryTaxiRouteRequest = service === 'GROUND'
    && /\b(?:request\s+(?:a\s+)?taxi|taxi\s+to\s+(?:runway|rwy)|request\s+taxi\s+route|taxi\s+information)\b/i.test(message)
    && !needsHumanRunwayOperation(message) && !needsHumanEmergency(message);

  if (ordinaryTaxiRouteRequest && payload.proactiveIntent !== 'departure_ground' && payload.groundRoute.routeVerified
      && ['complete', 'partial'].includes(payload.groundRoute.routeLevel)) {
    return { decision: 'respond', reply: payload.groundRoute.routeLevel === 'partial'
      ? 'a partial chart-derived taxi route is available; stop at the end of the listed route.'
      : 'a chart-derived taxi route to the listed holding point is available.' };
  }
  if (ordinaryTaxiRouteRequest && payload.proactiveIntent !== 'departure_ground' && !payload.groundRoute.routeVerified) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }

  const decision = ['respond', 'ignore', 'human_required'].includes(modelOutput?.decision)
    ? modelOutput.decision : 'ignore';
  if (decision === 'ignore') return { decision: 'respond', reply: safeFallback(service, payload) };
  if (decision === 'human_required') return { decision: 'respond', reply: safeFallback(service, payload) };

  let reply = cleanText(modelOutput?.reply, MAX_REPLY_CHARS);
  if (!reply) return { decision: 'respond', reply: safeFallback(service, payload) };
  if (simulationOnly) {
    const replyRunwayIntent = getSimulationRunwayIntent(reply, service);
    if (replyRunwayIntent) {
      // A model reply must never originate a runway operation. The pilot's
      // explicit request is handled deterministically earlier in this function.
      return { decision: 'respond', reply: 'Please clarify the operation you are requesting.' };
    }
    if (/\b(?:heading|vector|turn left|turn right)\b/i.test(reply) && !['APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL'].includes(service)) {
      return { decision: 'respond', reply: `Heading and vector instructions are not handled by ${service}. Use Approach, Departure or Control.` };
    }
    if (/\b(?:climb|descend|maintain altitude|assigned altitude|flight level)\b/i.test(reply) && !['CLEARANCE', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL'].includes(service)) {
      return { decision: 'respond', reply: `Altitude assignments are not handled by ${service}. Use Clearance, Approach, Departure or Control.` };
    }
    if (/\bsquawk\s+\d{4}\b/i.test(reply) && !['CLEARANCE', 'DEPARTURE', 'CONTROL'].includes(service)) {
      return { decision: 'respond', reply: `Squawk assignments are not handled by ${service}. Use Clearance, Departure or Control.` };
    }
  }

  if (simulationOnly && payload.proactiveIntent === 'traffic_avoidance'
      && (service !== 'APPROACH' || !payload.trafficSnapshot?.available
        || !payload.airportCoordination?.conflicts?.length)) {
    return { decision: 'respond', reply: 'Traffic convergence is no longer confirmed in the latest GeoFS snapshot. Continue along the current flight plan while Approach rechecks the traffic picture.' };
  }
  if (simulationOnly && !validateSimInstructionText(payload, reply)) {
    return { decision: 'respond', reply: 'I cannot confirm that instruction from the current aircraft and airport information. Please clarify the request.' };
  }
  if (simulationOnly && payload.proactiveIntent === 'traffic_avoidance'
      && !validateGeoFsTrafficAvoidanceHeading(payload, reply)) {
    return { decision: 'respond', reply: 'I cannot confirm a heading correction that improves the current GeoFS traffic projection. Maintain the present simulated route while Approach rechecks the traffic picture.' };
  }
  if (simulationOnly && (payload.proactiveIntent === 'traffic_avoidance'
      || isSimApproachVectorRequest(payload))
      && !/\b(?:heading|vector)\s*(?:to\s*)?\d{1,3}\b/i.test(reply)) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  if (simulationOnly && /\b(?:assign(?:ed)? altitude|altitude assignment|climb to|descend to|maintain altitude)\b/i.test(message)
      && !/\b(?:climb|descend|maintain|altitude)\s*(?:to|at|of)?\s*\d{3,5}\s*(?:ft|feet)?\b/i.test(reply)) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  if (simulationOnly) {
    const handoff = reply.match(/\b(?:contact|tune|switch to|change to|transfer to|handoff to|handover to|hand over to)\s+(clearance|ground|tower|approach|director|departure|control|center|atis|weather|flight service|radio outlet|ctaf|unicom|ramp)\b(?:\s+(?:on|frequency)\s*(1\d\d\.\d{3})\s*mhz?)?/i);
    if (handoff) {
      const target = handoff[1].toUpperCase().replace(/\s+/g, ' ');
      const targetService = target === 'CENTER' ? 'CONTROL' : target;
      const targetFrequency = handoff[2] || '';
      const listed = (payload.airport?.frequencies || [])
        .filter(item => item.service === targetService && /^1\d\d\.\d{3}$/.test(item.frequency || ''));
      if (!listed.length) {
        return { decision: 'respond', reply: `${payload.callsign || 'Aircraft'}, ${targetService} is not available at this airport.` };
      }
      if (targetService === service) return { decision: 'respond', reply };
      // Use the canonical channel from the airport directory, never a model-invented frequency.
      const selected = listed[0];
      if (targetFrequency && !listed.some(item => item.frequency === targetFrequency)) {
        console.warn('[GeoFS AI] Model suggested an unlisted handoff frequency; using the airport directory entry.');
      }
      const call = payload.callsign ? `${payload.callsign}, ` : '';
      return {
        decision: 'respond',
        reply: `${call}contact ${targetService} on ${selected.frequency} MHz.`,
        handoff: { service: targetService, frequency: selected.frequency }
      };
    }
  }

  if (!simulationOnly && /\b(?:cleared for takeoff|cleared to land|line up and wait|cross runway|taxi across runway|takeoff clearance|landing clearance|enter runway|vacate runway)\b/i.test(reply)) {
    return { decision: 'human_required', reply: '' };
  }
  if (!simulationOnly && ['APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL'].includes(service)
      && /^(?:turn (?:left|right)|fly heading|descend to|climb to|maintain (?:altitude|flight level)|squawk \d|proceed direct|contact (?:approach|departure|center|tower))/i.test(reply)) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  if (service !== 'GROUND' && service !== 'RAMP' && /\b(?:taxi via|taxi to runway|push ?back approved|pushback approved|parking approved)\b/i.test(reply)) {
    return { decision: 'respond', reply: simulationOnly
      ? 'taxi, pushback and parking coordination belong to Ground or Ramp. Tune the corresponding listed service.'
      : 'Taxi, pushback and parking coordination should be handled by Ground or Ramp. Please tune the appropriate listed service.' };
  }
  if (service === 'GROUND' && !payload.groundRoute.routeVerified
      && /\b(?:taxi via|taxi to runway|cross runway|crossing runway|taxi across|push back approved|pushback approved)\b/i.test(reply)) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  reply = reply.replace(/^GEOFS SIM ATC:\s*/i, '').trim();
  const approachPlan = simulationOnly ? validateApproachPlan(payload, modelOutput, reply) : null;
  return {
    decision: 'respond',
    reply,
    ...(approachPlan ? { approachPlan } : {})
  };
}

export class GeoFSRateLimiter {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request, env = this.env) {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    let input;
    try { input = await request.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
    const ipHash = cleanText(input?.ipHash, 64);
    const pilotId = cleanText(input?.pilotId, 16);
    if (!ipHash || !pilotId) return new Response('Missing rate-limit identity', { status: 400 });

    const now = new Date();
    const hourKey = Math.floor(now.getTime() / 3600000);
    const dayKey = now.toISOString().slice(0, 10);
    const monthKey = now.toISOString().slice(0, 7);
    const perPilotLimit = Number(env.AI_PER_PLAYER_HOURLY || 12);
    const perIpLimit = Number(env.AI_PER_IP_HOURLY || 30);
    const dailyLimit = Number(env.AI_DAILY_LIMIT || 500);
    const monthlyLimit = Number(env.AI_MONTHLY_LIMIT || 5000);

    const outcome = await this.ctx.storage.transaction(async txn => {
      let state = await txn.get('counter-state');
      if (!state || state.hourKey !== hourKey) {
        state = { hourKey, dayKey: state?.dayKey || dayKey, monthKey: state?.monthKey || monthKey,
          perIp: {}, perPilot: {}, dailyCount: state?.dailyCount || 0, monthlyCount: state?.monthlyCount || 0 };
      }
      if (state.dayKey !== dayKey) { state.dayKey = dayKey; state.dailyCount = 0; }
      if (state.monthKey !== monthKey) { state.monthKey = monthKey; state.monthlyCount = 0; }
      const ipCount = Number(state.perIp[ipHash] || 0);
      const pilotCount = Number(state.perPilot[pilotId] || 0);
      if (ipCount >= perIpLimit) return { allowed: false, reason: 'IP hourly limit reached.' };
      if (pilotCount >= perPilotLimit) return { allowed: false, reason: 'Pilot hourly limit reached.' };
      if (state.dailyCount >= dailyLimit) return { allowed: false, reason: 'Daily AI request budget reached.' };
      if (state.monthlyCount >= monthlyLimit) return { allowed: false, reason: 'Monthly AI request budget reached.' };
      state.perIp[ipHash] = ipCount + 1;
      state.perPilot[pilotId] = pilotCount + 1;
      state.dailyCount += 1;
      state.monthlyCount += 1;
      await txn.put('counter-state', state);
      return { allowed: true, dailyRemaining: Math.max(0, dailyLimit - state.dailyCount), monthlyRemaining: Math.max(0, monthlyLimit - state.monthlyCount) };
    });
    return Response.json(outcome);
  }
}


function validatePrivateDelivery(input) {
  if (!isObject(input)) return { ok: false, error: 'Private delivery must be a JSON object.' };
  const recipientId = cleanText(input.recipientId, 16).toLowerCase();
  const messageId = cleanText(input.messageId, 180);
  const frequency = cleanText(input.frequency, 8);
  const text = cleanText(input.text, 220);
  const icao = cleanText(input.icao, 4).toUpperCase();
  const service = cleanText(input.service, 16).toUpperCase();
  const author = cleanText(input.author || `AI ${service}`, 24);
  const messageType = cleanText(input.messageType || 'GAF_AI_VOICE', 24).toUpperCase();
  const mode = cleanText(input.mode || 'AI', 16).toUpperCase();
  const speak = input.speak === true;
  const suggestedFrequency = cleanText(input.suggestedFrequency || '', 8);
  if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return { ok: false, error: 'Invalid private recipient.' };
  if (!messageId) return { ok: false, error: 'Missing private message ID.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Invalid private COM frequency.' };
  if (!text || text.length < 2) return { ok: false, error: 'Private AI message is empty.' };
  if (!/^[A-Z0-9]{4}$/.test(icao) || !AI_SERVICES.has(service)) return { ok: false, error: 'Invalid private ATC station.' };
  if (!['GAF_AI_VOICE', 'GAF_AI_PANEL'].includes(messageType)) return { ok: false, error: 'Invalid private message type.' };
  if (!['AI', 'HUMAN', 'HUMAN_REQUIRED'].includes(mode)) return { ok: false, error: 'Invalid private panel mode.' };
  if (suggestedFrequency && !/^1\d\d\.\d{3}$/.test(suggestedFrequency)) return { ok: false, error: 'Invalid suggested COM frequency.' };
  return { ok: true, value: { recipientId, messageId, frequency, text, icao, service, author, messageType, mode, speak, suggestedFrequency } };
}

function validateDispatcherRequest(input) {
  if (!isObject(input)) return { ok: false, error: 'AI panel request must be a JSON object.' };
  const recipientId = cleanText(input.recipientId, 16).toLowerCase();
  const pilotId = cleanText(input.pilotId, 32);
  const requestId = cleanText(input.requestId, 180);
  const frequency = cleanText(input.frequency, 8);
  const callsign = cleanText(input.callsign || 'Aircraft', 24);
  const text = cleanText(input.text, 220);
  if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return { ok: false, error: 'Invalid pilot recipient.' };
  if (!/^[a-z0-9_-]{1,32}$/i.test(pilotId)) return { ok: false, error: 'Invalid simulator pilot identity.' };
  if (!requestId) return { ok: false, error: 'Missing AI panel request ID.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Tune a valid COM frequency first.' };
  if (text.length < 3) return { ok: false, error: 'AI panel request is too short.' };
  return { ok: true, value: { recipientId, pilotId, requestId, frequency, callsign, text } };
}

// A single Durable Object owns the private AI transport. Pilot WebSockets are
// tagged by pseudonymous recipient ID; Live Map Dispatcher WebSockets use the
// dispatcher tag. 4.26.1 requests are processed by this Worker directly; the
// dispatcher socket remains only for legacy compatibility with older clients.
export class GeoFSAiPrivateChannel {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }

  async fetch(request, env = this.env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/dispatcher/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket upgrade required.', { status: 426 });
      const existing = this.ctx.getWebSockets('dispatcher') || [];
      if (existing.length >= 24) return new Response('Too many AI dispatcher sessions.', { status: 429 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], ['dispatcher']);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (url.pathname === '/v1/dispatch' && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return Response.json({ ok: false, error: 'Malformed AI panel request.' }, { status: 400 }); }
      const checked = validateDispatcherRequest(input);
      if (!checked.ok) return Response.json({ ok: false, error: checked.error }, { status: 400 });
      const value = checked.value;
      const now = Date.now();
      const rateState = await this.ctx.storage.get('dispatcher-rate-state') || { lastByRecipient: {} };
      rateState.lastByRecipient ||= {};
      const lastAt = Number(rateState.lastByRecipient[value.recipientId] || 0);
      if (now - lastAt < 3000) return Response.json({ ok: false, error: 'Please wait before sending another AI panel request.' }, { status: 429 });
      const sockets = this.ctx.getWebSockets('dispatcher') || [];
      let dispatched = 0;
      const message = { type: 'GAF_AI_PANEL_REQUEST', ...value, sentAt: now, expiresAt: now + PRIVATE_MESSAGE_TTL_MS };
      for (const socket of sockets) {
        try {
          if (socket.readyState === 1) { socket.send(JSON.stringify(message)); dispatched++; }
        } catch (_) { /* a closing dispatcher socket will reconnect */ }
      }
      if (!dispatched) return Response.json({ ok: false, error: 'No Live Map AI Dispatcher channel is connected. Keep the airport Live Map open.' }, { status: 503 });
      rateState.lastByRecipient[value.recipientId] = now;
      for (const [id, at] of Object.entries(rateState.lastByRecipient)) if (now - Number(at) > 3_600_000) delete rateState.lastByRecipient[id];
      await this.ctx.storage.put('dispatcher-rate-state', rateState);
      return Response.json({ ok: true, dispatched });
    }

    if (url.pathname === '/v1/connect' && request.method === 'GET') {
      const recipientId = cleanText(url.searchParams.get('recipientId'), 16).toLowerCase();
      if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return new Response('Invalid recipient.', { status: 400 });
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket upgrade required.', { status: 426 });
      const existingSockets = this.ctx.getWebSockets(`recipient:${recipientId}`) || [];
      if (existingSockets.length >= 4) return new Response('Too many private voice sessions for this recipient.', { status: 429 });
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server, [`recipient:${recipientId}`]);
      const state = await this.ctx.storage.get('private-state') || { pending: {} };
      const now = Date.now();
      const pending = Array.isArray(state.pending?.[recipientId]) ? state.pending[recipientId] : [];
      const remaining = [];
      for (const message of pending) {
        if (Number(message.expiresAt) <= now) continue;
        try { server.send(JSON.stringify(message)); }
        catch (_) { remaining.push(message); }
      }
      if (!state.pending) state.pending = {};
      if (remaining.length) state.pending[recipientId] = remaining;
      else delete state.pending[recipientId];
      await this.ctx.storage.put('private-state', state);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/v1/push' && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return Response.json({ ok: false, error: 'Malformed private payload.' }, { status: 400 }); }
      const checked = validatePrivateDelivery(input);
      if (!checked.ok) return Response.json({ ok: false, error: checked.error }, { status: 400 });
      const value = checked.value;
      const now = Date.now();
      const message = { type: value.messageType || 'GAF_AI_VOICE', ...value, createdAt: now, expiresAt: now + PRIVATE_MESSAGE_TTL_MS };
      const ipHash = cleanText(input.ipHash, 64) || 'unknown';
      const state = await this.ctx.storage.get('private-state') || {};
      const hourKey = Math.floor(now / 3_600_000);
      const dayKey = new Date(now).toISOString().slice(0, 10);
      const monthKey = new Date(now).toISOString().slice(0, 7);
      if (state.hourKey !== hourKey) {
        state.hourKey = hourKey;
        state.perRecipient = {};
        state.perIp = {};
      }
      if (state.dayKey !== dayKey) { state.dayKey = dayKey; state.dailyCount = 0; }
      if (state.monthKey !== monthKey) { state.monthKey = monthKey; state.monthlyCount = 0; }
      state.pending ||= {};
      state.seen ||= {};
      for (const [id, seenAt] of Object.entries(state.seen)) if (now - Number(seenAt) > 120_000) delete state.seen[id];
      if (state.seen[value.messageId]) return Response.json({ ok: true, duplicate: true, delivered: 0, queued: false });
      if (Number(state.perRecipient?.[value.recipientId] || 0) >= PRIVATE_PER_RECIPIENT_HOURLY) {
        return Response.json({ ok: false, error: 'Private AI recipient delivery limit reached.' }, { status: 429 });
      }
      if (Number(state.perIp?.[ipHash] || 0) >= PRIVATE_PER_IP_HOURLY) {
        return Response.json({ ok: false, error: 'Private AI network delivery limit reached.' }, { status: 429 });
      }
      if (Number(state.dailyCount || 0) >= PRIVATE_DAILY_LIMIT || Number(state.monthlyCount || 0) >= PRIVATE_MONTHLY_LIMIT) {
        return Response.json({ ok: false, error: 'Private AI delivery budget reached.' }, { status: 429 });
      }

      const sockets = this.ctx.getWebSockets(`recipient:${value.recipientId}`) || [];
      let delivered = 0;
      for (const socket of sockets) {
        try {
          if (socket.readyState === 1) { socket.send(JSON.stringify(message)); delivered++; }
        } catch (_) { /* a closing socket is handled by the pending queue below */ }
      }
      let queued = false;
      if (!delivered) {
        const existing = Array.isArray(state.pending[value.recipientId])
          ? state.pending[value.recipientId].filter(item => Number(item.expiresAt) > now) : [];
        if (existing.length >= PRIVATE_PENDING_PER_RECIPIENT) {
          return Response.json({ ok: false, error: 'Private recipient inbox is full.' }, { status: 429 });
        }
        existing.push(message);
        state.pending[value.recipientId] = existing;
        queued = true;
      }
      state.perRecipient ||= {};
      state.perIp ||= {};
      state.perRecipient[value.recipientId] = Number(state.perRecipient[value.recipientId] || 0) + 1;
      state.perIp[ipHash] = Number(state.perIp[ipHash] || 0) + 1;
      state.dailyCount = Number(state.dailyCount || 0) + 1;
      state.monthlyCount = Number(state.monthlyCount || 0) + 1;
      state.seen[value.messageId] = now;
      await this.ctx.storage.put('private-state', state);
      return Response.json({ ok: true, delivered, queued, expiresInMs: PRIVATE_MESSAGE_TTL_MS });
    }
    return new Response('Not found.', { status: 404 });
  }
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);
    const isHealthCheck = url.pathname === '/health' && request.method === 'GET';
    // Allow a top-level browser navigation or monitoring probe to read the
    // non-sensitive health status without an Origin header. All API requests
    // still require the exact GeoFS origin, and foreign origins are rejected.
    if ((origin && origin !== ALLOWED_ORIGIN) || (!origin && !isHealthCheck)) {
      return new Response('Forbidden origin', { status: 403 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    if (isHealthCheck) {
      // Direct panel requests need Gemini + the rate limiter, not a connected
      // Live Map or the legacy Durable Object voice-delivery channel.
      const panelReady = Boolean(env.GEMINI_API_KEY && env.AI_RATE_LIMITER);
      return jsonResponse({
        ok: panelReady, service: SERVICE_NAME, model: DEFAULT_MODEL, workerBuild: WORKER_BUILD,
        privateVoiceChannel: Boolean(env.AI_PRIVATE_CHANNEL),
        privatePanelChannel: panelReady, airportTrafficCoordinator: Boolean(env.AIRPORT_TRAFFIC_COORDINATOR), supportedServices: [...AI_SERVICES]
      }, panelReady ? 200 : 503, origin);
    }
    if (url.pathname === '/v1/dispatcher/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return jsonResponse({ error: 'WebSocket upgrade required.' }, 426, origin);
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI dispatcher channel is not configured.' }, 503, origin);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      return env.AI_PRIVATE_CHANNEL.get(id).fetch(request);
    }

    if (url.pathname === '/v1/telemetry' && request.method === 'POST') {
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'Telemetry request too large.' }, 413, origin);
      let bodyText;
      try { bodyText = await request.text(); }
      catch { return jsonResponse({ error: 'Unable to read telemetry request.' }, 400, origin); }
      if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) {
        return jsonResponse({ error: 'Telemetry request too large.' }, 413, origin);
      }
      let raw;
      try { raw = JSON.parse(bodyText); }
      catch { return jsonResponse({ error: 'Malformed telemetry request.' }, 400, origin); }
      const checked = validatePayload(raw);
      if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
      if (checked.value.simulationMode !== 'GEOFS_ROLEPLAY') {
        return jsonResponse({ error: 'Telemetry is available only for GeoFS role-play.' }, 400, origin);
      }
      const coordination = await updateAirportTrafficCoordinator(env, checked.value, '', true);
      return jsonResponse({
        ok: true, workerBuild: WORKER_BUILD,
        icao: checked.value.icao,
        coordinationAvailable: coordination?.available === true,
        throttled: coordination?.throttled === true,
        trafficAvailable: coordination?.trafficAvailable === true,
        conflicts: coordination?.conflicts || [],
        sequences: coordination?.sequences || [],
        ownQueues: coordination?.ownQueues || []
      }, 200, origin);
    }

    if (url.pathname === '/v1/request' && request.method === 'POST') {
      // 4.26.1: process the request inside Cloudflare. No Live Map browser
      // socket is required to act as the airport AI Dispatcher.
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'AI panel request too large.' }, 413, origin);
      let bodyText;
      try { bodyText = await request.text(); }
      catch { return jsonResponse({ error: 'Unable to read AI panel request.' }, 400, origin); }
      if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) {
        return jsonResponse({ error: 'AI panel request too large.' }, 413, origin);
      }
      let raw;
      try { raw = JSON.parse(bodyText); }
      catch { return jsonResponse({ error: 'Malformed AI panel request.' }, 400, origin); }
      const checked = validatePayload(raw);
      if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
      if (!checked.value.requestId) return jsonResponse({ error: 'Missing AI panel request ID.' }, 400, origin);

      const requestMeta = {
        workerBuild: WORKER_BUILD,
        requestId: checked.value.requestId,
        icao: checked.value.icao,
        service: checked.value.service,
        frequency: checked.value.frequency
      };
      if (checked.value.simulationMode === 'GEOFS_ROLEPLAY') {
        if (needsHumanEmergency(checked.value.pilotMessage) && !hasPriorSimEmergencyAcknowledgement(checked.value)) {
          return jsonResponse({ ok: true, ...requestMeta, decision: 'respond', reply: geoFsSimEmergencyReply(checked.value) }, 200, origin);
        }
        if (checked.value.service === 'GROUND'
            && isGroundTaxiMovementRequest(checked.value.pilotMessage)
            && !isAircraftConfirmedOnAirportGround(checked.value)) {
          return jsonResponse({ ok: true, ...requestMeta, ...geoFsGroundMovementBlockReply(checked.value) }, 200, origin);
        }
        const simRunwayIntent = getSimulationRunwayIntent(checked.value.pilotMessage, checked.value.service);
        const coordination = await updateAirportTrafficCoordinator(env, checked.value, simRunwayIntent);
        checked.value.airportCoordination = coordination?.available ? {
          icao: coordination.icao,
          sequences: coordination.sequences || [],
          activeOperation: coordination.activeOperation || null,
          conflicts: coordination.conflicts || [],
          trafficAvailable: coordination.trafficAvailable === true
        } : null;
        if (simRunwayIntent) {
          return jsonResponse({ ok: true, ...requestMeta, ...geoFsSimRunwayReply(checked.value, simRunwayIntent, coordination) }, 200, origin);
        }
        if (checked.value.proactiveIntent !== 'traffic_avoidance'
            && /\b(?:traffic|separation|nearby aircraft|other aircraft|departure queue|arrival queue|landing sequence|departure sequence|queue status)\b/i.test(checked.value.pilotMessage)) {
          return jsonResponse({ ok: true, ...requestMeta, decision: 'respond', reply: geoFsSimTrafficReply(checked.value, coordination) }, 200, origin);
        }
      } else if (needsHumanEmergency(checked.value.pilotMessage)
          || needsHumanRunwayOperation(checked.value.pilotMessage)) {
        return jsonResponse({ ok: true, ...requestMeta, decision: 'human_required', reply: '' }, 200, origin);
      }

      let rate;
      try { rate = await checkRateLimit(request, env, checked.value.pilotId); }
      catch (error) {
        console.error('[GeoFS AI] Rate limiter unavailable:', error);
        return jsonResponse({ error: 'AI service is temporarily unavailable.' }, 503, origin);
      }
      if (!rate?.allowed) return jsonResponse({ error: rate?.reason || 'AI request limit reached.' }, 429, origin);

      if (checked.value.simulationMode === 'GEOFS_ROLEPLAY'
          && checked.value.service === 'APPROACH'
          && checked.value.proactiveIntent === 'traffic_avoidance') {
        return jsonResponse({
          ok: true, ...requestMeta, ...buildTrafficAvoidanceOutput(checked.value)
        }, 200, origin);
      }
      if (checked.value.simulationMode === 'GEOFS_ROLEPLAY'
          && checked.value.service === 'APPROACH'
          && checked.value.proactiveIntent !== 'traffic_avoidance'
          && isSimApproachVectorRequest(checked.value)
          && selectedApproachRunway(checked.value)) {
        return jsonResponse({
          ok: true, ...requestMeta, ...buildSimApproachVectorOutput(checked.value)
        }, 200, origin);
      }

      try {
        const { parsed } = await callGemini(checked.value, env);
        const result = enforceOutput(checked.value, parsed);
        return jsonResponse({
          ok: true, ...requestMeta, ...result,
          routeVerified: checked.value.service === 'GROUND' ? checked.value.groundRoute.routeVerified : null,
          routeLevel: checked.value.service === 'GROUND' ? checked.value.groundRoute.routeLevel : null,
          routeReason: checked.value.service === 'GROUND' ? checked.value.groundRoute.reasonCode || null : null
        }, 200, origin);
      } catch (error) {
        console.error('[GeoFS AI] Direct panel model request failed:', {
          status: error?.status || 0,
          message: cleanText(error?.message, 200),
          detail: cleanText(error?.detail, 500)
        });
        const upstreamStatus = Number(error?.status || 0);
        const status = [429, 503, 504].includes(upstreamStatus) ? upstreamStatus : 502;
        const diagnostic = upstreamStatus
          ? `Gemini API HTTP ${upstreamStatus}`
          : cleanText(error?.message || 'The model returned an empty or invalid response.', 120);
        return jsonResponse({ error: 'AI response generation failed.', diagnostic }, status, origin);
      }
    }

    if (url.pathname === '/v1/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'WebSocket upgrade required.' }, 426, origin);
      }
      const recipientId = cleanText(url.searchParams.get('recipientId'), 16).toLowerCase();
      if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return jsonResponse({ error: 'Invalid recipient.' }, 400, origin);
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI channel is not configured.' }, 503, origin);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      return env.AI_PRIVATE_CHANNEL.get(id).fetch(request);
    }

    if (url.pathname === '/v1/deliver' && request.method === 'POST') {
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI channel is not configured.' }, 503, origin);
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > 4096) return jsonResponse({ error: 'Private delivery request too large.' }, 413, origin);
      let bodyText;
      try { bodyText = await request.text(); } catch { return jsonResponse({ error: 'Unable to read private delivery request.' }, 400, origin); }
      if (new TextEncoder().encode(bodyText).length > 4096) return jsonResponse({ error: 'Private delivery request too large.' }, 413, origin);
      let raw;
      try { raw = JSON.parse(bodyText); } catch { return jsonResponse({ error: 'Malformed private delivery JSON.' }, 400, origin); }
      const checked = validatePrivateDelivery(raw);
      if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const ipHash = await sha256Hex(ip);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      const stub = env.AI_PRIVATE_CHANNEL.get(id);
      const internal = new Request('https://private-channel/v1/push', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checked.value, ipHash })
      });
      const result = await stub.fetch(internal);
      const payload = await result.json().catch(() => ({ ok: false, error: 'Private channel returned an invalid response.' }));
      return jsonResponse(payload, result.status, origin);
    }

    if (url.pathname !== '/v1/respond' || request.method !== 'POST') {
      return jsonResponse({ error: 'Not found.' }, 404, origin);
    }
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'Request too large.' }, 413, origin);
    let bodyText;
    try { bodyText = await request.text(); } catch { return jsonResponse({ error: 'Unable to read request.' }, 400, origin); }
    if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) return jsonResponse({ error: 'Request too large.' }, 413, origin);
    let raw;
    try { raw = JSON.parse(bodyText); } catch { return jsonResponse({ error: 'Malformed JSON.' }, 400, origin); }
    const checked = validatePayload(raw);
    if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
    if (needsHumanEmergency(checked.value.pilotMessage)
          || needsHumanRunwayOperation(checked.value.pilotMessage)) {
      return jsonResponse({ decision: 'human_required', reply: '' }, 200, origin);
    }

    let rate;
    try { rate = await checkRateLimit(request, env, checked.value.pilotId); }
    catch (error) {
      console.error('[GeoFS AI] Rate limiter unavailable:', error);
      return jsonResponse({ error: 'AI service is temporarily unavailable.' }, 503, origin);
    }
    if (!rate?.allowed) return jsonResponse({ error: rate?.reason || 'AI request limit reached.' }, 429, origin);

    try {
      const { parsed } = await callGemini(checked.value, env);
      const result = enforceOutput(checked.value, parsed);
      return jsonResponse(result, 200, origin);
    } catch (error) {
      console.error('[GeoFS AI] Model request failed:', {
        status: error?.status || 0,
        message: cleanText(error?.message, 200),
        detail: cleanText(error?.detail, 500)
      });
      const status = error?.status === 429 ? 429 : 502;
      return jsonResponse({ error: 'AI response generation failed.' }, status, origin);
    }
  }
};