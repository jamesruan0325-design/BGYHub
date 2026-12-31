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
//   noAutoFire: nor at a creature whose definition says so (the journey's Gong-Beater), awake
//   B-15: a lamp post hides nobody, to the eye and to the test of a whole body
//   B-24: a bot that is down makes for no chain and no control box
//   E-7: the loudspeaker and a thumb. While the hold runs and the loudspeaker plays, its bracket is
//     44 px or more from every place of the yard and a shot anywhere in it finds the loudspeaker,
//     behind a wall none does; each gun puts it out in three shots at most,
//     a cartridge's pellets being one shot; auto-fire takes it when the crosshair is in the
//     bracket, an infected under the crosshair first; with auto-fire off, the loudspeaker out, no
//     hold or a gun that cannot fire nothing new happens, and a wave run is asked nothing; the
//     phone player turns to the bracket once the screen has told it and nothing awake is near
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
import { mulberry32, clamp, rayAABB } from '../src/mathutil.js';
import { squareOn } from '../src/campaign/targets.js';
import { checkTouches, checkNotes, OWNER } from '../tools/lib/thumbs-check.mjs';

// ---- a stand-in page ------------------------------------------------------------------------------
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
const VIEW = { width: 844, height: 390 };
// clock: milliseconds every event is stamped with; touches: the record of what reached the layer;
// screens: the page's #hud-root while a test has put one up (the failed screen with its buttons).
const PAGE = { clock: 0, touches: null, screens: null };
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
    if (selector === 'button') return this.tagName === 'BUTTON';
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
  /** A browser's own: a click goes to the element and bubbles. */
  click() { for (let el = this; el; el = el.parentElement) for (const fn of el.listeners.click || []) fn({ type: 'click', target: this }); }
  getBoundingClientRect() {
    const W = VIEW.width; const H = VIEW.height; const u = unitNow();
    const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
    for (let el = this; el; el = el.parentElement) if (el.hidden) return box(0, 0, 0, 0);
    // A button of a screen is where its test put it; what is not laid out has no box.
    for (let el = this; el; el = el.parentElement) if (el.tagName === 'BUTTON') return el.place ? box(...el.place) : box(0, 0, 0, 0);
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
  getElementById: (id) => (id === 'touch-root' ? touchRoot : id === 'hud-root' ? PAGE.screens : head.children.find((el) => el.id === id) || null),
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, style: {}, getContext: () => paint } : new Element(tag)),
  /** The control a finger at (x, y) comes down on: the topmost of the layer's that is shown there. */
  elementFromPoint(x, y) {
    // A screen that is up lies over the controls: the first of its buttons that is laid out there,
    // or whatever a test has put over it; the innermost part of the button is what a finger meets.
    if (PAGE.screens && PAGE.screens.dataset.screen !== 'play') {
      if (PAGE.screens.cover) return PAGE.screens.cover;
      for (const el of PAGE.screens.querySelectorAll('button')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && x >= r.left && x < r.right && y >= r.top && y < r.bottom) return el.children[0] || el;
      }
      return PAGE.screens;
    }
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
const { createSpeaker } = await import('../src/campaign/bot/speaker.js');
const { ENGAGE_RANGE } = await import('../src/campaign/bot/fight.js');
const { t, setLanguage, getLanguage, LANGUAGES } = await import('../src/i18n.js');

const STEP = 1 / 60;

/**
 * A scene of one survivor: runs `scene` with the squad's size at 1 (it is read when a run is
 * entered), and puts the number back. What the buttons and the bots do beside companions who
 * can lift is test/campaign-squadlife.test.js.
 */
function alone(scene) {
  const S = CONFIG.campaign.squad;
  const size = S.size;
  S.size = 1;
  try { return scene(); } finally { S.size = size; }
}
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
  PAGE.screens = null;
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

test('held buttons: down with no box to crawl to, USE is the way out of the try and says so, and a finger held on it to the end gives the try up; standing, with a box in reach or with one carried, it is not', () => alone(() => {
  // The survivor part's own answer (its snapshot's `reach`) with the real rules: the touch part asks nothing else.
  const s = stage();
  s.start();
  // On the road beyond the shut shutter: the nearest box lies in the shop, and no crawl gets to it.
  s.put(0, -30);
  s.run(0.3);
  assert.equal(s.campaign.snapshot().survivor.reach, null);
  assert.equal(shown(s, 'use'), false, 'standing with nothing in reach: no button');
  s.ctx.debug.god = false;
  s.fell();
  assert.equal(s.player.downed, true);
  s.run(0.1);
  assert.deepEqual(s.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: true, ring: 0 } });
  assert.equal(shown(s, 'use'), true, 'down, and the way out is offered');
  assert.equal(s.control('use').getAttribute('aria-label'), t('campaign.down.touchGiveUp'), 'a screen reader is told what holding it does now');
  assert.equal(s.campaign.snapshot().touch.use, true);
  // A finger on it: the ring the down view draws rises, and at its end the try is over.
  s.finger.press(1, ...s.centre('use'));
  s.run(R.giveUpTime / 2);
  const ring = s.campaign.snapshot().survivor.reach.giveUp.ring;
  assert.ok(Math.abs(ring - 0.5) < 0.05, `half held: the ring at ${ring}`);
  assert.deepEqual([s.of('campaign:giveup').length, s.ended.length], [0, 0]);
  s.run(R.giveUpTime / 2 + 0.1);
  assert.deepEqual([s.of('campaign:giveup').length, s.ended.length, s.ended[0] && s.ended[0].failed, s.player.alive], [1, 1, true, false]);
  assert.ok(s.ended[0].next && s.ended[0].next.id === 'start', 'the result says where the next try begins');
  s.finger.lift(1);

  // With a box the crawl gets to (the one on the shop's table), nothing is offered and the button is not there.
  const u = stage();
  u.start();
  const box = u.part('items').lying.find((thing) => thing.kind === 'box' && thing.zone === 'shelterA');
  u.put(box.x + 3, box.z + 0.5);
  u.run(0.3);
  u.ctx.debug.god = false;
  u.fell();
  u.run(0.1);
  const reach = u.campaign.snapshot().survivor.reach;
  assert.ok(reach.box && reach.giveUp.offered === false, 'a box in reach');
  assert.equal(shown(u, 'use'), false);

  // With a box carried the way up is MED, and USE is not offered as the way out.
  const v = stage();
  v.start();
  v.put(0, -30);
  v.part('survivor').takeBox();
  v.run(0.3);
  v.ctx.debug.god = false;
  v.fell();
  v.run(0.1);
  assert.deepEqual(v.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: false, ring: 0 } });
  assert.deepEqual([shown(v, 'use'), shown(v, 'med')], [false, true]);
}));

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

