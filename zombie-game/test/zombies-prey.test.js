// Whom a zombie hunts where more than one survivor walks (src/zombies.js: `prey`, choosePrey), run
// in Node: the two pure rules (preyCost, pickPrey), and the real zombie system in a small stand-in
// for the rest of the game, with a list of survivors in ctx.survivors and no world and no path
// field, so that the metres of a way are the straight line (one test hands the horde fields of
// its own, to say that no way is known). What it pins: each term of the cost alone; a prey that
// goes down, dies or is gone; a prey no way is known to; that the choice is not made in the
// middle of a blow; the blow and the glob go to the prey; the queue compares only zombies with
// the same prey; arm's length is kept from the prey alone; a dormant zombie hunts nobody until it
// wakes; and a list of one is the game it always was, in which the choice is never made.
//
// Two things of the code are left without a test of their own, knowingly. (1) When a zombie
// changes its prey the old prey's count of hunters is lowered at once: the counts are made anew
// when every frame begins, so the line only matters to zombies that choose later in the very
// frame of the change; left out, the sharing-out tests below still hold. (2) Beside a squad a
// zombie that has lost its way may re-emerge only where no living survivor sees it (inView):
// every grid of a chapter refuses re-emerging altogether, and a wave run has one survivor, so
// no scene of the game as it is reaches the line.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createZombies, pickPrey, preyCost } from '../src/zombies.js';

const STEP = 1 / 60;
const P = CONFIG.campaign.prey;

/** A survivor as the horde needs one: a body that counts the blows it takes. */
function body(x, z) {
  return {
    pos: new THREE.Vector3(x, 0, z), vel: new THREE.Vector3(), alive: true, onGround: true, downed: false,
    radius: CONFIG.player.radius, hits: [],
    damage(amount, from, source) { this.hits.push({ amount, source }); return amount; },
    knockback() {},
  };
}

/**
 * A horde among survivors standing at `places` ([x, z] each; the first is ctx.player). With
 * `list` false the context has no ctx.survivors at all, as before there was such a list.
 */
function scene(places, { list = true } = {}) {
  const events = createEvents();
  const survivors = places.map((p) => body(p[0], p[1]));
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(),
    quality: CONFIG.quality.low, state: { mode: 'playing' }, draws: 0,
    rng: () => { ctx.draws += 1; return 0.5; },
    player: survivors[0], world: null, nav: null, explode() {},
  };
  if (list) ctx.survivors = survivors;
  const zombies = createZombies(ctx);
  ctx.zombies = zombies;
  const run = (seconds) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) zombies.update(STEP); };
  const put = (type, x, z, opts = { rise: false }) => zombies.spawn(type, x, z, null, opts);
  return { ctx, zombies, survivors, run, put };
}

// ---- the two rules ------------------------------------------------------------------------------------

test('prey: the numbers of the cost are 1.5 m a hunter, 4 m for the prey it has, 6 m for one on the ground', () => {
  assert.deepEqual(P, { perHunter: 1.5, keep: 4, down: 6, beyond: 200 });
});

test('prey: the cost, each term alone', () => {
  // The metres of the way and nothing else.
  assert.equal(preyCost(P, 12.5, 0, false, false), 12.5);
  // 1.5 m for every zombie already hunting them.
  assert.equal(preyCost(P, 12.5, 1, false, false), 14);
  assert.equal(preyCost(P, 12.5, 4, false, false), 18.5);
  // 4 m less for the prey it has now.
  assert.equal(preyCost(P, 12.5, 0, true, false), 8.5);
  // 6 m more for one who is down.
  assert.equal(preyCost(P, 12.5, 0, false, true), 18.5);
  // And all of them together, with numbers of the test's own.
  assert.equal(preyCost({ perHunter: 2, keep: 3, down: 10 }, 20, 3, true, true), 20 + 6 - 3 + 10);
});

test('prey: the choice is the cheapest who can be hunted, the first of them on a tie, and nobody when nobody can be', () => {
  const costs = [9, 7, 7, 30];
  const all = () => true;
  assert.equal(pickPrey(4, all, (k) => costs[k]), 1);
  assert.equal(pickPrey(4, (k) => k !== 1, (k) => costs[k]), 2, 'one who cannot be hunted is passed over');
  assert.equal(pickPrey(4, (k) => k === 3, (k) => costs[k]), 3);
  assert.equal(pickPrey(4, () => false, (k) => costs[k]), -1);
  assert.equal(pickPrey(0, all, (k) => costs[k]), -1);
  // A way that is not known costs more than any that is, and is still a choice.
  assert.equal(pickPrey(2, all, (k) => [Infinity, 500][k]), 1);
  assert.equal(pickPrey(2, all, () => Infinity), 0);
});

