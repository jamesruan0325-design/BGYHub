// Unified gameplay input: keyboard + mouse (pointer lock, with a no-lock fallback look mode) and
// multi-touch controls built into #touch-root. DOM listeners only record what happened; update()
// folds the records into `state` once per frame and endFrame() clears the per-frame part.
import * as THREE from 'three';
import { adsLookScale, clamp } from './mathutil.js';
import { localize, onLanguageChange, t } from './i18n.js';
import { SPRINT_MIN_FORWARD } from './player.js';
import { isUnder, sparesTrigger } from './minds.js';

// ---- mouse / keyboard -------------------------------------------------------------------------
const MOUSE_RAD_PER_PX = 0.0022;   // at sensitivity 1
const MAX_MOUSE_STEP = 400;        // px; bigger single-event deltas are spikes, not hand movement
const LOCK_SETTLE_MS = 80;         // mouse deltas right after locking can carry the cursor's jump: dropped
const EDGE_ZONE = 0.16;            // fallback look: outer fraction of the canvas, left and right, that keeps turning
const EDGE_TURN_RATE = 3.6;        // rad/s with the cursor at the very edge
const EDGE_PITCH_ZONE = 0.14;      // the same for the top and bottom edges
const EDGE_PITCH_RATE = 1.2;       // rad/s; gentler than turning, the pitch range is short and ends in a hard stop
const EDGE_EXIT_HOLD = 0.4;        // seconds the turn carries on after the cursor left through a side edge
const WHEEL_NOTCH = 40;            // accumulated wheel pixels that make one weapon step
const WHEEL_COOLDOWN_MS = 120;     // at most one step per this long
const WHEEL_SMOOTH_DELTA = 50;     // px; a smaller single event comes from a trackpad or a smooth wheel, not a notch
const WHEEL_GESTURE_GAP_MS = 200;  // a swipe, its inertia included, is over after this long without wheel events
const RELOCK_COOLDOWN_MS = 1300;   // browsers refuse a new pointer lock for about a second after losing one
const RETRY_BACKOFF_MS = 800;      // pause between click-to-lock retries after a refusal
const MAX_LOCK_FAILURES = 4;       // consecutive refusals after which click-to-lock retries stop (sandboxed frame),
                                   // and requests at a start or resume too where none was ever granted

// ---- touch ------------------------------------------------------------------------------------
const TOUCH_RAD_PER_PX = 0.005;    // at sensitivity 1, slow drags
const TOUCH_ACCEL_FROM = 250;      // px/s; slower drags stay 1:1 for precise aim
const TOUCH_ACCEL_SPAN = 1500;     // px/s over which the boost ramps in
const TOUCH_ACCEL_GAIN = 0.6;      // extra look speed of a full flick
const STICK_DEADZONE = 0.14;
const STICK_SPRINT = 0.9;          // deflection past which the stick sprints
const STICK_TRAVEL = 0.8;          // knob travel in button units
const STICK_BASE_RADIUS = 1.1;     // base radius in button units (matches the stylesheet)
const AUTO_FIRE_RANGE = 60;        // metres; auto-fire and aim help reach no further (some weapons less, see assistRange)
const AUTO_FIRE_HOLD = 0.12;       // seconds the trigger stays down after the target slips off the crosshair
const AUTO_FIRE_CONE_WIDE = 2;     // a bloomed cone wider than this many target half-widths rests the trigger...
const AUTO_FIRE_CONE_TIGHT = 1;    // ...until it is back to this many (or has no bloom left)
const AIM_FRICTION = 0.45;         // share of the look speed taken off a slow drag while the crosshair is at a zombie
export const AIM_CHEST = 0.7;      // where the pitch pull aims: this far up the body cylinder (the launcher's range is set by it)
const AIM_PULL_REACH = 0.6;        // the pull helps while the crosshair passes within this many body heights of that point
const AIM_PULL_RATE = 0.6;         // rad/s
const AIM_PULL_REST = 0.4;         // seconds the pull stays off after the thumb steered up or down itself
const AIM_STEER_SLOPE = 0.5;       // a drag this steep (vertical over sideways travel) is such steering whichever way it goes
const AIM_THUMB_PLAY = 0.45;       // px up and down from where a thumb comes down that are a hand not keeping still, not
                                   // steering. A thumb that has steered and turns round has the whole play to cross,
                                   // twice this: still under one pixel, so a move of a whole one always counts
const AIM_STILL = 0.001;           // the view has not moved up or down while its aim direction's y stays within this
const AIM_AWAY_MAX = 1;            // seconds the pull waits for a zombie that swayed away from where the thumb aimed
const HOLD_SLACK = 1.25;           // a held button is let go when the finger is this many of its radii from its middle
const MOUSE_ID = 'mouse';          // stands in for a touch identifier (those are numbers)

/**
 * Keys that are held (movement, sprint). Two keys can drive the same direction. KeyE (use) and
 * KeyF (heal) are held too: what they do takes its time, and only a game mode that has something
 * to use or to heal with reads them (state.use, state.heal); the wave game does not. On a touch
 * screen such a mode asks for two held buttons in their place (holdButtons).
 */
export const HELD_CODES = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight',
  'KeyE', 'KeyF',
];
/** Keys that trigger once per press. */
export const ACTION_CODES = [
  'Space', 'KeyR', 'KeyG', 'KeyQ', 'KeyP', 'Escape',
  'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Numpad1', 'Numpad2', 'Numpad3', 'Numpad4', 'Numpad5', 'Numpad6',
];
/** `event.key` → code, for the rare keyboard event without `event.code`. */
const KEY_TO_CODE = {
  w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', r: 'KeyR', g: 'KeyG', q: 'KeyQ', p: 'KeyP', e: 'KeyE', f: 'KeyF',
  ' ': 'Space', spacebar: 'Space', escape: 'Escape', esc: 'Escape', shift: 'ShiftLeft', tab: 'Tab',
  arrowup: 'ArrowUp', arrowleft: 'ArrowLeft', arrowdown: 'ArrowDown', arrowright: 'ArrowRight',
  up: 'ArrowUp', left: 'ArrowLeft', down: 'ArrowDown', right: 'ArrowRight',
  1: 'Digit1', 2: 'Digit2', 3: 'Digit3', 4: 'Digit4', 5: 'Digit5', 6: 'Digit6',
};

const STYLE_ID = 'touch-controls-style';
// The scope button's words: what a tap does, under the icon and for a screen reader (keys of the string
// tables). With the scope up it reads the other way, so the player sees how to lower it.
const SCOPE_RAISE = { label: 'game.touch.scope', name: 'game.touch.scopeName' };
const SCOPE_LOWER = { label: 'game.touch.unscope', name: 'game.touch.unscopeName' };
// The free-cursor hint is two short lines of text: what is the matter (or what would mend it), and how
// to turn. Where the page leaves it too little width (see its stylesheet) the longer one wraps.
// These are the keys of the three lines in the string tables.
const HINT_UNLOCKED = 'game.hint.unlocked';
const HINT_RELOCK = 'game.hint.relock';
const HINT_EDGES = 'game.hint.edges';

