# Sans fil, appairage et affichage enrichi — plan d’implémentation

> Exécution native (mode économique, AGENTS.md §4), TDD tâche par tâche.

**Goal:** dongle géré de bout en bout (états, batterie, appairage), OLED en pseudo-pixels, WebUI enrichie.

**Architecture:** `hardware.mjs` garde la boucle de scan et le rendu ; un nouveau `radio.mjs` porte le protocole dongle/appairage pur (octets ↔ objets) ; `glyphs.mjs` le rendu texte des jauges et du braille ; `bridge.mjs` compose les pages ; `app.mjs` expose l’API.

**Tech Stack:** Node 24 ESM, node:test, node-hid 3.4 (backend libusb sous Linux), `usb` 2.x (descripteurs).

**Spec:** `docs/superpowers/specs/2026-12-03-wireless-pixels-design.md`, protocole `docs/PROTOCOL.md`.

## Global Constraints

- Libellé OLED ≤ 8 caractères UTF‑16 ; overlay ≤ 32.
- `npm test` sans matériel ni dépendance native (adaptateurs simulés).
- Les écritures HTTP gardent les contrôles d’origine, `X-Quick-Keys: config`, JSON.
- Aucun appairage sans action explicite de l’utilisateur ; effacement avec confirmation côté UI.

## Review Focus

- Appairage demandé sans Quick Keys câblé ou sans dongle → erreur claire, aucune écriture.
- Dongle sans aucun appareil appairé (état 5 uniquement) → `searching` avec message « appairé, hors ligne », pas d’erreur.
- Réponse `b4 20` absente sous 2 s → échec signalé, rendu repris.
- Valeurs de jauge hors bornes ou `null` → jauge vide `—`, jamais d’exception.
- Rendu pendant un appairage → suspendu puis repris.

---

### Task 1: protocole radio pur (`radio.mjs`)

**Files:** Create `radio.mjs`, Test `test/radio.test.mjs`

**Produces:**
- `parseStatus(data: Buffer) → {state, slot, type, id} | null` (data sans report ID, `data[0]===0xf8`).
- `parseBattery(data) → number | null` (`f2 01 pct`).
- `pairCommand({slot, pid, id, kind}) → Buffer(32)` : `02 b4 20 slot 28 bd pidHi pidLo id[6] kind`.
- `clearCommand(slot) → Buffer(32)`, `STATUS_QUERY` Buffer(32) `02 b8 01`.
- `linkState(state) → 'online'|'lost'|'offline'` (2,3 → online ; 4 → lost ; 5 → offline).

- [ ] Test : `parseStatus(hex 'f80302200000000000a01d660cbad4…')` → `{state:3, slot:2, type:0x20, id:'a01d660cbad4'}` ; `pairCommand({slot:2,pid:0x5202,id:'a01d660cbad4',kind:0x20})` égale l’octet-à-octet relevé ; `pairCommand({slot:0,pid:0x5203,id:'b18553e4ebf3',kind:0x80})` idem ; slot invalide (3) → TypeError.
- [ ] Implémenter, `npm test` vert.

### Task 2: dongle dans `hardware.mjs`

**Files:** Modify `hardware.mjs`, Test `test/hardware.test.mjs`

**Consumes:** Task 1. **Produces:** `hardware.link` (`null|'usb'|'dongle'`), `hardware.battery` (`null|0-100`), `hardware.slots` (`[{slot,state,type,id}]`), `hardware.radio` (`'online'|'offline'|'lost'|null`), `hardware.pair(slot)`, `hardware.unpair(slot)`, `hardware.pairing()` (diagnostic), backend libusb si `QUICK_KEYS_BACKEND=libusb`.

- Le driver réel écoute en plus les rapports bruts du dongle (via `manager` : ouvrir le HID du dongle soi-même n’est pas possible ; on ajoute dans `driver()` une écoute `data` sur l’objet HID passé à `openDevicesFromArray`) — implémentation : `driver().open(device)` crée le `HIDAsync`, l’enregistre auprès du manager via `openDevicesFromArray` étendu ? → choix : envelopper `node-hid` `HIDAsync.open` et appeler `manager.openDevice(hid)` interne n’existe pas ; on ouvre donc le HID nous-mêmes et on utilise `XencelabsQuickKeysManagerBase.openWirelessDevice(identifier, hidWrapper)` avec un wrapper compatible (`on`, `off`, `sendReports`, `close`) qui tape aussi les données. Exposé par l’adaptateur : `adapter.open(candidate, onRaw) → {manager}`.
- [ ] Test adaptateur simulé : un rapport `f8 05` seul → `state 'searching'`, message contenant « hors ligne » ; `f2 01 63` → `battery 99` ; `slots` rempli.
- [ ] Test : `pair(2)` sans candidat câblé → rejette `Branche le Quick Keys en USB` ; avec adaptateur `pairUsb` simulé → appelle `writeWired(pairCommand…)` puis `writeDongle(pairCommand…)` et résout sur la réponse `b4 20 02 01`.
- [ ] Implémenter, tests verts.

