// src/data/aisStatePersist.test.mjs — stav AIS prežije reštart servera
// (2026-10-10: po každom vydaní oko-api mali lode prázdny cieľ aj stopu).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fsp } from 'node:fs';
import { AIS_STATE_STATIC_MAX_AGE_MS, readAisStateFile, restoreAisState, serializeAisState, writeAisStateFile } from './aisStatePersist.js';

function ring(points, cap = 4) {
  const track = { lats: new Float32Array(cap), lons: new Float32Array(cap), times: new Uint32Array(cap), head: 0, len: 0 };
  for (const [lat, lon, t] of points) {
    track.lats[track.head] = lat; track.lons[track.head] = lon; track.times[track.head] = t;
    track.head = (track.head + 1) % cap; track.len = Math.min(track.len + 1, cap);
  }
  return track;
}

test('snímka a obnova: ciele, polohy a stopa v chronologickom poradí aj po pretočení ringu', async () => {
  const now = Date.parse('2026-10-10T20:00:00Z');
  const nowSec = now / 1000;
  const vessels = new Map([
    ['244770393', { mmsi: '244770393', name: 'FWN SUN', lat: 50.9, lon: 1.48, _updatedAt: now - 60_000 }],
    ['111111111', { mmsi: '111111111', name: 'STARÁ', lat: 1, lon: 1, _updatedAt: now - 3 * 3600_000 }],
  ]);
  const statics = new Map([
    ['244770393', { destination: 'NLRTM', lengthM: 123, _savedAt: now - 3600_000 }],
    ['222222222', { destination: 'STARÁ', _savedAt: now - AIS_STATE_STATIC_MAX_AGE_MS - 1 }],
  ]);
  // 5 bodov do ringu s kapacitou 4 → prvý vypadne, poradie ostáva chronologické.
  const tracks = new Map([['244770393', ring([[50, 1, nowSec - 500], [50.1, 1.1, nowSec - 400], [50.2, 1.2, nowSec - 300], [50.3, 1.3, nowSec - 200], [50.4, 1.4, nowSec - 100]])]]);
  const snap = serializeAisState({ vessels, statics, tracks, nowMs: now });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'oko-ais-state-'));
  try {
    const file = path.join(dir, 'state.json.gz');
    assert.ok(await writeAisStateFile(file, snap) > 0);
    const back = await readAisStateFile(file);
    const restored = restoreAisState(back, { nowMs: now + 5 * 60_000, vesselMaxAgeMs: 30 * 60_000 });
    assert.deepEqual(restored.vessels.map((v) => v.mmsi), ['244770393'], 'poloha staršia ako okno AIS sa zahodí');
    assert.deepEqual(restored.statics.map(([m, d]) => [m, d.destination]), [['244770393', 'NLRTM']], 'statika staršia ako 7 dní preč');
    const [[mmsi, pts]] = restored.tracks;
    assert.equal(mmsi, '244770393');
    assert.deepEqual(pts.map((p) => p.t), [nowSec - 400, nowSec - 300, nowSec - 200, nowSec - 100]);
    assert.equal(pts[0].lat, 50.1);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('obnova: chýbajúci alebo cudzí súbor = prázdny stav, stopa staršia ako 24 h preč', async () => {
  assert.equal(await readAisStateFile(path.join(os.tmpdir(), 'oko-neexistuje', 'x.json.gz')), null);
  assert.deepEqual(restoreAisState(null, { vesselMaxAgeMs: 1 }), { vessels: [], statics: [], tracks: [] });
  assert.deepEqual(restoreAisState({ version: 99 }, { vesselMaxAgeMs: 1 }), { vessels: [], statics: [], tracks: [] });
  const now = Date.parse('2026-10-10T20:00:00Z');
  const old = restoreAisState({ version: 1, vessels: [], statics: [], tracks: [['1', [50, 1, now / 1000 - 25 * 3600, 50, 1, now / 1000 - 60]]] }, { nowMs: now, vesselMaxAgeMs: 1 });
  assert.equal(old.tracks[0][1].length, 1, 'len bod z posledných 24 h');
});

test('JSON po častiach = JSON.stringify (zápis stavu neblokuje vlákno, 2026-10-11)', async () => {
  const { stringifyAisStateChunked } = await import('./aisStatePersist.js');
  const snapshot = { version: 1, savedAt: 5, vessels: Array.from({ length: 25 }, (_, i) => ({ mmsi: String(i), lat: i / 3, name: 'A"B' })), statics: [], tracks: [['1', [1, 2, 3]]] };
  let yields = 0;
  const out = await stringifyAisStateChunked(snapshot, { chunk: 10, now: () => 0, yieldFn: async () => { yields += 1; } });
  assert.equal(out, JSON.stringify(snapshot));
  assert.equal(yields, 3 + 4, '3 kusy poľa lodí + 4 ostatné kľúče');
});

// ---- 2026-12-10: CPU profil ostrého servera — zápis stavu blokoval vlákno ~3 s každé 3 minúty ----

function liveState(now) {
  const nowSec = now / 1000;
  return {
    nowMs: now,
    vessels: new Map(Array.from({ length: 40 }, (_, i) => [String(200000000 + i), { mmsi: String(200000000 + i), name: `LOĎ "${i}"`, lat: 48 + i / 100, lon: 17 + i / 100, _updatedAt: now - i * 1000 }])),
    statics: new Map([
      ['200000001', { destination: 'SKBTS', lengthM: 110, _savedAt: now - 3600_000 }],
      ['200000002', { destination: 'ATVIE' }], // bez času uloženia → dostane čas snímky
    ]),
    tracks: new Map([
      ['200000001', ring([[48, 17, nowSec - 500], [48.1, 17.1, nowSec - 400], [48.2, 17.2, nowSec - 300], [48.3, 17.3, nowSec - 200], [48.4, 17.4, nowSec - 100]])],
      ['200000002', ring([])], // prázdna stopa sa do snímky nedostane
      ['200000003', ring([[47.123456789, 18.987654321, nowSec - 50]])],
    ]),
  };
}

test('kúsok JSON končí po časovom limite, nie až po počte položiek (stopa môže mať tisíce čísel)', async () => {
  const { aisStateJsonPieces } = await import('./aisStatePersist.js');
  const snapshot = { version: 1, savedAt: 5, vessels: [], statics: [], tracks: Array.from({ length: 30 }, (_, i) => [String(i), [1, 2, 3]]) };
  let clock = 0;
  const pieces = [];
  // Každá položka „trvá" 5 ms (hodiny sa pýtajú raz na položku), limit kúska je 12 ms, strop 2 000 položiek.
  for await (const piece of aisStateJsonPieces(snapshot, { sliceMs: 12, now: () => { clock += 5; return clock; } })) pieces.push(piece);
  assert.equal(pieces.join(''), JSON.stringify(snapshot));
  const trackPieces = pieces.filter((p) => p.includes('["'));
  assert.ok(trackPieces.length >= 8, `stopy rozdelené na ${trackPieces.length} kúskov`);
  for (const p of trackPieces) assert.ok((p.match(/\["\d+",\[1,2,3\]\]/g) || []).length <= 4, 'v kúsku najviac 4 stopy');
});

test('prázdna snímka, prázdne polia a strop počtu položiek: stále presne JSON.stringify', async () => {
  const { aisStateJsonPieces, stringifyAisStateChunked } = await import('./aisStatePersist.js');
  assert.equal(await stringifyAisStateChunked({}, { yieldFn: async () => {} }), '{}');
  const snapshot = { version: 1, vessels: [], tracks: [null, 1, 'a"b', { x: [] }], note: undefined };
  assert.equal(await stringifyAisStateChunked(snapshot, { yieldFn: async () => {} }), JSON.stringify(snapshot));
  const many = { rows: Array.from({ length: 25 }, (_, i) => i) };
  const pieces = [];
  for await (const piece of aisStateJsonPieces(many, { chunk: 10, now: () => 0 })) pieces.push(piece);
  assert.equal(pieces.length, 3, 'strop 10 položiek → 3 kúsky');
  assert.equal(pieces.join(''), JSON.stringify(many));
});

test('lenivé sekcie zo živých máp dajú tú istú snímku ako serializeAisState', async () => {
  const { aisStateSections, stringifyAisStateChunked } = await import('./aisStatePersist.js');
  const now = Date.parse('2026-12-10T00:00:00Z');
  const state = liveState(now);
  const lazy = await stringifyAisStateChunked(aisStateSections(state), { chunk: 7, yieldFn: async () => {} });
  assert.equal(lazy, JSON.stringify(serializeAisState(state)));
  const parsed = JSON.parse(lazy);
  assert.equal(parsed.vessels.length, 40);
  assert.equal(parsed.statics[1][1]._savedAt, now, 'statika bez času dostane čas snímky');
  assert.deepEqual(parsed.tracks.map(([mmsi]) => mmsi), ['200000001', '200000003'], 'prázdna stopa vynechaná');
  assert.deepEqual(parsed.tracks[1][1], [47.12346, 18.98765, now / 1000 - 50], 'poloha na 5 desatinných miest');
});

test('zápis prúdom z lenivých sekcií: súbor sa načíta späť, vráti veľkosť a nenechá dočasný súbor', async () => {
  const { aisStateSections } = await import('./aisStatePersist.js');
  const now = Date.parse('2026-12-10T00:00:00Z');
  const state = liveState(now);
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'oko-ais-state-'));
  try {
    const file = path.join(dir, 'hlbsie', 'state.json.gz');
    let yields = 0;
    const size = await writeAisStateFile(file, aisStateSections(state), { chunk: 5, yieldFn: async () => { yields += 1; } });
    assert.equal(size, (await fsp.stat(file)).size);
    assert.ok(yields >= 8 + 1 + 1 + 2, `event loop pustený po každom kúsku (${yields}×)`);
    assert.deepEqual(await readAisStateFile(file), JSON.parse(JSON.stringify(serializeAisState(state))));
    assert.deepEqual(await fsp.readdir(path.dirname(file)), ['state.json.gz']);

    // Mapy sa počas zápisu menia (prichádzajú polohy): zápis dobehne a súbor je platný JSON.
    let added = 0;
    await writeAisStateFile(file, aisStateSections(state), { chunk: 5, yieldFn: async () => { if (added < 3) { added += 1; state.vessels.set(`9${added}`, { mmsi: `9${added}`, _updatedAt: now }); } } });
    const back = await readAisStateFile(file);
    assert.equal(back.version, 1);
    assert.ok(back.vessels.length >= 40 && back.vessels.length <= 43);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('chyba počas zápisu: starý súbor ostáva, dočasný sa zmaže, chyba sa vráti', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'oko-ais-state-'));
  try {
    const file = path.join(dir, 'state.json.gz');
    await writeAisStateFile(file, { version: 1, vessels: [{ mmsi: '1' }] });
    const before = await fsp.readFile(file);
    await assert.rejects(writeAisStateFile(file, { version: 1, vessels: [{ mmsi: '2' }, { bad: 10n }] }), /BigInt/);
    assert.deepEqual(await fsp.readFile(file), before, 'pôvodná snímka nedotknutá');
    assert.deepEqual(await fsp.readdir(dir), ['state.json.gz']);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('chyba prúdu (disk): zápis skončí chybou hneď, neskladá zvyšok snímky do zničeného prúdu', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'oko-ais-state-'));
  try {
    const file = path.join(dir, 'state.json.gz');
    // Dočasný súbor sa nedá otvoriť (na jeho mieste je priečinok) — to isté, čo plný alebo odpojený disk.
    await fsp.mkdir(`${file}.${process.pid}.tmp`);
    let made = 0;
    const vessels = new Map(Array.from({ length: 5000 }, (_, i) => [String(i), { get mmsi() { made += 1; return String(i); } }]));
    const { aisStateSections } = await import('./aisStatePersist.js');
    await assert.rejects(
      writeAisStateFile(file, aisStateSections({ vessels, statics: new Map(), tracks: new Map() }), { chunk: 1 }),
      /EISDIR|EPERM|EACCES/,
    );
    assert.ok(made > 0 && made < 5000, `po chybe sa prestalo skladať (${made} z 5000 položiek)`);
    await assert.rejects(fsp.access(file), /ENOENT/, 'neúplný súbor nevznikol');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('server zapisuje stav z lenivých sekcií a nezačne druhý zápis, kým prvý beží', async () => {
  const { readFileSync } = await import('node:fs');
  const vite = readFileSync(new URL('../../vite.config.js', import.meta.url), 'utf8');
  assert.match(vite, /writeAisStateFile\(AIS_STATE_FILE, aisStateSections\(\{ vessels: _aisStreamVessels, statics: _aisStreamStatic, tracks: _aisStreamTracks \}\)\)/);
  assert.match(vite, /if \(_aisStateSaving\) return;\n\s+_aisStateSaving = true;/);
  assert.match(vite, /\.finally\(\(\) => \{ _aisStateSaving = false; \}\);/);
  assert.doesNotMatch(vite, /serializeAisState\(\{/, 'celá snímka naraz sa na serveri už neskladá');
});