test('auto-fire leaves one that watches a sheet alone, and fires at it as soon as it has turned to the squad, though it has not set out yet', () => {
  const s = stage({ god: true });
  s.start();
  s.run(0.5);
  const p = s.player;
  const dist = 3;
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  const z = s.ctx.zombies.spawn('brute', p.pos.x - Math.sin(p.yaw) * dist, p.pos.z - Math.cos(p.yaw) * dist, null, { rise: false, dormant: true });
  s.ctx.zombies.watch(z, z.pos.x - Math.sin(p.yaw) * 20, z.pos.z - Math.cos(p.yaw) * 20);
  p.pitch = Math.atan2(z.pos.y + z.height * 0.6 - (p.pos.y + CONFIG.player.eyeHeight), dist);
  s.run(2);
  assert.equal(s.of('weapon:fire').length, 0, 'its back is the player\'s to shoot or to leave alone');
  assert.ok(s.ctx.zombies.turn(z, p.pos.x, p.pos.z, 0, 0.4, false));
  let slept = false;
  for (let i = 0; i < 120 && s.of('weapon:fire').length === 0; i++) { slept = z.dormant; s.frame(); }
  assert.ok(s.of('weapon:fire').length > 0, 'turned round, it is fired at without a finger on the button');
  assert.equal(slept, true, 'and it had not been woken by then');
});

// ---- ... and where the view is eased to when the crosshair passes just over it ----------------------------------------

test('the pull at a target: a crosshair just over the Gong-Beater\'s hat is eased to its head, over anybody else to the chest', () => {
  for (const type of ['gong', 'walker']) {
    const s = stage({ god: true });
    s.start();
    s.run(0.5);
    const p = s.player;
    const dist = 4;
    for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
    s.ctx.zombieBrains = { gong: { think() {} } };
    const z = s.ctx.zombies.spawn(type, p.pos.x - Math.sin(p.yaw) * dist, p.pos.z - Math.cos(p.yaw) * dist, { speedMul: 0 }, { rise: false });
    s.ctx.zombies.update(1e-3);
    const at = () => p.pos.y + CONFIG.player.eyeHeight + Math.tan(p.pitch) * (dist - (type === 'gong' ? 0 : z.radius));
    p.pitch = Math.atan2(z.height + 0.12 - (p.pos.y + CONFIG.player.eyeHeight), dist);
    s.run(0.6);
    const head = z.headY - z.pos.y;
    if (type === 'gong') assert.ok(Math.abs(at() - head) < z.def.headRadius, `${at().toFixed(2)} m, its head at ${head.toFixed(2)} m`);
    else assert.ok(at() < z.height * 0.8, `${at().toFixed(2)} m of ${z.height.toFixed(2)} m`);
  }
});

// ---- a creature the trigger is the thumb's for: the definition's flag noAutoFire ------------------------

test('noAutoFire: auto-fire never fires at one whose definition says so, awake as it is; the fire button does; without the flag it is fired at', () => {
  const s = stage({ god: true });
  s.start();
  s.run(0.5);
  const p = s.player;
  const dist = 3;
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  s.ctx.zombieBrains = { ...s.ctx.zombieBrains, gong: { think() {} }, snuffer: { think() {} } };
  const put = (type) => {
    const z = s.ctx.zombies.spawn(type, p.pos.x - Math.sin(p.yaw) * dist, p.pos.z - Math.cos(p.yaw) * dist, null, {});
    assert.ok(z && !z.dormant, `${type} stands there awake`);
    p.pitch = Math.atan2(z.height * 0.6 - (p.pos.y + CONFIG.player.eyeHeight), dist);
    return z;
  };
  const shots = () => s.of('weapon:fire').length;
  assert.equal(CONFIG.campaign.zombies.gong.noAutoFire, true);
  const gong = put('gong');
  s.run(2);
  assert.equal(shots(), 0, 'two seconds with the crosshair on it: not a shot');
  s.finger.press(4, ...s.centre('fire'));
  s.run(0.2);
  s.finger.lift(4);
  s.run(0.2);
  assert.ok(shots() >= 1 && s.of('weapon:fire')[0].hitZombie && gong.health < gong.maxHealth, 'the thumb\'s own shot does');
  s.ctx.zombies.remove(gong);
  s.run(0.5);
  const before = shots();
  const other = put('snuffer');
  s.run(1.5);
  assert.ok(shots() > before && other.health < other.maxHealth, 'one without the flag is fired at unasked');
});

// ---- E-7: the loudspeaker and a thumb ---------------------------------------------------------------------

const GATE = CONFIG.campaign.events.gate;
const LEAST = GATE.speaker.touchLeast;
const BRACKET = { size: CONFIG.campaign.hud.bracketSize, min: CONFIG.campaign.touch.bracket, max: CONFIG.campaign.hud.bracketMax };
/** Places of the checkpoint's yard with a clear line to the loudspeaker: beside the control box, the hold's four spots, the middle, the far end. */
const YARD = [[5.5, -229.4], [-6, -229], [6, -229], [0, -224], [-10, -222], [0, -215], [0, -203], [-13, -203], [13, -203]];
const FAR = [0, -203];

/** Frames of the game with the horde taken away after each: nothing comes between the player and what a test looks at. `keep`: one that stays. */
function calm(s, frames, keep = null) {
  for (let i = 0; i < frames; i++) {
    s.frame();
    for (const z of [...s.ctx.zombies.list]) if (z !== keep) s.ctx.zombies.remove(z);
  }
}

/** A touch page in the yard of the gate, the horde away, the camera as wide as the page; `held`: the gate started, its hold running. */
function atTheGate(options = {}, held = true) {
  const s = stage({ god: true, ...options });
  s.ctx.camera.aspect = VIEW.width / VIEW.height;
  s.ctx.camera.updateProjectionMatrix();
  s.start();
  calm(s, 12);
  s.put(5.5, -229.4);
  calm(s, 2);
  if (held) {
    assert.equal(s.part('gate').start(), true, 'the gate starts');
    calm(s, 2);
    assert.equal(s.campaign.snapshot().gate.hold, true, 'the hold runs');
  }
  return s;
}

/** The loudspeaker's bracket as the screen has it now, worked out here from the camera: {x, y, size, depth}. */
function bracketNow(s) {
  return squareOn(s.ctx.camera, VIEW.width / 2, VIEW.height / 2, s.part('gate').mark, BRACKET, { x: 0, y: 0, size: 0, depth: 0 });
}

/**
 * Turn the view until the crosshair lies (px, py) CSS pixels right of and under the middle of the
 * loudspeaker's bracket. The page's auto-fire is off meanwhile, so that laying it fires nothing.
 */
