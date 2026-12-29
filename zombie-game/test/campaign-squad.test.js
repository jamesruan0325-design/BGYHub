// Tests in Node of the squad that walks (src/campaign/squad.js, src/campaign/squadbody.js): the
// real campaign, the real chapter, the real horde and the player's real body (src/player.js),
// which the test steers by its keys as a player does.
//
// What it pins: who is in a run's list and what a companion's body is; that a companion's body
// moves nothing of the player's (camera, input, the events a HUD hears, the body itself); the
// slots in the frame of the way, at a bend, at a wall and at a shut door; the line of fire; the
// 0.9 m a companion keeps; that the player's step is the same with companions as without; the
// run that catches up; the placing with its two causes, never in view; no shut door passed; the
// first room; the last shutter, the gate and the lamps with four; and what is drawn of a
// companion: the figures made for a run and given back after it, the pose from what the body
// does, the way it faces, the lamp, and nothing drawn in the step a companion is put somewhere.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';

// The stage is tools/lib/squad-stage.js: it also puts the canvas in place that the arena's kit paints on.
import { stage, withSquad, alone, noLead, endsInTheHall, leading, STEP, NORTH, SOUTH } from '../tools/lib/squad-stage.js';

const { COMPANIONS, slotOffset, slotPlace, laneAt, figurePose, speedOver, newTrail, createSquad } = await import('../src/campaign/squad.js');
const { createBody, standInContext } = await import('../src/campaign/squadbody.js');

const S = CONFIG.campaign.squad;
const P = CONFIG.player;
/** What a body says on the page's bus: the events a HUD and the sound hear of the player. */
const BODY_EVENTS = ['player:hurt', 'player:died', 'player:heal', 'player:jump', 'player:land', 'player:step'];

const gapOf = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
/** A body's middle is inside a solid of the chapter. */
function inSolid(s, b) {
  for (const c of s.campaign.chapter.level.colliders) {
    if (c.solid && c.active !== false && b.pos.x > c.minX && b.pos.x < c.maxX && b.pos.z > c.minZ && b.pos.z < c.maxZ) return true;
  }
  return false;
}
/** How a place lies to the player's line of fire: {along, lat, half, inside} (laneAt, with no margin). */
function inLane(s, x, z) {
  const out = { along: 0, lat: 0, half: 0 };
  const inside = laneAt(S.lane, s.player.pos.x, s.player.pos.z, s.player.yaw, x, z, 0, out);
  return { ...out, inside };
}
/** The harness's own "in view": the world's raycast at eye height from one place to another. */
function sees(s, from, x, z) {
  const d = Math.hypot(x - from.x, z - from.z);
  if (d < 0.05) return true;
  const eye = new THREE.Vector3(from.x, P.eyeHeight, from.z);
  const hit = s.ctx.world.raycast(eye, new THREE.Vector3((x - from.x) / d, 0, (z - from.z) / d), d);
  return !hit || hit.dist >= d - 0.02;
}
/** Where a slot lies for a player at (x, z), by the way's own direction there. */
function slotAt(s, slot, x = s.player.pos.x, z = s.player.pos.z) {
  const f = { x: 0, z: 0 };
  s.campaign.chapter.fields.route.sampleDir(x, z, f);
  const o = slotOffset(S.slots, slot, f.x, f.z, { x: 0, z: 0 });
  return { x: x + o.x, z: z + o.z, fx: f.x, fz: f.z };
}

// ---- who is in a run, and what a companion's body is ----------------------------------------------------

test('squad: a run has four survivors, the player first, then zhou at the rear, hui to the left and shitou to the right; each is a body a zombie can hunt', () => {
  assert.deepEqual([S.size, S.armed], [4, true]);
  assert.deepEqual(COMPANIONS, [{ id: 'zhou', slot: 'rear' }, { id: 'hui', slot: 'left' }, { id: 'shitou', slot: 'right', quiet: 'point' }]);
  const s = stage();
  assert.deepEqual(s.ctx.survivors, [s.player], 'before a run: the wave game\'s list');
  s.start();
  const squad = s.ctx.survivors;
  assert.equal(squad[0], s.player, 'the player\'s own object first');
  assert.deepEqual(squad.slice(1).map((b) => [b.id, b.slot, b.standIn]), [['zhou', 'rear', undefined], ['hui', 'left', undefined], ['shitou', 'right', undefined]]);
  for (const b of squad.slice(1)) {
    // What a zombie needs of a body (design 4.2), with the player's own numbers.
    assert.ok(Number.isFinite(b.pos.x) && Number.isFinite(b.pos.y) && Number.isFinite(b.pos.z) && Number.isFinite(b.vel.x) && Number.isFinite(b.vel.z));
    assert.deepEqual([b.radius, b.alive, b.onGround, b.downed, b.health, b.maxHealth, b.stamina], [s.player.radius, true, true, false, s.player.health, s.player.maxHealth, P.stamina]);
    assert.notEqual(b, s.player);
    // A blow takes a share of what it would take of the player (rules.teammateDamageMul); not armed
    // (0 as well as false), it does nothing. A shove moves it, as it moves the player.
    for (const off of [false, 0]) assert.equal(withSquad({ armed: off }, () => b.damage(50, b.pos, 'melee')), 0);
    assert.deepEqual([b.health, b.alive], [100, true]);
    const taken = 50 * CONFIG.campaign.rules.teammateDamageMul;
    assert.ok(taken > 0 && taken < 50);
    assert.equal(b.damage(50, b.pos, 'melee'), taken);
    assert.deepEqual([b.health, b.alive], [100 - taken, true]);
    b.knockback(1, 0, 5);
    assert.ok(b.vel.x > 4, 'shoved');
    b.vel.set(0, 0, 0);
  }
  // A field for each, on each, and the horde is handed them index for index.
  const fields = s.campaign.chapter.fields;
  assert.equal(s.ctx.navs, fields.bySurvivor);
  assert.equal(fields.bySurvivor.length, 4);
  squad.forEach((b, i) => assert.ok(fields.bySurvivor[i].distanceTo(b.pos.x, b.pos.z) < 0.6, `field ${i} leads to survivor ${i}`));
  // A companion is in nothing the player's body collides with.
  assert.ok(squad.slice(1).every((b) => !s.ctx.world.colliders.includes(b) && !s.ctx.zombies.list.includes(b)));
  // The snapshot: the player first, as 'you'; and what the tools count of each companion.
  s.run(0.1);
  const snap = s.campaign.snapshot().squad;
  assert.deepEqual(snap.map((m) => m.id), ['you', 'zhou', 'hui', 'shitou']);
  assert.deepEqual(Object.keys(snap[1]), ['id', 'x', 'z', 'yaw', 'health', 'down', 'held', 'dead', 'aboard', 'downs', 'bar', 'barMax', 'boxes', 'coming', 'slot', 'doing', 'hunters', 'hunted', 'gun', 'mag', 'reloading', 'target']);
  assert.deepEqual(Object.keys(snap[0]), Object.keys(snap[1]));
  assert.deepEqual(snap.map((m) => [m.slot, m.doing]), [[null, 'free'], ['rear', 'slot'], ['left', 'slot'], ['right', 'slot']]);
  const tally = s.squad().tally();
  assert.deepEqual(tally.map((t) => t.id), ['zhou', 'hui', 'shitou']);
  assert.deepEqual(Object.keys(tally[0]), ['id', 'seconds', 'placed', 'why', 'farthest', 'shortened', 'lane', 'walled', 'close', 'crowd', 'nearest', 'off', 'poses', 'briefest', 'brought', 'shots', 'hits', 'kills', 'damage', 'cone', 'mate', 'held', 'spared', 'bursts', 'reloads', 'care']);
  assert.deepEqual(tally.map((t) => [t.poses, t.briefest]), [[0, null], [0, null], [0, null]], 'nobody has changed a pose yet');
  assert.deepEqual([Object.keys(tally[0].seconds), Object.keys(tally[0].why)], [['slot', 'sprint', 'placed', 'fight', 'lift', 'give', 'heal', 'fetch', 'free', 'held', 'down', 'dead', 'aboard'], ['far', 'lost']]);
  assert.ok(Math.abs(tally[0].seconds.slot - 0.1) < 1e-9 && tally[0].seconds.sprint === 0 && tally[0].seconds.placed === 0);
  // The director and the gate use the squad's numbers; with the companions unarmed (a tool's
  // switch) they keep those of a survivor alone, for the run that begins so.
  assert.equal(s.campaign.part('road').director.snapshot().solo, false);
  withSquad({ armed: 0 }, () => {
    s.games.enter('wave');
    s.start();
    assert.equal(s.campaign.part('road').director.snapshot().solo, true);
    assert.equal(s.campaign.part('survivor').records.length, 1, 'and the rules know the player alone');
  });
  s.games.enter('wave');
  s.start();
  assert.deepEqual(s.campaign.part('survivor').records.map((r) => r.id), ['human', 'zhou', 'hui', 'shitou'], 'armed, the companions\' records stand beside the player\'s');
  // Leaving gives the wave game its list of one back; the next run has the same three bodies again, whole.
  const bodies = squad.slice(1);
  s.games.enter('wave');
  assert.deepEqual(s.ctx.survivors, [s.player]);
  assert.equal(s.ctx.navs, null);
  s.start();
  assert.deepEqual(s.ctx.survivors.slice(1), bodies);
  assert.deepEqual(s.squad().tally().map((t) => t.seconds.slot), [0, 0, 0], 'the count begins again with the run');
  s.games.enter('wave');
  // With the size at 1 the run's list is the player alone, with one field.
  alone(() => {
    s.start();
    assert.deepEqual(s.ctx.survivors, [s.player]);
    assert.equal(s.campaign.chapter.fields.bySurvivor.length, 1);
    assert.deepEqual(s.campaign.snapshot().squad.map((m) => m.id), ['you']);
    assert.deepEqual(s.squad().tally(), []);
    s.run(0.5);
    s.games.enter('wave');
  });
});

test('squad: with the size at 1 no body and no figure is made and the page\'s random stream is not drawn from; a run of four draws 64 numbers more, for its figures, when it is entered, and none after', () => {
  const random = Math.random;
  let draws = 0;
  Math.random = () => { draws += 1; return random(); };
  try {
    // Three starts each: a first one (the chapter is built), one after the run was left, one of a new try (not left).
    const starts = () => {
      const s = stage();
      const out = [];
      let before = draws;
      s.start(); out.push(draws - before);
      before = draws; s.run(0.5); out.push(draws - before);
      s.games.enter('wave');
      before = draws; s.start(); out.push(draws - before);
      before = draws; s.start(); s.run(0.5); out.push(draws - before);
      return { s, out };
    };
    const one = alone(() => starts().out);
    const { s, out: four } = starts();
    assert.equal(four[0], one[0] + 64, 'entering a run of four draws what a run of one draws and the ids of the figures\' 16 objects');
    assert.equal(four[1], one[1], 'the steps draw what the steps of one draw');
    assert.equal(four[2], one[2] + 64, 'left and entered again: the figures are made again');
    assert.equal(four[3], one[3], 'a new try of the run that is on keeps its figures');
    // A body by itself: made, stepped, hurt, reset.
    const mid = draws;
    const b = createBody(s.ctx, { id: 'x', slot: 'rear' });
    b.drive.moveY = 1;
    for (let i = 0; i < 30; i++) b.update(STEP);
    b.reset();
    assert.equal(draws, mid);
  } finally {
    Math.random = random;
  }
});

test('squad: a companion\'s body moves nothing of the player\'s: not the camera, not the input, not the body, and nothing a HUD hears', () => withSquad({ armed: true }, () => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  s.along(3);
  s.run(1);
  const cam = s.ctx.camera;
  let projections = 0;
  const update = cam.updateProjectionMatrix.bind(cam);
  cam.updateProjectionMatrix = () => { projections += 1; return update(); };
  const camera = () => [cam.position.x, cam.position.y, cam.position.z, cam.rotation.x, cam.rotation.y, cam.rotation.z, cam.fov, cam.aspect, cam.rotation.order];
  const body = () => [s.player.pos.x, s.player.pos.y, s.player.pos.z, s.player.vel.x, s.player.vel.z, s.player.yaw, s.player.pitch, s.player.health, s.player.stamina, s.player.alive];
  const was = { camera: camera(), input: JSON.stringify(s.ctx.input), body: body() };
  s.heard.length = 0;
  // The player's own body is not stepped: whatever moves now, a companion moved it. The three
  // run after a goal 15 m off, are shoved, are hurt (armed: a blow counts, half of it) and one is struck to the ground.
  const [zhou, hui, shitou] = s.mates();
  zhou.pos.z += 15; hui.pos.z += 15; shitou.pos.z += 15;
  let most = 0;
  for (let i = 0; i < 240; i++) {
    s.campaign.step(STEP);
    if (i === 30) zhou.knockback(1, 0, 6);
    if (i === 60) assert.ok(hui.damage(30, s.player.pos, 'melee') > 0);
    if (i === 90) shitou.damage(1000, s.player.pos, 'melee');
    most = Math.max(most, Math.hypot(zhou.vel.x, zhou.vel.z));
  }
  assert.ok(most > P.walkSpeed + 1, `a companion ran: ${most.toFixed(1)} m/s`);
  assert.ok(hui.health < 100 && shitou.alive === true && shitou.downed === true, 'the blows counted on the bodies they hit');
  assert.deepEqual(camera(), was.camera, 'the camera');
  assert.equal(projections, 0, 'the camera\'s projection');
  assert.equal(JSON.stringify(s.ctx.input), was.input, 'the input');
  assert.deepEqual(body(), was.body, 'the player\'s body');
  assert.deepEqual(s.heard.filter((h) => BODY_EVENTS.includes(h.name)), [], 'what a HUD hears of a body');
  // The page's bus does not reach a companion either: a blast that shakes the player's view is not theirs to hear.
  const context = standInContext(s.ctx, {});
  let listening = 0;
  const on = s.events.on;
  s.events.on = (...args) => { listening += 1; return on.apply(s.events, args); };
  createBody(s.ctx, { id: 'x', slot: 'rear' });
  s.events.on = on;
  assert.equal(listening, 0);
  assert.notEqual(context.camera, cam);
  assert.notEqual(context.input, s.ctx.input);
  assert.deepEqual([context.weapons, context.debug], [null, null]);
  assert.equal(context.world, s.ctx.world, 'the chapter\'s own colliders');
  assert.equal(context.zombies, s.ctx.zombies);
}));

