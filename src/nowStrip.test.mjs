// Pás „Čo sa deje teraz" — DOM a správanie (2026-11-11).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NOW_ENDPOINTS, createNowStrip, quakeFilterRelax } from './nowStrip.js';
import { CARD_OBSTACLE_SELECTOR } from './ukraineEventsLayer.js';
import { SK_STRINGS, EN_STRINGS } from './i18nStrings.js';

const NOW = Date.parse('2026-11-11T21:00:00Z');
const H = 3_600_000;

function fakeDoc() {
  const listeners = {};
  let docRef = null;
  const make = (tag) => {
    const el = {
      get doc() { return docRef; }, scrollTop: 0,
      tagName: tag.toUpperCase(), children: [], dataset: {}, attrs: {}, listeners: {}, parent: null, hidden: false, className: '', focused: 0,
      _text: '',
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v); if (v === '') { for (const c of this.children) c.parent = null; this.children = []; } },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } },
      addEventListener(type, fn) { this.listeners[type] = fn; },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; },
      contains(node) { for (let n = node; n; n = n.parent) if (n === this) return true; return false; },
      focus() { this.focused += 1; if (el.doc) el.doc.activeElement = el; },
    };
    return el;
  };
  docRef = {
    body: make('body'), hidden: false,
    createElement: make,
    activeElement: null, capture: {},
    addEventListener(type, fn, cap) { (listeners[type] ||= []).push(fn); this.capture[type] = cap === true; },
    removeEventListener(type, fn, cap) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); this.capture[`${type}:removed`] = cap === true; },
    fire(type, event = {}) { for (const fn of listeners[type] || []) fn(event); },
    count: (type) => (listeners[type] || []).length,
  };
  return docRef;
}
const tr = (dict) => (key, vars) => { let s = dict[key] ?? key; for (const [k, v] of Object.entries(vars || {})) s = s.replaceAll(`{${k}}`, String(v)); return s; };
const find = (node, pred, out = []) => { if (pred(node)) out.push(node); for (const c of node.children || []) find(c, pred, out); return out; };
const FEEDS = {
  [NOW_ENDPOINTS.quakes]: { fetchedAt: NOW, records: [{ id: 'USGS:a', sourceId: 'a', mag: 6.4, time: NOW - 2 * H, lat: 10, lon: 20, place: 'Somewhere', status: 'reviewed', url: 'https://earthquake.usgs.gov/a', alert: null, tsunami: false }] },
  [NOW_ENDPOINTS.warnings]: { fetchedAt: new Date(NOW).toISOString(), warnings: [] },
  [NOW_ENDPOINTS.ukraine]: { ok: true, total: 125, reportedAt: new Date(NOW - 15 * H).toISOString(), reportedAtText: '08:00 11.11.', fetchedAt: NOW, url: 'https://armyinform.com.ua/x' },
};
const strip = (over = {}) => {
  const doc = fakeDoc();
  const ran = [];
  const s = createNowStrip({
    doc, win: { setInterval: () => 1, clearInterval: () => {} }, translate: tr(SK_STRINGS), lang: () => 'sk', now: () => NOW,
    fetchJson: async (url) => FEEDS[url],
    actions: { quake: (focus) => ran.push(['quake', focus.id]), ukraine: () => ran.push(['ukraine']) },
    ...over,
  });
  const root = doc.body.children[0];
  return { doc, s, ran, root, pill: root.children[0], list: root.children[1] };
};

test('bez udalostí ostáva pás skrytý — žiadna prázdna škatuľka; zlyhaný zdroj ostatné neblokuje', async () => {
  const empty = strip({ fetchJson: async () => null });
  assert.equal(empty.root.hidden, true);
  await empty.s.load();
  assert.equal(empty.root.hidden, true);
  const partial = strip({ fetchJson: async (url) => { if (url === NOW_ENDPOINTS.quakes) throw new Error('503'); return FEEDS[url]; } });
  await partial.s.load();
  assert.equal(partial.root.hidden, false);
  assert.deepEqual(partial.s.items().map((i) => i.kind), ['ukraine']);
});

test('pilulka: počet udalostí, sama sa nerozbalí, ťuknutie rozbalí a zbalí', async () => {
  const { s, pill, list, root } = strip();
  await s.load();
  assert.equal(root.hidden, false);
  assert.equal(pill.children[2].textContent, '2');
  assert.equal(list.hidden, true, 'po načítaní ostáva zbalená');
  assert.equal(pill.attrs['aria-expanded'], 'false');
  assert.equal(pill.attrs['aria-controls'], 'oko-now-list');
  pill.listeners.click();
  assert.equal(list.hidden, false);
  assert.equal(pill.attrs['aria-expanded'], 'true');
  pill.listeners.click();
  assert.equal(list.hidden, true);
});

