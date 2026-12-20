// Scene tests of the touch controls' scope button and of touch auto-fire, run in Node: the game's own input layer
// (src/input.js) builds its controls in a small stand-in for the page, and touch events are handed to the
// layer's own listeners; the real weapon system (src/weapons.js) reads the input's state, and zombies stand where a
// test puts them and are found by the game's own ray cast (src/zombies.js). Frames run in main.js's order: input,
// then weapons. What it pins: the button is there only with a gun that has a scope (VIEW_TUNE scope); a tap raises
// the scope and the next lowers it, the button showing which (in either language, also after a change of language);
// a switch (also to another gun with a scope), a reload, death and a pause (or the end of the run) lower it and it
// stays down; so does a push of the stick into a run (forward, to its end), but not one sideways or back, and a tap
// while running raises it again, the stick then showing no run; it never stays up over a gun without a scope; while
// it is up a finger's drag turns the view less, on
// both axes, by adsLookScale; touch auto-fire shoots the sniper rifle from the hip only out to its hip reach and
// through the raised scope farther; every other gun fires as it did. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { adsLookScale } from '../src/mathutil.js';

// ---- a stand-in page: just what the input layer and the view-models touch -------------------------------------
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
const VIEW = { width: 844, height: 390 };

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
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((c) => c !== this); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  addEventListener(type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); }
  getBoundingClientRect() { return { left: 0, top: 0, width: VIEW.width, height: VIEW.height, right: VIEW.width, bottom: VIEW.height }; }
  *all() { for (const c of this.children) { yield c; yield* c.all(); } }
  querySelectorAll(selector) {
    const key = { '[data-i18n]': 'i18n', '[data-i18n-label]': 'i18nLabel' }[selector];
    if (key) return [...this.all()].filter((el) => el.dataset[key] !== undefined);
    if (selector === 'span') return [...this.all()].filter((el) => el.tagName === 'SPAN');
    throw new Error(`stand-in page: no selector ${selector}`);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) {
    if (selector !== '[data-tc]') throw new Error(`stand-in page: no selector ${selector}`);
    for (let el = this; el; el = el.parentElement) if (el.dataset.tc !== undefined) return el;
    return null;
  }
  contains(other) { for (let el = other; el; el = el.parentElement) if (el === this) return true; return false; }
}

const touchRoot = new Element('div');
globalThis.window = { addEventListener() {}, innerWidth: VIEW.width, innerHeight: VIEW.height, location: { search: '' } };
globalThis.document = {
  head: new Element('head'), body: new Element('body'), hidden: false, documentElement: { dataset: {} },
  addEventListener() {},
  getElementById: (id) => (id === 'touch-root' ? touchRoot : null),
  createElement: (tag) => (tag === 'canvas' ? { width: 0, height: 0, style: {}, getContext: () => paint } : new Element(tag)),
};
const { createInput } = await import('../src/input.js');
const { createWeapons, VIEW_TUNE } = await import('../src/weapons.js');
const { createZombies } = await import('../src/zombies.js');
const { t, getLanguage, setLanguage, LANGUAGES } = await import('../src/i18n.js');

const EYE = 1.0;          // the stand-in player's eye height: level rays meet a body, not a head
const STEP = 1 / 60;
const W = CONFIG.weapons;
const ORDER = CONFIG.weaponOrder;
const SCOPED = ORDER.filter((id) => VIEW_TUNE[id] && VIEW_TUNE[id].scope > 0);
const SNIPER = 'sniper';

/**
 * A touch game in a stand-in: input and weapons as main.js wires them, the player at the origin looking down −z.
 * `shots` counts weapon:fire events by gun.
 */
