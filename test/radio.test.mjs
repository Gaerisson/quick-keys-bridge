import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STATUS_QUERY, clearCommand, linkState, pairCommand, parseBattery, parsePairAck, parseStatus } from '../radio.mjs';

const hex = (value) => Buffer.from(value.replace(/\s/g, ''), 'hex');

test('parses dongle slot reports captured on the real dongle', () => {
  assert.deepEqual(parseStatus(hex('f8 03 02 20 0000000000 a01d660cbad4 000000')), { state: 3, slot: 2, type: 0x20, id: 'a01d660cbad4', link: 'online' });
  assert.deepEqual(parseStatus(hex('f8 05 01 11 0000000000 db9cb7c866e3 000000')), { state: 5, slot: 1, type: 0x11, id: 'db9cb7c866e3', link: 'offline' });
  assert.equal(parseStatus(hex('f0 0100')), null);
  assert.equal(parseStatus(hex('f8 03')), null);
  assert.equal(parseBattery(hex('f2 01 64 000000000000000000 a01d660cbad4')), 100);
  assert.equal(parseBattery(hex('f8 03 02')), null);
  assert.deepEqual(parsePairAck(hex('b4 20 02 01')), { slot: 2, ok: true });
  assert.equal(parsePairAck(hex('b4 10 02 01')), null);
  assert.deepEqual(['2', '3', '4', '5', '9'].map(Number).map(linkState), ['online', 'online', 'lost', 'offline', null]);
});

test('builds the pairing commands sent by the official driver', () => {
  assert.equal(pairCommand({ slot: 2, pid: 0x5202, id: 'a01d660cbad4', kind: 0x20 }).toString('hex'),
    '02b420022 8bd5202a01d660cbad420'.replace(/\s/g, '') + '00'.repeat(17));
  assert.equal(pairCommand({ slot: 0, pid: 0x5203, id: 'b18553e4ebf3', kind: 0x80 }).subarray(0, 15).toString('hex'), '02b420002 8bd5203b18553e4ebf380'.replace(/\s/g, ''));
  assert.equal(clearCommand(1).subarray(0, 4).toString('hex'), '02b44001');
  assert.equal(STATUS_QUERY.length, 32);
  assert.equal(STATUS_QUERY.subarray(0, 3).toString('hex'), '02b801');
  assert.throws(() => pairCommand({ slot: 3, pid: 0x5202, id: 'a01d660cbad4', kind: 0x20 }), TypeError);
  assert.throws(() => pairCommand({ slot: 1, pid: 0x5202, id: 'zz', kind: 0x20 }), TypeError);
  assert.throws(() => clearCommand(0), TypeError);
});
