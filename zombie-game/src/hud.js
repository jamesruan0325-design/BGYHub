// DOM overlay: the in-game HUD and the title / pause / game-over menus with their shared settings panel.
//
// The markup is built here (index.html only carries the skeleton and every style rule), so ids and the
// code that drives them live in one file. update() polls the other systems each frame and touches the DOM
// only when a displayed value really changed: every node has a small cache cell remembering what was last
// written. One-shot feedback (hit marker, damage arcs, banners, toasts) is replayed through persistent
// Web Animations, so re-triggering never forces a layout and idle frames do no DOM work at all.

import { loadJSON } from './storage.js';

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
const COUNT_HOLD_MS = 1100;               // a countdown numeral keeps the toasts out of the way this long
const BOSS_WARN_MS = 1500;                // a boss warning's time on screen …
const BOSS_WARN_FADE_AT = 0.8;            // … the part of it after which the warning fades out …
const BOSS_WARN_HOLD_AT = 0.5;            // … and the part at which a charge's warning is stopped: early, so no late frame finds it fading
const BOSS_WARN_GRACE = 0.3;              // seconds a held charge warning may outlast the charge's length on paper
const PHRASE_JOIN = ' · ';                // what joins the parts of a line that names several things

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

const ICON = {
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
};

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
 * Set a line whose parts are joined by " · ". Each part goes into a span of its own together with the dot that
 * ends it (the style sheet keeps a span on one line), so where the line has to wrap it breaks after a dot.
 */
function setPhrases(node, line) {
  if (line.indexOf(PHRASE_JOIN) < 0) { node.textContent = line; return; }
  const parts = line.split(PHRASE_JOIN);
  node.textContent = '';
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    const span = document.createElement('span');
    span.textContent = last ? parts[i] : `${parts[i]} ·`;
    node.appendChild(span);
    if (!last) node.appendChild(document.createTextNode(' '));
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
  };
}

// ---------------------------------------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------------------------------------

// Two entries to a line. The entries with several key caps share the first column and are kept no wider
// than the WASD one, so the card stays narrow: its width is taken from the menu column beside it.
const KEYBOARD_MANUAL = [
  ['移动', ['W', 'A', 'S', 'D']], ['视角', ['鼠标']],
  ['开火', ['左键']], ['瞄准', ['右键']],
  ['武器', ['1-3', 'Q', '滚轮']], ['换弹', ['R']],
  ['冲刺', ['Shift']], ['跳跃', ['空格']],
  ['暂停', ['Esc', 'P']], ['手雷', ['G']],
];
const TOUCH_MANUAL = [
  ['左半屏', '拖动摇杆移动，推到底冲刺'],
  ['右半屏', '滑动转动视角'],
  ['开火键', '按住射击，按住时也能拖动视角'],
  ['自动开火', '射程内对准感染者自动射击'],
];
// An entry marked 'more' is one the smallest windows leave out: they have room for the first steps only.
const KEYBOARD_COACH = [
  ['WASD', '移动'], ['Shift', '冲刺', 'more'], ['鼠标', '视角'], ['左键', '开火'],
  ['右键', '瞄准', 'more'], ['R', '换弹', 'more'], ['G', '手雷', 'more'],
];
const TOUCH_COACH = [['左侧摇杆', '移动'], ['右侧滑动', '视角'], ['开火键', '射击']];
// Where the mouse cannot be locked (src/input.js, mode 'fallback') the cursor turns the view only as far as the
// frame reaches; resting it at an edge keeps turning. The card and the first-run hint say so in that mode
// (the hint in an entry of its own, which narrow windows leave out as well).
const FREE_LOOK_NOTE = '光标停在画面边缘持续转动';
const FREE_LOOK_COACH = ['光标停在画面边缘', '持续转动'];
const MANUAL_LOOK_ENTRY = 1;              // index of the look entry in KEYBOARD_MANUAL: the note belongs to it
const COACH_LOOK_ENTRY = 2;               // ... and in KEYBOARD_COACH: the extra entry follows it

const TIP_TEXT_KEYBOARD = ['', '弹匣将空 · 按 R 换弹', '弹匣已空 · 按 R 换弹', '弹药耗尽 · 按 1 换手枪', '换弹中'];
const TIP_TEXT_TOUCH = ['', '弹匣将空 · 点换弹键', '弹匣已空 · 点换弹键', '弹药耗尽 · 点武器键', '换弹中'];
const TIP_TONE = ['', 'warn', 'bad', 'bad', ''];

