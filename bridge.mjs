import { setTimeout as delay } from 'node:timers/promises';
import { Denon, actions } from './denon.mjs';
import { channelLayout, compactChannels, rankModes, speakerHome } from './display.mjs';
import { hbar, plot } from './glyphs.mjs';

const previousDefaults = ['dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'mute', 'power', 'show_input', 'show_speakers'];
const defaults = ['dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'source_menu', 'show_audio', 'mute', 'power'];
const targets = ['sub', 'main', 'center'];
const pages = ['shortcuts', 'speakers', 'audio', 'sources', 'sound', 'input', 'meters'];
const dialNames = { sub: 'SUB', main: 'VOL', center: 'CTR' };
const dialFullNames = { sub: 'SUBWOOFER', main: 'VOLUME', center: 'CENTRALE' };
const fallback = { mute: 'MUET', source: 'SOURCE', source_menu: 'SOURCES', power: 'MARCHE', power_on: 'ALLUMER', standby: 'VEILLE', dial_sub: 'SUB', dial_main: 'VOL', dial_center: 'CTR', sound_menu: 'SON', show_audio: 'AUDIO', show_input: 'ENTREE', show_speakers: 'ENCEINT.' };
const emptyStatus = (state, message = '') => ({ state, message, value: null, main: null, center: null, audio: null, modes: [], sources: [] });

export function validateConfig(input) {
  let url;
  try { url = new URL(String(input?.url ?? '').trim()); } catch { throw new Error('Indique une URL Denon valide.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search) {
    throw new Error('Indique une URL Denon HTTP(S), sans identifiants ni paramètres.');
  }
  const label = String(input.label ?? 'SUB').trim() || 'SUB';
  if (label.length > 8 || /[\x00-\x1f\x7f]/.test(label)) throw new Error('Le libellé OLED doit contenir 1 à 8 caractères.');
  const color = String(input.color ?? '#4ed9a7');
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Couleur de l’anneau invalide.');
  const step = Number(input.step ?? 0.5);
  if (![0.5, 1, 2].includes(step)) throw new Error('Pas de la molette invalide.');
  const display = input.display ?? 'native';
  if (!['native', 'percent'].includes(display)) throw new Error('Unité d’affichage invalide.');
  const rotation = Number(input.rotation ?? 0);
  if (![0, 90, 180, 270].includes(rotation)) throw new Error('Orientation OLED invalide.');
  const favorites = input.favorites ?? [{ index: 4, label: 'PC' }, { index: 6, label: 'TV' }];
  if (!Array.isArray(favorites) || favorites.length > 7) throw new Error('Sept sources favorites au maximum.');
  const sources = favorites.map(item => {
    const index = Number(item?.index);
    const label = String(item?.label ?? '').trim();
    if (!Number.isInteger(index) || index < 1 || index > 99 || label.length > 8 || /[\x00-\x1f\x7f]/.test(label)) throw new Error('Source favorite invalide.');
    return { index, label };
  });
  if (new Set(sources.map(source => source.index)).size !== sources.length) throw new Error('Chaque source favorite doit être unique.');
  const buttons = defaults.map((defaultAction, index) => {
    const button = input.buttons?.[index];
    const oldLevels = button?.action === 'show_levels';
    const name = oldLevels ? '' : String(button?.label ?? '').trim();
    const migrate = input.layoutVersion !== 2 && (!button || (!name && (button.action === previousDefaults[index] || (button.action === 'none' && input.layoutVersion !== 1))));
    const action = oldLevels ? 'show_audio' : migrate ? defaultAction : (button?.action ?? 'none');
    const source = Number(button?.source);
    if (!actions.includes(action) || name.length > 8 || /[\x00-\x1f\x7f]/.test(name)) throw new Error(`Raccourci ${index + 1} invalide.`);
    if (action === 'source' && (!Number.isInteger(source) || source < 1 || source > 99)) {
      throw new Error(`Indique un numéro de source sur le raccourci ${index + 1}.`);
    }
    return { action, label: name, source: action === 'source' ? source : null };
  });
  return { url: url.origin, label, color, step, display, rotation, favorites: sources, levelColors: input.levelColors !== false, invert: input.invert === true, layoutVersion: 2, buttons };
}

export async function probe(config) {
  await new Denon(config.url).readPower();
}

const trimLevel = (value) => value === null ? null : { value, min: -12, max: 12, offset: 0, unit: 'dB' };

export function formatLevel(level, display = 'native', unit = true) {
  if (!level) return '—';
  if (display === 'percent' && level.max > level.min) {
    const percent = Math.max(0, Math.min(100, Math.round(100 * (level.value - level.min) / (level.max - level.min))));
    return `${percent}${unit ? '%' : ''}`;
  }
  return `${level.value + level.offset}${unit && level.unit ? ` ${level.unit}` : ''}`;
}

function subColor(value, color) {
  if (value <= -8) return '#5279ff';
  if (value < -3) return '#23c9e8';
  if (value <= 2) return color;
  if (value <= 7) return '#f0ab3c';
  return '#ff535f';
}

function oledLines(words, maximum = 7) {
  const result = [];
  for (const word of words.flatMap(word => word.split(/\s+/)).filter(Boolean)) {
    const last = result.at(-1);
    if (last && last.length + word.length < 8) result[result.length - 1] = `${last} ${word}`;
    else result.push(word.slice(0, 8));
  }
  return result.slice(0, maximum);
}

export function levelFraction(level) {
  if (!level || !(level.max > level.min)) return null;
  return Math.max(0, Math.min(1, (level.value - level.min) / (level.max - level.min)));
}

/** Nom + valeur sur 8 caractères : retire l’espace puis l’unité si nécessaire. */
function fitLevel(name, level, display) {
  if (!level) return `${name} —`;
  const value = formatLevel(level, display, false);
  const unit = display === 'percent' ? '%' : level.unit;
  return [`${name} ${value}${unit}`, `${name}${value}${unit}`, `${name} ${value}`, `${name}${value}`].find(text => text.length <= 8) ?? `${name}${value}`.slice(0, 8);
}

const activeChannels = (entries) => entries?.filter(entry => entry.active).map(entry => entry.label) ?? [];

export class Bridge {
  #config;
  #denon;
  #pending = new Map();
  #actions = [];
  #inFlight;
  #render;
  #nextAudio = 0;
  #nextSources = 0;
  #page = 'shortcuts';
  #dial = 'sub';
  #modeIndex = null;
  #overlay;
  #history = [];
  status = emptyStatus('unconfigured');
  frame = { page: 'shortcuts', dial: 'sub', labels: ['SUB', 'A CONFIG'], color: '#e9a23b' };

  constructor(render) { this.#render = render; }

  configure(config) {
    this.#config = config;
    this.#denon = new Denon(config.url);
    this.#pending.clear();
    this.#actions = [];
    this.#overlay = undefined;
    this.#nextAudio = 0;
    this.#nextSources = 0;
    this.#modeIndex = null;
    this.#history = [];
    this.status = emptyStatus('connecting');
    this.#show();
  }

  turn(direction) {
    if (direction !== 1 && direction !== -1) return;
    const step = direction * (this.#config?.invert ? -1 : 1);
    if (this.#page === 'sound') {
      const modes = this.status.modes;
      if (!modes.length) return;
      const start = Math.max(0, modes.findIndex(mode => mode.index === this.#modeIndex));
      this.#modeIndex = modes[(start + step + modes.length) % modes.length].index;
      this.#show();
      return;
    }
    if (this.status.state !== 'ready' || !this.#level(this.#dial)) return;
    const count = this.#pending.get(this.#dial) ?? 0;
    const next = Math.max(-48, Math.min(48, count + step));
    if (next) this.#pending.set(this.#dial, next);
    else this.#pending.delete(this.#dial);
  }

  press(key) {
    if (key === 8) return this.selectPage(pages[(pages.indexOf(this.#page) + 1) % pages.length]);
    if (key === 9) {
      if (this.#page === 'sound') {
        const mode = this.status.modes.find(item => item.index === this.#modeIndex);
        if (mode) this.#queue({ action: 'sound_mode', source: mode.index, name: mode.name });
        return;
      }
      return this.selectDial(targets[(targets.indexOf(this.#dial) + 1) % targets.length]);
    }
    if (this.#page !== 'shortcuts') {
      if (key === 0) this.selectPage('shortcuts');
      else if (key === 7 && this.#page === 'speakers') this.selectPage('audio');
      else if (this.#page === 'sources') {
        const source = this.#sourceOptions()[key - 1];
        if (source && !source.selected) this.#queue({ action: 'source', source: source.index });
        if (source) this.selectPage('shortcuts');
      }
      return;
    }
    const button = this.#config?.buttons[key];
    if (!button) return;
    if (button.action.startsWith('dial_')) this.selectDial(button.action.slice(5));
    else if (button.action === 'show_input') this.selectPage('input');
    else if (button.action === 'show_speakers') this.selectPage('speakers');
    else if (button.action === 'show_audio') this.selectPage('audio');
    else if (button.action === 'source_menu') this.selectPage('sources');
    else if (button.action === 'sound_menu') this.selectPage('sound');
    else if (button.action !== 'none') this.#queue(button);
  }

  #queue(button) {
    if (this.#actions.length < 8) this.#actions.push(button);
  }

  selectDial(target) {
    if (!targets.includes(target)) return false;
    this.#dial = target;
    this.#page = 'shortcuts';
    this.#overlay = undefined;
    this.#show();
    return true;
  }

  selectPage(page) {
    if (page === 'home') page = 'shortcuts';
    if (!pages.includes(page)) return false;
    if (page !== this.#page) {
      this.#overlay = undefined;
      if (page === 'sound') {
        this.#modeIndex = this.status.modes[0]?.index ?? null;
        this.#nextAudio = 0;
      } else if (page === 'sources') {
        this.#nextSources = 0;
      }
    }
    this.#page = page;
    this.#show();
    return true;
  }

  #level(target) {
    if (target === 'main') return this.status.main;
    return trimLevel(target === 'center' ? this.status.center : this.status.value);
  }

  #shortcutLabel({ action, label }) {
    if (label) return label;
    if (action.startsWith('dial_')) {
      const target = action.slice(5);
      const level = this.#level(target);
      const prefix = `${target === this.#dial ? '>' : ''}${dialNames[target]}`;
      return level ? `${prefix}${formatLevel(level, this.#config.display, this.#config.display === 'percent')}`.slice(0, 8) : prefix;
    }
    if (action === 'power') return this.status.state === 'ready' ? 'VEILLE' : 'ALLUMER';
    if (action === 'sound_menu') {
      const audio = this.status.audio;
      const layout = channelLayout(audio?.speakers);
      if (/^Stereo$/i.test(audio?.sound ?? '')) return 'SON ST.';
      if (layout) return `SON ${layout}`.slice(0, 8);
    }
    if (action === 'mute' && this.status.audio?.mute) return 'SON ON';
    return fallback[action] ?? '';
  }

  #sourceOptions() {
    const available = this.status.sources;
    const chosen = (this.#config?.favorites ?? []).flatMap(favorite => {
      const source = available.find(item => item.index === favorite.index);
      return source ? [{ ...source, label: favorite.label || source.name }] : [];
    });
    return (chosen.length ? chosen : available).slice(0, 7);
  }

  #show() {
    const { state, value, audio, modes } = this.status;
    let color = '#e9a23b';
    if (state === 'error') color = '#e85d65';
    else if (state === 'ready' && value !== null && !audio?.mute) {
      color = this.#config.levelColors ? subColor(value, this.#config.color) : this.#config.color;
    }
    let labels = [];
    let speakers;
    if (this.#page === 'speakers') {
      speakers = speakerHome(audio?.speakers);
      const layout = channelLayout(audio?.speakers);
      labels = ['RETOUR', ...speakers.map(tile => tile.text), layout ? `${layout} INFO`.slice(0, 8) : 'AUDIO'];
    } else if (this.#page === 'shortcuts') {
      labels = this.#config?.buttons.map(button => this.#shortcutLabel(button)) ?? ['SUB', 'A CONFIG'];
      if (!labels[0]) labels[0] = this.#config?.label ?? 'SUB';
      if (!labels[1]) labels[1] = value === null ? 'INDISPO' : formatLevel(trimLevel(value), this.#config?.display);
    } else if (this.#page === 'audio') {
      const inLayout = channelLayout(audio?.input);
      const outLayout = channelLayout(audio?.speakers);
      labels = ['RETOUR', (audio?.signal || 'AUDIO').slice(0, 8), `IN ${inLayout || '—'}`.slice(0, 8), ...compactChannels(audio?.input), `OUT ${outLayout || '—'}`.slice(0, 8), ...compactChannels(audio?.speakers)];
    } else if (this.#page === 'sources') {
      const sourceOptions = this.#sourceOptions();
      labels = ['RETOUR', ...sourceOptions.map(source => `${source.selected ? '>' : ''}${source.label ?? source.name}`.slice(0, 8))];
      if (!sourceOptions.length) labels.push('INDISPO');
    } else if (this.#page === 'meters') {
      const display = this.#config?.display ?? 'native';
      const sub = trimLevel(value);
      const center = trimLevel(this.status.center);
      labels = ['RETOUR', fitLevel('SUB', sub, display), hbar(levelFraction(sub)), fitLevel('VOL', this.status.main, display), hbar(levelFraction(this.status.main)), fitLevel('CTR', center, display), hbar(levelFraction(center)), plot(this.#history)];
    } else if (this.#page === 'sound') {
      const selected = modes.find(mode => mode.index === this.#modeIndex);
      const current = modes.find(mode => mode.selected);
      const layout = channelLayout(audio?.speakers);
      labels = ['RETOUR', 'MODE SON', selected?.label ?? (state === 'ready' ? 'INDISPO' : 'VEILLE')];
      if (layout) labels.push(`OUT ${layout}`.slice(0, 8));
      if (current && current.index !== selected?.index) labels.push('ACTUEL', current.label);
      if (selected) labels.push('MOLETTE', selected.selected ? 'ACTIF' : 'CLIC OK');
    } else {
      const channels = activeChannels(audio?.input);
      const detail = [audio?.source, audio?.inputText || audio?.signal];
      labels = ['RETOUR', 'ENTREE', ...oledLines(detail.filter(Boolean), 2), ...oledLines(channels, 4)];
      if (!channels.length && labels.length < 8) labels.push(audio ? 'AUCUNE' : 'INDISPO');
    }
    this.frame = { page: this.#page, dial: this.#dial, color, labels, speakers, display: this.#config?.display ?? 'native', rotation: this.#config?.rotation ?? 0, overlay: this.#overlay, modeIndex: this.#modeIndex };
    this.#render(this.frame);
  }

  async #readLevel(denon, target) {
    if (target === 'main') return denon.readMain();
    const value = target === 'center' ? await denon.readCenter() : await denon.readSub();
    return trimLevel(value);
  }

  async #adjust(denon, target, detents) {
    let level = await this.#readLevel(denon, target);
    if (denon !== this.#denon) return;
    if (!level) {
      this.status = { ...this.status, message: 'Ce niveau est indisponible pour la source ou le mode actuel.' };
      this.#show();
      return;
    }
    const max = Math.floor(level.max * 2) / 2;
    const desired = Math.min(max, Math.max(level.min, (Math.round(level.value * 2) + detents * this.#config.step * 2) / 2));
    if (desired !== level.value) {
      if (target === 'main') await denon.setMain(desired);
      else if (target === 'center') await denon.setCenter(desired);
      else await denon.setSub(desired);
      for (let attempt = 0; attempt < 4 && denon === this.#denon; attempt++) {
        if (attempt) await delay(90);
        level = await this.#readLevel(denon, target);
        if (level?.value === desired) break;
      }
    }
    if (denon !== this.#denon) return;
    const key = target === 'sub' ? 'value' : target;
    this.status = { ...this.status, [key]: target === 'main' ? level : (level?.value ?? null), message: level?.value === desired ? '' : 'Le Denon n’a pas confirmé le nouveau niveau.' };
    if (level) {
      const name = target === 'sub' ? this.#config.label : dialFullNames[target];
      this.#overlay = { text: `${name} ${formatLevel(level, this.#config.display)} ${hbar(levelFraction(target === 'main' ? level : trimLevel(level.value)))}`, expires: Date.now() + 2100 };
    }
    this.#show();
  }

  async #sync(denon) {
    if (!(await denon.readPower())) {
      if (denon !== this.#denon) return;
      this.#pending.clear();
      this.#nextAudio = 0;
      this.#overlay = undefined;
      this.status = emptyStatus('standby');
      this.#show();
      return;
    }
    const diagnostic = Date.now() >= this.#nextAudio;
    const refreshSources = Date.now() >= this.#nextSources;
    const [value, main, center, audio, rawModes, sources] = await Promise.all([
      denon.readSub().catch(() => null), denon.readMain().catch(() => null), denon.readCenter().catch(() => null),
      diagnostic ? denon.readAudio().catch(() => null) : this.status.audio,
      diagnostic && this.#page === 'sound' ? denon.readModes().catch(() => []) : this.status.modes,
      refreshSources ? denon.readSources().catch(() => this.status.sources) : this.status.sources,
    ]);
    if (denon !== this.#denon) return;
    if (diagnostic) this.#nextAudio = Date.now() + 2500;
    if (refreshSources) this.#nextSources = Date.now() + 10000;
    const modes = rankModes(rawModes, channelLayout(audio?.input));
    if (!modes.some(mode => mode.index === this.#modeIndex)) this.#modeIndex = modes[0]?.index ?? null;
    this.#history = [...this.#history, levelFraction(main)].slice(-16);
    const channels = audio && { ...audio, inputLayout: channelLayout(audio.input), outputLayout: channelLayout(audio.speakers) };
    this.status = { state: 'ready', message: audio ? '' : 'Informations du signal momentanément indisponibles.', value, main, center, audio: channels, modes, sources };
    this.#show();
  }

  async #update(denon, target, detents, button) {
    try {
      if (target) return await this.#adjust(denon, target, detents);
      if (button?.action === 'sound_mode') {
        const modes = await denon.readModes();
        const mode = modes.find(mode => mode.index === button.source && mode.name === button.name);
        if (!mode || denon !== this.#denon) return;
        if (!mode.selected) await denon.setMode(mode.index);
        if (denon !== this.#denon) return;
        this.selectPage('shortcuts');
      } else if (button) {
        await denon.run(button.action, button.source);
      }
      if (denon !== this.#denon) return;
      if (button) { this.#nextAudio = 0; this.#nextSources = 0; }
      await this.#sync(denon);
    } catch (error) {
      if (denon !== this.#denon) return;
      this.#pending.clear();
      this.#nextAudio = 0;
      this.#overlay = undefined;
      this.status = emptyStatus('error', error.message);
      this.#show();
    }
  }

  refresh(force = true) {
    const loadPage = this.status.state === 'ready' && ((this.#page === 'sound' && this.#nextAudio === 0) || (this.#page === 'sources' && this.#nextSources === 0));
    if (this.#inFlight || !this.#denon || (!force && !this.#pending.size && !this.#actions.length && !loadPage)) return this.#inFlight;
    const [target, detents] = this.#pending.entries().next().value ?? [];
    if (target) this.#pending.delete(target);
    const button = target ? undefined : this.#actions.shift();
    this.#inFlight = this.#update(this.#denon, target, detents, button).finally(() => { this.#inFlight = undefined; });
    return this.#inFlight;
  }
}
