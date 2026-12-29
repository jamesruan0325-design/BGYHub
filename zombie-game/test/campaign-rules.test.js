// The rules of a campaign run (design 6), with the real player, the real guns, the real horde and
// the campaign's own parts, in Node, against a stand-in for window.localStorage. What it pins:
// every number of design section 6 that is wired (the bars 40, 25 and 12 s; 1.5 s for a hit on the
// ground; the crawl; 60 health for 3 s of holding; 25 on standing; regeneration to 25; 35 % of a
// reserve); the pistol alone while down and the held gun back in the hand on standing; what lies
// on the road and when it is taken; a checkpoint written, the "page" thrown away and a new one on
// the same storage resumed with what was stored; failing and finishing; that nothing of it ever
// touches the wave game's record; and that the player is the wave game's again on the way out.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { createZombies } from '../src/zombies.js';
import { createPlayer } from '../src/player.js';
import { mulberry32 } from '../src/mathutil.js';
import { STRINGS } from '../src/lang/campaign.js';

// The arena's kit, the drums and the view-models paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createWeapons } = await import('../src/weapons.js');
const { createCampaign } = await import('../src/campaign/index.js');
const { ITEM_MODELS, modelTriangles } = await import('../src/campaign/items.js');

const STEP = 1 / 60;
const R = CONFIG.campaign.rules;
const D = CONFIG.campaign.director;
// This file is the rules of a survivor alone: every run in it is a run of one (the squad's size
// is read when a run is entered). The rules among four are test/campaign-squadlife.test.js.
CONFIG.campaign.squad.size = 1;

/**
 * A scene of one survivor: runs `scene` with the squad's size at 1 (it is read when a run is
 * entered), whatever the game ships, and puts the number back.
 */
function alone(scene) {
  const S = CONFIG.campaign.squad;
  const size = S.size;
  S.size = 1;
  try { return scene(); } finally { S.size = size; }
}
/**
 * The chapter in its form that ends in the waiting hall (CONFIG.campaign.yard 0): what the previews played.
 * The form the game ships goes on to the bus: test/campaign-yard.test.js, test/campaign-bus.test.js.
 */
function endsInTheHall(scene) {
  const C = CONFIG.campaign;
  const was = C.yard;
  C.yard = 0;
  try { return scene(); } finally { C.yard = was; }
}
const W = CONFIG.weapons;
const KEY = 'zombie-night:campaign';
const BEST = '{"score":4936,"wave":7}';
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];

/** A stand-in for localStorage that records every key it was asked about. */
function storageStandIn(initial = {}) {
  const data = new Map(Object.entries(initial));
  const touched = new Set();
  return {
    data, touched,
    getItem(k) { touched.add(k); return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { touched.add(k); data.set(k, String(v)); },
    removeItem(k) { touched.add(k); data.delete(k); },
  };
}
const stored = (storage) => (storage.data.has(KEY) ? JSON.parse(storage.data.get(KEY)) : null);

/**
 * A page without a page: the real player, guns and horde, the campaign registered, and the game's
 * own order of a step (src/main.js). Every stage made on the same `storage` is a page opened on
 * the same browser. `heard` collects every campaign event.
 * @param {{seed?: number, storage?: object, god?: boolean}} [options]
 */
function stage(options = {}) {
  const storage = options.storage || storageStandIn();
  globalThis.window = { localStorage: storage };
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
  events.emit = (name, payload) => { if (name.startsWith('campaign:') || name === 'player:died' || name === 'player:heal' || name === 'weapon:unlock') heard.push({ name, e: payload }); return emit.call(events, name, payload); };
  const rand = mulberry32(options.seed || 1);
  const input = { state: {
    moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, jumpPressed: false,
    reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0,
  } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    quality: CONFIG.quality.low,
    state: { mode: 'playing' }, debug: { god: !!options.god },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: () => {}, input,
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const player = createPlayer(ctx);
  const bodyDamage = player.damage;          // the body's own, before any mode stands in front of it
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };       // after the guns: they would warm their shaders on it
  const ended = [];
  ctx.endRun = (result) => { ended.push(result); ctx.state.mode = 'chapterend'; };
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  /** A start as src/main.js makes one: the place, every shared system reset, then the campaign's own enter. */
  const start = (payload = {}) => {
    ctx.state.mode = 'playing';
    games.enter('campaign');
    ctx.zombies.reset(); player.reset(); weapons.reset();
    campaign.enter(payload);
  };
  /** The wave game again, as a start of it leaves the campaign. */
  const toWave = () => { games.enter('wave'); ctx.zombies.reset(); player.reset(); weapons.reset(); };
  /** One step in the game's order: the body, the guns, the campaign, the horde. One-frame keys last one frame. */
  const step = (dt = STEP) => {
    if (ctx.state.mode !== 'playing') return;
    player.update(dt); weapons.update(dt); campaign.step(dt); ctx.zombies.update(dt);
    if (ctx.barrels.update) ctx.barrels.update(dt);
    input.state.switchTo = null; input.state.switchDelta = 0; input.state.grenadePressed = false; input.state.reloadPressed = false;
  };
  const run = (seconds, st = {}) => { Object.assign(input.state, st); for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) step(); };
  const of = (name) => heard.filter((h) => h.name === name).map((h) => h.e);
  const part = (name) => campaign.part(name);
  /** Puts the player somewhere else, as a walk there would have. */
  const put = (x, z) => { player.pos.set(x, 0, z); player.vel.set(0, 0, 0); };
  /** The bot plays for `seconds`: its frame before the step, as src/main.js has it. */
  const play = (kind, seconds) => {
    campaign.botKind = kind;
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { campaign.bot(STEP); step(); }
  };
  /** A blow no health survives. */
  const fell = () => player.damage(player.health + 500, null, 'melee');
  return { ctx, events, heard, of, player, weapons, input, games, campaign, part, start, toWave, step, run, put, play, fell, ended, storage, bodyDamage };
}

/** The level's item spots and what a run laid on them, for a walk over one. */
const lyingOf = (s, kind) => s.part('items').lying.filter((t) => t.kind === kind);

/**
 * Stored guns as a start beyond the chapter's start gives them (owner's decision E-4), worked
 * out here from the guns' own numbers: every magazine full, and in reserve what was stored and
 * at least one magazine's worth, never more than the gun holds; an endless reserve is endless.
 */
const loaded = (weapons) => ({
  ...weapons,
  guns: weapons.guns.map((g) => ({
    id: g.id, mag: W[g.id].magSize,
    reserve: g.reserve === null ? null : Math.max(g.reserve, Math.min(W[g.id].reserveMax, R.resumeAmmo.magazines * W[g.id].magSize)),
  })),
});
/** The guns of a stage in the form they are stored in. */
const gunsOf = (s) => JSON.parse(JSON.stringify(s.weapons.snapshot()));

// ---- health ------------------------------------------------------------------------------------------

test('rules: in a run health comes back to 25 and no farther; on the way out the cap is the arena\'s again', () => {
  const s = stage();
  assert.equal(s.player.regenCap, CONFIG.player.regenCap);
  s.start();
  assert.equal(s.player.regenCap, R.regenCap);
  assert.equal(R.regenCap, 25);
  s.player.damage(95, null, 'acid');
  s.run(CONFIG.player.regenDelay + 30);
  assert.equal(s.player.health, 25);
  s.toWave();
  assert.equal(s.player.regenCap, CONFIG.player.regenCap);
});

// ---- down --------------------------------------------------------------------------------------------

test('rules: a blow that would kill stops at 1 health and puts the player down, alive, with 40 s on the bar', () => {
  const s = stage();
  s.start();
  s.run(0.5);
  s.fell();
  assert.deepEqual([s.player.health, s.player.alive, s.player.downed], [1, true, true]);
  const down = s.of('campaign:down');
  assert.equal(down.length, 1);
  assert.deepEqual([down[0].count, down[0].bar, down[0].zone, down[0].state], [1, 40, 'shelterA', 'rest']);
  assert.equal(s.of('player:died').length, 0);
  const snap = s.campaign.snapshot().survivor;
  assert.deepEqual([snap.down, snap.bar, snap.barMax, snap.downs, snap.dead], [true, 40, 40, 1, false]);
  // The bar runs: alive a moment before its end, dead at it, and the chapter has failed.
  s.run(39.9);
  assert.equal(s.player.alive, true);
  assert.ok(Math.abs(s.campaign.snapshot().survivor.bar - 0.1) < 0.02, `bar ${s.campaign.snapshot().survivor.bar}`);
  assert.equal(s.ended.length, 0);
  s.run(0.2);
  assert.equal(s.player.alive, false);
  assert.equal(s.of('campaign:dead').length, 1);
  assert.equal(s.of('player:died').length, 1);
  assert.equal(s.ended.length, 1);
  assert.deepEqual([s.ended[0].failed, s.ended[0].done, s.ended[0].downs, s.ended[0].retries], [true, false, 1, 0]);
  // The result's time is the chapter's clock, and behind the shutter that was never up it has not begun.
  assert.equal(s.ended[0].time, 0, `the result carries the chapter's clock: ${s.ended[0].time}`);
  assert.ok(Math.abs(s.campaign.snapshot().time - 40.6) < 0.1, `the run itself lasted ${s.campaign.snapshot().time} s`);
  assert.equal(s.campaign.snapshot().state, 'failed');
});

test('rules: a hit taken on the ground costs 1.5 s of the bar and does not kill', () => {
  const s = stage();
  s.start();
  s.fell();
  s.run(1);
  const before = s.campaign.snapshot().survivor.bar;
  s.player.damage(30, null, 'melee');
  s.player.damage(30, null, 'acid');
  assert.deepEqual([s.player.health, s.player.alive], [1, true]);
  const after = s.campaign.snapshot().survivor.bar;
  assert.ok(Math.abs(before - after - 2 * R.downHitCost) < 1e-9, `${before} -> ${after}`);
  assert.equal(R.downHitCost, 1.5);
  assert.deepEqual(s.of('campaign:downhit').map((e) => e.cost), [1.5, 1.5]);
  assert.equal(s.of('campaign:down').length, 1, 'down once, however many blows');
});

test('rules: on the ground the body crawls at 0.8 m/s with the eye low, and holds the pistol alone; standing, the held gun is back', () => {
  const s = stage();
  s.start();
  s.weapons.unlock('rifle');
  s.run(CONFIG.switchTime + 0.3);
  assert.equal(s.weapons.current.id, 'rifle');
  const eye = new THREE.Vector3();
  s.player.getEyePosition(eye);
  assert.ok(Math.abs(eye.y - CONFIG.player.eyeHeight) < 1e-9);
  s.part('survivor').takeBox();
  s.fell();
  s.run(1.5, { moveY: 1, sprint: true });
  assert.ok(Math.abs(Math.hypot(s.player.vel.x, s.player.vel.z) - R.crawlSpeed) < 1e-6, `crawling at ${Math.hypot(s.player.vel.x, s.player.vel.z)} m/s`);
  assert.equal(R.crawlSpeed, 0.8);
  s.player.getEyePosition(eye);
  assert.ok(Math.abs(eye.y - R.downEye) < 0.01, `the eye at ${eye.y} m`);
  assert.equal(s.weapons.current.id, 'pistol');
  // No other gun comes out, by key or by wheel.
  s.run(0.5, { moveY: 0, sprint: false, switchTo: CONFIG.weaponOrder.indexOf('rifle') });
  assert.equal(s.weapons.current.id, 'pistol');
  // The pistol fires as ever.
  const mag = s.weapons.current.mag;
  s.run(0.6, { fire: true });
  assert.ok(s.weapons.current.mag < mag, 'the pistol fires from the ground');
  // The own box, held 3 s: on the feet with 25 health, the rifle in the hand, the eye where it was.
  s.run(R.box.time + 0.1, { fire: false, heal: true });
  assert.deepEqual([s.player.downed, s.player.health], [false, R.liftHealth]);
  s.run(1, { heal: false });
  assert.equal(s.weapons.current.id, 'rifle');
  s.player.getEyePosition(eye);
  assert.ok(Math.abs(eye.y - CONFIG.player.eyeHeight) < 0.01, `the eye at ${eye.y} m`);
  // And the body walks again (the shutter is put up: the shop has not a second's run in it).
  s.campaign.setDoor('shutterA', 1);
  s.run(1, { moveY: 1 });
  assert.ok(Math.hypot(s.player.vel.x, s.player.vel.z) > 3);
});

test('rules: alone, the own box stands the player up with 25 health; the bars are 40, 25, then 12 s each time', () => {
  const s = stage();
  s.start();
  const survivor = s.part('survivor');
  const bars = [];
  for (let i = 0; i < 4; i++) {
    assert.equal(survivor.takeBox(), true);
    assert.equal(survivor.takeBox(), false, 'one is carried, no more');
    s.fell();
    bars.push(s.campaign.snapshot().survivor.bar);
    // 2.9 s of holding is not enough.
    s.run(R.box.time - 0.1, { heal: true });
    assert.equal(s.player.downed, true);
    s.run(0.2);
    assert.deepEqual([s.player.downed, s.player.health, survivor.boxes], [false, 25, 0]);
    // (Nothing harms a player who has just stood up: the next blow waits for the grace to end.)
    s.run(R.stand.grace + 0.1, { heal: false });
  }
  assert.deepEqual(bars, [40, 25, 12, 12]);
  assert.deepEqual(R.downBars, [40, 25, 12]);
  assert.equal(R.liftHealth, 25);
  const stand = s.of('campaign:stand');
  assert.equal(stand.length, 4);
  assert.deepEqual([stand[0].health, stand[0].by, stand[0].boxes, stand[0].shoved, stand[0].grace], [25, 'box', 0, 0, R.stand.grace]);
  assert.equal(s.campaign.snapshot().survivor.downs, 4);
  // Without a box nothing stands the player up: the third bar runs out.
  s.fell();
  s.run(11.9, { heal: true });
  assert.equal(s.player.alive, true);
  s.run(0.3);
  assert.equal(s.player.alive, false);
  assert.deepEqual([s.ended[0].failed, s.ended[0].downs], [true, 5]);
});

test('rules: letting go of the heal control on the ground starts the hold again from nothing', () => {
  const s = stage();
  s.start();
  s.part('survivor').takeBox();
  s.fell();
  s.run(2, { heal: true });
  assert.ok(Math.abs(s.campaign.snapshot().survivor.heal - 2 / 3) < 0.02);
  s.run(0.1, { heal: false });
  assert.equal(s.campaign.snapshot().survivor.heal, 0);
  s.run(2.5, { heal: true });
  assert.equal(s.player.downed, true, '2 s and 2.5 s do not add up');
  s.run(0.6);
  assert.equal(s.player.downed, false);
  // The control is still held after the box is used: that says nothing more.
  s.run(1);
  assert.deepEqual(s.of('campaign:heal').map((e) => e.phase), ['start', 'cancel', 'start', 'done']);
  // Let go and pressed again with no box: said once.
  s.run(0.1, { heal: false });
  s.run(1, { heal: true });
  assert.deepEqual(s.of('campaign:heal').map((e) => e.phase), ['start', 'cancel', 'start', 'done', 'refused']);
});

// ---- medicine ----------------------------------------------------------------------------------------

test('rules: the heal control held 3 s gives 60 health; it needs a box and health below the most, and never starts by itself', () => {
  const s = stage();
  s.start();
  const survivor = s.part('survivor');
  // No box: nothing happens, and it is said once for the press.
  s.player.damage(70, null, 'acid');
  s.run(1, { heal: true });
  assert.deepEqual(s.of('campaign:heal'), [{ phase: 'refused', why: 'none' }]);
  s.run(0.2, { heal: false });
  survivor.takeBox();
  // It never starts by itself: a long time hurt with a box, and the box is still there.
  s.run(20);
  assert.deepEqual([survivor.boxes, s.player.health], [1, 30]);
  // 2.9 s: nothing yet. 3 s: 60 health.
  s.run(R.box.time - 0.1, { heal: true });
  assert.deepEqual([survivor.boxes, s.player.health], [1, 30]);
  assert.ok(s.campaign.snapshot().survivor.healing);
  s.run(0.15);
  assert.deepEqual([survivor.boxes, s.player.health], [0, 90]);
  assert.deepEqual([R.box.heal, R.box.time, R.box.carry], [60, 3, 1]);
  const done = s.of('campaign:heal').filter((e) => e.phase === 'done');
  assert.deepEqual([done.length, done[0].healed, done[0].stood, done[0].boxes], [1, 60, false, 0]);
  assert.deepEqual(s.of('player:heal').map((e) => e.amount), [60], 'through the player\'s own heal()');
  s.run(0.2, { heal: false });
  // Letting go cancels: 2 s, let go, 2 s more is no heal.
  survivor.takeBox();
  s.player.damage(50, null, 'acid');
  s.run(2, { heal: true });
  s.run(0.1, { heal: false });
  s.run(2, { heal: true });
  assert.deepEqual([survivor.boxes, s.player.health], [1, 40]);
  s.run(1.1);
  assert.deepEqual([survivor.boxes, s.player.health], [0, 100], 'never past the most');
  s.run(0.2, { heal: false });
  // At full health the box is kept.
  survivor.takeBox();
  s.run(4, { heal: true });
  assert.equal(survivor.boxes, 1);
  assert.deepEqual(s.of('campaign:heal').at(-1), { phase: 'refused', why: 'full' });
});

// ---- what lies on the road -------------------------------------------------------------------------------

test('items: a gun on each weapon spot, the sure things where the level says, luck by the run\'s draw, nothing on a need spot', () => {
  const guns = new Set();
  let lucky = 0;
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const s = stage({ seed });
    s.start();
    const level = s.campaign.chapter.level;
    const draws = s.part('road').draws;
    const lying = s.part('items').lying;
    assert.deepEqual(lyingOf(s, 'gun').map((t) => t.gun), draws.guns);
    assert.equal(draws.guns[0], 'smg', 'the first shelter\'s table: the sub-machine gun for a player alone');
    assert.deepEqual(draws.guns.slice(1), ['rifle', 'sniper'], 'the market and the checkpoint');
    guns.add(draws.guns[0]);
    level.spots.item.forEach((spot, k) => {
      const here = lying.filter((t) => t.kind !== 'gun' && t.spot === k);
      if (spot.tier === 'sure') assert.deepEqual(here.map((t) => t.kind), [spot.kind], `sure spot ${k}`);
      if (spot.tier === 'need') assert.equal(here.length, 0, `need spot ${k} is empty until the director fills it`);
      if (spot.tier === 'luck') { assert.deepEqual(here.map((t) => t.kind), draws.items[k] ? [draws.items[k]] : []); lucky += here.length; }
    });
    // On a table a thing lies on the table.
    const onTable = lying.filter((t) => t.y > 0);
    assert.ok(onTable.length >= 4 && onTable.every((t) => t.y === 0.76));
    assert.equal(s.of('campaign:lay').length, lying.length);
  }
  assert.deepEqual([...guns], ['smg'], 'eight runs alone, one gun');
  assert.ok(lucky > 0 && lucky < 8 * 4, `luck spots filled in some runs and not in others: ${lucky} of 32`);
});

