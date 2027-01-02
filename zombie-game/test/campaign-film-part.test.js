// Tests in Node of the film as a part of a run (src/campaign/film.js): the real campaign, the real second
// chapter, the real horde and the player's real body, which the test steers or puts somewhere. The law in
// numbers, without a game around it, is in test/campaign-film.test.js; here is what the game does by it.
//
// What it pins: the metres of the chapter; chapter 1 hears nothing of this part and draws nothing for it; the
// road's tides are the film's and nobody else's; whoever stands wakes by the player's body, by the player's
// shot and by nothing else while it plays; in a dark nobody sets out before the turn is done and never more
// than the count allows; in the light whoever hunts is held; the generator, the can and the shutters; the
// audience; the tin, the machine and whose hand it is; the breaks, the end and the door; what a try from a
// checkpoint keeps; and what the objective line says at each of these.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, NORTH, STEP } from '../tools/lib/squad-stage.js';

const { depthInto, openingAt } = await import('../src/campaign/film.js');
const { createWayRound } = await import('../src/campaign/bot/film.js');
const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');
const { compileLevel, createLevelNav, lintLevel, traceWalk } = await import('../src/campaign/level.js');
const { createFields } = await import('../src/campaign/fields.js');
const { AIR } = await import('../src/campaign/filmlook.js');
const { mulberry32 } = await import('../src/mathutil.js');

const FILM = CONFIG.campaign.film;
const FILM_METRES = LEVEL.film.metres;
const DOOR = [-16.5, -383.6];
const close = (a, b, by = 0.05) => Math.abs(a - b) <= by;

/** A page in the second chapter, from its beginning or from a metre of the way. Nobody is hurt unless `mortal`. */
function show({ seed = 1, armed = true, mortal = false, size = 4, guns = false, storage } = {}, scene) {
  return withSquad({ size, armed }, () => {
    const s = stage({ seed, guns, storage });
    s.ctx.debug.god = !mortal;
    s.film = () => s.campaign.part('film');
    s.phases = (phase) => s.of('campaign:film').filter((e) => !phase || e.phase === phase);
    s.snap = () => s.film().snapshot();
    s.wakes = (why) => s.of('campaign:wake').filter((e) => !why || e.why === why);
    s.clear = () => { s.heard.length = 0; };
    /** Everybody of the horde is dead: the road keeps its own list of those that stand, and hears of it so. */
    s.empty = () => { for (const z of s.ctx.zombies.list.slice()) if (z.alive) s.ctx.zombies.damage(z, 1e9, { source: 'test' }); };
    /** One that has stood there all along. */
    s.stander = (x, z, type = 'walker') => {
      const one = s.ctx.zombies.spawn(type, x, z, undefined, { rise: false, dormant: true, quiet: true });
      s.film().seat(one);
      return one;
    };
    s.until = (done, max = 60) => { for (let i = 0; i < max * 60; i++) { if (done()) return i * STEP; s.step(); } return Infinity; };
    /** The player, and the companions with them, at a metre of the way. */
    s.at = (metres) => {
      const p = placeAt(s.campaign.chapter, metres);
      s.put(p[0], p[1], NORTH);
      s.mates().forEach((b, i) => { b.pos.set(p[0] + (i - 1) * 0.9, 0, p[1] + 1.6); b.vel.set(0, 0, 0); });
    };
    s.start({ chapter: 'c2' });
    return scene(s);
  });
}

/** A place of the way so many metres on, by the chapter's own field. */
function placeAt(chapter, metres) {
  const route = chapter.level.route;
  let best = null;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1];
    const b = route[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) * 4));
    for (let k = 0; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const z = a.z + ((b.z - a.z) * k) / n;
      const m = chapter.fields.metresAt(x, z);
      if (m !== null && (!best || Math.abs(m - metres) < best[2])) best = [x, z, Math.abs(m - metres)];
    }
  }
  return best;
}

/** How far somebody's face is from a place, rad. */
function offTo(z, x, zTo) {
  const by = Math.atan2(-(x - z.pos.x), -(zTo - z.pos.z)) - z.yaw;
  return Math.abs(Math.atan2(Math.sin(by), Math.cos(by)));
}

const hunting = (s) => s.ctx.zombies.list.filter((z) => z.alive && !z.dormant && !z.mind).length;

/** The ground from the village on: the generator has run, the audience sits, nobody else is there. */
function ground(options, scene) {
  return show(options, (s) => {
    s.at(430);
    s.empty();
    // A try from the village begins with the generator running: the part reads that from where one stands.
    s.film().leave();
    s.campaign.part('road').spawns.clear?.();
    s.campaign.snapshot();
    s.step();
    s.film().ready(s.campaign.chapter);
    return scene(s);
  });
}

// ---- the chapter's ground -------------------------------------------------------------------------------

test('film part: the metres of the second chapter', () => {
  show({}, (s) => {
    const { film } = s.campaign.chapter.level;
    assert.deepEqual(film.metres, { darks: [45, 106, 190, 314, 388], until: 418, seats: 437, breaks: [500, 524, 542], keeper: 522 });
    assert.deepEqual(s.film().rule.road.darks.map((d) => d.at), film.metres.darks, 'and the clock reads them');
    // The second finds whoever walks there between the greenhouses, whose shadows turn: from its sign on, sooner or later.
    const sheds = s.campaign.chapter.level.zones.find((z) => z.id === 'sheds');
    const along = [sheds.maxZ, sheds.minZ].map((z) => Math.min(...Array.from({ length: 60 }, (_, k) => s.campaign.chapter.fields.metresAt(sheds.minX + k + 0.5, z)).filter(Number.isFinite)));
    assert.ok(film.metres.darks[1] - FILM.road.jitter > along[0] && film.metres.darks[1] + FILM.road.jitter + 4 * FILM.tell.road < along[1], `${along}`);
    assert.deepEqual([s.film().rule.road.until, s.film().rule.seats.from, s.film().rule.last.breaks, s.film().rule.last.keeper], [418, 437, [500, 524, 542], 522]);
    const at = (x, z) => s.campaign.chapter.fields.metresAt(x, z);
    // The last dark of the road begins, wherever it is drawn, on the dyke's fifth leg and before the village.
    const village = s.campaign.chapter.level.zones.find((z) => z.id === 'village');
    assert.ok(film.metres.darks[4] + FILM.road.jitter < film.metres.until && placeAt(s.campaign.chapter, film.metres.until)[1] > village.maxZ);
    // The audience is seated before anybody can look over the last of the maize, and after the last dark of the road could begin.
    const seen = s.campaign.part('road').spawns.seen;
    for (let m = film.metres.seats - 3; m <= film.metres.seats + 1.5; m += 0.5) {
      const p = placeAt(s.campaign.chapter, m);
      for (const [x, z] of film.seats) assert.ok(!seen(x, z, [{ x: p[0], z: p[1], alive: true }]), `seat ${x}, ${z} from metre ${m}`);
    }
    // The three breaks lie between the machine and the door, the last where one can still run for it.
    const machine = at(-4.5, -365);
    const door = at(DOOR[0], DOOR[1]);
    assert.ok(machine < film.metres.breaks[0] - FILM.last.jitter && film.metres.breaks[2] + FILM.last.jitter < door - FILM.last.door, `${machine} ${door}`);
    assert.ok(film.metres.keeper < film.metres.breaks[1] && film.metres.keeper > film.metres.breaks[0]);
  });
});

test('film part: how far into the ground, and which opening of the maize', () => {
  const floor = [-20, -380, 20, -350];
  assert.deepEqual([depthInto(floor, 0, -360), depthInto(floor, 15, -360), depthInto(floor, -21, -360), depthInto(floor, 0, -349)], [20, 5, -1, -1]);
  const rows = [[-30, -12, 4, -11], [8, -12, 30, -11]];
  assert.deepEqual(openingAt(rows, 5, -11.5), { from: 4, to: 8 });
  assert.equal(openingAt(rows, 5, -20), null, 'not in the row');
  assert.equal(openingAt([[-30, -12, 0, -11], [8, -12, 30, -11]], 5, -11.5), null, 'too wide for one');
});

test('film part: the first three backs of the road stand there in every run, and none of them is made in sight of the bus', () => {
  for (let seed = 1; seed <= 12; seed++) {
    show({ seed }, (s) => {
      s.run(0.2);
      const { level, fields } = s.campaign.chapter;
      const { seen } = s.campaign.part('road').spawns;
      const eyes = LEVEL.checkpoints[0].spawn.map(([x, z]) => ({ x, z, alive: true }));
      const three = level.spots.dormant.slice(0, 3);
      const made = new Set(s.of('campaign:stander').map((e) => e.index));
      for (const [i, spot] of three.entries()) {
        assert.ok(made.has(i) && !seen(spot.x, spot.z, eyes), `seed ${seed}: the place at (${spot.x}, ${spot.z})`);
        assert.ok(fields.metresAt(spot.x, spot.z) < FILM_METRES.darks[0] - FILM.road.jitter, 'before the first dark can begin');
      }
      assert.ok(made.size <= level.director.standers.max);
    });
  }
});

// ---- chapter 1 ----------------------------------------------------------------------------------------------

test('film part: in the first chapter it says nothing, draws nothing, makes nothing', () => {
  const s = stage({ seed: 3 });
  s.start();
  const film = s.campaign.part('film');
  assert.equal(film.on, false);
  assert.deepEqual([film.snapshot(), film.goal(), film.refuses('shutterB'), film.wanted('zhou'), film.core], [null, null, null, null, null]);
  assert.equal(s.campaign.snapshot().film, null);
  s.open();
  s.along(20);
  assert.equal(s.of('campaign:film').length, 0);
  assert.equal(s.campaign.part('use') !== null, true);
  // The part alone: no draw of the page's, none of the machine's, no object in the scene.
  const { rng } = s.ctx;
  const { random } = Math;
  let draws = 0;
  s.ctx.rng = () => { draws += 1; return rng(); };
  Math.random = () => { draws += 1; return random(); };
  const things = () => { let n = 0; s.ctx.scene.traverse(() => { n += 1; }); return n; };
  const before = things();
  const events = s.heard.length;
  try {
    const { chapter } = s.campaign;
    film.build(chapter); film.ready(chapter);
    for (let i = 0; i < 60; i++) film.step(STEP);
    const z = s.ctx.zombies.list.find((o) => o.alive);
    film.came(z, 'late'); film.hurt(z); film.seat(z);
    s.events.emit('weapon:fire', { muzzle: { x: 0, y: 1, z: 0 } });
    film.leave(); film.drop(chapter);
  } finally { s.ctx.rng = rng; Math.random = random; }
  assert.deepEqual([draws, things() - before, s.heard.length - events], [0, 0, 1], 'the one event is the shot of this test');
});

// ---- the road ------------------------------------------------------------------------------------------------

test('film part: who stands for 300 s at metre 60 meets the one tide the film has called, and no other', () => {
  show({ size: 1 }, (s) => {
    s.at(60);
    s.run(300, () => { if (s.ctx.zombies.count > 20) s.empty(); });
    const called = s.phases('tell');
    assert.deepEqual(called.map((e) => e.kind), ['road']);
    assert.equal(s.of('campaign:tide').length, 1);
    assert.ok(s.of('campaign:spawn').length <= Math.round(FILM.road.darks[0].n * FILM.road.solo), 'and nobody comes besides');
    assert.ok(s.campaign.snapshot().metres > 55, 'they have not moved on');
  });
});

test('film part: a tide that was ordered in the last step of a run does not come in the next one', () => {
  show({}, (s) => {
    s.campaign.part('road').tide({ n: 5, runners: 0, most: 10, warn: 1 });
    s.start({ chapter: 'c2' });
    s.clear();
    s.run(2);
    assert.equal(s.of('campaign:tide').length, 0);
    s.campaign.part('road').tide({ n: 5, runners: 0, most: 10, warn: 1 });
    s.run(0.1);
    assert.equal(s.of('campaign:tide').length, 1, '(and one that is ordered in it does)');
  });
});

