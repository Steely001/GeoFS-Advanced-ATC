const TRACK_TTL_MS = 30_000;
const QUEUE_TTL_MS = 180_000;
const OPERATION_LOCK_TTL_MS = 120_000;
const MAX_TRACKS = 80;
const MAX_QUEUE_PER_RUNWAY = 32;

// These are coarse GeoFS gameplay alert bands, not real-world separation minima.
const GAME_CONFLICT_DISTANCE_NM = 0.35;
const GAME_CONFLICT_VERTICAL_FT = 500;
const GAME_CONFLICT_LOOKAHEAD_SEC = 90;

function text(value, limit = 80) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}
function finite(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}
function validRunway(value) {
  const runway = text(value, 6).toUpperCase().match(/^([0-9]{1,2})([LRC])?$/);
  return runway ? String(Number(runway[1])).padStart(2, '0') + (runway[2] || '') : '';
}
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }

function distanceNm(a, b) {
  const lat = (Number(a.lat) + Number(b.lat)) * 0.5 * Math.PI / 180;
  const east = (Number(b.lon) - Number(a.lon)) * 60 * Math.cos(lat);
  const north = (Number(b.lat) - Number(a.lat)) * 60;
  return Math.hypot(east, north);
}

function getRunwayGroup(geometry, runwayIdent) {
  const runway = validRunway(runwayIdent);
  if (!runway) return '';
  const record = (geometry || []).find(item => Array.isArray(item?.ends)
    && item.ends.some(end => validRunway(end?.id) === runway));
  if (!record) return runway;
  const ends = record.ends.map(end => validRunway(end?.id)).filter(Boolean).sort();
  return ends.length === 2 ? ends.join('/') : runway;
}

function runwayProjection(track, runway) {
  const ends = runway?.ends;
  if (!Array.isArray(ends) || ends.length !== 2 || !ends.every(end => finite(end.lat) && finite(end.lon))) return null;
  const meanLat = (Number(ends[0].lat) + Number(ends[1].lat) + Number(track.lat)) / 3 * Math.PI / 180;
  const xScale = 60 * Math.cos(meanLat);
  const ax = 0, ay = 0;
  const bx = (Number(ends[1].lon) - Number(ends[0].lon)) * xScale;
  const by = (Number(ends[1].lat) - Number(ends[0].lat)) * 60;
  const px = (Number(track.lon) - Number(ends[0].lon)) * xScale;
  const py = (Number(track.lat) - Number(ends[0].lat)) * 60;
  const len2 = bx * bx + by * by;
  if (len2 < 1e-10) return null;
  const t = ((px - ax) * bx + (py - ay) * by) / len2;
  const tc = clamp(t, 0, 1);
  return { t, distanceNm: Math.hypot(px - bx * tc, py - by * tc) };
}

function predictConflict(own, other) {
  const callsign = text(other?.callsign || '', 24).toUpperCase();
  if (!callsign || ['UNKNOWN', 'N/A', 'NA', 'NONE', 'NULL', 'AIRCRAFT'].includes(callsign)
      || ![own?.speedKnots, own?.heading, other?.speedKnots, other?.heading]
        .every(value => value != null && Number.isFinite(Number(value)))
      || !finite(own.lat) || !finite(own.lon) || !finite(own.altitudeFt)
      || !finite(other.lat) || !finite(other.lon) || !finite(other.altitudeFt)) return null;
  if ((own.onGround === true && other.onGround !== false)
      || (other.onGround === true && own.onGround !== false)) return null;
  const verticalFt = Math.abs(Number(other.altitudeFt) - Number(own.altitudeFt));
  if (verticalFt > GAME_CONFLICT_VERTICAL_FT) return null;
  const lat = (Number(own.lat) + Number(other.lat)) * 0.5 * Math.PI / 180;
  const rx = (Number(other.lon) - Number(own.lon)) * 60 * Math.cos(lat);
  const ry = (Number(other.lat) - Number(own.lat)) * 60;
  const currentNm = Math.hypot(rx, ry);
  if (currentNm > 3) return null;

  let seconds = 0;
  let predictedNm = currentNm;
  if (finite(own.speedKnots) && finite(own.heading) && finite(other.speedKnots) && finite(other.heading)) {
    const ownHeading = Number(own.heading) * Math.PI / 180;
    const otherHeading = Number(other.heading) * Math.PI / 180;
    const vx = (Number(other.speedKnots) * Math.sin(otherHeading) - Number(own.speedKnots) * Math.sin(ownHeading)) / 3600;
    const vy = (Number(other.speedKnots) * Math.cos(otherHeading) - Number(own.speedKnots) * Math.cos(ownHeading)) / 3600;
    const vv = vx * vx + vy * vy;
    if (vv > 1e-8) seconds = clamp(-(rx * vx + ry * vy) / vv, 0, GAME_CONFLICT_LOOKAHEAD_SEC);
    predictedNm = Math.hypot(rx + vx * seconds, ry + vy * seconds);
  }
  if (predictedNm > GAME_CONFLICT_DISTANCE_NM || (currentNm > GAME_CONFLICT_DISTANCE_NM && seconds === 0)) return null;
  return {
    callsign: text(other.callsign || 'UNKNOWN', 24),
    distanceNm: Number(currentNm.toFixed(2)),
    projectedDistanceNm: Number(predictedNm.toFixed(2)),
    seconds: Math.round(seconds),
    relativeAltitudeFt: Math.round(Number(other.altitudeFt) - Number(own.altitudeFt))
  };
}

