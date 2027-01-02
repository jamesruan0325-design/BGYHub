// DOM overlay: the in-game HUD and the title / pause / game-over menus with their shared settings panel.
//
// The markup is built here (index.html only carries the skeleton and every style rule), so ids and the
// code that drives them live in one file. update() polls the other systems each frame and touches the DOM
// only when a displayed value really changed: every node has a small cache cell remembering what was last
// written. One-shot feedback (hit marker, damage arcs, banners, toasts) is replayed through persistent
// Web Animations, so re-triggering never forces a layout and idle frames do no DOM work at all.
//
// No wording is written here: every line is an entry of the string table (src/i18n.js). A node whose text
// is one entry names its key in data-i18n, a line built around numbers keeps what it was built from, and
// wordAll() words all of them again when the language changes.

import { loadJSON } from './storage.js';
import { isUnder } from './minds.js';
import { t, getLanguage, setLanguage, onLanguageChange, localize, LANGUAGES, LANGUAGE_NAMES, HTML_LANG } from './i18n.js';

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const RAD2DEG = 180 / Math.PI;
const HALF_DEG2RAD = Math.PI / 360;       // degrees → half-angle in radians

const RADAR_RANGE = 40;                   // metres from the centre of the radar to its rim
const RADAR_INTERVAL = 1 / 20;            // seconds between radar redraws
const RADAR_DESIGN_PX = 132;              // blip sizes below are authored for a radar this wide
const RADAR_CONE = 0.62;                  // half-angle of the facing wedge, radians
const LOW_HEALTH = 0.3;                   // health fraction where the bar turns red and the vignette pulses
const VIGNETTE_FROM = 0.55;               // the red vignette fades in below this health fraction
const LOW_MAG = 0.25;                     // magazine fraction that counts as "low"
const LOW_TIP_TIME = 2;                   // seconds of play the low-magazine tip stays up; the red number carries on
const HURT_FLASH_MIN = 0.3;               // peak opacity of the hurt flash for a scratch
const HURT_FLASH_MAX = 0.9;               // peak opacity for a heavy hit
const HURT_FLASH_FULL = 27;               // damage in one hit from which the flash is at full strength
const POWERUP_WARN = 3;                   // seconds left at which a power-up chip starts blinking
const XHAIR_MIN_GAP = 5;                  // px between the centre dot and the ticks at zero spread
const SCALE_STEPS = 200;                  // bar fill quantisation: finer changes are not worth a style write
const SCORE_ROLL_RATE = 9;                // how fast the shown score chases the real one (1/s)
const COACH_TIME = 9;                     // seconds of play the first-run controls hint stays up
const ARC_COUNT = 4;
const ARC_MS = 1500;
const ARC_MERGE = 0.45;                   // hits within this many radians refresh an arc instead of adding one
const TOAST_SLOTS = 3;
const POP_SLOTS = 5;
const COMBO_SHOWN_FROM = 2;
const COMBO_TIERS = [5, 10, 20];          // kill-chain lengths that escalate the combo counter
const COMBO_END_SHOWN_FROM = 5;           // a broken chain this long gets a closing line
const GAMEOVER_ARM_MS = 650;              // grace before the game-over buttons accept input
const SURE_MS = 3000;                     // how long a two-step button waits for its second press
const COUNT_HOLD_MS = 1100;               // a countdown numeral keeps the toasts out of the way this long
const BOSS_WARN_MS = 1500;                // a boss warning's time on screen …
const BOSS_WARN_FADE_AT = 0.8;            // … the part of it after which the warning fades out …
const BOSS_WARN_HOLD_AT = 0.5;            // … and the part at which a charge's warning is stopped: early, so no late frame finds it fading
const BOSS_WARN_GRACE = 0.3;              // seconds a held charge warning may outlast the charge's length on paper
const PHRASE_JOIN = ' · ';                // what joins the parts of a line that names several things
const SLOT = /\{(\w+)\}/g;                // where a line of the string table leaves room for a number
// The red seal under the title is a mark of the place, like the signs painted in the world: it is not
// worded in the interface language, and its markup says so (lang, aria-hidden).
const SEAL = '封锁';

const TIP_NONE = 0;
const TIP_LOW = 1;
const TIP_EMPTY = 2;
const TIP_OUT = 3;
const TIP_RELOAD = 4;

// ---------------------------------------------------------------------------------------------------
// Icons (inline SVG, drawn for this game; `currentColor` so they follow the text colour)
// ---------------------------------------------------------------------------------------------------

function svg(viewBox, body, cls) {
  return `<svg class="icon${cls ? ' ' + cls : ''}" viewBox="${viewBox}" aria-hidden="true" focusable="false">${body}</svg>`;
}

// Exported for the tests (test/weapons.test.js: every weapon has its icon).
export const ICON = {
  cross: svg('0 0 20 20', '<path d="M7 1h6v6h6v6h-6v6H7v-6H1V7h6z"/>'),
  play: svg('0 0 20 20', '<path d="M4 2l14 8-14 8z"/>'),
  lock: svg('0 0 18 20', '<path fill-rule="evenodd" d="M4 9V6a5 5 0 0 1 10 0v3h2v11H2V9zm2.5 0h5V6a2.5 2.5 0 0 0-5 0z"/>', 'lock'),
  grenade: svg('0 0 19 20', '<path d="M7 1h5v2.5h3.5V6h-2.6A6.2 6.2 0 1 1 6.6 6H7z"/>'),
  infinity: svg('0 0 34 20', '<path fill="none" stroke="currentColor" stroke-width="3.2" d="M17 10c-2.6-3.6-4.9-5.5-7.8-5.5a5.5 5.5 0 0 0 0 11c2.9 0 5.2-1.9 7.8-5.5zm0 0c2.6 3.6 4.9 5.5 7.8 5.5a5.5 5.5 0 0 0 0-11c-2.9 0-5.2 1.9-7.8 5.5z"/>'),
  ammo: svg('0 0 20 20', '<path d="M10 1c2.6 1.7 4 4.1 4 7.2V10H6V8.2C6 5.1 7.4 2.7 10 1zM6 11.5h8V19H6z"/>'),
  crate: svg('0 0 20 20', '<path fill-rule="evenodd" d="M2 4h16v12H2zm2 2v8h12V6zm5 0h2v8H9z"/>'),
  double: svg('0 0 20 20', '<path d="M10 2l7 7h-4.5L10 6.5 7.5 9H3zm0 8l7 7h-4.5L10 14.5 7.5 17H3z"/>'),
  pistol: svg('0 0 54 24', '<path d="M10 3h33v2h2v5h-3v2H27c-.6 2.6-2 4-4.5 4H21l1.5 6h-9L10.5 12H10z"/>', 'gun'),
  shotgun: svg('0 0 54 24', '<path d="M1 10l9-2h14V7h28v2h-6v2h6v2H30v1.5h-9V13h-5l-4 1.5L3 17H1z"/>', 'gun'),
  rifle: svg('0 0 54 24', '<path d="M1 8h9v1h8V6h3v2h17V6.5h2V8h4v1.5h9v2h-9V13h-9l1 1.5-2 6.5h-4.5l1-6.5-1-1.5h-5l-1 5h-4l.5-5H10l-4 2H1z"/>', 'gun'),
  // The later three in the same flat profile and line weight as the first three (2-5 units, muzzle right).
  // Compact: wire stock, round receiver, vented barrel jacket, long magazine raked forward.
  smg: svg('0 0 54 24', '<path d="M5 7.4h2v7.8H5zM7 8.3h10v1.2H7zM7 13h11v1.2H7zM16 7h18v5H16zM17.4 5.3h2.2V7h-2.2zM18 12h14v1.6H18z'
    + 'M34 7.6h10v3.8H34zM35.8 8.8v1.4h1.5V8.8zM38.5 8.8v1.4H40V8.8zM41.2 8.8v1.4h1.5V8.8zM44 8.7h4.6v2.2H44zM42 5.9h1.4v1.7H42z'
    + 'M19.5 13.4h4l-1.5 7.8h-4.2zM26.4 13.4h3.7l1.3 9.2h-3.7zM23.5 13.4h2.9v2.4h-2.9z"/>', 'gun'),
  // Long: cheek rest on the stock, big scope on two mounts, bolt knob, long barrel with a brake.
  sniper: svg('0 0 54 24', '<path d="M1 8.2h3l10.5 2.1v3.5H11.2l-2 5.6H5.6l1.7-5.1L1 16.3zM5.2 6.8h7.4l.6 3.2H5.2zM14.4 9.8h12.2v3.6H14.4z'
    + 'M26.4 10.4h12.4v2.8H26.4zM26 10.8h23.4v1.5H26zM49.2 10.1h3.6v2.9h-3.6zM14.2 5.3h3.4v3.6h-3.4zM17.6 6.1h16.2v2H17.6z'
    + 'M33.6 4.9h4.6v4.3h-4.6zM20 8h1.6v1.9H20zM29 8h1.6v1.9H29zM24.4 4.5h2.2v1.7h-2.2zM16.2 13.3h1.4v1.4h-1.4z'
    + 'M15.4 15.3a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0zM23.6 13.3h3.4v2.8h-3.4zM19.4 13.3h3v2.2h-3z"/>', 'gun'),
  // Revolving: fat barrel, fluted drum, ladder sight standing on the strap, pistol grip, short stock.
  launcher: svg('0 0 54 24', '<path d="M1 9.6l8-1.6h4v4.8h-3l-7 3.4H1zM12 8h7.4v6H12zM19 6.9h10.2v9.4H19zM20.2 9.4v1h7.8v-1zM20.2 12.8v1h7.8v-1z'
    + 'M18.2 5.6h12v1.6h-12zM22.4 1.6h1.2v4h-1.2zM25.6 1.6h1.2v4h-1.2zM22.4 1.6h4.4v.9h-4.4zM22.4 3.4h4.4v.8h-4.4z'
    + 'M29 7.1h19.6v5.4H29zM32.6 8.2v3.2h.9V8.2zM35.2 8.2v3.2h.9V8.2zM37.8 8.2v3.2h.9V8.2zM40.4 8.2v3.2h.9V8.2z'
    + 'M48.4 6.4h3.2v6.8h-3.2zM45.6 4.9h1.2v2.3h-1.2zM14.6 14h3.8l-1.4 6.9h-3.8zM18.4 14h2.6v2.3h-2.6z"/>', 'gun'),
};

/**
 * Duplex reticle of the sniper rifle's scope, in units of the scope's radius (100). Posts stop 36 short of
 * the centre; the fine lines carry a tick every 8 (a rough range scale); halos are drawn first, under the
 * lines (index.html styles them).
 */
const SCOPE_TICKS = [-32, -24, -16, -8, 8, 16, 24, 32].map((d) => `M${d} -2.2v4.4M-2.2 ${d}h4.4`).join('');
const SCOPE_LINES = 'M-100 0H-36M36 0H100M0 36V100M0 -100V-36';
const SCOPE_FINE = `M-36 0H36M0 -36V36${SCOPE_TICKS}`;
const SCOPE_RETICLE = '<svg viewBox="-100 -100 200 200" aria-hidden="true" focusable="false">' +
  `<path class="halo" d="${SCOPE_LINES}${SCOPE_FINE}"/><path class="post" d="${SCOPE_LINES}"/>` +
  `<path class="fine" d="${SCOPE_FINE}"/><circle class="glow" r="2.4"/><circle class="lit" r="1"/></svg>`;

/** Toast icon for each pickup kind. */
const PICKUP_ICON = {
  ammo: ICON.ammo, health: ICON.cross, grenade: ICON.grenade, double: ICON.double, infinite: ICON.infinity, crate: ICON.crate,
};

/** How each zombie type is drawn on the radar (radius in px on a 132 px radar). */
const BLIPS = {
  walker: { shape: 'dot', r: 2.2, hazard: false },
  runner: { shape: 'tri', r: 3.5, hazard: false },
  spitter: { shape: 'ring', r: 2.9, hazard: false },
  exploder: { shape: 'dot', r: 2.7, hazard: true },
  brute: { shape: 'square', r: 3.3, hazard: false },
  // The journey's own three.
  mole: { shape: 'ring', r: 3.6, hazard: false },
  gong: { shape: 'dot', r: 2.6, hazard: false, lamp: true },
  snuffer: { shape: 'tri', r: 3, hazard: false },
};

// ---------------------------------------------------------------------------------------------------
// One-shot motion. Keyframes are data; under prefers-reduced-motion the transforms are dropped and only
// the opacity change remains.
// ---------------------------------------------------------------------------------------------------

const MOTION = {
  hit: { ms: 190, easing: 'ease-out', frames: [
    { opacity: 1, transform: 'scale(1.4)' }, { opacity: 1, transform: 'scale(1)', offset: 0.4 }, { opacity: 0, transform: 'scale(1)' }] },
  kill: { ms: 420, easing: 'ease-out', frames: [
    { opacity: 1, transform: 'scale(2)' }, { opacity: 1, transform: 'scale(1.2)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.45)' }] },
  head: { ms: 420, easing: 'ease-out', frames: [
    { opacity: 1, transform: 'scale(.45)' }, { opacity: 1, transform: 'scale(1)', offset: 0.35 }, { opacity: 0, transform: 'scale(1.3)' }] },
  hurt: { ms: 420, easing: 'ease-out', frames: [{ opacity: HURT_FLASH_MAX }, { opacity: 0 }] },
  heal: { ms: 650, easing: 'ease-out', frames: [{ opacity: 0.85 }, { opacity: 0 }] },
  arc: { ms: ARC_MS, easing: 'linear', frames: [
    { opacity: 0 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }] },
  banner: { ms: 3200, easing: 'linear', frames: [
    { opacity: 0, transform: 'translateY(.7rem) scale(1.08)' }, { opacity: 1, transform: 'translateY(0) scale(1)', offset: 0.09 },
    { opacity: 1, transform: 'translateY(0) scale(1)', offset: 0.84 }, { opacity: 0, transform: 'translateY(-.4rem) scale(1)' }] },
  count: { ms: 950, easing: 'ease-out', frames: [
    { opacity: 0, transform: 'scale(1.8)' }, { opacity: 1, transform: 'scale(1)', offset: 0.25 },
    { opacity: 1, transform: 'scale(1)', offset: 0.7 }, { opacity: 0, transform: 'scale(.9)' }] },
  toast: { ms: 2800, easing: 'linear', frames: [
    { opacity: 0, transform: 'translateY(-.5rem)' }, { opacity: 1, transform: 'translateY(0)', offset: 0.07 },
    { opacity: 1, transform: 'translateY(0)', offset: 0.86 }, { opacity: 0, transform: 'translateY(0)' }] },
  pop: { ms: 1300, easing: 'linear', frames: [
    { opacity: 0, transform: 'translateX(1rem)' }, { opacity: 1, transform: 'translateX(0)', offset: 0.12 },
    { opacity: 1, transform: 'translateX(0)', offset: 0.72 }, { opacity: 0, transform: 'translateX(0)' }] },
  unlock: { ms: 4600, easing: 'linear', frames: [
    { opacity: 0, transform: 'translateX(2rem)' }, { opacity: 1, transform: 'translateX(0)', offset: 0.06 },
    { opacity: 1, transform: 'translateX(0)', offset: 0.9 }, { opacity: 0, transform: 'translateX(0)' }] },
  bossWarn: { ms: BOSS_WARN_MS, easing: 'linear', frames: [
    { opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: BOSS_WARN_FADE_AT }, { opacity: 0 }] },
  bump: { ms: 220, easing: 'ease-out', frames: [{ transform: 'scale(1.14)' }, { transform: 'scale(1)' }] },
  comboBump: { ms: 260, easing: 'ease-out', frames: [{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }] },
  // A stroke of the Gong-Beater's gong (a campaign run): the arc stands and fades within the time to the next.
  toll: { ms: 1100, easing: 'linear', frames: [
    { opacity: 0.35 }, { opacity: 1, offset: 0.06 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }] },
  dry: { ms: 240, easing: 'linear', frames: [
    { transform: 'translateX(0)' }, { transform: 'translateX(-.3rem)', offset: 0.25 },
    { transform: 'translateX(.25rem)', offset: 0.6 }, { transform: 'translateX(0)' }] },
};

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function withoutTransform(frame) {
  const copy = { ...frame };
  delete copy.transform;
  return copy;
}

/**
 * Create a persistent, idle animation on `node`. replay() restarts it from the first frame.
 * Returns null where the Web Animations API is missing (the feedback is then simply not shown).
 */
function oneShot(node, motion, calm) {
  if (!node || typeof node.animate !== 'function') return null;
  const anim = node.animate(calm ? motion.frames.map(withoutTransform) : motion.frames,
    { duration: motion.ms, easing: motion.easing, fill: 'none' });
  anim.cancel();
  return anim;
}

function replay(anim) {
  if (!anim) return;
  anim.cancel();
  anim.play();
}

function halt(anim) {
  if (anim) anim.cancel();
}

// ---------------------------------------------------------------------------------------------------
// Cache cells: remember what a node last showed so identical writes are skipped.
// ---------------------------------------------------------------------------------------------------

function textCell(node) { return { el: node, v: null }; }
function setText(cell, value) {
  if (cell.v !== value) { cell.v = value; cell.el.textContent = value; }
}

/**
 * A node that shows one entry of the string table, remembered by its key: the table is asked only when the
 * key changes. The node names the key as well, so localize() words it again after a change of language.
 */
function keyCell(node) { return { el: node, v: node.dataset.i18n || '' }; }
function setKey(cell, key) {
  if (cell.v === key) return;
  cell.v = key;
  if (key) {
    cell.el.dataset.i18n = key;
    cell.el.textContent = t(key);
  } else {
    cell.el.removeAttribute('data-i18n');
    cell.el.textContent = '';
  }
}

/**
 * Set a line that has elements of its own in it (a number in its own lettering, a counter that is updated
 * apart from the words). `template` is the line's wording with a {name} where each element stands, in the
 * order of the language, and `parts` holds the elements by those names. The words become text nodes around
 * the elements, which are moved and never rebuilt: whatever points at them still does. Where the words join two
 * things with " · " the separator stands there (PHRASE_SEP below), so that no dot ends a line the words wrap at.
 */
function setFramed(node, template, parts, asReleased) {
  node.textContent = '';
  let at = 0;
  SLOT.lastIndex = 0;
  for (let m = SLOT.exec(template); m; m = SLOT.exec(template)) {
    if (m.index > at) addWords(node, template.slice(at, m.index), asReleased);
    if (parts[m[1]]) node.appendChild(parts[m[1]]);
    at = SLOT.lastIndex;
  }
  if (at < template.length) addWords(node, template.slice(at), asReleased);
}
/** `asReleased`: a line of the wave game that is set as the released game sets it, the words as they are (see setDotted). */
function addWords(node, words, asReleased) {
  if (asReleased) { node.appendChild(document.createTextNode(words)); return; }
  const pieces = words.split(PHRASE_JOIN);
  for (let i = 0; i < pieces.length; i++) {
    if (i > 0) node.insertAdjacentHTML('beforeend', PHRASE_SEP);
    if (pieces[i]) node.appendChild(document.createTextNode(pieces[i]));
  }
}

/** A number for such a line, in the numerals' face. */
function numberNode(value) {
  const node = document.createElement('b');
  node.className = 'num';
  node.textContent = value;
  return node;
}

/**
 * Set a line whose parts are joined by " · ". Each part goes into a span of its own (the style sheet keeps a span
 * on one line), and between two parts stands a separator, PHRASE_SEP: one space, with the dot drawn behind it by
 * the style sheet (.sep in index.html). Where the line has to wrap it wraps at that space, and a space at the end
 * of a line takes no room and shows nothing: no dot is left hanging at a line's end or stands at the start of the
 * next (owner's decision E-9). The dot's own character stays in the separator, not displayed, so the line's text
 * is the string table's for whoever reads the page and not the screen.
 */
const PHRASE_DOT = PHRASE_JOIN.trim();
const PHRASE_SEP = `<span class="sep"> <i>${PHRASE_DOT}</i> </span>`;
function setPhrases(node, line) {
  if (line.indexOf(PHRASE_JOIN) < 0) { node.textContent = line; return; }
  const parts = line.split(PHRASE_JOIN);
  node.textContent = '';
  for (let i = 0; i < parts.length; i++) {
    if (i > 0) node.insertAdjacentHTML('beforeend', PHRASE_SEP);
    const span = document.createElement('span');
    span.textContent = parts[i];
    node.appendChild(span);
  }
}

/**
 * A line of the wave game in play (its toasts: a supply crate's, a power-up's), set as the released game sets
 * it: each part in a span of its own together with the dot that ends it, and a space between two spans, so that
 * the line breaks after a dot. The separator of setPhrases is a little narrower than " · " and breaks elsewhere:
 * with it a wave run's toast was up to 5 px narrower than the released game's and wrapped differently. What
 * the wave game shows in play is as released; the journey's lines are set by setPhrases.
 */
function setDotted(node, line) {
  if (line.indexOf(PHRASE_JOIN) < 0) { node.textContent = line; return; }
  const parts = line.split(PHRASE_JOIN);
  node.textContent = '';
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    const span = document.createElement('span');
    span.textContent = last ? parts[i] : `${parts[i]} ${PHRASE_DOT}`;
    node.appendChild(span);
    if (!last) node.appendChild(document.createTextNode(' '));
  }
}

/**
 * The same for a line of a screen that stays in the page from one run to the next: its spans stand in the
 * markup from the start (three parts with the two separators between them) and are filled, never made or
 * removed, so that the page has the same elements whatever a run did. A part the line does not have leaves its
 * span empty, and the style sheet leaves an empty span out; the separator before it is hidden and holds no dot.
 * A line with more parts than spans keeps the rest in the last.
 */
const PHRASE_SEP_OFF = '<span class="sep" hidden> <i></i> </span>';
const PHRASE_SPANS = `<span></span>${PHRASE_SEP_OFF}<span></span>${PHRASE_SEP_OFF}<span></span>`;
function fillPhrases(node, line) {
  const spans = node.children;                   // part, separator, part, separator, part
  const parts = line ? line.split(PHRASE_JOIN) : [];
  const most = (spans.length + 1) >> 1;
  for (let i = 0; i < most; i++) {
    let text = '';
    if (i < parts.length) text = i === most - 1 ? parts.slice(i).join(PHRASE_JOIN) : parts[i];
    const span = spans[i * 2];
    if (span.textContent !== text) span.textContent = text;
    if (i === 0) continue;
    const sep = spans[i * 2 - 1];
    const dot = text === '' ? '' : PHRASE_DOT;
    sep.hidden = text === '';
    if (sep.firstElementChild.textContent !== dot) sep.firstElementChild.textContent = dot;
  }
}

function flagCell(node, className) { return { el: node, name: className, v: false }; }
function setFlag(cell, on) {
  const next = !!on;
  if (cell.v !== next) { cell.v = next; cell.el.classList.toggle(cell.name, next); }
}

function scaleCell(node) { return { el: node, v: -1 }; }
/** Horizontal fill 0..1 (NaN and out-of-range values are clamped). */
function setScale(cell, fraction) {
  const f = fraction > 0 ? (fraction < 1 ? fraction : 1) : 0;
  const q = Math.round(f * SCALE_STEPS);
  if (cell.v !== q) { cell.v = q; cell.el.style.transform = `scaleX(${q / SCALE_STEPS})`; }
}

// ---------------------------------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------------------------------

/** 12450 → "12,450" */
function formatInt(n) {
  const s = String(n > 0 ? Math.round(n) : 0);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += ',';
    out += s[i];
  }
  return out;
}