function scene() {
  touchRoot.children = [];
  const events = createEvents();
  const zombieSystem = createZombies({ config: CONFIG, events, scene: new THREE.Scene(), rng: () => 0.5, quality: CONFIG.quality.low });
  const shots = {};
  events.on('weapon:fire', (e) => { shots[e.weaponId] = (shots[e.weaponId] || 0) + 1; });
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    canvas: null, isTouch: true, state: { mode: 'playing', dying: false },
    settings: { sensitivity: 1, invertY: false, autoFire: true },
    rng: () => 0,
    world: { colliders: [], bounds: null, raycast: () => null },
    player: {
      alive: true, onGround: true, moveAmount: 0, sprinting: false, pos: new THREE.Vector3(), pitch: 0,
      getEyePosition: (v) => v.set(0, EYE, 0),
      getAimDirection: (v) => v.set(0, 0, -1),
      addViewKick() {},
    },
    zombies: {
      list: zombieSystem.list,
      raycast: zombieSystem.raycast,
      damage() {},
      getHeadPosition: zombieSystem.getHeadPosition,
    },
    barrels: { raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode() {},
  };
  const input = createInput(ctx);
  ctx.input = input;
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  input.setEnabled(true);
  const layer = touchRoot.children[0];
  const button = (role) => layer.children.find((el) => el.dataset.tc === role);
  let touchId = 0;
  let clock = 0;

  /** One frame as main.js runs it while playing. */
  function frame() {
    clock += STEP * 1000;
    input.update(STEP);
    weapons.update(STEP);
    input.endFrame();
  }
  function run(seconds) { for (let i = Math.round(seconds / STEP); i > 0; i--) frame(); }
  function send(type, touches) { for (const fn of layer.listeners[type]) fn({ cancelable: false, changedTouches: touches, timeStamp: clock }); }

  /** A finger comes down on the control of `role` and lifts again; the game then runs a frame. */
  function tap(role) {
    const finger = { identifier: ++touchId, target: button(role), clientX: 0, clientY: 0 };
    send('touchstart', [finger]);
    send('touchend', [finger]);
    frame();
  }

  /** A thumb comes down on the move zone and pushes the stick `dx`, `dy` px (up the screen is −y); returns its lift. */
  function stick(dx, dy) {
    const finger = { identifier: ++touchId, target: button('move'), clientX: 150, clientY: 300 };
    send('touchstart', [finger]);
    send('touchmove', [{ ...finger, clientX: 150 + dx, clientY: 300 + dy }]);
    return () => send('touchend', [finger]);
  }

  /** A slow drag in the look zone, `dx` and `dy` px; returns the look the next frame hands the player. */
  function drag(dx, dy) {
    const finger = { identifier: ++touchId, target: button('look'), clientX: 600, clientY: 200 };
    send('touchstart', [finger]);
    clock += 100;      // a tenth of a second: a slow drag, which turns the view 1:1
    send('touchmove', [{ ...finger, clientX: 600 + dx, clientY: 200 + dy }]);
    send('touchend', [finger]);
    input.update(STEP);
    const look = { x: input.state.lookX, y: input.state.lookY };
    weapons.update(STEP);
    input.endFrame();
    return look;
  }

  /** Take up gun `id`, raised and ready: a gun found now comes up by itself, one owned already by the weapon button. */
  function take(id) {
    weapons.unlock(id);
    for (let i = 0; i < ORDER.length && weapons.current.id !== id; i++) tap('swap');
    run(CONFIG.switchTime + 0.2);
    assert.equal(weapons.current.id, id);
  }

  /** A zombie of `type` standing `dist` metres ahead, with just what the ray cast and the aim help read. */
  function zombie(type, dist) {
    const def = CONFIG.zombies[type];
    const z = {
      type, def, alive: true, state: 'walking', pos: new THREE.Vector3(0, 0, -dist), radius: def.radius, height: def.height,
      boundR: def.height * 0.62 + def.radius, bodyTop: def.height - 2 * def.headRadius,
      headX: 0, headY: def.height - def.headRadius, headZ: -dist,
    };
    zombieSystem.list.push(z);
    return z;
  }
  function clearZombies() { zombieSystem.list.length = 0; }

  const scopeButton = button('scope');
  const lit = () => scopeButton.classList.contains('is-on');
  const words = () => scopeButton.querySelector('span').textContent;
  const stickEl = layer.children.find((el) => el.classList.contains('tc-stick'));
  const runLook = () => stickEl.classList.contains('is-sprint');
  return { ctx, events, input, weapons, shots, frame, run, tap, stick, drag, take, zombie, clearZombies, scopeButton, lit, words, runLook };
}

