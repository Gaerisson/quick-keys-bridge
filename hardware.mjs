import { statSync, realpathSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { KIND_DONGLE, PID_DONGLE, PID_WIRED, STATUS_QUERY, clearCommand, pairCommand, parseBattery, parsePairAck, parseStatus } from './radio.mjs';

class RawHid extends EventEmitter {
  constructor(hid, onRaw) {
    super();
    this.hid = hid;
    hid.on('error', error => this.emit('error', error));
    hid.on('data', (data) => {
      onRaw?.(data.subarray(1));
      this.emit('data', data.readUInt8(0), data.subarray(1));
    });
  }
  async close() { await this.hid.close(); }
  async sendReports(buffers) { for (const buffer of buffers) await this.hid.write(buffer); }
}

async function readDescriptor(device, index) {
  return new Promise((resolve, reject) => device.controlTransfer(0x80, 6, 0x0300 | index, 0x0409, 255, (error, data) => error ? reject(error) : resolve(data)));
}

function driver() {
  const require = createRequire(import.meta.url);
  const modulePath = require.resolve('@xencelabs-quick-keys/node');
  const { XencelabsQuickKeysManager } = require(modulePath);
  const local = createRequire(modulePath);
  const HID = local('node-hid');
  const libusb = process.platform === 'linux' && process.env.QUICK_KEYS_BACKEND === 'libusb';
  if (libusb) HID.setDriverType('libusb');

  async function identity(productId) {
    const { findByIds } = local('usb');
    const device = findByIds(0x28bd, productId);
    if (!device) throw new Error(productId === PID_DONGLE ? 'Dongle introuvable.' : 'Quick Keys câblé introuvable.');
    device.open(false);
    try {
      const id = await readDescriptor(device, 0x67);
      const kind = await readDescriptor(device, 0x6e);
      if (id.length < 8 || kind.length < 4) throw new Error('Identifiant radio illisible.');
      return { id: id.toString('hex', 2, 8), kind: kind[3] };
    } finally { device.close(); }
  }

  async function exchange(path, command, expect, timeoutMs = 2000) {
    const hid = await HID.HIDAsync.open(path);
    try {
      const answer = new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), timeoutMs);
        hid.on('data', (data) => {
          const value = expect?.(data.subarray(1));
          if (value) { clearTimeout(timer); resolve(value); }
        });
      });
      await hid.write(command);
      return expect ? await answer : null;
    } finally { await hid.close().catch(() => {}); }
  }

  return {
    manager: () => new XencelabsQuickKeysManager(),
    async attach(manager, device, onRaw) {
      const hid = await HID.HIDAsync.open(device.path);
      const raw = new RawHid(hid, onRaw);
      if (device.productId === PID_DONGLE) manager.openWirelessDevice(device.path, raw);
      else manager.openWiredDevice(device.path, raw);
      return { send: buffer => hid.write(buffer) };
    },
    async discover() {
      const devices = await HID.devicesAsync();
      const supported = devices.filter(device => device.path && device.vendorId === 0x28bd && [PID_WIRED, PID_DONGLE].includes(device.productId) && device.interface === 2);
      const candidates = supported.flatMap(device => {
        let identity = device.path;
        if (process.platform === 'linux' && !libusb) {
          try {
            if (!statSync(device.path).isCharacterDevice()) return [];
            identity = realpathSync(`/sys/class/hidraw/${basename(device.path)}/device`);
          } catch { return []; }
        }
        return [{ device, identity, transport: device.productId === PID_DONGLE ? 'dongle' : 'usb' }];
      });
      return { candidates, detected: supported.length };
    },
    async pair({ dongle, wired, slot }) {
      const radio = await identity(PID_DONGLE);
      const remote = await identity(PID_WIRED);
      await exchange(wired.path, pairCommand({ slot: 0, pid: PID_DONGLE, id: radio.id, kind: radio.kind || KIND_DONGLE }));
      await delay(300);
      const ack = await exchange(dongle.path, pairCommand({ slot, pid: PID_WIRED, id: remote.id, kind: remote.kind }), data => parsePairAck(data));
      if (!ack?.ok || ack.slot !== slot) throw new Error('Le dongle n’a pas confirmé l’appairage.');
      return { slot, id: remote.id };
    },
    async unpair({ dongle, slot }) {
      await exchange(dongle.path, clearCommand(slot));
      return { slot };
    },
  };
}

const offlineMessage = 'Quick Keys appairé hors ligne : allume-le ou rapproche-le du dongle.';

// Bandeau renvoyé avant sa fin (255 s au plus) pour rester affiché en permanence.
const BRIGHTNESS = { off: 0, low: 1, full: 3 };