function cleanState(state) {
  if (!state || typeof state !== 'object') state = {};
  state.tracks = state.tracks && typeof state.tracks === 'object' ? state.tracks : {};
  state.requests = state.requests && typeof state.requests === 'object' ? state.requests : {};
  state.active = state.active && typeof state.active === 'object' ? state.active : {};
  state.heartbeatAt = state.heartbeatAt && typeof state.heartbeatAt === 'object' ? state.heartbeatAt : {};
  return state;
}

function sanitizeTrack(input, key, now, pilotId = '') {
  if (!input || !finite(input.lat) || !finite(input.lon) || Math.abs(Number(input.lat)) > 90 || Math.abs(Number(input.lon)) > 180) return null;
  return {
    key,
    pilotId,
    callsign: text(input.callsign || 'UNKNOWN', 24),
    lat: Number(input.lat),
    lon: Number(input.lon),
    altitudeFt: finite(input.altitudeFt) ? clamp(Number(input.altitudeFt), -2000, 80000) : null,
    speedKnots: finite(input.speedKnots) ? clamp(Number(input.speedKnots), 0, 1500) : null,
    heading: finite(input.heading) ? ((Number(input.heading) % 360) + 360) % 360 : null,
    onGround: typeof input.onGround === 'boolean' ? input.onGround : null,
    updatedAt: now
  };
}