test('film part: a dark of the road: its tell, its tide, nobody new when it is light, and whoever came stands and watches', () => {
  show({}, (s) => {
    s.empty();
    const road = s.campaign.part('road');
    const asked = [];
    const { tide: send, calm: off } = road;
    road.tide = (order) => { asked.push({ ...order }); return send(order); };
    road.calm = () => { asked.push('calm'); return off(); };
    s.at(60);
    s.until(() => s.phases('tell').length > 0);
    s.step();
    const D = FILM.road.darks[0];
    assert.deepEqual(asked, [{ n: D.n, runners: D.runners, most: D.most + FILM.tell.road, warn: FILM.tell.road }]);
    const tell = s.phases('tell')[0];
    assert.deepEqual([tell.kind, tell.seconds], ['road', FILM.tell.road]);
    const tide = s.of('campaign:tide')[0];
    assert.deepEqual([tide.total, tide.seconds], [FILM.road.darks[0].n, FILM.tell.road]);
    assert.ok(close(s.until(() => s.phases('dark').length > 0), FILM.tell.road, 0.06));
    assert.ok(s.snap().light > 0.4, 'the light goes, it is not cut');
    s.run(FILM.fade + 0.05);
    assert.equal(s.snap().light, 0);
    const lasted = s.until(() => s.phases('light').length > 0) + FILM.fade + 0.05;
    assert.ok(lasted >= FILM.road.least && lasted <= FILM.road.darks[0].most + 0.1, `${lasted} s`);
    assert.deepEqual(asked.slice(1), ['calm'], 'with the light it is called off');
    assert.ok(hunting(s) > 0, 'somebody is on their way');
    const made = s.of('campaign:spawn').length;
    s.run(3);
    assert.equal(hunting(s), 0, 'three seconds later everybody is held');
    assert.ok(s.snap().held > 0);
    s.run(5);
    assert.equal(s.of('campaign:spawn').length, made, 'and nobody more has come');
    const g = s.film();
    for (const z of s.ctx.zombies.list) {
      assert.ok(offTo(z, s.campaign.chapter.level.film.sheet.x, s.campaign.chapter.level.film.sheet.z) < 0.75, 'its back is to the way it came');
    }
    assert.equal(g.snapshot().turned, 0);
  });
});

test('film part: whoever of a tide still waits for a place when it is light again does not come, also when the tide itself is over', () => {
  // The director lets go of a tide with one or two of it left, and the film plays again in that moment: those two
  // are neither made yet nor of a tide that runs. They came at the squad in full light in one run of seventy.
  show({}, (s) => {
    const road = s.campaign.part('road');
    s.empty();
    const { calm: off } = road;
    let state = null;
    let made = 0;
    const waits = (why) => ({ kind: 'spawn', type: 'runner', side: 'ahead', why });
    road.calm = () => {
      state = road.director.state;
      made = s.of('campaign:spawn').length;
      road.spawns.take([waits('tide'), waits('tide'), waits('stuck'), waits('test')]);
      return off();
    };
    s.at(60);
    s.until(() => s.phases('dark').length > 0);
    s.until(() => { s.empty(); return s.phases('light').length > 0; }, 40);          // (the squad shoots whoever comes)
    assert.equal(state, 'lull', 'the tide is over');
    assert.equal(s.snap().plays, true);
    s.run(8);
    assert.deepEqual(s.of('campaign:spawn').slice(made).map((e) => e.why), ['test'], '(and whoever is no part of it comes)');
    assert.equal(road.spawns.pending, 0);
  });
});

test('film part: one that stands is taken out sooner than one that hunts, by numbers of its own', () => {
  const B = FILM.behind;
  assert.deepEqual(B, { metres: 25, unseen: 0.5, lost: 2 });
  const left = (behind) => show({ size: 1 }, (s) => {
    s.at(200);
    s.empty();
    const p = placeAt(s.campaign.chapter, 200 - behind);
    const z = s.stander(p[0], p[1]);
    // (Nobody looks: the test of sight is asked by the road, and behind is behind.)
    s.campaign.part('road').spawns.seen = () => false;
    return s.until(() => !z.alive || !s.ctx.zombies.list.includes(z), 3);
  });
  assert.ok(left(B.metres - 2) === Infinity, 'near enough to be met again');
  const t = left(B.metres + 3);
  assert.ok(t >= B.unseen - 0.02 && t < B.unseen + 0.5, `${t} s`);
});

test('film part: the backs of the road stand there without a sound, and neither their eyes nor a shot twelve metres off wakes them while it plays', () => {
  show({}, (s) => {
    const made = [];
    s.ctx.events.on('zombie:spawn', (e) => { if (e.zombie.dormant) made.push(e); });
    s.at(60);
    s.run(1);
    assert.ok(made.length > 0 && made.every((e) => e.quiet === true), `${made.length}`);
    const { zombie } = made.find((e) => e.zombie.alive);
    const { sheet } = s.campaign.chapter.level.film;
    // Straight before its face, two and a half metres off: chapter 1's would have it by the throat.
    const d = Math.hypot(sheet.x - zombie.pos.x, sheet.z - zombie.pos.z);
    s.mates().forEach((b) => { b.held = true; });
    const stand = () => s.put(zombie.pos.x + ((sheet.x - zombie.pos.x) / d) * 2.5, zombie.pos.z + ((sheet.z - zombie.pos.z) / d) * 2.5);
    stand();
    s.run(4, stand);
    assert.equal(zombie.dormant, true);
    s.ctx.events.emit('weapon:fire', { id: 'pistol', muzzle: { x: zombie.pos.x + 10, y: 1.5, z: zombie.pos.z } });
    s.ctx.events.emit('campaign:squad:fire', { who: 'zhou', x: zombie.pos.x + 3, z: zombie.pos.z });
    s.run(0.2, stand);
    assert.equal(zombie.dormant, true);
    assert.equal(s.wakes().length, 0);
  });
});

// ---- those who watch ----------------------------------------------------------------------------------------

test('film part: the player\'s body wakes one that watches, near and long enough, and it alone; a companion\'s wakes nobody', () => {
  ground({}, (s) => {
    s.put(6, -340);          // (open ground, and nobody else on it)
    s.empty();
    s.mates().forEach((b, i) => { b.held = true; b.pos.set(12 + i, 0, -330); });
    s.step();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const far = s.stander(x, z - 1.1);
    const beside = s.stander(x + 1.4, z - 1.1);
    s.run(5);
    assert.deepEqual([far.dormant, beside.dormant], [true, true], '1.1 m away for five seconds');
    s.put(x, z - 0.2);
    const t = s.until(() => !far.dormant, 3);
    assert.ok(close(t, FILM.touch.hold, 0.04), `${t} s`);
    assert.equal(beside.dormant, true);
    assert.deepEqual([s.wakes().length, s.wakes('touch').length, s.phases('touch').length], [1, 1, 1]);
    // One who lies on the ground touches nobody.
    s.empty();             // (the one that is awake would push them apart)
    const low = s.stander(x - 4, z);
    const lie = () => { s.player.downed = true; s.put(low.pos.x, low.pos.z + 0.8); };
    lie();
    s.run(1.5, lie);
    s.player.downed = false;
    assert.equal(low.dormant, true);
    s.put(x, z - 0.2);
    // A companion leans on one for as long as they like.
    const third = s.stander(x - 8, z);
    s.mates()[0].pos.set(x - 8.6, 0, z);
    s.run(3, () => s.mates()[0].pos.set(x - 8.6, 0, z));
    assert.equal(third.dormant, true);
  });
});

test('film part: before it wakes its head comes round, the farther the nearer one stands', () => {
  ground({}, (s) => {
    s.put(6, -340);
    s.empty();
    s.mates().forEach((b, i) => { b.held = true; b.pos.set(12 + i, 0, -330); });
    s.step();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const one = s.stander(x + 2.5, z);
    const shares = [];
    const { look } = s.ctx.zombies;
    s.ctx.zombies.look = (who, px, pz, share) => { if (who === one) shares.push([share, px, pz]); return look(who, px, pz, share); };
    s.run(0.5);
    assert.equal(shares.length, 0, 'out of its reach nothing is asked of it');
    const at = (d) => { shares.length = 0; s.put(x + 2.5 - d, z); s.run(0.1); return shares.at(-1)[0]; };
    const [far, near] = [at(1.5), at(1.1)];
    assert.ok(far > 0 && near > far, `${far} ${near}`);
    shares.length = 0;
    s.put(x, z);
    s.run(0.1);
    assert.equal(shares.at(-1)[0], 0, 'and it looks back at the sheet when they have gone');
    s.ctx.zombies.look = look;
  });
});

test('film part: a shot turns the nearest three within eight metres, a string of them no more; a companion\'s none; a blast all within its reach; in the dark no shot turns anybody', () => {
  ground({}, (s) => {
    s.at(20);
    s.empty();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const near = [2, 3, 4, 5, 6].map((d) => s.stander(x, z - d));
    const out = s.stander(x, z - 8.5);
    s.step();
    s.events.emit('campaign:squad:fire', { id: 'zhou', x, z });
    s.step();
    assert.equal(s.wakes().length, 0);
    s.events.emit('weapon:fire', { muzzle: { x, y: 1.5, z } });
    assert.deepEqual(near.map((o) => o.dormant), [false, false, false, true, true]);
    s.events.emit('weapon:fire', { muzzle: { x, y: 1.5, z } });
    assert.equal(s.wakes('shot').length, 3, 'the same string of shots');
    assert.equal(s.phases('shot').length, 1);
    s.run(FILM.shot.together + 0.1);
    s.events.emit('explosion', { position: { x, y: 0, z: z - 4 } });
    assert.deepEqual([near.every((o) => !o.dormant), out.dormant], [true, false]);
    assert.equal(s.phases('shot')[1].blast, true);
  });
  show({}, (s) => {
    s.at(60);
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    const one = s.stander(s.player.pos.x + 20, s.player.pos.z);
    s.clear();
    s.events.emit('weapon:fire', { muzzle: { x: one.pos.x, y: 1.5, z: one.pos.z } });
    assert.equal(one.dormant, true);
    assert.equal(s.phases('shot').length, 0);
  });
});

test('film part: whom the player has woken while it played is counted, each once and with its reason; not by a companion, not in a dark, not after the end', () => {
  ground({}, (s) => {
    s.at(20);
    s.empty();
    s.mates().forEach((b, i) => { b.held = true; b.pos.set(-20 - i, 0, 20); });
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const told = () => s.phases('disturbed').map((e) => [e.n, e.why]);
    const hit = (one, amount, source) => s.ctx.zombies.damage(one, amount, { source });
    assert.equal(s.snap().disturbed, 0, 'a run from the beginning starts with none');
    assert.ok(Number.isInteger(s.snap().shades), 'how many stand in the lit greenhouses is a number also where none burns');
    // By touch.
    const first = s.stander(x, z - 0.8);
    s.until(() => !first.dormant, 3);
    assert.deepEqual(told(), [[1, 'touch']]);
    // It is held and stands again: whoever wakes it a second time has not disturbed a second one.
    assert.ok(s.ctx.zombies.hold(first, 0));
    s.film().seat(first);
    s.put(x, z + 20);
    s.step();
    s.events.emit('weapon:fire', { muzzle: { x: first.pos.x, y: 1.5, z: first.pos.z } });
    assert.equal(first.dormant, false);
    assert.equal(s.snap().disturbed, 1);
    s.empty();
    // By a shot near them, and by the hit of the same shot: three, whichever comes first.
    const near = [2, 3, 4, 5].map((d) => s.stander(x, z - d));
    s.run(FILM.shot.together + 0.1);
    hit(near[1], 1, 'bullet');
    s.events.emit('weapon:fire', { muzzle: { x, y: 1.5, z } });
    assert.deepEqual(told().slice(1), [[2, 'hurt'], [3, 'shot'], [4, 'shot'], [5, 'shot']], 'the one that is hit, and the three that hear it');
    s.empty();
    const awake = s.ctx.zombies.spawn('walker', x, z - 12, undefined, { rise: false });
    s.step();
    hit(awake, 1e6, 'bullet');
    assert.equal(s.snap().disturbed, 5, 'whoever hunts already is not disturbed by a shot');
    // One that falls where it stands was watching a moment ago.
    const shot = s.stander(x, z - 12);
    s.step();
    hit(shot, 1e6, 'bullet');
    assert.deepEqual(told().at(-1), [6, 'hurt']);
    // By a blast: whoever it is heard by and whoever it reaches, once.
    const blown = [s.stander(x, z - 12), s.stander(x, z - 14)];
    s.step();
    s.events.emit('explosion', { position: { x, y: 0, z: z - 13 }, source: 'grenade' });
    for (const one of blown) hit(one, 5, 'explosion');
    assert.deepEqual(told().slice(6), [[7, 'blast'], [8, 'blast']]);
    s.empty();
    // A companion's round is none of the player's.
    const theirs = s.stander(x, z - 12);
    s.step();
    hit(theirs, 1, 'squad');
    assert.deepEqual([theirs.dormant, s.snap().disturbed], [false, 8]);
    s.empty();
  });
  // In a dark, and when the film has ended, nobody is disturbed any more.
  show({}, (s) => {
    s.at(60);
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    const one = s.stander(s.player.pos.x + 1, s.player.pos.z);
    s.step();
    s.ctx.zombies.damage(one, 1, { source: 'bullet' });
    s.until(() => s.phases('light').length > 0, 40);
    assert.equal(s.snap().disturbed, 0);
    assert.equal(s.phases('disturbed').length, 0);
  });
});