test('prey: with one who can be hunted the cost is never asked', () => {
  let asked = 0;
  const cost = () => { asked += 1; return 1; };
  assert.equal(pickPrey(1, () => true, cost), 0);
  assert.equal(pickPrey(4, (k) => k === 2, cost), 2, 'three of four dead: the one left, unweighed');
  assert.equal(pickPrey(4, () => false, cost), -1);
  assert.equal(asked, 0);
  pickPrey(2, () => true, cost);
  assert.equal(asked, 2, 'with two it is asked once for each');
});

// ---- in the horde -------------------------------------------------------------------------------------

test('prey scene: a zombie hunts the survivor with the shortest way and walks at them', () => {
  const s = scene([[-10, 0], [10, 0]]);
  const z = s.put('walker', 3, 0);
  assert.equal(z.prey, 1, '7 m against 13 m');
  const w = s.put('walker', -3, 0.5);
  assert.equal(w.prey, 0);
  s.run(1.5);
  assert.ok(z.pos.x > 3.5, `toward the survivor at +10: x ${z.pos.x}`);
  assert.ok(w.pos.x < -3.5, `toward the survivor at -10: x ${w.pos.x}`);
  assert.deepEqual([z.prey, w.prey], [1, 0]);
});

test('prey scene: every zombie already hunting a survivor makes them 1.5 m farther', () => {
  // The first survivor is 9 m away and the second 11 m: 2 m nearer, which two hunters outweigh.
  const s = scene([[-9, 0], [11, 0]]);
  const prey = [];
  for (let i = 0; i < 4; i++) prey.push(s.put('walker', 0, 0).prey);
  // 9 against 11; 10.5 against 11; 12 against 11; 12 against 12.5.
  assert.deepEqual(prey, [0, 0, 1, 0]);
});

test('prey scene: those created in one step share themselves out among survivors who are as near', () => {
  const s = scene([[-10, 0], [10, 0], [0, 10], [0, -10]]);
  const count = [0, 0, 0, 0];
  for (let i = 0; i < 12; i++) count[s.put('walker', 0, 0).prey] += 1;
  assert.deepEqual(count, [3, 3, 3, 3]);
});

test('prey scene: it keeps the prey it has until another is more than 4 m cheaper', () => {
  const s = scene([[-12, 0], [40, 0]]);
  const z = s.put('walker', 0, 0);
  assert.equal(z.prey, 0);
  const near = (metres) => { s.survivors[1].pos.set(z.pos.x + metres, 0, z.pos.z); };
  const way = () => Math.abs(s.survivors[0].pos.x - z.pos.x);
  // The other one 3 m nearer than its prey: not enough. It has chosen again by then (the timer of
  // its line of sight runs out every 0.3 s here), and it keeps what it has.
  near(way() - 3);
  s.run(0.5);
  assert.equal(z.prey, 0, 'nearer by less than 4 m');
  // 6 m nearer: it turns to the other at its next choice.
  near(way() - 6);
  s.run(0.5);
  assert.equal(z.prey, 1, 'nearer by more than 4 m');
  // And now that one is its prey and is kept in turn.
  s.survivors[0].pos.set(z.pos.x - (Math.abs(s.survivors[1].pos.x - z.pos.x) - 3), 0, z.pos.z);
  s.run(0.5);
  assert.equal(z.prey, 1);
});

test('prey scene: a survivor on the ground is 6 m farther, not out of the question', () => {
  const far = (down, metres) => {
    const s = scene([[-10, 0], [metres, 0]]);
    s.survivors[0].downed = down;
    return s.put('walker', 0, 0).prey;
  };
  assert.equal(far(false, 14), 0, 'on their feet, 10 m against 14 m');
  assert.equal(far(true, 14), 1, 'down: 16 m against 14 m');
  assert.equal(far(true, 17), 0, 'down, and the other 17 m away: still the nearer');
  // One that goes down while hunted is left for another who is near enough: 10 + 6 - 4 against 11.
  const s = scene([[-10, 0], [11, 0]]);
  const z = s.put('walker', 0, 0);
  assert.equal(z.prey, 0);
  s.survivors[0].downed = true;
  s.survivors[0].pos.set(z.pos.x - 10, 0, 0);
  s.survivors[1].pos.set(z.pos.x + 11, 0, 0);
  s.run(0.5);
  assert.equal(z.prey, 1);
});

