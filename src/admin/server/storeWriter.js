// Admin databáza — pravidelné zápisy mimo hlavného vlákna (2026-12-10).
//
// PREČO: `node:sqlite` je synchrónne. Minútový zápis telemetrie (`store.flush`), minútová vzorka „naživo"
// a hodinová údržba (`store.rollup` + `store.prune`) bežali v hlavnom vlákne servera, a keď disk zaváhal,
// stál s nimi celý server. CPU profil ostrého oko-api 2026-12-10: bloky 59,7 s, 21,4 s a 10,1 s vnútri
// transakcie zápisu telemetrie (100 % času v BEGIN/COMMIT) a 34,2 s a 8,6 s v údržbe návrhov Štúdia —
// presne tie „zamrznutia 10–56 s", ktoré sa od októbra objavovali v logu `[event-loop]`.
//
// ČO: vlákno `storeWriterWorker.js` má vlastné spojenie na tú istú databázu a robí tieto tri zápisy a prenos
// WAL do databázy (ten končí fsync-om). Hlavné vlákno mu dáta len pošle. Ostatné (čítanie pre admin, Štúdio,
// nastavenia, synchrónne `runtime.flush()` pred čítaním v admine) ostáva v hlavnom vlákne.
//
// ZÁRUKY: keď vlákno nenabehne alebo spadne, `active()` je false a volajúci zapisuje po starom v hlavnom
// vlákne (`onDown` mu to oznámi). Keď vlákno visí a čaká naň priveľa zápisov, ďalšie sa zahodia — telemetria
// je best effort a rad nesmie rásť donekonečna.
import { Worker } from 'node:worker_threads';

/** Najviac toľko správ čaká na vlákno (minútové zápisy → asi 20 minút státia); ďalšie sa zahodia. */
export const ADMIN_WRITER_QUEUE_MAX = 60;
/** Zápis vo vlákne dlhší než toľko ms sa vypíše do logu aj s krokmi (server pri ňom nestál). */
export const ADMIN_WRITER_SLOW_MS = 1000;

const stepsText = steps => (Array.isArray(steps) && steps.length
  ? ` — ${steps.map(s => `${s.step} ${s.ms} ms`).join(', ')}` : '');

/**
 * @param {string} dbPath cesta k admin.sqlite (':memory:' zmysel nemá — vlákno by malo vlastnú prázdnu databázu)
 * @param {object} [options]
 * @param {URL} [options.workerUrl]
 * @param {(line: string) => void} [options.log] pomalé zápisy a zahodené správy
 * @param {(line: string) => void} [options.warn] chyby
 * @param {() => void} [options.onDown] vlákno skončilo bez `close()` — volajúci prejde na zápis v hlavnom vlákne
 * @param {number} [options.maxQueued]
 * @param {number} [options.slowMs]
 * @param {object} [options.storeOptions] voľby pre openAdminStore vo vlákne
 */
export function openAdminStoreWriter(dbPath, {
  workerUrl = new URL('./storeWriterWorker.js', import.meta.url),
  log = line => console.log(line),
  warn = line => console.warn(line),
  onDown = () => {},
  maxQueued = ADMIN_WRITER_QUEUE_MAX,
  slowMs = ADMIN_WRITER_SLOW_MS,
  storeOptions = {},
} = {}) {
  const worker = new Worker(workerUrl, { workerData: { dbPath, options: storeOptions } });
  worker.unref(); // server žije zo svojho HTTP servera; vlákno nesmie držať proces (ani testy) pri živote
  let isReady = false;
  let closing = false;
  let down = false;
  let nextId = 1;
  const pending = new Map(); // id → metóda
  let dropped = 0;
  let idleWaiters = [];
  let exitResolve;
  const exited = new Promise(resolve => { exitResolve = resolve; });

  const settleIdle = () => {
    if (pending.size) return;
    for (const resolve of idleWaiters) resolve();
    idleWaiters = [];
  };
  const goDown = reason => {
    if (down) return;
    down = true;
    pending.clear();
    settleIdle();
    if (closing) return;
    warn(`[admin] zapisovacie vlákno databázy skončilo (${reason}) — zapisujem v hlavnom vlákne`);
    try { onDown(); } catch { /* volajúci */ }
  };

  const ready = new Promise((resolve, reject) => {
    const onMessage = message => {
      if (message?.type === 'ready') { isReady = true; worker.off('message', onMessage); resolve(); }
      else if (message?.type === 'init-error') {
        worker.off('message', onMessage);
        goDown(message.error);
        void worker.terminate();
        reject(new Error(message.error));
      }
    };
    worker.on('message', onMessage);
    worker.once('exit', code => reject(new Error(`admin writer exited (${code}) before ready`)));
  });
  ready.catch(() => {}); // odmietnutie rieši volajúci cez `ready`; tu len bez „unhandled"

  worker.on('message', message => {
    if (!message || message.id === undefined) return;
    const method = pending.get(message.id);
    if (method === undefined) return;
    pending.delete(message.id);
    if (!message.ok) warn(`[admin] zápis do databázy vo vlákne zlyhal (${method}, ${message.ms} ms): ${message.error}${stepsText(message.steps)}`);
    else if (message.ms >= slowMs) log(`[admin] pomalý zápis do databázy vo vlákne (server nestál): ${method} ${message.ms} ms${stepsText(message.steps)}`);
    settleIdle();
  });
  worker.on('error', error => goDown(String(error?.message || error)));
  worker.on('exit', code => { goDown(`kód ${code}`); exitResolve(); });

  /** @returns {boolean} true = správu prevzalo vlákno (alebo ju zámerne zahodilo); false = vlákno nebeží, zapíš sám. */
  function post(method, args) {
    if (!isReady || down || closing) return false;
    if (pending.size >= maxQueued) {
      dropped += 1;
      if (dropped === 1 || dropped % 60 === 0) log(`[admin] zapisovacie vlákno databázy nestíha (čaká ${pending.size} zápisov) — zahadzujem ${method} (spolu ${dropped})`);
      return true;
    }
    const id = nextId++;
    pending.set(id, method);
    worker.postMessage({ id, method, args });
    return true;
  }

  return {
    ready,
    /** Vlákno beží a berie zápisy. */
    active: () => isReady && !down && !closing,
    flush: batch => post('flush', [batch]),
    maintenance: (day, time) => post('maintenance', [day, time]),
    liveSample: (at, n) => post('liveSample', [at, n]),
    checkpoint: () => post('checkpoint', []),
    /** Splní sa, keď vlákno dokončí všetko, čo dostalo (testy, vypínanie). */
    idle: () => (pending.size ? new Promise(resolve => { idleWaiters.push(resolve); }) : Promise.resolve()),
    stats: () => ({ queued: pending.size, dropped }),
    /** Dokončí rozrobené zápisy, zatvorí databázu a ukončí vlákno. */
    close() {
      if (closing) return exited;
      closing = true;
      if (down) { void worker.terminate(); return exited; }
      worker.postMessage({ id: nextId++, method: 'close' });
      return exited;
    },
  };
}
