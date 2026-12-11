// Celý front do voľnej plochy medzi panelmi (2026-12-12, vlastník: „Áno, oprav").
// Okolive.sk po vydaní b14e1524: prehľad mieril ~1,4° severnejšie od stredu rámca —
// Záporožie a Cherson ležali pod časovou osou, na telefóne aj mimo okna vľavo.
// Rozloženia panelov sú namerané v prehliadači (`?front=front`, 1440×900 a 390×844).
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FRONT_OVERVIEW_FOCUS,
  FRONT_OVERVIEW_MAX_HEIGHT_M,
  frontFreeBox,
  frontOverviewFraming,
  frontOverviewRefitStep,
  frontProjectGround,
  frontSceneById,
  frontSceneFraming,
} from './ukraineFrontScenes.js';

const b = (x, y, w, h) => ({ x, y, w, h });
// PC 1440×900: časová os, hlavička, ľavý stĺpec panelov, titulok, legenda, náhľad, nástroje KARTY, jazyk, pás „Čo sa deje teraz".
const PC = {
  width: 1440,
  height: 900,
  obstacles: [
    b(130, 760, 1180, 127), b(36, 32, 325, 57), b(554, 32, 332, 36),
    ...[159, 233, 321, 383, 445, 519, 605, 667, 717, 793].map((y) => b(52, y, 280, 48)),
    b(36, 98, 302, 50), b(1004, 625, 400, 122), b(1236, 224, 168, 126), b(1232, 176, 172, 40), b(1322, 30, 82, 73), b(640, 98, 160, 27),
  ],
};
// Telefón 390×844: časová os, titulok a náhľad KARTY, nástroje, horné tlačidlá, spodná lišta.
const PHONE = {
  width: 390,
  height: 844,
  obstacles: [b(8, 535, 374, 238), b(12, 14, 123, 20), b(242, 6, 140, 44), b(12, 54, 186, 118), b(254, 100, 124, 94), b(206, 54, 172, 40), b(0, 786, 390, 58)],
};
// Sídla na okrajoch frontu: Cherson (juhozápad), Huľajpole (juh), Kreminna (východ), Kupiansk, Sumy (sever).
const TOWNS = { Kherson: [32.62, 46.64], Huliaipole: [36.26, 47.66], Kreminna: [38.22, 49.05], Kupiansk: [37.61, 49.71], Sumy: [34.8, 50.91] };
const FOCUS_CORNERS = (() => { const [w, s, e, n] = FRONT_OVERVIEW_FOCUS; return { SW: [w, s], SE: [e, s], NW: [w, n], NE: [e, n] }; })();
const inside = (p, r) => p && p.x >= r.x - 0.5 && p.x <= r.x + r.w + 0.5 && p.y >= r.y - 0.5 && p.y <= r.y + r.h + 0.5;
const underPanel = (p, obstacles) => obstacles.some((o) => p.x > o.x && p.x < o.x + o.w && p.y > o.y && p.y < o.y + o.h);
const distanceToSceneKm = (cam) => {
  const c = frontSceneById('front').center;
  const dy = (cam.lat - c.lat) * 111.32; const dx = (cam.lon - c.lon) * 111.32 * Math.cos((c.lat * Math.PI) / 180);
  return Math.hypot(dx, dy, cam.heightM / 1000);
};

test('projekcia: os pohľadu dopadne do stredu okna, vodorovné zorné pole pri šírke > výške', () => {
  const cam = { lon: 36, lat: 47, heightM: 500_000, pitchDeg: -72 };
  // Bod na osi pohľadu (rovina; pokles zakrivenia pri 160 km ≈ 2 km) → stred okna.
  const ahead = (500_000 / Math.tan((72 * Math.PI) / 180)) / 111_320;
  const p = frontProjectGround(36, 47 + ahead, cam, { width: 1440, height: 900, fovDeg: 60 });
  assert.ok(Math.abs(p.x - 720) < 0.5 && Math.abs(p.y - 450) < 6, JSON.stringify(p));
  // Nadir: bod h·tan(30°) na východ leží na pravom okraji (vodorovné zorné pole 60°).
  const nadir = { lon: 36, lat: 47, heightM: 100_000, pitchDeg: -90 };
  const east = (100_000 * Math.tan(Math.PI / 6)) / (111_320 * Math.cos((47 * Math.PI) / 180));
  const r = frontProjectGround(36 + east, 47, nadir, { width: 1440, height: 900, fovDeg: 60 });
  assert.ok(Math.abs(r.x - 1440) < 3, `pravý okraj ${r.x}`);
  // Na výšku je 60° zvislé: bod h·tan(30°) na sever je na hornom okraji.
  const t = frontProjectGround(36, 47 + (100_000 * Math.tan(Math.PI / 6)) / 111_320, nadir, { width: 390, height: 844, fovDeg: 60 });
  assert.ok(Math.abs(t.y) < 3, `horný okraj ${t.y}`);
});

test('pôvodný rámec prehľadu: Cherson pod časovou osou na PC, na telefóne mimo okna (regresia)', () => {
  const old = frontSceneFraming(frontSceneById('front').rectDegrees, { overview: true });
  const pc = frontProjectGround(...TOWNS.Kherson, old, PC);
  assert.ok(pc.y > 760, `PC: Cherson y=${pc.y.toFixed(0)} (časová os od 760)`);
  const tel = frontProjectGround(...TOWNS.Kherson, old, PHONE);
  assert.ok(tel.x < 0 || tel.y > 535, `telefón: Cherson ${tel.x.toFixed(0)},${tel.y.toFixed(0)}`);
});