function lay(s, px = 0, py = 0) {
  const p = s.player;
  const auto = s.ctx.settings.autoFire;
  s.ctx.settings.autoFire = false;
  const eye = p.getEyePosition(new THREE.Vector3());
  const m = s.part('gate').mark;
  p.yaw = Math.atan2(-(m.x - eye.x), -(m.z - eye.z));
  p.pitch = Math.atan2(m.y - eye.y, Math.hypot(m.x - eye.x, m.z - eye.z));
  let sq = null;
  for (let i = 0; i < 12; i++) {
    calm(s, 1);
    sq = bracketNow(s);
    const perRadian = s.ctx.camera.projectionMatrix.elements[5] * VIEW.height / 2;
    const ex = sq.x - (VIEW.width / 2 - px);
    const ey = sq.y - (VIEW.height / 2 - py);
    if (Math.abs(ex) <= 1 && Math.abs(ey) <= 1 && i > 0) break;
    p.yaw -= ex / perRadian;        // a turn to the right takes what is seen to the left
    p.pitch -= ey / perRadian;      // a look down takes it up
  }
  s.ctx.settings.autoFire = auto;
  assert.ok(Math.abs(sq.x - (VIEW.width / 2 - px)) <= 1.5 && Math.abs(sq.y - (VIEW.height / 2 - py)) <= 1.5, `the crosshair lies ${px}, ${py} off the bracket's middle (${sq.x}, ${sq.y})`);
  return sq;
}

/** A ray from the camera through the point (x, y) of the screen, CSS pixels: {origin, dir}. */
function through(s, x, y) {
  const camera = s.ctx.camera;
  camera.updateMatrixWorld();
  const origin = camera.position.clone();
  const dir = new THREE.Vector3(x / (VIEW.width / 2) - 1, 1 - y / (VIEW.height / 2), 0.5).unproject(camera).sub(origin).normalize();
  return { origin, dir };
}

/** The gun's own line now: {origin, dir}. */
const lineOfFire = (s) => ({ origin: s.player.getEyePosition(new THREE.Vector3()), dir: s.player.getAimDirection(new THREE.Vector3()) });
/** Does that line meet the loudspeaker's own box (and not only its bracket)? */
const meetsBox = (s, ray) => rayAABB(ray.origin.x, ray.origin.y, ray.origin.z, ray.dir.x, ray.dir.y, ray.dir.z, s.part('gate').speaker.box, 300, { x: 0, y: 0, z: 0 }) >= 0;
const shotsOf = (s) => s.of('weapon:fire').length;
const firePresses = (s) => s.touches.filter((e) => e[1] === 'touchstart' && e[2] === 'fire').length;
/** One press of the fire button, a tenth of a second long, and a moment after it; returns the shots it gave. */
function press(s, keep = null) {
  const before = shotsOf(s);
  s.finger.press(8, ...s.centre('fire'));
  calm(s, 6, keep);
  s.finger.lift(8);
  calm(s, 14, keep);
  return shotsOf(s) - before;
}
/** What each shot took from the loudspeaker, in the order of the shots: the events between two shots, added up. */
function takenByShot(s, from = 0) {
  const shots = [];
  let sum = 0;
  for (const h of s.heard.slice(from)) {
    if (h.name === 'campaign:speaker') sum += h.e.amount;
    else if (h.name === 'weapon:fire') { shots.push(sum); sum = 0; }
  }
  return shots;
}

test('E-7: on a touch page in the hold the loudspeaker\'s bracket is 44 px or more from every place of the yard, and a ray finds the loudspeaker anywhere in it and nowhere beside it', () => {
  const s = atTheGate();
  const gate = s.part('gate');
  const speaker = gate.speaker;
  const sizes = [];
  let boxInside = 0;
  for (const [x, z] of YARD) {
    s.put(x, z);
    const drawn = lay(s);
    // The gate part's own square is the one worked out from the camera, and the snapshot says the bracket is the target.
    const own = { x: 0, y: 0, size: 0, depth: 0 };
    assert.equal(gate.square(own), true);
    assert.deepEqual(own, drawn, `at ${x}, ${z}`);
    assert.deepEqual([gate.wide, s.campaign.snapshot().gate.speaker.wide], [true, true]);
    assert.ok(own.size >= 44 && own.size <= 64 && own.size % 2 === 0, `${own.size} px at ${x}, ${z}`);
    sizes.push(own.size);
    // The line is clear from here: nothing of the world is nearer than the loudspeaker along the crosshair.
    const mid = through(s, own.x, own.y);
    const found = s.ctx.barrels.raycast(mid.origin, mid.dir, 100);
    assert.equal(found && found.barrel, speaker, `the middle of the bracket, from ${x}, ${z}`);
    const far = found.dist;
    const wall = s.ctx.world.raycast(mid.origin, mid.dir, far);
    assert.ok(!wall || wall.dist >= far, `a clear line from ${x}, ${z}`);
    // Half a pixel inside each edge and each corner: the loudspeaker. Half a pixel outside: nothing, but where its own box reaches.
    const half = own.size / 2;
    let outsideHits = 0;
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const inside = through(s, own.x + sx * (half - 0.5), own.y + sy * (half - 0.5));
      const hit = s.ctx.barrels.raycast(inside.origin, inside.dir, 100);
      assert.equal(hit && hit.barrel, speaker, `${sx}, ${sy} inside the bracket from ${x}, ${z}`);
      const outside = through(s, own.x + sx * (half + 0.5), own.y + sy * (half + 0.5));
      const beside = s.ctx.barrels.raycast(outside.origin, outside.dir, 100);
      if (meetsBox(s, outside)) { outsideHits += 1; assert.equal(beside && beside.barrel, speaker, 'the horns themselves take a shot as ever'); }
      else assert.equal(beside, null, `${sx}, ${sy} outside the bracket from ${x}, ${z}`);
    }
    if (outsideHits === 0) boxInside += 1;
    // The gun's own range decides as ever: a shot that does not reach so far finds nothing.
    assert.equal(s.ctx.barrels.raycast(mid.origin, mid.dir, far - 0.5 > 0 ? Math.min(far - 0.5, 3) : 0), null);
  }
  assert.equal(sizes[0], 64, 'beside the control box it is as large as it gets');
  assert.ok(sizes.filter((n) => n === 44).length >= 5, `from most of the yard it is the least, 44 px: ${sizes}`);
  assert.ok(boxInside >= 5, `and the box lies inside it there: ${boxInside} places`);
});