test('squad: the player\'s steps are the same with companions as without: walking through where they stand, frame for frame', () => {
  // In the first room, with its shutter down: nothing is on the road, so nothing but a companion could differ.
  const script = (s) => {
    const track = [];
    const each = () => track.push([s.player.pos.x, s.player.pos.z, s.player.vel.x, s.player.vel.z, s.player.stamina]);
    s.start();
    const posts = s.campaign.chapter.level.checkpoints[0].spawn;
    for (const p of [posts[1], posts[3], posts[2], posts[0], posts[3], posts[1], posts[2], posts[3], posts[0]]) { s.walkTo(p.x, p.z, { each, max: 6 }); s.run(0.3, each); }
    s.walkTo(posts[1].x, posts[1].z, { each, max: 6, sprint: true });
    const steps = s.heard.filter((h) => h.name === 'player:step').length;
    return { track, steps, s };
  };
  const four = script(stage());
  const one = alone(() => script(stage()));
  assert.ok(four.track.length > 300 && four.steps > 5);
  assert.deepEqual(four.track, one.track);
  assert.equal(four.steps, one.steps, 'and as many footsteps are heard: a companion\'s are not on the page\'s bus');
  // The companions were walked through, and stepped aside: the count of the squad's own guard is 0.
  assert.deepEqual(four.s.squad().tally().map((t) => t.shortened), [0, 0, 0]);
  assert.ok(four.s.squad().tally().some((t) => t.off > 0.01), 'somebody left their place for the player');
});

// ---- the slots --------------------------------------------------------------------------------------------

test('squad: a slot is laid out in the frame of the way: 1.7 m to a side and 2 m back, 3.4 m back for the rear, 4 m ahead for the point', () => {
  const L = S.slots;
  assert.deepEqual([L.side, L.back, L.rear, L.point], [1.7, 2.0, 3.4, 4]);
  const at = (slot, fx, fz) => { const o = slotOffset(L, slot, fx, fz, { x: 0, z: 0 }); return [+o.x.toFixed(6), +o.z.toFixed(6)]; };
  // The way leads north (-Z): left is west (-X), behind is south (+Z).
  assert.deepEqual([at('left', 0, -1), at('right', 0, -1), at('rear', 0, -1), at('point', 0, -1)], [[-1.7, 2], [1.7, 2], [0, 3.4], [0, -4]]);
  // The way leads east (+X): left is north (-Z), behind is west (-X).
  assert.deepEqual([at('left', 1, 0), at('right', 1, 0), at('rear', 1, 0), at('point', 1, 0)], [[-2, -1.7], [-2, 1.7], [-3.4, 0], [4, 0]]);
  // A slot that is not free is drawn in toward the player: the first share of the offset that is
  // open ground with a free line; then the free place round the player nearest the slot; then the player's own.
  const open = (limit) => ({ isWalkable: (x) => x <= limit, hasLineOfSight: () => true });
  const place = (nav, ok) => { const p = slotPlace(nav, 10, 5, 4, 0, { x: 0, z: 0 }, ok); return [+p.x.toFixed(3), +p.z.toFixed(3)]; };
  assert.deepEqual(place(open(20)), [14, 5]);
  assert.deepEqual(place(open(13.5)), [13, 5]);
  assert.deepEqual(place(open(12)), [12, 5]);
  assert.deepEqual(place(open(11.5)), [11.4, 5], 'no share is free: the ring\'s place nearest the slot');
  assert.deepEqual(place(open(11)), [10.7, 6.212], 'and the nearest of those that are open');
  assert.deepEqual(place(open(5)), [10, 5], 'nothing round the player is free: the player\'s own place');
  assert.deepEqual(place({ isWalkable: () => true, hasLineOfSight: (ax, az, bx) => bx <= 12 }), [12, 5], 'open ground behind a wall is no place');
  assert.deepEqual(place(null), [14, 5]);
  assert.deepEqual(place(null, (x) => x < 13.5), [13, 5], 'and what else a place must be is asked of each');
});

test('squad: at a bend of the way the slots turn with the way, whichever way the player looks, and the companions walk to them', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const nav = c.fields.bySurvivor[0];
  // Along the way from the start: places where the three slots are free, with the way's direction there.
  const free = [];
  const f = { x: 0, z: 0 };
  let x = 0;
  let z = 4;
  for (let k = 0; k < 800 && c.fields.route.distanceTo(x, z) > 30; k++) {
    if (!c.fields.route.sampleDir(x, z, f)) break;
    const all = COMPANIONS.every((who) => {
      const o = slotOffset(S.slots, who.slot, f.x, f.z, { x: 0, z: 0 });
      const p = slotPlace(nav, x, z, o.x, o.z, { x: 0, z: 0 });
      return Math.abs(p.x - (x + o.x)) < 1e-9 && Math.abs(p.z - (z + o.z)) < 1e-9 && !c.level.zoneAt(x, z).mood.includes('safe');
    });
    if (all) free.push({ x, z, fx: f.x, fz: f.z });
    x += f.x * 0.5;
    z += f.z * 0.5;
  }
  // Two of them where the way's directions differ by more than 60 degrees: either side of a bend.
  let pair = null;
  for (let i = 0; i < free.length && !pair; i++) {
    for (let j = i + 1; j < free.length && j < i + 40 && !pair; j++) {
      if (free[i].fx * free[j].fx + free[i].fz * free[j].fz < 0.5) pair = [free[i], free[j]];
    }
  }
  assert.ok(pair, `the way has a bend with room for the squad on both sides (${free.length} free places)`);
  for (const spot of pair) {
    const way = Math.atan2(-spot.fx, -spot.fz);
    // Along the way, and a quarter turn to either hand: the slots lie where the way says, not where the look does.
    for (const look of [way, way + Math.PI / 2, way - Math.PI / 2]) {
      s.put(spot.x, spot.z, look);
      s.run(2.5);
      for (const b of s.mates()) {
        const at = slotAt(s, b.slot);
        assert.ok(Math.hypot(b.pos.x - at.x, b.pos.z - at.z) < 0.3,
          `${b.id} at (${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}), its slot at (${at.x.toFixed(2)}, ${at.z.toFixed(2)}), the look ${look.toFixed(2)}`);
      }
    }
  }
  // The two sides of the bend are different frames: the same slot lies elsewhere relative to the player.
  const [a, b] = pair;
  const oa = slotOffset(S.slots, 'rear', a.fx, a.fz, { x: 0, z: 0 });
  const ob = slotOffset(S.slots, 'rear', b.fx, b.fz, { x: 0, z: 0 });
  assert.ok(Math.hypot(oa.x - ob.x, oa.z - ob.z) > S.slots.rear * 0.9);
  // Walked through, not put: from the first side of the bend to the second on the player's own feet.
  s.put(a.x, a.z, Math.atan2(-a.fx, -a.fz));
  s.run(1);
  let worst = 0;
  const each = () => { for (const m of s.mates()) worst = Math.max(worst, gapOf(m, s.player)); };
  const left = (x, z) => c.fields.route.distanceTo(x, z);
  for (let i = 0; i < 300 && left(s.player.pos.x, s.player.pos.z) > left(b.x, b.z) + 1; i++) s.along(0.1, { each });
  assert.ok(s.walkTo(b.x, b.z, { max: 5, each }) < 5, 'the player is round the bend');
  s.player.yaw = Math.atan2(-b.fx, -b.fz);
  s.run(2.5);
  for (const m of s.mates()) {
    const at = slotAt(s, m.slot);
    assert.ok(Math.hypot(m.pos.x - at.x, m.pos.z - at.z) < 0.3, `${m.id} is ${Math.hypot(m.pos.x - at.x, m.pos.z - at.z).toFixed(2)} m from its slot after the bend`);
  }
  assert.ok(worst < S.sprintBeyond, `nobody fell ${worst.toFixed(1)} m behind on the way round`);
  assert.deepEqual(s.squad().tally().map((t) => [t.placed, t.walled, t.shortened]), [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
}));

test('squad: a slot in a wall is drawn to open ground on the player\'s side; one beyond a shut door is not taken, and nobody stands in a solid', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const nav = c.fields.bySurvivor[0];
  // Along the way: the first place where a side slot lies in a wall or behind one.
  const f = { x: 0, z: 0 };
  let x = 0;
  let z = 4;
  let spot = null;
  for (let k = 0; k < 1500 && !spot; k++) {
    if (!c.fields.route.sampleDir(x, z, f)) break;
    for (const slot of ['left', 'right']) {
      const o = slotOffset(S.slots, slot, f.x, f.z, { x: 0, z: 0 });
      if (!nav.isWalkable(x + o.x, z + o.z) && !nav.isWalkable(x + o.x * 0.75, z + o.z * 0.75)) spot = { x, z, slot, wish: { x: x + o.x, z: z + o.z } };
    }
    x += f.x * 0.25;
    z += f.z * 0.25;
  }
  assert.ok(spot, 'the way passes a wall nearer than a side slot');
  s.put(spot.x, spot.z, Math.atan2(-f.x, -f.z));
  s.run(3);
  const who = s.mates().find((b) => b.slot === spot.slot);
  const goal = s.squad().goals().find((g) => g.id === who.id);
  assert.ok(Math.hypot(goal.x - spot.wish.x, goal.z - spot.wish.z) > 0.4, 'its goal is not the slot in the wall');
  assert.ok(nav.isWalkable(goal.x, goal.z) && nav.hasLineOfSight(spot.x, spot.z, goal.x, goal.z), 'but open ground with a free line to the player');
  assert.ok(Math.hypot(who.pos.x - goal.x, who.pos.z - goal.z) < 0.3, `and it stands there: ${Math.hypot(who.pos.x - goal.x, who.pos.z - goal.z).toFixed(2)} m off`);
  const all = [s.player, ...s.mates()];
  for (const b of s.mates()) {
    assert.equal(inSolid(s, b), false, `${b.id} stands in no solid`);
    for (const o of all) if (o !== b) assert.ok(gapOf(b, o) >= S.keep - 0.02, `${b.id} keeps ${gapOf(b, o).toFixed(2)} m`);
  }
  // On the real grid, at the shut gate: the point's own place 4 m ahead is beyond it.
  const gate = c.level.doors.gate;
  const south = gate.r[3];
  assert.equal(gate.step, 0);
  const o = slotOffset(S.slots, 'point', 0, -1, { x: 0, z: 0 });
  const p = slotPlace(nav, 0, south + 1.6, o.x, o.z, { x: 0, z: 0 });
  assert.ok(south + 1.6 + o.z < gate.r[1], 'the slot lies north of the gate');
  assert.ok(p.z > south && nav.isWalkable(p.x, p.z) && nav.hasLineOfSight(0, south + 1.6, p.x, p.z), `the place taken is on the player's side: (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
  // And with the gate open the slot itself is free.
  s.campaign.setDoor('gate', gate.steps);
  const q = slotPlace(c.fields.bySurvivor[0], 0, south + 1.6, o.x, o.z, { x: 0, z: 0 });
  assert.deepEqual([q.x, q.z], [0, south + 1.6 - 4]);
}));

test('squad: nobody passes a shut door: at the shut gate the one who leads waits on the player\'s side, and goes through when it opens', () => leading(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const gate = c.level.doors.gate;
  const south = gate.r[3];
  s.put(0, south + 1.6, NORTH + 0.6);                       // looking past the gate's middle: the line of fire is elsewhere
  let northmost = Infinity;
  s.run(5, () => { for (const b of s.mates()) northmost = Math.min(northmost, b.pos.z); });
  const lead = s.mate('shitou');
  assert.equal(lead.slot, 'point');
  const face = Math.max(...gate.colliders.filter((k) => k.active !== false).map((k) => k.maxZ));
  assert.ok(face <= south && face > gate.r[1]);
  assert.ok(northmost > face + P.radius - 0.01, `nobody was pressed into the shut leaves: z ${northmost.toFixed(2)}, their south face ${face}`);
  assert.ok(Math.abs(lead.pos.z - (south + 1.6)) < 2, 'the one who leads stands by the player');
  assert.deepEqual(s.squad().tally().map((t) => [t.walled, t.placed]), [[0, 0], [0, 0], [0, 0]]);
  // The gate opens: the slot beyond it is free now, and the one who leads walks through.
  s.campaign.setDoor('gate', gate.steps);
  s.run(4);
  assert.ok(lead.pos.z < gate.r[1] - 0.5, `the one who leads is through: z ${lead.pos.z.toFixed(2)}`);
  assert.equal(inSolid(s, lead), false);
}));

test('squad: the first room: the companions wait at the places the level gives them, clear of the tables and the chain, and follow when the shutter is up', () => {
  const s = stage({ horde: false });
  s.start();
  const c = s.campaign.chapter;
  const level = c.level;
  const posts = level.checkpoints[0].spawn;
  const door = level.doors.shutterA;
  const tables = level.dress.filter((d) => d.use === 'table' && level.zoneAt(d.x, d.z) && level.zoneAt(d.x, d.z).id === level.start.zone);
  assert.equal(tables.length, 2);
  const [zhou, hui, shitou] = s.mates();
  assert.deepEqual([[zhou.pos.x, zhou.pos.z], [hui.pos.x, hui.pos.z], [shitou.pos.x, shitou.pos.z]], [[posts[3].x, posts[3].z], [posts[1].x, posts[1].z], [posts[2].x, posts[2].z]]);
  // The player takes what lies on the tables and stands at the chain; nobody follows, nobody is in the way.
  let nearest = Infinity;
  let doorway = Infinity;          // metres a companion's middle was from the shutter's opening, taken 2 m deep into the room
  let between = Infinity;          // metres a companion's middle was from the straight walks of the player: start to gun, gun to chain, chain to door
  const walks = [[posts[0], { x: 3.5, z: 10.3 }], [{ x: 3.5, z: 10.3 }, door.chain.stand], [door.chain.stand, { x: 0, z: door.r[3] }]];
  const offLine = (p, a, b) => {
    const dx = b.x - a.x; const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t);
  };
  const each = () => {
    for (const b of s.mates()) {
      for (const t of tables) nearest = Math.min(nearest, Math.max(Math.abs(b.pos.x - t.x) - t.w / 2, Math.abs(b.pos.z - t.z) - t.d / 2));
      nearest = Math.min(nearest, Math.hypot(b.pos.x - door.chain.stand.x, b.pos.z - door.chain.stand.z) - P.radius);
      doorway = Math.min(doorway, Math.max(door.r[0] - b.pos.x, b.pos.x - door.r[2], b.pos.z - (door.r[3] + 2)));
    }
  };
  // Where they wait: nobody before the shutter's opening, nobody on the player's way to the gun, the chain or the door.
  each();
  for (const b of s.mates()) for (const [a, c] of walks) between = Math.min(between, offLine({ x: b.pos.x, z: b.pos.z }, a, c));
  assert.ok(between > S.keep + 0.4, `the nearest a waiting companion stands to the player's way through the room: ${between.toFixed(2)} m`);
  // And two of them are inside the first view of a wide page (16 to 9: 53.8 degrees to a side),
  // outside the line of fire of a gun that points where that view looks, with its margin.
  const first = level.start.yaw;
  const bearing = (p) => Math.atan2(-(p.x - posts[0].x), -(p.z - posts[0].z));
  const off = (p) => Math.abs(Math.atan2(Math.sin(bearing(p) - first), Math.cos(bearing(p) - first))) * 180 / Math.PI;
  const gunTable = tables.find((t) => t.x > 0);
  assert.ok(off(gunTable) < 2, 'the first view looks at the gun\'s table');
  const halfWide = Math.atan(Math.tan(P.fov * Math.PI / 360) * 16 / 9) * 180 / Math.PI;
  const inFirstView = [posts[1], posts[2], posts[3]].filter((p) => off(p) < halfWide - 3);
  assert.deepEqual(inFirstView, [posts[1], posts[2]], 'the two beside the car are in the first picture; the third waits beside the shutter');
  for (const p of inFirstView) assert.equal(inLane(s, p.x, p.z).inside || laneAt(S.lane, posts[0].x, posts[0].z, first, p.x, p.z, 0.55, { along: 0, lat: 0, half: 0 }), false, 'and not in the line of fire');
  for (const t of tables) { s.walkTo(t.x, t.z + 0.9, { each, max: 8 }); s.run(1, each); }
  s.walkTo(door.chain.stand.x, door.chain.stand.z, { each, max: 8 });
  s.player.yaw = NORTH;
  s.run(3, each);
  assert.ok(nearest > P.radius, `the nearest a companion's edge came to a table or to the chain's standing place: ${nearest.toFixed(2)} m`);
  assert.ok(doorway > P.radius + 0.5, `nobody waits before the shutter's opening: the nearest was ${doorway.toFixed(2)} m beside it`);
  for (const [b, post] of [[zhou, posts[3]], [hui, posts[1]], [shitou, posts[2]]]) {
    assert.ok(Math.hypot(b.pos.x - post.x, b.pos.z - post.z) < 0.3, `${b.id} is back at its place`);
  }
  assert.deepEqual(s.campaign.snapshot().squad.slice(1).map((m) => [m.slot, m.doing]), [['rear', 'slot'], ['left', 'slot'], ['right', 'slot']]);
  assert.equal(s.campaign.snapshot().clock, 0, 'the chapter\'s clock has not started');
  // No chain is worked and nothing is taken by a companion standing beside it: a companion put at the chain raises nothing.
  hui.pos.set(door.chain.stand.x, 0, door.chain.stand.z);
  s.put(posts[0].x, posts[0].z);
  s.run(4);
  assert.equal(door.step, 0, 'the shutter is down');
  // The shutter goes up and the player walks out: everybody comes through the doorway, in no solid on the way.
  s.open();
  let solid = 0;
  s.along(6, { each: () => { for (const b of s.mates()) if (inSolid(s, b)) solid += 1; } });
  s.run(2);
  for (const b of s.mates()) {
    assert.ok(b.pos.z < door.r[1], `${b.id} is out on the road: z ${b.pos.z.toFixed(1)}`);
    assert.ok(gapOf(b, s.player) < 6, `${b.id} is ${gapOf(b, s.player).toFixed(1)} m from the player`);
  }
  assert.equal(solid, 0);
});

