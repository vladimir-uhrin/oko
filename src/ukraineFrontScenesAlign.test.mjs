// Výrezy smerov na dnešnej línii (2026-12-11, vlastník vybral bod 2): statické rámce
// zo septembra stáli nad ruskou stranou (Pokrovsk: stred 11 km za líniou, 56 %
// výrezu okupované). Výrez sa posúva na najbližší bod línie kontaktu.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FRONT_ALIGN_MAX_SHIFT,
  alignFrontSceneRect,
  frontFramingUnmoved,
  frontRealignStep,
  frontSceneById,
  frontSceneFraming,
} from './ukraineFrontScenes.js';

/** Línia ako ukraineDeepState.nearestContactPoint (LON, LAT) nad lomenou čiarou. */
function contactPointFor(path) {
  return (lon, lat) => {
    const kx = 111.32 * Math.cos((lat * Math.PI) / 180); const ky = 111.32;
    let best = null; let bestD = Infinity;
    for (let i = 1; i < path.length; i += 1) {
      const ax = (path[i - 1][0] - lon) * kx; const ay = (path[i - 1][1] - lat) * ky;
      const bx = (path[i][0] - lon) * kx; const by = (path[i][1] - lat) * ky;
      const dx = bx - ax; const dy = by - ay; const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + t * dx; const py = ay + t * dy; const d = Math.hypot(px, py);
      if (d < bestD) { bestD = d; best = { lon: lon + px / kx, lat: lat + py / ky, km: d }; }
    }
    return best;
  };
}
const rectCenter = ([w, s, e, n]) => ({ lon: (w + e) / 2, lat: (s + n) / 2 });

test('Pokrovsk: stred výrezu sa presunie na dnešnú líniu, rozpätie ostane', () => {
  const scene = frontSceneById('pokrovsk');
  // Línia S–J 0,15° západne od kotvy (≈ 11 km): kotva aj stred rámca sú na „ruskej" strane.
  const line = [[37.05, 47.7], [37.05, 48.9]];
  const fit = alignFrontSceneRect(scene, contactPointFor(line));
  assert.equal(fit.aligned, true);
  const c = rectCenter(fit.rectDegrees);
  assert.ok(Math.abs(c.lon - 37.05) < 1e-9, `stred na línii, nie ${c.lon}`);
  assert.ok(Math.abs(c.lat - 48.3) < 1e-9, 'severojužne k najbližšiemu bodu (kotva 48,3)');
  assert.deepEqual(fit.center, { lon: c.lon, lat: c.lat });
  const [w, s, e, n] = scene.rectDegrees;
  const [w2, s2, e2, n2] = fit.rectDegrees;
  assert.ok(Math.abs((e2 - w2) - (e - w)) < 1e-9 && Math.abs((n2 - s2) - (n - s)) < 1e-9, 'rozpätie sa nemení');
  assert.ok(fit.shiftKm > 10 && fit.shiftKm < 15, `posun ≈ 13 km, nie ${fit.shiftKm}`);
  // Kamera mieri na nový stred: rovnaká výška, posunutá o ten istý vektor.
  const before = frontSceneFraming(scene.rectDegrees, { karta: true });
  const after = frontSceneFraming(fit.rectDegrees, { karta: true });
  assert.equal(after.heightM, before.heightM);
  assert.ok(Math.abs((after.lon - before.lon) - (c.lon - rectCenter(scene.rectDegrees).lon)) < 1e-9);
});

test('posun je obmedzený: kotva smeru ostane vo výreze aj pri vzdialenej línii', () => {
  const scene = frontSceneById('huliaipole');
  const far = alignFrontSceneRect(scene, () => ({ lon: scene.center.lon + 3, lat: scene.center.lat - 2, km: 300 }));
  const [w, s, e, n] = scene.rectDegrees;
  const [w2, s2, e2, n2] = far.rectDegrees;
  assert.ok(Math.abs((w2 - w) - (e - w) * FRONT_ALIGN_MAX_SHIFT) < 1e-9, 'na východ najviac o podiel rozpätia');
  assert.ok(Math.abs((s2 - s) + (n - s) * FRONT_ALIGN_MAX_SHIFT) < 1e-9, 'na juh najviac o podiel rozpätia');
  const { lon, lat } = scene.center;
  assert.ok(lon >= w2 && lon <= e2 && lat >= s2 && lat <= n2, 'kotva vo výreze');
});