test('E-7: a shot fired inside the bracket takes a third of the loudspeaker or more, one fired beside it nothing; behind a wall the bracket takes no shot, and no leaf of the gate lies on the line', () => {
  const s = atTheGate();
  const gate = s.part('gate');
  const speaker = gate.speaker;
  s.ctx.settings.autoFire = false;
  // From the far end of the yard, the crosshair in a corner of the bracket where the horns are not.
  s.put(...FAR);
  const sq = lay(s, -15, -14);
  assert.equal(sq.size, 44);
  assert.equal(meetsBox(s, lineOfFire(s)), false, 'the gun points beside the loudspeaker\'s own box');
  assert.equal(press(s), 1);
  const first = s.of('campaign:speaker');
  assert.equal(first.length, 1);
  assert.ok(first[0].amount >= LEAST && first[0].state === 'hit' && speaker.health === 60 - first[0].amount, JSON.stringify(first[0]));
  // Six pixels beside the bracket: the shot goes by.
  lay(s, -(sq.size / 2 + 6), 0);
  assert.equal(press(s), 1);
  lay(s, 0, sq.size / 2 + 6);
  assert.equal(press(s), 1);
  assert.equal(s.of('campaign:speaker').length, 1, 'two shots beside the bracket found nothing');

  // In the walled yard to the west a wall stands between: the bracket is on the screen, and the shot stops at the wall.
  s.put(-25, -202);
  lay(s);
  const line = lineOfFire(s);
  const found = s.ctx.barrels.raycast(line.origin, line.dir, 100);
  const wall = s.ctx.world.raycast(line.origin, line.dir, 100);
  assert.ok(found && found.barrel === speaker && wall && wall.dist < found.dist, 'a wall is nearer than the loudspeaker along the crosshair');
  assert.equal(press(s), 1);
  assert.equal(s.of('campaign:speaker').length, 1, 'the wall took the shot');
  // And auto-fire does not fire at it there.
  s.ctx.settings.autoFire = true;
  const before = shotsOf(s);
  calm(s, 60);
  assert.equal(shotsOf(s), before, 'auto-fire holds no trigger at a loudspeaker behind a wall');
  assert.equal(gate.sight(line.origin, line.dir) > 0, true, 'the gate part answers; the wall is the input layer\'s to find');

  // The leaves of the gate are posts and bars: they stop a body and no bullet (src/campaign/level.js), at an
  // infected and at the loudspeaker alike. From inside the yard none lies on a line to the loudspeaker anyway:
  // they are 1.8 m high and stand at the yard's far edge, and it hangs 5.5 m up on the near side of them.
  const leaves = s.campaign.chapter.level.doors.gate.colliders;
  assert.ok(leaves.length === 2 && leaves.every((c) => c.active && c.solid && c.bullets === false && c.maxY === 1.8));
  const m = gate.mark;
  for (const [x, z] of YARD) {
    const eye = new THREE.Vector3(x, CONFIG.campaign.rules.downEye, z);        // the lowest eye there is: on the ground
    const to = new THREE.Vector3(m.x - eye.x, m.y - eye.y, m.z - eye.z);
    const far = to.length();
    to.normalize();
    for (const c of leaves) {
      assert.equal(rayAABB(eye.x, eye.y, eye.z, to.x, to.y, to.z, c, far, { x: 0, y: 0, z: 0 }), -1, `no leaf between ${x}, ${z} and the loudspeaker`);
    }
  }
});

test('E-7: each gun puts the loudspeaker out in three shots at most, beside the control box and from the far end of the yard; the pellets of one cartridge are one shot', () => {
  const table = [];
  for (const id of ['pistol', 'shotgun', 'smg', 'rifle', 'sniper']) {
    for (const [where, x, z] of [['box', YARD[0][0], YARD[0][1]], ['far', ...FAR]]) {
      const s = atTheGate();
      const speaker = s.part('gate').speaker;
      if (id !== 'pistol') assert.equal(s.weapons.unlock(id), true);
      assert.equal(s.weapons.current.id, id);
      // What the gun's pellets give by themselves, as the guns hand it to the chapter's drum set.
      const raw = [];
      const set = s.ctx.barrels;
      const damage = set.damage;
      set.damage = (thing, amount) => { if (thing === speaker) raw.push(amount); damage(thing, amount); };
      s.put(x, z);
      calm(s, 40);                              // the gun is up
      const from = s.heard.length;
      for (let i = 0; i < 40 && speaker.alive; i++) {
        lay(s);                                 // the crosshair on the bracket's middle again, as a thumb keeps it
        s.ctx.settings.autoFire = true;
        for (let f = 0; f < 30 && speaker.alive; f++) calm(s, 1);
      }
      assert.equal(speaker.alive, false, `${id} from ${where}: the loudspeaker is out`);
      const taken = takenByShot(s, from);
      const found = taken.filter((n) => n > 0);
      assert.ok(found.length >= 1 && found.length <= 3, `${id} from ${where}: ${found.length} shots found it: ${taken}`);
      // Every shot that found it took the least or more (the last one what it had to).
      found.forEach((n) => assert.ok(n >= LEAST, `${id} from ${where}: a shot took ${n}`));
      assert.equal(firePresses(s), 0, 'auto-fire did it: no thumb on the fire button');
      assert.equal(s.of('campaign:speaker').pop().state, 'out');
      table.push([id, where, found.length, found.map((n) => +n.toFixed(1)), raw.length]);
      if (id === 'shotgun' && where === 'far') {
        // 26 m off its pellets are weak, and several of one cartridge find the bracket: together they are one
        // shot, which takes what they give together or the least, never the least for each.
        const pellets = CONFIG.weapons.shotgun.pellets;
        const sum = (list) => list.reduce((x, y) => x + y, 0);
        assert.ok(raw.length > pellets && raw.length <= 2 * pellets && found.length === 2, `${raw.length} pellets in ${found.length} cartridges`);
        assert.ok(Math.max(...raw) < LEAST / 4, `each pellet gives ${Math.max(...raw).toFixed(2)} there`);
        // The first cartridge: all its pellets together, which is more than the least and far less than the least for each.
        assert.ok(Math.abs(found[0] - sum(raw.slice(0, pellets))) < 1e-6 && found[0] > LEAST && found[0] < 2 * LEAST, `the first cartridge took ${found[0]}`);
        assert.ok(Math.abs(sum(found) - sum(raw)) < 1e-6, 'the two cartridges took what their pellets gave together');
      }
      if (id === 'smg' && where === 'far') assert.deepEqual(found, [LEAST, LEAST, LEAST], 'three weak rounds: a third each');
    }
  }
  // The pistol's 40 and the rifle's 30 need two, the sniper one, wherever they stand.
  if (process.env.E7_TABLE) console.log(JSON.stringify(table));
  const shots = Object.fromEntries(table.map((r) => [`${r[0]} ${r[1]}`, r[2]]));
  assert.deepEqual([shots['pistol box'], shots['rifle box'], shots['sniper box'], shots['sniper far']], [2, 2, 1, 1], JSON.stringify(table));
});