test('squad: the third leads while the road is quiet and the player walks or stands; nobody leads a player who runs', () => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  s.put(0.5, -6, NORTH);
  s.run(2);
  const director = s.campaign.part('road').director;
  const quiet = () => director.state === 'quiet' && !director.resting;
  const shitou = s.mate('shitou');
  const ahead = () => s.player.pos.z - shitou.pos.z;             // the way leads north here
  const fast = () => Math.hypot(s.player.vel.x, s.player.vel.z);
  assert.ok(quiet(), 'the road is quiet after the first shutter');
  assert.ok(shitou.slot === 'point' && ahead() > 2.5, `standing: the third is ${ahead().toFixed(1)} m ahead`);
  const steps = { walking: 0, running: 0, again: 0 };
  s.walkTo(0.5, -16, { look: NORTH, max: 4, each: () => { assert.ok(quiet()); assert.equal(shitou.slot, 'point', 'beside a player who walks'); steps.walking += 1; } });
  // The player runs: the one ahead cannot stay ahead of them, and takes its slot at their side
  // (from the step the squad reads the run off the player's place: 0.3 m/s over a walk).
  let behind = 0;
  s.walkTo(0.5, -40, { look: NORTH, sprint: true, max: 6, each: () => {
    assert.ok(quiet());
    if (fast() <= P.walkSpeed + 0.5) return;
    steps.running += 1;
    assert.equal(shitou.slot, 'right', `a player who runs at ${fast().toFixed(1)} m/s is led by nobody`);
    if (ahead() < 0) behind += 1;
  } });
  assert.ok(steps.walking > 60 && steps.running > 120 && behind > 30, `${JSON.stringify(steps)}; at the player's side or behind in ${behind} steps of the run`);
  // Walking again, it is led again.
  s.walkTo(0.5, -48, { look: NORTH, max: 4, each: () => { assert.ok(quiet()); if (fast() < P.walkSpeed + 0.2) { steps.again += 1; assert.equal(shitou.slot, 'point'); } } });
  assert.ok(steps.again > 30);
});

test('squad: while the player stands in a shelter every goal is wholly inside it: the one who leads does not stand out on the street before the first room\'s open door', () => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const level = c.level;
  const door = level.doors.shutterA;
  const room = level.zones.find((z) => z.id === level.start.zone);
  const director = s.campaign.part('road').director;
  assert.equal(room.mood, 'safe');
  const inside = (p, r) => !(p.x < room.minX + r || p.x > room.maxX - r || p.z < room.minZ + r || p.z > room.maxZ - r);
  // The shutter is up and the road is quiet: the third leads. The player stands a step and a
  // half inside the doorway, looking out. The point, 4 m ahead, is open ground in plain sight
  // on the street; so are three quarters and half of the way to it.
  s.walkTo(0, door.r[3] + 1.6, { max: 6 });
  s.player.yaw = NORTH;
  const nav = c.fields.bySurvivor[0];
  for (const share of [1, 0.75, 0.5]) {
    const z = s.player.pos.z - S.slots.point * share;
    assert.ok(z < door.r[1] && nav.isWalkable(0, z) && nav.hasLineOfSight(s.player.pos.x, s.player.pos.z, 0, z), `${share} of the way to the point is on the street, open and seen`);
  }
  let outside = 0;
  let led = 0;
  s.run(3, () => {
    if (director.state === 'quiet' && !director.resting && s.mate('shitou').slot === 'point') led += 1;
    for (const g of s.squad().goals()) if (!inside(g, P.radius)) outside += 1;
  });
  assert.ok(led > 150, `the third led in ${led} of 180 steps`);
  assert.equal(outside, 0, 'no goal lay outside the room, or with a shoulder in its doorway');
  for (const b of s.mates()) assert.ok(inside(b.pos, P.radius - 0.05), `${b.id} stands inside: ${b.pos.x.toFixed(2)}, ${b.pos.z.toFixed(2)}`);
  // A step out of the door, and the one who leads is out on the street ahead.
  s.walkTo(0, door.r[1] - 2, { max: 6 });
  s.player.yaw = NORTH;
  s.run(2.5);
  assert.ok(s.mate('shitou').pos.z < s.player.pos.z - 2, 'outside, it leads');
});

// ---- the line of fire ---------------------------------------------------------------------------------------

test('squad: the line of fire is 12 degrees to either side of the aim, out to 10 m', () => {
  assert.deepEqual(S.lane, { angle: 12, length: 10 });
  const out = { along: 0, lat: 0, half: 0 };
  const tan = Math.tan(12 * Math.PI / 180);
  // Looking north from (3, 5): 6 m ahead and 1 m to the right.
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 4, -1, 0, out), true);
  assert.ok(Math.abs(out.along - 6) < 1e-9 && Math.abs(out.lat - 1) < 1e-9 && Math.abs(out.half - 6 * tan) < 1e-9);
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3 + 6 * tan + 0.01, -1, 0, out), false, 'just outside the edge');
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3 + 6 * tan + 0.01, -1, 0.1, out), true, 'which a margin takes in');
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3 - 6 * tan + 0.01, -1, 0, out), true, 'the left edge');
  assert.ok(out.lat < 0, 'left of the aim is negative');
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3, -4.99, 0, out), true);
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3, -5.01, 0, out), false, 'beyond 10 m');
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3, 6, 0, out), false, 'behind the gun');
  assert.equal(laneAt(S.lane, 3, 5, NORTH, 3, 6, 5, out), false, 'whatever the margin');
  // Looking east (a quarter turn to the right): ahead is +X, and right of the aim is +Z.
  assert.equal(laneAt(S.lane, 0, 0, -Math.PI / 2, 5, 0.5, 0, out), true);
  assert.ok(Math.abs(out.along - 5) < 1e-9 && Math.abs(out.lat - 0.5) < 1e-9);
  assert.equal(laneAt({ angle: 30, length: 3 }, 0, 0, NORTH, 1, -2, 0, out), true, 'the numbers are the config\'s');
  assert.equal(laneAt({ angle: 30, length: 3 }, 0, 0, NORTH, 1, -4, 0, out), false);
});

/** The squad standing in its slots on the straight, wide street, the player looking along the way. */
function onTheStreet(options = {}) {
  const s = stage({ horde: false, ...options });
  s.start();
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(2);
  return s;
}

test('squad: a companion in the line of fire steps out of it to the nearer side, and stays out for as long as the aim does', () => noLead(() => {
  for (const turn of [0.06, -0.06]) {
    const s = onTheStreet();
    const zhou = s.mate('zhou');
    assert.ok(Math.hypot(zhou.pos.x - 0.5, zhou.pos.z - (-30 + S.slots.rear)) < 0.3, 'the rear slot is straight behind');
    // The player turns round, a little past the one behind them: that one is in the lane, nearer one edge.
    s.player.yaw = SOUTH + turn;
    const first = inLane(s, zhou.pos.x, zhou.pos.z);
    assert.ok(first.inside && Math.abs(first.lat) > 0.1 && Math.abs(first.lat) < first.half, JSON.stringify(first));
    let inside = 0;
    let crossed = false;
    s.run(3, () => {
      const now = inLane(s, zhou.pos.x, zhou.pos.z);
      if (now.inside) inside += STEP;
      if (now.lat * first.lat < 0) crossed = true;
      for (const b of [s.mate('hui'), s.mate('shitou')]) assert.equal(inLane(s, b.pos.x, b.pos.z).inside, false, `${b.id} beside the player was never in it`);
    });
    const last = inLane(s, zhou.pos.x, zhou.pos.z);
    assert.equal(crossed, false, 'it left by the nearer side, not across the aim');
    assert.ok(inside < 0.5, `it was out of the lane after ${inside.toFixed(2)} s`);
    assert.ok(!last.inside && Math.abs(last.lat) > last.half + P.radius, `and stands clear of its edge by more than a body's half width: ${(Math.abs(last.lat) - last.half).toFixed(2)} m`);
    assert.ok(Math.abs(s.squad().tally()[0].lane - inside) < 2 * STEP, 'the squad counts the same seconds');
    assert.ok(gapOf(zhou, s.player) < 5, 'it is still behind the player');
    // The aim goes back up the road: the one behind is back in its slot.
    s.player.yaw = NORTH;
    s.run(2.5);
    assert.ok(Math.hypot(zhou.pos.x - 0.5, zhou.pos.z - (-30 + S.slots.rear)) < 0.3);
  }
}));

test('squad: a companion does not walk through the line of fire to its slot: it waits on its own side for the aim to turn, two and a half seconds, and only then crosses at a run', () => noLead(() => {
  const scene = () => {
    const s = onTheStreet();
    const hui = s.mate('hui');
    const slot = slotAt(s, 'left');
    assert.ok(Math.hypot(hui.pos.x - slot.x, hui.pos.z - slot.z) < 0.3);
    // The player looks back down the road; the one from the left slot is put far out on the other side of the aim.
    s.player.yaw = SOUTH;
    hui.pos.set(0.5 + 4.5, 0, slot.z);
    const from = inLane(s, hui.pos.x, hui.pos.z);
    const to = inLane(s, slot.x, slot.z);
    assert.ok(from.lat * to.lat < 0 && !to.inside && from.along > 1 && to.along > 1, 'body and slot on either side of the aim, ahead of the gun');
    let inside = 0;
    let crossed = false;
    const watch = () => {
      const now = inLane(s, hui.pos.x, hui.pos.z);
      if (now.inside) inside += STEP;
      if (now.lat * from.lat < 0) crossed = true;
    };
    return { s, hui, slot, watch, seen: () => [crossed, inside] };
  };
  // The aim stays. For 2.4 s it is never across and never in the lane: it has come up to the lane's edge and waits.
  const a = scene();
  a.s.run(2.4, a.watch);
  assert.deepEqual(a.seen(), [false, 0], '2.4 s: never across, never in the lane');
  const wait = inLane(a.s, a.hui.pos.x, a.hui.pos.z);
  assert.ok(Math.abs(wait.lat) < 2.5 && Math.hypot(a.hui.vel.x, a.hui.vel.z) < 0.1, `it stands at the lane's edge, ${Math.abs(wait.lat).toFixed(2)} m from the aim`);
  // Then it crosses, at a run, and is in its slot: a player who stands and aims does not keep it out for good.
  a.s.run(2, a.watch);
  assert.equal(a.seen()[0], true, 'it crossed');
  assert.ok(a.seen()[1] > 0 && a.seen()[1] < 0.4, `${a.seen()[1].toFixed(2)} s in the line of fire on the way`);
  assert.ok(Math.hypot(a.hui.pos.x - a.slot.x, a.hui.pos.z - a.slot.z) < 0.3, 'and stands in its slot');
  // The aim turns away after a second: it walks to its slot at once, and was never in the line of fire.
  const b = scene();
  b.s.run(1, b.watch);
  b.s.player.yaw = NORTH;
  b.s.run(2.5, () => assert.equal(inLane(b.s, b.hui.pos.x, b.hui.pos.z).inside, false));
  assert.ok(Math.hypot(b.hui.pos.x - b.slot.x, b.hui.pos.z - b.slot.z) < 0.3);
  assert.deepEqual([b.seen(), b.s.squad().tally()[1].lane], [[false, 0], 0]);
}));