// The palette repeats the HUD's (slate plates, bone ink, sodium amber, dried blood) on purpose,
// but nothing here depends on the page's own stylesheet. The free-cursor hint lies at the left
// edge, level with the crosshair in a low window, so it has to end short of the middle; the
// page may move it to suit its HUD.
// --tc-sl/sr/st/sb are the margins the controls keep from the left, right, top and bottom edges
// on top of their own. They are not taken from the screen's safe-area insets: the HUD and the
// menus do not follow those, so controls that did would slide onto HUD plates that stay put, and
// a page that does not ask for viewport-fit=cover is given zero insets anyway.
// The html:lang(en) rules are for English alone. A word of seven letters has to lie inside the
// ring of a button under its icon, where two Chinese characters do: in capitals of a condensed
// face, sized by the button. font-size-adjust sets whichever face is found to the same width of
// digit, so that a wide fallback takes no more room than the face the label was drawn for. The
// hint's two sentences are longer than the Chinese ones, so its type follows the window's width:
// the plate keeps to the half of a low window that it has and, where it takes a line more than
// the Chinese one, still ends above the toasts. Upright, the page lays it beside the kill pop-ups
// and right above the banners, and both are placed by the box of the Chinese plate: twelve
// characters of 1.06rem and the plate's own 28px wide, two lines of 1.4rem and its padding high.
// A window under 500px wide has no more room than that, so there the English plate keeps inside
// that box, in three lines of small type; from 500px up the pop-ups are far enough to the right
// for its two lines at the full size.
const STYLE = `
#touch-root{position:absolute;inset:0;z-index:10;pointer-events:none}
.tc-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;touch-action:none;
  -webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;
  --tc-u:58px;--tc-sl:0px;--tc-sr:0px;--tc-st:0px;--tc-sb:0px;
  --tc-ink:236,228,208;--tc-plate:27,39,48;--tc-amber:241,164,58;--tc-blood:169,36,27}
.tc-layer[hidden]{display:none}
.tc-zone{position:absolute;top:0;bottom:0;pointer-events:auto;touch-action:none}
.tc-move{left:0;width:45%}
.tc-look{right:0;width:55%}
.tc-stick{position:absolute;left:calc(var(--tc-sl) + var(--tc-u)*.5);bottom:calc(var(--tc-sb) + var(--tc-u)*.55);
  width:calc(var(--tc-u)*2.2);height:calc(var(--tc-u)*2.2);box-sizing:border-box;border-radius:50%;
  border:1.5px solid rgba(var(--tc-ink),.5);
  background:radial-gradient(circle,rgba(var(--tc-plate),.12) 0,rgba(var(--tc-plate),.12) 48%,rgba(var(--tc-plate),.46) 100%);
  opacity:.5;transition:opacity .16s ease}
.tc-stick.is-active{opacity:1}
.tc-knob{position:absolute;left:50%;top:50%;width:calc(var(--tc-u)*.94);height:calc(var(--tc-u)*.94);
  margin:calc(var(--tc-u)*-.47) 0 0 calc(var(--tc-u)*-.47);box-sizing:border-box;border-radius:50%;
  border:1.5px solid rgba(var(--tc-ink),.85);background:rgba(var(--tc-ink),.22);
  box-shadow:0 2px 10px rgba(0,0,0,.4);will-change:transform}
.tc-stick.is-sprint{border-color:rgb(var(--tc-amber))}
.tc-stick.is-sprint .tc-knob{border-color:rgb(var(--tc-amber));background:rgba(var(--tc-amber),.42)}
.tc-btn{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
  width:var(--tc-u);height:var(--tc-u);box-sizing:border-box;border-radius:50%;pointer-events:auto;touch-action:none;
  color:rgb(var(--tc-ink));background:rgba(var(--tc-plate),.56);border:1.5px solid rgba(var(--tc-ink),.6);
  box-shadow:0 2px 10px rgba(0,0,0,.4);letter-spacing:.12em;
  transition:transform .07s ease,background-color .07s ease,border-color .07s ease}
.tc-btn svg{display:block;width:40%;height:40%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.tc-btn span{margin-right:-.12em;text-shadow:0 1px 2px rgba(0,0,0,.8)}
.tc-btn.is-down{transform:scale(.93);background:rgba(var(--tc-amber),.5);border-color:rgb(var(--tc-amber))}
.tc-fire{right:calc(var(--tc-sr) + var(--tc-u)*.5);bottom:calc(var(--tc-sb) + var(--tc-u)*.5);
  width:calc(var(--tc-u)*1.62);height:calc(var(--tc-u)*1.62);gap:3px;font-size:12px;
  background:rgba(var(--tc-blood),.56);border:2px solid rgba(var(--tc-ink),.78)}
.tc-fire svg{width:38%;height:38%}
.tc-fire.is-down{background:rgba(var(--tc-blood),.9);border-color:rgb(var(--tc-ink))}
.tc-jump{right:calc(var(--tc-sr) + var(--tc-u)*2.33);bottom:calc(var(--tc-sb) + var(--tc-u)*.32)}
.tc-reload{right:calc(var(--tc-sr) + var(--tc-u)*2.27);bottom:calc(var(--tc-sb) + var(--tc-u)*1.46)}
.tc-grenade{right:calc(var(--tc-sr) + var(--tc-u)*1.46);bottom:calc(var(--tc-sb) + var(--tc-u)*2.27)}
.tc-swap{right:calc(var(--tc-sr) + var(--tc-u)*.32);bottom:calc(var(--tc-sb) + var(--tc-u)*2.33)}
.tc-btn[hidden]{display:none}
.tc-scope{right:calc(var(--tc-sr) + var(--tc-u)*.32);bottom:calc(var(--tc-sb) + var(--tc-u)*3.5)}
.tc-scope.is-on:not(.is-down){background:rgba(var(--tc-amber),.3);border-color:rgb(var(--tc-amber));
  box-shadow:0 0 0 3px rgba(var(--tc-amber),.3),0 2px 10px rgba(0,0,0,.4)}
.tc-pause{top:calc(var(--tc-st) + var(--tc-pause-top,4px));right:calc(var(--tc-sr) + var(--tc-pause-right,4px));
  width:56px;height:56px;background:none;border:0;box-shadow:none}
.tc-pause i{display:flex;align-items:center;justify-content:center;width:40px;height:40px;box-sizing:border-box;
  border-radius:6px;background:rgba(var(--tc-plate),.62);border:1.5px solid rgba(var(--tc-ink),.5)}
.tc-pause svg{width:20px;height:20px;stroke-width:3}
.tc-pause.is-down{transform:none;background:none}
.tc-pause.is-down i{background:rgba(var(--tc-amber),.5);border-color:rgb(var(--tc-amber))}
.tc-hint{position:absolute;left:24px;right:calc(50% + 30px);top:36%;box-sizing:border-box;width:fit-content;
  padding:7px 14px 7px 11px;background:rgba(27,39,48,.88);border-left:3px solid #f1a43a;color:#ece4d0;
  line-height:1.5;letter-spacing:.06em;white-space:pre-line;pointer-events:none;opacity:0;
  animation:tc-hint 9s ease both}
@keyframes tc-hint{0%{opacity:0;transform:translateX(-8px)}5%{opacity:1;transform:none}90%{opacity:1}100%{opacity:0}}
html:lang(en) .tc-btn{gap:2px;font-family:"Barlow Condensed","DIN Condensed","Roboto Condensed","Arial Narrow","Liberation Sans Narrow",Bahnschrift,sans-serif-condensed,system-ui,sans-serif;
  font-size:calc(var(--tc-u)*.18);font-size-adjust:ch-width .45;font-stretch:condensed;font-weight:600;line-height:1;
  letter-spacing:.03em;text-transform:uppercase}
html:lang(en) .tc-btn span{margin-right:-.03em}
html:lang(en) .tc-fire{gap:3px;font-size:12px}
html:lang(en) #touch-root .tc-hint{font-size:clamp(.74rem,1.9vw,1rem);line-height:1.25;letter-spacing:.01em}
@media (max-width:640px) and (orientation:portrait){html:lang(en) #touch-root .tc-hint{font-size:1rem}}
@media (max-width:499px) and (orientation:portrait){html:lang(en) #touch-root .tc-hint{max-width:calc(12.72rem + 28px);font-size:.8rem;line-height:1.16}}
`;

// The two held buttons of a game that has something to use and something to heal with (the journey,
// src/campaign/touch.js): 用 / USE and 药 / MED. Their style is no part of a page that plays waves: the sheet
// is put in with the buttons and taken out with them (holdButtons). They are four fifths of a button across,
// never under 44px, and stand side by side in the row the released buttons leave free, above the grenade and
// left of the scope: MED next to the scope, USE beyond it. Held upright, a phone has no room there (the
// buttons' side is a little over a hundred pixels wide), and the two stand above the scope button.
const HOLD_STYLE_ID = 'touch-holds-style';
const HOLD_STYLE = `
.tc-hold{width:calc(var(--tc-u)*.8);height:calc(var(--tc-u)*.8)}
.tc-use{right:calc(var(--tc-sr) + var(--tc-u)*2.46);bottom:calc(var(--tc-sb) + var(--tc-u)*3.45)}
.tc-med{right:calc(var(--tc-sr) + var(--tc-u)*1.5);bottom:calc(var(--tc-sb) + var(--tc-u)*3.45)}
@media (orientation:portrait){
.tc-use{right:calc(var(--tc-sr) + var(--tc-u)*.42);bottom:calc(var(--tc-sb) + var(--tc-u)*4.66)}
.tc-med{right:calc(var(--tc-sr) + var(--tc-u)*.42);bottom:calc(var(--tc-sb) + var(--tc-u)*5.62)}
}
`;
// What each says under its icon and to a screen reader (keys of the string tables). The use button is read
// out as what a press would do, when the game says so (holdButtons).
const HOLDS = [
  { role: 'use', held: 'use', label: 'campaign.touch.use', name: 'campaign.touch.useName' },
  { role: 'med', held: 'heal', label: 'campaign.touch.med', name: 'campaign.touch.medName' },
];

const ICONS = {
  fire: '<circle cx="12" cy="12" r="6"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/>',
  jump: '<path d="M5 12.5l7-7 7 7M5 19.5l7-7 7 7"/>',
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 3.8v4.6h-4.6"/>',
  grenade: '<circle cx="11.5" cy="14.5" r="6.2"/><path d="M9 8.3V5.4h5v2.9M14 5.4h3.4l2 3.4"/>',
  swap: '<path d="M4 8.5h15l-3.6-3.6M20 15.5H5l3.6 3.6"/>',
  // The scope's own reticle (the HUD's scope view draws it): a wide ring, posts from the rim stopping
  // short of the middle, a dot. The fire button's sight is a small ring with lines reaching out of it.
  scope: '<circle cx="12" cy="12" r="9"/><path d="M12 3v4.6M12 16.4V21M3 12h4.6M16.4 12H21"/><circle cx="12" cy="12" r="1.3"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  // The ring that fills while a thing is worked, three quarters round, and the hand in its middle.
  use: '<path d="M12 3a9 9 0 1 0 9 9"/><circle cx="12" cy="12" r="2.6"/>',
  // The medicine box: a case with a handle and its cross.
  med: '<rect x="4" y="7.5" width="16" height="12" rx="2"/><path d="M9.5 7.5V5h5v2.5M12 10.5v6M9 13.5h6"/>',
};

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/** #touch-root from the page, or a stand-in next to the canvas when the page has none. */
function findRoot(canvas) {
  let root = document.getElementById('touch-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'touch-root';
    ((canvas && canvas.parentNode) || document.body).appendChild(root);
  }
  return root;
}