export function connectHardware(onTurn, onPress, { adapter, scanMs = 900, statusMs = 5000, wakeMs = 1000 } = {}) {
  let desired;
  let session;
  let active;
  let scanning = false;
  let stopped = false;
  let pairing = false;
  let rendered;
  let rendering = false;
  let scheduled = false;
  const slots = new Map();

  const hardware = {
    state: 'searching', message: '', transport: null, battery: null, radio: null, slots: [],
    render(frame) { desired = frame; requestPaint(); },
    async pair() { throw new Error('Bibliothèque HID indisponible.'); },
    async unpair() { throw new Error('Bibliothèque HID indisponible.'); },
    stop() {},
  };
  const status = (state, message = '', transport = null) => Object.assign(hardware, { state, message, transport });
  if (!adapter && process.env.QUICK_KEYS_HID === '0') { status('disabled'); return hardware; }
  try { adapter ??= driver(); } catch {
    status('error', 'Bibliothèque HID indisponible. Vérifie l’installation du service.');
    return hardware;
  }

  const wheel = (direction) => {
    if (direction === 'right' || direction === 'left') onTurn(direction === 'right' ? 1 : -1);
  };
  const battery = (percent) => { hardware.battery = percent; };
  // Relâchement d’une touche : onPress(touche, false), pour l’appui long.
  const up = (key) => onPress(key, false);

  function publishSlots() {
    hardware.slots = [...slots.values()].sort((a, b) => a.slot - b.slot);
    const links = hardware.slots.map(slot => slot.link);
    hardware.radio = links.includes('online') ? 'online' : links.includes('lost') ? 'lost' : links.length ? 'offline' : null;
    if (!active && session?.transport === 'dongle') {
      status('searching', hardware.slots.length ? offlineMessage : 'Aucun Quick Keys appairé à ce dongle. Utilise « Appairer » avec le Quick Keys en câble.', 'dongle');
    }
  }

  function raw(current, data) {
    if (session !== current) return;
    const slot = parseStatus(data);
    if (slot) {
      slots.set(slot.slot, slot);
      return publishSlots();
    }
    const level = parseBattery(data);
    if (level !== null) battery(level);
  }

  function detach(device) {
    if (device !== active) return;
    active = undefined;
    rendered = undefined;
    device.off('wheel', wheel);
    device.off('down', onPress);
    device.off('up', up);
    device.off('battery', battery);
    void device.stopData().catch(() => {});
  }

  async function closeSession() {
    const old = session;
    session = undefined;
    if (active) detach(active);
    clearInterval(old?.poll);
    slots.clear();
    Object.assign(hardware, { battery: null, radio: null, slots: [] });
    if (old) await old.manager.closeAll();
  }

  function open(candidate) {
    const manager = adapter.manager();
    const current = { ...candidate, manager, openedAt: Date.now(), failed: false };
    session = current;
    status('searching', candidate.transport === 'dongle' ? 'Dongle détecté. En attente du Quick Keys appairé.' : '', candidate.transport);
    manager.on('connect', async (device) => {
      if (session !== current || stopped || active) return;
      active = device;
      device.on('wheel', wheel);
      device.on('down', onPress);
      device.on('up', up);
      device.on('battery', battery);
      device.on('error', () => { if (session === current) current.failed = true; });
      try {
        await device.startData();
        if (session !== current || active !== device) return;
        status('ready', '', current.transport);
        requestPaint();
      } catch {
        if (session === current) current.failed = true;
      }
    });
    manager.on('disconnect', (device) => {
      if (session !== current || device !== active) return;
      detach(device);
      if (current.transport === 'usb') current.failed = true;
      status('searching', current.transport === 'dongle' ? offlineMessage : '', current.transport);
      if (current.transport === 'dongle') publishSlots();
    });
    manager.on('error', () => { if (session === current) current.failed = true; });
    const attach = adapter.attach
      ? Promise.resolve().then(() => adapter.attach(manager, candidate.device, data => raw(current, data)))
      : Promise.resolve().then(() => manager.openDevicesFromArray([candidate.device]));
    attach.then((link) => {
      if (session !== current || !link?.send || candidate.transport !== 'dongle') return;
      current.send = link.send;
      // Après une veille, le dongle ne signale le Quick Keys qu’à la requête d’état : interroger vite tant qu’il est absent.
      let asked = 0;
      current.poll = setInterval(() => {
        if (session !== current || (active && Date.now() - asked < statusMs)) return;
        asked = Date.now();
        void link.send(STATUS_QUERY).catch(() => { current.failed = true; });
      }, Math.min(wakeMs, statusMs));
    }).catch(() => { current.failed = true; });
  }

  async function scan() {
    if (stopped || scanning || pairing) return;
    scanning = true;
    try {
      const { candidates, detected } = await adapter.discover();
      if (stopped || pairing) return;
      const current = candidates.find(candidate => candidate.identity === session?.identity);
      const expired = session?.transport === 'usb' && !active && Date.now() - session.openedAt > 2800;
      if (session && (!current || session.failed || expired)) await closeSession();
      const preferred = [...candidates].sort((a, b) => (a.transport === 'usb' ? 0 : 1) - (b.transport === 'usb' ? 0 : 1));
      if (!session && preferred.length) open(preferred[0]);
      else if (!session) status('searching', detected ? 'Quick Keys détecté. Son interface HID doit être exposée à Docker.' : '');
    } catch {
      status('error', 'Impossible de rechercher les périphériques Quick Keys.');
    } finally { scanning = false; }
  }

  async function exclusive(task, message) {
    if (pairing) throw new Error('Un appairage est déjà en cours.');
    pairing = true;
    try {
      while (scanning) await delay(5);
      await closeSession();
      status('pairing', message);
      return await task();
    } finally {
      pairing = false;
      status('searching');
      void scan();
    }
  }

  hardware.pair = async (slot) => {
    if (![1, 2].includes(slot)) throw new Error('Emplacement invalide : choisis 1 ou 2.');
    if (!adapter.pair) throw new Error('Appairage indisponible avec ce pilote.');
    const { candidates } = await adapter.discover();
    const dongle = candidates.find(candidate => candidate.transport === 'dongle');
    const wired = candidates.find(candidate => candidate.transport === 'usb');
    if (!dongle) throw new Error('Branche le dongle Xencelabs sur l’hôte.');
    if (!wired) throw new Error('Branche le Quick Keys avec son câble USB pour l’appairer.');
    return exclusive(() => adapter.pair({ dongle: dongle.device, wired: wired.device, slot }), 'Appairage en cours…');
  };

  hardware.unpair = async (slot) => {
    if (![1, 2].includes(slot)) throw new Error('Emplacement invalide : choisis 1 ou 2.');
    if (!adapter.unpair) throw new Error('Effacement indisponible avec ce pilote.');
    const { candidates } = await adapter.discover();
    const dongle = candidates.find(candidate => candidate.transport === 'dongle');
    if (!dongle) throw new Error('Branche le dongle Xencelabs sur l’hôte.');
    return exclusive(() => adapter.unpair({ dongle: dongle.device, slot }), 'Effacement de l’emplacement…');
  };

  function requestPaint() {
    if (!active || stopped || scheduled || rendering) return;
    scheduled = true;
    setImmediate(() => { scheduled = false; void paint(); });
  }

  async function paint() {
    const frame = desired;
    const device = active;
    if (!device || !frame || rendering || !['ready', 'error'].includes(hardware.state)) return;
    const now = Date.now();
    const labels = Array.from({ length: 8 }, (_, index) => frame.labels[index] ?? '');
    const rotation = frame.rotation ?? 0;
    const rotated = rendered?.rotation !== rotation;
    const brightness = BRIGHTNESS[frame.brightness] ?? BRIGHTNESS.full;
    const sleep = frame.sleep ?? null;
    const labelsChanged = rotated || labels.some((label, index) => label !== rendered?.labels[index]);
    if (!labelsChanged && rendered?.color === frame.color && rendered?.brightness === brightness && rendered?.sleep === sleep) return;
    rendering = true;
    try {
      if (rotated) await device.setDisplayOrientation(rotation / 90 + 1);
      if (rendered?.color !== frame.color) {
        const rgb = [1, 3, 5].map(start => parseInt(frame.color.slice(start, start + 2), 16));
        await device.setWheelColor(...rgb);
      }
      for (const [index, label] of labels.entries()) {
        if (active !== device) return;
        if (rotated || label !== rendered?.labels[index]) {
          await device.setKeyText(index, label);
          await delay(10);
        }
      }
      // Économie de batterie : luminosité réduite au repos, veille du Quick Keys réglée dans la WebUI.
      if (rendered?.brightness !== brightness) await device.setDisplayBrightness(brightness);
      if (sleep !== null && rendered?.sleep !== sleep) await device.setSleepTimeout(sleep);
      if (active !== device) return;
      rendered = { color: frame.color, rotation, labels, brightness, sleep };
      status('ready', '', session.transport);
    } catch {
      if (active !== device) return;
      status('error', 'Échec de la mise à jour de l’écran ou de l’anneau.', session.transport);
      session.failed = true;
    } finally {
      rendering = false;
      if (desired !== frame || active !== device) requestPaint();
    }
  }

  const scanTimer = setInterval(() => void scan(), scanMs);
  void scan();
  hardware.stop = async () => { stopped = true; clearInterval(scanTimer); await closeSession(); };
  return hardware;
}
