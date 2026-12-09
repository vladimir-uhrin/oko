// src/data/meteoRasterize.js
// Meteorológia sveta — NetCDF-3 → RGBA raster pre PNG „slice" (2026-09-17).
// Vyťažené z closure meteoProxy vo vite.config.js, aby tú istú kvantizáciu
// zdieľala proxy aj scripts/meteo-bake.mjs (offline pečenie do cache).
// Čistý JS, žiadny DOM, žiadne Cesium, žiadny sharp — len Buffer a pole.
//
// Výstup: { data: Buffer (RGBA), width, height } so stĺpcom 0 = −180°
// (Cesium obdĺžnik), riadok 0 = sever. Vietor: R = u, G = v, B = rýchlosť;
// skalárne polia: R = G = B = kvantizovaná hodnota po field.convert.

import { METEO_FIELDS, WIND_COMPONENT_RANGE, WIND_SPEED_RANGE, isWindField } from './meteoField.js';
import { gridOf } from './netcdf3.js';

/**
 * Beh modelu z reftime („Hour since 2026-09-01T00:00:00Z"). Pure.
 * 2026-10-09: THREDDS „Best" premennú často volá reftime1 / reftime2 (pri blízkych krokoch vždy) — predtým sa
 * nenašla a beh bol null; záložne sa navyše brala premenná time = PLATNOSŤ predpovede, nie beh (zlý údaj).
 * Teraz: premenná so standard_name forecast_reference_time alebo menom reftime / reftimeN; inak null.
 * @param {ReturnType<import('./netcdf3.js').parseNetcdf3>} nc
 * @returns {string|null} ISO čas behu (UTC)
 */
export function runIsoOf(nc) {
  const vars = Object.values(nc.vars || {});
  const v = vars.find((x) => x?.attrs?.standard_name === 'forecast_reference_time')
    || vars.find((x) => /^reftime\d*$/.test(String(x?.name || '')));
  if (!v) return null;
  const m = String(v.attrs?.units || '').match(/since\s+(\S+)/i);
  const base = m ? Date.parse(m[1]) : NaN;
  const hours = Number(nc.read(v.name)[0]);
  if (!Number.isFinite(base) || !Number.isFinite(hours)) return null;
  const unit = /^hour/i.test(String(v.attrs.units)) ? 3600_000 : (/^minute/i.test(String(v.attrs.units)) ? 60_000 : 1000);
  return new Date(base + hours * unit).toISOString();
}

/**
 * NetCDF → RGBA raster so stĺpcom 0 = −180°. Pure (vracia nový Buffer).
 * @param {string} fieldId kľúč z METEO_FIELDS ('wind' | 'temp' | ...)
 * @param {ReturnType<import('./netcdf3.js').parseNetcdf3>} nc
 * @returns {{data: Buffer, width: number, height: number}}
 */
export function rasterizeMeteoField(fieldId, nc) {
  const field = METEO_FIELDS[fieldId];
  if (!field) throw new Error(`meteoRasterize: neznáme pole ${fieldId}`);
  const grids = field.vars.map((name) => gridOf(nc, name));
  const { rows, cols, lat, lon } = grids[0];
  const northUp = lat[0] > lat[lat.length - 1];
  // Posun stĺpcov: nájdi stĺpec s lon ≥ 180 (alebo −180) a otoč polovice.
  let shift = 0;
  for (let c = 0; c < cols; c += 1) { if (lon[c] >= 180 || (lon[c] < 0 && c === 0)) { shift = c; break; } }
  if (lon[0] < 0) shift = 0; // NCSS už vrátil −180..180
  const out = Buffer.alloc(rows * cols * 4);
  // Rozsahy kvantizácie sú vlastnosťou POĽA (hladiny), nie modulu.
  const compRange = field.componentRange || WIND_COMPONENT_RANGE;
  const speedRange = field.decode || WIND_SPEED_RANGE;
  // Rodina poľa sa zisťuje RAZ, nie pre každý bod siete (2026-12-10): `isWindField` v slučke bežal
  // 1 038 240-krát na dlaždicu GFS 0,25° a CPU profil ostrého servera mu pripísal 58 % bloku vlákna
  // 2,4 s (skalárne pole ~1,5 s, vietor ~0,8 s v čistom procese; po vytiahnutí desiatky ms).
  const wind = isWindField(fieldId);
  // Všetko, čo sa v slučke nemení, je vytiahnuté pred ňu (polia hodnôt, rozsahy, prevod jednotiek).
  const first = grids[0].values;
  const second = wind ? grids[1].values : null;
  const compLo = compRange[0];
  const compSpan = compRange[1] - compRange[0];
  const speedLo = speedRange[0];
  const speedSpan = speedRange[1] - speedRange[0];
  const scale = wind ? 1 : field.convert.scale;
  const offset = wind ? 0 : field.convert.offset;
  for (let r = 0; r < rows; r += 1) {
    const srcRow = northUp ? r : rows - 1 - r;
    for (let c = 0; c < cols; c += 1) {
      const srcCol = (c + shift) % cols;
      const i = srcRow * cols + srcCol;
      const o = (r * cols + c) * 4;
      if (wind) {
        // Vetví sa podľa RODINY vetra, nie podľa jediného id: výškové hladiny
        // (wind850…wind250) sú tiež dvojzložkové a s fieldId === 'wind' by
        // spadli do skalárnej vetvy a spracovali len u ako skalár.
        // Rozsahy sú NA HLADINU — na 250 hPa presahuje aj |u| hodnotu 60,
        // takže pevné ±60 by jadro tryskového prúdenia orezalo.
        const u = first[i];
        const v = second[i];
        out[o] = quantizeSpan(u, compLo, compSpan);
        out[o + 1] = quantizeSpan(v, compLo, compSpan);
        // Odmocnina zo súčtu štvorcov namiesto funkcie hypot: vo V8 je niekoľkonásobne rýchlejšia; rozdiel je hlboko pod krokom bajtu.
        out[o + 2] = quantizeSpan(Math.sqrt(u * u + v * v), speedLo, speedSpan);
      } else {
        // Skalárne pole: prevod jednotiek podľa field.convert (K → °C, Pa → hPa,
        // kg/m²/s → mm/h) a kvantizácia do field.decode; R = G = B.
        const q = quantizeSpan(first[i] * scale + offset, speedLo, speedSpan);
        out[o] = q; out[o + 1] = q; out[o + 2] = q;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: cols, height: rows };
}

/** Ten istý vzorec ako `quantize` z meteoField.js, len s rozsahom rozloženým vopred (bez rozkladu poľa na každý bod). */
function quantizeSpan(value, lo, span) {
  if (!Number.isFinite(value)) return 0;
  const q = Math.round(((value - lo) / span) * 255);
  if (q < 0) return 0;
  return q > 255 ? 255 : q;
}
