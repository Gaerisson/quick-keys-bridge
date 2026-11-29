<p align="center">
  <img src="web/logo.svg" width="144" height="144" alt="Un ampli Denon et un Xencelabs Quick Keys reliés par une onde audio">
</p>

<h1 align="center">Quick Keys Bridge</h1>

<p align="center">Une télécommande de salon sur Xencelabs Quick Keys pour les amplis Denon AVR.</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#commandes">Commandes</a> ·
  <a href="#écrans-oled">Écrans OLED</a> ·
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
| **Accueil** | Six enceintes principales. `[X]` indique une sortie active, `[ ]` une sortie inactive et `[?]` une donnée indisponible. Voir aussi `TOUCHES` pour les raccourcis. |
| **Audio** | Format et canaux du signal en `IN`, puis enceintes actives en `OUT`. Le format `5.1` indique un nombre de canaux, tandis que `STEREO` indique un mode de traitement. |
| **Sources** | Favoris comme `PC` et `TV`, avec `>` sur la source utilisée. |
| **Mode son** | Mode proposé, mode actuel et disposition de sortie, selon les données que l’ampli renvoie. |
| **Entrée / Sortie** | Vues détaillées pour voir davantage de canaux quand le format audio en comporte plus. |

Un film stéréo peut alimenter plusieurs enceintes si le Denon utilise un mode de traitement multicanal. C’est la raison pour laquelle **Entrée** et **Sortie** sont affichées séparément. L’anneau change de couleur selon le niveau du caisson, avec une couleur moyenne réglable.

Les cases OLED utilisent les libellés du Quick Keys. Le protocole documenté pour ce modèle ne permet pas de dessiner l’écran pixel par pixel.

## Installation

1. Copier `.env.example` en `.env`, puis lancer `docker compose up --build -d`.
2. Ouvrir `http://127.0.0.1:8080` sur l’hôte Docker et saisir l’adresse de l’ampli, par exemple `http://denon.local:11080`. Pour un accès sur le réseau local, renseigner l’adresse LAN de l’hôte dans `WEB_BIND`. `WEB_PASSWORD` est facultatif. Lorsqu’il est défini, l’identifiant est `admin`.
3. Brancher le Quick Keys en USB‑C, ou brancher un dongle Xencelabs déjà appairé. Repérer l’interface HID USB `02` du Quick Keys `28bd:5202` ou du dongle `28bd:5203`.

   ```sh
   for dev in /dev/hidraw*; do
     printf '\n%s\n' "$dev"
     udevadm info --query=property --name="$dev" |
       grep -E '^ID_(VENDOR_ID|MODEL_ID|USB_INTERFACE_NUM)='
   done
   ```

4. Renseigner `QUICK_KEYS_HIDRAW`, par exemple `/dev/hidraw2`, puis lancer `docker compose -f compose.yaml -f compose.hid.yaml up --build -d`.

Sur Proxmox, transmettre d’abord ce nœud précis au LXC qui héberge Docker. Le bridge recherche automatiquement le périphérique et réapplique l’affichage dès qu’il est à nouveau accessible. Si Linux attribue un autre numéro `hidraw`, mettre à jour le passage du périphérique et recréer le conteneur.

L’orientation OLED se règle à **0°, 90°, 180° ou 270°** et la valeur choisie est réappliquée à la reconnexion. La détection d’une rotation physique n’est pas exposée par le protocole utilisé. Pour l’allumage à distance, activer la commande réseau du Denon pendant la veille.

- [Appairer le Quick Keys au dongle Xencelabs](https://solutions.xencelabs.com/en/support/solutions/articles/67000417365-how-do-i-pair-my-tablet-or-quick-key-to-a-new-dongle-)
- [Documentation du Denon AVR-X2800H](https://manuals.denon.com/AVRX2800H/EU/FR/)

## Développement

Avec Node.js 24, `npm test` couvre le protocole Denon simulé, les commandes de l’interface et le cycle de reconnexion HID. Pour lancer la WebUI sans périphérique, définir `QUICK_KEYS_HID=0`, puis lancer `node start.mjs`.
