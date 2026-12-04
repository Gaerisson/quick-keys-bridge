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

test('draws gauges on the level keys, the speaker plan on INFOS, and never covers the keys', () => {
  const { bridge, advance, frame } = setup();
  assert.deepEqual(frame().labels, ['>SUB-4', 'VOL⣿⡇⠀⠀', 'CTR⣿⣿⠀⠀', 'DOLBY', 'SRC PC', '⠀⠇⠂⠆⠀5.1', 'MUET', 'VEILLE']);
  bridge.selectDial('main');
  assert.deepEqual(frame().labels.slice(0, 2), ['SUB⣿⡇⠀⠀', '>VOL-38']);
  bridge.turn(1);
  assert.equal(frame().labels[1], 'VOL-37.5');
  advance(60_000);
  assert.equal('middle' in frame(), false);
  bridge.press(5);
  assert.equal(frame().page, 'meters');
});

test('the ring is off in standby, red when muted, and follows the level being set', () => {
  const { bridge, frame } = setup();
  assert.equal(frame().color, '#23c9e8');
  bridge.selectDial('center');
  assert.equal(frame().color, '#4ed9a7');
  bridge.status = { ...bridge.status, audio: { ...bridge.status.audio, mute: true } };
  bridge.selectDial('center');
  assert.equal(frame().color, '#ff2d2d');
  assert.equal(frame().labels[6], 'SON OFF');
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