test('items: taken by walking over them when there is room; ammunition is 35 % of each unlocked gun\'s reserve', () => {
  const s = stage();
  s.start();
  const items = s.part('items');
  const survivor = s.part('survivor');
  const table = (kind) => items.lying.find((t) => t.kind === kind && t.zone === 'shelterA');
  // 1.6 m from the box: it lies. Within 1.5 m: taken, with an event, and it does not come back.
  const box = table('box');
  s.put(box.x, box.z + 1.6 + 1.5);
  s.run(0.2);
  assert.equal(survivor.boxes, 0);
  s.put(box.x - 0.6, box.z + 1.35);
  s.run(0.1);
  assert.equal(survivor.boxes, 1);
  assert.equal(items.lying.includes(box), false);
  assert.deepEqual(s.of('campaign:take').map((e) => [e.kind, e.spot, e.boxes]), [['box', box.spot, 1]]);
  assert.deepEqual(items.taken, [box.spot]);
  assert.equal(R.takeRadius, 1.5);
  // Ammunition with the pistol alone, whose reserve has no end: no room for it. It stays.
  const ammo = table('ammo');
  s.put(ammo.x, ammo.z + 1);
  s.run(0.5);
  assert.equal(items.lying.includes(ammo), true);
  assert.deepEqual(s.of('campaign:full').map((e) => e.kind), ['ammo'], 'said once for the visit');
  // The gun on the table: unlocked with its starting reserve, and in the hand.
  const gun = table('gun');
  s.put(gun.x, gun.z + 1);
  s.run(CONFIG.switchTime + 0.3);
  const slot = s.weapons.slots.find((w) => w.id === gun.gun);
  assert.deepEqual([slot.unlocked, slot.mag, slot.reserve], [true, W[gun.gun].magSize, W[gun.gun].reserveStart]);
  assert.equal(s.weapons.current.id, gun.gun);
  assert.deepEqual(s.of('weapon:unlock').map((e) => e.weaponId), [gun.gun]);
  // Now the ammunition has somewhere to go: 35 % of the gun's reserve, and never past its most.
  slot.reserve = 0;
  s.put(ammo.x, ammo.z + 1);
  s.run(0.1);
  assert.equal(items.lying.includes(ammo), false);
  assert.equal(slot.reserve, Math.round(R.ammoFraction * W[gun.gun].reserveMax));
  assert.equal(R.ammoFraction, 0.35);
  // A second box with one carried: no room. Used, there is.
  const clinic = items.lying.find((t) => t.kind === 'box' && t.zone !== 'shelterA');
  s.put(clinic.x, clinic.z + 1);
  s.run(0.3);
  assert.equal(items.lying.includes(clinic), true);
  assert.equal(survivor.boxes, 1);
  s.player.damage(40, null, 'acid');
  s.run(R.box.time + 0.2, { heal: true });
  s.run(0.2, { heal: false });
  assert.deepEqual([survivor.boxes, items.lying.includes(clinic)], [1, false], 'the first was used, the second taken in its place');
  assert.deepEqual(s.campaign.snapshot().items.took, { box: 2, ammo: 1, grenade: 0, gun: 1 });
});

test('items: every gun of the chapter is taken by a walk over its spot, a grenade when the belt has room', () => {
  const s = stage({ seed: 3 });
  s.start();
  const items = s.part('items');
  for (const gun of lyingOf(s, 'gun').slice()) {
    s.put(gun.x, gun.z + 1);
    s.run(0.1);
    assert.equal(s.weapons.slots.find((w) => w.id === gun.gun).unlocked, true, gun.gun);
  }
  assert.equal(lyingOf(s, 'gun').length, 0);
  // Grenades: a full belt leaves it lying; one thrown, it is taken.
  const grenade = items.lying.find((t) => t.kind === 'grenade');
  if (grenade) {
    s.weapons.addGrenades(9);
    assert.equal(s.weapons.grenades, CONFIG.grenade.max);
    s.put(grenade.x, grenade.z + 1);
    s.run(0.2);
    assert.equal(items.lying.includes(grenade), true);
    s.weapons.grenades -= 1;
    s.run(0.1);
    assert.deepEqual([items.lying.includes(grenade), s.weapons.grenades], [false, CONFIG.grenade.max]);
  }
});

test('items: the director\'s order lays a box or ammunition on a need spot, once; a thing lies until taken', () => {
  const s = stage();
  s.start();
  const items = s.part('items');
  const level = s.campaign.chapter.level;
  const k = level.spots.item.findIndex((spot) => spot.tier === 'need');
  const before = items.lying.length;
  s.events.emit('campaign:item', { spot: k, item: 'box' });
  s.events.emit('campaign:item', { spot: k, item: 'ammo' });
  assert.equal(items.lying.length, before + 1, 'one thing on one spot');
  const laid = items.lying.at(-1);
  assert.deepEqual([laid.kind, laid.spot, laid.tier], ['box', k, 'need']);
  assert.deepEqual(s.of('campaign:lay').at(-1).why, 'need');
  assert.equal(items.laid[k], 'box');
  // Ten minutes later it is still there, and so is everything else.
  s.run(600);
  assert.equal(items.lying.length, before + 1);
  // Taken, the spot takes no second thing.
  s.put(laid.x, laid.z);
  s.run(0.1);
  s.events.emit('campaign:item', { spot: k, item: 'box' });
  assert.equal(items.lying.some((t) => t.kind !== 'gun' && t.spot === k), false);
});

test('items: the director is told the truth about ammunition and medicine', () => {
  const s = stage();
  s.start();
  const items = s.part('items');
  assert.equal(items.ammoShare(), 1, 'the pistol alone has nothing that runs out');
  s.weapons.unlock('rifle');
  const rifle = s.weapons.slots.find((w) => w.id === 'rifle');
  assert.ok(Math.abs(items.ammoShare() - W.rifle.reserveStart / W.rifle.reserveMax) < 1e-9);
  rifle.reserve = 0;
  assert.equal(items.ammoShare(), 0);
  // A box the director laid and that still lies ahead counts as a box in hand: no second one.
  const level = s.campaign.chapter.level;
  const k = level.spots.item.findIndex((spot) => spot.tier === 'need');
  assert.equal(items.boxWaiting, false);
  s.events.emit('campaign:item', { spot: k, item: 'box' });
  assert.equal(items.boxWaiting, true);
});

test('items: few triangles each, and only what lies near the player is drawn', () => {
  for (const [name, parts] of Object.entries(ITEM_MODELS)) assert.ok(modelTriangles(parts) <= 120, `${name}: ${modelTriangles(parts)} triangles`);
  const s = stage();
  s.start();
  const items = s.part('items');
  const start = s.campaign.snapshot().items;
  // In the first shelter: the table's three things, of fifteen or so that lie in the chapter.
  assert.ok(start.shown >= 3 && start.shown < start.lying.length, `${start.shown} of ${start.lying.length} drawn`);
  assert.ok(start.triangles <= 800, `${start.triangles} triangles of items in the first shelter`);
  const meshes = s.campaign.chapter.world.group.children.filter((m) => m.name.startsWith('items'));
  assert.equal(meshes.length, 2, 'two draw calls for everything that lies in the chapter');
  assert.equal(meshes[0].geometry.drawRange.count / 3 + meshes[1].geometry.drawRange.count / 3, start.triangles);
  // Far down the road the table's things are no longer drawn.
  s.put(0, -200);
  s.run(0.6);
  const far = s.campaign.snapshot().items;
  assert.ok(far.lying.filter((t) => t.shown).every((t) => Math.hypot(t.x, t.z + 200) <= R.itemDrawWithin));
  assert.ok(far.lying.some((t) => !t.shown));
  // Left, nothing of it is drawn.
  s.toWave();
  assert.ok(meshes.every((m) => !m.visible));
  assert.equal(items.lying.length, 0);
});

test('drums: five stand where the level puts them, and one that went up does not come back', () => {
  const s = stage();
  s.start();
  const drums = s.ctx.barrels.list;
  const level = s.campaign.chapter.level;
  assert.equal(drums.length, 5);
  assert.deepEqual(drums.map((b) => [b.pos.x, b.pos.z, b.alive]), level.spots.drum.map((p) => [p.x, p.z, true]));
  s.ctx.barrels.damage(drums[0], 1e6);
  s.run(2);
  assert.equal(drums[0].alive, false);
  // Ten minutes, and a wave game's "wave cleared" for good measure: it stays gone.
  s.events.emit('wave:clear', { wave: 1 });
  s.run(600);
  assert.deepEqual(drums.map((b) => b.alive), [false, true, true, true, true]);
});

// ---- the director ----------------------------------------------------------------------------------------

test('director: going down adds 22 strain, through the real player', () => {
  const s = stage();
  s.start();
  // In the first shelter, where nothing comes: the strain is that of the blows alone.
  s.player.damage(90, null, 'acid');
  s.run(40);                        // calm again, and health back at the cap
  assert.deepEqual([s.part('road').director.strains[0], s.player.health], [0, R.regenCap]);
  s.player.damage(500, null, 'melee');
  assert.equal(s.player.downed, true);
  s.step();
  const after = s.part('road').director.strains[0];
  assert.equal(D.strain.down, 22);
  // 24 health lost at 1 strain each, and 22 for going down, less one step of falling.
  const expected = (R.regenCap - 1) * D.strain.perHealth + D.strain.down;
  assert.ok(Math.abs(after - expected) < 0.2, `strain ${after}, expected about ${expected}`);
});

// ---- checkpoints -----------------------------------------------------------------------------------------

/** A run that has taken the table's gun and box, been hurt, fired, thrown a grenade and stands past the market's north door. */
function playedToMarket(storage, seed = 2) {
  const s = stage({ storage, seed });
  s.start();
  const items = s.part('items');
  for (const t of items.lying.filter((x) => x.zone === 'shelterA').slice()) { s.put(t.x, t.z + 1); s.run(0.1); }
  // All of it inside the first shelter, where the director rests and nothing comes.
  s.put(0, 13);
  s.run(CONFIG.switchTime + 0.2);
  s.run(1.2, { fire: true });
  s.run(0.3, { fire: false });
  s.run(1, { grenadePressed: true });
  s.player.damage(63, null, 'acid');
  // The director orders ammunition onto a need spot before the market, and it lies there untaken.
  const k = s.campaign.chapter.level.spots.item.findIndex((spot) => spot.tier === 'need');
  s.events.emit('campaign:item', { spot: k, item: 'ammo' });
  s.run(30);
  assert.equal(s.player.downed, false);
  return { s, need: k };
}

test('checkpoint: a start is written to storage at once, under the campaign\'s key and no other', () => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const s = stage({ storage });
  assert.equal(s.campaign.stored(), null);
  s.start();
  const save = stored(storage);
  assert.equal(save.checkpoint.id, 'start');
  assert.deepEqual([save.checkpoint.chapter, save.checkpoint.time, save.checkpoint.tally], ['c1', 0, { downs: 0, retries: 0, downsAll: 0 }]);
  assert.deepEqual(save.checkpoint.draws, JSON.parse(JSON.stringify({ ...s.part('road').draws, items: s.part('items').laid })));
  assert.deepEqual(save.checkpoint.weapons, { current: 'pistol', grenades: CONFIG.grenade.start, guns: [{ id: 'pistol', mag: W.pistol.magSize, reserve: null }] });
  assert.deepEqual(save.checkpoint.survivors, [{ id: 'human', health: 100, downs: 0, boxes: 0, dead: false }]);
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'start', zh: '红星汽修', en: 'Red Star Auto', beyond: false, time: 0, downs: 0, retries: 0, health: 100, floor: 60,
    guns: [{ id: 'pistol', mag: W.pistol.magSize, reserve: null }],
  });
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how, e.stored]), [['start', 'start', true]]);
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

test('checkpoint: the market\'s north door is written when the player has passed it; closed and opened again, the run resumes with what was stored', () => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const { s, need } = playedToMarket(storage);
  const level = s.campaign.chapter.level;
  const market = level.checkpoints.find((cp) => cp.id === 'market');
  // In front of the door: nothing is written. Past it: written in that step.
  s.put(market.x, market.z + 3);
  s.run(0.5);
  assert.equal(stored(storage).checkpoint.id, 'start');
  s.put(market.spawn[2].x, market.spawn[2].z);
  s.step();
  const cp = stored(storage).checkpoint;
  assert.equal(cp.id, 'market');
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['start', 'start'], ['market', 'passed']]);
  assert.deepEqual(s.of('campaign:checkpoint')[1].zh, '农贸市场北门');
  // Its time is the chapter's clock, which began when the player was first outside the shop, not
  // the seconds since the run was entered.
  assert.ok(Math.abs(cp.time - s.campaign.snapshot().clock) < 1e-9);
  assert.ok(cp.time > 0 && cp.time < s.campaign.snapshot().time - 30, `clock ${cp.time}, entered ${s.campaign.snapshot().time} s ago`);
  assert.equal(s.of('campaign:checkpoint')[1].time, cp.time);
  assert.deepEqual(cp.doors, { shutterA: 1, gate: 0, shutterB: 1, shutterC: 0 }, 'the first shutter up, the gate shut, the hall open, the way to the yard shut');
  // What it holds is what the run holds now.
  assert.deepEqual(cp.weapons, JSON.parse(JSON.stringify(s.weapons.snapshot())));
  assert.ok(cp.weapons.guns.length === 2 && cp.weapons.grenades === CONFIG.grenade.start - 1, 'a found gun, a grenade thrown');
  assert.ok(cp.weapons.guns[1].mag < W[cp.weapons.guns[1].id].magSize, 'a magazine that was fired from');
  assert.deepEqual(cp.survivors, [{ id: 'human', health: s.player.health, downs: 0, boxes: 1, dead: false }]);
  assert.equal(cp.draws.items[need], 'ammo', 'what the director laid since the start is part of the draw now');
  assert.deepEqual(cp.taken, s.part('items').taken.slice().sort((a, b) => a - b));
  assert.equal(Object.keys(cp.doors).length, Object.keys(level.doors).length);
  assert.ok(cp.survivors[0].health < R.resumeHealth, `hurt on the way: ${cp.survivors[0].health}`);
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'market', zh: '农贸市场北门', en: 'Market north door', beyond: true, time: cp.time, downs: 0, retries: 0, health: 60, floor: 60,
    guns: loaded(cp.weapons).guns,
  });
  const draws = JSON.parse(JSON.stringify(s.part('road').draws));
  const lyingThen = s.part('items').lying.map((t) => t.id).sort();

  // The page is closed. A new one on the same storage, with another stream of random numbers.
  const t = stage({ storage, seed: 77 });
  assert.equal(t.campaign.stored().id, 'market', 'the title can say so before any chapter is built');
  t.start({ resume: true });
  assert.deepEqual([t.player.pos.x, t.player.pos.z], [market.spawn[0].x, market.spawn[0].z]);
  assert.equal(t.campaign.snapshot().zone, market.zone);
  assert.deepEqual([t.campaign.snapshot().clock, t.campaign.snapshot().time], [cp.time, 0], 'the clock where it was');
  assert.deepEqual(t.campaign.snapshot().doors.steps, cp.doors, 'the doors as they stood, before the first step');
  assert.equal(t.player.health, R.resumeHealth, 'what the title said a start here gives');
  assert.equal(t.campaign.stored().health, t.player.health);
  // The guns that were carried, loaded (E-4): the magazine that was fired from is full again.
  assert.deepEqual(gunsOf(t), loaded(cp.weapons), 'every gun that was carried, the grenades, the gun in hand');
  assert.deepEqual(gunsOf(t).guns, t.campaign.stored().guns, 'what the title was told a start here gives');
  assert.equal(gunsOf(t).guns[1].mag, W[cp.weapons.guns[1].id].magSize);
  assert.equal(gunsOf(t).grenades, cp.weapons.grenades, 'a grenade thrown stays thrown');
  assert.equal(t.part('survivor').boxes, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(t.part('road').draws)), { ...draws, items: cp.draws.items }, 'the same draws: nothing was drawn anew');
  assert.deepEqual(t.part('items').lying.map((x) => x.id).sort(), lyingThen, 'the same things lie in the same places; what was taken is taken');
  assert.deepEqual(t.part('items').taken.slice().sort((a, b) => a - b), cp.taken);
  for (const id of Object.keys(cp.doors)) assert.equal(level.doors[id] && t.campaign.chapter.level.doors[id].step, cp.doors[id], `door ${id}`);
  assert.equal(t.ctx.zombies.count, 0, 'the infected are placed afresh');
  assert.equal(t.part('road').director.resting, false, 'the road is on: no shutter to wait for');
  assert.deepEqual(t.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['market', 'resume']]);
  assert.deepEqual(stored(storage).checkpoint, cp, 'resuming writes nothing');
  // The clock runs on from the first step: its shutter is behind the player, and said to be so.
  t.run(3);
  assert.ok(Math.abs(t.campaign.snapshot().clock - (cp.time + 3)) < 1e-6, `clock ${t.campaign.snapshot().clock}`);
  assert.deepEqual(t.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true, resumed: true }]);
  assert.deepEqual(t.campaign.snapshot().doors, { steps: cp.doors, opened: true, closed: false, working: null });
  assert.equal(t.campaign.snapshot().gate.state, 'idle', 'the gate waits for its control box');
  // The Standers behind the door are not made again.
  assert.ok(t.ctx.zombies.list.every((z) => level.spots.dormant.some((d) => d.x === z.pos.x && d.z === z.pos.z && d.metres >= market.metres - 1) || !z.dormant));
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

test('checkpoint: a start beyond the chapter\'s start gives the stored health and at least 60; the start itself gives all of it', () => {
  assert.equal(R.resumeHealth, 60);
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  s.player.damage(s.player.health - 7, null, 'acid');
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  // What is stored is the health as it was; what a start gives is said beside it.
  assert.equal(stored(storage).checkpoint.survivors[0].health, 7);
  assert.deepEqual([s.campaign.stored().health, s.campaign.stored().floor], [60, 60]);
  // "Continue" from the title, on a new page.
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual([t.player.health, t.player.downed, t.campaign.snapshot().survivor.health], [60, false, 60]);
  // A retry on the same page, after failing: the same.
  t.fell();
  t.run(41);
  assert.equal(t.ended[0].failed, true);
  t.start({ resume: true });
  assert.equal(t.player.health, 60);
  assert.equal(stored(storage).checkpoint.survivors[0].health, 7, 'the save keeps the health as it was');
  // More than 60 stored is kept as it is.
  const high = storageStandIn();
  const h = playedToMarket(high).s;
  h.player.heal(100);
  h.player.damage(100 - 83, null, 'acid');
  h.put(market.spawn[0].x, market.spawn[0].z);
  h.step();
  assert.equal(stored(high).checkpoint.survivors[0].health, 83);
  assert.equal(h.campaign.stored().health, 83);
  const u = stage({ storage: high });
  u.start({ resume: true });
  assert.equal(u.player.health, 83);
  // The chapter's start: full health, as a fresh run has it, whatever the stored record says.
  const first = storageStandIn();
  const f = stage({ storage: first });
  f.start();
  const save = stored(first);
  save.checkpoint.survivors[0].health = 12;
  first.data.set(KEY, JSON.stringify(save));
  assert.deepEqual([f.campaign.stored().id, f.campaign.stored().beyond, f.campaign.stored().health, f.campaign.stored().floor], ['start', false, 100, 60]);
  const g = stage({ storage: first });
  g.start({ resume: true });
  assert.deepEqual([g.player.health, g.player.pos.z], [100, 13]);
});

