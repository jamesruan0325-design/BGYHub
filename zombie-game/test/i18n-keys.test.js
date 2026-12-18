// The string tables (src/lang/*.js) against the code that shows their entries: a key the code
// names is in the tables, and an entry of the tables is named by some code. Read from the source
// text, so a line the unit tests never run and a plate no session comes past are covered as well.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringTables } from '../src/i18n.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEYS = Object.keys(stringTables().zh);
const TABLE_NAMES = [...new Set(KEYS.map((key) => key.split('.')[0]))];
// The shape of a key, or of the fixed front part of one that is completed from data: a table's
// name, a dot, and segments. A file name ('hud.js') begins like one and is none. A front part ends
// with a dot, so that what the data adds is a whole segment. One that stops short of the dot
// ('common.weapon' + id) is taken for a key and fails as none: that some key begins with those
// letters would show nothing.
const KEY_SHAPE = new RegExp(`^(?:${TABLE_NAMES.join('|')})\\.[\\w.]*$`);
const FILE_NAME = /\.(?:m?js|json|html|css)$/;
// Markup names a key in these attributes (localize() in src/i18n.js fills such elements).
const KEY_ATTRIBUTE = /data-i18n(?:-label)?="([^"]*)("?)/g;
// Entries that nothing shows, each with the reason it is still there. One belongs here only while
// that reason holds: the code that will show it is not written yet, or it is read by a tool this
// scan does not look at. An entry nothing will show is deleted from the tables instead. An entry
// listed here that the code has begun to show, or that has left the tables, fails the test as well.
const UNUSED = [];

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'yield', 'await']);
const REGEX_AFTER_SIGN = '(,=:[!&|?{};+-*%<>~^';

/**
 * The string literals of a JavaScript source: a quoted string whole, a template literal as the
 * pieces between its ${…} parts. Comments and regular expressions are passed over: both hold
 * quotes, and words that look like keys, which are no strings of the program.
 * @returns {{text: string, head: boolean, open: boolean}[]} head: the piece begins its literal;
 *   open: a ${…} part follows it
 */
function stringLiterals(source) {
  const pieces = [];
  let i = 0;
  let last = '';      // the token of code before here: a word, or one character of anything else
  // A slash begins a regular expression where a value cannot end: after a sign or a keyword.
  const regexHere = () => last === '' || REGEX_AFTER_WORD.has(last) || (last.length === 1 && REGEX_AFTER_SIGN.includes(last));

  function quoted(quote) {
    let text = '';
    i += 1;
    while (i < source.length && source[i] !== quote) {
      const step = source[i] === '\\' ? 2 : 1;
      text += source.slice(i, i + step);
      i += step;
    }
    i += 1;
    pieces.push({ text, head: true, open: false });
  }

  function template() {
    let text = '';
    let head = true;
    i += 1;
    while (i < source.length && source[i] !== '`') {
      if (source[i] === '$' && source[i + 1] === '{') {
        pieces.push({ text, head, open: true });
        text = '';
        head = false;
        i += 2;
        code(true);
      } else {
        const step = source[i] === '\\' ? 2 : 1;
        text += source.slice(i, i + step);
        i += step;
      }
    }
    i += 1;
    pieces.push({ text, head, open: false });
  }

  function regex() {
    let inClass = false;
    i += 1;
    while (i < source.length && (inClass || source[i] !== '/')) {
      if (source[i] === '\\') i += 1;
      else if (source[i] === '[') inClass = true;
      else if (source[i] === ']') inClass = false;
      i += 1;
    }
    i += 1;
  }

  /** Code up to the end of the source, or inside a template up to the brace that closes its ${…} part. */
  function code(inTemplate) {
    let depth = 0;
    while (i < source.length) {
      const c = source[i];
      const next = source[i + 1];
      if (c === '/' && next === '/') {
        const end = source.indexOf('\n', i);
        i = end < 0 ? source.length : end;
      } else if (c === '/' && next === '*') {
        const end = source.indexOf('*/', i + 2);
        i = end < 0 ? source.length : end + 2;
      } else if (c === "'" || c === '"') {
        quoted(c);
        last = c;
      } else if (c === '`') {
        template();
        last = c;
      } else if (c === '/' && regexHere()) {
        regex();
        last = '/';
      } else if (/[\w$]/.test(c)) {
        let end = i + 1;
        while (end < source.length && /[\w$]/.test(source[end])) end += 1;
        last = source.slice(i, end);
        i = end;
      } else {
        if (c === '{') depth += 1;
        if (c === '}') {
          if (inTemplate && depth === 0) { i += 1; return; }
          depth -= 1;
        }
        if (!/\s/.test(c)) last = c;
        i += 1;
      }
    }
  }

  code(false);
  return pieces;
}

