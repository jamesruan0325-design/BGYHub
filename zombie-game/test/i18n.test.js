// Unit tests for the interface language (src/i18n.js) and the string tables (src/lang/*.js).
// Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGUAGES, LANGUAGE_NAMES, getLanguage, setLanguage, onLanguageChange, t, hasString, stringTables } from '../src/i18n.js';
import { STRINGS as COMMON } from '../src/lang/common.js';
import { STRINGS as HUD } from '../src/lang/hud.js';
import { STRINGS as GAME } from '../src/lang/game.js';
import { CONFIG } from '../src/config.js';

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const PARTS = { common: COMMON, hud: HUD, game: GAME };
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
// Parameters wide enough for any entry that is a function: numbers a plural may branch on, names as text.
const SAMPLE = new Proxy({}, { get: (_, name) => (typeof name === 'string' ? 2 : undefined), has: () => true });

function use(lang) {
  assert.equal(setLanguage(lang, { remember: false }), true);
}

test('there are two languages, each with a name in its own script', () => {
  assert.deepEqual(LANGUAGES, ['zh', 'en']);
  assert.match(LANGUAGE_NAMES.zh, CJK);
  assert.doesNotMatch(LANGUAGE_NAMES.en, CJK);
});

test('every table holds the same keys in both languages, under its own prefix', () => {
  for (const [name, part] of Object.entries(PARTS)) {
    const zh = Object.keys(part.zh).sort();
    const en = Object.keys(part.en).sort();
    assert.deepEqual(en, zh, `src/lang/${name}.js: the two languages differ in their keys`);
    for (const key of zh) assert.ok(key.startsWith(`${name}.`), `${key} belongs under "${name}."`);
  }
});

test('no key is defined in two tables', () => {
  const seen = new Map();
  for (const [name, part] of Object.entries(PARTS)) {
    for (const key of Object.keys(part.zh)) {
      assert.equal(seen.has(key), false, `${key} is in ${seen.get(key)} and in ${name}`);
      seen.set(key, name);
    }
  }
  assert.equal(Object.keys(stringTables().zh).length, seen.size);
});

test('an entry is a non-empty string or a function, of the same kind in both languages', () => {
  const { zh, en } = stringTables();
  for (const key of Object.keys(zh)) {
    for (const table of [zh, en]) {
      const entry = table[key];
      assert.ok(typeof entry === 'function' || (typeof entry === 'string' && entry.length > 0), `${key}: ${typeof entry}`);
    }
    if (typeof zh[key] === 'string' && typeof en[key] === 'string') {
      assert.deepEqual(placeholders(en[key]), placeholders(zh[key]), `${key}: the two languages name different parameters`);
    }
  }
});

test('English has no Chinese in it, and Chinese is not left in English', () => {
  const { zh, en } = stringTables();
  for (const key of Object.keys(en)) {
    const english = typeof en[key] === 'function' ? String(en[key](SAMPLE)) : en[key];
    assert.doesNotMatch(english, CJK, `${key} (en) contains Chinese: ${english}`);
    assert.ok(english.trim().length > 0, `${key} (en) is empty`);
    const chinese = typeof zh[key] === 'function' ? String(zh[key](SAMPLE)) : zh[key];
    assert.ok(chinese.trim().length > 0, `${key} (zh) is empty`);
  }
});

test('every weapon and every kind of infected has a name in both languages', () => {
  const { zh, en } = stringTables();
  for (const [group, defs] of [['weapon', CONFIG.weapons], ['zombie', CONFIG.zombies]]) {
    for (const [id, def] of Object.entries(defs)) {
      const key = `common.${group}.${id}`;
      assert.equal(zh[key], def.name, `${key} (zh) and config.js disagree`);
      assert.ok(typeof en[key] === 'string' && en[key].length > 0, `${key} (en) is missing`);
    }
  }
});

test('t() fills parameters, calls function entries and follows the language', () => {
  const tables = stringTables();
  tables.zh['common.__probe'] = '第 {n} 波 · {name}';
  tables.en['common.__probe'] = 'Wave {n} · {name}';
  tables.zh['common.__count'] = (p) => `${p.n} 杀`;
  tables.en['common.__count'] = (p) => (p.n === 1 ? '1 kill' : `${p.n} kills`);
  try {
    use('zh');
    assert.equal(t('common.__probe', { n: 3, name: '尸王' }), '第 3 波 · 尸王');
    assert.equal(t('common.__count', { n: 2 }), '2 杀');
    use('en');
    assert.equal(getLanguage(), 'en');
    assert.equal(t('common.__probe', { n: 3, name: 'x' }), 'Wave 3 · x');
    assert.equal(t('common.__probe', { n: 0 }), 'Wave 0 · {name}', 'a parameter that was not given stays visible');
    assert.equal(t('common.__probe'), 'Wave {n} · {name}');
    assert.equal(t('common.__count', { n: 1 }), '1 kill');
    assert.equal(t('common.__count', { n: 4 }), '4 kills');
    assert.equal(hasString('common.__probe'), true);
    assert.equal(hasString('common.__nothing'), false);
    assert.equal(t('common.title'), 'Night of the Horde');
  } finally {
    for (const lang of LANGUAGES) { delete tables[lang]['common.__probe']; delete tables[lang]['common.__count']; }
  }
});

test('a missing key is shown as the key and reported once', () => {
  const calls = [];
  const original = console.error;
  console.error = (...args) => calls.push(args.join(' '));
  try {
    assert.equal(t('common.__missing'), 'common.__missing');
    assert.equal(t('common.__missing'), 'common.__missing');
  } finally {
    console.error = original;
  }
  assert.equal(calls.length, 1);
  assert.match(calls[0], /common\.__missing/);
});

test('setLanguage tells its listeners once per real change and refuses unknown languages', () => {
  use('zh');
  const heard = [];
  const off = onLanguageChange((lang) => heard.push(lang));
  const offThrower = onLanguageChange(() => { throw new Error('listener failure'); });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(setLanguage('fr', { remember: false }), false);
    use('zh');
    assert.deepEqual(heard, []);
    use('en');
    use('en');
    use('zh');
    assert.deepEqual(heard, ['en', 'zh']);
    off();
    use('en');
    assert.deepEqual(heard, ['en', 'zh']);
  } finally {
    console.error = original;
    offThrower();
  }
});
