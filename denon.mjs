const common = { 0: 'FL', 1: 'FR', 2: 'C', 5: 'SL', 6: 'SR', 7: 'SBL', 8: 'SBR', 9: 'SB', 10: 'FWL', 11: 'FWR', 12: 'FHL', 13: 'FHR', 24: 'SHL', 25: 'SHR', 30: 'CH', 31: 'TS' };
const inputNames = { ...common, 3: 'LFE', 35: 'EXT' };
const outputNames = { ...common, 3: 'SW', 14: 'FDL', 15: 'FDR', 16: 'TFL', 17: 'TFR', 18: 'TML', 19: 'TMR', 20: 'SDL', 21: 'SDR', 22: 'TRL', 23: 'TRR', 26: 'RHL', 27: 'RHR', 28: 'BDL', 29: 'BDR' };

function tag(xml, name) {
  const match = new RegExp(`<${name}(?=\\s|>)([^>]*)>([\\s\\S]*?)</${name}>`).exec(xml);
  return match && { attrs: match[1], value: match[2].trim() };
}

const attribute = (attrs, name) => new RegExp(`(?:^|\\s)${name}=["']([^"']+)["']`).exec(attrs)?.[1];
const xmlText = (value) => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, code) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[code]);
const text = (xml, name) => xmlText(tag(xml, name)?.value ?? '');

function channels(section, names) {
  const result = [];
  for (const match of section.matchAll(/<Speaker\b([^>]*)>\s*([012])\s*<\/Speaker>/g)) {
    const index = attribute(match[1], 'index');
    if (match[2] === '0' || !/^\d+$/.test(index ?? '')) continue;
    result.push({ label: names[index] ?? `#${index}`, active: match[2] === '2' });
  }
  return result;
}

export function parseAudio(xml) {
  const input = tag(xml, 'InputSignal');
  const speakers = tag(xml, 'ActiveSpeaker');
  if (!input || !speakers) throw new Error('Les cartes de canaux sont indisponibles sur le Denon.');
  const raw = text(xml, 'Volume');
  const scale = text(xml, 'VolumeScale');
  const relative = scale === '2';
  const numeric = Number(raw) / 10 - (relative ? 80 : 0);
  const volume = raw && /^[+-]?\d+$/.test(raw) && (scale === '1' || relative) && (!relative || numeric !== -80)
    ? `${numeric.toFixed(1)}${relative ? ' dB' : ''}` : null;
  return {
    input: channels(input.value, inputNames), speakers: channels(speakers.value, outputNames), volume,
    inputText: attribute(input.attrs, 'mode') === 'text_only' ? xmlText(input.value.split('<')[0].trim()) : '',
  };
}