for (const [name, layout] of [['PC 1440×900', PC], ['telefón 390×844', PHONE]]) {
  test(`${name}: celý front je vo voľnej ploche, nič z neho pod panelom`, () => {
    const f = frontOverviewFraming(layout);
    assert.ok(f, 'rámec');
    for (const [town, ll] of Object.entries({ ...TOWNS, ...FOCUS_CORNERS })) {
      const p = frontProjectGround(...ll, f, layout);
      assert.ok(inside(p, f.box), `${town} ${p?.x.toFixed(0)},${p?.y.toFixed(0)} mimo ${JSON.stringify(f.box)}`);
      assert.ok(!underPanel(p, layout.obstacles), `${town} pod panelom`);
    }
    // Front plochu naozaj vyplní (nie drobný v strede): aspoň jeden rozmer ≥ 95 % plochy.
    const pts = Object.values(FOCUS_CORNERS).map((ll) => frontProjectGround(...ll, f, layout));
    const w = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
    const h = Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y));
    assert.ok(Math.max(w / f.box.w, h / f.box.h) > 0.95, `využitie ${(w / f.box.w).toFixed(2)} × ${(h / f.box.h).toFixed(2)}`);
    // Brána priblíženia (1,5 mil. m od stredu scény) nesmie schovať body a panely KARTY.
    assert.ok(distanceToSceneKm(f) < 1450, `vzdialenosť ${distanceToSceneKm(f).toFixed(0)} km`);
    assert.equal(f.headingDeg, 0);
  });
}

test('voľná plocha: medzi ľavým stĺpcom, legendou a časovou osou (PC); pod KARTOU a nad osou (telefón)', () => {
  const pc = frontFreeBox({ w: PC.width, h: PC.height }, PC.obstacles, { aspect: 0.86 });
  assert.ok(pc.x >= 332 && pc.x + pc.w <= 1004 && pc.y + pc.h <= 760 && pc.y >= 125, JSON.stringify(pc));
  const tel = frontFreeBox({ w: PHONE.width, h: PHONE.height }, PHONE.obstacles, { aspect: 0.86 });
  assert.deepEqual(tel, { x: 0, y: 202, w: 390, h: 325 });
  assert.deepEqual(frontFreeBox({ w: 800, h: 600 }, []), { x: 0, y: 0, w: 800, h: 600 });
  assert.equal(frontFreeBox({ w: 0, h: 600 }, []), null);
  assert.equal(frontFreeBox({ w: 800, h: 600 }, [b(-10, -10, 900, 700)]), null);
});

test('malý telefón: strop výšky drží body viditeľné, stred frontu ostane vo voľnej ploche', () => {
  const se = { width: 375, height: 667, obstacles: [b(8, 358, 359, 238), b(12, 54, 186, 118), b(240, 100, 124, 94), b(0, 609, 375, 58)] };
  const f = frontOverviewFraming(se);
  assert.ok(f.heightM <= FRONT_OVERVIEW_MAX_HEIGHT_M);
  assert.ok(distanceToSceneKm(f) < 1500, `vzdialenosť ${distanceToSceneKm(f).toFixed(0)} km`);
  const [w, s, e, n] = FRONT_OVERVIEW_FOCUS;
  assert.ok(inside(frontProjectGround((w + e) / 2, (s + n) / 2, f, se), f.box), 'stred frontu');
});

test('panely zakryjú takmer celé okno (otvorený výsuv): rámec cez celé okno, nie do štrbiny', () => {
  const f = frontOverviewFraming({ width: 390, height: 844, obstacles: [b(0, 60, 390, 760)] });
  assert.ok(f.box.w > 300 && f.box.h > 700, JSON.stringify(f.box));
  assert.equal(frontOverviewFraming({ width: 0, height: 844 }), null);
});

test('dorovnanie prehľadu: len kým kameru nikto neprevzal a len pri zmene rámca', () => {
  const framing = { lon: 35.7, lat: 45.2, heightM: 1_100_000 };
  const near = { lon: 35.71, lat: 45.2, heightM: 1_110_000 };
  const far = { lon: 35.7, lat: 44.2, heightM: 1_250_000 };
  assert.equal(frontOverviewRefitStep(null, far, framing), 'stop');
  assert.equal(frontOverviewRefitStep({ framing, flying: true, cancelled: true }, far, framing), 'stop', 'návštevník let prerušil');
  assert.equal(frontOverviewRefitStep({ framing, flying: true, cancelled: false }, far, { lon: 30, lat: 50, heightM: 9e6 }), 'fly', 'počas letu sa cieľ posunie');
  assert.equal(frontOverviewRefitStep({ framing, flying: false, cancelled: false }, far, framing), 'fly', 'kamera stojí v cieli');
  assert.equal(frontOverviewRefitStep({ framing, flying: false, cancelled: false }, far, { lon: 36.5, lat: 48, heightM: 300_000 }), 'stop', 'návštevník priblížil mapu');
  assert.equal(frontOverviewRefitStep({ framing, flying: false, cancelled: false }, near, framing), 'none', 'malá zmena nehýbe kamerou');
  assert.equal(frontOverviewRefitStep({ framing, flying: false, cancelled: false }, null, framing), 'none', 'rozloženie sa nezmenilo');
});