/**
 * The keys a markup text names in its attributes. A value that runs to the end of `text` with
 * `open` set is completed from data: it is the front part of a key where it ends with a dot, and
 * nothing to judge when empty.
 */
function keysInMarkup(text, open) {
  const named = [];
  for (const [whole, value, closed] of text.matchAll(KEY_ATTRIBUTE)) {
    if (closed) named.push({ name: value, partial: false });
    else if (open && text.endsWith(whole) && value) named.push({ name: value, partial: value.endsWith('.') });
  }
  return named;
}

/**
 * The keys a JavaScript source names: a string that is a key and nothing else, the front part
 * of one ('common.weapon.' + id, `common.zombie.${type}`), and the attributes of markup strings.
 * @returns {{name: string, partial: boolean}[]} partial: the rest of the key comes from data
 */
function keysNamed(source) {
  const named = [];
  for (const { text, head, open } of stringLiterals(source)) {
    if (head && KEY_SHAPE.test(text) && !FILE_NAME.test(text)) named.push({ name: text, partial: text.endsWith('.') });
    named.push(...keysInMarkup(text, open));
  }
  return named;
}

function sourcesUnder(dir, extension, skip = []) {
  const found = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (skip.includes(relative)) continue;
    if (entry.isDirectory()) found.push(...sourcesUnder(relative, extension, skip));
    else if (entry.name.endsWith(extension)) found.push(relative);
  }
  return found.sort();
}

const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
// The tables define the keys and are not asked what they name.
const GAME_SOURCES = sourcesUnder('src', '.js', ['src/lang']);
const TOOL_SOURCES = sourcesUnder('tools', '.mjs');
const PAGE = 'index.html';
// What puts an entry before the player: the game, its page, and the build tool, which writes
// the title and the description into a page for one language.
const SHOWN_BY = [...GAME_SOURCES, 'tools/build.mjs'];

test('the scan reads the strings of a source, and neither its comments nor its regular expressions', () => {
  const source = [
    "// t('hud.in.a.comment') is no string",
    "const a = t('hud.menu.start'); /* nor is 'hud.in.a.block' */",
    'const b = "common.weapon." + id;',
    'const c = `common.zombie.${type}` + `${a}hud.not.a.head`;',
    'const d = text.replace(/"/g, \'&quot;\').split(/[\'`]/);',
    'const e = total / count / 2; const f = `<b data-i18n="hud.score"></b><i data-i18n-label="${g ? `hud.a` : \'hud.b\'}"></i>`;',
    "const h = `<p data-i18n=\"hud.tip.${kind}\"></p>`; import './lang/hud.js'; const k = ['game.js', 'x.hud.y'];",
    'const m = `common.weapon${id}` + `<p data-i18n="hud.tip${kind}"></p>` + `game.loot.ammo${more}`;',
  ].join('\n');
  assert.deepEqual(keysNamed(source), [
    { name: 'hud.menu.start', partial: false },
    { name: 'common.weapon.', partial: true },
    { name: 'common.zombie.', partial: true },
    { name: 'hud.score', partial: false },
    { name: 'hud.a', partial: false },
    { name: 'hud.b', partial: false },
    { name: 'hud.tip.', partial: true },
    { name: 'common.weapon', partial: false },
    { name: 'hud.tip', partial: false },
    { name: 'game.loot.ammo', partial: false },
  ]);
});

test('every key the code names is a key of the tables', () => {
  const unknown = [];
  const judge = (file, { name, partial }) => {
    const known = partial ? KEYS.some((key) => key.startsWith(name)) : KEYS.includes(name);
    if (!known) unknown.push(`${file}: "${name}"${partial ? ' begins no key' : ' is no key'}`);
  };
  let named = 0;
  for (const file of [...GAME_SOURCES, ...TOOL_SOURCES]) {
    for (const key of keysNamed(read(file))) { judge(file, key); named += 1; }
  }
  for (const key of keysInMarkup(read(PAGE), false)) { judge(PAGE, key); named += 1; }
  assert.deepEqual(unknown, []);
  assert.ok(named >= KEYS.length / 2, `the scan found only ${named} keys in the code: it no longer reads the sources`);
});

test('every entry of the tables is shown by some code', () => {
  const whole = new Set();
  const fronts = [];
  const take = ({ name, partial }) => {
    if (!partial) whole.add(name);
    // A table's bare name ('hud.') asks whether a string is a key at all and shows none of them.
    else if (name.split('.').filter(Boolean).length > 1) fronts.push(name);
  };
  for (const file of SHOWN_BY) keysNamed(read(file)).forEach(take);
  keysInMarkup(read(PAGE), false).forEach(take);
  const unused = KEYS.filter((key) => !whole.has(key) && !fronts.some((front) => key.startsWith(front)));
  assert.deepEqual(unused, UNUSED,
    'an entry nothing shows is dead weight in every language (delete it from each); one that is shown again leaves the list in this test');
});
