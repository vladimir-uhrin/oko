// src/data/aisStatePersist.js
/**
 * @module aisStatePersist
 * @description Stav živého AIS, ktorý prežije reštart servera (2026-10-10,
 * vlastník: „prečo je pri tých lodiach tak málo info odkiaľ kam" a „nenačíta
 * let lodí"). Statické údaje (cieľ, ETA, rozmery, IMO, volací znak) chodia
 * v AIS len raz za ~6 min a trasa sa skladá z polôh — každé vydanie oko-api
 * ich doteraz zmazalo, takže po vydaní mala väčšina lodí prázdny cieľ aj
 * stopu. Server stav periodicky zapíše na disk a pri štarte ho načíta.
 *
 * Čisté funkcie (serializácia / obnova) + tenký zápis cez zlib a fs. Zastarané
 * položky sa pri obnove zahodia: polohy podľa okna AIS, trasy po 24 h,
 * statika po 7 dňoch.
 */
import zlib from 'node:zlib';
import fs, { promises as fsp } from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';

export const AIS_STATE_VERSION = 1;
export const AIS_STATE_TRACK_MAX_AGE_SEC = 24 * 3600;
export const AIS_STATE_STATIC_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

/** Položka statiky v snímke: údaje s časom uloženia. Pure. */
function staticEntry(mmsi, data, nowMs) {
  return [mmsi, { ...data, _savedAt: data?._savedAt ?? nowMs }];
}

/** Položka stopy v snímke: [mmsi, [lat, lon, t, …]] v chronologickom poradí, alebo null pre prázdnu stopu. Pure. */
function trackEntry(mmsi, track) {
  const cap = track.lats.length;
  const pts = [];
  for (let i = 0; i < track.len; i += 1) {
    const idx = (track.head - track.len + i + cap) % cap;
    pts.push(Math.round(track.lats[idx] * 1e5) / 1e5, Math.round(track.lons[idx] * 1e5) / 1e5, track.times[idx]);
  }
  return pts.length ? [mmsi, pts] : null;
}

/**
 * Snímka stavu do JSON-bezpečného tvaru. Pure.
 * @param {{vessels: Map<string,object>, statics: Map<string,object>, tracks: Map<string,{lats:ArrayLike<number>,lons:ArrayLike<number>,times:ArrayLike<number>,head:number,len:number}>, nowMs?: number}} state
 */
export function serializeAisState({ vessels, statics, tracks, nowMs = Date.now() }) {
  const out = { version: AIS_STATE_VERSION, savedAt: nowMs, vessels: [], statics: [], tracks: [] };
  for (const row of vessels?.values?.() || []) out.vessels.push(row);
  for (const [mmsi, data] of statics || []) out.statics.push(staticEntry(mmsi, data, nowMs));
  for (const [mmsi, track] of tracks || []) {
    const entry = trackEntry(mmsi, track);
    if (entry) out.tracks.push(entry);
  }
  return out;
}

/** Lenivý zoznam položiek sekcie: obsah vzniká až pri zápise, položku po položke. */
class LazyItems {
  constructor(make) { this.make = make; }
  [Symbol.iterator]() { return this.make(); }
}

/**
 * Tá istá snímka ako serializeAisState, ale polia vznikajú AŽ PRI ZÁPISE, položku po položke
 * (2026-12-10). serializeAisState prejde naraz 36 000 stôp s miliónmi bodov — CPU profil ostrého
 * servera mu aj s volajúcim časovačom pripísal 0,3–0,7 s bloku vlákna každé 3 minúty. Zápis
 * (writeAisStateFile) si z lenivých sekcií berie položky po časových kúskoch. Mapy sa medzi kúskami
 * môžu meniť (prichádzajú nové polohy) — záloha stavu tým nestráca: každá loď aj stopa sa zapíše
 * celá a v stave z okamihu, keď na ňu prišiel rad.
 * @param {Parameters<typeof serializeAisState>[0]} state
 */
export function aisStateSections({ vessels, statics, tracks, nowMs = Date.now() }) {
  return {
    version: AIS_STATE_VERSION,
    savedAt: nowMs,
    vessels: new LazyItems(function* rows() { for (const row of vessels?.values?.() || []) yield row; }),
    statics: new LazyItems(function* rows() { for (const [mmsi, data] of statics || []) yield staticEntry(mmsi, data, nowMs); }),
    tracks: new LazyItems(function* rows() {
      for (const [mmsi, track] of tracks || []) {
        const entry = trackEntry(mmsi, track);
        if (entry) yield entry;
      }
    }),
  };
}

/**
 * Obnova zo snímky — vráti len čerstvé položky. Pure.
 * @param {object} snapshot výstup serializeAisState
 * @param {{nowMs?: number, vesselMaxAgeMs: number}} options
 * @returns {{vessels: object[], statics: Array<[string, object]>, tracks: Array<[string, Array<{lat:number,lon:number,t:number}>]>}}
 */