/** Alone in the first dark of the road, with everybody of its tide gone; `hunter(x, z)` is one that comes at the player. */
function inDark(scene) {
  return show({ size: 1 }, (s) => {
    s.at(60);
    s.until(() => s.phases('dark').length > 0);
    s.campaign.part('road').calm();
    s.empty();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    s.stay = (dx = 0, dz = 0) => () => s.put(x + dx, z + dz);
    s.hunter = (dx, dz) => s.ctx.zombies.spawn('walker', x + dx, z + dz, undefined, { rise: false });
    s.light = (each) => { for (let i = 0; i < 40 * 60 && s.phases('light').length === 0; i++) { each(); s.step(); } assert.equal(s.phases('light').length, 1); };
    return scene(s);
  });
}

test('film part: whom the light holds at arm\'s length from the player has not been touched by them: it stands there and is not counted, until they have been away from it and come back', () => {
  inDark((s) => {
    const all = [s.hunter(0, -3), s.hunter(-3, 0)];
    const d = (o) => Math.hypot(o.pos.x - s.player.pos.x, o.pos.z - s.player.pos.z);
    s.light(s.stay());
    s.until(() => all.every((o) => o.dormant), 3);
    // They have come as near as they come; whoever stands there shifts by a hand's breadth at most.
    const shift = s.stay(-0.05, -0.05);
    shift();
    assert.ok(all.every((o) => d(o) <= FILM.touch.near), `within the touch: ${all.map(d)}`);
    s.run(6, shift);
    assert.deepEqual([all.map((o) => o.dormant), s.wakes('touch').length, s.snap().disturbed], [[true, true], 0, 0], 'who does not stir for six seconds has done nothing');
    // The head comes round all the same: so near one is too near.
    const near = all[0];
    assert.ok(Math.abs(near.stance.aside) > 0.3);
    // A step away, and back to it: that is the player's own touch.
    s.ctx.zombies.remove(all[1]);
    const back = [s.player.pos.x, s.player.pos.z];
    s.run(0.2, () => s.put(back[0] + 1.2, back[1]));          // (along the row: behind them is maize)
    assert.ok(d(near) > 1.4);
    assert.equal(near.dormant, true);
    const t = s.until(() => { s.put(...back); return !near.dormant; }, 3);
    assert.ok(close(t, FILM.touch.hold, 0.04), `${t} s`);
    assert.deepEqual(s.phases('disturbed').map((e) => [e.n, e.why]), [[1, 'touch']]);
  });
});

test('film part: one that the light holds beyond the touch and that is then pushed up to a player who stands still is not touched by them, until they stir', () => {
  inDark((s) => {
    const one = s.hunter(0, -3);
    const d = () => Math.hypot(one.pos.x - s.player.pos.x, one.pos.z - s.player.pos.z);
    s.light(s.stay());
    s.until(() => one.dormant, 3);
    const here = [s.player.pos.x, s.player.pos.z];
    const at = (far) => () => { s.put(...here); one.pos.x = here[0]; one.pos.z = here[1] - far; };
    s.run(0.5, at(FILM.touch.near + 0.4));
    s.run(4, at(FILM.touch.near - 0.1));
    assert.ok(d() < FILM.touch.near);
    assert.deepEqual([one.dormant, s.snap().disturbed], [true, 0], 'who does not stir has done nothing');
    // Half a metre to the side and back: it has been out of reach, and the player has moved.
    s.run(0.2, () => { at(FILM.touch.near + 0.4)(); s.put(here[0] + 0.5, here[1]); });
    assert.equal(one.dormant, true);
    s.until(() => { at(FILM.touch.near - 0.1)(); return !one.dormant; }, 3);
    assert.deepEqual(s.phases('disturbed').map((e) => [e.n, e.why]), [[1, 'touch']]);
  });
});

test('film part: whoever still shoots as the light comes up wakes them and has disturbed nobody; six tenths of a second after one was held it counts', () => {
  // `held`: s from the moment one is held to the round, at it or near it.
  const shoot = (wait, at) => inDark((s) => {
    const one = s.hunter(0, -5);
    s.run(1, s.stay());
    s.light(s.stay());
    s.until(() => one.dormant, 3);
    for (let i = 0; i < Math.round(wait * 60); i++) s.step();
    if (at) s.ctx.zombies.damage(one, 1, { source: 'bullet' });
    else s.events.emit('weapon:fire', { muzzle: { x: one.pos.x, y: 1.5, z: one.pos.z + 3 } });
    assert.equal(one.dormant, false, 'it wakes whenever it is');
    return s.snap().disturbed;
  });
  for (const at of [true, false]) {
    assert.deepEqual([shoot(0.1, at), shoot(0.55, at)], [0, 0], `${at}`);
    assert.deepEqual([shoot(0.7, at), shoot(3, at)], [1, 1], `${at}`);
  }
  // Who had turned in the dark and had not set out yet is turned back by the light: the same is true of them.
  inDark((s) => {
    const back = s.stander(s.player.pos.x, s.player.pos.z - 6);
    s.run(1, s.stay());
    assert.equal(s.snap().turned, 1);
    s.ctx.zombies.wake = () => {};
    s.film().core.step = ((step) => (dt, now) => step(dt, { ...now, ready: 0 }))(s.film().core.step);
    s.light(s.stay());
    s.run(0.2, s.stay());
    s.ctx.zombies.damage(back, 1, { source: 'bullet' });
    assert.equal(s.snap().disturbed, 0);
  });
});

test('film part: the count goes on from the number that was stored with the place; where that has none there is none, and nobody is told of it', () => {
  show({}, (s) => {
    const place = s.campaign.part('checkpoint');
    const from = (stored, beyond = true) => {
      Object.defineProperty(place, 'beyond', { configurable: true, get: () => beyond });
      Object.defineProperty(place, 'resume', { configurable: true, get: () => stored });
      s.film().ready(s.campaign.chapter);
      const one = s.stander(s.player.pos.x + 12, s.player.pos.z);
      s.step();
      s.clear();
      s.ctx.zombies.damage(one, 1e6, { source: 'bullet' });
      return [s.snap().disturbed, s.film().disturbed, s.phases('disturbed').map((e) => e.n)];
    };
    assert.deepEqual(from({ disturbed: 4 }), [5, 5, [5]]);
    assert.deepEqual(from({ disturbed: 0 }), [1, 1, [1]]);
    assert.deepEqual(from({}), [null, null, []], 'a place that an older version stored');
    assert.deepEqual(from({ disturbed: 7 }, false), [1, 1, [1]], 'from the beginning the way is a new one');
  });
});

test('film part: in a dark whoever is near turns, nobody sets out before the turn is done, the nearest first, and never more than two for each on their feet', () => {
  show({}, (s) => {
    s.at(60);
    s.empty();
    s.campaign.part('road').spawns.take = () => 0;          // nobody comes: those who stand are looked at
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const all = [];
    for (let i = 0; i < 14; i++) all.push(s.stander(-24 + i * 3.6, z - 9 - (i % 3) * 2));
    s.run(0.02);
    s.clear();
    const t0 = s.campaign.snapshot().time;
    let most = 0;
    let first = null;
    s.run(6, () => {
      const n = all.filter((o) => !o.dormant).length;
      if (n > 0 && first === null) first = s.campaign.snapshot().time - t0;
      most = Math.max(most, n);
      for (const o of all) if (!o.dormant) { o.health = 1e6; }
    });
    assert.ok(first >= FILM.turn.time - 0.03, `${first} s`);
    assert.equal(most, FILM.free.per * 4);
    assert.equal(s.snap().woke.dark, FILM.free.per * 4);
    // They have all turned by now: the next to set out is the nearest that is left.
    for (const o of all) if (!o.dormant) s.ctx.zombies.damage(o, 1e9, { source: 'test' });
    const next = () => Math.min(...all.filter((o) => o.alive && o.dormant).map((o) => Math.min(...s.ctx.survivors.map((b) => Math.hypot(o.pos.x - b.pos.x, o.pos.z - b.pos.z)))));
    const wait = next();
    s.clear();
    s.until(() => s.wakes('dark').length > 0, 2);
    const [w] = s.wakes('dark');
    assert.ok(close(Math.min(...s.ctx.survivors.map((b) => Math.hypot(w.x - b.pos.x, w.z - b.pos.z))), wait, 0.3), `${wait} m`);
  });
  // With two of the four on the ground it is four that may hunt. And where the squad has gone away from those who have
  // turned nobody sets out, and none of the dark's number is spent on it.
  const count = (step) => show({}, (s) => {
    s.at(60);
    s.empty();
    s.campaign.part('road').spawns.take = () => 0;
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    for (let i = 0; i < 12; i++) s.stander(-20 + i * 3.6, z - 9 - (i % 3) * 2);
    const t0 = s.campaign.snapshot().time;
    s.run(7.5, () => {
      step(s, s.campaign.snapshot().time - t0, x, z);
      for (const o of s.ctx.zombies.list) if (!o.dormant) o.health = 1e6;
    });
    return [hunting(s), s.snap().woke.dark];
  });
  assert.deepEqual(count((s) => { s.mates()[0].downed = s.mates()[1].downed = true; }), [FILM.free.per * 2, FILM.free.per * 2]);
  const away = (s, t, x, z) => {
    const gone = t > 0.6 && t < 3.6;
    s.put(x, gone ? z + 40 : z);
    s.mates().forEach((b, i) => { b.held = true; b.pos.set(x + i - 1, 0, gone ? z + 41 : z + 1); });
    if (gone) assert.equal(hunting(s), 0);
  };
  assert.deepEqual(count(away), [FILM.free.per, FILM.free.per], '(three of the four are held, and count for nobody)');
});

test('film part: one that comes near in the middle of a dark has its turn before it; one that is far from everybody neither turns nor comes; and light turns back whoever has turned', () => {
  show({}, (s) => {
    s.at(60);
    s.empty();
    s.campaign.part('road').spawns.take = () => 0;
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    s.run(2);
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    const off = s.stander(x, z - FILM.turn.road - 6);
    const lone = s.stander(x + 5, z - 8);
    const yaw = off.yaw;
    const t = s.until(() => !lone.dormant, 4);
    assert.ok(t >= FILM.turn.time - 0.03 && t < FILM.turn.time + 1.3, `${t} s`);
    assert.deepEqual([off.dormant, off.yaw], [true, yaw]);
    // Eight hunt already: the others have turned, and wait.
    const crowd = [];
    for (let i = 0; i < 12; i++) crowd.push(s.stander(-20 + i * 3.6, z - 9 - (i % 3) * 2));
    // They look where the squad goes meanwhile.
    s.run(2.5);
    for (const b of s.ctx.survivors) b.pos.x -= 9;
    s.run(1.7);
    const [px, pz] = [s.player.pos.x, s.player.pos.z];
    assert.ok(crowd.some((o) => o.dormant) && crowd.filter((o) => o.dormant).every((o) => offTo(o, px, pz) < 0.35), `${crowd.map((o) => offTo(o, px, pz).toFixed(2))}`);
    s.until(() => s.phases('light').length > 0, 14);
    const waited = crowd.filter((o) => o.dormant);
    assert.ok(waited.length > 0);
    s.run(0.1);
    const { sheet } = s.campaign.chapter.level.film;
    s.run(2.5);
    for (const o of waited) assert.ok(offTo(o, sheet.x, sheet.z) < 0.75 && o.stance.up > 0.95, 'its face is to the sheet again, its chin up');
    assert.equal(s.snap().turned, 0);
  });
});

// ---- the generator --------------------------------------------------------------------------------------------

