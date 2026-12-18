// Unit tests for the script in the head of index.html, which gives the page its language before the
// bundle has loaded. It must decide as detect() of src/i18n.js decides: every case runs the script of
// the page as it is, in stand-ins for what it reads, beside a copy of the module loaded in the same
// surroundings, and the two must agree.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { HTML_LANG, LANGUAGES } from '../src/i18n.js';
import { STRINGS as COMMON } from '../src/lang/common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const PREFIX = 'zombie-night:';             // of every key, as src/storage.js writes them
const OTHER = { zh: 'en', en: 'zh' };

const occurrences = (text, pattern) => (text.match(pattern) || []).length;

/** The scripts of the page's head: where each begins and ends in the page, its attributes and its text. */
function headScripts() {
  const from = PAGE.indexOf('<head>');
  const to = PAGE.indexOf('</head>');
  assert.ok(from >= 0 && to > from, 'index.html has no head');
  const found = [];
  for (const m of PAGE.slice(from, to).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    found.push({ at: from + m.index, end: from + m.index + m[0].length, attributes: m[1], text: m[2] });
  }
  return found;
}

const INLINE = headScripts().filter((script) => !/\bsrc\s*=/.test(script.attributes));
const SCRIPT = INLINE[0] || { at: -1, end: -1, attributes: '', text: '' };      // none: the first test says so

// ---- the surroundings of a case ---------------------------------------------------------------
// A case is crossed from four lists. Each list has a few more values (MORE_…) that try one detail
// of the reading; those are crossed with a short choice of the others, not with everything: every
// case loads a copy of the module, and a copy is kept for as long as the test runs.

// The list of languages and the single language a browser reports; null: no navigator.
const BROWSERS = {
  'zh-CN': { languages: ['zh-CN'], language: 'zh-CN' },
  'zh-TW': { languages: ['zh-TW'], language: 'zh-TW' },
  'zh-HK': { languages: ['zh-HK'], language: 'zh-HK' },
  'en-US': { languages: ['en-US'], language: 'en-US' },
  'en-GB': { languages: ['en-GB'], language: 'en-GB' },
  'fr-FR then en': { languages: ['fr-FR', 'en'], language: 'fr-FR' },
  'ja alone': { languages: ['ja'], language: 'ja' },
  'fr, zh, en': { languages: ['fr', 'zh', 'en'], language: 'fr' },
  'an empty list and the language zh-CN': { languages: [], language: 'zh-CN' },
  'no navigator': null,
};
const MORE_BROWSERS = {
  'no list and the language zh-TW': { language: 'zh-TW' },
  'an empty list and no language': { languages: [] },
  'a list of things that are no tags': { languages: [null, 7, 'zh'], language: 'en' },
  'a list without a language of the game and the language zh-CN': { languages: ['ja', 'fr'], language: 'zh-CN' },
};
const ADDRESSES = ['', '?lang=en', '?lang=zh', '?lang=zh-Hant', '?lang=EN', '?lang=xx', '?lang='];
const MORE_ADDRESSES = ['?other=1&lang=zh_CN', '?lang=%20en%20', '?LANG=zh', '?lang=xx&lang=zh'];
// What the storage holds under the page's own key, as the text it holds (the game writes JSON).
// 'refuses': reading localStorage throws, as in a sandboxed frame; 'throws': getItem does;
// 'absent': there is no localStorage.
const STORED = {
  nothing: { raw: null },
  '"zh"': { raw: '"zh"' },
  '"en"': { raw: '"en"' },
  '"zh-CN"': { raw: '"zh-CN"' },
  '"EN"': { raw: '"EN"' },
  '"garbage"': { raw: '"garbage"' },
  'zh, which is not JSON': { raw: 'zh' },
  '1': { raw: '1' },
  'null': { raw: 'null' },
  'a storage that refuses': { storage: 'refuses' },
  'no localStorage': { storage: 'absent' },
};
const MORE_STORED = {
  '" en "': { raw: '" en "' },
  '["zh"]': { raw: '["zh"]' },
  'a storage whose getItem throws': { storage: 'throws' },
};
// The page's default: null on the project's page, a language on a page built for one.
const PRESETS = [null, 'en', 'zh'];
// <html data-lang> is read as a language tag too: what the attribute says, and the default that is.
const MORE_MARKS = { 'zh-Hans-CN': 'zh', EN: 'en', ' en_GB ': 'en', fr: null, '': null };
const keyOf = (preset) => `${PREFIX}language${preset ? `:${preset}` : ''}`;