test('E-7: auto-fire fires while the crosshair is in the bracket and the line is clear, with no thumb on the fire button; an infected under the crosshair goes first', () => {
  const s = atTheGate();
  const gate = s.part('gate');
  const speaker = gate.speaker;
  // From the hold's western spot, 15 m off: the crosshair in the bracket and beside the horns' own box.
  s.put(-6, -229);
  const sq = lay(s, -16, 12);
  assert.equal(meetsBox(s, lineOfFire(s)), false);
  assert.equal(shotsOf(s), 0, 'nothing was fired while it was laid there');
  calm(s, 20);
  assert.ok(shotsOf(s) >= 1, 'the gun fired by itself');
  assert.ok(s.of('campaign:speaker').length >= 1 && speaker.health <= 60 - LEAST, `the loudspeaker has ${speaker.health}`);
  assert.equal(firePresses(s), 0);
  // Outside the bracket: not a shot.
  speaker.reset();
  lay(s, -(sq.size / 2 + 8), 0);
  let before = shotsOf(s);
  calm(s, 60);
  assert.equal(shotsOf(s), before, 'a second with the crosshair beside the bracket');
  assert.equal(speaker.health, 60);

  // An infected under the crosshair goes first. From the far end the view rises little: a brute two metres
  // ahead stands in the lower part of the bracket, and the crosshair on its chest is inside the bracket.
  s.put(...FAR);
  lay(s, 0, 17);
  const line = lineOfFire(s);
  assert.equal(gate.sight(line.origin, line.dir) > 0, true, 'the crosshair is in the bracket');
  const flat = Math.hypot(line.dir.x, line.dir.z);
  const brute = s.ctx.zombies.spawn('brute', FAR[0] + (line.dir.x / flat) * 2.4, FAR[1] + (line.dir.z / flat) * 2.4, null, { rise: false, dormant: true });
  assert.ok(brute && brute.dormant === true);
  calm(s, 1, brute);
  const onIt = s.ctx.zombies.raycast(line.origin, line.dir, 30);
  assert.ok(onIt && onIt.zombie === brute, 'the brute is under the crosshair');
  // Asleep, it is the thumb's to shoot or to leave (B-13): the loudspeaker behind it changes nothing of that.
  before = shotsOf(s);
  calm(s, 60, brute);
  assert.deepEqual([shotsOf(s) - before, speaker.health, brute.dormant], [0, 60, true], 'a second with the crosshair on a sleeper inside the bracket: not a shot');
  // Awake, the gun fires by itself, at it: the shots find the infected and not the loudspeaker.
  brute.dormant = false;
  const from = s.heard.length;
  for (let f = 0; f < 60 && shotsOf(s) - before < 2; f++) calm(s, 1, brute);
  const fired = s.heard.slice(from).filter((h) => h.name === 'weapon:fire');
  assert.ok(fired.length >= 1 && fired[0].e.hitZombie === true, 'the first shot hit the infected');
  assert.equal(speaker.health, 60, 'and the loudspeaker took nothing');
  assert.equal(firePresses(s), 0);
});

test('E-7: nothing new happens with auto-fire off, before the hold, with the loudspeaker out, after the hold, or with a gun that cannot fire; a wave run is asked nothing', () => {
  // Auto-fire off: the crosshair in the bracket fires nothing; the thumb's own shot finds the bracket all the same.
  let s = atTheGate();
  let speaker = s.part('gate').speaker;
  s.put(-6, -229);
  s.ctx.settings.autoFire = false;
  lay(s, -16, 12);
  calm(s, 60);
  assert.deepEqual([shotsOf(s), speaker.health], [0, 60], 'auto-fire off');
  assert.equal(press(s), 1);
  assert.equal(speaker.health, 60 - Math.max(LEAST, CONFIG.weapons.pistol.damage), 'the fire button\'s shot found it');

  // The loudspeaker out: its place takes no shot and holds no trigger.
  s.ctx.settings.autoFire = true;
  s.ctx.barrels.damage(speaker, 500);
  assert.deepEqual([speaker.alive, s.part('gate').wide, s.campaign.snapshot().gate.speaker.wide], [false, false, false]);
  let before = shotsOf(s);
  lay(s, 0, 0);
  calm(s, 60);
  assert.equal(shotsOf(s), before, 'out: not a shot');
  let line = lineOfFire(s);
  assert.deepEqual([s.ctx.barrels.raycast(line.origin, line.dir, 100), s.part('gate').sight(line.origin, line.dir)], [null, -1]);

  // Before the hold: the gate not started, the loudspeaker is its box, as on a mouse page.
  s = atTheGate({}, false);
  speaker = s.part('gate').speaker;
  s.put(-6, -229);
  lay(s, -16, 12);
  assert.deepEqual([s.campaign.snapshot().gate.state, s.part('gate').wide, s.campaign.snapshot().gate.speaker.wide], ['idle', false, false]);
  calm(s, 60);
  assert.equal(shotsOf(s), 0, 'before the hold: not a shot');
  line = lineOfFire(s);
  assert.equal(s.ctx.barrels.raycast(line.origin, line.dir, 100), null, 'a shot beside the box finds nothing');
  assert.equal(s.part('gate').sight(line.origin, line.dir), -1);
  // On the box itself a shot takes what the gun gives, however little, and three weak ones do not put it out.
  lay(s, 0, 0);
  line = lineOfFire(s);
  const onBox = s.ctx.barrels.raycast(line.origin, line.dir, 100);
  assert.equal(onBox && onBox.barrel, speaker);
  for (let i = 0; i < 3; i++) { s.ctx.barrels.damage(speaker, 1); s.events.emit('weapon:fire', { weaponId: 'pistol', hitZombie: false }); }
  assert.equal(speaker.health, 57, 'no least outside the hold');
  assert.equal(shotsOf(s), 3, 'the three the test sent, and none of the gun\'s own');

  // After the hold: the gate held to its end, the loudspeaker still playing.
  s = atTheGate();
  speaker = s.part('gate').speaker;
  s.put(0, -224);
  s.ctx.settings.autoFire = false;
  for (let f = 0; f < 70 * 60 && s.campaign.snapshot().gate.hold; f++) calm(s, 1);
  assert.deepEqual([s.campaign.snapshot().gate.hold, speaker.alive, s.part('gate').wide], [false, true, false], 'the hold is over');
  s.ctx.settings.autoFire = true;
  s.put(-6, -229);
  lay(s, -16, 12);
  before = shotsOf(s);
  calm(s, 60);
  assert.equal(shotsOf(s), before, 'after the hold: not a shot');
  line = lineOfFire(s);
  assert.equal(s.ctx.barrels.raycast(line.origin, line.dir, 100), null);

  // A gun that cannot fire. Down, the pistol is the gun; with its magazine empty the held trigger loads it, as it
  // does at an infected, and no shot leaves it meanwhile. A gun that throws a shell is never fired at the bracket.
  s = atTheGate({ god: false });
  speaker = s.part('gate').speaker;
  s.put(0, -224);
  s.fell();
  assert.equal(s.player.downed, true);
  calm(s, 30);
  assert.equal(s.weapons.current.id, 'pistol');
  lay(s, 0, 0);
  s.weapons.current.mag = 0;
  before = shotsOf(s);
  calm(s, 30);
  assert.deepEqual([shotsOf(s) - before, speaker.health], [0, 60], 'down with an empty gun: not a shot');
  // Loaded again it fires, as the page's auto-fire does for whoever is on the ground.
  for (let f = 0; f < 240 && shotsOf(s) === before; f++) calm(s, 1);
  assert.ok(shotsOf(s) > before && speaker.health < 60, 'loaded, the pistol fires from the ground');

  s = atTheGate();
  speaker = s.part('gate').speaker;
  assert.equal(s.weapons.unlock('launcher'), true);
  s.put(-6, -229);
  calm(s, 40);
  lay(s, 0, 0);
  calm(s, 60);
  assert.deepEqual([shotsOf(s), speaker.health], [0, 60], 'a shell is not thrown at it');

  // A wave run: the input layer was told to ask nothing when the run was left, and a page that never played
  // the journey was never told anything.
  const told = [];
  const real = s.input.autoFireAt;
  s.input.autoFireAt = (find) => { told.push(find); real(find); };
  s.toWave();
  assert.deepEqual(told, [null], 'leaving the run takes the question away');
  s.start();
  assert.equal(typeof told[1], 'function', 'a run hands it over again');
  s.toWave();
  assert.deepEqual(told.slice(2), [null]);
  const fresh = stage();
  const heardOf = [];
  const realFresh = fresh.input.autoFireAt;
  fresh.input.autoFireAt = (find) => { heardOf.push(find); realFresh(find); };
  fresh.toWave();
  fresh.run(0.5);
  assert.deepEqual(heardOf, [], 'a page that plays waves and never the journey: the layer is told nothing');
});

