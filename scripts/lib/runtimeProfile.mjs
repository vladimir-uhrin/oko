// scripts/lib/runtimeProfile.mjs — CPU profil bežiaceho servera na požiadanie (2026-12-09).
//
// Previerka 12-09: hlavné vlákno oko-api od októbra opakovane stojí 5–56 s (65 blokov nad 30 s,
// 182 blokov 10–30 s). Zber pamäte (GC) to nie je a z riadkov logu sa úloha určiť nedá — pred blokmi
// bežia rôzne úlohy. Štartový profil (startupProfile.mjs) pokryje len prvú minútu po štarte a pripojiť
// profiler zvonka k službe nejde (beží pod iným účtom Windows).
//
// Tento plugin preto na značku `.gev-cache/profile-runtime-<port>` (obsah = počet hodín, predvolene 6,
// najviac 24; port oddeľuje oko-api 4175 od dev servera 4173, ktoré zdieľajú .gev-cache) nahráva CPU
// profil. Pri každom bloku vlákna ≥ 2 s zapíše do logu súhrn: čo vtedy bežalo (vlastný čas) a ktorá
// funkcia nášho kódu to volala. Okno s blokom uloží aj celé do `.gev-cache/logs/runtime-<čas>.cpuprofile`
// (najviac 16 súborov za beh). Značka s obsahom `stop` beh ukončí. Bez značky len raz za 30 s
// skontroluje, či značka existuje.
//
// Okno profilu sa vymieňa (stop → súhrn → štart) LEN PO BLOKU, najskôr 30 s po ňom a najviac raz za
// 15 min; bez bloku až po 2 h. Dôvod (ostrý server 2026-12-10): štart profilera prechádza haldu ~1 GB
// a sám zdrží vlákno 2–4 s — pevné okná po 15 min pridávali serveru práve také zamrznutie, aké hľadáme.
//
// Kód konfigurácie Vite beží zo zväzku (node_modules/.vite-temp/vite.config.js.timestamp-….mjs), ktorý
// Vite po načítaní zmaže — riadky v profile by nič nehovorili. Pri prvom zápise si preto zväzok vypýta
// od V8 (Debugger.getScriptSource) a podľa komentárov esbuildu `// src/…` priradí riadok k modulu.

import fs from 'node:fs';
import path from 'node:path';

export const RUNTIME_PROFILE_FLAG_PREFIX = '.gev-cache/profile-runtime';
export const RUNTIME_PROFILE_DIR = '.gev-cache/logs';
export const RUNTIME_PROFILE_POLL_MS = 30_000;
/** Najdlhšie okno: po tomto čase sa profil vymení aj bez bloku (strop pamäte na vzorky). */
export const RUNTIME_PROFILE_WINDOW_MS = 2 * 3600_000;
/** Najkratší odstup výmen okna — každá výmena zdrží vlákno ostrého servera 2–4 s. */
export const RUNTIME_PROFILE_MIN_WINDOW_MS = 15 * 60_000;
/** Po bloku sa s výmenou okna počká, aby sa do toho istého okna zmestil celý zhluk blokov. */
export const RUNTIME_PROFILE_SETTLE_MS = 30_000;
export const RUNTIME_PROFILE_TICK_MS = 500;
export const RUNTIME_PROFILE_BLOCK_MS = 2_000;
export const RUNTIME_PROFILE_MAX_FILES = 16;
/** Vzorka každých 10 ms — na bloky v sekundách stačí; okno 2 h = 720 000 vzoriek. */
export const RUNTIME_PROFILE_SAMPLING_US = 10_000;
export const RUNTIME_PROFILE_DEFAULT_HOURS = 6;
export const RUNTIME_PROFILE_MAX_HOURS = 24;
const MAX_BLOCKS_PER_WINDOW = 200;

/** Cesta k značke pre server na danom porte. */
export function runtimeProfileFlagPath(root, port) {
  return path.join(root, `${RUNTIME_PROFILE_FLAG_PREFIX}-${port}`);
}

/** Žiada značka ukončenie behu? (pure) */
export function isRuntimeProfileStop(text) {
  return /^\s*stop\b/i.test(String(text ?? ''));
}

/** Počet hodín zo značky (pure): prvé číslo v texte, inak predvolené; orezané na 0,25–24 h. */
export function parseRuntimeProfileHours(text) {
  const m = String(text ?? '').match(/\d+(?:[.,]\d+)?/);
  const n = m ? Number(m[0].replace(',', '.')) : NaN;
  if (!Number.isFinite(n) || n <= 0) return RUNTIME_PROFILE_DEFAULT_HOURS;
  return Math.min(RUNTIME_PROFILE_MAX_HOURS, Math.max(0.25, n));
}

