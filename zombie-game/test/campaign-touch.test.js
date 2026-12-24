// The touch side of a campaign run, in Node: the game's own input layer (src/input.js) builds its
// controls in a stand-in for the page that knows where each control lies on a phone's screen, and
// touch events are sent to the layer's own elements the way a browser sends them (to the element
// under the finger, bubbling to the layer). The real player, guns, horde and campaign run behind
// it in main.js's order: input, bot, the step, the end of the frame.
//
// What it pins:
//   the two held buttons, 用 / USE and 药 / MED: made only in a campaign run and gone with it, the
//     layer and the page's sheets then being a fresh page's; USE shown while something is in
//     reach, MED while a box is carried; held state for as long as a finger is on one, beside the
//     keys; a finger that slides off has let go; two fingers at once; both languages
//   B-13: auto-fire never fires at a sleeping infected, the fire button does, the aim friction stays
//   B-15: a lamp post hides nobody, to the eye and to the test of a whole body
//   B-24: a bot that is down makes for no chain and no control box
//   the phone player (botKind 'thumbs'): it writes nothing into the input's state and turns no
//     view; it plays the whole chapter through the touch layer; every limit of its thumbs holds
//     over that recorded run, read from the events as they arrived at the layer; the same seed
//     gives the same run; what it has learnt of the page's sensitivity is the page's; and the
//     checker that holds the limits finds each kind of breach
// The places of the controls here are the style sheet's numbers written a second time; that the
// browser puts them there is tools/touch-check.mjs's to say. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { mulberry32, clamp } from '../src/mathutil.js';
import { checkTouches, checkNotes, OWNER } from '../tools/lib/thumbs-check.mjs';

// ---- a stand-in page ------------------------------------------------------------------------------
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
const VIEW = { width: 844, height: 390 };
const PAGE = { clock: 0, touches: null };      // milliseconds every event is stamped with; the record of what reached the layer
const unitNow = () => clamp(Math.round(Math.min(VIEW.width, VIEW.height) * 0.15), 56, 72);

// Where the style sheet puts each control, in button units from the right and the bottom edge, and how many across.
const PLACE = {
  fire: [0.5, 0.5, 1.62], jump: [2.33, 0.32, 1], reload: [2.27, 1.46, 1], grenade: [1.46, 2.27, 1], swap: [0.32, 2.33, 1],
  scope: [0.32, 3.5, 1], use: [2.46, 3.45, 0.8], med: [1.5, 3.45, 0.8],
};

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.attributes = {};
    this.listeners = {};
    this.style = { setProperty() {} };
    this.hidden = false;
    this.textContent = '';
    this.id = '';
    this.classes = new Set();
  }
  get className() { return [...this.classes].join(' '); }
  set className(v) { this.classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const c = this.classes;
    return {
      add: (...n) => n.forEach((x) => c.add(x)),
      remove: (...n) => n.forEach((x) => c.delete(x)),
      toggle: (n, on) => { const want = on === undefined ? !c.has(n) : !!on; if (want) c.add(n); else c.delete(n); return want; },
      contains: (n) => c.has(n),
    };
  }
  // The buttons' markup is an icon and, but for the pause button, one span that names its words.
  set innerHTML(html) {
    this.children = [];
    const m = /<span data-i18n="([^"]+)"><\/span>/.exec(html);
    if (m) {
      const span = new Element('span');
      span.dataset.i18n = m[1];
      this.appendChild(span);
    }
  }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this); this.parentElement = null; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
  *all() { for (const c of this.children) { yield c; yield* c.all(); } }
  matches(selector) {
    let m;
    if (selector === '[data-i18n]') return this.dataset.i18n !== undefined;
    if (selector === '[data-i18n-label]') return this.dataset.i18nLabel !== undefined;
    if (selector === '[data-tc]') return this.dataset.tc !== undefined;
    if ((m = /^\[data-tc="([a-z]+)"\]$/.exec(selector))) return this.dataset.tc === m[1];
    if ((m = /^\.([a-z-]+)$/.exec(selector))) return this.classes.has(m[1]);
    if (selector === 'span') return this.tagName === 'SPAN';
    throw new Error(`stand-in page: no selector ${selector}`);
  }
  querySelectorAll(selector) { return [...this.all()].filter((el) => el.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { for (let el = this; el; el = el.parentElement) if (el.matches(selector)) return el; return null; }
  contains(other) { for (let el = other; el; el = el.parentElement) if (el === this) return true; return false; }
  /** A browser's own: the event goes to this element and bubbles; the layer's record is taken on the way. */
  dispatchEvent(event) {
    event.target = this;
    for (let el = this; el; el = el.parentElement) {
      if (el.classes.has('tc-layer') && PAGE.touches) {
        for (const t of event.changedTouches) {
          const on = t.target.closest('[data-tc]');
          PAGE.touches.push([+(event.timeStamp / 1000).toFixed(4), event.type, on ? on.dataset.tc : '', t.identifier, +t.clientX.toFixed(2), +t.clientY.toFixed(2)]);
        }
      }
      for (const fn of el.listeners[event.type] || []) fn(event);
    }
    return true;
  }
  getBoundingClientRect() {
    const W = VIEW.width; const H = VIEW.height; const u = unitNow();
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    for (let el = this; el; el = el.parentElement) if (el.hidden) return box(0, 0, 0, 0);
    if (this.classes.has('tc-move')) return box(0, 0, W * 0.45, H);
    if (this.classes.has('tc-look')) return box(W * 0.45, 0, W * 0.55, H);
    if (this.classes.has('tc-stick')) {
      // Where the thumb last put it, or at rest in its corner.
      const px = (v) => (typeof v === 'string' && v.endsWith('px') ? parseFloat(v) : null);
      const left = px(this.style.left); const top = px(this.style.top);
      return left !== null && top !== null && this.style.bottom === 'auto' ? box(left, top, u * 2.2, u * 2.2) : box(u * 0.5, H - u * 0.55 - u * 2.2, u * 2.2, u * 2.2);
    }
    if (this.classes.has('tc-pause')) return box(W - 52, 4, 48, 48);
    const place = PLACE[this.dataset.tc];
    if (place && this.classes.has('tc-btn')) return box(W - (place[0] + place[2]) * u, H - (place[1] + place[2]) * u, place[2] * u, place[2] * u);
    return box(0, 0, W, H);
  }
}

const touchRoot = new Element('div');
const head = new Element('head');
const windowListeners = {};
const storage = new Map();
globalThis.window = {
  addEventListener(type, fn) { (windowListeners[type] || (windowListeners[type] = [])).push(fn); },
  innerWidth: VIEW.width, innerHeight: VIEW.height, location: { search: '' },
  localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => { storage.set(k, String(v)); }, removeItem: (k) => { storage.delete(k); } },
};
globalThis.document = {
  head, body: new Element('body'), hidden: false, documentElement: { dataset: {} },
  addEventListener() {},
  getElementById: (id) => (id === 'touch-root' ? touchRoot : head.children.find((el) => el.id === id) || null),
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, style: {}, getContext: () => paint } : new Element(tag)),
  /** The control a finger at (x, y) comes down on: the topmost of the layer's that is shown there. */
  elementFromPoint(x, y) {
    const layer = touchRoot.children[0];
    if (!layer || layer.hidden) return null;
    for (let i = layer.children.length - 1; i >= 0; i--) {
      const el = layer.children[i];
      if (el.hidden || el.dataset.tc === undefined) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return el;
    }
    return null;
  },
};
globalThis.Touch = class Touch { constructor(init) { Object.assign(this, init); } };
globalThis.TouchEvent = class TouchEvent {
  constructor(type, init) { this.type = type; Object.assign(this, init); this.timeStamp = PAGE.clock; }
  preventDefault() {}
  stopPropagation() {}
};