test('squad: the last shutter is not kept open by the line of fire: with the player at the chain aiming across the doorway, whoever is outside comes in', () => noLead(() => endsInTheHall(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const door = c.level.doors.shutterB;
  const hall = c.level.zones.find((z) => z.id === door.chain.zone);
  s.campaign.setDoor('gate', c.level.doors.gate.steps);
  const WEST = Math.PI / 2;
  // The player at the chain, aiming along the inside of the doorway; two are put out on the forecourt, one in the doorway.
  s.put(door.chain.stand.x, door.chain.stand.z, WEST);
  s.run(2);
  const inside = (b) => !(b.pos.x < hall.minX + b.radius || b.pos.x > hall.maxX - b.radius || b.pos.z < hall.minZ + b.radius || b.pos.z > hall.maxZ - b.radius);
  s.keys(0, 0);
  s.mate('hui').pos.set(0, 0, hall.maxZ + 1);
  s.mate('zhou').pos.set(-1, 0, hall.maxZ + 2.5);
  s.mate('shitou').pos.set(1.4, 0, hall.maxZ + 0.1);
  const cross = inLane(s, 0, hall.maxZ - 0.6);
  assert.ok(cross.inside, 'the line of fire lies across the way in');
  assert.deepEqual(s.mates().map(inside), [false, false, false]);
  const took = (() => { for (let i = 0; i < 600; i++) { if (s.mates().every(inside)) return i * STEP; s.player.yaw = WEST; s.step(); } return Infinity; })();
  assert.ok(took < 2.5, `everybody was inside after ${took.toFixed(2)} s, the aim never turning`);
  for (let i = 0; i < 600 && s.campaign.snapshot().state === 'playing'; i++) { s.player.yaw = WEST; s.step(); }
  assert.equal(s.campaign.snapshot().state, 'done', 'and the shutter came down');
})));

test('squad: the one who leads does not lead from inside the line of fire: ahead of a player who aims up the road it walks beside the lane', () => leading(() => {
  const s = onTheStreet();
  const lead = s.mate('shitou');
  assert.equal(lead.slot, 'point');
  s.run(3);
  const at = inLane(s, lead.pos.x, lead.pos.z);
  assert.ok(at.along > 3 && at.along < 5, `it is ahead: ${at.along.toFixed(2)} m`);
  assert.ok(!at.inside && Math.abs(at.lat) > at.half + P.radius, `and beside the lane: ${Math.abs(at.lat).toFixed(2)} m from the aim where the lane is ${at.half.toFixed(2)} m to a side`);
  // The player looks aside: the slot itself, 4 m up the way, is free.
  s.player.yaw = NORTH + 1.2;
  s.run(3);
  const slot = slotAt(s, 'point');
  assert.ok(Math.hypot(lead.pos.x - slot.x, lead.pos.z - slot.z) < 0.3);
}));

test('squad: in an alley a companion in the line of fire steps to the wall beside it; where the line of fire fills the alley it does not stand in it but comes on past the gun', () => noLead(() => {
  const z = -84.5;
  const WEST = Math.PI / 2;
  const scene = (then) => {
    const s = onTheStreet();
    const nav = s.campaign.chapter.fields.bySurvivor[0];
    // The alley east of the old street: 12 m long, a wall within 2 m to either side.
    for (let x = 6.5; x <= 15.5; x += 1) assert.ok(nav.isWalkable(x, z) && !nav.isWalkable(x, z - 2) && !nav.isWalkable(x, z + 2), `the alley at x ${x}`);
    s.put(14.5, z, WEST);
    s.run(1.5);
    const zhou = s.mate('zhou');
    // The player aims down the alley, and the one who follows is 6 m down it: in the line of fire.
    zhou.pos.set(8.5, 0, z);
    const first = inLane(s, zhou.pos.x, zhou.pos.z);
    assert.ok(first.inside && Math.abs(first.along - 6) < 0.01);
    let inside = 0;
    let stood = 0;
    s.run(3, () => {
      if (inLane(s, zhou.pos.x, zhou.pos.z).inside) { inside += STEP; if (Math.hypot(zhou.vel.x, zhou.vel.z) < 0.5) stood += STEP; }
    });
    assert.equal(inSolid(s, zhou), false);
    then(inLane(s, zhou.pos.x, zhou.pos.z), inside, stood);
  };
  // The design's line of fire leaves a body's width beside it near the gun: the one in it comes up the alley to there.
  scene((last, inside, stood) => {
    assert.ok(!last.inside && last.along > 0 && Math.abs(last.lat) > last.half + P.radius, `beside the line of fire, ${last.along.toFixed(2)} m along the aim`);
    assert.ok(inside < 1 && stood < 0.2, `${inside.toFixed(2)} s in it, ${stood.toFixed(2)} s of them standing`);
  });
  // A line of fire 40 degrees to a side fills the alley from wall to wall: no place beside it. It runs on, past the gun.
  withSquad({ lane: { angle: 40, length: 10 } }, () => scene((last, inside, stood) => {
    assert.ok(!last.inside && last.along < 0, `behind the gun: ${last.along.toFixed(2)} m along the aim`);
    assert.ok(inside < 1.5 && stood < 0.2, `${inside.toFixed(2)} s in it, ${stood.toFixed(2)} s of them standing`);
  }));
}));

// ---- never in the way ---------------------------------------------------------------------------------------

test('squad: a companion keeps 0.9 m from the player and from the others by its own steering: walked at, run at, and on the road', () => noLead(() => {
  assert.equal(S.keep, 0.9);
  for (const sprint of [false, true]) {
    // In the first room the companions stand and the player walks, then runs, straight through each of them.
    const s = stage({ horde: false });
    s.start();
    let least = Infinity;
    let crowd = Infinity;
    const each = () => {
      const m = s.ctx.survivors;
      for (let i = 1; i < m.length; i++) {
        least = Math.min(least, gapOf(m[i], m[0]));
        for (let j = i + 1; j < m.length; j++) crowd = Math.min(crowd, gapOf(m[i], m[j]));
      }
    };
    const posts = s.campaign.chapter.level.checkpoints[0].spawn;
    assert.deepEqual(s.mates().map((b) => [b.pos.x, b.pos.z]), [posts[3], posts[1], posts[2]].map((p) => [p.x, p.z]));
    for (const p of [[-4, 11], [0, 18], [posts[1].x, posts[1].z], [4, 16], [posts[3].x, posts[3].z], [0, 10], [posts[2].x, posts[2].z], [-4, 17], [3.5, 12], [0, 13]]) s.walkTo(p[0], p[1], { sprint, each, max: 6 });
    s.run(1, each);
    // Two of them wait with the car at their side, and the walk above goes through one and on
    // along the car through the other: walked at, they keep their 0.9 m; run at there, the one
    // who has the car beside it lets the player come to 0.7 m for a third of a second (in the
    // open room of the stage before it kept 0.9 m). The player is not stopped by it either way.
    assert.ok(least >= (sprint ? 0.75 : S.keep), `${sprint ? 'run' : 'walked'} at, the nearest a companion was to the player: ${least.toFixed(2)} m`);
    assert.ok(crowd >= S.keep, `and to another companion: ${crowd.toFixed(2)} m`);
    const room = s.squad().tally();
    assert.ok(room.every((t) => t.close < (sprint ? 0.5 : 0.25) && t.shortened === 0), JSON.stringify(room.map((t) => [t.close, t.nearest])));
    const closeInRoom = room.map((t) => t.close);
    const leastInRoom = least;
    // On the road: up the street, round on the heel and back through the squad, and up again.
    s.open();
    s.along(5, { sprint, each });
    s.walkTo(s.player.pos.x, s.player.pos.z + 12, { sprint, each });
    s.along(4, { sprint, each });
    s.run(1, each);
    assert.ok(least >= Math.min(leastInRoom, S.keep - 0.05), `on the road the nearest was ${least.toFixed(2)} m`);
    assert.ok(crowd >= S.keep - 0.15, `and between companions ${crowd.toFixed(2)} m`);
    const tally = s.squad().tally();
    assert.ok(tally.every((t, i) => t.close - closeInRoom[i] < 0.1 && t.shortened === 0), JSON.stringify(tally.map((t) => [t.close, t.crowd, t.nearest])));
    assert.ok(Math.abs(Math.min(...tally.map((t) => t.nearest)) - least) < 0.2, 'the squad\'s own count knows the nearest');
  }
}));

// ---- the run that catches up, and the placing -------------------------------------------------------------

test('squad: more than 12 m of path from the player a companion sprints; more than 1.5 m from its place it runs to catch up; in its place it walks', () => noLead(() => {
  assert.deepEqual([S.sprintBeyond, S.catchUp], [12, 1.5]);
  const s = onTheStreet();
  const zhou = s.mate('zhou');
  const doing = () => s.campaign.snapshot().squad[1].doing;
  const fast = () => Math.hypot(zhou.vel.x, zhou.vel.z);
  assert.equal(doing(), 'slot');
  // Put 15 m behind: it sprints, at the player's own sprinting speed, until it is in its place again.
  zhou.pos.set(0.5, 0, -15);
  s.run(0.5);
  assert.ok(s.campaign.chapter.fields.bySurvivor[0].distanceTo(zhou.pos.x, zhou.pos.z) > S.sprintBeyond - 4);
  assert.equal(doing(), 'sprint');
  assert.ok(Math.abs(fast() - P.sprintSpeed) < 0.05, `${fast().toFixed(2)} m/s`);
  assert.ok(zhou.stamina > P.stamina - P.staminaDrain * STEP - 1e-9, 'and is not out of breath by it: one step of running is all its breath ever lacks');
  s.run(3);
  assert.equal(doing(), 'slot');
  assert.ok(Math.hypot(zhou.pos.x - 0.5, zhou.pos.z - (-30 + S.slots.rear)) < 0.3);
  const t = s.squad().tally()[0];
  assert.ok(t.seconds.sprint > 0.8 && t.seconds.sprint < 2.5 && t.farthest > 14 && t.farthest < 16, JSON.stringify(t));
  // 1 m from its place it walks there; 3 m from it, it runs.
  let most = 0;
  zhou.pos.z -= 1;
  s.run(1.5, () => { most = Math.max(most, fast()); });
  assert.ok(most <= P.walkSpeed + 0.01, `walked: ${most.toFixed(2)} m/s`);
  most = 0;
  zhou.pos.z += 3;
  s.run(1.5, () => { most = Math.max(most, fast()); });
  assert.ok(most > P.walkSpeed + 1, `ran: ${most.toFixed(2)} m/s`);
  // The two numbers are the config's: with both out of reach nobody runs after a player who
  // stands: it comes at the brisk walk, which is not drawn as a run.
  withSquad({ sprintBeyond: 100, catchUp: 100 }, () => {
    most = 0;
    zhou.pos.set(0.5, 0, -15);
    s.run(2, () => { most = Math.max(most, fast()); assert.equal(doing(), 'slot'); });
    assert.ok(most <= P.walkSpeed + S.brisk + 0.01 && most < S.figure.sprintBelow, `${most.toFixed(2)} m/s`);
  });
  // A player who runs until they are out of breath, and walks on: nobody is left behind by it.
  s.run(4);
  let behind = 0;
  s.along(9, { sprint: true, each: () => { for (const b of s.mates()) behind = Math.max(behind, gapOf(b, s.player)); } });
  assert.ok(s.player.stamina < P.stamina * 0.6, `the player ran out of breath: ${s.player.stamina.toFixed(0)}`);
  assert.ok(behind < 8, `the farthest anybody was behind: ${behind.toFixed(1)} m`);
  for (const b of s.mates()) assert.ok(b.stamina > P.stamina - 1, `${b.id} has its breath`);
}));

/** Everything about a placing that the squad says: the events, and the snapshot's `doing` over the steps. */
function placings(s) {
  return s.of('campaign:squad:placed');
}

test('squad: farther than 30 m of path it is placed 8 to 14 m of path behind the player, where no survivor sees it; never while the player looks at it', () => noLead(() => {
  assert.deepEqual([S.placeBeyond, S.placeAfter, S.placeBand], [30, 4, [8, 14]]);
  const s = onTheStreet();
  const c = s.campaign.chapter;
  const zhou = s.mate('zhou');
  // Past the container that stands across half the street; the one behind is put 45 m back down the straight.
  const HERE = { x: 0, z: -56 };
  s.put(HERE.x, HERE.z, NORTH);
  s.run(1);
  const far = { x: 0.5, z: -11 };
  assert.ok(sees(s, s.player.pos, far.x, far.z), 'a free line from the player down the street');
  // 1. The player looks back at it: it is not placed. It runs.
  s.player.yaw = SOUTH;
  zhou.pos.set(far.x, 0, far.z);
  s.run(0.4);
  assert.deepEqual(placings(s), []);
  assert.equal(s.campaign.snapshot().squad[1].doing, 'placed', 'it has lost the squad, and says so');
  assert.ok(zhou.pos.z < far.z - 1.5 && Math.hypot(zhou.vel.x, zhou.vel.z) > P.walkSpeed + 1, 'and runs after it meanwhile');
  // 2. The player looks up the road again: it is placed at once.
  zhou.pos.set(far.x, 0, far.z);
  s.player.yaw = NORTH;
  const watchers = [];             // where the others stood in the step it was placed
  s.events.on('campaign:squad:placed', () => { for (const b of [s.player, s.mate('hui'), s.mate('shitou')]) watchers.push({ id: b.id || 'the player', x: b.pos.x, z: b.pos.z }); });
  // It ran at the player's sprinting speed when it was taken up; put down, it stands: the speed
  // it had is not carried to the new place (where it would slide on, perhaps into view).
  let before = 0;
  let put = null;                  // its speed, and how far it is from the place told, at the end of the step it was placed in
  for (let i = 0; i < 36; i++) {
    const was = Math.hypot(zhou.vel.x, zhou.vel.z);
    s.step();
    if (put === null && placings(s).length === 1) {
      before = was;
      put = { speed: Math.hypot(zhou.vel.x, zhou.vel.z), off: Math.hypot(zhou.pos.x - placings(s)[0].x, zhou.pos.z - placings(s)[0].z) };
    }
  }
  const said = placings(s);
  assert.equal(said.length, 1);
  assert.ok(before > P.walkSpeed + 1, `it ran at ${before.toFixed(1)} m/s the step before`);
  assert.deepEqual(put, { speed: 0, off: 0 }, 'placed, it stands on the place told');
  const e = said[0];
  assert.deepEqual(Object.keys(e), ['who', 'why', 'x', 'z', 'metres', 'from']);
  assert.deepEqual([e.who, e.why], ['zhou', 'far']);
  assert.ok(Math.abs(e.from.x - far.x) < 4 && Math.abs(e.from.z - far.z) < 4, 'from where it was');
  const nav = c.fields.bySurvivor[0];
  const metres = nav.distanceTo(e.x, e.z);
  assert.ok(metres >= 8 && metres <= 14 && Math.abs(metres - e.metres) < 1e-9, `${metres.toFixed(1)} m of path from the player`);
  assert.ok(c.fields.route.distanceTo(e.x, e.z) > c.fields.route.distanceTo(s.player.pos.x, s.player.pos.z), 'behind the player on the way');
  assert.ok(nav.isWalkable(e.x, e.z));
  assert.equal(watchers.length, 3);
  for (const w of watchers) {
    // Not its middle, and not a shoulder of it: a body's half width to either side, across the line of sight.
    const d = Math.hypot(e.x - w.x, e.z - w.z);
    for (const side of [0, -P.radius, P.radius]) {
      const x = e.x - ((e.z - w.z) / d) * side;
      const z = e.z + ((e.x - w.x) / d) * side;
      assert.equal(sees(s, w, x, z), false, `${w.id} does not see the place (${side} m aside)`);
    }
    assert.equal(nav.hasLineOfSight(w.x, w.z, e.x, e.z), false);
  }
  assert.ok((e.x - s.player.pos.x) * 0 + (e.z - s.player.pos.z) * -1 <= 0, 'and not ahead of the player as the way lies: the way leads north here');
  assert.ok(gapOf(zhou, { pos: { x: e.x, z: e.z } }) < 5, 'it is there, and walks on from there');
  assert.equal(inSolid(s, zhou), false);
  assert.deepEqual([s.squad().tally()[0].placed, s.squad().tally()[0].why], [1, { far: 1, lost: 0 }]);
  assert.ok(s.squad().tally()[0].seconds.placed > 0.3, 'the seconds it had lost the squad are counted');
  // It walks back to its slot from there, and is not placed again.
  s.run(6);
  assert.equal(placings(s).length, 1);
  assert.equal(s.campaign.snapshot().squad[1].doing, 'slot');
  const back = slotAt(s, 'rear');
  assert.ok(Math.hypot(zhou.pos.x - back.x, zhou.pos.z - back.z) < 0.3, 'in the rear slot');
  // The band is the config's: with 16 to 22 m asked for, that is where it is put.
  withSquad({ placeBand: [16, 22] }, () => {
    zhou.pos.set(far.x, 0, far.z);
    s.run(0.8);
    const again = placings(s);
    assert.equal(again.length, 2);
    assert.ok(again[1].metres >= 16 && again[1].metres <= 22, `${again[1].metres.toFixed(1)} m of path`);
    s.run(6);
  });
  // 3. Where nothing behind the player is hidden, it is not placed: on the open street it runs the whole way.
  s.put(0.5, -36, NORTH);
  s.run(1);
  zhou.pos.set(0.5, 0, 2);
  let gone = false;
  let last = zhou.pos.z;
  s.run(3, () => { if (Math.abs(zhou.pos.z - last) > 1) gone = true; last = zhou.pos.z; });
  assert.deepEqual([placings(s).length, gone], [2, false], 'it was nowhere but where its feet took it');
  assert.ok(zhou.pos.z < -15, 'and they took it most of the way');
}));