test('bez línie, pri prehľade a pri chybe ostáva statický výrez', () => {
  const scene = frontSceneById('kostiantynivka');
  for (const cp of [() => null, () => ({ lon: NaN, lat: 48 }), () => { throw new Error('bez snímky'); }, null]) {
    const fit = alignFrontSceneRect(scene, cp);
    assert.equal(fit.aligned, false);
    assert.deepEqual(fit.rectDegrees, scene.rectDegrees);
    assert.equal(fit.shiftKm, 0);
  }
  const overview = frontSceneById('front');
  let asked = false;
  const fit = alignFrontSceneRect(overview, () => { asked = true; return { lon: 37, lat: 48 }; });
  assert.equal(fit.aligned, false);
  assert.equal(asked, false, 'prehľad celého frontu sa nepýta na líniu');
  assert.deepEqual(fit.rectDegrees, overview.rectDegrees);
  assert.equal(alignFrontSceneRect(null, () => null).aligned, false);
});

test('línia sa pýta pre kotvu smeru v poradí LON, LAT', () => {
  const scene = frontSceneById('kupiansk');
  const calls = [];
  alignFrontSceneRect(scene, (lon, lat) => { calls.push([lon, lat]); return null; });
  assert.deepEqual(calls, [[scene.center.lon, scene.center.lat]]);
});

test('dorovnanie po príchode snímky len keď kamera stojí v cieli preletu', () => {
  const framing = { lon: 37.2, lat: 47.85, heightM: 97_200 };
  assert.equal(frontFramingUnmoved(framing, { lon: 37.2001, lat: 47.8501, heightM: 97_000 }), true);
  assert.equal(frontFramingUnmoved(framing, { lon: 37.35, lat: 47.85, heightM: 97_200 }), false, 'posunutá o ~11 km');
  assert.equal(frontFramingUnmoved(framing, { lon: 37.2, lat: 47.85, heightM: 40_000 }), false, 'priblížená');
  assert.equal(frontFramingUnmoved(framing, null), false);
  assert.equal(frontFramingUnmoved(framing, { lon: NaN, lat: 47.85, heightM: 97_200 }), false);
});

test('snímka DeepState po prelete: dorovnať počas letu aj v cieli; nie po zásahu používateľa', () => {
  const framing = { lon: 37.225, lat: 48.121, heightM: 97_200 };
  const atTarget = { lon: 37.225, lat: 48.121, heightM: 97_200 };
  const elsewhere = { lon: 34.0, lat: 50.0, heightM: 900_000 };
  const flight = (o) => ({ framing, aligned: false, flying: false, cancelled: false, ...o });
  assert.equal(frontRealignStep(null, { hasLine: true }), 'none');
  assert.equal(frontRealignStep(flight({ aligned: true }), { hasLine: true, camera: atTarget }), 'none', 'už zarovnaný výrez sa nehýbe');
  assert.equal(frontRealignStep(flight({ flying: true }), { hasLine: false, camera: elsewhere }), 'wait', 'línia ešte nie je');
  // Karta prehliadača na pozadí: let stojí na začiatku, hodiny bežia ďalej → stále „letí".
  assert.equal(frontRealignStep(flight({ flying: true }), { hasLine: true, camera: elsewhere }), 'fly');
  assert.equal(frontRealignStep(flight(), { hasLine: true, camera: atTarget }), 'fly', 'dorazil a nikto nehýbal');
  assert.equal(frontRealignStep(flight(), { hasLine: true, camera: elsewhere }), 'skip', 'po prelete s mapou pohli');
  assert.equal(frontRealignStep(flight({ cancelled: true }), { hasLine: true, camera: atTarget }), 'skip', 'let prerušil používateľ');
});
