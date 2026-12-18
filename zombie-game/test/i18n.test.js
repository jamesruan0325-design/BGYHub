// Unit tests for the interface language (src/i18n.js) and the string tables (src/lang/*.js).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { HTML_LANG, LANGUAGES, LANGUAGE_NAMES, getLanguage, setLanguage, onLanguageChange, t, hasString, stringTables } from '../src/i18n.js';
import { loadJSON, saveJSON } from '../src/storage.js';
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

let pagesLoaded = 0;

/**
 * Run `body` with a copy of src/i18n.js that was loaded as a page loads it. The module reads its
 * surroundings once, when it starts, so each case gets a copy of its own and stand-ins for what
 * it reads: `search` is the query of the address, `preset` the page's <html data-lang>, `stored`
 * what the storage holds already (key → value, as src/storage.js names them) and `languages` the
 * browser's list. `body` gets the module, the stand-in for <html>, and the number of stored values.
 */
async function onPage({ search = '', preset = null, stored = {}, languages = [] }, body) {
  const store = new Map();
  const html = { dataset: preset === null ? {} : { lang: preset }, lang: '' };
  const standIns = {
    window: {
      location: { search },
      localStorage: { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => { store.set(key, String(value)); } },
    },
    document: { documentElement: html },
    navigator: { languages, language: languages[0] },
  };
  const real = {};
  for (const [name, value] of Object.entries(standIns)) {
    real[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  try {
    for (const [key, value] of Object.entries(stored)) assert.equal(saveJSON(key, value), true);
    pagesLoaded += 1;
    await body(await import(`../src/i18n.js?page=${pagesLoaded}`), html, () => store.size);
  } finally {
    for (const name of Object.keys(standIns)) {
      if (real[name]) Object.defineProperty(globalThis, name, real[name]);
      else delete globalThis[name];
    }
  }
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

test('no entry reads as a key', () => {
  // What t() shows for a key nobody defined is the key: an entry that is one, or has one in it,
  // looks like that on screen and would hide there as a string that is still to be written.
  const tables = stringTables();
  const keys = new Set(LANGUAGES.flatMap((lang) => Object.keys(tables[lang])));
  const keyInside = new RegExp(`(?:^|[^\\w.])(?:${Object.keys(PARTS).join('|')})\\.\\w+`);
  for (const lang of LANGUAGES) {
    for (const [key, entry] of Object.entries(tables[lang])) {
      const shown = typeof entry === 'function' ? String(entry(SAMPLE)) : entry;
      assert.equal(keys.has(shown.trim()), false, `${key} (${lang}) is the key ${shown.trim()}`);
      assert.doesNotMatch(shown, keyInside, `${key} (${lang}) has a key in it`);
    }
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

test('t() answers in a named language, and in the one in use for a language there is none of', () => {
  const { zh, en } = stringTables();
  const banner = (table) => table['hud.banner.wave'].replace('{n}', '3');
  use('en');
  assert.equal(t('common.title', null, 'zh'), zh['common.title']);
  assert.equal(t('hud.banner.wave', { n: 3 }, 'zh'), banner(zh));
  assert.equal(t('hud.pop.kills', { n: 2 }, 'zh'), zh['hud.pop.kills'].replace('{n}', '2'));
  assert.equal(getLanguage(), 'en', 'asking for another language switches nothing');
  assert.equal(t('common.title', null, 'en'), en['common.title']);
  for (const unknown of ['fr', 'zh-CN', '', undefined, null]) {
    assert.equal(t('common.title', null, unknown), en['common.title'], `lang ${JSON.stringify(unknown)} with English in use`);
  }
  use('zh');
  assert.equal(t('common.title', null, 'en'), en['common.title']);
  assert.equal(t('hud.banner.wave', { n: 3 }, 'en'), banner(en));
  assert.equal(t('hud.pop.kills', { n: 1 }, 'en'), en['hud.pop.kills']({ n: 1 }));
  assert.equal(t('hud.banner.wave', { n: 3 }, 'fr'), banner(zh));
  assert.notEqual(zh['common.title'], en['common.title']);
});

test('a page without a default follows the browser and keeps the choice under "language"', async () => {
  await onPage({ languages: ['en-US', 'zh-CN'] }, (page, html, storedValues) => {
    assert.equal(page.getLanguage(), 'en');
    assert.equal(html.lang, HTML_LANG.en);
    assert.equal(storedValues(), 0, 'finding the language stores nothing');
    assert.equal(page.setLanguage('zh'), true);
    assert.equal(html.lang, HTML_LANG.zh);
    assert.equal(loadJSON('language', null), 'zh');
    assert.equal(storedValues(), 1);
    assert.equal(page.setLanguage('en', { remember: false }), true);
    assert.equal(loadJSON('language', null), 'zh', 'a switch that is not the player\'s leaves the stored choice');
    assert.equal(page.setLanguage('fr'), false);
    assert.equal(storedValues(), 1, 'a language there is none of is not stored');
  });
});

test('a page built for one language starts in it and keeps the choice under "language:<lang>"', async () => {
  for (const preset of LANGUAGES) {
    const other = LANGUAGES.find((lang) => lang !== preset);
    await onPage({ preset, languages: [HTML_LANG[other]] }, (page, html, storedValues) => {
      assert.equal(page.getLanguage(), preset, `data-lang="${preset}" goes before the browser's ${HTML_LANG[other]}`);
      assert.equal(html.lang, HTML_LANG[preset]);
      assert.equal(page.setLanguage(other), true);
      assert.equal(loadJSON(`language:${preset}`, null), other);
      assert.equal(loadJSON('language', null), null, 'the key of the page that follows the browser is left alone');
      assert.equal(storedValues(), 1);
    });
  }
});

test('the language comes from the address, then the stored choice, then the page, then the browser, then English', async () => {
  const cases = [
    [{ search: '?lang=zh', stored: { language: 'en' }, languages: ['en'] }, 'zh', '?lang= goes before a stored choice'],
    [{ search: '?lang=zh', preset: 'en', stored: { 'language:en': 'en' }, languages: ['en'] }, 'zh', '?lang= goes before the page and its stored choice'],
    [{ search: '?x=1&lang=EN-gb', languages: ['zh'] }, 'en', '?lang= is read as a language tag'],
    [{ search: '?lang=fr', languages: ['zh-CN'] }, 'zh', 'an unknown ?lang= is passed over'],
    [{ stored: { language: 'zh' }, languages: ['en-US'] }, 'zh', 'the stored choice goes before the browser'],
    [{ stored: { language: 'fr' }, languages: ['zh-CN'] }, 'zh', 'a stored value that is no language is passed over'],
    [{ preset: 'en', stored: { 'language:en': 'zh' }, languages: ['en'] }, 'zh', 'a choice made on a page with a default goes before that default'],
    [{ preset: 'en', stored: { language: 'zh', 'language:zh': 'zh' }, languages: ['zh'] }, 'en', 'a choice made on another page does not turn this one'],
    [{ preset: 'zh-CN', languages: ['en'] }, 'zh', 'data-lang is read as a language tag'],
    [{ preset: 'fr', stored: { language: 'zh' }, languages: ['en'] }, 'zh', 'an unknown data-lang is no default: the page stores as one without'],
    [{ languages: ['fr-FR', 'zh-Hans-CN', 'en'] }, 'zh', 'the first of the browser\'s languages that the game has'],
    [{ languages: ['fr-FR', 'de'] }, 'en', 'English when the browser names neither'],
    [{}, 'en', 'English when the browser names nothing'],
  ];
  for (const [page, expected, why] of cases) {
    await onPage(page, (module, html, storedValues) => {
      assert.equal(module.getLanguage(), expected, why);
      assert.equal(html.lang, HTML_LANG[expected], why);
      assert.equal(storedValues(), Object.keys(page.stored || {}).length, `${why}: finding the language stores nothing`);
    });
  }
});
