// Scene tests of what the second game mode asks of the weapon system (src/weapons.js), run in Node
// against a small stand-in for the rest of the game. What it pins: snapshot() holds the guns that
// are unlocked, each magazine and reserve, the grenades and the gun in hand, as plain data that
// survives JSON; restore() of a snapshot gives the same state back, also in a fresh weapon system;
// restore() trusts nothing it is given (it may come from storage); and while the player is down
// (player.downed) the pistol is the only gun: the gun in hand goes away, no other comes out, no
// grenade is thrown. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';

// The view-models paint a few textures on canvases: in Node a canvas that takes every call and draws nothing.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createWeapons } = await import('../src/weapons.js');

const STEP = 1 / 60;
const W = CONFIG.weapons;
const ORDER = CONFIG.weaponOrder;

/** A weapon system in a stand-in game with nothing to shoot at. `heard` collects weapon events by name. */
function scene() {
  const events = createEvents();
  const heard = [];
  for (const name of ['weapon:switch', 'weapon:denied', 'weapon:fire', 'weapon:unlock']) events.on(name, (e) => heard.push({ name, ...e }));
  const input = { state: { fire: false, ads: false, switchTo: null, switchDelta: 0, reloadPressed: false, grenadePressed: false, lookX: 0, lookY: 0 } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    rng: () => 0.5, input,
    world: { colliders: [], bounds: null, raycast: () => null },
    player: {
      alive: true, downed: false, onGround: true, moveAmount: 0, sprinting: false, pos: new THREE.Vector3(),
      getEyePosition: (v) => v.set(0, 1.6, 0),
      getAimDirection: (v) => v.set(0, 0, -1),
      addViewKick() {},
    },
    zombies: { list: [], raycast: () => null, damage() {}, getHeadPosition: (z, v) => v },
    barrels: { raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode() {},
  };
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  /** Run the weapons for `seconds` with the input as given (one-frame keys are cleared after the first frame). */
  function run(seconds, st = {}) {
    Object.assign(input.state, { fire: false, ads: false, switchTo: null, switchDelta: 0, grenadePressed: false, reloadPressed: false }, st);
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      weapons.update(STEP);
      input.state.switchTo = null; input.state.switchDelta = 0; input.state.grenadePressed = false; input.state.reloadPressed = false;
    }
  }
  const take = (id) => { run(CONFIG.switchTime + 0.2, { switchTo: ORDER.indexOf(id) }); assert.equal(weapons.current.id, id); };
  /** Everything a checkpoint is to bring back, read from the system itself. */
  const state = () => ({
    current: weapons.current.id, grenades: weapons.grenades,
    slots: weapons.slots.map((s) => ({ id: s.id, unlocked: s.unlocked, mag: s.mag, reserve: s.reserve })),
  });
  return { ctx, weapons, heard, run, take, state };
}

/** A run that has found three more guns, fired some of each, thrown a grenade, and holds the rifle. */
function played() {
  const s = scene();
  for (const id of ['shotgun', 'rifle', 'sniper']) s.weapons.unlock(id);
  s.take('shotgun');
  s.run(2.5, { fire: true });
  s.take('pistol');
  s.run(1, { fire: true });
  s.run(1.5, { grenadePressed: true });
  s.take('rifle');
  s.run(0.7, { fire: true });
  s.run(0.3);
  return s;
}