test('prey scene: a prey that dies is left in the same step, and one that is gone from the list too', () => {
  const s = scene([[-10, 0], [30, 0], [0, 40]]);
  const z = s.put('walker', 0, 0);
  assert.equal(z.prey, 0);
  s.survivors[0].alive = false;
  s.zombies.update(STEP);
  assert.equal(z.prey, 1, 'the nearest of the living, at once and not on the timer');
  s.survivors[1].alive = false;
  s.zombies.update(STEP);
  assert.equal(z.prey, 2);
  // Nobody left alive: it keeps what it has and wanders.
  s.survivors[2].alive = false;
  s.run(1);
  assert.equal(z.prey, 2);
  // The list grows shorter than its prey's place: it chooses among who is there.
  const t = scene([[-30, 0], [0, 20], [5, 0]]);
  const w = t.put('walker', 0, 0);
  assert.equal(w.prey, 2);
  t.survivors.length = 2;
  t.zombies.update(STEP);
  assert.equal(w.prey, 1, 'the nearer of the two who are left');
});

test('prey scene: it strikes its prey and nobody else', () => {
  // Two survivors 1.4 m apart, a zombie at each one's far side: each strikes its own.
  const s = scene([[-0.7, 0], [0.7, 0]]);
  const a = s.put('walker', -1.6, 0);
  const b = s.put('walker', 1.6, 0);
  assert.deepEqual([a.prey, b.prey], [0, 1]);
  s.run(4);
  assert.deepEqual([a.prey, b.prey], [0, 1]);
  const [left, right] = s.survivors;
  assert.ok(left.hits.length > 0 && right.hits.length > 0, `blows: ${left.hits.length} and ${right.hits.length}`);
  assert.ok(left.hits.every((h) => h.source === 'melee') && right.hits.every((h) => h.source === 'melee'));
  // A lone zombie beside two survivors: only the one it hunts is struck.
  const t = scene([[0, 0], [0, 30]]);
  const z = t.put('walker', 0, -1);
  t.run(4);
  assert.equal(z.prey, 0);
  assert.ok(t.survivors[0].hits.length > 0);
  assert.equal(t.survivors[1].hits.length, 0);
});

test('prey scene: a lobber spits at its prey, and the glob harms whom it strikes', () => {
  const s = scene([[-40, 0], [0, 0]]);
  const z = s.put('spitter', 0, -9);
  assert.equal(z.prey, 1);
  s.run(6);
  assert.equal(s.survivors[0].hits.length, 0, 'the survivor 40 m away is not harmed');
  assert.ok(s.survivors[1].hits.length > 0, 'the prey is');
  assert.ok(s.survivors[1].hits.every((h) => h.source === 'acid'));
  assert.equal(s.survivors[1].hits[0].amount, CONFIG.zombies.spitter.spit.damage, 'struck by the glob itself: all of it');
});

test('prey scene: the queue at a survivor is of those who hunt that survivor', () => {
  // One zombie strikes the first survivor; a second comes up right behind it, in one line with
  // both survivors.
  const queued = (down) => {
    const s = scene([[0, 0], [0, 2.5]]);
    const front = s.put('walker', 0, -1);
    s.run(0.5);
    assert.equal(front.prey, 0);
    // On the ground the first survivor is 6 m farther to a newcomer; the one at them keeps them.
    s.survivors[0].downed = down;
    const back = s.put('walker', 0, -1.9);
    let most = 0;
    for (let i = 0; i < 90; i++) {
      s.zombies.update(STEP);
      if (back.place > most) most = back.place;
    }
    return { front: front.prey, back: back.prey, most, frontPlace: front.place };
  };
  // Both hunt the first survivor: the second takes the place behind the first.
  assert.deepEqual(queued(false), { front: 0, back: 0, most: 2, frontPlace: 1 });
  // The second hunts the survivor beyond: it stands in nobody's queue, though it is behind a
  // zombie at its prey and farther from its own.
  assert.deepEqual(queued(true), { front: 0, back: 1, most: 0, frontPlace: 1 });
});

