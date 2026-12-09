// Čitateľnosť písma (2026-12-09, krok 2 auditu UI): texty, ktoré návštevník vidí v bežných stavoch, majú
// najmenej 10 px. Meranie v prehliadači (počítač 1440×900 aj telefón 390×844: úvod, vrstvy, počasie, panel
// Ukrajiny, vizuálne predvoľby, výsuvy) našlo 6,2–9,5 px v hlasovom doku, čipoch vrstiev, paneli Ukrajiny,
// správach a cenách ropy. Tento test stráži, aby sa tam drobné písmo nevrátilo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');

/** Posledná deklarácia veľkosti písma (px) v bloku s presnou hlavičkou na vlastnom riadku, alebo v jednoriadkovom pravidle. */
function lastFontPx(header) {
  const sizes = [];
  for (const m of css.matchAll(new RegExp(`(?:^|\\n)${header.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))) {
    for (const d of m[1].matchAll(/(?:font-size|font)\s*:\s*[^;]*?(\d+(?:\.\d+)?)px/g)) sizes.push(Number(d[1]));
  }
  return sizes.length ? sizes.at(-1) : null;
}

test('čipy vrstiev, prepínače panelov, zdroj mapy a panel Ukrajiny majú najmenej 10 px', () => {
  for (const sel of [
    '.data-toggle-chip', '.panel-layer-toggle', '.map-source-heading', '.map-stack-chip', '.map-stack-chip--variant', '.pp-stack-status',
    '.ukraine-counts', '.ukraine-dir', '.ukraine-note', '.ukraine-dir-count', '.ukraine-report-strikes', '.ukraine-report-link',
    '.ukraine-report-source', '.ukraine-dircard-gs', '.ukraine-dircard-unit', '.ukraine-dircard-axis', '.ukraine-dircard-stats',
    '.ukraine-dircard-places-title', '.ukraine-dircard-dim', '.ukraine-dircard-status', '.ukraine-dircard-note', '.energy-subhead',
  ]) {
    const px = lastFontPx(sel);
    assert.ok(px !== null, `${sel}: pravidlo s veľkosťou písma existuje`);
    assert.ok(px >= 10, `${sel}: ${px} px`);
  }
});

// 2026-12-09: kontrola naostro po vydaní (nový návštevník bez uloženej voľby) našla 8–9,5 px v lište súhlasu,
// v odznaku BETA pri názve a v ukazovateľoch načítania dopravy a kamier — prvé meranie ich nevidelo,
// lebo bežalo s už uloženou voľbou súhlasu a ukazovatele sú viditeľné len počas načítania.
test('lišta súhlasu, odznak BETA pri názve a ukazovatele načítania majú najmenej 10 px', () => {
  // + tlačidlo „Kartičky" v nadpise zóny KONFLIKTY (vidí ho len vlastník; 8,5 px → 10 px, 2026-12-10)
  for (const sel of ['.oko-consent-status', '.oko-consent-tile-name', '.oko-consent-tile-value', '.beta-badge', '#traffic-sync-chip,\n#cctv-sync-chip',
    '#left-panel-stack > .lane-zone > .oko-conflicts-launch', 'body.oko-mobile #oko-consent .oko-consent-policy']) {
    const px = lastFontPx(sel);
    assert.ok(px !== null, `${sel}: pravidlo s veľkosťou písma existuje`);
    assert.ok(px >= 10, `${sel}: ${px} px`);
  }
});

test('dolný dok: hlas, popisy a štýly najmenej 10 px — jeden blok na konci prebije staršie vrstvy (rem, médiá)', () => {
  const at = css.indexOf('Čitateľnosť písma v doku (2026-12-09');
  const icons = css.indexOf('Ikony Material Symbols Outlined — vlastný výrez');
  assert.ok(at > 0 && at < icons, 'blok je pred sekciou ikon (tá musí ostať posledná)');
  // posledné pravidlá doku nesmú byť za týmto blokom
  const block = css.slice(at, icons);
  for (const sel of ['#command-dock #gev-voice-status', '#command-dock #gev-voice-detail', '#command-dock .gev-mic-label',
    '#command-dock .location-toolbar-label', '#command-dock .panel-title', '#command-dock .btn-label', '#command-dock .gev-voice-tier-btn', '#command-dock .gev-voice-cost-value']) {
    assert.ok(block.includes(sel), sel);
    assert.equal(css.lastIndexOf(`${sel} {`) < at || css.lastIndexOf(`${sel},`) < at || css.lastIndexOf(`${sel} {`) > at, true);
  }
  for (const m of block.matchAll(/font-size:\s*(\d+(?:\.\d+)?)(px|rem)/g)) {
    const px = m[2] === 'rem' ? Number(m[1]) * 16 : Number(m[1]);
    assert.ok(px >= 10, `${m[0]}`);
  }
  // „HLAS PRIPRAVENÝ" pri 10 px potrebuje širší hlas: základ 10,75 rem, pod 900 px pôvodných 8,75 rem
  // (len max-width — test kreditov creditAttribution.test.mjs iné podmienky médií pre dok nemodeluje).
  assert.match(css, /#command-dock \{\n  \/\* 2026-12-09: 8,75 → 10,75 rem[^*]*\*\/\n  --dock-voice-width: 10\.75rem;/);
  assert.match(css, /@media \(max-width: 900px\) \{[^@]*#command-dock \{\n    --dock-voice-width: 8\.75rem;\n  \}\n\}/);
  assert.doesNotMatch(css, /min-width: 901px/);
  // za blokom už nijaké pravidlo doku s menším písmom
  const after = css.slice(icons);
  assert.doesNotMatch(after, /#command-dock[^{]*\{[^}]*font-size:\s*(?:[0-9](?:\.\d+)?px|0\.[0-5]\d*rem)/);
});

test('štýly vložené z JS: správy a ceny ropy bez písma pod 10 px (okrem znaku prehrávania v krúžku)', () => {
  for (const rel of ['./conflictBulletin.js', './oilPriceChip.js']) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    const small = [...src.matchAll(/\.([a-z0-9-]+)\{[^}]*font-size:(\d+(?:\.\d+)?)px/g)]
      .filter((m) => Number(m[2]) < 10)
      .map((m) => m[1]);
    assert.deepEqual(small.filter((cls) => cls !== 'oko-bul-play'), [], rel);
  }
});
