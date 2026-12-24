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
  return { ctx, events, heard, of, player, weapons, input, games, campaign, part, start, toWave, step, run, put, play, fell, ended, storage };
}

/** The level's item spots and what a run laid on them, for a walk over one. */
const lyingOf = (s, kind) => s.part('items').lying.filter((t) => t.kind === kind);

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
    s.run(0.2, { heal: false });
  }
  assert.deepEqual(bars, [40, 25, 12, 12]);
  assert.deepEqual(R.downBars, [40, 25, 12]);
  assert.equal(R.liftHealth, 25);
  const stand = s.of('campaign:stand');
  assert.equal(stand.length, 4);
  assert.deepEqual([stand[0].health, stand[0].by, stand[0].boxes], [25, 'box', 0]);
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
    assert.ok(['shotgun', 'smg'].includes(draws.guns[0]), 'the first shelter\'s table');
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
  assert.deepEqual([...guns].sort(), ['shotgun', 'smg'], 'eight runs draw both');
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
  assert.deepEqual([save.checkpoint.chapter, save.checkpoint.time, save.checkpoint.tally], ['c1', 0, { downs: 0, retries: 0 }]);
  assert.deepEqual(save.checkpoint.draws, JSON.parse(JSON.stringify({ ...s.part('road').draws, items: s.part('items').laid })));
  assert.deepEqual(save.checkpoint.weapons, { current: 'pistol', grenades: CONFIG.grenade.start, guns: [{ id: 'pistol', mag: W.pistol.magSize, reserve: null }] });
  assert.deepEqual(save.checkpoint.survivors, [{ id: 'human', health: 100, downs: 0, boxes: 0, dead: false }]);
  assert.deepEqual(s.campaign.stored(), { chapter: 'c1', id: 'start', zh: '红星汽修', en: 'Red Star Auto', beyond: false, time: 0, downs: 0, retries: 0 });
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
  assert.deepEqual(cp.doors, { shutterA: 1, gate: 0, shutterB: 1 }, 'the first shutter up, the gate shut, the last shutter open');
  // What it holds is what the run holds now.
  assert.deepEqual(cp.weapons, JSON.parse(JSON.stringify(s.weapons.snapshot())));
  assert.ok(cp.weapons.guns.length === 2 && cp.weapons.grenades === CONFIG.grenade.start - 1, 'a found gun, a grenade thrown');
  assert.ok(cp.weapons.guns[1].mag < W[cp.weapons.guns[1].id].magSize, 'a magazine that was fired from');
  assert.deepEqual(cp.survivors, [{ id: 'human', health: s.player.health, downs: 0, boxes: 1, dead: false }]);
  assert.equal(cp.draws.items[need], 'ammo', 'what the director laid since the start is part of the draw now');
  assert.deepEqual(cp.taken, s.part('items').taken.slice().sort((a, b) => a - b));
  assert.equal(Object.keys(cp.doors).length, Object.keys(level.doors).length);
  assert.deepEqual(s.campaign.stored(), { chapter: 'c1', id: 'market', zh: '农贸市场北门', en: 'Market north door', beyond: true, time: cp.time, downs: 0, retries: 0 });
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
  assert.equal(t.player.health, Math.max(R.liftHealth, cp.survivors[0].health));
  assert.deepEqual(JSON.parse(JSON.stringify(t.weapons.snapshot())), cp.weapons, 'every gun\'s magazine and reserve, the grenades, the gun in hand');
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

test('checkpoint: with less than 25 health stored, a resumed run begins with 25', () => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  s.player.damage(s.player.health - 7, null, 'acid');
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.step();
  assert.equal(stored(storage).checkpoint.survivors[0].health, 7);
  const t = stage({ storage });
  t.start({ resume: true });
  assert.equal(t.player.health, 25);
});