test('film part: the generator: its yard makes it cough, the shutters do not move without it, the can, three seconds of the hand, and power', () => {
  show({}, (s) => {
    const { level } = s.campaign.chapter;
    s.put(2, -170);
    s.mates().forEach((b) => { b.held = true; b.pos.set(-6, 0, -166); });
    s.empty();
    s.step();
    assert.equal(s.film().refuses('shutterS'), 'campaign.use.c2.noPower', 'nor before it has died');
    s.put(2, -178);
    const t = s.until(() => s.phases('gen').length > 0, 20);
    assert.ok(t < 20);
    assert.equal(s.phases('tell').at(-1).kind, 'gen');
    assert.equal(s.film().goal().id, 'can');
    assert.equal(s.of('campaign:tide').at(-1).total, FILM.gen.n);
    s.until(() => s.phases('dark').some((e) => e.kind === 'gen'));
    for (const id of ['shutterS', 'shutterN']) assert.equal(s.film().refuses(id), 'campaign.use.c2.noPower');
    assert.equal(s.film().refuses('storeDoor'), null);
    const use = s.campaign.part('use');
    // The set without the can.
    const set = level.events.find((e) => e.id === 'gen');
    s.put(set.x, set.z + 0.6);
    s.st.use = true;
    s.run(1, s.empty);
    assert.equal(use.snapshot().blocked, 'campaign.use.c2.noCan');
    assert.equal(s.snap().hand, 0);
    s.st.use = false;
    // The can is taken in passing.
    s.put(level.film.can[0] + 1.4, level.film.can[1]);
    s.run(0.1, s.empty);
    assert.deepEqual([s.phases('can').length, s.phases('can')[0].by], [1, 'you']);
    assert.equal(s.film().goal().id, 'gen');
    // Three seconds of standing by it, held or not; what has been done stays done.
    s.put(set.x, set.z + 0.6);
    s.run(1.5, s.empty);
    const half = s.snap().hand;
    assert.ok(half > 0.35 && half < 0.6, `${half}`);
    s.put(set.x - 8, set.z);
    s.run(1, s.empty);
    assert.ok(close(s.snap().hand, half), 'who walks away finds it as they left it');
    s.put(set.x, set.z + 0.6);
    s.st.use = true;
    s.run(0.2, s.empty);
    assert.ok(use.snapshot().progress > half - 0.05, 'and the ring goes on from there');
    const left = s.until(() => s.phases('power').length > 0, 5);
    assert.ok(left < FILM.gen.time * 0.65, `${left} s`);
    s.st.use = false;
    assert.deepEqual([s.phases('power')[0].by, s.film().refuses('shutterS'), s.snap().gen], ['you', null, 'runs']);
    assert.equal(s.phases('light').at(-1).kind, 'gen');
  });
});

test('film part: nobody says "all in, pull the door" before the shutter has power, and then it is said once', () => {
  show({}, (s) => {
    const { level } = s.campaign.chapter;
    s.at(215);
    s.until(() => s.snap().gen === 'dead', 40);
    const said = () => s.of('campaign:squad:say').filter((e) => e.key === 'campaign.squad.line.inside').length;
    const room = level.zones.find((zone) => zone.id === 'station');
    const all = s.ctx.survivors;
    const inside = (seconds) => s.run(seconds, () => {
      s.empty();
      all.forEach((b, k) => { b.pos.set((room.minX + room.maxX) / 2 + (k - 1.5) * 1.2, 0, (room.minZ + room.maxZ) / 2); b.vel.set(0, 0, 0); });
    });
    inside(20);                                         // (what lies there is called first, a line every four seconds)
    assert.deepEqual([s.film().refuses('shutterS'), said()], ['campaign.use.c2.noPower', 0]);
    const [x, z] = LEVEL.film.can;
    s.put(x, z);
    s.run(1, s.empty);
    const set = level.events.find((e) => e.kind === 'gen');
    s.put(set.x, set.z + 0.6);
    s.until(() => { s.empty(); return s.phases('power').length > 0; }, 20);
    assert.equal(said(), 0);
    inside(8);
    assert.deepEqual([s.film().refuses('shutterS'), said()], [null, 1]);
  });
});

test('film part: who comes into the yard while the film has stopped finds the set dead: line and shutter say so at once, there is no second dark, and its tide comes when the road\'s is over', () => {
  for (const when of ['tell', 'dark']) {
    show({}, (s) => {
      const { level } = s.campaign.chapter;
      s.mates().forEach((b) => { b.held = true; b.pos.set(-6, 0, -166); });
      s.at(60);
      s.until(() => s.phases(when).length > 0);
      s.run(0.5, s.empty);
      assert.deepEqual([s.phases('gen').length, s.snap().gen], [0, 'off']);
      s.put(2, -178);
      s.run(0.1, s.empty);
      assert.deepEqual([s.phases('gen').length, s.snap().gen, s.snap().kind], [1, when === 'tell' ? 'dies' : 'dead', 'gen']);
      assert.deepEqual([s.film().goal().id, s.film().refuses('shutterS')], ['can', 'campaign.use.c2.noPower']);
      // Nothing begins again, however long it takes: a minute is the most, reckoned from the moment it went dark.
      s.run(FILM.road.darks[0].most + 6, s.empty);
      assert.deepEqual([s.snap().film, s.snap().gen], ['dark', 'dead'], 'and it does not come back by itself when the tide is over');
      assert.deepEqual([s.phases('tell').length, s.phases('dark').length], [1, 1]);
      assert.deepEqual(s.of('campaign:tide').map((e) => e.total), when === 'tell' ? [FILM.road.darks[0].n] : [FILM.road.darks[0].n, FILM.gen.n]);
      s.put(level.film.can[0] + 1.4, level.film.can[1]);
      s.run(0.1, s.empty);
      const set = level.events.find((e) => e.id === 'gen');
      s.put(set.x, set.z + 0.6);
      const t = s.until(() => s.phases('power').length > 0, 6);
      assert.ok(close(t, FILM.gen.time, 0.5), `${t} s`);
      assert.deepEqual([s.phases('light').map((e) => e.kind), s.film().refuses('shutterS')], [['gen'], null]);
    });
  }
});

test('film part: who does nothing at the generator: a companion fetches the can and starts it; alone it catches by itself after a minute', () => {
  show({}, (s) => {
    s.put(2, -178);
    s.mates().forEach((b, i) => b.pos.set(2 + i, 0, -176));
    s.empty();
    s.until(() => s.phases('dark').some((e) => e.kind === 'gen'), 20);
    let t = s.until(() => s.phases('can').length > 0, 70);
    assert.deepEqual(s.snap().carries, { what: 'can', who: s.phases('can')[0].who });
    t += s.until(() => s.phases('power').length > 0, 70);
    assert.equal(s.snap().carries, null, 'it is empty');
    assert.ok(t > FILM.gen.help && t < FILM.gen.most, `${t} s`);
    assert.deepEqual([s.phases('can')[0].by, s.phases('power')[0].by], ['mate', 'mate']);
    assert.ok(['zhou', 'hui', 'shitou'].includes(s.phases('power')[0].who));
    assert.deepEqual(s.phases('help').map((e) => e.what), ['can', 'set']);
    s.run(1);
    assert.equal(s.film().wanted(s.phases('power')[0].who), null, 'and is one of the four again');
  });
  // With the can in the player's hands nobody sets out for anything: it is theirs to bring, and after the minute it runs.
  show({}, (s) => {
    s.put(2, -178);
    s.mates().forEach((b, i) => b.pos.set(2 + i, 0, -176));
    s.empty();
    s.until(() => s.phases('dark').some((e) => e.kind === 'gen'), 20);
    const [x, z] = s.campaign.chapter.level.film.can;
    let t = s.until(() => { s.empty(); s.put(x + 1.4, z); return s.phases('can').length > 0; }, 5);
    const carries = { what: 'can', who: 'you' };
    t += s.until(() => {
      s.empty();
      if (s.phases('power').length > 0) return true;
      assert.deepEqual([s.snap().carries, s.snap().helper, s.phases('help').length], [carries, null, 0]);
      return false;
    }, 70);
    assert.ok(close(t, FILM.gen.most, 0.1), `${t} s`);
    assert.equal(s.phases('power')[0].by, 'itself');
  });
  show({ size: 1 }, (s) => {
    s.put(2, -178);
    s.until(() => s.phases('dark').some((e) => e.kind === 'gen'), 20);
    const t = s.until(() => s.phases('power').length > 0, 70);
    assert.ok(close(t, FILM.gen.most, 0.1), `${t} s`);
    assert.equal(s.phases('power')[0].by, 'itself');
  });
});

// ---- the ground ----------------------------------------------------------------------------------------------

test('film part: the audience is seated when somebody passes its metre: eighteen, without a sound, apart, and never more than twenty-four in all', () => {
  ground({}, (s) => {
    s.at(434);
    s.step();
    assert.equal(s.phases('seats').length, 0);
    s.at(438);
    const inView = [];
    const { spawns } = s.campaign.part('road');
    s.ctx.events.on('zombie:spawn', ({ zombie: z }) => { if (spawns.seen(z.pos.x, z.pos.z, s.campaign.part('road').survivors)) inView.push(z); });
    s.step();
    assert.deepEqual(s.phases('seats').map((e) => e.n), [FILM.seats.n]);
    assert.equal(s.snap().seats, FILM.seats.n);
    assert.deepEqual([s.snap().empty, inView.length], [0, 0]);
    const born = s.of('zombie:spawn');
    assert.ok(born.length === FILM.seats.n && born.every((e) => e.quiet === true && e.zombie.dormant), 'none of them is heard or seen to come');
    const all = s.ctx.zombies.list.filter((z) => z.alive);
    const { sheet } = s.campaign.chapter.level.film;
    assert.ok(all.every((z) => z.stance !== null && offTo(z, sheet.x, sheet.z) < 1.2), 'they look at the sheet, all of them');
    for (const a of all) for (const b of all) if (a !== b) assert.ok(Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > 0.85);
    s.run(1);
    s.at(434);
    s.run(0.5);
    s.at(439);
    s.run(0.5);
    assert.equal(s.phases('seats').length, 1, 'once');
  });
  // A place where somebody stands already is not given a second time.
  ground({}, (s) => {
    s.at(434);
    s.stander(...s.campaign.chapter.level.film.seats[3]);
    s.at(438);
    s.step();
    assert.equal(s.snap().seats, FILM.seats.n - 1);
  });
  // Whoever is where nobody sees them makes room for it, those who stand and those who were hunting when the light came;
  // whoever is looked at stays, and their places are filled when they are gone.
  ground({}, (s) => {
    s.at(434);
    const behind = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (i < 5 ? s.stander(-8 + i * 1.6, -300) : s.ctx.zombies.spawn('walker', -8 + (i - 5) * 1.6, -298, undefined, { rise: false })));
    const [x, z] = placeAt(s.campaign.chapter, 438);
    s.at(438);
    const seen = (px, pz) => s.campaign.part('road').spawns.seen(px, pz, s.ctx.survivors.map((b) => ({ x: b.pos.x, z: b.pos.z, alive: b.alive })));
    const beside = [];
    for (let i = 0; i < 400 && beside.length < 8; i++) {
      const [px, pz] = [x - 6 + (i % 20) * 0.6, z - 6 + Math.floor(i / 20) * 0.6];
      if (Math.hypot(px - x, pz - z) > 2.4 && seen(px, pz) && s.campaign.chapter.fields.metresAt(px, pz) !== null && beside.every((o) => Math.hypot(o.pos.x - px, o.pos.z - pz) > 1)) beside.push(s.stander(px, pz));
    }
    assert.deepEqual([beside.length, behind.filter((o) => seen(o.pos.x, o.pos.z)).length], [8, 0], `${x}, ${z}`);
    s.step();
    assert.deepEqual([beside.every((o) => o.alive && s.ctx.zombies.list.includes(o)), s.ctx.zombies.count, s.snap().seats], [true, FILM.seats.alive, FILM.seats.alive - 8]);
    assert.equal(s.snap().empty, FILM.seats.n - (FILM.seats.alive - 8));
    s.run(1);
    assert.equal(s.snap().seats, FILM.seats.alive - 8, 'no room: nobody more');
    for (const o of beside) s.ctx.zombies.damage(o, 1e9, { source: 'test' });
    s.run(0.6);
    assert.deepEqual([s.snap().seats, s.snap().empty], [FILM.seats.n, 0]);
  });
  // But no place that somebody can see is filled, however much room there is; and it is when they look away.
  ground({}, (s) => {
    s.at(434);
    const { spawns } = s.campaign.part('road');
    const inSight = s.campaign.chapter.level.film.seats.slice(0, 6);
    const { seen } = spawns;
    spawns.seen = (x, z, list) => inSight.some((o) => o[0] === x && o[1] === z) || seen(x, z, list);
    s.at(438);
    s.run(1);
    assert.deepEqual([s.snap().seats, s.snap().empty], [FILM.seats.n - 6, 6]);
    spawns.seen = seen;
    s.run(0.3);
    assert.deepEqual([s.snap().seats, s.snap().empty], [FILM.seats.n, 0]);
  });
  // Nobody is taken away who is within ten metres of a survivor, seen or not.
  for (const [metres, seats] of [[8, FILM.seats.alive - 8], [12, FILM.seats.n]]) {
    ground({ size: 1 }, (s) => {
      s.at(434);
      s.campaign.part('road').spawns.seen = () => false;
      const [x, z] = placeAt(s.campaign.chapter, 438);
      for (let i = 0; i < 8; i++) s.stander(x + metres * Math.sin(i * 0.12 - 0.42), z + metres * Math.cos(i * 0.12 - 0.42));
      s.at(438);
      s.run(0.4);
      assert.equal(s.snap().seats, seats, `eight of them ${metres} m away`);
    });
  }
});

