// src/runtimeProfile.test.mjs — CPU profil bežiaceho servera na požiadanie (2026-12-09).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  RUNTIME_PROFILE_DIR,
  bundleModuleIndex,
  formatBlockSummary,
  frameLabel,
  isOwnCodeFrame,
  isRuntimeProfileStop,
  moduleAtLine,
  parseRuntimeProfileHours,
  profileClockOffsetUs,
  runtimeProfileFileName,
  runtimeProfileFlagPath,
  runtimeProfilePlugin,
  summarizeProfileSpan,
} from '../scripts/lib/runtimeProfile.mjs';

const BUNDLE = 'file:///C:/AI/OKO/oko-api/releases/x/node_modules/.vite-temp/vite.config.js.timestamp-1-ab.mjs';
const BUNDLE_SOURCE = [
  '// vite.config.js',       // 0
  'import x from "vite";',   // 1
  '// src/data/firms.js',    // 2
  'function saveFirms() {}', // 3
  '// scripts/lib/a.mjs',    // 4
  'function a() {}',         // 5
].join('\n');

test('hodiny zo značky: predvolene 6, desatinná čiarka, strop 24 h, spodok 15 min', () => {
  assert.equal(parseRuntimeProfileHours(''), 6);
  assert.equal(parseRuntimeProfileHours('nič'), 6);
  assert.equal(parseRuntimeProfileHours('3'), 3);
  assert.equal(parseRuntimeProfileHours('0,5\n'), 0.5);
  assert.equal(parseRuntimeProfileHours('100'), 24);
  assert.equal(parseRuntimeProfileHours('0.1'), 0.25);
  assert.equal(parseRuntimeProfileHours('0'), 6);
  assert.equal(isRuntimeProfileStop('stop\n'), true);
  assert.equal(isRuntimeProfileStop(' STOP teraz'), true);
  assert.equal(isRuntimeProfileStop('12'), false);
  assert.equal(isRuntimeProfileStop(''), false);
  assert.equal(isRuntimeProfileStop('nestopuj'), false);
});

test('značka je pre konkrétny port a súbor nesie čas', () => {
  assert.equal(runtimeProfileFlagPath('R', 4175), path.join('R', '.gev-cache/profile-runtime-4175'));
  assert.equal(runtimeProfileFileName(new Date(2026, 11, 9, 5, 40, 3)), 'runtime-20261209-054003.cpuprofile');
  assert.equal(runtimeProfileFileName(new Date(2026, 11, 9, 5, 40, 3), 'config-bundle.mjs'), 'runtime-20261209-054003.config-bundle.mjs');
});

test('zväzok konfigurácie: riadok → zdrojový modul podľa komentárov esbuildu', () => {
  const index = bundleModuleIndex(BUNDLE_SOURCE);
  assert.deepEqual(index.map((e) => e.module), ['vite.config.js', 'src/data/firms.js', 'scripts/lib/a.mjs']);
  assert.equal(moduleAtLine(index, 1), 'vite.config.js');
  assert.equal(moduleAtLine(index, 3), 'src/data/firms.js');
  assert.equal(moduleAtLine(index, 99), 'scripts/lib/a.mjs');
  assert.equal(moduleAtLine([], 3), null);
});

test('popis rámca: natívne, Node, knižnica, zväzok s indexom aj bez', () => {
  const index = bundleModuleIndex(BUNDLE_SOURCE);
  assert.equal(frameLabel({ functionName: '(program)', url: '' }), '(program)');
  assert.equal(frameLabel({ functionName: 'readFileSync', url: 'node:fs', lineNumber: 440 }), 'readFileSync (node:fs)');
  assert.equal(frameLabel({ functionName: 'parse', url: 'file:///C:/x/node_modules/fast-xml-parser/src/p.js', lineNumber: 9 }), 'parse (node_modules/fast-xml-parser/src/p.js:10)');
  assert.equal(frameLabel({ functionName: 'saveFirms', url: BUNDLE, lineNumber: 3 }, index), 'saveFirms (src/data/firms.js)');
  assert.equal(frameLabel({ functionName: '', url: BUNDLE, lineNumber: 3 }), '(anonym) (vite.config:4)');
  assert.equal(frameLabel({ functionName: 'run', url: 'file:///C:/AI/OKO/oko-api/releases/x/src/data/flightHistoryWorker.js', lineNumber: 0 }), 'run (src/data/flightHistoryWorker.js:1)');
});