const { createInput } = await import('../src/input.js');
const { createWeapons } = await import('../src/weapons.js');
const { createZombies } = await import('../src/zombies.js');
const { createPlayer } = await import('../src/player.js');
const { createCampaign } = await import('../src/campaign/index.js');
const { createEyeSight } = await import('../src/campaign/spawns.js');
const { createBodySight } = await import('../src/campaign/sight.js');
const { LIMITS, createThumbs } = await import('../src/campaign/bot/thumbs.js');
const { t, setLanguage, getLanguage, LANGUAGES } = await import('../src/i18n.js');

const STEP = 1 / 60;
const R = CONFIG.campaign.rules;
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

/** What the layer and the page's sheets hold: one line an element, shown or not, with its classes, attributes and words. */
function picture() {
  const lines = [];
  const walk = (el, depth) => {
    lines.push(`${' '.repeat(depth)}${el.tagName} .${[...el.classes].sort().join('.')} ${el.hidden ? 'hidden' : 'shown'} ${JSON.stringify(el.dataset)} ${JSON.stringify(el.attributes)} "${el.textContent}"`);
    for (const c of el.children) walk(c, depth + 1);
  };
  walk(touchRoot, 0);
  lines.push(`head: ${head.children.map((el) => el.id).sort().join(' ')}`);
  return lines;
}

/**
 * A touch page without a page: the real input layer, player, guns, horde and campaign, and a frame
 * in the game's own order (src/main.js): the input is read, the bot has its turn, the game steps,
 * the frame ends. `heard` collects every campaign event, `touches` every touch event at the layer.
 * @param {{seed?: number, god?: boolean}} [options]
 */
