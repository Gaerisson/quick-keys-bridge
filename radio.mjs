// Protocole du dongle Xencelabs relevé dans le pilote officiel (voir docs/PROTOCOL.md).
// Les rapports reçus sont lus sans leur report ID ; les commandes incluent le report ID 0x02.

const report = (...bytes) => {
  const buffer = Buffer.alloc(32);
  buffer.set(bytes);
  return buffer;
};

export const VENDOR = 0x28bd;
export const PID_WIRED = 0x5202;
export const PID_DONGLE = 0x5203;
export const KIND_DONGLE = 0x80;
export const KIND_QUICK_KEYS = 0x20;
export const STATUS_QUERY = report(0x02, 0xb8, 0x01);

export function linkState(state) {
  if (state === 2 || state === 3) return 'online';
  if (state === 4) return 'lost';
  if (state === 5) return 'offline';
  return null;
}

export function parseStatus(data) {
  if (data?.length < 15 || data[0] !== 0xf8) return null;
  return { state: data[1], slot: data[2], type: data[3], id: data.toString('hex', 9, 15), link: linkState(data[1]) };
}

export function parseBattery(data) {
  if (data?.length < 3 || data[0] !== 0xf2 || data[1] !== 0x01) return null;
  return Math.min(100, data[2]);
}

export function parsePairAck(data) {
  if (data?.length < 4 || data[0] !== 0xb4 || data[1] !== 0x20) return null;
  return { slot: data[2], ok: data[3] === 1 };
}

function checkSlot(slot, allowZero) {
  if (!Number.isInteger(slot) || slot < (allowZero ? 0 : 1) || slot > 2) throw new TypeError('Emplacement de dongle invalide (1 ou 2).');
}

/** slot 0 : commande envoyée à l’appareil câblé ; 1-2 : emplacement du dongle. */
export function pairCommand({ slot, pid, id, kind }) {
  checkSlot(slot, true);
  if (!/^[0-9a-f]{12}$/i.test(String(id))) throw new TypeError('Identifiant radio invalide.');
  if (!Number.isInteger(pid) || pid < 0 || pid > 0xffff || !Number.isInteger(kind) || kind < 0 || kind > 0xff) throw new TypeError('Appareil invalide.');
  return report(0x02, 0xb4, 0x20, slot, VENDOR >> 8, VENDOR & 0xff, pid >> 8, pid & 0xff, ...Buffer.from(id, 'hex'), kind);
}

export function clearCommand(slot) {
  checkSlot(slot, false);
  return report(0x02, 0xb4, 0x40, slot);
}
