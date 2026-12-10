// src/admin/server/storeWriter.test.mjs — pravidelné zápisy admin databázy mimo hlavného vlákna (2026-12-10).
// CPU profil ostrého servera: bloky 10–60 s v zápise telemetrie a hodinovej údržbe. Testy držia: vlákno
// zapíše to isté čo hlavné vlákno, hlavné vlákno pri tom nestojí, výpadok vlákna vráti zápis do hlavného
// vlákna, rad nerastie donekonečna, pomalé kroky idú do logu a plánovač Štúdia nečíta obrázky.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADMIN_AUTO_CHECKPOINT_PAGES, openAdminStore } from './store.js';
import { ADMIN_WRITER_QUEUE_MAX, openAdminStoreWriter } from './storeWriter.js';
import { createAdminRuntime, localDay } from './runtime.js';

const NOW = Date.UTC(2026, 11, 10, 11, 0);
const HOUR = Math.floor(NOW / 3600_000);

function tempDb(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oko-admin-writer-'));
  t.after(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows: súbor ešte drží vlákno */ } });
  return { dir, file: path.join(dir, 'admin.sqlite') };
}
/** Vlákno-atrapa: skript v dočasnom súbore, ktorý sa správa podľa `body` (ready posiela sám). */
function stubWorker(dir, body) {
  const file = path.join(dir, `stub-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, `import { parentPort } from 'node:worker_threads';\nparentPort.postMessage({ type: 'ready' });\n${body}\n`);
  return new URL(`file:///${file.replaceAll('\\', '/')}`);
}
const batchOf = extra => ({ traffic: [], pageviews: [], visitors: [], errors: [], samples: [], visits: [], cards: [], ...extra });
const trafficRow = (route, n = 1) => ({ hour: HOUR, route, n, e4: 0, e5: 0, blocked: 0, msSum: 5, msMax: 5, bytes: 10 });

test('vlákno zapíše telemetriu, vzorku naživo aj údržbu do tej istej databázy; hlavné spojenie ich hneď vidí', async t => {
  const { file } = tempDb(t);
  const store = openAdminStore(file);
  const writer = openAdminStoreWriter(file, { log: () => {}, warn: () => {} });
  t.after(async () => { await writer.close(); store.close(); });
  assert.equal(writer.active(), false, 'kým vlákno nehlási pripravenosť, zapisuje volajúci sám');
  assert.equal(writer.flush(batchOf({ traffic: [trafficRow('skoro')] })), false);
  await writer.ready;
  assert.equal(writer.active(), true);

  assert.equal(writer.flush(batchOf({ traffic: [trafficRow('flights', 3), trafficRow('ships', 2)],
    pageviews: [{ day: '2026-12-10', dim: 'path', val: '/', n: 4 }] })), true);
  assert.equal(writer.flush(batchOf({ traffic: [trafficRow('flights', 2)] })), true);
  assert.equal(writer.liveSample(NOW, 7), true);
  assert.equal(writer.checkpoint(), true);
  await writer.idle();
  assert.deepEqual(store.trafficByRoute(HOUR - 1).map(r => [r.route, r.n]).sort(), [['flights', 5], ['ships', 2]]);
  assert.deepEqual(store.pageviewDims('2026-12-01').map(r => [r.dim, r.val, r.n]), [['path', '/', 4]]);
  assert.deepEqual(store.liveHistory(NOW - 1000).map(r => [r.at, r.n]), [[NOW, 7]]);

  // Údržba: starú prevádzku (91 dní) zmaže, dnešnú nechá.
  store.flush(batchOf({ traffic: [{ ...trafficRow('stare'), hour: HOUR - 91 * 24 }] }));
  assert.equal(store.trafficByRoute(0).some(r => r.route === 'stare'), true);
  assert.equal(writer.maintenance(localDay(NOW), NOW), true);
  await writer.idle();
  assert.equal(store.trafficByRoute(0).some(r => r.route === 'stare'), false);
  assert.equal(store.trafficByRoute(0).some(r => r.route === 'flights'), true);
  assert.deepEqual(writer.stats(), { queued: 0, dropped: 0 });
});

test('hlavné vlákno nestojí, kým vlákno zapisuje veľkú dávku (synchrónny zápis tej istej dávky ho drží celý čas)', async t => {
  const { file } = tempDb(t);
  const store = openAdminStore(file);
  const writer = openAdminStoreWriter(file, { log: () => {}, warn: () => {} });
  t.after(async () => { await writer.close(); store.close(); });
  await writer.ready;
  const big = tag => batchOf({ visitors: Array.from({ length: 120_000 }, (_, i) => ({ day: '2026-12-10', hash: `${tag}-${i}` })) });

  const syncStart = performance.now();
  store.flush(big('sync'));
  const syncMs = performance.now() - syncStart;

  let maxGap = 0; let last = performance.now();
  const timer = setInterval(() => { const at = performance.now(); maxGap = Math.max(maxGap, at - last); last = at; }, 2);
  const posted = performance.now();
  writer.flush(big('worker'));
  const postMs = performance.now() - posted;
  await writer.idle();
  clearInterval(timer);
  assert.equal(store.visitorsToday('2026-12-10'), 240_000, 'obe dávky sú v databáze');
  // Odovzdanie dávky (kópia 120 000 riadkov) je zlomok zápisu; počas zápisu vo vlákne bežia časovače ďalej.
  assert.ok(postMs < syncMs, `odovzdanie ${postMs.toFixed(0)} ms má byť kratšie než synchrónny zápis ${syncMs.toFixed(0)} ms`);
  assert.ok(maxGap < syncMs, `najdlhšia medzera časovača ${maxGap.toFixed(0)} ms má byť kratšia než synchrónny zápis ${syncMs.toFixed(0)} ms`);
});

test('vlákno, ktoré nenabehne alebo spadne: active() je false, volajúci sa dozvie a zapisuje sám', async t => {
  const { dir } = tempDb(t);
  // Nenabehne: cesta k databáze je priečinok.
  const warnings = [];
  let downs = 0;
  const broken = openAdminStoreWriter(dir, { log: () => {}, warn: line => warnings.push(line), onDown: () => { downs += 1; } });
  await assert.rejects(broken.ready);
  assert.equal(broken.active(), false);
  assert.equal(broken.flush(batchOf({})), false);
  assert.equal(downs, 1);
  assert.match(warnings.join('\n'), /zapisovacie vlákno databázy skončilo .* zapisujem v hlavnom vlákne/);
  await broken.close();

  // Spadne počas behu.
  let crashedDown = 0;
  const crashing = openAdminStoreWriter('nepouzite', { workerUrl: stubWorker(dir, `parentPort.on('message', () => { throw new Error('bum'); });`),
    log: () => {}, warn: () => {}, onDown: () => { crashedDown += 1; } });
  await crashing.ready;
  assert.equal(crashing.flush(batchOf({ traffic: [trafficRow('x')] })), true);
  await crashing.idle();
  assert.equal(crashing.active(), false);
  assert.equal(crashedDown, 1);
  assert.equal(crashing.flush(batchOf({})), false, 'po páde už nič neberie');
  await crashing.close();
});

test('visiace vlákno: rad má strop, ďalšie zápisy sa zahodia a hlási sa to; zatvorenie neohlási výpadok', async t => {
  const { dir } = tempDb(t);
  const lines = [];
  let downs = 0;
  // Vlákno nikdy neodpovie (okrem close).
  const hung = openAdminStoreWriter('nepouzite', { workerUrl: stubWorker(dir, `parentPort.on('message', m => { if (m.method === 'close') parentPort.close(); });`),
    log: line => lines.push(line), warn: line => lines.push(line), onDown: () => { downs += 1; }, maxQueued: 3 });
  await hung.ready;
  for (let i = 0; i < 3; i += 1) assert.equal(hung.flush(batchOf({})), true);
  assert.deepEqual(hung.stats(), { queued: 3, dropped: 0 });
  assert.equal(hung.flush(batchOf({})), true, 'zahodené = vybavené (hlavné vlákno nemá zapisovať do visiacej databázy)');
  assert.equal(hung.liveSample(1, 1), true);
  assert.deepEqual(hung.stats(), { queued: 3, dropped: 2 });
  assert.equal(lines.filter(l => /nestíha \(čaká 3 zápisov\) — zahadzujem flush/.test(l)).length, 1, 'hlási prvé zahodenie, nie každé');
  assert.ok(ADMIN_WRITER_QUEUE_MAX >= 30, 'predvolený strop znesie aspoň pol hodiny minútových zápisov');
  await hung.close();
  assert.equal(downs, 0, 'riadne zatvorenie nie je výpadok');
  assert.equal(hung.active(), false);
});

test('pomalý alebo neúspešný zápis vo vlákne ide do logu aj s krokmi databázy', async t => {
  const { dir } = tempDb(t);
  const logs = []; const warns = [];
  const slow = openAdminStoreWriter('nepouzite', { log: line => logs.push(line), warn: line => warns.push(line), slowMs: 1000,
    workerUrl: stubWorker(dir, `parentPort.on('message', m => {
      if (m.method === 'close') { parentPort.close(); return; }
      if (m.method === 'flush') parentPort.postMessage({ id: m.id, ok: true, ms: 59700, steps: [{ step: 'BEGIN', ms: 4 }, { step: 'COMMIT', ms: 59690 }] });
      else if (m.method === 'maintenance') parentPort.postMessage({ id: m.id, ok: false, ms: 5003, steps: [{ step: 'BEGIN', ms: 5001 }], error: 'database is locked' });
      else parentPort.postMessage({ id: m.id, ok: true, ms: 3, steps: [] });
    });`) });
  await slow.ready;
  slow.flush(batchOf({})); slow.maintenance('2026-12-10', NOW); slow.liveSample(NOW, 1);
  await slow.idle();
  assert.deepEqual(logs, ['[admin] pomalý zápis do databázy vo vlákne (server nestál): flush 59700 ms — BEGIN 4 ms, COMMIT 59690 ms']);
  assert.deepEqual(warns, ['[admin] zápis do databázy vo vlákne zlyhal (maintenance, 5003 ms): database is locked — BEGIN 5001 ms']);
  await slow.close();
});

test('úložisko si pamätá pomalé kroky (BEGIN / zápis / COMMIT, údržba, prenos WAL) a vydá ich raz', t => {
  const { file } = tempDb(t);
  const store = openAdminStore(file, { slowStepMs: 0 }); // prah 0 = každý krok je „pomalý"
  t.after(() => store.close());
  store.takeSlowSteps();
  store.flush(batchOf({ traffic: [trafficRow('flights')] }));
  assert.deepEqual(store.takeSlowSteps().map(s => s.step), ['BEGIN', 'zápis', 'COMMIT']);
  assert.deepEqual(store.takeSlowSteps(), [], 'druhé čítanie je prázdne');
  store.prune(NOW);
  assert.deepEqual(store.takeSlowSteps().map(s => s.step), ['údržba: štatistiky', 'údržba: staré návrhy', 'údržba: štatistiky príspevkov',
    'údržba: obrázky po 90 dňoch', 'údržba: snímky karuselu']);
  store.checkpoint();
  const steps = store.takeSlowSteps();
  assert.deepEqual(steps.map(s => s.step), ['prenos WAL']);
  assert.ok(Number.isInteger(steps[0].ms) && steps[0].ms >= 0);
  // Predvolený prah: rýchle kroky sa nezapisujú.
  const quiet = openAdminStore(':memory:');
  quiet.flush(batchOf({ traffic: [trafficRow('flights')] }));
  assert.deepEqual(quiet.takeSlowSteps(), []);
  quiet.close();
});

test('prenos WAL: hlavné spojenie ho vie vypnúť a zapnúť, vlákno (iné spojenie) prenáša za neho', async t => {
  const { file } = tempDb(t);
  const store = openAdminStore(file);
  const writer = openAdminStoreWriter(file, { log: () => {}, warn: () => {} });
  t.after(async () => { await writer.close(); store.close(); });
  await writer.ready;
  const walSize = () => { try { return readFileSync(`${file}-wal`).length; } catch { return 0; } };
  store.setAutoCheckpoint(0);
  // ~3 000 strán zápisov z hlavného spojenia: bez automatického prenosu WAL rastie ďaleko za 1 000 strán.
  for (let i = 0; i < 6; i += 1) {
    store.flush(batchOf({ visitors: Array.from({ length: 20_000 }, (_, k) => ({ day: `2026-12-0${i + 1}`, hash: `h-${i}-${k}-${'x'.repeat(40)}` })) }));
  }
  const grown = walSize();
  assert.ok(grown > ADMIN_AUTO_CHECKPOINT_PAGES * 4096 * 1.5, `WAL bez prenosu rastie (${grown} bajtov)`);
  // Vlákno prenesie; ďalší zápis hlavného spojenia potom začne WAL od začiatku a súbor už nerastie.
  writer.checkpoint();
  await writer.idle();
  store.flush(batchOf({ traffic: [trafficRow('po-prenose')] }));
  store.flush(batchOf({ traffic: [trafficRow('po-prenose-2')] }));
  assert.equal(walSize(), grown, 'WAL po prenose nerastie — zápisy idú od začiatku súboru');
  assert.equal(store.visitorsToday('2026-12-03'), 20_000, 'dáta po prenose sedia');
  store.setAutoCheckpoint(ADMIN_AUTO_CHECKPOINT_PAGES);
  // Nečíselná hodnota sa do príkazu nedostane (berie sa ako 0) — tabuľky ostávajú.
  store.setAutoCheckpoint('1; DROP TABLE traffic');
  assert.equal(store.trafficByRoute(0).some(r => r.route === 'po-prenose'), true);
  store.setAutoCheckpoint(ADMIN_AUTO_CHECKPOINT_PAGES);
});

test('plánovač Štúdia nečíta obrázky: všetky jeho dotazy idú z indexu studio_drafts_meta', t => {
  const { file } = tempDb(t);
  const store = openAdminStore(file);
  t.after(() => store.close());
  const plans = store.schedulerQueryPlans();
  assert.deepEqual(Object.keys(plans).sort(), ['studioCounts', 'studioDue', 'studioExpiredVideos', 'studioPublishedSince',
    'studioPublishedSinceOrigin', 'studioQueuedVideos', 'studioRetryDue']);
  for (const [name, plan] of Object.entries(plans)) {
    assert.match(plan, /USING COVERING INDEX studio_drafts_meta/, `${name}: ${plan}`);
    assert.doesNotMatch(plan, /(SCAN|SEARCH) studio_drafts(?! USING COVERING INDEX)/, `${name} siaha do tabuľky: ${plan}`);
  }
  // Správanie sa nezmenilo: tie isté výsledky ako pred indexom.
  const image = Buffer.alloc(300_000, 7);
  const draft = (id, extra = {}) => ({ id, template: 'ua-media', eventKey: `k-${id}`, origin: 'auto', title: id, text: 't', card: {}, image, createdAt: NOW, ...extra });
  for (const id of ['a', 'b', 'c', 'd', 'e']) assert.equal(store.studioInsert(draft(id, { createdAt: NOW - (id === 'e' ? 40 : 1) * 86400_000 })), true);
  store.studioUpdate('a', { status: 'approved', scheduledAt: NOW - 1000, scheduledTargets: ['fb'] }, NOW);
  store.studioUpdate('b', { status: 'failed', retryAt: NOW - 500 }, NOW);
  store.studioUpdate('c', { status: 'published', publishedAt: NOW - 3600_000, videoStatus: 'queued' }, NOW);
  store.studioUpdate('d', { videoStatus: 'rendering', video: 'd.mp4' }, NOW);
  store.studioUpdate('e', { video: 'e.mp4' }, NOW);
  assert.deepEqual(store.studioDue(NOW), ['a']);
  assert.deepEqual(store.studioRetryDue(NOW), ['b']);
  assert.deepEqual(store.studioQueuedVideos(), ['c', 'd']);
  assert.deepEqual(store.studioExpiredVideos(NOW).map(r => [r.id, r.video]), [['e', 'e.mp4']]);
  assert.equal(store.studioPublishedSince(NOW - 86400_000), 1);
  assert.equal(store.studioPublishedSince(NOW - 86400_000, 'auto'), 1);
  assert.equal(store.studioPublishedSince(NOW - 86400_000, 'manual'), 0);
  assert.deepEqual(store.studioCounts(), { draft: 2, approved: 1, failed: 1, scheduled: 1, rendering: 2 });
});

test('runtime: minútový takt odovzdá zápisy vláknu; bez vlákna alebo po jeho výpadku zapisuje sám', t => {
  const store = openAdminStore(':memory:');
  const clock = { time: NOW };
  const calls = [];
  let alive = true;
  const writer = {
    active: () => alive,
    flush: batch => { calls.push(['flush', batch.traffic.map(r => r.route)]); return true; },
    maintenance: (day, time) => { calls.push(['maintenance', day, time]); return true; },
    liveSample: (at, n) => { calls.push(['liveSample', at, n]); return true; },
    checkpoint: () => { calls.push(['checkpoint']); return true; },
  };
  const runtime = createAdminRuntime({ store, writer, now: () => clock.time, timers: false });
  t.after(() => { runtime.stop(); store.close(); });
  const request = route => runtime.middleware({ url: route, method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    { statusCode: 200, once: (event, fn) => { if (event === 'finish') fn(); }, getHeader: () => 0, setHeader: () => {}, end: () => {} }, () => {});
  request('/api/flights');

  runtime.tick();
  assert.deepEqual(calls.map(c => c[0]), ['flush', 'maintenance', 'liveSample', 'checkpoint']);
  assert.deepEqual(calls[1], ['maintenance', localDay(NOW), NOW]);
  assert.deepEqual(store.trafficByRoute(0), [], 'hlavné vlákno do databázy nepísalo');
  assert.deepEqual(store.liveHistory(0), []);

  // Prázdna dávka sa vláknu neposiela; údržba len raz za hodinu.
  calls.length = 0;
  clock.time += 60_000;
  runtime.tick();
  assert.deepEqual(calls.map(c => c[0]), ['liveSample', 'checkpoint']);

  // Výpadok vlákna: ten istý takt zapíše všetko v hlavnom vlákne.
  alive = false;
  calls.length = 0;
  request('/api/flights');
  clock.time += 60_000;
  runtime.tick();
  assert.deepEqual(calls, []);
  assert.equal(store.trafficByRoute(0).length, 1);
  assert.equal(store.liveHistory(0).length, 1);

  // runtime.flush() ostáva synchrónne aj s vláknom — admin po ňom hneď číta.
  alive = true;
  request('/api/flights');
  runtime.flush();
  assert.deepEqual(calls, []);
  assert.equal(store.trafficByRoute(0)[0].n, 2);
});

test('runtime: synchrónny zápis, ktorý zlyhá na zamknutej databáze, dávku nezahodí — odovzdá ju vláknu', t => {
  const real = openAdminStore(':memory:');
  const handed = [];
  const store = Object.create(real, { flush: { value: () => { throw new Error('database is locked'); } } });
  const writer = { active: () => true, flush: batch => { handed.push(batch); return true; }, maintenance: () => true, liveSample: () => true, checkpoint: () => true };
  const runtime = createAdminRuntime({ store, writer, now: () => NOW, timers: false });
  t.after(() => { real.close(); });
  runtime.middleware({ url: '/api/flights', method: 'GET', headers: {}, socket: { remoteAddress: '127.0.0.1' } },
    { statusCode: 200, once: (event, fn) => { if (event === 'finish') fn(); }, getHeader: () => 0, setHeader: () => {}, end: () => {} }, () => {});
  runtime.flush();
  assert.equal(handed.length, 1);
  assert.equal(handed[0].traffic.length, 1);
});

test('zapojenie v serveri: vlákno nad tou istou databázou, hlavné spojenie neprenáša WAL, kým vlákno beží', () => {
  const src = readFileSync(new URL('./plugin.js', import.meta.url), 'utf8');
  assert.match(src, /const writer = openAdminStoreWriter\(dbFile, \{/);
  assert.match(src, /onDown: \(\) => \{ try \{ store\.setAutoCheckpoint\(ADMIN_AUTO_CHECKPOINT_PAGES\); \}/);
  assert.match(src, /writer\.ready\.then\(\(\) => \{\s+if \(!writer\.active\(\)\) return;\s+try \{ store\.setAutoCheckpoint\(0\); \}/);
  assert.match(src, /console\.info\('\[admin\] zápisy databázy bežia vo vedľajšom vlákne/, 'kladný signál v logu po vydaní');
  assert.match(src, /createAdminRuntime\(\{ store, writer, /);
  assert.match(src, /runtime\.stop\(\);\s+void runtime\.writer\?\.close\(\);[^\n]*\n\s+runtime\.store\.close\(\);/);
  const runtimeSrc = readFileSync(new URL('./runtime.js', import.meta.url), 'utf8');
  assert.match(runtimeSrc, /flushTimer = setInterval\(tick, FLUSH_MS\);/);
});