test('squad: along the whole way, wherever a companion is placed it is 8 to 14 m of path from the player, behind them, and seen by nobody', () => noLead(() => {
  const s = onTheStreet();
  const c = s.campaign.chapter;
  const route = c.fields.route;
  const f = { x: 0, z: 0 };
  // A place every 5 m of the way from the street to the shut gate, with the way's direction there.
  const spots = [];
  let x = 0;
  let z = 4;
  for (let k = 0; k < 3000 && z > c.level.doors.gate.r[3] + 2; k++) {
    if (!route.sampleDir(x, z, f)) break;
    if (k % 50 === 0) spots.push({ x, z, fx: f.x, fz: f.z });
    x += f.x * 0.1;
    z += f.z * 0.1;
  }
  assert.ok(spots.length > 40);
  const zhou = s.mate('zhou');
  let placed = 0;
  let nearer = 0;                  // placings nearer than 10 m of path: the band's near end is used
  let checked = null;
  s.events.on('campaign:squad:placed', (e) => {
    const nav = c.fields.bySurvivor[0];
    const metres = nav.distanceTo(e.x, e.z);
    const P0 = s.player.pos;
    const fr = s.squad().frame;
    const seenBy = [s.player, s.mate('hui'), s.mate('shitou')].filter((b) => {
      const d = Math.hypot(e.x - b.pos.x, e.z - b.pos.z);
      return [0, -P.radius, P.radius].some((side) => sees(s, b.pos, e.x - ((e.z - b.pos.z) / d) * side, e.z + ((e.x - b.pos.x) / d) * side));
    }).map((b) => b.id || 'the player');
    checked = {
      metres, band: metres >= S.placeBand[0] && metres <= S.placeBand[1],
      behind: route.distanceTo(e.x, e.z) > route.distanceTo(P0.x, P0.z) && (e.x - P0.x) * fr.x + (e.z - P0.z) * fr.z <= 1e-9,
      seenBy, walkable: nav.isWalkable(e.x, e.z), at: [e.x, e.z], you: [P0.x, P0.z],
    };
  });
  for (let i = 8; i < spots.length; i++) {
    const here = spots[i];
    const back = spots[i - 7];                                   // 35 m of the way behind
    s.put(here.x, here.z, Math.atan2(-here.fx, -here.fz));
    s.run(0.5);
    zhou.pos.set(back.x, 0, back.z);
    checked = null;
    s.run(1.2);
    if (!checked) continue;
    placed += 1;
    if (checked.metres < 10) nearer += 1;
    assert.deepEqual([checked.band, checked.behind, checked.seenBy, checked.walkable], [true, true, [], true], JSON.stringify(checked));
  }
  assert.ok(placed >= 8, `${placed} placings along the way`);
  assert.ok(nearer >= 2, `${nearer} of them nearer than 10 m`);
  assert.deepEqual(s.squad().tally().map((t) => t.walled), [0, 0, 0]);
}));

/** A body standing there would stand on a table, in a doorway, or where the player stands to work a chain or a box (what squad.js calls `kept`). */
function keptPlace(level, x, z) {
  const pad = P.radius + 0.15;
  for (const d of level.dress) {
    if (d.use !== 'table') continue;
    const along = d.face === 'e' || d.face === 'w';
    const w = ((along ? d.d : d.w) || 1) / 2 + pad;
    const h = ((along ? d.w : d.d) || 1) / 2 + pad;
    if (Math.abs(x - d.x) < w && Math.abs(z - d.z) < h) return `the table at ${d.x}, ${d.z}`;
  }
  for (const id of Object.keys(level.doors)) {
    const door = level.doors[id];
    if (door.r && x > door.r[0] - pad && x < door.r[2] + pad && z > door.r[1] - pad && z < door.r[3] + pad) return `the doorway of ${id}`;
    if (door.chain && Math.hypot(x - door.chain.stand.x, z - door.chain.stand.z) < S.clear) return `the chain's place of ${id}`;
  }
  for (const e of level.events) if (Number.isFinite(e.x) && Math.hypot(x - e.x, z - e.z) < S.clear) return `the box of ${e.id}`;
  return null;
}

test('squad: a companion is never placed on a table, in a doorway, at a chain\'s standing place or at an event\'s box: where such a place is the only hidden one behind the player, it is not placed', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const level = c.level;
  const gate = level.doors.gate;
  const box = level.events.find((e) => e.kind === 'gate');
  const chain = level.doors.shutterA.chain.stand;
  s.campaign.setDoor('gate', gate.steps);
  const zhou = s.mate('zhou');
  // Two stretches where the hidden places 8 to 14 m of path behind the player are few and among
  // them are the gate's control box (behind the gate's wall, seen from north of the open gate)
  // and the first chain's standing place (behind the shop's front wall, seen from the street).
  // The one behind is lost far up or down the road each time, out of everybody's sight.
  const scenes = [
    { name: 'north of the open gate', xs: [2, 2.5, 3, 3.5, 4], zs: [-242, -243, -244, -245], lost: [0.5, -160], near: box },
    { name: 'on the street before the first room', xs: [0, 0.5, 1, 1.5, 2], zs: [-3, -4, -5], lost: [12.4, -140], near: chain },
  ];
  for (const scene of scenes) {
    let placed = 0;
    let nearest = Infinity;        // the least metres from a placing to the box, or to the chain's place
    for (const z of scene.zs) {
      for (const x of scene.xs) {
        s.put(x, z, NORTH);
        s.run(0.4);
        zhou.pos.set(scene.lost[0], 0, scene.lost[1]);
        const n = placings(s).length;
        s.run(0.7);
        const said = placings(s).slice(n);
        if (said.length === 0) { s.put(x, z, NORTH); s.run(0.1); continue; }
        placed += 1;
        const e = said[0];
        nearest = Math.min(nearest, Math.hypot(e.x - scene.near.x, e.z - scene.near.z));
        assert.equal(keptPlace(level, e.x, e.z), null, `${scene.name}, the player at ${x}, ${z}: placed at ${e.x.toFixed(2)}, ${e.z.toFixed(2)}`);
        s.run(1);
      }
    }
    // (The scene is one in which it matters: a placing that did not pass over such places puts
    // the companion on the box's place from 3, -244 and on the chain's from 1, -4.)
    assert.ok(nearest >= S.clear, `${scene.name}: ${placed} placings, the nearest ${nearest.toFixed(2)} m from the place nobody is put at`);
  }
  assert.deepEqual(s.squad().tally().map((t) => t.walled), [0, 0, 0]);
}));

test('squad: the frame of the way turns at a pace feet can follow where the route\'s field turns at once', () => noLead(() => {
  const s = onTheStreet();
  const route = s.campaign.chapter.fields.route;
  const f = { x: 0, z: 0 };
  const turn = (a, b) => Math.abs(Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z)) * 180 / Math.PI;
  let field = 0;                   // the most the field's direction turned in one step of the walk
  let frame = 0;                   // the most the frame did
  let was = null;
  let lastField = null;
  s.put(0, -60, NORTH);
  s.run(1);
  s.along(8, { each: () => {
    route.sampleDir(s.player.pos.x, s.player.pos.z, f);
    const now = { x: s.squad().frame.x, z: s.squad().frame.z };
    if (was) { frame = Math.max(frame, turn(was, now)); field = Math.max(field, turn(lastField, f)); }
    was = now;
    lastField = { x: f.x, z: f.z };
  } });
  assert.ok(field > 15, `the field turned ${field.toFixed(0)} degrees in one step of the walk`);
  assert.ok(frame < 3, `the frame at most ${frame.toFixed(2)} degrees`);
  // And it arrives: standing, the frame is the field's own direction again.
  s.run(4);
  route.sampleDir(s.player.pos.x, s.player.pos.z, f);
  assert.ok(turn(s.squad().frame, f) < 0.5);
}));

test('squad: with no way to the player for 4 s it is placed, and not before', () => noLead(() => {
  const s = onTheStreet();
  s.put(0, -56, NORTH);
  s.run(1);
  const c = s.campaign.chapter;
  const zhou = s.mate('zhou');
  const gate = c.level.doors.gate;
  assert.equal(gate.step, 0);
  // Beyond the shut gate there is no way to anybody.
  zhou.pos.set(0, 0, gate.r[1] - 3);
  s.run(S.placeAfter - 0.2);
  assert.equal(c.fields.bySurvivor[0].distanceTo(zhou.pos.x, zhou.pos.z), Infinity);
  assert.deepEqual(placings(s), [], 'not yet');
  assert.equal(s.campaign.snapshot().squad[1].doing, 'slot');
  assert.ok(Math.abs(zhou.pos.z - (gate.r[1] - 3)) < 0.5, 'it stands where it is: no way leads anywhere');
  s.run(0.8);
  const said = placings(s);
  assert.deepEqual([said.length, said[0].who, said[0].why], [1, 'zhou', 'lost']);
  assert.ok(said[0].metres >= 8 && said[0].metres <= 14);
  assert.deepEqual(s.squad().tally()[0].why, { far: 0, lost: 1 });
  assert.equal(sees(s, s.player.pos, said[0].x, said[0].z), false);
  s.run(6);
  assert.ok(gapOf(zhou, s.player) < 5, 'and it is back with the player');
  // The seconds are the config's.
  withSquad({ placeAfter: 1 }, () => {
    zhou.pos.set(0, 0, gate.r[1] - 3);
    s.run(1.6);
    assert.equal(placings(s).length, 2);
  });
}));

// ---- the doors' rules with four ------------------------------------------------------------------------------