function stage(options = {}) {
  touchRoot.children = [];
  head.children = head.children.filter((el) => el.id !== 'touch-holds-style');
  storage.clear();
  PAGE.clock = 0;
  PAGE.touches = [];
  const touches = PAGE.touches;
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = [];
  const emit = events.emit;
  let frames = 0;
  events.emit = (name, payload) => {
    // The guns and the horde hand out one record again and again: what a test reads of it is copied now.
    if (name === 'weapon:fire') heard.push({ name, frame: frames, e: { weaponId: payload.weaponId, hitZombie: !!payload.hitZombie } });
    else if (name === 'zombie:killed') heard.push({ name, frame: frames, e: { type: payload.zombie ? payload.zombie.type : payload.type, headshot: !!payload.headshot } });
    else if (name.startsWith('campaign:') || name === 'player:heal') heard.push({ name, frame: frames, e: payload });
    return emit.call(events, name, payload);
  };
  const rand = mulberry32(options.seed || 1);
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    quality: CONFIG.quality.low, canvas: null, isTouch: true,
    state: { mode: 'playing', dying: false }, debug: { god: !!options.god },
    settings: { sensitivity: 1, invertY: false, autoFire: true },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: () => {},
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const input = createInput(ctx);
  ctx.input = input;
  const player = createPlayer(ctx);
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };
  const ended = [];
  ctx.endRun = (result) => { ended.push(result); ctx.state.mode = 'chapterend'; };
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  input.setEnabled(true);
  const layer = touchRoot.children[0];
  const control = (role) => layer.children.find((el) => el.dataset.tc === role) || null;
  const centre = (role) => { const r = control(role).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  /** A start as src/main.js makes one, and the wave game again as a start of it leaves the campaign. */
  const start = (payload = {}) => {
    ctx.state.mode = 'playing';
    games.enter('campaign');
    ctx.zombies.reset(); player.reset(); weapons.reset();
    campaign.enter(payload);
  };
  const toWave = () => { games.enter('wave'); ctx.zombies.reset(); player.reset(); weapons.reset(); };

  let botKind = null;
  let wrote = 0;                 // frames in which the bot's turn changed the input's state or the view
  /** One frame. With a bot, its turn comes where main.js has it. */
  function frame() {
    PAGE.clock += STEP * 1000;
    frames += 1;
    input.update(STEP);
    if (ctx.state.mode === 'playing') {
      if (botKind) {
        const before = `${JSON.stringify(input.state)} ${player.yaw} ${player.pitch}`;
        campaign.botKind = botKind;
        campaign.bot(STEP);
        if (`${JSON.stringify(input.state)} ${player.yaw} ${player.pitch}` !== before) wrote += 1;
      }
      player.update(STEP); weapons.update(STEP); campaign.step(STEP); ctx.zombies.update(STEP);
      if (ctx.barrels.update) ctx.barrels.update(STEP);
    }
    input.endFrame();
  }
  const run = (seconds) => { for (let i = Math.round(seconds / STEP); i > 0; i--) frame(); };
  const play = (kind, seconds, until) => {
    botKind = kind;
    for (let i = Math.round(seconds / STEP); i > 0; i--) { frame(); if (until && until()) break; }
    botKind = null;
  };

  // Fingers, as a browser reports them: the event goes to the element under the finger.
  const down = new Map();
  const send = (type, id) => {
    const f = down.get(id);
    const touch = new Touch({ identifier: id, target: f.el, clientX: f.x, clientY: f.y });
    if (type === 'touchend') down.delete(id);
    const all = [...down.values()].map((o) => new Touch({ identifier: o.id, target: o.el, clientX: o.x, clientY: o.y }));
    f.el.dispatchEvent(new TouchEvent(type, { cancelable: true, changedTouches: [touch], touches: all }));
  };
  const finger = {
    press(id, x, y) { const el = document.elementFromPoint(x, y); assert.ok(el, `a control lies at ${x}, ${y}`); down.set(id, { id, el, x, y }); send('touchstart', id); return el.dataset.tc; },
    move(id, x, y) { const f = down.get(id); f.x = x; f.y = y; send('touchmove', id); },
    lift(id) { send('touchend', id); },
  };
  const key = (type, code) => { for (const fn of windowListeners[type] || []) fn({ code, key: '', repeat: false, preventDefault() {}, stopPropagation() {}, target: null }); };

  const of = (name) => heard.filter((h) => h.name === name).map((h) => h.e);
  const part = (name) => campaign.part(name);
  const put = (x, z) => { player.pos.set(x, 0, z); player.vel.set(0, 0, 0); };
  const fell = () => player.damage(player.health + 500, null, 'melee');
  /** The standing place of the chain that opens the shutter of the zone the player is in. */
  const chainHere = () => {
    const zone = campaign.chapter.level.zoneAt(player.pos.x, player.pos.z);
    return part('doors').chains().find((c) => c.zone === zone.id && c.role === 'open');
  };
  const gateEvent = () => campaign.chapter.level.events.find((e) => e.kind === 'gate');
  return {
    ctx, events, heard, of, touches, player, weapons, input, games, campaign, part, start, toWave, frame, run, play, put, fell, ended,
    layer, control, centre, finger, key, chainHere, gateEvent, get wrote() { return wrote; }, get frames() { return frames; },
  };
}

const shown = (s, role) => { const el = s.control(role); return !!el && !el.hidden; };

// ---- the two held buttons ----------------------------------------------------------------------------

test('held buttons: a page that plays waves has neither; a campaign run makes both, hidden, and leaving it leaves a fresh page\'s layer', () => {
  const freshPage = stage();
  freshPage.toWave();
  freshPage.run(0.2);
  const fresh = picture();
  assert.equal(freshPage.control('use'), null);
  assert.equal(freshPage.control('med'), null);
  assert.equal(document.getElementById('touch-holds-style'), null);

  const s = stage();
  assert.equal(s.control('use'), null, 'nothing is made when the page loads');
  s.toWave();
  s.run(0.2);
  assert.deepEqual(picture(), fresh, 'nor in a wave run');
  s.start();
  s.run(0.2);
  assert.ok(s.control('use') && s.control('med'), 'a campaign run has both');
  assert.ok(document.getElementById('touch-holds-style'), 'and their style');
  assert.deepEqual([shown(s, 'use'), shown(s, 'med')], [false, false], 'with nothing in reach and no box, neither is shown');
  assert.deepEqual(s.campaign.snapshot().touch, { use: false, heal: false });
  // In reach of the chain with a box in the hand, both are shown; then the run is left with a finger on each.
  const c = s.chainHere();
  s.put(c.stand.x, c.stand.z);
  s.part('survivor').takeBox();
  s.run(0.1);
  assert.deepEqual([shown(s, 'use'), shown(s, 'med')], [true, true]);
  assert.deepEqual(s.campaign.snapshot().touch, { use: true, heal: true });
  s.finger.press(1, ...s.centre('use'));
  s.finger.press(2, ...s.centre('med'));
  s.frame();
  assert.deepEqual([s.input.state.use, s.input.state.heal], [true, true]);
  s.toWave();
  s.finger.lift(1);
  s.finger.lift(2);
  s.run(0.2);
  assert.deepEqual([s.input.state.use, s.input.state.heal], [false, false], 'what was held is let go');
  assert.deepEqual(picture(), fresh, 'the layer and the sheets are a fresh page\'s');
  // And a second run makes them again.
  s.start();
  s.run(0.1);
  assert.ok(s.control('use') && s.control('med'));
  s.toWave();
  assert.deepEqual(picture(), fresh);
});