### Task 3: lecture des identifiants USB (`usbids.mjs`)

**Files:** Create `usbids.mjs` (driver réel uniquement, pas de test unitaire : I/O natif) ; vérifié sur PX1 en Task 7.

**Produces:** `readRadioIdentity(vendorId, productId) → Promise<{id: string, kind: number} | null>` via `usb.findByIds`, `controlTransfer(0x80, 6, 0x0367, 0x0409, 255)` et `0x036e`.

### Task 4: glyphes (`glyphs.mjs`)

**Files:** Create `glyphs.mjs`, Test `test/glyphs.test.mjs`

**Produces:** `bar(fraction, width=8) → string` (huitièmes `▏`? non : blocs verticaux `▁▂▃▄▅▆▇█` sont verticaux ; pour l’horizontal on utilise braille), `hbar(fraction, width)` en braille (2 colonnes de points par caractère, 4 lignes pleines → résolution 2×width), `vbars(values[0..1], width)` en `▁…█`, `canvas(w,h)` avec `set(x,y)`, `toLines() → string[]` (braille), `battery(pct) → string` (≤3 car.).

- [ ] Test : `hbar(0,4)==='⠀⠀⠀⠀'`, `hbar(1,4)==='⣿⣿⣿⣿'`, `hbar(0.5,4)==='⣿⣿⠀⠀'`, `hbar(0.375,4)` contient une demi-colonne `⡇` ; `vbars([0,0.5,1],3)==='▁▄█'` ; `null` → `'—'` ; canvas 16×4 point (0,0) → `'⠁⠀…'`.
- [ ] Implémenter, tests verts.

### Task 5: pages OLED (`bridge.mjs`)

**Files:** Modify `bridge.mjs`, `display.mjs` si utile ; Test `test/app.test.mjs`

**Consumes:** Task 4, `hardware` exposé via `bridge.setDevice({link,battery,radio})`.
- Accueil : les raccourcis `dial_*` gardent nom + valeur ; la touche dont la molette est active montre sa jauge sur le libellé : `>SUB` puis jauge `hbar` sur 3 caractères si la place le permet (≤ 8).
- Nouvelle page `levels` (ajoutée à `pages` après `shortcuts`) : `RETOUR`, `SUB -2dB`, jauge sub (8 car.), `VOL 45%`, jauge volume, `CTR 0dB`, courbe volume (`vbars` des 8 dernières lectures), état `📶`→ texte `RF 99%` / `USB 99%`.
- Overlay molette : `NOM valeur` + `hbar` 8 car.
- [ ] Tests : page `levels` produit 8 libellés ≤ 8 car. ; overlay contient une jauge braille ; Set fait le tour incluant `levels`.

### Task 6: API et WebUI

**Files:** Modify `app.mjs`, `web/index.html`, `web/dashboard.js`, `web/style.css` ; Test `test/app.test.mjs`
- `GET /api/status` inclut `hardware.link/battery/radio/slots`.
- `POST /api/pairing {slot}` → 200 `{slots}` ou 409/400 avec message ; `DELETE /api/pairing/<1|2>`.
- WebUI : panneau Liaison, bouton Niveaux, aperçu OLED rendant les mêmes chaînes (police monospace incluant braille).
- [ ] Tests API : POST refusé sans en-tête ; POST délégué à `hardware.pair` ; DELETE slot 3 → 400.

### Task 7: Docker, matériel, déploiement

**Files:** Modify `compose.hid.yaml`, `Dockerfile`, `README.md`, `.env.example`, `package.json` (0.6.0), `HANDOFF.md`.
- compose : `volumes: ['/dev/bus/usb:/dev/bus/usb']`, `device_cgroup_rules: ['c 189:* rmw']`, `QUICK_KEYS_BACKEND: libusb`.
- Vérifier sur PX1 après accord : liaison sans fil, jauges, appairage (re-appairage emplacement 2).
