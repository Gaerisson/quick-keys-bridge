<p align="center">
  <img src="web/logo.svg" width="144" height="144" alt="Un ampli Denon et un Xencelabs Quick Keys reliés par une onde audio">
</p>

<h1 align="center">Quick Keys Bridge</h1>

<p align="center">Une télécommande de salon sur Xencelabs Quick Keys pour les amplis Denon AVR.</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#commandes">Commandes</a> ·
  <a href="#écrans-oled">Écrans OLED</a> ·
  <a href="#sans-fil">Sans fil</a> ·
  <a href="#développement">Développement</a>
</p>

Le bridge tourne sur un hôte Docker Linux et communique directement avec le Denon. La molette, les touches, l’anneau et l’écran continuent à fonctionner après fermeture de la WebUI. Le protocole de l’ampli a été relevé sur un **Denon AVR-X2800H**.

## Commandes

| Touche par défaut | Action |
| --- | --- |
| `SUB`, `VOL`, `CTR` | Assigne la molette au caisson, au volume principal ou à la centrale. `>` indique le réglage actif. |
| `SON` | Parcourt les modes annoncés par le Denon, en commençant par Stéréo et les modes multicanaux usuels. Clique sur la molette pour appliquer. |
| `SOURCES` | Choisit une entrée favorite. Appuie sur la touche en face de son nom. |
| `AUDIO` | Affiche le signal entrant et les enceintes utilisées sur la même page OLED. |
| `MUET`, `VEILLE` | Bascule la sourdine ou l’alimentation de la zone principale. |
| `Set` | Fait défiler les pages OLED. `RETOUR` ramène à l’accueil. |

Dans la WebUI, tu peux réaffecter les huit touches, nommer et ordonner les entrées favorites, choisir le pas de la molette, orienter l’OLED et sélectionner l’affichage natif ou en pourcentage. Le niveau général respecte la limite du Denon. Pour le caisson et la centrale, **50 % correspond à 0 dB**.

## Écrans OLED

| Page | Contenu |
| --- | --- |
| **Accueil** | Les huit raccourcis configurés dans la WebUI. |
| **Enceintes** | Un appui sur `Set` depuis l’accueil ouvre les six sorties principales. `[X]` indique une sortie active, `[ ]` une sortie inactive et `[?]` une donnée indisponible. |
| **Audio** | Format et canaux du signal en `IN`, puis enceintes actives en `OUT`. Le format `5.1` indique un nombre de canaux, tandis que `STEREO` indique un mode de traitement. |
| **Sources** | Favoris comme `PC` et `TV`, avec `>` sur la source utilisée. |
| **Mode son** | Mode proposé, mode actuel et disposition de sortie, selon les données que l’ampli renvoie. |
| **Entrée** | Source, format et canaux reçus. |
| **Jauges** | Dernière page avant le retour à l’accueil. Barres braille du caisson, du volume et de la centrale, puis courbe du volume sur les dernières secondes. |

Un film stéréo peut alimenter plusieurs enceintes si le Denon utilise un mode de traitement multicanal. L’anneau change de couleur selon le niveau du caisson, avec une couleur moyenne réglable.

L’écran n’accepte que du texte : ni la bibliothèque ni le pilote Xencelabs n’exposent de commande d’image. Sa police contient toutefois le braille Unicode, soit 2 × 4 points par caractère et 16 × 4 points par touche. Le bridge s’en sert comme de pseudo-pixels pour les jauges, la courbe et la barre affichée en tournant la molette. Détails dans [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Installation

1. Copier `.env.example` en `.env`, puis lancer `docker compose up --build -d`.
2. Ouvrir `http://127.0.0.1:8080` sur l’hôte Docker et saisir l’adresse de l’ampli, par exemple `http://denon.local:11080`. Pour un accès sur le réseau local, renseigner l’adresse LAN de l’hôte dans `WEB_BIND`. `WEB_PASSWORD` est facultatif. Lorsqu’il est défini, l’identifiant est `admin`.
3. Brancher le Quick Keys en USB‑C, ou le dongle Xencelabs (`28bd:5203`) sur l’hôte, puis lancer `docker compose -f compose.yaml -f compose.hid.yaml up --build -d`.

Le bridge accède à l’USB par libusb : `compose.hid.yaml` monte `/dev/bus/usb` et autorise les périphériques USB bruts (`c 189:* rmw`). Il retrouve donc le Quick Keys ou le dongle sur n’importe quel port, après un rebranchement, sans numéro `hidraw` à renseigner. Sur Proxmox, le LXC qui héberge Docker doit lui aussi monter `/dev/bus/usb` et autoriser `c 189:* rwm`. Le bridge réapplique l’affichage dès que le périphérique est à nouveau accessible.

L’orientation OLED se règle à **0°, 90°, 180° ou 270°** et la valeur choisie est réappliquée à la reconnexion. La détection d’une rotation physique n’est pas exposée par le protocole utilisé. Pour l’allumage à distance, activer la commande réseau du Denon pendant la veille.

- [Documentation du Denon AVR-X2800H](https://manuals.denon.com/AVRX2800H/EU/FR/)

## Sans fil

Le panneau **Liaison** de la WebUI affiche le mode de connexion, l’état radio du Quick Keys, sa batterie et les deux emplacements du dongle. L’appairage se fait sans le logiciel Xencelabs :

1. Brancher le dongle sur l’hôte du bridge, puis le Quick Keys avec son câble USB.
2. Cliquer sur **Appairer ici** devant un emplacement. Le Quick Keys redémarre.
3. Débrancher le câble et allumer le Quick Keys : le voyant passe au bleu fixe.

**Effacer** libère un emplacement. Un dongle neuf contient souvent une entrée d’usine hors ligne dans l’emplacement 1 ; l’emplacement 2 convient alors. Quand le Quick Keys est appairé mais éteint ou trop loin, le bridge l’indique et reprend dès son retour. La séquence, relevée dans le pilote Linux officiel, est décrite dans [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Développement

Avec Node.js 24, `npm test` couvre le protocole Denon simulé, les commandes de l’interface et le cycle de reconnexion HID. Pour lancer la WebUI sans périphérique, définir `QUICK_KEYS_HID=0`, puis lancer `node start.mjs`.