test('E-7: the phone player turns to the bracket only when the line about the loudspeaker has been shown and nothing awake is within its fighting distance', () => {
  const s = atTheGate();
  const gate = s.part('gate');
  s.put(0, -224);
  calm(s, 2);
  // The habit by itself, with a body that only says what was asked of it.
  const asked = [];
  const me = {
    kind: 'thumbs', time: 0, awake: [], eye: s.player.getEyePosition(new THREE.Vector3()),
    rand: () => 0.5, aimError: (own) => own,
    turn: (yaw, pitch, dt, mark) => { asked.push(['turn', mark]); return 0; },
    onMark: () => false, pull: () => false,
  };
  const habit = createSpeaker(s.ctx, me);
  const coach = s.part('coach');
  const snapshot = coach.snapshot;
  let taught = [];
  coach.snapshot = () => ({ ...snapshot(), taught });
  const steps = (seconds) => { let took = 0; for (let i = Math.round(seconds / STEP); i > 0; i--) { me.time += STEP; if (habit.step(STEP)) took += 1; } return took; };
  try {
    habit.reset();
    me.time = 5;                                   // well into the run
    assert.equal(steps(3), 0, 'not told: it leaves the loudspeaker alone');
    taught = ['speaker'];
    assert.equal(steps(0.5), 0, 'just told: it reads first');
    assert.equal(steps(0.9), 0);
    assert.ok(steps(1) > 0, 'a second and a half after the line came up it turns to it');
    assert.deepEqual(asked[0], ['turn', gate.speaker]);
    // Something awake within the fighting distance: the fight comes first. Beyond it: the loudspeaker.
    me.awake = [{ d: ENGAGE_RANGE - 0.5 }];
    assert.equal(steps(0.5), 0);
    me.awake = [{ d: ENGAGE_RANGE + 0.5 }];
    assert.equal(steps(0.5), 30);
    me.awake = [];
    // An empty magazine, the ground, a wall between: not now.
    const slot = s.weapons.current;
    const mag = slot.mag;
    slot.mag = 0;
    assert.equal(steps(0.2), 0);
    slot.mag = mag;
    s.player.downed = true;
    assert.equal(steps(0.2), 0, 'on the ground');
    s.player.downed = false;
    me.eye = new THREE.Vector3(-25, 1.66, -202);
    assert.equal(steps(0.2), 0, 'behind the yard\'s wall');
    me.eye = s.player.getEyePosition(new THREE.Vector3());
    assert.equal(steps(0.2), 12);
    // The loudspeaker out, or no hold: nothing.
    s.ctx.barrels.damage(gate.speaker, 500);
    assert.equal(steps(0.2), 0, 'out');
    // A save that knew the line when the run began: no reading time.
    gate.speaker.reset();
    habit.reset();
    me.time = 0;
    assert.ok(steps(0.1) > 0, 'known from the save: from the first step');
    // The other bots' habit is the switch, 0 as shipped: they never turn to it.
    assert.equal(CONFIG.campaign.bot.speaker, 0);
    me.kind = 'shooter';
    assert.equal(steps(1), 0);
  } finally { coach.snapshot = snapshot; }
});