/** Názov súboru z času (pure). */
export function runtimeProfileFileName(date, ext = 'cpuprofile') {
  const pad = (n) => String(n).padStart(2, '0');
  return `runtime-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.${ext}`;
}

const normUrl = (url) => String(url || '').replace(/\\/g, '/');

/** Je to zväzok konfigurácie Vite? */
export function isConfigBundleUrl(url) {
  return /vite\.config\.[cm]?js\.timestamp-/.test(normUrl(url));
}

/**
 * Index modulov zväzku (pure): esbuild pred kód každého modulu píše komentár `// src/…`.
 * @param {string} source
 * @returns {Array<{line:number, module:string}>} riadky od 0, vzostupne
 */
export function bundleModuleIndex(source) {
  const out = [];
  const lines = String(source || '').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\/\/ ((?:src|scripts)\/\S+\.m?[jt]s|vite\.config\.[cm]?js)\s*$/.exec(lines[i]);
    if (m) out.push({ line: i, module: m[1] });
  }
  return out;
}

/** Modul, do ktorého patrí riadok zväzku (od 0), alebo null. */
export function moduleAtLine(index, line) {
  if (!Array.isArray(index) || !index.length || !Number.isFinite(line)) return null;
  let lo = 0;
  let hi = index.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (index[mid].line <= line) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found >= 0 ? index[found].module : null;
}

function shortUrl(url) {
  const nm = url.lastIndexOf('/node_modules/');
  if (nm >= 0) return url.slice(nm + 1);
  for (const marker of ['/src/', '/scripts/']) {
    const i = url.indexOf(marker);
    if (i >= 0) return url.slice(i + 1);
  }
  return url.slice(url.lastIndexOf('/') + 1);
}

/** Čitateľný popis rámca profilu (pure). */
export function frameLabel(callFrame, moduleIndex = null) {
  const name = callFrame?.functionName || '(anonym)';
  const url = normUrl(callFrame?.url);
  if (!url) return name; // (program), (garbage collector), natívne funkcie
  const line = Number(callFrame?.lineNumber);
  if (isConfigBundleUrl(url)) {
    const mod = moduleAtLine(moduleIndex, line);
    return mod ? `${name} (${mod})` : `${name} (vite.config:${line + 1})`;
  }
  if (url.startsWith('node:')) return `${name} (${url})`;
  return `${name} (${shortUrl(url)}:${line + 1})`;
}

/** Rámec nášho kódu (src/, scripts/, konfigurácia Vite), nie knižnica ani Node. */
export function isOwnCodeFrame(callFrame) {
  const url = normUrl(callFrame?.url);
  if (!url || url.startsWith('node:')) return false;
  if (isConfigBundleUrl(url)) return true;
  if (url.includes('/node_modules/')) return false;
  return /\/(src|scripts)\//.test(url) || /\/vite\.config\.[cm]?js$/.test(url);
}

/**
 * Posun hodín profilu voči process.hrtime (pure). Na Windows aj Linuxe idú z rovnakých monotónnych
 * hodín, takže začiatok profilu leží medzi časom pred a po Profiler.start → 0. Inak posun od „pred".
 */
export function profileClockOffsetUs(profile, beforeUs, afterUs) {
  const start = Number(profile?.startTime);
  if (!Number.isFinite(start) || !Number.isFinite(beforeUs)) return 0;
  const after = Number.isFinite(afterUs) ? afterUs : beforeUs;
  if (start >= beforeUs - 5e6 && start <= after + 5e6) return 0;
  return start - beforeUs;
}

/**
 * Čo bežalo v úseku profilu [fromUs, toUs] (pure, hodiny profilu).
 * self = vrchný rámec vzorky; own = najbližšia funkcia nášho kódu a jej volajúci z nášho kódu.
 * @returns {{samples:number, self:Array<{label:string, share:number}>, own:Array<{label:string, share:number}>}}
 */
