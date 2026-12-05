import { setTimeout as delay } from 'node:timers/promises';
import { Denon, actions } from './denon.mjs';
import { channelLayout, modeLabel, rankModes } from './display.mjs';
import { infoLabel } from './screen.mjs';
import { ENTITY, callHomeAssistant } from './homeassistant.mjs';

const previousDefaults = ['dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'mute', 'power', 'show_input', 'show_speakers'];
const defaults = ['dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'source_menu', 'show_info', 'mute', 'battery'];
// Une extinction du Quick Keys à batterie quasi vide n’éteint pas l’ampli.
const EMPTY_BATTERY = 5;
// À l’extinction, le dongle signale le Quick Keys « lost » environ une seconde avant « offline ».
const SWITCH_OFF_MS = 5_000;
const legacyInfo = ['show_levels', 'show_audio', 'show_input', 'show_speakers'];
const QUIET_MS = 1500;
const DIM_MS = 30_000;
const HOLD_MS = 700;
const DOUBLE_MS = 400;
// Repères de l’écran : symboles de la police du Quick Keys plutôt que du texte.
const BACK = '◄';
const LOW_BATTERY = 15;
const SLEEP_CHOICES = [0, 2, 5, 10, 30];
const SCREEN_OFF_CHOICES = [0, 1, 2, 5, 10, 30];
const IDLE_OFF_CHOICES = [0, 5, 10, 15, 30, 60];
const OFF = '#000000';
const AMBER = '#e9a23b';
const MUTED = '#ff2d2d';
const targets = ['sub', 'main', 'center'];
const pages = ['shortcuts', 'sources', 'sound', 'meters'];
const dialNames = { sub: 'SUB', main: 'VOL', center: 'CTR' };
const fallback = { mute: 'MUET', source: 'SOURCE', source_menu: 'SOURCES', power: 'MARCHE', power_on: 'ALLUMER', standby: 'VEILLE', ha_toggle: 'SUB HA', dial_sub: 'SUB', dial_main: 'VOL', dial_center: 'CTR', sound_menu: 'SON', show_info: 'INFOS' };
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
  const trimDisplay = input.trimDisplay ?? 'db';
  if (!['db', 'percent'].includes(trimDisplay)) throw new Error('Unité du sub et de la centrale invalide.');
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
    const oldInfo = legacyInfo.includes(button?.action);
    const migrate = ![2, 3, 4].includes(input.layoutVersion) && (!button || (!name && (button.action === previousDefaults[index] || (button.action === 'none' && input.layoutVersion !== 1))));
    // v0.9 : la touche VEILLE par défaut devient la batterie du Quick Keys.
    const toBattery = input.layoutVersion === 3 && index === 7 && button?.action === 'power' && !name;
    const action = oldInfo && !migrate ? 'show_info' : migrate || toBattery ? defaultAction : (button?.action ?? 'none');
    const source = Number(button?.source);
    if (!actions.includes(action) || name.length > 8 || /[\x00-\x1f\x7f]/.test(name)) throw new Error(`Raccourci ${index + 1} invalide.`);
    if (action === 'source' && (!Number.isInteger(source) || source < 1 || source > 99)) {
      throw new Error(`Indique un numéro de source sur le raccourci ${index + 1}.`);
    }
    return { action, label: name, source: action === 'source' ? source : null };
  });
  const sleep = Number(input.sleep ?? 5);
  if (!SLEEP_CHOICES.includes(sleep)) throw new Error('Délai de veille du Quick Keys invalide.');
  const screenOff = Number(input.screenOff ?? 2);
  if (!SCREEN_OFF_CHOICES.includes(screenOff)) throw new Error('Délai d’extinction de l’écran invalide.');
  const idleOff = Number(input.idleOff ?? 0);
  if (!IDLE_OFF_CHOICES.includes(idleOff)) throw new Error('Délai d’extinction du sub et du Quick Keys invalide.');
  const holdVolume = input.holdVolume === null || input.holdVolume === undefined || input.holdVolume === '' ? null : Number(input.holdVolume);
  if (holdVolume !== null && !(Number.isFinite(holdVolume) && holdVolume >= 0 && holdVolume <= 100)) throw new Error('Volume de référence invalide (0 à 100 %).');
  const ha = validateHomeAssistant(input.ha);
  const setButton = input.setButton ?? 'pages';
  if (!['pages', 'ha_toggle', 'mute'].includes(setButton)) throw new Error('Action du bouton Set invalide.');
  const wheelButton = input.wheelButton ?? 'dial';
  if (!['dial', 'mute'].includes(wheelButton)) throw new Error('Action du bouton de la molette invalide.');
  if ((setButton === 'ha_toggle' || buttons.some(button => button.action === 'ha_toggle')) && !ha) throw new Error('Configure Home Assistant (adresse, jeton, entité) avant de lui confier un bouton.');
  return { url: url.origin, label, color, step, display, trimDisplay, rotation, sleep, screenOff, idleOff, favorites: sources, levelColors: input.levelColors !== false, invert: input.invert === true, followQuickKeys: input.followQuickKeys !== false, holdVolume, setButton, wheelButton, ha, layoutVersion: 4, buttons };
}