test('náš kód = zväzok konfigurácie, src/ a scripts/; nie Node ani knižnice', () => {
  assert.equal(isOwnCodeFrame({ url: BUNDLE }), true);
  assert.equal(isOwnCodeFrame({ url: 'file:///C:/r/src/data/a.js' }), true);
  assert.equal(isOwnCodeFrame({ url: 'node:fs' }), false);
  assert.equal(isOwnCodeFrame({ url: 'file:///C:/r/node_modules/ws/lib/x.js' }), false);
  assert.equal(isOwnCodeFrame({ url: '' }), false);
});

test('rovnaké hodiny → posun 0; iné hodiny → posun od času pred štartom', () => {
  assert.equal(profileClockOffsetUs({ startTime: 1_000_500 }, 1_000_000, 1_002_000), 0);
  assert.equal(profileClockOffsetUs({ startTime: 50_000_000_000 }, 1_000_000, 1_002_000), 50_000_000_000 - 1_000_000);
  assert.equal(profileClockOffsetUs({}, 1, 2), 0);
});

// Profil: root → saveFirms (zväzok, src/data/firms.js) → writeFileSync (node:fs);
//         root → (program). Vzorky každých 100 ms od 0.
function sampleProfile() {
  return {
    startTime: 1_000_000,
    endTime: 3_000_000,
    nodes: [
      { id: 1, callFrame: { functionName: '(root)', url: '' }, children: [2, 4] },
      { id: 2, callFrame: { functionName: 'saveFirms', url: BUNDLE, lineNumber: 3, scriptId: '77' }, children: [3] },
      { id: 3, callFrame: { functionName: 'writeFileSync', url: 'node:fs', lineNumber: 1 }, children: [] },
      { id: 4, callFrame: { functionName: '(program)', url: '' }, children: [] },
    ],
    // 0–0,9 s program, 1,0–1,9 s writeFileSync pod saveFirms (blok), potom program
    samples: [...Array(10).fill(4), ...Array(10).fill(3), ...Array(5).fill(4)],
    timeDeltas: Array(25).fill(100_000),
  };
}

test('súhrn úseku: čo bežalo a ktorá naša funkcia to volala', () => {
  const index = bundleModuleIndex(BUNDLE_SOURCE);
  const s = summarizeProfileSpan(sampleProfile(), 1_000_000 + 1_050_000, 1_000_000 + 2_050_000, { moduleIndex: index });
  assert.equal(s.samples, 10);
  assert.deepEqual(s.self, [{ label: 'writeFileSync (node:fs)', share: 1 }]);
  assert.deepEqual(s.own, [{ label: 'saveFirms (src/data/firms.js)', share: 1 }]);
  const line = formatBlockSummary({ lagMs: 1000.4, at: new Date(2026, 11, 9, 5, 40, 25), summary: s });
  assert.match(line, /^\[runtime-profile\] blok 1000 ms o 5:40:25 \(10 vzoriek\) · beží: 100 % writeFileSync \(node:fs\) · náš kód: 100 % saveFirms \(src\/data\/firms\.js\)$/);
  const outside = summarizeProfileSpan(sampleProfile(), 0, 1_500_000);
  assert.deepEqual(outside.own, [{ label: '(mimo nášho kódu)', share: 1 }]);
});

// ---- plugin s náhradami časovačov, súborov a profilera ----