export function summarizeProfileSpan(profile, fromUs, toUs, { top = 4, moduleIndex = null } = {}) {
  const nodes = new Map();
  const parent = new Map();
  for (const n of profile?.nodes || []) nodes.set(n.id, n);
  for (const n of profile?.nodes || []) for (const c of n.children || []) parent.set(c, n.id);
  const selfLabels = new Map();
  const ownLabels = new Map();
  const labelOf = (id) => {
    if (!selfLabels.has(id)) selfLabels.set(id, frameLabel(nodes.get(id)?.callFrame, moduleIndex));
    return selfLabels.get(id);
  };
  const ownOf = (id) => {
    if (ownLabels.has(id)) return ownLabels.get(id);
    const chain = [];
    let cur = id;
    for (let guard = 0; cur != null && guard < 5000 && chain.length < 2; guard += 1) {
      const n = nodes.get(cur);
      if (!n) break;
      if (isOwnCodeFrame(n.callFrame)) {
        const label = frameLabel(n.callFrame, moduleIndex);
        if (chain[chain.length - 1] !== label) chain.push(label);
      }
      cur = parent.get(cur);
    }
    const label = chain.length ? chain.join(' ← ') : '(mimo nášho kódu)';
    ownLabels.set(id, label);
    return label;
  };
  const selfCount = new Map();
  const ownCount = new Map();
  const samples = profile?.samples || [];
  const deltas = profile?.timeDeltas || [];
  let t = Number(profile?.startTime) || 0;
  let total = 0;
  for (let i = 0; i < samples.length; i += 1) {
    t += Number(deltas[i]) || 0;
    if (t < fromUs) continue;
    if (t > toUs) break;
    const id = samples[i];
    if (!nodes.has(id)) continue;
    total += 1;
    const s = labelOf(id);
    selfCount.set(s, (selfCount.get(s) || 0) + 1);
    const o = ownOf(id);
    ownCount.set(o, (ownCount.get(o) || 0) + 1);
  }
  const rank = (m) => [...m].sort((a, b) => b[1] - a[1]).slice(0, top)
    .map(([label, count]) => ({ label, share: total ? count / total : 0 }));
  return { samples: total, self: rank(selfCount), own: rank(ownCount) };
}

/** Riadok logu so súhrnom bloku (pure). */
export function formatBlockSummary({ lagMs, at, summary }) {
  const time = at instanceof Date && !Number.isNaN(at.getTime())
    ? at.toLocaleTimeString('sk-SK', { hour12: false })
    : '?';
  const list = (items) => (items || []).map((e) => `${Math.round(e.share * 100)} % ${e.label}`).join(', ') || '—';
  return `[runtime-profile] blok ${Math.round(lagMs)} ms o ${time} (${summary?.samples ?? 0} vzoriek) · beží: ${list(summary?.self)} · náš kód: ${list(summary?.own)}`;
}

/** Skutočný profiler cez node:inspector v tom istom procese (v teste sa podstrčí náhrada). */
async function createInspectorProfiler({ samplingUs }) {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: samplingUs });
  return {
    start: () => session.post('Profiler.start'),
    stop: async () => (await session.post('Profiler.stop')).profile,
    async scriptSource(scriptId) {
      // Všetky príkazy idú von synchrónne za sebou — medzi zapnutím ladiaceho rozhrania a
      // vypnutím prerušení nebeží žiadny iný kód (príkaz `debugger` v knižnici by inak zastavil vlákno).
      const enable = session.post('Debugger.enable');
      const skip = session.post('Debugger.setSkipAllPauses', { skip: true });
      const source = session.post('Debugger.getScriptSource', { scriptId: String(scriptId) });
      const disable = session.post('Debugger.disable');
      try {
        await Promise.all([enable, skip]);
        return (await source).scriptSource;
      } finally {
        await disable.catch(() => {});
      }
    },
    close: () => { try { session.disconnect(); } catch { /* už odpojené */ } },
  };
}

/**
 * @param {object} [options]
 * @returns {import('vite').Plugin}
 */
