// src/ukraineFrontScenes.js — presety „smerov" frontu na Ukrajine (modul
// UKRAJINA, etapa 1, 2026-09-19; plán docs/drafts/ukrajina-plan.md).
//
// Smer = rámec pohľadu ako na situačných mapách („Lymanský smer"): kamera sa
// postaví nad úsek frontu, zapne sa podklad (sídla, cesty, rieky, oblasti)
// a panel UKRAJINA vyznačí aktívny smer. Nič viac — kontrola územia, udalosti
// a hlásenia prídu v etapách 2–4 a budú sa na tieto presety viazať cez `gs`
// (mená smerov z denných hlásení Generálneho štábu ZSU, 19. 9. 2026: 13 smerov).
//
// Rovnaký tvar a filozofia ako chokepointScenes.js: modul je ČISTÝ (bez Cesia,
// bez DOM), nepoužíva cinematic director, rámovanie sa vydáva POSLEDNÉ.
// Kotvy sú SÍDLA (nie jednotky — čl. 114-2 TZ Ukrajiny a etická čiara OKO).
// Súradnice sú rámce pohľadu, nie línia frontu; `approx: true` značí kotvu,
// ktorú treba ešte overiť proti hláseniam (Oleksandrivský smer).

import { t } from './i18n.js';

/**
 * @typedef {object} FrontScene
 * @property {string} id
 * @property {string} name stabilné EN meno (fallback bez prekladu)
 * @property {{lat: number, lon: number}} center
 * @property {ReadonlyArray<number>} rectDegrees [W, S, E, N]
 * @property {ReadonlyArray<string>} gs mená smerov v hláseniach GŠ ZSU (ukrajinsky)
 * @property {boolean} [approx] kotva ešte neoverená
 * @property {boolean} [overview] prehľad celého frontu
 */

/** @type {ReadonlyArray<FrontScene>} */
export const FRONT_SCENES = Object.freeze([
  Object.freeze({
    id: 'front',
    name: 'Whole front',
    center: Object.freeze({ lat: 48.4, lon: 36.6 }),
    rectDegrees: Object.freeze([32.0, 45.6, 40.4, 51.6]),
    gs: Object.freeze([]),
    overview: true,
  }),
  Object.freeze({
    id: 'sumy',
    name: 'Sumy direction',
    center: Object.freeze({ lat: 51.0, lon: 34.85 }),
    rectDegrees: Object.freeze([33.9, 50.55, 35.8, 51.5]),
    gs: Object.freeze(['Північно-Слобожанський', 'Курський']),
  }),
  Object.freeze({
    id: 'vovchansk',
    name: 'Vovchansk – north of Kharkiv',
    center: Object.freeze({ lat: 50.2, lon: 36.9 }),
    rectDegrees: Object.freeze([36.1, 49.85, 37.75, 50.55]),
    gs: Object.freeze(['Південно-Слобожанський']),
  }),
  Object.freeze({
    id: 'kupiansk',
    name: 'Kupiansk direction',
    center: Object.freeze({ lat: 49.7, lon: 37.65 }),
    rectDegrees: Object.freeze([36.9, 49.3, 38.35, 50.1]),
    gs: Object.freeze(['Куп\'янський']),
  }),
  Object.freeze({
    id: 'lyman',
    name: 'Lyman direction',
    center: Object.freeze({ lat: 49.0, lon: 37.85 }),
    rectDegrees: Object.freeze([37.15, 48.62, 38.5, 49.4]),
    gs: Object.freeze(['Лиманський']),
  }),
  Object.freeze({
    id: 'sloviansk-kramatorsk',
    name: 'Sloviansk – Kramatorsk',
    center: Object.freeze({ lat: 48.78, lon: 37.7 }),
    rectDegrees: Object.freeze([37.05, 48.4, 38.35, 49.1]),
    gs: Object.freeze(['Слов\'янський', 'Краматорський']),
  }),
  Object.freeze({
    id: 'kostiantynivka',
    name: 'Kostiantynivka direction',
    center: Object.freeze({ lat: 48.5, lon: 37.8 }),
    rectDegrees: Object.freeze([37.2, 48.2, 38.35, 48.9]),
    gs: Object.freeze(['Костянтинівський']),
  }),
  Object.freeze({
    id: 'pokrovsk',
    name: 'Pokrovsk direction',
    center: Object.freeze({ lat: 48.3, lon: 37.2 }),
    rectDegrees: Object.freeze([36.55, 47.9, 37.9, 48.65]),
    gs: Object.freeze(['Покровський']),
  }),
  Object.freeze({
    id: 'oleksandrivka',
    name: 'Oleksandrivka direction',
    center: Object.freeze({ lat: 48.0, lon: 36.6 }),
    rectDegrees: Object.freeze([35.9, 47.6, 37.25, 48.4]),
    gs: Object.freeze(['Олександрівський']),
    approx: true,
  }),
  Object.freeze({
    id: 'huliaipole',
    name: 'Huliaipole direction',
    center: Object.freeze({ lat: 47.66, lon: 36.3 }),
    rectDegrees: Object.freeze([35.6, 47.3, 36.95, 48.0]),
    gs: Object.freeze(['Гуляйпільський']),
  }),
  Object.freeze({
    id: 'orikhiv',
    name: 'Orikhiv – Zaporizhzhia',
    center: Object.freeze({ lat: 47.6, lon: 35.6 }),
    rectDegrees: Object.freeze([34.85, 47.2, 36.3, 47.95]),
    gs: Object.freeze(['Оріхівський']),
  }),
  Object.freeze({
    id: 'kherson',
    name: 'Dnipro left bank – Kherson',
    center: Object.freeze({ lat: 46.65, lon: 32.8 }),
    rectDegrees: Object.freeze([31.9, 46.2, 33.75, 47.1]),
    gs: Object.freeze(['Придніпровський']),
  }),
]);

