import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cmToFirstSpa, forecastOutlook, hydroStateColor, hydroStationPageUrl, hydroTrendArrow, joinHydro, localAsUtcToUtc,
  parseHydroDetail, parseHydroOverview, parseLocalTime, spaLevel, summarizeSeries, HYDRO_STATION_STALE_MS,
} from './shmuHydro.js';

// Tvar tabuľky z shmu.sk ?page=1&id=hydro_vod_all (2026-12-11), skrátený na tri riadky.
const row = ({ id, name, river, at, level, img = 'normal_', p = false, extra = '' }) => `<tr><td headers="h_predpovedna_stanica" ${p ? ' title="Predpovedná stanica">P' : '>&nbsp;'}</td>`
  + `<td headers="h_stanica" ><a class="jTip" id="lsid_${id}" href="?page=1&amp;id=hydro_vod_all&amp;station_id=${id}">${name}</a></td>`
  + `<td headers="h_tok" >${river}</td><td headers="h_cas_merania"  class="text-center">${at}</td>`
  + `<td headers="h_vodny_stav"  class="text-center">${level}</td><td headers="h_vodny_stav"  class="text-center">`
  + (img ? `<img src="/img/hladina/${img}.gif" class="imgmiddle" alt="x">` : '&nbsp;') + `${extra}</td></tr>`;
const OVERVIEW = `<p>Počet staníc: 3</p><table class="dynamictable"><caption>Bratislavský región</caption><thead><tr><th id="h_stanica">Stanica</th></tr></thead><tbody>`
  + row({ id: '5127', name: 'Devín', river: 'Dunaj', at: '11.12.2026 22:30', level: '251', img: 'up', p: true })
  + row({ id: '5128', name: 'Devín - lom', river: 'Dunaj', at: '11.12.2026 22:30', level: '262', img: 'down' })
  + `</tbody></table><table><caption>Košický región</caption><tbody>`
  + row({ id: '9410', name: 'Veľké Kapušany', river: 'Latorica', at: '11.12.2026 22:30', level: '232', img: 'normal_', extra: '<img src="/img/hydro/2st.gif">' })
  + row({ id: '9999', name: 'Mŕtva', river: 'Potok', at: '01.12.2026 08:00', level: '&nbsp;', img: null })
  + row({ id: '9998', name: 'Spiaca', river: 'Potok', at: '11.12.2026 22:30', level: '40', extra: '<div style="height: 15px; width: 15px; background: #fff; border:1px solid black; border-radius: 50%; display: inline-block;"></div>' })
  + `</tbody></table>`;

const DETAIL = `<script>var center_coord = [48.1733, 16.9773];</script><div>Informácie o stanici <br>Názov stanice: Devín<br>Tok: Dunaj<br>`
  + `Región: Bratislavský región<br>Oblasť: Horný Dunaj<br>Hranica pre 1. stupeň PA: 670 cm<br>Hranica pre 2. stupeň PA: 760 cm<br>`
  + `Hranica pre 3. stupeň PA: 850 cm</div><p>Hydrologické modelové predpovede</p><script>`
  + ` var base_serie = {id:'m', name:'Meraný vodný stav', data:[[1796941800000,118],[1797028200000,251]]};`
  + ` var forecast_serie = {id:'f', name:'Modelová predpoveď', data:[[1797030000000,241],[1797058800000,293],[1797181200000,250]]};</script>`;

test('miestny čas Bratislavy → UTC, aj letný čas', () => {
  assert.equal(new Date(parseLocalTime('11.12.2026 22:30')).toISOString(), '2026-12-11T21:30:00.000Z');
  assert.equal(new Date(parseLocalTime('15.7.2026 12:00')).toISOString(), '2026-07-15T10:00:00.000Z');
  assert.ok(Number.isNaN(parseLocalTime('včera')));
  assert.equal(localAsUtcToUtc(Date.UTC(2026, 11, 11, 22, 30)), Date.UTC(2026, 11, 11, 21, 30));
});

