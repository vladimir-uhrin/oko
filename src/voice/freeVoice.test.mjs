// Bezplatný hlas (2026-10-05): rozklad vety na zámer a vykonanie cez tie isté akcie ako platený hlas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVoiceIntent, layerFromWords } from './freeVoiceIntents.js';
import { createFreeVoice, describeTrackedForSpeech, queryVariants } from './freeVoice.js';

test('vety → zámery: miesto s diakritikou, vrstvy, sledovanie, kamera, rádio, kokpit, front, mapa', () => {
  const cases = [
    ['Choď do Košíc', { type: 'go', query: 'Košíc' }],
    ['ukáž mi Bratislavu, prosím', { type: 'go', query: 'Bratislavu' }],
    ['Zapni lode', { type: 'layer', on: true, layerId: 'ais-live-vessels', name: 'lode' }],
    ['vypni lietadlá', { type: 'layer', on: false, layerId: 'flights', name: 'lietadla' }],
    ['ukáž vojenské lietadlá', { type: 'layer', on: true, layerId: 'military', name: 'vojenske lietadla' }],
    ['Sleduj Ruslana', { type: 'track', query: 'Ruslana' }],
    ['sleduj lietadlo ADB3017', { type: 'track', query: 'ADB3017' }],
    ['priblíž trochu', { type: 'zoom', direction: 'in', amount: 'little' }],
    ['Oddiaľ veľa', { type: 'zoom', direction: 'out', amount: 'lot' }],
    ['celý svet', { type: 'globe' }],
    ['prestaň sledovať', { type: 'stop-tracking' }],
    ['čo je to?', { type: 'describe' }],
    ['pusti rádio', { type: 'radio', action: 'play' }],
    ['vypni rádio', { type: 'radio', action: 'stop' }],
    ['hlasitosť 30', { type: 'radio', action: 'volume', volumePct: 30 }],
    ['opusti kokpit', { type: 'cockpit', action: 'exit' }],
    ['Pokrovský smer', { type: 'front', name: 'pokrovsky' }],
    ['dejisko Gaza', { type: 'theatre', name: 'gaza' }],
    ['ukáž dejisko Južný Libanon', { type: 'theatre', name: 'juzny libanon' }],
    ['Blízky východ', { type: 'theatre', name: 'overview' }],
    ['obyčajná mapa', { type: 'command', id: 'view:osm' }],
    ['stop', { type: 'stop-voice' }],
    ['Hormuz', { type: 'go', query: 'Hormuz' }],
    ['nájdi UR-82072', { type: 'go', query: 'UR-82072' }],
  ];
  for (const [heard, intent] of cases) assert.deepEqual(parseVoiceIntent(heard), intent, heard);
  assert.equal(parseVoiceIntent('   '), null);
  assert.equal(layerFromWords('požiare'), 'local-firms');
  assert.equal(layerFromWords('Bratislava'), null);
});

test('skloňovanie: „Ruslana" skúsi aj „Ruslan"; čísla sa nemenia', () => {
  assert.deepEqual(queryVariants('Ruslana'), ['Ruslana', 'Ruslan']);
  assert.deepEqual(queryVariants('ADB3017'), ['ADB3017']);
  assert.deepEqual(queryVariants(''), []);
});

test('popis sledovaného lietadla na prečítanie', () => {
  const t = (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k);
  assert.equal(describeTrackedForSpeech(null, t), 'voice.free.nothing-tracked');
  assert.equal(describeTrackedForSpeech({ callsign: 'ADB3017', typeName: 'An-124', altitudeM: 9144, route: { origin: { city: 'Baku' }, destination: { city: 'Bratislava' } } }, t),
    'ADB3017, An-124, voice.free.altitude:{"m":9100}, voice.free.route:{"from":"Baku","to":"Bratislava"}');
});

function fakeUi() {
  const node = () => ({ textContent: '', title: '', dataset: {}, hidden: false, classList: { remove() {} } });
  return { root: node(), status: node(), detail: node(), errorDetail: node(), costValue: node(), tierButton: node(), helpDetail: node() };
}
function setup({ resolvers = {} } = {}) {
  const calls = []; const enabled = new Map(); const spoken = [];
  const ui = fakeUi();
  const v = createFreeVoice({
    ui, translate: (k, p) => (p ? `${k}:${Object.values(p).join('|')}` : k),
    run: async (name, args) => { calls.push([name, args]); return { ok: true }; },
    dataManager: { setEnabled: (id, on) => enabled.set(id, on) },
    SpeechRecognitionImpl: null,
    synth: { cancel() {}, getVoices: () => [], speak: (u) => { spoken.push(u.text); } },
    Utterance: function Utterance(text) { this.text = text; },
  });
  v.setResolvers(resolvers);
  return { v, ui, calls, enabled, spoken };
}

