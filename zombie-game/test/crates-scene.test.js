// Scene test of the crate schedule in the pickups system itself (src/pickups.js), run in Node: the real system
// hears the director's wave:clear and drops its crate; the rest of the game is a stand-in (a player who stands
// still, the arena's crate spots, a weapon list that only says which guns are owned). What it pins: after each
// wave comes the crate CONFIG.waves.weaponCrateAfterWave names for it, and a supply crate after every other wave,
// in a run that opens each crate before the next wave ends. Run: npm test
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

const TABLE = CONFIG.waves.weaponCrateAfterWave;
const LAST = Math.max(...Object.keys(TABLE).map(Number)) + 1;

function scene() {
  const events = createEvents();
  const slots = CONFIG.weaponOrder.map((id, i) => ({ id, unlocked: i === 0 }));
  let seed = 1;
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    rng: () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; },
    state: { mode: 'playing' },
    world: { crateSpots: [{ x: 0, z: 10 }, { x: -22, z: -6 }, { x: 22, z: -4 }, { x: 0, z: -22 }, { x: -30, z: 29 }, { x: 10, z: 34 }], colliders: [] },
    player: { alive: true, pos: new THREE.Vector3(0, 0, 22.5) },
    weapons: { slots, unlock: (id) => { slots.find((s) => s.id === id).unlocked = true; } },
  };
  const pickups = createPickups(ctx);
  /** The wave is cleared: the weapon id of the crate it brought (null for supplies), or undefined for none. */
  function clear(wave) {
    const before = new Set(pickups.list);
    events.emit('wave:clear', { wave });
    const added = pickups.list.filter((c) => !before.has(c));
    assert.ok(added.length <= 1, `wave ${wave}: one crate at most`);
    return added.length ? added[0].weaponId : undefined;
  }
  return { pickups, slots, ctx, clear };
}

test('crates scene: each wave brings the crate of the schedule, every gun once, in a run that opens them at once', () => {
  const s = scene();
  for (let wave = 1; wave <= LAST; wave++) {
    const got = s.clear(wave);
    assert.equal(got, TABLE[wave] || null, `after wave ${wave}`);
    if (got) s.ctx.weapons.unlock(got);     // opened at once
    s.pickups.reset();                       // and the field is clear again before the next wave
  }
});
