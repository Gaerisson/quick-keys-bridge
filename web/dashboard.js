const byId = (id) => document.getElementById(id);
const form = byId('settings');
const save = form.querySelector('button[type=submit]');
const displayButtons = [...byId('display-selector').querySelectorAll('button')];
const dialButtons = [...byId('dial-selector').querySelectorAll('button')];
const writeHeaders = { 'Content-Type': 'application/json', 'X-Quick-Keys': 'config' };
const rows = [];
const actions = Object.entries({ none: 'Aucune', dial_sub: 'Molette · subwoofer', dial_main: 'Molette · volume principal', dial_center: 'Molette · centrale', sound_menu: 'Ouvrir les modes son', source_menu: 'Afficher les sources favorites', show_info: 'Infos : plan des enceintes, appui = page Infos', mute: 'Basculer la sourdine', power: 'Allumer / mettre en veille', source: 'Choisir une source', power_on: 'Allumer', standby: 'Mettre en veille', battery: 'Batterie du Quick Keys', ha_toggle: 'Basculer l’entité Home Assistant' });
const defaultActions = ['dial_sub', 'dial_main', 'dial_center', 'sound_menu', 'source_menu', 'show_info', 'mute', 'battery'];
const favoriteRows = [];
let currentSources = [];
let sourceSignature;
const levelText = (value) => value.toLocaleString('fr-FR').replace('-', '−');
const trimText = (value) => `${value > 0 ? '+' : ''}${levelText(value)}`;
const relativePercent = (value, min, max) => Math.max(0, Math.min(100, Math.round(100 * (value - min) / (max - min))));
const labels = { unconfigured: 'à configurer', connecting: 'connexion', ready: 'connecté', standby: 'en veille', searching: 'en attente', disabled: 'USB désactivé', error: 'erreur', pairing: 'appairage' };
const linkNames = { online: 'en ligne', offline: 'appairé, hors ligne', lost: 'liaison perdue' };
const glyphPattern = /[\u2580-\u259f\u2800-\u28ff]/;
let pairingBusy = false;
// Grille façade Denon : [colonne, rangée] sur 6 × 4. Caisson à gauche, puis la pièce (larges, avant, centre),
// hauteurs en rangée 1, surround en rangée 3, arrières en rangée 4.
const heightPattern = /^(?:FH|T[FSRM]|RH|SH|[FSB]D)[LR]$/;
const channelSpots = { SW: [1, 2], LFE: [1, 2], FWL: [2, 2], FL: [3, 2], C: [4, 2], FR: [5, 2], FWR: [6, 2], SL: [2, 3], TS: [4, 3], SR: [6, 3], SBL: [3, 4], SB: [4, 4], SBR: [5, 4] };
const spotOf = (label) => channelSpots[label] ?? (heightPattern.test(label) ? [label.endsWith('L') ? 3 : 5, 1] : null);