test('vykonanie: vrstva, kamera, sledovanie (aj po skloňovaní), scéna z palety, miesto, nerozumel', async () => {
  const ran = [];
  const geocoded = [];
  const { v, calls, enabled, spoken, ui } = setup({ resolvers: {
    commands: () => [{ id: 'layer:ais-live-vessels', label: 'Živé plavidlá AIS', run() {} }, { id: 'scene:hormuz', label: 'Hormuzský prieliv', run: () => ran.push('hormuz') }],
    aircraft: (q) => (q === 'Ruslan' ? [{ id: 'ac:508035', label: 'ADB3017 · Antonov An-124 Ruslan', run: () => ran.push('ruslan') }] : []),
    aircraftWorld: async () => [],
    geocode: async (q) => { geocoded.push(q); return q === 'Xyzzy' ? false : 'Košice, Košický kraj, Slovensko'; },
  } });
  assert.equal(await v.handleText('zapni lode'), 'voice.free.layer-on:Živé plavidlá AIS');
  assert.equal(enabled.get('ais-live-vessels'), true);
  assert.equal(ui.root.dataset.status, 'idle');
  await v.handleText('priblíž');
  assert.deepEqual(calls.at(-1), ['adjust_camera_zoom', { direction: 'in', amount: 'medium' }]);
  assert.equal(await v.handleText('sleduj Ruslana'), 'voice.free.tracking:ADB3017 · Antonov An-124 Ruslan');
  assert.equal(await v.handleText('Hormuz'), 'voice.free.done:Hormuzský prieliv');
  assert.equal(await v.handleText('choď do Košíc'), 'voice.free.flying:Košice', 'odpoveď nesie nájdený názov, nie tvar z vety');
  assert.deepEqual(geocoded, ['Košíc']);
  assert.equal(await v.handleText('choď na Xyzzy'), 'voice.free.not-found:Xyzzy');
  assert.deepEqual(ran, ['ruslan', 'hormuz']);
  assert.equal(spoken.at(-1), 'voice.free.not-found:Xyzzy', 'odpoveď zaznie nahlas');
  // Neznámy objekt na sledovanie → akcia track_entity (lode, satelity), ako platený hlas.
  await v.handleText('sleduj ISS');
  assert.deepEqual(calls.at(-1), ['track_entity', { query: 'ISS' }]);
});

test('sledovanie lode: vypnuté a neprehľadané lode nie sú „nenašiel som"; odpoveď menuje nájdenú loď (2026-10-16)', async () => {
  // Lode sú predvolene vypnuté (d421beb). track_entity ich samo zapne; keď sa to nepodarí a lode
  // ostanú preskočené (skippedDisabled), „X som nenašiel" by bola nepravda.
  let next = null;
  const v = createFreeVoice({
    ui: fakeUi(), translate: (k, p) => (p ? `${k}:${Object.values(p).join('|')}` : k),
    run: async (name) => (name === 'track_entity' ? next : { ok: true }),
    SpeechRecognitionImpl: null, synth: null, Utterance: null,
  });
  v.setResolvers({ aircraft: () => [], aircraftWorld: async () => [] });

  next = { ok: false, action: 'track_entity', error: 'Nothing matched "EVER GIVEN" (disabled layers skipped: ais-live-vessels)', skippedDisabled: ['ais-live-vessels'] };
  assert.equal(await v.handleText('sleduj loď EVER GIVEN'), 'voice.free.ships-off:EVER GIVEN');

  next = { ok: false, action: 'track_entity', error: 'Nothing matched "EVER GIVEN" (the ships layer was switched on to search it, then switched back off)', skippedDisabled: [] };
  assert.equal(await v.handleText('sleduj loď EVER GIVEN'), 'voice.free.not-found:EVER GIVEN', 'lode prehľadané → pravdivé „nenašiel som"');

  next = { ok: true, action: 'track_entity', kind: 'vessel', label: 'EVER GIVEN', enabledLayerId: 'ais-live-vessels', error: null };
  assert.equal(await v.handleText('sleduj loď ever'), 'voice.free.tracking:EVER GIVEN', 'meno sledovanej lode, nie tvar z vety');
});

test('bez Web Speech API: jasná chyba, nič sa nespustí; pilulka ukazuje ZADARMO bez voľby modelu', () => {
  const { v, ui } = setup();
  v.applyUi();
  assert.equal(ui.costValue.textContent, 'voice.free.cost');
  assert.equal(ui.tierButton.hidden, true);
  v.toggle();
  assert.equal(v.isActive(), false);
  assert.equal(ui.root.dataset.status, 'error');
  assert.equal(ui.detail.textContent, 'voice.free.unsupported');
});

