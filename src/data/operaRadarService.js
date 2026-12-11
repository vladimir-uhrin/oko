// src/data/operaRadarService.js
// Server: kruh posledných snímok radaru OPERA pre /api/opera/radar (2026-10-08). Tvar odpovede je ten istý
// ako pri radare SHMÚ (shmuRadar.js ju prehráva ako slučku), takže klient je spoločný.
//   - novú snímku hľadá najviac raz za 2 min, kandidáti = 10-min časy od „teraz − 10 min" dozadu,
//   - 404 (snímka ešte nie je) sa pamätá 5 min, aby sa ten istý súbor nepýtal stále,
//   - pri studenom štarte doplní kruh až do RING_SIZE snímok (~3,4 MB každá), potom 1 nová za 10 min,
//   - dekódovanie ide cez `decode` (na serveri vlákno operaRadarWorker.js), jedna obnova naraz,
//   - zdroje (OPERA_BASES) po poradí, naposledy úspešný prvý; 404/403 v jednom = skúsi ďalší (2026-12-11),
//   - kruh je časové okno pri najnovšej snímke — po výpadku staré snímky vypadnú a kruh sa doplní nanovo,
//   - keď žiadny zdroj nedá novú snímku a posledná je stará, zapíše to do lastError aj do logu (raz za hodinu):
//     výpadok MeteoGate 11. 11. 2026 bol mesiac tichý, lebo 404 sa bralo ako „snímka ešte nie je".
// Žiadny DOM; fetch, dekódovanie, úložisko a hodiny sa dajú podvrhnúť v testoch.

import { OPERA_BASES, OPERA_STEP_MIN, operaCandidateTimes, operaFileUrl } from './operaRadar.js';

/** 2 h histórie po 10 min (2026-10-09, dlhšia história — pohyb frontu je lepšie vidieť). */
export const OPERA_RING_SIZE = 12;
export const OPERA_CHECK_EVERY_MS = 2 * 60_000;
export const OPERA_MISS_TTL_MS = 5 * 60_000;
export const OPERA_STALE_AFTER_MS = 45 * 60_000;
export const OPERA_ATTRIBUTION = 'EUMETNET OPERA radar composite (CC BY 4.0) via MeteoGate Open Radar Data';
/** Tichý výpadok (žiadna nová snímka v žiadnom zdroji, posledná staršia než 45 min) sa do logu píše raz za hodinu. */
export const OPERA_OUTAGE_LOG_EVERY_MS = 60 * 60_000;

/**
 * @param {{
 *   fetchBuffer: (url: string) => Promise<{status: number, buffer?: ArrayBuffer}>,
 *   decode: (buffer: ArrayBuffer) => Promise<{png: Buffer, bounds: object, echoPixels: number, iso?: string}>,
 *   store?: {load: () => Promise<Array<object>>, save: (frame: object, ring: Array<object>) => Promise<void>},
 *   now?: () => number,
 *   bases?: string[],
 *   log?: (message: string) => void,
 * }} deps
 */
