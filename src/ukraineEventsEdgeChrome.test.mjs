// src/ukraineEventsEdgeChrome.test.mjs — kartičky správ frontu pri okraji obrazovky
// nesmú ležať na chróme (2026-12-11). Zmerané na scéne ?front=pokrovsk pri 1440×900:
// kartička „Lyman" pri hornom okraji mala [1199,42 – 1403,103] a prepínač jazyka
// #lang-switch [1322,30 – 1404,103] nebol medzi prekážkami.
import test from 'node:test';
import assert from 'node:assert/strict';

import { CARD_OBSTACLE_SELECTOR, clampAnchorToViewport, layoutCards, nudgeEdgeAnchor, obstacleBoxes } from './ukraineEventsLayer.js';

const VIEW = { w: 1440, h: 900 };
const LANG = { left: 1322, top: 30, width: 82, height: 73 }; // #lang-switch (SK·EN, Články, Súkromie)
const CREDITS = { left: 24, top: 660, width: 388, height: 13 }; // riadok atribúcie DeepState
const CARD = { w: 204, h: 62 };
const hit = (a, b) => !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);

test('prepínač jazyka a riadok atribúcie sú prekážkami kartičiek', () => {
  const list = CARD_OBSTACLE_SELECTOR.split(',').map((s) => s.trim());
  assert.ok(list.includes('#lang-switch'), 'prepínač jazyka (SK·EN, Články, Súkromie)');
  assert.ok(list.includes('#cesium-credits .cesium-widget-credits'), 'riadok atribúcie zdrojov');
});

test('kartička udalosti za horným okrajom vpravo sa odsunie z prepínača jazyka', () => {
  const obstacles = obstacleBoxes([LANG], { left: 0, top: 0 }, VIEW);
  // Miesto udalosti je nad záberom vpravo hore (Lyman zo scény Pokrovsk) → kotva sa pritiahne k okraju.
  const target = { x: 1300, y: -180 };
  const edge = clampAnchorToViewport(target.x, target.y, VIEW.w, VIEW.h);
  assert.equal(edge.edge, true);
  const anchor = nudgeEdgeAnchor(edge, obstacles, VIEW.w, VIEW.h, target);
  assert.ok(anchor, 'voľné miesto existuje');
  const boxes = layoutCards([{ id: 'lyman', x: anchor.x, y: anchor.y, ...CARD, gap: 10 }], { viewport: VIEW, obstacles });
  const box = boxes.get('lyman');
  assert.ok(box, 'kartička sa ukáže');
  assert.equal(hit(box, obstacles[0]), false, `kartička ${JSON.stringify(box)} neleží na prepínači jazyka`);
});

// ── Panel narastie, kamera stojí (telefón 375×812, 2026-12-11) ─────────────────
// Titulok KARTY dostal stav a zdroje až po načítaní dát a kartička Kramatorska ostala
// 14 px cez jeho roh: rozloženie sa prepočítavalo len pri pohybe kamery.
function fakeEl(doc, tag) {
  const classes = new Set();
  const el = {
    tag, children: [], parent: null, textContent: '', hidden: false, dataset: {}, title: '', type: '', src: '', alt: '',
    style: { setProperty() {}, removeProperty() {} },
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); for (const c of String(v).split(/\s+/)) if (c) classes.add(c); },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => { if (on === undefined ? !classes.has(c) : on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) },
    appendChild(c) { el.children.push(c); c.parent = el; return c; },
    insertBefore(c) { el.children.push(c); c.parent = el; return c; },
    replaceChildren(...cs) { el.children = [...cs]; },
    remove() { el.parent = null; },
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null,
    contains(n) { for (let p = n; p; p = p.parent) if (p === el) return true; return false; },
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 375, height: 812 }),
    clientWidth: 375, clientHeight: 812, offsetWidth: 0, offsetHeight: 0,
    ownerDocument: doc,
  };
  return el;
}