/**
 * Zlyhaj hlasno pri načítaní modulu, ak katalóg nedáva zmysel: jedinečné id,
 * platné [W,S,E,N] so stredom vnútri, aspoň jedno GŠ meno mimo prehľadu.
 * @param {ReadonlyArray<FrontScene>} [scenes]
 * @returns {true}
 */
export function validateFrontScenes(scenes = FRONT_SCENES) {
  const ids = new Set();
  const gsNames = new Set();
  for (const scene of scenes) {
    if (!scene || typeof scene.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(scene.id)) throw new Error('Front scene bad id');
    if (ids.has(scene.id)) throw new Error(`Duplicate front scene id: ${scene.id}`);
    ids.add(scene.id);
    const { lat, lon } = scene.center || {};
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error(`Front scene bad center: ${scene.id}`);
    const rect = scene.rectDegrees || [];
    if (rect.length !== 4 || !rect.every(Number.isFinite)) throw new Error(`Front scene bad rect: ${scene.id}`);
    const [west, south, east, north] = rect;
    if (!(west < east) || !(south < north)) throw new Error(`Front scene inverted rect: ${scene.id}`);
    if (lon < west || lon > east || lat < south || lat > north) throw new Error(`Front scene center outside rect: ${scene.id}`);
    if (!Array.isArray(scene.gs)) throw new Error(`Front scene gs missing: ${scene.id}`);
    if (!scene.overview && scene.gs.length === 0) throw new Error(`Front scene without GS direction: ${scene.id}`);
    for (const name of scene.gs) {
      if (gsNames.has(name)) throw new Error(`GS direction mapped twice: ${name}`);
      gsNames.add(name);
    }
  }
  return true;
}

validateFrontScenes();

/** Všetky presety v poradí sever → juh (prehľad prvý). */
export function listFrontScenes() {
  return FRONT_SCENES;
}

/** Preset podľa id (bez ohľadu na veľkosť písmen a medzery), inak null. */
export function frontSceneById(id) {
  const key = String(id ?? '').trim().toLowerCase();
  if (!key) return null;
  return FRONT_SCENES.find((scene) => scene.id === key) || null;
}