test('checkpoint: failing after the market counts a retry; the retry begins at the market with what was carried there', () => alone(() => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const cp = stored(storage).checkpoint;
  // On past the market: more is fired and taken, then the player goes down and the bar runs out.
  s.put(market.spawn[0].x, market.spawn[0].z - 8);
  s.run(1, { fire: true });
  s.run(0.2, { fire: false });
  s.fell();
  s.run(41);
  assert.equal(s.ended.length, 1);
  assert.deepEqual([s.ended[0].failed, s.ended[0].downs, s.ended[0].retries, s.ended[0].checkpoint], [true, 1, 0, 'market']);
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1, downsAll: 1 } }, 'the checkpoint is as it was, with one retry counted and the lost try\'s time down kept');
  // The failed screen is told where the next try starts and with what.
  assert.equal(s.ended[0].downsAll, 1);
  assert.deepEqual(s.ended[0].next, { id: 'market', zh: '农贸市场北门', en: 'Market north door', beyond: true, health: Math.max(60, cp.survivors[0].health), clock: cp.time });

  // The failed screen's first button ("Retry from last save"), on the same page.
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.player.alive, s.player.downed], [market.spawn[0].x, market.spawn[0].z, true, false]);
  assert.deepEqual(gunsOf(s), loaded(cp.weapons), 'the guns that were carried there, loaded');
  assert.equal(s.player.health, s.ended[0].next.health, 'the health the failed screen named');
  assert.equal(s.part('survivor').boxes, cp.survivors[0].boxes);
  assert.equal(s.campaign.snapshot().clock, cp.time);
  assert.deepEqual([s.part('checkpoint').retries, s.campaign.snapshot().survivor.downs], [1, 0], 'the downs after the checkpoint went with the failed attempt');
  assert.equal(s.campaign.snapshot().survivor.nextBar, 40, 'the bar is as it was at the checkpoint');

  // Arriving: the checkpoint is gone, the chapter is done with its time, and the result says how it went.
  s.run(2);
  s.campaign.finish();
  assert.equal(s.ended.length, 2);
  const result = s.ended[1];
  assert.deepEqual([result.done, result.failed, result.downs, result.retries, result.downsAll], [true, false, 0, 1, 1]);
  assert.equal('next' in result, false, 'a finished run names no next try');
  assert.ok(Math.abs(result.time - (cp.time + 2)) < 0.05, `the time of the line of play that arrived: ${result.time}`);
  const save = stored(storage);
  assert.equal(save.checkpoint, null);
  assert.deepEqual(save.chapters, { c1: { done: true, lamps: 1, time: result.time, best: result.time, end: 'bus' } });
  assert.equal(s.campaign.stored(), null);
  assert.deepEqual(s.campaign.record('c1'), { done: true, best: result.time, lamps: 1 });
  // A start with resume and nothing stored begins at the beginning.
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.campaign.snapshot().time], [0, 13, 0]);
  assert.equal(stored(storage).checkpoint.id, 'start');
  assert.deepEqual(stored(storage).chapters, { c1: { done: true, lamps: 1, time: result.time, best: result.time, end: 'bus' } }, 'what was finished stays finished');
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 0, retries: 0, downsAll: 0 }, 'a chapter begun anew counts from nothing');
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
}));

test('checkpoint: a run given up for its checkpoint (resume with retry) counts a retry, as a failed one does; a plain resume counts none', () => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const cp = stored(storage).checkpoint;
  assert.equal(s.campaign.stored().beyond, true, 'the market lies beyond the start');
  // On past the market, then the pause screen's "retry from checkpoint".
  s.put(market.spawn[0].x, market.spawn[0].z - 8);
  s.run(1);
  s.start({ resume: true, retry: true });
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1, downsAll: 0 } }, 'the checkpoint is as it was, with one retry counted');
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.part('checkpoint').retries], [market.spawn[0].x, market.spawn[0].z, 1]);
  assert.equal(s.ended.length, 0, 'giving a run up is no end of a chapter: no screen, no result');
  // The title's "continue" is a plain resume: the page was left, nothing failed.
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual([stored(storage).checkpoint.tally.retries, t.part('checkpoint').retries], [1, 1]);
  // With nothing stored there is nothing to count on: the run begins at the beginning.
  const none = stage({ storage: storageStandIn() });
  none.start({ resume: true, retry: true });
  assert.deepEqual([none.player.pos.x, none.player.pos.z, none.part('checkpoint').retries], [0, 13, 0]);
  assert.equal(stored(none.storage).checkpoint.tally.retries, 0);
  assert.equal(none.campaign.stored().beyond, false, 'the start itself is stored, and is no checkpoint beyond it');
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

test('checkpoint: a start without resume begins the chapter and replaces what is stored', () => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  assert.equal(stored(storage).checkpoint.id, 'market');
  const t = stage({ storage, seed: 5 });
  t.start();
  assert.deepEqual([t.player.pos.z, t.player.health, t.weapons.slots.filter((w) => w.unlocked).length], [13, 100, 1]);
  assert.deepEqual([stored(storage).checkpoint.id, stored(storage).checkpoint.time], ['start', 0]);
});

test('checkpoint: one that this build cannot place, or that storage will not keep, is no checkpoint, and the title offers none', () => {
  // Another chapter's, an unknown place, draws of another level: the run begins at the beginning.
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const good = storage.data.get(KEY);
  const damage = {
    'another chapter': (save) => { save.checkpoint.chapter = 'c9'; },
    'a place the level does not have': (save) => { save.checkpoint.id = 'bridge'; },
    'draws of another level: a sleeper less': (save) => { save.checkpoint.draws.standers.pop(); },
    'draws of another level: a thing less': (save) => { save.checkpoint.draws.items.pop(); },
    'draws of another level: no gun': (save) => { save.checkpoint.draws.guns = []; },
    'not this game\'s form': (save) => { save.checkpoint.weapons = 'all of them'; },
  };
  for (const [name, change] of Object.entries(damage)) {
    const save = JSON.parse(good);
    change(save);
    const t = stage({ storage: storageStandIn({ [KEY]: JSON.stringify(save) }) });
    assert.equal(t.campaign.stored(), null, `${name}: "continue" would begin at the beginning, so it is not offered`);
    t.start({ resume: true });
    assert.deepEqual([t.player.pos.x, t.player.pos.z, t.campaign.snapshot().time], [0, 13, 0], name);
    assert.equal(t.part('checkpoint').resume, null, name);
  }
  // Storage that takes nothing (a private window): the run plays, the place is still said, nothing throws.
  const none = stage({ storage: { getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() {} } });
  none.start();
  assert.deepEqual(none.of('campaign:checkpoint').map((e) => [e.id, e.how, e.stored]), [['start', 'refused', false]]);
  assert.equal(none.campaign.stored(), null);
  none.run(1);
  none.campaign.finish();
  assert.equal(none.ended[0].done, true);
});

test('checkpoint: written from the ground too: a run that crawls past the market\'s door and dies beyond it starts at the market, standing, with 60 health and the bar\'s step as stored', () => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  // The found gun in the hand; down two metres in front of the door, with the box used up before.
  const gun = s.weapons.current.id;
  assert.notEqual(gun, 'pistol');
  s.put(market.x, market.z + 2);
  s.player.yaw = 0;
  s.run(0.2);
  s.fell();
  assert.deepEqual([s.player.downed, s.player.health, s.campaign.snapshot().survivor.bar], [true, 1, 40]);
  assert.equal(stored(storage).checkpoint.id, 'start', 'in front of the door nothing is written');
  // Crawling north at 0.8 m/s: the door's place is passed on the ground, and written there.
  const took = (() => { for (let i = 0; i < 600; i++) { s.run(1 / 60, { moveY: 1 }); if (stored(storage).checkpoint.id === 'market') return (i + 1) / 60; } return -1; })();
  assert.ok(took > 2 && took < 6, `written after ${took} s of crawling`);
  assert.equal(s.player.downed, true, 'still on the ground');
  const cp = stored(storage).checkpoint;
  assert.deepEqual([cp.id, cp.tally.downs, cp.tally.downsAll, cp.survivors[0].downs, cp.survivors[0].health, cp.survivors[0].dead], ['market', 1, 1, 1, 1, false]);
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['start', 'start'], ['market', 'passed']]);
  assert.equal(s.weapons.current.id, 'pistol', 'on the ground the pistol is in the hand');
  assert.equal(cp.weapons.current, gun, 'the checkpoint keeps the gun that was put away for it as the one in the hand');
  assert.deepEqual([s.campaign.stored().health, s.campaign.stored().floor], [60, 60]);
  // It crawls on and dies beyond the door: the bar runs out.
  s.run(40, { moveY: 1 });
  assert.equal(s.ended.length, 1);
  assert.deepEqual([s.ended[0].failed, s.ended[0].checkpoint, s.ended[0].downs, s.ended[0].downsAll], [true, 'market', 1, 1]);
  assert.deepEqual([s.ended[0].next.id, s.ended[0].next.health, s.ended[0].next.beyond], ['market', 60, true]);
  // The next try: at the market, on the feet, with 60 health, and the gun that was in the hand.
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z], [market.spawn[0].x, market.spawn[0].z]);
  assert.deepEqual([s.player.downed, s.player.alive, s.player.health], [false, true, 60]);
  assert.deepEqual([s.campaign.snapshot().survivor.down, s.campaign.snapshot().survivor.reach], [false, null]);
  assert.equal(s.weapons.current.id, gun);
  // The bar's step is the stored one: down once before, so the second bar is next.
  assert.deepEqual([s.campaign.snapshot().survivor.downs, s.campaign.snapshot().survivor.nextBar], [1, 25]);
  s.run(0.5, { moveY: 0 });
  s.fell();
  assert.equal(s.campaign.snapshot().survivor.bar, 25);
  assert.equal(s.campaign.snapshot().survivor.downs, 2, 'the tally goes on from the checkpoint');
  // The same from the title, on a new page.
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual([t.player.downed, t.player.health, t.campaign.snapshot().survivor.nextBar], [false, 60, 25]);
});

// ---- the bots --------------------------------------------------------------------------------------------

test('bots: the shooter steps aside for the things on the first shelter\'s table; the idle bot walks on and takes only what it walks over', () => {
  const s = stage();
  s.start();
  s.play('shooter', 14);
  const took = s.campaign.snapshot().items.took;
  assert.deepEqual([took.gun, took.box, took.ammo], [1, 1, 1], JSON.stringify(took));
  assert.equal(s.campaign.botStats.took, 3);
  assert.equal(s.part('survivor').boxes, 1);
  assert.ok(s.weapons.slots.filter((w) => w.unlocked).length === 2);
  // It walks on afterwards: out of the shelter, down the street.
  s.play('shooter', 6);
  assert.ok(s.campaign.snapshot().metres > 12, `walked on to ${s.campaign.snapshot().metres} m`);

  const t = stage();
  t.start();
  t.play('idle', 20);
  // Its line through the shelter goes to the chain, and the table's gun stands within reach of
  // that line: it has a gun it will never fire. The box and the tin lie at the table's far end.
  assert.deepEqual(t.campaign.snapshot().items.took, { box: 0, ammo: 0, grenade: 0, gun: 1 }, 'the gun beside the chain, and nothing else');
  assert.ok(t.campaign.snapshot().metres > 30);
  // Put on a thing, it takes it, as anybody does.
  const gun = t.part('items').lying.find((x) => x.kind === 'gun' && x.gun === 'rifle');
  t.put(gun.x, gun.z + 0.5);
  t.play('idle', 0.2);
  assert.equal(t.campaign.snapshot().items.took.gun, 2);
});

test('bots: the shooter uses its medicine in a calm moment once the box gives all it has; the idle bot never does', () => {
  for (const kind of ['shooter', 'idle']) {
    const s = stage();
    s.start();
    s.part('survivor').takeBox();
    // 55 health: a box now would waste a part of itself. A careful person waits.
    s.player.damage(45, null, 'acid');
    s.play(kind, 5);
    assert.deepEqual([s.part('survivor').boxes, s.player.health], [1, 55], kind);
    s.player.damage(20, null, 'acid');
    s.play(kind, 2.5);
    assert.equal(s.part('survivor').boxes, 1, `${kind}: three seconds, not two and a half`);
    s.play(kind, 1);
    if (kind === 'shooter') {
      assert.deepEqual([s.part('survivor').boxes, s.player.health, s.campaign.botStats.heals], [0, 95, 1]);
    } else {
      assert.deepEqual([s.part('survivor').boxes, s.player.health, s.campaign.botStats.heals], [1, 35, 0]);
    }
  }
});

test('bots: in a fight the shooter keeps its box until the next blow may be the last', () => {
  const fight = (health) => {
    const s = stage();
    s.start();
    s.part('survivor').takeBox();
    s.put(0, -20);
    s.player.yaw = 0;
    // A brute ahead in the street: awake, in sight, and not dead in the seconds this takes.
    s.ctx.zombies.spawn('brute', 0, -31, undefined, { rise: false }).health = 1e6;
    s.play('shooter', 0.6);
    assert.equal(s.campaign.botStats.habit, 'fight');
    s.player.damage(s.player.health - health, null, 'acid');
    s.play('shooter', 1);
    return s;
  };
  const hurt = fight(35);
  assert.deepEqual([hurt.campaign.snapshot().survivor.healing, hurt.part('survivor').boxes], [false, 1], 'at 35 health it fights on');
  const last = fight(12);
  assert.equal(last.campaign.snapshot().survivor.healing, true, 'at 12 health it holds the heal control while it fights');
  assert.ok(last.campaign.botStats.shots > 0);
});

test('bots: on the ground the shooter uses its own box and stands; the idle bot lies there until the bar is empty', () => {
  const s = stage();
  s.start();
  s.part('survivor').takeBox();
  s.fell();
  s.play('shooter', R.box.time + 0.3);
  assert.deepEqual([s.player.downed, s.player.health, s.part('survivor').boxes], [false, 25, 0]);
  s.run(R.stand.grace);          // nothing fells a player who has just stood up
  // On the ground without a box, with one lying near: it crawls to it, takes it and stands. Near
  // is within the 3 m at which it notices a thing whichever way it looks: its eyes are on the
  // chain of the shutter, which is where its errand in this shelter takes it.
  const box = s.part('items').lying.find((x) => x.kind === 'box');
  s.put(box.x + 1, box.z + 2.7);
  s.fell();
  s.play('shooter', 12);
  assert.equal(s.player.downed, false, 'it crawled to the box, took it and used it');
  assert.equal(s.part('items').lying.includes(box), false);

  const t = stage();
  t.start();
  t.part('survivor').takeBox();
  t.fell();
  t.play('idle', 10);
  assert.deepEqual([t.player.alive, t.player.downed, t.part('survivor').boxes], [true, true, 1]);
  // It crawls on along the way and never uses the box: the bar runs out, sooner if it is hit.
  t.play('idle', 31);
  assert.deepEqual([t.player.alive, t.part('survivor').boxes, t.ended.length, t.ended[0].failed], [false, 1, 1, true]);
});

test('bots: the shooter holds the gun that suits the moment, and fires an automatic in bursts', () => {
  const s = stage();
  s.start();
  for (const id of ['shotgun', 'rifle']) s.weapons.unlock(id);
  s.put(0, -20);
  s.player.yaw = 0;
  s.play('shooter', 3.5);
  assert.equal(s.weapons.current.id, 'rifle', 'the long gun for the street');
  // The rifle runs dry: the next that has rounds comes out, without waiting.
  const rifle = s.weapons.slots.find((w) => w.id === 'rifle');
  rifle.mag = 0; rifle.reserve = 0;
  s.play('shooter', 1.2);
  assert.equal(s.weapons.current.id, 'pistol', 'the pistol before the shotgun at a distance');
  rifle.mag = 30; rifle.reserve = 90;
  s.play('shooter', 3.5);
  assert.equal(s.weapons.current.id, 'rifle');
  // A brute ahead: the trigger is held for a burst, let go, and held again.
  s.ctx.zombies.reset();
  s.put(0, -20);
  s.player.yaw = 0;
  s.ctx.zombies.spawn('brute', 0, -34, undefined, { rise: false }).health = 1e6;
  let held = 0; let longest = 0; let run = 0; let presses = 0;
  for (let i = 0; i < 180; i++) {
    s.campaign.bot(STEP);
    if (s.input.state.fire) { held += 1; run += 1; if (run === 1) presses += 1; longest = Math.max(longest, run); } else run = 0;
    s.step();
  }
  assert.ok(held > 30, `the trigger was down for ${held} of 180 steps`);
  assert.ok(longest <= Math.ceil(0.45 / STEP) + 1, `the longest burst was ${longest} steps`);
  assert.ok(presses >= 2, `${presses} bursts`);
  assert.ok(rifle.mag < 30 || rifle.reserve < 90, 'rounds were fired');
});

// ---- the way out -----------------------------------------------------------------------------------------

test('rules: every way out gives the player back as the wave game has them', () => {
  const fields = (s) => ({
    regenCap: s.player.regenCap, floor: s.player.floor, crawlSpeed: s.player.crawlSpeed, downEye: s.player.downEye, downed: s.player.downed,
    health: s.player.health, alive: s.player.alive, ownDamage: s.player.damage === s.bodyDamage, keys: Object.keys(s.player).join(),
    guns: s.weapons.slots.filter((w) => w.unlocked).map((w) => w.id), current: s.weapons.current.id, grenades: s.weapons.grenades,
  });
  const fresh = fields(stage());
  const ways = {
    'left while standing': (s) => { s.run(1); },
    'left while down': (s) => { s.fell(); s.run(2); },
    'left while down with a gun put away': (s) => { s.weapons.unlock('smg'); s.run(1); s.fell(); s.run(1); },
    'left while holding the heal control': (s) => { s.part('survivor').takeBox(); s.player.damage(50, null, 'acid'); s.run(1.5, { heal: true }); },
    'left in the grace after standing up from the ground': (s) => { s.part('survivor').takeBox(); s.fell(); s.run(R.box.time + 0.2, { heal: true }); assert.ok(s.campaign.snapshot().survivor.grace > 1); },
    'left while down and giving up': (s) => { s.put(0, -30); s.fell(); s.run(1.2, { use: true }); assert.ok(s.campaign.snapshot().survivor.reach.giveUp.ring > 0.5); },
    'started again without leaving, then left': (s) => { s.run(1); s.start(); s.run(1); s.start({ resume: true }); s.run(1); },
    'failed': (s) => { s.fell(); s.run(41); },
    'failed by the tool': (s) => { s.fell(); s.run(1); s.campaign.fail(); },
    'finished': (s) => { s.run(1); s.campaign.finish(); },
    'finished from the ground': (s) => { s.fell(); s.run(1); s.campaign.finish(); },
  };
  for (const [name, play] of Object.entries(ways)) {
    const s = stage();
    s.start();
    assert.notEqual(s.player.damage, s.bodyDamage, 'in a run the mode stands in front of damage()');
    play(s);
    s.input.state.heal = false;
    s.input.state.use = false;
    s.toWave();
    assert.deepEqual(fields(s), fresh, name);
    assert.equal(fresh.ownDamage, true);
    // And a blow that kills, kills: no floor is left under the wave game.
    s.player.damage(1000, null, 'melee');
    assert.deepEqual([s.player.alive, s.player.health], [false, 0], name);
    assert.equal(s.of('campaign:down').length, name.includes('down') || name.includes('failed') || name.includes('ground') ? 1 : 0, name);
  }
});