export function createOperaRadarService({ fetchBuffer, decode, store = null, now = () => Date.now(), ringSize = OPERA_RING_SIZE, bases = OPERA_BASES, log = (message) => console.warn(message) }) {
  let frames = []; // { iso, png, bounds, echoPixels }, staré → nové
  let lastCheck = 0;
  let inflight = null;
  let loaded = false;
  const misses = new Map(); // iso → kedy 404
  let upstreamRequests = 0;
  let lastError = null;
  let frameWaiters = []; // čakajú na prvú snímku (studený štart odpovie hneď po nej, zvyšok kruhu sa doplní)
  const wakeWaiters = () => { const w = frameWaiters; frameWaiters = []; for (const fn of w) fn(true); };
  let preferred = 0; // index zdroja, ktorý naposledy dal snímku
  let lastSource = null;
  let lastOutageLog = -Infinity;
  const spanMs = (ringSize + 2) * OPERA_STEP_MIN * 60_000; // toľko kandidátov sa pýta — staršie do kruhu nepatria
  const hosts = () => bases.map((b) => { try { return new URL(b).host; } catch { return b; } }).join(', ');

  /** Jeden súbor zo zdrojov (naposledy úspešný prvý): 200 = snímka, 404/403 = v tom zdroji nie je, iné = skús ďalší. */
  async function fetchFromSources(ms) {
    const order = bases.map((_, i) => i).sort((a, b) => (a === preferred ? -1 : b === preferred ? 1 : a - b));
    let firstError = null;
    let missed = false;
    for (const i of order) {
      const { url } = operaFileUrl(ms, 'DBZH', bases[i]);
      upstreamRequests += 1;
      let res;
      try { res = await fetchBuffer(url); } catch (error) { firstError ||= error; continue; }
      if (res?.status === 200 && res.buffer) { preferred = i; lastSource = bases[i]; return { buffer: res.buffer }; }
      if (res?.status === 404 || res?.status === 403) { missed = true; continue; }
      firstError ||= new Error(`OPERA HTTP ${res?.status}`);
    }
    if (missed) return { miss: true };
    throw firstError || new Error('OPERA: no source');
  }

  async function loadStore() {
    if (loaded || !store) { loaded = true; return; }
    loaded = true;
    try {
      const saved = await store.load();
      if (Array.isArray(saved)) frames = saved.filter((f) => f?.iso && f?.png).sort((a, b) => a.iso.localeCompare(b.iso)).slice(-ringSize);
    } catch { /* prázdny disk */ }
  }

  async function refresh() {
    await loadStore();
    lastCheck = now();
    const have = new Set(frames.map((f) => f.iso));
    const candidates = operaCandidateTimes(now(), ringSize + 2).map((ms) => ({ ms, iso: new Date(ms).toISOString() }));
    // Najnovšia chýbajúca prvá; studený štart (aj po výpadku) doplní kruh smerom dozadu.
    const wanted = frames.length ? candidates.filter((c) => c.iso > (frames.at(-1)?.iso || '')) : candidates;
    let added = 0;
    for (const c of wanted) {
      if (have.has(c.iso)) continue;
      const missAt = misses.get(c.iso);
      if (missAt && now() - missAt < OPERA_MISS_TTL_MS) continue;
      const got = await fetchFromSources(c.ms);
      if (got.miss) { misses.set(c.iso, now()); continue; }
      const frame = await decode(got.buffer);
      const entry = { iso: c.iso, png: frame.png, mime: frame.mime || 'image/png', bounds: frame.bounds, echoPixels: frame.echoPixels };
      // Kruh = okno pri najnovšej snímke: po výpadku by sa inak 2 h prehrávala zmes mesiac starých a nových snímok.
      const merged = [...frames.filter((f) => f.iso !== c.iso), entry].sort((a, b) => a.iso.localeCompare(b.iso));
      const newestMs = Date.parse(merged.at(-1).iso);
      frames = merged.filter((f) => newestMs - Date.parse(f.iso) < spanMs).slice(-ringSize);
      have.add(c.iso);
      added += 1;
      wakeWaiters();
      try { await store?.save(entry, frames); } catch { /* disk je bonus */ }
      if (frames.length >= ringSize) break;
    }
    for (const [iso, at] of misses) if (now() - at > OPERA_MISS_TTL_MS * 4) misses.delete(iso);
    return { added };
  }

  /** Tichý výpadok: nič nové a posledná snímka stará (alebo žiadna) → správa pre stats/health a log raz za hodinu. */
  function outageNote(result) {
    const newest = frames.at(-1)?.iso || null;
    if (result?.added || (newest && now() - Date.parse(newest) <= OPERA_STALE_AFTER_MS)) return null;
    const message = `OPERA: no new composite at ${hosts()} since ${newest || '—'}`;
    if (now() - lastOutageLog >= OPERA_OUTAGE_LOG_EVERY_MS) {
      lastOutageLog = now();
      try { log(`[opera-radar] ${message}`); } catch { /* log je bonus */ }
    }
    return message;
  }

  async function ensureFresh() {
    if (inflight) return inflight;
    if (loaded && now() - lastCheck < OPERA_CHECK_EVERY_MS) return undefined;
    inflight = refresh().finally(wakeWaiters).then((result) => { lastError = outageNote(result); }, (error) => { lastError = String(error?.message || error); }).finally(() => { inflight = null; });
    return inflight;
  }

  const frameUrl = (iso) => `/api/opera/radar/frame/${encodeURIComponent(iso)}.png`;

  return {
    ensureFresh,
    hasFrames: () => frames.length > 0,
    /** Studený štart: vyrieši sa hneď po prvej snímke (alebo po skončení obnovy, ak žiadna nepríde). */
    whenAnyFrame() {
      if (frames.length) return Promise.resolve(true);
      const pending = new Promise((resolve) => frameWaiters.push(resolve));
      // Čakanie sa skončí najneskôr s obnovou, na ktorú sa naviazalo — aj keď práve dobieha alebo sa
      // nespustila (nedávno sa pýtalo a nič nebolo); inak by požiadavka visela naveky (odhalil test).
      Promise.resolve(ensureFresh()).finally(wakeWaiters);
      return pending;
    },
    /** Meta v tvare radaru SHMÚ; null, keď nie je ani jedna snímka. */
    meta() {
      const latest = frames.at(-1);
      if (!latest) return null;
      return {
        ok: true,
        product: 'OPERA DBZH',
        iso: latest.iso,
        bounds: latest.bounds,
        echoPixels: latest.echoPixels,
        stale: now() - Date.parse(latest.iso) > OPERA_STALE_AFTER_MS,
        png: frameUrl(latest.iso),
        attribution: OPERA_ATTRIBUTION,
        frames: frames.map((f) => ({ iso: f.iso, echoPixels: f.echoPixels, png: frameUrl(f.iso) })),
      };
    },
    frame(iso) { return frames.find((f) => f.iso === iso) || null; },
    stats: () => ({ frames: frames.length, upstreamRequests, lastError, misses: misses.size, source: lastSource }),
  };
}
