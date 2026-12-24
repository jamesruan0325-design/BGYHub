// The interface language: which one is in use, the strings in it, and who hears of a change.
//
//   t('hud.banner.wave', { n: 3 })   the entry for a key in the language in use
//   t('common.title', null, 'zh')    the entry in a named language
//   getLanguage()                    'zh' | 'en'
//   setLanguage('en')                switch; everything on screen follows at once (see below)
//   onLanguageChange(fn)             fn(language) after every switch; returns the unsubscribe
//   localize(root)                   fill the elements under `root` that name their key
//
// The state is module-level because every system must get the same answer and the tables are
// plain data. Nothing here knows the game: a module that shows text asks t() when it builds or
// updates that text, and listens for a change if the text stays on screen.
//
// TABLES. src/lang/<name>.js exports STRINGS = { zh: {...}, en: {...} }; a key carries its
// table's name as a prefix ('common.', 'hud.', 'game.', 'campaign.'). An entry is a string, in which {name}
// stands for a parameter, or a function of the parameters for wording that depends on a number
// (English plurals). Both languages hold every key (test/i18n.test.js).
//
// WHICH LANGUAGE, in this order: ?lang= in the address; the player's own earlier choice; the
// page's default, <html data-lang>, which a build for one language sets; the browser's list of
// languages (the first entry that is Chinese or English); English. A page with a default
// remembers the choice made on it apart from other pages: a choice made on the page that follows
// the browser does not turn the English page Chinese.
//
// A key nobody defined is a bug: it is reported once on the console and the key itself is shown.
// So is an entry that is a function, asked for without the parameters it is worded from. A language
// asked for by a name there is none under is reported once as well; the language in use answers.
import { loadJSON, saveJSON } from './storage.js';
import { STRINGS as COMMON } from './lang/common.js';
import { STRINGS as HUD } from './lang/hud.js';
import { STRINGS as GAME } from './lang/game.js';
import { STRINGS as CAMPAIGN } from './lang/campaign.js';

export const LANGUAGES = ['zh', 'en'];
/** Each language under its own name: what a language switch shows, whatever language is in use. */
export const LANGUAGE_NAMES = { zh: '中文', en: 'English' };

/** The lang attribute of text in each language: what <html lang> gets, and so what :lang() in the stylesheet sees. */
export const HTML_LANG = { zh: 'zh-CN', en: 'en' };

const FALLBACK = 'en';
const STORAGE_KEY = 'language';             // + ':' + the page's default, where it has one
const PLACEHOLDER = /\{(\w+)\}/g;

const tables = { zh: {}, en: {} };
for (const part of [COMMON, HUD, GAME, CAMPAIGN]) {
  for (const lang of LANGUAGES) Object.assign(tables[lang], part[lang]);
}

const listeners = [];
// What the console was told already. A mistake in a call is said once: the same line with every
// frame would bury whatever else is reported there.
const reportedMissing = new Set();
const reportedBare = new Set();
const reportedLanguages = new Set();
const preset = pagePreset();
const storageKey = preset ? `${STORAGE_KEY}:${preset}` : STORAGE_KEY;
let current = detect();
applyToDocument();

function known(lang) {
  return LANGUAGES.includes(lang) ? lang : null;
}

/** 'zh-Hans-CN' → 'zh', 'en-GB' → 'en', anything else → null. */
function fromTag(tag) {
  if (typeof tag !== 'string') return null;
  return known(tag.trim().toLowerCase().split(/[-_]/)[0]);
}

/** The default a build for one language gave its page, or null. */
function pagePreset() {
  try {
    return fromTag(document.documentElement.dataset.lang);
  } catch {
    return null;                                 // no document
  }
}

function detect() {
  // Every source may be missing (unit tests run without a page) or refuse (a sandboxed frame).
  try {
    const asked = fromTag(new URLSearchParams(window.location.search).get('lang'));
    if (asked) return asked;
  } catch { /* no address to read */ }
  const chosen = known(loadJSON(storageKey, null));
  if (chosen) return chosen;
  if (preset) return preset;
  try {
    const list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (const tag of list) {
      const lang = fromTag(tag);
      if (lang) return lang;
    }
  } catch { /* no navigator */ }
  return FALLBACK;
}

function applyToDocument() {
  try {
    document.documentElement.lang = HTML_LANG[current];
  } catch { /* no document */ }
}

export function getLanguage() {
  return current;
}

/**
 * Switch the interface language. `remember: false` is for a caller that passes on a choice the
 * player did not make (a tool, a test): the player's own stored choice then stays as it is.
 * Options left out, or given as null, are the defaults.
 * @returns {boolean} false for a language there are no strings for
 */
export function setLanguage(lang, options) {
  const { remember = true } = options || {};
  if (!known(lang)) return false;
  if (remember) saveJSON(storageKey, lang);
  if (lang === current) return true;
  current = lang;
  applyToDocument();
  // A snapshot, so a listener may unsubscribe while it is called; one that throws does not
  // keep the others from hearing of the change.
  for (const fn of listeners.slice()) {
    try {
      fn(current);
    } catch (err) {
      console.error('[i18n] language listener threw', err);
    }
  }
  return true;
}

export function onLanguageChange(fn) {
  listeners.push(fn);
  return () => {
    const i = listeners.indexOf(fn);
    if (i >= 0) listeners.splice(i, 1);
  };
}

function missing(key) {
  if (!reportedMissing.has(key)) {
    reportedMissing.add(key);
    console.error(`[i18n] no string for "${key}"`);
  }
  return key;
}

/** A function entry asked for with no parameters has nothing to word: the key is shown, as for a missing one. */
function bare(key) {
  if (!reportedBare.has(key)) {
    reportedBare.add(key);
    console.error(`[i18n] "${key}" needs its parameters`);
  }
  return key;
}

/** A name given to t() that is no language: most likely mistyped, so it is said; the language in use answers. */
function unknownLanguage(lang) {
  let name;
  try {
    name = String(lang);
  } catch {
    name = Object.prototype.toString.call(lang);        // a value that cannot be made a string
  }
  if (!reportedLanguages.has(name)) {
    reportedLanguages.add(name);
    console.error(`[i18n] no language "${name}"`);
  }
  return current;
}

/** True when the tables hold `key` (for names built from data, such as 'common.weapon.' + id). */
export function hasString(key) {
  return Object.prototype.hasOwnProperty.call(tables[current], key);
}

/**
 * The entry for `key` in the language in use, with `params` filled in. Returns a string each
 * time, so a caller on a per-frame path asks only when its inputs have changed. `lang` asks for
 * the entry in a named language instead (a line that shows the other language on purpose);
 * null or undefined there is the language in use.
 */
export function t(key, params, lang) {
  const table = tables[lang == null ? current : known(lang) || unknownLanguage(lang)];
  const entry = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined;
  if (entry === undefined) return missing(key);
  if (typeof entry === 'function') return params == null ? bare(key) : String(entry(params));
  if (!params) return entry;
  return entry.replace(PLACEHOLDER, (whole, name) => (
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : whole
  ));
}

/**
 * Fill static markup: under `root`, an element with data-i18n="key" gets that entry as its
 * text, and data-i18n-label="key" as its aria-label. Call it once after building the markup
 * and again on a language change. Text with parameters or markup inside is the caller's own.
 */
export function localize(root) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-label]')) el.setAttribute('aria-label', t(el.dataset.i18nLabel));
}

/** Every key and both tables, for tests and tools. Not for the game. */
export function stringTables() {
  return tables;
}