test('rules: fail() and finish() end a run in any state, the ground included, and nothing of a run is left in the next', () => {
  const s = stage();
  s.start();
  s.part('survivor').takeBox();
  s.fell();
  s.run(1, { heal: true });
  assert.equal(s.campaign.fail(), true);
  s.step();
  assert.equal(s.ended.length, 1);
  assert.equal(s.ended[0].failed, true);
  s.input.state.heal = false;
  // The next run of the same page starts standing, with no box, the first bar ahead and nothing held.
  s.start();
  const snap = s.campaign.snapshot().survivor;
  assert.deepEqual([snap.down, snap.boxes, snap.downs, snap.nextBar, snap.healing, s.player.health, s.player.downed], [false, 0, 0, 40, false, 100, false]);
  assert.equal(s.part('items').taken.length, 0);
});

// ---- the first walk's decisions (brief D): the gate's checkpoint, standing up, the box in reach, giving up ----

const GATE = CONFIG.campaign.events.gate;
const PLACE = { market: '农贸市场北门', beyond: '伸缩门北侧' };

/** playedToMarket(), the market written, then unhurt (the harness's switch) to the gate's control box, and the gate started. */
function playedToGate(storage, seed = 2) {
  const { s } = playedToMarket(storage, seed);
  const level = s.campaign.chapter.level;
  const market = level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  assert.equal(stored(storage).checkpoint.id, 'market');
  s.ctx.debug.god = true;
  const box = level.events.find((e) => e.kind === 'gate');
  s.put(box.x, box.z + 1);
  s.run(0.2);
  s.run(R.eventUseTime + 0.2, { use: true });
  s.input.state.use = false;
  assert.equal(s.campaign.snapshot().gate.state, 'running');
  return { s, level, market, box, beyond: level.checkpoints.find((cp) => cp.id === 'beyond') };
}

test('checkpoint: north of the gate is written when the player has passed the gate\'s line, in the hold from step 2 on and not before; stored() names it; the save stays under 4 kB', () => alone(() => {
  const storage = storageStandIn({ 'zombie-night:best': BEST });
  const { s, level, box, beyond } = playedToGate(storage);
  const gate = s.part('gate');
  assert.deepEqual([beyond.door, gate.door], ['gate', 'gate']);
  // Step 1: a body can slip through the 2 m opening, and that neither ends the hold nor counts as passed.
  s.run(GATE.stepTime + GATE.slide + 0.5);
  assert.deepEqual([s.campaign.snapshot().gate.step, s.campaign.snapshot().gate.door], [1, 1]);
  s.put(beyond.spawn[0].x, beyond.spawn[0].z);
  s.run(1);
  assert.deepEqual([gate.through(), stored(storage).checkpoint.id, s.campaign.snapshot().gate.hold], [false, 'market', true]);
  // Step 2: in front of the line nothing is written; past it, in that step.
  s.put(box.x, box.z + 1);
  s.run(GATE.stepTime);
  assert.deepEqual([s.campaign.snapshot().gate.step, s.campaign.snapshot().gate.door, s.campaign.snapshot().gate.hold], [2, 2, true]);
  s.put(0, level.doors.gate.r[3] + 1.5);
  s.run(0.3);
  assert.deepEqual([gate.through(), stored(storage).checkpoint.id], [false, 'market']);
  s.put(0, beyond.z - 0.6);
  s.step();
  const cp = stored(storage).checkpoint;
  assert.equal(cp.id, 'beyond');
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['start', 'start'], ['market', 'passed'], ['beyond', 'passed']]);
  assert.deepEqual([s.of('campaign:checkpoint')[2].zh, s.of('campaign:checkpoint')[2].en, s.of('campaign:checkpoint')[2].stored], [PLACE.beyond, 'North of the gate', true]);
  assert.deepEqual(cp.doors, { shutterA: 1, gate: 2, shutterB: 1, shutterC: 0 }, 'the leaves as far as they stood');
  assert.ok(Math.abs(cp.time - s.campaign.snapshot().clock) < 1e-9);
  assert.deepEqual(cp.weapons, JSON.parse(JSON.stringify(s.weapons.snapshot())));
  assert.deepEqual(cp.survivors, [{ id: 'human', health: s.player.health, downs: 0, boxes: 1, dead: false }]);
  assert.deepEqual(cp.tally, { downs: 0, retries: 0, downsAll: 0 });
  // The screens are told its name in both languages, and what a start there gives.
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'beyond', zh: PLACE.beyond, en: 'North of the gate', beyond: true, time: cp.time, downs: 0, retries: 0,
    health: Math.max(60, cp.survivors[0].health), floor: 60, guns: loaded(cp.weapons).guns,
  });
  assert.equal(s.campaign.snapshot().checkpoint.reached, 'beyond');
  // Passing ended the hold, as it did before there was a checkpoint here.
  s.step();
  assert.deepEqual([s.campaign.snapshot().gate.hold, s.campaign.snapshot().gate.ended], [false, 'passed']);
  // The chapter's whole save, with every coach line taught and the chapter finished before: under 4 kB.
  const save = stored(storage);
  save.taught = ['box', 'cap', 'sleeper', 'box-at-gate', 'speaker'];
  save.chapters = { c1: { done: true, lamps: 1, time: 1234.5678901234567, best: 1234.5678901234567 } };
  save.checkpoint.tally = { downs: 12, retries: 34, downsAll: 56 };
  assert.ok(JSON.stringify(save).length < 4096, `${JSON.stringify(save).length} bytes`);
  assert.ok(storage.data.get(KEY).length < 4096, `${storage.data.get(KEY).length} bytes as written`);
  assert.deepEqual([...storage.touched].sort(), [KEY]);
}));

test('checkpoint: a run that starts north of the gate has what was carried there and finds the gate\'s event over: the leaves open, no hold, no notice; one that fails beyond the gate starts there', () => alone(() => {
  const storage = storageStandIn();
  const { s, level, box, beyond } = playedToGate(storage);
  s.run(2 * GATE.stepTime + GATE.slide + 0.5);
  s.put(0, beyond.z - 0.6);
  s.step();
  const cp = stored(storage).checkpoint;
  assert.deepEqual([cp.id, cp.doors.gate, cp.survivors[0].health], ['beyond', 2, 37], 'hurt on the way: 37 health is what is stored');
  const draws = JSON.parse(JSON.stringify(s.part('road').draws));
  const lyingThen = s.part('items').lying.map((t) => t.id).sort();

  // The page is closed. A new one on the same storage, with another stream of random numbers.
  const t = stage({ storage, seed: 77 });
  assert.deepEqual([t.campaign.stored().id, t.campaign.stored().health], ['beyond', 60]);
  t.start({ resume: true });
  // The place, the health, the guns with magazine and reserve, the medicine, the grenades, the clock.
  assert.deepEqual([t.player.pos.x, t.player.pos.z], [beyond.spawn[0].x, beyond.spawn[0].z]);
  assert.equal(t.campaign.snapshot().zone, 'forecourt');
  assert.deepEqual([t.player.health, t.player.downed], [60, false]);
  assert.deepEqual(gunsOf(t), loaded(cp.weapons));
  assert.ok(cp.weapons.guns.length === 2 && cp.weapons.guns[1].mag < W[cp.weapons.guns[1].id].magSize && cp.weapons.grenades === CONFIG.grenade.start - 1);
  assert.equal(t.part('survivor').boxes, 1);
  assert.deepEqual([t.campaign.snapshot().clock, t.campaign.snapshot().time], [cp.time, 0]);
  // The director's draws, and what lies on the road.
  assert.deepEqual(JSON.parse(JSON.stringify(t.part('road').draws)), { ...draws, items: cp.draws.items });
  assert.deepEqual(t.part('items').lying.map((x) => x.id).sort(), lyingThen);
  assert.deepEqual(t.part('items').taken.slice().sort((a, b) => a - b), cp.taken);
  // The doors: the shutters as stored, the gate open all the way (the motor ran on to its end).
  assert.deepEqual(t.campaign.snapshot().doors.steps, { shutterA: 1, gate: GATE.steps, shutterB: 1, shutterC: 0 });
  assert.equal(t.campaign.chapter.level.doors.gate.step, GATE.steps);
  // The gate's event is over before the first step: no hold, the loudspeaker plays nothing.
  const gate = t.campaign.snapshot().gate;
  assert.deepEqual([gate.state, gate.hold, gate.step, gate.door, gate.remaining, gate.notices, gate.sliding], ['over', false, GATE.steps, GATE.steps, 0, 0, false]);
  assert.deepEqual([t.part('gate').hold, t.part('gate').clock.speaker], [null, false]);
  assert.deepEqual(t.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['beyond', 'resume']]);
  assert.deepEqual(stored(storage).checkpoint, cp, 'resuming writes nothing');
  t.ctx.debug.god = true;
  t.run(40);
  assert.deepEqual(t.of('campaign:notice'), [], 'no notice is played');
  assert.deepEqual(t.of('campaign:gate'), [], 'the gate says nothing: its event was had');
  assert.equal(t.of('campaign:state').some((e) => e.state === 'hold' || e.from === 'hold'), false, 'the director never holds');
  assert.deepEqual([t.campaign.snapshot().gate.state, t.campaign.snapshot().gate.hold], ['over', false]);
  assert.equal(t.campaign.snapshot().guide.id, 'end', 'the goal is the hall');
  assert.equal(stored(storage).checkpoint.id, 'beyond', 'nothing behind is written again');
  // The control box is no longer offered.
  t.put(box.x, box.z + 1);
  t.run(1, { use: true });
  t.input.state.use = false;
  assert.deepEqual([t.campaign.snapshot().use.id, t.campaign.snapshot().gate.state], [null, 'over']);

  // Failing beyond the gate: the next try starts north of the gate, not at the market.
  t.put(beyond.spawn[3].x, beyond.spawn[3].z - 3);
  t.ctx.debug.god = false;
  t.run(0.2);
  t.fell();
  t.run(41);
  assert.equal(t.ended.length, 1);
  assert.deepEqual([t.ended[0].failed, t.ended[0].checkpoint, t.ended[0].downs, t.ended[0].downsAll], [true, 'beyond', 1, 1]);
  assert.deepEqual(t.ended[0].next, { id: 'beyond', zh: PLACE.beyond, en: 'North of the gate', beyond: true, health: 60, clock: cp.time });
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1, downsAll: 1 } });
  t.start({ resume: true });
  assert.deepEqual([t.player.pos.x, t.player.pos.z, t.player.health, t.player.downed], [beyond.spawn[0].x, beyond.spawn[0].z, 60, false]);
  assert.deepEqual([t.campaign.snapshot().gate.state, t.campaign.snapshot().doors.steps.gate, t.part('checkpoint').retries], ['over', GATE.steps, 1]);
  assert.deepEqual(level.checkpoints.map((cp) => cp.id), ['start', 'market', 'beyond', 'hall']);
}));

test('checkpoint: north of the gate is written after the hold too, and never by a body that did not come through the gate; a start at the market finds the gate as a fresh run does', () => alone(() => {
  // The gate never started: whoever stands north of it did not come through it.
  const idle = storageStandIn();
  const a = playedToMarket(idle).s;
  const level = a.campaign.chapter.level;
  const market = level.checkpoints.find((cp) => cp.id === 'market');
  const beyond = level.checkpoints.find((cp) => cp.id === 'beyond');
  const box = level.events.find((e) => e.kind === 'gate');
  a.ctx.debug.god = true;
  a.put(market.spawn[0].x, market.spawn[0].z);
  a.step();
  a.put(beyond.spawn[0].x, beyond.spawn[0].z);
  a.run(1);
  assert.deepEqual([a.part('gate').through(), stored(idle).checkpoint.id, a.campaign.snapshot().gate.state], [false, 'market', 'idle']);

  // The whole hold stood through on the squad's side: the time ends it, the gate stands open, and passing it then is written.
  const storage = storageStandIn();
  const { s } = playedToGate(storage);
  s.run(GATE.steps * GATE.stepTime + GATE.slide + 0.5);
  const gate = s.campaign.snapshot().gate;
  assert.deepEqual([gate.state, gate.hold, gate.ended, gate.door], ['over', false, 'time', GATE.steps]);
  assert.equal(stored(storage).checkpoint.id, 'market');
  s.put(0, beyond.z - 0.6);
  s.step();
  assert.deepEqual([stored(storage).checkpoint.id, stored(storage).checkpoint.doors.gate], ['beyond', GATE.steps]);

  // A start at the market (the first stage's save): the gate shut, its control box offered, the clock idle.
  const fresh = stage({ storage: storageStandIn() });
  fresh.start();
  const t = stage({ storage: idle });
  t.start({ resume: true });
  assert.deepEqual([t.player.pos.x, t.player.pos.z], [market.spawn[0].x, market.spawn[0].z]);
  assert.deepEqual(t.campaign.snapshot().gate, fresh.campaign.snapshot().gate, 'as a fresh run finds it');
  assert.deepEqual([t.campaign.snapshot().gate.state, t.campaign.snapshot().doors.steps.gate, t.part('gate').clock.speaker], ['idle', 0, true]);
  t.ctx.debug.god = true;
  t.put(box.x, box.z + 1);
  t.run(0.3);
  assert.equal(t.campaign.snapshot().use.id, 'gate', 'the control box waits to be used');
}));

test('items: a found gun is in the hand at once and says so, and the reload it interrupts is dropped; a player on the ground keeps the pistol', () => {
  const s = stage();
  s.start();
  const gun = lyingOf(s, 'gun').find((t) => t.zone === 'shelterA');
  // A reload in progress on the pistol.
  s.run(0.8, { fire: true });
  s.run(0.2, { fire: false });
  s.run(0.1, { reloadPressed: true });
  const pistol = s.weapons.current;
  assert.deepEqual([pistol.id, pistol.reloading], ['pistol', true]);
  const fired = pistol.mag;
  s.put(gun.x, gun.z + 1);
  s.step();
  const take = s.of('campaign:take').filter((e) => e.kind === 'gun');
  assert.deepEqual([take.length, take[0].gun, take[0].inHand], [1, gun.gun, true]);
  assert.equal(s.weapons.current.id, gun.gun, 'in the hand in the step it was taken');
  assert.deepEqual([pistol.reloading, pistol.reloadLeft, pistol.mag], [false, 0, fired], 'the pistol\'s reload was dropped, as a change of guns drops it');
  s.run(CONFIG.switchTime + 2);
  assert.deepEqual([s.weapons.current.id, pistol.reloading, pistol.mag], [gun.gun, false, fired], 'and stays dropped');

  // A gun of a kind that is carried already is ammunition: nothing changes hands, and nothing is said of the hand.
  const u = stage();
  u.start();
  const same = lyingOf(u, 'gun').find((t) => t.zone === 'shelterA');
  u.weapons.unlock(same.gun);
  u.run(CONFIG.switchTime + 0.2, { switchTo: 0 });
  assert.equal(u.weapons.current.id, 'pistol');
  u.put(same.x, same.z + 1);
  u.step();
  const again = u.of('campaign:take').filter((e) => e.kind === 'gun');
  assert.deepEqual([again.length, 'inHand' in again[0], u.weapons.current.id], [1, false, 'pistol']);

  // On the ground the pistol is the only gun: the found one is carried, and comes out by its key after standing.
  const d = stage();
  d.start();
  const lying = lyingOf(d, 'gun').find((t) => t.zone === 'shelterA');
  d.part('survivor').takeBox();
  d.fell();
  d.put(lying.x, lying.z + 1);
  d.step();
  const down = d.of('campaign:take').filter((e) => e.kind === 'gun');
  assert.deepEqual([down.length, 'inHand' in down[0], d.weapons.current.id], [1, false, 'pistol']);
  assert.equal(d.weapons.slots.find((w) => w.id === lying.gun).unlocked, true, 'it is carried');
  d.run(R.box.time + 0.2, { heal: true });
  d.run(0.5, { heal: false });
  assert.deepEqual([d.player.downed, d.weapons.current.id], [false, 'pistol']);
  d.run(CONFIG.switchTime + 0.2, { switchTo: CONFIG.weaponOrder.indexOf(lying.gun) });
  assert.equal(d.weapons.current.id, lying.gun);
});

/** Is a body of that zombie clear of every solid of the level and on ground bodies walk on? */
function standsWell(s, z) {
  const world = s.ctx.world;
  for (const c of world.colliders) {
    if (!c.solid || c.active === false || c.minY >= z.height || c.maxY <= 0.05) continue;
    const dx = Math.max(c.minX - z.pos.x, 0, z.pos.x - c.maxX);
    const dz = Math.max(c.minZ - z.pos.z, 0, z.pos.z - c.maxZ);
    if (Math.hypot(dx, dz) < z.radius - 1e-6) return false;
  }
  return s.ctx.nav.isWalkable(z.pos.x, z.pos.z);
}

test('standing up clears a space: five infected around a downed player are moved 2.5 m straight away and do not strike for 1.5 s; the event says how many and how long', () => alone(() => {
  assert.deepEqual(R.stand, { shove: 3, push: 2.5, calm: 1.5, grace: 1.5, glide: 0.2 });
  const s = stage();
  s.start();
  // On the open road, with the shutter never raised: the director rests, and nothing comes but what is put here.
  s.put(0, -22);
  s.part('survivor').takeBox();
  const horde = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    horde.push(s.ctx.zombies.spawn(i === 3 ? 'runner' : 'walker', Math.cos(a) * 1.6, -22 + Math.sin(a) * 1.6));
  }
  // One more stands 6 m off (held there: it is asleep), and is none of the standing-up's business.
  const far = s.ctx.zombies.spawn('walker', 0, -28, undefined, { rise: false, dormant: true });
  assert.ok(horde.every(Boolean) && far);
  s.run(2.5);
  s.fell();
  assert.equal(s.player.downed, true);
  s.run(R.box.time - 0.1, { heal: true });
  assert.equal(s.player.downed, true);
  assert.ok(s.of('campaign:downhit').length > 0, 'they were at the player while the box was used');
  const dist = (z) => Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z);
  const before = horde.map((z) => ({ d: dist(z), x: z.pos.x, z: z.pos.z }));
  assert.ok(before.every((b) => b.d < 1.5), `all five at arm's length: ${before.map((b) => b.d.toFixed(2))}`);
  const farAt = [far.pos.x, far.pos.z];
  let n = 0;
  while (s.player.downed && n++ < 30) s.step();
  assert.equal(s.player.downed, false);
  const stand = s.of('campaign:stand');
  assert.deepEqual([stand.length, stand[0].by, stand[0].shoved, stand[0].grace, stand[0].health], [1, 'box', 5, 1.5, R.liftHealth]);
  assert.equal(s.campaign.snapshot().survivor.grace, 1.5);
  const hits = s.of('campaign:downhit').length;
  // They travel for a fifth of a second, each along its own line away from the player.
  s.run(R.stand.glide + 0.05);
  horde.forEach((z, i) => {
    const b = before[i];
    const moved = Math.hypot(z.pos.x - b.x, z.pos.z - b.z);
    assert.ok(Math.abs(moved - R.stand.push) < 0.2, `infected ${i} moved ${moved} m`);
    assert.ok(Math.abs(dist(z) - (b.d + R.stand.push)) < 0.2, `infected ${i}: ${b.d} m, then ${dist(z)} m`);
    // Straight away: the line from the player through where it stood.
    const ux = (b.x - s.player.pos.x) / b.d;
    const uz = (b.z - s.player.pos.z) / b.d;
    const off = Math.abs((z.pos.x - b.x) * -uz + (z.pos.z - b.z) * ux);
    assert.ok(off < 0.15, `infected ${i} left its line by ${off} m`);
    assert.equal(standsWell(s, z), true, `infected ${i} stands well`);
    assert.equal(z.alive, true);
  });
  assert.deepEqual([far.pos.x, far.pos.z, far.dormant], [...farAt, true], 'the one 6 m off was not touched');
  // For 1.5 s none of them strikes, and nothing harms the player.
  const health = s.player.health;
  let struck = false;
  for (let i = 0; i < Math.round((R.stand.calm - R.stand.glide - 0.05) / STEP) - 1; i++) {
    s.step();
    if (horde.some((z) => z.state === 'attack')) struck = true;
  }
  assert.equal(struck, false, 'no blow begins in the calm');
  assert.ok(s.player.health >= health, 'no harm in the grace');
  assert.equal(s.of('campaign:downhit').length, hits);
  assert.equal(s.of('campaign:down').length, 1);
  // They are still infected: after the calm they come and strike again.
  s.run(4);
  assert.ok(s.player.health < health || s.player.downed, 'after the calm they strike again');
}));

