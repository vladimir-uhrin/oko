import test from 'node:test';
import assert from 'node:assert/strict';
import { createShmuHydroService, hourlySeries, HYDRO_DETAIL_HOURLY_CAP, HYDRO_FRESH_MS, HYDRO_STALE_MS } from './shmuHydroService.js';

const row = (id, name, level) => `<tr><td headers="h_predpovedna_stanica" >&nbsp;</td><td headers="h_stanica" ><a href="?page=1&amp;id=hydro_vod_all&amp;station_id=${id}">${name}</a></td>`
  + `<td headers="h_tok" >Dunaj</td><td headers="h_cas_merania" >11.12.2026 22:30</td><td headers="h_vodny_stav" >${level}</td>`
  + `<td headers="h_vodny_stav" ><img src="/img/hladina/up.gif"></td></tr>`;
const rows = Array.from({ length: 60 }, (_, i) => row(String(5000 + i), `S${i}`, 100 + i)).join('');
const OVERVIEW = `<table><caption>Bratislavský región</caption><tbody>${rows}</tbody></table>`;
const meta = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [String(5000 + i), { lat: 48 + i / 100, lon: 17, spa: [150, 200, 250] }]));
const DETAIL = '<script>var center_coord = [48.1, 17.1];</script>Informácie o stanici Názov stanice: S1 Tok: Dunaj Hranica pre 1. stupeň PA: 150 cm Načítavam graf'
  + '<script>var base_serie = {data:[[1797024600000,100],[1797025500000,101],[1797028200000,105]]}; var forecast_serie = {data:[[1797030000000,120],[1797040000000,140]]};</script>';

function setup() {
  let t = Date.UTC(2026, 11, 11, 22, 0);
  const calls = [];
  let fail = false;
  const fetchText = async (url) => { calls.push(url); if (fail) throw new Error('down'); return url.includes('station_id') ? DETAIL : OVERVIEW; };
  const service = createShmuHydroService({ fetchText, meta, now: () => t });
  return { service, calls, advance: (ms) => { t += ms; }, setFail: (v) => { fail = v; } };
}

test('prehľad: spojené súbežné dopyty', async () => {
  const { service, calls } = setup();
  const [a, b] = await Promise.all([service.get(), service.get()]);
  assert.equal(calls.length, 1);
  assert.equal(a.status, 200);
  assert.equal(b.payload.stations.length, 60);
});

test('prehľad: stav podľa hraníc a cache', async () => {
  const { service, calls, advance } = setup();
  const r = await service.get();
  const byId = new Map(r.payload.stations.map((s) => [s.id, s]));
  assert.equal(byId.get('5000').state, 0);
  assert.equal(byId.get('5055').state, 1);
  assert.equal(r.payload.observedAt, '2026-12-11T21:30:00.000Z');
  advance(HYDRO_FRESH_MS - 1000);
  assert.equal((await service.get()).cache, 'HIT');
  advance(2000);
  await service.get();
  assert.equal(calls.length, 2);
});

test('výpadok: staré dáta so stale, po 3 h chyba', async () => {
  const { service, advance, setFail } = setup();
  await service.get();
  setFail(true);
  advance(HYDRO_FRESH_MS + 1);
  const stale = await service.get();
  assert.equal(stale.payload.stale, true);
  advance(HYDRO_STALE_MS);
  assert.equal((await service.get()).status, 502);
});

test('detail: len známe stanice, cache 30 min, hodinové body, vrchol predpovede', async () => {
  const { service, calls } = setup();
  assert.equal((await service.station('abc')).status, 404);
  assert.equal((await service.station('99999')).status, 404);
  const d = await service.station('5001');
  assert.equal(d.status, 200);
  assert.equal(d.payload.series.length, 2, '21:30 a 22:30 → dve hodiny');
  assert.deepEqual(d.payload.outlook, { kind: 'rise', level: 140, at: d.payload.forecast[1][0] });
  assert.deepEqual(d.payload.spa, [150, null, null]);
  assert.equal((await service.station('5001')).cache, 'HIT');
  assert.equal(calls.filter((u) => u.includes('station_id')).length, 1);
});

test('detail: strop dopytov za hodinu — nová stanica nad stropom 503, známa vráti starý detail', async () => {
  const { service, calls, advance } = setup();
  for (let i = 0; i < HYDRO_DETAIL_HOURLY_CAP; i += 1) await service.station(String(5000 + i));
  assert.equal(service.stats().detailsLastHour, HYDRO_DETAIL_HOURLY_CAP);
  meta['5999'] = { lat: 48, lon: 17, spa: [1, 2, 3] };
  try {
    const before = calls.length;
    assert.equal((await service.station('5999')).status, 503);
    advance(31 * 60_000); // detail 5000 zastaral, strop stále plný
    const old = await service.station('5000');
    assert.equal(old.cache, 'CAPPED');
    assert.equal(old.payload.stale, true);
    assert.equal(calls.length, before, 'nad stropom žiadny dopyt na SHMÚ');
    advance(30 * 60_000); // po hodine strop uvoľnený
    assert.equal((await service.station('5999')).status, 200);
  } finally { delete meta['5999']; }
});

test('hodinové body: posledná hodnota v hodine', () => {
  assert.deepEqual(hourlySeries([[0, 1], [900_000, 2], [3_600_000, 3]]), [[900_000, 2], [3_600_000, 3]]);
  assert.deepEqual(hourlySeries(null), []);
});