function harness({ port = 4175, startCosts = [] } = {}) {
  const files = new Map();
  const logs = [];
  const intervals = [];
  const timeouts = [];
  let hr = 10_000_000; // µs
  const calls = { start: 0, stop: 0, close: 0, source: 0 };
  const profiler = {
    // Štart profilera môže trvať (prechod haldy) — náhrada posunie hodiny o zadané ms.
    start: async () => { hr += (startCosts[calls.start] || 0) * 1000; calls.start += 1; },
    stop: async () => { calls.stop += 1; return { ...sampleProfile(), startTime: 0 }; },
    scriptSource: async () => { calls.source += 1; return BUNDLE_SOURCE; },
    close: () => { calls.close += 1; },
  };
  const fsApi = {
    readFile: async (p) => { if (!files.has(p)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return files.get(p); },
    unlink: async (p) => { if (!files.delete(p)) throw new Error('ENOENT'); },
    mkdir: async () => {},
    writeFile: async (p, data) => { files.set(p, data); },
  };
  let closeHandler = null;
  const server = {
    httpServer: {
      address: () => ({ port }),
      once: (event, fn) => { if (event === 'close') closeHandler = fn; },
    },
  };
  const plugin = runtimeProfilePlugin({
    root: 'R',
    log: (l) => logs.push(l),
    clock: () => new Date(2026, 11, 9, 5, 40, 25),
    hrUs: () => hr,
    fsApi,
    createProfiler: async () => profiler,
    setIntervalFn: (fn, ms) => { const h = { fn, ms, on: true }; intervals.push(h); return h; },
    clearIntervalFn: (h) => { if (h) h.on = false; },
    setTimeoutFn: (fn, ms) => { const h = { fn, ms, on: true }; timeouts.push(h); return h; },
    clearTimeoutFn: (h) => { if (h) h.on = false; },
  });
  plugin.configureServer(server);
  const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r)); };
  return {
    files, logs, calls, intervals, timeouts, flush,
    advance: (ms) => { hr += ms * 1000; },
    poll: async () => { intervals[0].fn(); await flush(); },
    tick: () => { const t = intervals.filter((h) => h.on && h.ms === 500).at(-1); t.fn(); },
    // Časovače okna: 'max' = strop 2 h (výmena aj bez bloku), 'swap' = výmena naplánovaná po bloku.
    pending: (kind) => timeouts.filter((h) => h.on && (kind === 'max' ? h.ms === 7_200_000 : h.ms !== 7_200_000)),
    endWindow: async (kind = 'max') => {
      const t = timeouts.filter((h) => h.on && (kind === 'max' ? h.ms === 7_200_000 : h.ms !== 7_200_000)).at(-1);
      assert.ok(t, `časovač ${kind} existuje`);
      t.on = false;
      t.fn();
      await flush();
    },
    close: async () => { closeHandler?.(); await flush(); },
  };
}

test('bez značky nič nenahráva; značka iného portu sa ignoruje', async () => {
  const h = harness();
  h.files.set(path.join('R', '.gev-cache/profile-runtime-4173'), '2');
  await h.poll();
  assert.equal(h.calls.start, 0);
  assert.equal(h.files.size, 1, 'cudzia značka ostáva pre svoj server');
});

test('so značkou: zmaže ju, nahráva, okno vymení až po bloku, blok zhrnie do logu a okno uloží', async () => {
  const h = harness();
  const flag = path.join('R', '.gev-cache/profile-runtime-4175');
  h.files.set(flag, '1');
  await h.poll();
  assert.equal(h.files.has(flag), false, 'značka je zmazaná');
  assert.equal(h.calls.start, 1);
  assert.ok(h.logs.some((l) => l.includes('nahrávam CPU profil 1 h')));

  // Blok 3 s: hodiny profilu = process.hrtime; profil začína v čase 0 → úsek ležia vo vzorkách 1–2 s.
  h.advance(500);
  h.tick(); // bez bloku
  assert.equal(h.pending('swap').length, 0, 'bez bloku sa výmena okna neplánuje');
  h.advance(3500);
  h.tick(); // blok 3000 ms
  // Okno má 4 s → výmena až po najkratšom odstupe 15 min (štart profilera zdrží ostrý server 2–4 s).
  assert.deepEqual(h.pending('swap').map((t) => t.ms), [900_000 - 4000]);
  h.advance(500);
  h.tick();
  h.advance(3100);
  h.tick(); // druhý blok zhluku (2 600 ms) výmenu neposúva ani nezdvojuje
  assert.equal(h.pending('swap').length, 1);
  await h.endWindow('swap');
  assert.equal(h.pending('swap').length, 0);
  assert.equal(h.pending('max').length, 1, 'starý strop okna je zrušený, nové okno má vlastný');
  assert.equal(h.logs.filter((l) => /\] blok \d+ ms o /.test(l)).length, 2, 'oba bloky zhluku sú v jednom okne');
  const summary = h.logs.find((l) => l.startsWith('[runtime-profile] blok 3000 ms'));
  assert.ok(summary, h.logs.join('\n'));
  assert.equal(h.calls.source, 1, 'zväzok konfigurácie sa vypýta raz');
  const saved = [...h.files.keys()].filter((k) => k.endsWith('.cpuprofile'));
  assert.deepEqual(saved, [path.join('R', RUNTIME_PROFILE_DIR, 'runtime-20261209-054025.cpuprofile')]);
  assert.ok([...h.files.keys()].some((k) => k.endsWith('.config-bundle.mjs')));
  assert.equal(h.calls.start, 2, 'pokračuje ďalším oknom');

  // Okno bez bloku sa po strope 2 h vymení, ale neukladá.
  h.files.clear();
  h.advance(500);
  h.tick();
  await h.endWindow('max');
  assert.equal([...h.files.keys()].filter((k) => k.endsWith('.cpuprofile')).length, 0);
  assert.equal(h.calls.start, 3);

  // Po uplynutí času si koniec všimne tik: posledné okno zavrie a profiler odpojí.
  h.advance(500);
  h.tick();
  h.advance(3600 * 1000);
  h.tick();
  await h.flush();
  assert.equal(h.calls.close, 1);
  assert.ok(h.logs.some((l) => l.includes('koniec (uplynul čas)')));
  assert.equal(h.pending('max').length + h.pending('swap').length, 0, 'žiadny časovač okna nezostal');
});