test('standing up: an infected against a wall stops at the wall, and one with a wall behind the player\'s back is not pushed through anything; nobody ends inside a solid or off the ground', () => alone(() => {
  const s = stage();
  s.start();
  // In the shop, 1.9 m from its east wall (x 6.5): one infected between the player and the wall, one on the open side.
  s.put(4.6, 16.5);
  s.part('survivor').takeBox();
  const walled = s.ctx.zombies.spawn('walker', 5.75, 16.5, undefined, { rise: false });
  const open = s.ctx.zombies.spawn('walker', 3.4, 16.5, undefined, { rise: false });
  s.fell();
  s.run(R.box.time - 0.1, { heal: true });
  const at = { walled: walled.pos.x, open: open.pos.x };
  assert.ok(Math.abs(walled.pos.x - s.player.pos.x) < 1.5 && walled.pos.x > s.player.pos.x, `the walled one at x ${walled.pos.x}`);
  let n = 0;
  while (s.player.downed && n++ < 30) s.step();
  assert.equal(s.of('campaign:stand')[0].shoved, 2);
  s.run(R.stand.glide + 0.05);
  // The wall's face is at x 6.5. The body went toward it and stopped where the ground bodies walk on
  // ends, short of the wall: one more step of its travel would have left that ground or met the wall.
  assert.ok(walled.pos.x > at.walled && walled.pos.x <= 6.5 - walled.radius + 1e-6, `x ${at.walled} -> ${walled.pos.x}, radius ${walled.radius}`);
  assert.ok(walled.pos.x - at.walled < R.stand.push - 1, `moved ${walled.pos.x - at.walled} m`);
  assert.equal(standsWell(s, walled), true);
  assert.ok(!s.ctx.nav.isWalkable(walled.pos.x + 0.1, walled.pos.z) || walled.pos.x + 0.1 + walled.radius > 6.5, 'it went as far as it could');
  assert.ok(Math.abs(walled.pos.z - 16.5) < 0.2, 'and not sideways');
  // The other had room: the whole push.
  assert.ok(Math.abs((at.open - open.pos.x) - R.stand.push) < 0.2, `moved ${at.open - open.pos.x} m`);
  assert.equal(standsWell(s, open), true);
  // Held at arm's length by the wall, it still does not strike until the calm is over.
  let first = -1;
  const t0 = s.campaign.snapshot().time;
  for (let i = 0; i < 240 && first < 0; i++) {
    s.step();
    if (walled.state === 'attack') first = s.campaign.snapshot().time - t0 + R.stand.glide + 0.05;
  }
  assert.ok(first >= R.stand.calm - 2 * STEP, `its first blow began ${first} s after the player stood`);
  assert.ok(first < 3.5, 'and it does strike again');

  // Every direction at once, hard against the corner of the shop: all stay on the ground they could walk on.
  const c = stage();
  c.start();
  c.put(5.6, 17.6);
  c.part('survivor').takeBox();
  const ring = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const x = 5.6 + Math.cos(a) * 0.5;
    const z = 17.6 + Math.sin(a) * 0.5;
    ring.push(c.ctx.zombies.spawn('walker', x, z, undefined, { rise: false }));
  }
  c.fell();
  c.run(R.box.time - 0.1, { heal: true });
  // Pressed into the corner by each other, some stand on the margin along a wall that the path
  // grid does not count as ground. Those that stand on ground stay on ground; none enters a solid.
  const clear = (z) => { const on = c.ctx.nav.isWalkable; c.ctx.nav.isWalkable = () => true; const ok = standsWell(c, z); c.ctx.nav.isWalkable = on; return ok; };
  let k = 0;
  while (c.player.downed && k++ < 30) c.step();
  assert.equal(c.player.downed, false);
  assert.equal(c.of('campaign:stand')[0].shoved, 6);
  let onGround = ring.map((z) => c.ctx.nav.isWalkable(z.pos.x, z.pos.z));
  assert.ok(onGround.some(Boolean), 'some of them stand on ground the grid knows');
  for (let i = 0; i < 30; i++) {
    c.step();
    ring.forEach((z, j) => {
      assert.equal(clear(z), true, `inside a solid at (${z.pos.x}, ${z.pos.z})`);
      const b = c.campaign.chapter.level.bounds;
      assert.ok(z.pos.x > b.minX && z.pos.x < b.maxX && z.pos.z > b.minZ && z.pos.z < b.maxZ);
      // For the fifth of a second of the travel: who was on the ground is on the ground.
      if (i < Math.round(R.stand.glide / STEP) && onGround[j]) assert.equal(c.ctx.nav.isWalkable(z.pos.x, z.pos.z), true, `off the ground at (${z.pos.x}, ${z.pos.z})`);
    });
    if (i < Math.round(R.stand.glide / STEP)) onGround = ring.map((z) => c.ctx.nav.isWalkable(z.pos.x, z.pos.z));
  }
}));

test('standing up: the push takes what is awake within 3 m and nothing else: one 2.5 m off is moved and one 3.5 m off is not, a sleeper at arm\'s length stays where it sleeps, and a solid stops a body by itself', () => alone(() => {
  const s = stage();
  s.start();
  s.put(0, -22);
  s.part('survivor').takeBox();
  const inside = s.ctx.zombies.spawn('walker', 6, -22, undefined, { rise: false });
  const outside = s.ctx.zombies.spawn('walker', -6, -22, undefined, { rise: false });
  // Asleep at arm's length (put there directly: no Stander of the road, so nothing but a blow would wake it).
  const sleeper = s.ctx.zombies.spawn('walker', 0, -23, undefined, { rise: false, dormant: true });
  assert.ok(inside && outside && sleeper);
  s.fell();
  s.run(R.box.time - 0.1, { heal: true });
  assert.equal(s.player.downed, true);
  // Just before the player stands: one 2.5 m to the east, one 3.5 m to the west.
  const px = s.player.pos.x;
  const pz = s.player.pos.z;
  inside.pos.x = px + 2.5; inside.pos.z = pz;
  outside.pos.x = px - 3.5; outside.pos.z = pz;
  const asleepAt = [sleeper.pos.x, sleeper.pos.z, sleeper.state];
  let n = 0;
  let at = null;
  while (s.player.downed && n++ < 30) { at = { inside: inside.pos.x, outside: outside.pos.x }; s.step(); }
  assert.equal(s.player.downed, false);
  assert.ok(px + 2.5 - at.inside < 0.4 && at.outside - (px - 3.5) < 0.4, `where they stood when the player rose: ${at.inside - px} m and ${px - at.outside} m`);
  assert.ok(at.inside - px <= R.stand.shove && px - at.outside > R.stand.shove);
  assert.equal(s.of('campaign:stand')[0].shoved, 1, 'the one within 3 m, and neither the one beyond nor the sleeper');
  s.run(R.stand.glide + 0.05);
  assert.ok(Math.abs((inside.pos.x - at.inside) - R.stand.push) < 0.35, `the one 2.5 m off moved ${inside.pos.x - at.inside} m away`);
  assert.ok(outside.pos.x >= at.outside - 1e-9 && outside.pos.x - at.outside < 0.5, `the one 3.5 m off was not pushed: it came ${outside.pos.x - at.outside} m nearer on its own feet`);
  assert.deepEqual([sleeper.pos.x, sleeper.pos.z, sleeper.state, sleeper.dormant], [...asleepAt, true], 'the sleeper stands where it stood, asleep');

  // A solid stops a pushed body by itself: with every place counted as ground bodies walk on, the
  // one between the player and the shop's east wall (its face at x 6.5) still ends clear of the wall.
  const w = stage();
  w.start();
  w.put(4.6, 16.5);
  w.part('survivor').takeBox();
  const walled = w.ctx.zombies.spawn('walker', 5.75, 16.5, undefined, { rise: false });
  w.fell();
  w.run(R.box.time - 0.1, { heal: true });
  const from = walled.pos.x;
  const nav = w.ctx.nav;
  const isWalkable = nav.isWalkable;
  nav.isWalkable = () => true;
  // Read where the push itself has put the body, before the horde's own step (which would set a
  // body that stands in a wall beside it again): the push alone must never put it there.
  const horde = w.ctx.zombies;
  const update = horde.update;
  let most = -Infinity;
  horde.update = (dt) => { most = Math.max(most, walled.pos.x); return update.call(horde, dt); };
  try {
    let k = 0;
    while (w.player.downed && k++ < 30) w.step();
    assert.equal(w.of('campaign:stand')[0].shoved, 1);
    for (let i = 0; i < Math.round((R.stand.glide + 0.05) / STEP); i++) w.step();
  } finally {
    nav.isWalkable = isWalkable;
    horde.update = update;
  }
  assert.ok(most <= 6.5 - walled.radius + 1e-6, `the push put it inside the wall: x ${most} (radius ${walled.radius})`);
  assert.ok(walled.pos.x > from && walled.pos.x - from < R.stand.push - 1, `it went toward the wall and stopped at it: ${walled.pos.x - from} m`);
}));

test('standing up: the grace ends on time: a blow 0.1 s before its end does nothing, one 0.1 s after it harms; a start gives no grace', () => {
  const s = stage();
  s.start();
  // No grace at the start of a run: a blow harms from the first step.
  assert.equal(s.campaign.snapshot().survivor.grace, 0);
  assert.equal(s.player.damage(5, null, 'acid'), 5);
  s.part('survivor').takeBox();
  s.fell();
  s.run(R.box.time - 0.1, { heal: true });
  let n = 0;
  while (s.player.downed && n++ < 30) s.step();
  s.input.state.heal = false;
  const t0 = s.campaign.snapshot().time;
  const since = () => s.campaign.snapshot().time - t0;
  assert.deepEqual([s.player.downed, s.player.health, s.campaign.snapshot().survivor.grace], [false, 25, 1.5]);
  // Every kind of harm, at once and through the grace.
  for (const kind of ['melee', 'acid', 'explosion']) assert.equal(s.player.damage(40, null, kind), 0, kind);
  s.run(R.stand.grace - 0.1);
  assert.ok(Math.abs(since() - 1.4) < 1e-6);
  assert.ok(Math.abs(s.campaign.snapshot().survivor.grace - 0.1) < 1e-6, `grace left ${s.campaign.snapshot().survivor.grace}`);
  assert.equal(s.player.damage(10, null, 'acid'), 0, 'at 1.4 s nothing harms');
  assert.deepEqual([s.player.health, s.player.downed, s.of('campaign:down').length], [25, false, 1]);
  s.run(0.2);
  assert.ok(Math.abs(since() - 1.6) < 1e-6);
  assert.equal(s.campaign.snapshot().survivor.grace, 0);
  assert.equal(s.player.damage(10, null, 'acid'), 10, 'at 1.6 s a blow harms');
  assert.equal(s.player.health, 15);
  // And the next blow that would kill puts the player down again, as ever.
  s.fell();
  assert.deepEqual([s.player.downed, s.of('campaign:down').length], [true, 2]);
  // A run started again in the grace starts without it.
  const t = stage();
  t.start();
  t.part('survivor').takeBox();
  t.fell();
  t.run(R.box.time + 0.2, { heal: true });
  assert.ok(t.campaign.snapshot().survivor.grace > 1);
  t.start();
  assert.equal(t.campaign.snapshot().survivor.grace, 0);
  assert.equal(t.player.damage(5, null, 'acid'), 5);
});

// ---- down: the box in reach, and giving up ----------------------------------------------------------------

test('down: reach is null on the feet; on the ground it names the nearest box the crawl can still get to, by the metres of the way and with the way to crawl', () => {
  assert.deepEqual([R.reachShare, R.reachBeat, R.giveUpTime, R.crawlSpeed], [0.85, 1, 1.5, 0.8]);
  const s = stage();
  s.start();
  assert.equal(s.campaign.snapshot().survivor.reach, null);
  const box = lyingOf(s, 'box').find((t) => t.zone === 'shelterA');
  // In the shop, 3 m east of the table's box, nothing between: 40 s on the bar reach 27.2 m.
  s.put(box.x + 3, box.z + 0.5);
  s.run(0.3);
  s.fell();
  let reach = s.campaign.snapshot().survivor.reach;
  assert.ok(reach && reach.box, 'known in the step the player went down');
  assert.deepEqual([reach.box.x, reach.box.z], [box.x, box.z]);
  const straight = Math.hypot(box.x - s.player.pos.x, box.z - s.player.pos.z);
  assert.ok(reach.box.metres >= straight - 0.6 && reach.box.metres < straight + 1.5, `${reach.box.metres} m of the way, ${straight} m straight`);
  // The bearing is the yaw of a view that looks at it: 0 looks along -z, positive turns left.
  const toBox = Math.atan2(-(box.x - s.player.pos.x), -(box.z - s.player.pos.z));
  assert.ok(Math.abs(reach.box.bearing - toBox) < 1e-9, `bearing ${reach.box.bearing}, the box at ${toBox}`);
  assert.deepEqual(reach.giveUp, { offered: false, ring: 0 });
  // Looking that way and crawling forward takes the body to it: taken on the way, and then it is no box in reach.
  s.player.yaw = reach.box.bearing;
  const took = (() => { for (let i = 0; i < 600; i++) { s.run(STEP, { moveY: 1 }); if (s.part('survivor').boxes === 1) return (i + 1) * STEP; } return -1; })();
  assert.ok(took > 0 && took < (straight - R.takeRadius) / R.crawlSpeed + 1, `taken after ${took} s of crawling`);
  reach = s.campaign.snapshot().survivor.reach;
  assert.deepEqual([reach.box, reach.giveUp.offered], [null, false], 'a box is carried: none is looked for, and giving up is not offered');
  // Used, the player stands: reach is null again.
  s.run(R.box.time + 0.2, { moveY: 0, heal: true });
  assert.deepEqual([s.player.downed, s.campaign.snapshot().survivor.reach], [false, null]);

  // Round a wall: the metres are those of the way, not of the straight line through the wall.
  const w = stage();
  w.start();
  const b = lyingOf(w, 'box').find((t) => t.zone === 'shelterA');
  w.campaign.setDoor('shutterA', 1);
  // Outside the shop, west of its door, against the front wall: the box is 2.8 m off through the wall.
  w.put(-5, 5.8);
  w.run(0.5);
  w.fell();
  const r = w.campaign.snapshot().survivor.reach;
  const line = Math.hypot(b.x - w.player.pos.x, b.z - w.player.pos.z);
  assert.ok(r.box && r.box.x === b.x, 'it is in reach, by the door');
  assert.ok(line < 4.5 && r.box.metres > line + 3, `${r.box.metres} m of the way round, ${line} m through the wall`);
  // The way to crawl is not into the wall: it leads toward the door, east of the player.
  const heading = { x: -Math.sin(r.box.bearing), z: -Math.cos(r.box.bearing) };
  assert.ok(heading.x > 0.5, `crawl toward the door: heading (${heading.x}, ${heading.z})`);
  assert.equal(w.ctx.nav.hasLineOfSight(w.player.pos.x, w.player.pos.z, w.player.pos.x + heading.x * 2, w.player.pos.z + heading.z * 2), true, 'the first two metres that way are open ground');
});

test('down: a box in reach no longer counts when the time left is too short for the crawl; the answer is worked out once a second', () => {
  const s = stage();
  s.start();
  const box = lyingOf(s, 'box').find((t) => t.zone === 'shelterA');
  s.put(box.x + 9, box.z + 4);
  s.run(0.3);
  s.fell();
  const first = s.campaign.snapshot().survivor.reach;
  const metres = first.box.metres;
  assert.ok(metres > 8 && metres < 12, `${metres} m of the way`);
  assert.equal(first.giveUp.offered, false);
  // The crawl covers crawlSpeed x reachShare metres for every second left: the box counts while the bar holds more than this.
  const needs = metres / (R.crawlSpeed * R.reachShare);
  const bar = () => s.campaign.snapshot().survivor.bar;
  s.run(40 - needs - 1.5);
  assert.ok(bar() > needs && s.campaign.snapshot().survivor.reach.box, `with ${bar()} s left it is still in reach (it needs ${needs})`);
  assert.equal(s.campaign.snapshot().survivor.reach.giveUp.offered, false);
  // The use control does nothing new while a box is in reach.
  s.run(1, { use: true });
  s.input.state.use = false;
  assert.deepEqual([s.campaign.snapshot().survivor.reach.giveUp.ring, s.of('campaign:giveup').length, s.player.alive], [0, 0, true]);
  s.run(1.7);
  assert.ok(bar() < needs);
  const late = s.campaign.snapshot().survivor.reach;
  assert.deepEqual([late.box, late.giveUp.offered], [null, true], `with ${bar()} s left the box is out of reach, and giving up is offered`);
  assert.ok(Math.hypot(box.x - s.player.pos.x, box.z - s.player.pos.z) < metres + 0.5, 'the box has not moved, the time has run');

  // Once a second: a box that comes to lie beside the player is seen at the next beat, not sooner.
  const t = stage();
  t.start();
  t.put(0, -30);
  t.run(0.3);
  t.fell();
  assert.deepEqual(t.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: true, ring: 0 } });
  const k = t.campaign.chapter.level.spots.item.findIndex((spot) => spot.tier === 'need' && spot.zone === 'checkpoint');
  const spot = t.campaign.chapter.level.spots.item[k];
  t.put(spot.x + 2.5, spot.z);
  t.run(0.2);                                        // the beat's own phase: 0.2 s into it
  t.events.emit('campaign:item', { spot: k, item: 'box' });
  t.run(0.5);
  assert.deepEqual([t.part('items').lying.some((x) => x.spot === k && x.kind === 'box'), t.campaign.snapshot().survivor.reach.box], [true, null], 'it lies there, and the last look was before it');
  t.run(0.5);
  const seen = t.campaign.snapshot().survivor.reach;
  assert.deepEqual([seen.box.x, seen.box.z, seen.giveUp.offered], [spot.x, spot.z, false], 'the next look finds it');
  // Looking costs the path fields nothing: it reads the field the frame keeps for the player (the
  // metres, the direction, the line of sight), and sets no target and builds no grid.
  const p = stage();
  p.start();
  p.campaign.setDoor('shutterA', 1);
  p.put(-5, 5.8);                                    // outside the shop: the way to the table's box goes round by the door
  p.run(0.5);
  const real = p.ctx.nav;
  const asked = new Set();
  p.ctx.nav = new Proxy(real, { get: (o, key) => { asked.add(key); return o[key]; } });
  const before = JSON.stringify(p.campaign.chapter.fields.stats);
  p.fell();                                          // the first look happens in the blow's own call: no step runs
  p.ctx.nav = real;
  assert.ok(p.campaign.snapshot().survivor.reach.box, 'a box was found');
  assert.deepEqual([...asked].sort(), ['distanceTo', 'hasLineOfSight', 'sampleDir']);
  assert.equal(JSON.stringify(p.campaign.chapter.fields.stats), before, 'the fields\' own counts did not move');
  assert.ok(Object.keys(p.campaign.chapter.fields.stats).length > 0);
});