/** Home Assistant optionnel : null si non renseigné, sinon adresse, jeton, entité et suivi de l’ampli. */
function validateHomeAssistant(input) {
  if (!input || (!input.url && !input.entity && !input.token)) return null;
  let url;
  try { url = new URL(String(input.url).trim()); } catch { throw new Error('Indique l’adresse de Home Assistant (ex. http://192.168.0.10:8123).'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search) throw new Error('Adresse Home Assistant invalide.');
  const entity = String(input.entity ?? '').trim();
  if (!ENTITY.test(entity)) throw new Error('Entité Home Assistant invalide (ex. switch.subwoofer).');
  const token = String(input.token ?? '').trim();
  if (!token || token.length > 512 || /\s/.test(token)) throw new Error('Jeton Home Assistant manquant ou invalide.');
  return { url: url.origin, token, entity, followAmp: input.followAmp === true };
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
  const value = level.value + level.offset;
  // Niveaux signés (sub, centrale : −12…+12 dB) : « + » devant une valeur positive.
  const sign = level.min < 0 && value > 0 ? '+' : '';
  return `${sign}${value}${unit && level.unit ? ` ${level.unit}` : ''}`;
}

/** Couleur de l’anneau selon la position du niveau (mêmes seuils que l’ancien code du sub : -8, -3, +2, +7 dB). */
function levelColor(fraction, color) {
  if (fraction === null) return color;
  if (fraction <= 4 / 24) return '#5279ff';
  if (fraction < 9 / 24) return '#23c9e8';
  if (fraction <= 14 / 24) return color;
  if (fraction <= 19 / 24) return '#f0ab3c';
  return '#ff535f';
}

export function levelFraction(level) {
  if (!level || !(level.max > level.min)) return null;
  return Math.max(0, Math.min(1, (level.value - level.min) / (level.max - level.min)));
}

const signalNames = [[/atmos/i, 'ATMOS'], [/truehd/i, 'THD'], [/(dolby digital|dd)\s*(plus|\+)/i, 'DD+'], [/dolby digital|^dd\b/i, 'DD'], [/dts:?x/i, 'DTS:X'], [/dts[- ]?hd/i, 'DTS-HD'], [/dts/i, 'DTS'], [/pcm/i, 'PCM']];

/** Signal reçu sur 8 caractères : format abrégé + disposition des canaux (`PCM 5.1`, `DD+ 5.1`). */
export function signalLabel(signal, layout = '') {
  if (!signal) return '';
  const name = signalNames.find(([pattern]) => pattern.test(signal))?.[1] ?? signal.toUpperCase();
  if (!layout) return name.slice(0, 8);
  return [`${name} ${layout}`, `${name}${layout}`].find(text => text.length <= 8) ?? name.slice(0, 8);
}

/** Nom + valeur sur 8 caractères : retire l’espace puis l’unité si nécessaire. */
function fitLevel(name, level, display) {
  if (!level) return `${name} —`;
  const value = formatLevel(level, display, false);
  const unit = display === 'percent' ? '%' : level.unit;
  return [`${name} ${value}${unit}`, `${name}${value}${unit}`, `${name} ${value}`, `${name}${value}`].find(text => text.length <= 8) ?? `${name}${value}`.slice(0, 8);
}

export class Bridge {
  #config;
  #denon;
  #pending = new Map();
  #connect;
  #actions = [];
  #inFlight;
  #render;
  #nextAudio = 0;
  #nextSources = 0;
  #page = 'shortcuts';
  #dial = 'sub';
  #modeIndex = null;
  #held = null;
  #lastTap = null;
  #shift = false;
  #standbySince = null;
  #idleDone = false;
  #clock;
  #lastTurn = 0;
  #lastActivity = 0;
  #quickKeys = { radio: null, battery: null, lostAt: null };
  #homeAssistant;
  #haError = '';
  status = emptyStatus('unconfigured');
  frame = { page: 'shortcuts', dial: 'sub', labels: ['SUB', 'A CONFIG'], color: AMBER, brightness: 'full', sleep: 5 };

  constructor(render, clock = Date.now, connect = (url) => new Denon(url), homeAssistant = callHomeAssistant) {
    this.#connect = connect; this.#homeAssistant = homeAssistant; this.#render = render; this.#clock = clock; this.#lastActivity = clock(); }

  configure(config) {
    this.#config = config;
    this.#denon = this.#connect(config.url);
    this.#pending.clear();
    this.#actions = [];
    this.#nextAudio = 0;
    this.#nextSources = 0;
    this.#modeIndex = null;
    this.status = emptyStatus('connecting');
    this.#show();
  }

  turn(direction) {
    if (direction !== 1 && direction !== -1) return;
    if (this.#wake()) return;
    const now = this.#clock();
    const step = direction * (this.#config?.invert ? -1 : 1);
    this.#lastActivity = now;
    if (this.#page === 'sound') {
      const modes = this.status.modes;
      if (!modes.length) return;
      const start = Math.max(0, modes.findIndex(mode => mode.index === this.#modeIndex));
      this.#modeIndex = modes[(start + step + modes.length) % modes.length].index;
      this.#show();
      return;
    }
    const level = this.#level(this.#dial);
    if (this.status.state !== 'ready' || !level) return;
    // Accélération : crans lents = un pas, rotation rapide = 2 puis 4 pas (un cran toutes les 40–60 ms).
    const gap = now - this.#lastTurn;
    const speed = gap < 50 ? 4 : gap < 100 ? 2 : 1;
    this.#lastTurn = now;
    const target = this.#dial;
    const max = Math.floor(level.max * 2) / 2;
    const desired = Math.min(max, Math.max(level.min, (Math.round(level.value * 2) + step * speed * this.#config.step * 2) / 2));
    if (desired === level.value) return this.#show();
    // Affichage optimiste : la valeur visée s’affiche tout de suite, le Denon suit.
    this.#setLevel(target, { ...level, value: desired });
    this.#pending.set(target, desired);
    this.#show();
  }

  /**
   * Écran éteint : le premier geste ne fait que le rallumer, et décale le texte d’un cran
   * (une fois sur deux) pour limiter le marquage de l’OLED.
   */
  #wake() {
    if (this.frame.brightness !== 'off') return false;
    this.#lastActivity = this.#clock();
    this.#shift = !this.#shift;
    this.#show();
    return true;
  }

  press(key) {
    if (this.#wake()) return;
    this.#lastActivity = this.#clock();
    this.#held = { key, at: this.#lastActivity, done: false };
    if (key === 8) {
      if (this.#config?.setButton === 'ha_toggle') return this.#queue({ action: 'ha_toggle' });
      if (this.#config?.setButton === 'mute') return this.#queue({ action: 'mute' });
      return this.selectPage(pages[(pages.indexOf(this.#page) + 1) % pages.length]);
    }
    if (key === 9) {
      if (this.#page === 'sound') {
        const mode = this.status.modes.find(item => item.index === this.#modeIndex);
        if (mode) this.#queue({ action: 'sound_mode', source: mode.index, name: mode.name });
        return;
      }
      if (this.#config?.wheelButton === 'mute') return this.#queue({ action: 'mute' });
      const next = targets[(targets.indexOf(this.#dial) + 1) % targets.length];
      this.selectDial(next);
      return;
    }
    if (this.#page !== 'shortcuts') {
      if (key === 0) this.selectPage('shortcuts');
      else if (this.#page === 'sources') {
        const source = this.#sourceOptions()[key - 1];
        if (source && !source.selected) this.#queue({ action: 'source', source: source.index });
        if (source) this.selectPage('shortcuts');
      }
      return;
    }
    const button = this.#config?.buttons[key];
    if (!button) return;
    // Double appui sur SUB : bascule l’entité Home Assistant (alimentation du caisson).
    const tap = this.#lastTap;
    this.#lastTap = { key, at: this.#lastActivity };
    if (button.action === 'dial_sub' && this.#config.ha && tap?.key === key && this.#lastActivity - tap.at <= DOUBLE_MS) {
      this.#lastTap = null;
      return this.#queue({ action: 'ha_toggle' });
    }
    if (button.action.startsWith('dial_')) this.selectDial(button.action.slice(5));
    else if (button.action === 'show_info') this.selectPage('meters');
    else if (button.action === 'source_menu') this.selectPage('sources');
    else if (button.action === 'sound_menu') this.selectPage('sound');
    else if (!['none', 'battery'].includes(button.action)) this.#queue(button);
  }

  /** Ampli en veille depuis « idleOff » minutes : sub éteint (Home Assistant), Quick Keys mis en veille. */
  #idleOff(now) {
    const minutes = this.#config?.idleOff ?? 0;
    if (!minutes || this.#idleDone || this.#standbySince === null || now - this.#standbySince < minutes * 60_000) return;
    this.#idleDone = true;
    if (this.#config.ha) void this.#callHomeAssistant('turn_off');
    this.#show();
  }

  /** Relâchement d’une touche : met fin à l’appui long. */
  release(key) {
    if (this.#held?.key === key) this.#held = null;
  }

  /** Appui long sur une touche de molette : sub et centrale à 0 dB, volume au volume de référence. */
  #holdReset(now) {
    const held = this.#held;
    if (!held || held.done || now - held.at < HOLD_MS || this.#page !== 'shortcuts') return;
    held.done = true;
    const action = this.#config?.buttons[held.key]?.action ?? '';
    if (!action.startsWith('dial_') || this.status.state !== 'ready') return;
    const target = action.slice(5);
    const level = this.#level(target);
    if (!level) return;
    let desired = 0;
    if (target === 'main') {
      if (this.#config.holdVolume === null) return;
      desired = Math.round((level.min + (level.max - level.min) * this.#config.holdVolume / 100) * 2) / 2;
    }
    this.#lastActivity = now;
    if (desired === level.value) return this.#show();
    this.#setLevel(target, { ...level, value: desired });
    this.#pending.set(target, desired);
    this.#show();
  }

  /**
   * État radio et batterie du Quick Keys (lus sur le dongle). Seul un changement entre deux états
   * connus pilote l’ampli : éteint → veille, rallumé → marche ; hors de portée ou batterie vide : rien.
   */
  observeQuickKeys({ radio = null, battery = null } = {}) {
    const previous = this.#quickKeys;
    const now = this.#clock();
    const lostAt = radio !== 'lost' ? null : previous.radio === 'online' ? now : previous.lostAt;
    this.#quickKeys = { radio, battery: battery ?? previous.battery, lostAt };
    if (this.#config?.followQuickKeys && previous.radio && radio && previous.radio !== radio) {
      const switchedOff = previous.radio === 'online' || (previous.radio === 'lost' && previous.lostAt !== null && now - previous.lostAt <= SWITCH_OFF_MS);
      if (radio === 'offline' && switchedOff && !(previous.battery !== null && previous.battery <= EMPTY_BATTERY)) this.#queue({ action: 'standby' });
      else if (previous.radio === 'offline' && radio === 'online') this.#queue({ action: 'power_on' });
    }
    if (this.#config?.buttons.some(button => ['battery', 'show_info'].includes(button.action)) && this.#quickKeys.battery !== previous.battery) this.#show();
  }

  async #callHomeAssistant(service) {
    const ha = this.#config?.ha;
    if (!ha) return;
    try {
      await this.#homeAssistant(ha, service);
      this.#haError = '';
    } catch (error) {
      this.#haError = error.message;
      this.status = { ...this.status, message: error.message };
      this.#show();
    }
  }

  #queue(button) {
    if (this.#actions.length < 8) this.#actions.push(button);
  }

  selectDial(target) {
    if (!targets.includes(target)) return false;
    this.#dial = target;
    this.#page = 'shortcuts';
    this.#lastActivity = this.#clock();
    this.#show();
    return true;
  }

  selectPage(page) {
    if (page === 'home') page = 'shortcuts';
    if (page === 'info') page = 'meters';
    this.#lastActivity = this.#clock();
    if (!pages.includes(page)) return false;
    if (page !== this.#page) {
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

  /** Baisse la luminosité après 30 s sans action (économie de batterie). */
  tick(now = this.#clock()) {
    this.#holdReset(now);
    this.#idleOff(now);
    if (this.#brightness(now) !== this.frame.brightness || this.#ringColor(now) !== this.frame.color) this.#show();
  }

  /** Anneau : éteint en veille, rouge en sourdine, sinon couleur du niveau ; clignote si la batterie est faible. */
  #ringColor(now = this.#clock()) {
    const { state, audio } = this.status;
    let color = AMBER;
    if (state === 'standby') color = OFF;
    else if (state === 'ready' && audio?.mute) color = MUTED;
    else if (state === 'ready') {
      color = this.#config.levelColors ? levelColor(levelFraction(this.#level(this.#dial)), this.#config.color) : this.#config.color;
    }
    const battery = this.#quickKeys.battery;
    if (battery !== null && battery <= LOW_BATTERY && this.#quickKeys.radio === 'online') {
      const lit = Math.floor(now / 1000) % 2 === 0;
      return lit ? (color === OFF ? AMBER : color) : OFF;
    }
    return color;
  }

  #brightness(now = this.#clock()) {
    const off = (this.#config?.screenOff ?? 0) * 60_000;
    if (off && now - this.#lastActivity >= off) return 'off';
    return this.status.state === 'ready' && now - this.#lastActivity < DIM_MS ? 'full' : 'low';
  }

  /** Unité d’affichage : volume selon « display », sub et centrale en dB ou en %. */
  #unit(target) {
    if (target === 'main') return this.#config?.display ?? 'native';
    return this.#config?.trimDisplay === 'percent' ? 'percent' : 'native';
  }

  #level(target) {
    if (target === 'main') return this.status.main;
    return trimLevel(target === 'center' ? this.status.center : this.status.value);
  }

  #sourceLabel(name, sources = this.status.sources) {
    const source = sources.find(item => item.name === name);
    const favorite = this.#config?.favorites.find(item => item.index === source?.index);
    return favorite?.label || name;
  }

  #setLevel(target, level) {
    const key = target === 'sub' ? 'value' : target;
    this.status = { ...this.status, [key]: target === 'main' ? level : (level?.value ?? null) };
  }

  #shortcutLabel({ action, label }) {
    if (label) return label;
    if (action.startsWith('dial_')) {
      const target = action.slice(5);
      const level = this.#level(target);
      const display = this.#unit(target);
      if (target !== this.#dial) return fitLevel(dialNames[target], level, display);
      // Touche de la molette active : repère « ► », qui saute s’il manque de place.
      if (!level) return `►${dialNames[target]}`;
      const value = formatLevel(level, display, display === 'percent');
      return [`►${dialNames[target]}${value}`, `${dialNames[target]}${value}`].find(text => text.length <= 8) ?? `${dialNames[target]}${value}`.slice(0, 8);
    }
    if (action === 'power') return this.status.state === 'ready' ? 'VEILLE' : 'ALLUMER';
    if (action === 'battery') {
      const battery = this.#quickKeys.battery;
      if (battery === null) return 'BAT —';
      return battery <= 15 ? `BAT!${battery}%` : `BAT ${battery}%`;
    }
    const audio = this.status.audio;
    if (action === 'sound_menu' && audio?.sound) return modeLabel(audio.sound);
    if (action === 'source_menu' && audio?.source) return `SRC ${this.#sourceLabel(audio.source)}`.slice(0, 8);
    if (action === 'show_info' && this.#quickKeys.battery !== null && this.#quickKeys.battery <= LOW_BATTERY) return `BAT!${this.#quickKeys.battery}%`;
    if (action === 'show_info' && audio) return infoLabel(audio.speakers, audio.outputLayout || channelLayout(audio.speakers));
    if (action === 'mute' && this.status.audio?.mute) return '♪ OFF';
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
    const color = this.#ringColor();
    let labels = [];
    if (this.#page === 'shortcuts') {
      labels = this.#config?.buttons.map(button => this.#shortcutLabel(button)) ?? ['SUB', 'A CONFIG'];
      if (!labels[0]) labels[0] = this.#config?.label ?? 'SUB';
      if (!labels[1]) labels[1] = value === null ? 'INDISPO' : formatLevel(trimLevel(value), this.#unit('sub'));
    } else if (this.#page === 'sources') {
      const sourceOptions = this.#sourceOptions();
      labels = [BACK, ...sourceOptions.map(source => `${source.selected ? '✓' : ''}${source.label ?? source.name}`.slice(0, 8))];
      if (!sourceOptions.length) labels.push('INDISPO');
    } else if (this.#page === 'meters') {
      // Infos en texte : source, signal reçu, sortie, mode, niveaux, batterie.
      const battery = this.#quickKeys.battery;
      const output = audio?.outputLayout || channelLayout(audio?.speakers);
      labels = [
        BACK,
        audio?.source ? `SRC ${this.#sourceLabel(audio.source)}`.slice(0, 8) : 'SRC —',
        signalLabel(audio?.signal, audio?.inputLayout) || 'IN —',
        output ? `OUT ${output}`.slice(0, 8) : 'OUT —',
        audio?.sound ? modeLabel(audio.sound) : 'MODE —',
        fitLevel('SUB', trimLevel(value), this.#unit('sub')),
        fitLevel('VOL', this.status.main, this.#unit('main')),
        battery === null ? 'BAT —' : `BAT ${battery}%`,
      ];
    } else {
      const selected = modes.find(mode => mode.index === this.#modeIndex);
      const current = modes.find(mode => mode.selected);
      const layout = channelLayout(audio?.speakers);
      // ► = choix de la molette, ✓ = mode en cours sur l’ampli ; colonne de droite pour les infos.
      labels = [
        BACK,
        selected ? `►${selected.label}`.slice(0, 8) : (state === 'ready' ? 'INDISPO' : 'VEILLE'),
        selected ? (selected.selected ? '✓ ACTIF' : 'CLIC OK') : '',
        '',
        current && current.index !== selected?.index ? `✓${current.label}`.slice(0, 8) : '',
        layout ? `OUT ${layout}`.slice(0, 8) : '',
        '',
        '',
      ];
    }
    if (this.#shift) labels = labels.map(label => label.length < 8 ? ` ${label}` : label);
    this.frame = { page: this.#page, dial: this.#dial, color, labels, brightness: this.#brightness(), sleep: this.#idleDone ? 1 : this.#config?.sleep ?? 5, display: this.#config?.display ?? 'native', trimDisplay: this.#config?.trimDisplay ?? 'db', rotation: this.#config?.rotation ?? 0, modeIndex: this.#modeIndex };
    this.#render(this.frame);
  }


  /**
   * Envoie la valeur visée sans la relire aussitôt : l’AVR-X2800H renvoie encore
   * l’ancien volume ~100 ms après un réglage, ce qui faisait reculer la molette.
   * La synchronisation suivante (1,5 s après le dernier cran) confirme le niveau.
   */
  async #adjust(denon, target, desired) {
    if (target === 'main') await denon.setMain(desired);
    else if (target === 'center') await denon.setCenter(desired);
    else await denon.setSub(desired);
  }

  async #sync(denon) {
    const started = this.#clock();
    if (!(await denon.readPower())) {
      if (denon !== this.#denon) return;
      this.#pending.clear();
      this.#nextAudio = 0;
      const wasReady = this.status.state === 'ready';
      this.status = emptyStatus('standby', this.#haError);
      this.#standbySince ??= this.#clock();
      this.#show();
      if (wasReady && this.#config?.ha?.followAmp) void this.#callHomeAssistant('turn_off');
      return;
    }
    const diagnostic = this.#clock() >= this.#nextAudio;
    const refreshSources = this.#clock() >= this.#nextSources;
    const [value, main, center, audio, rawModes, sources] = await Promise.all([
      denon.readSub().catch(() => null), denon.readMain().catch(() => null), denon.readCenter().catch(() => null),
      diagnostic ? denon.readAudio().catch(() => null) : this.status.audio,
      diagnostic && this.#page === 'sound' ? denon.readModes().catch(() => []) : this.status.modes,
      refreshSources ? denon.readSources().catch(() => this.status.sources) : this.status.sources,
    ]);
    if (denon !== this.#denon) return;
    if (diagnostic) this.#nextAudio = this.#clock() + 2500;
    if (refreshSources) this.#nextSources = this.#clock() + 10000;
    const modes = rankModes(rawModes, channelLayout(audio?.input));
    if (!modes.some(mode => mode.index === this.#modeIndex)) this.#modeIndex = modes[0]?.index ?? null;
    // Un cran arrivé pendant la lecture garde la valeur affichée : le Denon n’a pas encore suivi.
    const turning = this.#pending.size > 0 || this.#lastTurn >= started;
    const levels = turning && this.status.state === 'ready' ? { value: this.status.value, main: this.status.main, center: this.status.center } : { value, main, center };
    const channels = audio && { ...audio, inputLayout: channelLayout(audio.input), outputLayout: channelLayout(audio.speakers) };
    const wasStandby = this.status.state === 'standby';
    this.#standbySince = null;
    this.#idleDone = false;
    this.status = { state: 'ready', message: this.#haError || (audio ? '' : 'Informations du signal momentanément indisponibles.'), ...levels, audio: channels, modes, sources };
    this.#show();
    if (wasStandby && this.#config?.ha?.followAmp) void this.#callHomeAssistant('turn_on');
  }

  async #update(denon, target, desired, button) {
    try {
      if (target) return await this.#adjust(denon, target, desired);
      if (button?.action === 'sound_mode') {
        const modes = await denon.readModes();
        const mode = modes.find(mode => mode.index === button.source && mode.name === button.name);
        if (!mode || denon !== this.#denon) return;
        if (!mode.selected) await denon.setMode(mode.index);
        if (denon !== this.#denon) return;
        this.selectPage('shortcuts');
      } else if (button?.action === 'ha_toggle') {
        await this.#callHomeAssistant('toggle');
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
      this.status = emptyStatus('error', error.message);
      this.#show();
    }
  }

  refresh(force = true) {
    const loadPage = this.status.state === 'ready' && ((this.#page === 'sound' && this.#nextAudio === 0) || (this.#page === 'sources' && this.#nextSources === 0));
    // La synchronisation périodique attend que la molette se calme.
    const quiet = this.#clock() - this.#lastTurn >= QUIET_MS;
    if (this.#inFlight || !this.#denon) return this.#inFlight;
    if (!this.#pending.size && !this.#actions.length && !loadPage && !(force && quiet)) return this.#inFlight;
    const [target, desired] = this.#pending.entries().next().value ?? [];
    if (target) this.#pending.delete(target);
    const button = target ? undefined : this.#actions.shift();
    this.#inFlight = this.#update(this.#denon, target, desired, button).finally(() => { this.#inFlight = undefined; });
    return this.#inFlight;
  }
}