test('panel narastie pri stojacej kamere → kartička sa preloží mimo neho', async () => {
  const Cesium = await import('cesium');
  const { createUkraineEventsLayer, obstacleSignature } = await import('./ukraineEventsLayer.js');
  const title = { rect: { left: 12, top: 54, width: 171, height: 60 } }; // titulok KARTY pred načítaním dát
  const titleEl = { getBoundingClientRect: () => ({ ...title.rect }), closest: () => null };
  const doc = { createElement: (tag) => fakeEl(doc, tag), addEventListener() {}, removeEventListener() {}, querySelectorAll: () => [titleEl], defaultView: null };
  const container = fakeEl(doc, 'div');
  const post = [];
  let renders = 0;
  const evt = () => ({ addEventListener() {}, removeEventListener() {} });
  const viewer = {
    container,
    scene: {
      primitives: { add: (p) => p, remove() {} },
      requestRender() { renders += 1; },
      postRender: { addEventListener: (fn) => post.push(fn), removeEventListener() {} },
      mode: Cesium.SceneMode.SCENE3D,
      canvas: null,
      camera: {
        positionCartographic: { height: 90_000 },
        positionWC: new Cesium.Cartesian3(3.5e6, 2.7e6, 4.7e6), heading: 0, pitch: -1,
        computeViewRectangle: () => Cesium.Rectangle.fromDegrees(36, 47, 39, 50),
      },
    },
    camera: { moveEnd: evt(), changed: evt() },
  };
  const layer = createUkraineEventsLayer({ viewer, documentRef: doc, translate: (k) => k, lang: 'sk', terrainSampler: null, translateTextImpl: null, obstacleWatchMs: 10 });
  const orig = Cesium.SceneTransforms.worldToWindowCoordinates;
  Cesium.SceneTransforms.worldToWindowCoordinates = () => new Cesium.Cartesian2(200, 160); // kotva tesne pod titulkom
  const boxOf = (card) => {
    const m = /translate\((-?\d+)px, (-?\d+)px\)/.exec(card.style.transform || '');
    return m ? { x: Number(m[1]), y: Number(m[2]), w: 204, h: 52 } : null;
  };
  try {
    layer.setEvents([{ t: Date.now(), dayOnly: false, precision: 'settlement', approx: false, severity: 'minor', level: 'media', src: 'media', reports: 1, sources: [{ name: 'Kanál', url: 'https://t.me/x/1' }], noImage: false, id: 'k', type: 'video', place: 'Kramatorsk', lat: 48.72, lon: 37.55, image: null, media: [], status: 's' }]);
    layer.show();
    post.forEach((fn) => fn());
    const card = layer._getStateForTest().cards.get('k').el;
    assert.equal(card.style.visibility, 'visible');
    const before = boxOf(card);
    const titleBox = () => ({ x: title.rect.left, y: title.rect.top, w: title.rect.width, h: title.rect.height });
    assert.equal(hit(before, titleBox()), false, 'na začiatku mimo titulku');
    // Titulok dostane stav a zdroje: narastie cez kartičku. Kamera stojí, nikto neklikol.
    title.rect = { left: 12, top: 54, width: 171, height: 170 };
    assert.equal(hit(before, titleBox()), true, 'scenár: nový titulok by kartičku prekryl');
    const rendersBefore = renders;
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(renders > rendersBefore, 'strážca prekážok vyžiadal prekreslenie');
    post.forEach((fn) => fn()); // prekreslenie (úsporný režim)
    const after = boxOf(card);
    assert.ok(card.style.visibility === 'hidden' || !hit(after, titleBox()), `kartička ${JSON.stringify(after)} mimo titulku ${JSON.stringify(titleBox())}`);
    // Bez zmeny prekážok strážca nič nežiada (žiadne zbytočné prekresľovanie).
    const settled = renders;
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(renders, settled, 'stále prekážky = žiadne prekreslenie');
  } finally {
    Cesium.SceneTransforms.worldToWindowCoordinates = orig;
    layer.destroy();
  }
  assert.equal(obstacleSignature([{ x: 1.2, y: 2.6, w: 3, h: 4 }]), '1,3,3,4');
});

test('kartička pri dolnom okraji vľavo nezakryje riadok atribúcie', () => {
  const obstacles = obstacleBoxes([CREDITS], { left: 0, top: 0 }, VIEW);
  const target = { x: 200, y: 760 };
  const boxes = layoutCards([{ id: 'x', x: target.x, y: target.y, ...CARD }], { viewport: VIEW, obstacles });
  const box = boxes.get('x');
  assert.ok(box === null || !hit(box, obstacles[0]), 'buď mimo atribúcie, alebo skrytá');
});
