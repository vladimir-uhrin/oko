// src/data/nowStrip.js — výber udalostí pre pás „Čo sa deje teraz" (2026-11-11, audit UI — krok 3).
//
// Prečo: návštevnosť k 2026-11-11 — 232 zo 414 ľudí odišlo do 30 s a iný deň sa vrátilo len 24. Stránka
// nehovorila, čo sa práve deje; pás dáva 3–5 aktuálnych udalostí so zdrojom a jedným ťuknutím na ne doletí.
//
// Tento modul je ČISTÝ (žiadny DOM, Cesium ani fetch): z odpovedí troch koncových bodov, ktoré server už
// cachuje, vyberie položky a zloží ich text. Verzia 1 má zámerne len tri druhy s vysokou spoľahlivosťou:
//   • quake     — /api/earthquakes/usgs: silné zemetrasenie vo svete za posledných 24 h,
//   • warning   — /api/weather-warnings: výstraha SHMÚ (jedna najzávažnejšia skupina),
//   • ukraine   — /api/ukraine/report: denné hlásenie Generálneho štábu Ukrajiny.
// Text tvrdí len to, čo zdroj: hlásenie GŠ je vždy označené ako oficiálne jednostranné hlásenie, príznak
// tsunami sa nikdy nepíše ako varovanie, čas výstrahy je „od najskoršieho začiatku", nie spoločný koniec.
// Verzia 2 (2026-11-27) pridáva dva druhy a pamäť videných položiek:
//   • quake-sk  — /api/earthquakes/usgs + /emsc: otras, ktorý môže byť citeľný na Slovensku. Rozhoduje
//                 TÁ ISTÁ logika ako push upozornenie (quakeAlert.js slovakiaReach, M ≥ 3, odhad dosahu
//                 z magnitúdy siaha k obci SR) — pás a upozornenie sa nesmú rozísť. Citeľnosť je ODHAD
//                 a čip to hovorí; „na Slovensku" sa netvrdí (stred obce pri hranici to nedokáže), región
//                 je ten, ktorý uvádza zdroj.
//   • ukmto     — /api/mideast/events/ukmto: najzávažnejší námorný incident za 48 h. Je to HLÁSENÁ udalosť
//                 („UKMTO has received a report…"), čip to hovorí; upozornenia a rušenie navigácie nie.
//   • „NOVÉ"    — položka, ktorú návštevník pri minulej návšteve nevidel (nowSeenKeys, isNewItem, nextSeen).
// Stále odložené: smer frontu v titulku, štátny let, výpadok.

import { WARNING_LEVELS, isActiveAt, warningTimeLabel } from './weatherWarnings.js';
import { distanceKm, earthquakeFeltRadiusM, mergeEarthquakeCatalogs } from './earthquakeCatalog.js';
import { QUAKE_ALERT_MIN_MAG, slovakiaReach, solutionIds } from './quakeAlert.js';
import { UKMTO_SITE_URL, ukmtoSlug } from './ukmto.js';

export const NOW_MAX_ITEMS = 5;
export const NOW_MAX_PER_KIND = 2;
const HOUR_MS = 3_600_000;
/** Okno otrasov: posledných 24 h (zhodné s predvoleným obdobím vrstvy Zemetrasenia). */
export const NOW_QUAKE_WINDOW_MS = 24 * HOUR_MS;
/** Hlásenie GŠ vychádza raz denne ráno; staršie než 30 h už nie je „teraz". */
export const NOW_REPORT_WINDOW_MS = 30 * HOUR_MS;
/** Výstraha ohlásená vopred sa ukáže, keď začne do 24 h. */
export const NOW_WARNING_AHEAD_MS = 24 * HOUR_MS;
/** 1. stupeň (žltá) je bežný — do pásu len keď platí aspoň v toľkých okresoch. */
export const NOW_WARNING_YELLOW_MIN_DISTRICTS = 20;
/** Po koľkých minútach bez obnovy je odpoveď zdroja zastaraná. */
export const NOW_STALE_AFTER_MIN = Object.freeze({ quake: 15, warning: 30, ukraine: 26 * 60, ukmto: 90 });

/** Stred Slovenska a najväčšia vzdialenosť jeho obce od stredu (s rezervou; stráži test nad obce-geo.json). */
export const NOW_SK_CENTER = Object.freeze({ lat: 48.67, lon: 19.7 });
export const NOW_SK_RADIUS_KM = 240;
/** Výška kamery nad otrasom pri Slovensku (km) — v zábere ohnisko aj kus Slovenska. */
export const NOW_SK_QUAKE_VIEW_KM = 650;
/** Krajské mestá: 2. pád (quakeAlert.js SK_REFERENCE_CITIES) → 1. pád pre anglický text. */
export const SK_CITY_NOMINATIVE = Object.freeze({
  Bratislavy: 'Bratislava', Trnavy: 'Trnava', Nitry: 'Nitra', 'Trenčína': 'Trenčín',
  'Žiliny': 'Žilina', 'Banskej Bystrice': 'Banská Bystrica', 'Prešova': 'Prešov', 'Košíc': 'Košice',
});