/**
 * The cases of four lists, each value of one with each of the others. The other two pages' keys
 * hold a valid choice that this page must not hear of: the opposite of what its own storage or
 * default says, and Chinese where neither says anything (what then remains may end in English).
 */
function crossed(presets, browsers, addresses, stored) {
  const cases = [];
  for (const preset of presets) {
    for (const [browserName, browser] of Object.entries(browsers)) {
      for (const search of addresses) {
        for (const [storedName, kept] of Object.entries(stored)) {
          const own = LANGUAGES.find((lang) => kept.raw === JSON.stringify(lang)) || preset;
          cases.push({ preset, browserName, browser, search, storedName, stored: kept, others: own ? OTHER[own] : 'zh' });
        }
      }
    }
  }
  return cases;
}

const pick = (list, names) => Object.fromEntries(names.map((name) => [name, list[name]]));

function storedValues({ preset, stored, others }) {
  const values = new Map();
  for (const other of PRESETS) if (other !== preset) values.set(keyOf(other), JSON.stringify(others));
  if (stored.raw != null) values.set(keyOf(preset), stored.raw);
  return values;
}

/** What <html data-lang> says on a case's page: its default as a build writes it, unless the case says otherwise. */
const markOf = (kase) => (kase.mark === undefined ? kase.preset : kase.mark);

/** A localStorage over `values` that notes what is written to it, or the storage a case names instead. */
function storageFor(stored, values, written) {
  if (stored.storage === 'absent') return { present: false };
  if (stored.storage === 'refuses') return { present: true, get() { throw new Error('SecurityError: storage is refused'); } };
  const storage = {
    getItem: (key) => {
      if (stored.storage === 'throws') throw new Error('storage cannot be read');
      return values.has(key) ? values.get(key) : null;
    },
    setItem: (key) => { written.push(`setItem ${key}`); },
    removeItem: (key) => { written.push(`removeItem ${key}`); },
    clear: () => { written.push('clear'); },
  };
  return { present: true, get: () => storage };
}

const COMPILED = new vm.Script(SCRIPT.text, { filename: 'the head script of index.html' });
const surroundings = new Map();

/**
 * The global object the script runs on, for one choice of what a browser has. A browser without
 * one of these has no such name at all, and reading it throws: there is one object for each such
 * choice, used again from case to case (the script must leave nothing on it), and a case puts its
 * own page, address, browser and storage on it. Its console notes what is said: a context of its
 * own would otherwise get a silent one, and the script must say nothing.
 */
function surroundingsWith(has) {
  const key = JSON.stringify(has);
  if (!surroundings.has(key)) {
    const held = { storage: null, said: [] };
    const sandbox = { document: null, location: null };
    sandbox.console = Object.fromEntries(['log', 'info', 'warn', 'error', 'debug', 'trace'].map(
      (name) => [name, (...parts) => { held.said.push(`${name}: ${parts.join(' ')}`); }]));
    if (has.params) sandbox.URLSearchParams = URLSearchParams;
    if (has.navigator) sandbox.navigator = null;
    if (has.localStorage) Object.defineProperty(sandbox, 'localStorage', { get: () => held.storage(), enumerable: true });
    vm.createContext(sandbox);
    surroundings.set(key, { sandbox, held, names: Object.keys(sandbox).sort() });
  }
  return surroundings.get(key);
}

