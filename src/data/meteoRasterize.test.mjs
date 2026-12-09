// src/data/meteoRasterize.test.mjs
// Meteorológia sveta — rasterizácia NetCDF → RGBA (2026-09-17, krok 1 fázy 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterizeMeteoField, runIsoOf } from './meteoRasterize.js';
import { dequantize, WIND_COMPONENT_RANGE, WIND_SPEED_RANGE, TEMP_RANGE } from './meteoField.js';

/** Mini NetCDF mock v tvare, aký vracia parseNetcdf3 (len čo rasterizácia číta). */
function mockNc({ lats, lons, vars, reftimeHours, reftimeUnits }) {
  const dims = [
    { name: 'time', size: 1 },
    { name: 'lat', size: lats.length },
    { name: 'lon', size: lons.length },
  ];
  const varEntries = {};
  for (const [name, data] of Object.entries(vars)) {
    varEntries[name] = { name, dims: ['time', 'lat', 'lon'], attrs: {}, data: Float32Array.from(data) };
  }
  varEntries.lat = { name: 'lat', dims: ['lat'], attrs: {}, data: Float32Array.from(lats) };
  varEntries.lon = { name: 'lon', dims: ['lon'], attrs: {}, data: Float32Array.from(lons) };
  if (reftimeHours !== undefined) {
    varEntries.reftime = { name: 'reftime', dims: ['time'], attrs: { units: reftimeUnits || 'Hour since 2026-09-01T00:00:00Z' }, data: Float64Array.from([reftimeHours]) };
  }
  return {
    dims,
    attrs: {},
    vars: varEntries,
    read(name) { return this.vars[name]?.data; },
  };
}

test('skalárne pole: prevod K → °C, kvantizácia do R=G=B, alfa 255, rozmery', () => {
  // 2 riadky (lat) × 3 stĺpce (lon), NCSS poradie −180..180 ⇒ bez posunu.
  const nc = mockNc({
    lats: [45, -45], // sever hore (northUp)
    lons: [-180, 0, 180],
    vars: { Temperature_height_above_ground: [273.15, 300.15, 233.15, 313.15, 253.15, 283.15] },
  });
  const { data, width, height } = rasterizeMeteoField('temp', nc);
  assert.equal(width, 3);
  assert.equal(height, 2);
  assert.equal(data.length, 2 * 3 * 4);
  const px = (r, c) => data.subarray((r * 3 + c) * 4, (r * 3 + c) * 4 + 4);
  // Float32: 273,15 − 273,15 ≈ −0,005 °C, takže stred rozsahu 127 alebo 128.
  assert.ok(Math.abs(px(0, 0)[0] - 128) <= 1, '0 °C ≈ stred rozsahu −60..60');
  assert.equal(px(0, 0)[1], px(0, 0)[0]);
  assert.equal(px(0, 0)[2], px(0, 0)[0]);
  assert.equal(px(0, 0)[3], 255);
  assert.ok(Math.abs(dequantize(px(0, 1)[0], TEMP_RANGE) - 27) < 0.5, '27 °C ≈ 300 K');
  assert.ok(Math.abs(dequantize(px(0, 2)[0], TEMP_RANGE) - (-40)) < 0.5, '−40 °C ≈ 233 K');
  assert.ok(Math.abs(dequantize(px(1, 0)[0], TEMP_RANGE) - 40) < 0.5, '40 °C ≈ 313 K (južný riadok)');
});

test('vietor: R = u, G = v, B = rýchlosť (hypot), rozsah ±60 / 0..60 m/s', () => {
  const nc = mockNc({
    lats: [0],
    lons: [-180, 0],
    vars: {
      'u-component_of_wind_height_above_ground': [3, -30],
      'v-component_of_wind_height_above_ground': [4, 0],
    },
  });
  const { data } = rasterizeMeteoField('wind', nc);
  const px = (c) => data.subarray(c * 4, c * 4 + 4);
  assert.ok(Math.abs(dequantize(px(0)[0], WIND_COMPONENT_RANGE) - 3) < 0.5);
  assert.ok(Math.abs(dequantize(px(0)[1], WIND_COMPONENT_RANGE) - 4) < 0.5);
  assert.ok(Math.abs(dequantize(px(0)[2], WIND_SPEED_RANGE) - 5) < 0.5, '3-4-5 trojuholník');
  assert.ok(px(1)[0] < 128, 'záporné u pod stredom');
  assert.ok(Math.abs(dequantize(px(1)[2], WIND_SPEED_RANGE) - 30) < 0.5);
});