test('rozpoznávanie: klik počúva a reštartuje po pauze, medzerník je vysielačka, zakázaný mikrofón = chyba, 90 s ticha vypne', async () => {
  const instances = [];
  class FakeRecognition {
    constructor() { instances.push(this); this.started = 0; this.aborted = 0; this.stopped = 0; }
    start() { this.started++; } abort() { this.aborted++; } stop() { this.stopped++; }
  }
  const timers = [];
  let clock = 0;
  const ui = fakeUi();
  const heard = [];
  const v = createFreeVoice({ ui, translate: k => k, run: async (name, args) => { heard.push([name, args]); return { ok: true }; },
    SpeechRecognitionImpl: FakeRecognition, synth: null, Utterance: null, lang: () => 'sk-SK',
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, now: () => clock });
  v.toggle();
  assert.equal(v.isActive(), true);
  assert.equal(instances[0].continuous, true);
  assert.equal(instances[0].lang, 'sk-SK');
  assert.equal(ui.root.dataset.status, 'listening');
  // Konečný výsledok sa vykoná.
  instances[0].onresult({ resultIndex: 0, results: [Object.assign([{ transcript: 'priblíž' }], { isFinal: true })] });
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(heard[0], ['adjust_camera_zoom', { direction: 'in', amount: 'medium' }]);
  // Prehliadač ukončí rozpoznávanie po pauze → reštart.
  instances[0].onend();
  timers.find(t => t.ms === 250).fn();
  assert.equal(instances.length, 2);
  // 90 s ticha → mikrofón sa vypne sám.
  clock = 91_000;
  timers.find(t => t.ms === 5000).fn();
  assert.equal(v.isActive(), false);
  assert.equal(ui.detail.textContent, 'voice.free.idle-off');
  // Medzerník: počúva len kým je dole.
  v.pushStart();
  const pushRec = instances.at(-1);
  assert.equal(pushRec.continuous, false);
  v.pushEnd();
  assert.equal(pushRec.stopped, 1);
  assert.equal(v.isActive(), false);
  // Zakázaný mikrofón.
  v.toggle();
  instances.at(-1).onerror({ error: 'not-allowed' });
  assert.equal(v.isActive(), false);
  assert.equal(ui.detail.textContent, 'voice.free.mic-denied');
});

test('sledovanie s druhom (2026-10-16): „sleduj loď X" / „track ship X" = len lode; bez druhu žiadny druh', () => {
  assert.deepEqual(parseVoiceIntent('sleduj loď EVER GIVEN'), { type: 'track', query: 'EVER GIVEN', kind: 'vessel' });
  assert.deepEqual(parseVoiceIntent('track ship EVER GIVEN'), { type: 'track', query: 'EVER GIVEN', kind: 'vessel' });
  assert.deepEqual(parseVoiceIntent('follow the ship EVER GIVEN'), { type: 'track', query: 'EVER GIVEN', kind: 'vessel' });
  assert.deepEqual(parseVoiceIntent('sleduj ISS'), { type: 'track', query: 'ISS' });
  assert.deepEqual(parseVoiceIntent('sleduj lietadlo OKVOK'), { type: 'track', query: 'OKVOK' });
  assert.deepEqual(parseVoiceIntent('track plane UAL428'), { type: 'track', query: 'UAL428' });
});

test('dejisko (etapa 7): „dejisko Gaza" spustí show_theatre a odpoveď menuje dejisko; nenájdené poctivo', async () => {
  const calls = [];
  const v = createFreeVoice({
    ui: fakeUi(), translate: (k, p) => (p ? `${k}:${Object.values(p).join('|')}` : k),
    run: async (name, args) => { calls.push([name, args]); return args.theatreId === 'gaza' ? { ok: true, theatre: 'Gaza' } : { ok: false }; },
    dataManager: { setEnabled() {} }, SpeechRecognitionImpl: null,
    synth: { cancel() {}, getVoices: () => [], speak() {} }, Utterance: function Utterance(text) { this.text = text; },
  });
  v.setResolvers({});
  assert.equal(await v.handleText('dejisko Gaza'), 'voice.free.theatre:Gaza');
  assert.deepEqual(calls.at(-1), ['show_theatre', { action: 'show', theatreId: 'gaza' }]);
  assert.equal(await v.handleText('dejisko Atlantída'), 'voice.free.not-found:atlantida');
});