export const actions = Object.freeze(['none', 'mute', 'source', 'source_menu', 'power_on', 'standby', 'power', 'dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'show_audio', 'show_input', 'show_speakers', 'show_levels']);
const trimNames = { 0: 'C', 1: 'SW', 2: 'SW2', 3: 'FL', 4: 'FR', 5: 'SL', 6: 'SR', 7: 'SBL', 8: 'SBR', 9: 'SB', 10: 'FWL', 11: 'FWR', 12: 'FHL', 13: 'FHR', 14: 'TFL', 15: 'TFR', 16: 'TML', 17: 'TMR', 18: 'TRL', 19: 'TRR', 20: 'RHL', 21: 'RHR', 22: 'SHL', 23: 'SHR', 24: 'FDL', 25: 'FDR', 26: 'SDL', 27: 'SDR', 28: 'BDL', 29: 'BDR', 32: 'SW3', 33: 'SW4' };

function readTrim(level) {
  if (!level || !/^-?\d+$/.test(level.value) || attribute(level.attrs, 'display') !== '3') return null;
  const value = Number(level.value) / 10;
  return value >= -12 && value <= 12 ? value : null;
}

function encodeLevel(value, min, max) {
  if (!Number.isFinite(value) || value < min || value > max || !Number.isInteger(value * 2)) throw new Error('Niveau audio invalide.');
  return Math.round(value * 10);
}

export class Denon {
  constructor(url) { this.url = url; }

  async #call(section, type, data) {
    const operation = data === undefined ? 'get_config' : 'set_config';
    const url = new URL(`${this.url}/ajax/${section}/${operation}`);
    url.searchParams.set('type', type);
    url.searchParams.set('_', String(Date.now()));
    if (data !== undefined) url.searchParams.set('data', data);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3500), redirect: 'error' });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      return await response.text();
    } catch {
      throw new Error('Le Denon ne répond pas. Vérifie son adresse, son alimentation et le réseau.');
    }
  }

  async readSub() {
    return readTrim(tag(await this.#call('audio', 3), 'SubwooferLevel1'));
  }

  async setSub(value) {
    await this.#call('audio', 3, `<SubwooferLevel1>${encodeLevel(value, -12, 12)}</SubwooferLevel1>`);
  }

  async readMain() {
    const zone = await this.#readZone();
    const fields = ['Volume', 'VolumeScale', 'VolumeLimit', 'Max'].map(name => text(zone, name));
    if (!fields.every(field => /^\d+$/.test(field))) return null;
    const [raw, scale, limit, hardwareMax] = fields.map(Number);
    const max = Math.min(98, hardwareMax / 10, limit === 99 ? 98 : limit);
    if (![1, 2].includes(scale) || max <= 0 || raw > 980) return null;
    return { value: raw / 10, min: 0, max, offset: scale === 2 ? -80 : 0, unit: scale === 2 ? 'dB' : '' };
  }

  async setMain(value) {
    await this.#call('globals', 12, `<MainZone><Volume>${encodeLevel(value, 0, 98)}</Volume></MainZone>`);
  }

  async readCenter() {
    return (await this.readChannelLevels()).find(channel => channel.index === 0)?.value ?? null;
  }

  async readChannelLevels() {
    const xml = await this.#call('option', 3);
    return [...xml.matchAll(/<Speaker\b([^>]*)>\s*(-?\d+)\s*<\/Speaker>/g)].flatMap(([, attrs, raw]) => {
      const field = attribute(attrs, 'index');
      if (!/^\d+$/.test(field ?? '')) return [];
      const index = Number(field);
      const value = readTrim({ attrs, value: raw });
      return value === null ? [] : [{ index, label: trimNames[index] ?? `#${index}`, value }];
    });
  }

  async setCenter(value) {
    await this.#call('option', 3, `<Speaker index="0">${encodeLevel(value, -12, 12)}</Speaker>`);
  }

  async readModes() {
    const xml = await this.#call('control', 9);
    const list = tag(tag(xml, 'SoundMode')?.value ?? '', 'List')?.value ?? '';
    return [...list.matchAll(/<Item\b([^>]*)>([^<]+)<\/Item>/g)].flatMap(([, attrs, label]) => {
      const index = Number(attribute(attrs, 'index'));
      return Number.isInteger(index) && index > 0 && index <= 999
        ? [{ index, name: xmlText(label.trim()), selected: attribute(attrs, 'selected') === '1' }] : [];
    });
  }

  async readSources() {
    const xml = await this.#call('globals', 7);
    const zone = [...xml.matchAll(/<Zone\b([^>]*)>([\s\S]*?)<\/Zone>/g)].find(([, attrs]) => attribute(attrs, 'zone') === '1');
    return [...(zone?.[2] ?? '').matchAll(/<Source\b([^>]*)>([\s\S]*?)<\/Source>/g)].flatMap(([, attrs, body]) => {
      const index = Number(attribute(attrs, 'index'));
      const name = text(body, 'Name');
      return Number.isInteger(index) && index > 0 && index <= 99 && name
        ? [{ index, name, selected: String(index) === attribute(zone[1], 'index') }] : [];
    });
  }

  async setMode(index) {
    if (!Number.isInteger(index) || index < 1 || index > 999) throw new Error('Mode sonore invalide.');
    await this.#call('control', 4, `<SoundMode>${index}</SoundMode>`);
  }

  async readAudio() {
    const [metadata, details, mute] = await Promise.all([this.#call('info', 1), this.#call('info', 2), this.#readMute()]);
    return { ...parseAudio(details), source: text(metadata, 'Source'), signal: text(metadata, 'Signal'), sound: text(metadata, 'Sound'), mute: mute === '1' };
  }

  async readPower() {
    const xml = await this.#call('globals', 4);
    const power = text(tag(xml, 'MainZone')?.value ?? '', 'Power');
    if (power !== '1' && power !== '3') throw new Error('État de la zone principale indisponible.');
    return power === '1';
  }

  async #readMute() {
    return text(await this.#readZone(), 'Mute');
  }

  async #readZone() {
    const xml = await this.#call('globals', 12);
    return tag(xml, 'MainZone')?.value ?? '';
  }

  async run(action, source) {
    if (action === 'mute') {
      const current = await this.#readMute();
      if (current !== '1' && current !== '2') throw new Error('État de sourdine indisponible.');
      await this.#call('globals', 12, `<MainZone><Mute>${current === '1' ? 2 : 1}</Mute></MainZone>`);
    } else if (action === 'source' && Number.isInteger(source) && source > 0 && source <= 99) {
      await this.#call('globals', 7, `<Source zone="1" index="${source}"></Source>`);
    } else if (action === 'power' || action === 'power_on' || action === 'standby') {
      const turnOn = action === 'power' ? !(await this.readPower()) : action === 'power_on';
      await this.#call('globals', 4, `<MainZone><Power>${turnOn ? 1 : 3}</Power></MainZone>`);
    } else {
      throw new Error('Action Denon inconnue.');
    }
  }
}
