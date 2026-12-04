// Výber udalostí pre pás „Čo sa deje teraz" (2026-11-11).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NOW_MAX_ITEMS, NOW_MAX_PER_KIND, NOW_WARNING_YELLOW_MIN_DISTRICTS,
  agoParts, buildNowItems, districtsKey, feedState, isDailyReport, nowItemText, pickQuakes, pickUkraineReport, pickWarning,
} from './nowStrip.js';
import { EN_STRINGS, SK_STRINGS } from '../i18nStrings.js';

const NOW = Date.parse('2026-11-11T21:00:00Z');
const H = 3_600_000;
const quake = (o) => ({ id: `USGS:${o.sourceId || 'x'}`, source: 'USGS', sourceId: 'x', mag: 5, time: NOW - 2 * H, lat: -41.5, lon: -74.2, place: '48 km NW of Ancud, Chile', status: 'reviewed', url: 'https://earthquake.usgs.gov/earthquakes/eventpage/x', alert: null, tsunami: false, ...o });
const warn = (o) => ({ id: 'w', level: 3, type: 'rain', onset: new Date(NOW + 3 * H).toISOString(), expires: new Date(NOW + 12 * H).toISOString(), web: 'http://www.shmu.sk/?page=987', codes: ['601'], ...o });
const tr = (dict) => (key, vars) => { let s = dict[key] ?? key; for (const [k, v] of Object.entries(vars || {})) s = s.replaceAll(`{${k}}`, String(v)); return s; };

test('feedState: epocha aj ISO text, príznak stale, nečitateľný čas je zastaraný', () => {
  assert.equal(feedState(NOW - 5 * 60_000, NOW, 15), 'live');
  assert.equal(feedState(NOW - 20 * 60_000, NOW, 15), 'stale');
  assert.equal(feedState(new Date(NOW - 5 * 60_000).toISOString(), NOW, 30), 'live', 'výstrahy posielajú fetchedAt ako ISO text');
  assert.equal(feedState(NOW, NOW, 15, true), 'stale');
  assert.equal(feedState(undefined, NOW, 15), 'stale');
});

test('otrasy: úroveň A (M ≥ 6 alebo PAGER) najviac dva; sila = vyššie z úrovne PAGER a pásma magnitúdy', () => {
  const items = pickQuakes({ fetchedAt: NOW, records: [
    quake({ sourceId: 'a', mag: 6.4 }), quake({ sourceId: 'b', mag: 5.8, alert: 'orange' }), quake({ sourceId: 'c', mag: 7.1 }), quake({ sourceId: 'd', mag: 5.1 }),
  ] }, NOW);
  // M7,1 (pásmo 3) pred oranžovou M5,8 (úroveň 2); M6,4 (pásmo 1) sa do dvoch nezmestí.
  assert.deepEqual(items.map((i) => i.id), ['quake:USGS:c', 'quake:USGS:b']);
  assert.equal(items.length, NOW_MAX_PER_KIND);
  assert.equal(items[0].priority > items[1].priority, true);
  assert.ok(items.every((i) => i.priority < 100), 'otras nikdy nepredbehne výstrahu 3. stupňa');
});

test('otrasy: bez úrovne A jeden najsilnejší M ≥ 5, pri zhode magnitúdy najnovší', () => {
  const items = pickQuakes({ fetchedAt: NOW, records: [
    quake({ sourceId: 'old', mag: 5.1, time: NOW - 10 * H }), quake({ sourceId: 'new', mag: 5.1, time: NOW - 1 * H }), quake({ sourceId: 'small', mag: 4.9 }),
  ] }, NOW);
  assert.deepEqual(items.map((i) => i.id), ['quake:USGS:new']);
});

test('otrasy: holý príznak tsunami pri slabom otrase úroveň A nezakladá; starší než 24 h a bez polohy vypadne', () => {
  const items = pickQuakes({ fetchedAt: NOW, records: [
    quake({ sourceId: 'flag', mag: 4.7, tsunami: true }), quake({ sourceId: 'five', mag: 5.1 }),
    quake({ sourceId: 'old', mag: 6.5, time: NOW - 25 * H }), quake({ sourceId: 'nopos', mag: 6.8, lat: null }),
  ] }, NOW);
  assert.deepEqual(items.map((i) => i.id), ['quake:USGS:five']);
  assert.deepEqual(pickQuakes({ records: [] }, NOW), []);
  assert.deepEqual(pickQuakes(null, NOW), []);
});

test('otrasy: zastaraná odpoveď je označená, odkaz na zdroj len https', () => {
  const [item] = pickQuakes({ fetchedAt: NOW - 40 * 60_000, records: [quake({ mag: 6.2, url: 'javascript:alert(1)' })] }, NOW);
  assert.equal(item.state, 'stale');
  assert.equal(item.sourceUrl, null);
});

test('výstrahy: jedna skupina, počet okresov je zjednotenie kódov, ohlásená má najskorší začiatok', () => {
  const [item, ...rest] = pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [
    warn({ id: 'a', codes: ['601', '602'], onset: new Date(NOW + 5 * H).toISOString() }),
    warn({ id: 'b', codes: ['602', '603'], onset: new Date(NOW + 2 * H).toISOString() }),
    warn({ id: 'c', level: 2, type: 'fog', onset: new Date(NOW - H).toISOString(), codes: ['101'] }),
  ] }, NOW);
  assert.equal(rest.length, 0);
  assert.equal(item.degree, 2, 'úroveň 3 v odpovedi = 2. stupeň SHMÚ');
  assert.equal(item.districts, 3);
  assert.equal(item.active, false);
  assert.equal(item.state, 'announced');
  assert.equal(item.onsetMs, NOW + 2 * H);
  assert.equal(item.sourceUrl, 'https://www.shmu.sk/?page=987');
});

test('výstrahy: platná pred ohlásenou, 3. stupeň vždy, žltá len pri mnohých okresoch, skončená vypadne', () => {
  const active = (codes, extra = {}) => warn({ onset: new Date(NOW - H).toISOString(), codes, ...extra });
  assert.equal(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ type: 'rain' }), active(['1'], { type: 'wind' })] }, NOW)[0].type, 'wind');
  assert.equal(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [active(['1'], { level: 3 }), warn({ level: 4, type: 'snow', onset: new Date(NOW + 40 * H).toISOString() })] }, NOW)[0].degree, 3);
  const few = Array.from({ length: NOW_WARNING_YELLOW_MIN_DISTRICTS - 1 }, (_, i) => String(i));
  assert.deepEqual(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [active(few, { level: 2, type: 'fog' })] }, NOW), []);
  assert.equal(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [active([...few, 'x'], { level: 2, type: 'fog' })] }, NOW)[0].districts, NOW_WARNING_YELLOW_MIN_DISTRICTS);
  assert.deepEqual(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ onset: new Date(NOW - 5 * H).toISOString(), expires: new Date(NOW - H).toISOString() })] }, NOW), []);
  assert.deepEqual(pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ onset: new Date(NOW + 30 * H).toISOString(), expires: new Date(NOW + 40 * H).toISOString() })] }, NOW), [], '2. stupeň ďalej než 24 h');
});