test('down: with a box carried no other box is looked for, though one lies in reach; a try is not given up on a look that is a second old', () => {
  // A box carried, and the table's box 3 m off: the down view names no box (the carried one is the way up).
  const s = stage();
  s.start();
  const box = lyingOf(s, 'box').find((t) => t.zone === 'shelterA');
  s.part('survivor').takeBox();
  s.put(box.x + 3, box.z + 0.5);
  s.run(0.3);
  s.fell();
  assert.deepEqual(s.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: false, ring: 0 } });
  s.run(R.reachBeat + 0.2);
  assert.deepEqual(s.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: false, ring: 0 } }, 'nor at the next look');
  assert.ok(lyingOf(s, 'box').some((t) => t.x === box.x && t.z === box.z), 'the table\'s box lies there all the while');

  // Giving up is offered, the use control is held, and 1.1 s into the hold (a tenth of a second after the
  // last look) a box comes to lie 2.5 m away. The ring would be full 0.4 s later, before the next look:
  // the reach is looked at again in that step, the offer is taken back and the try goes on.
  const t = stage();
  t.start();
  const k = t.campaign.chapter.level.spots.item.findIndex((spot) => spot.tier === 'need' && spot.zone === 'checkpoint');
  const spot = t.campaign.chapter.level.spots.item[k];
  t.put(spot.x + 2.5, spot.z);
  t.run(0.3);
  t.fell();
  assert.deepEqual(t.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: true, ring: 0 } });
  t.run(1.1, { use: true });
  const ring = t.campaign.snapshot().survivor.reach.giveUp.ring;
  assert.ok(ring > 0.7 && ring < 0.76, `ring ${ring}`);
  t.events.emit('campaign:item', { spot: k, item: 'box' });
  t.run(0.2, { use: true });
  assert.deepEqual([t.campaign.snapshot().survivor.reach.box, t.campaign.snapshot().survivor.reach.giveUp.offered], [null, true], 'not yet seen: the last look was before it');
  t.run(0.3, { use: true });
  const seen = t.campaign.snapshot().survivor.reach;
  assert.deepEqual([t.of('campaign:giveup').length, t.player.alive, t.ended.length], [0, true, 0], 'the try was not given up');
  assert.deepEqual([seen.box && seen.box.x, seen.box && seen.box.z, seen.giveUp.offered, seen.giveUp.ring], [spot.x, spot.z, false, 0]);
  // Held on, the control gives nothing up while the box is in reach.
  t.run(2, { use: true });
  assert.deepEqual([t.of('campaign:giveup').length, t.player.alive], [0, true]);
  t.input.state.use = false;
});

test('down: giving up is offered only with no box carried, none in reach and nobody standing; the use control held 1.5 s gives the try up, and letting go empties the ring', () => {
  const s = stage();
  s.start();
  s.put(0, -30);
  s.run(0.3);
  // 1. A box is carried: not offered, and the use control does nothing new.
  s.part('survivor').takeBox();
  s.fell();
  assert.deepEqual(s.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: false, ring: 0 } });
  s.run(2, { use: true });
  assert.deepEqual([s.campaign.snapshot().survivor.reach.giveUp.ring, s.of('campaign:giveup').length, s.player.downed, s.player.alive], [0, 0, true, true]);
  s.input.state.use = false;
  // 2. Somebody else stands (milestone 2's squad joins the rules' records): not offered while they could lift.
  const records = s.part('survivor').records;
  const mate = { ...records[0], id: 'mate', human: false, health: 100, down: false, dead: false, bar: 30, barMax: 40, act: null };
  // The box is gone (used on the way, say): put the record's count to nothing as the rules would.
  records[0].boxes = 0;
  records.push(mate);
  try {
    s.run(0.1);
    assert.deepEqual(s.campaign.snapshot().survivor.reach.giveUp, { offered: false, ring: 0 }, 'a standing mate');
    s.run(1, { use: true });
    assert.equal(s.campaign.snapshot().survivor.reach.giveUp.ring, 0);
    // (A mate who is on the ground too is everybody on the ground at once: that try is lost
    // there and then, H-4, and nothing is offered. test/campaign-squadlife.test.js has it.)
    mate.dead = true;
    s.run(STEP);
    assert.equal(s.campaign.snapshot().survivor.reach.giveUp.offered, true, 'the mate is dead');
    mate.dead = false;
    s.run(STEP);
    assert.equal(s.campaign.snapshot().survivor.reach.giveUp.offered, false);
  } finally {
    records.length = 1;
    s.input.state.use = false;
  }
  s.run(0.1);
  // 3. No box carried, none in reach (the road's nearest lies in the shop, behind the shut shutter), alone: offered.
  assert.deepEqual(s.campaign.snapshot().survivor.reach, { box: null, giveUp: { offered: true, ring: 0 } });
  // The ring rises with the hold: half way after 0.75 s.
  s.run(0.75, { use: true });
  assert.ok(Math.abs(s.campaign.snapshot().survivor.reach.giveUp.ring - 0.5) < 0.02, `ring ${s.campaign.snapshot().survivor.reach.giveUp.ring}`);
  assert.equal(s.of('campaign:giveup').length, 0);
  // Letting go empties it at once; held again it starts from nothing.
  s.run(STEP, { use: false });
  assert.equal(s.campaign.snapshot().survivor.reach.giveUp.ring, 0);
  s.run(1.4, { use: true });
  assert.ok(s.campaign.snapshot().survivor.reach.giveUp.ring > 0.9 && s.player.alive && s.ended.length === 0);
  // A pause empties it too.
  s.events.emit('game:pause', {});
  s.step();
  assert.ok(s.campaign.snapshot().survivor.reach.giveUp.ring < 0.05);
  const bar = s.campaign.snapshot().survivor.bar;
  assert.ok(bar > 30, `far from its end: ${bar} s on the bar`);
  // Held to the end: the try is given up at once, long before the bar is empty.
  const heardBefore = s.heard.length;
  s.run(1.5, { use: true });
  assert.equal(s.of('campaign:giveup').length, 1);
  assert.deepEqual(s.of('campaign:giveup')[0], {});
  assert.deepEqual([s.player.alive, s.ended.length, s.ended[0].failed, s.ended[0].downs], [false, 1, true, 1]);
  const order = s.heard.slice(heardBefore).map((h) => h.name).filter((n) => ['campaign:giveup', 'campaign:dead', 'player:died'].includes(n));
  assert.deepEqual(order, ['campaign:giveup', 'campaign:dead', 'player:died'], 'said before the run fails');
  assert.equal(s.campaign.snapshot().state, 'failed');
  assert.deepEqual([s.ended[0].next.id, s.ended[0].next.beyond, s.ended[0].next.health, s.ended[0].next.clock], ['start', false, 100, 0]);
  s.input.state.use = false;

  // The bots do not give up: on the ground with nothing to hope for, both lie there until the bar is empty.
  for (const kind of ['shooter', 'idle']) {
    const b = stage();
    b.start();
    b.put(0, -30);
    b.run(0.3);
    b.fell();
    assert.equal(b.campaign.snapshot().survivor.reach.giveUp.offered, true);
    b.play(kind, 20);
    assert.deepEqual([b.of('campaign:giveup').length, b.ended.length], [0, 0], kind);
    b.play(kind, 22);
    assert.deepEqual([b.of('campaign:giveup').length, b.of('campaign:dead').length, b.ended.length, b.ended[0].failed], [0, 1, 1, true], kind);
  }
});

// ---- the result across retries --------------------------------------------------------------------------

test('result: the times down of every try are kept across retries and carried by a checkpoint; a failed run says where the next try starts; begun anew or finished, the count is cleared', () => alone(() => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  // Down once before the market, up by the own box, then past the door: the checkpoint carries it.
  s.fell();
  s.run(R.box.time + 0.2, { heal: true });
  s.run(R.stand.grace + 0.1, { heal: false });
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const cp = stored(storage).checkpoint;
  assert.deepEqual([cp.id, cp.tally], ['market', { downs: 1, retries: 0, downsAll: 1 }]);
  assert.equal(s.campaign.snapshot().checkpoint.downsAll, 1);
  // Try 1 fails beyond the door after going down once more.
  s.put(market.spawn[0].x, market.spawn[0].z - 8);
  s.run(0.2);
  s.fell();
  s.run(26);
  assert.deepEqual([s.ended.length, s.ended[0].failed, s.ended[0].downs, s.ended[0].downsAll, s.ended[0].retries], [1, true, 2, 2, 0]);
  assert.deepEqual(s.ended[0].next, { id: 'market', zh: PLACE.market, en: 'Market north door', beyond: true, health: 60, clock: cp.time });
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 1, retries: 1, downsAll: 2 }, 'the lost try\'s time down stays in the save');
  // Try 2 starts at the market with the line's own count, and every try's beside it.
  s.start({ resume: true });
  assert.deepEqual([s.campaign.snapshot().survivor.downs, s.campaign.snapshot().checkpoint.downsAll, s.campaign.snapshot().checkpoint.retries], [1, 2, 1]);
  s.run(0.5);
  s.fell();
  s.run(26);
  assert.deepEqual([s.ended.length, s.ended[1].downs, s.ended[1].downsAll, s.ended[1].retries], [2, 2, 3, 1]);
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 1, retries: 2, downsAll: 3 });
  // Try 3 is given up from the pause screen while on the ground: its time down counts as a failed try's does.
  s.start({ resume: true });
  s.run(0.5);
  s.fell();
  s.run(1);
  s.start({ resume: true, retry: true });
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 1, retries: 3, downsAll: 4 });
  assert.deepEqual([s.campaign.snapshot().survivor.downs, s.campaign.snapshot().checkpoint.downsAll], [1, 4]);
  assert.equal(s.ended.length, 2, 'giving a run up is no end of a chapter');
  // Leaving for the title and continuing on a new page counts nothing.
  s.run(0.5);
  s.fell();
  s.toWave();
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 1, retries: 3, downsAll: 4 });
  assert.deepEqual([t.campaign.snapshot().survivor.downs, t.campaign.snapshot().checkpoint.downsAll], [1, 4]);
  // A checkpoint written on this try carries the count on.
  assert.equal(t.part('checkpoint').write('market'), true);
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 1, retries: 3, downsAll: 4 });
  // Arriving: the result has both counts, the chapter is done, and the title can read its best time without building anything.
  assert.equal(t.campaign.record('c1'), null, 'never finished yet');
  t.run(2);
  t.campaign.finish();
  const result = t.ended[0];
  assert.deepEqual([result.done, result.downs, result.downsAll, result.retries, 'next' in result], [true, 1, 4, 3, false]);
  assert.equal(stored(storage).checkpoint, null);
  assert.deepEqual(stored(storage).chapters.c1, { done: true, lamps: 1, time: result.time, best: result.time, end: 'bus' });
  const fresh = stage({ storage });
  assert.deepEqual(fresh.campaign.record('c1'), { done: true, best: result.time, lamps: 1 });
  assert.equal(fresh.campaign.chapter, null, 'no chapter was built to say so');
  assert.equal(fresh.campaign.record('c7'), null);
  // Begun anew: the count starts from nothing; finished faster, the best time is the least.
  fresh.start();
  assert.deepEqual(stored(storage).checkpoint.tally, { downs: 0, retries: 0, downsAll: 0 });
  fresh.put(0, -10);
  fresh.run(1);
  fresh.campaign.finish();
  assert.deepEqual([fresh.ended[0].downs, fresh.ended[0].downsAll, fresh.ended[0].retries], [0, 0, 0]);
  assert.ok(fresh.ended[0].time < result.time);
  assert.deepEqual(fresh.campaign.record('c1'), { done: true, best: fresh.ended[0].time, lamps: 1 });
  // A slower run after it does not replace the best.
  const slow = playedToMarket(storage).s;
  slow.put(0, -10);
  slow.run(5);
  slow.campaign.finish();
  assert.ok(slow.ended[0].time > fresh.ended[0].time);
  assert.deepEqual(slow.campaign.record('c1'), { done: true, best: fresh.ended[0].time, lamps: 1 });
}));

// ---- a save of the preview ---------------------------------------------------------------------------------

// Two saves as the preview wrote them: the build of commit b75bf60, played by this file's own stage
// harness against that commit's code (the script is kept with the stage's report). `market`: past the
// market's north door 98.5 s into the chapter, hurt to 27, down once on the way, one retry counted, a
// found gun, a box, one grenade thrown, three coach lines shown. `start`: the chapter finished once
// in 150 s and begun again. Neither has `downsAll` in its tally or `best` in its chapter.
const PREVIEW = {
  market: "{\"v\":1,\"chapters\":{},\"checkpoint\":{\"chapter\":\"c1\",\"id\":\"market\",\"time\":98.4999999999957,\"draws\":{\"guns\":[\"smg\",\"rifle\",\"sniper\"],\"standers\":[\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",\"walker\",\"runner\",null,\"walker\",null,\"walker\",\"runner\",\"runner\",\"walker\",null,\"walker\",\"walker\",\"walker\",null,\"walker\",null,null,\"walker\",\"walker\",null,null,null,\"runner\",null,null,\"walker\",null,null,\"walker\",\"walker\",\"walker\",null,null,null,\"walker\"],\"items\":[\"box\",\"ammo\",null,null,\"box\",null,null,null,null,null,null,null,\"box\",\"ammo\"]},\"survivors\":[{\"id\":\"human\",\"health\":27,\"downs\":1,\"boxes\":1,\"dead\":false}],\"weapons\":{\"current\":\"smg\",\"grenades\":1,\"guns\":[{\"id\":\"pistol\",\"mag\":12,\"reserve\":null},{\"id\":\"smg\",\"mag\":15,\"reserve\":140}]},\"taken\":[0,4],\"doors\":{\"shutterA\":1,\"gate\":0,\"shutterB\":1},\"tally\":{\"downs\":1,\"retries\":1}},\"taught\":[\"box\",\"cap\",\"sleeper\"]}",
  start: "{\"v\":1,\"chapters\":{\"c1\":{\"done\":true,\"lamps\":1,\"time\":149.98333333334483}},\"checkpoint\":{\"chapter\":\"c1\",\"id\":\"start\",\"time\":0,\"draws\":{\"guns\":[\"shotgun\",\"rifle\",\"sniper\"],\"standers\":[\"walker\",null,\"walker\",\"walker\",\"walker\",null,null,null,\"walker\",\"runner\",null,null,null,\"walker\",\"walker\",\"walker\",null,\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",\"walker\",\"walker\",null,\"walker\",\"runner\",\"walker\",null,null,null,\"walker\",\"walker\",\"walker\",\"runner\",\"walker\",\"walker\",\"walker\",\"runner\",\"runner\",\"walker\",\"walker\",\"walker\",\"walker\",\"walker\"],\"items\":[\"box\",\"ammo\",null,\"grenade\",\"box\",\"grenade\",null,null,null,null,null,null,\"box\",\"ammo\"]},\"survivors\":[{\"id\":\"human\",\"health\":100,\"downs\":0,\"boxes\":0,\"dead\":false}],\"weapons\":{\"current\":\"pistol\",\"grenades\":2,\"guns\":[{\"id\":\"pistol\",\"mag\":12,\"reserve\":null}]},\"taken\":[],\"doors\":{\"shutterA\":0,\"gate\":0,\"shutterB\":1},\"tally\":{\"downs\":0,\"retries\":0}},\"taught\":[\"box\",\"sleeper\"]}",
};

/**
 * The draws of a save from before the bus yard was there, as this build holds them: every one as it was stored, and
 * nothing at the yard's own places, which come after the others in every list.
 */
function grown(draws, s) {
  const { item, weapon, dormant } = s.campaign.chapter.level.spots;
  const to = (list, n) => list.concat(Array(n - list.length).fill(null));
  return { guns: to(draws.guns, weapon.length), standers: to(draws.standers, dormant.length), items: to(draws.items, item.length) };
}

test('a save of the preview loads: the title is offered Continue at the market, the run starts there with 60 health and what was carried, and the next write keeps the version', () => {
  const was = JSON.parse(PREVIEW.market);
  assert.deepEqual([was.v, was.checkpoint.id, was.checkpoint.survivors[0].health, was.checkpoint.tally, was.chapters], [1, 'market', 27, { downs: 1, retries: 1 }, {}]);
  const storage = storageStandIn({ [KEY]: PREVIEW.market, 'zombie-night:best': BEST });
  const s = stage({ storage });
  // What the title reads before anything is built: a checkpoint beyond the start, so "Continue".
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'market', zh: PLACE.market, en: 'Market north door', beyond: true, time: was.checkpoint.time, downs: 1, retries: 1, health: 60, floor: 60,
    guns: [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 35, reserve: 140 }],
  });
  assert.equal(s.campaign.record('c1'), null);
  assert.equal(storage.data.get(KEY), PREVIEW.market, 'reading changes nothing');
  s.start({ resume: true });
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  assert.deepEqual([s.player.pos.x, s.player.pos.z], [market.spawn[0].x, market.spawn[0].z]);
  assert.ok(s.player.health >= 60);
  assert.deepEqual([s.player.health, s.player.downed, s.player.alive], [60, false, true]);
  // The preview stored a submachine gun with 15 of 35 in the magazine: this build hands it over full (E-4).
  assert.deepEqual(gunsOf(s), { current: 'smg', grenades: 1, guns: [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 35, reserve: 140 }] }, 'the guns loaded, the reserve and the grenade as stored');
  assert.deepEqual([s.part('survivor').boxes, s.campaign.snapshot().survivor.downs, s.campaign.snapshot().survivor.nextBar], [1, 1, 25]);
  assert.deepEqual([s.campaign.snapshot().clock, s.part('checkpoint').retries, s.campaign.snapshot().checkpoint.downsAll], [was.checkpoint.time, 1, 1]);
  assert.deepEqual(JSON.parse(JSON.stringify(s.part('road').draws)), grown(was.checkpoint.draws, s), 'the same draws');
  assert.deepEqual(s.campaign.snapshot().doors.steps, { ...was.checkpoint.doors, shutterC: 0 }, 'and a door it did not know as a run begins with it');
  assert.equal(s.campaign.snapshot().gate.state, 'idle');
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['market', 'resume']]);
  assert.equal(storage.data.get(KEY), PREVIEW.market, 'resuming writes nothing');
  // The try fails: the save is written by this build, under the same version, with what the preview had and the new count.
  s.fell();
  s.run(26);
  assert.equal(s.ended[0].failed, true);
  assert.deepEqual([s.ended[0].downs, s.ended[0].downsAll, s.ended[0].retries, s.ended[0].next.id, s.ended[0].next.health], [2, 2, 1, 'market', 60]);
  const now = stored(storage);
  assert.equal(now.v, 1);
  assert.deepEqual(now.checkpoint, { ...was.checkpoint, tally: { downs: 1, retries: 2, downsAll: 2 } });
  assert.deepEqual(now.taught, was.taught, 'the coach lines that were shown stay shown');
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

