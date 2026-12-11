import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EN_STRINGS, SK_STRINGS } from '../i18nStrings.js';
import {
  createShmuHydroLayer, declutterHydroLabels, hydroCardRows, hydroDetailRows, hydroLabelPriority, hydroLabelText, hydroSparklineSvg,
  hydroStateKey, HYDRO_FALLBACK_HEIGHT_M, HYDRO_LABELS_BELOW_M, HYDRO_LIFT_M, HYDRO_PICK_PREFIX, SHMU_HYDRO_LAYER_ID,
} from './shmuHydroLayer.js';

/** Bez siete: výška povrchu neznáma (body na náhradnej výške). */
const noFloor = { cached: () => null, resolve: async () => {} };

const fake = (key, vars) => (vars ? `${key}:${Object.values(vars).join('|')}` : key);
const station = (o = {}) => ({ id: '5127', name: 'Devín', river: 'Dunaj', lat: 48.17, lon: 16.98, at: Date.UTC(2026, 11, 11, 21, 30), level: 251, trend: 'up', forecast: true, spa: [670, 760, 850], state: 0, ...o });

test('popisok: cm a šípka trendu, neaktívna pomlčka', () => {
  assert.equal(hydroLabelText(station()), '251 ↑');
  assert.equal(hydroLabelText(station({ trend: 'steady' })), '251');
  assert.equal(hydroLabelText(station({ trend: 'down', level: -7 })), '-7 ↓');
  assert.equal(hydroLabelText(station({ state: -1 })), '–');
  assert.equal(hydroLabelText(station({ level: null })), '–');
});

test('kľúč stavu: 0–3 a nehlási', () => {
  assert.equal(hydroStateKey(-1), 'hydro.state-off');
  assert.equal(hydroStateKey(0), 'hydro.state-0');
  assert.equal(hydroStateKey(3), 'hydro.state-3');
  assert.equal(hydroStateKey(7), 'hydro.state-3');
});

test('karta z prehľadu: stav s trendom, stupeň, koľko chýba do 1. SPA, hranice', () => {
  const rows = Object.fromEntries(hydroCardRows(station(), 'sk', fake));
  assert.equal(rows['hydro.level'], '251 cm · hydro.trend-up');
  assert.equal(rows['hydro.state'], 'hydro.state-0');
  assert.equal(rows['hydro.to-spa1'], 'hydro.below-spa1:419');
  assert.equal(rows['hydro.limits'], '670 / 760 / 850 cm');
  const over = Object.fromEntries(hydroCardRows(station({ level: 700, state: 1 }), 'sk', fake));
  assert.equal(over['hydro.to-spa1'], 'hydro.above-spa1:30');
  const bare = Object.fromEntries(hydroCardRows(station({ spa: [null, null, null], state: -1, trend: null }), 'en', fake));
  assert.equal(bare['hydro.to-spa1'], undefined, 'bez hranice ani riadok');
  assert.equal(bare['hydro.limits'], undefined);
  assert.equal(bare['hydro.state'], 'hydro.state-off');
  assert.equal(bare['hydro.level'], '251 cm');
});

test('karta z detailu: zmena za 24 h so znamienkom, výhľad modelovej predpovede', () => {
  const rows = Object.fromEntries(hydroDetailRows({ summary: { change24h: 133 }, outlook: { kind: 'rise', level: 293, at: Date.UTC(2026, 11, 12, 7) } }, 'sk', fake));
  assert.equal(rows['hydro.change24'], '+133 cm');
  assert.match(rows['hydro.forecast'], /^hydro\.forecast-rise:293\|/);
  assert.match(Object.fromEntries(hydroDetailRows({ outlook: { kind: 'fall', level: 120, at: 0 } }, 'sk', fake))['hydro.forecast'], /^hydro\.forecast-fall:120\|/);
  assert.equal(Object.fromEntries(hydroDetailRows({ outlook: { kind: 'bogus', level: 1, at: 0 } }, 'sk', fake))['hydro.forecast'], undefined);
  assert.equal(Object.fromEntries(hydroDetailRows({ summary: { change24h: -4 } }, 'sk', fake))['hydro.change24'], '−4 cm');
  assert.deepEqual(hydroDetailRows(null, 'sk', fake), []);
});

