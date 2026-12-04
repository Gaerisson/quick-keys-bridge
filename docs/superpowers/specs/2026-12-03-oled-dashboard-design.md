# Tableau de bord OLED et molette réactive (v0.7) — conception

Approuvée par l’utilisateur le 2026-12-03 (« Oui, vas-y »).

## Intention

L’utilisateur pilote son Denon depuis le canapé. Il veut voir d’un coup d’œil ce qui joue (source, volume, enceintes actives, format) **sur l’écran principal, au milieu**, pas en cases touche par touche ni sur une page dédiée. La molette du volume doit réagir immédiatement. La WebUI doit montrer plus clairement enceintes et sources.

Anti-objectifs : recréer la page « Niveaux par canal » (retirée à sa demande) ; garder la page Enceintes en cases `[X]`.

## Faits mesurés sur le matériel (2026-12-03, dongle)

- Le « bandeau » (`showOverlayText`) est **une ligne de 32 caractères au milieu, sur toute la longueur** de l’écran ; braille lisible ; durée 1–255 s respectée, persistante après la fin du processus.
- Tant qu’il est affiché, **les étiquettes des touches sont masquées**. Un bandeau remplace le précédent.
- Un bandeau envoyé juste après des écritures d’étiquettes ne s’est pas affiché (hypothèse : l’écriture d’une étiquette annule le bandeau). À vérifier sur le matériel pendant l’implémentation ; sert aussi à revenir aux étiquettes.
- Molette : un rapport par cran, 40–60 ms d’écart, aucune perte. Envoi : 8 étiquettes 133 ms, bandeau 32 car. 64 ms.
- Après veille, le Quick Keys n’est reconnu qu’après une requête d’état au dongle ; le bridge l’envoie toutes les 5 s → jusqu’à 5 s de crans perdus.
- Côté bridge, chaque cran attend la synchronisation en cours (poll 1,5 s, 5–6 requêtes HTTP) puis lecture + écriture + jusqu’à 4 relectures du Denon avant affichage.

## Conception

### Écran

- **Accueil** : les 8 raccourcis. Après `idle` secondes sans action (défaut 6 ; 0 = jamais), le milieu affiche un **tableau de bord** persistant (renvoyé quand il change, et avant expiration) :
  `PC ⣿⣿⣿⡀ 42% ⢸⣉⣿⣉⡇ 5.1 DOLBY` — source, barre de volume braille, volume (ou `MUET`), plan braille des enceintes actives, format/mode. Raccourci à 32 caractères en retirant d’abord le détail du format, puis la barre.
  États : `DENON EN VEILLE`, `DENON INJOIGNABLE`, `A CONFIGURER`.
- **Plan des enceintes** : 5 caractères braille (10×4 points). Haut : avant G / centre / avant D ; bas : surround G / caisson / surround D ; colonnes intermédiaires : hauteurs (haut) et arrières (bas). Active = bloc 2×2 plein, absente/inactive = rien. Sans données : plan omis.
- **Molette** : agit toujours ; affiche aussitôt `VOLUME 42% ⣿⣿⣿⣿⡀⠀⠀⠀` au milieu (2 s), puis retour au tableau de bord (si inactif) ou aux étiquettes.
- **Touche pressée pendant le tableau de bord** : réveille les raccourcis sans déclencher d’action. Clic molette : agit (change la cible, affichée au milieu).
- **Pages** : Enceintes, Audio et Entrée supprimées. Set : Accueil → Sources → Mode son → Jauges. Actions `show_audio`/`show_input`/`show_speakers` migrées vers `show_info` (« INFOS » : affiche le tableau de bord tout de suite).

### Molette réactive

- Affichage optimiste : la valeur visée est calculée depuis le dernier niveau connu (< 3 s), affichée immédiatement, puis envoyée ; pas de lecture préalable ni de boucle de relecture (une seule lecture de confirmation). Les crans reçus pendant l’envoi partent de la valeur visée.
- La molette passe avant la synchronisation périodique, suspendue 1,5 s après le dernier cran.
- Mesure avant/après sur PX1 du délai cran → commande Denon.

