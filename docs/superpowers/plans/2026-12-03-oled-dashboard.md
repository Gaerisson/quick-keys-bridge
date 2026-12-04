# Tableau de bord OLED et molette réactive — plan

> Exécution native (superpowers:executing-plans), comme la v0.6.

**Goal:** tableau de bord central sur l’accueil du Quick Keys, molette réactive, WebUI plus claire (v0.7.0).
**Architecture:** `screen.mjs` (pur) compose la ligne centrale et le plan braille ; `Bridge` décide ce que montre le milieu (`frame.middle`) ; `hardware.mjs` alterne étiquettes / bandeau ; la WebUI lit `frame.middle`.
**Spec:** `docs/superpowers/specs/2026-12-03-oled-dashboard-design.md`

## Global Constraints

- Node 24, ESM, `node --test`, aucune dépendance ajoutée. Ampli simulé dans les tests.
- Bandeau ≤ 32 caractères, durée 1–255 s. Étiquettes ≤ 8 caractères.
- Pas de page « Niveaux par canal ».

## Review Focus

1. Denon en veille / injoignable / non configuré → ligne d’état, jamais `undefined`.
2. Canaux inconnus (`audio` null) → plan omis, pas de `?`.
3. Molette pendant le tableau de bord → action exécutée + affichage du niveau, pas un simple réveil.
4. `idle: 0` → aucun tableau de bord automatique, bouton INFOS toujours possible.
5. Ancienne config avec `show_audio`/`show_input`/`show_speakers` → migrée vers `show_info`.

### Task 1: `screen.mjs`

**Files:** Create `screen.mjs`, `test/screen.test.mjs`.
**Produces:** `speakerPlan(channels) -> string` (5 car. braille, `''` si inconnu) ; `dashboardLine({ state, main, mute, source, layout, mode, display }) -> string` (≤ 32) ; `levelLine(name, level, display) -> string` (≤ 32).

- Tests : `speakerPlan` d’un 5.1 (FL C FR SL SR SW actifs) ≠ plan stéréo (FL FR) ; `speakerPlan(null) === ''` ; `dashboardLine` prêt contient source, `42%`, plan, `5.1 DOLBY`, longueur ≤ 32 ; muet → `MUET` ; veille → `DENON EN VEILLE` ; texte très long tronqué à 32 ; `levelLine('VOLUME', …)` contient la valeur et une barre.

### Task 2: Bridge — milieu, veille des raccourcis, pages

**Files:** Modify `bridge.mjs`, `denon.mjs` (action `show_info`), `test/app.test.mjs`.
**Produces:** `frame.middle: { text, kind: 'dashboard'|'level', until? } | null` ; `Bridge.tick(now)` ; config `idle` (0,4,6,10,20 ; défaut 6), `layoutVersion: 3`.

- Pages : `['shortcuts','sources','sound','meters']` ; défaut bouton 6 = `show_info`.
- Tests : après `idle` s sans action sur l’accueil, `frame.middle.kind === 'dashboard'` ; une touche pendant le tableau de bord → `middle === null`, aucune commande Denon ; molette → `middle.kind === 'level'` immédiatement (avant réponse Denon) ; `idle: 0` → pas de tableau de bord ; migration `show_audio` → `show_info`.

### Task 3: Molette optimiste

**Files:** Modify `bridge.mjs`, `app.mjs` (poll suspendu), tests.
- Le niveau visé part du dernier niveau connu (ou de la cible en cours) ; une seule commande + une lecture de confirmation ; `refresh` donne la priorité aux crans ; poll ignoré < 1,5 s après un cran.
- Test : 3 crans à 0,5 dB depuis -30 → `setMain(-28.5)` appelé une fois, sans `readMain` avant ; l’affichage montre -28.5 avant la confirmation.
- Mesure PX1 avant/après (log temporaire, retiré ensuite).

### Task 4: hardware — bandeau persistant, réveil rapide

**Files:** Modify `hardware.mjs`, `test/hardware.test.mjs`.
- `frame.middle` présent → `showOverlayText(durée, text)` quand le texte change, renvoi < 200 s ; pas d’écriture d’étiquettes pendant le bandeau (marquées à rafraîchir).
- Retour aux étiquettes : réécriture des étiquettes (vérifier sur matériel qu’elle annule le bandeau ; sinon bandeau 1 s vide).
- Requête d’état dongle toutes les 1 s hors ligne, 5 s en ligne.
- Tests : séquence d’appels adaptateur simulé (bandeau envoyé une fois, pas d’étiquettes pendant, étiquettes réécrites au retour) ; intervalle de requête.

### Task 5: WebUI

**Files:** Modify `web/index.html`, `web/style.css`, `web/dashboard.js`.
- Aperçu : bandeau central affiché quand `frame.middle`. Section Audio : plan de pièce SVG/CSS des enceintes actives, source + format en tête. Réglage `idle`. Boutons de pages restants.
- Vérif visuelle 375/768/1440 avec matériel simulé.

### Task 6: Livraison

- README, PROTOCOL (bandeau), version 0.7.0, tests, déploiement PX1 (accord donné), vérification à l’écran, HANDOFF.
