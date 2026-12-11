// src/data/shmuHydro.js
// Vodné toky Slovenska (2026-12-11, vlastník: „Voda na Slovensku"): aktuálne vodné stavy ~400 vodomerných staníc
// SHMÚ, stupne povodňovej aktivity (SPA) a trend. Zdroj: shmu.sk hydrologické spravodajstvo — HTML stránky
// (opendata.shmu.sk hydrológiu nemá; DanubeHIS má len 13 staníc SR). Podmienky SHMÚ: „nesmú byť reprodukované
// alebo použité iným spôsobom, ako pre vlastnú potrebu, bez súhlasu SHMÚ" — použité na rozhodnutie vlastníka
// (DATA_SOURCES.md). robots.txt zakazuje /popups/ a /data/ — nepoužívame; prehľad a detail stanice povolené.
//
//  • prehľad `?page=1&id=hydro_vod_all`: stanica (station_id), tok, čas merania (miestny čas Bratislavy),
//    vodný stav v cm, ikona trendu (±5 cm / 3 h), „P" = predpovedná stanica;
//  • detail `…&station_id=<id>`: súradnice (`center_coord`), región, oblasť, hranice 1.–3. SPA v cm,
//    priebeh za 10 dní po 15 min a modelová predpoveď na 48 h (len predpovedné stanice).
// Čisté funkcie bez DOM a Cesia (server, build aj prehliadač).

export const SHMU_HYDRO_PAGE = 'https://www.shmu.sk/sk/?page=1&id=hydro_vod_all';
export const HYDRO_URL = '/api/shmu-hydro';
export const HYDRO_META_URL = '/hydro-stations/shmu-hydro.json';

/** Adresa detailu stanice na shmu.sk. Pure. */
export function hydroStationPageUrl(id) {
  return `${SHMU_HYDRO_PAGE}&station_id=${encodeURIComponent(String(id))}`;
}

const ENTITIES = { amp: '&', nbsp: ' ', quot: '"', lt: '<', gt: '>', apos: "'" };
function decodeHtml(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, k) => ENTITIES[k.toLowerCase()] ?? m);
}
const textOf = (html) => decodeHtml(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

let _dtf = null;
const _offsetByHour = new Map();
/**
 * Posun miestneho času Bratislavy voči UTC v okamihu t (ms). SEČ/SELČ sa prepína vždy na celú hodinu UTC
 * (01:00 UTC), takže posun sa pamätá po hodinách a formátovač je jeden — nový Intl.DateTimeFormat pre každý
 * z ~1 050 bodov priebehu stál 0,5–0,75 s na stránku stanice (zmerané 2026-12-11), na serveri v hlavnom vlákne.
 */
function bratislavaOffsetMs(t) {
  const hour = Math.floor(t / 3600_000);
  const hit = _offsetByHour.get(hour);
  if (hit !== undefined) return hit;
  _dtf ??= new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bratislava', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const start = hour * 3600_000;
  const p = Object.fromEntries(_dtf.formatToParts(new Date(start)).map((x) => [x.type, x.value]));
  const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - start;
  if (_offsetByHour.size > 20_000) _offsetByHour.clear();
  _offsetByHour.set(hour, offset);
  return offset;
}

/** Miestny čas Bratislavy zapísaný ako UTC (ms) → skutočné UTC (ms), aj cez prechody SEČ/SELČ. Pure. */
export function localAsUtcToUtc(asUtc) {
  const first = asUtc - bratislavaOffsetMs(asUtc);
  return asUtc - bratislavaOffsetMs(first);
}

/** „11.12.2026 22:30" (miestny čas Bratislavy) → ms UTC, aj cez letný čas. Pure. */
export function parseLocalTime(text) {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/.exec(String(text || ''));
  if (!m) return NaN;
  return localAsUtcToUtc(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]));
}

const TREND_BY_IMG = { up: 'up', down: 'down', normal_: 'steady', normal: 'steady' };

/**
 * Prehľad vodných stavov → riadky staníc. Región = popis tabuľky (<caption>). Pure.
 * @returns {Array<{id:string, name:string, river:string, region:string|null, at:number, level:number|null,
 *   trend:'up'|'down'|'steady'|null, forecast:boolean, rowSpa:number, inactive:boolean}>}
 */
