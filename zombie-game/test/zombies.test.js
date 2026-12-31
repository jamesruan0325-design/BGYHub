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
  // What the record holds today, so that a field added in passing shows up here as a number that
  // moved: 120 in the released game, `dormant` for the zombies that stand and wait, `prey` for
  // whom it hunts where more than one survivor walks, `mind` for a game mode's own creatures, and
  // `stance` for how one stands that watches something.
  assert.equal(fields.length, 124, `makeRecord() returns ${fields.length} fields: ${fields.join(' ')}`);
  assert.ok(fields.includes('dormant'), 'the record carries `dormant`');
  assert.ok(fields.includes('prey'), 'the record carries `prey`');
});

/**
 * The code of `function name(` in the source, from its opening brace to the matching closing one,
 * with comments and the contents of strings blanked out, so a word in a comment does not count.
 */
function codeOf(name) {
  const start = SOURCE.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name}() not found in src/zombies.js`);
  const open = SOURCE.indexOf('{', SOURCE.indexOf(')', start));
  let depth = 0;
  let code = '';
  for (let i = open; i < SOURCE.length; i++) {
    const ch = SOURCE[i];
    if (ch === '/' && SOURCE[i + 1] === '/') { i = SOURCE.indexOf('\n', i) - 1; continue; }
    if (ch === '/' && SOURCE[i + 1] === '*') { i = SOURCE.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = SOURCE.indexOf(ch, i + 1); code += ch + ch; continue; }
    code += ch;
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return code;
  }
  assert.fail(`the body of ${name}() does not end`);
}

test('zombies: a boss summons as many as summonCount gives for the company its wave hands it', () => {
  // The rule itself is pure and tested with the wave director (test/waves.test.js, summonCount);
  // this pins that the zombies use it: the company comes in with the spawn modifiers, stays on the
  // boss, and summon() raises summonCount(summon.count, company) and no other number.
  assert.match(SOURCE, /^import \{[^}]*\bsummonCount\b[^}]*\} from '\.\/waves\.js';$/m, 'summonCount is imported from waves.js');
  const spawn = codeOf('spawn');
  assert.match(spawn, /const company = mods && mods\.bossCompany > 0 \? Math\.min\(1, mods\.bossCompany\) : 1;/, 'spawn() reads the company from its modifiers');
  assert.match(spawn, /\bz\.modCompany = company;/, 'spawn() keeps the company on the zombie');
  const summon = codeOf('summon');
  const counted = summon.match(/const (\w+) = summonCount\(s\.count, z\.modCompany\);/);
  assert.ok(counted, 'summon() counts with summonCount(s.count, z.modCompany)');
  const n = counted[1];
  assert.equal(summon.match(/\bs\.count\b/g).length, 1, 'summon() uses s.count only to count with summonCount');
  assert.match(summon, new RegExp(`for \\(let i = 0; i < ${n}\\b`), `summon() raises ${n} zombies`);
  assert.match(summon, new RegExp(`\\(\\(i \\+ 0\\.5\\) / ${n}\\) \\* TAU`), `summon() spreads the ${n} evenly around the boss`);
});
