import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canvas } from '../glyphs.mjs';

test('maps a 16×4 dot canvas onto eight braille characters', () => {
  const dots = canvas(16, 4);
  dots.set(0, 0);
  dots.set(15, 3);
  dots.set(99, 0);
  assert.deepEqual(dots.lines(), ['⠁⠀⠀⠀⠀⠀⠀⢀']);
  assert.equal(canvas(4, 8).lines().length, 2);
});
