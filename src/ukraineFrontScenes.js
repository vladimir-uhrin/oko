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