function el(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function field(text, input) {
  const label = el('label', text);
  label.append(input);
  return label;
}

for (let index = 0; index < 7; index++) {
  const row = el('fieldset');
  row.append(el('legend', `Touche ${index + 2}`));
  const input = el('select');
  const label = el('input');
  label.maxLength = 8;
  row.append(field('Entrée du Denon', input), field('Libellé OLED', label));
  byId('favorites').append(row);
  favoriteRows.push({ input, label });
}

function populateSources(selected) {
  const options = new Map(currentSources.map(source => [String(source.index), source.name]));
  for (const index of selected) {
    if (index && !options.has(index)) options.set(index, ({ 4: 'PC', 6: 'TV Audio' }[index] ?? `Source ${index}`));
  }
  for (const [position, { input }] of favoriteRows.entries()) {
    input.replaceChildren(new Option('Aucune', ''), ...[...options].map(([index, name]) => new Option(name, index)));
    input.value = selected[position] ?? '';
  }
}

function syncSources(sources) {
  const available = sources ?? [];
  const signature = JSON.stringify(available.map(({ index, name }) => [index, name]));
  if (sourceSignature === signature) return;
  sourceSignature = signature;
  currentSources = available;
  populateSources(favoriteRows.map(row => row.input.value));
}

for (let index = 0; index < 8; index++) {
  const row = el('fieldset');
  row.append(el('legend', `Touche ${index + 1}`));
  const action = el('select');
  for (const [value, text] of actions) action.add(new Option(text, value));
  action.value = defaultActions[index];
  const label = el('input');
  label.maxLength = 8;
  const source = el('input');
  source.type = 'number';
  source.min = '1';
  source.max = '99';
  source.placeholder = '1 CBL/SAT · 4 PC · 6 TV Audio';
  const sourceField = field('Index Denon de la source', source);
  const updateSource = () => {
    sourceField.hidden = action.value !== 'source';
    source.disabled = sourceField.hidden;
    source.required = !sourceField.hidden;
  };
  action.addEventListener('change', updateSource);
  row.append(field('Action', action), field('Libellé OLED', label), sourceField);
  byId('buttons').append(row);
  rows.push({ action, label, source, updateSource });
  updateSource();
}

async function api(path, options) {
  const response = await fetch(new URL(`/api/${path}`, window.location.origin), options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'La WebUI ne répond pas.');
  return data;
}

function statusBadge(id, device, status) {
  const badge = byId(id);
  badge.dataset.state = status.state;
  badge.textContent = `${device} · ${labels[status.state] ?? status.state}`;
}

function showChannels(gridId, channels, emptyText) {
  const grid = byId(gridId);
  const signature = JSON.stringify(channels ?? null);
  if (grid.dataset.signature === signature) return;
  grid.dataset.signature = signature;
  const placed = new Map();
  for (const channel of channels ?? []) {
    const spot = spotOf(channel.label);
    if (!spot) continue;
    // Hauteurs d’un même côté regroupées sur une seule case.
    const key = spot.join(':');
    const previous = placed.get(key);
    placed.set(key, { spot, labels: [...(previous?.labels ?? []), channel.label], active: Boolean(previous?.active || channel.active) });
  }
  const cells = [...placed.values()].map(({ spot, labels, active }) => {
    const cell = el('span', labels.join('·'));
    cell.className = 'channel';
    cell.dataset.active = String(active);
    cell.style.gridArea = `${spot[1]} / ${spot[0]}`;
    cell.title = `${labels.join(', ')} : ${active ? 'actif' : 'inactif'}`;
    cell.setAttribute('aria-label', cell.title);
    return cell;
  });
  grid.toggleAttribute('data-unavailable', !cells.length);
  grid.replaceChildren(...(cells.length ? cells : [el('p', emptyText || (channels ? 'Aucun canal signalé' : 'Indisponible'))]));
}

const countText = (channels, head, one, many) => {
  if (!channels) return '';
  const active = channels.filter(channel => channel.active).length;
  return [head, `${active} ${active === 1 ? one : many}`].filter(Boolean).join(' · ');
};

function showRoom(channels, layout) {
  showChannels('output-grid', channels);
  byId('output-count').textContent = countText(channels, layout, 'active', 'actives');
}

function showInput(channels, layout, text, signal) {
  showChannels('input-grid', channels, text);
  byId('input-count').textContent = countText(channels, [signal, layout].filter(Boolean).join(' '), 'canal', 'canaux');
}

const pageHints = {
  sound: 'Tourne la molette pour parcourir les modes, puis clique pour appliquer.',
  sources: 'Appuie sur la touche en face de l’entrée pour la sélectionner.',
  meters: 'Infos : source, signal reçu, sortie, mode son, subwoofer, volume et batterie du Quick Keys.',
};

function showFrame(frame) {
  const oled = byId('oled');
  const signature = JSON.stringify([frame.page, frame.dial, frame.labels, frame.color, frame.rotation, frame.brightness]);
  if (oled.dataset.signature === signature) return;
  oled.dataset.signature = signature;
  byId('device-display').style.setProperty('--ring-color', frame.color);
  byId('device-display').dataset.rotation = frame.rotation ?? 0;
  for (const button of displayButtons) button.setAttribute('aria-pressed', String(button.dataset.page === frame.page));
  for (const button of dialButtons) button.setAttribute('aria-pressed', String(button.dataset.dial === frame.dial));
  byId('page-hint').textContent = pageHints[frame.page] ?? 'La touche active montre la valeur, les autres une jauge. INFOS dessine les enceintes actives. Set fait défiler les pages.';
  oled.toggleAttribute('data-dim', frame.brightness === 'low');
  oled.toggleAttribute('data-off', frame.brightness === 'off');
  oled.replaceChildren(...Array.from({ length: 8 }, (_, i) => {
    const cell = el('span', frame.labels?.[i] || '');
    if (glyphPattern.test(frame.labels?.[i] || '')) cell.className = 'glyphs';
    return cell;
  }));
}

for (const button of [...displayButtons, ...dialButtons]) button.addEventListener('click', async () => {
  const isDial = Boolean(button.dataset.dial);
  for (const option of [...displayButtons, ...dialButtons]) option.disabled = true;
  byId('display-result').textContent = '';
  try {
    const change = isDial ? { target: button.dataset.dial } : { page: button.dataset.page };
    const { frame } = await api(isDial ? 'dial' : 'display', { method: 'PUT', headers: writeHeaders, body: JSON.stringify(change) });
    showFrame(frame);
  } catch (error) {
    byId('display-result').textContent = error.message;
  } finally {
    for (const option of [...displayButtons, ...dialButtons]) option.disabled = false;
  }
});

function showLink(hardware) {
  const transport = hardware.transport === 'usb' ? 'Câble USB' : hardware.transport === 'dongle' ? 'Dongle sans fil' : 'Aucune';
  byId('link-transport').textContent = hardware.state === 'disabled' ? 'USB désactivé' : transport;
  const radio = byId('link-radio');
  radio.textContent = hardware.transport === 'usb' ? (hardware.state === 'ready' ? 'connecté en câble' : '—') : (linkNames[hardware.radio] ?? (hardware.transport === 'dongle' ? 'aucun appairé' : '—'));
  radio.dataset.tone = hardware.state === 'ready' ? 'ok' : hardware.radio ? 'warn' : '';
  const battery = hardware.battery;
  byId('link-battery').textContent = battery == null ? '—' : `${battery} %`;
  byId('link-battery-bar').style.width = `${battery ?? 0}%`;
  byId('link-battery-bar').parentElement.toggleAttribute('data-low', battery != null && battery <= 15);
  byId('link-message').textContent = hardware.state === 'ready' ? '' : hardware.message;
  const slots = new Map((hardware.slots ?? []).map(slot => [slot.slot, slot]));
  const dongle = hardware.transport === 'dongle' || slots.size > 0;
  for (const card of byId('slots').children) {
    const slot = slots.get(Number(card.dataset.slot));
    card.dataset.link = slot?.link ?? 'empty';
    card.querySelector('.slot-state').textContent = slot ? (linkNames[slot.link] ?? `état ${slot.state}`) : dongle ? 'libre' : '—';
    card.querySelector('.slot-id').textContent = slot ? `${slot.type === 0x20 ? 'Quick Keys' : `Appareil 0x${slot.type.toString(16)}`} · ${slot.id}` : 'Vide';
    card.querySelector('[data-unpair]').disabled = pairingBusy || !slot;
    card.querySelector('[data-pair]').disabled = pairingBusy;
  }
}

function pairFeedback(message, error = false) {
  const result = byId('pair-result');
  result.textContent = message;
  result.toggleAttribute('data-error', error);
}

byId('slots').addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || pairingBusy) return;
  const slot = Number(button.dataset.pair || button.dataset.unpair);
  const card = button.closest('.slot');
  const occupied = card.dataset.link !== 'empty';
  if (button.dataset.unpair && !window.confirm(`Effacer l’appairage de l’emplacement ${slot} ? L’appareil devra être appairé de nouveau.`)) return;
  if (button.dataset.pair && occupied && !window.confirm(`L’emplacement ${slot} est occupé. Le remplacer par le Quick Keys câblé ?`)) return;
  pairingBusy = true;
  for (const control of byId('slots').querySelectorAll('button')) control.disabled = true;
  pairFeedback(button.dataset.pair ? 'Appairage en cours… le Quick Keys va redémarrer.' : 'Effacement en cours…');
  try {
    if (button.dataset.pair) {
      const result = await api('pairing', { method: 'POST', headers: writeHeaders, body: JSON.stringify({ slot }) });
      pairFeedback(`Quick Keys ${result.id} appairé sur l’emplacement ${slot}. Débranche le câble et allume-le.`);
    } else {
      await api(`pairing/${slot}`, { method: 'DELETE', headers: writeHeaders });
      pairFeedback(`Emplacement ${slot} effacé.`);
    }
  } catch (error) {
    pairFeedback(error.message, true);
  } finally {
    pairingBusy = false;
  }
});