test('weapons: snapshot() holds the unlocked guns, their rounds, the grenades and the gun in hand, as JSON keeps them', () => {
  const s = played();
  const snap = s.weapons.snapshot();
  assert.equal(snap.current, 'rifle');
  assert.equal(snap.grenades, CONFIG.grenade.start - 1);
  assert.deepEqual(snap.guns.map((g) => g.id), ['pistol', 'shotgun', 'rifle', 'sniper'], 'the unlocked guns, in slot order');
  const by = Object.fromEntries(snap.guns.map((g) => [g.id, g]));
  assert.equal(by.pistol.reserve, null, 'an endless reserve is written as null');
  assert.ok(by.pistol.mag < W.pistol.magSize, 'the pistol was fired');
  assert.ok(by.shotgun.mag < W.shotgun.magSize || by.shotgun.reserve < W.shotgun.reserveStart, 'the shotgun was fired');
  assert.ok(by.rifle.mag < W.rifle.magSize, 'the rifle was fired');
  assert.deepEqual(by.sniper, { id: 'sniper', mag: W.sniper.magSize, reserve: W.sniper.reserveStart });
  assert.deepEqual(JSON.parse(JSON.stringify(snap)), snap, 'nothing is lost in JSON');
  // A snapshot is a copy: playing on does not change it.
  const kept = JSON.stringify(snap);
  s.run(0.5, { fire: true });
  assert.equal(JSON.stringify(snap), kept);
});

test('weapons: restore() of a snapshot gives the same state, in the same system and in a fresh one', () => {
  const s = played();
  const before = s.state();
  const snap = JSON.parse(JSON.stringify(s.weapons.snapshot()));      // as storage hands it back
  // Play on, differently, then go back.
  s.weapons.unlock('launcher');
  s.run(1, { fire: true });
  s.weapons.addGrenades(2);
  assert.notDeepEqual(s.state(), before);
  assert.equal(s.weapons.restore(snap), true);
  assert.deepEqual(s.state(), before);
  assert.deepEqual(s.weapons.snapshot(), snap, 'and the snapshot of that is the snapshot');

  const fresh = scene();
  assert.equal(fresh.weapons.restore(snap), true);
  assert.deepEqual(fresh.state(), before);
  // The gun in hand comes up and fires: nothing of the old run's timing is left in the way.
  fresh.heard.length = 0;
  fresh.run(CONFIG.switchTime + 0.3, { fire: true });
  assert.ok(fresh.heard.some((h) => h.name === 'weapon:fire' && h.weaponId === 'rifle'), 'the rifle fires after a restore');
});

test('weapons: restore() trusts nothing: unknown guns, wild counts and a gun in hand that is locked', () => {
  const s = scene();
  assert.equal(s.weapons.restore({
    current: 'launcher',                 // not among the guns below
    grenades: 99,
    guns: [
      { id: 'rifle', mag: 500, reserve: 1e9 },
      { id: 'shotgun', mag: -3, reserve: 'many' },
      { id: 'flamethrower', mag: 10, reserve: 10 },
      { id: 'pistol', mag: 4, reserve: 7 },
      null,
    ],
  }), true);
  const by = Object.fromEntries(s.weapons.slots.map((slot) => [slot.id, slot]));
  assert.equal(s.weapons.current.id, 'pistol', 'a gun in hand that is not unlocked falls back to the pistol');
  assert.equal(s.weapons.grenades, CONFIG.grenade.max);
  assert.deepEqual([by.rifle.unlocked, by.rifle.mag, by.rifle.reserve], [true, W.rifle.magSize, W.rifle.reserveMax]);
  assert.deepEqual([by.shotgun.unlocked, by.shotgun.mag, by.shotgun.reserve], [true, 0, 0]);
  assert.deepEqual([by.pistol.unlocked, by.pistol.mag, by.pistol.reserve], [true, 4, Infinity], 'the pistol keeps its endless reserve');
  assert.equal(by.launcher.unlocked, false);
  assert.equal(by.smg.unlocked, false);

  for (const junk of [null, undefined, 7, 'x', {}, { guns: 'pistol' }]) {
    const t = scene();
    t.weapons.unlock('rifle');
    assert.equal(t.weapons.restore(junk), false, `restore(${JSON.stringify(junk)})`);
    assert.equal(t.weapons.current.id, 'pistol');
    assert.deepEqual(t.weapons.slots.filter((slot) => slot.unlocked).map((slot) => slot.id), ['pistol'], 'a plain reset');
    assert.equal(t.weapons.grenades, CONFIG.grenade.start);
  }
  // An empty list of guns still leaves the pistol.
  const u = scene();
  assert.equal(u.weapons.restore({ current: 'pistol', grenades: 0, guns: [] }), true);
  assert.equal(u.weapons.slots[0].unlocked, true);
  assert.equal(u.weapons.grenades, 0);
});

