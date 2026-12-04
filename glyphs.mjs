// Pseudo-pixels pour l’OLED du Quick Keys : la police affiche le braille (2×4 points par caractère).
// Sert au plan des enceintes de la touche INFOS. Voir docs/PROTOCOL.md.

const BRAILLE = 0x2800;
const DOT = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]];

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
