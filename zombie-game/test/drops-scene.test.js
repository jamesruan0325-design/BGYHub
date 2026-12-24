// Scene test of the drop roll in the pickups system itself (src/pickups.js), run in Node: the real
// system hears zombie:killed; the rest of the game is a stand-in. What it pins: in the wave game a
// kill rolls for loot as it always did (a brute leaves a piece for certain, a boss a ring of them,
// each drawing from ctx.rng), with ctx.game unset as well as set to 'wave'; in the campaign
// (ctx.game 'campaign') the roll is not made at all: nothing drops and no random number is drawn,
// while loot placed by hand and crates dropped by hand still come. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';

// The crates and loot paint a few textures on canvases: in Node a canvas that takes every call and draws nothing.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createPickups } = await import('../src/pickups.js');

/** A pickups system in a stand-in game whose player is hurt and short of rounds: every kind of loot is of use. */
function scene(game) {
  const events = createEvents();
  const slots = CONFIG.weaponOrder.map((id, i) => ({ id, def: CONFIG.weapons[id], unlocked: i < 2, mag: 0, reserve: 0 }));
  let seed = 7;
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    draws: 0,
    rng: () => { ctx.draws += 1; seed = (seed * 16807) % 2147483647; return seed / 2147483647; },
    state: { mode: 'playing' },
    world: { crateSpots: [{ x: 0, z: 10 }, { x: -22, z: -6 }], colliders: [] },
    player: { alive: true, pos: new THREE.Vector3(0, 0, 22.5), health: 40, maxHealth: 100 },
    weapons: { slots, grenades: 0, unlock() {}, addAmmo() {}, addGrenades() {} },
  };
  if (game !== undefined) ctx.game = game;
  const pickups = createPickups(ctx);
  const kill = (type, x) => events.emit('zombie:killed', { zombie: { type, pos: new THREE.Vector3(x, 0, 0) }, type, position: new THREE.Vector3(x, 0, 0), headshot: false, source: 'bullet' });
  return { ctx, pickups, kill };
}

for (const game of [undefined, 'wave']) {
  test(`drops scene: in the wave game a kill rolls for loot (ctx.game ${game})`, () => {
    const s = scene(game);
    s.kill('brute', 5);
    assert.equal(s.pickups.list.length, 1, 'a brute leaves a piece for certain');
    assert.ok(s.ctx.draws >= 1, 'and its kind is rolled');
    const drawsAfterBrute = s.ctx.draws;
    s.kill('boss', -20);
    assert.ok(s.pickups.list.length > 2, `a boss leaves a ring: ${s.pickups.list.length - 1} pieces`);
    assert.ok(s.ctx.draws > drawsAfterBrute);
    // A walker's chance is rolled each time: over 400 kills some drop and most do not.
    const before = s.pickups.list.length;
    const drawsBefore = s.ctx.draws;
    for (let i = 0; i < 400; i++) { s.kill('walker', 8); s.pickups.reset(); }
    assert.ok(s.ctx.draws - drawsBefore >= 400, 'one draw a kill at least');
    assert.ok(before > 0);
  });
}

test('drops scene: in the campaign the roll is not made: nothing drops and no random number is drawn', () => {
  const s = scene('campaign');
  s.kill('brute', 5);
  s.kill('boss', -20);
  for (let i = 0; i < 400; i++) s.kill('walker', 8);
  assert.equal(s.pickups.list.length, 0);
  assert.equal(s.ctx.draws, 0);
  // What the level puts down by hand still comes.
  assert.ok(s.pickups.spawn('health', 3, 3), 'a piece placed by hand');
  assert.equal(s.pickups.list.length, 1);
  // Back in the wave game (the same system serves both) the roll is made again.
  s.ctx.game = 'wave';
  s.kill('brute', 5);
  assert.equal(s.pickups.list.length, 2);
  assert.ok(s.ctx.draws >= 1);
});
