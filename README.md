<p align="center">
  <img src="web/logo.svg" width="144" height="144" alt="Façade d’ampli épurée avec afficheur 5.1 et bouton à anneau cyan">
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
| `SUB`, `VOL`, `CTR` | Assigne la molette au caisson, au volume principal ou à la centrale. `►` indique le réglage actif ; un **appui long** remet ce réglage à sa référence (sub et centrale à 0 dB, volume au « volume de référence » de la WebUI). Un **double appui sur `SUB`** bascule l’entité Home Assistant (alimentation du caisson), si elle est configurée. |
| `SON` | Montre le mode son actuel (`DOLBY`, `MCH ST.`…). Parcourt les modes annoncés par le Denon, en commençant par Stéréo et les modes multicanaux usuels. Clique sur la molette pour appliquer. |
| `SOURCES` | Montre la source actuelle (`SRC PC`). Choisit une entrée favorite. Appuie sur la touche en face de son nom. |
| `INFOS` | Dessine les enceintes actives en braille, un point par enceinte, avec le format (`⠀⠇⠂⠆⠀5.1`, ou `⠹⠲⠁5.1.2` en version compacte). Affiche `BAT!12%` quand la batterie du Quick Keys passe à 15 % ou moins. Un appui ouvre la page Infos. |
| `MUET` | Bascule la sourdine (`♪ OFF` quand le son est coupé). |
| `BAT` | Batterie du Quick Keys (`BAT 99%`, `BAT!8%` à 15 % ou moins). L’action « Allumer / mettre en veille » reste assignable à une touche. |
| `Set` | Fait défiler Accueil, Sources, Mode son et Infos, coupe / rétablit le son, ou bascule une entité Home Assistant (réglage). `◄` ramène à l’accueil. |
| Clic molette | Passe au réglage suivant (sub → volume → centrale), ou coupe / rétablit le son de l’ampli (réglage « Bouton de la molette »). Sur la page Mode son, applique toujours le mode choisi. |

Dans la WebUI, tu peux réaffecter les huit touches, nommer et ordonner les entrées favorites, choisir le pas de la molette, orienter l’OLED et choisir l’affichage du volume (échelle du Denon ou pourcentage) et, séparément, celui du caisson et de la centrale (dB par défaut, ou pourcentage). Caisson et centrale vont de −12 à +12 dB par pas de 0,5 : **50 % correspond à 0 dB**. Le volume général s’arrête au maximum annoncé par le Denon (`Max` et `VolumeLimit`), le même que sa propre page web.

## Écrans OLED

**Touches toujours visibles.** Le milieu de l’écran n’est pas utilisé (il masquerait les touches). La touche que la molette contrôle montre sa valeur (`►SUB42%`), les deux autres leur valeur en texte (`VOL 51%`). `SON` montre le mode, `SOURCES` la source, `MUET` devient `♪ OFF` en sourdine.

**Repères.** `►` devant = ce que la molette change (réglage actif, mode son proposé). `✓` devant = ce qui est en cours sur l’ampli (source, mode son). Sans repère = info ou bouton. Menu son : `►MCH ST.` à gauche avec `CLIC OK` (ou `✓ ACTIF`), mode en cours `✓DOLBY` et sortie `OUT 5.1` à droite. Le plan braille reprend la grille de la WebUI : caisson en haut, puis avant G / centre / avant D, surround, arrières ; hauteurs sur les côtés.

**Extinction après veille de l’ampli** (désactivée par défaut). Quand l’ampli reste en veille le temps choisi (5 min à 1 h), le bridge éteint le sub via Home Assistant et règle la veille du Quick Keys sur 1 min. Réveiller le Quick Keys rallume l’ampli si « suivre le Quick Keys » est actif ; ampli rallumé, le délai de veille d’origine revient.

**Anti-marquage de l’OLED.** L’écran baisse après 30 s et s’éteint après 2 min sans geste (réglage « Écran éteint après » : jamais, 1 à 30 min). Le premier appui ou cran de molette ne fait que le rallumer ; à chaque réveil, le texte se décale d’un cran une fois sur deux pour ne pas user toujours les mêmes pixels. L’anneau de la molette reste allumé pendant ce temps : il montre que tout est actif. L’écran ne gère que du texte : pas de vrai décalage au pixel.

**Anneau.** Couleur selon le niveau réglé par la molette (bleu → cyan → couleur moyenne → ambre → rouge), rouge vif en sourdine, éteint quand le Denon est en veille. Il clignote quand la batterie du Quick Keys passe à 15 % ou moins.

