// src/data/shmuHydroLayer.js
// Vodné toky Slovenska na mape (2026-12-11, vlastník: „Voda na Slovensku"): ~400 vodomerných staníc SHMÚ.
// Bod = farba stupňa povodňovej aktivity (modrá normál, žltá / oranžová / červená 1.–3. SPA, sivá stanica
// nehlási), popisok = vodný stav v cm a šípka trendu (±5 cm / 3 h). Popisky sa neprekrývajú; stanice so SPA
// a predpovedné (veľké toky) majú prednosť. Myš alebo ťuknutie → karta: stav, trend, čas merania, hranice
// 1.–3. SPA a koľko chýba do 1. SPA; po kliknutí dočíta priebeh za 10 dní a MODELOVÚ predpoveď na 48 h
// (len predpovedné stanice) s krivkou a odkazom na stanicu na shmu.sk.
//
// Dáta: /api/shmu-hydro (server cache 15 min) a /api/shmu-hydro/station/<id> (cache 30 min). MERANIE
// (operatívne, neprešlo korekciou) — predpoveď je v karte výslovne označená ako model.

import * as Cesium from 'cesium';
import { t, currentLanguage } from '../i18n.js';
import { governorRequestRender } from '../renderGovernor.js';
import { registerPickOwner, resolvePickId, unregisterPickOwner } from './pickRegistry.js';
import { cachedGroundFloor, resolveGroundFloorCells } from './groundFloor.js';
import { HYDRO_URL, cmToFirstSpa, hydroStateColor, hydroTrendArrow } from './shmuHydro.js';
import { warningTimeLabel } from './weatherWarnings.js';

export const SHMU_HYDRO_LAYER_ID = 'shmu-hydro';
export const HYDRO_PICK_PREFIX = 'shmu-hy:';
/** Nad touto výškou kamery len body (popisky by z celej SR boli šum), okrem staníc so SPA. */
export const HYDRO_LABELS_BELOW_M = 450_000;
/** Bod nad elipsoidickým povrchom (groundFloor, ten istý ako lietadlá a lode na Dunaji). */
export const HYDRO_LIFT_M = 4;
/** Kým výška povrchu nie je známa: ~nížina SR (100–200 m n. m. + geoid ~43 m). Bez hĺbkového testu aj tak navrchu. */
export const HYDRO_FALLBACK_HEIGHT_M = 180;
const LABEL_GAP_PX = 7;

/** Priorita popisku: stanica so SPA (vyšší stupeň prvý) > predpovedná (veľké toky) > ostatné. Pure. */
export function hydroLabelPriority(s) {
  return (s?.state > 0 ? 100 * s.state : 0) + (s?.forecast ? 10 : 0);
}

/**
 * Popisky bez prekrytia v poradí priority; rámik popisku (naľavo od bodu) zaberá aj miesto samotného bodu,
 * takže popisok neprekryje bod susednej stanice. Pure.
 * @param {Array<{id:string, x:number, y:number, text:string, s:object}>} items
 * @returns {Set<string>} id ponechaných popiskov
 */
export function declutterHydroLabels(items, { gap = LABEL_GAP_PX, h = 16, padX = 3 } = {}) {
  const ordered = [...items].sort((a, b) => hydroLabelPriority(b.s) - hydroLabelPriority(a.s) || String(a.id).localeCompare(String(b.id)));
  const kept = [];
  const out = new Set();
  for (const it of ordered) {
    const w = 8 + String(it.text).length * 7;
    const box = { x0: it.x - gap - w - padX, x1: it.x + 6 + padX, y0: it.y - h / 2, y1: it.y + h / 2 };
    if (kept.some((k) => box.x0 < k.x1 && box.x1 > k.x0 && box.y0 < k.y1 && box.y1 > k.y0)) continue;
    kept.push(box);
    out.add(it.id);
  }
  return out;
}

const nf = (lang) => new Intl.NumberFormat(lang === 'en' ? 'en-GB' : 'sk-SK', { maximumFractionDigits: 0 });