test('prey scene: a dormant zombie hunts nobody; it chooses when it wakes', () => {
  const s = scene([[-10, 0], [10, 0]]);
  const sleeper = s.put('walker', 9, 5, { rise: false, dormant: true });
  assert.equal(sleeper.prey, -1);
  // It does not count as a hunter: the next two zombies weigh the survivors as if it were not there.
  assert.equal(s.put('walker', 0.5, 0).prey, 1);
  const draws = s.ctx.draws;
  s.run(1);
  assert.equal(sleeper.prey, -1, 'still nobody');
  assert.equal(sleeper.pos.x, 9);
  s.zombies.wake(sleeper);
  s.zombies.update(STEP);
  assert.equal(sleeper.prey, 1, 'the survivor 5 m away, not the one 19 m away');
  assert.ok(s.ctx.draws > draws);
});

test('prey scene: every survivor\'s body keeps the horde out, whoever is hunted', () => {
  const s = scene([[0, 0], [0, 6]]);
  // It hunts the far survivor and the near one stands in its way, a little off its line.
  s.survivors[0].downed = true;
  const z = s.put('walker', 0.1, -3);
  assert.equal(z.prey, 1);
  let nearest = Infinity;
  for (let i = 0; i < 360; i++) {
    s.zombies.update(STEP);
    nearest = Math.min(nearest, Math.hypot(z.pos.x, z.pos.z));
  }
  assert.ok(nearest >= CONFIG.player.radius + z.radius - 0.05, `it came within ${nearest.toFixed(2)} m of the body in its way`);
  assert.ok(z.pos.z > 1, `and went round it: z ${z.pos.z.toFixed(2)}`);
});

test('prey scene: arm\'s length is kept from the survivor a zombie hunts, not from one it passes: that one\'s body it brushes by', () => {
  // Who hunts a survivor stands off them at arm's length (its stop distance, less a hand).
  const a = scene([[0, 0], [0, 40]]);
  a.survivors[1].downed = true;
  const hunter = a.put('walker', 0.1, -3);
  assert.equal(hunter.prey, 0);
  a.run(3);
  const stands = Math.hypot(hunter.pos.x, hunter.pos.z);
  const bodies = CONFIG.player.radius + hunter.radius;
  assert.ok(stands > bodies + 0.1 && stands < hunter.stopDist + 0.05, `it stands ${stands.toFixed(2)} m off its prey; the two bodies touch at ${bodies.toFixed(2)} m`);
  // Who hunts another and finds this one in its way keeps no such length: it goes round the
  // body itself. Abreast of it, it is where the two bodies touch, and not eased out to where
  // one who hunts them stands. (Eased out it would pass 0.87 m off, a hand from arm's length.)
  for (const off of [0.1, 0.4, 0.8, 1.0]) {
    const s = scene([[0, 0], [0, 6]]);
    s.survivors[0].downed = true;
    const z = s.put('walker', off, -3);
    assert.equal(z.prey, 1);
    let abreast = null;
    for (let i = 0; i < 360; i++) {
      const was = z.pos.z;
      s.zombies.update(STEP);
      if (abreast === null && was < 0 && z.pos.z >= 0) abreast = Math.hypot(z.pos.x, z.pos.z);
    }
    assert.ok(z.pos.z > 1, `it went round: z ${z.pos.z.toFixed(2)}`);
    assert.ok(abreast !== null && abreast >= bodies - 0.05 && abreast < bodies + 0.04, `set out ${off} m off the line: abreast of the body it does not hunt it was ${abreast === null ? '-' : abreast.toFixed(2)} m from it; the bodies touch at ${bodies.toFixed(2)} m`);
    assert.ok(abreast < stands - 0.1, `hunting them it would stand at ${stands.toFixed(2)} m`);
  }
});