test('hlásenie GŠ: vždy stav claim, staré alebo bez čísla sa neukáže', () => {
  const report = { ok: true, total: 125, reportedAt: new Date(NOW - 15 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW - 30 * 60_000, url: 'https://armyinform.com.ua/x' };
  const [item] = pickUkraineReport(report, NOW);
  assert.equal(item.state, 'claim');
  assert.equal(item.total, 125);
  assert.deepEqual(pickUkraineReport({ ...report, reportedAt: new Date(NOW - 31 * H).toISOString() }, NOW), []);
  assert.deepEqual(pickUkraineReport({ ...report, total: null }, NOW), []);
  assert.deepEqual(pickUkraineReport({ ...report, ok: false }, NOW), []);
  assert.deepEqual(pickUkraineReport(null, NOW), []);
});

test('zoznam: podľa priority, najviac dva na druh a päť spolu; chýbajúci zdroj nevadí', () => {
  const items = buildNowItems({
    quakes: { fetchedAt: NOW, records: [quake({ sourceId: 'a', mag: 6.5 }), quake({ sourceId: 'b', mag: 6.1 }), quake({ sourceId: 'c', mag: 6.0 })] },
    warnings: { fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ level: 4, type: 'wind', onset: new Date(NOW - H).toISOString() })] },
    ukraine: { ok: true, total: 125, reportedAt: new Date(NOW - 15 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW },
  }, NOW);
  assert.deepEqual(items.map((i) => i.kind), ['warning', 'quake', 'quake', 'ukraine']);
  assert.ok(items.length <= NOW_MAX_ITEMS);
  assert.deepEqual(buildNowItems({ quakes: null, warnings: undefined }, NOW), []);
  assert.deepEqual(buildNowItems(undefined, NOW), []);
});

test('texty: tvrdia len to, čo zdroj — príznak tsunami nie je varovanie, hlásenie GŠ je jednostranné', () => {
  const t = tr(SK_STRINGS);
  const [q] = pickQuakes({ fetchedAt: NOW, records: [quake({ mag: 6.2, tsunami: true, alert: 'yellow', status: 'automatic' })] }, NOW);
  const qt = nowItemText(q, t, { lang: 'sk', nowMs: NOW });
  assert.equal(qt.title, 'Zemetrasenie M6,2 · 48 km NW of Ancud, Chile');
  assert.equal(qt.meta, 'USGS · pred 2 h');
  assert.deepEqual(qt.chips, ['PAGER žltá', SK_STRINGS['quake.tsunami'], 'automatické riešenie']);
  assert.match(SK_STRINGS['quake.tsunami'], /nie varovanie/);
  const [u] = pickUkraineReport({ ok: true, total: 125, reportedAt: new Date(NOW - 15 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW }, NOW);
  const ut = nowItemText(u, t, { lang: 'sk', nowMs: NOW });
  assert.equal(ut.title, 'Generálny štáb Ukrajiny: 125 bojových stretov za deň');
  assert.deepEqual(ut.chips, ['oficiálne jednostranné hlásenie']);
  const [w] = pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ codes: ['1', '2', '3'] })] }, NOW);
  const wt = nowItemText(w, t, { lang: 'sk', nowMs: NOW });
  assert.equal(wt.title, 'Výstraha 2. stupňa: dážď · 3 okresy');
  assert.match(wt.meta, /^SHMÚ · OHLÁSENÁ VOPRED, od /);
  assert.doesNotMatch(wt.meta, / do /, 'spoločný koniec skupina nemá — okresy končia v rôznom čase');
  const en = nowItemText(q, tr(EN_STRINGS), { lang: 'en', nowMs: NOW });
  assert.equal(en.title, 'Earthquake M6.2 · 48 km NW of Ancud, Chile');
});

test('texty: zastaraná položka má čip ZASTARANÉ ako prvý; platná výstraha píše PLATÍ', () => {
  const t = tr(SK_STRINGS);
  const [q] = pickQuakes({ fetchedAt: NOW - 60 * 60_000, records: [quake({ mag: 6.2 })] }, NOW);
  assert.equal(nowItemText(q, t, { lang: 'sk', nowMs: NOW }).chips[0], 'ZASTARANÉ');
  const [w] = pickWarning({ fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ onset: new Date(NOW - H).toISOString() })] }, NOW);
  assert.equal(nowItemText(w, t, { lang: 'sk', nowMs: NOW }).meta, 'SHMÚ · PLATÍ');
});

test('pomocné: čas „pred" a tvary okresov', () => {
  assert.deepEqual(agoParts(NOW - 30_000, NOW), { key: 'now.ago.min', n: 1 });
  assert.deepEqual(agoParts(NOW - 12 * 60_000, NOW), { key: 'now.ago.min', n: 12 });
  assert.deepEqual(agoParts(NOW - 3 * H, NOW), { key: 'now.ago.h', n: 3 });
  assert.deepEqual(agoParts(NOW - 72 * H, NOW), { key: 'now.ago.d', n: 3 });
  assert.deepEqual([1, 2, 4, 5, 19].map(districtsKey), ['now.districts.one', 'now.districts.few', 'now.districts.few', 'now.districts.many', 'now.districts.many']);
});

// ── opravy z nezávislej kontroly 2026-11-11 ──
test('otrasy: čerstvý veľký otras bez PAGER nevypadne za dva slabšie so žltou úrovňou a ide prvý', () => {
  const big = quake({ sourceId: 'big', mag: 7.8, time: NOW - 10 * 60_000, status: 'automatic' });
  const y1 = quake({ sourceId: 'y1', mag: 5.6, alert: 'yellow', time: NOW - 5 * H });
  const y2 = quake({ sourceId: 'y2', mag: 5.4, alert: 'yellow', time: NOW - 6 * H });
  assert.deepEqual(pickQuakes({ fetchedAt: NOW, records: [y1, y2, big] }, NOW).map((i) => i.id), ['quake:USGS:big', 'quake:USGS:y1']);
  const two = pickQuakes({ fetchedAt: NOW, records: [y1, big] }, NOW);
  assert.equal(two[0].id, 'quake:USGS:big');
  assert.ok(two[0].priority > two[1].priority);
  assert.equal(two[0].alert, null, 'otras bez hodnotenia nedostane čip PAGER');
});