/** Popisok stanice: „251 ↑" (cm a trend), neaktívna „–". Pure. */
export function hydroLabelText(s) {
  if (s?.state === -1 || !Number.isFinite(s?.level)) return '–';
  const arrow = hydroTrendArrow(s.trend);
  return arrow ? `${Math.round(s.level)} ${arrow}` : `${Math.round(s.level)}`;
}

/** Kľúč textu stavu stanice. Pure. */
export function hydroStateKey(state) {
  return state === -1 ? 'hydro.state-off' : `hydro.state-${Math.max(0, Math.min(3, state | 0))}`;
}

/** Riadky karty [kľúč, hodnota] z prehľadu (bez detailu). Pure. */
export function hydroCardRows(s, lang = 'sk', translate = t) {
  const rows = [];
  const f = nf(lang);
  if (Number.isFinite(s.level)) {
    const trend = s.trend ? ` · ${translate(`hydro.trend-${s.trend}`)}` : '';
    rows.push(['hydro.level', `${f.format(s.level)} cm${trend}`]);
  }
  rows.push(['hydro.state', translate(hydroStateKey(s.state))]);
  const toFirst = cmToFirstSpa(s.level, s.spa);
  if (toFirst !== null && s.state >= 0) {
    rows.push(['hydro.to-spa1', toFirst > 0 ? translate('hydro.below-spa1', { cm: f.format(toFirst) }) : translate('hydro.above-spa1', { cm: f.format(-toFirst) })]);
  }
  if (Array.isArray(s.spa) && s.spa.some(Number.isFinite)) {
    rows.push(['hydro.limits', s.spa.map((v) => (Number.isFinite(v) ? f.format(v) : '–')).join(' / ') + ' cm']);
  }
  return rows;
}

/** Riadky z detailu (zmena za 24 h, vrchol predpovede). Pure. */
export function hydroDetailRows(d, lang = 'sk', translate = t) {
  const rows = [];
  const f = nf(lang);
  if (Number.isFinite(d?.summary?.change24h)) {
    const v = d.summary.change24h;
    rows.push(['hydro.change24', `${v > 0 ? '+' : v < 0 ? '−' : '±'}${f.format(Math.abs(v))} cm`]);
  }
  const o = d?.outlook;
  if (o && Number.isFinite(o.level) && ['rise', 'fall', 'steady'].includes(o.kind)) {
    rows.push(['hydro.forecast', translate(`hydro.forecast-${o.kind}`, { cm: f.format(o.level), at: warningTimeLabel(new Date(o.at).toISOString(), lang) })]);
  }
  return rows;
}

/**
 * Krivka priebehu (a predpovede) ako SVG reťazec: plná čiara meranie, prerušovaná model, vodorovné čiary
 * hraníc SPA v rozsahu. Pure — vracia len značky s číslami, bez textu zo zdroja.
 */