### Liaison

- Requête d’état au dongle toutes les secondes tant que le Quick Keys est hors ligne, toutes les 5 s sinon.

### WebUI

- Aperçu de l’écran fidèle : étiquettes, ou bandeau central quand il est affiché.
- Section Audio : plan de la pièce (enceintes actives), source et format en tête ; grilles brutes de canaux remplacées.
- Réglage « Tableau de bord après » (désactivé, 4, 6, 10, 20 s). Boutons de pages réduits aux pages restantes.

## Approches écartées

- Infos dans les étiquettes (version actuelle) : refusé par l’utilisateur.
- Tableau de bord permanent en plein écran : cache les raccourcis en permanence.
- Plan dessiné à travers plusieurs étiquettes : découpé par les touches, illisible.

## Laissé au constructeur

Glyphes exacts du plan et de la barre, ordre de troncature, intervalle de renvoi du bandeau (< 255 s).

## Révision A (2026-12-04, choisie par l’utilisateur)

Essai sur le matériel : le tableau de bord permanent cache les touches et la ligne mêlant texte et braille est peu lisible. L’écran ne peut pas montrer étiquettes et bandeau en même temps. Nouvelle conception, « facile à comprendre et intuitive » :

- **Les touches restent toujours visibles** et portent l’info : niveaux sur SUB/VOL/CTR (inchangé), `SON` → mode actuel (`DOLBY`, `MCH ST.`…), `SOURCES` → source actuelle (`SRC PC`), `INFOS` → mini-plan braille des enceintes + format (`⣿⠀⣿⠀⣿5.1`).
- **Le milieu ne sert qu’aux notifications**, 3 s, en mots : `SOURCE TV`, `MODE DOLBY SURROUND`, `SOURDINE` / `SON RÉTABLI`, `ENCEINTES 5.1 ⣿⠀⣿⠀⣿`, `VOLUME 69% ⣿⣿…` (changement fait ailleurs), `DENON EN VEILLE` / `DENON ALLUMÉ`. La molette affiche son niveau 2 s comme avant.
- `INFOS` affiche 4 s un résumé lisible : `PC · 69% · 5.1 MULTI CH STEREO`.
- Un appui sur une touche efface la notification et agit normalement.
- Supprimé : tableau de bord automatique et réglage « Tableau de bord après ».

## Révision B (2026-12-04, v0.8.0, choisie par l’utilisateur)

Retour : écran « pas assez joli », milieu à abandonner, molette qui « fait n’importe quoi ».

- **Molette** : cause racine mesurée sur l’AVR-X2800H — le volume relu ~100 ms après un réglage est l’ancien ; la relecture immédiate faisait reculer l’affichage et le cran suivant repartait de là. Plus de relecture après un cran (confirmation à la synchro, 1,5 s après). Accélération : ×2 sous 100 ms entre crans, ×4 sous 50 ms.
- **Écran** : plus de bandeau central. « Jauges dessinées » : touche active = valeur (`>SUB42%`), autres = nom + jauge braille 4 car. (`VOL⣿⡇⠀⠀`) ; `MUET` → `SON OFF` en sourdine. INFOS = plan braille calqué sur la grille WebUI (5×4, un point par enceinte) : moyen 5 car. + format, compact 3 car. si le format est long ; appui = page Jauges.
- **Anneau** : couleur selon le niveau réglé par la molette (seuils de l’ancien code du sub, en fraction), rouge en sourdine, éteint en veille.
- **Batterie** : luminosité basse après 30 s sans action ou Denon en veille ; veille du Quick Keys réglable (0/2/5/10/30 min, défaut 5) via `setSleepTimeout`.
- **WebUI** : palette Graphite (gris neutres, accent cyan), sinon inchangée (« osef »).

## Révision C (2026-12-04, v0.9.0, demandée par l’utilisateur)

Mesuré via le dongle : Quick Keys éteint à l’interrupteur → emplacement état 5 (`offline`) ; rallumé → état 2 puis 3 (`online`) ; veille de l’écran (après la baisse de luminosité) → **aucun changement d’état radio**. Hors de portée → état 4 (`lost`).