test('čipy hlasom (2026-11-07): „len ropovody", „vypni ropovody", „zapni vedenia 400 kV", „len HVDC"; holé „plynovody" ostáva celou vrstvou', () => {
  assert.deepEqual(parseVoiceIntent('len ropovody'), { type: 'layer-option', mode: 'only', on: true, layerId: 'gas-pipelines', params: { gas: false, oil: true }, labelKey: 'gas.pipeline-chip-oil', name: 'ropovody' });
  assert.deepEqual(parseVoiceIntent('Ukáž iba plynovody'), { type: 'layer-option', mode: 'only', on: true, layerId: 'gas-pipelines', params: { gas: true, oil: false }, labelKey: 'gas.pipeline-chip-gas', name: 'plynovody' });
  assert.deepEqual(parseVoiceIntent('vypni ropovody'), { type: 'layer-option', mode: 'off', layerId: 'gas-pipelines', params: { oil: false }, labelKey: 'gas.pipeline-chip-oil', name: 'ropovody' });
  assert.deepEqual(parseVoiceIntent('zapni ropovody'), { type: 'layer-option', mode: 'on', on: true, layerId: 'gas-pipelines', params: { oil: true }, labelKey: 'gas.pipeline-chip-oil', name: 'ropovody' });
  assert.deepEqual(parseVoiceIntent('zapni vedenia 400 kV'), { type: 'layer-option', mode: 'on', on: true, layerId: 'local-energy', params: { ehv: true }, labelKey: 'power.chip-ehv', name: 'vedenia 400 kv' });
  assert.deepEqual(parseVoiceIntent('len HVDC'), { type: 'layer-option', mode: 'only', on: true, layerId: 'local-energy', params: { ehv: false, hv: false, dc: true }, labelKey: 'power.chip-dc', name: 'hvdc' });
  assert.deepEqual(parseVoiceIntent('vypni 220 kV'), { type: 'layer-option', mode: 'off', layerId: 'local-energy', params: { hv: false }, labelKey: 'power.chip-hv', name: '220 kv' });
  assert.deepEqual(parseVoiceIntent('zapni plynovody'), { type: 'layer', on: true, layerId: 'gas-pipelines', name: 'plynovody' }, 'holé plynovody = vrstva ako doteraz');
  assert.deepEqual(parseVoiceIntent('zapni elektrinu'), { type: 'layer', on: true, layerId: 'local-energy', name: 'elektrinu' });
  assert.equal(layerFromWords('elektrické vedenia'), 'local-energy');
  assert.equal(layerFromWords('sieť vysokého napätia'), 'local-energy');
  // Vodné toky SHMÚ (2026-12-11): rieky, vodné stavy, povodne; priehrady ostávajú priehradami.
  assert.equal(layerFromWords('rieky'), 'shmu-hydro');
  assert.equal(layerFromWords('vodné stavy'), 'shmu-hydro');
  assert.equal(layerFromWords('povodne'), 'shmu-hydro');
  assert.equal(layerFromWords('hladina Dunaja'), 'shmu-hydro');
  assert.equal(layerFromWords('river levels'), 'shmu-hydro');
  assert.equal(layerFromWords('priehrady'), 'local-dams');
  assert.deepEqual(parseVoiceIntent('zapni rieky'), { type: 'layer', on: true, layerId: 'shmu-hydro', name: 'rieky' });
});

test('vykonanie čipu: setLayerParams ako klik; posledný vypnutý čip vypne vrstvu a vráti čipy na všetko', async () => {
  const enabled = new Map(); const params = []; let current = { gas: true, oil: true };
  const v = createFreeVoice({
    ui: fakeUi(), translate: (k, p) => (p ? `${k}:${Object.values(p).join('|')}` : k),
    run: async () => ({ ok: true }),
    dataManager: {
      setEnabled: (id, on) => enabled.set(id, on),
      setLayerParams: (id, p) => { params.push([id, p]); current = { ...current, ...p }; return true; },
      layers: new Map([['gas-pipelines', { module: { getParams: () => ({ ...current }) } }]]),
    },
    SpeechRecognitionImpl: null,
    synth: { cancel() {}, getVoices: () => [], speak() {} },
    Utterance: function Utterance(text) { this.text = text; },
  });
  assert.equal(await v.handleText('len ropovody'), 'voice.free.layer-option-only:gas.pipeline-chip-oil');
  assert.equal(enabled.get('gas-pipelines'), true);
  assert.deepEqual(params.at(-1), ['gas-pipelines', { gas: false, oil: true }]);
  assert.equal(await v.handleText('vypni ropovody'), 'voice.free.layer-off:gas.pipeline-chip-oil', 'po vypnutí ropy by nič neostalo → vrstva preč');
  assert.equal(enabled.get('gas-pipelines'), false);
  assert.deepEqual(params.at(-1), ['gas-pipelines', { gas: true, oil: true }], 'čipy späť na všetko pre ďalšie zapnutie');
  assert.equal(await v.handleText('vypni ropovody'), 'voice.free.layer-option-off:gas.pipeline-chip-oil', 'plyn ostáva → len čip');
  assert.deepEqual(params.at(-1), ['gas-pipelines', { oil: false }]);
});