test('weapons: down, the pistol is the only gun', () => {
  const s = scene();
  s.weapons.unlock('rifle');
  s.weapons.unlock('shotgun');
  s.take('rifle');
  s.heard.length = 0;
  s.ctx.player.downed = true;
  s.run(STEP);
  assert.equal(s.weapons.current.id, 'pistol', 'the rifle is put away at once');
  assert.deepEqual(s.heard.filter((h) => h.name === 'weapon:switch').map((h) => h.weaponId), ['pistol']);
  // No other gun comes out: by its key (answered as a key that was not taken), by the wheel, by a crate.
  s.heard.length = 0;
  s.run(0.5, { switchTo: ORDER.indexOf('rifle') });
  assert.equal(s.weapons.current.id, 'pistol');
  assert.deepEqual(s.heard.filter((h) => h.name === 'weapon:denied').map((h) => [h.what, h.index]), [['slot', ORDER.indexOf('rifle')]]);
  s.run(0.5, { switchDelta: 1 });
  assert.equal(s.weapons.current.id, 'pistol');
  assert.equal(s.weapons.unlock('smg'), true);
  assert.equal(s.weapons.current.id, 'pistol', 'a gun found while down is kept for later');
  // No grenade is thrown.
  const grenades = s.weapons.grenades;
  s.heard.length = 0;
  s.run(1.5, { grenadePressed: true });
  assert.equal(s.weapons.grenades, grenades);
  assert.equal(s.weapons.grenadesInFlight.filter((g) => g.active).length, 0);
  assert.ok(s.heard.some((h) => h.name === 'weapon:denied' && h.what === 'grenade'), 'the press is answered');
  // The pistol fires as ever.
  s.heard.length = 0;
  s.run(0.5, { fire: true });
  assert.ok(s.heard.some((h) => h.name === 'weapon:fire' && h.weaponId === 'pistol'));

  // On its feet again every gun is back.
  s.ctx.player.downed = false;
  s.take('rifle');
  s.take('smg');
  const before = s.weapons.grenades;
  s.run(1.5, { grenadePressed: true });
  assert.equal(s.weapons.grenades, before - 1);
});

test('weapons: standing up again, the gun that was put away is in the hand, and a new run remembers nothing of it', () => {
  const s = scene();
  s.weapons.unlock('rifle');
  s.take('rifle');
  s.ctx.player.downed = true;
  s.run(1);
  assert.equal(s.weapons.current.id, 'pistol');
  s.heard.length = 0;
  s.ctx.player.downed = false;
  s.run(STEP);
  assert.equal(s.weapons.current.id, 'rifle', 'back in the hand in the step the player stands');
  assert.deepEqual(s.heard.filter((h) => h.name === 'weapon:switch').map((h) => h.weaponId), ['rifle']);
  // Once back it is not asked for again: the player may choose another.
  s.take('pistol');
  s.run(1);
  assert.equal(s.weapons.current.id, 'pistol');
  // Down with the pistol in hand: nothing was put away, so nothing comes back.
  s.ctx.player.downed = true;
  s.run(0.5);
  s.ctx.player.downed = false;
  s.run(0.5);
  assert.equal(s.weapons.current.id, 'pistol');
  // Down with the rifle, and the run is left: the next run starts with the pistol and stays with it.
  s.take('rifle');
  s.ctx.player.downed = true;
  s.run(0.5);
  s.weapons.reset();
  s.ctx.player.downed = false;
  s.weapons.unlock('rifle');
  s.take('pistol');
  s.run(1);
  assert.equal(s.weapons.current.id, 'pistol', 'reset() forgot the gun that was put away');
});