test('riadok: tlačidlo udalosti a samostatný odkaz na zdroj; ťuknutie zbalí a spustí práve svoju akciu', async () => {
  const { s, pill, list, ran } = strip();
  await s.load();
  pill.listeners.click();
  const rows = find(list, (n) => n.className === 'oko-now-row');
  const links = find(list, (n) => n.className === 'oko-now-src');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].tagName, 'BUTTON');
  assert.equal(find(rows[0], (n) => n.tagName === 'A').length, 0, 'odkaz nie je vnorený v tlačidle');
  assert.equal(links[0].href, 'https://earthquake.usgs.gov/a');
  assert.equal(links[0].rel, 'noopener noreferrer');
  assert.equal(links[0].textContent, 'Zdroj: USGS');
  assert.equal(rows[0].children[0].textContent, 'Zemetrasenie M6,4 · Somewhere');
  rows[0].listeners.click();
  assert.equal(pill.focused, 1, 'fokus sa po voľbe vráti na pilulku, neostane na skrytom riadku');
  assert.deepEqual(ran, [['quake', 'USGS:a']]);
  assert.equal(list.hidden, true, 'po voľbe sa zbalí — nezakrýva miesto, na ktoré doletel');
});

test('Escape a klik mimo zbalia; Escape vráti fokus na pilulku a nepustí sa ďalej', async () => {
  const { s, doc, pill, list } = strip();
  await s.load();
  pill.listeners.click();
  let stopped = 0; let prevented = 0;
  const esc = () => ({ key: 'Escape', stopImmediatePropagation: () => { stopped += 1; }, preventDefault: () => { prevented += 1; } });
  doc.fire('keydown', esc());
  assert.equal(list.hidden, true);
  assert.equal(pill.focused, 1);
  assert.deepEqual([stopped, prevented], [1, 1], 'Escape patrí len pásu — nezruší sledovanie letu za ním');
  assert.equal(doc.capture.keydown, true, 'zachytávacia fáza: pred poslucháčmi Escape na dokumente');
  doc.fire('keydown', esc());
  assert.deepEqual([stopped, prevented], [1, 1], 'zbalený pás Escape neberie');
  pill.listeners.click();
  doc.fire('pointerdown', { target: { parent: null } });
  assert.equal(list.hidden, true);
});

test('chyba v akcii stránku nezhodí; destroy odpojí poslucháče a odstráni pás', async () => {
  const { s, doc, pill, list } = strip({ actions: { quake: () => { throw new Error('x'); } } });
  await s.load();
  pill.listeners.click();
  assert.doesNotThrow(() => find(list, (n) => n.className === 'oko-now-row')[0].listeners.click());
  s.destroy();
  assert.equal(doc.body.children.length, 0);
  assert.equal(doc.count('keydown') + doc.count('pointerdown') + doc.count('visibilitychange'), 0);
});

test('obnova: na pozadí sa nesťahuje, po návrate na kartu áno', async () => {
  let calls = 0; let tick = null;
  const { s, doc } = strip({ fetchJson: async (url) => { calls += 1; return FEEDS[url]; }, win: { setInterval: (fn) => { tick = fn; return 1; }, clearInterval: () => {} } });
  s.start();
  await s.load();
  const afterStart = calls;
  doc.hidden = true;
  tick();
  await Promise.resolve();
  assert.equal(calls, afterStart, 'skrytá karta nič nesťahuje');
  doc.hidden = false;
  doc.fire('visibilitychange');
  await s.load();
  assert.ok(calls > afterStart);
});

test('zapojenie: karty na mape pás obchádzajú, štýl ho skrýva v režimoch bez rozhrania, preklady v oboch jazykoch', () => {
  const obstacles = CARD_OBSTACLE_SELECTOR.split(',').map((x) => x.trim());
  assert.ok(obstacles.includes('.oko-now-pill') && obstacles.includes('.oko-now-list'), 'prekážkou sú namaľované časti, nie širší obal');
  const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  for (const sel of ['#global-loading-status:not([hidden]) ~ #oko-now:not(:has(.oko-now-list:not([hidden])))', 'body:has(#account-menu:not([hidden])) #oko-now',
    'body.oko-mobile:not(.oko-reveal-off):has(.oko-strait-chip:not([hidden])) #oko-now', '.oko-now-chip.is-stale', 'body:has(#oko-welcome) #oko-now', 'body.cockpit-mode #oko-now', 'body.ui-clean-view #oko-now',
    'body.scene-playback-mode #oko-now', 'body.recording-mode #oko-now', 'body.embed-mode #oko-now', 'body.oko-karta-clean #oko-now', 'body:has(> #oko-video-hud) #oko-now',
    'body.oko-sheet-open #oko-now', 'body.oko-mobile.oko-karta-frame #oko-now']) {
    assert.ok(css.includes(sel), `chýba pravidlo skrytia: ${sel}`);
  }
  const main = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /import\('\.\/nowStrip\.js'\)/, 'pás sa načíta lenivo po štarte');
  assert.match(main, /quakeFilterRelax\(earthquakesLayer\.getParams\?\.\(\) \|\| \{\}, focus\.mag\)/, 'otras z pásu uvoľní len to, čo by ho skrylo');
  assert.match(main, /dataManager\.setLayerParams\('earthquakes', next, \{ origin: 'user' \}\)/, 'cez správcu vrstiev, nie priamo');
  for (const key of Object.keys(SK_STRINGS).filter((k) => k.startsWith('now.'))) assert.ok(EN_STRINGS[key], `EN ${key}`);
  assert.ok(Object.keys(SK_STRINGS).filter((k) => k.startsWith('now.')).length >= 18);
});

