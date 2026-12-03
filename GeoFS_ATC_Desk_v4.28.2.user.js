// ==UserScript==
// @name         GeoFS ATC Desk — GeoFS Beta 4.0
// @namespace    https://beta.geo-fs.com/
// @version      4.28.2
// @description  GeoFS Beta 4.0 ATC Desk with integrated AI panel, one-frequency-per-service selection, Director support and more flexible GeoFS runway role-play.
// @match        https://beta.geo-fs.com/pages/map.php*
// @match        https://beta.geo-fs.com/geofs.php*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.top !== window.self) return;
  if (window.__GEOFS_ATC_DESK_V23__ || window.__GEOFS_ATC_DESK_V24__ || window.__GEOFS_ATC_DESK_V25__ || window.__GEOFS_ATC_DESK_V26__ || window.__GEOFS_ATC_DESK_V27__ || window.__GEOFS_ATC_DESK_V28__ || window.__GEOFS_ATC_DESK_V29__ || window.__GEOFS_ATC_DESK_V30__ || window.__GEOFS_ATC_DESK_V31__ || window.__GEOFS_ATC_DESK_V32__ || window.__GEOFS_ATC_DESK_V33__ || window.__GEOFS_ATC_DESK_V34__ || window.__GEOFS_ATC_DESK_V35__ || window.__GEOFS_ATC_DESK_V36__ || window.__GEOFS_ATC_DESK_V37__ || window.__GEOFS_ATC_DESK_V38__ || window.__GEOFS_ATC_DESK_V39__ || window.__GEOFS_ATC_DESK_V40__ || window.__GEOFS_ATC_DESK_V41__ || window.__GEOFS_ATC_DESK_V42__ || window.__GEOFS_ATC_DESK_V43__ || window.__GEOFS_ATC_DESK_V44__ || window.__GEOFS_ATC_DESK_V45__ || window.__GEOFS_ATC_DESK_V46__ || window.__GEOFS_ATC_DESK_V47__ || window.__GEOFS_ATC_DESK_V48__ || window.__GEOFS_ATC_DESK_V49__ || window.__GEOFS_ATC_DESK_V410__ || window.__GEOFS_ATC_DESK_V411__ || window.__GEOFS_ATC_DESK_V412__ || window.__GEOFS_ATC_DESK_V413__ || window.__GEOFS_ATC_DESK_V414__ || window.__GEOFS_ATC_DESK_V415__ || window.__GEOFS_ATC_DESK_V416__ || window.__GEOFS_ATC_DESK_V417__ || window.__GEOFS_ATC_DESK_V418__ || window.__GEOFS_ATC_DESK_V419__ || window.__GEOFS_ATC_DESK_V420__ || window.__GEOFS_ATC_DESK_V421__ || window.__GEOFS_ATC_DESK_V422__ || window.__GEOFS_ATC_DESK_V423__ || window.__GEOFS_ATC_DESK_V424__ || window.__GEOFS_ATC_DESK_V425__ || window.__GEOFS_ATC_DESK_V426__ || window.__GEOFS_ATC_DESK_V4261__ || window.__GEOFS_ATC_DESK_V4262__ || window.__GEOFS_ATC_DESK_V4263__ || window.__GEOFS_ATC_DESK_V4264__ || window.__GEOFS_ATC_DESK_V4265__ || window.__GEOFS_ATC_DESK_V4270__ || window.__GEOFS_ATC_DESK_V4280__ || window.__GEOFS_ATC_DESK_V4281__ || window.__GEOFS_ATC_DESK_V4282__) {
    console.error('[GeoFS ATC Desk 4.28.2] An older or duplicate version (2.3–4.28.1) is still active. Disable older copies in Tampermonkey and fully reload GeoFS.');
    return;
  }
  window.__GEOFS_ATC_DESK_V4261__ = true; // blocks the previous 4.26.1 build
  window.__GEOFS_ATC_DESK_V4263__ = true;
  window.__GEOFS_ATC_DESK_V4264__ = true;
  window.__GEOFS_ATC_DESK_V4265__ = true;
  window.__GEOFS_ATC_DESK_V4270__ = true;
  window.__GEOFS_ATC_DESK_V4280__ = true;
  window.__GEOFS_ATC_DESK_V4281__ = true; // blocks the previous 4.28.1 build
  window.__GEOFS_ATC_DESK_V4282__ = true;
  window.__GEOFS_ATC_DESK_V426__ = true; // blocks the previous 4.26.0 build
  // Tombstones: prevent older builds from running alongside 4.28.1.
  for (const oldVersion of ['V23','V24','V25','V26','V27','V28','V29','V30','V31','V32','V33','V34','V35','V36','V37','V38','V39','V40','V41','V42','V43','V44','V45','V46','V47','V48','V49','V410','V411','V412','V413','V414','V415','V416','V417','V418','V419','V420','V421','V422','V423','V424','V425','V426','V4261','V4262','V4263','V4264','V4265','V4270','V4281']) {
    window[`__GEOFS_ATC_DESK_${oldVersion}__`] = true;
  }

  const VERSION = '4.28.2';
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
  const MAX_CHAT_SEGMENT = 70; // maximum length for each individual GeoFS chat message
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
    aiPilotManualIcao: '',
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