async function refresh() {
  try {
    const { denon, hardware, frame } = await api('status');
    statusBadge('denon-status', 'Denon', denon);
    const battery = hardware.battery == null ? '' : ` ${hardware.battery} %`;
    const connection = hardware.state === 'ready' && hardware.transport ? `Quick Keys ${hardware.transport === 'usb' ? 'USB' : 'sans fil'}${battery}` : 'Quick Keys';
    statusBadge('device-status', connection, hardware);
    syncSources(denon.sources);
    byId('receiver-message').textContent = denon.message;
    byId('device-message').textContent = hardware.message;
    const percent = frame.trimDisplay === 'percent';
    const mainPercent = frame.display === 'percent';
    byId('sub').textContent = denon.value === null ? '—' : percent ? levelText(relativePercent(denon.value, -12, 12)) : trimText(denon.value);
    byId('sub-unit').textContent = percent ? '%' : 'dB';
    const scale = percent ? ['0', '25', '50', '75', '100'] : ['−12', '−6', '0', '+6', '+12'];
    for (const [i, mark] of [...byId('scale-ticks').children].entries()) mark.textContent = scale[i];
    const meter = byId('sub-meter');
    meter.hidden = denon.value === null;
    if (!meter.hidden) meter.value = denon.value;
    const main = denon.main;
    const mainText = main && (mainPercent ? `${relativePercent(main.value, main.min, main.max)} %` : `${levelText(main.value + main.offset)}${main.unit ? ` ${main.unit}` : ''}`);
    byId('volume').textContent = denon.audio?.mute ? 'Sourdine' : (mainText || denon.audio?.volume || '—');
    byId('center').textContent = denon.center == null ? '—' : (percent ? `${relativePercent(denon.center, -12, 12)} %` : `${trimText(denon.center)} dB`);
    for (const key of ['source', 'sound']) byId(key).textContent = denon.audio?.[key] || '—';
    showRoom(denon.audio?.speakers, denon.audio?.outputLayout);
    showInput(denon.audio?.input, denon.audio?.inputLayout, denon.audio?.inputText, denon.audio?.signal);
    showFrame(frame);
    showLink(hardware);
  } catch {
    const error = { state: 'error' };
    statusBadge('denon-status', 'Denon', error);
    statusBadge('device-status', 'Quick Keys', error);
    byId('receiver-message').textContent = 'Connexion à la WebUI perdue.';
    for (const id of ['sub', 'volume', 'center', 'source', 'sound']) byId(id).textContent = '—';
    byId('sub-meter').hidden = true;
    showFrame({ labels: ['INDISPO'], color: '#e85d65' });
    showRoom(null);
    showInput(null);
    showLink({ state: 'error', transport: null, slots: [] });
  }
}