test('held buttons: USE is shown while something is in reach and says what a press does; MED while a box is carried', () => {
  const s = stage();
  s.start();
  s.run(0.1);
  const c = s.chainHere();
  s.put(c.stand.x, c.stand.z);
  s.run(0.1);
  const use = s.of('campaign:use').pop();
  assert.ok(use.id, 'the chain is in reach');
  assert.equal(shown(s, 'use'), true);
  assert.equal(s.control('use').getAttribute('aria-label'), t(use.verb), 'a screen reader is told what a press does');
  assert.equal(s.control('use').children[0].textContent, t('campaign.touch.use'));
  // Out of reach it goes; back in reach it is there again.
  s.put(c.stand.x, c.stand.z + R.useRange + 3);
  s.run(0.1);
  assert.equal(shown(s, 'use'), false);
  s.put(c.stand.x, c.stand.z);
  s.run(0.1);
  assert.equal(shown(s, 'use'), true);

  assert.equal(shown(s, 'med'), false);
  s.part('survivor').takeBox();
  s.run(0.1);
  assert.equal(shown(s, 'med'), true);
  assert.equal(s.control('med').getAttribute('aria-label'), t('campaign.touch.medName'));
  // The box is used up: the button goes with it.
  s.player.damage(50, null, 'acid');
  s.finger.press(1, ...s.centre('med'));
  s.run(R.box.time + 0.2);
  assert.equal(s.part('survivor').boxes, 0);
  assert.equal(shown(s, 'med'), false);
  assert.equal(s.input.state.heal, false, 'and the finger still on the glass holds nothing');
  s.finger.lift(1);
});

test('held buttons: the state is held for as long as a finger is on one, beside the keys; a finger that slides off has let go', () => {
  const s = stage();
  s.start();
  const c = s.chainHere();
  s.put(c.stand.x, c.stand.z);
  s.part('survivor').takeBox();
  s.run(0.1);
  for (const [role, held, code] of [['use', 'use', 'KeyE'], ['med', 'heal', 'KeyF']]) {
    const [x, y] = s.centre(role);
    const half = s.control(role).getBoundingClientRect().width / 2;
    assert.equal(s.input.state[held], false);
    assert.equal(s.finger.press(1, x, y), role);
    for (let i = 0; i < 30; i++) { s.frame(); assert.equal(s.input.state[held], true, `${role} held in frame ${i}`); }
    assert.ok(s.control(role).classList.contains('is-down'));
    // A wobble on the button keeps it; the key and the finger are one control.
    s.finger.move(1, x + half * 0.9, y);
    s.frame();
    assert.equal(s.input.state[held], true);
    s.key('keydown', code);
    s.finger.lift(1);
    s.frame();
    assert.equal(s.input.state[held], true, 'the key holds it when the finger is gone');
    s.key('keyup', code);
    s.frame();
    assert.equal(s.input.state[held], false);
    assert.equal(s.control(role).classList.contains('is-down'), false);
    // Sliding off: beyond a quarter of its radius outside the edge the button is let go, and coming back does not press it.
    s.finger.press(1, x, y);
    s.frame();
    s.finger.move(1, x, y - half * 1.2);
    s.frame();
    assert.equal(s.input.state[held], true, 'just over the edge still holds');
    s.finger.move(1, x, y - half * 1.3);
    s.frame();
    assert.equal(s.input.state[held], false, 'off the button the finger has let go');
    s.finger.move(1, x, y);
    s.frame();
    assert.equal(s.input.state[held], false, 'and holds nothing when it slides back');
    s.finger.lift(1);
    s.frame();
  }
  // Nothing was healed by all that holding and letting go of under three seconds, and the box is kept.
  assert.equal(s.part('survivor').boxes, 1);
});

test('held buttons: two fingers at once: USE with the stick, MED with a drag of the view', () => {
  const s = stage();
  s.start();
  const c = s.chainHere();
  s.put(c.stand.x, c.stand.z);
  s.part('survivor').takeBox();
  s.player.damage(40, null, 'acid');
  s.run(0.1);
  const unit = unitNow();
  // The left thumb on the stick, pushed a third of the way; the right on USE.
  const stick = s.layer.querySelector('.tc-stick').getBoundingClientRect();
  const sx = stick.left + stick.width / 2; const sy = stick.top + stick.height / 2;
  assert.equal(s.finger.press(1, sx, sy), 'move');
  s.finger.move(1, sx, sy - unit * 0.8 * 0.4);
  s.finger.press(2, ...s.centre('use'));
  for (let i = 0; i < 6; i++) {
    s.frame();
    assert.equal(s.input.state.use, true, `use in frame ${i}`);
    assert.ok(s.input.state.moveY > 0.2, `the stick in frame ${i}: ${s.input.state.moveY}`);
  }
  s.finger.lift(2);
  s.frame();
  assert.equal(s.input.state.use, false);
  assert.ok(s.input.state.moveY > 0.2, 'the stick is still pushed');
  s.finger.lift(1);
  s.frame();
  assert.equal(s.input.state.moveY, 0);

  // MED held while another finger drags the view: the view turns and the box works on.
  s.put(c.stand.x, c.stand.z);
  const yaw0 = s.player.yaw;
  s.finger.press(1, ...s.centre('med'));
  const lx = VIEW.width * 0.55; const ly = VIEW.height * 0.4;
  assert.equal(s.finger.press(2, lx, ly), 'look');
  let turned = 0;
  for (let i = 1; i <= 60; i++) {
    const before = s.player.yaw;
    s.finger.move(2, lx + i * 2, ly);
    s.frame();
    assert.equal(s.input.state.heal, true, `heal in frame ${i}`);
    if (s.player.yaw !== before) turned += 1;
  }
  assert.ok(turned >= 55, `the drag was read in ${turned} of 60 frames`);
  assert.ok(Math.abs(s.player.yaw - yaw0) > 0.3, `the view turned ${(s.player.yaw - yaw0).toFixed(2)} rad`);
  assert.equal(s.campaign.snapshot().survivor.healing, true);
  s.finger.lift(2);
  s.run(R.box.time - 1 + 0.2);
  assert.deepEqual([s.part('survivor').boxes, s.player.health], [0, 100], 'three seconds on MED used the box');
  s.finger.lift(1);
});

