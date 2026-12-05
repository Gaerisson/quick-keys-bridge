import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bridge, validateConfig } from '../bridge.mjs';

const surround = ['FL', 'C', 'FR', 'SL', 'SR', 'SW'].map(label => ({ label, active: true }));
const ready = {
  state: 'ready', message: '', value: -4, center: 0,
  main: { value: 42, min: 0, max: 98, offset: -80, unit: 'dB' },
  audio: { source: 'PC', sound: 'Dolby Surround', mute: false, speakers: surround, outputLayout: '5.1' },
  modes: [], sources: [{ index: 4, name: 'PC', selected: true }, { index: 6, name: 'TV Audio', selected: false }],
};

function setup(input = {}) {
  let now = 1_000_000;
  const bridge = new Bridge(() => {}, () => now);
  bridge.configure(validateConfig({ url: 'http://avr.local', ...input }));
  bridge.status = structuredClone(ready);
  bridge.selectDial('sub');
  return { bridge, advance(ms) { now += ms; bridge.tick(); }, frame: () => bridge.frame };
}

test('marks the active dial with ► and shows the other levels as text, never braille', () => {
  const { bridge, frame } = setup();
  assert.deepEqual(frame().labels.slice(0, 3), ['►SUB-4', 'VOL-38dB', 'CTR 0dB']);
  bridge.observeQuickKeys({ radio: 'online', battery: 64 });
  assert.equal(frame().labels[5], '⠀⠇⠂⠆⠀5.1', 'INFOS : plan braille, sans batterie');
  bridge.selectDial('main');
  assert.deepEqual(frame().labels.slice(0, 2), ['SUB -4dB', '►VOL-38']);
  bridge.turn(1);
  assert.equal(frame().labels[1], 'VOL-37.5');
  const percent = setup({ display: 'percent', trimDisplay: 'percent' });
  assert.deepEqual(percent.frame().labels.slice(0, 3), ['►SUB33%', 'VOL 43%', 'CTR 50%']);
  assert.equal('middle' in frame(), false);
});

test('sub and centre can stay in dB while the volume shows a percentage', () => {
  const { bridge, frame } = setup({ display: 'percent', trimDisplay: 'db' });
  assert.deepEqual(frame().labels.slice(0, 3), ['►SUB-4', 'VOL 43%', 'CTR 0dB']);
  assert.equal(frame().trimDisplay, 'db');
  bridge.status = { ...bridge.status, center: 2 };
  bridge.selectDial('sub');
  assert.equal(frame().labels[2], 'CTR +2dB', 'signe + sur les niveaux positifs');
  bridge.press(5);
  assert.deepEqual(frame().labels.slice(5, 7), ['SUB -4dB', 'VOL 43%']);
  assert.equal(validateConfig({ url: 'http://avr.local' }).trimDisplay, 'db', 'dB par défaut');
  assert.throws(() => validateConfig({ url: 'http://avr.local', trimDisplay: 'x' }), /unité/i);
});

test('the INFOS page lists source, signal, output, mode, levels and battery as plain text', () => {
  const { bridge, frame } = setup({ display: 'percent', trimDisplay: 'percent' });
  bridge.status = { ...bridge.status, audio: { ...bridge.status.audio, signal: 'PCM', inputLayout: '5.1' } };
  bridge.observeQuickKeys({ radio: 'online', battery: 64 });
  bridge.press(5);
  assert.equal(frame().page, 'meters');
  assert.deepEqual(frame().labels, ['◄', 'SRC PC', 'PCM 5.1', 'OUT 5.1', 'DOLBY', 'SUB 33%', 'VOL 43%', 'BAT 64%']);
  assert.ok(frame().labels.every(label => !/[⠀-⣿]/.test(label)), 'pas de braille');
});