export function runtimeProfilePlugin({
  root = process.cwd(),
  log = (line) => console.warn(line),
  clock = () => new Date(),
  hrUs = () => Number(process.hrtime.bigint() / 1000n),
  fsApi = fs.promises,
  createProfiler = createInspectorProfiler,
  pollMs = RUNTIME_PROFILE_POLL_MS,
  windowMs = RUNTIME_PROFILE_WINDOW_MS,
  minWindowMs = RUNTIME_PROFILE_MIN_WINDOW_MS,
  settleMs = RUNTIME_PROFILE_SETTLE_MS,
  tickMs = RUNTIME_PROFILE_TICK_MS,
  blockMs = RUNTIME_PROFILE_BLOCK_MS,
  maxFiles = RUNTIME_PROFILE_MAX_FILES,
  samplingUs = RUNTIME_PROFILE_SAMPLING_US,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
} = {}) {
  return {
    name: 'oko-runtime-profile',
    configureServer(server) {
      let run = null;
      let closed = false;
      let checking = false;
      const portOf = () => {
        try {
          const address = server?.httpServer?.address?.();
          if (address && typeof address === 'object' && address.port) return address.port;
        } catch { /* ešte nepočúva */ }
        return server?.config?.server?.port || null;
      };

      // Meranie oneskorenia ako v eventLoopWatch.mjs, ale s hodinami process.hrtime (= hodiny profilu).
      const sampleLag = (r) => {
        const now = hrUs();
        const from = r.prevUs;
        r.prevUs = now;
        const lagMs = (now - from) / 1000 - tickMs;
        if (lagMs < blockMs) return;
        // Výmena okien (stop, zápis, štart profilera) zdrží vlákno sama — tú časť od bloku odpočítať.
        const ownMs = Math.max(0, Math.min(now, r.opEndUs) - Math.max(from, r.opStartUs)) / 1000;
        const realMs = lagMs - ownMs;
        if (realMs < blockMs) {
          if (ownMs >= 1000) log(`[runtime-profile] blok ${Math.round(lagMs)} ms spôsobila výmena okna profilera (${Math.round(ownMs)} ms)`);
          return;
        }
        const fromUs = ownMs > 0 ? Math.max(from, r.opEndUs) : from;
        if (r.blocks.length < MAX_BLOCKS_PER_WINDOW) r.blocks.push({ fromUs, toUs: now, lagMs: realMs, at: clock() });
        planSwap(r);
      };

      const fireEnd = (r) => {
        endWindow(r).catch((error) => {
          log(`[runtime-profile] okno zlyhalo: ${error?.message || error}`);
          finish(r, 'chyba').catch(() => {});
        });
      };

      // Výmena okna po bloku: počkať na doznenie zhluku a dodržať najkratší odstup výmen.
      const planSwap = (r) => {
        if (r.swapTimer || r.swapping || r.done) return;
        const ageMs = (hrUs() - r.windowAfterUs) / 1000;
        r.swapTimer = setTimeoutFn(() => fireEnd(r), Math.max(settleMs, minWindowMs - ageMs));
        r.swapTimer?.unref?.();
      };

      const finish = async (r, reason) => {
        if (r.done) return;
        r.done = true;
        clearIntervalFn(r.tick);
        clearTimeoutFn(r.windowTimer);
        clearTimeoutFn(r.swapTimer);
        if (r.recording) {
          try { await r.profiler.stop(); } catch { /* zahodiť */ }
          r.recording = false;
        }
        r.profiler.close?.();
        log(`[runtime-profile] koniec (${reason}): ${r.windows} okien, ${r.blockCount} blokov ≥ ${blockMs} ms, zapísaných ${r.saved} profilov, najdlhší štart profilera ${Math.round(r.maxStartMs)} ms`);
        if (run === r) run = null;
      };

      const startWindow = async (r) => {
        const before = hrUs();
        await r.profiler.start();
        const after = hrUs();
        r.recording = true;
        r.opEndUs = after;
        r.windowBeforeUs = before;
        r.windowAfterUs = after;
        r.blocks = [];
        r.windows += 1;
        const costMs = (after - before) / 1000;
        r.maxStartMs = Math.max(r.maxStartMs, costMs);
        if (r.windows === 1 || costMs >= 1000) log(`[runtime-profile] okno ${r.windows}: štart profilera ${Math.round(costMs)} ms`);
        r.windowTimer = setTimeoutFn(() => fireEnd(r), windowMs);
        r.windowTimer?.unref?.();
      };

      const moduleIndexFor = async (r, profile) => {
        const node = (profile?.nodes || []).find((n) => isConfigBundleUrl(n?.callFrame?.url));
        const scriptId = node?.callFrame?.scriptId;
        if (!scriptId || typeof r.profiler.scriptSource !== 'function') return null;
        if (r.bundleScriptId === scriptId) return r.moduleIndex;
        r.bundleScriptId = scriptId;
        r.moduleIndex = null;
        try {
          const source = await r.profiler.scriptSource(scriptId);
          r.moduleIndex = bundleModuleIndex(source);
          const file = path.join(root, RUNTIME_PROFILE_DIR, runtimeProfileFileName(clock(), 'config-bundle.mjs'));
          await fsApi.mkdir(path.dirname(file), { recursive: true });
          await fsApi.writeFile(file, source);
          log(`[runtime-profile] zväzok konfigurácie (${r.moduleIndex.length} modulov) zapísaný ${file}`);
        } catch (error) {
          log(`[runtime-profile] zväzok konfigurácie nedostupný: ${error?.message || error}`);
        }
        return r.moduleIndex;
      };

      const endWindow = async (r) => {
        if (r.done || r.swapping) return;
        r.swapping = true;
        try {
          await swapWindow(r);
        } finally {
          r.swapping = false;
        }
      };

      const swapWindow = async (r) => {
        sampleLag(r); // blok, ktorý práve skončil, ešte patrí do tohto okna
        clearTimeoutFn(r.windowTimer);
        clearTimeoutFn(r.swapTimer);
        r.windowTimer = null;
        r.swapTimer = null;
        const blocks = r.blocks.splice(0);
        // Od teraz do konca štartu ďalšieho okna je zdržanie vlákna dielom profilera (sampleLag ho odpočíta).
        r.opStartUs = hrUs();
        r.opEndUs = Infinity;
        const profile = await r.profiler.stop();
        r.recording = false;
        if (blocks.length) {
          r.blockCount += blocks.length;
          const offset = profileClockOffsetUs(profile, r.windowBeforeUs, r.windowAfterUs);
          const moduleIndex = await moduleIndexFor(r, profile);
          for (const b of blocks) {
            const summary = summarizeProfileSpan(profile, b.fromUs + offset, b.toUs + offset, { moduleIndex });
            log(formatBlockSummary({ lagMs: b.lagMs, at: b.at, summary }));
          }
          if (r.saved < maxFiles) {
            const file = path.join(root, RUNTIME_PROFILE_DIR, runtimeProfileFileName(clock()));
            await fsApi.mkdir(path.dirname(file), { recursive: true });
            await fsApi.writeFile(file, JSON.stringify(profile));
            r.saved += 1;
            log(`[runtime-profile] profil okna zapísaný ${file}`);
          }
        }
        if (closed) return finish(r, 'server zatvorený');
        if (hrUs() >= r.untilUs) return finish(r, 'uplynul čas');
        return startWindow(r);
      };

      const begin = async (hours, port) => {
        const profiler = await createProfiler({ samplingUs });
        const r = {
          profiler,
          untilUs: hrUs() + hours * 3600e6,
          prevUs: hrUs(),
          opStartUs: 0,
          opEndUs: 0,
          blocks: [],
          windows: 0,
          saved: 0,
          blockCount: 0,
          maxStartMs: 0,
          recording: false,
          done: false,
          tick: null,
          windowTimer: null,
          swapTimer: null,
          swapping: false,
          windowAfterUs: 0,
          bundleScriptId: null,
          moduleIndex: null,
        };
        run = r;
        log(`[runtime-profile] nahrávam CPU profil ${hours} h (port ${port}); blok ≥ ${blockMs} ms → súhrn do logu a okno do ${RUNTIME_PROFILE_DIR}; výmena okna len po bloku, inak po ${Math.round(windowMs / 60000)} min`);
        await startWindow(r);
        r.prevUs = hrUs();
        r.tick = setIntervalFn(() => {
          sampleLag(r);
          // Koniec behu: posledné okno ešte zhrnúť a zavrieť (okná sa inak menia len po bloku).
          if (!r.swapping && !r.done && hrUs() >= r.untilUs) fireEnd(r);
        }, tickMs);
        r.tick?.unref?.();
      };

      const check = async () => {
        if (closed || checking) return;
        const port = portOf();
        if (!port) return;
        checking = true;
        try {
          const flag = runtimeProfileFlagPath(root, port);
          let text;
          try { text = await fsApi.readFile(flag, 'utf8'); } catch { return; }
          // Bez zmazania značky sa nespúšťa — inak by sa profil spúšťal dookola.
          try { await fsApi.unlink(flag); } catch { return; }
          if (isRuntimeProfileStop(text)) {
            if (run) await finish(run, 'na pokyn');
            return;
          }
          const hours = parseRuntimeProfileHours(text);
          if (run) {
            // Beh už ide — nová značka mu len posunie koniec.
            run.untilUs = hrUs() + hours * 3600e6;
            log(`[runtime-profile] beh predĺžený na ${hours} h odteraz`);
            return;
          }
          await begin(hours, port);
        } catch (error) {
          log(`[runtime-profile] nespustený: ${error?.message || error}`);
          if (run) await finish(run, 'chyba').catch(() => {});
        } finally {
          checking = false;
        }
      };

      const poll = setIntervalFn(() => { check().catch(() => {}); }, pollMs);
      poll?.unref?.();
      server?.httpServer?.once?.('close', () => {
        closed = true;
        clearIntervalFn(poll);
        if (run) finish(run, 'server zatvorený').catch(() => {});
      });
    },
  };
}