test('južná-os hore: riadky sa otočia tak, že riadok 0 PNG = sever', () => {
  const nc = mockNc({
    lats: [-45, 45], // juh hore (southUp)
    lons: [-180],
    vars: { Temperature_height_above_ground: [233.15, 313.15] },
  });
  const { data, height } = rasterizeMeteoField('temp', nc);
  assert.equal(height, 2);
  const top = data.subarray(0, 4);
  const bottom = data.subarray(4, 8);
  assert.ok(Math.abs(dequantize(top[0], TEMP_RANGE) - 40) < 0.5, 'hore 45°N = 40 °C');
  assert.ok(Math.abs(dequantize(bottom[0], TEMP_RANGE) - (-40)) < 0.5, 'dole 45°S = −40 °C');
});

test('os 0..360: stĺpce sa posunú tak, že stĺpec 0 PNG = −180°', () => {
  // lon [0, 90, 180, 270] ⇒ posun 2; hodnoty 280,290,300,310 K.
  const nc = mockNc({
    lats: [0],
    lons: [0, 90, 180, 270],
    vars: { Temperature_height_above_ground: [280.15, 290.15, 300.15, 310.15] },
  });
  const { data, width } = rasterizeMeteoField('temp', nc);
  assert.equal(width, 4);
  const px = (c) => data.subarray(c * 4, c * 4 + 4);
  assert.ok(Math.abs(dequantize(px(0)[0], TEMP_RANGE) - 27) < 0.5, '−180° = pôvodný lon 180');
  assert.ok(Math.abs(dequantize(px(1)[0], TEMP_RANGE) - 37) < 0.5, '−90° = pôvodný lon 270');
  assert.ok(Math.abs(dequantize(px(2)[0], TEMP_RANGE) - 7) < 0.5, '0° = pôvodný lon 0');
});

test('beh modelu: reftime „Hour since …" → ISO; bez reftime → null', () => {
  const nc = mockNc({
    lats: [0], lons: [-180],
    vars: { Temperature_height_above_ground: [273.15] },
    reftimeHours: 300,
  });
  assert.equal(runIsoOf(nc), '2026-09-13T12:00:00.000Z');
  const bez = mockNc({ lats: [0], lons: [-180], vars: { Temperature_height_above_ground: [273.15] } });
  assert.equal(runIsoOf(bez), null);
});

test('beh modelu: THREDDS volá premennú reftime1 (blízke kroky) — beh sa nájde; čas platnosti nie je beh', () => {
  // Skutočné hodnoty zo 2026-10-09: reftime1 = 174 h od 2. 10. = beh 9. 10. 06Z, time1 = 183 h = platnosť 15Z.
  const nc = mockNc({ lats: [0], lons: [-180], vars: { Temperature_height_above_ground: [273.15] } });
  nc.vars.time1 = { name: 'time1', dims: ['time1'], attrs: { units: 'Hour since 2026-10-02T00:00:00Z', standard_name: 'time' }, data: Float64Array.from([183]) };
  nc.vars.reftime1 = { name: 'reftime1', dims: ['time1'], attrs: { units: 'Hour since 2026-10-02T00:00:00Z', standard_name: 'forecast_reference_time' }, data: Float64Array.from([174]) };
  const read0 = nc.read;
  nc.read = (name) => (nc.vars[name]?.data && !read0 ? nc.vars[name].data : (nc.vars[name]?.data || read0(name)));
  assert.equal(runIsoOf(nc), '2026-10-09T06:00:00.000Z');
  delete nc.vars.reftime1;
  assert.equal(runIsoOf(nc), null, 'samotná platnosť (time1) sa za beh nevydáva');
  nc.vars.reftime2 = { name: 'reftime2', dims: ['time1'], attrs: { units: 'Hour since 2026-10-02T00:00:00Z' }, data: Float64Array.from([168]) };
  assert.equal(runIsoOf(nc), '2026-10-09T00:00:00.000Z', 'aj reftime2 bez standard_name');
});

