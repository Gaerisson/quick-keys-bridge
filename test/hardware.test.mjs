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

function radioAdapter(candidates, extra = {}) {
  const sent = [];
  const adapter = {
    sent,
    discover: async () => ({ candidates, detected: candidates.length }),
    manager() {
      const manager = new EventEmitter();
      manager.closeAll = async () => { manager.closed = true; };
      adapter.current = manager;
      return manager;
    },
    async attach(manager, device, onRaw) {
      adapter.raw = onRaw;
      manager.draw = new EventEmitter();
      for (const name of ['startData', 'stopData', 'setDisplayOrientation', 'setWheelColor', 'setKeyText']) manager.draw[name] = async () => {};
      return { send: async (buffer) => sent.push(buffer.toString('hex', 0, 4)) };
    },
    ...extra,
  };
  return adapter;
}

async function until(condition) {
  for (let tick = 0; tick < 100 && !condition(); tick++) await delay(10);
  assert.ok(condition());
}

const status = (hex) => Buffer.from(hex.replace(/\s/g, ''), 'hex');

test('reports paired-but-offline, online and battery states from the dongle', async () => {
  const adapter = radioAdapter([{ identity: 'radio', device: { productId: 0x5203 }, transport: 'dongle' }]);
  const hw = connectHardware(() => {}, () => {}, { adapter, scanMs: 12, statusMs: 15 });
  try {
    await until(() => adapter.raw);
    adapter.raw(status('f8 05 01 11 0000000000 db9cb7c866e3 000000'));
    assert.equal(hw.state, 'searching');
    assert.equal(hw.radio, 'offline');
    assert.match(hw.message, /hors ligne/);
    adapter.raw(status('f8 03 02 20 0000000000 a01d660cbad4 000000'));
    assert.equal(hw.radio, 'online');
    assert.deepEqual(hw.slots.map(slot => [slot.slot, slot.link, slot.id]), [[1, 'offline', 'db9cb7c866e3'], [2, 'online', 'a01d660cbad4']]);
    adapter.raw(status('f2 01 63 000000000000000000 a01d660cbad4'));
    assert.equal(hw.battery, 99);
    await until(() => adapter.sent.includes('02b80100'));
    adapter.current.emit('connect', adapter.current.draw);
    await until(() => hw.state === 'ready' && hw.transport === 'dongle');
  } finally { await hw.stop(); }
});

test('pairs only with a wired Quick Keys and a dongle, pausing the session meanwhile', async () => {
  const dongle = { identity: 'radio', device: { productId: 0x5203 }, transport: 'dongle' };
  const wired = { identity: 'cable', device: { productId: 0x5202 }, transport: 'usb' };
  const candidates = [dongle];
  const calls = [];
  const adapter = radioAdapter(candidates, {
    async pair(request) { calls.push(['pair', request.slot, request.dongle, request.wired, adapter.current.closed]); return { slot: request.slot, id: 'a01d660cbad4' }; },
    async unpair(request) { calls.push(['unpair', request.slot]); return { slot: request.slot }; },
  });
  const hw = connectHardware(() => {}, () => {}, { adapter, scanMs: 12 });
  try {
    await until(() => adapter.raw);
    await assert.rejects(hw.pair(2), /câble/);
    await assert.rejects(hw.pair(3), /Emplacement/);
    candidates.push(wired);
    assert.deepEqual(await hw.pair(2), { slot: 2, id: 'a01d660cbad4' });
    assert.deepEqual(calls[0], ['pair', 2, dongle.device, wired.device, true]);
    await hw.unpair(1);
    assert.deepEqual(calls[1], ['unpair', 1]);
    await until(() => adapter.raw && hw.state !== 'pairing');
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

test('formats active, inactive and unavailable speakers for the OLED', () => {
  const tiles = speakerHome([{ label: 'FL', active: true }, { label: 'C', active: false }]);
  assert.deepEqual(tiles.map(tile => tile.text), ['FL [X]', 'C [ ]', 'FR [ ]', 'SW [ ]', 'SL [ ]', 'SR [ ]']);
  assert.ok(speakerHome(undefined).every(tile => tile.active === null && tile.text.endsWith('[?]')));
});