test('checkpoint: failing after the market counts a retry; the retry begins at the market with what was carried there', () => {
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
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1 } }, 'the checkpoint is as it was, with one retry counted');

  // "Retry from checkpoint", on the same page.
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.player.alive, s.player.downed], [market.spawn[0].x, market.spawn[0].z, true, false]);
  assert.deepEqual(JSON.parse(JSON.stringify(s.weapons.snapshot())), cp.weapons);
  assert.equal(s.player.health, Math.max(25, cp.survivors[0].health));
  assert.equal(s.part('survivor').boxes, cp.survivors[0].boxes);
  assert.equal(s.campaign.snapshot().clock, cp.time);
  assert.deepEqual([s.part('checkpoint').retries, s.campaign.snapshot().survivor.downs], [1, 0], 'the downs after the checkpoint went with the failed attempt');
  assert.equal(s.campaign.snapshot().survivor.nextBar, 40, 'the bar is as it was at the checkpoint');

  // Arriving: the checkpoint is gone, the chapter is done with its time, and the result says how it went.
  s.run(2);
  s.campaign.finish();
  assert.equal(s.ended.length, 2);
  const result = s.ended[1];
  assert.deepEqual([result.done, result.failed, result.downs, result.retries], [true, false, 0, 1]);
  assert.ok(Math.abs(result.time - (cp.time + 2)) < 0.05, `the time of the line of play that arrived: ${result.time}`);
  const save = stored(storage);
  assert.equal(save.checkpoint, null);
  assert.deepEqual(save.chapters, { c1: { done: true, lamps: 1, time: result.time } });
  assert.equal(s.campaign.stored(), null);
  // A start with resume and nothing stored begins at the beginning.
  s.start({ resume: true });
  assert.deepEqual([s.player.pos.x, s.player.pos.z, s.campaign.snapshot().time], [0, 13, 0]);
  assert.equal(stored(storage).checkpoint.id, 'start');
  assert.deepEqual(stored(storage).chapters, { c1: { done: true, lamps: 1, time: result.time } }, 'what was finished stays finished');
  assert.deepEqual([...storage.touched].sort(), [KEY]);
  assert.equal(storage.data.get('zombie-night:best'), BEST);
});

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
  assert.deepEqual(stored(storage).checkpoint, { ...cp, tally: { downs: 0, retries: 1 } }, 'the checkpoint is as it was, with one retry counted');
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

test('checkpoint: one that this build cannot place, or that storage will not keep, is no checkpoint', () => {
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
    'draws of another level': (save) => { save.checkpoint.draws.standers.pop(); },
    'not this game\'s form': (save) => { save.checkpoint.weapons = 'all of them'; },
  };
  for (const [name, change] of Object.entries(damage)) {
    const save = JSON.parse(good);
    change(save);
    const t = stage({ storage: storageStandIn({ [KEY]: JSON.stringify(save) }) });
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

test('checkpoint: not written from the ground; written when the player stands', () => {
  const storage = storageStandIn();
  const { s } = playedToMarket(storage);
  const market = s.campaign.chapter.level.checkpoints.find((cp) => cp.id === 'market');
  s.fell();
  s.put(market.spawn[0].x, market.spawn[0].z);
  s.run(1);
  assert.equal(stored(storage).checkpoint.id, 'start');
  s.run(R.box.time + 0.2, { heal: true });
  s.run(0.1, { heal: false });
  assert.equal(s.player.downed, false);
  const cp = stored(storage).checkpoint;
  assert.deepEqual([cp.id, cp.tally.downs, cp.survivors[0].downs, cp.survivors[0].health], ['market', 1, 1, 25]);
  // Resumed, the next time down has the second bar.
  const t = stage({ storage });
  t.start({ resume: true });
  t.fell();
  assert.equal(t.campaign.snapshot().survivor.bar, 25);
  assert.equal(t.campaign.snapshot().survivor.downs, 2, 'the tally goes on from the checkpoint');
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
    health: s.player.health, alive: s.player.alive,
    guns: s.weapons.slots.filter((w) => w.unlocked).map((w) => w.id), current: s.weapons.current.id, grenades: s.weapons.grenades,
  });
  const fresh = fields(stage());
  const ways = {
    'left while standing': (s) => { s.run(1); },
    'left while down': (s) => { s.fell(); s.run(2); },
    'left while down with a gun put away': (s) => { s.weapons.unlock('smg'); s.run(1); s.fell(); s.run(1); },
    'left while holding the heal control': (s) => { s.part('survivor').takeBox(); s.player.damage(50, null, 'acid'); s.run(1.5, { heal: true }); },
    'failed': (s) => { s.fell(); s.run(41); },
    'failed by the tool': (s) => { s.fell(); s.run(1); s.campaign.fail(); },
    'finished': (s) => { s.run(1); s.campaign.finish(); },
    'finished from the ground': (s) => { s.fell(); s.run(1); s.campaign.finish(); },
  };
  for (const [name, play] of Object.entries(ways)) {
    const s = stage();
    s.start();
    play(s);
    s.input.state.heal = false;
    s.toWave();
    assert.deepEqual(fields(s), fresh, name);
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
