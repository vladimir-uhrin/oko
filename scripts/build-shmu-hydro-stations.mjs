// scripts/build-shmu-hydro-stations.mjs
// Zoznam vodomerných staníc SHMÚ so súradnicami a hranicami stupňov povodňovej aktivity pre vrstvu
// „Vodné toky (SHMÚ)" (2026-12-11). Prehľad na shmu.sk nesie len meno, tok a stav — poloha a hranice 1.–3. SPA
// sú v detaile stanice (?page=1&id=hydro_vod_all&station_id=<id>). robots.txt shmu.sk zakazuje /popups/ a /data/
// (mapový GeoJSON) — preto detail po jednom, pomaly (predvolene 3 s medzi dopytmi, ~400 staníc ≈ 20 min),
// s poctivým User-Agentom a medzipamäťou v .gev-cache/shmu-hydro-build (prerušený build pokračuje).
// Hranice SPA sa menia zriedka — spustiť znova raz za pár mesiacov alebo po zmene siete staníc.
//
//   node scripts/build-shmu-hydro-stations.mjs [--delay-ms 3000] [--refresh]
// Výstup: public/hydro-stations/shmu-hydro.json = { "<id>": { name, river, region, area, lat, lon, spa:[1.,2.,3.] } }
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { hydroStationPageUrl, parseHydroDetail, parseHydroOverview, SHMU_HYDRO_PAGE } from '../src/data/shmuHydro.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const delayMs = Number(args[args.indexOf('--delay-ms') + 1]) || 3000;
const refresh = args.includes('--refresh');
const cacheDir = path.join(root, '.gev-cache', 'shmu-hydro-build');
const outDir = path.join(root, 'public', 'hydro-stations');
const UA = 'OKO hydro station list build (okolive.sk; one-off, 1 request / 3 s)';

function get(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'user-agent': UA } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`HTTP ${res.statusCode} ${url}`)); return; }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.setTimeout(30_000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

fs.mkdirSync(cacheDir, { recursive: true });
const rows = parseHydroOverview(await get(SHMU_HYDRO_PAGE));
if (rows.length < 100) throw new Error(`prehľad má len ${rows.length} staníc — zmenila sa stránka?`);
console.log(`prehľad: ${rows.length} staníc`);

const out = {};
let fetched = 0;
let missing = 0;
for (const [i, r] of rows.entries()) {
  const file = path.join(cacheDir, `${r.id}.html`);
  let html = !refresh && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (!html) {
    if (fetched) await sleep(delayMs);
    try { html = await get(hydroStationPageUrl(r.id)); } catch (error) { console.warn(`  ${r.id} ${r.name}: ${error.message}`); continue; }
    fs.writeFileSync(file, html);
    fetched += 1;
  }
  const d = parseHydroDetail(html);
  if (!Number.isFinite(d.lat) || !Number.isFinite(d.lon)) { missing += 1; console.warn(`  bez polohy: ${r.id} ${r.name} (${r.river})`); continue; }
  out[r.id] = { name: r.name, river: r.river, region: d.region || r.region, area: d.area, lat: d.lat, lon: d.lon, spa: d.spa };
  if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${rows.length} (stiahnuté ${fetched})`);
}

fs.mkdirSync(outDir, { recursive: true });
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => Number(a) - Number(b)));
fs.writeFileSync(path.join(outDir, 'shmu-hydro.json'), `${JSON.stringify(sorted)}\n`);
const withSpa = Object.values(out).filter((s) => s.spa.some(Number.isFinite)).length;
console.log(`hotovo: ${Object.keys(out).length} staníc s polohou, ${withSpa} s hranicami SPA, ${missing} bez polohy, nových dopytov ${fetched}`);
