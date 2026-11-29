import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { connectHardware } from '../hardware.mjs';
import { channelLayout, compactChannels, rankModes, speakerHome } from '../display.mjs';

test('restores screen and rotation after USB replug and keeps polling a paired dongle', async () => {
  let candidates = [];
  const managers = [];
  const turns = [];
  const adapter = {
    discover: async () => ({ candidates, detected: candidates.length }),
    manager() {
      const manager = new EventEmitter();
      manager.openDevicesFromArray = async () => {
        manager.draw = new EventEmitter();
        manager.written = [];
        for (const name of ['startData', 'stopData', 'setDisplayOrientation', 'setWheelColor', 'setKeyText']) {
          manager.draw[name] = async (...args) => manager.written.push([name, ...args]);
        }
        manager.emit('connect', manager.draw);
      };
      manager.closeAll = async () => { manager.closed = true; };
      managers.push(manager);
      return manager;
    },
  };
  const hw = connectHardware(turn => turns.push(turn), () => {}, { adapter, scanMs: 12 });
  async function until(condition) {
    for (let tick = 0; tick < 100 && !condition(); tick++) await delay(10);
    assert.ok(condition());
  }
  try {
    hw.render({ labels: ['AUDIO'], color: '#4ed9a7', rotation: 270 });
    candidates = [{ identity: 'plug-1', device: {}, transport: 'usb' }];
    await until(() => managers[0]?.written?.some(row => row[0] === 'setKeyText'));
    managers[0].draw.emit('wheel', 'right');
    assert.deepEqual(turns, [1]);
    candidates = [];
    await until(() => managers[0].closed && hw.state === 'searching');
    candidates = [{ identity: 'plug-2', device: {}, transport: 'usb' }];
    await until(() => managers[1]?.written?.some(row => row[0] === 'setKeyText'));
    assert.ok(managers[1].written.some(row => row.join(':') === 'setDisplayOrientation:4'));
    candidates = [{ identity: 'radio', device: {}, transport: 'dongle' }];
    await until(() => hw.state === 'ready' && hw.transport === 'dongle');
    const radio = managers.at(-1);
    radio.emit('disconnect', radio.draw);
    await until(() => hw.state === 'searching');
    radio.emit('connect', radio.draw);
    await until(() => hw.state === 'ready' && hw.transport === 'dongle');
    assert.equal(managers.length, 3);
  } finally { await hw.stop(); }
});

test('packs six active 5.1 channels into two complete eight-character labels', () => {
  const channels = ['FL', 'FR', 'C', 'LFE', 'SL', 'SR'].map(label => ({ label, active: true }));
  assert.equal(channelLayout(channels), '5.1');
  const lines = compactChannels(channels);
  assert.ok(lines.every(line => line.length <= 8));
  assert.deepEqual(lines.join(' ').split(' ').sort(), channels.map(channel => channel.label).sort());
  assert.deepEqual(rankModes([{ name: 'Multi Ch Stereo' }, { name: 'Multi Ch In' }, { name: 'Stereo' }], '5.1').map(mode => mode.label), ['STEREO', '5.1 IN', 'MCH ST.']);
});

test('shows active, inactive and unavailable speakers on the physical home screen', () => {
  const tiles = speakerHome([{ label: 'FL', active: true }, { label: 'C', active: false }]);
  assert.deepEqual(tiles.map(tile => tile.text), ['FL [X]', 'C [ ]', 'FR [ ]', 'SW [ ]', 'SL [ ]', 'SR [ ]']);
  assert.ok(speakerHome(undefined).every(tile => tile.active === null && tile.text.endsWith('[?]')));
});