test('squad: the last shutter comes down behind everybody: in the hall the companions come wholly inside, and four lamps are lit', () => noLead(() => endsInTheHall(() => {
  const s = stage({ horde: false });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const door = c.level.doors.shutterB;
  const hall = c.level.zones.find((z) => z.id === door.chain.zone);
  s.campaign.setDoor('gate', c.level.doors.gate.steps);
  // On the forecourt, 6 m short of the hall: the squad stands outside with the player.
  s.put(0, hall.maxZ + 6, NORTH);
  s.run(2);
  const inside = (b) => !(b.pos.x < hall.minX + b.radius || b.pos.x > hall.maxX - b.radius || b.pos.z < hall.minZ + b.radius || b.pos.z > hall.maxZ - b.radius);
  assert.deepEqual(s.mates().map(inside), [false, false, false]);
  // The player steps just inside the doorway and stands: the rear slot lies outside, in plain sight through the
  // open door, and is not taken. Everybody comes in.
  s.walkTo(0, hall.maxZ - 0.9, { max: 6 });
  s.player.yaw = NORTH;
  s.run(3);
  assert.ok(slotAt(s, 'rear').z > hall.maxZ + 1, 'the rear slot is out on the forecourt');
  assert.deepEqual(s.mates().map(inside), [true, true, true], 'with the player a step inside, everybody is inside');
  for (const g of s.squad().goals()) assert.ok(g.z < hall.maxZ - P.radius, `${g.id} wants to stand inside: z ${g.z.toFixed(2)}`);
  // The player walks in and stands at the chain: within a few seconds everybody is inside, the whole body.
  s.walkTo(0, hall.maxZ - 2, { max: 6 });
  s.walkTo(door.chain.stand.x, door.chain.stand.z, { max: 6 });
  s.player.yaw = NORTH;
  const took = (() => { for (let i = 0; i < 600; i++) { if (s.mates().every(inside)) return i * STEP; s.step(); } return Infinity; })();
  assert.ok(took < 3, `everybody was inside ${took.toFixed(2)} s after the player stood at the chain`);
  // The chain is worked (standing still works it): the chapter is finished, with a lamp for each.
  for (let i = 0; i < 600 && s.campaign.snapshot().state === 'playing'; i++) s.step();
  assert.deepEqual([s.campaign.snapshot().state, s.ended.length, s.ended[0].done], ['done', 1, true]);
  for (const b of s.mates()) assert.ok(Math.hypot(b.pos.x - door.chain.stand.x, b.pos.z - door.chain.stand.z) > S.clear - 0.3, `${b.id} leaves the chain's place free`);
  assert.equal(JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign')).chapters.c1.lamps, 4);
  assert.deepEqual(s.mates().map(inside), [true, true, true]);
})));

test('squad: the gate\'s hold ends, and the place beyond it is kept, when the last of the four is through', () => noLead(() => {
  const s = stage({ horde: false, guns: true });
  s.start();
  s.open();
  const c = s.campaign.chapter;
  const gate = c.level.doors.gate;
  const box = c.level.events.find((e) => e.kind === 'gate');
  const part = s.campaign.part('gate');
  // A companion at the control box starts nothing, however long it stands there: the box is the player's.
  s.put(box.x - 6, box.z + 6, NORTH);
  s.run(1);
  for (let i = 0; i < 300; i++) { s.mate('hui').pos.set(box.x, 0, box.z + 1); s.step(); }
  assert.deepEqual([part.clock.state, gate.step, s.campaign.snapshot().use.id], ['idle', 0, null], 'nothing was started, and nothing is offered to the player for it');
  s.put(box.x, box.z + 1, NORTH);
  s.run(1);
  assert.ok(s.mates().every((b) => Math.hypot(b.pos.x - box.x, b.pos.z - box.z) > S.clear - 0.05), 'and nobody stands at the box when the player comes to it');
  s.st.use = true;
  for (let i = 0; i < 600 && part.clock.state === 'idle'; i++) s.step();
  s.st.use = false;
  assert.notEqual(part.clock.state, 'idle', 'the gate was started at its box');
  for (let i = 0; i < 60 * 60 && gate.step < CONFIG.campaign.events.gate.passFrom; i++) s.step();
  assert.ok(gate.step >= CONFIG.campaign.events.gate.passFrom);
  assert.equal(s.campaign.snapshot().gate.hold, true);
  // The player walks through the opening and 3 m on; the hold lasts until nobody is south of the leaves.
  s.walkTo(0, gate.r[3] + 2, { max: 8 });
  let held = 0;
  let behind = 0;
  const each = () => {
    const south = s.mates().filter((b) => b.pos.z > gate.r[1] - b.radius).length;
    if (s.campaign.snapshot().gate.hold) { held += 1; if (south === 0 && s.player.pos.z < gate.r[1] - P.radius) behind += 1; }
    else assert.equal(south, 0, 'the hold has ended: nobody is south of the gate');
  };
  s.walkTo(0, gate.r[1] - 3, { max: 6, each });
  s.run(4, each);
  assert.equal(s.campaign.snapshot().gate.hold, false, 'everybody is through');
  assert.ok(held > 0 && behind <= 2, 'it ended in the step the last one was through');
  const stored = JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign'));
  assert.equal(stored.checkpoint.id, 'beyond', 'and the place beyond the gate is kept');
}));

// ---- a player who is put somewhere --------------------------------------------------------------------------

test('squad: a player who is put somewhere by a tool has the squad round them at once; a start at a checkpoint up the road has it in its slots, and nobody runs to their place', () => noLead(() => {
  const s = onTheStreet({ guns: true });
  const c = s.campaign.chapter;
  s.put(12.4, -140, NORTH);
  s.step();
  const nav = c.fields.bySurvivor[0];
  for (const b of s.mates()) {
    assert.ok(gapOf(b, s.player) < 4 && gapOf(b, s.player) >= S.keep, `${b.id} is ${gapOf(b, s.player).toFixed(2)} m from the player`);
    assert.ok(nav.isWalkable(b.pos.x, b.pos.z) && !inSolid(s, b));
  }
  assert.deepEqual(placings(s), [], 'that is not a placing: nobody was lost');
  assert.deepEqual(s.squad().tally().map((t) => t.placed), [0, 0, 0]);
  // A run begun at the market's door: the player at the checkpoint's own place, the three in
  // their slots round them (the places the level gives a squad are where it waits, in the room a
  // chapter starts in: test of the first room).
  const market = c.level.checkpoints.find((cp) => cp.id === 'market');
  const beyond = c.level.checkpoints.find((cp) => cp.id === 'beyond');
  for (const cp of [market, beyond]) {
    assert.equal(cp.spawn.length, 4);
    for (const p of cp.spawn) assert.ok(c.level.grid && nav.isWalkable(p.x, p.z), `${cp.id}: a place of the level is open ground`);
  }
  s.walkTo(market.spawn[0].x, market.spawn[0].z + 3, { max: 30 });
  s.along(6);
  const kept = JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign')).checkpoint;
  assert.equal(kept.id, 'market', 'the market\'s door was passed, and kept');
  s.games.enter('wave');
  s.start({ resume: kept });
  assert.deepEqual([s.player.pos.x, s.player.pos.z], [market.spawn[0].x, market.spawn[0].z]);
  standsInSlots(s, 'market');
  s.run(1);
  assert.deepEqual(s.squad().tally().map((t) => [t.placed, t.walled]), [[0, 0], [0, 0], [0, 0]]);
}));

/**
 * After a start somewhere up the road: everybody stands where they would walk to (within a
 * step of their goal, on open ground, apart, with a field of their own leading to them), and for
 * two seconds of a player who stands nobody moves and no figure is drawn in any pose but standing.
 */
function standsInSlots(s, where) {
  const c = s.campaign.chapter;
  const nav = c.fields.bySurvivor[0];
  s.step();
  const goals = s.squad().goals();
  const at = s.mates().map((b) => ({ x: b.pos.x, z: b.pos.z }));
  s.mates().forEach((b, i) => {
    assert.ok(Math.hypot(goals[i].x - b.pos.x, goals[i].z - b.pos.z) < 0.05, `${where}: ${b.id} stands at its goal from the first step (${Math.hypot(goals[i].x - b.pos.x, goals[i].z - b.pos.z).toFixed(2)} m off)`);
    assert.ok(nav.isWalkable(b.pos.x, b.pos.z) && !inSolid(s, b) && gapOf(b, s.player) >= S.keep && gapOf(b, s.player) < 6, `${where}: ${b.id} ${gapOf(b, s.player).toFixed(2)} m from the player`);
    assert.ok(c.fields.bySurvivor[i + 1].distanceTo(b.pos.x, b.pos.z) < 0.6, `${where}: the field of ${b.id} leads to it`);
    assert.deepEqual([b.health, b.alive, b.downed], [100, true, false]);
  });
  let moved = 0;
  let fastest = 0;
  const poses = new Set();
  s.run(2, () => {
    const figs = s.squad().figures();
    s.mates().forEach((b, i) => {
      moved = Math.max(moved, Math.hypot(b.pos.x - at[i].x, b.pos.z - at[i].z));
      fastest = Math.max(fastest, figs[i].speed);
      poses.add(figs[i].pose);
    });
  });
  assert.ok(moved < 0.05 && fastest < 0.5, `${where}: in two seconds the most anybody moved was ${moved.toFixed(2)} m, at ${fastest.toFixed(1)} m/s`);
  assert.deepEqual([...poses], ['stand'], `${where}: nobody is drawn walking or running to their place`);
}

test('squad: a start from a stored checkpoint up the road begins with everybody standing in their place: the two behind in their slots, the one who leads at the point, and nobody runs there', () => {
  const s = stage({ horde: false, guns: true });
  s.start();
  s.open();
  const C = s.campaign;
  const level = C.chapter.level;
  for (const id of ['market', 'beyond']) {
    const cp = level.checkpoints.find((each) => each.id === id);
    // A save at that checkpoint, as the part writes it when the place is passed; then a new try from it.
    s.put(cp.spawn[0].x, cp.spawn[0].z);
    s.run(0.5);
    assert.equal(C.part('checkpoint').write(id), true);
    C.fail();
    s.run(0.2);
    C.enter({ resume: true });
    assert.deepEqual([s.player.pos.x, s.player.pos.z], [cp.spawn[0].x, cp.spawn[0].z], `${id}: the player at the checkpoint's own place`);
    // Not at the level's places for a squad there: those are ahead of the player or beside them,
    // 2.4 to 5.4 m from the slots, and everybody ran from them in the first second.
    for (const b of s.mates()) for (const place of cp.spawn.slice(1)) assert.ok(Math.hypot(b.pos.x - place.x, b.pos.z - place.z) > 0.5, `${id}: ${b.id} is not stood at ${place.x}, ${place.z}`);
    standsInSlots(s, id);
    // The road is quiet at a start: the third leads, and stands at the point already, ahead of the player as the way goes.
    const way = s.squad().frame;
    const shitou = s.mate('shitou');
    const ahead = (shitou.pos.x - s.player.pos.x) * way.x + (shitou.pos.z - s.player.pos.z) * way.z;
    assert.equal(shitou.slot, 'point', `${id}: the third leads`);
    assert.ok(ahead > 2.5, `${id}: and stands ${ahead.toFixed(2)} m ahead of the player`);
    for (const who of ['zhou', 'hui']) {
      const b = s.mate(who);
      assert.ok((b.pos.x - s.player.pos.x) * way.x + (b.pos.z - s.player.pos.z) * way.z < 0, `${id}: ${who} stands behind the player as the way goes`);
    }
    // The first figures are drawn where the bodies stand, at once.
    s.squad().figures().forEach((f, i) => assert.deepEqual([f.x, f.z, f.pose], [s.mates()[i].pos.x, s.mates()[i].pos.z, 'stand']));
  }
  // At the start's own checkpoint the three wait at the level's places, as at any start.
  C.fail();
  s.run(0.2);
  s.games.enter('wave');
  s.start();
  const posts = level.checkpoints[0].spawn;
  assert.deepEqual(s.mates().map((b) => [b.pos.x, b.pos.z]), [posts[3], posts[1], posts[2]].map((q) => [q.x, q.z]));
});

// ---- what is drawn of a companion -----------------------------------------------------------------------------

/** How many objects hang in a scene, and those of them that are a companion's. */
function objectsIn(root) {
  let n = 0;
  const squad = [];
  root.traverse((o) => {
    if (o.name === 'gong:light') return;      // comes and goes with a run too: test/campaign-gong.test.js has it
    n += 1;
    if (typeof o.name === 'string' && o.name.startsWith('squad:')) squad.push(o.name);
  });
  return { n, squad };
}
/** The unit vector a figure drawn with `yaw` faces along, seen from above. */
const facing = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
/** The cosine of the angle between where a figure faces and the line from it to a place. */
function turnedTo(fig, x, z) {
  const f = facing(fig.yaw);
  const d = Math.hypot(x - fig.x, z - fig.z);
  return (f.x * (x - fig.x) + f.z * (z - fig.z)) / d;
}

test('squad figures: the pose follows the speed over the ground: standing, walking from 0.4 m/s, sprinting from 6.2 m/s, with two thresholds a pose; and a pose taken is kept 0.35 s whatever the speed does', () => {
  const F = S.figure;
  assert.deepEqual(F, { standBelow: 0.15, walkFrom: 0.4, sprintFrom: 6.2, sprintBelow: 5.7, over: 0.3, hold: 0.35, turn: 9, watch: 14, watchEvery: 0.25 });
  assert.ok(F.walkFrom < P.walkSpeed && F.sprintFrom > P.walkSpeed && F.sprintFrom < P.sprintSpeed && F.sprintBelow > P.walkSpeed, 'a walk at the player\'s pace is a walk, a run at their sprint is a sprint');
  // The brisk walk of a companion that closes on its place is a walk; a pose is kept longer than
  // one pose takes to pass into the next, and longer than the 0.3 s nothing drawn may be shorter than.
  assert.ok(P.walkSpeed + S.brisk < F.sprintBelow, 'the brisk walk is drawn as a walk');
  assert.ok(F.hold > CONFIG.campaign.squadLook.blend && F.hold > 0.3 && F.over >= 0.25 && F.over <= F.hold);
  const rows = [
    // was, speed, downed, alive -> pose
    ['stand', 0, false, true, 'stand'], ['walk', 0.1, false, true, 'stand'], ['sprint', 0, false, true, 'stand'],
    ['stand', 0.3, false, true, 'stand'], ['walk', 0.3, false, true, 'walk'], ['sprint', 0.3, false, true, 'walk'],
    ['stand', 0.4, false, true, 'walk'], ['stand', 5.2, false, true, 'walk'], ['walk', 6.0, false, true, 'walk'],
    ['walk', 6.2, false, true, 'sprint'], ['stand', 7.9, false, true, 'sprint'], ['sprint', 6.0, false, true, 'sprint'],
    ['sprint', 5.6, false, true, 'walk'],
    ['walk', 3, true, true, 'down'], ['sprint', 7.9, true, true, 'down'], ['stand', 0, true, true, 'down'],
    ['walk', 3, false, false, 'dead'], ['down', 0, true, false, 'dead'],
  ];
  for (const [was, speed, downed, alive, pose] of rows) {
    assert.equal(figurePose(F, was, speed, downed, alive), pose, JSON.stringify([was, speed, downed, alive]));
    assert.equal(figurePose(F, was, speed, downed, alive, F.hold), pose, 'kept long enough, it is free to change');
  }
  // A pose of the three taken for the speed is kept `hold` seconds: before that the speed changes nothing.
  for (const kept of [0, STEP, 0.2, F.hold - 1e-9]) {
    for (const was of ['stand', 'walk', 'sprint']) {
      for (const speed of [0, 0.3, 3, 5.6, 6.0, 7.9]) assert.equal(figurePose(F, was, speed, false, true, kept), was, JSON.stringify([was, speed, kept]));
    }
    // Down and dead are told at once; and a pose that is not of the three holds nobody.
    assert.equal(figurePose(F, 'sprint', 7.9, true, true, kept), 'down');
    assert.equal(figurePose(F, 'walk', 3, false, false, kept), 'dead');
    assert.equal(figurePose(F, 'down', 3, false, true, kept), 'walk');
    assert.equal(figurePose(F, 'away', 0, false, true, kept), 'stand');
  }
});

test('squad figures: the speed a pose is read from is the ground covered over the last 0.3 s: a burst of three frames is not a run, a speed that alternates from step to step is its mean, and a body that stops has stopped 0.3 s later', () => {
  const F = S.figure;
  const feed = (trail, speeds) => { let v = 0; for (const each of speeds) v = speedOver(trail, each * STEP, STEP, F.over); return v; };
  const walk = Array(60).fill(P.walkSpeed);
  // A steady walk reads as it is, from the first step on.
  let trail = newTrail();
  assert.ok(Math.abs(speedOver(trail, P.walkSpeed * STEP, STEP, F.over) - P.walkSpeed) < 1e-9, 'one step is enough to read a speed');
  assert.ok(Math.abs(feed(trail, walk) - P.walkSpeed) < 1e-9);
  // Pressed aside at the sprinting speed for three frames (a twentieth of a second): still a walk.
  let most = 0;
  for (const v of [P.sprintSpeed, P.sprintSpeed, P.sprintSpeed, ...Array(20).fill(P.walkSpeed)]) most = Math.max(most, speedOver(trail, v * STEP, STEP, F.over));
  assert.ok(most < F.sprintFrom && most > P.walkSpeed, `three frames at ${P.sprintSpeed} m/s in a walk read ${most.toFixed(2)} m/s at the most`);
  // A run that lasts is a run a seventh of a second after it began.
  trail = newTrail();
  feed(trail, walk);
  let steps = 0;
  while (speedOver(trail, P.sprintSpeed * STEP, STEP, F.over) < F.sprintFrom) steps += 1;
  assert.ok(steps >= 4 && steps <= 9, `a run is read as one after ${steps + 1} steps`);
  // 0.1 and 0.8 m/s in turn (a body at the edge of somebody's way): 0.45 m/s, not standing and walking in turn.
  trail = newTrail();
  const seen = new Set();
  for (let i = 0; i < 120; i++) { const v = speedOver(trail, (i % 2 ? 0.8 : 0.1) * STEP, STEP, F.over); if (i >= 18) seen.add(v.toFixed(2)); }
  assert.deepEqual([...seen], ['0.45']);
  // A body that stops: the speed read falls, and is nothing when 0.3 s have passed.
  trail = newTrail();
  feed(trail, walk);
  const after = [];
  for (let i = 0; i < 20; i++) after.push(speedOver(trail, 0, STEP, F.over));
  assert.ok(after[8] > 2 && after[8] < 3.5 && after[17] === 0 && after[19] === 0, `${after[8].toFixed(2)} m/s after 0.15 s, ${after[17]} after 0.3 s`);
  // The window is seconds, not steps: at 20 steps a second it is six steps, at 240 it is all the ring holds.
  trail = newTrail();
  for (let i = 0; i < 30; i++) speedOver(trail, P.walkSpeed / 20, 1 / 20, F.over);
  const slow = [];
  for (let i = 0; i < 7; i++) slow.push(speedOver(trail, 0, 1 / 20, F.over));
  assert.ok(slow[4] > 0 && slow[5] === 0, `at 20 steps a second: ${slow.map((v) => v.toFixed(2))}`);
  trail = newTrail();
  for (let i = 0; i < 300; i++) speedOver(trail, P.walkSpeed / 240, 1 / 240, F.over);
  assert.ok(Math.abs(speedOver(trail, P.walkSpeed / 240, 1 / 240, F.over) - P.walkSpeed) < 1e-9);
});

/**
 * A walk along the way with every figure's pose watched: how often each changed its pose (a
 * second), the shortest time a pose was kept (of those that began while watched), and the
 * changes by kind.
 */
function poseWatch(s, seconds, how = {}) {
  const last = [null, null, null];
  const since = [0, 0, 0];
  const began = [false, false, false];
  const changes = [0, 0, 0];
  const kinds = {};
  let shortest = Infinity;
  s.along(seconds, { ...how, each: () => {
    s.squad().figures().forEach((f, i) => {
      if (last[i] !== null && f.pose !== last[i]) {
        changes[i] += 1;
        kinds[`${last[i]}>${f.pose}`] = (kinds[`${last[i]}>${f.pose}`] || 0) + 1;
        if (began[i]) shortest = Math.min(shortest, since[i] * STEP);
        began[i] = true;
        since[i] = 0;
      }
      last[i] = f.pose;
      since[i] += 1;
    });
  } });
  return { each: changes.map((n) => n / seconds), mean: changes.reduce((a, b) => a + b, 0) / 3 / seconds, shortest, kinds };
}

test('squad figures: in play a pose does not flicker: on a walk of 30 s along the way no pose is kept under 0.3 s and the figures change their pose under 0.5 times a second each as played with the one who leads, under 0.55 with the horde, under 0.62 with the third leading all the way', () => {
  const told = (r) => `${r.mean.toFixed(2)} changes a second each (${r.each.map((n) => n.toFixed(2)).join(', ')}), the shortest pose ${r.shortest.toFixed(2)} s, ${JSON.stringify(r.kinds)}`;
  // (Measured when this was written: 0.37, 0.42 and 0.50 a second each; before the pose was read
  // over 0.3 s and kept 0.35 s, and before a companion closed on its place at a brisk walk: 0.90,
  // 0.91 and 0.98, with poses of one step.)
  for (const [name, wrap, options, limit] of [
    ['as played, nothing on the road', (scene) => scene(), { seed: 2, horde: false }, 0.5],
    ['as played, with the horde', (scene) => scene(), { seed: 2, horde: true }, 0.55],
    ['the third leading all the way, with the horde', leading, { seed: 2, horde: true }, 0.62],
  ]) {
    const r = wrap(() => {
      const s = stage(options);
      s.start();
      s.open();
      const watched = poseWatch(s, 30);
      // The game's own count (what the harness and the band read) says the same of the whole run.
      const tally = s.squad().tally();
      assert.ok(tally.every((t, i) => t.poses >= watched.each[i] * 30 - 1e-9 && t.poses <= watched.each[i] * 30 + 2), JSON.stringify([tally.map((t) => t.poses), watched.each]));
      assert.ok(tally.every((t) => t.briefest >= S.figure.hold - 1e-9), `the shortest pose by the game's count: ${tally.map((t) => t.briefest)}`);
      return watched;
    });
    assert.ok(r.shortest >= 0.3, `${name}: ${told(r)}`);
    assert.ok(r.mean < limit && r.each.every((n) => n < limit + 0.15), `${name}: ${told(r)}`);
    assert.ok(Object.keys(r.kinds).every((k) => !k.includes('away') && !k.includes('down') && !k.includes('dead')), `${name}: ${told(r)}`);
  }
});

test('squad: a companion that has fallen behind its place closes on it at a brisk walk while the player walks, and a place that has moved to the side is stepped to, not run to; more than 1.5 m behind as the player goes, it runs', () => noLead(() => {
  assert.equal(S.brisk, 0.45);
  // From the first room's door the street runs north for 45 m with nothing beside the way: the
  // slots are free all along the walk below, and no goal moves but where the test moves a body.
  const s = stage({ horde: false });
  s.start();
  s.open();
  s.put(0.5, -6, NORTH);
  s.run(2);
  const hui = s.mate('hui');
  const k = 1 + COMPANIONS.findIndex((w) => w.id === 'hui');
  const doing = () => s.campaign.snapshot().squad[k].doing;
  const way = s.squad().frame;
  const off = () => { const g = s.squad().goals()[k - 1]; return { along: (g.x - hui.pos.x) * way.x + (g.z - hui.pos.z) * way.z, e: Math.hypot(g.x - hui.pos.x, g.z - hui.pos.z) }; };
  const watch = (seconds) => {
    const seen = { fastest: 0, ran: 0, sprintPose: 0, behind: -Infinity, steps: 0 };
    s.walkTo(0.5, s.player.pos.z - seconds * P.walkSpeed, { look: NORTH, max: seconds, each: () => {
      seen.steps += 1;
      seen.fastest = Math.max(seen.fastest, Math.hypot(hui.vel.x, hui.vel.z));
      if (doing() === 'sprint') seen.ran += 1;
      if (s.squad().figures()[k - 1].pose === 'sprint') seen.sprintPose += 1;
      if (seen.steps > 6) seen.behind = Math.max(seen.behind, off().along);
    } });
    return seen;
  };
  watch(1);
  assert.ok(off().e < 0.3, `walking beside the player it is at its place: ${off().e.toFixed(2)} m off`);
  // One metre behind: it closes on its place walking, a little faster than the player, and is not drawn running.
  hui.pos.x -= way.x * 1;
  hui.pos.z -= way.z * 1;
  let seen = watch(0.5);
  assert.ok(seen.fastest > P.walkSpeed + 0.2, `it walks faster than the player: ${seen.fastest.toFixed(2)} m/s`);
  const half = off().along;
  seen = watch(2.2);
  assert.ok(half > 0.6 && half < 0.95 && off().e < 0.2, `1 m behind, ${half.toFixed(2)} m after half a second, ${off().e.toFixed(2)} m after 2.7 s`);
  assert.ok(seen.fastest <= P.walkSpeed + S.brisk + 0.01 && seen.ran === 0 && seen.sprintPose === 0, `at ${seen.fastest.toFixed(2)} m/s at the most, never running: ${JSON.stringify(seen)}`);
  // Its place two metres to its side (as when a slot is not free any more and the next free one is
  // taken): it steps there in about a second, keeps the player's pace meanwhile and does not run.
  hui.pos.x += way.z * 2;           // to the left of the way, away from the player
  hui.pos.z += -way.x * 2;
  assert.ok(off().e > 1.9 && s.campaign.chapter.fields.bySurvivor[0].isWalkable(hui.pos.x, hui.pos.z));
  // (The figure reads the metres the test moved its body in one step as ground covered: its
  // pose is looked at from 0.4 s on, when that step has left the 0.3 s its speed is read over.)
  const first = watch(0.4);
  seen = watch(1.2);
  assert.ok(off().e < 0.35, `two metres to the side: ${off().e.toFixed(2)} m off after 1.6 s`);
  assert.ok(Math.max(first.fastest, seen.fastest) <= P.walkSpeed + S.brisk + 0.01 && first.ran + seen.ran === 0 && seen.sprintPose === 0, `stepped, not run: ${JSON.stringify([first, seen])}`);
  assert.ok(Math.max(first.behind, seen.behind) < 0.5, `and it did not fall behind by it: ${Math.max(first.behind, seen.behind).toFixed(2)} m at the most`);
  // Two metres behind as the player goes: that is fallen behind, and it runs.
  watch(0.6);
  hui.pos.x -= way.x * 2;
  hui.pos.z -= way.z * 2;
  seen = watch(1.2);
  assert.ok(seen.fastest > P.walkSpeed + 1.5 && seen.ran > 5 && off().e < 0.6, `2 m behind it runs: ${JSON.stringify(seen)}, ${off().e.toFixed(2)} m off`);
  assert.ok(s.player.pos.z > -45, `the walk ended at z ${s.player.pos.z.toFixed(1)}`);
}));

test('squad figures: made when a run with companions is entered, under the mode\'s own group; given back when it is left: the scene holds what it held, and a run of one has none', () => {
  const s = stage({ horde: false });
  const scene = s.ctx.scene;
  const top = scene.children.length;
  // (A three.js object is compared as true or false, never handed to an assertion: one that
  // fails would print the whole scene the object hangs in.)
  assert.deepEqual(objectsIn(scene).squad, [], 'a page that has not played the mode holds no figure');
  assert.ok(s.squad().look === null, 'and the part has no look');
  s.start();
  const look = s.squad().look;
  assert.ok(!!look, 'a run of four has its figures');
  assert.deepEqual(look.ids, ['zhou', 'hui', 'shitou']);
  assert.deepEqual(objectsIn(scene).squad, ['squad:look', 'squad:zhou', 'squad:hui', 'squad:shitou', 'squad:glows']);
  assert.ok(look.group.parent === s.campaign.group, 'under the group everything of the mode hangs under');
  assert.equal(scene.children.length, top, 'the scene\'s own list of children is as it was');
  assert.deepEqual([look.stats().drawCalls, look.stats().lights, look.stats().textures], [4, 0, 0]);
  let lights = 0;
  look.group.traverse((o) => { if (o.isLight) lights += 1; });
  assert.equal(lights, 0, 'a lamp is a glow, not a light');
  // Before any step everybody stands where their body is, lit, facing the player they wait for.
  const bodies = s.mates();
  const first = s.squad().figures();
  assert.deepEqual(first.map((f) => [f.id, f.pose, f.speed, f.lamp]), [['zhou', 'stand', 0, true], ['hui', 'stand', 0, true], ['shitou', 'stand', 0, true]]);
  first.forEach((f, i) => {
    assert.deepEqual([f.x, f.y, f.z], [bodies[i].pos.x, bodies[i].pos.y, bodies[i].pos.z]);
    assert.equal(look.figures[i].mesh.visible, true);
    const centre = look.figures[i].geometry.boundingSphere.center;
    assert.ok(Math.abs(centre.x - f.x) < 1e-6 && Math.abs(centre.z - f.z) < 1e-6, 'the figure is where the body is');
    assert.ok(turnedTo(f, s.player.pos.x, s.player.pos.z) > 0.999, `${f.id} looks at the player`);
    // The lamp: on the chest, before the body, lit in its own colour; and one on the back.
    const lamp = look.lampPlace(i, { x: 0, y: 0, z: 0 });
    const back = look.backPlace(i, { x: 0, y: 0, z: 0 });
    const ahead = facing(f.yaw);
    assert.ok(lamp.y > 1.1 && lamp.y < 1.5 && Math.hypot(lamp.x - f.x, lamp.z - f.z) < 0.45, JSON.stringify(lamp));
    assert.ok((lamp.x - f.x) * ahead.x + (lamp.z - f.z) * ahead.z > 0.05, 'the chest lamp is before the body');
    assert.ok((back.x - f.x) * ahead.x + (back.z - f.z) * ahead.z < -0.05, 'the other is behind it');
    const glow = look.glows.geometry.getAttribute('glow').array;
    assert.ok(glow[i * 9] + glow[i * 9 + 1] + glow[i * 9 + 2] > 0.5 && glow[i * 9 + 3] + glow[i * 9 + 4] + glow[i * 9 + 5] > 0.5, 'both lit');
  });
  assert.equal(look.glows.visible, true);
  const held = objectsIn(scene).n;
  // A new try of the run that is on: the same figures, standing at once where the bodies stand again.
  s.run(0.5);
  s.start();
  assert.ok(s.squad().look === look, 'the same figures');
  assert.equal(objectsIn(scene).n, held);
  // Left: nothing of a companion is in the scene, and the scene holds five objects fewer.
  s.games.enter('wave');
  assert.ok(s.squad().look === null, 'the part has given its look back');
  assert.deepEqual(objectsIn(scene).squad, []);
  assert.equal(objectsIn(scene).n, held - 5);
  assert.ok(look.group.parent === null, 'and the look hangs nowhere');
  assert.equal(scene.children.length, top);
  // Entered again: made again; and a run of one makes none.
  s.start();
  assert.ok(s.squad().look !== null && s.squad().look !== look, 'new figures');
  assert.equal(objectsIn(scene).n, held);
  s.games.enter('wave');
  alone(() => {
    s.start();
    assert.ok(s.squad().look === null, 'a run of one has no look');
    assert.deepEqual(s.squad().figures(), []);
    assert.deepEqual(objectsIn(scene).squad, []);
    assert.equal(objectsIn(scene).n, held - 5);
    s.run(0.5);
    s.games.enter('wave');
  });
  // Two companions: two figures.
  withSquad({ size: 3 }, () => {
    s.start();
    assert.deepEqual(s.squad().look.ids, ['zhou', 'hui']);
    assert.deepEqual(objectsIn(scene).squad, ['squad:look', 'squad:zhou', 'squad:hui', 'squad:glows']);
    s.games.enter('wave');
  });
  assert.deepEqual(objectsIn(scene).squad, []);
  // The size changed between two tries of one run, which is entered again without being left
  // (only a tool does that): the look of the old size is given back, not forgotten in the scene.
  s.start();
  const four = s.squad().look;
  assert.equal(four.ids.length, 3);
  withSquad({ size: 3 }, () => {
    s.start();
    assert.ok(s.squad().look !== four && four.group.parent === null, 'the look made for four hangs nowhere');
    assert.deepEqual(objectsIn(scene).squad, ['squad:look', 'squad:zhou', 'squad:hui', 'squad:glows']);
    s.games.enter('wave');
  });
  assert.deepEqual(objectsIn(scene).squad, []);
});

test('squad figures: in the first room they stand and turn with the player they wait for; on the road they walk when the player walks, sprint when the player sprints, and stand when the player stands, facing where they go', () => noLead(() => {
  const s = stage({ horde: false });
  s.start();
  const look = s.squad().look;
  const posts = s.mates().map((b) => ({ x: b.pos.x, z: b.pos.z }));
  // The player walks about the room: nobody leaves their place, everybody keeps looking at the player.
  const table = s.campaign.chapter.level.dress.find((d) => d.use === 'table');
  let worst = 1;
  s.walkTo(table.x, table.z + 0.9, { max: 8 });
  s.run(1.5, () => { for (const f of s.squad().figures()) worst = Math.min(worst, turnedTo(f, s.player.pos.x, s.player.pos.z)); });
  assert.ok(worst > Math.cos(10 * Math.PI / 180), `the farthest anybody looked off the player, standing: ${(Math.acos(worst) * 180 / Math.PI).toFixed(1)} degrees`);
  s.squad().figures().forEach((f, i) => {
    assert.equal(f.pose, 'stand');
    assert.ok(Math.hypot(f.x - posts[i].x, f.z - posts[i].z) < 0.3, `${f.id} is at its place`);
  });
  // Out on the street, walking along the way: a walk, at the speed the body really has, facing where it goes.
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(2);
  assert.deepEqual(s.squad().figures().map((f) => f.pose), ['stand', 'stand', 'stand']);
  for (const f of s.squad().figures()) assert.ok(turnedTo(f, f.x, f.z - 10) > Math.cos(5 * Math.PI / 180), `${f.id} stands looking up the road, which leads north here`);
  const seen = { walk: 0, sprint: 0, other: 0 };
  let off = 0;
  let slid = 0;
  const last = s.mates().map((b) => ({ x: b.pos.x, z: b.pos.z }));
  const each = () => {
    const figs = s.squad().figures();
    s.mates().forEach((b, i) => {
      const f = figs[i];
      const dx = b.pos.x - last[i].x;
      const dz = b.pos.z - last[i].z;
      const real = Math.hypot(dx, dz) / STEP;
      slid = Math.max(slid, Math.abs(f.speed - real));
      if (f.pose === 'walk' || f.pose === 'sprint') seen[f.pose] += 1; else seen.other += 1;
      if (real > 3) off = Math.max(off, Math.acos(Math.min(1, turnedTo(f, f.x + dx, f.z + dz))));
      last[i].x = b.pos.x;
      last[i].z = b.pos.z;
      assert.deepEqual([f.x, f.z], [b.pos.x, b.pos.z], 'drawn where the body is, in the same step');
      assert.equal(look.figures[i].mesh.visible, true);
    });
  };
  s.along(1);                       // they set off
  s.mates().forEach((b, i) => { last[i].x = b.pos.x; last[i].z = b.pos.z; });
  s.along(3, { each });
  // (A companion that has fallen a step behind its place runs a few steps to catch up: that is drawn as it is.)
  assert.ok(seen.walk > 3 * 3 * 60 * 0.85 && seen.other === 0, `walking beside a player who walks: ${JSON.stringify(seen)}`);
  assert.ok(slid < 1e-6, 'the speed told is the ground covered');
  assert.ok(off < 0.5, `the most a figure faced off the way it went: ${(off * 180 / Math.PI).toFixed(0)} degrees`);
  seen.walk = 0; seen.sprint = 0; seen.other = 0;
  s.along(1, { sprint: true });
  s.mates().forEach((b, i) => { last[i].x = b.pos.x; last[i].z = b.pos.z; });
  s.along(2, { sprint: true, each });
  assert.ok(seen.sprint > 3 * 2 * 60 * 0.9, `sprinting beside a player who sprints: ${JSON.stringify(seen)}`);
  s.run(3);
  assert.deepEqual(s.squad().figures().map((f) => [f.pose, f.speed]), [['stand', 0], ['stand', 0], ['stand', 0]]);
  // The player walks back down the road and stands: whichever way each came to its place, standing it turns up the road again.
  // ("Up the road" is the way the slots are laid out by, the squad's own frame: the road bends here.)
  const way = s.squad().frame;
  const upTheRoad = (f) => turnedTo(f, f.x + way.x * 10, f.z + way.z * 10);
  const least = [1, 1, 1];
  s.walkTo(s.player.pos.x - way.x * 7, s.player.pos.z - way.z * 7, { max: 8, look: Math.atan2(-way.x, -way.z), each: () => { s.squad().figures().forEach((f, i) => { if (f.pose !== 'stand') least[i] = Math.min(least[i], upTheRoad(f)); }); } });
  assert.ok(least.every((c) => c < Math.cos(120 * Math.PI / 180)), `everybody walked back down the road with the player, facing down it: ${least.map((c) => c.toFixed(2))}`);
  s.run(2.5);
  for (const f of s.squad().figures()) assert.ok(f.pose === 'stand' && upTheRoad(f) > Math.cos(5 * Math.PI / 180), `${f.id} stands looking up the road again (${f.pose}, ${(Math.acos(upTheRoad(f)) * 180 / Math.PI).toFixed(0)} degrees off)`);
}));

// (With a gun that reaches nowhere: what a companion with a target does is in test/campaign-squadguns.test.js.)
test('squad figures: standing, a companion that has no target faces the nearest awake infected it has a free line to within 14 m, and nobody else: not one asleep, not one behind a wall, not one farther off', () => noLead(() => withSquad({ hit: [[0, 0]] }, () => {
  const s = onTheStreet();
  const nav = s.campaign.chapter.fields.bySurvivor[0];
  const north = () => s.squad().figures().every((f) => turnedTo(f, f.x, f.z - 10) > Math.cos(5 * Math.PI / 180));
  assert.ok(north(), 'nobody about: they look up the road');
  // One asleep, 6 m behind them: nobody turns.
  const sleeper = s.spawnOne('walker', 0.5, -20, null, { rise: false, dormant: true });
  assert.ok(sleeper && sleeper.dormant);
  s.run(1);
  assert.ok(north(), 'a sleeper is nobody to watch');
  // It wakes: everybody who stands turns to it, and stays turned to it as it comes.
  s.ctx.zombies.wake(sleeper);
  s.run(0.8);
  for (const check of [0, 1]) {
    const figs = s.squad().figures();
    for (const f of figs) {
      assert.equal(f.pose, 'stand');
      assert.ok(nav.hasLineOfSight(f.x, f.z, sleeper.pos.x, sleeper.pos.z));
      assert.ok(turnedTo(f, sleeper.pos.x, sleeper.pos.z) > Math.cos(8 * Math.PI / 180), `${f.id} faces it (${(Math.acos(turnedTo(f, sleeper.pos.x, sleeper.pos.z)) * 180 / Math.PI).toFixed(1)} degrees off)`);
    }
    if (check === 0) s.run(0.5);
  }
  // A second one, nearer to 老周 than the first: 老周 turns to the nearer.
  const zhou = s.mate('zhou');
  const near = s.spawnOne('walker', zhou.pos.x + 2.5, zhou.pos.z + 0.5, null, { rise: false });
  s.run(0.5);
  const z = s.squad().figures()[0];
  if (Math.hypot(near.pos.x - z.x, near.pos.z - z.z) < Math.hypot(sleeper.pos.x - z.x, sleeper.pos.z - z.z)) {
    assert.ok(turnedTo(z, near.pos.x, near.pos.z) > Math.cos(12 * Math.PI / 180), 'the nearer one is the one watched');
  }
  // Both gone: up the road again.
  s.ctx.zombies.remove(near);
  s.ctx.zombies.remove(sleeper);
  s.run(1.5);
  assert.ok(north(), 'nobody about again');
  // One farther off than 14 m is not watched; neither is one with a wall between.
  const far = s.spawnOne('walker', 0.5, -30 + S.slots.rear + S.figure.watch + 6, null, { rise: false });
  s.run(0.3);
  assert.ok(Math.hypot(far.pos.x - z.x, far.pos.z - z.z) > S.figure.watch && north(), 'beyond 14 m');
  s.ctx.zombies.remove(far);
  let hidden = null;
  for (let r = 6; r <= 12 && !hidden; r += 1) {
    for (let k = 0; k < 24 && !hidden; k++) {
      const x = zhou.pos.x + Math.cos(k * Math.PI / 12) * r;
      const zz = zhou.pos.z + Math.sin(k * Math.PI / 12) * r;
      if (nav.isWalkable(x, zz) && s.mates().every((b) => !nav.hasLineOfSight(b.pos.x, b.pos.z, x, zz))) hidden = { x, z: zz };
    }
  }
  assert.ok(hidden, 'a place within 12 m that nobody has a free line to');
  const behind = s.spawnOne('walker', hidden.x, hidden.z, null, { rise: false });
  s.run(0.3);
  if (s.mates().every((b) => !nav.hasLineOfSight(b.pos.x, b.pos.z, behind.pos.x, behind.pos.z))) assert.ok(north(), 'behind a wall');
  s.ctx.zombies.remove(behind);
})));

test('squad figures: a companion that is put somewhere is not drawn in the step it is moved, lamp out, and stands at its new place at once in the next; so does a squad stood round a player whom a tool moved', () => noLead(() => {
  const s = onTheStreet();
  const look = s.squad().look;
  const zhou = s.mate('zhou');
  const glow = look.glows.geometry.getAttribute('glow').array;
  const lit = () => glow[0] + glow[1] + glow[2] + glow[3] + glow[4] + glow[5];
  s.put(0, -56, NORTH);
  s.run(1);
  // Put 45 m back down the straight while the player looks at it: it runs, and is drawn running.
  s.player.yaw = SOUTH;
  zhou.pos.set(0.5, 0, -11);
  const steps = [];
  const each = () => {
    const f = s.squad().figures()[0];
    const centre = look.figures[0].geometry.boundingSphere.center;
    steps.push({ placed: placings(s).length, pose: f.pose, x: f.x, z: f.z, body: { x: zhou.pos.x, z: zhou.pos.z }, visible: look.figures[0].mesh.visible, lit: lit(), centre: { x: centre.x, z: centre.z } });
  };
  s.run(0.3, each);
  assert.equal(placings(s).length, 0);
  // The player looks up the road again: it is placed.
  s.player.yaw = NORTH;
  s.run(0.6, each);
  const k = steps.findIndex((r) => r.placed === 1);
  assert.ok(k > 0, 'it was placed in one of these steps');
  const e = placings(s)[0];
  const before = steps[k - 1];
  const at = steps[k];
  const after = steps[k + 1];
  assert.ok(before.visible && before.lit > 0.5 && before.pose === 'sprint' && Math.abs(before.z - -11) < 6, `drawn where it ran, the step before: ${JSON.stringify(before)}`);
  assert.deepEqual([at.pose, at.visible, at.lit], ['away', false, 0], 'the step it is moved: no figure, no lamp');
  assert.equal(look.figures[1].mesh.visible && look.figures[2].mesh.visible, true, 'the other two are drawn as ever');
  assert.ok(after.visible && after.lit > 0.5 && after.pose !== 'away');
  assert.equal(after.pose, 'stand', 'put down, it stands: the run it was taken up from is not in the speed its pose is read from');
  assert.ok(Math.hypot(after.centre.x - e.x, after.centre.z - e.z) < 0.3 && Math.hypot(after.x - after.body.x, after.z - after.body.z) < 1e-9, 'the next step: at the new place, where the body is');
  assert.ok(steps.every((r, i) => i === k || r.pose !== 'away'), 'and in no other step is it left out');
  // From there it sets off after the squad at once, and is drawn walking as soon as it walks:
  // the pose it was stood in is not one it has to keep (it would slide for a third of a second).
  const sets = steps.slice(k + 2, k + 14).map((r, i) => ({ pose: r.pose, speed: Math.hypot(r.body.x - steps[k + 1 + i].body.x, r.body.z - steps[k + 1 + i].body.z) / STEP }));
  const off = sets.findIndex((r) => r.speed > 2);
  assert.ok(off >= 0 && off < 6, `it walks on within a tenth of a second: ${JSON.stringify(sets.map((r) => +r.speed.toFixed(1)))}`);
  assert.ok(sets.slice(off + 3).length >= 3 && sets.slice(off + 3).every((r) => r.pose !== 'stand'), `and is drawn so: ${JSON.stringify(sets.map((r) => r.pose))}`);
  // A player moved by a tool: everybody is stood round them and drawn there in that very step,
  // standing; and in the steps after it, though all three ran until they were moved.
  s.run(3);
  s.along(1.5, { sprint: true });
  assert.deepEqual(s.squad().figures().map((f) => f.pose), ['sprint', 'sprint', 'sprint']);
  s.put(12.4, -140, NORTH);
  s.step();
  const stoodAt = s.mates().map((b) => [b.pos.x, b.pos.z]);
  s.run(0.2, () => {
    assert.deepEqual(s.squad().figures().map((f) => f.pose), ['stand', 'stand', 'stand'], 'nobody is drawn running on the spot they were stood on');
    assert.deepEqual(s.mates().map((b) => [b.pos.x, b.pos.z]), stoodAt);
  });
  const bodies = s.mates();
  s.squad().figures().forEach((f, i) => {
    assert.deepEqual([f.pose, f.speed], ['stand', 0]);
    assert.deepEqual([f.x, f.z], [bodies[i].pos.x, bodies[i].pos.z]);
    assert.deepEqual([f.x, f.z], stoodAt[i]);
    assert.ok(Math.hypot(f.x - 12.4, f.z - -140) < 4);
    assert.equal(look.figures[i].mesh.visible, true);
    const centre = look.figures[i].geometry.boundingSphere.center;
    assert.ok(Math.abs(centre.x - f.x) < 1e-6 && Math.abs(centre.z - f.z) < 1e-6);
  });
}));