/** On the ground at the line, the audience cleared away so that nobody stands in the way of what is looked at. */
function atTheLine(s) {
  s.at(438);
  s.step();
  s.empty();
  s.put(-4.5, -352.6);
  s.step();
}

/** The tin is taken and the hand is at the machine, until `done`. */
function putItOn(s, done) {
  const { tinAt } = s.snap();
  const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
  s.put(tinAt.x, tinAt.z);
  s.run(0.1);
  s.put(machine.x, machine.z + 0.7);
  s.st.use = true;
  s.until(done, 14);
  s.st.use = false;
}

test('film part: the last of the reel, the tin, and the hand of the player: the ring, the dark of one\'s own making, five numbers, light', () => {
  ground({}, (s) => {
    s.mates().forEach((b) => { b.held = true; });
    atTheLine(s);
    assert.equal(s.phases('line').length, 1);
    assert.equal(s.snap().state, 'tail');
    assert.equal(s.film().goal().id, 'tin');
    const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
    const use = s.campaign.part('use');
    // Without the tin the machine is not to be worked, and it plays on.
    s.put(machine.x, machine.z + 0.7);
    s.st.use = true;
    s.run(0.5);
    assert.deepEqual([use.snapshot().blocked, s.snap().film], ['campaign.use.c2.noTin', 'play']);
    s.st.use = false;
    const { tinAt, yard } = s.snap();
    assert.deepEqual([tinAt.x, tinAt.z], s.campaign.chapter.level.film.tins[yard]);
    assert.deepEqual([s.snap().carries, s.film().carries], [null, null], 'nobody has anything in their hands');
    s.put(tinAt.x, tinAt.z);
    s.run(0.1);
    assert.deepEqual(s.phases('tin').map((e) => e.by), ['you']);
    assert.deepEqual([s.snap().carries, s.film().carries], [{ what: 'reel', who: 'you' }, { what: 'reel', who: 'you' }]);
    assert.equal(s.film().goal().id, 'table');
    // Standing there does nothing while it plays: whoever puts it out means to.
    s.put(machine.x, machine.z + 0.7);
    s.run(2, s.empty);
    assert.equal(s.snap().film, 'play');
    s.st.use = true;
    s.run(0.1, s.empty);
    assert.deepEqual(s.phases('dark').map((e) => e.kind), ['own']);
    assert.equal(s.film().goal().id, 'change');
    // Now the hand may let go, and it goes on by itself where they stand.
    s.st.use = false;
    s.run(FILM.change.time * 0.5 - 0.1, s.empty);
    const half = s.snap().hand;
    assert.ok(close(half, 0.5, 0.05), `${half}`);
    // Whoever is driven off finds the reel as far on as they left it, and the ring shows as much.
    s.put(machine.x + 8, machine.z + 3);
    s.run(1, s.empty);
    assert.ok(close(s.snap().hand, half));
    // The goal says to stay only to whoever is there, and does not change its mind over a step at the edge.
    const says = (d) => { s.put(machine.x, machine.z + d); return s.film().goal().id; };
    assert.deepEqual([says(8), says(4.5), says(3), says(4.5), says(5.5), says(4.5)], ['table', 'table', 'change', 'change', 'table', 'table']);
    s.put(machine.x, machine.z + 0.7);
    s.st.use = true;
    s.run(0.1, s.empty);
    assert.ok(close(use.snapshot().progress, half, 0.06), `the ring at ${use.snapshot().progress}, the reel at ${half}`);
    const rest = (1 - s.snap().hand) * FILM.change.time;
    const t = s.until(() => s.phases('leader').length > 0, 6);
    assert.ok(rest < FILM.change.time * 0.55 && close(t, rest, 0.15), `${t} s of ${rest}`);
    s.st.use = false;
    const five = s.until(() => s.phases('reel').length > 0, 8);
    assert.ok(close(five, FILM.change.leader, 0.1), `${five} s`);
    assert.deepEqual(s.phases('leader').map((e) => e.n), [5, 4, 3, 2, 1]);
    assert.deepEqual([s.phases('reel')[0].by, s.phases('light').at(-1).kind, s.film().goal().id, s.snap().keeper], ['you', 'own', 'door', null]);
    assert.equal(s.snap().carries, null, 'it is in the machine');
  });
});

test('film part: nobody touches anything: it runs out, a companion brings the reel and puts it on; who carries it and falls leaves it where they lie', () => {
  ground({}, (s) => {
    s.empty();
    atTheLine(s);
    s.put(3, -354);
    const out = s.until(() => s.phases('dark').some((e) => e.kind === 'ran'), 70);
    assert.ok(close(out, FILM.tail.left, 0.2), `${out} s`);
    s.until(() => s.snap().carrier !== null, 40);
    const who = s.snap().carrier;
    assert.ok(who);
    assert.deepEqual([s.snap().carries, s.film().goal().id], [{ what: 'reel', who }, 'table'], 'the line sends nobody after a reel that somebody already has: the way is the one to the machine');
    assert.ok(s.film().goal().n > 8, 'and it says how far, not to stay');
    const b = s.mate(who);
    s.run(0.5, s.empty);
    b.downed = true;
    s.run(0.1, s.empty);
    assert.equal(s.snap().carrier, null);
    assert.deepEqual([s.snap().carries, s.film().goal().id], [null, 'tin'], 'and it is to be fetched again');
    assert.ok(Math.hypot(s.snap().tinAt.x - b.pos.x, s.snap().tinAt.z - b.pos.z) < 0.6, 'it lies by them');
    s.until(() => s.phases('reel').length > 0, 60);
    assert.equal(s.phases('reel').length, 1);
    assert.equal(s.phases('reel')[0].by, 'mate');
    assert.notEqual(s.phases('tin').at(-1).who, who, 'somebody else has brought it');
    assert.equal(s.snap().keeper, ['zhou', 'hui', 'shitou'].find((id) => !s.mate(id).downed), 'and the first of the three who stands minds the machine');
  });
});

test('film part: the last reel: it breaks at its metres, the keeper leaves the machine, then the end: silence, everybody turns, a line of light, a hand\'s breadth, open', () => {
  ground({}, (s) => {
    s.mates().forEach((b) => { b.held = true; });
    atTheLine(s);
    const { tinAt } = s.snap();
    const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
    s.put(tinAt.x, tinAt.z);
    s.run(0.1);
    s.put(machine.x, machine.z + 0.7);
    s.st.use = true;
    s.until(() => s.phases('reel').length > 0, 12);
    s.st.use = false;
    s.empty();
    const travel = [];
    const { world } = s.campaign.chapter;
    const { setDoorTravel } = world;
    world.setDoorTravel = (id, share) => { if (id === 'storeDoor') travel.push(share); return setDoorTravel(id, share); };
    const begun = (kind) => s.phases('dark').filter((e) => e.kind === kind).length;
    const { breaks } = s.snap();
    assert.ok(breaks.every((m, i) => Math.abs(m - [500, 524, 542][i]) <= FILM.last.jitter));
    s.at(breaks[0] - 1);
    s.run(4, s.empty);
    assert.equal(begun('break'), 0);
    s.at(breaks[0] + 0.5);
    s.until(() => begun('break') === 1, 6);
    assert.equal(s.film().goal().id, 'break');
    s.until(() => s.phases('splice').length === 1, 10);
    assert.equal(s.phases('keeper').length, 0);
    s.at(523);
    s.run(0.1, s.empty);
    assert.equal(s.phases('keeper').length, 1);
    s.put(DOOR[0], DOOR[1] + 0.4);
    s.until(() => s.phases('over').length === 1, 20);
    const t0 = s.campaign.snapshot().time;
    const T = FILM.over;
    const at = {};
    const seen = (name, done) => { if (at[name] === undefined && done()) at[name] = s.campaign.snapshot().time - t0; };
    assert.equal(s.film().goal().id, 'over');
    s.run(T.silence + T.door[2] + 0.5, () => {
      s.empty();
      seen('turn', () => s.phases('turn').length > 0);
      for (const share of ['line', 'hand', 'open']) seen(share, () => s.phases('door').some((e) => e.share === share));
    });
    assert.ok(close(at.turn, T.silence) && ['line', 'hand', 'open'].every((k, i) => close(at[k], T.silence + T.door[i])), JSON.stringify(at));
    assert.ok(travel.length > 10 && travel[0] > 0 && travel[0] < 0.03 && travel.every((v, i) => i === 0 || v >= travel[i - 1] || i === travel.length - 1), 'the leaf goes up and never down');
    assert.deepEqual([s.campaign.part('doors').snapshot().steps.storeDoor, s.film().goal().id], [1, 'in']);
    assert.deepEqual(s.of('campaign:door').filter((e) => e.id === 'storeDoor').map((e) => e.open), [true]);
  });
});

test('film part: whoever minds the machine and falls while the numbers count is stood in for; once the reel runs nobody is sent back, and it runs and is mended without anybody', () => {
  const begin = (s) => {
    atTheLine(s);
    s.mates().forEach((b, i) => b.pos.set(-7 + i, 0, -364.5));
    putItOn(s, () => { s.empty(); return s.phases('leader').some((e) => e.n === 4); });
  };
  const toTheBreak = (s, each = () => {}) => {
    s.until(() => { s.empty(); return s.phases('reel').length > 0; }, 8);
    s.put(...placeAt(s.campaign.chapter, s.snap().breaks[0] + 0.5));
    return s.until(() => { s.empty(); each(); return s.phases('splice').length > 0; }, 30);
  };
  ground({}, (s) => {
    begin(s);
    const minds = () => { s.step(); return s.snap().keeper; };
    assert.equal(minds(), 'zhou');
    s.mate('zhou').downed = true;
    assert.equal(minds(), 'hui');
    s.mate('hui').downed = true;
    assert.equal(minds(), 'shitou');
    s.mate('zhou').downed = false;
    assert.equal(minds(), 'shitou', 'who is up again does not take it back');
    for (const b of s.mates()) b.downed = true;
    assert.equal(minds(), null);
    const lie = () => { for (const b of s.mates()) b.downed = true; };
    assert.ok(s.until(() => { lie(); return s.phases('reel').length > 0; }, 8) < FILM.change.leader, 'the film waits for nobody');
    s.mates().forEach((b) => { b.downed = false; });
    s.step();
    assert.deepEqual([s.snap().keeper, s.film().wanted('zhou')], [null, null]);
    assert.ok(toTheBreak(s) < Infinity);
    assert.equal(s.phases('splice')[0].who, null, 'and it is mended without them');
  });
  ground({}, (s) => {
    begin(s);
    s.until(() => { s.empty(); return s.phases('reel').length > 0; }, 8);
    assert.ok(toTheBreak(s, () => { s.mate('zhou').downed = true; }) < Infinity);
    assert.deepEqual([s.snap().keeper, s.phases('splice')[0].who], ['zhou', null], 'who lies there mends nothing, and nobody is sent for them');
  });
  ground({}, (s) => {
    begin(s);
    assert.ok(toTheBreak(s) < Infinity);
    assert.equal(s.phases('splice')[0].who, 'zhou', 'who is at the machine');
    // (On foot, a metre a step: with somebody who is put somewhere the squad is put there too.)
    for (let m = s.snap().breaks[0] + 1; m < 524; m += 1) { s.put(...placeAt(s.campaign.chapter, m)); s.step(); s.empty(); }
    assert.deepEqual(s.phases('keeper').map((e) => e.who), ['zhou']);
  });
});