test('a save of the preview loads: one at the chapter\'s start, with the chapter finished before, starts there with full health; the chapter it finished ended in the hall, so it is not finished now that it goes on to the bus, and the first arrival there is the best', () => alone(() => {
  const was = JSON.parse(PREVIEW.start);
  assert.deepEqual([was.v, was.checkpoint.id, was.checkpoint.tally, Object.keys(was.chapters.c1)], [1, 'start', { downs: 0, retries: 0 }, ['done', 'lamps', 'time']]);
  const storage = storageStandIn({ [KEY]: PREVIEW.start });
  const s = stage({ storage });
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'start', zh: '红星汽修', en: 'Red Star Auto', beyond: false, time: 0, downs: 0, retries: 0, health: 100, floor: 60,
    guns: [{ id: 'pistol', mag: 12, reserve: null }],
  });
  assert.deepEqual(s.campaign.record('c1'), { done: false, best: null, lamps: 0 });
  const { yard } = CONFIG.campaign;
  CONFIG.campaign.yard = 0;
  try { assert.deepEqual(stage({ storage }).campaign.record('c1'), { done: true, best: was.chapters.c1.time, lamps: 1 }, 'the form that ends in the hall reads it, the best time from the time it kept'); } finally { CONFIG.campaign.yard = yard; }
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.player.health], [0, 13, 100]);
  assert.ok(s.player.health >= 60);
  assert.deepEqual(JSON.parse(JSON.stringify(s.part('road').draws)), grown(was.checkpoint.draws, s), 'the same draws: the same gun on the table');
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['start', 'resume']]);
  // Finished at the bus: that is the result.
  s.put(0, -10);
  s.run(1);
  s.campaign.finish();
  const now = stored(storage);
  assert.equal(now.v, 1);
  assert.ok(s.ended[0].time < was.chapters.c1.time);
  assert.deepEqual(now.chapters.c1, { done: true, lamps: 1, time: s.ended[0].time, best: s.ended[0].time, end: 'bus' });
  assert.deepEqual(now.taught, was.taught);
  // Slower than the preview was in the hall, it is the best all the same: nobody was at the bus before.
  const again = storageStandIn({ [KEY]: PREVIEW.start });
  const u = playedToMarket(again).s;
  u.ctx.debug.god = true;
  u.put(0, -10);
  u.run(160);
  u.campaign.finish();
  assert.ok(u.ended[0].time > was.chapters.c1.time, `${u.ended[0].time} s`);
  assert.deepEqual(stored(again).chapters.c1, { done: true, lamps: 1, time: u.ended[0].time, best: u.ended[0].time, end: 'bus' });
}));

// ---- loaded guns at a start from a checkpoint (owner's decision E-4) ---------------------------------------

// Two saves as the second preview wrote them: the build of commit 2678e9e, played by this file's own
// stage harness against that commit's code (the script is kept with the stage's report). `beyond`:
// north of the gate, a checkpoint the first preview did not have: the found submachine gun fired
// empty with nothing in reserve, one round in the pistol, no grenade, no box, 31 health, down once.
// `market`: past the market's north door with more than the rule gives: 20 in the submachine gun's
// magazine and 200 in reserve, a full pistol, a grenade, a box; one retry counted.
const PREVIEW2 = {
  beyond: "{\"v\":1,\"chapters\":{},\"checkpoint\":{\"chapter\":\"c1\",\"id\":\"beyond\",\"time\":38.21666666666578,\"draws\":{\"guns\":[\"smg\",\"rifle\",\"sniper\"],\"standers\":[\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",\"walker\",\"runner\",null,\"walker\",null,\"walker\",\"runner\",\"runner\",\"walker\",null,\"walker\",\"walker\",\"walker\",null,\"walker\",null,null,\"walker\",\"walker\",null,null,null,\"runner\",null,null,\"walker\",null,null,\"walker\",\"walker\",\"walker\",null,null,null,\"walker\"],\"items\":[\"box\",\"ammo\",null,null,\"box\",null,\"ammo\",null,\"box\",null,\"box\",\"box\",\"box\",\"ammo\"]},\"survivors\":[{\"id\":\"human\",\"health\":31,\"downs\":1,\"boxes\":0,\"dead\":false}],\"weapons\":{\"current\":\"smg\",\"grenades\":0,\"guns\":[{\"id\":\"pistol\",\"mag\":1,\"reserve\":null},{\"id\":\"smg\",\"mag\":0,\"reserve\":0}]},\"taken\":[0],\"doors\":{\"shutterA\":1,\"gate\":2,\"shutterB\":1},\"tally\":{\"downs\":1,\"retries\":0,\"downsAll\":1}},\"taught\":[\"take\",\"box\",\"saved\"]}",
  market: "{\"v\":1,\"chapters\":{},\"checkpoint\":{\"chapter\":\"c1\",\"id\":\"market\",\"time\":20.000000000000146,\"draws\":{\"guns\":[\"smg\",\"rifle\",\"sniper\"],\"standers\":[\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",null,\"walker\",null,\"walker\",\"walker\",\"walker\",\"runner\",null,\"walker\",null,\"walker\",\"runner\",\"runner\",\"walker\",null,\"walker\",\"walker\",\"walker\",null,\"walker\",null,null,\"walker\",\"walker\",null,null,null,\"runner\",null,null,\"walker\",null,null,\"walker\",\"walker\",\"walker\",null,null,null,\"walker\"],\"items\":[\"box\",\"ammo\",null,null,\"box\",null,\"ammo\",null,null,null,null,null,\"box\",\"ammo\"]},\"survivors\":[{\"id\":\"human\",\"health\":37,\"downs\":0,\"boxes\":1,\"dead\":false}],\"weapons\":{\"current\":\"smg\",\"grenades\":1,\"guns\":[{\"id\":\"pistol\",\"mag\":12,\"reserve\":null},{\"id\":\"smg\",\"mag\":20,\"reserve\":200}]},\"taken\":[0],\"doors\":{\"shutterA\":1,\"gate\":0,\"shutterB\":1},\"tally\":{\"downs\":0,\"retries\":1,\"downsAll\":1}},\"taught\":[\"take\",\"box\"]}",
};

/** The stage's unlocked guns as [id, magazine, reserve]. */
const held = (s) => s.weapons.slots.filter((w) => w.unlocked).map((w) => [w.id, w.mag, w.reserve]);

test('loaded guns: the rule is one magazine; an empty submachine gun and a pistol with one round come back full with one magazine behind the gun, and the save keeps what was carried', () => {
  assert.deepEqual(R.resumeAmmo, { magazines: 1 });
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  const smg = s.weapons.slots.find((w) => w.id === 'smg');
  const pistol = s.weapons.slots.find((w) => w.id === 'pistol');
  assert.ok(smg.unlocked, 'this seed lays the submachine gun on the table');
  // Everything fired away on the road: the submachine gun empty with nothing behind it, one round in the pistol.
  smg.mag = 0;
  smg.reserve = 0;
  pistol.mag = 1;
  const grenades = s.weapons.grenades;
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const raw = storage.data.get(KEY);
  const cp = stored(storage).checkpoint;
  assert.equal(cp.id, 'market');
  assert.deepEqual(cp.weapons, { current: 'smg', grenades, guns: [{ id: 'pistol', mag: 1, reserve: null }, { id: 'smg', mag: 0, reserve: 0 }] }, 'stored as it was carried');
  // The screens are told what a start there gives, before any chapter is built.
  const t = stage({ storage, seed: 9 });
  assert.deepEqual(t.campaign.stored().guns, [{ id: 'pistol', mag: W.pistol.magSize, reserve: null }, { id: 'smg', mag: W.smg.magSize, reserve: W.smg.magSize }]);
  // "Continue" on a new page.
  t.start({ resume: true });
  assert.deepEqual(held(t), [['pistol', 12, Infinity], ['smg', 35, 35]]);
  assert.deepEqual([t.weapons.current.id, t.weapons.grenades, t.part('survivor').boxes], ['smg', grenades, 1], 'the gun in the hand, the grenades and the box as stored');
  assert.deepEqual(gunsOf(t), loaded(cp.weapons));
  assert.equal(storage.data.get(KEY), raw, 'resuming writes nothing: the save is byte for byte what it was');
  // The magazine is one that fires: the gun in the hand shoots at once, and its reserve reloads it.
  t.ctx.debug.god = true;
  t.run(CONFIG.switchTime + 0.3);
  t.run(0.5, { fire: true });
  t.run(0.1, { fire: false });
  assert.ok(t.weapons.current.mag < 35, `fired: ${t.weapons.current.mag} left`);
  t.ctx.debug.god = false;
  // The try fails; the retry on the same page gets the same again, and the save still holds 0 and 0.
  t.fell();
  t.run(R.downBars[0] + 1);
  assert.equal(t.ended[0].failed, true);
  assert.deepEqual(stored(storage).checkpoint.weapons, cp.weapons, 'the save keeps what was carried');
  t.start({ resume: true });
  assert.deepEqual(held(t), [['pistol', 12, Infinity], ['smg', 35, 35]]);
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1, downsAll: 1 } });
  // The next checkpoint is written with what the run holds then: the floor is given once a start, not stored.
  const beyond = t.campaign.chapter.level.checkpoints.find((c) => c.id === 'beyond');
  assert.equal(t.part('checkpoint').write('beyond'), true);
  assert.deepEqual(stored(storage).checkpoint.weapons, gunsOf(t));
  assert.ok(beyond);
});

test('loaded guns: a gun with more than the rule gives keeps what it had; the most a gun holds is never passed; the magazine is full all the same', () => {
  const cases = [
    // [gun, stored magazine, stored reserve, magazine given, reserve given]
    ['smg', 35, 200, 35, 200],       // full and above the floor: exactly as stored
    ['smg', 20, 200, 35, 200],       // the reserve is kept, the magazine is full
    ['smg', 35, 280, 35, 280],       // at the gun's most
    ['smg', 5, 34, 35, 35],          // one round under a magazine's worth
    ['smg', 0, 35, 35, 35],          // exactly a magazine's worth
    ['smg', 0, 36, 35, 36],
  ];
  for (const [gun, mag, reserve, magGiven, reserveGiven] of cases) {
    const storage = storageStandIn();
    const { s } = playedToMarket(storage);
    const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
    const slot = s.weapons.slots.find((w) => w.id === gun);
    slot.mag = mag;
    slot.reserve = reserve;
    s.put(market.spawn[0].x, market.spawn[0].z);
    s.step();
    assert.deepEqual(stored(storage).checkpoint.weapons.guns[1], { id: gun, mag, reserve });
    const t = stage({ storage });
    t.start({ resume: true });
    const back = t.weapons.slots.find((w) => w.id === gun);
    assert.deepEqual([back.mag, back.reserve], [magGiven, reserveGiven], `${gun} stored with ${mag} and ${reserve}`);
    assert.deepEqual(t.campaign.stored().guns[1], { id: gun, mag: magGiven, reserve: reserveGiven });
  }
});

test('loaded guns: every gun of the game by the same rule, through the real guns: a launcher gets its four shells, the sniper its five, nothing more than a gun holds', () => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const save = stored(storage);
  // Every gun carried and empty, as no walk of the prologue has them: the save says so, and the game takes it.
  save.checkpoint.weapons = { current: 'launcher', grenades: 0, guns: CONFIG.weaponOrder.map((id) => ({ id, mag: 0, reserve: Number.isFinite(W[id].reserveMax) ? 0 : null })) };
  save.checkpoint.survivors[0].boxes = 0;
  storage.data.set(KEY, JSON.stringify(save));
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual(held(t), CONFIG.weaponOrder.map((id) => [id, W[id].magSize, Number.isFinite(W[id].reserveMax) ? W[id].magSize : Infinity]));
  assert.deepEqual(held(t).slice().sort((a, b) => a[1] - b[1]), [['launcher', 4, 4], ['sniper', 5, 5], ['shotgun', 6, 6], ['pistol', 12, Infinity], ['rifle', 30, 30], ['smg', 35, 35]]);
  assert.deepEqual([t.weapons.current.id, t.weapons.grenades, t.part('survivor').boxes], ['launcher', 0, 0], 'no grenade and no box are given: they are as stored');
  for (const id of CONFIG.weaponOrder) assert.ok(!Number.isFinite(W[id].reserveMax) || W[id].magSize <= W[id].reserveMax, `${id}: a magazine's worth fits its reserve`);
});

test('loaded guns: a start at the chapter\'s start is as it was: what is stored is what is given, and nothing is added', () => {
  const storage = storageStandIn();
  const s = stage({ storage, seed: 2 });
  s.start();
  const save = stored(storage);
  save.checkpoint.weapons = { current: 'smg', grenades: 1, guns: [{ id: 'pistol', mag: 1, reserve: null }, { id: 'smg', mag: 0, reserve: 0 }] };
  storage.data.set(KEY, JSON.stringify(save));
  const t = stage({ storage });
  assert.deepEqual([t.campaign.stored().beyond, t.campaign.stored().guns], [false, [{ id: 'pistol', mag: 1, reserve: null }, { id: 'smg', mag: 0, reserve: 0 }]]);
  t.start({ resume: true });
  assert.deepEqual(held(t), [['pistol', 1, Infinity], ['smg', 0, 0]]);
  assert.equal(t.part('checkpoint').armed.guns[1].mag, 0);
  // And a fresh run has the pistol the game hands out, with no checkpoint to read.
  const f = stage();
  f.start();
  assert.deepEqual([held(f), f.part('checkpoint').armed], [[['pistol', 12, Infinity]], null]);
});

test('loaded guns: a save of the second preview north of the gate, fired empty, starts with both guns loaded, the health floor, no grenade and no box; the next write keeps the version', () => {
  const was = JSON.parse(PREVIEW2.beyond);
  assert.deepEqual([was.v, was.checkpoint.id, was.checkpoint.weapons, was.checkpoint.survivors[0].health, was.checkpoint.survivors[0].boxes],
    [1, 'beyond', { current: 'smg', grenades: 0, guns: [{ id: 'pistol', mag: 1, reserve: null }, { id: 'smg', mag: 0, reserve: 0 }] }, 31, 0]);
  const storage = storageStandIn({ [KEY]: PREVIEW2.beyond, 'zombie-night:best': BEST });
  const s = stage({ storage });
  assert.deepEqual(s.campaign.stored(), {
    chapter: 'c1', id: 'beyond', zh: PLACE.beyond, en: 'North of the gate', beyond: true, time: was.checkpoint.time, downs: 1, retries: 0, health: 60, floor: 60,
    guns: [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 35, reserve: 35 }],
  });
  s.start({ resume: true });
  assert.deepEqual(held(s), [['pistol', 12, Infinity], ['smg', 35, 35]]);
  assert.deepEqual([s.weapons.current.id, s.weapons.grenades, s.part('survivor').boxes, s.player.health], ['smg', 0, 0, 60]);
  assert.deepEqual([s.campaign.snapshot().zone, s.campaign.snapshot().gate.state, s.campaign.snapshot().items.gear], ['forecourt', 'over', null]);
  // It looks up the road, not along the first room's view (which looks at the room's gun).
  assert.equal(s.player.yaw, 0);
  assert.notEqual(s.campaign.chapter.level.start.yaw, 0);
  assert.equal(storage.data.get(KEY), PREVIEW2.beyond, 'reading and resuming change nothing');
  // The try fails: written by this build under the same version, with what the preview had.
  s.fell();
  s.run(26);
  assert.equal(s.ended[0].failed, true);
  const now = stored(storage);
  assert.equal(now.v, 1);
  assert.deepEqual(now.checkpoint, { ...was.checkpoint, tally: { downs: 1, retries: 1, downsAll: 2 } });
  assert.deepEqual(now.taught, was.taught);
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

test('loaded guns: a save of the second preview with more than the rule gives keeps its 200 in reserve; one of the first preview gets its magazine filled', () => {
  const was = JSON.parse(PREVIEW2.market);
  assert.deepEqual(was.checkpoint.weapons.guns, [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 20, reserve: 200 }]);
  const s = stage({ storage: storageStandIn({ [KEY]: PREVIEW2.market }) });
  assert.deepEqual(s.campaign.stored().guns, [{ id: 'pistol', mag: 12, reserve: null }, { id: 'smg', mag: 35, reserve: 200 }]);
  s.start({ resume: true });
  assert.deepEqual(held(s), [['pistol', 12, Infinity], ['smg', 35, 200]]);
  assert.deepEqual([s.weapons.grenades, s.part('survivor').boxes, s.part('checkpoint').retries], [1, 1, 1]);
  // The first preview's save at the market (the fixture above): 15 of 35 in the magazine, 140 behind it.
  const first = stage({ storage: storageStandIn({ [KEY]: PREVIEW.market }) });
  first.start({ resume: true });
  assert.deepEqual(held(first), [['pistol', 12, Infinity], ['smg', 35, 140]]);
  // And the same save with the gun fired empty: the floor, like any other.
  const empty = JSON.parse(PREVIEW.market);
  empty.checkpoint.weapons.guns = [{ id: 'pistol', mag: 0, reserve: null }, { id: 'smg', mag: 0, reserve: 3 }];
  const e = stage({ storage: storageStandIn({ [KEY]: JSON.stringify(empty) }) });
  e.start({ resume: true });
  assert.deepEqual(held(e), [['pistol', 12, Infinity], ['smg', 35, 35]]);
});

test('loaded guns: the save does not grow: this build writes the walk of the second preview\'s save in no more bytes, with the same fields', () => endsInTheHall(() => {
  // The walk of the script that wrote PREVIEW2.market, on the same seed, by this build.
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  const smg = s.weapons.slots.find((w) => w.id === 'smg');
  smg.mag = 20;
  smg.reserve = 200;
  s.weapons.slots.find((w) => w.id === 'pistol').mag = W.pistol.magSize;
  s.ctx.debug.god = true;
  s.put(market.x, market.z + 3);
  s.run(20);
  s.ctx.debug.god = false;
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const now = stored(storage);
  const was = JSON.parse(PREVIEW2.market);
  assert.equal(now.checkpoint.id, 'market');
  assert.deepEqual(Object.keys(now), Object.keys(was));
  assert.deepEqual(Object.keys(now.checkpoint), Object.keys(was.checkpoint));
  assert.deepEqual(Object.keys(now.checkpoint.weapons), ['current', 'grenades', 'guns']);
  assert.deepEqual(now.checkpoint.weapons.guns.map((g) => Object.keys(g)), [['id', 'mag', 'reserve'], ['id', 'mag', 'reserve']]);
  assert.deepEqual(now.checkpoint.weapons, was.checkpoint.weapons);
  // The preview's save went on to a failed try, which its tally counts; everything else of the
  // checkpoint is the same record, so the same bytes.
  assert.deepEqual({ ...now.checkpoint, tally: null }, { ...was.checkpoint, tally: null });
  const bytes = (cp) => JSON.stringify({ ...cp, tally: null }).length;
  assert.equal(bytes(now.checkpoint), bytes(was.checkpoint));
  assert.ok(storage.data.get(KEY).length <= PREVIEW2.market.length, `${storage.data.get(KEY).length} bytes now, ${PREVIEW2.market.length} then`);
}));

// ---- the first room (owner's decision E-5): nobody leaves it without the gun ----------------------------------