// ── opravy z nezávislej kontroly 2026-11-11 ──
test('filtre zemetrasení: uvoľní sa len to, čo by otras skrylo', () => {
  assert.equal(quakeFilterRelax({ period: 'week', minMagnitude: 2.5, significant: false }, 5.1), null, 'týždeň a nižší prah nechá tak');
  assert.equal(quakeFilterRelax({ period: 'month', minMagnitude: 4.5, significant: false }, 6.2), null, 'mesiac stačí pre M ≥ 4,5');
  assert.deepEqual(quakeFilterRelax({ period: 'day', minMagnitude: 4.5, significant: false }, 3.2), { minMagnitude: 2.5 }, 'prah skočí na existujúci čip');
  assert.deepEqual(quakeFilterRelax({ period: 'month', minMagnitude: 4.5, significant: true }, 3.2), { period: 'week', minMagnitude: 2.5, significant: false });
  assert.deepEqual(quakeFilterRelax({ period: 'day', minMagnitude: 2.5, significant: true }, 5.1), { significant: false });
  assert.equal(quakeFilterRelax({}, NaN), null);
});

test('výpadok zdroja: posledná dobrá odpoveď ostáva ako ZASTARANÁ, otvorený zoznam nezmizne', async () => {
  let fail = false;
  const { s, pill, list, root } = strip({ fetchJson: async (url) => { if (fail) throw new Error('503'); return FEEDS[url]; } });
  await s.load();
  const ids = s.items().map((i) => i.id);
  pill.listeners.click();
  fail = true;
  await s.load();
  assert.deepEqual(s.items().map((i) => i.id), ids);
  assert.ok(s.items().every((i) => i.state === 'stale'));
  assert.equal(root.hidden, false);
  assert.equal(list.hidden, false, 'zoznam pod prstom ostáva otvorený');
  assert.equal(find(list, (n) => n.className === 'oko-now-chip is-stale').length, ids.length);
});

test('obnova bez zmeny riadky nevymieňa; pri zmene ostáva fokus na tom istom riadku', async () => {
  let feeds = FEEDS;
  const { s, doc, pill, list } = strip({ fetchJson: async (url) => feeds[url] });
  await s.load();
  pill.listeners.click();
  const before = find(list, (n) => n.className === 'oko-now-row');
  await s.load();
  assert.equal(find(list, (n) => n.className === 'oko-now-row')[0], before[0], 'rovnaké dáta = ten istý uzol');
  // fokus na druhom riadku (hlásenie GŠ), potom pribudne výstraha
  before[1].focus();
  feeds = { ...FEEDS, [NOW_ENDPOINTS.warnings]: { fetchedAt: new Date(NOW).toISOString(), warnings: [{ id: 'w', level: 4, type: 'wind', onset: new Date(NOW - H).toISOString(), expires: new Date(NOW + 5 * H).toISOString(), codes: ['101'] }] } };
  await s.load();
  const rows = find(list, (n) => n.className === 'oko-now-row');
  assert.equal(rows.length, 3);
  assert.equal(doc.activeElement.parent.dataset.nowKind, 'ukraine', 'fokus ostal na hlásení GŠ, hoci sa poradie zmenilo');
});

// ── Náhľady v riadkoch (2026-11-12, vlastník: „nielen text, aj obrázok, video") ──
const REPORT_AT = NOW - 15 * H;
const MEDIA_DAY = new Date(REPORT_AT).toISOString().slice(0, 10);
const MEDIA_URL = `/api/ukraine/events?from=${MEDIA_DAY}&to=${MEDIA_DAY}`;
const GS_POST = { kind: 'photo', id: 'tg:GeneralStaffZSU/7', url: 'https://t.me/GeneralStaffZSU/7', thumb: 'https://cdn4.telesco.pe/file/x', text: 'Оперативна інформація станом на 08:00', channel: 'Генштаб ЗСУ', publishedAt: REPORT_AT + 60_000 };
const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve)); };