test('prehľad: región z popisu tabuľky, stav, trend, predpovedná stanica, ikona SPA', () => {
  const rows = parseHydroOverview(OVERVIEW);
  assert.equal(rows.length, 5);
  assert.equal(rows[4].inactive, true, 'biely krúžok = stanica nie je aktívna');
  assert.equal(rows[0].inactive, false);
  const devin = rows[0];
  assert.deepEqual({ ...devin, at: undefined }, { id: '5127', name: 'Devín', river: 'Dunaj', region: 'Bratislavský región', at: undefined, level: 251, trend: 'up', forecast: true, rowSpa: 0, inactive: false });
  assert.equal(devin.at, Date.UTC(2026, 11, 11, 21, 30));
  assert.equal(rows[1].trend, 'down');
  assert.equal(rows[1].forecast, false);
  assert.equal(rows[2].region, 'Košický región');
  assert.equal(rows[2].trend, 'steady');
  assert.equal(rows[2].rowSpa, 2);
  assert.equal(rows[3].level, null);
  assert.equal(rows[3].trend, null);
});

test('detail: poloha, región, oblasť, hranice SPA, priebeh a predpoveď v UTC', () => {
  const d = parseHydroDetail(DETAIL);
  assert.equal(d.lat, 48.1733);
  assert.equal(d.lon, 16.9773);
  assert.equal(d.region, 'Bratislavský región');
  assert.equal(d.area, 'Horný Dunaj');
  assert.deepEqual(d.spa, [670, 760, 850]);
  assert.deepEqual(d.series.at(-1), [Date.UTC(2026, 11, 11, 21, 30), 251]);
  assert.equal(d.forecast.length, 3);
  const none = parseHydroDetail('<p>Hranica pre 2. stupeň PA: 300 cm</p>');
  assert.deepEqual(none.spa, [null, 300, null]);
  assert.equal(none.lat, null, 'bez súradníc');
  assert.equal(parseHydroDetail('var center_coord = [40.1, 10.2];').lat, null, 'mimo SR = chyba, nie poloha');
});

test('stupeň povodňovej aktivity a vzdialenosť do 1. SPA', () => {
  const spa = [670, 760, 850];
  assert.equal(spaLevel(251, spa), 0);
  assert.equal(spaLevel(670, spa), 1);
  assert.equal(spaLevel(800, spa), 2);
  assert.equal(spaLevel(900, spa), 3);
  assert.equal(spaLevel(900, [null, 760, null]), 2, 'chýbajúca hranica sa preskočí');
  assert.equal(cmToFirstSpa(251, spa), 419);
  assert.equal(cmToFirstSpa(700, spa), -30);
  assert.equal(cmToFirstSpa(700, [null, 1, 2]), null);
});

test('spojenie: bez polohy von, staré meranie = neaktívna, SPA vyššie z ikony a hraníc', () => {
  const rows = parseHydroOverview(OVERVIEW);
  const meta = {
    5127: { lat: 48.17, lon: 16.98, spa: [670, 760, 850], area: 'Horný Dunaj' },
    9410: { lat: 48.54, lon: 22.08, spa: [null, null, null] },
    9999: { lat: 48.9, lon: 21.0, spa: [100, 200, 300] },
    9998: { lat: 48.8, lon: 21.1, spa: [10, 20, 30] },
  };
  const now = Date.UTC(2026, 11, 11, 22, 0);
  const out = joinHydro(rows, meta, now);
  assert.deepEqual(out.map((s) => s.id), ['5127', '9410', '9999', '9998']);
  assert.equal(out[3].state, -1, 'neaktívna podľa SHMÚ, aj keď má číslo nad hranicami');
  assert.equal(out[0].state, 0);
  assert.equal(out[0].area, 'Horný Dunaj');
  assert.equal(out[1].state, 2, 'ikona v tabuľke bez hraníc');
  assert.equal(out[2].state, -1);
  assert.equal(out[2].trend, null);
  assert.ok(now - rows[3].at > HYDRO_STATION_STALE_MS);
});

test('farby a šípky', () => {
  assert.equal(hydroStateColor(0), '#4fb6ff');
  assert.equal(hydroStateColor(3), '#ff2a2a');
  assert.equal(hydroStateColor(-1), '#7a8490');
  assert.equal(hydroTrendArrow('up'), '↑');
  assert.equal(hydroTrendArrow('steady'), '');
});

