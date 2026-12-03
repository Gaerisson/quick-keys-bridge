# Sans fil, appairage et affichage enrichi — conception

Validée par l’utilisateur le 2026-12-03.

## Intention

Le Quick Keys doit fonctionner sans fil via le dongle branché sur PX1, s’appairer sans le logiciel Xencelabs, afficher plus d’informations sur l’OLED (pseudo-pixels) et l’interface web doit montrer la liaison et un aperçu fidèle.

## Approches retenues

- **Accès matériel** : libusb via `/dev/bus/usb` (déjà transmis au LXC 109 avec `c 189:* rwm`), au lieu d’un nœud `hidraw` fixe. Écarté : règles udev + passage de tous les `hidraw` au LXC (touche l’hyperviseur, fragile).
- **Appairage** : reproduire les commandes `b4 20` du pilote officiel (voir `docs/PROTOCOL.md`), identifiants lus par descripteurs USB `0x67`/`0x6e`. Écarté : imposer le pilote Windows à chaque nouvelle clé.
- **Pixels** : pas de commande image ; canevas braille 16×4 points par touche et jauges en blocs `▁…█` (64 crans par touche).

## Comportement

- `hardware.mjs` gère les états du dongle (2/3 connecté, 4 perdu, 5 appairé hors ligne), la batterie (`f2 01`), l’emplacement, et expose `link` (`usb`/`dongle`), `battery`, `slots`.
- Sous Linux, node-hid passe en backend libusb si `QUICK_KEYS_BACKEND=libusb` (défaut Docker). Le chemin hidraw reste possible.
- API `GET /api/pairing` (dongle présent, Quick Keys câblé présent, emplacements) ; `POST /api/pairing` `{slot}` ; `DELETE /api/pairing/<slot>`. Mêmes protections que les autres écritures. Pendant l’appairage le rendu HID est suspendu.
- `glyphs.mjs` : `brailleCanvas(w,h)` → 8 caractères par touche, `bar(fraction, width)` en huitièmes, `sparkline(values)`, icônes batterie/liaison.
- OLED : jauges sur les touches de réglage de l’accueil ; nouvelle page `levels` (sub, volume, centrale en jauges + courbe du volume) ; overlay de molette avec jauge ; icônes batterie/liaison sur la page Niveaux.
- WebUI : panneau Liaison (états, emplacements, batterie, Appairer/Effacer avec confirmation), aperçu OLED avec les mêmes glyphes, page Niveaux dans le sélecteur, états chargement/vide/erreur.

## Non-objectifs

- Pas de texte de démarrage personnalisé (réglage persistant non demandé).
- Pas de modification de Proxmox ; la stack Docker change (montage `/dev/bus/usb`).

## Laissé au constructeur

Disposition exacte des jauges et icônes, palette, détails visuels de l’aperçu.