export function parseHydroOverview(html) {
  const out = [];
  const src = String(html || '');
  // Tabuľky po regiónoch: <caption>Bratislavský región</caption> … </table>
  const tables = src.split(/<table\b/i).slice(1);
  for (const table of tables) {
    const caption = /<caption>([\s\S]*?)<\/caption>/i.exec(table);
    const region = caption ? textOf(caption[1]) : null;
    const body = table.split(/<\/table>/i)[0];
    for (const row of body.split(/<tr\b/i).slice(1)) {
      const idm = /station_id=(\d+)/.exec(row);
      if (!idm) continue;
      const cell = (h) => [...row.matchAll(new RegExp(`<td[^>]*headers="${h}"[^>]*>([\\s\\S]*?)</td>`, 'gi'))].map((m) => m[1]);
      const name = textOf(cell('h_stanica')[0]);
      const river = textOf(cell('h_tok')[0]);
      const at = parseLocalTime(textOf(cell('h_cas_merania')[0]));
      const levelCells = cell('h_vodny_stav');
      const levelText = textOf(levelCells[0]).replace(',', '.');
      const level = /^-?\d+(\.\d+)?$/.test(levelText) ? Number(levelText) : null;
      const trendImg = /\/img\/(?:hladina|hydro)\/(up|down|normal_?)\.gif/i.exec(levelCells.slice(1).join(' '));
      const spaImg = /\/img\/hydro\/([123])st\.gif/i.exec(row);
      out.push({
        id: idm[1],
        name,
        river,
        region,
        at,
        level,
        trend: trendImg ? TREND_BY_IMG[trendImg[1].toLowerCase()] : null,
        forecast: /title="Predpovedná stanica"/i.test(row) || textOf(cell('h_predpovedna_stanica')[0]) === 'P',
        rowSpa: spaImg ? Number(spaImg[1]) : 0,
        // Legenda SHMÚ: biely krúžok (div s border-radius 50 %) = „Stanica nie je aktívna".
        inactive: /border-radius:\s*50%/i.test(row),
      });
    }
  }
  return out;
}

/** Highcharts séria `var <name> = {…data:[[ms,cm],…]}` → [[ms, cm], …]. Pure. */
function chartSeries(html, name) {
  const m = new RegExp(`var ${name}\\s*=\\s*\\{[^]*?data:\\s*(\\[[^;]*?\\]\\])\\s*\\}`).exec(html);
  if (!m) return [];
  try {
    // Highcharts s useUTC: true dostáva MIESTNY čas zapísaný ako UTC (overené 2026-12-11: posledný bod
    // „22:30 UTC" = meranie 22:30 SEČ z prehľadu) → späť na skutočné UTC.
    return JSON.parse(m[1]).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
      .map(([t, v]) => [localAsUtcToUtc(t), v]);
  } catch { return []; }
}

/**
 * Detail stanice → poloha, región, oblasť, hranice SPA [1., 2., 3.] (cm, alebo null), priebeh a predpoveď. Pure.
 */
export function parseHydroDetail(html) {
  const src = String(html || '');
  const coord = /center_coord\s*=\s*\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]/.exec(src);
  const text = textOf(src.replace(/<script[\s\S]*?<\/script>/gi, ' '));
  const spa = [1, 2, 3].map((n) => {
    const m = new RegExp(`Hranica pre ${n}\\. stupeň PA:\\s*(-?\\d+)\\s*cm`).exec(text);
    return m ? Number(m[1]) : null;
  });
  const info = /Informácie o stanici([\s\S]*?)(?:Hydrologické modelové|Načítavam graf|$)/.exec(text);
  const infoText = info ? info[1] : '';
  const pick = (label) => {
    const m = new RegExp(`${label}:\\s*(.+?)(?=\\s+(?:Názov stanice|Tok|Región|Oblasť|Hranica pre)(?=[:\\s])|$)`).exec(infoText);
    return m ? m[1].trim() : null;
  };
  const lat = coord ? Number(coord[1]) : null;
  const lon = coord ? Number(coord[2]) : null;
  const inSk = Number.isFinite(lat) && Number.isFinite(lon) && lat > 47.5 && lat < 49.8 && lon > 16.6 && lon < 22.7;
  return {
    name: pick('Názov stanice'),
    river: pick('Tok'),
    region: pick('Región'),
    area: pick('Oblasť'),
    lat: inSk ? lat : null,
    lon: inSk ? lon : null,
    spa,
    series: chartSeries(src, 'base_serie'),
    forecast: chartSeries(src, 'forecast_serie'),
  };
}

/** Stupeň povodňovej aktivity (0–3) podľa hraníc staníc. Chýbajúca hranica sa preskočí. Pure. */
export function spaLevel(level, spa) {
  if (!Number.isFinite(level) || !Array.isArray(spa)) return 0;
  let out = 0;
  spa.forEach((limit, i) => { if (Number.isFinite(limit) && level >= limit) out = i + 1; });
  return out;
}