test('prey scene: the choice is not made in the middle of a blow: a timer that runs out while it strikes changes nothing until it hunts again', () => {
  const s = scene([[0, 0], [0, 30]]);
  const z = s.put('walker', 0, -1.2);
  assert.equal(z.prey, 0);
  for (let i = 0; i < 600 && z.state !== 'attack'; i++) s.zombies.update(STEP);
  assert.equal(z.state, 'attack', 'it strikes its prey');
  // Its prey goes down (6 m farther) and the other stands right behind it (29 m nearer): at any
  // choice it would turn. The timer of its line of sight is run out for it in every step of the blow.
  s.survivors[0].downed = true;
  s.survivors[1].pos.set(z.pos.x, 0, z.pos.z - 1.5);
  let blow = 0;
  for (let i = 0; i < 600 && z.state === 'attack'; i++) {
    z.losT = 0;
    s.zombies.update(STEP);
    if (z.state === 'attack') { blow += 1; assert.equal(z.prey, 0, `step ${blow} of the blow`); }
  }
  assert.ok(blow > 10, `the blow lasted ${blow} steps after that`);
  // The blow over, it hunts again, and chooses with its next look.
  s.run(1);
  assert.equal(z.prey, 1);
});

// ---- with path fields -----------------------------------------------------------------------------------

/** A path field as the horde asks one, for a survivor: the metres of the way are what `metres` says (Infinity: no way is known). */
function field(survivor, metres) {
  return {
    distanceTo: (x, z) => metres(Math.hypot(survivor.pos.x - x, survivor.pos.z - z)),
    hasLineOfSight: () => true, sampleDir: () => false, isWalkable: () => true,
  };
}

test('prey scene: a survivor no way is known to is farther than any who can be walked to, by 200 m and the straight line, and is still hunted when nobody else can be', () => {
  assert.equal(P.beyond, 200);
  // The first survivor is 6 m away as the crow flies and walled off; the second 150 m of way away.
  const s = scene([[-6, 0], [150, 0]]);
  const straight = (d) => d;
  const none = () => Infinity;
  s.ctx.navs = [field(s.survivors[0], none), field(s.survivors[1], straight)];
  const z = s.put('walker', 0, 0);
  assert.equal(z.prey, 1, 'the one there is a way to, 150 m of it, and not the one 6 m off behind a wall');
  // By the straight line alone the first would be the prey: that is what the fields are for.
  s.ctx.navs = [field(s.survivors[0], straight), field(s.survivors[1], straight)];
  assert.equal(s.put('walker', 0, 0).prey, 0);
  // No way to either: the nearer by the straight line, each 200 m farther.
  s.ctx.navs = [field(s.survivors[0], none), field(s.survivors[1], none)];
  assert.equal(s.put('walker', 0, 0).prey, 0);
  // A way of 250 m against no way and 6 m: 250 against 206, the one behind the wall.
  const t = scene([[-6, 0], [250, 0]]);
  t.ctx.navs = [field(t.survivors[0], none), field(t.survivors[1], straight)];
  assert.equal(t.put('walker', 0, 0).prey, 0);
  // And a zombie that hunts one loses the way to them: it turns to the other at its next choice.
  const u = scene([[-6, 0], [20, 0]]);
  u.ctx.navs = [field(u.survivors[0], straight), field(u.survivors[1], straight)];
  const w = u.put('walker', 0, 0);
  assert.equal(w.prey, 0);
  u.ctx.navs[0] = field(u.survivors[0], none);
  u.run(0.6);
  assert.equal(w.prey, 1, 'kept by 4 m, lost by 200');
});

// ---- a list of one --------------------------------------------------------------------------------------

test('prey scene: with a list of one the horde is the horde it was: the same draws, the same places, and no choice made', () => {
  const play = (options) => {
    const s = scene([[0, 0]], options);
    const zs = [s.put('walker', 0, -12, undefined), s.put('runner', 5, -9, { rise: false }), s.put('spitter', -8, -10, { rise: false })];
    const sleeper = s.put('walker', 4, 4, { rise: false, dormant: true });
    s.run(6);
    return {
      draws: s.ctx.draws,
      hits: s.survivors[0].hits.length,
      prey: zs.map((z) => z.prey).concat(sleeper.prey),
      places: zs.map((z) => [z.pos.x, z.pos.z, z.yaw, z.state]),
    };
  };
  const without = play({ list: false });
  const withOne = play({ list: true });
  assert.deepEqual(withOne, without);
  assert.deepEqual(withOne.prey, [0, 0, 0, 0], 'every prey is the first place of the list');
  assert.ok(withOne.draws > 10 && withOne.hits > 0, 'and the scene was a fight');
});
