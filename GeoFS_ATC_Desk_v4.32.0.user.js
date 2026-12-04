// ==UserScript==
// @name         GeoFS ATC Desk — GeoFS Beta 4.0
// @namespace    https://beta.geo-fs.com/
// @version      4.32.0
// @description  GeoFS Beta 4.0 ATC Desk with one frequency per service, Director support, flexible runway role-play and automatic ATC frequency handoffs.
// @match        https://beta.geo-fs.com/pages/map.php*
// @match        https://beta.geo-fs.com/geofs.php*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.top !== window.self) return;
  if (window.__GEOFS_ATC_DESK_V4300__ || window.__GEOFS_ATC_DESK_V4310__ || window.__GEOFS_ATC_DESK_V4311__ || window.__GEOFS_ATC_DESK_V4320__) {
    console.error('[GeoFS ATC Desk 4.32.0] An older or duplicate GeoFS ATC Desk version is still active. Disable older copies in Tampermonkey and fully reload GeoFS.');
    return;
  }
  window.__GEOFS_ATC_DESK_V4261__ = true; // blocks the previous 4.26.1 build
  window.__GEOFS_ATC_DESK_V4263__ = true;
  window.__GEOFS_ATC_DESK_V4264__ = true;
  window.__GEOFS_ATC_DESK_V4265__ = true;
  window.__GEOFS_ATC_DESK_V4270__ = true;
  window.__GEOFS_ATC_DESK_V4280__ = true;
  window.__GEOFS_ATC_DESK_V4281__ = true; // blocks the previous 4.28.1 build
  window.__GEOFS_ATC_DESK_V4282__ = true; // previous 4.28.2 build
  window.__GEOFS_ATC_DESK_V4283__ = true; // tombstone for 4.28.3
  window.__GEOFS_ATC_DESK_V4290__ = true; // previous 4.29.0 build
  window.__GEOFS_ATC_DESK_V4291__ = true; // previous 4.29.1 build
  window.__GEOFS_ATC_DESK_V4292__ = true;
  window.__GEOFS_ATC_DESK_V4310__ = true;
  window.__GEOFS_ATC_DESK_V4311__ = true;
  window.__GEOFS_ATC_DESK_V4320__ = true;
  window.__GEOFS_ATC_DESK_V4300__ = true;
  window.__GEOFS_ATC_DESK_V426__ = true; // blocks the previous 4.26.0 build
  // Tombstones: prevent older builds from running alongside 4.32.0.
  for (const oldVersion of ['V23','V24','V25','V26','V27','V28','V29','V30','V31','V32','V33','V34','V35','V36','V37','V38','V39','V40','V41','V42','V43','V44','V45','V46','V47','V48','V49','V410','V411','V412','V413','V414','V415','V416','V417','V418','V419','V420','V421','V422','V423','V424','V425','V426','V4261','V4262','V4263','V4264','V4265','V4270','V4281','V4282','V4283','V4290','V4291','V4292','V4300']) {
    window[`__GEOFS_ATC_DESK_${oldVersion}__`] = true;
  }

  const VERSION = '4.32.0';
  const PAGE_MODE = /\/pages\/map\.php$/i.test(location.pathname) ? 'map' : (/\/geofs\.php$/i.test(location.pathname) ? 'sim' : 'unknown');

  // GeoFS keyboard shortcuts are global. Register at document-start and stop
  // keyboard propagation only while an AI ATC form field owns focus; normal
  // browser text editing remains enabled. This prevents T/O/P/R/S and other
  // simulator shortcuts from firing while the pilot types an AI message.
  function shieldAiPanelKeyboard(event) {
    const target = event.target;
    if (!target || target.nodeType !== 1) return;
    const panel = target.closest?.('#gaf426-ai-panel');
    if (!panel) return;
    const control = target.closest?.('input, textarea, select, [contenteditable="true"]');
    if (!control || !panel.contains(control)) return;

    if (event.type === 'keydown') {
      if (event.key === 'Enter' && control.id === 'gaf426-ai-input' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendAiPilotPanelRequest();
      } else if (event.key === 'Enter' && control.id === 'gaf426-ai-icao') {
        event.preventDefault();
        loadAiPilotAirportOverride();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeAiPilotPanel();
      }
    }
    // Do not cancel default text insertion; only keep the event away from
    // GeoFS and other page-level shortcut handlers.
    event.stopImmediatePropagation();
  }
  window.addEventListener('keydown', shieldAiPanelKeyboard, true);
  window.addEventListener('keypress', shieldAiPanelKeyboard, true);
  window.addEventListener('keyup', shieldAiPanelKeyboard, true);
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
  const MAX_CHAT_SEGMENT = 70; // maximum length for each individual multiplayer chat message
  const VCOM_SEGMENT_TEXT = MAX_CHAT_SEGMENT - VCOM_HEADER_LENGTH;
  const VCOM_TARGET_SUFFIX_BASE_LENGTH = 5; // '[TO ' + ']'
  const MAX_QUEUE_MESSAGES = 20; // queued segments, not composed text strings
  const METAR_API_BASE = 'https://datamask.org/api/v1/metar';
  const METAR_REFRESH_MS = 60000; // automatic refresh every minute; the API caches upstream data for 30 s
  const ATC_PRESENCE_HEARTBEAT_MS = 10000;
  const ATC_PRESENCE_LEASE_MS = 35000;
  const ATC_PRESENCE_CLAIM_SETTLE_MS = 5000;
  const ATC_PRESENCE_PROTOCOL = 'GAF23';
  const AI_HOST_HEARTBEAT_MS = 10000;
  const AI_HOST_LEASE_MS = 35000;
  const AI_HOST_CLAIM_SETTLE_MS = 5000;
  const AI_HOST_PROTOCOL = 'GAF24';
  // Set this once in the published userscript after deploying the companion Worker.
  // No player-specific token or API key is required; the model credential stays server-side.
  const AI_ATC_ENDPOINT = 'https://geofs-atc-ai.streamingfidelis.workers.dev/v1/respond';
  const AI_ATC_REQUEST_TIMEOUT_MS = 22000;
  const AI_AIRPORT_COORDINATION_HEARTBEAT_MS = 10000;
  const AI_AIRPORT_COORDINATION_TIMEOUT_MS = 7000;
  const AI_AIRPORT_COORDINATION_ALERT_COOLDOWN_MS = 60000;
  const AI_TRAFFIC_VECTOR_COOLDOWN_MS = 60 * 1000;
  const AI_PRIVATE_MESSAGE_TTL_MS = 30000;
  const AI_PRIVATE_RECONNECT_INITIAL_MS = 2000;
  const AI_PRIVATE_RECONNECT_MAX_MS = 15000;
  const AI_ATC_MAX_GROUND_RANGE_NM = 2.5;
  const AI_ATC_MAX_TOWER_RANGE_NM = 20;
  const AI_ATC_PLAYER_DATA_MAX_AGE_MS = 10000;
  const AI_ATC_PILOT_COOLDOWN_MS = 12000;
  const AI_ATC_SUPPORTED_SERVICES = new Set([
    'CLEARANCE', 'GROUND', 'TOWER', 'APPROACH', 'DEPARTURE', 'CONTROL',
    'DIRECTOR', 'ATIS', 'WEATHER', 'FLIGHT SERVICE', 'RADIO OUTLET', 'CTAF', 'UNICOM', 'RAMP'
  ]);
  // Software context windows for GeoFS role-play only; these are not real-world service volumes.
  const AI_ATC_SERVICE_PROFILES = Object.freeze({
    CLEARANCE: { maxRangeNm: 25, maxAltitudeFt: 18000, requiresChart: false },
    GROUND: { maxRangeNm: 2.5, maxAltitudeFt: 2500, requiresChart: true },
    TOWER: { maxRangeNm: 20, maxAltitudeFt: 15000, requiresChart: false },
    APPROACH: { maxRangeNm: 60, maxAltitudeFt: 35000, requiresChart: false },
    DIRECTOR: { maxRangeNm: 45, maxAltitudeFt: 30000, requiresChart: false },
    DEPARTURE: { maxRangeNm: 60, maxAltitudeFt: 40000, requiresChart: false },
    CONTROL: { maxRangeNm: 120, maxAltitudeFt: 45000, requiresChart: false },
    ATIS: { maxRangeNm: 30, maxAltitudeFt: 30000, requiresChart: false },
    WEATHER: { maxRangeNm: 30, maxAltitudeFt: 30000, requiresChart: false },
    'FLIGHT SERVICE': { maxRangeNm: 120, maxAltitudeFt: 45000, requiresChart: false },
    'RADIO OUTLET': { maxRangeNm: 60, maxAltitudeFt: 40000, requiresChart: false },
    CTAF: { maxRangeNm: 20, maxAltitudeFt: 18000, requiresChart: false },
    UNICOM: { maxRangeNm: 20, maxAltitudeFt: 18000, requiresChart: false },
    RAMP: { maxRangeNm: 3, maxAltitudeFt: 3000, requiresChart: true }
  });

  function aiServiceProfile(service) {
    return AI_ATC_SERVICE_PROFILES[String(service || '').toUpperCase()] || null;
  }

  function isAiHumanOnlyRequest(text) {
    return /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS|take[- ]?off clearance|takeoff clearance|request take[- ]?off clearance|departure clearance|ready for departure|landing clearance|request landing clearance|line[- ]?up|line up and wait|cross(?:ing)? runway|runway crossing|taxi across runway|enter runway|vacate runway|go[- ]?around|cleared to land|cleared for takeoff)\b/i.test(clean(text));
  }

  function aiPresenceService(service) {
    return atcPresenceServiceName(service);
  }
  const AIRPORT_LOCATIONS_URLS = [
    'https://davidmegginson.github.io/ourairports-data/airports.csv',
    'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv'
  ];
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
    virtualComVoiceSettings: null,
    virtualComVoiceStatus: null,
    virtualComVoiceSettingsInitialized: false,
    virtualComFixedVoice: null,
    virtualComAudioContext: null,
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
    atcPresencePeers: new Map(),
    atcPresencePacketDedup: new Map(),
    atcPresenceTimer: null,
    atcPresenceSessionId: `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase(),
    atcPresenceSelectedFrequencyId: '',
    atcPresence: { status: 'idle', station: null, controllerId: '', sessionId: '', claimAt: 0, settleUntil: 0, lastHeartbeatAt: 0, claimSentAccepted: false, lastStatus: 'Select an airport frequency to request a controller position.' },
    aiHostPeers: new Map(),
    aiHostPacketDedup: new Map(),
    aiHostTimer: null,
    aiHostSessionId: `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase(),
    aiHost: { status: 'idle', icao: '', controllerId: '', sessionId: '', claimAt: 0, settleUntil: 0, lastHeartbeatAt: 0, claimSentAccepted: false, lastStatus: 'AI dispatcher is waiting for an airport and Worker configuration.' },
    aiInFlightMessages: new Set(),
    aiPilotLastResponseAt: new Map(),
    approachVectorSession: null,
    approachVectorTimer: null,
    approachVectorBusy: false,
    aiTrafficVectorInFlight: false,
    aiTrafficVectorLastIssuedAt: new Map(),
    aiApproachTrafficConflict: null,
    aiDepartureSession: null,
    aiDepartureProactiveInFlight: false,
    aiDepartureSetupPrompted: new Set(),
    aiLastResponseAt: 0,
    aiLastError: '',
    aiWorkerReady: false,
    aiWorkerLastCheckAt: 0,
    aiWorkerCheckInFlight: false,
    aiPrivateSockets: new Map(),
    aiPrivateMonitorTimer: null,
    aiPrivateWaitingForIdsLogged: false,
    aiPrivateReconnectTimers: new Map(),
    aiPrivateReconnectDelayMs: new Map(),
    aiPrivateSeenMessages: new Set(),
    aiDispatcherSocket: null,
    aiDispatcherMonitorTimer: null,
    aiDispatcherReconnectTimer: null,
    aiDispatcherReconnectDelayMs: AI_PRIVATE_RECONNECT_INITIAL_MS,
    aiDispatcherChannelReady: false,
    aiDispatcherSeenRequests: new Set(),
    aiPanelMessages: [],
    aiPanelMode: 'unknown',
    aiPanelHumanOwnerKey: '',
    aiPanelPending: false,
    aiPanelActiveRequestId: '',
    aiPanelLastFrequency: '',
    aiPanelPendingTimer: null,
    aiPanelUiReady: false,
    aiPanelToolbarObserver: null,
    aiPanelOpen: false,
    aiPilotAirportContext: null,
    aiPilotAirportContextPromise: null,
    aiPilotAirportContextAt: 0,
    aiPilotAirportContextTimer: null,
    aiPilotAirportFrequencyDirectory: null,
    aiPilotAirportFrequencyDirectoryPromise: null,
    aiAirportCoordinationTimer: null,
    aiAirportCoordinationInFlight: false,
    aiAirportCoordinationLastAlert: new Map(),
    aiAirportCoordinationLastQueues: new Map(),
    aiPilotManualIcao: '',
    aiPilotPreferredStationIcao: '',
    aiPilotAirportLocations: null,
    aiPilotAirportLocationsPromise: null,
    aiWorkerHealthTimer: null,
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

  // Multiplayer ATC presence signalling. These short control frames travel
  // through GeoFS' existing chat transport and are filtered by 4.25+ clients.
  // Human position leases take priority over the Cloudflare multi-service AI dispatcher.
  const ATC_PRESENCE_SERVICE_CODES = Object.freeze({
    TOWER: 'TWR', GROUND: 'GND', APPROACH: 'APP', DIRECTOR: 'DIR', DEPARTURE: 'DEP',
    CLEARANCE: 'CLR', ATIS: 'ATIS', WEATHER: 'WX', CONTROL: 'CTR',
    'FLIGHT SERVICE': 'FSS', FLIGHT_SERVICE: 'FSS', 'RADIO OUTLET': 'RCO', RADIO_OUTLET: 'RCO',
    CTAF: 'CTAF', UNICOM: 'UNI', RAMP: 'RMP'
  });
  const ATC_PRESENCE_SERVICE_NAMES = Object.freeze({
    TWR: 'TOWER', GND: 'GROUND', APP: 'APPROACH', DIR: 'DIRECTOR', DEP: 'DEPARTURE',
    CLR: 'CLEARANCE', ATIS: 'ATIS', WX: 'WEATHER', CTR: 'CONTROL',
    FSS: 'FLIGHT_SERVICE', RCO: 'RADIO_OUTLET', CTAF: 'CTAF', UNI: 'UNICOM', RMP: 'RAMP'
  });

  function atcPresenceServiceCode(value) {
    const key = String(value || '').toUpperCase().replace(/_/g, ' ');
    return ATC_PRESENCE_SERVICE_CODES[key] || 'OTH';
  }

  function atcPresenceServiceName(value) {
    const code = atcPresenceServiceCode(value);
    return ATC_PRESENCE_SERVICE_NAMES[code] || 'OTHER';
  }

  function parseAtcPresencePacket(rawValue) {
    const raw = decode(rawValue);
    if (!raw.startsWith(`${ATC_PRESENCE_PROTOCOL}|P|`)) return null;
    const parts = raw.split('|');
    if (parts.length !== 9 || parts[0] !== ATC_PRESENCE_PROTOCOL || parts[1] !== 'P') return null;
    const action = parts[2];
    const icao = parts[3].toUpperCase();
    const serviceCode = parts[4].toUpperCase();
    const service = ATC_PRESENCE_SERVICE_NAMES[serviceCode] || (serviceCode === 'OTH' ? 'OTHER' : '');
    const frequency = normalizeComFrequency(parts[5]);
    const controllerId = parts[6].replace(/[^a-z0-9_-]/gi, '').slice(0, 12);
    const sessionId = parts[7].replace(/[^a-z0-9_-]/gi, '').slice(0, 8);
    const claimAtSeconds = Number(parts[8]);
    if (!['C', 'H', 'R'].includes(action) || !/^[A-Z0-9]{4}$/.test(icao)
      || !service || !frequency || !controllerId || !sessionId
      || !Number.isFinite(claimAtSeconds) || claimAtSeconds <= 0) return null;
    return { action, icao, service, frequency, controllerId, sessionId, claimAt: claimAtSeconds * 1000 };
  }

  function atcPresenceStationKey(station) {
    if (!station) return '';
    return `${station.icao}|${atcPresenceServiceName(station.service)}|${station.frequency}`;
  }

  function atcPresenceOwnerKey(controllerId, sessionId) {
    return `${controllerId}|${sessionId}`;
  }

  function localAtcPresenceControllerId() {
    return String(state.mp?.myId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 12);
  }

  function atcPresenceServerTime() {
    try {
      const raw = Number(state.mp?.getServerTime?.());
      if (Number.isFinite(raw) && raw > 0) return raw < 1e11 ? raw * 1000 : raw;
    } catch (_) {}
    return Date.now();
  }

  function currentAtcPresenceStation() {
    const item = state.airportFrequencies.find(entry => entry.id === state.atcPresenceSelectedFrequencyId);
    if (!item || !/^[A-Z0-9]{4}$/.test(item.icao || '')) return null;
    return {
      icao: item.icao,
      service: atcPresenceServiceName(item.service),
      frequency: normalizeComFrequency(item.frequency),
      label: String(item.service || 'ATC').toUpperCase(),
      description: item.description || ''
    };
  }

  function makeAtcPresencePacket(action, station, claimAt) {
    const controllerId = localAtcPresenceControllerId();
    if (!controllerId || !station || !['C', 'H', 'R'].includes(action)) return '';
    const service = atcPresenceServiceCode(station.service);
    const sessionId = String(state.atcPresenceSessionId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 8);
    const claimAtSeconds = Math.floor((Number(claimAt) || atcPresenceServerTime()) / 1000);
    const packet = [ATC_PRESENCE_PROTOCOL, 'P', action, station.icao, service,
      normalizeComFrequency(station.frequency), controllerId, sessionId,
      String(claimAtSeconds)].join('|');
    return packet.length <= 70 ? packet : '';
  }

  function queueAtcPresencePacket(action, station, claimAt) {
    const packet = makeAtcPresencePacket(action, station, claimAt);
    if (!packet) return false;
    // Coalesce queued heartbeats: a slow /update response must not create a backlog.
    if (action === 'H') {
      const existing = state.virtualComQueue.findIndex(value => {
        const parsed = parseAtcPresencePacket(value);
        return parsed?.action === 'H' && parsed.controllerId === localAtcPresenceControllerId()
          && parsed.sessionId === state.atcPresenceSessionId
          && atcPresenceStationKey(parsed) === atcPresenceStationKey(station);
      });
      if (existing >= 0) {
        state.virtualComQueue[existing] = packet;
        return true;
      }
    }
    if (state.virtualComQueue.length >= 24) return false;
    state.virtualComQueue.push(packet);
    return true;
  }

  function getAtcPresenceStationPeers(stationKey) {
    let peers = state.atcPresencePeers.get(stationKey);
    if (!peers) state.atcPresencePeers.set(stationKey, peers = new Map());
    return peers;
  }

  function pruneAtcPresencePeers(now = Date.now()) {
    for (const [stationKey, peers] of state.atcPresencePeers) {
      for (const [ownerKey, record] of peers) {
        if (now - record.lastSeenAt > ATC_PRESENCE_LEASE_MS) peers.delete(ownerKey);
      }
      if (!peers.size) state.atcPresencePeers.delete(stationKey);
    }
    for (const [key, seenAt] of state.atcPresencePacketDedup) {
      if (now - seenAt > 60000) state.atcPresencePacketDedup.delete(key);
    }
  }

  function getAtcPresenceOwner(station) {
    const key = atcPresenceStationKey(station);
    const peers = state.atcPresencePeers.get(key);
    if (!peers?.size) return null;
    const now = Date.now();
    const live = [...peers.values()].filter(record => now - record.lastSeenAt <= ATC_PRESENCE_LEASE_MS);
    live.sort((a, b) => a.claimAt - b.claimAt || a.controllerId.localeCompare(b.controllerId) || a.sessionId.localeCompare(b.sessionId));
    return live[0] || null;
  }

  function localAtcPresenceIdentity() {
    return atcPresenceOwnerKey(localAtcPresenceControllerId(), state.atcPresenceSessionId);
  }

  function rememberAtcPresencePacket(item, packet) {
    if (!packet) return false;
    const rawUid = clean(item?.uid || '');
    const fingerprint = `${rawUid}|${packet.action}|${packet.icao}|${packet.service}|${packet.frequency}|${packet.controllerId}|${packet.sessionId}|${packet.claimAt}`;
    const now = Date.now();
    const previous = state.atcPresencePacketDedup.get(fingerprint);
    if (previous && now - previous < 1500) return true;
    state.atcPresencePacketDedup.set(fingerprint, now);

    const station = { icao: packet.icao, service: packet.service, frequency: packet.frequency };
    const stationKey = atcPresenceStationKey(station);
    const ownerKey = atcPresenceOwnerKey(packet.controllerId, packet.sessionId);
    const peers = getAtcPresenceStationPeers(stationKey);
    const localId = String(state.mp?.myId || '');
    const isLocal = packet.controllerId === localId && packet.sessionId === state.atcPresenceSessionId;

    if (packet.action === 'R') {
      peers.delete(ownerKey);
      if (!peers.size) state.atcPresencePeers.delete(stationKey);
    } else {
      // A repeated controller ID with a new session supersedes its older session.
      for (const [otherKey, record] of peers) {
        if (record.controllerId === packet.controllerId && otherKey !== ownerKey) peers.delete(otherKey);
      }
      const existing = peers.get(ownerKey);
      peers.set(ownerKey, {
        controllerId: packet.controllerId,
        sessionId: packet.sessionId,
        claimAt: existing?.claimAt || packet.claimAt,
        lastSeenAt: now,
        callsign: decode(item?.cs || (isLocal ? currentVirtualComCallsign() : 'HUMAN ATC')).slice(0, 24),
        local: isLocal
      });
    }

    if (PAGE_MODE === 'map') {
      arbitrateLocalAtcPresence(stationKey);
      renderAtcPresenceUi();
    } else if (PAGE_MODE === 'sim') {
      // React immediately to a human claim/heartbeat/release; the monitor is
      // retained as a fallback for lease expiry and missed multiplayer frames.
      refreshAiPilotHumanPresence();
    }
    return true;
  }

  function arbitrateLocalAtcPresence(stationKey) {
    const local = state.atcPresence;
    if (!local.station || atcPresenceStationKey(local.station) !== stationKey || !['pending', 'active'].includes(local.status)) return;
    const winner = getAtcPresenceOwner(local.station);
    if (!winner) return;
    const localIdentity = localAtcPresenceIdentity();
    const winnerIdentity = atcPresenceOwnerKey(winner.controllerId, winner.sessionId);
    if (winnerIdentity !== localIdentity) {
      const station = local.station;
      const claimAt = local.claimAt;
      queueAtcPresencePacket('R', station, claimAt);
      const peers = state.atcPresencePeers.get(stationKey);
      peers?.delete(localIdentity);
      if (peers && !peers.size) state.atcPresencePeers.delete(stationKey);
      local.status = 'idle';
      local.station = null;
      local.controllerId = '';
      local.sessionId = '';
      local.claimAt = 0;
      local.settleUntil = 0;
      local.claimSentAccepted = false;
      local.lastStatus = `Position assigned to ${winner.callsign || winner.controllerId}; your claim was not accepted.`;
    }
  }

  function renderAtcPositionOptions() {
    const select = qs('#gaf23-atc-position');
    const airportNode = qs('#gaf23-atc-airport');
    if (!select) return;
    if (airportNode) airportNode.textContent = state.airportFrequencyIcao || 'No airport loaded';
    const previous = state.atcPresenceSelectedFrequencyId;
    select.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = state.airportFrequencies.length ? 'Select controller position…' : 'Load an airport first…';
    select.appendChild(placeholder);
    state.airportFrequencies.forEach((item, index) => {
      const option = document.createElement('option');
      option.value = item.id;
      option.textContent = `${item.service} · ${item.frequency} MHz`;
      option.style.color = item.color || '#cfe5f7';
      select.appendChild(option);
    });
    const preferred = state.airportFrequencies.find(item => item.id === previous)
      || state.airportFrequencies.find(item => item.frequency === selectedMapComFrequency())
      || state.airportFrequencies.find(item => item.service === 'TOWER')
      || state.airportFrequencies[0];
    state.atcPresenceSelectedFrequencyId = preferred?.id || '';
    select.value = state.atcPresenceSelectedFrequencyId;
    renderAtcPresenceUi();
  }

  function renderAtcPresenceUi() {
    if (PAGE_MODE !== 'map') return;
    const select = qs('#gaf23-atc-position');
    const status = qs('#gaf23-atc-status');
    const roster = qs('#gaf23-atc-roster');
    const take = qs('#gaf23-atc-take');
    const release = qs('#gaf23-atc-release');
    if (!status || !roster) return;
    pruneAtcPresencePeers();
    const station = currentAtcPresenceStation();
    const stationOwner = station ? getAtcPresenceOwner(station) : null;
    if (take) take.disabled = !station || !localAtcPresenceControllerId() || ['pending', 'active'].includes(state.atcPresence.status) || !!stationOwner;
    if (release) release.disabled = !['pending', 'active'].includes(state.atcPresence.status);
    if (select) select.disabled = ['pending', 'active'].includes(state.atcPresence.status);

    let statusText = state.atcPresence.lastStatus;
    let statusKind = 'wait';
    if (state.atcPresence.status === 'pending') {
      statusText = `Claiming ${state.atcPresence.station?.service || 'ATC'} · waiting for position arbitration…`;
      statusKind = 'wait';
    } else if (state.atcPresence.status === 'active') {
      statusText = `YOU CONTROL ${state.atcPresence.station.service} ${state.atcPresence.station.frequency} MHz · heartbeat active`;
      statusKind = 'ok';
    } else if (station) {
      const owner = getAtcPresenceOwner(station);
      if (owner) {
        statusText = `${owner.callsign || owner.controllerId} controls ${station.service} ${station.frequency} MHz.`;
        statusKind = 'warn';
      } else {
        statusText = `${station.service} ${station.frequency} MHz is unstaffed. AI is available for this position when its service data are ready.`;
        statusKind = 'ok';
      }
    }
    status.textContent = statusText;
    status.dataset.kind = statusKind;
    roster.replaceChildren();
    if (!state.airportFrequencies.length) {
      const empty = document.createElement('div');
      empty.className = 'gaf23-atc-empty';
      empty.textContent = 'Load an airport in AIRPORT to discover its controller positions.';
      roster.appendChild(empty);
      return;
    }
    for (const item of state.airportFrequencies) {
      const owner = getAtcPresenceOwner({ icao: item.icao, service: atcPresenceServiceName(item.service), frequency: item.frequency });
      const row = document.createElement('div');
      row.className = 'gaf23-atc-roster-row';
      const left = document.createElement('span');
      left.className = 'gaf23-atc-roster-name';
      left.textContent = `${item.service} · ${item.frequency}`;
      const right = document.createElement('b');
      if (owner) {
        right.textContent = `${owner.callsign || owner.controllerId} · HUMAN`;
        right.dataset.kind = 'human';
      } else if (AI_ATC_SUPPORTED_SERVICES.has(String(item.service || '').toUpperCase()) && state.aiWorkerReady) {
        right.textContent = 'AI ATC · CLOUD';
        right.dataset.kind = 'ai';
      } else {
        right.textContent = 'UNSTAFFED';
        right.dataset.kind = 'free';
      }
      row.append(left, right);
      roster.appendChild(row);
    }
  }

  function requestAtcTakeover() {
    if (PAGE_MODE !== 'map') return;
    const station = currentAtcPresenceStation();
    const controllerId = localAtcPresenceControllerId();
    if (!station || !controllerId) {
      state.atcPresence.lastStatus = 'Load an airport and wait for the multiplayer session ID before taking a position.';
      renderAtcPresenceUi();
      return;
    }
    const existingOwner = getAtcPresenceOwner(station);
    if (existingOwner) {
      state.atcPresence.lastStatus = `${existingOwner.callsign || existingOwner.controllerId} already controls this position.`;
      renderAtcPresenceUi();
      return;
    }
    if (['pending', 'active'].includes(state.atcPresence.status)) return;

    const claimAt = atcPresenceServerTime();
    const local = state.atcPresence;
    local.status = 'pending';
    local.station = station;
    local.controllerId = controllerId;
    local.sessionId = state.atcPresenceSessionId;
    local.claimAt = claimAt;
    local.settleUntil = Date.now() + ATC_PRESENCE_CLAIM_SETTLE_MS;
    local.lastHeartbeatAt = Date.now();
    local.claimSentAccepted = false;
    local.lastStatus = 'Takeover request sent; waiting for other controllers to confirm position ownership.';
    const stationKey = atcPresenceStationKey(station);
    getAtcPresenceStationPeers(stationKey).set(localAtcPresenceIdentity(), {
      controllerId, sessionId: local.sessionId, claimAt, lastSeenAt: Date.now(),
      callsign: currentVirtualComCallsign(), local: true
    });
    if (!queueAtcPresencePacket('C', station, claimAt)) {
      getAtcPresenceStationPeers(stationKey).delete(localAtcPresenceIdentity());
      local.status = 'idle'; local.station = null; local.controllerId = ''; local.sessionId = ''; local.claimAt = 0;
      local.claimSentAccepted = false;
      local.lastStatus = 'Unable to queue the takeover request: multiplayer queue is full.';
    }
    renderAtcPresenceUi();
  }

  function releaseAtcPosition(reason = 'Controller released the position.') {
    const local = state.atcPresence;
    if (!['pending', 'active'].includes(local.status) || !local.station) return false;
    const station = local.station;
    const stationKey = atcPresenceStationKey(station);
    const identity = localAtcPresenceIdentity();
    state.virtualComQueue = state.virtualComQueue.filter(value => {
      const parsed = parseAtcPresencePacket(value);
      return !(parsed && ['C', 'H'].includes(parsed.action)
        && parsed.controllerId === local.controllerId && parsed.sessionId === local.sessionId
        && atcPresenceStationKey(parsed) === stationKey);
    });
    const releasePacket = makeAtcPresencePacket('R', station, local.claimAt);
    if (releasePacket) state.virtualComQueue.unshift(releasePacket);
    const peers = state.atcPresencePeers.get(stationKey);
    peers?.delete(identity);
    if (peers && !peers.size) state.atcPresencePeers.delete(stationKey);
    local.status = 'idle';
    local.station = null;
    local.controllerId = '';
    local.sessionId = '';
    local.claimAt = 0;
    local.settleUntil = 0;
    local.claimSentAccepted = false;
    local.lastStatus = reason;
    renderAtcPresenceUi();
    return true;
  }

  function maintainAtcPresence() {
    if (state.stopped || PAGE_MODE !== 'map') return;
    pruneAtcPresencePeers();
    const local = state.atcPresence;
    if (local.status === 'pending' && Date.now() >= local.settleUntil) {
      const winner = getAtcPresenceOwner(local.station);
      const localIdentity = localAtcPresenceIdentity();
      if (!local.claimSentAccepted) {
        state.virtualComQueue = state.virtualComQueue.filter(value => {
          const parsed = parseAtcPresencePacket(value);
          return !(parsed?.action === 'C' && parsed.controllerId === local.controllerId
            && parsed.sessionId === local.sessionId && atcPresenceStationKey(parsed) === atcPresenceStationKey(local.station));
        });
        const peers = state.atcPresencePeers.get(atcPresenceStationKey(local.station));
        peers?.delete(localIdentity);
        if (peers && !peers.size) state.atcPresencePeers.delete(atcPresenceStationKey(local.station));
        local.status = 'idle';
        local.station = null;
        local.controllerId = '';
        local.sessionId = '';
        local.claimAt = 0;
        local.claimSentAccepted = false;
        local.lastStatus = 'Takeover request was not acknowledged by GeoFS. Check the multiplayer connection and try again.';
      } else if (winner && atcPresenceOwnerKey(winner.controllerId, winner.sessionId) === localIdentity) {
        local.status = 'active';
        local.lastHeartbeatAt = Date.now();
        local.lastStatus = `Human control acquired for ${local.station.service}.`;
      } else if (winner) {
        arbitrateLocalAtcPresence(atcPresenceStationKey(local.station));
      } else {
        local.status = 'idle';
        local.station = null;
        local.controllerId = '';
        local.sessionId = '';
        local.claimAt = 0;
        local.claimSentAccepted = false;
        local.lastStatus = 'Takeover request expired before ownership could be confirmed.';
      }
    }
    if (local.status === 'active') {
      const owner = getAtcPresenceOwner(local.station);
      const localIdentity = localAtcPresenceIdentity();
      if (!owner) {
        local.status = 'idle';
        local.station = null;
        local.controllerId = '';
        local.sessionId = '';
        local.claimAt = 0;
        local.claimSentAccepted = false;
        local.lastStatus = 'Controller presence lease expired. The position is now unstaffed.';
      } else if (atcPresenceOwnerKey(owner.controllerId, owner.sessionId) !== localIdentity) {
        arbitrateLocalAtcPresence(atcPresenceStationKey(local.station));
      } else if (Date.now() - local.lastHeartbeatAt >= ATC_PRESENCE_HEARTBEAT_MS) {
        queueAtcPresencePacket('H', local.station, local.claimAt);
      }
    }
    renderAtcPresenceUi();
  }

  function startAtcPresenceManager() {
    if (PAGE_MODE !== 'map') return;
    if (state.atcPresenceTimer) window.clearInterval(state.atcPresenceTimer);
    state.atcPresenceTimer = window.setInterval(maintainAtcPresence, 1000);
    renderAtcPositionOptions();
  }

  // Legacy 4.26.0 browser-host election retained for backwards compatibility.
  // 4.26.3 processes pilot AI requests directly inside Cloudflare; this host is no longer started.
  function isAiEndpointConfigured() {
    return typeof AI_ATC_ENDPOINT === 'string'
      && /^https:\/\//i.test(AI_ATC_ENDPOINT)
      && !/YOUR-AI-WORKER|example\.workers\.dev/i.test(AI_ATC_ENDPOINT);
  }

  function getAiApiUrl(pathname) {
    if (!isAiEndpointConfigured()) return '';
    try {
      const url = new URL(AI_ATC_ENDPOINT);
      url.pathname = pathname;
      url.search = '';
      url.hash = '';
      return url.toString();
    } catch (_) { return ''; }
  }

  function getLocalAiRecipientIds() {
    const values = [state.mp?.myId, state.geofs?.userRecord?.id]
      .filter(value => value != null && String(value).trim())
      .map(value => aiRecipientKey(value));
    return [...new Set(values)].filter(value => /^[a-z0-9]{1,16}$/i.test(value));
  }

  function aiPrivateSocketUrl(recipientId) {
    const endpoint = getAiApiUrl('/v1/connect');
    if (!endpoint) return '';
    const url = new URL(endpoint);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('recipientId', recipientId);
    return url.toString();
  }

  function handleAiPrivateMessage(rawMessage, connectedRecipientId) {
    let packet;
    try { packet = typeof rawMessage === 'string' ? JSON.parse(rawMessage) : rawMessage; }
    catch (_) { return; }
    if (!packet || !['GAF_AI_VOICE', 'GAF_AI_PANEL'].includes(packet.type)) return;
    const messageId = clean(packet.messageId || '');
    const frequency = normalizeComFrequency(packet.frequency || '');
    const text = clean(packet.text || '');
    const createdAt = Number(packet.createdAt || 0);
    const age = Date.now() - createdAt;
    if (!messageId || !frequency || !text || text.length > 220
      || !Number.isFinite(createdAt) || age < -5000 || age > AI_PRIVATE_MESSAGE_TTL_MS) return;
    if (!getLocalAiRecipientIds().includes(connectedRecipientId)) return;
    if (state.aiPrivateSeenMessages.has(messageId)) return;
    state.aiPrivateSeenMessages.add(messageId);
    if (state.aiPrivateSeenMessages.size > 500) state.aiPrivateSeenMessages.clear();

    if (packet.type === 'GAF_AI_PANEL') {
      const mode = ['AI', 'HUMAN', 'HUMAN_REQUIRED'].includes(String(packet.mode || '').toUpperCase())
        ? String(packet.mode).toLowerCase() : 'ai';
      appendAiPilotPanelMessage(clean(packet.author || `AI ${packet.service || 'ATC'}`), text, frequency, mode);
      const currentFrequency = getNativeCom1Frequency();
      const completesCurrentRequest = frequency === currentFrequency
        && (!state.aiPanelActiveRequestId || messageId.startsWith(`${state.aiPanelActiveRequestId}|`));
      if (completesCurrentRequest) {
        state.aiPanelPending = false;
        state.aiPanelActiveRequestId = '';
        if (state.aiPanelPendingTimer) window.clearTimeout(state.aiPanelPendingTimer);
        state.aiPanelPendingTimer = null;
        state.aiPanelMode = mode === 'human' ? 'human' : 'ai';
        setAiPilotPanelStatus(mode === 'human' ? 'HUMAN ATC ACTIVE · use multiplayer chat' : `AI ${String(packet.service || 'ATC').toUpperCase()} · private conversation`, mode === 'human' ? 'human' : 'ok');
      }
      if (packet.speak === true && mode !== 'human' && state.virtualComReceiveEnabled && currentFrequency === frequency) {
        enqueueVirtualComSpeech(text, frequency, clean(packet.author || 'AI ATC'), false, true);
      }
      refreshAiPilotPanel();
      return;
    }

    // Legacy voice-only packet support. Current 4.26.3 panel replies use direct HTTPS.
    const tuned = getNativeCom1Frequency();
    if (!state.virtualComReceiveEnabled || !tuned || tuned !== frequency) return;
    enqueueVirtualComSpeech(text, frequency, clean(packet.author || 'AI ATC'), false, true);
    console.info(`[GeoFS ATC Desk ${VERSION}] Private AI voice received on COM ${frequency} (${connectedRecipientId}).`);
  }

  function scheduleAiPrivateReconnect(recipientId) {
    if (state.stopped || state.aiPrivateReconnectTimers.has(recipientId)) return;
    const delay = state.aiPrivateReconnectDelayMs.get(recipientId) || AI_PRIVATE_RECONNECT_INITIAL_MS;
    const timer = window.setTimeout(() => {
      state.aiPrivateReconnectTimers.delete(recipientId);
      connectAiPrivateRecipient(recipientId);
    }, delay);
    state.aiPrivateReconnectTimers.set(recipientId, timer);
    state.aiPrivateReconnectDelayMs.set(recipientId, Math.min(AI_PRIVATE_RECONNECT_MAX_MS, Math.round(delay * 1.7)));
  }

  function connectAiPrivateRecipient(recipientId) {
    if (PAGE_MODE !== 'sim' || state.stopped || !isAiEndpointConfigured()) return false;
    const existing = state.aiPrivateSockets.get(recipientId);
    if (existing && [window.WebSocket.CONNECTING, window.WebSocket.OPEN].includes(existing.readyState)) return true;
    const url = aiPrivateSocketUrl(recipientId);
    if (!url || typeof window.WebSocket !== 'function') return false;
    let socket;
    try { socket = new window.WebSocket(url); }
    catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Private AI channel could not start:`, error);
      scheduleAiPrivateReconnect(recipientId);
      return false;
    }
    state.aiPrivateSockets.set(recipientId, socket);
    socket.onopen = () => {
      if (state.aiPrivateSockets.get(recipientId) !== socket) return;
      state.aiPrivateReconnectDelayMs.set(recipientId, AI_PRIVATE_RECONNECT_INITIAL_MS);
      setAiPilotPanelStatus('PRIVATE AI LINK CONNECTED · tune COM1 and send a request', 'ok');
      console.info(`[GeoFS ATC Desk ${VERSION}] Private AI panel channel connected (${recipientId}).`);
    };
    socket.onmessage = event => {
      if (state.aiPrivateSockets.get(recipientId) !== socket) return;
      handleAiPrivateMessage(event.data, recipientId);
    };
    socket.onerror = () => {
      // Keep the detailed close code/reason in onclose; browsers intentionally
      // expose little detail in the WebSocket error event.
      console.warn(`[GeoFS ATC Desk ${VERSION}] Private AI WebSocket error for recipient ${recipientId}; waiting for close details.`);
    };
    socket.onclose = event => {
      if (state.aiPrivateSockets.get(recipientId) === socket) state.aiPrivateSockets.delete(recipientId);
      if (!state.stopped) {
        console.warn(`[GeoFS ATC Desk ${VERSION}] Private AI WebSocket closed for recipient ${recipientId} (code ${event?.code || 'unknown'}${event?.reason ? `, ${clean(event.reason)}` : ''}); reconnecting.`);
        scheduleAiPrivateReconnect(recipientId);
      }
    };
    return true;
  }

  function startAiPrivateChannel() {
    if (PAGE_MODE !== 'sim' || !isAiEndpointConfigured()) return false;

    // GeoFS may expose its multiplayer ID after the radio APIs become ready.
    // Keep checking briefly/periodically so an initially empty ID does not
    // permanently prevent the private voice WebSocket from opening.
    const connectAvailableRecipients = () => {
      if (state.stopped) return;
      const ids = getLocalAiRecipientIds();
      if (!ids.length) {
        if (!state.aiPrivateWaitingForIdsLogged) {
          console.info(`[GeoFS ATC Desk ${VERSION}] Waiting for GeoFS multiplayer/account ID before connecting the private AI voice channel.`);
          state.aiPrivateWaitingForIdsLogged = true;
        }
        return;
      }
      state.aiPrivateWaitingForIdsLogged = false;
      for (const recipientId of ids) connectAiPrivateRecipient(recipientId);
    };

    connectAvailableRecipients();
    if (!state.aiPrivateMonitorTimer) {
      state.aiPrivateMonitorTimer = window.setInterval(connectAvailableRecipients, 2000);
    }
    return true;
  }

  function stopAiPrivateChannel() {
    if (state.aiPrivateMonitorTimer) window.clearInterval(state.aiPrivateMonitorTimer);
    state.aiPrivateMonitorTimer = null;
    for (const timer of state.aiPrivateReconnectTimers.values()) window.clearTimeout(timer);
    state.aiPrivateReconnectTimers.clear();
    for (const socket of state.aiPrivateSockets.values()) {
      try { socket.onclose = null; socket.close(1000, 'GeoFS ATC Desk closed'); } catch (_) {}
    }
    state.aiPrivateSockets.clear();
  }

  async function deliverAiPrivateMessage(targetPlayerId, frequencyValue, message, messageId, icao, service) {
    const frequency = normalizeComFrequency(frequencyValue);
    const recipientId = aiRecipientKey(targetPlayerId);
    const text = clean(message);
    if (!frequency || !recipientId || !text || text.length > 220) {
      return { ok: false, error: 'Invalid private AI voice payload.' };
    }
    const endpoint = getAiApiUrl('/v1/deliver');
    if (!endpoint) return { ok: false, error: 'AI private voice endpoint is not configured.' };
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          recipientId, messageId: clean(messageId || '').slice(0, 180),
          frequency, text, icao: String(icao || '').toUpperCase(),
          service: String(service || '').toUpperCase(), author: String(service || 'ATC').toUpperCase()
        }),
        signal: controller.signal
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) {
        throw new Error(result?.error || `Private AI delivery HTTP ${response.status}`);
      }
      return { ok: true, queued: !!result.queued, delivered: Number(result.delivered || 0) };
    } catch (error) {
      return { ok: false, error: clean(error?.name === 'AbortError' ? 'Private AI delivery timed out.' : error?.message || error) };
    } finally { window.clearTimeout(timeout); }
  }

  async function deliverAiPanelMessage(recipientIdValue, frequencyValue, message, messageId, icao, service, mode = 'AI', speak = true, extra = {}) {
    const recipientId = String(recipientIdValue || '').toLowerCase();
    const frequency = normalizeComFrequency(frequencyValue);
    const text = clean(message);
    if (!/^[a-z0-9]{1,16}$/.test(recipientId) || !frequency || !text || text.length > 220) {
      return { ok: false, error: 'Invalid private AI panel payload.' };
    }
    const endpoint = getAiApiUrl('/v1/deliver');
    if (!endpoint) return { ok: false, error: 'AI private panel endpoint is not configured.' };
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({
          recipientId, messageId: clean(messageId || '').slice(0, 180), frequency, text,
          icao: String(icao || '').toUpperCase(), service: String(service || '').toUpperCase(),
          author: `AI ${String(service || 'ATC').toUpperCase()}`,
          messageType: 'GAF_AI_PANEL', mode: String(mode || 'AI').toUpperCase(), speak: !!speak,
          suggestedFrequency: normalizeComFrequency(extra.suggestedFrequency || '')
        }),
        signal: controller.signal
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true) throw new Error(result?.error || `Private AI panel delivery HTTP ${response.status}`);
      return { ok: true, queued: !!result.queued, delivered: Number(result.delivered || 0) };
    } catch (error) {
      return { ok: false, error: clean(error?.name === 'AbortError' ? 'Private AI panel delivery timed out.' : error?.message || error) };
    } finally { window.clearTimeout(timeout); }
  }

  function parseAiHostPacket(rawValue) {
    const raw = decode(rawValue);
    if (!raw.startsWith(`${AI_HOST_PROTOCOL}|A|`)) return null;
    const parts = raw.split('|');
    if (parts.length !== 7 || parts[0] !== AI_HOST_PROTOCOL || parts[1] !== 'A') return null;
    const action = parts[2];
    const icao = String(parts[3] || '').toUpperCase();
    const controllerId = String(parts[4] || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 12);
    const sessionId = String(parts[5] || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 8);
    const claimAtSeconds = Number(parts[6]);
    if (!['C', 'H', 'R'].includes(action) || !/^[A-Z0-9]{4}$/.test(icao)
      || !controllerId || !sessionId || !Number.isFinite(claimAtSeconds) || claimAtSeconds <= 0) return null;
    return { action, icao, controllerId, sessionId, claimAt: claimAtSeconds * 1000 };
  }

  function aiHostOwnerKey(controllerId, sessionId) {
    return `${controllerId}|${sessionId}`;
  }

  function localAiHostIdentity() {
    return aiHostOwnerKey(localAtcPresenceControllerId(), state.aiHostSessionId);
  }

  function makeAiHostPacket(action, icao, claimAt) {
    const controllerId = localAtcPresenceControllerId();
    const airport = String(icao || '').toUpperCase();
    if (!controllerId || !/^[A-Z0-9]{4}$/.test(airport) || !['C', 'H', 'R'].includes(action)) return '';
    const sessionId = String(state.aiHostSessionId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 8);
    const timeSeconds = Math.floor((Number(claimAt) || atcPresenceServerTime()) / 1000);
    const packet = [AI_HOST_PROTOCOL, 'A', action, airport, controllerId, sessionId, String(timeSeconds)].join('|');
    return packet.length <= MAX_CHAT_SEGMENT ? packet : '';
  }

  function queueAiHostPacket(action, icao, claimAt) {
    const packet = makeAiHostPacket(action, icao, claimAt);
    if (!packet) return false;
    if (action === 'H') {
      const existing = state.virtualComQueue.findIndex(value => {
        const parsed = parseAiHostPacket(value);
        return parsed?.action === 'H' && parsed.controllerId === localAtcPresenceControllerId()
          && parsed.sessionId === state.aiHostSessionId && parsed.icao === icao;
      });
      if (existing >= 0) { state.virtualComQueue[existing] = packet; return true; }
    }
    if (state.virtualComQueue.length >= 24) return false;
    state.virtualComQueue.push(packet);
    return true;
  }

  function getAiHostPeers(icao) {
    let peers = state.aiHostPeers.get(icao);
    if (!peers) state.aiHostPeers.set(icao, peers = new Map());
    return peers;
  }

  function pruneAiHostPeers(now = Date.now()) {
    for (const [icao, peers] of state.aiHostPeers) {
      for (const [key, record] of peers) if (now - record.lastSeenAt > AI_HOST_LEASE_MS) peers.delete(key);
      if (!peers.size) state.aiHostPeers.delete(icao);
    }
    for (const [key, at] of state.aiHostPacketDedup) if (now - at > 60000) state.aiHostPacketDedup.delete(key);
  }

  function getAiHostOwner(icao) {
    const peers = state.aiHostPeers.get(String(icao || '').toUpperCase());
    if (!peers?.size) return null;
    const live = [...peers.values()].filter(record => Date.now() - record.lastSeenAt <= AI_HOST_LEASE_MS);
    live.sort((a, b) => a.claimAt - b.claimAt || a.controllerId.localeCompare(b.controllerId) || a.sessionId.localeCompare(b.sessionId));
    return live[0] || null;
  }

  function rememberAiHostPacket(item, packet) {
    if (!packet) return false;
    const fingerprint = `${clean(item?.uid || '')}|${packet.action}|${packet.icao}|${packet.controllerId}|${packet.sessionId}|${packet.claimAt}`;
    const now = Date.now();
    const previous = state.aiHostPacketDedup.get(fingerprint);
    if (previous && now - previous < 1500) return true;
    state.aiHostPacketDedup.set(fingerprint, now);
    const peers = getAiHostPeers(packet.icao);
    const ownerKey = aiHostOwnerKey(packet.controllerId, packet.sessionId);
    const isLocal = packet.controllerId === localAtcPresenceControllerId() && packet.sessionId === state.aiHostSessionId;
    if (packet.action === 'R') {
      peers.delete(ownerKey);
      if (!peers.size) state.aiHostPeers.delete(packet.icao);
    } else {
      for (const [otherKey, record] of peers) {
        if (record.controllerId === packet.controllerId && otherKey !== ownerKey) peers.delete(otherKey);
      }
      const existing = peers.get(ownerKey);
      peers.set(ownerKey, {
        controllerId: packet.controllerId, sessionId: packet.sessionId,
        claimAt: existing?.claimAt || packet.claimAt, lastSeenAt: now,
        callsign: decode(item?.cs || (isLocal ? currentVirtualComCallsign() : 'AI DISPATCHER')).slice(0, 24),
        local: isLocal
      });
    }
    if (state.aiHost.icao === packet.icao && ['pending', 'active'].includes(state.aiHost.status)) {
      arbitrateLocalAiHost(packet.icao);
    }
    renderAtcPresenceUi();
    return true;
  }

  function arbitrateLocalAiHost(icao) {
    const local = state.aiHost;
    if (local.icao !== icao || !['pending', 'active'].includes(local.status)) return;
    const winner = getAiHostOwner(icao);
    if (!winner) return;
    const localIdentity = localAiHostIdentity();
    const winnerIdentity = aiHostOwnerKey(winner.controllerId, winner.sessionId);
    if (winnerIdentity !== localIdentity) {
      queueAiHostPacket('R', icao, local.claimAt);
      const peers = state.aiHostPeers.get(icao);
      peers?.delete(localIdentity);
      if (peers && !peers.size) state.aiHostPeers.delete(icao);
      local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
      local.claimAt = 0; local.settleUntil = 0; local.claimSentAccepted = false;
      local.lastStatus = `AI dispatcher assigned to ${winner.callsign || winner.controllerId}; this session is standby.`;
    }
  }

  function requestAiHost(icao) {
    const controllerId = localAtcPresenceControllerId();
    if (!controllerId || !/^[A-Z0-9]{4}$/.test(icao) || state.aiHost.status !== 'idle') return false;
    const existing = getAiHostOwner(icao);
    if (existing) { state.aiHost.lastStatus = `${existing.callsign || existing.controllerId} is the AI dispatcher for ${icao}.`; return false; }
    const claimAt = atcPresenceServerTime();
    const local = state.aiHost;
    local.status = 'pending'; local.icao = icao; local.controllerId = controllerId;
    local.sessionId = state.aiHostSessionId; local.claimAt = claimAt;
    local.settleUntil = Date.now() + AI_HOST_CLAIM_SETTLE_MS;
    local.lastHeartbeatAt = Date.now(); local.claimSentAccepted = false;
    local.lastStatus = `Claiming AI dispatcher for ${icao}…`;
    getAiHostPeers(icao).set(localAiHostIdentity(), {
      controllerId, sessionId: local.sessionId, claimAt, lastSeenAt: Date.now(),
      callsign: currentVirtualComCallsign(), local: true
    });
    if (!queueAiHostPacket('C', icao, claimAt)) {
      getAiHostPeers(icao).delete(localAiHostIdentity());
      local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
      local.claimAt = 0; local.claimSentAccepted = false;
      local.lastStatus = 'AI dispatcher claim could not be queued; multiplayer queue is full.';
      return false;
    }
    return true;
  }

  function releaseAiHost(reason = 'AI dispatcher released.') {
    const local = state.aiHost;
    if (!['pending', 'active'].includes(local.status) || !local.icao) return false;
    const icao = local.icao;
    const identity = localAiHostIdentity();
    state.virtualComQueue = state.virtualComQueue.filter(value => {
      const parsed = parseAiHostPacket(value);
      return !(parsed && ['C', 'H'].includes(parsed.action) && parsed.controllerId === local.controllerId
        && parsed.sessionId === local.sessionId && parsed.icao === icao);
    });
    const packet = makeAiHostPacket('R', icao, local.claimAt);
    if (packet) state.virtualComQueue.unshift(packet);
    const peers = state.aiHostPeers.get(icao);
    peers?.delete(identity);
    if (peers && !peers.size) state.aiHostPeers.delete(icao);
    local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
    local.claimAt = 0; local.settleUntil = 0; local.claimSentAccepted = false;
    local.lastStatus = reason;
    renderAtcPresenceUi();
    return true;
  }

  function isLocalAiHost(icao) {
    if (state.aiHost.status !== 'active' || state.aiHost.icao !== icao) return false;
    const owner = getAiHostOwner(icao);
    return !!owner && aiHostOwnerKey(owner.controllerId, owner.sessionId) === localAiHostIdentity();
  }

  async function checkAiWorkerHealth() {
    if (!isAiEndpointConfigured() || state.aiWorkerCheckInFlight || state.stopped) return false;
    state.aiWorkerCheckInFlight = true;
    state.aiWorkerLastCheckAt = Date.now();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 6500);
    try {
      const url = new URL(AI_ATC_ENDPOINT);
      url.pathname = '/health';
      url.search = '';
      const response = await fetch(url.toString(), {
        method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store',
        headers: { 'Accept': 'application/json' }, signal: controller.signal
      });
      if (!response.ok) throw new Error(`AI Worker health HTTP ${response.status}`);
      const result = await response.json();
      if (result?.ok !== true || result?.service !== 'geofs-atc-ai' || result?.privatePanelChannel !== true || result?.workerBuild !== '4.32.0' || result?.airportTrafficCoordinator !== true) throw new Error('AI Worker 4.32.0 or its AIRPORT_TRAFFIC_COORDINATOR binding / v3 migration is not deployed.');
      state.aiWorkerReady = true;
      state.aiHost.lastStatus = 'AI service connected.';
      if (PAGE_MODE === 'sim') setAiPilotPanelStatus('Detecting airport and frequency…', 'ok');
      refreshAiPilotPanelControls();
      return true;
    } catch (error) {
      state.aiWorkerReady = false;
      state.aiLastError = clean(error?.name === 'AbortError' ? 'AI Worker health check timed out.' : error?.message || error);
      state.aiHost.lastStatus = `AI Worker unavailable: ${state.aiLastError}`;
      if (PAGE_MODE === 'sim') setAiPilotPanelStatus(`AI Worker unavailable: ${state.aiLastError}`, 'error');
      refreshAiPilotPanelControls();
      return false;
    } finally {
      window.clearTimeout(timeout);
      state.aiWorkerCheckInFlight = false;
      renderAtcPresenceUi();
    }
  }

  function maintainAiHost() {
    if (state.stopped || PAGE_MODE !== 'map') return;
    pruneAiHostPeers();
    const icao = String(state.airportFrequencyIcao || '').toUpperCase();
    const local = state.aiHost;
    if (!isAiEndpointConfigured()) {
      if (local.status !== 'idle') releaseAiHost('AI Worker endpoint is not configured.');
      state.aiWorkerReady = false;
      local.lastStatus = 'AI is not configured yet. The project maintainer must deploy the Worker and set AI_ATC_ENDPOINT.';
      renderAtcPresenceUi();
      return;
    }
    if (!state.aiWorkerReady) {
      if (local.status !== 'idle') releaseAiHost('AI Worker is unavailable; dispatcher lease released.');
      if (!state.aiWorkerCheckInFlight && Date.now() - state.aiWorkerLastCheckAt >= 60000) void checkAiWorkerHealth();
      local.lastStatus = state.aiWorkerCheckInFlight ? 'Checking AI Worker connection…' : (state.aiLastError || 'Waiting for AI Worker health check.');
      renderAtcPresenceUi();
      return;
    }
    if (!/^[A-Z0-9]{4}$/.test(icao) || !state.airportFrequencies.length) {
      if (local.status !== 'idle') releaseAiHost('Load an airport to enable AI ATC.');
      return;
    }
    if (!state.airportOverlay || state.airportOverlay.icao !== icao || !state.airportOverlay.data) {
      if (local.status !== 'idle') releaseAiHost('Airport chart is not loaded; AI dispatcher paused.');
      local.lastStatus = `Load the ${icao} airport chart to enable verified AI ATC service context.`;
      renderAtcPresenceUi();
      return;
    }
    if (['pending', 'active'].includes(local.status) && local.icao !== icao) releaseAiHost('Airport changed; releasing previous AI dispatcher lease.');

    if (local.status === 'pending' && Date.now() >= local.settleUntil) {
      const winner = getAiHostOwner(icao);
      const localIdentity = localAiHostIdentity();
      if (!local.claimSentAccepted) {
        const peers = state.aiHostPeers.get(icao); peers?.delete(localIdentity);
        if (peers && !peers.size) state.aiHostPeers.delete(icao);
        local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
        local.claimAt = 0; local.claimSentAccepted = false;
        local.lastStatus = 'AI dispatcher claim was not acknowledged by GeoFS.';
      } else if (winner && aiHostOwnerKey(winner.controllerId, winner.sessionId) === localIdentity) {
        local.status = 'active'; local.lastHeartbeatAt = Date.now();
        local.lastStatus = `AI dispatcher active for ${icao} · all listed ATC services.`;
      } else if (winner) {
        arbitrateLocalAiHost(icao);
      } else {
        local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
        local.claimAt = 0; local.claimSentAccepted = false;
        local.lastStatus = 'AI dispatcher election expired; retrying.';
      }
    }

    if (local.status === 'active') {
      const owner = getAiHostOwner(icao);
      if (!owner) {
        local.status = 'idle'; local.icao = ''; local.controllerId = ''; local.sessionId = '';
        local.claimAt = 0; local.claimSentAccepted = false;
        local.lastStatus = 'AI dispatcher lease expired; electing a replacement.';
      } else if (aiHostOwnerKey(owner.controllerId, owner.sessionId) !== localAiHostIdentity()) {
        arbitrateLocalAiHost(icao);
      } else if (Date.now() - local.lastHeartbeatAt >= AI_HOST_HEARTBEAT_MS) {
        queueAiHostPacket('H', icao, local.claimAt);
      }
    }

    if (local.status === 'idle') {
      const owner = getAiHostOwner(icao);
      if (!owner) requestAiHost(icao);
      else local.lastStatus = `AI dispatcher online: ${owner.callsign || owner.controllerId}.`;
    }
    renderAtcPresenceUi();
  }

  function startAiHostManager() {
    if (PAGE_MODE !== 'map') return;
    if (state.aiHostTimer) window.clearInterval(state.aiHostTimer);
    state.aiHostTimer = window.setInterval(maintainAiHost, 1000);
    maintainAiHost();
  }

  function findAiPlayerData(playerId, callsignHint = '') {
    const id = String(playerId || '');
    const targetCallsign = clean(callsignHint).toLowerCase();
    if (!id && !targetCallsign) return null;
    const now = Date.now();
    const updateFresh = state.latestPlayersReceivedAt && now - state.latestPlayersReceivedAt <= AI_ATC_PLAYER_DATA_MAX_AGE_MS;
    const mapFresh = state.latestNativeMapReceivedAt && now - state.latestNativeMapReceivedAt <= AI_ATC_PLAYER_DATA_MAX_AGE_MS;
    if (!updateFresh && !mapFresh) return null;

    const matchesIdentity = raw => {
      if (!raw || typeof raw !== 'object') return false;
      const ids = [raw.id, raw.uid, raw.userId, raw.playerId, raw.acid, raw.accountId, raw.account_id]
        .filter(value => value != null).map(String);
      if (id && ids.includes(id)) return true;
      const cs = clean(raw.cs || raw.callsign || raw.username || '').toLowerCase();
      return !!targetCallsign && cs === targetCallsign;
    };
    const updateRaw = updateFresh ? (state.latestPlayerPackets || []).find(matchesIdentity) || null : null;
    const nativeRaw = mapFresh ? (state.latestNativeMapPackets || []).find(matchesIdentity) || null : null;

    let userEntry = null;
    const users = state.mp?.users && typeof state.mp.users === 'object' ? Object.entries(state.mp.users) : [];
    for (const [key, user] of users) {
      const ids = [key, user?.id, user?.uid, user?.userId, user?.playerId, user?.acid, user?.accountId]
        .filter(value => value != null).map(String);
      const cs = clean(user?.callsign || user?.username || user?.lastUpdate?.cs || '').toLowerCase();
      if ((id && ids.includes(id)) || (targetCallsign && cs === targetCallsign)) {
        userEntry = { key, user };
        break;
      }
    }
    const rawPlayer = updateRaw || userEntry?.user?.lastUpdate || nativeRaw;
    if (!rawPlayer && !nativeRaw) return null;
    const useUpdate = !!updateRaw || (!!userEntry?.user?.lastUpdate && updateFresh);
    const receivedAt = useUpdate ? state.latestPlayersReceivedAt : state.latestNativeMapReceivedAt;
    const revision = useUpdate ? state.latestPlayersRevision : state.latestNativeMapRevision;
    return getUserRawData(rawPlayer, userEntry?.user || (id ? state.mp?.users?.[id] : null) || null,
      receivedAt, revision, nativeRaw);
  }

  function nearestAirportTaxiNode(nodes, point) {
    let best = null;
    for (const [id, node] of Object.entries(nodes || {})) {
      if (!validAirportPoint(node)) continue;
      const distance = haversineNm(point.lat, point.lon, Number(node.lat), Number(node.lon));
      if (!best || distance < best.distanceNm) best = { id, distanceNm: distance };
    }
    return best;
  }

  function normalizeAirportStandIdent(value) {
    return clean(value).toUpperCase()
      .replace(/^(?:GATE|STAND|PARKING)\s*/i, '')
      .replace(/[^A-Z0-9]/g, '');
  }

  function findRequestedAirportStand(chart, pilotText) {
    const match = clean(pilotText).match(/\b(?:stand|gate|parking(?:\s+stand)?)\s*(?:number|no\.?|#|at)?\s*([A-Z]?\d{1,4}[A-Z]?)\b/i);
    if (!match) return { requested: '', gate: null };
    const requested = normalizeAirportStandIdent(match[1]);
    const gates = Array.isArray(chart?.gates) ? chart.gates : [];
    const gate = gates.find(item => {
      const identifiers = [item?.name, item?.ident, item?.id]
        .filter(Boolean).map(normalizeAirportStandIdent);
      return identifiers.includes(requested);
    }) || null;
    return { requested, gate };
  }

  function distancePointToRunwayCenterlineNm(point, runway) {
    const ends = Array.isArray(runway?.ends) ? runway.ends.slice(0, 2) : [];
    if (ends.length < 2 || !validAirportPoint(point) || !validAirportPoint(ends[0]) || !validAirportPoint(ends[1])) return Infinity;
    const a = ends[0], b = ends[1];
    const referenceLatitude = (Number(a.lat) + Number(b.lat) + Number(point.lat)) / 3;
    const longitudeScale = 60 * Math.cos(referenceLatitude * Math.PI / 180);
    const ax = 0, ay = 0;
    const bx = (Number(b.lon) - Number(a.lon)) * longitudeScale;
    const by = (Number(b.lat) - Number(a.lat)) * 60;
    const px = (Number(point.lon) - Number(a.lon)) * longitudeScale;
    const py = (Number(point.lat) - Number(a.lat)) * 60;
    const dx = bx - ax, dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared < 1e-10) return Math.hypot(px, py);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function findAirportGroundRoute(chart, aircraft, pilotText) {
    const runwayMatch = clean(pilotText).match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i);
    const runwayBase = runwayMatch
      ? String(Number(runwayMatch[1])).padStart(2, '0') + String(runwayMatch[2] || '').toUpperCase()
      : '';
    const fail = (reasonCode, extra = {}) => ({
      routeVerified: false, routeLevel: 'none', runway: runwayBase, taxiways: [], holdingPoint: '',
      destinationLabel: '', reasonCode, ...extra
    });
    if (!chart?.taxi_network?.nodes || !Array.isArray(chart.taxi_network.edges)) {
      return fail('chart_network_missing');
    }
    if (!runwayMatch) return fail('runway_not_specified');

    const requestedStand = findRequestedAirportStand(chart, pilotText);
    let routeOrigin = aircraft;
    let originType = 'aircraft_position';
    if (requestedStand.requested) {
      if (!requestedStand.gate) {
        return fail('requested_stand_not_found', { requestedStand: requestedStand.requested });
      }
      if (!validAirportPoint(requestedStand.gate)) {
        return fail('requested_stand_has_no_coordinates', { requestedStand: requestedStand.requested });
      }
      const aircraftToStandNm = haversineNm(aircraft.lat, aircraft.lon,
        Number(requestedStand.gate.lat), Number(requestedStand.gate.lon));
      if (aircraftToStandNm > 0.20) {
        return fail('aircraft_not_near_reported_stand', {
          requestedStand: requestedStand.requested,
          aircraftToStandNm: Number(aircraftToStandNm.toFixed(2))
        });
      }
      routeOrigin = requestedStand.gate;
      originType = 'charted_stand';
    }

    const nodes = chart.taxi_network.nodes;
    const start = nearestAirportTaxiNode(nodes, routeOrigin);
    if (!start || start.distanceNm > 0.45) {
      return fail('origin_not_connected_to_taxi_network', {
        requestedStand: requestedStand.requested || '',
        nearestNodeDistanceNm: start ? Number(start.distanceNm.toFixed(2)) : null
      });
    }

    // Build the chart graph once, then calculate every reachable node from the
    // aircraft/stand. This supports a complete route or a conservative partial
    // route when community charts omit the runway holding-point annotation.
    const graph = new Map(Object.keys(nodes).map(id => [id, []]));
    for (const edge of chart.taxi_network.edges) {
      const a = String(edge?.n1 ?? ''), b = String(edge?.n2 ?? '');
      const nodeA = nodes[a], nodeB = nodes[b];
      if (!graph.has(a) || !graph.has(b) || !validAirportPoint(nodeA) || !validAirportPoint(nodeB)) continue;
      const cost = Math.max(0.001, haversineNm(Number(nodeA.lat), Number(nodeA.lon), Number(nodeB.lat), Number(nodeB.lon)));
      const name = clean(edge?.name || '').toUpperCase();
      graph.get(a).push({ to: b, cost, name });
      graph.get(b).push({ to: a, cost, name });
    }

    const distances = new Map([[start.id, 0]]), previous = new Map(), visited = new Set();
    while (true) {
      let current = null, currentDistance = Infinity;
      for (const [id, distance] of distances) {
        if (!visited.has(id) && distance < currentDistance) { current = id; currentDistance = distance; }
      }
      if (current == null) break;
      visited.add(current);
      for (const edge of graph.get(current) || []) {
        const next = currentDistance + edge.cost;
        if (next < (distances.get(edge.to) ?? Infinity)) {
          distances.set(edge.to, next);
          previous.set(edge.to, { from: current, name: edge.name });
        }
      }
    }

    const getPath = targetId => {
      if (!distances.has(targetId)) return null;
      const pathEdges = [];
      let cursor = targetId;
      while (cursor !== start.id) {
        const step = previous.get(cursor);
        if (!step) return null;
        pathEdges.push(step.name);
        cursor = step.from;
      }
      pathEdges.reverse();
      const taxiways = [];
      for (const name of pathEdges) {
        if (!name || /^LINK\d*$/i.test(name)) continue;
        if (taxiways[taxiways.length - 1] !== name) taxiways.push(name);
      }
      return { taxiways: taxiways.slice(0, 8), distanceNm: Number(distances.get(targetId).toFixed(2)) };
    };

    const holds = collectAirportHoldingPoints(chart);
    const runwayRx = new RegExp(`(?:^|[^0-9])0?${Number(runwayMatch[1])}\\s*${String(runwayMatch[2] || '').toUpperCase()}(?:$|[^A-Z])`, 'i');
    const matchingHolds = holds.filter(hold => runwayRx.test(`${hold.label || ''} ${hold.detail || ''}`));
    const holdTargets = [];
    for (const hold of matchingHolds) {
      const candidate = nearestAirportTaxiNode(nodes, hold);
      if (candidate && candidate.distanceNm <= 0.22 && distances.has(candidate.id)) {
        const path = getPath(candidate.id);
        if (path?.taxiways.length) holdTargets.push({ hold, candidate, path });
      }
    }
    holdTargets.sort((a, b) => a.path.distanceNm - b.path.distanceNm);
    if (holdTargets.length) {
      const best = holdTargets[0];
      return {
        routeVerified: true, routeLevel: 'complete', runway: runwayBase,
        holdingPoint: clean(best.hold.label || best.hold.detail || `Runway ${runwayBase} hold point`).slice(0, 48),
        destinationLabel: clean(best.hold.label || best.hold.detail || '').slice(0, 64),
        destinationPoint: { lat: Number(best.hold.lat), lon: Number(best.hold.lon) },
        taxiways: best.path.taxiways, distanceNm: best.path.distanceNm,
        originType, requestedStand: requestedStand.requested || '', reasonCode: ''
      };
    }

    // Flexible GeoFS fallback: if the chart lacks a holding-point feature, use
    // only a connected, named taxiway-network node that is geometrically outside
    // the runway surface and close to the requested runway. This is explicitly
    // a partial route, not a holding-point/line verification or runway clearance.
    const runway = (chart.runways || []).find(item => (item?.ends || []).some(end => {
      const ident = clean(end?.id || '').toUpperCase().replace(/[^0-9LRC]/g, '');
      return ident === runwayBase;
    }));
    if (!runway || !Array.isArray(runway.ends) || runway.ends.length < 2) {
      return fail('runway_geometry_missing', {
        requestedStand: requestedStand.requested || '',
        holdingPointStatus: matchingHolds.length ? 'charted_but_not_connected' : 'not_charted'
      });
    }

    const widthRaw = Number(runway.width_m);
    const widthMeters = Number.isFinite(widthRaw) && widthRaw >= 15 && widthRaw <= 120 ? widthRaw : 45;
    const runwayHalfWidthNm = widthMeters / 3704;
    const minOutsideRunwayNm = runwayHalfWidthNm + 0.012; // runway half-width plus ~22 m chart buffer
    const maxRunwayAdjacencyNm = 0.18; // only nearby nodes; no airport-wide guessed destination
    const partialCandidates = [];

    for (const [id, node] of Object.entries(nodes)) {
      if (!validAirportPoint(node) || !distances.has(id) || !(graph.get(id) || []).length) continue;
      const distanceFromRunwayNm = distancePointToRunwayCenterlineNm(node, runway);
      if (distanceFromRunwayNm < minOutsideRunwayNm || distanceFromRunwayNm > maxRunwayAdjacencyNm) continue;
      const path = getPath(id);
      if (!path?.taxiways.length) continue;
      const taxiwayTextLength = path.taxiways.join(', ').length;
      if (path.taxiways.length > 6 || taxiwayTextLength > 60) continue;
      const nodeLabel = clean(node?.name || node?.ident || node?.label || '').slice(0, 28);
      // Prefer a short reachable path, while favoring a mapped node close to the runway.
      const score = path.distanceNm + distanceFromRunwayNm * 5;
      partialCandidates.push({ id, node, path, distanceFromRunwayNm, nodeLabel, score });
    }

    partialCandidates.sort((a, b) => a.score - b.score);
    if (!partialCandidates.length) {
      return fail('no_safe_runway_adjacent_node', {
        requestedStand: requestedStand.requested || '',
        holdingPointStatus: matchingHolds.length ? 'charted_but_not_connected' : 'not_charted',
        maxRunwayAdjacencyNm
      });
    }

    const best = partialCandidates[0];
    const finalTaxiway = best.path.taxiways[best.path.taxiways.length - 1];
    const destinationLabel = (best.nodeLabel || (finalTaxiway
      ? `Taxiway ${finalTaxiway} near runway ${runwayBase}`
      : `Mapped taxiway node near runway ${runwayBase}`)).slice(0, 28);
    return {
      routeVerified: true,
      routeLevel: 'partial',
      runway: runwayBase,
      holdingPoint: '',
      destinationLabel: destinationLabel.slice(0, 64),
      destinationPoint: { lat: Number(best.node.lat), lon: Number(best.node.lon) },
      taxiways: best.path.taxiways,
      distanceNm: best.path.distanceNm,
      destinationDistanceFromRunwayNm: Number(best.distanceFromRunwayNm.toFixed(3)),
      originType,
      requestedStand: requestedStand.requested || '',
      reasonCode: matchingHolds.length ? 'holding_point_not_connected' : 'no_matching_holding_point'
    };
  }

  function getAiAirportContext(icao, suppliedChart = null, suppliedFrequencies = []) {
    const overlay = state.airportOverlay;
    const chart = suppliedChart || (overlay && overlay.icao === icao ? overlay.data : null);
    if (!chart) return null;
    const runways = (chart.runways || []).flatMap(runway => (runway?.ends || []).slice(0, 2)
      .map(end => clean(end?.id || '')).filter(Boolean));
    const taxiways = [...new Set((chart.taxi_network?.edges || []).map(edge => clean(edge?.name || '').toUpperCase())
      .filter(name => name && !/^LINK\d*$/i.test(name)))].slice(0, 80);
    const gates = (chart.gates || []).map(gate => clean(gate?.name || gate?.ident || gate?.id || '')).filter(Boolean).slice(0, 60);
    const holdingPoints = collectAirportHoldingPoints(chart).map(hold => ({ label: hold.label, detail: hold.detail })).slice(0, 60);
    const frequencies = (Array.isArray(suppliedFrequencies) ? suppliedFrequencies : []).map(item => ({
      service: clean(item?.service || '').toUpperCase().slice(0, 20),
      frequency: normalizeComFrequency(item?.frequency || ''),
      description: clean(item?.description || '').slice(0, 48)
    })).filter(item => item.service && item.frequency).slice(0, 64);
    const runwayGeometry = (chart.runways || []).map(runway => ({
      widthM: Number.isFinite(Number(runway?.width_m)) ? Math.max(10, Math.min(150, Number(runway.width_m))) : null,
      ends: (runway?.ends || []).slice(0, 2).filter(validAirportPoint).map(end => ({
        id: clean(end.id || '').toUpperCase().slice(0, 6),
        lat: Number(end.lat), lon: Number(end.lon)
      }))
    })).filter(runway => runway.ends.length === 2);
    return {
      icao,
      name: clean(chart.airport?.name || chart.airport?.name_full || icao).slice(0, 100),
      elevationFt: chart.airport?.elevation_ft != null && clean(chart.airport.elevation_ft) !== ''
        && Number.isFinite(Number(chart.airport.elevation_ft)) ? Number(chart.airport.elevation_ft) : null,
      runways: [...new Set(runways)], taxiways, gates, holdingPoints, runwayGeometry, frequencies,
      metar: clean(state.metarIcao === icao ? state.metarData?.raw || '' : '').slice(0, 120)
    };
  }

  function aiPilotReplyText(service, callsign, workerResult, groundRoute, pilotText) {
    const prefix = `${clean(callsign || 'Aircraft').slice(0, 20)}, `;
    const text = clean(pilotText);
    if (workerResult.decision === 'human_required') {
      if (/\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(text)) {
        return `${prefix}emergency priority noted. State the situation and intended airport.`;
      }
      const runway = text.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i);
      const runwayText = runway ? ` runway ${String(Number(runway[1])).padStart(2, '0')}${String(runway[2] || '').toUpperCase()}` : '';
      if (/\b(?:land|landing|final|approach|go[- ]?around)\b/i.test(text)) {
        return `${prefix}landing request noted${runwayText}. Human Tower required for landing clearance.`;
      }
      if (/\b(?:cross(?:ing)?|line[- ]?up|enter|vacate|hold short)\b/i.test(text)) {
        return `${prefix}request noted${runwayText}. Hold position; Human Tower required for runway instructions.`;
      }
      if (service !== 'GROUND' && /\b(?:taxi|push ?back|startup|start[- ]?up)\b/i.test(text)) {
        return `${prefix}request noted. Ground handles taxi, startup and pushback coordination; tune its listed frequency.`;
      }
      if (!['GROUND', 'RAMP'].includes(service) && /\b(?:gate|stand|parking)\b/i.test(text)) {
        return `${prefix}request noted. Ramp handles stand and parking information when that service is listed.`;
      }
      return `${prefix}I could not confirm that operation. Check the selected service, runway and aircraft position.`;
    }

    const groundTaxiRequest = service === 'GROUND'
      && /\b(?:taxi|taxiway|push\s?back|startup|start[- ]?up)\b/i.test(text);
    if (groundTaxiRequest) {
      if (groundRoute?.routeVerified && groundRoute.routeLevel === 'partial') {
        const destination = groundRoute.destinationLabel || `the last mapped taxiway node near runway ${groundRoute.runway}`;
        return `${prefix}taxi via ${groundRoute.taxiways.join(', ')} to ${destination}. No holding point is mapped; stop there and do not enter the runway.`;
      }
      if (groundRoute?.routeVerified) {
        return `${prefix}taxi to holding point runway ${groundRoute.runway} via ${groundRoute.taxiways.join(', ')}. Hold short.`;
      }
      const runway = groundRoute?.runway || (text.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i)
        ? String(Number(text.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i)[1])).padStart(2, '0') + String(text.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i)[2] || '').toUpperCase()
        : '');
      const stand = groundRoute?.requestedStand || findRequestedAirportStand(state.airportOverlay?.data, text).requested;
      const reason = groundRoute?.reasonCode || 'route_not_verified';
      if (reason === 'runway_not_specified') {
        return `${prefix}please confirm your intended runway. Remain in position while the chart is checked.`;
      }
      if (reason === 'requested_stand_not_found') {
        return `${prefix}I cannot find stand/gate ${stand || 'that identifier'} in the loaded airport chart. Check the stand name and remain in position.`;
      }
      if (reason === 'requested_stand_has_no_coordinates' || reason === 'aircraft_not_near_reported_stand') {
        return `${prefix}the reported stand cannot be matched to your current aircraft position on the chart. Confirm the stand/gate and remain in position.`;
      }
      if (reason === 'origin_not_connected_to_taxi_network') {
        return `${prefix}runway ${runway || 'destination'} noted, but your current position is not connected to the charted taxiway network. Confirm your charted stand/gate; remain in position.`;
      }
      if (reason === 'no_matching_holding_point' || reason === 'holding_point_not_connected') {
        return `${prefix}I could not find a charted holding point or a safe nearby taxiway node for runway ${runway || 'requested'}. Confirm your position or use a human Ground controller.`;
      }
      if (reason === 'runway_geometry_missing') {
        return `${prefix}runway ${runway || 'requested'} is listed, but its chart geometry is missing. I cannot identify a safe nearby taxiway endpoint; confirm the runway or use human Ground.`;
      }
      if (reason === 'no_safe_runway_adjacent_node') {
        return `${prefix}the chart has no connected taxiway node safely outside the surface near runway ${runway || 'requested'}. Please confirm your position or use human Ground.`;
      }
      if (reason === 'no_connected_path') {
        return `${prefix}the chart does not contain a connected taxiway path from your position to runway ${runway || 'requested'}. No route can be verified; remain in position.`;
      }
      if (reason === 'no_named_taxiways') {
        return `${prefix}a connected path was found, but its taxiways are not named clearly enough to report. No route can be verified; remain in position.`;
      }
      if (!stand) {
        return `${prefix}runway ${runway || 'requested'} noted. Please provide your current stand or gate exactly as shown on the airport chart. Remain in position while the route is checked.`;
      }
      return `${prefix}stand ${stand} and runway ${runway || 'requested'} noted, but the charted route could not be verified from the current position. Remain in position; no taxi instruction is pending.`;
    }

    let reply = clean(workerResult.reply || '').replace(/^(?:GEOFS SIM ATC:|GEOFS SIM ATC ·)\s*/i, '').slice(0, 180);
    const callsignClean = clean(callsign || '');
    if (callsignClean) reply = reply.replace(new RegExp(`^${callsignClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[, ]+`, 'i'), '');
    return `${prefix}${reply}`.trim();
  }

  function aiTowerNeedsHuman(text) {
    return /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS|take[- ]?off|departure clearance|ready for departure|land(?:ing)?|final|go[- ]?around|line[- ]?up|cross(?:ing)? runway|runway crossing|hold short|enter runway|vacate runway|cleared to|clearance|taxi|push ?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(clean(text));
  }

  async function handleAiDispatcherRequest(packet) {
    if (PAGE_MODE !== 'map' || !isAiEndpointConfigured() || !state.aiWorkerReady) return;
    const requestId = clean(packet?.requestId || '').slice(0, 180);
    const recipientId = String(packet?.recipientId || '').toLowerCase();
    const pilotId = clean(packet?.pilotId || '').slice(0, 32);
    const frequency = normalizeComFrequency(packet?.frequency || '');
    const body = clean(packet?.text || '').slice(0, 220);
    const callsign = clean(packet?.callsign || 'Aircraft').slice(0, 24);
    const sentAt = Number(packet?.sentAt || 0);
    const age = Date.now() - sentAt;
    if (!requestId || !/^[a-z0-9]{1,16}$/.test(recipientId) || !pilotId || !frequency || body.length < 3
      || !Number.isFinite(sentAt) || age < -5000 || age > AI_PRIVATE_MESSAGE_TTL_MS) return;
    if (state.aiDispatcherSeenRequests.has(requestId)) return;
    state.aiDispatcherSeenRequests.add(requestId);
    if (state.aiDispatcherSeenRequests.size > 500) state.aiDispatcherSeenRequests.clear();

    const icao = String(state.airportFrequencyIcao || '').toUpperCase();
    if (!icao || !isLocalAiHost(icao)) return;
    const channel = state.airportFrequencies.find(entry => entry.frequency === frequency && entry.icao === icao);
    const service = String(channel?.service || '').toUpperCase();
    if (!AI_ATC_SUPPORTED_SERVICES.has(service)) return;
    const station = { icao, service: atcPresenceServiceName(service), frequency };
    const panelReply = async (text, mode = 'AI', speak = false, extra = {}) => {
      const result = await deliverAiPanelMessage(recipientId, frequency, text, `${requestId}|reply`, icao, service, mode, speak, extra);
      if (!result.ok) {
        state.aiLastError = result.error;
        state.aiHost.lastStatus = `AI panel delivery failed: ${result.error}`;
        renderAtcPresenceUi();
      }
      return result;
    };

    // Taxi requests made on Tower are redirected to Ground before checking Tower human ownership.
    // A staffed Tower does not imply that Ground is staffed.
    const taxiRequest = /\b(?:taxi|push\s?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(body);
    if (service === 'TOWER' && taxiRequest) {
      const ground = state.airportFrequencies.find(entry => entry.icao === icao && entry.service === 'GROUND');
      if (!ground) {
        await panelReply('Taxi requests belong to Ground, but no Ground frequency is available in the loaded airport data. Check the airport frequency list.', 'AI', false);
        return;
      }
      const groundOwner = getAtcPresenceOwner({ icao, service: 'GROUND', frequency: ground.frequency });
      if (groundOwner) {
        await panelReply(`HUMAN GROUND ACTIVE · ${groundOwner.callsign || groundOwner.controllerId}. Tune ${ground.frequency} MHz and use the normal multiplayer chat.`, 'HUMAN', false, { suggestedFrequency: ground.frequency });
      } else {
        await panelReply(`Taxi requests are handled by AI Ground. Tune COM1 to ${ground.frequency} MHz and send the request again in this panel.`, 'AI', false, { suggestedFrequency: ground.frequency });
      }
      return;
    }

    const humanOwner = getAtcPresenceOwner(station);
    if (humanOwner) {
      await panelReply(`HUMAN ${service} ACTIVE · ${humanOwner.callsign || humanOwner.controllerId}. Use the normal multiplayer chat for this frequency.`, 'HUMAN', false);
      return;
    }

    const emergencyRequest = /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(body);
    const runwayActionRequest = /\b(?:take[- ]?off clearance|ready for departure|landing clearance|line[- ]?up|cross(?:ing)? runway|runway crossing|enter runway|vacate runway|go[- ]?around|cleared to)\b/i.test(body);
    if (emergencyRequest || runwayActionRequest || (service === 'TOWER' && aiTowerNeedsHuman(body))) {
      await panelReply(emergencyRequest
        ? 'This request requires human ATC assistance. The AI service cannot handle emergency situations.'
        : `This request requires a human ${service === 'TOWER' ? 'Tower' : 'ATC'} controller. AI will not issue runway-operation instructions.`, 'AI', false);
      return;
    }

    const pilotKey = `${icao}|${frequency}|${recipientId}`;
    const now = Date.now();
    const last = state.aiPilotLastResponseAt.get(pilotKey) || 0;
    if (now - last < AI_ATC_PILOT_COOLDOWN_MS) {
      const remaining = Math.ceil((AI_ATC_PILOT_COOLDOWN_MS - (now - last)) / 1000);
      await panelReply(`Please wait ${remaining} seconds before sending another AI ATC request.`, 'AI', false);
      return;
    }
    if (state.aiInFlightMessages.has(requestId)) return;

    const aircraft = findAiPlayerData(pilotId, callsign);
    if (!aircraft) {
      await panelReply('I cannot locate your aircraft in the latest Live Map data. Keep GeoFS multiplayer active and retry when your radar position is updating.', 'AI', false);
      return;
    }
    const airport = getAiAirportContext(icao);
    if (!airport) {
      await panelReply(`The ${icao} airport chart or its frequency context is not ready. Reload the airport chart on the Live Map and retry.`, 'AI', false);
      return;
    }
    const airportPoint = state.airportOverlay?.data?.airport;
    if (!validAirportPoint(airportPoint)) {
      await panelReply('The loaded airport reference point is unavailable. Reload the airport chart and retry.', 'AI', false);
      return;
    }
    const distanceNm = haversineNm(aircraft.lat, aircraft.lon, Number(airportPoint.lat), Number(airportPoint.lon));
    const groundMovementRequest = /\b(?:taxi|taxiway|push\s?back|pushback|startup|start[- ]?up)\b/i.test(body);
    const mapStationContext = { airportLocation: airportPoint, airport };
    const mapGroundConfirmed = isAiAircraftConfirmedOnAirportGround(aircraft, mapStationContext);
    if (service === 'GROUND' && (distanceNm > AI_ATC_MAX_GROUND_RANGE_NM || aircraft.altitudeFt > 2500
        || (groundMovementRequest && !mapGroundConfirmed))) {
      await panelReply(groundMovementRequest && !mapGroundConfirmed
        ? 'Ground cannot issue taxi or pushback instructions while you are airborne. Request taxi again after landing.'
        : 'AI Ground is available only near the selected airport. Check the aircraft position and retry.', 'AI', false);
      return;
    }
    if (service === 'TOWER' && (distanceNm > AI_ATC_MAX_TOWER_RANGE_NM || aircraft.altitudeFt > 12000)) {
      await panelReply('Your aircraft is outside the AI Tower service area for this airport. Check the selected airport and your Live Map position.', 'AI', false);
      return;
    }

    const groundRoute = service === 'GROUND' ? findAirportGroundRoute(state.airportOverlay.data, aircraft, body) : null;
    const context = {
      requestId,
      icao,
      airportName: airport.name,
      service,
      frequency,
      pilotId: recipientId,
      callsign: clean(callsign || aircraft.callsign || 'UNKNOWN').slice(0, 24),
      pilotMessage: body,
      aircraft: {
        type: clean(aircraft.aircraftType || 'Unknown').slice(0, 48),
        altitudeFt: Math.round(aircraft.altitudeFt),
        speedKnots: aircraft.speedKnots == null ? null : Math.round(aircraft.speedKnots),
        heading: aircraft.heading == null ? null : Math.round(aircraft.heading),
        onGround: mapGroundConfirmed
      },
      distanceFromAirportNm: Number(distanceNm.toFixed(2)),
      airport,
      groundRoute
    };

    state.aiInFlightMessages.add(requestId);
    state.aiLastError = '';
    state.aiHost.lastStatus = `AI ${service} is processing a private panel request from ${callsign}.`;
    renderAtcPresenceUi();
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), AI_ATC_REQUEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(AI_ATC_ENDPOINT, {
          method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(context), signal: controller.signal
        });
      } finally { window.clearTimeout(timeout); }
      if (!response.ok) throw new Error(`AI Worker HTTP ${response.status}`);
      const result = await response.json();
      if (!result || !['respond', 'ignore', 'human_required'].includes(result.decision)) throw new Error('AI Worker returned an invalid decision.');
      // A human who takes over while Gemini is processing always wins.
      if (!isLocalAiHost(icao) || getAtcPresenceOwner(station)) {
        const owner = getAtcPresenceOwner(station);
        if (owner) await panelReply(`HUMAN ${service} ACTIVE · ${owner.callsign || owner.controllerId}. Continue through the normal multiplayer chat.`, 'HUMAN', false);
        return;
      }
      let message;
      if (result.groundBlocked === true) message = clean(result.reply || 'Remain clear of the taxi route while airborne. Request taxi after landing.');
      else if (result.decision === 'ignore') message = 'Please clarify your request or provide the missing airport, stand or runway information.';
      else if (result.decision === 'human_required') message = `This request requires a human ${service} controller. AI will not provide this instruction.`;
      else message = aiPilotReplyText(service, callsign || aircraft.callsign, result, groundRoute, body);
      if (!message || message.length > 220) return;
      const delivery = await panelReply(message, 'AI', true);
      if (!delivery.ok) throw new Error(delivery.error);
      state.aiPilotLastResponseAt.set(pilotKey, Date.now());
      state.aiLastResponseAt = Date.now();
      state.aiHost.lastStatus = `AI ${service} panel reply delivered privately to ${callsign} on ${frequency} MHz.`;
      renderAtcPresenceUi();
    } catch (error) {
      const message = clean(error?.name === 'AbortError' ? 'AI request timed out.' : error?.message || error);
      state.aiLastError = message;
      state.aiHost.lastStatus = `AI temporarily unavailable: ${message}`;
      console.warn(`[GeoFS ATC Desk ${VERSION}] AI ATC panel request failed:`, error);
      await panelReply(`AI service temporarily unavailable: ${message}`, 'AI', false);
      renderAtcPresenceUi();
    } finally {
      state.aiInFlightMessages.delete(requestId);
    }
  }

  function handleAiDispatcherSocketMessage(rawMessage) {
    let packet;
    try { packet = typeof rawMessage === 'string' ? JSON.parse(rawMessage) : rawMessage; }
    catch (_) { return; }
    if (!packet || packet.type !== 'GAF_AI_PANEL_REQUEST') return;
    void handleAiDispatcherRequest(packet);
  }

  function aiDispatcherSocketUrl() {
    const endpoint = getAiApiUrl('/v1/dispatcher/connect');
    if (!endpoint) return '';
    const url = new URL(endpoint);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    return url.toString();
  }

  function scheduleAiDispatcherReconnect() {
    if (state.stopped || PAGE_MODE !== 'map' || state.aiDispatcherReconnectTimer) return;
    const delay = state.aiDispatcherReconnectDelayMs || AI_PRIVATE_RECONNECT_INITIAL_MS;
    state.aiDispatcherReconnectTimer = window.setTimeout(() => {
      state.aiDispatcherReconnectTimer = null;
      connectAiDispatcherChannel();
    }, delay);
    state.aiDispatcherReconnectDelayMs = Math.min(AI_PRIVATE_RECONNECT_MAX_MS, Math.round(delay * 1.7));
  }

  function connectAiDispatcherChannel() {
    if (PAGE_MODE !== 'map' || state.stopped || !state.aiWorkerReady) return false;
    const current = state.aiDispatcherSocket;
    if (current && [window.WebSocket.CONNECTING, window.WebSocket.OPEN].includes(current.readyState)) return true;
    const url = aiDispatcherSocketUrl();
    if (!url || typeof window.WebSocket !== 'function') return false;
    let socket;
    try { socket = new window.WebSocket(url); }
    catch (error) {
      console.warn(`[GeoFS ATC Desk ${VERSION}] AI dispatcher channel could not start:`, error);
      scheduleAiDispatcherReconnect();
      return false;
    }
    state.aiDispatcherSocket = socket;
    socket.onopen = () => {
      if (state.aiDispatcherSocket !== socket) return;
      state.aiDispatcherChannelReady = true;
      state.aiDispatcherReconnectDelayMs = AI_PRIVATE_RECONNECT_INITIAL_MS;
      state.aiHost.lastStatus = 'Private AI dispatcher request channel connected.';
      renderAtcPresenceUi();
      console.info(`[GeoFS ATC Desk ${VERSION}] Private AI dispatcher request channel connected.`);
    };
    socket.onmessage = event => {
      if (state.aiDispatcherSocket === socket) handleAiDispatcherSocketMessage(event.data);
    };
    socket.onerror = () => console.warn(`[GeoFS ATC Desk ${VERSION}] Private AI dispatcher channel error.`);
    socket.onclose = () => {
      if (state.aiDispatcherSocket === socket) state.aiDispatcherSocket = null;
      state.aiDispatcherChannelReady = false;
      if (!state.stopped) scheduleAiDispatcherReconnect();
    };
    return true;
  }

  function startAiDispatcherChannel() {
    if (PAGE_MODE !== 'map') return false;
    if (state.aiDispatcherMonitorTimer) window.clearInterval(state.aiDispatcherMonitorTimer);
    state.aiDispatcherMonitorTimer = window.setInterval(() => {
      if (!state.aiDispatcherChannelReady) connectAiDispatcherChannel();
    }, 2000);
    connectAiDispatcherChannel();
    return true;
  }

  function stopAiDispatcherChannel() {
    if (state.aiDispatcherMonitorTimer) window.clearInterval(state.aiDispatcherMonitorTimer);
    state.aiDispatcherMonitorTimer = null;
    if (state.aiDispatcherReconnectTimer) window.clearTimeout(state.aiDispatcherReconnectTimer);
    state.aiDispatcherReconnectTimer = null;
    const socket = state.aiDispatcherSocket;
    state.aiDispatcherSocket = null;
    state.aiDispatcherChannelReady = false;
    if (socket) { try { socket.onclose = null; socket.close(1000, 'GeoFS ATC Desk closed'); } catch (_) {} }
  }

  function addMessage(item) {
    if (!item) return;
    const presencePacket = parseAtcPresencePacket(item.msg);
    if (presencePacket) { rememberAtcPresencePacket(item, presencePacket); return; }
    const aiHostPacket = parseAiHostPacket(item.msg);
    if (aiHostPacket) { rememberAiHostPacket(item, aiHostPacket); return; }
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
    // AI conversations are initiated only from the private AI ATC panel; multiplayer chat is reserved for human ATC.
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
    DIR: { service: 'DIRECTOR', color: '#a98bff', priority: 22 },
    DIRECTOR: { service: 'DIRECTOR', color: '#a98bff', priority: 22 },
    ARR: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    APCH: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    APPCH: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    APPROACH: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    ARRIVAL: { service: 'APPROACH', color: '#b88aff', priority: 20 },
    DEP: { service: 'DEPARTURE', color: '#60c7f2', priority: 25 },
    DPT: { service: 'DEPARTURE', color: '#60c7f2', priority: 25 },
    DEPARTURE: { service: 'DEPARTURE', color: '#60c7f2', priority: 25 },
    DEL: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    CLD: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    CLR: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    CLNC: { service: 'CLEARANCE', color: '#ffd166', priority: 35 },
    ATIS: { service: 'ATIS', color: '#d8a0ff', priority: 40 },
    AWOS: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    ASOS: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    AWIB: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    WX: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    MET: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    METEO: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    WEATHER: { service: 'WEATHER', color: '#d8a0ff', priority: 42 },
    CTR: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    ACC: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    CNTR: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    CENTER: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    ARTCC: { service: 'CONTROL', color: '#83aaff', priority: 50 },
    FSS: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    RDO: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    FIS: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    AFIS: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    INFO: { service: 'FLIGHT SERVICE', color: '#83aaff', priority: 55 },
    RCO: { service: 'RADIO OUTLET', color: '#83aaff', priority: 56 },
    CTAF: { service: 'CTAF', color: '#ffb86b', priority: 60 },
    ATF: { service: 'CTAF', color: '#ffb86b', priority: 60 },
    MULTICOM: { service: 'CTAF', color: '#ffb86b', priority: 60 },
    UNICOM: { service: 'UNICOM', color: '#ffb86b', priority: 61 },
    UNIC: { service: 'UNICOM', color: '#ffb86b', priority: 61 },
    UNI: { service: 'UNICOM', color: '#ffb86b', priority: 61 },
    RMP: { service: 'RAMP', color: '#9fd0c8', priority: 70 },
    RAMP: { service: 'RAMP', color: '#9fd0c8', priority: 70 },
    APN: { service: 'RAMP', color: '#9fd0c8', priority: 70 },
    APRON: { service: 'RAMP', color: '#9fd0c8', priority: 70 },
    AG: { service: 'RADIO OUTLET', color: '#83aaff', priority: 56 }
  };

  function classifyAirportFrequency(typeValue, descriptionValue) {
    const rawType = clean(typeValue).toUpperCase();
    const type = rawType.replace(/[^A-Z0-9]/g, '');
    const description = clean(descriptionValue);
    const text = `${rawType} ${description}`.toUpperCase();
    let config = AIRPORT_FREQUENCY_TYPES[type];
    if (!config) {
      if (/\b(?:DIRECTOR|DIR)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.DIR;
      else if (/\b(?:APPROACH|APPCH|APCH|ARRIVAL|ARR)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.APP;
      else if (/\b(?:DEPARTURE|DEP|DPT)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.DEP;
      else if (/\b(?:TOWER|TWR)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.TWR;
      else if (/\b(?:GROUND|GND)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.GND;
      else if (/\b(?:CLEARANCE|DELIVERY|CLD|CLNC)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.DEL;
      else if (/\bATIS\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.ATIS;
      else if (/\b(?:AWOS|ASOS|AWIB|WEATHER|METEO|METEOROLOGICAL|WX|MET)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.WX;
      else if (/\b(?:CENTER|CENTRE|CONTROL|AREA CONTROL|ACC|CNTR|ARTCC)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.CTR;
      else if (/\b(?:CTAF|ATF|MULTICOM|TRAFFIC ADVISORY)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.CTAF;
      else if (/\b(?:UNICOM|UNIC|UNICOM STATION)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.UNICOM;
      else if (/\b(?:RAMP|APRON|APN)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.RMP;
      else if (/\b(?:RADIO OUTLET|RCO|AIR.?GROUND)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.RCO;
      else if (/\b(?:FLIGHT SERVICE|FSS|FIS|AFIS|INFO)\b/.test(text)) config = AIRPORT_FREQUENCY_TYPES.FSS;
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
    // Keep every distinct published service/frequency pair. The source type field
    // is not a controlled vocabulary, so aliases are normalized above; collapsing
    // to one frequency per service would hide additional APP/ARR sectors and
    // service channels that the user needs to select explicitly.
    const typePriority = {
      TWR: 0, APP: 0, ARR: 1, APCH: 2, APPCH: 3, DIR: 0, DIRECTOR: 0,
      DEP: 0, DPT: 1, GND: 0, DEL: 0, CLD: 1, CLR: 2, CLNC: 3,
      ATIS: 0, AWOS: 0, ASOS: 1, AWIB: 2, WX: 0, MET: 1,
      CTR: 0, ACC: 1, CNTR: 2, CENTER: 3, FSS: 0, RDO: 1,
      RCO: 0, CTAF: 0, ATF: 1, UNICOM: 0, UNIC: 1, RMP: 0, APN: 1, APRON: 2
    };
    const servicePriority = {
      TOWER: 10, APPROACH: 20, DIRECTOR: 22, DEPARTURE: 25, GROUND: 30, CLEARANCE: 35,
      ATIS: 40, WEATHER: 42, CONTROL: 50, 'FLIGHT SERVICE': 55,
      'RADIO OUTLET': 56, CTAF: 60, UNICOM: 61, RAMP: 70
    };
    for (const [icao, list] of byAirport) {
      const sorted = [...list].sort((a, b) =>
        (servicePriority[a.service] ?? 90) - (servicePriority[b.service] ?? 90)
        || (typePriority[a.type] ?? 99) - (typePriority[b.type] ?? 99)
        || a.frequency.localeCompare(b.frequency)
        || a.description.localeCompare(b.description));
      // Exactly one published frequency per normalized controller service.
      // Prefer the canonical source type (TWR/APP/DIR/DEP/...) and then use
      // a stable frequency/description order when the source has duplicates.
      const unique = new Map();
      for (const item of sorted) {
        if (!unique.has(item.service)) unique.set(item.service, item);
      }
      byAirport.set(icao, [...unique.values()]);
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

  const AIRPORT_FREQUENCY_SERVICE_ORDER = [
    'TOWER', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'GROUND', 'CLEARANCE', 'ATIS', 'WEATHER',
    'CONTROL', 'FLIGHT SERVICE', 'RADIO OUTLET', 'CTAF', 'UNICOM', 'RAMP'
  ];

  function describeAirportFrequencyCoverage(icao, frequencies) {
    const counts = new Map();
    for (const item of frequencies || []) counts.set(item.service, (counts.get(item.service) || 0) + 1);
    const present = AIRPORT_FREQUENCY_SERVICE_ORDER.filter(service => counts.has(service));
    const missing = AIRPORT_FREQUENCY_SERVICE_ORDER.filter(service => !counts.has(service));
    const presentText = present.map(service => counts.get(service) > 1 ? `${service} (${counts.get(service)})` : service).join(', ');
    const missingText = missing.length ? `Not listed in OurAirports: ${missing.join(', ')}.` : 'All supported service categories have at least one listed frequency.';
    return `${icao} · ${frequencies.length} frequencies · Available: ${presentText || 'none'}. ${missingText}`;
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
    if (state.atcPresence.status === 'active' && state.atcPresence.station
      && (state.atcPresence.station.frequency !== normalizeComFrequency(item.frequency)
        || state.atcPresence.station.service !== atcPresenceServiceName(item.service))) {
      releaseAtcPosition('Released because you tuned away from the controlled position.');
    }
    const index = state.airportFrequencies.indexOf(item);
    const select = qs('#gaf20-channel');
    const input = qs('#gaf20-frequency');
    if (!input) return false;
    state.selectedAirportFrequencyId = item.id;
    state.atcPresenceSelectedFrequencyId = item.id;
    if (select && index >= 0) select.value = String(index);
    const atcPosition = qs('#gaf23-atc-position');
    if (atcPosition) atcPosition.value = item.id;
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
    if (state.atcPresence.status === 'active' && state.atcPresence.station
      && (!item || state.atcPresence.station.frequency !== frequency
        || state.atcPresence.station.service !== atcPresenceServiceName(item.service))) {
      releaseAtcPosition('Released because you tuned away from the controlled position.');
    }
    state.selectedAirportFrequencyId = item?.id || '';
    if (!['pending', 'active'].includes(state.atcPresence.status)) {
      state.atcPresenceSelectedFrequencyId = item?.id || '';
      const atcPosition = qs('#gaf23-atc-position');
      if (atcPosition) atcPosition.value = state.atcPresenceSelectedFrequencyId;
    }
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
    if (state.atcPresence?.station && state.atcPresence.station.icao !== icao) releaseAtcPosition('Released because the selected airport changed.');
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
      renderAtcPositionOptions();
      state.airportFrequencyLoading = false;
      renderAirportFrequencyOptions();
      if (!frequencies.length) {
        setAirportFrequencyStatus(`${icao} · no COM frequencies were found in OurAirports. No service frequencies have been invented; verify a channel in a current airport source before adding it.`, 'warn');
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
      setAirportFrequencyStatus(describeAirportFrequencyCoverage(icao, frequencies), 'ok');
      updateComChatHighlights();
      console.info(`[GeoFS ATC Desk ${VERSION}] ${icao}: loaded ${count} airport COM frequencies from OurAirports.`, frequencies);
      return true;
    } catch (error) {
      if (token !== state.airportFrequencyRequestToken || state.stopped) return false;
      state.airportFrequencyLoading = false;
      state.airportFrequencies = [];
      renderAirportFrequencyOptions();
      renderAtcPositionOptions();
      setAirportFrequencyStatus(`${icao} · ${clean(error?.message || 'Unable to load airport frequencies.')} · no unverified channels have been added.`, 'error');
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
  function getValidatedAiHandoff(handoff, airport, currentService) {
    if (!handoff || typeof handoff !== 'object') return null;
    const service = clean(handoff.service || '').toUpperCase().replace(/\s+/g, ' ');
    const frequency = normalizeComFrequency(handoff.frequency || '');
    if (!service || !AI_ATC_SUPPORTED_SERVICES.has(service) || !frequency
      || service === String(currentService || '').toUpperCase()) return null;
    const listed = (airport?.frequencies || []).some(item =>
      String(item?.service || '').toUpperCase() === service
      && normalizeComFrequency(item?.frequency || '') === frequency);
    return listed ? { service, frequency } : null;
  }

  async function tuneNativeCom1Frequency(frequencyValue) {
    const frequency = normalizeComFrequency(frequencyValue || '');
    if (!frequency || PAGE_MODE !== 'sim') return false;
    const numeric = Number(frequency);
    const unit = window.geofs?.radio?.units?.COM1;
    const input = document.querySelector('[name="COMFrequency"]');
    let attempted = false;

    // Use GeoFS' native COM field first, so its normal change handlers run.
    if (input) {
      try {
        const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement?.prototype || {}, 'value');
        if (descriptor?.set) descriptor.set.call(input, frequency);
        else input.value = frequency;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        attempted = true;
      } catch (error) {
        console.warn(`[GeoFS ATC Desk ${VERSION}] Native COM1 input update failed:`, error);
      }
    }

    // Synchronize the exposed GeoFS COM1 state too; some radio stacks do not expose an editable field.
    if (unit) {
      try {
        unit.frequency = numeric;
        if (Number(unit.frequency).toFixed(3) === frequency) attempted = true;
      } catch (_) {}
      try {
        if ('rawFrequency' in unit) {
          unit.rawFrequency = Math.round(numeric * 1000);
          if (Number(unit.rawFrequency) === Math.round(numeric * 1000)) attempted = true;
        }
      } catch (_) {}
    }

    if (!attempted) return false;
    await new Promise(resolve => window.setTimeout(resolve, 120));
    return getNativeCom1Frequency() === frequency;
  }

  // Stable 64-bit FNV-1a key: targeted AI messages never expose the account ID in public chat.
  function aiRecipientKey(value) {
    const raw = String(value ?? '');
    if (!raw) return '';
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    const mask = 0xffffffffffffffffn;
    for (let i = 0; i < raw.length; i++) {
      hash ^= BigInt(raw.charCodeAt(i) & 0xff);
      hash = (hash * prime) & mask;
    }
    return hash.toString(36);
  }

  function parseVirtualComPacket(rawValue) {
    const raw = decode(rawValue);
    // Legacy envelope support: older ATC Desk clients used hidden GAF48 frames.
    const legacy = raw.match(/^GAF48\|(T|P)\|(1\d\d\.\d{3})\|([\s\S]{1,54})$/);
    if (legacy) {
      const frequency = normalizeComFrequency(legacy[2]);
      const text = clean(legacy[4]);
      return frequency && text ? { kind: legacy[1], frequency, text, targetId: '', legacy: true } : null;
    }
    // Legacy targeted AI chat packets are parsed only for backward compatibility.
    // The 4.26 AI dispatcher uses the private AI ATC panel; this parser remains only for legacy packet compatibility.
    const targeted = raw.match(/^([\s\S]{1,56}) \[COM (1\d\d\.\d{3})\]\[TO ([a-z0-9_-]{1,16})\]$/i);
    if (targeted) {
      const frequency = normalizeComFrequency(targeted[2]);
      const text = clean(targeted[1]);
      const targetId = String(targeted[3] || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 16);
      return frequency && text && targetId ? { kind: 'T', frequency, text, targetId, legacy: false } : null;
    }
    // Normal human ATC remains a frequency-wide broadcast unless a recipient is encoded.
    const visible = raw.match(/^([\s\S]{1,56}) \[COM (1\d\d\.\d{3})\]$/);
    if (!visible) return null;
    const frequency = normalizeComFrequency(visible[2]);
    const text = clean(visible[1]);
    return frequency && text ? { kind: 'T', frequency, text, targetId: '', legacy: false } : null;
  }

  function virtualComPacket(kind, frequency, text, targetId = '') {
    const safeText = text.replace(/[|\u0000-\u001f\u007f]/g, ' ');
    if (kind === 'T') {
      const target = String(targetId || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 16);
      return `${safeText} [COM ${frequency}]${target ? `[TO ${target}]` : ''}`;
    }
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
    try {
      // Create the dedicated Web Audio context during the real user gesture.
      // Creating it during a genuine user gesture avoids browser autoplay restrictions.
      const audioContext = getVirtualComAudioContext();
      if (audioContext.state === 'suspended') audioContext.resume().catch(() => {});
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
      heading.textContent = `${clean(item.author || 'ATC')} · ${item.ai ? 'AI ATC' : 'HUMAN ATC'} · ${item.frequency} MHz`;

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

  // Fixed ATC voice profile: pilots cannot choose or alter the controller voice.
  // The addon automatically selects the highest-ranked English voice exposed by
  // the local browser/OS speech engine. Voice inventories are device-dependent.
  const FIXED_ATC_VOICE_PROFILE = Object.freeze({
    voiceLang: 'en-US',
    speakingRate: 0.93,
    pitch: 1.0,
    volume: 1.0,
    aviationPronunciation: true,
    radioEffects: true
  });

  function defaultVirtualComVoiceSettings() {
    return { ...FIXED_ATC_VOICE_PROFILE };
  }

  function loadVirtualComVoiceSettings() {
    // Deliberately ignore any preferences saved by older releases.
    // All clients use the same fixed tuning profile; only the local voice
    // implementation available on a device can differ.
    state.virtualComVoiceSettings = defaultVirtualComVoiceSettings();
    return state.virtualComVoiceSettings;
  }

  function getAvailableEnglishVoices() {
    const synth = window.speechSynthesis;
    if (!synth || typeof synth.getVoices !== 'function') return [];
    try {
      return [...synth.getVoices()].filter(voice =>
        voice && /^en(?:[-_]|$)/i.test(String(voice.lang || ''))
      );
    } catch (_) {
      return [];
    }
  }

  function localVoiceQualityScore(voice) {
    const name = String(voice?.name || '').toLowerCase();
    const lang = String(voice?.lang || '').toLowerCase();
    let score = 0;

    // Prefer explicitly marketed natural/neural speech engines first.
    if (/natural|neural|premium|enhanced/.test(name)) score += 160;
    // Prefer newer Microsoft natural voices when the OS exposes them.
    if (/microsoft/.test(name) && /\b(aria|jenny|ava|guy|andrew|ryan|sonia|libby|maisie)\b/.test(name)) score += 115;
    // Common high-quality English voice engines, when present in Chromium.
    if (/google\s+us\s+english/.test(name)) score += 145;
    else if (/google/.test(name) && /english|en[-_]/.test(`${name} ${lang}`)) score += 100;
    // Common established English voices on Apple and other platforms.
    if (/\b(samantha|alex|daniel|serena|moira|karen|tessa)\b/.test(name)) score += 90;
    // Last-resort legacy Windows voices remain preferable to a non-English voice.
    if (/\b(zira|david|mark|hazel)\b/.test(name)) score += 55;

    if (/^en[-_]us/.test(lang)) score += 45;
    else if (/^en[-_]gb/.test(lang)) score += 34;
    else if (/^en[-_]au/.test(lang)) score += 28;
    else if (/^en[-_]ca/.test(lang)) score += 24;
    else score += 12;

    // Small tie-breakers only; a default voice must not outrank a better natural voice.
    if (voice?.default) score += 2;
    if (voice?.localService === false && /natural|neural|online/.test(name)) score += 3;
    return score;
  }

  function getSelectedLocalVoice() {
    const voices = getAvailableEnglishVoices();
    if (!voices.length) return null;
    voices.sort((a, b) => {
      const scoreDiff = localVoiceQualityScore(b) - localVoiceQualityScore(a);
      if (scoreDiff) return scoreDiff;
      const langDiff = String(a.lang || '').localeCompare(String(b.lang || ''));
      return langDiff || String(a.name || '').localeCompare(String(b.name || ''));
    });
    state.virtualComFixedVoice = voices[0];
    return voices[0];
  }

  function appendAiPilotPanelMessage(author, message, frequency, kind = 'ai') {
    const text = clean(message).slice(0, 220);
    if (!text) return;
    state.aiPanelMessages.push({ author: clean(author || 'AI ATC').slice(0, 28), text, frequency: normalizeComFrequency(frequency), kind, at: Date.now() });
    if (state.aiPanelMessages.length > 60) state.aiPanelMessages.splice(0, state.aiPanelMessages.length - 60);
    refreshAiPilotPanel();
  }

  function setAiPilotPanelStatus(message, kind = 'wait') {
    const status = document.getElementById('gaf426-ai-status');
    if (!status) return;
    status.textContent = clean(message);
    status.dataset.kind = kind;
    const mode = document.getElementById('gaf426-ai-mode');
    if (mode) {
      mode.textContent = kind === 'human' ? 'HUMAN ATC' : (kind === 'ok' ? 'AI ATC' : (kind === 'error' ? 'UNAVAILABLE' : 'READY / WAIT'));
      mode.dataset.kind = kind;
    }
    refreshAiPilotPanelControls();
  }

  async function loadAiPilotAirportFrequencyDirectory(icaoOverride = '', force = false) {
    if (PAGE_MODE !== 'sim') return null;
    const requestedIcao = clean(icaoOverride || state.aiPilotManualIcao
      || state.aiPilotAirportContext?.icao || document.getElementById('gaf426-ai-icao')?.value || '')
      .toUpperCase();
    const cached = state.aiPilotAirportFrequencyDirectory;
    if (!force && cached && (!requestedIcao || cached.icao === requestedIcao)
        && Date.now() - cached.loadedAt < 300000) return cached;
    if (state.aiPilotAirportFrequencyDirectoryPromise) {
      if (!requestedIcao || state.aiPilotAirportFrequencyDirectoryPromise.icao === requestedIcao) {
        return state.aiPilotAirportFrequencyDirectoryPromise.promise;
      }
    }

    const promise = (async () => {
      const [frequencyDb, airportLocations] = await Promise.all([
        fetchAirportFrequencyDatabase(), fetchAiAirportLocationDatabase()
      ]);
      let airport = requestedIcao ? airportLocations.get(requestedIcao) || null : null;
      let selectedIcao = requestedIcao;
      let distanceNm = null;
      if (!selectedIcao) {
        const aircraft = getLocalAiAircraftData();
        if (aircraft) {
          const candidates = [];
          for (const [icao, channels] of frequencyDb) {
            const supported = (channels || []).filter(item =>
              AI_ATC_SUPPORTED_SERVICES.has(String(item?.service || '').toUpperCase())
              && normalizeComFrequency(item?.frequency || ''));
            if (!supported.length) continue;
            const location = airportLocations.get(icao);
            if (!location) continue;
            const distance = haversineNm(aircraft.lat, aircraft.lon, location.lat, location.lon);
            if (Number.isFinite(distance) && distance <= 30) {
              candidates.push({ icao, airport: location, distanceNm: distance });
            }
          }
          candidates.sort((a, b) => a.distanceNm - b.distanceNm || a.icao.localeCompare(b.icao));
          if (candidates.length) {
            selectedIcao = candidates[0].icao;
            airport = candidates[0].airport;
            distanceNm = candidates[0].distanceNm;
          }
        }
      }
      if (!selectedIcao) {
        state.aiPilotAirportFrequencyDirectory = null;
        refreshAiPilotPanelControls();
        return null;
      }
      const items = (frequencyDb.get(selectedIcao) || []).filter(item =>
        AI_ATC_SUPPORTED_SERVICES.has(String(item?.service || '').toUpperCase())
        && normalizeComFrequency(item?.frequency || ''));
      const directory = {
        icao: selectedIcao,
        name: clean(airport?.name || selectedIcao).slice(0, 100),
        distanceNm: Number.isFinite(distanceNm) ? distanceNm : null,
        items,
        loadedAt: Date.now()
      };
      state.aiPilotAirportFrequencyDirectory = directory;
      state.airportFrequencyIcao = selectedIcao;
      const airportInput = document.getElementById('gaf426-ai-icao');
      if (airportInput && !airportInput.value) airportInput.value = selectedIcao;
      refreshAiPilotPanelControls();
      return directory;
    })();
    state.aiPilotAirportFrequencyDirectoryPromise = { icao: requestedIcao, promise };
    try { return await promise; }
    finally {
      if (state.aiPilotAirportFrequencyDirectoryPromise?.promise === promise) {
        state.aiPilotAirportFrequencyDirectoryPromise = null;
      }
    }
  }

  function renderAiPilotAirportFrequencyDirectory() {
    const root = document.getElementById('gaf426-ai-frequency-list');
    if (!root) return;
    root.replaceChildren();

    const context = state.aiPilotAirportFrequencyDirectory;
    const heading = document.createElement('div');
    heading.className = 'gaf426-ai-frequency-heading';
    heading.textContent = context
      ? 'AVAILABLE FREQUENCIES · ' + context.icao
      : 'AIRPORT FREQUENCIES';
    root.appendChild(heading);

    const frequencies = Array.isArray(context?.items) ? context.items : [];
    if (!context || !frequencies.length) {
      const empty = document.createElement('div');
      empty.className = 'gaf426-ai-frequency-empty';
      empty.textContent = context
        ? 'No supported frequencies are listed for this airport.'
        : 'Looking for the nearest airport, or enter its ICAO above.';
      root.appendChild(empty);
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'gaf426-ai-frequency-grid';
    const currentFrequency = getNativeCom1Frequency();
    for (const item of frequencies) {
      const frequency = normalizeComFrequency(item.frequency);
      const service = String(item.service).toUpperCase();
      const active = frequency === currentFrequency;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gaf426-ai-frequency-option';
      button.disabled = active;
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.title = clean(item.description || service + ' ' + frequency + ' MHz');
      const serviceName = document.createElement('span');
      serviceName.className = 'gaf426-ai-frequency-service';
      serviceName.textContent = service;
      const value = document.createElement('span');
      value.className = 'gaf426-ai-frequency-value';
      value.textContent = active ? frequency + ' · ACTIVE' : frequency + ' · TUNE';
      button.append(serviceName, value);
      button.addEventListener('click', async () => {
        button.disabled = true;
        const tuned = await tuneNativeCom1Frequency(frequency);
        if (!tuned) {
          button.disabled = false;
          setAiPilotPanelStatus('COM1 could not be tuned to ' + frequency + ' MHz. Check the GeoFS radio and retry.', 'error');
          return;
        }
        updateAiPilotPanelFrequency(frequency, context.icao);
        setAiPilotPanelStatus(context.icao + ' · ' + service + ' ' + frequency + ' MHz selected on COM1.', 'ok');
      });
      grid.appendChild(button);
    }
    root.appendChild(grid);
  }

  function refreshAiPilotPanelControls() {
    const frequency = getNativeCom1Frequency();
    const channel = document.getElementById('gaf426-ai-frequency');
    const input = document.getElementById('gaf426-ai-input');
    const send = document.getElementById('gaf426-ai-send');
    const context = state.aiPilotAirportContext;
    renderAiPilotAirportFrequencyDirectory();
    const serviceLabel = context && context.frequency === frequency ? `${context.icao} ${context.service}` : '';
    if (channel) channel.textContent = frequency
      ? `COM1 ${frequency} MHz${serviceLabel ? ` · ${serviceLabel}` : ''}`
      : 'COM1 NOT TUNED';
    const blocked = state.aiPanelPending || state.aiPanelMode === 'human' || !frequency || !state.aiWorkerReady;
    if (input) input.disabled = blocked;
    if (send) send.disabled = blocked || !clean(input?.value || '');
  }

  function refreshAiPilotPanel() {
    const log = document.getElementById('gaf426-ai-log');
    if (log) {
      log.replaceChildren();
      for (const entry of state.aiPanelMessages) {
        const bubble = document.createElement('div');
        bubble.className = `gaf426-ai-message ${entry.kind === 'pilot' ? 'pilot' : (entry.kind === 'human' ? 'human' : 'assistant')}`;
        const head = document.createElement('div');
        head.className = 'gaf426-ai-author';
        const stamp = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        head.textContent = `${entry.author} · ${stamp}${entry.frequency ? ` · ${entry.frequency}` : ''}`;
        const body = document.createElement('div');
        body.className = 'gaf426-ai-text';
        body.textContent = entry.text;
        bubble.append(head, body);
        log.appendChild(bubble);
      }
      log.scrollTop = log.scrollHeight;
    }
    refreshAiPilotPanelControls();
  }

  function updateAiPilotPanelFrequency(frequencyValue, preferredIcao = '') {
    const frequency = normalizeComFrequency(frequencyValue || '');
    const changed = frequency !== state.aiPanelLastFrequency;
    if (preferredIcao) state.aiPilotPreferredStationIcao = clean(preferredIcao).toUpperCase();
    else if (changed) state.aiPilotPreferredStationIcao = '';
    if (!changed) {
      // A COM monitor may notice the physical tune just before the handoff code.
      // Queue a preferred-airport refresh after any in-flight auto-detection finishes.
      if (preferredIcao && PAGE_MODE === 'sim') {
        const refreshPreferred = () => {
          if (getNativeCom1Frequency() !== frequency) return;
          if (state.aiPilotAirportContext?.icao !== state.aiPilotPreferredStationIcao) {
            void refreshAiPilotStationContext(true, state.aiPilotPreferredStationIcao);
          }
        };
        if (state.aiPilotAirportContextPromise) {
          void state.aiPilotAirportContextPromise.then(refreshPreferred, refreshPreferred);
        } else refreshPreferred();
      }
      return;
    }
    stopApproachVectorSession();
    state.aiPanelLastFrequency = frequency;
    state.aiPanelMode = 'unknown';
    state.aiPanelHumanOwnerKey = '';
    state.aiPanelActiveRequestId = '';
    state.aiPilotAirportContext = null;
    state.aiPilotAirportContextAt = 0;
    if (state.aiPanelPendingTimer) window.clearTimeout(state.aiPanelPendingTimer);
    state.aiPanelPendingTimer = null;
    state.aiPanelPending = false;
    setAiPilotPanelStatus(frequency ? 'COM1 changed · identifying the nearest airport and ATC service from your aircraft position…' : 'Tune COM1 to a supported airport ATC frequency.', 'wait');
    refreshAiPilotPanelControls();
    if (frequency && PAGE_MODE === 'sim') void refreshAiPilotStationContext(true, preferredIcao);
  }

  const APPROACH_VECTOR_MONITOR_MS = 1000;
  const APPROACH_VECTOR_SESSION_TTL_MS = 20 * 60 * 1000;
  const APPROACH_VECTOR_MAX_DISTANCE_NM = 60;
  const APPROACH_VECTOR_GO_AROUND_MARGIN_NM = 3.5;

  function stopApproachVectorSession(reason = '') {
    if (state.approachVectorTimer) window.clearInterval(state.approachVectorTimer);
    state.approachVectorTimer = null;
    state.approachVectorSession = null;
    state.approachVectorBusy = false;
    if (reason && PAGE_MODE === 'sim') setAiPilotPanelStatus(reason, 'wait');
  }

  function isSimVectorRequestForClient(text) {
    return /\b(?:vector|vectors|heading|fly heading|turn left|turn right|assign.*heading|assign.*vector)\b/i.test(clean(text));
  }

  function validateClientApproachPlan(plan, airport, aircraft, distanceNm, initialReply) {
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.steps)
        || plan.steps.length < 1 || plan.steps.length > 3) return null;
    const runway = clean(plan.runway || '').toUpperCase();
    if (!runway || !(airport?.runways || []).some(item => clean(item).toUpperCase() === runway)) return null;
    const runwayRecord = (airport?.runwayGeometry || []).find(item =>
      Array.isArray(item?.ends) && item.ends.some(end => clean(end?.id).toUpperCase() === runway));
    const threshold = runwayRecord?.ends?.find(end => clean(end?.id).toUpperCase() === runway);
    const reciprocal = runwayRecord?.ends?.find(end => clean(end?.id).toUpperCase() !== runway);
    if (!threshold || !reciprocal || !validAirportPoint(threshold) || !validAirportPoint(reciprocal)) return null;

    const measuredDistanceNm = haversineNm(aircraft.lat, aircraft.lon, Number(threshold.lat), Number(threshold.lon));
    if (!Number.isFinite(measuredDistanceNm) || measuredDistanceNm < 1.7
        || measuredDistanceNm > APPROACH_VECTOR_MAX_DISTANCE_NM) return null;
    const approachBearing = initialBearingDegrees(
      Number(threshold.lat), Number(threshold.lon), Number(reciprocal.lat), Number(reciprocal.lon)
    );
    if (!Number.isFinite(approachBearing)) return null;

    const initialHeading = clean(initialReply).match(/\b(?:heading|vector)\s*(?:to\s*)?(\d{1,3})\b/i);
    if (!initialHeading || Number(initialHeading[1]) > 359) return null;
    const initialTargetDistanceNm = Number(plan.initialTargetDistanceNm);
    if (!Number.isFinite(initialTargetDistanceNm) || initialTargetDistanceNm < 0
        || initialTargetDistanceNm >= measuredDistanceNm - 0.5
        || Math.abs(initialTargetDistanceNm - Number(plan.steps[0]?.triggerDistanceNm)) > 0.1) return null;

    let previousDistanceNm = measuredDistanceNm;
    const steps = [];
    for (let index = 0; index < plan.steps.length; index++) {
      const rawStep = plan.steps[index];
      const triggerDistanceNm = Number(rawStep?.triggerDistanceNm);
      const targetDistanceNm = Number(rawStep?.targetDistanceNm);
      if (!Number.isFinite(triggerDistanceNm) || triggerDistanceNm < 0.8 || triggerDistanceNm > 40
          || triggerDistanceNm >= previousDistanceNm - 0.8
          || !Number.isFinite(targetDistanceNm) || targetDistanceNm < 0
          || targetDistanceNm >= triggerDistanceNm - 0.2) return null;
      const expectedNextTarget = index + 1 < plan.steps.length
        ? Number(plan.steps[index + 1]?.triggerDistanceNm) : 0;
      if (Math.abs(targetDistanceNm - expectedNextTarget) > 0.1) return null;
      steps.push({
        triggerDistanceNm: Number(triggerDistanceNm.toFixed(2)),
        targetDistanceNm: Number(targetDistanceNm.toFixed(2))
      });
      previousDistanceNm = triggerDistanceNm;
    }
    return {
      runway,
      threshold: { lat: Number(threshold.lat), lon: Number(threshold.lon) },
      approachBearing,
      initialDistanceNm: measuredDistanceNm,
      steps
    };
  }

  function startApproachVectorSession(plan, stationContext, aircraft, recipientId, currentDistanceNm, initialReply) {
    stopApproachVectorSession();
    if (PAGE_MODE !== 'sim' || stationContext?.service !== 'APPROACH'
        || !stationContext?.icao || !stationContext?.frequency
        || !recipientId || aircraft?.onGround === true) return false;
    const validated = validateClientApproachPlan(plan, stationContext.airport, aircraft, currentDistanceNm, initialReply);
    if (!validated) return false;

    const sessionId = 'approach-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    state.approachVectorSession = {
      sessionId,
      icao: stationContext.icao,
      frequency: normalizeComFrequency(stationContext.frequency),
      service: 'APPROACH',
      recipientId: String(recipientId).toLowerCase(),
      pilotId: String(recipientId),
      runway: validated.runway,
      threshold: validated.threshold,
      approachBearing: validated.approachBearing,
      steps: validated.steps,
      nextStepIndex: 0,
      initialDistanceNm: validated.initialDistanceNm,
      expiresAt: Date.now() + APPROACH_VECTOR_SESSION_TTL_MS
    };
    state.approachVectorTimer = window.setInterval(() => {
      void advanceApproachVectorSession();
    }, APPROACH_VECTOR_MONITOR_MS);
    setAiPilotPanelStatus(
      'Approach vectoring active · runway ' + validated.runway + ' · ' + validated.steps.length + ' automatic updates planned.',
      'ok'
    );
    return true;
  }

  async function advanceApproachVectorSession() {
    const session = state.approachVectorSession;
    if (!session || state.approachVectorBusy || PAGE_MODE !== 'sim') return;
    if (Date.now() >= session.expiresAt) {
      stopApproachVectorSession('Approach vector sequence expired.');
      return;
    }
    const station = state.aiPilotAirportContext;
    if ((station?.icao && station.icao !== session.icao)
        || (station?.frequency && normalizeComFrequency(station.frequency) !== session.frequency)
        || getNativeCom1Frequency() !== session.frequency
        || !getLocalAiRecipientIds().includes(session.recipientId)) {
      stopApproachVectorSession();
      return;
    }
    const humanOwner = getAtcPresenceOwner({
      icao: session.icao, service: aiPresenceService('APPROACH'), frequency: session.frequency
    });
    if (humanOwner) {
      stopApproachVectorSession('Human Approach controller is active; automatic AI vectors stopped.');
      return;
    }

    const aircraft = getLocalAiAircraftData();
    if (!aircraft || aircraft.onGround === true
        || aircraft.lat == null || aircraft.lon == null
        || !Number.isFinite(Number(aircraft.lat)) || !Number.isFinite(Number(aircraft.lon))) {
      if (aircraft?.onGround === true) stopApproachVectorSession('Approach sequence complete · aircraft on the ground.');
      return;
    }
    const distanceNm = haversineNm(
      aircraft.lat, aircraft.lon, session.threshold.lat, session.threshold.lon
    );
    if (!Number.isFinite(distanceNm) || distanceNm > APPROACH_VECTOR_MAX_DISTANCE_NM
        || distanceNm > session.initialDistanceNm + APPROACH_VECTOR_GO_AROUND_MARGIN_NM) {
      stopApproachVectorSession('Approach vector sequence stopped · aircraft is no longer tracking the planned arrival.');
      return;
    }

    const step = session.steps[session.nextStepIndex];
    if (!step || distanceNm > step.triggerDistanceNm || Date.now() < Number(session.retryAfterAt || 0)) return;

    const target = destinationPoint(
      session.threshold.lat, session.threshold.lon, (session.approachBearing + 180) % 360, step.targetDistanceNm
    );
    const liveHeading = target
      ? initialBearingDegrees(aircraft.lat, aircraft.lon, target.lat, target.lon)
      : null;
    if (!Number.isFinite(liveHeading)) {
      stopApproachVectorSession('Approach vector sequence stopped · runway guidance could not be recalculated.');
      return;
    }
    const headingText = String(Math.round(normalizeHeading(liveHeading)) % 360).padStart(3, '0');
    const stepReply = (aircraft.callsign || 'Aircraft') + ', turn heading ' + headingText + ' for runway ' + session.runway + '.';

    state.approachVectorBusy = true;
    try {
      // Recalculate each heading from the live aircraft position and charted runway axis.
      const delivery = await deliverAiPanelMessage(
        session.recipientId,
        session.frequency,
        stepReply,
        session.sessionId + '|vector-' + (session.nextStepIndex + 1),
        session.icao,
        'APPROACH',
        'AI',
        true
      );
      if (!delivery.ok) {
        session.retryAfterAt = Date.now() + 5000;
        setAiPilotPanelStatus('Approach update could not be delivered; retrying shortly.', 'warn');
        return;
      }
      session.retryAfterAt = 0;
      session.nextStepIndex++;
      if (session.nextStepIndex >= session.steps.length) {
        stopApproachVectorSession('Approach vector sequence completed · runway ' + session.runway + '.');
      } else {
        const next = session.steps[session.nextStepIndex];
        setAiPilotPanelStatus(
          'Approach update sent · runway ' + session.runway + ' · next update at ' + next.triggerDistanceNm.toFixed(1) + ' NM.',
          'ok'
        );
      }
    } finally {
      state.approachVectorBusy = false;
    }
  }

  function getLocalAiFlightPlanData(activeIndexOverride = null) {
    const candidates = [
      window.geofs?.flightPlan,
      window.geofs?.api?.flightPlan,
      window.geofs?.nav?.flightPlan
    ].filter(value => value && typeof value === 'object');
    let controller = null, rawWaypoints = null;
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) { controller = candidate; rawWaypoints = candidate; break; }
      for (const key of ['flightPlan', 'route', 'waypoints', '_flightPlan']) {
        if (Array.isArray(candidate[key])) { controller = candidate; rawWaypoints = candidate[key]; break; }
      }
      if (rawWaypoints) break;
    }
    if (!Array.isArray(rawWaypoints)) return { available: false, activeIndex: 0, waypoints: [] };
    const waypoints = rawWaypoints.slice(0, 40).map(wp => {
      if (!wp || typeof wp !== 'object') return null;
      const lat = Number(wp.lat), lon = Number(wp.lon);
      if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null;
      const altitude = wp.alt == null ? '' : (typeof wp.alt === 'number' && Number.isFinite(wp.alt) ? Math.max(0, Math.min(80000, wp.alt)) : clean(wp.alt).slice(0, 12));
      const speed = wp.spd == null ? '' : (typeof wp.spd === 'number' && Number.isFinite(wp.spd) ? Math.max(0, Math.min(1500, wp.spd)) : clean(wp.spd).slice(0, 12));
      const heading = wp.heading != null && Number.isFinite(Number(wp.heading)) ? ((Number(wp.heading) % 360) + 360) % 360 : null;
      return {
        ident: clean(wp.ident || '').slice(0, 24),
        type: clean(wp.type || '').toUpperCase().slice(0, 12),
        lat, lon, alt: altitude, spd: speed, heading
      };
    }).filter(Boolean);
    const candidatesForIndex = [
      activeIndexOverride,
      controller?.activeWaypointIndex,
      controller?.currentWaypointIndex,
      controller?.currentIndex,
      controller?.activeIndex,
      controller?.waypointIndex
    ];
    const candidateIndex = candidatesForIndex.find(value => value != null && value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0);
    const activeIndex = candidateIndex == null ? 0 : Math.min(Math.max(0, waypoints.length - 1), Number(candidateIndex));
    return { available: waypoints.length > 0, activeIndex, waypoints };
  }

  function flightPlanSignature(plan) {
    return (plan?.waypoints || []).map(wp => [wp.type, wp.ident, Number(wp.lat).toFixed(4), Number(wp.lon).toFixed(4), wp.alt, wp.spd, wp.heading].join(':')).join('|');
  }

  function deriveFlightPlanDepartureRunway(plan, chart, waypointType = 'DPT') {
    if (!plan?.available || !Array.isArray(plan.waypoints) || !Array.isArray(chart?.runways)) return '';
    const departureIndex = plan.waypoints.findIndex(wp => wp.type === waypointType);
    if (departureIndex < 0) return '';
    const departure = plan.waypoints[departureIndex];
    const explicit = clean(departure.ident || '').match(/(?:RUNWAY|RWY|R)?\s*(0?\d{1,2})\s*([LRC])?$/i);
    if (explicit) {
      const ident = String(Number(explicit[1])).padStart(2, '0') + String(explicit[2] || '').toUpperCase();
      if (chart.runways.some(runway => (runway?.ends || []).some(end => clean(end?.id).toUpperCase() === ident))) return ident;
    }
    let desiredHeading = departure.heading;
    if (desiredHeading == null) {
      const neighbour = waypointType === 'DST'
        ? [...plan.waypoints.slice(0, departureIndex)].reverse().find(wp => wp.type !== 'DPT')
        : plan.waypoints.slice(departureIndex + 1).find(wp => wp.type !== 'DST');
      if (neighbour) desiredHeading = waypointType === 'DST'
        ? initialBearingDegrees(neighbour.lat, neighbour.lon, departure.lat, departure.lon)
        : initialBearingDegrees(departure.lat, departure.lon, neighbour.lat, neighbour.lon);
    }
    if (desiredHeading == null || !Number.isFinite(Number(desiredHeading))) return '';
    let best = null;
    for (const runway of chart.runways) {
      const ends = Array.isArray(runway?.ends) ? runway.ends.slice(0, 2) : [];
      if (ends.length !== 2) continue;
      for (let i = 0; i < 2; i++) {
        const end = ends[i], opposite = ends[1 - i];
        const ident = clean(end?.id || '').toUpperCase();
        const bearing = initialBearingDegrees(end, opposite);
        if (!ident || bearing == null) continue;
        const delta = Math.abs(((Number(desiredHeading) - bearing + 540) % 360) - 180);
        const positionDistance = validAirportPoint(departure)
          ? haversineNm(departure.lat, departure.lon, Number(end.lat), Number(end.lon)) : Infinity;
        const score = delta + Math.min(positionDistance, 5) * 2;
        if (!best || score < best.score) best = { ident, delta, positionDistance, score };
      }
    }
    return best && (best.delta <= 18 || best.positionDistance <= 0.25) ? best.ident : '';
  }

  function getLocalAiAircraftData() {
    const aircraft = window.geofs?.aircraft?.instance;
    const animation = window.geofs?.animation?.values || {};
    if (!aircraft) return null;
    const lla = aircraft.llaLocation || aircraft.lastLlaLocation || aircraft.lastPosition;
    const lat = Number(lla?.[0] ?? animation.latitude ?? animation.lat);
    const lon = Number(lla?.[1] ?? animation.longitude ?? animation.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const altitudeM = Number(lla?.[2] ?? animation.altitude);
    const altitudeFt = Number.isFinite(altitudeM) ? altitudeM * FEET_PER_METER
      : (Number.isFinite(Number(animation.altitudeFt)) ? Number(animation.altitudeFt) : null);
    const speedValue = Number(animation.groundSpeedKnt ?? (Number(aircraft.groundSpeed) * 1.943844));
    const headingValue = Number(animation.heading360 ?? animation.heading);
    const aircraftRecord = aircraft.aircraftRecord || {};
    return {
      lat, lon, altitudeFt: Number.isFinite(altitudeFt) ? altitudeFt : null,
      speedKnots: Number.isFinite(speedValue) && speedValue >= 0 ? speedValue : null,
      heading: Number.isFinite(headingValue) ? ((headingValue % 360) + 360) % 360 : null,
      aircraftType: clean(aircraftRecord.name || aircraftRecord.model || aircraftRecord.icao || 'Unknown').slice(0, 48),
      callsign: currentVirtualComCallsign(),
      // GeoFS exposes groundContact as numeric 1 in some builds and boolean true in others.
      onGround: [animation.groundContact, animation.onGround, aircraft.groundContact, aircraft.onGround]
        .some(value => value === true || value === 1 || value === '1'),
      receivedAt: Date.now()
    };
  }

  // Traffic awareness is based only on the current in-game
  // multiplayer user cache. It is not a real-world surveillance source and
  // must never be treated as operational separation assurance.
  function isAiAircraftConfirmedOnAirportGround(aircraft, stationContext) {
    if (aircraft?.onGround !== true || aircraft.altitudeFt == null || aircraft.altitudeFt === ''
        || !Number.isFinite(Number(aircraft.altitudeFt))) return false;
    const elevationCandidates = [
      stationContext?.airportLocation?.elevationFt,
      stationContext?.airport?.elevationFt
    ].filter(value => value != null && value !== '').map(Number).filter(Number.isFinite);
    if (elevationCandidates.length) {
      const airportElevationFt = elevationCandidates[0];
      if (Math.abs(Number(aircraft.altitudeFt) - airportElevationFt) > 150) return false;
    }
    return true;
  }

  function getGeoFsSimulationTrafficSnapshot(ownAircraft) {
    const users = state.mp?.users;
    const now = Date.now();
    const updateAge = state.latestPlayersReceivedAt ? now - state.latestPlayersReceivedAt : Infinity;
    const mapAge = state.latestNativeMapReceivedAt ? now - state.latestNativeMapReceivedAt : Infinity;
    const freshMultiplayerData = (updateAge >= 0 && updateAge <= AI_ATC_PLAYER_DATA_MAX_AGE_MS)
      || (mapAge >= 0 && mapAge <= AI_ATC_PLAYER_DATA_MAX_AGE_MS);
    if (!users || typeof users !== 'object' || !freshMultiplayerData
      || !ownAircraft || !Number.isFinite(ownAircraft.lat) || !Number.isFinite(ownAircraft.lon)) {
      return { available: false, observedAt: now, source: 'unavailable_or_stale', players: [] };
    }
    const ownIds = new Set([state.mp?.myId, state.geofs?.userRecord?.id]
      .filter(value => value != null && value !== '').map(String));
    const players = [];
    for (const [key, user] of Object.entries(users)) {
      if (!user || typeof user !== 'object') continue;
      const ids = [key, user.id, user.uid, user.userId, user.playerId]
        .filter(value => value != null).map(String);
      if (ids.some(id => ownIds.has(id))) continue;
      const raw = user.lastUpdate && typeof user.lastUpdate === 'object' ? user.lastUpdate : null;
      if (!raw) continue;
      const data = getUserRawData(raw, user, Date.now(), 0, null);
      if (!data || !Number.isFinite(data.lat) || !Number.isFinite(data.lon)
        || !Number.isFinite(data.altitudeFt)) continue;
      const distanceNm = haversineNm(ownAircraft.lat, ownAircraft.lon, data.lat, data.lon);
      if (!Number.isFinite(distanceNm) || distanceNm > 20) continue;
      const bearing = initialBearingDegrees(ownAircraft.lat, ownAircraft.lon, data.lat, data.lon);
      players.push({
        callsign: clean(data.callsign || 'UNKNOWN').slice(0, 24),
        lat: Number(data.lat), lon: Number(data.lon),
        altitudeFt: Math.round(data.altitudeFt),
        speedKnots: data.speedKnots == null ? null : Math.round(data.speedKnots),
        heading: data.heading == null ? null : Math.round(data.heading),
        distanceNm: Number(distanceNm.toFixed(2)),
        bearing: bearing == null ? null : Math.round(bearing),
        relativeAltitudeFt: Math.round(data.altitudeFt - ownAircraft.altitudeFt)
      });
    }
    players.sort((a, b) => a.distanceNm - b.distanceNm);
    return {
      available: true,
      observedAt: now,
      snapshotAgeMs: Math.max(0, Math.min(updateAge, mapAge)),
      source: 'GeoFS multiplayer user cache',
      radiusNm: 20,
      observedPlayers: players.length,
      players: players.slice(0, 24)
    };
  }

  function parseAiAirportLocationDatabase(csvText) {
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) throw new Error('Airport location database is empty.');
    const header = rows[0].map(value => clean(value).toLowerCase());
    const column = name => header.indexOf(name);
    const identIndex = column('ident'), typeIndex = column('type'), nameIndex = column('name');
    const latIndex = column('latitude_deg'), lonIndex = column('longitude_deg');
    const elevationIndex = column('elevation_ft');
    if ([identIndex, typeIndex, latIndex, lonIndex].some(index => index < 0)) {
      throw new Error('Airport location database has an unrecognized CSV schema.');
    }
    const airports = new Map();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const icao = clean(row[identIndex]).toUpperCase();
      const type = clean(row[typeIndex]).toLowerCase();
      const lat = Number(row[latIndex]), lon = Number(row[lonIndex]);
      if (!/^[A-Z0-9]{4}$/.test(icao) || type === 'closed' || !Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const elevationFt = elevationIndex >= 0 && clean(row[elevationIndex]) !== '' && Number.isFinite(Number(row[elevationIndex]))
        ? Number(row[elevationIndex]) : null;
      airports.set(icao, { icao, type, name: clean(row[nameIndex] || icao).slice(0, 100), lat, lon, elevationFt });
    }
    if (!airports.size) throw new Error('No usable ICAO airport locations were found.');
    return airports;
  }

  async function fetchAiAirportLocationDatabase() {
    if (state.aiPilotAirportLocations) return state.aiPilotAirportLocations;
    if (state.aiPilotAirportLocationsPromise) return state.aiPilotAirportLocationsPromise;
    state.aiPilotAirportLocationsPromise = (async () => {
      const failures = [];
      for (const url of AIRPORT_LOCATIONS_URLS) {
        try {
          const response = await fetch(url, {
            method: 'GET', mode: 'cors', credentials: 'omit', cache: 'force-cache',
            headers: { 'Accept': 'text/csv, text/plain, */*' }
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          state.aiPilotAirportLocations = parseAiAirportLocationDatabase(await response.text());
          return state.aiPilotAirportLocations;
        } catch (error) {
          failures.push(`${new URL(url).hostname}: ${clean(error?.message || error)}`);
        }
      }
      throw new Error(`Airport location service unavailable: ${failures.join(' · ')}`);
    })();
    try { return await state.aiPilotAirportLocationsPromise; }
    catch (error) { state.aiPilotAirportLocationsPromise = null; throw error; }
  }

  function findAiPilotAirportForFrequency(frequency, aircraft, frequencyDb, airportLocations, preferredIcao = '') {
    const candidates = [];
    const preferred = String(preferredIcao || '').toUpperCase();
    for (const [icao, channels] of frequencyDb) {
      const channel = (channels || []).find(item => item.frequency === frequency && AI_ATC_SUPPORTED_SERVICES.has(String(item.service || '').toUpperCase()));
      if (!channel) continue;
      const airport = airportLocations.get(icao);
      if (!airport) continue;
      const distanceNm = haversineNm(aircraft.lat, aircraft.lon, airport.lat, airport.lon);
      if (!Number.isFinite(distanceNm)) continue;
      candidates.push({ icao, channel, airport, distanceNm, preferred: icao === preferred });
    }
    candidates.sort((a, b) => {
      if (a.preferred !== b.preferred && Math.min(a.distanceNm, b.distanceNm) <= 25) return a.preferred ? -1 : 1;
      return a.distanceNm - b.distanceNm || a.icao.localeCompare(b.icao);
    });
    return candidates[0] || null;
  }

  async function refreshAiPilotStationContext(force = false, preferredIcaoOverride = '') {
    if (PAGE_MODE !== 'sim') return null;
    const frequency = getNativeCom1Frequency();
    if (!frequency) {
      state.aiPilotAirportContext = null;
      setAiPilotPanelStatus('Tune COM1 to a supported airport ATC frequency.', 'wait');
      refreshAiPilotPanelControls();
      return null;
    }
    const aircraft = getLocalAiAircraftData();
    if (!aircraft) {
      setAiPilotPanelStatus('Waiting for GeoFS aircraft position data…', 'wait');
      return null;
    }
    const cached = state.aiPilotAirportContext;
    if (!force && cached && cached.frequency === frequency && Date.now() - state.aiPilotAirportContextAt < 15000) {
      refreshAiPilotHumanPresence();
      return cached;
    }
    if (state.aiPilotAirportContextPromise) return state.aiPilotAirportContextPromise;
    state.aiPilotAirportContextPromise = (async () => {
      const frequencyDb = await fetchAirportFrequencyDatabase();
      let found = null;
      // Automatic mode chooses the nearest airport matching COM1. Only an
      // explicit ICAO entered in this panel may override geographic matching.
      const preferredIcao = clean(preferredIcaoOverride || state.aiPilotManualIcao || state.aiPilotPreferredStationIcao).toUpperCase();
      if (/^[A-Z0-9]{4}$/.test(preferredIcao)) {
        const channel = (frequencyDb.get(preferredIcao) || []).find(item => item.frequency === frequency && AI_ATC_SUPPORTED_SERVICES.has(String(item.service || '').toUpperCase()));
        if (channel) {
          let airport = null;
          try { airport = (await fetchAiAirportLocationDatabase()).get(preferredIcao) || null; } catch (_) {}
          const distanceNm = airport ? haversineNm(aircraft.lat, aircraft.lon, airport.lat, airport.lon) : Infinity;
          // A manually entered ICAO is an explicit choice. A remembered airport is
          // only a hint; do not let an old airport override a closer matching frequency.
          if (state.aiPilotManualIcao || preferredIcaoOverride || (airport && distanceNm <= 25)) {
            found = { icao: preferredIcao, channel, airport: airport || { icao: preferredIcao, name: preferredIcao, lat: aircraft.lat, lon: aircraft.lon }, distanceNm: Number.isFinite(distanceNm) ? distanceNm : 0 };
          }
        }
      }
      if (!found) {
        const airportLocations = await fetchAiAirportLocationDatabase();
        found = findAiPilotAirportForFrequency(frequency, aircraft, frequencyDb, airportLocations, preferredIcao);
      }
      if (!found) throw new Error(`No nearby airport entry matches COM1 ${frequency} MHz. Enter the airport ICAO above or tune a listed supported ATC frequency.`);
      const service = String(found.channel.service || '').toUpperCase();
      const profile = aiServiceProfile(service);
      if (!profile) throw new Error(`The service ${service} is not supported by this AI build.`);
      const maximumRange = profile.maxRangeNm;
      let chart = null, chartError = '';
      try { chart = await fetchAirportChart(found.icao); }
      catch (error) { chartError = clean(error?.message || error); }
      if (state.metarIcao !== found.icao || !state.metarData) {
        await loadMetar(found.icao, { silent: true });
      }
      const usableChart = chart || {
        airport: { icao: found.icao, name: found.airport?.name || found.icao, lat: found.airport?.lat, lon: found.airport?.lon },
        runways: [], gates: [], taxi_network: { nodes: {}, edges: [] }
      };
      const airport = chart
        ? getAiAirportContext(found.icao, usableChart, frequencyDb.get(found.icao) || [])
        : {
            icao: found.icao, name: clean(found.airport?.name || found.icao).slice(0, 100),
            elevationFt: found.airport?.elevationFt != null && Number.isFinite(Number(found.airport.elevationFt))
              ? Number(found.airport.elevationFt) : null,
            runways: [], taxiways: [], gates: [], holdingPoints: [], frequencies: (frequencyDb.get(found.icao) || []).map(item => ({ service: item.service, frequency: item.frequency, description: item.description || '' })),
            metar: clean(state.metarIcao === found.icao ? state.metarData?.raw || '' : '').slice(0, 120)
          };
      if (!airport) throw new Error(`Airport context for ${found.icao} could not be prepared.`);
      const context = {
        icao: found.icao, service, frequency, channel: found.channel,
        airportLocation: found.airport, distanceNm: found.distanceNm,
        chart, chartError, airport, aircraft, maximumRange,
        loadedAt: Date.now()
      };
      state.aiPilotAirportContext = context;
      state.aiPilotAirportContextAt = Date.now();
      state.aiPilotAirportFrequencyDirectory = {
        icao: found.icao,
        name: airport.name,
        distanceNm: found.distanceNm,
        items: airport.frequencies || [],
        loadedAt: Date.now()
      };
      state.airportFrequencyIcao = found.icao;
      try { localStorage.setItem('gaf20-last-airport-icao', found.icao); } catch (_) {}
      const airportInput = document.getElementById('gaf426-ai-icao');
      if (airportInput && !state.aiPilotManualIcao) airportInput.value = found.icao;
      if (profile.requiresChart && !chart) {
        setAiPilotPanelStatus(`${found.icao} ${service} identified, but its airport chart is unavailable. This service needs the chart before it can provide chart-based information.`, 'error');
      } else {
        setAiPilotPanelStatus(`${found.icao} ${service} identified automatically · ${found.distanceNm.toFixed(1)} NM from airport · Worker AI ready.`, 'ok');
      }
      refreshAiPilotHumanPresence();
      refreshAiPilotPanelControls();
      return context;
    })();
    try { return await state.aiPilotAirportContextPromise; }
    catch (error) {
      state.aiPilotAirportContext = null;
      setAiPilotPanelStatus(clean(error?.message || 'Unable to identify an airport and ATC service.'), 'error');
      refreshAiPilotPanelControls();
      return null;
    } finally { state.aiPilotAirportContextPromise = null; }
  }

  function refreshAiPilotHumanPresence() {
    const context = state.aiPilotAirportContext;
    const frequency = getNativeCom1Frequency();
    if (!context || context.frequency !== frequency) return;
    const station = { icao: context.icao, service: context.service, frequency: context.frequency };
    const owner = getAtcPresenceOwner(station);
    if (owner) {
      const ownerKey = `${owner.controllerId}|${owner.sessionId}`;
      if (state.aiPanelMode !== 'human' || state.aiPanelHumanOwnerKey !== ownerKey) {
        state.aiPanelMode = 'human';
        state.aiPanelHumanOwnerKey = ownerKey;
        setAiPilotPanelStatus(`HUMAN ${context.service} ACTIVE · ${owner.callsign || owner.controllerId}. Use the normal multiplayer chat.`, 'human');
      }
    } else if (state.aiPanelMode === 'human') {
      state.aiPanelMode = 'ai';
      state.aiPanelHumanOwnerKey = '';
      setAiPilotPanelStatus(`Human position released · private AI ${context.service} is available again.`, 'ok');
    }
    refreshAiPilotPanelControls();
  }

  async function loadAiPilotAirportOverride() {
    const input = document.getElementById('gaf426-ai-icao');
    const icao = clean(input?.value || '').toUpperCase();
    if (!/^[A-Z0-9]{4}$/.test(icao)) {
      setAiPilotPanelStatus('Enter a valid 4-character ICAO code.', 'error');
      return;
    }
    state.aiPilotManualIcao = icao;
    state.aiPilotPreferredStationIcao = icao;
    state.aiPilotAirportContext = null;
    state.aiPilotAirportContextAt = 0;
    state.aiPilotAirportFrequencyDirectory = null;
    try { localStorage.setItem('gaf20-last-airport-icao', icao); } catch (_) {}
    setAiPilotPanelStatus(`Loading published frequencies for ${icao}…`, 'wait');
    const directory = await loadAiPilotAirportFrequencyDirectory(icao, true);
    if (!directory || !directory.items.length) {
      setAiPilotPanelStatus(`No supported frequencies are listed for ${icao} in the airport frequency database.`, 'error');
      return;
    }
    const currentFrequency = getNativeCom1Frequency();
    if (currentFrequency && directory.items.some(item => normalizeComFrequency(item.frequency) === currentFrequency)) {
      await refreshAiPilotStationContext(true, icao);
    } else {
      setAiPilotPanelStatus(`${icao} frequencies loaded. Select a service below to tune COM1.`, 'ok');
    }
  }

  async function sendAiAirportCoordinationHeartbeat() {
    if (PAGE_MODE !== 'sim' || state.stopped || state.aiAirportCoordinationInFlight || !state.aiWorkerReady) return;
    const context = state.aiPilotAirportContext;
    const frequency = getNativeCom1Frequency();
    if (!context || !frequency || context.frequency !== frequency) return;
    const recipientId = getLocalAiRecipientIds()[0] || '';
    if (!recipientId) return;
    const aircraft = getLocalAiAircraftData();
    const profile = aiServiceProfile(context.service);
    if (!aircraft || !profile) return;

    let distanceNm = Number(context.distanceNm);
    const airportLocation = context.airportLocation || {};
    if (airportLocation.lat != null && airportLocation.lon != null
        && Number.isFinite(Number(airportLocation.lat)) && Number.isFinite(Number(airportLocation.lon))) {
      distanceNm = haversineNm(aircraft.lat, aircraft.lon, Number(airportLocation.lat), Number(airportLocation.lon));
    }
    if (!Number.isFinite(distanceNm) || distanceNm > profile.maxRangeNm
        || (Number.isFinite(Number(aircraft.altitudeFt)) && aircraft.altitudeFt > profile.maxAltitudeFt)) return;

    const flightPlan = getLocalAiFlightPlanData();
    if (context.service === 'GROUND' && isAiAircraftConfirmedOnAirportGround(aircraft, context)) {
      startAiDepartureSession(context, aircraft, flightPlan);
    }
    const endpoint = getAiApiUrl('/v1/telemetry');
    if (!endpoint) return;
    state.aiAirportCoordinationInFlight = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), AI_AIRPORT_COORDINATION_TIMEOUT_MS);
    try {
      const payload = {
        requestId: 'telemetry-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
        icao: context.icao,
        airportName: context.airport?.name || context.icao,
        service: context.service,
        frequency,
        pilotId: recipientId,
        callsign: aircraft.callsign || 'Aircraft',
        pilotMessage: 'Telemetry heartbeat',
        conversation: [],
        simulationMode: 'GEOFS_ROLEPLAY',
        aircraft: {
          type: aircraft.aircraftType || 'Unknown',
          lat: Number(aircraft.lat),
          lon: Number(aircraft.lon),
          altitudeFt: Number.isFinite(Number(aircraft.altitudeFt)) ? Math.round(aircraft.altitudeFt) : null,
          speedKnots: aircraft.speedKnots == null ? null : Math.round(aircraft.speedKnots),
          heading: aircraft.heading == null ? null : Math.round(aircraft.heading),
          onGround: isAiAircraftConfirmedOnAirportGround(aircraft, context),
        },
        trafficSnapshot: getGeoFsSimulationTrafficSnapshot(aircraft),
        distanceFromAirportNm: Number(distanceNm.toFixed(2)),
        airport: context.airport,
        groundRoute: { routeVerified: false, routeLevel: 'none' },
        flightPlan: flightPlan,
        proactiveIntent: ''
      };
      const response = await fetch(endpoint, {
        method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload), signal: controller.signal
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true || result?.icao !== context.icao
          || result?.workerBuild !== '4.32.0' || result?.coordinationAvailable !== true || result?.throttled) return;

      const now = Date.now();
      const conflicts = (Array.isArray(result.conflicts) ? result.conflicts : [])
        .filter(item => {
          const callsign = clean(item?.callsign || '').toUpperCase();
          return callsign && !['UNKNOWN', 'N/A', 'NA', 'NONE', 'NULL', 'AIRCRAFT'].includes(callsign);
        }).slice(0, 3);
      if (state.aiPanelMode !== 'human') {
        if (context.service === 'APPROACH') {
          if (conflicts.length) {
            if (state.aiApproachTrafficConflict) state.aiApproachTrafficConflict.clearCount = 0;
            const other = clean(conflicts[0].callsign).slice(0, 24);
            const vectorKey = context.icao + ':' + other;
            const lastVectorAt = Number(state.aiTrafficVectorLastIssuedAt.get(vectorKey) || 0);
            if (now - lastVectorAt >= AI_TRAFFIC_VECTOR_COOLDOWN_MS && !state.aiTrafficVectorInFlight) {
              const runway = state.approachVectorSession?.runway
                || deriveFlightPlanDepartureRunway(flightPlan, context.chart, 'DST');
              const vectorResult = await sendProactiveAiPanelRequest(
                'traffic_avoidance',
                'Approach, provide an immediate heading to avoid converging traffic ' + other
                  + '. Preserve my active flight plan and destination.',
                { flightPlan: flightPlan }
              );
              state.aiTrafficVectorLastIssuedAt.set(vectorKey, now);
              if (vectorResult.ok) {
                state.aiApproachTrafficConflict = { active: true, runway: runway, callsign: other, clearCount: 0 };
                if (state.approachVectorSession) stopApproachVectorSession();
              }
            }
          } else if (state.aiApproachTrafficConflict?.active) {
            state.aiApproachTrafficConflict.clearCount = Number(state.aiApproachTrafficConflict.clearCount || 0) + 1;
            const runway = state.aiApproachTrafficConflict.runway
              || deriveFlightPlanDepartureRunway(flightPlan, context.chart, 'DST');
            const lastResumeAttemptAt = Number(state.aiApproachTrafficConflict.resumeAttemptAt || 0);
            if (state.aiApproachTrafficConflict.clearCount >= 2 && runway && !state.aiTrafficVectorInFlight
                && now - lastResumeAttemptAt >= 60000) {
              state.aiApproachTrafficConflict.resumeAttemptAt = now;
              const resumeResult = await sendProactiveAiPanelRequest(
                'approach_resume',
                'Approach, the previous converging-traffic alert is absent in consecutive GeoFS updates. Resume vectors to runway '
                  + runway + ' and rejoin my active flight plan.',
                { flightPlan: flightPlan }
              );
              if (resumeResult.ok) {
                const priorKey = context.icao + ':' + clean(state.aiApproachTrafficConflict.callsign || '');
                state.aiTrafficVectorLastIssuedAt.delete(priorKey);
                state.aiApproachTrafficConflict = null;
              }
            } else if (state.aiApproachTrafficConflict.clearCount >= 2 && !runway) {
              state.aiApproachTrafficConflict = null;
            }
          }
        } else {
          for (const conflict of conflicts) {
            const other = clean(conflict.callsign || 'nearby traffic').slice(0, 24);
            const key = context.icao + ':' + context.service + ':' + other;
            const previousAlertAt = Number(state.aiAirportCoordinationLastAlert.get(key) || 0);
            if (now - previousAlertAt < AI_AIRPORT_COORDINATION_ALERT_COOLDOWN_MS) continue;
            state.aiAirportCoordinationLastAlert.set(key, now);
            const convergence = Number.isFinite(Number(conflict.seconds)) && Number(conflict.seconds) > 0
              ? ' within about ' + Math.round(conflict.seconds) + ' seconds' : '';
            const controlPosition = ['TOWER', 'GROUND'].includes(context.service) ? 'Tower' : 'Approach';
            const message = ('Traffic conflict with ' + other + convergence
              + '. Coordinate with ' + controlPosition + ' and avoid conflicting game routes.').slice(0, 210);
            appendAiPilotPanelMessage('AI TRAFFIC', message, frequency, 'assistant');
            if (state.virtualComReceiveEnabled && getNativeCom1Frequency() === frequency) {
              enqueueVirtualComSpeech(message, frequency, 'AI TRAFFIC', false, true);
            }
          }
        }
      }

      const ownQueues = Array.isArray(result.ownQueues) ? result.ownQueues : [];
      const signature = ownQueues.map(item =>
        [item.runway, item.kind, item.position, item.total].join(':')).sort().join('|');
      const previousSignature = state.aiAirportCoordinationLastQueues.get(context.icao);
      if (state.aiPanelMode !== 'human' && previousSignature != null && previousSignature !== signature) {
        const message = ownQueues.length
          ? 'Sequence update: ' + ownQueues.map(item =>
              'runway ' + item.runway + ', number ' + item.position + ' of ' + item.total + ' in the ' + item.kind + ' queue').join('; ') + '.'
          : 'You are no longer listed in an active runway sequence.';
        appendAiPilotPanelMessage('AI SEQUENCING', message, frequency, 'assistant');
        if (state.virtualComReceiveEnabled && getNativeCom1Frequency() === frequency) {
          enqueueVirtualComSpeech(message, frequency, 'AI SEQUENCING', false, true);
        }
      }
      state.aiAirportCoordinationLastQueues.set(context.icao, signature);
      if (state.aiAirportCoordinationLastAlert.size > 200) {
        for (const [key, at] of state.aiAirportCoordinationLastAlert) {
          if (now - Number(at) > AI_AIRPORT_COORDINATION_ALERT_COOLDOWN_MS * 3) {
            state.aiAirportCoordinationLastAlert.delete(key);
          }
        }
      }
    } catch (error) {
      // Heartbeats are auxiliary: do not disturb the pilot panel or simulator if unavailable.
      if (error?.name !== 'AbortError') console.warn('[GeoFS ATC Desk ' + VERSION + '] Airport coordination heartbeat failed:', clean(error?.message || error));
    } finally {
      window.clearTimeout(timeout);
      state.aiAirportCoordinationInFlight = false;
    }
  }

  function deriveMetarDepartureRunway(chart, metar, aircraft) {
    const wind = clean(metar || '').match(/\b(\d{3}|VRB)(\d{2,3})(?:G\d{2,3})?KT\b/i);
    if (!wind || wind[1].toUpperCase() === 'VRB' || Number(wind[2]) < 3) return '';
    const windDirection = Number(wind[1]);
    let best = null;
    for (const runway of chart?.runways || []) {
      const ends = Array.isArray(runway?.ends) ? runway.ends.slice(0, 2) : [];
      if (ends.length !== 2) continue;
      for (let i = 0; i < 2; i++) {
        const end = ends[i], opposite = ends[1 - i];
        const ident = clean(end?.id || '').toUpperCase();
        const heading = initialBearingDegrees(Number(end.lat), Number(end.lon), Number(opposite.lat), Number(opposite.lon));
        if (!ident || heading == null) continue;
        const delta = Math.abs(((windDirection - heading + 540) % 360) - 180);
        const positionDistance = validAirportPoint(aircraft) && validAirportPoint(end)
          ? haversineNm(aircraft.lat, aircraft.lon, Number(end.lat), Number(end.lon)) : 5;
        const score = delta + Math.min(positionDistance, 5) * 0.1;
        if (!best || score < best.score) best = { ident, delta, score };
      }
    }
    return best && best.delta <= 30 ? best.ident : '';
  }

  function sendAiDepartureSetupPrompt(stationContext, aircraft, messageKey, text) {
    const recipientId = getLocalAiRecipientIds()[0] || '';
    if (!recipientId) return;
    const key = stationContext.icao + ':' + recipientId + ':' + messageKey;
    if (state.aiDepartureSetupPrompted.has(key)) return;
    state.aiDepartureSetupPrompted.add(key);
    const message = aircraft.callsign + ', ' + text;
    void deliverAiPanelMessage(
      recipientId, stationContext.frequency, message,
      'departure-setup-' + key + '-' + Date.now().toString(36),
      stationContext.icao, 'GROUND', 'AI', true
    ).then(result => {
      if (!result?.ok) state.aiDepartureSetupPrompted.delete(key);
    });
  }

  function findAiServiceFrequency(airport, service) {
    const target = String(service || '').toUpperCase();
    const item = (airport?.frequencies || []).find(entry =>
      String(entry?.service || '').toUpperCase() === target && normalizeComFrequency(entry?.frequency));
    return item ? normalizeComFrequency(item.frequency) : '';
  }

  function nextFlightPlanWaypointIndex(plan, afterIndex = -1) {
    const waypoints = Array.isArray(plan?.waypoints) ? plan.waypoints : [];
    for (let i = Math.max(0, Number(afterIndex) + 1); i < waypoints.length; i++) {
      if (waypoints[i]?.type !== 'DPT') return i;
    }
    return -1;
  }

  async function sendProactiveAiPanelRequest(proactiveIntent, pilotMessage, options = {}) {
    const isTraffic = proactiveIntent === 'traffic_avoidance';
    const isApproachResume = proactiveIntent === 'approach_resume';
    if (isTraffic ? state.aiTrafficVectorInFlight : state.aiDepartureProactiveInFlight) return { ok: false, reason: 'busy' };
    if (isTraffic) state.aiTrafficVectorInFlight = true;
    else state.aiDepartureProactiveInFlight = true;

    try {
      let stationContext = state.aiPilotAirportContext;
      const frequency = getNativeCom1Frequency();
      if (!stationContext || stationContext.frequency !== frequency) {
        stationContext = await refreshAiPilotStationContext(false);
      }
      if (!stationContext || stationContext.frequency !== frequency || PAGE_MODE !== 'sim') return { ok: false, reason: 'station_unavailable' };
      const service = stationContext.service;
      if (((isTraffic || isApproachResume) && service !== 'APPROACH')
          || (proactiveIntent === 'departure_tower' && service !== 'TOWER')
          || (proactiveIntent === 'departure_initial' && service !== 'DEPARTURE')
          || (proactiveIntent === 'departure_waypoint' && !['DEPARTURE', 'CONTROL'].includes(service))
          || (proactiveIntent === 'departure_control' && service !== 'CONTROL')) {
        return { ok: false, reason: 'wrong_service' };
      }
      const owner = getAtcPresenceOwner({
        icao: stationContext.icao, service: aiPresenceService(service), frequency: frequency
      });
      if (owner) {
        state.aiPanelMode = 'human';
        setAiPilotPanelStatus('HUMAN ' + service + ' ACTIVE · ' + (owner.callsign || owner.controllerId) + '.', 'human');
        return { ok: false, reason: 'human_controller' };
      }

      const recipientId = getLocalAiRecipientIds()[0] || '';
      if (!recipientId) return { ok: false, reason: 'multiplayer_identity_unavailable' };
      const aircraft = getLocalAiAircraftData();
      if (!aircraft || !Number.isFinite(aircraft.altitudeFt)) return { ok: false, reason: 'aircraft_state_unavailable' };
      const airportLocation = stationContext.airportLocation || {};
      const distanceNm = validAirportPoint(airportLocation)
        ? haversineNm(aircraft.lat, aircraft.lon, Number(airportLocation.lat), Number(airportLocation.lon))
        : Number(stationContext.distanceNm);
      if (!Number.isFinite(distanceNm)) return { ok: false, reason: 'airport_distance_unavailable' };

      const flightPlan = options.flightPlan || getLocalAiFlightPlanData();
      const groundRoute = options.groundRoute || { routeVerified: false, routeLevel: 'none' };
      const conversation = state.aiPanelMessages
        .filter(entry => entry.frequency === frequency && ['pilot', 'assistant'].includes(entry.kind))
        .slice(-8)
        .map(entry => ({ role: entry.kind === 'pilot' ? 'user' : 'model', text: entry.text }));
      const requestId = 'proactive-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      const payload = {
        requestId: requestId,
        icao: stationContext.icao,
        airportName: stationContext.airport?.name || stationContext.icao,
        service: service,
        frequency: frequency,
        pilotId: recipientId,
        callsign: aircraft.callsign || 'Aircraft',
        pilotMessage: clean(pilotMessage).slice(0, 220),
        conversation: conversation,
        simulationMode: 'GEOFS_ROLEPLAY',
        proactiveIntent: proactiveIntent,
        aircraft: {
          type: aircraft.aircraftType || 'Unknown',
          lat: Number(aircraft.lat),
          lon: Number(aircraft.lon),
          altitudeFt: Math.round(aircraft.altitudeFt),
          speedKnots: aircraft.speedKnots == null ? null : Math.round(aircraft.speedKnots),
          heading: aircraft.heading == null ? null : Math.round(aircraft.heading),
          onGround: isAiAircraftConfirmedOnAirportGround(aircraft, stationContext)
        },
        trafficSnapshot: getGeoFsSimulationTrafficSnapshot(aircraft),
        distanceFromAirportNm: Number(distanceNm.toFixed(2)),
        airport: stationContext.airport,
        groundRoute: groundRoute,
        flightPlan: flightPlan
      };

      const endpoint = getAiApiUrl('/v1/request');
      if (!endpoint || !state.aiWorkerReady) return { ok: false, reason: 'worker_unavailable' };
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), AI_ATC_REQUEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(endpoint, {
          method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(payload), signal: controller.signal
        });
      } finally { window.clearTimeout(timeout); }
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok !== true || result?.requestId !== requestId
          || result?.icao !== stationContext.icao || result?.service !== service
          || result?.frequency !== frequency || result?.workerBuild !== '4.32.0'
          || !['respond', 'ignore', 'human_required'].includes(result?.decision)) {
        const reason = clean(result?.error || 'worker_response_invalid');
        const diagnostic = clean(result?.diagnostic || '');
        return { ok: false, reason: diagnostic ? reason + ' · ' + diagnostic : reason };
      }

      const newOwner = getAtcPresenceOwner({
        icao: stationContext.icao, service: aiPresenceService(service), frequency: frequency
      });
      if (newOwner) {
        state.aiPanelMode = 'human';
        setAiPilotPanelStatus('HUMAN ' + service + ' ACTIVE · ' + (newOwner.callsign || newOwner.controllerId) + '.', 'human');
        return { ok: false, reason: 'human_controller' };
      }
      if (result.decision !== 'respond') return { ok: false, reason: 'no_response' };

      if (isTraffic && !/\b(?:heading|vector)\s*(?:to\s*)?\d{1,3}\b/i.test(clean(result.reply || ''))) {
        return { ok: false, reason: 'no_valid_avoidance_heading' };
      }
      const message = aiPilotReplyText(service, aircraft.callsign, result, groundRoute, pilotMessage);
      if (!message || message.length > 220) return { ok: false, reason: 'message_invalid' };
      const delivery = await deliverAiPanelMessage(
        recipientId, frequency, message, requestId + '|delivery',
        stationContext.icao, service, 'AI', true
      );
      if (!delivery.ok) return { ok: false, reason: delivery.error || 'private_delivery_failed' };
      if (isApproachResume) {
        const distanceNm = validAirportPoint(stationContext.airportLocation)
          ? haversineNm(aircraft.lat, aircraft.lon, Number(stationContext.airportLocation.lat), Number(stationContext.airportLocation.lon))
          : Number(stationContext.distanceNm);
        if (!startApproachVectorSession(result.approachPlan, stationContext, aircraft, recipientId, distanceNm, result.reply)) {
          return { ok: false, reason: 'approach_resume_plan_invalid' };
        }
      }
      state.aiPanelMode = 'ai';
      setAiPilotPanelStatus(
        isTraffic ? 'Approach issued a proactive traffic-avoidance vector.'
          : 'AI ' + service + ' issued the next proactive departure instruction.',
        'ok'
      );

      const handoffTarget = getValidatedAiHandoff(result.handoff, stationContext.airport, service);
      if (handoffTarget && getNativeCom1Frequency() === frequency
          && await tuneNativeCom1Frequency(handoffTarget.frequency)) {
        updateAiPilotPanelFrequency(handoffTarget.frequency, stationContext.icao);
      }
      return { ok: true, message: message, result: result };
    } catch (error) {
      const reason = clean(error?.name === 'AbortError' ? 'Proactive ATC request timed out.' : error?.message || error);
      if (reason) console.warn('[GeoFS ATC Desk ' + VERSION + '] Proactive ATC request failed:', reason);
      return { ok: false, reason: reason };
    } finally {
      if (isTraffic) state.aiTrafficVectorInFlight = false;
      else state.aiDepartureProactiveInFlight = false;
    }
  }

  async function sendDepartureGroundInstruction(session) {
    if (!session) return false;
    const context = state.aiPilotAirportContext;
    const recipientId = getLocalAiRecipientIds()[0] || '';
    const aircraft = getLocalAiAircraftData();
    if (!context || context.service !== 'GROUND' || !recipientId || !aircraft) return false;
    const pilotMessage = 'Taxi to runway ' + session.runway + ' using the loaded airport chart.';
    const message = aiPilotReplyText(
      'GROUND', aircraft.callsign,
      { decision: 'respond', reply: 'Chart-based taxi route prepared.' },
      session.groundRoute, pilotMessage
    );
    const delivery = await deliverAiPanelMessage(
      recipientId, session.frequency, message,
      session.sessionId + '|ground-taxi',
      session.icao, 'GROUND', 'AI', true
    );
    if (!delivery.ok) {
      setAiPilotPanelStatus('Ground taxi instruction could not be delivered. Remain at the current position.', 'warn');
      return false;
    }
    setAiPilotPanelStatus(
      session.groundRoute.routeLevel === 'complete'
        ? 'Ground departure guidance active · charted holding point ' + session.groundRoute.destinationLabel + '.'
        : 'Ground route is partial · stop at ' + session.groundRoute.destinationLabel + '; no runway entry is implied.',
      session.groundRoute.routeLevel === 'complete' ? 'ok' : 'warn'
    );
    return true;
  }

  function startAiDepartureSession(stationContext, aircraft, flightPlan) {
    if (state.aiDepartureSession || PAGE_MODE !== 'sim'
        || stationContext?.service !== 'GROUND'
        || !isAiAircraftConfirmedOnAirportGround(aircraft, stationContext)
        || !stationContext.chart) return false;
    const humanOwner = getAtcPresenceOwner({
      icao: stationContext.icao, service: aiPresenceService('GROUND'), frequency: stationContext.frequency
    });
    if (humanOwner) return false;
    const runway = deriveFlightPlanDepartureRunway(flightPlan, stationContext.chart)
      || deriveMetarDepartureRunway(stationContext.chart, stationContext.airport?.metar, aircraft);
    if (!runway) {
      sendAiDepartureSetupPrompt(
        stationContext, aircraft, 'runway',
        'I can start your departure sequence. Please confirm the intended runway or load a GeoFS flight plan so I can identify the departure runway from the chart.'
      );
      return false;
    }
    const groundRoute = findAirportGroundRoute(
      stationContext.chart, aircraft, 'taxi to runway ' + runway
    );
    if (!groundRoute?.routeVerified || !validAirportPoint(groundRoute.destinationPoint)) {
      const message = aiPilotReplyText(
        'GROUND', aircraft.callsign,
        { decision: 'respond', reply: 'A chart-verified taxi route is not available.' },
        groundRoute, 'taxi to runway ' + runway
      );
      sendAiDepartureSetupPrompt(stationContext, aircraft, 'route-' + runway, message.replace(/^.*?,\s*/, ''));
      return false;
    }

    const towerFrequency = findAiServiceFrequency(stationContext.airport, 'TOWER');
    if (!towerFrequency) {
      sendAiDepartureSetupPrompt(
        stationContext, aircraft, 'tower-frequency',
        'The runway and taxi route are available, but this airport frequency directory has no Tower entry. Automatic departure handoff cannot start; check the airport frequency list or use a published human-controlled Tower frequency.'
      );
      return false;
    }
    const departureFrequency = findAiServiceFrequency(stationContext.airport, 'DEPARTURE');
    const controlFrequency = findAiServiceFrequency(stationContext.airport, 'CONTROL');
    const dptIndex = (flightPlan?.waypoints || []).findIndex(wp => wp.type === 'DPT');
    const firstWaypointIndex = flightPlan?.available
      ? nextFlightPlanWaypointIndex(flightPlan, Math.max(dptIndex, Number(flightPlan.activeIndex || 0) - 1))
      : -1;
    const sessionId = 'departure-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const session = {
      sessionId: sessionId,
      icao: stationContext.icao,
      pilotId: getLocalAiRecipientIds()[0] || '',
      frequency: normalizeComFrequency(stationContext.frequency),
      service: 'GROUND',
      phase: 'taxi',
      runway: runway,
      groundRoute: groundRoute,
      destinationPoint: groundRoute.destinationPoint,
      towerFrequency: towerFrequency,
      departureFrequency: departureFrequency,
      controlFrequency: controlFrequency,
      nextWaypointIndex: firstWaypointIndex,
      planSignature: flightPlan?.available ? flightPlanSignature(flightPlan) : '',
      startedAt: Date.now(),
      expiresAt: Date.now() + 45 * 60 * 1000,
      transitioning: false
    };
    state.aiDepartureSession = session;
    stopApproachVectorSession();
    void sendDepartureGroundInstruction(session);
    return true;
  }

  async function switchAiDepartureService(session, service, proactiveIntent, pilotMessage) {
    if (!session || state.aiDepartureProactiveInFlight || session.transitioning) return false;
    const currentContext = state.aiPilotAirportContext;
    if (!currentContext || currentContext.icao !== session.icao) return false;
    const frequency = findAiServiceFrequency(currentContext.airport, service);
    if (!frequency) {
      setAiPilotPanelStatus(service + ' is not listed at this airport; departure guidance remains on ' + session.service + '.', 'warn');
      return false;
    }
    session.transitioning = true;
    const previousFrequency = session.frequency;
    const previousService = session.service;
    const previousPhase = session.phase;
    session.service = service;
    session.frequency = frequency;
    try {
      if (getNativeCom1Frequency() !== frequency && !await tuneNativeCom1Frequency(frequency)) {
        session.frequency = previousFrequency;
        session.service = previousService;
        session.phase = previousPhase;
        setAiPilotPanelStatus('GeoFS did not confirm the automatic COM1 handoff to ' + service + '.', 'warn');
        return false;
      }
      updateAiPilotPanelFrequency(frequency, session.icao);
      const nextContext = await refreshAiPilotStationContext(true, session.icao);
      if (!nextContext || nextContext.service !== service || nextContext.frequency !== frequency) return false;
      const owner = getAtcPresenceOwner({
        icao: session.icao, service: aiPresenceService(service), frequency: frequency
      });
      if (owner) {
        state.aiPanelMode = 'human';
        setAiPilotPanelStatus('Human ' + service + ' controller active · ' + (owner.callsign || owner.controllerId) + '.', 'human');
        state.aiDepartureSession = null;
        return true;
      }

      if (service === 'TOWER') session.phase = 'tower';
      else if (service === 'DEPARTURE') session.phase = 'departure';
      else if (service === 'CONTROL') session.phase = 'control';

      const flightPlan = getLocalAiFlightPlanData(
        service === 'DEPARTURE' || service === 'CONTROL' ? session.nextWaypointIndex : null
      );
      const result = await sendProactiveAiPanelRequest(proactiveIntent, pilotMessage, { flightPlan: flightPlan });
      if (!result.ok) {
        setAiPilotPanelStatus('Automatic ' + service + ' handoff completed, but the next instruction was not delivered. ' + result.reason, 'warn');
      }
      if (service === 'CONTROL') {
        stopAiDepartureSession('Departure phase complete · flight plan handed over to Control.');
      }
      return result.ok;
    } finally {
      session.transitioning = false;
    }
  }

  function stopAiDepartureSession(reason = '') {
    state.aiDepartureSession = null;
    if (reason && PAGE_MODE === 'sim') setAiPilotPanelStatus(reason, 'ok');
  }

  async function advanceAiDepartureSession() {
    const session = state.aiDepartureSession;
    if (!session || session.transitioning || state.aiDepartureProactiveInFlight || PAGE_MODE !== 'sim') return;
    if (Date.now() >= session.expiresAt) {
      stopAiDepartureSession('Automatic departure assistance session expired.');
      return;
    }
    const context = state.aiPilotAirportContext;
    if (!context || context.icao !== session.icao) return;
    const frequency = getNativeCom1Frequency();
    if (!frequency || context.frequency !== frequency) return;
    if (frequency !== session.frequency) {
      const matched = (context.airport?.frequencies || []).find(item => normalizeComFrequency(item.frequency) === frequency);
      const matchedService = String(matched?.service || '').toUpperCase();
      if (session.phase === 'taxi' && session.groundRoute.routeLevel === 'complete' && matchedService === 'TOWER') {
        session.service = 'TOWER';
        session.frequency = frequency;
        session.phase = 'tower';
        await sendProactiveAiPanelRequest('departure_tower', 'Tower, request departure sequence runway ' + session.runway + '.');
      } else if (session.phase === 'tower' && matchedService === 'DEPARTURE') {
        session.service = 'DEPARTURE';
        session.frequency = frequency;
        session.phase = 'departure';
        await sendProactiveAiPanelRequest(
          'departure_initial',
          flightPlan.available
            ? 'Departure, provide the initial vector and altitude target toward the next waypoint in my active GeoFS flight plan.'
            : 'Departure, provide an initial simulated vector after runway ' + session.runway + '. No active flight plan is loaded; ask one concise question if you need my destination or route.',
          { flightPlan: getLocalAiFlightPlanData(session.nextWaypointIndex) }
        );
      } else {
        stopAiDepartureSession();
        return;
      }
    }

    const owner = getAtcPresenceOwner({
      icao: session.icao, service: aiPresenceService(context.service), frequency: frequency
    });
    if (owner) {
      stopAiDepartureSession('Human ' + context.service + ' controller has taken over the departure.');
      return;
    }

    const aircraft = getLocalAiAircraftData();
    if (!aircraft || !Number.isFinite(aircraft.altitudeFt)) return;
    const flightPlan = getLocalAiFlightPlanData();
    const signature = flightPlanSignature(flightPlan);
    if (flightPlan.available && !session.planSignature) {
      if (session.phase === 'taxi' || session.phase === 'partial-stop') {
        stopAiDepartureSession('A flight plan became available during Ground taxi. Request a fresh chart-verified route before continuing.');
        return;
      }
      session.planSignature = signature;
      const dptIndex = flightPlan.waypoints.findIndex(wp => wp.type === 'DPT');
      session.nextWaypointIndex = nextFlightPlanWaypointIndex(
        flightPlan, Math.max(dptIndex, Number(flightPlan.activeIndex || 0) - 1)
      );
    } else if (flightPlan.available && session.planSignature && signature !== session.planSignature) {
      if (session.phase === 'taxi' || session.phase === 'partial-stop') {
        stopAiDepartureSession('Flight plan changed during Ground taxi. Request a fresh charted route.');
        return;
      }
      session.planSignature = signature;
      session.nextWaypointIndex = nextFlightPlanWaypointIndex(flightPlan, Math.max(
        flightPlan.waypoints.findIndex(wp => wp.type === 'DPT'), Number(flightPlan.activeIndex || 0) - 1
      ));
    }

    const elevationRaw = context.airport?.elevationFt ?? context.airportLocation?.elevationFt ?? 0;
    const elevation = Number(elevationRaw);
    const heightAboveAirport = Number(aircraft.altitudeFt) - (Number.isFinite(elevation) ? elevation : 0);
    const onGround = isAiAircraftConfirmedOnAirportGround(aircraft, context);
    const distanceFromAirport = validAirportPoint(context.airportLocation)
      ? haversineNm(aircraft.lat, aircraft.lon, Number(context.airportLocation.lat), Number(context.airportLocation.lon))
      : Number(context.distanceNm);

    if (session.phase === 'taxi') {
      if (!onGround && heightAboveAirport > 80 && Number(aircraft.speedKnots || 0) > 35) {
        const firstService = session.departureFrequency ? 'DEPARTURE' : (session.controlFrequency ? 'CONTROL' : '');
        if (!firstService) {
          stopAiDepartureSession('Takeoff detected · no Departure or Control frequency is listed at this airport.');
          return;
        }
        const intent = firstService === 'DEPARTURE' ? 'departure_initial' : 'departure_control';
        const text = flightPlan.available
          ? (firstService === 'DEPARTURE'
            ? 'Departure, provide the initial vector and altitude target toward the next waypoint in my active GeoFS flight plan.'
            : 'Control, continue the active GeoFS flight plan with the next useful route-following vector.')
          : 'Departure, provide an initial simulated vector after runway ' + session.runway + '. No active flight plan is loaded; ask one concise question if you need my destination or route.';
        await switchAiDepartureService(session, firstService, intent, text);
        return;
      }
      if (validAirportPoint(session.destinationPoint)
          && haversineNm(aircraft.lat, aircraft.lon, session.destinationPoint.lat, session.destinationPoint.lon) <= 0.12) {
        if (session.groundRoute.routeLevel !== 'complete') {
          session.phase = 'partial-stop';
          setAiPilotPanelStatus('Partial taxi route endpoint reached · remain there; no charted holding point is available.', 'warn');
          return;
        }
        await switchAiDepartureService(
          session, 'TOWER', 'departure_tower',
          'Tower, request departure sequence runway ' + session.runway + '.'
        );
      }
      return;
    }

    if (session.phase === 'partial-stop') {
      if (!onGround) {
        stopAiDepartureSession('Aircraft left the partial Ground route. Automatic departure guidance stopped.');
      }
      return;
    }

    if (session.phase === 'tower') {
      if (!onGround && heightAboveAirport > 80 && Number(aircraft.speedKnots || 0) > 35) {
        const targetService = session.departureFrequency ? 'DEPARTURE' : (session.controlFrequency ? 'CONTROL' : '');
        if (!targetService) {
          stopAiDepartureSession('Takeoff detected · no Departure or Control frequency is listed at this airport.');
          return;
        }
        const intent = targetService === 'DEPARTURE' ? 'departure_initial' : 'departure_control';
        const text = flightPlan.available
          ? (targetService === 'DEPARTURE'
            ? 'Departure, provide the initial vector and altitude target toward the next waypoint in my active GeoFS flight plan.'
            : 'Control, continue the active GeoFS flight plan with the next useful route-following vector.')
          : 'Departure, provide an initial simulated vector after runway ' + session.runway + '. No active flight plan is loaded; ask one concise question if you need my destination or route.';
        await switchAiDepartureService(session, targetService, intent, text);
      }
      return;
    }

    if (session.phase === 'departure') {
      if ((Number.isFinite(distanceFromAirport) && distanceFromAirport >= 20 && heightAboveAirport >= 3000)
          || heightAboveAirport >= 10000) {
        if (session.controlFrequency) {
          await switchAiDepartureService(
            session, 'CONTROL', 'departure_control',
            'Control, departure phase complete. Continue my active GeoFS flight plan from the next waypoint.'
          );
        } else {
          stopAiDepartureSession('Departure phase complete · no Control frequency is listed; remain with Departure.');
        }
        return;
      }
      const target = flightPlan.waypoints?.[session.nextWaypointIndex];
      if (target && validAirportPoint(target)
          && haversineNm(aircraft.lat, aircraft.lon, target.lat, target.lon) <= 1.5) {
        const nextIndex = nextFlightPlanWaypointIndex(flightPlan, session.nextWaypointIndex);
        if (nextIndex >= 0) {
          const reachedWaypoint = target;
          session.nextWaypointIndex = nextIndex;
          await sendProactiveAiPanelRequest(
            'departure_waypoint',
            'Departure, I am reaching waypoint ' + (reachedWaypoint.ident || reachedWaypoint.type || 'the next waypoint')
              + '. Give the next heading and altitude/speed target along my active GeoFS flight plan.',
            { flightPlan: getLocalAiFlightPlanData(nextIndex) }
          );
        } else {
          session.nextWaypointIndex = -1;
        }
      }
    }
  }

  function startAiPilotContextMonitor() {
    if (PAGE_MODE !== 'sim') return;
    state.aiPilotManualIcao = '';
    void checkAiWorkerHealth();
    if (state.aiWorkerHealthTimer) window.clearInterval(state.aiWorkerHealthTimer);
    state.aiWorkerHealthTimer = window.setInterval(() => {
      if (!state.stopped && Date.now() - state.aiWorkerLastCheckAt > 45000) void checkAiWorkerHealth();
    }, 10000);
    if (state.aiAirportCoordinationTimer) window.clearInterval(state.aiAirportCoordinationTimer);
    state.aiAirportCoordinationTimer = window.setInterval(() => {
      void sendAiAirportCoordinationHeartbeat();
    }, AI_AIRPORT_COORDINATION_HEARTBEAT_MS);
    if (state.aiPilotAirportContextTimer) window.clearInterval(state.aiPilotAirportContextTimer);
    state.aiPilotAirportContextTimer = window.setInterval(() => {
      if (state.stopped) return;
      const frequency = getNativeCom1Frequency();
      if (frequency !== state.aiPanelLastFrequency) updateAiPilotPanelFrequency(frequency);
      if (!state.aiPilotAirportContext || state.aiPilotAirportContext.frequency !== frequency
        || Date.now() - state.aiPilotAirportContextAt > 20000) {
        if (frequency && !state.aiPilotAirportContextPromise) void refreshAiPilotStationContext(false);
      } else refreshAiPilotHumanPresence();
      if (state.aiDepartureSession) void advanceAiDepartureSession();
    }, 1200);
  }

  async function sendAiPilotPanelRequest() {
    const input = document.getElementById('gaf426-ai-input');
    const text = clean(input?.value || '').slice(0, 220);
    const frequency = getNativeCom1Frequency();
    const recipientId = getLocalAiRecipientIds()[0] || '';
    const pilotId = recipientId;
    const aircraft = getLocalAiAircraftData();
    if (!text || text.length < 3) { setAiPilotPanelStatus('Enter a request of at least 3 characters.', 'error'); return; }
    if (!frequency) { setAiPilotPanelStatus('Tune COM1 to a valid airport frequency first.', 'error'); return; }
    if (!recipientId || !pilotId) { setAiPilotPanelStatus('GeoFS multiplayer identity is not ready. Check that you are signed in.', 'error'); return; }
    if (!aircraft) { setAiPilotPanelStatus('GeoFS aircraft position is not available yet. Wait for the simulator to finish loading.', 'error'); return; }
    if (!state.aiWorkerReady) { setAiPilotPanelStatus('AI Worker is not ready yet. Check the private service connection.', 'error'); return; }
    if (state.aiPanelPending) return;

    state.aiPanelPending = true;
    const requestId = `panel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    state.aiPanelActiveRequestId = requestId;
    if (input) input.value = '';
    appendAiPilotPanelMessage(aircraft.callsign, text, frequency, 'pilot');
    setAiPilotPanelStatus('Identifying airport, service and human-controller presence…', 'wait');
    refreshAiPilotPanelControls();

    try {
      const stationContext = await refreshAiPilotStationContext(false);
      if (!stationContext) return;
      const { icao, service, channel, chart, airport } = stationContext;
      if (stationContext.frequency !== frequency) throw new Error('COM1 changed during airport identification. Retry the request.');
      const liveAircraft = getLocalAiAircraftData() || aircraft;
      if (!Number.isFinite(liveAircraft.altitudeFt)) {
        const message = 'Waiting for a valid aircraft altitude. Please retry in a moment.';
        appendAiPilotPanelMessage('AI ATC', message, frequency, 'assistant');
        setAiPilotPanelStatus(message, 'wait');
        return;
      }
      const distanceNm = haversineNm(liveAircraft.lat, liveAircraft.lon,
        Number(stationContext.airportLocation?.lat), Number(stationContext.airportLocation?.lon));

      const humanOwner = getAtcPresenceOwner({ icao, service: aiPresenceService(service), frequency });
      if (humanOwner) {
        state.aiPanelMode = 'human';
        const message = `HUMAN ${service} ACTIVE · ${humanOwner.callsign || humanOwner.controllerId}. Continue through the normal multiplayer chat.`;
        appendAiPilotPanelMessage('HUMAN ATC', message, frequency, 'human');
        setAiPilotPanelStatus(message, 'human');
        return;
      }

      const cooldownKey = `${icao}|${frequency}|${pilotId}`;
      const lastAiResponseAt = state.aiPilotLastResponseAt.get(cooldownKey) || 0;
      const cooldownRemaining = AI_ATC_PILOT_COOLDOWN_MS - (Date.now() - lastAiResponseAt);
      if (cooldownRemaining > 0) {
        const message = `Please wait ${Math.ceil(cooldownRemaining / 1000)} seconds before sending another AI request on this position.`;
        appendAiPilotPanelMessage('AI ATC', message, frequency, 'assistant');
        setAiPilotPanelStatus(message, 'wait');
        return;
      }

      const taxiOrPushbackRequest = /\b(?:taxi|taxiway|push\s?back|startup|start[- ]?up)\b/i.test(text);
      const parkingRequest = /\b(?:parking|stand|gate)\b/i.test(text);
      const redirectService = (taxiOrPushbackRequest && service !== 'GROUND')
        ? 'GROUND'
        : (parkingRequest && !['GROUND', 'RAMP'].includes(service) ? 'RAMP' : '');
      if (redirectService) {
        const target = (await fetchAirportFrequencyDatabase()).get(icao)?.find(item => item.service === redirectService);
        if (!target) {
          const message = `${redirectService} is not listed for ${icao}. You can still ask ${service} for information, but this request needs the appropriate airport service.`;
          appendAiPilotPanelMessage(`AI ${service}`, message, frequency, 'assistant');
          setAiPilotPanelStatus(message, 'wait');
          return;
        }
        const targetOwner = getAtcPresenceOwner({ icao, service: aiPresenceService(redirectService), frequency: target.frequency });
        const handoffTarget = getValidatedAiHandoff({ service: redirectService, frequency: target.frequency }, airport, service);
        const message = targetOwner
          ? `HUMAN ${redirectService} ACTIVE · ${targetOwner.callsign || targetOwner.controllerId}.`
          : `This request belongs to ${redirectService}.`;
        appendAiPilotPanelMessage(targetOwner ? `HUMAN ${redirectService}` : `AI ${service}`, message, frequency, targetOwner ? 'human' : 'assistant');
        if (handoffTarget && getNativeCom1Frequency() === frequency
          && await tuneNativeCom1Frequency(handoffTarget.frequency)) {
          updateAiPilotPanelFrequency(handoffTarget.frequency, icao);
          setAiPilotPanelStatus(targetOwner
            ? `COM1 switched to ${redirectService} ${target.frequency} MHz · human controller active. Use GeoFS multiplayer chat.`
            : `COM1 switched automatically to ${redirectService} ${target.frequency} MHz. Continue in the AI panel.`,
            targetOwner ? 'human' : 'ok');
        } else {
          const fallback = targetOwner
            ? `HUMAN ${redirectService} is active. Tune COM1 to ${target.frequency} MHz and use GeoFS multiplayer chat.`
            : `Switch COM1 to ${target.frequency} MHz for ${redirectService}, then continue in the AI panel.`;
          setAiPilotPanelStatus(fallback, targetOwner ? 'human' : 'warn');
        }
        state.aiPanelMode = targetOwner ? 'human' : 'ai';
        return;
      }

      const profile = aiServiceProfile(service);
      if (!profile) throw new Error(`Unsupported AI service: ${service}.`);
      if (distanceNm > profile.maxRangeNm || liveAircraft.altitudeFt > profile.maxAltitudeFt) {
        const message = `${service} AI is outside the service area for ${icao} (software limit ${profile.maxRangeNm} NM / ${profile.maxAltitudeFt.toLocaleString()} ft). Check airport selection and aircraft position.`;
        appendAiPilotPanelMessage(`AI ${service}`, message, frequency, 'assistant');
        setAiPilotPanelStatus(message, 'error');
        return;
      }
      if (profile.requiresChart && !chart) {
        const message = `${icao} ${service} chart is unavailable. This service needs the airport chart for chart-based information.`;
        appendAiPilotPanelMessage(`AI ${service}`, message, frequency, 'assistant');
        setAiPilotPanelStatus(message, 'error');
        return;
      }

      const groundMovementRequest = service === 'GROUND'
        && /\b(?:taxi|taxiway|push\s?back|pushback|startup|start[- ]?up)\b/i.test(text)
        && !/\b(?:cross(?:ing)? runway|runway crossing|taxi across runway|enter runway|vacate runway|line[- ]?up|line up and wait|take[- ]?off clearance|landing clearance|go[- ]?around|cleared to land|cleared for takeoff|MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(text);
      if (groundMovementRequest && !isAiAircraftConfirmedOnAirportGround(liveAircraft, stationContext)) {
        const message = `${liveAircraft.callsign}, remain clear of the taxi route while airborne. Request taxi after landing.`;
        appendAiPilotPanelMessage('AI GROUND', message, frequency, 'assistant');
        setAiPilotPanelStatus(message, 'wait');
        return;
      }

      const groundRoute = service === 'GROUND' ? findAirportGroundRoute(chart, liveAircraft, text) : null;
      if (state.approachVectorSession) stopApproachVectorSession();
      const conversation = state.aiPanelMessages
        .filter(entry => entry.frequency === frequency && ['pilot', 'assistant'].includes(entry.kind))
        .slice(-9, -1)
        .map(entry => ({ role: entry.kind === 'pilot' ? 'user' : 'model', text: entry.text }))
        .slice(-8);
      const context = {
        requestId, icao, airportName: airport.name, service, frequency,
        pilotId, callsign: liveAircraft.callsign,
        pilotMessage: text, conversation,
        simulationMode: 'GEOFS_ROLEPLAY',
        aircraft: {
          type: liveAircraft.aircraftType || 'Unknown',
          lat: Number(liveAircraft.lat), lon: Number(liveAircraft.lon),
          altitudeFt: Math.round(liveAircraft.altitudeFt),
          speedKnots: liveAircraft.speedKnots == null ? null : Math.round(liveAircraft.speedKnots),
          heading: liveAircraft.heading == null ? null : Math.round(liveAircraft.heading),
          onGround: isAiAircraftConfirmedOnAirportGround(liveAircraft, stationContext)
        },
        trafficSnapshot: getGeoFsSimulationTrafficSnapshot(liveAircraft),
        distanceFromAirportNm: Number(distanceNm.toFixed(2)),
        airport, groundRoute,
        flightPlan: getLocalAiFlightPlanData(),
        proactiveIntent: ''
      };

      setAiPilotPanelStatus(`AI ${service} is processing your private request · ${icao} · ${frequency} MHz…`, 'wait');
      const endpoint = getAiApiUrl('/v1/request');
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), AI_ATC_REQUEST_TIMEOUT_MS);
      let response;
      try {
        response = await fetch(endpoint, {
          method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(context), signal: controller.signal
        });
      } finally { window.clearTimeout(timeout); }
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result || result.ok !== true
        || result.requestId !== requestId || result.icao !== icao
        || result.service !== service || result.frequency !== frequency
        || !['respond', 'ignore', 'human_required'].includes(result.decision)) {
        const failure = clean(result?.error || `AI Worker response validation failed (HTTP ${response.status}).`);
        const diagnostic = clean(result?.diagnostic || '');
        throw new Error(diagnostic ? failure + ' · ' + diagnostic : failure);
      }

      // Human presence packets are received directly by the simulator multiplayer hook.
      // Re-check immediately after model latency so a newly staffed position always wins.
      const newHumanOwner = getAtcPresenceOwner({ icao, service: aiPresenceService(service), frequency });
      if (newHumanOwner) {
        state.aiPanelMode = 'human';
        const message = `HUMAN ${service} ACTIVE · ${newHumanOwner.callsign || newHumanOwner.controllerId}. Use the normal multiplayer chat.`;
        appendAiPilotPanelMessage('HUMAN ATC', message, frequency, 'human');
        setAiPilotPanelStatus(message, 'human');
        return;
      }

      // Defensive client policy: an ordinary Ground taxi request is not a
      // human-only instruction. Normalize an over-cautious model response
      // into a verified route (when available) or a safe clarification.
      const groundRunwayOperation = /\b(?:cross(?:ing)? runway|runway crossing|taxi across runway|enter runway|vacate runway|line[- ]?up|line up and wait|take[- ]?off clearance|landing clearance|go[- ]?around|cleared to land|cleared for takeoff|MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(text);
      const ordinaryGroundTaxi = service === 'GROUND'
        && /\b(?:taxi|push\s?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(text)
        && !groundRunwayOperation;
      const normalizedResult = result.decision === 'human_required' && ordinaryGroundTaxi
        ? { ...result, decision: 'respond', reply: 'Please confirm your current stand or gate and intended runway. Remain in position while a chart-verified route is checked.' }
        : result;
      let message;
      if (normalizedResult.groundBlocked === true) {
        message = clean(normalizedResult.reply || 'Remain clear of the taxi route while airborne. Request taxi after landing.');
      } else if (service === 'GROUND' && /\b(?:taxi|taxiway|push\s?back|startup|start[- ]?up)\b/i.test(text) && !groundRunwayOperation) {
        // Ground route status is deterministic and chart-driven. Never show a
        // model-generated 'stand by' acknowledgement when no route was verified.
        message = aiPilotReplyText(service, liveAircraft.callsign,
          normalizedResult.decision === 'human_required' ? { ...normalizedResult, decision: 'respond' } : normalizedResult,
          groundRoute, text);
      } else if (normalizedResult.decision === 'ignore') {
        message = 'Please clarify your request or provide the missing airport, stand or runway information.';
      } else {
        message = aiPilotReplyText(service, liveAircraft.callsign, normalizedResult, groundRoute, text);
      }
      if (!message || message.length > 220) throw new Error('AI Worker returned an empty or oversized reply.');
      state.aiPanelMode = 'ai';
      state.aiPanelHumanOwnerKey = '';
      state.aiPilotLastResponseAt.set(cooldownKey, Date.now());
      if (service === 'APPROACH' && normalizedResult.decision === 'respond'
          && isSimVectorRequestForClient(text)) {
        const approachStarted = startApproachVectorSession(
          result.approachPlan, stationContext, liveAircraft, recipientId, distanceNm, normalizedResult.reply
        );
        if (!approachStarted) stopApproachVectorSession();
      }
      appendAiPilotPanelMessage(`AI ${service}`, message, frequency, 'assistant');
      setAiPilotPanelStatus(normalizedResult.decision === 'human_required'
        ? `AI ${service} has handed this request to a human-controller workflow · ${icao}.`
        : (state.approachVectorSession
          ? `Approach vectoring active · runway ${state.approachVectorSession.runway} · automatic updates armed.`
          : (service === 'APPROACH' && normalizedResult.decision === 'respond' && isSimVectorRequestForClient(text)
            ? 'Approach response delivered · no automatic follow-on plan was available from the loaded runway chart.'
            : `AI ${service} · private conversation active · ${icao}`)), normalizedResult.decision === 'human_required' ? 'wait' : 'ok');
      if (state.virtualComReceiveEnabled && getNativeCom1Frequency() === frequency) {
        enqueueVirtualComSpeech(message, frequency, `AI ${service}`, false, true);
      }

      const handoffTarget = getValidatedAiHandoff(normalizedResult.handoff, airport, service);
      if (handoffTarget) {
        if (getNativeCom1Frequency() !== frequency) {
          setAiPilotPanelStatus('COM1 changed during the handoff. The requested transfer was not applied.', 'warn');
        } else if (await tuneNativeCom1Frequency(handoffTarget.frequency)) {
          updateAiPilotPanelFrequency(handoffTarget.frequency, icao);
          setAiPilotPanelStatus(
            `Automatic handoff complete · ${handoffTarget.service} · COM1 ${handoffTarget.frequency} MHz.`,
            'ok'
          );
        } else {
          setAiPilotPanelStatus(
            `Handoff to ${handoffTarget.service} is ready, but GeoFS did not confirm the COM1 change. Tune ${handoffTarget.frequency} MHz manually.`,
            'warn'
          );
        }
      }
    } catch (error) {
      const detail = clean(error?.name === 'AbortError' ? 'AI request timed out.' : error?.message || error);
      appendAiPilotPanelMessage('AI ATC', `AI service temporarily unavailable: ${detail}`, frequency, 'assistant');
      setAiPilotPanelStatus(detail, 'error');
    } finally {
      state.aiPanelPending = false;
      state.aiPanelActiveRequestId = '';
      refreshAiPilotPanelControls();
    }
  }

  function closeAiPilotPanel(returnFocus = false) {
    const mount = document.getElementById('gaf426-ai-toolbar-mount');
    const button = document.getElementById('gaf426-ai-toolbar-button');
    const panel = document.getElementById('gaf426-ai-panel');
    if (!mount || !panel) return;
    panel.hidden = true;
    mount.dataset.open = 'false';
    state.aiPanelOpen = false;
    button?.setAttribute('aria-expanded', 'false');
    if (returnFocus) button?.focus({ preventScroll: true });
  }

  function openAiPilotPanel() {
    const mount = document.getElementById('gaf426-ai-toolbar-mount');
    const button = document.getElementById('gaf426-ai-toolbar-button');
    const panel = document.getElementById('gaf426-ai-panel');
    if (!mount || !button || !panel) return;
    panel.hidden = false;
    mount.dataset.open = 'true';
    state.aiPanelOpen = true;
    button.setAttribute('aria-expanded', 'true');

    // Keep the drop-up anchored to the toolbar button without covering the
    // adjacent Talk control or leaving the viewport on narrow screens.
    const rect = button.getBoundingClientRect();
    const panelWidth = Math.min(326, Math.max(260, window.innerWidth - 16));
    const minLeft = 8 - rect.left;
    const maxLeft = window.innerWidth - 8 - panelWidth - rect.left;
    panel.style.left = `${Math.max(minLeft, Math.min(0, maxLeft))}px`;
    panel.style.width = `${panelWidth}px`;
    window.requestAnimationFrame(() => {
      const input = document.getElementById('gaf426-ai-input');
      if (input && !input.disabled) input.focus({ preventScroll: true });
    });
  }

  function findGeoFsTalkAnchor(toolbar) {
    const interactives = Array.from(toolbar.querySelectorAll('button, a, [role="button"], .mdl-button, .geofs-f-standard-ui'));
    const labelOf = element => [
      element.getAttribute('aria-label'), element.getAttribute('title'),
      element.getAttribute('data-title'), element.innerText, element.textContent
    ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
    let talk = interactives.find(element => /(^|\b)talk(\b|$)/i.test(labelOf(element)));
    if (talk) return talk;

    // Some GeoFS builds render "Talk" as a label adjacent to the text input
    // instead of exposing a title on the actual icon button.
    const label = Array.from(toolbar.querySelectorAll('*')).find(element =>
      element.children.length === 0 && String(element.textContent || '').trim().toLowerCase() === 'talk');
    if (label) return label.closest('button, a, [role="button"], .mdl-button, .geofs-f-standard-ui') || label;

    const chatInput = toolbar.querySelector('input[placeholder*="message" i], textarea[placeholder*="message" i], .geofs-chat-input');
    return chatInput?.closest('.geofs-chat, .geofs-chat-container, .geofs-chat-input-container') || chatInput || null;
  }

  function mountAiPilotPanelInToolbar(mount, toolbar) {
    if (!mount || !toolbar || mount.isConnected) return !!mount?.isConnected;
    const talkAnchor = findGeoFsTalkAnchor(toolbar);
    if (talkAnchor && talkAnchor.parentNode) {
      talkAnchor.insertAdjacentElement('afterend', mount);
    } else {
      // Do not create a detached fallback window. If Talk is not found yet,
      // mount at the end of the actual bottom toolbar and keep watching for it.
      toolbar.appendChild(mount);
      console.warn(`[GeoFS ATC Desk ${VERSION}] GeoFS Talk control was not identified; AI ATC was added to the bottom toolbar as a fallback.`);
    }
    return mount.isConnected;
  }

  function installAiPilotPanel() {
    if (PAGE_MODE !== 'sim' || state.aiPanelUiReady) return false;
    if (document.getElementById('gaf426-ai-toolbar-mount')) {
      state.aiPanelUiReady = true;
      return true;
    }

    const style = document.createElement('style');
    style.id = 'gaf426-ai-panel-style';
    style.textContent = `
      .geofs-ui-bottom{overflow:visible!important}
      #gaf426-ai-toolbar-mount{position:relative;display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;flex:0 0 auto;overflow:visible!important;z-index:2147482990}
      #gaf426-ai-toolbar-button{display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:40px;height:36px;padding:0 7px;border:0;border-radius:3px;background:transparent;color:#fff;cursor:pointer;font:500 11px/1 Roboto,Arial,sans-serif;text-transform:uppercase;white-space:nowrap}
      #gaf426-ai-toolbar-button:hover,#gaf426-ai-toolbar-button[aria-expanded=true]{background:rgba(255,255,255,.13)}
      #gaf426-ai-toolbar-button .material-icons{font-size:20px;line-height:1}
      #gaf426-ai-toolbar-button .gaf426-ai-toolbar-label{font-size:10px;letter-spacing:.02em}
      #gaf426-ai-toolbar-button .gaf426-ai-voice-dot{width:6px;height:6px;margin-left:1px;border-radius:50%;background:#a6e8c1;box-shadow:0 0 4px #a6e8c1;flex:0 0 auto}
      #gaf426-ai-toolbar-button[data-voice-kind=wait] .gaf426-ai-voice-dot{background:#d7b86d;box-shadow:0 0 4px #d7b86d}
      #gaf426-ai-toolbar-button[data-voice-kind=error] .gaf426-ai-voice-dot{background:#ff8585;box-shadow:0 0 4px #ff8585}
      #gaf426-ai-panel{position:absolute;bottom:calc(100% + 7px);left:0;z-index:2147482991;width:326px;max-width:calc(100vw - 16px);max-height:min(65vh,440px);display:flex;flex-direction:column;color:#e8f3ff;background:rgba(7,19,32,.98);border:1px solid #456581;border-radius:8px;box-shadow:0 5px 18px #0008;font:12px/1.35 Arial,Helvetica,sans-serif;overflow:hidden}
      #gaf426-ai-panel[hidden]{display:none!important}
      #gaf426-ai-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;background:#13283b;border-bottom:1px solid #29445c;flex:0 0 auto}
      #gaf426-ai-title{font-size:10px;font-weight:800;letter-spacing:.07em;color:#e5f4ff}
      #gaf426-ai-head-right{display:flex;align-items:center;gap:7px}
      #gaf426-ai-mode{padding:3px 6px;border:1px solid #456581;border-radius:10px;font-size:8px;font-weight:800;letter-spacing:.05em;color:#b9d8ed}
      #gaf426-ai-mode[data-kind=ok]{color:#a6e8c1;border-color:#39775c}#gaf426-ai-mode[data-kind=human]{color:#ffd27a;border-color:#977335}#gaf426-ai-mode[data-kind=error]{color:#ffb1b1;border-color:#854b4b}
      #gaf426-ai-close{border:0;background:transparent;color:#c5d9e8;font-size:17px;cursor:pointer;line-height:1;padding:0 3px}
      #gaf426-ai-meta{display:flex;justify-content:space-between;gap:8px;padding:5px 9px;border-bottom:1px solid #21394f;color:#9eb8cc;font:9px/1.2 monospace;flex:0 0 auto}
      #gaf426-ai-airport-row{display:flex;gap:6px;padding:5px 7px;border-bottom:1px solid #21394f;background:#0d1d2e;flex:0 0 auto}#gaf426-ai-icao{width:66px;min-width:0;border:1px solid #456581;border-radius:4px;padding:4px 6px;background:#081522;color:#e8f3ff;font:10px monospace;text-transform:uppercase}#gaf426-ai-load-airport{border:1px solid #456581;border-radius:4px;padding:3px 7px;background:#1a3b58;color:#dcecff;font:800 8px Arial;cursor:pointer}#gaf426-ai-airport-hint{flex:1;align-self:center;color:#8da8bd;font-size:8px}
      #gaf426-ai-frequency-list{padding:5px 7px 6px;border-bottom:1px solid #21394f;background:#0a1927;flex:0 0 auto}
      .gaf426-ai-frequency-heading{margin-bottom:4px;color:#8ba9c0;font-size:8px;font-weight:800;letter-spacing:.07em}
      .gaf426-ai-frequency-empty{color:#7f9bb2;font-size:8px;padding:3px 0}
      .gaf426-ai-frequency-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;max-height:112px;overflow:auto}
      .gaf426-ai-frequency-option{display:flex;align-items:center;justify-content:space-between;gap:5px;min-width:0;padding:4px 5px;border:1px solid #29445c;border-radius:4px;background:#10273a;color:#dcecff;text-align:left;font:8px/1.1 Arial,sans-serif;cursor:pointer}
      .gaf426-ai-frequency-option:hover:not(:disabled){background:#1b405b;border-color:#5284a8}
      .gaf426-ai-frequency-option:disabled{border-color:#39775c;background:#112c27;color:#a6e8c1;cursor:default}
      .gaf426-ai-frequency-service{font-weight:800;overflow:hidden;text-overflow:ellipsis}
      .gaf426-ai-frequency-value{font-family:monospace;white-space:nowrap;color:#a9c8df}
      .gaf426-ai-frequency-option:disabled .gaf426-ai-frequency-value{color:#a6e8c1}
      #gaf426-ai-status{padding:5px 9px;color:#9eb8cc;font-size:9px;border-bottom:1px solid #21394f;overflow-wrap:anywhere;flex:0 0 auto}
      #gaf426-ai-status[data-kind=ok]{color:#9fe2b9}#gaf426-ai-status[data-kind=human]{color:#ffd27a}#gaf426-ai-status[data-kind=error]{color:#ff9d9d}
      #gaf426-ai-log{display:flex;flex-direction:column;gap:6px;max-height:190px;min-height:70px;overflow:auto;padding:8px;background:#091522;flex:1 1 auto}
      .gaf426-ai-message{max-width:91%;padding:6px 7px;border:1px solid #29445c;border-radius:7px;background:#12273a;overflow-wrap:anywhere}
      .gaf426-ai-message.pilot{align-self:flex-end;background:#173d35;border-color:#326b59}.gaf426-ai-message.human{align-self:flex-start;background:#3a2f1a;border-color:#80652f}
      .gaf426-ai-author{margin-bottom:3px;color:#8eabc1;font-size:8px;font-weight:700;letter-spacing:.04em}.gaf426-ai-message.pilot .gaf426-ai-author{color:#a6e8c1}.gaf426-ai-message.human .gaf426-ai-author{color:#ffd27a}
      .gaf426-ai-text{color:#edf6ff;font-size:11px;line-height:1.35;white-space:pre-wrap}
      #gaf426-ai-compose{display:flex;gap:6px;padding:7px;border-top:1px solid #29445c;background:#0d1d2e;flex:0 0 auto}
      #gaf426-ai-input{box-sizing:border-box;min-width:0;min-height:32px;max-height:68px;flex:1;resize:vertical;border:1px solid #456581;border-radius:5px;padding:6px;background:#081522;color:#f2f8ff;font:11px/1.3 Arial,sans-serif;user-select:text;-webkit-user-select:text}
      #gaf426-ai-input:focus,#gaf426-ai-icao:focus{outline:1px solid #70c9f3;border-color:#70c9f3}
      #gaf426-ai-send{border:1px solid #3c7298;border-radius:5px;padding:0 10px;background:#1b4c70;color:#fff;font-size:10px;font-weight:800;cursor:pointer}
      #gaf426-ai-send:disabled,#gaf426-ai-input:disabled{opacity:.48;cursor:not-allowed}
      #gaf426-ai-foot{padding:0 8px 6px;background:#0d1d2e;color:#7691a8;font-size:8px;text-align:center;flex:0 0 auto}
      @media(max-width:520px){#gaf426-ai-log{max-height:150px}}
    `;
    (document.head || document.documentElement).appendChild(style);

    const mount = document.createElement('div');
    mount.id = 'gaf426-ai-toolbar-mount';
    mount.dataset.open = 'false';
    const button = document.createElement('button');
    button.id = 'gaf426-ai-toolbar-button';
    button.type = 'button';
    button.className = 'mdl-button mdl-js-button geofs-f-standard-ui';
    button.title = 'Open private AI ATC panel';
    button.setAttribute('aria-label', 'AI ATC');
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.innerHTML = '<i class="material-icons" aria-hidden="true">support_agent</i><span class="gaf426-ai-toolbar-label">AI ATC</span><span class="gaf426-ai-voice-dot" aria-hidden="true"></span>';

    const panel = document.createElement('section');
    panel.id = 'gaf426-ai-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Private AI ATC communications');
    panel.hidden = true;
    panel.innerHTML = `
      <header id="gaf426-ai-head"><span id="gaf426-ai-title">AI ATC · PRIVATE CHANNEL</span><span id="gaf426-ai-head-right"><span id="gaf426-ai-mode" data-kind="wait">STANDBY</span><button id="gaf426-ai-close" type="button" title="Close AI ATC">×</button></span></header>
      <div id="gaf426-ai-meta"><span id="gaf426-ai-frequency">COM1 NOT TUNED</span></div>
      <div id="gaf426-ai-airport-row"><input id="gaf426-ai-icao" maxlength="4" placeholder="ICAO" aria-label="Airport ICAO"><button id="gaf426-ai-load-airport" type="button">SET AIRPORT</button><span id="gaf426-ai-airport-hint">Auto-detect from COM1 and position</span></div>
      <div id="gaf426-ai-frequency-list" aria-label="Available airport ATC frequencies"><div class="gaf426-ai-frequency-heading">AIRPORT FREQUENCIES</div><div class="gaf426-ai-frequency-empty">Identify an airport to list channels.</div></div>
      <div id="gaf426-ai-status" data-kind="wait">Connecting to AI service…</div>
      <div id="gaf426-ai-log" aria-live="polite"></div>
      <div id="gaf426-ai-compose"><textarea id="gaf426-ai-input" maxlength="220" rows="2" placeholder="Ask AI ATC about this airport or service…" disabled></textarea><button id="gaf426-ai-send" type="button" disabled>SEND</button></div>
      <div id="gaf426-ai-foot">HUMAN ATC PRIORITY · PRIVATE CHANNEL</div>
    `;
    mount.append(button, panel);

    const tryMount = () => {
      const toolbar = document.querySelector('.geofs-ui-bottom');
      if (!toolbar) return false;
      return mountAiPilotPanelInToolbar(mount, toolbar);
    };
    if (!tryMount()) {
      const root = document.documentElement || document;
      if (root && typeof MutationObserver !== 'undefined') {
        state.aiPanelToolbarObserver = new MutationObserver(() => {
          if (tryMount()) {
            state.aiPanelToolbarObserver?.disconnect();
            state.aiPanelToolbarObserver = null;
            state.aiPanelUiReady = true;
            finishAiPilotPanelInstall();
          }
        });
        state.aiPanelToolbarObserver.observe(root, { childList: true, subtree: true });
      }
      window.setTimeout(() => {
        if (state.aiPanelToolbarObserver) {
          state.aiPanelToolbarObserver.disconnect();
          state.aiPanelToolbarObserver = null;
          if (!mount.isConnected) {
            console.error(`[GeoFS ATC Desk ${VERSION}] GeoFS bottom toolbar .geofs-ui-bottom was not found; AI ATC button was not installed.`);
            setAiPilotPanelStatus('GeoFS bottom toolbar not found. Reload the simulator after its interface has loaded.', 'error');
          }
        }
      }, 30000);
    } else {
      state.aiPanelUiReady = true;
    }

    button.addEventListener('click', () => {
      if (state.aiPanelOpen) closeAiPilotPanel();
      else openAiPilotPanel();
    });
    panel.querySelector('#gaf426-ai-close').addEventListener('click', () => closeAiPilotPanel(true));
    document.getElementById('gaf426-ai-send').addEventListener('click', sendAiPilotPanelRequest);
    document.getElementById('gaf426-ai-load-airport').addEventListener('click', loadAiPilotAirportOverride);
    document.getElementById('gaf426-ai-input').addEventListener('input', refreshAiPilotPanelControls);
    document.addEventListener('pointerdown', event => {
      if (!state.aiPanelOpen || mount.contains(event.target)) return;
      closeAiPilotPanel();
    }, true);
    window.addEventListener('resize', () => {
      if (state.aiPanelOpen) openAiPilotPanel();
    }, { passive: true });

    // A user may tab between fields while the popover is open. Keep the
    // controls available, but make the toolbar button the natural close/toggle point.
    state.aiPanelUiReady = mount.isConnected;
    if (state.virtualComVoiceStatus) setVirtualComVoiceUiStatus(state.virtualComVoiceStatus.message, state.virtualComVoiceStatus.kind);
    if (state.aiPanelUiReady) finishAiPilotPanelInstall();
    return true;
  }

  function finishAiPilotPanelInstall() {
    if (!state.aiPanelUiReady) return;
    if (state.virtualComVoiceStatus) setVirtualComVoiceUiStatus(state.virtualComVoiceStatus.message, state.virtualComVoiceStatus.kind);
    updateAiPilotPanelFrequency(getNativeCom1Frequency());
    setAiPilotPanelStatus('Connecting and detecting the airport from the aircraft position…', 'wait');
    void loadAiPilotAirportFrequencyDirectory();
    refreshAiPilotPanel();
  }

  function setVirtualComVoiceUiStatus(message, kind = 'wait') {
    const safeMessage = clean(message || 'ATC VOICE STATUS').slice(0, 180);
    state.virtualComVoiceStatus = { message: safeMessage, kind };
    const button = document.getElementById('gaf426-ai-toolbar-button');
    if (!button) return;
    button.dataset.voiceKind = kind;
    button.title = `${safeMessage} · Open AI ATC panel`;
    button.setAttribute('aria-description', safeMessage);
  }

  function installVirtualComVoiceSettings() {
    // Voice diagnostics are integrated into the AI ATC toolbar button; no
    // separate fixed badge is placed over the simulator controls.
    if (PAGE_MODE !== 'sim' || state.virtualComVoiceSettingsInitialized) return false;
    state.virtualComVoiceSettingsInitialized = true;

    const refreshFixedVoice = () => {
      const voice = getSelectedLocalVoice();
      if (voice) {
        state.virtualComVoiceSettings = defaultVirtualComVoiceSettings();
        setVirtualComVoiceUiStatus(`ATC VOICE · FIXED STANDARD · ${voice.name} (${voice.lang})`, 'ok');
        console.info(`[GeoFS ATC Desk ${VERSION}] Fixed local ATC voice selected: ${voice.name} (${voice.lang}); quality score ${localVoiceQualityScore(voice)}.`);
      } else {
        setVirtualComVoiceUiStatus('ATC VOICE · WAITING FOR AN ENGLISH SYSTEM VOICE', 'error');
        console.warn(`[GeoFS ATC Desk ${VERSION}] No English speech voice is currently exposed by this browser. Subtitles remain available; install an English system voice for audio.`);
      }
    };

    const synth = window.speechSynthesis;
    if (synth && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', refreshFixedVoice);
    } else if (synth && 'onvoiceschanged' in synth) {
      synth.onvoiceschanged = refreshFixedVoice;
    }
    [100, 400, 1000, 2200].forEach(delay => window.setTimeout(refreshFixedVoice, delay));
    return true;
  }

  function getVirtualComAudioContext() {
    if (state.virtualComAudioContext && state.virtualComAudioContext.state !== 'closed') return state.virtualComAudioContext;
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) throw new Error('Web Audio API is not available in this browser.');
    state.virtualComAudioContext = new AudioContextCtor();
    return state.virtualComAudioContext;
  }

  // Browser SpeechSynthesis audio cannot be routed through Web Audio. Keep a
  // fixed, subtle VHF-style opening/closing carrier burst as a separate effect.
  function playVirtualComRadioEffect(kind = 'open') {
    try {
      const context = getVirtualComAudioContext();
      if (context.state === 'suspended') context.resume().catch(() => {});
      const duration = kind === 'close' ? 0.070 : 0.105;
      const frameCount = Math.max(1, Math.floor(context.sampleRate * duration));
      const buffer = context.createBuffer(1, frameCount, context.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        const t = i / frameCount;
        const envelope = kind === 'close'
          ? Math.min(1, t * 9) * (1 - t) ** 1.6
          : Math.min(1, t * 12) * (1 - t) ** 1.15;
        // Soft filtered broadband noise burst; no continuous hiss.
        channel[i] = (Math.random() * 2 - 1) * envelope;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      const filter = context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1550;
      filter.Q.value = 0.95;
      const gain = context.createGain();
      const now = context.currentTime;
      const peak = kind === 'close' ? 0.022 : 0.032;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.009);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(context.destination);
      source.start(now);
      source.stop(now + duration + 0.006);
      return true;
    } catch (error) {
      console.debug(`[GeoFS ATC Desk ${VERSION}] Radio squelch effect unavailable:`, error);
      return false;
    }
  }

  const AVIATION_DIGIT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
  const AVIATION_LETTER_WORDS = {
    A: 'Alpha', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel',
    I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike', N: 'November', O: 'Oscar', P: 'Papa',
    Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey',
    X: 'X-ray', Y: 'Yankee', Z: 'Zulu'
  };
  const AIRLINE_CALLSIGN_WORDS = {
    AAL: 'American', ACA: 'Air Canada', AFR: 'Air France', BAW: 'Speedbird', DAL: 'Delta', DLH: 'Lufthansa',
    EZY: 'Easy', KLM: 'KLM', QTR: 'Qatar', RYR: 'Ryanair', SAS: 'Scandinavian', SWA: 'Southwest',
    THY: 'Turkish', UAE: 'Emirates', UAL: 'United', VLG: 'Vueling', WZZ: 'Wizz Air'
  };

  function aviationSpeakDigits(value) {
    return String(value).split('').map(char => /\d/.test(char) ? AVIATION_DIGIT_WORDS[Number(char)] : char).join(' ');
  }

  function numberToSpeechWords(value) {
    const n = Math.max(0, Math.floor(Number(value)));
    if (!Number.isFinite(n)) return String(value);
    const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
    const teens = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const underThousand = number => {
      if (number < 10) return ones[number];
      if (number < 20) return teens[number - 10];
      if (number < 100) return `${tens[Math.floor(number / 10)]}${number % 10 ? ` ${ones[number % 10]}` : ''}`;
      return `${ones[Math.floor(number / 100)]} hundred${number % 100 ? ` ${underThousand(number % 100)}` : ''}`;
    };
    if (n < 1000) return underThousand(n);
    if (n < 1000000) {
      const thousands = Math.floor(n / 1000);
      const remainder = n % 1000;
      return `${underThousand(thousands)} thousand${remainder ? ` ${underThousand(remainder)}` : ''}`;
    }
    return aviationSpeakDigits(String(n));
  }

  function normalizeAviationSpeechText(value) {
    let text = clean(value);
    if (!text) return text;

    // Normalize technical number groups before the generic callsign parser.
    // This prevents FL180/QNH 1013 from being mistaken for aircraft callsigns.
    text = text.replace(/\b(QNH|QFE)\s*(\d{3,4})\b/gi, (_, code, digits) => `${code.split('').join(' ')} ${aviationSpeakDigits(digits)}`);
    text = text.replace(/\b(?:flight\s+level|FL)\s*(\d{2,3})\b/gi, (_, digits) => `flight level ${aviationSpeakDigits(digits.padStart(3, '0'))}`);
    text = text.replace(/\b(squawk\s+)(\d{4})\b/gi, (_, prefix, digits) => `${prefix}${aviationSpeakDigits(digits)}`);
    text = text.replace(/\b(1(?:1[89]|2\d|3[0-6]))\.(\d{1,3})\b/g, (_, whole, fraction) => {
      return `${aviationSpeakDigits(whole)} decimal ${aviationSpeakDigits(fraction.padEnd(3, '0'))}`;
    });

    // Common callsigns: use the spoken airline telephony name where known;
    // otherwise pronounce the designator with the ICAO phonetic alphabet.
    text = text.replace(/\b([A-Z]{3})\s*(\d{1,4})\b/g, (match, prefix, digits) => {
      const name = AIRLINE_CALLSIGN_WORDS[prefix];
      const spokenPrefix = name || prefix.split('').map(letter => AVIATION_LETTER_WORDS[letter] || letter).join(' ');
      return `${spokenPrefix} ${aviationSpeakDigits(digits)}`;
    });
    // Four-letter/short callsign prefixes can occur in roleplay/custom traffic.
    text = text.replace(/\b([A-Z]{2,4})(\d{1,4})\b/g, (match, prefix, digits) => {
      const spokenPrefix = prefix.split('').map(letter => AVIATION_LETTER_WORDS[letter] || letter).join(' ');
      return `${spokenPrefix} ${aviationSpeakDigits(digits)}`;
    });

    // Runway designators and headings are read digit by digit.
    text = text.replace(/\b(runway\s*)(\d{1,2})([LRC])?\b/gi, (_, prefix, digits, side = '') => {
      const designator = digits.padStart(2, '0');
      const sideWord = side ? ({ L: 'left', R: 'right', C: 'center' }[side.toUpperCase()] || '') : '';
      return `${prefix}${aviationSpeakDigits(designator)}${sideWord ? ` ${sideWord}` : ''}`;
    });
    text = text.replace(/\b((?:turn\s+(?:left|right)\s+)?heading\s*)(\d{1,3})\b/gi, (_, prefix, digits) => `${prefix}${aviationSpeakDigits(digits.padStart(3, '0'))}`);

    // Altitude instructions use natural cardinal numbers, not digit-by-digit speech.
    text = text.replace(/\b((?:climb and maintain|descend and maintain|maintain|maintain altitude|altitude)\s+)(\d{1,2},?\d{3})(?:\s*(?:ft|feet))?\b/gi,
      (_, prefix, rawNumber) => `${prefix}${numberToSpeechWords(rawNumber.replace(/,/g, ''))} feet`);
    text = text.replace(/\b(\d{2})(\d{2})Z\b/g, (_, hours, minutes) => `${aviationSpeakDigits(hours + minutes)} Zulu`);

    // Spell standard avionics/weather abbreviations so the chosen OS voice does not guess them as words.
    const abbreviations = [
      [/\bATIS\b/gi, 'A T I S'], [/\bATC\b/gi, 'A T C'], [/\bILS\b/gi, 'I L S'],
      [/\bVOR\b/gi, 'V O R'], [/\bDME\b/gi, 'D M E'], [/\bNDB\b/gi, 'N D B'],
      [/\bTCAS\b/gi, 'T C A S'], [/\bIFR\b/gi, 'I F R'], [/\bVFR\b/gi, 'V F R'],
      [/\bCOM\b/gi, 'C O M'], [/\bMETAR\b/gi, 'METAR']
    ];
    for (const [pattern, spoken] of abbreviations) text = text.replace(pattern, spoken);
    return text.replace(/\s{2,}/g, ' ').trim();
  }

  function enqueueVirtualComSpeech(text, frequency, author, isTest = false, isAI = false) {
    if (!state.virtualComReceiveEnabled) return;
    state.virtualComSpeechQueue.push({ text, frequency, author, isTest: !!isTest, ai: !!isAI });
    if (!state.virtualComSpeaking && state.virtualComAudioUnlocked) playNextVirtualComSpeech();
  }

  function playNextVirtualComSpeech() {
    if (state.virtualComSpeaking || !state.virtualComSpeechQueue.length || !state.virtualComAudioUnlocked) return;
    const item = state.virtualComSpeechQueue.shift();
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') {
      console.warn(`[GeoFS ATC Desk ${VERSION}] Speech synthesis is unavailable in this browser.`);
      state.virtualComSpeechQueue.unshift(item);
      if (item.isTest) setVirtualComVoiceUiStatus('Browser speech synthesis is unavailable.', 'error');
      return;
    }

    const settings = FIXED_ATC_VOICE_PROFILE;
    const selectedVoice = getSelectedLocalVoice();
    const speechText = normalizeAviationSpeechText(item.text);
    state.virtualComSpeaking = true;
    let subtitleToken = 0;
    try { subtitleToken = showVirtualComSubtitle(item); }
    catch (error) { console.warn(`[GeoFS ATC Desk ${VERSION}] Subtitle error; preserving speech:`, error); }

    let finished = false;
    let started = false;
    let startTimer = null;
    const utterance = new SpeechSynthesisUtterance(speechText);
    utterance.lang = selectedVoice?.lang || settings.voiceLang || 'en-US';
    utterance.rate = settings.speakingRate;
    utterance.pitch = settings.pitch;
    utterance.volume = settings.volume;
    if (selectedVoice) utterance.voice = selectedVoice;

    const finish = (reason = 'end') => {
      if (finished) return;
      finished = true;
      if (startTimer) window.clearTimeout(startTimer);
      if (state.virtualComVoiceWatchdog) window.clearTimeout(state.virtualComVoiceWatchdog);
      state.virtualComVoiceWatchdog = null;
      if (reason !== 'end') {
        try { synth.cancel(); } catch (_) {}
        if (started) playVirtualComRadioEffect('close');
        console.warn(`[GeoFS ATC Desk ${VERSION}] Virtual COM speech finished: ${reason}`);
      }
      state.virtualComSpeaking = false;
      clearVirtualComSubtitle(subtitleToken);
      window.setTimeout(playNextVirtualComSpeech, 220);
    };

    utterance.onstart = () => {
      started = true;
      if (item.isTest) setVirtualComVoiceUiStatus(`Playing local voice · ${selectedVoice ? `${selectedVoice.name} (${selectedVoice.lang})` : 'automatic English voice'}.`, 'ok');
      console.info(`[GeoFS ATC Desk ${VERSION}] Local ATC voice started (${item.frequency} MHz, ${selectedVoice?.name || 'automatic'}, ${speechText.length} chars).`);
    };
    utterance.onend = () => {
      playVirtualComRadioEffect('close');
      finish('end');
    };
    utterance.onerror = event => finish(`speech error: ${event?.error || 'unknown'}`);

    const watchdogMs = Math.min(35000, Math.max(10000, speechText.length * 240 + 5500));
    state.virtualComVoiceWatchdog = window.setTimeout(() => {
      if (!finished) finish('browser speech watchdog timeout');
    }, watchdogMs);

    try {
      if (synth.paused) synth.resume();
      playVirtualComRadioEffect('open');
      // A brief opening squelch before speech makes the radio transition audible.
      startTimer = window.setTimeout(() => {
        if (finished) return;
        try {
          synth.speak(utterance);
          window.setTimeout(() => {
            if (!started && !finished && !synth.speaking && !synth.pending) {
              console.warn(`[GeoFS ATC Desk ${VERSION}] Browser accepted no active speech. Audio may still be locked; click once in the simulator.`);
            }
          }, 1200);
        } catch (error) {
          finish(`speech exception: ${clean(error?.message || error)}`);
        }
      }, 115);
    } catch (error) {
      finish(`speech exception: ${clean(error?.message || error)}`);
    }
  }

  window.__GAF412_TEST_VOICE__ = window.__GAF414_TEST_VOICE__ = window.__GAF420_TEST_VOICE__ = window.__GAF421_TEST_VOICE__ = window.__GAF422_TEST_VOICE__ = window.__GAF423_TEST_VOICE__ = () => {
    unlockVirtualComAudio();
    enqueueVirtualComSpeech('GeoFS ATC Desk radio check. RYR123, contact tower on 118.700. Turn left heading 270. Descend and maintain 5000 feet. QNH 1013. Runway 27L.', getNativeCom1Frequency() || 'LOCAL', 'ATC DESK TEST', true);
    const settings = FIXED_ATC_VOICE_PROFILE;
    const voice = getSelectedLocalVoice();
    return { audioUnlocked: state.virtualComAudioUnlocked, speechSynthesis: !!window.speechSynthesis, fixedVoice: voice ? `${voice.name} (${voice.lang})` : 'no English system voice available', speakingRate: settings.speakingRate, pitch: settings.pitch, aviationPronunciation: true, radioEffects: true, com1: getNativeCom1Frequency() };
  };

  function handleVirtualComMessage(item, packet) {
    const uid = clean(item?.uid || '');
    const acid = clean(item?.acid || '');
    const key = `${uid}|${acid}|${packet.kind}|${packet.frequency}|${packet.targetId || ''}|${packet.text}`;
    if (state.virtualComSeen.has(key)) return;
    state.virtualComSeen.add(key);
    if (state.virtualComSeen.size > 2000) state.virtualComSeen.clear();
    const author = packet.targetId ? 'AI ATC' : decode(item?.cs || (packet.kind === 'T' ? 'ATC' : 'PILOT'));
    const currentAccount = clean(window.geofs?.userRecord?.id || '');
    if (acid && currentAccount && acid === currentAccount) return; // Local TX is logged when queued; ignore server echo.

    if (PAGE_MODE === 'sim') {
      const tuned = getNativeCom1Frequency();
      const localPlayerKeys = [state.mp?.myId, state.geofs?.userRecord?.id].filter(Boolean).map(aiRecipientKey);
      const addressedToMe = !packet.targetId || localPlayerKeys.includes(packet.targetId);
      // Human ATC text remains readable in chat; legacy AI targeted packets are not used by the new private channel.
      if (packet.kind === 'T' && state.virtualComReceiveEnabled && addressedToMe && tuned && tuned === packet.frequency) {
        enqueueVirtualComSpeech(packet.text, packet.frequency, author, false, !!packet.targetId);
      }
      return;
    }

    // Legacy targeted AI packets are silently suppressed from the ATC chat log.
    // Current AI panel replies arrive directly over HTTPS; this path is legacy compatibility only.
    if (packet.targetId) return;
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
          const presencePacket = parseAtcPresencePacket(item?.msg);
          if (presencePacket) {
            rememberAtcPresencePacket(item, presencePacket);
            continue; // Internal controller-presence frame; never display it as pilot chat.
          }
          const aiHostPacket = parseAiHostPacket(item?.msg);
          if (aiHostPacket) {
            rememberAiHostPacket(item, aiHostPacket);
            continue; // Internal AI-dispatcher election frame.
          }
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
          if (PAGE_MODE === 'sim' && !packet.targetId) {
            // Human ATC messages remain readable in multiplayer chat. Legacy targeted
            // Legacy targeted AI frames are private/hidden and never enter the native chat surface.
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

  function enqueueVirtualComTransmission(kind, frequencyValue, message, targetId = '') {
    const frequency = normalizeComFrequency(frequencyValue);
    if (!frequency) return { ok: false, error: 'Tune a valid COM frequency between 118.000 and 136.975 MHz.' };
    const target = aiRecipientKey(targetId);
    const segmentLimit = target
      ? Math.max(24, MAX_CHAT_SEGMENT - VCOM_HEADER_LENGTH - VCOM_TARGET_SUFFIX_BASE_LENGTH - target.length)
      : VCOM_SEGMENT_TEXT;
    const split = splitAtWordBoundaries(message, segmentLimit);
    if (split.error || !split.parts.length) return { ok: false, error: split.error || 'The message is empty.' };
    if (state.virtualComQueue.length + split.parts.length > 24) return { ok: false, error: 'Virtual COM transmit queue is full.' };
    for (const part of split.parts) state.virtualComQueue.push(virtualComPacket(kind, frequency, part, target));
    return { ok: true, count: split.parts.length, frequency, targetId: target };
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

    // Some multiplayer chat UI paths call setChatMessage(), while others assign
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
    if (state.virtualComVoiceWatchdog) window.clearTimeout(state.virtualComVoiceWatchdog);
    try { state.virtualComAudioContext?.close?.(); } catch (_) {}
    state.virtualComLastTune = getNativeCom1Frequency();
    state.virtualComMonitorTimer = window.setInterval(() => {
      const freq = getNativeCom1Frequency();
      if (freq !== state.virtualComLastTune) {
        state.virtualComLastTune = freq;
        updateAiPilotPanelFrequency(freq);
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

  function updateRadarThemeStatus() { /* diagnostic banner intentionally removed from the Live Map UI */ }

  function applyRadarMapStyle(forceScan = false) {
    const map = findGeoFSLeafletMap(forceScan);
    if (!map) return false;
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
        : `Public multiplayer chat · enter a COM frequency to make the message audible only on that frequency.`;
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
        if (queuedMessageType === 'vcom') {
          const aiHostSent = parseAiHostPacket(outgoingText);
          if (aiHostSent && aiHostSent.controllerId === localAtcPresenceControllerId()
            && aiHostSent.sessionId === state.aiHostSessionId) {
            const peers = state.aiHostPeers.get(aiHostSent.icao);
            const localRecord = peers?.get(localAiHostIdentity());
            if (localRecord) localRecord.lastSeenAt = Date.now();
            if (aiHostSent.action === 'C' && state.aiHost.status === 'pending') state.aiHost.claimSentAccepted = true;
            if (aiHostSent.action === 'H' && state.aiHost.status === 'active') state.aiHost.lastHeartbeatAt = Date.now();
          }
          const presenceSent = parseAtcPresencePacket(outgoingText);
          if (presenceSent && presenceSent.controllerId === localAtcPresenceControllerId()
            && presenceSent.sessionId === state.atcPresenceSessionId) {
            const stationKey = atcPresenceStationKey(presenceSent);
            const peers = state.atcPresencePeers.get(stationKey);
            const localRecord = peers?.get(localAtcPresenceIdentity());
            if (localRecord) localRecord.lastSeenAt = Date.now();
            if (presenceSent.action === 'C' && state.atcPresence.status === 'pending') {
              state.atcPresence.claimSentAccepted = true;
            }
            if (presenceSent.action === 'H' && state.atcPresence.status === 'active') {
              state.atcPresence.lastHeartbeatAt = Date.now();
            }
          }
        }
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
      if (PAGE_MODE === 'map') renderAtcPresenceUi();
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
      #gaf20-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:7px 7px 6px;background:#091725;border-bottom:1px solid #263d56;position:sticky;top:0;z-index:20}
      .gaf20-tab{min-width:0;border:1px solid #354f69;border-radius:5px;padding:7px 3px;background:#101f30;color:#9eb4ca;font-size:9px;font-weight:700;letter-spacing:.035em;cursor:pointer;white-space:nowrap}
      .gaf20-tab[aria-selected="true"]{background:#214664;border-color:#65b8e4;color:#fff;box-shadow:inset 0 -2px 0 #65c9f3}
      .gaf20-tab:focus-visible{outline:2px solid #78d5ff;outline-offset:1px}
      #gaf20-tab-panels{min-height:80px}
      #gaf23-atc{padding:10px;background:#0b1928;border-bottom:1px solid #263d56}
      #gaf23-atc-title{display:flex;justify-content:space-between;align-items:center;color:#e3effb;font-size:10px;font-weight:700;letter-spacing:.06em;margin-bottom:8px}
      #gaf23-atc-airport{color:#8fb6d8;font-weight:400;letter-spacing:0}
      #gaf23-atc-position{box-sizing:border-box;width:100%;border:1px solid #48617d;border-radius:5px;padding:8px;background:#101f30;color:#fff;font-size:11px}
      #gaf23-atc-actions{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:7px}
      #gaf23-atc-actions button{border:1px solid #54789b;border-radius:5px;padding:8px 6px;background:#23496e;color:#fff;font-size:10px;font-weight:700;cursor:pointer}
      #gaf23-atc-take{background:#18543d!important;border-color:#398665!important}
      #gaf23-atc-release{background:#513238!important;border-color:#8b5960!important}
      #gaf23-atc-actions button:disabled,#gaf23-atc-position:disabled{opacity:.45;cursor:not-allowed}
      #gaf23-atc-status{padding:8px 9px;margin-top:7px;border:1px solid #2a435b;border-radius:5px;background:#081522;color:#a8bed3;font-size:10px;line-height:1.35;overflow-wrap:anywhere}
      #gaf23-atc-status[data-kind=ok]{color:#9be2b8;border-color:#32664f}
      #gaf23-atc-status[data-kind=warn]{color:#ffd27a;border-color:#705c36}
      #gaf23-atc-status[data-kind=error]{color:#ffaaaa;border-color:#754444}
      #gaf23-atc-roster{display:flex;flex-direction:column;gap:4px;margin-top:8px}
      .gaf23-atc-roster-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 7px;border:1px solid #20384f;border-radius:4px;background:#0d1d2e;font-size:9px}
      .gaf23-atc-roster-name{color:#c6d8e9;min-width:0;overflow-wrap:anywhere}
      .gaf23-atc-roster-row b{font-size:8px;white-space:nowrap;color:#90a8be}
      .gaf23-atc-roster-row b[data-kind=human]{color:#8fe0ac}
      .gaf23-atc-roster-row b[data-kind=free]{color:#92a9c0}
      .gaf23-atc-empty{padding:8px;color:#91a9c1;font-size:10px;line-height:1.35}
      .gaf23-atc-roster-row b[data-kind=ai]{color:#7fdcff}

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
          <button class="gaf20-tab" id="gaf20-tabbtn-atc" type="button" role="tab" aria-selected="false" aria-controls="gaf20-tab-atc" data-tab="atc">ATC</button>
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
        <div id="gaf20-frequency-status" data-kind="wait">Load an airport in Airport Surface to retrieve all recognized published COM frequencies, grouped by service.</div>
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
            <div id="gaf20-atis-status" data-kind="wait">Enter the active runway; the ATIS message will be sent to multiplayer chat.</div>
          </div>
        </section>
          </section>
          <section class="gaf20-tab-panel" id="gaf20-tab-atc" role="tabpanel" aria-labelledby="gaf20-tabbtn-atc" data-tab-panel="atc" hidden>
            <section id="gaf23-atc">
              <div id="gaf23-atc-title"><span>ATC CONTROL POSITIONS</span><small id="gaf23-atc-airport">No airport loaded</small></div>
              <select id="gaf23-atc-position" aria-label="ATC controller position"><option value="">Load an airport first…</option></select>
              <div id="gaf23-atc-actions"><button id="gaf23-atc-take" type="button" disabled>TAKE CONTROL</button><button id="gaf23-atc-release" type="button" disabled>RELEASE CONTROL</button></div>
              <div id="gaf23-atc-status" data-kind="wait">Load an airport, select a published ATC position and request control. A position is reserved by one human controller at a time.</div>
              <div id="gaf23-atc-roster"><div class="gaf23-atc-empty">No airport positions loaded.</div></div>
            </section>
          </section>
        </div>
      </section>`;
    document.body.appendChild(root);

    const panel = qs('#gaf20-panel');
    const tabButtons = [...root.querySelectorAll('.gaf20-tab')];
    const tabPanels = [...root.querySelectorAll('.gaf20-tab-panel')];
    const activateTab = (name, persist = true) => {
      const valid = ['radar', 'airport', 'tools', 'comms', 'atc'].includes(name) ? name : 'comms';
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
    qs('#gaf23-atc-position').addEventListener('change', event => {
      const id = String(event.target.value || '');
      if (['pending', 'active'].includes(state.atcPresence.status)) {
        const owned = state.atcPresence.station && state.airportFrequencies.find(item =>
          item.icao === state.atcPresence.station.icao
          && atcPresenceServiceName(item.service) === state.atcPresence.station.service
          && item.frequency === state.atcPresence.station.frequency);
        event.target.value = owned?.id || state.atcPresenceSelectedFrequencyId;
        renderAtcPresenceUi();
        return;
      }
      const item = state.airportFrequencies.find(entry => entry.id === id);
      state.atcPresenceSelectedFrequencyId = item?.id || '';
      if (item) setActiveAirportFrequency(item);
      renderAtcPresenceUi();
    });
    qs('#gaf23-atc-take').addEventListener('click', requestAtcTakeover);
    qs('#gaf23-atc-release').addEventListener('click', () => releaseAtcPosition('You released this ATC position.'));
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
    renderAtcPositionOptions();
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
    state.virtualComVoiceSettings = loadVirtualComVoiceSettings();
    installVirtualComAudioUnlock();
    installVirtualComVoiceSettings();
    installAiPilotPanel();
    startPilotComMonitor(mp);
    // The current panel uses direct HTTPS request/response; it no longer opens
    // a Live Map dispatcher socket or depends on the legacy private voice DO.
    startAiPilotContextMonitor();

    // Human ATC is the default simulator-side mode. A read-only fixed-voice
    // status indicator is added; the user's native ATC preference is restored on exit.
    const atcResult = setHumanAtcOverride(true);
    if (!atcResult.ok) console.warn(`[GeoFS ATC Desk ${VERSION}] Could not disable native AI ATC: ${atcResult.error}`);

    console.info(`[GeoFS ATC Desk ${VERSION}] Pilot integration active. Human ATC chat remains visible; AI ATC requests are processed by Cloudflare without a Live Map Dispatcher and use the private AI ATC panel; human-position presence is detected from multiplayer heartbeats; voice follows COM1 ${getNativeCom1Frequency() || '(not tuned)'}; one fixed quality-ranked local English voice is selected automatically with locked aviation pronunciation and radio effects; native AI ATC ${atcResult.ok ? 'disabled' : 'unchanged'}.`);
    console.info(`[GeoFS ATC Desk ${VERSION}] No player voice settings; fixed voice diagnostic available in DevTools: __GAF422_TEST_VOICE__()`);
  }

  async function start() {
    if (PAGE_MODE === 'sim') return startPilotCom();
    if (PAGE_MODE !== 'map') return;
    if (document.readyState === 'loading') {
      await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    }
    buildUi();
    addSystemMessage('ATC Desk 4.32.0 started. AI panel and human-controller priority are ready.');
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
    startAtcPresenceManager();
    void checkAiWorkerHealth();
    scheduleNextPoll();
    console.info(`[GeoFS ATC Desk ${VERSION}] Multi-service AI ATC is hosted directly by Cloudflare for all listed airport services; no Live Map browser is required for AI processing. Human controllers retain absolute priority through multiplayer presence heartbeats; AI requests and replies use the private pilot panel; multiplayer chat is reserved for human ATC. AI can issue simulation-only runway-operation clearances and emergency role-play responses; never use these messages for real-world aviation.`);
    console.info(`[GeoFS ATC Desk ${VERSION}] Unified human ATC chat on map.php; Private AI ATC panel via Cloudflare request/response; human ATC TX remains frequency-wide. Airport pane order: player markers > runway surfaces > taxiways; native GeoFS markers at ${PLAYER_MAP_REFRESH_MS} ms; chat via /update?l=${PROTOCOL}; native ATC View remains off.`);
  }

  window.addEventListener('beforeunload', () => {
    state.stopped = true;
    if (state.virtualComTxTimer) window.clearInterval(state.virtualComTxTimer);
    stopApproachVectorSession();
    stopAiPrivateChannel();
    stopAiDispatcherChannel();
    if (state.aiPanelPendingTimer) window.clearTimeout(state.aiPanelPendingTimer);
    if (state.aiPilotAirportContextTimer) window.clearInterval(state.aiPilotAirportContextTimer);
    if (state.aiAirportCoordinationTimer) window.clearInterval(state.aiAirportCoordinationTimer);
    if (state.aiWorkerHealthTimer) window.clearInterval(state.aiWorkerHealthTimer);
    if (state.atcPresenceTimer) window.clearInterval(state.atcPresenceTimer);
    if (state.aiHostTimer) window.clearInterval(state.aiHostTimer);
    // The AI-host lease expires automatically if this Live Map tab closes before the queued release can be sent.
    if (state.virtualComMonitorTimer) window.clearInterval(state.virtualComMonitorTimer);
    if (state.virtualComHumanAtcEnabled || state.virtualComSavedAtc) restoreHumanAtcOriginal();
    try { state.virtualComAudioContext?.close?.(); } catch (_) {}
    if (state.pollTimer) window.clearTimeout(state.pollTimer);
    if (state.metarTimer) window.clearInterval(state.metarTimer);
    if (state.radarThemeTimer) window.clearInterval(state.radarThemeTimer);
    if (state.metarController) { try { state.metarController.abort(); } catch (_) {} }
    state.metarRequestToken++;
    stopDataBlocksRenderer();
    cleanupRblTool();
  }, { once: true });

  start().catch(error => {
    console.error('[GeoFS ATC Desk 4.32.0] Startup failed:', error);
    setStatus(`Startup failed: ${clean(error?.message || error)}`, 'error');
  });
})();