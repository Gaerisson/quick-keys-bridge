import { statSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function driver() {
  const require = createRequire(import.meta.url);
  const modulePath = require.resolve('@xencelabs-quick-keys/node');
  const { XencelabsQuickKeysManager } = require(modulePath);
  const { devicesAsync } = createRequire(modulePath)('node-hid');
  return {
    manager: () => new XencelabsQuickKeysManager(),
    async discover() {
      const devices = await devicesAsync();
      const supported = devices.filter(device => device.path && device.vendorId === 0x28bd && [0x5202, 0x5203].includes(device.productId) && device.interface === 2);
      const candidates = supported.flatMap(device => {
        let identity = device.path;
        if (process.platform === 'linux') {
          try {
            if (!statSync(device.path).isCharacterDevice()) return [];
            identity = realpathSync(`/sys/class/hidraw/${basename(device.path)}/device`);
          } catch { return []; }
        }
        return [{ device, identity, transport: device.productId === 0x5203 ? 'dongle' : 'usb' }];
      });
      return { candidates, detected: supported.length };
    },
  };
}

export function connectHardware(onTurn, onPress, { adapter, scanMs = 900 } = {}) {
  let desired;
  let session;
  let active;
  let scanning = false;
  let stopped = false;
  let rendered;
  let lastOverlay;
  let rendering = false;
  let scheduled = false;

  const hardware = {
    state: 'searching', message: '', transport: null,
    render(frame) { desired = frame; requestPaint(); },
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

  function detach(device) {
    if (device !== active) return;
    active = undefined;
    rendered = undefined;
    lastOverlay = undefined;
    device.off('wheel', wheel);
    device.off('down', onPress);
    void device.stopData().catch(() => {});
  }

  async function closeSession() {
    const old = session;
    session = undefined;
    if (active) detach(active);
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
      status('searching', current.transport === 'dongle' ? 'En attente du Quick Keys appairé.' : '', current.transport);
    });
    manager.on('error', () => { if (session === current) current.failed = true; });
    Promise.resolve().then(() => manager.openDevicesFromArray([candidate.device])).catch(() => { current.failed = true; });
  }

  async function scan() {
    if (stopped || scanning) return;
    scanning = true;
    try {
      const { candidates, detected } = await adapter.discover();
      if (stopped) return;
      const current = candidates.find(candidate => candidate.identity === session?.identity);
      const expired = session?.transport === 'usb' && !active && Date.now() - session.openedAt > 2800;
      if (session && (!current || session.failed || expired)) await closeSession();
      if (!session && candidates.length) open(candidates[0]);
      else if (!session) status('searching', detected ? 'Quick Keys détecté. Son interface HID doit être exposée à Docker.' : '');
    } catch {
      status('error', 'Impossible de rechercher les périphériques Quick Keys.');
    } finally { scanning = false; }
  }

  function requestPaint() {
    if (!active || stopped || scheduled || rendering) return;
    scheduled = true;
    setImmediate(() => { scheduled = false; void paint(); });
  }

  async function paint() {
    const frame = desired;
    const device = active;
    if (!device || !frame || rendering || !['ready', 'error'].includes(hardware.state)) return;
    const labels = Array.from({ length: 8 }, (_, index) => frame.labels[index] ?? '');
    const rotation = frame.rotation ?? 0;
    const rotated = rendered?.rotation !== rotation;
    const labelsChanged = rotated || labels.some((label, index) => label !== rendered?.labels[index]);
    const overlay = frame.overlay && frame.overlay !== lastOverlay && frame.overlay.expires > Date.now() ? frame.overlay : null;
    if (!labelsChanged && rendered?.color === frame.color && !overlay) return;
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
      if (overlay && active === device) {
        if (labelsChanged) await delay(180);
        if (active === device && overlay === desired?.overlay) {
          await device.showOverlayText(2, overlay.text);
          lastOverlay = overlay;
        }
      }
      if (active !== device) return;
      rendered = { color: frame.color, rotation, labels };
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