function feedback(message, error = false) {
  const result = byId('result');
  result.textContent = message;
  result.toggleAttribute('data-error', error);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  values.invert = form.elements.namedItem('invert').checked;
  values.levelColors = form.elements.namedItem('levelColors').checked;
  values.followQuickKeys = form.elements.namedItem('followQuickKeys').checked;
  values.holdVolume = values.holdVolume === '' ? null : Number(values.holdVolume);
  values.ha = { url: values.haUrl.trim(), entity: values.haEntity.trim(), token: values.haToken.trim(), followAmp: form.elements.namedItem('haFollowAmp').checked };
  for (const key of ['haUrl', 'haEntity', 'haToken', 'haFollowAmp']) delete values[key];
  values.layoutVersion = 4;
  values.buttons = rows.map(({ action, label, source }) => ({ action: action.value, label: label.value, source: source.value }));
  values.favorites = favoriteRows.flatMap(({ input, label }) => input.value ? [{ index: Number(input.value), label: label.value }] : []);
  save.disabled = true;
  feedback('Enregistrement…');
  try {
    await api('config', {
      method: 'PUT', headers: writeHeaders, body: JSON.stringify(values),
    });
    form.elements.namedItem('haToken').value = '';
    if (values.ha.url) form.elements.namedItem('haToken').placeholder = 'Enregistré · laisser vide pour le garder';
    feedback('Configuration enregistrée.');
  } catch (error) {
    feedback(error.message, true);
  } finally {
    save.disabled = false;
  }
});

async function load() {
  try {
    const config = await api('config');
    form.elements.namedItem('followQuickKeys').checked = config.followQuickKeys !== false;
    form.elements.namedItem('holdVolume').value = config.holdVolume ?? '';
    form.elements.namedItem('haUrl').value = config.ha?.url ?? '';
    form.elements.namedItem('haEntity').value = config.ha?.entity ?? '';
    form.elements.namedItem('haFollowAmp').checked = Boolean(config.ha?.followAmp);
    if (config.ha?.hasToken) form.elements.namedItem('haToken').placeholder = 'Enregistré · laisser vide pour le garder';
    for (const key of ['url', 'label', 'color', 'step', 'display', 'trimDisplay', 'rotation', 'sleep', 'setButton', 'wheelButton', 'screenOff', 'idleOff']) {
      if (config[key] !== undefined) form.elements.namedItem(key).value = config[key];
    }
    form.elements.namedItem('invert').checked = Boolean(config.invert);
    form.elements.namedItem('levelColors').checked = config.levelColors !== false;
    const favorites = config.favorites ?? [{ index: 4, label: 'PC' }, { index: 6, label: 'TV' }];
    populateSources(favorites.map(favorite => String(favorite.index)));
    for (const [index, favorite] of favorites.entries()) favoriteRows[index].label.value = favorite.label;
    for (const [index, button] of (config.buttons ?? []).entries()) {
      const row = rows[index];
      row.action.value = button.action;
      row.label.value = button.label;
      row.source.value = button.source ?? '';
      row.updateSource();
    }
    save.disabled = false;
  } catch (error) {
    feedback(error.message, true);
  }
}

async function poll() {
  await refresh();
  setTimeout(poll, 650);
}

void load();
void poll();