test('otrasy: magnitúda sa zaokrúhli raz — 5,95 sa píše M6,0 a aj sa tak triedi; 4,96 je M5,0', () => {
  const [a] = pickQuakes({ fetchedAt: NOW, records: [quake({ sourceId: 'a', mag: 5.95 })] }, NOW);
  assert.equal(a.mag, 6);
  assert.equal(a.priority, 89, 'M6,0 patrí do úrovne A');
  assert.equal(nowItemText(a, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW }).title.startsWith('Zemetrasenie M6,0'), true);
  assert.equal(pickQuakes({ fetchedAt: NOW, records: [quake({ sourceId: 'b', mag: 4.96 })] }, NOW).length, 1, 'M5,0 po zaokrúhlení spĺňa úroveň B');
});

test('hlásenie GŠ: „za deň" platí len pre ranné hlásenie — popoludňajšie priebežné sa neukáže', () => {
  const base = { ok: true, total: 62, reportedAt: new Date(NOW - 5 * H).toISOString(), fetchedAt: NOW };
  assert.deepEqual(pickUkraineReport({ ...base, reportedAtText: '16:00 11.11.', publishedAt: Date.parse('2026-11-11T13:15:00Z') }, NOW), []);
  assert.deepEqual(pickUkraineReport({ ...base, sourceStampText: '22:00 11.11.' }, NOW), []);
  assert.equal(isDailyReport({ reportedAtText: '08:00 11.11.' }), true);
  assert.equal(isDailyReport({ sourceStampText: '8.00 11.11.' }), true);
  assert.equal(isDailyReport({ title: 'За добу на фронті зафіксовано 125 боєзіткнень' }), true, 'bez pečiatky rozhodne titulok');
  assert.equal(isDailyReport({ publishedAt: Date.parse('2026-11-11T05:30:00Z') }), true, 'bez pečiatky a titulku čas vydania 04–07 UTC');
  assert.equal(isDailyReport({ publishedAt: Date.parse('2026-11-11T13:15:00Z') }), false);
  assert.equal(isDailyReport({}), false);
});