**Molette.** Un pas par cran quand tu la tournes lentement ; ×2 puis ×4 quand les crans s’enchaînent (moins de 100 puis 50 ms).

**Allumage.** Éteindre le Quick Keys met l’ampli en veille, le rallumer allume l’ampli (réglage activé par défaut). Si le Quick Keys s’éteint avec 5 % de batterie ou moins, ou sort de portée, l’ampli reste tel quel.

**Batterie.** L’écran baisse sa luminosité après 30 s sans action ou quand le Denon est en veille ; le Quick Keys se met en veille après le délai choisi dans la WebUI (5 min par défaut, « Jamais » possible).

| Page | Contenu |
| --- | --- |
| **Accueil** | Les huit raccourcis configurés dans la WebUI, avec leurs informations. |
| **Sources** | Favoris comme `PC` et `TV`, avec `>` sur la source utilisée. |
| **Mode son** | Mode proposé, mode actuel et disposition de sortie, selon les données que l’ampli renvoie. |
| **Infos** | En texte : source (`SRC PC`), signal reçu (`PCM 5.1`, `DD+ 5.1`), sortie (`OUT 5.1`), mode son, caisson, volume, batterie. |

La molette affiche aussitôt la valeur visée et l’envoie au Denon, sans attendre sa réponse ; la synchronisation périodique patiente pendant qu’elle tourne.

Un film stéréo peut alimenter plusieurs enceintes si le Denon utilise un mode de traitement multicanal. L’anneau change de couleur selon le niveau réglé, avec une couleur moyenne réglable.

L’écran n’accepte que du texte : ni la bibliothèque ni le pilote Xencelabs n’exposent de commande d’image. Sa police contient toutefois le braille Unicode, soit 2 × 4 points par caractère et 16 × 4 points par touche. Le bridge s’en sert comme de pseudo-pixels pour le plan des enceintes de la touche `INFOS`. Détails dans [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Home Assistant (optionnel)

Dans la WebUI, section Configuration : adresse de Home Assistant, entité (ex. `switch.subwoofer`) et jeton d’accès longue durée (profil Home Assistant → Jetons d’accès). Le jeton reste dans la configuration du bridge et n’est jamais renvoyé par l’API ; laisse le champ vide pour le conserver. Ensuite :

- un double appui sur `SUB`, le bouton **Set** ou une touche peuvent basculer l’entité ;
- l’entité peut **suivre l’ampli** : allumée quand le Denon s’allume, éteinte quand il passe en veille, quelle que soit la commande (Quick Keys, télécommande, appli).

## Installation

1. Copier `.env.example` en `.env`, puis lancer `docker compose up --build -d`.
2. Ouvrir `http://127.0.0.1:8080` sur l’hôte Docker et saisir l’adresse de l’ampli, par exemple `http://denon.local:11080`. Pour un accès sur le réseau local, renseigner l’adresse LAN de l’hôte dans `WEB_BIND`. `WEB_PASSWORD` est facultatif. Lorsqu’il est défini, l’identifiant est `admin`.
3. Brancher le Quick Keys en USB‑C, ou le dongle Xencelabs (`28bd:5203`) sur l’hôte, puis lancer `docker compose -f compose.yaml -f compose.hid.yaml up --build -d`.

Le bridge accède à l’USB par libusb : `compose.hid.yaml` monte `/dev/bus/usb` et autorise les périphériques USB bruts (`c 189:* rmw`). Il retrouve donc le Quick Keys ou le dongle sur n’importe quel port, après un rebranchement, sans numéro `hidraw` à renseigner. Sur Proxmox, le LXC qui héberge Docker doit lui aussi monter `/dev/bus/usb` et autoriser `c 189:* rwm`. Le bridge réapplique l’affichage dès que le périphérique est à nouveau accessible.

**Portainer depuis GitHub.** Créer un stack de type *Repository* : dépôt `https://github.com/Gaerisson/quick-keys-bridge`, référence `refs/heads/main`, fichier `compose.yaml`, fichier additionnel `compose.hid.yaml`, variables `WEB_BIND` (adresse LAN de l’hôte) et `WEB_PORT`. Portainer construit l’image ; avec la mise à jour automatique (*GitOps updates*, interrogation ou webhook), chaque push sur `main` redéploie le bridge. Les réglages restent dans le volume `<stack>_settings` : garder le même nom de stack pour les conserver.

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