test('film part: to a player who does as they are told and runs for the storehouse the film breaks once, whoever minds the machine mends it, and only then do they come after them', () => {
  for (const size of [4, 1]) {
    ground({ size }, (s) => {
      atTheLine(s);
      s.mates().forEach((b, i) => b.pos.set(-7 + i, 0, -364.5));
      putItOn(s, () => { s.empty(); return s.phases('reel').length > 0; });
      s.st.use = false;
      const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
      const legs = ['gap', 'gapE', 'door'].map((id) => LEVEL.route.find((p) => p.id === id));
      const left = [];
      let k = 0;
      s.until(() => {
        s.empty();
        // Five metres a second along the way, and then they wait a little before the door.
        const { pos } = s.player;
        const d = Math.hypot(legs[k].x - pos.x, legs[k].z - pos.z);
        const go = k === 2 && d < 9 ? 0 : Math.min(1, (5 * STEP) / d);
        s.put(pos.x + (legs[k].x - pos.x) * go, pos.z + (legs[k].z - pos.z) * go);
        if (d < 0.5 && k < 2) k += 1;
        if (size > 1) left.push([s.snap().keeping, Math.hypot(s.mate('zhou').pos.x - machine.x, s.mate('zhou').pos.z - machine.z)]);
        return s.snap().state !== 'last';
      }, 45);
      const splices = s.phases('splice');
      if (size === 1) { assert.deepEqual([splices.length > 1, splices[0].who], [true, null], 'alone it breaks and catches by itself'); return; }
      assert.deepEqual([splices.length, splices[0].who, s.phases('keeper').map((e) => e.who)], [1, 'zhou', ['zhou']]);
      assert.ok(left.filter(([keeping]) => keeping).every(([, d]) => d < 3), 'they are at it until then');
      assert.ok(s.mate('zhou').pos.z < -372, `and after it they come: ${s.mate('zhou').pos.z}`);
      assert.equal(s.phases('dark').filter((e) => e.kind === 'break').length, 1);
    });
  }
});

/** From the ground's beginning to the door of the storehouse, with everybody at it and the film over. */
function atTheEnd(s) {
  s.mates().forEach((b) => { b.held = true; });
  throughTheStation(s);
  atTheLine(s);
  putItOn(s, () => { s.empty(); return s.phases('reel').length > 0; });
  s.put(DOOR[0], DOOR[1] + 0.4);
  s.mates().forEach((b, i) => { b.held = false; b.pos.set(DOOR[0] - 2 + i * 2, 0, DOOR[1] + 2); });
  s.until(() => { s.empty(); return s.phases('over').length > 0; }, 5);
}
/** With a hand on the chain inside, until the chapter is done. */
function pullItDown(s, each = () => {}) {
  s.put(-14.4, -386.3);
  s.st.use = true;
  const t = s.until(() => { s.empty(); each(); return s.ended.length > 0; }, 25);
  s.st.use = false;
  return t;
}

test('film part: the player on the ground when the film ends: the door goes up by the clock all the same, the companions lift them, and the chapter can be ended', () => {
  ground({}, (s) => {
    atTheEnd(s);
    s.ctx.debug.god = false;
    s.player.damage(1e9, null, {});
    s.ctx.debug.god = true;
    assert.equal(s.player.downed, true);
    const { door, silence } = FILM.over;
    const open = s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
    assert.ok(open <= silence + door[2] + 0.1, `${open} s`);
    assert.ok(s.until(() => { s.empty(); return !s.player.downed; }, 20) < Infinity, 'somebody lifts them');
    s.mates().forEach((b, i) => b.pos.set(-17 - i * 1.5, 0, -390));
    assert.ok(pullItDown(s) < Infinity);
    assert.deepEqual([s.ended.length, s.ended[0].done, s.ended[0].arrived], [1, true, ['you', 'zhou', 'hui', 'shitou']]);
  });
});

test('film part: everybody in the storehouse but one: on their feet they are waited for, and no longer than the door waits; on the ground they are left outside', () => {
  const { doorWait } = CONFIG.campaign.squad;
  ground({}, (s) => {
    atTheEnd(s);
    s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
    const [zhou, hui, shitou] = s.mates();
    hui.pos.set(-17, 0, -390);
    shitou.pos.set(-20, 0, -391);
    const placed = () => s.of('campaign:squad:placed').filter((e) => e.why === 'door').length;
    // 老周 does not come in.
    let shut = 0;
    const out = () => { if (placed() === 0) { zhou.pos.set(-13, 0, -381.5); zhou.vel.set(0, 0, 0); shut += s.ended.length; } };
    out();
    const t = pullItDown(s, out);
    assert.ok(t > doorWait && t < doorWait + 6 && shut === 0 && placed() === 1, `${t} s, ${placed()} put inside`);
    assert.deepEqual(s.ended[0].arrived, ['you', 'zhou', 'hui', 'shitou']);
  });
  ground({}, (s) => {
    atTheEnd(s);
    s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
    s.mates().forEach((b, i) => b.pos.set(-17 - i * 1.5, 0, -390));
    const hui = s.mate('hui');
    hui.pos.set(-6, 0, -378);
    hui.downed = true;
    const t = pullItDown(s);
    assert.ok(t < doorWait, `${t} s`);
    assert.deepEqual([s.ended[0].done, s.ended[0].arrived], [true, ['you', 'zhou', 'shitou']]);
  });
});

test('film part: the storehouse\'s chain keeps what was pulled when the hand lets go, its shutter hangs at head height as long and no lower, and a new try begins with nothing', () => {
  const T = CONFIG.campaign.rules.chainTime;
  ground({}, (s) => {
    atTheEnd(s);
    s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
    s.mates().forEach((b, i) => b.pos.set(-17 - i * 1.5, 0, -390));
    const { world } = s.campaign.chapter;
    const { setDoorTravel } = world;
    const seen = [0];
    world.setDoorTravel = (id, share) => { if (id === 'storeDoor') seen.push(share); return setDoorTravel(id, share); };
    const ring = () => { const u = s.campaign.snapshot().use; return u.id === 'storeDoor' ? u.progress : 0; };
    const pull = (seconds) => { s.put(-14.4, -386.3); s.st.use = true; s.run(seconds, s.empty); const at = ring(); s.st.use = false; return at; };
    const away = (seconds) => { s.put(-14.4, -391); s.run(seconds, s.empty); };
    const first = pull(T * 0.6);
    assert.ok(Math.abs(first - 0.6) < 0.02 && Math.abs(seen.at(-1) - first) < 0.02, `the ring ${first}, the shutter ${seen.at(-1)}`);
    away(3);
    assert.ok(ring() === 0 && s.ended.length === 0);
    assert.ok(Math.abs(seen.at(-1) - 1 / 3) < 1e-6, `it slips back to where they come in under it: ${seen.at(-1)}`);
    const second = pull(T * 0.2);
    assert.ok(Math.abs(second - 0.8) < 0.03 && Math.abs(seen.at(-1) - second) < 0.03, `and goes on from where it was: ${second}, ${seen.at(-1)}`);
    for (let i = 1; i < seen.length; i++) assert.ok(Math.abs(seen[i] - seen[i - 1]) <= 3 * STEP + 1e-6, 'it is never seen to jump');
    away(1);
    s.st.use = true;
    s.put(-14.4, -386.3);
    const t = s.until(() => { s.empty(); return s.ended.length > 0; }, 5);
    s.st.use = false;
    assert.ok(t < T * 0.2 + 0.1 && s.ended[0].done, `what is left of it takes ${t} s`);
    // A new try finds it untouched.
    s.start({ chapter: 'c2' });
    assert.equal(s.campaign.part('use') !== null && s.campaign.part('doors').snapshot().steps.storeDoor, 0);
    s.put(-14.4, -386.3);
    s.campaign.chapter.level.setDoor('storeDoor', 1);
    s.film().refuses = () => null;
    s.mates().forEach((b, i) => b.pos.set(-17 - i * 1.5, 0, -390));
    s.st.use = true;
    s.run(T * 0.3, s.empty);
    assert.ok(Math.abs(ring() - 0.3) < 0.03, `${ring()}`);
  });
});

test('film part: with the storehouse open and the player in it nobody who comes is theirs alone; outside, and as long as it is shut, the ones in their aim are', () => {
  ground({}, (s) => {
    const indoors = () => s.film().indoors;
    atTheEnd(s);
    assert.equal(indoors(), false);
    s.put(-16.5, -388);
    s.run(0.1);
    assert.equal(indoors(), false, 'it is still shut');
    s.put(DOOR[0], DOOR[1] + 0.4);
    s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
    s.run(0.1, s.empty);
    assert.equal(indoors(), false, 'the player is before it');
    s.put(-16.5, -388);
    s.run(0.1, s.empty);
    assert.equal(indoors(), true);
  });
});

test('film part: once the storehouse stands open two of the three hold its door, wherever on the ground the player is, and come to them when they are in', () => {
  const { left, right } = LEVEL.film.posts;
  for (const [x, z] of [[24.6, -370], [-21.4, -377.5], [4, -354]]) {
    ground({}, (s) => {
      const from = (id, [px, pz]) => Math.hypot(s.mate(id).pos.x - px, s.mate(id).pos.z - pz);
      const placed = () => s.of('campaign:squad:placed').length;
      atTheEnd(s);
      s.put(x, z);
      s.mates().forEach((b, i) => { b.pos.set(x + (i - 1) * 0.9, 0, z + 1.5); b.vel.set(0, 0, 0); });
      s.run(3, s.empty);
      assert.equal(s.film().posts, null, 'as long as it is shut nobody goes');
      for (const b of s.mates()) assert.ok(Math.hypot(b.pos.x - x, b.pos.z - z) < 6, `${b.id} is with the player`);
      s.until(() => { s.empty(); return s.phases('door').some((e) => e.share === 'open'); }, 15);
      const was = placed();
      s.run(16, s.empty);
      assert.ok(from('hui', left) < 1.6 && from('shitou', right) < 1.6, `${x}, ${z}: ${from('hui', left).toFixed(1)} and ${from('shitou', right).toFixed(1)} m from their places`);
      assert.ok(Math.hypot(s.mate('zhou').pos.x - x, s.mate('zhou').pos.z - z) < 6, 'the third stays with the player');
      assert.equal(placed(), was, 'nobody is put down at the player\'s side');
      s.put(-16.5, -388);
      s.run(5, s.empty);
      assert.equal(s.film().posts, null);
      for (const id of ['hui', 'shitou']) assert.ok(s.mate(id).pos.z < -384.5, `${id} is in, with the player`);
    });
  }
});

test('the level: the two places at the storehouse\'s door are on open ground, and one that is not is told', () => {
  const told = (posts) => lintLevel({ ...LEVEL, forms: undefined, film: { ...LEVEL.film, posts } }).errors.filter((e) => e.includes('post of the film'));
  assert.deepEqual(told(LEVEL.film.posts), []);
  assert.equal(told({ ...LEVEL.film.posts, right: [-12.9, -384.7] }).length, 1, 'in the wall beside the door');
});

test('film part: to stand still in the east of the ground when the film is over is no way to its end', () => {
  // The crowd as it is, and a player who fires nothing. With all three round them it was shot before it came near.
  let hurt = 0;
  const random = Math.random;
  try {
    for (const seed of [1, 2, 3]) {
      Math.random = mulberry32(seed + 3000);            // the horde draws from here; seeded so that a run repeats
      ground({ seed, guns: true }, (s) => {
        s.mates().forEach((b) => { b.held = true; });
        throughTheStation(s);
        atTheLine(s);
        putItOn(s, () => s.phases('reel').length > 0);
        s.put(DOOR[0], DOOR[1] + 0.4);
        s.until(() => s.phases('over').length > 0, 5);
        const [x, z] = [24.6, -370];
        s.put(x, z);
        s.mates().forEach((b, i) => { b.held = false; b.pos.set(x + (i - 1) * 0.9, 0, z + 1.5); b.vel.set(0, 0, 0); });
        s.ctx.debug.god = false;
        s.until(() => s.player.downed || s.player.health < 60, 45);
        if (s.player.downed || s.player.health < 60) hurt += 1;
      });
    }
  } finally { Math.random = random; }
  assert.equal(hurt, 3, `${hurt} of 3`);
});