function codeOf(e) {
  return e.code || KEY_TO_CODE[String(e.key).toLowerCase()] || '';
}

/**
 * Fallback look: how hard a cursor at `n` (0..1 across the canvas) pushes the view, -1..1.
 * Zero outside the outer `zone` fraction, then squared so the push sets in gently.
 */
function edgePush(n, zone) {
  const depth = n < zone ? n / zone - 1 : n > 1 - zone ? (n - 1) / zone + 1 : 0;
  return depth * Math.abs(depth);
}

/**
 * Builds the on-screen controls inside `root` (hidden until setVisible(true)).
 * Held values live on the returned pad; one-shot presses and look deltas go into `raw`.
 * One dispatcher on the layer routes every touch by identifier, and each handler is idempotent
 * per touch, because browsers repeat a moving touch in the events of every touched target.
 * `nearTarget` is written by the owner once per frame: the crosshair is at a zombie (aim friction).
 */
function createTouchControls(root, raw) {
  const pad = {
    moveX: 0, moveY: 0, sprint: false, fire: false, use: false, heal: false, nearTarget: false,
    setVisible, layout, releaseAll, showScope, holdButtons,
  };

  const layer = document.createElement('div');
  layer.className = 'tc-layer';
  layer.hidden = true;

  function addPart(className, role, parent) {
    const el = document.createElement('div');
    el.className = className;
    if (role) el.dataset.tc = role;
    (parent || layer).appendChild(el);
    return el;
  }
  /** `label` and `name` are keys of the string tables: the text under the icon, and what a screen reader is told. */
  function addButton(role, label, name, more = '') {
    const el = addPart(`tc-btn tc-${role}${more}`, role);
    el.setAttribute('role', 'button');
    el.dataset.i18nLabel = name || label;
    const icon = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[role]}</svg>`;
    el.innerHTML = role === 'pause' ? `<i>${icon}</i>` : `${icon}<span data-i18n="${label}"></span>`;
    return el;
  }

  addPart('tc-zone tc-move', 'move');
  addPart('tc-zone tc-look', 'look');
  const stick = addPart('tc-stick', '');
  const knob = addPart('tc-knob', '', stick);
  const fireButton = addButton('fire', 'game.touch.fire');
  /** Tap buttons: `id` is the touch currently holding the button down (for the pressed look). */
  const taps = [
    { role: 'jump', el: addButton('jump', 'game.touch.jump'), id: null },
    { role: 'reload', el: addButton('reload', 'game.touch.reload'), id: null },
    { role: 'grenade', el: addButton('grenade', 'game.touch.grenade'), id: null },
    { role: 'swap', el: addButton('swap', 'game.touch.swap', 'game.touch.swapName'), id: null },
    { role: 'scope', el: addButton('scope', SCOPE_RAISE.label, SCOPE_RAISE.name), id: null },
    { role: 'pause', el: addButton('pause', 'game.touch.pause'), id: null },
  ];
  // The scope button is there only while a gun with a scope is in hand (showScope).
  const scopeTap = taps.find((tap) => tap.role === 'scope');
  const scopeLabel = scopeTap.el.querySelector('span');
  let scopeShown = false;
  let scopeOn = false;
  scopeTap.el.hidden = true;
  localize(layer);
  // The buttons are built once and outlive a change of language: their texts are filled in again.
  onLanguageChange(() => localize(layer));
  root.appendChild(layer);

  let unit = 58;          // px, mirrors --tc-u
  let layerLeft = 0;
  let layerTop = 0;
  let stickId = null;
  let originX = 0;        // stick centre, layer-local px
  let originY = 0;
  // The held buttons, while a game has asked for them (holdButtons): {role, held, name, el, shown, id, x, y, reach}.
  // `id` is the finger that holds one down, (x, y) the button's middle and `reach` how far from it that
  // finger may go, both measured when it came down.
  let holds = null;
  const lookDrag = { id: null, x: 0, y: 0, t: 0 };
  const lookSpare = { id: null, x: 0, y: 0, t: 0 };   // the look finger before the current one, while it stays down
  const fireDrag = { id: null, x: 0, y: 0, t: 0 };
  const mouseTouch = { identifier: MOUSE_ID, target: null, clientX: 0, clientY: 0 };
  let mouseHeld = false;

  /** Re-measure after a resize/rotation: button unit and the layer's offset in the viewport. */
  function layout() {
    const rect = root.getBoundingClientRect();
    layerLeft = rect.left;
    layerTop = rect.top;
    const short = Math.min(rect.width || window.innerWidth, rect.height || window.innerHeight);
    unit = clamp(Math.round(short * 0.15), 56, 72);
    layer.style.setProperty('--tc-u', `${unit}px`);
    // Also where the page's own stylesheet can read it: the HUD sets plates beside the controls.
    if (root.parentElement) root.parentElement.style.setProperty('--tc-u', `${unit}px`);
  }

  function placeStick() {
    const r = unit * STICK_BASE_RADIUS;
    stick.style.left = `${originX - r}px`;
    stick.style.top = `${originY - r}px`;
  }

  function stickStart(t) {
    stickId = t.identifier;
    originX = t.clientX - layerLeft;
    originY = t.clientY - layerTop;
    stick.style.bottom = 'auto';
    stick.classList.add('is-active');
    placeStick();
    stickMove(t);
  }

  function stickMove(t) {
    const travel = unit * STICK_TRAVEL;
    let dx = t.clientX - layerLeft - originX;
    let dy = t.clientY - layerTop - originY;
    let d = Math.hypot(dx, dy);
    if (d > travel) {
      // The base trails the thumb, so reversing direction never needs a long way back.
      const k = travel / d;
      originX += dx * (1 - k);
      originY += dy * (1 - k);
      dx *= k;
      dy *= k;
      d = travel;
      placeStick();
    }
    knob.style.transform = `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px)`;
    const deflection = d / travel;
    const live = deflection <= STICK_DEADZONE ? 0 : (deflection - STICK_DEADZONE) / (1 - STICK_DEADZONE);
    pad.moveX = d > 0 ? (dx / d) * live : 0;
    pad.moveY = d > 0 ? (-dy / d) * live : 0;
    const sprint = deflection >= STICK_SPRINT;
    if (sprint !== pad.sprint) {
      pad.sprint = sprint;
      showSprint();
    }
  }

  /** The stick's sprint look: pushed to its end, but not while a raised scope keeps the player from running (player.js). */
  function showSprint() {
    stick.classList.toggle('is-sprint', pad.sprint && !scopeOn);
  }

  function stickEnd() {
    stickId = null;
    pad.moveX = 0;
    pad.moveY = 0;
    pad.sprint = false;
    stick.classList.remove('is-active', 'is-sprint');
    stick.style.left = '';
    stick.style.top = '';
    stick.style.bottom = '';
    knob.style.transform = '';
  }

  function dragStart(drag, t, stamp) {
    drag.id = t.identifier;
    drag.x = t.clientX;
    drag.y = t.clientY;
    drag.t = stamp;
  }

  /** Look drag: 1:1 when slow, up to TOUCH_ACCEL_GAIN faster for flicks, held back at a target. */
  function dragMove(drag, t, stamp) {
    const dx = t.clientX - drag.x;
    const dy = t.clientY - drag.y;
    if (dx === 0 && dy === 0) return;
    const speed = Math.hypot(dx, dy) * 1000 / Math.max(4, stamp - drag.t);
    const boost = clamp((speed - TOUCH_ACCEL_FROM) / TOUCH_ACCEL_SPAN, 0, 1);
    // Aim friction is for careful drags only. It fades out over the upper half of the unboosted
    // speeds, so the gain has no step in it and turning away through a crowd is never held back.
    const friction = pad.nearTarget ? AIM_FRICTION * clamp(2 - 2 * speed / TOUCH_ACCEL_FROM, 0, 1) : 0;
    const gain = TOUCH_RAD_PER_PX * (1 + TOUCH_ACCEL_GAIN * boost) * (1 - friction);
    raw.lookX += dx * gain;
    raw.lookY += dy * gain;
    raw.thumbY += dy;
    drag.x = t.clientX;
    drag.y = t.clientY;
    drag.t = stamp;
  }

  /** The newest finger in the look zone steers; the one it replaces waits as the spare. */
  function lookStart(t, stamp) {
    if (t.identifier === lookDrag.id || t.identifier === lookSpare.id) return;
    if (lookDrag.id !== null) {
      lookSpare.id = lookDrag.id;
      lookSpare.x = lookDrag.x;
      lookSpare.y = lookDrag.y;
      lookSpare.t = lookDrag.t;
    }
    dragStart(lookDrag, t, stamp);
    raw.thumbDown = true;
  }

  /** The steering finger lifted: a spare still on the glass carries on from where it is now. */
  function lookEnd() {
    lookDrag.id = lookSpare.id;
    lookDrag.x = lookSpare.x;
    lookDrag.y = lookSpare.y;
    lookDrag.t = lookSpare.t;
    lookSpare.id = null;
    if (lookDrag.id !== null) raw.thumbDown = true;
  }

  function fireEnd() {
    fireDrag.id = null;
    pad.fire = false;
    fireButton.classList.remove('is-down');
  }

  /** A held button is let go: by its finger, by a finger that slid off it, or because it is no longer there. */
  function holdEnd(hold) {
    hold.id = null;
    pad[hold.held] = false;
    hold.el.classList.remove('is-down');
  }

  function roleOf(target) {
    const el = target && target.closest ? target.closest('[data-tc]') : null;
    return el ? el.dataset.tc : '';
  }

  /** A finger (or the mouse, see below) went down on the control under it. */
  function touchDown(t, stamp) {
    const role = roleOf(t.target);
    if (role === 'move') {
      if (stickId === null) stickStart(t);
    } else if (role === 'look') {
      lookStart(t, stamp);
    } else if (role === 'fire') {
      if (fireDrag.id !== null) return;
      dragStart(fireDrag, t, stamp);
      raw.thumbDown = true;
      pad.fire = true;
      raw.firePulse = true;
      fireButton.classList.add('is-down');
    } else {
      for (let k = 0; k < taps.length; k++) {
        const tap = taps[k];
        if (tap.role !== role || tap.id === t.identifier) continue;
        tap.id = t.identifier;
        tap.el.classList.add('is-down');
        if (role === 'swap') raw.switchDelta = 1;
        else raw[role] = true;
      }
      for (let k = 0; holds && k < holds.length; k++) {
        const hold = holds[k];
        if (hold.role !== role || hold.id !== null || !hold.shown) continue;
        const rect = hold.el.getBoundingClientRect();
        hold.id = t.identifier;
        hold.x = rect.left + rect.width / 2;
        hold.y = rect.top + rect.height / 2;
        hold.reach = Math.max(rect.width, rect.height) * 0.5 * HOLD_SLACK;
        pad[hold.held] = true;
        hold.el.classList.add('is-down');
      }
    }
  }

  function touchMove(t, stamp) {
    const id = t.identifier;
    if (id === stickId) stickMove(t);
    else if (id === lookDrag.id) dragMove(lookDrag, t, stamp);
    else if (id === lookSpare.id) dragStart(lookSpare, t, stamp);   // only keeps track of where it is
    else if (id === fireDrag.id) dragMove(fireDrag, t, stamp);
    else {
      // A finger that slides off a held button has let go of it, and holds nothing from then on.
      for (let k = 0; holds && k < holds.length; k++) {
        const hold = holds[k];
        if (hold.id === id && Math.hypot(t.clientX - hold.x, t.clientY - hold.y) > hold.reach) holdEnd(hold);
      }
    }
  }

  function touchUp(id) {
    if (id === stickId) stickEnd();
    else if (id === lookDrag.id) lookEnd();
    else if (id === lookSpare.id) lookSpare.id = null;
    else if (id === fireDrag.id) fireEnd();
    else releaseTap(id);
  }

  // A touch event that cannot be cancelled (every touchcancel, for one) is left alone: the
  // browser reports an attempt as an error.
  function onStart(e) {
    if (e.cancelable) e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) touchDown(e.changedTouches[i], e.timeStamp);
  }

  function onMove(e) {
    if (e.cancelable) e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) touchMove(e.changedTouches[i], e.timeStamp);
  }

  function onEnd(e) {
    if (e.cancelable) e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) touchUp(e.changedTouches[i].identifier);
  }

  // A mouse on a device that plays with touch controls (a tablet with a trackpad, a convertible
  // laptop) works them like one more finger: press a button, press and drag to look or to move.
  // Fingers raise pointer events as well, under their own pointer type: those are left to the
  // touch handlers above.
  function asTouch(e) {
    mouseTouch.target = e.target;
    mouseTouch.clientX = e.clientX;
    mouseTouch.clientY = e.clientY;
    return mouseTouch;
  }

  function onPointerDown(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || mouseHeld) return;
    mouseHeld = true;
    touchDown(asTouch(e), e.timeStamp);
  }

  /**
   * Also the left button going down or up while another button is held: a browser sends
   * pointerdown and pointerup for the first button down and the last one up only, and reports
   * every change in between as a move.
   */
  function onPointerMove(e) {
    if (e.pointerType !== 'mouse') return;
    const left = (e.buttons & 1) !== 0;
    if (!mouseHeld) {
      if (left && e.button === 0 && layer.contains(e.target)) onPointerDown(e);
    } else if (left) {
      touchMove(asTouch(e), e.timeStamp);
    } else {
      onPointerUp(e);
    }
  }

  function onPointerUp(e) {
    if (!mouseHeld || e.pointerType !== 'mouse') return;
    mouseHeld = false;
    touchUp(MOUSE_ID);
  }

  function releaseTap(id) {
    for (let k = 0; k < taps.length; k++) {
      if (taps[k].id !== id) continue;
      taps[k].id = null;
      taps[k].el.classList.remove('is-down');
    }
    for (let k = 0; holds && k < holds.length; k++) if (holds[k].id === id) holdEnd(holds[k]);
  }

  /** Forget every touch (they may still be on the glass; their later events are ignored). */
  function releaseAll() {
    if (stickId !== null) stickEnd();
    lookDrag.id = null;
    lookSpare.id = null;
    mouseHeld = false;
    fireEnd();
    for (let k = 0; k < taps.length; k++) {
      taps[k].id = null;
      taps[k].el.classList.remove('is-down');
    }
    for (let k = 0; holds && k < holds.length; k++) holdEnd(holds[k]);
  }

  function setVisible(on) {
    releaseAll();
    if (on) layout();
    layer.hidden = !on;
  }

  /**
   * The scope button: shown or not (a gun with a scope in hand), and whether the scope is up, which
   * lights it and turns its words round. Touches the page only when one of the two changes.
   */
  function showScope(shown, up) {
    const on = shown && up;
    if (shown === scopeShown && on === scopeOn) return;
    if (!shown && scopeTap.id !== null) releaseTap(scopeTap.id);
    scopeShown = shown;
    scopeOn = on;
    showSprint();
    const el = scopeTap.el;
    const words = on ? SCOPE_LOWER : SCOPE_RAISE;
    el.hidden = !shown;
    el.classList.toggle('is-on', on);
    // The keys stay on the elements: a change of language fills in the words of the state it is in.
    el.dataset.i18nLabel = words.name;
    scopeLabel.dataset.i18n = words.label;
    el.setAttribute('aria-label', t(words.name));
    scopeLabel.textContent = t(words.label);
  }

  /**
   * The held buttons of a game that has something to use and something to heal with. `spec` null: there are
   * none, and the layer and the page's sheets are what a page that never had them has. Otherwise
   * {use, heal}: each is shown or not, and the two are made the first time. `use` may be the string-table
   * key of what a press would do now, which a screen reader is then told in place of the button's own name.
   * A button that goes while a finger is on it is let go.
   */
  function holdButtons(spec) {
    if (!spec) {
      if (!holds) return;
      for (let k = 0; k < holds.length; k++) { holdEnd(holds[k]); holds[k].el.remove(); }
      holds = null;
      const sheet = document.getElementById(HOLD_STYLE_ID);
      if (sheet) sheet.remove();
      return;
    }
    if (!holds) {
      const sheet = document.createElement('style');
      sheet.id = HOLD_STYLE_ID;
      sheet.textContent = HOLD_STYLE;
      document.head.appendChild(sheet);
      holds = HOLDS.map((h) => {
        const el = addButton(h.role, h.label, h.name, ' tc-hold');
        el.hidden = true;
        localize(el);
        el.setAttribute('aria-label', t(h.name));
        return { role: h.role, held: h.held, name: h.name, el, shown: false, id: null, x: 0, y: 0, reach: 0 };
      });
    }
    for (let k = 0; k < holds.length; k++) {
      const hold = holds[k];
      const want = spec[hold.held];
      const shown = !!want;
      // The key stays on the element: a change of language says the same thing in the other one.
      const name = typeof want === 'string' ? want : hold.name;
      if (hold.el.dataset.i18nLabel !== name) {
        hold.el.dataset.i18nLabel = name;
        hold.el.setAttribute('aria-label', t(name));
      }
      if (shown === hold.shown) continue;
      if (!shown && hold.id !== null) holdEnd(hold);
      hold.shown = shown;
      hold.el.hidden = !shown;
    }
  }

  // passive:false + preventDefault: the page never scrolls, zooms or synthesises mouse clicks.
  const opts = { passive: false };
  layer.addEventListener('touchstart', onStart, opts);
  layer.addEventListener('touchmove', onMove, opts);
  layer.addEventListener('touchend', onEnd, opts);
  layer.addEventListener('touchcancel', onEnd, opts);
  // The mouse may leave the layer, or the frame, with the button down: follow it on the window.
  layer.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  // That mouse has a right button as well: the browser's menu must not come up over the fight.
  layer.addEventListener('contextmenu', (e) => e.preventDefault());

  layout();
  return pad;
}

/**
 * @param {object} ctx shared game context (see main.js)
 */
export function createInput(ctx) {
  const events = ctx.events;
  const canvas = ctx.canvas || (ctx.renderer && ctx.renderer.domElement) || null;
  const isTouch = !!ctx.isTouch;
  const canLock = !isTouch && !!canvas && typeof canvas.requestPointerLock === 'function';

  /** Valid from update() until endFrame(). Other systems (the test bot) may overwrite fields. */
  const state = {
    moveX: 0, moveY: 0,
    lookX: 0, lookY: 0,
    fire: false, ads: false, sprint: false,
    use: false, heal: false,      // held: E and F, or a finger on the touch buttons of a game that has them
    jumpPressed: false, reloadPressed: false, grenadePressed: false, pausePressed: false,
    switchTo: null, switchDelta: 0,
  };

  /**
   * What the DOM reported since the last update(): look in radians (before sensitivity), one-shots.
   * `thumbY` is how far the looking thumb itself went down the glass, in px, and `thumbDown` that
   * a thumb began to steer the view (it came down, or took over from one that lifted). `firePulse`
   * remembers a trigger press until it has been sampled, so a click or tap that is over before the
   * next frame still fires. `scope` is a tap on the touch scope button.
   */
  const raw = {
    lookX: 0, lookY: 0, thumbY: 0, thumbDown: false,
    jump: false, reload: false, grenade: false, pause: false, firePulse: false, scope: false,
    switchTo: null, switchDelta: 0,
  };

  const keys = {};
  for (let i = 0; i < HELD_CODES.length; i++) keys[HELD_CODES[i]] = false;

  let enabled = false;
  let pauseArmed = false;       // false from setEnabled(true) until the first update(): no pause on the resume frame
  let mouseFire = false;
  let mouseAds = false;
  // Touch: the scope is up. A tap on the scope button raises it and the next one lowers it: the thumbs
  // are busy looking and moving, so it is not held. Anything that takes the gun out of the aim lowers
  // it and it stays down (lowerScope): a scope that came back by itself after a reload would zoom in
  // on a horde that has come closer meanwhile. So does a push of the stick into a run (updateScope).
  let scopeUp = false;
  let runPushed = false;        // touch: last frame the stick asked for a run (updateScope)
  let wheelAcc = 0;
  let wheelStepMs = -Infinity;
  let wheelEventMs = -Infinity;
  let wheelSmooth = false;      // the wheel gesture under way is a stream of small deltas (a trackpad swipe)
  let wheelLatch = 0;           // direction of the step that gesture has already made, 0 before it

  let locked = false;
  let wantLock = false;         // main asked for the lock and has not handed the cursor back to a menu
  let lockPending = false;
  let exitPending = false;      // we released the lock ourselves; its pointerlockchange has not arrived yet
  let lockRefused = false;      // the last request failed: look falls back to the free cursor
  let lockFailures = 0;
  let lastUnlockMs = -Infinity;
  let lastRefusalMs = -Infinity;
  let lockedAtMs = -Infinity;
  let everLocked = false;       // the lock was granted before on this page, so a refusal is a passing one

  let cursorInside = false;     // fallback look: the cursor moved over the canvas since input was enabled
  let edgeArmed = false;        // ...and has been in the middle since, away from every edge zone
  let cursorNX = 0.5;           // its position on the canvas, 0..1
  let cursorNY = 0.5;
  let rectLeft = 0;
  let rectTop = 0;
  let rectWidth = 1;
  let rectHeight = 1;
  let exitDir = 0;              // side edge the cursor left the canvas through: -1 left, +1 right
  let exitHold = 0;             // seconds the turn still carries on after that
  let hintShown = false;        // once per run, and once more each time the lock has been held in between
  let hint = null;              // the hint element while it is on screen
  let hintLead = HINT_UNLOCKED; // the key of its first line

  let autoFireHold = 0;
  let autoFireSettle = false;   // auto-fire is waiting for the cone to close again
  let autoFireThing = null;     // a game mode's own thing that auto-fire takes as well, or null (autoFireAt)
  let aimNear = false;          // touch: the crosshair is lined up with a zombie and passes close to it
  let aimLatch = false;         // ...and its pitch is being eased onto that zombie's chest
  let aimRest = 0;              // seconds that pull still stays off after the thumb steered the pitch
  let aimThumbPlay = 0;         // px: where the thumb is within its play, in view terms (down +)
  let aimThumbDir = 0;          // which way the thumb last steered the view out of that play: 1 down, -1 up...
  let aimThumbRest = 0;         // ...and the seconds the pull may still not go against that
  let aimHeld = null;           // the zombie the thumb last steered the crosshair onto...
  let aimHeldY = 0;             // ...the y of the aim direction it left it at...
  let aimAway = 0;              // ...and the seconds that zombie has now been out from under it
  const eye = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const toward = new THREE.Vector3();

  injectStyle();
  const root = findRoot(canvas);
  const pad = isTouch ? createTouchControls(root, raw) : null;

  // ---- shared helpers -------------------------------------------------------------------------

  function neutralise() {
    state.moveX = 0; state.moveY = 0;
    state.lookX = 0; state.lookY = 0;
    state.fire = false; state.ads = false; state.sprint = false;
    state.use = false; state.heal = false;
    clearFrameFlags();
  }

  function clearFrameFlags() {
    state.jumpPressed = false; state.reloadPressed = false;
    state.grenadePressed = false; state.pausePressed = false;
    state.switchTo = null; state.switchDelta = 0;
  }

  function clearRaw() {
    raw.lookX = 0; raw.lookY = 0; raw.thumbY = 0; raw.thumbDown = false;
    raw.jump = false; raw.reload = false; raw.grenade = false; raw.pause = false; raw.firePulse = false; raw.scope = false;
    raw.switchTo = null; raw.switchDelta = 0;
  }

  function releaseKeys() {
    for (let i = 0; i < HELD_CODES.length; i++) keys[HELD_CODES[i]] = false;
  }

  /**
   * Let go of the mouse buttons, the cursor and wheel tracking and every pending one-shot, so none
   * of it carries across a pause. Held keys are not touched: their key-ups arrive during a menu too.
   */
  function releaseHeld() {
    mouseFire = false;
    mouseAds = false;
    lowerScope();
    cursorInside = false;
    edgeArmed = false;
    exitHold = 0;
    autoFireHold = 0;
    autoFireSettle = false;
    aimNear = false;
    aimLatch = false;
    aimRest = 0;
    aimThumbPlay = 0;
    aimThumbRest = 0;
    aimHeld = null;
    if (pad) pad.nearTarget = false;
    wheelAcc = 0;
    wheelSmooth = false;
    wheelLatch = 0;
    clearRaw();
  }

  function measureCanvas() {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    rectLeft = rect.left;
    rectTop = rect.top;
    rectWidth = rect.width || 1;
    rectHeight = rect.height || 1;
  }

  /** Playing with a free cursor (no lock, and none on its way): the cursor itself steers the view. */
  function usingFallbackLook() {
    return enabled && !isTouch && !locked && !lockPending;
  }

  /** The free cursor stays visible (the player has to see the edges) but plain: shots go to the HUD's crosshair. */
  function updateCursor() {
    if (canvas && !isTouch) canvas.style.cursor = usingFallbackLook() ? 'default' : '';
  }

  function removeHint() {
    if (hint) hint.remove();
    hint = null;
  }

  function hintText() {
    return `${t(hintLead)}\n${t(HINT_EDGES)}`;
  }

  function showFallbackHint() {
    hintShown = true;
    removeHint();
    const el = document.createElement('div');
    el.className = 'tc-hint';
    // A click can only bring the lock back where it has been granted before: never in a sandboxed frame.
    hintLead = everLocked && lockFailures < MAX_LOCK_FAILURES ? HINT_RELOCK : HINT_UNLOCKED;
    el.textContent = hintText();
    el.addEventListener('animationend', () => {
      if (hint === el) hint = null;
      el.remove();
    });
    root.appendChild(el);
    hint = el;
  }

  // ---- keyboard -------------------------------------------------------------------------------

  function pressAction(code) {
    switch (code) {
      case 'Space': raw.jump = true; break;
      case 'KeyR': raw.reload = true; break;
      case 'KeyG': raw.grenade = true; break;
      case 'KeyQ': raw.switchDelta = -1; break;
      case 'Digit1': case 'Numpad1': raw.switchTo = 0; break;
      case 'Digit2': case 'Numpad2': raw.switchTo = 1; break;
      case 'Digit3': case 'Numpad3': raw.switchTo = 2; break;
      case 'Digit4': case 'Numpad4': raw.switchTo = 3; break;
      case 'Digit5': case 'Numpad5': raw.switchTo = 4; break;
      case 'Digit6': case 'Numpad6': raw.switchTo = 5; break;
      // The key press that resumed the game (Esc on the pause menu) must not pause it again.
      case 'Escape': case 'KeyP': if (pauseArmed) raw.pause = true; break;
      default: break;
    }
  }

  function onKeyDown(e) {
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = codeOf(e);
    if (code === 'Tab') {
      // Nothing is focusable during play: Tab would hand the focus to the browser (or to the page
      // around the frame), and losing the focus pauses the game.
      e.preventDefault();
      return;
    }
    const held = code in keys;
    if (!held && ACTION_CODES.indexOf(code) < 0) return;
    // Stop Space/arrows from scrolling the page; Esc stays with the browser (it releases the lock).
    if (code !== 'Escape') e.preventDefault();
    if (held) keys[code] = true;        // auto-repeat may re-press a key that was dropped by a focus loss
    else if (!e.repeat) pressAction(code);
  }

  /**
   * Capture phase, only while gameplay input is off: an open menu keeps its key presses to itself
   * (they never bubble up to onKeyDown), yet a movement key that went down during the menu and is
   * still down when play resumes has to count. Nothing is cancelled here, the menu still gets the key.
   */
  function onKeyDownCapture(e) {
    if (enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    const code = codeOf(e);
    if (code in keys) keys[code] = true;
  }

  function onKeyUp(e) {
    const code = codeOf(e);
    if (code in keys) keys[code] = false;
  }

  // ---- mouse ----------------------------------------------------------------------------------

  function addMouseLook(dx, dy) {
    raw.lookX += clamp(dx, -MAX_MOUSE_STEP, MAX_MOUSE_STEP) * MOUSE_RAD_PER_PX;
    raw.lookY += clamp(dy, -MAX_MOUSE_STEP, MAX_MOUSE_STEP) * MOUSE_RAD_PER_PX;
  }

  function onMouseMove(e) {
    if (!enabled) return;
    const dx = e.movementX || 0;
    const dy = e.movementY || 0;
    if (locked) {
      if (e.timeStamp - lockedAtMs >= LOCK_SETTLE_MS) addMouseLook(dx, dy);
      return;
    }
    if (e.target !== canvas) return;
    // Fallback look: moving the free cursor over the canvas turns the view; update() keeps
    // turning while it rests in an edge zone.
    if (!cursorInside) {
      cursorInside = true;      // the first delta after entering is a jump from wherever the cursor was
      measureCanvas();
    } else {
      addMouseLook(dx, dy);
    }
    exitHold = 0;
    cursorNX = clamp((e.clientX - rectLeft) / rectWidth, 0, 1);
    cursorNY = clamp((e.clientY - rectTop) / rectHeight, 0, 1);
    // The edge zones only wake up once the cursor has been in the middle: a start or resume button
    // that lies inside a zone (narrow or short frames) must not set the view spinning.
    if (!edgeArmed && edgePush(cursorNX, EDGE_ZONE) === 0 && edgePush(cursorNY, EDGE_PITCH_ZONE) === 0) edgeArmed = true;
  }

  function onMouseLeave(e) {
    // A flick to turn round usually overshoots the frame. Out through a side edge the turn carries
    // on for a moment; out through the top or bottom nothing does, or the view would end up on the
    // sky or the floor whenever the cursor leaves for the page around the game.
    if (cursorInside && edgeArmed && usingFallbackLook()) {
      exitDir = e.clientX <= rectLeft + 1 ? -1 : e.clientX >= rectLeft + rectWidth - 1 ? 1 : 0;
      exitHold = exitDir !== 0 ? EDGE_EXIT_HOLD : 0;
    }
    cursorInside = false;
  }

  function onMouseDown(e) {
    if (!enabled) return;
    if (!locked) retryLock();           // quietly, inside this user gesture
    if (e.button === 0) {
      mouseFire = true;
      raw.firePulse = true;
    } else if (e.button === 2) {
      mouseAds = true;
    } else if (e.button === 1) {
      raw.grenade = true;
      e.preventDefault();               // no middle-click auto-scroll
    }
  }

  function onMouseUp(e) {
    if (e.button === 0) mouseFire = false;
    else if (e.button === 2) mouseAds = false;
  }

  function onWheel(e) {
    if (!enabled) return;
    e.preventDefault();
    if (e.ctrlKey) return;              // pinch-zoom gesture on trackpads
    // Every event keeps its gesture alive, also one without vertical travel (a swipe drifting
    // sideways for a moment): the rest of that swipe must not count as a new one.
    if (e.timeStamp - wheelEventMs >= WHEEL_GESTURE_GAP_MS) {
      wheelSmooth = false;
      wheelLatch = 0;
    }
    wheelEventMs = e.timeStamp;
    const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
    const delta = e.deltaY * scale;
    if (!delta) return;
    const dir = delta > 0 ? 1 : -1;
    // A notched wheel steps once per notch. A trackpad swipe is one long stream of small deltas
    // with inertia behind it; it steps once, then again only for a new swipe or a reversal.
    if (e.deltaMode !== 1 && Math.abs(delta) < WHEEL_SMOOTH_DELTA) wheelSmooth = true;
    if (wheelSmooth && dir === wheelLatch) {
      wheelAcc = 0;
      return;
    }
    if (wheelAcc * dir < 0) wheelAcc = 0;
    wheelAcc += delta;
    if (Math.abs(wheelAcc) < WHEEL_NOTCH) return;
    wheelAcc = 0;
    if (e.timeStamp - wheelStepMs < WHEEL_COOLDOWN_MS) return;
    wheelStepMs = e.timeStamp;
    wheelLatch = dir;
    raw.switchDelta = dir;
  }

  function onContextMenu(e) {
    e.preventDefault();
  }

  // ---- pointer lock ---------------------------------------------------------------------------
  // `locked` is the game's view of the lock. It follows the browser, except that a release the
  // game asked for itself counts at once: the browser's late pointerlockchange for it
  // (`exitPending`) is swallowed, so starting again right after a menu never looks like the
  // player pressing Esc.

  function hasLock() {
    return !!canvas && document.pointerLockElement === canvas;
  }

  function startLockRequest() {
    lockPending = true;
    try {
      const result = canvas.requestPointerLock();
      if (result && typeof result.then === 'function') result.then(onLockSettled, onLockRefused);
    } catch {
      onLockRefused();
    }
  }

  /** The request's promise resolved; pointerlockchange normally got here first. */
  function onLockSettled() {
    if (!lockPending) return;
    if (hasLock()) onLockChange();
    else onLockRefused();
  }

  /** Never had the lock, so no lockchange is emitted (main would pause on `locked: false`). */
  function onLockRefused() {
    if (!lockPending) return;
    lockPending = false;
    lockRefused = true;
    lockFailures += 1;
    lastRefusalMs = performance.now();
    updateCursor();
  }

  /** A click on the canvas while playing unlocked: try again once the browser's cool-down has passed. */
  function retryLock() {
    if (!canLock || !wantLock || lockPending || exitPending || lockFailures >= MAX_LOCK_FAILURES) return;
    const now = performance.now();
    if (now - lastUnlockMs < RELOCK_COOLDOWN_MS || now - lastRefusalMs < RETRY_BACKOFF_MS) return;
    startLockRequest();
  }

  function setLocked(on) {
    locked = on;
    if (on) {
      lockRefused = false;
      lockFailures = 0;
      lockedAtMs = performance.now();
      everLocked = true;
      cursorInside = false;
      exitHold = 0;
      removeHint();                     // it describes the free cursor...
      hintShown = false;                // ...and is due again if the game comes back to that from the lock
    } else {
      lastUnlockMs = performance.now();
      mouseFire = false;                // their mouseup may never arrive
      mouseAds = false;
    }
    updateCursor();
    events.emit('input:lockchange', { locked: on });
  }

  function releaseLock() {
    exitPending = true;
    document.exitPointerLock();
  }

  function onLockChange() {
    if (hasLock()) {
      lockPending = false;
      if (!wantLock) releaseLock();     // granted late, after a menu took the cursor back
      else if (!locked) setLocked(true);
      return;
    }
    if (exitPending) {
      // Our own release has landed. If the game asked for the lock again meanwhile, get it back.
      exitPending = false;
      if (wantLock && !lockPending) startLockRequest();
      return;
    }
    if (locked) setLocked(false);       // the player (Esc) or the browser took it
  }

  /** Call inside a click handler. Desktop only; a refusal leaves the game playable without a lock. */
  function requestLock() {
    if (isTouch) return;
    wantLock = true;
    if (locked || lockPending || exitPending) return;
    // A frame that has done nothing but refuse (a sandboxed one always will) is not asked again at
    // every start and resume: the browser writes each refusal to the console. Where the lock has
    // been granted before, a refusal is a passing one and the next request may well succeed.
    if (!canLock || (!everLocked && lockFailures >= MAX_LOCK_FAILURES)) { lockRefused = true; return; }
    startLockRequest();
  }

  /** Hand the cursor back (menus). The game counts as unlocked from this call on. */
  function exitLock() {
    wantLock = false;
    if (!hasLock()) return;
    if (locked) setLocked(false);
    releaseLock();
  }

  // ---- per-frame ------------------------------------------------------------------------------

  /**
   * How far touch auto-fire and aim help reach with a weapon: to the middle of its damage falloff,
   * where a hit still pays for the round, and never beyond AUTO_FIRE_RANGE.
   */
  function assistRange(weapon) {
    const def = weapon && weapon.def;
    if (!def || !(def.range > 0)) return AUTO_FIRE_RANGE;
    const reach = def.falloffEnd > def.falloffStart ? 0.5 * (def.falloffStart + def.falloffEnd) : def.range;
    return Math.min(AUTO_FIRE_RANGE, def.range, reach);
  }

  /**
   * How near a zombie may be for touch auto-fire to shoot it: 0, except for a gun whose blast would
   * reach the shooter (the launcher's safe distance). The aim help still works that close; only the
   * trigger stays with the thumb, which may fire anyway.
   */
  function autoFireMin(weapon) {
    const shell = weapon && weapon.def && weapon.def.shell;
    return shell && shell.safeDistance > 0 ? shell.safeDistance : 0;
  }

  /**
   * How far touch auto-fire shoots with a weapon whose aim help reaches `range`: that far, except with a
   * gun that has a hip reach (CONFIG hipAutoFireReach) held at the hip, whose wide cone lands well only
   * that near. Through its raised scope it reaches as far as the aim help.
   */
  function autoFireMax(weapon, range) {
    const reach = weapon && weapon.def ? weapon.def.hipAutoFireReach : 0;
    return reach > 0 && !ctx.weapons.scoped ? Math.min(range, reach) : range;
  }

  /**
   * Is any zombie (one still climbing out of the ground too) within `dist` of the player over the
   * ground? A shell fired past the one under the crosshair can still meet it, and its blast reach
   * the shooter.
   */
  function nearestWithin(dist) {
    if (!(dist > 0)) return false;
    const player = ctx.player;
    const list = ctx.zombies.list;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive || isUnder(z)) continue;
      const dx = z.pos.x - player.pos.x;
      const dz = z.pos.z - player.pos.z;
      if (dx * dx + dz * dz < dist * dist) return true;
    }
    return false;
  }

  /** Is there something solid on the way from the eye along the unit vector `dir`, closer than `dist`? */
  function blocked(dir, dist) {
    const world = ctx.world;
    const wall = world && typeof world.raycast === 'function' ? world.raycast(eye, dir, dist) : null;
    return !!wall && wall.dist < dist;
  }

  /**
   * Touch only, once per frame: auto-fire, aim friction and the pitch pull all follow from what the
   * crosshair is on or passing. Sets `autoFireHold` and `pad.nearTarget`; returns the pull as a
   * look-down delta in radians. Only the on-screen controls are helped: with a locked pointer or
   * a free cursor the mouse aims on its own and this is never called.
   */
  function updateAimHelp(dt) {
    const player = ctx.player;
    const zombies = ctx.zombies;
    if (!player || !player.alive || !zombies || typeof zombies.raycast !== 'function') {
      autoFireHold = 0;
      aimNear = false;
      aimLatch = false;
      aimHeld = null;
      pad.nearTarget = false;
      return 0;
    }
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    const weapons = ctx.weapons;
    const weapon = weapons && weapons.current;
    const range = assistRange(weapon);

    let onZombie = false;
    let asleep = false;
    // A gun whose blast would reach the shooter is not fired unasked while any zombie is that near:
    // the one under the crosshair, or one the shell could meet on its way.
    const minRange = autoFireMin(weapon);
    let tooNear = nearestWithin(minRange);
    // A gun fired from the hip only where its cone lands well does not fire unasked at one farther off.
    const maxRange = autoFireMax(weapon, range);
    let tooFar = false;
    const hit = zombies.raycast(eye, aim, range);
    if (hit) {
      const dist = hit.dist;              // the result is scratch: read it before the next ray cast
      const zombie = hit.zombie;
      const radius = zombie.radius;
      if (!blocked(aim, dist)) {
        onZombie = true;
        // One that sleeps (the journey's Standers; nothing sleeps among the waves) is the player's to shoot or
        // to leave standing: the trigger stays with the thumb. The crosshair is helped onto it like any other.
        // So is one whose definition says noAutoFire (the journey's Gong-Beater). One that has turned to the
        // squad in the dark (zombies.alert) is awake for the thumb, though it has not set out yet.
        asleep = (zombie.dormant === true && !(zombies.alert && zombies.alert(zombie))) || sparesTrigger(zombie);
        if (dist < minRange) tooNear = true;
        if (dist > maxRange) tooFar = true;
        // Where the thumb has just steered the pitch to is where the player wants it (see pitchPull).
        if (aimRest > 0) {
          aimHeld = zombie;
          aimHeldY = aim.y;
          aimAway = 0;
        } else if (zombie === aimHeld && Math.abs(aim.y - aimHeldY) < AIM_STILL) {
          aimAway = 0;
        } else {
          aimHeld = null;
        }
        // Holding the trigger makes the cone bloom. Once it is clearly wider than the target the
        // trigger rests until the cone has closed again, so at range a wasteful spray becomes
        // short bursts. A cone that is wide without bloom (pellets, walking) gains nothing from
        // waiting and fires as it is.
        const cone = weapon && weapon.bloom > 0 && typeof weapons.getSpread === 'function'
          ? weapons.getSpread() * dist / radius : 0;
        if (cone <= AUTO_FIRE_CONE_TIGHT) autoFireSettle = false;
        else if (cone > AUTO_FIRE_CONE_WIDE) autoFireSettle = true;
      }
    }
    // A game mode's own thing (autoFireAt; the journey's loudspeaker while its gate is held). A zombie under
    // the crosshair goes first: only with none there is the mode asked how far along the crosshair its thing
    // is found. With nothing solid and nobody on the way to it, the trigger is held as for a zombie, with any
    // gun whose round reaches that far. The rules that keep the trigger from a zombie too near or too far are
    // about zombies and are not asked. A gun that throws a shell is not fired: a shell finds no such thing.
    let onThing = false;
    if (autoFireThing !== null && !onZombie && ctx.settings.autoFire !== false) {
      const far = autoFireThing(eye, aim);
      const def = weapon ? weapon.def : null;
      onThing = far >= 0 && !!def && !def.shell && !(far > def.range) && !blocked(aim, far) && !(far > range && zombies.raycast(eye, aim, far));
    }
    if (onThing) autoFireHold = AUTO_FIRE_HOLD;
    else if (ctx.settings.autoFire === false || (onZombie && autoFireSettle) || tooNear || tooFar || asleep) autoFireHold = 0;
    else if (onZombie) autoFireHold = AUTO_FIRE_HOLD;
    else if (autoFireHold > 0) autoFireHold -= dt;

    const pull = pitchPull(dt, range, onZombie);
    pad.nearTarget = onZombie || aimNear;
    return pull;
  }

  /**
   * The pitch half of the touch aim help. A thumb sweeps sideways and leaves the pitch where it
   * is, so the crosshair often passes just over a zombie it is lined up with (a runner's lowered
   * head, recoil climb). The pitch is then eased onto that zombie's chest. The yaw is never
   * touched, and nothing happens while the crosshair rests on a zombie or while the thumb steers
   * the pitch itself. A head the thumb picked therefore stays picked only for as long as the
   * crosshair stays on it, and firing ends that: part of every kick is aim climb that does not
   * settle, and once it has lifted the crosshair over the head, the view is eased down to the
   * chest like any other that passes just over a zombie. Expects `eye` and `aim` to be current.
   */
  function pitchPull(dt, range, onZombie) {
    aimNear = false;
    const list = ctx.zombies.list;
    const flat = Math.hypot(aim.x, aim.z);
    if (!list || flat < 0.2) {            // looking almost straight up or down: no sideways aim to speak of
      aimLatch = false;
      return 0;
    }
    // The nearest zombie whose body the crosshair's vertical line crosses.
    let target = null;
    let reach = range;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z || !z.alive) continue;
      // Still climbing out: mostly underground. (The journey's Mole stands in the ground and is aimed at
      // while anything of it shows: src/minds.js.)
      if (z.state === 'rising' && !(z.mind && !z.mind.under)) continue;
      const dx = z.pos.x - eye.x;
      const dz = z.pos.z - eye.z;
      const along = (dx * aim.x + dz * aim.z) / flat;
      if (along <= z.radius || along >= reach) continue;
      if (Math.abs(dx * aim.z - dz * aim.x) > z.radius * flat) continue;
      target = z;
      reach = along;
    }
    if (!target) {
      aimLatch = false;
      return 0;
    }
    // The resting pitch, without the recoil kick that settles by itself: where the aim comes to
    // rest is what gets corrected.
    const pitch = ctx.player.pitch;
    // (One that is never fired at unasked, the journey's Gong-Beater, carries brass before its chest, and only
    // its head is worth a round: the view is eased to that, and never off it.)
    const chestY = sparesTrigger(target) ? target.headY
      : target.pos.y - (target.mind ? target.mind.depth : 0) + AIM_CHEST * (target.height - 2 * (target.def ? target.def.headRadius : 0));
    if (Math.abs(eye.y + Math.tan(pitch) * reach - chestY) > AIM_PULL_REACH * target.height) {
      aimLatch = false;
      return 0;
    }
    toward.set(target.pos.x - eye.x, chestY - eye.y, target.pos.z - eye.z);
    const dist = toward.length();
    if (blocked(toward.multiplyScalar(1 / dist), dist)) {
      aimLatch = false;
      return 0;
    }
    aimNear = true;
    const error = Math.atan2(chestY - eye.y, reach) - pitch;
    // However shallow the drag, a thumb that is taking the view away from the chest is steering
    // as well: the pull would only undo what it does.
    if (aimThumbRest > 0 && (aimThumbDir > 0) === (error > 0)) aimRest = Math.max(aimRest, aimThumbRest);
    if (aimRest > 0) {
      aimLatch = false;
      return 0;
    }
    // The pull starts on a miss and then runs on to the chest: stopping at the first hit would
    // leave the crosshair on the rim of the body, where half the cone still goes past. A view
    // the thumb steered onto this zombie and that has not moved up or down since did not miss,
    // though: the zombie swayed out from under it, and the pull waits a moment for it to sway back.
    if (!onZombie) {
      if (target === aimHeld && aimAway < AIM_AWAY_MAX && Math.abs(aim.y - aimHeldY) < AIM_STILL) aimAway += dt;
      else aimLatch = true;
    }
    if (!aimLatch) return 0;
    const step = Math.min(Math.abs(error), AIM_PULL_RATE * dt);
    if (step >= Math.abs(error)) aimLatch = false;
    return error > 0 ? -step : step;
  }

  /** Start of frame: fold everything recorded since the last frame into `state`. */
  function update(dt) {
    if (!enabled) {
      neutralise();
      return;
    }

    let mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    let my = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    let sprint = keys.ShiftLeft || keys.ShiftRight;
    let fire = mouseFire || raw.firePulse;
    let pushX = 0;
    let pushY = 0;
    let pull = 0;
    const sensitivity = +ctx.settings.sensitivity;
    const sens = sensitivity > 0 ? sensitivity : 1;
    const flip = ctx.settings.invertY ? -1 : 1;

    if (pad) {
      mx += pad.moveX;
      my += pad.moveY;
      sprint = sprint || pad.sprint;
      // A thumb on the glass is never perfectly still. Its travel up or down is steering once it
      // leaves the play of a resting hand; from the end of the play every bit further the same way
      // counts at once, however slowly it comes. Which way it went is kept: the pull never works
      // against it (see pitchPull). The play is measured from where a thumb began to steer, not
      // from where the touch before it happened to leave off.
      let steered = false;
      if (raw.thumbDown) aimThumbPlay = 0;
      if (raw.thumbY !== 0) {
        aimThumbPlay += raw.thumbY * flip;
        if (Math.abs(aimThumbPlay) > AIM_THUMB_PLAY) {
          aimThumbDir = aimThumbPlay > 0 ? 1 : -1;
          aimThumbPlay = aimThumbDir * AIM_THUMB_PLAY;
          aimThumbRest = AIM_PULL_REST;
          steered = true;
        }
      }
      if (!steered && aimThumbRest > 0) aimThumbRest -= dt;
      // Steering that is more than a sideways sweep is the thumb setting the pitch: the pull keeps out.
      if (steered && Math.abs(raw.lookY) >= AIM_STEER_SLOPE * Math.abs(raw.lookX)) aimRest = AIM_PULL_REST;
      else if (aimRest > 0) aimRest -= dt;
      updateScope(pad.sprint && pad.moveY > SPRINT_MIN_FORWARD);
      pull = updateAimHelp(dt);
      // Inside the play the thumb still moves the view a little, and where it left the aim with it.
      if (aimHeld && !steered && raw.lookY !== 0) aimHeldY -= raw.lookY * sens * flip * Math.hypot(aim.x, aim.z);
      fire = fire || pad.fire || autoFireHold > 0;
    } else if (!locked) {
      // Not for a lock that is lost while the player lies dying: there is nothing left to steer,
      // and the report that follows has the cursor anyway.
      if (!hintShown && !lockPending && !exitPending && !ctx.state.dying) showFallbackHint();
      if (cursorInside) {
        if (edgeArmed) {
          // Resting the cursor in an edge zone keeps turning, faster toward the very edge. The
          // cursor only travels as far as the frame, so this is what reaches the rest of the range.
          // A lowered sensitivity leaves the turn alone, or the only way to turn right round would
          // crawl. A raised one speeds it up, but only by its square root: the turn is stopped by
          // eye, and in proportion it would run past the mark by far more than pulling back undoes.
          pushX = edgePush(cursorNX, EDGE_ZONE) * EDGE_TURN_RATE * Math.sqrt(Math.max(1, sens)) * dt;
          pushY = edgePush(cursorNY, EDGE_PITCH_ZONE) * EDGE_PITCH_RATE * dt;
        }
      } else if (exitHold > 0) {
        pushX = exitDir * EDGE_TURN_RATE * Math.min(dt, exitHold);
        exitHold -= dt;
      }
    }

    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    state.moveX = mx;
    state.moveY = my;
    state.sprint = sprint;
    state.fire = fire;
    state.ads = mouseAds || scopeUp;
    state.use = keys.KeyE || (pad !== null && pad.use);
    state.heal = keys.KeyF || (pad !== null && pad.heal);

    // The edge push is a turn rate that has taken what it wants from the sensitivity setting.
    // The pull is a correction in world terms: neither the sensitivity nor an inverted axis applies.
    // Through a strong scope a hand's move turns the view less, by as much as the scope magnifies.
    const look = sens * scopeLook();
    state.lookX = raw.lookX * look + pushX;
    state.lookY = (raw.lookY * look + pushY) * flip + pull;

    state.jumpPressed = raw.jump;
    state.reloadPressed = raw.reload;
    state.grenadePressed = raw.grenade;
    state.pausePressed = raw.pause;
    state.switchTo = raw.switchTo;
    state.switchDelta = raw.switchDelta;

    clearRaw();
    pauseArmed = true;
  }

  /** Has the gun in hand a scope (src/weapons.js hasScope)? */
  function scopeInHand() {
    const weapons = ctx.weapons;
    return !!weapons && typeof weapons.hasScope === 'function' && weapons.hasScope();
  }

  /**
   * Touch, once a frame: a tap on the scope button raises the scope of the gun in hand or lowers it.
   * The button is there only while that gun has a scope, and the scope never stays up over one that
   * has none. A dead player raises nothing. `run`: the stick asks for a run (pushed to its end, and
   * forward enough for player.js to sprint). Pushing it into one lowers the scope: up, the scope would
   * keep the player to a scoped walk (adsSpeedMul), slower than a runner or a burster, until a thumb
   * found the button. A tap while the stick stays there raises the scope again, and it then wins over
   * the run, as the mouse's right button does.
   */
  function updateScope(run) {
    const scoped = scopeInHand();
    const player = ctx.player;
    if (run && !runPushed) scopeUp = false;
    runPushed = run;
    if (raw.scope && scoped && player && player.alive) scopeUp = !scopeUp;
    if (!scoped) scopeUp = false;
    pad.showScope(scoped, scopeUp);
  }

  /** The scope comes down and stays down until the next tap. Also before the page shows the button again. */
  function lowerScope() {
    scopeUp = false;
    if (pad) pad.showScope(scopeInHand(), false);
  }

  /** Share of a mouse or finger move that turns the view with the gun in hand as far into its aim as it is (adsLookScale). */
  function scopeLook() {
    const weapons = ctx.weapons;
    const current = weapons && weapons.current;
    return current ? adsLookScale(current.def, ctx.config.player.fov, weapons.adsAmount) : 1;
  }

  /** End of frame: look deltas and one-frame flags do not carry over. */
  function endFrame() {
    state.lookX = 0;
    state.lookY = 0;
    clearFrameFlags();
  }

  /** Gameplay input on/off (main calls this on every mode change). */
  function setEnabled(on) {
    on = !!on;
    if (on === enabled) return;
    enabled = on;
    releaseHeld();
    neutralise();
    pauseArmed = false;
    if (!on && hint) {
      // Not across a menu. A hint that was cut short comes back when play goes on.
      removeHint();
      hintShown = false;
    }
    if (pad) pad.setVisible(on);
    if (on) measureCanvas();
    updateCursor();
  }

  // ---- wiring ---------------------------------------------------------------------------------

  /** The page lost focus: key-ups and touch-ends may never arrive, so nothing may stay held. */
  function onFocusLost() {
    releaseKeys();
    releaseHeld();
    if (pad) pad.releaseAll();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keydown', onKeyDownCapture, true);
  // Capture: held keys outlive a pause, so no menu may ever swallow one of their releases.
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onFocusLost);
  document.addEventListener('visibilitychange', () => { if (document.hidden) onFocusLost(); });

  if (!isTouch && canvas) {
    document.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mouseleave', onMouseLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('pointerlockerror', onLockRefused);
  }

  function onResize() {
    measureCanvas();
    if (pad) pad.layout();
  }
  events.on('resize', onResize);
  window.addEventListener('resize', onResize);
  events.on('game:start', () => { hintShown = false; });
  if (pad) {
    // Whatever takes the gun out of the aim takes the touch scope down: a switch (the gun is put
    // away), a reload, death. Pausing and the end of the run do too, as every mode change does (setEnabled),
    // and so does a push of the stick into a run (updateScope).
    events.on('weapon:switch', lowerScope);
    events.on('weapon:reload', lowerScope);
    events.on('player:died', lowerScope);
  }
  // A hint that is up says the same in the new language, for the rest of its time.
  onLanguageChange(() => { if (hint) hint.textContent = hintText(); });

  return {
    state,
    update,
    endFrame,
    setEnabled,
    requestLock,
    exitLock,
    /**
     * Touch: the two held buttons of a game that has something to use and something to heal with, 用 / USE
     * and 药 / MED. While a finger is on one, state.use or state.heal is true, as while E or F is held.
     * holdButtons({use, heal}) makes them at the first call and shows each or not (`use` may be the
     * string-table key of what a press would do, for a screen reader); holdButtons(null) takes them out of
     * the page again. A page without touch controls has E and F, and this does nothing there.
     */
    holdButtons(spec) { if (pad) pad.holdButtons(spec); },
    /**
     * Touch: one thing more that auto-fire takes, for a game mode that has such a thing (the journey's
     * loudspeaker while its gate is held). `find(eye, aim)` is asked once a frame while no zombie is under the
     * crosshair and auto-fire is on: it returns how far along the crosshair the thing is found, in metres, or
     * -1. autoFireAt(null) takes it away again; the wave game sets none, and nothing is asked there.
     */
    autoFireAt(find) { autoFireThing = typeof find === 'function' ? find : null; },
    /** True while the pointer is locked to the canvas. */
    get locked() { return locked; },
    /** 'pointerlock' | 'fallback' | 'touch' — how the view is turned right now. */
    get mode() { return isTouch ? 'touch' : (!canLock || lockRefused) ? 'fallback' : 'pointerlock'; },
  };
}