/** Incident UKMTO patrí do pásu, keď sa oň vie najviac 48 h a stal sa najviac pred 7 dňami. */
export const NOW_UKMTO_WINDOW_MS = 48 * HOUR_MS;
export const NOW_UKMTO_MAX_AGE_MS = 7 * 24 * HOUR_MS;
/** Druhy incidentov UKMTO v páse a ich priorita. Upozornenia (advisory) a rušenie navigácie nie — sú bežné. */
export const NOW_UKMTO_PRIORITY = Object.freeze({ hijack: 75, kidnap: 75, attack: 72, boarding: 62, suspicious: 45 });

/** Ako dlho si pamätať videné položky a koľko najviac. */
export const NOW_SEEN_KEEP_MS = 14 * 24 * HOUR_MS;
export const NOW_SEEN_MAX = 200;

const PAGER_RANK = Object.freeze({ red: 3, orange: 2, yellow: 1 });
/**
 * Sila otrasu pre poradie: vyššie z úrovne PAGER a pásma magnitúdy. Čerstvý veľký otras ešte PAGER nemá —
 * bez tohto by M7,8 bez hodnotenia vypadol za dva otrasy M5 so žltou úrovňou.
 */
const quakeRank = (r) => Math.max(PAGER_RANK[r.alert] || 0, r.mag >= 7 ? 3 : r.mag >= 6.5 ? 2 : r.mag >= 6 ? 1 : 0);

/**
 * Stav odpovede zdroja. `fetchedAt` je epocha v ms (otrasy, hlásenie GŠ) alebo text ISO (výstrahy).
 * @returns {'live'|'stale'}
 */
export function feedState(fetchedAt, nowMs, staleAfterMin, staleFlag = false) {
  if (staleFlag === true) return 'stale';
  const at = typeof fetchedAt === 'number' ? fetchedAt : Date.parse(String(fetchedAt ?? ''));
  if (!Number.isFinite(at)) return 'stale';
  return nowMs - at > staleAfterMin * 60_000 ? 'stale' : 'live';
}

/**
 * Silné otrasy za 24 h. Úroveň A: M ≥ 6 alebo PAGER žltá/oranžová/červená (najviac 2). Ak nič, úroveň B:
 * jeden najsilnejší s M ≥ 5 (pri zhode magnitúdy najnovší). Holý príznak tsunami pri slabom otrase úroveň A
 * nezakladá (naživo 2026-11-11: M4,7 s príznakom by predbehol päť otrasov M5,1).
 * `excludeIds` = riešenia, ktoré už nesie položka „otras pri Slovensku" — vylúčia sa PRED výberom, aby ich miesto
 * dostal ďalší svetový otras (po výbere by riadok jednoducho chýbal).
 */
export function pickQuakes(payload, nowMs, { excludeIds = null } = {}) {
  const records = Array.isArray(payload?.records) ? payload.records : [];
  const state = feedState(payload?.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.quake, payload?.stale);
  const recent = records.filter((r) => r && Number.isFinite(r.mag) && Number.isFinite(r.lat) && Number.isFinite(r.lon)
    && Number.isFinite(r.time) && nowMs - r.time >= 0 && nowMs - r.time <= NOW_QUAKE_WINDOW_MS
    && !(excludeIds && excludeIds.has(r.id || `USGS:${r.sourceId}`)))
    // Zaokrúhlené raz: výber, poradie aj titulok vidia to isté číslo (5,95 sa píše „M6,0" a aj sa tak triedi).
    .map((r) => ({ ...r, mag: Math.round(r.mag * 10) / 10 }));
  const byStrength = (a, b) => quakeRank(b) - quakeRank(a) || b.mag - a.mag || b.time - a.time;
  const tierA = recent.filter((r) => r.mag >= 6 || PAGER_RANK[r.alert]).sort(byStrength).slice(0, NOW_MAX_PER_KIND);
  const chosen = tierA.length ? tierA : recent.filter((r) => r.mag >= 5).sort(byStrength).slice(0, 1);
  return chosen.map((r) => ({
    id: `quake:${r.id || r.sourceId}`,
    kind: 'quake',
    // Otras s PAGER alebo M ≥ 6 patrí navrch (89 / 93 / 97, pod výstrahou 3. stupňa = 100); bežný M5 pod výstrahu aj hlásenie.
    priority: quakeRank(r) ? 85 + quakeRank(r) * 4 : 40,
    timeMs: r.time,
    state,
    mag: r.mag,
    place: typeof r.place === 'string' && r.place.trim() ? r.place.trim() : null,
    lat: r.lat,
    lon: r.lon,
    alert: PAGER_RANK[r.alert] ? r.alert : null,
    tsunami: r.tsunami === true,
    reviewed: r.status === 'reviewed',
    sourceLabel: 'USGS',
    sourceUrl: typeof r.url === 'string' && /^https:\/\//.test(r.url) ? r.url : null,
    focus: { type: 'quake', id: r.id || `USGS:${r.sourceId}`, lat: r.lat, lon: r.lon, mag: r.mag },
  }));
}