/** Raise the scope with the button and let it come all the way up. */
function raise(s) {
  s.tap('scope');
  s.run(0.5);
  assert.equal(s.input.state.ads, true, 'a tap raises the scope');
  assert.equal(s.weapons.adsAmount, 1);
  assert.equal(s.weapons.scoped, true, 'the view is through the scope');
}

// ---- the button ------------------------------------------------------------------------------------------------

test('touch scope: the button is there only while a gun with a scope is in hand', () => {
  assert.ok(SCOPED.length > 0, 'some gun has a scope');
  const s = scene();
  for (const id of ORDER) {
    s.take(id);
    s.frame();
    assert.equal(s.scopeButton.hidden, !SCOPED.includes(id), `${id}: ${SCOPED.includes(id) ? 'shown' : 'hidden'}`);
    assert.equal(s.weapons.hasScope(), SCOPED.includes(id));
  }
  assert.equal(s.scopeButton.getAttribute('aria-label'), t('game.touch.scopeName'));
  assert.equal(s.words(), t('game.touch.scope'));
});

test('touch scope: a tap raises the scope, lights the button and turns its words; the next tap lowers it', () => {
  const s = scene();
  s.take(SNIPER);
  assert.equal(s.input.state.ads, false);
  raise(s);
  assert.ok(s.lit(), 'lit while up');
  assert.equal(s.words(), t('game.touch.unscope'));
  assert.equal(s.scopeButton.getAttribute('aria-label'), t('game.touch.unscopeName'));
  s.tap('scope');
  s.run(0.5);
  assert.equal(s.input.state.ads, false, 'the second tap lowers it');
  assert.equal(s.weapons.adsAmount, 0);
  assert.equal(s.weapons.scoped, false);
  assert.ok(!s.lit());
  assert.equal(s.words(), t('game.touch.scope'));
});

test('touch scope: a change of language while the scope is up words the button for lowering it', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  const was = getLanguage();
  const other = LANGUAGES.find((lang) => lang !== was);
  try {
    setLanguage(other, { remember: false });
    assert.equal(s.words(), t('game.touch.unscope'), `${other}: the words to lower it`);
    assert.equal(s.scopeButton.getAttribute('aria-label'), t('game.touch.unscopeName'));
  } finally {
    setLanguage(was, { remember: false });
  }
  s.tap('scope');
  assert.equal(s.words(), t('game.touch.scope'), `${was}: lowered, the words to raise it`);
});

test('touch scope: switching guns lowers it, and it stays down on the way back', () => {
  const s = scene();
  s.weapons.unlock('rifle');
  s.take(SNIPER);
  raise(s);
  s.tap('swap');
  s.run(CONFIG.switchTime + 0.2);
  assert.notEqual(s.weapons.current.id, SNIPER);
  assert.equal(s.input.state.ads, false, 'lowered by the switch');
  assert.ok(s.scopeButton.hidden, 'and the button gone with the gun');
  s.take(SNIPER);
  s.run(0.3);
  assert.equal(s.input.state.ads, false, 'not raised again by itself');
  assert.equal(s.weapons.adsAmount, 0);
  assert.ok(!s.scopeButton.hidden && !s.lit());
});