test('E-7: the phone player in the hold: told, it drags the crosshair into the bracket and auto-fire shoots the loudspeaker out, no thumb on the fire button and no limit broken', () => {
  const s = atTheGate({ seed: 4 });
  const gate = s.part('gate');
  const speaker = gate.speaker;
  s.put(0, -224);
  // The line has been said before this run (the save's): the bot knows it from its first step.
  const coach = s.part('coach');
  const snapshot = coach.snapshot;
  coach.snapshot = () => { const snap = snapshot(); return { ...snap, taught: [...new Set([...snap.taught, 'speaker'])] }; };
  try {
    const from = s.heard.length;
    const touchesFrom = s.touches.length;
    const habits = new Set();
    let frames = 0;
    for (; frames < 20 * 60 && speaker.alive; frames++) {
      s.play('thumbs', STEP);
      habits.add(s.campaign.botStats.habit);
      for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
    }
    assert.equal(speaker.alive, false, `the loudspeaker is out after ${(frames * STEP).toFixed(1)} s; habits ${[...habits].join(', ')}`);
    assert.ok(habits.has('speaker'));
    const taken = takenByShot(s, from).filter((n) => n > 0);
    assert.ok(taken.length <= 3, `${taken.length} shots found it: ${taken}`);
    assert.deepEqual(s.of('campaign:speaker').pop().state, 'out');
    const mine = s.touches.slice(touchesFrom);
    assert.equal(mine.filter((e) => e[1] === 'touchstart' && e[2] === 'fire').length, 0, 'the thumb never went to the fire button');
    assert.ok(mine.filter((e) => e[1] === 'touchstart' && e[2] === 'look').length >= 1, 'it dragged the view');
    assert.equal(s.wrote, 0, 'it wrote nothing into the input and turned no view itself');
    assert.deepEqual(checkTouches(s.touches, STEP).breaches, []);
    // 15 s came off the gate's time.
    assert.equal(s.campaign.snapshot().gate.saved, GATE.speaker.saves);
  } finally { coach.snapshot = snapshot; }

  // With auto-fire off in the page's settings the thumb does it: it presses the fire button, inside its limits.
  const t = atTheGate({ seed: 4 });
  t.ctx.settings.autoFire = false;
  t.put(0, -224);
  const coachT = t.part('coach');
  const snapT = coachT.snapshot;
  coachT.snapshot = () => { const snap = snapT(); return { ...snap, taught: [...new Set([...snap.taught, 'speaker'])] }; };
  try {
    for (let f = 0; f < 20 * 60 && t.part('gate').speaker.alive; f++) {
      t.play('thumbs', STEP);
      for (const z of [...t.ctx.zombies.list]) t.ctx.zombies.remove(z);
    }
    assert.equal(t.part('gate').speaker.alive, false, 'auto-fire off: the thumb shot it out');
    assert.ok(firePresses(t) >= 1 && firePresses(t) <= 3, `${firePresses(t)} presses of the fire button`);
    assert.deepEqual(checkTouches(t.touches, STEP).breaches, []);
  } finally { coachT.snapshot = snapT; }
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

test('B-24: a bot that is down makes for no chain and no control box, and never holds the use control', () => alone(() => {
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
}));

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
  // The gate was started with USE held at the control box, somebody put at the wheel of the bus and its door gone in by
  // with USE too; the shutters by standing still at their chains.
  // (The fuse box of a street whose lamps are out is on nobody's way, and is worked by standing still too.)
  const rings = s.of('campaign:ring').filter((e) => e.state === 'done');
  assert.deepEqual(rings.filter((e) => e.kind !== 'fuse').map((e) => [e.id, e.by]), [['shutterA', 'still'], ['gate', 'use'], ['shutterB', 'still'], ['shutterC', 'still'], ['bus', 'use'], ['bus', 'use']]);
  assert.ok(rings.every((e) => e.kind !== 'fuse' || e.by === 'still'));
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

test('thumbs: hurt and carrying a box it holds MED for three seconds, standing and on the ground', () => alone(() => {
  const s = stage({ seed: 2 });
  s.start();
  s.run(0.2);
  s.part('survivor').takeBox();
  s.player.damage(70, null, 'acid');
  s.play('thumbs', R.box.time + 1.5);
  // The box it carried is used; the room's own box, on its table, may be in the pouch by now (the first
  // view looks at the tables, and the first objective tells of what lies there).
  const used = s.of('campaign:heal').filter((e) => e.phase === 'done');
  assert.deepEqual([used.length, used[0] && used[0].stood, s.player.health], [1, false, 90], 'the box was used standing');
  assert.equal(s.part('survivor').boxes, s.of('campaign:take').filter((e) => e.kind === 'box').length, 'and none is left of it');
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
}));

// ---- the phone player between two tries (owner's decision D-22) -------------------------------------------

test('thumbs: a new run keeps when the thumbs lifted: no drag sooner than the rest after the one a start cut off, no button sooner than the way to it', () => {
  const s = stage({ god: true });
  s.start();
  s.run(0.2);
  for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
  const me = { rand: mulberry32(5), stats: {}, awake: [], asleep: [] };
  const body = createThumbs(s.ctx, me);
  const sleeper = s.ctx.zombies.spawn('walker', s.player.pos.x + 3, s.player.pos.z, null, { rise: false, dormant: true });
  const step = (wish) => {
    PAGE.clock += STEP * 1000;
    s.input.update(STEP);
    body.begin(STEP);
    wish();
    body.end(STEP);
    s.input.endFrame();
  };
  // The view is wanted far round: drag after drag. A new run begins in the middle of one.
  const round = () => body.turn(s.player.yaw + 2.5, 0, STEP, null);
  const lastLook = () => (s.touches.filter((e) => e[2] === 'look').at(-1) || [])[1];
  /** Steps until a drag is a few frames under way. */
  const intoDrag = () => {
    for (let i = 0; i < 60 && lastLook() !== 'touchstart'; i++) step(round);
    for (let i = 0; i < 4; i++) step(round);
    assert.equal(lastLook(), 'touchmove', 'a drag is under way');
  };
  for (let i = 0; i < 20; i++) step(round);
  intoDrag();
  body.reset();
  const cut = s.touches.at(-1);
  assert.deepEqual([cut[1], cut[2]], ['touchend', 'look'], 'the new run lifted the thumb');
  for (let i = 0; i < 30; i++) step(round);
  const next = s.touches.find((e) => e[0] > cut[0] && e[1] === 'touchstart' && e[2] === 'look');
  assert.ok(next[0] - cut[0] >= LIMITS.DRAG_REST - 1e-3, `the next drag began ${(next[0] - cut[0]).toFixed(3)} s after the start cut one off`);
  assert.ok(next[0] - cut[0] < LIMITS.DRAG_REST + 3 * STEP, 'and no later than the rest asks');
  // A new run in the middle of a drag, and the next thing wanted is the fire button: the way to it takes its time.
  intoDrag();
  body.reset();
  const cut2 = s.touches.at(-1);
  assert.deepEqual([cut2[1], cut2[2]], ['touchend', 'look']);
  for (let i = 0; i < 30; i++) step(() => body.pull(sleeper));
  const press = s.touches.find((e) => e[0] > cut2[0] && e[1] === 'touchstart');
  assert.equal(press[2], 'fire');
  assert.ok(press[0] - cut2[0] >= LIMITS.TRAVEL - 1e-3, `the press came ${(press[0] - cut2[0]).toFixed(3)} s after the thumb left the view`);
  // Two presses with a new run between them are still a quarter of a second apart.
  body.reset();
  for (let i = 0; i < 30; i++) step(() => body.pull(sleeper));
  body.idle();
  const read = checkTouches(s.touches, STEP);
  assert.deepEqual(read.breaches, [], 'over three starts, every touch is within a thumb\'s limits');
  assert.ok(read.shortestRest >= LIMITS.DRAG_REST - 1e-3 && read.shortestTravel >= LIMITS.TRAVEL - 1e-3 && read.mostPresses <= LIMITS.PRESSES, JSON.stringify(read));
  // The first run of a page has nothing before it: its first drag comes at once.
  const fresh = createThumbs(s.ctx, { rand: mulberry32(5), stats: {}, awake: [], asleep: [] });
  fresh.reset();
  const from = s.touches.length;
  PAGE.clock += 1000;
  s.input.update(STEP); fresh.begin(STEP); fresh.turn(s.player.yaw + 2.5, 0, STEP, null); fresh.end(STEP); s.input.endFrame();
  assert.deepEqual(s.touches.slice(from).map((e) => [e[1], e[2]]), [['touchstart', 'look']]);
  fresh.idle();
});

/** The failed screen as the page has it: #hud-root with the buttons of every screen, of which the failed one lays out two. */
function failedScreen(s) {
  const root = new Element('div');
  root.id = 'hud-root';
  root.dataset.screen = 'play';
  const button = (id, place) => {
    const el = root.appendChild(new Element('button'));
    el.id = id;
    el.place = place;
    el.appendChild(new Element('span'));
    return el;
  };
  const other = button('btn-start', null);            // a button of another screen: in the page, not laid out
  const retry = button('btn-retry', [322, 250, 200, 48]);
  const quit = button('btn-quit', [322, 310, 200, 48]);
  const record = [];
  for (const type of ['touchstart', 'touchmove', 'touchend']) {
    root.addEventListener(type, (e) => {
      for (const t of e.changedTouches) record.push([+(e.timeStamp / 1000).toFixed(4), type, t.target.closest('button') ? t.target.closest('button').id : 'screen', t.identifier, t.clientX, t.clientY, t.target]);
    });
  }
  const clicks = [];
  retry.addEventListener('click', () => { clicks.push([PAGE.clock / 1000, 'btn-retry']); root.dataset.screen = 'play'; s.start({ resume: true }); });
  quit.addEventListener('click', () => { clicks.push([PAGE.clock / 1000, 'btn-quit']); });
  PAGE.screens = root;
  return { root, other, retry, quit, record, clicks, up() { root.dataset.screen = 'chapterend'; root.dataset.end = 'failed'; } };
}

/** The page's timers on the test's clock, for as long as `fn` runs: a timer fires in the frame its time has come. */
function withTimers(fn) {
  const real = [globalThis.setTimeout, globalThis.clearTimeout];
  const timers = new Map();
  let next = 1;
  globalThis.setTimeout = (f, ms) => { const id = next++; timers.set(id, { at: PAGE.clock + ms, f }); return id; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  const fire = () => {
    for (const [id, t] of [...timers]) if (t.at <= PAGE.clock + 1e-6 && timers.delete(id)) t.f();
  };
  try { return fn(fire, timers); } finally { [globalThis.setTimeout, globalThis.clearTimeout] = real; }
}

test('thumbs: a try that failed is taken up again with a thumb: two seconds on the failed screen, then a tap on its first button, and the new try keeps the thumb\'s limits', () => {
  withTimers((fire, timers) => {
    const s = stage({ seed: 2, god: true });
    const screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('thumbs', 6);
    assert.ok(s.touches.length > 10, 'the phone player played');
    // The try fails, as main.js ends one: the campaign's end, the screen, the event.
    s.campaign.fail();
    assert.equal(s.ctx.state.mode, 'chapterend');
    screen.up();
    const failedAt = PAGE.clock / 1000;
    s.events.emit('campaign:end', s.ended[0]);
    assert.ok(s.ended[0].failed);
    // Both thumbs came off the glass when it failed, and nothing is on the screen yet.
    const downAfter = (list, t) => list.filter((e) => e[0] >= t && e[1] === 'touchstart');
    assert.deepEqual(downAfter(s.touches, failedAt), []);
    const idle = (seconds) => { for (let i = Math.round(seconds / STEP); i > 0; i--) { s.frame(); fire(); } };
    idle(1.95);
    assert.deepEqual(screen.record, [], 'nothing is pressed before two seconds are up');
    idle(0.2);
    // One tap: down on what lies at the first laid-out button's middle, up 0.08 s later, then the click.
    assert.deepEqual(screen.record.map((e) => [e[1], e[2], e[3]]), [['touchstart', 'btn-retry', 1], ['touchend', 'btn-retry', 1]]);
    const [pressed, lifted] = screen.record;
    assert.ok(Math.abs(pressed[0] - failedAt - 2) <= 2 * STEP, `pressed ${(pressed[0] - failedAt).toFixed(3)} s after the try failed`);
    assert.ok(Math.abs(lifted[0] - pressed[0] - 0.08) <= 2 * STEP, `the thumb was on it ${(lifted[0] - pressed[0]).toFixed(3)} s`);
    assert.deepEqual([pressed[4], pressed[5]], [422, 274], 'the middle of the button');
    assert.equal(pressed[6], screen.retry.children[0], 'the touch went to the element a finger meets there, a part of the button');
    assert.deepEqual(screen.clicks.map((c) => c[1]), ['btn-retry']);
    assert.ok(Math.abs(screen.clicks[0][0] - lifted[0]) < 1e-3, 'the click comes with the lift');
    assert.equal(timers.size, 0);
    // The click started the next try, and the phone player plays on.
    assert.equal(s.ctx.state.mode, 'playing');
    assert.equal(s.campaign.snapshot().state, 'playing');
    s.play('thumbs', 6);
    const after = downAfter(s.touches, lifted[0]);
    assert.ok(after.length > 3, 'it plays the new try');
    const firstRight = after.find((e) => e[3] === 1);
    assert.ok(firstRight[0] - lifted[0] >= LIMITS.TRAVEL - 1e-3, `the right thumb was on "${firstRight[2]}" ${(firstRight[0] - lifted[0]).toFixed(3)} s after it left the screen's button`);
    // Every touch of both tries and the press between them, in the order they came, within a thumb's limits.
    const all = [...s.touches, ...screen.record.map((e) => e.slice(0, 6))].sort((a, b) => a[0] - b[0]);
    const read = checkTouches(all, STEP);
    assert.deepEqual(read.breaches, []);
    assert.equal(s.campaign.botStats.thumbs.missed, 0);
  });
});

test('thumbs: no press on the failed screen when nobody plays any more, when another bot played, or when something lies over the button', () => {
  withTimers((fire, timers) => {
    const fail = (s, screen) => { s.campaign.fail(); screen.up(); s.events.emit('campaign:end', s.ended.at(-1)); };
    const idle = (s, seconds) => { for (let i = Math.round(seconds / STEP); i > 0; i--) { s.frame(); fire(); } };
    // The bot is switched off while the screen stands: the timer runs out and nothing is pressed.
    let s = stage({ seed: 2, god: true });
    let screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('thumbs', 2);
    fail(s, screen);
    assert.equal(timers.size, 1, 'the press is on its way');
    idle(s, 1);
    s.ctx.debug.bot = false;
    idle(s, 3);
    assert.deepEqual([screen.record, screen.clicks], [[], []]);
    // Switched off before the try failed: no timer at all.
    s = stage({ seed: 2, god: true });
    screen = failedScreen(s);
    s.start();
    s.play('thumbs', 2);
    fail(s, screen);
    assert.equal(timers.size, 0);
    // The mouse player has no thumb for a screen.
    s = stage({ seed: 2, god: true });
    screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('shooter', 2);
    fail(s, screen);
    assert.equal(timers.size, 0);
    // A finished chapter is nothing to retry.
    s = stage({ seed: 2, god: true });
    screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('thumbs', 2);
    s.campaign.finish();
    screen.root.dataset.screen = 'chapterend'; screen.root.dataset.end = 'done';
    s.events.emit('campaign:end', s.ended.at(-1));
    idle(s, 3);
    assert.deepEqual([screen.record, screen.clicks, timers.size], [[], [], 0]);
    // Something lies over the button (a sheet, a notice): the thumb finds no button there, says so, and presses nothing.
    s = stage({ seed: 2, god: true });
    screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('thumbs', 2);
    fail(s, screen);
    screen.root.cover = new Element('div');
    idle(s, 3);
    assert.deepEqual([screen.record, screen.clicks], [[], []]);
    assert.equal(s.campaign.botStats.thumbs.missed, 1);
    // A new run started some other way while the press was on its way: the press is forgotten.
    s = stage({ seed: 2, god: true });
    screen = failedScreen(s);
    s.ctx.debug.bot = true;
    s.start();
    s.play('thumbs', 2);
    fail(s, screen);
    idle(s, 1);
    screen.root.dataset.screen = 'play';
    s.start();
    assert.equal(timers.size, 0);
    s.play('thumbs', 3);
    assert.deepEqual([screen.record, screen.clicks], [[], []]);
  });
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