test('každý riadok má náhľad: mapka je ozdoba (nie ovládací prvok), autorstvo máp je vidno', async () => {
  const { s, list } = strip();
  await s.load();
  const items = list.children.filter((li) => li.className.includes('oko-now-item'));
  assert.equal(items.length, 2);
  for (const li of items) {
    assert.ok(li.className.includes('has-media'));
    const thumb = li.children.at(-1);
    assert.equal(thumb.className, 'oko-now-media is-map');
    assert.equal(thumb.tagName, 'DIV');
    assert.equal(thumb.attrs['aria-hidden'], 'true');
    const tiles = find(thumb, (n) => n.tagName === 'IMG');
    assert.ok(tiles.length >= 1 && tiles.every((img) => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(img.src)));
  }
  const quake = items.find((li) => li.dataset.nowKind === 'quake');
  assert.equal(find(quake, (n) => n.className === 'oko-now-media-pin').length, 1, 'ohnisko má značku');
  const credit = list.children.at(-1);
  assert.equal(credit.className, 'oko-now-credit');
  assert.match(credit.textContent, /OpenStreetMap/);
  for (const strings of [SK_STRINGS, EN_STRINGS]) for (const key of ['now.map-credit', 'now.media.photo', 'now.media.video']) assert.ok(strings[key], key);
});

test('obrázok k hláseniu sa dotiahne až pri rozbalení, raz; vedie na príspevok zdroja', async () => {
  const calls = [];
  const { s, list, pill } = strip({ fetchJson: async (url) => { calls.push(url); return url === MEDIA_URL ? { media: [GS_POST] } : FEEDS[url]; } });
  await s.load();
  assert.equal(calls.includes(MEDIA_URL), false, 'zbalený pás archív médií nesťahuje');
  pill.listeners.click();
  await settle();
  assert.equal(calls.filter((u) => u === MEDIA_URL).length, 1);
  const row = list.children.find((li) => li.dataset.nowKind === 'ukraine');
  const thumb = row.children.at(-1);
  assert.equal(thumb.tagName, 'A');
  assert.equal(thumb.href, 'https://t.me/GeneralStaffZSU/7');
  assert.equal(thumb.target, '_blank');
  assert.equal(thumb.rel, 'noopener noreferrer');
  assert.match(thumb.attrs['aria-label'], /Генштаб ЗСУ/);
  assert.equal(thumb.children[0].src, `/api/img?url=${encodeURIComponent('https://cdn4.telesco.pe/file/x')}`);
  pill.listeners.click(); pill.listeners.click(); // zbaliť a znova rozbaliť
  await settle();
  assert.equal(calls.filter((u) => u === MEDIA_URL).length, 1, 'druhé rozbalenie nič nesťahuje');
  // náhľad sa nenačítal → riadok sa vráti k mapke
  const fresh = list.children.find((li) => li.dataset.nowKind === 'ukraine').children.at(-1);
  fresh.children[0].listeners.error();
  assert.equal(list.children.find((li) => li.dataset.nowKind === 'ukraine').children.at(-1).className, 'oko-now-media is-map');
});

test('archív médií neodpovedal alebo nemá príspevok štábu: ostáva mapka a pás funguje ďalej', async () => {
  let fail = true;
  const calls = [];
  const { s, list, pill } = strip({ fetchJson: async (url) => { if (url === MEDIA_URL) { calls.push(url); if (fail) throw new Error('503'); return { media: [{ ...GS_POST, id: 'yt:abc' }] }; } return FEEDS[url]; } });
  await s.load();
  pill.listeners.click();
  await settle();
  const thumbOf = () => list.children.find((li) => li.dataset.nowKind === 'ukraine').children.at(-1);
  assert.equal(thumbOf().className, 'oko-now-media is-map');
  fail = false;
  pill.listeners.click(); pill.listeners.click();
  await settle();
  assert.equal(calls.length, 2, 'po zlyhaní sa skúsi znova pri ďalšom rozbalení');
  assert.equal(thumbOf().className, 'oko-now-media is-map', 'cudzí záber sa nepriradí');
});

// ── Verzia 2 (2026-11-27): otras citeľný na Slovensku, incident UKMTO, NOVÉ, otvorenie z palety ──
const { NOW_SEEN_STORAGE_KEY } = await import('./nowStrip.js');
const { parseSeen, serializeSeen, nextSeen } = await import('./data/nowStrip.js');
const SK_URL = '/assets/obce-geo-test.json';
const SK_JSON = { rows: [[1, 48.1486, 17.1077, 1], [2, 47.7626, 18.1294, 1], [3, 48.7164, 21.2611, 1], [4, 49.2231, 18.7394, 1]] };
const EMSC_NEAR = { fetchedAt: NOW, records: [{ id: 'EMSC:20261111_0000111', source: 'EMSC', sourceId: '20261111_0000111', mag: 3.4, time: NOW - 2 * H, lat: 47.75, lon: 18.1, depth: 10, place: 'HUNGARY', status: null }] };
const UKMTO_FEED = { fetchedAt: NOW - 60_000, incidents: [{ id: 'abc', ref: '223-26', t: NOW - 20 * H, createdAt: NOW - 19 * H, type: 'attack', typeName: 'Attack', lat: 26.1, lon: 56.55, place: 'Strait of Hormuz' }] };
const fakeStorage = (initial = {}) => {
  const m = new Map(Object.entries(initial));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, dump: () => Object.fromEntries(m) };
};
const kinds = (list) => list.children.filter((li) => li.className.includes('oko-now-item')).map((li) => li.dataset.nowKind);

