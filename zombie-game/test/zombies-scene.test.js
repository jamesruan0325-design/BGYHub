// Scene tests of what the second game mode asks of the horde (src/zombies.js), run in Node: the real
// zombie system in a small stand-in for the rest of the game (a player who stands still, no world,
// no path field). What it pins: spawn() with rise false puts a zombie on its feet at once, with no
// mound and no random number more than a climb draws; a dormant zombie is alive, can be hit, and
// neither moves, turns, groans nor draws a random number until wake() or a blow; remove() takes a
// zombie out with no event, no corpse and no blast, and its record goes back to the pool. A spawn
// with no options is the spawn it always was. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createZombies } from '../src/zombies.js';

const STEP = 1 / 60;
const EVENTS = ['zombie:spawn', 'zombie:hit', 'zombie:killed', 'zombie:groan', 'zombie:wake', 'boss:spawn', 'explosion', 'acid:splash'];

/**
 * A horde in a stand-in game: the player stands at the origin, alive, in a run that is playing.
 * `heard` collects every event of the horde by name, `blasts` every ctx.explode call, `draws`
 * counts the random numbers the horde asked ctx.rng for.
 */
function scene() {
  const events = createEvents();
  const heard = [];
  for (const name of EVENTS) events.on(name, (e) => heard.push({ name, e }));
  const blasts = [];
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    quality: CONFIG.quality.low, state: { mode: 'playing' }, draws: 0,
    rng: () => { ctx.draws += 1; return 0.5; },
    player: { pos: new THREE.Vector3(0, 0, 0), alive: true, radius: CONFIG.player.radius, damage() { return 0; }, knockback() {} },
    world: null, nav: null,
    explode: (position, options) => { blasts.push({ position: position.clone(), ...options }); },
  };
  const zombies = createZombies(ctx);
  ctx.zombies = zombies;
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) zombies.update(STEP); };
  /** Bodies and parts the horde would draw now: the instance counts of its meshes, summed. */
  const drawn = () => {
    let n = 0;
    ctx.scene.traverse((o) => { if (o.isInstancedMesh) n += o.count; });
    return n;
  };
  const names = () => heard.map((h) => h.name);
  return { ctx, zombies, events, heard, names, blasts, run, drawn };
}

test('zombies scene: a spawn with no options climbs out of the ground, as it always did', () => {
  const s = scene();
  const z = s.zombies.spawn('walker', 0, -12, null);
  assert.equal(z.state, 'rising');
  assert.equal(z.dormant, false);
  assert.equal(z.bodyTop, 0, 'nothing of it is above the ground yet');
  s.run(CONFIG.zombie.riseTime + 0.1);
  assert.equal(z.state, 'chase');
  s.run(2);
  assert.ok(z.pos.z > -12 + 0.5, `it walks at the player: z ${z.pos.z}`);
});

test('zombies scene: rise false puts a zombie on its feet at once, with the random numbers of a climb and no mound', () => {
  const a = scene();
  const b = scene();
  const climbs = a.zombies.spawn('walker', 0, -12, null);
  const stands = b.zombies.spawn('walker', 0, -12, null, { rise: false });
  assert.equal(b.ctx.draws, a.ctx.draws, 'the same draws from ctx.rng as a spawn that climbs');
  assert.equal(stands.state, 'chase');
  assert.equal(stands.dormant, false);
  assert.equal(stands.bodyTop, stands.height - 2 * stands.def.headRadius, 'its whole body can be hit at once');
  assert.ok(stands.headY > 1, `its head is above the ground: ${stands.headY}`);
  assert.ok(climbs.headY < stands.headY, 'the one that climbs is still down');
  // A mound is drawn as loose earth round a climbing zombie: the standing one has none.
  a.zombies.update(STEP);
  b.zombies.update(STEP);
  assert.ok(a.drawn() > b.drawn(), `parts drawn with a mound ${a.drawn()}, without ${b.drawn()}`);
  b.run(1);
  assert.ok(stands.pos.z > -12 + 0.5, `it hunts at once: z ${stands.pos.z}`);
});

test('zombies scene: a dormant zombie is alive and stands; it does not move, turn, groan or draw a random number', () => {
  const s = scene();
  const z = s.zombies.spawn('walker', 3, -12, null, { rise: false, dormant: true });
  assert.equal(z.alive, true);
  assert.equal(z.dormant, true);
  assert.equal(s.zombies.count, 1);
  const before = { x: z.pos.x, z: z.pos.z, yaw: z.yaw, draws: s.ctx.draws };
  s.heard.length = 0;
  s.run(12);            // longer than the longest pause between two groans
  assert.equal(z.pos.x, before.x);
  assert.equal(z.pos.z, before.z);
  assert.equal(z.yaw, before.yaw);
  assert.equal(s.ctx.draws, before.draws, 'no random number while it stands');
  assert.deepEqual(s.names(), [], 'no event while it stands');
  assert.equal(z.state, 'chase');
  // It is there to be hit: the game's own ray cast finds it.
  const hit = s.zombies.raycast(new THREE.Vector3(3, 1, 0), new THREE.Vector3(0, 0, -1), 50);
  assert.ok(hit && hit.zombie === z, 'a ray down its line meets it');
});