test('a long press on a dial key resets that level; a short press only selects it', () => {
  const { bridge, advance } = setup({ holdVolume: 40 });
  bridge.press(0);
  advance(300);
  bridge.release(0);
  advance(1000);
  assert.equal(bridge.status.value, -4, 'appui court : aucun changement');
  bridge.press(0);
  advance(800);
  assert.equal(bridge.status.value, 0, 'appui long : sub à 0 dB');
  bridge.release(0);
  bridge.press(1);
  advance(800);
  assert.equal(bridge.status.main.value, 39, 'volume de référence : 40 % de 0–98');
  bridge.release(1);
  const none = setup();
  none.bridge.selectDial('main');
  none.bridge.press(1);
  none.advance(800);
  assert.equal(none.bridge.status.main.value, 42, 'sans volume de référence : rien');
  assert.throws(() => validateConfig({ url: 'http://avr.local', holdVolume: 120 }), /référence/);
});

test('the ring blinks when the Quick Keys battery is at 15 % or less', () => {
  const { bridge, advance, frame } = setup();
  bridge.observeQuickKeys({ radio: 'online', battery: 50 });
  const colors = () => { const seen = new Set(); for (let i = 0; i < 4; i++) { advance(500); seen.add(frame().color); } return [...seen]; };
  assert.deepEqual(colors(), ['#23c9e8']);
  bridge.observeQuickKeys({ radio: 'online', battery: 12 });
  assert.deepEqual(colors().sort(), ['#000000', '#23c9e8'].sort());
});

test('the ring is off in standby, red when muted, and follows the level being set', () => {
  const { bridge, frame } = setup();
  assert.equal(frame().color, '#23c9e8');
  bridge.selectDial('center');
  assert.equal(frame().color, '#4ed9a7');
  bridge.status = { ...bridge.status, audio: { ...bridge.status.audio, mute: true } };
  bridge.selectDial('center');
  assert.equal(frame().color, '#ff2d2d');
  assert.equal(frame().labels[6], '♪ OFF');
  bridge.status = { ...bridge.status, state: 'standby' };
  bridge.selectDial('center');
  assert.equal(frame().color, '#000000');
  assert.equal(frame().brightness, 'low');
});

test('the dial speeds up when spun fast and stays precise when turned slowly', () => {
  const { bridge, advance } = setup();
  bridge.turn(1); advance(300);
  bridge.turn(1); advance(300);
  assert.equal(bridge.status.value, -3);
  bridge.turn(1); advance(80);
  bridge.turn(1); advance(40);
  bridge.turn(1);
  assert.equal(bridge.status.value, -3 + 0.5 + 1 + 2);
});

test('dims the screen after thirty seconds without action to save the battery', () => {
  const { bridge, advance, frame } = setup({ sleep: 10 });
  assert.equal(frame().brightness, 'full');
  assert.equal(frame().sleep, 10);
  advance(29_000);
  assert.equal(frame().brightness, 'full');
  advance(2_000);
  assert.equal(frame().brightness, 'low');
  bridge.turn(1);
  assert.equal(frame().brightness, 'full');
  assert.throws(() => validateConfig({ url: 'http://avr.local', sleep: 7 }), /veille/);
});

test('migrates the removed info pages to the INFOS shortcut and keeps four pages', () => {
  const legacy = validateConfig({ url: 'http://avr.local', layoutVersion: 2, idle: 6, buttons: [{ action: 'show_speakers' }, { action: 'show_input', label: 'IN' }, { action: 'show_audio' }] });
  assert.deepEqual(legacy.buttons.slice(0, 3).map(button => button.action), ['show_info', 'show_info', 'show_info']);
  assert.equal('idle' in legacy, false);
  const { bridge, frame } = setup();
  const visited = [];
  for (let index = 0; index < 4; index++) { visited.push(frame().page); bridge.press(8); }
  assert.deepEqual(visited, ['shortcuts', 'sources', 'sound', 'meters']);
  assert.equal(bridge.selectPage('speakers'), false);
});