test('film part: whoever minds the machine lifts who lies by it; and nothing keeps the last one on their feet from the player on the ground', () => {
  const begin = (s, phase) => {
    atTheLine(s);
    s.mates().forEach((b, i) => b.pos.set(-7 + i, 0, -364.5));
    putItOn(s, () => { s.empty(); return s.phases(phase).length > 0; });
    s.st.use = false;
    s.ctx.debug.god = false;
  };
  const fell = (b) => b.damage(5000, b.pos, 'acid');
  // 老周 falls at the machine while the numbers count: 阿慧 minds it now and lifts them, also when the player goes on
  // at once and is farther off than anybody else would turn back from.
  for (const goesOn of [false, true]) ground({}, (s) => {
    begin(s, 'leader');
    const zhou = s.mate('zhou');
    s.step();
    zhou.pos.set(-10, 0, -365);                        // (out of the player's reach, who lifts by standing still)
    fell(zhou);
    s.step();
    assert.deepEqual([zhou.downed, s.snap().keeper, s.film().minds('hui', zhou), s.film().minds('shitou', zhou)], [true, 'hui', true, false]);
    if (goesOn) {
      for (let m = 484; m <= 530; m += 1) {
        s.put(...placeAt(s.campaign.chapter, m));
        for (const id of ['hui', 'shitou']) s.mate(id).pos.set(s.player.pos.x + 0.8, 0, s.player.pos.z);
        s.step();
        s.empty();
      }
      assert.ok(s.campaign.snapshot().metres > 525 && zhou.downed, 'over 40 m of the way');
    }
    assert.ok(s.until(() => { s.empty(); return !zhou.downed; }, 20) < Infinity, goesOn ? 'the player has gone on' : 'the player is there');
    assert.equal(s.of('campaign:squad:lift').find((e) => e.phase === 'done').by, 'hui');
    s.step();
    if (!goesOn) assert.ok(s.film().wanted('hui') !== null, 'and goes on with it');
  });
  // Whoever falls somewhere else is the others' or the player's to lift: the machine is not left for them.
  ground({}, (s) => {
    begin(s, 'reel');
    const [zhou, hui, shitou] = s.mates();
    s.run(0.5, s.empty);
    for (let m = 484; m < 512; m += 1) { s.put(...placeAt(s.campaign.chapter, m)); s.step(); s.empty(); }
    for (const [b, dx] of [[hui, 1.5], [shitou, 3]]) { b.pos.set(s.player.pos.x + dx, 0, s.player.pos.z); fell(b); }
    s.step();
    const at = { x: zhou.pos.x, z: zhou.pos.z };
    assert.deepEqual([hui.downed, shitou.downed, s.snap().keeper, s.film().minds('zhou', hui)], [true, true, 'zhou', false]);
    s.until(() => { s.empty(); assert.equal(s.film().minds('zhou', { pos: at }), s.snap().state === 'last'); return s.snap().state !== 'last' || Math.hypot(zhou.pos.x - at.x, zhou.pos.z - at.z) > 3; }, 8);
    assert.deepEqual(s.of('campaign:squad:lift').filter((e) => e.by === 'zhou'), []);
    assert.ok(Math.hypot(zhou.pos.x - at.x, zhou.pos.z - at.z) < 3 && s.snap().state === 'last', 'they stay at it');
    // After the end nobody goes back to it.
    s.until(() => { s.empty(); return s.snap().state === 'over'; }, 90);
    assert.equal(s.film().minds('zhou', { pos: at }), false);
  });
  // The player lies in the corridor, and only who minds the machine stands: the film would be kept going for a minute.
  ground({}, (s) => {
    begin(s, 'reel');
    const zhou = s.mate('zhou');
    s.run(0.5, s.empty);
    for (const b of s.mates()) if (b !== zhou) { b.damage(5000, b.pos, 'acid'); b.pos.set(-12, 0, -388); }
    for (let m = 484; m < 500; m += 1) { s.put(...placeAt(s.campaign.chapter, m)); s.step(); s.empty(); }
    assert.ok(s.film().wanted('zhou') !== null);
    fell(s.player);
    s.step();
    assert.deepEqual([s.player.downed, s.snap().keeper, s.film().wanted('zhou')], [true, 'zhou', null]);
    assert.ok(s.until(() => { s.empty(); return !s.player.downed; }, 25) < Infinity, 'and they are lifted');
  });
});

test('film part: after the end new ones come by the clock, and as many hunt at once as the count of those on their feet allows', () => {
  ground({}, (s) => {
    s.mates().forEach((b) => { b.held = true; });
    atTheLine(s);
    const { tinAt } = s.snap();
    const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
    s.put(tinAt.x, tinAt.z);
    s.run(0.1);
    s.put(machine.x, machine.z + 0.7);
    s.st.use = true;
    s.until(() => s.phases('reel').length > 0, 12);
    s.st.use = false;
    s.empty();
    s.mates().forEach((b) => { b.held = false; });
    s.put(DOOR[0], DOOR[1] + 0.4);
    s.until(() => s.phases('over').length === 1, 30);
    s.empty();
    const [x, z] = [s.player.pos.x, s.player.pos.z];
    for (let i = 0; i < 17; i++) s.stander(x - 3 + (i % 10) * 3, z + 12 + Math.floor(i / 10) * 3);
    // From its end on nobody is disturbed any more, not in the silence before they turn either.
    const { disturbed } = s.snap();
    s.step();
    s.ctx.zombies.damage(s.ctx.zombies.list.find((o) => o.dormant), 1e6, { source: 'bullet' });
    assert.equal(s.snap().disturbed, disturbed);
    let most = 0;
    let early = 0;
    const { spawns } = s.campaign.part('road');
    const orders = [];
    const { take } = spawns;
    spawns.take = (list) => { orders.push(...list); return take(list); };
    const t0 = s.campaign.snapshot().time;
    s.run(8, () => { for (const o of s.ctx.zombies.list) if (!o.dormant) o.health = 1e6; const n = hunting(s); most = Math.max(most, n); if (s.campaign.snapshot().time - t0 < FILM.over.silence + FILM.turn.time - 0.03) early = Math.max(early, s.wakes('over').length); });
    assert.equal(early, 0, 'nobody before the silence and the turn');
    const more = orders.filter((o) => o.why === 'more');
    assert.ok(more.length === FILM.over.n[3] && more.every((o) => o.kind === 'spawn' && (o.side === 'entry' || o.side === 'behind')), `${more.length} new ones`);
    assert.ok(most <= FILM.over.per * 4 + FILM.over.n[3] && most >= FILM.over.per * 4 - 1, `${most}`);
  });
  // Before the storehouse there may be no place for them that nobody sees. When there is one again they come one by one.
  ground({}, (s) => {
    atTheEnd(s);
    const { spawns } = s.campaign.part('road');
    const { update } = spawns;
    const came = () => s.of('campaign:spawn').filter((e) => e.why === 'more');
    spawns.update = () => [];
    s.run(12, s.empty);
    assert.deepEqual([came().length, spawns.pending], [0, FILM.over.total[3]], 'all of them wait');
    spawns.update = update;
    s.put(-17, -390);
    s.mates().forEach((b, i) => b.pos.set(-18.5 + i * 1.5, 0, -389));
    const at = [];
    s.run(12, () => { s.empty(); while (at.length < came().length) at.push(s.campaign.snapshot().time); });
    const gaps = at.slice(1).map((t, i) => t - at[i]);
    assert.ok(at.length === FILM.over.total[3] && Math.min(...gaps) > 0.58 && gaps.filter((g) => g < 0.65).length >= 4, at.map((t) => t.toFixed(2)).join(' '));
  });
});

test('film part: light again: one held in an opening of the maize steps aside in its turn; one that comes late goes in first', () => {
  show({ size: 1 }, (s) => {
    const rows = s.campaign.chapter.level.solids.filter((o) => o.look === 'crop').map((o) => o.r);
    s.at(60);
    const row = rows.find((o) => o[3] < s.player.pos.z - 6 && o[3] > s.player.pos.z - 18);
    const z = (row[1] + row[3]) / 2;
    let gap = null;
    for (let x = -28; x < 28 && !gap; x += 0.25) if (!rows.some((o) => x > o[0] && x < o[2] && z > o[1] && z < o[3])) gap = openingAt(rows, x, z);
    assert.ok(gap);
    const mid = (gap.from + gap.to) / 2;
    s.campaign.part('road').spawns.take = () => 0;
    s.until(() => s.phases('dark').length > 0);
    s.empty();
    // (One that gets nowhere is taken out of the road after a while: every second it is a new one.)
    let one = null;
    let steps = 0;
    s.until(() => {
      if (s.phases('light').length > 0) return true;
      if (steps++ % 60 === 0) { if (one) s.ctx.zombies.remove(one); one = s.ctx.zombies.spawn('walker', mid + 0.1, z, undefined, { rise: false }); }
      one.pos.set(mid + 0.1, 0, z);
      return false;
    }, 25);
    s.run(3);
    assert.ok(one.alive && one.dormant && Math.abs(one.pos.z - z) < 0.1);
    assert.ok(one.pos.x - mid > 0.1 + FILM.held.aside - 0.1, `${one.pos.x} of ${mid}`);
  });
  ground({ size: 1 }, (s) => {          // (companions would shoot the one that comes, held or not)
    s.mates().forEach((b) => { b.held = true; });
    atTheLine(s);
    const { floor } = s.campaign.chapter.level.film;
    const depths = [];
    for (let i = 0; i < 8; i++) {
      const one = s.ctx.zombies.spawn('runner', -26, -365.5, undefined, { rise: false });
      s.film().came(one, 'late');
      s.until(() => one.dormant, 12);
      assert.equal(one.dormant, true, `the ${i + 1}th: ${one.state} at ${one.pos.x.toFixed(1)}, ${one.pos.z.toFixed(1)}, ${s.snap().film}`);
      depths.push(depthInto(floor, one.pos.x, one.pos.z));
      s.ctx.zombies.damage(one, 1e9, { source: 'test' });
    }
    assert.ok(depths.every((d) => d >= 0) && Math.max(...depths) > 2.5, `not in the opening they came by: ${depths.map((d) => d.toFixed(1))}`);
    // Those who are still outside when the light comes go in first as well.
    putItOn(s, () => s.phases('leader').some((e) => e.n === 1));
    s.empty();
    s.run(0.7);
    const five = [-26, -25.2, -26.8, -25.6, -26.4].map((x, i) => s.ctx.zombies.spawn('walker', x, -365.5 + i * 0.4, undefined, { rise: false }));
    for (const one of five) s.film().came(one, 'late');
    s.until(() => s.phases('reel').length > 0, 3);
    assert.ok(five.every((one) => one.alive && depthInto(floor, one.pos.x, one.pos.z) < 0), 'none is in when the light comes');
    s.run(1);
    s.until(() => five.every((one) => one.dormant), 20);
    assert.ok(five.every((one) => one.dormant && depthInto(floor, one.pos.x, one.pos.z) >= 0), `${five.map((one) => one.pos.x.toFixed(1))}`);
    // And the clock asks the road for as many as it says, by the yards.
    s.empty();
    s.run(8);
    const called = s.of('campaign:spawn').filter((e) => e.why === 'late').length;
    assert.ok(called > 1 && called <= FILM.late.solo, `${called}`);
  });
});

test('the level: from the machine, from its corner in the west and from the seats there is a way to whoever pulls the storehouse\'s chain', () => {
  const level = compileLevel(LEVEL);
  level.setDoor('storeDoor', level.doors.storeDoor.steps);
  const fields = createFields(level);
  fields.place([{ pos: { x: -14.4, z: -386.3 } }]);
  assert.equal(fields.bySurvivor[0].reach, LEVEL.reach);
  const metres = ([x, z]) => fields.bySurvivor[0].distanceTo(x, z);
  // (In the corner itself lies a heap of maize: the place is the one before it.)
  for (const at of [LEVEL.mind, [-21.6, -367.8]]) assert.ok(metres(at) > CONFIG.campaign.fields.reach && metres(at) < LEVEL.reach, `${at}: ${metres(at)}`);
  // (One seat of the eighteen lies a few metres beyond: whoever comes from there is within it soon.)
  assert.ok(LEVEL.film.seats.filter((at) => Number.isFinite(metres(at))).length >= 17);
  // (Chapter 1 keeps the shared number: test/campaign-world.test.js.)
  for (const reach of [0, -1, '95', NaN]) assert.throws(() => compileLevel({ ...LEVEL, reach }), /reach/);
});

test('the level: whoever walks the way takes ammunition in the station and before the threshing ground, and finds the rifle; on the ground lies none', () => {
  const nav = createLevelNav(compileLevel(LEVEL, { doors: 'open' }));
  const walk = (from, to) => {
    nav.updateTarget(...to);
    const way = traceWalk({ start: { x: from[0], z: from[1] }, route: [{ x: to[0], z: to[1] }] }, nav);
    assert.ok(way.arrived);
    return way.points;
  };
  const end = LEVEL.route[LEVEL.route.length - 1];
  const whole = walk([LEVEL.start.x, LEVEL.start.z], [end.x, end.z]);
  /** The things of `spots` that somebody on that walk takes without a step aside. */
  const taken = (points, spots) => spots.filter((s) => points.some(([x, z]) => Math.hypot(x - s.at[0], z - s.at[1]) <= CONFIG.campaign.rules.takeRadius - 0.4));
  const boxes = LEVEL.spots.item.filter((s) => s.kind === 'ammo');
  assert.ok(boxes.every((s) => s.tier === 'sure'));
  const zoneOf = ({ at: [x, z] }) => LEVEL.zones.find(({ r }) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]).id;
  assert.deepEqual(taken(whole, boxes).map(zoneOf), ['station', 'village']);
  assert.deepEqual(taken(whole, LEVEL.spots.weapon).map((s) => s.pick), [['rifle']]);
  // What lies in the village lies beyond the place a try is begun from again: whoever comes back has it before them.
  const { at } = LEVEL.checkpoints.find((c) => c.id === 'village');
  const metres = (x, z) => whole.findIndex((p) => Math.hypot(p[0] - x, p[1] - z) < 1.2);
  const [box] = taken(whole, boxes).filter((s) => zoneOf(s) === 'village');
  assert.ok(metres(...box.at) > metres(...at), `${metres(...box.at)} ${metres(...at)}`);
  assert.deepEqual(boxes.filter((s) => zoneOf(s) === 'ground'), []);
});

