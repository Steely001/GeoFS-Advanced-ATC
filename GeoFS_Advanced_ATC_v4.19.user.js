// ==UserScript==
// @name         GeoFS ATC Desk — GeoFS Beta 4.0
// @namespace    https://beta.geo-fs.com/
// @version      4.19.0
// @description  GeoFS Beta 4.0 ATC Desk with one COM frequency per airport service, channel switching and frequency-coded pilot chat.
// @match        https://beta.geo-fs.com/pages/map.php*
// @match        https://beta.geo-fs.com/geofs.php*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.top !== window.self) return;
  if (window.__GEOFS_ATC_DESK_V23__ || window.__GEOFS_ATC_DESK_V24__ || window.__GEOFS_ATC_DESK_V25__ || window.__GEOFS_ATC_DESK_V26__ || window.__GEOFS_ATC_DESK_V27__ || window.__GEOFS_ATC_DESK_V28__ || window.__GEOFS_ATC_DESK_V29__ || window.__GEOFS_ATC_DESK_V30__ || window.__GEOFS_ATC_DESK_V31__ || window.__GEOFS_ATC_DESK_V32__ || window.__GEOFS_ATC_DESK_V33__ || window.__GEOFS_ATC_DESK_V34__ || window.__GEOFS_ATC_DESK_V35__ || window.__GEOFS_ATC_DESK_V36__ || window.__GEOFS_ATC_DESK_V37__ || window.__GEOFS_ATC_DESK_V38__ || window.__GEOFS_ATC_DESK_V39__ || window.__GEOFS_ATC_DESK_V40__ || window.__GEOFS_ATC_DESK_V41__ || window.__GEOFS_ATC_DESK_V42__ || window.__GEOFS_ATC_DESK_V43__ || window.__GEOFS_ATC_DESK_V44__ || window.__GEOFS_ATC_DESK_V45__ || window.__GEOFS_ATC_DESK_V46__ || window.__GEOFS_ATC_DESK_V47__ || window.__GEOFS_ATC_DESK_V48__ || window.__GEOFS_ATC_DESK_V49__ || window.__GEOFS_ATC_DESK_V410__ || window.__GEOFS_ATC_DESK_V411__ || window.__GEOFS_ATC_DESK_V412__ || window.__GEOFS_ATC_DESK_V413__ || window.__GEOFS_ATC_DESK_V414__ || window.__GEOFS_ATC_DESK_V415__ || window.__GEOFS_ATC_DESK_V416__ || window.__GEOFS_ATC_DESK_V417__ || window.__GEOFS_ATC_DESK_V418__) {
    console.error('[GeoFS ATC Desk 4.19] An older or duplicate version (2.3–4.18) is still active. Disable older copies in Tampermonkey and fully reload the Live Map.');
    return;
  }
  window.__GEOFS_ATC_DESK_V419__ = true;
  // Tombstones: prevent older builds from running alongside 4.19.
  for (const oldVersion of ['V23','V24','V25','V26','V27','V28','V29','V30','V31','V32','V33','V34','V35','V36','V37','V38','V39','V40','V41','V42','V43','V44','V45','V46','V47','V48','V49','V410','V411','V412','V413','V414','V415','V416','V417','V418']) {
    window[`__GEOFS_ATC_DESK_${oldVersion}__`] = true;
  }

  const VERSION = '4.19.0';
  const PAGE_MODE = /\/pages\/map\.php$/i.test(location.pathname) ? 'map' : (/\/geofs\.php$/i.test(location.pathname) ? 'sim' : 'unknown');
  const VCOM_PREFIX = 'GAF48'; // legacy transport parser for messages from 4.8–4.13 clients
  const VCOM_HEADER_LENGTH = 14; // visible suffix including separator: ' [COM 118.700]'
  const PROTOCOL = '4';
  const POLL_MS = 2000; // serial ATC chat polling; back off on HTTP 429
  const PLAYER_MAP_REFRESH_MS = 1050; // use native GeoFS markers; keep native ATC View disabled
  const DATA_BLOCKS_DRAW_INTERVAL_MS = 250; // local redraw; no additional network requests
  const DATA_BLOCKS_HISTORY_MS = 12000;
  const DATA_BLOCKS_SAMPLE_INTERVAL_MS = 250; // sample once per fresh native /map response
  const DATA_BLOCKS_TREND_WINDOW_MS = 5000;
  const DATA_BLOCKS_TREND_THRESHOLD_FT = 50;
  const HUMAN_ATC_SUBTITLE_HOLD_MS = 3000; // keep subtitles visible for 3s after speech ends
  // Narrower Data Blocks; typography restored to the larger 4.3 sizing.
  const DATA_TAG_WIDTH = 94;
  const DATA_TAG_HEIGHT = 50;
  const MAX_MAP_ZOOM = 21;
  const FEET_PER_METER = 3.280839895;
  const MAX_MESSAGES = 250;
  const MAX_TEXT = 240; // lunghezza massima del testo composto nella casella ATC/ATIS
  const MAX_CHAT_SEGMENT = 70; // maximum length for each individual GeoFS chat message
  const VCOM_SEGMENT_TEXT = MAX_CHAT_SEGMENT - VCOM_HEADER_LENGTH;
  const MAX_QUEUE_MESSAGES = 20; // queued segments, not composed text strings
  const METAR_API_BASE = 'https://datamask.org/api/v1/metar';
  const METAR_REFRESH_MS = 60000; // automatic refresh every minute; the API caches upstream data for 30 s
  // Daily public airport COM-frequency dataset (OurAirports; not an official GeoFS feed).
  const AIRPORT_FREQUENCIES_URLS = [
    'https://davidmegginson.github.io/ourairports-data/airport-frequencies.csv',
    'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airport-frequencies.csv'
  ];
  // Airport geometry source: GeoFsRampRadar community charts (MIT), 1000+ airport diagrams;
  // data is fetched only when the user requests a specific ICAO.
  const AIRPORT_CHARTS_BASE_URLS = [
    'https://cdn.jsdelivr.net/gh/machpoint82/GeoFsRampRadar@main/charts',
    'https://raw.githubusercontent.com/machpoint82/GeoFsRampRadar/main/charts'
  ];

  const state = {
    geofs: null,
    mp: null,
    ready: false,
    running: false,
    busy: false,
    stopped: false,
    queue: [],
    messageKeys: new Set(),
    messageCount: 0,
    lastResponseAt: 0,
    lastError: '',
    sentCount: 0,
    receivedCount: 0,
    lastUserCount: null,
    latestPlayerPackets: [],
    latestPlayersReceivedAt: 0,
    latestPlayersRevision: 0,
    latestNativeMapPackets: [],
    latestNativeMapReceivedAt: 0,
    latestNativeMapRevision: 0,
    nativeMapTapInstalled: false,
    lastRequestDuration: null,
    pollTimer: null,
    lastSentAt: 0,
    nextDelay: POLL_MS,
    leafletMap: null,
    radarThemeMap: null,
    radarTilePane: null,
    radarTilePaneOriginalFilter: '',
    radarContainerOriginalBackground: '',
    radarBaseTileLayers: new Map(),
    radarNonAviationLayers: new Map(),
    radarDarkTheme: true,
    radarHideBackground: false,
    radarHideNonAviation: false,
    radarThemeTimer: null,
    lastMapScanAt: 0,
    lastMapScanVisited: 0,
    lastMapCenter: null,
    playerMapRefreshMs: null,
    playerMapRefreshActive: false,
    nativeMapUpdaterStarted: false,
    nativeMapUpdaterPeriod: null,
    airportChartCache: new Map(),
    airportFrequencyDbPromise: null,
    airportFrequencyDb: null,
    airportFrequencyRequestToken: 0,
    airportFrequencyIcao: '',
    airportFrequencies: [],
    airportFrequencySource: '',
    airportFrequencyLoading: false,
    selectedAirportFrequencyId: '',
    airportOverlay: null,
    airportLoadToken: 0,
    airportLayersVisible: { pavements: true, runways: true, taxiways: true, gates: true, holdingPoints: true, extendedCenterlines: true },
    rblMap: null,
    rblMapContainer: null,
    rblMapClickHandler: null,
    rblInitTimer: null,
    rblPickTarget: null,
    rblPointA: null,
    rblPointB: null,
    rblLayer: null,
    rblMidLabelMarker: null,
    rblDeclinationCache: new Map(),
    rblRenderToken: 0,
    metarData: null,
    metarIcao: '',
    metarLoading: false,
    metarTimer: null,
    metarRequestToken: 0,
    metarController: null,
    atisLetter: 'A',
    dataBlocksCanvas: null,
    dataBlocksContext: null,
    dataBlocksTimer: null,
    dataBlocksMap: null,
    dataBlocksHistory: new Map(),
    dataBlocksEnabled: true,
    leaderMinutes: 1,
    leaderLinesEnabled: true,
    dataBlocksLastCount: 0,
    dataBlocksLastHidden: 0,
    dataBlocksLastSpeedCount: 0,
    dataBlocksLastTrendCount: 0,
    dataBlocksLastHeadingCount: 0,
    dataBlocksPositionSources: new Set(),
    virtualComQueue: [],
    virtualComTxTimer: null,
    virtualComSpeechQueue: [],
    virtualComSpeaking: false,
    virtualComSeen: new Set(),
    virtualComHookInstalled: false,
    virtualComReceiveEnabled: true,
    virtualComVoiceVolume: 0.9,
    virtualComAudioUnlocked: false,
    virtualComAudioUnlockInstalled: false,
    virtualComVoiceWatchdog: null,
    virtualComSubtitleHost: null,
    virtualComSubtitleCard: null,
    virtualComSubtitleToken: 0,
    virtualComHumanAtcEnabled: false,
    virtualComSavedAtc: null,
    virtualComMonitorTimer: null,
    virtualComLogCount: 0,
    virtualComLogDedup: new Map(),
    virtualComLastTune: '',
  };

  // DOM helper. Does not use or define GeoFS/jQuery's global '$' symbol.
  const qs = (selector) => document.querySelector(selector);
  const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();

  function decode(value) {
    const input = String(value ?? '');
    try { return decodeURIComponent(input.replace(/\+/g, '%20')); }
    catch { return input; }
  }

  function setStatus(message, kind = 'wait') {
    const node = qs('#gaf20-status');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function updateStats() {
    const rate = qs('#gaf20-rate');
    const users = qs('#gaf20-users');
    const count = qs('#gaf20-count');
    const ping = qs('#gaf20-ping');
    if (rate) {
      if (!state.lastResponseAt) rate.textContent = 'Waiting';
      else rate.textContent = `${((Date.now() - state.lastResponseAt) / 1000).toFixed(1)} s ago`;
    }
    if (users) users.textContent = state.lastUserCount == null ? '—' : String(state.lastUserCount);
    if (count) count.textContent = String(state.messageCount);
    if (ping) ping.textContent = state.lastRequestDuration == null ? '—' : `${state.lastRequestDuration} ms`;
  }

  // Player markers: use the native GeoFS renderer on the Live Map.
  // This avoids duplicate drawing (GeoFS markers + Canvas overlay) and preserves
  // normal marker behavior without intercepting map clicks.
  function setRadarStatus(message, kind = 'wait') {
    const node = qs('#gaf20-radar');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function unwrapNativeMapResponse(response) {
    let data = response;
    for (let depth = 0; depth < 3; depth++) {
      if (typeof data === 'string') {
        try { data = JSON.parse(data); } catch (_) { break; }
      }
      if (data?.responseJSON && typeof data.responseJSON === 'object') {
        data = data.responseJSON;
        continue;
      }
      if (data?.data && typeof data.data === 'object' && !Array.isArray(data.data)) {
        data = data.data;
        continue;
      }
      break;
    }
    return data;
  }

  function nativeMapRowsFromResponse(response) {
    const root = unwrapNativeMapResponse(response);
    if (Array.isArray(root)) return root.map(raw => {
      if (!raw || typeof raw !== 'object') return null;
      const id = raw.id ?? raw.uid ?? raw.userId ?? raw.playerId;
      return id == null ? null : { ...raw, id: String(id) };
    }).filter(Boolean);

    const candidates = [
      root?.users, root?.players, root?.aircraft, root?.planes,
      root?.data?.users, root?.data?.players
    ];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        return candidate.filter(raw => raw && typeof raw === 'object').map(raw => ({
          ...raw,
          id: String(raw.id ?? raw.uid ?? raw.userId ?? raw.playerId ?? '')
        })).filter(raw => raw.id);
      }
      if (candidate && typeof candidate === 'object') {
        return Object.entries(candidate).map(([id, raw]) => {
          if (!raw || typeof raw !== 'object') return null;
          return { ...raw, id: String(raw.id ?? raw.uid ?? raw.userId ?? id) };
        }).filter(Boolean);
      }
    }
    return null;
  }

  function captureNativeMapResponse(response) {
    const rows = nativeMapRowsFromResponse(response);
    if (rows === null) return false;
    state.latestNativeMapPackets = rows;
    state.latestNativeMapReceivedAt = Date.now();
    state.latestNativeMapRevision++;
    return true;
  }

  function installNativeMapResponseTap(g) {
    const ajax = g?.ajax;
    if (!ajax || typeof ajax.post !== 'function') return false;
    if (ajax.post.__gaf20NativeMapTap) {
      state.nativeMapTapInstalled = true;
      return true;
    }

    const originalPost = ajax.post;
    const wrappedPost = function (...args) {
      const requestUrl = String(args[0] ?? '');
      const isMapRequest = /\/map(?:[?#]|$)/i.test(requestUrl);
      if (isMapRequest && typeof args[2] === 'function') {
        const originalCallback = args[2];
        args[2] = function (...callbackArgs) {
          let result;
          try {
            result = originalCallback.apply(this, callbackArgs);
          } finally {
            const captured = captureNativeMapResponse(callbackArgs[0]);
            if (captured) {
              // Render immediately after GeoFS has applied this /map response
              // to its native player markers. The tag and icon use the same sample.
              window.requestAnimationFrame(() => {
                if (!state.stopped) renderDataBlocks();
              });
            }
          }
          return result;
        };
      }
      return originalPost.apply(this, args);
    };
    Object.defineProperty(wrappedPost, '__gaf20NativeMapTap', { value: true });
    Object.defineProperty(wrappedPost, '__gaf20OriginalPost', { value: originalPost });
    ajax.post = wrappedPost;
    state.nativeMapTapInstalled = true;
    return true;
  }

  function startNativeMapUpdater(g, mp) {
    if (!g || !mp?.myId) return false;
    if (typeof mp.startMapUpdate !== 'function') {
      setRadarStatus('Native player-marker API unavailable', 'error');
      return false;
    }

    // startMapUpdate clears any previous interval before
    // creating a new one, so no duplicate /map polling loop is created.
    if (state.nativeMapUpdaterStarted
      && mp.mapInterval !== null
      && mp.mapInterval !== undefined
      && Number(mp.mapUpdatePeriod) === PLAYER_MAP_REFRESH_MS) {
      return true;
    }

    try {
      installNativeMapResponseTap(g);
      mp.mapUpdatePeriod = PLAYER_MAP_REFRESH_MS;
      mp.startMapUpdate();
      state.nativeMapUpdaterStarted = true;
      state.nativeMapUpdaterPeriod = PLAYER_MAP_REFRESH_MS;
      state.playerMapRefreshMs = PLAYER_MAP_REFRESH_MS;
      state.playerMapRefreshActive = true;
      setRadarStatus(`Native GeoFS markers · ${PLAYER_MAP_REFRESH_MS} ms`, 'ok');
      console.info(`[GeoFS ATC Desk ${VERSION}] Native GeoFS markers active at ${PLAYER_MAP_REFRESH_MS} ms; custom Canvas marker overlay disabled.`);
      return true;
    } catch (error) {
      state.nativeMapUpdaterStarted = false;
      state.playerMapRefreshActive = false;
      setRadarStatus(`Native marker startup failed: ${clean(error?.message || error)}`, 'error');
      console.error(`[GeoFS ATC Desk ${VERSION}] Native marker startup failed:`, error);
      return false;
    }
  }

  // Dynamic player Data Blocks.
  // The native GeoFS aircraft icons remain untouched. This Canvas contains only
  // labels and leader lines, has pointer-events:none, and performs no network IO.
  function normalizeHeading(value) {
    if (value == null || value === '') return null;
    const heading = Number(value);
    if (!Number.isFinite(heading)) return null;
    return ((heading % 360) + 360) % 360;
  }

  function haversineNm(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const p1 = lat1 * rad;
    const p2 = lat2 * rad;
    const dp = (lat2 - lat1) * rad;
    const dl = (lon2 - lon1) * rad;
    const a = Math.sin(dp / 2) ** 2
      + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function initialBearingDegrees(lat1, lon1, lat2, lon2) {
    const rad = Math.PI / 180;
    const p1 = lat1 * rad;
    const p2 = lat2 * rad;
    const dLon = (lon2 - lon1) * rad;
    const y = Math.sin(dLon) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2)
      - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
    if (!Number.isFinite(x) || !Number.isFinite(y) || (Math.abs(x) + Math.abs(y) < 1e-12)) return null;
    return normalizeHeading(Math.atan2(y, x) / rad);
  }

  function smoothHeading(previous, next, weight = 0.4) {
    if (previous == null || !Number.isFinite(previous)) return normalizeHeading(next);
    const delta = ((next - previous + 540) % 360) - 180;
    return normalizeHeading(previous + delta * weight);
  }

  function destinationPoint(lat, lon, bearingDeg, distanceNm) {
    const rad = Math.PI / 180;
    const angular = distanceNm / 3440.065;
    const bearing = bearingDeg * rad;
    const lat1 = lat * rad;
    const lon1 = lon * rad;
    const sinLat2 = Math.sin(lat1) * Math.cos(angular)
      + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing);
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
    const lon2 = lon1 + Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2)
    );
    const outLon = ((lon2 / rad + 540) % 360) - 180;
    return { lat: lat2 / rad, lon: outLon };
  }

  function toNumberArray(value) {
    if (Array.isArray(value)) return value;
    if (ArrayBuffer.isView(value)) return Array.from(value);
    return null;
  }

  function parseLlaCandidate(value) {
    const values = toNumberArray(value);
    if (!values || values.length < 3) return null;
    const lat = Number(values[0]);
    const lon = Number(values[1]);
    const altitudeM = Number(values[2]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(altitudeM)
      || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon, altitudeM, values };
  }

  function parseMapPacketPosition(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const candidates = [
      ['co', raw.co], ['lla', raw.lla], ['coordinates', raw.coordinates],
      ['position', raw.position], ['pos', raw.pos], ['location', raw.location]
    ];
    for (const [source, candidate] of candidates) {
      const parsed = parseLlaCandidate(candidate);
      if (parsed) return { ...parsed, source: `native-/map.${source}` };
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        const lat = Number(candidate.lat ?? candidate.latitude);
        const lon = Number(candidate.lon ?? candidate.lng ?? candidate.longitude);
        const altitudeValue = candidate.altitudeM ?? candidate.altM ?? candidate.altitude ?? candidate.alt;
        const altitudeM = altitudeValue == null ? null : Number(altitudeValue);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
          return { lat, lon, altitudeM: Number.isFinite(altitudeM) ? altitudeM : null, values: null, source: `native-/map.${source}` };
        }
      }
    }
    const lat = Number(raw.lat ?? raw.latitude);
    const lon = Number(raw.lon ?? raw.lng ?? raw.longitude);
    const altitudeValue = raw.altitudeM ?? raw.altM ?? raw.altitude ?? raw.alt;
    const altitudeM = altitudeValue == null ? null : Number(altitudeValue);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat, lon, altitudeM: Number.isFinite(altitudeM) ? altitudeM : null, values: null, source: 'native-/map.lat-lon' };
    }
    return null;
  }

  function getLiveUserLla(user, raw, preferLiveObject = false) {
    if (preferLiveObject) {
      try {
        const coordinates = typeof user?.getCoordinates === 'function' ? user.getCoordinates() : null;
        const parsed = parseLlaCandidate(coordinates);
        if (parsed) return { ...parsed, source: 'user.getCoordinates()' };
      } catch (_) { /* continue with the other live coordinates */ }
      const interpolated = parseLlaCandidate(user?.currentInterpolatedCoord);
      if (interpolated) return { ...interpolated, source: 'user.currentInterpolatedCoord' };
      const reference = parseLlaCandidate(user?.referencePoint?.lla);
      if (reference) return { ...reference, source: 'user.referencePoint.lla' };
    }

    const packet = parseLlaCandidate(raw?.co);
    if (packet) return { ...packet, source: 'lastResponse.users.co' };
    const packetPosition = parseMapPacketPosition(raw);
    if (packetPosition) return { ...packetPosition, source: 'packet.position' };

    try {
      const coordinates = typeof user?.getCoordinates === 'function' ? user.getCoordinates() : null;
      const parsed = parseLlaCandidate(coordinates);
      if (parsed) return { ...parsed, source: 'getCoordinates()' };
    } catch (_) { /* continue with the remaining known coordinate sources */ }

    const reference = parseLlaCandidate(user?.referencePoint?.lla);
    if (reference) return { ...reference, source: 'referencePoint.lla' };
    const interpolated = parseLlaCandidate(user?.currentInterpolatedCoord);
    if (interpolated) return { ...interpolated, source: 'currentInterpolatedCoord' };
    return null;
  }

  function getUserRawData(rawPlayer, userObject, receivedAt, revision, nativePositionRaw = null) {
    // Values such as speed/callsign are taken from the most recent /update
    // packet, while geographic position is taken from the very same /map
    // response that GeoFS uses to move its native player markers.
    const raw = (rawPlayer && typeof rawPlayer === 'object') ? rawPlayer : userObject?.lastUpdate;
    if (!raw && !nativePositionRaw) return null;

    const nativeLla = nativePositionRaw ? parseMapPacketPosition(nativePositionRaw) : null;
    const liveNativeLla = nativePositionRaw && !nativeLla
      ? getLiveUserLla(userObject, nativePositionRaw, true)
      : null;
    const rawPacketLla = parseLlaCandidate(raw?.co);
    const rawPositionObject = rawPacketLla
      ? { ...rawPacketLla, source: 'lastResponse.users.co' }
      : parseMapPacketPosition(raw);
    const rawLla = rawPositionObject;
    const lla = nativeLla || liveNativeLla || rawLla || getLiveUserLla(userObject, raw);
    if (!lla) return null;

    const rawCo = toNumberArray(raw?.co);
    const nativeCo = toNumberArray(nativePositionRaw?.co);
    const headingValue = (nativeCo?.length >= 4 ? nativeCo[3] : null)
      ?? (rawCo?.length >= 4 ? rawCo[3] : null);
    const heading = normalizeHeading(headingValue);
    const speedRaw = raw?.st?.as ?? nativePositionRaw?.st?.as;
    const speed = speedRaw == null || speedRaw === '' ? NaN : Number(speedRaw);
    const speedKnots = Number.isFinite(speed) && speed >= 0 && speed < 2000 ? speed : null;

    const altitudeRaw = lla.altitudeM;
    const fallbackAltitude = rawLla?.altitudeM;
    const altitudeM = Number.isFinite(altitudeRaw) ? altitudeRaw
      : (Number.isFinite(fallbackAltitude) ? fallbackAltitude : 0);
    const aircraftName = userObject?.aircraftName
      || userObject?.aircraft?.name
      || (raw?.ac != null ? `AC${raw.ac}` : (nativePositionRaw?.ac != null ? `AC${nativePositionRaw.ac}` : 'AIRCRAFT'));
    return {
      lat: lla.lat,
      lon: lla.lon,
      altitudeM,
      altitudeFt: altitudeM * FEET_PER_METER,
      heading,
      trackHeading: null,
      vectorHeading: heading,
      speedKnots,
      callsign: clean(raw?.cs || nativePositionRaw?.cs || userObject?.callsign || 'UNKNOWN'),
      aircraftType: clean(aircraftName),
      positionSource: (nativeLla || liveNativeLla) ? lla.source : (lla.source || 'lastResponse.users.co'),
      packetTimestamp: Number.isFinite(Number(raw?.ti)) ? Number(raw.ti)
        : (Number.isFinite(Number(nativePositionRaw?.ti)) ? Number(nativePositionRaw.ti) : null),
      receivedAt: Number(receivedAt) || Date.now(),
      sampleRevision: Number(revision) || 0,
    };
  }

  function chooseHistorySample(samples, now, minAge, maxAge, targetAge) {
    let best = null;
    let bestDistance = Infinity;
    for (const sample of samples) {
      const age = now - sample.t;
      if (age < minAge || age > maxAge) continue;
      const difference = Math.abs(age - targetAge);
      if (difference < bestDistance) {
        bestDistance = difference;
        best = sample;
      }
    }
    return best;
  }

  function updateDataBlockHistory(id, data, now = Date.now()) {
    let record = state.dataBlocksHistory.get(id);
    if (!record) {
      record = {
        samples: [], lastSampleAt: 0, lastSampleRevision: -1,
        lastSeen: now, positionSource: data.positionSource,
        trackHeading: null, trackUpdatedAt: 0
      };
      state.dataBlocksHistory.set(id, record);
    }
    record.lastSeen = now;

    if (record.positionSource !== data.positionSource) {
      record.samples.length = 0;
      record.lastSampleAt = 0;
      record.lastSampleRevision = -1;
      record.positionSource = data.positionSource;
    }

    // Keep one sample per new multiplayer response; do not repeat the same
    // packet every 250 ms while the renderer redraws the labels.
    if (record.lastSampleRevision !== data.sampleRevision
      && (!record.lastSampleAt || now - record.lastSampleAt >= DATA_BLOCKS_SAMPLE_INTERVAL_MS)) {
      const previous = record.samples[record.samples.length - 1];
      if (previous) {
        const elapsed = Math.max(0.001, (now - previous.t) / 1000);
        const jumpNm = haversineNm(previous.lat, previous.lon, data.lat, data.lon);
        const altitudeJumpFt = Math.abs(data.altitudeFt - previous.altitudeFt);
        if (elapsed < 2 && (jumpNm > 30 || altitudeJumpFt > 25000)) {
          record.samples.length = 0;
        }
      }
      record.samples.push({ t: now, lat: data.lat, lon: data.lon, altitudeFt: data.altitudeFt });
      record.lastSampleAt = now;
      record.lastSampleRevision = data.sampleRevision;
    }

    const samples = record.samples;
    while (samples.length > 2 && now - samples[0].t > DATA_BLOCKS_HISTORY_MS) samples.shift();

    const trendReference = chooseHistorySample(samples, now, 4000, 7000, DATA_BLOCKS_TREND_WINDOW_MS);
    let trend = '·';
    let altitudeDeltaFt = null;
    if (trendReference) {
      altitudeDeltaFt = data.altitudeFt - trendReference.altitudeFt;
      if (altitudeDeltaFt > DATA_BLOCKS_TREND_THRESHOLD_FT) trend = '↑';
      else if (altitudeDeltaFt < -DATA_BLOCKS_TREND_THRESHOLD_FT) trend = '↓';
      else trend = '=';
    }

    // HDG (co[3]) describes where the nose points. The leader vector should
    // represent the ground path (TRK), so derive it from two fresh geographic
    // positions spanning roughly five seconds. This avoids applying an attitude
    // angle as if it were the actual path over ground.
    const latestSample = samples[samples.length - 1];
    const trackReference = chooseHistorySample(samples, now, 3000, 7000, 5000);
    if (latestSample && trackReference && latestSample.t > trackReference.t) {
      const elapsed = (latestSample.t - trackReference.t) / 1000;
      const distanceNm = haversineNm(
        trackReference.lat, trackReference.lon,
        latestSample.lat, latestSample.lon
      );
      const derivedGroundSpeed = distanceNm * 3600 / Math.max(0.001, elapsed);
      if (elapsed >= 2.5 && distanceNm >= 0.001 && derivedGroundSpeed <= 1200) {
        const course = initialBearingDegrees(
          trackReference.lat, trackReference.lon,
          latestSample.lat, latestSample.lon
        );
        if (course != null) {
          record.trackHeading = smoothHeading(record.trackHeading, course, 0.45);
          record.trackUpdatedAt = now;
        }
      }
    }
    const trackHeading = record.trackUpdatedAt && now - record.trackUpdatedAt <= 8000
      ? record.trackHeading : null;

    return {
      trend,
      altitudeDeltaFt,
      hasTrendReference: !!trendReference,
      trackHeading
    };
  }

  function ensureDataBlocksCanvas(forceScan = false) {
    // Use the already-discovered Leaflet instance. If it is not available,
    // allow the global-object scan only on its 4-second throttle.
    const map = isGeoFSLeafletMap(state.dataBlocksMap)
      ? state.dataBlocksMap
      : (isGeoFSLeafletMap(state.leafletMap) ? state.leafletMap : findGeoFSLeafletMap(forceScan));
    if (!map || typeof map.latLngToContainerPoint !== 'function' || typeof map.getContainer !== 'function') {
      return false;
    }
    const container = map.getContainer();
    if (!container) return false;

    if (state.dataBlocksCanvas && state.dataBlocksCanvas.parentElement === container) {
      state.dataBlocksMap = map;
      return true;
    }

    if (state.dataBlocksCanvas?.parentElement) state.dataBlocksCanvas.remove();
    const canvas = document.createElement('canvas');
    canvas.id = 'gaf20-data-blocks-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = [
      'position:absolute', 'left:0', 'top:0', 'width:100%', 'height:100%',
      'z-index:650', 'pointer-events:none', 'overflow:hidden'
    ].join(';');
    container.appendChild(canvas);
    state.dataBlocksCanvas = canvas;
    state.dataBlocksContext = canvas.getContext('2d', { alpha: true });
    state.dataBlocksMap = map;
    if (typeof map.on === 'function') {
      map.on('move zoom resize', renderDataBlocks);
    }
    return !!state.dataBlocksContext;
  }

  function resizeDataBlocksCanvas() {
    const canvas = state.dataBlocksCanvas;
    const map = state.dataBlocksMap;
    if (!canvas || !map) return false;
    const size = map.getSize?.();
    if (!size || !Number.isFinite(size.x) || !Number.isFinite(size.y)) return false;
    const width = Math.max(1, Math.round(size.x));
    const height = Math.max(1, Math.round(size.y));
    const dpr = Math.max(1, Math.min(2, Number(window.devicePixelRatio) || 1));
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const ctx = state.dataBlocksContext;
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  function formatAltitudeHundreds(altitudeFt) {
    const hundreds = Math.round(altitudeFt / 100);
    return String(hundreds).padStart(3, '0');
  }

  function truncateTagText(value, maxLength) {
    const text = clean(value);
    if (text.length <= maxLength) return text;
    return `${text.slice(0, Math.max(1, maxLength - 1))}…`;
  }

  function rectanglesOverlap(a, b, gap = 5) {
    return !(a.right + gap <= b.left || a.left >= b.right + gap
      || a.bottom + gap <= b.top || a.top >= b.bottom + gap);
  }

  // Spatial hash for label collision detection. This avoids the quadratic
  // full-list comparison when hundreds of multiplayer users are visible.
  function collisionCellKeys(rect, cellSize = 64) {
    const left = Math.floor(rect.left / cellSize);
    const right = Math.floor(rect.right / cellSize);
    const top = Math.floor(rect.top / cellSize);
    const bottom = Math.floor(rect.bottom / cellSize);
    const keys = [];
    for (let x = left; x <= right; x++) {
      for (let y = top; y <= bottom; y++) keys.push(`${x}:${y}`);
    }
    return keys;
  }

  function collidesWithGrid(rect, grid, gap = 4, cellSize = 64) {
    const expanded = {
      left: rect.left - gap, top: rect.top - gap,
      right: rect.right + gap, bottom: rect.bottom + gap
    };
    const candidates = new Set();
    for (const key of collisionCellKeys(expanded, cellSize)) {
      const bucket = grid.get(key);
      if (bucket) for (const other of bucket) candidates.add(other);
    }
    for (const other of candidates) {
      if (rectanglesOverlap(rect, other, gap)) return true;
    }
    return false;
  }

  function reserveInGrid(rect, grid, cellSize = 64) {
    for (const key of collisionCellKeys(rect, cellSize)) {
      let bucket = grid.get(key);
      if (!bucket) grid.set(key, bucket = []);
      bucket.push(rect);
    }
  }

  function drawLeaderLine(ctx, map, item, minutes) {
    const course = item.data.vectorHeading ?? item.data.trackHeading ?? item.data.heading;
    if (course == null || item.data.speedKnots == null || item.data.speedKnots < 1) return;
    const distanceNm = item.data.speedKnots * minutes / 60;
    if (!Number.isFinite(distanceNm) || distanceNm < 0.03) return;
    const future = destinationPoint(item.data.lat, item.data.lon, course, distanceNm);
    let end;
    try { end = map.latLngToContainerPoint([future.lat, future.lon]); }
    catch (_) { return; }
    const start = item.point;
    if (!Number.isFinite(end?.x) || !Number.isFinite(end?.y)) return;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    if (Math.hypot(dx, dy) < 2) return;

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 203, 92, 0.96)';
    ctx.fillStyle = 'rgba(255, 203, 92, 0.98)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 3]);
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.setLineDash([]);
    const angle = Math.atan2(dy, dx);
    const head = 7;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawDataTag(ctx, item, rect) {
    const { data, metrics } = item;
    const call = truncateTagText(data.callsign || 'UNKNOWN', 13);
    const type = truncateTagText(data.aircraftType || 'AIRCRAFT', 14);
    const alt = formatAltitudeHundreds(data.altitudeFt);
    const speed = data.speedKnots == null ? '---' : String(Math.round(data.speedKnots)).padStart(3, '0');
    const heading = data.heading == null ? '---' : String(Math.round(data.heading) % 360).padStart(3, '0');
    const x = rect.left;
    const y = rect.top;
    const w = rect.right - rect.left;
    const h = rect.bottom - rect.top;

    ctx.save();
    ctx.fillStyle = 'rgba(5, 16, 28, 0.96)';
    ctx.strokeStyle = 'rgba(108, 173, 218, 0.98)';
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

    // Narrower card, with larger/bolder text and tighter vertical spacing.
    // Shorten only unusually long identifiers instead of squeezing the font.
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = '700 11px Arial, sans-serif';
    ctx.fillStyle = '#f1f8ff';
    ctx.fillText(call, x + 3, y + 2, w - 6);

    ctx.font = '700 10px Arial, sans-serif';
    ctx.fillStyle = '#c6d9eb';
    ctx.fillText(type, x + 3, y + 14, w - 6);

    ctx.font = '700 9px Arial, sans-serif';
    ctx.fillStyle = '#a8bfd3';
    ctx.fillText('ALT', x + 3, y + 25);
    ctx.textAlign = 'right';
    ctx.fillText('SPD / HDG', x + w - 3, y + 25);

    const trendColor = metrics.trend === '↑' ? '#6be6a2'
      : (metrics.trend === '↓' ? '#ffad69' : (metrics.trend === '=' ? '#d9e8f5' : '#8297aa'));
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(alt, x + 3, y + 35);
    ctx.fillStyle = trendColor;
    ctx.fillText(metrics.trend, x + 24, y + 35);

    // SPD and HDG remain adjacent on one line, with stronger legibility.
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9be3ff';
    ctx.font = '700 10px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillText(`${speed}/${heading}°`, x + w - 3, y + 36);
    ctx.restore();
  }

  function renderDataBlocks() {
    if (!state.dataBlocksCanvas || !state.dataBlocksContext || !state.dataBlocksMap) {
      if (!ensureDataBlocksCanvas(false)) return;
    }
    const canvas = state.dataBlocksCanvas;
    const ctx = state.dataBlocksContext;
    const map = state.dataBlocksMap;
    if (!canvas || !ctx || !map || !resizeDataBlocksCanvas()) return;

    const size = map.getSize();
    ctx.clearRect(0, 0, size.x, size.y);

    const mp = state.mp || window.multiplayer;
    if (!state.dataBlocksEnabled) {
      ctx.clearRect(0, 0, size.x, size.y);
      state.dataBlocksLastCount = 0;
      state.dataBlocksLastHidden = 0;
      state.dataBlocksLastSpeedCount = 0;
      state.dataBlocksLastTrendCount = 0;
      state.dataBlocksLastHeadingCount = 0;
      const disabledStatus = qs('#gaf20-data-status');
      if (disabledStatus) disabledStatus.textContent = 'Data Blocks hidden';
      return;
    }
    const items = [];
    const now = Date.now();
    let speedAvailableCount = 0;
    let trendAvailableCount = 0;
    let headingAvailableCount = 0;
    const positionSources = new Set();

    // Use the native /map response when available. It is tapped from the
    // very same callback GeoFS uses to move its player markers. /update remains
    // the source for metadata (callsign, speed, aircraft), not for tag position.
    const updatePackets = Array.isArray(state.latestPlayerPackets) ? state.latestPlayerPackets : [];
    const updateById = new Map(updatePackets
      .filter(raw => raw && (raw.id != null || raw.uid != null))
      .map(raw => [String(raw.id ?? raw.uid), raw]));
    const nativePackets = Array.isArray(state.latestNativeMapPackets) ? state.latestNativeMapPackets : [];
    const useNativeMap = state.latestNativeMapRevision > 0;
    let playerRows;
    if (useNativeMap) {
      playerRows = nativePackets.map(nativeRaw => {
        const id = String(nativeRaw?.id ?? nativeRaw?.uid ?? nativeRaw?.userId ?? '');
        return { id, raw: updateById.get(id) || nativeRaw, nativeRaw };
      });
    } else if (updatePackets.length) {
      playerRows = updatePackets.map(raw => ({
        id: String(raw?.id ?? raw?.uid ?? ''), raw, nativeRaw: null
      }));
    } else {
      playerRows = Object.entries(mp?.users && typeof mp.users === 'object' ? mp.users : {}).map(([id, user]) => ({
        id, raw: user?.lastUpdate || null, nativeRaw: null
      }));
    }

    for (const row of playerRows) {
      const { id, raw: rawPlayer, nativeRaw } = row;
      if (!id || id === String(mp?.myId || '') || !rawPlayer) continue;
      const userObject = mp?.users?.[id] || null;
      const sampleAt = useNativeMap ? state.latestNativeMapReceivedAt : state.latestPlayersReceivedAt;
      const sampleRevision = useNativeMap ? state.latestNativeMapRevision : state.latestPlayersRevision;
      const rawData = getUserRawData(rawPlayer, userObject, sampleAt, sampleRevision, nativeRaw);
      if (!rawData) continue;
      const metrics = updateDataBlockHistory(id, rawData, now);
      const data = {
        ...rawData,
        trackHeading: metrics.trackHeading,
        vectorHeading: metrics.trackHeading ?? rawData.heading
      };
      if (data.speedKnots != null) speedAvailableCount++;
      if (data.heading != null) headingAvailableCount++;
      if (metrics.hasTrendReference) trendAvailableCount++;
      positionSources.add(data.positionSource);
      let point;
      try { point = map.latLngToContainerPoint([data.lat, data.lon]); }
      catch (_) { continue; }
      if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) continue;
      if (point.x < -30 || point.y < -30 || point.x > size.x + 30 || point.y > size.y + 30) continue;
      items.push({ id, data, metrics, point });
    }

    // Retain just enough local history for the 5-second vertical trend.
    for (const [id, record] of state.dataBlocksHistory) {
      if (now - record.lastSeen > 60000) state.dataBlocksHistory.delete(id);
    }

    const minutes = state.leaderMinutes === 2 ? 2 : 1;
    // Draw leader vectors first so the data tags remain visually legible.
    if (state.leaderLinesEnabled) {
      for (const item of items) drawLeaderLine(ctx, map, item, minutes);
    }

    // Prioritise tags nearest the viewport centre; choose an offset that avoids
    // overlapping other tags. If a pocket is too dense, keep the aircraft icon
    // and vector visible and suppress only the colliding text block.
    const centerX = size.x / 2;
    const centerY = size.y / 2;
    items.sort((a, b) => {
      const da = (a.point.x - centerX) ** 2 + (a.point.y - centerY) ** 2;
      const db = (b.point.x - centerX) ** 2 + (b.point.y - centerY) ** 2;
      return da - db;
    });
    const occupied = new Map();
    const collisionCellSize = 38;
    const boxW = DATA_TAG_WIDTH;
    const boxH = DATA_TAG_HEIGHT;
    let visibleTags = 0;
    let hiddenTags = 0;
    const offsets = [
      [12, -boxH - 5], [12, 5], [-boxW - 12, -boxH - 5], [-boxW - 12, 5],
      [16, -boxH * 2 - 5], [-boxW - 16, -boxH * 2 - 5]
    ];

    for (const item of items) {
      let chosen = null;
      for (const [dx, dy] of offsets) {
        const left = item.point.x + dx;
        const top = item.point.y + dy;
        const rect = { left, top, right: left + boxW, bottom: top + boxH };
        if (rect.right < 0 || rect.bottom < 0 || rect.left > size.x || rect.top > size.y) continue;
        if (collidesWithGrid(rect, occupied, 4, collisionCellSize)) continue;
        chosen = rect;
        break;
      }
      if (!chosen) {
        hiddenTags++;
        continue;
      }
      reserveInGrid(chosen, occupied, collisionCellSize);
      // Connector from the native aircraft marker to its data block.
      const targetX = Math.max(chosen.left, Math.min(item.point.x, chosen.right));
      const targetY = Math.max(chosen.top, Math.min(item.point.y, chosen.bottom));
      if (Math.hypot(targetX - item.point.x, targetY - item.point.y) > 8) {
        ctx.save();
        ctx.strokeStyle = 'rgba(160, 190, 213, 0.55)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(item.point.x, item.point.y);
        ctx.lineTo(targetX, targetY);
        ctx.stroke();
        ctx.restore();
      }
      drawDataTag(ctx, item, chosen);
      visibleTags++;
    }

    state.dataBlocksLastCount = visibleTags;
    state.dataBlocksLastHidden = hiddenTags;
    state.dataBlocksLastSpeedCount = speedAvailableCount;
    state.dataBlocksLastTrendCount = trendAvailableCount;
    state.dataBlocksLastHeadingCount = headingAvailableCount;
    state.dataBlocksPositionSources = positionSources;
    const nativePositionCount = items.filter(item => /^(native-\/map\.|user\.)/.test(item.data.positionSource || '')).length;
    const positionMode = nativePositionCount > 0 ? `native /map sync ${nativePositionCount}/${items.length}` : 'update fallback';
    const status = qs('#gaf20-data-status');
    if (status) {
      status.textContent = `Data Blocks ${visibleTags} · SPD ${speedAvailableCount} · HDG ${headingAvailableCount} · trend ${trendAvailableCount} · position ${positionMode} · projected leader lines ${state.leaderLinesEnabled ? 'on' : 'off'} · ${[...positionSources].join('/') || '—'} · ${minutes} min · ${hiddenTags} hidden (overlap)`;
    }
  }

  function startDataBlocksRenderer() {
    if (state.dataBlocksTimer) window.clearInterval(state.dataBlocksTimer);
    if (!ensureDataBlocksCanvas(true)) {
      const status = qs('#gaf20-data-status');
      if (status) status.textContent = 'Waiting for the GeoFS Leaflet map…';
    }
    renderDataBlocks();
    state.dataBlocksTimer = window.setInterval(() => {
      if (!state.stopped) renderDataBlocks();
    }, DATA_BLOCKS_DRAW_INTERVAL_MS);
  }

  function stopDataBlocksRenderer() {
    if (state.dataBlocksTimer) window.clearInterval(state.dataBlocksTimer);
    state.dataBlocksTimer = null;
    if (state.dataBlocksCanvas?.parentElement) state.dataBlocksCanvas.remove();
    state.dataBlocksCanvas = null;
    state.dataBlocksContext = null;
    state.dataBlocksMap = null;
  }

  function selectedMapComFrequency() {
    return normalizeComFrequency(qs('#gaf20-frequency')?.value || '');
  }

  function airportFrequencyFor(value) {
    const normalized = normalizeComFrequency(value);
    if (!normalized) return null;
    return state.airportFrequencies.find(item => item.frequency === normalized) || null;
  }

  function updateComChatHighlights() {
    const selected = selectedMapComFrequency();
    const chat = qs('#gaf20-chat');
    if (!chat) return;
    // Each known service has its own color. Only messages on the ATC console's
    // currently tuned frequency receive the stronger active-channel treatment.
    chat.querySelectorAll('.gaf20-message.pilot-message[data-com-frequency]').forEach(row => {
      const messageFrequency = normalizeComFrequency(row.dataset.comFrequency || '');
      const meta = airportFrequencyFor(messageFrequency);
      const color = meta?.color || '#b88aff';
      row.style.setProperty('--gaf20-com-color', color);
      row.classList.toggle('pilot-com-tuned', !!selected && !!messageFrequency && selected === messageFrequency);
      const badge = row.querySelector('.gaf20-com-badge');
      if (badge) badge.style.setProperty('--gaf20-com-color', color);
    });
  }

  function appendComFrequencyBadge(parent, frequency) {
    const normalized = normalizeComFrequency(frequency);
    if (!normalized || !parent) return;
    const badge = document.createElement('span');
    badge.className = 'gaf20-com-badge';
    badge.textContent = `COM ${normalized}`;
    badge.style.setProperty('--gaf20-com-color', airportFrequencyFor(normalized)?.color || '#a8c9e6');
    parent.appendChild(badge);
  }

  function addMessage(item) {
    if (!item) return;
    const virtualPacket = parseVirtualComPacket(item.msg);
    if (virtualPacket) { handleVirtualComMessage(item, virtualPacket); return; }
    const chat = qs('#gaf20-chat');
    if (!chat) return;
    const uid = clean(item.uid);
    const acid = clean(item.acid);
    const raw = decode(item.msg);
    const callsign = decode(item.cs || 'Pilota');
    const key = `${uid}|${acid}|${raw}|${callsign}`;
    if (state.messageKeys.has(key)) return;
    state.messageKeys.add(key);
    if (state.messageKeys.size > 1800) state.messageKeys.clear();

    const frequencyMatch = raw.match(/\s*\[(1[1-3]\d\.\d{1,3})\]\s*$/);
    const frequency = frequencyMatch?.[1] || '';
    const body = clean(frequencyMatch ? raw.slice(0, frequencyMatch.index) : raw);

    const row = document.createElement('div');
    row.className = 'gaf20-message pilot-message';
    if (state.geofs?.userRecord?.id && acid === String(state.geofs.userRecord.id)) row.classList.add('mine');
    if (frequency) {
      row.classList.add('frequency');
      row.dataset.comFrequency = normalizeComFrequency(frequency) || frequency;
    }

    const author = document.createElement('div');
    author.className = 'gaf20-author';
    author.textContent = callsign;
    appendComFrequencyBadge(author, frequency);
    const text = document.createElement('div');
    text.className = 'gaf20-body';
    text.textContent = body;
    row.append(author, text);
    chat.appendChild(row);
    updateComChatHighlights();

    while (chat.children.length > MAX_MESSAGES) chat.firstElementChild?.remove();
    chat.scrollTop = chat.scrollHeight;
    state.messageCount++;
    state.receivedCount++;
    updateStats();
  }

  function addSystemMessage(message) {
    const chat = qs('#gaf20-chat');
    if (!chat) return;
    const row = document.createElement('div');
    row.className = 'gaf20-system';
    row.textContent = message;
    chat.appendChild(row);
    chat.scrollTop = chat.scrollHeight;
  }


  // Virtual COM uses the existing GeoFS multiplayer chat transport. Control
  // frames are filtered from the stock chat UI on ATC Desk clients.
  function normalizeComFrequency(value) {
    const n = Number(String(value ?? '').trim());
    if (!Number.isFinite(n) || n < 118 || n > 136.975) return '';
    return n.toFixed(3);
  }

  const AIRPORT_FREQUENCY_TYPES = {
    TWR: { service: 'TOWER', color: '#ff7777', priority: 10 },
    GND: { service: 'GROUND', color: '#67dfa0', priority: 30 },
    APP: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    ARR: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    DEP: { service: 'DEPARTURE', color: '#60c7f2', priority: 25 },
    DEL: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    CLD: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    CLR: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    ATIS: { service: 'ATIS', color: '#d8a0ff', priority: 40 },
    AWOS: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    ASOS: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    CTR: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    ACC: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    CENTER: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    FSS: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    RDO: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    RCO: { service: 'RADIO OUTLET', color: '#83aaff', priority: 56 },
    CTAF: { service: 'CTAF', color: '#ffb86b', priority: 60 },
    ATF: { service: 'CTAF', color: '#ffb86b', priority: 60 },
    UNICOM: { service: 'UNICOM', color: '#ffb86b', priority: 61 },
    RMP: { service: 'RAMP', color: '#9fd0c8', priority: 70 }
  };

  function classifyAirportFrequency(typeValue, descriptionValue) {
    const type = clean(typeValue).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const description = clean(descriptionValue);
    const text = `${type} ${description}`.toUpperCase();
    let config = AIRPORT_FREQUENCY_TYPES[type];
    if (!config) {
      if (/APPROACH|ARRIVAL/.test(text)) config = AIRPORT_FREQUENCY_TYPES.APP;
      else if (/DEPARTURE/.test(text)) config = AIRPORT_FREQUENCY_TYPES.DEP;
      else if (/TOWER/.test(text)) config = AIRPORT_FREQUENCY_TYPES.TWR;
      else if (/GROUND/.test(text)) config = AIRPORT_FREQUENCY_TYPES.GND;
      else if (/CLEARANCE|DELIVERY/.test(text)) config = AIRPORT_FREQUENCY_TYPES.DEL;
      else if (/ATIS/.test(text)) config = AIRPORT_FREQUENCY_TYPES.ATIS;
      else if (/AWOS/.test(text)) config = AIRPORT_FREQUENCY_TYPES.AWOS;
      else if (/ASOS/.test(text)) config = AIRPORT_FREQUENCY_TYPES.ASOS;
      else if (/CENTER|CONTROL|AREA CONTROL/.test(text)) config = AIRPORT_FREQUENCY_TYPES.CTR;
      else if (/CTAF|TRAFFIC ADVISORY/.test(text)) config = AIRPORT_FREQUENCY_TYPES.CTAF;
      else if (/UNICOM/.test(text)) config = AIRPORT_FREQUENCY_TYPES.UNICOM;
      else if (/RAMP/.test(text)) config = AIRPORT_FREQUENCY_TYPES.RMP;
      else if (/RADIO OUTLET/.test(text)) config = AIRPORT_FREQUENCY_TYPES.RCO;
    }
    return { ...(config || { service: type || 'OTHER', color: '#a8c9e6', priority: 90 }), type: type || 'OTHER' };
  }

  function parseCsvRows(csvText) {
    const text = String(csvText || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (quoted) {
        if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (char === '"') quoted = false;
        else cell += char;
      } else if (char === '"') quoted = true;
      else if (char === ',') { row.push(cell); cell = ''; }
      else if (char === '\n') {
        row.push(cell.replace(/\r$/, '')); cell = '';
        if (row.some(value => value !== '')) rows.push(row);
        row = [];
      } else cell += char;
    }
    if (cell.length || row.length) {
      row.push(cell.replace(/\r$/, ''));
      if (row.some(value => value !== '')) rows.push(row);
    }
    return rows;
  }

  function parseAirportFrequencyDatabase(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) throw new Error('Airport frequency database is empty.');
    const header = rows[0].map(value => clean(value).toLowerCase());
    const column = name => header.indexOf(name);
    const identIndex = column('airport_ident');
    const typeIndex = column('type');
    const descriptionIndex = column('description');
    const frequencyIndex = column('frequency_mhz');
    if ([identIndex, typeIndex, descriptionIndex, frequencyIndex].some(index => index < 0)) {
      throw new Error('Airport frequency database has an unrecognized CSV schema.');
    }
    const byAirport = new Map();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const icao = clean(row[identIndex]).toUpperCase();
      if (!/^[A-Z0-9]{4}$/.test(icao)) continue;
      const frequency = normalizeComFrequency(row[frequencyIndex]);
      if (!frequency) continue;
      const description = clean(row[descriptionIndex]);
      const classification = classifyAirportFrequency(row[typeIndex], description);
      const item = {
        id: `${icao}|${classification.type}|${frequency}|${description}`,
        icao,
        type: classification.type,
        service: classification.service,
        color: classification.color,
        priority: classification.priority,
        description,
        frequency
      };
      let list = byAirport.get(icao);
      if (!list) byAirport.set(icao, list = []);
      list.push(item);
    }
    // Keep exactly ONE radio frequency for each ATC service at an airport.
    // OurAirports may list several APP/ARR sectors, multiple CTR/ACC entries,
    // or duplicate tower/ground records. Collapse aliases into the displayed
    // service category, then retain one deterministic representative.
    const preferredTypeOrder = {
      TOWER: { TWR: 0 },
      GROUND: { GND: 0 },
      APPROACH: { APP: 0, ARR: 1 },
      DEPARTURE: { DEP: 0 },
      CLEARANCE: { DEL: 0, CLD: 1, CLR: 2 },
      ATIS: { ATIS: 0 },
      WEATHER: { AWOS: 0, ASOS: 1 },
      CONTROL: { CTR: 0, ACC: 1, CENTER: 2 },
      'FLIGHT SERVICE': { FSS: 0, RDO: 1 },
      'RADIO OUTLET': { RCO: 0 },
      CTAF: { CTAF: 0, ATF: 1 },
      UNICOM: { UNICOM: 0 },
      RAMP: { RMP: 0 }
    };
    for (const [icao, list] of byAirport) {
      const sorted = [...list].sort((a, b) => {
        const serviceA = preferredTypeOrder[a.service] || {};
        const serviceB = preferredTypeOrder[b.service] || {};
        return a.priority - b.priority
          || (serviceA[a.type] ?? 99) - (serviceB[b.type] ?? 99)
          || a.frequency.localeCompare(b.frequency)
          || a.description.localeCompare(b.description);
      });
      const onePerService = new Map();
      for (const item of sorted) {
        const key = item.service.toUpperCase();
        if (!onePerService.has(key)) onePerService.set(key, item);
      }
      byAirport.set(icao, [...onePerService.values()]);
    }
    return byAirport;
  }

  async function fetchAirportFrequencyDatabase() {
    if (state.airportFrequencyDb) return state.airportFrequencyDb;
    if (state.airportFrequencyDbPromise) return state.airportFrequencyDbPromise;
    state.airportFrequencyDbPromise = (async () => {
      const failures = [];
      for (const url of AIRPORT_FREQUENCIES_URLS) {
        try {
          const response = await fetch(url, {
            method: 'GET', mode: 'cors', credentials: 'omit', cache: 'force-cache',
            headers: { 'Accept': 'text/csv, text/plain, */*' }
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const database = parseAirportFrequencyDatabase(await response.text());
          state.airportFrequencyDb = database;
          return database;
        } catch (error) {
          failures.push(`${new URL(url).hostname}: ${clean(error?.message || error)}`);
        }
      }
      throw new Error(`Airport frequency service unavailable: ${failures.join(' · ')}`);
    })();
    try {
      return await state.airportFrequencyDbPromise;
    } catch (error) {
      state.airportFrequencyDbPromise = null;
      throw error;
    }
  }

  function setAirportFrequencyStatus(message, kind = 'wait') {
    const node = qs('#gaf20-frequency-status');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function renderAirportFrequencyOptions() {
    const select = qs('#gaf20-channel');
    if (!select) return;
    const selectedId = state.selectedAirportFrequencyId;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = state.airportFrequencyLoading
      ? `Loading ${state.airportFrequencyIcao || 'airport'} frequencies…`
      : (state.airportFrequencies.length ? 'Select ATC channel…' : 'Load an airport to list channels');
    select.appendChild(placeholder);

    const groups = new Map();
    state.airportFrequencies.forEach((item, index) => {
      let group = groups.get(item.service);
      if (!group) {
        group = document.createElement('optgroup');
        group.label = item.service;
        groups.set(item.service, group);
        select.appendChild(group);
      }
      const option = document.createElement('option');
      option.value = String(index);
      option.textContent = `${item.service} · ${item.frequency} MHz`;
      option.title = item.description || item.type;
      option.style.color = item.color;
      group.appendChild(option);
    });
    const selectedIndex = state.airportFrequencies.findIndex(item => item.id === selectedId);
    select.value = selectedIndex >= 0 ? String(selectedIndex) : '';
  }

  function saveTunedMapFrequency(frequency) {
    if (!frequency) return;
    try { localStorage.setItem('gaf48-station-frequency', frequency); } catch (_) {}
  }

  function setActiveAirportFrequency(item, save = true) {
    if (!item) return false;
    const index = state.airportFrequencies.indexOf(item);
    const select = qs('#gaf20-channel');
    const input = qs('#gaf20-frequency');
    if (!input) return false;
    state.selectedAirportFrequencyId = item.id;
    if (select && index >= 0) select.value = String(index);
    input.value = item.frequency;
    if (save) saveTunedMapFrequency(item.frequency);
    updateMessageHint();
    updateComChatHighlights();
    return true;
  }

  function syncAirportFrequencySelection() {
    const input = qs('#gaf20-frequency');
    const select = qs('#gaf20-channel');
    const frequency = normalizeComFrequency(input?.value || '');
    const item = airportFrequencyFor(frequency);
    state.selectedAirportFrequencyId = item?.id || '';
    if (select) {
      const index = item ? state.airportFrequencies.indexOf(item) : -1;
      select.value = index >= 0 ? String(index) : '';
    }
    if (frequency) saveTunedMapFrequency(frequency);
    updateComChatHighlights();
  }

  async function loadAirportFrequencies(icaoValue) {
    const icao = clean(icaoValue).toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(icao)) return false;
    const token = ++state.airportFrequencyRequestToken;
    const previousIcao = state.airportFrequencyIcao;
    state.airportFrequencyIcao = icao;
    if (previousIcao && previousIcao !== icao) {
      const tunedInput = qs('#gaf20-frequency');
      if (tunedInput) tunedInput.value = '';
      updateMessageHint();
    }
    state.airportFrequencies = [];
    state.selectedAirportFrequencyId = '';
    state.airportFrequencyLoading = true;
    renderAirportFrequencyOptions();
    setAirportFrequencyStatus(`${icao} · loading published communication frequencies…`, 'wait');
    updateComChatHighlights();
    try {
      const database = await fetchAirportFrequencyDatabase();
      if (token !== state.airportFrequencyRequestToken || state.stopped) return false;
      const frequencies = database.get(icao) || [];
      state.airportFrequencies = frequencies;
      state.airportFrequencySource = 'OurAirports';
      state.airportFrequencyLoading = false;
      renderAirportFrequencyOptions();
      if (!frequencies.length) {
        setAirportFrequencyStatus(`${icao} · no communication frequencies listed in the public database; enter a COM frequency manually.`, 'warn');
        updateComChatHighlights();
        return false;
      }
      const saved = normalizeComFrequency((() => { try { return localStorage.getItem('gaf48-station-frequency') || ''; } catch (_) { return ''; } })());
      const preferred = frequencies.find(item => item.frequency === saved)
        || frequencies.find(item => item.service === 'TOWER')
        || frequencies.find(item => item.service === 'CTAF')
        || frequencies.find(item => item.service === 'UNICOM')
        || frequencies.find(item => item.service === 'APPROACH')
        || frequencies[0];
      setActiveAirportFrequency(preferred, true);
      const count = frequencies.length;
      setAirportFrequencyStatus(`${icao} · ${count} channels · one frequency per service · OurAirports dataset · verify on current official charts/AIP.`, 'ok');
      updateComChatHighlights();
      console.info(`[GeoFS ATC Desk ${VERSION}] ${icao}: loaded ${count} airport COM frequencies from OurAirports.`, frequencies);
      return true;
    } catch (error) {
      if (token !== state.airportFrequencyRequestToken || state.stopped) return false;
      state.airportFrequencyLoading = false;
      state.airportFrequencies = [];
      renderAirportFrequencyOptions();
      setAirportFrequencyStatus(`${icao} · ${clean(error?.message || 'Unable to load airport frequencies.')} · You can enter a COM frequency manually.`, 'error');
      updateComChatHighlights();
      console.warn(`[GeoFS ATC Desk ${VERSION}] Airport frequencies ${icao}:`, error);
      return false;
    }
  }

  function getNativeCom1Frequency() {
    const radio = window.geofs?.radio;
    const unit = radio?.units?.COM1;
    let value = Number(unit?.frequency);
    if (!(value >= 118 && value <= 136.975)) {
      const raw = Number(unit?.rawFrequency);
      if (raw >= 118000 && raw <= 136975) value = raw / 1000;
    }
    if (!(value >= 118 && value <= 136.975)) {
      // GeoFS' existing COM instrument is the source of truth; no addon tuner/UI is added.
      const input = document.querySelector('[name="COMFrequency"]');
      const displayed = Number(String(input?.value || '').trim());
      if (displayed >= 118 && displayed <= 136.975) value = displayed;
    }
    return value >= 118 && value <= 136.975 ? value.toFixed(3) : '';
  }

  function parseVirtualComPacket(rawValue) {
    const raw = decode(rawValue);
    // Legacy envelope support: older ATC Desk clients used hidden GAF48 frames.
    const legacy = raw.match(/^GAF48\|(T|P)\|(1\d\d\.\d{3})\|([\s\S]{1,54})$/);
    if (legacy) {
      const frequency = normalizeComFrequency(legacy[2]);
      const text = clean(legacy[4]);
      return frequency && text ? { kind: legacy[1], frequency, text, legacy: true } : null;
    }
    // New format is an ordinary, readable chat message for EVERYONE.
    // COM frequency is metadata for audio playback only, never a text visibility filter.
    const visible = raw.match(/^([\s\S]{1,56}) \[COM (1\d\d\.\d{3})\]$/);
    if (!visible) return null;
    const frequency = normalizeComFrequency(visible[2]);
    const text = clean(visible[1]);
    return frequency && text ? { kind: 'T', frequency, text, legacy: false } : null;
  }

  function virtualComPacket(kind, frequency, text) {
    const safeText = text.replace(/[|\u0000-\u001f\u007f]/g, ' ');
    // ATC instructions remain human-readable in the stock GeoFS multiplayer chat.
    // Only the voice playback is gated by the receiving pilot's COM1 frequency.
    if (kind === 'T') return `${safeText} [COM ${frequency}]`;
    return `${VCOM_PREFIX}|${kind}|${frequency}|${safeText}`;
  }

  function appendVirtualComLog(message, author = 'ATC', direction = 'RX', frequency = '') {
    // Human COM and ordinary GeoFS messages share the same conversation pane.
    const chat = qs('#gaf20-chat');
    if (!chat) return;
    const dedupKey = `${direction}|${author}|${frequency}|${message}`;
    const now = Date.now();
    const previous = state.virtualComLogDedup.get(dedupKey) || 0;
    if (now - previous < 2500) return;
    state.virtualComLogDedup.set(dedupKey, now);
    if (state.virtualComLogDedup.size > 200) {
      for (const [key, time] of state.virtualComLogDedup) if (now - time > 10000) state.virtualComLogDedup.delete(key);
    }
    const row = document.createElement('div');
    row.className = 'gaf20-message frequency';
    if (direction === 'TX') {
      row.classList.add('mine', 'atc-transmission');
    } else {
      row.classList.add('pilot-message');
    }
    const head = document.createElement('div');
    head.className = 'gaf20-author';
    head.textContent = `${direction} · ${clean(author || 'ATC')}`;
    // Keep COM metadata internal for highlighting/routing, but do not append
    // a frequency badge to an ATC-originated callsign or message heading.
    if (direction !== 'TX') appendComFrequencyBadge(head, frequency);
    if (frequency) row.dataset.comFrequency = normalizeComFrequency(frequency) || frequency;
    const body = document.createElement('div');
    body.className = 'gaf20-body';
    body.textContent = clean(message);
    row.append(head, body);
    chat.appendChild(row);
    updateComChatHighlights();
    while (chat.children.length > MAX_MESSAGES) chat.firstElementChild?.remove();
    chat.scrollTop = chat.scrollHeight;
    state.messageCount++;
    state.virtualComLogCount++;
    updateStats();
  }

  function currentVirtualComCallsign() {
    const u = window.geofs?.userRecord || {};
    return clean(u.callsign || u.username || u.name || 'PILOT').slice(0, 24);
  }

  function unlockVirtualComAudio() {
    state.virtualComAudioUnlocked = true;
    try { window.speechSynthesis?.resume?.(); } catch (_) {}
    try {
      const context = window.geofs?.ATCAudio?.context?.();
      if (context?.state === 'suspended') context.resume?.().catch?.(() => {});
    } catch (_) {}
    if (!state.virtualComSpeaking && state.virtualComSpeechQueue.length) playNextVirtualComSpeech();
  }

  function installVirtualComAudioUnlock() {
    if (state.virtualComAudioUnlockInstalled) return;
    state.virtualComAudioUnlockInstalled = true;
    const unlock = () => unlockVirtualComAudio();
    // The pilot naturally interacts with GeoFS' existing COM/NAV radio. Use that
    // gesture to unlock browser speech/audio without injecting any new controls.
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && state.virtualComAudioUnlocked) unlockVirtualComAudio();
    });
  }

  // Render the received Human ATC instruction in a dedicated, body-level
  // subtitle layer. The native subtitle node can be inside an ATC container
  // hidden when native ATC is switched Off, so it must not be used as parent.
  // Rendering is isolated from the speech path: a DOM/CSS problem must never
  // prevent the voice message from being played.
  function ensureVirtualComSubtitleHost() {
    let host = document.getElementById('gaf412-human-atc-subtitles');
    if (!host) {
      host = document.createElement('div');
      host.id = 'gaf412-human-atc-subtitles';
      host.setAttribute('aria-live', 'polite');
      host.setAttribute('aria-atomic', 'true');
      (document.body || document.documentElement).appendChild(host);
    }

    let style = document.getElementById('gaf412-human-atc-subtitle-style');
    if (!style) {
      style = document.createElement('style');
      style.id = 'gaf412-human-atc-subtitle-style';
      style.textContent = `
        #gaf412-human-atc-subtitles {
          position: fixed !important;
          top: 8.5vh !important;
          left: 0 !important;
          right: 0 !important;
          width: 100% !important;
          max-width: none !important;
          margin: 0 !important;
          padding: 0 16px !important;
          box-sizing: border-box !important;
          z-index: 2147483000 !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          visibility: visible !important;
          overflow: visible !important;
          pointer-events: none !important;
          text-align: center !important;
        }
        .gaf412-human-atc-card {
          display: inline-flex;
          flex-direction: column;
          align-items: center;
          gap: 5px;
          box-sizing: border-box;
          max-width: min(920px, 92vw);
          margin: 0 auto 8px;
          padding: 9px 18px 11px;
          border: 1px solid rgba(168, 205, 235, .34);
          border-radius: 5px;
          background: rgba(8, 17, 29, .90);
          color: #f5f8fc;
          box-shadow: 0 5px 22px rgba(0, 0, 0, .34);
          text-align: center;
          opacity: 0;
          transform: translateY(-8px);
          animation: gaf412-atc-subtitle-in .18s ease-out forwards;
          font-family: Arial, Helvetica, sans-serif;
          pointer-events: none;
        }
        .gaf412-human-atc-head {
          color: #9dc8ec;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: .11em;
          line-height: 1.15;
          text-transform: uppercase;
        }
        .gaf412-human-atc-text {
          color: #fff;
          font-size: clamp(16px, 1.35vw, 20px);
          font-weight: 600;
          line-height: 1.3;
          text-shadow: 0 1px 2px rgba(0, 0, 0, .75);
          overflow-wrap: anywhere;
          white-space: normal;
        }
        .gaf412-human-atc-card.gaf412-out {
          animation: gaf412-atc-subtitle-out .35s ease-in forwards;
        }
        @keyframes gaf412-atc-subtitle-in {
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes gaf412-atc-subtitle-out {
          to { opacity: 0; transform: translateY(-5px); }
        }
      `;
      (document.head || document.documentElement).appendChild(style);
    }

    state.virtualComSubtitleHost = host;
    return host;
  }

  function showVirtualComSubtitle(item) {
    if (PAGE_MODE !== 'sim' || !item) return 0;
    try {
      const host = ensureVirtualComSubtitleHost();
      state.virtualComSubtitleCard?.remove();
      const token = ++state.virtualComSubtitleToken;
      const card = document.createElement('div');
      card.className = 'gaf412-human-atc-card';

      const heading = document.createElement('div');
      heading.className = 'gaf412-human-atc-head';
      heading.textContent = `${clean(item.author || 'ATC')} · HUMAN ATC · ${item.frequency} MHz`;

      const body = document.createElement('div');
      body.className = 'gaf412-human-atc-text';
      body.textContent = clean(item.text);
      card.append(heading, body);
      host.appendChild(card);
      state.virtualComSubtitleCard = card;
      return token;
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Subtitle rendering failed; continuing audio playback:`, error);
      return 0;
    }
  }

  function clearVirtualComSubtitle(token) {
    try {
      if (token && token !== state.virtualComSubtitleToken) return;
      const card = state.virtualComSubtitleCard;
      if (!card) return;

      // Keep the last received instruction visible for at least 3 seconds
      // after speech ends. If a newer instruction arrives meanwhile,
      // showVirtualComSubtitle replaces the card and this timer becomes inert.
      window.setTimeout(() => {
        if (state.virtualComSubtitleCard !== card) return;
        if (token && token !== state.virtualComSubtitleToken) return;
        card.classList.add('gaf412-out');
        window.setTimeout(() => {
          if (state.virtualComSubtitleCard === card) {
            card.remove();
            state.virtualComSubtitleCard = null;
          }
        }, 380);
      }, HUMAN_ATC_SUBTITLE_HOLD_MS);
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Subtitle cleanup failed:`, error);
    }
  }

  function enqueueVirtualComSpeech(text, frequency, author) {
    if (!state.virtualComReceiveEnabled) return;
    state.virtualComSpeechQueue.push({ text, frequency, author });
    if (!state.virtualComSpeaking && state.virtualComAudioUnlocked) playNextVirtualComSpeech();
  }

  function playNextVirtualComSpeech() {
    if (state.virtualComSpeaking || !state.virtualComSpeechQueue.length || !state.virtualComAudioUnlocked) return;
    const item = state.virtualComSpeechQueue.shift();
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Speech synthesis is unavailable in this browser.`);
      state.virtualComSpeechQueue.unshift(item);
      return;
    }

    state.virtualComSpeaking = true;
    let subtitleToken = 0;
    try { subtitleToken = showVirtualComSubtitle(item); }
    catch (error) { console.warn(`[GeoFS ATC Desk ${VERSION}] Subtitle error; preserving speech:`, error); }
    let finished = false;
    let started = false;
    const utterance = new SpeechSynthesisUtterance(item.text);
    utterance.lang = 'en-US';
    utterance.rate = 0.96;
    utterance.pitch = 0.92;
    utterance.volume = Math.max(0.1, Math.min(1, Number(state.virtualComVoiceVolume) || 0.9));

    const voices = synth.getVoices?.() || [];
    const voice = voices.find(v => /^en[-_]US/i.test(v.lang)) || voices.find(v => /^en/i.test(v.lang));
    if (voice) utterance.voice = voice;

    const finish = (reason = 'end') => {
      if (finished) return;
      finished = true;
      if (state.virtualComVoiceWatchdog) window.clearTimeout(state.virtualComVoiceWatchdog);
      state.virtualComVoiceWatchdog = null;
      state.virtualComSpeaking = false;
      clearVirtualComSubtitle(subtitleToken);
      if (reason !== 'end') console.warn(`[GeoFS ATC Desk ${VERSION}] Virtual COM speech finished: ${reason}`);
      window.setTimeout(playNextVirtualComSpeech, 180);
    };

    utterance.onstart = () => {
      started = true;
      console.info(`[GeoFS ATC Desk ${VERSION}] Virtual COM voice started (${item.frequency} MHz, ${item.text.length} chars).`);
    };
    utterance.onend = () => finish('end');
    utterance.onerror = event => finish(`speech error: ${event?.error || 'unknown'}`);

    // Some Chromium builds do not dispatch onend after a suspended/aborted utterance.
    const watchdogMs = Math.min(30000, Math.max(9000, item.text.length * 220 + 5000));
    state.virtualComVoiceWatchdog = window.setTimeout(() => {
      if (!finished) {
        if (!started && synth.paused) {
          try { synth.resume(); } catch (_) {}
        }
        finish('watchdog timeout');
      }
    }, watchdogMs);

    try {
      if (synth.paused) synth.resume();
      synth.speak(utterance);
      // A tiny delayed check makes a failed/blocked call visible in console.
      window.setTimeout(() => {
        if (!started && !finished && !synth.speaking && !synth.pending) {
          console.warn(`[GeoFS ATC Desk ${VERSION}] Browser accepted no active speech. Audio may still be locked; click once in the simulator.`);
        }
      }, 1200);
    } catch (error) {
      finish(`speech exception: ${clean(error?.message || error)}`);
    }
  }

  // Console-only voice test; deliberately no pilot overlay or extra radio controls.
  window.__GAF412_TEST_VOICE__ = window.__GAF414_TEST_VOICE__ = () => {
    unlockVirtualComAudio();
    enqueueVirtualComSpeech('GeoFS ATC Desk audio test. Human controller voice check.', getNativeCom1Frequency() || 'LOCAL', 'ATC DESK TEST');
    return { audioUnlocked: state.virtualComAudioUnlocked, speechSynthesis: !!window.speechSynthesis, com1: getNativeCom1Frequency() };
  };

  function handleVirtualComMessage(item, packet) {
    const uid = clean(item?.uid || '');
    const acid = clean(item?.acid || '');
    const key = `${uid}|${acid}|${packet.kind}|${packet.frequency}|${packet.text}`;
    if (state.virtualComSeen.has(key)) return;
    state.virtualComSeen.add(key);
    if (state.virtualComSeen.size > 2000) state.virtualComSeen.clear();
    const author = decode(item?.cs || (packet.kind === 'T' ? 'ATC' : 'PILOT'));
    const currentAccount = clean(window.geofs?.userRecord?.id || '');
    if (acid && currentAccount && acid === currentAccount) return; // Local TX is logged when queued; ignore server echo.

    if (PAGE_MODE === 'sim') {
      const tuned = getNativeCom1Frequency();
      // Text is always passed through to the native GeoFS chat by the receive hook.
      // COM1 is consulted ONLY to decide whether the ATC voice should play.
      if (packet.kind === 'T' && state.virtualComReceiveEnabled && tuned && tuned === packet.frequency) {
        enqueueVirtualComSpeech(packet.text, packet.frequency, author);
      }
      return;
    }

    // Live Map is the controller console. Pilot transmissions are displayed
    // here; controller transmissions are also logged for local confirmation.
    appendVirtualComLog(packet.text, author, packet.kind === 'P' ? 'RX' : 'TX', packet.frequency);
  }

  function installVirtualComReceiveHook(mp) {
    if (!mp || state.virtualComHookInstalled || typeof mp.updateCallback !== 'function') return false;
    const original = mp.updateCallback;
    if (original.__gaf48VirtualComHook) {
      state.virtualComHookInstalled = true;
      return true;
    }
    const wrapped = function (response) {
      if (response && Array.isArray(response.chatMessages)) {
        const visibleMessages = [];
        for (const item of response.chatMessages) {
          const packet = parseVirtualComPacket(item?.msg);
          if (!packet) {
            if (PAGE_MODE === 'sim') {
              const rawMessage = decode(item?.msg);
              const pilotFrequency = rawMessage.match(/\s\[(1[1-3]\d\.\d{3})\]$/);
              if (pilotFrequency) {
                const cleanItem = { ...item, msg: encodeURIComponent(clean(rawMessage.slice(0, pilotFrequency.index))) };
                visibleMessages.push(cleanItem);
                continue;
              }
            }
            visibleMessages.push(item);
            continue;
          }
          handleVirtualComMessage(item, packet);
          if (PAGE_MODE === 'sim') {
            // New messages are already plain text. Convert old GAF48 frames
            // to readable chat for compatibility, but never hide by frequency.
            // ATC instructions are rendered without a frequency suffix in
            // the native GeoFS chat surface. The COM value remains metadata
            // for the local voice decision above.
            const readable = { ...item, msg: encodeURIComponent(packet.text) };
            visibleMessages.push(readable);
          }
          // On map.php, the unified ATC Desk conversation displays the decoded
          // message itself, so avoid duplicating it in any native chat surface.
        }
        return original.call(this, { ...response, chatMessages: visibleMessages });
      }
      return original.apply(this, arguments);
    };
    Object.defineProperty(wrapped, '__gaf48VirtualComHook', { value: true });
    Object.defineProperty(wrapped, '__gaf48Original', { value: original });
    mp.updateCallback = wrapped;
    state.virtualComHookInstalled = true;
    return true;
  }

  function enqueueVirtualComTransmission(kind, frequencyValue, message) {
    const frequency = normalizeComFrequency(frequencyValue);
    if (!frequency) return { ok: false, error: 'Tune a valid COM frequency between 118.000 and 136.975 MHz.' };
    const split = splitAtWordBoundaries(message, VCOM_SEGMENT_TEXT);
    if (split.error || !split.parts.length) return { ok: false, error: split.error || 'The message is empty.' };
    if (state.virtualComQueue.length + split.parts.length > 24) return { ok: false, error: 'Virtual COM transmit queue is full.' };
    for (const part of split.parts) state.virtualComQueue.push(virtualComPacket(kind, frequency, part));
    return { ok: true, count: split.parts.length, frequency };
  }

  function startVirtualComNativeTransmitter(mp) {
    if (PAGE_MODE !== 'sim' || state.virtualComTxTimer) return;
    state.virtualComTxTimer = window.setInterval(() => {
      if (state.stopped || !state.virtualComQueue.length || !mp || !mp.started) return;
      if (mp.lastRequest || String(mp.chatMessage || '')) return;
      const next = state.virtualComQueue[0];
      if (typeof mp.setChatMessage !== 'function' || typeof mp.sendUpdate !== 'function') return;
      try {
        mp.setChatMessage(next);
        // Use the simulator's own sendUpdate path and payload; this is only
        // triggered for a queued message and does not create a polling loop.
        if (!mp.nextUpdateTime || Date.now() >= mp.nextUpdateTime) {
          mp.sendUpdate();
          if (!String(mp.chatMessage || '')) {
            state.virtualComQueue.shift();
            appendVirtualComLog(next.split('|').slice(3).join('|'), currentVirtualComCallsign(), 'TX', next.split('|')[2]);
          }
        }
      } catch (error) {
        console.warn(`[GeoFS ATC Desk ${VERSION}] Virtual COM transmit error:`, error);
      }
    }, 200);
  }

  function saveHumanAtcOriginal() {
    const atc = window.geofs?.ATC;
    if (!atc || state.virtualComSavedAtc) return;
    state.virtualComSavedAtc = {
      level: Number(window.geofs?.preferences?.atc?.level ?? 4),
      enabled: !!atc.enabled
    };
  }

  function setHumanAtcOverride(enabled) {
    const geofs = window.geofs;
    const atc = geofs?.ATC;
    if (!atc || typeof atc.setLevel !== 'function') return { ok: false, error: 'Native GeoFS ATC API is unavailable.' };
    if (enabled) {
      if (!state.virtualComSavedAtc) saveHumanAtcOriginal();
      try {
        atc.setLevel(0);
        geofs.ATCAudio?.stop?.();
        state.virtualComHumanAtcEnabled = true;
        return { ok: true };
      } catch (error) {
        return { ok: false, error: clean(error?.message || error) };
      }
    }
    return restoreHumanAtcOriginal();
  }

  function restoreHumanAtcOriginal() {
    const saved = state.virtualComSavedAtc;
    const atc = window.geofs?.ATC;
    if (!saved || !atc) {
      state.virtualComHumanAtcEnabled = false;
      return { ok: true };
    }
    try {
      atc.setLevel(saved.level);
      if (saved.enabled && !atc.enabled) atc.start?.();
      if (!saved.enabled && atc.enabled) atc.stop?.();
      state.virtualComSavedAtc = null;
      state.virtualComHumanAtcEnabled = false;
      return { ok: true };
    } catch (error) {
      return { ok: false, error: clean(error?.message || error) };
    }
  }

  function installPilotChatFrequencyTag(mp) {
    if (!mp) return false;

    // Some GeoFS chat UI paths call setChatMessage(), while others assign
    // multiplayer.chatMessage directly. Tagging only setChatMessage misses
    // those direct-assignment sends. Therefore we also decorate the final
    // sendUpdate payload, immediately before GeoFS serializes field `m`.
    const tagWithCurrentCom = (message) => {
      let text = String(message ?? '');
      if (!text || /^GAF48\|/.test(text) || parseVirtualComPacket(text)
          || /\s\[(1[1-3]\d\.\d{3})\]$/.test(text)) return text;
      const frequency = getNativeCom1Frequency();
      if (!frequency) return text;
      const suffix = ` [${frequency}]`;
      // Preserve the GeoFS 70-character message limit. Never truncate text.
      if (Array.from(text).length + suffix.length <= MAX_CHAT_SEGMENT) return text + suffix;
      return text;
    };

    if (typeof mp.setChatMessage === 'function') {
      const original = mp.setChatMessage;
      if (!original.__gaf416FrequencyTag) {
        const wrapped = function (message) {
          return original.call(this, tagWithCurrentCom(message));
        };
        Object.defineProperty(wrapped, '__gaf416FrequencyTag', { value: true });
        Object.defineProperty(wrapped, '__gaf416Original', { value: original });
        mp.setChatMessage = wrapped;
      }
    }

    if (typeof mp.sendUpdate === 'function') {
      const originalSendUpdate = mp.sendUpdate;
      if (!originalSendUpdate.__gaf416FrequencyPayloadTag) {
        const wrappedSendUpdate = function () {
          const originalMessage = String(mp.chatMessage ?? '');
          const taggedMessage = tagWithCurrentCom(originalMessage);
          if (taggedMessage !== originalMessage) mp.chatMessage = taggedMessage;
          try {
            // GeoFS reads `multiplayer.chatMessage` into payload.m and clears
            // it synchronously in sendUpdate(). Thus the server receives the
            // COM marker even when the native UI bypassed setChatMessage().
            return originalSendUpdate.apply(this, arguments);
          } finally {
            // If GeoFS did not consume the message (e.g. request already in
            // flight), restore the untagged form so a later retry can tag it
            // once, using the then-current COM1 frequency.
            if (taggedMessage !== originalMessage && mp.chatMessage === taggedMessage) {
              mp.chatMessage = originalMessage;
            }
          }
        };
        Object.defineProperty(wrappedSendUpdate, '__gaf416FrequencyPayloadTag', { value: true });
        Object.defineProperty(wrappedSendUpdate, '__gaf416Original', { value: originalSendUpdate });
        mp.sendUpdate = wrappedSendUpdate;
      }
    }

    state.pilotChatTagInstalled = true;
    state.pilotChatPayloadTagInstalled = !!mp.sendUpdate?.__gaf416FrequencyPayloadTag;
    return state.pilotChatTagInstalled && state.pilotChatPayloadTagInstalled;
  }

  function startPilotComMonitor(mp) {
    if (state.virtualComMonitorTimer) window.clearInterval(state.virtualComMonitorTimer);
    state.virtualComLastTune = getNativeCom1Frequency();
    state.virtualComMonitorTimer = window.setInterval(() => {
      const freq = getNativeCom1Frequency();
      if (freq !== state.virtualComLastTune) {
        state.virtualComLastTune = freq;
        console.info(`[GeoFS ATC Desk ${VERSION}] Native COM1 ${freq ? `tuned to ${freq} MHz` : 'not tuned'}.`);
      }
    }, 500);
    startVirtualComNativeTransmitter(mp);
  }

  function isGeoFSLeafletMap(candidate) {
    try {
      const container = candidate?._container;
      const classList = container?.classList;
      return !!candidate
        && typeof candidate.getCenter === 'function'
        && typeof candidate.getZoom === 'function'
        && typeof candidate.setZoom === 'function'
        && (classList?.contains('geofs-map-viewport') || classList?.contains('leaflet-container'));
    } catch (_) {
      return false;
    }
  }

  // In Beta 4.0 geofs.map.apiMap can be null even while the standalone
  // Leaflet map is visibly mounted. Find the real L.Map instance by scanning
  // the reachable window object graph, matching the GeoFS map container.
  // This follows the map-discovery approach used by the GeoFS Taxi Charts project.
  function findGeoFSLeafletMap(force = false) {
    if (isGeoFSLeafletMap(state.leafletMap)) return state.leafletMap;
    state.leafletMap = null;

    const now = Date.now();
    if (!force && now - state.lastMapScanAt < 4000) return null;
    state.lastMapScanAt = now;

    const seen = new Set();
    const stack = [window];
    let visited = 0;
    const MAX_OBJECTS = 120000;

    while (stack.length && visited < MAX_OBJECTS) {
      const obj = stack.pop();
      if (!obj || typeof obj !== 'object' || seen.has(obj)) continue;
      seen.add(obj);
      visited++;

      if (isGeoFSLeafletMap(obj)) {
        state.leafletMap = obj;
        break;
      }

      // Avoid traversing DOM nodes and the very large document object tree.
      try {
        if (typeof obj.nodeType === 'number') continue;
      } catch (_) {
        continue;
      }

      let isWindow = false;
      try { isWindow = obj === window || obj.window === obj; }
      catch (_) { isWindow = obj === window; }

      // DFS: the Leaflet container may be reachable from an object
      // inside a GeoFS closure rather than through geofs.map.apiMap.
      const children = [];
      try {
        for (const key in obj) {
          if (isWindow && ['document', 'window', 'self', 'top', 'parent', 'frames', 'opener'].includes(key)) continue;
          try {
            const value = obj[key];
            if (value && typeof value === 'object' && !seen.has(value)) children.push(value);
          } catch (_) { /* property is not accessible */ }
        }
      } catch (_) { /* object is not enumerable */ }
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    }

    state.lastMapScanVisited = visited;
    if (state.leafletMap) {
      console.info(`[GeoFS ATC Desk ${VERSION}] Istanza Leaflet GeoFS trovata dopo ${visited} oggetti.`);
    } else if (visited >= MAX_OBJECTS) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Ricerca Leaflet interrotta al limite di ${MAX_OBJECTS} oggetti.`);
    }
    return state.leafletMap;
  }

  // Dark, high-contrast radar styling. This deliberately styles only the
  // Leaflet tile pane: native GeoFS aircraft markers, Data Blocks and airport
  // chart overlays remain crisp and keep their original colours.
  const RADAR_TILE_FILTER = 'grayscale(1) invert(.78) saturate(.34) brightness(.84) contrast(1.12)';

  function isRasterTileLayer(layer) {
    try {
      return !!layer && (
        typeof layer.getTileUrl === 'function' ||
        (typeof layer._url === 'string' && typeof layer.redraw === 'function') ||
        (layer._tiles && layer.options && layer.options.tileSize)
      );
    } catch (_) { return false; }
  }

  // Allow the Live Map to zoom beyond its stock limit. GeoFS raster tiles are
  // reused at their native maximum zoom; vector overlays (airport geometry,
  // labels and Data Blocks) continue to scale cleanly at the deeper levels.
  function enableDeepMapZoom(map = findGeoFSLeafletMap()) {
    if (!map) return false;
    try {
      if (typeof map.setMaxZoom === 'function') map.setMaxZoom(MAX_MAP_ZOOM);
      else if (map.options) map.options.maxZoom = MAX_MAP_ZOOM;
      if (map.options) map.options.maxZoom = MAX_MAP_ZOOM;
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Could not extend map zoom limit:`, error);
    }
    try {
      if (typeof map.eachLayer === 'function') {
        map.eachLayer(layer => {
          if (!isRasterTileLayer(layer) || !layer.options) return;
          const layerMax = Number(layer.options.maxZoom);
          if (Number.isFinite(layerMax) && layerMax < MAX_MAP_ZOOM) {
            // Keep requesting the last available tile level, then let Leaflet
            // enlarge it instead of requesting non-existent high-zoom tiles.
            if (layer.options.maxNativeZoom == null) layer.options.maxNativeZoom = layerMax;
            layer.options.maxZoom = MAX_MAP_ZOOM;
            try { layer.redraw?.(); } catch (_) {}
          }
        });
      }
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Could not extend raster layer zoom limits:`, error);
    }
    return true;
  }

  function radarLayerHints(layer) {
    const values = [];
    const opts = layer?.options || {};
    for (const key of ['name','title','layerName','layer','type','kind','id','attribution','className','url']) {
      try {
        const value = opts[key];
        if (typeof value === 'string' || typeof value === 'number') values.push(String(value));
      } catch (_) {}
    }
    for (const value of [layer?._url, layer?.url, layer?.feature?.properties?.name,
      layer?.feature?.properties?.type, layer?.feature?.properties?.class]) {
      if (typeof value === 'string') values.push(value);
    }
    // Some GeoJSON FeatureGroups expose a descriptive name only on children.
    try {
      const children = typeof layer?.getLayers === 'function' ? layer.getLayers() : [];
      for (const child of children.slice(0, 24)) {
        const p = child?.feature?.properties || {};
        for (const key of ['name','type','class','highway','building','place','railway','landuse']) {
          if (typeof p[key] === 'string') values.push(p[key]);
        }
      }
    } catch (_) {}
    return values.join(' ').toLowerCase();
  }

  function isClearlyNonAviationLayer(layer) {
    // Do not classify raster basemap tiles here: individual roads/POIs inside
    // a raster cannot be separated reliably. Those are handled by the
    // geographic-background switch below.
    if (!layer || isRasterTileLayer(layer)) return false;
    if (layer.options?.className && String(layer.options.className).startsWith('gaf')) return false;
    const hints = radarLayerHints(layer);
    if (!hints) return false;
    const aviation = /aeronaut|airport|airfield|airspace|runway|taxiway|navaid|\bvor\b|\bndb\b|\bils\b|waypoint|\bfix\b|gate|geofs|aircraft|player|traffic|radar/.test(hints);
    if (aviation) return false;
    const nonAviation = /road|highway|street|building|\bpoi\b|place|settlement|\bcity\b|\btown\b|village|railway|\brail\b|landuse|landcover|boundary|administrative|waterway|shop|school|hospital|restaurant|park|leisure/.test(hints);
    if (!nonAviation) return false;
    // Only hide independently-rendered vector/group layers, never arbitrary
    // map objects that merely happen to carry a descriptive string.
    return !!(layer.feature || layer._path || typeof layer.getLatLng === 'function' ||
      typeof layer.getLatLngs === 'function' || typeof layer.getLayers === 'function' ||
      typeof layer.eachLayer === 'function');
  }

  function refreshRadarLayerRegistry(map) {
    if (state.radarThemeMap !== map) {
      state.radarThemeMap = map;
      state.radarTilePane = null;
      state.radarBaseTileLayers = new Map();
      state.radarNonAviationLayers = new Map();
      state.radarTilePaneOriginalFilter = '';
      state.radarContainerOriginalBackground = '';
    }
    if (typeof map.eachLayer !== 'function') return;
    map.eachLayer((layer) => {
      if (!layer) return;
      if (state.airportOverlay && Object.values(state.airportOverlay.groups || {}).includes(layer)) return;
      if (isRasterTileLayer(layer)) {
        if (!state.radarBaseTileLayers.has(layer)) state.radarBaseTileLayers.set(layer, true);
      } else if (isClearlyNonAviationLayer(layer)) {
        if (!state.radarNonAviationLayers.has(layer)) state.radarNonAviationLayers.set(layer, true);
      }
    });
  }

  function setTrackedMapLayers(map, registry, hide) {
    let changed = 0;
    for (const [layer, originallyVisible] of registry.entries()) {
      if (!originallyVisible) continue;
      const isOnMap = typeof map.hasLayer === 'function' ? map.hasLayer(layer) : true;
      if (hide && isOnMap) {
        try { map.removeLayer(layer); changed++; } catch (_) {}
      } else if (!hide && !isOnMap) {
        try { map.addLayer(layer); changed++; } catch (_) {}
      }
    }
    return changed;
  }

  function updateRadarThemeStatus() {
    const node = qs('#gaf20-theme-status');
    if (!node) return;
    const tileCount = state.radarBaseTileLayers.size;
    const vectorCount = state.radarNonAviationLayers.size;
    const parts = [state.radarDarkTheme ? 'Dark high-contrast style on' : 'Original map colours'];
    parts.push(state.radarHideBackground ? `geographic tiles hidden (${tileCount})` : `${tileCount} background tile layer(s)`);
    parts.push(state.radarHideNonAviation ? `${vectorCount} non-aviation overlay(s) filtered` : `${vectorCount} identifiable non-aviation overlay(s)`);
    node.textContent = parts.join(' · ');
    node.dataset.kind = 'ok';
    if (tileCount > 0) {
      node.title = 'The GeoFS background is raster imagery. Roads, place names and other details baked into the same tiles cannot be individually separated. Hide geographic background removes the complete raster tile layer set; independently rendered GeoFS aviation overlays and markers remain.';
    } else {
      node.title = 'No Leaflet raster tile layers were detected yet.';
    }
  }

  function applyRadarMapStyle(forceScan = false) {
    const map = findGeoFSLeafletMap(forceScan);
    if (!map) {
      const status = qs('#gaf20-theme-status');
      if (status) { status.textContent = 'Waiting for the GeoFS map layer…'; status.dataset.kind = 'wait'; }
      return false;
    }
    refreshRadarLayerRegistry(map);
    enableDeepMapZoom(map);
    const container = typeof map.getContainer === 'function' ? map.getContainer() : map._container;
    const tilePane = typeof map.getPanes === 'function' ? map.getPanes()?.tilePane : container?.querySelector?.('.leaflet-tile-pane');
    if (tilePane) {
      if (state.radarTilePane !== tilePane) {
        state.radarTilePane = tilePane;
        state.radarTilePaneOriginalFilter = tilePane.style.filter || '';
      }
      tilePane.style.filter = state.radarDarkTheme ? RADAR_TILE_FILTER : state.radarTilePaneOriginalFilter;
    }
    if (container) {
      if (state.radarDarkTheme) {
        container.style.backgroundColor = '#071321';
      } else {
        container.style.backgroundColor = state.radarContainerOriginalBackground;
      }
      container.classList.toggle('gaf41-radar-dark', state.radarDarkTheme);
    }
    setTrackedMapLayers(map, state.radarBaseTileLayers, state.radarHideBackground);
    setTrackedMapLayers(map, state.radarNonAviationLayers, state.radarHideNonAviation);
    updateRadarThemeStatus();
    return true;
  }

  function initializeRadarMapStyle() {
    let attempts = 0;
    const tryApply = () => {
      attempts++;
      if (applyRadarMapStyle(true) || attempts >= 8 || state.stopped) {
        if (state.radarThemeTimer) window.clearInterval(state.radarThemeTimer);
        state.radarThemeTimer = null;
      }
    };
    tryApply();
    if (!state.radarThemeMap && !state.radarThemeTimer) {
      state.radarThemeTimer = window.setInterval(tryApply, 1500);
    }
  }

  function parseLastCoordinates(g, mp) {
    // Read the current center on every poll so the ATC station follows
    // the map whenever the user pans it.
    const leafletMap = findGeoFSLeafletMap();
    if (leafletMap) {
      try {
        const center = leafletMap.getCenter();
        const lat = Number(center?.lat);
        const lon = Number(center?.lng);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
          state.lastMapCenter = { lat, lon };
          return [lat, lon, 0, 0, 0, 0];
        }
      } catch (_) { /* try alternative coordinates */ }
    }

    // Some builds expose an explicit location; do not use generic initial
    // _options.lat/_options.lon values because they do not follow map panning.
    const location = g?.map?._options?.location;
    if (Array.isArray(location) && location.length >= 2) {
      const lat = Number(location[0]);
      const lon = Number(location[1]);
      const alt = Number(location[2] ?? 0);
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        state.lastMapCenter = { lat, lon };
        return [lat, lon, Number.isFinite(alt) ? alt : 0, 0, 0, 0];
      }
    }

    const raw = mp?.lastJoinedCoordinates;
    if (Array.isArray(raw) && raw.length >= 2) {
      const values = raw.slice(0, 6).map(Number);
      if (Number.isFinite(values[0]) && Number.isFinite(values[1]) && Math.abs(values[0]) <= 90 && Math.abs(values[1]) <= 180) {
        while (values.length < 6) values.push(0);
        state.lastMapCenter = { lat: values[0], lon: values[1] };
        return values;
      }
    }
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length >= 2) {
          const values = parsed.slice(0, 6).map(Number);
          if (Number.isFinite(values[0]) && Number.isFinite(values[1]) && Math.abs(values[0]) <= 90 && Math.abs(values[1]) <= 180) {
            while (values.length < 6) values.push(0);
            state.lastMapCenter = { lat: values[0], lon: values[1] };
            return values;
          }
        }
      } catch (_) {
        const values = raw.split(/[;, ]+/).map(Number).filter(Number.isFinite);
        if (values.length >= 2 && Math.abs(values[0]) <= 90 && Math.abs(values[1]) <= 180) {
          while (values.length < 6) values.push(0);
          state.lastMapCenter = { lat: values[0], lon: values[1] };
          return values.slice(0, 6);
        }
      }
    }

    const detail = state.lastMapScanVisited
      ? ` Leaflet instance not found after scanning ${state.lastMapScanVisited} objects.`
      : ' Leaflet instance has not been found yet.';
    throw new Error(`Live Map center unavailable.${detail}`);
  }

  // RBL (Range & Bearing Line): click two map points or snap to nearby aircraft.
  // Magnetic conversion uses WMM2025 declination; if the service is unavailable,
  // a manual local variation can be entered (east positive, west negative).
  function setRblStatus(message, kind = 'wait') {
    const node = qs('#gaf20-rbl-status');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function sphericalMidpoint(a, b) {
    const rad = Math.PI / 180;
    const lat1 = a.lat * rad, lon1 = a.lon * rad;
    const lat2 = b.lat * rad, lon2 = b.lon * rad;
    const bx = Math.cos(lat2) * Math.cos(lon2 - lon1);
    const by = Math.cos(lat2) * Math.sin(lon2 - lon1);
    const lat3 = Math.atan2(
      Math.sin(lat1) + Math.sin(lat2),
      Math.sqrt((Math.cos(lat1) + bx) ** 2 + by ** 2)
    );
    const lon3 = lon1 + Math.atan2(by, Math.cos(lat1) + bx);
    return { lat: lat3 / rad, lon: ((lon3 / rad + 540) % 360) - 180 };
  }

  async function getWmmDeclination(lat, lon) {
    const date = new Date().toISOString().slice(0, 10);
    const key = `${date}:${lat.toFixed(2)}:${lon.toFixed(2)}`;
    const cached = state.rblDeclinationCache.get(key);
    if (cached && Date.now() - cached.at < 6 * 60 * 60 * 1000) return cached.value;
    const url = `https://randomapi.dev/api/magnetic-declination?lat=${encodeURIComponent(lat.toFixed(5))}&lng=${encodeURIComponent(lon.toFixed(5))}&date=${date}`;
    const response = await fetch(url, {
      method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-cache',
      headers: { 'Accept': 'application/json' }
    });
    if (!response.ok) throw new Error(`WMM service HTTP ${response.status}`);
    const payload = await response.json();
    const value = Number(payload?.data?.declinationDegrees ?? payload?.declinationDegrees);
    if (!Number.isFinite(value) || Math.abs(value) > 180) throw new Error('WMM service returned an invalid declination.');
    state.rblDeclinationCache.set(key, { value, at: Date.now() });
    return value;
  }

  function removeRblLayer() {
    if (state.rblLayer && state.rblMap) {
      try { state.rblLayer.clearLayers?.(); } catch (_) {}
      try { state.rblMap.removeLayer(state.rblLayer); } catch (_) {}
    }
    state.rblLayer = null;
    state.rblMidLabelMarker = null;
  }

  function rblPointLabel(point, fallback) {
    return point?.label ? clean(point.label) : fallback;
  }

  function makeRblMidIcon(L, text) {
    return L.divIcon({
      className: 'gaf42-rbl-label-icon',
      html: `<span class="gaf42-rbl-label">${airportEscapeHtml(text)}</span>`,
      iconSize: [154, 22], iconAnchor: [77, 11]
    });
  }

  function updateRblMidLabel(text) {
    if (state.rblMidLabelMarker?.setIcon) {
      const L = window.L || window.leaflet;
      if (L) state.rblMidLabelMarker.setIcon(makeRblMidIcon(L, text));
    }
  }

  function renderRblMeasurement() {
    const map = state.rblMap || findGeoFSLeafletMap();
    const L = window.L || window.leaflet;
    if (!map || !L || !state.rblPointA || !state.rblPointB) {
      removeRblLayer();
      return;
    }
    const a = state.rblPointA;
    const b = state.rblPointB;
    const range = haversineNm(a.lat, a.lon, b.lat, b.lon);
    const trueBearing = initialBearingDegrees(a.lat, a.lon, b.lat, b.lon);
    const mid = sphericalMidpoint(a, b);
    const rangeNode = qs('#gaf20-rbl-range');
    const trueNode = qs('#gaf20-rbl-true');
    const magNode = qs('#gaf20-rbl-magnetic');
    if (rangeNode) rangeNode.textContent = `${range.toFixed(2)} NM`;
    if (trueNode) trueNode.textContent = trueBearing == null ? '—' : `${String(Math.round(trueBearing)).padStart(3, '0')}° T`;
    if (magNode) magNode.textContent = '…';

    const token = ++state.rblRenderToken;
    removeRblLayer();
    state.rblLayer = L.layerGroup().addTo(map);
    L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {
      color: '#62d8ff', weight: 2.5, opacity: 0.95, dashArray: '8 5',
      interactive: false
    }).addTo(state.rblLayer);

    const addRblPoint = (point, label, colour) => {
      const icon = L.divIcon({
        className: 'gaf42-rbl-point-icon',
        html: `<span class="gaf42-rbl-point" style="--rbl-point:${colour}">${label}</span>`,
        iconSize: [22, 22], iconAnchor: [11, 11]
      });
      L.marker([point.lat, point.lon], { icon, interactive: false, keyboard: false, zIndexOffset: 1200 })
        .addTo(state.rblLayer);
    };
    addRblPoint(a, 'A', '#54d7ff');
    addRblPoint(b, 'B', '#ffd166');

    const trueText = trueBearing == null ? '—° T' : `${String(Math.round(trueBearing)).padStart(3, '0')}° T`;
    state.rblMidLabelMarker = L.marker([mid.lat, mid.lon], {
      icon: makeRblMidIcon(L, `${range.toFixed(2)} NM · ${trueText}`),
      interactive: false, keyboard: false, zIndexOffset: 1201
    }).addTo(state.rblLayer);

    if (trueBearing == null) {
      if (magNode) magNode.textContent = '—';
      setRblStatus('The selected points are coincident or too close to determine a bearing.', 'warn');
      return;
    }

    const manualNode = qs('#gaf20-rbl-variation');
    const manualText = clean(manualNode?.value || '');
    if (manualText) {
      const variation = Number(manualText);
      if (Number.isFinite(variation) && variation >= -180 && variation <= 180 && trueBearing != null) {
        const magneticBearing = normalizeHeading(trueBearing - variation);
        if (magNode) magNode.textContent = `${String(Math.round(magneticBearing)).padStart(3, '0')}° M`;
        updateRblMidLabel(`${range.toFixed(2)} NM · ${String(Math.round(magneticBearing)).padStart(3, '0')}° M`);
        setRblStatus(`Manual magnetic variation ${variation > 0 ? '+' : ''}${variation.toFixed(1)}° (east positive).`, 'ok');
        return;
      }
      if (magNode) magNode.textContent = '—';
      setRblStatus('Invalid manual variation. Enter a value from −180° to +180°.', 'error');
      return;
    }

    setRblStatus('Calculating magnetic bearing with WMM2025…', 'wait');
    getWmmDeclination(mid.lat, mid.lon).then((declination) => {
      if (token !== state.rblRenderToken) return;
      if (trueBearing == null) return;
      const magneticBearing = normalizeHeading(trueBearing - declination);
      if (magNode) magNode.textContent = `${String(Math.round(magneticBearing)).padStart(3, '0')}° M`;
      updateRblMidLabel(`${range.toFixed(2)} NM · ${String(Math.round(magneticBearing)).padStart(3, '0')}° M`);
      setRblStatus(`WMM2025 declination ${declination > 0 ? '+' : ''}${declination.toFixed(2)}° (east positive).`, 'ok');
    }).catch((error) => {
      if (token !== state.rblRenderToken) return;
      if (magNode) magNode.textContent = '—';
      setRblStatus(`Magnetic variation unavailable (${clean(error?.message || error)}). Enter local variation below. True bearing remains available.`, 'warn');
    });
  }

  function nearestRblPlayer(latlng, map) {
    const packets = Array.isArray(state.latestPlayerPackets) ? state.latestPlayerPackets : [];
    let best = null;
    let bestPixels = 22;
    const L = window.L || window.leaflet;
    for (const raw of packets) {
      if (!raw || raw.id == null || String(raw.id) === String(state.mp?.myId ?? '')) continue;
      const id = String(raw.id);
      const user = state.mp?.users?.[id] || null;
      const data = getUserRawData(raw, user, state.latestPlayersReceivedAt, state.latestPlayersRevision);
      if (!data) continue;
      let point;
      try { point = map.latLngToContainerPoint([data.lat, data.lon]); } catch (_) { continue; }
      let clickPoint;
      try { clickPoint = map.latLngToContainerPoint(latlng); } catch (_) { continue; }
      const distance = Math.hypot(point.x - clickPoint.x, point.y - clickPoint.y);
      if (distance <= bestPixels) {
        bestPixels = distance;
        best = { lat: data.lat, lon: data.lon, label: data.callsign, playerId: id, source: 'aircraft' };
      }
    }
    return best;
  }

  function refreshTrackedRblAircraftPoints() {
    const packets = Array.isArray(state.latestPlayerPackets) ? state.latestPlayerPackets : [];
    if (!packets.length) return;
    const byId = new Map(packets.filter(packet => packet?.id != null).map(packet => [String(packet.id), packet]));
    let changed = false;
    for (const point of [state.rblPointA, state.rblPointB]) {
      if (!point?.playerId) continue;
      const raw = byId.get(String(point.playerId));
      if (!raw) continue;
      const user = state.mp?.users?.[String(point.playerId)] || null;
      const data = getUserRawData(raw, user, state.latestPlayersReceivedAt, state.latestPlayersRevision);
      if (!data) continue;
      const movedNm = haversineNm(point.lat, point.lon, data.lat, data.lon);
      if (movedNm > 0.001) {
        point.lat = data.lat;
        point.lon = data.lon;
        point.label = data.callsign || point.label;
        changed = true;
      }
    }
    if (changed) {
      for (const [id, point] of [['gaf20-rbl-a', state.rblPointA], ['gaf20-rbl-b', state.rblPointB]]) {
        const node = qs(`#${id}`);
        if (node && point) node.textContent = `${id.endsWith('-a') ? 'A' : 'B'}: ${rblPointLabel(point, '—')}`;
      }
      if (state.rblPointA && state.rblPointB) renderRblMeasurement();
    }
  }

  function setRblPickTarget(target) {
    state.rblPickTarget = target;
    const aButton = qs('#gaf20-rbl-set-a');
    const bButton = qs('#gaf20-rbl-set-b');
    if (aButton) aButton.dataset.active = target === 'A' ? 'true' : 'false';
    if (bButton) bButton.dataset.active = target === 'B' ? 'true' : 'false';
    setRblStatus(target
      ? `Click the map to set point ${target}. Click near an aircraft to snap to its position.`
      : 'Select SET A or SET B, then click the map.', 'wait');
  }

  function clearRblMeasurement() {
    state.rblPointA = null;
    state.rblPointB = null;
    state.rblRenderToken++;
    setRblPickTarget(null);
    removeRblLayer();
    for (const [id, value] of [['gaf20-rbl-range', '—'], ['gaf20-rbl-true', '—'], ['gaf20-rbl-magnetic', '—'], ['gaf20-rbl-a', 'A: not set'], ['gaf20-rbl-b', 'B: not set']]) {
      const node = qs(`#${id}`);
      if (node) node.textContent = value;
    }
    setRblStatus('Select SET A or SET B, then click the map.');
  }

  function handleRblMapClick(event) {
    if (!state.rblPickTarget || !state.rblMap) return;
    const target = event.target;
    if (target?.closest?.('#gaf20-root, .leaflet-control')) return;
    const map = state.rblMap;
    let latlng = null;
    try {
      if (typeof map.mouseEventToLatLng === 'function') latlng = map.mouseEventToLatLng(event);
      if (!latlng) {
        const rect = map.getContainer().getBoundingClientRect();
        const L = window.L || window.leaflet;
        const point = L?.point ? L.point(event.clientX - rect.left, event.clientY - rect.top) : [event.clientX - rect.left, event.clientY - rect.top];
        latlng = map.containerPointToLatLng(point);
      }
    } catch (error) {
      setRblStatus(`Unable to read map coordinates: ${clean(error?.message || error)}`, 'error');
      return;
    }
    if (!latlng || !Number.isFinite(Number(latlng.lat)) || !Number.isFinite(Number(latlng.lng))) return;

    // While selecting a point, consume the click so GeoFS does not trigger Fly There.
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === 'function') event.stopImmediatePropagation();

    const snapped = nearestRblPlayer(latlng, map);
    const point = snapped || {
      lat: Number(latlng.lat), lon: Number(latlng.lng),
      label: `${Number(latlng.lat).toFixed(4)}, ${Number(latlng.lng).toFixed(4)}`,
      playerId: null, source: 'map point'
    };
    if (state.rblPickTarget === 'A') state.rblPointA = point;
    else state.rblPointB = point;
    const selected = state.rblPickTarget;
    setRblPickTarget(null);
    setRblStatus(`Point ${selected}: ${rblPointLabel(point, selected)}${snapped ? ' · aircraft snap' : ' · map position'}`, 'ok');
    if (state.rblPointA && state.rblPointB) renderRblMeasurement();
    else {
      removeRblLayer();
      const pointNode = qs(`#gaf20-rbl-${selected.toLowerCase()}`);
      if (pointNode) pointNode.textContent = rblPointLabel(point, `Point ${selected}`);
    }
  }

  function initializeRblTool(attempt = 0) {
    const map = findGeoFSLeafletMap();
    if (!map || typeof map.getContainer !== 'function') {
      if (attempt < 20 && !state.stopped) {
        if (state.rblInitTimer) window.clearTimeout(state.rblInitTimer);
        state.rblInitTimer = window.setTimeout(() => initializeRblTool(attempt + 1), 1500);
      } else setRblStatus('GeoFS map is not available for RBL selection.', 'error');
      return false;
    }
    if (state.rblMapContainer && state.rblMapClickHandler) {
      state.rblMapContainer.removeEventListener('click', state.rblMapClickHandler, true);
    }
    state.rblMap = map;
    state.rblMapContainer = map.getContainer();
    state.rblMapClickHandler = (event) => handleRblMapClick(event);
    state.rblMapContainer.addEventListener('click', state.rblMapClickHandler, true);
    setRblStatus('Select SET A or SET B, then click the map. Click near a player to snap to it.', 'ok');
    return true;
  }

  function cleanupRblTool() {
    if (state.rblInitTimer) window.clearTimeout(state.rblInitTimer);
    state.rblInitTimer = null;
    if (state.rblMapContainer && state.rblMapClickHandler) {
      state.rblMapContainer.removeEventListener('click', state.rblMapClickHandler, true);
    }
    state.rblMapClickHandler = null;
    state.rblMapContainer = null;
    removeRblLayer();
  }

  // Airport surface charts (runways, named taxiways and gates).
  // Airport surface charts (runways, named taxiways and gates).
  // Geometry is loaded on demand by ICAO; chart source and MIT attribution are
  // shown in the panel. Rendering is performed on the existing GeoFS Leaflet map.
  const airportEscapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  function validAirportPoint(point) {
    const lat = Number(point?.lat);
    const lon = Number(point?.lon);
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }

  function normalizeAirportPoint(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw.position || raw.location || raw.point || raw;
    const point = {
      lat: Number(candidate?.lat ?? candidate?.latitude),
      lon: Number(candidate?.lon ?? candidate?.lng ?? candidate?.longitude)
    };
    return validAirportPoint(point) ? point : null;
  }

  function collectAirportHoldingPoints(data) {
    const candidates = [];
    const sourceArrays = [
      data?.holding_points, data?.holdingPoints, data?.hold_points,
      data?.holdPoints, data?.hold_short_points, data?.holdShortPoints,
      data?.runway_hold_positions, data?.runwayHoldPositions,
      data?.taxi_network?.holding_points, data?.taxi_network?.hold_points
    ];
    for (const list of sourceArrays) if (Array.isArray(list)) candidates.push(...list);

    const nodes = data?.taxi_network?.nodes;
    if (nodes && typeof nodes === 'object') {
      for (const node of Object.values(nodes)) {
        if (!node || typeof node !== 'object') continue;
        const hints = [node.type, node.kind, node.role, node.class, node.name, node.ident,
          node.hold_type, node.marking].filter(Boolean).join(' ').toLowerCase();
        if (node.is_holding_point || node.holding_point || node.hold_short || node.holdShort
          || /holding[ _-]?point|hold[ _-]?short|runway[ _-]?hold/.test(hints)) candidates.push(node);
      }
    }

    const unique = new Map();
    for (const raw of candidates) {
      const point = normalizeAirportPoint(raw);
      if (!point) continue;
      const key = `${point.lat.toFixed(6)},${point.lon.toFixed(6)}`;
      if (!unique.has(key)) {
        const label = clean(raw?.ident || raw?.name || raw?.id || raw?.runway || 'HOLD');
        const detail = clean(raw?.name || raw?.ident || raw?.runway || 'Holding point');
        unique.set(key, { ...point, label: label.toUpperCase(), detail });
      }
    }
    return [...unique.values()];
  }

  function airportChartUrls(icao) {
    const file = `${encodeURIComponent(icao)}.json`;
    return AIRPORT_CHARTS_BASE_URLS.map(base => `${base}/${file}`);
  }

  function validateAirportChart(data) {
    if (!data || !data.airport || !Array.isArray(data.runways)
      || !Array.isArray(data.pavements) || !data.taxi_network
      || typeof data.taxi_network !== 'object') {
      throw new Error('Unrecognized airport-chart format.');
    }
    if (!Array.isArray(data.taxi_network.edges)
      || !data.taxi_network.nodes || typeof data.taxi_network.nodes !== 'object') {
      throw new Error('Airport chart contains incomplete taxiway-network data.');
    }
    if (!Array.isArray(data.gates)) data.gates = [];
    return data;
  }

  async function fetchAirportChart(icao) {
    if (state.airportChartCache.has(icao)) {
      const cached = state.airportChartCache.get(icao);
      if (cached) return cached;
      throw new Error(`No airport diagram available for ${icao}.`);
    }

    // jsDelivr can return HTTP 403 for an otherwise public repository file
    // (edge/CDN policy or transient protection). Retry the exact same public
    // chart through GitHub's raw host before reporting failure.
    const failures = [];
    let saw404 = false;
    for (const url of airportChartUrls(icao)) {
      try {
        const response = await fetch(url, {
          method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-cache',
          headers: { 'Accept': 'application/json, text/plain, */*' }
        });
        if (!response.ok) {
          if (response.status === 404) saw404 = true;
          failures.push(`${new URL(url).hostname}: HTTP ${response.status}`);
          continue;
        }
        const data = validateAirportChart(await response.json());
        data.__source = new URL(url).hostname;
        state.airportChartCache.set(icao, data);
        console.info(`[GeoFS ATC Desk ${VERSION}] ${icao} chart loaded from ${data.__source}.`);
        return data;
      } catch (error) {
        failures.push(`${new URL(url).hostname}: ${clean(error?.message || error)}`);
      }
    }

    if (saw404 && failures.every(item => item.includes('HTTP 404'))) {
      throw new Error(`No airport diagram available for ${icao}.`);
    }
    throw new Error(`Failed to download the ${icao} chart. Attempts: ${failures.join(' · ') || 'no response'}`);
  }

  function removeAirportOverlay() {
    const overlay = state.airportOverlay;
    if (!overlay) return;
    try {
      if (overlay.layoutHandler && typeof overlay.map.off === 'function') {
        overlay.map.off('zoomend moveend resize', overlay.layoutHandler);
      }
      for (const group of Object.values(overlay.groups || {})) {
        try { group.clearLayers?.(); } catch (_) {}
        try { overlay.map.removeLayer(group); } catch (_) {}
      }
    } catch (_) {}
    state.airportOverlay = null;
  }

  function setAirportLayerVisibility(key, visible) {
    state.airportLayersVisible[key] = !!visible;
    const overlay = state.airportOverlay;
    if (!overlay || !overlay.groups[key]) return;
    const group = overlay.groups[key];
    try {
      if (visible && !overlay.map.hasLayer(group)) group.addTo(overlay.map);
      else if (!visible && overlay.map.hasLayer(group)) overlay.map.removeLayer(group);
      updateAirportLabelLayout(overlay);
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Unable to update airport layer ${key}:`, error);
    }
  }

  // Keep the airport surface layers in dedicated Leaflet panes. The z-index
  // values deliberately enforce: player markers > runway surfaces > taxiways.
  const AIRPORT_PANES = {
    pavements: 'gaf47-airport-pavements',
    taxiways: 'gaf47-airport-taxiways',
    extended: 'gaf47-airport-extended',
    runways: 'gaf47-airport-runways',
    labels: 'gaf47-airport-labels'
  };

  function ensureAirportPanes(map) {
    if (!map || typeof map.createPane !== 'function' || typeof map.getPanes !== 'function') {
      throw new Error('Leaflet pane API unavailable: cannot enforce airport/player layer order.');
    }
    const panes = map.getPanes();
    const definitions = [
      [AIRPORT_PANES.pavements, 410, 'none'],
      [AIRPORT_PANES.taxiways, 420, 'none'],
      [AIRPORT_PANES.extended, 430, 'none'],
      [AIRPORT_PANES.runways, 440, 'none'],
      [AIRPORT_PANES.labels, 580, 'auto']
    ];
    for (const [name, zIndex, pointerEvents] of definitions) {
      const pane = panes[name] || map.createPane(name);
      if (!pane) throw new Error(`Unable to create Leaflet pane ${name}.`);
      pane.style.zIndex = String(zIndex);
      pane.style.pointerEvents = pointerEvents;
    }

    // GeoFS player icons use Leaflet's marker pane. Raise it clearly above all
    // airport geometry and airport labels while leaving tooltips/popups above.
    if (panes.markerPane) panes.markerPane.style.zIndex = '620';
    return true;
  }

  function leafletLabel(L, lat, lon, className, text, tooltipText = text) {
    const labelText = String(text ?? '');
    const isRunway = className.includes('runway');
    const isTaxiway = className.includes('taxi');
    const isHold = className.includes('hold');
    const fontSize = isRunway ? 11 : (isTaxiway ? 9 : (isHold ? 9 : 8));
    const width = Math.max(18, Math.ceil(labelText.length * fontSize * 0.64 + 10));
    const height = Math.ceil(fontSize * 1.45 + 6);
    const html = `<span class="gaf27-label-text">${airportEscapeHtml(labelText)}</span>`;
    const icon = L.divIcon({
      className: `gaf27-leaflet-icon ${className}`,
      html,
      iconSize: [width, height],
      iconAnchor: [Math.round(width / 2), Math.round(height / 2)]
    });
    const marker = L.marker([lat, lon], { pane: AIRPORT_PANES.labels, icon, keyboard: false, interactive: true, zIndexOffset: isRunway ? 1400 : (isHold ? 1350 : (isTaxiway ? 1250 : 1150)) });
    marker._gaf28Label = { lat, lon, width, height, text: labelText, className };
    if (typeof marker.bindTooltip === 'function') {
      const tooltip = document.createElement('span');
      tooltip.textContent = String(tooltipText ?? text);
      marker.bindTooltip(tooltip, { direction: 'top', sticky: true, opacity: 0.96 });
    }
    return marker;
  }

  // Label decluttering is computed in screen pixels, so it responds to zoom,
  // pan and viewport resizing instead of relying on fixed geographic distances.
  function updateAirportLabelLayout(overlay = state.airportOverlay) {
    if (!overlay || !overlay.map || !Array.isArray(overlay.labels)) return;
    const map = overlay.map;
    const zoom = Number(map.getZoom?.() ?? 0);
    const mapSize = map.getSize?.();
    if (!mapSize || typeof map.latLngToContainerPoint !== 'function') return;

    // End designators are always retained. Taxiway labels appear at medium
    // airport zoom; gates and all remaining labels are released at close zoom.
    const minZoomByLayer = { runways: 10, holdingPoints: 13, taxiways: 13, gates: 15 };
    const priority = { runways: 400, holdingPoints: 300, taxiways: 200, gates: 100 };
    const ranked = overlay.labels.slice().sort((a, b) => {
      const diff = priority[b.layerKey] - priority[a.layerKey];
      return diff || a.info.text.length - b.info.text.length;
    });

    const cellSize = 28;
    const gap = zoom >= 17 ? 0 : (zoom >= 15 ? 1 : 3);
    const releaseAllLabels = zoom >= 17.5;
    const grid = new Map();
    let visible = 0;
    const visibleByLayer = { runways: 0, taxiways: 0, gates: 0, holdingPoints: 0 };
    const cellKeysFor = (rect) => {
      const keys = [];
      const left = Math.floor(rect.left / cellSize);
      const right = Math.floor(rect.right / cellSize);
      const top = Math.floor(rect.top / cellSize);
      const bottom = Math.floor(rect.bottom / cellSize);
      for (let x = left; x <= right; x++) {
        for (let y = top; y <= bottom; y++) keys.push(`${x},${y}`);
      }
      return keys;
    };
    const overlaps = (a, b) => !(a.right + gap <= b.left || a.left >= b.right + gap || a.bottom + gap <= b.top || a.top >= b.bottom + gap);

    for (const entry of ranked) {
      const group = overlay.groups[entry.layerKey];
      const groupIsOn = !!state.airportLayersVisible[entry.layerKey] && !!group && map.hasLayer(group);
      let show = groupIsOn && zoom >= (minZoomByLayer[entry.layerKey] ?? 12);
      let rect = null;

      if (show) {
        const point = map.latLngToContainerPoint([entry.info.lat, entry.info.lon]);
        const halfW = entry.info.width / 2;
        const halfH = entry.info.height / 2;
        rect = { left: point.x - halfW, right: point.x + halfW, top: point.y - halfH, bottom: point.y + halfH };
        if (rect.right < 0 || rect.bottom < 0 || rect.left > mapSize.x || rect.top > mapSize.y) show = false;
      }

      // Runway end numbers must not disappear behind a collision filter. At
      // close airport zoom, every gate and taxiway label is shown as requested.
      const mustKeep = entry.layerKey === 'runways' || entry.layerKey === 'holdingPoints' || releaseAllLabels;
      if (show && rect && !mustKeep) {
        const candidates = new Set();
        for (const key of cellKeysFor(rect)) {
          const bucket = grid.get(key);
          if (bucket) for (const accepted of bucket) candidates.add(accepted);
        }
        for (const accepted of candidates) {
          if (overlaps(rect, accepted.rect)) { show = false; break; }
        }
      }

      const iconElement = entry.marker.getElement?.() || entry.marker._icon;
      if (iconElement) {
        iconElement.style.display = show ? '' : 'none';
        iconElement.style.pointerEvents = show ? 'auto' : 'none';
      }
      entry.marker._gaf28Visible = show;

      if (show && rect) {
        if (!mustKeep) {
          const item = { rect };
          for (const key of cellKeysFor(rect)) {
            if (!grid.has(key)) grid.set(key, []);
            grid.get(key).push(item);
          }
        }
        visible++;
        if (visibleByLayer[entry.layerKey] != null) visibleByLayer[entry.layerKey]++;
      }
    }

    overlay.layoutStats = { visible, total: overlay.labels.length, zoom, visibleByLayer };
    const status = qs('#gaf20-airport-status');
    if (status && state.airportOverlay === overlay) {
      const airportName = clean(overlay.data.airport.name || overlay.data.airport.icao || overlay.icao);
      const counts = overlay.counts || {};
      status.textContent = `${overlay.icao} · ${airportName} — ${counts.runways || 0} runway ends · ${counts.pavements || 0} paved areas · ${counts.taxiways || 0} taxiways · ${counts.gates || 0} gates · ${counts.holdingPoints || 0} hold points · labels ${visible}/${overlay.labels.length} (zoom ${zoom.toFixed(1)})`;
    }
  }

  function zoomAirportMap(step) {
    const map = state.airportOverlay?.map || findGeoFSLeafletMap();
    if (!map) return;
    enableDeepMapZoom(map);
    const current = Number(map.getZoom?.() ?? 14);
    const target = Math.max(2, Math.min(MAX_MAP_ZOOM, current + Number(step || 0)));
    try { map.setZoom(target, { animate: false }); }
    catch (_) { try { map.setZoom(target); } catch (error) { console.warn('Airport map zoom failed:', error); } }
  }

  function fitAirportMap() {
    const overlay = state.airportOverlay;
    if (!overlay?.map || !overlay.bounds?.length) return;
    const L = window.L || window.leaflet;
    if (!L?.latLngBounds) return;
    enableDeepMapZoom(overlay.map);
    try {
      overlay.map.fitBounds(L.latLngBounds(overlay.bounds), {
        padding: [36, 36], maxZoom: 19, animate: false
      });
      requestAnimationFrame(() => updateAirportLabelLayout(overlay));
    } catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Could not fit airport chart:`, error);
    }
  }

  function buildAirportOverlay(data, icao) {
    const map = findGeoFSLeafletMap(true);
    const L = window.L || window.leaflet;
    if (!map || typeof map.addLayer !== 'function' || typeof map.fitBounds !== 'function') {
      throw new Error('GeoFS Leaflet map unavailable: cannot draw the airport chart.');
    }
    if (!L || typeof L.layerGroup !== 'function' || typeof L.polyline !== 'function' || typeof L.marker !== 'function' || typeof L.divIcon !== 'function') {
      throw new Error('Leaflet API is incomplete: cannot create airport layers.');
    }

    removeAirportOverlay();
    enableDeepMapZoom(map);
    ensureAirportPanes(map);
    const groups = {
      pavements: L.layerGroup(),
      runways: L.layerGroup(),
      taxiways: L.layerGroup(),
      gates: L.layerGroup(),
      holdingPoints: L.layerGroup(),
      extendedCenterlines: L.layerGroup()
    };
    const boundsPoints = [];
    const labels = [];
    const addLabel = (layerKey, lat, lon, className, text, tooltipText = text) => {
      const marker = leafletLabel(L, lat, lon, className, text, tooltipText);
      marker.addTo(groups[layerKey]);
      labels.push({ layerKey, marker, info: marker._gaf28Label });
      return marker;
    };
    const addPoint = (point) => {
      if (!validAirportPoint(point)) return false;
      boundsPoints.push([Number(point.lat), Number(point.lon)]);
      return true;
    };
    let runwayEndCount = 0;
    let taxiwayEdgeCount = 0;
    let gateCount = 0;
    let pavementCount = 0;
    const holdingPoints = collectAirportHoldingPoints(data);

    // Draw chart pavement polygons before the runway/taxiway details. This
    // restores apron and taxiway-area separation that the raster dark filter
    // cannot provide on its own.
    for (const pavement of data.pavements || []) {
      const points = Array.isArray(pavement?.points) ? pavement.points : [];
      if (pavement?.closed === false || points.length < 3 || !points.every(validAirportPoint)) continue;
      const latLngs = points.map(point => [Number(point.lat), Number(point.lon)]);
      boundsPoints.push(...latLngs);
      const kind = clean(pavement?.kind || 'surface').toLowerCase();
      let style;
      if (kind.includes('apron')) {
        style = { color: '#f0c46b', weight: 1.8, opacity: 0.98, fillColor: '#bd8535', fillOpacity: 0.38 };
      } else if (kind.includes('taxi')) {
        style = { color: '#ffe17c', weight: 1.6, opacity: 0.98, fillColor: '#d3a83e', fillOpacity: 0.32 };
      } else if (kind.includes('runway')) {
        style = { color: '#edf4fb', weight: 1.6, opacity: 0.92, fillColor: '#3a4858', fillOpacity: 0.84 };
      } else {
        style = { color: '#b5c5d4', weight: 1.1, opacity: 0.82, fillColor: '#75899c', fillOpacity: 0.23 };
      }
      L.polygon(latLngs, { ...style, pane: AIRPORT_PANES.pavements, interactive: false, smoothFactor: 0.5 }).addTo(groups.pavements);
      pavementCount++;
    }

    // Runway surfaces are drawn to their supplied physical width, not as a
    // thin centreline. High-contrast outline, centre stripe and threshold bars
    // keep the runway distinct from apron/taxiway pavement.
    // Runway centre lines and both published runway-end designators.
    for (const runway of data.runways) {
      const ends = Array.isArray(runway?.ends) ? runway.ends : [];
      if (ends.length < 2 || !validAirportPoint(ends[0]) || !validAirportPoint(ends[1])) continue;
      const a = [Number(ends[0].lat), Number(ends[0].lon)];
      const b = [Number(ends[1].lat), Number(ends[1].lon)];
      boundsPoints.push(a, b);
      const axisBearing = initialBearingDegrees(a[0], a[1], b[0], b[1]);
      const widthRaw = Number(runway?.width_m);
      const runwayWidthM = Number.isFinite(widthRaw) && widthRaw >= 15 && widthRaw <= 120 ? widthRaw : 45;
      const halfWidthNm = runwayWidthM / 2 / 1852;
      const leftA = destinationPoint(a[0], a[1], normalizeHeading((axisBearing ?? 0) - 90), halfWidthNm);
      const rightA = destinationPoint(a[0], a[1], normalizeHeading((axisBearing ?? 0) + 90), halfWidthNm);
      const leftB = destinationPoint(b[0], b[1], normalizeHeading((axisBearing ?? 0) - 90), halfWidthNm);
      const rightB = destinationPoint(b[0], b[1], normalizeHeading((axisBearing ?? 0) + 90), halfWidthNm);
      const runwayPolygon = [[leftA.lat, leftA.lon], [leftB.lat, leftB.lon],
        [rightB.lat, rightB.lon], [rightA.lat, rightA.lon]];
      L.polygon([runwayPolygon], {
        color: '#f2f7fc', weight: 2.4, opacity: 0.98,
        fillColor: '#344454', fillOpacity: 0.96,
        lineJoin: 'round', pane: AIRPORT_PANES.runways, interactive: false, smoothFactor: 0.2
      }).addTo(groups.runways);
      L.polyline([a, b], {
        color: '#f5f8fc', weight: 1.35, opacity: 0.92, dashArray: '12 10',
        lineCap: 'round', pane: AIRPORT_PANES.runways, interactive: false
      }).addTo(groups.runways);
      for (const threshold of [[leftA, rightA], [leftB, rightB]]) {
        L.polyline([[threshold[0].lat, threshold[0].lon], [threshold[1].lat, threshold[1].lon]], {
          color: '#ffffff', weight: 2.2, opacity: 0.96, pane: AIRPORT_PANES.runways, interactive: false
        }).addTo(groups.runways);
      }
      for (const end of ends.slice(0, 2)) {
        const id = clean(end.id || '');
        if (!id || !validAirportPoint(end)) continue;
        addLabel('runways', Number(end.lat), Number(end.lon), 'gaf27-runway-label', id, `Runway ${id}`);
        runwayEndCount++;
      }
      // Extended runway centreline: 10 NM outward from each threshold.
      // Draw a tick every NM and label the 5 NM / 10 NM reference points.
      if (axisBearing != null) {
        const axisEnds = [
          { point: { lat: a[0], lon: a[1] }, outward: normalizeHeading(axisBearing + 180) },
          { point: { lat: b[0], lon: b[1] }, outward: normalizeHeading(axisBearing) }
        ];
        for (const axis of axisEnds) {
          const far = destinationPoint(axis.point.lat, axis.point.lon, axis.outward, 10);
          L.polyline([[axis.point.lat, axis.point.lon], [far.lat, far.lon]], {
            color: '#66cfff', weight: 1.6, opacity: 0.88, dashArray: '7 6',
            pane: AIRPORT_PANES.extended, interactive: false
          }).addTo(groups.extendedCenterlines);
          for (let distance = 1; distance <= 10; distance++) {
            const tick = destinationPoint(axis.point.lat, axis.point.lon, axis.outward, distance);
            const halfWidthNm = distance % 5 === 0 ? 0.11 : 0.045;
            const left = destinationPoint(tick.lat, tick.lon, normalizeHeading(axis.outward + 90), halfWidthNm);
            const right = destinationPoint(tick.lat, tick.lon, normalizeHeading(axis.outward - 90), halfWidthNm);
            L.polyline([[left.lat, left.lon], [right.lat, right.lon]], {
              color: '#8bdcff', weight: distance % 5 === 0 ? 1.8 : 1,
              opacity: distance % 5 === 0 ? 0.95 : 0.65,
              pane: AIRPORT_PANES.extended, interactive: false
            }).addTo(groups.extendedCenterlines);
            if (distance % 5 === 0) {
              const distanceIcon = L.divIcon({
                className: 'gaf42-distance-icon',
                html: `<span class="gaf42-distance-label">${distance} NM</span>`,
                iconSize: [42, 16], iconAnchor: [21, 8]
              });
              L.marker([tick.lat, tick.lon], {
                pane: AIRPORT_PANES.extended, icon: distanceIcon, interactive: false, keyboard: false, zIndexOffset: 500
              }).addTo(groups.extendedCenterlines);
            }
          }
        }
      }
    }

    // Taxiway network: draw every edge; place one name label on the longest
    // segment for each named taxiway to keep the map legible at airport scale.
    const nodes = data.taxi_network.nodes || {};
    const namedSegments = new Map();
    for (const edge of data.taxi_network.edges || []) {
      const a = nodes[edge?.n1];
      const b = nodes[edge?.n2];
      if (!validAirportPoint(a) || !validAirportPoint(b)) continue;
      const p1 = [Number(a.lat), Number(a.lon)];
      const p2 = [Number(b.lat), Number(b.lon)];
      boundsPoints.push(p1, p2);
      const name = clean(edge?.name || '');
      const isLink = !name || /^link\d*$/i.test(name);
      L.polyline([p1, p2], {
        color: '#152435', weight: isLink ? 5.2 : 6.5, opacity: 0.98,
        lineCap: 'round', lineJoin: 'round', pane: AIRPORT_PANES.taxiways, interactive: false
      }).addTo(groups.taxiways);
      L.polyline([p1, p2], {
        color: isLink ? '#e4c36e' : '#ffd66e',
        weight: isLink ? 2.5 : 3.4,
        opacity: isLink ? 0.88 : 0.99,
        lineCap: 'round', lineJoin: 'round', pane: AIRPORT_PANES.taxiways, interactive: false
      }).addTo(groups.taxiways);
      taxiwayEdgeCount++;
      if (!isLink) {
        const latMid = (p1[0] + p2[0]) / 2;
        const lonMid = (p1[1] + p2[1]) / 2;
        const dLat = (p2[0] - p1[0]) * 111320;
        const dLon = (p2[1] - p1[1]) * 111320 * Math.cos(latMid * Math.PI / 180);
        const length = Math.hypot(dLat, dLon);
        const previous = namedSegments.get(name);
        if (!previous || length > previous.length) namedSegments.set(name, { lat: latMid, lon: lonMid, length });
      }
    }
    for (const [name, segment] of namedSegments) {
      addLabel('taxiways', segment.lat, segment.lon, 'gaf27-taxi-label', name, `Taxiway ${name}`);
    }

    // Gates / stands. Display a compact label; hover shows the full source name.
    for (const gate of data.gates || []) {
      if (!validAirportPoint(gate)) continue;
      const fullName = clean(gate.name || gate.ident || gate.id || 'Gate');
      const shortName = fullName.replace(/^(gate|stand|parking)\s*/i, '').trim() || fullName;
      const label = addLabel('gates', Number(gate.lat), Number(gate.lon), 'gaf27-gate-label', shortName, fullName);
      if (gate.airline_code) {
        const title = document.createElement('span');
        title.textContent = `${fullName} · ${String(gate.airline_code).toUpperCase()}`;
        if (typeof label.unbindTooltip === 'function') label.unbindTooltip();
        if (typeof label.bindTooltip === 'function') label.bindTooltip(title, { direction: 'top', sticky: true, opacity: 0.96 });
      }
      addPoint(gate);
      gateCount++;
    }

    // Only plot hold-short locations when their coordinates are explicitly
    // supplied by the chart. No synthetic/guessed holding positions are made.
    for (const hold of holdingPoints) {
      addLabel('holdingPoints', hold.lat, hold.lon, 'gaf27-hold-label', hold.label || 'HOLD',
        hold.detail || 'Holding point');
      addPoint(hold);
    }

    for (const [key, group] of Object.entries(groups)) {
      if (state.airportLayersVisible[key]) group.addTo(map);
    }
    state.airportOverlay = {
      map, groups, icao, data, labels,
      counts: { runways: runwayEndCount, pavements: pavementCount, taxiways: namedSegments.size, gates: gateCount, holdingPoints: holdingPoints.length, extendedAxes: data.runways.reduce((sum, runway) => sum + (Array.isArray(runway?.ends) && runway.ends.length >= 2 && validAirportPoint(runway.ends[0]) && validAirportPoint(runway.ends[1]) ? 2 : 0), 0) },
      bounds: boundsPoints.slice(),
      layoutHandler: null,
      layoutStats: null
    };
    const layoutHandler = () => updateAirportLabelLayout(state.airportOverlay);
    state.airportOverlay.layoutHandler = layoutHandler;
    if (typeof map.on === 'function') map.on('zoomend moveend resize', layoutHandler);

    // Zoom to the airport surface so the newly loaded labels are immediately visible.
    if (boundsPoints.length >= 2) {
      try { map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 19, animate: false }); }
      catch (_) { /* the overlay itself is still usable if the map cannot fit bounds */ }
    } else if (validAirportPoint(data.airport)) {
      map.setView([Number(data.airport.lat), Number(data.airport.lon)], Math.max(map.getZoom?.() || 13, 13));
    }
    updateAirportLabelLayout(state.airportOverlay);
    requestAnimationFrame(() => updateAirportLabelLayout(state.airportOverlay));

    return {
      runwayEnds: runwayEndCount,
      taxiways: namedSegments.size,
      taxiwaySegments: taxiwayEdgeCount,
      gates: gateCount,
      pavements: pavementCount,
      holdingPoints: holdingPoints.length,
      extendedAxes: data.runways.reduce((sum, runway) => sum + (Array.isArray(runway?.ends) && runway.ends.length >= 2 && validAirportPoint(runway.ends[0]) && validAirportPoint(runway.ends[1]) ? 2 : 0), 0),
      airportName: clean(data.airport.name || data.airport.icao || icao)
    };
  }

  async function loadAirportChart() {
    const input = qs('#gaf20-icao');
    const status = qs('#gaf20-airport-status');
    if (!input || !status) return;
    const icao = clean(input.value).toUpperCase();
    input.value = icao;
    if (!/^[A-Z0-9]{4}$/.test(icao)) {
      status.textContent = 'Enter a 4-character ICAO code (e.g. KMIA).';
      status.dataset.kind = 'error';
      return;
    }

    const token = ++state.airportLoadToken;
    // METAR is independent of the airport chart: fetch weather even if no chart is available.
    loadMetar(icao);
    loadAirportFrequencies(icao);
    status.textContent = `Loading ${icao} airport chart…`;
    status.dataset.kind = 'wait';
    const loadButton = qs('#gaf20-chart-load');
    if (loadButton) loadButton.disabled = true;
    try {
      const data = await fetchAirportChart(icao);
      if (token !== state.airportLoadToken) return;
      const counts = buildAirportOverlay(data, icao);
      try { localStorage.setItem('gaf20-last-airport-icao', icao); } catch (_) {}
      const shown = state.airportOverlay?.layoutStats;
      status.textContent = `${icao} · ${counts.airportName} — ${counts.runwayEnds} runway ends · ${counts.pavements} paved areas · ${counts.taxiways} taxiways · ${counts.gates} gates · ${counts.holdingPoints} hold points in chart data · labels ${shown?.visible ?? '—'}/${shown?.total ?? '—'}`;
      status.dataset.kind = 'ok';
      console.info(`[GeoFS ATC Desk ${VERSION}] Airport chart ${icao} loaded:`, counts);
    } catch (error) {
      if (token !== state.airportLoadToken) return;
      status.textContent = clean(error?.message || 'Error loading airport chart.');
      status.dataset.kind = 'error';
      console.error(`[GeoFS ATC Desk ${VERSION}] Airport chart error (${icao}):`, error);
    } finally {
      if (loadButton) loadButton.disabled = false;
    }
  }

  function clearAirportChart() {
    state.airportLoadToken++;
    removeAirportOverlay();
    const status = qs('#gaf20-airport-status');
    if (status) {
      status.textContent = 'Airport chart removed from the map.';
      status.dataset.kind = 'wait';
    }
  }

  // METAR: Datamask Aviation provides a browser-CORS-enabled decoded endpoint
  // sourced from NOAA NWS OPMET feeds. The authoritative AWC API itself does
  // not currently permit cross-origin browser calls, so this CORS relay is used.
  function metarFinite(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function metarTrimNumber(value, decimals = 1) {
    const n = metarFinite(value);
    if (n === null) return null;
    return n.toFixed(decimals).replace(/\.0+$|(?<=\.[0-9])0+$/g, '');
  }

  function formatMetarWind(decoded) {
    const wind = decoded?.wind;
    if (!wind) return '—';
    const speed = metarFinite(wind.speedKt);
    const gust = metarFinite(wind.gustKt);
    const direction = metarFinite(wind.direction);
    if (speed === null) return '—';
    if (speed === 0 && (direction === null || direction === 0) && gust === null) return 'CALM';
    const dir = direction === null ? 'VRB' : String(Math.round(direction) % 360).padStart(3, '0');
    return `${dir}/${Math.round(speed)}${gust !== null && gust > speed ? `G${Math.round(gust)}` : ''}KT`;
  }

  function formatMetarVisibility(decoded) {
    const visibility = decoded?.visibility;
    if (!visibility) return '—';
    if (visibility.cavok) return 'CAVOK';
    const sm = metarFinite(visibility.statuteMiles);
    if (sm !== null) return `${metarTrimNumber(sm, 1)} SM`;
    const meters = metarFinite(visibility.meters);
    if (meters !== null) {
      if (meters >= 9999) return '10 km or more';
      if (meters >= 1000) return `${metarTrimNumber(meters / 1000, 1)} km`;
      return `${Math.round(meters)} m`;
    }
    return '—';
  }

  function formatMetarPressure(decoded) {
    const qnh = decoded?.qnh;
    if (!qnh) return '—';
    const parts = [];
    const hpa = metarFinite(qnh.hpa);
    const inhg = metarFinite(qnh.inhg);
    if (hpa !== null) parts.push(`${Math.round(hpa)} hPa`);
    if (inhg !== null) parts.push(`${inhg.toFixed(2)} inHg`);
    return parts.length ? parts.join(' / ') : '—';
  }

  function formatMetarTemperature(decoded) {
    const t = metarFinite(decoded?.temperature?.temp);
    const d = metarFinite(decoded?.temperature?.dewpoint);
    if (t === null && d === null) return '—';
    if (t !== null && d !== null) return `${Math.round(t)}° / ${Math.round(d)}°C`;
    return `${Math.round(t ?? d)}°C`;
  }

  function formatMetarClouds(decoded) {
    const clouds = Array.isArray(decoded?.clouds) ? decoded.clouds : [];
    if (!clouds.length) return '—';
    return clouds.slice(0, 4).map(layer => {
      const quantity = clean(layer?.quantity || '');
      const height = metarFinite(layer?.heightFt);
      if (!quantity) return '';
      return `${quantity}${height !== null ? String(Math.round(height / 100)).padStart(3, '0') : ''}`;
    }).filter(Boolean).join(' ');
  }

  function setMetarStatus(message, kind = 'wait') {
    const node = qs('#gaf20-metar-status');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function nextAtisLetter(letter) {
    const code = String(letter || 'A').toUpperCase().charCodeAt(0);
    return String.fromCharCode(code >= 65 && code < 90 ? code + 1 : 65);
  }

  // Split text into GeoFS-sized messages without breaking words.
  // Count Unicode code points and normalize whitespace and line breaks.
  function splitAtWordBoundaries(text, limit = MAX_CHAT_SEGMENT) {
    const normalized = String(text ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!normalized) return { parts: [], error: 'The message is empty.' };
    const words = normalized.split(' ');
    const parts = [];
    let current = '';
    for (const word of words) {
      const wordLength = Array.from(word).length;
      if (wordLength > limit) {
        return { parts: [], error: `The word "${word.slice(0, 18)}…" exceeds the ${limit}-character limit by itself; it was not split.` };
      }
      const candidate = current ? `${current} ${word}` : word;
      if (Array.from(candidate).length <= limit) {
        current = candidate;
      } else {
        if (current) parts.push(current);
        current = word;
      }
    }
    if (current) parts.push(current);
    return { parts, error: '' };
  }

  function updateMessageHint() {
    const input = qs('#gaf20-message');
    const frequencyInput = qs('#gaf20-frequency');
    const hint = qs('#gaf20-message-hint');
    if (!input || !hint) return;
    const message = clean(input.value);
    const rawFrequency = clean(frequencyInput?.value || '');
    if (!message) {
      hint.textContent = rawFrequency
        ? `COM ${normalizeComFrequency(rawFrequency) || '—'} selected · enter an instruction to transmit by voice.`
        : `Public GeoFS chat · enter a COM frequency to make the message audible only on that frequency.`;
      hint.dataset.kind = 'wait';
      return;
    }
    if (rawFrequency) {
      const frequency = normalizeComFrequency(rawFrequency);
      if (!frequency) {
        hint.textContent = 'Invalid COM frequency: use 118.000–136.975 MHz.';
        hint.dataset.kind = 'error';
        return;
      }
      const split = splitAtWordBoundaries(message, VCOM_SEGMENT_TEXT);
      if (split.error) {
        hint.textContent = split.error;
        hint.dataset.kind = 'error';
      } else {
        hint.textContent = `CHAT + VOICE · visible to everyone in chat; voice plays only on COM ${frequency} MHz · ${split.parts.length} segment(s).`;
        hint.dataset.kind = 'ok';
      }
      return;
    }
    const split = splitAtWordBoundaries(message);
    if (split.error || Array.from(message).length > MAX_TEXT) {
      hint.textContent = split.error || `Message exceeds the ${MAX_TEXT}-character limit.`;
      hint.dataset.kind = 'error';
    } else {
      hint.textContent = `PUBLIC CHAT · ${Array.from(message).length}/${MAX_TEXT} characters · ${split.parts.length} message(s).`;
      hint.dataset.kind = 'ok';
    }
  }

  function renderAtisPreview() {
    const preview = qs('#gaf20-atis-preview');
    const publish = qs('#gaf20-atis-publish');
    if (!preview) return;
    delete preview.dataset.message;
    const runway = clean(qs('#gaf20-atis-runway')?.value || '').toUpperCase();
    if (!state.metarData?.decoded || !state.metarIcao) {
      preview.textContent = 'Load a METAR first to generate the ATIS preview.';
      if (publish) publish.disabled = true;
      return;
    }
    if (!runway) {
      preview.textContent = `METAR available for ${state.metarIcao}. Enter the active runway to build the ATIS.`;
      if (publish) publish.disabled = true;
      return;
    }
    const decoded = state.metarData.decoded;
    const wind = formatMetarWind(decoded);
    const visibility = formatMetarVisibility(decoded);
    const pressure = decoded?.qnh?.inhg != null
      ? `ALT ${Number(decoded.qnh.inhg).toFixed(2)}IN`
      : (decoded?.qnh?.hpa != null ? `QNH ${Math.round(Number(decoded.qnh.hpa))}HPA` : '');
    const temp = decoded?.temperature?.temp != null
      ? `TEMP ${Math.round(Number(decoded.temperature.temp))}${decoded?.temperature?.dewpoint != null ? `/DP${Math.round(Number(decoded.temperature.dewpoint))}` : ''}C`
      : '';
    const letter = state.atisLetter;
    const letterNode = qs('#gaf20-atis-letter');
    if (letterNode) letterNode.textContent = letter;
    const remarks = clean(qs('#gaf20-atis-remarks')?.value || '').replace(/[\r\n]+/g, ' ').slice(0, 55);
    const parts = [
      `${state.metarIcao} ATIS INFO ${letter}.`,
      `RWY IN USE ${runway}.`,
      wind !== '—' ? `WIND ${wind}.` : '',
      visibility !== '—' ? `VIS ${visibility}.` : '',
      pressure ? `${pressure}.` : '',
      temp ? `${temp}.` : '',
      remarks ? `ADVS ${remarks}.` : '',
      `ADVISE INFO ${letter}.`
    ].filter(Boolean);
    let message = parts.join(' ');
    while (message.length > MAX_TEXT && remarks && parts.length) {
      const remarkIndex = parts.findIndex(p => p.startsWith('ADVS '));
      if (remarkIndex < 0) break;
      const current = parts[remarkIndex].slice(5, -1);
      if (current.length <= 8) { parts.splice(remarkIndex, 1); }
      else { parts[remarkIndex] = `ADVS ${current.slice(0, Math.max(8, current.length - (message.length - MAX_TEXT)))}.`; }
      message = parts.join(' ');
    }
    const split = splitAtWordBoundaries(message);
    preview.dataset.message = message;
    if (split.error) {
      preview.textContent = `${message}\n\nCANNOT PUBLISH: ${split.error}`;
    } else {
      preview.textContent = split.parts.map((part, index) => `MSG ${index + 1}/${split.parts.length} · ${Array.from(part).length}/${MAX_CHAT_SEGMENT}\n${part}`).join('\n\n');
    }
    if (publish) publish.disabled = message.length > MAX_TEXT || !!split.error || !split.parts.length || (state.queue.length + split.parts.length) > MAX_QUEUE_MESSAGES;
  }

  function renderMetarPanel() {
    const data = state.metarData;
    const decoded = data?.decoded;
    const values = {
      wind: decoded ? formatMetarWind(decoded) : '—',
      visibility: decoded ? formatMetarVisibility(decoded) : '—',
      pressure: decoded ? formatMetarPressure(decoded) : '—',
      temperature: decoded ? formatMetarTemperature(decoded) : '—',
      clouds: decoded ? formatMetarClouds(decoded) : '—',
      category: clean(decoded?.flightCategory || '—')
    };
    for (const [key, value] of Object.entries(values)) {
      const node = qs(`#gaf20-metar-${key}`);
      if (node) node.textContent = value;
    }
    const raw = qs('#gaf20-metar-raw');
    if (raw) raw.textContent = data?.raw ? `RAW: ${data.raw}` : 'RAW: —';
    const observed = qs('#gaf20-metar-observed');
    if (observed) observed.textContent = data?.observedAt ? `Observed: ${data.observedAt}` : 'Observed: —';
    const title = qs('#gaf20-metar-icao');
    if (title) title.textContent = state.metarIcao || '—';
    renderAtisPreview();
  }

  function startMetarAutoRefresh(icao) {
    if (state.metarTimer) window.clearInterval(state.metarTimer);
    if (state.radarThemeTimer) window.clearInterval(state.radarThemeTimer);
    state.metarTimer = window.setInterval(() => {
      if (!state.stopped && state.metarIcao === icao && !state.metarLoading) {
        loadMetar(icao, { silent: true });
      }
    }, METAR_REFRESH_MS);
  }

  async function loadMetar(icaoArg, options = {}) {
    const icao = clean(icaoArg || qs('#gaf20-icao')?.value || '').toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(icao)) {
      setMetarStatus('Enter a valid ICAO code in Airport Surface first.', 'error');
      return false;
    }
    if (state.metarLoading && state.metarIcao === icao) return false;
    if (state.metarController) {
      try { state.metarController.abort(); } catch (_) {}
    }
    const token = ++state.metarRequestToken;
    state.metarLoading = true;
    const changedAirport = state.metarIcao !== icao;
    state.metarIcao = icao;
    if (changedAirport) state.metarData = null;
    startMetarAutoRefresh(icao);
    const refreshButton = qs('#gaf20-metar-refresh');
    if (refreshButton) refreshButton.disabled = true;
    if (!options.silent) setMetarStatus(`Fetching METAR for ${icao}…`, 'wait');
    renderMetarPanel();

    const controller = new AbortController();
    state.metarController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(`${METAR_API_BASE}/${encodeURIComponent(icao)}`, {
        method: 'GET', mode: 'cors', credentials: 'omit', cache: 'default',
        headers: { 'Accept': 'application/json' }, signal: controller.signal
      });
      if (!response.ok) {
        if (response.status === 404 || response.status === 204) throw new Error(`No METAR available for ${icao} (HTTP ${response.status}).`);
        throw new Error(`METAR service unavailable (HTTP ${response.status}).`);
      }
      const data = await response.json();
      if (token !== state.metarRequestToken || state.stopped) return false;
      if (!data || !data.raw || !data.decoded) throw new Error('Incomplete or unrecognized METAR response.');
      if (data.icao && String(data.icao).toUpperCase() !== icao) throw new Error(`The service returned ${data.icao}; expected ${icao}.`);
      state.metarData = data;
      state.metarIcao = icao;
      try { localStorage.setItem('gaf20-last-metar-icao', icao); } catch (_) {}
      renderMetarPanel();
      const attribution = clean(data.attribution || 'NOAA NWS · Datamask Aviation');
      setMetarStatus(`${icao} · ${data.observedAt || 'observation time not provided'} · auto-refresh every ${Math.round(METAR_REFRESH_MS / 1000)} s · ${attribution}`, 'ok');
      console.info(`[GeoFS ATC Desk ${VERSION}] METAR ${icao} loaded.`, data);
      return true;
    } catch (error) {
      if (token !== state.metarRequestToken || state.stopped) return false;
      const message = clean(error?.name === 'AbortError' ? 'METAR service timed out.' : error?.message || error);
      setMetarStatus(`${message}${state.metarData ? ' · keeping the last available observation.' : ''}`, 'error');
      console.warn(`[GeoFS ATC Desk ${VERSION}] METAR ${icao}:`, error);
      return false;
    } finally {
      window.clearTimeout(timeout);
      if (token === state.metarRequestToken) {
        state.metarLoading = false;
        state.metarController = null;
        if (refreshButton) refreshButton.disabled = false;
      }
    }
  }

  function publishAtis() {
    const preview = qs('#gaf20-atis-preview');
    const message = String(preview?.dataset.message || '').trim();
    const runway = clean(qs('#gaf20-atis-runway')?.value || '');
    if (!state.metarData || !state.metarIcao) {
      setAtisStatus('Load an up-to-date METAR first.', 'error');
      return;
    }
    if (!runway) {
      setAtisStatus('Enter the active runway before publishing.', 'error');
      return;
    }
    if (!message || message.length > MAX_TEXT) {
      setAtisStatus(`Invalid ATIS preview: the composed text must stay within ${MAX_TEXT} characters.`, 'error');
      return;
    }
    const split = splitAtWordBoundaries(message);
    if (split.error || !split.parts.length) {
      setAtisStatus(split.error || 'Unable to split the ATIS message.', 'error');
      return;
    }
    const env = validateEnvironment();
    if (!env.ok) {
      setAtisStatus(`Cannot publish: ${env.message}`, 'error');
      return;
    }
    if (state.queue.length + split.parts.length > MAX_QUEUE_MESSAGES) {
      setAtisStatus(`Chat queue is full: ${split.parts.length} free slots are required.`, 'error');
      return;
    }
    const currentLetter = state.atisLetter;
    state.queue.push(...split.parts);
    state.atisLetter = nextAtisLetter(currentLetter);
    try { localStorage.setItem('gaf20-atis-letter', state.atisLetter); } catch (_) {}
    setAtisStatus(`ATIS INFO ${currentLetter} split into ${split.parts.length} ${split.parts.length === 1 ? 'message' : 'messages'} (max ${MAX_CHAT_SEGMENT} characters each); sending in sequence.`, 'ok');
    renderAtisPreview();
    if (!state.busy) {
      if (state.pollTimer) window.clearTimeout(state.pollTimer);
      doPoll().finally(scheduleNextPoll);
    }
  }

  function setAtisStatus(message, kind = 'wait') {
    const node = qs('#gaf20-atis-status');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
  }

  function getUpdateUrl(geofs) {
    const host = String(geofs.multiplayerHost || 'https://mps.geo-fs.com').replace(/\/$/, '');
    const url = new URL(`${host}/update`);
    url.searchParams.set('l', PROTOCOL);
    return url.toString();
  }

  function validateEnvironment() {
    const g = window.geofs;
    const mp = window.multiplayer;
    const missing = [];
    if (!g) missing.push('geofs');
    if (!mp) missing.push('multiplayer');
    if (g && typeof g.ajax?.post !== 'function') missing.push('geofs.ajax.post');
    if (mp && typeof mp.setChatMessage !== 'function') missing.push('multiplayer.setChatMessage');
    if (mp && typeof mp.getServerTime !== 'function') missing.push('multiplayer.getServerTime');
    if (mp && typeof mp.updateCallback !== 'function') missing.push('multiplayer.updateCallback');

    if (missing.length) return { ok: false, message: `GeoFS Beta 4.0 APIs are not ready yet: ${missing.join(', ')}.` };

    const accountId = g.userRecord?.id;
    const sessionId = g.userRecord?.sessionId;
    if (!accountId || !sessionId) {
      return { ok: false, message: 'No GeoFS session detected in the Live Map. Sign in to the beta site and reload the map.' };
    }

    // An empty myId is allowed on first contact. The server returns
    // the new myId in the /update?l=4 response. Do not require ATCMode or aircraft.instance.
    return { ok: true, g, mp };
  }

  function buildUpdatePayload(g, mp, outgoingText) {
    // Multiplayer payload structure used by the ATC Live Map; l=4 selects the Beta 4.0 protocol.
    const payload = {
      acid: g.userRecord.id,
      sid: g.userRecord.sessionId,
      id: mp.myId || '',
      ac: 1,
      co: parseLastCoordinates(g, mp),
      ve: [0, 0, 0, 0, 0, 0],
      st: { gr: true, as: 0 },
      ti: mp.getServerTime(),
      m: outgoingText || '',
      ci: Number(mp.chatMessageId || 0)
    };
    return payload;
  }

  async function doPoll() {
    if (state.busy || state.stopped) return;
    state.busy = true;
    const startedAt = Date.now();
    let outgoingText = '';
    let queuedMessageType = '';

    try {
      const env = validateEnvironment();
      if (!env.ok) {
        state.ready = false;
        setStatus(env.message, 'error');
        return;
      }
      const { g, mp } = env;
      state.geofs = g;
      state.mp = mp;
      state.ready = true;

      if (state.virtualComQueue.length) {
        outgoingText = state.virtualComQueue[0];
        mp.setChatMessage(outgoingText);
        outgoingText = String(mp.chatMessage || outgoingText);
        queuedMessageType = 'vcom';
      } else if (state.queue.length) {
        outgoingText = state.queue[0];
        mp.setChatMessage(outgoingText);
        outgoingText = String(mp.chatMessage || outgoingText);
        queuedMessageType = 'chat';
      }

      // The first contact is sent even with an empty ID: the server returns
      // myId. This was the missing step in earlier builds.
      const payload = buildUpdatePayload(g, mp, outgoingText);
      const updateUrl = getUpdateUrl(g);
      mp.lastRequestTime = Date.now();

      const response = await g.ajax.post(updateUrl, payload, mp.updateCallback, mp.errorCallback);
      mp.lastRequest = response;
      if (response && typeof response === 'object') {
        mp.lastResponse = response;
        if (typeof response.myId === 'string' && response.myId) mp.myId = response.myId;
        if (Number.isFinite(Number(response.lastMsgId))) mp.chatMessageId = Number(response.lastMsgId);
      }

      const data = (response && typeof response === 'object') ? response : (mp.lastResponse || {});
      if (typeof data.myId === 'string' && data.myId) mp.myId = data.myId;
      if (Array.isArray(data.chatMessages)) data.chatMessages.forEach(addMessage);
      if (Array.isArray(data.users)) {
        state.lastUserCount = data.users.length;
        state.latestPlayerPackets = data.users;
        state.latestPlayersReceivedAt = Date.now();
        state.latestPlayersRevision++;
        refreshTrackedRblAircraftPoints();
      } else if (Number.isFinite(data.userCount)) {
        state.lastUserCount = data.userCount;
      }

      // The first /update obtains myId; then start a single native /map timer.
      // Original GeoFS markers remain the only aircraft icons on the map.
      if (mp.myId && (!state.nativeMapUpdaterStarted || mp.mapInterval == null)) {
        startNativeMapUpdater(g, mp);
      }

      if (queuedMessageType) {
        if (queuedMessageType === 'vcom') state.virtualComQueue.shift();
        else state.queue.shift();
        if (String(mp.chatMessage || '') === outgoingText) mp.chatMessage = '';
        state.sentCount++;
        state.lastSentAt = Date.now();
        if (queuedMessageType === 'vcom') {
          const packet = parseVirtualComPacket(outgoingText);
          if (packet) appendVirtualComLog(packet.text, 'ATC', 'TX', packet.frequency);
        }
      }

      state.lastResponseAt = Date.now();
      state.lastRequestDuration = Date.now() - startedAt;
      state.lastError = '';
      state.nextDelay = POLL_MS;

      if (!mp.myId) {
        setStatus('The server responded but has not returned myId yet. Retrying in 2 seconds.', 'warn');
      } else if (queuedMessageType) {
        setStatus(`${queuedMessageType === 'vcom' ? 'Virtual COM' : 'Chat'} request accepted · ${state.virtualComQueue.length + state.queue.length} queued.`, 'ok');
      } else if (state.lastRequestDuration > POLL_MS) {
        setStatus(`Connected · slow server response (${state.lastRequestDuration} ms).`, 'warn');
      } else {
        setStatus('ATC session connected · chat reception active.', 'ok');
      }
      updateStats();
    } catch (error) {
      const status = Number(error?.status || error?.statusCode || error?.response?.status || error?.xhr?.status || 0);
      const message = clean(error?.statusText || error?.message || error || 'Unknown network error');
      state.lastError = message;
      state.lastRequestDuration = Date.now() - startedAt;
      if (status === 429 || /429|too many requests/i.test(message)) {
        state.nextDelay = Math.min(Math.max(state.nextDelay * 2, 4000), 20000);
        setStatus(`GeoFS server rate limit (429). Pausing requests for ${Math.round(state.nextDelay / 1000)} s.`, 'error');
      } else {
        state.nextDelay = Math.min(Math.max(state.nextDelay, 3000), 10000);
        setStatus(`GeoFS update error: ${message}. Retrying in ${Math.round(state.nextDelay / 1000)} s.`, 'error');
      }
      updateStats();
      console.error(`[GeoFS ATC Desk ${VERSION}] Poll error:`, error);
    } finally {
      state.busy = false;
    }
  }

  function scheduleNextPoll() {
    if (state.stopped) return;
    if (state.pollTimer) window.clearTimeout(state.pollTimer);
    state.pollTimer = window.setTimeout(async () => {
      await doPoll();
      scheduleNextPoll();
    }, Math.max(POLL_MS, state.nextDelay || POLL_MS));
  }

  function buildUi() {
    if (qs('#gaf20-root')) return;
    try {
      const savedLeaderLines = localStorage.getItem('gaf20-leader-lines-enabled');
      if (savedLeaderLines !== null) state.leaderLinesEnabled = savedLeaderLines === 'true';
    } catch (_) {}
    const style = document.createElement('style');
    style.textContent = `
      #gaf20-root{position:fixed;z-index:2147483000;top:14px;right:14px;width:385px;max-width:calc(100vw - 22px);font:13px/1.4 Arial,sans-serif;color:#edf4fc}
      #gaf20-toggle{display:block;margin-left:auto;border:1px solid #587595;border-radius:8px;padding:9px 13px;background:#102239;color:#fff;font-weight:700;cursor:pointer;box-shadow:0 4px 18px #0008}
      #gaf20-panel{margin-top:7px;border:1px solid #3d5875;border-radius:10px;overflow-y:auto;overflow-x:hidden;max-height:calc(100vh - 62px);background:rgba(8,17,29,.97);box-shadow:0 8px 28px #000a}
      #gaf20-head{padding:10px 12px;background:#172d47;font-weight:700;letter-spacing:.05em;display:flex;justify-content:space-between;align-items:center}
      #gaf20-version{font-size:10px;color:#a9bfd7;font-weight:400;letter-spacing:0}
      #gaf20-status{padding:8px 11px;border-bottom:1px solid #263d56;color:#ffd27a;font-size:11px;min-height:31px;box-sizing:border-box}
      #gaf20-status[data-kind="ok"]{color:#92e4b2}#gaf20-status[data-kind="error"]{color:#ff9d9d}#gaf20-status[data-kind="warn"]{color:#ffd27a}
      #gaf20-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:5px;padding:7px 8px;border-bottom:1px solid #263d56;background:#0c1a2a}
      #gaf20-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;padding:7px 7px 6px;background:#091725;border-bottom:1px solid #263d56;position:sticky;top:0;z-index:20}
      .gaf20-tab{min-width:0;border:1px solid #354f69;border-radius:5px;padding:7px 3px;background:#101f30;color:#9eb4ca;font-size:9px;font-weight:700;letter-spacing:.035em;cursor:pointer;white-space:nowrap}
      .gaf20-tab[aria-selected="true"]{background:#214664;border-color:#65b8e4;color:#fff;box-shadow:inset 0 -2px 0 #65c9f3}
      .gaf20-tab:focus-visible{outline:2px solid #78d5ff;outline-offset:1px}
      #gaf20-tab-panels{min-height:80px}
      .gaf20-tab-panel[hidden]{display:none!important}
      .gaf20-tab-panel{display:block;min-width:0}
      .gaf20-stat{font-size:10px;color:#8fa7c0}.gaf20-stat b{display:block;color:#e9f3ff;font-size:12px;font-weight:700;margin-top:2px}
      #gaf20-radarline b[data-kind=\"ok\"]{color:#92e4b2}#gaf20-radarline b[data-kind=\"error\"]{color:#ff9d9d}
      #gaf20-chat{height:300px;overflow:auto;padding:5px 10px;background:#091522;border-bottom:1px solid #263d56}
      .gaf20-message{padding:6px 7px;border-bottom:1px solid #1c3044;overflow-wrap:anywhere}
      .gaf20-author{font-size:11px;font-weight:700;color:#91bce7;margin-bottom:2px}
      .gaf20-body{white-space:pre-wrap;color:#e6eef8}
      .gaf20-message.mine .gaf20-author{color:#69c5ff}.gaf20-message.frequency .gaf20-body{color:#ffe0a0}
      .gaf20-com-badge{display:inline-block;margin-left:7px;padding:1px 5px;border:1px solid var(--gaf20-com-color,#54718c);border-radius:4px;color:var(--gaf20-com-color,#a8c9e6);font-size:9px;font-weight:700;letter-spacing:.025em;vertical-align:1px}
      /* Human ATC transmissions retain the cool blue identity used for TX. */
      .gaf20-message.atc-transmission{background:rgba(35,91,139,.16);border-left:3px solid #59b7ef;padding-left:6px}
      .gaf20-message.atc-transmission .gaf20-author{color:#69c5ff}
      .gaf20-message.atc-transmission .gaf20-body{color:#e7f5ff}
      /* The active pilot channel is colored by service (APP/TWR/GND/ATIS/etc.). */
      .gaf20-message.pilot-com-tuned{background:color-mix(in srgb,var(--gaf20-com-color,#b88aff) 16%,#091522);border-left:3px solid var(--gaf20-com-color,#b88aff);padding-left:6px}
      .gaf20-message.pilot-com-tuned .gaf20-author{color:var(--gaf20-com-color,#d3b3ff)}
      .gaf20-message.pilot-com-tuned .gaf20-body{color:color-mix(in srgb,var(--gaf20-com-color,#f3eaff) 75%,white)}
      .gaf20-system{font-size:10px;color:#829bb5;padding:5px 7px;font-style:italic}
      #gaf20-form{display:grid;grid-template-columns:minmax(0,1fr) 110px;gap:6px;padding:8px}
      #gaf20-message{grid-column:1/-1;grid-row:1}
      #gaf20-message-hint{grid-column:1/-1;grid-row:2;margin:-2px 2px 0;color:#829bb5;font-size:9px;line-height:1.3}#gaf20-message-hint[data-kind=ok]{color:#92e4b2}#gaf20-message-hint[data-kind=error]{color:#ff9d9d}
      #gaf20-channel{grid-column:1/-1;grid-row:3;min-width:0;box-sizing:border-box;width:100%;border:1px solid #48617d;border-radius:6px;padding:7px 8px;background:#101f30;color:#eaf4ff;font-size:11px}
      #gaf20-frequency{grid-column:1;grid-row:4}
      #gaf20-frequency-status{padding:0 10px 7px;color:#91a9c1;font-size:8px;line-height:1.3;overflow-wrap:anywhere}
      #gaf20-frequency-status[data-kind=ok]{color:#92e4b2}#gaf20-frequency-status[data-kind=warn]{color:#ffd27a}#gaf20-frequency-status[data-kind=error]{color:#ff9d9d}
      #gaf20-root input{min-width:0;box-sizing:border-box;width:100%;border:1px solid #48617d;border-radius:6px;padding:8px;background:#101f30;color:#fff}
      #gaf20-send{grid-column:2;grid-row:3/5;border:1px solid #54789b;border-radius:6px;padding:8px;background:#23496e;color:white;font-weight:700;cursor:pointer}
      #gaf20-send:disabled{opacity:.5;cursor:wait}
      #gaf20-actions{display:flex;gap:6px;padding:0 8px 8px}
      #gaf20-actions button{border:1px solid #425d79;border-radius:6px;padding:6px 9px;background:#152a40;color:#cbd9e8;font-size:10px;cursor:pointer}
      #gaf20-theme{padding:8px;border-bottom:1px solid #263d56;background:#091725}
      #gaf20-theme-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:10px;font-weight:700;letter-spacing:.06em;margin-bottom:6px}
      #gaf20-theme-title small{font-size:9px;color:#7f9ab5;font-weight:400;letter-spacing:0}
      #gaf20-theme-controls{display:flex;gap:7px 12px;flex-wrap:wrap;color:#bdcde0;font-size:10px}
      #gaf20-theme-controls label{display:flex;align-items:center;gap:5px;cursor:pointer}
      #gaf20-theme-controls input{accent-color:#61b7e8;margin:0;width:auto;min-width:0;padding:0}
      #gaf20-theme-status{font-size:8px;line-height:1.3;color:#91a9c1;padding-top:5px;overflow-wrap:anywhere}
      #gaf20-theme-status[data-kind=ok]{color:#92e4b2}
      #gaf20-theme-status[data-kind=wait]{color:#ffd27a}
      #gaf20-theme-note{font-size:8px;line-height:1.3;color:#819ab4;padding-top:3px}
      .leaflet-container.gaf41-radar-dark{background:#071321!important}
      .leaflet-container.gaf41-radar-dark .leaflet-tile-pane{filter:grayscale(1) invert(.78) saturate(.34) brightness(.84) contrast(1.12)}
      #gaf20-data{padding:8px;border-bottom:1px solid #263d56;background:#0b1928}
      #gaf20-data-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:10px;font-weight:700;letter-spacing:.06em;margin-bottom:6px}
      #gaf20-data-controls{display:flex;align-items:center;gap:12px;flex-wrap:wrap;color:#bdcde0;font-size:10px}
      #gaf20-data-controls label{display:flex;align-items:center;gap:5px;cursor:pointer}
      #gaf20-data-controls input{accent-color:#61b7e8;margin:0;width:auto;min-width:0}
      #gaf20-data-controls .gaf20-leader-toggle{display:flex;align-items:center;gap:5px}
      #gaf20-leader-time{border:1px solid #48617d;border-radius:5px;padding:4px 6px;background:#101f30;color:#fff;font-size:10px}
      #gaf20-data-status{font-size:10px;line-height:1.35;color:#9db3c9;min-height:14px;padding-top:5px;overflow-wrap:anywhere}
      #gaf20-data-status[data-kind="ok"]{color:#92e4b2}
      #gaf20-rbl{padding:8px 10px;border-top:1px solid #263d56;background:#0a1827}
      #gaf20-rbl-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:10px;font-weight:700;letter-spacing:.06em;margin-bottom:6px}
      #gaf20-rbl-points{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;margin-bottom:6px}
      #gaf20-rbl-points button,#gaf20-rbl-clear{border:1px solid #43617d;border-radius:4px;padding:6px 7px;background:#142b43;color:#eaf6ff;font-size:10px;font-weight:700;cursor:pointer}
      #gaf20-rbl-points button[data-active="true"]{border-color:#65d5ff;background:#17425a;box-shadow:0 0 0 1px #65d5ff55}
      #gaf20-rbl-clear{background:#202d3b;color:#d7e4f0}
      #gaf20-rbl-readout{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
      .gaf20-rbl-cell{min-width:0;padding:5px;border:1px solid #233b53;border-radius:4px;background:#0d1d2e}
      .gaf20-rbl-cell span{display:block;color:#819ab4;font-size:8px}
      .gaf20-rbl-cell b{display:block;color:#e8f3ff;font-size:11px;overflow-wrap:anywhere;margin-top:2px}
      #gaf20-rbl-pick-labels{display:flex;justify-content:space-between;gap:6px;color:#91aac2;font-size:9px;margin:4px 0}
      #gaf20-rbl-status{font-size:9px;line-height:1.3;color:#91a9c1;padding-top:5px;overflow-wrap:anywhere}
      #gaf20-rbl-status[data-kind="ok"]{color:#92e4b2}#gaf20-rbl-status[data-kind="warn"]{color:#ffd27a}#gaf20-rbl-status[data-kind="error"]{color:#ff9d9d}
      #gaf20-rbl-advanced{margin-top:5px;color:#91a9c1;font-size:9px}
      #gaf20-rbl-advanced summary{cursor:pointer;user-select:none}
      #gaf20-rbl-variation{box-sizing:border-box;width:100%;margin-top:5px;border:1px solid #48617d;border-radius:4px;padding:5px 6px;background:#101f30;color:#fff;font-size:10px}
      .gaf42-rbl-point-icon,.gaf42-rbl-label-icon,.gaf42-distance-icon{background:transparent!important;border:0!important;pointer-events:none}
      .gaf42-rbl-point{display:flex;align-items:center;justify-content:center;width:20px;height:20px;border:2px solid #071321;border-radius:50%;background:var(--rbl-point);color:#071321;font:700 11px/1 Arial,sans-serif;box-shadow:0 1px 5px #000b}
      .gaf42-rbl-label{display:block;white-space:nowrap;border:1px solid #62d8ff;border-radius:4px;padding:3px 6px;background:#071a29ed;color:#dff7ff;font:700 10px/1.2 Arial,sans-serif;box-shadow:0 1px 5px #0009}
      .gaf42-distance-label{display:block;white-space:nowrap;color:#c4edff;font:700 9px/16px Arial,sans-serif;text-shadow:0 1px 3px #00111f,1px 0 #00111f,-1px 0 #00111f}
      #gaf20-airport{padding:8px;border-bottom:1px solid #263d56;background:#0b1928}
      #gaf20-airport-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:10px;font-weight:700;letter-spacing:.06em;margin-bottom:6px}
      #gaf20-airport-title small{font-size:9px;color:#7f9ab5;font-weight:400;letter-spacing:0}
      #gaf20-airport-controls{display:grid;grid-template-columns:1fr 72px 76px;gap:5px}
      #gaf20-icao{min-width:0;box-sizing:border-box;width:100%;border:1px solid #48617d;border-radius:5px;padding:7px 8px;background:#101f30;color:#fff;text-transform:uppercase;font-weight:700;letter-spacing:.08em}
      #gaf20-airport-controls button{border:1px solid #54789b;border-radius:5px;padding:6px;background:#23496e;color:#fff;font-size:10px;font-weight:700;cursor:pointer}
      #gaf20-airport-controls button:disabled{opacity:.5;cursor:wait}
      #gaf20-airport-layers{display:flex;gap:9px 12px;flex-wrap:wrap;padding:7px 1px 3px;color:#bdcde0;font-size:10px}
      #gaf20-airport-layers label{display:flex;align-items:center;gap:4px;cursor:pointer}
      #gaf20-airport-layers input{accent-color:#61b7e8;margin:0;width:auto;min-width:0;padding:0;border:0;background:transparent}
      #gaf20-airport-zoom{display:flex;align-items:center;gap:5px;padding:5px 0 2px}
      #gaf20-airport-zoom button{border:1px solid #6688a8;border-radius:4px;padding:5px 9px;background:#1a3b56;color:#f2f8ff;font-size:10px;font-weight:700;cursor:pointer}
      #gaf20-airport-zoom button:active{background:#2c607f}
      #gaf20-airport-zoom small{margin-left:auto;color:#8faac2;font-size:9px}
      #gaf20-airport-status{font-size:10px;line-height:1.35;color:#9db3c9;min-height:14px;padding-top:3px;overflow-wrap:anywhere}
      #gaf20-airport-status[data-kind="ok"]{color:#92e4b2}#gaf20-airport-status[data-kind="error"]{color:#ff9d9d}
      #gaf20-metar{padding:6px 7px;border-top:1px solid #263d56;background:#0b1928}
      #gaf20-metar-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:9px;font-weight:700;letter-spacing:.06em;margin-bottom:4px}
      #gaf20-metar-title small{font-size:9px;color:#7f9ab5;font-weight:400;letter-spacing:0}
      #gaf20-metar-toolbar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;color:#9db3c9;font-size:8px}
      #gaf20-metar-refresh,#gaf20-atis-publish{border:1px solid #54789b;border-radius:4px;padding:4px 6px;background:#23496e;color:#fff;font-size:9px;font-weight:700;cursor:pointer}
      #gaf20-metar-refresh:disabled,#gaf20-atis-publish:disabled{opacity:.5;cursor:wait}
      #gaf20-metar-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px}
      .gaf20-metar-cell{min-width:0;padding:3px 4px;border:1px solid #233b53;border-radius:4px;background:#0d1d2e}
      .gaf20-metar-cell span{display:block;color:#819ab4;font-size:8px}
      .gaf20-metar-cell b{display:block;color:#e8f3ff;font-size:10px;overflow-wrap:anywhere;margin-top:1px}
      #gaf20-metar-raw{padding:3px 1px 1px;color:#b9c9d9;font:9px/1.3 monospace;overflow-wrap:anywhere}
      #gaf20-metar-raw-details{margin-top:3px;color:#91a9c1;font-size:8px}#gaf20-metar-raw-details summary{cursor:pointer;user-select:none}
      #gaf20-metar-observed,#gaf20-metar-status,#gaf20-atis-status{font-size:8px;line-height:1.25;color:#91a9c1;padding-top:2px;overflow-wrap:anywhere}
      #gaf20-metar-status[data-kind="ok"],#gaf20-atis-status[data-kind="ok"]{color:#92e4b2}
      #gaf20-metar-status[data-kind="error"],#gaf20-atis-status[data-kind="error"]{color:#ff9d9d}
      #gaf20-atis{margin-top:5px;padding-top:5px;border-top:1px solid #263d56}
      #gaf20-atis-title{display:flex;justify-content:space-between;align-items:center;color:#dcecff;font-size:9px;font-weight:700;margin-bottom:4px}
      #gaf20-atis-fields{display:grid;grid-template-columns:95px 1fr;gap:4px}
      #gaf20-atis-fields input{min-width:0;box-sizing:border-box;width:100%;border:1px solid #48617d;border-radius:4px;padding:5px 6px;background:#101f30;color:#fff;font-size:10px}
      #gaf20-atis-preview{margin-top:4px;padding:5px;border:1px solid #233b53;border-radius:4px;background:#081522;color:#e1edf9;font:9px/1.3 monospace;overflow-wrap:anywhere;white-space:pre-wrap;min-height:24px}
      .gaf27-leaflet-icon{background:transparent!important;border:0!important;white-space:nowrap;pointer-events:auto}
      .gaf27-leaflet-icon .gaf27-label-text{display:block;box-sizing:border-box;padding:1px 3px;border-radius:3px;font:700 9px/1.25 Arial,sans-serif;box-shadow:0 1px 3px #0009;text-shadow:none;white-space:nowrap;text-align:center;overflow:hidden}
      .gaf27-runway-label .gaf27-label-text{background:#f5f7fa;color:#152233;border:1px solid #1f2937;font-size:11px}
      .gaf27-taxi-label .gaf27-label-text{background:#3c2e08;color:#ffe08a;border:1px solid #f3c957;font-size:9px}
      .gaf27-gate-label .gaf27-label-text{background:#321d38;color:#ffd5ff;border:1px solid #e8b6f2;font-size:8px;box-shadow:0 1px 4px #000d}
      .gaf27-hold-label .gaf27-label-text{background:#ffe27a;color:#261c00;border:2px solid #6b4600;font-size:9px;padding:1px 4px;box-shadow:0 1px 5px #000e}
      .gaf27-taxi-label .gaf27-label-text{background:#13293a;color:#ffe58a;border:1px solid #ffcf52;font-size:9px;box-shadow:0 1px 4px #000e}
      .gaf27-leaflet-icon.leaflet-div-icon{background:transparent;border:0}
      @media(max-width:520px){#gaf20-root{top:8px;right:8px;width:min(385px,calc(100vw - 16px))}#gaf20-chat{height:220px}}
    `;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = 'gaf20-root';
    root.innerHTML = `
      <button id="gaf20-toggle" type="button">ATC DESK · BETA 4.0 ▾</button>
      <section id="gaf20-panel">
        <header id="gaf20-head"><span>GEOFS · ATC DESK</span><span id="gaf20-version">v${VERSION}</span></header>
        <div id="gaf20-status" data-kind="wait">Detecting GeoFS Beta 4.0 APIs…</div>
        <div id="gaf20-stats">
          <div class="gaf20-stat">Last update<b id="gaf20-rate">Waiting</b></div>
          <div class="gaf20-stat">Players<b id="gaf20-users">—</b></div>
          <div class="gaf20-stat">Server response<b id="gaf20-ping">—</b></div>
        </div>
        <nav id="gaf20-tabs" role="tablist" aria-label="ATC Desk sections">
          <button class="gaf20-tab" id="gaf20-tabbtn-radar" type="button" role="tab" aria-selected="false" aria-controls="gaf20-tab-radar" data-tab="radar">RADAR</button>
          <button class="gaf20-tab" id="gaf20-tabbtn-airport" type="button" role="tab" aria-selected="false" aria-controls="gaf20-tab-airport" data-tab="airport">AIRPORT</button>
          <button class="gaf20-tab" id="gaf20-tabbtn-tools" type="button" role="tab" aria-selected="false" aria-controls="gaf20-tab-tools" data-tab="tools">TOOLS</button>
          <button class="gaf20-tab" id="gaf20-tabbtn-comms" type="button" role="tab" aria-selected="true" aria-controls="gaf20-tab-comms" data-tab="comms">COMMS</button>
        </nav>
        <div id="gaf20-tab-panels">
          <section class="gaf20-tab-panel" id="gaf20-tab-radar" role="tabpanel" aria-labelledby="gaf20-tabbtn-radar" data-tab-panel="radar" hidden>
        <section id="gaf20-theme">
          <div id="gaf20-theme-title"><span>RADAR MAP STYLE</span><small>dark · high contrast</small></div>
          <div id="gaf20-theme-controls">
            <label><input id="gaf20-theme-dark" type="checkbox" checked> Dark radar</label>
            <label><input id="gaf20-theme-hide-bg" type="checkbox"> Hide roads &amp; geographic background</label>
            <label><input id="gaf20-theme-hide-nonavi" type="checkbox"> Hide non-aviation overlays</label>
          </div>
          <div id="gaf20-theme-status" data-kind="wait">Waiting for the GeoFS map layer…</div>
          <div id="gaf20-theme-note">Roads baked into raster tiles cannot be isolated individually. Hide the geographic background to remove the full base layer.</div>
        </section>
        <section id="gaf20-data">
          <div id="gaf20-data-title"><span>RADAR DATA BLOCKS</span><small>live labels</small></div>
          <div id="gaf20-data-controls">
            <label><input id="gaf20-data-enabled" type="checkbox" checked> Show data blocks</label>
            <label class="gaf20-leader-toggle"><input id="gaf20-leader-enabled" type="checkbox" ${state.leaderLinesEnabled ? 'checked' : ''}> Show projected leader lines</label>
            <label>Projection <select id="gaf20-leader-time"><option value="1" selected>1 min</option><option value="2">2 min</option></select></label>
          </div>
          <div id="gaf20-data-status" data-kind="wait">GeoFS packet data: SPD/HDG immediately, vertical trend after ~5 s…</div>
        </section>
          </section>
          <section class="gaf20-tab-panel" id="gaf20-tab-tools" role="tabpanel" aria-labelledby="gaf20-tabbtn-tools" data-tab-panel="tools" hidden>
        <section id="gaf20-rbl">
          <div id="gaf20-rbl-title"><span>RBL · RANGE &amp; BEARING</span><small>two points / aircraft</small></div>
          <div id="gaf20-rbl-points">
            <button id="gaf20-rbl-set-a" type="button">SET POINT A</button>
            <button id="gaf20-rbl-set-b" type="button">SET POINT B</button>
          </div>
          <div id="gaf20-rbl-pick-labels"><span id="gaf20-rbl-a">A: not set</span><span id="gaf20-rbl-b">B: not set</span><button id="gaf20-rbl-clear" type="button">CLEAR</button></div>
          <div id="gaf20-rbl-readout">
            <div class="gaf20-rbl-cell"><span>RANGE</span><b id="gaf20-rbl-range">—</b></div>
            <div class="gaf20-rbl-cell"><span>TRUE BRG</span><b id="gaf20-rbl-true">—</b></div>
            <div class="gaf20-rbl-cell"><span>MAG BRG</span><b id="gaf20-rbl-magnetic">—</b></div>
          </div>
          <details id="gaf20-rbl-advanced"><summary>Magnetic variation override (E + / W −)</summary>
            <input id="gaf20-rbl-variation" type="number" step="0.1" min="-180" max="180" placeholder="e.g. +5.2 east, -3.1 west" aria-label="Manual magnetic variation in degrees">
          </details>
          <div id="gaf20-rbl-status" data-kind="wait">Select SET A or SET B, then click the map. Click near a player to snap to it.</div>
        </section>
          </section>
          <section class="gaf20-tab-panel" id="gaf20-tab-airport" role="tabpanel" aria-labelledby="gaf20-tabbtn-airport" data-tab-panel="airport" hidden>
        <section id="gaf20-airport">
          <div id="gaf20-airport-title"><span>AIRPORT SURFACE</span><small>airport charts</small></div>
          <div id="gaf20-airport-controls">
            <input id="gaf20-icao" maxlength="4" autocomplete="off" spellcheck="false" placeholder="ICAO (e.g. KMIA)" aria-label="Airport ICAO code">
            <button id="gaf20-chart-load" type="button">LOAD</button>
            <button id="gaf20-chart-clear" type="button">CLEAR</button>
          </div>
          <div id="gaf20-airport-layers">
            <label><input id="gaf20-layer-pavements" type="checkbox" checked> Aprons / surfaces</label>
            <label><input id="gaf20-layer-runways" type="checkbox" checked> Runways</label>
            <label><input id="gaf20-layer-taxiways" type="checkbox" checked> Taxiways</label>
            <label><input id="gaf20-layer-gates" type="checkbox" checked> Gates</label>
            <label><input id="gaf20-layer-holds" type="checkbox" checked> Hold points*</label>
            <label><input id="gaf20-layer-extended" type="checkbox" checked> Extended centerlines (10 NM)</label>
          </div>
          <div id="gaf20-airport-zoom">
            <button id="gaf20-airport-zoom-out" type="button" aria-label="Zoom out">−</button>
            <button id="gaf20-airport-zoom-in" type="button" aria-label="Zoom in">+</button>
            <button id="gaf20-airport-fit" type="button">FIT AIRPORT</button>
            <small>Deep zoom · max ${MAX_MAP_ZOOM}</small>
          </div>
          <div id="gaf20-airport-status" data-kind="wait">Enter an ICAO code to display airport surfaces, runways, taxiways and gates. *Hold points appear only when supplied by the chart.</div>
        </section>
          </section>
          <section class="gaf20-tab-panel" id="gaf20-tab-comms" role="tabpanel" aria-labelledby="gaf20-tabbtn-comms" data-tab-panel="comms">
        <div id="gaf20-chat" aria-live="polite"></div>
        <form id="gaf20-form">
          <input id="gaf20-message" maxlength="240" autocomplete="off" placeholder="Type a chat message or ATC instruction…">
          <div id="gaf20-message-hint" data-kind="wait">Max 70 characters per message; longer text is split at word boundaries.</div>
          <select id="gaf20-channel" aria-label="Airport ATC channel"><option value="">Load an airport to list channels</option></select>
          <input id="gaf20-frequency" maxlength="8" inputmode="decimal" placeholder="COM frequency MHz (blank = public chat)" aria-label="COM frequency; leave blank for public chat">
          <button id="gaf20-send" type="submit">SEND</button>
        </form>
        <div id="gaf20-frequency-status" data-kind="wait">Load an airport in Airport Surface to retrieve one frequency per published service (ATIS, Ground, Tower, Approach, Control, etc.).</div>
        <div id="gaf20-actions"><button id="gaf20-clear" type="button">CLEAR CHAT</button><button id="gaf20-poll" type="button">UPDATE NOW</button></div>
        <section id="gaf20-metar">
          <div id="gaf20-metar-title"><span>METAR · WEATHER</span><small id="gaf20-metar-icao">—</small></div>
          <div id="gaf20-metar-toolbar"><span>NOAA/NWS data · auto-refresh every 60 s</span><button id="gaf20-metar-refresh" type="button">REFRESH METAR</button></div>
          <div id="gaf20-metar-grid">
            <div class="gaf20-metar-cell"><span>WIND</span><b id="gaf20-metar-wind">—</b></div>
            <div class="gaf20-metar-cell"><span>VISIBILITY</span><b id="gaf20-metar-visibility">—</b></div>
            <div class="gaf20-metar-cell"><span>QNH / ALTIMETER</span><b id="gaf20-metar-pressure">—</b></div>
            <div class="gaf20-metar-cell"><span>TEMP / DEWPOINT</span><b id="gaf20-metar-temperature">—</b></div>
            <div class="gaf20-metar-cell"><span>CLOUDS</span><b id="gaf20-metar-clouds">—</b></div>
            <div class="gaf20-metar-cell"><span>FLIGHT CAT.</span><b id="gaf20-metar-category">—</b></div>
          </div>
          <details id="gaf20-metar-raw-details"><summary>Raw METAR</summary><div id="gaf20-metar-raw">—</div></details>
          <div id="gaf20-metar-observed">Observed: —</div>
          <div id="gaf20-metar-status" data-kind="wait">Enter an ICAO in Airport Surface, then select LOAD or REFRESH METAR.</div>
          <div id="gaf20-atis">
            <div id="gaf20-atis-title"><span>ATIS · MESSAGE BUILDER</span><small>INFO <b id="gaf20-atis-letter">A</b></small></div>
            <div id="gaf20-atis-fields">
              <input id="gaf20-atis-runway" maxlength="12" autocomplete="off" placeholder="Active runway" aria-label="Active runway">
              <input id="gaf20-atis-remarks" maxlength="55" autocomplete="off" placeholder="Optional remarks / notes" aria-label="Optional ATIS remarks">
            </div>
            <div id="gaf20-atis-preview">Load a METAR first to generate the ATIS preview.</div>
            <button id="gaf20-atis-publish" type="button" disabled>PUBLISH ATIS TO CHAT</button>
            <div id="gaf20-atis-status" data-kind="wait">Enter the active runway; the ATIS message will be sent to GeoFS chat.</div>
          </div>
        </section>
          </section>
        </div>
      </section>`;
    document.body.appendChild(root);

    const panel = qs('#gaf20-panel');
    const tabButtons = [...root.querySelectorAll('.gaf20-tab')];
    const tabPanels = [...root.querySelectorAll('.gaf20-tab-panel')];
    const activateTab = (name, persist = true) => {
      const valid = ['radar', 'airport', 'tools', 'comms'].includes(name) ? name : 'comms';
      tabButtons.forEach(button => {
        const active = button.dataset.tab === valid;
        button.setAttribute('aria-selected', active ? 'true' : 'false');
        button.tabIndex = active ? 0 : -1;
      });
      tabPanels.forEach(section => { section.hidden = section.dataset.tabPanel !== valid; });
      if (persist) { try { localStorage.setItem('gaf20-active-tab', valid); } catch (_) {} }
    };
    let savedTab = 'comms';
    try { savedTab = localStorage.getItem('gaf20-active-tab') || 'comms'; } catch (_) {}
    activateTab(savedTab, false);
    tabButtons.forEach((button, index) => {
      button.addEventListener('click', () => activateTab(button.dataset.tab));
      button.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        let next = index;
        if (event.key === 'ArrowLeft') next = (index + tabButtons.length - 1) % tabButtons.length;
        if (event.key === 'ArrowRight') next = (index + 1) % tabButtons.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabButtons.length - 1;
        activateTab(tabButtons[next].dataset.tab);
        tabButtons[next].focus();
      });
    });
    qs('#gaf20-toggle').addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      qs('#gaf20-toggle').textContent = panel.hidden ? 'ATC DESK · BETA 4.0 ▸' : 'ATC DESK · BETA 4.0 ▾';
    });

    qs('#gaf20-theme-dark').addEventListener('change', (event) => {
      state.radarDarkTheme = !!event.target.checked;
      applyRadarMapStyle(true);
    });
    qs('#gaf20-theme-hide-bg').addEventListener('change', (event) => {
      state.radarHideBackground = !!event.target.checked;
      applyRadarMapStyle(true);
      const count = state.radarBaseTileLayers.size;
      const note = count
        ? `Geographic background ${state.radarHideBackground ? 'hidden' : 'restored'} (${count} raster layer(s)). Aviation symbols embedded in those same tiles are hidden/restored together.`
        : 'No raster background layer detected; roads may be part of the map renderer.';
      addSystemMessage(note);
    });
    qs('#gaf20-theme-hide-nonavi').addEventListener('change', (event) => {
      state.radarHideNonAviation = !!event.target.checked;
      applyRadarMapStyle(true);
      const count = state.radarNonAviationLayers.size;
      addSystemMessage(count
        ? `${state.radarHideNonAviation ? 'Hidden' : 'Restored'} ${count} separately identified non-aviation overlay layer(s).`
        : 'No separately named non-aviation vector overlays were detected. Use the geographic background filter for roads and details baked into raster tiles.');
    });

    qs('#gaf20-clear').addEventListener('click', () => {
      qs('#gaf20-chat').replaceChildren();
      state.messageCount = 0;
      updateStats();
    });

    qs('#gaf20-poll').addEventListener('click', async () => {
      if (state.busy) return;
      setStatus('Multiplayer update requested…', 'warn');
      await doPoll();
    });

    qs('#gaf20-data-enabled').addEventListener('change', (event) => {
      state.dataBlocksEnabled = !!event.target.checked;
      renderDataBlocks();
    });
    qs('#gaf20-leader-enabled').addEventListener('change', (event) => {
      state.leaderLinesEnabled = !!event.target.checked;
      try { localStorage.setItem('gaf20-leader-lines-enabled', String(state.leaderLinesEnabled)); } catch (_) {}
      renderDataBlocks();
    });
    qs('#gaf20-leader-time').addEventListener('change', (event) => {
      state.leaderMinutes = Number(event.target.value) === 2 ? 2 : 1;
      renderDataBlocks();
    });
    qs('#gaf20-chart-load').addEventListener('click', loadAirportChart);
    qs('#gaf20-icao').addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); loadAirportChart(); } });
    qs('#gaf20-metar-refresh').addEventListener('click', () => loadMetar());
    qs('#gaf20-atis-runway').addEventListener('input', renderAtisPreview);
    qs('#gaf20-atis-remarks').addEventListener('input', renderAtisPreview);
    qs('#gaf20-atis-publish').addEventListener('click', publishAtis);
    qs('#gaf20-message').addEventListener('input', updateMessageHint);
    qs('#gaf20-frequency').addEventListener('input', () => {
      updateMessageHint();
      syncAirportFrequencySelection();
    });
    try {
      const savedComFrequency = localStorage.getItem('gaf48-station-frequency');
      if (savedComFrequency) qs('#gaf20-frequency').value = normalizeComFrequency(savedComFrequency) || '';
    } catch (_) {}
    qs('#gaf20-frequency').addEventListener('change', () => {
      const input = qs('#gaf20-frequency');
      const raw = clean(input.value);
      if (!raw) {
        state.selectedAirportFrequencyId = '';
        qs('#gaf20-channel').value = '';
        updateMessageHint();
        updateComChatHighlights();
        return;
      }
      const freq = normalizeComFrequency(raw);
      if (freq) input.value = freq;
      syncAirportFrequencySelection();
      updateMessageHint();
    });
    qs('#gaf20-channel').addEventListener('change', (event) => {
      if (event.target.value === '') return;
      const index = Number(event.target.value);
      if (!Number.isInteger(index) || index < 0 || !state.airportFrequencies[index]) return;
      setActiveAirportFrequency(state.airportFrequencies[index]);
    });
    updateMessageHint();
    updateComChatHighlights();
    qs('#gaf20-chart-clear').addEventListener('click', clearAirportChart);
    qs('#gaf20-layer-pavements').addEventListener('change', (event) => setAirportLayerVisibility('pavements', event.target.checked));
    qs('#gaf20-layer-runways').addEventListener('change', (event) => setAirportLayerVisibility('runways', event.target.checked));
    qs('#gaf20-layer-taxiways').addEventListener('change', (event) => setAirportLayerVisibility('taxiways', event.target.checked));
    qs('#gaf20-layer-gates').addEventListener('change', (event) => setAirportLayerVisibility('gates', event.target.checked));
    qs('#gaf20-layer-holds').addEventListener('change', (event) => setAirportLayerVisibility('holdingPoints', event.target.checked));
    qs('#gaf20-layer-extended').addEventListener('change', (event) => setAirportLayerVisibility('extendedCenterlines', event.target.checked));
    qs('#gaf20-airport-zoom-in').addEventListener('click', () => zoomAirportMap(1));
    qs('#gaf20-airport-zoom-out').addEventListener('click', () => zoomAirportMap(-1));
    qs('#gaf20-airport-fit').addEventListener('click', fitAirportMap);
    qs('#gaf20-rbl-set-a').addEventListener('click', () => setRblPickTarget('A'));
    qs('#gaf20-rbl-set-b').addEventListener('click', () => setRblPickTarget('B'));
    qs('#gaf20-rbl-clear').addEventListener('click', clearRblMeasurement);
    qs('#gaf20-rbl-variation').addEventListener('input', () => { if (state.rblPointA && state.rblPointB) renderRblMeasurement(); });
    try {
      const lastIcao = localStorage.getItem('gaf20-last-airport-icao') || localStorage.getItem('gaf20-last-metar-icao');
      if (lastIcao && /^[A-Z0-9]{4}$/i.test(lastIcao)) {
        qs('#gaf20-icao').value = lastIcao.toUpperCase();
        window.setTimeout(() => { loadMetar(lastIcao.toUpperCase()); loadAirportFrequencies(lastIcao.toUpperCase()); }, 800);
      }
      const savedAtisLetter = localStorage.getItem('gaf20-atis-letter');
      if (savedAtisLetter && /^[A-Z]$/.test(savedAtisLetter.toUpperCase())) state.atisLetter = savedAtisLetter.toUpperCase();
      const letterNode = qs('#gaf20-atis-letter');
      if (letterNode) letterNode.textContent = state.atisLetter;
      renderAtisPreview();
    } catch (_) {}

    qs('#gaf20-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const messageInput = qs('#gaf20-message');
      const frequencyInput = qs('#gaf20-frequency');
      const message = clean(messageInput.value);
      const frequencyText = clean(frequencyInput.value);
      if (!message) return;

      const env = validateEnvironment();
      if (!env.ok) {
        setStatus(env.message, 'error');
        return;
      }

      // A COM frequency adds voice metadata to a normal readable chat message.
      // Everyone sees the text; only clients tuned to that COM play the voice.
      if (frequencyText) {
        const frequency = normalizeComFrequency(frequencyText);
        if (!frequency) {
          setStatus('Invalid COM frequency: enter a value between 118.000 and 136.975.', 'error');
          return;
        }
        const result = enqueueVirtualComTransmission('T', frequency, message);
        if (!result.ok) {
          setStatus(result.error, 'error');
          return;
        }
        frequencyInput.value = frequency;
        try { localStorage.setItem('gaf48-station-frequency', frequency); } catch (_) {}
        messageInput.value = '';
        updateMessageHint();
        setStatus(`CHAT + VOICE queued · visible to everyone · voice on COM ${frequency} MHz · ${result.count} segment(s).`, 'ok');
        messageInput.focus();
        if (!state.busy) {
          if (state.pollTimer) window.clearTimeout(state.pollTimer);
          doPoll().finally(scheduleNextPoll);
        }
        return;
      }

      const split = splitAtWordBoundaries(message);
      if (split.error || !split.parts.length) {
        setStatus(split.error || 'Invalid message.', 'error');
        return;
      }
      if (state.queue.length + split.parts.length > MAX_QUEUE_MESSAGES) {
        setStatus(`Chat queue is full: ${split.parts.length} free slots are required.`, 'warn');
        return;
      }
      state.queue.push(...split.parts);
      messageInput.value = '';
      updateMessageHint();
      setStatus(split.parts.length > 1
        ? `Public chat message split into ${split.parts.length} parts; sequential sending started.`
        : `Public chat message queued (${Array.from(split.parts[0]).length}/${MAX_CHAT_SEGMENT} characters).`, 'warn');
      messageInput.focus();
      if (!state.busy) {
        if (state.pollTimer) window.clearTimeout(state.pollTimer);
        doPoll().finally(scheduleNextPoll);
      }
    });
  }

  async function waitForApi() {
    const deadline = Date.now() + 60000;
    let lastMessage = 'Waiting for GeoFS Beta 4.0 APIs to load…';
    while (Date.now() < deadline && !state.stopped) {
      const env = validateEnvironment();
      if (env.ok) {
        state.geofs = env.g;
        state.mp = env.mp;
        return env;
      }
      lastMessage = env.message || lastMessage;
      setStatus(lastMessage, lastMessage.startsWith('API Beta 4.0') ? 'warn' : 'wait');
      await new Promise(resolve => window.setTimeout(resolve, 500));
    }
    setStatus(lastMessage || 'Timed out while waiting for GeoFS APIs.', 'error');
    return null;
  }

  async function startPilotCom() {
    const deadline = Date.now() + 60000;
    let geofs = null, mp = null;
    while (Date.now() < deadline && !state.stopped) {
      geofs = window.geofs;
      mp = window.multiplayer;
      if (geofs?.radio?.units?.COM1 && mp && typeof mp.updateCallback === 'function'
          && typeof mp.setChatMessage === 'function' && typeof mp.sendUpdate === 'function'
          && typeof mp.getServerTime === 'function') break;
      await new Promise(resolve => window.setTimeout(resolve, 400));
    }
    if (!geofs || !mp || typeof mp.updateCallback !== 'function') {
      console.error(`[GeoFS ATC Desk ${VERSION}] GeoFS multiplayer/radio APIs were not ready. Reload the simulator after signing in.`);
      return;
    }
    state.geofs = geofs;
    state.mp = mp;
    installVirtualComReceiveHook(mp);
    installPilotChatFrequencyTag(mp);
    installVirtualComAudioUnlock();
    startPilotComMonitor(mp);

    // Human ATC is the default simulator-side mode: no custom overlay is injected.
    // The user's native ATC preference is saved and restored on page exit.
    const atcResult = setHumanAtcOverride(true);
    if (!atcResult.ok) console.warn(`[GeoFS ATC Desk ${VERSION}] Could not disable native AI ATC: ${atcResult.error}`);

    console.info(`[GeoFS ATC Desk ${VERSION}] Pilot integration active with no added simulator panel. Native chat text always visible; voice follows COM1 ${getNativeCom1Frequency() || '(not tuned)'}; native AI ATC ${atcResult.ok ? 'disabled' : 'unchanged'}; voice unlocks on the next normal simulator interaction.`);
    console.info(`[GeoFS ATC Desk ${VERSION}] Voice test available in DevTools: __GAF412_TEST_VOICE__()`);
  }

  async function start() {
    if (PAGE_MODE === 'sim') return startPilotCom();
    if (PAGE_MODE !== 'map') return;
    buildUi();
    addSystemMessage("ATC Desk 4.19 started. Pilot chat frequency metadata is attached to native multiplayer sendUpdate payloads.");
    const env = await waitForApi();
    if (!env) return;
    state.geofs = env.g;
    state.mp = env.mp;
    installVirtualComReceiveHook(env.mp);
    setStatus('GeoFS Beta 4.0 APIs detected · starting chat handshake and native markers…', 'warn');
    state.running = true;
    startDataBlocksRenderer();
    initializeRadarMapStyle();
    initializeRblTool();
    await doPoll();
    if (env.mp.myId && !state.nativeMapUpdaterStarted) startNativeMapUpdater(env.g, env.mp);
    scheduleNextPoll();
    console.info(`[GeoFS ATC Desk ${VERSION}] Unified chat on map.php with airport COM channel presets and service-colored matching-frequency pilot messages; ATC TX has no displayed COM suffix; simulator COM1 tags native chat payloads even when GeoFS bypasses setChatMessage; native AI override on geofs.php. Airport pane order: player markers > runway surfaces > taxiways; Data Blocks 94px wide with larger typography; Leaflet deep zoom ${MAX_MAP_ZOOM}; native GeoFS markers at ${PLAYER_MAP_REFRESH_MS} ms; chat via /update?l=${PROTOCOL}; native ATC View remains off.`);
  }

  window.addEventListener('beforeunload', () => {
    state.stopped = true;
    if (state.virtualComTxTimer) window.clearInterval(state.virtualComTxTimer);
    if (state.virtualComMonitorTimer) window.clearInterval(state.virtualComMonitorTimer);
    if (state.virtualComHumanAtcEnabled || state.virtualComSavedAtc) restoreHumanAtcOriginal();
    if (state.pollTimer) window.clearTimeout(state.pollTimer);
    if (state.metarTimer) window.clearInterval(state.metarTimer);
    if (state.radarThemeTimer) window.clearInterval(state.radarThemeTimer);
    if (state.metarController) { try { state.metarController.abort(); } catch (_) {} }
    state.metarRequestToken++;
    stopDataBlocksRenderer();
    cleanupRblTool();
  }, { once: true });

  start().catch(error => {
    console.error('[GeoFS ATC Desk 4.19] Startup failed:', error);
    setStatus(`Startup failed: ${clean(error?.message || error)}`, 'error');
  });
})();