test('a stale read-back from the Denon never pulls the dial back', async () => {
  // Mesuré sur l’AVR-X2800H : le volume relu juste après un réglage reste l’ancien ~100 ms.
  let main = 39, previous = 39, setAt = 0, now = 1_000_000;
  const sets = [];
  const denon = {
    async readPower() { return true; },
    async readMain() { const value = now - setAt < 100 ? previous : main; return { value, min: 0, max: 98, offset: -80, unit: 'dB' }; },
    async setMain(value) { sets.push(value); previous = main; main = value; setAt = now; },
    async readSub() { return -4; }, async readCenter() { return 0; },
    async readAudio() { return null; }, async readModes() { return []; }, async readSources() { return []; },
  };
  const bridge = new Bridge(() => {}, () => now, () => denon);
  bridge.configure(validateConfig({ url: 'http://avr.local' }));
  bridge.status = structuredClone({ ...ready, main: { ...ready.main, value: 39 } });
  bridge.selectDial('main');
  for (let index = 0; index < 3; index++) {
    bridge.turn(1);
    now += 150;
    await bridge.refresh(false);
  }
  assert.deepEqual(sets, [39.5, 40, 40.5]);
  assert.equal(bridge.status.main.value, 40.5);
  now += 2000;
  await bridge.refresh(true);
  assert.equal(bridge.status.main.value, 40.5);
});

function fakeDenon(power = true) {
  const runs = [];
  const denon = {
    runs, power,
    async readPower() { return denon.power; },
    async readMain() { return { value: 42, min: 0, max: 98, offset: -80, unit: 'dB' }; },
    async setMain() {}, async setSub() {}, async setCenter() {},
    async readSub() { return -4; }, async readCenter() { return 0; },
    async readAudio() { return null; }, async readModes() { return []; }, async readSources() { return []; },
    async run(action) { runs.push(action); if (action === 'standby') denon.power = false; if (action === 'power_on') denon.power = true; },
  };
  return denon;
}

function linked(input = {}, power = true) {
  const denon = fakeDenon(power);
  const calls = [];
  const homeAssistant = async (ha, service) => { calls.push([ha.entity, service]); };
  const bridge = new Bridge(() => {}, Date.now, () => denon, homeAssistant);
  bridge.configure(validateConfig({ url: 'http://avr.local', ...input }));
  return { bridge, denon, calls };
}

test('shows the Quick Keys battery where VEILLE was, and migrates that key', () => {
  const { bridge } = linked();
  assert.equal(bridge.frame.labels[7], 'BAT —');
  bridge.observeQuickKeys({ radio: 'online', battery: 64 });
  assert.equal(bridge.frame.labels[7], 'BAT 64%');
  bridge.observeQuickKeys({ radio: 'online', battery: 8 });
  assert.equal(bridge.frame.labels[7], 'BAT!8%');
  const old = validateConfig({ url: 'http://avr.local', layoutVersion: 3, buttons: [{}, {}, {}, {}, {}, {}, {}, { action: 'power', label: '' }] });
  assert.equal(old.buttons[7].action, 'battery');
  const named = validateConfig({ url: 'http://avr.local', layoutVersion: 3, buttons: [{}, {}, {}, {}, {}, {}, {}, { action: 'power', label: 'AMPLI' }] });
  assert.equal(named.buttons[7].action, 'power');
});