test('the level: from the last three legs of the dyke the sheet is seen, over the walls and between the roofs', () => {
  const sheet = LEVEL.solids.find((q) => q.look === 'sheet');
  // As it is drawn: a yard with no look of its own has houses in it when it is 9 m deep (src/campaign/dress.js), a farm when it is 7.5 m deep (src/campaign/village.js).
  const drawn = LEVEL.solids.filter((q) => q !== sheet).map((q) => {
    const [x0, z0, x1, z1] = q.r;
    const deep = Math.min(x1 - x0, z1 - z0);
    return { r: q.r, h: q.look === 'farm' && deep >= 7.5 ? q.h + 3.7 : q.kind === 'out' && !q.look && deep >= 9 ? q.h + 6.4 : q.h };
  });
  const meets = (e, x, y, z) => drawn.some(({ r, h }) => {
    let from = 0;
    let to = 1;
    for (const [p, d, lo, hi] of [[e.x, x - e.x, r[0], r[2]], [e.z, z - e.z, r[1], r[3]], [1.66, y - 1.66, -1, h]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
      from = Math.max(from, Math.min((lo - p) / d, (hi - p) / d));
      to = Math.min(to, Math.max((lo - p) / d, (hi - p) / d));
    }
    return from <= to;
  });
  /** The share of the picture that is free to an eye there. */
  const free = (e) => {
    let n = 0;
    for (let i = 0; i < 13; i++) for (let j = 0; j < 7; j++) if (!meets(e, sheet.r[0] + 0.4 + i * 1.06, 1.4 + j, sheet.r[3] + 0.3)) n += 1;
    return n / (13 * 7);
  };
  const best = (x, z0, z1) => Math.max(...Array.from({ length: 12 }, (_, i) => free({ x, z: z0 + ((z1 - z0) * i) / 11 })));
  const legs = [best(5, -259, -276), best(-11, -282, -299), best(5, -305, -323)];
  assert.ok(legs.every((n) => n > 0.4), legs.map((n) => n.toFixed(2)).join(' '));
});

test('film part: a bot that bends round those who stand does not walk in a ring among them for ever', () => {
  const player = { pos: { x: 0, z: 0 } };
  const backs = [[0, -1.6], [1.2, -1.4], [-1.2, -1.4]].map(([x, z]) => ({ alive: true, dormant: true, pos: { x, z } }));
  const ctx = { player, zombies: { list: backs }, campaign: { part: () => ({ on: true, core: { state: 'road', plays: true } }) } };
  /** When it first goes straight ahead, s, where `move` takes it; and how long. */
  const straightAt = (move) => {
    const { wayRound } = createWayRound(ctx);
    let from = Infinity;
    let left = Infinity;
    for (let i = 1; i <= 20 * 60; i++) {
      const t = i / 60;
      [player.pos.x, player.pos.z] = move(t);
      for (const [k, b] of backs.entries()) { b.pos.x = player.pos.x + (k - 1) * 1.2; b.pos.z = player.pos.z - 1.5; }
      const out = wayRound(0, -1, 1 / 60);
      const straight = out.x === 0 && out.z === -1 && !out.slow;
      if (straight && from === Infinity) from = t;
      if (!straight && from < Infinity && left === Infinity) left = t - from;
    }
    return [from, left];
  };
  const [still, long] = straightAt(() => [0, 0]);
  assert.ok(still > 3 && still < 3.2 && close(long, 2, 0.05), `it stands: ${still}, ${long}`);
  const [ring] = straightAt((t) => [50 + 1.2 * Math.sin(2 * t), 1.2 * Math.cos(2 * t)]);
  assert.ok(ring > 8 && ring < 9.5, `in a ring of 2.4 m: ${ring}`);
  assert.equal(straightAt((t) => [0, -1.1 * t])[0], Infinity, 'who gets on goes round them all the way');
});

// ---- tries and pauses ------------------------------------------------------------------------------------------

test('film part: a try from a checkpoint has the darks, the yard and the breaks of the one before it; another run has its own; a pause changes nothing', () => {
  const lot = (s) => { const f = s.snap(); return [f.darks.map((d) => d.at), f.yard, f.breaks]; };
  const first = show({ seed: 5, guns: true }, (s) => {
    const a = lot(s);
    s.events.emit('campaign:end', {});
    const was = JSON.stringify(s.snap());
    for (let i = 0; i < 30; i++) s.film().step(0);
    assert.equal(JSON.stringify(s.snap()), was, 'no second passes while the game stands still');
    s.at(60);
    s.run(4);
    s.film().ready(s.campaign.chapter);
    assert.deepEqual(lot(s), a);
    return a;
  });
  const others = [6, 7, 8].map((seed) => show({ seed }, lot));
  assert.ok(others.some((o) => JSON.stringify(o) !== JSON.stringify(first)));
});

test('film part: left in the middle of a dark it puts the sky back and is as if it had never been', () => {
  show({}, (s) => {
    // The air is the arena's and is lent (src/world.js): the light from the sky and the moon, its horizon, the fog, the eye.
    const { shared } = s.ctx.arena.world;
    const { moon } = shared;
    moon.intensity = 1.9;
    s.ctx.renderer.toneMappingExposure = 1.25;
    const hemi = new THREE.HemisphereLight(0x8899aa, 0x222222, 0.7);
    const horizon = new THREE.Color(0x334455);
    Object.assign(shared, { hemi, sky: { uHorizon: { value: horizon } } });
    s.ctx.scene.fog = new THREE.FogExp2(0x334455, 0.02);
    s.games.enter('wave');
    s.start({ chapter: 'c2' });
    s.at(60);
    s.until(() => s.phases('dark').length > 0);
    s.run(1);
    assert.deepEqual([hemi.intensity, moon.intensity], [AIR.road.dark.sky, AIR.road.dark.moon]);
    assert.ok(horizon.getHex() !== 0x334455 && s.ctx.scene.fog.color.getHex() !== 0x334455);
    s.games.enter('wave');
    assert.deepEqual([hemi.intensity, moon.intensity, s.ctx.renderer.toneMappingExposure, horizon.getHex(), s.ctx.scene.fog.color.getHex()], [0.7, 1.9, 1.25, 0x334455, 0x334455]);
    assert.deepEqual([s.film().on, s.film().snapshot(), s.film().goal()], [false, null, null]);
    s.start({ chapter: 'c2' });
    assert.deepEqual([s.snap().film, s.snap().state, s.snap().next], ['play', 'road', 0]);
  });
});

/** As on every way that leads here: the station's south shutter is pulled down from inside, and the north one goes up. */
function throughTheStation(s) {
  const steps = () => ({ ...s.campaign.part('doors').snapshot().steps });
  assert.deepEqual(steps(), { shutterS: 1, shutterN: 0, storeDoor: 0 }, 'the storehouse is shut from the start');
  s.mates().forEach((b, i) => b.pos.set(-1 + i * 1.5, 0, -193));
  const pull = (x, z, done) => { s.put(x, z); s.st.use = true; s.until(done, 8); s.st.use = false; };
  pull(-2.5, -187.9, () => steps().shutterS === 0);
  assert.equal(steps().shutterS, 0);
  pull(2.5, -200.6, () => steps().shutterN === 1);
  assert.equal(steps().shutterN, 1);
}

test('film part: whoever is at work for the film is not called to the player: neither because a shutter is down between them nor because the way is long', () => {
  ground({}, (s) => {
    const [a, b] = s.mates();
    s.mates().forEach((m, i) => m.pos.set(-1 + i * 1.5, 0, -193));
    s.put(-2.5, -187.9);
    s.st.use = true;
    s.until(() => s.campaign.part('doors').snapshot().steps.shutterS === 0, 8);
    s.st.use = false;
    s.put(0, -193);
    s.step();              // (the squad is put where the player is put; the two go out after that)
    const film = s.film();
    film.wanted = (id) => (id === a.id ? { x: 4, z: -178, run: false } : null);
    a.pos.set(4, 0, -178);
    b.pos.set(8, 0, -178);
    s.clear();
    s.run(12, s.empty);
    const placed = s.of('campaign:squad:placed').map((e) => e.who);
    assert.ok(placed.includes(b.id) && !placed.includes(a.id), `${placed}`);
    assert.ok(a.pos.z > -186.5 && b.pos.z < -186.5, `${a.pos.z} ${b.pos.z}`);
  });
  show({}, (s) => {
    const [a, b] = s.mates();
    s.at(75);              // (among the maize, where there are places nobody sees)
    s.step();
    s.empty();
    const [x, z] = placeAt(s.campaign.chapter, 25);
    s.film().wanted = (id) => (id === a.id ? { x, z, run: false } : null);
    a.pos.set(x, 0, z);
    b.pos.set(x + 1.2, 0, z);
    s.clear();
    s.run(4, s.empty);
    const placed = s.of('campaign:squad:placed').map((e) => e.who);
    assert.ok(placed.includes(b.id) && !placed.includes(a.id), `${placed}`);
  });
});

test('film part: the objective line says at each point what is to be done, and its mark is on the thing', () => {
  ground({}, (s) => {
    const ids = [];
    const note = () => { const g = s.campaign.snapshot().guide; if (g && ids.at(-1) !== g.id) ids.push(g.id); return g; };
    const { film } = s.campaign.chapter.level;
    s.mates().forEach((b) => { b.held = true; });
    throughTheStation(s);
    atTheLine(s);
    s.run(0.2);
    const g = note();
    assert.equal(g.key, 'campaign.goal.c2.tin');
    assert.deepEqual([g.target.x, g.target.z], film.tins[s.snap().yard]);
    const straight = Math.atan2(-(g.target.x - s.player.pos.x), -(g.target.z - s.player.pos.z));
    assert.ok(Math.abs(g.bearing - straight) < 1e-6 && Math.abs(g.way - straight) > 0.2, 'straight to it over open ground, whatever the way of the chapter');
    assert.ok(Math.abs(g.args.n - Math.round(Math.hypot(g.target.x - s.player.pos.x, g.target.z - s.player.pos.z))) <= 1, 'metres to the thing itself');
    s.put(g.target.x, g.target.z);
    s.run(0.2);
    assert.equal(note().target.id, 'show');
    const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
    s.put(machine.x, machine.z + 0.7);
    s.st.use = true;
    s.run(0.2);
    note();
    s.until(() => { note(); return s.phases('leader').length > 0; }, 12);
    s.run(0.2);
    assert.deepEqual([note().id, note().target.id], ['c2.leader', 'storeDoor'], 'the reel is in: nobody is told to change it any more, and the mark is where the way goes on');
    s.until(() => s.phases('reel').length > 0, 12);
    s.st.use = false;
    s.run(0.2);
    assert.deepEqual([note().id, note().target.id], ['c2.door', 'storeDoor']);
    s.empty();
    s.put(DOOR[0], DOOR[1] + 0.4);
    s.until(() => { note(); return s.phases('door').some((e) => e.share === 'open'); }, 40);
    s.run(0.2);
    note();
    assert.deepEqual(ids, ['c2.tin', 'c2.table', 'c2.change', 'c2.leader', 'c2.door', 'c2.over', 'c2.in']);
    // Inside, with everybody in, it is the chain; down with it, and the chapter is done.
    s.mates().forEach((b, i) => { b.held = false; b.pos.set(-17 - i * 1.5, 0, -390); });
    s.put(-16.5, -387);
    s.empty();
    s.run(0.3);
    const last = note();
    assert.deepEqual([last.id, last.target.id], ['close', 'storeDoor']);
    s.put(last.target.x, last.target.z);
    s.st.use = true;
    s.until(() => s.ended.length > 0, 20);
    assert.deepEqual([s.ended.length, s.ended[0] && s.ended[0].done, s.campaign.snapshot().state], [1, true, 'done']);
  });
});