function manualMarkup(isTouch) {
  if (isTouch) {
    return TOUCH_MANUAL.map(([where, what]) => `<div><dt>${where}</dt><dd>${what}</dd></div>`).join('');
  }
  return KEYBOARD_MANUAL.map(([what, keys], i) =>
    `<div><dt>${keys.map((k) => `<kbd>${k}</kbd>`).join('')}</dt><dd>${what}</dd>${
      i === MANUAL_LOOK_ENTRY ? `<dd class="keys-note" id="manual-look" hidden>${FREE_LOOK_NOTE}</dd>` : ''}</div>`).join('');
}

function coachMarkup(isTouch, freeLook) {
  let out = '';
  const list = isTouch ? TOUCH_COACH : KEYBOARD_COACH;
  for (let i = 0; i < list.length; i++) {
    out += `<span${list[i][2] ? ' class="coach-more"' : ''}><em>${list[i][0]}</em>${list[i][1]}</span>`;
    if (freeLook && !isTouch && i === COACH_LOOK_ENTRY) {
      out += `<span class="coach-more coach-free"><em>${FREE_LOOK_COACH[0]}</em>${FREE_LOOK_COACH[1]}</span>`;
    }
  }
  return out;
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
  <div class="fx-vignette" id="hud-vignette"><i></i></div>
  <div class="fx-hurt" id="hud-hurt"></div>
  <div class="fx-dying"></div>
  ${repeat(arc, ARC_COUNT)}
</div>
<div class="hud" id="hud" aria-hidden="true">
  <canvas class="radar" id="hud-radar"></canvas>
  <div class="wave" id="hud-wave">
    <div class="wave-plate">
      <span class="wave-no">第<b class="num" id="hud-wave-no">1</b>波</span>
      <span class="wave-prep">备战</span>
      <span class="wave-tag">${boss.name}</span>
      <i class="wave-sep"></i>
      <span class="wave-left"><span id="hud-wave-label">剩余</span><b class="num" id="hud-wave-left">0</b><span id="hud-wave-unit"></span></span>
    </div>
    <div class="wave-track"><i id="hud-wave-bar"></i></div>
  </div>
  <div class="boss" id="hud-boss">
    <div class="boss-head">
      <span class="boss-name">${boss.name}</span>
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
    <div class="score"><span class="score-label">得分</span><b class="num score-num" id="hud-score">0</b></div>
    <div class="combo" id="hud-combo">
      <span class="combo-count"><b class="num" id="hud-combo-count">0</b>连杀</span>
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
    <span><span class="unlock-label">新武器</span><span class="unlock-name" id="hud-unlock-name"></span></span>
  </div>
  <div class="arsenal">
    <div class="powerups">
      <div class="chip" id="hud-chip-double">${ICON.double}<span>双倍伤害</span><b class="num" id="hud-chip-double-s">0</b><i class="chip-bar" id="hud-chip-double-bar"></i></div>
      <div class="chip" id="hud-chip-infinite">${ICON.infinity}<span>无限弹药</span><b class="num" id="hud-chip-infinite-s">0</b><i class="chip-bar" id="hud-chip-infinite-bar"></i></div>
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
  <div class="coach" id="hud-coach">${coachMarkup(isTouch, false)}</div>
</div>`;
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
      <h1 class="spine-title" id="menu-title">尸潮之夜</h1>
      <b class="seal" data-for="title" aria-hidden="true">封锁</b>
    </div>
    <div class="menu-col" id="menu-col">
      <div class="menu-main" id="menu-main">
        <p class="eyebrow" data-for="title">第一人称 · 波次生存</p>
        <p class="name-en" data-for="title" lang="en">NIGHT OF THE HORDE</p>
        <p class="pitch" data-for="title"><span>月下废站，孤身一人。</span><span>尸潮一波强过一波，你能撑到第几波？</span></p>
        <p class="sub" data-for="pause" id="pause-sub"></p>
        <section class="report" data-for="gameover" aria-label="本局战报">
          <div class="report-score">
            <div><span class="report-label">得分</span><b class="num report-total" id="over-score">0</b></div>
            <b class="stamp" id="over-stamp">新纪录</b>
            <span class="report-best" id="over-best">最高纪录 <b class="num" id="over-best-score">0</b></span>
          </div>
          <dl class="stats">
            <div><dt>抵达波次</dt><dd class="num" id="over-wave">0</dd></div>
            <div><dt>存活时间</dt><dd class="num" id="over-time">00:00</dd></div>
            <div><dt>击杀</dt><dd class="num" id="over-kills">0</dd></div>
            <div><dt>爆头</dt><dd><span class="num" id="over-headshots">0</span><small id="over-headshot-rate"></small></dd></div>
            <div><dt>命中率</dt><dd><span class="num" id="over-accuracy">0</span><small>%</small></dd></div>
            <div><dt>最高连杀</dt><dd class="num" id="over-combo">0</dd></div>
          </dl>
          <p class="tally" id="over-tally"></p>
        </section>
        <div class="actions" id="menu-actions">
          <button type="button" class="btn btn--go" id="btn-start" data-for="title">${ICON.play}<span>开始战斗</span>${isTouch ? '' : '<kbd>Enter</kbd>'}</button>
          <button type="button" class="btn btn--go" id="btn-resume" data-for="pause">${ICON.play}<span>继续</span></button>
          <button type="button" class="btn btn--go" id="btn-again" data-for="gameover">${ICON.play}<span>再来一局</span></button>
          <button type="button" class="btn" id="btn-restart" data-for="pause">重新开始</button>
          <button type="button" class="btn" id="btn-settings" data-for="title pause">设置</button>
          <button type="button" class="btn" id="btn-quit" data-for="pause gameover">返回标题</button>
        </div>
        <p class="best" data-for="title" id="title-best"></p>
      </div>
      <section class="settings" id="settings" aria-label="设置">
        <div class="field">
          <label for="set-sensitivity">灵敏度</label>
          <input type="range" id="set-sensitivity" min="0.3" max="2.5" step="0.05" value="1">
          <output class="num" id="out-sensitivity" for="set-sensitivity">1.00</output>
        </div>
        <div class="field">
          <label for="set-volume">音量</label>
          <input type="range" id="set-volume" min="0" max="1" step="0.01" value="0.8">
          <output class="num" id="out-volume" for="set-volume">80%</output>
        </div>
        <fieldset class="field field--seg" id="set-quality">
          <legend>画质</legend>
          <div class="seg">
            <input type="radio" name="set-quality" id="set-quality-auto" value="auto"><label for="set-quality-auto">自动</label>
            <input type="radio" name="set-quality" id="set-quality-low" value="low"><label for="set-quality-low">低</label>
            <input type="radio" name="set-quality" id="set-quality-medium" value="medium"><label for="set-quality-medium">中</label>
            <input type="radio" name="set-quality" id="set-quality-high" value="high"><label for="set-quality-high">高</label>
          </div>
          <p class="tally" id="set-quality-note" hidden>抗锯齿：重新载入后生效</p>
        </fieldset>
        <div class="field field--switch">
          <label for="set-muted">静音</label>
          <input type="checkbox" id="set-muted" role="switch">
        </div>
        <div class="field field--switch">
          <label for="set-invert-y">反转 Y 轴</label>
          <input type="checkbox" id="set-invert-y" role="switch">
        </div>
        <div class="field field--switch"${touchOnly}>
          <label for="set-auto-fire">触屏自动开火</label>
          <input type="checkbox" id="set-auto-fire" role="switch">
        </div>
        <button type="button" class="btn" id="btn-settings-back">返回</button>
      </section>
    </div>
  </div>
  <aside class="manual" id="manual" data-for="title pause" aria-label="操作说明">
    <h2 class="manual-title">操作</h2>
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
    waveNo: textCell($('hud-wave-no')), waveLabel: textCell($('hud-wave-label')), waveLeft: textCell($('hud-wave-left')),
    waveUnit: textCell($('hud-wave-unit')), bossPct: textCell($('hud-boss-pct')), bossWarn: textCell($('hud-boss-warn')),
    score: textCell($('hud-score')), comboCount: textCell($('hud-combo-count')), comboMult: textCell($('hud-combo-mult')),
    hp: textCell($('hud-hp')), weapon: textCell($('hud-weapon')), mag: textCell($('hud-mag')), res: textCell($('hud-res')),
    tip: textCell($('hud-tip-text')),
  };
  const flags = {
    wavePrep: flagCell($('hud-wave'), 'is-prep'), waveBoss: flagCell($('hud-wave'), 'is-boss'),
    bossOn: flagCell($('hud-boss'), 'is-on'), comboOn: flagCell($('hud-combo'), 'is-on'),
    hpLow: flagCell($('hud-vitals'), 'is-low'), spent: flagCell($('hud-vitals'), 'is-spent'),
    critical: flagCell($('hud-vignette'), 'is-critical'), dying: flagCell(root, 'is-dying'),
    endless: flagCell($('hud-ammo'), 'is-endless'), free: flagCell($('hud-ammo'), 'is-free'),
    magLow: flagCell($('hud-ammo'), 'is-low'), reloading: flagCell($('hud-ammo'), 'is-reloading'),
    xhairDim: flagCell($('hud-xhair'), 'is-dim'), xhairOff: flagCell($('hud-xhair'), 'is-off'),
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
  const unlockName = $('hud-unlock-name');
  const coachEl = $('hud-coach');
  const manualLook = $('manual-look');             // absent on a touch page
  const tipTexts = isTouch ? TIP_TEXT_TOUCH : TIP_TEXT_KEYBOARD;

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
   */
  function createStack(container, count, className, bodyMarkup, motion) {
    const rows = [];
    let sequence = 0;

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
      layout();
    }

    for (let i = 0; i < count; i++) {
      const node = document.createElement('div');
      node.className = className;
      node.innerHTML = bodyMarkup;
      container.appendChild(node);
      const row = {
        node, body: node.firstElementChild, parts: node.firstElementChild.children,
        active: false, fresh: false, order: 0, slot: -1, height: 0, above: 0, anim: null,
      };
      row.anim = oneShot(row.body, motion, calm);
      if (row.anim) row.anim.onfinish = () => release(row);
      rows.push(row);
    }

    return {
      /** Claim a row (the oldest one when all are busy), start its life and return it for filling. */
      push() {
        let row = null;
        for (let i = 0; i < rows.length; i++) {
          if (!rows[i].active) { row = rows[i]; break; }
          if (!row || rows[i].order < row.order) row = rows[i];
        }
        row.active = true;
        row.fresh = true;
        row.order = ++sequence;
        layout();
        replay(row.anim);
        return row;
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
        for (let i = 0; i < rows.length; i++) { halt(rows[i].anim); rows[i].active = false; }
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

  const hurtFrames = [{ opacity: HURT_FLASH_MAX }, { opacity: 0 }];   // scratch keyframes, rewritten per hit
  let hurtPeak = HURT_FLASH_MAX;

  let coachSeen = false;
  let coachLeft = 0;
  let freeLook = false;           // the card and the hint describe the free-cursor look (input mode 'fallback')
  let announceUntil = 0;          // performance.now() time until which a banner or countdown is on screen
  let warnLeft = 0;               // seconds of play a charge warning is still kept up for at the most (0: none is)
  let warnSince = 0;              // performance.now() time at which that warning came up
  let warnHeld = false;           // it has been stopped, at full strength

  // ---- feedback helpers -------------------------------------------------------------------------
  function toast(message, tone, iconMarkup) {
    if (!message) return;
    const row = toasts.push();
    row.node.dataset.tone = tone === 'warn' || tone === 'info' ? tone : 'good';
    row.parts[0].innerHTML = iconMarkup || '';
    setPhrases(row.parts[1], String(message));
    toasts.measure();
  }

  /** Banners and countdowns take width from the toast column on some layouts, so its lines may wrap anew. */
  function setAnnouncing(on) {
    if (flags.announcing.v === on) return;
    setFlag(flags.announcing, on);
    toasts.measure();
  }

  function pop(kind, amountText, tag) {
    const row = pops.push();
    row.node.dataset.kind = kind;
    row.parts[0].textContent = tag;
    row.parts[1].textContent = amountText;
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

  function banner(kind, main, bonus, sub) {
    halt(anim.count);
    bannerEl.dataset.kind = kind;
    bannerText.textContent = main;
    bannerBonus.textContent = bonus;
    bannerSub.textContent = sub;
    replay(anim.banner);
    announceUntil = performance.now() + MOTION.banner.ms;
  }

  /** Clockwise angle (radians) from the player's facing direction to a horizontal world offset. */
  function bearingOf(dx, dz, yaw) {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    return Math.atan2(dx * cos - dz * sin, -dx * sin - dz * cos);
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
    announceUntil = 0;
    warnLeft = 0;
    warnHeld = false;
    setFlag(flags.coach, false);
    setFlag(flags.announcing, false);
    radar.dirty = true;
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
    if (!isTouch) coachEl.innerHTML = coachMarkup(false, free);
  }

  events.on('game:start', () => {
    reset();
    calmVitalsFx();
    if (!coachSeen) {
      coachSeen = true;
      coachLeft = COACH_TIME;
      setFlag(flags.coach, true);
    }
  });

  events.on('wave:start', (e) => {
    if (!e) return;
    if (e.isBoss) banner('boss', `${config.zombies.boss.name}来袭`, '', `第 ${e.wave} 波`);
    else banner('wave', `第 ${e.wave} 波`, '', e.total > 0 ? `${e.total} 只感染者逼近` : '');
  });

  events.on('wave:clear', (e) => {
    if (!e) return;
    // score.onWaveClear folds the flawless bonus into `bonus`; show the two parts separately.
    const flawless = e.flawless ? config.score.flawlessBonus : 0;
    const base = (e.bonus || 0) - flawless;
    banner('clear', '清场完成', base > 0 ? `+${formatInt(base)}` : '', flawless > 0 ? `无伤奖励 +${formatInt(flawless)}` : '');
  });

  events.on('wave:countdown', (e) => {
    if (!e) return;
    halt(anim.banner);
    countLabel.textContent = `第 ${e.wave} 波`;
    countNum.textContent = e.seconds;
    replay(anim.count);
    announceUntil = performance.now() + COUNT_HOLD_MS;
  });

  events.on('zombie:hit', (e) => {
    if (!e) return;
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
    if (e && e.count >= COMBO_END_SHOWN_FROM) pop('end', `${e.count} 连杀`, '连杀中断');
  });

  events.on('player:hurt', (e) => {
    // The amount is the health actually lost, which the killing blow cuts short at whatever was left:
    // that blow is never a scratch.
    flashHurt(e ? (e.health <= 0 ? HURT_FLASH_FULL : e.amount) : 0);
    if (e && e.sourcePos) addArc(e.sourcePos.x, e.sourcePos.z);
  });

  events.on('player:heal', () => replay(anim.heal));

  events.on('pickup:collect', (e) => {
    if (e && e.label) toast(e.label, 'good', PICKUP_ICON[e.kind]);
  });

  events.on('ui:notify', (e) => {
    if (e) toast(e.text, e.tone, '');
  });

  events.on('weapon:unlock', (e) => {
    const def = e && config.weapons[e.weaponId];
    if (!def) return;
    unlockIcon.innerHTML = ICON[def.id] || '';
    unlockName.textContent = def.name;
    replay(anim.unlock);
    endCoach();
  });

  events.on('weapon:dryfire', () => replay(anim.dry));

  // A key for a weapon not found yet, or for a grenade when none is left: the place that shows it missing shakes.
  events.on('weapon:denied', (e) => {
    if (e) replay(e.what === 'grenade' ? anim.noNades : slotShakes[e.index]);
  });

  events.on('boss:spawn', () => toast(`${config.zombies.boss.name}现身`, 'warn', ''));

  events.on('boss:telegraph', (e) => {
    if (!e) return;
    const slam = e.kind === 'slam';
    setText(text.bossWarn, slam ? '震地 · 跳起躲开' : '冲锋 · 持续横移');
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
      setText(text.weapon, def.name);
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
        setText(text.tip, tipTexts[tip]);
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
    setText(text.waveLabel, resting ? (wave === 0 ? '开战' : '下一波') : '剩余');
    setText(text.waveLeft, shown);
    setText(text.waveUnit, resting ? '秒' : '');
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
      const tag = popKills > 1 ? `${popKills} 杀` : (popHeads > 0 ? '爆头' : '');
      pop(popHeads > 0 ? 'head' : 'kill', `+${formatInt(popAmount)}`, tag);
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
    if (state.mode === 'playing') coachLeft -= dt;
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
        const style = BLIPS[z.type] || BLIPS.walker;
        plot(z.pos.x, z.pos.z);
        g.globalAlpha = radar.clamped ? 0.55 : 1;
        g.fillStyle = style.hazard ? pal.hazard : pal.zombie;
        g.strokeStyle = pal.zombie;
        drawBlip(g, style.shape, style.r * k * (radar.clamped ? 0.8 : 1));
        if (style.hazard) drawBlip(g, 'ring', (style.r + 2) * k);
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

  // ---- per-frame entry point --------------------------------------------------------------------
  function update(dt) {
    // Title and game over hide the HUD entirely; their menus animate in CSS.
    if (screen === 'title' || screen === 'gameover') return;
    const step = dt > 0 ? dt : 0;
    const state = ctx.state || {};
    const player = ctx.player;
    const weapons = ctx.weapons;
    if (player) updateVitals(player, state);
    if (weapons) {
      updateArsenal(weapons, ctx.pickups, player, state);
      updateReticle(weapons);
    }
    if (ctx.director) updateWave(ctx.director);
    if (ctx.score) updateScore(ctx.score, state, step);
    if (ctx.pickups) updatePowerups(ctx.pickups);
    const now = performance.now();
    updateBoss(ctx.zombies ? ctx.zombies.boss : null, step, now);
    flushFeedback();
    updateArcs(player, now);
    setAnnouncing(now < announceUntil);
    syncLookMode();
    updateCoach(step, state);
    if (player) updateRadar(step, player);
  }

  // ---- menus ------------------------------------------------------------------------------------
  const focusOpts = { preventScroll: true };
  const primaryButton = { title: $('btn-start'), pause: $('btn-resume'), gameover: $('btn-again') };
  const screenTitles = { title: '尸潮之夜', pause: '暂停', gameover: '你倒下了' };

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

  function setView(next) {
    view = next;
    menu.dataset.view = next;
    menuTitle.textContent = next === 'settings' ? '设置' : (screenTitles[screen] || screenTitles.title);
    menuCol.scrollTop = 0;          // every view opens at its top, wherever the one before it was scrolled to
  }

  function openSettings() {
    if (!screen) return;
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

  function fillTitle(data) {
    const best = (data && data.best) || {};
    const line = $('title-best');
    if (best.score > 0) {
      line.innerHTML = `最高纪录<b class="num">${formatInt(best.score)}</b>分 · 第<b class="num">${best.wave | 0}</b>波`;
    } else {
      line.textContent = '还没有纪录，今晚是第一夜';
    }
  }

  function fillPause() {
    const wave = ctx.director ? ctx.director.wave | 0 : 0;
    const points = ctx.score ? ctx.score.score : 0;
    $('pause-sub').innerHTML = wave > 0
      ? `第 <b class="num">${wave}</b> 波 · <b class="num">${formatInt(points)}</b> 分`
      : '备战中';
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

    // Kills by zombie type, in the order of CONFIG.zombies; names come from the config, counts are numbers.
    let tally = '';
    const byType = st.byType || {};
    for (const type in config.zombies) {
      const n = byType[type] | 0;
      if (n > 0) tally += `<span>${config.zombies[type].name}<b class="num">${n}</b></span>`;
    }
    if ((st.grenadeKills | 0) > 0) tally += `<span>爆炸击杀<b class="num">${st.grenadeKills | 0}</b></span>`;
    const line = $('over-tally');
    line.innerHTML = tally;
    line.hidden = tally === '';
  }

  function showScreen(name, data) {
    screen = name === 'title' || name === 'pause' || name === 'gameover' ? name : null;
    root.dataset.screen = screen || 'play';
    focusWanted = null;             // a request left over from the screen before belongs to that screen
    setView('main');
    for (let i = 0; i < screenParts.length; i++) {
      screenParts[i].node.hidden = !screen || screenParts[i].screens.indexOf(screen) < 0;
    }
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
    } else if (screen === 'gameover') {
      reset();
      fillGameOver(data);
      // A trigger or key still held from the fight must not skip the report: the buttons take input
      // (and keyboard focus) only after a short grace period.
      menu.classList.add('is-arming');
      armTimer = setTimeout(() => {
        menu.classList.remove('is-arming');
        if (screen === 'gameover' && view === 'main') focusOn(primaryButton.gameover);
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
    document.documentElement.style.setProperty('--app-w', `${app.clientWidth}px`);
    document.documentElement.style.setProperty('--app-h', `${app.clientHeight}px`);
  }
  showAllSettings();

  return { showScreen, update, reset };
}