test('touch scope: a switch lowers it also between two guns that both have a scope', () => {
  // Only one gun has a scope today, and the scope never stays up over a gun without one: the switch itself must
  // lower it for the day a second gun gets a scope. The pistol is given the sniper rifle's for this test.
  const saved = VIEW_TUNE.pistol.scope;
  VIEW_TUNE.pistol.scope = VIEW_TUNE[SNIPER].scope;
  try {
    const s = scene();
    s.take(SNIPER);
    raise(s);
    s.tap('swap');
    s.run(CONFIG.switchTime + 0.2);
    assert.equal(s.weapons.current.id, 'pistol');
    assert.ok(s.weapons.hasScope(), 'the gun now in hand has a scope too');
    assert.ok(!s.scopeButton.hidden, 'so the button stays');
    assert.equal(s.input.state.ads, false, 'but the switch lowered the scope');
    assert.ok(!s.lit());
  } finally {
    VIEW_TUNE.pistol.scope = saved;
  }
});

test('touch scope: a reload lowers it, and it stays down when the reload is done', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  s.weapons.current.mag = 1;
  s.tap('reload');
  s.run(0.1);
  assert.equal(s.weapons.current.reloading, true, 'the reload started');
  assert.equal(s.input.state.ads, false, 'lowered by the reload');
  assert.ok(!s.lit());
  s.run(W.sniper.reloadTime + 0.3);
  assert.equal(s.weapons.current.reloading, false);
  assert.equal(s.weapons.current.mag, W.sniper.magSize);
  assert.equal(s.input.state.ads, false, 'not raised again after the reload');
  assert.equal(s.weapons.adsAmount, 0);
});

test('touch scope: death lowers it, and a dead player raises nothing', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  s.ctx.player.alive = false;
  s.events.emit('player:died', {});
  s.frame();
  assert.equal(s.input.state.ads, false, 'lowered at death');
  s.tap('scope');
  assert.equal(s.input.state.ads, false, 'a tap while dead does nothing');
});

test('touch scope: pausing (or the end of the run) lowers it; play goes on with it down', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  s.input.setEnabled(false);        // main.js on pause, game over and the title alike
  s.input.setEnabled(true);
  s.run(0.5);
  assert.equal(s.input.state.ads, false);
  assert.equal(s.weapons.adsAmount, 0);
  assert.ok(!s.lit());
});

test('touch scope: pushing the stick into a run lowers it, and the player is free to run', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  const lift = s.stick(0, -80);      // up the screen, past the end of the stick's travel: forward, at a run
  s.frame();
  assert.equal(s.input.state.sprint, true, 'the stick asks for a run');
  assert.equal(s.input.state.ads, false, 'and the scope came down for it');
  assert.ok(!s.lit() && s.runLook(), 'the button unlit, the stick in its run look');
  s.run(0.5);
  assert.equal(s.input.state.ads, false, 'it stays down while the stick is held there');
  assert.equal(s.weapons.adsAmount, 0);
  lift();
  s.run(0.3);
  assert.equal(s.input.state.ads, false, 'and after the thumb lifts, until the next tap');
});

test('touch scope: a push to the stick\'s end half forward, half sideways also lowers it (the player may run that way)', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  const lift = s.stick(57, -57);     // 45 degrees, forward and right: forward input about 0.7
  s.frame();
  assert.equal(s.input.state.sprint, true, 'the stick asks for a run');
  assert.equal(s.input.state.ads, false, 'and the scope came down for it');
  assert.ok(!s.lit() && s.runLook(), 'the button unlit, the stick in its run look');
  lift();
  s.frame();
});

test('touch scope: a push to the stick\'s end sideways or back leaves it up (there is no run that way)', () => {
  const s = scene();
  s.take(SNIPER);
  raise(s);
  for (const [dx, dy, way] of [[80, 0, 'right'], [-80, 0, 'left'], [0, 80, 'back'], [60, -15, 'right and a little forward']]) {
    const lift = s.stick(dx, dy);
    s.run(0.3);
    assert.equal(s.input.state.ads, true, `pushed ${way}: still up`);
    assert.ok(s.lit(), `pushed ${way}: still lit`);
    assert.ok(!s.runLook(), `pushed ${way}: the stick does not show a run the scope keeps the player from`);
    lift();
    s.frame();
  }
});