/** Koľko cm chýba do 1. SPA (kladné) alebo o koľko je prekročený (záporné); null bez hranice. Pure. */
export function cmToFirstSpa(level, spa) {
  const first = Array.isArray(spa) ? spa[0] : null;
  return Number.isFinite(level) && Number.isFinite(first) ? first - level : null;
}

/** Meranie staršie ako toto je „neaktívne" (stanica nehlási). */
export const HYDRO_STATION_STALE_MS = 6 * 3600_000;

/**
 * Prehľad + metadáta (poloha, hranice) → stanice pre mapu. Stanica bez polohy sa vynechá. SPA = vyššie
 * z ikony v tabuľke a hraníc. Pure.
 */
export function joinHydro(rows, meta, now = Date.now()) {
  const out = [];
  for (const r of rows || []) {
    const m = meta?.[r.id];
    if (!m || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) continue;
    const spa = Array.isArray(m.spa) ? m.spa : [null, null, null];
    const inactive = Boolean(r.inactive) || !Number.isFinite(r.level) || !Number.isFinite(r.at) || now - r.at > HYDRO_STATION_STALE_MS;
    out.push({
      id: r.id,
      name: r.name || m.name,
      river: r.river || m.river,
      region: r.region || m.region || null,
      area: m.area || null,
      lat: m.lat,
      lon: m.lon,
      at: Number.isFinite(r.at) ? r.at : null,
      level: r.level,
      trend: inactive ? null : r.trend,
      forecast: Boolean(r.forecast),
      spa,
      state: inactive ? -1 : Math.max(r.rowSpa || 0, spaLevel(r.level, spa)),
    });
  }
  return out;
}

/** Farba bodu: neaktívna sivá, normál modrá, 1.–3. SPA žltá / oranžová / červená (ako legenda SHMÚ). Pure. */
export function hydroStateColor(state) {
  switch (state) {
    case 3: return '#ff2a2a';
    case 2: return '#ff9900';
    case 1: return '#ffe14d';
    case 0: return '#4fb6ff';
    default: return '#7a8490';
  }
}

/** Šípka trendu do popisku. Pure. */
export function hydroTrendArrow(trend) {
  return trend === 'up' ? '↑' : trend === 'down' ? '↓' : '';
}

/**
 * Priebeh za 10 dní → zhrnutie pre kartu: zmena za 24 h a maximum v okne. Pure.
 */
export function summarizeSeries(series, now = Date.now()) {
  const pts = (series || []).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]));
  if (!pts.length) return null;
  const last = pts.at(-1);
  const dayAgo = [...pts].reverse().find((p) => p[0] <= last[0] - 86_400_000) || null;
  let max = pts[0];
  for (const p of pts) if (p[1] > max[1]) max = p;
  return { last: last[1], lastAt: last[0], change24h: dayAgo ? last[1] - dayAgo[1] : null, max: max[1], maxAt: max[0], fresh: now - last[0] < HYDRO_STATION_STALE_MS };
}

/** Rozdiel (cm) pod ktorým je modelová predpoveď „ustálená". */
export const FORECAST_STEADY_CM = 3;

/**
 * Výhľad MODELOVEJ predpovede od teraz: 'rise' = vrchol neskôr než prvý bod (cm a čas vrcholu), 'fall' = klesá
 * (minimum a jeho čas), 'steady' = rozkmit pod 3 cm (priemer). „Vrchol" v prvom bode klesajúcej predpovede by
 * zavádzal (overené na karte 2026-12-11: „vrchol 140 cm · teraz" pri klesaní). Pure.
 * @returns {{kind:'rise'|'fall'|'steady', level:number, at:number}|null}
 */
export function forecastOutlook(forecast, now = Date.now()) {
  const future = (forecast || []).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]) && p[0] >= now - 3600_000);
  if (future.length < 2) return null;
  const first = future[0];
  let peak = first;
  let low = first;
  for (const p of future) { if (p[1] > peak[1]) peak = p; if (p[1] < low[1]) low = p; }
  if (peak[1] - low[1] < FORECAST_STEADY_CM) return { kind: 'steady', level: Math.round((peak[1] + low[1]) / 2), at: future.at(-1)[0] };
  if (peak[0] > first[0] && peak[1] - first[1] >= FORECAST_STEADY_CM) return { kind: 'rise', level: peak[1], at: peak[0] };
  return { kind: 'fall', level: low[1], at: low[0] };
}