/**
 * Jedna najzávažnejšia skupina výstrah (stupeň + druh javu). Počet okresov = zjednotenie kódov okresov
 * (jeden záznam môže mať viac kódov). 3. stupeň vždy; 2. stupeň keď platí alebo začne do 24 h; 1. stupeň
 * len keď platí aspoň v NOW_WARNING_YELLOW_MIN_DISTRICTS okresoch.
 */
export function pickWarning(payload, nowMs) {
  const warnings = Array.isArray(payload?.warnings) ? payload.warnings : [];
  const state = feedState(payload?.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.warning, payload?.stale);
  const groups = new Map();
  for (const w of warnings) {
    if (!w || !WARNING_LEVELS[w.level] || typeof w.type !== 'string') continue;
    const off = Date.parse(w.expires || '');
    if (Number.isFinite(off) && off <= nowMs) continue; // už skončila
    const key = `${w.level}|${w.type}`;
    let g = groups.get(key);
    if (!g) { g = { level: w.level, type: w.type, all: new Set(), activeCodes: new Set(), onset: Infinity, sent: Infinity, web: null }; groups.set(key, g); }
    const codes = Array.isArray(w.codes) && w.codes.length ? w.codes : [w.id];
    const active = isActiveAt(w, nowMs);
    for (const code of codes) { g.all.add(String(code)); if (active) g.activeCodes.add(String(code)); }
    const on = Date.parse(w.onset || '');
    if (!active && Number.isFinite(on)) g.onset = Math.min(g.onset, on);
    const sent = Date.parse(w.sent || '');
    if (Number.isFinite(sent)) g.sent = Math.min(g.sent, sent);
    if (!g.web && typeof w.web === 'string' && /^https?:\/\//.test(w.web)) g.web = w.web;
  }
  const eligible = [...groups.values()].filter((g) => {
    const active = g.activeCodes.size > 0;
    if (g.level === 4) return true;
    if (g.level === 3) return active || g.onset - nowMs <= NOW_WARNING_AHEAD_MS;
    return active && g.activeCodes.size >= NOW_WARNING_YELLOW_MIN_DISTRICTS;
  });
  eligible.sort((a, b) => b.level - a.level
    || Number(b.activeCodes.size > 0) - Number(a.activeCodes.size > 0)
    || b.all.size - a.all.size
    || a.onset - b.onset);
  const g = eligible[0];
  if (!g) return [];
  const active = g.activeCodes.size > 0;
  return [{
    id: `warning:${g.level}:${g.type}`,
    // Pamäť videných: tá istá úroveň a druh je „nové" až vtedy, keď boli VŠETKY platné záznamy vydané po tom, čo
    // ich návštevník naposledy videl (nová epizóda alebo celé nové vydanie). Kľúč s hodinou začiatku sa menil, keď
    // staršie záznamy vypršali, a tá istá výstraha bola ráno znova NOVÁ (nález kontroly nad živými dátami).
    ...(Number.isFinite(g.sent) ? { seenAfter: g.sent } : {}),
    kind: 'warning',
    priority: g.level === 4 ? 100 : g.level === 3 ? 80 : 50,
    timeMs: active ? nowMs : g.onset,
    state: state === 'stale' ? 'stale' : active ? 'live' : 'announced',
    degree: WARNING_LEVELS[g.level].degree,
    type: g.type,
    // Platí → počet okresov, kde platí práve teraz; ohlásená → všetky okresy skupiny.
    districts: active ? g.activeCodes.size : g.all.size,
    active,
    onsetMs: Number.isFinite(g.onset) ? g.onset : null,
    sourceLabel: 'SHMÚ',
    sourceUrl: g.web ? g.web.replace(/^http:\/\//, 'https://') : null,
    focus: { type: 'warnings' },
  }];
}

/** Je to ranné denné hlásenie? Pečiatka 08:00; bez pečiatky titulok „за добу" alebo vydanie 04–07 UTC. Pure. */
export function isDailyReport(payload) {
  const stamp = String(payload?.sourceStampText || payload?.reportedAtText || '').trim();
  if (stamp) return /^0?8[:.]00/.test(stamp);
  if (/за добу|минулої доби/i.test(String(payload?.title || ''))) return true;
  const hour = Number.isFinite(payload?.publishedAt) ? new Date(payload.publishedAt).getUTCHours() : NaN;
  return hour >= 4 && hour <= 7;
}

/** Denné hlásenie GŠ: počet bojových stretov. Vždy stav „claim" (oficiálne jednostranné hlásenie). */
export function pickUkraineReport(payload, nowMs) {
  if (!payload || payload.ok !== true || !Number.isFinite(payload.total) || payload.total <= 0) return [];
  const reportedAt = Date.parse(payload.reportedAt || '');
  if (!Number.isFinite(reportedAt) || nowMs - reportedAt > NOW_REPORT_WINDOW_MS || nowMs - reportedAt < -HOUR_MS) return [];
  // Titulok hovorí „za deň" — to platí len pre ranné hlásenie (08:00). Server vie vrátiť aj popoludňajšie
  // priebežné (16:00, 22:00), ktoré počíta strety od rána; to sa do pásu nedostane.
  if (!isDailyReport(payload)) return [];
  return [{
    id: `ukraine:${payload.reportedAt}`,
    kind: 'ukraine',
    priority: 60,
    timeMs: reportedAt,
    state: feedState(payload.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.ukraine, payload.stale) === 'stale' ? 'stale' : 'claim',
    total: payload.total,
    sourceLabel: 'ArmyInform',
    sourceUrl: typeof payload.url === 'string' && /^https:\/\//.test(payload.url) ? payload.url : null,
    focus: { type: 'ukraine' },
  }];
}

/**
 * Hrubé sito: môže byť tento záznam otrasom citeľným na Slovensku? M ≥ 3 (prah push upozornenia), posledných
 * 24 h a odhad dosahu siaha aspoň k okraju kruhu okolo Slovenska. Presné rozhodnutie robí až slovakiaReach
 * nad bodmi obcí — sito len rozhoduje, či sa ich oplatí načítať. Pure.
 */
export function quakeNearSlovakia(r, nowMs) {
  if (!r || !Number.isFinite(r.mag) || !Number.isFinite(r.lat) || !Number.isFinite(r.lon) || !Number.isFinite(r.time)) return false;
  if (r.mag < QUAKE_ALERT_MIN_MAG || nowMs - r.time < 0 || nowMs - r.time > NOW_QUAKE_WINDOW_MS) return false;
  return distanceKm(r, NOW_SK_CENTER) - NOW_SK_RADIUS_KM <= earthquakeFeltRadiusM(r.mag) / 1000;
}

/**
 * Otrasy za 24 h zo záznamov USGS a EMSC, SPOJENÉ ako vo vrstve a v strážcovi upozornení (quakeWatch.js): o otrase
 * rozhoduje zobrazované riešenie spojeného otrasu, nie každé riešenie zvlášť. Bez toho by pás pri USGS M2,9
 * a EMSC M3,1 tvrdil citeľnosť, ktorú strážca neuzná, a ten istý otras by mohol mať dva riadky. Pure.
 */
function recentQuakeEvents(feeds, nowMs) {
  const records = [
    ...(Array.isArray(feeds?.quakes?.records) ? feeds.quakes.records : []),
    ...(Array.isArray(feeds?.emsc?.records) ? feeds.emsc.records : []),
  ].filter((r) => r && (r.source === 'USGS' || r.source === 'EMSC') && typeof r.id === 'string' && r.id
    && Number.isFinite(r.mag) && Number.isFinite(r.lat) && Number.isFinite(r.lon) && Number.isFinite(r.time)
    && nowMs - r.time >= 0 && nowMs - r.time <= NOW_QUAKE_WINDOW_MS);
  return mergeEarthquakeCatalogs(records);
}

/** Treba načítať body obcí? Len keď hrubým sitom prejde aspoň jeden spojený otras (bežný deň nie). Pure. */
export function needsSkPoints(feeds, nowMs) {
  return recentQuakeEvents(feeds, nowMs).some((event) => quakeNearSlovakia(event, nowMs));
}

/** „NORTHERN HUNGARY" → „Northern Hungary"; text so zmiešanou veľkosťou ostáva. Pure. */
export function tidyPlace(place) {
  const s = typeof place === 'string' ? place.trim() : '';
  if (!s || s !== s.toUpperCase()) return s || null;
  return s.toLowerCase().replace(/(^|[\s,(/-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());
}

/** Stránka udalosti u zdroja: USGS má vlastnú, EMSC stránku SeismicPortal (katalóg nesie len adresu JSON). Pure. */
export function quakeSourceUrl(event) {
  if (event?.source === 'EMSC') {
    const id = String(event.sourceId || '');
    return /^[0-9A-Za-z_.-]{6,40}$/.test(id) ? `https://www.seismicportal.eu/eventdetails.html?unid=${encodeURIComponent(id)}` : null;
  }
  return typeof event?.url === 'string' && /^https:\/\/earthquake\.usgs\.gov\//.test(event.url) ? event.url : null;
}

/**
 * Otras, ktorý môže byť citeľný na Slovensku (najsilnejší za 24 h, pri zhode najnovší). Záznamy USGS a EMSC
 * sa spoja ako vo vrstve a v strážcovi upozornení; rozhoduje slovakiaReach nad bodmi obcí (surová magnitúda,
 * ako pri upozornení — zaokrúhľuje sa len titulok). Bez bodov obcí nič nevráti.
 * @param {{ quakes?: object, emsc?: object }} feeds
 * @param {Array<[number, number]>|null} points body obcí SR (quakeAlert.js slovakiaPointsFromObce)
 */
export function pickQuakeSk(feeds, points, nowMs) {
  if (!Array.isArray(points) || !points.length) return [];
  const near = recentQuakeEvents(feeds, nowMs).filter((event) => quakeNearSlovakia(event, nowMs));
  if (!near.length) return [];
  const states = {
    USGS: feedState(feeds?.quakes?.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.quake, feeds?.quakes?.stale),
    EMSC: feedState(feeds?.emsc?.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.quake, feeds?.emsc?.stale),
  };
  const felt = [];
  for (const event of near) {
    const reach = slovakiaReach(event, points);
    if (reach?.felt) felt.push({ event, reach });
  }
  felt.sort((a, b) => b.event.mag - a.event.mag || b.event.time - a.event.time);
  return felt.slice(0, 1).map(({ event, reach }) => {
    const ids = solutionIds(event);
    const mag = Math.round(event.mag * 10) / 10;
    return {
      id: `quake-sk:${event.id}`,
      // Id spojeného otrasu sa zmení, keď pribudne riešenie druhého zdroja — videné sa pamätá podľa všetkých riešení
      // (a rovnakým kľúčom ako svetový otras, aby ten istý otras nebol „nový" dvakrát).
      seenKeys: ids.map((id) => `quake:${id}`),
      solutionIds: ids,
      kind: 'quake-sk',
      priority: 98,
      timeMs: event.time,
      state: states[event.source] || 'live',
      mag,
      place: tidyPlace(event.place),
      lat: event.lat,
      lon: event.lon,
      city: reach.city.name,
      cityKm: reach.city.km,
      automatic: event.status === 'automatic',
      sourceLabel: event.source,
      sourceUrl: quakeSourceUrl(event),
      focus: { type: 'quake', id: event.id, lat: event.lat, lon: event.lon, mag: event.mag, heightKm: NOW_SK_QUAKE_VIEW_KM },
    };
  });
}

/**
 * Kľúč prekladu druhu incidentu: slovník panela a mapy (mideast.ukmto.type.*); len pokus o nalodenie má vlastný
 * text — trieda „boarding" ho v paneli spája s dokonaným nalodením. Pure.
 */
export function ukmtoTypeKey(type) {
  return type === 'boarding-attempt' ? 'now.ukmto.type.boarding-attempt' : `mideast.ukmto.type.${type}`;
}

/**
 * Najzávažnejší námorný incident UKMTO (pri zhode najnovší): vie sa oň najviac 48 h (čas zverejnenia, inak čas
 * udalosti) a stal sa najviac pred 7 dňami. Vždy stav „reported" — UKMTO hlási, čo mu oznámil kapitán alebo firma.
 * @param {{ incidents?: Array<object>, fetchedAt?: number, stale?: boolean }} payload /api/mideast/events/ukmto
 */
export function pickUkmto(payload, nowMs) {
  const incidents = Array.isArray(payload?.incidents) ? payload.incidents : [];
  const state = feedState(payload?.fetchedAt, nowMs, NOW_STALE_AFTER_MIN.ukmto, payload?.stale);
  const knownAt = (it) => (Number.isFinite(it.createdAt) ? Math.max(it.t, it.createdAt) : it.t);
  const recent = incidents.filter((it) => it && typeof it.id === 'string' && it.id && NOW_UKMTO_PRIORITY[it.type]
    && Number.isFinite(it.t) && Number.isFinite(it.lat) && Number.isFinite(it.lon)
    && it.t <= nowMs + HOUR_MS && nowMs - it.t <= NOW_UKMTO_MAX_AGE_MS
    && knownAt(it) <= nowMs + HOUR_MS && nowMs - knownAt(it) <= NOW_UKMTO_WINDOW_MS);
  recent.sort((a, b) => NOW_UKMTO_PRIORITY[b.type] - NOW_UKMTO_PRIORITY[a.type] || b.t - a.t);
  return recent.slice(0, 1).map((it) => ({
    id: `ukmto:${it.id}`,
    kind: 'ukmto',
    priority: NOW_UKMTO_PRIORITY[it.type],
    timeMs: it.t,
    state: state === 'stale' ? 'stale' : 'reported',
    // Trieda „boarding" spája nelegálne nalodenie aj pokus oň — text ich musí rozlíšiť.
    type: it.type === 'boarding' && /attempt/i.test(String(it.typeName || '')) ? 'boarding-attempt' : it.type,
    place: typeof it.place === 'string' && it.place.trim() ? it.place.trim() : null,
    ref: typeof it.ref === 'string' && /^\d{1,3}-\d{2}$/.test(it.ref) ? it.ref : null,
    lat: it.lat,
    lon: it.lon,
    sourceLabel: 'UKMTO',
    sourceUrl: UKMTO_SITE_URL,
    focus: { type: 'ukmto', lat: it.lat, lon: it.lon },
  }));
}

/**
 * Výsledný zoznam: podľa priority, potom novšie skôr; najviac NOW_MAX_PER_KIND na druh a NOW_MAX_ITEMS spolu.
 * Otras citeľný na Slovensku sa neukáže druhýkrát ako svetový.
 * @param {{ quakes?: object, emsc?: object, warnings?: object, ukraine?: object, ukmto?: object }} feeds odpovede
 *   koncových bodov (chýbajúca = bez položiek)
 * @param {{ skPoints?: Array<[number, number]>|null }} [o] body obcí SR (bez nich sa otras pri Slovensku nehľadá)
 */
export function buildNowItems(feeds, nowMs, { skPoints = null } = {}) {
  const nearSk = pickQuakeSk(feeds, skPoints, nowMs);
  const nearSkIds = new Set(nearSk.flatMap((item) => item.solutionIds));
  const all = [
    ...nearSk,
    ...pickQuakes(feeds?.quakes, nowMs, { excludeIds: nearSkIds }),
    ...pickWarning(feeds?.warnings, nowMs),
    ...pickUkraineReport(feeds?.ukraine, nowMs),
    ...pickUkmto(feeds?.ukmto, nowMs),
  ];
  all.sort((a, b) => b.priority - a.priority || b.timeMs - a.timeMs);
  const perKind = new Map();
  const out = [];
  for (const item of all) {
    const n = perKind.get(item.kind) || 0;
    if (n >= NOW_MAX_PER_KIND) continue;
    perKind.set(item.kind, n + 1);
    out.push(item);
    if (out.length >= NOW_MAX_ITEMS) break;
  }
  return out;
}

/** „pred 12 min" / „pred 3 h" / „pred 2 d" — kľúč prekladu a číslo. Pure. */
export function agoParts(timeMs, nowMs) {
  const diff = Math.max(0, nowMs - timeMs);
  if (diff < HOUR_MS) return { key: 'now.ago.min', n: Math.max(1, Math.round(diff / 60_000)) };
  if (diff < 48 * HOUR_MS) return { key: 'now.ago.h', n: Math.round(diff / HOUR_MS) };
  return { key: 'now.ago.d', n: Math.round(diff / (24 * HOUR_MS)) };
}

/** Slovenský tvar počtu: 1 okres, 2–4 okresy, 5+ okresov (EN má tie isté tri kľúče). */
export function districtsKey(n) {
  return n === 1 ? 'now.districts.one' : n >= 2 && n <= 4 ? 'now.districts.few' : 'now.districts.many';
}

/**
 * Text položky. Pure — preklad dodá volajúci.
 * @param {object} item položka z buildNowItems
 * @param {(key: string, vars?: object) => string} t
 * @param {{ lang?: string, nowMs: number }} o
 * @returns {{ title: string, meta: string, chips: string[] }}
 */
export function nowItemText(item, t, { lang = 'sk', nowMs }) {
  const chips = [];
  if (item.state === 'stale') chips.push(t('now.chip.stale'));
  const mag = (m) => (lang === 'sk' ? m.toFixed(1).replace('.', ',') : m.toFixed(1));
  if (item.kind === 'quake') {
    const ago = agoParts(item.timeMs, nowMs);
    if (item.alert) chips.push(t('now.chip.pager', { level: t(`now.pager.${item.alert}`) }));
    if (item.tsunami) chips.push(t('quake.tsunami'));
    if (!item.reviewed) chips.push(t('now.chip.automatic'));
    const place = item.place || `${item.lat.toFixed(1)}°, ${item.lon.toFixed(1)}°`;
    return { title: t('now.quake.title', { mag: mag(item.mag), place }), meta: `${item.sourceLabel} · ${t(ago.key, { n: ago.n })}`, chips };
  }
  if (item.kind === 'quake-sk') {
    const ago = agoParts(item.timeMs, nowMs);
    chips.push(t('now.chip.felt-sk'));
    if (item.automatic) chips.push(t('now.chip.automatic'));
    const city = lang === 'sk' ? item.city : (SK_CITY_NOMINATIVE[item.city] || item.city);
    return {
      title: t('now.quakesk.title', { mag: mag(item.mag), km: item.cityKm, city }),
      meta: [item.sourceLabel, item.place, t(ago.key, { n: ago.n })].filter(Boolean).join(' · '),
      chips,
    };
  }
  if (item.kind === 'ukmto') {
    const ago = agoParts(item.timeMs, nowMs);
    chips.push(t('now.chip.reported'));
    // Miesto tým istým slovníkom ako panel a bublina na mape (mideast.ukmto.p.*); neznáme miesto ostáva textom zdroja.
    const placeKey = `mideast.ukmto.p.${ukmtoSlug(item.place)}`;
    const placeName = item.place ? t(placeKey) : '';
    const place = (placeName && placeName !== placeKey ? placeName : item.place) || `${item.lat.toFixed(1)}°, ${item.lon.toFixed(1)}°`;
    return {
      title: t('now.ukmto.title', { type: t(ukmtoTypeKey(item.type)), place }),
      meta: `${item.sourceLabel}${item.ref ? ` ${item.ref}` : ''} · ${t(ago.key, { n: ago.n })}`,
      chips,
    };
  }
  if (item.kind === 'warning') {
    const count = t(districtsKey(item.districts), { n: item.districts });
    const when = item.active ? t('warn.active') : item.onsetMs ? t('now.warning.from', { when: warningTimeLabel(new Date(item.onsetMs).toISOString(), lang) }) : t('warn.upcoming');
    return { title: t('now.warning.title', { degree: item.degree, type: t(`warn.type.${item.type}`), count }), meta: `${item.sourceLabel} · ${when}`, chips };
  }
  const ago = agoParts(item.timeMs, nowMs);
  chips.push(t('now.chip.claim'));
  return { title: t('now.ukraine.title', { total: item.total }), meta: `${item.sourceLabel} · ${t(ago.key, { n: ago.n })}`, chips };
}

// ── Náhľad v riadku (2026-11-12, vlastník: „nielen text, aj obrázok, video") ─────────────────────────
// Každý riadok má vpravo náhľad, ktorý sa naozaj týka udalosti: otras a výstraha mapku miesta (dlaždice
// OpenStreetMap, ten istý zdroj ako podklad OSM v appke), ranné hlásenie obrázok, ktorý k nemu zverejnil
// sám Generálny štáb (archív /api/ukraine/events). Cudzí záber „pre ilustráciu" sa nepoužíva.

/** Rozmer náhľadu v riadku (px). */
export const NOW_THUMB = Object.freeze({ width: 144, height: 96 });
export const NOW_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE = 256;

/**
 * Mapka miesta pre položku: stred, priblíženie a či sa kreslí značka. Pure.
 * @param {{kind: string, focus?: {lat?: number, lon?: number}}} item
 * @returns {{lat: number, lon: number, zoom: number, marker: boolean}|null}
 */
export function nowItemMap(item) {
  if (item?.kind === 'quake' && Number.isFinite(item.focus?.lat) && Number.isFinite(item.focus?.lon)) {
    return { lat: item.focus.lat, lon: item.focus.lon, zoom: 2, marker: true }; // ~50° šírky: aj ohnisko v oceáne má v zábere pevninu
  }
  // Otras pri Slovensku: priblíženie 5 má v zábere ~6° dĺžky — ohnisko aj kus Slovenska; incident lode: more a pobrežie.
  if ((item?.kind === 'quake-sk' || item?.kind === 'ukmto') && Number.isFinite(item.focus?.lat) && Number.isFinite(item.focus?.lon)) {
    return { lat: item.focus.lat, lon: item.focus.lon, zoom: item.kind === 'ukmto' ? 4 : 5, marker: true };
  }
  if (item?.kind === 'warning') return { lat: 48.7, lon: 19.7, zoom: 5, marker: false }; // celé Slovensko
  if (item?.kind === 'ukraine') return { lat: 48.6, lon: 32.5, zoom: 3, marker: false }; // celá Ukrajina
  return null;
}

/**
 * Dlaždice a poloha značky pre statickú mapku (Web Mercator). Pure.
 * @param {{lat: number, lon: number, zoom: number, width?: number, height?: number}} o
 * @returns {{tiles: Array<{z: number, x: number, y: number, left: number, top: number}>, marker: {left: number, top: number}}}
 */
export function mapThumbTiles({ lat, lon, zoom, width = NOW_THUMB.width, height = NOW_THUMB.height }) {
  const n = 2 ** zoom;
  const world = n * TILE;
  const phi = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180;
  const wx = ((lon + 180) / 360) * world;
  const wy = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * world;
  const left0 = Math.round(wx - width / 2);
  // Pri póle sa výrez nesmie dostať mimo sveta — značka potom nie je v strede, ale na správnom mieste.
  const top0 = Math.max(0, Math.min(world - height, Math.round(wy - height / 2)));
  const tiles = [];
  for (let ty = Math.floor(top0 / TILE); ty <= Math.floor((top0 + height - 1) / TILE); ty += 1) {
    for (let tx = Math.floor(left0 / TILE); tx <= Math.floor((left0 + width - 1) / TILE); tx += 1) {
      tiles.push({ z: zoom, x: ((tx % n) + n) % n, y: ty, left: tx * TILE - left0, top: ty * TILE - top0 });
    }
  }
  return { tiles, marker: { left: Math.round(wx - left0), top: Math.round(wy - top0) } };
}

/** Deň (UTC) ranného hlásenia pre dopyt do archívu médií, alebo null. Pure. */
export function reportMediaDay(item) {
  if (item?.kind !== 'ukraine' || !Number.isFinite(item.timeMs)) return null;
  return new Date(item.timeMs).toISOString().slice(0, 10);
}

/**
 * Obrázok alebo video, ktoré k rannému hláseniu zverejnil Generálny štáb: jeho vlastný príspevok
 * „Оперативна інформація станом на 08:00" z kanála GeneralStaffZSU, najbližší k času hlásenia
 * (−15 min … +90 min). Nič iné sa k hláseniu nepriradí. Pure.
 * @param {Array<object>} media `media` z /api/ukraine/events
 * @param {number} reportedAtMs
 * @returns {{kind: 'photo'|'video', thumb: string, url: string, channel: string}|null}
 */
export function pickReportMedia(media, reportedAtMs) {
  if (!Array.isArray(media) || !Number.isFinite(reportedAtMs)) return null;
  let best = null;
  for (const m of media) {
    if (!m || (m.kind !== 'photo' && m.kind !== 'video') || m.sensitive) continue;
    if (!/^tg:GeneralStaffZSU\//.test(String(m.id || ''))) continue;
    if (!/^Оперативна інформація/.test(String(m.text || m.title || '').trim())) continue;
    if (typeof m.thumb !== 'string' || !/^https:\/\//.test(m.thumb) || typeof m.url !== 'string' || !/^https:\/\//.test(m.url)) continue;
    const dt = Number(m.publishedAt) - reportedAtMs;
    if (!Number.isFinite(dt) || dt < -15 * 60_000 || dt > 90 * 60_000) continue;
    if (!best || Math.abs(dt) < Math.abs(best.dt)) best = { dt, kind: m.kind, thumb: m.thumb, url: m.url, channel: String(m.channel || '') };
  }
  return best ? { kind: best.kind, thumb: best.thumb, url: best.url, channel: best.channel } : null;
}

// ── „NOVÉ" — čo návštevník pri minulej návšteve nevidel (2026-11-27) ─────────────────────────────────
// Dôvod vrátiť sa: pri druhej návšteve pás povie, čo pribudlo. Pri PRVEJ návšteve nie je nové nič (všetko by
// bolo „nové" a značka by nič neznamenala) — pamäť vznikne až prvým rozbalením zoznamu.

/** Kľúče, podľa ktorých sa položka pamätá ako videná. Pure. */
export function nowSeenKeys(item) {
  const keys = Array.isArray(item?.seenKeys) ? item.seenKeys.filter((k) => typeof k === 'string' && k) : [];
  return keys.length ? keys : [item?.id].filter((k) => typeof k === 'string' && k);
}

/** Uložená pamäť videných → Map(kľúč → čas), alebo null, keď žiadna nie je (prvá návšteva) či je poškodená. Pure. */
export function parseSeen(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const json = JSON.parse(raw);
    if (!json || json.v !== 1 || !json.seen || typeof json.seen !== 'object' || Array.isArray(json.seen)) return null;
    const out = new Map();
    for (const [key, at] of Object.entries(json.seen)) if (key && Number.isFinite(at)) out.set(key, at);
    return out;
  } catch { return null; }
}

/** Map videných → text na uloženie. Pure. */
export function serializeSeen(seen) {
  return JSON.stringify({ v: 1, seen: Object.fromEntries(seen instanceof Map ? seen : []) });
}

/**
 * Je položka nová oproti pamäti z minulej návštevy? Bez pamäte (prvá návšteva) nie je nové nič. Položka
 * s `seenAfter` (výstraha: čas najstaršieho platného vydania) je videná len vtedy, keď ju návštevník videl
 * až po tom čase. Pure.
 */
export function isNewItem(item, seen) {
  if (!(seen instanceof Map)) return false;
  const keys = nowSeenKeys(item);
  const after = Number.isFinite(item?.seenAfter) ? item.seenAfter : -Infinity;
  return keys.length > 0 && !keys.some((key) => seen.has(key) && seen.get(key) >= after);
}

/**
 * Pamäť po zhliadnutí položiek: ich kľúče s časom `nowMs`, bez záznamov starších než NOW_SEEN_KEEP_MS,
 * najviac NOW_SEEN_MAX najnovších. Vstup nemení. Pure.
 */
export function nextSeen(seen, items, nowMs) {
  const out = new Map(seen instanceof Map ? seen : []);
  for (const item of Array.isArray(items) ? items : []) for (const key of nowSeenKeys(item)) out.set(key, nowMs);
  const kept = [...out].filter(([, at]) => nowMs - at <= NOW_SEEN_KEEP_MS).sort((a, b) => b[1] - a[1]).slice(0, NOW_SEEN_MAX);
  return new Map(kept);
}