/** Run the head script of the page in a case's surroundings; what it left on the page and what it wrote. */
function runScript(kase, { withoutParams = false } = {}) {
  const { preset, search, browser, stored } = kase;
  const written = [];
  const touched = [];
  // The page as the script finds it: the project's page is Chinese, one built for a language is in it.
  const root = { lang: HTML_LANG[preset || 'zh'], getAttribute: (name) => (name === 'data-lang' ? markOf(kase) : null) };
  const watch = (object, name) => new Proxy(object, {
    set(target, key, value) { touched.push(`${name}.${String(key)}`); target[key] = value; return true; },
    deleteProperty(target, key) { touched.push(`delete ${name}.${String(key)}`); delete target[key]; return true; },
  });
  const page = watch({ documentElement: watch(root, 'root'), title: COMMON[preset || 'zh']['common.title'] }, 'document');
  const storage = storageFor(stored, storedValues(kase), written);
  const { sandbox, held, names } = surroundingsWith({ params: !withoutParams, navigator: !!browser, localStorage: storage.present });
  sandbox.document = page;
  sandbox.location = { search };
  if (browser) sandbox.navigator = browser;
  held.storage = storage.get;
  held.said.length = 0;
  COMPILED.runInContext(sandbox);
  const left = Object.keys(sandbox).filter((name) => !names.includes(name));
  for (const name of left) { touched.push(`the global ${name}`); delete sandbox[name]; }
  return { htmlLang: root.lang, title: page.title, written, touched, said: held.said.slice() };
}

let pagesLoaded = 0;

/**
 * Load a copy of src/i18n.js in the same surroundings, as test/i18n.test.js does (the module reads
 * them once, when it starts), and say what it chose: the language, the lang it gave the page and
 * the title in that language.
 */
