import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvas, hbar, plot, vbars } from '../glyphs.mjs';

test('draws braille horizontal gauges with half-character precision', () => {
  assert.equal(hbar(0, 4), '⠀⠀⠀⠀');
  assert.equal(hbar(1, 4), '⣿⣿⣿⣿');
  assert.equal(hbar(0.5, 4), '⣿⣿⠀⠀');
  assert.equal(hbar(0.375, 4), '⣿⡇⠀⠀');
  assert.equal(hbar(2, 3), '⣿⣿⣿');
  assert.equal(hbar(-1, 3), '⠀⠀⠀');
  assert.equal(hbar(null, 8), '—');
  assert.equal(hbar(Number.NaN, 8), '—');
});

test('draws vertical bars and a filled braille plot', () => {
  assert.equal(vbars([0, 0.5, 1]), '▁▅█');
  assert.equal(vbars([null, 0.99]), ' █');
  assert.equal(plot([1, 1, 0, 0], 2), '⣿⣀');
  assert.equal(plot([], 3), '⠀⠀⠀');
  assert.equal(plot([0.5, null], 1).length, 1);
});

test('maps a 16×4 dot canvas onto eight braille characters', () => {
  const dots = canvas(16, 4);
  dots.set(0, 0);
  dots.set(15, 3);
  dots.set(99, 0);
  assert.deepEqual(dots.lines(), ['⠁⠀⠀⠀⠀⠀⠀⢀']);
  assert.equal(canvas(4, 8).lines().length, 2);
});