export class GeoFSAirportTrafficCoordinator {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/v1/control') {
      return new Response('Not found.', { status: 404 });
    }
    let input;
    try { input = await request.json(); } catch { return Response.json({ ok: false, error: 'Malformed coordination request.' }, { status: 400 }); }

    const icao = text(input?.icao, 4).toUpperCase();
    const pilotId = text(input?.pilotId, 32);
    const callsign = text(input?.callsign || 'Aircraft', 24);
    const service = text(input?.service, 20).toUpperCase();
    const intent = text(input?.intent, 24).toLowerCase();
    const heartbeat = input?.heartbeat === true;
    const runway = validRunway(input?.runway);
    const allowedIntents = new Set(['', 'takeoff', 'landing', 'line_up', 'departure_sequence', 'arrival_sequence', 'cross', 'enter', 'vacate']);
    if (!/^[A-Z0-9]{4}$/.test(icao) || !/^[a-z0-9_-]{1,32}$/i.test(pilotId) || !allowedIntents.has(intent)) {
      return Response.json({ ok: false, error: 'Invalid coordination identity or intent.' }, { status: 400 });
    }
    const listedRunways = Array.isArray(input.airport?.runways)
      ? input.airport.runways.map(validRunway).filter(Boolean) : [];
    if (intent && (!runway || !listedRunways.includes(runway))) {
      return Response.json({ ok: false, error: 'A charted runway is required for sequencing.' }, { status: 400 });
    }

    const now = Date.now();
    const ownInput = input.aircraft || {};
    const ownTrack = sanitizeTrack(ownInput, 'pilot:' + pilotId, now, pilotId);
    const snapshot = input.trafficSnapshot || {};
    const snapshotFresh = snapshot.available === true
      && finite(snapshot.observedAt) && now - Number(snapshot.observedAt) >= -3000
      && now - Number(snapshot.observedAt) <= 15_000;
    const remoteTracks = [];
    if (snapshotFresh && Array.isArray(snapshot.players)) {
      for (const player of snapshot.players.slice(0, 24)) {
        const track = sanitizeTrack(player, 'traffic:' + text(player?.callsign || 'UNKNOWN', 24), now);
        if (track) remoteTracks.push(track);
      }
    }
    const geometry = Array.isArray(input.airport?.runwayGeometry)
      ? input.airport.runwayGeometry.slice(0, 40) : [];
    const runwayGroup = getRunwayGroup(geometry, runway);

    const result = await this.ctx.storage.transaction(async txn => {
      const state = cleanState(await txn.get('airport-traffic-state'));
      if (heartbeat) {
        const lastHeartbeatAt = Number(state.heartbeatAt[pilotId] || 0);
        if (now - lastHeartbeatAt < 8000) {
          return { ok: true, available: true, icao, throttled: true, trafficAvailable: false, conflicts: [], sequences: [], ownQueues: [] };
        }
        state.heartbeatAt[pilotId] = now;
        for (const [id, at] of Object.entries(state.heartbeatAt)) {
          if (now - Number(at) > 3_600_000) delete state.heartbeatAt[id];
        }
      }
      const previousOwn = state.tracks['pilot:' + pilotId];
      if (ownTrack) {
        ownTrack.updatedAt = Math.max(now, Number(previousOwn?.updatedAt || 0) + 1);
        state.tracks[ownTrack.key] = ownTrack;
      }
      if (heartbeat) {
        if (ownTrack) {
          for (const active of Object.values(state.active)) {
            if (active.pilotId !== pilotId) continue;
            if (active.kind === 'departure' && ownTrack.onGround === true) {
              active.expiresAt = now + OPERATION_LOCK_TTL_MS;
            } else if (active.kind === 'arrival' && ownTrack.onGround === false) {
              active.expiresAt = now + OPERATION_LOCK_TTL_MS;
            } else if (active.kind === 'arrival' && ownTrack.onGround === true) {
              const activeRunwayIdent = validRunway(active.runway);
              const activeRunwayRecord = geometry.find(item => Array.isArray(item?.ends)
                && item.ends.some(end => validRunway(end?.id) === activeRunwayIdent));
              const projection = activeRunwayRecord ? runwayProjection(ownTrack, activeRunwayRecord) : null;
              const halfWidthNm = activeRunwayRecord && finite(activeRunwayRecord.widthM)
                ? Number(activeRunwayRecord.widthM) / 3704 : 0.025;
              const remainsOnRunway = !!projection && projection.t >= -0.015 && projection.t <= 1.015
                && projection.distanceNm <= Math.max(0.035, halfWidthNm + 0.015);
              if (remainsOnRunway) active.expiresAt = now + OPERATION_LOCK_TTL_MS;
            }
          }
        }
        for (const [key, queued] of Object.entries(state.requests)) {
          if (queued.pilotId !== pilotId) continue;
          const activeForPilot = state.active[queued.runwayGroup || queued.runway]?.pilotId === pilotId;
          const completedDeparture = queued.kind === 'departure' && ownTrack?.onGround === false && !activeForPilot;
          const completedArrival = queued.kind === 'arrival' && ownTrack?.onGround === true && !activeForPilot;
          if (completedDeparture || completedArrival) delete state.requests[key];
          else queued.lastSeenAt = now;
        }
      }
      for (const track of remoteTracks) state.tracks[track.key] = track;

      for (const [key, track] of Object.entries(state.tracks)) {
        if (!track || now - Number(track.updatedAt || 0) > TRACK_TTL_MS) delete state.tracks[key];
      }

      // Release a simulated runway slot after the aircraft changes game phase,
      // or after a short lease timeout when no fresh telemetry arrives.
      for (const [activeRunway, active] of Object.entries(state.active)) {
        let track = state.tracks['pilot:' + active.pilotId];
        if (!track || Number(track.updatedAt) <= Number(active.grantedAt)) {
          track = Object.values(state.tracks).find(item =>
            item.callsign === active.callsign && Number(item.updatedAt) > Number(active.grantedAt));
        }
        const activeRunwayIdent = validRunway(active.runway);
        const runwayRecord = geometry.find(item => Array.isArray(item?.ends)
          && item.ends.some(end => validRunway(end?.id) === activeRunwayIdent));
        const projection = track && runwayRecord ? runwayProjection(track, runwayRecord) : null;
        const halfWidthNm = runwayRecord && finite(runwayRecord.widthM) ? Number(runwayRecord.widthM) / 3704 : 0.025;
        const onActiveRunway = !!projection && projection.t >= -0.015 && projection.t <= 1.015
          && projection.distanceNm <= Math.max(0.035, halfWidthNm + 0.015);
        const changedPhase = track && Number(track.updatedAt) > Number(active.grantedAt)
          && ((active.kind === 'departure' && track.onGround === false)
            || (active.kind === 'arrival' && runwayRecord && track.onGround === true && !onActiveRunway));
        if (changedPhase || now > Number(active.expiresAt)) {
          delete state.active[activeRunway];
          if (changedPhase) delete state.requests[active.requestKey];
        }
      }

      for (const [key, item] of Object.entries(state.requests)) {
        if (!item || now - Number(item.lastSeenAt || 0) > QUEUE_TTL_MS) delete state.requests[key];
      }

      let requestKey = '';
      let queueKind = '';
      let queuePosition = null;
      let queueLength = 0;
      let operationAllowed = null;
      let blockReason = '';

      if (['takeoff', 'line_up', 'departure_sequence', 'landing', 'arrival_sequence'].includes(intent)) {
        if (!ownTrack) {
          blockReason = 'aircraft_position_unavailable';
        } else if (['takeoff', 'line_up', 'departure_sequence'].includes(intent) && !ownTrack.onGround) {
          blockReason = 'departure_requires_ground_state';
        } else if (['landing', 'arrival_sequence'].includes(intent) && ownTrack.onGround) {
          blockReason = 'arrival_requires_airborne_state';
        } else {
          queueKind = ['landing', 'arrival_sequence'].includes(intent) ? 'arrival' : 'departure';
          requestKey = pilotId + ':' + runwayGroup;
          // A pilot can wait for only one runway sequence at a time.
          for (const [key, item] of Object.entries(state.requests)) {
            if (item.pilotId === pilotId && key !== requestKey) delete state.requests[key];
          }
          const existing = state.requests[requestKey];
          const runwayQueueSize = Object.values(state.requests).filter(item => item.runwayGroup === runwayGroup).length;
          if (!existing && runwayQueueSize >= MAX_QUEUE_PER_RUNWAY) {
            blockReason = 'sequence_full';
          } else {
            state.requests[requestKey] = {
              pilotId, callsign, runway, runwayGroup, kind: queueKind,
              requestedAt: existing?.requestedAt || now,
              lastSeenAt: now
            };
          }
          const queue = Object.entries(state.requests)
            .filter(([, item]) => item.runwayGroup === runwayGroup)
            .sort((a, b) => Number(a[1].requestedAt) - Number(b[1].requestedAt));
          queueLength = queue.length;
          queuePosition = queue.findIndex(([key]) => key === requestKey) + 1;
          if (queuePosition < 1) queuePosition = null;
        }
      }

      let runwayOccupiedBy = '';
      if (runway && ['takeoff', 'line_up', 'landing'].includes(intent)) {
        const runwayRecord = geometry.find(item => Array.isArray(item?.ends)
          && item.ends.some(end => validRunway(end?.id) === runway));
        if (runwayRecord) {
          for (const track of Object.values(state.tracks)) {
            if (!track || track.pilotId === pilotId || track.onGround !== true
                || now - Number(track.updatedAt || 0) > 15_000) continue;
            const projection = runwayProjection(track, runwayRecord);
            const halfWidthNm = finite(runwayRecord.widthM) ? Number(runwayRecord.widthM) / 3704 : 0.025;
            if (projection && projection.t >= -0.015 && projection.t <= 1.015
                && projection.distanceNm <= Math.max(0.035, halfWidthNm + 0.015)) {
              runwayOccupiedBy = track.callsign;
              break;
            }
          }
        }
      }

      const conflicts = [];
      if (ownTrack) {
        for (const track of Object.values(state.tracks)) {
          if (!track || track.pilotId === pilotId || track.key === ownTrack.key
              || now - Number(track.updatedAt || 0) > 15_000) continue;
          const conflict = predictConflict(ownTrack, track);
          if (conflict) conflicts.push(conflict);
        }
      }
      conflicts.sort((a, b) => a.projectedDistanceNm - b.projectedDistanceNm);
      if (conflicts.length && ['takeoff', 'line_up', 'landing'].includes(intent)) {
        blockReason = 'traffic_conflict';
      }

      const active = runwayGroup ? state.active[runwayGroup] : null;
      if (['takeoff', 'line_up', 'landing'].includes(intent) && service === 'TOWER') {
        if (!['takeoff', 'line_up', 'landing'].includes(intent)) {
          operationAllowed = false;
        } else if (blockReason) {
          operationAllowed = false;
        } else if (runwayOccupiedBy) {
          operationAllowed = false;
          blockReason = 'runway_occupied';
        } else if (queuePosition && queuePosition > 1) {
          operationAllowed = false;
          blockReason = 'sequence_queue';
        } else if (active && active.pilotId !== pilotId) {
          operationAllowed = false;
          blockReason = 'runway_operation_in_progress';
        } else {
          operationAllowed = true;
          if (!active) {
            state.active[runwayGroup] = {
              pilotId, callsign, runway, runwayGroup, kind: queueKind || (intent === 'landing' ? 'arrival' : 'departure'),
              requestKey, grantedAt: now, expiresAt: now + OPERATION_LOCK_TTL_MS
            };
          } else {
            active.expiresAt = now + OPERATION_LOCK_TTL_MS;
            state.active[runwayGroup] = active;
          }
        }
      }

      const queueEntries = runwayGroup ? Object.values(state.requests)
        .filter(item => item.runwayGroup === runwayGroup)
        .sort((a, b) => Number(a.requestedAt) - Number(b.requestedAt))
        .slice(0, MAX_QUEUE_PER_RUNWAY) : [];
      queueLength = queueEntries.length;
      const ownQueueIndex = queueEntries.findIndex(item => item.pilotId === pilotId);
      queuePosition = ownQueueIndex >= 0 ? ownQueueIndex + 1 : null;
      const queue = queueEntries.map((item, index) => ({
        position: index + 1, callsign: item.callsign, kind: item.kind, runway: item.runway, requestedAt: item.requestedAt
      }));
      const groupedSequences = new Map();
      for (const item of Object.values(state.requests)) {
        const groupKey = item.runwayGroup || item.runway;
        if (!groupedSequences.has(groupKey)) groupedSequences.set(groupKey, []);
        groupedSequences.get(groupKey).push(item);
      }
      const sequences = [...groupedSequences.entries()].map(([groupKey, items]) => {
        items.sort((a, b) => Number(a.requestedAt) - Number(b.requestedAt));
        return {
          runway: items[0].runway,
          runwayGroup: groupKey,
          directions: [...new Set(items.map(item => item.runway))],
          departure: items.filter(item => item.kind === 'departure').length,
          arrival: items.filter(item => item.kind === 'arrival').length,
          next: items.slice(0, 3).map(item => ({ callsign: item.callsign, kind: item.kind, runway: item.runway }))
        };
      }).slice(0, 8);
      const ownQueues = [];
      for (const [groupKey, items] of groupedSequences.entries()) {
        items.sort((a, b) => Number(a.requestedAt) - Number(b.requestedAt));
        const position = items.findIndex(item => item.pilotId === pilotId);
        if (position >= 0) ownQueues.push({
          runway: items[position].runway, runwayGroup: groupKey, kind: items[position].kind,
          position: position + 1, total: items.length
        });
      }

      const allKeys = Object.keys(state.tracks);
      if (allKeys.length > MAX_TRACKS) {
        allKeys.sort((a, b) => Number(state.tracks[a]?.updatedAt || 0) - Number(state.tracks[b]?.updatedAt || 0));
        for (const key of allKeys.slice(0, allKeys.length - MAX_TRACKS)) delete state.tracks[key];
      }
      await txn.put('airport-traffic-state', state);
      return {
        ok: true, available: true, icao, trafficAvailable: snapshotFresh,
        queueKind, queuePosition, queueLength, queue, sequences, ownQueues,
        operationAllowed, blockReason, runwayOccupiedBy,
        activeOperation: (runwayGroup ? state.active[runwayGroup] : active) ? {
          callsign: (runwayGroup ? state.active[runwayGroup] : active).callsign,
          kind: (runwayGroup ? state.active[runwayGroup] : active).kind
        } : null,
        conflicts: conflicts.slice(0, 3),
        previousOnGround: previousOwn?.onGround ?? null
      };
    });
    return Response.json(result);
  }
}
