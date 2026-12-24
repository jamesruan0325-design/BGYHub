// Unit tests for the interface language (src/i18n.js) and the string tables (src/lang/*.js).
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { HTML_LANG, LANGUAGES, LANGUAGE_NAMES, getLanguage, setLanguage, onLanguageChange, localize, t, hasString, stringTables } from '../src/i18n.js';
import { loadJSON, saveJSON } from '../src/storage.js';
import { STRINGS as COMMON } from '../src/lang/common.js';
import { STRINGS as HUD } from '../src/lang/hud.js';
import { STRINGS as GAME } from '../src/lang/game.js';
import { STRINGS as CAMPAIGN } from '../src/lang/campaign.js';
import { CONFIG } from '../src/config.js';
import { weaponAmmoShare } from '../src/mathutil.js';

const CJK = /[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]/;
const HAN = /\p{Script=Han}/u;
const PARTS = { common: COMMON, hud: HUD, game: GAME, campaign: CAMPAIGN };
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
// Parameters wide enough for any entry that is a function, whatever it asks for: every one of them
// 1 in the first sample and 2 in the second, so that an entry which words one thing apart from
// several (an English plural) is read down both of its branches.
const SAMPLES = [1, 2].map((value) => new Proxy({}, { get: (_, name) => (typeof name === 'string' ? value : undefined), has: () => true }));
/** Everything an entry can show: a string as it is, a function once for each of SAMPLES. */
const readings = (entry) => (typeof entry === 'function' ? SAMPLES.map((sample) => String(entry(sample))) : [entry]);
// Entries that are rightly the same in both languages and hold no word of either: each is named
// here, because a Chinese entry without a Chinese character is otherwise one left untranslated.
const SAME_IN_EVERY_LANGUAGE = ['game.crate.separator'];

function use(lang) {
  assert.equal(setLanguage(lang, { remember: false }), true);
}

