// src/data/ukraineMediaAirForceThreat.test.mjs — mapa frontu bez „dron letí okolo obce"
// (2026-12-11). Na scéne Pokrovsk bolo za 24 h 376 udalostí, z toho 163 hlásení hrozby
// Vzdušných síl a obe kartičky pri okraji boli také hlásenia z Charkovskej oblasti; jedno
// („Харківщина: … повз Лиманівку") stálo v Lymane na Donbase. Texty sú z archívu médií
// (D:/OKO/gev-cache/ukraine/events/media, 10. a 11. 12. 2026).
import test from 'node:test';
import assert from 'node:assert/strict';

import { isAirForceThreat, locateUkText, mediaToAlert, mediaToEvent } from './ukraineMedia.js';
import { assembleAlerts, assembleEvents } from './ukraineEventsClient.js';

const T = Date.parse('2026-12-11T10:00:00Z');
let seq = 0;
const kp = (text) => ({ kind: 'text', provider: 'telegram', id: `tg:kpszsu/${104000 + (seq += 1)}`, url: 'https://t.me/kpszsu/1', text, publishedAt: T, channel: 'Повітряні сили ЗСУ', badge: 'official-ua', lang: 'uk' });
const dsns = (text) => ({ kind: 'photo', provider: 'telegram', id: `tg:dsns_telegram/${82000 + (seq += 1)}`, url: 'https://t.me/dsns_telegram/1', text, thumb: 'x.jpg', publishedAt: T, channel: 'ДСНС України', badge: 'official-ua', lang: 'uk' });

test('hlásenie hrozby Vzdušných síl je typ alert bez bodu na mape', () => {
  for (const text of [
    '🏍 Харківщина: реактивний БпЛА повз Лиманівку курсом на північ.',
    '🏍 Реактивні БпЛА над Запоріжжям. Перебувайте в укриттях!',
    '💣 КАБ на Харківщину (Великий Бурлук).',
    '🚀 Харківщина: "Бандероль" на Златопіль',
    '☄️ Загроза застосування балістичного озброєння зі сходу.',
  ]) {
    const item = kp(text);
    assert.equal(isAirForceThreat(item), true, text);
    const ev = mediaToEvent(item);
    assert.equal(ev.type, 'alert', text);
    assert.equal(ev.lat, null, `${text} — bez bodu na mape`);
    assert.equal(ev.place, null, text);
  }
});

test('súhrn zostrelených a správy iných kanálov ostávajú udalosťami s polohou', () => {
  const summary = kp('⚡️ ЗБИТО/ПОДАВЛЕНО 81 ВОРОЖУ ЦІЛЬ У ніч на 10 грудня противник атакував 105 ударними БпЛА');
  assert.equal(isAirForceThreat(summary), false, 'súhrn nie je hrozba');
  assert.notEqual(mediaToEvent(summary).type, 'alert');
  const strike = dsns('Харків: внаслідок атаки БпЛА пошкоджено житловий будинок, є постраждалі');
  assert.equal(isAirForceThreat(strike), false, 'iný kanál nie je poplach Vzdušných síl');
  const ev = mediaToEvent(strike);
  assert.equal(ev.type, 'strike');
  assert.equal(ev.place, 'Kharkiv');
  assert.ok(Number.isFinite(ev.lat));
});

test('okno: hrozby nie sú na mape, ale ostávajú v osi aj vo vrstve POPLACHY', () => {
  const threat = kp('🏍 Реактивні БпЛА над Запоріжжям. Перебувайте в укриттях!');
  const strike = dsns('Харків: внаслідок атаки БпЛА пошкоджено житловий будинок, є постраждалі');
  const payloads = [{ events: [], news: [], media: [threat, strike] }];
  const win = { startMs: T - 3_600_000, endMs: T + 3_600_000 };
  const events = assembleEvents(payloads, win);
  const onMap = events.filter((e) => Number.isFinite(e.lat));
  assert.deepEqual(onMap.map((e) => e.id), [strike.id], 'na mape len skutočná udalosť');
  assert.ok(events.some((e) => e.id === threat.id && e.type === 'alert'), 'hrozba ostáva v časovej osi');
  assert.ok(mediaToAlert(threat), 'vrstva POPLACHY ju naďalej dostane');
  assert.deepEqual(assembleAlerts(payloads, win).map((a) => a.id), [threat.id]);
});

test('odvodené obce nepadnú do mesta, z ktorého meno vzniklo', () => {
  const at = (text) => locateUkText(text)?.name ?? null;
  assert.notEqual(at('Обстріл Лиманівки на Харківщині'), 'Lyman');
  assert.equal(at('Обстріл Лиманівки на Харківщині'), 'Kharkiv Oblast', 'oblasť z nadpisu ostáva ako hrubá poloha');
  assert.equal(at('Приліт у Миколаївці'), null, 'Миколаївка ≠ Mykolaiv');
  assert.equal(at('Обстріл Харківки'), null, 'Харківка ≠ Kharkiv');
  assert.equal(at('Пожежа в Київці'), null, 'Київка ≠ Kyiv');
  assert.equal(at('Обстріл Херсонівки'), null, 'Херсонівка ≠ Kherson');
  assert.equal(at('Обстріл Ізюмівки'), null, 'Ізюмівка ≠ Izium');
  assert.equal(at('🏍 Реактивний БпЛА на Одещині у напрямку Миколаївки'), 'Odesa Oblast');
});

test('pády samotných miest ostávajú (aj mestá, ktoré pokračujú na к/ц)', () => {
  const at = (text) => locateUkText(text)?.name ?? null;
  for (const [text, name] of [
    ['Удар по Лиману', 'Lyman'], ['Обстріл Лимана', 'Lyman'], ['бої біля Лимані', 'Lyman'],
    ['Удар по Миколаєву', 'Mykolaiv'], ['Вибухи в Миколаєві', 'Mykolaiv'],
    ['Атака на Кременчук', 'Kremenchuk'], ['Вибухи в Кременчуці', 'Kremenchuk'], ['Обстріл Кременчука', 'Kremenchuk'],
    ['Вибухи у Вінниці', 'Vinnytsia'], ['Тривога в Чернівцях', 'Chernivtsi'],
    ['Вибухи в Харкові', 'Kharkiv'], ['Удар по Києву', 'Kyiv'], ['Вибухи в Полтаві', 'Poltava'], ['Обстріл Херсона', 'Kherson'], ['Удар по Ізюму', 'Izium'],
  ]) assert.equal(at(text), name, text);
});