test('held buttons: a button that goes while a finger is on it is let go; both languages name both', () => {
  const s = stage();
  s.start();
  const c = s.chainHere();
  s.put(c.stand.x, c.stand.z);
  s.part('survivor').takeBox();
  s.run(0.1);
  s.finger.press(1, ...s.centre('use'));
  s.frame();
  assert.equal(s.input.state.use, true);
  s.put(c.stand.x, c.stand.z + R.useRange + 3);
  s.run(0.1);
  assert.equal(shown(s, 'use'), false);
  assert.equal(s.input.state.use, false);
  s.put(c.stand.x, c.stand.z);
  s.run(0.1);
  assert.equal(shown(s, 'use'), true);
  assert.equal(s.input.state.use, false, 'the finger that was on it does not press the button that came back');
  s.finger.lift(1);

  const was = getLanguage();
  const han = /[\u3400-\u9fff]/;
  try {
    const words = {};
    for (const lang of LANGUAGES) {
      setLanguage(lang);
      s.frame();
      words[lang] = ['use', 'med'].map((role) => [s.control(role).children[0].textContent, s.control(role).getAttribute('aria-label')]);
    }
    assert.deepEqual(words.zh.map((w) => w[0]), ['用', '药']);
    assert.deepEqual(words.en.map((w) => w[0].toUpperCase()), ['USE', 'MED']);
    for (const [label, name] of words.en) assert.ok(!han.test(label) && !han.test(name) && name.length > 0, `English: ${label}, ${name}`);
    for (const [label, name] of words.zh) assert.ok(han.test(label) && han.test(name), `Chinese: ${label}, ${name}`);
    assert.notDeepEqual(words.zh, words.en);
  } finally { setLanguage(was); }
});

// ---- B-13: a sleeper and the page's auto-fire -----------------------------------------------------------

test('B-13: auto-fire never fires at a sleeping infected; the fire button does; the aim friction stays; awake, it is fired at', () => {
  const s = stage({ god: true });
  s.start();
  s.run(0.5);
  // One Stander ahead of the player, asleep, with nothing between: the crosshair is laid on its chest.
  const p = s.player;
  const ahead = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
  const dist = 3;                               // inside the shelter: the shutter is shut a few metres on
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  const sleeper = s.ctx.zombies.spawn('walker', p.pos.x + ahead.x * dist, p.pos.z + ahead.z * dist, null, { rise: false, dormant: true });
  assert.ok(sleeper && sleeper.dormant === true, 'a sleeping infected stands there');
  const aimAt = () => { p.pitch = Math.atan2(sleeper.pos.y + sleeper.height * 0.6 - (p.pos.y + CONFIG.player.eyeHeight), dist); };
  const shots = () => s.of('weapon:fire').length;
  aimAt();
  s.run(2);
  assert.equal(shots(), 0, 'two seconds with the crosshair on a sleeper: not a shot');
  assert.equal(sleeper.dormant, true);

  // The friction: a slow drag across it turns the view less than the same drag with nothing there.
  const drag = (px) => {
    const lx = VIEW.width * 0.55; const ly = VIEW.height * 0.4;
    const yaw0 = p.yaw;
    s.finger.press(3, lx, ly);
    s.frame();
    for (let i = 1; i <= 6; i++) { s.finger.move(3, lx + (px * i) / 6, ly); s.frame(); }
    s.finger.lift(3);
    s.frame();
    const turned = Math.abs(p.yaw - yaw0);
    p.yaw = yaw0;
    return turned;
  };
  const onSleeper = drag(6);
  const keep = sleeper.pos.x;
  sleeper.pos.x += 400;                       // nobody under the crosshair
  s.frame();
  const free = drag(6);
  sleeper.pos.x = keep;
  s.frame();
  assert.ok(free > 0 && Math.abs(onSleeper / free - 0.55) < 0.01, `the drag turned ${onSleeper.toFixed(4)} rad on the sleeper and ${free.toFixed(4)} rad free: 45 % is taken off a slow drag`);
  assert.equal(shots(), 0);

  // The fire button shoots it.
  aimAt();
  s.frame();
  s.finger.press(4, ...s.centre('fire'));
  s.run(0.2);
  s.finger.lift(4);
  s.run(0.2);
  assert.ok(shots() >= 1, 'a press of the fire button fires');
  assert.ok(s.of('weapon:fire')[0].hitZombie, 'and the shot hit it');
  // Awake now (a hit wakes it) and alive: the gun fires by itself.
  if (sleeper.alive && !sleeper.dormant) {
    const before = shots();
    for (let i = 0; i < 120 && shots() === before && sleeper.alive; i++) {
      const d = Math.hypot(sleeper.pos.x - p.pos.x, sleeper.pos.z - p.pos.z);
      p.yaw = Math.atan2(-(sleeper.pos.x - p.pos.x), -(sleeper.pos.z - p.pos.z));
      p.pitch = Math.atan2(sleeper.pos.y + sleeper.height * 0.6 - (p.pos.y + CONFIG.player.eyeHeight), d);
      s.frame();
    }
    assert.ok(shots() > before, 'awake under the crosshair, it is fired at without a finger on the button');
  }
});

// ---- B-15: a lamp post hides nobody ---------------------------------------------------------------------