test('zhrnutie priebehu a vrchol predpovede', () => {
  const d = parseHydroDetail(DETAIL);
  const now = Date.UTC(2026, 11, 11, 22, 0);
  const sum = summarizeSeries(d.series, now);
  assert.equal(sum.last, 251);
  assert.equal(sum.change24h, 133);
  assert.equal(sum.fresh, true);
  const o = forecastOutlook(d.forecast, now);
  assert.deepEqual(o, { kind: 'rise', level: 293, at: localAsUtcToUtc(1797058800000) });
  assert.equal(forecastOutlook([], now), null);
  // klesajúca predpoveď: nie „vrchol teraz", ale minimum a jeho čas (karta 2026-12-11)
  const h = 3600_000;
  assert.deepEqual(forecastOutlook([[now, 140], [now + h, 138], [now + 2 * h, 120], [now + 3 * h, 125]], now), { kind: 'fall', level: 120, at: now + 2 * h });
  assert.deepEqual(forecastOutlook([[now, 140], [now + h, 141], [now + 2 * h, 139]], now), { kind: 'steady', level: 140, at: now + 2 * h });
  assert.deepEqual(forecastOutlook([[now, 100], [now + h, 90], [now + 2 * h, 130]], now), { kind: 'rise', level: 130, at: now + 2 * h }, 'najprv klesá, potom nad začiatok');
  assert.equal(forecastOutlook([[now - 5 * h, 100], [now + h, 90]], now), null, 'jediný budúci bod');
  assert.equal(summarizeSeries([], now), null);
});

test('odkaz na detail stanice', () => {
  assert.equal(hydroStationPageUrl('5127'), 'https://www.shmu.sk/sk/?page=1&id=hydro_vod_all&station_id=5127');
});

test('rýchlosť: detail s ~1 100 bodmi priebehu sa rozoberie rýchlo (server ho číta v hlavnom vlákne)', () => {
  // 2026-12-11: nový Intl.DateTimeFormat na každý bod = 0,5–0,75 s na stránku; teraz jeden formátovač + posun po hodinách.
  const start = Date.UTC(2026, 11, 1, 23);
  const pts = Array.from({ length: 1100 }, (_, i) => `[${start + i * 900_000},${100 + (i % 50)}]`).join(',');
  const html = `${DETAIL}<script>var base_serie = {id:'m', data:[${pts}]};</script>`;
  parseHydroDetail(html); // zahriatie
  const t0 = performance.now();
  const d = parseHydroDetail(html);
  const ms = performance.now() - t0;
  assert.equal(d.series.length, 2, 'prvá base_serie na stránke vyhráva (fixtúra)');
  const big = parseHydroDetail(`<script>var base_serie = {id:'m', data:[${pts}]};</script>`);
  assert.equal(big.series.length, 1100);
  const t1 = performance.now();
  parseHydroDetail(`<script>var base_serie = {id:'m', data:[${pts}]};</script>`);
  const ms2 = performance.now() - t1;
  assert.ok(ms < 150 && ms2 < 150, `rozbor trval ${Math.round(ms)} / ${Math.round(ms2)} ms`);
});

test('zoznam staníc (public/hydro-stations/shmu-hydro.json): poloha v SR, rastúce hranice, Devín', async () => {
  const { readFileSync } = await import('node:fs');
  const meta = JSON.parse(readFileSync(new URL('../../public/hydro-stations/shmu-hydro.json', import.meta.url), 'utf8'));
  const list = Object.entries(meta);
  assert.ok(list.length >= 390, `staníc ${list.length}`);
  for (const [id, s] of list) {
    assert.match(id, /^\d{3,6}$/);
    assert.ok(s.lat > 47.5 && s.lat < 49.8 && s.lon > 16.6 && s.lon < 22.7, `${id} mimo SR`);
    assert.ok(s.name && s.river, `${id} bez mena/toku`);
    assert.equal(s.spa.length, 3);
    const known = s.spa.filter(Number.isFinite);
    for (let i = 1; i < known.length; i += 1) assert.ok(known[i] > known[i - 1], `${id} hranice nerastú: ${s.spa}`);
  }
  assert.ok(list.filter(([, s]) => s.spa.some(Number.isFinite)).length >= 250, 'väčšina staníc má hranice SPA');
  assert.deepEqual(meta['5127'].spa, [670, 760, 850]);
  assert.equal(meta['5127'].name, 'Devín');
  assert.ok(Math.abs(meta['5127'].lat - 48.17) < 0.02 && Math.abs(meta['5127'].lon - 16.98) < 0.02);
});