export function hydroSparklineSvg(d, { width = 240, height = 64 } = {}) {
  const series = Array.isArray(d?.series) ? d.series : [];
  const forecast = Array.isArray(d?.forecast) ? d.forecast : [];
  const pts = [...series, ...forecast];
  if (pts.length < 2) return '';
  const xs = pts.map((p) => p[0]);
  const vs = pts.map((p) => p[1]);
  const spa = (Array.isArray(d.spa) ? d.spa : []).filter(Number.isFinite);
  const near = spa.filter((v) => v <= Math.max(...vs) * 1.25 + 20);
  const x0 = Math.min(...xs); const x1 = Math.max(...xs);
  const v0 = Math.min(...vs, ...near) - 5; const v1 = Math.max(...vs, ...near) + 5;
  const X = (x) => ((x - x0) / Math.max(1, x1 - x0) * (width - 2) + 1).toFixed(1);
  const Y = (v) => ((1 - (v - v0) / Math.max(1, v1 - v0)) * (height - 2) + 1).toFixed(1);
  const line = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(p[0])},${Y(p[1])}`).join('');
  const colors = ['#ffe14d', '#ff9900', '#ff2a2a'];
  const limits = (Array.isArray(d.spa) ? d.spa : []).map((v, i) => (Number.isFinite(v) && near.includes(v)
    ? `<line x1="0" x2="${width}" y1="${Y(v)}" y2="${Y(v)}" stroke="${colors[i]}" stroke-width="1" stroke-dasharray="2 3" opacity="0.8"/>` : '')).join('');
  return `<svg class="hydro-spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">${limits}`
    + (series.length > 1 ? `<path d="${line(series)}" fill="none" stroke="#4fb6ff" stroke-width="1.6"/>` : '')
    + (forecast.length > 1 ? `<path d="${line(forecast)}" fill="none" stroke="#9fd8ff" stroke-width="1.4" stroke-dasharray="4 3"/>` : '')
    + '</svg>';
}

function createHydroCard(doc, fetchDetail) {
  const root = doc.createElement('section');
  root.className = 'meteo-place-card weather-station-card hydro-station-card';
  root.hidden = true;
  const close = doc.createElement('button');
  close.type = 'button';
  close.className = 'meteo-place-close';
  close.textContent = '×';
  close.setAttribute('aria-label', t('meteo.place.close'));
  const body = doc.createElement('div');
  root.append(close, body);
  doc.body.append(root);
  let pinned = false;
  let token = 0;
  close.addEventListener('click', () => { pinned = false; root.hidden = true; });
  const onKey = (e) => { if (e.key === 'Escape' && !root.hidden) { pinned = false; root.hidden = true; } };
  doc.addEventListener?.('keydown', onKey);
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  function place(at) {
    const view = doc.defaultView;
    const w = root.offsetWidth || 260;
    const h = root.offsetHeight || 240;
    root.style.left = `${Math.max(8, Math.min((view?.innerWidth ?? 1200) - w - 8, at.x + 16))}px`;
    root.style.top = `${Math.max(8, Math.min((view?.innerHeight ?? 800) - h - 8, at.y - 20))}px`;
  }

  function render(s, lang, detail, at) {
    const dl = el('dl');
    const rows = [...hydroCardRows(s, lang), ...(detail ? hydroDetailRows(detail, lang) : [])];
    for (const [key, value] of rows) dl.append(el('dt', '', t(key)), el('dd', '', value));
    const sub = [s.river, s.at ? t('st.measured', { at: warningTimeLabel(new Date(s.at).toISOString(), lang) }) : null].filter(Boolean).join(' · ');
    const nodes = [el('h3', '', t('hydro.title', { name: s.name })), el('p', 'meteo-place-sub', sub), dl];
    if (detail) {
      const svg = hydroSparklineSvg(detail);
      if (svg) {
        const wrap = el('div', 'hydro-spark-wrap');
        wrap.innerHTML = svg; // len čísla a konštanty z hydroSparklineSvg, žiadny text zo zdroja
        nodes.push(wrap, el('p', 'meteo-place-note', t(detail.forecast?.length ? 'hydro.spark-legend-forecast' : 'hydro.spark-legend')));
      }
      if (detail.page) {
        const a = el('a', 'meteo-place-note', t('hydro.open-shmu'));
        a.href = detail.page; a.target = '_blank'; a.rel = 'noopener';
        nodes.push(a);
      }
    } else if (pinned) {
      nodes.push(el('p', 'meteo-place-note', t('hydro.loading')));
    }
    nodes.push(el('p', 'meteo-place-note', t('hydro.gauge-note')), el('p', 'meteo-place-note', t('hydro.source')));
    body.replaceChildren(...nodes);
    root.hidden = false;
    place(at);
  }

  return {
    show(s, at, { pin = false, lang = 'sk' } = {}) {
      pinned = pin;
      const my = ++token;
      render(s, lang, null, at);
      if (!pin) return;
      Promise.resolve(fetchDetail(s.id)).then((detail) => {
        if (my !== token || root.hidden) return;
        render(s, lang, detail || null, at);
        if (!detail) body.append(el('p', 'meteo-place-note', t('hydro.detail-failed')));
      }).catch(() => {});
    },
    hide({ force = false } = {}) { if (pinned && !force) return; pinned = false; token += 1; root.hidden = true; },
    isPinned: () => pinned,
    destroy() { doc.removeEventListener?.('keydown', onKey); root.remove(); },
  };
}

/** Kolekcie bodov a popiskov (injektovateľné v testoch). */
export function createHydroPrimitives() {
  return { points: new Cesium.PointPrimitiveCollection(), labels: new Cesium.LabelCollection() };
}

export function createShmuHydroLayer({
  fetchImpl = null,
  doc = globalThis.document,
  primitivesFactory = createHydroPrimitives,
  cardFactory = createHydroCard,
  now = () => Date.now(),
  // Výška povrchu pod stanicou — spoločný groundFloor (/api/terrain/heights, cache); v testoch dvojník.
  groundFloor = { cached: cachedGroundFloor, resolve: resolveGroundFloorCells },
} = {}) {
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  let _viewer = null;
  let _enabled = false;
  let _stations = [];
  let _byId = new Map();
  let _prims = null;
  let _points = new Map(); // id → point
  let _shown = new Map(); // id → label
  let _observedAt = null;
  let _stale = false;
  let _lastError = null;
  let _postRender = null;
  let _lastRefresh = 0;
  let _card = null;
  let _listeners = null;
  let _hoverTimer = null;
  let _press = null;
  const _details = new Map(); // id → { at, data }

  const lang = () => (currentLanguage?.() === 'en' ? 'en' : 'sk');
  let _pos = new Map(); // id → Cartesian3 (zahodí sa po príchode výšok povrchu)
  function positionOf(s) {
    let p = _pos.get(s.id);
    if (!p) {
      const floor = groundFloor.cached(s.lat, s.lon);
      p = Cesium.Cartesian3.fromDegrees(s.lon, s.lat, Number.isFinite(floor) ? floor + HYDRO_LIFT_M : HYDRO_FALLBACK_HEIGHT_M);
      _pos.set(s.id, p);
    }
    return p;
  }

  let _warming = false;
  /** Dotiahne výšky povrchu pod stanicami (raz, s cache) a presunie body aj popisky na zem. Jedna dávka naraz. */
  function warmFloors() {
    if (_warming) return;
    const cold = _stations.filter((s) => !Number.isFinite(groundFloor.cached(s.lat, s.lon)));
    if (!cold.length) return;
    _warming = true;
    Promise.resolve(groundFloor.resolve(cold)).finally(() => { _warming = false; }).then(() => {
      _pos = new Map();
      if (!_enabled || !_prims) return;
      for (const s of _stations) {
        const point = _points.get(s.id);
        if (point) point.position = positionOf(s);
        const label = _shown.get(s.id);
        if (label) label.position = positionOf(s);
      }
      governorRequestRender('shmu-hydro');
    }).catch(() => { /* bez výšok ostanú body na náhradnej výške */ });
  }

  let _updating = null;
  async function runUpdate() {
    try {
      const response = await doFetch(HYDRO_URL);
      if (!response?.ok) { _lastError = `hydro HTTP ${response?.status}`; return false; }
      const payload = await response.json();
      if (!Array.isArray(payload?.stations)) { _lastError = 'malformed hydro'; return false; }
      _stations = payload.stations.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
      _byId = new Map(_stations.map((s) => [s.id, s]));
      _pos = new Map();
      _observedAt = payload.observedAt || null;
      _stale = payload.stale === true;
      _lastError = null;
      if (_enabled) {
        ensurePrims();
        for (const label of _shown.values()) _prims.labels.remove(label);
        _shown = new Map();
        rebuildPoints();
        refresh(true);
        warmFloors();
      }
      return true;
    } catch (error) {
      _lastError = String(error?.message || error);
      return false;
    }
  }

  async function fetchDetail(id) {
    const hit = _details.get(id);
    if (hit && now() - hit.at < 10 * 60_000) return hit.data;
    try {
      const res = await doFetch(`${HYDRO_URL}/station/${encodeURIComponent(id)}`);
      if (!res?.ok) return null;
      const data = await res.json();
      _details.set(id, { at: now(), data });
      return data;
    } catch { return null; }
  }

  function rebuildPoints() {
    if (!_prims) return;
    _prims.points.removeAll();
    _points = new Map();
    for (const s of _stations) {
      _points.set(s.id, _prims.points.add({
        id: `${HYDRO_PICK_PREFIX}${s.id}`,
        position: positionOf(s),
        color: Cesium.Color.fromCssColorString(hydroStateColor(s.state)),
        outlineColor: Cesium.Color.fromCssColorString('rgba(4,10,18,0.9)'),
        outlineWidth: 1.5,
        pixelSize: s.state > 0 ? 11 : s.forecast ? 8 : 6,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      }));
    }
  }

  function refresh(force = false) {
    if (!_viewer || !_enabled || !_prims) return;
    const ms = now();
    if (!force && ms - _lastRefresh < 250) return;
    _lastRefresh = ms;
    const scene = _viewer.scene;
    const h = scene.camera?.positionCartographic?.height;
    const labelsOn = Number.isFinite(h) && h < HYDRO_LABELS_BELOW_M;
    const occluder = scene.globe?.ellipsoid ? new Cesium.EllipsoidalOccluder(scene.globe.ellipsoid, scene.camera.positionWC) : null;
    const items = [];
    for (const s of _stations) {
      const pos = positionOf(s);
      const visible = !occluder || occluder.isPointVisible(pos);
      const point = _points.get(s.id);
      if (point) point.show = visible;
      if (!visible || (!labelsOn && !(s.state > 0))) continue;
      const win = Cesium.SceneTransforms.worldToWindowCoordinates?.(scene, pos) || Cesium.SceneTransforms.wgs84ToWindowCoordinates?.(scene, pos);
      if (!win) continue;
      items.push({ id: s.id, x: win.x, y: win.y, text: hydroLabelText(s), s, pos });
    }
    const keep = declutterHydroLabels(items);
    for (const [id, label] of _shown) {
      if (!keep.has(id)) { _prims.labels.remove(label); _shown.delete(id); }
    }
    for (const it of items) {
      if (!keep.has(it.id) || _shown.has(it.id)) continue;
      _shown.set(it.id, _prims.labels.add({
        id: `${HYDRO_PICK_PREFIX}${it.id}`,
        position: it.pos,
        text: it.text,
        font: '700 12px Inter, "Segoe UI", system-ui, sans-serif',
        fillColor: Cesium.Color.fromCssColorString(it.s.state > 0 ? hydroStateColor(it.s.state) : '#d8ecff'),
        outlineColor: Cesium.Color.fromCssColorString('rgba(0,0,0,0.9)'),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        horizontalOrigin: Cesium.HorizontalOrigin.RIGHT,
        pixelOffset: new Cesium.Cartesian2(-LABEL_GAP_PX, 0),
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      }));
    }
    governorRequestRender('shmu-hydro');
  }

  function stationAt(x, y) {
    let picked = null;
    try { picked = _viewer?.scene?.pick?.(new Cesium.Cartesian2(x, y)); } catch { picked = null; }
    const id = resolvePickId(picked);
    return id && String(id).startsWith(HYDRO_PICK_PREFIX) ? _byId.get(String(id).slice(HYDRO_PICK_PREFIX.length)) : null;
  }
  function localPoint(e) {
    const r = _viewer.scene.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function showCard(s, at, pin) {
    if (!_card && doc?.body) _card = cardFactory(doc, fetchDetail);
    _card?.show(s, at, { pin, lang: lang() });
  }
  function onMove(e) {
    if (e.buttons || e.pointerType === 'touch' || _card?.isPinned?.()) return;
    clearTimeout(_hoverTimer);
    const at = { x: e.clientX, y: e.clientY };
    const p = localPoint(e);
    _hoverTimer = setTimeout(() => {
      const s = stationAt(p.x, p.y);
      if (s) showCard(s, at, false); else _card?.hide();
    }, 90);
  }
  function onDown(e) { _press = { x: e.clientX, y: e.clientY, at: now() }; }
  function onUp(e) {
    const press = _press;
    _press = null;
    if (!press || !_enabled) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6 || now() - press.at > 600) return;
    const p = localPoint(e);
    const s = stationAt(p.x, p.y);
    if (s) showCard(s, { x: e.clientX, y: e.clientY }, true); else _card?.hide({ force: true });
  }
  function attach() {
    const canvas = _viewer?.scene?.canvas;
    if (!canvas?.addEventListener || _listeners) return;
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);
    _listeners = canvas;
    registerPickOwner(SHMU_HYDRO_LAYER_ID, (id) => String(id).startsWith(HYDRO_PICK_PREFIX));
  }
  function detach() {
    clearTimeout(_hoverTimer);
    if (_listeners) {
      _listeners.removeEventListener('pointermove', onMove);
      _listeners.removeEventListener('pointerdown', onDown);
      _listeners.removeEventListener('pointerup', onUp);
      _listeners = null;
    }
    unregisterPickOwner(SHMU_HYDRO_LAYER_ID);
    _card?.hide({ force: true });
  }
  function ensurePrims() {
    if (_prims || !_viewer) return;
    _prims = primitivesFactory();
    _viewer.scene.primitives.add(_prims.points);
    _viewer.scene.primitives.add(_prims.labels);
  }
  function clearPrims() {
    if (_prims) {
      try { _viewer?.scene?.primitives?.remove(_prims.labels); _viewer?.scene?.primitives?.remove(_prims.points); } catch { /* scéna zanikla */ }
    }
    _prims = null;
    _points = new Map();
    _shown = new Map();
  }

  const layer = {
    id: SHMU_HYDRO_LAYER_ID,
    name: 'Vodné toky (SHMÚ)',
    icon: '≈',
    get source() {
      const at = _observedAt ? ` · ${warningTimeLabel(_observedAt, lang())}` : '';
      return `SHMÚ — shmu.sk${at} · ${t('hydro.observation')}`;
    },
    updateInterval: 15 * 60 * 1000,

    init(viewer) {
      _viewer = viewer;
      if (viewer?.scene?.postRender?.addEventListener && !_postRender) {
        _postRender = () => refresh(false);
        viewer.scene.postRender.addEventListener(_postRender);
      }
    },
    enable() {
      _enabled = true;
      ensurePrims();
      attach();
      // Prvé update() volá manažér hneď po enable (manager.js); vlastné volanie tu stiahlo prehľad aj výšky
      // dvakrát (QA 2026-12-11: 2× /api/shmu-hydro, 2× /api/terrain/heights). Opätovné zapnutie ukáže hneď
      // posledné dáta, čerstvé dotiahne update() manažéra.
      if (_stations.length) { rebuildPoints(); refresh(true); }
    },
    disable() {
      _enabled = false;
      detach();
      clearPrims();
      governorRequestRender('shmu-hydro');
    },
    /** Obnova z /api/shmu-hydro; súbežné volania zdieľajú jednu požiadavku. */
    update() {
      if (!_updating) _updating = runUpdate().finally(() => { _updating = null; });
      return _updating;
    },
    getStats() {
      // source: riadok panela berie stats.source pred statickým meta zástupcu (to je po anglicky — QA 2026-12-11).
      return { count: _stations.length, lastUpdate: _observedAt ? Date.parse(_observedAt) : null, error: _lastError, stale: _stale, source: `SHMÚ — shmu.sk · ${t('hydro.observation')}` };
    },
    _getStateForTest() {
      return { enabled: _enabled, stations: _stations.length, points: _points.size, shown: _shown.size };
    },
    destroy(viewer) {
      this.disable();
      if (_postRender) { (viewer || _viewer)?.scene?.postRender?.removeEventListener?.(_postRender); _postRender = null; }
      _card?.destroy(); _card = null;
      _viewer = null;
    },
  };
  return layer;
}

export default createShmuHydroLayer();
