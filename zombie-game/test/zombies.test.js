// Unit tests for what src/zombies.js has to keep to beyond its behaviour. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = fs.readFileSync(path.join(ROOT, 'src/zombies.js'), 'utf8');

/**
 * The names of the fields of the object literal that makeRecord() returns, in order, read from
 * the source: the names before a colon at the literal's own depth, comments and strings left out.
 */
function recordFields() {
  const start = SOURCE.indexOf('function makeRecord() {');
  assert.ok(start >= 0, 'makeRecord() not found in src/zombies.js');
  const open = SOURCE.indexOf('return {', start) + 'return '.length;
  const names = [];
  let depth = 0;
  let word = '';
  let wordAt = -1;      // the depth at which the last word was read
  for (let i = open; i < SOURCE.length; i++) {
    const ch = SOURCE[i];
    if (ch === '/' && SOURCE[i + 1] === '/') { i = SOURCE.indexOf('\n', i); continue; }
    if (ch === '/' && SOURCE[i + 1] === '*') { i = SOURCE.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = SOURCE.indexOf(ch, i + 1); word = ''; continue; }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      if (!word) wordAt = depth;
      word += ch;
      continue;
    }
    if (ch === ':' && word && wordAt === 1) names.push(word);
    if (!/\s/.test(ch)) word = '';
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') {
      depth--;
      if (depth === 0) return names;
    }
  }
  assert.fail('the literal of makeRecord() does not end');
}

test('zombies: the record of a zombie stays under 128 fields', () => {
  // In V8 (Chromium, and Node alike) an object made by a literal of 128 fields or more boxes
  // every fractional number written to it on the heap: with 46 zombies the zombie frame then
  // made four times the garbage (26 KB a frame against 6.6 KB). One field too many, added for
  // any reason, would do that without changing anything else; per-pass scratch can go in typed
  // arrays by index instead, as separate()'s does.
  const fields = recordFields();
  assert.equal(fields[0], 'id', 'the reading of the literal starts at its first field');
  assert.equal(fields[fields.length - 1], 'boundR', 'the reading of the literal ends at its last field');
  assert.equal(new Set(fields).size, fields.length, `a field named twice: ${fields.join(' ')}`);
  assert.ok(fields.length < 128, `makeRecord() returns ${fields.length} fields`);
});