test('hlásenie GŠ: príznak stale z posledného dobrého stavu sa prejaví', () => {
  const [item] = pickUkraineReport({ ok: true, total: 125, reportedAt: new Date(NOW - 15 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW, stale: true }, NOW);
  assert.equal(item.state, 'stale');
});

// ── Náhľady v riadkoch (2026-11-12, vlastník: „nielen text, aj obrázok, video") ──
test('mapka: dlaždice pokryjú celý náhľad a značka je presne na mieste', async () => {
  const { mapThumbTiles, nowItemMap, NOW_THUMB } = await import('./nowStrip.js');
  // stred Slovenska pri priblížení 5 leží na rohu štyroch dlaždíc
  const sk = mapThumbTiles({ lat: 48.7, lon: 19.7, zoom: 5 });
  assert.equal(sk.tiles.length, 4);
  assert.deepEqual(sk.marker, { left: NOW_THUMB.width / 2, top: NOW_THUMB.height / 2 });
  for (const corner of [[0, 0], [NOW_THUMB.width - 1, 0], [0, NOW_THUMB.height - 1], [NOW_THUMB.width - 1, NOW_THUMB.height - 1]]) {
    assert.ok(sk.tiles.some((t) => corner[0] >= t.left && corner[0] < t.left + 256 && corner[1] >= t.top && corner[1] < t.top + 256), `roh ${corner} má dlaždicu`);
  }
  assert.ok(sk.tiles.every((t) => t.z === 5 && t.x >= 0 && t.x < 32 && t.y >= 0 && t.y < 32));
  // dátumová hranica: x sa zabalí, žiadna záporná dlaždica
  const fiji = mapThumbTiles({ lat: -17, lon: 179.9, zoom: 2 });
  assert.ok(fiji.tiles.every((t) => t.x >= 0 && t.x < 4 && t.y >= 0 && t.y < 4));
  assert.ok(fiji.tiles.some((t) => t.x === 0) && fiji.tiles.some((t) => t.x === 3));
  // pri póle sa výrez drží vo svete a značka sa posunie zo stredu na správne miesto
  const north = mapThumbTiles({ lat: 84, lon: 10, zoom: 2 });
  assert.ok(north.tiles.every((t) => t.y >= 0));
  assert.ok(north.marker.top < NOW_THUMB.height / 2);
  // čo dostane ktorý druh položky
  assert.deepEqual(nowItemMap({ kind: 'quake', focus: { lat: -56, lon: -27 } }), { lat: -56, lon: -27, zoom: 2, marker: true });
  assert.equal(nowItemMap({ kind: 'warning' }).marker, false);
  assert.equal(nowItemMap({ kind: 'ukraine' }).marker, false);
  assert.equal(nowItemMap({ kind: 'quake', focus: {} }), null);
  assert.equal(nowItemMap(null), null);
});

test('obrázok k hláseniu: len vlastný príspevok Generálneho štábu k tomu istému hláseniu', async () => {
  const { pickReportMedia, reportMediaDay } = await import('./nowStrip.js');
  const at = Date.parse('2026-11-12T06:00:00Z');
  const post = (o) => ({ kind: 'photo', id: 'tg:GeneralStaffZSU/1', url: 'https://t.me/GeneralStaffZSU/1', thumb: 'https://cdn4.telesco.pe/file/a', text: 'Оперативна інформація станом на 08:00 12.11.2026', channel: 'Генштаб ЗСУ', publishedAt: at + 90_000, ...o });
  assert.deepEqual(pickReportMedia([post({})], at), { kind: 'photo', thumb: 'https://cdn4.telesco.pe/file/a', url: 'https://t.me/GeneralStaffZSU/1', channel: 'Генштаб ЗСУ' });
  assert.equal(pickReportMedia([post({ kind: 'video' })], at).kind, 'video');
  // nič cudzie „pre ilustráciu"
  assert.equal(pickReportMedia([post({ id: 'yt:abc', url: 'https://www.youtube.com/watch?v=abc' })], at), null, 'iný kanál');
  assert.equal(pickReportMedia([post({ text: 'ЗБИТО/ПОДАВЛЕНО 94 ВОРОЖІ ЦІЛІ' })], at), null, 'iný príspevok toho istého kanála');
  assert.equal(pickReportMedia([post({ publishedAt: at + 14 * 3_600_000 })], at), null, 'večerné hlásenie');
  assert.equal(pickReportMedia([post({ publishedAt: at - 10 * 3_600_000 })], at), null, 'včerajšie večerné');
  assert.equal(pickReportMedia([post({ thumb: null })], at), null, 'bez náhľadu');
  assert.equal(pickReportMedia([post({ thumb: 'http://x/y.jpg' })], at), null, 'len https');
  assert.equal(pickReportMedia([post({ sensitive: true })], at), null, 'drastický záber nie');
  assert.equal(pickReportMedia([post({ kind: 'text' })], at), null);
  // z dvoch vyhovujúcich ten bližší k času hlásenia
  assert.equal(pickReportMedia([post({ url: 'https://t.me/GeneralStaffZSU/2', publishedAt: at + 50 * 60_000 }), post({})], at).url, 'https://t.me/GeneralStaffZSU/1');
  assert.equal(pickReportMedia(null, at), null);
  assert.equal(pickReportMedia([post({})], NaN), null);
  assert.equal(reportMediaDay({ kind: 'ukraine', timeMs: at }), '2026-11-12');
  assert.equal(reportMediaDay({ kind: 'quake', timeMs: at }), null);
});

// ── Verzia 2 (2026-11-27): otras citeľný na Slovensku, incident UKMTO, pamäť videných ──
const v2 = await import('./nowStrip.js');
const { slovakiaPointsFromObce, slovakiaReach, quakeAlertCandidates, QUAKE_ALERT_MIN_MAG, SK_REFERENCE_CITIES } = await import('./quakeAlert.js');
const { distanceKm, mergeEarthquakeCatalogs } = await import('./earthquakeCatalog.js');
const { readFileSync } = await import('node:fs');
const SK_POINTS = slovakiaPointsFromObce(JSON.parse(readFileSync(new URL('./local_data/volby/obce-geo.json', import.meta.url), 'utf8')));
const emsc = (o) => ({ id: `EMSC:${o.sourceId || '20261111_0000111'}`, source: 'EMSC', sourceId: '20261111_0000111', mag: 3.4, time: NOW - 2 * H, lat: 47.75, lon: 18.1, depth: 10, place: 'HUNGARY', status: null, url: 'https://www.seismicportal.eu/fdsnws/event/1/query?format=json&eventid=x', alert: null, tsunami: false, ...o });
const skFeeds = (records, usgs = []) => ({ quakes: { fetchedAt: NOW, records: usgs }, emsc: { fetchedAt: NOW, records } });

test('otras pri Slovensku: M ≥ 3 v dosahu obce SR za 24 h; slabší, vzdialený alebo starý nie; bez bodov obcí nič', () => {
  assert.ok(SK_POINTS.length > 2500, 'body obcí sa načítali');
  const [item] = v2.pickQuakeSk(skFeeds([emsc({})]), SK_POINTS, NOW);
  assert.equal(item.kind, 'quake-sk');
  assert.equal(item.id, 'quake-sk:EMSC:20261111_0000111');
  assert.equal(item.priority, 98, 'nad svetovými otrasmi (najviac 97), pod výstrahou najvyššieho stupňa (100)');
  assert.equal(item.mag, 3.4);
  assert.equal(item.city, 'Nitry');
  assert.ok(item.cityKm > 40 && item.cityKm < 80, `vzdialenosť od Nitry ${item.cityKm} km`);
  assert.equal(item.place, 'Hungary', 'región tak, ako ho uvádza zdroj (len veľkosť písmen)');
  assert.equal(item.sourceLabel, 'EMSC');
  assert.equal(item.sourceUrl, 'https://www.seismicportal.eu/eventdetails.html?unid=20261111_0000111', 'stránka udalosti, nie adresa JSON');
  assert.deepEqual(item.focus, { type: 'quake', id: 'EMSC:20261111_0000111', lat: 47.75, lon: 18.1, mag: 3.4, heightKm: v2.NOW_SK_QUAKE_VIEW_KM });
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({ mag: 2.9 })]), SK_POINTS, NOW), [], 'pod prahom upozornenia');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({ lat: 43.3, lon: 145.3 })]), SK_POINTS, NOW), [], 'Hokkaido');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({ lat: 45.8, lon: 16.0 })]), SK_POINTS, NOW), [], 'M3,4 pri Záhrebe k Slovensku nedosiahne');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({ time: NOW - 25 * H })]), SK_POINTS, NOW), [], 'starší než 24 h');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({ time: NOW + 5 * 60_000 })]), SK_POINTS, NOW), [], 'z budúcnosti');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({})]), null, NOW), [], 'bez bodov obcí sa netvrdí nič');
  assert.deepEqual(v2.pickQuakeSk(skFeeds([emsc({})]), [], NOW), []);
  assert.deepEqual(v2.pickQuakeSk(null, SK_POINTS, NOW), []);
  assert.equal(QUAKE_ALERT_MIN_MAG, 3, 'prah je ten istý ako pri push upozornení');
});

test('otras pri Slovensku: hrubé sito nikdy nevyradí otras, ktorý presné pravidlo uzná', () => {
  let max = 0;
  for (const [lat, lon] of SK_POINTS) max = Math.max(max, distanceKm({ lat, lon }, v2.NOW_SK_CENTER));
  assert.ok(max < v2.NOW_SK_RADIUS_KM, `najvzdialenejšia obec ${max.toFixed(1)} km je v kruhu ${v2.NOW_SK_RADIUS_KM} km`);
  let felt = 0;
  for (let lat = 44; lat <= 53; lat += 0.5) {
    for (let lon = 11; lon <= 28; lon += 0.5) {
      for (const mag of [3, 3.6, 4.4, 5.2, 6.1]) {
        const event = emsc({ lat, lon, mag });
        if (slovakiaReach(event, SK_POINTS)?.felt) { felt += 1; assert.equal(v2.quakeNearSlovakia(event, NOW), true, `${lat},${lon} M${mag}`); }
      }
    }
  }
  assert.ok(felt > 200, `mriežka pokryla dosť citeľných prípadov (${felt})`);
  assert.equal(v2.needsSkPoints(skFeeds([emsc({ lat: 43.3, lon: 145.3 })], [quake({ mag: 6.8 })]), NOW), false, 'bežný deň: body obcí sa nesťahujú');
  assert.equal(v2.needsSkPoints(skFeeds([emsc({})]), NOW), true);
  assert.equal(v2.needsSkPoints(skFeeds([], [quake({ lat: 47.8, lon: 18.2, mag: 4.1 })]), NOW), true, 'kandidát môže prísť aj z USGS');
  assert.equal(v2.needsSkPoints({}, NOW), false);
});

