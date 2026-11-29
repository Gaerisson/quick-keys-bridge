import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { Denon, parseAudio } from '../denon.mjs';

const audio = '<Audio><Volume>630</Volume><VolumeScale>1</VolumeScale><InputSignal mode="channel_icon"><List><Speaker index="3">2</Speaker><Speaker index="12">1</Speaker><Speaker index="1">2</Speaker></List></InputSignal><ActiveSpeaker><List><Speaker index="3">2</Speaker><Speaker index="1">2</Speaker><Speaker index="5">0</Speaker></List></ActiveSpeaker></Audio>';

test('honors the global volume limit, center channel index, and receiver-advertised modes', async () => {
  const writes = [];
  const avr = createServer((req, res) => {
    const url = new URL(req.url, 'http://fixture');
    if (url.pathname.endsWith('set_config')) {
      writes.push([url.pathname, url.searchParams.get('type'), url.searchParams.get('data')]);
      return res.end('OK');
    }
    if (url.pathname.includes('/globals/')) return res.end('<MainZone><Volume>630</Volume><VolumeScale>2</VolumeScale><VolumeLimit>70</VolumeLimit><Max>750</Max></MainZone>');
    if (url.pathname.includes('/option/')) return res.end('<ChannelLevel><Speaker index="3" display="3">50</Speaker><Speaker index="0" display="3">-5</Speaker></ChannelLevel>');
    return res.end('<SoundModeSettings><SoundMode><List><Item index="1" selected="2">Stereo</Item><Item index="6" selected="1">Multi Ch Stereo</Item></List></SoundMode></SoundModeSettings>');
  }).listen(0, '127.0.0.1');
  try {
    await once(avr, 'listening');
    const denon = new Denon(`http://127.0.0.1:${avr.address().port}`);
    assert.deepEqual(await denon.readMain(), { value: 63, min: 0, max: 70, offset: -80, unit: 'dB' });
    assert.equal(await denon.readCenter(), -0.5);
    assert.deepEqual((await denon.readModes()).map(m => [m.index, m.name, m.selected]), [[1, 'Stereo', false], [6, 'Multi Ch Stereo', true]]);
    await denon.setMain(63.5);
    await denon.setCenter(-1);
    await denon.setMode(1);
    assert.deepEqual(writes, [
      ['/ajax/globals/set_config', '12', '<MainZone><Volume>635</Volume></MainZone>'],
      ['/ajax/option/set_config', '3', '<Speaker index="0">-10</Speaker>'],
      ['/ajax/control/set_config', '4', '<SoundMode>1</SoundMode>'],
    ]);
  } finally { avr.close(); }
});

test('distinguishes LFE input, driven subwoofer and inactive channels', () => {
  const result = parseAudio(audio);
  assert.deepEqual(result.input, [{ label: 'LFE', active: true }, { label: 'FHL', active: false }, { label: 'FR', active: true }]);
  assert.deepEqual(result.speakers, [{ label: 'SW', active: true }, { label: 'FR', active: true }]);
  assert.equal(result.volume, '63.0');
  assert.equal(parseAudio('<Audio><InputSignal mode="text_only">Analog</InputSignal><ActiveSpeaker><List/></ActiveSpeaker></Audio>').inputText, 'Analog');
  assert.throws(() => parseAudio('<html>offline</html>'));
});

test('speaks the Denon web protocol and checks subwoofer accessibility', async () => {
  const writes = [];
  let disabled = false;
  const avr = createServer((request, response) => {
    const url = new URL(request.url, 'http://local');
    const type = url.searchParams.get('type');
    if (url.pathname.endsWith('/set_config')) {
      writes.push([request.method, url.pathname, type, url.searchParams.get('data')]);
      response.end('<Result>OK</Result>');
    } else if (url.pathname.includes('/audio/')) {
      response.end(`<SubwooferLevelAdjust><SubwooferLevel1 display="${disabled ? 2 : 3}">-40</SubwooferLevel1></SubwooferLevelAdjust>`);
    } else if (type === '2') response.end(audio);
    else if (type === '12') response.end('<listGlobals><MainZone><Mute>2</Mute></MainZone></listGlobals>');
    else response.end('<Information><Source>PC</Source><Signal>PCM</Signal><Sound>Multi Ch Stereo</Sound></Information>');
  }).listen(0, '127.0.0.1');
  try {
    await once(avr, 'listening');
    const denon = new Denon(`http://127.0.0.1:${avr.address().port}`);
    assert.equal(await denon.readSub(), -4);
    assert.equal((await denon.readAudio()).signal, 'PCM');
    await denon.setSub(-3.5);
    await denon.run('mute');
    await denon.run('source', 4);
    assert.deepEqual(writes, [
      ['GET', '/ajax/audio/set_config', '3', '<SubwooferLevel1>-35</SubwooferLevel1>'],
      ['GET', '/ajax/globals/set_config', '12', '<MainZone><Mute>1</Mute></MainZone>'],
      ['GET', '/ajax/globals/set_config', '7', '<Source zone="1" index="4"></Source>'],
    ]);
    await assert.rejects(denon.setSub(12.5));
    disabled = true;
    assert.equal(await denon.readSub(), null);
  } finally {
    avr.close();
  }
});