async function runModule(kase, { withoutParams = false } = {}) {
  const { preset, search, browser, stored } = kase;
  const mark = markOf(kase);
  const html = { dataset: mark === null ? {} : { lang: mark }, lang: '' };
  const windowStandIn = { location: { search } };
  const storage = storageFor(stored, storedValues(kase), []);
  if (storage.present) Object.defineProperty(windowStandIn, 'localStorage', { get: storage.get, enumerable: true });
  const standIns = { window: windowStandIn, document: { documentElement: html }, navigator: browser };
  if (withoutParams) standIns.URLSearchParams = null;
  const real = {};
  for (const [name, value] of Object.entries(standIns)) {
    real[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    if (value === null) delete globalThis[name];             // no such name, as in the script's surroundings
    else Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  try {
    pagesLoaded += 1;
    const module = await import(`../src/i18n.js?head=${pagesLoaded}`);
    return { lang: module.getLanguage(), htmlLang: html.lang, title: module.t('common.title') };
  } finally {
    for (const name of Object.keys(standIns)) {
      if (real[name]) Object.defineProperty(globalThis, name, real[name]);
      else delete globalThis[name];
    }
  }
}

const describe = (kase) => `browser: ${kase.browserName}; address: "${kase.search}"; stored: ${kase.storedName}; `
  + `${markOf(kase) === null ? 'the page without a default' : `a page with data-lang="${markOf(kase)}"`}; the other pages' choice: "${kase.others}"`;

/** How the script's answer differs from the module's in a case, as lines of expected and found; none when they agree. */
async function disagreements(kase, options) {
  const script = runScript(kase, options);
  const module = await runModule(kase, options);
  const faults = [];
  if (script.htmlLang !== module.htmlLang) faults.push(`the root's lang: detect() gives "${module.htmlLang}", the head script "${script.htmlLang}"`);
  if (script.title !== module.title) faults.push(`the title: "${module.title}" in the language detect() chose (${module.lang}), the head script set "${script.title}"`);
  if (script.written.length) faults.push(`the head script wrote to the storage: ${script.written.join(', ')}`);
  const others = script.touched.filter((what) => what !== 'root.lang' && what !== 'document.title');
  if (others.length) faults.push(`the head script left more behind than the root's lang and the title: ${others.join(', ')}`);
  if (script.said.length) faults.push(`the head script spoke on the console: ${script.said.join(' | ')}`);
  return faults.map((fault) => `[${describe(kase)}] ${fault}`);
}

async function disagreementsIn(cases) {
  const faults = [];
  for (const kase of cases) faults.push(...await disagreements(kase));
  return faults;
}

// ---- the page -------------------------------------------------------------------------------------
test('the head holds one inline script, after the title and before the stylesheets', () => {
  assert.equal(INLINE.length, 1, `index.html: expected one inline script in the head, found ${INLINE.length}`);
  const titleEnd = PAGE.indexOf('</title>');
  assert.ok(titleEnd >= 0 && SCRIPT.at > titleEnd, 'the script comes before the title: setting document.title there would add a second one');
  for (const [what, pattern] of [['the linked stylesheet', /<link\b[^>]*\brel="stylesheet"/], ['the style element', /<style\b/]]) {
    const at = PAGE.search(pattern);
    assert.ok(at >= 0, `index.html: ${what} was not found`);
    assert.ok(SCRIPT.end <= at, `the script comes after ${what}: the page could be painted before it has run`);
  }
  assert.equal(SCRIPT.attributes.trim(), '', 'the script must run where it stands, as a classic script: no async, defer or type');
});

test('the page still names its language and its title once, where a build for one language rewrites them', () => {
  // tools/build.mjs --lang looks for each of these exactly once: the script must not hold them as text.
  assert.equal(occurrences(PAGE, /<html lang="[^"]*">/g), 1, 'index.html: <html lang="…">');
  assert.equal(occurrences(PAGE, /<html\b/g), 1, 'index.html: "<html" as text');
  assert.equal(occurrences(PAGE, /<title>[^<]*<\/title>/g), 1, 'index.html: <title>…</title>');
  assert.equal(occurrences(PAGE, /<title\b/g), 1, 'index.html: "<title" as text');
});

test('the head script keeps to the syntax every browser reads', () => {
  // Nothing checks a page's script before a browser does, and one that stops at its syntax leaves the page
  // as it was: these are the forms an older browser stops at. Looked for outside comments and strings.
  const code = SCRIPT.text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').replace(/'[^'\n]*'/g, "''");
  for (const [what, pattern] of [['let or const', /\b(let|const)\s/], ['an arrow function', /=>/], ['a template string', /`/],
    ['a catch without a binding', /\bcatch\s*\{/], ['?. or ??', /\?\.|\?\?/], ['a spread', /\.\.\./], ['for…of', /\bof\b/], ['a class', /\bclass\b/]]) {
    assert.ok(!pattern.test(code), `the head script uses ${what}`);
  }
});

// ---- the choice -----------------------------------------------------------------------------------
test('the head script and detect() choose the same language from every address, stored choice, page default and browser', async () => {
  const cases = crossed(PRESETS, BROWSERS, ADDRESSES, STORED);
  assert.equal(cases.length, 3 * 10 * 7 * 11, 'the matrix has changed its size');
  const faults = await disagreementsIn(cases);
  assert.deepEqual(faults.slice(0, 12), [], `${faults.length} disagreements in ${cases.length} cases; the first are listed`);
});

test('they also agree about the details of the reading: odd lists, addresses, stored values and page defaults', async () => {
  const fewBrowsers = pick(BROWSERS, ['zh-CN', 'en-US']);
  const fewAddresses = ['', '?lang=xx'];
  const fewStored = pick(STORED, ['nothing', '"zh"', '"en"']);
  const cases = [
    ...crossed(PRESETS, MORE_BROWSERS, ADDRESSES, pick(STORED, ['nothing', '"garbage"'])),
    ...crossed(PRESETS, fewBrowsers, MORE_ADDRESSES, fewStored),
    ...crossed(PRESETS, fewBrowsers, fewAddresses, MORE_STORED),
  ];
  for (const [mark, preset] of Object.entries(MORE_MARKS)) {
    cases.push(...crossed([preset], fewBrowsers, fewAddresses, fewStored).map((kase) => ({ ...kase, mark })));
  }
  const faults = await disagreementsIn(cases);
  assert.deepEqual(faults.slice(0, 12), [], `${faults.length} disagreements in ${cases.length} cases; the first are listed`);
});

test('the answers themselves, in cases written out', async () => {
  // The cases above compare two answers and would hold if both were wrong together, or if the stand-ins no
  // longer reached a source: here the answer of each source is spelled out.
  const zh = [HTML_LANG.zh, COMMON.zh['common.title']];
  const en = [HTML_LANG.en, COMMON.en['common.title']];
  const all = { ...BROWSERS, ...MORE_BROWSERS };
  const kept = { ...STORED, ...MORE_STORED };
  const kase = (browserName, search, storedName, preset, others) => (
    { preset, browserName, browser: all[browserName], search, storedName, stored: kept[storedName], others });
  const cases = [
    [kase('zh-CN', '', 'nothing', null, 'en'), zh, 'the browser decides'],
    [kase('en-US', '', 'nothing', null, 'zh'), en, 'the browser decides'],
    [kase('fr, zh, en', '', 'nothing', null, 'en'), zh, 'the first entry of the list that is a language of the game'],
    [kase('no list and the language zh-TW', '', 'nothing', null, 'en'), zh, 'a browser without a list: its one language'],
    [kase('ja alone', '', 'nothing', null, 'zh'), en, 'a browser of neither language gets English'],
    [kase('a list without a language of the game and the language zh-CN', '', 'nothing', null, 'zh'), en,
      'a list that is not empty is all that is asked of the browser'],
    [kase('no navigator', '', 'no localStorage', null, 'zh'), en, 'nothing to ask: English'],
    [kase('zh-CN', '?lang=en', '"zh"', 'zh', 'zh'), en, 'the address comes before everything'],
    [kase('en-US', '?lang=zh-Hant', '"en"', 'en', 'en'), zh, 'the address is read as a language tag'],
    [kase('zh-CN', '?lang=xx', '"en"', null, 'zh'), en, 'an address of no known language is passed over: the stored choice'],
    [kase('zh-CN', '', '"en"', null, 'zh'), en, 'the stored choice comes before the browser'],
    [kase('en-US', '', '"zh"', 'en', 'en'), zh, 'the stored choice comes before the page default'],
    [kase('en-US', '', '"zh-CN"', null, 'zh'), en, 'a stored value is a choice only as the game writes it, not as a tag'],
    [kase('zh-CN', '', 'nothing', 'en', 'zh'), en, 'the page default comes before the browser, and the choice of another page is not heard'],
    [kase('en-US', '', 'a storage that refuses', 'zh', 'en'), zh, 'a storage that refuses is passed over: the page default'],
  ];
  for (const [given, expected, why] of cases) {
    const script = runScript(given);
    const module = await runModule(given);
    assert.deepEqual([script.htmlLang, script.title], expected, `the head script (${why}) [${describe(given)}]`);
    assert.deepEqual([module.htmlLang, module.title], expected, `detect() (${why}) [${describe(given)}]`);
  }
});

test('a browser without URLSearchParams: the address is passed over, in the head script as in detect()', async () => {
  const all = { withoutParams: true };
  const chosen = { preset: null, browserName: 'zh-CN', browser: BROWSERS['zh-CN'], search: '?lang=zh', storedName: '"en"', stored: STORED['"en"'], others: 'zh' };
  assert.deepEqual(await disagreements(chosen, all), []);
  assert.equal(runScript(chosen, all).htmlLang, HTML_LANG.en, 'the stored choice decides');
  const unchosen = { ...chosen, search: '?lang=en', storedName: 'nothing', stored: STORED.nothing, others: 'en' };
  assert.deepEqual(await disagreements(unchosen, all), []);
  assert.equal(runScript(unchosen, all).htmlLang, HTML_LANG.zh, 'without a stored choice the browser decides');
});