test('zombies scene: wake() starts the hunt, once', () => {
  const s = scene();
  const z = s.zombies.spawn('walker', 0, -12, null, { rise: false, dormant: true });
  s.run(1);
  s.heard.length = 0;
  assert.equal(s.zombies.wake(z), true);
  assert.equal(z.dormant, false);
  assert.deepEqual(s.heard.map((h) => [h.name, h.e.zombie === z, h.e.hurt]), [['zombie:wake', true, false]]);
  assert.equal(s.zombies.wake(z), false, 'a zombie that is awake is not woken again');
  assert.equal(s.zombies.wake(null), false);
  assert.equal(s.heard.length, 1, 'and nothing is said of it');
  s.run(2);
  assert.ok(z.pos.z > -12 + 0.5, `it walks at the player: z ${z.pos.z}`);
});

test('zombies scene: a blow wakes a dormant zombie; one that kills it only kills it', () => {
  const s = scene();
  const z = s.zombies.spawn('brute', 0, -12, null, { rise: false, dormant: true });
  s.heard.length = 0;
  const res = s.zombies.damage(z, 10, { source: 'bullet' });
  assert.equal(res.killed, false);
  assert.equal(z.dormant, false);
  assert.equal(z.health, z.maxHealth - 10);
  assert.deepEqual(s.names(), ['zombie:hit', 'zombie:wake']);
  assert.equal(s.heard[1].e.hurt, true);
  s.run(2);
  assert.ok(z.pos.z > -12 + 0.3, `it hunts: z ${z.pos.z}`);

  const t = scene();
  const w = t.zombies.spawn('walker', 0, -12, null, { rise: false, dormant: true });
  t.heard.length = 0;
  assert.equal(t.zombies.damage(w, 1e4, { source: 'bullet' }).killed, true);
  assert.deepEqual(t.names(), ['zombie:hit', 'zombie:killed'], 'killed outright: no waking is told');
  assert.equal(w.alive, false);
});

test('zombies scene: a dormant zombie that climbs out first stands still once it is up', () => {
  const s = scene();
  const z = s.zombies.spawn('walker', 0, -12, null, { dormant: true });
  assert.equal(z.state, 'rising');
  s.run(CONFIG.zombie.riseTime + 0.5);
  assert.equal(z.state, 'chase');
  assert.equal(z.dormant, true);
  const at = z.pos.z;
  s.run(3);
  assert.equal(z.pos.z, at);
});

test('zombies scene: remove() takes a zombie out with no event, no corpse and no blast', () => {
  const s = scene();
  const walker = s.zombies.spawn('walker', 2, -10, null, { rise: false });
  const burster = s.zombies.spawn('exploder', -2, -10, null, { rise: false });
  const sleeper = s.zombies.spawn('runner', 0, -20, null, { rise: false, dormant: true });
  s.run(0.5);
  assert.equal(s.zombies.count, 3);
  s.heard.length = 0;
  assert.equal(s.zombies.remove(burster), true);
  assert.equal(s.zombies.remove(sleeper), true);
  assert.equal(s.zombies.count, 1);
  assert.deepEqual(s.zombies.list, [walker]);
  assert.equal(burster.alive, false);
  assert.equal(sleeper.alive, false);
  assert.deepEqual(s.names(), [], 'no event');
  assert.equal(s.blasts.length, 0, 'the burster does not go off');
  assert.equal(s.zombies.remove(burster), false, 'it is gone: a second call does nothing');
  assert.equal(s.zombies.remove(null), false);
  assert.equal(s.zombies.remove({ alive: true }), false, 'not a zombie of this horde');
  assert.equal(s.zombies.remove(walker), true);
  assert.equal(s.zombies.count, 0);
  s.zombies.update(STEP);
  assert.equal(s.drawn(), 0, 'nothing is left to draw: no body lies there');
  assert.equal(s.blasts.length, 0);
  assert.deepEqual(s.names(), []);
  // The records went back to the pool: the next zombie gets one of them, and nothing of the last.
  const next = s.zombies.spawn('walker', 0, -12, null);
  assert.ok([walker, burster, sleeper].includes(next), 'a removed record is used again');
  assert.equal(next.dormant, false);
  assert.equal(next.alive, true);
  assert.equal(next.state, 'rising');
});

test('zombies scene: removing the boss leaves no boss behind', () => {
  const s = scene();
  const boss = s.zombies.spawn('boss', 0, -15, null, { rise: false, dormant: true });
  assert.equal(s.zombies.boss, boss);
  assert.equal(s.zombies.remove(boss), true);
  assert.equal(s.zombies.boss, null);
});