test('B-15: a collider tagged lamp hides nobody, to the eye and to the test of a whole body; the same box untagged hides', () => {
  const box = (tag) => ({ solid: true, minX: -2, maxX: 2, minZ: 4.8, maxZ: 5.2, minY: 0, maxY: 7.25, tag });
  const lamp = { colliders: [box('lamp')] };
  const wall = { colliders: [box('wall')] };
  assert.equal(createEyeSight(wall)(0, 0, 0, 10), false);
  assert.equal(createEyeSight(lamp)(0, 0, 0, 10), true);
  assert.equal(createBodySight(wall, 0.5)(0, 0, 0, 10), false);
  assert.equal(createBodySight(lamp, 0.5)(0, 0, 0, 10), true);
  // In the chapter itself: every lamp post is a collider with that tag, and none of them hides the ground behind it.
  const s = stage();
  s.start();
  const level = s.campaign.chapter.level;
  assert.ok(level.lamps.length >= 10);
  const eye = createEyeSight({ colliders: level.lamps.map((l) => l.collider) });
  const body = createBodySight({ colliders: level.lamps.map((l) => l.collider) }, CONFIG.campaign.road.body);
  for (const l of level.lamps) {
    assert.equal(l.collider.tag, 'lamp');
    assert.equal(eye(l.x - 3, l.z, l.x + 0.4, l.z), true);
    assert.equal(body(l.x - 3, l.z, l.x + 0.4, l.z), true);
  }
});

// ---- B-24: down ----------------------------------------------------------------------------------------------

test('B-24: a bot that is down makes for no chain and no control box, and never holds the use control', () => {
  for (const kind of ['shooter', 'thumbs', 'idle']) {
    // In the shelter, the shutter shut: standing, its errand is the chain; down, it is not.
    const s = stage();
    s.start();
    s.run(0.2);
    const habits = new Set();
    const watch = () => { habits.add(s.campaign.botStats.habit); return false; };
    s.fell();
    assert.equal(s.player.downed, true);
    s.play(kind, 6, watch);
    assert.equal(habits.has('chain'), false, `${kind}: down in the shelter it had the habits ${[...habits].join(', ')}`);
    assert.equal(s.campaign.snapshot().doors.steps.shutterA, 0);
    // By the gate's control box, the gate not started.
    const e = s.gateEvent();
    s.put(e.x, e.z + 1.2);
    habits.clear();
    let used = 0;
    s.play(kind, 6, () => { habits.add(s.campaign.botStats.habit); if (s.input.state.use) used += 1; return false; });
    assert.equal(habits.has('gate'), false, `${kind}: down by the control box it had the habits ${[...habits].join(', ')}`);
    assert.equal(used, 0, `${kind}: the use control was held in ${used} frames`);
    assert.equal(s.campaign.snapshot().gate.state, 'idle');
  }
});

// ---- the phone player ----------------------------------------------------------------------------------------------

test('thumbs: the limits in the bot\'s file are the owner\'s numbers', () => {
  assert.deepEqual(LIMITS, { REACTION: 0.45, DRAG_MAX: 240, DRAG_SPEED: 1000, DRAG_REST: 0.12, TRAVEL: 0.15, PRESSES: 4, AIM_ERROR: 0.05 });
  assert.deepEqual(OWNER, { reaction: 0.45, dragMax: 240, dragSpeed: 1000, dragRest: 0.12, travel: 0.15, presses: 4, aimError: 0.05 });
});

test('thumbs: the checker finds each kind of breach in a list of touches, and none in a list within the limits', () => {
  const drag = (t0, length, speed, id = 1, x = 500) => {
    const out = [[t0, 'touchstart', 'look', id, x, 200]];
    const n = Math.max(1, Math.round(length / (speed / 60)));
    for (let i = 1; i <= n; i++) out.push([+(t0 + i / 60).toFixed(4), 'touchmove', 'look', id, +(x + (length * i) / n).toFixed(2), 200]);
    out.push([+(t0 + (n + 1) / 60).toFixed(4), 'touchend', 'look', id, x + length, 200]);
    return out;
  };
  const press = (t0, role, id = 1, held = 0.08) => [[t0, 'touchstart', role, id, 700, 300], [+(t0 + held).toFixed(4), 'touchend', role, id, 700, 300]];
  const fine = [...drag(0, 240, 960), ...drag(0.5, 100, 600), ...press(1, 'fire'), ...press(1.25, 'fire'), ...press(1.5, 'fire'), ...press(1.75, 'fire'), ...press(2, 'fire'), ...press(2.5, 'reload'), ...drag(3, 30, 250)];
  const ok = checkTouches(fine);
  assert.deepEqual(ok.breaches, []);
  assert.deepEqual([ok.contacts, ok.drags, ok.presses, ok.longestDrag, ok.mostPresses], [9, 3, 6, 240, 4]);
  const found = (list, word) => {
    const b = checkTouches(list).breaches;
    assert.ok(b.length >= 1 && b.some((line) => line.includes(word)), `"${word}" in ${JSON.stringify(b)}`);
  };
  found(drag(0, 250, 900), 'a drag of 250');
  found(drag(0, 200, 1100), 'px a second');
  found([...drag(0, 60, 600), ...drag(0.2, 60, 600)], 'after the one before');
  found([...drag(0, 60, 600), ...press(0.2, 'fire')], 'after it left "look"');
  found([...press(0, 'reload'), ...press(0.1, 'swap')], 'after it left "reload"');
  found([...press(0, 'fire'), ...press(0.2, 'fire'), ...press(0.4, 'fire'), ...press(0.6, 'fire'), ...press(0.8, 'fire')], 'pressed 5 times');
  found([[0, 'touchstart', 'look', 1, 500, 200], [0.1, 'touchstart', 'fire', 1, 700, 300]], 'while it was still down');
  found([[0, 'touchstart', 'fire', 1, 700, 300], [0.05, 'touchmove', 'fire', 1, 720, 300], [0.1, 'touchend', 'fire', 1, 720, 300]], 'on the button');
  // The two thumbs are two: the left on the stick does not count against the right.
  assert.deepEqual(checkTouches([[0, 'touchstart', 'move', 0, 100, 300], ...drag(0.05, 100, 800), [1, 'touchend', 'move', 0, 100, 300]]).breaches, []);
  // What the bot wrote down of its drags.
  assert.deepEqual(checkNotes({ reactions: [0.45, 0.6, 2], errors: [] }).breaches, []);
  assert.equal(checkNotes({ reactions: [0.3, 0.6], errors: [] }).breaches.length, 1);
  const rand = mulberry32(5);
  const bell = (sd) => (rand() + rand() + rand() - 1.5) * 2 * sd;
  const errors = (sd, n = 600) => Array.from({ length: n }, () => [bell(sd), bell(sd)]);
  assert.deepEqual(checkNotes({ reactions: [], errors: errors(0.05) }).breaches, []);
  assert.equal(checkNotes({ reactions: [], errors: errors(0.03) }).breaches.length, 2);
  assert.equal(checkNotes({ reactions: [], errors: errors(0.07) }).breaches.length, 2);
});

