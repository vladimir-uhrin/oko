// src/nowStrip.js — pás „Čo sa deje teraz": pilulka hore v strede, po ťuknutí zoznam udalostí (2026-11-11).
//
// Výber a texty sú v src/data/nowStrip.js (čisté). Tu je len DOM, načítanie koncových bodov, ktoré server
// už cachuje (od verzie 2 päť: otrasy USGS a EMSC, výstrahy, hlásenie GŠ, incidenty UKMTO), a obnova raz za
// 10 minút, kým je karta prehliadača viditeľná. Žiadny nový serverový kód.
//
// Správanie (návrh a dve nezávislé kontroly 2026-11-11):
//   • pilulka sa ukáže, len keď je čo ukázať — prázdny alebo zlyhaný prvý stav nenechá na mape prázdnu škatuľku;
//   • keď zdroj neskôr zlyhá, ostáva jeho posledná dobrá odpoveď označená ZASTARANÉ (pravidlo projektu: stav dát
//     je viditeľný) — udalosti nezmiznú len preto, že server chvíľu neodpovedal;
//   • nikdy sa nerozbalí sama; rozbalí ju ťuknutie, zbalí ťuknutie na riadok, Escape alebo klik mimo;
//   • Escape pri otvorenom zozname patrí len pásu (zachytávacia fáza) — nezruší sledovanie letu za ním;
//   • riadok = <li> s tlačidlom (udalosť) a samostatným odkazom na zdroj — žiadne vnorené ovládacie prvky;
//   • obnova prekreslí zoznam len pri zmene a zachová fokus aj posun — riadok pod prstom sa nevymení;
//   • texty zo zdrojov idú cez textContent; fokus sa po zbalení vracia na pilulku;
//   • skrývanie v režimoch (kokpit, čistý pohľad, nahrávanie…) robí style.css, nie časovač;
//   • každý riadok má vpravo náhľad (2026-11-12): mapku miesta, pri rannom hlásení obrázok, ktorý k nemu
//     zverejnil Generálny štáb — ten sa dotiahne až pri prvom rozbalení zoznamu (archív médií je veľký);
//   • verzia 2 (2026-11-27): body obcí SR pre otras citeľný na Slovensku sa sťahujú len vtedy, keď je v dosahu
//     kandidát (bežný deň vôbec); položky, ktoré návštevník pri minulej návšteve nevidel, majú čip NOVÉ
//     a pilulka ich počet — pamäť videných sa zapíše pri rozbalení zoznamu (localStorage, len v prehliadači).

import {
  buildNowItems, nowItemText, nowItemMap, mapThumbTiles, pickReportMedia, reportMediaDay, NOW_TILE_URL,
  needsSkPoints, isNewItem, nextSeen, nowSeenKeys, parseSeen, serializeSeen,
} from './data/nowStrip.js';
// Akcia incidentu v main.js potrebuje ten istý kľúč druhu ako riadok pásu (modul sa načítava lenivo, preto odtiaľto).
export { ukmtoTypeKey } from './data/nowStrip.js';
import { slovakiaPointsFromObce } from './data/quakeAlert.js';

export const NOW_REFRESH_MS = 10 * 60_000;
/** Strop na jedno načítanie vrátane čítania tela — zaseknutá požiadavka by inak držala všetky ďalšie obnovy. */
export const NOW_FETCH_TIMEOUT_MS = 15_000;
export const NOW_ENDPOINTS = Object.freeze({
  quakes: '/api/earthquakes/usgs',
  // EMSC pokrýva Európu od malých magnitúd — bez neho by otras pri Slovensku často chýbal (USGS ich nevedie).
  emsc: '/api/earthquakes/emsc',
  warnings: '/api/weather-warnings',
  ukraine: '/api/ukraine/report',
  // 7 dní: incident sa môže zverejniť aj dni po udalosti (okno v páse je 48 h od zverejnenia).
  ukmto: '/api/mideast/events/ukmto?days=7',
});
/** Pamäť videných položiek (len v prehliadači návštevníka; nič sa neposiela na server). */
export const NOW_SEEN_STORAGE_KEY = 'oko:now-seen:v1';
/** Archív médií frontu (len deň hlásenia) a proxy náhľadov — tie isté, čo používa časová os UKRAJINY. */
export const NOW_MEDIA_ENDPOINT = '/api/ukraine/events';
export const NOW_IMG_PROXY = '/api/img';

/** Prahy magnitúdy, ktoré ponúka riadok vrstvy Zemetrasenia (jeden z čipov ostane aktívny). */
const QUAKE_MIN_CHIPS = Object.freeze([4.5, 2.5, 1, -3]);

