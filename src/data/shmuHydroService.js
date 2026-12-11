// src/data/shmuHydroService.js
// Server: vodné stavy SHMÚ pre /api/shmu-hydro a detail stanice /api/shmu-hydro/station/<id> (2026-12-11).
// Šetrne k shmu.sk bez ohľadu na počet návštevníkov:
//  • prehľad (jedna stránka ~290 kB, SHMÚ ju obnovuje po 30 min) najviac raz za 15 min, spojené súbežné dopyty,
//    pri výpadku staré dáta do 3 h so `stale`;
//  • detail stanice (priebeh 10 dní + predpoveď 48 h) až keď ho niekto otvorí, cache 30 min na stanicu,
//    najviac 60 detailov za hodinu spolu — nad stropom vráti starý detail alebo 503.
// Polohy a hranice SPA: public/hydro-stations/shmu-hydro.json (scripts/build-shmu-hydro-stations.mjs).
// Žiadny DOM; fetchText a hodiny sa dajú podvrhnúť v testoch.

import { hydroStationPageUrl, joinHydro, parseHydroDetail, parseHydroOverview, SHMU_HYDRO_PAGE, summarizeSeries, forecastOutlook } from './shmuHydro.js';

export const HYDRO_FRESH_MS = 15 * 60_000;
export const HYDRO_STALE_MS = 3 * 3600_000;
export const HYDRO_DETAIL_FRESH_MS = 30 * 60_000;
export const HYDRO_DETAIL_HOURLY_CAP = 60;
export const HYDRO_ATTRIBUTION = 'Vodné stavy: SHMÚ — shmu.sk hydrologické spravodajstvo (operatívne údaje, neprešli korekciou)';

/** Priebeh po 15 min → hodinové body (posledná hodnota v hodine), aby detail vážil ~5 kB. Pure. */
export function hourlySeries(series) {
  const byHour = new Map();
  for (const [t, v] of series || []) byHour.set(Math.floor(t / 3600_000), [t, v]);
  return [...byHour.values()].sort((a, b) => a[0] - b[0]);
}

/**
 * @param {{fetchText: (url: string) => Promise<string>, meta: object|(() => object), now?: () => number}} deps
 */
export function createShmuHydroService({ fetchText, meta, now = () => Date.now() }) {
  let cached = null; // { payload, at }
  let inflight = null;
  let upstreamRequests = 0;
  const details = new Map(); // id → { payload, at }
  const detailInflight = new Map();
  let detailTimes = []; // časy dopytov na detail za poslednú hodinu

  const metaNow = () => (typeof meta === 'function' ? meta() : meta) || {};

  async function fetchOverview() {
    upstreamRequests += 1;
    const rows = parseHydroOverview(await fetchText(SHMU_HYDRO_PAGE));
    if (rows.length < 50) throw new Error(`SHMÚ: prehľad má len ${rows.length} staníc`);
    const stations = joinHydro(rows, metaNow(), now());
    const times = stations.map((s) => s.at).filter(Number.isFinite);
    return {
      source: 'SHMÚ',
      attribution: HYDRO_ATTRIBUTION,
      fetchedAt: new Date(now()).toISOString(),
      observedAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
      total: rows.length,
      stations,
    };
  }

  /** @returns {Promise<{status:number, payload?:object, cache?:string, error?:string}>} */
  async function get() {
    const age = cached ? now() - cached.at : Infinity;
    if (cached && age < HYDRO_FRESH_MS) return { status: 200, payload: cached.payload, cache: 'HIT' };
    if (!inflight) inflight = fetchOverview().finally(() => { inflight = null; });
    try {
      const payload = await inflight;
      cached = { payload, at: now() };
      return { status: 200, payload, cache: 'MISS' };
    } catch (error) {
      if (cached && age < HYDRO_STALE_MS) return { status: 200, payload: { ...cached.payload, stale: true }, cache: 'STALE' };
      return { status: 502, error: String(error?.message || error) };
    }
  }

  async function fetchDetail(id) {
    upstreamRequests += 1;
    detailTimes.push(now());
    const d = parseHydroDetail(await fetchText(hydroStationPageUrl(id)));
    const m = metaNow()[id] || {};
    const spa = d.spa.some(Number.isFinite) ? d.spa : (m.spa || [null, null, null]);
    return {
      id,
      name: d.name || m.name || null,
      river: d.river || m.river || null,
      spa,
      series: hourlySeries(d.series),
      summary: summarizeSeries(d.series, now()),
      forecast: d.forecast,
      outlook: forecastOutlook(d.forecast, now()),
      fetchedAt: new Date(now()).toISOString(),
      page: hydroStationPageUrl(id),
    };
  }

  /** Detail stanice (len známe id z metadát). */
  async function station(rawId) {
    const id = String(rawId || '');
    if (!/^\d{3,6}$/.test(id) || !metaNow()[id]) return { status: 404, error: 'unknown_station' };
    const hit = details.get(id);
    const age = hit ? now() - hit.at : Infinity;
    if (hit && age < HYDRO_DETAIL_FRESH_MS) return { status: 200, payload: hit.payload, cache: 'HIT' };
    detailTimes = detailTimes.filter((t) => now() - t < 3600_000);
    if (!detailInflight.has(id) && detailTimes.length >= HYDRO_DETAIL_HOURLY_CAP) {
      return hit ? { status: 200, payload: { ...hit.payload, stale: true }, cache: 'CAPPED' } : { status: 503, error: 'detail_budget' };
    }
    if (!detailInflight.has(id)) detailInflight.set(id, fetchDetail(id).finally(() => detailInflight.delete(id)));
    try {
      const payload = await detailInflight.get(id);
      details.set(id, { payload, at: now() });
      if (details.size > 150) details.delete(details.keys().next().value);
      return { status: 200, payload, cache: 'MISS' };
    } catch (error) {
      if (hit) return { status: 200, payload: { ...hit.payload, stale: true }, cache: 'STALE' };
      return { status: 502, error: String(error?.message || error) };
    }
  }

  return {
    get,
    station,
    stats: () => ({ upstreamRequests, cachedAt: cached ? new Date(cached.at).toISOString() : null, details: details.size, detailsLastHour: detailTimes.length }),
  };
}
