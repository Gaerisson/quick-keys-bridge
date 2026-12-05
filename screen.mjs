// Dessins braille des étiquettes du Quick Keys (8 caractères par touche, 4 points de haut).
// Le milieu de l’écran n’est plus utilisé : il masque les étiquettes (voir docs/PROTOCOL.md).
import { canvas } from './glyphs.mjs';

/**
 * Grille de la pièce, identique à la WebUI : 5 colonnes × 4 rangées.
 * Rangée 0 : hauteurs avant, caisson ; 1 : larges, avant G, centre, avant D ; 2 : surround,
 * hauteurs centrales ; 3 : arrières et hauteurs arrière.
 */
const spots = {
  SW: [1, 0], LFE: [1, 0],
  FWL: [0, 1], FL: [1, 1], C: [2, 1], FR: [3, 1], FWR: [4, 1],
  SL: [1, 2], SR: [3, 2], TS: [2, 2],
  SBL: [1, 3], SB: [2, 3], SBR: [3, 3],
};
const frontHeights = /^(?:FH|TF|FD)[LR]$/;
const middleHeights = /^(?:TM|SH|SD)[LR]$/;
const rearHeights = /^(?:RH|TR|BD)[LR]$/;

function spot(label) {
  if (spots[label]) return spots[label];
  const side = label.endsWith('L') ? 0 : 4;
  if (frontHeights.test(label)) return [side, 0];
  if (middleHeights.test(label)) return [side, 2];
  if (rearHeights.test(label)) return [side, 3];
  return null;
}

/**
 * Plan braille des enceintes actives, un point par enceinte.
 * `medium` : 5 caractères, points espacés ; `compact` : 3 caractères. '' sans données.
 */
export function speakerPlan(channels, size = 'medium') {
  if (!channels?.length) return '';
  const pitch = size === 'compact' ? 1 : 2;
  const dots = canvas(size === 'compact' ? 6 : 10, 4);
  for (const { label, active } of channels) {
    const place = active && spot(label);
    if (place) dots.set(place[0] * pitch, place[1]);
  }
  return dots.lines()[0];
}

/** Batterie du Quick Keys en 4 carrés, un par quart entamé (`■■■□` à 64 %). */
export function batteryGauge(percent) {
  const filled = Math.max(0, Math.min(4, Math.ceil(percent / 25)));
  return '■'.repeat(filled) + '□'.repeat(4 - filled);
}

/**
 * Touche INFOS : disposition + batterie (`5.1 ■■■□`) quand la batterie est connue et que ça tient ;
 * sinon plan moyen + disposition, plan compact + disposition, ou plan seul.
 */
export function infoLabel(channels, layout = '', battery = null) {
  if (battery !== null) {
    const gauge = batteryGauge(battery);
    const fitting = (layout ? [`${layout} ${gauge}`, `${layout}${gauge}`] : [`BAT ${gauge}`]).find(label => label.length <= 8);
    if (fitting && (layout || !speakerPlan(channels))) return fitting;
  }
  const medium = speakerPlan(channels);
  if (!medium) return layout ? `INFO ${layout}`.slice(0, 8) : 'INFOS';
  if (`${medium}${layout}`.length <= 8) return `${medium}${layout}`;
  const compact = speakerPlan(channels, 'compact').replace(/⠀+$/, '');
  const fitting = [`${compact} ${layout}`, `${compact}${layout}`].find(label => label.length <= 8);
  return fitting ?? medium;
}