test('thumbs: what it has learnt of the page is the page\'s: a drag it plans turns the view by what it meant', () => {
  // The bot is asked to look along a direction with nobody near (no aim help); its drags carry the
  // error it drew, which it writes down: the view must end where the aim and the errors say.
  for (const [turn, pitch] of [[0.5, 0], [-1.4, 0.2], [2.6, -0.3], [0.2, 0.1]]) {
    const s = stage({ seed: 9 });
    s.start();
    s.run(0.2);
    for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);          // nobody under the crosshair
    const p = s.player;
    const yaw0 = p.yaw; const pitch0 = p.pitch;
    // A pair of thumbs of its own, with senses that see nobody.
    const me = { rand: mulberry32(11), stats: {}, awake: [], asleep: [] };
    const body = createThumbs(s.ctx, me);
    let planned = null;
    for (let i = 0; i < 400; i++) {
      PAGE.clock += STEP * 1000;
      s.input.update(STEP);
      body.begin(STEP);
      const left = body.turn(yaw0 + turn, pitch0 + pitch, STEP, null);
      body.end(STEP);
      p.update(STEP);
      s.input.endFrame();
      if (left < 0.15 && i > 30) { planned = i; if (s.touches.length && s.touches[s.touches.length - 1][1] === 'touchend') break; }
    }
    const errors = me.stats.thumbs.errors;
    assert.ok(planned !== null && errors.length >= 1, `the view came within its slack of the direction (${errors.length} drags)`);
    // Each drag aimed at the direction plus its error and went as far as 240 px allow: the last one ended on its own aim.
    const last = errors[errors.length - 1];
    const offYaw = ((p.yaw - (yaw0 + turn) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const offPitch = p.pitch - (pitch0 + pitch);
    assert.ok(Math.abs(offYaw - last[0]) < 0.02 && Math.abs(offPitch - last[1]) < 0.02,
      `turn ${turn}, ${pitch}: the view is off by ${offYaw.toFixed(4)}, ${offPitch.toFixed(4)} rad; the last drag drew ${last[0]}, ${last[1]}`);
    assert.deepEqual(checkTouches(s.touches).breaches, []);
  }
});

test('thumbs: asked for the trigger in every frame, the thumb presses the fire button four times a second and no more', () => {
  const s = stage({ god: true });
  s.start();
  s.run(0.2);
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  const p = s.player;
  // A sleeper is what the gun does not shoot by itself: every shot at it is a press.
  const sleeper = s.ctx.zombies.spawn('walker', p.pos.x - Math.sin(p.yaw) * 3, p.pos.z - Math.cos(p.yaw) * 3, null, { rise: false, dormant: true });
  const me = { rand: mulberry32(12), stats: {}, awake: [], asleep: [] };
  const body = createThumbs(s.ctx, me);
  let pressed = 0;
  for (let i = 0; i < 180; i++) {
    PAGE.clock += STEP * 1000;
    s.input.update(STEP);
    body.begin(STEP);
    if (body.pull(sleeper)) pressed += 1;
    body.end(STEP);
    s.input.endFrame();
  }
  body.idle();
  const read = checkTouches(s.touches, STEP);
  assert.deepEqual(read.breaches, []);
  assert.deepEqual([read.presses, pressed], [12, 12], 'three seconds: twelve presses, each told to the habit that asked');
  assert.equal(read.mostPresses, 4);
  assert.equal(me.stats.thumbs.taps, 12);
});

/** A whole chapter by the phone player, in Node. */
function chapterByThumbs(seed, god = false) {
  // The horde's looks draw from Math.random, and a look has a size: seeded, so that a run repeats.
  const random = Math.random;
  Math.random = mulberry32(seed + 1000);
  try {
    const s = stage({ seed, god });
    s.start();
    s.play('thumbs', 600, () => s.ctx.state.mode !== 'playing');
    return s;
  } finally { Math.random = random; }
}

let whole = null;
const wholeRun = () => whole || (whole = chapterByThumbs(3));

test('thumbs: it plays the whole chapter through the touch layer, writing nothing into the input and turning no view itself', () => {
  const s = wholeRun();
  const snap = s.campaign.snapshot();
  assert.equal(snap.state, 'done', `the chapter ended ${snap.state} after ${snap.clock.toFixed(0)} s on its clock, at ${snap.metres.toFixed(0)} m in ${snap.zone}`);
  assert.equal(s.wrote, 0, 'the bot\'s turn never changed the input\'s state, the yaw or the pitch');
  assert.equal(s.campaign.botStats.thumbs.missed, 0, 'every press came down on the control it was meant for');
  // Everything it did, it did with these: the stick, drags of the view, and the buttons.
  const roles = {};
  for (const e of s.touches) if (e[1] === 'touchstart') roles[e[2]] = (roles[e[2]] || 0) + 1;
  for (const role of ['move', 'look', 'fire', 'reload', 'swap', 'use']) assert.ok(roles[role] >= 1, `it touched "${role}": ${JSON.stringify(roles)}`);
  for (const role of Object.keys(roles)) assert.ok(['move', 'look', 'fire', 'reload', 'swap', 'use', 'med'].includes(role), `it touched "${role}"`);
  // The gate was started with USE held at the control box; the shutters by standing still at their chains.
  assert.deepEqual(s.of('campaign:ring').filter((e) => e.state === 'done').map((e) => [e.id, e.by]), [['shutterA', 'still'], ['gate', 'use'], ['shutterB', 'still']]);
  const fired = s.of('weapon:fire');
  const kills = s.of('zombie:killed');
  assert.ok(fired.length > 50 && kills.length > 20, `${fired.length} shots, ${kills.length} kills`);
  assert.ok(new Set(fired.map((e) => e.weaponId)).size >= 2, 'with more than one gun');
  assert.ok(s.campaign.botStats.sniped >= 1, 'a sleeper it chose was shot at with the fire button');
});

test('thumbs: every limit of its thumbs holds over the recorded run of the whole chapter', () => {
  const s = wholeRun();
  const read = checkTouches(s.touches, STEP);
  assert.deepEqual(read.breaches, []);
  assert.ok(read.drags > 100 && read.presses > 20, `${read.drags} drags, ${read.presses} presses`);
  assert.ok(read.longestDrag <= 240.05 && read.fastest <= 1001, `the longest drag ${read.longestDrag} px, the fastest move ${read.fastest} px a second`);
  assert.ok(read.shortestRest >= 0.12 - 1e-3, `the shortest rest between two drags ${read.shortestRest} s`);
  assert.ok(read.shortestTravel >= 0.15 - 1e-3, `the shortest way between two controls ${read.shortestTravel} s`);
  assert.ok(read.mostPresses <= 4, `${read.mostPresses} presses in a second`);
  const notes = checkNotes(s.campaign.botStats.thumbs);
  assert.deepEqual(notes.breaches, []);
  assert.ok(notes.reactions > 20 && notes.soonest >= 0.45, `${notes.reactions} drags toward a zombie, the soonest ${notes.soonest} s after it was there to notice`);
  assert.ok(notes.errors === read.drags, `an error was drawn for each of the ${read.drags} drags (${notes.errors})`);
  for (const sd of notes.errorSd) assert.ok(Math.abs(sd - 0.05) < 0.0075, `the errors' spread ${sd} rad`);
  // The left thumb is on the stick and nowhere else; the right never on the stick.
  for (const e of s.touches) assert.equal(e[3] === 0, e[2] === 'move', `thumb ${e[3]} on "${e[2]}"`);
});

test('thumbs: the same seed gives the same run, touch for touch and event for event; another seed gives another', () => {
  const list = (s) => JSON.stringify([s.touches, s.heard.map((h) => [h.frame, h.name, h.e && h.e.id !== undefined ? h.e.id : null])]);
  const a = wholeRun();
  const b = chapterByThumbs(3);
  assert.equal(a.touches.length, b.touches.length);
  assert.equal(list(a) === list(b), true, 'two runs of seed 3 are one run');
  const c = chapterByThumbs(4);
  assert.notEqual(list(a), list(c));
});

test('thumbs: hurt and carrying a box it holds MED for three seconds, standing and on the ground', () => {
  const s = stage({ seed: 2 });
  s.start();
  s.run(0.2);
  s.part('survivor').takeBox();
  s.player.damage(70, null, 'acid');
  s.play('thumbs', R.box.time + 1.5);
  assert.deepEqual([s.part('survivor').boxes, s.player.health], [0, 90], 'the box was used standing');
  const held = s.touches.filter((e) => e[2] === 'med');
  assert.deepEqual(held.map((e) => e[1]), ['touchstart', 'touchend']);
  assert.ok(held[1][0] - held[0][0] >= R.box.time - 0.05, `MED was held ${(held[1][0] - held[0][0]).toFixed(2)} s`);
  // On the ground: the same button, and it stands.
  s.part('survivor').takeBox();
  s.fell();
  assert.equal(s.player.downed, true);
  s.play('thumbs', R.box.time + 2.5, () => !s.player.downed);
  assert.deepEqual([s.player.downed, s.part('survivor').boxes, s.of('campaign:stand').length], [false, 0, 1], 'on the ground it used its box and stood');
  const again = s.touches.filter((e) => e[2] === 'med');
  assert.deepEqual(again.map((e) => e[1]), ['touchstart', 'touchend', 'touchstart']);
  assert.equal(s.wrote, 0);
  assert.deepEqual(checkTouches(s.touches, STEP).breaches, []);
});

test('tools: the phone player is refused on the desktop page with a plain message', () => {
  const tool = fileURLToPath(new URL('../tools/campaign-sim.mjs', import.meta.url));
  const out = spawnSync(process.execPath, [tool, '--bot', 'thumbs', '--page', 'desktop', '--seed', '1'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(out.status, 2);
  assert.match(out.stderr, /needs --page touch/);
  assert.equal(out.stdout, '');
  const band = fileURLToPath(new URL('../tools/campaign-band.mjs', import.meta.url));
  const out2 = spawnSync(process.execPath, [band, '--bot', 'thumbs', '--pages', 'desktop,touch', '--seeds', '1'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(out2.status, 2);
  assert.match(out2.stderr, /needs --page touch/);
});