/**
 * Čo treba vo filtroch vrstvy Zemetrasenia uvoľniť, aby bolo otras z pásu vidno — a nič viac. Pure.
 * Obdobie sa mení len z „mesiaca" pri otrase pod M4,5 (mesačný katalóg slabšie nemá); prah magnitúdy len keď je
 * vyšší než otras; „len významné" sa vypne len keď je zapnuté. Bez zmeny vráti null.
 * @param {{ period?: string, minMagnitude?: number, significant?: boolean }} current
 * @param {number} mag
 * @returns {object|null}
 */
export function quakeFilterRelax(current, mag) {
  if (!Number.isFinite(mag)) return null;
  const next = {};
  if (current?.period === 'month' && mag < 4.5) next.period = mag >= 2.5 ? 'week' : 'day';
  if (Number.isFinite(current?.minMagnitude) && mag < current.minMagnitude) next.minMagnitude = QUAKE_MIN_CHIPS.find((v) => v <= mag) ?? -3;
  if (current?.significant === true) next.significant = false;
  return Object.keys(next).length ? next : null;
}

/**
 * @param {{
 *   doc?: Document, win?: Window, translate: (key: string, vars?: object) => string, lang?: () => string,
 *   fetchJson?: (url: string) => Promise<object|null>, now?: () => number,
 *   actions: Record<string, (focus: object, item: object) => void>,
 *   skPointsUrl?: string|null, storage?: Storage|null,
 * }} deps `actions` má kľúče podľa `item.focus.type` (quake, warnings, ukraine, ukmto); `skPointsUrl` = adresa
 *   obce-geo.json (body obcí SR), bez nej sa otras pri Slovensku nehľadá; `storage` drží pamäť videných.
 */
