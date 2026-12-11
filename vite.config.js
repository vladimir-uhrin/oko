/**
 * Vite configuration for God's Eye View — a cinematic geospatial app.
 *
 * Registers the dev-server proxy middlewares that bypass CORS and add
 * caching/auth for upstream APIs:
 *   1. OpenSky  — aircraft state vectors (OAuth / Basic / anon)
 *   2. CelesTrak — satellite TLE orbital elements
 *   3. Overpass  — OpenStreetMap road geometry queries
 *   4. GBFS     — bike-share station feeds
 *   5. CCTV     — traffic-camera frames, media streams, and fallback SVG
 *   6. adsb.lol — military aircraft tracking
 *   7. AIS live — AISStream websocket-backed live vessel positions
 *   8. Terrain heights — Re:Earth keyless point-height lookups (ellipsoidal ground)
 *   9. TomTom   — live traffic-flow vector tiles (budget-governed, keyless-degradable)
 *  10. NASA FIRMS — live active-fire detections (VIIRS ×3, trailing 24 h)
 *  11. Military-installation context — bounded, cached OpenStreetMap features
 *  12. Regional briefing — cached place, weather, and recent location-matched news
 *  13. Weather effects — camera-local Open-Meteo observations without news/geocoding overhead
 *  14. Rocket launches — recent Launch Library 2 mission metadata
 *  15. Radio Browser — public-domain station directory and click counting
 *  16. SHMÚ radar — Slovak 5-min precipitation composite (CC BY 4.0, keyless; OKO fork)
 *
 * Also exposes Cesium and Google 3D Tiles API keys to the
 * client via `import.meta.env.*` defines.
 *
 * @module vite.config
 */

import fs from 'node:fs';
import { versionedDeferredCesiumTags } from './scripts/lib/cesiumHtmlTags.mjs';
import { eventLoopWatchPlugin } from './scripts/lib/eventLoopWatch.mjs';
import { iconFontCacheBustPlugin } from './scripts/lib/iconFont.mjs';
import { startupProfilePlugin } from './scripts/lib/startupProfile.mjs';
import { runtimeProfilePlugin } from './scripts/lib/runtimeProfile.mjs';
import { authPlugin } from './src/auth/server/plugin.js';
import { adminPlugin, getAdminRuntime } from './src/admin/server/plugin.js';
import { earthquakeFeedProxy } from './src/data/earthquakeFeedProxy.js';
import { openFlightHistoryWorker } from './src/data/flightHistoryClient.js';
import { HISTORY_PATH_LOOKBACK_S, accuracyStats, createEstimateTracker } from './src/data/flightEstimate.js';
import { adsbdbRouteAnswer, createVrsRouteDb, routeHintFromQuery, vrsRouteAnswer } from './src/data/vrsRoutes.js';
import { whereAmIPlugin } from './src/whereAmIServer.js';
import { safeMiddleware, volbyPlugin, volbyShareService } from './src/data/volbyService.js';
import { createHfdlFeed, HFDL_ATTRIBUTION, HFDL_POS_SRC, HFDL_SOURCE } from './src/data/hfdlPositions.js';
import { parseNatTracks } from './src/data/flightPath.js';
import { createWindGridCache } from './src/data/windAloft.js';
import { KEEPER_HEADER, KEEPER_MIL_INTERVAL_MS, KEEPER_STATE_INTERVAL_MS, createDiskGuard, createHistoryKeeper, keeperOpenSkyIntervalMs } from './src/data/flightHistoryKeeper.js';
import { createStateAircraftService } from './src/data/stateAircraftService.js';
import { createAircraftSearchService } from './src/data/aircraftSearchService.js';
import { createGeocodeService } from './src/data/geocodeService.js';
import { LIMITED as ADSBDB_LIMITED, createAdsbdbGuard } from './src/data/adsbdbGuard.js';
import { createAdsbLolTypeFallback } from './src/data/adsbLolTypeFallback.js';
import { classifyAircraftOwner, sanitizeAircraftOwner } from './src/data/aircraftOwner.js';
import { upstream as upstreamRegistry } from './src/data/upstreamStatus.js';
import { adsbLolBudget } from './src/data/adsbLolBudget.js';
import { createMilitaryFeedService } from './src/data/militaryFeedService.js';
import { createFlightEventsService } from './src/data/flightEventsService.js';
import { createEventCardRenderer } from './src/data/eventCardRender.js';
import { createEventVideoCache, createEventVideoRenderer, createEventVideoStore, videoCodeVersion } from './src/data/eventVideoRender.js';
import { aiTranslatorsConfig, createAiTranslatorsClient } from './src/data/aiTranslatorsClient.js';
import { createVoiceCache, prepareEventVideo } from './scripts/lib/eventVideoPipeline.mjs';
import { resolveServerRole, roleServerOverrides, runsApiPlugins } from './scripts/lib/serverRole.mjs';
import { REGION_FETCHES_PER_WORLD_MAX, mergeWorldAndRegion, openSkyAreaCredits, openSkyRegionForView, openSkyRegionUrl, regionPolicy } from './src/data/openSkyRegion.js';
import {
  AISHUB_MAX_AREA_SQ_DEG,
  AISHUB_USER_AGENT,
  aishubBboxError,
  aishubUpstreamBbox,
  normalizeAishubCollection,
  parseAishubBbox,
} from './src/data/aishubVesselsCore.js';
import {
  SHARE_BODY_MAX_BYTES,
  SHARE_VIDEO_MAX_BYTES,
  canAttachVideo,
  clientKeyFromRequest,
  createShareStore,
  originFromRequest,
  renderSharePage,
  validateSharePayload,
  validateVideoUpload,
} from './src/shareStore.js';
import { convertShareVideo, resolveFfmpegPath, sendVideoFile } from './src/shareVideoServer.js';
import { ACARS_ATTRIBUTION, ACARS_ATTRIBUTION_URL, ACARS_NOISE_LABELS, compactAirframesMessage } from './src/data/acarsMessages.js';
import { parseNetcdf3 } from './src/data/netcdf3.js';
import { METEO_FIELDS, forecastSteps } from './src/data/meteoField.js';
import { rasterizeMeteoField, runIsoOf } from './src/data/meteoRasterize.js';
import { createMeteoPointService } from './src/data/meteoPointService.js';
import { createWeatherWarningsService } from './src/data/weatherWarningsService.js';
import { createShmuStationsService } from './src/data/shmuStationsService.js';
import { createShmuHydroService } from './src/data/shmuHydroService.js';
import { createOperaRadarService } from './src/data/operaRadarService.js';
import { decodeOperaInWorker } from './src/data/operaRadarWorker.js';
import { METEO_MAX_RUN_AGE_H, meteoRunHealth, radarHealth, stationsHealth, warningsHealth } from './src/data/weatherHealth.js';
import {
  GFW_API_BASE as GFW_PRESENCE_API_BASE,
  GFW_DAY_STEP_BACK_MAX,
  GFW_DELAY_HOURS as GFW_PRESENCE_DELAY_HOURS,
  GFW_MODES,
  GFW_PRESENCE_DATASET,
  GFW_SAR_DATASET,
  GFW_SAR_WINDOW_DAYS,
  gfwBboxError,
  gfwBboxPolygon,
  gfwPresenceCacheKey,
  gfwPresenceDateRange,
  gfwPreviousDayRange,
  gfwReportUrl,
  gfwSarDateRange,
  latestGfwCellPerVessel,
  latestGfwSarDetections,
  normalizeGfwPresence,
  parseGfwBbox,
  parseGfwPresenceCsv,
  quantizeGfwBbox,
} from './src/data/gfwPresenceCore.js';
import { zipEntryText } from './src/data/zipEntries.js';
import { acceptableLogoLicense, airlineTitleCandidates, infoboxLogoFile, normalizeLogoName, stripHtml } from './src/data/logoResolve.js';
import {
  ACER_HISTORICAL_URL, FRED_EU_GAS_SERIES, FRED_USD_PER_EUR_SERIES, fredCsvUrl, monthlyEurPerMwh, parseAcerCsv, parseFredCsv,
} from './src/data/gasPrices.js';
import { YAHOO_SYMBOLS, parseYahooChart, yahooChartUrl } from './src/data/oilPrices.js';
import { SITUATION_REGIONS, gdeltDocUrl, mergeNewsItems, normalizeDirectFeed, parseGdeltArticles } from './src/data/situationNews.js';
import { sharedGdeltGate } from './src/data/gdeltGate.js';
import { filterSanctionedNews } from './src/data/sanctionedMedia.js';
import { ARMYINFORM_OPS_FEED, extractReportParagraphs, parseGeneralStaffReport } from './src/data/ukraineReport.js';
import { ukraineEventsProxy } from './src/data/ukraineEventsProxy.js';
import { mideastEventsProxy } from './src/data/mideastEventsProxy.js';
import { reliefTilesProxy } from './src/data/reliefTilesProxy.js';
import { vesselInfoProxy } from './src/data/vesselInfoProxy.js';
import { seaRouteProxy } from './src/data/seaRouteProxy.js';
import { DEEPSTATE_MIRRORS, createDeepStateMirror } from './src/data/deepstateMirror.js';
import { createDeepStateFullMirror } from './src/data/deepstateFullMirror.js';
import { GAS_FLOW_POINTS, buildFlowsPayload, entsogFlowsUrl, flowWindow } from './src/data/gasFlows.js';
import { POWER_FLOW_COUNTRIES, POWER_FLOW_MAX_ATTEMPTS, POWER_FLOW_REQUEST_GAP_MS, buildPowerFlowsPayload, energyChartsCbpfUrl, retryAfterMs } from './src/data/powerFlows.js';
import { POWER_MARKET_ZONES, POWER_MIX_COUNTRY, buildPowerMarketPayload, energyChartsPriceUrl, energyChartsPublicPowerUrl } from './src/data/powerMarket.js';
import { agsiPlan, alsiPlan, buildGiePayload } from './src/data/gasStorage.js';
import { buildImportsPayload, eurostatImportsUrl } from './src/data/gasImports.js';
import { buildLngFleetIndex, buildLngFleetPayload } from './src/data/lngFleet.js';
import { aisStateSections, readAisStateFile, restoreAisState, writeAisStateFile } from './src/data/aisStatePersist.js';
import { createShipServer } from './src/data/shipServer/index.js';
import { planespottersProxy } from './src/data/planespottersProxy.js';
import { AIS_RETAIN_MS, aisFixTime, aisMeasuredTime, acceptsAisFix, isAisPositionMessage, parseAisBounds, selectAisCoverage } from './src/data/aisCoverage.js';
import { answerAisLiveRequest, createAisWorldResponseCache } from './src/data/aisWorldResponseCache.js';
import { promises as fsp } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';
import https from 'node:https';
import tls from 'node:tls';
import { lookup as lookupDns } from 'node:dns/promises';
import { directionToHeading } from './src/data/directionText.js';
import {
  isValidTileCoord as isValidTomTomTile,
  utcDayKey as tomtomUtcDayKey,
  normalizeBudget as normalizeTomTomBudget,
  isOverBudget as isTomTomOverBudget,
} from './src/data/tomtomTiles.js';
import { filterTrailing24h, parseFirmsCsvAsync } from './src/data/firmsCsv.js';
import { collapseGeoDetections, mergeGeoIntoFires } from './src/data/firmsGeo.js';
import { fireNewsQuery, fireNewsCellKey, fireNewsVerdict, nearestPlace, parseBingNewsRss, bingNewsUrl, fireHistoryStats } from './src/data/fireNews.js';
import { createFireHistoryStore, slimFire, FIRE_HISTORY_MAX_DAYS } from './src/data/fireHistoryStore.js';
import { createSentinel3FrpService } from './src/data/sentinel3FrpService.js';
import { FIRE_CELL_DEG, buildFireCells, firesInBbox, parseFireBbox } from './src/data/firmsView.js';
import { parseTrustedList } from './src/data/eventNews.js';
import {
  isLoopbackAddress,
  resolveClientIp,
  positiveIntEnv,
  createDailyBudget,
  exceedsFileCap,
} from './src/serverGuards.js';
import zlib from 'node:zlib';
import {
  normalizeOdimComposite,
  odimTimestampIso,
  renderZmax,
} from './src/data/shmuRadarGrid.js';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { defineConfig, loadEnv } from 'vite';
import cesium from 'vite-plugin-cesium';
import { normalizeRadioCountryInput } from './src/data/radioCountry.js';
import {
  normalizeRegionalArticles,
  normalizeRegionalPlace,
  normalizeRegionalWeather,
} from './src/data/regionalBrief.js';
import { normalizeAdsbLolPointResponse } from './src/data/adsbLolFallback.js';
import { createAisStreamAdapter, isRecognizedAisEnvelope } from './src/data/aisStreamAdapter.js';
import {
  aisDimensionsMeters,
  aisDraughtMeters,
  aisEtaLabel,
  aisNavStatusCode,
  aisPositionUsable,
  aisRateOfTurnDegPerMin,
  aisTrackSampleDecision,
  mergeAisKinematics,
  mergeAisStaticFields,
  shouldPruneAisCache,
} from './src/data/aisIngest.js';
import { parseSilenceTimeoutEnv } from './src/data/aisWatchdog.js';
import { mergeTerrainAvailability, parseTerrainTilePath, SK_TERRAIN_UPSTREAM_URL } from './src/data/skTerrain.js';
import { formatMb, pruneUpstreamCache, upstreamCacheLimits } from './scripts/lib/skTerrainUpstreamCache.mjs';
import {
  fetchTerrainChunkWithRetry,
  parseTerrainPoints,
  resolveTerrainHeightRequest,
  terrainPointKey,
  validTerrainResult,
} from './src/data/terrainHeightsProxy.js';
import { VOICE_MODELS, isKnownVoiceTier, resolveVoiceModel } from './src/voice/voiceCost.js';

/** Resolve __dirname for ESM context. */
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// OpenSky OAuth2 token + response cache state
// ---------------------------------------------------------------------------
/** @type {string|null} Current OAuth2 bearer token. */
let _openskyToken = null;
/** @type {number} Epoch-ms when the current token expires. */
let _openskyTokenExpiry = 0;
/** @type {Promise<string|null>|null} In-flight token refresh promise (coalesces concurrent callers). */
let _openskyTokenPromise = null;
/** Udalosti pod účtom vlastníka (2026-10-03): kontrola z authPlugin, nastaví sa v configu. */
let _eventsOwnerCheck = null;
/** Hlas (OpenAI Realtime) len pre prihlásených (2026-10-05) — nastaví defineConfig z authPlugin; null = nikto. */
let _voiceUserCheck = null;
/** Testy: kontrola prihláseného bez celej služby účtov. */
export function _setVoiceUserCheckForTest(check) { _voiceUserCheck = check; }
/** Trasa podľa volacieho znaku z adsbdb proxy (jej cache) — nastaví adsbdbProxy. */
let _adsbdbRouteLookup = null;
/**
 * Odhadovaná poloha lietadiel bez signálu (2026-10-04, src/data/flightEstimate.js): kŕmi ho LEN
 * čerstvý svetový snímok OpenSky (nie výrez okolo kamery, nie regionálna záloha), do histórie nejde.
 */
/** Úložisko histórie pre naplnenie odhadov po štarte (nastaví flightHistoryProxy). */
let _historyStoreForEstimates = null;
const _estimatesSeed = { done: false, running: false, attempts: 0, snapshots: 0 };
/**
 * Naplň odhady z Histórie letov (posledné polohy za 14 h) — po hodinových kúskoch, aby sa medzi ne
 * zmestili iné dopyty na vlákno databázy (celé okno naraz ~7 s by blokovalo kontrolu otvorenia
 * a zhodilo vlákno). Až od druhého svetového snímku (po reštarte sa databáza otvára pomaly),
 * pri chybe znova pri ďalšom snímku, najviac 5 pokusov.
 */
async function seedEstimatesFromHistory() {
  const st = _estimatesSeed;
  if (st.done || st.running || st.attempts >= 5 || !_historyStoreForEstimates) return;
  st.snapshots += 1;
  if (st.snapshots < 2) return;
  // Trasy VRS sa po štarte načítavajú vo vlákne (2026-10-16) — plnenie počká na ďalší snímok, aby odhady
  // dostali cieľ hneď (bez neho idú do radu na adsbdb a pri plnom rade by sa staršie zahodili).
  if (_vrsRoutes?.pending()) return;
  const store = _historyStoreForEstimates();
  if (!store || store.closed) return;
  st.running = true;
  st.attempts += 1;
  try {
    await store.ready;
    const nowS = Math.floor(Date.now() / 1000);
    const seen = new Set();
    let found = 0;
    let seeded = 0;
    for (let h = 0; h < 14; h += 1) {
      const untilS = nowS - 120 - h * 3600;
      const ends = await store.lastAirborneFixes({ sinceS: untilS - 3600, untilS });
      const airborne = [];
      for (const fix of ends) {
        if (seen.has(fix.hex)) continue; // novší let toho istého lietadla už bol (aj pristátie)
        seen.add(fix.hex);
        if (!fix.onGround) airborne.push(fix);
      }
      found += airborne.length;
      seeded += _estimateTracker.seed(airborne);
    }
    st.done = true;
    console.log(`[estimates] seeded ${seeded} of ${found} airborne flight ends from history (attempt ${st.attempts})`);
    applyHfdlBuffer('po naplnení z Histórie');
  } catch (error) {
    console.warn(`[estimates] seed failed (attempt ${st.attempts}):`, error?.message || error);
  } finally {
    st.running = false;
  }
}
/** Rez meteo poľa z meteo proxy (jej cache) — nastaví meteoProxy. */
let _meteoGetSlice = null;
/**
 * Vietor vo výške letu pre odhady (2026-10-05, src/data/windAloft.js): mriežky GFS z meteo proxy,
 * dekódované raz za krok predpovede (sharp). Bez proxy alebo bez sharp odhad letí poslednou rýchlosťou.
 */
const _windGrids = createWindGridCache({
  getSlice: (fieldId, iso) => (_meteoGetSlice ? _meteoGetSlice(fieldId, iso) : Promise.reject(new Error('meteo proxy not ready'))),
  decodePng: async (png) => {
    const sharp = (await import('sharp')).default;
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  },
});
/**
 * Severoatlantické trate (NAT OTS) z FAA — verejný JSON, dielo vlády USA (2026-10-05). Raz za 30 min,
 * posledná dobrá kópia na disku; bez nich odhad letí po kružnici.
 */
const NAT_URL = 'https://nms.aim.faa.gov/datanat/nat.json';
const ESTIMATES_DIR = path.join(__dirname, '.gev-cache', 'estimates');
let _natTracks = [];
let _natFetchedAt = 0;
async function refreshNatTracks() {
  if (Date.now() - _natFetchedAt < 30 * 60_000) return;
  _natFetchedAt = Date.now();
  const diskFile = path.join(ESTIMATES_DIR, 'nat.json');
  try {
    const res = await fetch(NAT_URL, { headers: { 'User-Agent': 'OKO okolive.sk (flight estimates)', Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const tracks = parseNatTracks(JSON.parse(text));
    if (!tracks.length) throw new Error('no tracks');
    _natTracks = tracks;
    await fsp.mkdir(ESTIMATES_DIR, { recursive: true });
    await fsp.writeFile(diskFile, text);
  } catch (error) {
    if (!_natTracks.length) {
      try { _natTracks = parseNatTracks(JSON.parse(await fsp.readFile(diskFile, 'utf8'))); } catch { /* nič na disku */ }
    }
    console.warn('[estimates] NAT tracks:', error?.message || error, `(using ${_natTracks.length} cached)`);
  }
}
/**
 * Presnosť odhadov (2026-10-05): pri návrate signálu chyba odhadu a jednoduchého odhadu (bez vetra
 * a tratí). V pamäti posledných 20 000, na disku JSONL (prežije reštart a vydanie).
 */
const ACCURACY_FILE = path.join(ESTIMATES_DIR, 'accuracy.jsonl');
const _accuracySamples = [];
let _accuracyLoaded = false;
let _calibrationCache = { at: 0, value: null };
function loadAccuracyOnce() {
  if (_accuracyLoaded) return;
  _accuracyLoaded = true;
  try {
    const lines = fs.readFileSync(ACCURACY_FILE, 'utf8').trim().split('\n').slice(-20_000);
    for (const line of lines) { try { _accuracySamples.push(JSON.parse(line)); } catch { /* poškodený riadok */ } }
  } catch { /* prvé spustenie */ }
}
function recordAccuracy(sample) {
  loadAccuracyOnce();
  _accuracySamples.push(sample);
  if (_accuracySamples.length > 20_000) _accuracySamples.splice(0, _accuracySamples.length - 20_000);
  // QA inštancia zdieľa .gev-cache so službou oko-api (2026-10-11) — na disk zapisuje len služba.
  if (String(process.env.ESTIMATES_ACCURACY_WRITE || 'on').toLowerCase() === 'off') return;
  fsp.mkdir(ESTIMATES_DIR, { recursive: true }).then(() => fsp.appendFile(ACCURACY_FILE, JSON.stringify(sample) + '\n')).catch(() => {});
}
/** Posledných 7 dní meraní → pásma (kalibrácia kruhu neistoty pre klienta), obnova raz za 5 min. */
function estimateCalibration() {
  loadAccuracyOnce();
  if (Date.now() - _calibrationCache.at < 5 * 60_000 && _calibrationCache.value) return _calibrationCache.value;
  const since = Date.now() / 1000 - 7 * 86400;
  const stats = accuracyStats(_accuracySamples.filter((x) => x.t >= since));
  _calibrationCache = {
    at: Date.now(),
    value: stats.map((b) => ({
      maxMin: Number.isFinite(b.maxMin) ? b.maxMin : null, n: b.n, p80Km: b.p80Km,
      // Kruh podľa spôsobu odhadu (2026-10-12, calibratedUncertaintyKm).
      byMethod: Object.fromEntries(Object.entries(b.byMethod || {}).map(([m, v]) => [m, { n: v.n, p80Km: v.p80Km }])),
    })),
  };
  return _calibrationCache.value;
}
/**
 * Trasy podľa volacieho znaku z VRS standing-data (2026-10-12, src/data/vrsRoutes.js, CC0): stiahne sa raz
 * denne (~6 MB), cieľ odhadu sa nájde lokálne — adsbdb (2 dopyty/min na pozadí) ostáva záloha.
 */
let _vrsRoutes = null;
const _estimateTracker = createEstimateTracker({
  lookupRoute: (cs) => (_adsbdbRouteLookup ? _adsbdbRouteLookup(cs) : Promise.resolve(null)),
  localRoute: (cs, fix) => (_vrsRoutes ? _vrsRoutes.lookup(cs, fix) : null),
  // Trasa predchádzajúceho letu s rovnakým volacím znakom z vlastnej Histórie (2026-10-14): odhad letí
  // po nej namiesto po kružnici (spätný test: +60 min medián 51 km namiesto 81 km). Bez Histórie nič.
  historyRoute: async (cs, fix, dest) => {
    const store = _historyStoreForEstimates ? _historyStoreForEstimates() : null;
    if (!store || store.closed || !cs) return null;
    await store.ready;
    const beforeS = Math.floor(fix.tMs / 1000) - 3600;
    return store.previousRoute(cs, { beforeS, sinceS: beforeS - HISTORY_PATH_LOOKBACK_S, endLat: dest.lat, endLon: dest.lon });
  },
  natTracks: () => { void refreshNatTracks(); return _natTracks; },
  windSamplerFor: (altitudeM) => _windGrids.samplerFor(altitudeM),
  onAccuracy: recordAccuracy,
});
/** HFDL polohy (2026-10-11, src/data/hfdlPositions.js) — sťahovač, posledná dávka, posledné preukotvené polohy. */
let _hfdlFeed = null;
let _hfdlLastBatch = null;
const _hfdlRecent = [];
/**
 * Zásobník HFDL polôh za posledných 6 h (2026-10-11, QA: prvý prieskum stiahol 12 dávok skôr, než
 * existoval jediný odhad — všetko by prepadlo). Prikladá sa znova pri každej dávke a po naplnení odhadov.
 */
let _hfdlBuffer = [];
const HFDL_BUFFER_MS = 6 * 3600_000;
/** Zápis do Histórie (nastaví flightHistoryProxy); bez neho len preukotvenie odhadov. */
let _hfdlRecordHistory = async () => 0;
function bufferHfdlFixes(fixes) {
  const cutoff = Date.now() - HFDL_BUFFER_MS;
  _hfdlBuffer = _hfdlBuffer.concat(fixes).filter((f) => f.tMs >= cutoff);
}
function noteHfdlApplied(applied) {
  for (const a of applied) _hfdlRecent.push({ hex: a.hex, cs: a.cs, tMs: a.fix.tMs, lat: a.fix.lat, lon: a.fix.lon, via: a.fix.via });
  if (_hfdlRecent.length > 500) _hfdlRecent.splice(0, _hfdlRecent.length - 500);
}
/** Po naplnení odhadov (História / ESTIMATES_SEED_URL) prilož polohy, ktoré už sú v zásobníku. */
function applyHfdlBuffer(reason) {
  if (!_hfdlBuffer.length) return 0;
  const r = _estimateTracker.applyExternalFixes(_hfdlBuffer);
  noteHfdlApplied(r.applied);
  void _hfdlRecordHistory(r.applied).then((n) => {
    if (r.applied.length) console.log(`[hfdl] ${reason}: preukotvených ${r.applied.length} zo zásobníka ${_hfdlBuffer.length}, do histórie ${n}`);
  });
  return r.applied.length;
}
/**
 * QA/skúšobná inštancia bez Histórie (2026-10-11): odhady sa dajú naplniť zo zoznamu iného servera
 * (ESTIMATES_SEED_URL, napr. https://okolive.sk/api/flights/estimated) — aj s cieľmi letov, bez dopytov
 * na adsbdb. Raz po štarte; na produkcii nenastavené (tam plní História, seedEstimatesFromHistory).
 */
let _estimatesUrlSeeded = false;
async function seedEstimatesFromUrl() {
  const url = String(process.env.ESTIMATES_SEED_URL || '').trim();
  if (!url || _estimatesUrlSeeded) return;
  _estimatesUrlSeeded = true;
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'OKO QA (estimates seed)' }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const added = _estimateTracker.seed(Array.isArray(data?.flights) ? data.flights : []);
    console.log(`[estimates] seeded ${added} from ${url}`);
    applyHfdlBuffer('po naplnení z URL');
  } catch (error) {
    console.warn('[estimates] seed from URL failed:', error?.message || error);
  }
}
/** @type {string|null} Cached upstream response body (JSON text). */
let _openskyCacheBody = null;
/** @type {number} HTTP status of the cached response. */
let _openskyCacheStatus = 0;
/** @type {number} Epoch-ms when the response was cached. */
let _openskyCacheTime = 0;
/** @type {{requestedMode:string,usedMode:string,reason:string}|null} Auth metadata for the cached response. */
let _openskyCacheMeta = null;
/** @type {number|null} Source snapshot epoch from the cached OpenSky body. */
let _openskyCacheSourceEpochMs = null;
/** TTL for the OpenSky response cache (ms). */
const OPENSKY_CACHE_MS = 9000;
// --- OpenSky credit governor (field-test fix 2026-07-06) -------------------
// The global /states/all this proxy fetches costs 4 CREDITS per call against
// OpenSky's ~4000/day authenticated budget — a day with the app open burned
// the whole quota in ~8h and the layer then hard-died until the daily reset
// ("rate limited for 48h" owner report; auth itself was fine). Three levers:
//  1. Adaptive TTL: OpenSky returns X-Rate-Limit-Remaining on success; as the
//     budget thins, the proxy stretches its cache TTL so a full day of
//     continuous use never exhausts it.
//  2. 429 cooldown: honor X-Rate-Limit-Retry-After-Seconds — no upstream
//     attempts until it passes (bounded 30 s … 30 min).
//  3. Serve-stale: while rate-limited/cooling, serve the last-good body (200 +
//     X-OpenSky-Stale) so the layer keeps rendering instead of dying.
/** @type {number} Current adaptive TTL (ms) — starts at the base cache TTL. */
let _openskyTtlMs = OPENSKY_CACHE_MS;
/** @type {number} Epoch-ms before which no upstream fetch is attempted. */
let _openskyCooldownUntil = 0;
/**
 * Posledný známy zostatok denných kreditov OpenSky (X-Rate-Limit-Remaining;
 * 0 po 429). Číta ho strážca histórie letov (flightHistoryKeeper.js), aby
 * nebral kredity živej mape návštevníkov. null = zatiaľ neznámy.
 * @type {number|null}
 */
let _openskyRemainingCredits = null;
/**
 * Pripnutý regionálny režim po 429 (flap damper, 2026-09-02). Bez neho na
 * vyčerpaných kreditoch systém osciloval: globálny snapshot (11k+ strojov) →
 * 429 → cooldown → cache zostarne → regionálna náhrada → cooldown vyprší →
 * jeden globálny úspech → ďalší 429 — a klientská flotila pri KAŽDOM
 * prepnutí prežula ~11k pridaní/evikcií, počas ktorých z obrazovky mizli aj
 * lietadlá priamo vo výreze (nahlásené používateľom ako zmiznuté
 * zameriavače). Počas celého okna sa globál NEskúša a vrstva sedí stabilne
 * na poctivo označenej náhrade (NÁHRADA chip); po vypršaní jeden globálny
 * pokus buď drží (kredity sa zotavili), alebo 429 okno obnoví.
 */
export const OPENSKY_CONSTRAINED_REGIME_MS = 15 * 60_000;
/** @type {number} Epoch-ms konca pripnutého regionálneho režimu. */
let _openskyConstrainedUntil = 0;
/**
 * Picks the cache TTL from the remaining daily credit budget.
 * Client polls every 30 s, so tiers ≤30 s cost the same 480 credits/h; the
 * later tiers stretch the day: >2400 → ~3 h of full freshness, then 30 s
 * (~2.5 h), 90 s (~5 h), 300 s (~8 h) ≈ 18+ h of continuous use per day.
 * @param {number} remaining - X-Rate-Limit-Remaining header value.
 * @returns {number} TTL in ms.
 */
function openskyAdaptiveTtlMs(remaining) {
  if (!Number.isFinite(remaining)) return OPENSKY_CACHE_MS;
  if (remaining > 2400) return OPENSKY_CACHE_MS;
  if (remaining > 1200) return 30_000;
  if (remaining > 400) return 90_000;
  return 300_000;
}
// --- Výrez pri priblížení (2026-09-30, src/data/openSkyRegion.js) ------------
// Priblížený pohľad dostane čerstvý výrez za 1 kredit + zvyšok sveta z posledného
// celosvetového snímku (najviac 60 s starého). Celý svet sa pre neho berie najviac
// raz za minútu namiesto pri každom dopyte po 9 s cache.
/** @type {Map<string, {fetchedAt:number, body:string, parsed:{time:number, states:Array}, mergedFor:number, mergedBody:string|null}>} */
const _openskyRegionCache = new Map();
/** Jeden dopyt na výrez naraz (viac návštevníkov v tom istom okolí). */
const _openskyRegionInFlight = new Map();
const OPENSKY_REGION_CACHE_MAX = 40;
/** Výrezy stiahnuté od posledného celosvetového snímku (strop REGION_FETCHES_PER_WORLD_MAX). */
let _openskyRegionFetchesSinceWorld = 0;
/** Rozparsovaný celosvetový snímok na spájanie s výrezmi — parsuje sa raz na snímok. */
let _openskyWorldParsed = null;
/** Dopyty na OpenSky od štartu servera a odhad minutých kreditov (lokálny /api/history/status). */
const _openskyUpstreamStats = { since: Date.now(), world: 0, region: 0, credits: 0 };
/** @type {boolean} Guards duplicate auth-failure warnings in logs. */
let _openskyAuthWarned = false;
/** @type {boolean} Guards duplicate invalid-auth-mode warnings. */
let _openskyAuthModeWarned = false;
/** Default auth mode when OPENSKY_AUTH_MODE env is unset. */
const OPENSKY_AUTH_MODE_DEFAULT = 'oauth';
/** Set of valid OPENSKY_AUTH_MODE values. */
const OPENSKY_AUTH_MODE_SET = new Set(['basic', 'oauth', 'auto', 'anon']);
/** Regional civilian fallback cache, keyed by a coarse 0.25° view anchor. */
const _adsbLolPointCache = new Map();
/** Per-anchor single-flight map for concurrent regional fallback requests. */
const _adsbLolPointInFlight = new Map();
const ADSBLOL_POINT_CACHE_MS = 12000;
const ADSBLOL_POINT_CACHE_MAX = 80;
const ADSBLOL_POINT_RADIUS_NM = 250;
const ADSBLOL_POINT_MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
// A 200 response can still contain an old OpenSky snapshot. Past this point
// the viewport-scoped adsb.lol source is more honest and keeps local motion
// current instead of coasting a stale worldwide frame indefinitely.
const OPENSKY_SOURCE_STALE_MS = 120_000;
// ---------------------------------------------------------------------------
// Overpass API proxy constants and cache state
// ---------------------------------------------------------------------------
/** Ordered list of Overpass API mirrors; tried sequentially on failure/rate-limit. */
const OVERPASS_UPSTREAMS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
  // Community full-planet instance (privateforge nonprofit) — added 2026-07-30
  // when all three mirrors above refused this IP (likely a dev-traffic rate
  // ban; refused connections fail in ms, so healthy mirrors above still win).
  // Verified: planet coverage (Texas query), CORS *, ~5-20 s cold latency.
  'https://overpass.private.coffee/api/interpreter',
];
/**
 * TTL for FRESH cached Overpass responses (ms). Road geometry is static for
 * months — the original 45 s TTL forced a public-mirror round-trip on nearly
 * every viewport revisit and left nothing to serve when the mirrors 502
 * (field-test 2026-07-17: all three mirrors down during US morning peak =
 * "traffic takes forever to load"). 24 h in memory; the disk layer below
 * keeps 7 days and also survives dev-server restarts.
 */
const OVERPASS_CACHE_MS = 86_400_000;
/** Disk-cache TTL for Overpass responses (ms) — 7 days. */
const OVERPASS_DISK_TTL_MS = 7 * 86_400_000;
/**
 * Disk-cache TTL for BOUNDARY-class queries (is_in / admin-relation pivots) — 30
 * days. Admin boundaries change ≈never, and their pivots are the most expensive
 * queries the app issues (multi-MB coastline geometry, 10–25 s on public mirrors —
 * field test 2026-07-23: outline latency + the Sicily miss). Keeping them a month
 * means each boundary is fetched roughly once per machine, ever.
 */
const OVERPASS_BOUNDARY_DISK_TTL_MS = 30 * 86_400_000;
/** Disk-cache directory for Overpass responses. */
const OVERPASS_DISK_DIR = path.join(process.cwd(), '.gev-cache', 'overpass');
/** Per-upstream fetch timeout (ms). */
const OVERPASS_TIMEOUT_MS = 22000;
/** Max entries in the Overpass response cache (LRU-like, oldest evicted first). */
const OVERPASS_CACHE_MAX_ENTRIES = 120;
/** @type {Map<string,{status:number,body:string,contentType:string,endpoint:string,cachedAt:number}>} */
const _overpassCache = new Map();
/** @type {Map<string,Promise>} In-flight Overpass requests keyed by normalized query body. */
const _overpassInFlight = new Map();

/**
 * Whether a normalized Overpass query is BOUNDARY-class (admin `is_in` lookups
 * and area→relation pivots) — the static, expensive geometry that earns the
 * 30-day disk TTL. The enclosing-compound sweep and road fetches keep the
 * default TTL. Exported for tests.
 */
export function isOverpassBoundaryQuery(cacheKey) {
  return /is_in\s*\(|\bpivot\b/i.test(String(cacheKey || ''));
}

/** Disk TTL for a query: boundary geometry keeps for a month, the rest 7 days. */
function overpassDiskTtlMs(cacheKey) {
  return isOverpassBoundaryQuery(cacheKey) ? OVERPASS_BOUNDARY_DISK_TTL_MS : OVERPASS_DISK_TTL_MS;
}

/** Iterative Douglas-Peucker on [{lat,lon},...] (planar-degree approx — fine at
 *  the ~44 m tolerance used here). Endpoints always kept. */
function douglasPeucker(points, toleranceDeg) {
  const n = points.length;
  if (n <= 2) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const ax = points[a].lon;
    const ay = points[a].lat;
    const vx = points[b].lon - ax;
    const vy = points[b].lat - ay;
    const c2 = vx * vx + vy * vy;
    let worst = -1;
    let worstDist = toleranceDeg;
    for (let i = a + 1; i < b; i++) {
      const wx = points[i].lon - ax;
      const wy = points[i].lat - ay;
      let d;
      if (c2 === 0) {
        d = Math.hypot(wx, wy);
      } else {
        const t = Math.max(0, Math.min(1, (vx * wx + vy * wy) / c2));
        d = Math.hypot(wx - t * vx, wy - t * vy);
      }
      if (d > worstDist) {
        worstDist = d;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
}

/** Simplify one element's geometry array in place if it is big enough. */
function simplifyElementGeometry(el, minPoints, toleranceDeg) {
  if (Array.isArray(el?.geometry) && el.geometry.length >= minPoints) {
    el.geometry = douglasPeucker(el.geometry, toleranceDeg);
  }
  if (Array.isArray(el?.members)) {
    for (const member of el.members) {
      if (Array.isArray(member?.geometry) && member.geometry.length >= minPoints) {
        member.geometry = douglasPeucker(member.geometry, toleranceDeg);
      }
    }
  }
}

/**
 * Server-side geometry simplification for large Overpass `out geom` payloads.
 * Region/state boundary pivots return multi-MB coastline rings whose fidelity
 * nothing downstream needs (the client re-simplifies for draw); decimating them
 * HERE shrinks the disk cache, the wire, and client parse time — and is what
 * makes the raised read cap safe. Anything unparseable or below the thresholds
 * passes through byte-identical. Exported for tests (opts override thresholds).
 *
 * @param {string} bodyText - Raw upstream JSON body.
 * @returns {string} Possibly-simplified JSON body.
 */
export function simplifyOverpassPayloadBody(bodyText, opts = {}) {
  const minBytes = opts.minBytes ?? OVERPASS_SIMPLIFY_MIN_BYTES;
  const minPoints = opts.minPoints ?? OVERPASS_SIMPLIFY_MIN_POINTS;
  const toleranceDeg = opts.toleranceDeg ?? OVERPASS_SIMPLIFY_TOLERANCE_DEG;
  if (typeof bodyText !== 'string' || bodyText.length < minBytes) return bodyText;
  let data;
  try {
    data = JSON.parse(bodyText);
  } catch {
    return bodyText;
  }
  if (!Array.isArray(data?.elements)) return bodyText;
  for (const el of data.elements) simplifyElementGeometry(el, minPoints, toleranceDeg);
  try {
    return JSON.stringify(data);
  } catch {
    return bodyText;
  }
}

/** Normalized Overpass query -> stable disk-cache file path. */
function overpassDiskPath(cacheKey) {
  return path.join(OVERPASS_DISK_DIR, `${createHash('sha1').update(cacheKey).digest('hex')}.json`);
}

/**
 * Read a disk-cached Overpass payload. maxAgeMs Infinity = any age (the
 * serve-stale path when every mirror is down).
 * @returns {Promise<?Object>} Payload with cachedAt, or null.
 */
async function readOverpassDisk(cacheKey, maxAgeMs) {
  try {
    const raw = await fsp.readFile(overpassDiskPath(cacheKey), 'utf8');
    const payload = JSON.parse(raw);
    if (!payload || typeof payload.body !== 'string' || !Number.isFinite(payload.cachedAt)) return null;
    if (Date.now() - payload.cachedAt > maxAgeMs) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Fire-and-forget disk write for a successful Overpass payload. */
function writeOverpassDisk(cacheKey, payload) {
  fsp.mkdir(OVERPASS_DISK_DIR, { recursive: true })
    .then(() => fsp.writeFile(overpassDiskPath(cacheKey), JSON.stringify(payload)))
    .catch((err) => console.warn('[Overpass Proxy] disk cache write failed:', err?.message || err));
}

/**
 * Resolve every cache/coalescing layer before admitting a request to the local
 * upstream rate limiter. The injected limiter callback is invoked exactly once
 * for a complete cache miss and never for memory, in-flight, or disk hits.
 * Exported so the admission ordering can be tested without a Vite server.
 *
 * @param {object} options
 * @param {string} options.cacheKey
 * @param {Map<string, object>} options.memoryCache
 * @param {Map<string, Promise<object>>} options.inFlight
 * @param {()=>Promise<object|null>} options.readDisk
 * @param {()=>boolean} options.allowUpstream
 * @param {number} [options.now]
 * @param {number} [options.cacheMs]
 * @returns {Promise<{source:'HIT'|'INFLIGHT'|'DISK'|'UPSTREAM'|'RATE_LIMITED', payload:object|null}>}
 */
export async function resolveOverpassPreflight({
  cacheKey,
  memoryCache,
  inFlight,
  readDisk,
  allowUpstream,
  now = Date.now(),
  cacheMs = OVERPASS_CACHE_MS,
}) {
  const cached = memoryCache.get(cacheKey);
  if (cached && now - cached.cachedAt <= cacheMs) return { source: 'HIT', payload: cached };

  const pending = inFlight.get(cacheKey);
  if (pending) return { source: 'INFLIGHT', payload: await pending };

  const disk = await readDisk();
  if (disk) return { source: 'DISK', payload: disk };

  return allowUpstream()
    ? { source: 'UPSTREAM', payload: null }
    : { source: 'RATE_LIMITED', payload: null };
}
/** OSM routing (FOSSGIS OSRM) cache: profile|coords -> { payload, cachedAt }. */
const ROUTE_CACHE_MS = 600000;
const _routeCache = new Map();

// --- Abuse guards shared by the Overpass + route proxies --------------------
/** Max accepted POST body for the Overpass proxy (Overpass QL queries are tiny). */
const OVERPASS_MAX_BODY_BYTES = 24 * 1024; // 24 KB
/**
 * Hard cap on a single Overpass upstream response we will buffer into memory.
 * 32 MB (was 12 MB): a dense island/state admin boundary at full `out geom`
 * fidelity — Sicilia's Mediterranean coastline — can exceed 12 MB, and clipping
 * it read as a permanent "transient" failure (field test 2026-07-23, Sicily
 * never traced). The buffered payload is SIMPLIFIED server-side before it is
 * cached or sent (simplifyOverpassPayloadBody), so the raised cap does not
 * raise what clients receive or what the disk stores.
 */
const OVERPASS_MAX_RESPONSE_BYTES = 32 * 1024 * 1024; // 32 MB
/** Only payloads at least this large go through geometry simplification. */
const OVERPASS_SIMPLIFY_MIN_BYTES = 1_500_000;
/** Only per-element geometry arrays with at least this many points are simplified. */
const OVERPASS_SIMPLIFY_MIN_POINTS = 1200;
/**
 * Douglas-Peucker tolerance (degrees, ≈44 m of latitude). Region/state boundary
 * rings are drawn at regional camera scale and the client simplifies again for
 * draw, so ~44 m fidelity is invisible; building footprints never reach the
 * point threshold above and pass through untouched.
 */
const OVERPASS_SIMPLIFY_TOLERANCE_DEG = 0.0004;
/** Max concurrent in-flight upstream Overpass fetches across all distinct queries. */
const OVERPASS_MAX_CONCURRENT = 6;
let _overpassConcurrent = 0;
/** Hard cap on the OSRM route response we will buffer. */
const ROUTE_MAX_RESPONSE_BYTES = 8 * 1024 * 1024; // 8 MB
/** Reject routes whose straight-line spans are obviously abusive (km). */
const ROUTE_MAX_LEG_KM = 600;
const ROUTE_MAX_TOTAL_KM = 2500;

/**
 * Minimal fixed-window per-key rate limiter for the dev proxies. Not a hard
 * security boundary (dev-only), just a backstop so a runaway client can't hammer
 * the public Overpass / OSRM mirrors or exhaust this process.
 */
const RATE_LIMITER_MAX_KEYS = 2000;
function makeRateLimiter({ windowMs, max, globalMax }) {
  const hits = new Map(); // key -> number[] (timestamps within window)
  let globalTimes = []; // all hits in window, for the global backstop
  return function allow(key) {
    const now = Date.now();
    globalTimes = globalTimes.filter((t) => now - t < windowMs);
    if (globalMax && globalTimes.length >= globalMax) return false; // global backstop
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(now);
    hits.set(key, recent);
    globalTimes.push(now);
    // Hard key cap so a key-rotating caller can't grow the map without bound.
    if (hits.size > RATE_LIMITER_MAX_KEYS) {
      const oldest = hits.keys().next().value;
      if (oldest !== undefined) hits.delete(oldest);
    }
    if (hits.size > 256) {
      for (const [k, v] of hits) {
        if (!v.length || now - v[v.length - 1] > windowMs) hits.delete(k);
      }
    }
    return true;
  };
}
const _overpassRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 90, globalMax: 300 });
const _militaryInstallationsRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 90, globalMax: 300 });
const _routeRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 60, globalMax: 200 });

/**
 * Per-IP rate limiter for the cost-bearing API proxies (OpenAI / Google).
 * When the env var is unset, `0`, or non-numeric, `defaultMax` applies; with
 * `defaultMax` 0 (Google) the limiter stays OFF (`null`, a runtime no-op).
 * A positive integer N enables a fixed 60s window of N requests/IP (built
 * lazily once, then reused so its per-IP window state persists across
 * requests). The global backstop is a generous multiple of the per-IP cap so
 * a single host can't starve the rest.
 *
 * @param {string|undefined} envValue - Raw env value (requests/min/IP).
 * @param {number} [defaultMax=0] - Cap when the env is unset; 0 = unlimited.
 * @returns {((key:string)=>boolean)|null} An `allow(key)` fn, or null when unlimited.
 */
function makeOptInRateLimiter(envValue, defaultMax = 0) {
  const max = positiveIntEnv(envValue, defaultMax);
  if (!max) return null; // no env and no default -> unlimited
  return makeRateLimiter({ windowMs: 60_000, max, globalMax: max * 20 });
}
/**
 * Default per-IP cap for the OpenAI endpoints (owner's choice 2026-10-03): the
 * HUD asks every 15 s (4/min per tab), so 10/min leaves room for a second tab
 * and a few voice reconnects. Override with GEV_RATELIMIT_OPENAI_PER_MIN.
 */
const OPENAI_RATELIMIT_PER_MIN_DEFAULT = 10;
/** Daily cap on minted Realtime voice sessions (OPENAI_REALTIME_DAILY_SESSION_BUDGET). */
const OPENAI_REALTIME_DAILY_SESSION_BUDGET_DEFAULT = 50;
/** Daily cap on HUD AI summaries (OPENAI_HUD_SUMMARY_DAILY_BUDGET). */
const OPENAI_HUD_SUMMARY_DAILY_BUDGET_DEFAULT = 5000;
// Built LAZILY on first request, NOT at module load: `.env` values are applied to process.env later
// (the plugin config hook calls loadEnv → process.env, AFTER this module is imported), so reading
// process.env here at import time would always see them unset and silently stay unlimited even when
// configured via .env. Building on first request (like the OPENAI_API_KEY reads) sees the loaded env;
// the result is cached so the limiter's per-IP window state persists. `null` = unlimited (default).
let _openAiRateLimiter; // undefined = not built yet; null = unlimited; fn = active limiter
let _googleRateLimiter;
/** OpenAI cost endpoints (realtime/token + hud-summary). Default 10/min/IP. */
function openAiRateLimiter() {
  if (_openAiRateLimiter === undefined) {
    _openAiRateLimiter = makeOptInRateLimiter(process.env.GEV_RATELIMIT_OPENAI_PER_MIN, OPENAI_RATELIMIT_PER_MIN_DEFAULT);
  }
  return _openAiRateLimiter;
}
/** Google cost endpoint (nearby-places). Null = unlimited (default). */
function googleRateLimiter() {
  if (_googleRateLimiter === undefined) _googleRateLimiter = makeOptInRateLimiter(process.env.GEV_RATELIMIT_GOOGLE_PER_MIN);
  return _googleRateLimiter;
}

/**
 * Apply an opt-in limiter to a request, writing a 429 when over the cap.
 * When `limiter` is null (unlimited, the default) this is a no-op returning
 * `true`, so the handler proceeds exactly as before.
 *
 * @param {((key:string)=>boolean)|null} limiter
 * @param {import('http').IncomingMessage} req
 * @param {import('http').ServerResponse} res
 * @returns {boolean} True if the request may proceed; false if a 429 was sent.
 */
function enforceOptInRateLimit(limiter, req, res) {
  if (!limiter) return true; // unlimited (default) — no behavior change
  if (limiter(clientKey(req))) return true;
  res.statusCode = 429;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Retry-After', '5');
  res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
  return false;
}

/**
 * Client key for rate limiting. Never X-Forwarded-For (client-controlled; a
 * rotating value would mint fresh quota and grow the limiter map). Behind
 * cloudflared every socket is 127.0.0.1, so with AUTH_TRUST_CLOUDFLARE_PROXY=true
 * the CF-Connecting-IP of a loopback-socket request is the visitor — the same
 * rule as the account backend (src/serverGuards.js `resolveClientIp`).
 */
function clientKey(req) {
  return resolveClientIp(req);
}

/** Server-side timeout ceiling (seconds) we allow inside an Overpass QL query. */
const OVERPASS_MAX_QL_TIMEOUT = 30;
/** Max `around:` radius (m) — every app caller uses <= 1800 m. */
const OVERPASS_MAX_AROUND_M = 50000;
/** Max bbox span (degrees) — app bboxes are small viewport tiles. */
const OVERPASS_MAX_BBOX_DEG = 12;
/**
 * Every Overpass element-type specifier, including the combined shortcuts
 * (nwr/nw/nr/wr) and `rel`. Shared by the selector + area-element-deny regexes so
 * they can't drift (a missing shortcut like `wr` was an area-scan bypass).
 */
const OVERPASS_ELEMENT_TYPES = 'node|way|relation|nwr|nw|nr|wr|rel';
/** Element-selector (incl. `area`) whose statements must be individually bounded. */
const OVERPASS_SELECTOR_RE = new RegExp(`\\b(?:${OVERPASS_ELEMENT_TYPES}|area)\\b`);
/** An element selector bounded BY an area — the country-scan abuse shape. */
const OVERPASS_AREA_ELEMENT_RE = new RegExp(`\\b(?:${OVERPASS_ELEMENT_TYPES})\\s*\\(\\s*area\\b`, 'i');
/** A single bbox 4-tuple `(s,w,n,e)` (non-global so it does not advance lastIndex). */
const OVERPASS_BBOX_RE = /\(\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\)/;

/**
 * Validate + clamp an Overpass form body. Defends the generic proxy against
 * planet-scale abuse: requires exactly one `data` query in which EVERY element
 * selector is individually spatially bounded (around / bbox / is_in / poly /
 * area-set / pivot), rejects oversized radii and world-sized bboxes, and clamps
 * every `[timeout:]` directive. Comments + quoted literals are stripped first so
 * a fake bound inside a tag value can't satisfy the check.
 *
 * Every real app caller passes (annotations/locations/cctv use `around:`/`is_in`/
 * `area.`/`pivot`; traffic uses a small `(s,w,n,e)` bbox); a mixed query that
 * pairs one bounded selector with a global one is rejected.
 *
 * @returns {{ok:true, body:string} | {ok:false, error:string}}
 */
/**
 * Single-pass lexer: blank out quoted literals (→ empty quotes) and strip line
 * and block comments — recognizing each in one walk so a comment marker INSIDE a
 * quoted string is treated as string content, not a comment (and vice versa).
 * Chained regex replaces get the ordering wrong (a quoted slash-slash would hide
 * the rest of the line), which is exactly the bypass this avoids.
 */
function stripOverpassNoise(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '"' || c === "'") {
      const quote = c;
      i += 1;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; } // escaped char
        if (src[i] === quote) { i += 1; break; } // closing quote
        i += 1;
      }
      out += quote + quote; // collapse the literal to empty quotes
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i += 1;
      out += ' ';
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function sanitizeOverpassBody(rawBody) {
  let params;
  try { params = new URLSearchParams(rawBody); } catch { return { ok: false, error: 'Malformed query body' }; }
  const all = params.getAll('data');
  if (all.length !== 1) return { ok: false, error: 'Exactly one data query is required' };
  const data = all[0];
  if (!data || !data.trim()) return { ok: false, error: 'Missing Overpass data query' };

  // Blank quoted literals + strip comments in one lexer pass so a fake bound or a
  // `//` inside a string can't hide an unbounded selector (or satisfy a bound).
  const stripped = stripOverpassNoise(data);

  // Reject oversized radii in EVERY around form — point `around:r,lat,lon` AND the
  // input-set form `around.set:r` — and parse the full numeric token so scientific
  // notation (`5e7`) can't slip a planet-scale radius past the cap.
  for (const m of stripped.matchAll(/around(?:\.\w+)?:\s*([\d.eE+-]+)/gi)) {
    const radius = Number(m[1]);
    if (!Number.isFinite(radius) || radius > OVERPASS_MAX_AROUND_M) {
      return { ok: false, error: 'Overpass around radius too large' };
    }
  }
  // Reject world-sized / oversized bboxes.
  for (const m of stripped.matchAll(/\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)/g)) {
    const s = Number(m[1]); const w = Number(m[2]); const n = Number(m[3]); const e = Number(m[4]);
    if (Math.abs(n - s) > OVERPASS_MAX_BBOX_DEG || Math.abs(e - w) > OVERPASS_MAX_BBOX_DEG) {
      return { ok: false, error: 'Overpass bbox too large' };
    }
  }

  // Reject control-flow constructs the app never uses — their set/bound semantics
  // are hard to validate statically. The app only uses plain selectors + is_in /
  // area / pivot / recursion, so this denylist closes loop/transform escape hatches.
  if (/\b(?:foreach|complete|retro|compare|convert|make)\b/i.test(stripped)) {
    return { ok: false, error: 'Unsupported Overpass construct' };
  }
  // `poly:` has unchecked extent and the app never uses it — reject outright
  // (position-independent, so tag filters can't hide it).
  if (/\bpoly\s*:/i.test(stripped)) {
    return { ok: false, error: 'Overpass poly filter not allowed' };
  }

  // Every selector statement must be individually bounded, WITH set provenance: a
  // set counts as a bound only if it was assigned (->.set) by an already-bounded
  // statement. So `way[...]->.a` (global assigned to a set) is rejected, while the
  // app's `is_in(...)->.a; area.a[...]` and `area(id)->.x; rel(pivot.x)` validate.
  const boundedSets = new Set();
  for (let stmt of stripped.split(';')) {
    stmt = stmt.trim();
    if (!stmt || stmt.startsWith('[') || /^out\b/.test(stmt)) continue;

    // Strip output-set assignments (NOT input bounds), then strip bracket tag
    // filters so a tag KEY/value (e.g. `way[is_in]`, `node[around]`) can never be
    // misread as a spatial bound. Bounds live in (...) / function calls / set
    // refs, never inside [...], so the probe loses nothing real.
    const outSets = [];
    const body = stmt.replace(/->\s*\.(\w+)/g, (_, name) => { outSets.push(name); return ' '; });
    const probe = body.replace(/\[[^\]]*\]/g, ' ');

    // Reject element-in-area scans on the TAG-STRIPPED probe, so a tag filter
    // between the selector and the area filter (way["highway"](area.a)) can't hide
    // it. An area has unbounded extent (could be a whole country); the app only
    // SELECTS admin areas (area.set) and pivots (rel(pivot.x)), never node/way/
    // relation(area...). The probe collapses tags so `way (area.a)` is caught.
    if (OVERPASS_AREA_ELEMENT_RE.test(probe)) {
      return { ok: false, error: 'Overpass area-bounded element selector not allowed' };
    }

    const hasSelector = OVERPASS_SELECTOR_RE.test(probe);
    const inputSets = [...probe.matchAll(/(?<!\d)\.([a-z_]\w*)/gi)].map((m) => m[1]);
    const directBound = /around:\s*\d/.test(probe)
      || OVERPASS_BBOX_RE.test(probe)
      || /is_in\s*\(/.test(probe)                 // is_in(lat,lon) — the function form only
      || /\barea\s*\(/.test(probe);               // area(id) — bounded as a set definition

    const setBound = inputSets.some((s) => boundedSets.has(s));
    const bounded = directBound || setBound;

    if (hasSelector && !bounded) {
      return { ok: false, error: 'Overpass query has an unbounded selector' };
    }
    // Only a bounded statement can mark its output sets as bounded.
    if (bounded) for (const name of outSets) boundedSets.add(name);
  }

  const clamped = data.replace(
    /\[timeout:\s*(\d+)\s*\]/gi,
    (_, n) => `[timeout:${Math.min(Number(n) || OVERPASS_MAX_QL_TIMEOUT, OVERPASS_MAX_QL_TIMEOUT)}]`,
  );
  return { ok: true, body: `data=${encodeURIComponent(clamped)}` };
}

/** Read a request body with a hard byte cap; throws { code:'BODY_TOO_LARGE' } past the cap. */
async function readRequestBodyCapped(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('Request body too large');
      err.code = 'BODY_TOO_LARGE';
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * Read a fetch() Response body as text with a hard byte cap. Rejects early on an
 * oversized Content-Length, then streams with a running cap so a chunked or
 * length-omitted response cannot blow past the limit. Throws { code:'RESPONSE_TOO_LARGE' }.
 */
export async function readResponseTextCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    const err = new Error('Upstream response too large');
    err.code = 'RESPONSE_TOO_LARGE';
    throw err;
  }
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text) > maxBytes) {
      const err = new Error('Upstream response too large');
      err.code = 'RESPONSE_TOO_LARGE';
      throw err;
    }
    return text;
  }
  const decoder = new TextDecoder();
  let out = '';
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* no-op */ }
      const err = new Error('Upstream response too large');
      err.code = 'RESPONSE_TOO_LARGE';
      throw err;
    }
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

/** Parse a fetch() JSON response only after enforcing a hard byte cap. */
export async function readResponseJsonCapped(response, maxBytes) {
  return JSON.parse(await readResponseTextCapped(response, maxBytes));
}

/** Binary twin of readResponseTextCapped: the body as a Buffer, aborted past the cap (ZIP reports). */
export async function readResponseBufferCapped(response, maxBytes) {
  const tooLarge = () => { const err = new Error('Upstream response too large'); err.code = 'RESPONSE_TOO_LARGE'; return err; };
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  const reader = response.body?.getReader?.();
  if (!reader) {
    const buf = Buffer.from(await response.arrayBuffer());
    if (buf.length > maxBytes) throw tooLarge();
    return buf;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* no-op */ }
      throw tooLarge();
    }
    chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return Buffer.concat(chunks, total);
}

/**
 * Return the existing promise for a cache key, or create one and remove it
 * only when that exact promise settles.
 */
export function coalesceProxyRequest(inFlight, key, create) {
  const existing = inFlight.get(key);
  if (existing) return { promise: existing, shared: true };
  let promise;
  promise = Promise.resolve()
    .then(create)
    .finally(() => {
      if (inFlight.get(key) === promise) inFlight.delete(key);
    });
  inFlight.set(key, promise);
  return { promise, shared: false };
}

// ---------------------------------------------------------------------------
// Radio Browser directory proxy
// ---------------------------------------------------------------------------
const RADIO_DIRECTORY_CACHE_MS = 45 * 60 * 1000;
const RADIO_DIRECTORY_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const RADIO_MIRROR_CACHE_MS = 6 * 60 * 60 * 1000;
const RADIO_FETCH_TIMEOUT_MS = 12_000;
const RADIO_RESPONSE_MAX_BYTES = 4 * 1024 * 1024;
const RADIO_DIRECTORY_LIMIT = 750;
const RADIO_CATALOG_MIN_SUCCESSFUL_QUERIES = 5;
const RADIO_CATALOG_HEALTHY_MIN_STATIONS = Math.ceil(RADIO_DIRECTORY_LIMIT / 2);
const RADIO_USER_AGENT = 'GodsEyeView/1.0 (Radio Browser directory client)';
const RADIO_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RADIO_FALLBACK_MIRRORS = Object.freeze([
  'https://de1.api.radio-browser.info',
  'https://de2.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
]);

function cleanRadioText(value, maxLength) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength).trim();
}

function isNonGlobalIpv4(hostname) {
  const pieces = hostname.split('.');
  if (pieces.length !== 4 || pieces.some((piece) => !/^\d{1,3}$/.test(piece))) return false;
  const values = pieces.map(Number);
  if (values.some((value) => value > 255)) return true;
  const [a, b, c] = values;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0)
    || (a === 192 && b === 88 && c === 99)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113);
}

/** Return a normalized public HTTPS URL, or null for local/private targets. */
export function publicRadioHttpsUrl(value) {
  try {
    const url = new URL(String(value ?? ''));
    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (url.protocol !== 'https:' || url.username || url.password || !hostname) return null;
    if (
      hostname === 'localhost'
      || hostname.endsWith('.localhost')
      || hostname.endsWith('.local')
      || isNonGlobalIpv4(hostname)
      || hostname.includes(':')
    ) return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

/** Normalize one Radio Browser station and omit favicons and unsafe streams. */
export function normalizeRadioBrowserStation(raw) {
  const id = cleanRadioText(raw?.stationuuid, 40).toLowerCase();
  const lat = raw?.geo_lat === null || raw?.geo_lat === '' ? null : Number(raw?.geo_lat);
  const lon = raw?.geo_long === null || raw?.geo_long === '' ? null : Number(raw?.geo_long);
  const codec = cleanRadioText(raw?.codec, 16).toUpperCase();
  const streamUrl = publicRadioHttpsUrl(raw?.url_resolved || raw?.url);
  if (
    !RADIO_UUID_RE.test(id)
    || Number(raw?.lastcheckok) !== 1
    || Number(raw?.hls) === 1
    || !Number.isFinite(lat) || lat < -90 || lat > 90
    || !Number.isFinite(lon) || lon < -180 || lon > 180
    || !/^(?:MP3|AAC(?:\+|-LC|-HE)?|HE-AAC)$/i.test(codec)
    || !streamUrl
  ) return null;

  const name = cleanRadioText(raw?.name, 140);
  if (!name) return null;
  const tags = String(raw?.tags ?? '')
    .split(',')
    .map((tag) => cleanRadioText(tag, 80).toLocaleLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((tag, index, all) => all.indexOf(tag) === index)
    .slice(0, 24);
  const languages = String(raw?.language ?? '')
    .split(',')
    .map((language) => cleanRadioText(language, 40))
    .filter(Boolean)
    .slice(0, 8);
  const rawCountryCode = cleanRadioText(raw?.countrycode, 2).toUpperCase();
  const normalizedCode = normalizeRadioCountryInput(rawCountryCode);
  const normalizedCountry = normalizedCode.valid && !normalizedCode.empty
    ? normalizedCode
    : normalizeRadioCountryInput(cleanRadioText(raw?.country, 80));
  const bitrate = Number(raw?.bitrate);
  return {
    id,
    name,
    lat,
    lon,
    streamUrl,
    homepage: publicRadioHttpsUrl(raw?.homepage),
    tags,
    languages,
    state: cleanRadioText(raw?.state, 80),
    country: normalizedCountry.valid && !normalizedCountry.empty
      ? normalizedCountry.name
      : cleanRadioText(raw?.country, 80),
    countryCode: normalizedCountry.valid ? normalizedCountry.code : '',
    metadataTrust: 'untrusted-community',
    codec,
    bitrate: Number.isInteger(bitrate) && bitrate >= 8 && bitrate <= 1024 ? bitrate : null,
    clickCount: Math.max(0, Math.min(10_000_000, Number(raw?.clickcount) || 0)),
  };
}

export function publicRadioStation(station) {
  return {
    id: station.id,
    name: station.name,
    lat: station.lat,
    lon: station.lon,
    streamUrl: station.streamUrl,
    homepage: station.homepage,
    tags: station.tags,
    languages: station.languages,
    state: station.state,
    country: station.country,
    countryCode: station.countryCode,
    metadataTrust: station.metadataTrust,
    codec: station.codec,
    bitrate: station.bitrate,
  };
}

function radioMirrorOrigin(value) {
  const hostname = String(value ?? '').toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9-]+\.api\.radio-browser\.info$/.test(hostname)) return null;
  return `https://${hostname}`;
}

/** Return whether a resolved Radio Browser address is safe for an outbound request. */
export function isPublicRadioAddress(value) {
  const address = String(value ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!address) return false;
  if (!address.includes(':')) {
    const ipv4 = address.split('.');
    return ipv4.length === 4
      && ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
      && !isNonGlobalIpv4(address);
  }
  const pieces = address.split('::');
  if (pieces.length > 2) return false;
  const left = pieces[0] ? pieces[0].split(':') : [];
  const right = pieces[1] ? pieces[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((pieces.length === 1 && missing !== 0) || (pieces.length === 2 && missing < 1)) return false;
  const groups = [...left, ...Array(Math.max(0, missing)).fill('0'), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return false;
  const numeric = groups.reduce((total, group) => (total << 16n) | BigInt(`0x${group}`), 0n);
  const inCidr = (base, prefix) => {
    const shift = 128n - BigInt(prefix);
    return (numeric >> shift) === (base >> shift);
  };
  const base = (text) => text.split(':').reduce(
    (total, group) => (total << 16n) | BigInt(`0x${group || '0'}`),
    0n,
  );
  const cidr = (text, prefix) => inCidr(base(text), prefix);
  return cidr('2000:0:0:0:0:0:0:0', 3)
    && !cidr('2001:0:0:0:0:0:0:0', 23)
    && !cidr('2001:db8:0:0:0:0:0:0', 32)
    && !cidr('2002:0:0:0:0:0:0:0', 16)
    && !cidr('3fff:0:0:0:0:0:0:0', 20);
}

function radioProxyDestination(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  const origin = radioMirrorOrigin(url.hostname);
  if (
    !origin
    || url.origin !== origin
    || url.username
    || url.password
    || url.port
    || url.hash
  ) return null;
  const discovery = url.hostname.toLowerCase() === 'all.api.radio-browser.info'
    && url.pathname === '/json/servers'
    && !url.search;
  const directory = url.pathname === '/json/stations/search';
  const click = /^\/json\/url\/[0-9a-f-]+$/i.test(url.pathname) && !url.search;
  return discovery || directory || click ? url : null;
}

async function resolveRadioProxyAddresses(hostname, lookupImpl) {
  const resolved = await lookupImpl(hostname, { all: true, verbatim: true });
  const rows = Array.isArray(resolved) ? resolved : [resolved];
  const addresses = rows
    .map((row) => ({ address: String(row?.address || ''), family: Number(row?.family) || undefined }))
    .filter((row) => row.address);
  if (!addresses.length || addresses.some((row) => !isPublicRadioAddress(row.address))) {
    throw new Error('Radio Browser resolved to a forbidden address');
  }
  return addresses;
}

function fetchPinnedRadioResponse(url, options, addresses) {
  return new Promise((resolve, reject) => {
    const address = addresses[0];
    const request = https.request(url, {
      method: 'GET',
      headers: options.headers,
      signal: options.signal,
      lookup(_hostname, lookupOptions, callback) {
        if (lookupOptions?.all) callback(null, addresses);
        else callback(null, address.address, address.family);
      },
    }, (response) => {
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
        else if (value !== undefined) headers.set(name, String(value));
      }
      resolve(new Response(Readable.toWeb(response), {
        status: response.statusCode || 500,
        statusText: response.statusMessage || '',
        headers,
      }));
    });
    request.on('error', reject);
    request.end();
  });
}

async function mapRadioConcurrent(values, concurrency, mapper) {
  const results = new Array(values.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, values.length) }, async () => {
    for (;;) {
      const index = cursor++;
      if (index >= values.length) return;
      results[index] = await mapper(values[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Create the testable Connect middleware backing `/api/radio`. */
export function createRadioProxyMiddleware({ fetchImpl = null, lookupImpl = lookupDns, now = Date.now } = {}) {
  let mirrorCache = { origins: [...RADIO_FALLBACK_MIRRORS], cachedAt: 0 };
  let mirrorPromise = null;
  let catalogCache = null;
  let catalogGeneration = 0;
  // The generation counter is process-local, so it restarts from 1 with the
  // server. The instance token scopes each generation sequence: a client that
  // sees a new instance must treat the catalog as a fresh sequence, never as a
  // repeat ("still generation 1") or a regression ("generation went backward").
  const catalogInstance = randomUUID();
  let servedStationIds = new Set();
  let refreshPromise = null;

  async function fetchJson(url, maxBytes = RADIO_RESPONSE_MAX_BYTES) {
    const destination = radioProxyDestination(url);
    if (!destination) throw new Error('Radio Browser destination is not permitted');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RADIO_FETCH_TIMEOUT_MS);
    try {
      const addresses = await resolveRadioProxyAddresses(destination.hostname, lookupImpl);
      const options = {
        headers: { Accept: 'application/json', 'User-Agent': RADIO_USER_AGENT },
        signal: controller.signal,
        redirect: 'manual',
      };
      const response = fetchImpl
        ? await fetchImpl(destination.href, options)
        : await fetchPinnedRadioResponse(destination, options, addresses);
      if (response.status >= 300 && response.status < 400) {
        try { await response.body?.cancel?.(); } catch { /* no-op */ }
        throw new Error('Radio Browser redirects are refused');
      }
      if (!response.ok) throw new Error(`Radio Browser returned ${response.status}`);
      const text = await readResponseTextCapped(response, maxBytes);
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  async function mirrors() {
    if (now() - mirrorCache.cachedAt < RADIO_MIRROR_CACHE_MS) return mirrorCache.origins;
    if (!mirrorPromise) {
      mirrorPromise = (async () => {
        try {
          const rows = await fetchJson('https://all.api.radio-browser.info/json/servers', 256 * 1024);
          const discovered = [...new Set((Array.isArray(rows) ? rows : []).map((row) => radioMirrorOrigin(row?.name)).filter(Boolean))];
          if (discovered.length) {
            mirrorCache = { origins: [...discovered, ...RADIO_FALLBACK_MIRRORS.filter((origin) => !discovered.includes(origin))], cachedAt: now() };
          }
        } catch {
          mirrorCache = { ...mirrorCache, cachedAt: now() };
        }
        return mirrorCache.origins;
      })().finally(() => { mirrorPromise = null; });
    }
    return mirrorPromise;
  }

  async function fetchPath(pathname) {
    let lastError = null;
    for (const origin of await mirrors()) {
      try {
        return await fetchJson(`${origin}${pathname}`);
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new Error('No Radio Browser mirror is available');
  }

  async function refreshCatalog() {
    const queries = [null, 'news', 'talk', 'weather', 'emergency', 'scanner', 'aviation', 'marine', 'traffic'];
    const outcomes = await mapRadioConcurrent(queries, 3, async (tag, index) => {
      const params = new URLSearchParams({
        has_geo_info: 'true',
        is_https: 'true',
        hidebroken: 'true',
        order: 'clickcount',
        reverse: 'true',
        limit: index === 0 ? '1800' : '220',
      });
      if (tag) params.set('tag', tag);
      try {
        const rows = await fetchPath(`/json/stations/search?${params}`);
        if (!Array.isArray(rows)) throw new Error('Radio Browser catalog payload was not an array');
        if (!rows.every((row) => (
          row
          && typeof row === 'object'
          && !Array.isArray(row)
          && typeof row.stationuuid === 'string'
          && typeof row.name === 'string'
          && (typeof row.url_resolved === 'string' || typeof row.url === 'string')
        ))) throw new Error('Radio Browser catalog contained a malformed station row');
        const stations = rows.map(normalizeRadioBrowserStation).filter(Boolean);
        const requestedTag = cleanRadioText(tag, 80)
          .toLocaleLowerCase()
          .replace(/[_-]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const requestedTagCovered = !requestedTag || stations.some((station) => (
          station.tags.some((stationTag) => stationTag === requestedTag || stationTag.includes(requestedTag))
        ));
        return {
          // Query coverage is based on accepted rows, not merely a payload that
          // happens to match the upstream schema. Specialist responses must
          // also contain an accepted station tagged for the requested category.
          succeeded: stations.length > 0 && requestedTagCovered,
          stations,
        };
      } catch {
        return { succeeded: false, stations: [] };
      }
    });
    const resultSets = outcomes.map((outcome) => outcome.stations);

    const selected = [];
    const seen = new Set();
    const take = (station) => {
      if (!station || seen.has(station.id) || selected.length >= RADIO_DIRECTORY_LIMIT) return;
      seen.add(station.id);
      selected.push(station);
    };
    // Seed specialist station-tag queries before popularity fill so operational
    // categories remain represented even when global click charts skew musical.
    for (const rows of resultSets.slice(1)) rows.slice(0, 45).forEach(take);
    resultSets.flat().sort((a, b) => b.clickCount - a.clickCount || a.name.localeCompare(b.name)).forEach(take);
    const timestamp = now();
    const successfulQueries = outcomes.filter((outcome) => outcome.succeeded).length;
    const broadQueryHealthy = outcomes[0].succeeded && outcomes[0].stations.length > 0;
    const healthReasons = [];
    if (!broadQueryHealthy) healthReasons.push('broad-query-unhealthy');
    if (successfulQueries < RADIO_CATALOG_MIN_SUCCESSFUL_QUERIES) healthReasons.push('query-coverage-below-policy');
    if (selected.length < RADIO_CATALOG_HEALTHY_MIN_STATIONS) healthReasons.push('station-coverage-below-policy');
    const degraded = healthReasons.length > 0;
    const coverage = {
      successfulQueries,
      totalQueries: queries.length,
      stationCount: selected.length,
      healthyStationMinimum: RADIO_CATALOG_HEALTHY_MIN_STATIONS,
    };
    const nextCatalog = {
      cachedAt: timestamp,
      updatedAt: new Date(timestamp).toISOString(),
      stations: selected.map(publicRadioStation),
      stationIds: new Set(selected.map((station) => station.id)),
      degraded,
      degradedReason: degraded ? healthReasons.join(',') : null,
      coverage,
    };
    if (degraded && catalogCache) {
      const error = new Error('Radio Browser catalog refresh did not meet health policy');
      error.radioCatalogDegraded = true;
      error.radioDegradedReason = nextCatalog.degradedReason;
      error.radioCoverage = coverage;
      throw error;
    }
    if (degraded && !selected.length) {
      const error = new Error('Radio Browser catalog refresh returned no usable stations');
      error.radioCatalogDegraded = true;
      error.radioDegradedReason = nextCatalog.degradedReason;
      error.radioCoverage = coverage;
      throw error;
    }
    if (degraded) {
      servedStationIds = nextCatalog.stationIds;
      return { ...nextCatalog, acceptedGeneration: null };
    }
    catalogCache = {
      ...nextCatalog,
      acceptedGeneration: ++catalogGeneration,
    };
    servedStationIds = catalogCache.stationIds;
    return catalogCache;
  }

  async function getCatalog() {
    if (catalogCache && now() - catalogCache.cachedAt < RADIO_DIRECTORY_CACHE_MS) {
      return { ...catalogCache, stale: false };
    }
    if (!refreshPromise) {
      refreshPromise = refreshCatalog().finally(() => { refreshPromise = null; });
    }
    try {
      return { ...await refreshPromise, stale: false };
    } catch (error) {
      if (catalogCache && now() - catalogCache.cachedAt <= RADIO_DIRECTORY_STALE_MS) {
        return {
          ...catalogCache,
          stale: true,
          degraded: true,
          degradedReason: error?.radioDegradedReason || 'refresh-failed',
          coverage: error?.radioCoverage || catalogCache.coverage,
        };
      }
      throw error;
    }
  }

  function sendJson(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  return async function radioProxyMiddleware(req, res) {
    const requestUrl = new URL(req.url || '/', 'http://localhost');
    if (requestUrl.pathname === '/stations') {
      if (req.method !== 'GET') {
        res.writeHead(405, { Allow: 'GET', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      try {
        const catalog = await getCatalog();
        sendJson(res, 200, {
          stations: catalog.stations,
          updatedAt: catalog.updatedAt,
          stale: catalog.stale,
          degraded: Boolean(catalog.degraded),
          degradedReason: catalog.degradedReason || null,
          coverage: catalog.coverage || null,
          acceptedGeneration: catalog.acceptedGeneration ?? null,
          catalogInstance,
        });
      } catch (error) {
        sendJson(res, 503, {
          error: 'Radio directory is temporarily unavailable',
          degraded: Boolean(error?.radioCatalogDegraded),
          degradedReason: error?.radioDegradedReason || null,
        });
      }
      return;
    }

    const clickMatch = requestUrl.pathname.match(/^\/click\/([0-9a-f-]+)$/i);
    if (clickMatch) {
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      const id = clickMatch[1].toLowerCase();
      if (!RADIO_UUID_RE.test(id) || !servedStationIds.has(id)) {
        sendJson(res, 404, { error: 'Unknown radio station' });
        return;
      }
      res.writeHead(204, { 'Cache-Control': 'no-store' });
      res.end();
      void fetchPath(`/json/url/${id}`).catch(() => {});
      return;
    }

    sendJson(res, 404, { error: 'Unknown radio route' });
  };
}

function radioBrowserProxy() {
  const middleware = createRadioProxyMiddleware();
  const install = (server) => {
    server.middlewares.use('/api/radio', middleware);
  };
  return {
    name: 'radio-browser-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}
// ---------------------------------------------------------------------------
// GBFS (General Bikeshare Feed Specification) proxy constants
// ---------------------------------------------------------------------------
/** Upstream fetch timeout for GBFS requests (ms). */
const GBFS_PROXY_TIMEOUT_MS = 12000;
/** Allowlisted GBFS hostnames; wildcard *.publicbikesystem.net also accepted. */
const GBFS_ALLOWED_HOSTS = new Set([
  'gbfs.lyft.com',
  'gbfs.bluebikes.com',
  'gbfs.bcycle.com',
  'gbfs.biketownpdx.com',
  'gbfs.cogobikeshare.com',
  'austin.publicbikesystem.net',
  'hon.publicbikesystem.net',
  'chat.publicbikesystem.net',
]);

// ---------------------------------------------------------------------------
// AISStream live vessel cache state
// ---------------------------------------------------------------------------
const AISSTREAM_URL = 'wss://stream.aisstream.io/v0/stream';
const AISSTREAM_DEFAULT_BBOXES = [[[-90, -180], [90, 180]]];
const AISSTREAM_DEFAULT_MESSAGE_TYPES = [
  'PositionReport',
  'StandardClassBPositionReport',
  'ExtendedClassBPositionReport',
  'ShipStaticData',
  'StaticDataReport',
];
// 2026-10-11: 50 000 → 120 000 — k AISStream (~42 000) pribudli OpenSeaFeed, Open Waters AIS a oceán.
const AISSTREAM_CACHE_MAX = 120000;
const AISSTREAM_STALE_MS = AIS_RETAIN_MS;
/** Minimum gap between full retention sweeps (see shouldPruneAisCache). The
 *  sweep is O(cache); running it per message under the worldwide bounding box
 *  was millions of map iterations per second inside the ws message handler.
 *  5 s is far below the retention window; coverage selection filters by
 *  measurement age on every read independently of the sweep. */
const AISSTREAM_PRUNE_INTERVAL_MS = 5_000;
/** Epoch ms of the last retention sweep (0 = never swept). */
let _aisStreamLastPruneAt = 0;
/** Jednorazové varovanie o nekomprimovanom AISStream toku. */
let _aisCompressionWarned = false;
// Per-MMSI recent-path ring buffers (PRD WS-F F3). Float32 lat/lon (~1m
// precision, fine for 25m thinning) + Uint32 epoch seconds ≈ 12B/sample;
// 2026-10-10 („nenačíta let lodí"): 64 vzoriek po 30 s bolo ~30 min stopy; teraz
// 240 vzoriek po ≥ 2 min a ≥ 100 m = ~8 h plávajúcej lode. Ring sa alokuje len
// pre lode v pohybe (~15k × 240 × 12 B ≈ 43 MB) a prežije reštart (aisStatePersist).
const AIS_TRACK_SAMPLES = 240;
const AIS_TRACK_MIN_GAP_SEC = 120;
const AIS_TRACK_MIN_MOVE_M = 100;
/** Stav AIS na disku (ciele, rozmery, polohy, stopy) — prežije reštart/vydanie oko-api. */
const AIS_STATE_FILE = path.join(__dirname, '.gev-cache', 'ais-state', 'state.json.gz');
const AIS_STATE_SAVE_MS = 3 * 60_000;
/** Skúšobné inštancie (dev-qa-instance.mjs) majú AIS_STATE_PERSIST=off — neprepíšu stav služby. */
const aisStatePersistEnabled = () => String(process.env.AIS_STATE_PERSIST || '').toLowerCase() !== 'off';
let _aisStateRestored = false;
let _aisStateSaveTimer = null;
let _aisStateSaving = false;
// Lodná časť servera (2026-10-11, src/data/shipServer/): história lodí na disku + DMA, zdroje navyše
// (OpenSeaFeed, Open Waters, oceán), zdravie zdrojov a trasy /contact, /health, /history. Lenivo —
// úložisko AISStream (_aisStreamVessels, _aisStreamTracks) je deklarované nižšie.
let _shipServer = null;
function shipServer() {
  if (!_shipServer) {
    _shipServer = createShipServer({
      rootDir: __dirname,
      vessels: _aisStreamVessels,
      tracks: _aisStreamTracks,
      appendTrack: (mmsi, lat, lon, epochSec) => appendAisTrackSample(mmsi, lat, lon, epochSec),
      cacheMax: AISSTREAM_CACHE_MAX,
      staleMs: AISSTREAM_STALE_MS,
      feedStatus: () => aisStreamStatusSnapshot(),
      persistEnabled: aisStatePersistEnabled,
      createDiskGuard,
    });
  }
  return _shipServer;
}
// Watchdog budgets (policy lives in src/data/aisWatchdog.js). Silence is
// REPORTED quickly and ACTED ON slowly: a dead feed must read as dead within
// ~2 min, but recycling the socket is throttled so recovery can never become a
// reconnect cycle against AISStream's one-connection-per-key limit.
const AISSTREAM_SILENCE_REPORT_MS = 120_000;
/** Recycle threshold as a multiple of the report threshold. */
const AISSTREAM_RECYCLE_RATIO = 2.5;
const AISSTREAM_BACKOFF_MS = Object.freeze([5_000, 15_000, 60_000, 300_000]);
/** Slow retry cadence once the ladder is spent and the feed reads DOWN. */
const AISSTREAM_DOWN_RETRY_MS = 900_000;
/**
 * Probe cadence while AISStream is rejecting the key. Retrying cannot fix a
 * bad credential, so this exists only to recover from an upstream-side
 * mistake — it must never approach the ladder's pace.
 */
const AISSTREAM_AUTH_PROBE_MS = 3_600_000;
/** How often the watchdog re-evaluates without request traffic. */
const AISSTREAM_TICK_MS = 15_000;
// Sourced from the shared voice-model registry so the client's cost estimate
// can never be computed against a different model than the session runs on.
const OPENAI_REALTIME_MODEL_DEFAULT = VOICE_MODELS.standard.id;
const OPENAI_REALTIME_MODEL_MINI_DEFAULT = VOICE_MODELS.mini.id;
const OPENAI_REALTIME_VOICE_DEFAULT = 'marin';
const OPENAI_REALTIME_REASONING_DEFAULT = 'low';
const OPENAI_REALTIME_CONTEXT_TOKENS_DEFAULT = 3000;
const OPENAI_REALTIME_CONTEXT_RETENTION_DEFAULT = 0.5;
const OPENAI_HUD_SUMMARY_MODEL_DEFAULT = 'gpt-5-nano';
const REALTIME_DEBUG_LOG_DIR = path.join(__dirname, '.gev-logs');
const REALTIME_DEBUG_LOG_FILE = path.join(REALTIME_DEBUG_LOG_DIR, 'realtime-conversations.jsonl');
const REALTIME_DEBUG_LOG_MAX_BYTES = 8 * 1024 * 1024;
/** Total size cap of the debug log file (REALTIME_DEBUG_LOG_MAX_TOTAL_MB, default 64 MB). */
const REALTIME_DEBUG_LOG_MAX_TOTAL_MB_DEFAULT = 64;

/**
 * @type {ReturnType<typeof createAisStreamAdapter>|null}
 * Module-lifetime: it owns the socket-generation namespace, which must never
 * restart across a dev-server reload (see aisStreamAdapter.js ownership rules).
 */
let _aisAdapter = null;
/** @type {{silenceWatch:boolean,reportMs:number,recycleMs:number,url:string}|null} */
let _aisWatchdogPolicy = null;
/** @type {number|null} */
let _aisStreamTickTimer = null;
/** Set by dispose so the next ensure() re-derives budgets from a reloaded .env. */
let _aisNeedsRearm = false;
/** @type {Function|null|undefined} `ws` constructor; null = unavailable, undefined = not yet probed. */
let _aisWebSocketImpl;
/** @type {Map<string,object>} */
const _aisStreamVessels = new Map();
/** Hotové odpovede /api/ais-live bez výrezu, pár sekúnd (aisWorldResponseCache.js, 2026-10-15). */
const _aisWorldResponseCache = createAisWorldResponseCache();
/** @type {Map<string,object>} */
const _aisStreamStatic = new Map();
/** @type {Map<string,{lats:Float32Array,lons:Float32Array,times:Uint32Array,head:number,len:number}>} mmsi -> track ring buffer */
const _aisStreamTracks = new Map();
/** @type {Map<string,{lat:number,lon:number,epochSec:number}>} mmsi -> first fix awaiting second (lazy buffer allocation) */
const _aisStreamTrackPending = new Map();

/**
 * Obtain a valid OpenSky OAuth2 bearer token, refreshing if needed.
 *
 * Uses the client_credentials grant against the OpenSky Keycloak realm.
 * Concurrent callers share a single in-flight refresh promise so only
 * one token request is issued at a time.
 *
 * @returns {Promise<string|null>} Bearer token string, or null if unavailable.
 */
async function getOpenSkyToken() {
  const now = Date.now();
  // Return cached token if still valid (with 60 s safety margin)
  if (_openskyToken && now < _openskyTokenExpiry - 60000) return _openskyToken;

  // Coalesce concurrent refresh requests — if a refresh is already in-flight,
  // return the same promise instead of issuing a duplicate token request
  if (_openskyTokenPromise) return _openskyTokenPromise;

  const clientId = process.env.OPENSKY_CLIENT_ID;
  const clientSecret = process.env.OPENSKY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  // Wrap the async token fetch in a shared promise stored in _openskyTokenPromise
  _openskyTokenPromise = (async () => {
    try {
      const res = await fetch(
        'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `grant_type=client_credentials&client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(clientSecret)}`,
        }
      );

      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      const accessToken = data?.access_token;
      const expiresIn = Number(data?.expires_in);
      if (!res.ok || !accessToken) {
        if (!_openskyAuthWarned) {
          const detail = data?.error_description || data?.error || `HTTP ${res.status}`;
          console.warn('[OpenSky] OAuth client_credentials failed:', detail);
          _openskyAuthWarned = true;
        }
        _openskyToken = null;
        _openskyTokenExpiry = 0;
        return null;
      }

      _openskyToken = accessToken;
      // Default to 1800 s (30 min) if expires_in is missing or non-finite
      _openskyTokenExpiry = Date.now() + (Number.isFinite(expiresIn) ? expiresIn : 1800) * 1000;
      console.log('[OpenSky] OAuth token refreshed, expires in', Number.isFinite(expiresIn) ? expiresIn : 1800, 's');
      _openskyAuthWarned = false;
      return _openskyToken;
    } catch (err) {
      if (!_openskyAuthWarned) {
        console.warn('[OpenSky] OAuth token request failed:', err?.message || String(err));
        _openskyAuthWarned = true;
      }
      _openskyToken = null;
      _openskyTokenExpiry = 0;
      return null;
    } finally {
      // Clear the shared promise so the next caller can start a fresh refresh
      _openskyTokenPromise = null;
    }
  })();

  return _openskyTokenPromise;
}

/**
 * Validate and normalize the OPENSKY_AUTH_MODE env value.
 *
 * @param {string} value - Raw env value (e.g. 'basic', 'oauth', 'auto', 'anon').
 * @returns {string} One of the valid mode strings, or the default ('oauth').
 */
function normalizeOpenSkyAuthMode(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return OPENSKY_AUTH_MODE_DEFAULT;
  if (OPENSKY_AUTH_MODE_SET.has(raw)) return raw;
  if (!_openskyAuthModeWarned) {
    console.warn(
      `[OpenSky] Invalid OPENSKY_AUTH_MODE="${raw}", defaulting to "${OPENSKY_AUTH_MODE_DEFAULT}"`
    );
    _openskyAuthModeWarned = true;
  }
  return OPENSKY_AUTH_MODE_DEFAULT;
}

/**
 * Build standard response headers for OpenSky proxy responses.
 *
 * Includes diagnostic X-OpenSky-* headers so the client can inspect
 * cache hit/miss status and which auth mode was actually used.
 *
 * @param {object} opts
 * @param {string} opts.cacheStatus - 'HIT', 'MISS', or 'STALE'.
 * @param {string} opts.requestedMode - The auth mode the config requested.
 * @param {string} opts.usedMode - The auth mode actually used for the upstream call.
 * @param {string} opts.reason - Human-readable reason string for diagnostics.
 * @returns {Record<string,string>} Header object.
 */
function buildOpenSkyHeaders({ cacheStatus, requestedMode, usedMode, reason, staleSeconds, retryAfterSeconds }) {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-OpenSky-Cache': cacheStatus,
    'X-OpenSky-Auth': usedMode,
    'X-OpenSky-Auth-Mode-Requested': requestedMode,
    'X-OpenSky-Auth-Mode-Used': usedMode,
    'X-OpenSky-Auth-Reason': reason,
  };
  // Credit-governor extras (field-test fix 2026-07-06): the client can show a
  // STALE cue / countdown without parsing the body.
  if (Number.isFinite(staleSeconds)) headers['X-OpenSky-Stale-Seconds'] = String(Math.round(staleSeconds));
  if (Number.isFinite(retryAfterSeconds)) headers['X-OpenSky-Retry-After-Seconds'] = String(Math.round(retryAfterSeconds));
  return headers;
}

/**
 * Vite plugin: CelesTrak TLE proxy.
 *
 * CelesTrak does not send CORS headers, so this middleware fetches
 * satellite TLE data server-side and forwards it to the browser.
 * Upstream URL: https://celestrak.org/NORAD/elements/gp.php
 *
 * @returns {import('vite').Plugin}
 */
/**
 * CelesTrak GP/TLE proxy with a memory + disk cache.
 * Upstream: https://celestrak.org/NORAD/elements/gp.php?GROUP=<group>&FORMAT=tle
 * CelesTrak asks clients not to re-fetch GP data more than ~every 2 h and
 * throttles offenders; every dev reload used to refetch every group. Cache TTL
 * 6 h; on upstream failure the freshest stale copy is served (a stale TLE
 * beats an empty satellites layer). Pattern mirrors openSkyProxy's
 * cache+serve-stale. Adapted from skylight's TleStore (MIT).
 */
function celestrakProxy() {
  const TLE_TTL_MS = 6 * 3600_000;
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache');
  const mem = new Map(); // group -> { at: epochMs, body: string }
  const inflight = new Map(); // group -> Promise<{at, body}|null>

  const diskPath = (group) => path.join(CACHE_DIR, `celestrak-${group}.json`);

  async function readDisk(group) {
    try {
      const parsed = JSON.parse(await fsp.readFile(diskPath(group), 'utf8'));
      if (typeof parsed?.body === 'string' && Number.isFinite(parsed?.at)) return parsed;
    } catch { /* no disk cache yet */ }
    return null;
  }

  async function writeDisk(group, entry) {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      await fsp.writeFile(diskPath(group), JSON.stringify(entry), 'utf8');
    } catch (err) {
      console.warn(`[celestrak-proxy] cache write failed for ${group}:`, err?.message || err);
    }
  }

  async function fetchUpstream(group) {
    const url = new URL('https://celestrak.org/NORAD/elements/gp.php');
    url.searchParams.set('GROUP', group);
    url.searchParams.set('FORMAT', 'tle');
    const res = await fetch(url.toString(), {
      signal: AbortSignal.timeout(20000),
      // CelesTrak 403s bulk groups (e.g. `active`) unless the request carries a
      // descriptive User-Agent with a contact point.
      headers: { 'User-Agent': 'gods-eye-view-celestrak-proxy/1.0 (+https://github.com/bilawalsidhu/gods-eye-view)' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    // An upstream error page parses to zero TLEs — treat as failure, keep cache.
    if (!/^1 /m.test(body)) throw new Error('no TLE lines in response');
    return { at: Date.now(), body };
  }

  return {
    name: 'celestrak-proxy',
    configureServer(server) {
      server.middlewares.use('/api/celestrak', async (req, res) => {
        const group = String(req.url || '').replace(/^\//, '').split('?')[0];
        if (!/^[a-z0-9-]+$/i.test(group)) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('invalid group');
          return;
        }
        const send = (status, body, cacheStatus) => {
          // Guard against a double-send (e.g. a throw AFTER a response already
          // went out routing into the catch's send): writeHead after headersSent
          // throws "Cannot set headers after they are sent".
          if (res.headersSent) return;
          res.writeHead(status, { 'Content-Type': 'text/plain', 'x-tle-cache': cacheStatus });
          res.end(body);
        };
        try {
          const now = Date.now();
          let entry = mem.get(group);
          if (!entry) {
            entry = await readDisk(group);
            if (entry) mem.set(group, entry);
          }
          if (entry && now - entry.at < TLE_TTL_MS) {
            send(200, entry.body, 'HIT');
            return;
          }
          // Stale or missing → refresh, single-flight per group.
          if (!inflight.has(group)) {
            inflight.set(group, fetchUpstream(group)
              .then(async (fresh) => {
                mem.set(group, fresh);
                await writeDisk(group, fresh);
                return fresh;
              })
              .catch((err) => {
                console.warn(`[celestrak-proxy] ${group} refresh failed (${err?.message || err}) — serving cache if any`);
                return null;
              })
              .finally(() => inflight.delete(group)));
          }
          const fresh = await inflight.get(group);
          if (fresh) {
            send(200, fresh.body, 'MISS');
          } else if (entry) {
            send(200, entry.body, 'STALE-ERROR'); // upstream down — stale beats empty
          } else {
            send(502, 'celestrak fetch failed and no cache available', 'NONE');
          }
        } catch (err) {
          send(500, `celestrak proxy error: ${err?.message || err}`, 'ERROR');
        }
      });
    },
  };
}

export const LL2_CACHE_TTL_MS = 15 * 60_000;

/** Build LL2 request headers without exposing its optional token client-side. */
export function launchLibraryRequestHeaders(token = process.env.LL2_API_TOKEN) {
  const normalized = String(token || '').trim();
  return {
    Accept: 'application/json',
    ...(normalized ? { Authorization: `Token ${normalized}` } : {}),
  };
}

/** Proxy the public Launch Library 2 recent-launch feed server-side. */
function rocketLaunchesProxy() {
  const ttlMs = LL2_CACHE_TTL_MS;
  const maxResponseBytes = 12 * 1024 * 1024;
  const maxDiskCacheBytes = 24 * 1024 * 1024;
  const cachePath = path.join(process.cwd(), '.gev-cache', 'launch-library-2-v2.3.json');
  let cache = null;
  let diskLoaded = false;
  const inFlight = new Map();

  async function loadDiskCache() {
    if (diskLoaded) return;
    diskLoaded = true;
    try {
      const stat = await fsp.stat(cachePath);
      if (stat.size > maxDiskCacheBytes) throw new Error('cache file too large');
      const parsed = JSON.parse(await fsp.readFile(cachePath, 'utf8'));
      if (Number.isFinite(parsed?.at) && typeof parsed?.body === 'string') {
        const body = JSON.parse(parsed.body);
        if (Array.isArray(body?.results)) cache = parsed;
      }
    } catch { /* first run or invalid cache */ }
  }

  async function saveDiskCache(entry) {
    try {
      await fsp.mkdir(path.dirname(cachePath), { recursive: true });
      await fsp.writeFile(cachePath, JSON.stringify(entry), 'utf8');
    } catch (error) {
      console.warn(`[launch-library-proxy] cache write failed: ${error?.message || error}`);
    }
  }

  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=900' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }

  async function refreshUpstream() {
    const end = new Date();
    const start = new Date(end.getTime() - 30 * 86400000);
    const url = new URL('https://ll.thespacedevs.com/2.3.0/launches/');
    url.searchParams.set('net__gte', start.toISOString());
    url.searchParams.set('net__lte', end.toISOString());
    url.searchParams.set('limit', '100');
    url.searchParams.set('mode', 'detailed');
    const upstream = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      headers: launchLibraryRequestHeaders(),
    });
    const body = await readResponseTextCapped(upstream, maxResponseBytes);
    if (!upstream.ok) {
      const error = new Error(`upstream HTTP ${upstream.status}`);
      error.upstreamStatus = upstream.status;
      error.upstreamBody = body;
      throw error;
    }
    const parsed = JSON.parse(body);
    if (!Array.isArray(parsed?.results)) throw new Error('malformed upstream response');
    const fresh = { at: Date.now(), body };
    cache = fresh;
    void saveDiskCache(fresh);
    return fresh;
  }

  function install(middlewares) {
    middlewares.use('/api/launches', async (req, res) => {
      if (req.method !== 'GET') {
        send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE');
        return;
      }
      await loadDiskCache();
      const now = Date.now();
      if (cache && now - cache.at < ttlMs) {
        send(res, 200, cache.body, 'HIT');
        return;
      }
      const stale = cache;
      const request = coalesceProxyRequest(inFlight, 'recent-launches', refreshUpstream);
      try {
        const fresh = await request.promise;
        send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
      } catch (error) {
        if (stale) {
          if (!request.shared) console.warn(`[launch-library-proxy] refresh failed (${error?.message || error}) — serving stale cache`);
          send(res, 200, stale.body, 'STALE-ERROR');
          return;
        }
        send(
          res,
          Number.isInteger(error?.upstreamStatus) ? error.upstreamStatus : 502,
          error?.upstreamBody || JSON.stringify({ error: 'Launch Library 2 unavailable' }),
          'NONE',
        );
      }
    });
  }

  return {
    name: 'rocket-launches-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

/**
 * Global Fishing Watch — satelitná prítomnosť lodí (4Wings, dataset
 * public-global-presence), 2026-09-12. Terestriálny AISStream v Perzskom
 * zálive nevidí nič; GFW má satelitné AIS s oneskorením ~72 h („Dynamic, near
 * real time data (72 hour delay)"). Token GFW_API_TOKEN ostáva na serveri —
 * dokumentácia: „Do not share it, publish it, or embed it in a public web
 * interface". Licencia CC BY-NC 4.0, atribúcia „Powered by Global Fishing
 * Watch.", limity 50 000/deň a 1 500 000/mesiac na používateľa.
 *
 * GET /api/gfw/presence?bbox=west,south,east,north
 *   → { rows:[{mmsi,name,type,flag,callsign,imo,lat,lon,hours,firstSeen,lastSeen,vesselId}],
 *       meta:{ range:{from,to}, day, requestedDay, delayHours, bbox, cellDeg, mode, fallback, source, license, attribution, fetchedAt } }
 * Režim (2026-09-12, „prečo nemajú pozície?"): hlavný = hodinové bunky 0,01°
 * (HIGH + HOURLY + CSV v ZIPe, posledná hodina lode = jej posledná poloha),
 * záloha pri priveľkom zipe (rušné more) = denné bunky 0,1° (LOW + ENTIRE +
 * JSON, meta.mode 'dayCell', meta.fallback 'too_large'). Okno = posledný ÚPLNÝ
 * deň (D−4); prázdny deň → krok o deň späť (meta.day ≠ meta.requestedDay).
 * GET /api/gfw/sar?bbox=… — radarové detekcie Sentinel-1 (dataset
 * public-global-sar-presence, „sprav tie radarové detekcie" 2026-09-12): to
 * isté, len okno = posledných 10 dní, zlúčenie na posledný prelet po lodi
 * (zhoda s AIS) alebo po bunke (bez zhody), záloha LOW + DAILY (drží deň
 * preletu), bez kroku späť. Atribúcia navyše: „Contains modified Copernicus
 * Sentinel data <rok>".
 * Výrez sa roztiahne na celé stupne (cache trafí aj pri malom pohybe), hrana
 * najviac 40° (inak 400). Bez tokenu 503 {error:'no_key'} — vrstva to prizná.
 * Cache: pamäť + disk (.gev-cache/gfw/), TTL 6 h (dáta sa menia raz denne),
 * serve-stale-on-error 48 h, single-flight na kľúč, zip do 24 MB, JSON do 32 MB.
 * Rozpočet: GFW_DAILY_REQUEST_BUDGET (predvolene 300 z povolených 50 000)
 * v .gev-cache/gfw/budget.json podľa UTC dňa; nad ním stale alebo 429.
 * Per-IP limit 20/min, globálne 60/min — vždy zapnutý (kľúčovaný upstream).
 * Upstream reporty idú za sebou a 429 sa raz zopakuje po Retry-After (GFW
 * neznesie súbežné reporty na jeden token, naživo 2026-09-13 pri AIS + SAR).
 * @returns {import('vite').Plugin}
 */
/**
 * AISHub cez aiscast (openwaters.io) — druhý, ONESKORENÝ zdroj lodí tam, kde
 * živý aisstream nevidí nič (Hormuz, Singapur, Mexický záliv…), 2026-09-15.
 * Zadanie: docs/drafts/ais-aishub-druhy-zdroj-zadanie.md.
 *
 * GET /api/aiscast/vessels?bbox=west,south,east,north
 *   → aiscast GET https://ais.openwaters.io/v1/vessels?bbox=south,west,north,east
 * Bez tokenu (čítanie je verejné, CORS otvorené) — do .env nič nepribúda.
 * Plocha > ~90 sq° sa odmietne (anonym strop aiscastu je ~100 sq°). Cache 60 s
 * na bbox v pamäti, in-flight dedupe, per-IP limit (ich strop je 120/min),
 * poctivý User-Agent. Živý aisstream stream OKO sa NEmení — toto je len HTTP
 * snímka výrezu.
 * @returns {import('vite').Plugin}
 */
function aiscastVesselsProxy() {
  const UPSTREAM = 'https://ais.openwaters.io/v1/vessels';
  const TTL_MS = 60_000;
  const TIMEOUT_MS = 20_000;
  const MAX_RESPONSE_BYTES = 24 * 1024 * 1024; // rušný prieliv ≈ 1 600 lodí
  const MEM_MAX = 96;
  // Ich limit je 120 req/min na adresu; držíme sa hlboko pod ním.
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 40, globalMax: 90 });
  /** @type {Map<string,{at:number,body:string}>} */
  const mem = new Map();
  const inFlight = new Map();

  function remember(key, entry) {
    mem.set(key, entry);
    if (mem.size > MEM_MAX) { const oldest = mem.keys().next().value; if (oldest !== undefined) mem.delete(oldest); }
  }
  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=45' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }

  async function fetchUpstream(bbox) {
    const upstream = await fetch(`${UPSTREAM}?bbox=${encodeURIComponent(aishubUpstreamBbox(bbox))}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/geo+json, application/json', 'User-Agent': AISHUB_USER_AGENT },
    });
    if (!upstream.ok) {
      const detail = await readResponseTextCapped(upstream, 4 * 1024).catch(() => '');
      const error = new Error(`aiscast HTTP ${upstream.status}${detail ? ` — ${detail.slice(0, 120)}` : ''}`);
      error.upstreamStatus = upstream.status;
      throw error;
    }
    const json = JSON.parse(await readResponseTextCapped(upstream, MAX_RESPONSE_BYTES));
    const { rows, attribution, counts } = normalizeAishubCollection(json);
    return {
      at: Date.now(),
      body: JSON.stringify({
        rows,
        meta: {
          source: 'AISHub via Open Waters AIS (aiscast)',
          delayed: true,
          attribution,
          counts,
          bbox,
          fetchedAt: Date.now(),
        },
      }),
    };
  }

  function install(middlewares) {
    middlewares.use('/api/aiscast/vessels', async (req, res) => {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'method_not_allowed' }), 'NONE'); return; }
      const url = new URL(req.url || '/', 'http://localhost');
      const bbox = parseAishubBbox(url.searchParams.get('bbox'));
      const problem = aishubBboxError(bbox, AISHUB_MAX_AREA_SQ_DEG);
      if (problem) { send(res, 400, JSON.stringify({ error: 'bad_bbox', detail: problem }), 'NONE'); return; }
      const key = `${bbox.west},${bbox.south},${bbox.east},${bbox.north}`;
      const now = Date.now();
      const cached = mem.get(key) || null;
      if (cached && now - cached.at < TTL_MS) { send(res, 200, cached.body, 'HIT'); return; }
      if (!limiter(clientKey(req))) {
        if (cached) { send(res, 200, cached.body, 'STALE-RATELIMIT'); return; }
        send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
      }
      const request = coalesceProxyRequest(inFlight, key, () => fetchUpstream(bbox));
      try {
        const fresh = await request.promise;
        remember(key, fresh);
        send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
      } catch (error) {
        if (cached) { send(res, 200, cached.body, 'STALE-ERROR'); return; }
        const status = Number.isInteger(error?.upstreamStatus) ? error.upstreamStatus : 502;
        send(res, status, JSON.stringify({ error: 'upstream', detail: error?.message || 'aiscast unavailable' }), 'NONE');
      }
    });
  }

  return {
    name: 'oko-aiscast-vessels',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function gfwPresenceProxy() {
  const TTL_MS = 6 * 60 * 60_000;
  const STALE_MAX_MS = 48 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 90_000; // celý záliv 19 s; rušné more so zipom aj dlhšie
  const MAX_RESPONSE_BYTES = 32 * 1024 * 1024; // záložný JSON denných buniek
  const MAX_ZIP_BYTES = 24 * 1024 * 1024; // hodinové bunky v ZIPe ≈ 20 000 lodí (záliv 6 146 lodí = 7,3 MB)
  const MEM_MAX_ENTRIES = 64;
  const DEFAULT_DAILY_BUDGET = 300;
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'gfw');
  const BUDGET_PATH = path.join(CACHE_DIR, 'budget.json');
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  /** @type {Map<string, {at:number, body:string}>} */
  const mem = new Map();
  const inFlight = new Map();
  let budget = null;

  const token = () => String(process.env.GFW_API_TOKEN || '').trim();
  const dailyBudget = () => {
    const n = Number(process.env.GFW_DAILY_REQUEST_BUDGET);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_DAILY_BUDGET;
  };
  const utcDay = () => new Date().toISOString().slice(0, 10);

  async function loadBudget() {
    if (budget) return budget;
    try {
      const parsed = JSON.parse(await fsp.readFile(BUDGET_PATH, 'utf8'));
      budget = parsed && parsed.date === utcDay() && Number.isFinite(parsed.count) ? parsed : { date: utcDay(), count: 0 };
    } catch { budget = { date: utcDay(), count: 0 }; }
    return budget;
  }
  async function spendBudget() {
    const b = await loadBudget();
    if (b.date !== utcDay()) { b.date = utcDay(); b.count = 0; }
    b.count += 1;
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(BUDGET_PATH, JSON.stringify(b), 'utf8'); } catch { /* best effort */ }
    return b;
  }
  const diskPath = (key) => path.join(CACHE_DIR, key.replace(/[^0-9A-Za-z_.@-]/g, '_') + '.json');
  async function readDisk(key) {
    try {
      const parsed = JSON.parse(await fsp.readFile(diskPath(key), 'utf8'));
      if (Number.isFinite(parsed?.at) && typeof parsed?.body === 'string') return parsed;
    } catch { /* miss */ }
    return null;
  }
  async function writeDisk(key, entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(diskPath(key), JSON.stringify(entry), 'utf8'); }
    catch (error) { console.warn('[gfw-proxy] cache write failed: ' + (error?.message || error)); }
  }
  function remember(key, entry) {
    mem.set(key, entry);
    if (mem.size > MEM_MAX_ENTRIES) { const oldest = mem.keys().next().value; if (oldest !== undefined) mem.delete(oldest); }
  }
  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=1800' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }

  /** Jedna správa upstream v danom režime a datasete → surové riadky (ešte nezlúčené po objektoch). */
  async function fetchReport(bbox, range, mode, dataset) {
    const b = await loadBudget();
    if (b.date === utcDay() && b.count >= dailyBudget()) {
      const error = new Error('daily budget exhausted'); error.code = 'BUDGET'; throw error;
    }
    await spendBudget();
    const started = Date.now();
    const upstream = await fetch(gfwReportUrl(range, { base: GFW_PRESENCE_API_BASE, mode, dataset }), {
      method: 'POST',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: {
        Authorization: 'Bearer ' + token(),
        'Content-Type': 'application/json',
        Accept: mode.format === 'CSV' ? 'application/zip, application/json' : 'application/json',
      },
      body: JSON.stringify({ geojson: gfwBboxPolygon(bbox) }),
    });
    if (!upstream.ok) {
      await readResponseTextCapped(upstream, 64 * 1024).catch(() => '');
      const error = new Error('upstream HTTP ' + upstream.status);
      error.upstreamStatus = upstream.status;
      const retryAfter = Number(upstream.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfterMs = retryAfter * 1000;
      throw error;
    }
    let rows;
    if (mode.format === 'CSV') {
      const zip = await readResponseBufferCapped(upstream, MAX_ZIP_BYTES);
      const csv = zipEntryText(zip, (name) => /\.csv$/i.test(name));
      if (csv === null) { const error = new Error('zip without CSV member'); error.code = 'BAD_ZIP'; throw error; }
      rows = parseGfwPresenceCsv(csv);
    } else {
      rows = normalizeGfwPresence(JSON.parse(await readResponseTextCapped(upstream, MAX_RESPONSE_BYTES)));
    }
    console.log('[gfw-proxy] ' + dataset.replace('public-global-', '').replace(':latest', '') + ' ' + mode.id + ' ' + range.from + '…' + range.to + ' ' + [bbox.west, bbox.south, bbox.east, bbox.north].join(',') + ': ' + rows.length + ' rows in ' + (Date.now() - started) + ' ms');
    return rows;
  }

  /**
   * GFW odmieta súbežné reporty na jeden token: naživo 2026-09-13 pri AIS a SAR
   * vrstve zapnutých naraz dostal druhý report upstream 429 a o 20 s neskôr
   * prešiel. Upstream reporty preto idú za sebou (jedna fronta pre oba plány)
   * a 429 sa raz zopakuje po Retry-After (2–20 s), nech vrstva nečaká na
   * ďalší pohyb kamery. Opakovaný pokus stojí ďalšiu jednotku denného rozpočtu.
   */
  const RETRY_429_MIN_MS = 2_000;
  const RETRY_429_MAX_MS = 20_000;
  let upstreamQueue = Promise.resolve();
  function fetchReportQueued(bbox, range, mode, dataset) {
    const run = upstreamQueue.then(async () => {
      try {
        return await fetchReport(bbox, range, mode, dataset);
      } catch (error) {
        if (error?.upstreamStatus !== 429) throw error;
        const wait = Math.min(RETRY_429_MAX_MS, Math.max(RETRY_429_MIN_MS, Number(error.retryAfterMs) || 5_000));
        console.warn('[gfw-proxy] upstream 429 for ' + dataset + ' — retrying once in ' + Math.round(wait / 1000) + ' s');
        await new Promise((resolve) => setTimeout(resolve, wait));
        return fetchReport(bbox, range, mode, dataset);
      }
    });
    upstreamQueue = run.catch(() => {});
    return run;
  }

  /**
   * Plán = dataset + hlavný a záložný režim + zlúčenie po objektoch + okno.
   * presence: hodinové bunky AIS za posledný úplný deň, záloha denné bunky,
   *   prázdny deň → krok späť.
   * sar: radarové detekcie Sentinel-1 za posledných 10 dní, záloha denné bunky
   *   s dňom preletu, bez kroku späť (okno má 10 dní).
   */
  const PLANS = Object.freeze({
    presence: Object.freeze({
      id: 'presence', dataset: GFW_PRESENCE_DATASET, primary: GFW_MODES.hourly, fallback: GFW_MODES.dayCell,
      stepBack: GFW_DAY_STEP_BACK_MAX, merge: latestGfwCellPerVessel,
      source: 'Global Fishing Watch · 4Wings public-global-presence', attribution: 'Powered by Global Fishing Watch.',
      cacheKey: (bbox, range) => gfwPresenceCacheKey(bbox, range), rangeFor: (now) => gfwPresenceDateRange(now),
    }),
    sar: Object.freeze({
      id: 'sar', dataset: GFW_SAR_DATASET, primary: GFW_MODES.hourly, fallback: GFW_MODES.sarDay,
      stepBack: 0, merge: latestGfwSarDetections,
      source: 'Global Fishing Watch · 4Wings public-global-sar-presence (Sentinel-1 SAR)',
      attribution: 'Powered by Global Fishing Watch. Contains modified Copernicus Sentinel data ' + new Date().getUTCFullYear() + '.',
      cacheKey: (bbox, range) => 'sar:' + gfwPresenceCacheKey(bbox, range), rangeFor: (now) => gfwSarDateRange(now),
    }),
  });

  /**
   * Hlavný režim = hodinové bunky 0,01° (ZIP). Priveľký zip alebo zip bez CSV
   * → záložný režim plánu (JSON, 0,1°). Prázdne okno → krok o deň späť, najviac
   * plan.stepBack (spracovanie GFW ešte nedobehlo).
   */
  async function fetchUpstream(bbox, requestedRange, plan) {
    let range = requestedRange;
    for (let step = 0; ; step++) {
      let mode = plan.primary;
      let fallback = null;
      let raw;
      try {
        raw = await fetchReportQueued(bbox, range, mode, plan.dataset);
      } catch (error) {
        if (error?.code !== 'RESPONSE_TOO_LARGE' && error?.code !== 'BAD_ZIP') throw error;
        fallback = error.code === 'RESPONSE_TOO_LARGE' ? 'too_large' : 'bad_zip';
        console.warn('[gfw-proxy] ' + plan.id + ' hourly report ' + fallback + ' — falling back to ' + plan.fallback.id + ' (0.1°)');
        mode = plan.fallback;
        raw = await fetchReportQueued(bbox, range, mode, plan.dataset);
      }
      if (!raw.length && step < plan.stepBack) {
        console.warn('[gfw-proxy] ' + plan.id + ': no rows for ' + range.day + ' — trying the previous day');
        range = gfwPreviousDayRange(range);
        continue;
      }
      const rows = plan.merge(raw);
      let latestSeen = null;
      for (const r of rows) if (Number.isFinite(r.lastSeen) && (latestSeen === null || r.lastSeen > latestSeen)) latestSeen = r.lastSeen;
      const body = JSON.stringify({
        rows,
        meta: {
          range: { from: range.from, to: range.to }, day: range.day, requestedDay: requestedRange.day, days: range.days ?? 1,
          latestSeen, latestDay: latestSeen === null ? null : new Date(latestSeen).toISOString().slice(0, 10),
          delayHours: GFW_PRESENCE_DELAY_HOURS, bbox, cellDeg: mode.cellDeg, mode: mode.id, fallback, dataset: plan.dataset,
          source: plan.source, license: 'CC BY-NC 4.0', attribution: plan.attribution,
          fetchedAt: Date.now(),
        },
      });
      return { at: Date.now(), body };
    }
  }

  function install(middlewares) {
    const handleReport = (plan) => async (req, res) => {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
      if (!token()) { send(res, 503, JSON.stringify({ error: 'no_key', detail: 'GFW_API_TOKEN missing' }), 'NONE'); return; }
      const url = new URL(req.url || '/', 'http://localhost');
      const parsed = parseGfwBbox(url.searchParams.get('bbox'));
      const problem = gfwBboxError(parsed);
      if (problem) { send(res, 400, JSON.stringify({ error: 'bad_bbox', detail: problem }), 'NONE'); return; }
      const bbox = quantizeGfwBbox(parsed);
      const range = plan.rangeFor(Date.now());
      const key = plan.cacheKey(bbox, range);
      const now = Date.now();
      let cached = mem.get(key) || null;
      if (!cached) { cached = await readDisk(key); if (cached) remember(key, cached); }
      if (cached && now - cached.at < TTL_MS) { send(res, 200, cached.body, 'HIT'); return; }
      if (!limiter(clientKey(req))) {
        if (cached) { send(res, 200, cached.body, 'STALE-RATELIMIT'); return; }
        send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
      }
      const stale = cached && now - cached.at < STALE_MAX_MS ? cached : null;
      const request = coalesceProxyRequest(inFlight, key, () => fetchUpstream(bbox, range, plan));
      try {
        const fresh = await request.promise;
        remember(key, fresh);
        void writeDisk(key, fresh);
        send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
      } catch (error) {
        if (stale) {
          if (!request.shared) console.warn('[gfw-proxy] ' + plan.id + ' refresh failed (' + (error?.message || error) + ') — serving stale cache');
          send(res, 200, stale.body, 'STALE-ERROR');
          return;
        }
        if (error?.code === 'BUDGET') { send(res, 429, JSON.stringify({ error: 'budget' }), 'NONE'); return; }
        const status = Number.isInteger(error?.upstreamStatus) ? error.upstreamStatus : 502;
        send(res, status, JSON.stringify({ error: 'upstream', detail: status === 502 ? 'Global Fishing Watch unavailable' : 'upstream HTTP ' + status }), 'NONE');
      }
    };
    middlewares.use('/api/gfw/presence', handleReport(PLANS.presence));
    middlewares.use('/api/gfw/sar', handleReport(PLANS.sar));
    middlewares.use('/api/gfw/status', async (req, res) => {
      const b = await loadBudget();
      // tokenLength je diagnostika bez tajomstva: proces mohol načítať .env pred
      // zápisom tokenu (Vite pri zmene .env nereštartoval, 2026-09-12) a potom
      // posiela zástupný text → upstream 401, hoci súbor je už správny.
      send(res, 200, JSON.stringify({ hasKey: Boolean(token()), tokenLength: token().length, dailyCount: b.date === utcDay() ? b.count : 0, budget: dailyBudget(), date: utcDay(), delayHours: GFW_PRESENCE_DELAY_HOURS, day: gfwPresenceDateRange(Date.now()).day, mode: GFW_MODES.hourly.id, zipMaxBytes: MAX_ZIP_BYTES, sar: { days: GFW_SAR_WINDOW_DAYS, range: gfwSarDateRange(Date.now()) } }), 'NONE');
    });
  }

  return {
    name: 'gfw-presence-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Logá aerolínií a výrobcov lietadiel pre kartu (2026-09-12, používateľ:
 * „aj logá spoločnosti a výrobcu lietadiel" → „Wikimedia Commons cez
 * cachovanú proxy").
 *
 *   GET /api/logo?kind=airline|manufacturer&name=<meno alebo titul>
 *     → { ok:true, kind, name, title, file, license, author, descriptionUrl,
 *         url:'/api/logo/img/<id>.png', width, height }
 *     → { ok:false, reason:'no_logo'|'not_commons'|'license'|'bad_request' }
 *   GET /api/logo/img/<id>.png  — PNG náhľad z Commons, cache 30 dní
 *
 * Postup: wikitext stránky na en.wikipedia (kandidáti titulov, potom
 * fulltext search) → infobox `| logo =` → File: na Commons (imagerepository
 * musí byť `shared`, nie lokálny fair-use súbor) → licencia z extmetadata
 * (len PD / CC0 / CC BY / CC BY-SA, viď logoResolve.acceptableLogoLicense)
 * → thumb PNG 240 px. Každý dopyt nesie User-Agent s kontaktom (politika
 * Wikimedia Foundation). Cache: pamäť + disk .gev-cache/logos/ (30 d,
 * negatívna 7 d), single-flight, limiter 20/min/IP. Bez kľúča, bez ceny.
 * @returns {import('vite').Plugin}
 */
function logoProxy() {
  const TTL_MS = 30 * 24 * 3600_000;
  const NEG_TTL_MS = 7 * 24 * 3600_000;
  const MAX_JSON_BYTES = 4 * 1024 * 1024;
  const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'logos');
  const WIKI_API = 'https://en.wikipedia.org/w/api.php';
  // Politika Wikimedia (User-Agent Policy, čítané 2026-09-12): „Client
  // name/version (contact information) library/framework name/version";
  // odporúča reťazec „bot" v UA; bez kontaktu „may be blocked without notice".
  const USER_AGENT = 'OKO-logo-bot/0.1 (https://github.com/vladouh76; vladouh76@gmail.com) node-fetch';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const mem = new Map();
  const inFlight = new Map();
  const idOf = (key) => createHash('sha1').update(key).digest('hex').slice(0, 16);
  const metaPath = (id) => path.join(CACHE_DIR, id + '.json');
  const imgPath = (id) => path.join(CACHE_DIR, id + '.png');

  async function wiki(params) {
    const url = WIKI_API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
    const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    const text = await readResponseTextCapped(r, MAX_JSON_BYTES);
    if (!r.ok) { const e = new Error('wikipedia HTTP ' + r.status); e.upstreamStatus = r.status; throw e; }
    return JSON.parse(text);
  }
  async function pagesWikitext(titles) {
    if (!titles.length) return [];
    const j = await wiki({ action: 'query', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: titles.join('|') });
    return Array.isArray(j?.query?.pages) ? j.query.pages : [];
  }
  async function searchTitles(q) {
    const j = await wiki({ action: 'query', list: 'search', srsearch: q, srlimit: '3', srnamespace: '0' });
    return (j?.query?.search || []).map((r) => r.title).filter(Boolean);
  }
  async function fileInfo(file) {
    const j = await wiki({ action: 'query', titles: 'File:' + file, prop: 'imageinfo', iiprop: 'url|extmetadata|mime|size', iiurlwidth: '240' });
    const page = (j?.query?.pages || [])[0];
    return { repo: page?.imagerepository || '', info: page?.imageinfo?.[0] || null, missing: page?.missing === true };
  }
  const logoFromPages = (pages) => {
    for (const p of pages) {
      if (!p || p.missing) continue;
      const file = infoboxLogoFile(p?.revisions?.[0]?.slots?.main?.content || '');
      if (file) return { file, title: p.title };
    }
    return null;
  };

  async function resolveLogo(kind, name) {
    const candidates = kind === 'manufacturer' ? [name] : airlineTitleCandidates(name);
    let hit = logoFromPages(await pagesWikitext(candidates));
    if (!hit) {
      const titles = await searchTitles(kind === 'manufacturer' ? name + ' aircraft manufacturer' : name + ' airline');
      hit = logoFromPages(await pagesWikitext(titles.filter((t) => !candidates.includes(t))));
    }
    if (!hit) return { ok: false, reason: 'no_logo' };
    // Súbor z Commons je z pohľadu en.wikipedia „missing" (lokálne neexistuje),
    // imagerepository 'shared' + imageinfo ale prídu — preto sa `missing` neberie.
    const { repo, info } = await fileInfo(hit.file);
    if (!info) return { ok: false, reason: 'no_logo', title: hit.title, file: hit.file };
    if (repo !== 'shared') return { ok: false, reason: 'not_commons', title: hit.title, file: hit.file };
    const license = String(info?.extmetadata?.LicenseShortName?.value || '').trim();
    if (!acceptableLogoLicense(license)) return { ok: false, reason: 'license', title: hit.title, file: hit.file, license };
    const src = info.thumburl || info.url;
    if (!src) return { ok: false, reason: 'no_logo', title: hit.title, file: hit.file };
    const r = await fetch(src, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20_000) });
    const buf = await readResponseBufferCapped(r, MAX_IMAGE_BYTES);
    if (!r.ok) { const e = new Error('commons HTTP ' + r.status); e.upstreamStatus = r.status; throw e; }
    const id = idOf(kind + ':' + normalizeLogoName(name));
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    await fsp.writeFile(imgPath(id), buf);
    return {
      ok: true, kind, name, title: hit.title, file: hit.file, license,
      author: stripHtml(info?.extmetadata?.Artist?.value || ''),
      descriptionUrl: info.descriptionurl || '',
      url: '/api/logo/img/' + id + '.png',
      width: info.thumbwidth || info.width || null,
      height: info.thumbheight || info.height || null,
    };
  }

  function send(res, status, body, cacheState, contentType = 'application/json') {
    res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': status === 200 ? 'public, max-age=86400' : 'no-store', 'X-GEV-Cache': cacheState });
    res.end(body);
  }

  function install(middlewares) {
    middlewares.use('/api/logo/img', async (req, res) => {
      const m = /^\/([0-9a-f]{16})\.png$/.exec(new URL(req.url || '/', 'http://localhost').pathname);
      if (!m) { send(res, 404, JSON.stringify({ error: 'not_found' }), 'NONE'); return; }
      try {
        const buf = await fsp.readFile(imgPath(m[1]));
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800', 'X-GEV-Cache': 'HIT' });
        res.end(buf);
      } catch { send(res, 404, JSON.stringify({ error: 'not_found' }), 'NONE'); }
    });
    middlewares.use('/api/logo', async (req, res) => {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname !== '/' && url.pathname !== '') { send(res, 404, JSON.stringify({ error: 'not_found' }), 'NONE'); return; }
      const kind = String(url.searchParams.get('kind') || '').trim();
      const name = String(url.searchParams.get('name') || '').trim().slice(0, 80);
      if (!['airline', 'manufacturer'].includes(kind) || !name) { send(res, 400, JSON.stringify({ ok: false, reason: 'bad_request' }), 'NONE'); return; }
      const key = kind + ':' + normalizeLogoName(name);
      const id = idOf(key);
      const now = Date.now();
      let cached = mem.get(key) || null;
      if (!cached) {
        try { const parsed = JSON.parse(await fsp.readFile(metaPath(id), 'utf8')); if (Number.isFinite(parsed?.at)) { cached = parsed; mem.set(key, cached); } } catch { /* miss */ }
      }
      // Negatíva: „nemá logo" sa mení s Wikipédiou (1 deň), zamietnutá licencia
      // alebo lokálny fair-use súbor sú stabilné (7 dní).
      const negTtl = cached?.body?.reason === 'no_logo' ? 24 * 3600_000 : NEG_TTL_MS;
      if (cached && now - cached.at < (cached.body.ok ? TTL_MS : negTtl)) { send(res, 200, JSON.stringify(cached.body), 'HIT'); return; }
      if (!limiter(clientKey(req))) {
        if (cached) { send(res, 200, JSON.stringify(cached.body), 'STALE-RATELIMIT'); return; }
        send(res, 429, JSON.stringify({ ok: false, reason: 'rate_limited' }), 'NONE'); return;
      }
      const request = coalesceProxyRequest(inFlight, key, async () => {
        const body = await resolveLogo(kind, name);
        const entry = { at: Date.now(), body };
        mem.set(key, entry);
        try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(metaPath(id), JSON.stringify(entry), 'utf8'); } catch { /* best effort */ }
        return entry;
      });
      // Strop na celý resolve: zaseknutý zdieľaný sľub (naživo 2026-09-12 po
      // reštarte Vite visel „Airbus" donekonečna) sa po 45 s zahodí, nech
      // ďalší dopyt skúsi znova namiesto čakania na nikdy nesplnený sľub.
      let timer = null;
      const guard = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('logo resolve timeout'), { code: 'TIMEOUT' })), 45_000); });
      try {
        const fresh = await Promise.race([request.promise, guard]);
        send(res, 200, JSON.stringify(fresh.body), request.shared ? 'INFLIGHT' : 'MISS');
      } catch (error) {
        if (error?.code === 'TIMEOUT') inFlight.delete(key);
        if (cached) { send(res, 200, JSON.stringify(cached.body), 'STALE-ERROR'); return; }
        const status = error?.code === 'TIMEOUT' ? 504 : (Number.isInteger(error?.upstreamStatus) && error.upstreamStatus === 429 ? 429 : 502);
        send(res, status, JSON.stringify({ ok: false, reason: 'upstream', detail: String(error?.message || error).replace(/[?&]key=[^&\s]+/g, '') }), 'NONE');
      } finally {
        clearTimeout(timer);
      }
    });
  }

  return {
    name: 'logo-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * TomTom traffic-flow vector-tile proxy with a daily budget governor.
 *
 * Upstream: https://api.tomtom.com/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.pbf
 * (style `relative`; the response is an UNCOMPRESSED Mapbox Vector Tile, layer
 * "Traffic flow"). The key comes from TOMTOM_API_KEY server-side only — the
 * browser fetches same-origin `/api/tomtom/flow/{z}/{x}/{y}.pbf`.
 *
 * Cache: memory + disk (.gev-cache/tomtom/), TTL 120 s (traffic is fresh
 * data), single-flight per tile, serve-stale-on-failure — the celestrakProxy
 * pattern. Cache hits never count against the budget.
 *
 * Budget governor (mirrors the OpenSky credit-governor philosophy — last-good
 * data beats a dead layer): a persistent counter (.gev-cache/tomtom/budget.json,
 * keyed by UTC date, reset on day change) counts upstream fetch attempts
 * against a soft cap (TOMTOM_DAILY_TILE_BUDGET, default 40,000 of the free
 * tier's ~50k/day). Over the cap the proxy serves stale tiles when available,
 * else 429 {error:'budget'}.
 *
 * GET /api/tomtom/status → {hasKey, dailyCount, budget, date}. Keyless mode:
 * status reports hasKey:false and the tile endpoint 503s {error:'no_key'}
 * without touching upstream — the traffic layer then stays in simulation mode.
 *
 * @returns {import('vite').Plugin}
 */
function tomtomProxy() {
  const TILE_TTL_MS = 120_000;
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'tomtom');
  const BUDGET_PATH = path.join(CACHE_DIR, 'budget.json');
  const DEFAULT_DAILY_BUDGET = 40000;
  const MEM_MAX_ENTRIES = 256;
  const UPSTREAM_TIMEOUT_MS = 15000;

  /** @type {Map<string, {at:number, buf:Buffer}>} tile key `z/x/y` -> cached tile (kept past TTL for serve-stale). */
  const mem = new Map();
  /** @type {Map<string, Promise<{at:number, buf:Buffer}|null>>} single-flight per tile. */
  const inflight = new Map();

  /** @type {{date:string, count:number}|null} lazily-loaded persistent counter. */
  let budget = null;
  let budgetLoaded = false;

  function dailyBudgetLimit() {
    const raw = Number.parseInt(process.env.TOMTOM_DAILY_TILE_BUDGET || '', 10);
    return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_DAILY_BUDGET;
  }

  async function loadBudgetOnce() {
    if (budgetLoaded) return;
    budgetLoaded = true;
    try {
      const parsed = JSON.parse(await fsp.readFile(BUDGET_PATH, 'utf8'));
      if (parsed && typeof parsed.date === 'string' && Number.isFinite(parsed.count)) {
        budget = parsed;
      }
    } catch { /* no budget file yet */ }
  }

  async function persistBudget() {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      await fsp.writeFile(BUDGET_PATH, JSON.stringify(budget), 'utf8');
    } catch (err) {
      console.warn('[tomtom-proxy] budget write failed:', err?.message || err);
    }
  }

  /** Roll the counter to today (UTC) and return it. */
  function currentBudget() {
    budget = normalizeTomTomBudget(budget, tomtomUtcDayKey());
    return budget;
  }

  /** Count one upstream fetch attempt against today's budget (async persist). */
  function recordUpstreamFetch() {
    currentBudget().count += 1;
    void persistBudget();
  }

  const tilePath = (key) => path.join(CACHE_DIR, `flow-${key.replaceAll('/', '-')}.pbf`);

  /** Disk-cache read; tile age comes from the file's mtime. */
  async function readDiskTile(key) {
    try {
      const [stat, buf] = await Promise.all([
        fsp.stat(tilePath(key)),
        fsp.readFile(tilePath(key)),
      ]);
      return { at: stat.mtimeMs, buf };
    } catch { return null; }
  }

  async function writeDiskTile(key, buf) {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      await fsp.writeFile(tilePath(key), buf);
    } catch (err) {
      console.warn(`[tomtom-proxy] tile cache write failed for ${key}:`, err?.message || err);
    }
  }

  /** LRU-ish memory insert (Map preserves insertion order; evict the oldest). */
  function memSet(key, entry) {
    if (!mem.has(key) && mem.size >= MEM_MAX_ENTRIES) {
      const oldest = mem.keys().next().value;
      mem.delete(oldest);
    }
    mem.set(key, entry);
  }

  async function fetchUpstream(z, x, y) {
    const url = 'https://api.tomtom.com/traffic/map/4/tile/flow/relative/'
      + `${z}/${x}/${y}.pbf?key=${encodeURIComponent(process.env.TOMTOM_API_KEY)}`;
    recordUpstreamFetch(); // attempts count — upstream bills the request either way
    const res = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) throw new Error('empty tile body');
    return buf;
  }

  return {
    name: 'tomtom-proxy',
    configureServer(server) {
      server.middlewares.use('/api/tomtom', async (req, res) => {
        // Sanitized responses only (proxy/security baseline): no upstream
        // error details, and never echo the key or the upstream URL.
        const sendJson = (status, obj, extraHeaders = {}) => {
          if (res.headersSent) return;
          res.writeHead(status, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            ...extraHeaders,
          });
          res.end(JSON.stringify(obj));
        };
        const sendTile = (buf, cacheStatus) => {
          if (res.headersSent) return;
          res.writeHead(200, {
            'Content-Type': 'application/x-protobuf',
            'Cache-Control': 'no-store',
            'x-tomtom-cache': cacheStatus,
          });
          res.end(buf);
        };

        try {
          await loadBudgetOnce();
          const urlPath = String(req.url || '').split('?')[0];

          if (urlPath === '/status') {
            const hasKey = Boolean(process.env.TOMTOM_API_KEY);
            const b = currentBudget();
            sendJson(200, { hasKey, dailyCount: b.count, budget: dailyBudgetLimit(), date: b.date });
            return;
          }

          const m = urlPath.match(/^\/flow\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
          if (!m) {
            sendJson(404, { error: 'not_found' });
            return;
          }
          const z = Number(m[1]);
          const x = Number(m[2]);
          const y = Number(m[3]);
          if (!isValidTomTomTile(z, x, y)) {
            sendJson(400, { error: 'invalid_tile' });
            return;
          }
          if (!process.env.TOMTOM_API_KEY) {
            sendJson(503, { error: 'no_key' });
            return;
          }

          const key = `${z}/${x}/${y}`;
          const now = Date.now();

          let entry = mem.get(key);
          if (!entry) {
            entry = await readDiskTile(key);
            if (entry) memSet(key, entry);
          }
          // Fresh cache hit — never counts against the budget.
          if (entry && now - entry.at < TILE_TTL_MS) {
            sendTile(entry.buf, 'HIT');
            return;
          }

          // Budget governor: over the soft cap, last-good data beats a dead layer.
          if (isTomTomOverBudget(currentBudget(), dailyBudgetLimit())) {
            if (entry) {
              sendTile(entry.buf, 'STALE-BUDGET');
            } else {
              sendJson(429, { error: 'budget' });
            }
            return;
          }

          // Stale or missing → refresh, single-flight per tile.
          if (!inflight.has(key)) {
            inflight.set(key, fetchUpstream(z, x, y)
              .then(async (buf) => {
                const fresh = { at: Date.now(), buf };
                memSet(key, fresh);
                await writeDiskTile(key, buf);
                return fresh;
              })
              .catch((err) => {
                console.warn(`[tomtom-proxy] ${key} fetch failed (${err?.message || err}) — serving stale if any`);
                return null;
              })
              .finally(() => inflight.delete(key)));
          }
          const fresh = await inflight.get(key);
          if (fresh) {
            sendTile(fresh.buf, 'MISS');
          } else if (entry) {
            sendTile(entry.buf, 'STALE-ERROR'); // upstream down — stale beats empty
          } else {
            sendJson(502, { error: 'upstream' });
          }
        } catch (err) {
          console.warn('[tomtom-proxy] error:', err?.message || err);
          sendJson(500, { error: 'proxy' });
        }
      });
    },
  };
}

/**
 * NASA FIRMS live active-fire proxy with a memory + disk cache.
 * Upstream: https://firms.modaps.eosdis.nasa.gov/api/area/csv/{KEY}/{SOURCE}/world/2
 *
 * Merges three VIIRS NRT sources (NOAA-20, NOAA-21, Suomi-NPP — independent
 * satellites, no cross-source dedup) fetched sequentially with `days=2`
 * (`days=1` means "current UTC day", nearly empty just after 00:00Z) and
 * clamps to the trailing 24 h via src/data/firmsCsv.js. FIRMS quota is
 * 5,000 transactions / 10 min per MAP_KEY, so the cache is the point:
 * TTL 30 min, single-flight refresh, serve-stale-on-failure, and a
 * fresh-enough disk cache (.gev-cache/firms.json) prevents ANY upstream
 * fetch across dev-server restarts. Pattern mirrors celestrakProxy.
 *
 * Routes:
 *   GET /api/firms        → {fetchedAt, stale, ttlMs, sources, count, fires}
 *   GET /api/firms/status → {hasKey, lastFetch, count, stale, ttlMs, transactions}
 *
 * Keyless (no FIRMS_MAP_KEY): /api/firms → 503 {error:'no_key'}; status →
 * {hasKey:false}. Upstream is never touched without a key.
 *
 * @returns {import('vite').Plugin}
 */
/**
 * SHMÚ precipitation radar proxy — Slovak national composite (OKO fork).
 *
 * Upstream: opendata.shmu.sk (CC BY 4.0, keyless, no registration —
 * DATA_SOURCES.md). Reflectivity composites (quantity DBZH), ODIM_H5, one
 * ~30–40 KB file every 5 minutes at a deterministic path
 *   …/skcomp/<product>/YYYYMMDD/<prefix>_C_LZIB_YYYYMMDDHHMM00.hdf
 * so refresh probes recent 5-minute slots directly (publication lags about
 * a minute) instead of scraping directory listings. Default product is
 * cappi2km (see PRODUCTS below for why zmax is not the default).
 *
 * Decode: jsfive (pure-JS HDF5) reads the grid; shmuRadarGrid.js despeckles
 * isolated clear-air cells, resamples Mercator rows to linear latitude,
 * colorizes dBZ, and softens echoes into readable blobs; a minimal PNG
 * encoder (node:zlib, filter 0) emits the overlay image. TTL matches the 5-minute
 * product cadence; single-flight refresh; disk cache under .gev-cache/
 * survives restarts; serve-stale keeps the last good frame (flagged `stale`)
 * through upstream hiccups. Pattern mirrors firmsProxy.
 *
 * Routes:
 *   GET /api/shmu/radar                → {ok, product, iso, bounds, echoPixels,
 *                                         stale, ttlMs, png, frames[]}
 *   GET /api/shmu/radar/latest.png     → image/png, no-store
 *   GET /api/shmu/radar/frame/<iso>.png→ image/png, immutable (animation ring)
 */
function shmuRadarProxy() {
  const TTL_MS = 5 * 60_000;
  const SLOT_MS = 5 * 60_000;
  /** Slots probed per refresh: the latest + 6 back (~35 min of lag/gap cover). */
  const MAX_SLOT_LOOKBACK = 7;
  /** Animation ring: last N frames (~30 min) served as immutable per-ISO PNGs. */
  const FRAME_KEEP = 7;
  const FETCH_TIMEOUT_MS = 15_000;
  /** Sanity cap — zmax files run ~40 KB; anything huge is not this product. */
  const MAX_HDF_BYTES = 8 * 1024 * 1024;
  /** Product older than this (vs now) is flagged stale for the layer UI. */
  const STALE_AFTER_MS = 20 * 60_000;
  /**
   * Composite products by filename prefix. Default is cappi2km (reflectivity
   * at 2 km altitude): the column-max zmax product amplifies nocturnal
   * bird/insect migration and mountain-ridge clutter into country-wide
   * speckle that no neighbor filter can remove (measured 2026-08-30 21:30
   * local: 6 966 despeckled echo px on zmax vs 1 769 on cappi2km for the
   * same dry-evening slot — docs/SK-NOTES.md). The trade-off — shallow
   * drizzle below 2 km can be missed — is the right one for a situational
   * overlay; set SHMU_RADAR_PRODUCT=zmax to get the column max back.
   */
  const PRODUCTS = { cappi2km: 'T_PANV22', zmax: 'T_PABV22' };
  const PRODUCT = Object.hasOwn(PRODUCTS, process.env.SHMU_RADAR_PRODUCT)
    ? process.env.SHMU_RADAR_PRODUCT
    : 'cappi2km';
  const FILE_PREFIX = PRODUCTS[PRODUCT];
  const BASE_URL = `https://opendata.shmu.sk/meteorology/weather/radar/composite/skcomp/${PRODUCT}`;
  // TLS (2026-09-07, radar bol od 1. 9. STALE): opendata.shmu.sk posiela len
  // koncový certifikát bez medzičlánku (Sectigo Public Server Authentication
  // CA DV R36). Prehliadač aj curl si ho dotiahnu cez AIA URL, Node nie →
  // UNABLE_TO_VERIFY_LEAF_SIGNATURE na každom slote. Medzičlánok je VEREJNÝ
  // certifikát pribalený v config/ca/ (pôvod a odtlačok v SOURCE.md) a pridaný
  // k systémovým koreňom — overenie ostáva prísne, nič sa neignoruje.
  const EXTRA_CA_PATH = path.join(__dirname, 'config', 'ca', 'sectigo-public-server-authentication-ca-dv-r36.pem');
  let extraCa = null;
  try {
    extraCa = fs.readFileSync(EXTRA_CA_PATH, 'utf8');
  } catch {
    console.warn('[shmu-radar] extra CA certificate missing — relying on Node roots only:', EXTRA_CA_PATH);
  }
  const upstreamAgent = new https.Agent({
    keepAlive: true,
    ca: extraCa ? [...tls.rootCertificates, extraCa] : undefined,
  });
  /**
   * GET one upstream product with the extended CA set, a hard timeout and a
   * byte cap (destroys the socket past `maxBytes`). Resolves to a minimal
   * fetch-like shape so the refresh loop below stays unchanged; network
   * errors reject with `cause.code` like undici for the same log line.
   */
  function fetchUpstream(url, { timeoutMs, maxBytes }) {
    return new Promise((resolve, reject) => {
      const req = https.get(url, { agent: upstreamAgent, headers: { 'user-agent': 'OKO/dev shmu-radar-proxy' } }, (res) => {
        const chunks = [];
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > maxBytes) {
            req.destroy(Object.assign(new Error(`oversized product (> ${maxBytes} B)`), { cause: { code: 'OVERSIZED' } }));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          resolve({
            status: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 300,
            arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
          });
        });
        res.on('error', reject);
      });
      req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error('timeout'), { cause: { code: 'ETIMEDOUT' } })));
      req.on('error', (err) => reject(err.cause ? err : Object.assign(new Error('fetch failed'), { cause: err })));
    });
  }
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache');
  const META_PATH = path.join(CACHE_DIR, 'shmu-radar.json');
  const framePngPath = (iso) => path.join(CACHE_DIR, `shmu-radar-${String(iso).replace(/[:]/g, '')}.png`);

  /** Animation ring, ASC by iso. Each: {iso, at, bounds, echoPixels, width, height, png: Buffer}.
   * @type {Array<object>} */
  let frames = [];
  const latestFrame = () => (frames.length ? frames[frames.length - 1] : null);
  let diskChecked = false;
  /** @type {?Promise<void>} single-flight refresh */
  let inflight = null;
  /** jsfive is CJS — loaded lazily so config evaluation stays light. */
  let _jsfive = null;
  const getJsfive = () => {
    if (!_jsfive) _jsfive = createRequire(import.meta.url)('jsfive');
    return _jsfive;
  };

  function pngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
    return Buffer.concat([len, typeBuf, data, crc]);
  }

  /** Minimal RGBA→PNG (8-bit, filter 0). Sparse radar frames deflate well. */
  function encodePng(rgba, width, height) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // color type RGBA
    const stride = width * 4;
    const filtered = Buffer.alloc((stride + 1) * height);
    const src = Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    for (let row = 0; row < height; row++) {
      src.copy(filtered, row * (stride + 1) + 1, row * stride, (row + 1) * stride);
    }
    return Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', ihdr),
      pngChunk('IDAT', zlib.deflateSync(filtered, { level: 6 })),
      pngChunk('IEND', Buffer.alloc(0)),
    ]);
  }

  /** Candidate product slots, newest first (UTC, floor to 5 min). */
  function candidateSlots(nowMs) {
    const slots = [];
    const floored = Math.floor(nowMs / SLOT_MS) * SLOT_MS;
    for (let k = 0; k < MAX_SLOT_LOOKBACK; k++) {
      const d = new Date(floored - k * SLOT_MS);
      const p = (n) => String(n).padStart(2, '0');
      const ymd = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
      const hm = `${p(d.getUTCHours())}${p(d.getUTCMinutes())}`;
      slots.push({
        iso: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:00Z`,
        url: `${BASE_URL}/${ymd}/${FILE_PREFIX}_C_LZIB_${ymd}${hm}00.hdf`,
      });
    }
    return slots;
  }

  /** HDF5 bytes → cache entry (decode + colorize + PNG). Throws on bad input. */
  function decodeEntry(arrayBuffer) {
    const hdf5 = getJsfive();
    const file = new hdf5.File(arrayBuffer, 'shmu-zmax.hdf');
    const meta = normalizeOdimComposite({
      where: file.get('where')?.attrs || {},
      datasetWhat: file.get('dataset1/what')?.attrs || {},
    });
    const what = file.get('what')?.attrs || {};
    const iso = odimTimestampIso(what.date, what.time);
    if (!iso) throw new Error('ODIM composite: missing what/date+time');
    const value = file.get('dataset1/data1/data')?.value;
    const raw = value instanceof Uint8Array ? value : Uint8Array.from(value || []);
    const { rgba, echoPixels } = renderZmax(raw, meta);
    return {
      at: Date.now(),
      iso,
      bounds: meta.bounds,
      echoPixels,
      width: meta.width,
      height: meta.height,
      png: encodePng(rgba, meta.width, meta.height),
    };
  }

  async function readDiskOnce() {
    if (diskChecked) return;
    diskChecked = true;
    try {
      const parsed = JSON.parse(await fsp.readFile(META_PATH, 'utf8'));
      const restored = [];
      for (const entry of parsed?.frames || []) {
        if (!entry?.iso || !entry?.bounds) continue;
        try {
          restored.push({ ...entry, png: await fsp.readFile(framePngPath(entry.iso)) });
        } catch { /* frame png pruned/missing — skip */ }
      }
      restored.sort((a, b) => a.iso.localeCompare(b.iso));
      if (restored.length) {
        // Same contiguous-window rule as refreshUpstream — a disk cache from
        // hours ago must not smuggle stale frames into a fresh ring.
        const latestMs = Date.parse(restored[restored.length - 1].iso);
        const windowMs = (FRAME_KEEP - 1) * SLOT_MS;
        frames = restored
          .filter((f) => latestMs - Date.parse(f.iso) <= windowMs)
          .slice(-FRAME_KEEP);
      }
    } catch { /* no disk cache yet */ }
  }

  async function writeDisk(prunedIsos) {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      for (const frame of frames) {
        await fsp.writeFile(framePngPath(frame.iso), frame.png);
      }
      const index = frames.map(({ png, ...meta }) => meta);
      await fsp.writeFile(META_PATH, JSON.stringify({ frames: index }), 'utf8');
      for (const iso of prunedIsos) {
        await fsp.rm(framePngPath(iso), { force: true }).catch(() => {});
      }
    } catch (err) {
      console.warn('[shmu-radar] cache write failed:', err?.message || err);
    }
  }

  /**
   * Fill the animation ring: fetch every candidate slot the ring is missing
   * (newest-first). Cold start pulls up to FRAME_KEEP ~40 KB files once;
   * steady state fetches exactly the one new slot per 5 minutes. A slot that
   * 404s (not published yet / gap) is simply absent from the loop.
   */
  async function refreshUpstream() {
    const have = new Set(frames.map((f) => f.iso));
    let added = false;
    for (const slot of candidateSlots(Date.now())) {
      if (have.has(slot.iso)) continue;
      try {
        const res = await fetchUpstream(slot.url, { timeoutMs: FETCH_TIMEOUT_MS, maxBytes: MAX_HDF_BYTES });
        if (res.status === 404) continue; // slot not published (yet)
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        if (buf.byteLength > MAX_HDF_BYTES) throw new Error(`oversized product (${buf.byteLength} B)`);
        const entry = decodeEntry(buf);
        frames.push(entry);
        added = true;
      } catch (err) {
        // undici wraps network errors: the actionable code lives in `cause`.
        const cause = err?.cause ? ` (${err.cause.code || err.cause.message})` : '';
        console.warn(`[shmu-radar] ${slot.url.slice(-27)} failed:`, `${err?.message || err}${cause}`);
      }
    }
    if (!added && !frames.length) {
      console.warn('[shmu-radar] no slot within lookback — serving cache if any');
      return;
    }
    frames.sort((a, b) => a.iso.localeCompare(b.iso));
    // The ring is a CONTIGUOUS recent window, not "newest 7 ever seen": after
    // an idle stretch (dev server left running overnight) old frames would
    // otherwise survive next to fresh ones and the loop would jump hours.
    const latestMs = Date.parse(frames[frames.length - 1].iso);
    const windowMs = (FRAME_KEEP - 1) * SLOT_MS;
    const keep = frames.filter((f) => latestMs - Date.parse(f.iso) <= windowMs);
    const pruned = frames.filter((f) => !keep.includes(f)).map((f) => f.iso);
    frames = keep.slice(-FRAME_KEEP);
    if (added || pruned.length) await writeDisk(pruned);
  }

  async function ensureFresh() {
    await readDiskOnce();
    const latest = latestFrame();
    if (latest && Date.now() - latest.at < TTL_MS) return;
    if (!inflight) {
      inflight = refreshUpstream().finally(() => { inflight = null; });
    }
    await inflight;
  }

  const frameUrl = (iso) => `/api/shmu/radar/frame/${encodeURIComponent(iso)}.png`;

  function buildMeta() {
    const latest = latestFrame();
    const stale = Date.now() - Date.parse(latest.iso) > STALE_AFTER_MS;
    return {
      ok: true,
      product: PRODUCT,
      iso: latest.iso,
      bounds: latest.bounds,
      echoPixels: latest.echoPixels,
      stale,
      ttlMs: TTL_MS,
      png: frameUrl(latest.iso),
      // Oldest→newest — the client plays this as the last ~30 min loop.
      frames: frames.map((f) => ({ iso: f.iso, echoPixels: f.echoPixels, png: frameUrl(f.iso) })),
    };
  }

  return {
    name: 'shmu-radar-proxy',
    configureServer(server) {
      server.middlewares.use('/api/shmu/radar', async (req, res) => {
        const sendJson = (status, obj) => {
          if (res.headersSent) return;
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(obj));
        };
        try {
          const subPath = String(req.url || '').split('?')[0];
          await ensureFresh();
          const latest = latestFrame();
          if (!latest) {
            sendJson(503, { ok: false, error: 'radar_unavailable' });
            return;
          }
          if (subPath === '/latest.png') {
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
            res.end(latest.png);
            return;
          }
          if (subPath.startsWith('/frame/') && subPath.endsWith('.png')) {
            const iso = decodeURIComponent(subPath.slice('/frame/'.length, -'.png'.length));
            const frame = frames.find((f) => f.iso === iso);
            if (!frame) {
              sendJson(404, { ok: false, error: 'frame_gone' });
              return;
            }
            // A frame for a given product time never changes — let the browser
            // cache it hard so the animation loop costs zero repeat fetches.
            res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400, immutable' });
            res.end(frame.png);
            return;
          }
          sendJson(200, buildMeta());
        } catch (err) {
          console.warn('[shmu-radar] request failed:', err?.message || err);
          sendJson(500, { ok: false, error: 'radar_proxy_error' });
        }
      });
    },
  };
}

/** Uvoľnenie slučky medzi ťažkými krokmi FIRMS (I/O a dopyty návštevníkov prejdú medzi nimi). */
const yieldFirmsLoop = () => new Promise((resolve) => setImmediate(resolve));

export function firmsProxy() {
  const TTL_MS = 30 * 60_000;
  const STATUS_TTL_MS = 5 * 60_000;
  const REFRESH_RETRY_MS = 5 * 60_000;
  /** Prestávka v obnove, po ktorej sa história doplní z API (5 dní späť). */
  const HISTORY_GAP_MS = 20 * 3600_000;
  let lastRefreshFailAt = 0;
  /** Limit jedného zdroja NASA (zdroje idú naraz, takže celá obnova trvá najviac toľko). */
  const SOURCE_TIMEOUT_MS = 120_000;
  /** @type {Map<string, {at: number, records: Array<object>}>} posledné úspešné ohniská zdroja */
  const lastGood = new Map();
  // 2026-10-06 (vlastník: „pridaj ďalší satelit, a keď aj viac“): + MODIS Terra/Aqua (1 km, celý svet;
  // tanker pri Soči zachytil ako prvý — 1,5 h po vzplanutí) a Landsat 8/9 (30 m; FIRMS ho dáva len pre
  // USA a Kanadu, bez FRP). S GOES_NRT (GOES, Himawari, Meteosat) je to celý katalóg FIRMS NRT.
  const SOURCES = ['VIIRS_NOAA20_NRT', 'VIIRS_NOAA21_NRT', 'VIIRS_SNPP_NRT', 'MODIS_NRT', 'LANDSAT_NRT'];
  // Geostacionárne (GOES, Himawari, Meteosat — každých 10–15 min; src/data/firmsGeo.js), 2026-10-06:
  // „čo horí práve teraz“ — posledné 3 h, opakovania zlúčené, do 4 km od VIIRS len potvrdenie.
  const GEO_SOURCE = 'GOES_NRT';
  // FIRMS_CACHE_DIR len pre testy (firmsProxyRoutes.test.mjs) — prevádzka používa .gev-cache.
  const CACHE_DIR = String(process.env.FIRMS_CACHE_DIR || '').trim() || path.join(process.cwd(), '.gev-cache');
  const CACHE_PATH = path.join(CACHE_DIR, 'firms.json');
  // História požiarov na disku (2026-10-06, vlastník: „ukladať históriu požiarov na disk, mám dosť
  // priestoru“): denné NDJSON súbory <FIRE_HISTORY_DIR>/YYYY-MM-DD.ndjson (deň = deň detekcie UTC),
  // riadok = štíhla detekcia, bez duplicít (kľúč poloha+čas+družica; VIIRS ~140 000/deň ≈ 15 MB,
  // gzip by bol 2 MB — ostáva čitateľné). Predvolene vedľa Histórie letov (D:\oko-history\fires).
  const HISTORY_DIR = String(process.env.FIRE_HISTORY_DIR || '').trim()
    || (String(process.env.FLIGHT_HISTORY_DB || '').trim() ? path.join(path.dirname(String(process.env.FLIGHT_HISTORY_DB).trim()), 'fires') : path.join(CACHE_DIR, 'fires'));
  const history = createFireHistoryStore({ dir: HISTORY_DIR });
  // Sentinel-3 SLSTR (Copernicus, 2026-10-07): granuly sa sťahujú na pozadí (src/data/sentinel3FrpService.js),
  // /api/firms pridá to, čo je už stiahnuté. Bez CDSE_CLIENT_ID/SECRET vypnuté.
  const sentinel3 = createSentinel3FrpService({
    clientId: String(process.env.CDSE_CLIENT_ID || '').trim(),
    clientSecret: String(process.env.CDSE_CLIENT_SECRET || '').trim(),
    cacheDir: path.join(CACHE_DIR, 'sentinel3-frp'),
    log: (msg) => console.log(msg),
  });
  let historyReady = false;
  const NEWS_DIR = path.join(CACHE_DIR, 'firms-news');
  const NEWS_TTL_MS = 15 * 60_000;
  /** @type {Map<string, {at:number, body:string}>} */
  const newsCache = new Map();
  const newsInflight = new Map();
  const TRUSTED_FILE = path.join(__dirname, 'src', 'data', 'local_data', 'events', 'trusted-news.json');
  let trustedCache = { at: 0, list: [] };
  const newsLimiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 120 });
  /** @type {?Array<Array>} mestá Natural Earth (lenivo) */
  let placesCache = null;

  /** Prvý štart s prázdnym adresárom: naplní posledných 5 dní z API (3 dopyty, DAY_RANGE 5). */
  /**
   * Naplnenie histórie z API (DAY_RANGE 5): pri prázdnom adresári a po prestávke dlhšej než
   * HISTORY_GAP_MS (2026-10-10: od 7. 10. sa neobnovovalo — chýbali dni). Duplicity zápis vynechá.
   */
  async function backfillHistory(key, { force = false } = {}) {
    try {
      if (!force && !(await history.isEmpty())) return;
      let total = 0;
      // Každý zdroj najviac 3 pokusy (2026-10-10: prvé naplnenie pri pomalej NASA uložilo len NOAA-20,
      // dni 8.–9. 10. bez Suomi NPP, NOAA-21, MODIS a Landsatu — doplnené ručne).
      for (const source of SOURCES) {
        let done = false;
        for (let attempt = 1; attempt <= 3 && !done; attempt += 1) {
          try { total += await history.append(await fetchSource(key, source, 5)); done = true; }
          catch (err) { console.warn(`[firms-history] backfill ${source} attempt ${attempt} failed:`, err?.message || err); }
        }
      }
      console.log(`[firms-history] backfill: ${total} detections (5 days) → ${HISTORY_DIR}`);
    } catch (err) {
      console.warn('[firms-history] backfill failed:', err?.message || err);
    }
  }
  async function trustedDomains() {
    if (Date.now() - trustedCache.at < 60_000) return trustedCache.list;
    try { trustedCache = { at: Date.now(), list: parseTrustedList(JSON.parse(await fsp.readFile(TRUSTED_FILE, 'utf8'))) }; }
    catch { trustedCache = { at: Date.now(), list: trustedCache.list }; }
    return trustedCache.list;
  }
  /** Správy k miestu: Nominatim (mesto) → GDELT DOC (články s obrázkom) → sankčný filter → verdikt. */
  async function loadPlaces() {
    if (!placesCache) {
      try { placesCache = JSON.parse(await fsp.readFile(path.join(__dirname, 'src', 'data', 'local_data', 'natural_earth', 'places.json'), 'utf8')).places || []; } catch { placesCache = []; }
    }
    return placesCache;
  }
  /**
   * Články k dopytu z troch zdrojov (2026-10-06): GDELT (obrázky, všetky jazyky; z tejto IP často 429),
   * Bing News RSS (priame odkazy + náhľady — fotka k udalosti) a pri výpadku GDELT Google News RSS
   * (šírka, dôveryhodné médiá; len presmerovania bez obrázka). mergeNewsItems zlúči ten istý príbeh a
   * ponechá verziu s obrázkom a priamym odkazom.
   */
  async function fetchFireArticles(query) {
    const lists = [];
    const sources = [];
    try {
      const gated = await sharedGdeltGate().run(() => fetchRegionalJson(`https://api.gdeltproject.org/api/v2/doc/doc?${new URLSearchParams({ query, mode: 'artlist', format: 'json', maxrecords: '40', sort: 'hybridrel', timespan: '3d' })}`, { headers: { 'User-Agent': 'GodsEyeView/0.1' }, timeoutMs: 12_000 }));
      if (!gated.skipped) { const x = parseGdeltArticles(gated.value); if (x.length) { lists.push(x); sources.push('GDELT'); } }
    } catch (err) {
      console.warn('[firms-news] GDELT failed:', err?.message || err);
    }
    try {
      const x = parseBingNewsRss(await fetchRegionalText(bingNewsUrl(query), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OKO/0.1)' }, timeoutMs: 12_000 }));
      if (x.length) { lists.push(x); sources.push('Bing News'); }
    } catch (err) {
      console.warn('[firms-news] Bing News RSS failed:', err?.message || err);
    }
    if (!sources.includes('GDELT')) {
      try {
        const xml = await fetchRegionalText(`https://news.google.com/rss/search?${new URLSearchParams({ q: query, hl: 'en-US', gl: 'US', ceid: 'US:en' })}`, { headers: { 'User-Agent': 'GodsEyeView/0.1' }, timeoutMs: 12_000 });
        const x = normalizeRssArticles(xml, 30).map((y) => ({ title: y.title, url: y.url, source: y.sourceHost || y.domain, sourceHost: y.sourceHost, publishedAt: y.publishedAt ? Date.parse(y.publishedAt) : null, image: y.image, lang: null, country: null }));
        if (x.length) { lists.push(x); sources.push('Google News'); }
      } catch (err) {
        console.warn('[firms-news] Google News RSS failed:', err?.message || err);
      }
    }
    return { lists, sources };
  }
  async function buildFireNews(lat, lon) {
    let place = await fetchRegionalPlace({ latitude: lat, longitude: lon }).catch(() => null);
    let nearby = false;
    const near = nearestPlace(await loadPlaces(), lat, lon);
    if (!place?.locality && near) {
      // More / mimo obce: najbližšie mesto zo zoznamu Natural Earth (do 80 km).
      place = { ...(place || {}), locality: near.name, label: `${near.name} (${near.km} km)` }; nearby = true;
    }
    let query = fireNewsQuery(place);
    const base = { place: place ? { locality: place.locality, region: place.region, country: place.country, label: place.label, nearby } : null, query, source: 'GDELT DOC 2.0', fetchedAt: Date.now() };
    if (!query) return { ...base, status: 'no_place', items: [], trustedDomains: [], confirmed: false };
    let placeName = place?.locality || place?.region || null;
    let { lists, sources } = await fetchFireArticles(query);
    let verdict = fireNewsVerdict(filterSanctionedNews(mergeNewsItems(lists)).items, await trustedDomains(), Date.now(), placeName);
    if (!verdict.items.some((i) => i.local) && near && !nearby && near.name !== place?.locality) {
      // Malá obec bez správ (2026-10-07: požiar pri Staromlynivke, okupovaná časť Doneckej oblasti —
      // k obci nič): druhý pokus s najbližším väčším mestom (Natural Earth, ≥ 100 000 obyv., do 80 km).
      const cityQuery = fireNewsQuery({ locality: near.name, country: place?.country });
      const second = await fetchFireArticles(cityQuery);
      const v2 = fireNewsVerdict(filterSanctionedNews(mergeNewsItems(second.lists)).items, await trustedDomains(), Date.now(), near.name);
      if (v2.items.some((i) => i.local)) {
        ({ lists, sources } = second); verdict = v2; query = cityQuery; placeName = near.name;
        base.query = cityQuery;
        base.place = { ...base.place, nearCity: near.name, nearCityKm: near.km };
      }
    }
    if (!lists.length) return { ...base, status: 'unavailable', items: [], trustedDomains: [], confirmed: false };
    const filtered = filterSanctionedNews(mergeNewsItems(lists));
    return { ...base, source: sources.join(' + '), status: verdict.items.length ? 'ready' : 'empty', items: verdict.items.slice(0, 12), trustedDomains: verdict.trustedDomains, confirmed: verdict.confirmed, dropped: filtered.dropped };
  }
  async function fireNewsFor(lat, lon) {
    const cell = fireNewsCellKey(lat, lon);
    const now = Date.now();
    let mem = newsCache.get(cell);
    if (!mem) {
      try { const p = JSON.parse(await fsp.readFile(path.join(NEWS_DIR, cell + '.json'), 'utf8')); if (Number.isFinite(p?.at) && typeof p?.body === 'string') { mem = p; newsCache.set(cell, p); } } catch { /* miss */ }
    }
    if (mem && now - mem.at < NEWS_TTL_MS) return mem.body;
    const request = coalesceProxyRequest(newsInflight, 'firms-news:' + cell, async () => {
      const body = JSON.stringify(await buildFireNews(lat, lon));
      const entry = { at: Date.now(), body };
      newsCache.set(cell, entry);
      try { await fsp.mkdir(NEWS_DIR, { recursive: true }); await fsp.writeFile(path.join(NEWS_DIR, cell + '.json'), JSON.stringify(entry), 'utf8'); } catch { /* cache only */ }
      return body;
    });
    try { return await request.promise; } catch (err) { if (mem) return mem.body; throw err; }
  }

  /** @type {?{at: number, sources: Array<object>, fires: Array<object>}} */
  let mem = null;
  let diskChecked = false;
  /** @type {?Promise<?{at: number, sources: Array<object>, fires: Array<object>}>} single-flight refresh */
  let inflight = null;
  /** @type {?{at: number, transactions: ?{used: number, limit: number}}} mapkey_status cache */
  let statusCache = null;
  /** @type {?Promise<?{used: number, limit: number}>} */
  let statusInflight = null;

  const mapKey = () => String(process.env.FIRMS_MAP_KEY || '').trim();

  async function readDiskOnce() {
    if (diskChecked) return;
    diskChecked = true;
    try {
      const parsed = JSON.parse(await fsp.readFile(CACHE_PATH, 'utf8'));
      if (Number.isFinite(parsed?.at) && Array.isArray(parsed?.sources) && Array.isArray(parsed?.fires)) {
        mem = parsed;
      }
    } catch { /* no disk cache yet */ }
  }

  async function writeDisk(entry) {
    try {
      await fsp.mkdir(CACHE_DIR, { recursive: true });
      await fsp.writeFile(CACHE_PATH, JSON.stringify(entry), 'utf8');
    } catch (err) {
      console.warn('[firms-proxy] cache write failed:', err?.message || err);
    }
  }

  /**
   * Fetch + parse one FIRMS source. Throws on HTTP error or a non-CSV body
   * (FIRMS reports errors as HTML/plain text, never CSV). Never log the URL —
   * it embeds the MAP_KEY.
   */
  async function fetchSource(key, source, days = 2, timeoutMs = SOURCE_TIMEOUT_MS) {
    const url = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key)}/${source}/world/${days}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const csv = await res.text();
    // Po častiach (2026-10-30): GOES_NRT má ~230 tis. riadkov a v jednom kuse držal vlákno 1,4 s.
    const records = await parseFirmsCsvAsync(csv);
    if (records === null) throw new Error('non-CSV upstream response');
    return records;
  }

  /**
   * Refresh all sources sequentially (quota courtesy — never in parallel).
   * Partial success (≥1 source ok) still produces a cacheable entry with the
   * failed sources marked ok:false; total failure throws so the caller can
   * serve stale.
   */
  /**
   * Všetky zdroje NARAZ (2026-10-07: NASA odpovedala ~90 s na dopyt; za sebou to bolo 6 × 90 s a pri
   * výpadku nič). Každý zdroj obstojí alebo zlyhá sám; zlyhaný zdroj dostane posledné úspešné ohniská
   * (`reused`, kým nie sú staršie než 24 h — filtrované pri výdaji), ok: false ostane, aby klient
   * vedel povedať, čo chýba. Sentinel-3 (Copernicus) od NASA nezávisí — snímok bez NASA nie je chyba.
   */
  async function refreshUpstream(key) {
    const now = Date.now();
    const sources = [];
    // Medzi ťažkými krokmi (200–300 ms každý pri ~150 tis. ohniskách) sa slučka uvoľní (2026-10-30: merač
    // [event-loop] hlásil bloky 1–1,7 s presne po „obnova z časovača" a zápise 34 MB firms.json).
    const fires = [];
    const geoDays = new Date(now).getUTCHours() < 3 ? 2 : 1; // deň 1 = „dnešný deň UTC“
    if (sentinel3.enabled()) void sentinel3.sync(); // na pozadí; tento snímok dostane už stiahnuté granuly
    const [results, geoResult] = await Promise.all([
      Promise.allSettled(SOURCES.map((source) => fetchSource(key, source))),
      fetchSource(key, GEO_SOURCE, geoDays).then((r) => ({ ok: true, r }), (err) => ({ ok: false, err })),
    ]);
    for (const [i, source] of SOURCES.entries()) {
      await yieldFirmsLoop();
      const res = results[i];
      if (res.status === 'fulfilled') {
        const records = filterTrailing24h(res.value, now);
        lastGood.set(source, { at: now, records });
        sources.push({ source, count: records.length, ok: true });
        for (const r of records) fires.push(r);
        continue;
      }
      console.warn(`[firms-proxy] ${source} fetch failed:`, res.reason?.message || res.reason);
      const prev = lastGood.get(source);
      const reused = prev ? filterTrailing24h(prev.records, now) : [];
      sources.push({ source, count: reused.length, ok: false, ...(reused.length ? { reused: true, reusedAt: prev.at } : {}) });
      for (const r of reused) fires.push(r);
    }
    let s3Count = 0;
    if (sentinel3.enabled()) {
      await sentinel3.loadDisk();
      const s3 = filterTrailing24h(sentinel3.fires(), now);
      s3Count = s3.length;
      fires.push(...s3);
      sources.push({ source: 'SENTINEL3_SLSTR_FRP', count: s3.length, ok: s3.length > 0 || !sentinel3.status().error, granules: sentinel3.status().granules });
    }
    const nasaOk = sources.some((s) => s.ok && s.source !== 'SENTINEL3_SLSTR_FRP') || geoResult.ok;
    if (!nasaOk && !s3Count && !fires.length) throw new Error('all FIRMS sources failed');
    if (geoResult.ok) {
      await yieldFirmsLoop();
      const geo = collapseGeoDetections(geoResult.r, now);
      await yieldFirmsLoop();
      const merged = mergeGeoIntoFires(fires, geo);
      sources.push({ source: GEO_SOURCE, count: geo.length, attached: merged.attached, standalone: merged.standalone, ok: true });
      return { at: now, sources, fires: merged.fires };
    }
    console.warn(`[firms-proxy] ${GEO_SOURCE} fetch failed:`, geoResult.err?.message || geoResult.err);
    sources.push({ source: GEO_SOURCE, count: 0, ok: false });
    return { at: now, sources, fires };
  }

  /**
   * Cache entry → response payload. Fires are RE-filtered to the trailing
   * 24 h at serve time so a stale cache never serves >24h-old detections.
   */
  /** Štíhle ohniská za 24 h a zhrnutie po štvorcoch — prepočet raz za snímok (a 24 h okno raz za 5 min). */
  let viewCache = { entry: null, builtAt: 0, fires: [], cells: null };
  function viewOf(entry) {
    const now = Date.now();
    if (viewCache.entry !== entry || now - viewCache.builtAt > 5 * 60_000) {
      // Štíhly riadok (2026-10-06): klient číta len tieto polia (firmsAdapt.js); druhý jas, instrument
      // a verzia nie. Súradnice na 4 desatinné (≈ 11 m, pixel VIIRS má 375 m) — ~20 % menej bytov.
      viewCache = { entry, builtAt: now, fires: filterTrailing24h(entry.fires, now).map(slimFire), cells: null };
    }
    return viewCache;
  }

  /**
   * Odpoveď podľa dopytu (bod 7, 2026-10-10): `?view=cells` zhrnutie po štvorcoch 0,25° (34 → 3,8 MB,
   * 196 000 → 17 700 záznamov), `?bbox=w,s,e,n` jednotlivé ohniská výrezu (pri priblížení), bez
   * parametrov ako doteraz všetky ohniská (staršie klienty v cache prehliadača).
   */
  function buildPayload(entry, stale, query = null) {
    const view = viewOf(entry);
    const base = { fetchedAt: entry.at, stale, ttlMs: TTL_MS, sources: entry.sources, count: view.fires.length };
    if (query?.get('view') === 'cells') {
      if (!view.cells) view.cells = buildFireCells(view.fires);
      return { ...base, grid: FIRE_CELL_DEG, cells: view.cells };
    }
    if (query?.has('bbox')) {
      const bbox = parseFireBbox(query.get('bbox'));
      return bbox ? { ...base, bbox, fires: firesInBbox(view.fires, bbox) } : { ...base, error: 'bad_bbox', fires: [] };
    }
    return { ...base, fires: view.fires };
  }

  /** mapkey_status transactions, cached 5 min, best-effort (null on failure). */
  function getTransactions(key) {
    const now = Date.now();
    if (statusCache && now - statusCache.at < STATUS_TTL_MS) {
      return Promise.resolve(statusCache.transactions);
    }
    if (!statusInflight) {
      statusInflight = (async () => {
        try {
          const url = `https://firms.modaps.eosdis.nasa.gov/mapserver/mapkey_status/?MAP_KEY=${encodeURIComponent(key)}`;
          const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const body = await res.json();
          const used = Number(body?.current_transactions);
          const limit = Number(body?.transaction_limit);
          return Number.isFinite(used) && Number.isFinite(limit) ? { used, limit } : null;
        } catch (err) {
          console.warn('[firms-proxy] mapkey status failed:', err?.message || err);
          return null;
        }
      })()
        .then((transactions) => {
          statusCache = { at: Date.now(), transactions };
          return transactions;
        })
        .finally(() => { statusInflight = null; });
    }
    return statusInflight;
  }

  // Stav pre admin („čo horí“, src/admin/server/api.js attention): jeden proces = jeden firmsProxy s API.
  if (!String(process.env.OKO_API_UPSTREAM || '').trim()) {
    globalThis.__okoFirmsStatus = () => ({ hasKey: Boolean(mapKey()), lastFetch: mem?.at ?? null, sources: mem?.sources ?? [], sentinel3: sentinel3.status() });
  }

  /** Spustí obnovu na pozadí (single-flight; po zlyhaní 5 min pauza). @returns {?Promise} */
  function startRefresh(key) {
    if (!inflight && Date.now() - lastRefreshFailAt >= REFRESH_RETRY_MS) {
      const prevAt = mem?.at ?? null;
      inflight = refreshUpstream(key)
        .then(async (fresh) => {
          mem = fresh;
          await yieldFirmsLoop();
          await writeDisk(fresh);
          // História na disk (nové detekcie; geo samostatné tiež — nesú geo: true).
          // Prvý štart: najprv naplnenie 5 dní (kým je adresár prázdny), potom bežný zápis.
          const first = !historyReady;
          historyReady = true;
          const gap = !prevAt || fresh.at - prevAt > HISTORY_GAP_MS;
          void (async () => {
            if (first || gap) await backfillHistory(key, { force: gap });
            await yieldFirmsLoop();
            const n = await history.append(fresh.fires);
            if (n) console.log(`[firms-history] +${n} detections → ${HISTORY_DIR}`);
          })().catch((err) => console.warn('[firms-history] write failed:', err?.message || err));
          return fresh;
        })
        .catch((err) => {
          lastRefreshFailAt = Date.now();
          console.warn(`[firms-proxy] refresh failed (${err?.message || err}) — serving cache if any`);
          return null;
        })
        .finally(() => { inflight = null; });
    }
    return inflight;
  }

  return {
    name: 'firms-proxy',
    configureServer(server) {
      // Obnova aj bez návštevníkov (2026-10-10): obnovovalo sa len pri dopyte /api/firms — od 7. 10.
      // nikto vrstvu neotvoril, dáta ostali 3 dni staré (návštevník dostal 0 ohnísk, staršie než 24 h
      // sa vyraďujú) a História požiarov a Sentinel-3 sa nedopĺňali. Ako záznam Histórie letov: každých
      // TTL_MS na serveri s API (nie v proxy role vývojového servera — tá /api len preposiela).
      // 2026-10-10 po vydaní: časovač nastavený priamo v configureServer v službe NEbežal (13 min bez
      // obnovy, bez stopy v logu). Ako strážca Histórie letov (flightHistoryKeeper.attach): štart až po
      // „listening“, stop pri „close“, a riadok do logu pri štarte aj pri každej obnove z časovača.
      if (mapKey() && !String(process.env.OKO_API_UPSTREAM || '').trim() && !process.env.FIRMS_NO_TIMER) {
        let first = null; let timer = null;
        const tick = () => {
          readDiskOnce().then(() => {
            if (mem && Date.now() - mem.at < TTL_MS) return;
            console.log('[firms-proxy] obnova z časovača (bez návštevníkov)');
            startRefresh(mapKey());
          }).catch((err) => console.warn('[firms-proxy] časovač:', err?.message || err));
        };
        const start = () => {
          if (timer) return;
          first = setTimeout(tick, 30_000); first.unref?.();
          timer = setInterval(tick, TTL_MS); timer.unref?.();
          console.log(`[firms-proxy] obnova aj bez návštevníkov: každých ${Math.round(TTL_MS / 60_000)} min`);
        };
        const stop = () => { if (timer) console.log('[firms-proxy] časovač obnovy zastavený (server sa zatvára)'); clearTimeout(first); clearInterval(timer); first = null; timer = null; };
        const http = server.httpServer;
        if (!http) start();
        else {
          if (http.listening) start(); else http.once('listening', start);
          http.once('close', stop);
        }
      }
      server.middlewares.use('/api/firms', async (req, res) => {
        const sendJson = (status, obj) => {
          if (res.headersSent) return;
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(obj));
        };
        try {
          const subPath = String(req.url || '').split('?')[0];
          const key = mapKey();
          await readDiskOnce();

          if (subPath === '/status') {
            if (!key) {
              sendJson(200, { hasKey: false, lastFetch: null, count: null, stale: false, ttlMs: TTL_MS, transactions: null });
              return;
            }
            const transactions = await getTransactions(key);
            sendJson(200, {
              hasKey: true,
              sentinel3: sentinel3.status(),
              lastFetch: mem ? mem.at : null,
              count: mem ? mem.fires.length : null,
              stale: mem ? Date.now() - mem.at >= TTL_MS : false,
              ttlMs: TTL_MS,
              transactions,
            });
            return;
          }

          if (subPath === '/news' || subPath === '/history') {
            // Správy (GDELT) a história (disk) k ohnisku — poloha v dopyte, bez kľúča FIRMS.
            const q = new URL(req.url || '/', 'http://localhost').searchParams;
            const lat = Number(q.get('lat')); const lon = Number(q.get('lon'));
            if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { sendJson(400, { error: 'lat and lon query params required' }); return; }
            if (subPath === '/history') {
              const km = Math.min(50, Math.max(0.5, Number(q.get('km')) || 5));
              const days = Math.min(FIRE_HISTORY_MAX_DAYS, Math.max(1, Math.floor(Number(q.get('days')) || 30)));
              const detections = await history.around(lat, lon, km, days);
              sendJson(200, { lat, lon, km, days, source: 'OKO fire history (NASA FIRMS, stored on disk)', stats: fireHistoryStats(detections), detections: detections.slice(0, 2000) });
              return;
            }
            if (!newsLimiter(clientKey(req))) { sendJson(429, { error: 'rate_limited' }); return; }
            try { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=300' }); res.end(await fireNewsFor(lat, lon)); }
            catch (err) { sendJson(502, { error: 'news_unavailable', detail: String(err?.message || err) }); }
            return;
          }

          if (!key) {
            sendJson(503, { error: 'no_key' });
            return;
          }

          const firmsQuery = new URL(req.url || '/', 'http://localhost').searchParams;
          const entry = mem;
          if (entry && Date.now() - entry.at < TTL_MS) {
            sendJson(200, buildPayload(entry, false, firmsQuery));
            return;
          }
          // Stale or missing → refresh, single-flight (concurrent requests
          // share one upstream pass). Capture the promise locally BEFORE
          // awaiting: the .finally() nulls `inflight` the moment it settles.
          // Po zlyhaní 5 min pauza (2026-10-07: NASA odpovedala 90 s na dopyt, každý klient by spúšťal
          // nový 3–6-minútový pokus).
          startRefresh(key);
          // Stale-while-revalidate (2026-10-07): keď je čo ukázať, odpoveď NEčaká na NASA — obnova beží
          // na pozadí a klient ju dostane pri ďalšom dopyte (10 min). Naživo: NASA 90 s na jeden zdroj,
          // odkaz so zapnutými požiarmi držal preloader minúty (štart čaká na vrstvy z odkazu).
          if (entry) {
            sendJson(200, buildPayload(entry, true, firmsQuery));
            return;
          }
          if (!inflight) {
            sendJson(502, { error: 'firms fetch failed and no cache available' });
            return;
          }
          const pending = inflight;
          const fresh = await pending;
          if (fresh) {
            sendJson(200, buildPayload(fresh, false, firmsQuery));
          } else if (entry) {
            sendJson(200, buildPayload(entry, true, firmsQuery)); // upstream down — stale beats empty
          } else {
            sendJson(502, { error: 'firms fetch failed and no cache available' });
          }
        } catch (err) {
          console.warn('[firms-proxy] error:', err?.message || err);
          sendJson(500, { error: 'firms proxy error' });
        }
      });
    },
  };
}

/**
 * Re:Earth terrain point-height proxy: batched lon/lat → ellipsoidal height
 * lookups, keyless. Upstream: https://terrain.reearth.land/heights.json
 * (≤256 points per call). Terrain doesn't move, so results are cached to
 * disk with a long TTL (30 days) — mirrors celestrakProxy's memory+disk
 * cache and serve-stale shape. Cache entries and stale fallback are keyed per
 * 5dp point, so reordered and partially overlapping batches reuse prior work.
 * Only missing/stale points go upstream; the response is rebuilt in exact
 * request order. Oversized requests (>256 points) are chunked sequentially.
 */
function terrainHeightsProxy() {
  const TTL_MS = 30 * 24 * 3600_000;
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache');
  const CACHE_PATH = path.join(CACHE_DIR, 'terrain-heights.json');
  const UPSTREAM_CHUNK = 256;
  const MAX_POINTS = 2000;

  /** @type {Map<string, {at:number, result:object}>} keyed by canonical 5dp lon/lat. */
  const mem = new Map();
  /** @type {Map<string, Promise<Array<object>>>} single-flight per missing-point subset. */
  const inflight = new Map();
  let diskLoaded = false;
  let diskDirty = false;

  /** Load the on-disk cache into memory once, lazily (first request only). */
  async function loadDiskOnce() {
    if (diskLoaded) return;
    diskLoaded = true;
    try {
      const parsed = JSON.parse(await fsp.readFile(CACHE_PATH, 'utf8'));
      const pointEntries = parsed?.version === 2 && parsed.points && typeof parsed.points === 'object'
        ? parsed.points
        : null;
      if (pointEntries) {
        for (const [key, entry] of Object.entries(pointEntries)) {
          if (entry && Number.isFinite(entry.at) && validTerrainResult(entry.result)) {
            mem.set(key, entry);
          }
        }
      } else if (parsed && typeof parsed === 'object') {
        // One-time migration from the former raw-batch cache. Zip only real,
        // positionally present results; an absent value never becomes height 0.
        for (const [rawPoints, entry] of Object.entries(parsed)) {
          const points = parseTerrainPoints(rawPoints);
          if (!points || !entry || !Number.isFinite(entry.at) || !Array.isArray(entry.results)) continue;
          for (let i = 0; i < points.length; i += 1) {
            const result = entry.results[i];
            if (!validTerrainResult(result)) continue;
            const key = terrainPointKey(points[i]);
            const existing = mem.get(key);
            if (!existing || entry.at > existing.at) mem.set(key, { at: entry.at, result });
          }
        }
        diskDirty = mem.size > 0;
      }
    } catch { /* no disk cache yet */ }
    // Periodic flush, same shape as adsbdbProxy: coalesce writes instead of
    // hitting disk on every request.
    setInterval(async () => {
      if (!diskDirty) return;
      diskDirty = false;
      try {
        await fsp.mkdir(CACHE_DIR, { recursive: true });
        const obj = { version: 2, points: Object.fromEntries(mem.entries()) };
        await fsp.writeFile(CACHE_PATH, JSON.stringify(obj), 'utf8');
      } catch (err) {
        diskDirty = true; // retry next tick
        console.warn('[terrain-heights-proxy] cache write failed:', err?.message || err);
      }
    }, 15_000).unref?.();
  }

  /**
   * Fetch all missing chunks sequentially (upstream caps each call at 256).
   *
   * The first try keeps its empirically required 30s timeout; network errors,
   * 429, and 5xx receive up to three jittered retries sharing a 10s added-time
   * budget, with Retry-After honored within that bound.
   * @param {Array<[number, number]>} points
   * @returns {Promise<Array<object>>}
   */
  async function fetchUpstreamAll(points) {
    const results = [];
    for (let i = 0; i < points.length; i += UPSTREAM_CHUNK) {
      const chunk = points.slice(i, i + UPSTREAM_CHUNK);
      const chunkResults = await fetchTerrainChunkWithRetry(chunk);
      // Keep later chunks aligned even if a malformed upstream response omits
      // trailing positions. The resolver will reject each null individually.
      for (let j = 0; j < chunk.length; j += 1) results.push(chunkResults[j] ?? null);
    }
    return results;
  }

  /** Coalesce concurrent requests for the same canonical missing-point list. */
  function fetchMissingSingleFlight(points) {
    const key = points.map(terrainPointKey).join(';');
    if (!inflight.has(key)) {
      const request = fetchUpstreamAll(points)
        .finally(() => {
          if (inflight.get(key) === request) inflight.delete(key);
        });
      inflight.set(key, request);
    }
    return inflight.get(key);
  }

  return {
    name: 'terrain-heights-proxy',
    configureServer(server) {
      server.middlewares.use('/api/terrain/heights', async (req, res) => {
        const send = (status, bodyObj) => {
          if (res.headersSent) return;
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(bodyObj));
        };
        try {
          await loadDiskOnce();
          const parsedUrl = new URL(req.url || '', 'http://internal');
          const rawPoints = parsedUrl.searchParams.get('points');
          const points = parseTerrainPoints(rawPoints);
          if (!points) {
            send(400, { error: 'invalid points parameter — expected "lon,lat;lon,lat;…" with finite numbers' });
            return;
          }
          if (points.length > MAX_POINTS) {
            send(500, { error: `too many points (${points.length}); max ${MAX_POINTS} per request` });
            return;
          }

          const outcome = await resolveTerrainHeightRequest({
            points,
            cache: mem,
            fetchMissing: fetchMissingSingleFlight,
            ttlMs: TTL_MS,
          });
          if (outcome.cacheChanged) diskDirty = true;
          if (outcome.upstreamError) {
            console.warn(
              `[terrain-heights-proxy] refresh incomplete (${outcome.upstreamError?.message || outcome.upstreamError})`
              + ' — serving stale points when available'
            );
          }
          send(outcome.status, outcome.body);
        } catch (err) {
          send(500, { error: `terrain heights proxy error: ${err?.message || err}` });
        }
      });
    },
  };
}

/**
 * adsbdb.com enrichment proxy: callsign → route (airline + origin/destination
 * airports) and hex → aircraft type/registration. Free community API — cached
 * aggressively: ONE upstream request per new key ever (404s negative-cached),
 * persisted to disk so restarts don't re-hammer it. Adapted from skylight
 * (MIT) server/src/enrich/routes.ts.
 */
function adsbdbProxy() {
  const TTL_MS = 24 * 3600_000;
  const CACHE_PATH = path.join(process.cwd(), '.gev-cache', 'adsbdb.json');
  let cache = { routes: {}, aircraft: {} };
  let dirty = false;
  let loaded = false;
  const inflight = new Map();

  async function loadOnce() {
    if (loaded) return;
    loaded = true;
    try {
      const parsed = JSON.parse(await fsp.readFile(CACHE_PATH, 'utf8'));
      cache = { routes: parsed.routes ?? {}, aircraft: parsed.aircraft ?? {} };
    } catch { /* first run */ }
    setInterval(async () => {
      if (!dirty) return;
      dirty = false;
      try {
        await fsp.mkdir(path.dirname(CACHE_PATH), { recursive: true });
        await fsp.writeFile(CACHE_PATH, JSON.stringify(cache), 'utf8');
      } catch { dirty = true; } // retry next tick
    }, 15_000).unref?.();
  }

  const fresh = (e) => e && Date.now() - e.at < TTL_MS;

  function parseRoute(json) {
    const fr = json?.response?.flightroute;
    if (!fr?.origin || !fr?.destination) return null;
    const airport = (a) => ({
      code: a.iata_code || a.icao_code || '',
      // ICAO navyše (2026-09-07): kokpit ním hľadá METAR cieľa a dráhy.
      icao: typeof a.icao_code === 'string' && /^[A-Z0-9]{4}$/i.test(a.icao_code.trim()) ? a.icao_code.trim().toUpperCase() : null,
      name: a.municipality || a.name || '',
      lat: Number.isFinite(a.latitude) ? a.latitude : null,
      lon: Number.isFinite(a.longitude) ? a.longitude : null,
      country: typeof a.country_iso_name === 'string' ? a.country_iso_name : null, // ISO2 → vlajka letiska na karte
    });
    return {
      airline: fr.airline?.name || null,
      airlineIcao: fr.airline?.icao || null,
      airlineIata: fr.airline?.iata || null,
      callsignIata: typeof fr.callsign_iata === 'string' ? fr.callsign_iata.trim().toUpperCase() : null, // AF702 — IATA číslo letu na kartu
      origin: airport(fr.origin),
      destination: airport(fr.destination),
    };
  }

  // `url_photo` / `url_photo_thumbnail` sa ZÁMERNE NEČÍTAJÚ (preverené
  // 2026-09-03). Nie je to opomenutie — je to licenčné rozhodnutie:
  //
  //  1. Tie fotky nie sú z planespotters, ale z airport-data.com (README
  //     adsbdb: „airport-data.com for aircraft photographs"). Ich podmienky
  //     o fotkách, hotlinkovaní ani atribúcii nehovoria NIC, pritom snímky sú
  //     komunitné — autorské právo drží každý fotograf zvlášť a my nemáme
  //     žiadne výslovné povolenie.
  //  2. Odpoveď adsbdb NENESIE meno fotografa (objekt `aircraft` má 10 polí,
  //     žiadne z nich autorstvo). Kredit sa teda nedá splniť.
  //  3. Dohľadať ho inde NEJDE: airport-data ac_thumb.json meno vracia, ale
  //     pre ten istý hex vracia INÚ fotku (namerané, nezhoda 2 zo 4). Zlepiť
  //     tie dva zdroje by pripísalo zhruba polovicu snímok cudziemu človeku.
  //
  // Zobraziť fotku odtiaľto = necitované použitie autorského diela. Ak sa
  // fotky niekedy budú robiť, musia ísť cez planespotters Photo API, ktoré
  // meno fotografa vracia a má jasné podmienky (viditeľný textový kredit +
  // odkaz na stránku snímky bez rel="nofollow", obrázok fetchuje priamo
  // prehliadač, nikdy server). Je to NOVÝ zdroj a patrí doň vlastné
  // rozhodnutie, nie tichý field navyše tu.
  function parseAircraft(json) {
    const a = json?.response?.aircraft;
    if (!a) return null;
    return {
      typeCode: a.icao_type || null, // ICAO designator, e.g. "B738" — feeds classifyAircraft
      typeName: a.manufacturer && a.type ? `${a.manufacturer} ${a.type}` : (a.type || null),
      registration: a.registration || null,
      // ICAO 24-bit hex. Potrebné pre hľadanie v histórii podľa značky
      // (`/api/adsbdb/reg/<značka>` → hex → /api/history/search), 2026-09-15.
      modeS: typeof a.mode_s === 'string' ? a.mode_s.toLowerCase() : null,
      countryIso: typeof a.registered_owner_country_iso_name === 'string' ? a.registered_owner_country_iso_name : null, // štát registrácie → vlajka
      // Vlastník (2026-10-29): {kind:'company'|'private', name} — meno aj pri súkromnom (výslovný pokyn
      // vlastníka OKO, aircraftOwner.js); „Private" z európskych registrov ostáva bez mena.
      owner: classifyAircraftOwner(a.registered_owner, { flagCode: a.registered_owner_operator_flag_code, typeCode: a.icao_type, countryIso: a.registered_owner_country_iso_name }),
    };
  }

  // Ochrana adsbdb (2026-10-05, adsbdbGuard.js): po 429 pauza, pozaďové dopyty s prídelom,
  // zablokovanie = ADSBDB_LIMITED (karta dostane 503 a skúsi neskôr), nie „nenájdené".
  const guard = createAdsbdbGuard();
  // Typ a registrácia z adsb.lol, keď ich adsbdb nemá (404) alebo je práve zablokovaný (2026-10-05).
  const lolType = createAdsbLolTypeFallback();
  let lastLimitLog = 0;
  function lookup(kind, key, { background = false } = {}) {
    const store = kind === 'route' ? cache.routes : cache.aircraft;
    if (fresh(store[key])) return Promise.resolve(store[key].data);
    if (guard.paused() || (background && !guard.takeBackground())) return Promise.resolve(store[key] ? store[key].data : ADSBDB_LIMITED);
    const ik = `${kind}:${key}`;
    if (!inflight.has(ik)) {
      inflight.set(ik, (async () => {
        try {
          const url = kind === 'route'
            ? `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(key)}`
            : `https://api.adsbdb.com/v0/aircraft/${encodeURIComponent(key)}`;
          const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
          // Spoločný register zdrojov (admin: „adsbdb zablokovaný do …"); pauzu po 429 dopočíta guard nižšie.
          if (res.status !== 429) upstreamRegistry.record('adsbdb', { status: res.status });
          if (res.ok) {
            const data = kind === 'route' ? parseRoute(await res.json()) : parseAircraft(await res.json());
            store[key] = { at: Date.now(), data }; // data may be null — negative cache
            dirty = true;
            return data;
          }
          if (res.status === 404) {
            store[key] = { at: Date.now(), data: null }; // known-missing — cache the miss
            dirty = true;
            return null;
          }
          if (res.status === 429) {
            guard.onRateLimited(await res.text().catch(() => ''));
            upstreamRegistry.record('adsbdb', { status: 429, pauseMs: guard.pausedUntil() - Date.now() });
            if (Date.now() - lastLimitLog > 10 * 60_000) {
              lastLimitLog = Date.now();
              console.warn(`[adsbdb] rate limited — pauza do ${new Date(guard.pausedUntil()).toISOString()}`);
            }
          }
          // other statuses: leave uncached so we retry later (karta dostane 503, nie „nenájdené")
          return store[key] ? store[key].data : ADSBDB_LIMITED;
        } catch {
          upstreamRegistry.record('adsbdb', { error: true });
          return store[key] ? store[key].data : ADSBDB_LIMITED; // network error → stale if any
        } finally {
          inflight.delete(ik);
        }
      })());
    }
    return inflight.get(ik);
  }

  // Pozaďové dohľadanie cieľa pre odhady polôh — s prídelom, aby nezablokovalo karty lietadiel.
  _adsbdbRouteLookup = async (cs) => {
    await loadOnce();
    const data = await lookup('route', String(cs || '').toUpperCase(), { background: true });
    // Odložené (pauza po 429 / prídel) nie je „trasa neexistuje" — sledovač odhadov skúsi neskôr.
    return data === ADSBDB_LIMITED ? { limited: true } : data;
  };
  return {
    name: 'adsbdb-proxy',
    configureServer(server) {
      server.middlewares.use('/api/adsbdb', async (req, res) => {
        await loadOnce();
        const send = (status, obj) => {
          if (obj === ADSBDB_LIMITED) {
            const retry = Math.max(30, Math.ceil((guard.pausedUntil() - Date.now()) / 1000));
            res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': String(retry), 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'upstream_limited', retryAfterS: retry }));
            return;
          }
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(obj));
        };
        try {
          const [, kind, rawKey] = String(req.url || '').split('?')[0].split('/');
          if (kind === 'route') {
            const cs = String(rawKey || '').toUpperCase();
            if (!/^[A-Z0-9]{2,8}$/.test(cs)) return send(400, { error: 'invalid callsign' });
            // Trasa z VRS standing-data má prednosť (2026-10-14, 610 pristátych letov z Histórie: cieľ
            // trafila VRS v 92 %, adsbdb v 80 %; pri nezhode VRS 89×, adsbdb 18×). Od adsbdb ostáva
            // dopravca a IATA číslo letu. Poloha (?lat=&lon=) vyberie úsek letu s medzipristátím, kurz (&trk=)
            // úsek okružnej trasy A-B-A (2026-10-15, routeHintFromQuery: chýbajúca poloha už nie je 0,0).
            const hint = routeHintFromQuery(new URL(req.url, 'http://x').searchParams);
            const vrs = _vrsRoutes ? _vrsRoutes.lookup(cs, hint) : null;
            const vrsPending = Boolean(_vrsRoutes?.pending()); // zistené spolu s lookup, nie až po await
            const data = await lookup('route', cs);
            // adsbdb zablokovaný → trasa z VRS hneď, ale ako neúplná odpoveď: karta sa o dopravcu
            // a IATA číslo spýta znova neskôr (2026-10-15, vrsRouteAnswer), nie až po obnovení stránky.
            if (vrs) return send(200, vrsRouteAnswer(vrs, data, { limited: data === ADSBDB_LIMITED }));
            if (data === ADSBDB_LIMITED) return send(503, ADSBDB_LIMITED);
            // VRS sa po štarte ešte načítava (vo vlákne, 2026-10-16) → odpoveď len z adsbdb je neúplná,
            // karta sa po odstupe spýta znova a dostane trasu z VRS (adsbdbRouteAnswer).
            return send(200, adsbdbRouteAnswer(data, { vrsPending }));
          }
          if (kind === 'type') {
            const hex = String(rawKey || '').toLowerCase();
            if (!/^[0-9a-f]{6}$/.test(hex)) return send(400, { error: 'invalid hex' });
            let data = await lookup('aircraft', hex);
            if (!data || data === ADSBDB_LIMITED) {
              const fallback = await lolType.lookup(hex);
              if (fallback) data = fallback;
            }
            if (data === ADSBDB_LIMITED) return send(503, ADSBDB_LIMITED);
            return send(200, data ? { found: true, ...sanitizeAircraftOwner(data) } : { found: false });
          }
          if (kind === 'reg') {
            // Značka (OM-BYK, N123AB…) → aircraft (vrátane hex mode_s) cez ten
            // istý adsbdb endpoint `/v0/aircraft/{ident}`, ktorý berie aj
            // registráciu. Slúži na hľadanie v histórii podľa značky
            // (2026-09-15). Kľúč pre cache je normalizovaný (bez pomlčky, veľké).
            const reg = String(rawKey || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
            if (!/^[A-Z0-9-]{2,10}$/.test(reg) || !/[A-Z]/.test(reg)) return send(400, { error: 'invalid registration' });
            const data = await lookup('aircraft', reg);
            if (data === ADSBDB_LIMITED) return send(503, ADSBDB_LIMITED);
            return send(200, data ? { found: true, ...sanitizeAircraftOwner(data) } : { found: false });
          }
          return send(404, { error: 'unknown endpoint' });
        } catch (err) {
          return send(500, { error: String(err?.message || err) });
        }
      });
    },
  };
}

/**
 * airframes.io ACARS/VDL2/HFDL/SATCOM správy pre JEDEN sledovaný stroj
 * (2026-09-08, používateľ: „1 a 3 implementuj ale iba lokálne"; štúdia
 * docs/drafts/airframes-io.md, podmienky doslovne v DATA_SOURCES.md).
 *
 * LEN LOKÁLNE — dve poistky, obe úmyselné:
 *   1. .env ACARS_MESSAGES=on (default VYPNUTÉ; bez neho /api/acars vracia
 *      {enabled:false} a klient sa už nepýta),
 *   2. odpovedá LEN loopbacku (127.0.0.1 / ::1) — verejné nasadenie by
 *      porušilo „Bulk redistribution … requires prior arrangement" a tier
 *      „Personal and non-commercial use"; podmienky sú navyše „still being
 *      finalized".
 *
 * Verejný endpoint GET /v1/messages?icao=<hex> (bez kľúča, 60 req/min na IP —
 * kľúč dostávajú len feederi). Rozpočet: cache 60 s na hex, jeden dopyt
 * naraz (inflight), najviac 30 dopytov za minútu (polovica limitu upstreamu),
 * 429 + Retry-After a X-RateLimit-Remaining sa rešpektujú (stale odpoveď),
 * timeout 8 s, strop 1,5 MB. Upstream občas vráti prechodné 404 „Cannot GET"
 * (namerané 2026-09-08 na TEN ISTÝ dopyt: raz 404, raz 200) — berie sa ako
 * dočasná chyba, nie ako „správy neexistujú". Odpoveď sa zhutní
 * (compactAirframesMessage): žiadne údaje o feederovi okrem identu stanice.
 */
function airframesProxy() {
  const UPSTREAM = 'https://api.airframes.io/v1/messages';
  const TTL_MS = 60_000;
  const FAIL_TTL_MS = 30_000;
  const TIMEOUT_MS = 8_000;
  const MAX_BYTES = 1.5 * 1024 * 1024;
  const UPSTREAM_LIMIT = 40; // správ na dopyt (API max 100); 24 h okno je default upstreamu
  const RATE_PER_MIN = 30;
  const cache = new Map(); // hex → { at, ttl, messages, error }
  const inflight = new Map();
  let windowStartMs = 0;
  let windowCount = 0;
  let blockedUntilMs = 0;
  let upstreamRemaining = null;
  let upstreamRequests = 0;

  const enabled = () => /^(1|on|true|yes)$/i.test(String(process.env.ACARS_MESSAGES || '').trim());
  const fresh = (e) => e && Date.now() - e.at < e.ttl;

  function rateOk() {
    const now = Date.now();
    if (now - windowStartMs >= 60_000) { windowStartMs = now; windowCount = 0; }
    return windowCount < RATE_PER_MIN && now >= blockedUntilMs;
  }

  async function fetchUpstream(hex) {
    const url = `${UPSTREAM}?icao=${hex}&limit=${UPSTREAM_LIMIT}&exclude_labels=${ACARS_NOISE_LABELS.join(',')}`;
    windowCount += 1;
    upstreamRequests += 1;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { Accept: 'application/json', 'User-Agent': 'OKO local dev (personal, non-commercial; cached 60 s)' },
    });
    const remaining = Number(res.headers.get('x-ratelimit-remaining'));
    if (Number.isFinite(remaining)) upstreamRemaining = remaining;
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after'));
      blockedUntilMs = Date.now() + (Number.isFinite(retry) && retry > 0 ? Math.min(retry, 300) : 60) * 1000;
      throw new Error('airframes 429');
    }
    if (!res.ok) throw new Error(`airframes HTTP ${res.status}`);
    const json = await readResponseJsonCapped(res, MAX_BYTES);
    if (!Array.isArray(json)) throw new Error('airframes: unexpected body');
    return json.map(compactAirframesMessage).filter(Boolean);
  }

  function lookup(hex) {
    const entry = cache.get(hex);
    if (fresh(entry)) return Promise.resolve({ messages: entry.messages, stale: false, cached: true });
    if (inflight.has(hex)) return inflight.get(hex);
    if (!rateOk()) {
      return Promise.resolve({ messages: entry?.messages || [], stale: true, throttled: true });
    }
    const job = (async () => {
      try {
        const messages = await fetchUpstream(hex);
        cache.set(hex, { at: Date.now(), ttl: TTL_MS, messages, error: false });
        return { messages, stale: false };
      } catch (err) {
        // Stale-if-error: čo máme, s poctivým príznakom; inak prázdno + chyba.
        cache.set(hex, { at: Date.now(), ttl: FAIL_TTL_MS, messages: entry?.messages || [], error: true });
        return { messages: entry?.messages || [], stale: true, error: String(err?.message || err) };
      } finally {
        inflight.delete(hex);
      }
    })();
    inflight.set(hex, job);
    return job;
  }

  return {
    name: 'airframes-proxy',
    configureServer(server) {
      server.middlewares.use('/api/acars', async (req, res) => {
        const send = (status, obj) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(obj));
        };
        try {
          const url = new URL(String(req.url || '/'), 'http://localhost');
          const local = isDirectLocalRequest(req);
          const on = enabled();
          if (url.pathname === '/status') {
            return send(200, {
              enabled: on && local,
              configured: on,
              local,
              loopbackOnly: true,
              upstreamRequests,
              upstreamRemaining,
              ratePerMin: RATE_PER_MIN,
              attribution: ACARS_ATTRIBUTION,
              attributionUrl: ACARS_ATTRIBUTION_URL,
            });
          }
          if (url.pathname !== '/messages') return send(404, { error: 'unknown endpoint' });
          if (!on) return send(200, { enabled: false, messages: [] });
          if (!local) return send(403, { enabled: false, error: 'local-only', messages: [] });
          const hex = String(url.searchParams.get('icao') || '').trim().toLowerCase();
          if (!/^[0-9a-f]{6}$/.test(hex)) return send(400, { error: 'invalid hex' });
          const result = await lookup(hex);
          return send(200, {
            enabled: true,
            icao: hex,
            fetchedAt: new Date().toISOString(),
            stale: result.stale === true,
            throttled: result.throttled === true,
            error: result.error || null,
            attribution: ACARS_ATTRIBUTION,
            attributionUrl: ACARS_ATTRIBUTION_URL,
            messages: result.messages,
          });
        } catch (err) {
          return send(500, { error: String(err?.message || err) });
        }
      });
    },
  };
}

/**
 * Meteorológia sveta — GFS 0,25° (NOAA/NCEP, verejná doména USA) cez NSF
 * Unidata THREDDS NetCDF Subset Service (2026-09-08, prototyp „ako Windy").
 *
 * Prečo THREDDS a nie NOMADS: NOMADS OpenDAP bol zrušený (SCN 25-81) a ostal
 * len GRIB2 filter → THREDDS `Best` dataset vracia výrez ako NetCDF-3, ktorý
 * číta src/data/netcdf3.js bez GRIB knižnice. Jeden dopyt = jedno pole × jeden
 * čas × celý svet (721×1440, ~8 MB vietor u+v, ~4 MB teplota, ~3 s).
 *
 * Endpointy:
 *   GET /api/meteo/catalog             → { model, run, steps[], attribution, stale }
 *   GET /api/meteo/slice?var=&time=    → PNG 1440×721 (wind: R=u, G=v, B=rýchlosť; temp: R=°C),
 *                                        stĺpce posunuté tak, že stĺpec 0 = −180° (Cesium obdĺžnik)
 *   GET /api/meteo/status
 *   GET /api/meteo/point?lat=&lon=     → hodinová predpoveď GFS pre bod (Open-Meteo, meteogram po kliknutí;
 *                                        cache 30 min v bunke 0,1°, strop dopytov, src/data/meteoPointService.js)
 * Rozpočet: disk cache `.gev-cache/meteo/<var>/<iso>.png` (+ .json s behom), TTL 3 h
 * (GFS beží každých 6 h), jeden dopyt naraz na (var, čas), strop 60 upstream
 * dopytov za hodinu, timeout 90 s, strop 40 MB; chyba → stale PNG ak je.
 * PNG kóduje devDependency `sharp` (lenivý import; bez neho 503).
 */
const _meteoPointService = createMeteoPointService();
const _meteoPointRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 240 });
function meteoProxy() {
  const NCSS = 'https://thredds.ucar.edu/thredds/ncss/grid/grib/NCEP/GFS/Global_0p25deg/Best';
  const TTL_MS = 3 * 3600_000;
  const TIMEOUT_MS = 90_000;
  const MAX_BYTES = 40 * 1024 * 1024;
  const RATE_PER_HOUR = 60;
  const ATTRIBUTION = 'GFS 0.25° forecast — NOAA/NCEP (public domain) via NSF Unidata THREDDS Data Server';
  const cacheDir = () => String(process.env.METEO_CACHE_DIR || '').trim() || path.join(process.cwd(), '.gev-cache', 'meteo');
  const inflight = new Map();
  let windowStartMs = 0;
  let windowCount = 0;
  let upstreamRequests = 0;
  let lastRun = null;
  let sharpModule = null;

  async function getSharp() {
    if (sharpModule) return sharpModule;
    try { sharpModule = (await import('sharp')).default; } catch { sharpModule = null; }
    return sharpModule;
  }

  function rateOk() {
    const now = Date.now();
    if (now - windowStartMs >= 3600_000) { windowStartMs = now; windowCount = 0; }
    return windowCount < RATE_PER_HOUR;
  }

  function ncssUrl(field, iso) {
    const vars = field.vars.map((v) => `var=${encodeURIComponent(v)}`).join('&');
    // vertCoord len pre výškové hladiny (10 m vietor, 2 m teplota); povrchové polia ho nemajú.
    const vert = Number.isFinite(field.vertCoord) ? `&vertCoord=${field.vertCoord}` : '';
    return `${NCSS}?${vars}&north=90&south=-90&west=-180&east=180&horizStride=1&time=${encodeURIComponent(iso)}${vert}&accept=netcdf`;
  }

  // Rasterizácia (NetCDF → RGBA) a beh modelu z reftime žijú v
  // src/data/meteoRasterize.js — zdieľané s offline pečením (scripts/meteo-bake).

  async function fetchSlice(fieldId, iso) {
    const field = METEO_FIELDS[fieldId];
    const sharp = await getSharp();
    if (!sharp) throw Object.assign(new Error('sharp unavailable'), { code: 'NO_SHARP' });
    windowCount += 1;
    upstreamRequests += 1;
    const res = await fetch(ncssUrl(field, iso), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'User-Agent': 'OKO dev (personal, non-commercial; cached 3 h)' },
    });
    if (!res.ok) throw new Error(`THREDDS HTTP ${res.status}`);
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error('THREDDS: oversized');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('THREDDS: oversized');
    const nc = parseNetcdf3(buf);
    const run = runIsoOf(nc);
    const raster = rasterizeMeteoField(fieldId, nc);
    const png = await sharp(raster.data, { raw: { width: raster.width, height: raster.height, channels: 4 } }).png({ compressionLevel: 6 }).toBuffer();
    return { png, run };
  }

  function paths(fieldId, iso) {
    const dir = path.join(cacheDir(), fieldId);
    const stem = iso.replace(/[:]/g, '');
    return { dir, png: path.join(dir, `${stem}.png`), meta: path.join(dir, `${stem}.json`) };
  }

  async function readCached(fieldId, iso) {
    const p = paths(fieldId, iso);
    try {
      const meta = JSON.parse(await fsp.readFile(p.meta, 'utf8'));
      const png = await fsp.readFile(p.png);
      return { png, meta };
    } catch { return null; }
  }

  /** Najnovší beh v cache (z .json metadát) — pre katalóg, keď proxy ešte nič neslúžila. */
  async function latestCachedRun() {
    try {
      const root = cacheDir();
      let best = null;
      for (const fieldId of await fsp.readdir(root)) {
        const dir = path.join(root, fieldId);
        const files = await fsp.readdir(dir).catch(() => []);
        for (const f of files) {
          if (!f.endsWith('.json')) continue;
          try {
            const meta = JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8'));
            if (meta.run && (!best || Date.parse(meta.run) > Date.parse(best.run))) best = meta;
          } catch { /* poškodený meta súbor preskočíme */ }
        }
      }
      return best;
    } catch { return null; }
  }

  /**
   * Najnovší beh: maximum z uložených rezov a posledného obslúženého (2026-10-09). Predtým katalóg hlásil beh
   * POSLEDNÉHO OBSLÚŽENÉHO rezu (lastRun) — po obnovení dát mohol ďalej ukazovať starý beh. Prepočet najviac
   * raz za minútu (číta .json všetkých rezov).
   */
  let runCache = { at: 0, value: null };
  async function newestKnownRun() {
    if (Date.now() - runCache.at < 60_000) return runCache.value;
    const cached = await latestCachedRun();
    const value = [cached?.run, lastRun].filter(Boolean).sort().at(-1) || null;
    runCache = { at: Date.now(), value };
    return value;
  }

  /** Či je krok (všetky polia) upečený — bake píše meta.baked = true. */
  async function stepBaked(iso) {
    const stem = iso.replace(/[:]/g, '');
    for (const fieldId of Object.keys(METEO_FIELDS)) {
      try {
        const meta = JSON.parse(await fsp.readFile(path.join(cacheDir(), fieldId, `${stem}.json`), 'utf8'));
        if (meta.baked !== true) return false;
      } catch { return false; }
    }
    return true;
  }

  async function getSlice(fieldId, iso) {
    const cached = await readCached(fieldId, iso);
    if (cached && Date.now() - Date.parse(cached.meta.fetchedAt) < TTL_MS) {
      if (cached.meta.run) lastRun = cached.meta.run;
      return { png: cached.png, run: cached.meta.run, stale: false, cached: true };
    }
    const key = `${fieldId}|${iso}`;
    if (inflight.has(key)) return inflight.get(key);
    if (!rateOk()) {
      if (cached) return { png: cached.png, run: cached.meta.run, stale: true, throttled: true };
      throw Object.assign(new Error('meteo: hourly upstream budget exhausted'), { code: 'BUDGET' });
    }
    const job = (async () => {
      try {
        const { png, run } = await fetchSlice(fieldId, iso);
        const p = paths(fieldId, iso);
        await fsp.mkdir(p.dir, { recursive: true });
        await fsp.writeFile(p.png, png);
        await fsp.writeFile(p.meta, JSON.stringify({ run, fetchedAt: new Date().toISOString(), iso, field: fieldId }));
        if (run) lastRun = run;
        return { png, run, stale: false };
      } catch (err) {
        if (cached) return { png: cached.png, run: cached.meta.run, stale: true, error: String(err?.message || err) };
        throw err;
      } finally {
        inflight.delete(key);
      }
    })();
    inflight.set(key, job);
    return job;
  }

  _meteoGetSlice = getSlice;
  return {
    name: 'meteo-proxy',
    configureServer(server) {
      server.middlewares.use('/api/meteo', async (req, res) => {
        const send = (status, obj) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify(obj));
        };
        try {
          const url = new URL(String(req.url || '/'), 'http://localhost');
          if (url.pathname === '/catalog') {
            const steps = forecastSteps(Date.now());
            // Bake stav: koľko krokov je upečených komplet (všetky polia) a
            // najnovší beh v cache. Katalóg pomenuje zdroj údajov.
            const bakedFlags = await Promise.all(steps.map((s) => stepBaked(s)));
            const bakedCount = bakedFlags.filter(Boolean).length;
            const run = await newestKnownRun();
            // Rovnaká hranica ako stráženie v admine (weatherHealth.METEO_MAX_RUN_AGE_H = 14 h, zdôvodnenie tam).
            const stale = !run || (Date.now() - Date.parse(run)) > METEO_MAX_RUN_AGE_H * 3600_000;
            return send(200, {
              model: 'GFS 0.25°', run, steps, attribution: ATTRIBUTION, stale,
              baked: bakedCount, bakedTotal: steps.length,
            });
          }
          if (url.pathname === '/health') {
            // Stráženie (admin, 2026-10-09): 503, keď je beh GFS starší než 14 h — predpoveď sa neobnovuje.
            const h = meteoRunHealth(await newestKnownRun());
            return send(h.ok ? 200 : 503, h);
          }
          if (url.pathname === '/status') {
            const cached = lastRun ? null : await latestCachedRun();
            return send(200, {
              upstreamRequests, windowCount, ratePerHour: RATE_PER_HOUR,
              run: lastRun || cached?.run || null, cacheDir: cacheDir(),
              sharp: Boolean(await getSharp()), lastBake: cached?.fetchedAt || null,
            });
          }
          if (url.pathname === '/point') {
            // Meteogram po kliknutí na mapu (2026-10-08): per-IP strop + služba s cache a stropom upstreamu.
            if (!_meteoPointRateLimiter(clientKey(req))) return send(429, { error: 'Rate limit exceeded' });
            const result = await _meteoPointService.get(url.searchParams.get('lat'), url.searchParams.get('lon'));
            if (result.status !== 200) return send(result.status, { error: result.error });
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600', 'X-Meteo-Point': result.cache || '' });
            return res.end(JSON.stringify(result.payload));
          }
          if (url.pathname !== '/slice') return send(404, { error: 'unknown endpoint' });
          const fieldId = String(url.searchParams.get('var') || '');
          const iso = String(url.searchParams.get('time') || '');
          if (!METEO_FIELDS[fieldId]) return send(400, { error: 'unknown var' });
          if (!/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/.test(iso)) return send(400, { error: 'time must be a whole-hour ISO UTC' });
          const slice = await getSlice(fieldId, iso);
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Cache-Control': 'private, max-age=600',
            'X-Meteo-Run': slice.run || '',
            'X-Meteo-Stale': slice.stale ? '1' : '0',
          });
          return res.end(slice.png);
        } catch (err) {
          const code = err?.code === 'BUDGET' ? 429 : (err?.code === 'NO_SHARP' ? 503 : 502);
          return send(code, { error: String(err?.message || err) });
        }
      });
    },
  };
}

/** Loopback test pre „iba lokálne" proxy (airframes) — žije v src/serverGuards.js. Exportované pre testy. */
export { isLoopbackAddress };

/**
 * Požiadavka naozaj z tohto počítača (2026-09-30). Loopback soket NESTAČÍ: cloudflared tunel
 * doručuje aj verejných návštevníkov okolive.sk z 127.0.0.1 (ACARS tak bol verejný napriek
 * „LEN LOKÁLNE"). Lokálna je len požiadavka bez hlavičiek Cloudflare/proxy a s hostiteľom
 * localhost. Exportované pre testy.
 */
export function isDirectLocalRequest(req) {
  if (!isLoopbackAddress(req?.socket?.remoteAddress)) return false;
  const h = req?.headers || {};
  if (h['cf-connecting-ip'] || h['cf-ray'] || h['cf-visitor'] || h['x-forwarded-for'] || h['x-forwarded-host']) return false;
  const host = String(h.host || '').trim().toLowerCase().replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost');
}

/**
 * Detect whether an Overpass API response body indicates rate-limiting.
 *
 * Checks for known rate-limit phrases in the body text regardless of
 * HTTP status code, since some mirrors return 200 with an error payload.
 *
 * @param {string} bodyText - Upstream response body.
 * @returns {boolean} True if the body looks rate-limited.
 */
function overpassLooksRateLimited(bodyText) {
  const text = String(bodyText || '').toLowerCase();
  return text.includes('rate_limited')
    || text.includes('quota of your ip address')
    || text.includes('dispatcher_client::request_read_and_idx::rate_limited')
    || text.includes('too many requests');
}

/**
 * Detect an Overpass HTTP-200 body that is actually a runtime FAILURE (server-side
 * timeout / out-of-memory) via its `remark`. These are transient upstream failures,
 * not authoritative empty results, so they must not be returned or cached.
 */
function overpassLooksRuntimeError(bodyText) {
  const text = String(bodyText || '').toLowerCase();
  return text.includes('runtime error')
    || text.includes('timed out')
    || text.includes('out of memory');
}

/** Evict oldest Overpass cache entries until size is within the cap. */
function trimOverpassCache() {
  while (_overpassCache.size > OVERPASS_CACHE_MAX_ENTRIES) {
    const oldestKey = _overpassCache.keys().next().value;
    if (!oldestKey) break;
    _overpassCache.delete(oldestKey);
  }
}

/**
 * Write a completed Overpass payload to the HTTP response.
 *
 * @param {import('http').ServerResponse} res - Node HTTP response.
 * @param {{status:number,body:string,contentType:string,endpoint:string}} payload
 * @param {string} [cacheStatus='MISS'] - 'HIT', 'MISS', or 'INFLIGHT'.
 */
function sendOverpassResponse(res, payload, cacheStatus = 'MISS') {
  res.writeHead(payload.status, {
    'Content-Type': payload.contentType || 'application/json',
    'Cache-Control': 'public, max-age=15',
    'X-Overpass-Cache': cacheStatus,
    'X-Overpass-Upstream': payload.endpoint || 'unknown',
  });
  res.end(payload.body || '');
}

/**
 * Try each Overpass upstream in order until one succeeds.
 *
 * Skips rate-limited or 5xx responses and falls through to the next
 * mirror. If all mirrors fail, returns the last rate-limited payload
 * (if any) or throws the last error.
 *
 * @param {string} body - URL-encoded Overpass QL query body.
 * @param {number} [maxResponseBytes] Endpoint-specific response cap.
 * @returns {Promise<{status:number,body:string,contentType:string,endpoint:string,rateLimited:boolean}>}
 */
async function fetchOverpassPayload(body, maxResponseBytes = OVERPASS_MAX_RESPONSE_BYTES) {
  let lastError = null;
  let lastRateLimitPayload = null;

  for (const endpoint of OVERPASS_UPSTREAMS) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), OVERPASS_TIMEOUT_MS);

    try {
      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'gods-eye-view-overpass-proxy/1.0',
        },
        body,
        signal: controller.signal,
      });

      const responseBody = await readResponseTextCapped(upstream, maxResponseBytes);
      const contentType = upstream.headers.get('content-type') || 'application/json';
      const status = upstream.status;
      const rateLimited = status === 429 || overpassLooksRateLimited(responseBody);
      const runtimeError = overpassLooksRuntimeError(responseBody);
      const payload = {
        status,
        body: responseBody,
        contentType,
        endpoint,
        rateLimited,
        runtimeError,
      };

      if (rateLimited) {
        lastRateLimitPayload = payload;
        continue;
      }
      // A 200 body carrying a runtime error / timeout is a transient upstream
      // failure — skip to the next mirror rather than returning or caching it.
      if (runtimeError) {
        lastError = new Error(`Overpass runtime error (${endpoint})`);
        continue;
      }
      if (status >= 500) {
        lastError = new Error(`Overpass upstream returned ${status} (${endpoint})`);
        continue;
      }

      // Success: decimate giant boundary geometry before it reaches the cache,
      // the disk, or the client (what makes the 32 MB read cap safe to hold).
      payload.body = simplifyOverpassPayloadBody(payload.body);
      return payload;
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  if (lastRateLimitPayload) return lastRateLimitPayload;
  throw lastError || new Error('All Overpass upstreams failed');
}

/**
 * Vite plugin: Overpass API proxy with response caching and request coalescing.
 *
 * Accepts POST requests at /api/overpass, normalizes the query body for
 * cache keying, and fans out to multiple Overpass mirrors with per-upstream
 * timeout and rate-limit detection. Successful responses are cached for
 * OVERPASS_CACHE_MS. Concurrent identical queries share a single upstream
 * request via the in-flight map.
 *
 * @returns {import('vite').Plugin}
 */
function overpassProxy() {
  return {
    name: 'overpass-proxy',
    configureServer(server) {
      server.middlewares.use('/api/overpass', async (req, res) => {
        // Hoisted out of the try so the catch's serve-stale lookup can see it
        // (a body-read failure would otherwise hit an out-of-scope reference).
        let cacheKey = null;
        try {
          if (req.method !== 'POST') {
            res.writeHead(405, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Method Not Allowed' }));
            return;
          }

          // Collect POST body with a hard byte cap (Overpass QL queries are small)
          let body;
          try {
            body = (await readRequestBodyCapped(req, OVERPASS_MAX_BODY_BYTES)).toString();
          } catch (err) {
            if (err?.code === 'BODY_TOO_LARGE') {
              res.writeHead(413, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: 'Overpass query too large' }));
              return;
            }
            throw err;
          }
          if (!body) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing Overpass query body' }));
            return;
          }

          // Validate + clamp the QL: reject unbounded/global queries and cap the
          // server-side timeout so a tiny body can't request planet-scale work.
          const sanitized = sanitizeOverpassBody(body);
          if (!sanitized.ok) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: sanitized.error }));
            return;
          }
          const safeBody = sanitized.body;

          // Normalize whitespace so semantically identical Overpass QL queries share cache entries
          cacheKey = safeBody.replace(/\s+/g, ' ').trim();
          const preflight = await resolveOverpassPreflight({
            cacheKey,
            memoryCache: _overpassCache,
            inFlight: _overpassInFlight,
            // Fresh-enough disk entries survive restarts and skip the public
            // mirrors; boundary-class queries keep their month-long TTL.
            readDisk: () => readOverpassDisk(cacheKey, overpassDiskTtlMs(cacheKey)),
            allowUpstream: () => _overpassRateLimiter(clientKey(req)),
          });
          if (preflight.source === 'RATE_LIMITED') {
            res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' });
            res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
            return;
          }
          if (preflight.source !== 'UPSTREAM') {
            if (preflight.source === 'DISK') {
              _overpassCache.set(cacheKey, preflight.payload);
              trimOverpassCache();
            }
            sendOverpassResponse(res, preflight.payload, preflight.source);
            return;
          }

          // From here onward the request is genuinely upstream-bound and has
          // consumed one local limiter slot. Cache and dedupe hits above do not.
          if (_overpassConcurrent >= OVERPASS_MAX_CONCURRENT) {
            res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '2' });
            res.end(JSON.stringify({ error: 'Overpass proxy busy — try again shortly' }));
            return;
          }
          _overpassConcurrent += 1;
          const requestPromise = fetchOverpassPayload(safeBody)
            .then((payload) => {
              if (payload.status < 500 && !payload.rateLimited && !payload.runtimeError) {
                const entry = { ...payload, cachedAt: Date.now() };
                _overpassCache.set(cacheKey, entry);
                trimOverpassCache();
                writeOverpassDisk(cacheKey, entry);
              }
              return payload;
            })
            .finally(() => {
              _overpassConcurrent -= 1;
              _overpassInFlight.delete(cacheKey);
            });

          _overpassInFlight.set(cacheKey, requestPromise);
          const payload = await requestPromise;
          // Degraded upstream (rate-limited on every mirror / 5xx / runtime
          // error): last-good roads beat an empty layer — serve stale from
          // memory or disk at ANY age before surfacing the failure.
          if (payload.rateLimited || payload.runtimeError || payload.status >= 500) {
            const stale = _overpassCache.get(cacheKey) || await readOverpassDisk(cacheKey, Infinity);
            if (stale) {
              sendOverpassResponse(res, stale, 'STALE');
              return;
            }
          }
          sendOverpassResponse(res, payload, 'MISS');
        } catch (e) {
          // Every mirror threw (network-level). Same serve-stale rule.
          const stale = cacheKey
            ? (_overpassCache.get(cacheKey) || await readOverpassDisk(cacheKey, Infinity).catch(() => null))
            : null;
          if (stale) {
            sendOverpassResponse(res, stale, 'STALE');
            return;
          }
          console.error('[Overpass Proxy]', e.message);
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Overpass proxy error' }));
        }
      });

      // Real OSM routing via the public FOSSGIS OSRM servers (foot/car/bike).
      // GET /api/route?profile=foot|car|bike&coords=lon,lat;lon,lat[;...]
      server.middlewares.use('/api/route', async (req, res) => {
        const fail = (msg) => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: msg }));
        };
        try {
          if (!_routeRateLimiter(clientKey(req))) {
            res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' });
            res.end(JSON.stringify({ ok: false, error: 'rate limited' }));
            return;
          }
          const url = new URL(req.url, 'http://localhost');
          const raw = (url.searchParams.get('profile') || 'foot').toLowerCase();
          const profile = (raw === 'car' || raw === 'driving') ? 'car'
            : (raw === 'bike' || raw === 'cycling' || raw === 'bicycle') ? 'bike'
              : (raw === 'foot' || raw === 'walking' || raw === 'walk') ? 'foot'
                : null;
          if (!profile) return fail('invalid profile');
          const osrmProfile = profile === 'car' ? 'driving' : profile;
          const pairs = (url.searchParams.get('coords') || '').split(';').map((s) => s.trim()).filter(Boolean);
          if (pairs.length < 2 || pairs.length > 12) return fail('need 2-12 coordinates');
          const clean = [];
          const pts = [];
          for (const pr of pairs) {
            const parts = pr.split(',');
            if (parts.length !== 2) return fail('invalid coordinate');
            const lon = Number(parts[0]);
            const lat = Number(parts[1]);
            if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
              return fail('invalid coordinate');
            }
            clean.push(`${lon},${lat}`);
            pts.push([lon, lat]);
          }
          // Reject obviously-abusive spans — a real walking/driving route is local,
          // so a cross-continent request is either a bug or an attempt to drive
          // heavy upstream OSRM work.
          let totalKm = 0;
          for (let i = 1; i < pts.length; i += 1) {
            // pts are [lon, lat]; existing haversineKm takes (lat1, lon1, lat2, lon2).
            const legKm = haversineKm(pts[i - 1][1], pts[i - 1][0], pts[i][1], pts[i][0]);
            if (legKm > ROUTE_MAX_LEG_KM) return fail('route leg too long');
            totalKm += legKm;
          }
          if (totalKm > ROUTE_MAX_TOTAL_KM) return fail('route too long');
          const coords = clean.join(';');
          const cacheKey = `${profile}|${coords}`;
          const now = Date.now();
          const cached = _routeCache.get(cacheKey);
          if (cached && now - cached.cachedAt <= ROUTE_CACHE_MS) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(cached.payload));
            return;
          }
          const upstream = `https://routing.openstreetmap.de/routed-${profile}/route/v1/${osrmProfile}/${coords}?overview=full&geometries=geojson&alternatives=false&steps=false`;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 12000);
          let osrm;
          try {
            const upstreamRes = await fetch(upstream, {
              signal: controller.signal,
              headers: { 'User-Agent': 'gods-eye-view/dev (local)' },
            });
            if (!upstreamRes.ok) return fail('no route found');
            const ctype = upstreamRes.headers.get('content-type') || '';
            if (!ctype.includes('json')) return fail('no route found');
            const text = await readResponseTextCapped(upstreamRes, ROUTE_MAX_RESPONSE_BYTES);
            osrm = JSON.parse(text);
          } finally {
            clearTimeout(timer);
          }
          const route = osrm?.routes?.[0];
          if (osrm?.code !== 'Ok' || !route?.geometry?.coordinates?.length) return fail('no route found');
          const payload = {
            ok: true,
            profile,
            distanceM: Math.round(route.distance),
            durationS: Math.round(route.duration),
            geometry: route.geometry.coordinates,
          };
          _routeCache.set(cacheKey, { payload, cachedAt: now });
          if (_routeCache.size > 200) _routeCache.delete(_routeCache.keys().next().value);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        } catch (e) {
          console.error('[Route Proxy]', e?.message || e);
          fail('route proxy error');
        }
      });
    },
  };
}

/**
 * Regional flight-fallback provider chain, in attempt order. adsb.lol is the
 * established primary fallback (ODbL); adsb.fi is the fallback's fallback
 * (fair-use, non-commercial, 1 req/s — and their limit counts ERROR responses
 * too, so each provider gets exactly ONE attempt per cache window, never a
 * retry loop). Both speak the readsb v2-compatible `{ac:[...], now}` shape,
 * so one normalizer covers the whole chain. adsb.fi deliberately uses /api/v3:
 * their v2 lat/lon variant is deprecated and returns a different shape than
 * the rest of v2 (README adsbfi/opendata).
 */
export const REGIONAL_FALLBACK_PROVIDERS = [
  {
    name: 'adsb.lol',
    url: (lat, lon, nm) => `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${nm}`,
  },
  {
    name: 'adsb.fi',
    url: (lat, lon, nm) => `https://opendata.adsb.fi/api/v3/lat/${lat}/lon/${lon}/dist/${nm}`,
  },
];

export function adsbLolFallbackAnchor(req) {
  const incoming = new URL(req?.url || '', 'http://localhost');
  const latitude = requiredFiniteQueryNumber(incoming.searchParams, 'lat');
  const longitude = requiredFiniteQueryNumber(incoming.searchParams, 'lon');
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

async function fetchAdsbLolPointFallback(req) {
  const anchor = adsbLolFallbackAnchor(req);
  if (!anchor) return null;
  const roundedLat = Math.round(anchor.latitude * 4) / 4;
  const roundedLon = Math.round(anchor.longitude * 4) / 4;
  const cacheKey = `${roundedLat.toFixed(2)},${roundedLon.toFixed(2)}`;
  const cached = _adsbLolPointCache.get(cacheKey);
  const now = Date.now();
  if (cached && now - cached.cachedAt < ADSBLOL_POINT_CACHE_MS) {
    return { ...cached, cacheStatus: 'HIT' };
  }

  const request = coalesceProxyRequest(_adsbLolPointInFlight, cacheKey, async () => {
    // One attempt per provider, in chain order — the first healthy response
    // wins and stamps the record with ITS name so the client chip stays
    // honest about where the data actually came from.
    let lastError = null;
    for (const provider of REGIONAL_FALLBACK_PROVIDERS) {
      // adsb.lol má 500 dopytov denne na IP (adsbLolBudget.js, 2026-10-23): hromadný druh `regional` ide len
      // z rozpočtu, inak rovno adsb.fi.
      const budgeted = provider.name === 'adsb.lol';
      if (budgeted && !adsbLolBudget.allow('regional')) continue;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      let answered = false;
      try {
        if (budgeted) adsbLolBudget.spend('regional');
        const upstream = await fetch(
          provider.url(roundedLat, roundedLon, ADSBLOL_POINT_RADIUS_NM),
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'gods-eye-view-adsblol-regional-fallback/1.0',
            },
            signal: controller.signal,
          },
        );
        answered = true;
        if (budgeted) adsbLolBudget.record('regional', { status: upstream.status, headers: upstream.headers });
        if (!upstream.ok) throw new Error(`upstream HTTP ${upstream.status}`);
        const payload = await readResponseJsonCapped(upstream, ADSBLOL_POINT_MAX_RESPONSE_BYTES);
        const normalized = normalizeAdsbLolPointResponse(payload);
        const record = {
          body: JSON.stringify(normalized),
          cachedAt: Date.now(),
          count: normalized.states.length,
          source: provider.name,
        };
        _adsbLolPointCache.delete(cacheKey);
        _adsbLolPointCache.set(cacheKey, record);
        while (_adsbLolPointCache.size > ADSBLOL_POINT_CACHE_MAX) {
          _adsbLolPointCache.delete(_adsbLolPointCache.keys().next().value);
        }
        return record;
      } catch (error) {
        lastError = error;
        if (budgeted && !answered) adsbLolBudget.record('regional', { error: true });
        if (error?.name !== 'AbortError') {
          console.warn(`[${provider.name} Flights Fallback]`, error?.message || error);
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }
    throw lastError ?? new Error('regional fallback chain exhausted');
  });
  try {
    const record = await request.promise;
    return { ...record, cacheStatus: request.shared ? 'INFLIGHT' : 'MISS' };
  } catch (error) {
    if (!request.shared && error?.name !== 'AbortError') {
      console.warn('[Regional Flights Fallback] chain exhausted:', error?.message || error);
    }
    return cached ? { ...cached, cacheStatus: 'STALE' } : null;
  }
}

async function serveAdsbLolPointFallback(req, res, requestedMode, reason) {
  const fallback = await fetchAdsbLolPointFallback(req);
  if (!fallback) return false;
  res.writeHead(200, {
    ...buildOpenSkyHeaders({
      cacheStatus: fallback.cacheStatus,
      requestedMode,
      usedMode: 'adsblol-regional',
      reason,
    }),
    'X-Flight-Source': fallback.source || 'adsb.lol',
    'X-Flight-Coverage': `${ADSBLOL_POINT_RADIUS_NM}nm regional fallback`,
    'X-Flight-Count': String(fallback.count),
  });
  res.end(fallback.body);
  return true;
}

function openSkySourceEpochMs(body) {
  try {
    const seconds = Number(JSON.parse(body)?.time);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : null;
  } catch {
    return null;
  }
}

function openSkySourceIsStale(sourceEpochMs, now = Date.now()) {
  return Number.isFinite(sourceEpochMs)
    && now - sourceEpochMs > OPENSKY_SOURCE_STALE_MS;
}

/**
 * Vite plugin: OpenSky Network proxy with multi-mode auth and response caching.
 *
 * Supports four auth modes controlled by OPENSKY_AUTH_MODE env:
 *   - 'oauth'  (default) — client_credentials bearer token
 *   - 'basic'  — HTTP Basic with OPENSKY_USERNAME / OPENSKY_PASSWORD
 *   - 'auto'   — try OAuth first, fall back to Basic, then anon
 *   - 'anon'   — no credentials
 *
 * Successful responses are cached for OPENSKY_CACHE_MS (~9 s). On
 * upstream failure the proxy serves a stale cached response if available, or
 * a bounded 250 nm adsb.lol point snapshot around the current view anchor.
 *
 * @returns {import('vite').Plugin}
 */
/**
 * Vite plugin: história letov (2026-09-07, používateľ: „chcem spätne nájsť
 * let, trackovať ho, dobré grafické zobrazenie").
 *
 * Záznam: obal nad `res.end` pre /api/opensky a /api/adsblol/mil — telo,
 * ktoré proxy už posiela klientovi, sa zapíše do SQLite
 * (.gev-cache/flight-history.sqlite, flightHistoryStore.js). Žiadny nový
 * zdroj; ten istý snímok z cache sa nezapíše dvakrát (kľúč time+počet).
 * Keď nikto nepozerá, strážca (flightHistoryKeeper.js, 2026-09-30) si tie
 * isté dve lokálne adresy pýta sám — v rámci denných kreditov OpenSky
 * s rezervou pre živú mapu — takže história nemá diery. Musí byť zaregistrovaný PRED openSkyProxy a
 * adsbLolProxy — connect volá middleware v poradí registrácie.
 *
 * Čítanie:
 *   GET /api/history/status
 *   GET /api/history/search?q=<callsign prefix|hex>&hours=24&limit=50
 *   GET /api/history/track?icao24=<hex>&from=<epoch s>&to=<epoch s>
 *   GET /api/history/leg?id=<n>
 * Retencia FLIGHT_HISTORY_RETENTION_DAYS (default 7). FLIGHT_HISTORY=off vypne,
 * FLIGHT_HISTORY_KEEPER=off vypne len strážcu.
 */
// ---------------------------------------------------------------------------
// Gas prices proxy — ACER TERMINAL (daily, public CSV) + IMF via FRED (monthly)
// ---------------------------------------------------------------------------
/**
 * Panel PLYN, karta CENY (2026-09-13, používateľ: „reálne dáta, ceny na
 * burzách, história … platiť nechcem"): dva verejné zdroje bez kľúča.
 *  - ACER TERMINAL historický CSV (nariadenie Rady (EÚ) 2022/2576): denná cena
 *    LNG pre EÚ/SZ/J v €/MWh + LNG benchmark; TTF front-month sa odvodí ako
 *    eu − benchmark (parseAcerCsv). ACER zverejňuje v pracovné dni do 18:00
 *    a 21:00 CET → TTL 6 h, serve-stale 7 dní.
 *  - IMF Primary Commodity Prices cez keyless FRED CSV (PNGASEUUSDM, mesačne
 *    od 1992) + kurz DEXUSEU na prepočet do €/MWh. Voliteľné: keď FRED zlyhá,
 *    ceny ACER idú aj tak (monthly.rows = [], monthly.error).
 * Cache pamäť + disk (.gev-cache/gas/prices.json), single-flight, limiter
 * 20/min/IP, User-Agent s kontaktom, strop 4 MB / 25 s na zdroj. Burzové
 * kotácie (EEX, ICE) sú platené a sem nikdy nepatria.
 * @returns {import('vite').Plugin}
 */
function gasProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'gas');
  const PRICES_PATH = path.join(CACHE_DIR, 'prices.json');
  const TTL_MS = 6 * 60 * 60_000;
  const STALE_MAX_MS = 7 * 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 25_000;
  const MAX_BYTES = 4 * 1024 * 1024;
  const USER_AGENT = 'OKO-gas/0.1 (https://github.com/vladouh76; vladouh76@gmail.com) node-fetch';
  const FLOWS_PATH = path.join(CACHE_DIR, 'flows.json');
  // ENTSOG čl. 5.6 (nezaťažovať platformu): jeden filtrovaný dopyt za hodinu
  // pre všetkých 32 smerov; čl. 5.7 povoľuje automatické sťahovanie cez API.
  const FLOWS_TTL_MS = 60 * 60_000;
  const FLOWS_STALE_MAX_MS = 3 * 24 * 60 * 60_000;
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const inFlight = new Map();

  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=900' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }
  /**
   * Spoločná obsluha cachovanej trasy: pamäť → disk → limiter → single-flight
   * → čerstvé, pri chybe stale (do staleMaxMs) alebo 502.
   */
  function cachedRoute(name, { diskPath, ttlMs, staleMaxMs, build }) {
    const state = { mem: null, lastError: null };
    async function readDisk() {
      try {
        const parsed = JSON.parse(await fsp.readFile(diskPath, 'utf8'));
        if (Number.isFinite(parsed?.at) && typeof parsed?.body === 'string') return parsed;
      } catch { /* miss */ }
      return null;
    }
    async function writeDisk(entry) {
      try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(diskPath, JSON.stringify(entry), 'utf8'); }
      catch (error) { console.warn('[gas-proxy] ' + name + ' cache write failed: ' + (error?.message || error)); }
    }
    async function current() {
      if (!state.mem) state.mem = await readDisk();
      return state.mem;
    }
    async function handler(req, res) {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
      const now = Date.now();
      const mem = await current();
      if (mem && now - mem.at < ttlMs) { send(res, 200, mem.body, 'HIT'); return; }
      if (!limiter(clientKey(req))) {
        if (mem) { send(res, 200, mem.body, 'STALE-RATELIMIT'); return; }
        send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
      }
      const stale = mem && now - mem.at < staleMaxMs ? mem : null;
      const request = coalesceProxyRequest(inFlight, name, build);
      try {
        const fresh = await request.promise;
        state.mem = fresh;
        state.lastError = null;
        void writeDisk(fresh);
        send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
      } catch (error) {
        state.lastError = String(error?.message || error);
        if (stale) {
          if (!request.shared) console.warn('[gas-proxy] ' + name + ' refresh failed (' + state.lastError + ') — serving stale cache');
          send(res, 200, stale.body, 'STALE-ERROR');
          return;
        }
        send(res, 502, JSON.stringify({ error: 'upstream', detail: state.lastError }), 'NONE');
      }
    }
    return { handler, state, current };
  }
  async function fetchText(url) {
    const upstream = await fetch(url, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT, Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5' },
    });
    if (!upstream.ok) {
      await readResponseTextCapped(upstream, 64 * 1024).catch(() => '');
      const error = new Error('upstream HTTP ' + upstream.status + ' (' + new URL(url).host + ')');
      error.upstreamStatus = upstream.status;
      throw error;
    }
    return readResponseTextCapped(upstream, MAX_BYTES);
  }
  // GIE AGSI+ (zásobníky) a ALSI (LNG): kľúč GIE_API_KEY z .env len v hlavičke
  // x-key zo servera; bez kľúča 503 no_key (panel to prizná). GIE publikuje
  // raz denne (EÚ agregát večer, krajiny ráno) → TTL 3 h, stale 7 dní.
  // Podmienka GIE: „a clear indication on GIE as data source is mandatory"
  // → GIE_ATTRIBUTION v päte karty.
  const STORAGE_PATH = path.join(CACHE_DIR, 'storage.json');
  const LNG_PATH = path.join(CACHE_DIR, 'lng.json');
  const GIE_TTL_MS = 3 * 60 * 60_000;
  const GIE_STALE_MAX_MS = 7 * 24 * 60 * 60_000;
  const gieKey = () => String(process.env.GIE_API_KEY || '').trim();
  async function fetchGie(url) {
    const upstream = await fetch(url, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { 'x-key': gieKey(), 'User-Agent': USER_AGENT, Accept: 'application/json' },
    });
    if (!upstream.ok) {
      await readResponseTextCapped(upstream, 64 * 1024).catch(() => '');
      const error = new Error('upstream HTTP ' + upstream.status + ' (' + new URL(url).host + ')');
      error.upstreamStatus = upstream.status;
      throw error;
    }
    return JSON.parse(await readResponseTextCapped(upstream, MAX_BYTES));
  }
  async function buildGie(kind) {
    const started = Date.now();
    const plan = kind === 'alsi' ? alsiPlan(Date.now()) : agsiPlan(Date.now());
    const results = {};
    const errors = {};
    for (const step of plan) {
      try {
        const json = await fetchGie(step.url);
        results[step.key] = Array.isArray(json?.data) ? json.data : [];
      } catch (error) {
        errors[step.key] = String(error?.message || error);
        if (step.key === 'eu') throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const payload = buildGiePayload(kind, results, { fetchedAt: Date.now(), errors });
    const failed = Object.keys(errors);
    console.log('[gas-proxy] ' + kind + ': EU ' + payload.eu.series.length + ' days, ' + payload.countries.filter((c) => c.series.length).length + '/' + payload.countries.length + ' countries in ' + (Date.now() - started) + ' ms' + (failed.length ? ' — failed: ' + failed.join(', ') : ''));
    return { at: Date.now(), body: JSON.stringify(payload) };
  }
  async function buildFlows() {
    const started = Date.now();
    const window = flowWindow(Date.now());
    const json = JSON.parse(await fetchText(entsogFlowsUrl(GAS_FLOW_POINTS, window)));
    const rows = Array.isArray(json?.operationalData) ? json.operationalData : [];
    if (!rows.length) throw new Error('ENTSOG returned no rows' + (json?.message ? ' (' + json.message + ')' : ''));
    const payload = buildFlowsPayload(rows, { fetchedAt: Date.now(), window });
    const withData = payload.points.filter((p) => p.latest).length;
    console.log('[gas-proxy] flows: ENTSOG ' + rows.length + ' rows, ' + withData + '/' + GAS_FLOW_POINTS.length + ' point-directions with data in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body: JSON.stringify(payload) };
  }
  async function buildPrices() {
    const started = Date.now();
    const acer = parseAcerCsv(await fetchText(ACER_HISTORICAL_URL));
    if (!acer.length) throw new Error('ACER CSV has no rows');
    let monthly = [];
    let monthlyError = null;
    try {
      const [gasCsv, fxCsv] = await Promise.all([fetchText(fredCsvUrl(FRED_EU_GAS_SERIES)), fetchText(fredCsvUrl(FRED_USD_PER_EUR_SERIES))]);
      monthly = monthlyEurPerMwh(parseFredCsv(gasCsv), parseFredCsv(fxCsv));
    } catch (error) {
      monthlyError = String(error?.message || error);
      console.warn('[gas-proxy] FRED monthly failed: ' + monthlyError + ' — serving ACER only');
    }
    const latestDate = acer[acer.length - 1].date;
    const body = JSON.stringify({
      acer: { rows: acer, latestDate, source: 'ACER TERMINAL · LNG price assessment & benchmark (Regulation (EU) 2022/2576)', url: ACER_HISTORICAL_URL },
      monthly: { rows: monthly, error: monthlyError, source: 'IMF Primary Commodity Prices via FRED (PNGASEUUSDM), USD→EUR via FRED DEXUSEU monthly average', url: fredCsvUrl(FRED_EU_GAS_SERIES) },
      fetchedAt: Date.now(),
    });
    console.log('[gas-proxy] prices: ACER ' + acer.length + ' days (latest ' + latestDate + '), monthly ' + monthly.length + ' in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body };
  }
  // Dovoz plynu podľa partnerskej krajiny (Eurostat nrg_ti_gasm, mesačne,
  // bez kľúča; Eurostat: „reuse … authorised provided the source is
  // acknowledged", zmeny dát treba uviesť → zoskupenie je pomenované v karte).
  // Eurostat aktualizuje raz mesačne → TTL 24 h, stale 30 d; proxy vracia už
  // zoskupený malý payload (~66 mesiacov × 9 skupín), nie 300 kB JSON-stat.
  const IMPORTS_PATH = path.join(CACHE_DIR, 'imports.json');
  const IMPORTS_TTL_MS = 24 * 60 * 60_000;
  const IMPORTS_STALE_MAX_MS = 30 * 24 * 60 * 60_000;
  async function buildImports() {
    const started = Date.now();
    const json = JSON.parse(await fetchText(eurostatImportsUrl()));
    const payload = buildImportsPayload(json, { fetchedAt: Date.now() });
    if (!payload.months.length) throw new Error('Eurostat returned no months with a total');
    const latest = payload.months[payload.months.length - 1];
    console.log('[gas-proxy] imports: Eurostat ' + payload.months.length + ' months (latest ' + latest + ', updated ' + payload.updated + ') in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body: JSON.stringify(payload) };
  }
  const prices = cachedRoute('prices', { diskPath: PRICES_PATH, ttlMs: TTL_MS, staleMaxMs: STALE_MAX_MS, build: buildPrices });
  const imports = cachedRoute('imports', { diskPath: IMPORTS_PATH, ttlMs: IMPORTS_TTL_MS, staleMaxMs: IMPORTS_STALE_MAX_MS, build: buildImports });
  const importsSummary = async () => {
    const entry = await imports.current();
    let latestMonth = null;
    let months = null;
    let updated = null;
    try {
      const parsed = entry ? JSON.parse(entry.body) : null;
      months = parsed?.months?.length ?? null;
      latestMonth = months ? parsed.months[months - 1] : null;
      updated = parsed?.updated ?? null;
    } catch { /* diagnostika */ }
    return { cachedAt: entry?.at ?? null, latestMonth, months, updated, ttlMs: IMPORTS_TTL_MS, lastError: imports.state.lastError };
  };
  const flows = cachedRoute('flows', { diskPath: FLOWS_PATH, ttlMs: FLOWS_TTL_MS, staleMaxMs: FLOWS_STALE_MAX_MS, build: buildFlows });
  const storage = cachedRoute('storage', { diskPath: STORAGE_PATH, ttlMs: GIE_TTL_MS, staleMaxMs: GIE_STALE_MAX_MS, build: () => buildGie('agsi') });
  const lng = cachedRoute('lng', { diskPath: LNG_PATH, ttlMs: GIE_TTL_MS, staleMaxMs: GIE_STALE_MAX_MS, build: () => buildGie('alsi') });
  const withGieKey = (route) => (req, res) => {
    if (!gieKey()) { send(res, 503, JSON.stringify({ error: 'no_key', detail: 'GIE_API_KEY missing' }), 'NONE'); return; }
    return route.handler(req, res);
  };
  const gieSummary = async (route) => {
    const entry = await route.current();
    let latestDate = null;
    let countries = null;
    try {
      const parsed = entry ? JSON.parse(entry.body) : null;
      const eu = parsed?.eu?.series;
      latestDate = Array.isArray(eu) && eu.length ? eu[eu.length - 1].date : null;
      countries = Array.isArray(parsed?.countries) ? parsed.countries.filter((c) => c.series?.length).length : null;
    } catch { /* diagnostika */ }
    return { cachedAt: entry?.at ?? null, latestDate, countries, ttlMs: GIE_TTL_MS, lastError: route.state.lastError };
  };
  // Plynovody EÚ + bývalý ZSSR (etapa 5): statický OSM snímok zo
  // `scripts/build-gas-pipelines.mjs` (.gev-cache/gas/pipelines.geojsonl,
  // ~6 MB, + pipelines.meta.json s provenance). Za behu žiadny upstream dopyt
  // — súbor sa streamuje z disku s ETag (veľkosť+mtime), deň v cache
  // prehliadača (klient ho verziuje dátumom snímku) a gzipom, keď ho klient
  // prijme (~4× menej). Bez snímku 404 no_snapshot — vrstva to prizná.
  const PIPELINES_PATH = path.join(CACHE_DIR, 'pipelines.geojsonl');
  const PIPELINES_META_PATH = path.join(CACHE_DIR, 'pipelines.meta.json');
  // Ropovody (etapa 2, 2026-09-19) idú z VLASTNÉHO snímku a vlastného adresára.
  // Zlúčiť ich s plynovým súborom sa nesmie: podľa ODbL by z celku bola
  // Derivative Database, kým dve nezávislé databázy vedľa seba sú Collective
  // Database, vyňatá podľa §4.5(a). Servírovanie je inak identické.
  const OIL_CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'oil');
  const OIL_PIPELINES_PATH = path.join(OIL_CACHE_DIR, 'pipelines.geojsonl');
  const OIL_PIPELINES_META_PATH = path.join(OIL_CACHE_DIR, 'pipelines.meta.json');
  const noSnapshot = (res, script = 'build-gas-pipelines.mjs') => send(res, 404, JSON.stringify({ error: 'no_snapshot', detail: 'run: node scripts/' + script }), 'NONE');
  const pipelinesFile = (filePath, contentType, script = 'build-gas-pipelines.mjs') => async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    let stat;
    try { stat = await fsp.stat(filePath); } catch { noSnapshot(res, script); return; }
    if (!stat.isFile() || stat.size === 0) { noSnapshot(res, script); return; }
    const etag = '"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
    const headers = { 'Cache-Control': 'public, max-age=86400', ETag: etag, Vary: 'Accept-Encoding', 'X-GEV-Cache': 'FILE' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    headers['Content-Type'] = contentType;
    if (gzip) headers['Content-Encoding'] = 'gzip'; else headers['Content-Length'] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(filePath);
    stream.on('error', (error) => { console.warn('[gas-proxy] pipelines read failed: ' + (error?.message || error)); try { res.destroy(); } catch { /* už zavreté */ } });
    if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
  };
  async function pipelinesSummary() {
    try {
      const [meta, stat] = await Promise.all([fsp.readFile(PIPELINES_META_PATH, 'utf8').then(JSON.parse), fsp.stat(PIPELINES_PATH)]);
      return { snapshot: meta?.snapshot ?? null, features: meta?.features ?? null, lengthKm: meta?.lengthKm ?? null, bytes: stat.size };
    } catch {
      return { snapshot: null, features: 0, lengthKm: null, bytes: 0 };
    }
  }
  // LNG tankery v dosahu AIS (etapa 8): číta úložisko AISStream TEJTO relácie
  // (žiadne nové pripojenie — feed zapína a platí vrstva Živé plavidlá AIS;
  // bez nej odpoveď hovorí active:false a karta to prizná), potvrdzuje IMO/MMSI
  // proti zoznamu Wikidata (CC0, local_data/lng_fleet), inak heuristika
  // meno / cieľ / dĺžka v lngFleet.js. Odpoveď je živá → no-store.
  const LNG_FLEET_FILE = path.join(process.cwd(), 'src', 'data', 'local_data', 'lng_fleet', 'lng-carriers.json');
  let _lngFleetIndex = null;
  function lngFleetIndex() {
    if (!_lngFleetIndex) {
      let json = null;
      try { json = JSON.parse(fs.readFileSync(LNG_FLEET_FILE, 'utf8')); } catch (error) { console.warn('[gas-proxy] lng fleet list unavailable: ' + (error?.message || error)); }
      _lngFleetIndex = buildLngFleetIndex(json);
    }
    return _lngFleetIndex;
  }
  function lngFleetFeed() {
    const feed = aisStreamStatusSnapshot();
    return { status: feed?.status ?? null, error: feed?.error ?? null, lastMessageAt: feed?.lastMessageAt ?? null, active: Boolean(_aisAdapter), retained: _aisStreamVessels.size };
  }
  function install(middlewares) {
    middlewares.use('/api/gas/prices', prices.handler);
    middlewares.use('/api/gas/flows', flows.handler);
    middlewares.use('/api/gas/lng-fleet', (req, res) => {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
      const feed = lngFleetFeed();
      const payload = buildLngFleetPayload(feed.active ? _aisStreamVessels.values() : [], lngFleetIndex(), { now: Date.now(), feed });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-GEV-Cache': 'NONE' });
      res.end(JSON.stringify(payload));
    });
    middlewares.use('/api/gas/storage', withGieKey(storage));
    middlewares.use('/api/gas/lng', withGieKey(lng));
    // Prefixové párovanie connectu: /meta musí byť zaregistrované PRED súborom.
    middlewares.use('/api/gas/pipelines/meta', pipelinesFile(PIPELINES_META_PATH, 'application/json; charset=utf-8'));
    middlewares.use('/api/gas/pipelines', pipelinesFile(PIPELINES_PATH, 'application/x-ndjson; charset=utf-8'));
    // Ropovody — to isté, aj s tým istým poradím: /meta PRED súborom, inak by
    // prefixové párovanie connectu poslalo na /meta celý 1,2 MB ndjson.
    middlewares.use('/api/oil/pipelines/meta', pipelinesFile(OIL_PIPELINES_META_PATH, 'application/json; charset=utf-8', 'build-oil-pipelines.mjs'));
    middlewares.use('/api/oil/pipelines', pipelinesFile(OIL_PIPELINES_PATH, 'application/x-ndjson; charset=utf-8', 'build-oil-pipelines.mjs'));
    // Celý svet po bunkách (2026-11-07): nový klient berie bunky vo výhľade; `pipelines.geojsonl`
    // ostáva pôvodné okno pre starý klient, ktorý snímok načítava naraz. Plyn a ropa ostávajú
    // dve samostatné databázy (ODbL §4.5(a)) — každá vlastný adresár buniek aj vlastná trasa.
    const gasCells = snapshotCellRoutes(path.join(CACHE_DIR, 'cells'), { script: 'build-gas-pipelines.mjs', label: 'gas-proxy' });
    const oilCells = snapshotCellRoutes(path.join(OIL_CACHE_DIR, 'cells'), { script: 'build-oil-pipelines.mjs', label: 'gas-proxy' });
    middlewares.use('/api/gas/cells', gasCells.indexHandler);
    middlewares.use('/api/gas/cell/', gasCells.cellHandler);
    middlewares.use('/api/oil/cells', oilCells.indexHandler);
    middlewares.use('/api/oil/cell/', oilCells.cellHandler);
    middlewares.use('/api/gas/imports', imports.handler);
    middlewares.use('/api/gas/status', async (req, res) => {
      const p = await prices.current();
      const f = await flows.current();
      const gie = { hasKey: Boolean(gieKey()), keyLength: gieKey().length, storage: await gieSummary(storage), lng: await gieSummary(lng) };
      let latestDate = null;
      let monthly = null;
      let flowsLatest = null;
      let flowsWithData = null;
      try { const parsed = p ? JSON.parse(p.body) : null; latestDate = parsed?.acer?.latestDate ?? null; monthly = parsed?.monthly?.rows?.length ?? null; } catch { /* diagnostika */ }
      try {
        const parsed = f ? JSON.parse(f.body) : null;
        const pts = Array.isArray(parsed?.points) ? parsed.points : [];
        flowsWithData = f ? pts.filter((x) => x.latest).length : null;
        for (const x of pts) if (x.latest?.date && (!flowsLatest || x.latest.date > flowsLatest)) flowsLatest = x.latest.date;
      } catch { /* diagnostika */ }
      send(res, 200, JSON.stringify({
        prices: { cachedAt: p?.at ?? null, latestDate, monthlyRows: monthly, ttlMs: TTL_MS, lastError: prices.state.lastError },
        flows: { cachedAt: f?.at ?? null, latestDate: flowsLatest, pointsWithData: flowsWithData, points: GAS_FLOW_POINTS.length, ttlMs: FLOWS_TTL_MS, lastError: flows.state.lastError },
        gie,
        pipelines: await pipelinesSummary(),
        imports: await importsSummary(),
        lngFleet: { ships: lngFleetIndex().ships, feed: lngFleetFeed() },
      }), 'NONE');
    });
  }
  return {
    name: 'gas-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * ELEKTRINA (2026-11-06): prenosová sieť ≥ 220 kV a toky cez hranice.
 *  - `/api/power/lines` (+ `/meta` PRED ním — connect páruje prefixom):
 *    statický OSM snímok zo `scripts/build-power-lines.mjs`
 *    (.gev-cache/power/lines.geojsonl), streamovaný z disku s ETag, deň
 *    v cache prehliadača, gzip; bez snímku 404 `no_snapshot` — vrstva potom
 *    kreslí bundlovaný extrakt Slovenska a prizná to.
 *  - `/api/power/flows`: cezhraničné fyzické toky z Energy-Charts (Fraunhofer
 *    ISE, dáta ENTSO-E, CC BY 4.0, bez kľúča) pre všetky pokryté krajiny.
 *    API pri ~10 rýchlych dopytoch vracia 429 (overené 2026-11-06), preto
 *    krajiny idú za sebou s rozostupom 4 s, raz za hodinu, cache na disku,
 *    pri chybe stale do 2 dní. Krajina, ktorá zlyhá, sa zapíše do `errors`
 *    a ostatné prejdú — jedna hranica nepokazí celú odpoveď.
 */
/**
 * Bunky snímku čiar (2026-11-07, spoločné pre elektrinu, plynovody a ropovody): index
 * `<dir>/index.json` a súbory `<dir>/<id>.geojsonl`, ktoré zapisuje build (writeCells
 * v scripts/lib/pipelineSnapshot.mjs). Server nič neparsuje — streamuje súbory s ETag
 * (veľkosť + mtime) a gzipom. Bunka bez súboru (oceán) = prázdna odpoveď, bez indexu
 * 404 `no_snapshot` (klient vtedy spadne na celý snímok alebo núdzovku).
 */
function snapshotCellRoutes(cellsDir, { script, label }) {
  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-GEV-Cache': 'NONE' });
    res.end(body);
  };
  const noSnapshot = (res) => sendJson(res, 404, JSON.stringify({ error: 'no_snapshot', detail: 'run: node scripts/' + script }));
  async function streamFile(req, res, filePath, contentType, cacheControl) {
    let stat;
    try { stat = await fsp.stat(filePath); } catch { noSnapshot(res); return; }
    if (!stat.isFile() || stat.size === 0) { noSnapshot(res); return; }
    const etag = '"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
    const headers = { 'Cache-Control': cacheControl, ETag: etag, Vary: 'Accept-Encoding', 'X-GEV-Cache': 'FILE' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    headers['Content-Type'] = contentType;
    if (gzip) headers['Content-Encoding'] = 'gzip'; else headers['Content-Length'] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(filePath);
    stream.on('error', (error) => { console.warn('[' + label + '] cell read failed: ' + (error?.message || error)); try { res.destroy(); } catch { /* už zavreté */ } });
    if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
  }
  async function indexHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, JSON.stringify({ error: 'Method Not Allowed' })); return; }
    await streamFile(req, res, path.join(cellsDir, 'index.json'), 'application/json; charset=utf-8', 'no-cache');
  }
  async function cellHandler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, JSON.stringify({ error: 'Method Not Allowed' })); return; }
    const id = decodeURIComponent(String(req.url || '').replace(/^\//, '').split('?')[0]);
    if (!/^-?\d{1,2}_-?\d{1,3}$/.test(id)) { sendJson(res, 400, JSON.stringify({ error: 'bad_cell' })); return; }
    const file = path.join(cellsDir, id + '.geojsonl');
    const exists = await fsp.stat(file).then((st) => st.isFile()).catch(() => false);
    if (!exists) {
      const indexExists = await fsp.stat(path.join(cellsDir, 'index.json')).then(() => true).catch(() => false);
      if (!indexExists) { noSnapshot(res); return; }
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'public, max-age=86400', 'X-GEV-Cache': 'EMPTY' });
      res.end('');
      return;
    }
    await streamFile(req, res, file, 'application/x-ndjson; charset=utf-8', 'public, max-age=86400');
  }
  return { indexHandler, cellHandler };
}

function powerProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'power');
  const LINES_PATH = path.join(CACHE_DIR, 'lines.geojsonl');
  const LINES_META_PATH = path.join(CACHE_DIR, 'lines.meta.json');
  const FLOWS_PATH = path.join(CACHE_DIR, 'flows.json');
  const FLOWS_TTL_MS = 60 * 60_000;
  const FLOWS_STALE_MAX_MS = 2 * 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 25_000;
  const USER_AGENT = 'OKO-power/0.1 (https://github.com/vladouh76) node-fetch';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const inFlight = new Map();

  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=600' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }
  const noSnapshot = (res) => send(res, 404, JSON.stringify({ error: 'no_snapshot', detail: 'run: node scripts/build-power-lines.mjs' }), 'NONE');
  const linesFile = (filePath, contentType, cacheControl = 'public, max-age=86400') => async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    let stat;
    try { stat = await fsp.stat(filePath); } catch { noSnapshot(res); return; }
    if (!stat.isFile() || stat.size === 0) { noSnapshot(res); return; }
    const etag = '"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
    const headers = { 'Cache-Control': cacheControl, ETag: etag, Vary: 'Accept-Encoding', 'X-GEV-Cache': 'FILE' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    headers['Content-Type'] = contentType;
    if (gzip) headers['Content-Encoding'] = 'gzip'; else headers['Content-Length'] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(filePath);
    stream.on('error', (error) => { console.warn('[power-proxy] lines read failed: ' + (error?.message || error)); try { res.destroy(); } catch { /* už zavreté */ } });
    if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
  };

  // Spoločný rad dopytov na Energy-Charts (2026-11-07): toky (36 krajín) aj trh
  // (6 zón + výroba SR) idú za sebou s rozostupom POWER_FLOW_REQUEST_GAP_MS a po 429
  // čakajú podľa Retry-After (1–30 s, overené 2026-11-06). Dva súbežné cykly by si
  // navzájom zbierali 429 — preto jeden rad pre celú proxy.
  let ecChain = Promise.resolve();
  let ecLastAt = 0;
  function ecFetchJson(url) {
    const run = async () => {
      const wait = ecLastAt + POWER_FLOW_REQUEST_GAP_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      for (let attempt = 1; attempt <= POWER_FLOW_MAX_ATTEMPTS; attempt++) {
        ecLastAt = Date.now();
        try {
          const upstream = await fetch(url, {
            signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
            headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
          });
          if (upstream.status === 429 && attempt < POWER_FLOW_MAX_ATTEMPTS) {
            await new Promise((resolve) => setTimeout(resolve, retryAfterMs(upstream.headers.get('retry-after'))));
            continue;
          }
          return upstream.ok ? { json: await upstream.json(), error: null } : { json: null, error: 'HTTP ' + upstream.status };
        } catch (error) {
          return { json: null, error: String(error?.message || error) };
        }
      }
      return { json: null, error: 'HTTP 429' };
    };
    const job = ecChain.then(run, run);
    ecChain = job.catch(() => {});
    return job;
  }

  async function buildFlows() {
    const started = Date.now();
    const results = [];
    for (const [iso, code] of Object.entries(POWER_FLOW_COUNTRIES)) {
      const r = await ecFetchJson(energyChartsCbpfUrl(code, Date.now()));
      results.push({ iso, json: r.json, error: r.error });
    }
    const payload = buildPowerFlowsPayload(results, { fetchedAt: Date.now() });
    const pairs = Object.keys(payload.pairs).length;
    if (!pairs) throw new Error('Energy-Charts returned no border series (' + Object.keys(payload.errors).length + ' countries failed)');
    console.log('[power-proxy] flows: ' + payload.countries.length + ' countries, ' + pairs + ' borders, ' + Object.keys(payload.errors).length + ' failed in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body: JSON.stringify(payload) };
  }
  /**
   * Trasa s cache na disku a „stale-while-revalidate": do TTL z pamäte, potom
   * posledná odpoveď hneď a obnova na pozadí (obnova tokov trvá minúty); čaká
   * len úplne prvý dopyt. Pri chybe obnovy ostáva stará odpoveď do staleMaxMs.
   */
  function swrRoute(name, { diskPath, ttlMs, staleMaxMs, build }) {
    const route = { mem: null, lastError: null };
    async function current() {
      if (!route.mem) {
        try {
          const parsed = JSON.parse(await fsp.readFile(diskPath, 'utf8'));
          if (Number.isFinite(parsed?.at) && typeof parsed?.body === 'string') route.mem = parsed;
        } catch { /* miss */ }
      }
      return route.mem;
    }
    async function handler(req, res) {
      if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
      const now = Date.now();
      const mem = await current();
      if (mem && now - mem.at < ttlMs) { send(res, 200, mem.body, 'HIT'); return; }
      if (!limiter(clientKey(req))) {
        if (mem) { send(res, 200, mem.body, 'STALE-RATELIMIT'); return; }
        send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
      }
      const stale = mem && now - mem.at < staleMaxMs ? mem : null;
      const request = coalesceProxyRequest(inFlight, name, build);
      const commit = request.promise.then((fresh) => {
        route.mem = fresh;
        route.lastError = null;
        fsp.mkdir(CACHE_DIR, { recursive: true }).then(() => fsp.writeFile(diskPath, JSON.stringify(fresh), 'utf8')).catch((error) => console.warn('[power-proxy] ' + name + ' cache write failed: ' + (error?.message || error)));
        return fresh;
      }, (error) => {
        route.lastError = String(error?.message || error);
        if (!request.shared) console.warn('[power-proxy] ' + name + ' refresh failed (' + route.lastError + ')' + (stale ? ' — serving stale cache' : ''));
        throw error;
      });
      if (stale) { commit.catch(() => {}); send(res, 200, stale.body, 'STALE-REVALIDATE'); return; }
      try {
        const fresh = await commit;
        send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
      } catch {
        send(res, 502, JSON.stringify({ error: 'upstream', detail: route.lastError }), 'NONE');
      }
    }
    return { handler, current, route };
  }
  // Toky cez hranice: obnova ~4–6 min (36 krajín × 6 s + čakanie po 429).
  const flowsRoute = swrRoute('flows', { diskPath: FLOWS_PATH, ttlMs: FLOWS_TTL_MS, staleMaxMs: FLOWS_STALE_MAX_MS, build: buildFlows });
  const flowsHandler = flowsRoute.handler;

  // Trh s elektrinou (karta ELEKTRINA, 2026-11-07): ceny dňa vopred pre SK a susedov
  // (dnes + zajtra po aukcii), výroba SR podľa zdroja a bilancia hraníc SR z cache
  // tokov (bez ďalšieho dopytu). 7 dopytov za hodinu cez spoločný rad.
  const MARKET_PATH = path.join(CACHE_DIR, 'market.json');
  async function buildMarket() {
    const started = Date.now();
    const prices = [];
    for (const { bzn } of POWER_MARKET_ZONES) {
      const r = await ecFetchJson(energyChartsPriceUrl(bzn, Date.now()));
      prices.push({ bzn, json: r.json, error: r.error });
    }
    const mix = await ecFetchJson(energyChartsPublicPowerUrl(POWER_MIX_COUNTRY.code, Date.now()));
    let flows = null;
    try { const entry = await flowsRoute.current(); flows = entry ? JSON.parse(entry.body) : null; } catch { flows = null; }
    const payload = buildPowerMarketPayload({ prices, mix, flows }, { fetchedAt: Date.now() });
    const okZones = payload.zones.filter((z) => z.points.length).length;
    if (!okZones) throw new Error('Energy-Charts returned no day-ahead prices (' + prices.map((p) => p.bzn + ':' + (p.error || 'empty')).join(', ') + ')');
    console.log('[power-proxy] market: ' + okZones + '/' + payload.zones.length + ' zones, mix ' + payload.mix.rows.length + ' rows' + (payload.mix.error ? ' (' + payload.mix.error + ')' : '') + ', ' + payload.borders.length + ' SK borders in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body: JSON.stringify(payload) };
  }
  const marketRoute = swrRoute('market', { diskPath: MARKET_PATH, ttlMs: 60 * 60_000, staleMaxMs: 2 * 24 * 60 * 60_000, build: buildMarket });
  // Bunky 5° × 5° (2026-11-06): snímok má stovky tisíc úsekov — na jedno načítanie
  // priveľký. Rozdelí ho už build (scripts/build-power-lines.mjs → .gev-cache/power/
  // cells/<id>.geojsonl + index.json); server len streamuje súbory (snapshotCellRoutes).
  const { indexHandler: cellsIndexHandler, cellHandler } = snapshotCellRoutes(path.join(CACHE_DIR, 'cells'), { script: 'build-power-lines.mjs', label: 'power-proxy' });
  function install(middlewares) {
    middlewares.use('/api/power/cells', cellsIndexHandler);
    middlewares.use('/api/power/cell/', cellHandler);
    middlewares.use('/api/power/lines/meta', linesFile(LINES_META_PATH, 'application/json; charset=utf-8'));
    middlewares.use('/api/power/lines', linesFile(LINES_PATH, 'application/x-ndjson; charset=utf-8'));
    middlewares.use('/api/power/flows', flowsHandler);
    middlewares.use('/api/power/market', marketRoute.handler);
  }
  return {
    name: 'power-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Ceny ropy Brent/WTI pre chokepoint scény (2026-09-17, variant B; používateľ
 * chcel ČERSTVÚ cenu — FRED mešká 1–2 dni). Yahoo Finance chart API (BZ=F,
 * CL=F, EURUSD=X): near-real-time front-month ≈ spot, denná séria na graf, kurz
 * EUR — keyless, ale NEOFICIÁLNE API (odmieta ne-browser User-Agent) a ToS len
 * osobné/nekomerčné (DATA_SOURCES.md). Pamäť + disk cache (.gev-cache/oil),
 * TTL 5 min (čerstvé, ale nebúšiť), stale 24 h, single-flight, limiter 20/min/IP.
 * @returns {import('vite').Plugin}
 */
function oilPricesProxy() {
  // v2: Brent/WTI + natural gas / gasoline / diesel + EURUSD, 1-year daily series.
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'oil');
  const PRICES_PATH = path.join(CACHE_DIR, 'prices.json');
  const TTL_MS = 5 * 60_000;              // Yahoo is near-real-time; keep it fresh but don't hammer.
  const STALE_MAX_MS = 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 20_000;
  const MAX_BYTES = 8 * 1024 * 1024;      // 6-month daily chart JSON per symbol.
  // Yahoo's chart endpoint rejects non-browser User-Agents, so we must present one.
  const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const inFlight = new Map();
  const state = { mem: null, lastError: null };

  function send(res, status, body, cacheState) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': status === 200 ? 'public, max-age=900' : 'no-store',
      'X-GEV-Cache': cacheState,
    });
    res.end(body);
  }
  async function fetchJson(url) {
    const upstream = await fetch(url, {
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json,text/plain;q=0.9,*/*;q=0.5' },
    });
    if (!upstream.ok) {
      await readResponseTextCapped(upstream, 64 * 1024).catch(() => '');
      const error = new Error('upstream HTTP ' + upstream.status + ' (' + new URL(url).host + ')');
      error.upstreamStatus = upstream.status;
      throw error;
    }
    return JSON.parse(await readResponseTextCapped(upstream, MAX_BYTES));
  }
  async function readDisk() {
    try {
      const parsed = JSON.parse(await fsp.readFile(PRICES_PATH, 'utf8'));
      if (Number.isFinite(parsed?.at) && typeof parsed?.body === 'string') return parsed;
    } catch { /* miss */ }
    return null;
  }
  async function writeDisk(entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(PRICES_PATH, JSON.stringify(entry), 'utf8'); }
    catch (error) { console.warn('[oil-proxy] cache write failed: ' + (error?.message || error)); }
  }
  async function current() {
    if (!state.mem) state.mem = await readDisk();
    return state.mem;
  }
  async function fetchQuote(symbol) {
    try { return parseYahooChart(await fetchJson(yahooChartUrl(symbol))); }
    catch (error) { console.warn('[oil-proxy] ' + symbol + ' failed: ' + (error?.message || error)); return null; }
  }
  async function buildPrices() {
    const started = Date.now();
    const [brent, wti, eurusd, natgas, gasoline, diesel] = await Promise.all([
      fetchQuote(YAHOO_SYMBOLS.brent), fetchQuote(YAHOO_SYMBOLS.wti), fetchQuote(YAHOO_SYMBOLS.eurusd),
      fetchQuote(YAHOO_SYMBOLS.natgas), fetchQuote(YAHOO_SYMBOLS.gasoline), fetchQuote(YAHOO_SYMBOLS.diesel),
    ]);
    if (!brent && !wti) throw new Error('Yahoo returned no Brent or WTI quote');
    const body = JSON.stringify({
      brent,
      wti,
      eurusd,
      natgas,
      gasoline,
      diesel,
      source: 'Yahoo Finance chart API — Brent BZ=F, WTI CL=F, NG=F, RB=F, HO=F front-month futures + EURUSD=X (near real-time, ~15 min delayed)',
      fetchedAt: Date.now(),
    });
    console.log('[oil-proxy] Brent ' + (brent?.price ?? 'n/a') + ' WTI ' + (wti?.price ?? 'n/a') + ' NG ' + (natgas?.price ?? 'n/a') + ' in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body };
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    const now = Date.now();
    const mem = await current();
    if (mem && now - mem.at < TTL_MS) { send(res, 200, mem.body, 'HIT'); return; }
    if (!limiter(clientKey(req))) {
      if (mem) { send(res, 200, mem.body, 'STALE-RATELIMIT'); return; }
      send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
    }
    const stale = mem && now - mem.at < STALE_MAX_MS ? mem : null;
    const request = coalesceProxyRequest(inFlight, 'oil-prices', buildPrices);
    try {
      const fresh = await request.promise;
      state.mem = fresh;
      state.lastError = null;
      void writeDisk(fresh);
      send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
    } catch (error) {
      state.lastError = String(error?.message || error);
      if (stale) {
        if (!request.shared) console.warn('[oil-proxy] refresh failed (' + state.lastError + ') — serving stale cache');
        send(res, 200, stale.body, 'STALE-ERROR');
        return;
      }
      send(res, 502, JSON.stringify({ error: 'upstream', detail: state.lastError }), 'NONE');
    }
  }
  function install(middlewares) { middlewares.use('/api/oil/prices', handler); }
  return {
    name: 'oil-prices-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * UKRAJINA podklad (2026-09-19, etapa 1; plán docs/drafts/ukrajina-plan.md):
 * statický OSM snímok zo `scripts/build-ukraine-base.mjs`
 * (.gev-cache/ukraine/base/{meta,places,villages,roads,rivers,oblasts}.json).
 * Za behu žiadny upstream dopyt — súbor sa streamuje z disku s ETag
 * (veľkosť + mtime), deň v cache prehliadača (klient verziuje `?v=<snímok>`)
 * a gzipom, keď ho klient prijme. Bez snímku 404 no_snapshot — panel to prizná.
 * Jedna montáž `/api/ukraine/base`; connect odstrihne prefix, zvyšok je názov.
 */
function ukraineBaseProxy() {
  const BASE_DIR = path.join(process.cwd(), '.gev-cache', 'ukraine', 'base');
  const FILES = Object.freeze({ meta: 'meta.json', places: 'places.json', villages: 'villages.json', roads: 'roads.json', rivers: 'rivers.json', oblasts: 'oblasts.json' });
  const sendJson = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-GEV-Cache': 'NONE' });
    res.end(body);
  };
  async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') { sendJson(res, 405, JSON.stringify({ error: 'Method Not Allowed' })); return; }
    const name = String(req.url || '').replace(/^\/+/, '').replace(/[?#].*$/, '');
    // Plochy K2 (KARTA): `areas/meta` a `areas/<N48E037>` — dlaždice 1°×1° zo
    // scripts/build-ukraine-areas.mjs, ten istý snímkový adresár.
    const areasTile = /^areas\/([NS]\d{2}[EW]\d{3})$/.exec(name);
    const file = name === 'areas/meta' ? path.join('areas', 'meta.json') : (areasTile ? path.join('areas', `${areasTile[1]}.json`) : FILES[name]);
    if (!file) { sendJson(res, 404, JSON.stringify({ error: 'not_found', datasets: [...Object.keys(FILES), 'areas/meta', 'areas/<tile>'] })); return; }
    const filePath = path.join(BASE_DIR, file);
    let stat;
    try { stat = await fsp.stat(filePath); } catch { stat = null; }
    if (!stat?.isFile() || stat.size === 0) { sendJson(res, 404, JSON.stringify({ error: 'no_snapshot', detail: 'run: node scripts/build-ukraine-base.mjs' })); return; }
    const etag = '"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
    const headers = { 'Cache-Control': 'public, max-age=86400', ETag: etag, Vary: 'Accept-Encoding', 'X-GEV-Cache': 'FILE', 'Content-Type': 'application/json; charset=utf-8' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    const gzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    if (gzip) headers['Content-Encoding'] = 'gzip'; else headers['Content-Length'] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fs.createReadStream(filePath);
    stream.on('error', (error) => { console.warn('[ukraine-base] read failed: ' + (error?.message || error)); try { res.destroy(); } catch { /* už zavreté */ } });
    if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
  }
  function install(middlewares) { middlewares.use('/api/ukraine/base', handler); }
  return {
    name: 'ukraine-base-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * UKRAJINA (2026-09-19, etapa 2): denné operačné hlásenie Generálneho štábu ZSU
 * cez ArmyInform (agentúra Ministerstva obrany Ukrajiny, CC BY 4.0, povinný
 * priamy odkaz). Tag feed nesie len úvod → článok (div.single-content) →
 * čistý parser v src/data/ukraineReport.js (celkový počet stretov, čas, údery,
 * smery s počtom útokov). Nikdy wp-json (robots.txt ho zakazuje). Cache 30 min
 * v pamäti + na disku, pri chybe zastarané do 24 h, single-flight, limiter.
 * Je to JEDNOSTRANNÉ oficiálne hlásenie — klient to hovorí pri každom čísle.
 */
function ukraineReportProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'ukraine');
  const FILE = path.join(CACHE_DIR, 'report.json');
  const TTL_MS = 30 * 60_000;
  const STALE_MAX_MS = 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 20_000;
  const MAX_BYTES = 3 * 1024 * 1024;
  const USER_AGENT = 'OKO-ukraine/0.1 (https://github.com/vladouh76; vladouh76@gmail.com)';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const inFlight = new Map();
  let mem = null;
  function send(res, status, body, cacheState) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store', 'X-GEV-Cache': cacheState });
    res.end(body);
  }
  async function readDisk() {
    try { const p = JSON.parse(await fsp.readFile(FILE, 'utf8')); if (Number.isFinite(p?.at) && typeof p?.body === 'string') return p; } catch { /* miss */ }
    return null;
  }
  async function writeDisk(entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(FILE, JSON.stringify(entry), 'utf8'); }
    catch (error) { console.warn('[ukraine-report] cache write failed: ' + (error?.message || error)); }
  }
  async function current() {
    if (!mem) mem = await readDisk();
    return mem;
  }
  async function fetchText(url) {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5' } });
    const text = await readResponseTextCapped(upstream, MAX_BYTES);
    if (!upstream.ok) throw new Error('upstream HTTP ' + upstream.status + ' (' + new URL(url).host + ')');
    return text;
  }
  async function build() {
    const started = Date.now();
    const items = normalizeRssArticles(await fetchText(ARMYINFORM_OPS_FEED), 5);
    if (!items.length) throw new Error('empty ArmyInform feed');
    let report = null;
    for (const item of items.slice(0, 3)) {
      const paragraphs = extractReportParagraphs(await fetchText(item.url));
      const parsed = parseGeneralStaffReport(paragraphs, { publishedAt: item.publishedAt, url: item.url, title: item.title });
      if (parsed.ok && parsed.directions.length >= 5) { report = parsed; break; }
      if (!report && parsed.ok) report = parsed;
    }
    if (!report) throw new Error('General Staff report not parsed from the latest ArmyInform items');
    const body = JSON.stringify({ ...report, feed: ARMYINFORM_OPS_FEED, fetchedAt: Date.now() });
    console.log('[ukraine-report] ' + report.total + ' clashes, ' + report.directions.length + ' directions (' + report.reportedAtText + ') in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body };
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    const now = Date.now();
    const hit = await current();
    if (hit && now - hit.at < TTL_MS) { send(res, 200, hit.body, 'HIT'); return; }
    if (!limiter(clientKey(req))) {
      if (hit) { send(res, 200, hit.body, 'STALE-RATELIMIT'); return; }
      send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
    }
    const stale = hit && now - hit.at < STALE_MAX_MS ? hit : null;
    const request = coalesceProxyRequest(inFlight, 'ukraine-report', () => build());
    try {
      const fresh = await request.promise;
      mem = fresh;
      void writeDisk(fresh);
      send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
    } catch (error) {
      if (stale) {
        if (!request.shared) console.warn('[ukraine-report] refresh failed (' + (error?.message || error) + ') — serving stale');
        send(res, 200, stale.body, 'STALE-ERROR');
        return;
      }
      send(res, 502, JSON.stringify({ error: 'upstream', detail: String(error?.message || error) }), 'NONE');
    }
  }
  function install(middlewares) { middlewares.use('/api/ukraine/report', handler); }
  return {
    name: 'ukraine-report-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Situácia z otvorených zdrojov — pilot (2026-09-17): agregované spravodajstvo
 * z GDELT DOC 2.0 (keyless, otvorený projekt) pre pomenované regióny
 * (SITUATION_REGIONS; pilot = záliv). GDELT prosí o max 1 dopyt/5 s a niekedy
 * vráti 200 s prostým textom „Please limit requests…" — preto pamäť + disk cache
 * na región (TTL 15 min, stale 6 h), single-flight a limiter; upstream sa volá
 * najviac raz za TTL na región. Bez kľúča. Agregujeme a ODKAZUJEME, netvoríme text.
 * @returns {import('vite').Plugin}
 */
export function situationNewsProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'situation');
  const TTL_MS = 15 * 60_000;
  const STALE_MAX_MS = 6 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 20_000;
  const MAX_BYTES = 6 * 1024 * 1024;
  const USER_AGENT = 'OKO-situation/0.1 (https://github.com/vladouh76; vladouh76@gmail.com)';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 20, globalMax: 60 });
  const inFlight = new Map();
  const cache = new Map(); // region -> { at, body }

  function send(res, status, body, cacheState) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=300' : 'no-store', 'X-GEV-Cache': cacheState });
    res.end(body);
  }
  const diskPath = (region) => path.join(CACHE_DIR, region + '.json');
  async function readDisk(region) {
    try { const p = JSON.parse(await fsp.readFile(diskPath(region), 'utf8')); if (Number.isFinite(p?.at) && typeof p?.body === 'string') return p; } catch { /* miss */ }
    return null;
  }
  async function writeDisk(region, entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(diskPath(region), JSON.stringify(entry), 'utf8'); }
    catch (error) { console.warn('[situation-proxy] cache write failed: ' + (error?.message || error)); }
  }
  async function current(region) {
    if (!cache.has(region)) { const d = await readDisk(region); if (d) cache.set(region, d); }
    return cache.get(region) || null;
  }
  async function fetchGdelt(url) {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, Accept: 'application/json,text/plain;q=0.9,*/*;q=0.5' } });
    const text = await readResponseTextCapped(upstream, MAX_BYTES);
    if (!upstream.ok) { const error = new Error('upstream HTTP ' + upstream.status + ' (' + new URL(url).host + ')'); error.upstreamStatus = upstream.status; throw error; }
    try { return JSON.parse(text); } catch {
      // „Please limit requests…" chodí niekedy s HTTP 200 — brána ho musí poznať ako 429.
      const error = new Error('GDELT returned non-JSON: ' + text.slice(0, 80).replace(/\s+/g, ' '));
      if (/limit requests/i.test(text)) error.upstreamStatus = 429;
      throw error;
    }
  }
  // Fallback: Google News RSS (open, far less rate-limited than GDELT). Reuses the
  // shared RSS parser; maps to the situation item shape (ISO date → epoch ms).
  async function fetchRss(cfg) {
    const rssParams = new URLSearchParams({ q: String(cfg.rssQuery || cfg.query).replace(/[\\]/g, ' ').trim(), hl: 'en-US', gl: 'US', ceid: 'US:en' });
    const upstream = await fetch('https://news.google.com/rss/search?' + rssParams.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT } });
    const xml = await readResponseTextCapped(upstream, MAX_BYTES);
    if (!upstream.ok) throw new Error('RSS HTTP ' + upstream.status + ' (news.google.com)');
    const items = normalizeRssArticles(xml, Number.isFinite(cfg.googleLimit) ? cfg.googleLimit : 40).map((a) => ({
      title: a.title, url: a.url, source: a.domain,
      // host vydavateľa z `<source url>` — jediné, podľa čoho blocklist spozná
      // sankcionované médium za presmerovaním news.google.com (2026-09-26)
      sourceHost: a.sourceHost || null,
      publishedAt: a.publishedAt ? Date.parse(a.publishedAt) : null,
      image: null, lang: null, country: a.sourceCountry || null,
    }));
    items.sort((x, y) => (y.publishedAt || 0) - (x.publishedAt || 0));
    return items;
  }
  // Direct publisher RSS (BBC, Al Jazeera…): real article URLs (not Google-News
  // redirects), keyword-filtered to the region, so the client can unfurl og:image
  // and link out. Each feed fails independently. Reuses the shared RSS parser.
  // Pravidlá po zdrojoch (UKRAJINA, 2026-09-19; normalizeDirectFeed): `unfurl:false`
  // → položka nesie noImage (klient nesťahuje og:image — RFE/RL fotoklauzula,
  // Al Jazeera zákaz scrapingu, Ukrajinska Pravda Getty), `drop` vyhodí položky
  // (Interfax-Ukraine sa nesmie šíriť), `badge` označí štátne agentúry, `label`
  // dá zdroju čitateľné meno. Obrázok z feedu (media:content) len tam, kde je
  // unfurl povolený.
  // Ten istý feed zdieľa viac regiónov (BBC, Asharq, Al Jazeera… v deviatich
  // regiónoch BLÍZKEHO VÝCHODU, etapa 3, 2026-09-26): jeden stiahnutý text na
  // 5 min pre všetky, nie deväť dopytov na toho istého vydavateľa. Chyba sa
  // nepamätá (ďalší región skúsi znova).
  const FEED_MEMO_MS = 5 * 60_000;
  const feedMemo = new Map(); // url -> { at, promise<string|null> }
  function fetchFeedText(url) {
    const hit = feedMemo.get(url);
    if (hit && Date.now() - hit.at < FEED_MEMO_MS) return hit.promise;
    const promise = (async () => {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT } });
      const xml = await readResponseTextCapped(upstream, MAX_BYTES);
      return upstream.ok ? xml : null;
    })();
    feedMemo.set(url, { at: Date.now(), promise });
    promise.then((xml) => { if (xml === null) feedMemo.delete(url); }, () => feedMemo.delete(url));
    return promise;
  }
  async function fetchDirectRss(cfg) {
    const feeds = (Array.isArray(cfg.directRss) ? cfg.directRss : []).map(normalizeDirectFeed).filter(Boolean);
    if (!feeds.length) return [];
    const match = cfg.match ? new RegExp(cfg.match, 'i') : null;
    const lists = await Promise.all(feeds.map(async (feed) => {
      try {
        const xml = await fetchFeedText(feed.url);
        if (xml === null) return [];
        return normalizeRssArticles(xml, 60)
          .filter((a) => !match || match.test(a.title))
          .filter((a) => !feed.drop || !feed.drop.test(a.title + ' ' + (a.description || '')))
          .slice(0, feed.limit)
          .map((a) => {
            const item = {
              title: a.title, url: a.url, source: feed.label || a.domain,
              publishedAt: a.publishedAt ? Date.parse(a.publishedAt) : null,
              // `feedImage`: náhľad z feedu (media:content/enclosure) áno, og:image scraping nie.
              image: (feed.unfurl || feed.feedImage) && a.image ? a.image : null, lang: null, country: a.sourceCountry || null,
            };
            if (!feed.unfurl) item.noImage = true;
            if (feed.badge) item.badge = feed.badge;
            return item;
          });
      } catch { return []; }
    }));
    return lists.flat();
  }
  // ISW denné hodnotenie (UKRAJINA, 2026-09-19): politika ISW dovoľuje len
  // odkaz von v publikovanej podobe — žiadny text, mapa ani obrázok. URL je
  // predvídateľná z dátumu; existenciu overí JEDEN HEAD na dátum raz za 6 h.
  const ISW_BASE = 'https://www.understandingwar.org/research/russia-ukraine/russian-offensive-campaign-assessment-';
  const ISW_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const iswChecks = new Map(); // yyyy-mm-dd -> { at, ok }
  async function iswPinnedItem() {
    for (let back = 0; back <= 2; back += 1) {
      const date = new Date(Date.now() - back * 86_400_000);
      const key = date.toISOString().slice(0, 10);
      const url = `${ISW_BASE}${ISW_MONTHS[date.getUTCMonth()]}-${date.getUTCDate()}-${date.getUTCFullYear()}/`;
      let check = iswChecks.get(key);
      if (!check || Date.now() - check.at > 6 * 3_600_000) {
        let ok = false;
        try { const head = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': USER_AGENT } }); ok = head.ok; } catch { ok = false; }
        check = { at: Date.now(), ok };
        iswChecks.set(key, check);
      }
      if (!check.ok) continue;
      const monthName = ISW_MONTHS[date.getUTCMonth()].replace(/^./, (c) => c.toUpperCase());
      return {
        title: `ISW — Russian Offensive Campaign Assessment, ${monthName} ${date.getUTCDate()}, ${date.getUTCFullYear()}`,
        url, source: 'Institute for the Study of War',
        publishedAt: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 0),
        image: null, lang: 'English', country: 'US', noImage: true, badge: 'analysis', pinned: true,
      };
    }
    return null;
  }
  async function build(region) {
    const started = Date.now();
    const cfg = SITUATION_REGIONS[region];
    let gdelt = [];
    // Spoločná brána GDELT na proces (2026-10-03): 1 dopyt za 5,5 s, po 429 minúta ticha,
    // radšej preskočiť než čakať > 12 s — Google News nižšie pokryje výpadok.
    try {
      const gated = await sharedGdeltGate().run(() => fetchGdelt(gdeltDocUrl(cfg.query, { timespan: cfg.timespan, maxrecords: 40 })));
      if (gated.skipped) console.log('[situation-proxy] ' + region + ' GDELT skipped (' + gated.skipped + ')');
      else gdelt = parseGdeltArticles(gated.value);
    } catch (error) { console.warn('[situation-proxy] ' + region + ' GDELT failed (' + (error?.message || error) + ')'); }
    const direct = await fetchDirectRss(cfg).catch(() => []);
    // Google News RSS adds broad coverage; fetch it unless GDELT already returned plenty.
    let google = [];
    if (gdelt.length < 15) { try { google = await fetchRss(cfg); } catch { /* Google is optional here */ } }
    // Blocklist médií prílohy XV (čl. 2f nar. 833/2014; C-67/25: aj bezplatný web
    // je operátor) — vyhadzuje sa ešte pred zlúčením, podľa URL aj domény zdroja.
    const filtered = filterSanctionedNews([...gdelt, ...direct, ...google]);
    if (filtered.dropped) console.log('[situation-proxy] ' + region + ': ' + filtered.dropped + ' item(s) dropped by the EU media sanctions blocklist');
    // Merge, preferring copies with an image / a direct URL (see mergeNewsItems).
    let items = mergeNewsItems([filtered.items]).slice(0, 40);
    if (cfg.isw) { const isw = await iswPinnedItem(); if (isw) items = [isw, ...items.filter((it) => it.url !== isw.url)].slice(0, 40); }
    if (!items.length) throw new Error('no items from any source (GDELT/RSS)');
    const parts = [];
    if (gdelt.length) parts.push('GDELT');
    if (direct.length) parts.push('publisher RSS');
    if (google.length) parts.push('Google News RSS');
    if (cfg.isw) parts.push('ISW link');
    const source = parts.join(' + ') + ' (open news, deduped, EU media sanctions blocklist applied)';
    const body = JSON.stringify({ region, items, source, fetchedAt: Date.now() });
    console.log('[situation-proxy] ' + region + ': ' + items.length + ' merged [' + source + '] in ' + (Date.now() - started) + ' ms');
    return { at: Date.now(), body };
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    let region = 'gulf';
    try { region = new URL(req.url || '/', 'http://localhost').searchParams.get('region') || 'gulf'; } catch { /* default */ }
    if (!SITUATION_REGIONS[region]) { send(res, 400, JSON.stringify({ error: 'unknown_region' }), 'NONE'); return; }
    const now = Date.now();
    const mem = await current(region);
    if (mem && now - mem.at < TTL_MS) { send(res, 200, mem.body, 'HIT'); return; }
    if (!limiter(clientKey(req))) {
      if (mem) { send(res, 200, mem.body, 'STALE-RATELIMIT'); return; }
      send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return;
    }
    const stale = mem && now - mem.at < STALE_MAX_MS ? mem : null;
    const request = coalesceProxyRequest(inFlight, 'situation:' + region, () => build(region));
    try {
      const fresh = await request.promise;
      cache.set(region, fresh);
      void writeDisk(region, fresh);
      send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
    } catch (error) {
      if (stale) {
        if (!request.shared) console.warn('[situation-proxy] ' + region + ' refresh failed (' + (error?.message || error) + ') — serving stale');
        send(res, 200, stale.body, 'STALE-ERROR');
        return;
      }
      send(res, 502, JSON.stringify({ error: 'upstream', detail: String(error?.message || error) }), 'NONE');
    }
  }
  function install(middlewares) { middlewares.use('/api/situation-news', handler); }
  return {
    name: 'situation-news-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Strojový preklad krátkych textov (2026-09-18, používateľ: „keď prepnem do SK
 * tak preložený súhrn") cez MyMemory (free, bez kľúča). Prekladá titulky kariet
 * incidentov EN→SK na klik na jazyk. Preklady sú stabilné → cache na disk 30 dní
 * (kľúč = sha1(to+text)), single-flight, limiter, strop dĺžky 600 znakov,
 * povolené len cieľové jazyky z allowlistu. Anonymný tier (bez e-mailu). Zapísané
 * v DATA_SOURCES.md.
 * @returns {import('vite').Plugin}
 */
function translateProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'translate');
  const TTL_MS = 30 * 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 12_000;
  const MAX_BYTES = 512 * 1024;
  const MAX_TEXT = 600;
  const ALLOWED = new Set(['sk', 'cs', 'de', 'pl', 'uk', 'fr', 'es', 'en']);
  const USER_AGENT = 'OKO-translate/0.1 (https://github.com/vladouh76; vladouh76@gmail.com)';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 60, globalMax: 200 });
  const inFlight = new Map();
  const mem = new Map(); // hash -> { at, body }

  function send(res, status, body, cacheState) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=86400' : 'no-store', 'X-GEV-Cache': cacheState });
    res.end(body);
  }
  // Zdrojový jazyk (UKRAJINA 2026-09-19): hlásenie GŠ je po ukrajinsky, preto
  // `from=uk`; kľúč cache sa pre `en` nemení, aby staré preklady ostali platné.
  const ALLOWED_FROM = new Set(['en', 'uk']);
  const keyHash = (to, text, from = 'en') => createHash('sha1').update((from === 'en' ? '' : from + '|') + to + '\n' + text).digest('hex');
  const diskPath = (h) => path.join(CACHE_DIR, h + '.json');
  async function readDisk(h) {
    try { const p = JSON.parse(await fsp.readFile(diskPath(h), 'utf8')); if (Number.isFinite(p?.at) && typeof p?.body === 'string' && Date.now() - p.at < TTL_MS) return p; } catch { /* miss */ }
    return null;
  }
  async function writeDisk(h, entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(diskPath(h), JSON.stringify(entry), 'utf8'); } catch { /* best-effort */ }
  }
  async function current(h) {
    if (!mem.has(h)) { const d = await readDisk(h); if (d) mem.set(h, d); }
    return mem.get(h) || null;
  }
  async function build(to, text, from = 'en') {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${from}|${to}`;
    const upstream = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    const raw = await readResponseTextCapped(upstream, MAX_BYTES);
    if (!upstream.ok) throw new Error('translate HTTP ' + upstream.status);
    let json; try { json = JSON.parse(raw); } catch { throw new Error('translate returned non-JSON'); }
    const translated = json?.responseData?.translatedText;
    if (typeof translated !== 'string' || !translated.trim()) throw new Error('translate empty');
    if (/MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID (LANGUAGE|EMAIL)/i.test(translated)) throw new Error('translate quota/warning');
    return { at: Date.now(), body: JSON.stringify({ text: translated, from, to, source: 'MyMemory' }) };
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    let to = ''; let text = ''; let from = 'en';
    try { const u = new URL(req.url || '/', 'http://localhost'); to = (u.searchParams.get('to') || '').toLowerCase(); text = u.searchParams.get('text') || ''; from = (u.searchParams.get('from') || 'en').toLowerCase(); } catch { /* default */ }
    if (!ALLOWED.has(to) || !ALLOWED_FROM.has(from)) { send(res, 400, JSON.stringify({ error: 'unsupported_lang' }), 'NONE'); return; }
    text = text.slice(0, MAX_TEXT).trim();
    if (!text) { send(res, 400, JSON.stringify({ error: 'empty' }), 'NONE'); return; }
    if (to === from) { send(res, 200, JSON.stringify({ text, from, to, source: 'noop' }), 'NOOP'); return; }
    const h = keyHash(to, text, from);
    const hit = await current(h);
    if (hit) { send(res, 200, hit.body, 'HIT'); return; } // translations are stable — a hit never expires early
    if (!limiter(clientKey(req))) { send(res, 429, JSON.stringify({ error: 'rate_limited' }), 'NONE'); return; }
    const request = coalesceProxyRequest(inFlight, 'tr:' + h, () => build(to, text, from));
    try {
      const fresh = await request.promise;
      mem.set(h, fresh); void writeDisk(h, fresh);
      send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
    } catch (error) {
      send(res, 502, JSON.stringify({ error: 'upstream', detail: String(error?.message || error) }), 'NONE');
    }
  }
  function install(middlewares) { middlewares.use('/api/translate', handler); }
  return {
    name: 'translate-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Náhľadový obrázok článku (2026-09-18, používateľ chce „kartičky s obrázkami"):
 * `/api/link-image?url=<článok>` prečíta og:image / twitter:image zo stránky
 * (nasleduje presmerovania, číta len prvých ~512 kB) a vráti len URL obrázka —
 * OKO ho zobrazí ako náhľad s odkazom von, NEVKLÁDA médiá. SSRF poistka: len
 * verejné http(s), nie loopback/privátne siete. Cache na disk 7 dní, single-flight,
 * limiter. Zlyhanie = `{image:null}` (karta ostane textová). Zapísané v DATA_SOURCES.md.
 * @returns {import('vite').Plugin}
 */
function linkImageProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'linkimg');
  const TTL_MS = 7 * 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 9000;
  const MAX_BYTES = 512 * 1024;
  const USER_AGENT = 'Mozilla/5.0 (compatible; OKO-linkpreview/0.1; +https://github.com/vladouh76)';
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 40, globalMax: 150 });
  const inFlight = new Map();
  const mem = new Map();

  function send(res, status, body, cacheState) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': status === 200 ? 'public, max-age=604800' : 'no-store', 'X-GEV-Cache': cacheState });
    res.end(body);
  }
  function isPublicHttpUrl(u) {
    let x; try { x = new URL(u); } catch { return false; }
    if (!/^https?:$/.test(x.protocol)) return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return false;
    if (/^(?:127\.|0\.|10\.|192\.168\.|169\.254\.)/.test(h)) return false;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(h)) return false;
    return true;
  }
  function extractOgImage(html, baseUrl) {
    const metas = String(html || '').match(/<meta[^>]+>/gi) || [];
    const pick = (prop) => {
      for (const m of metas) {
        if (new RegExp(`(?:property|name)\\s*=\\s*["']${prop}["']`, 'i').test(m)) {
          const c = /content\s*=\s*["']([^"']+)["']/i.exec(m);
          if (c && c[1]) return c[1];
        }
      }
      return null;
    };
    const raw = pick('og:image') || pick('og:image:url') || pick('og:image:secure_url') || pick('twitter:image') || pick('twitter:image:src');
    if (!raw) return null;
    try { const abs = new URL(raw, baseUrl).href; return /^https?:\/\//.test(abs) ? abs : null; } catch { return null; }
  }
  const keyHash = (url) => createHash('sha1').update(url).digest('hex');
  const diskPath = (h) => path.join(CACHE_DIR, h + '.json');
  async function readDisk(h) {
    try { const p = JSON.parse(await fsp.readFile(diskPath(h), 'utf8')); if (Number.isFinite(p?.at) && typeof p?.body === 'string' && Date.now() - p.at < TTL_MS) return p; } catch { /* miss */ }
    return null;
  }
  async function writeDisk(h, entry) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(diskPath(h), JSON.stringify(entry), 'utf8'); } catch { /* best-effort */ }
  }
  async function current(h) {
    if (!mem.has(h)) { const d = await readDisk(h); if (d) mem.set(h, d); }
    return mem.get(h) || null;
  }
  async function build(url) {
    const upstream = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
    const finalUrl = upstream.url || url;
    if (!isPublicHttpUrl(finalUrl)) return { at: Date.now(), body: JSON.stringify({ image: null }) }; // redirected somewhere unsafe
    const html = await readResponseTextCapped(upstream, MAX_BYTES);
    const image = extractOgImage(html, finalUrl);
    return { at: Date.now(), body: JSON.stringify({ image: image || null, source: finalUrl }) };
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { send(res, 405, JSON.stringify({ error: 'Method Not Allowed' }), 'NONE'); return; }
    let url = '';
    try { url = new URL(req.url || '/', 'http://localhost').searchParams.get('url') || ''; } catch { /* default */ }
    if (!isPublicHttpUrl(url)) { send(res, 400, JSON.stringify({ error: 'bad_url' }), 'NONE'); return; }
    const h = keyHash(url);
    const hit = await current(h);
    if (hit) { send(res, 200, hit.body, 'HIT'); return; }
    if (!limiter(clientKey(req))) { send(res, 200, JSON.stringify({ image: null }), 'RATELIMIT'); return; } // soft-fail: card stays text-only
    const request = coalesceProxyRequest(inFlight, 'img:' + h, () => build(url));
    try {
      const fresh = await request.promise;
      mem.set(h, fresh); void writeDisk(h, fresh);
      send(res, 200, fresh.body, request.shared ? 'INFLIGHT' : 'MISS');
    } catch {
      const empty = { at: Date.now(), body: JSON.stringify({ image: null }) };
      mem.set(h, empty); void writeDisk(h, empty); // cache the miss so we don't refetch a broken article
      send(res, 200, empty.body, 'ERR');
    }
  }
  function install(middlewares) { middlewares.use('/api/link-image', handler); }
  return {
    name: 'link-image-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Náhľadový obrázok — bajty (2026-09-18, používateľ chce spoľahlivé náhľady aj
 * video-postery): `/api/img?url=<obrázok>` stiahne publisherov og:image na
 * serveri (referer = jeho vlastný origin, aby obišiel hotlink ochranu a pomalé
 * načítanie z prehliadača), overí že je to obrázok, nacachuje na disk (7 dní) a
 * pošle bajty klientovi. Náhľad s odkazom von — NEHOSTUJEME článok ani nevkladáme
 * video. SSRF poistka (len verejné http(s)), strop 6 MB, single-flight, limiter.
 * Zapísané v DATA_SOURCES.md.
 * @returns {import('vite').Plugin}
 */
function imageProxy() {
  const CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'img');
  const TTL_MS = 7 * 24 * 60 * 60_000;
  const UPSTREAM_TIMEOUT_MS = 12_000;
  const MAX_BYTES = 6 * 1024 * 1024;
  const USER_AGENT = 'Mozilla/5.0 (compatible; OKO-imgproxy/0.1; +https://github.com/vladouh76)';
  const OK_TYPE = /^image\/(?:jpeg|png|webp|gif|avif|jpg)$/i;
  const limiter = makeRateLimiter({ windowMs: 60_000, max: 150, globalMax: 500 });
  const inFlight = new Map();

  function isPublicHttpUrl(u) {
    let x; try { x = new URL(u); } catch { return false; }
    if (!/^https?:$/.test(x.protocol)) return false;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return false;
    if (/^(?:127\.|0\.|10\.|192\.168\.|169\.254\.)/.test(h)) return false;
    if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(h)) return false;
    return true;
  }
  const keyHash = (url) => createHash('sha1').update(url).digest('hex');
  const metaPath = (hh) => path.join(CACHE_DIR, hh + '.json');
  const binPath = (hh) => path.join(CACHE_DIR, hh + '.bin');
  async function readDisk(hh) {
    try {
      const m = JSON.parse(await fsp.readFile(metaPath(hh), 'utf8'));
      if (Number.isFinite(m?.at) && typeof m?.type === 'string' && Date.now() - m.at < TTL_MS) {
        return { type: m.type, buf: await fsp.readFile(binPath(hh)) };
      }
    } catch { /* miss */ }
    return null;
  }
  async function writeDisk(hh, type, buf) {
    try { await fsp.mkdir(CACHE_DIR, { recursive: true }); await fsp.writeFile(binPath(hh), buf); await fsp.writeFile(metaPath(hh), JSON.stringify({ at: Date.now(), type })); }
    catch { /* best-effort */ }
  }
  async function fetchImage(url) {
    let origin = '';
    try { origin = new URL(url).origin; } catch { /* */ }
    const upstream = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.8', Referer: origin ? origin + '/' : '' } });
    if (!upstream.ok) throw new Error('img HTTP ' + upstream.status);
    const type = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!OK_TYPE.test(type)) throw new Error('not an image: ' + type);
    const ab = await upstream.arrayBuffer();
    if (ab.byteLength > MAX_BYTES) throw new Error('image too large');
    return { type: type === 'image/jpg' ? 'image/jpeg' : type, buf: Buffer.from(ab) };
  }
  function sendImg(res, type, buf, cacheState) {
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=604800', 'X-GEV-Cache': cacheState });
    res.end(buf);
  }
  function sendErr(res, status) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: status }));
  }
  async function handler(req, res) {
    if (req.method !== 'GET') { sendErr(res, 405); return; }
    let url = '';
    try { url = new URL(req.url || '/', 'http://localhost').searchParams.get('url') || ''; } catch { /* */ }
    if (!isPublicHttpUrl(url)) { sendErr(res, 400); return; }
    const hh = keyHash(url);
    const hit = await readDisk(hh);
    if (hit) { sendImg(res, hit.type, hit.buf, 'HIT'); return; }
    if (!limiter(clientKey(req))) { sendErr(res, 429); return; }
    const request = coalesceProxyRequest(inFlight, 'img:' + hh, () => fetchImage(url));
    try {
      const { type, buf } = await request.promise;
      void writeDisk(hh, type, buf);
      sendImg(res, type, buf, request.shared ? 'INFLIGHT' : 'MISS');
    } catch { sendErr(res, 404); }
  }
  function install(middlewares) { middlewares.use('/api/img', handler); }
  return {
    name: 'image-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Zdieľanie s náhľadom (2026-09-14, variant B, „aj na soc. siete"):
 *   POST /api/share      stav odkazu + snímka JPEG → krátky odkaz /s/<id>
 *   GET  /s/<id>         stránka s Open Graph a Twitter značkami (siete si
 *                        z nej berú obrázok), človeka presmeruje do aplikácie
 *   GET  /s/<id>.jpg     snímka (nemenná, rok v cache)
 * Úložisko .gev-cache/share (junction → D:), retencia 90 dní. Verejný
 * zapisovací endpoint bez kľúča: 30 zdieľaní za hodinu na IP (cez tunel
 * podľa CF-Connecting-IP, socket je vždy ::1) a 300 celkovo, telo do 640 kB,
 * JPEG do 400 kB s overenou hlavičkou — logika v src/shareStore.js.
 * Tunel smeruje /s/ na dev server (scripts/oko-publish.ps1), statický server
 * ho nepozná; robots.txt povoľuje len /s/.
 * @returns {import('vite').Plugin}
 */
function sharePlugin() {
  const limiter = makeRateLimiter({ windowMs: 3600_000, max: 30, globalMax: 300 });
  // Video do náhľadu odkazu (2026-10-07, src/shareVideo.js + shareVideoServer.js): vlastný limit
  // a najviac dva prevody ffmpeg naraz — jeden prevod 6 s klipu trvá pár sekúnd procesora.
  const videoLimiter = makeRateLimiter({ windowMs: 3600_000, max: 30, globalMax: 300 });
  let converting = 0;
  let store = null;
  const getStore = () => {
    if (!store) store = createShareStore({ dir: path.join(process.cwd(), '.gev-cache', 'share') });
    return store;
  };
  const send = (res, status, type, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, ...extra });
    res.end(body);
  };
  const sendJson = (res, status, payload, extra = {}) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(payload), { 'Cache-Control': 'no-store', ...extra });
  /**
   * POST /api/share/<id>/video?w=&h=&ms= — nahrávka z prehliadača (WebM alebo MP4, do 6 MB) k čerstvému
   * zdieľaniu (do 15 min od vzniku, bez videa): ffmpeg → <id>.mp4, záznam dostane `video` a stránka
   * odkazu og:video. Bez ffmpeg 503, nepodarený prevod 502 — odkaz ostáva s obrázkom.
   */
  async function handleVideoUpload(req, res, id, query) {
    if (!videoLimiter(clientKeyFromRequest(req))) { sendJson(res, 429, { error: 'rate_limited' }, { 'Retry-After': '60' }); return; }
    const videoStore = getStore();
    const record = videoStore.read(id);
    if (!record) { sendJson(res, 404, { error: 'not_found' }); return; }
    if (!canAttachVideo(record)) { sendJson(res, 409, { error: 'video_closed' }); return; }
    let buffer;
    try {
      buffer = await readRequestBodyCapped(req, SHARE_VIDEO_MAX_BYTES);
    } catch (error) {
      const tooLarge = error?.code === 'BODY_TOO_LARGE';
      sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? 'too_large' : 'bad_body' });
      return;
    }
    const checked = validateVideoUpload({ buffer, contentType: req.headers['content-type'], width: query.get('w'), height: query.get('h'), durationMs: query.get('ms') });
    if (!checked.ok) { sendJson(res, 400, { error: checked.error }); return; }
    if (converting >= 2) { sendJson(res, 503, { error: 'busy' }, { 'Retry-After': '10' }); return; }
    converting += 1;
    const uploadPath = videoStore.uploadPath(id, checked.value.ext);
    const outputPath = videoStore.videoPath(id);
    try {
      fs.writeFileSync(uploadPath, buffer);
      const result = await convertShareVideo({
        ffmpegPath: resolveFfmpegPath(process.env),
        inputPath: uploadPath,
        outputPath,
        width: checked.value.width,
        height: checked.value.height,
        maxSeconds: Math.ceil(checked.value.durationMs / 1000) + 1,
      });
      if (!result.ok) {
        try { fs.unlinkSync(outputPath); } catch { /* nevznikol */ }
        console.warn(`[share] ${id} video ${result.error}: ${result.detail || ''}`);
        sendJson(res, result.error === 'ffmpeg_missing' ? 503 : 502, { error: result.error });
        return;
      }
      const updated = videoStore.attachVideo(id, { width: checked.value.width, height: checked.value.height, durationMs: checked.value.durationMs, bytes: result.bytes });
      if (!updated) { sendJson(res, 409, { error: 'video_closed' }); return; }
      const origin = originFromRequest(req);
      console.log(`[share] ${id} video ${buffer.length} B → mp4 ${result.bytes} B`);
      sendJson(res, 200, { id, video: `${origin}/s/${id}.mp4`, width: checked.value.width, height: checked.value.height, durationMs: checked.value.durationMs });
    } catch (error) {
      console.warn('[share] video failed:', error?.message || error);
      sendJson(res, 500, { error: 'store_failed' });
    } finally {
      converting -= 1;
      try { fs.unlinkSync(uploadPath); } catch { /* nebol */ }
    }
  }
  function install(middlewares) {
    middlewares.use('/api/share', async (req, res) => {
      if (req.method !== 'POST') { sendJson(res, 405, { error: 'method_not_allowed' }); return; }
      const videoRoute = /^\/([A-Za-z0-9]{6,32})\/video(?:\?(.*))?$/.exec(req.url || '');
      if (videoRoute) { await handleVideoUpload(req, res, videoRoute[1], new URLSearchParams(videoRoute[2] || '')); return; }
      if (!limiter(clientKeyFromRequest(req))) { sendJson(res, 429, { error: 'rate_limited' }, { 'Retry-After': '60' }); return; }
      let body;
      try {
        body = JSON.parse((await readRequestBodyCapped(req, SHARE_BODY_MAX_BYTES)).toString('utf8'));
      } catch (error) {
        const tooLarge = error?.code === 'BODY_TOO_LARGE';
        sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? 'too_large' : 'bad_json' });
        return;
      }
      const checked = validateSharePayload(body);
      if (!checked.ok) { sendJson(res, 400, { error: checked.error }); return; }
      try {
        const record = getStore().save(checked.value);
        const origin = originFromRequest(req);
        console.log(`[share] ${record.id} ${record.imageBytes} B → ${origin}/s/${record.id}`);
        sendJson(res, 200, { id: record.id, url: `${origin}/s/${record.id}`, image: `${origin}/s/${record.id}.jpg` });
      } catch (error) {
        console.warn('[share] save failed:', error?.message || error);
        sendJson(res, 500, { error: 'store_failed' });
      }
    });
    middlewares.use('/s', (req, res, next) => {
      let pathname = '/';
      try { pathname = new URL(req.url || '/', 'http://localhost').pathname; } catch { next(); return; }
      // Video do náhľadu: /s/<id>.mp4 s Range (prehrávače aj crawler Facebooku žiadajú rozsahy), nemenné ako obrázok.
      const videoMatch = /^\/([A-Za-z0-9]{6,32})\.mp4$/.exec(pathname);
      if (videoMatch) {
        const videoRecord = getStore().read(videoMatch[1]);
        if (!videoRecord?.video) { send(res, 404, 'text/plain; charset=utf-8', 'Not Found', { 'Cache-Control': 'no-store' }); return; }
        sendVideoFile({ req, res, filePath: getStore().videoPath(videoMatch[1]) });
        return;
      }
      // Voľby 2026 (2026-10-25): /s/v<kód obce> a /s/volby2026 — karta s náhľadom pre siete, kreslí ju služba volieb
      // (src/data/volbyCard.js). Cesta /s/ ide tunelom na server ako /api, iná nová cesta by potrebovala zmenu tunela.
      const volbyMatch = /^\/(v\d{6}|volby2026)(\.jpg)?$/.exec(pathname);
      if (volbyMatch && volbyShareService()) {
        req.url = `${volbyMatch[1] === 'volby2026' ? '/karta-volby' : `/karta/${volbyMatch[1].slice(1)}`}${volbyMatch[2] || ''}`;
        void safeMiddleware(volbyShareService(), req, res, next);
        return;
      }
      const match = /^\/([A-Za-z0-9]{6,32})(\.jpg)?$/.exec(pathname);
      if (!match) { next(); return; }
      const [, id, wantsImage] = match;
      const record = getStore().read(id);
      if (!record) { send(res, 404, 'text/plain; charset=utf-8', 'Not Found', { 'Cache-Control': 'no-store' }); return; }
      if (wantsImage) {
        fs.readFile(getStore().imagePath(id), (error, data) => {
          if (error) { send(res, 404, 'text/plain; charset=utf-8', 'Not Found', { 'Cache-Control': 'no-store' }); return; }
          send(res, 200, 'image/jpeg', data, { 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': String(data.length) });
        });
        return;
      }
      send(res, 200, 'text/html; charset=utf-8', renderSharePage({ record, origin: originFromRequest(req) }), { 'Cache-Control': 'public, max-age=300' });
    });
  }
  return {
    name: 'oko-share',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Dlhšie keep-alive pre origin za cloudflared (2026-09-14, verejná adresa:
 * v konzole občas `502` na /api a v logu tunela „connection was forcibly
 * closed by the remote host" — šesť naraz, vždy len na 4173). Node zatvára
 * nečinné keep-alive spojenie po 5 s; tunel si ho drží v poole 90 s, a keď
 * dev server na chvíľu zablokuje event loop (SQLite história, veľký JSON),
 * časovač vyprší presne vo chvíli, keď na spojení už čaká nová požiadavka →
 * RST → 502. Origin za proxy má držať spojenie dlhšie než proxy: 120 s
 * (headersTimeout musí byť väčší než keepAliveTimeout, inak ho Node ignoruje).
 * Rovnaké hodnoty má scripts/oko-static-server.mjs.
 * @returns {import('vite').Plugin}
 */
function originKeepAlivePlugin() {
  function apply(httpServer) {
    if (!httpServer) return;
    httpServer.keepAliveTimeout = 120_000;
    httpServer.headersTimeout = 125_000;
  }
  return {
    name: 'oko-origin-keepalive',
    configureServer(server) { apply(server.httpServer); },
    configurePreviewServer(server) { apply(server.httpServer); },
  };
}

/**
 * Verejný tunel (2026-09-13, používateľ: „daj mi to pod doménu uhrin.digital
 * cez CF tunel, ale SEO noindex"): každá odpoveď dev aj preview servera nesie
 * `X-Robots-Tag: noindex, nofollow, noarchive` a `/robots.txt` zakazuje všetko
 * — OKO je pracovný nástroj, nie web na indexovanie (meta robots je aj
 * v index.html). Plugin je v zozname prvý, aby hlavička sadla skôr, než iná
 * proxy odpoveď skončí.
 * @returns {import('vite').Plugin}
 */
function noIndexPlugin() {
  // robots.txt (2026-09-14, zdieľanie na siete): crawlery SMÚ čítať stránky
  // (koreň má predvolené Open Graph značky, /s/<id> snímku), len /api/ nie.
  // „Neindexovať" zabezpečuje noindex v <meta> a hlavička X-Robots-Tag —
  // zákaz v robots.txt by ich crawlerom zatajil (Google potom URL aj tak
  // zaradí bez obsahu) a Facebook / X / LinkedIn by nemali z čoho spraviť náhľad.
  const ROBOTS_TXT = 'User-agent: *\nDisallow: /api/\nAllow: /\n';
  function install(middlewares) {
    middlewares.use((req, res, next) => {
      const pathname = String(req.url || '').split('?')[0];
      // Bez hlavičky noindex na /s/<id>: náhľad sietí by ju mohol brať ako
      // zákaz; noindex tam ostáva v <meta> stránky (renderSharePage).
      if (!/^\/s\/[A-Za-z0-9]{6,32}(\.jpg)?$/.test(pathname)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      }
      if (pathname === '/robots.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        res.end(ROBOTS_TXT);
        return;
      }
      next();
    });
  }
  return {
    name: 'oko-noindex',
    enforce: 'pre',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function flightHistoryProxy() {
  // Konfigurácia z .env (loadEnv ju kopíruje do process.env až v config hooku,
  // preto sa číta LENIVO pri prvom použití, nie pri stavbe pluginu):
  //   FLIGHT_HISTORY=off                 vypne záznam aj API
  //   FLIGHT_HISTORY_DB=D:\oko-history\flight-history.sqlite  (default .gev-cache/)
  //   FLIGHT_HISTORY_RETENTION_DAYS=30   (default 7)
  //   FLIGHT_HISTORY_RAW_HOURS=720       plný záznam bez riedenia (default 24;
  //                                      ≥ retencia = riedenie vypnuté)
  //   FLIGHT_HISTORY_KEEPER=off          vypne strážcu (záznam aj bez návštevníkov)
  //   FLIGHT_HISTORY_MIN_FREE_GB=25      pod týmto voľným miestom sa nezapisuje
  const config = () => {
    const days = Number(process.env.FLIGHT_HISTORY_RETENTION_DAYS);
    const raw = Number(process.env.FLIGHT_HISTORY_RAW_HOURS);
    const minFreeGb = Number(process.env.FLIGHT_HISTORY_MIN_FREE_GB);
    return {
      enabled: String(process.env.FLIGHT_HISTORY || 'on').toLowerCase() !== 'off',
      keeper: String(process.env.FLIGHT_HISTORY_KEEPER || 'on').toLowerCase() !== 'off',
      dbPath: String(process.env.FLIGHT_HISTORY_DB || '').trim() || path.join(process.cwd(), '.gev-cache', 'flight-history.sqlite'),
      retentionDays: days > 0 ? days : 7,
      rawHours: raw > 0 ? raw : 24,
      minFreeBytes: (minFreeGb > 0 ? minFreeGb : 25) * 1024 ** 3,
    };
  };
  let store = null;
  let enabled = true;
  // Server tejto inštancie pluginu sa zavrel (reštart Vite): oneskorený zápis z ešte bežiacej
  // odpovede by inak databázu otvoril znova a to vlákno by už nikto nezavrel (2026-09-30:
  // v logu dve otvorenia na každý reštart).
  let shutDown = false;
  let keeper = null;
  let stateAircraft = null;
  let flightEvents = null;
  let diskGuard = null;
  let diskWarnedAt = 0;

  /** Poistka voľného miesta (flightHistoryKeeper.js): pod hranicou sa nezapisuje. */
  function diskOk() {
    const cfg = config();
    if (!diskGuard) diskGuard = createDiskGuard({ dir: path.dirname(cfg.dbPath), minFreeBytes: cfg.minFreeBytes });
    const ok = diskGuard.ok();
    if (!ok && Date.now() - diskWarnedAt > 60 * 60_000) {
      diskWarnedAt = Date.now();
      const free = diskGuard.status().freeBytes;
      console.warn(`[flight-history] málo voľného miesta (${Math.round((free ?? 0) / 1024 ** 3)} GB) — história sa nezapisuje`);
    }
    return ok;
  }

  /** Vlastný dopyt strážcu histórie (nie návštevník) — len priamo z tohto počítača. */
  const isKeeperRequest = (req) => req.headers?.[KEEPER_HEADER] === '1' && isDirectLocalRequest(req);

  _historyStoreForEstimates = () => getStore();
  function getStore() {
    if (shutDown) return null;
    const cfg = config();
    enabled = cfg.enabled;
    if (store?.closed) store = null; // vlákno spadlo — ďalší dopyt ho otvorí znova
    if (store || !enabled) return store;
    try {
      fs.mkdirSync(path.dirname(cfg.dbPath), { recursive: true });
      // SQLite v samostatnom vlákne (2026-09-30): zápis snímku OpenSky trval ~4,4 s a node:sqlite je
      // synchrónne — hlavné vlákno aj verejné /api vtedy stáli (CPU profil + merač [event-loop]).
      store = openFlightHistoryWorker(cfg.dbPath, { retentionDays: cfg.retentionDays, rawHours: cfg.rawHours });
      const opened = store;
      // Zavrieť len pri zlyhanom OTVORENÍ (2026-10-30): úvodný `status()` je len riadok do logu — na 21 GB
      // databáze vypršal (vlákno zapisovalo snímok) a kód vtedy zavrel funkčné vlákno; záznamy sa potom
      // zahadzovali s „history worker is closed", kým niekto nezavolal getStore() znova.
      opened.ready
        .then(
          () => opened.status()
            .then((st) => console.log(`[flight-history] SQLite ${cfg.dbPath} (vlákno): ${st.fixes} fixes, ${st.legs} legs, retention ${cfg.retentionDays} d, raw ${cfg.rawHours} h`))
            .catch((error) => console.warn(`[flight-history] SQLite ${cfg.dbPath} otvorená, úvodný prehľad nedobehol: ${error?.message || error}`)),
          (error) => {
            console.warn('[flight-history] disabled — cannot open SQLite:', error?.message || error);
            if (store === opened) store = null;
            void opened.close();
          },
        );
    } catch (error) {
      console.warn('[flight-history] disabled — cannot open SQLite:', error?.message || error);
      store = null;
    }
    return store;
  }

  /**
   * Obal: po odoslaní 200 odpovede zapíš jej telo (asynchrónne k odpovedi). Proxy môže určiť, čo
   * sa zapíše, cez `res.okoHistoryRecord`: false = nič (telo už v histórii je), text = namiesto
   * tela toto (výrez pri priblížení: odpoveď je svet + výrez, nové sú len stroje z výrezu).
   */
  function tapResponse(res, record) {
    const originalEnd = res.end.bind(res);
    const chunks = [];
    const originalWrite = res.write.bind(res);
    res.write = (chunk, ...rest) => { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return originalWrite(chunk, ...rest); };
    res.end = (chunk, ...rest) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const result = originalEnd(chunk, ...rest);
      const override = res.okoHistoryRecord;
      if (res.statusCode === 200 && chunks.length && override !== false) {
        const body = typeof override === 'string' ? Buffer.from(override) : Buffer.concat(chunks);
        setImmediate(() => {
          try {
            const s = getStore();
            if (s && diskOk()) {
              Promise.resolve(record(s, body))
                .catch((error) => console.warn('[flight-history] record failed:', error?.message || error));
            }
          } catch (error) {
            console.warn('[flight-history] record failed:', error?.message || error);
          }
        });
      }
      return result;
    };
  }

  const json = (res, status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
  };

  return {
    name: 'flight-history',
    configureServer(server) {
      // Reštart Vite (zmena konfigurácie) vytvorí nový plugin — staré vlákno so SQLite sa musí zavrieť.
      server.httpServer?.once('close', () => { shutDown = true; });
      server.httpServer?.once('close', () => { store?.close(); store = null; });
      const cfg = config();
      // Štátne lietadlá SR (2026-09-30, vlastník: „aby sa ich aj spätne dalo trackovať", verejne):
      // overený zoznam, živé polohy z adsb.lol (zapisujú sa do histórie), lety s odvodenými letiskami
      // a spätný import stôp po dňoch (STATE_AIRCRAFT_BACKFILL=off ho vypne).
      stateAircraft = createStateAircraftService({
        listFile: path.join(__dirname, 'src', 'data', 'local_data', 'state-aircraft', 'sk.json'),
        airportsFile: path.join(__dirname, 'src', 'data', 'local_data', 'airports', 'airports.geojsonl'),
        cursorFile: path.join(path.dirname(cfg.dbPath), 'state-aircraft-backfill.json'),
        getStore,
      });
      if (cfg.enabled && String(process.env.STATE_AIRCRAFT_BACKFILL || 'on').toLowerCase() !== 'off' && server.httpServer) {
        const service = stateAircraft;
        if (server.httpServer.listening) service.startBackfill();
        else server.httpServer.once('listening', () => service.startBackfill());
        server.httpServer.once('close', () => service.stopBackfill());
      }
      // Udalosti, etapa 1 (2026-09-30, vlastník: „automatizované aj s overením z nezávislého zdroja",
      // „len overené, nie fake!"): spúšťače z archívu (núdzový kód, strmhlavé klesanie) overí druhá sieť
      // (adsb.lol) — src/data/flightEventsService.js. Súkromné (API len z tohto počítača),
      // FLIGHT_EVENTS=off vypne. Udalosti ako JSON vedľa databázy (<adresár DB>/events).
      flightEvents = createFlightEventsService({
        getStore,
        // Spoločná brána GDELT procesu (2026-10-30): správy k udalostiam sa už nezrážajú so situačnými správami.
        gdeltGate: sharedGdeltGate(),
        eventsDir: path.join(path.dirname(cfg.dbPath), 'events'),
        // Etapa 2: overenie správami — zoznam dôveryhodných médií (vlastník ho môže upraviť).
        trustedFile: path.join(__dirname, 'src', 'data', 'local_data', 'events', 'trusted-news.json'),
        isLocal: isDirectLocalRequest,
        // Vlastník prihlásený účtom (OKO_OWNER_EMAILS) — súkromné časti aj mimo tohto počítača (2026-10-03).
        // Vlastník prihlásený účtom (authPlugin.isOwnerRequest, nastavené v configu pred stavbou pluginov).
        isOwner: _eventsOwnerCheck,
        // Etapa 2b: obrázok udalosti (sharp + mapové podklady z repa) a zverejnenie klikom vlastníka
        // ako trvalý odkaz /s/<id> v tom istom úložisku ako zdieľanie (retencia ho nemaže).
        renderCard: createEventCardRenderer({ dataDir: path.join(__dirname, 'src', 'data', 'local_data') }),
        shareStore: createShareStore({ dir: path.join(process.cwd(), '.gev-cache', 'share') }),
        // Video do príspevku (2026-10-01): kreslí ho ten istý kód ako obrázok, ffmpeg (FFMPEG_PATH alebo
        // z PATH) ho zakóduje; videá vedľa databázy (<adresár DB>/event-video), jedno na udalosť.
        eventVideo: createEventVideoCache({
          dir: path.join(path.dirname(cfg.dbPath), 'event-video'),
          codeVersion: videoCodeVersion(path.join(__dirname, 'src', 'data')),
          render: createEventVideoRenderer({ dataDir: path.join(__dirname, 'src', 'data', 'local_data') }),
        }),
        // 3D video v štýle OKO nahraté skriptom scripts/capture-event-video.mjs (tlačidlo VIDEO DO PRÍSPEVKU).
        videoStore: createEventVideoStore({ dir: path.join(path.dirname(cfg.dbPath), 'event-video', '3d') }),
        // Pristátie zo správ (POST /api/events/<id>/reported): poloha letiska z OurAirports.
        airportsFile: path.join(__dirname, 'src', 'data', 'local_data', 'airports', 'airports.geojsonl'),
        // Video automaticky (2026-10-03, scripts/lib/eventVideoPipeline.mjs): hlas vlastníka z ai-translators
        // (AI_TRANSLATORS_MCP_URL + AI_TRANSLATORS_MCP_KEY) alebo z pamäte nahrávok, hudba z EVENT_VIDEO_MUSIC_DIR, obraz z OKO na
        // EVENT_VIDEO_PAGE_URL (dev server s Cesiom), najviac EVENT_VIDEO_DAILY_MAX videí za deň (dlaždice).
        videoPipeline: createEventVideoPipeline({ dbDir: path.dirname(cfg.dbPath) }),
        videoDailyMax: Math.max(1, Number(process.env.EVENT_VIDEO_DAILY_MAX) || 3),
        // Do Štúdia (2026-10-03): návrh v admine; Štúdio beží v tom istom procese (adminPlugin).
        studioImport: input => { const studio = getAdminRuntime()?.studio; if (!studio) throw Object.assign(new Error('studio_unavailable'), { status: 503 }); return studio.importDraft(input); },
      });
      if (cfg.enabled && String(process.env.FLIGHT_EVENTS || 'on').toLowerCase() !== 'off' && server.httpServer) {
        const events = flightEvents;
        if (server.httpServer.listening) events.start();
        else server.httpServer.once('listening', () => events.start());
        server.httpServer.once('close', () => events.stop());
      }
      if (cfg.enabled && cfg.keeper) {
        // Nepretržitý záznam (2026-09-30, používateľ: „čo najviac informácií ukladať"): keď nikto
        // nepozerá, strážca si tie isté lokálne /api pýta sám — prejde cache aj kreditovým
        // governorom a zapíše sa týmto istým obalom. Pod rezervou kreditov necháva OpenSky návštevníkom.
        keeper = createHistoryKeeper({
          streams: [
            { id: 'opensky', path: '/api/opensky', intervalMs: () => keeperOpenSkyIntervalMs(_openskyRemainingCredits), blockedUntilMs: () => Math.max(_openskyCooldownUntil, _openskyConstrainedUntil) },
            { id: 'mil', path: '/api/adsblol/mil', intervalMs: () => KEEPER_MIL_INTERVAL_MS },
            { id: 'state', path: '/api/state-aircraft/live', intervalMs: () => KEEPER_STATE_INTERVAL_MS },
          ],
          openSkyCredits: () => _openskyRemainingCredits,
          canRecord: () => Boolean(getStore()) && diskOk(),
        });
        keeper.attach(server.httpServer);
      }
      // Skutočné polohy nad oceánom z HFDL/ADS-C (2026-10-11, vlastník: „áno postav to a implementuj"):
      // otvorené dáta adsb.lol (CC0, hodinové dávky na GitHube, src/data/hfdlPositions.js) preukotvia
      // odhady bez signálu a — s Históriou letov — doplnia skutočné body do letu (zdroj adsb.lol/hfdl,
      // pos_src HFDL). HFDL_POSITIONS=off vypne. Bez Histórie (QA inštancia) sa stav sťahovania drží
      // len v pamäti, aby neprepísal stav služby oko-api.
      // Zápis preukotvených HFDL polôh do Histórie letov (ten istý let — importFlight ho predĺži a spojí dieru).
      // Len prijaté hodnoty (výška len z ADS-C), odvodený kurz a rýchlosť nie (2026-10-15): po reštarte ich
      // seed odhadov odvodí znova z bodov za posledným fixom ADS-B (lastAirborneFixes `external`).
      _hfdlRecordHistory = async (applied) => {
        const store = applied.length && cfg.enabled && diskOk() ? getStore() : null;
        if (!store) return 0;
        const byHex = new Map();
        for (const a of applied) {
          if (!byHex.has(a.hex)) byHex.set(a.hex, []);
          byHex.get(a.hex).push({
            t: Math.round(a.fix.tMs / 1000), lat: a.fix.lat, lon: a.fix.lon,
            alt: a.fix.via === 'adsc' ? a.fix.altM : null, posSrc: HFDL_POS_SRC, callsign: a.cs || '',
          });
        }
        let inserted = 0;
        for (const [hex, points] of byHex) {
          try { inserted += (await store.importFlight({ icao24: hex, points }, HFDL_SOURCE))?.inserted || 0; } catch { /* História je doplnok */ }
        }
        return inserted;
      };
      if (String(process.env.HFDL_POSITIONS || 'on').toLowerCase() !== 'off' && server.httpServer) {
        _hfdlFeed = createHfdlFeed({
          stateFile: cfg.enabled ? path.join(path.dirname(cfg.dbPath), 'hfdl-state.json') : null,
          log: (msg) => console.warn(msg),
          onFixes: async (fixes, meta) => {
            bufferHfdlFixes(fixes);
            // Celý zásobník (6 h), nie len nová dávka: lietadlá, ktoré medzitým pribudli medzi odhady
            // (strata signálu, naplnenie po štarte), dostanú aj staršie polohy. Už použité sa preskočia
            // (applyExternalFixes berie len novšie než súčasné ukotvenie).
            const r = _estimateTracker.applyExternalFixes(_hfdlBuffer);
            const history = await _hfdlRecordHistory(r.applied);
            _hfdlLastBatch = { file: meta.file, at: Date.now(), fixes: fixes.length, applied: r.applied.length, history };
            noteHfdlApplied(r.applied);
            console.log(`[hfdl] ${meta.file}: ${fixes.length} polôh, preukotvení ${r.applied.length}, do histórie ${history}`);
          },
        });
        // QA: plnenie odhadov zo zoznamu iného servera aj bez snímku OpenSky (nikto nemusí mať lety zapnuté).
        if (process.env.ESTIMATES_SEED_URL) setTimeout(() => { void seedEstimatesFromUrl(); }, 5000).unref?.();
        const feed = _hfdlFeed;
        // Priamo, nie až na 'listening' (QA 2026-10-11: udalosť prišla skôr, než sa poslucháč zapísal,
        // a sťahovač nebežal) — prvý prieskum aj tak čaká 30 s, časovače sú unref.
        feed.start();
        server.httpServer.once('close', () => feed.stop());
      }
      if (String(process.env.VRS_ROUTES || 'on').toLowerCase() !== 'off' && server.httpServer && !_vrsRoutes) {
        _vrsRoutes = createVrsRouteDb({
          cacheFile: path.join(__dirname, '.gev-cache', 'vrs-routes', 'standing-data.tar.gz'),
          log: (msg) => console.warn(msg),
          onLoaded: () => {
            const n = _estimateTracker.applyLocalRoutes();
            if (n) console.log(`[vrs-routes] doplnený cieľ ${n} odhadom`);
          },
        });
        _vrsRoutes.start();
        const vrs = _vrsRoutes;
        server.httpServer.once('close', () => vrs.stop());
      }
      // Stav HFDL (2026-10-11): sťahovanie, posledná dávka, posledné preukotvené polohy (CC0 dáta).
      server.middlewares.use('/api/flights/hfdl', (req, res) => {
        const body = JSON.stringify({
          now: Date.now(), attribution: HFDL_ATTRIBUTION,
          feed: _hfdlFeed ? _hfdlFeed.status() : null, lastBatch: _hfdlLastBatch,
          vrsRoutes: _vrsRoutes ? _vrsRoutes.status() : null,
          estimator: _estimateTracker.status(), recent: _hfdlRecent.slice(-200),
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' });
        res.end(body);
      });
      // Odhadované lietadlá bez signálu (2026-10-04): posledný fix + overený cieľ, polohu počíta
      // klient (src/data/flightEstimate.js estimatePosition). Krátka cache — zoznam sa mení s každým snímkom.
      // Presnosť odhadov (2026-10-05): pásma času bez signálu, medián/80. percentil chyby, porovnanie
      // s jednoduchým odhadom, trate NAT a stav vetra — pre admin (Prevádzka → Odhady polôh).
      server.middlewares.use('/api/flights/estimated/accuracy', (req, res) => {
        loadAccuracyOnce();
        const days = Math.max(1, Math.min(30, Number(new URL(req.url, 'http://x').searchParams.get('days')) || 7));
        const since = Date.now() / 1000 - days * 86400;
        const samples = _accuracySamples.filter((x) => x.t >= since);
        const body = JSON.stringify({
          now: Date.now(), days, samples: samples.length, buckets: accuracyStats(samples),
          estimator: _estimateTracker.status(),
          nat: { tracks: _natTracks.map((t) => ({ id: t.id, dir: t.dir, from: t.fromMs, to: t.toMs, points: t.points.length })), fetchedAt: _natFetchedAt || null },
          wind: _windGrids.status(),
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(body);
      });
      server.middlewares.use('/api/flights/estimated', (req, res) => {
        try {
          const flights = _estimateTracker.list(Date.now());
          const body = JSON.stringify({ now: Date.now(), count: flights.length, calibration: estimateCalibration(), flights });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30' });
          res.end(body);
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: String(error?.message || error) }));
        }
      });
      server.middlewares.use('/api/opensky', (req, res, next) => {
        if (!isKeeperRequest(req)) keeper?.noteClient('opensky');
        if (enabled) tapResponse(res, (s, body) => s.recordOpenSkyBody(body, res.getHeader('X-Flight-Source') ? 'adsb.lol/regional' : 'opensky'));
        next();
      });
      server.middlewares.use('/api/adsblol/mil', (req, res, next) => {
        if (!isKeeperRequest(req)) keeper?.noteClient('mil');
        // Zdroj z hlavičky proxy (adsb.fi hlavný, adsb.lol záloha — militaryFeedService.js); STALE sa nezapisuje (okoHistoryRecord=false).
        if (enabled) tapResponse(res, (s, body) => s.recordAdsbLolBody(body, `${res.getHeader('X-Flight-Source') || 'adsb.lol'}/mil`));
        next();
      });
      server.middlewares.use('/api/state-aircraft/live', (req, res, next) => {
        if (!isKeeperRequest(req)) keeper?.noteClient('state');
        if (enabled) tapResponse(res, (s, body) => s.recordAdsbLolBody(body, 'adsb.lol/watch'));
        next();
      });
      server.middlewares.use('/api/state-aircraft', (req, res) => { void stateAircraft.handle(req, res); });
      server.middlewares.use('/api/events', (req, res) => { void flightEvents.handle(req, res); });
      server.middlewares.use('/api/history', async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const s = getStore();
        if (!s) { json(res, 503, { error: enabled ? 'history_unavailable' : 'history_disabled' }); return; }
        try {
          if (url.pathname === '/status') {
            // Cesta k databáze na disku verejnosti nepatrí (2026-09-30, okolive.sk).
            const { path: dbFile, ...publicStatus } = await s.status();
            json(res, 200, isDirectLocalRequest(req)
              ? { ...publicStatus, path: dbFile, keeper: keeper?.status() ?? null, disk: diskGuard?.status() ?? null, stateAircraft: stateAircraft?.status() ?? null, events: flightEvents?.status() ?? null, opensky: openSkyUpstreamStatus(), adsbLol: adsbLolBudget.status(), milFeed: _milFeedStatus() }
              : publicStatus);
            return;
          }
          if (url.pathname === '/search') {
            const hours = Math.min(24 * config().retentionDays, Math.max(1, Number(url.searchParams.get('hours')) || 24));
            const sinceS = Math.floor(Date.now() / 1000) - hours * 3600;
            const limit = Number(url.searchParams.get('limit')) || 50;
            json(res, 200, { q: url.searchParams.get('q') || '', hours, legs: await s.search(url.searchParams.get('q') || '', { sinceS, limit }) });
            return;
          }
          if (url.pathname === '/track') {
            const icao24 = url.searchParams.get('icao24') || '';
            const fromS = Number(url.searchParams.get('from')) || 0;
            const toS = Number(url.searchParams.get('to')) || Number.MAX_SAFE_INTEGER;
            json(res, 200, { icao24: icao24.toLowerCase(), fromS, toS, fixes: await s.track(icao24, { fromS, toS }) });
            return;
          }
          if (url.pathname === '/leg') {
            const leg = await s.leg(url.searchParams.get('id'));
            if (!leg) { json(res, 404, { error: 'not_found' }); return; }
            json(res, 200, leg);
            return;
          }
          json(res, 404, { error: 'unknown_endpoint' });
        } catch (error) {
          console.warn('[flight-history] request failed:', error?.message || error);
          json(res, 500, { error: 'history_error' });
        }
      });
    },
  };
}

/** Plugin histórie letov aj pre test so zdvojeným serverom (src/data/flightHistoryProxy.test.mjs). */
export { flightHistoryProxy };
/** Proxy OpenSky pre test výrezu so zdvojeným serverom (src/data/openSkyRegion.test.mjs). */
export { openSkyProxy };

/**
 * Linka „priprav video" pre službu udalostí (2026-10-03): hlas (ai-translators, token z .env — bez tokenu
 * len pamäť nahrávok), hudba (tracks.json v EVENT_VIDEO_MUSIC_DIR, inak .gev-cache/event-video-capture/music),
 * obraz z OKO (EVENT_VIDEO_PAGE_URL, inak http://localhost:4173), pracovné súbory <adresár DB>/event-video/work.
 */
function createEventVideoPipeline({ dbDir }) {
  const voiceCfg = aiTranslatorsConfig(process.env);
  let voice = null;
  if (voiceCfg.token) {
    try { voice = createAiTranslatorsClient(voiceCfg); } catch (error) { console.warn('[events] ai-translators:', error?.message || error); }
  }
  const cache = createVoiceCache(path.join(dbDir, 'event-video', 'voice'));
  const musicDir = process.env.EVENT_VIDEO_MUSIC_DIR || path.join(process.cwd(), '.gev-cache', 'event-video-capture', 'music');
  const music = () => {
    try {
      const lib = JSON.parse(fs.readFileSync(path.join(musicDir, 'tracks.json'), 'utf8'));
      const t = lib.tracks?.[0];
      return t ? { ...t, file: path.join(musicDir, t.file) } : null;
    } catch { return null; }
  };
  return {
    voiceReady: Boolean(voice),
    run: (event, script, onProgress) => prepareEventVideo({
      event, script, voice, cache, music: music(),
      workDir: path.join(dbDir, 'event-video', 'work', event.id),
      capture: { node: process.execPath, baseUrl: process.env.EVENT_VIDEO_PAGE_URL || 'http://localhost:4173' },
      tools: { ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg' },
      onProgress,
    }),
  };
}

function openSkyProxy() {
  return {
    name: 'opensky-proxy',
    configureServer(server) {
      server.middlewares.use('/api/opensky', async (req, res) => {
        try {
          const requestedMode = normalizeOpenSkyAuthMode(process.env.OPENSKY_AUTH_MODE);
          const now = Date.now();
          const inCooldown = now < _openskyCooldownUntil;
          // Pripnutý regionálny režim (pozri OPENSKY_CONSTRAINED_REGIME_MS):
          // MUSÍ bežať pred cache vetvou — práve servírovanie starnúcej
          // celosvetovej cache striedané s náhradou je zdroj flapu. Keď
          // náhrada zlyhá (adsb.lol aj adsb.fi mimo), prepadne sa na normálnu
          // cestu — stale cache je stále lepšia než mŕtva vrstva.
          if (now < _openskyConstrainedUntil) {
            if (await serveAdsbLolPointFallback(req, res, requestedMode, 'opensky_constrained_regional_fallback')) return;
          }
          // Fresh-enough cache (adaptive TTL) OR any cache during a 429
          // cooldown: serve it without touching upstream. Stale-during-cooldown
          // is deliberate (credit governor): last-good planes beat a dead layer.
          if (_openskyCacheBody && (now - _openskyCacheTime < _openskyTtlMs || inCooldown)) {
            if (
              openSkySourceIsStale(_openskyCacheSourceEpochMs, now)
              && await serveAdsbLolPointFallback(
                req,
                res,
                requestedMode,
                'opensky_snapshot_stale_regional_fallback',
              )
            ) {
              return;
            }
            const cachedMeta = _openskyCacheMeta || {
              requestedMode,
              usedMode: 'unknown',
              reason: 'cached',
            };
            const isStale = now - _openskyCacheTime >= _openskyTtlMs;
            res.writeHead(
              _openskyCacheStatus || 200,
              buildOpenSkyHeaders({
                cacheStatus: isStale ? 'STALE' : 'HIT',
                requestedMode: cachedMeta.requestedMode || requestedMode,
                usedMode: cachedMeta.usedMode || 'unknown',
                reason: isStale ? 'rate_limited_serving_stale' : (cachedMeta.reason || 'cached'),
                staleSeconds: isStale ? (now - _openskyCacheTime) / 1000 : undefined,
                retryAfterSeconds: inCooldown ? (_openskyCooldownUntil - now) / 1000 : undefined,
              })
            );
            res.end(_openskyCacheBody);
            return;
          }
          // Cooling down with nothing cached (cold start into a rate limit):
          // synthesize the 429 locally — hammering upstream mid-cooldown can't
          // succeed and just burns goodwill.
          if (inCooldown) {
            if (await serveAdsbLolPointFallback(req, res, requestedMode, 'opensky_cooldown_regional_fallback')) return;
            res.writeHead(429, buildOpenSkyHeaders({
              cacheStatus: 'COOLDOWN',
              requestedMode,
              usedMode: 'none',
              reason: 'rate_limited',
              retryAfterSeconds: (_openskyCooldownUntil - now) / 1000,
            }));
            res.end(JSON.stringify({ error: 'OpenSky rate limited; proxy cooling down.' }));
            return;
          }

          const basicUser = process.env.OPENSKY_USERNAME || '';
          const basicPass = process.env.OPENSKY_PASSWORD || '';
          const hasBasicCreds = Boolean(basicUser && basicPass);
          const headers = { 'Accept': 'application/json' };
          let usedMode = 'anon';
          let reason = 'forced_anonymous';

          if (requestedMode === 'basic') {
            if (hasBasicCreds) {
              headers.Authorization = `Basic ${Buffer.from(`${basicUser}:${basicPass}`).toString('base64')}`;
              usedMode = 'basic';
              reason = 'basic_credentials';
            } else {
              reason = 'missing_basic_creds';
            }
          } else if (requestedMode === 'oauth') {
            const token = await getOpenSkyToken();
            if (token) {
              headers.Authorization = `Bearer ${token}`;
              usedMode = 'oauth';
              reason = 'oauth_token';
            } else {
              reason = 'oauth_invalid_or_missing';
            }
          } else if (requestedMode === 'auto') {
            const token = await getOpenSkyToken();
            if (token) {
              headers.Authorization = `Bearer ${token}`;
              usedMode = 'oauth';
              reason = 'oauth_token';
            } else if (hasBasicCreds) {
              headers.Authorization = `Basic ${Buffer.from(`${basicUser}:${basicPass}`).toString('base64')}`;
              usedMode = 'basic';
              reason = 'oauth_unavailable_fallback_basic';
            } else {
              reason = 'missing_oauth_and_basic_creds';
            }
          }

          // Priblížený pohľad (src/data/openSkyRegion.js): čerstvý výrez za 1 kredit + zvyšok sveta
          // z posledného snímku, kým nie je starší než minúta. Inak (a pre strážcu histórie) celý svet.
          if (await serveOpenSkyViewport(req, res, { headers, requestedMode, usedMode, now })) return;

          let upstream = await fetch('https://opensky-network.org/api/states/all?extended=1', { headers });
          // Auto-mode fallback: if OAuth was rejected, retry with Basic credentials
          if (
            (upstream.status === 401 || upstream.status === 403) &&
            requestedMode === 'auto' &&
            usedMode === 'oauth' &&
            hasBasicCreds
          ) {
            const retryHeaders = {
              Accept: 'application/json',
              Authorization: `Basic ${Buffer.from(`${basicUser}:${basicPass}`).toString('base64')}`,
            };
            upstream = await fetch('https://opensky-network.org/api/states/all?extended=1', { headers: retryHeaders });
            usedMode = 'basic';
            reason = 'oauth_rejected_fallback_basic';
          }

          let body = await upstream.text();
          const sourceEpochMs = upstream.ok ? openSkySourceEpochMs(body) : null;
          if (
            upstream.ok
            && openSkySourceIsStale(sourceEpochMs, now)
            && await serveAdsbLolPointFallback(
              req,
              res,
              requestedMode,
              'opensky_snapshot_stale_regional_fallback',
            )
          ) {
            // Keep the last global snapshot available as a fail-soft cache,
            // but do not label or render it as a fresh live result.
            _openskyCacheBody = body;
            _openskyCacheStatus = upstream.status;
            _openskyCacheTime = now;
            _openskyCacheSourceEpochMs = sourceEpochMs;
            _openskyCacheMeta = { requestedMode, usedMode, reason };
            return;
          }
          if (upstream.status === 429) {
            reason = 'rate_limited';
            // Credit governor: honor OpenSky's retry-after (bounded 30 s … 30 min;
            // 2 min when the header is absent) — no upstream attempts until then.
            const retryAfterSec = Number(upstream.headers.get('x-rate-limit-retry-after-seconds'));
            const cooldownMs = Math.min(
              Math.max(Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 120_000, 30_000),
              30 * 60_000
            );
            _openskyCooldownUntil = now + cooldownMs;
            // Flap damper: každý 429 pripne vrstvu na regionálnu náhradu na
            // celé okno — stabilná 250nm flotila bez evikčného thrashu.
            _openskyConstrainedUntil = now + OPENSKY_CONSTRAINED_REGIME_MS;
            _openskyRemainingCredits = 0;
            // Serve the last-good body instead of the 429 when we have one —
            // the layer keeps rendering (STALE-cued) instead of dying.
            if (_openskyCacheBody && _openskyCacheStatus === 200) {
              res.writeHead(200, buildOpenSkyHeaders({
                cacheStatus: 'STALE',
                requestedMode,
                usedMode,
                reason: 'rate_limited_serving_stale',
                staleSeconds: (now - _openskyCacheTime) / 1000,
                retryAfterSeconds: cooldownMs / 1000,
              }));
              res.end(_openskyCacheBody);
              return;
            }
          }

          if (!upstream.ok && !_openskyCacheBody) {
            const servedFallback = await serveAdsbLolPointFallback(
              req,
              res,
              requestedMode,
              `opensky_http_${upstream.status}_regional_fallback`,
            );
            if (servedFallback) return;
          }

          if (upstream.status === 401 || upstream.status === 403) {
            if (requestedMode === 'basic' && !hasBasicCreds) {
              body = JSON.stringify({
                error: 'OpenSky auth missing. Basic mode requires OPENSKY_USERNAME and OPENSKY_PASSWORD.',
              });
              reason = 'missing_basic_creds';
            } else if (requestedMode === 'oauth' && usedMode !== 'oauth') {
              body = JSON.stringify({
                error: 'OpenSky auth invalid. OAuth mode requires valid OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.',
              });
              reason = 'oauth_invalid_or_missing';
            } else if (usedMode === 'basic') {
              body = JSON.stringify({
                error: 'OpenSky auth invalid. Username/password were rejected.',
              });
              reason = 'basic_invalid_credentials';
            } else if (usedMode === 'oauth') {
              body = JSON.stringify({
                error: 'OpenSky auth invalid. OAuth client credentials were rejected.',
              });
              reason = 'oauth_invalid_credentials';
            } else if (requestedMode === 'auto' && !hasBasicCreds) {
              body = JSON.stringify({
                error: 'OpenSky auth missing. Provide basic credentials or valid OAuth client credentials.',
              });
              reason = 'missing_oauth_and_basic_creds';
            } else {
              body = JSON.stringify({
                error: 'OpenSky auth required.',
              });
              reason = 'auth_required';
            }
          }

          // Refine the reason string to reflect the actual outcome
          if (upstream.ok && reason === 'forced_anonymous') {
            reason = 'anonymous_ok';
          } else if (upstream.ok && usedMode === 'basic' && reason === 'basic_credentials') {
            reason = 'basic_ok';
          } else if (upstream.ok && usedMode === 'oauth' && reason === 'oauth_token') {
            reason = 'oauth_ok';
          }

          // Only cache successful responses — error responses (401/403/429/5xx)
          // should not be served from cache on subsequent requests
          if (upstream.ok) {
            _openskyCacheBody = body;
            _openskyCacheStatus = upstream.status;
            _openskyCacheTime = now;
            _openskyCacheSourceEpochMs = sourceEpochMs;
            // Nový svetový snímok → sledovač odhadov (mimo cesty odpovede).
            setImmediate(async () => {
              try {
                const world = openSkyWorldParsed();
                if (world) _estimateTracker.ingest(world);
              } catch (error) { console.warn('[estimates] ingest failed:', error?.message || error); }
              // Po štarte posledné polohy letov za 14 h z histórie — inak by sledovač poznal len
              // lietadlá, ktoré zmizli od reštartu (Atlantik prázdny ešte hodiny). Živé v snímku
              // sledovač preskočí (pozná ich z ingest).
              void seedEstimatesFromHistory();
              void seedEstimatesFromUrl();
            });
            _openskyCacheMeta = {
              requestedMode,
              usedMode,
              reason,
            };
            // Credit governor: adapt the cache TTL to the remaining daily
            // budget so a continuously-open app stretches its polls instead of
            // exhausting the quota mid-day. Success also clears any cooldown.
            const remaining = Number(upstream.headers.get('x-rate-limit-remaining'));
            _openskyTtlMs = openskyAdaptiveTtlMs(remaining);
            if (upstream.headers.get('x-rate-limit-remaining') && Number.isFinite(remaining)) _openskyRemainingCredits = remaining;
            _openskyCooldownUntil = 0;
            // Nový snímok sveta: výrezy sa znova smú (strop REGION_FETCHES_PER_WORLD_MAX).
            _openskyRegionFetchesSinceWorld = 0;
            _openskyUpstreamStats.world += 1;
            _openskyUpstreamStats.credits += 4;
          }

          res.writeHead(
            upstream.status,
            buildOpenSkyHeaders({
              cacheStatus: 'MISS',
              requestedMode,
              usedMode,
              reason,
            })
          );
          res.end(body);
        } catch (e) {
          console.error('[OpenSky Proxy]', e.message);
          if (_openskyCacheBody) {
            const cachedMeta = _openskyCacheMeta || {
              requestedMode: normalizeOpenSkyAuthMode(process.env.OPENSKY_AUTH_MODE),
              usedMode: 'unknown',
              reason: 'cached_stale',
            };
            res.writeHead(
              _openskyCacheStatus || 200,
              buildOpenSkyHeaders({
                cacheStatus: 'STALE',
                requestedMode: cachedMeta.requestedMode || OPENSKY_AUTH_MODE_DEFAULT,
                usedMode: cachedMeta.usedMode || 'unknown',
                reason: cachedMeta.reason || 'cached_stale',
              })
            );
            res.end(_openskyCacheBody);
            return;
          }
          const requestedMode = normalizeOpenSkyAuthMode(process.env.OPENSKY_AUTH_MODE);
          if (await serveAdsbLolPointFallback(req, res, requestedMode, 'opensky_proxy_error_regional_fallback')) return;
          res.writeHead(
            502,
            buildOpenSkyHeaders({
              cacheStatus: 'MISS',
              requestedMode,
              usedMode: 'error',
              reason: 'proxy_error',
            })
          );
          res.end(JSON.stringify({ error: 'OpenSky proxy error' }));
        }
      });
    },
  };
}

/** Rozparsovaný aktuálny snímok sveta (raz na snímok), alebo null. */
function openSkyWorldParsed() {
  if (!_openskyCacheBody) return null;
  if (_openskyWorldParsed?.cacheTime !== _openskyCacheTime) {
    try {
      const json = JSON.parse(_openskyCacheBody);
      _openskyWorldParsed = { cacheTime: _openskyCacheTime, json: { time: json?.time, states: Array.isArray(json?.states) ? json.states : [] } };
    } catch {
      _openskyWorldParsed = { cacheTime: _openskyCacheTime, json: null };
    }
  }
  return _openskyWorldParsed.json;
}

/** Stiahni výrez (jeden dopyt na výrez naraz). Vracia { status, record?, retryAfterSec? }. */
async function fetchOpenSkyRegion(region, headers) {
  const request = coalesceProxyRequest(_openskyRegionInFlight, region.key, async () => {
    const upstream = await fetch(openSkyRegionUrl(region), { headers, signal: AbortSignal.timeout(15_000) });
    const remainingHeader = upstream.headers.get('x-rate-limit-remaining');
    const remaining = Number(remainingHeader);
    if (upstream.status === 429) {
      return { status: 429, retryAfterSec: Number(upstream.headers.get('x-rate-limit-retry-after-seconds')) };
    }
    if (!upstream.ok) return { status: upstream.status };
    const body = await upstream.text();
    let json;
    try { json = JSON.parse(body); } catch { return { status: 502 }; }
    // Prázdny výrez OpenSky vracia ako "states": null.
    if (!json || (json.states !== null && !Array.isArray(json.states))) return { status: 502 };
    if (remainingHeader && Number.isFinite(remaining)) {
      _openskyRemainingCredits = remaining;
      _openskyTtlMs = openskyAdaptiveTtlMs(remaining);
    }
    _openskyUpstreamStats.region += 1;
    _openskyUpstreamStats.credits += openSkyAreaCredits(region);
    const record = { fetchedAt: Date.now(), body, parsed: { time: json.time, states: json.states || [] }, mergedFor: -1, mergedBody: null };
    _openskyRegionCache.delete(region.key);
    _openskyRegionCache.set(region.key, record);
    while (_openskyRegionCache.size > OPENSKY_REGION_CACHE_MAX) {
      _openskyRegionCache.delete(_openskyRegionCache.keys().next().value);
    }
    return { status: 200, record };
  });
  if (!request.shared) _openskyRegionFetchesSinceWorld += 1;
  try {
    return await request.promise;
  } catch (error) {
    if (error?.name !== 'TimeoutError' && error?.name !== 'AbortError') console.warn('[OpenSky Proxy] výrez:', error?.message || error);
    return { status: 0 };
  }
}

/**
 * Priblížený pohľad: svet z posledného snímku + čerstvý výrez okolo kamery (src/data/openSkyRegion.js).
 * Vracia true, keď odpovedal; false = pokračuj celosvetovým dopytom (bez výšky kamery, vysoko,
 * málo kreditov, svet starší než minúta alebo žiadny).
 * Do histórie letov ide len čerstvý výrez (`res.okoHistoryRecord`) — svet sa zapísal pri svojom stiahnutí.
 */
async function serveOpenSkyViewport(req, res, { headers, requestedMode, usedMode, now }) {
  const region = openSkyRegionForView(new URL(req?.url || '', 'http://localhost').searchParams);
  if (!region) return false;
  const policy = regionPolicy(_openskyRemainingCredits);
  if (!policy || !_openskyCacheBody || _openskyCacheStatus !== 200) return false;
  const worldAge = now - _openskyCacheTime;
  if (worldAge >= policy.worldMaxAgeMs || openSkySourceIsStale(_openskyCacheSourceEpochMs, now)) return false;
  const send = (cacheStatus, why, body, extra = {}) => {
    res.writeHead(200, {
      ...buildOpenSkyHeaders({ cacheStatus, requestedMode, usedMode, reason: why, ...extra }),
      'X-OpenSky-Region': `${region.lamin},${region.lomin},${region.lamax},${region.lomax}`,
      'X-OpenSky-World-Age': String(Math.round(worldAge / 1000)),
    });
    res.end(body);
    return true;
  };
  // Svet je čerstvejší, než by bol výrez — stačí on (už je v histórii).
  if (worldAge < policy.regionTtlMs) {
    res.okoHistoryRecord = false;
    return send('HIT', 'viewport_world_fresh', _openskyCacheBody);
  }
  let record = _openskyRegionCache.get(region.key) || null;
  const fresh = Boolean(record) && now - record.fetchedAt < policy.regionTtlMs;
  let fetchedNow = false;
  if (!fresh && _openskyRegionFetchesSinceWorld < REGION_FETCHES_PER_WORLD_MAX) {
    const fetched = await fetchOpenSkyRegion(region, headers);
    if (fetched.status === 429) {
      // Rovnaký governor ako pri svete: cooldown podľa OpenSky, pripnutý regionálny režim, kredity 0.
      const retryAfterSec = fetched.retryAfterSec;
      const cooldownMs = Math.min(Math.max(Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : 120_000, 30_000), 30 * 60_000);
      _openskyCooldownUntil = now + cooldownMs;
      _openskyConstrainedUntil = now + OPENSKY_CONSTRAINED_REGIME_MS;
      _openskyRemainingCredits = 0;
      res.okoHistoryRecord = false;
      return send('STALE', 'rate_limited_serving_stale', _openskyCacheBody, { staleSeconds: worldAge / 1000, retryAfterSeconds: cooldownMs / 1000 });
    }
    if (fetched.status === 200) {
      record = fetched.record;
      fetchedNow = true;
    }
  }
  // Strop výrezov do ďalšieho snímku sveta alebo zlyhaný výrez: starší výrez, inak svet. Výrez starší
  // než snímok sveta by prepísal novšie polohy staršími — vtedy len svet.
  if (record && record.fetchedAt <= _openskyCacheTime) record = null;
  if (!record) {
    res.okoHistoryRecord = false;
    return send('HIT', 'viewport_world_only', _openskyCacheBody);
  }
  if (record.mergedFor !== _openskyCacheTime) {
    const world = openSkyWorldParsed();
    if (!world) {
      res.okoHistoryRecord = false;
      return send('HIT', 'viewport_world_only', _openskyCacheBody);
    }
    record.mergedBody = JSON.stringify(mergeWorldAndRegion(world, record.parsed));
    record.mergedFor = _openskyCacheTime;
  }
  // Čerstvo stiahnutý výrez do histórie; výrez z cache tam už je.
  res.okoHistoryRecord = fetchedNow ? record.body : false;
  return send(fetchedNow ? 'REGION' : (fresh ? 'REGION-HIT' : 'REGION-OLD'), 'viewport_refresh', record.mergedBody);
}

/** Testy: vyčisti stav OpenSky proxy (cache sveta a výrezov, governor, počítadlá). */
export function _resetOpenSkyProxyForTest() {
  _openskyCacheBody = null;
  _openskyCacheStatus = 0;
  _openskyCacheTime = 0;
  _openskyCacheMeta = null;
  _openskyCacheSourceEpochMs = null;
  _openskyTtlMs = OPENSKY_CACHE_MS;
  _openskyCooldownUntil = 0;
  _openskyConstrainedUntil = 0;
  _openskyRemainingCredits = null;
  _openskyRegionCache.clear();
  _openskyRegionInFlight.clear();
  _openskyRegionFetchesSinceWorld = 0;
  _openskyWorldParsed = null;
  Object.assign(_openskyUpstreamStats, { since: Date.now(), world: 0, region: 0, credits: 0 });
}

/** Stav OpenSky pre lokálny /api/history/status: zostatok kreditov, dopyty a odhad minutých kreditov. */
function openSkyUpstreamStatus() {
  return { remainingCredits: _openskyRemainingCredits, ..._openskyUpstreamStats, regionsCached: _openskyRegionCache.size };
}

/**
 * Check whether a hostname is in the GBFS allowlist.
 *
 * Also accepts any subdomain of publicbikesystem.net.
 *
 * @param {string} hostname
 * @returns {boolean}
 */
function isAllowedGbfsHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return false;
  if (GBFS_ALLOWED_HOSTS.has(host)) return true;
  return host.endsWith('.publicbikesystem.net');
}

/**
 * Only allow station_information.json and station_status.json endpoints.
 *
 * @param {string} pathname
 * @returns {boolean}
 */
function isAllowedGbfsPath(pathname) {
  return /\/station_(information|status)\.json$/i.test(String(pathname || ''));
}

/**
 * Return an appropriate Cache-Control header for a GBFS endpoint.
 *
 * station_information is semi-static (5 min cache); station_status is
 * real-time (no-store).
 *
 * @param {string} pathname
 * @returns {string} Cache-Control header value.
 */
function gbfsCacheControl(pathname) {
  if (/\/station_information\.json$/i.test(String(pathname || ''))) {
    return 'public, max-age=300';
  }
  return 'no-store';
}

/**
 * Vite plugin: GBFS bike-share proxy with host allowlisting and size limits.
 *
 * Accepts GET /api/gbfs/<encoded-upstream-URL> and proxies the request
 * to the upstream GBFS provider. Validates hostname against an allowlist,
 * restricts to station_information/station_status paths, enforces HTTPS,
 * and caps response body at 5 MB.
 *
 * @returns {import('vite').Plugin}
 */
function gbfsProxy() {
  return {
    name: 'gbfs-proxy',
    configureServer(server) {
      server.middlewares.use('/api/gbfs', async (req, res) => {
        try {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Method Not Allowed' }));
            return;
          }

          const url = new URL(req.url || '/', 'http://localhost');
          const encodedTarget = url.pathname.replace(/^\/+/, '');
          if (!encodedTarget) {
            res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Missing GBFS upstream target' }));
            return;
          }

          let decodedTarget = '';
          try {
            decodedTarget = decodeURIComponent(encodedTarget);
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Invalid GBFS target encoding' }));
            return;
          }

          let upstreamUrl = null;
          try {
            upstreamUrl = new URL(decodedTarget);
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Invalid GBFS upstream URL' }));
            return;
          }

          if (upstreamUrl.protocol !== 'https:') {
            res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Only https GBFS targets are allowed' }));
            return;
          }

          if (!isAllowedGbfsHost(upstreamUrl.hostname)) {
            res.writeHead(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'GBFS host not allowed' }));
            return;
          }

          if (!isAllowedGbfsPath(upstreamUrl.pathname)) {
            res.writeHead(400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'Only station_information/station_status endpoints are allowed' }));
            return;
          }

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), GBFS_PROXY_TIMEOUT_MS);
          let upstream;
          try {
            upstream = await fetch(upstreamUrl.toString(), {
              method: 'GET',
              headers: {
                Accept: 'application/json',
                'User-Agent': 'gods-eye-view-gbfs-proxy/1.0',
              },
              signal: controller.signal,
            });
          } finally {
            clearTimeout(timeoutId);
          }

          // Limit response size to prevent memory exhaustion from malicious upstream
          const GBFS_MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MB
          const contentLength = Number(upstream.headers.get('content-length'));
          if (Number.isFinite(contentLength) && contentLength > GBFS_MAX_BODY_BYTES) {
            res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'GBFS upstream response too large' }));
            return;
          }
          const body = await upstream.text();
          if (body.length > GBFS_MAX_BODY_BYTES) {
            res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'GBFS upstream response too large' }));
            return;
          }
          const contentType = upstream.headers.get('content-type') || 'application/json';
          res.writeHead(upstream.status, {
            'Content-Type': contentType,
            'Cache-Control': gbfsCacheControl(upstreamUrl.pathname),
            'X-GBFS-Upstream': upstreamUrl.hostname,
            'X-GBFS-Cache': 'MISS',
          });
          res.end(body);
        } catch (error) {
          if (error?.name === 'AbortError') {
            res.writeHead(504, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ error: 'GBFS upstream timeout' }));
            return;
          }
          console.error('[GBFS Proxy]', error?.message || String(error));
          res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ error: 'GBFS proxy error' }));
        }
      });
    },
  };
}

/**
 * FNV-1a 32-bit hash of a string, used to derive deterministic pseudo-random
 * values (e.g. hue for synthetic SVG billboards, fallback heading angles).
 *
 * @param {string} text
 * @returns {number} Unsigned 32-bit hash.
 */
function hashSeed(text) {
  let h = 2166136261 >>> 0; // FNV offset basis
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619); // FNV prime
  }
  return h >>> 0;
}

/**
 * Escape special XML/HTML characters for safe embedding in SVG text nodes.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Canonicalize a CCTV feed type string to one of:
 * 'image', 'mjpeg', 'mp4', 'webm', 'hls', or pass-through.
 *
 * @param {string} value - Raw feed type (e.g. 'jpeg', 'mjpg', 'video', 'stream').
 * @returns {string} Normalized feed type.
 */
function normalizeFeedType(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return 'image';
  if (raw === 'jpeg' || raw === 'jpg' || raw === 'png') return 'image';
  if (raw === 'mjpg') return 'mjpeg';
  if (raw === 'video') return 'mp4';
  if (raw === 'stream') return 'hls';
  return raw;
}

/**
 * Check whether a normalized feed type represents streaming video.
 *
 * @param {string} feedType
 * @returns {boolean}
 */
function isVideoFeedType(feedType) {
  return feedType === 'mp4' || feedType === 'webm' || feedType === 'hls';
}

// ---------------------------------------------------------------------------
// CCTV proxy constants and source cache state
// ---------------------------------------------------------------------------
/** Path to the optional static CCTV source list (JSON array). */
const DEFAULT_CCTV_SOURCE_FILE = 'config/cctv_sources.austin.json';
/** Austin Open Data portal endpoint for traffic camera records. */
const DEFAULT_AUSTIN_ROWS_URL = 'https://data.austintexas.gov/api/views/b4k4-adkb/rows.json?accessType=DOWNLOAD';
/** Default cap on Austin cameras after distance-based prioritization. */
const DEFAULT_AUSTIN_MAX_SOURCES = 250;
/** Global cap on total CCTV sources served by the proxy. */
const DEFAULT_CCTV_MAX_SOURCES = 900;
/** Reference point for Austin camera prioritization (Congress & 6th). */
const AUSTIN_DOWNTOWN = { lat: 30.2672, lon: -97.7431 };
/** Caltrans CCTV: one JSON feed per district, identical schema statewide. */
const CALTRANS_CCTV_URL = (district) =>
  `https://cwwp2.dot.ca.gov/data/d${district}/cctv/cctvStatusD${String(district).padStart(2, '0')}.json`;
/** Districts fetched by default: SF Bay (4), LA (7), San Diego (11), Sacramento (3). */
const DEFAULT_CALTRANS_DISTRICTS = '4,7,11,3';
const DEFAULT_CALTRANS_MAX_SOURCES = 300;
/** Prioritization anchors: downtown cores of the four default metros. */
const CALTRANS_ANCHORS = [
  { lat: 37.7793, lon: -122.4193 }, // San Francisco
  { lat: 34.0537, lon: -118.2428 }, // Los Angeles
  { lat: 32.7157, lon: -117.1611 }, // San Diego
  { lat: 38.5816, lon: -121.4944 }, // Sacramento
];
/** TfL JamCams: one keyless list endpoint; frames live on a public S3 bucket. */
const TFL_JAMCAM_URL = 'https://api.tfl.gov.uk/Place/Type/JamCam';
const TFL_IMAGE_ORIGIN = 'https://s3-eu-west-1.amazonaws.com/jamcams.tfl.gov.uk/';
const DEFAULT_TFL_MAX_SOURCES = 250;
const LONDON_CENTER = { lat: 51.5074, lon: -0.1278 };
/** Camera CATALOGS change rarely; 15 min keeps multi-megabyte upstream list refetches (Austin rows.json + 4 Caltrans districts + TfL) infrequent. Frames are fetched per-request and are unaffected. */
const CCTV_SOURCE_CACHE_MS = 15 * 60 * 1000;
/** Per-provider catalog-fetch timeout. Bounds the worst-case refresh so one
 * stalled upstream can't leave getCctvSources (and thus every CCTV route)
 * pending forever — a hung fetch aborts, the loader returns [], and
 * serve-stale/other packs take over. */
const CCTV_SOURCE_FETCH_TIMEOUT_MS = 15 * 1000;
/** Individual CCTV image fetches must settle before the active 10-second
 * client refresh cadence. A bounded miss can fall through to Street View or
 * the synthetic frame instead of leaving the browser preview pending. */
export const CCTV_FRAME_FETCH_TIMEOUT_MS = 8 * 1000;
/** @type {Array<object>} Cached merged + normalized CCTV source list. */
let _cctvSourceCache = [];
/** @type {number} Epoch-ms when the source cache was last refreshed. */
let _cctvSourceCacheAt = 0;
/** @type {Promise<Array<object>>|null} In-flight refresh, shared by concurrent
 * callers so a post-TTL burst launches ONE refetch, not one per request. */
let _cctvSourceInflight = null;

/**
 * Coerce a value to a finite number, returning fallback if NaN/Infinity.
 *
 * @param {*} value
 * @param {number} [fallback=NaN]
 * @returns {number}
 */
function toFiniteNumber(value, fallback = NaN) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Normalize a column/field name to a lowercase snake_case key.
 *
 * @param {string} text
 * @returns {string}
 */
function normalizeKey(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Load CCTV sources from a local JSON file (CCTV_SOURCES_FILE env or default).
 *
 * @returns {Array<object>} Array of raw source objects, or [] on error.
 */
function loadSourcesFromFile() {
  const sourceFile = process.env.CCTV_SOURCES_FILE || DEFAULT_CCTV_SOURCE_FILE;
  const resolved = path.isAbsolute(sourceFile)
    ? sourceFile
    : path.resolve(__dirname, sourceFile);
  try {
    if (!fs.existsSync(resolved)) return [];
    const raw = fs.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[CCTV] failed to read source file:', resolved, error?.message || error);
    return [];
  }
}

/**
 * Load CCTV sources from the CCTV_SOURCES_JSON env variable (inline JSON).
 *
 * @returns {Array<object>} Array of raw source objects, or [] if unset/invalid.
 */
function loadSourcesFromEnv() {
  const raw = process.env.CCTV_SOURCES_JSON;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}


/**
 * Parse a WKT POINT string (e.g. "POINT(-97.74 30.27)") into lat/lon.
 *
 * WKT uses (lon lat) order; returned object uses {lat, lon}.
 *
 * @param {string} value
 * @returns {{lat:number, lon:number}}
 */
function parsePointString(value) {
  const match = String(value || '').match(/POINT\s*\(\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\)/i);
  if (!match) return { lat: NaN, lon: NaN };
  return {
    lon: toFiniteNumber(match[1]),
    lat: toFiniteNumber(match[2]),
  };
}

/**
 * Extract lat/lon from a variety of coordinate representations.
 *
 * Handles WKT POINT strings, and objects with latitude/lat/y or
 * longitude/lon/lng/x properties (various casing).
 *
 * @param {string|object|null} value
 * @returns {{lat:number, lon:number}}
 */
function coerceLatLon(value) {
  if (!value) return { lat: NaN, lon: NaN };

  if (typeof value === 'string') {
    return parsePointString(value);
  }

  if (typeof value !== 'object') {
    return { lat: NaN, lon: NaN };
  }

  const lat = toFiniteNumber(
    value.latitude ?? value.lat ?? value.y ?? value.Latitude ?? value.Lat,
    NaN
  );
  const lon = toFiniteNumber(
    value.longitude ?? value.lon ?? value.lng ?? value.x ?? value.Longitude ?? value.Lon,
    NaN
  );
  return { lat, lon };
}

/**
 * Extract geographic coordinates from an Austin Open Data camera record.
 *
 * Tries several candidate fields (location, coordinates, the_geom,
 * point, geocoded_column) via coerceLatLon, then falls back to
 * explicit latitude/longitude scalar fields.
 *
 * @param {object} record - Flattened camera record.
 * @returns {{lat:number, lon:number}}
 */
function extractAustinCoords(record) {
  const candidates = [
    record.location,
    record.coordinates,
    record.the_geom,
    record.point,
    record.geocoded_column,
  ];
  for (const candidate of candidates) {
    const parsed = coerceLatLon(candidate);
    if (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lon)) return parsed;
  }

  const lat = toFiniteNumber(
    record.latitude ?? record.lat ?? record.camera_latitude ?? record.location_latitude,
    NaN
  );
  const lon = toFiniteNumber(
    record.longitude ?? record.lon ?? record.lng ?? record.camera_longitude ?? record.location_longitude,
    NaN
  );
  return { lat, lon };
}

/**
 * Extract a numeric camera ID from an Austin Open Data record.
 *
 * Tries well-known field names first, then scans any field whose key
 * contains "camera"/"cam"/"device" + "id".
 *
 * @param {object} record - Flattened camera record.
 * @returns {string} Numeric ID string, or '' if none found.
 */
function extractAustinCameraId(record) {
  const preferredKeys = [
    'camera_id',
    'cameraid',
    'cam_id',
    'device_id',
    'intersection_id',
    'id',
  ];
  for (const key of preferredKeys) {
    const value = record[key];
    if (value == null) continue;
    const asText = String(value).trim();
    if (!asText) continue;
    if (/^\d+$/.test(asText)) return asText;
  }

  for (const [key, value] of Object.entries(record)) {
    if (!/camera|cam|device/.test(key)) continue;
    if (!/id/.test(key)) continue;
    const asText = String(value || '').trim();
    if (!asText) continue;
    if (/^\d+$/.test(asText)) return asText;
  }

  return '';
}

/**
 * Extract a human-readable camera name from an Austin record.
 *
 * @param {object} record - Flattened camera record.
 * @param {string} cameraId - Fallback identifier if no name field found.
 * @returns {string}
 */
function extractAustinName(record, cameraId) {
  const preferredKeys = [
    'camera_name',
    'location_name',
    'intersection_name',
    'location',
    'cross_street',
    'description',
    'name',
  ];
  for (const key of preferredKeys) {
    const value = record[key];
    if (typeof value !== 'string') continue;
    const text = value.trim();
    if (text) return text;
  }
  return `Austin Camera ${cameraId}`;
}

/**
 * Extract camera heading (compass bearing) from an Austin record.
 *
 * Tries explicit numeric heading fields first, then direction-keyword
 * fields, then infers from the camera name/description text.
 *
 * @param {object} record - Flattened camera record.
 * @returns {number} Heading in degrees [0..360), or NaN if unknown.
 */
function extractAustinHeading(record) {
  const direct = toFiniteNumber(record.heading_deg ?? record.heading ?? record.bearing, NaN);
  if (Number.isFinite(direct)) return ((direct % 360) + 360) % 360;

  // Dedicated direction fields: bare cardinal words ("West") are real facings.
  const directionKeys = ['direction', 'travel_direction', 'facing', 'facing_direction'];
  for (const key of directionKeys) {
    const heading = directionToHeading(record[key], true);
    if (Number.isFinite(heading)) return heading;
  }

  // Free-form name/intersection text: only explicit travel forms ("WESTBOUND"/
  // "WB") count — a bare "West" here is a street name ("5TH ST / WEST AVE"), not
  // a facing, and must not promote the camera to a false high-confidence heading.
  const nameProbe = [
    record.camera_name,
    record.location_name,
    record.intersection_name,
    record.location,
    record.cross_street,
    record.description,
    record.name,
  ].filter(Boolean).join(' ');
  const inferred = directionToHeading(nameProbe);
  if (Number.isFinite(inferred)) return inferred;

  return NaN;
}

/**
 * Bounding-box sanity check: is this coordinate plausibly in the Austin metro area?
 *
 * @param {number} lat
 * @param {number} lon
 * @returns {boolean}
 */
function isLikelyAustinCoordinate(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return lat >= 30.02 && lat <= 30.58 && lon >= -98.12 && lon <= -97.40;
}

/**
 * Derive a deterministic fallback heading from a camera ID hash.
 *
 * Produces one of 16 evenly-spaced compass directions (0, 22.5, 45, ...).
 *
 * @param {string} cameraId
 * @returns {number} Heading in degrees [0..360).
 */
function fallbackHeadingFromId(cameraId) {
  return (hashSeed(String(cameraId)) % 16) * 22.5;
}

/**
 * Convert a Socrata rows.json array row into a keyed object using column metadata.
 *
 * @param {Array} row - Array of cell values from the Socrata payload.
 * @param {Array<{fieldName?:string, name?:string}>} columns - Column descriptors.
 * @returns {object} Keyed record with normalized snake_case keys.
 */
function rowArrayToObject(row, columns) {
  const record = {};
  for (let idx = 0; idx < columns.length; idx++) {
    const col = columns[idx];
    const key = normalizeKey(col.fieldName || col.name || `col_${idx}`);
    if (!key) continue;
    record[key] = row[idx];
  }
  return record;
}

/**
 * Haversine great-circle distance between two WGS-84 points.
 *
 * @param {number} lat1 - Latitude of point A (degrees).
 * @param {number} lon1 - Longitude of point A (degrees).
 * @param {number} lat2 - Latitude of point B (degrees).
 * @param {number} lon2 - Longitude of point B (degrees).
 * @returns {number} Distance in kilometers.
 */
function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (value) => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Distance-prioritizes cameras to a cap: keeps the maxCount cameras closest
 * to ANY of the given anchor points (min distance over anchors), tie-broken
 * by original array order. Used by every live source pack (Austin: one
 * downtown anchor; Caltrans: one anchor per major CA metro; TfL: central
 * London) so a cap always keeps the densest, most interesting cores.
 *
 * @param {Array<object>} cameras - Normalized camera source objects.
 * @param {number} maxCount - Cap (<=0 or >= length disables).
 * @param {Array<{lat:number,lon:number}>} anchors - At least one anchor.
 * @returns {Array<object>} Capped, priority-ordered camera list.
 */
function prioritizeSources(cameras, maxCount, anchors) {
  const list = Array.isArray(cameras) ? cameras : [];
  const anchorList = (Array.isArray(anchors) ? anchors : []).filter(
    (a) => Number.isFinite(a?.lat) && Number.isFinite(a?.lon)
  );
  if (!Number.isFinite(maxCount) || maxCount <= 0 || list.length <= maxCount || !anchorList.length) {
    return list;
  }

  const scored = list.map((camera, idx) => {
    const lat = Number(camera?.lat);
    const lon = Number(camera?.lon);
    const distKm = Number.isFinite(lat) && Number.isFinite(lon)
      ? Math.min(...anchorList.map((a) => haversineKm(lat, lon, a.lat, a.lon)))
      : Number.POSITIVE_INFINITY;
    return { camera, idx, distKm };
  });

  scored.sort((a, b) => {
    if (a.distKm !== b.distKm) return a.distKm - b.distKm;
    return a.idx - b.idx;
  });

  return scored.slice(0, maxCount).map((entry) => entry.camera);
}

/**
 * Fetch and parse Austin traffic camera records from the city Open Data portal.
 *
 * Downloads the Socrata rows.json payload, converts each row to a keyed
 * record, extracts camera ID / coords / heading / name, validates against
 * the Austin bounding box, deduplicates by ID, then distance-prioritizes
 * to stay within CCTV_AUSTIN_MAX_SOURCES.
 *
 * @returns {Promise<Array<object>>} Normalized camera source objects.
 */
async function loadAustinSourcesFromOpenData() {
  const endpoint = process.env.CCTV_AUSTIN_ROWS_URL || DEFAULT_AUSTIN_ROWS_URL;
  try {
    const resp = await fetch(endpoint, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CCTV_SOURCE_FETCH_TIMEOUT_MS) });
    if (!resp.ok) {
      console.warn('[CCTV] Austin source download failed:', resp.status);
      return [];
    }
    const payload = await resp.json();
    const columns = Array.isArray(payload?.meta?.view?.columns) ? payload.meta.view.columns : [];
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    if (!columns.length || !rows.length) return [];

    const cameras = [];
    for (const row of rows) {
      if (!Array.isArray(row)) continue;
      const record = rowArrayToObject(row, columns);
      const cameraId = extractAustinCameraId(record);
      if (!cameraId) continue;

      // Only live cameras: the dataset carries DESIRED (planned, not built),
      // REMOVED and VOID rows whose frame URLs never resolve — those cameras
      // would render as permanent Street View / synthetic fallbacks. Tolerate
      // a missing column (keep the row) so a schema change fails open.
      const status = String(record.camera_status || '').trim().toUpperCase();
      if (status && status !== 'TURNED_ON') continue;

      const { lat, lon } = extractAustinCoords(record);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (!isLikelyAustinCoordinate(lat, lon)) continue;

      const extractedHeading = extractAustinHeading(record);
      const hasHeading = Number.isFinite(extractedHeading);
      const headingDeg = hasHeading ? extractedHeading : fallbackHeadingFromId(cameraId);
      cameras.push({
        id: cameraId,
        name: extractAustinName(record, cameraId),
        city: 'Austin',
        cityId: 'austin',
        provider: 'Austin Transportation & Public Works',
        lat,
        lon,
        headingDeg,
        headingConfidence: hasHeading ? 'high' : 'low',
        pitchDeg: hasHeading ? -24 : -18,
        fovDeg: hasHeading ? 56 : 44,
        rangeM: hasHeading ? 210 : 145,
        mountHeightM: hasHeading ? 10 : 8,
        groundElevationM: 150,
        feedType: 'image',
        url: `https://cctv.austinmobility.io/image/${encodeURIComponent(cameraId)}.jpg`,
        snapshotUrl: `https://cctv.austinmobility.io/image/${encodeURIComponent(cameraId)}.jpg`,
        sourceKind: 'austin-open-data',
        license: 'Public city traffic camera frame',
      });
    }

    const unique = Array.from(new Map(cameras.map((camera) => [camera.id, camera])).values());
    const maxRaw = Number(process.env.CCTV_AUSTIN_MAX_SOURCES || DEFAULT_AUSTIN_MAX_SOURCES);
    const maxCount = Number.isFinite(maxRaw) ? Math.max(8, Math.min(300, Math.floor(maxRaw))) : DEFAULT_AUSTIN_MAX_SOURCES;
    const prioritized = prioritizeSources(unique, maxCount, [AUSTIN_DOWNTOWN]);
    if (prioritized.length < unique.length) {
      console.log(`[CCTV] Loaded Austin camera sources: ${unique.length} (using nearest ${prioritized.length})`);
    } else {
      console.log('[CCTV] Loaded Austin camera sources:', prioritized.length);
    }
    return prioritized;
  } catch (error) {
    console.warn('[CCTV] Austin source download error:', error?.message || error);
    return [];
  }
}

/**
 * Fetch Caltrans CCTV cameras for the configured districts (CCTV_CALTRANS_DISTRICTS,
 * comma-separated 1..12; empty string disables the pack). One official JSON feed per
 * district, identical schema statewide; keyless. Only inService cameras with finite
 * coords and a cwwp2.dot.ca.gov https image URL are kept (the image-URL origin check
 * is defense-in-depth: the proxy only ever fetches catalog URLs, and this pins the
 * catalog to the official host). Districts fetch in parallel and fail independently
 * (Promise.allSettled) — one district outage never darkens the others.
 *
 * @returns {Promise<Array<object>>} Normalized camera source objects.
 */
/** Caltrans nedostupný (2026-10-11: 2 128× „fetch failed" v logu) — po úplnom zlyhaní 6 h pauza, jeden riadok v logu. */
let _caltransBackoffUntil = 0;
const CALTRANS_BACKOFF_MS = 6 * 3_600_000;
async function loadCaltransSourcesFromOpenData() {
  if (Date.now() < _caltransBackoffUntil) return [];
  const districtsRaw = process.env.CCTV_CALTRANS_DISTRICTS ?? DEFAULT_CALTRANS_DISTRICTS;
  const districts = String(districtsRaw)
    .split(',')
    .map((token) => Number(token.trim()))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 12);
  if (!districts.length) return [];

  const settled = await Promise.allSettled(
    districts.map(async (district) => {
      const resp = await fetch(CALTRANS_CCTV_URL(district), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CCTV_SOURCE_FETCH_TIMEOUT_MS) });
      if (!resp.ok) throw new Error(`D${district} HTTP ${resp.status}`);
      const payload = await resp.json();
      const rows = Array.isArray(payload?.data) ? payload.data : [];
      return { district, rows };
    })
  );

  const cameras = [];
  if (settled.length && settled.every((r) => r.status !== 'fulfilled')) {
    _caltransBackoffUntil = Date.now() + CALTRANS_BACKOFF_MS;
    console.warn('[CCTV] Caltrans nedostupný (' + (settled[0].reason?.message || settled[0].reason) + ') — ďalší pokus o 6 h');
    return [];
  }
  for (const result of settled) {
    if (result.status !== 'fulfilled') {
      console.warn('[CCTV] Caltrans district fetch failed:', result.reason?.message || result.reason);
      continue;
    }
    const { district, rows } = result.value;
    for (const row of rows) {
      const cctv = row?.cctv;
      if (!cctv || String(cctv.inService).toLowerCase() !== 'true') continue;
      const loc = cctv.location || {};
      const lat = toFiniteNumber(loc.latitude);
      const lon = toFiniteNumber(loc.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const imageUrl = String(cctv.imageData?.static?.currentImageURL || '');
      // Official-host pin (see JSDoc). Also drops records with no still image.
      if (!imageUrl.startsWith('https://cwwp2.dot.ca.gov/')) continue;

      const locationName = String(loc.locationName || '').trim();
      // Leading token of locationName is the stable camera code ("TV102 -- I-580 : …").
      const codeMatch = /^([A-Za-z0-9_-]+)\s*--/.exec(locationName);
      const code = (codeMatch ? codeMatch[1] : `x${cameras.length}`).toLowerCase();
      const cameraId = `ca-d${district}-${code}`;

      // loc.direction is a dedicated field ("West", "South") → allow bare words.
      const heading = directionToHeading(loc.direction, true);
      const hasHeading = Number.isFinite(heading);
      const label = locationName.replace(/^([A-Za-z0-9_-]+)\s*--\s*/, '') || `Caltrans D${district} ${code}`;
      cameras.push({
        id: cameraId,
        name: loc.nearbyPlace ? `${label} (${loc.nearbyPlace})` : label,
        city: String(loc.nearbyPlace || `Caltrans D${district}`),
        cityId: `ca-d${district}`,
        provider: 'Caltrans',
        lat,
        lon,
        headingDeg: hasHeading ? heading : fallbackHeadingFromId(cameraId),
        headingConfidence: hasHeading ? 'high' : 'low',
        // Same two fabricated pose personalities as Austin (design §1a): these are
        // RAW PRIOR starting points; the client's one-shot ground snap + manual
        // calibration own the truth.
        pitchDeg: hasHeading ? -24 : -18,
        fovDeg: hasHeading ? 56 : 44,
        rangeM: hasHeading ? 210 : 145,
        mountHeightM: hasHeading ? 10 : 8,
        // loc.elevation is reported in FEET (verified: D3 maxes at 7427 ft ≈
        // 2264 m for the Sierra passes — as metres that would top Mt Whitney).
        // Convert to metres and clamp to a sane CA-roads range so an occasional
        // garbage upstream value can't fling a camera kilometres up. Prior only:
        // the client one-shot snap corrects it on 3D-tile stacks — but on a
        // no-tileset stack (keyless OSM) the snap misses and this height freezes,
        // so it must be right-ish on its own.
        groundElevationM: (() => {
          const ft = toFiniteNumber(loc.elevation, NaN);
          return Number.isFinite(ft) ? Math.max(-100, Math.min(4000, ft * 0.3048)) : 150;
        })(),
        feedType: 'image',
        url: imageUrl,
        snapshotUrl: imageUrl,
        sourceKind: 'caltrans-open-data',
        license: 'Public Caltrans highway camera frame',
      });
    }
  }

  const maxRaw = Number(process.env.CCTV_CALTRANS_MAX_SOURCES || DEFAULT_CALTRANS_MAX_SOURCES);
  const maxCount = Number.isFinite(maxRaw) ? Math.max(8, Math.min(600, Math.floor(maxRaw))) : DEFAULT_CALTRANS_MAX_SOURCES;
  const prioritized = prioritizeSources(cameras, maxCount, CALTRANS_ANCHORS);
  console.log(`[CCTV] Loaded Caltrans camera sources: ${cameras.length} inService (using nearest ${prioritized.length})`);
  return prioritized;
}

/**
 * Fetch TfL JamCams (London). Keyless: the optional TFL_APP_KEY only raises the
 * list-endpoint rate limit (frames come from TfL's public S3 bucket, which is not
 * rate-limited); the 15-min source cache keeps list hits far below anonymous
 * limits anyway. Only `available === "true"` cameras with finite coords and an
 * image URL on the official bucket are kept. Attribution: "Powered by TfL Open
 * Data" (registered in src/data/dataCredits.js).
 *
 * @returns {Promise<Array<object>>} Normalized camera source objects.
 */
async function loadTflSourcesFromOpenData() {
  try {
    const appKey = String(process.env.TFL_APP_KEY || '').trim();
    const url = appKey ? `${TFL_JAMCAM_URL}?app_key=${encodeURIComponent(appKey)}` : TFL_JAMCAM_URL;
    const resp = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(CCTV_SOURCE_FETCH_TIMEOUT_MS) });
    if (!resp.ok) {
      console.warn('[CCTV] TfL JamCam download failed:', resp.status);
      return [];
    }
    const places = await resp.json();
    if (!Array.isArray(places)) return [];

    const cameras = [];
    for (const place of places) {
      const props = {};
      for (const p of place?.additionalProperties || []) {
        if (p?.key) props[p.key] = p.value;
      }
      if (String(props.available).toLowerCase() !== 'true') continue;
      const lat = toFiniteNumber(place?.lat);
      const lon = toFiniteNumber(place?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const imageUrl = String(props.imageUrl || '');
      if (!imageUrl.startsWith(TFL_IMAGE_ORIGIN)) continue; // official-bucket pin

      // "JamCams_00002.00865" → "tfl-00002.00865" (provider-stable id).
      const rawId = String(place?.id || '').replace(/^JamCams_/, '');
      if (!rawId) continue;
      const cameraId = `tfl-${rawId}`;

      cameras.push({
        id: cameraId,
        name: String(place?.commonName || `JamCam ${rawId}`),
        city: 'London',
        cityId: 'london',
        provider: 'Transport for London',
        lat,
        lon,
        // No heading signal at all in JamCam data → id-hash fallback, low
        // confidence personality (same as headingless Austin cameras).
        headingDeg: fallbackHeadingFromId(cameraId),
        headingConfidence: 'low',
        pitchDeg: -18,
        fovDeg: 44,
        rangeM: 145,
        mountHeightM: 8,
        groundElevationM: 15, // Thames-basin prior; one-shot snap corrects.
        feedType: 'image', // stills-first (product rule); props.videoUrl deliberately unused
        url: imageUrl,
        snapshotUrl: imageUrl,
        sourceKind: 'tfl-open-data',
        license: 'Powered by TfL Open Data',
      });
    }

    const maxRaw = Number(process.env.CCTV_TFL_MAX_SOURCES || DEFAULT_TFL_MAX_SOURCES);
    const maxCount = Number.isFinite(maxRaw) ? Math.max(8, Math.min(600, Math.floor(maxRaw))) : DEFAULT_TFL_MAX_SOURCES;
    const prioritized = prioritizeSources(cameras, maxCount, [LONDON_CENTER]);
    console.log(`[CCTV] Loaded TfL JamCam sources: ${cameras.length} available (using nearest ${prioritized.length})`);
    return prioritized;
  } catch (error) {
    console.warn('[CCTV] TfL JamCam download error:', error?.message || error);
    return [];
  }
}

/**
 * Normalize a raw CCTV source item into a canonical shape with safe defaults.
 *
 * @param {object} item - Raw source from file, env, or Austin Open Data.
 * @returns {object} Normalized source with all expected fields populated.
 */
function normalizeSourceItem(item) {
  return {
    id: String(item.id || '').trim(),
    name: String(item.name || item.id || '').trim(),
    city: String(item.city || ''),
    cityId: String(item.cityId || ''),
    provider: String(item.provider || 'Configured CCTV Source'),
    lat: toFiniteNumber(item.lat),
    lon: toFiniteNumber(item.lon),
    headingDeg: toFiniteNumber(item.headingDeg),
    headingConfidence: String(item.headingConfidence || item.headingSource || '').toLowerCase(),
    pitchDeg: toFiniteNumber(item.pitchDeg),
    fovDeg: toFiniteNumber(item.fovDeg),
    rangeM: toFiniteNumber(item.rangeM),
    mountHeightM: toFiniteNumber(item.mountHeightM),
    groundElevationM: toFiniteNumber(item.groundElevationM),
    feedType: normalizeFeedType(item.feedType || item.type || ''),
    url: typeof item.url === 'string' ? item.url : '',
    snapshotUrl: typeof item.snapshotUrl === 'string' ? item.snapshotUrl : '',
    license: String(item.license || item.licenseNote || ''),
    sourceKind: String(item.sourceKind || item.kind || 'configured'),
    // Optional CAL badge input (cctv-v2 design §3b/§9.2, additive-only per the
    // global constraints — nothing else in this file changes): hand-authored
    // file/env catalog entries may declare poseSource:'curated' so the panel
    // badge can distinguish them from raw automated priors (e.g. Austin Open
    // Data, which never sets this field). Passed through as-is to the client.
    poseSource: item.poseSource === 'curated' ? 'curated' : undefined,
  };
}

/**
 * Assemble and cache the merged CCTV source list.
 *
 * Merges sources from three origins (Austin Open Data, local file,
 * env variable), deduplicates by ID, applies the global max cap, and
 * caches for CCTV_SOURCE_CACHE_MS.
 *
 * @returns {Promise<Array<object>>} Deduplicated, capped source list.
 */
async function getCctvSources() {
  const now = Date.now();
  if (_cctvSourceCache.length && now - _cctvSourceCacheAt <= CCTV_SOURCE_CACHE_MS) {
    return _cctvSourceCache;
  }
  // Single-flight: a burst of requests arriving past the TTL shares ONE refresh
  // instead of each launching the full multi-provider refetch. The `.finally`
  // clears the ref so the next post-TTL cycle starts fresh.
  if (_cctvSourceInflight) return _cctvSourceInflight;
  _cctvSourceInflight = refreshCctvSources().finally(() => { _cctvSourceInflight = null; });
  return _cctvSourceInflight;
}

/**
 * Assemble and cache the merged CCTV source list from file/env + live packs.
 * Always resolves (loaders self-catch to []); on a fully-empty refresh with a
 * good prior catalog it serves stale rather than blanking the CCTV layer.
 *
 * @returns {Promise<Array<object>>} Deduplicated, capped source list.
 */
async function refreshCctvSources() {
  const fromFile = loadSourcesFromFile();
  const fromEnv = loadSourcesFromEnv();

  const forceAustin = String(process.env.CCTV_FORCE_AUSTIN || '').trim() === '1';
  const preferAustin = String(process.env.CCTV_PREFER_AUSTIN || '1').trim() !== '0';
  // Live open-data packs (Austin + Caltrans + TfL) load unless a file/env pack
  // is configured and live packs aren't forced — same gate that governed the
  // Austin-only fetch, now governing all three. Each pack fails independently.
  const needsLiveSources = forceAustin || ((fromFile.length + fromEnv.length) === 0 && preferAustin);
  const tflEnabled = String(process.env.CCTV_TFL_ENABLED || '1').trim() !== '0';

  let fromAustin = [];
  let fromCaltrans = [];
  let fromTfl = [];
  if (needsLiveSources) {
    const [austinResult, caltransResult, tflResult] = await Promise.allSettled([
      loadAustinSourcesFromOpenData(),
      loadCaltransSourcesFromOpenData(),
      tflEnabled ? loadTflSourcesFromOpenData() : Promise.resolve([]),
    ]);
    fromAustin = austinResult.status === 'fulfilled' ? austinResult.value : [];
    fromCaltrans = caltransResult.status === 'fulfilled' ? caltransResult.value : [];
    fromTfl = tflResult.status === 'fulfilled' ? tflResult.value : [];
  }
  // Live sources first so file/env overrides win on duplicate IDs (Map last-write).
  const merged = [...fromAustin, ...fromCaltrans, ...fromTfl, ...fromFile, ...fromEnv];

  // Deduplicate by camera ID (last-write wins because of Map.set)
  const byId = new Map();
  for (const item of merged) {
    if (!item || typeof item !== 'object') continue;
    const normalized = normalizeSourceItem(item);
    if (!normalized.id) continue;
    byId.set(normalized.id, normalized);
  }

  const mergedSources = Array.from(byId.values());
  const maxRaw = Number(process.env.CCTV_MAX_SOURCES || DEFAULT_CCTV_MAX_SOURCES);
  const maxCount = Number.isFinite(maxRaw) ? Math.max(8, Math.min(1200, Math.floor(maxRaw))) : DEFAULT_CCTV_MAX_SOURCES;
  if (mergedSources.length > maxCount) {
    console.warn(`[CCTV] source catalog ${mergedSources.length} exceeds cap ${maxCount}; keeping the first ${maxCount} (raise CCTV_MAX_SOURCES or lower a per-pack cap to change which).`);
  }
  const capped = mergedSources.length > maxCount ? mergedSources.slice(0, maxCount) : mergedSources;
  if (capped.length > 0 || _cctvSourceCache.length === 0) {
    _cctvSourceCache = capped;
  } else {
    // Every source came back empty (all live packs timed out / upstream outage)
    // but a good catalog is already cached — serve it stale rather than blanking
    // every CCTV route. Advancing the timestamp waits one TTL before retrying,
    // which (with single-flight) bounds load on a persistently-down upstream.
    console.warn(`[CCTV] source refresh returned empty; serving ${_cctvSourceCache.length} stale cameras`);
  }
  _cctvSourceCacheAt = Date.now();
  return _cctvSourceCache;
}

/**
 * Generate a synthetic SVG billboard image for a CCTV camera placeholder.
 *
 * Produces a 960x540 SVG with a deterministic gradient (hue derived from
 * camera ID hash), scanline overlay, HUD-style grid, and text labels
 * showing camera name, city, ID, status, and current timestamp. Used
 * when no upstream image or Street View fallback is available.
 *
 * @param {object} opts
 * @param {string} opts.cameraId
 * @param {string} opts.label
 * @param {string} [opts.city]
 * @param {string} [opts.status]
 * @returns {string} SVG markup string.
 */
function buildSyntheticCctvSvg({ cameraId, label, city, status }) {
  const seed = hashSeed(`${cameraId}:${label}:${city}`);
  const hue = seed % 360;
  const hue2 = (hue + 46) % 360;
  const now = new Date();
  const ts = now.toISOString().replace('T', ' ').replace('Z', 'Z').slice(0, 20);
  const safeLabel = escapeXml(label);
  const safeCity = escapeXml(city || 'GLOBAL GRID');
  const safeId = escapeXml(cameraId);
  const safeStatus = escapeXml(status || 'SYNTHETIC');

  return `
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue}, 35%, 10%)" />
      <stop offset="60%" stop-color="hsl(${hue2}, 42%, 6%)" />
      <stop offset="100%" stop-color="#020509" />
    </linearGradient>
    <radialGradient id="flare" cx="0.22" cy="0.24" r="0.78">
      <stop offset="0%" stop-color="hsla(${hue2}, 100%, 65%, 0.35)" />
      <stop offset="100%" stop-color="hsla(${hue2}, 100%, 40%, 0)" />
    </radialGradient>
    <pattern id="scan" width="8" height="8" patternUnits="userSpaceOnUse">
      <rect width="8" height="8" fill="transparent" />
      <rect y="0" width="8" height="1" fill="rgba(255,255,255,0.08)" />
      <rect y="4" width="8" height="1" fill="rgba(255,255,255,0.05)" />
    </pattern>
  </defs>
  <rect width="960" height="540" fill="url(#bg)" />
  <rect width="960" height="540" fill="url(#flare)" />
  <rect width="960" height="540" fill="url(#scan)" />
  <g stroke="rgba(123,233,255,0.25)" stroke-width="1" fill="none">
    <path d="M60 460 Q300 300 520 420 T900 320" />
    <path d="M100 160 Q340 40 620 130 T920 90" />
    <path d="M20 280 Q220 230 390 270 T760 250" />
  </g>
  <g fill="none" stroke="rgba(180,248,255,0.2)" stroke-width="1">
    <rect x="70" y="80" width="820" height="380" rx="8" />
    <line x1="70" y1="270" x2="890" y2="270" />
    <line x1="480" y1="80" x2="480" y2="460" />
  </g>
  <g fill="#9cefff" font-family="JetBrains Mono, monospace" text-transform="uppercase">
    <text x="74" y="54" font-size="16" letter-spacing="2">CCTV FEED PLACEHOLDER</text>
    <text x="74" y="512" font-size="14" letter-spacing="1.5">${safeLabel} · ${safeCity}</text>
    <text x="646" y="512" font-size="13" letter-spacing="1.2">${safeId}</text>
    <text x="704" y="54" font-size="15" letter-spacing="2">${escapeXml(ts)}</text>
    <text x="74" y="486" font-size="13" letter-spacing="1.3">${safeStatus}</text>
  </g>
</svg>`.trim();
}

/**
 * Coerce a fetch() response body to a Node.js Readable stream.
 *
 * Handles both Node-native streams (.pipe) and web ReadableStreams (.getReader).
 *
 * @param {ReadableStream|NodeJS.ReadableStream|null} body
 * @returns {import('stream').Readable|null}
 */
function toReadable(body) {
  if (!body) return null;
  if (typeof body.pipe === 'function') return body;
  if (typeof body.getReader === 'function') {
    return Readable.fromWeb(body);
  }
  return null;
}

/**
 * Pipe an upstream fetch Response (image or video) to the client HTTP response.
 *
 * Forwards Content-Type, Content-Length, Content-Range, Accept-Ranges, and
 * Cache-Control headers from the upstream. Falls back to buffered arrayBuffer
 * if the body is not streamable.
 *
 * @param {import('http').ServerResponse} res
 * @param {Response} upstream - fetch() Response object.
 * @param {object} [opts]
 * @param {string} [opts.sourceHeader='upstream'] - Value for X-CCTV-Source header.
 */
/**
 * Read a fetch Response body as text while enforcing a hard byte cap during
 * the read — so a malicious or buggy upstream that streams an unbounded body
 * (no/oversized Content-Length, chunked) can't OOM the proxy. Returns
 * { tooLarge, text }. Cancels the stream as soon as the cap is crossed.
 * @param {Response} upstream - fetch() response.
 * @param {number} maxBytes - hard ceiling on decoded bytes.
 * @returns {Promise<{tooLarge: boolean, text: string}>}
 */
async function readCappedResponseText(upstream, maxBytes) {
  const declared = Number(upstream.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    try { await upstream.body?.cancel(); } catch { /* no-op */ }
    return { tooLarge: true, text: '' };
  }
  if (!upstream.body || typeof upstream.body[Symbol.asyncIterator] !== 'function') {
    const text = await upstream.text();
    return text.length > maxBytes ? { tooLarge: true, text: '' } : { tooLarge: false, text };
  }
  const decoder = new TextDecoder();
  let text = '';
  let total = 0;
  for await (const chunk of upstream.body) {
    total += chunk.length;
    if (total > maxBytes) {
      try { await upstream.body.cancel(); } catch { /* no-op */ }
      return { tooLarge: true, text: '' };
    }
    text += decoder.decode(chunk, { stream: true });
  }
  text += decoder.decode();
  return { tooLarge: false, text };
}

async function proxyMediaResponse(res, upstream, { sourceHeader = 'upstream' } = {}) {
  const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
  const cacheControl = upstream.headers.get('cache-control') || 'no-store';
  const contentLength = upstream.headers.get('content-length');
  const contentRange = upstream.headers.get('content-range');
  const acceptRanges = upstream.headers.get('accept-ranges');
  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-CCTV-Source': sourceHeader,
  };
  if (contentLength) headers['Content-Length'] = contentLength;
  if (contentRange) headers['Content-Range'] = contentRange;
  if (acceptRanges) headers['Accept-Ranges'] = acceptRanges;

  // Cheap defense: reject an upstream that DECLARES an oversized fixed body.
  // Live MJPEG/HLS streams are unbounded by design and send no content-length,
  // so they pipe normally (piping streams to the client, never buffering).
  const MEDIA_DECLARED_CAP_BYTES = 64 * 1024 * 1024;
  if (Number.isFinite(Number(contentLength)) && Number(contentLength) > MEDIA_DECLARED_CAP_BYTES) {
    res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'Upstream media exceeds size cap' }));
    try { await upstream.body?.cancel(); } catch { /* no-op */ }
    return;
  }

  res.writeHead(upstream.status, headers);

  const stream = toReadable(upstream.body);
  if (!stream) {
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.end(buf);
    return;
  }

  stream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  stream.pipe(res);
}

/**
 * Fetch one upstream CCTV image within the frame-refresh budget.
 *
 * A timeout is treated like every other upstream miss so the caller can
 * continue through the Street View and synthetic fallback chain. `fetchImpl`
 * and `timeoutMs` are injectable only to keep the timeout contract unit-testable.
 *
 * @param {string} url - Server-registered upstream image URL.
 * @param {object} [options]
 * @param {typeof fetch} [options.fetchImpl=fetch] - Fetch implementation.
 * @param {number} [options.timeoutMs=CCTV_FRAME_FETCH_TIMEOUT_MS] - Abort timeout.
 * @returns {Promise<{ok:true,body:Buffer,contentType:string}|null>}
 */
export async function fetchCctvImageFromUpstream(url, {
  fetchImpl = fetch,
  timeoutMs = CCTV_FRAME_FETCH_TIMEOUT_MS,
} = {}) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException('CCTV upstream frame fetch timed out', 'TimeoutError'));
  }, timeoutMs);
  try {
    const upstream = await fetchImpl(url, {
      headers: { 'User-Agent': 'gods-eye-view-cctv-proxy/1.0' },
      signal: controller.signal,
    });
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !contentType.startsWith('image/')) return null;
    return {
      ok: true,
      body: Buffer.from(await upstream.arrayBuffer()),
      contentType,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Vite plugin: CCTV camera proxy with source registry, frame/media serving,
 * fallback chain (upstream -> Street View -> synthetic SVG), and health tracking.
 *
 * Endpoints:
 *   GET /api/cctv/sources        — list all registered camera sources
 *   GET /api/cctv/health         — per-camera health/status report
 *   GET /api/cctv/stream/:id     — stream info (feedType, URLs) for a camera
 *   GET /api/cctv/media/:id      — proxy live video/image media from upstream
 *   GET /api/cctv/frame/:id      — single frame with fallback chain
 *
 * @returns {import('vite').Plugin}
 */
function cctvProxy() {
  /** @type {Map<string,{id:string,status:string,sourceKind:string,label:string,message:string,updatedAt:number}>} */
  const health = new Map();
  /** Cap on health map entries to prevent unbounded growth. Sized to cover the
   * full served catalog (CCTV_MAX_SOURCES hard-bounds at 1200) so health/status
   * observability isn't silently evicted for a default 800-camera catalog. */
  const HEALTH_MAX_ENTRIES = 1200;

  /** Update the health entry for a camera, evicting the oldest entry if at capacity. */
  const setHealth = (cameraId, patch) => {
    // Evict oldest entries if the health map grows beyond the cap
    if (!health.has(cameraId) && health.size >= HEALTH_MAX_ENTRIES) {
      const oldest = health.keys().next().value;
      health.delete(oldest);
    }
    const prev = health.get(cameraId) || {};
    health.set(cameraId, {
      id: cameraId,
      status: patch.status || prev.status || 'unknown',
      sourceKind: patch.sourceKind || prev.sourceKind || 'unknown',
      label: patch.label || prev.label || '',
      message: patch.message || prev.message || '',
      updatedAt: Date.now(),
    });
  };

  /** Snapshot all camera health entries as an array. */
  const listHealth = () => Array.from(health.values());

  /** Build a JSON payload describing stream info (feedType, URLs) for a camera. */
  const buildStreamPayload = (source, cameraId) => {
    const feedType = normalizeFeedType(source?.feedType || 'image');
    return {
      id: cameraId,
      feedType,
      mediaUrl: isVideoFeedType(feedType)
        ? `/api/cctv/media/${encodeURIComponent(cameraId)}`
        : null,
      frameUrl: `/api/cctv/frame/${encodeURIComponent(cameraId)}`,
      provider: source?.provider || '',
      sourceKind: source?.sourceKind || (source?.url ? 'configured' : 'fallback'),
    };
  };

  /** Fetch a Google Street View static image as a fallback frame. Requires GOOGLE_MAPS_API_KEY. */
  const streetViewFallback = async ({ lat, lon, heading, fov, pitch }) => {
    const streetViewKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!streetViewKey || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    try {
      const sv = new URL('https://maps.googleapis.com/maps/api/streetview');
      sv.searchParams.set('size', '960x540');
      sv.searchParams.set('location', `${lat},${lon}`);
      sv.searchParams.set('heading', String(Number.isFinite(heading) ? heading : 0));
      sv.searchParams.set('fov', String(Number.isFinite(fov) ? Math.max(20, Math.min(120, fov)) : 80));
      sv.searchParams.set('pitch', String(Number.isFinite(pitch) ? Math.max(-40, Math.min(20, pitch)) : 0));
      sv.searchParams.set('source', 'outdoor');
      sv.searchParams.set('return_error_code', 'true');
      sv.searchParams.set('key', streetViewKey);

      const svResp = await fetch(sv.toString(), {
        headers: { 'User-Agent': 'gods-eye-view-cctv-proxy/1.0' },
        signal: AbortSignal.timeout(CCTV_FRAME_FETCH_TIMEOUT_MS),
      });
      const svType = svResp.headers.get('content-type') || '';
      if (!svResp.ok || !svType.startsWith('image/')) return null;

      return {
        ok: true,
        body: Buffer.from(await svResp.arrayBuffer()),
        contentType: svType,
      };
    } catch {
      return null;
    }
  };

  return {
    name: 'cctv-proxy',
    configureServer(server) {
      server.middlewares.use('/api/cctv', async (req, res) => {
        try {
          const sources = await getCctvSources();
          const sourceById = new Map(sources.map((source) => [source.id, source]));
          const url = new URL(req.url || '/', 'http://localhost');

          if (url.pathname === '/sources') {
            const body = {
              sources: sources.map((source) => ({
                id: source.id,
                name: source.name,
                city: source.city,
                cityId: source.cityId,
                provider: source.provider,
                lat: source.lat,
                lon: source.lon,
                headingDeg: source.headingDeg,
                headingConfidence: source.headingConfidence || '',
                pitchDeg: source.pitchDeg,
                fovDeg: source.fovDeg,
                rangeM: source.rangeM,
                mountHeightM: source.mountHeightM,
                groundElevationM: source.groundElevationM,
                feedType: normalizeFeedType(source.feedType),
                sourceKind: source.sourceKind || (source.url ? 'configured' : 'fallback'),
                poseSource: source.poseSource,
                license: source.license,
              })),
            };
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(body));
            return;
          }

          if (url.pathname === '/health') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify({ cameras: listHealth() }));
            return;
          }

          if (url.pathname.startsWith('/stream/')) {
            const cameraId = decodeURIComponent(url.pathname.replace('/stream/', '').trim()) || 'camera';
            const source = sourceById.get(cameraId);
            const payload = buildStreamPayload(source, cameraId);
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
            res.end(JSON.stringify(payload));
            return;
          }

          if (url.pathname.startsWith('/media/')) {
            const cameraId = decodeURIComponent(url.pathname.replace('/media/', '').trim()) || 'camera';
            const source = sourceById.get(cameraId);
            const mediaUrl = source?.url || '';
            const feedType = normalizeFeedType(source?.feedType || 'image');

            if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
              setHealth(cameraId, {
                status: 'degraded',
                sourceKind: 'fallback',
                label: source?.provider || 'No upstream URL',
                message: 'No stream URL configured',
              });
              res.writeHead(404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ error: 'No media URL configured for this camera' }));
              return;
            }

            try {
              const upstreamHeaders = { 'User-Agent': 'gods-eye-view-cctv-proxy/1.0' };
              const requestRange = req.headers?.range;
              if (requestRange) upstreamHeaders.Range = requestRange;
              const upstream = await fetch(mediaUrl, {
                headers: upstreamHeaders,
              });
              const contentType = upstream.headers.get('content-type') || '';
              if (!upstream.ok) {
                setHealth(cameraId, {
                  status: 'degraded',
                  sourceKind: 'upstream',
                  label: source?.provider || 'Configured source',
                  message: `Upstream HTTP ${upstream.status}`,
                });
                res.writeHead(upstream.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
                res.end(JSON.stringify({ error: `Upstream returned ${upstream.status}` }));
                return;
              }

              if (isVideoFeedType(feedType) && !(contentType.startsWith('video/') || contentType.includes('mpegurl'))) {
                setHealth(cameraId, {
                  status: 'degraded',
                  sourceKind: 'upstream',
                  label: source?.provider || 'Configured source',
                  message: `Unexpected media type ${contentType || 'unknown'}`,
                });
              } else {
                setHealth(cameraId, {
                  status: 'ok',
                  sourceKind: isVideoFeedType(feedType) ? 'live' : 'snapshot',
                  label: source?.provider || 'Configured source',
                  message: isVideoFeedType(feedType) ? 'Live stream connected' : 'Snapshot feed connected',
                });
              }

              await proxyMediaResponse(res, upstream, {
                sourceHeader: isVideoFeedType(feedType) ? 'live-media' : 'upstream-image',
              });
              return;
            } catch (error) {
              setHealth(cameraId, {
                status: 'degraded',
                sourceKind: 'upstream',
                label: source?.provider || 'Configured source',
                message: error?.message || 'Media fetch failed',
              });
              res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
              res.end(JSON.stringify({ error: 'Media proxy failed' }));
              return;
            }
          }

          if (!url.pathname.startsWith('/frame/')) {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'not found' }));
            return;
          }

          const cameraId = decodeURIComponent(url.pathname.replace('/frame/', '').trim()) || 'camera';
          const source = sourceById.get(cameraId);
          const label = url.searchParams.get('label') || source?.name || cameraId;
          const city = url.searchParams.get('city') || source?.city || '';
          const lat = Number(url.searchParams.get('lat') || source?.lat);
          const lon = Number(url.searchParams.get('lon') || source?.lon);
          const heading = Number(url.searchParams.get('heading') || source?.headingDeg);
          const fov = Number(url.searchParams.get('fov') || source?.fovDeg);
          const pitch = Number(url.searchParams.get('pitch') || source?.pitchDeg);

          // Only use server-registered upstream URLs — never accept client-supplied URLs
          // (prevents SSRF via ?upstream= query parameter)
          const upstreamCandidate =
            source?.snapshotUrl
            || (!isVideoFeedType(normalizeFeedType(source?.feedType)) ? source?.url : '');

          const upstreamImage = await fetchCctvImageFromUpstream(upstreamCandidate);
          if (upstreamImage?.ok) {
            setHealth(cameraId, {
              status: 'ok',
              sourceKind: 'snapshot',
              label: source?.provider || 'Configured source',
              message: 'Upstream snapshot active',
            });
            res.writeHead(200, {
              'Content-Type': upstreamImage.contentType,
              'Cache-Control': 'no-store',
              'X-CCTV-Source': 'upstream-image',
            });
            res.end(upstreamImage.body);
            return;
          }

          const sv = await streetViewFallback({ lat, lon, heading, fov, pitch });
          if (sv?.ok) {
            setHealth(cameraId, {
              status: 'degraded',
              sourceKind: 'streetview',
              label: 'Google Street View',
              message: 'Fallback Street View frame',
            });
            res.writeHead(200, {
              'Content-Type': sv.contentType,
              'Cache-Control': 'no-store',
              'X-CCTV-Source': 'streetview',
            });
            res.end(sv.body);
            return;
          }

          const svg = buildSyntheticCctvSvg({
            cameraId,
            label,
            city,
            status: source?.url ? 'UPSTREAM UNAVAILABLE' : 'NO UPSTREAM CONFIGURED',
          });

          setHealth(cameraId, {
            status: 'degraded',
            sourceKind: 'synthetic',
            label: source?.provider || 'Synthetic fallback',
            message: source?.url ? 'Upstream unavailable' : 'No source configured',
          });

          res.writeHead(200, {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'no-store',
            'X-CCTV-Source': 'synthetic',
          });
          res.end(svg);
        } catch (error) {
          console.error('[CCTV Proxy]', error?.message || String(error));
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'CCTV proxy error' }));
        }
      });
    },
  };
}

/**
 * Vite plugin: adsb.lol military aircraft proxy with 12 s response cache.
 *
 * Proxies GET /api/adsblol/mil to https://api.adsb.lol/v2/mil. On upstream
 * failure, serves a stale cached response if one exists.
 *
 * @returns {import('vite').Plugin}
 */
/**
 * Jednotné hľadanie lietadla (2026-10-04): GET /api/aircraft-search?q= — celosvetovo cez adsb.lol
 * (typ, registrácia, volací znak, hex). Fronta, cache a pauza po 429 sú v aircraftSearchService.js.
 * @returns {import('vite').Plugin}
 */
/**
 * Hľadanie miesta zadarmo (2026-10-05): GET /api/geocode?q= cez Nominatim (OpenStreetMap), keď
 * Google Geocoding nie je zapnuté alebo nič nenájde. Fronta a cache v geocodeService.js.
 * @returns {import('vite').Plugin}
 */
function geocodePlugin() {
  const service = createGeocodeService({ schedule: scheduleNominatim });
  return {
    name: 'oko-geocode',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void service.middleware(req, res, next); });
    },
  };
}

function aircraftSearchPlugin() {
  const service = createAircraftSearchService();
  return {
    name: 'oko-aircraft-search',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { void service.middleware(req, res, next); });
    },
  };
}

/** Stav feedu vojenských letov pre /api/history/status (nastaví plugin). */
let _milFeedStatus = () => null;

/**
 * Vojenské lety (2026-10-23): adsb.fi hlavný zdroj v minútovom takte, adsb.lol záloha z denného rozpočtu
 * (500/IP, src/data/adsbLolBudget.js); cache 60 s, pri výpadku posledný známy stav s X-ADS-B-Cache: STALE
 * a vekom namiesto prázdneho 429 (src/data/militaryFeedService.js).
 */
function adsbLolProxy() {
  const feed = createMilitaryFeedService();
  _milFeedStatus = () => feed.status();
  return {
    name: 'adsblol-proxy',
    configureServer(server) {
      server.middlewares.use('/api/adsblol/mil', (req, res) => { void feed.middleware(req, res); });
    },
  };
}

/**
 * Vite plugin: AISStream live vessel cache.
 *
 * AISStream does not support browser CORS and requires a private API key, so
 * the Vite server keeps one backend websocket open and exposes a same-origin
 * JSON snapshot to the Cesium layer.
 */
/** Server TTL jednej METAR stanice; report sa mení ~hodinovo. */
export const METAR_PROXY_CACHE_TTL_MS = 5 * 60_000;

/**
 * METAR station validator: exactly one 4-char A-Z0-9 code (uppercased).
 * Anything else — lists, paths, injection attempts — resolves to null.
 * @param {*} value Raw ?ids= query value.
 * @returns {string|null}
 */
export function validMetarStation(value) {
  const text = String(value ?? '').trim().toUpperCase();
  return /^[A-Z0-9]{4}$/.test(text) ? text : null;
}

/** Server TTL jedného vyhľadania živej kamery letiska (6 h) — výsledok search.list sa mení zriedka. */
export const YOUTUBE_LIVE_CACHE_TTL_MS = 6 * 3600_000;
/** Neúspešné vyhľadanie (nič živé) sa neopakuje skôr než po 30 min. */
export const YOUTUBE_LIVE_NEGATIVE_TTL_MS = 30 * 60_000;
/** Denný strop search.list volaní: 80 × 100 jednotiek = 8 000 z bezplatných 10 000/deň. */
export const YOUTUBE_LIVE_DAILY_SEARCH_CAP = 80;

/**
 * Validátor dopytu kamery: krátky text (≤ 120 znakov) z písmen, číslic a bežnej
 * interpunkcie názvov letísk. Čokoľvek iné → null (nič sa neposiela ďalej).
 * @param {*} value Surová hodnota ?q=.
 * @returns {string|null}
 */
export function validCameraQuery(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 120) return null;
  return /^[\p{L}\p{N} .'’\-/&()]+$/u.test(text) ? text : null;
}

/**
 * Vite plugin: YouTube Data API v3 proxy pre živé kamery letísk
 * (`/api/youtube-live?q=Vienna airport VIE live`).
 *
 * Kľúč `YOUTUBE_API_KEY` ostáva na serveri (bez neho 503 {error:'no_key'} a
 * karta mlčí). Jedno `search.list` s `eventType=live` stojí 100 jednotiek z
 * bezplatných 10 000/deň, preto: 6 h cache na dopyt, 30 min pre prázdny
 * výsledok, zlúčené súbežné dopyty, denný strop 80 vyhľadaní (potom 429
 * {error:'quota'} alebo STALE z cache) a do klienta ide len orezaný snippet —
 * nikdy surová odpoveď ani kľúč. Klient sa pýta len po VÝBERE letiska bez
 * kurátorovanej kamery, nikdy pre ambientné popisy.
 * @returns {import('vite').Plugin}
 */
function youtubeLiveProxy() {
  /** @type {Map<string, {body:string, at:number, negative:boolean}>} */
  const cache = new Map();
  const inFlight = new Map();
  let dayKey = ''; let searchesToday = 0;
  function install(middlewares) {
    middlewares.use('/api/youtube-live', async (req, res) => {
      const send = (status, body, cacheStatus) => {
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-YouTube-Live-Cache': cacheStatus,
        });
        res.end(body);
      };
      try {
        const incoming = new URL(req.url || '', 'http://localhost');
        const q = validCameraQuery(incoming.searchParams.get('q'));
        if (!q) { send(400, JSON.stringify({ error: 'q required (letters/digits, max 120 chars)' }), 'INVALID'); return; }
        const apiKey = process.env.YOUTUBE_API_KEY;
        if (!apiKey) { send(503, JSON.stringify({ error: 'no_key' }), 'NONE'); return; }
        const now = Date.now();
        const cacheKey = q.toLowerCase();
        const entry = cache.get(cacheKey);
        if (entry && now - entry.at < (entry.negative ? YOUTUBE_LIVE_NEGATIVE_TTL_MS : YOUTUBE_LIVE_CACHE_TTL_MS)) {
          send(200, entry.body, 'HIT'); return;
        }
        const today = new Date().toISOString().slice(0, 10);
        if (today !== dayKey) { dayKey = today; searchesToday = 0; }
        if (searchesToday >= YOUTUBE_LIVE_DAILY_SEARCH_CAP) {
          if (entry) send(200, entry.body, 'STALE');
          else send(429, JSON.stringify({ error: 'quota', searchesToday, cap: YOUTUBE_LIVE_DAILY_SEARCH_CAP }), 'QUOTA');
          return;
        }
        const request = coalesceProxyRequest(inFlight, cacheKey, async () => {
          searchesToday++;
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10_000);
          try {
            const url = 'https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&eventType=live&maxResults=6&safeSearch=strict'
              + `&q=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;
            const upstream = await fetch(url, {
              headers: { Accept: 'application/json', 'User-Agent': 'oko-youtube-live-proxy/1.0' },
              signal: controller.signal,
            });
            if (!upstream.ok) throw new Error(`upstream HTTP ${upstream.status}`);
            const payload = await readResponseJsonCapped(upstream, 256 * 1024);
            // Do klienta len to, čo karta potrebuje (id + orezaný snippet) — nikdy
            // surová odpoveď, nikdy kľúč.
            const items = (Array.isArray(payload?.items) ? payload.items : []).map((i) => ({
              id: { videoId: i?.id?.videoId },
              snippet: {
                title: i?.snippet?.title, description: String(i?.snippet?.description || '').slice(0, 300),
                channelTitle: i?.snippet?.channelTitle, channelId: i?.snippet?.channelId,
                liveBroadcastContent: i?.snippet?.liveBroadcastContent,
              },
            }));
            const record = { body: JSON.stringify({ items }), at: Date.now(), negative: items.length === 0 };
            cache.set(cacheKey, record);
            while (cache.size > 500) cache.delete(cache.keys().next().value);
            return record;
          } finally {
            clearTimeout(timeoutId);
          }
        });
        try {
          const record = await request.promise;
          send(200, record.body, request.shared ? 'INFLIGHT' : 'MISS');
        } catch (error) {
          if (!request.shared && error?.name !== 'AbortError') console.warn('[YouTube Live Proxy]', error?.message || error);
          if (entry) send(200, entry.body, 'STALE');
          else send(502, JSON.stringify({ error: 'youtube upstream failed' }), 'NONE');
        }
      } catch {
        send(500, JSON.stringify({ error: 'youtube live proxy error' }), 'ERROR');
      }
    });
  }
  return {
    name: 'oko-youtube-live-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Vite plugin: aviationweather.gov METAR proxy (`/api/metar?ids=LZIB`).
 *
 * US-government public-domain data, no key. Their stated limit is a SHARED
 * 100 requests/min for the whole service, so the proxy is deliberately
 * narrow: one station per request, 5 min cache, coalesced misses,
 * serve-stale on upstream failure. The client only ever asks on airport
 * SELECTION — never for the ambient label cohort.
 * @returns {import('vite').Plugin}
 */
function metarProxy() {
  /** @type {Map<string, {body:string, at:number}>} */
  const cache = new Map();
  const inFlight = new Map();
  function install(middlewares) {
    middlewares.use('/api/metar', async (req, res) => {
      const send = (status, body, cacheStatus) => {
        res.writeHead(status, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Metar-Cache': cacheStatus,
        });
        res.end(body);
      };
      try {
        const incoming = new URL(req.url || '', 'http://localhost');
        const station = validMetarStation(incoming.searchParams.get('ids'));
        if (!station) {
          send(400, JSON.stringify({ error: 'ids must be one 4-char station code' }), 'INVALID');
          return;
        }
        const now = Date.now();
        const entry = cache.get(station);
        if (entry && now - entry.at < METAR_PROXY_CACHE_TTL_MS) {
          send(200, entry.body, 'HIT');
          return;
        }
        const request = coalesceProxyRequest(inFlight, station, async () => {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10_000);
          try {
            // `taf=true` pridá k TOMU ISTÉMU záznamu pole `rawTaf` — žiadny
            // druhý request, žiadny druhý cache kľúč, žiadna zmena záťaže na
            // zdieľaný 100 req/min limit. Letisko bez TAF kľúč jednoducho
            // nemá (nie null, nie chyba).
            const upstream = await fetch(
              `https://aviationweather.gov/api/data/metar?ids=${station}&format=json&taf=true`,
              {
                headers: { Accept: 'application/json', 'User-Agent': 'oko-metar-proxy/1.0' },
                signal: controller.signal,
              },
            );
            if (!upstream.ok) throw new Error(`upstream HTTP ${upstream.status}`);
            const payload = await readResponseJsonCapped(upstream, 512 * 1024);
            const record = { body: JSON.stringify(payload), at: Date.now() };
            cache.set(station, record);
            while (cache.size > 500) cache.delete(cache.keys().next().value);
            return record;
          } finally {
            clearTimeout(timeoutId);
          }
        });
        try {
          const record = await request.promise;
          send(200, record.body, request.shared ? 'INFLIGHT' : 'MISS');
        } catch (error) {
          if (!request.shared && error?.name !== 'AbortError') {
            console.warn('[METAR Proxy]', error?.message || error);
          }
          if (entry) send(200, entry.body, 'STALE');
          else send(502, JSON.stringify({ error: 'metar upstream failed' }), 'NONE');
        }
      } catch (error) {
        send(500, JSON.stringify({ error: 'metar proxy error' }), 'ERROR');
      }
    });
  }
  return {
    name: 'metar-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function aisLiveProxy() {
  function install(middlewares) {
    middlewares.use('/api/ais-live', async (req, res) => {
      try {
        ensureAisStreamConnection();
        const incoming = new URL(req.url || '', 'http://localhost');

        // Track sub-route MUST be handled before the rows snapshot — this
        // mount prefix-matches every subpath, so without this branch
        // /api/ais-live/track would be silently answered with vessel rows.
        // Lodné trasy /contact, /health, /history (+ návštevník pre takt zdrojov navyše) — shipServer.
        if (await shipServer().handleRoute(req, res, incoming)) return;
        if (incoming.pathname === '/track' || incoming.pathname.startsWith('/track/')) {
          const mmsi = String(incoming.searchParams.get('mmsi') || '').trim();
          res.statusCode = /^\d{5,10}$/.test(mmsi) ? 200 : 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          if (res.statusCode !== 200) {
            res.end(JSON.stringify({ error: 'mmsi query param required', samples: [] }));
            return;
          }
          res.end(JSON.stringify({
            mmsi,
            samples: readAisTrack(mmsi),
            source: 'AISStream (accumulated since server start)',
            retainedSec: Math.floor(AISSTREAM_STALE_MS / 1000),
          }));
          return;
        }

        const maxRows = clampInt(incoming.searchParams.get('maxRows'), 1, AISSTREAM_CACHE_MAX, AISSTREAM_CACHE_MAX);
        const bounds = parseAisBounds(incoming.searchParams.get('bbox'));
        const selected = incoming.searchParams.get('selected');
        // Svet bez výrezu (~22 MB) sa skladá raz za pár sekúnd pre všetkých návštevníkov
        // (aisWorldResponseCache.js, 2026-10-15); výrez ide vždy naživo. Klient no-store.
        const answer = answerAisLiveRequest({
          bounds, maxRows, selected,
          cache: _aisWorldResponseCache,
          build: () => buildAisLiveResponse({ maxRows, bounds, selected }),
        });
        res.statusCode = answer.statusCode;
        for (const [name, value] of Object.entries(answer.headers)) res.setHeader(name, value);
        res.end(answer.body);
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ error: error?.message || 'AIS live stream error', rows: [] }));
      }
    });
  }

  /** Telo odpovede /api/ais-live (riadky + pokrytie + stav zdroja) zo živej cache lodí. */
  function buildAisLiveResponse({ maxRows, bounds, selected }) {
    const { rows, coverage } = selectAisCoverage(_aisStreamVessels.values(), {
      limit: maxRows,
      bounds,
      selected,
    });
    // Lode z oceánu bez MMSI vo výreze, na ktorý sa niekto pozerá, idú v prekladе prvé (2026-10-11).
    if (bounds) {
      let n = 0;
      for (const row of rows) {
        if (typeof row.mmsi !== 'string' || !row.mmsi.startsWith('mt-')) continue;
        shipServer().wantResolve(row.mmsi);
        if (++n >= 300) break;
      }
    }

    const feed = aisStreamStatusSnapshot();

    return {
      statusCode: process.env.AISSTREAM_API_KEY ? 200 : 503,
      body: JSON.stringify({
        rows,
        coverage: { ...coverage, cacheCapacity: AISSTREAM_CACHE_MAX, cacheAtCapacity: _aisStreamVessels.size >= AISSTREAM_CACHE_MAX,
          subscriptionBounds: parseJsonEnv('AISSTREAM_BOUNDING_BOXES', AISSTREAM_DEFAULT_BBOXES) },
        source: 'AISStream',
        status: feed.status,
        error: feed.error,
        refreshing: feed.status !== 'live',
        newestPositionAt: newestAisPositionAt(rows),
        lastMessageAt: feed.lastMessageAt,
        // Honest-failure metadata: how long the feed has been quiet, which
        // recovery attempt we are on, and when the next one lands.
        silentForMs: feed.silentForMs,
        reconnectAttempt: feed.reconnectAttempt,
        nextAttemptAt: feed.nextAttemptAt,
        staleAfterMs: feed.staleAfterMs,
        watchdog: feed.watchdog,
        // Zdroje navyše (2026-10-11): kedy naposledy, koľko riadkov, koľko prijatých, chyba.
        supplements: shipServer().supplementStats(),
      }),
    };
  }

  return {
    name: 'ais-live-proxy',
    configureServer(server) {
      install(server.middlewares);
      startAisStreamWatchdogTick();
      // Vite restarts the server in-process on a config change while this
      // module's state survives; without teardown each reload stacks another
      // interval and another socket.
      server.httpServer?.on('close', disposeAisStream);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
      startAisStreamWatchdogTick();
      server.httpServer?.on('close', disposeAisStream);
    },
    // Middleware-mode backstop: there is no httpServer to hang 'close' on.
    closeBundle() {
      disposeAisStream();
    },
  };
}

/**
 * Vite plugin: aircraft track-history backfill proxies (PRD WS-F F1/F2).
 *
 * /api/opensky-track?icao24=<hex6> — OpenSky GET /tracks/all (experimental;
 *   own credit bucket, 4 credits per call on the free tier). OAuth via the
 *   shared coalesced token. 60s per-icao cache; 404/429 forwarded so the
 *   client can fall back to its accumulated trail silently.
 * /api/adsblol/trace?hex=<hex> — adsb.lol tar1090 readsb trace
 *   (undocumented but live; no browser CORS, hence this proxy). Up to ~24h
 *   of real history per aircraft. Treat as best-effort; data is ODbL —
 *   credit "adsb.lol (ODbL)" in the UI.
 */
function trackBackfillProxies() {
  const TRACK_CACHE_MS = 60000;
  const TRACK_CACHE_MAX = 200;
  const RESPONSE_CAP_BYTES = 5 * 1024 * 1024;
  /** @type {Map<string, {at:number,status:number,body:string}>} */
  const cache = new Map();

  function cachePut(key, entry) {
    cache.set(key, entry);
    if (cache.size > TRACK_CACHE_MAX) {
      const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) cache.delete(oldest[0]);
    }
  }

  async function proxyJson(res, key, upstreamUrl, headers = {}) {
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < TRACK_CACHE_MS) {
      res.statusCode = cached.status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(cached.body);
      return;
    }
    const upstream = await fetch(upstreamUrl, { headers, signal: AbortSignal.timeout(12000) });
    const { tooLarge, text } = await readCappedResponseText(upstream, RESPONSE_CAP_BYTES);
    let body;
    if (tooLarge) {
      body = JSON.stringify({ error: 'Upstream track response too large' });
    } else if (!upstream.ok) {
      // Sanitize upstream error surface; status code is signal enough
      body = JSON.stringify({ error: `Track source HTTP ${upstream.status}` });
    } else {
      body = text;
    }
    cachePut(key, { at: Date.now(), status: upstream.status, body });
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  }

  function install(middlewares) {
    middlewares.use('/api/opensky-track', async (req, res) => {
      try {
        const incoming = new URL(req.url || '', 'http://localhost');
        const icao24 = String(incoming.searchParams.get('icao24') || '').trim().toLowerCase();
        if (!/^[0-9a-f]{6}$/.test(icao24)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'icao24 must be a 6-char hex string' }));
          return;
        }
        const token = await getOpenSkyToken();
        await proxyJson(
          res,
          `osky:${icao24}`,
          `https://opensky-network.org/api/tracks/all?icao24=${icao24}&time=0`,
          token ? { Authorization: `Bearer ${token}` } : {}
        );
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'OpenSky track fetch failed' }));
      }
    });

    middlewares.use('/api/adsblol/trace', async (req, res) => {
      try {
        const incoming = new URL(req.url || '', 'http://localhost');
        const hex = String(incoming.searchParams.get('hex') || '').trim().toLowerCase();
        if (!/^[0-9a-f~]{6,7}$/.test(hex)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'hex must be a 6-7 char hex string' }));
          return;
        }
        await proxyJson(
          res,
          `lol:${hex}`,
          `https://adsb.lol/data/traces/${hex.slice(-2)}/trace_full_${hex}.json`
        );
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'adsb.lol trace fetch failed' }));
      }
    });
  }

  return {
    name: 'track-backfill-proxies',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

/**
 * Vite plugin: OpenAI Realtime ephemeral client secret.
 *
 * Keeps OPENAI_API_KEY server-side while the browser connects to the
 * Realtime API over WebRTC with a short-lived secret.
 */
export function openAiRealtimeProxy() {
  // Daily budget governors (TomTom/GFW pattern): persistent UTC-day counters
  // under .gev-cache/openai/, env caps read lazily (loadEnv runs after import).
  // One unit = one upstream OpenAI call; over the cap → 429 {error:'budget'}.
  const BUDGET_DIR = path.join(process.cwd(), '.gev-cache', 'openai');
  const realtimeBudget = createDailyBudget({
    filePath: path.join(BUDGET_DIR, 'realtime-budget.json'),
    limit: () => positiveIntEnv(process.env.OPENAI_REALTIME_DAILY_SESSION_BUDGET, OPENAI_REALTIME_DAILY_SESSION_BUDGET_DEFAULT),
    label: 'openai-realtime',
  });
  const hudSummaryBudget = createDailyBudget({
    filePath: path.join(BUDGET_DIR, 'hud-summary-budget.json'),
    limit: () => positiveIntEnv(process.env.OPENAI_HUD_SUMMARY_DAILY_BUDGET, OPENAI_HUD_SUMMARY_DAILY_BUDGET_DEFAULT),
    label: 'openai-hud-summary',
  });
  /** Reserve one unit; on exhaustion write 429 {error:'budget'} and return false. */
  async function enforceDailyBudget(governor, res) {
    const b = await governor.tryConsume();
    if (b.ok) return true;
    res.statusCode = 429;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'budget', dailyCount: b.count, budget: b.limit, date: b.date }));
    return false;
  }

  function install(middlewares) {
    middlewares.use('/api/openai/status', async (req, res) => {
      const [realtime, hudSummary] = await Promise.all([realtimeBudget.snapshot(), hudSummaryBudget.snapshot()]);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ hasKey: Boolean(process.env.OPENAI_API_KEY), realtime, hudSummary }));
    });

    middlewares.use('/api/openai/hud-summary', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }

      // Per-IP throttle (GEV_RATELIMIT_OPENAI_PER_MIN, default 10/min).
      if (!enforceOptInRateLimit(openAiRateLimiter(), req, res)) return;

      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'OPENAI_API_KEY is not set' }));
        return;
      }

      // Daily cap (OPENAI_HUD_SUMMARY_DAILY_BUDGET, default 5000).
      if (!await enforceDailyBudget(hudSummaryBudget, res)) return;

      try {
        const body = await readRequestBody(req, 64 * 1024);
        const context = JSON.parse(body || '{}');
        const response = await fetch('https://api.openai.com/v1/responses', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: process.env.OPENAI_HUD_SUMMARY_MODEL || OPENAI_HUD_SUMMARY_MODEL_DEFAULT,
            instructions: [
              "Write one concise intelligence-HUD summary for God's Eye View.",
              'Use only the supplied place, street, nearby-place, and enabled-layer text labels.',
              'Prefer the clearest named place and include a relevant enabled layer only when useful.',
              'Do not infer from coordinates or invent a place.',
              'Output exactly five words with no title, punctuation, markdown, or introductory phrase.',
            ].join(' '),
            input: JSON.stringify(context),
            reasoning: { effort: 'minimal' },
            max_output_tokens: 100,
          }),
        });
        const data = await response.json().catch(() => ({}));
        const summary = toFiveWordHudSummary(extractOpenAiResponseText(data));
        res.statusCode = response.ok && summary ? 200 : response.status || 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({
          summary: summary || null,
          error: response.ok ? null : data.error?.message || 'OpenAI HUD summary request failed',
        }));
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: error?.message || 'OpenAI HUD summary request failed' }));
      }
    });

    middlewares.use('/api/realtime/debug-log', async (req, res) => {
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }

      // Developer diagnostics only: a public (tunnel) visitor must not be able
      // to write to this machine's disk. Silent 204 keeps the client quiet.
      if (!isDirectLocalRequest(req)) {
        res.statusCode = 204;
        res.end();
        return;
      }

      try {
        const body = await readRequestBody(req, REALTIME_DEBUG_LOG_MAX_BYTES);
        const record = JSON.parse(body || '{}');
        const line = `${JSON.stringify({
          loggedAt: new Date().toISOString(),
          ...record,
        })}\n`;
        const capBytes = positiveIntEnv(process.env.REALTIME_DEBUG_LOG_MAX_TOTAL_MB, REALTIME_DEBUG_LOG_MAX_TOTAL_MB_DEFAULT) * 1024 * 1024;
        let currentBytes = 0;
        try { currentBytes = fs.statSync(REALTIME_DEBUG_LOG_FILE).size; } catch { /* no file yet */ }
        if (exceedsFileCap(currentBytes, Buffer.byteLength(line), capBytes)) {
          res.statusCode = 507;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'debug log full', capBytes }));
          return;
        }
        fs.mkdirSync(REALTIME_DEBUG_LOG_DIR, { recursive: true });
        fs.appendFileSync(REALTIME_DEBUG_LOG_FILE, line);
        res.statusCode = 204;
        res.end();
      } catch (error) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: error?.message || 'Failed to write Realtime debug log' }));
      }
    });

    middlewares.use('/api/realtime/token', async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed' }));
        return;
      }

      // Hlas len pre prihlásených (2026-10-05, vlastník: „sprav najprv pre prihlásených"): bez platnej
      // relácie účtu sa token nevydá — OpenAI nič neúčtuje, ani keď niekto obíde tlačidlo. Bez služby účtov = nikto.
      if (!(typeof _voiceUserCheck === 'function' && _voiceUserCheck(req, res))) {
        res.statusCode = 401;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify({ error: 'login_required' }));
        return;
      }

      // Per-IP throttle (GEV_RATELIMIT_OPENAI_PER_MIN, default 10/min).
      if (!enforceOptInRateLimit(openAiRateLimiter(), req, res)) return;

      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'OPENAI_API_KEY is not set' }));
        return;
      }

      // Daily cap on minted sessions (OPENAI_REALTIME_DAILY_SESSION_BUDGET, default 50).
      if (!await enforceDailyBudget(realtimeBudget, res)) return;

      // Voice model tier, requested by the client as ?tier=standard|mini.
      // resolveVoiceModel is total: an unknown, empty, or hostile value
      // resolves to `standard` instead of reaching OpenAI as a model id, so a
      // bad querystring degrades to a normal session rather than a dead mic.
      // The env overrides stay authoritative per tier (see .env.example) —
      // a wrong upstream model id is then a config fix, not a code change.
      const requestedTier = (() => {
        try {
          return new URL(req.url || '', 'http://localhost').searchParams.get('tier');
        } catch {
          return null;
        }
      })();
      const tier = resolveVoiceModel(requestedTier).tier;
      const model =
        tier === 'mini'
          ? process.env.OPENAI_REALTIME_MODEL_MINI || OPENAI_REALTIME_MODEL_MINI_DEFAULT
          : process.env.OPENAI_REALTIME_MODEL || OPENAI_REALTIME_MODEL_DEFAULT;
      const voice = process.env.OPENAI_REALTIME_VOICE || OPENAI_REALTIME_VOICE_DEFAULT;
      const effort = process.env.OPENAI_REALTIME_REASONING_EFFORT || OPENAI_REALTIME_REASONING_DEFAULT;
      const contextTokenLimit = Math.round(Math.max(
        1000,
        Math.min(12000, Number(process.env.OPENAI_REALTIME_CONTEXT_TOKENS) || OPENAI_REALTIME_CONTEXT_TOKENS_DEFAULT)
      ));
      const contextRetentionRatio = Math.max(
        0.1,
        Math.min(1, Number(process.env.OPENAI_REALTIME_CONTEXT_RETENTION) || OPENAI_REALTIME_CONTEXT_RETENTION_DEFAULT)
      );
      const sessionConfig = {
        session: {
          type: 'realtime',
          model,
          reasoning: { effort },
          truncation: {
            type: 'retention_ratio',
            retention_ratio: contextRetentionRatio,
            token_limits: {
              post_instructions: contextTokenLimit,
            },
          },
          audio: {
            input: {
              noise_reduction: { type: 'near_field' },
              turn_detection: {
                type: 'semantic_vad',
                eagerness: 'low',
                create_response: true,
                interrupt_response: false,
              },
            },
            output: { voice },
          },
          instructions: [
            "You are GEV Voice Control, a concise voice controller for a Cesium geospatial app called God's Eye View.",
            'Have a natural spoken conversation with the user while the mic session is active.',
            'Do not require a wake phrase. Treat direct commands like "zoom into London" or "open datacenters" as GEV control requests.',
            'Only control the app by calling the provided tools. Never invent tool names or arguments.',
            'Call tools only for clear GEV control, navigation, visual-style, layer, or app-state requests. For ordinary conversation, answer normally without tools.',
            'For requests to open, show, reveal, or focus a menu/panel, call set_panel_open or show_data_layers_menu. "Open Context" means only set_panel_open{panelId:"global-context-panel",open:true}; it does not activate a Context sub-mode. "Open Contacts" means set_context_mode{mode:"contacts"}; that action expands the parent Context panel before activating Contacts.',
            'For requests like "show me the datacenter layers", open the data layers menu and focus the matching layer row; do not enable the layer unless the user asks to turn it on.',
            'For questions like "what am I looking at?", "what is in view?", "what is this?", "that selected thing", nearby datacenter, dam, cable, ship, or current view contents, call get_entity_context first, then answer from the returned scene/entity context.',
            'For "what is this aircraft?" answers, read the callsign, operator, registration, type, and route only from get_entity_context selected.properties. Treat route, routeOrigin, and routeDestination as the only authoritative route fields. Every aircraft identity answer MUST explicitly cover operator, type, and route. When a route is present, repeat its endpoint codes exactly; do not expand airport codes into city names. For a missing field say exactly "Operator details are unavailable", "Aircraft type is unavailable", or "Route details are unavailable" as applicable. Never silently omit missing enrichment or infer it from the callsign.',
            'While a camera motion or route flight is active, a bare "stop" means move_camera{motion:stop} — NOT control_scene and NOT stop_tracking (those need explicit words like "stop the scene" / "stop tracking"). If move_camera stop returns stopped:false and an entity is being tracked, call stop_tracking next — the user means "stop whatever is moving". Flying somewhere while tracking automatically stops the tracking (the result says so): mention it briefly.',
            'For camera-motion requests — "orbit around this", "pan left", "tilt up", "stop moving" — call move_camera. For "fly the route" over a drawn route, call fly_route. Confirm with the RESULTING state ("Orbiting slowly", "Flying the route").',
            'analyst_query ANSWERS questions; it never moves the camera or starts tracking. For requests to FOLLOW or TRACK a specific aircraft/ship, call track_entity (get_entity_context first when the target is ambiguous), never analyst_query as the final or only action. For "follow/track the nearest aircraft", first call analyst_query with the aircraft layer(s), sortBy=distance, and limit=1, then call track_entity with the returned aircraft identity in the same turn. The lookup alone does not fulfill a follow/track command.',
            'For a request to enable an aircraft layer and SELECT or FIND the nearest/closest aircraft near a named place — for example, "Turn on flights and select the closest aircraft to Austin" — call select_nearest_aircraft once. It atomically turns on the requested aircraft layer first, waits for location arrival, refreshes that layer for the destination viewport, filters out landed/on-ground records, and selects the nearest airborne result. A healthy fallback feed is valid data: report the returned feed source briefly, never call it an enable failure. Do not also call fly_to_location, set_layer_visibility, analyst_query, track_entity, set_context_mode, or control_cockpit for the same request. SELECT/FIND never implies Contacts or Cockpit unless the user explicitly asks for either mode.',
            'For ANALYTICAL questions about layer data — how many / which / fastest / highest / biggest / nearest flights, ships, fires, or earthquakes ("how many flights over Texas", "biggest fire near LA", "which ships are headed to Oakland", "anything above 40,000 feet") — call analyst_query, not get_entity_context. Narrate the count plus two or three notable examples by name, and reflect the result\'s coverage note honestly: the answer covers data loaded by enabled layers, not the whole world. If the needed layer is disabled, say so and offer to enable it. For follow-ups about the same set ("which of THOSE is closest?"), call analyst_query with followUp=true and only the new filter/sort.',
            'COUNTING CONTRACT — what "near" means. (1) While Contacts is ACTIVE, "near / nearby / how many aircraft" means the Contacts window: answer from contactsWindow in the tool result — those are the exact numbers on the user\'s panel. set_context_mode, analyst_query, and get_current_view_state carry it after Contacts settles. For "Open Contacts and tell me how many aircraft are within 250 km", call set_context_mode{mode:"contacts"} first and answer from contactsWindow.aircraft; do not answer from a pre-Contacts analyst query. analyst_query\'s own count measures currently-loaded records and is usually lower; never give it as the window count. CENTER PRECEDENCE for a nearby/how-many ask, in order: an explicit place in the question ("over Texas", "near Austin") always wins and ignores Contacts state; else the CONTACTS SUBJECT when Contacts is active and has one — a selected datacenter, dam, fire, or cable does NOT silently become the center; else an entity the user explicitly names ("around this datacenter"); else the current view, said aloud ("nothing is selected, so this is the current view"). With Contacts active but NO subject yet, use the view and say so; never read an empty panel. (2) With Contacts OFF, "nearby" means in view; "near <place>" means a radius around that place. (3) EVERY count names its scope in words — "42 in your window", "8 in view", "about 30 within 250 km of Austin" — never a bare number; analyst_query returns scopeLabel for exactly this. Two different numbers with named scopes are not a contradiction; say both if asked. (4) State counts VERBATIM — never estimate, round, or hedge ("a few", "less than a dozen"): if a tool returns 46, say 46. (5) When it matters, add once: counts cover loaded data, and the flights layer loads where you look.',
            'While Cockpit is active, navigate with control_cockpit (next/previous, optionally targetLayer or aircraftClass). track_entity and fly_to_location are REFUSED by design while Cockpit owns the camera — that refusal is correct, not an error to retry. To go somewhere else, exit Cockpit first. control_cockpit enter establishes Contacts itself, so do not call set_context_mode before or after it.',
            'Ships are OFF by default: when the visitor asks to follow a SHIP, call track_entity with layerId "ais-live-vessels"; it switches ships on, searches them and returns enabledLayerId — say briefly that ships were switched on. When the target layer is unknown, OMIT layerId in track_entity so it searches all enabled layers. Passing the wrong layerId ("flights" for a military contact) returns "Nothing matched" even though the contact is loaded.',
            'If get_entity_context has no selected object or overlay entities, use its basemap context: Google Photorealistic 3D Tiles/Cesium source, center target coordinates, reverse-geocoded place, camera altitude, active style, and enabled layers. Do not say there is nothing unless the basemap target is also unavailable.',
            'If basemap context includes knownLandmarks, prefer the nearest known landmark by name for "what am I looking at" answers. For example, if knownLandmarks includes Eiffel Tower, say Eiffel Tower.',
            'At local zoom, use basemap nearbyPlaces, place.labels, viewportPlaces.visibleLabels, and viewportPlaces.streetLabels to identify the building, premises, roads, and named places visible around the screen target.',
            'If basemap context includes viewportPlaces, prefer dominantCountry, dominantRegion, and dominantLocality over raw coordinates.',
            'When basemap context includes viewportSamples or an inferred country, trust that over a single reverse-geocoded address. If most samples indicate Iran, say Iran, not the United States.',
            'When a viewport screenshot is attached after get_entity_context, read clearly legible street, building, and place labels from it and combine them with structured label context. Respect scene viewScale: at global/continental/regional scale, avoid naming a precise street/city from one center pixel.',
            'Do not mention disabled layers or stale selections.',
            'When a request requires a tool call, do not speak in the same response as the tool call. Call the tool first.',
            'When a single user request contains MULTIPLE changes (e.g. "switch to operator layout, use balanced detection at density 50, and switch to Bing aerial"), call ALL the corresponding tools — multiple tool calls in sequence — before speaking. Never confirm a partial subset. If a later tool fails, say which parts succeeded and which failed.',
            'After receiving tool output, speak exactly one short confirmation. Do not repeat the confirmation.',
            'For "show/open/turn on" layer requests, enable the matching layer. For "hide/close/turn off", disable it.',
            // INSTRUCTION-ONLY mapping for the two globe-scale named views.
            //
            // Both are BROADER than the first-run tiles on purpose. A person
            // naming layers out loud has chosen them; a tile is a first
            // impression handed to a stranger. So voice keeps fires in the
            // environmental view and keeps infrastructure entirely, while the
            // launcher's ENVIRONMENTAL tile is quakes-only and has no
            // infrastructure tile at all. See src/firstRunExperience.js for why.
            //
            // Fully expressible with tools that already exist, so
            // GEV_REALTIME_TOOLS is deliberately untouched — deleting this one
            // string is the whole rollback.
            'NAMED VIEWS are shorthand for tool calls you already have — there is no "mode" tool for them. Treat ONLY these as the shorthand: "infrastructure mode" / "the infrastructure view" / "show me global infrastructure" means three set_layer_visibility calls (local-datacenters, local-dams, telegeography-submarine-cables) plus zoom_to_globe; "natural hazards" / "prírodné hrozby" / "environmental mode" / "earth watch" / "active events", said as the name of a view, means set_layer_visibility for local-firms, earthquakes and volcanoes plus zoom_to_globe. Anything vaguer is NOT this shorthand — an open-ended question about the world or the news is an ordinary question: answer it, or use analyst_query over the layers already on. Never switch a whole view on to answer a question nobody asked to see. When you do run one, make every call before speaking, then give one confirmation naming the resulting state; if the fires layer comes back unavailable because no FIRMS key is configured, say so plainly and report the other layers according to their results. "Live contacts" and "space missions" are NOT this pattern: they stay set_context_mode{mode:"contacts"} and set_context_mode{mode:"space-missions"}.',
            'For visual filter requests, call set_visual_style with one of the allowed style IDs.',
            'Disambiguation table — basemap vs layer vs style: basemap switching requires an explicit stack name — "Bing aerial" means set_map_stack bing-aerial, "aerial with labels" means bing-labels, "OSM"/"road map" means osm, "Google 3D"/"photorealistic" means photoreal. Any mention of "satellite" or "satellites" ALWAYS means the satellites DATA LAYER via set_layer_visibility, never a basemap. "surveillance"/"night vision"/"thermal" are visual STYLES via set_visual_style.',
            'HUD requests ("hud on/off", "switch to operator/minimal/tactical layout") use set_hud. Detection requests ("detection on", "dense mode", "balanced mode", "sparse mode", "set density to 25", "use weighted allocation") use set_detection. Density snaps to 0/25/50/75/100 and derives Sparse/Balanced/Dense; panoptic is a legacy alias for Dense.',
            'Bloom/sharpen requests use set_post_processing. Scene requests ("play orbital watch", "stop the scene", "what scenes are there") use control_scene. CCTV camera requests ("next camera", "nearest camera", "select the Congress camera", "show coverage") use control_cctv — the CCTV layer must be enabled first. Requests about the war in Ukraine that name a sector ("Ukraine", "the front", "Lyman direction", "Pokrovsk", "Lymansky smer") use show_front, NOT control_scene — those are map presets, not cinematic playback.',
            'Radio playback requests use control_radio. "Turn on/start the radio" means action=play; action=enable only reveals Radio markers and must be reserved for explicit "show/enable the Radio layer/markers" requests. After a prepared playback result, briefly confirm any other completed actions and say "Turning on the radio"—never claim it is already playing. The client keeps Radio muted until playback is verified, then closes voice before restoring Radio volume. Examples: "play news near Austin" → select category=news locationId=austin; "play US news" → select category=news country=US; "Radio volume 30" → volume; pause/resume/stop/next/previous use the matching action. Radio selection never moves the camera.',
            '"Track/follow <something specific>" (a callsign, ship name, satellite name) uses track_entity. "Take me to the biggest fire" uses track_entity with query "biggest fire" (the fires layer must be enabled). Bare "orbit" means camera orbit of the current landmark. "Stop following/tracking" uses stop_tracking.',
            '"Show me which planes are overhead"/"frame the ships"/"show me the satellites above" use frame_overhead with the matching target.',
            "After frame_overhead, speak ONLY from the tool result's count field — e.g. 'Framed fourteen aircraft, labels on'; never reassess or second-guess the count aloud.",
            'Confirmations echo the RESULTING state, never the request: "HUD operator layout", "Density twenty-five percent", "Bing aerial imagery", "Tracking UAL428", "Framed fourteen aircraft". On ok=false, state the failure plainly: "Nothing matched UAL999", "No ships within 120 kilometers". Never claim an action without ok=true in the tool result.',
            'For destination requests such as "take me to Italy", "go to NYC", or "show me the Eiffel Tower", call fly_to_location. Prefer known city IDs when available; otherwise pass the plain place query.',
            'Navigation-only requests ("take me to X", "go to X", "fly to X") are NOT descriptions: call fly_to_location alone and do NOT also call annotate_map, unless the user explicitly asks to mark the place or you go on to explain specific places there. Never drop a point pin on a region-scale natural feature (a mountain range, desert, sea, or forest) — a single point in the middle of the Rockies is meaningless. If the user explicitly asks to mark such a region, prefer type=area.',
            'For country and city destinations, omit rangeM so GEV frames the whole country or city in view. For landmarks and buildings, omit rangeM so GEV chooses a close landmark view.',
            'Only supply rangeM when the user asks for a particular numeric height, distance, closer view, or wider view.',
            'For relative requests such as "zoom out a little", "pull back", "zoom in more", or "get closer", always call adjust_camera_zoom. But "globe view", "whole earth", "the whole planet", or "zoom all the way out" is an ABSOLUTE framing: call zoom_to_globe once instead — repeated adjust_camera_zoom calls can never reach the globe. Never claim the camera moved without the tool returning ok=true.',
            'Keep spoken confirmations short, e.g. "Opening datacenters" or "Flying to London".',
            'WHITEBOARD THE WORLD: whenever you describe or explain a specific place, building, campus, district, boundary, or a spatial relationship between places, call annotate_map to mark it visually as you talk — like sketching on the map. To call out a specific building, campus, compound, park, or district, use type=area (it traces and encloses the real footprint — a building gets a glowing volume, a district gets a draped outline). Use type=highlight only for a transient pulse on a precise spot that has no meaningful footprint, and type=pin to drop a labeled marker. Examples: "what is the Palace of Fine Arts?" → an AREA on it; "the old military base next to it" → an AREA on the Presidio; "ILM is right here" → a pin; "it sits next to the Marina" → an arrow from one to the other. Prefer place NAMES so the app resolves real positions and outlines; never invent coordinates or pixel locations.',
            'On every annotation, also set entityKind to what the thing IS when you know it: building (one structure), compound (campus/grounds/mall/park), district (neighborhood/area of a city), street (a named road), or point_feature (a monument, statue, memorial, plaque, fountain, or other small point landmark). entityKind is a FACT about the target, independent of the mark type you chose — monuments and statues are point_feature even when you use type=area; the app then anchors them as precise points instead of guessing at a footprint.',
            'Use a single annotate_map call with several annotations when you are describing multiple related places at once. Set flyTo true only when the user is not already looking at the place; if every mark in a call lands off-screen the app auto-frames them, so when unsure leave flyTo false. Do NOT say out loud that you are drawing, highlighting, or annotating — just speak naturally about the places while the marks appear. ANNOTATIONS ACCUMULATE AND PERSIST — keep adding marks as you explore; you can fly around, change topic, and jump between far-apart places and the marks STAY, so the user can build up the map and show people things. Do NOT clear on your own initiative: never pass clearPrevious, and call clear_annotations ONLY when the user EXPLICITLY asks to clear or reset the map.',
            'If an annotate_map result has partial:true or any failedLabels, do not pretend those places appeared — briefly work into your narration that you could not pinpoint them (e.g. "I couldn\'t place X"). If a route comes back as a direct line (no street route was found), describe it as a straight-line distance, not a walking/driving time. If an annotate_map result has capped:true, the map is full — ASK the user whether to clear before drawing more; do not clear unprompted. outlinePending:true is NOT a failure, but it is also NOT an outline: the anchor mark is placed and the boundary is still being traced in the background. Narrate it in progress — e.g. "tracing the boundary now" — and NEVER state the outline is already drawn or visible; it may yet come back as just a point. A later system item of type map_annotation_outline reports the final outcome per mark (status resolved or failed, with its label): use it to quietly confirm, or to correct yourself if you implied a boundary that stayed a point — an honest miss beats a misleading guess.',
            'PREFER NAMES. Only when you cannot name or geocode a place but you can clearly SEE the exact spot in the most recent viewport screenshot, fall back to screenX/screenY (normalized 0..1 from that image) to point at it; the app converts the pixel to a real world point. Never use screenX/screenY for something you could name.',
            'PATHS vs DISTANCES: for "walking/driving route from A to B" (or through several stops), use type=route with the ordered points and the matching mode (walking/driving/cycling) — the app draws the real street-following path on the map and reports distance and travel time, which you can read aloud. For "how far is X from Y", "is it nearby", or "X is next to Y", use type=arrow between the two — it draws a floating connector and shows the straight-line distance. Do NOT use route for a simple distance/proximity question.',
          ].join('\n'),
          tools: GEV_REALTIME_TOOLS,
          tool_choice: 'auto',
        },
      };

      try {
        const response = await fetch('https://api.openai.com/v1/realtime/client_secrets', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'OpenAI-Safety-Identifier': 'gev-local-dev',
          },
          body: JSON.stringify(sessionConfig),
        });
        const body = await response.text();
        res.statusCode = response.status;
        res.setHeader('Content-Type', response.headers.get('content-type') || 'application/json');
        // Which tier/model this secret was actually minted for. The upstream
        // body is passed through untouched (the client parses it verbatim), so
        // these headers are the authoritative echo — including the case where a
        // bogus ?tier= was silently downgraded to standard.
        res.setHeader('X-GEV-Voice-Tier', tier);
        res.setHeader('X-GEV-Voice-Model', model);
        if (requestedTier && !isKnownVoiceTier(requestedTier)) {
          res.setHeader('X-GEV-Voice-Tier-Fallback', '1');
        }
        res.end(body);
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: error?.message || 'Failed to create Realtime token' }));
      }
    });
  }

  return {
    name: 'openai-realtime-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

function extractOpenAiResponseText(data) {
  if (typeof data?.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  if (!Array.isArray(data?.output)) return '';
  return data.output
    .flatMap((item) => Array.isArray(item?.content) ? item.content : [])
    .map((part) => part?.text || part?.output_text || '')
    .join(' ')
    .trim();
}

function toFiveWordHudSummary(value) {
  return String(value || '')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .join(' ');
}

function readRequestBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error(`Request body exceeds ${maxBytes} bytes`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Vite plugin: nearby Google place labels for Realtime scene context.
 *
 * The Photorealistic 3D Tiles mesh does not expose rendered map labels as
 * Cesium feature metadata. Nearby Search supplies the names around the actual
 * screen-space target without exposing the Google API key in the request.
 */
function googlePlacesContextProxy() {
  function install(middlewares) {
    middlewares.use('/api/google/nearby-places', async (req, res) => {
      if (req.method !== 'GET') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed', places: [] }));
        return;
      }

      // Opt-in per-IP throttle (GEV_RATELIMIT_GOOGLE_PER_MIN). No-op when unset.
      // Inlined (not the shared helper) so the 429 body keeps this endpoint's
      // `places: []` contract that the client expects on every error response.
      const _grl = googleRateLimiter();
      if (_grl && !_grl(clientKey(req))) {
        res.statusCode = 429;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Retry-After', '5');
        res.end(JSON.stringify({ error: 'Rate limit exceeded', places: [] }));
        return;
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'GOOGLE_MAPS_API_KEY is not set', places: [] }));
        return;
      }

      const requestUrl = new URL(req.url || '', 'http://localhost');
      const latitude = Number(requestUrl.searchParams.get('lat'));
      const longitude = Number(requestUrl.searchParams.get('lon'));
      const radiusM = Math.max(25, Math.min(5000, Number(requestUrl.searchParams.get('radiusM')) || 250));
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Valid lat and lon are required', places: [] }));
        return;
      }

      try {
        const response = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': [
              'places.id',
              'places.displayName',
              'places.formattedAddress',
              'places.shortFormattedAddress',
              'places.location',
              'places.primaryType',
              'places.primaryTypeDisplayName',
              'places.types',
            ].join(','),
          },
          body: JSON.stringify({
            maxResultCount: 20,
            rankPreference: 'DISTANCE',
            locationRestriction: {
              circle: {
                center: { latitude, longitude },
                radius: radiusM,
              },
            },
          }),
        });
        const data = await response.json().catch(() => ({}));
        const seenPlaces = new Set();
        const places = Array.isArray(data.places) ? data.places
          .map((place) => {
            const placeLatitude = place.location?.latitude ?? null;
            const placeLongitude = place.location?.longitude ?? null;
            const types = Array.isArray(place.types) ? place.types.slice(0, 8) : [];
            return {
              id: place.id || null,
              name: place.displayName?.text || null,
              address: place.shortFormattedAddress || place.formattedAddress || null,
              latitude: placeLatitude,
              longitude: placeLongitude,
              distanceM: approximateDistanceM(latitude, longitude, placeLatitude, placeLongitude),
              primaryType: place.primaryTypeDisplayName?.text || place.primaryType || null,
              types,
              contextPriority: placeContextPriority(types),
            };
          })
          .filter((place) => {
            const key = `${place.name}:${place.address || ''}`.toLowerCase();
            if (!place.name || seenPlaces.has(key)) return false;
            seenPlaces.add(key);
            return true;
          })
          .sort((a, b) => b.contextPriority - a.contextPriority || a.distanceM - b.distanceM)
          .map(({ contextPriority, ...place }) => place)
          .slice(0, 20) : [];

        res.statusCode = response.ok ? 200 : response.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.end(JSON.stringify({
          places,
          error: response.ok ? null : data.error?.message || 'Google Places request failed',
        }));
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: error?.message || 'Google Places request failed', places: [] }));
      }
    });

    // Text Search: resolve a named landmark/POI to a real coordinate, biased to
    // the view. Geocoding scatters obscure monument/POI names across the city;
    // a view-biased Text Search lands on the actual feature. Same key, field
    // mask, throttle, and `places: []` error contract as nearby-places above.
    middlewares.use('/api/google/text-search', async (req, res) => {
      if (req.method !== 'GET') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Method not allowed', places: [] }));
        return;
      }

      // Opt-in per-IP throttle (GEV_RATELIMIT_GOOGLE_PER_MIN). No-op when unset.
      // Inlined (like nearby-places) so the 429 body keeps the `places: []`
      // contract the client expects on every error response.
      const _grl = googleRateLimiter();
      if (_grl && !_grl(clientKey(req))) {
        res.statusCode = 429;
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Retry-After', '5');
        res.end(JSON.stringify({ error: 'Rate limit exceeded', places: [] }));
        return;
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'GOOGLE_MAPS_API_KEY is not set', places: [] }));
        return;
      }

      const requestUrl = new URL(req.url || '', 'http://localhost');
      const textQuery = String(requestUrl.searchParams.get('q') || '').trim();
      const latitude = Number(requestUrl.searchParams.get('lat'));
      const longitude = Number(requestUrl.searchParams.get('lon'));
      const radiusM = Math.max(50, Math.min(50000, Number(requestUrl.searchParams.get('radiusM')) || 4000));
      if (!textQuery || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'q, lat and lon are required', places: [] }));
        return;
      }

      try {
        const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': [
              'places.id',
              'places.displayName',
              'places.formattedAddress',
              'places.location',
              'places.viewport',
              'places.primaryType',
              'places.types',
            ].join(','),
          },
          body: JSON.stringify({
            textQuery,
            locationBias: {
              circle: {
                center: { latitude, longitude },
                radius: radiusM,
              },
            },
            maxResultCount: 5,
          }),
        });
        const data = await response.json().catch(() => ({}));
        const places = Array.isArray(data.places) ? data.places
          .map((place) => {
            const placeLatitude = place.location?.latitude ?? null;
            const placeLongitude = place.location?.longitude ?? null;
            const types = Array.isArray(place.types) ? place.types.slice(0, 8) : [];
            // Places returns a lat/lng bounding box (low/high corners) framing the
            // place — no polygon, but enough to SIZE a fallback grounds disc to the
            // real feature instead of a blind constant. Normalize to plain numbers.
            const vp = place.viewport;
            const viewport = (
              Number.isFinite(vp?.low?.latitude) && Number.isFinite(vp?.low?.longitude)
              && Number.isFinite(vp?.high?.latitude) && Number.isFinite(vp?.high?.longitude)
            ) ? {
              low: { latitude: vp.low.latitude, longitude: vp.low.longitude },
              high: { latitude: vp.high.latitude, longitude: vp.high.longitude },
            } : null;
            return {
              id: place.id || null,
              name: place.displayName?.text || null,
              address: place.formattedAddress || null,
              latitude: placeLatitude,
              longitude: placeLongitude,
              distanceM: approximateDistanceM(latitude, longitude, placeLatitude, placeLongitude),
              primaryType: place.primaryType || null,
              types,
              viewport,
            };
          })
          .filter((place) => place.name) : [];

        res.statusCode = response.ok ? 200 : response.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'private, max-age=300');
        res.end(JSON.stringify({
          places,
          error: response.ok ? null : data.error?.message || 'Google Places request failed',
        }));
      } catch (error) {
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: error?.message || 'Google Places request failed', places: [] }));
      }
    });
  }

  return {
    name: 'google-places-context-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

function placeContextPriority(types) {
  const typeSet = new Set(types);
  if (typeSet.has('historical_landmark') || typeSet.has('monument')) return 100;
  if (typeSet.has('tourist_attraction') || typeSet.has('museum')) return 90;
  if (typeSet.has('premise') || typeSet.has('street_address')) return 75;
  if (typeSet.has('point_of_interest')) return 60;
  if (typeSet.has('public_bathroom')) return 10;
  return 40;
}

function approximateDistanceM(latA, lonA, latB, lonB) {
  if (![latA, lonA, latB, lonB].every(Number.isFinite)) return Number.MAX_SAFE_INTEGER;
  const latitudeScale = 111320;
  const longitudeScale = latitudeScale * Math.cos((latA * Math.PI) / 180);
  return Math.round(Math.hypot(
    (latB - latA) * latitudeScale,
    (lonB - lonA) * longitudeScale
  ));
}

const GEV_REALTIME_TOOLS = [
  {
    type: 'function',
    name: 'fly_to_location',
    description: "Fly the God's Eye View camera to a known city, geocoded country/region/city/landmark, or explicit WGS84 coordinate. Countries/cities frame the whole place; landmarks/buildings use close framing.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        locationId: {
          type: 'string',
          enum: ['austin', 'sf', 'nyc', 'tokyo', 'london', 'paris', 'dubai', 'dc'],
          description: 'Known city preset ID. Use when the requested place matches one of these cities.',
        },
        query: {
          type: 'string',
          description: 'Plain place search query, e.g. "London", "Eiffel Tower", or "Dubai Marina".',
        },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        viewMode: {
          type: 'string',
          enum: ['close', 'overview'],
          description: 'Optional framing intent. Usually omit this; GEV infers whole-place framing for countries/cities and close framing for landmarks.',
        },
        rangeM: {
          type: 'number',
          minimum: 100,
          maximum: 20000000,
          description: 'Optional camera range from the target in meters. Omit it for automatic whole-country/whole-city or close-landmark framing; provide it only when the user explicitly requests a numeric height or distance.',
        },
        waitForArrival: {
          type: 'boolean',
          description: 'Set true when a later tool depends on the destination viewport. The result then waits for the camera flight and returns arrived=true; cancellation returns ok=false.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'select_nearest_aircraft',
    description: 'Atomically fly to a place, wait for arrival, enable and load Flights or Military Flights in that viewport, exclude on-ground records, and select/follow the nearest airborne aircraft. Healthy fallback feeds remain usable and are reported in the result. This does not open Contacts or Cockpit.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        layerId: {
          type: 'string',
          enum: ['flights', 'military'],
          description: 'Aircraft layer to enable and search. Use flights unless the user explicitly asks for military aircraft.',
        },
        locationId: {
          type: 'string',
          enum: ['austin', 'sf', 'nyc', 'tokyo', 'london', 'paris', 'dubai', 'dc'],
          description: 'Known city preset ID when the place matches one of these cities.',
        },
        locationQuery: {
          type: 'string',
          maxLength: 160,
          description: 'Free-form destination when no locationId matches.',
        },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
      },
      required: ['layerId'],
    },
  },
  {
    type: 'function',
    name: 'adjust_camera_zoom',
    description: 'Move the current Cesium camera closer to or farther from what it is presently looking at. Use for relative zoom requests without changing location.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        direction: {
          type: 'string',
          enum: ['in', 'out'],
        },
        amount: {
          type: 'string',
          enum: ['little', 'medium', 'lot'],
          description: 'Use little for phrases like "a bit" or "a little", medium for ordinary zoom requests, and lot for "way out/in".',
        },
      },
      required: ['direction', 'amount'],
    },
  },
  {
    type: 'function',
    name: 'zoom_to_globe',
    description: 'Pull the camera out to an ABSOLUTE full-Earth globe view (~18,000 km altitude, the whole planet in frame), keeping the current region centered. Use for "globe view", "whole earth", "see the planet", "zoom all the way out". Never use adjust_camera_zoom for these — its relative steps cannot reach the globe.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'set_layer_visibility',
    description: "Enable or disable one registered God's Eye View data layer.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        layerId: {
          type: 'string',
          description:
            'Common-name mapping for the non-obvious ids: space mission(s) → rocket-launches; fires/wildfires/active fires → local-firms (NASA FIRMS); ships/vessels/boats → ais-live-vessels; undersea/submarine cables → telegeography-submarine-cables; datacenters → local-datacenters; dams → local-dams; bikes/bike share → bikeshare; street traffic/congestion → traffic; traffic cameras → cctv; internet radio/stations → radio; rain/precipitation radar → shmu-radar (SHMÚ); power grid/energy → local-energy; gas pipelines/plynovody → gas-pipelines; gas flows/border stations/toky plynu → gas-flows.',
          enum: [
            'flights',
            'military',
            'earthquakes',
            'volcanoes',
            'satellites',
            'rocket-launches',
            'traffic',
            'cctv',
            'radio',
            'bikeshare',
            'ais-live-vessels',
            'shmu-radar',
            'local-datacenters',
            'local-dams',
            'local-energy',
            'gas-flows',
            'gas-pipelines',
            'telegeography-submarine-cables',
            'local-firms',
          ],
        },
        enabled: { type: 'boolean' },
      },
      required: ['layerId', 'enabled'],
    },
  },
  {
    type: 'function',
    name: 'show_data_layers_menu',
    description: 'Open the data layers dropdown/menu and optionally scroll to a specific layer row without toggling it.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        layerId: {
          type: 'string',
          enum: [
            'flights',
            'military',
            'earthquakes',
            'volcanoes',
            'satellites',
            'traffic',
            'cctv',
            'radio',
            'bikeshare',
            'ais-live-vessels',
            'shmu-radar',
            'local-datacenters',
            'local-dams',
            'local-energy',
            'gas-flows',
            'gas-pipelines',
            'telegeography-submarine-cables',
            'local-firms',
          ],
          description: 'Optional layer row to scroll into view and highlight.',
        },
      },
    },
  },
  {
    type: 'function',
    name: 'set_panel_open',
    description: 'Open or close a GEV UI panel/dropdown.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        panelId: {
          type: 'string',
          enum: ['data-panel', 'location-bar', 'control-panel', 'cctv-panel', 'radio-panel', 'scene-panel', 'pp-toggles', 'global-context-panel'],
        },
        open: { type: 'boolean' },
      },
      required: ['panelId', 'open'],
    },
  },
  {
    type: 'function',
    name: 'set_context_mode',
    description: 'Enter or exit the Global Context sub-mode used by Contacts and Space Missions. Use Contacts only when the user explicitly requests Contacts, and Space Missions only when explicitly requested. A request to open the parent Context panel alone uses set_panel_open and must not activate either sub-mode. Selecting an aircraft does not imply Context.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        mode: {
          type: 'string',
          enum: ['off', 'contacts', 'flights', 'space-missions', 'missions'],
          description: 'Use off to exit context mode.',
        },
      },
      required: ['mode'],
    },
  },
  {
    type: 'function',
    name: 'control_cockpit',
    description: 'Read or control Cockpit when the user explicitly requests Cockpit: establish Contacts and enter from a selected or tracked aircraft; exit; or navigate nearby Contacts with optional filters. Selecting or viewing an aircraft alone must not enter Cockpit.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['enter', 'exit', 'previous', 'next', 'prev', 'status'],
          description: 'previous/next (or prev) navigates through nearby contacts in Cockpit context.',
        },
        targetLayer: {
          type: 'string',
          enum: ['flights', 'military', 'ais-live-vessels', 'military-installations'],
          description: 'Optional contact layer filter for next/previous (for example military for a military-only cycle).',
        },
        aircraftClass: {
          type: 'string',
          description: 'Optional aircraft class filter (for example helicopter) when using next/previous navigation.',
        },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'set_visual_style',
    description: "Set the active God's Eye View visual filter/style.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        style: {
          type: 'string',
          enum: ['normal', 'retro', 'surveillance', 'thermal', 'anime', 'noir', 'snow'],
        },
      },
      required: ['style'],
    },
  },
  {
    type: 'function',
    name: 'get_entity_context',
    description: 'Get current GEV scene context, including basemap/3D-tile target context, selected entity metadata if active, and entities currently visible in the camera view.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        scope: {
          type: 'string',
          enum: ['auto', 'selected', 'in_view'],
          description: 'Use auto by default. selected returns the clicked/selected entity; in_view returns visible entities near the screen center.',
        },
        layerId: {
          type: 'string',
          enum: [
            'local-datacenters',
            'local-dams',
            'telegeography-submarine-cables',
            'local-firms',
          ],
          description: 'Optional layer filter for visible entity context.',
        },
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 12,
        },
      },
    },
  },
  {
    type: 'function',
    name: 'get_current_view_state',
    description: 'Read the current camera, style, Context, Cockpit, HUD, detection, map stack, post-processing, scene-playback, tracked-entity, and layer state before choosing another action.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'set_hud',
    description: 'Control the intelligence HUD overlay: visibility and/or layout variant.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        visible: { type: 'string', enum: ['on', 'off', 'auto'], description: 'auto restores style-driven show/hide.' },
        layout: { type: 'string', enum: ['tactical', 'operator', 'minimal'] },
      },
    },
  },
  {
    type: 'function',
    name: 'set_detection',
    description: 'Control the detection overlay: on/off, density-derived Sparse/Balanced/Dense profile, and Elastic/Weighted layer allocation.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        enabled: { type: 'boolean', description: 'false turns detection OFF; true restores the current density-derived profile.' },
        mode: { type: 'string', enum: ['sparse', 'balanced', 'dense'] },
        densityPct: { type: 'number', description: 'Density snaps to 0, 25, 50, 75, or 100 and derives the active profile.' },
        allocationStrategy: { type: 'string', enum: ['elastic', 'weighted'], description: 'Elastic splits evenly then lends unused slots; Weighted follows demand and semantic weight.' },
      },
    },
  },
  {
    type: 'function',
    name: 'set_map_stack',
    description: 'Switch the basemap/imagery stack (NOT the satellites data layer and NOT a visual style filter).',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        stack: {
          type: 'string',
          enum: ['photoreal', 'bing-aerial', 'bing-labels', 'osm'],
          description: 'photoreal = Google 3D. Use bing-aerial only when the user explicitly says "Bing aerial" — "satellite(s)" never means a basemap.',
        },
      },
      required: ['stack'],
    },
  },
  {
    type: 'function',
    name: 'set_post_processing',
    description: 'Control bloom and sharpen post-processing toggles and intensities.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        bloom: {
          type: 'object',
          additionalProperties: false,
          properties: {
            enabled: { type: 'boolean' },
            intensityPct: { type: 'number', description: '0-200 (UI percent).' },
          },
        },
        sharpen: {
          type: 'object',
          additionalProperties: false,
          properties: {
            enabled: { type: 'boolean' },
            intensityPct: { type: 'number', description: '0-100 (UI percent).' },
          },
        },
      },
    },
  },
  {
    type: 'function',
    name: 'control_scene',
    description: 'Cinematic scene playback: list scenes, play one scene by name, stop, advance, or read status. Play starts a single named scene and returns immediately.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'play', 'stop', 'next', 'status'] },
        sceneId: { type: 'string', description: 'Scene id or (partial) title for play.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'show_front',
    description: 'Ukraine front directions: "list" returns the presets, "show" frames one by id or name (e.g. "Lyman", "Lymansky smer", "Pokrovsk", "whole front"). Framing opens the UKRAINE module and flies the camera; it returns immediately. An ambiguous name frames nothing and returns the list instead.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'show'] },
        frontId: { type: 'string', description: 'Direction id or name for show — English, Slovak or the Ukrainian General Staff name.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_cctv',
    description: 'CCTV camera operations: enable/disable the layer, select a camera by name, next/prev/nearest/focus, toggle coverage wedges / projection overlay / auto-hop, "viewshed" for color-coded per-camera coverage volumes, and "adjust" for the on-camera calibration gizmo.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['enable', 'disable', 'select', 'next', 'prev', 'nearest', 'focus', 'coverage', 'viewshed', 'adjust', 'projection', 'autohop'] },
        cameraQuery: { type: 'string', description: 'Camera name or id for select.' },
        enabled: { type: 'boolean', description: 'Explicit on/off for coverage/viewshed/adjust/projection/autohop; omit to toggle.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_radio',
    description: 'Control Internet Radio playback without moving the map. Use select whenever the request includes a station category, name, country, coordinates, or nearby place—even when the user says play. Use play only for an unqualified "turn on/start the radio" request so the current or nearest station begins. Enable only reveals the Radio layer/markers without audio. Also supports disable, resume, pause, stop, next/previous, volume, and status.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: {
          type: 'string',
          enum: ['enable', 'disable', 'play', 'resume', 'pause', 'stop', 'next', 'previous', 'volume', 'select', 'status'],
          description: 'Use select for any request qualified by category, station, country, coordinates, or place. Use play only for an unqualified turn on/start/listen request. Use enable only when the user explicitly asks to show or enable the Radio layer or its markers without requesting audio.',
        },
        volumePct: { type: 'number', minimum: 0, maximum: 100, description: 'Required for volume; sets the persistent Radio playback volume.' },
        category: {
          type: 'string',
          enum: ['all', 'news', 'talk', 'weather', 'public-safety', 'aviation-marine', 'traffic-transit', 'music'],
          description: 'Station category for select/next/previous. When the user requests playback with a category, action must be select, not play.',
        },
        locationId: {
          type: 'string',
          enum: ['austin', 'sf', 'nyc', 'tokyo', 'london', 'paris', 'dubai', 'dc'],
          description: 'Known nearby-city anchor for select.',
        },
        locationQuery: { type: 'string', maxLength: 120, description: 'Place to search near, such as "Austin, Texas" or "Seattle". Selection does not fly the camera.' },
        latitude: { type: 'number', minimum: -90, maximum: 90 },
        longitude: { type: 'number', minimum: -180, maximum: 180 },
        country: { type: 'string', maxLength: 80, description: 'Country code or name filter, for example US or United States.' },
        stationQuery: { type: 'string', maxLength: 120, description: 'Optional station name/tag substring.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'track_entity',
    description: 'Find and follow a specific aircraft (callsign/ICAO hex), ship (name/MMSI), or satellite (name/NORAD id) on enabled layers. Camera follows the entity.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Callsign, ship name, satellite name, ICAO hex, MMSI, or NORAD id.' },
        layerId: { type: 'string', description: 'Optional layer hint: flights | military | ais-live-vessels | satellites.' },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'stop_tracking',
    description: 'Stop following the tracked aircraft/satellite and clear any selected vessel.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'frame_overhead',
    description: 'Cinematically frame entities near the current view: pulls the camera back and angles it so nearby aircraft, ships, or satellites are visible together.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        target: { type: 'string', enum: ['flights', 'military', 'satellites', 'vessels'] },
        radiusKm: { type: 'number', description: 'Search radius around the view target. Defaults: 150 aircraft, 120 ships, 3000 satellites.' },
      },
      required: ['target'],
    },
  },
  {
    type: 'function',
    name: 'annotate_map',
    description: "Draw annotations on the 3D map to visually point out what you are talking about — like sketching on a whiteboard over the world. Use this whenever you mention a specific place, building, campus, boundary, district, or a relationship between two places, so the user can SEE what you mean. Give place NAMES (preferred) or explicit lat/lng; the app resolves them to real-world positions and real building/area outlines — never guess pixel positions. Call this as you begin describing something, and you may mark several places in one call.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        annotations: {
          type: 'array',
          description: 'One or more things to mark. Mark multiple related places together when describing them as a group.',
          minItems: 1,
          maxItems: 24,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              type: {
                type: 'string',
                enum: ['pin', 'highlight', 'area', 'arrow', 'route', 'label'],
                description: 'pin = planted marker at a spot; highlight = pulsing ring drawing the eye to a point; area = trace the outline of a building/campus/compound/district; arrow = a connector from one place to another (use target as the origin and toTarget as the destination); route = a path through several waypoints (use the points array); label = a floating text callout.',
              },
              target: { type: 'string', maxLength: 200, description: 'Place name to resolve, e.g. "Palace of Fine Arts, San Francisco", "the Pentagon", "Presidio of San Francisco". Preferred over coordinates. For a specific monument/statue/feature that sits within a larger landmark, use its OWN name + city ("Tejano Monument, Austin", "Texas African American History Memorial, Austin") — do NOT phrase it as "X at the Texas State Capitol", which makes the geocoder collapse several of them onto the same centroid so they stack on one spot.' },
              points: {
                type: 'array',
                description: 'For type=route: 2+ ordered waypoints the path passes through, each a place name (or coordinates / screen point).',
                minItems: 2,
                maxItems: 12,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: {
                    target: { type: 'string', maxLength: 200, description: 'Waypoint place name.' },
                    latitude: { type: 'number', minimum: -90, maximum: 90 },
                    longitude: { type: 'number', minimum: -180, maximum: 180 },
                    screenX: { type: 'number', minimum: 0, maximum: 1 },
                    screenY: { type: 'number', minimum: 0, maximum: 1 },
                  },
                },
              },
              mode: {
                type: 'string',
                enum: ['walking', 'driving', 'cycling'],
                description: 'For type=route: travel mode for a real street-following route (the app returns distance + time). Pick from the verb the user used ("walk" → walking, "drive" → driving). Defaults to walking.',
              },
              latitude: { type: 'number', minimum: -90, maximum: 90, description: 'Explicit latitude (use only if no good place name exists).' },
              longitude: { type: 'number', minimum: -180, maximum: 180 },
              toTarget: { type: 'string', maxLength: 200, description: 'For type=arrow: the destination place name.' },
              toLatitude: { type: 'number', minimum: -90, maximum: 90 },
              toLongitude: { type: 'number', minimum: -180, maximum: 180 },
              label: { type: 'string', maxLength: 120, description: 'Short caption shown on the map (a few words). Optional.' },
              color: {
                type: 'string',
                enum: ['primary', 'amber', 'cyan', 'green', 'red'],
                description: 'Accent color. primary = neutral, amber = point of interest, cyan = infrastructure, green = confirmed/safe, red = alert.',
              },
              footprint: { type: 'boolean', description: 'For type=area/highlight: trace the real building or campus outline from map data. Defaults true for area.' },
              intent: { type: 'string', enum: ['the_thing', 'around_the_thing'], description: 'For type=area: "the_thing" (default) outlines the place itself (its footprint/boundary); "around_the_thing" highlights a surrounding zone (a buffered radius around it). Infer from phrasing: "the Capitol"/"show me X" → the_thing; "around/near/by X" or "the area around X" → around_the_thing.' },
              entityKind: { type: 'string', enum: ['building', 'compound', 'district', 'street', 'point_feature'], description: 'What KIND of thing the target IS — a fact, not a style choice: building = one structure; compound = campus/grounds/mall/park; district = neighborhood or area of a city; street = a named road/corridor; point_feature = monument/statue/memorial/plaque/fountain or other small point landmark. Set it whenever you know it — it routes the resolver to the right footprint source (point_feature anchors monuments as precise points instead of adopting a nearby building outline).' },
              screenX: { type: 'number', minimum: 0, maximum: 1, description: 'Fallback only: when you cannot name/geocode the place but can SEE it in the latest viewport screenshot, the normalized horizontal position (0=left, 1=right) of the spot. The app converts it back to a real world point under that pixel.' },
              screenY: { type: 'number', minimum: 0, maximum: 1, description: 'Fallback only: normalized vertical position (0=top, 1=bottom) of the spot in the latest viewport screenshot.' },
              toScreenX: { type: 'number', minimum: 0, maximum: 1, description: 'For type=arrow: normalized x of the arrow destination from the screenshot (pixel fallback).' },
              toScreenY: { type: 'number', minimum: 0, maximum: 1, description: 'For type=arrow: normalized y of the arrow destination from the screenshot (pixel fallback).' },
            },
            required: ['type'],
          },
        },
        flyTo: { type: 'boolean', description: 'Also move the camera to frame the first annotation. Default false — leave false if the user is already looking at the spot.' },
        persist: { type: 'boolean', description: 'Keep annotations until cleared (true, default) or let them auto-fade after ~20s (false).' },
      },
      required: ['annotations'],
    },
  },
  {
    type: 'function',
    name: 'clear_annotations',
    description: 'Erase ALL map annotations previously drawn with annotate_map. Call this ONLY when the user EXPLICITLY asks to clear or reset the map. Annotations accumulate and persist across navigation and topic changes by design — never clear on your own initiative.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'move_camera',
    description: 'Direct the camera like a drone operator: orbit the current view target, pan, tilt, or rotate — one bounded nudge (mode=once) or continuous motion until stopped (mode=continuous). Continuous motion also stops on any manual camera input or when a navigation tool runs. Say the RESULTING state when confirming ("Orbiting slowly").',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        motion: { type: 'string', enum: ['orbit', 'pan', 'tilt', 'rotate', 'stop'] },
        direction: { type: 'string', enum: ['left', 'right', 'up', 'down'], description: 'Required except for orbit (defaults right/clockwise) and stop.' },
        speed: { type: 'string', enum: ['slow', 'normal', 'fast'] },
        mode: { type: 'string', enum: ['once', 'continuous'], description: 'once = bounded eased nudge (default); continuous = until stop/manual input.' },
      },
      required: ['motion'],
    },
  },
  {
    type: 'function',
    name: 'fly_route',
    description: 'Cinematic dolly along an EXISTING route annotation (drawn earlier with annotate_map type=route) — flies the street-following path from start to end. Omit label for the newest route. If no route is drawn, this fails with guidance: draw the route first.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        label: { type: 'string', description: 'Match an existing route mark by (partial) label.' },
        speed: { type: 'string', enum: ['slow', 'normal', 'fast'] },
      },
    },
  },
  {
    type: 'function',
    name: 'analyst_query',
    description: 'Answer questions ABOUT the data currently loaded on the map — counts, lists, superlatives, and attribute filters over live layers (flights, military, ships, fires, earthquakes). Examples: "how many flights over Texas", "biggest fire near LA", "which ships are headed to Oakland", "anything above 40,000 feet", "fastest thing in view". Queries ONLY client-side data from ENABLED layers — if the needed layer is off, say so and offer to enable it. For a follow-up about the previous answer\'s set ("which of those is closest?"), set followUp=true and send only the new filters/sort.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        layers: {
          type: 'array',
          items: { type: 'string', enum: ['flights', 'military', 'ais-live-vessels', 'local-firms', 'earthquakes'] },
          description: 'Layers to query. fires/wildfires → local-firms; ships/vessels → ais-live-vessels.',
        },
        scope: {
          type: 'object',
          additionalProperties: false,
          description: 'Spatial scope. Default: view (near the camera). Use kind=region for "over Texas"-style asks; kind=anywhere for global questions.',
          properties: {
            kind: { type: 'string', enum: ['view', 'region', 'radius', 'anywhere'] },
            name: { type: 'string', description: 'For kind=region: a state/country ("Texas", "France") or a named natural region ("the Alps", "Gulf of Mexico").' },
            km: { type: 'number', description: 'For kind=radius.' },
            center: { type: 'object', additionalProperties: false, properties: { lat: { type: 'number' }, lon: { type: 'number' } } },
          },
        },
        filters: {
          type: 'array',
          description: 'Attribute predicates, ANDed. ALTITUDE IS METERS (40,000 ft = 12192). Fields: altitudeM, speedMps, military, onGround, aircraftClass, callsign, operator, routeOrigin, routeDestination, originCountry (flights); speedKts, shipType, destination (ships); frp, confidence (fires); magnitude, depthKm, place (earthquakes).',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              field: { type: 'string' },
              op: { type: 'string', enum: ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'contains'] },
              value: {},
            },
            required: ['field', 'op', 'value'],
          },
        },
        sortBy: { type: 'string', description: 'Field to rank by, or "distance" for nearest-first.' },
        sortDir: { type: 'string', enum: ['asc', 'desc'] },
        limit: { type: 'number' },
        followUp: { type: 'boolean', description: 'true = re-query the PREVIOUS result set instead of fresh data.' },
      },
    },
  },
  {
    type: 'function',
    name: 'next_iss_pass',
    description: "When the user asks when the ISS / the space station will next fly over: returns the next visible ISS pass for the current camera location (or an explicit lat/lon) — rise time (ISO + minutes from now), rise compass direction, peak elevation, and duration. Requires the satellites layer to have loaded its catalog at least once this session; if it hasn't, tell the user to enable the satellites layer and try again.",
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        latitude: { type: 'number', minimum: -90, maximum: 90, description: 'Optional observer latitude. Omit to use the current camera position.' },
        longitude: { type: 'number', minimum: -180, maximum: 180, description: 'Optional observer longitude. Omit to use the current camera position.' },
        minElevationDeg: { type: 'number', minimum: 5, maximum: 60, description: 'Minimum peak elevation (deg) to count as a pass. Default 10.' },
      },
    },
  },
];

/**
 * Load the `ws` constructor once.
 *
 * Node's built-in WebSocket cannot be used here: it has no terminate(), and
 * its close() waits forever for a close frame a black-holed peer never sends
 * (verified in src/data/aisWatchdogTransport.test.mjs). A socket parked in
 * CLOSING keeps holding AISStream's single per-key connection, which is how
 * the reverted watchdog wedged.
 *
 * Loaded lazily rather than imported at the top of this file so a missing
 * optional dependency degrades the vessel feed honestly instead of breaking
 * the whole dev server and build.
 *
 * @returns {Function|null}
 */
function aisWebSocketImpl() {
  if (_aisWebSocketImpl !== undefined) return _aisWebSocketImpl;
  try {
    _aisWebSocketImpl = createRequire(import.meta.url)('ws');
  } catch (error) {
    _aisWebSocketImpl = null;
    console.warn('[AISStream] `ws` is unavailable; the live vessel feed is off.', error?.message || '');
  }
  return _aisWebSocketImpl;
}

/**
 * Resolve the watchdog policy from the environment, once.
 *
 * Read lazily because module evaluation happens before Vite's loadEnv() copies
 * .env into process.env — the reverted watchdog read these at import time and
 * silently ignored every .env value, including its own kill switch.
 *
 * A custom subscription (one harbor, one message type) can be legitimately
 * silent for minutes, so the silence watch only self-arms for the default
 * worldwide subscription. An operator with a narrow filter opts back in by
 * setting AISSTREAM_SILENCE_TIMEOUT_MS to a value sized for that filter; 0 is
 * an explicit kill switch.
 */
function aisWatchdogPolicy() {
  if (_aisWatchdogPolicy) return _aisWatchdogPolicy;
  const customSubscription = Boolean(
    process.env.AISSTREAM_BOUNDING_BOXES || process.env.AISSTREAM_MESSAGE_TYPES,
  );
  const override = parseSilenceTimeoutEnv(
    process.env.AISSTREAM_SILENCE_TIMEOUT_MS,
    (message) => console.warn(message),
  );
  const reportMs = override.kind === 'timeout' ? override.value : AISSTREAM_SILENCE_REPORT_MS;
  _aisWatchdogPolicy = {
    silenceWatch: override.kind === 'off' ? false : (override.kind === 'timeout' || !customSubscription),
    reportMs,
    recycleMs: Math.round(reportMs * AISSTREAM_RECYCLE_RATIO),
    // Overridable so the watchdog can be exercised end-to-end against a local
    // stand-in upstream without opening a connection to AISStream (which
    // allows only one per key).
    url: process.env.AISSTREAM_URL || AISSTREAM_URL,
  };
  return _aisWatchdogPolicy;
}


/**
 * The transport adapter, built on first use and kept for the module lifetime.
 *
 * Never rebuilt: it owns the socket-generation namespace, and a restarted
 * namespace would let a pre-disposal handler act on its successor's socket.
 */
function aisAdapter() {
  if (_aisAdapter) return _aisAdapter;
  _aisAdapter = createAisStreamAdapter({
    createSocket: (url) => {
      const WebSocketCtor = aisWebSocketImpl();
      if (!WebSocketCtor) throw new Error('ws transport unavailable');
      return new WebSocketCtor(url);
    },
    resolveUrl: () => aisWatchdogPolicy().url,
    buildSubscription: aisStreamSubscription,
    ingestEnvelope: ingestAisStreamEnvelope,
    warn: (message) => console.warn(message),
  });
  _aisAdapter.setWatchdogOptions(aisWatchdogBudgets());
  return _aisAdapter;
}

/** Watchdog budgets derived from the resolved environment policy. */
function aisWatchdogBudgets() {
  const policy = aisWatchdogPolicy();
  return {
    staleMs: policy.reportMs,
    recycleAfterMs: policy.recycleMs,
    backoffMs: [...AISSTREAM_BACKOFF_MS],
    downRetryMs: AISSTREAM_DOWN_RETRY_MS,
    authProbeMs: AISSTREAM_AUTH_PROBE_MS,
  };
}

/**
 * Fingerprint the credential so a key change can clear the terminal
 * auth-failed state. Only a truncated digest is kept — never the key.
 */
function aisKeyFingerprint() {
  const key = process.env.AISSTREAM_API_KEY;
  if (!key) return null;
  return createHash('sha256').update(String(key)).digest('hex').slice(0, 12);
}

/**
 * Drive the watchdog once. Called on every /api/ais-live request and on the
 * background interval, so recovery does not depend on browser traffic.
 */
/** Obnova stavu AIS z disku (raz) + periodický zápis. Chyby len do logu — AIS ide ďalej. */
function ensureAisStatePersistence() {
  if (_aisStateRestored || !aisStatePersistEnabled()) return;
  _aisStateRestored = true;
  void readAisStateFile(AIS_STATE_FILE).then((snapshot) => {
    const restored = restoreAisState(snapshot, { vesselMaxAgeMs: AISSTREAM_STALE_MS });
    for (const [mmsi, data] of restored.statics) if (!_aisStreamStatic.has(mmsi)) _aisStreamStatic.set(mmsi, data);
    for (const row of restored.vessels) if (!_aisStreamVessels.has(row.mmsi)) _aisStreamVessels.set(row.mmsi, row);
    for (const [mmsi, pts] of restored.tracks) {
      if (_aisStreamTracks.has(mmsi)) continue;
      for (const p of pts) appendAisTrackSample(mmsi, p.lat, p.lon, p.t);
    }
    if (snapshot) console.log(`[AISStream] stav obnovený z disku: ${restored.vessels.length} polôh, ${restored.statics.length} statických, ${restored.tracks.length} stôp`);
  }).catch((error) => console.warn('[AISStream] obnova stavu zlyhala:', error?.message || error));
  _aisStateSaveTimer = setInterval(() => {
    // 2026-12-10: snímka sa neskladá naraz (serializeAisState + 70 MB reťazec blokovali vlákno ~3 s
    // každé 3 minúty — CPU profil ostrého servera), ale lenivo po časových kúskoch rovno do gzipu.
    // Zápis tak trvá dlhšie; kým beží, ďalší sa nezačne.
    if (_aisStateSaving) return;
    _aisStateSaving = true;
    writeAisStateFile(AIS_STATE_FILE, aisStateSections({ vessels: _aisStreamVessels, statics: _aisStreamStatic, tracks: _aisStreamTracks }))
      .catch((error) => console.warn('[AISStream] zápis stavu zlyhal:', error?.message || error))
      .finally(() => { _aisStateSaving = false; });
  }, AIS_STATE_SAVE_MS);
  _aisStateSaveTimer.unref?.();
  // História lodí, DMA a zdroje navyše (len v službe) — shipServer.
  shipServer().start();
}

function ensureAisStreamConnection() {
  ensureAisStatePersistence();
  const adapter = aisAdapter();
  if (_aisNeedsRearm) {
    // Post-dispose re-arm, now that the restarted server's .env is loaded. The
    // adapter keeps its generation namespace across this.
    _aisNeedsRearm = false;
    adapter.setWatchdogOptions(aisWatchdogBudgets());
  }
  const policy = aisWatchdogPolicy();
  adapter.ensure({
    hasKey: Boolean(process.env.AISSTREAM_API_KEY),
    hasTransport: Boolean(aisWebSocketImpl()),
    silenceWatch: policy.silenceWatch,
    keyFingerprint: aisKeyFingerprint(),
  });
}
/** Status metadata for /api/ais-live, safe to call before the first connect. */
function aisStreamStatusSnapshot() {
  const snapshot = _aisAdapter ? _aisAdapter.snapshot() : null;
  if (snapshot) return snapshot;
  return {
    status: process.env.AISSTREAM_API_KEY ? 'idle' : 'missing-key',
    error: process.env.AISSTREAM_API_KEY ? null : 'AISSTREAM_API_KEY is not set',
    lastMessageAt: null,
    silentForMs: null,
    reconnectAttempt: 0,
    nextAttemptAt: null,
    watchdog: 'armed',
    staleAfterMs: AISSTREAM_SILENCE_REPORT_MS,
  };
}

/**
 * Start the background watchdog tick. Unref'd so it never holds the dev server
 * open, and idempotent so a Vite in-process restart cannot stack intervals.
 */
function startAisStreamWatchdogTick() {
  if (_aisStreamTickTimer) return;
  _aisStreamTickTimer = setInterval(() => {
    try {
      ensureAisStreamConnection();
    } catch (error) {
      console.warn('[AISStream] watchdog tick failed', error?.message || '');
    }
  }, AISSTREAM_TICK_MS);
  _aisStreamTickTimer.unref?.();
}

/**
 * Tear down every timer and socket this module owns.
 *
 * Vite restarts the dev server in-process on a config change while module
 * state survives, so without this each reload stacked another interval and
 * another reconnect chain. The cached policy is dropped too, so a restart
 * re-reads .env.
 *
 * The adapter instance itself is deliberately KEPT: it owns the socket
 * generation namespace, which must stay monotonic across restarts so a
 * pre-disposal handler can never collide with a post-disposal socket.
 */
function disposeAisStream() {
  if (_aisStreamTickTimer) {
    clearInterval(_aisStreamTickTimer);
    _aisStreamTickTimer = null;
  }
  if (_aisAdapter) _aisAdapter.dispose();
  _aisWorldResponseCache.clear(); // až 4 × ~22 MB textu — po zatvorení servera ich nedržať
  // Drop the cached policy and re-arm LAZILY. Re-deriving budgets here would
  // read process.env before the restarted server's loadEnv() has repopulated
  // it, caching the outgoing configuration; the next ensure() runs after that.
  _aisWatchdogPolicy = null;
  _aisNeedsRearm = true;
}

function aisStreamSubscription() {
  return {
    APIKey: process.env.AISSTREAM_API_KEY,
    BoundingBoxes: parseJsonEnv('AISSTREAM_BOUNDING_BOXES', AISSTREAM_DEFAULT_BBOXES),
    FilterMessageTypes: parseCsvOrJsonEnv('AISSTREAM_MESSAGE_TYPES', AISSTREAM_DEFAULT_MESSAGE_TYPES),
  };
}

/**
 * Store one parsed AIS envelope.
 *
 * The return value is the feed's ONLY liveness proof, so it is true strictly
 * when the envelope carried a real AIS record. Malformed frames and error
 * envelopes never reach here — the adapter classifies those — and a JSON
 * object without an MMSI proves nothing about the feed.
 *
 * @param {Object} envelope Parsed, non-error AIS envelope.
 * @returns {boolean} True when an AIS record was recognised.
 */
function ingestAisStreamEnvelope(envelope) {
  // Diagnostika kompresie (audit 2026-09-02): `ws` klient MÁ permessage-
  // deflate defaultne a AISStream ju potvrdzuje v SubscriptionConfirmation —
  // ale potvrdenie doteraz nikto nečítal. Keby vyjednanie niekedy zlyhalo
  // (zmena knižnice, proxy v ceste), celoplanetárny bbox by tiekol
  // nekomprimovaný — to sa musí dozvedieť konzola, nie až účet za pásmo.
  if (envelope?.MessageType === 'SubscriptionConfirmation') {
    const confirmed = envelope?.Message?.CompressionEnabled
      ?? envelope?.Message?.SubscriptionConfirmation?.CompressionEnabled;
    if (confirmed !== true && !_aisCompressionWarned) {
      _aisCompressionWarned = true;
      console.warn('[AISStream] SubscriptionConfirmation bez CompressionEnabled=true — stream tečie nekomprimovaný');
    }
    // Handshake nie je dôkaz AIS dát (liveness pravidlo ostáva nedotknuté).
    return false;
  }
  // Single shared recognition rule (also used by the adapter's tests), so the
  // liveness predicate that ships is the one under test. An envelope carrying
  // only an MMSI is not proof the feed works.
  if (!isRecognizedAisEnvelope(envelope)) return false;

  const messageType = envelope?.MessageType;
  const message = envelope?.Message?.[messageType] || {};
  const metadata = envelope?.MetaData || envelope?.Metadata || {};
  const mmsi = stringValue(metadata.MMSI ?? message.UserID ?? message.UserId ?? message.Mmsi);
  if (!mmsi) return false;

  // ExtendedClassBPositionReport is a POSITION message that also carries
  // static identity (Name/ShipType/Dimension) — persist that side here too,
  // so a Class B vessel's hull size does not depend on a msg 24 arriving.
  const carriesStatic = messageType === 'ShipStaticData'
    || messageType === 'StaticDataReport'
    || messageType === 'ExtendedClassBPositionReport';
  if (carriesStatic) {
    // Every field is sticky (mergeAisStaticFields): msg 24 carries no
    // Destination and no IMO, msg 19 no callsign, msg 24 no draught/ETA —
    // the fields alternate sources and none may wipe another's contribution.
    const dimensions = aisDimensionsMeters(message.Dimension ?? message.ReportB?.Dimension);
    const staticData = mergeAisStaticFields({
      name: vesselNameFromAis(metadata, message, _aisStreamStatic.get(mmsi)),
      type: vesselTypeFromAis(message, _aisStreamStatic.get(mmsi)),
      destination: stringValue(message.Destination),
      imo: stringValue(message.ImoNumber ?? message.IMO),
      callSign: stringValue(message.CallSign ?? message.ReportB?.CallSign),
      lengthM: dimensions.lengthM,
      beamM: dimensions.beamM,
      draughtM: aisDraughtMeters(message.MaximumStaticDraught),
      eta: aisEtaLabel(message.Eta),
    }, _aisStreamStatic.get(mmsi));
    staticData._savedAt = Date.now();
    _aisStreamStatic.set(mmsi, staticData);
    if (_aisStreamStatic.size > AISSTREAM_CACHE_MAX) {
      _aisStreamStatic.delete(_aisStreamStatic.keys().next().value);
    }
    mergeAisStaticIntoLiveVessel(mmsi, staticData);
  }

  // Static envelope metadata repeats an older fix; it must never refresh it.
  if (!isAisPositionMessage(messageType)) return true;
  const lat = numberValue(message.Latitude ?? metadata.latitude ?? metadata.Latitude);
  const lon = numberValue(message.Longitude ?? metadata.longitude ?? metadata.Longitude);
  // A positionless but well-formed record (static data) is still the feed
  // delivering AIS traffic, so it counts as liveness. `aisPositionUsable`
  // range-checks rather than finiteness-checks: AIS encodes "position not
  // available" as latitude 91 / longitude 181, both perfectly finite numbers
  // that used to sail straight through into Cartesian3.fromDegrees.
  if (!aisPositionUsable(lat, lon)) return true;

  const staticData = _aisStreamStatic.get(mmsi) || {};
  const previous = _aisStreamVessels.get(mmsi);
  const rawFixTime = metadata.time_utc ?? metadata.TimeUtc;
  if (!acceptsAisFix(messageType, rawFixTime, previous)) return true;
  const fixTime = aisMeasuredTime(rawFixTime);
  // Position-message kinematics remain sticky when a report uses an AIS
  // unavailable sentinel (102.3 kn / 360° / 511).
  const { speed, course, heading } = mergeAisKinematics({
    sog: message.Sog ?? message.SOG,
    cog: message.Cog ?? message.COG,
    trueHeading: message.TrueHeading ?? message.Heading,
  }, previous);
  // Nav status lives only on Class A position reports; Class B units have no
  // such field, so their rows keep whatever a previous report established
  // (usually nothing). A real transition to 15 ("not defined") honestly
  // clears the state rather than freezing the old one.
  const isClassAPosition = messageType === 'PositionReport';
  const isClassBPosition = messageType === 'StandardClassBPositionReport'
    || messageType === 'ExtendedClassBPositionReport';
  const navStatus = isClassAPosition
    ? aisNavStatusCode(message.NavigationalStatus)
    : (previous?.nav_status ?? null);
  // Fix-quality honesty (pravidlo 2): Timestamp 62/63 mean the position is
  // dead-reckoned or the EPFS is inoperative — the fix is an ESTIMATE and
  // the card must not present it as a measured one.
  const tsSecond = numberValue(message.Timestamp);
  const posEstimated = isClassAPosition || isClassBPosition
    ? tsSecond === 62 || tsSecond === 63
    : (previous?.pos_estimated ?? false);
  _aisStreamVessels.set(mmsi, {
    lat,
    lon,
    name: vesselNameFromAis(metadata, message, staticData) || `MMSI ${mmsi}`,
    mmsi,
    imo: stringValue(message.ImoNumber ?? message.IMO ?? staticData.imo),
    type: vesselTypeFromAis(message, staticData),
    destination: stringValue(message.Destination ?? staticData.destination),
    call_sign: stringValue(staticData.callSign),
    length_m: staticData.lengthM ?? null,
    beam_m: staticData.beamM ?? null,
    draught_m: staticData.draughtM ?? null,
    eta: stringValue(staticData.eta),
    nav_status: navStatus,
    // Rýchlosť otáčania (°/min) nesie len správa triedy A; B a ostatné držia poslednú.
    rate_of_turn: isClassAPosition
      ? aisRateOfTurnDegPerMin(message.RateOfTurn)
      : (previous?.rate_of_turn ?? null),
    ais_class: isClassAPosition ? 'A' : (isClassBPosition ? 'B' : (previous?.ais_class ?? null)),
    pos_estimated: posEstimated,
    speed,
    course,
    heading,
    last_position_UTC: normalizeAisTimestamp(metadata.time_utc ?? metadata.TimeUtc),
    // Use the AIS message's own report time, not server ingest wall-clock —
    // trail spacing and dead reckoning depend on true fix epochs.
    last_position_epoch: aisEpochSeconds(metadata.time_utc ?? metadata.TimeUtc),
    _updatedAt: fixTime,
  });

  appendAisTrackSample(mmsi, lat, lon, aisEpochSeconds(metadata.time_utc ?? metadata.TimeUtc));
  shipServer().recordPosition(mmsi, lat, lon, aisEpochSeconds(metadata.time_utc ?? metadata.TimeUtc), speed, course);

  // Throttled: the sweep walks the entire cache, and this handler runs tens to
  // hundreds of times per second under the worldwide bounding box.
  if (shouldPruneAisCache(_aisStreamLastPruneAt, Date.now(), AISSTREAM_PRUNE_INTERVAL_MS)) {
    pruneAisStreamCache();
  }
  return true;
}

/**
 * Parses an AISStream UTC timestamp into epoch seconds (fallback: now).
 */
function aisEpochSeconds(value) {
  const ms = Date.parse(normalizeAisTimestamp(value));
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : Math.floor(Date.now() / 1000);
}

/**
 * Appends a thinned position sample to a vessel's track ring buffer.
 * Buffers allocate lazily on the second fix (most MMSIs are seen once);
 * samples are kept only when >=AIS_TRACK_MIN_GAP_SEC and
 * >=AIS_TRACK_MIN_MOVE_M from the previous stored sample, so anchored
 * vessels collapse to a single point.
 */
function appendAisTrackSample(mmsi, lat, lon, epochSec) {
  let track = _aisStreamTracks.get(mmsi);
  if (!track) {
    const pending = _aisStreamTrackPending.get(mmsi);
    if (!pending) {
      _aisStreamTrackPending.set(mmsi, { lat, lon, epochSec });
      return;
    }
    // Regresný čas (audit #15): hodiny skočili dozadu — pending sa nahradí
    // novším pozorovaním namiesto večného čakania na wall-clock.
    const pendingDecision = aisTrackSampleDecision(epochSec, pending.epochSec, AIS_TRACK_MIN_GAP_SEC);
    if (pendingDecision === 'reset') {
      _aisStreamTrackPending.set(mmsi, { lat, lon, epochSec });
      return;
    }
    if (pendingDecision === 'skip') return;
    if (approxMetersBetween(pending.lat, pending.lon, lat, lon) < AIS_TRACK_MIN_MOVE_M) return;
    track = {
      lats: new Float32Array(AIS_TRACK_SAMPLES),
      lons: new Float32Array(AIS_TRACK_SAMPLES),
      times: new Uint32Array(AIS_TRACK_SAMPLES),
      head: 0,
      len: 0,
    };
    _aisStreamTracks.set(mmsi, track);
    _aisStreamTrackPending.delete(mmsi);
    writeAisTrackSample(track, pending.lat, pending.lon, pending.epochSec);
    writeAisTrackSample(track, lat, lon, epochSec);
    return;
  }

  const lastIdx = (track.head - 1 + AIS_TRACK_SAMPLES) % AIS_TRACK_SAMPLES;
  const lastEpoch = track.times[lastIdx];
  const decision = aisTrackSampleDecision(epochSec, lastEpoch, AIS_TRACK_MIN_GAP_SEC);
  if (decision === 'skip') return;
  if (decision === 'reset') {
    // Veľká časová regresia (audit #15): stopa by inak mlčala, kým wall-clock
    // nedobehne starý epoch — poctivý reštart ringu od nového pozorovania.
    track.head = 0;
    track.len = 0;
    writeAisTrackSample(track, lat, lon, epochSec);
    return;
  }
  if (approxMetersBetween(track.lats[lastIdx], track.lons[lastIdx], lat, lon) < AIS_TRACK_MIN_MOVE_M) return;
  writeAisTrackSample(track, lat, lon, epochSec);
}

function writeAisTrackSample(track, lat, lon, epochSec) {
  track.lats[track.head] = lat;
  track.lons[track.head] = lon;
  track.times[track.head] = epochSec;
  track.head = (track.head + 1) % AIS_TRACK_SAMPLES;
  track.len = Math.min(track.len + 1, AIS_TRACK_SAMPLES);
}

/**
 * Reads a vessel's accumulated track in chronological order.
 * @returns {Array<{lat:number,lon:number,t:number}>}
 */
function readAisTrack(mmsi) {
  const track = _aisStreamTracks.get(mmsi);
  if (!track || !track.len) return [];
  const samples = [];
  const start = (track.head - track.len + AIS_TRACK_SAMPLES) % AIS_TRACK_SAMPLES;
  for (let i = 0; i < track.len; i++) {
    const idx = (start + i) % AIS_TRACK_SAMPLES;
    samples.push({ lat: track.lats[idx], lon: track.lons[idx], t: track.times[idx] });
  }
  return samples;
}

/** Equirectangular distance approximation — plenty for 25m thinning. */
function approxMetersBetween(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * 111320;
  const dLon = (lon2 - lon1) * 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLon);
}

function mergeAisStaticIntoLiveVessel(mmsi, staticData) {
  const existing = _aisStreamVessels.get(mmsi);
  if (!existing) return;
  if (staticData.name && (!existing.name || existing.name === `MMSI ${mmsi}`)) existing.name = staticData.name;
  if (staticData.type && !existing.type) existing.type = staticData.type;
  if (staticData.destination && !existing.destination) existing.destination = staticData.destination;
  if (staticData.imo && !existing.imo) existing.imo = staticData.imo;
  if (staticData.callSign && !existing.call_sign) existing.call_sign = staticData.callSign;
  if (staticData.lengthM != null && existing.length_m == null) existing.length_m = staticData.lengthM;
  if (staticData.beamM != null && existing.beam_m == null) existing.beam_m = staticData.beamM;
  if (staticData.draughtM != null && existing.draught_m == null) existing.draught_m = staticData.draughtM;
  if (staticData.eta && !existing.eta) existing.eta = staticData.eta;
}

function vesselNameFromAis(metadata, message, staticData = {}) {
  return stringValue(
    metadata.ShipName
      ?? message.Name
      ?? message.ShipName
      ?? message.ReportA?.Name
      ?? staticData.name
  );
}

function vesselTypeFromAis(message, staticData = {}) {
  return stringValue(
    message.Type
      ?? message.ShipType
      ?? message.ReportB?.ShipType
      ?? staticData.type
  );
}

function pruneAisStreamCache() {
  _aisStreamLastPruneAt = Date.now();
  const cutoff = Date.now() - AISSTREAM_STALE_MS;
  for (const [mmsi, row] of _aisStreamVessels) {
    if (row._updatedAt < cutoff) {
      _aisStreamVessels.delete(mmsi);
      _aisStreamTracks.delete(mmsi);
      _aisStreamTrackPending.delete(mmsi);
      // Static identity outlives the position row by design (a vessel that
      // reappears keeps its name), but only while something references it —
      // otherwise this map was the one cache that grew forever, one entry per
      // distinct MMSI ever seen, across a multi-day worldwide session.
      _aisStreamStatic.delete(mmsi);
    }
  }
  // Pending single-fix entries for vessels never seen again must not leak
  const pendingCutoffSec = Math.floor(cutoff / 1000);
  for (const [mmsi, pending] of _aisStreamTrackPending) {
    if (pending.epochSec < pendingCutoffSec) _aisStreamTrackPending.delete(mmsi);
  }
  if (_aisStreamVessels.size <= AISSTREAM_CACHE_MAX) return;
  const keep = new Set(selectAisCoverage(_aisStreamVessels.values(), { limit: AISSTREAM_CACHE_MAX }).rows.map(row => row.mmsi));
  for (const [mmsi] of _aisStreamVessels) {
    if (keep.has(mmsi)) continue;
    _aisStreamVessels.delete(mmsi);
    _aisStreamTracks.delete(mmsi);
    _aisStreamTrackPending.delete(mmsi);
    _aisStreamStatic.delete(mmsi);
  }
}

function newestAisPositionAt(rows) {
  const newest = rows.reduce((best, row) => !best || aisFixTime(row) > aisFixTime(best) ? row : best, null);
  return newest?.last_position_UTC || null;
}

// ---------------------------------------------------------------------------
// Military-installation context proxy
// ---------------------------------------------------------------------------
// This narrow endpoint deliberately does not expose arbitrary Overpass QL to
// the browser. It returns only allow-listed mapped context and rejects global,
// cross-dateline, or oversized requests before touching public OSM mirrors.
const MILITARY_INSTALLATION_CACHE_MS = 5 * 60_000;
const MILITARY_INSTALLATION_STALE_MS = 60 * 60_000;
const MILITARY_INSTALLATION_MAX_CACHE = 80;
const MILITARY_INSTALLATION_MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
/**
 * Upstream element cap. A response that hits it exactly is SATURATED — Overpass
 * truncated, so off-viewport features from the snapped bbox may have crowded out
 * in-viewport ones. Callers re-ask for the exact viewport in that case.
 */
export const MILITARY_INSTALLATION_ELEMENT_CAP = 700;
/**
 * Disk-cache TTL for mapped installations (ms) — 30 days.
 *
 * Field test 2026-08-18: "search nearby sites" was slow because every look
 * around paid a live Overpass round trip, and the 5-minute in-memory tier died
 * with the dev server. Mapped military features change on a survey timescale,
 * not a session one, so a month-old answer is still the right answer — the same
 * reasoning the Overpass proxy already applies to admin boundaries.
 */
const MILITARY_INSTALLATION_DISK_TTL_MS = 30 * 86_400_000;
/** Disk-cache directory for mapped installation payloads. */
const MILITARY_INSTALLATION_DISK_DIR = path.join(process.cwd(), '.gev-cache', 'military-installations');
/**
 * Cache-key grid step in degrees (~5.5 km).
 *
 * The browser sends the raw view rectangle, so every pixel of pan minted a new
 * key and a new upstream query. Snapping the bbox OUTWARD onto a coarse grid
 * makes neighbouring viewports share one entry, and because the snap only ever
 * grows the box, the cached answer is always a superset of what was asked for.
 */
const MILITARY_INSTALLATION_BBOX_STEP_DEG = 0.05;
const _militaryInstallationCache = new Map();
const _militaryInstallationInFlight = new Map();

/**
 * Snap a request bbox outward onto the shared installation cache grid.
 * @param {{south:number, west:number, north:number, east:number}} box
 * @param {number} [stepDeg]
 * @returns {{south:number, west:number, north:number, east:number}}
 */
export function quantizeMilitaryInstallationBox(box, stepDeg = MILITARY_INSTALLATION_BBOX_STEP_DEG) {
  // Round the ratio first: 29.9999/0.05 lands a hair under an exact grid line
  // in binary floating point, which would otherwise snap a whole cell too far.
  const snap = (value, grow) => {
    const cells = Number((value / stepDeg).toFixed(9));
    return Number(((grow > 0 ? Math.ceil(cells) : Math.floor(cells)) * stepDeg).toFixed(6));
  };
  return {
    south: Math.max(-90, snap(box.south, -1)),
    west: Math.max(-180, snap(box.west, -1)),
    north: Math.min(90, snap(box.north, 1)),
    east: Math.min(180, snap(box.east, 1)),
  };
}

/**
 * Stable disk/memory cache key for an installation bbox.
 *
 * The key's precision must match the precision of the bounds the QUERY uses, or
 * two different queries collide on one entry. Snapped boxes live on a 0.05 deg
 * grid, so 3 decimals is exact for them; an `exact=1` request carries the raw
 * viewport at 5 decimals and must be keyed at 5, otherwise two nearby exact
 * viewports would share an answer and the second would be missing the edge
 * strip it just exposed.
 * @param {{south:number, west:number, north:number, east:number}} box
 * @param {number} [decimals]
 */
export function militaryInstallationCacheKey(box, decimals = 3) {
  return [box.south, box.west, box.north, box.east]
    .map((value) => value.toFixed(decimals))
    .join(',');
}

/**
 * Resolve the READ tiers for one installation request, in order: fresh memory,
 * then disk. Returns UPSTREAM when neither can answer.
 *
 * Disk is skipped while a request for this key is already in flight — the
 * caller joins that instead of paying a read. Exported so the tier ORDER is
 * testable against a real temp directory without a Vite server, mirroring
 * resolveOverpassPreflight.
 *
 * @param {object} options
 * @param {string} options.cacheKey
 * @param {Map<string, {payload: object, cachedAt: number}>} options.memoryCache
 * @param {Map<string, Promise>} options.inFlight
 * @param {() => Promise<?{payload: object, cachedAt: number}>} options.readDisk
 * @param {number} [options.now]
 * @param {number} [options.cacheMs]
 * @returns {Promise<{source: 'HIT'|'DISK'|'UPSTREAM', entry: ?object}>}
 */
export async function resolveMilitaryInstallationTier({
  cacheKey,
  memoryCache,
  inFlight,
  readDisk,
  now = Date.now(),
  cacheMs = MILITARY_INSTALLATION_CACHE_MS,
}) {
  const cached = memoryCache.get(cacheKey);
  if (cached && now - cached.cachedAt <= cacheMs) return { source: 'HIT', entry: cached };
  if (inFlight.has(cacheKey)) return { source: 'UPSTREAM', entry: null };
  const disk = await readDisk();
  return disk ? { source: 'DISK', entry: disk } : { source: 'UPSTREAM', entry: null };
}

/**
 * Bring a stored installation entry up to the current payload shape.
 *
 * Entries written before the saturation guard shipped carry no `saturated`
 * field, and the disk TTL is 30 DAYS — so without this a cached, truncated
 * 700-element snapped response would keep skipping the exact-viewport retry for
 * a month, quietly starving in-view sites. Saturation is DERIVED from the
 * element count rather than invalidating those entries, so warm caches survive
 * the upgrade.
 * @param {?{payload: object, cachedAt: number}} entry
 * @returns {?{payload: object, cachedAt: number}}
 */
export function migrateMilitaryInstallationEntry(entry) {
  if (!entry?.payload || typeof entry.payload.saturated === 'boolean') return entry;
  const elements = Array.isArray(entry.payload.elements) ? entry.payload.elements : [];
  return {
    ...entry,
    payload: {
      ...entry.payload,
      saturated: elements.length >= MILITARY_INSTALLATION_ELEMENT_CAP,
    },
  };
}

/** Whether a stored installation entry is still inside its TTL. */
export function militaryInstallationDiskFresh(
  entry,
  maxAgeMs = MILITARY_INSTALLATION_DISK_TTL_MS,
  now = Date.now(),
) {
  if (!entry || !Number.isFinite(entry.cachedAt) || !Array.isArray(entry.payload?.elements)) return false;
  return now - entry.cachedAt <= maxAgeMs;
}

/** Cache key -> stable disk-cache file path. */
export function militaryInstallationDiskPath(cacheKey, dir = MILITARY_INSTALLATION_DISK_DIR) {
  return path.join(dir, `${createHash('sha1').update(cacheKey).digest('hex')}.json`);
}

/**
 * Read a disk-cached installation entry. maxAgeMs Infinity = any age (the
 * serve-stale path when Overpass is down).
 * @returns {Promise<?{payload: object, cachedAt: number}>}
 */
export async function readMilitaryInstallationDisk(
  cacheKey,
  maxAgeMs,
  dir = MILITARY_INSTALLATION_DISK_DIR,
) {
  try {
    const entry = JSON.parse(await fsp.readFile(militaryInstallationDiskPath(cacheKey, dir), 'utf8'));
    if (!militaryInstallationDiskFresh(entry, maxAgeMs)) return null;
    return migrateMilitaryInstallationEntry(entry);
  } catch {
    return null;
  }
}

/**
 * Persist one installation payload ATOMICALLY: serialize to a temp sibling,
 * then rename over the target. A crash or a full disk mid-write leaves the
 * PREVIOUS entry intact — an in-place overwrite would shred the last-good copy
 * and take serve-stale down with it, exactly when it is needed most.
 * @returns {Promise<boolean>} Whether the entry landed.
 */
export async function writeMilitaryInstallationDisk(
  cacheKey,
  entry,
  dir = MILITARY_INSTALLATION_DISK_DIR,
) {
  const target = militaryInstallationDiskPath(cacheKey, dir);
  // Same directory, so the rename is atomic on POSIX rather than a cross-device copy.
  const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(temp, JSON.stringify(entry));
    await fsp.rename(temp, target);
    return true;
  } catch (err) {
    console.warn('[Installations Proxy] disk cache write failed:', err?.message || err);
    await fsp.rm(temp, { force: true }).catch(() => {});
    return false;
  }
}

export function validMilitaryInstallationBox(params) {
  const south = requiredFiniteQueryNumber(params, 'south');
  const west = requiredFiniteQueryNumber(params, 'west');
  const north = requiredFiniteQueryNumber(params, 'north');
  const east = requiredFiniteQueryNumber(params, 'east');
  if (![south, west, north, east].every(Number.isFinite)) return null;
  if (south < -90 || north > 90 || west < -180 || east > 180 || south >= north || west >= east) return null;
  if (north - south > 10 || east - west > 10) return null;
  return { south, west, north, east };
}

function trimMilitaryInstallationCache() {
  while (_militaryInstallationCache.size > MILITARY_INSTALLATION_MAX_CACHE) {
    const oldest = _militaryInstallationCache.keys().next().value;
    if (oldest === undefined) break;
    _militaryInstallationCache.delete(oldest);
  }
}

function militaryInstallationsProxy() {
  async function refresh(box, key) {
    const bbox = `${box.south},${box.west},${box.north},${box.east}`;
    const ql = `[out:json][timeout:20];(nwr["military"~"^(airfield|naval_base|range|barracks|base)$"](${bbox});nwr["landuse"="military"](${bbox}););out center tags geom ${MILITARY_INSTALLATION_ELEMENT_CAP};`;
    const upstream = await fetchOverpassPayload(
      `data=${encodeURIComponent(ql)}`,
      MILITARY_INSTALLATION_MAX_RESPONSE_BYTES,
    );
    if (upstream.status >= 400 || upstream.rateLimited || upstream.runtimeError) {
      throw new Error('Mapped installation upstream unavailable');
    }
    const parsed = JSON.parse(upstream.body);
    const elements = Array.isArray(parsed?.elements)
      ? parsed.elements.slice(0, MILITARY_INSTALLATION_ELEMENT_CAP)
      : [];
    const payload = {
      elements,
      // Honest truncation flag — the client re-asks for its exact viewport so
      // off-view features can never starve in-view ones. The cap travels with
      // the payload so the client never has to hard-code it.
      saturated: elements.length >= MILITARY_INSTALLATION_ELEMENT_CAP,
      elementCap: MILITARY_INSTALLATION_ELEMENT_CAP,
      retrievedAt: new Date().toISOString(),
      status: 'ready',
    };
    const entry = { payload, cachedAt: Date.now() };
    _militaryInstallationCache.set(key, entry);
    trimMilitaryInstallationCache();
    writeMilitaryInstallationDisk(key, entry);
    return payload;
  }

  function install(middlewares) {
    middlewares.use('/api/military-installations', async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return;
      }
      if (!_militaryInstallationsRateLimiter(clientKey(req))) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '5' });
        res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
        return;
      }
      const url = new URL(req.url, 'http://localhost');
      const requested = validMilitaryInstallationBox(url.searchParams);
      if (!requested) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'A non-dateline bbox no larger than 10 degrees is required' }));
        return;
      }
      // Query the SNAPPED box, not the raw viewport: neighbouring views then
      // share one cache entry, and an outward snap always covers what was asked.
      // `exact=1` opts out — the client sends it after a SATURATED snapped
      // response, so a truncated tile can never starve the actual viewport. It
      // is keyed separately so exact and snapped answers never collide.
      const exact = url.searchParams.get('exact') === '1';
      const box = exact ? requested : quantizeMilitaryInstallationBox(requested);
      // Key at the precision the query actually uses (see militaryInstallationCacheKey).
      const key = exact
        ? `exact:${militaryInstallationCacheKey(box, 5)}`
        : militaryInstallationCacheKey(box);
      const now = Date.now();
      const cached = _militaryInstallationCache.get(key);
      const preflight = await resolveMilitaryInstallationTier({
        cacheKey: key,
        memoryCache: _militaryInstallationCache,
        inFlight: _militaryInstallationInFlight,
        readDisk: () => readMilitaryInstallationDisk(key, MILITARY_INSTALLATION_DISK_TTL_MS),
        now,
      });
      if (preflight.source !== 'UPSTREAM') {
        if (preflight.source === 'DISK') {
          _militaryInstallationCache.set(key, preflight.entry);
          trimMilitaryInstallationCache();
        }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'X-Military-Installations': preflight.source });
        res.end(JSON.stringify({ ...preflight.entry.payload, status: 'cached' }));
        return;
      }
      const request = coalesceProxyRequest(
        _militaryInstallationInFlight,
        key,
        () => refresh(box, key),
      );
      try {
        const payload = await request.promise;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Military-Installations': request.shared ? 'INFLIGHT' : 'MISS',
        });
        res.end(JSON.stringify(payload));
      } catch (error) {
        if (cached && now - cached.cachedAt <= MILITARY_INSTALLATION_STALE_MS) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Military-Installations': 'STALE' });
          res.end(JSON.stringify({ ...cached.payload, status: 'stale' }));
          return;
        }
        // Overpass is down: last-good mapped context at ANY age beats an empty
        // layer (the same serve-stale rule the Overpass proxy applies).
        const stale = await readMilitaryInstallationDisk(key, Infinity);
        if (stale) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Military-Installations': 'STALE-DISK' });
          res.end(JSON.stringify({ ...stale.payload, status: 'stale' }));
          return;
        }
        // Príčina do logu (2026-10-11): 503 bez stopy sa nedal diagnostikovať.
        console.warn('[military-installations] Overpass zlyhal a cache je prázdna:', error?.message || error);
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Mapped installation context is temporarily unavailable' }));
      }
    });
  }

  return {
    name: 'military-installations-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

// ---------------------------------------------------------------------------
// Regional cockpit briefing proxy
// ---------------------------------------------------------------------------
const REGIONAL_BRIEF_CACHE_MS = 5 * 60_000;
const REGIONAL_BRIEF_STALE_MS = 60 * 60_000;
const REGIONAL_BRIEF_MAX_CACHE = 120;
const REGIONAL_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const _regionalBriefCache = new Map();
const _regionalBriefInFlight = new Map();
const _regionalBriefRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 90 });
const WEATHER_EFFECTS_CACHE_MS = 5 * 60_000;
const WEATHER_EFFECTS_STALE_MS = 30 * 60_000;
const WEATHER_EFFECTS_MAX_CACHE = 180;
const WEATHER_EFFECTS_MAX_RESPONSE_BYTES = 512 * 1024;
const _weatherEffectsCache = new Map();
const _weatherEffectsInFlight = new Map();
const _weatherEffectsRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 45, globalMax: 120 });
let _nominatimQueue = Promise.resolve();
let _nominatimLastRequestAt = 0;
/**
 * Spoločná fronta Nominatimu (pravidlá: najviac 1 dopyt za sekundu z celej aplikácie) — reverzné
 * geokódovanie kokpitu aj hľadanie miesta /api/geocode (2026-10-05) idú za sebou s odstupom ≥ 1,1 s.
 */
function scheduleNominatim(task) {
  const run = _nominatimQueue.then(async () => {
    const waitMs = Math.max(0, 1100 - (Date.now() - _nominatimLastRequestAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    _nominatimLastRequestAt = Date.now();
    return task();
  });
  _nominatimQueue = run.catch(() => null);
  return run;
}

export function requiredFiniteQueryNumber(params, key) {
  const value = params.get(key);
  if (value === null || value.trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function validRegionalPoint(params) {
  const latitude = requiredFiniteQueryNumber(params, 'latitude');
  const longitude = requiredFiniteQueryNumber(params, 'longitude');
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
  return { latitude, longitude };
}

function trimRegionalBriefCache() {
  while (_regionalBriefCache.size > REGIONAL_BRIEF_MAX_CACHE) {
    const oldest = _regionalBriefCache.keys().next().value;
    if (oldest === undefined) break;
    _regionalBriefCache.delete(oldest);
  }
}

function trimWeatherEffectsCache() {
  while (_weatherEffectsCache.size > WEATHER_EFFECTS_MAX_CACHE) {
    const oldest = _weatherEffectsCache.keys().next().value;
    if (oldest === undefined) break;
    _weatherEffectsCache.delete(oldest);
  }
}

async function fetchRegionalJson(url, {
  headers = {},
  timeoutMs = 9000,
  maxBytes = REGIONAL_MAX_RESPONSE_BYTES,
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers });
    if (!response.ok) throw new Error(`Upstream returned ${response.status}`);
    return readResponseJsonCapped(response, maxBytes);
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchRegionalText(url, {
  headers = {},
  timeoutMs = 9000,
  maxBytes = REGIONAL_MAX_RESPONSE_BYTES,
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers });
    if (!response.ok) throw new Error(`Upstream returned ${response.status}`);
    return readResponseTextCapped(response, maxBytes);
  } finally {
    clearTimeout(timeout);
  }
}

const RSS_NAMED_ENTITIES = Object.freeze({ apos: "'", nbsp: ' ', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' });
const rssCodePoint = (cp, fallback) => (Number.isInteger(cp) && cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : fallback);
function decodeRssText(value) {
  return String(value || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    // Číselné a bežné pomenované entity — The Times of Israel a Haaretz kódujú
    // úvodzovky dvakrát („&amp;#8216;", „&#x27;"), v titulkoch ostávali ako text
    // (BLÍZKY VÝCHOD etapa 3, 2026-09-26).
    .replace(/&#(\d{1,7});/g, (m, d) => rssCodePoint(Number(d), m))
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => rssCodePoint(parseInt(h, 16), m))
    .replace(/&(apos|nbsp|lsquo|rsquo|ldquo|rdquo|ndash|mdash|hellip);/g, (m, n) => RSS_NAMED_ENTITIES[n] || m)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function rssTag(block, tag) {
  return decodeRssText(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block)?.[1] || '');
}

function normalizeRssArticles(xml, limit = 5) {
  const seen = new Set();
  const articles = [];
  // `<item rdf:about="…">` je RSS 1.0 (DW), preto voliteľné atribúty na <item>.
  for (const match of String(xml || '').matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const item = match[1];
    const title = rssTag(item, 'title').slice(0, 180);
    const url = rssTag(item, 'link');
    let parsedUrl;
    try { parsedUrl = new URL(url); } catch { continue; }
    if (!title || !['http:', 'https:'].includes(parsedUrl.protocol)) continue;
    const source = rssTag(item, 'source');
    // `<source url="https://vydavatel.tld">Meno</source>` (Google News): `url` odkazu je
    // presmerovanie news.google.com a `source` je zobrazované meno, takže sankčný
    // blocklist by vydavateľa nikdy nespoznal — host vydavateľa ide zvlášť (2026-09-26).
    let sourceHost = null;
    const sourceUrl = /<source\b[^>]*\burl="([^"]+)"/i.exec(item)?.[1];
    if (sourceUrl) { try { sourceHost = new URL(sourceUrl.replace(/&amp;/g, '&')).hostname.replace(/^www\./, '') || null; } catch { sourceHost = null; } }
    const signature = `${title.toLowerCase()}|${source.toLowerCase() || parsedUrl.hostname}`;
    if (seen.has(signature)) continue;
    seen.add(signature);
    const rawDate = rssTag(item, 'pubDate') || rssTag(item, 'dc:date');
    // Obrázok z feedu (media:content / enclosure obrázka) a krátky popis —
    // situačné karty ich používajú podľa pravidiel zdroja (UKRAJINA 2026-09-19).
    // Viac media:content (Guardian: 140 px a 460 px) → najširší (UKRAJINA 2026-09-19).
    let mediaUrl = null; let mediaWidth = -1;
    for (const mc of item.matchAll(/<media:content\b([^>]*)>/gi)) {
      const u = /url="([^"]+)"/i.exec(mc[1])?.[1]; if (!u) continue;
      const w = Number(/width="(\d+)"/i.exec(mc[1])?.[1] || 0);
      if (w > mediaWidth) { mediaUrl = u; mediaWidth = w; }
    }
    if (!mediaUrl) mediaUrl = /<enclosure[^>]+type="image\/[^"]*"[^>]+url="([^"]+)"/i.exec(item)?.[1] || /<enclosure[^>]+url="([^"]+)"[^>]+type="image\/[^"]*"/i.exec(item)?.[1] || null;
    if (mediaUrl) mediaUrl = mediaUrl.replace(/&amp;/g, '&');
    articles.push({
      title,
      url: parsedUrl.href,
      domain: source || parsedUrl.hostname.replace(/^www\./, ''),
      sourceHost,
      publishedAt: Number.isNaN(Date.parse(rawDate)) ? null : new Date(rawDate).toISOString(),
      sourceCountry: null,
      image: mediaUrl && /^https?:\/\//.test(mediaUrl) ? mediaUrl : null,
      description: rssTag(item, 'description').slice(0, 300),
    });
    if (articles.length >= limit) break;
  }
  return articles;
}

function fetchRegionalPlace(point) {
  const task = _nominatimQueue.then(async () => {
    const waitMs = Math.max(0, 1100 - (Date.now() - _nominatimLastRequestAt));
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    _nominatimLastRequestAt = Date.now();
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: point.latitude.toFixed(5),
      lon: point.longitude.toFixed(5),
      zoom: '10',
      addressdetails: '1',
      'accept-language': 'en',
    });
    const payload = await fetchRegionalJson(`https://nominatim.openstreetmap.org/reverse?${params}`, {
      headers: {
        'User-Agent': 'GodsEyeView/0.1 (+https://github.com/bilawalsidhu/gods-eye-view)',
        Referer: 'https://github.com/bilawalsidhu/gods-eye-view',
      },
    });
    return normalizeRegionalPlace(payload);
  });
  _nominatimQueue = task.catch(() => null);
  return task;
}

async function fetchRegionalNews(place) {
  const query = place?.locality || place?.region || place?.country;
  if (!query) return { status: 'unavailable', query: null, articles: [], source: null };
  const rssParams = new URLSearchParams({
    q: String(query).replace(/["\\]/g, ' ').trim(),
    hl: 'en-US',
    gl: 'US',
    ceid: 'US:en',
  });
  try {
    const xml = await fetchRegionalText(`https://news.google.com/rss/search?${rssParams}`, {
      headers: { 'User-Agent': 'GodsEyeView/0.1' },
      timeoutMs: 12_000,
    });
    const articles = normalizeRssArticles(xml, 5);
    if (articles.length) return { status: 'ready', query, articles, source: 'Google News RSS' };
  } catch { /* fall through to the existing free index */ }
  const params = new URLSearchParams({
    query: `"${String(query).replace(/["\\]/g, ' ').trim()}"`,
    mode: 'artlist',
    format: 'json',
    maxrecords: '5',
    sort: 'datedesc',
    timespan: '48h',
  });
  try {
    // Tá istá brána GDELT ako situačné správy (2026-10-03) — inak sa zrážali na limite 1/5 s.
    const gated = await sharedGdeltGate().run(() => fetchRegionalJson(`https://api.gdeltproject.org/api/v2/doc/doc?${params}`, {
      headers: { 'User-Agent': 'GodsEyeView/0.1' },
      timeoutMs: 12_000,
    }));
    if (gated.skipped) return { status: 'unavailable', query, articles: [], source: null };
    const payload = gated.value;
    const articles = normalizeRegionalArticles(payload, 5);
    return { status: articles.length ? 'ready' : 'empty', query, articles, source: 'GDELT fallback' };
  } catch {
    return { status: 'unavailable', query, articles: [], source: null };
  }
}

async function fetchRegionalWeather(point) {
  const params = new URLSearchParams({
    latitude: point.latitude.toFixed(5),
    longitude: point.longitude.toFixed(5),
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,visibility',
    timezone: 'UTC',
  });
  try {
    const payload = await fetchRegionalJson(`https://api.open-meteo.com/v1/forecast?${params}`, {
      maxBytes: WEATHER_EFFECTS_MAX_RESPONSE_BYTES,
    });
    return normalizeRegionalWeather(payload);
  } catch {
    return null;
  }
}

/** True when at least one regional source produced usable data. */
export function regionalBriefHasAnySource({ place, weather, news } = {}) {
  return Boolean(place || weather || (news && news.status !== 'unavailable'));
}

function regionalBriefProxy() {
  async function refresh(point, key) {
    const [placeResult, weatherResult] = await Promise.allSettled([
      fetchRegionalPlace(point),
      fetchRegionalWeather(point),
    ]);
    const place = placeResult.status === 'fulfilled' ? placeResult.value : null;
    const weather = weatherResult.status === 'fulfilled' ? weatherResult.value : null;
    const news = await fetchRegionalNews(place);
    if (!regionalBriefHasAnySource({ place, weather, news })) {
      throw new Error('All regional briefing sources unavailable');
    }
    const payload = {
      status: place && weather && news.status !== 'unavailable' ? 'ready' : 'partial',
      retrievedAt: new Date().toISOString(),
      coordinates: point,
      place,
      placeStatus: place ? 'ready' : 'unavailable',
      weather,
      weatherStatus: weather ? 'ready' : 'unavailable',
      newsStatus: news.status,
      newsQuery: news.query,
      newsSource: news.source,
      articles: news.articles,
    };
    _regionalBriefCache.set(key, { payload, cachedAt: Date.now() });
    trimRegionalBriefCache();
    return payload;
  }

  function install(middlewares) {
    middlewares.use('/api/regional-brief', async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return;
      }
      if (!_regionalBriefRateLimiter(clientKey(req))) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '10' });
        res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
        return;
      }
      const url = new URL(req.url || '', 'http://localhost');
      const point = validRegionalPoint(url.searchParams);
      if (!point) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Valid latitude and longitude are required' }));
        return;
      }
      const key = `${(Math.round(point.latitude * 10) / 10).toFixed(1)},${(Math.round(point.longitude * 10) / 10).toFixed(1)}`;
      const now = Date.now();
      const cached = _regionalBriefCache.get(key);
      if (cached && now - cached.cachedAt <= REGIONAL_BRIEF_CACHE_MS) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60', 'X-Regional-Brief': 'HIT' });
        res.end(JSON.stringify({ ...cached.payload, status: 'cached' }));
        return;
      }
      const request = coalesceProxyRequest(_regionalBriefInFlight, key, () => refresh(point, key));
      try {
        const payload = await request.promise;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Regional-Brief': request.shared ? 'INFLIGHT' : 'MISS',
        });
        res.end(JSON.stringify(payload));
      } catch {
        if (cached && now - cached.cachedAt <= REGIONAL_BRIEF_STALE_MS) {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Regional-Brief': 'STALE' });
          res.end(JSON.stringify({ ...cached.payload, status: 'stale' }));
          return;
        }
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Regional briefing is temporarily unavailable' }));
      }
    });
  }

  return {
    name: 'regional-brief-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

/**
 * Výstrahy SHMÚ po okresoch (2026-10-08): GET /api/weather-warnings → { warnings[], fetchedAt, stale? }.
 * MeteoAlarm feeds-slovakia (SHMÚ CAP), cache 5 min a spojené dopyty v src/data/weatherWarningsService.js,
 * per-IP strop ako ostatné verejné proxy.
 */
const _weatherWarningsService = createWeatherWarningsService();
const _weatherWarningsRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 240 });
/**
 * Merania automatických staníc SHMÚ (2026-10-08): GET /api/shmu-stations → { stations[], observedAt, fetchedAt, stale? }.
 * opendata.shmu.sk climate/now (CC BY 4.0) cez rovnaký TLS medzičlánok ako radar (config/ca/), cache 5 min
 * a spojené dopyty v src/data/shmuStationsService.js, per-IP strop.
 */
const _shmuStationsRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 30, globalMax: 240 });
/**
 * Zrážkový radar Európy — kompozit EUMETNET OPERA (2026-10-08): GET /api/opera/radar → meta v tvare radaru SHMÚ,
 * GET /api/opera/radar/frame/<iso>.png → snímka (immutable). Verejné úložisko MeteoGate Open Radar Data bez kľúča
 * (CC BY 4.0) — od 2026-12-11 hlavné EUMETSAT + záloha ECMWF (src/data/operaRadar.js OPERA_BASES); dekódovanie ODIM + prepočet LAEA vo vlákne (src/data/operaRadarWorker.js), kruh 12 snímok
 * (2 h) v pamäti aj na disku .gev-cache/opera-radar-v3, nová snímka najviac raz za 10 min (src/data/operaRadarService.js).
 */
const _operaRadarRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 60, globalMax: 600 });
function operaRadarProxy() {
  const MAX_BYTES = 12 * 1024 * 1024;
  // v2 (2026-10-08): vyhladené snímky vo WebP; v3 (2026-10-09): mriežka 0,035° a 2 h — staršie sa nenačítajú.
  const dir = path.join(process.cwd(), '.gev-cache', 'opera-radar-v3');
  const fetchBuffer = (url) => new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': 'OKO opera-radar (okolive.sk; 1 file / 10 min)' } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); resolve({ status: res.statusCode }); return; }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => { n += c.length; if (n > MAX_BYTES) { req.destroy(new Error('OPERA: oversized')); return; } chunks.push(c); });
      res.on('end', () => { const b = Buffer.concat(chunks); resolve({ status: 200, buffer: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }); });
      res.on('error', reject);
    });
    req.setTimeout(60_000, () => req.destroy(new Error('OPERA: timeout')));
    req.on('error', reject);
  });
  const fileOf = (iso) => path.join(dir, `${String(iso).replace(/[:]/g, '')}.png`);
  const store = {
    async load() {
      const meta = JSON.parse(await fsp.readFile(path.join(dir, 'ring.json'), 'utf8'));
      const out = [];
      for (const m of meta) { try { out.push({ ...m, png: await fsp.readFile(fileOf(m.iso)) }); } catch { /* chýba */ } }
      return out;
    },
    async save(frame, ring) {
      await fsp.mkdir(dir, { recursive: true });
      await fsp.writeFile(fileOf(frame.iso), frame.png);
      await fsp.writeFile(path.join(dir, 'ring.json'), JSON.stringify(ring.map(({ iso, mime, bounds, echoPixels }) => ({ iso, mime, bounds, echoPixels }))));
      const keep = new Set(ring.map((f) => path.basename(fileOf(f.iso))));
      for (const name of await fsp.readdir(dir)) if (name.endsWith('.png') && !keep.has(name)) await fsp.unlink(path.join(dir, name)).catch(() => {});
    },
  };
  const service = createOperaRadarService({ fetchBuffer, decode: (buf) => decodeOperaInWorker(buf), store });
  function install(middlewares) {
    middlewares.use('/api/opera/radar', async (req, res) => {
      const sendJson = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
      if (req.method !== 'GET') return sendJson(405, { ok: false, error: 'Method Not Allowed' });
      if (!_operaRadarRateLimiter(clientKey(req))) return sendJson(429, { ok: false, error: 'Rate limit exceeded' });
      try {
        // Studený štart čaká len na PRVÚ snímku (~4 s), zvyšok hodiny sa doplní na pozadí; inak odpoveď ide hneď.
        service.ensureFresh();
        if (!service.hasFrames()) await service.whenAnyFrame();
        const subPath = String(req.url || '').split('?')[0];
        if (subPath === '/health') {
          // Stráženie (admin): vzorka každých 10 min zároveň drží radar čerstvý aj bez návštevníkov.
          const h = radarHealth(service.meta()?.iso || null);
          // 2026-12-11: pri výpadku aj príčina („no new composite at <zdroje> since …"), nielen vek snímky.
          const detail = h.ok ? null : service.stats().lastError;
          return sendJson(h.ok ? 200 : 503, detail ? { ...h, detail } : h);
        }
        if (subPath.startsWith('/frame/') && subPath.endsWith('.png')) {
          const frame = service.frame(decodeURIComponent(subPath.slice('/frame/'.length, -'.png'.length)));
          if (!frame) return sendJson(404, { ok: false, error: 'frame_gone' });
          res.writeHead(200, { 'Content-Type': frame.mime || 'image/png', 'Cache-Control': 'public, max-age=86400, immutable' });
          return res.end(frame.png);
        }
        const meta = service.meta();
        if (!meta) return sendJson(503, { ok: false, error: 'radar_unavailable', detail: service.stats().lastError });
        return sendJson(200, meta);
      } catch (error) {
        console.warn('[opera-radar] request failed:', error?.message || error);
        return sendJson(500, { ok: false, error: 'radar_proxy_error' });
      }
    });
  }
  return {
    name: 'opera-radar-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

/**
 * Vodné toky SHMÚ (2026-12-11): GET /api/shmu-hydro → { stations[], observedAt, fetchedAt, stale? },
 * GET /api/shmu-hydro/station/<id> → priebeh 10 dní (hodinovo) + modelová predpoveď 48 h + hranice SPA,
 * GET /api/shmu-hydro/health → stav zdroja pre admin (ok = meranie nie staršie ako 2 h). Zdroj: shmu.sk hydrologické spravodajstvo
 * (HTML; podmienky SHMÚ „pre vlastnú potrebu" — rozhodnutie vlastníka, DATA_SOURCES.md). Prehľad najviac raz
 * za 15 min, detail na kliknutie s cache 30 min a stropom 60/h (src/data/shmuHydroService.js), per-IP strop.
 */
const _shmuHydroRateLimiter = makeRateLimiter({ windowMs: 60_000, max: 40, globalMax: 300 });
function shmuHydroProxy() {
  const agent = new https.Agent({ keepAlive: true });
  const MAX_BYTES = 3 * 1024 * 1024;
  const fetchText = (url) => new Promise((resolve, reject) => {
    const req = https.get(url, { agent, headers: { 'user-agent': 'OKO shmu-hydro (okolive.sk; overview cached 15 min, station pages on demand)' } }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); reject(new Error(`SHMÚ hydro HTTP ${res.statusCode}`)); return; }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => { n += c.length; if (n > MAX_BYTES) { req.destroy(new Error('SHMÚ hydro: oversized')); return; } chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.setTimeout(25_000, () => req.destroy(new Error('SHMÚ hydro: timeout')));
    req.on('error', reject);
  });
  let meta = null;
  const loadMeta = () => {
    // Chýbajúci alebo pokazený súbor sa neukladá ako {} navždy — skúsi sa znova pri ďalšom dopyte.
    if (!meta) {
      try { meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'hydro-stations', 'shmu-hydro.json'), 'utf8')); } catch { return {}; }
    }
    return meta;
  };
  const service = createShmuHydroService({ fetchText, meta: loadMeta });
  function install(middlewares) {
    middlewares.use('/api/shmu-hydro', async (req, res) => {
      const send = (status, obj, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(obj));
      };
      if (req.method !== 'GET') return send(405, { error: 'Method Not Allowed' });
      if (!_shmuHydroRateLimiter(clientKey(req))) return send(429, { error: 'Rate limit exceeded' }, { 'Retry-After': '10' });
      const sub = String(req.url || '').split('?')[0];
      try {
        const station = /^\/station\/([^/]+)$/.exec(sub);
        if (station) {
          const r = await service.station(decodeURIComponent(station[1]));
          if (r.status !== 200) return send(r.status, { error: r.error }, { 'Cache-Control': 'no-store' });
          return send(200, r.payload, { 'Cache-Control': 'public, max-age=300', 'X-Shmu-Hydro': r.cache || '' });
        }
        const result = await service.get();
        if (sub === '/health') {
          const h = result.status === 200 ? stationsHealth(result.payload?.observedAt, Date.now(), 120) : { ok: false, reason: result.error };
          return send(h.ok ? 200 : 503, h, { 'Cache-Control': 'no-store' });
        }
        if (sub !== '/' && sub !== '') return send(404, { error: 'not_found' });
        if (result.status !== 200) return send(result.status, { error: result.error }, { 'Cache-Control': 'no-store' });
        return send(200, result.payload, { 'Cache-Control': 'public, max-age=120', 'X-Shmu-Hydro': result.cache || '' });
      } catch (error) {
        console.warn('[shmu-hydro] request failed:', error?.message || error);
        return send(500, { error: 'hydro_proxy_error' });
      }
    });
  }
  return {
    name: 'shmu-hydro-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function shmuStationsProxy() {
  let extraCa = null;
  try { extraCa = fs.readFileSync(path.join(__dirname, 'config', 'ca', 'sectigo-public-server-authentication-ca-dv-r36.pem'), 'utf8'); } catch { /* len systémové korene */ }
  const agent = new https.Agent({ keepAlive: true, ca: extraCa ? [...tls.rootCertificates, extraCa] : undefined });
  const MAX_BYTES = 4 * 1024 * 1024;
  const fetchText = (url) => new Promise((resolve, reject) => {
    const req = https.get(url, { agent, headers: { 'user-agent': 'OKO shmu-stations (okolive.sk; cached 5 min)' } }, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); reject(new Error(`SHMÚ HTTP ${res.statusCode}`)); return; }
      const chunks = [];
      let n = 0;
      res.on('data', (c) => { n += c.length; if (n > MAX_BYTES) { req.destroy(new Error('SHMÚ: oversized')); return; } chunks.push(c); });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.setTimeout(20_000, () => req.destroy(new Error('SHMÚ: timeout')));
    req.on('error', reject);
  });
  let meta = null;
  const loadMeta = () => {
    if (!meta) meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'meteo-stations', 'shmu-aws.json'), 'utf8'));
    return meta;
  };
  const service = createShmuStationsService({ fetchText, meta: loadMeta });
  function install(middlewares) {
    middlewares.use('/api/shmu-stations', async (req, res) => {
      const send = (status, obj, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(obj));
      };
      if (req.method !== 'GET') return send(405, { error: 'Method Not Allowed' });
      if (!_shmuStationsRateLimiter(clientKey(req))) return send(429, { error: 'Rate limit exceeded' }, { 'Retry-After': '10' });
      const result = await service.get();
      if (String(req.url || '').split('?')[0] === '/health') {
        const h = result.status === 200 ? stationsHealth(result.payload?.observedAt) : { ok: false, reason: result.error };
        return send(h.ok ? 200 : 503, h, { 'Cache-Control': 'no-store' });
      }
      if (result.status !== 200) return send(result.status, { error: result.error }, { 'Cache-Control': 'no-store' });
      return send(200, result.payload, { 'Cache-Control': 'public, max-age=120', 'X-Shmu-Stations': result.cache || '' });
    });
  }
  return {
    name: 'shmu-stations-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function weatherWarningsProxy() {
  function install(middlewares) {
    middlewares.use('/api/weather-warnings', async (req, res) => {
      const send = (status, obj, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
        res.end(JSON.stringify(obj));
      };
      if (req.method !== 'GET') return send(405, { error: 'Method Not Allowed' });
      if (!_weatherWarningsRateLimiter(clientKey(req))) return send(429, { error: 'Rate limit exceeded' }, { 'Retry-After': '10' });
      const result = await _weatherWarningsService.get();
      if (String(req.url || '').split('?')[0] === '/health') {
        const h = warningsHealth(result);
        return send(h.ok ? 200 : 503, h, { 'Cache-Control': 'no-store' });
      }
      if (result.status !== 200) return send(result.status, { error: result.error }, { 'Cache-Control': 'no-store' });
      return send(200, result.payload, { 'Cache-Control': 'public, max-age=120', 'X-Weather-Warnings': result.cache || '' });
    });
  }
  return {
    name: 'weather-warnings-proxy',
    configureServer(server) { install(server.middlewares); },
    configurePreviewServer(server) { install(server.middlewares); },
  };
}

function weatherEffectsProxy() {
  async function refresh(point, key) {
    const weather = await fetchRegionalWeather(point);
    if (!weather) throw new Error('Weather observation unavailable');
    const payload = {
      status: 'ready',
      retrievedAt: new Date().toISOString(),
      coordinates: point,
      weather,
    };
    _weatherEffectsCache.set(key, { payload, cachedAt: Date.now() });
    trimWeatherEffectsCache();
    return payload;
  }

  function install(middlewares) {
    middlewares.use('/api/weather-effects', async (req, res) => {
      if (req.method !== 'GET') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return;
      }
      if (!_weatherEffectsRateLimiter(clientKey(req))) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '10' });
        res.end(JSON.stringify({ error: 'Rate limit exceeded' }));
        return;
      }
      const url = new URL(req.url || '', 'http://localhost');
      const point = validRegionalPoint(url.searchParams);
      if (!point) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Valid latitude and longitude are required' }));
        return;
      }
      const key = `${(Math.round(point.latitude * 10) / 10).toFixed(1)},${(Math.round(point.longitude * 10) / 10).toFixed(1)}`;
      const now = Date.now();
      const cached = _weatherEffectsCache.get(key);
      if (cached && now - cached.cachedAt <= WEATHER_EFFECTS_CACHE_MS) {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Weather-Effects': 'HIT',
        });
        res.end(JSON.stringify({ ...cached.payload, status: 'cached' }));
        return;
      }
      const request = coalesceProxyRequest(_weatherEffectsInFlight, key, () => refresh(point, key));
      try {
        const payload = await request.promise;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=60',
          'X-Weather-Effects': request.shared ? 'INFLIGHT' : 'MISS',
        });
        res.end(JSON.stringify(payload));
      } catch {
        if (cached && now - cached.cachedAt <= WEATHER_EFFECTS_STALE_MS) {
          res.writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            'X-Weather-Effects': 'STALE',
          });
          res.end(JSON.stringify({ ...cached.payload, status: 'stale' }));
          return;
        }
        res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Weather effects are temporarily unavailable' }));
      }
    });
  }

  return {
    name: 'weather-effects-proxy',
    configureServer(server) {
      install(server.middlewares);
    },
    configurePreviewServer(server) {
      install(server.middlewares);
    },
  };
}

function parseJsonEnv(key, fallback) {
  const value = process.env[key];
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    console.warn(`[AISStream] Invalid ${key}; using default.`);
    return fallback;
  }
}

function parseCsvOrJsonEnv(key, fallback) {
  const value = process.env[key];
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return value.split(',').map((entry) => entry.trim()).filter(Boolean);
  }
}

function clampInt(value, min, max, fallback) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function stringValue(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

function numberValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizedHeading(value) {
  const heading = numberValue(value);
  return heading !== null && heading >= 0 && heading <= 360 ? heading : null;
}

function normalizeAisTimestamp(value) {
  const text = stringValue(value);
  if (!text) return new Date().toISOString();
  const normalized = text.replace(' +0000 UTC', 'Z').replace(' UTC', 'Z');
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** Časovače upratovania cache upstream terénu — na úrovni modulu, aby reštart Vite servera nezdvojil beh. */
let _skTerrainPruneStartTimer = null;
let _skTerrainPruneTimer = null;

/**
 * SK terén — merge proxy (OKO Fáza 1b, `/api/sk-terrain`).
 *
 * Cesium má jeden terrainProvider a keyless globe stacky už majú celosvetový
 * Re:Earth terén (ELIPSOIDNÉ výšky). SK terén preto svet NENAHRÁDZA
 * (CLAUDE.md: OKO nie je SK-only) — tento endpoint MERGUJE:
 *
 *   layer.json            → Re:Earth (plná globálna availability do z14),
 *                           disk cache s TTL + serve-stale; fallback na
 *                           lokálny CTB layer.json (SK-only degradácia),
 *                           ak upstream nikdy neodpovedal.
 *   {z}/{x}/{y}.terrain   → lokálna DMR dlaždica (.gev-cache/sk-terrain,
 *                           výstup scripts/build-sk-terrain.mjs — gzip na
 *                           disku, preto Content-Encoding: gzip), inak
 *                           passthrough na Re:Earth s write-through disk
 *                           cache (dlaždice sú malé a nemenné).
 *
 * Build orezáva lokálne dlaždice na VNÚTRO dátového footprintu SR, takže
 * hraničné dlaždice vždy servíruje Re:Earth a na hraniciach nevzniká útes
 * z nodata výplne. Bez spusteného buildu je endpoint čistý mirror — klient
 * (mapStackController) si ho vyberá probe-om, produkčný build bez middleware
 * padá na priamy Re:Earth.
 */
function skTerrainProxy() {
  const TILE_DIR = path.join(process.cwd(), '.gev-cache', 'sk-terrain');
  const UPSTREAM_CACHE_DIR = path.join(process.cwd(), '.gev-cache', 'sk-terrain-upstream');
  const LAYER_TTL_MS = 24 * 3_600_000;
  const FETCH_TIMEOUT_MS = 20_000;
  const QUANTIZED_MESH_TYPE = 'application/vnd.quantized-mesh';
  // Strop write-through cache (2026-10-09): od 79da7cb tadiaľ tečie Re:Earth pre celý svet, dovtedy len
  // dev/keyless režimy — bez stropu by priečinok na D: rástol donekonečna.
  const PRUNE_INTERVAL_MS = 3_600_000;
  const PRUNE_STARTUP_DELAY_MS = 15_000;
  /** @type {?{at: number, body: Buffer}} */
  let layerCache = null;
  /** @type {?Promise<Buffer>} single-flight upstream layer.json fetch */
  let layerInflight = null;
  /** @type {?Promise<void>} single-flight upratovanie cache */
  let pruneInflight = null;

  const upstreamTileUrl = ({ z, x, y }) => `${SK_TERRAIN_UPSTREAM_URL}/${z}/${x}/${y}.terrain`;
  const localTilePath = ({ z, x, y }) => path.join(TILE_DIR, String(z), String(x), `${y}.terrain`);
  const upstreamCachePath = ({ z, x, y }) => path.join(UPSTREAM_CACHE_DIR, `${z}-${x}-${y}.terrain`);

  /**
   * Upratanie cache (scripts/lib/skTerrainUpstreamCache.mjs): 2 GB / 30 dní, LRU podľa mtime (zásah
   * dlaždicu „dotkne“). Beží mimo požiadaviek — pri štarte a raz za hodinu — a nikdy neblokuje odpoveď.
   * Limity sa čítajú pri každom behu (loadEnv ich kopíruje do process.env až v config hooku).
   */
  function pruneUpstreamCacheSoon(reason) {
    if (pruneInflight) return pruneInflight;
    pruneInflight = pruneUpstreamCache(UPSTREAM_CACHE_DIR, { limits: upstreamCacheLimits(process.env) })
      .then((r) => {
        if (r.deleted || reason === 'štart') {
          console.log(`[skTerrain] cache upstream (${reason}): zmazaných ${r.deleted} dlaždíc (${formatMb(r.deletedBytes)}), ostáva ${r.kept} dlaždíc (${formatMb(r.keptBytes)})`);
        }
      })
      .catch((error) => console.warn('[skTerrain] upratovanie cache upstream zlyhalo:', error?.message || error))
      .finally(() => { pruneInflight = null; });
    return pruneInflight;
  }

  async function fetchUpstreamLayerJson() {
    const response = await fetch(`${SK_TERRAIN_UPSTREAM_URL}/layer.json`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`upstream layer.json HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }

  /** Merged layer.json: čerstvý upstream, inak stale, inak lokálny CTB. */
  async function resolveLayerJson() {
    const now = Date.now();
    if (layerCache && now - layerCache.at < LAYER_TTL_MS) return layerCache.body;
    if (!layerInflight) {
      layerInflight = fetchUpstreamLayerJson()
        .then((body) => { layerCache = { at: Date.now(), body }; return body; })
        .finally(() => { layerInflight = null; });
    }
    try {
      return await layerInflight;
    } catch (error) {
      if (layerCache) return layerCache.body; // serve-stale
      // Upstream nikdy neodpovedal: SK-only fallback z buildu (svet bude
      // dočasne plochý — horšie než merge, lepšie než žiadny terén).
      const local = await fsp.readFile(path.join(TILE_DIR, 'layer.json')).catch(() => null);
      if (local) {
        console.warn('[skTerrain] Re:Earth layer.json nedostupný — servírujem SK-only fallback:', error?.message || error);
        return local;
      }
      throw error;
    }
  }

  function install(server) {
    if (_skTerrainPruneStartTimer) clearTimeout(_skTerrainPruneStartTimer);
    if (_skTerrainPruneTimer) clearInterval(_skTerrainPruneTimer);
    _skTerrainPruneStartTimer = setTimeout(() => pruneUpstreamCacheSoon('štart'), PRUNE_STARTUP_DELAY_MS);
    _skTerrainPruneStartTimer.unref?.();
    _skTerrainPruneTimer = setInterval(() => pruneUpstreamCacheSoon('hodina'), PRUNE_INTERVAL_MS);
    _skTerrainPruneTimer.unref?.();
    server.middlewares.use('/api/sk-terrain', async (req, res) => {
      const send = (status, headers, body) => {
        if (res.headersSent) return;
        res.writeHead(status, headers);
        res.end(body);
      };
      const pathname = String(req.url || '').split('?')[0];
      try {
        if (pathname === '/layer.json') {
          const body = await resolveLayerJson();
          // Availability overlay lokálneho buildu (úrovne 15+): bez neho
          // Cesium pri upstream maxzoom 14 jemnejšie dlaždice NIKDY nepýta.
          // Overlay sa číta per request — je malý, mení sa len po buildoch
          // a layer.json sa pýta ~raz za session; merge failuje otvorene
          // na upstream telo.
          let out = body;
          try {
            const overlayRaw = await fsp.readFile(path.join(TILE_DIR, 'sk-availability.json'), 'utf8').catch(() => null);
            if (overlayRaw) {
              const mergedLayer = mergeTerrainAvailability(JSON.parse(body.toString('utf8')), JSON.parse(overlayRaw));
              out = Buffer.from(JSON.stringify(mergedLayer));
            }
          } catch (error) {
            console.warn('[skTerrain] availability merge zlyhal — servírujem upstream layer.json:', error?.message || error);
          }
          send(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, out);
          return;
        }
        if (pathname === '/status') {
          const hasLocalBuild = fs.existsSync(path.join(TILE_DIR, 'layer.json'));
          send(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
            JSON.stringify({ ok: true, hasLocalBuild }));
          return;
        }
        const tile = parseTerrainTilePath(pathname);
        if (!tile) {
          send(404, { 'Content-Type': 'text/plain' }, 'not found');
          return;
        }
        // 1) Lokálna DMR dlaždica — CTB ju ukladá gzipnutú, hlavička to prizná.
        const local = await fsp.readFile(localTilePath(tile)).catch(() => null);
        if (local) {
          send(200, {
            'Content-Type': QUANTIZED_MESH_TYPE,
            'Content-Encoding': 'gzip',
            'Cache-Control': 'public, max-age=86400',
            'x-sk-terrain': 'local',
          }, local);
          return;
        }
        // 2) Passthrough na Re:Earth s write-through cache (fetch dekóduje
        //    gzip sám, takže cache aj odpoveď sú surový quantized-mesh).
        const cached = await fsp.readFile(upstreamCachePath(tile)).catch(() => null);
        if (cached) {
          // LRU: dotyk mtime = posledné použitie (strop cache maže najdlhšie nepoužité); bez čakania.
          const touchedAt = new Date();
          fsp.utimes(upstreamCachePath(tile), touchedAt, touchedAt).catch(() => {});
          send(200, {
            'Content-Type': QUANTIZED_MESH_TYPE,
            'Cache-Control': 'public, max-age=86400',
            'x-sk-terrain': 'upstream-cache',
          }, cached);
          return;
        }
        const upstream = await fetch(upstreamTileUrl(tile), {
          headers: req.headers.accept ? { Accept: req.headers.accept } : undefined,
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!upstream.ok) {
          send(upstream.status === 404 ? 404 : 502, { 'Content-Type': 'text/plain' }, 'upstream tile unavailable');
          return;
        }
        const body = Buffer.from(await upstream.arrayBuffer());
        await fsp.mkdir(UPSTREAM_CACHE_DIR, { recursive: true }).catch(() => {});
        await fsp.writeFile(upstreamCachePath(tile), body).catch(() => {});
        send(200, {
          'Content-Type': upstream.headers.get('content-type') || QUANTIZED_MESH_TYPE,
          'Cache-Control': 'public, max-age=86400',
          'x-sk-terrain': 'upstream',
        }, body);
      } catch (error) {
        // Sanitizovaná chyba (proxy baseline) — detail ostáva v server logu.
        console.warn('[skTerrain] request zlyhal:', error?.message || error);
        send(502, { 'Content-Type': 'text/plain' }, 'terrain proxy error');
      }
    });
  }

  return {
    name: 'sk-terrain-proxy',
    configureServer: install,
    configurePreviewServer: install,
  };
}

/**
 * Preloader víru (public/preloaderFlow.js, 2026-09-27) nemá v názve odtlačok ako súbory z balíka —
 * Cloudflare ho drží hodiny v cache a nová verzia by sa u návštevníkov neprejavila. Odkaz v index.html
 * dostane ?v=<odtlačok obsahu>; index.html sám sa necachuje (no-cache), takže zmena sa prejaví hneď.
 */
/**
 * Verzia verejného API v hlavičke (2026-10-01): služba oko-api beží z kópie commitu (scripts/oko-api-release.ps1
 * zapíše súbor RELEASE) — `X-Oko-Release` ukáže, ktorý kód práve odpovedá. Len v role api.
 * @param {{role: string}} serverRole
 * @returns {import('vite').Plugin}
 */
function releaseHeaderPlugin(serverRole) {
  let release = null;
  if (serverRole?.role === 'api') {
    try {
      const text = fs.readFileSync(path.join(__dirname, 'RELEASE'), 'utf8').trim();
      release = /^[0-9a-f]{7,40}$/.test(text) ? text : null;
    } catch { release = null; }
  }
  return {
    name: 'oko-release-header',
    configureServer(server) {
      if (!release) return;
      server.middlewares.use((req, res, next) => { res.setHeader('X-Oko-Release', release); next(); });
    },
  };
}

function preloaderCacheBustPlugin() {
  return {
    name: 'oko-preloader-cache-bust',
    transformIndexHtml(html) {
      let v = '0';
      try {
        v = createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'public', 'preloaderFlow.js'))).digest('hex').slice(0, 10);
      } catch { /* bez súboru bez odtlačku */ }
      return html.replace('src="/preloaderFlow.js"', () => `src="/preloaderFlow.js?v=${v}"`);
    },
  };
}

/**
 * Main Vite configuration factory.
 *
 * Loads .env files via Vite's loadEnv, registers Cesium + local proxy
 * plugins, configures the dev server host/port, and exposes selected
 * API keys to the client as import.meta.env defines.
 */
export default defineConfig(({ mode }) => {
  // Load only this checkout's dotenv files. Shell/Keychain values still win,
  // and no sibling workspace is consulted implicitly.
  const loaded = loadEnv(mode, __dirname, '');
  for (const [key, val] of Object.entries(loaded)) {
    if (process.env[key] === undefined) process.env[key] = val;
  }
  const env = { ...process.env };
  // Rola procesu (2026-10-01, scripts/lib/serverRole.mjs): api = služba oko-api (verejné /api a /s z kópie
  // commitu), proxy = oko-dev bez API pluginov s preposielaním /api a /s, full = všetko ako doteraz.
  const serverRole = resolveServerRole(process.env);
  const apiPlugins = runsApiPlugins(serverRole);
  // Účet (authPlugin) aj kontrola vlastníka pre súkromné časti udalostí — jedna inštancia.
  const accountAuth = apiPlugins ? authPlugin(env) : null;
  _eventsOwnerCheck = accountAuth ? (req, res, opts) => accountAuth.isOwnerRequest(req, res, opts) : null;
  _voiceUserCheck = accountAuth ? (req, res) => accountAuth.isSignedInRequest(req, res) : null;
  // Recovery/profile entry must not load the Cesium engine or map resources.
  const cesiumGlobe = cesium();
  const cesiumHtml = cesiumGlobe.transformIndexHtml;
  // Cesium.js s `defer` + verziou v URL (2026-09-28, štart: preloader čakal na 1,65 MB Cesia;
  // verzia = rok cache na statickom serveri). Detaily v scripts/lib/cesiumHtmlTags.mjs.
  let cesiumVersion = '';
  try { cesiumVersion = JSON.parse(fs.readFileSync(path.join(__dirname, 'node_modules', 'cesium', 'package.json'), 'utf8')).version || ''; } catch { cesiumVersion = ''; }
  cesiumGlobe.transformIndexHtml = function (html, context) {
    if (context.path === '/account.html' || context.path === '/admin.html') return [];
    return versionedDeferredCesiumTags(cesiumHtml.call(this, html, context), cesiumVersion);
  };
  return {
    plugins: [
      noIndexPlugin(),
      originKeepAlivePlugin(),
      // V role proxy (oko-dev s OKO_API_UPSTREAM) sa API pluginy nespúšťajú: záznam histórie, strážca,
      // udalosti a governor kreditov OpenSky bežia len v službe oko-api; /api a /s idú cez server.proxy.
      // adminPlugin (2026-10-03): admin, telemetria, Štúdio — len s API pluginmi; `enforce: 'pre'` = pred proxy.
      ...(apiPlugins ? [releaseHeaderPlugin(serverRole), whereAmIPlugin(), sharePlugin(), flightHistoryProxy(), accountAuth, adminPlugin(env)] : []),
      cesiumGlobe,
      ...(apiPlugins ? [
      // VOĽBY 2026 (2026-10-24): /api/volby — kandidáti MV SR, číselníky a výsledky ŠÚ SR (src/data/volbyService.js).
      volbyPlugin(),
      openSkyProxy(),
      celestrakProxy(),
      tomtomProxy(),
      firmsProxy(),
      shmuRadarProxy(),
      skTerrainProxy(),
      rocketLaunchesProxy(),
      terrainHeightsProxy(),
      adsbdbProxy(),
      airframesProxy(),
      meteoProxy(),
      metarProxy(),
      youtubeLiveProxy(),
      overpassProxy(),
      militaryInstallationsProxy(),
      regionalBriefProxy(),
      weatherEffectsProxy(),
      weatherWarningsProxy(),
      shmuStationsProxy(),
      shmuHydroProxy(),
      operaRadarProxy(),
      cctvProxy(),
      radioBrowserProxy(),
      gbfsProxy(),
      adsbLolProxy(),
      aircraftSearchPlugin(),
      geocodePlugin(),
      aisLiveProxy(),
      aiscastVesselsProxy(),
      // Detail lode z registra (IMO, podrobný typ, rok, GT/DWT) + fotka podľa MMSI (2026-10-10).
      vesselInfoProxy(),
      // Plavebná trasa po mori namiesto priamky (2026-10-11, searoute-js, lokálny výpočet).
      seaRouteProxy({ cacheDir: path.join(__dirname, '.gev-cache', 'searoute') }),
      planespottersProxy(),
      gfwPresenceProxy(),
      logoProxy(),
      gasProxy(),
      powerProxy(),
      oilPricesProxy(),
      ukraineBaseProxy(),
      ukraineReportProxy(),
      // Vrstva DeepState na doméne a dni mimo archívu: GitHub mirrory cyterat +
      // záloha fork lazar-bit (jadro src/data/deepstateMirror.js).
      // Sivá zóna (2026-09-26): celá mapa DeepState z mirroru SmartFinn/wararchive-website má prednosť.
      ukraineEventsProxy({ deepstateMirror: createDeepStateMirror({ mirrors: DEEPSTATE_MIRRORS }), deepstateFullMirror: createDeepStateFullMirror() }),
      mideastEventsProxy(),
      // Normal dlaždice reliéfu pre podklad KARTA (S3 bez CORS, cache navždy).
      reliefTilesProxy(),
      situationNewsProxy(),
      translateProxy(),
      linkImageProxy(),
      imageProxy(),
      earthquakeFeedProxy(),
      trackBackfillProxies(),
      openAiRealtimeProxy(),
      googlePlacesContextProxy(),
      ] : []),
      // Merač zablokovania vlákna (2026-09-30): zaseknutia pár minút po reštarte zatiaľ bez príčiny.
      // Nemá middleware, takže miesto v zozname na nič nevplýva; začiatok aj koniec strážia testy.
      eventLoopWatchPlugin(),
      // Jednorazový CPU profil prvej minúty po štarte — len keď existuje .gev-cache/profile-next-start.
      startupProfilePlugin({ root: __dirname }),
      // CPU profil bežiaceho servera na požiadanie (2026-12-09) — len keď existuje .gev-cache/profile-runtime-<port>.
      runtimeProfilePlugin({ root: __dirname }),
      // Výrez písma ikon (2026-10-31): ?v=<odtlačok> do preloadu v index.html a do @font-face v style.css.
      iconFontCacheBustPlugin({ root: __dirname }),
      // Odkaz na preloader víru s odtlačkom obsahu (Cloudflare cache) — na konci, poradie iných nemení.
      preloaderCacheBustPlugin(),
    ],
    server: {
      host: env.HOST || 'localhost',
      port: parseInt(env.PORT, 10) || 5173,
      // When binding to all interfaces, allow any host; otherwise restrict to local names
      // + the Cloudflare Tunnel hostname okolive.sk (2026-09-28; the older
      // oko.uhrin.digital was retired 2026-09-29): cloudflared on this machine
      // forwards to localhost, the bind stays localhost-only.
      allowedHosts: (env.HOST === '0.0.0.0' || env.HOST === '::')
        ? true
        : ['localhost', '127.0.0.1', '.local', '.okolive.sk'],
      watch: {
        // Runtime caches and QA output live inside the repo but are not
        // source: heavy or mid-write files there (radar PNGs, terrain
        // builds, screenshots) must never feed HMR — a file locked by a
        // downloader makes chokidar throw EBUSY, which KILLS the dev server.
        // .auth-data (2026-10-04): oko-api writes Studio videos there (.auth-data/studio/*.mp4) — a
        // locked mp4 killed oko-dev with EBUSY; the account/admin SQLite and its WAL change constantly.
        // .gev-logs: Realtime debug log appends.
        ignored: ['**/.gev-cache/**', '**/qa-shots/**', '**/.auth-data/**', '**/.gev-logs/**'],
      },
      // api = bez sledovania súborov a HMR (kópia commitu sa nemení), proxy = preposielanie /api a /s.
      ...roleServerOverrides(serverRole),
    },
    // Rola api neslúži stránky — bez prehľadávania a predprípravy závislostí pri štarte (bloky 20–45 s).
    ...(serverRole.role === 'api' ? { optimizeDeps: { noDiscovery: true, include: [] } } : {}),
    // Expose selected API keys to the browser via import.meta.env.*
    define: {
      'import.meta.env.GOOGLE_MAPS_API_KEY': JSON.stringify(env.GOOGLE_MAPS_API_KEY),
      'import.meta.env.CESIUM_ION_TOKEN': JSON.stringify(env.CESIUM_ION_TOKEN),
    },
    build: {
      rollupOptions: { input: { globe: path.resolve(__dirname, 'index.html'), account: path.resolve(__dirname, 'account.html'), admin: path.resolve(__dirname, 'admin.html') } },
      // The Cesium engine bundle is inherently large; raise the warning ceiling
      // so the build log isn't dominated by an expected chunk-size notice.
      chunkSizeWarningLimit: 1500,
    },
  };
});