/** Run `body` and return what it put on the console as errors, one line for each call. */
async function errorsOf(body) {
  const lines = [];
  const original = console.error;
  console.error = (...args) => lines.push(args.join(' '));
  try {
    await body();
  } finally {
    console.error = original;
  }
  return lines;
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

test('the fourth table, of the second game mode, is merged like the other three', () => {
  // src/lang/campaign.js is a table of its own (a page built without the mode can leave it out), and
  // what it holds is answered by t() in both languages like any other entry.
  const keys = Object.keys(CAMPAIGN.zh);
  assert.ok(keys.length > 0, 'src/lang/campaign.js holds no entry');
  const tables = stringTables();
  for (const key of keys) {
    assert.equal(tables.zh[key], CAMPAIGN.zh[key], `${key} (zh) is not in the merged table`);
    assert.equal(tables.en[key], CAMPAIGN.en[key], `${key} (en) is not in the merged table`);
    assert.equal(hasString(key), true, `${key} is not known to hasString()`);
  }
  assert.equal(t('campaign.mode', null, 'zh'), '夜路同行');
  assert.equal(t('campaign.mode', null, 'en'), 'The Road by Night');
  assert.equal(t('campaign.chapter.c1', null, 'zh'), '老街');
  assert.equal(t('campaign.chapter.c1', null, 'en'), 'Old Street');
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

test('an entry is a non-empty string or a function, and two strings name the same parameters', () => {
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
    for (const english of readings(en[key])) {
      assert.doesNotMatch(english, CJK, `${key} (en) contains Chinese: ${english}`);
      assert.ok(english.trim().length > 0, `${key} (en) is empty`);
    }
    for (const chinese of readings(zh[key])) {
      assert.ok(chinese.trim().length > 0, `${key} (zh) is empty`);
      if (!SAME_IN_EVERY_LANGUAGE.includes(key)) {
        assert.match(chinese, HAN, `${key} (zh) has no Chinese character in it: ${JSON.stringify(chinese)}. Left untranslated?`);
      }
    }
  }
  for (const key of SAME_IN_EVERY_LANGUAGE) {
    assert.ok(typeof zh[key] === 'string' && zh[key] === en[key], `${key} is listed as the same in every language, and is not`);
    assert.doesNotMatch(zh[key], HAN, `${key} is listed as holding no word of any language, and holds Chinese`);
  }
});

test('an entry that is a function reads no parameter the other language does not name', () => {
  // The code passes the parameters the entry's partner names, and no others: a function that asks
  // for one more gets nothing for it, and says so on screen ("undefined kills").
  const tables = stringTables();
  let functions = 0;
  for (const lang of LANGUAGES) {
    for (const [key, entry] of Object.entries(tables[lang])) {
      if (typeof entry !== 'function') continue;
      functions += 1;
      for (const other of LANGUAGES) {
        const partner = tables[other][key];
        if (other === lang || typeof partner !== 'string') continue;
        const named = placeholders(partner);
        for (const value of [1, 2]) {
          const asked = new Set();
          const given = Object.fromEntries(named.map((name) => [name, value]));
          const params = new Proxy(given, { get: (target, name) => { if (typeof name === 'string') asked.add(name); return target[name]; } });
          const shown = String(entry(params));
          const unnamed = [...asked].filter((name) => !named.includes(name));
          assert.deepEqual(unnamed, [], `${key} (${lang}) reads ${unnamed.join(', ')}, which ${key} (${other}) does not name: {${named.join('}, {')}}`);
          assert.doesNotMatch(shown, /\b(?:undefined|null|NaN)\b|\[object /, `${key} (${lang}) with ${JSON.stringify(given)} shows ${JSON.stringify(shown)}`);
        }
      }
    }
  }
  assert.ok(functions > 0, 'the tables hold no entry that is a function any more: nothing was read here');
});

test('no entry holds a character that is markup', () => {
  // src/hud.js writes some entries into the page as markup (innerHTML), unescaped: there "<", ">"
  // and "&" would be read as tags and character references.
  const tables = stringTables();
  for (const lang of LANGUAGES) {
    for (const [key, entry] of Object.entries(tables[lang])) {
      for (const shown of readings(entry)) assert.doesNotMatch(shown, /[<>&]/, `${key} (${lang}): ${JSON.stringify(shown)}`);
    }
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
      for (const shown of readings(entry)) {
        assert.equal(keys.has(shown.trim()), false, `${key} (${lang}) is the key ${shown.trim()}`);
        assert.doesNotMatch(shown, keyInside, `${key} (${lang}) has a key in it: ${JSON.stringify(shown)}`);
      }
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

test('the words of an air-drop or a crate claim no fill: a crate leaves a gun with a smaller share short of full', () => {
  // A supply crate gives each gun weaponAmmoShare(def, 1) (weapons.addAmmo(1) in src/pickups.js), the whole
  // reserve unless the gun has an ammoShareMul below 1: the launcher gets a drum's worth. What the crate's toast
  // lists may say that there was ammunition, not that every gun is full.
  const short = CONFIG.weaponOrder.filter((id) => {
    const def = CONFIG.weapons[id];
    return Number.isFinite(def.reserveMax) && weaponAmmoShare(def, 1) < def.reserveMax;
  });
  assert.ok(short.length > 0, 'some gun is not filled by a crate');
  const FILL = { zh: /满/, en: /\b(?:full|fill|refill|max)/i };
  const tables = stringTables();
  for (const lang of LANGUAGES) {
    assert.ok(FILL[lang], `words of a fill in ${lang}`);
    for (const [key, entry] of Object.entries(tables[lang])) {
      if (!/^game\.(?:crate|drop)\./.test(key)) continue;
      for (const text of readings(entry)) assert.doesNotMatch(text, FILL[lang], `${lang} ${key}: "${text}" (${short.join(', ')} not filled)`);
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

test('a function entry asked for without parameters is shown as its key and reported once', async () => {
  const tables = stringTables();
  tables.zh['common.__count'] = (p) => `${p.n} 杀`;
  tables.en['common.__count'] = (p) => (p.n === 1 ? '1 kill' : `${p.n} kills`);
  tables.en['common.__other'] = (p) => `${p.n} more`;
  tables.zh['common.__other'] = tables.en['common.__other'];
  try {
    use('en');
    const said = await errorsOf(() => {
      assert.equal(t('common.__count'), 'common.__count', 'no parameters at all');
      assert.equal(t('common.__count', null), 'common.__count', 'null for the parameters');
      assert.equal(t('common.__count', undefined, 'zh'), 'common.__count', 'in a named language');
      assert.equal(t('common.__other'), 'common.__other');
      assert.equal(t('common.__other'), 'common.__other');
    });
    assert.deepEqual(said, ['[i18n] "common.__count" needs its parameters', '[i18n] "common.__other" needs its parameters'],
      'one report for each key, however often and in whatever language it was asked for');
    // An object is parameters, whatever is in it: the entry is called, and what it makes of them is the caller's affair.
    const quiet = await errorsOf(() => {
      assert.equal(t('common.__count', { n: 1 }), '1 kill');
      assert.equal(t('common.__count', {}), 'undefined kills');
    });
    assert.deepEqual(quiet, []);
    // The entries of the tables themselves, in each language that words them with a function.
    for (const lang of LANGUAGES) {
      for (const [key, entry] of Object.entries(tables[lang])) {
        if (typeof entry !== 'function' || key.startsWith('common.__')) continue;
        const reports = await errorsOf(() => assert.equal(t(key, null, lang), key, `${key} (${lang}) without parameters`));
        assert.ok(reports.length <= 1 && reports.every((line) => line.includes(`"${key}" needs its parameters`)), `${key} (${lang}): ${reports.join(' | ')}`);
      }
    }
  } finally {
    for (const lang of LANGUAGES) { delete tables[lang]['common.__count']; delete tables[lang]['common.__other']; }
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

test('t() answers in a named language, and in the one in use for a language there is none of', async () => {
  const { zh, en } = stringTables();
  const banner = (table) => table['hud.banner.wave'].replace('{n}', '3');
  use('en');
  assert.equal(t('common.title', null, 'zh'), zh['common.title']);
  assert.equal(t('hud.banner.wave', { n: 3 }, 'zh'), banner(zh));
  assert.equal(t('hud.pop.kills', { n: 2 }, 'zh'), zh['hud.pop.kills'].replace('{n}', '2'));
  assert.equal(getLanguage(), 'en', 'asking for another language switches nothing');
  assert.equal(t('common.title', null, 'en'), en['common.title']);
  // What the console is told of the unknown names has a test of its own, below.
  await errorsOf(() => {
    for (const unknown of ['fr', 'zh-CN', '', undefined, null]) {
      assert.equal(t('common.title', null, unknown), en['common.title'], `lang ${JSON.stringify(unknown)} with English in use`);
    }
    use('zh');
    assert.equal(t('common.title', null, 'en'), en['common.title']);
    assert.equal(t('hud.banner.wave', { n: 3 }, 'en'), banner(en));
    assert.equal(t('hud.pop.kills', { n: 1 }, 'en'), en['hud.pop.kills']({ n: 1 }));
    assert.equal(t('hud.banner.wave', { n: 3 }, 'fr'), banner(zh));
  });
  assert.notEqual(zh['common.title'], en['common.title']);
});

test('a language asked of t() by a name there is none under is reported once for each name', async () => {
  // A copy of the module of its own: what was reported already is kept for as long as the module lives.
  await onPage({ languages: ['en'] }, async (page) => {
    const title = page.stringTables().en['common.title'];
    const said = await errorsOf(() => {
      for (const unknown of ['fr', 'zh-CN', 'fr', '', 'EN', 'fr']) {
        assert.equal(page.t('common.title', null, unknown), title, `lang ${JSON.stringify(unknown)}: the language in use answers`);
      }
    });
    assert.deepEqual(said, ['fr', 'zh-CN', '', 'EN'].map((name) => `[i18n] no language "${name}"`));
    const nameless = await errorsOf(() => {
      assert.equal(page.t('common.title', null, Object.create(null)), title, 'a value that cannot be made a string');
    });
    assert.deepEqual(nameless, ['[i18n] no language "[object Object]"']);
    const quiet = await errorsOf(() => {
      for (const lang of [undefined, null, ...LANGUAGES]) page.t('common.title', null, lang);
      page.t('common.title');
    });
    assert.deepEqual(quiet, [], 'no name, null and the names of the languages are no mistake');
  });
});

test('localize() fills the text and the aria-label of the elements that name a key, and nothing else', () => {
  const { zh, en } = stringTables();
  const element = (dataset) => ({ dataset, textContent: '', labels: {}, setAttribute(name, value) { this.labels[name] = value; } });
  const worded = element({ i18n: 'hud.menu.back' });
  const labelled = element({ i18nLabel: 'hud.report.label' });
  const both = element({ i18n: 'hud.score', i18nLabel: 'hud.manual.label' });
  const root = {
    querySelectorAll(selector) {
      if (selector === '[data-i18n]') return [worded, both];
      if (selector === '[data-i18n-label]') return [labelled, both];
      throw new Error(`localize() asked for ${selector}`);
    },
  };
  for (const [lang, table] of [['en', en], ['zh', zh], ['en', en]]) {
    use(lang);
    localize(root);
    assert.equal(worded.textContent, table['hud.menu.back'], `text, ${lang}`);
    assert.deepEqual(worded.labels, {}, 'an element that names a text gets no label');
    assert.equal(labelled.textContent, '', 'an element that names a label keeps its text');
    assert.deepEqual(labelled.labels, { 'aria-label': table['hud.report.label'] }, `aria-label, ${lang}`);
    assert.equal(both.textContent, table['hud.score'], `text of an element that names both, ${lang}`);
    assert.deepEqual(both.labels, { 'aria-label': table['hud.manual.label'] }, `aria-label of an element that names both, ${lang}`);
  }
  assert.notEqual(zh['hud.menu.back'], en['hud.menu.back']);
  // Nothing to fill is no error: a caller may hold no markup yet.
  for (const nothing of [null, undefined, {}]) assert.doesNotThrow(() => localize(nothing));
});

test('<html lang> gets the tag the page and its style sheet are written for', () => {
  // index.html marks its loading lines with these tags and scopes the English rules with
  // html:lang(en); the build tool writes them into a page for one language.
  assert.deepEqual(HTML_LANG, { zh: 'zh-CN', en: 'en' });
});

test('setLanguage takes null as no options, and stores unless told not to', async () => {
  await onPage({ languages: ['en'] }, (page, html, storedValues) => {
    assert.equal(page.setLanguage('zh', null), true, 'null for the options');
    assert.equal(page.getLanguage(), 'zh');
    assert.equal(html.lang, HTML_LANG.zh);
    assert.equal(loadJSON('language', null), 'zh', 'null is no options: the choice is stored');
    for (const notStored of [{ remember: false }, { remember: 0 }]) {
      assert.equal(page.setLanguage('en', notStored), true);
      assert.equal(page.getLanguage(), 'en');
      assert.equal(loadJSON('language', null), 'zh', `${JSON.stringify(notStored)} leaves the stored choice`);
      assert.equal(page.setLanguage('zh', notStored), true);
    }
    let lang = 'zh';
    for (const stored of [undefined, {}, { remember: true }, { remember: 1 }, 0, false, 'x', null]) {
      lang = LANGUAGES.find((other) => other !== lang);
      assert.equal(page.setLanguage(lang, stored), true);
      assert.equal(loadJSON('language', null), lang, `options ${JSON.stringify(stored)}: the choice is stored`);
    }
    assert.equal(page.setLanguage('fr', null), false);
    assert.equal(loadJSON('language', null), lang, 'a refused language is not stored');
    assert.equal(page.getLanguage(), lang);
    assert.equal(html.lang, HTML_LANG[lang]);
    assert.equal(storedValues(), 1);
  });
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
