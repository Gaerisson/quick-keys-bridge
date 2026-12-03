// Pseudo-pixels pour l’OLED du Quick Keys : la police affiche le braille (2×4 points par caractère)
// et les blocs ▁…█. Voir docs/PROTOCOL.md.

const BRAILLE = 0x2800;
const DOT = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]];
const BLOCKS = '▁▂▃▄▅▆▇█';
const valid = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value) => Math.max(0, Math.min(1, value));

export function canvas(width, height) {
  const cols = Math.ceil(width / 2);
  const rows = Math.ceil(height / 4);
  const cells = new Uint8Array(cols * rows);
  return {
    width, height,
    set(x, y) {
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) return;
      cells[Math.floor(y / 4) * cols + Math.floor(x / 2)] |= DOT[x % 2][y % 4];
    },
    lines() {
      return Array.from({ length: rows }, (_, row) => String.fromCodePoint(...Array.from(cells.slice(row * cols, (row + 1) * cols), bits => BRAILLE + bits)));
    },
  };
}

/** Jauge horizontale pleine hauteur, résolution de deux colonnes de points par caractère. */
export function hbar(fraction, width = 8) {
  if (!valid(fraction)) return '—';
  const dots = canvas(width * 2, 4);
  const filled = Math.round(clamp(fraction) * width * 2);
  for (let x = 0; x < filled; x++) for (let y = 0; y < 4; y++) dots.set(x, y);
  return dots.lines()[0];
}

/** Une barre verticale ▁…█ par valeur (0 à 1) ; espace pour une valeur absente. */
export function vbars(values) {
  return values.map(value => valid(value) ? BLOCKS[Math.min(7, Math.floor(clamp(value) * 8))] : ' ').join('');
}

/** Courbe remplie en braille : une valeur par colonne de points, 4 niveaux. */
export function plot(values, width = 8) {
  const dots = canvas(width * 2, 4);
  values.slice(-width * 2).forEach((value, x) => {
    if (!valid(value)) return;
    const height = Math.max(1, Math.round(clamp(value) * 4));
    for (let y = 4 - height; y < 4; y++) dots.set(x, y);
  });
  return dots.lines()[0];
}
