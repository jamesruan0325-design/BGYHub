// The first-aid case of the wave game carries a green cross, the colour of its own light. A red cross on white is
// the emblem of a real organisation: the released game drew one, and the owner had it changed. The case is built
// into merged geometry that no scene test reads the colours of, so this reads the two bars from the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/pickups.js', import.meta.url), 'utf8');

test('pickups: the first-aid case carries a green cross and no red one', () => {
  const start = source.indexOf('function buildHealth(');
  assert.ok(start >= 0, 'the case has its builder');
  const body = source.slice(start, source.indexOf('\n}\n', start));
  const bars = [...body.matchAll(/glow\.add\([^;]*?, (0x[0-9a-f]{6}),/g)].map((m) => m[1]);
  assert.deepEqual(bars, ['0x35ff6c', '0x35ff6c'], 'the two bars of the cross');
  assert.ok(!/0xff2030/.test(body), 'no red left in the case');
});
