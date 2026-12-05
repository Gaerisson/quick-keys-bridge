import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batteryGauge, infoLabel, speakerPlan } from '../screen.mjs';

const channels = (active) => ['FL', 'C', 'FR', 'SL', 'SR', 'SW', 'SBL', 'SBR', 'FHL', 'FHR'].map(label => ({ label, active: active.includes(label) }));
const surround = ['FL', 'C', 'FR', 'SL', 'SR', 'SW'];

test('draws the active speakers on the WebUI room grid, one dot each', () => {
  assert.equal(speakerPlan(channels(['FL', 'FR'])), '⠀⠂⠀⠂⠀');
  assert.equal(speakerPlan(channels(surround)), '⠀⠇⠂⠆⠀');
  assert.equal(speakerPlan(channels([...surround, 'FHL', 'FHR'])), '⠁⠇⠂⠆⠁');
  assert.equal(speakerPlan(channels([...surround, 'SBL', 'SBR'])), '⠀⡇⠂⡆⠀');
  assert.equal(speakerPlan(channels(['FL', 'FR']), 'compact'), '⠐⠐⠀');
  assert.equal(speakerPlan(channels(surround), 'compact'), '⠸⠲⠀');
  assert.equal(speakerPlan(channels([...surround, 'SBL', 'SBR']), 'compact'), '⢸⢲⠀');
  assert.equal(speakerPlan([{ label: 'LFE', active: true }]), '⠀⠁⠀⠀⠀');
  assert.equal(speakerPlan(null), '');
  assert.equal(speakerPlan([]), '');
});

test('fits the plan and layout on the INFOS key, compact when the layout is long', () => {
  assert.equal(infoLabel(channels(surround), '5.1'), '⠀⠇⠂⠆⠀5.1');
  assert.equal(infoLabel(channels([...surround, 'FHL', 'FHR']), '5.1.2'), '⠹⠲⠁5.1.2');
  assert.ok(infoLabel(channels([...surround, 'FHL', 'FHR', 'SBL', 'SBR']), '7.1.2').length <= 8);
  assert.equal(infoLabel(null, '2.0'), 'INFO 2.0');
  assert.equal(infoLabel([], ''), 'INFOS');
});

test('puts the Quick Keys battery on the INFOS key as four squares next to the layout', () => {
  assert.equal(batteryGauge(0), '□□□□');
  assert.equal(batteryGauge(10), '■□□□');
  assert.equal(batteryGauge(64), '■■■□');
  assert.equal(batteryGauge(100), '■■■■');
  assert.equal(infoLabel(channels(surround), '5.1', 64), '5.1 ■■■□');
  assert.equal(infoLabel(channels([...surround, 'FHL', 'FHR']), '5.1.2', 64), '⠹⠲⠁5.1.2', 'trop long : plan sans batterie');
  assert.equal(infoLabel(null, '', 50), 'BAT ■■□□');
  assert.equal(infoLabel(channels(surround), '5.1', null), '⠀⠇⠂⠆⠀5.1');
});