export function restoreAisState(snapshot, { nowMs = Date.now(), vesselMaxAgeMs }) {
  const empty = { vessels: [], statics: [], tracks: [] };
  if (!snapshot || snapshot.version !== AIS_STATE_VERSION) return empty;
  const vessels = (Array.isArray(snapshot.vessels) ? snapshot.vessels : [])
    .filter((row) => row && row.mmsi && Number.isFinite(row._updatedAt) && nowMs - row._updatedAt < vesselMaxAgeMs);
  const statics = (Array.isArray(snapshot.statics) ? snapshot.statics : [])
    .filter(([mmsi, data]) => mmsi && data && nowMs - (Number(data._savedAt) || 0) < AIS_STATE_STATIC_MAX_AGE_MS);
  const minT = Math.floor(nowMs / 1000) - AIS_STATE_TRACK_MAX_AGE_SEC;
  const tracks = [];
  for (const entry of Array.isArray(snapshot.tracks) ? snapshot.tracks : []) {
    const [mmsi, flat] = entry || [];
    if (!mmsi || !Array.isArray(flat)) continue;
    const pts = [];
    for (let i = 0; i + 2 < flat.length; i += 3) {
      const [lat, lon, t] = [flat[i], flat[i + 1], flat[i + 2]];
      if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(t) && t >= minT) pts.push({ lat, lon, t });
    }
    if (pts.length) tracks.push([mmsi, pts]);
  }
  return { vessels, statics, tracks };
}

/** Najviac položiek v jednom kúsku JSON (strop; skôr ho ukončí časový limit). */
export const AIS_STATE_CHUNK = 2000;
/** Koľko ms smie jeden kúsok držať vlákno, kým pustí event loop. */
export const AIS_STATE_SLICE_MS = 12;
const nextTick = () => new Promise((resolve) => setImmediate(resolve));
const isItemList = (value) => Array.isArray(value) || value instanceof LazyItems;

/**
 * JSON snímky po kúskoch (async generátor reťazcov; spojené dajú presne JSON.stringify(snímky)).
 * Snímka má ~70 MB JSON (73 000 lodí, 44 000 statických, 36 000 stôp). História:
 *  - 2026-10-11: jedno JSON.stringify blokovalo vlákno 1–1,6 s a gzipSync ďalšie 3,3 s → kusy po
 *    8 000 položkách;
 *  - 2026-12-10: kus 8 000 STÔP (každá stovky až tisíce čísel) trval sám vyše sekundy — CPU profil
 *    ostrého servera: 56 % bloku 3 s v JSON.stringify položiek. Kúsok preto končí po AIS_STATE_SLICE_MS
 *    (alebo po `chunk` položkách), nech je položka akokoľvek veľká.
 * Sekcia môže byť pole alebo lenivý zoznam z aisStateSections.
 */
export async function* aisStateJsonPieces(snapshot, { chunk = AIS_STATE_CHUNK, sliceMs = AIS_STATE_SLICE_MS, now = () => performance.now() } = {}) {
  const entries = Object.entries(snapshot).filter(([, value]) => value !== undefined);
  if (!entries.length) { yield '{}'; return; }
  for (let k = 0; k < entries.length; k += 1) {
    const [key, value] = entries[k];
    const head = `${k ? ',' : '{'}${JSON.stringify(key)}:`;
    const tail = k === entries.length - 1 ? '}' : '';
    if (!isItemList(value)) { yield head + JSON.stringify(value) + tail; continue; }
    let piece = `${head}[`;
    let count = 0;
    let started = now();
    let any = false;
    for (const item of value) {
      if (count >= chunk || (count > 0 && now() - started >= sliceMs)) {
        yield piece;
        piece = '';
        count = 0;
        started = now();
      }
      piece += (any ? ',' : '') + (JSON.stringify(item) ?? 'null');
      any = true;
      count += 1;
    }
    yield `${piece}]${tail}`;
  }
}

/** Celý JSON snímky ako reťazec (testy, malé snímky); po každom kúsku pustí event loop. */
export async function stringifyAisStateChunked(snapshot, { yieldFn = nextTick, ...options } = {}) {
  const parts = [];
  for await (const piece of aisStateJsonPieces(snapshot, options)) {
    parts.push(piece);
    await yieldFn();
  }
  return parts.join('');
}

/**
 * Zapíše snímku (gzip JSON) atomicky a PRÚDOM: kúsky JSON idú rovno do gzipu (vlákno knižnice) a do
 * dočasného súboru. Do 2026-12-10 sa najprv zložil celý 70 MB reťazec a Buffer.from ho naraz prekódoval
 * (~0,5 s bloku vlákna); teraz hlavné vlákno drží naraz len jeden kúsok.
 * @param {string} file
 * @param {object} snapshot serializeAisState(...) alebo aisStateSections(...)
 * @returns {Promise<number>} veľkosť zapísaného súboru v bajtoch
 */
export async function writeAisStateFile(file, snapshot, { yieldFn = nextTick, ...options } = {}) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const gzip = zlib.createGzip({ level: 6 });
  const sink = fs.createWriteStream(tmp);
  const finished = pipeline(gzip, sink);
  // Chyba prúdu (plný disk…) musí prerušiť aj čakanie na 'drain', inak by zápis visel navždy —
  // a nemá zmysel skladať zvyšných 70 MB JSON do zničeného prúdu.
  let streamError = null;
  const failed = finished.then(() => new Promise(() => {}));
  failed.catch((error) => { streamError = error; });
  try {
    for await (const piece of aisStateJsonPieces(snapshot, options)) {
      if (streamError) throw streamError;
      if (!gzip.write(piece)) await Promise.race([once(gzip, 'drain'), failed]);
      await yieldFn();
    }
    gzip.end();
    await finished;
  } catch (error) {
    gzip.destroy();
    await finished.catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
  await fsp.rename(tmp, file);
  return sink.bytesWritten;
}

/** Načíta snímku; chýbajúci alebo poškodený súbor = null. */
export async function readAisStateFile(file) {
  try {
    return JSON.parse(zlib.gunzipSync(await fsp.readFile(file)).toString('utf8'));
  } catch {
    return null;
  }
}
