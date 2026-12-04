import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { createApp } from '../app.mjs';
import { formatLevel, validateConfig } from '../bridge.mjs';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

test('opens the LAN dashboard without credentials and accepts same-origin display changes', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'quick-keys-open-test-'));
  const app = await createApp({ dataDir, hardwareFactory: () => ({ state: 'disabled', render() {}, stop() {} }) });
  try {
    const url = await listen(app);
    assert.equal((await fetch(url)).status, 200);
    const request = (origin, page) => fetch(`${url}/api/display`, {
      method: 'PUT', headers: { Origin: origin, 'X-Quick-Keys': 'config', 'Content-Type': 'application/json' }, body: JSON.stringify({ page }),
    });
    assert.equal((await request('http://other.example', 'input')).status, 403);
    assert.equal((await request(url, 'invalid')).status, 400);
    assert.equal((await request(url, 'speakers')).status, 400);
    assert.equal((await request(url, 'info')).status, 200);
    const status = await (await fetch(`${url}/api/status`)).json();
    assert.equal(status.frame.page, 'meters');
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('exposes the radio link and guards pairing requests', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'quick-keys-pair-test-'));
  const calls = [];
  const hardware = {
    state: 'ready', message: '', transport: 'dongle', battery: 87, radio: 'online',
    slots: [{ slot: 2, state: 3, type: 0x20, id: 'a01d660cbad4', link: 'online' }],
    render() {}, stop() {},
    async pair(slot) { calls.push(['pair', slot]); if (slot === 1) throw new Error('Branche le Quick Keys avec son câble USB pour l’appairer.'); return { slot, id: 'a01d660cbad4' }; },
    async unpair(slot) { calls.push(['unpair', slot]); return { slot }; },
  };
  const app = await createApp({ dataDir, hardwareFactory: () => hardware });
  try {
    const url = await listen(app);
    const write = (method, path, body) => fetch(`${url}${path}`, { method, headers: { 'X-Quick-Keys': 'config', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const status = await (await fetch(`${url}/api/status`)).json();
    assert.deepEqual([status.hardware.battery, status.hardware.radio, status.hardware.slots[0].id], [87, 'online', 'a01d660cbad4']);
    assert.equal((await fetch(`${url}/api/pairing`, { method: 'POST', body: '{"slot":2}' })).status, 403);
    const paired = await write('POST', '/api/pairing', { slot: 2 });
    assert.equal(paired.status, 200);
    assert.deepEqual(await paired.json(), { slot: 2, id: 'a01d660cbad4' });
    const refused = await write('POST', '/api/pairing', { slot: 1 });
    assert.equal(refused.status, 409);
    assert.match((await refused.json()).error, /câble/);
    assert.equal((await write('DELETE', '/api/pairing/3')).status, 400);
    assert.equal((await write('DELETE', '/api/pairing/1')).status, 200);
    assert.deepEqual(calls, [['pair', 2], ['pair', 1], ['unpair', 1]]);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('configures the receiver and turns physical callbacks into bounded commands and OLED updates', async () => {
  let sub = -40;
  let main = 630;
  let center = 0;
  let power = 1;
  let mode = 6;
  const commands = [];
  const avr = createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    const type = url.searchParams.get('type');
    const data = url.searchParams.get('data');
    if (data) {
      commands.push(data);
      const value = /<SubwooferLevel1>(-?\d+)<\/SubwooferLevel1>/.exec(data);
      if (value) sub = Number(value[1]);
      const readNumber = (name) => new RegExp(`<${name}[^>]*>(-?\\d+)</`).exec(data)?.[1];
      if (readNumber('Volume')) main = Number(readNumber('Volume'));
      if (readNumber('Speaker')) center = Number(readNumber('Speaker'));
      if (readNumber('Power')) power = Number(readNumber('Power'));
      if (readNumber('SoundMode')) mode = Number(readNumber('SoundMode'));
      return res.end('OK');
    }
    if (url.pathname.includes('/audio/')) return res.end(`<SubwooferLevel1 display="3">${sub}</SubwooferLevel1>`);
    if (url.pathname.includes('/globals/')) {
      if (type === '7') return res.end('<SourceList><Zone zone="1" index="4"><Source index="4"><Name>PC</Name></Source><Source index="6"><Name>TV Audio</Name></Source></Zone></SourceList>');
      const zone = type === '4' ? `<Power>${power}</Power>` : `<Mute>2</Mute><Volume>${main}</Volume><VolumeScale>1</VolumeScale><VolumeLimit>99</VolumeLimit><Max>750</Max>`;
      return res.end(`<MainZone>${zone}</MainZone>`);
    }
    if (url.pathname.includes('/option/')) return res.end(`<ChannelLevel><Speaker index="0" display="3">${center}</Speaker></ChannelLevel>`);
    if (url.pathname.includes('/control/')) return res.end(`<SoundMode><List><Item index="1" selected="${mode === 1 ? 1 : 2}">Stereo</Item><Item index="6" selected="${mode === 6 ? 1 : 2}">Multi Ch Stereo</Item></List></SoundMode>`);
    if (type === '1') return res.end('<Information><Source>PC</Source><Signal>PCM</Signal><Sound>Stereo</Sound></Information>');
    return res.end('<Audio><InputSignal><Speaker index="3">2</Speaker></InputSignal><ActiveSpeaker><Speaker index="3">2</Speaker></ActiveSpeaker></Audio>');
  });
  const dataDir = await mkdtemp(join(tmpdir(), 'quick-keys-test-'));
  let app;
  try {
    const avrUrl = await listen(avr);
    let turn;
    let press;
    app = await createApp({ dataDir, password: 'testing-only-password', hardwareFactory(onTurn, onPress) {
      turn = onTurn;
      press = onPress;
      return { state: 'ready', message: '', render() {}, stop() {} };
    } });
    const url = await listen(app);
    const auth = { Authorization: `Basic ${Buffer.from('admin:testing-only-password').toString('base64')}` };
    const payload = JSON.stringify({ url: `${avrUrl}/#/audio`, color: '#123456', buttons: [{ action: 'mute', label: 'Silence' }, null, null, null, null, null, null, { action: 'power', label: 'VEILLE' }] });
    const read = async () => (await fetch(`${url}/api/status`, { headers: auth })).json();
    async function until(match) {
      for (let attempt = 0; attempt < 100; attempt++) {
        const result = await read();
        if (match(result)) return result;
        await delay(40);
      }
      throw new Error('Status did not converge');
    }
    assert.equal((await fetch(`${url}/api/status`)).status, 401);
    assert.match(await (await fetch(url, { headers: auth })).text(), /Quick Keys/);
    assert.equal((await fetch(`${url}/api/config`, { method: 'PUT', headers: auth, body: payload })).status, 403);
    const saved = await fetch(`${url}/api/config`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json', 'X-Quick-Keys': 'config' }, body: payload });
    assert.equal(saved.status, 200);
    const initial = await until(({ denon }) => denon.state === 'ready');
    assert.equal(initial.denon.value, -4);
    assert.equal(initial.frame.color, '#23c9e8');
    assert.equal(initial.frame.page, 'shortcuts');
    assert.equal(initial.frame.labels[0], 'Silence');
    press(5);
    assert.equal((await read()).frame.page, 'meters');
    press(0);
    press(8);
    const sources = (await read()).frame;
    assert.deepEqual(sources.labels, ['RETOUR', '>PC', 'TV']);
    press(2);
    await until(({ frame }) => frame.page === 'shortcuts' && commands.length);
    assert.equal(commands.shift(), '<Source zone="1" index="6"></Source>');
    turn(1);
    await delay(120);
    turn(1);
    const optimistic = await read();
    assert.equal(optimistic.denon.value, -3);
    assert.equal(optimistic.frame.labels[0], 'Silence');
    // Chaque cran espacé part aussitôt : on ne garde que la dernière valeur envoyée.
    const updated = await until(() => commands.at(-1) === '<SubwooferLevel1>-30</SubwooferLevel1>');
    commands.splice(0, commands.length - 1);
    assert.equal(updated.frame.color, '#123456');
    const meters = await (await fetch(`${url}/api/display`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json', 'X-Quick-Keys': 'config' }, body: JSON.stringify({ page: 'meters' }) })).json();
    assert.equal(meters.frame.page, 'meters');
    assert.equal(meters.frame.labels[0], 'RETOUR');
    assert.deepEqual(meters.frame.labels.slice(5, 7), ['SUB -3dB', 'VOL 63']);
    assert.equal(meters.frame.labels.length, 8);
    assert.ok(meters.frame.labels.every(label => label.length <= 8 && !/[⠀-⣿]/.test(label)), 'Infos en texte, sans braille');
    press(0);
    press(0);
    for (let attempt = 0; commands.length < 2 && attempt < 50; attempt++) await delay(40);
    assert.deepEqual(commands, ['<SubwooferLevel1>-30</SubwooferLevel1>', '<MainZone><Mute>1</Mute></MainZone>']);
    sub = 120;
    await until(({ denon }) => denon.value === 12);
    turn(1);
    await delay(200);
    assert.equal(commands.length, 2);
    press(1);
    turn(1);
    await until(({ denon, frame }) => denon.main.value === 63.5 && frame.dial === 'main' && commands.length === 3);
    assert.equal(commands.at(-1), '<MainZone><Volume>635</Volume></MainZone>');
    press(2);
    await delay(120);
    turn(-1);
    await until(({ denon, frame }) => denon.center === -0.5 && frame.dial === 'center' && commands.length === 4);
    assert.equal(commands.at(-1), '<Speaker index="0">-5</Speaker>');
    press(3);
    await until(({ denon, frame }) => denon.modes.length === 2 && frame.page === 'sound');
    press(9);
    await until(({ frame }) => frame.page === 'shortcuts');
    assert.equal(commands.at(-1), '<SoundMode>1</SoundMode>');
    press(7);
    await until(({ denon }) => denon.state === 'standby');
    assert.equal(commands.at(-1), '<MainZone><Power>3</Power></MainZone>');
    press(7);
    await until(({ denon }) => denon.state === 'ready');
    assert.equal(commands.at(-1), '<MainZone><Power>1</Power></MainZone>');
  } finally {
    if (app?.listening) await new Promise((resolve) => app.close(resolve));
    if (avr.listening) await new Promise((resolve) => avr.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('formats percentages against the actual range and migrates only blank legacy shortcuts', () => {
  assert.equal(formatLevel({ value: -4, min: -12, max: 12, offset: 0, unit: 'dB' }, 'percent'), '33%');
  assert.equal(formatLevel({ value: 63, min: 0, max: 75, offset: -80, unit: 'dB' }, 'percent'), '84%');
  assert.equal(formatLevel({ value: 63, min: 0, max: 75, offset: -80, unit: 'dB' }), '-17 dB');
  const legacy = validateConfig({ url: 'http://avr.local', buttons: [{ action: 'mute', label: 'Son' }, { action: 'none' }] });
  assert.equal(legacy.buttons[0].label, 'Son');
  assert.equal(legacy.buttons[1].action, 'dial_main');
  assert.equal(validateConfig({ ...legacy, buttons: [{ action: 'none' }] }).buttons[0].action, 'none');
  assert.equal(validateConfig({ ...legacy, buttons: [{ action: 'show_levels', label: 'NIVEAUX' }] }).buttons[0].action, 'show_info');
});

test('keeps the Home Assistant token on the server and never sends it back', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'quick-keys-ha-test-'));
  const avr = createServer((req, res) => res.end('<MainZone><Power>3</Power></MainZone>'));
  const app = await createApp({ dataDir, hardwareFactory: () => ({ state: 'disabled', render() {}, stop() {} }) });
  try {
    const avrUrl = await listen(avr);
    const url = await listen(app);
    const put = (body) => fetch(`${url}/api/config`, { method: 'PUT', headers: { Origin: url, 'X-Quick-Keys': 'config', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const ha = { url: 'http://ha.local:8123', token: 'test-token-not-real', entity: 'switch.subwoofer', followAmp: true };
    assert.equal((await put({ url: avrUrl, setButton: 'ha_toggle', ha })).status, 200);
    const read = async () => (await fetch(`${url}/api/config`)).json();
    const first = await read();
    assert.equal(JSON.stringify(first).includes('test-token-not-real'), false);
    assert.deepEqual(first.ha, { url: 'http://ha.local:8123', entity: 'switch.subwoofer', followAmp: true, hasToken: true });
    assert.equal((await put({ url: avrUrl, setButton: 'ha_toggle', ha: { ...ha, token: '' } })).status, 200, 'jeton vide = jeton conservé');
    assert.equal((await read()).ha.hasToken, true);
    assert.equal((await put({ url: avrUrl, ha: { ...ha, url: 'http://autre.local:8123', token: '' } })).status, 400, 'nouvelle adresse : le jeton n’est pas réutilisé');
    assert.equal((await put({ url: avrUrl, ha: { url: '', entity: '', token: '' } })).status, 200);
    assert.equal((await read()).ha, null);
  } finally {
    await new Promise((resolve) => app.close(resolve));
    await new Promise((resolve) => avr.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  }
});