test('otras pri Slovensku: riešenia USGS a EMSC sa spoja do jednej položky; z dvoch otrasov silnejší', () => {
  const u = quake({ sourceId: 'us7000abcd', id: 'USGS:us7000abcd', lat: 47.76, lon: 18.12, depth: 8, mag: 3.6, time: NOW - 2 * H + 4000, place: '5 km S of Komárno, Slovakia', status: 'automatic', url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd' });
  const items = v2.pickQuakeSk(skFeeds([emsc({}), emsc({ sourceId: '20261111_0000222', mag: 3.1, lat: 48.9, lon: 21.3, time: NOW - 5 * H })], [u]), SK_POINTS, NOW);
  assert.equal(items.length, 1);
  const [item] = items;
  assert.equal(item.sourceLabel, 'USGS', 'zobrazuje sa riešenie USGS (dohoda vrstvy, nie tvrdenie o presnosti)');
  assert.equal(item.mag, 3.6);
  assert.equal(item.automatic, true);
  assert.equal(item.sourceUrl, 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000abcd');
  assert.deepEqual([...item.solutionIds].sort(), ['EMSC:20261111_0000111', 'USGS:us7000abcd']);
  assert.deepEqual([...item.seenKeys].sort(), ['quake:EMSC:20261111_0000111', 'quake:USGS:us7000abcd'], 'videné podľa všetkých riešení');
  // adresa JSON zo SeismicPortalu ani neznáma adresa sa ako zdroj neponúkne
  assert.equal(v2.quakeSourceUrl({ source: 'EMSC', sourceId: 'x y' }), null);
  assert.equal(v2.quakeSourceUrl({ source: 'USGS', url: 'http://earthquake.usgs.gov/x' }), null);
  assert.equal(v2.quakeSourceUrl({ source: 'USGS', url: 'https://example.com/x' }), null);
});

test('otras pri Slovensku: zhoda s push upozornením a žiadna dvojitá položka so svetovým otrasom', () => {
  const big = quake({ sourceId: 'us7000big', id: 'USGS:us7000big', lat: 47.4, lon: 19.1, mag: 5.3, time: NOW - 30 * 60_000, place: '10 km S of Budapest, Hungary' });
  const far = quake({ sourceId: 'us7000far', id: 'USGS:us7000far', mag: 6.4 });
  const feeds = { ...skFeeds([], [big, far]), warnings: null, ukraine: null };
  const items = v2.buildNowItems(feeds, NOW, { skPoints: SK_POINTS });
  assert.deepEqual(items.map((i) => i.id), ['quake-sk:USGS:us7000big', 'quake:USGS:us7000far'], 'otras pri Slovensku prvý a len raz');
  assert.deepEqual(v2.buildNowItems(feeds, NOW).map((i) => i.id), ['quake:USGS:us7000far'], 'bez bodov obcí ostáva svetový výber (úroveň A)');
  // strážca upozornení (okno 2 h) vyberie ten istý otras tou istou logikou
  const merged = mergeEarthquakeCatalogs([big]);
  const push = quakeAlertCandidates(merged, { points: SK_POINTS, now: NOW, notified: new Set() });
  assert.deepEqual(push.map((c) => c.event.id), ['USGS:us7000big']);
  assert.equal(push[0].reach.city.name, items[0].city);
  assert.equal(push[0].reach.city.km, items[0].cityKm);
});

const incident = (o) => ({ id: '4ce57504-a4f0-409f-af2e-e0e8c4415c8e', number: 223, ref: '223-26', t: NOW - 20 * H, createdAt: NOW - 19 * H, type: 'attack', typeName: 'Attack', lat: 26.1, lon: 56.55, place: 'Strait of Hormuz', vesselType: 'Other', text: 'UKMTO has received a report of an incident 18NM east of Khasab, Oman.', ...o });
const ukmto = (incidents, o = {}) => ({ fetchedAt: NOW - 5 * 60_000, incidents, ...o });

test('UKMTO: najzávažnejší incident, o ktorom sa vie najviac 48 h; upozornenia a rušenie navigácie nie', () => {
  const [item] = v2.pickUkmto(ukmto([incident({ id: 'a', type: 'suspicious', typeName: 'Suspicious Activity', t: NOW - 2 * H, createdAt: NOW - 2 * H }), incident({})]), NOW);
  assert.equal(item.id, 'ukmto:4ce57504-a4f0-409f-af2e-e0e8c4415c8e', 'útok pred novšou podozrivou činnosťou');
  assert.equal(item.kind, 'ukmto');
  assert.equal(item.state, 'reported');
  assert.equal(item.type, 'attack');
  assert.equal(item.priority, v2.NOW_UKMTO_PRIORITY.attack);
  assert.equal(item.timeMs, NOW - 20 * H, 'čas udalosti, nie zverejnenia');
  assert.equal(item.sourceUrl, 'https://www.ukmto.org/recent-incidents');
  assert.deepEqual(item.focus, { type: 'ukmto', lat: 26.1, lon: 56.55 });
  // udalosť spred 3 dní zverejnená včera sa ukáže; zverejnená pred 3 dňami nie; staršia než 7 dní nikdy
  assert.equal(v2.pickUkmto(ukmto([incident({ t: NOW - 70 * H, createdAt: NOW - 20 * H })]), NOW).length, 1);
  assert.equal(v2.pickUkmto(ukmto([incident({ t: NOW - 70 * H, createdAt: NOW - 60 * H })]), NOW).length, 0);
  assert.equal(v2.pickUkmto(ukmto([incident({ t: NOW - 9 * 24 * H, createdAt: NOW - 2 * H })]), NOW).length, 0);
  assert.equal(v2.pickUkmto(ukmto([incident({ t: NOW - 30 * H, createdAt: null })]), NOW).length, 1, 'bez času zverejnenia platí čas udalosti');
  assert.equal(v2.pickUkmto(ukmto([incident({ t: NOW + 3 * H })]), NOW).length, 0, 'z budúcnosti');
  for (const type of ['advisory', 'interference', 'other']) assert.equal(v2.pickUkmto(ukmto([incident({ type })]), NOW).length, 0, type);
  assert.equal(v2.pickUkmto(ukmto([incident({ lat: null })]), NOW).length, 0);
  assert.equal(v2.pickUkmto(ukmto([incident({ id: '' })]), NOW).length, 0);
  assert.deepEqual(v2.pickUkmto(null, NOW), []);
  // nalodenie: trieda spája pokus aj dokonaný čin — text ich rozlíši podľa názvu zo zdroja
  assert.equal(v2.pickUkmto(ukmto([incident({ type: 'boarding', typeName: 'Attempted Boarding' })]), NOW)[0].type, 'boarding-attempt');
  assert.equal(v2.pickUkmto(ukmto([incident({ type: 'boarding', typeName: 'Illegal Boarding' })]), NOW)[0].type, 'boarding');
  // zastaraný archív (server ho obnovuje každých 15 min) sa prizná
  assert.equal(v2.pickUkmto(ukmto([incident({})], { fetchedAt: NOW - 3 * H }), NOW)[0].state, 'stale');
  assert.equal(v2.pickUkmto(ukmto([incident({})], { stale: true }), NOW)[0].state, 'stale');
  assert.equal(v2.pickUkmto(ukmto([incident({ ref: 'x<script>' })]), NOW)[0].ref, null, 'číslo varovania len v tvare 223-26');
});

test('texty verzie 2: citeľnosť je odhad, incident je hlásená udalosť; všetky kľúče v oboch jazykoch, bez emoji', () => {
  const [sk] = v2.pickQuakeSk(skFeeds([emsc({ status: 'automatic' })]), SK_POINTS, NOW);
  const skText = v2.nowItemText(sk, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW });
  assert.match(skText.title, /^Zemetrasenie M3,4 · \d+ km od Nitry$/);
  assert.equal(skText.meta, 'EMSC · Hungary · pred 2 h');
  assert.deepEqual(skText.chips, ['môže byť citeľné na Slovensku (odhad)', 'automatické riešenie']);
  assert.doesNotMatch(skText.title, /na Slovensku/, 'titulok netvrdí, že ohnisko je na Slovensku');
  const enText = v2.nowItemText(sk, tr(EN_STRINGS), { lang: 'en', nowMs: NOW });
  assert.match(enText.title, /^Earthquake M3\.4 · \d+ km from Nitra$/, 'anglicky mesto v 1. páde');
  assert.equal(enText.chips[0], 'may be felt in Slovakia (estimate)');
  for (const [gen, nom] of Object.entries(v2.SK_CITY_NOMINATIVE)) assert.ok(gen && nom && gen !== nom, gen);
  assert.deepEqual(Object.keys(v2.SK_CITY_NOMINATIVE).sort(), SK_REFERENCE_CITIES.map(([name]) => name).sort(), 'tie isté mestá ako v quakeAlert.js');

  const [inc] = v2.pickUkmto(ukmto([incident({})]), NOW);
  const incText = v2.nowItemText(inc, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW });
  assert.equal(incText.title, 'Námorný incident: útok · Hormuzský prieliv', 'druh aj miesto tým istým slovníkom ako panel a mapa');
  assert.equal(v2.nowItemText(inc, tr(EN_STRINGS), { lang: 'en', nowMs: NOW }).title, 'Maritime incident: attack · Strait of Hormuz');
  assert.equal(v2.nowItemText({ ...inc, place: 'Somewhere New' }, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW }).title, 'Námorný incident: útok · Somewhere New', 'neznáme miesto ostáva textom zdroja');
  assert.equal(v2.nowItemText({ ...inc, type: 'boarding-attempt' }, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW }).title, 'Námorný incident: pokus o nalodenie · Hormuzský prieliv');
  assert.equal(v2.nowItemText({ ...inc, type: 'boarding' }, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW }).title, 'Námorný incident: nezákonné nalodenie · Hormuzský prieliv');
  assert.equal(incText.meta, 'UKMTO 223-26 · pred 20 h');
  assert.deepEqual(incText.chips, ['hlásená udalosť']);
  const noPlace = v2.nowItemText({ ...inc, place: null, ref: null }, tr(EN_STRINGS), { lang: 'en', nowMs: NOW });
  assert.equal(noPlace.title, 'Maritime incident: attack · 26.1°, 56.5°');
  assert.equal(noPlace.meta, 'UKMTO · 20 h ago');
  const stale = v2.nowItemText({ ...inc, state: 'stale' }, tr(SK_STRINGS), { lang: 'sk', nowMs: NOW });
  assert.deepEqual(stale.chips, ['ZASTARANÉ', 'hlásená udalosť'], 'ZASTARANÉ ostáva prvé');

  const keys = ['now.quakesk.title', 'now.ukmto.title', 'now.ukmto-credit', 'now.chip.felt-sk', 'now.chip.reported', 'now.chip.new',
    'now.badge.new.one', 'now.badge.new.few', 'now.badge.new.many', 'cmd.now.hint',
    'now.ukmto.type.boarding-attempt'];
  for (const key of keys) {
    for (const [name, strings] of [['EN', EN_STRINGS], ['SK', SK_STRINGS]]) {
      assert.ok(strings[key], `${name} ${key}`);
      assert.doesNotMatch(strings[key], /\p{Extended_Pictographic}/u, `${name} ${key} bez emoji`);
    }
  }
  for (const type of [...Object.keys(v2.NOW_UKMTO_PRIORITY), 'boarding-attempt']) {
    for (const strings of [SK_STRINGS, EN_STRINGS]) assert.ok(strings[v2.ukmtoTypeKey(type)], `text pre druh ${type}`);
  }
  assert.equal(tr(EN_STRINGS)('cmd.now.hint', { n: 1 }), 'items: 1', 'anglický tvar bez „1 items"');
  assert.match(SK_STRINGS['now.ukmto-credit'], /Open Government Licence v3\.0/, 'licencia UKMTO žiada uviesť zdroj aj licenciu');
  assert.equal(v2.tidyPlace('CZECH-SLOVAK BORDER (REGION)'), 'Czech-Slovak Border (Region)');
  assert.equal(v2.tidyPlace('48 km NW of Ancud, Chile'), '48 km NW of Ancud, Chile', 'text so zmiešanou veľkosťou ostáva');
  assert.equal(v2.tidyPlace(''), null);
});

