# Protocole Xencelabs Quick Keys et dongle

Relevé le 2026-12-03 : analyse statique du pilote Linux officiel `Xencelabslinux_1.3.4-26` (symboles C++ présents, rien installé) et essais sur le matériel réel (dongle `28bd:5203`, Quick Keys `28bd:5202`, PX1).

Tous les rapports font 32 octets, report ID `0x02`, sur l’interface HID USB `02`. Les octets ci-dessous incluent le report ID en position 0.

## Identifiants

| Source | Contenu |
| --- | --- |
| Descripteur de chaîne USB `0x67` | Identifiant radio de 6 octets bruts (après l’en-tête `len 03`). Dongle de test : `b18553e4ebf3`. Quick Keys : `a01d660cbad4`. |
| Descripteur de chaîne USB `0x6e`, octet 1 | Classe : `0x80` dongle, `0x20` Quick Keys. |

Ces descripteurs se lisent par `GET_DESCRIPTOR` standard (`bmRequestType 0x80`, `wValue 0x03xx`, `wIndex 0x0409`), sans réclamer d’interface.

## Dongle

| Commande | Effet |
| --- | --- |
| `02 b8 01` | Demande l’état des emplacements. Une réponse `f8` par emplacement occupé. |
| `02 b4 20 <slot> 28 bd <PID hi> <PID lo> <ID 6 o> <classe>` | Appaire l’appareil dans l’emplacement `slot` (1 ou 2). Réponse `02 b4 20 <slot> 01`. |
| `02 b4 40 <slot>` | Efface l’emplacement. |

Réponse d’état : `02 f8 <état> <slot> <type> 00×5 <ID 6 o>`.

| État | Signification observée |
| --- | --- |
| `2` | Vient de se connecter. |
| `3` | Connecté. |
| `4` | Liaison perdue. |
| `5` | Appairé, hors ligne. |

Les paquets d’un appareil sans fil portent son ID aux octets 11 à 16 ; les commandes envoyées à un appareil sans fil portent son ID aux octets 10 à 15. Batterie : `02 f2 01 <pourcentage>`.

## Appairage complet

Le Quick Keys doit être branché en USB et le dongle présent.

1. Au Quick Keys (câble) : `02 b4 20 00 28 bd 52 03 <ID dongle> 80`. Il redémarre aussitôt (ré-énumération USB).
2. Au dongle : `02 b4 20 <slot> 28 bd 52 02 <ID Quick Keys> 20`.
3. Débrancher le câble et allumer : états `4`, `5`, puis `2` ; voyant bleu fixe.

Testé avec succès le 2026-12-03 sur l’emplacement 2. L’emplacement 1 du dongle neuf contenait déjà un ID d’usine (`db9cb7c866e3`, type `0x11`).

## Écran

Aucune commande d’image n’existe, ni dans la bibliothèque publique ni dans le pilote officiel. L’écran reçoit du texte UTF‑16 : 8 caractères par touche (`02 b1 00 <touche 1-8> 00 <octets>`), un message temporaire de 32 caractères (`b1 05`/`b1 06`), le texte de démarrage (`b1 08`), la luminosité (`b1 0a`).

La police affiche les blocs `▁▂▃▄▅▆▇█`, les demi-blocs et quarts de bloc, `░▒▓■□`, les flèches, les triangles, `♪♫☀★✓✗♥`, les accents et **le braille complet** (`U+2800–28FF`). Le braille donne 2×4 points par caractère, soit 16×4 points par touche. Les glyphes trop larges (`●○⚡⬤`) passent à la ligne.