test('blok v okne staršom ako 15 min: výmena už po 30 s doznenia', async () => {
  const h = harness();
  h.files.set(path.join('R', '.gev-cache/profile-runtime-4175'), '6');
  await h.poll();
  for (let i = 0; i < 4; i += 1) { h.advance(500); h.tick(); }
  h.advance(20 * 60_000); // v teste prejde čas naraz — tento tik je sám „blokom"
  h.tick();
  assert.deepEqual(h.pending('swap').map((t) => t.ms), [30_000]);
});

test('zdržanie pri výmene okna profilera sa od bloku odpočíta', async () => {
  const h = harness({ startCosts: [0, 2600, 2600] });
  h.files.set(path.join('R', '.gev-cache/profile-runtime-4175'), '2');
  await h.poll();
  await h.endWindow('max'); // stop + štart ďalšieho okna trvá 2,6 s
  h.advance(100);
  h.tick(); // 2 200 ms nad plán, z toho 2 600 ms profiler → nie je blok servera
  assert.ok(h.logs.some((l) => l.includes('spôsobila výmena okna profilera (2600 ms)')), h.logs.join('\n'));
  assert.equal(h.pending('swap').length, 0, 'vlastné zdržanie výmenu okna nespúšťa');
  await h.endWindow('max');
  assert.equal(h.logs.filter((l) => /\] blok \d+ ms o /.test(l)).length, 0);

  // Výmena okna 2,6 s a hneď po nej skutočný blok 3 s v tom istom úseku → blok 2 500 ms (bez profilera).
  h.advance(3000);
  h.tick();
  await h.endWindow('swap');
  assert.ok(h.logs.some((l) => l.startsWith('[runtime-profile] blok 2500 ms o')), h.logs.join('\n'));
});

test('značka stop beh ukončí; nová značka počas behu ho len predĺži', async () => {
  const h = harness();
  const flag = path.join('R', '.gev-cache/profile-runtime-4175');
  h.files.set(flag, '1');
  await h.poll();
  h.files.set(flag, '3');
  await h.poll();
  assert.equal(h.calls.start, 1, 'druhý beh sa nezačal');
  assert.ok(h.logs.some((l) => l.includes('beh predĺžený na 3 h')));
  h.files.set(flag, 'stop');
  await h.poll();
  assert.equal(h.files.has(flag), false);
  assert.equal(h.calls.close, 1);
  assert.ok(h.logs.some((l) => l.includes('koniec (na pokyn)')));
  // značka stop bez bežiaceho behu sa len zmaže
  h.files.set(flag, 'stop');
  await h.poll();
  assert.equal(h.files.has(flag), false);
  assert.equal(h.calls.start, 1);
});

test('zatvorenie servera beh ukončí', async () => {
  const h = harness();
  h.files.set(path.join('R', '.gev-cache/profile-runtime-4175'), '');
  await h.poll();
  await h.close();
  assert.equal(h.calls.close, 1);
  assert.ok(h.logs.some((l) => l.includes('koniec (server zatvorený)')));
  assert.equal(h.intervals.every((i) => !i.on), true, 'žiadny časovač nebeží');
});

test('vite.config.js plugin zapája', () => {
  const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.match(vite, /import \{ runtimeProfilePlugin \} from '\.\/scripts\/lib\/runtimeProfile\.mjs';/);
  assert.match(vite, /runtimeProfilePlugin\(\{ root: __dirname \}\),/);
});