- **Touche VEILLE → batterie** : nouvelle action `battery` (affichage seul) : `BAT 99%`, `BAT!8%` à 15 % ou moins, `BAT —` inconnu. Migration : config `layoutVersion` 3 avec `power` sans libellé sur la touche 8 → `battery` (`layoutVersion` 4).
- **Ampli piloté par le Quick Keys** (`followQuickKeys`, activé par défaut) : `online` → `offline` = veille de l’ampli, sauf si la dernière batterie connue est ≤ 5 % (extinction par batterie vide) ; `offline` → `online` = allumage. `lost`, démarrage du bridge ou dongle débranché (`null`) : rien.
- **Home Assistant, commande directe** (approche 1 choisie ; écartée : webhook + automatisations HA, plus de configuration côté HA) : adresse, jeton longue durée (stocké sur PX1 seulement, jamais renvoyé par l’API ni réaffiché ; champ vide = jeton conservé), entité (`switch.…`). `POST /api/services/<domaine>/<toggle|turn_on|turn_off>` avec `Authorization: Bearer`.
  - Bouton Set (tout à droite) : `pages` (défaut) ou `ha_toggle`. Action `ha_toggle` aussi assignable aux 8 touches. Les pages restent accessibles via SON, SOURCES, INFOS et RETOUR.
  - `followAmp` : ampli prêt → veille = `turn_off`, veille → prêt = `turn_on` (y compris quand la télécommande ou le Quick Keys change l’ampli).
  - Échec HA : message dans la WebUI, sans marquer le Denon en erreur.
- Veille et luminosité réduite conservées (fonctionnent).

## Révision D (2026-12-05, WebUI, choisie par l’utilisateur : « B + 3 »)

- Intention : rendre « Enceintes actives » et « Canaux reçus » lisibles d’un coup d’œil, comme l’afficheur de l’ampli.
- Approches montrées : A salle vue de dessus (un seul plan, anneaux pour l’entrée), B façade Denon (deux grilles compactes), C plan + barres. Choix : **B**.
- Conception : deux grilles identiques côte à côte, « Signal reçu » (ambre, en-tête = format du signal et disposition, ex. `PCM · 5.1`) et « Enceintes » (cyan, en-tête = disposition et nombre actives). Grille 6 colonnes × 4 rangées : colonne 1 = caisson (SW/LFE, **à gauche**, demandé) ; colonnes 2–6 = la grille de la pièce (larges, avant, centre ; hauteurs rangée 1 ; surround rangée 3 ; arrières rangée 4). Seuls les canaux annoncés par le Denon sont dessinés : actif = plein, présent mais inactif = pointillé, absent = vide. Pas de fauteuil.
- Icône : **3**, façade d’ampli épurée (fond graphite, afficheur « 5.1 », bouton cyan). Le même `web/logo.svg` sert la WebUI, l’onglet et le README GitHub.
- Retouches WebUI (choix de Claude) : en-têtes des cartes, espacements, contrastes ; palette Graphite inchangée ; aucune fonctionnalité retirée.

## Révision E (2026-12-05, écran, demandée par l’utilisateur)

- Touche de molette active : repère `►` au lieu de `>` (la police affiche les triangles).
- Autres touches de réglage : valeur texte (`SUB 29%`, `VOL 51%`, selon l’unité choisie) au lieu de la jauge braille.
- Page Infos (texte seul, plus de jauges ni de courbe) : RETOUR, source, signal + canaux reçus (`PCM 5.1`), sortie (`OUT 5.1`), mode son, SUB, VOL, batterie.
- Appui long (≥ 0,7 s) sur une touche de molette : remet le niveau à sa référence. Sub et centrale → 0 dB ; volume → « volume de référence » réglé dans la WebUI (en % de la plage, vide = rien). L’appui court garde son effet (choisir la molette).
- Batterie faible : à 15 % ou moins, l’anneau clignote (1 s allumé, 1 s éteint ; ambre si l’ampli est en veille).
- Idées écartées pour l’instant : préréglages FILM/NUIT, mode nuit Denon, minuterie de veille.