test('verzia 2: päť koncových bodov; body obcí SR sa sťahujú len keď je kandidát, a len raz', async () => {
  assert.deepEqual(Object.keys(NOW_ENDPOINTS), ['quakes', 'emsc', 'warnings', 'ukraine', 'ukmto']);
  assert.equal(NOW_ENDPOINTS.emsc, '/api/earthquakes/emsc');
  assert.match(NOW_ENDPOINTS.ukmto, /^\/api\/mideast\/events\/ukmto\?days=7$/);
  // bežný deň: žiadny otras v dosahu Slovenska → súbor obcí sa nevyžiada
  const calm = [];
  const a = strip({ skPointsUrl: SK_URL, storage: null, fetchJson: async (url) => { calm.push(url); return FEEDS[url]; } });
  await a.s.load();
  assert.equal(calm.includes(SK_URL), false);
  assert.equal(calm.filter((u) => Object.values(NOW_ENDPOINTS).includes(u)).length, 5);
  // otras M3,4 pri Komárne: súbor sa stiahne a položka je prvá
  const calls = [];
  const b = strip({ skPointsUrl: SK_URL, storage: null, fetchJson: async (url) => { calls.push(url); return url === SK_URL ? SK_JSON : url === NOW_ENDPOINTS.emsc ? EMSC_NEAR : FEEDS[url]; } });
  await b.s.load();
  assert.equal(calls.filter((u) => u === SK_URL).length, 1);
  assert.deepEqual(kinds(b.list), ['quake-sk', 'quake', 'ukraine']);
  const row = b.list.children[0];
  assert.match(find(row, (n) => n.className === 'oko-now-row-title')[0].textContent, /^Zemetrasenie M3,4 · \d+ km od /);
  assert.equal(find(row, (n) => n.className === 'oko-now-src')[0].href, 'https://www.seismicportal.eu/eventdetails.html?unid=20261111_0000111');
  await b.s.load();
  assert.equal(calls.filter((u) => u === SK_URL).length, 1, 'druhá obnova body znova nesťahuje');
  // ťuknutie letí tou istou akciou ako svetový otras, len z nižšej výšky
  row.children[0].listeners.click();
  assert.deepEqual(b.ran, [['quake', 'EMSC:20261111_0000111']]);
  assert.equal(b.s.items()[0].focus.heightKm, 650);
});

test('verzia 2: súbor obcí zlyhal → otras pri Slovensku sa netvrdí, zvyšok pásu funguje a skúsi sa znova', async () => {
  let fail = true;
  const calls = [];
  const { s, list } = strip({ skPointsUrl: SK_URL, storage: null, fetchJson: async (url) => { if (url === SK_URL) { calls.push(url); if (fail) throw new Error('503'); return SK_JSON; } return url === NOW_ENDPOINTS.emsc ? EMSC_NEAR : FEEDS[url]; } });
  await s.load();
  assert.deepEqual(kinds(list), ['quake', 'ukraine']);
  fail = false;
  await s.load();
  assert.equal(calls.length, 2);
  assert.deepEqual(kinds(list), ['quake-sk', 'quake', 'ukraine']);
  // bez adresy súboru (starší zapájač) sa otras pri Slovensku nehľadá vôbec
  const plain = strip({ storage: null, fetchJson: async (url) => (url === NOW_ENDPOINTS.emsc ? EMSC_NEAR : FEEDS[url]) });
  await plain.s.load();
  assert.deepEqual(kinds(plain.list), ['quake', 'ukraine']);
});

test('verzia 2: incident UKMTO má čip „hlásená udalosť", licenciu v pätičke a vlastnú akciu', async () => {
  const ran = [];
  const { s, list, pill } = strip({ storage: null, fetchJson: async (url) => (url === NOW_ENDPOINTS.ukmto ? UKMTO_FEED : FEEDS[url]), actions: { ukmto: (focus) => ran.push(focus) } });
  await s.load();
  assert.deepEqual(kinds(list), ['quake', 'ukmto', 'ukraine'], 'útok na loď (72) nad hlásením GŠ (60)');
  const row = list.children.find((li) => li.dataset.nowKind === 'ukmto');
  assert.equal(row.dataset.nowState, 'reported');
  assert.equal(find(row, (n) => n.className === 'oko-now-row-title')[0].textContent, 'Námorný incident: útok · Hormuzský prieliv');
  assert.deepEqual(find(row, (n) => n.className === 'oko-now-chip').map((n) => n.textContent), ['hlásená udalosť']);
  assert.equal(find(row, (n) => n.className === 'oko-now-src')[0].href, 'https://www.ukmto.org/recent-incidents');
  assert.equal(list.children.at(-1).className, 'oko-now-credit');
  assert.match(list.children.at(-1).textContent, /OpenStreetMap.* · .*UKMTO, Open Government Licence v3\.0/);
  pill.listeners.click();
  row.children[0].listeners.click();
  assert.deepEqual(ran, [{ type: 'ukmto', lat: 26.1, lon: 56.55 }]);
  assert.equal(s.items().find((i) => i.kind === 'ukmto').ref, '223-26', 'akcia dostane aj položku (číslo varovania do popisu pinu)');
});

