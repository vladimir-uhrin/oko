// Admin databáza — zapisovacie vlákno (2026-12-10). Protokol a dôvod: storeWriter.js.
//
// Vlastné spojenie na tú istú `.auth-data/admin.sqlite` (WAL: zápis tu neblokuje čítanie v hlavnom vlákne).
// Správy sa spracujú po jednej v poradí, v akom prišli; každá odpoveď nesie čas a pomalé kroky úložiska.
import { parentPort, workerData } from 'node:worker_threads';
import { openAdminStore } from './store.js';

let store = null;
try {
  store = openAdminStore(workerData.dbPath, workerData.options || {});
  // WAL sa prenáša len na pokyn (`checkpoint`, raz za minútový takt), nie skryto vnútri COMMIT-u — v logu
  // pomalých krokov tak „COMMIT" znamená zápis do WAL a „prenos WAL" prenos do databázy s fsync-om.
  store.setAutoCheckpoint(0);
  parentPort.postMessage({ type: 'ready' });
} catch (error) {
  parentPort.postMessage({ type: 'init-error', error: String(error?.message || error) });
}

const handlers = {
  flush: batch => store.flush(batch),
  maintenance: (day, time) => { store.rollup(day); store.prune(time); },
  liveSample: (at, n) => store.addLiveSample(at, n),
  checkpoint: () => store.checkpoint(),
};

parentPort.on('message', message => {
  const { id, method, args = [] } = message || {};
  if (method === 'close') {
    try { store?.close(); } catch { /* už zatvorené */ }
    store = null;
    parentPort.postMessage({ id, ok: true, ms: 0, steps: [] });
    parentPort.close();
    return;
  }
  const started = performance.now();
  try {
    if (!store) throw new Error('admin store is not open');
    if (!Object.hasOwn(handlers, method)) throw new Error(`unknown method '${method}'`);
    handlers[method](...args);
    parentPort.postMessage({ id, ok: true, ms: Math.round(performance.now() - started), steps: store.takeSlowSteps() });
  } catch (error) {
    parentPort.postMessage({ id, ok: false, ms: Math.round(performance.now() - started), steps: store?.takeSlowSteps() || [],
      error: String(error?.message || error) });
  }
});