test('mapky verzie 2: otras pri Slovensku zblízka, incident lode s pobrežím — oba so značkou', () => {
  assert.deepEqual(v2.nowItemMap({ kind: 'quake-sk', focus: { lat: 47.75, lon: 18.1 } }), { lat: 47.75, lon: 18.1, zoom: 5, marker: true });
  assert.deepEqual(v2.nowItemMap({ kind: 'ukmto', focus: { lat: 26.1, lon: 56.55 } }), { lat: 26.1, lon: 56.55, zoom: 4, marker: true });
  assert.equal(v2.nowItemMap({ kind: 'ukmto', focus: {} }), null);
});

test('zoznam verzie 2: incident UKMTO medzi ostatnými podľa priority; strop piatich platí', () => {
  const feeds = {
    quakes: { fetchedAt: NOW, records: [quake({ sourceId: 'a', mag: 6.6 }), quake({ sourceId: 'b', mag: 6.1 })] },
    emsc: { fetchedAt: NOW, records: [emsc({})] },
    warnings: { fetchedAt: new Date(NOW).toISOString(), warnings: [warn({ level: 3 })] },
    ukraine: { ok: true, total: 150, reportedAt: new Date(NOW - 13 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW, url: 'https://armyinform.com.ua/x' },
    ukmto: ukmto([incident({})]),
  };
  const items = v2.buildNowItems(feeds, NOW, { skPoints: SK_POINTS });
  assert.equal(items.length, 5, 'šesť kandidátov, strop päť');
  assert.deepEqual(items.map((i) => i.kind), ['quake-sk', 'quake', 'quake', 'warning', 'ukmto'], 'hlásenie GŠ (60) vypadlo za útok na loď (72)');
  assert.deepEqual(items.map((i) => i.priority), [98, 93, 89, 80, 72]);
});

test('pamäť videných: prvá návšteva nemá nové nič; pri ďalšej je nové to, čo v pamäti chýba', () => {
  const a = { id: 'ukraine:2026-11-11T06:00:00.000Z' };
  const b = { id: 'ukmto:x' };
  assert.equal(v2.parseSeen(null), null);
  assert.equal(v2.parseSeen(''), null);
  assert.equal(v2.parseSeen('{zlé'), null, 'poškodená pamäť = ako prvá návšteva');
  assert.equal(v2.parseSeen('{"v":2,"seen":{}}'), null, 'neznáma verzia');
  assert.equal(v2.parseSeen('{"v":1,"seen":[]}'), null);
  assert.equal(v2.isNewItem(a, null), false, 'bez pamäte (prvá návšteva) nie je nové nič');
  const seen = v2.parseSeen(v2.serializeSeen(v2.nextSeen(null, [a], NOW - 24 * H)));
  assert.ok(seen instanceof Map && seen.get(a.id) === NOW - 24 * H);
  assert.equal(v2.isNewItem(a, seen), false);
  assert.equal(v2.isNewItem(b, seen), true);
  assert.equal(v2.isNewItem({}, seen), false, 'položka bez kľúča nie je „nová"');
  // otras: stačí, že návštevník videl jedno z riešení (id spojeného otrasu sa medzitým zmenilo)
  const quakeSeen = v2.nextSeen(null, [{ id: 'quake:EMSC:1' }], NOW);
  assert.equal(v2.isNewItem({ id: 'quake-sk:USGS:9', seenKeys: ['quake:USGS:9', 'quake:EMSC:1'] }, quakeSeen), false);
  assert.equal(v2.isNewItem({ id: 'quake-sk:USGS:8', seenKeys: ['quake:USGS:8'] }, quakeSeen), true);
  assert.deepEqual(v2.nowSeenKeys({ id: 'x', seenKeys: [] }), ['x'], 'prázdne kľúče = id položky');
});

test('pamäť videných: staré záznamy sa čistia, strop počtu platí, vstup sa nemení', () => {
  const old = new Map([['old', NOW - v2.NOW_SEEN_KEEP_MS - 1000], ['recent', NOW - 5 * H]]);
  const next = v2.nextSeen(old, [{ id: 'now' }], NOW);
  assert.deepEqual([...next.keys()].sort(), ['now', 'recent']);
  assert.equal(old.size, 2, 'vstupná mapa ostala');
  const many = v2.nextSeen(null, Array.from({ length: v2.NOW_SEEN_MAX + 50 }, (_, i) => ({ id: `k${i}` })), NOW);
  assert.equal(many.size, v2.NOW_SEEN_MAX);
});

test('pamäť videných: tá istá výstraha ostáva videná, aj keď staršie záznamy vypršia; nové vydanie je nové', () => {
  const day = 24 * H;
  const rec = (o) => warn({ level: 2, type: 'snow', codes: [String(o.code)], ...o });
  const iso = (ms) => new Date(ms).toISOString();
  // večer: dva záznamy tej istej epizódy (vydané včera a dnes), návštevník pás rozbalí
  const evening = pickWarning({ fetchedAt: iso(NOW), warnings: [
    rec({ code: 1, sent: iso(NOW - 30 * H), onset: iso(NOW - 29 * H), expires: iso(NOW + 6 * H) }),
    rec({ code: 2, sent: iso(NOW - 8 * H), onset: iso(NOW - 6 * H), expires: iso(NOW + 30 * H) }),
    ...Array.from({ length: 20 }, (_, i) => rec({ code: 100 + i, sent: iso(NOW - 8 * H), onset: iso(NOW - 6 * H), expires: iso(NOW + 30 * H) })),
  ] }, NOW)[0];
  assert.equal(evening.id, 'warning:2:snow');
  assert.equal(evening.seenKeys, undefined, 'kľúč videného je id bez času');
  assert.equal(evening.seenAfter, NOW - 30 * H, 'najstaršie platné vydanie');
  const seen = v2.nextSeen(null, [evening], NOW);
  // ráno: najstarší záznam vypršal, epizóda trvá — nie je nová (pôvodný kľúč s hodinou začiatku by ju označil)
  const morningAt = NOW + 10 * H;
  const morning = pickWarning({ fetchedAt: iso(morningAt), warnings: [
    rec({ code: 2, sent: iso(NOW - 8 * H), onset: iso(NOW - 6 * H), expires: iso(NOW + 30 * H) }),
    ...Array.from({ length: 20 }, (_, i) => rec({ code: 100 + i, sent: iso(NOW - 8 * H), onset: iso(NOW - 6 * H), expires: iso(NOW + 30 * H) })),
  ] }, morningAt)[0];
  assert.equal(morning.seenAfter, NOW - 8 * H);
  assert.equal(v2.isNewItem(morning, seen), false, 'tá istá epizóda ostáva videná');
  // o týždeň: všetky záznamy sú vydané po poslednej návšteve → nová epizóda
  const laterAt = NOW + 7 * day;
  const later = pickWarning({ fetchedAt: iso(laterAt), warnings: Array.from({ length: 21 }, (_, i) => rec({ code: 200 + i, sent: iso(laterAt - 3 * H), onset: iso(laterAt - 2 * H), expires: iso(laterAt + 9 * H) })) }, laterAt)[0];
  assert.equal(later.id, evening.id, 'id riadku ostáva (stabilný DOM)');
  assert.equal(v2.isNewItem(later, seen), true);
  // výstraha ohlásená vopred, ktorú návštevník už videl, nie je pri ďalšej návšteve znova nová
  const ahead = pickWarning({ fetchedAt: iso(NOW), warnings: [warn({ level: 3, sent: iso(NOW - 2 * H), onset: iso(NOW + 10 * H), expires: iso(NOW + 20 * H) })] }, NOW)[0];
  const aheadSeen = v2.nextSeen(null, [ahead], NOW);
  const aheadLater = pickWarning({ fetchedAt: iso(NOW + 5 * H), warnings: [warn({ level: 3, sent: iso(NOW - 2 * H), onset: iso(NOW + 10 * H), expires: iso(NOW + 20 * H) })] }, NOW + 5 * H)[0];
  assert.equal(v2.isNewItem(aheadLater, aheadSeen), false);
  // záznamy bez času vydania: rozhoduje len kľúč
  const noSent = pickWarning({ fetchedAt: iso(NOW), warnings: [warn({ level: 3 })] }, NOW)[0];
  assert.equal('seenAfter' in noSent, false);
  assert.equal(v2.isNewItem(noSent, v2.nextSeen(null, [noSent], NOW - day)), false);
});

// Nálezy nezávislej kontroly 2026-11-27.
test('otras pri Slovensku: rozhoduje spojený otras ako u strážcu upozornení — nie každé riešenie zvlášť', () => {
  // USGS M2,9 a EMSC M3,1 pri Komárne: zobrazuje sa riešenie USGS (M2,9) → pod prahom, strážca nič nepošle, pás nič netvrdí
  const u29 = quake({ sourceId: 'us29', id: 'USGS:us29', lat: 47.76, lon: 18.12, depth: 8, mag: 2.9, time: NOW - H + 3000 });
  const e31 = emsc({ sourceId: '20261111_0000031', mag: 3.1, time: NOW - H });
  const feeds = skFeeds([e31], [u29]);
  assert.deepEqual(v2.pickQuakeSk(feeds, SK_POINTS, NOW), []);
  assert.equal(v2.needsSkPoints(feeds, NOW), false, 'ani body obcí sa nesťahujú');
  assert.deepEqual(quakeAlertCandidates(mergeEarthquakeCatalogs([u29, e31]), { points: SK_POINTS, now: NOW, notified: new Set() }), []);
  // USGS M5,9 a EMSC M6,2 v Bavorsku: jeden otras, jeden riadok — nie „pri Slovensku" z EMSC a svetový z USGS
  const u59 = quake({ sourceId: 'us59', id: 'USGS:us59', lat: 48.4, lon: 12.5, depth: 10, mag: 5.9, time: NOW - H + 2000, place: 'Bavaria, Germany' });
  const e62 = emsc({ sourceId: '20261111_0000062', mag: 6.2, lat: 48.41, lon: 12.52, depth: 12, time: NOW - H, place: 'GERMANY' });
  const items = v2.buildNowItems(skFeeds([e62], [u59]), NOW, { skPoints: SK_POINTS });
  assert.equal(items.length, 1);
  const pushed = quakeAlertCandidates(mergeEarthquakeCatalogs([u59, e62]), { points: SK_POINTS, now: NOW, notified: new Set() });
  assert.equal(items[0].kind === 'quake-sk', pushed.length === 1, 'pás a strážca sa zhodnú, či je otras citeľný na Slovensku');
});

test('otras pri Slovensku nezoberie miesto svetovému: vylúči sa pred výberom, nie po ňom', () => {
  const near = quake({ sourceId: 'usnear', id: 'USGS:usnear', lat: 47.4, lon: 19.1, depth: 10, mag: 5.3, time: NOW - 30 * 60_000, place: '10 km S of Budapest, Hungary' });
  const world = quake({ sourceId: 'usworld', id: 'USGS:usworld', mag: 5.2 });
  const items = v2.buildNowItems(skFeeds([], [near, world]), NOW, { skPoints: SK_POINTS });
  assert.deepEqual(items.map((i) => i.id), ['quake-sk:USGS:usnear', 'quake:USGS:usworld']);
  assert.deepEqual(pickQuakes({ fetchedAt: NOW, records: [near, world] }, NOW, { excludeIds: new Set(['USGS:usnear']) }).map((i) => i.id), ['quake:USGS:usworld']);
  assert.deepEqual(pickQuakes({ fetchedAt: NOW, records: [near, world] }, NOW).map((i) => i.id), ['quake:USGS:usnear'], 'bez vylúčenia ostáva pôvodné správanie');
});

test('otras pri Slovensku: poškodený záznam v odpovedi výber nezhodí', () => {
  const feeds = skFeeds([null, undefined, 'x', {}, { source: 'EMSC', id: 'EMSC:bez-polohy', mag: 4, time: NOW - H }, emsc({})], [null]);
  assert.equal(v2.needsSkPoints(feeds, NOW), true);
  assert.deepEqual(v2.pickQuakeSk(feeds, SK_POINTS, NOW).map((i) => i.id), ['quake-sk:EMSC:20261111_0000111']);
});

test('pamäť videných: položka s časom vydania je videná len keď ju návštevník videl až po ňom', () => {
  const item = { id: 'warning:2:snow', seenAfter: NOW - 2 * H };
  assert.equal(v2.isNewItem(item, new Map([['warning:2:snow', NOW - H]])), false);
  assert.equal(v2.isNewItem(item, new Map([['warning:2:snow', NOW - 2 * H]])), false, 'presne v čase vydania = videné');
  assert.equal(v2.isNewItem(item, new Map([['warning:2:snow', NOW - 3 * H]])), true, 'videné pred vydaním');
  assert.equal(v2.isNewItem(item, new Map()), true);
  assert.equal(v2.isNewItem(item, null), false, 'prvá návšteva');
});