test('neznáme pole a neznáma premenná: výnimka, nie tichá nula', () => {
  const nc = mockNc({ lats: [0], lons: [-180], vars: {} });
  assert.throws(() => rasterizeMeteoField('neexistuje', nc), /neznáme pole/);
  assert.throws(() => rasterizeMeteoField('temp', nc), /neexistuje/);
});

// 2026-12-10: CPU profil ostrého servera pripísal 58 % bloku hlavného vlákna (2,4 s) volaniu isWindField
// v slučke nad bodmi siete (1 038 240-krát na dlaždicu GFS 0,25°). Rodina poľa aj rozsahy sa preto
// zisťujú raz pred slučkou; výstup musí ostať rovnaký ako pri pôvodnom vzorci bod po bode.
test('zrýchlená slučka dáva rovnaký raster ako vzorec bod po bode (vietor, výšková hladina aj skalár)', async () => {
  const { METEO_FIELDS, quantize, isWindField } = await import('./meteoField.js');
  const rows = 37;
  const cols = 72;
  const lats = Array.from({ length: rows }, (_, i) => 90 - i * 5);
  const lons = Array.from({ length: cols }, (_, i) => -180 + i * 5);
  let seed = 20261210;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const fieldId of ['wind', 'wind250', 'temp', 'gust']) {
    const field = METEO_FIELDS[fieldId];
    const vars = {};
    for (const name of field.vars) {
      vars[name] = Array.from({ length: rows * cols }, (_, i) => {
        if (i === 5) return NaN; // chýbajúca hodnota → 0
        if (i === 6) return 1e9; // mimo rozsahu → orezanie na 255
        if (i === 7) return -1e9;
        return isWindField(fieldId) ? (rnd() - 0.5) * 260 : 180 + rnd() * 160;
      });
    }
    const nc = mockNc({ lats, lons, vars });
    const { data, width, height } = rasterizeMeteoField(fieldId, nc);
    assert.equal(width, cols);
    assert.equal(height, rows);
    const a = nc.vars[field.vars[0]].data;
    const b = field.vars[1] ? nc.vars[field.vars[1]].data : null;
    for (let i = 0; i < rows * cols; i += 1) {
      const o = i * 4;
      if (isWindField(fieldId)) {
        const comp = field.componentRange || WIND_COMPONENT_RANGE;
        assert.equal(data[o], quantize(a[i], comp), `${fieldId} u bod ${i}`);
        assert.equal(data[o + 1], quantize(b[i], comp), `${fieldId} v bod ${i}`);
        assert.ok(Math.abs(data[o + 2] - quantize(Math.hypot(a[i], b[i]), field.decode || WIND_SPEED_RANGE)) <= 1, `${fieldId} rýchlosť bod ${i}`);
      } else {
        const q = quantize(a[i] * field.convert.scale + field.convert.offset, field.decode);
        assert.deepEqual([data[o], data[o + 1], data[o + 2]], [q, q, q], `${fieldId} bod ${i}`);
      }
      assert.equal(data[o + 3], 255);
    }
  }
});

test('v slučke nad bodmi siete sa rodina poľa nezisťuje (isWindField len pred slučkou)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('./meteoRasterize.js', import.meta.url), 'utf8');
  const from = src.indexOf('for (let r = 0; r < rows; r += 1)');
  const to = src.indexOf('return { data: out');
  assert.ok(from > 0 && to > from);
  const loop = src.slice(from, to);
  assert.doesNotMatch(loop, /isWindField\(|METEO_FIELDS|\.some\(|Math\.hypot/);
  assert.match(src.slice(0, from), /const wind = isWindField\(fieldId\);/);
});