test('krivka: meranie plne, predpoveď prerušovane, hranice len blízko hladiny, žiadny text zo zdroja', () => {
  const d = {
    spa: [270, 760, 850],
    series: [[0, 118], [3_600_000, 200], [7_200_000, 251]],
    forecast: [[7_200_000, 251], [10_800_000, 293]],
  };
  const svg = hydroSparklineSvg(d);
  assert.match(svg, /^<svg class="hydro-spark"/);
  assert.equal((svg.match(/<path /g) || []).length, 2);
  assert.match(svg, /stroke-dasharray="4 3"/, 'predpoveď prerušovaná');
  assert.equal((svg.match(/<line /g) || []).length, 1, 'len 1. hranica (270) je pri hladine, 760 a 850 nie');
  assert.doesNotMatch(svg, /<text|<script|on\w+=/);
  assert.equal(hydroSparklineSvg({ series: [[0, 1]] }), '');
  assert.equal(hydroSparklineSvg(null), '');
});

function fakeViewer(height) {
  const added = [];
  return {
    added,
    scene: {
      primitives: { add(p) { added.push(p); }, remove(p) { const i = added.indexOf(p); if (i >= 0) added.splice(i, 1); }, contains: () => true, raiseToTop() {} },
      canvas: { addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      camera: { positionCartographic: { height }, positionWC: { x: 4e6, y: 1.3e6, z: 5.6e6 } },
      postRender: { addEventListener() {}, removeEventListener() {} },
    },
  };
}
const coll = () => ({ items: [], add(o) { this.items.push(o); return o; }, remove(o) { this.items = this.items.filter((x) => x !== o); }, removeAll() { this.items = []; } });

async function withProjection(fn) {
  const Cesium = await import('cesium');
  const orig = Cesium.SceneTransforms.worldToWindowCoordinates;
  // Bez plátna: stanice ďaleko od seba na obrazovke (popisky sa neprekrývajú).
  let n = 0;
  const seen = new Map();
  Cesium.SceneTransforms.worldToWindowCoordinates = (scene, pos) => {
    const k = `${pos.x}|${pos.y}`;
    if (!seen.has(k)) { seen.set(k, { x: 200 + (n % 4) * 200, y: 100 + Math.floor(n / 4) * 60 }); n += 1; }
    return seen.get(k);
  };
  try { await fn(); } finally { Cesium.SceneTransforms.worldToWindowCoordinates = orig; }
}

const PAYLOAD = {
  observedAt: '2026-12-11T21:30:00.000Z',
  stations: [
    station(),
    station({ id: '9410', name: 'Veľké Kapušany', lat: 48.54, lon: 22.08, level: 700, state: 2, trend: 'up', forecast: false }),
    station({ id: '9999', name: 'Mŕtva', lat: 48.9, lon: 21.0, level: null, state: -1, trend: null, forecast: false }),
    station({ id: 'bad', lat: null }),
  ],
};

test('vrstva: body pre všetky stanice s polohou, popisky pri zemi; vysoko len stanice so SPA; vypnutie upratuje', async () => {
  await withProjection(async () => {
    const viewer = fakeViewer(100_000);
    const prims = { points: coll(), labels: coll() };
    let i = 0;
    const urls = [];
    const layer = createShmuHydroLayer({
      fetchImpl: async (url) => { urls.push(url); return { ok: true, json: async () => PAYLOAD }; },
      doc: null,
      primitivesFactory: () => prims,
      now: () => (i += 1000),
      groundFloor: noFloor,
    });
    assert.equal(layer.id, SHMU_HYDRO_LAYER_ID);
    layer.init(viewer);
    layer.enable();
    assert.deepEqual(urls, [], 'enable nesťahuje — prvé update() volá manažér hneď po ňom');
    await Promise.all([layer.update(), layer.update()]);
    assert.deepEqual(urls, ['/api/shmu-hydro'], 'súbežné update() zdieľajú jednu požiadavku');
    assert.equal(layer.getStats().count, 3, 'stanica bez polohy vypadne');
    assert.equal(layer.getStats().lastUpdate, Date.parse(PAYLOAD.observedAt));
    assert.equal(viewer.added.length, 2, 'body + popisky');
    assert.deepEqual(prims.points.items.map((p) => p.id).sort(), [`${HYDRO_PICK_PREFIX}5127`, `${HYDRO_PICK_PREFIX}9410`, `${HYDRO_PICK_PREFIX}9999`]);
    const big = prims.points.items.find((p) => p.id.endsWith('9410'));
    assert.equal(big.pixelSize, 11, 'stanica so SPA je väčšia');
    assert.deepEqual(prims.labels.items.map((l) => l.text).sort(), ['251 ↑', '700 ↑', '–']);
    // Vysoko (celá SR): popisky len pri staniciach so SPA.
    viewer.scene.camera.positionCartographic.height = HYDRO_LABELS_BELOW_M + 1;
    await layer.update();
    assert.deepEqual(prims.labels.items.map((l) => l.id), [`${HYDRO_PICK_PREFIX}9410`]);
    layer.disable();
    assert.equal(viewer.added.length, 0);
    assert.equal(layer._getStateForTest().points, 0);
  });
});

test('vrstva: chyba servera sa ukáže v štatistike, staré stanice ostanú', async () => {
  let ok = true;
  const layer = createShmuHydroLayer({ fetchImpl: async () => (ok ? { ok: true, json: async () => PAYLOAD } : { ok: false, status: 502 }), doc: null, primitivesFactory: () => ({ points: coll(), labels: coll() }), groundFloor: noFloor });
  assert.equal(await layer.update(), true);
  ok = false;
  assert.equal(await layer.update(), false);
  assert.equal(layer.getStats().error, 'hydro HTTP 502');
  assert.equal(layer.getStats().count, 3);
});

test('karta po kliknutí dočíta detail stanice (cache 10 min v prehliadači)', async () => {
  await withProjection(async () => {
    let fetchDetail = null;
    const urls = [];
    let now = 0;
    const layer = createShmuHydroLayer({
      fetchImpl: async (url) => { urls.push(url); return { ok: true, json: async () => (url.includes('/station/') ? { id: '5127', series: [] } : PAYLOAD) }; },
      doc: { body: {} },
      primitivesFactory: () => ({ points: coll(), labels: coll() }),
      cardFactory: (doc, fd) => { fetchDetail = fd; return { show() {}, hide() {}, isPinned: () => false, destroy() {} }; },
      now: () => now,
      groundFloor: noFloor,
    });
    const viewer = fakeViewer(100_000);
    viewer.scene.pick = () => ({ id: `${HYDRO_PICK_PREFIX}5127` });
    layer.init(viewer);
    layer.enable();
    await layer.update();
    // klik = pointerdown + pointerup na tom istom mieste
    const handlers = {};
    viewer.scene.canvas.addEventListener = (type, fn) => { handlers[type] = fn; };
    layer.disable();
    layer.enable();
    assert.equal(layer._getStateForTest().points, 3, 'opätovné zapnutie hneď z posledných dát, bez sťahovania');
    assert.equal(urls.length, 1);
    handlers.pointerdown({ clientX: 10, clientY: 10 });
    handlers.pointerup({ clientX: 10, clientY: 10 });
    assert.equal(typeof fetchDetail, 'function');
    assert.deepEqual(await fetchDetail('5127'), { id: '5127', series: [] });
    await fetchDetail('5127');
    assert.equal(urls.filter((u) => u === '/api/shmu-hydro/station/5127').length, 1, 'druhé otvorenie z cache');
    now += 11 * 60_000;
    await fetchDetail('5127');
    assert.equal(urls.filter((u) => u === '/api/shmu-hydro/station/5127').length, 2);
    layer.destroy();
  });
});

test('priorita popiskov: vyšší stupeň SPA > predpovedná stanica > ostatné; prekrytie aj s bodom suseda', () => {
  assert.ok(hydroLabelPriority({ state: 3 }) > hydroLabelPriority({ state: 1, forecast: true }));
  assert.ok(hydroLabelPriority({ state: 1 }) > hydroLabelPriority({ state: 0, forecast: true }));
  assert.ok(hydroLabelPriority({ state: 0, forecast: true }) > hydroLabelPriority({ state: 0 }));
  assert.equal(hydroLabelPriority({ state: -1 }), 0);
  const at = (id, x, y, s) => ({ id, x, y, text: '251 ↑', s });
  // tri stanice na tom istom mieste: vyhrá tá so SPA, hoci má najvyššie id
  const keep = declutterHydroLabels([at('100', 300, 300, { state: 0 }), at('200', 302, 301, { state: 0, forecast: true }), at('999', 301, 299, { state: 2 })]);
  assert.deepEqual([...keep], ['999']);
  // ďaleko od seba: všetky
  assert.equal(declutterHydroLabels([at('1', 100, 100, {}), at('2', 400, 100, {}), at('3', 100, 300, {})]).size, 3);
  // popisok vľavo od bodu by prekryl bod suseda vľavo → neprejde
  assert.equal(declutterHydroLabels([at('1', 300, 100, { state: 1 }), at('2', 270, 100, {})]).size, 1);
});

test('výška: body na povrchu z groundFloor (+ zdvih), kým nie je známy, náhradná výška', async () => {
  await withProjection(async () => {
    const Cesium = await import('cesium');
    const floors = new Map();
    let resolved = 0;
    const groundFloor = {
      cached: (lat, lon) => floors.get(`${lat},${lon}`) ?? null,
      resolve: async (pts) => { resolved += pts.length; for (const p of pts) floors.set(`${p.lat},${p.lon}`, 600); },
    };
    const prims = { points: coll(), labels: coll() };
    const layer = createShmuHydroLayer({ fetchImpl: async () => ({ ok: true, json: async () => PAYLOAD }), doc: null, primitivesFactory: () => prims, groundFloor });
    const viewer = fakeViewer(100_000);
    layer.init(viewer);
    layer.enable();
    await layer.update();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(resolved, 3, 'jedna dávka pre stanice s polohou');
    const h = (pos) => Cesium.Cartographic.fromCartesian(pos).height;
    for (const p of prims.points.items) assert.ok(Math.abs(h(p.position) - (600 + HYDRO_LIFT_M)) < 0.5, `bod na povrchu: ${h(p.position)}`);
    for (const l of prims.labels.items) assert.ok(Math.abs(h(l.position) - (600 + HYDRO_LIFT_M)) < 0.5, 'popisok tiež');
    // ďalšie obnovenie už výšky nepýta
    await layer.update();
    assert.equal(resolved, 3);
    layer.destroy();
    const prims2 = { points: coll(), labels: coll() };
    let coldBatches = 0;
    const cold2 = createShmuHydroLayer({ fetchImpl: async () => ({ ok: true, json: async () => PAYLOAD }), doc: null, primitivesFactory: () => prims2, groundFloor: { cached: () => null, resolve: () => { coldBatches += 1; return new Promise(() => {}); } } });
    cold2.init(fakeViewer(100_000));
    cold2.enable();
    await cold2.update();
    await cold2.update();
    assert.equal(coldBatches, 1, 'kým beží dávka výšok, ďalšia sa nepýta (QA: 2× /api/terrain/heights)');
    assert.ok(Math.abs(h(prims2.points.items[0].position) - HYDRO_FALLBACK_HEIGHT_M) < 0.5, 'kým výška nepríde, náhradná');
    cold2.destroy();
  });
});

test('i18n: všetky kľúče vrstvy v oboch jazykoch', () => {
  const src = readFileSync(new URL('./shmuHydroLayer.js', import.meta.url), 'utf8');
  const keys = new Set([...src.matchAll(/\b(?:t|translate)\('([a-z][\w.-]+)'/g)].map((m) => m[1]));
  for (const k of ['hydro.state-0', 'hydro.state-1', 'hydro.state-2', 'hydro.state-3', 'hydro.state-off', 'hydro.trend-up', 'hydro.trend-down', 'hydro.trend-steady', 'hydro.forecast-rise', 'hydro.forecast-fall', 'hydro.forecast-steady', 'layer.shmu-hydro.name']) keys.add(k);
  assert.ok(keys.size >= 15, `málo kľúčov: ${keys.size}`);
  for (const k of keys) {
    assert.ok(EN_STRINGS[k], `EN: ${k}`);
    assert.ok(SK_STRINGS[k], `SK: ${k}`);
  }
});

test('riadok panela: zdroj v jazyku rozhrania (stats.source má prednosť pred meta zástupcu)', async () => {
  const { setLanguage, _resetLanguageForTest } = await import('../i18n.js');
  const layer = createShmuHydroLayer({ fetchImpl: async () => ({ ok: true, json: async () => PAYLOAD }), doc: null, primitivesFactory: () => ({ points: coll(), labels: coll() }), groundFloor: noFloor });
  try {
    setLanguage('sk', { reload: false });
    assert.equal(layer.getStats().source, 'SHMÚ — shmu.sk · MERANIE, operatívne (bez korekcie)');
    setLanguage('en', { reload: false });
    assert.equal(layer.getStats().source, 'SHMÚ — shmu.sk · MEASUREMENT, operational (uncorrected)');
  } finally {
    _resetLanguageForTest();
  }
});