/** The first room of a run: its chain, its gun, its shutter's sheet, and a place beside the chain where the gun is out of reach. */
function firstRoom(s) {
  const level = s.campaign.chapter.level;
  const chain = level.doors.shutterA.chain;
  const gun = lyingOf(s, 'gun').find((t) => t.zone === 'shelterA') || null;
  const beside = { x: chain.x - 1, z: chain.stand.z };
  assert.ok(Math.hypot(beside.x - chain.x, beside.z - chain.z) < R.useRange, 'in reach of the chain');
  const spot = level.spots.weapon.find((w) => w.gear);
  assert.ok(Math.hypot(beside.x - spot.x, beside.z - spot.z) > R.takeRadius + 0.5, 'and well out of reach of the gun');
  return { level, chain, gun, beside, sheet: s.campaign.chapter.world.group.getObjectByName('level:door:shutterA') };
}
const usesOfChain = (s) => s.of('campaign:use').filter((e) => e.id === 'shutterA').map((e) => [e.blocked, e.refused]);
const gearOf = (s) => s.campaign.snapshot().items.gear;

test('gear: the level says which things are the first room\'s; the snapshot lists those that lie untaken, the gun first, then by the distance from the start', () => {
  const guns = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const s = stage({ seed });
    assert.equal(gearOf(s), null, 'no run, no room');
    s.start();
    const level = s.campaign.chapter.level;
    const drawn = s.part('road').draws.guns[0];
    guns.add(drawn);
    // What the level marks: the two sure things on the shop's one table and the gun on the other.
    assert.deepEqual(level.spots.item.map((p, k) => (p.gear ? k : -1)).filter((k) => k >= 0), [0, 1]);
    assert.deepEqual(level.spots.weapon.map((p, i) => (p.gear ? i : -1)).filter((i) => i >= 0), [0]);
    assert.ok([...level.spots.item, ...level.spots.weapon].filter((p) => p.gear).every((p) => p.zone === level.start.zone));
    // The list: the gun, then the tin of ammunition (5.70 m from the start), then the box (6.52 m).
    const gear = gearOf(s);
    assert.deepEqual(gear, {
      gun: true,
      left: [
        { id: `gun0:${drawn}`, kind: 'gun', x: 3.5, z: 9.5 },
        { id: 'item1:ammo', kind: 'ammo', x: -4.5, z: 9.5 },
        { id: 'item0:box', kind: 'box', x: -5.5, z: 9.5 },
      ],
    });
    const far = gear.left.slice(1).map((t) => Math.hypot(t.x - level.start.x, t.z - level.start.z));
    assert.ok(far[0] < far[1], `the nearer first: ${far.map((d) => d.toFixed(2)).join(', ')} m`);
    assert.ok(Math.hypot(3.5 - level.start.x, 9.5 - level.start.z) < far[0], 'here the gun is the nearest too');
    // Every thing in it lies, under the same id, in the same place.
    for (const t of gear.left) assert.ok(s.campaign.snapshot().items.lying.some((x) => x.id === t.id && x.kind === t.kind && x.x === t.x && x.z === t.z), t.id);
    // What is handed out is a copy: a reader that changes it changes nothing.
    gear.left.length = 0;
    gear.gun = false;
    assert.deepEqual([gearOf(s).gun, gearOf(s).left.length], [true, 3]);
    // The box taken first: the list is shorter and the gun still lies.
    const box = lyingOf(s, 'box').find((t) => t.zone === 'shelterA');
    s.put(box.x, box.z + 1);
    s.run(0.1);
    assert.deepEqual([gearOf(s).gun, gearOf(s).left.map((t) => t.id)], [true, [`gun0:${drawn}`, 'item1:ammo']]);
    // Ammunition with the pistol alone has nowhere to go: it lies, and is listed as lying.
    s.put(-4.5, 9.5 + 1);
    s.run(0.1);
    assert.deepEqual(gearOf(s).left.map((t) => t.id), [`gun0:${drawn}`, 'item1:ammo']);
    // The gun taken: `gun` is false. The list still names what lies.
    s.put(3.5, 9.5 + 1);
    s.run(0.1);
    assert.deepEqual(gearOf(s), { gun: false, left: [{ id: 'item1:ammo', kind: 'ammo', x: -4.5, z: 9.5 }] });
    // Everything taken: an empty list, not null; the room is still this run's.
    s.weapons.slots.find((w) => w.id === drawn).reserve = 0;
    s.put(-4.5, 9.5 + 1);
    s.run(0.1);
    assert.deepEqual(gearOf(s), { gun: false, left: [] });
    assert.equal(s.part('items').gear.gun, false, 'the part\'s own record says the same');
    // A thing of the road is no thing of the room: taken, it changes nothing here.
    const rifle = lyingOf(s, 'gun').find((t) => t.gun === 'rifle');
    s.put(rifle.x, rifle.z + 1);
    s.run(0.1);
    assert.deepEqual(gearOf(s), { gun: false, left: [] });
    s.toWave();
    assert.equal(gearOf(s), null, 'left, the run has no room');
  }
  assert.deepEqual([...guns], ['smg'], 'the gun of a player alone');
});

test('gear: while the first room\'s gun lies untaken its chain refuses with "gear", in both languages, and nothing moves; with the gun taken it is the chain it was', () => {
  assert.equal(STRINGS.zh['campaign.use.gear'], '先拿桌上的枪');
  // The owner's English without its last word: with "first" the reason does not fit the narrowest phone (B-21).
  assert.equal(STRINGS.en['campaign.use.gear'], 'Take the gun from the table');
  assert.ok(!/[\u3400-\u9fff]/.test(STRINGS.en['campaign.use.gear']));
  for (const by of ['still', 'use']) {
    const s = stage({ seed: by === 'still' ? 1 : 4 });
    s.start();
    const room = firstRoom(s);
    assert.ok(room.gun, 'a gun lies on the table');
    assert.equal(room.sheet.scale.y, 3, 'the sheet is down');
    s.put(room.beside.x, room.beside.z);
    s.step();
    // `still` false: while a thing of the room lies untaken, standing beside this chain works nothing.
    assert.deepEqual(s.of('campaign:use'), [{ id: 'shutterA', kind: 'chain', verb: 'campaign.use.open', time: R.chainTime, still: false, blocked: 'campaign.use.gear', refused: 'gear' }]);
    // Ten seconds beside it, standing still or holding the use control: no ring, so no sound of a
    // chain (the sound hears the ring), no sheet that moves, no door, no clock, no director.
    s.run(10, { use: by === 'use' });
    let snap = s.campaign.snapshot();
    assert.deepEqual([snap.use.id, snap.use.blocked, snap.use.refused, snap.use.progress, snap.use.by], ['shutterA', 'campaign.use.gear', 'gear', 0, null]);
    assert.deepEqual(snap.doors, { steps: { shutterA: 0, gate: 0, shutterB: 1, shutterC: 0 }, opened: false, closed: false, working: null });
    assert.equal(room.sheet.scale.y, 3);
    assert.deepEqual([s.of('campaign:ring'), s.of('campaign:door')], [[], []]);
    assert.deepEqual([snap.clock, snap.road.resting, snap.items.gear.gun], [0, true, true]);
    assert.deepEqual(usesOfChain(s), [['campaign.use.gear', 'gear']], 'said once, not every step');
    assert.equal(s.ctx.nav.isWalkable(0, 7.25), false, 'shut on the grid the infected read');
    s.input.state.use = false;
    // The box and the tin do not open it: only the gun does.
    const box = lyingOf(s, 'box').find((t) => t.zone === 'shelterA');
    s.put(box.x, box.z + 1);
    s.run(0.1);
    s.put(room.beside.x, room.beside.z);
    s.run(1);
    assert.deepEqual([s.part('survivor').boxes, s.campaign.snapshot().use.refused, s.of('campaign:ring').length], [1, 'gear', 0]);
    // The gun: walked over, it is in the hand, and from the next step the chain is a chain.
    s.put(room.gun.x, room.gun.z + 1);
    s.run(0.1);
    assert.equal(gearOf(s).gun, false);
    assert.equal(gearOf(s).left.some((t) => t.kind === 'ammo'), true, 'the tin still lies: it keeps nobody in');
    s.put(room.beside.x, room.beside.z);
    s.step();
    assert.deepEqual(usesOfChain(s).slice(-1), [[null, null]], 'offered again, and it does not refuse');
    assert.deepEqual([s.campaign.snapshot().use.still, s.of('campaign:use').at(-1).still], [false, false], 'the tin lies: the chain asks for the use control');
    if (by === 'still') {
      // Standing beside it, reading the screen: nothing is raised, however long (the checker's player stood 2.5 s).
      s.run(8);
      snap = s.campaign.snapshot();
      assert.deepEqual([snap.doors.opened, snap.use.progress, snap.use.by, s.of('campaign:ring').length, room.sheet.scale.y], [false, 0, null, 0, 3]);
      // The tin taken, the room is empty: from then on standing still works the chain, as it works every chain.
      const tin = gearOf(s).left.find((t) => t.kind === 'ammo');
      s.put(tin.x, tin.z + 1);
      s.run(0.1);
      assert.deepEqual(gearOf(s), { gun: false, left: [] });
      s.put(room.beside.x, room.beside.z);
      s.step();
      assert.deepEqual([s.campaign.snapshot().use.still, s.of('campaign:use').at(-1).still], [true, true]);
    }
    const t0 = s.campaign.snapshot().time;
    s.input.state.use = by === 'use';
    let steps = 0;
    while (!s.campaign.snapshot().doors.opened && steps < 600) { s.step(); steps++; }
    s.input.state.use = false;
    snap = s.campaign.snapshot();
    const took = snap.time - t0;
    assert.ok(Math.abs(took - (by === 'use' ? R.chainTime : R.still.delay + R.chainTime)) <= 3 * STEP, `${by}: up after ${took.toFixed(3)} s`);
    assert.deepEqual(s.of('campaign:ring').map((e) => [e.id, e.by, e.state]), [['shutterA', by, 'begin'], ['shutterA', by, 'done']]);
    assert.deepEqual(s.of('campaign:door'), [{ id: 'shutterA', kind: 'shutter', step: 1, open: true }]);
    assert.deepEqual([snap.doors.steps.shutterA, snap.road.resting], [1, false]);
    assert.ok(Math.abs(room.sheet.scale.y - 0.3) < 1e-9, 'a stub under the lintel');
  }
});

test('gear: at the chain\'s own standing place the gun is in reach: it is taken in the step the body arrives and the chain begins in the next', () => {
  const s = stage();
  s.start();
  const room = firstRoom(s);
  assert.ok(Math.hypot(room.chain.stand.x - room.gun.x, room.chain.stand.z - room.gun.z) < R.takeRadius);
  s.put(room.chain.stand.x, room.chain.stand.z);
  s.step();
  assert.deepEqual(usesOfChain(s), [['campaign.use.gear', 'gear']], 'the chain is asked before the things are taken');
  assert.deepEqual(s.of('campaign:take').map((e) => e.kind), ['gun']);
  s.step();
  assert.deepEqual(usesOfChain(s), [['campaign.use.gear', 'gear'], [null, null]]);
  // Standing there (the place where the checker's player read the objective) raises nothing while
  // the west table's things lie; the use control, held, does.
  s.run(R.still.delay + R.chainTime + 2);
  assert.deepEqual([s.campaign.snapshot().doors.opened, s.campaign.snapshot().use.still, s.of('campaign:ring').length, gearOf(s).left.length], [false, false, 0, 2]);
  s.run(R.chainTime + 0.1, { use: true });
  s.input.state.use = false;
  assert.equal(s.campaign.snapshot().doors.opened, true);
});

test('gear: a run that begins beyond the chapter\'s start has no first room, whatever was left in it; the chain behind it is nothing to use', () => {
  // By the game's own save: the room's things taken, the market's door passed.
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  assert.deepEqual(gearOf(s), { gun: false, left: [{ id: 'item1:ammo', kind: 'ammo', x: -4.5, z: 9.5 }] }, 'the run that began in the room keeps its list on the road');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  const t = stage({ storage });
  t.start({ resume: true });
  assert.deepEqual([t.part('checkpoint').beyond, gearOf(t), t.part('items').gear], [true, null, null]);
  // By a save of the first preview, and by one whose player walked out without the gun (that build
  // let them): the gun lies on its table 190 m back, and the run is not sent back for it.
  const was = JSON.parse(PREVIEW.market);
  was.checkpoint.weapons = { current: 'pistol', grenades: 2, guns: [{ id: 'pistol', mag: 3, reserve: null }] };
  for (const save of [PREVIEW.market, JSON.stringify(was)]) {
    const u = stage({ storage: storageStandIn({ [KEY]: save }) });
    u.start({ resume: true });
    assert.equal(gearOf(u), null);
    assert.equal(u.campaign.snapshot().doors.steps.shutterA, 1);
    u.run(0.5);
    assert.equal(gearOf(u), null);
  }
  const u = stage({ storage: storageStandIn({ [KEY]: JSON.stringify(was) }) });
  u.start({ resume: true });
  assert.ok(lyingOf(u, 'gun').some((x) => x.id === 'gun0:smg'), 'it lies there still');
  const room = firstRoom(u);
  u.put(room.beside.x, room.beside.z);
  u.run(1);
  assert.deepEqual([u.campaign.snapshot().use.id, usesOfChain(u)], [null, []], 'an open shutter\'s chain refuses nobody');
});

test('gear: a retry from the chapter\'s start and a chapter begun anew lay the room\'s things again, and the rule holds again', () => {
  const storage = storageStandIn();
  const s = stage({ storage, seed: 3 });
  s.start();
  let room = firstRoom(s);
  const drawn = room.gun.gun;
  // Out with the gun alone (the use control held: the rest lies), and lost on the county road before any checkpoint.
  s.put(room.chain.stand.x, room.chain.stand.z);
  s.run(R.chainTime + 0.2, { use: true });
  s.input.state.use = false;
  assert.equal(s.campaign.snapshot().doors.opened, true);
  assert.equal(gearOf(s).gun, false);
  s.put(0, -20);
  s.run(0.5);
  s.fell();
  s.run(R.downBars[0] + 1);
  assert.deepEqual([s.ended[0].failed, s.ended[0].next.id, s.ended[0].next.beyond], [true, 'start', false]);
  // The failed screen's retry: the stored start is resumed. The room is as it was at the first step.
  s.start({ resume: true });
  const full = { gun: true, left: [{ id: `gun0:${drawn}`, kind: 'gun', x: 3.5, z: 9.5 }, { id: 'item1:ammo', kind: 'ammo', x: -4.5, z: 9.5 }, { id: 'item0:box', kind: 'box', x: -5.5, z: 9.5 }] };
  assert.deepEqual([s.part('checkpoint').beyond, s.campaign.snapshot().doors.steps.shutterA], [false, 0]);
  assert.deepEqual(gearOf(s), full);
  assert.deepEqual(s.weapons.slots.filter((w) => w.unlocked).map((w) => w.id), ['pistol'], 'nothing found on the road is kept');
  room = firstRoom(s);
  const heardBefore = s.of('campaign:ring').length;
  s.put(room.beside.x, room.beside.z);
  s.run(5);
  assert.deepEqual([s.campaign.snapshot().use.refused, s.campaign.snapshot().doors.opened, s.of('campaign:ring').length - heardBefore], ['gear', false, 0]);
  // Taken, and out again; then the chapter begun anew from the pause screen: the same once more.
  s.put(room.gun.x, room.gun.z + 1);
  s.run(0.1);
  s.put(room.beside.x, room.beside.z);
  s.run(R.chainTime + 0.2, { use: true });
  s.input.state.use = false;
  assert.equal(s.campaign.snapshot().doors.opened, true);
  s.start();
  assert.equal(s.campaign.snapshot().doors.steps.shutterA, 0);
  assert.equal(gearOf(s).gun, true);
  assert.deepEqual(gearOf(s).left.map((t) => t.kind), ['gun', 'ammo', 'box']);
  room = firstRoom(s);
  s.put(room.beside.x, room.beside.z);
  s.run(5);
  assert.deepEqual([s.campaign.snapshot().use.refused, s.campaign.snapshot().doors.opened], ['gear', false]);
  // And on a new page, "Continue" at the stored start.
  const t = stage({ storage });
  t.start({ resume: true });
  assert.equal(gearOf(t).gun, true);
  assert.equal(gearOf(t).left.length, 3);
});

test('gear: a save at the chapter\'s start that was written with the gun in the hand: the gun is carried, none lies on the table, and the chain works at once', () => {
  const storage = storageStandIn();
  const s = stage({ storage, seed: 2 });
  s.start();
  const drawn = s.part('road').draws.guns[0];
  // The game writes its start before anything can be taken. This one says otherwise: the gun
  // carried and half used, the box taken.
  const save = stored(storage);
  assert.equal(save.checkpoint.id, 'start');
  save.checkpoint.weapons = { current: drawn, grenades: 2, guns: [{ id: 'pistol', mag: 12, reserve: null }, { id: drawn, mag: 2, reserve: 9 }] };
  save.checkpoint.survivors[0].boxes = 1;
  save.checkpoint.taken = [0];
  storage.data.set(KEY, JSON.stringify(save));
  const t = stage({ storage });
  assert.deepEqual([t.campaign.stored().id, t.campaign.stored().beyond], ['start', false]);
  t.start({ resume: true });
  assert.deepEqual(gearOf(t), { gun: false, left: [{ id: 'item1:ammo', kind: 'ammo', x: -4.5, z: 9.5 }] });
  assert.equal(lyingOf(t, 'gun').some((x) => x.zone === 'shelterA'), false, 'a gun that is carried lies nowhere');
  const slot = t.weapons.slots.find((w) => w.id === drawn);
  assert.deepEqual([slot.unlocked, slot.mag, slot.reserve, t.part('survivor').boxes], [true, 2, 9, 1], 'at the chapter\'s start what is stored is what is given');
  assert.equal(t.campaign.snapshot().doors.steps.shutterA, 0);
  const room = firstRoom(t);
  t.put(room.beside.x, room.beside.z);
  t.step();
  assert.deepEqual(usesOfChain(t), [[null, null]]);
  // It does not refuse; with the tin still on the table it is worked by the use control.
  t.run(R.chainTime + 0.1, { use: true });
  t.input.state.use = false;
  assert.equal(t.campaign.snapshot().doors.opened, true);
});

test('gear: no bot is kept in: the shooter takes the gun long before the chain, and the idle bot, which goes for nothing, walks through the gun\'s reach on its way to the chain', () => {
  for (const kind of ['shooter', 'idle']) {
    for (const seed of [1, 2, 3, 4]) {
      const s = stage({ seed });
      s.start();
      let tookAt = -1;
      let ringAt = -1;
      let upAt = -1;
      for (let i = 0; i < 20 * 60 && upAt < 0; i++) {
        s.play(kind, STEP);
        const snap = s.campaign.snapshot();
        if (tookAt < 0 && !snap.items.gear.gun) tookAt = snap.time;
        if (ringAt < 0 && snap.doors.working === 'shutterA') ringAt = snap.time;
        if (snap.doors.opened) upAt = snap.time;
      }
      assert.ok(tookAt > 0 && ringAt > tookAt && upAt > ringAt, `${kind}, seed ${seed}: gun ${tookAt}, ring ${ringAt}, up ${upAt}`);
      assert.ok(upAt < 12, `${kind}, seed ${seed}: out after ${upAt.toFixed(2)} s`);
      assert.equal(s.of('campaign:ring').filter((e) => e.state === 'begin').length, 1, 'one pull');
    }
  }
});