/** 402.3 → "06:42" */
function formatTime(seconds) {
  const total = seconds > 0 ? Math.floor(seconds) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

function parseHex(value) {
  const m = /^#?([0-9a-f]{6})$/i.exec((value || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(c, alpha) { return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`; }

function mixRgb(a, b, t) {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

/**
 * Resolve a CSS colour expression (it may use var(), color-mix(), oklch()) into a string the 2D canvas
 * accepts, or return `fallback` when the browser cannot resolve or paint it.
 */
function resolveColor(expression, fallback) {
  try {
    const probe = document.createElement('i');
    probe.style.color = expression;
    document.body.appendChild(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    const g = document.createElement('canvas').getContext('2d');
    g.fillStyle = '#010203';
    g.fillStyle = resolved;
    return g.fillStyle === '#010203' ? fallback : resolved;
  } catch {
    return fallback;
  }
}

/** Radar colours, taken from the page's colour tokens so the canvas follows the stylesheet. */
function readPalette() {
  let css = null;
  try { css = getComputedStyle(document.documentElement); } catch { css = null; }
  const token = (name, fallback) => (css && parseHex(css.getPropertyValue(name))) || parseHex(fallback);
  const night = token('--night', '#0a0e12');
  const slate = token('--slate', '#1b2730');
  const bone = token('--bone', '#ece4d0');
  const blood = token('--blood', '#a9241b');
  const sodium = token('--sodium', '#f1a43a');
  return {
    dial: rgba(slate, 0.66),
    cone: rgba(bone, 0.09),
    ring: rgba(bone, 0.2),
    wall: rgba(bone, 0.5),
    outline: rgba(night, 0.85),
    self: rgba(bone, 1),
    zombie: resolveColor('var(--blood-hot)', rgba(mixRgb(blood, sodium, 0.3), 1)),
    boss: rgba(blood, 1),
    hazard: rgba(sodium, 1),
    pickup: rgba(bone, 0.95),
    lamp: rgba(token('--gong', '#ffec6e'), 1),
  };
}

// ---------------------------------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------------------------------

// The cards and hints below are lists of entries of the string table. A key cap is the letter printed on the
// key, or, for a key or button that is named in words, the table's entry for it ('hud.key.…').
// Two entries to a line. The entries with several key caps share the first column and are kept no wider
// than the WASD one, so the card stays narrow: its width is taken from the menu column beside it.
const KEYBOARD_MANUAL = [
  ['hud.action.move', ['W', 'A', 'S', 'D']], ['hud.action.look', ['hud.key.mouse']],
  ['hud.action.fire', ['hud.key.lmb']], ['hud.action.aim', ['hud.key.rmb']],
  ['hud.action.weapons', ['1-6', 'Q', 'hud.key.wheel']], ['hud.action.reload', ['R']],
  ['hud.action.sprint', ['Shift']], ['hud.action.jump', ['hud.key.space']],
  ['hud.action.pause', ['Esc', 'P']], ['common.grenade', ['G']],
];
const TOUCH_MANUAL = [
  ['hud.touch.left', 'hud.touch.leftDoes'],
  ['hud.touch.right', 'hud.touch.rightDoes'],
  ['hud.touch.fire', 'hud.touch.fireDoes'],
  ['hud.touch.auto', 'hud.touch.autoDoes'],
];
// The two controls the second game adds, as the card's last entries (class keys-road): the title shows them,
// and so does the pause screen of a campaign run; the wave game's pause screen keeps the card it was released
// with (the style sheet leaves them out there).
const KEYBOARD_MANUAL_ROAD = [['campaign.card.use', ['E']], ['campaign.card.med', ['F']]];
const TOUCH_MANUAL_ROAD = [['campaign.card.touch', 'campaign.card.touchDoes']];
// An entry marked 'more' is one the smallest windows leave out: they have room for the first steps only.
const KEYBOARD_COACH = [
  ['WASD', 'hud.action.move'], ['Shift', 'hud.action.sprint', 'more'], ['hud.key.mouse', 'hud.action.look'], ['hud.key.lmb', 'hud.action.fire'],
  ['hud.key.rmb', 'hud.action.aim', 'more'], ['R', 'hud.action.reload', 'more'], ['G', 'common.grenade', 'more'],
];
const TOUCH_COACH = [['hud.coach.stick', 'hud.action.move'], ['hud.coach.swipe', 'hud.action.look'], ['hud.coach.fire', 'hud.action.shoot']];
// Where the mouse cannot be locked (src/input.js, mode 'fallback') the cursor turns the view only as far as the
// frame reaches; resting it at an edge keeps turning. The card and the first-run hint say so in that mode
// (the hint in an entry of its own, which narrow windows leave out as well).
const FREE_LOOK_NOTE = 'hud.look.note';
const FREE_LOOK_COACH = ['hud.look.coachWhere', 'hud.look.coachDoes'];
const MANUAL_LOOK_ENTRY = 1;              // index of the look entry in KEYBOARD_MANUAL: the note belongs to it
const COACH_LOOK_ENTRY = 2;               // ... and in KEYBOARD_COACH: the extra entry follows it

const TIP_KEYS_KEYBOARD = ['', 'hud.tip.low', 'hud.tip.empty', 'hud.tip.out', 'hud.tip.reloading'];
const TIP_KEYS_TOUCH = ['', 'hud.tip.touchLow', 'hud.tip.touchEmpty', 'hud.tip.touchOut', 'hud.tip.reloading'];
const TIP_TONE = ['', 'warn', 'bad', 'bad', ''];

const isTableKey = (cap) => cap.startsWith('hud.');

/** The card's markup names its entries; localize() fills them in. */
function manualMarkup(isTouch) {
  if (isTouch) {
    return TOUCH_MANUAL.map(([where, what]) => `<div><dt data-i18n="${where}"></dt><dd data-i18n="${what}"></dd></div>`).join('') +
      TOUCH_MANUAL_ROAD.map(([where, what]) => `<div class="keys-road"><dt data-i18n="${where}"></dt><dd data-i18n="${what}"></dd></div>`).join('');
  }
  const cap = (k) => (isTableKey(k) ? `<kbd data-i18n="${k}"></kbd>` : `<kbd>${k}</kbd>`);
  return KEYBOARD_MANUAL.map(([what, keys], i) =>
    `<div><dt>${keys.map(cap).join('')}</dt><dd data-i18n="${what}"></dd>${
      i === MANUAL_LOOK_ENTRY ? `<dd class="keys-note" id="manual-look" hidden data-i18n="${FREE_LOOK_NOTE}"></dd>` : ''}</div>`).join('') +
    KEYBOARD_MANUAL_ROAD.map(([what, keys]) => `<div class="keys-road"><dt>${keys.map(cap).join('')}</dt><dd data-i18n="${what}"></dd></div>`).join('');
}

/** The hint is rebuilt whole, in the language in use, whenever its entries or that language change. */
function coachMarkup(isTouch, freeLook) {
  let out = '';
  const list = isTouch ? TOUCH_COACH : KEYBOARD_COACH;
  for (let i = 0; i < list.length; i++) {
    const cap = list[i][0];
    out += `<span${list[i][2] ? ' class="coach-more"' : ''}><em>${isTableKey(cap) ? t(cap) : cap}</em>${t(list[i][1])}</span>`;
    if (freeLook && !isTouch && i === COACH_LOOK_ENTRY) {
      out += `<span class="coach-more coach-free"><em>${t(FREE_LOOK_COACH[0])}</em>${t(FREE_LOOK_COACH[1])}</span>`;
    }
  }
  return out;
}

/** One option per language, each under its own name and marked as text of that language. */
function languageMarkup() {
  return LANGUAGES.map((lang) =>
    `<input type="radio" name="set-language" id="set-language-${lang}" value="${lang}">` +
    `<label for="set-language-${lang}" lang="${HTML_LANG[lang]}">${LANGUAGE_NAMES[lang]}</label>`).join('');
}

function slotsMarkup(config) {
  return config.weaponOrder.map((id, i) =>
    `<div class="slot"><b class="num slot-key">${i + 1}</b>${ICON[id] || ICON.pistol}${ICON.lock}</div>`).join('');
}

function repeat(html, count) {
  let out = '';
  for (let i = 0; i < count; i++) out += html;
  return out;
}

function hudMarkup(config, isTouch) {
  const boss = config.zombies.boss;
  const notches = (boss.summon ? boss.summon.atHealthFractions : [])
    .map((f) => `<i class="notch" style="left:${(f * 100).toFixed(1)}%"></i>`).join('');
  // A tapered crescent at the top of a square; the square is rotated toward the damage source.
  const arc = '<div class="arc"><svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">' +
    '<path d="M45.5 22.2A95 95 0 0 1 154.5 22.2A150 150 0 0 0 45.5 22.2z"/></svg></div>';
  return `
<div class="fx" aria-hidden="true">
  <div class="fx-scope" id="hud-scope">${SCOPE_RETICLE}</div>
  <div class="fx-vignette" id="hud-vignette"><i></i></div>
  <div class="fx-hurt" id="hud-hurt"></div>
  <div class="fx-dying"></div>
  ${repeat(arc, ARC_COUNT)}
</div>
<div class="hud" id="hud" aria-hidden="true">
  <canvas class="radar" id="hud-radar"></canvas>
  <div class="wave" id="hud-wave">
    <div class="wave-plate">
      <span class="wave-no"><b class="num" id="hud-wave-no">1</b></span>
      <span class="wave-prep" data-i18n="hud.wave.prep"></span>
      <span class="wave-tag" data-i18n="common.zombie.boss"></span>
      <i class="wave-sep"></i>
      <span class="wave-left"><span id="hud-wave-label" data-i18n="hud.wave.left"></span><b class="num" id="hud-wave-left">0</b><span id="hud-wave-unit"></span></span>
    </div>
    <div class="wave-track"><i id="hud-wave-bar"></i></div>
  </div>
  <div class="boss" id="hud-boss">
    <div class="boss-head">
      <span class="boss-name" data-i18n="common.zombie.boss"></span>
      <span class="boss-warn" id="hud-boss-warn"></span>
      <span class="num boss-pct"><span id="hud-boss-pct">100</span>%</span>
    </div>
    <div class="bar boss-bar"><i class="bar-ghost" id="hud-boss-ghost"></i><i class="bar-fill" id="hud-boss-fill"></i>${notches}</div>
  </div>
  <div class="announce">
    <div class="banner" id="hud-banner">
      <div class="banner-main"><span id="hud-banner-text"></span><b class="num" id="hud-banner-bonus"></b></div>
      <div class="banner-sub" id="hud-banner-sub"></div>
    </div>
    <div class="count" id="hud-count">
      <span class="count-label" id="hud-count-label"></span>
      <b class="num count-num" id="hud-count-num"></b>
    </div>
  </div>
  <div class="toasts" id="hud-toasts"></div>
  <div class="scorebox">
    <div class="score"><span class="score-label" data-i18n="hud.score"></span><b class="num score-num" id="hud-score">0</b></div>
    <div class="combo" id="hud-combo">
      <span class="combo-count"><b class="num" id="hud-combo-count">0</b></span>
      <b class="num combo-mult" id="hud-combo-mult">×1.0</b>
      <span class="combo-track"><i id="hud-combo-bar"></i></span>
    </div>
    <div class="pops" id="hud-pops"></div>
  </div>
  <div class="vitals" id="hud-vitals">
    <div class="hp-read"><span class="hp-icon">${ICON.cross}</span><b class="num hp-num" id="hud-hp">100</b></div>
    <div class="bar hp-bar"><i class="bar-ghost" id="hud-hp-ghost"></i><i class="bar-fill hp-fill" id="hud-hp-fill"></i><i class="hp-heal" id="hud-hp-heal"></i></div>
    <div class="bar st-bar"><i class="bar-fill" id="hud-st-fill"></i></div>
  </div>
  <div class="unlock" id="hud-unlock">
    <span id="hud-unlock-icon"></span>
    <span><span class="unlock-label" data-i18n="hud.unlock"></span><span class="unlock-name" id="hud-unlock-name"></span></span>
  </div>
  <div class="arsenal">
    <div class="powerups">
      <div class="chip" id="hud-chip-double">${ICON.double}<span data-i18n="hud.chip.double"></span><b class="num" id="hud-chip-double-s">0</b><i class="chip-bar" id="hud-chip-double-bar"></i></div>
      <div class="chip" id="hud-chip-infinite">${ICON.infinity}<span data-i18n="hud.chip.infinite"></span><b class="num" id="hud-chip-infinite-s">0</b><i class="chip-bar" id="hud-chip-infinite-bar"></i></div>
    </div>
    <div class="slots" id="hud-slots">${slotsMarkup(config)}</div>
    <div class="ammo" id="hud-ammo">
      <div class="ammo-head">
        <span class="ammo-name" id="hud-weapon"></span>
        <span class="nades" id="hud-nades">${ICON.grenade}${repeat('<i class="nade"></i>', config.grenade.max)}</span>
      </div>
      <div class="ammo-read" id="hud-ammo-read">
        <b class="num ammo-mag" id="hud-mag">0</b>
        <span class="ammo-res"><i>/</i><b class="num" id="hud-res">0</b>${ICON.infinity}</span>
      </div>
      <div class="ammo-pips" id="hud-pips"><i></i></div>
      <div class="ammo-reload"><i id="hud-reload-bar"></i></div>
    </div>
  </div>
  <div class="reticle">
    <div class="xhair" id="hud-xhair"><i class="t"></i><i class="r"></i><i class="b"></i><i class="l"></i><i class="dot"></i></div>
    <div class="hit" id="hud-hit"><i></i><i></i><i></i><i></i></div>
    <div class="hit-head" id="hud-hit-head"><i></i></div>
  </div>
  <div class="tip" id="hud-tip"><span id="hud-tip-text"></span><i id="hud-tip-bar"></i></div>
  <div class="coach" id="hud-coach"></div>
</div>`;
}

// ---------------------------------------------------------------------------------------------------
// The play HUD of a campaign run: markup. It is not part of hudMarkup(): a page that never starts a
// campaign run never holds these nodes, and one that has left such a run holds them no longer
// (createHud builds them when a run needs them and freshPlay() takes them out again), so the wave
// game's HUD is, element for element, the one that was released.
// ---------------------------------------------------------------------------------------------------

const CG_STRIP = 64;                      // ... and the strip of film by a sixty-fourth of its length
const CG_RING_STEPS = 100;                // a ring is drawn again when its fill has moved by a hundredth of a turn
const CG_ARROW_STEP = 3;                  // degrees between two positions of the objective's arrow
const CG_ARC_STEP = 2;                    // ... and of the tide's arc
const CG_BREAK_TIME = 0.35;               // seconds a ring that broke stays up while it empties
// The parts of a touch screen that the thumbs rest on: no mark is drawn in them (underThumb). The numbers are
// measured on the touch layer with every button up (tools/hudfit.mjs holds the same and checks at every size
// that the stick and each button stand inside them).
// A screen wider than tall: the stick's part is the left 30% of the lower half, the buttons' the right 28% from
// 31% of the height down (the scope button, the highest, begins at 124.5 of 390 px and 123 of 375 px).
// An upright screen (owner's decision E-10): the buttons' part begins where the buttons begin there, at half
// the height (360.5 of 720 px, 465 of 844 px), and the foot of the screen is the thumbs' from side to side: the
// stick reaches to 45% of the width and the lower buttons stand between it and the right column (they begin at
// 533.5 of 720 px and 647.5 of 844 px).
const CG_STICK = { right: 0.3, top: 0.5 };
const CG_BUTTONS = { left: 0.72, top: 0.31, wide: 187, high: 252 };    // ... and on its side no less than so many px from the right and up from the foot: on the smallest phone the buttons take more than those shares
const CG_BUTTONS_UP = { left: 0.72, top: 0.5 };
const CG_FOOT_UP = 0.73;

// A coach line of a run (src/campaign/coach.js names the line; these are its words). The touch page names its
// own button where the sentence names a key.
const CG_COACH = {
  take: ['campaign.coach.take'],
  box: ['campaign.coach.box', 'campaign.coach.touchBox'],
  cap: ['campaign.coach.cap'],
  sleeper: ['campaign.coach.sleeper'],
  saved: ['campaign.coach.saved'],
  gate: ['campaign.coach.gate'],
  speaker: ['campaign.coach.speaker'],
  // The lines of a run with companions (owner's decision I-5).
  lift: ['campaign.coach.lift', 'campaign.coach.touchLift'],
  down: ['campaign.coach.down'],
  rejoin: ['campaign.coach.rejoin'],
  // The journey's own infected, one line each.
  mole: ['campaign.coach.mole'],
  gong: ['campaign.coach.gong'],
  lamps: ['campaign.coach.lamps'],
  // The bus.
  bus: ['campaign.coach.bus'],
  board: ['campaign.coach.board'],
  // Before the sheet.
  film: ['campaign.coach.film'],
  backs: ['campaign.coach.backs'],
  tell: ['campaign.coach.tell'],
  gen: ['campaign.coach.gen'],
  reel: ['campaign.coach.reel'],
};
// A line that reads otherwise in a run with companions: there a medicine box can be given, and it is not what
// gets the player up (a companion is). A run of one keeps the prologue's sentence.
const CG_COACH_SQUAD = {
  box: ['campaign.coach.squadBox', 'campaign.coach.squadTouchBox'],
};

/**
 * The key of a coach line's sentence: `line` as src/campaign/coach.js names it, on a touch page or not, in a
 * run with companions (`squad`) or a run of one. '' for a line nobody has. Exported for the tests and the tools.
 */
export function coachKey(line, touch, squad) {
  const keys = (squad && CG_COACH_SQUAD[line]) || CG_COACH[line];
  return keys ? keys[touch && keys.length > 1 ? 1 : 0] : '';
}

/**
 * What a coach line's sentence is filled with: the line's own numbers, and for a line that names a companion
 * (`args.who`) their name in the language in use. Exported for the tests.
 */
export function coachParams(args) {
  if (!args || !args.who) return args || null;
  return { ...args, name: SQUAD_MARKS[args.who] ? t(`campaign.squad.name.${args.who}`) : '' };
}
/**
 * The fuse box the radar shows, or null: the one that is wanted (`snuffer`: snapshot().specials.snuffer,
 * null in a run without it) while the player at (x, z) is within `within` metres of it. Exported for the tests.
 */
export function boxOnRadar(snuffer, x, z, within) {
  const box = snuffer ? snuffer.box : null;
  return box && Math.hypot(box.x - x, box.z - z) <= within ? box : null;
}
// The hint at the foot of a run's first screen: the mode's own, one line with keys and one for the touch pad.
const CG_HINT = ['campaign.hint.keys', 'campaign.hint.touch'];
// What the ui:start of a retry carries beside `resume`: the failed screen's own mark (the failure was counted
// when the run ended), or the pause screen's `retry` (src/campaign/checkpoint.js counts it at the start).
const CG_AGAIN = 'again';
const CG_CHAPTER = 'c1';                  // the chapter a screen speaks of where the campaign names none (src/campaign/index.js, FIRST_CHAPTER)
/** The chapters the title's switch has a half for, in its order (src/campaign/index.js, CHAPTERS). Exported for the tests and the tools. */
export const PICK_CHAPTERS = ['c1', 'c2'];

const CG_ICON = {
  // A case with a cross cut out of it: the medicine box.
  box: svg('0 0 20 20', '<path fill-rule="evenodd" d="M7 2h6v3h5v13H2V5h5zm1.6 3h2.8V3.6H8.6zM8.8 8v2.3H6.5v2.4h2.3V15h2.4v-2.3h2.3v-2.4h-2.3V8z"/>'),
  // A horn and two bars of sound: the loudspeaker.
  horn: svg('0 0 20 20', '<path d="M2 7.5h3.5L11 3v14l-5.5-4.5H2zM13 6.5h1.8v7H13zM16.2 4.5H18v11h-1.8z"/>'),
  // A boot between two claws that come up out of the ground: somebody is held by the leg.
  // A fuel can with its spout and a drop cut out of it, and a reel of film with its five holes: what a hand carries before the sheet.
  can: svg('0 0 20 20', '<path fill-rule="evenodd" d="M1.5 7H4V2.5h8.5V7L16 2l2.7 1.9L15 9.2V19H1.5zM6 4.5V7h4.5V4.5zM8.2 9.2c1.8 2.3 2.7 3.7 2.7 5a2.7 2.7 0 0 1-5.4 0c0-1.3.9-2.7 2.7-5z"/>'),
  reel: svg('0 0 20 20', `<path fill-rule="evenodd" d="M10 1a9 9 0 1 0 0 18a9 9 0 1 0 0-18z${[[10, 5.4], [14.4, 8.6], [12.7, 13.7], [7.3, 13.7], [5.6, 8.6]].map(([x, y]) => `M${x} ${(y - 1.9).toFixed(1)}a1.9 1.9 0 1 0 0 3.8a1.9 1.9 0 1 0 0-3.8z`).join('')}"/>`),
  leg: svg('0 0 24 20', '<path d="M8 0h5v8.2l3.5 2c1 .6 1.6 1.4 1.6 2.6V15H8z"/>'
    + '<path d="M1.5 20C-.7 14.5.2 8 6.4 4.2 4.2 9 4.6 14 7.2 20z M17.2 20c3-3.6 3.7-8 2.3-13.2 4.4 3.2 5.4 8.2 3 13.2z"/>'),
};
const CG_ARROW = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 1.5l6.5 9h-4.1v8H7.6v-8H3.5z"/></svg>';

// ---- the companions on the screen (design 4.6, owner's decisions H-7, H-8, H-10) ----
// A companion is a shape in their colour: on their plate, on the radar, at the tip of their trouble arc, before
// their line in the notice lane and on their lamp of the result. The plate carries one character with it, in
// the page's language (owner's decision I-5): the character of the name on the Chinese page, 周 慧 石, and the
// initial on the English one, Z H S. The string tables decide it ('campaign.squad.mark.<id>', markOf below),
// and nothing else on the screen shows it: the radar, the arcs, the lane and the lamps carry the shape alone.
// It is kept from a screen reader, which is told the name where a name matters. (A work badge, not a portrait:
// no face is drawn anywhere.) The colours are the style sheet's (--mate-zhou and so on, index.html), which
// test/hud-squad.test.js holds to CONFIG.campaign.squadLook.colours.
/** Exported for the tests and the tools: who has which shape, and the order of the plates. */
export const SQUAD_MARKS = {
  zhou: { shape: 'square' },
  hui: { shape: 'tri' },
  shitou: { shape: 'dot' },
};
export const SQUAD_ORDER = ['zhou', 'hui', 'shitou'];
/** Before a companion's id stands this, and the whole is the key of the character on their plate. */
export const SQUAD_MARK_KEY = 'campaign.squad.mark.';
/** The one character on the plate of companion `who`, in the language in use ('' for nobody). Exported for the tests and the tools. */
export function markOf(who) {
  return SQUAD_MARKS[who] ? t(SQUAD_MARK_KEY + who) : '';
}
const CG_YOU = 'you';                     // the player among the survivors (snapshot().squad[0].id): a diamond, in bone
// The shapes in a square of 12, and at the tip of a trouble arc: in its square of 200, over the band.
const CG_SHAPES = {
  square: '<rect x="2.2" y="2.2" width="7.6" height="7.6"/>',
  tri: '<path d="M6 1.3l5 8.8H1z"/>',
  dot: '<circle cx="6" cy="6" r="4.3"/>',
  diamond: '<path d="M6 .8l5.2 5.2L6 11.2.8 6z"/>',
};
const CG_TIPS = {
  square: '<rect x="94.2" y="26.2" width="11.6" height="11.6"/>',
  tri: '<path d="M100 25.7l7.2 12.6H92.8z"/>',
  dot: '<circle cx="100" cy="32" r="6.6"/>',
};
/** How far from the middle of its square a trouble arc's ink reaches, as a share of half the square: for the tools. */
export const TROUBLE_REACH = 0.78;
const CG_MATE = '\u0000mate';             // what the prompt's verb cell remembers while it names a companion
const CG_MATE_VERBS = { lift: 'campaign.squad.use.lift', give: 'campaign.squad.use.give', giving: 'campaign.squad.use.giving', kick: 'campaign.squad.use.kick' };

function shapeMarkup(who) {
  const mark = SQUAD_MARKS[who];
  return svg('0 0 12 12', CG_SHAPES[mark ? mark.shape : 'diamond'], `cg-shape cg-who-${mark ? who : CG_YOU}`);
}

/**
 * A trouble arc, drawn in the tide's square, which is turned towards a companion who is down: a short band
 * with the companion's shape over it, at the tip. It lies inside the tide's ink (wedges from 78 % of the
 * ring's radius, band from 92 %), at the inner edge of the damage crescents: 54 to 78 % (TROUBLE_REACH), so
 * that a tide from the same side and the arc are both read. The shape is turned back by as much as the arc
 * is turned (it stands upright wherever the arc points: a square on its corner would read as another shape).
 * (The tide's is a wide amber band with wedges under it, the damage arcs red crescents: this one is narrow,
 * in the companion's colour, and carries their shape.)
 */
function troubleArcMarkup(who) {
  const at = (r, deg) => {
    const a = deg * Math.PI / 180;
    return `${(100 + r * Math.sin(a)).toFixed(1)} ${(100 - r * Math.cos(a)).toFixed(1)}`;
  };
  const band = `M${at(58, -17)}A58 58 0 0 1 ${at(58, 17)}L${at(54, 17)}A54 54 0 0 0 ${at(54, -17)}z`;
  return `<div class="cg-arc cg-who-${who}" id="cg-arc-${who}"><svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">` +
    `<path d="${band}"/><g class="cg-arc-tip">${CG_TIPS[SQUAD_MARKS[who].shape]}</g></svg></div>`;
}

/**
 * What a companion's plate shows, from their entry in campaign.snapshot().squad, written into `out`:
 * state 'up' | 'hurt' (under `hurt` of their health) | 'held' (by the legs: the Mole) | 'down' | 'dead' | 'aboard'
 * (in the Route 13 bus: the plate says so in the bar's place); fill: the bar, 0 to 1 (health, or
 * while down what is left of the seconds on the ground); secs: those seconds as a whole number, -1 unless
 * down; box: a medicine box is carried. Exported for the tests.
 */
export function plateOf(mate, maxHealth, hurt, out = {}) {
  const unit = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
  out.box = false;
  out.secs = -1;
  if (mate.dead === true) { out.state = 'dead'; out.fill = 0; return out; }
  if (mate.aboard === true) { out.state = 'aboard'; out.fill = 0; return out; }
  out.box = mate.boxes > 0;
  if (mate.down === true) {
    const bar = mate.bar > 0 ? mate.bar : 0;
    const all = mate.barMax > 0 ? mate.barMax : bar;
    out.state = 'down';
    out.fill = all > 0 ? unit(bar / all) : 0;
    out.secs = Math.ceil(bar);
    return out;
  }
  out.fill = maxHealth > 0 ? unit(mate.health / maxHealth) : 0;
  out.state = mate.held === true ? 'held' : out.fill < hurt ? 'hurt' : 'up';
  return out;
}

/**
 * Who is on the way to lift the companion `id`: the first survivor of `squad` (snapshot().squad) on their feet
 * whose `coming` names them; '' when nobody is. Their shape stands on the plate of the one who is down, so
 * that a player sees they need not go themselves. Exported for the tests.
 */
export function helperOf(squad, id) {
  for (let i = 0; i < squad.length; i++) {
    const m = squad[i];
    if (m.coming === id && m.id !== id && m.dead !== true && m.down !== true) return m.id;
  }
  return '';
}

/** Clockwise angle (radians) from the facing direction `yaw` to a horizontal world offset. Exported for the tests. */
export function bearingOf(dx, dz, yaw) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  return Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
}

/**
 * Where a trouble arc stands: whole degrees clockwise from straight ahead, 0 to 359, in steps of `step`, to
 * the companion at (x, z) as a view at (px, pz) facing `yaw` sees them; null when they are closer than `near`
 * metres (there is no side to point to). Exported for the tests.
 */
export function troubleDeg(px, pz, yaw, x, z, step, near) {
  const dx = x - px;
  const dz = z - pz;
  if (dx * dx + dz * dz < near * near) return null;
  return (Math.round(bearingOf(dx, dz, yaw) * RAD2DEG / step) * step % 360 + 360) % 360;
}

/**
 * Does a hit on an infected light the player's hit marker? The marker answers the player's own fire (and
 * whatever else the released game counts as theirs: a blast); a companion's round (source 'squad',
 * src/campaign/squadguns.js) is not the player's and lights nothing. Exported for the tests.
 */
export function marksHit(e) {
  return !!e && e.source !== 'squad';
}

/**
 * The prompt on a companion in reach, worded: "扶起 老周" / "Lift Lao Zhou" for the verb 'lift',
 * "帮 老周 踢开地鼠" / "Free Lao Zhou" for 'kick' (one line on an upright phone, where a first-time line stands
 * right under it), "给 阿慧 用药" / "Medicine for A-Hui" for 'give' ('campaign:use' with kind 'mate' or 'kick');
 * and what the medicine's ring says while the box is held for them, 'giving': "给 阿慧 用药中" / "Treating A-Hui"
 * ('campaign:heal' start with `whom`).
 * '' for a verb or a name nobody has. Exported for the tests.
 */
export function promptOnMate(verb, who) {
  const key = CG_MATE_VERBS[verb];
  return key && SQUAD_MARKS[who] ? t(key, { name: t(`campaign.squad.name.${who}`) }) : '';
}

/** The names of companions by their ids, 'hui,shitou': "阿慧、石头" / "A-Hui, Shitou"; '' for none. Exported for the tests. */
export function namesOf(ids) {
  if (!ids) return '';
  return ids.split(',').map((id) => t(`campaign.squad.name.${id}`)).join(getLanguage() === 'en' ? ', ' : '、');
}

/**
 * What was carried out of the chapter before (`added` of the kit, src/campaign/checkpoint.js), in words, or '' for
 * nothing: guns by name, then grenades and medicine by number. Exported for the tests.
 */
export function giftOf(added) {
  const what = added.guns.map((id) => t(`common.weapon.${id}`));
  if (added.grenades > 0) what.push(t('campaign.toast.c2.grenades', { n: added.grenades }));
  if (added.boxes > 0) what.push(t('campaign.toast.c2.boxes', { n: added.boxes }));
  return what.join(getLanguage() === 'en' ? ', ' : '、');
}

/**
 * The one notice a start from the chapter's beginning may raise, as `{ key, tone, args }`, or null: a place of the
 * other chapter that is still there (`kept`, the stored one), or else what was carried out of the chapter before
 * (`added`). One and not both: on a small phone the lane has room for one notice of two lines, and what can still
 * be lost goes before what the slots show anyway. Exported for the tests.
 */
export function startNotice(kept, added) {
  if (kept) return { key: 'campaign.toast.otherKept', tone: 'info', args: () => ({ chapter: t(`campaign.chapter.${kept.chapter}`) }) };
  if (added && giftOf(added)) return { key: 'campaign.toast.c2.carry', tone: 'good', args: () => ({ what: giftOf(added) }) };
  return null;
}

/**
 * The result's line on whoever the bus left without, by their ids: "没上车：阿慧"; '' when all who live are on it.
 * `key`: another chapter's own words for it. Exported for the tests.
 */
export function leftLine(left, key = 'campaign.squad.end.left') {
  if (!Array.isArray(left) || left.length === 0) return '';
  return t(key, { who: namesOf(left.join(',')).replace(/([^,]) /g, '$1\u00a0') });
}

/**
 * How a chapter's result is worded where it is not chapter 1's: the word on its spine, who arrived and who did not
 * (keys of the string table), whether it counts the times down and the retries beside four lamps, and whether its first
 * line says where it ends (the last place of the level's way) and not the chapter's name, which is on the spine.
 * Exported for the tests.
 */
export const END_WORDS = {
  c2: { word: 'campaign.squad.end.c2.word', lamps: 'campaign.squad.end.c2.inside', left: 'campaign.squad.end.c2.left', counts: true, place: true },
};

/** The objective's rows at the bus (src/campaign/guide.js), which stand in the colour of the gate's hold. */
const BUS_GOALS = new Set(['engine', 'wheel', 'driver', 'back', 'door', 'board']);
// Before the sheet: the goals that say to stand and hold while something is done or comes.
const FILM_HOLDS = new Set(['c2.change', 'c2.leader', 'c2.break', 'c2.over']);
// The voice behind the storehouse door (src/campaign/filmtalk.js, DOOR_VOICE): a name of its own, and no shape.
const DOOR_VOICE = 'inside';
/** The first of the film's darks, and of its lights after one, that are said in words in a page: after that the picture and the strip are read. */
const FILM_SAID = 2;

/**
 * The seconds left of a lift of `all` seconds whose ring a blow has stepped back to `at` seconds
 * ('campaign:squad:setback'): never under nothing, never more than the whole. Exported for the tests.
 */
export function ringLeftAfter(all, at) {
  return Math.min(all, Math.max(0, all - at));
}

/**
 * What the view of a player who is down says of the companions: 'lifting' (one has a hand on the player),
 * 'coming' (one is on the way and on their feet), 'nobody' (no companion is on their feet), or '' (nothing:
 * a run of one, or companions who stand and have not set out). `squad`: snapshot().squad; `coming`, `lifting`:
 * the ids the facts 'campaign:squad:coming' and 'campaign:squad:lift' last named, or ''. Exported for the tests.
 */
export function downWord(squad, coming, lifting) {
  if (!squad || squad.length < 2) return '';
  let up = 0;
  let comes = false;
  let lifts = false;
  for (let i = 1; i < squad.length; i++) {
    const m = squad[i];
    if (m.dead === true || m.down === true) continue;
    up += 1;
    if (m.id === coming) comes = true;
    if (m.id === lifting) lifts = true;
  }
  return lifts ? 'lifting' : comes ? 'coming' : up === 0 ? 'nobody' : '';
}

/**
 * Does a companion stand who can lift the player? While one does, a player who is down does not get up by a
 * medicine box (the rules refuse it: 'campaign:heal' refused with why 'wait'), so the view of a player who is
 * down names no box then. `squad`: snapshot().squad. Exported for the tests.
 */
export function helpStands(squad) {
  if (!squad) return false;
  for (let i = 1; i < squad.length; i++) if (squad[i].dead !== true && squad[i].down !== true) return true;
  return false;
}

/**
 * The player's box waits: they are on the ground with one in the pack while help stands. The rules refuse
 * the heal control then, so the chip's key is not shown (the touch page takes its MED button down by the
 * same rule, from the survivor part's own word: src/campaign/touch.js).
 */
export function boxWaits(survivor, squad) {
  return !!survivor && survivor.down === true && survivor.boxes > 0 && helpStands(squad);
}

/**
 * The metres the view of a player who is down says of the companion on the way: what the fact said
 * ('campaign:squad:coming', metres of path), whole and at least 1; where the fact knew no way (null), the
 * straight line from them to the player at (px, pz), by `squad` (snapshot().squad). -1 when neither is known.
 * Exported for the tests.
 */
export function comingMetres(said, squad, who, px, pz) {
  if (typeof said === 'number' && Number.isFinite(said)) return Math.max(1, Math.round(said));
  if (squad) for (let i = 1; i < squad.length; i++) if (squad[i].id === who) return Math.max(1, Math.round(Math.hypot(squad[i].x - px, squad[i].z - pz)));
  return -1;
}

/**
 * The lamps of the result (owner's decision H-10): for each survivor of the run whether they arrived.
 * `arrived`: the ids the result names, when it names them; otherwise whoever of `squad` (snapshot().squad
 * at the end) is alive and on their feet (H-5: one who is down or dead outside is left behind).
 * @returns {{id: string, lit: boolean}[]} the player first; empty for a run of one. Exported for the tests.
 */
export function lampsOf(squad, arrived) {
  if (!squad || squad.length < 2) return [];
  return squad.map((m) => ({ id: m.id, lit: Array.isArray(arrived) ? arrived.includes(m.id) : m.dead !== true && m.down !== true }));
}

/**
 * The tide's arc, drawn at the top of a square that is turned towards where the tide comes from: a band
 * of a quarter turn with three wedges under it that point at the player. (The damage arcs are a crescent
 * in blood red; this one is a band in amber, and it comes before anything has struck.)
 */
function tideArcPath() {
  const at = (r, deg) => {
    const a = deg * Math.PI / 180;
    return `${(100 + r * Math.sin(a)).toFixed(1)} ${(100 - r * Math.cos(a)).toFixed(1)}`;
  };
  let d = `M${at(97, -44)}A97 97 0 0 1 ${at(97, 44)}L${at(92, 44)}A92 92 0 0 0 ${at(92, -44)}z`;
  for (const deg of [-22, 0, 22]) d += `M${at(88, deg - 6)}L${at(88, deg + 6)}L${at(78, deg)}z`;
  return d;
}

function ringMarkup(id) {
  return '<svg class="cg-ring" viewBox="0 0 36 36" aria-hidden="true" focusable="false"><circle class="cg-ring-track" cx="18" cy="18" r="15"/>' +
    `<circle class="cg-ring-fill" id="${id}" cx="18" cy="18" r="15" pathLength="100" transform="rotate(-90 18 18)"/></svg>`;
}

/**
 * The pieces, each for its own place: `fx` among the full-screen feedback (the tide's arc, the loudspeaker's
 * bracket), `goal` where the wave plate is (it takes the plate's place and its look), `act` under the tip (what
 * the hand is doing: the prompt and its ring, the medicine's ring, a refusal's word, the view of a player who
 * is down; one of them at a time), `med` beside the health number, `cap` on the health bar.
 */
function campaignMarkup(isTouch) {
  return {
    fx: `<div class="cg-tide" id="cg-tide"><svg viewBox="0 0 200 200" aria-hidden="true" focusable="false"><path d="${tideArcPath()}"/></svg></div>` +
      '<div class="cg-mark" id="cg-mark"><i></i><i></i><i></i><i></i></div>' +
      // The goal's own thing: the objective's arrow, come down onto the thing it speaks of. And the way to a
      // loudspeaker that is off the screen: its sign, with the same arrow on the side it lies on.
      `<div class="cg-pin" id="cg-pin">${CG_ARROW}</div>` +
      `<div class="cg-edge" id="cg-edge"><i class="cg-edge-arrow" id="cg-edge-arrow">${CG_ARROW}</i>${CG_ICON.horn}</div>`,
    goal: '<div class="wave cg-goal" id="cg-goal"><div class="wave-plate cg-goal-plate">' +
      `<i class="cg-arrow" id="cg-arrow">${CG_ARROW}</i><span class="cg-goal-text" id="cg-goal-text"></span></div></div>`,
    act: '<div class="cg-act" id="cg-act">' +
      `<div class="cg-use" id="cg-use">${ringMarkup('cg-use-ring')}<span class="cg-words"><b class="cg-verb" id="cg-verb"></b><span class="cg-how" id="cg-how"></span></span></div>` +
      `<div class="cg-heal" id="cg-heal">${ringMarkup('cg-heal-ring')}<span class="cg-words"><b class="cg-verb" id="cg-heal-verb" data-i18n="campaign.med.using"></b></span></div>` +
      '<div class="cg-word" id="cg-word"><span id="cg-word-text"></span></div>' +
      '<div class="cg-down" id="cg-down"><div class="cg-down-head"><b class="cg-down-title" data-i18n="campaign.down.title"></b>' +
      '<div class="bar cg-down-bar"><i class="bar-fill" id="cg-down-fill"></i><i class="cg-notch" id="cg-down-notch"></i></div>' +
      '<span class="cg-down-secs"><b class="num" id="cg-down-secs">0</b><span data-i18n="hud.wave.seconds"></span></span></div>' +
      `<div class="cg-down-lines">${ringMarkup('cg-down-ring')}<i class="cg-down-arrow" id="cg-down-arrow">${CG_ARROW}</i>` +
      '<span class="cg-down-way" id="cg-down-way"></span><span class="cg-down-note" data-i18n="campaign.down.pistol"></span></div>' +
      // The way out of a try that cannot go on: held as the prompt's things are, with a ring of its own.
      `<div class="cg-down-give" id="cg-down-give">${ringMarkup('cg-give-ring')}<span data-i18n="${isTouch ? 'campaign.down.touchGiveUp' : 'campaign.down.giveUp'}"></span></div></div>` +
      '</div>',
    med: `<span class="cg-med" id="cg-med">${CG_ICON.box}<b class="num" id="cg-med-n">0</b>${isTouch ? '' : '<kbd class="cg-key">F</kbd>'}</span>`,
    cap: '<i class="cg-cap" id="cg-cap"></i>',
  };
}

/**
 * What a chapter that plays before a sheet puts on the page (src/campaign/film.js): the strip of film under the
 * objective, what the player carries for it beside their medicine, and the same sign for a companion's plate.
 * Exported for the tests.
 */
export function filmMarkup() {
  return {
    strip: '<div class="cg-film" id="cg-film" data-state="play"><i class="cg-film-lit" id="cg-film-lit"></i></div>',
    carry: '<i class="cg-carry" id="cg-carry"></i>',
    badge: '<i class="cg-mate-carry" id="cg-mate-carry"></i>',
  };
}

/**
 * The strip of film, from the clock's snapshot (snapshot().film; `tell`: the seconds the glow browns on the road).
 * state: 'play' it runs, 'tell' it is about to stop (the strip beats), 'dark' it has stopped, 'torn' it has
 * snapped and what is left of it waits, 'lead' the numbers count up to the new reel, 'over' there is no more.
 * fill: how much of the strip is lit, 0 to 1: what is left of the reel where the clock knows it (the old one's last
 * minute, the last one's), all of it on the road, where only the way decides, but for the moments before it stops,
 * in which it runs out. The last reel is over when the squad is at the door, and never when it has run its length:
 * as the sheet goes white what is left of the strip runs out within STRIP_OUT seconds. Exported for the tests.
 */
const STRIP_OUT = 0.3;
export function stripOf(film, tell, out) {
  const s = out || { state: '', fill: 0 };
  s.state = 'dark';
  s.fill = 0;
  if (film.state === 'over' || film.state === 'white') {
    s.state = 'over';
    if (film.state === 'white' && film.of > 0) s.fill = film.left / film.of * (1 - film.since / STRIP_OUT);
  } else if (film.state === 'leader') { s.state = 'lead'; s.fill = (6 - film.number) / 5; } else if (film.state === 'tail' || film.state === 'last') {
    s.state = film.film === 'tell' ? 'tell' : film.film === 'play' ? 'play' : 'torn';
    s.fill = film.of > 0 ? film.left / film.of : 0;
  } else if (film.state === 'road' && film.film === 'play') { s.state = 'play'; s.fill = 1; } else if (film.state === 'road' && film.film === 'tell') {
    s.state = 'tell';
    s.fill = 1 - film.since / tell;
  }
  s.fill = Math.min(1, Math.max(0, s.fill));
  return s;
}

/**
 * How many rows the notice lane may show at once: `slots`, but on an upright touch page in a campaign run no
 * more than `uprightMax` (the lane is as wide as the screen there, and three rows of two lines would stand in
 * the view). Exported for the tests.
 */
export function laneLimit(touch, upright, campaign, slots, uprightMax) {
  return touch && upright && campaign ? Math.min(slots, uprightMax) : slots;
}

/**
 * The companions' nodes, for a run that has companions (`ids`: theirs, in the order of the plates): `fx` the
 * trouble arcs, `plates` the work badges, `down` the line of the down view that says who is coming. A run of
 * one has none of them: its HUD is the prologue's, node for node. Exported for the tests.
 */
export function squadMarkup(ids) {
  const plate = (who) => `<div class="cg-mate cg-who-${who}" id="cg-mate-${who}" data-state="up">${shapeMarkup(who)}` +
    `<b class="cg-glyph" aria-hidden="true" data-i18n="${SQUAD_MARK_KEY}${who}">${markOf(who)}</b><span class="bar cg-mate-bar"><i class="bar-fill" id="cg-mate-${who}-fill"></i></span><b class="cg-mate-word" data-i18n="campaign.squad.plate.aboard">${t('campaign.squad.plate.aboard')}</b>` +
    `<span class="cg-mate-end"><i class="cg-mate-leg">${CG_ICON.leg}</i><i class="cg-mate-help" id="cg-mate-${who}-help"></i><i class="cg-mate-box"></i><b class="num cg-mate-secs" id="cg-mate-${who}-secs"></b></span></div>`;
  return {
    fx: ids.map(troubleArcMarkup).join(''),
    plates: `<div class="cg-mates" id="cg-mates">${ids.map(plate).join('')}</div>`,
    down: '<div class="cg-down-mate" id="cg-down-mate"><i class="cg-down-who" id="cg-down-who"></i><span id="cg-down-mate-text"></span></div>',
  };
}

/**
 * What the Mole puts on the player's own screen (src/campaign/special/mole.js), from its row in the snapshot
 * (snapshot().specials.mole): 'crack' while the ring stands open under the player, 'hold' while it has them by
 * the legs, '' otherwise. What it does to a companion stands on the companion's plate. Exported for the tests.
 */
export function moleOnMe(row) {
  return row && row.whom === CG_YOU && (row.phase === 'crack' || row.phase === 'hold') ? row.phase : '';
}

/**
 * Where the arc of the Mole stands: whole degrees clockwise from straight ahead, or null for none. While its heap
 * comes for the player it is on the side it comes from, from `hud.from` metres on; while the ring stands open, on
 * the side it came from; while it holds them, towards it, when it is out of the middle of their view. For a
 * companion it never comes for there is none: `at` is the player's {x, z, yaw}. Exported for the tests.
 */
export function moleArc(row, at, hud) {
  if (!row || row.whom !== CG_YOU) return null;
  if (row.phase === 'dig') {
    return Math.hypot(row.x - at.x, row.z - at.z) <= hud.from ? troubleDeg(at.x, at.z, at.yaw, row.x, row.z, hud.step, hud.near) : null;
  }
  if (row.phase === 'crack') return troubleDeg(at.x, at.z, at.yaw, row.fromX, row.fromZ, hud.step, hud.near);
  if (row.phase !== 'hold') return null;
  const deg = troubleDeg(at.x, at.z, at.yaw, row.x, row.z, hud.step, hud.near);
  return deg === null || deg <= hud.aside || deg >= 360 - hud.aside ? null : deg;
}

/**
 * The Mole's own nodes, put into the page when one first comes near the player in a run and taken out with it.
 * `fx`: the ring at the player's feet, as they would see it looking down, at the foot of the screen: broken, with
 * arrows that lead out of it, while the ground cracks; whole while it holds them, with claws on the side of it
 * where the Mole stands. And its arc: a heap on a line in pieces, in the trouble arcs' square and band. `act`: what
 * the player can do about it, in the prompt's place, with the seconds left as a ring. `leg`: the sign of a leg
 * that is held, beside the health number. Exported for the tests.
 */
export function moleMarkup() {
  const at = (r, deg) => {
    const a = deg * Math.PI / 180;
    return `${(100 + r * Math.sin(a)).toFixed(1)} ${(100 - r * Math.cos(a)).toFixed(1)}`;
  };
  // The ground is a line in pieces, and on it stands the heap: a hump with a crack down from its top.
  const piece = (from, to) => `M${at(62, from)}A62 62 0 0 1 ${at(62, to)}L${at(57, to)}A57 57 0 0 0 ${at(57, from)}z`;
  const ground = [[-33, -26], [-23, -17], [17, 23], [26, 33]].map(([a, b]) => piece(a, b)).join('');
  const heap = `M${at(57, -14)}C${at(66, -13)} ${at(77, -9)} ${at(78, -1.5)}L${at(71, -2)}L${at(65, 1.5)}L${at(72, .5)}L${at(78, 1.5)}C${at(77, 9)} ${at(66, 13)} ${at(57, 14)}A57 57 0 0 0 ${at(57, -14)}z`;
  const out = (x, turn) => `<path class="cg-feet-out" transform="translate(${x} 38) rotate(${turn})" d="M-9 -10L0 -3L9 -10V-3L0 4L-9 -3zM-9 1L0 8L9 1V8L0 15L-9 8z"/>`;
  const claw = (x, lean) => `<path d="M${x} 9C${x + lean} -5 ${x + lean * 2.2} -13 ${x + lean * 4.5} -19C${x + lean * 3.2} -9 ${x + lean * 3} -1 ${x + 8 * Math.sign(lean)} 9z"/>`;
  return {
    fx: '<div class="cg-feet" id="cg-feet" data-state=""><svg viewBox="0 0 220 72" aria-hidden="true" focusable="false">'
      + '<ellipse class="cg-feet-ring" cx="110" cy="38" rx="86" ry="27"/>'
      + '<path class="cg-feet-crack" d="M110 38l-14 -6l-9 4l-16 -8M110 38l12 -9l3 -8l13 -5M110 38l20 5l10 -3l18 7M110 38l-8 9l4 7l-10 8"/>'
      + out(14, 90) + out(206, -90)
      + `<g class="cg-feet-claw" id="cg-feet-claw">${claw(-24, -3)}${claw(-10, -1.5)}${claw(10, 1.5)}${claw(24, 3)}</g>`
      + '</svg></div>'
      + `<div class="cg-arc cg-burrow" id="cg-burrow"><svg viewBox="0 0 200 200" aria-hidden="true" focusable="false"><path d="${ground}${heap}"/></svg></div>`,
    act: `<div class="cg-held" id="cg-held"><span class="cg-held-fig">${ringMarkup('cg-held-ring')}${CG_ICON.leg}</span>`
      + '<span class="cg-words"><b class="cg-verb" id="cg-held-title"></b><span class="cg-how" id="cg-held-how"></span></span></div>',
    leg: `<span class="cg-leg" id="cg-leg">${CG_ICON.leg}</span>`,
  };
}

/**
 * What the Gong-Beater puts on the screen, for a run that has one. `fx`: the arc of a stroke, in the square the
 * trouble arcs turn in and within them (30 to 56 % of its radius): a small gong with waves that open towards the
 * player, one from far, two, and three from near, in the lantern's colour. `at` the crosshair: a ring in the
 * place of its arms while it rests on somebody who is never fired at unasked: broken over the brass, whole over
 * the head, and under it a pip for each round that has rung the brass of late. Exported for the tests.
 */
export function gongMarkup(rings) {
  const wave = (r) => {
    const x = (r * Math.sin(0.95)).toFixed(1);
    const y = (50 + r * Math.cos(0.95)).toFixed(1);
    return `M${100 - x} ${y}A${r} ${r} 0 0 0 ${100 + +x} ${y}`;
  };
  let pips = '';
  for (let i = 0; i < rings; i++) pips += `<circle class="cg-pip" cx="${(i - (rings - 1) / 2) * 7}" cy="19" r="2.1"/>`;
  return {
    fx: '<div class="cg-arc cg-toll" id="cg-toll" data-waves="1"><svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">'
      + '<circle class="cg-toll-rim" cx="100" cy="50" r="6"/><circle cx="100" cy="50" r="2"/>'
      + [12, 18, 24].map((r) => `<path d="${wave(r)}"/>`).join('') + '</svg></div>',
    at: `<div class="cg-bell" id="cg-bell"><svg viewBox="-24 -24 48 48" aria-hidden="true" focusable="false"><circle class="cg-bell-ring" r="11"/>${pips}</svg></div>`,
  };
}

/** How many waves a stroke of the gong has that is `metres` off (near: the two distances, the nearer first). Exported for the tests. */
export function wavesOf(metres, near) {
  return metres <= near[0] ? 3 : metres <= near[1] ? 2 : 1;
}

/**
 * The picture of the result's row for the audience (chapter 2): the sheet on its two poles with two who walk on it, and
 * five heads before it, seen from behind. One who was disturbed has turned round: two eyes instead of a back.
 */
const SHOW_HEADS = [38, 20, 56, 29, 47];      // where the heads are, in the order in which they turn
function showMarkup() {
  return '<svg class="show-pic" viewBox="0 0 76 40" aria-hidden="true" focusable="false"><path class="show-poles" d="M9 1v38M67 1v38"/><path class="show-sheet" d="M10 3h56v24H10z"/>'
    + '<path class="show-film" d="M29 9l5 2h-3v4l2 5h-1.6l-1.6-4-1.6 4H26.4l2-5v-4h-3zM43 11l4 1.7h-2.4v3l1.6 4.3h-1.3l-1.3-3.4-1.3 3.4H41l1.6-4.3v-3h-2.4zM14 20.5h48v.8H14z"/>'
    + SHOW_HEADS.map((x) => `<g class="show-head" transform="translate(${x} 0)"><path d="M-7.5 40c0-5.5 3-7.5 7.5-7.5s7.5 2 7.5 7.5zM0 22.5a4.8 5.2 0 0 1 0 10.4 4.8 5.2 0 0 1 0-10.4z"/><path class="show-eyes" d="M-2.7 27h1.7v1.7h-1.7zM1 27h1.7v1.7H1z"/></g>`).join('') + '</svg>';
}

/**
 * What the result of a chapter with an audience says of those the player has disturbed, or null where the run has no
 * number (it was begun from a place an older version stored). `n`: how many; `fewest`: the fewest of any finished run
 * before it, or null: this is the first number there is, and it is said that fewer is better. {none: nobody, which is the
 * record with a name, turned: how many heads of the picture have turned, key, args: what stands beside the number, or key ''}. Exported for the tests.
 */
export function audienceOf(n, fewest) {
  if (!Number.isInteger(n) || n < 0) return null;
  const turned = Math.min(n, SHOW_HEADS.length);
  if (n === 0) return { none: true, turned, key: '', args: null };
  if (!Number.isInteger(fewest)) return { none: false, turned, key: 'campaign.result.c2.disturbed.fewer', args: null };
  if (fewest === n) return { none: false, turned, key: '', args: null };
  if (fewest > n) return { none: false, turned, key: 'campaign.result.c2.disturbed.fewest', args: null };
  return { none: false, turned, key: 'campaign.result.c2.disturbed.best', args: { what: fewest === 0 ? t('campaign.result.c2.disturbed.full') : t('campaign.result.c2.disturbed.count', { n: fewest }) } };
}

/** 44 → "0:44" */
function formatClock(seconds) {
  const total = seconds > 0 ? Math.ceil(seconds) : 0;
  const s = total % 60;
  return `${Math.floor(total / 60)}:${s < 10 ? '0' : ''}${s}`;
}

function menuMarkup(isTouch) {
  // Auto-fire belongs to the touch pad. Without one its row is not shown, but it stays in the markup:
  // the settings code binds every control.
  const touchOnly = isTouch ? '' : ' hidden';
  return `
<div class="menu" id="menu" data-view="main">
  <div class="menu-scrim"></div>
  <div class="menu-frame">
    <div class="spine">
      <h1 class="spine-title" id="menu-title"></h1>
      <b class="seal" data-for="title" aria-hidden="true" lang="${HTML_LANG.zh}">${SEAL}</b>
    </div>
    <div class="menu-col" id="menu-col">
      <div class="menu-main" id="menu-main">
        <p class="eyebrow" data-for="title" data-i18n="hud.menu.eyebrow"></p>
        <p class="name-alt" data-for="title"></p>
        <p class="pitch" data-for="title"><span data-i18n="hud.menu.pitch1"></span><span data-i18n="hud.menu.pitch2"></span></p>
        <p class="sub" data-for="pause" id="pause-sub"></p>
        <section class="report" data-for="gameover" data-i18n-label="hud.report.label">
          <div class="report-score">
            <div><span class="report-label" data-i18n="hud.score"></span><b class="num report-total" id="over-score">0</b></div>
            <b class="stamp" id="over-stamp" data-i18n="hud.report.newBest"></b>
            <span class="report-best" id="over-best"><b class="num" id="over-best-score">0</b></span>
          </div>
          <dl class="stats">
            <div><dt data-i18n="hud.report.wave"></dt><dd class="num" id="over-wave">0</dd></div>
            <div><dt data-i18n="hud.report.time"></dt><dd class="num" id="over-time">00:00</dd></div>
            <div><dt data-i18n="hud.report.kills"></dt><dd class="num" id="over-kills">0</dd></div>
            <div><dt data-i18n="hud.report.headshots"></dt><dd><span class="num" id="over-headshots">0</span><small id="over-headshot-rate"></small></dd></div>
            <div><dt data-i18n="hud.report.accuracy"></dt><dd><span class="num" id="over-accuracy">0</span><small>%</small></dd></div>
            <div><dt data-i18n="hud.report.streak"></dt><dd class="num" id="over-combo">0</dd></div>
          </dl>
          <p class="tally" id="over-tally"></p>
        </section>
        <section class="report" data-for="chapterend" data-i18n-label="campaign.end.label">
          <p class="sub" id="end-chapter"></p>
          <dl class="stats">
            <div id="end-lamps-row" hidden><dt data-i18n="campaign.squad.end.lamps"></dt><dd class="end-lamps" id="end-lamps">${[CG_YOU, ...SQUAD_ORDER].map((who) => `<i class="end-lamp cg-who-${who}" data-who="${who}">${shapeMarkup(who)}</i>`).join('')}</dd></div>
            <div><dt data-i18n="campaign.end.time"></dt><dd class="num" id="end-time">00:00</dd></div>
            <div id="end-metres-row" hidden><dt data-i18n="campaign.squad.end.metres"></dt><dd class="stat-count" id="end-metres"><b class="num" id="end-metres-n">0</b></dd></div>
            <div id="end-downs-row"><dt data-i18n="campaign.end.downs"></dt><dd class="stat-count" id="end-downs"><b class="num" id="end-downs-n">0</b></dd></div>
            <div id="end-retries-row"><dt data-i18n="campaign.end.retries"></dt><dd class="stat-count" id="end-retries"><b class="num" id="end-retries-n">0</b></dd></div>
          </dl>
          <div class="show" id="end-show" hidden>${showMarkup()}<div class="show-words"><span class="show-label" data-i18n="campaign.result.c2.disturbed"></span><b class="show-none" id="end-show-none" data-i18n="campaign.result.c2.disturbed.none"></b><span class="show-count" id="end-show-count"><b class="num" id="end-show-n">0</b></span></div><b class="stamp" id="end-show-full" data-i18n="campaign.result.c2.disturbed.full"></b><span class="show-best" id="end-show-best"></span></div>
          <p class="sub" id="end-checkpoint"></p>
          <p class="sub" id="end-from">${PHRASE_SPANS}</p>
          <p class="sub" id="end-next" data-i18n="campaign.end.next"></p>
        </section>
        <div class="actions" id="menu-actions">
          <button type="button" class="btn btn--go btn--two" id="btn-start" data-for="title">${ICON.play}<span class="btn-lines"><span data-i18n="hud.menu.start"></span><span class="best" id="title-best"></span></span>${isTouch ? '' : '<kbd>Enter</kbd>'}</button>
          <button type="button" class="btn btn--road" id="btn-campaign" data-for="title"><span class="btn-name">${ICON.play}<span data-i18n="campaign.mode"></span></span><span id="btn-campaign-line"></span></button>
          <div class="pick" id="title-pick" role="radiogroup" data-for="title" data-i18n-label="campaign.title.pick">${PICK_CHAPTERS.map((id) => `<button type="button" class="pick-half" role="radio" aria-checked="false" data-chapter="${id}" data-i18n="campaign.title.pick.${id}"></button>`).join('')}</div>
          <button type="button" class="btn btn--small" id="btn-fresh" hidden></button>
          <button type="button" class="btn btn--go" id="btn-resume" data-for="pause">${ICON.play}<span data-i18n="hud.menu.resume"></span></button>
          <button type="button" class="btn btn--go" id="btn-again" data-for="gameover">${ICON.play}<span data-i18n="hud.menu.again"></span></button>
          <button type="button" class="btn btn--go" id="btn-retry" hidden>${ICON.play}<span id="btn-retry-text"></span></button>
          <button type="button" class="btn btn--go" id="btn-next" hidden>${ICON.play}<span id="btn-next-text"></span></button>
          <button type="button" class="btn" id="btn-walk" hidden data-i18n="campaign.end.walk"></button>
          <button type="button" class="btn btn--cost" id="btn-pause-retry" hidden><span data-i18n="campaign.menu.retry"></span><span class="btn-cost" id="pause-retry-cost" hidden>${PHRASE_SPANS}</span></button>
          <button type="button" class="btn btn--cost" id="btn-chapter" hidden><span id="btn-chapter-text"></span><span class="btn-cost" id="pause-restart-cost" hidden>${PHRASE_SPANS}</span></button>
          <button type="button" class="btn" id="btn-restart" data-for="pause" data-i18n="hud.menu.restart"></button>
          <button type="button" class="btn" id="btn-settings" data-for="title pause" data-i18n="hud.settings.title"></button>
          <button type="button" class="btn" id="btn-quit" data-for="pause gameover chapterend" data-i18n="hud.menu.quit"></button>
        </div>
      </div>
      <section class="settings" id="settings" data-i18n-label="hud.settings.title">
        <div class="field">
          <label for="set-sensitivity" data-i18n="hud.settings.sensitivity"></label>
          <input type="range" id="set-sensitivity" min="0.3" max="2.5" step="0.05" value="1">
          <output class="num" id="out-sensitivity" for="set-sensitivity">1.00</output>
        </div>
        <div class="field">
          <label for="set-volume" data-i18n="hud.settings.volume"></label>
          <input type="range" id="set-volume" min="0" max="1" step="0.01" value="0.8">
          <output class="num" id="out-volume" for="set-volume">80%</output>
        </div>
        <fieldset class="field field--seg" id="set-quality">
          <legend data-i18n="hud.settings.quality"></legend>
          <div class="seg">
            <input type="radio" name="set-quality" id="set-quality-auto" value="auto"><label for="set-quality-auto" data-i18n="hud.settings.qualityAuto"></label>
            <input type="radio" name="set-quality" id="set-quality-low" value="low"><label for="set-quality-low" data-i18n="hud.settings.qualityLow"></label>
            <input type="radio" name="set-quality" id="set-quality-medium" value="medium"><label for="set-quality-medium" data-i18n="hud.settings.qualityMedium"></label>
            <input type="radio" name="set-quality" id="set-quality-high" value="high"><label for="set-quality-high" data-i18n="hud.settings.qualityHigh"></label>
          </div>
          <p class="tally" id="set-quality-note" hidden data-i18n="hud.settings.reloadNote"></p>
        </fieldset>
        <div class="field field--switch">
          <label for="set-muted" data-i18n="hud.settings.muted"></label>
          <input type="checkbox" id="set-muted" role="switch">
        </div>
        <div class="field field--switch">
          <label for="set-invert-y" data-i18n="hud.settings.invertY"></label>
          <input type="checkbox" id="set-invert-y" role="switch">
        </div>
        <div class="field field--switch"${touchOnly}>
          <label for="set-auto-fire" data-i18n="hud.settings.autoFire"></label>
          <input type="checkbox" id="set-auto-fire" role="switch">
        </div>
        <button type="button" class="btn" id="btn-settings-back" data-i18n="hud.menu.back"></button>
        <fieldset class="field field--seg field--lang" id="set-language">
          <legend data-i18n="hud.settings.language"></legend>
          <div class="seg">${languageMarkup()}</div>
        </fieldset>
      </section>
    </div>
  </div>
  <aside class="manual" id="manual" data-for="title pause" data-i18n-label="hud.manual.label">
    <h2 class="manual-title" data-i18n="hud.manual.title"></h2>
    <dl class="keys">${manualMarkup(isTouch)}</dl>
  </aside>
</div>
<svg class="defs" aria-hidden="true" focusable="false">
  <filter id="worn" x="-6%" y="-6%" width="112%" height="112%">
    <feTurbulence type="fractalNoise" baseFrequency="0.04 0.07" numOctaves="2" seed="11" result="warp"/>
    <feDisplacementMap in="SourceGraphic" in2="warp" scale="3.5" xChannelSelector="R" yChannelSelector="G" result="rough"/>
    <feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="4" result="grain"/>
    <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -18 12.4" result="chips"/>
    <feComposite in="rough" in2="chips" operator="in"/>
  </filter>
</svg>`;
}

// ---------------------------------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------------------------------

export function createHud(ctx) {
  const config = ctx.config;
  const events = ctx.events;
  const isTouch = !!ctx.isTouch;
  const calm = prefersReducedMotion();

  let root = document.getElementById('hud-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'hud-root';
    (document.getElementById('app') || document.body).appendChild(root);
  }
  root.innerHTML = hudMarkup(config, isTouch) + menuMarkup(isTouch);
  root.classList.toggle('is-touch', isTouch);
  root.dataset.screen = 'play';
  const $ = (id) => root.querySelector(`#${id}`);

  // ---- nodes and cache cells --------------------------------------------------------------------
  const menu = $('menu');
  const menuTitle = $('menu-title');
  const screenParts = Array.from(menu.querySelectorAll('[data-for]'), (node) => ({ node, screens: node.dataset.for.split(' ') }));

  const text = {
    waveNo: textCell($('hud-wave-no')), waveLeft: textCell($('hud-wave-left')), bossPct: textCell($('hud-boss-pct')),
    score: textCell($('hud-score')), comboCount: textCell($('hud-combo-count')), comboMult: textCell($('hud-combo-mult')),
    hp: textCell($('hud-hp')), mag: textCell($('hud-mag')), res: textCell($('hud-res')),
  };
  const words = {
    waveLabel: keyCell($('hud-wave-label')), waveUnit: keyCell($('hud-wave-unit')), bossWarn: keyCell($('hud-boss-warn')),
    weapon: keyCell($('hud-weapon')), tip: keyCell($('hud-tip-text')), unlock: keyCell($('hud-unlock-name')),
  };
  const flags = {
    wavePrep: flagCell($('hud-wave'), 'is-prep'), waveBoss: flagCell($('hud-wave'), 'is-boss'),
    bossOn: flagCell($('hud-boss'), 'is-on'), comboOn: flagCell($('hud-combo'), 'is-on'),
    hpLow: flagCell($('hud-vitals'), 'is-low'), spent: flagCell($('hud-vitals'), 'is-spent'),
    critical: flagCell($('hud-vignette'), 'is-critical'), dying: flagCell(root, 'is-dying'),
    endless: flagCell($('hud-ammo'), 'is-endless'), free: flagCell($('hud-ammo'), 'is-free'),
    magLow: flagCell($('hud-ammo'), 'is-low'), reloading: flagCell($('hud-ammo'), 'is-reloading'),
    xhairDim: flagCell($('hud-xhair'), 'is-dim'), xhairOff: flagCell($('hud-xhair'), 'is-off'),
    scopeOn: flagCell($('hud-scope'), 'is-on'), xhairScoped: flagCell($('hud-xhair'), 'is-scoped'),
    hitKill: flagCell($('hud-hit'), 'is-kill'), tipOn: flagCell($('hud-tip'), 'is-on'), coach: flagCell($('hud-coach'), 'is-on'),
    announcing: flagCell($('hud'), 'is-announcing'),
  };
  const fills = {
    waveBar: scaleCell($('hud-wave-bar')), bossFill: scaleCell($('hud-boss-fill')), bossGhost: scaleCell($('hud-boss-ghost')),
    comboBar: scaleCell($('hud-combo-bar')), hpFill: scaleCell($('hud-hp-fill')), hpGhost: scaleCell($('hud-hp-ghost')),
    stFill: scaleCell($('hud-st-fill')), reload: scaleCell($('hud-reload-bar')), tipBar: scaleCell($('hud-tip-bar')),
  };
  const chipCell = (kind) => ({
    on: flagCell($(`hud-chip-${kind}`), 'is-on'), ending: flagCell($(`hud-chip-${kind}`), 'is-ending'),
    secs: textCell($(`hud-chip-${kind}-s`)), bar: scaleCell($(`hud-chip-${kind}-bar`)),
  });
  const chipDouble = chipCell('double');
  const chipInfinite = chipCell('infinite');
  const slotCells = Array.from($('hud-slots').children, (node) => ({
    locked: flagCell(node, 'is-locked'), active: flagCell(node, 'is-active'), dry: flagCell(node, 'is-dry'),
  }));
  const nadeCells = Array.from($('hud-nades').querySelectorAll('.nade'), (node) => flagCell(node, 'is-lit'));

  const vignetteEl = $('hud-vignette');
  const xhairEl = $('hud-xhair');
  const comboEl = $('hud-combo');
  const pipsEl = $('hud-pips');
  const tipEl = $('hud-tip');
  const bannerEl = $('hud-banner');
  const bannerText = $('hud-banner-text');
  const bannerBonus = $('hud-banner-bonus');
  const bannerSub = $('hud-banner-sub');
  const countLabel = $('hud-count-label');
  const countNum = $('hud-count-num');
  const unlockIcon = $('hud-unlock-icon');
  const coachEl = $('hud-coach');
  const manualLook = $('manual-look');             // absent on a touch page
  const otherName = menu.querySelector('.name-alt');
  const tipKeys = isTouch ? TIP_KEYS_TOUCH : TIP_KEYS_KEYBOARD;

  // ---- one-shot animations ----------------------------------------------------------------------
  const anim = {
    hit: oneShot($('hud-hit'), MOTION.hit, calm),
    kill: oneShot($('hud-hit'), MOTION.kill, calm),
    head: oneShot($('hud-hit-head'), MOTION.head, calm),
    hurt: oneShot($('hud-hurt'), MOTION.hurt, calm),
    heal: oneShot($('hud-hp-heal'), MOTION.heal, calm),
    banner: oneShot(bannerEl, MOTION.banner, calm),
    count: oneShot($('hud-count'), MOTION.count, calm),
    unlock: oneShot($('hud-unlock'), MOTION.unlock, calm),
    bossWarn: oneShot($('hud-boss-warn'), MOTION.bossWarn, calm),
    scoreBump: oneShot($('hud-score'), MOTION.bump, calm),
    comboBump: oneShot($('hud-combo-mult'), MOTION.comboBump, calm),
    dry: oneShot($('hud-ammo-read'), MOTION.dry, calm),
    noNades: oneShot($('hud-nades'), MOTION.dry, calm),
  };
  // The same shake for each weapon slot: the answer to the key of one that is still locked.
  const slotShakes = Array.from($('hud-slots').children, (node) => oneShot(node, MOTION.dry, calm));

  /**
   * A fixed pool of rows that appear, hold and fade on their own clock. Rows keep their age order:
   * each sits in slot `--slot` (0 = oldest) and slides up by CSS transition when an older row leaves.
   * A stack whose rows can differ in height (a toast may wrap) calls measure(): each row then also carries
   * its own height (`--h`) and the summed height of the rows above it (`--above`), and the style sheet
   * stacks by those.
   * After a change of language reword() has each row worded again, the ones that have left the screen too
   * (a row keeps its last line until it is claimed again). A line that came worded from another system
   * cannot be: on screen it finishes as it is, and no line of the old language stays in the pool.
   */
  function createStack(container, count, className, bodyMarkup, motion) {
    const rows = [];
    let sequence = 0;

    function empty(row) {
      row.stale = false;
      for (let i = 0; i < row.parts.length; i++) row.parts[i].textContent = '';
    }

    function layout() {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row.active) continue;
        let slot = 0;
        let above = 0;
        for (let j = 0; j < rows.length; j++) {
          if (rows[j].active && rows[j].order < row.order) { slot++; above += rows[j].height; }
        }
        if (row.slot !== slot || row.above !== above) {
          // A row that has just appeared jumps to its place; rows already on screen glide to theirs.
          row.node.style.transition = row.fresh ? 'none' : '';
          if (row.slot !== slot) { row.slot = slot; row.node.style.setProperty('--slot', slot); }
          if (row.above !== above) { row.above = above; row.node.style.setProperty('--above', `${above}px`); }
        }
        row.fresh = false;
      }
    }

    function release(row) {
      if (!row.active) return;
      row.active = false;
      if (row.stale) empty(row);
      layout();
    }

    for (let i = 0; i < count; i++) {
      const node = document.createElement('div');
      node.className = className;
      node.innerHTML = bodyMarkup;
      container.appendChild(node);
      const row = {
        node, body: node.firstElementChild, parts: node.firstElementChild.children,
        active: false, fresh: false, stale: false, order: 0, slot: -1, height: 0, above: 0, anim: null,
        word: null, kind: '', count: 0,     // what the row's line is worded from (see toast and pop)
        ms: motion.ms,                      // how long the row stays this time (a notice of the campaign stays longer)
      };
      row.anim = oneShot(row.body, motion, calm);
      if (row.anim) row.anim.onfinish = () => release(row);
      rows.push(row);
    }

    return {
      /**
       * Claim a row (the oldest one when all are busy, or when `limit` rows are up already), start its life and
       * return it for filling.
       */
      push(limit) {
        let row = null;
        let oldest = null;
        let busy = 0;
        for (let i = 0; i < rows.length; i++) {
          if (!rows[i].active) { if (!row) row = rows[i]; continue; }
          busy += 1;
          if (!oldest || rows[i].order < oldest.order) oldest = rows[i];
        }
        if (!row || (limit > 0 && busy >= limit)) row = oldest;
        row.active = true;
        row.fresh = true;
        row.stale = false;
        row.order = ++sequence;
        layout();
        replay(row.anim);
        return row;
      },
      /** What `row` says is no longer so: it fades now instead of standing its whole time. */
      fade(row) {
        const from = motion.frames[motion.frames.length - 2].offset * row.ms;
        if (row.active && row.anim && row.anim.currentTime < from) row.anim.currentTime = from;
      },
      /** Read the heights of the rows on screen (a row was filled, or its column changed width) and restack them. */
      measure() {
        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          if (!row.active) continue;
          const height = Math.round(row.body.getBoundingClientRect().height * 10) / 10;
          if (row.height !== height) { row.height = height; row.node.style.setProperty('--h', `${height}px`); }
        }
        layout();
      },
      clear() {
        for (let i = 0; i < rows.length; i++) {
          halt(rows[i].anim);
          rows[i].active = false;
          if (rows[i].stale) empty(rows[i]);
        }
      },
      /** How many rows are up. */
      busy() {
        let n = 0;
        for (let i = 0; i < rows.length; i++) if (rows[i].active) n += 1;
        return n;
      },
      /** `again(row)` words a row's line in the language in use, or returns false for a line it cannot word. */
      reword(again) {
        for (let i = 0; i < rows.length; i++) {
          if (again(rows[i])) continue;
          if (rows[i].active) rows[i].stale = true;
          else empty(rows[i]);
        }
      },
    };
  }

  const toasts = createStack($('hud-toasts'), TOAST_SLOTS, 'toast',
    '<div class="toast-body"><span class="toast-icon"></span><span class="toast-text"></span></div>', MOTION.toast);
  const pops = createStack($('hud-pops'), POP_SLOTS, 'pop',
    '<div class="pop-body"><span class="pop-tag"></span><b class="num pop-amount"></b></div>', MOTION.pop);

  const arcs = Array.from(root.querySelectorAll('.arc'), (node) => ({
    node, anim: oneShot(node, MOTION.arc, calm), x: 0, z: 0, bearing: 0, deg: NaN, until: 0,
  }));

  // ---- state ------------------------------------------------------------------------------------
  let screen = null;              // 'title' | 'pause' | 'gameover' | null (in-game HUD)
  let view = 'main';              // 'main' | 'settings' inside an open menu
  let armTimer = 0;
  let viewHalfH = (window.innerHeight || 720) / 2;
  let viewHalfW = (window.innerWidth || 1280) / 2;

  let shownScore = 0;
  let lastCombo = 0;
  let lastTier = 0;
  let lastWeaponId = null;
  let lastTip = TIP_NONE;
  let lowTipGun = null;           // weapon id whose magazine is low right now (null: none)
  let lowTipFrom = 0;             // ctx.state.time at which that began
  let pipsMag = -1;
  let pipsSize = -1;
  let gapQ = -1;
  let vignetteQ = 0;

  let pendingHit = 0;             // 0 none, 1 hit, 2 kill — collected from events, shown once per frame
  let pendingHead = false;
  let popAmount = 0;
  let popKills = 0;
  let popHeads = 0;
  const popCount = { n: 0 };      // scratch parameters for a pop-up's line

  // What the banner and the countdown last showed, kept as numbers: their lines are worded from these, and
  // worded again when the language changes (in flight or over, no line of the old language stays in them).
  const bannerNow = { kind: '', wave: 0, total: 0, bonus: 0, flawless: 0 };
  let countWave = 0;              // 0: no countdown yet

  const hurtFrames = [{ opacity: HURT_FLASH_MAX }, { opacity: 0 }];   // scratch keyframes, rewritten per hit
  let hurtPeak = HURT_FLASH_MAX;

  let coachSeen = false;
  let coachLeft = 0;
  let coachLine = null;           // a campaign run's coach line that is up in the hint's element (its id), or null
  let coachArgs = null;           // ... and what its sentence is filled with
  let laneLine = null;            // a coach line that is read in the notice lane and has been said there (its id), or null
  let laneRow = null;             // ... its row of the lane, and the words it was given (a row may have been taken for another notice since)
  let laneWord = null;
  let roadHintSeen = false;       // the mode's own first-run hint came up in this page
  let tellUntil = 0;              // a campaign run's game time (ctx.state.time) until which its screen is telling something
  let hintUntil = 0;              // ... and until which the first-run hint holds the foot of it
  let plateUntil = 0;             // ... and until which the new-weapon plate is up over it
  let freeLook = false;           // the card and the hint describe the free-cursor look (input mode 'fallback')
  let announceUntil = 0;          // performance.now() time until which a banner or countdown is on screen
  let warnLeft = 0;               // seconds of play a charge warning is still kept up for at the most (0: none is)
  let warnSince = 0;              // performance.now() time at which that warning came up
  let warnHeld = false;           // it has been stopped, at full strength

  // ---- feedback helpers -------------------------------------------------------------------------
  let laneMost = 0;               // the most rows the notice lane has held at once since a run was last started
  /** How many rows the notice lane may show now (laneLimit). */
  function noticeLimit() {
    return laneLimit(isTouch, viewHalfH > viewHalfW, ctx.game === 'campaign', TOAST_SLOTS, config.campaign ? config.campaign.squad.lines.uprightMax : TOAST_SLOTS);
  }

  /**
   * `word` returns the line again in the language in use; a notice from another system has none. `seconds`:
   * how long the row stays, where that is neither a toast's time nor a notice's (a companion's line).
   */
  function toast(message, tone, iconMarkup, word, notice, seconds) {
    if (!message) return null;
    const row = toasts.push(noticeLimit());
    laneMost = Math.max(laneMost, toasts.busy());
    row.word = word || null;
    row.node.dataset.tone = tone === 'warn' || tone === 'info' ? tone : 'good';
    // A notice of the campaign's loudspeaker is a sentence or two: it is set closer and stays longer. A row
    // that held one goes back to the plain toast when it is claimed for anything else.
    const ms = seconds > 0 ? seconds * 1000 : notice ? CH.notice * 1000 : MOTION.toast.ms;
    if (row.ms !== ms) {
      row.ms = ms;
      if (row.anim) row.anim.effect.updateTiming({ duration: ms });
      row.node.classList.toggle('is-notice', !!notice);
    }
    row.parts[0].innerHTML = iconMarkup || '';
    wordToast(row.parts[1], String(message));
    toasts.measure();
    return row;
  }

  /** The rows of what is said in a chapter's last scene, in the language in use. */
  let saidRows = null;
  function wordSaid() {
    if (!saidRows) return;
    for (const row of saidRows) {
      row.words.textContent = row.word ? row.word() : '';
      row.p.hidden = !row.word;
    }
  }

  /** A toast's line: the journey's with the separator that leaves no dot at a line break (E-9), the wave game's as released. */
  function wordToast(node, line) {
    if (ctx.game === 'campaign') setPhrases(node, line);
    else setDotted(node, line);
  }

  function rewordToast(row) {
    if (!row.word) return false;
    wordToast(row.parts[1], row.word());
    return true;
  }

  /** Banners and countdowns take width from the toast column on some layouts, so its lines may wrap anew. */
  function setAnnouncing(on) {
    if (flags.announcing.v === on) return;
    setFlag(flags.announcing, on);
    toasts.measure();
  }

  /**
   * A pop-up's words come from what it counts: the kills of one burst beside the points they brought, or the
   * length of a streak that ended.
   */
  function wordPop(row) {
    popCount.n = row.count;
    if (row.kind === 'end') {
      row.parts[0].textContent = t('hud.pop.streakEnd');
      row.parts[1].textContent = t('hud.pop.streak', popCount);
    } else {
      row.parts[0].textContent = row.count > 1 ? t('hud.pop.kills', popCount) : (row.kind === 'head' ? t('hud.pop.headshot') : '');
    }
    return true;
  }

  function pop(kind, count, points) {
    const row = pops.push();
    row.kind = kind;
    row.count = count;
    row.node.dataset.kind = kind;
    row.parts[1].textContent = kind === 'end' ? '' : `+${formatInt(points)}`;
    wordPop(row);
  }

  /** The red flash is as strong as the hit: a scratch tints the screen, only a heavy blow floods it. */
  function flashHurt(amount) {
    const hurt = anim.hurt;
    if (!hurt) return;
    const peak = HURT_FLASH_MIN + (HURT_FLASH_MAX - HURT_FLASH_MIN) * (amount > 0 ? Math.min(1, amount / HURT_FLASH_FULL) : 0);
    // Engines without KeyframeEffect.setKeyframes keep the full-strength flash for every hit.
    if (peak !== hurtPeak && hurt.effect && typeof hurt.effect.setKeyframes === 'function') {
      hurtPeak = peak;
      hurtFrames[0].opacity = peak;
      hurt.effect.setKeyframes(hurtFrames);
    }
    replay(hurt);
  }

  function wordBanner() {
    const b = bannerNow;
    let main = '';
    let bonus = '';
    let sub = '';
    if (b.kind === 'boss') {
      main = t('hud.banner.boss', { name: t('common.zombie.boss') });
      sub = t('hud.banner.bossWave', { n: b.wave });
    } else if (b.kind === 'wave') {
      main = t('hud.banner.wave', { n: b.wave });
      if (b.total > 0) sub = t('hud.banner.closing', { n: b.total });
    } else if (b.kind === 'clear') {
      main = t('hud.banner.clear');
      if (b.bonus > 0) bonus = `+${formatInt(b.bonus)}`;
      if (b.flawless > 0) sub = t('hud.banner.flawless', { n: formatInt(b.flawless) });
    } else if (b.kind === 'over') {
      main = t('campaign.c2.over');
    } else {
      return;
    }
    bannerText.textContent = main;
    bannerBonus.textContent = bonus;
    bannerSub.textContent = sub;
  }

  /** Show the banner for what bannerNow holds. */
  function banner(kind) {
    halt(anim.count);
    bannerNow.kind = kind;
    bannerEl.dataset.kind = kind;
    wordBanner();
    replay(anim.banner);
    announceUntil = performance.now() + MOTION.banner.ms;
  }

  function wordCount() {
    if (countWave > 0) countLabel.textContent = t('hud.banner.wave', { n: countWave });
  }

  function addArc(x, z) {
    const player = ctx.player;
    if (!player || !player.pos) return;
    const dx = x - player.pos.x;
    const dz = z - player.pos.z;
    if (dx * dx + dz * dz < 0.25) return;          // on top of the player: there is no direction to show
    const bearing = bearingOf(dx, dz, player.yaw || 0);
    const now = performance.now();
    let pick = null;
    for (let i = 0; i < arcs.length; i++) {
      const arc = arcs[i];
      if (arc.until > now) {
        let diff = Math.abs(arc.bearing - bearing);
        if (diff > Math.PI) diff = TAU - diff;
        if (diff < ARC_MERGE) { pick = arc; break; }
      } else if (!pick) {
        pick = arc;
      }
    }
    if (!pick) {
      pick = arcs[0];
      for (let i = 1; i < arcs.length; i++) if (arcs[i].until < pick.until) pick = arcs[i];
    }
    if (!pick) return;
    pick.x = x;
    pick.z = z;
    pick.until = now + ARC_MS;
    aimArc(pick, bearing);
    replay(pick.anim);
  }

  function aimArc(arc, bearing) {
    arc.bearing = bearing;
    const deg = Math.round(bearing * RAD2DEG);
    if (arc.deg !== deg) { arc.deg = deg; arc.node.style.transform = `rotate(${deg}deg)`; }
  }

  /** Drop everything transient (called when a run starts and whenever a full-screen menu opens). */
  function reset() {
    toasts.clear();
    pops.clear();
    halt(anim.banner); halt(anim.count); halt(anim.unlock); halt(anim.bossWarn);
    halt(anim.hit); halt(anim.kill); halt(anim.head); halt(anim.hurt); halt(anim.heal);
    for (let i = 0; i < arcs.length; i++) { halt(arcs[i].anim); arcs[i].until = 0; }
    pendingHit = 0;
    pendingHead = false;
    popAmount = 0;
    popKills = 0;
    popHeads = 0;
    coachLeft = 0;
    coachLine = null;             // a line that is still up in the run comes up again with the next frame
    laneLine = null;              // ... and one that was said into the lane for the seconds it has left
    announceUntil = 0;
    warnLeft = 0;
    warnHeld = false;
    setFlag(flags.coach, false);
    setFlag(flags.announcing, false);
    radar.dirty = true;
    calmCampaign();
  }

  // ---- events → feedback ------------------------------------------------------------------------
  /**
   * The low-health layers follow the player on every frame of play. A screen that stops those updates (the title)
   * or a run that starts from a death has to drop them itself, or the last state stays painted behind it.
   */
  function calmVitalsFx() {
    setFlag(flags.dying, false);
    setFlag(flags.critical, false);
    if (vignetteQ !== 0) { vignetteQ = 0; vignetteEl.style.opacity = 0; }
  }

  /**
   * The parts of the play HUD that keep their last content while opacity hides them (the colour of the hit
   * marker, the words and the tone of the tip, the low-health layer, the bearings of the damage arcs) go back
   * to what a page that has seen no run has. A campaign run calls this when it is left
   * (src/campaign/tidy.js): the wave game after a visit must find the HUD of a fresh page. The wave game
   * never calls it; between its own runs these parts keep their last content, as released.
   */
  function freshPlay() {
    calmVitalsFx();
    vignetteEl.removeAttribute('style');
    setFlag(flags.hitKill, false);
    lastTip = TIP_NONE;
    setFlag(flags.tipOn, false);
    setKey(words.tip, '');
    tipEl.removeAttribute('data-tone');
    for (let i = 0; i < arcs.length; i++) { arcs[i].deg = NaN; arcs[i].node.removeAttribute('style'); }
    // A gun found on the road was announced on the new-weapon plate, which keeps its last words.
    unlockIcon.innerHTML = '';
    setKey(words.unlock, '');
    // A coach line of the run, or the mode's own hint, stood where the first-run hint stands: the hint's own
    // words are back.
    dropCoachLine();
    tellUntil = hintUntil = 0;
    plateUntil = 0;
    // The one word a campaign run says across the screen.
    if (bannerNow.kind === 'over') {
      bannerNow.kind = '';
      halt(anim.banner);
      bannerEl.removeAttribute('data-kind');
      bannerText.textContent = '';
    }
    // Everything the run's own HUD put on the page: its nodes, and with them every word, style and flag on them.
    dropCampaign();
    if (root.classList.length === 0) root.removeAttribute('class');      // a flag that came and went leaves the attribute behind
  }

  /** The first-run hint gives way: it shares its place with the new-weapon plate and, on small screens, the chips. */
  function endCoach() {
    if (coachLeft <= 0) return;
    coachLeft = 0;
    setFlag(flags.coach, false);
  }

  /** The mode is known only once a run has asked for the mouse, and may change with every later request. */
  function syncLookMode() {
    const free = !!ctx.input && ctx.input.mode === 'fallback';
    if (free === freeLook) return;
    freeLook = free;
    if (manualLook) manualLook.hidden = !free;
    if (!isTouch && !roadWords()) coachEl.innerHTML = coachMarkup(false, free);
  }

  // ---- the coach lines of a campaign run ----------------------------------------------------------
  // A run's coach line is shown where the wave game's first-run hint is shown (#hud-coach), one sentence in the
  // place of the hint's entries. The hint, if it is still up, gives way: whoever has come to a line's occasion has
  // found the keys. When the run is left the element holds the hint's own words again (freshPlay).

  /** The hint's element holds words of a campaign run: a coach line's sentence, or the mode's own hint. */
  const roadWords = () => coachEl.classList.contains('is-line') || coachEl.classList.contains('is-road');

  /** One sentence in the hint's element, its parts kept whole where it wraps. */
  function wordSentence(line) {
    const span = document.createElement('span');
    setPhrases(span, line);
    coachEl.textContent = '';
    coachEl.appendChild(span);
  }

  /** The sentence of coach line `line` as this page and this run word it (a run with companions has words of its own). */
  const coachSentence = (line, args) => t(coachKey(line, isTouch, !!(cg && cg.squad)), coachParams(args));

  function wordCoachLine() {
    wordSentence(coachSentence(coachLine, coachArgs));
  }

  /**
   * `line`: the id of the line that is up (the run's snapshot names it), or null. A line the snapshot marks
   * `lane` is read on the ground, where the foot of the screen is the down view's and on a phone the thumbs':
   * it is said into the notice lane, once, for the seconds it has `left`, and the hint's element is not used.
   * When the run takes it back before that (the player stands), its row fades then.
   */
  function showCoachLine(line, args, lane, left) {
    if (lane && line && CG_COACH[line]) {
      if (laneLine !== line) {
        laneLine = line;
        // (The row is worded again when the language changes: by the line it was said for, whatever is up by then.)
        const said = line;
        const word = () => coachSentence(said, args);
        laneWord = word;
        laneRow = toast(word(), 'info', '', word, true, left > 0 ? left : config.campaign.coach.show);
      }
      line = null;
    } else if (laneLine !== null) {
      laneLine = null;
      if (laneRow && laneRow.word === laneWord) toasts.fade(laneRow);
      laneRow = null;
    }
    if (line === coachLine || (line && !CG_COACH[line])) return;
    if (!line) {
      // The sentence stays in the element while it fades; the next line, or freshPlay, replaces it.
      if (coachLeft <= 0) setFlag(flags.coach, false);
      coachLine = null;
      return;
    }
    coachLeft = 0;                // the first-run hint is over
    coachLine = line;
    coachArgs = args || null;
    coachEl.classList.remove('is-road');
    coachEl.classList.add('is-line');
    wordCoachLine();
    setFlag(flags.coach, true);
  }

  function dropCoachLine() {
    coachLine = null;
    coachArgs = null;
    coachEl.classList.remove('is-covered');
    if (!roadWords()) return;      // no words of a run stood here: the hint is as it was
    coachEl.classList.remove('is-line', 'is-road');
    coachEl.innerHTML = coachMarkup(isTouch, freeLook);
  }

  // ---- the first-run hint of a campaign run --------------------------------------------------------
  // A run of the second game has a hint of its own at the foot of its first screen in a page: the keys the mode
  // adds stand in it (campaign.hint.keys, campaign.hint.touch). It stays CH.hint seconds of play whatever is
  // found meanwhile (the wave game's hint ends with the first new gun, which there comes after a wave; on the
  // road a gun lies in the first room). The wave game's hint is the released one, in the first wave run of a page.
  function wordRoadHint() {
    wordSentence(t(CG_HINT[isTouch ? 1 : 0]));
  }

  function startRoadHint() {
    if (roadHintSeen || !CH) return;
    roadHintSeen = true;
    coachEl.classList.remove('is-line');
    coachEl.classList.add('is-road');
    wordRoadHint();
    coachLeft = CH.hint;
    setFlag(flags.coach, true);
    // A coach line waits for the hint to have gone and its fade to be over (CH.hintGap): the hint is no line
    // of the coach's, and the first line is the one about taking what lies in this room, so the wait between
    // two lines is not added to it.
    hintUntil = playTime() + CH.hint + CH.hintGap;
  }

  // ---- whose turn it is on a campaign run's screen ---------------------------------------------------
  // A coach line is a sentence to read: it does not come up, and one that is up is covered, while a toast, the
  // new-weapon plate or the first-run hint is up (src/campaign/coach.js asks telling()). What is up is counted
  // in the run's own time (ctx.state.time, which every step of play moves by the same amount): a run that is
  // played twice with the same steps is told the same lines in the same steps, on any machine.
  const playTime = () => (ctx.state && ctx.state.time > 0 ? ctx.state.time : 0);

  /** Something that tells came up on a campaign run's screen and stays `seconds`. */
  function tellFor(seconds) {
    const until = playTime() + seconds;
    if (until > tellUntil) tellUntil = until;
  }

  /**
   * True while a toast, the new-weapon plate or the first-run hint of a campaign run is up; `what` 'plate': while that
   * plate is; 'sight': the same as without it, but the hint counts for its first CH.hintLeast seconds only (what a
   * line has to say of something that stands before the player now is no use later).
   */
  function telling(what) {
    if (ctx.game !== 'campaign') return false;
    const now = playTime();
    if (what === 'plate') return now < plateUntil;
    return now < tellUntil || now < (what === 'sight' ? hintUntil - CH.hintGap - CH.hint + CH.hintLeast : hintUntil);
  }

  // A line that came up stands where the hint stood.
  events.on('campaign:coach', () => { hintUntil = 0; });

  events.on('game:start', () => {
    reset();
    calmVitalsFx();
    tellUntil = hintUntil = 0;
    if (ctx.game === 'campaign') { startRoadHint(); return; }
    if (!coachSeen) {
      coachSeen = true;
      coachLeft = COACH_TIME;
      setFlag(flags.coach, true);
    }
  });

  events.on('wave:start', (e) => {
    if (!e) return;
    bannerNow.wave = e.wave;
    bannerNow.total = e.total;
    banner(e.isBoss ? 'boss' : 'wave');
  });

  events.on('wave:clear', (e) => {
    if (!e) return;
    // score.onWaveClear folds the flawless bonus into `bonus`; show the two parts separately.
    bannerNow.flawless = e.flawless ? config.score.flawlessBonus : 0;
    bannerNow.bonus = (e.bonus || 0) - bannerNow.flawless;
    banner('clear');
  });

  events.on('wave:countdown', (e) => {
    if (!e) return;
    halt(anim.banner);
    countWave = e.wave;
    wordCount();
    countNum.textContent = e.seconds;
    replay(anim.count);
    announceUntil = performance.now() + COUNT_HOLD_MS;
  });

  events.on('zombie:hit', (e) => {
    if (!marksHit(e)) return;
    const level = e.killed ? 2 : 1;
    if (level > pendingHit) pendingHit = level;
    if (e.headshot) pendingHead = true;
  });

  events.on('score:add', (e) => {
    if (!e || e.reason !== 'kill') return;         // wave bonuses are announced by the banner
    popAmount += e.amount || 0;
    popKills += 1;
    if (e.headshot) popHeads += 1;
  });

  events.on('combo:end', (e) => {
    if (e && e.count >= COMBO_END_SHOWN_FROM) pop('end', e.count, 0);
  });

  events.on('player:hurt', (e) => {
    // The amount is the health actually lost, which the killing blow cuts short at whatever was left:
    // that blow is never a scratch.
    flashHurt(e ? (e.health <= 0 ? HURT_FLASH_FULL : e.amount) : 0);
    if (e && e.sourcePos) addArc(e.sourcePos.x, e.sourcePos.z);
  });

  events.on('player:heal', () => replay(anim.heal));

  events.on('pickup:collect', (e) => {
    if (e && e.label) toast(e.label, 'good', PICKUP_ICON[e.kind], e.word);
  });

  events.on('ui:notify', (e) => {
    if (e) toast(e.text, e.tone, '', e.word);
  });

  events.on('weapon:unlock', (e) => {
    const def = e && config.weapons[e.weaponId];
    if (!def) return;
    unlockIcon.innerHTML = ICON[def.id] || '';
    setKey(words.unlock, `common.weapon.${def.id}`);
    replay(anim.unlock);
    // The wave game's hint gives way to the plate. A campaign run's hint stays its own time (a gun lies in
    // the first room of the road): where the plate is drawn it stands over the foot of the screen, so the hint
    // is covered while the plate is up, its clock stands still, and it is read out afterwards. A coach line of
    // the run waits for the plate, and for a hint that the plate has held up. (The smallest touch layouts leave
    // the plate out, index.html; the style is read once, when a gun is found, not on a frame.)
    if (ctx.game !== 'campaign') { endCoach(); return; }
    const hint = coachLine === null && coachLeft > 0;
    if (getComputedStyle($('hud-unlock')).display !== 'none') {
      plateUntil = playTime() + CH.unlock;
      tellFor(CH.unlock);
      if (hint) hintUntil = playTime() + CH.unlock + coachLeft + CH.hintGap;
    }
  });

  events.on('weapon:dryfire', () => replay(anim.dry));

  // A key for a weapon not found yet, or for a grenade when none is left: the place that shows it missing shakes.
  events.on('weapon:denied', (e) => {
    if (e) replay(e.what === 'grenade' ? anim.noNades : slotShakes[e.index]);
  });

  const bossHere = () => t('hud.boss.here', { name: t('common.zombie.boss') });
  events.on('boss:spawn', () => toast(bossHere(), 'warn', '', bossHere));

  events.on('boss:telegraph', (e) => {
    if (!e) return;
    const slam = e.kind === 'slam';
    setKey(words.bossWarn, slam ? 'hud.boss.slam' : 'hud.boss.charge');
    replay(anim.bossWarn);
    // A slam lands while its warning shows. A charge misses only a player who keeps moving sideways until
    // the boss has arrived, well after the warning would have gone: that one is kept up while the charge
    // lasts (holdBossWarn). The limit is the wind-up and the longest run together, and a little more,
    // because the boss counts each of the two in whole frames.
    const run = config.zombies.boss.charge;
    warnHeld = false;
    warnLeft = slam || !run || !anim.bossWarn ? 0 : (e.duration > 0 ? e.duration : 0) + run.duration + BOSS_WARN_GRACE;
    warnSince = performance.now();
  });

  events.on('resize', (e) => {
    if (!e || !(e.height > 0)) return;
    viewHalfH = e.height / 2;
    if (e.width > 0) viewHalfW = e.width / 2;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--app-w', `${e.width}px`);
    rootStyle.setProperty('--app-h', `${e.height}px`);
    radar.dirty = true;
    toasts.measure();
  });

  // ---- in-game polling --------------------------------------------------------------------------
  function updateVitals(player, state) {
    const max = player.maxHealth > 0 ? player.maxHealth : config.player.maxHealth;
    const hp = player.health > 0 ? player.health : 0;
    const frac = hp / max;
    const alive = player.alive !== false;
    setText(text.hp, Math.ceil(hp));
    setScale(fills.hpFill, frac);
    setScale(fills.hpGhost, frac);
    setFlag(flags.hpLow, frac <= LOW_HEALTH);
    setFlag(flags.critical, alive && frac <= LOW_HEALTH);
    setFlag(flags.dying, !alive || !!state.dying);
    setFlag(flags.xhairOff, !alive);

    const level = frac >= VIGNETTE_FROM ? 0 : 1 - frac / VIGNETTE_FROM;
    const q = Math.round(level * 20);
    if (q !== vignetteQ) { vignetteQ = q; vignetteEl.style.opacity = q / 20; }

    const stamina = player.maxStamina > 0 ? player.stamina / player.maxStamina : 1;
    setScale(fills.stFill, stamina);
    setFlag(flags.spent, stamina < 0.2);
  }

  function updateArsenal(weapons, pickups, player, state) {
    const cur = weapons.current;
    const slots = weapons.slots;
    // While the infinite-ammo power-up runs every gun fires without touching its magazine, so nothing
    // on the readout may call a gun empty or low.
    const free = !!(pickups && pickups.infiniteAmmo);
    if (slots) {
      for (let i = 0; i < slotCells.length; i++) {
        const slot = slots[i];
        if (!slot) continue;
        const cell = slotCells[i];
        setFlag(cell.locked, !slot.unlocked);
        setFlag(cell.active, slot === cur);
        setFlag(cell.dry, !free && slot.unlocked && slot.mag === 0 && slot.reserve === 0);
      }
    }
    const grenades = weapons.grenades > 0 ? weapons.grenades : 0;
    for (let i = 0; i < nadeCells.length; i++) setFlag(nadeCells[i], i < grenades);
    if (!cur || !cur.def) return;

    const def = cur.def;
    if (lastWeaponId !== cur.id) {
      lastWeaponId = cur.id;
      setKey(words.weapon, `common.weapon.${cur.id}`);
    }
    const mag = cur.mag > 0 ? cur.mag : 0;
    const endless = cur.reserve === Infinity;
    const reserve = endless ? 0 : (cur.reserve > 0 ? cur.reserve : 0);
    setText(text.mag, mag);
    setFlag(flags.endless, endless || free);
    if (!endless) setText(text.res, reserve);
    setFlag(flags.free, free);

    if (pipsMag !== mag || pipsSize !== def.magSize) {
      if (pipsSize !== def.magSize) { pipsSize = def.magSize; pipsEl.style.setProperty('--size', pipsSize); }
      pipsMag = mag;
      pipsEl.style.setProperty('--lit', pipsSize > 0 ? (mag / pipsSize).toFixed(4) : '0');
    }

    const reloading = !!cur.reloading;
    const lowMark = Math.max(1, Math.floor(def.magSize * LOW_MAG));
    const canRefill = endless || reserve > 0;
    setFlag(flags.reloading, reloading);
    setFlag(flags.magLow, !free && !reloading && mag <= lowMark);
    const progress = reloading && def.reloadTime > 0 ? 1 - cur.reloadLeft / def.reloadTime : 0;
    setScale(fills.reload, progress);

    let tip = TIP_NONE;
    let low = false;
    if (player && player.alive === false) tip = TIP_NONE;
    else if (reloading) tip = TIP_RELOAD;
    else if (free) tip = TIP_NONE;
    else if (mag === 0) tip = canRefill ? TIP_EMPTY : TIP_OUT;
    else low = mag <= lowMark && canRefill;
    // The low-magazine tip is a nudge, not a status: it shows for a moment each time a gun becomes low
    // (timed on the run clock, so a pause does not use it up) and leaves the warning to the red number.
    if (!low) {
      lowTipGun = null;
    } else {
      const time = state.time > 0 ? state.time : 0;
      if (lowTipGun !== cur.id || time < lowTipFrom) { lowTipGun = cur.id; lowTipFrom = time; }
      if (time - lowTipFrom < LOW_TIP_TIME) tip = TIP_LOW;
    }
    if (tip !== lastTip) {
      lastTip = tip;
      setFlag(flags.tipOn, tip !== TIP_NONE);
      if (tip !== TIP_NONE) {
        setKey(words.tip, tipKeys[tip]);
        tipEl.dataset.tone = TIP_TONE[tip];
      }
    }
    setScale(fills.tipBar, tip === TIP_RELOAD ? progress : 0);
  }

  function updateWave(director) {
    const wave = director.wave > 0 ? director.wave | 0 : 0;
    const resting = director.phase === 'intermission';
    let shown;
    if (resting) shown = director.intermissionLeft > 0 ? Math.ceil(director.intermissionLeft) : 0;
    else shown = director.remaining > 0 ? director.remaining | 0 : 0;
    setFlag(flags.wavePrep, wave === 0);
    setFlag(flags.waveBoss, !resting && !!director.isBoss);
    setText(text.waveNo, wave);
    setKey(words.waveLabel, resting ? (wave === 0 ? 'hud.wave.first' : 'hud.wave.next') : 'hud.wave.left');
    setText(text.waveLeft, shown);
    setKey(words.waveUnit, resting ? 'hud.wave.seconds' : '');
    // The thin line under the plate fills as the wave is cleared.
    const total = director.total > 0 ? director.total : 0;
    setScale(fills.waveBar, resting ? (wave === 0 ? 0 : 1) : (total > 0 ? 1 - shown / total : 0));
  }

  function updateScore(score, state, dt) {
    const target = score.score > 0 ? Math.round(score.score) : 0;
    if (shownScore !== target) {
      if (target < shownScore) {
        shownScore = target;                         // a new run: snap back
      } else if (dt > 0) {
        const step = Math.max(1, Math.ceil((target - shownScore) * Math.min(1, dt * SCORE_ROLL_RATE)));
        shownScore = Math.min(target, shownScore + step);
      }
      if (text.score.v !== shownScore) {
        text.score.v = shownScore;
        text.score.el.textContent = formatInt(shownScore);
      }
    }

    const combo = score.combo > 0 ? score.combo | 0 : 0;
    const on = combo >= COMBO_SHOWN_FROM;
    setFlag(flags.comboOn, on);
    if (on) {
      if (combo !== lastCombo) {
        setText(text.comboCount, combo);
        setText(text.comboMult, `×${(score.multiplier > 0 ? score.multiplier : 1).toFixed(1)}`);
        const tier = combo >= COMBO_TIERS[2] ? 3 : combo >= COMBO_TIERS[1] ? 2 : combo >= COMBO_TIERS[0] ? 1 : 0;
        if (tier !== lastTier) { lastTier = tier; comboEl.dataset.tier = tier; }
        if (combo > lastCombo) replay(anim.comboBump);
      }
      const left = typeof score.comboTimeLeft === 'function' ? score.comboTimeLeft(state.time) : 0;
      setScale(fills.comboBar, left / config.score.comboWindow);
    }
    lastCombo = combo;
  }

  function updateChip(cell, left, duration) {
    const on = left > 0;
    setFlag(cell.on, on);
    if (!on) return;
    setText(cell.secs, Math.ceil(left));
    setScale(cell.bar, duration > 0 ? left / duration : 0);
    setFlag(cell.ending, left <= POWERUP_WARN);
  }

  function updatePowerups(pickups) {
    const list = pickups.powerups;
    let doubleLeft = 0;
    let doubleFor = 0;
    let infiniteLeft = 0;
    let infiniteFor = 0;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (!p || !(p.timeLeft > 0)) continue;
        if (p.kind === 'double') { doubleLeft = p.timeLeft; doubleFor = p.duration; }
        else if (p.kind === 'infinite') { infiniteLeft = p.timeLeft; infiniteFor = p.duration; }
      }
    }
    updateChip(chipDouble, doubleLeft, doubleFor);
    updateChip(chipInfinite, infiniteLeft, infiniteFor);
    if (doubleLeft > 0 || infiniteLeft > 0) endCoach();
  }

  /**
   * Keep the charge warning on screen for as long as the charge lasts. The warning starts like any other and
   * is stopped in its steady stretch; it is let go once the boss is out of its special state (the run struck,
   * ran out, or ended at a wall) and then goes on from where its own clock would be by now: straight into
   * its fade-out after a charge of the usual length, through the rest of its time after a shorter one. The
   * charge is followed on the game's clock, so a pause holds the warning with it and a slow frame rate does
   * not take it away early.
   */
  function holdBossWarn(boss, on, dt, now) {
    warnLeft -= dt;
    const shown = now - warnSince;
    const fadeAt = BOSS_WARN_MS * BOSS_WARN_FADE_AT;
    // A player who is dying has nothing left to dodge, and the slowed clock of the death would keep the
    // warning up at full strength to the end of it: it is let go like a charge that is over.
    const dying = !!(ctx.state && ctx.state.dying);
    if (on && !dying && boss.state === 'special' && warnLeft > 0) {
      if (!warnHeld && shown >= BOSS_WARN_MS * BOSS_WARN_HOLD_AT) {
        warnHeld = true;
        anim.bossWarn.pause();
        if (shown >= fadeAt) anim.bossWarn.currentTime = fadeAt;   // no frame for so long that it faded: back to full strength
      }
      return;
    }
    warnLeft = 0;
    if (!on) halt(anim.bossWarn);                  // the bar is leaving: no warning stays behind in it
    else if (warnHeld) {
      anim.bossWarn.currentTime = shown < fadeAt ? shown : fadeAt;
      anim.bossWarn.play();
    }
    warnHeld = false;
  }

  function updateBoss(boss, dt, now) {
    const on = !!boss && boss.alive !== false && boss.health > 0;
    setFlag(flags.bossOn, on);
    if (warnLeft > 0) holdBossWarn(boss, on, dt, now);
    if (!on) return;
    const frac = boss.maxHealth > 0 ? boss.health / boss.maxHealth : 0;
    setScale(fills.bossFill, frac);
    setScale(fills.bossGhost, frac);
    setText(text.bossPct, Math.max(1, Math.ceil(frac * 100)));
  }

  function updateReticle(weapons) {
    // The gap shows the real cone of fire: project the spread half-angle through the current FOV.
    const spread = typeof weapons.getSpread === 'function' ? weapons.getSpread() : 0;
    const camera = ctx.camera;
    const fov = camera && camera.fov > 0 ? camera.fov : config.player.fov;
    const px = spread > 0 ? Math.tan(spread) / Math.tan(fov * HALF_DEG2RAD) * viewHalfH : 0;
    const q = Math.round((XHAIR_MIN_GAP + Math.min(px, viewHalfH * 0.4)) * 2);   // half-pixel steps
    if (q !== gapQ) { gapQ = q; xhairEl.style.setProperty('--gap', `${q / 2}px`); }
    setFlag(flags.xhairDim, !!(weapons.current && weapons.current.reloading));
    setFlag(flags.scopeOn, !!weapons.scoped);
    setFlag(flags.xhairScoped, !!weapons.scoped);
  }

  /** Show what the event handlers collected since the last frame: at most one marker and one pop-up. */
  function flushFeedback() {
    if (pendingHit > 0) {
      const kill = pendingHit === 2;
      setFlag(flags.hitKill, kill);
      halt(kill ? anim.hit : anim.kill);
      replay(kill ? anim.kill : anim.hit);
      if (pendingHead) replay(anim.head);
      pendingHit = 0;
      pendingHead = false;
    }
    if (popKills > 0) {
      pop(popHeads > 0 ? 'head' : 'kill', popKills, popAmount);
      replay(anim.scoreBump);
      popAmount = 0;
      popKills = 0;
      popHeads = 0;
    }
  }

  /** Keep live damage arcs pointing at their source while the player turns. */
  function updateArcs(player, now) {
    if (!player || !player.pos) return;
    for (let i = 0; i < arcs.length; i++) {
      const arc = arcs[i];
      if (arc.until <= now) continue;
      aimArc(arc, bearingOf(arc.x - player.pos.x, arc.z - player.pos.z, player.yaw || 0));
    }
  }

  function updateCoach(dt, state) {
    if (coachLeft <= 0) return;
    // A campaign run's hint under the new-weapon plate is not being read: its seconds are not spent.
    if (state.mode === 'playing' && !(ctx.game === 'campaign' && playTime() < plateUntil)) coachLeft -= dt;
    if (coachLeft <= 0) setFlag(flags.coach, false);
  }

  // ---- radar ------------------------------------------------------------------------------------
  const radar = {
    canvas: $('hud-radar'),
    g: null,
    palette: readPalette(),
    dirty: true,       // re-measure and redraw on the next update
    clock: 0,
    size: 0,           // backing-store pixels
    k: 1,              // backing-store pixels per design pixel
    // per-draw projection, written by drawRadar and read by plot()
    cx: 0, radius: 0, scale: 0, px: 0, pz: 0, cos: 1, sin: 0,
    // plot() result
    x: 0, y: 0, clamped: false,
  };
  try { radar.g = radar.canvas.getContext('2d'); } catch { radar.g = null; }

  function measureRadar() {
    radar.dirty = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const css = radar.canvas.clientWidth || RADAR_DESIGN_PX;
    const size = Math.round(css * dpr);
    if (size !== radar.size) {
      radar.size = size;
      radar.canvas.width = size;
      radar.canvas.height = size;
    }
    // Blips never shrink below 80% of their design size, however small the radar is drawn.
    radar.k = Math.max(size / RADAR_DESIGN_PX, 0.8 * dpr);
  }

  /** Project a world position onto the radar (up = facing direction); off-range points stick to the rim. */
  function plot(wx, wz) {
    const dx = wx - radar.px;
    const dz = wz - radar.pz;
    let x = (dx * radar.cos - dz * radar.sin) * radar.scale;
    let y = (dx * radar.sin + dz * radar.cos) * radar.scale;
    const limit = radar.radius - 4 * radar.k;
    const d2 = x * x + y * y;
    radar.clamped = d2 > limit * limit;
    if (radar.clamped) {
      const f = limit / Math.sqrt(d2);
      x *= f;
      y *= f;
    }
    radar.x = radar.cx + x;
    radar.y = radar.cx + y;
  }

  function drawBlip(g, shape, r) {
    const x = radar.x;
    const y = radar.y;
    g.beginPath();
    if (shape === 'tri') {
      g.moveTo(x, y - r);
      g.lineTo(x + r * 0.9, y + r * 0.75);
      g.lineTo(x - r * 0.9, y + r * 0.75);
      g.closePath();
      g.fill();
    } else if (shape === 'square') {
      g.rect(x - r, y - r, r * 2, r * 2);
      g.fill();
    } else if (shape === 'diamond') {
      g.moveTo(x, y - r);
      g.lineTo(x + r, y);
      g.lineTo(x, y + r);
      g.lineTo(x - r, y);
      g.closePath();
      g.fill();
    } else if (shape === 'plus') {
      const w = r * 0.38;
      g.rect(x - w, y - r, w * 2, r * 2);
      g.rect(x - r, y - w, r * 2, w * 2);
      g.fill();
    } else if (shape === 'ring') {
      g.arc(x, y, r, 0, TAU);
      g.stroke();
    } else if (shape === 'bolt') {         // a stroke of lightning: the sign on a fuse box
      g.moveTo(x + r * 0.35, y - r);
      g.lineTo(x - r * 0.7, y + r * 0.2);
      g.lineTo(x - r * 0.05, y + r * 0.2);
      g.lineTo(x - r * 0.35, y + r);
      g.lineTo(x + r * 0.7, y - r * 0.25);
      g.lineTo(x + r * 0.05, y - r * 0.25);
      g.closePath();
      g.fill();
    } else {
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
  }

  function drawRadar(player, zombies, pickups) {
    const g = radar.g;
    if (!g || radar.size === 0 || !player.pos) return;
    const pal = radar.palette;
    const size = radar.size;
    const k = radar.k;
    const c = size / 2;
    const R = c - k;
    const yaw = player.yaw || 0;
    radar.cx = c;
    radar.radius = R;
    radar.scale = R / RADAR_RANGE;
    radar.px = player.pos.x;
    radar.pz = player.pos.z;
    radar.cos = Math.cos(yaw);
    radar.sin = Math.sin(yaw);

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, size, size);
    g.globalAlpha = 1;

    // dial, facing wedge, half-range ring
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.fillStyle = pal.dial;
    g.fill();
    g.beginPath();
    g.moveTo(c, c);
    g.arc(c, c, R, -HALF_PI - RADAR_CONE, -HALF_PI + RADAR_CONE);
    g.closePath();
    g.fillStyle = pal.cone;
    g.fill();
    g.lineWidth = k;
    g.strokeStyle = pal.ring;
    g.beginPath();
    g.arc(c, c, R * 0.5, 0, TAU);
    g.stroke();

    // perimeter wall, in world space under the same rotation the blips use
    const bounds = ctx.world && ctx.world.bounds;
    const half = config.arena.half;
    const minX = bounds ? bounds.minX : -half;
    const minZ = bounds ? bounds.minZ : -half;
    const maxX = bounds ? bounds.maxX : half;
    const maxZ = bounds ? bounds.maxZ : half;
    g.save();
    g.beginPath();
    g.arc(c, c, R, 0, TAU);
    g.clip();
    g.translate(c, c);
    g.rotate(yaw);
    g.scale(radar.scale, radar.scale);
    g.translate(-radar.px, -radar.pz);
    g.lineWidth = (1.6 * k) / radar.scale;
    g.strokeStyle = pal.wall;
    g.strokeRect(minX, minZ, maxX - minX, maxZ - minZ);
    g.restore();

    // north tick on the rim (world −Z)
    g.fillStyle = pal.hazard;
    g.beginPath();
    g.arc(c + radar.sin * (R - 2.5 * k), c - radar.cos * (R - 2.5 * k), 1.9 * k, 0, TAU);
    g.fill();

    // loot: crates stay visible at any distance so they can be found
    const loot = pickups && pickups.list;
    if (loot) {
      for (let i = 0; i < loot.length; i++) {
        const item = loot[i];
        if (!item || !item.pos) continue;
        plot(item.pos.x, item.pos.z);
        if (item.kind === 'crate') {
          g.globalAlpha = 1;
          g.strokeStyle = pal.hazard;
          g.lineWidth = 1.6 * k;
          g.strokeRect(radar.x - 3.6 * k, radar.y - 3.6 * k, 7.2 * k, 7.2 * k);
          g.fillStyle = pal.hazard;
          drawBlip(g, 'dot', 1.3 * k);
        } else if (!radar.clamped) {
          const power = item.kind === 'double' || item.kind === 'infinite';
          g.globalAlpha = 1;
          g.fillStyle = power ? pal.hazard : pal.pickup;
          drawBlip(g, item.kind === 'health' ? 'plus' : 'diamond', (item.kind === 'health' ? 3 : 2.5) * k);
        }
      }
    }

    // zombies
    const list = zombies && zombies.list;
    const boss = zombies ? zombies.boss : null;
    if (list) {
      g.lineWidth = 1.5 * k;
      for (let i = 0; i < list.length; i++) {
        const z = list[i];
        if (!z || z === boss || z.alive === false || !z.pos) continue;
        // One that sleeps is not on the radar until it wakes (a campaign's Standers; nothing sleeps in the wave game).
        if (z.dormant === true) continue;
        // One under the ground (the journey's Mole) is there only while its heap of earth travels.
        if (isUnder(z) && !(z.mind.heap > 0)) continue;
        const style = BLIPS[z.type] || BLIPS.walker;
        plot(z.pos.x, z.pos.z);
        g.globalAlpha = radar.clamped ? 0.55 : 1;
        g.fillStyle = style.hazard ? pal.hazard : pal.zombie;
        g.strokeStyle = pal.zombie;
        drawBlip(g, style.shape, style.r * k * (radar.clamped ? 0.8 : 1));
        if (style.hazard) drawBlip(g, 'ring', (style.r + 2) * k);
        // The journey's Gong-Beater is its lantern: a lit dot with a halo.
        if (style.lamp) {
          g.fillStyle = pal.lamp;
          g.strokeStyle = pal.lamp;
          drawBlip(g, 'dot', style.r * k * (radar.clamped ? 0.8 : 1));
          g.globalAlpha *= 0.6;
          drawBlip(g, 'ring', (style.r + 2.4) * k * (radar.clamped ? 0.8 : 1));
        }
      }
    }
    if (boss && boss.alive !== false && boss.pos) {
      plot(boss.pos.x, boss.pos.z);
      g.globalAlpha = 1;
      g.fillStyle = pal.boss;
      drawBlip(g, 'dot', 5.4 * k);
      g.strokeStyle = pal.self;
      g.lineWidth = 1.4 * k;
      drawBlip(g, 'ring', 7.6 * k);
    }

    // the fuse box that is wanted, while a lamp of its zone is out: on the rim when it is farther off
    if (cgNow.box) {
      plot(cgNow.box.x, cgNow.box.z);
      g.globalAlpha = 1;
      g.fillStyle = pal.hazard;
      g.strokeStyle = pal.outline;
      g.lineWidth = 1.4 * k;
      drawBlip(g, 'bolt', 6.5 * k);
      g.stroke();
      g.fill();
    }

    // the companions of a campaign run: each their shape in their colour; one who is down in a red ring
    const mates = cgNow.squad;
    if (mates) {
      g.lineWidth = k;
      for (let i = 1; i < mates.length; i++) {
        const m = mates[i];
        const mark = SQUAD_MARKS[m.id];
        if (!mark || m.dead === true) continue;
        plot(m.x, m.z);
        g.globalAlpha = radar.clamped ? 0.65 : 1;
        g.fillStyle = mateColours[m.id];
        g.strokeStyle = pal.outline;
        drawBlip(g, mark.shape, SH.radar.r * k * (radar.clamped ? 0.8 : 1));
        g.stroke();
        if (m.down === true) {
          g.strokeStyle = pal.zombie;
          g.lineWidth = 1.5 * k;
          drawBlip(g, 'ring', (SH.radar.r + 2.6) * k);
          g.lineWidth = k;
        }
      }
    }

    // the player: an arrowhead at the centre
    g.globalAlpha = 1;
    g.beginPath();
    g.moveTo(c, c - 5.2 * k);
    g.lineTo(c + 3.8 * k, c + 4 * k);
    g.lineTo(c, c + 2 * k);
    g.lineTo(c - 3.8 * k, c + 4 * k);
    g.closePath();
    g.fillStyle = pal.self;
    g.fill();
    g.lineWidth = k;
    g.strokeStyle = pal.outline;
    g.stroke();
  }

  function updateRadar(dt, player) {
    radar.clock += dt;
    if (!radar.dirty && radar.clock < RADAR_INTERVAL) return;
    radar.clock = 0;
    if (radar.dirty) measureRadar();
    drawRadar(player, ctx.zombies, ctx.pickups);
  }

  // ---- the play HUD of a campaign run -------------------------------------------------------------
  // What a run of the second game shows of its own: the objective and its arrow, the prompt of the thing in
  // reach with its ring, the medicine box, the view of a player who is down, a tide's warning, the gate's
  // counter and the loudspeaker's notices and bracket, and the toasts of a checkpoint and of things taken.
  //
  // Where it comes from: one campaign.snapshot() a frame (updateCampaign) for everything that lasts, and the
  // run's events for everything that happens once. Like the rest of this file it writes to a node only when
  // what the node shows has changed.
  //
  // Its nodes are not in the page until a campaign run needs them, and freshPlay() takes them out again:
  // after a visit the wave game finds the HUD of a fresh page (the rig compares the two, element by element).
  const CH = config.campaign ? config.campaign.hud : null;
  const SH = config.campaign ? config.campaign.squadHud : null;
  const GONG = config.campaign && config.campaign.specials ? config.campaign.specials.gong : null;
  // The companions' colours for the radar's canvas, from the same numbers the figures' lamps have.
  const mateColours = {};
  if (config.campaign) for (const id of SQUAD_ORDER) mateColours[id] = `#${config.campaign.squadLook.colours[id].toString(16).padStart(6, '0')}`;
  const HOW_KEYS = isTouch ? ['campaign.prompt.touchHold', 'campaign.prompt.touchStill'] : ['campaign.prompt.hold', 'campaign.prompt.still'];
  const DOWN_BOX_KEY = isTouch ? 'campaign.down.touchBox' : 'campaign.down.box';
  const MOLE = config.campaign && config.campaign.specials ? config.campaign.specials.mole.hud : null;
  const eyeAt = { x: 0, z: 0, yaw: 0 };     // scratch: the player as the Mole's arc asks for them
  const MATE_GIVE_KEY = isTouch ? 'campaign.mate.touchGiveHow' : 'campaign.mate.giveHow';       // squad: rules
  let cg = null;                  // the nodes and cells while a campaign run has them on the page; null otherwise
  // What those nodes show now, as the numbers and keys it was made from.
  const cgNow = {
    goalKey: '', goalWho: '', goalPlace: '', goalZh: '', goalEn: '', goalN: -1, goalStep: -1, goalSteps: 0, goalSecs: -1, arrowDeg: NaN,
    act: '', breakLeft: 0, wordKey: '', wordLeft: 0,
    tideSide: '', tideLeft: 0, tideDeg: NaN,
    notchLeft: 0, barMax: 0, capQ: -1,
    markOn: false, markX: NaN, markY: NaN, markS: NaN, speakerOf: null, speaker: null,
    pinOn: false, pinX: NaN, pinY: NaN, edgeOn: false, edgeX: NaN, edgeY: NaN, edgeDeg: NaN,
    downKey: '', downN: -1, downDeg: NaN, downArrow: false, giveOn: false, downWho: '',
    squad: null,                  // snapshot().squad of a run with companions, as the last frame had it; null otherwise
    box: null,                    // the fuse box that is wanted near the player ({x, z, ...} of snapshot().specials.snuffer), or null
    useWho: '',                   // the companion in reach, as 'campaign:use' last named them
    mateKey: '', mateWho: '',     // what the prompt's verb names while it names a companion
    healWho: '',                  // the companion the medicine box is being held for ('campaign:heal' start with `whom`), or ''
    healWord: '',                 // whom the medicine's ring names now
    comingWho: '', comingN: 0,    // who is on the way to the player, and from how many metres ('campaign:squad:coming')
    liftBy: '', liftAll: 0, liftLeft: 0,      // who has a hand on the player, the seconds it takes and those left ('campaign:squad:lift')
    mateLine: '', mateWord: '', mateN: -1,    // the down view's line about the companions: its key, who it names, the metres
    retry: false,                 // the run that is being started is a retry (the ui:start that began it says so)
    covered: false,               // the coach line that is up is covered: something else is telling
    unlocked: false,              // a gun taken in this step was a new one: its plate says so, and no toast
    mole: '',                     // what the Mole does to the player: 'crack', 'hold', '' (moleOnMe)
  };
  const downParams = { n: 0, name: '' };    // scratch parameters of the down view's lines
  const stripNow = { state: '', fill: 0 };  // scratch: what the strip of film shows (stripOf)
  const plateNow = { state: '', fill: 0, secs: -1, box: false };      // scratch: what a plate shows (plateOf)
  const cgSquare = { x: 0, y: 0, size: 0, depth: 0 };   // scratch: the loudspeaker's bracket as the gate part has it (showMark)
  const seen = { x: 0, y: 0, depth: 0, scale: 0 };      // scratch: where a point of the world stands on the screen (project)
  const cgLater = [];             // toasts of the moment a run is entered, which the start of the run would clear: shown after it
  const goalParams = { place: '', n: 0, step: 0, steps: 0, time: '', who: '' };      // scratch parameters of the objective's line

  function ringCell(node) { return { el: node, v: -1 }; }
  function setRing(cell, fraction) {
    const f = fraction > 0 ? (fraction < 1 ? fraction : 1) : 0;
    const q = Math.round(f * CG_RING_STEPS);
    if (cell.v !== q) { cell.v = q; cell.el.style.strokeDasharray = `${q} ${CG_RING_STEPS}`; }
  }

  function buildCampaign() {
    const parts = campaignMarkup(isTouch);
    root.querySelector('.fx').insertAdjacentHTML('beforeend', parts.fx);
    $('hud-wave').insertAdjacentHTML('afterend', parts.goal);
    // Before the tip, not after it: the style sheet has rules for the hint that follows the tip directly.
    $('hud-tip').insertAdjacentHTML('beforebegin', parts.act);
    $('hud-hp').insertAdjacentHTML('afterend', parts.med);
    $('hud-hp-heal').insertAdjacentHTML('afterend', parts.cap);
    const nodes = [$('cg-tide'), $('cg-mark'), $('cg-pin'), $('cg-edge'), $('cg-goal'), $('cg-act'), $('cg-med'), $('cg-cap')];
    for (let i = 0; i < nodes.length; i++) localize(nodes[i]);
    cg = {
      nodes,
      goalOn: flagCell($('cg-goal'), 'is-on'), goalHold: flagCell($('cg-goal'), 'is-hold'), arrowOff: flagCell($('cg-arrow'), 'is-off'),
      goalText: $('cg-goal-text'), arrow: $('cg-arrow'),
      act: $('cg-act'),
      verb: keyCell($('cg-verb')), how: keyCell($('cg-how')), healVerb: keyCell($('cg-heal-verb')), refused: flagCell($('cg-use'), 'is-refused'), breaking: flagCell($('cg-use'), 'is-breaking'),
      useRing: ringCell($('cg-use-ring')), healRing: ringCell($('cg-heal-ring')), downRing: ringCell($('cg-down-ring')),
      word: keyCell($('cg-word-text')),
      downFill: scaleCell($('cg-down-fill')), downSecs: textCell($('cg-down-secs')), downWay: $('cg-down-way'),
      downHealing: flagCell($('cg-down'), 'is-healing'), downLast: flagCell($('cg-down'), 'is-last'),
      downArrow: $('cg-down-arrow'), downArrowOn: flagCell($('cg-down-arrow'), 'is-on'),
      giveOn: flagCell($('cg-down-give'), 'is-on'), giveRing: ringCell($('cg-give-ring')),
      notch: $('cg-down-notch'), notchOn: flagCell($('cg-down-notch'), 'is-on'),
      medN: textCell($('cg-med-n')), medNone: flagCell($('cg-med'), 'is-none'), medUsing: flagCell($('cg-med'), 'is-using'), medWaits: flagCell($('cg-med'), 'is-waiting'),
      medShake: oneShot($('cg-med'), MOTION.dry, calm),
      cap: $('cg-cap'),
      tide: $('cg-tide'), tideOn: flagCell($('cg-tide'), 'is-on'),
      mark: $('cg-mark'), markOn: flagCell($('cg-mark'), 'is-on'),
      pin: $('cg-pin'), pinOn: flagCell($('cg-pin'), 'is-on'),
      edge: $('cg-edge'), edgeOn: flagCell($('cg-edge'), 'is-on'), edgeArrow: $('cg-edge-arrow'),
    };
  }

  /**
   * The companions' nodes go into the page when a run has companions: the plates where the wave game has its
   * score, the trouble arcs among the full-screen feedback, and in the down view the line that says who comes.
   */
  function buildSquad(list) {
    const ids = SQUAD_ORDER.filter((id) => list.some((m) => m.id === id));
    const parts = squadMarkup(ids);
    root.querySelector('.fx').insertAdjacentHTML('beforeend', parts.fx);
    $('cg-goal').insertAdjacentHTML('afterend', parts.plates);
    $('cg-down').querySelector('.cg-down-head').insertAdjacentHTML('afterend', parts.down);
    const by = {};
    const nodes = [$('cg-mates'), $('cg-down-mate')];
    for (const id of ids) {
      const plate = $(`cg-mate-${id}`);
      const arc = $(`cg-arc-${id}`);
      nodes.push(arc);
      by[id] = {
        plate, state: 'up', fill: scaleCell($(`cg-mate-${id}-fill`)), secs: textCell($(`cg-mate-${id}-secs`)), box: flagCell(plate, 'has-box'),
        help: $(`cg-mate-${id}-help`), helper: '',
        arc, tip: arc.querySelector('.cg-arc-tip'), arcOn: flagCell(arc, 'is-on'), deg: NaN,
      };
    }
    // The room the plates take is the style sheet's to leave: it knows a run with companions by this.
    root.dataset.squad = String(ids.length);
    cg.squad = {
      nodes, by, n: ids.length,
      mateOn: flagCell($('cg-down-mate'), 'is-on'), mateWho: $('cg-down-who'), mateText: $('cg-down-mate-text'), downMates: flagCell($('cg-down'), 'has-mate'),
    };
  }

  function dropSquad() {
    if (cg && cg.squad) {
      for (let i = 0; i < cg.squad.nodes.length; i++) cg.squad.nodes[i].remove();
      cg.squad = null;
    }
    delete root.dataset.squad;
    cgNow.squad = null;
    cgNow.box = null;
    cgNow.mateLine = ''; cgNow.mateWord = ''; cgNow.mateN = -1;
  }

  /** The Mole's nodes go into the page when one first comes for the player, and out of it with the run. */
  function buildMole() {
    const parts = moleMarkup();
    root.querySelector('.fx').insertAdjacentHTML('beforeend', parts.fx);
    $('cg-act').insertAdjacentHTML('beforeend', parts.act);
    $('cg-med').insertAdjacentHTML('afterend', parts.leg);
    const feet = $('cg-feet');
    const arc = $('cg-burrow');
    cg.mole = {
      nodes: [feet, arc, $('cg-held'), $('cg-leg')], feet, arc, held: $('cg-held'), arcOn: flagCell(arc, 'is-on'), legOn: flagCell($('cg-leg'), 'is-on'),
      bar: flagCell(root.querySelector('.hp-bar'), 'is-held'), claw: $('cg-feet-claw'), ring: ringCell($('cg-held-ring')), title: keyCell($('cg-held-title')), how: keyCell($('cg-held-how')), deg: NaN, side: NaN,
    };
  }

  function dropMole() {
    cgNow.mole = '';
    if (!cg || !cg.mole) return;
    setFlag(cg.mole.bar, false);
    for (let i = 0; i < cg.mole.nodes.length; i++) cg.mole.nodes[i].remove();
    cg.mole = null;
  }

  /**
   * The Mole and the player: the ring at their feet, the leg on their own bar, and the arc. What they can do about
   * it stands in the prompt's place (showAct). `row`: snapshot().specials.mole, null in a run without one.
   */
  function showMole(row, player) {
    const state = moleOnMe(row);
    eyeAt.x = player.pos ? player.pos.x : 0;
    eyeAt.z = player.pos ? player.pos.z : 0;
    eyeAt.yaw = player.yaw || 0;
    const deg = moleArc(row, eyeAt, MOLE);
    if (!cg.mole) {
      if (state === '' && deg === null) return;
      buildMole();
    }
    const c = cg.mole;
    setFlag(c.arcOn, deg !== null);
    if (deg !== null && deg !== c.deg) { c.deg = deg; c.arc.style.transform = `rotate(${deg}deg)`; }
    if (state !== cgNow.mole) {
      cgNow.mole = state;
      c.feet.dataset.state = state;
      c.held.dataset.state = state;
      setFlag(c.legOn, state === 'hold');
      setFlag(c.bar, state === 'hold');
    }
    if (state === '') return;
    if (state === 'hold') {
      // The ring is seen from above: its far edge is ahead of the player, its near edge behind them.
      const side = troubleDeg(eyeAt.x, eyeAt.z, eyeAt.yaw, row.x, row.z, MOLE.step, 0) || 0;
      if (side !== c.side) {
        c.side = side;
        const a = side / RAD2DEG;
        c.claw.setAttribute('transform', `translate(${(110 + 62 * Math.sin(a)).toFixed(1)} ${(38 - 19 * Math.cos(a)).toFixed(1)})`);
      }
    }
    setRing(c.ring, row.all > 0 ? row.left / row.all : 0);
    setKey(c.title, `campaign.mole.${state}`);
    // (Nobody can come and kick when no companion stands: then the line does not say that somebody will.)
    setKey(c.how, state === 'crack' ? 'campaign.mole.crackHow' : helpStands(cgNow.squad) ? 'campaign.mole.holdHow' : 'campaign.mole.holdAlone');
  }

  /** The Gong-Beater's nodes go into the page when a run has one, and out of it with the run. */
  function buildGong() {
    const parts = gongMarkup(GONG.brass.rings);
    root.querySelector('.fx').insertAdjacentHTML('beforeend', parts.fx);
    root.querySelector('.reticle').insertAdjacentHTML('beforeend', parts.at);
    const arc = $('cg-toll');
    const bell = $('cg-bell');
    cg.gong = {
      nodes: [arc, bell], arc, bell, flash: oneShot(arc, { ...MOTION.toll, ms: GONG.hud.show * 1000 }, calm),
      seenOn: flagCell(arc, 'is-on'), loud: flagCell(arc, 'is-loud'), bellOn: flagCell(bell, 'is-on'), whole: flagCell(bell, 'is-head'), rang: flagCell(bell, 'is-rung'),
      pips: Array.from(bell.querySelectorAll('.cg-pip')), rung: 0, waves: 1, deg: NaN, left: 0, x: 0, z: 0,
    };
  }

  function dropGong() {
    if (!cg || !cg.gong) return;
    halt(cg.gong.flash);
    for (let i = 0; i < cg.gong.nodes.length; i++) cg.gong.nodes[i].remove();
    cg.gong = null;
  }

  /** The film's nodes go into the page when a run plays before a sheet, and out of it with the run. */
  function buildFilm() {
    const parts = filmMarkup();
    $('cg-goal').insertAdjacentHTML('beforeend', parts.strip);
    $('cg-med').insertAdjacentHTML('afterend', parts.carry);
    root.insertAdjacentHTML('beforeend', parts.badge);
    const badge = $('cg-mate-carry');
    badge.remove();               // it hangs on the plate of whoever carries, and nowhere while nobody does
    cg.film = { nodes: [$('cg-film'), $('cg-carry'), badge], strip: $('cg-film'), lit: $('cg-film-lit'), carry: $('cg-carry'), badge, state: 'play', fill: -1, own: '', theirs: '', who: '' };
    root.dataset.film = '1';
  }

  function dropFilm() {
    delete root.dataset.film;
    if (!cg || !cg.film) return;
    for (let i = 0; i < cg.film.nodes.length; i++) cg.film.nodes[i].remove();
    cg.film = null;
  }

  /** The strip of film, and what somebody carries for it: on the player's own row, or on the plate of the companion who has it. */
  function showFilm(film) {
    if (!film) { if (cg.film) dropFilm(); return; }
    if (!cg.film) buildFilm();
    const c = cg.film;
    const s = stripOf(film, config.campaign.film.tell.road, stripNow);
    if (s.state !== c.state) { c.state = s.state; c.strip.dataset.state = s.state; }
    const fill = Math.ceil(s.fill * CG_STRIP);
    if (fill !== c.fill) { c.fill = fill; c.lit.style.clipPath = `inset(0 ${(100 - fill * 100 / CG_STRIP).toFixed(2)}% 0 0)`; }
    const held = film.carries;
    const own = held && held.who === CG_YOU ? held.what : '';
    if (own !== c.own) { c.own = own; c.carry.innerHTML = own ? CG_ICON[own] : ''; }
    const who = held && held.who !== CG_YOU && cg.squad && cg.squad.by[held.who] ? held.who : '';
    const what = who ? held.what : '';
    if (who !== c.who) { c.who = who; if (who) cg.squad.by[who].plate.querySelector('.cg-mate-end').prepend(c.badge); else c.badge.remove(); }
    if (what !== c.theirs) { c.theirs = what; c.badge.innerHTML = what ? CG_ICON[what] : ''; }
  }

  /** The run's own HUD leaves the page, and nothing of what it showed is remembered. */
  function dropCampaign() {
    dropFilm();
    dropSquad();
    dropMole();
    dropGong();
    if (cg) {
      halt(cg.medShake);
      for (let i = 0; i < cg.nodes.length; i++) cg.nodes[i].remove();
      cg = null;
    }
    calmCampaign();
    cgNow.goalKey = ''; cgNow.goalWho = ''; cgNow.goalPlace = ''; cgNow.goalZh = ''; cgNow.goalEn = '';
    cgNow.goalN = -1; cgNow.goalStep = -1; cgNow.goalSteps = 0; cgNow.goalSecs = -1; cgNow.arrowDeg = NaN;
    cgNow.act = ''; cgNow.barMax = 0; cgNow.capQ = -1;
    cgNow.markOn = false; cgNow.markX = NaN; cgNow.markY = NaN; cgNow.markS = NaN; cgNow.speakerOf = null; cgNow.speaker = null;
    cgNow.pinOn = false; cgNow.pinX = NaN; cgNow.pinY = NaN; cgNow.edgeOn = false; cgNow.edgeX = NaN; cgNow.edgeY = NaN; cgNow.edgeDeg = NaN;
    cgNow.downKey = ''; cgNow.downN = -1; cgNow.downDeg = NaN; cgNow.downArrow = false; cgNow.giveOn = false; cgNow.downWho = '';
    cgNow.useWho = ''; cgNow.mateKey = ''; cgNow.mateWho = ''; cgNow.healWho = '';
    cgNow.retry = false;
    cgNow.covered = false;
    cgLater.length = 0;
  }

  /** Whatever of it is on a clock ends: a run begins (reset() calls this; in a wave run there is nothing to end). */
  function calmCampaign() {
    cgNow.breakLeft = 0;
    cgNow.wordKey = '';
    cgNow.wordLeft = 0;
    cgNow.tideSide = '';
    cgNow.tideLeft = 0;
    cgNow.tideDeg = NaN;
    cgNow.notchLeft = 0;
    cgNow.unlocked = false;
    cgNow.comingWho = ''; cgNow.comingN = 0;
    cgNow.liftBy = ''; cgNow.liftAll = 0; cgNow.liftLeft = 0;
    if (!cg) return;
    setFlag(cg.breaking, false);
    setFlag(cg.notchOn, false);
    setFlag(cg.tideOn, false);
    if (cg.gong) { cg.gong.left = 0; halt(cg.gong.flash); setFlag(cg.gong.seenOn, false); setFlag(cg.gong.bellOn, false); }
  }

  function wordGoal() {
    if (!cg || !cgNow.goalKey) return;
    goalParams.place = getLanguage() === 'zh' ? cgNow.goalZh : cgNow.goalEn;
    goalParams.n = cgNow.goalN;
    goalParams.step = cgNow.goalStep;
    goalParams.steps = cgNow.goalSteps;
    goalParams.time = formatClock(cgNow.goalSecs);
    goalParams.who = namesOf(cgNow.goalWho);
    setPhrases(cg.goalText, t(cgNow.goalKey, goalParams));
  }

  /** The objective: one line, and an arrow turned to where the way goes as the view sees it. */
  function showGoal(guide, yaw) {
    const key = guide && guide.key ? guide.key : '';
    setFlag(cg.goalOn, key !== '');
    if (!key) return;
    const a = guide.args || goalParams;
    const place = guide.place ? guide.place.id : '';
    const n = a.n >= 0 ? a.n : -1;
    const step = a.step >= 0 ? a.step : -1;
    const secs = a.seconds >= 0 ? a.seconds : -1;
    const who = a.who || '';
    if (who !== cgNow.goalWho || key !== cgNow.goalKey || place !== cgNow.goalPlace || n !== cgNow.goalN || step !== cgNow.goalStep || secs !== cgNow.goalSecs) {
      cgNow.goalKey = key;
      cgNow.goalWho = who;
      cgNow.goalPlace = place;
      cgNow.goalZh = guide.place ? guide.place.zh : '';
      cgNow.goalEn = guide.place ? guide.place.en : '';
      cgNow.goalN = n;
      cgNow.goalStep = step;
      cgNow.goalSteps = a.steps > 0 ? a.steps : 0;
      cgNow.goalSecs = secs;
      wordGoal();
    }
    // While the gate is held the line is its counter: the plate says so by its colour.
    setFlag(cg.goalHold, guide.id === 'hold' || guide.id === 'pass' || BUS_GOALS.has(guide.id) || FILM_HOLDS.has(guide.id));
    const still = !(typeof guide.bearing === 'number');
    setFlag(cg.arrowOff, still);
    if (still) return;
    // The bearing is a yaw (positive turns left); the arrow is turned the way a hand of a clock is.
    let deg = Math.round((yaw - guide.bearing) * RAD2DEG / CG_ARROW_STEP) * CG_ARROW_STEP % 360;
    if (deg < 0) deg += 360;
    if (deg !== cgNow.arrowDeg) { cgNow.arrowDeg = deg; cg.arrow.style.transform = `rotate(${deg}deg)`; }
  }

  /**
   * Why the thing in reach refuses, as a key of the string table, or '' when it does not. The use part gives
   * the reason's short name (`refused`: 'outside', 'doorway'; src/campaign/use.js), and the words are under
   * 'campaign.use.<reason>'.
   */
  function refusalKey(thing) {
    return thing.refused ? `campaign.use.${thing.refused}` : '';
  }

  /** The down view's line: a key of the string table, with the metres to the box where it names them. */
  function wordDown() {
    if (!cg) return;
    downParams.n = cgNow.downN;
    downParams.name = cgNow.downWho ? t(`campaign.squad.name.${cgNow.downWho}`) : '';
    if (cgNow.downKey) setPhrases(cg.downWay, t(cgNow.downKey, downParams));
    else cg.downWay.textContent = '';
    wordDownMate();
  }

  /** The down view's line about the companions: who is on the way, from how far; or that nobody can come. */
  function wordDownMate() {
    if (!cg || !cg.squad) return;
    downParams.n = cgNow.mateN;
    downParams.name = cgNow.mateWord ? t(`campaign.squad.name.${cgNow.mateWord}`) : '';
    cg.squad.mateText.textContent = cgNow.mateLine ? t(cgNow.mateLine, downParams) : '';
  }

  /** A line of the string table that names companions ('{who}'), written into a cell of setKey: worded when it, they or the language change. */
  function wordNamed(cell, key, who) {
    const said = `${key} ${who} ${getLanguage()}`;
    if (cell.v === said) return;
    cell.v = said;
    cell.el.removeAttribute('data-i18n');
    cell.el.textContent = t(key, { who: namesOf(who) });
  }

  /** The prompt's verb for a companion in reach, with their name (promptOnMate): worded when it changes. */
  function wordMate(verb, who) {
    if (cg.verb.v === CG_MATE && cgNow.mateKey === verb && cgNow.mateWho === who) return;
    cg.verb.v = CG_MATE;
    cgNow.mateKey = verb;
    cgNow.mateWho = who;
    cg.verb.el.removeAttribute('data-i18n');
    cg.verb.el.textContent = promptOnMate(verb, who);
  }

  /**
   * What the hand is doing, under the crosshair. One thing at a time, the most pressing first: the view of a
   * player who is down; the medicine box being used; the Mole that cracks the ground under them or has them by the
   * legs; the thing in reach, with its ring (a ring that broke is kept up for the moment it takes to empty); a
   * refusal's word alone.
   */
  function showAct(use, survivor, dt, player) {
    const down = !!survivor && survivor.down === true && !survivor.dead;
    const healing = !!survivor && survivor.healing === true;
    if (cgNow.wordLeft > 0) { cgNow.wordLeft -= dt; if (cgNow.wordLeft <= 0) cgNow.wordKey = ''; }
    if (cgNow.breakLeft > 0) { cgNow.breakLeft -= dt; if (cgNow.breakLeft <= 0) setFlag(cg.breaking, false); }
    const thing = use && use.id ? use : null;
    const act = down ? 'down' : healing ? 'heal' : cgNow.mole ? 'held' : thing || cgNow.breakLeft > 0 ? 'use' : cgNow.wordKey ? 'word' : '';
    if (act !== cgNow.act) { cgNow.act = act; cg.act.dataset.show = act; }

    if (thing) {
      // A companion in reach is named: to lift them, or to give them medicine ('campaign:use' with kind 'mate').
      // The box is given with the heal control, not with the use control: the line under the name says which.
      // (The Mole that has one is kicked off with the use control, and named with whom it has.)
      const mate = thing.kind === 'mate' || thing.kind === 'kick';
      // At the bus's door the words name who is to drive, or who still lies on the ground (src/campaign/bus.js).
      const names = !mate && thing.who ? thing.who : '';
      if (mate) wordMate(thing.verb, thing.who || cgNow.useWho);
      else if (names) wordNamed(cg.verb, thing.verb, names);
      else setKey(cg.verb, thing.verb || '');
      // How it is worked; or why it refuses; or, for a moment, why the medicine box did.
      const why = refusalKey(thing) || cgNow.wordKey;
      if (names && thing.refused) wordNamed(cg.how, why, names);
      else setKey(cg.how, why || (mate && thing.verb === 'give' ? MATE_GIVE_KEY : HOW_KEYS[thing.still ? 1 : 0]));
      setFlag(cg.refused, !!why);
    }
    setRing(cg.useRing, thing ? use.progress : 0);
    setRing(cg.healRing, healing && !down ? survivor.heal : 0);
    // Whose medicine it is: the player's own ("Using medicine"), or the companion's it is held for, by name.
    if (act === 'heal') {
      const whom = SQUAD_MARKS[cgNow.healWho] ? cgNow.healWho : '';
      if (!whom) { cgNow.healWord = ''; setKey(cg.healVerb, 'campaign.med.using'); }
      else if (cg.healVerb.v !== CG_MATE || cgNow.healWord !== whom) {
        cg.healVerb.v = CG_MATE;
        cgNow.healWord = whom;
        cg.healVerb.el.removeAttribute('data-i18n');
        cg.healVerb.el.textContent = promptOnMate('giving', whom);
      }
    }
    if (act === 'word') setKey(cg.word, cgNow.wordKey);

    if (cgNow.notchLeft > 0) { cgNow.notchLeft -= dt; if (cgNow.notchLeft <= 0) setFlag(cg.notchOn, false); }
    if (!down) return;
    cgNow.barMax = survivor.barMax > 0 ? survivor.barMax : 0;
    setScale(cg.downFill, cgNow.barMax > 0 ? survivor.bar / cgNow.barMax : 0);
    setText(cg.downSecs, Math.ceil(survivor.bar > 0 ? survivor.bar : 0));
    setFlag(cg.downLast, survivor.bar <= cgNow.barMax * LOW_HEALTH);
    // What the companions do about it (downWord): one has a hand on the player, and the ring is theirs, with
    // their name; or one is on the way, or nobody can come, and a line of its own says so.
    if (cgNow.liftLeft > 0) cgNow.liftLeft = Math.max(0, cgNow.liftLeft - dt);
    const mates = downWord(cgNow.squad, cgNow.comingWho, cgNow.liftBy);
    const lifted = mates === 'lifting' && !healing;
    const stagedLift = ctx.debug && ctx.debug.hudStage && ctx.debug.hudStage.lift >= 0 ? ctx.debug.hudStage.lift : -1;
    setFlag(cg.downHealing, healing || lifted);
    setRing(cg.downRing, healing ? survivor.heal : lifted ? (stagedLift >= 0 ? stagedLift : cgNow.liftAll > 0 ? 1 - cgNow.liftLeft / cgNow.liftAll : 0) : 0);
    if (cg.squad) {
      const line = mates === 'coming' ? 'campaign.squad.down.coming' : mates === 'nobody' ? 'campaign.squad.down.nobody' : '';
      const word = mates === 'coming' ? cgNow.comingWho : '';
      const metres = mates === 'coming' ? comingMetres(cgNow.comingN, cgNow.squad, word, player.pos ? player.pos.x : 0, player.pos ? player.pos.z : 0) : -1;
      if (line !== cgNow.mateLine || word !== cgNow.mateWord || metres !== cgNow.mateN) {
        if (word !== cgNow.mateWord) cg.squad.mateWho.innerHTML = word ? shapeMarkup(word) : '';
        cgNow.mateLine = line;
        cgNow.mateWord = word;
        cgNow.mateN = metres;
        wordDownMate();
      }
      setFlag(cg.squad.mateOn, line !== '');
      setFlag(cg.squad.downMates, line !== '');
    }
    // The way out: the box that is carried; or one that lies within a crawl, with its metres and an arrow turned
    // to it as the view sees it; or none, and then the way out of the try, held like anything else.
    // While a companion is on their feet the way up is their hand: the box, carried or lying near, does not
    // stand the player up then (the heal control is refused), and no box is named. Until the one who comes is
    // known by name the line says that help is coming.
    const helped = helpStands(cgNow.squad);
    let key = healing ? 'campaign.med.using' : lifted ? 'campaign.squad.down.lifting' : helped ? (mates === '' ? 'campaign.med.wait' : '') : DOWN_BOX_KEY;
    let n = -1;
    let arrow = false;
    let give = false;
    const who = lifted ? cgNow.liftBy : '';
    if (!healing && !lifted && !helped && !(survivor.boxes > 0)) {
      // What a player who is down and carries no box can crawl to is the survivor part's answer
      // (snapshot().survivor.reach: {box: {x, z, metres, bearing} | null, giveUp: {offered, ring}}).
      const reach = survivor.reach;
      if (reach && reach.box) {
        key = 'campaign.down.reach';
        n = Math.max(1, Math.round(reach.box.metres));
        arrow = typeof reach.box.bearing === 'number';
        if (arrow) {
          let deg = Math.round(((player.yaw || 0) - reach.box.bearing) * RAD2DEG / CG_ARROW_STEP) * CG_ARROW_STEP % 360;
          if (deg < 0) deg += 360;
          if (deg !== cgNow.downDeg) { cgNow.downDeg = deg; cg.downArrow.style.transform = `rotate(${deg}deg)`; }
        }
      } else {
        key = 'campaign.down.none';
        give = !!reach && reach.giveUp.offered === true;
        setRing(cg.giveRing, give ? reach.giveUp.ring : 0);
      }
    }
    if (key !== cgNow.downKey || n !== cgNow.downN || who !== cgNow.downWho) { cgNow.downKey = key; cgNow.downN = n; cgNow.downWho = who; wordDown(); }
    if (arrow !== cgNow.downArrow) { cgNow.downArrow = arrow; setFlag(cg.downArrowOn, arrow); }
    if (give !== cgNow.giveOn) { cgNow.giveOn = give; setFlag(cg.giveOn, give); }
  }

  /** The boxes carried, beside the health number; and on the health bar the mark health comes back to by itself. */
  function showMedicine(survivor, player) {
    if (!survivor) return;
    const boxes = survivor.boxes > 0 ? survivor.boxes : 0;
    setText(cg.medN, boxes);
    setFlag(cg.medNone, boxes === 0);
    setFlag(cg.medUsing, survivor.healing === true);
    // On the ground with somebody on their feet the box is not used (the rules refuse the control): the
    // count stays, the key that would use it is not shown.
    setFlag(cg.medWaits, boxWaits(survivor, cgNow.squad));
    const max = player.maxHealth > 0 ? player.maxHealth : config.player.maxHealth;
    const q = survivor.regenCap > 0 && survivor.regenCap < max ? Math.round(survivor.regenCap / max * 1000) : 0;
    if (q !== cgNow.capQ) {
      cgNow.capQ = q;
      cg.cap.style.left = `${q / 10}%`;
      cg.cap.classList.toggle('is-on', q > 0);
    }
  }

  /**
   * The companions: a plate each (health as a bar, a dot for a medicine box; down: the seconds left, pulsing;
   * dead: dark and struck through), and for one who is down an arc on the ring round the crosshair, in their
   * colour with their shape at its tip, turned to where they lie as the view sees it. A run of one has no
   * companion and none of these nodes.
   */
  function showSquad(list, player) {
    const has = !!list && list.length > 1;
    if (has && !cg.squad) buildSquad(list);
    else if (!has && cg.squad) dropSquad();
    cgNow.squad = has ? list : null;
    if (!has) return;
    const max = config.player.maxHealth;
    const yaw = player.yaw || 0;
    for (let i = 1; i < list.length; i++) {
      const m = list[i];
      const c = cg.squad.by[m.id];
      if (!c) continue;
      const p = plateOf(m, max, SH.hurt, plateNow);
      if (p.state !== c.state) { c.state = p.state; c.plate.dataset.state = p.state; }
      setScale(c.fill, p.fill);
      setText(c.secs, p.secs >= 0 ? p.secs : '');
      setFlag(c.box, p.box);
      // Somebody is on the way to the one who is down: their shape, before the seconds.
      const helper = p.state === 'down' ? helperOf(list, m.id) : '';
      if (helper !== c.helper) { c.helper = helper; c.help.innerHTML = helper ? shapeMarkup(helper) : ''; }
      const deg = (p.state === 'down' || p.state === 'held') && player.pos ? troubleDeg(player.pos.x, player.pos.z, yaw, m.x, m.z, SH.arc.step, SH.arc.near) : null;
      setFlag(c.arcOn, deg !== null);
      if (deg !== null && deg !== c.deg) { c.deg = deg; c.arc.style.transform = `rotate(${deg}deg)`; c.tip.style.transform = `rotate(${-deg}deg)`; }
    }
  }

  /** A tide's warning: the arc stands on the side the tide comes from, ahead or behind along the way, as the view sees it. */
  function showTide(guide, yaw, dt) {
    if (cgNow.tideLeft <= 0) return;
    cgNow.tideLeft -= dt;
    if (cgNow.tideLeft <= 0) { setFlag(cg.tideOn, false); return; }
    const way = guide && typeof guide.way === 'number' ? guide.way : null;
    if (way !== null) {
      let deg = Math.round(((yaw - way) * RAD2DEG + (cgNow.tideSide === 'behind' ? 180 : 0)) / CG_ARC_STEP) * CG_ARC_STEP % 360;
      if (deg < 0) deg += 360;
      if (deg !== cgNow.tideDeg) { cgNow.tideDeg = deg; cg.tide.style.transform = `rotate(${deg}deg)`; }
    }
    setFlag(cg.tideOn, true);
  }

  /**
   * The Gong-Beater: a stroke's arc stands on its side for a moment, and stays while it has the player in its
   * light. At the crosshair the ring says that it is not fired at unasked, and what the crosshair rests on.
   */
  function showGong(row, player, yaw, dt) {
    if (!row) return;
    if (!cg.gong) buildGong();
    const c = cg.gong;
    const looks = row.doing === 'look';
    if (c.left > 0) c.left -= dt;
    if (row.alive) { c.x = row.x; c.z = row.z; }
    if (looks || c.left > 0) {
      const deg = troubleDeg(player.pos.x, player.pos.z, yaw, c.x, c.z, GONG.hud.step, GONG.hud.at);
      if (deg !== null && deg !== c.deg) { c.deg = deg; c.arc.style.transform = `rotate(${deg}deg)`; }
      const waves = looks ? 3 : wavesOf(Math.hypot(c.x - player.pos.x, c.z - player.pos.z), GONG.hud.near);
      if (waves !== c.waves) { c.waves = waves; c.arc.dataset.waves = waves; }
    }
    setFlag(c.seenOn, looks);
    const at = row.aimed === 'head' || row.aimed === 'body' ? row.aimed : '';
    setFlag(c.bellOn, at !== '');
    if (at === '') return;
    setFlag(c.whole, at === 'head');
    setFlag(c.rang, row.doing === 'alarm' || row.doing === 'call');      // it rings already: nothing is left to count
    if (row.rings !== c.rung) {
      c.rung = row.rings;
      for (let i = 0; i < c.pips.length; i++) c.pips[i].classList.toggle('is-lit', i < c.rung);
    }
  }

  /** Where the gate's loudspeaker hangs, from the level: looked up once for a gate. */
  function speakerOf(campaign, id) {
    if (cgNow.speakerOf === id) return cgNow.speaker;
    cgNow.speakerOf = id;
    cgNow.speaker = null;
    const level = campaign.chapter ? campaign.chapter.level : null;
    const list = level ? level.events : null;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.id === id && e.speaker && e.speaker.at) cgNow.speaker = { x: e.speaker.at[0], y: e.speaker.height || 0, z: e.speaker.at[1] };
      }
    }
    return cgNow.speaker;
  }

  /**
   * Where the point (x, y, z) of the world stands on the screen, in CSS pixels, in the frame that is about to be
   * drawn: updateCampaign has brought the camera's matrices up to the pose this frame's steps gave it, so a mark
   * stands on its thing while the view turns (with the matrices of the frame before, it trailed by a frame's
   * turn). Worked out by hand: nothing is made. `seen.depth` is the distance in front of the eye, 0 or less for a
   * point beside or behind it; x and y are then where the point lies as the eye would have to turn to it.
   */
  function project(x, y, z) {
    const camera = ctx.camera;
    const v = camera.matrixWorldInverse.elements;
    const p = camera.projectionMatrix.elements;
    const vx = v[0] * x + v[4] * y + v[8] * z + v[12];
    const vy = v[1] * x + v[5] * y + v[9] * z + v[13];
    const vz = v[2] * x + v[6] * y + v[10] * z + v[14];
    const w = vz < -0.05 ? -vz : 0.05;
    seen.x = viewHalfW * (1 + (p[0] * vx + p[8] * vz) / w);
    seen.y = viewHalfH * (1 - (p[5] * vy + p[9] * vz) / w);
    seen.depth = -vz;
    seen.scale = p[5] * viewHalfH / w;      // CSS pixels a metre takes there
  }

  /** Where the buttons' part of a touch page that lies on its side begins, px from the left. */
  const buttonsFrom = (w) => Math.min(w * CG_BUTTONS.left, w - CG_BUTTONS.wide);
  /** On a touch page: does a square of `half` px to each side of (x, y) reach into one of the thumbs' parts? */
  function underThumb(x, y, half) {
    if (!isTouch) return false;
    const w = viewHalfW * 2;
    const h = viewHalfH * 2;
    const upright = viewHalfH > viewHalfW;
    if (upright && y + half > h * CG_FOOT_UP) return true;
    if (x - half < w * CG_STICK.right && y + half > h * CG_STICK.top) return true;
    return upright ? x + half > w * CG_BUTTONS_UP.left && y + half > h * CG_BUTTONS_UP.top
      : x + half > buttonsFrom(w) && y + half > Math.min(h * CG_BUTTONS.top, h - CG_BUTTONS.high);
  }

  /**
   * While the gate is held and its loudspeaker is whole and within CH.bracketWithin metres, the screen points
   * at it: a bracket where it hangs, or, when that place is off the screen, behind the view, over it, or where a
   * thumb rests, an arrow that stands toward it on an oval round the middle of the screen. The oval keeps under
   * the objective's line and over the foot of the screen. On a touch page it keeps between the thumbs' two
   * parts; an upright one leaves so little there that the arrow keeps to the half over the crosshair instead,
   * as far to the left as the screen goes and to the right as far as the buttons' part lets it.
   * One of the two is up whenever the three conditions hold: src/campaign/coach.js says its line by the same three.
   */
  function showMark(campaign, gate, player) {
    let on = false;
    let edge = false;
    let x = 0;
    let y = 0;
    let size = 0;
    let deg = 0;
    if (gate && gate.hold === true && gate.speaker && gate.speaker.alive === true && ctx.camera && player.pos) {
      const at = speakerOf(campaign, gate.id);
      const dx = at ? at.x - player.pos.x : 0;
      const dz = at ? at.z - player.pos.z : 0;
      if (at && dx * dx + dz * dz <= CH.bracketWithin * CH.bracketWithin) {
        project(at.x, at.y, at.z);
        const w = viewHalfW * 2;
        const h = viewHalfH * 2;
        if (seen.depth > 0.5) {
          x = Math.round(seen.x);
          y = Math.round(seen.y);
          // Where the gate part says the loudspeaker's target is its bracket's square (`wide`: a touch page,
          // src/campaign/events.js), the bracket is never smaller than a thumb's target, and it is drawn as the
          // very square a shot is taken in: the part's own numbers (the same sum as here, but one rounding of a
          // half pixel and not two). A stand-in snapshot (tools/hudfit.mjs) has no such square: the sum here.
          const wide = gate.speaker.wide === true;
          const least = wide ? config.campaign.touch.bracket : CH.bracketMin;
          size = Math.round(Math.min(Math.max(least, CH.bracketMax), Math.max(least, CH.bracketSize * seen.scale)) / 2) * 2;
          const part = wide && typeof campaign.part === 'function' ? campaign.part('gate') : null;
          if (part && typeof part.square === 'function' && part.square(cgSquare)) { x = cgSquare.x; y = cgSquare.y; size = cgSquare.size; }
          const half = size / 2 + 4;
          on = x >= half && x <= w - half && y >= half && y <= h - half && !underThumb(x, y, half);
        }
        if (!on) {
          // Toward the loudspeaker from the middle of the screen (project keeps the sides right for a point
          // behind the eye). One that is behind is turned to before it is looked up at: the arrow lies over.
          let ex = seen.x - viewHalfW;
          let ey = seen.y - viewHalfH;
          if (seen.depth <= 0) ex = (ex < 0 ? -1 : 1) * (Math.abs(ex) + 3 * Math.abs(ey) + 1);
          // The arrow is turned to where the loudspeaker is; where it stands may be held higher than that (below).
          deg = Math.round(Math.atan2(ex, -ey) * RAD2DEG / CG_ARROW_STEP) * CG_ARROW_STEP;
          const E = CH.edge;
          let left = viewHalfW * E.x;
          let right = left;
          // Upward the sign keeps under the top of the screen, where the objective, the toasts and (on a touch
          // page) the gun strip are: at the control box the loudspeaker is up and ahead, and the sign stood on them.
          let ry = viewHalfH * (ey < 0 ? Math.min(E.y, 1 - 2 * E.top) : E.y);
          if (isTouch) {
            right = (viewHalfH > viewHalfW ? w * CG_BUTTONS.left : buttonsFrom(w)) - viewHalfW - E.half;
            if (viewHalfH > viewHalfW) {
              left = viewHalfW - E.half;
              ry = viewHalfH * E.up;
              const least = E.lift / Math.sqrt(1 - E.lift * E.lift) * Math.abs(ex);
              if (ey > -least) ey = -least - (ex === 0 ? 1 : 0);
            } else {
              left = viewHalfW - w * CG_STICK.right - E.half;
            }
          }
          const len = Math.hypot(ex, ey) || 1;
          const rx = ex < 0 ? left : right;
          const k = 1 / Math.hypot(ex / len / rx, ey / len / ry);
          edge = true;
          x = Math.round(viewHalfW + ex / len * k);
          y = Math.round(viewHalfH + ey / len * k);
        }
      }
    }
    if (on && (x !== cgNow.markX || y !== cgNow.markY)) {
      cgNow.markX = x;
      cgNow.markY = y;
      cg.mark.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (on && size !== cgNow.markS) { cgNow.markS = size; cg.mark.style.setProperty('--s', `${size}px`); }
    if (on !== cgNow.markOn) { cgNow.markOn = on; setFlag(cg.markOn, on); }
    if (edge && (x !== cgNow.edgeX || y !== cgNow.edgeY)) {
      cgNow.edgeX = x;
      cgNow.edgeY = y;
      cg.edge.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (edge && deg !== cgNow.edgeDeg) { cgNow.edgeDeg = deg; cg.edgeArrow.style.transform = `rotate(${deg}deg) translateY(-135%)`; }
    if (edge !== cgNow.edgeOn) { cgNow.edgeOn = edge; setFlag(cg.edgeOn, edge); }
  }

  /**
   * The goal's own thing (the chain of a shutter, the gate's control box) carries a small mark while the goal
   * is to work it: the objective's arrow, standing over the thing and pointing down at it. It is there while the
   * thing is on the screen and within CH.markWithin metres, and gives way to the prompt of that thing (whoever
   * reads the prompt has found it), to the view of a player who is down, and on a touch page to the thumbs.
   */
  function showPin(guide, use, survivor, player) {
    let on = false;
    let x = 0;
    let y = 0;
    const target = guide && guide.target ? guide.target : null;
    const at = target ? target.mark : null;
    if (at && ctx.camera && player.pos && !(use && use.id && use.id === target.id) && !(survivor && survivor.down === true)) {
      const dx = at.x - player.pos.x;
      const dz = at.z - player.pos.z;
      if (dx * dx + dz * dz <= CH.markWithin * CH.markWithin) {
        project(at.x, at.y, at.z);
        if (seen.depth > 0.3) {
          x = Math.round(seen.x);
          y = Math.round(seen.y);
          const w = viewHalfW * 2;
          const h = viewHalfH * 2;
          // The mark stands over its point: 30 px of it above, 8 to each side.
          on = x >= 12 && x <= w - 12 && y >= 34 && y <= h - 4 && !underThumb(x, y - 14, 16);
        }
      }
    }
    if (on && (x !== cgNow.pinX || y !== cgNow.pinY)) {
      cgNow.pinX = x;
      cgNow.pinY = y;
      cg.pin.style.transform = `translate(${x}px, ${y}px)`;
    }
    if (on !== cgNow.pinOn) { cgNow.pinOn = on; setFlag(cg.pinOn, on); }
  }

  /** The radar's fuse box, from this frame on. */
  function showBox(snuffer, player) {
    cgNow.box = player.pos ? boxOnRadar(snuffer, player.pos.x, player.pos.z, config.campaign.specials.snuffer.tell) : null;
  }

  /**
   * A frame of a campaign run. `debug.hudStage`, when a tool has put a snapshot there (tools/hudfit.mjs), is
   * shown in the place of the run's own, and nothing of the HUD runs out while it is: a state can be measured.
   */
  function updateCampaign(campaign, player, dt) {
    const staged = ctx.debug && ctx.debug.hudStage ? ctx.debug.hudStage : null;
    const snap = staged || campaign.snapshot();
    if (!cg) buildCampaign();
    const step = staged ? 0 : dt;
    const yaw = player.yaw || 0;
    showGoal(snap.guide, yaw);
    // (The radar is drawn before this, from the list the last frame had. A stand-in snapshot stands still, the
    // clock with it: the radar is asked to draw again once the stand-in's companions are known.)
    if (staged && cgNow.squad !== snap.squad) radar.clock = RADAR_INTERVAL;
    showSquad(snap.squad, player);
    showFilm(snap.film);
    showMole(snap.specials ? snap.specials.mole : null, player);
    showBox(snap.specials ? snap.specials.snuffer : null, player);
    showAct(snap.use, snap.survivor, step, player);
    showMedicine(snap.survivor, player);
    showTide(snap.guide, yaw, step);
    showGong(snap.specials ? snap.specials.gong : null, player, yaw, step);
    // The marks on the world are placed with the camera of the frame that is drawn after this: the steps of
    // this frame have posed it, and its matrices are brought up to that pose here (the renderer would do it a
    // moment later, to the same end; nothing is made, and only a campaign run comes this way).
    const camera = ctx.camera;
    if (camera && typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld();
    showMark(campaign, snap.gate, player);
    showPin(snap.guide, snap.use, snap.survivor, player);
    showCoachLine(snap.coach ? snap.coach.line : null, snap.coach ? snap.coach.args : null, !!snap.coach && snap.coach.lane === true, snap.coach ? snap.coach.left : 0);
    // A sentence that is up is covered while something else tells or the player is on the ground (its own
    // clock stands still meanwhile, src/campaign/coach.js), and the first-run hint while the new-weapon plate
    // stands over it: at once, not in a fade, so that the two are never read together. (A line that is
    // `urgent` is about what happens now: a toast stands beside it.)
    const onGround = !!snap.survivor && snap.survivor.down === true && !snap.survivor.dead;
    const covered = coachLine !== null ? !staged && (telling(snap.coach && snap.coach.urgent ? 'plate' : '') || onGround || cgNow.mole !== '') : playTime() < plateUntil;
    if (covered !== cgNow.covered) { cgNow.covered = covered; coachEl.classList.toggle('is-covered', covered); }
    // A gun's plate and its take come in one step of the game: by now both have been heard.
    cgNow.unlocked = false;
  }

  // ---- a campaign run's events ---------------------------------------------------------------------
  const inCampaign = () => ctx.game === 'campaign';
  /** Keep a toast for the start of the run: no more of them than the stack has rows. */
  function later(show) {
    if (cgLater.length < TOAST_SLOTS) cgLater.push(show);
  }
  /** A toast of the mode: `key` of the string table with `params` (or a function that gives them, for a word that has two languages), worded again when the language changes. */
  function say(key, tone, icon, params, notice) {
    const word = () => t(key, typeof params === 'function' ? params() : params);
    // A coach line waits as long as the toast stays (telling()).
    const show = () => { tellFor(notice ? CH.notice : MOTION.toast.ms / 1000); toast(word(), tone, icon, word, notice); };
    // Said while the run is being entered, the start of the run would clear it at once: it waits for that.
    if (ctx.state && ctx.state.mode !== 'playing') { later(show); return; }
    show();
  }
  /** The same for a line with a place's name in it, which the level holds in both languages; `n`: a number in it. */
  function sayNamed(key, tone, zh, en, n) {
    const word = () => t(key, { name: getLanguage() === 'zh' ? zh : en, n });
    const show = () => { tellFor(MOTION.toast.ms / 1000); toast(word(), tone, '', word); };
    if (ctx.state && ctx.state.mode !== 'playing') { later(show); return; }
    show();
  }

  // After the listener above, which clears every toast: the run's own HUD is ready before its first frame,
  // and what was said while the run was entered (a start at a checkpoint) is shown now.
  events.on('game:start', () => {
    if (!inCampaign()) return;
    if (!cg) buildCampaign();
    for (let i = 0; i < cgLater.length; i++) cgLater[i]();
    cgLater.length = 0;
  });

  // What was kept for the start of a run that never began is not said at the start of the next.
  events.on('campaign:end', () => { cgLater.length = 0; });

  events.on('campaign:ring', (e) => {
    if (!cg || !e || !inCampaign()) return;
    if (e.state === 'break' && e.progress > 0) { cgNow.breakLeft = CG_BREAK_TIME; setFlag(cg.breaking, true); }
    else { cgNow.breakLeft = 0; setFlag(cg.breaking, false); }
  });

  events.on('campaign:heal', (e) => {
    if (!e || !inCampaign()) return;
    // Whom the box is held for: a companion from the start of a hold for them until it ends or breaks.
    if (e.phase !== 'refused') cgNow.healWho = e.phase === 'start' && e.whom ? e.whom : '';
    if (!cg || e.phase !== 'refused') return;
    cgNow.wordKey = e.why === 'full' ? 'campaign.med.full' : e.why === 'wait' ? 'campaign.med.wait' : 'campaign.med.none';
    cgNow.wordLeft = CH.refusal;
    replay(cg.medShake);
  });

  events.on('campaign:downhit', (e) => {
    if (!cg || !e || !inCampaign() || !(cgNow.barMax > 0)) return;
    // The piece the blow took: from where the bar stands now to where it stood.
    const left = Math.max(0, e.bar) / cgNow.barMax;
    const width = Math.min(1 - left, e.cost / cgNow.barMax);
    cg.notch.style.left = `${(left * 100).toFixed(1)}%`;
    cg.notch.style.width = `${(width * 100).toFixed(1)}%`;
    cgNow.notchLeft = CH.notch;
    setFlag(cg.notchOn, true);
  });

  events.on('campaign:tide', (e) => {
    if (!e || !inCampaign()) return;
    const side = e.side === 'behind' ? 'behind' : 'ahead';
    // Before a sheet a tide is the film's: it is called while the film still plays, and it is the film stopping that says so.
    if (!beforeSheet()) say(`campaign.tide.${side}`, 'warn', '');
    cgNow.tideSide = side;
    cgNow.tideLeft = (e.seconds > 0 ? e.seconds : 0) + CH.tideAfter;
    cgNow.tideDeg = NaN;
  });

  // ---- before the sheet (src/campaign/film.js) ----
  const beforeSheet = () => {
    const part = ctx.campaign && typeof ctx.campaign.part === 'function' ? ctx.campaign.part('film') : null;
    return !!part && part.on === true;
  };
  let darksSaid = 0;              // how often in this page it was said in words that the film has stopped, and that it plays again
  let lightsSaid = 0;
  events.on('campaign:film', (e) => {
    if (!e || !inCampaign()) return;
    switch (e.phase) {
      case 'dark':
        if ((e.kind === 'road' || e.kind === 'gen') && darksSaid < FILM_SAID) { darksSaid += 1; say('campaign.toast.c2.dark', 'warn', ''); }
        break;
      case 'light':
        if (e.kind === 'road' && lightsSaid < FILM_SAID) { lightsSaid += 1; say('campaign.toast.c2.light', 'good', ''); }
        break;
      case 'power': say(e.by === 'itself' ? 'campaign.toast.c2.powerItself' : 'campaign.toast.c2.power', 'good', ''); break;
      case 'can': if (e.by === CG_YOU) say('campaign.take.can', 'good', CG_ICON.can); break;
      case 'tin': if (e.by === CG_YOU) say('campaign.take.reel', 'good', CG_ICON.reel); break;
      case 'turn': banner('over'); break;
      default:
    }
  });

  events.on('campaign:special:gong', (e) => {
    if (!e || !cg || !cg.gong || !inCampaign()) return;
    const c = cg.gong;
    if (e.phase === 'dead') { c.left = 0; halt(c.flash); return; }
    if (e.phase !== 'stroke' || !ctx.player.pos) return;
    const d = Math.hypot(e.x - ctx.player.pos.x, e.z - ctx.player.pos.z);
    if (d > GONG.heard || d < GONG.hud.at) return;
    c.x = e.x;
    c.z = e.z;
    c.left = GONG.hud.show;
    setFlag(c.loud, e.alarm === true);
    replay(c.flash);
  });

  events.on('campaign:gate', (e) => {
    if (!e || !inCampaign()) return;
    if (e.state === 'start') say('campaign.gate.started', 'warn', '', { n: Math.round(e.remaining) });
    else if (e.state === 'step' && e.step === config.campaign.events.gate.passFrom) say('campaign.gate.passable', 'good', '');
    else if (e.state === 'open') say('campaign.gate.open', 'good', '');
  });

  events.on('campaign:notice', (e) => {
    if (!e || !inCampaign() || !(e.n > 0)) return;
    // Four lines; a fifth notice begins again with the first.
    say(`campaign.notice.${(e.n - 1) % 4 + 1}`, 'info', CG_ICON.horn, null, true);
  });

  events.on('campaign:speaker', (e) => {
    if (e && inCampaign() && e.state === 'out') say('campaign.gate.silenced', 'good', CG_ICON.horn, { n: Math.round(e.saved) });
  });

  events.on('campaign:checkpoint', (e) => {
    if (!e || !inCampaign()) return;
    if (e.how === 'refused') say('campaign.toast.refused', 'warn', '');
    else if (e.how === 'passed') sayNamed('campaign.toast.saved', 'good', e.zh, e.en);
    else if (e.how === 'resume') {
      // A run that begins at its checkpoint goes on from it, or tries it again: the press that began it says
      // which, and a retry is said with its number (the stored count has the try that starts in it).
      const part = cgNow.retry && ctx.campaign && typeof ctx.campaign.part === 'function' ? ctx.campaign.part('checkpoint') : null;
      const n = part && part.retries > 0 ? part.retries : 0;
      if (n > 0) sayNamed('campaign.toast.retried', 'info', e.zh, e.en, n);
      else sayNamed('campaign.toast.resumed', 'info', e.zh, e.en);
    }
    if (e.how !== 'start') return;
    // A start from the chapter's beginning reached nothing, and nothing is said of that. A place of the other chapter
    // stays stored until this one reaches a place of its own: said once, now that it can still be gone back for (the
    // press that started this asked nothing). Or else what was carried out of the chapter before is said.
    const part = ctx.campaign && typeof ctx.campaign.part === 'function' ? ctx.campaign.part('checkpoint') : null;
    const notice = startNotice(e.stored === false ? readStored() : null, part && part.kit ? part.kit.added : null);
    if (notice) say(notice.key, notice.tone, '', notice.args);
  });

  // ---- the companions' facts (brief 9.3) ----
  // The companion in reach: the prompt names them (the snapshot's `use` may not carry who it is).
  events.on('campaign:use', (e) => { if (inCampaign()) cgNow.useWho = e && e.id && (e.kind === 'mate' || e.kind === 'kick') && e.who ? e.who : ''; });

  // Who is on the way to a player on the ground, and from how far; who has a hand on them, and for how long.
  events.on('campaign:squad:coming', (e) => {
    if (!e || !inCampaign() || e.whom !== CG_YOU || !SQUAD_MARKS[e.who]) return;
    cgNow.comingWho = e.who;
    cgNow.comingN = typeof e.metres === 'number' ? e.metres : null;       // null: no way is known (comingMetres)
  });
  events.on('campaign:squad:lift', (e) => {
    if (!e || !inCampaign() || e.whom !== CG_YOU) return;
    if (e.phase === 'start' && SQUAD_MARKS[e.by]) {
      cgNow.liftBy = e.by;
      cgNow.liftAll = e.seconds > 0 ? e.seconds : 0;
      cgNow.liftLeft = cgNow.liftAll;
    } else {
      cgNow.liftBy = '';
      cgNow.liftLeft = 0;
    }
  });
  // A blow on the companion who lifts the player took seconds back from the lift, which goes on: the ring steps back with it.
  events.on('campaign:squad:setback', (e) => {
    if (!e || !inCampaign() || e.whom !== CG_YOU || e.by !== cgNow.liftBy || !(cgNow.liftAll > 0)) return;
    cgNow.liftLeft = ringLeftAfter(cgNow.liftAll, e.at);
  });
  const upAgain = () => { cgNow.comingWho = ''; cgNow.comingN = 0; cgNow.liftBy = ''; cgNow.liftLeft = 0; };
  events.on('campaign:down', upAgain);        // a new time on the ground begins with nobody on the way
  events.on('campaign:stand', upAgain);

  // A companion's line (src/campaign/squadtalk.js): in the notice lane, their shape before it. It is no
  // instruction of the game: a first-time line that is up stays up beside it. Nothing is said into a
  // screen that is not the play screen.
  let busRow = null;              // the row whoever drives said last in that the bus waits, and how it is worded
  let busWord = null;
  events.on('campaign:squad:say', (e) => {
    if (!e || !inCampaign() || !(SQUAD_MARKS[e.who] || e.who === DOOR_VOICE) || !e.key) return;
    if (ctx.state && ctx.state.mode !== 'playing') return;
    const word = () => t(e.key, { who: t(`campaign.squad.name.${e.who}`), name: SQUAD_MARKS[e.about] ? t(`campaign.squad.name.${e.about}`) : '' });
    const row = toast(word(), 'info', e.who === DOOR_VOICE ? '' : shapeMarkup(e.who), word, false, SH.line);
    if (e.key.includes('.busWait.')) { busWord = word; busRow = row; }
  });
  // What is said in the scene a chapter ends with (src/campaign/storeout.js): the HUD is away, so it stands under the
  // picture as under a film, the line before it above it and dimmer. The two rows are made when the first is said.
  events.on('campaign:scene', (e) => {
    if (!e || !inCampaign()) return;
    if (!saidRows) {
      if (!e.key) return;
      const box = document.createElement('div');
      box.className = 'said';
      box.setAttribute('aria-live', 'polite');
      saidRows = [0, 1].map(() => { const p = document.createElement('p'); const words = document.createElement('span'); p.append(words); box.append(p); return { p, words, word: null }; });
      root.append(box);
    }
    const [before, now] = saidRows;
    before.word = e.key ? now.word : null;
    now.word = e.key ? () => t(e.key, { who: t(`campaign.squad.name.${e.who}`) }) : null;
    wordSaid();
  });
  // "The bus waits" is not so any more once the player is in it: it leaves two seconds later.
  events.on('campaign:bus', (e) => {
    if (!e || e.phase !== 'board' || e.who !== 'you' || !busRow) return;
    if (busRow.word === busWord) toasts.fade(busRow);
    busRow = busWord = null;
  });

  // The press that starts a run comes here before the run is entered (this listener stands before main.js's).
  events.on('ui:start', (e) => {
    cgNow.retry = !!(e && e.game === 'campaign' && e.resume && (e.retry || e[CG_AGAIN]));
    laneMost = 0;
  });

  // A gun that is new goes up on the new-weapon plate (weapon:unlock, above), which the road's guns share with
  // the wave game's. One that was carried already has given ammunition, and is said as that.
  events.on('weapon:unlock', () => { if (inCampaign()) cgNow.unlocked = true; });
  events.on('campaign:take', (e) => {
    if (!e || !inCampaign()) return;
    const fresh = cgNow.unlocked;
    cgNow.unlocked = false;
    if (e.kind === 'gun' && fresh) {
      // The smallest touch layouts leave the plate out (index.html): there the new gun is said as a toast, by its
      // name. The style is read once, when a gun is found, not on a frame.
      const def = config.weapons[e.gun];
      if (def && getComputedStyle($('hud-unlock')).display === 'none') say(`common.weapon.${def.id}`, 'good', ICON[def.id] || '');
      return;
    }
    const kind = e.kind === 'gun' ? 'ammo' : e.kind;
    if (kind !== 'box' && kind !== 'ammo' && kind !== 'grenade') return;
    say(`campaign.take.${kind}`, 'good', kind === 'box' ? CG_ICON.box : kind === 'ammo' ? ICON.ammo : ICON.grenade);
  });

  events.on('campaign:full', (e) => {
    if (e && inCampaign()) say('campaign.toast.full', 'info', e.kind === 'box' ? CG_ICON.box : e.kind === 'grenade' ? ICON.grenade : ICON.ammo);
  });

  // ---- per-frame entry point --------------------------------------------------------------------
  function update(dt) {
    // Title and game over hide the HUD entirely; their menus animate in CSS.
    if (screen === 'title' || screen === 'gameover' || screen === 'chapterend') return;
    const step = dt > 0 ? dt : 0;
    const state = ctx.state || {};
    const player = ctx.player;
    const weapons = ctx.weapons;
    if (player) updateVitals(player, state);
    if (weapons) {
      updateArsenal(weapons, ctx.pickups, player, state);
      updateReticle(weapons);
    }
    // A campaign counts no waves and keeps no score: the plate and the score are not drawn (index.html) and
    // not written either. Its own readouts take their place.
    const campaign = ctx.game === 'campaign' && ctx.campaign ? ctx.campaign : null;
    if (ctx.director && !campaign) updateWave(ctx.director);
    if (ctx.score && !campaign) updateScore(ctx.score, state, step);
    if (ctx.pickups) updatePowerups(ctx.pickups);
    const now = performance.now();
    updateBoss(ctx.zombies ? ctx.zombies.boss : null, step, now);
    flushFeedback();
    updateArcs(player, now);
    setAnnouncing(now < announceUntil);
    syncLookMode();
    updateCoach(step, state);
    if (player) updateRadar(step, player);
    if (campaign && player) updateCampaign(campaign, player, step);
  }

  // ---- menus ------------------------------------------------------------------------------------
  const focusOpts = { preventScroll: true };
  const primaryButton = { title: $('btn-start'), pause: $('btn-resume'), gameover: $('btn-again'), chapterend: $('btn-quit') };
  const btnRestart = $('btn-restart');
  const screenTitles = { title: 'common.title', pause: 'hud.title.pause', gameover: 'hud.title.gameover', chapterend: 'campaign.end.done' };

  // A document the user has not acted on yet may not move the focus by script: a sandboxed frame refuses
  // it, with an error on the console each time. Until then a request is only remembered, and the first key
  // pressed carries it out (see the document's key handler below). A pointer goes where it points instead.
  // Such a frame refuses again later, whenever the focus is with the page around it and the last key or
  // click is some seconds old (the game pausing itself as the player clicks outside, say). That request
  // waits for the focus to come back to the frame.
  const framed = window.self !== window.top;
  let gestureSeen = false;        // a key or pointer went down; for browsers without navigator.userActivation
  let focusWanted = null;         // the control a request made too early was for

  function userHasActed() {
    const activation = navigator.userActivation;
    return activation ? activation.hasBeenActive : gestureSeen;
  }

  function mayFocus() {
    if (!userHasActed()) return false;
    // On a site's page the player who has gone to what lies around the game is left there (src/portal/).
    // And what lies under something of the site's gets the focus when that has gone.
    if (ctx.portal) return document.hasFocus() && !(app && app.inert);
    if (!framed || document.hasFocus()) return true;
    const activation = navigator.userActivation;
    return !!activation && activation.isActive;
  }

  function focusOn(node) {
    focusWanted = null;
    if (mayFocus()) node.focus(focusOpts);
    else focusWanted = node;
  }

  const settingInputs = {
    sensitivity: $('set-sensitivity'), volume: $('set-volume'), muted: $('set-muted'),
    invertY: $('set-invert-y'), autoFire: $('set-auto-fire'),
  };
  const qualityInputs = Array.from(root.querySelectorAll('input[name="set-quality"]'));
  const languageInputs = Array.from(root.querySelectorAll('input[name="set-language"]'));
  const outSensitivity = $('out-sensitivity');
  const outVolume = $('out-volume');
  const qualityNote = $('set-quality-note');
  const settingsPanel = $('settings');
  const menuCol = $('menu-col');
  const bootAntialias = !!(ctx.quality && ctx.quality.antialias);   // what the renderer was created with

  /** Paint the filled part of a range track (WebKit has no ::-moz-range-progress equivalent). */
  function paintRange(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const frac = max > min ? (Number(input.value) - min) / (max - min) : 0;
    input.style.setProperty('--fill', `${(frac * 100).toFixed(1)}%`);
  }

  /** Reflect one setting in its control (no events are emitted by this). */
  function showSetting(key, value) {
    if (key === 'sensitivity') {
      const v = Number(value) || config.settingsDefaults.sensitivity;
      settingInputs.sensitivity.value = v;
      outSensitivity.textContent = v.toFixed(2);
      paintRange(settingInputs.sensitivity);
    } else if (key === 'volume') {
      const v = Number(value) >= 0 ? Number(value) : config.settingsDefaults.volume;
      settingInputs.volume.value = v;
      outVolume.textContent = `${Math.round(v * 100)}%`;
      paintRange(settingInputs.volume);
    } else if (key === 'quality') {
      for (let i = 0; i < qualityInputs.length; i++) qualityInputs[i].checked = qualityInputs[i].value === value;
    } else if (key === 'muted') {
      settingInputs.muted.checked = !!value;
      menu.classList.toggle('is-muted', !!value);
    } else if (key === 'invertY' || key === 'autoFire') {
      settingInputs[key].checked = !!value;
    }
  }

  /**
   * Anti-aliasing is fixed when the WebGL context is created, so a preset that differs there is complete
   * only after a reload. That is true only where the choice really was stored (main.js keeps the settings
   * under 'settings'): with storage blocked a reload starts from the defaults again, and nothing is said.
   *
   * The note is a line of its own, and the panel hangs from the bottom of a column that cannot be scrolled
   * upwards: on a short screen the extra line would lift the first control out of reach. A hint must not
   * cost a control, so the panel is measured without and with the note, and the note is given up where
   * showing it moves the top of the panel out of the column. That needs the panel laid out, so it is done
   * only while the settings are open; a closed panel is fitted when it opens.
   */
  function showQualityNote() {
    let pending = !!ctx.quality && !!ctx.quality.antialias !== bootAntialias;
    if (pending) {
      const stored = loadJSON('settings', null);
      pending = !!stored && !!ctx.settings && stored.quality === ctx.settings.quality;
    }
    qualityNote.hidden = true;
    if (!pending) return;
    if (!screen || view !== 'settings') {
      qualityNote.hidden = false;
      return;
    }
    const bare = settingsPanel.getBoundingClientRect().top;
    qualityNote.hidden = false;
    const top = settingsPanel.getBoundingClientRect().top;
    if (top < bare && top < menuCol.getBoundingClientRect().top) qualityNote.hidden = true;
  }

  function showAllSettings() {
    const settings = ctx.settings || config.settingsDefaults;
    for (const key in config.settingsDefaults) showSetting(key, key in settings ? settings[key] : config.settingsDefaults[key]);
    showQualityNote();
  }

  /** The player changed a control: show it at once, then tell main (which persists and re-broadcasts). */
  function commitSetting(key, value) {
    showSetting(key, value);
    events.emit('ui:setting', { key, value });
  }

  settingInputs.sensitivity.addEventListener('input', (e) => commitSetting('sensitivity', Number(e.target.value)));
  settingInputs.volume.addEventListener('input', (e) => commitSetting('volume', Number(e.target.value)));
  settingInputs.muted.addEventListener('change', (e) => commitSetting('muted', e.target.checked));
  settingInputs.invertY.addEventListener('change', (e) => commitSetting('invertY', e.target.checked));
  settingInputs.autoFire.addEventListener('change', (e) => commitSetting('autoFire', e.target.checked));
  for (let i = 0; i < qualityInputs.length; i++) {
    qualityInputs[i].addEventListener('change', (e) => { if (e.target.checked) commitSetting('quality', e.target.value); });
  }

  /** The language is not one of ctx.settings: src/i18n.js keeps the choice and tells every system of a change. */
  function showLanguage() {
    const lang = getLanguage();
    for (let i = 0; i < languageInputs.length; i++) languageInputs[i].checked = languageInputs[i].value === lang;
  }
  for (let i = 0; i < languageInputs.length; i++) {
    languageInputs[i].addEventListener('change', (e) => {
      if (!e.target.checked) return;
      events.emit('ui:click', {});
      setLanguage(e.target.value);
    });
  }
  events.on('settings:change', (e) => {
    if (!e) return;
    showSetting(e.key, e.value);
    if (e.key === 'quality') showQualityNote();
  });
  // A rotated phone or a resized window changes how much room the open panel has for the note.
  // A quality pick forces a resize event of the same size just before settings:change (which fits
  // the note itself), so only a real change of size refits it here.
  let noteFitW = 0;
  let noteFitH = 0;
  events.on('resize', (e) => {
    if (!e || (e.width === noteFitW && e.height === noteFitH)) return;
    noteFitW = e.width;
    noteFitH = e.height;
    if (screen && view === 'settings') showQualityNote();
  });

  /**
   * The spine names the screen, or the open panel. The game's own name, where it is of several words, is set
   * as a lead-in and its last word, each in an element of its own: the style sheet makes a lockup of the two.
   */
  function showMenuTitle() {
    // The game's own name stands on the title and, while the menu fades out over a run that has just begun,
    // over the fight (no screen): only a screen with a name of its own takes the lockup away.
    const named = view !== 'settings' && screen !== 'pause' && screen !== 'gameover' && screen !== 'chapterend';
    // A chapter that was not finished ends under the words a lost wave run ends under.
    const lost = screen === 'chapterend' && shownEnd && shownEnd.failed;
    // (The bus has not arrived anywhere yet: a chapter that ends on it ends under a word of its own.)
    const own = screen === 'chapterend' && shownEnd ? END_WORDS[shownEnd.chapter] : null;
    const away = own ? own.word : screen === 'chapterend' && shownEnd && Array.isArray(shownEnd.aboard) ? 'campaign.squad.end.away' : null;
    const title = t(view === 'settings' ? 'hud.settings.title' : lost ? screenTitles.gameover : (away || screenTitles[screen] || screenTitles.title));
    const cut = named ? title.lastIndexOf(' ') : -1;
    if (cut < 0) {
      menuTitle.textContent = title;
      return;
    }
    menuTitle.textContent = '';
    const lead = document.createElement('span');
    lead.className = 'spine-lead';
    lead.textContent = title.slice(0, cut);
    const last = document.createElement('span');
    last.className = 'spine-last';
    last.textContent = title.slice(cut + 1);
    menuTitle.append(lead, ' ', last);
  }

  /**
   * The line under the eyebrow gives the game's name in the language that is not in use, in capitals where
   * that language has them: beside the title it is an ornament, and it is marked as text of that language.
   */
  function showOtherName() {
    const lang = getLanguage();
    let other = lang;
    for (let i = 0; i < LANGUAGES.length && other === lang; i++) other = LANGUAGES[i];
    otherName.lang = HTML_LANG[other];
    otherName.textContent = t('common.title', null, other).toUpperCase();
  }

  function setView(next) {
    view = next;
    menu.dataset.view = next;
    showMenuTitle();
    menuCol.scrollTop = 0;          // every view opens at its top, wherever the one before it was scrolled to
  }

  function openSettings() {
    if (!screen) return;
    unsure();
    // The entrance belongs to arriving on a screen: coming back from the settings must not replay it.
    menu.classList.remove('is-intro');
    setView('settings');
    showAllSettings();              // after the switch: the reload note is fitted to the panel as laid out
    focusOn(settingInputs.sensitivity);
  }

  function closeSettings() {
    if (view !== 'settings') return;
    setView('main');
    // Back on the screen Enter has to mean "go" again (the start button shows that key), so the focus
    // goes to the screen's main button and not to the one that opened the panel.
    focusOn(primaryButton[screen] || $('btn-settings'));
  }

  // What the three screens' own lines were last built from: they are worded again from these when the
  // language changes, whichever screen is up (null: the line has not been built yet).
  let shownBest = null;           // title: the record
  let shownPause = null;          // pause: { wave, points }
  let shownStats = null;          // game over: the run's statistics
  let shownEnd = null;            // end of a chapter: { chapter, done, failed, time, downs, retries }

  // ---- the screens of the second game ------------------------------------------------------------
  // What storage holds of a run decides what several screens say and offer: the title's button and the small
  // one under it, the pause screen's way back to the checkpoint, the failed screen's line and first button. It
  // is read when such a screen comes up, and again at the press of a button that depends on it: the page may
  // have been open for hours, and another tab may have played on. ctx.campaign.stored() reads storage and
  // builds nothing. `beyond` is true for a checkpoint that lies past the chapter's start.
  const roadLine = $('btn-campaign-line');
  const btnFresh = $('btn-fresh');
  const btnRetry = $('btn-retry');
  const btnWalk = $('btn-walk');
  const btnPauseRetry = $('btn-pause-retry');
  const btnChapter = $('btn-chapter');
  let shownStored = null;         // what stored() gave when the screen that is up was shown
  let shownPick = CG_CHAPTER;     // title: the chapter that is chosen (ctx.campaign.picked()): its button plays that one
  let shownRecord = null;         // title: what is kept of that chapter when it was finished, {done, best, lamps, disturbed?}, or null
  const btnNext = $('btn-next');
  const pickHalves = Array.from($('title-pick').children);

  function readStored() {
    return (ctx.campaign && typeof ctx.campaign.stored === 'function' && ctx.campaign.stored()) || null;
  }

  /**
   * The same for a screen of the run that is on: one checkpoint is stored, and it may be of the chapter that
   * was played before this one. That is no way back for this run, and nothing this screen can throw away.
   */
  function readStoredHere() {
    const kept = readStored();
    return kept && kept.chapter === chapterOn() ? kept : null;
  }

  /** The chapter that is being played or has just ended. */
  function chapterOn() {
    return ctx.campaign && ctx.campaign.chapter ? ctx.campaign.chapter.id : CG_CHAPTER;
  }

  /**
   * The chapter the title has chosen, and whether it was finished, and in what time at the best: {done, best,
   * lamps} or null (ctx.campaign.record(chapter): the save keeps the shortest time a finished chapter took).
   */
  function readPick() {
    const id = ctx.campaign && typeof ctx.campaign.picked === 'function' ? ctx.campaign.picked() : CG_CHAPTER;
    shownPick = PICK_CHAPTERS.includes(id) ? id : CG_CHAPTER;
    shownRecord = (ctx.campaign && ctx.campaign.record(shownPick)) || null;
  }

  /** Does a start of `chapter` go on from a stored place on its way? One place is stored, and it may be the other chapter's. */
  const goesOnIn = (kept, chapter) => beyondStart(kept) && kept.chapter === chapter;

  /** What a press that plays `chapter` adds to its start: it goes on from a stored place on the way, else it begins. Storage is read at the press. */
  const goingOn = (chapter) => (goesOnIn(readStored(), chapter) ? { resume: true } : null);

  /** The chapter that comes after the one that has just ended, or null. */
  function nextChapter() {
    const id = ctx.campaign && typeof ctx.campaign.next === 'function' && shownEnd && shownEnd.chapter ? ctx.campaign.next(shownEnd.chapter) : null;
    return PICK_CHAPTERS.includes(id) ? id : null;
  }

  /** The place the way of the chapter that is played ends at, as its level names it: {id, zh, en}, or null. */
  function lastPlace() {
    const chapter = ctx.campaign && ctx.campaign.chapter ? ctx.campaign.chapter : null;
    const route = chapter && chapter.level ? chapter.level.route : null;
    const last = route && route.length ? route[route.length - 1] : null;
    return last && last.zh ? last : null;
  }

  /** The place the chapter that is played begins at, as its level names it: {id, zh, en}, or null. */
  function startPlace() {
    const chapter = ctx.campaign && ctx.campaign.chapter ? ctx.campaign.chapter : null;
    const list = chapter && chapter.level ? chapter.level.checkpoints : null;
    if (!list) return null;
    for (let i = 0; i < list.length; i++) if (list[i].id === 'start') return list[i];
    return list[0] || null;
  }
  const beyondStart = (kept) => !!kept && kept.beyond === true;
  /** The place a checkpoint is named after, in the language in use (the level holds both). */
  const placeName = (kept) => (getLanguage() === 'zh' ? kept.zh : kept.en) || kept.id;

  // A button that throws a stored checkpoint away asks once (owner's decision B-23): the first press changes
  // its label for SURE_MS, a second press within that time does it. There is no dialog. Where nothing would
  // be lost (no checkpoint past the start is stored at the moment of the press), one press does it.
  // What the second game is called where it is offered (owner's decision H-8): with companions, chapter 1 by
  // its name; a run of one (CONFIG.campaign.squad.size 1) is the prologue of the previews, in its own words.
  const fourUp = () => (config.campaign && config.campaign.squad.size > 1 ? 1 : 0);
  const CG_WORDS = {
    about: ['campaign.title.about', 'campaign.squad.title.about', 'campaign.squad.title.aboutBus'],
    done: ['campaign.title.done', 'campaign.squad.title.done', 'campaign.squad.title.doneBus'],
    // A chapter after the first has one form of each.
    // (`full`: finished once with nobody of its audience disturbed.)
    c2: { about: 'campaign.squad.title.c2.about', done: 'campaign.squad.title.c2.done', full: 'campaign.squad.title.c2.full' },
    fresh: ['campaign.title.fresh', 'campaign.squad.title.fresh'],
    restart: ['campaign.pause.restart', 'campaign.squad.pause.restart'],
    next: ['campaign.end.next', 'campaign.squad.end.next'],
  };
  /** Which of a title line's forms holds: of a run of one, of four, or of four to the bus in the yard. */
  const roadForm = () => (fourUp() && config.campaign.yard ? 2 : fourUp());
  $('end-next').dataset.i18n = CG_WORDS.next[fourUp()];
  const twoStep = {
    fresh: { button: btnFresh, label: btnFresh, kept: () => { const kept = readStored(); return goesOnIn(kept, shownPick) ? kept : null; }, get key() { return CG_WORDS.fresh[fourUp()]; } },
    chapter: { button: btnChapter, label: $('btn-chapter-text'), kept: readStoredHere, get key() { return CG_WORDS.restart[fourUp()]; } },
  };
  let sure = null;                // the entry of twoStep that waits for its second press
  let sureTimer = 0;

  function wordTwoStep() {
    for (const name in twoStep) {
      const entry = twoStep[name];
      entry.label.textContent = t(entry === sure ? 'campaign.menu.sure' : entry.key);
      entry.button.classList.toggle('is-sure', entry === sure);
    }
  }

  /** Whatever waited for a second press waits no longer. */
  function unsure() {
    clearTimeout(sureTimer);
    if (!sure) return;
    sure = null;
    wordTwoStep();
  }

  function pressTwoStep(entry, act) {
    const second = sure === entry;
    unsure();
    if (second || !beyondStart(entry.kept())) { act(); return; }
    sure = entry;
    wordTwoStep();
    sureTimer = setTimeout(unsure, SURE_MS);
    events.emit('ui:click', {});
  }

  /**
   * The second line of the title's button, in its three forms, of the chapter that is chosen: what it is (nothing
   * is stored past its start and it was never finished), where a stored run goes on, or that it was finished and
   * in what time at the best.
   */
  // Everything on the title that depends on what storage holds is said by this line, by the small button under
  // it and by which half of the switch is chosen (aria-checked), and by nothing else: no class, style or display
  // of another element follows it.
  function wordRoadButton() {
    for (let i = 0; i < pickHalves.length; i++) pickHalves[i].setAttribute('aria-checked', String(pickHalves[i].dataset.chapter === shownPick));
    const goesOn = goesOnIn(shownStored, shownPick);
    const later = CG_WORDS[shownPick] || null;
    if (goesOn && fourUp()) {
      // The chapter and the place, each on one line: where the button is narrow the line breaks at the dot.
      setPhrases(roadLine, t('campaign.title.continueAt', { chapter: t(`campaign.chapter.${shownPick}`), name: placeName(shownStored) }));
    } else if (goesOn) {
      // The place keeps to one line: where the button is narrow the line breaks before it.
      const place = document.createElement('span');
      place.textContent = placeName(shownStored);
      setFramed(roadLine, t('campaign.title.continue'), { name: place });
    } else if (later) {
      const done = shownRecord && shownRecord.done && shownRecord.best > 0;
      setPhrases(roadLine, done ? t(shownRecord.disturbed === 0 ? later.full : later.done, { time: formatTime(shownRecord.best), n: shownRecord.lamps | 0 }) : t(later.about));
    } else if (shownRecord && shownRecord.done && shownRecord.best > 0) {
      // (A result kept from before lamps were counted has none: its line says the time alone.)
      const lamps = shownRecord.lamps | 0;
      setPhrases(roadLine, t(CG_WORDS.done[lamps > 0 ? roadForm() : fourUp()], { time: formatTime(shownRecord.best), n: lamps }));
    } else {
      setPhrases(roadLine, t(CG_WORDS.about[roadForm()]));
    }
    roadLine.classList.toggle('is-continue', goesOn);
  }

  /**
   * The parts of the screen that is up which belong to one game or depend on what is stored. They carry no
   * data-for: the loop over the screens' parts leaves them alone, and this decides each of them.
   */
  function showRoadParts() {
    const road = ctx.game === 'campaign';
    const beyond = beyondStart(shownStored);
    const ended = screen === 'chapterend';
    const failed = ended && !!(shownEnd && shownEnd.failed);
    btnFresh.hidden = !(screen === 'title' && goesOnIn(shownStored, shownPick));
    btnRestart.hidden = !(screen === 'pause' && !road);
    btnChapter.hidden = !(screen === 'pause' && road);
    btnPauseRetry.hidden = !(screen === 'pause' && road && beyond);
    btnRetry.hidden = !failed;
    btnNext.hidden = !(ended && !failed && nextChapter());
    btnWalk.hidden = !(ended && !failed);
  }

  function wordTitle() {
    const best = shownBest;
    const line = $('title-best');
    if (best.score > 0) {
      setFramed(line, t('hud.menu.best'), { score: numberNode(formatInt(best.score)), wave: numberNode(best.wave | 0) });
    } else {
      line.textContent = t('hud.menu.noBest');
    }
    wordRoadButton();
  }

  /** What the second game's button does: the chosen chapter, from its stored place when it has one. */
  function startRoad() {
    events.emit('ui:start', { game: 'campaign', chapter: shownPick, ...goingOn(shownPick) });
  }

  /** A press on a half of the title's switch: it is chosen; the one that is chosen starts (whoever saw nothing start presses it again). */
  function pressHalf(id) {
    if (id === shownPick) startRoad();
    else pickChapter(id);
  }

  /** That chapter is chosen, and the choice is kept. The next Enter plays it. */
  function pickChapter(id) {
    unsure();
    if (ctx.campaign && typeof ctx.campaign.choose === 'function') ctx.campaign.choose(id);
    shownStored = readStored();
    shownPick = id;
    shownRecord = (ctx.campaign && ctx.campaign.record(id)) || null;
    showRoadParts();
    wordRoadButton();
    focusOn($('btn-campaign'));
    events.emit('ui:click', {});
  }

  function fillTitle(data) {
    shownBest = (data && data.best) || {};
    wordTitle();
  }

  function wordPause() {
    const line = $('pause-sub');
    if (shownPause.chapter) {
      // A campaign has no wave and no score to report: the line says where the player is, and the chapter's
      // clock, which the play screen does not show (owner's decision B-18).
      setFramed(line, `${chapterLine(shownPause.chapter)}${PHRASE_JOIN}${t('campaign.pause.time')}`, { time: numberNode(formatTime(shownPause.clock)) });
    } else if (shownPause.wave > 0) {
      setFramed(line, t('hud.menu.paused'), { wave: numberNode(shownPause.wave), score: numberNode(formatInt(shownPause.points)) }, true);
    } else {
      line.textContent = t('hud.menu.pausedPrep');
    }
  }

  /**
   * What each of a run's two ways back costs, under its name, before it is pressed: the stored checkpoint by
   * its place and a retry on the count; the chapter's start by its place and the checkpoint (or, while nothing
   * beyond the start is stored, by its place alone: there is nothing to clear).
   */
  function wordPauseCosts() {
    const start = shownPause.chapter ? startPlace() : null;
    const back = shownPause.chapter && beyondStart(shownStored);
    const retryCost = $('pause-retry-cost');
    const restartCost = $('pause-restart-cost');
    fillPhrases(retryCost, back ? t('campaign.pause.retryCost', { name: placeName(shownStored) }) : '');
    retryCost.hidden = !back;
    fillPhrases(restartCost, start ? t(back ? 'campaign.pause.restartCost' : 'campaign.pause.restartFree', { name: placeName(start) }) : '');
    restartCost.hidden = !start;
  }

  function fillPause() {
    const run = runShown();
    shownPause = { wave: ctx.director ? ctx.director.wave | 0 : 0, points: ctx.score ? ctx.score.score : 0, chapter: run ? run.chapter : null, clock: run ? run.clock : 0 };
    wordPause();
    wordPauseCosts();
  }

  /** The campaign run that is on, as its snapshot gives it, or null in the wave game. */
  function runShown() {
    if (ctx.game !== 'campaign' || !ctx.campaign) return null;
    return ctx.campaign.snapshot();
  }

  /** A chapter by name: the campaign's name and the chapter's, "末班车 · 老街". */
  const chapterLine = (chapter) => `${t('campaign.name')} · ${t(`campaign.chapter.${chapter}`)}`;

  /**
   * The end of a chapter, in its two forms. Finished: the time, the times down and the retries of the line
   * of play that arrived, and what comes next. Failed: the time and, when a checkpoint past the start is
   * stored, its name; the first button then goes back to it, and otherwise tries the chapter again.
   */
  function wordChapterEnd() {
    const end = shownEnd;
    const failed = !!end.failed;
    const beyond = failed && beyondStart(shownStored);
    const own = (!failed && END_WORDS[end.chapter]) || null;
    const last = own && own.place ? lastPlace() : null;
    $('end-chapter').textContent = last ? `${t('campaign.end.done')}${PHRASE_JOIN}${placeName(last)}` : end.chapter ? chapterLine(end.chapter) : '';
    // A chapter with one after it leads on by its first button; the last one says that more is being made.
    const next = failed ? null : nextChapter();
    $('btn-next-text').textContent = next ? t('campaign.end.nextChapter', { name: t(`campaign.chapter.${next}`) }) : '';
    const after = $('end-next');
    after.hidden = failed || !!next || !!ctx.portal;      // a site's page holds a finished game: no word of what is being made
    after.dataset.i18n = CG_WORDS.next[fourUp()];
    after.textContent = t(CG_WORDS.next[fourUp()]);
    // A run with companions that arrived (owner's decision H-10): a lamp for each survivor, lit for those who
    // arrived, in their colour with their shape; the time; the metres of the way; and no count of anybody's
    // (the times down and the retries are the result of a run of one, and of chapter 2: its own words say so). The lamps are elements of the page from
    // the start: they are shown and lit, never made.
    const lamps = failed || !end.lamps ? [] : end.lamps;
    const four = lamps.length > 0;
    $('end-lamps-row').hidden = !four;
    // A chapter that ends at the bus says who is on it, and names who is not (owner's decision L-6).
    const byBus = four && Array.isArray(end.aboard);
    const label = $('end-lamps-row').firstElementChild;
    label.dataset.i18n = byBus ? 'campaign.squad.end.aboard' : own ? own.lamps : 'campaign.squad.end.lamps';
    label.textContent = t(label.dataset.i18n);
    $('end-metres-row').hidden = !four;
    $('end-downs-row').hidden = failed || (four && !(own && own.counts));
    $('end-retries-row').hidden = failed || (four && !(own && own.counts));
    const lampNodes = $('end-lamps').children;
    for (let i = 0; i < lampNodes.length; i++) {
      const node = lampNodes[i];
      const lamp = lamps.find((l) => l.id === node.dataset.who);
      node.hidden = !lamp;
      node.classList.toggle('is-lit', !!lamp && lamp.lit);
    }
    const far = $('end-metres-n');
    far.textContent = String(Math.round(end.metres > 0 ? end.metres : 0));
    setFramed($('end-metres'), t('campaign.squad.end.far'), { n: far });
    // The two figures are elements of the page from the start and are only moved and filled: a chapter that
    // has ended leaves the screen's tree as a page that has seen none has it.
    const downs = $('end-downs-n');
    const again = $('end-retries-n');
    // The times down of the whole line of play that arrived, every try of it (the result's `downsAll`).
    downs.textContent = String(end.downsAll | 0);
    again.textContent = String(end.retries | 0);
    setFramed($('end-downs'), t('campaign.end.count'), { n: downs });
    setFramed($('end-retries'), t('campaign.end.count'), { n: again });
    wordAudience(failed || !own ? null : audienceOf(end.disturbed, end.fewest), end.disturbed);
    $('end-checkpoint').hidden = !beyond;
    $('end-checkpoint').textContent = beyond ? t('campaign.end.checkpoint', { name: placeName(shownStored) }) : '';
    // Where the next try begins and with what: the failed run's result says it (`next`: the stored
    // checkpoint with the health a start there gives, or the chapter's start).
    const from = $('end-from');
    const tryAt = failed ? end.next : null;
    let line = '';
    let names = false;
    if (tryAt && tryAt.beyond === true) {
      // "At least" is the rules' promise for every start beyond the first (stored().floor), not the health
      // this one start happens to give: with 62 stored the line read "at least 62 health".
      const floor = shownStored && shownStored.floor > 0 ? Math.min(shownStored.floor, tryAt.health) : tryAt.health;
      if (floor > 0) line = t('campaign.end.from', { name: placeName(tryAt), n: Math.round(floor), time: formatTime(tryAt.clock) });
    } else if (tryAt) {
      line = t('campaign.end.fromStart', { name: placeName(tryAt) });
    } else if (own) {
      line = leftLine(lamps.filter((l) => !l.lit).map((l) => l.id), own.left);
      names = line !== '';
    } else if (byBus) {
      line = leftLine(end.left);
      names = line !== '';
    }
    from.hidden = line === '';
    from.classList.toggle('is-names', names);
    fillPhrases(from, line);
    $('btn-retry-text').textContent = t(beyond ? 'campaign.menu.retry' : 'campaign.end.again');
  }

  /** The row for the audience (chapter 2): the picture with as many heads turned, the number or that there is none, and what it is beside other runs. */
  function wordAudience(said, n) {
    const row = $('end-show');
    row.hidden = !said;
    if (!said) return;
    row.classList.toggle('is-none', said.none);
    const heads = row.querySelectorAll('.show-head');
    for (let i = 0; i < heads.length; i++) heads[i].classList.toggle('is-turned', i < said.turned);
    $('end-show-none').hidden = !said.none;
    $('end-show-full').hidden = !said.none;
    $('end-show-count').hidden = said.none;
    const figure = $('end-show-n');
    figure.textContent = String(n);
    setFramed($('end-show-count'), t('campaign.result.c2.disturbed.count'), { n: figure });
    const best = $('end-show-best');
    best.hidden = said.key === '';
    best.textContent = said.key ? t(said.key, said.args) : '';
  }

  function fillChapterEnd(result) {
    shownEnd = { chapter: null, done: false, failed: false, time: 0, downs: 0, retries: 0, ...(result || {}) };
    // Who arrived: the result's own word (`arrived`, ids) where it has one, else the squad as the run ended.
    const run = runShown();
    shownEnd.lamps = lampsOf(run ? run.squad : null, shownEnd.arrived);
    root.dataset.end = shownEnd.failed ? 'failed' : 'done';
    $('end-time').textContent = formatTime(shownEnd.time);
    // Enter does the first thing a player wants there: back to the checkpoint after a failure; after an
    // arrival, on into the chapter after it, or, where none is, the title (walking the chapter again is the
    // other button, a choice and not a reflex).
    primaryButton.chapterend = shownEnd.failed ? btnRetry : nextChapter() ? btnNext : $('btn-quit');
    wordChapterEnd();
  }

  /** Kills by zombie type, in the order of CONFIG.zombies; names come from the string table, counts are numbers. */
  function wordTally() {
    const st = shownStats;
    const line = $('over-tally');
    const byType = st.byType || {};
    line.textContent = '';
    const add = (name, n) => {
      const item = document.createElement('span');
      item.append(name, numberNode(n));
      line.appendChild(item);
    };
    for (const type in config.zombies) {
      const n = byType[type] | 0;
      if (n > 0) add(t(`common.zombie.${type}`), n);
    }
    if ((st.grenadeKills | 0) > 0) add(t('hud.report.explosive'), st.grenadeKills | 0);
    line.hidden = !line.firstChild;
  }

  function fillGameOver(stats) {
    const st = stats || {};
    const kills = st.kills | 0;
    const headshots = st.headshots | 0;
    $('over-score').textContent = formatInt(st.score);
    $('over-stamp').hidden = !st.isNewBest;
    $('over-best').hidden = !!st.isNewBest || !(st.best > 0);
    $('over-best-score').textContent = formatInt(st.best);
    $('over-wave').textContent = st.wave | 0;
    $('over-time').textContent = formatTime(st.time);
    $('over-kills').textContent = formatInt(kills);
    $('over-headshots').textContent = formatInt(headshots);
    $('over-headshot-rate').textContent = kills > 0 ? `${Math.round((headshots / kills) * 100)}%` : '';
    $('over-accuracy').textContent = Math.round((st.accuracy > 0 ? Math.min(1, st.accuracy) : 0) * 100);
    $('over-combo').textContent = st.bestCombo | 0;
    shownStats = st;
    wordTally();
  }

  function showScreen(name, data) {
    screen = name === 'title' || name === 'pause' || name === 'gameover' || name === 'chapterend' ? name : null;
    // 'scene': nothing of the HUD and no menu, while a chapter's last scene is looked at (src/main.js).
    root.dataset.screen = screen || (name === 'scene' ? 'scene' : 'play');
    // The parts of the play HUD that belong to one game only are told apart by this in the style sheet.
    root.dataset.game = ctx.game === 'campaign' && screen !== 'title' ? 'campaign' : 'wave';
    // How a chapter ended belongs to its end screen alone (fillChapterEnd sets it below).
    if (screen !== 'chapterend') delete root.dataset.end;
    if (screen === 'chapterend') shownEnd = { failed: !!(data && data.failed), aboard: data ? data.aboard : null, chapter: data ? data.chapter : null };      // the spine's title is worded below, from this, and the way on is offered
    focusWanted = null;             // a request left over from the screen before belongs to that screen
    unsure();                       // ... and so does a first press that waited for its second
    // Storage is read for the title, every time it comes up, and for a campaign run's own screens: never
    // on a screen of the wave game.
    if (screen === 'title') shownStored = readStored();
    else if (screen && ctx.game === 'campaign') shownStored = readStoredHere();
    if (screen === 'title') readPick();
    setView('main');
    for (let i = 0; i < screenParts.length; i++) {
      screenParts[i].node.hidden = !screen || screenParts[i].screens.indexOf(screen) < 0;
    }
    showRoadParts();
    $('menu-actions').classList.toggle('actions--row', screen === 'gameover');
    menuCol.scrollTop = 0;
    syncLookMode();
    menu.classList.toggle('is-open', !!screen);
    menu.classList.toggle('is-intro', !!screen);     // just arrived: the stylesheet hangs entrance motion on this
    clearTimeout(armTimer);
    menu.classList.remove('is-arming');

    if (screen === 'title') {
      reset();
      calmVitalsFx();
      fillTitle(data);
      focusOn(primaryButton.title);
    } else if (screen === 'pause') {
      fillPause();
      focusOn(primaryButton.pause);
    } else if (screen === 'gameover' || screen === 'chapterend') {
      const ended = screen;
      reset();
      if (ended === 'gameover') fillGameOver(data);
      else fillChapterEnd(data);
      // A trigger or key still held from the fight must not skip the report: the buttons take input
      // (and keyboard focus) only after a short grace period.
      menu.classList.add('is-arming');
      armTimer = setTimeout(() => {
        menu.classList.remove('is-arming');
        if (screen === ended && view === 'main') focusOn(primaryButton[ended]);
      }, GAMEOVER_ARM_MS);
    } else {
      // Back to the fight: keys must not land on a button that is no longer visible.
      const active = document.activeElement;
      if (active && active !== document.body && root.contains(active)) active.blur();
      radar.dirty = true;
    }
  }

  // Menu buttons emit synchronously so pointer lock and audio start inside the user gesture.
  $('btn-start').addEventListener('click', () => events.emit('ui:start', {}));
  // The second game's button goes on from a checkpoint past the start when one is stored at the press, and
  // begins the chapter otherwise. 'resume' starts at the stored checkpoint; 'retry' also counts the line of
  // play that is given up for it (src/campaign/checkpoint.js). Each of them says which chapter it means: the
  // title's two the one that is chosen, the others the one that is on. A start in one chapter while a place of the
  // other is stored asks nothing: that place is given up only when this chapter reaches one of its own.
  $('btn-campaign').addEventListener('click', startRoad);
  for (const half of pickHalves) half.addEventListener('click', () => pressHalf(half.dataset.chapter));
  btnFresh.addEventListener('click', () => pressTwoStep(twoStep.fresh, () => events.emit('ui:start', { game: 'campaign', chapter: shownPick })));
  // The finished screen of a chapter that has one after it leads on by one press.
  btnNext.addEventListener('click', () => { const id = nextChapter(); if (id) events.emit('ui:start', { game: 'campaign', chapter: id, ...goingOn(id) }); });
  btnRetry.addEventListener('click', () => events.emit('ui:start', { game: 'campaign', chapter: chapterOn(), resume: true, [CG_AGAIN]: true }));
  btnWalk.addEventListener('click', () => events.emit('ui:start', { game: 'campaign', chapter: chapterOn() }));
  btnPauseRetry.addEventListener('click', () => events.emit('ui:start', { game: 'campaign', chapter: chapterOn(), resume: true, retry: true }));
  btnChapter.addEventListener('click', () => pressTwoStep(twoStep.chapter, () => events.emit('ui:restart', {})));
  $('btn-resume').addEventListener('click', () => events.emit('ui:resume', {}));
  $('btn-again').addEventListener('click', () => events.emit('ui:restart', {}));
  $('btn-restart').addEventListener('click', () => events.emit('ui:restart', {}));
  $('btn-quit').addEventListener('click', () => events.emit('ui:quit', {}));
  // These two only change the view; 'ui:click' gives them the same audible answer as the buttons above.
  $('btn-settings').addEventListener('click', () => { events.emit('ui:click', {}); openSettings(); });
  $('btn-settings-back').addEventListener('click', () => { events.emit('ui:click', {}); closeSettings(); });

  /**
   * The pause keys also leave the pause menu. P always does. Esc does only where the pointer lock is not
   * in use: it is not a user activation, so the lock request made on resume would be refused and the
   * player dropped into the free-cursor look. Auto-repeat of the press that paused must not resume.
   */
  function isResumeKey(e) {
    if (screen !== 'pause' || view !== 'main' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.code ? e.code === 'KeyP' : (e.key === 'p' || e.key === 'P')) return true;
    const mode = ctx.input ? ctx.input.mode : '';
    return e.key === 'Escape' && (mode === 'fallback' || mode === 'touch');
  }

  menu.addEventListener('keydown', (e) => {
    const onButton = e.target instanceof HTMLButtonElement;
    if (e.key === 'Escape' && view === 'settings') {
      closeSettings();
      e.preventDefault();
    } else if (isResumeKey(e)) {
      events.emit('ui:resume', {});
      e.preventDefault();
    } else if (onButton && e.repeat && (e.key === ' ' || e.key === 'Enter')) {
      // A key held since the fight (Space to jump) auto-repeats onto the freshly focused button;
      // only a new press may activate it.
      e.preventDefault();
    } else if (onButton && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.target.id === 'btn-campaign' || pickHalves.includes(e.target))) {
      // Left/Right on the second game's button or on its switch chooses the chapter beside.
      const at = pickHalves.findIndex((half) => half.dataset.chapter === shownPick) + (e.key === 'ArrowRight' ? 1 : -1);
      if (pickHalves[at] && !e.repeat) pickChapter(pickHalves[at].dataset.chapter);
      e.preventDefault();
    } else if (onButton && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      // Up/Down walk the visible buttons, like a console menu.
      const buttons = Array.from(menu.querySelectorAll('button')).filter((b) => b.offsetParent !== null);
      const at = buttons.indexOf(e.target);
      if (at >= 0 && buttons.length > 1) {
        focusOn(buttons[(at + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]);
      }
      e.preventDefault();
    }
    // Keys pressed inside a menu belong to the menu: gameplay listeners further up never see them
    // (and so cannot cancel the default action of Space, Enter or the arrow keys on a control).
    e.stopPropagation();
  });

  // Focus can fall back to the page (a click on the backdrop, or a frame that has only just been focused).
  // The first menu key then lands on the open menu instead of being lost, Enter still means "go", and
  // Esc and the pause keys do what they do inside the menu.
  document.addEventListener('keydown', (e) => {
    if (app && app.inert) return;   // something of a site's lies over the game: the keys are not the menu's (src/portal/)
    if (!screen || menu.contains(document.activeElement) || menu.classList.contains('is-arming')) return;
    const key = e.key;
    if (key === 'Escape' && view === 'settings') {
      closeSettings();
      e.preventDefault();
      return;
    }
    if (isResumeKey(e)) {
      events.emit('ui:resume', {});
      e.preventDefault();
      e.stopPropagation();          // as inside the menu: gameplay never sees the key that left it
      return;
    }
    if (key === ' ' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && view === 'main' && focusWanted && focusWanted === primaryButton[screen] && mayFocus()) {
      // Space on the button the screen wanted focused presses it, as it would have with the focus there.
      // Gameplay never sees the press that started the run: it would be a jump.
      focusOn(focusWanted);
      primaryButton[screen].click();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (key !== 'Enter' && key !== 'Tab' && key !== 'ArrowDown' && key !== 'ArrowUp') {
      // Any other key still makes good the focus the screen asked for before it was allowed (Esc is the
      // one key browsers do not count as the user acting, so it can leave the request standing).
      if (focusWanted && mayFocus()) focusOn(focusWanted);
      return;
    }
    const target = view === 'settings' ? settingInputs.sensitivity : primaryButton[screen];
    focusOn(target);
    if (key === 'Enter' && !e.repeat && view === 'main') target.click();
    e.preventDefault();
  });

  // Where the browser does not say whether the user has acted, the first key or pointer going down is the
  // sign; it is taken on the way down to the page, so the key handlers above already find it set.
  if (!navigator.userActivation) {
    const onGesture = () => {
      gestureSeen = true;
      window.removeEventListener('keydown', onGesture, true);
      window.removeEventListener('pointerdown', onGesture, true);
    };
    window.addEventListener('keydown', onGesture, true);
    window.addEventListener('pointerdown', onGesture, true);
  }
  // A pointer on the menu has chosen its own place: a key after it must not pull the focus elsewhere.
  menu.addEventListener('pointerdown', () => { focusWanted = null; });
  // The focus is back in the frame: a request that waited for it is carried out, unless the way back
  // (Tab from the page around) has already put the focus on a control of the menu.
  if (framed) {
    window.addEventListener('focus', () => {
      if (focusWanted && screen && !menu.contains(document.activeElement) && mayFocus()) focusOn(focusWanted);
    });
  }

  // ---- wording -----------------------------------------------------------------------------------
  // Lines with a counter of their own inside them: the words around it are the table's.
  const framedLines = [
    { node: text.waveNo.el.parentNode, key: 'hud.wave.plate', parts: { n: text.waveNo.el } },
    { node: text.comboCount.el.parentNode, key: 'hud.combo.plate', parts: { n: text.comboCount.el } },
    { node: $('over-best'), key: 'hud.report.best', parts: { score: $('over-best-score') } },
  ];

  /**
   * Word everything in the language in use. A node that names its entry is filled by localize(); the rest is
   * what was built around numbers or out of several entries, from what each of them last showed.
   */
  function wordAll() {
    localize(root);
    for (let i = 0; i < framedLines.length; i++) setFramed(framedLines[i].node, t(framedLines[i].key), framedLines[i].parts, true);
    showMenuTitle();
    showOtherName();
    if (coachLine) wordCoachLine();
    else if (coachEl.classList.contains('is-road')) wordRoadHint();
    else if (!coachEl.classList.contains('is-line')) coachEl.innerHTML = coachMarkup(isTouch, freeLook);
    wordRoadButton();
    wordTwoStep();
    if (shownBest) wordTitle();
    if (shownPause) { wordPause(); wordPauseCosts(); }
    if (shownStats) wordTally();
    if (shownEnd) wordChapterEnd();
    wordBanner();
    wordCount();
    wordGoal();
    wordDown();
    wordSaid();
    if (cg && cg.verb.v === CG_MATE) cg.verb.v = null;       // the prompt on a companion: the next frame words it again
    if (cg && cg.healVerb.v === CG_MATE) cg.healVerb.v = null;   // and the medicine's ring, where it names one
    showLanguage();
  }

  // A change of language can come at any moment and from anywhere, with any screen up. The controls are not
  // rebuilt, so the focus stays where it is; what was sized by a text is fitted to the new one.
  onLanguageChange(() => {
    wordAll();
    toasts.reword(rewordToast);
    pops.reword(wordPop);
    toasts.measure();
    if (screen && view === 'settings') showQualityNote();
  });

  // ---- start-up ---------------------------------------------------------------------------------
  // Promote the parked font stylesheet (see index.html) once it has loaded.
  const fontLink = document.getElementById('font-css');
  if (fontLink && fontLink.media !== 'all') {
    const promote = () => { fontLink.media = 'all'; };
    if (fontLink.sheet) promote();
    else fontLink.addEventListener('load', promote, { once: true });
  }

  const app = document.getElementById('app');
  if (app && app.clientHeight > 0) {
    viewHalfH = app.clientHeight / 2;
    viewHalfW = app.clientWidth / 2;
    document.documentElement.style.setProperty('--app-w', `${app.clientWidth}px`);
    document.documentElement.style.setProperty('--app-h', `${app.clientHeight}px`);
  }
  wordAll();
  showAllSettings();

  /**
   * How many rows the notice lane shows now, how many it may, and the most it has held at once since a run was
   * last started ('ui:start'): for the tools (tools/smoke.mjs, tools/hudfit.mjs) and the talk's snapshot.
   */
  const notices = () => ({ up: toasts.busy(), limit: noticeLimit(), most: laneMost });

  return { showScreen, update, reset, freshPlay, telling, notices };
}