/** Preset podľa mena smeru z hlásenia GŠ (ukrajinsky, s apostrofom ’ aj '), inak null. */
export function frontSceneByGsDirection(name) {
  const norm = (s) => String(s ?? '').replace(/[’ʼ`]/g, '\'').replace(/\s+/g, ' ').trim().toLowerCase();
  const key = norm(name);
  if (!key) return null;
  return FRONT_SCENES.find((scene) => scene.gs.some((gs) => norm(gs) === key)) || null;
}

/** Preložené meno smeru (`front.<id>.name`), inak stabilné EN meno. */
export function frontSceneLabel(scene, translate = t) {
  if (!scene) return '';
  const key = `front.${scene.id}.name`;
  const translated = translate(key);
  return translated === key ? scene.name : translated;
}

/**
 * Rámovanie kamery pre smer: šikmý pohľad na sever (heading 0) z juhu, strmší
 * než pri úžinách (front sa číta ako mapa, nie ako panoráma). Výška rastie
 * s rozpätím rámca; prehľad celého frontu je vysoko a ešte strmšie.
 * @param {ReadonlyArray<number>} rectDegrees [W, S, E, N]
 * @param {{overview?: boolean}} [o]
 * @returns {{lon: number, lat: number, heightM: number, pitchDeg: number, headingDeg: number}}
 */
/**
 * Výrez smeru v KARTE (2026-09-26, vlastník: „sprav" — ako mapa Rybar): zhora
 * (−80°) a zhruba o polovicu bližšie. KARTA nemá Google 3D dlaždice, takže dôvod
 * šikmého −64° (CPU pri horizonte plnom dlaždíc) tu neplatí.
 */
export const FRONT_KARTA_PITCH_DEG = -80;
export const FRONT_KARTA_HEIGHT_PER_DEG = 72_000;
export const FRONT_KARTA_MIN_HEIGHT_M = 55_000;
export function frontSceneFraming(rectDegrees, { overview = false, karta = false } = {}) {
  const [w, s, e, n] = rectDegrees;
  const lon = (w + e) / 2;
  const lat = (s + n) / 2;
  const spanDeg = Math.max(Math.abs(e - w), Math.abs(n - s));
  if (karta && !overview) {
    const heightM = Math.min(1_400_000, Math.max(FRONT_KARTA_MIN_HEIGHT_M, spanDeg * FRONT_KARTA_HEIGHT_PER_DEG));
    // Kamera južne od stredu tak, aby os pohľadu mierila do stredu rámca.
    const backoffDeg = heightM / Math.tan((Math.abs(FRONT_KARTA_PITCH_DEG) * Math.PI) / 180) / 111_320;
    return { lon, lat: lat - backoffDeg, heightM, pitchDeg: FRONT_KARTA_PITCH_DEG, headingDeg: 0 };
  }
  // Strmšie než úžiny (−32°): pohľad k horizontu núti Google 3D dlaždice
  // streamovať obrovskú plochu (používateľ 2026-09-19: vysoké CPU) a front sa
  // číta ako mapa, nie panoráma.
  const pitchDeg = overview ? -72 : -64;
  // ~1° rámca ≈ 110 km → 130 km výšky pri −58° drží celý rámec v zábere.
  const heightM = Math.min(1_400_000, Math.max(70_000, spanDeg * 118_000));
  const backoffDeg = overview ? spanDeg * 0.18 : spanDeg * 0.36;
  return { lon, lat: lat - backoffDeg, heightM, pitchDeg, headingDeg: 0 };
}

/**
 * Výrez smeru na dnešnej línii (2026-12-11, vlastník vybral „výrezy smerov zarovnané
 * na dnešnú líniu frontu"): rámce sú zo septembra a línia sa odvtedy posunula —
 * Pokrovsk mal stred 11 km na ruskej strane a 56 % výrezu okupované, Kosťantynivka
 * 68 %, Huľajpole 61 %. Rámec sa posunie tak, aby jeho stred ležal na najbližšom
 * bode dnešnej línie kontaktu ku kotve smeru (`scene.center`); rozpätie ostáva.
 * Posun je obmedzený na `maxShift` rozpätia, aby kotva smeru ostala vo výreze.
 * Bez línie (snímka DeepState ešte nedošla), pre prehľad celého frontu a pri chybe
 * vráti statický rámec — scéna sa otvorí ako doteraz.
 * @param {FrontScene} scene
 * @param {(lon: number, lat: number) => ({lon: number, lat: number, km?: number}|null)} contactPoint
 *   najbližší bod línie (poradie LON, LAT ako ukraineDeepState.nearestContactPoint)
 * @param {{maxShift?: number}} [o]
 * @returns {{rectDegrees: ReadonlyArray<number>, center: {lat: number, lon: number}, aligned: boolean, shiftKm: number}}
 */
export const FRONT_ALIGN_MAX_SHIFT = 0.35;
export function alignFrontSceneRect(scene, contactPoint, { maxShift = FRONT_ALIGN_MAX_SHIFT } = {}) {
  const rect = scene?.rectDegrees;
  const fallback = { rectDegrees: rect || null, center: scene?.center || null, aligned: false, shiftKm: 0 };
  if (!scene || scene.overview || !Array.isArray(rect) || rect.length !== 4 || typeof contactPoint !== 'function') return fallback;
  const anchor = scene.center || {};
  if (!Number.isFinite(anchor.lon) || !Number.isFinite(anchor.lat)) return fallback;
  let p = null;
  try { p = contactPoint(anchor.lon, anchor.lat); } catch { p = null; }
  if (!p || !Number.isFinite(p.lon) || !Number.isFinite(p.lat)) return fallback;
  const [w, s, e, n] = rect;
  const cx = (w + e) / 2; const cy = (s + n) / 2;
  const limLon = (e - w) * maxShift; const limLat = (n - s) * maxShift;
  const dLon = Math.max(-limLon, Math.min(limLon, p.lon - cx));
  const dLat = Math.max(-limLat, Math.min(limLat, p.lat - cy));
  const kx = 111.32 * Math.cos((cy * Math.PI) / 180);
  const shiftKm = Math.hypot(dLon * kx, dLat * 111.32);
  return {
    rectDegrees: Object.freeze([w + dLon, s + dLat, e + dLon, n + dLat]),
    center: { lat: cy + dLat, lon: cx + dLon },
    aligned: true,
    shiftKm,
  };
}

/**
 * Stojí kamera ešte tam, kam ju výrez smeru poslal? Keď snímka DeepState dôjde až
 * po prelete, výrez sa dorovná na líniu len vtedy, ak s mapou medzitým nikto
 * nehýbal (inak by kamera ušla spod ruky).
 * @param {{lon: number, lat: number, heightM: number}} framing
 * @param {{lon: number, lat: number, heightM: number}} camera
 * @param {{tolKm?: number, tolHeight?: number}} [o]
 */
export function frontFramingUnmoved(framing, camera, { tolKm = 3, tolHeight = 0.08 } = {}) {
  if (!framing || !camera) return false;
  const vals = [framing.lon, framing.lat, framing.heightM, camera.lon, camera.lat, camera.heightM];
  if (!vals.every(Number.isFinite)) return false;
  const kx = 111.32 * Math.cos((framing.lat * Math.PI) / 180);
  const km = Math.hypot((camera.lon - framing.lon) * kx, (camera.lat - framing.lat) * 111.32);
  return km <= tolKm && Math.abs(camera.heightM - framing.heightM) <= framing.heightM * tolHeight;
}

/**
 * Čo s výrezom, keď sa zmení DeepState (snímka mohla dôjsť až po prelete)?
 * 'none' už zarovnaný / žiadny let; 'wait' línia ešte nie je; 'skip' kameru medzitým
 * prevzal niekto iný (let zrušený, kamera mimo cieľa); 'fly' dorovnať na líniu.
 * Stav letu podľa `complete`/`cancel` z Cesia, nie podľa hodín: na karte prehliadača
 * na pozadí let stojí, kým sa karta neukáže (overené 2026-12-11).
 * @param {{framing: object, aligned: boolean, flying: boolean, cancelled: boolean}|null} flight
 * @param {{hasLine: boolean, camera: {lon: number, lat: number, heightM: number}|null}} o
 * @returns {'none'|'wait'|'skip'|'fly'}
 */
export function frontRealignStep(flight, { hasLine = false, camera = null } = {}) {
  if (!flight || flight.aligned) return 'none';
  if (!hasLine) return 'wait';
  if (flight.cancelled) return 'skip';
  if (flight.flying) return 'fly';
  return frontFramingUnmoved(flight.framing, camera) ? 'fly' : 'skip';
}

// ── Celý front: rámec do voľnej plochy medzi panelmi ─────────────────────────
// 2026-12-12 (vlastník: „Áno, oprav"): prehľad stál o 1,4° severnejšie, než je stred
// rámca (odstup kamery 0,18 rozpätia pri sklone −72°, os pohľadu dopadla až
// k Charkovu). Juh frontu, Záporožie a Cherson, ležal pod časovou osou a na
// telefóne bol sever aj pod titulkom KARTY. Prehľad preto zarámuje úseky všetkých
// smerov do voľnej plochy obrazovky, ktorú nezakrýva žiadny panel.

/** Úseky všetkých smerov spolu [W, S, E, N] — prehľad ukazuje celú líniu, nie Krym a Rusko za ňou. */
export const FRONT_OVERVIEW_FOCUS = Object.freeze(FRONT_SCENES.filter((s) => !s.overview).reduce(
  (acc, s) => [Math.min(acc[0], s.rectDegrees[0]), Math.min(acc[1], s.rectDegrees[1]), Math.max(acc[2], s.rectDegrees[2]), Math.max(acc[3], s.rectDegrees[3])],
  [Infinity, Infinity, -Infinity, -Infinity],
));
export const FRONT_OVERVIEW_PITCH_DEG = -72;
/**
 * Strop výšky prehľadu: brána priblíženia (sceneRevealGate, 1,5 mil. m od stredu scény)
 * by vyššie schovala body, kartičky aj panely KARTY. Pri 1,3 mil. m a odstupe kamery
 * na juh je vzdialenosť od stredu ≈ 1,39 mil. m. Malé telefóny narazia na strop skôr:
 * stred frontu ostane vo voľnej ploche a okraje môžu siahať pod panely.
 */
export const FRONT_OVERVIEW_MAX_HEIGHT_M = 1_300_000;
const EARTH_R_M = 6_371_000;
const M_PER_DEG = 111_320;

/**
 * Voľná plocha obrazovky: obdĺžnik bez prekážok (panelov), do ktorého sa zmestí rámec
 * s pomerom strán `aspect` (šírka/výška) najväčší; pri zhode väčšia plocha. Hrany sa
 * skúšajú len na okrajoch okna a prekážok (s odstupom `gap`). Bez miesta null. Pure.
 * @param {{w: number, h: number}} viewport
 * @param {ReadonlyArray<{x: number, y: number, w: number, h: number}>} obstacles súradnice okna (px)
 * @param {{aspect?: number, gap?: number}} [o]
 * @returns {{x: number, y: number, w: number, h: number}|null}
 */
export function frontFreeBox(viewport, obstacles = [], { aspect = 1, gap = 8 } = {}) {
  const W = viewport?.w; const H = viewport?.h;
  if (!(W > 0) || !(H > 0) || !(aspect > 0)) return null;
  const list = (obstacles || [])
    .filter((o) => o && [o.x, o.y, o.w, o.h].every(Number.isFinite) && o.w > 0 && o.h > 0)
    .map((o) => ({ x0: o.x - gap, y0: o.y - gap, x1: o.x + o.w + gap, y1: o.y + o.h + gap }));
  const edges = (lo, hi, starts, ends) => ({
    from: [lo, ...starts.filter((v) => v > lo && v < hi)],
    to: [hi, ...ends.filter((v) => v > lo && v < hi)],
  });
  const xs = edges(0, W, list.map((o) => o.x1), list.map((o) => o.x0));
  const ys = edges(0, H, list.map((o) => o.y1), list.map((o) => o.y0));
  let best = null; let bestFit = 0; let bestArea = 0;
  for (const x0 of xs.from) {
    for (const x1 of xs.to) {
      if (x1 <= x0 || (x1 - x0) / aspect < bestFit) continue;
      const column = list.filter((o) => o.x0 < x1 && o.x1 > x0);
      for (const y0 of ys.from) {
        for (const y1 of ys.to) {
          if (y1 <= y0) continue;
          const fit = Math.min((x1 - x0) / aspect, y1 - y0);
          const area = (x1 - x0) * (y1 - y0);
          if (fit < bestFit || (fit === bestFit && area <= bestArea)) continue;
          if (column.some((o) => o.y0 < y1 && o.y1 > y0)) continue;
          best = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; bestFit = fit; bestArea = area;
        }
      }
    }
  }
  return best;
}

/**
 * Bod na zemi → pixel okna pre kameru s headingom 0 (sever hore) a sklonom `pitchDeg`.
 * Dotyková rovina v mieste kamery + pokles zakrivenia Zeme; `fovDeg` ako Cesium
 * PerspectiveFrustum.fov (vodorovné pri šírke > výške, inak zvislé). Za kamerou null. Pure.
 */
export function frontProjectGround(lon, lat, cam, { width, height, fovDeg = 60 } = {}) {
  const x = (lon - cam.lon) * M_PER_DEG * Math.cos((lat * Math.PI) / 180);
  const y = (lat - cam.lat) * M_PER_DEG;
  const below = cam.heightM + (x * x + y * y) / (2 * EARTH_R_M);
  const tilt = ((90 + cam.pitchDeg) * Math.PI) / 180; // od nadiru k severu
  const depth = y * Math.sin(tilt) + below * Math.cos(tilt);
  if (!(depth > 1)) return null;
  const up = y * Math.cos(tilt) - below * Math.sin(tilt);
  const aspect = width / height;
  const tanFov = Math.tan(((fovDeg || 60) * Math.PI) / 360);
  const tanH = aspect > 1 ? tanFov : tanFov * aspect;
  const tanV = aspect > 1 ? tanFov / aspect : tanFov;
  return { x: ((x / (depth * tanH)) + 1) / 2 * width, y: (1 - up / (depth * tanV)) / 2 * height };
}

function bisect(f, lo, hi, iterations = 24) {
  // f rastúca; hľadá f(x) = 0 na [lo, hi]
  for (let i = 0; i < iterations; i += 1) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Kamera prehľadu frontu: úseky všetkých smerov (`focus`) vyplnia voľnú plochu medzi
 * panelmi (frontFreeBox) s okrajom; stred úsekov je v strede voľnej plochy, nie okna.
 * Bez rozmerov okna alebo voľnej plochy null — volajúci použije frontSceneFraming.
 * @param {{width: number, height: number, obstacles?: ReadonlyArray<object>, fovDeg?: number,
 *   focus?: ReadonlyArray<number>, pitchDeg?: number, maxHeightM?: number}} o
 * @returns {{lon: number, lat: number, heightM: number, pitchDeg: number, headingDeg: number,
 *   box: {x: number, y: number, w: number, h: number}}|null}
 */
export function frontOverviewFraming({
  width, height, obstacles = [], fovDeg = 60, focus = FRONT_OVERVIEW_FOCUS,
  pitchDeg = FRONT_OVERVIEW_PITCH_DEG, maxHeightM = FRONT_OVERVIEW_MAX_HEIGHT_M,
} = {}) {
  if (!(width > 0) || !(height > 0) || !Array.isArray(focus) || focus.length !== 4) return null;
  const [w, s, e, n] = focus;
  const midLat = (s + n) / 2;
  // Pomer strán úseku na obrazovke (šikmý pohľad stlačí sever–juh o sin|sklonu|).
  const aspect = ((e - w) * Math.cos((midLat * Math.PI) / 180)) / ((n - s) * Math.sin((Math.abs(pitchDeg) * Math.PI) / 180));
  const free = frontFreeBox({ w: width, h: height }, obstacles, { aspect });
  // Panely zaberú takmer celé okno (otvorený výsuv) → radšej rámec cez celé okno.
  const box0 = free && free.w >= width * 0.3 && free.h >= Math.max(80, height * 0.12) ? free : { x: 0, y: 0, w: width, h: height };
  const pad = Math.max(10, Math.min(box0.w, box0.h) * 0.04);
  const box = { x: box0.x + pad, y: box0.y + pad, w: box0.w - 2 * pad, h: box0.h - 2 * pad };
  const samples = [];
  for (let i = 0; i <= 4; i += 1) {
    const fx = w + ((e - w) * i) / 4; const fy = s + ((n - s) * i) / 4;
    samples.push([fx, s], [fx, n], [w, fy], [e, fy]);
  }
  const view = { width, height, fovDeg };
  const extent = (cam) => {
    let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
    for (const [lon, lat] of samples) {
      const p = frontProjectGround(lon, lat, cam, view);
      if (!p) return null;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return { x0, x1, y0, y1 };
  };
  const cx = box.x + box.w / 2; const cy = box.y + box.h / 2;
  const place = (heightM) => {
    const cam = { lon: (w + e) / 2, lat: midLat, heightM, pitchDeg };
    for (let k = 0; k < 2; k += 1) {
      // Kamera severnejšie → úsek nižšie na obrazovke; za kamerou = príliš na severe.
      cam.lat = bisect((lat) => { const r = extent({ ...cam, lat }); return r ? (r.y0 + r.y1) / 2 - cy : 1; }, s - 25, n + 5);
      cam.lon = bisect((lon) => { const r = extent({ ...cam, lon }); return r ? cx - (r.x0 + r.x1) / 2 : 1; }, w - 15, e + 15);
    }
    const r = extent(cam);
    return { cam, over: r ? Math.max((r.y1 - r.y0) / box.h, (r.x1 - r.x0) / box.w) : Infinity };
  };
  const top = place(maxHeightM);
  let cam = top.cam;
  if (top.over <= 1) {
    const heightM = bisect((h) => (place(h).over <= 1 ? 1 : -1), 50_000, maxHeightM, 20);
    cam = place(heightM).cam;
  }
  return { lon: cam.lon, lat: cam.lat, heightM: cam.heightM, pitchDeg, headingDeg: 0, box };
}

/** Líšia sa dva rámce prehľadu viac než o `tolFrac` výšky (poloha aj výška)? Pure. */
export function frontFramingMoved(a, b, tolFrac = 0.05) {
  if (!a || !b) return true;
  const kx = M_PER_DEG * Math.cos((a.lat * Math.PI) / 180);
  const ground = Math.hypot((b.lon - a.lon) * kx, (b.lat - a.lat) * M_PER_DEG);
  return Math.abs(b.heightM - a.heightM) > a.heightM * tolFrac || ground > a.heightM * tolFrac;
}

/**
 * Prehľad sa premeriava, kým sa ukazujú panely KARTY (brána priblíženia ich odkryje až
 * počas preletu) a časová os mení výšku: 'stop' kameru prevzal niekto iný; 'none' rámec
 * platí; 'fly' dorovnať (let ešte beží alebo kamera stojí tam, kam ju prehľad poslal). Pure.
 * @param {{framing: object, flying: boolean, cancelled: boolean}|null} flight
 * @param {object|null} next nový rámec (frontOverviewFraming)
 * @param {{lon: number, lat: number, heightM: number}|null} camera
 * @returns {'stop'|'none'|'fly'}
 */
export function frontOverviewRefitStep(flight, next, camera) {
  if (!flight || flight.cancelled) return 'stop';
  if (!flight.flying && !frontFramingUnmoved(flight.framing, camera)) return 'stop';
  if (!next) return 'none';
  return frontFramingMoved(flight.framing, next) ? 'fly' : 'none';
}

/**
 * Použi preset: zapni podklad (kľúčové), potom zarámuj (posledné, najlepšia
 * snaha — zlyhaný let scénu nezhodí). Všetky vedľajšie účinky sú vložené.
 * @param {string} id
 * @param {{showBase?: () => Promise<any>|any, flyToRegion?: (scene: FrontScene) => any}} deps
 * @returns {Promise<{ok: boolean, id: string, scene?: FrontScene, baseShown: boolean, error?: string}>}
 */
export async function applyFrontScene(id, { showBase, flyToRegion, listLayers, disableLayer } = {}) {
  const scene = frontSceneById(id);
  if (!scene) return { ok: false, id: String(id ?? ''), baseShown: false, disabledLayerIds: [], error: 'unknown-front' };
  // Najprv upratať mapu: scény úžin vrstvy len ZAPÍNAJÚ, takže po Hormuze ostali
  // lode, prístavy, trasy a plynovody zapnuté aj nad Ukrajinou (používateľ
  // 2026-09-23: „vypni všetko ostatné ako potrubia atď.").
  const disabledLayerIds = [];
  if (typeof listLayers === 'function' && typeof disableLayer === 'function') {
    let ids = [];
    try { ids = frontSceneLayersToDisable(listLayers()); } catch { ids = []; }
    for (const layerId of ids) {
      try { if ((await disableLayer(layerId)) !== false) disabledLayerIds.push(layerId); } catch { /* ďalšia vrstva */ }
    }
  }
  let baseShown = false;
  if (typeof showBase === 'function') {
    try { baseShown = (await showBase()) !== false; } catch { baseShown = false; }
  }
  if (typeof flyToRegion === 'function') {
    try { await flyToRegion(scene); } catch { /* rámovanie je najlepšia snaha */ }
  }
  return { ok: true, id: scene.id, scene, baseShown, disabledLayerIds };
}

/**
 * Ktoré vrstvy front scéna vypne: všetky ZAPNUTÉ vrstvy správcu, ktoré človek
 * vidí v paneli. Vrstvy modulu UKRAJINA (podklad, kontrola, DeepState, udalosti,
 * hlásenie, škody, plochy) nie sú vrstvy správcu, takže sa ich to netýka.
 * Interné vrstvy mimo panela (`showInTogglePanel: false`) sa nechajú na pokoji —
 * nie sú to veci, ktoré by človek na mape zapínal, a ich vypnutie by nič neupratalo.
 * Pure.
 * @param {ReadonlyArray<{id: string, enabled?: boolean, showInTogglePanel?: boolean}>} layers `dataManager.getAll()`
 * @returns {string[]}
 */
export function frontSceneLayersToDisable(layers) {
  return (Array.isArray(layers) ? layers : [])
    .filter((layer) => layer && layer.enabled && layer.showInTogglePanel !== false)
    .map((layer) => layer.id);
}

/**
 * Zloženie textu na porovnanie LATINKOU: diakritika preč, apostrofy preč,
 * ostatné oddeľovače na medzeru. Azbuku zámerne NEskladá — NFD by z „й" spravilo
 * „и" a ukrajinské mená smerov by prestali sedieť; tie rieši
 * `frontSceneByGsDirection`, ktorý ich porovnáva v pôvodnom tvare. Pure.
 * @param {unknown} value
 * @returns {string}
 */
function foldLatin(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’ʼ'`]/g, '')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Smer frontu podľa toho, ako ho človek povie: id (`lyman`), ukrajinské meno
 * z hlásenia GŠ (`Лиманський`), anglické meno (`Lyman direction`) alebo
 * preložené meno (`Lymanský smer`). Skladá diakritiku, takže „lymansky smer"
 * sedí tiež.
 *
 * Hľadá od najpresnejšieho k najvoľnejšiemu a **pri nejednoznačnej zhode vráti
 * `null`** — pri hlase je lepšie spýtať sa než odletieť na iný úsek frontu.
 * Pure (prekladač sa odovzdáva).
 *
 * @param {unknown} query
 * @param {(key: string) => string} [translate]
 * @returns {FrontScene|null}
 */
export function resolveFrontScene(query, translate = t) {
  const raw = String(query ?? '').trim();
  if (!raw) return null;
  const exactId = frontSceneById(raw);
  if (exactId) return exactId;
  const byGs = frontSceneByGsDirection(raw);
  if (byGs) return byGs;

  const key = foldLatin(raw);
  if (!key) return null;
  const candidates = FRONT_SCENES.map((scene) => ({
    scene,
    names: [scene.id, scene.name, frontSceneLabel(scene, translate)].map(foldLatin).filter(Boolean),
  }));

  const exact = candidates.filter((c) => c.names.includes(key));
  if (exact.length === 1) return exact[0].scene;
  if (exact.length > 1) return null;

  const prefix = candidates.filter((c) => c.names.some((n) => n.startsWith(key)));
  if (prefix.length === 1) return prefix[0].scene;
  if (prefix.length > 1) return null;

  const partial = candidates.filter((c) => c.names.some((n) => n.includes(key)));
  return partial.length === 1 ? partial[0].scene : null;
}

/**
 * Zoznam smerov pre hlas a paletu: id + čitateľné meno. Pure.
 * @param {(key: string) => string} [translate]
 * @returns {Array<{id: string, label: string}>}
 */
export function frontSceneChoices(translate = t) {
  return FRONT_SCENES.map((scene) => ({ id: scene.id, label: frontSceneLabel(scene, translate) }));
}