test('switching the Quick Keys off or on switches the receiver, except on an empty battery', async () => {
  const { bridge, denon } = linked();
  bridge.observeQuickKeys({ radio: null, battery: null });
  bridge.observeQuickKeys({ radio: 'online', battery: 80 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, [], 'premier état connu : aucune action');
  bridge.observeQuickKeys({ radio: 'offline', battery: 80 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['standby']);
  bridge.observeQuickKeys({ radio: 'online', battery: 80 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['standby', 'power_on']);
  bridge.observeQuickKeys({ radio: 'online', battery: 4 });
  bridge.observeQuickKeys({ radio: 'offline', battery: 4 });
  bridge.observeQuickKeys({ radio: 'lost', battery: 4 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['standby', 'power_on'], 'batterie vide ou hors de portée : ampli laissé tel quel');
  const off = linked({ followQuickKeys: false });
  off.bridge.observeQuickKeys({ radio: 'online', battery: 80 });
  off.bridge.observeQuickKeys({ radio: 'offline', battery: 80 });
  await off.bridge.refresh();
  assert.deepEqual(off.denon.runs, []);
});

test('the dongle reports a switched-off Quick Keys as lost for a second before offline', async () => {
  // Relevé sur PX1 : extinction = online → lost (4) → offline (5) une seconde plus tard.
  let now = 1_000_000;
  const denon = fakeDenon();
  const bridge = new Bridge(() => {}, () => now, () => denon, async () => {});
  bridge.configure(validateConfig({ url: 'http://avr.local' }));
  bridge.observeQuickKeys({ radio: 'online', battery: 99 });
  bridge.observeQuickKeys({ radio: 'lost', battery: 99 });
  now += 1000;
  bridge.observeQuickKeys({ radio: 'offline', battery: 99 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['standby']);
  bridge.observeQuickKeys({ radio: 'online', battery: 95 });
  bridge.observeQuickKeys({ radio: 'lost', battery: 95 });
  now += 60_000;
  bridge.observeQuickKeys({ radio: 'offline', battery: 95 });
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['standby', 'power_on'], 'longtemps hors de portée : pas de mise en veille');
});

test('the Set button can toggle a Home Assistant switch that also follows the receiver', async () => {
  const ha = { url: 'http://ha.local:8123', token: 'test-token', entity: 'switch.subwoofer', followAmp: true };
  const { bridge, denon, calls } = linked({ setButton: 'ha_toggle', ha });
  await bridge.refresh();
  bridge.press(8);
  assert.equal(bridge.frame.page, 'shortcuts');
  await bridge.refresh();
  assert.deepEqual(calls, [['switch.subwoofer', 'toggle']]);
  denon.power = false;
  await bridge.refresh();
  assert.deepEqual(calls.at(-1), ['switch.subwoofer', 'turn_off']);
  denon.power = true;
  await bridge.refresh();
  assert.deepEqual(calls.at(-1), ['switch.subwoofer', 'turn_on']);
  assert.equal(calls.length, 3);
  const pages = linked({ ha });
  pages.bridge.press(8);
  assert.equal(pages.bridge.frame.page, 'sources');
  assert.throws(() => validateConfig({ url: 'http://avr.local', ha: { ...ha, entity: 'pas une entité' } }), /entité/i);
  assert.throws(() => validateConfig({ url: 'http://avr.local', setButton: 'ha_toggle' }), /Home Assistant/);
});

test('a Home Assistant failure is reported without marking the receiver as unreachable', async () => {
  const denon = fakeDenon();
  const bridge = new Bridge(() => {}, Date.now, () => denon, async () => { throw new Error('Home Assistant ne répond pas.'); });
  bridge.configure(validateConfig({ url: 'http://avr.local', setButton: 'ha_toggle', ha: { url: 'http://ha.local:8123', token: 't', entity: 'switch.sub' } }));
  await bridge.refresh();
  bridge.press(8);
  await bridge.refresh();
  assert.equal(bridge.status.state, 'ready');
  assert.match(bridge.status.message, /Home Assistant/);
});

test('the wheel button cycles the dial by default, or mutes the amp when configured', async () => {
  const cycling = setup();
  cycling.bridge.press(9);
  assert.match(cycling.frame().labels[1], /^►VOL/);
  const { bridge, denon } = linked({ wheelButton: 'mute' });
  await bridge.refresh();
  bridge.press(9);
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['mute']);
  assert.equal(validateConfig({ url: 'http://avr.local' }).wheelButton, 'dial');
  assert.throws(() => validateConfig({ url: 'http://avr.local', wheelButton: 'boom' }), /molette/i);
});

test('a double press on the SUB key toggles the Home Assistant switch', async () => {
  const ha = { url: 'http://ha.local:8123', token: 'test-token', entity: 'switch.subwoofer' };
  const { bridge, calls } = linked({ ha });
  await bridge.refresh();
  bridge.press(0); bridge.release(0);
  await bridge.refresh();
  assert.deepEqual(calls, [], 'un seul appui : rien');
  bridge.press(0); bridge.release(0);
  await bridge.refresh();
  assert.deepEqual(calls, [['switch.subwoofer', 'toggle']]);
  bridge.press(0); bridge.release(0);
  await bridge.refresh();
  assert.equal(calls.length, 1, 'le 3e appui recommence un nouveau double appui');
});

test('the Set button can mute the amp', async () => {
  const { bridge, denon } = linked({ setButton: 'mute' });
  await bridge.refresh();
  bridge.press(8);
  await bridge.refresh();
  assert.deepEqual(denon.runs, ['mute']);
  assert.equal(bridge.frame.page, 'shortcuts');
});

test('the sound page marks the wheel choice with ► and the running mode with ✓, without filler text', () => {
  const { bridge, frame } = setup();
  bridge.status = { ...bridge.status, modes: [
    { index: 1, name: 'Multi Ch Stereo', label: 'MCH ST.', selected: false },
    { index: 2, name: 'Dolby Surround', label: 'DOLBY', selected: true },
  ] };
  bridge.selectPage('sound');
  assert.deepEqual(frame().labels, ['◄', '►MCH ST.', 'CLIC OK', '', '✓DOLBY', 'OUT 5.1', '', '']);
  bridge.turn(1);
  assert.deepEqual(frame().labels, ['◄', '►DOLBY', '✓ ACTIF', '', '', 'OUT 5.1', '', '']);
});

test('the INFOS key warns about a low Quick Keys battery instead of the speaker plan', () => {
  const { bridge, frame } = setup();
  bridge.observeQuickKeys({ radio: 'online', battery: 40 });
  assert.equal(frame().labels[5], '⠀⠇⠂⠆⠀5.1');
  bridge.observeQuickKeys({ radio: 'online', battery: 12 });
  assert.equal(frame().labels[5], 'BAT!12%');
});

test('turns the screen off after a quiet while; the first touch only wakes it and shifts the labels', () => {
  const { bridge, advance, frame } = setup({ screenOff: 2 });
  const before = frame().labels;
  advance(119_000);
  assert.equal(frame().brightness, 'low');
  const ring = frame().color;
  advance(2_000);
  assert.equal(frame().brightness, 'off');
  assert.ok(ring !== '#000000' && frame().color === ring, 'l’anneau reste allumé quand l’écran dort');
  bridge.turn(1);
  assert.equal(frame().brightness, 'full');
  assert.equal(frame().dial, 'sub');
  assert.equal(bridge.status.value, -4, 'le réveil ne change pas le niveau');
  assert.deepEqual(frame().labels, before.map(label => label.length < 8 ? ` ${label}` : label), 'texte décalé d’un cran');
  advance(121_000);
  bridge.press(1);
  assert.equal(frame().dial, 'sub', 'l’appui de réveil ne sélectionne rien');
  assert.deepEqual(frame().labels, before, 'retour à la position d’origine');
  assert.equal(validateConfig({ url: 'http://avr.local' }).screenOff, 2);
  assert.equal(setup({ screenOff: 0 }).frame().brightness, 'full');
  assert.throws(() => validateConfig({ url: 'http://avr.local', screenOff: 3 }), /écran/i);
});

test('after the receiver has been in standby for a while, switches the sub off and lets the Quick Keys sleep', async () => {
  let now = 1_000_000;
  const denon = fakeDenon(false);
  const calls = [];
  const ha = { url: 'http://ha.local:8123', token: 'test-token', entity: 'switch.subwoofer' };
  const bridge = new Bridge(() => {}, () => now, () => denon, async (config, service) => { calls.push(service); });
  bridge.configure(validateConfig({ url: 'http://avr.local', sleep: 0, idleOff: 10, ha }));
  await bridge.refresh();
  assert.equal(bridge.frame.sleep, 0);
  now += 9 * 60_000; bridge.tick(); await bridge.refresh();
  assert.deepEqual(calls, []);
  now += 61_000; bridge.tick(); await bridge.refresh();
  assert.deepEqual(calls, ['turn_off'], 'sub éteint une seule fois');
  assert.equal(bridge.frame.sleep, 1, 'le Quick Keys s’endort au bout d’une minute');
  now += 60_000; bridge.tick(); await bridge.refresh();
  assert.deepEqual(calls, ['turn_off']);
  denon.power = true;
  await bridge.refresh();
  assert.equal(bridge.frame.sleep, 0, 'ampli rallumé : veille du Quick Keys d’origine');
  assert.equal(validateConfig({ url: 'http://avr.local' }).idleOff, 0, 'désactivé par défaut');
  assert.throws(() => validateConfig({ url: 'http://avr.local', idleOff: 7 }), /extinction/i);
});