export function createNowStrip({
  doc = document, win = globalThis.window, translate, lang = () => 'sk', now = () => Date.now(),
  fetchJson = async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(NOW_FETCH_TIMEOUT_MS) });
    return res.ok ? res.json() : null;
  },
  actions = {},
  skPointsUrl = null,
  storage = (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })(),
} = {}) {
  const root = doc.createElement('section');
  root.id = 'oko-now';
  root.setAttribute('aria-label', translate('now.title'));
  root.hidden = true;

  const pill = doc.createElement('button');
  pill.type = 'button';
  pill.className = 'oko-now-pill';
  pill.setAttribute('aria-expanded', 'false');
  pill.setAttribute('aria-controls', 'oko-now-list');
  const dot = doc.createElement('span');
  dot.className = 'oko-now-dot';
  dot.setAttribute('aria-hidden', 'true');
  const pillLabel = doc.createElement('span');
  pillLabel.className = 'oko-now-label';
  pillLabel.textContent = translate('now.title');
  const pillCount = doc.createElement('span');
  pillCount.className = 'oko-now-count';
  pill.append(dot, pillLabel, pillCount);

  const list = doc.createElement('ul');
  list.id = 'oko-now-list';
  list.className = 'oko-now-list';
  list.hidden = true;

  root.append(pill, list);
  doc.body.append(root);

  let items = [];
  let lastSig = '';
  /** Posledná dobrá odpoveď každého zdroja — pri výpadku sa ukáže ako zastaraná. */
  const lastGood = {};
  let timer = null;
  let destroyed = false;
  let inFlight = null;
  /** Obrázok k hláseniu podľa id položky: objekt, null (nenašiel sa) alebo chýba (ešte sa nehľadal). */
  const reportMedia = {};
  /** Body obcí SR (až keď ich treba) a pamäť videných z MINULEJ návštevy — počas tejto sa nemení. */
  let skPoints = null;
  const readSeen = () => { try { return parseSeen(storage?.getItem?.(NOW_SEEN_STORAGE_KEY)); } catch { return null; } };
  const seenBaseline = readSeen();
  /** Zapíše, že návštevník súčasné položky videl (rozbalil zoznam). Nabudúce už nebudú „nové". */
  const markSeen = () => {
    if (!items.length) return;
    try { storage?.setItem?.(NOW_SEEN_STORAGE_KEY, serializeSeen(nextSeen(readSeen(), items, now()))); } catch { /* súkromné okno, plné úložisko */ }
  };

  const isOpen = () => !list.hidden;
  /**
   * Je pás práve vykreslený (neskrýva ho style.css ani `hidden`)? Cez getClientRects, NIE offsetParent: ten je pri
   * `position: fixed` v Chrome a Safari vždy null, takže pás si od vydania 0de930db myslel, že je skrytý, a Escape
   * nezastavil (zrušil aj sledovanie letu) ani nevrátil fokus — nález kontroly 2026-11-27. Falošný DOM bez
   * getClientRects sa berie ako vykreslený.
   */
  const rendered = () => (typeof root.getClientRects === 'function' ? root.getClientRects().length > 0 : true);
  const collapse = ({ refocus = false } = {}) => {
    if (list.hidden) return;
    // Najprv fokus, potom skrytie: prvok skrytý s fokusom by ho pustil na <body>.
    if (refocus) pill.focus?.();
    list.hidden = true;
    pill.setAttribute('aria-expanded', 'false');
  };
  /**
   * Položky, ktoré návštevník v TEJTO návšteve už videl v rozbalenom zozname. Pilulka ich prestane počítať ako
   * nové (ako odznak neprečítaných); čip NOVÉ v riadku ostáva, aby pri ďalšom otvorení vedel, čo pribudlo.
   */
  const acknowledged = new Set();
  const syncPill = () => {
    // Podľa kľúčov videného, nie id: id otrasu sa zmení, keď pribudne riešenie druhého zdroja.
    const newCount = items.filter((item) => isNewItem(item, seenBaseline) && !nowSeenKeys(item).some((key) => acknowledged.has(key))).length;
    pillCount.textContent = newCount
      ? translate(newCount === 1 ? 'now.badge.new.one' : newCount <= 4 ? 'now.badge.new.few' : 'now.badge.new.many', { n: newCount })
      : String(items.length);
    pill.className = newCount ? 'oko-now-pill has-new' : 'oko-now-pill';
  };
  /** Návštevník súčasné položky vidí v rozbalenom zozname: zapísať do pamäte a prestať ich počítať na pilulke. */
  const acknowledge = () => {
    markSeen();
    for (const item of items) for (const key of nowSeenKeys(item)) acknowledged.add(key);
    syncPill();
  };
  /**
   * Dá sa pás práve otvoriť? Skúša sa s odkrytým zoznamom: zbalenú pilulku skrýva aj riadok načítavania, otvorený
   * zoznam nie — ale téma na telefóne, uvítanie, výsuv, rám KARTA či kokpit skrývajú pás celý.
   */
  const canShow = () => {
    if (!items.length) return false;
    if (!list.hidden) return rendered();
    list.hidden = false;
    const ok = rendered();
    list.hidden = true;
    return ok;
  };
  /**
   * @param {{focus?: boolean}} [o] `focus` presunie fokus na prvý riadok (otvorenie z palety klávesnicou).
   * @returns {boolean} otvoril sa? Kde je pás skrytý, neotvorí sa: zoznam by nebolo vidno, a pritom by skryl čip
   *   témy (pravidlo :has v style.css) a zapísal položky ako videné.
   */
  const expand = ({ focus = false } = {}) => {
    if (!canShow()) return false;
    list.hidden = false;
    pill.setAttribute('aria-expanded', 'true');
    acknowledge();
    void loadMedia();
    if (focus) { try { list.children[0]?.children[0]?.focus?.(); } catch { /* fokus je doplnok */ } }
    return true;
  };

  /** Náhľad vpravo v riadku: obrázok alebo video zo zdroja (odkaz na zdroj), inak mapka miesta. */
  const buildThumb = (item) => {
    const media = reportMedia[item.id];
    if (media) {
      const link = doc.createElement('a');
      link.className = media.kind === 'video' ? 'oko-now-media is-video' : 'oko-now-media';
      link.href = media.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', translate(media.kind === 'video' ? 'now.media.video' : 'now.media.photo', { name: media.channel }));
      const img = doc.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = `${NOW_IMG_PROXY}?url=${encodeURIComponent(media.thumb)}`;
      // Náhľad sa nenačítal: položka sa vráti k mapke (prázdny rámček by vyzeral ako chyba stránky).
      img.addEventListener?.('error', () => { reportMedia[item.id] = null; render(); });
      link.append(img);
      if (media.kind === 'video') {
        const play = doc.createElement('span');
        play.className = 'oko-now-media-play';
        play.setAttribute('aria-hidden', 'true');
        link.append(play);
      }
      return link;
    }
    const map = nowItemMap(item);
    if (!map) return null;
    // Mapka je ozdoba riadku: ťuknutie cez ňu prejde na tlačidlo riadku (style.css pointer-events: none).
    const box = doc.createElement('div');
    box.className = 'oko-now-media is-map';
    box.setAttribute('aria-hidden', 'true');
    // Dlaždice sú rozložené pre plný rozmer náhľadu; vnútorná vrstva drží stred mapky v strede aj v menšom
    // rámčeku na telefóne (inak by sa Slovensko orezalo sprava).
    const layer = doc.createElement('div');
    layer.className = 'oko-now-map';
    box.append(layer);
    const { tiles, marker } = mapThumbTiles(map);
    for (const tile of tiles) {
      const img = doc.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.setAttribute('style', `left:${tile.left}px;top:${tile.top}px`);
      img.src = NOW_TILE_URL.replace('{z}', () => String(tile.z)).replace('{x}', () => String(tile.x)).replace('{y}', () => String(tile.y));
      layer.append(img);
    }
    if (map.marker) {
      const pin = doc.createElement('span');
      pin.className = 'oko-now-media-pin';
      pin.setAttribute('style', `left:${marker.left}px;top:${marker.top}px`);
      layer.append(pin);
    }
    return box;
  };

  /** Dotiahne obrázok k rannému hláseniu (raz na položku, len keď je zoznam otvorený). */
  const loadMedia = async () => {
    for (const item of items) {
      const day = reportMediaDay(item);
      if (!day || item.id in reportMedia) continue;
      reportMedia[item.id] = null;
      try {
        const payload = await fetchJson(`${NOW_MEDIA_ENDPOINT}?from=${day}&to=${day}`);
        if (!payload || typeof payload !== 'object') { delete reportMedia[item.id]; continue; } // skúsi sa pri ďalšom rozbalení
        reportMedia[item.id] = pickReportMedia(payload.media, item.timeMs);
      } catch { delete reportMedia[item.id]; continue; }
      if (reportMedia[item.id] && !destroyed) render();
    }
  };

  const render = () => {
    const nowMs = now();
    const texts = items.map((item) => nowItemText(item, translate, { lang: lang(), nowMs }));
    const fresh = items.map((item) => isNewItem(item, seenBaseline));
    // Podpis z toho, čo sa naozaj kreslí (aj „pred 12 min") — bez zmeny sa riadky nevymieňajú.
    const sig = JSON.stringify(items.map((item, i) => [item.id, item.state, item.sourceUrl, item.sourceLabel, texts[i], reportMedia[item.id]?.thumb || '', fresh[i]]));
    if (sig === lastSig) return;
    lastSig = sig;

    const active = doc.activeElement;
    const hadFocus = Boolean(active && list.contains?.(active));
    const focusId = hadFocus ? (active.parent ?? active.parentElement)?.dataset?.nowId ?? null : null;
    const focusWasSrc = hadFocus && String(active.className || '').includes('oko-now-src');
    const scroll = list.scrollTop;
    let refocusTarget = null;
    let usesMap = false;

    list.textContent = '';
    items.forEach((item, index) => {
      const text = texts[index];
      const li = doc.createElement('li');
      li.className = 'oko-now-item';
      li.dataset.nowId = item.id;
      li.dataset.nowKind = item.kind;
      li.dataset.nowState = item.state;

      const row = doc.createElement('button');
      row.type = 'button';
      row.className = 'oko-now-row';
      const title = doc.createElement('span');
      title.className = 'oko-now-row-title';
      title.textContent = text.title;
      const meta = doc.createElement('span');
      meta.className = 'oko-now-row-meta';
      meta.textContent = text.meta;
      row.append(title, meta);
      if (fresh[index]) {
        const chip = doc.createElement('span');
        chip.className = 'oko-now-chip is-new';
        chip.textContent = translate('now.chip.new');
        row.append(chip);
      }
      text.chips.forEach((chipText, chipIndex) => {
        const chip = doc.createElement('span');
        // Čip ZASTARANÉ je vždy prvý (nowItemText) — vlastná trieda, nie poradie v DOM.
        chip.className = item.state === 'stale' && chipIndex === 0 ? 'oko-now-chip is-stale' : 'oko-now-chip';
        chip.textContent = chipText;
        row.append(chip);
      });
      row.addEventListener('click', () => {
        collapse({ refocus: true });
        const run = actions[item.focus?.type];
        if (typeof run === 'function') { try { run(item.focus, item); } catch { /* akcia nikdy nezhodí stránku */ } }
      });
      li.append(row);

      let src = null;
      if (item.sourceUrl) {
        src = doc.createElement('a');
        src.className = 'oko-now-src';
        src.href = item.sourceUrl;
        src.target = '_blank';
        src.rel = 'noopener noreferrer';
        src.textContent = translate('now.source', { name: item.sourceLabel });
        li.append(src);
      }
      const thumb = buildThumb(item);
      if (thumb) { li.className = 'oko-now-item has-media'; li.append(thumb); usesMap = usesMap || String(thumb.className).includes('is-map'); }
      if (hadFocus && focusId === item.id) refocusTarget = focusWasSrc && src ? src : row;
      list.append(li);
    });
    // Mapky sú z dlaždíc OpenStreetMap — autorstvo musí byť vidno pri nich, nielen v kreditoch glóbusu.
    // Incidenty UKMTO sú pod Open Government Licence — tá žiada uviesť zdroj aj licenciu.
    const credits = [];
    if (usesMap) credits.push(translate('now.map-credit'));
    if (items.some((item) => item.kind === 'ukmto')) credits.push(translate('now.ukmto-credit'));
    if (credits.length) {
      const credit = doc.createElement('li');
      credit.className = 'oko-now-credit';
      credit.textContent = credits.join(' · ');
      list.append(credit);
    }
    // Vracajúci sa návštevník vidí na pilulke, koľko položiek pribudlo; inak celkový počet. Položka, ktorá pribudla
    // pri OTVORENOM zozname, je hneď videná (inak by pilulka hlásila „1 nová" nad zoznamom, v ktorom ju vidno).
    if (isOpen() && items.length) acknowledge(); else syncPill();
    root.hidden = items.length === 0;
    if (!items.length) { collapse(); return; }
    if (Number.isFinite(scroll)) list.scrollTop = scroll;
    if (hadFocus) (refocusTarget || pill).focus?.();
  };

  const load = async () => {
    if (destroyed) return items;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const entries = await Promise.all(Object.entries(NOW_ENDPOINTS).map(async ([key, url]) => {
        try { return [key, await fetchJson(url)]; } catch { return [key, null]; }
      }));
      if (destroyed) return items;
      const feeds = {};
      for (const [key, payload] of entries) {
        if (payload && typeof payload === 'object') { lastGood[key] = payload; feeds[key] = payload; }
        // Zdroj neodpovedal: posledná dobrá odpoveď ostáva, ale ako zastaraná. Časové okná výberu ju aj tak
        // časom vyradia (otras po 24 h, výstraha po skončení, hlásenie po 30 h).
        else if (lastGood[key]) feeds[key] = { ...lastGood[key], stale: true };
      }
      // Body obcí SR (~35 KB) len keď je v dosahu Slovenska kandidát — bežný deň sa nesťahujú vôbec.
      if (!skPoints && skPointsUrl && needsSkPoints(feeds, now())) {
        try {
          const points = slovakiaPointsFromObce(await fetchJson(skPointsUrl));
          if (points.length) skPoints = points;
        } catch { /* skúsi sa pri ďalšej obnove */ }
        if (destroyed) return items;
      }
      items = buildNowItems(feeds, now(), { skPoints });
      render();
      return items;
    })();
    try { return await inFlight; } finally { inFlight = null; }
  };

  pill.addEventListener('click', () => { if (isOpen()) collapse(); else expand(); });
  const onKey = (event) => {
    if (event?.key !== 'Escape' || !isOpen()) return;
    // V režimoch, kde pás style.css skrýva, Escape neberie (len sa potichu zbalí).
    if (!rendered()) { collapse(); return; }
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    collapse({ refocus: true });
  };
  const onPointer = (event) => { if (isOpen() && !root.contains?.(event?.target)) collapse(); };
  const onVisible = () => { if (doc.hidden === false) void load(); };
  // Zachytávacia fáza: beží pred poslucháčmi Escape na dokumente (sledovanie letu, karty, výsuv).
  doc.addEventListener?.('keydown', onKey, true);
  doc.addEventListener?.('pointerdown', onPointer, true);
  doc.addEventListener?.('visibilitychange', onVisible);

  const start = () => {
    void load();
    // Na pozadí sa nič nesťahuje; po návrate na kartu sa zoznam obnoví hneď (onVisible).
    timer = (win?.setInterval ?? setInterval)(() => { if (doc.hidden !== true) void load(); }, NOW_REFRESH_MS);
  };

  return {
    start,
    load,
    items: () => items.slice(),
    isOpen,
    canShow,
    expand,
    collapse,
    destroy() {
      destroyed = true;
      if (timer != null) (win?.clearInterval ?? clearInterval)(timer);
      doc.removeEventListener?.('keydown', onKey, true);
      doc.removeEventListener?.('pointerdown', onPointer, true);
      doc.removeEventListener?.('visibilitychange', onVisible);
      root.remove?.();
    },
  };
}