test('NOVÉ: prvá návšteva nemá nové nič; rozbalenie zapíše videné; pri ďalšej návšteve je nové len to, čo pribudlo', async () => {
  const storage = fakeStorage();
  const first = strip({ storage });
  await first.s.load();
  assert.equal(find(first.list, (n) => String(n.className).includes('is-new')).length, 0);
  assert.equal(first.pill.className, 'oko-now-pill');
  assert.equal(first.pill.children[2].textContent, '2', 'odznak = počet položiek');
  assert.equal(storage.getItem(NOW_SEEN_STORAGE_KEY), null, 'bez rozbalenia sa nič nezapíše');
  first.pill.listeners.click();
  const seen = parseSeen(storage.getItem(NOW_SEEN_STORAGE_KEY));
  assert.deepEqual([...seen.keys()].sort(), first.s.items().map((i) => i.id).sort());
  assert.equal(find(first.list, (n) => String(n.className).includes('is-new')).length, 0, 'rozbalenie nič neoznačí spätne');

  // ďalšia návšteva: hlásenie GŠ je to isté, otras pribudol
  const second = strip({ storage: fakeStorage({ [NOW_SEEN_STORAGE_KEY]: serializeSeen(nextSeen(null, [first.s.items().find((i) => i.kind === 'ukraine')], NOW - 5 * H)) }) });
  await second.s.load();
  const fresh = second.list.children.filter((li) => find(li, (n) => n.className === 'oko-now-chip is-new').length);
  assert.deepEqual(fresh.map((li) => li.dataset.nowKind), ['quake']);
  assert.equal(find(fresh[0], (n) => n.className === 'oko-now-chip is-new')[0].textContent, 'NOVÉ');
  assert.equal(second.pill.className, 'oko-now-pill has-new');
  assert.equal(second.pill.children[2].textContent, '1 nová');
  // rozbalenie: odznak na pilulke zmizne (videl ich), čip NOVÉ v riadku v tejto návšteve ostáva
  second.pill.listeners.click();
  assert.equal(second.pill.className, 'oko-now-pill');
  assert.equal(second.pill.children[2].textContent, '2', 'späť celkový počet');
  await second.s.load();
  assert.equal(find(second.list, (n) => n.className === 'oko-now-chip is-new').length, 1);
  assert.equal(second.pill.children[2].textContent, '2');
});

test('NOVÉ: tvary počtu (1 nová, 2 nové, 5 nových); pokazené úložisko pás nezhodí', async () => {
  for (const [n, text] of [[1, '1 nová'], [2, '2 nové'], [5, '5 nových']]) {
    const key = n === 1 ? 'now.badge.new.one' : n <= 4 ? 'now.badge.new.few' : 'now.badge.new.many';
    assert.equal(tr(SK_STRINGS)(key, { n }), text);
    assert.equal(tr(EN_STRINGS)(key, { n }), `${n} new`);
  }
  const broken = { getItem: () => { throw new Error('SecurityError'); }, setItem: () => { throw new Error('QuotaExceeded'); } };
  const { s, list, pill } = strip({ storage: broken });
  await s.load();
  pill.listeners.click();
  assert.equal(s.isOpen(), true);
  assert.equal(find(list, (n) => String(n.className).includes('is-new')).length, 0);
});

test('otvorenie z palety: expand({ focus }) dá fokus na prvý riadok; bez položiek nič neotvorí', async () => {
  const { s, list, doc } = strip({ storage: null });
  s.expand({ focus: true });
  assert.equal(s.isOpen(), false, 'pred načítaním nie je čo otvoriť');
  await s.load();
  s.expand({ focus: true });
  assert.equal(s.isOpen(), true);
  assert.equal(doc.activeElement, list.children[0].children[0]);
  s.collapse();
  s.expand();
  assert.equal(s.isOpen(), true);
});