test('touch scope: a tap while running raises it, the stick then shows no run, and a new push lowers it', () => {
  const s = scene();
  s.take(SNIPER);
  let lift = s.stick(0, -80);
  s.frame();
  assert.ok(s.input.state.sprint && s.runLook(), 'running from the hip, the stick in its run look');
  s.tap('scope');
  s.run(0.5);
  assert.equal(s.input.state.ads, true, 'the tap raises it with the stick still at its end');
  assert.equal(s.weapons.scoped, true);
  assert.ok(s.lit() && !s.runLook(), 'lit, and the stick no longer shows a run');
  lift();
  s.frame();
  lift = s.stick(0, -80);
  s.frame();
  assert.equal(s.input.state.ads, false, 'a new push into a run lowers it');
  assert.ok(s.runLook());
  lift();
  // With a gun without a scope the stick shows its run as it always did.
  s.weapons.unlock('rifle');
  s.take('rifle');
  lift = s.stick(0, -80);
  s.frame();
  assert.ok(s.runLook(), 'rifle: the run look');
  lift();
});

test('touch scope: it never stays up over a gun without a scope, however that gun came into the hand', () => {
  const s = scene();
  s.weapons.unlock('rifle');
  s.take(SNIPER);
  raise(s);
  // No switch event: the gun in hand is simply another one.
  s.weapons.current = s.weapons.slots[ORDER.indexOf('rifle')];
  s.frame();
  assert.equal(s.input.state.ads, false);
  assert.ok(s.scopeButton.hidden);
});

// ---- the look --------------------------------------------------------------------------------------------------

test('touch scope: with the scope up a finger turns the view less, on both axes, by adsLookScale', () => {
  const s = scene();
  s.take(SNIPER);
  const hip = s.drag(12, 6);
  assert.ok(hip.x > 0 && hip.y > 0, `the drag turns the view: ${hip.x}, ${hip.y}`);
  raise(s);
  const aimed = s.drag(12, 6);
  const k = adsLookScale(W.sniper, CONFIG.player.fov, s.weapons.adsAmount);
  assert.ok(k < 0.5, `a strong scope: ${k}`);
  assert.ok(Math.abs(aimed.x - hip.x * k) < 1e-9, `sideways ${aimed.x} = ${hip.x} × ${k}`);
  assert.ok(Math.abs(aimed.y - hip.y * k) < 1e-9, `up and down ${aimed.y} = ${hip.y} × ${k}`);
});

// ---- touch auto-fire ---------------------------------------------------------------------------------------------

test('touch auto-fire: the sniper rifle fires from the hip only out to its hip reach, through the raised scope farther', () => {
  const reach = W.sniper.hipAutoFireReach;
  assert.ok(reach > 0 && reach < 60, `hip reach ${reach} m`);
  const s = scene();
  s.take(SNIPER);
  s.zombie('walker', reach - 2);
  s.run(1);
  assert.ok((s.shots.sniper || 0) > 0, `fired from the hip at ${reach - 2} m`);
  for (const d of [reach + 1, 30]) {
    s.clearZombies();
    s.zombie('walker', d);
    s.shots.sniper = 0;
    s.run(2);
    assert.equal(s.shots.sniper, 0, `not from the hip at ${d} m`);
  }
  raise(s);
  s.shots.sniper = 0;
  s.run(2);
  assert.ok(s.shots.sniper > 0, 'through the scope at 30 m');
});

test('touch auto-fire: every other gun fires from the hip just beyond the sniper rifle\'s hip reach, as it always did', () => {
  const d = W.sniper.hipAutoFireReach + 1;
  for (const id of ORDER) {
    if (id === SNIPER) continue;
    assert.equal(W[id].hipAutoFireReach, undefined, `${id} has no hip reach`);
    const s = scene();
    s.take(id);
    s.zombie('walker', d);
    s.run(1.5);
    assert.ok((s.shots[id] || 0) > 0, `${id} fires at ${d} m`);
  }
});