test('zapojenie verzie 2 v main.js: adresa bodov obcí, akcia UKMTO cez tému, výška otrasu, príkaz palety', () => {
  const main = fs.readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(main, /import skPlacesUrl from '\.\/data\/local_data\/volby\/obce-geo\.json\?url';/);
  assert.match(main, /skPointsUrl: skPlacesUrl,/);
  assert.match(main, /const heightM = \(Number\.isFinite\(focus\.heightKm\) \? focus\.heightKm : 1400\) \* 1000;/);
  // Incident otvorí tému s dejiskom, v ktorom leží, a scéna dostane aj samotný bod (brána, pin, kamera).
  assert.match(main, /ukmto: \(focus, item\) => \{/);
  assert.match(main, /if \(themeMode\.busy\) return;\n\s+const theatreId = theatreForPoint\(focus\?\.lat, focus\?\.lon\) \|\| 'overview';/, 'počas vstupu či návratu témy sa nič nespúšťa; mimo dejísk prehľad regiónu');
  assert.match(main, /return Promise\.resolve\(conflictScenes\.run\('mideast', theatreId\)\)\.then\(\(\) => \{\n\s+if \(!current\(\)\) return;/, 'po Späť sa bod už nenastavuje');
  assert.match(main, /window\.__godsEyeView\.ukmtoIncidents\?\.setEnabled\?\.\(true\);/, 'vypnutý čip incidentov sa pre incident z pásu zapne');
  assert.match(main, /scenes\.focusScenePoint\?\.\(\{ lat: focus\.lat, lon: focus\.lon, label \}\);/);
  assert.match(main, /if \(themeMode\.active === 'mideast'\) \{ void openTheatre\(\)\.catch\(\(\) => \{\}\); return; \}/, 'bežiaca téma si drží snímku, mení sa len dejisko');
  assert.match(main, /void themeMode\.enter\('mideast', \{ run: openTheatre \}\);/);
  assert.match(main, /\.then\(\(\{ createNowStrip, quakeFilterRelax, ukmtoTypeKey \}\) => \{/);
  const action = main.slice(main.indexOf('ukmto: (focus, item) => {'), main.indexOf('window.__godsEyeView.nowStrip = nowStrip;'));
  assert.doesNotMatch(action, /camera\.flyTo/, 'kameru vedie scéna (focusScenePoint), nie akcia — vlastný prelet skryl body za bránou priblíženia');
  const scenes = fs.readFileSync(new URL('./conflictScenes.js', import.meta.url), 'utf8');
  const focusFn = scenes.slice(scenes.indexOf('const focusScenePoint = '), scenes.indexOf('window.__godsEyeView.focusScenePoint = focusScenePoint;'));
  assert.ok(focusFn.length > 200);
  assert.match(focusFn, /!\(activeTheatre \|\| activeChokepoint \|\| activeFrontScene\)\) return false;/, 'bez aktívnej scény nič');
  assert.ok(focusFn.indexOf('revealGate.activate({ lat, lon });') > 0 && focusFn.indexOf('revealGate.activate({ lat, lon });') < focusFn.indexOf('viewer.camera.flyTo('), 'brána sa prestaví na bod skôr, než kamera letí');
  assert.match(focusFn, /setScenePin\(\{ center: \{ lat, lon \} \}, String\(label \|\| ''\)\);/);
  assert.match(scenes, /exitUkraine, leaveScene, focusScenePoint,/);
  assert.match(main, /if \(count && nowStrip\.canShow\(\)\) cmds\.push\(\{ id: 'view:now',/, 'paleta príkaz neponúka, keď pás nevidno');
  assert.match(main, /id: 'view:now', label: t\('now\.title'\), hint: t\('cmd\.now\.hint', \{ n: count \}\)/);
  assert.match(main, /run: \(\) => \{ nowStrip\.expand\(\{ focus: true \}\); \}/);
  const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.match(css, /\.oko-now-item \.oko-now-chip\.is-new \{[^}]*color: var\(--accent\);/, 'NOVÉ má značkovú farbu aj v riadkoch s výstražnými čipmi');
  assert.match(css, /\.oko-now-pill\.has-new \.oko-now-count \{/);
  for (const kind of ['ukmto', 'quake-sk']) assert.ok(css.includes(`.oko-now-item[data-now-kind="${kind}"] .oko-now-chip`), kind);
});

// ── Nálezy nezávislej kontroly 2026-11-27 ──
test('Escape pri pevne umiestnenom páse: offsetParent je v Chrome a Safari null, a pás je predsa vykreslený', async () => {
  const { s, doc, pill, list, root } = strip({ storage: null });
  await s.load();
  root.offsetParent = null; // tak to hlási Chromium a WebKit pre position: fixed
  root.getClientRects = () => [{}]; // vykreslený prvok má aspoň jeden obdĺžnik
  pill.listeners.click();
  let stopped = 0; let prevented = 0;
  const esc = () => ({ key: 'Escape', stopImmediatePropagation: () => { stopped += 1; }, preventDefault: () => { prevented += 1; } });
  doc.fire('keydown', esc());
  assert.equal(list.hidden, true);
  assert.deepEqual([stopped, prevented], [1, 1], 'Escape patrí pásu — nezruší sledovanie letu za ním');
  assert.equal(doc.activeElement, pill, 'fokus sa vráti na pilulku');
  // režim, ktorý pás skryl pri otvorenom zozname (kokpit, čistý pohľad…): Escape sa len potichu zbalí a ide ďalej
  pill.listeners.click();
  root.getClientRects = () => [];
  doc.fire('keydown', esc());
  assert.equal(list.hidden, true);
  assert.deepEqual([stopped, prevented], [1, 1], 'skrytý pás Escape neberie');
});

test('skrytý pás sa neotvorí: žiadny neviditeľný zoznam, žiadny zápis videných; riadok načítavania otvoreniu nebráni', async () => {
  const storage = fakeStorage();
  const { s, list, pill, root } = strip({ storage });
  await s.load();
  root.getClientRects = () => []; // téma na telefóne, uvítanie, výsuv, rám KARTA…
  assert.equal(s.canShow(), false);
  assert.equal(s.expand({ focus: true }), false);
  assert.equal(list.hidden, true, 'zoznam ostal skrytý (jeho :has pravidlo by inak skrylo čip témy)');
  assert.equal(pill.attrs['aria-expanded'], 'false');
  assert.equal(storage.getItem(NOW_SEEN_STORAGE_KEY), null, 'položky sa nezapísali ako videné');
  // zbalenú pilulku skrýva aj riadok načítavania — otvorený zoznam nie, preto sa otvoriť dá
  root.getClientRects = () => (list.hidden ? [] : [{}]);
  assert.equal(s.canShow(), true);
  assert.equal(list.hidden, true, 'skúška nič nenechala otvorené');
  assert.equal(s.expand(), true);
  assert.equal(s.isOpen(), true);
  assert.ok(storage.getItem(NOW_SEEN_STORAGE_KEY));
  // bez položiek sa neotvára nič
  const empty = strip({ storage: null, fetchJson: async () => null });
  await empty.s.load();
  assert.equal(empty.s.canShow(), false);
  assert.equal(empty.s.expand(), false);
});

test('odznak nových: otras ostáva potvrdený aj po zmene id; položka, ktorá pribudne pri otvorenom zozname, je hneď videná', async () => {
  // minulá návšteva videla hlásenie GŠ aj svetový otras
  const first = strip({ storage: null });
  await first.s.load();
  const storage = fakeStorage({ [NOW_SEEN_STORAGE_KEY]: serializeSeen(nextSeen(null, first.s.items(), NOW - 5 * H)) });
  let stage = 'emsc';
  const usgsNear = { id: 'USGS:us7000near', source: 'USGS', sourceId: 'us7000near', mag: 3.5, time: NOW - 2 * H + 3000, lat: 47.76, lon: 18.12, depth: 8, place: '5 km S of Komárno, Slovakia', status: 'reviewed', url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us7000near' };
  const { s, list, pill } = strip({ storage, skPointsUrl: SK_URL, fetchJson: async (url) => {
    if (url === SK_URL) return SK_JSON;
    if (url === NOW_ENDPOINTS.emsc) return EMSC_NEAR;
    if (url === NOW_ENDPOINTS.quakes && stage !== 'emsc') return { ...FEEDS[url], records: [...FEEDS[url].records, usgsNear] };
    if (url === NOW_ENDPOINTS.ukmto && stage === 'ukmto') return UKMTO_FEED;
    return FEEDS[url];
  } });
  await s.load();
  assert.equal(s.items()[0].id, 'quake-sk:EMSC:20261111_0000111');
  assert.equal(pill.children[2].textContent, '1 nová');
  pill.listeners.click(); // videl
  assert.equal(pill.className, 'oko-now-pill');
  pill.listeners.click(); // zbalil
  // o pár minút pribudne riešenie USGS — id položky sa zmení, ale je to ten istý otras
  stage = 'usgs';
  await s.load();
  assert.equal(s.items()[0].id, 'quake-sk:USGS:us7000near');
  assert.equal(pill.className, 'oko-now-pill', 'odznak sa nevrátil');
  assert.equal(pill.children[2].textContent, String(s.items().length));
  // zoznam je otvorený a obnova prinesie incident UKMTO: pilulka nehlási „1 nová" nad zoznamom, v ktorom ho vidno
  pill.listeners.click();
  stage = 'ukmto';
  await s.load();
  assert.ok(kinds(list).includes('ukmto'));
  assert.equal(pill.className, 'oko-now-pill');
  assert.ok(parseSeen(storage.getItem(NOW_SEEN_STORAGE_KEY)).has('ukmto:abc'), 'a je zapísaný ako videný');
  assert.equal(find(list, (n) => n.className === 'oko-now-chip is-new').length >= 1, true, 'čip NOVÉ v riadku ostáva');
});
