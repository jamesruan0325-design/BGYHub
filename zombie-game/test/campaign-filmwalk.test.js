// Tests in Node of those who walk to the film (src/campaign/filmwalk.js, and what src/campaign/film.js and the
// horde do with them): on the dyke of chapter 2 a few of the dead go ahead of the squad, and the law of the film
// holds for them as for all who stand.
//
// What it pins: a run has neither more of them nor others than it had; they set out as the north shutter rises and
// every one arrives, on the dyke all the way, with feet that do not slide; while it plays they see nobody, the
// player's body and the player's shot wake them and nothing else does; they go round whoever stands in their way
// or wait, and walk into nobody; in a dark they stop, turn and come; in the light they are held, turn back and
// after a moment walk on, those who hunted too; a try from the village has none of them, one from the station has
// them again; and that nobody is ordered while it plays for one that was stuck.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, NORTH, STEP, storageStandIn } from '../tools/lib/squad-stage.js';

const { createWalk, fileOf, walksAt } = await import('../src/campaign/filmwalk.js');
const { drawStanders } = await import('../src/campaign/spawns.js');
const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');
const { mulberry32 } = await import('../src/mathutil.js');

const FILM = CONFIG.campaign.film;
const RULE = FILM.walk;
const WALK = LEVEL.film.walk;
const FILE = LEVEL.spots.dormant.slice(WALK.from);
const inside = (x, z, by = 0) => WALK.ground.some((r) => x >= r[0] + by && x <= r[2] - by && z >= r[1] + by && z <= r[3] - by);
const apart = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);

/** The squad in the station with the generator running, the file made by the road, both shutters down. */
function dyke({ seed = 1, size = 4, armed = false } = {}, scene) {
  return withSquad({ size, armed }, () => {
    const s = stage({ seed });
    s.ctx.debug.god = true;
    s.film = () => s.campaign.part('film');
    s.snap = () => s.film().snapshot();
    s.phases = (phase) => s.of('campaign:film').filter((e) => e.phase === phase);
    s.all = (x, z) => { s.put(x, z, NORTH); s.mates().forEach((b, i) => { b.pos.set(x - 1 + i, 0, z + 1.6); b.vel.set(0, 0, 0); }); };
    s.start({ chapter: 'c2' });
    s.step();                    // the road has looked who is to stand, and does so again a moment later
    s.all(0, -181);
    s.step();
    s.film().leave();
    s.campaign.part('road').calm();              // (the generator's tide, which that step has called, does not come)
    s.film().ready(s.campaign.chapter);          // from here the generator has run
    s.run(1.5);
    s.all(5, -197.5);
    s.campaign.setDoor('shutterS', 0);
    s.file = s.ctx.zombies.list.filter((z) => z.alive && z.dormant && z.pos.z < -205).sort((a, b) => b.pos.z - a.pos.z);
    s.rise = () => { s.campaign.setDoor('shutterN', s.campaign.chapter.level.doors.shutterN.steps); s.events.emit('campaign:door', { id: 'shutterN', kind: 'shutter', step: 1, open: true }); };
    /** The player stands beyond the metre at which this run's dark of the dyke begins until it says so, and goes back. */
    s.dark = () => {
      const { at } = s.snap().darks[3];
      const was = [s.player.pos.x, s.player.pos.z];
      const { fields } = s.campaign.chapter;
      let to = null;
      for (let z = -210; z > -233 && !to; z -= 0.5) if (fields.metresAt(6.5, z) > at + 1) to = [6.5, z];
      for (let x = 6.5; x > -11 && !to; x -= 0.5) if (fields.metresAt(x, -233.5) > at + 1) to = [x, -233.5];
      for (let i = 0; i < 1200 && s.film().core.film === 'play'; i++) { s.put(to[0], to[1]); s.step(); }
      s.put(was[0], was[1]);
      for (let i = 0; i < 600 && s.film().core.film !== 'dark'; i++) s.step();
      assert.equal(s.film().core.film, 'dark');
    };
    /** No dark while this is looked at: the clock is told that the squad is before the first of them. */
    s.calm = () => { s.film().core.step = () => []; };
    return scene(s);
  });
}

// ---- who walks -----------------------------------------------------------------------------------------

test('those who walk: a run has as many of the dead as it drew, and of the same kinds; three at the least walk in every one, and the first of the road stay', () => {
  const { sure } = LEVEL.director.standers;
  const cfg = { ...CONFIG.campaign.director.standers, sure };
  const count = (drawn, kind) => drawn.filter((k) => k === kind).length;
  let few = 0;
  for (let seed = 1; seed <= 2000; seed++) {
    const drawn = drawStanders(LEVEL.spots.dormant.length, cfg, mulberry32(seed));
    const was = JSON.stringify(drawn);
    const now = fileOf(drawn, WALK, sure);
    assert.equal(JSON.stringify(drawn), was, 'the draws are left alone: a checkpoint keeps them');
    for (const kind of ['walker', 'runner', null]) assert.equal(count(now, kind), count(drawn, kind), `seed ${seed}: ${kind}`);
    const file = now.slice(WALK.from);
    if (drawn.slice(WALK.from).filter(Boolean).length < WALK.least) few += 1;
    assert.ok(file.filter(Boolean).length >= WALK.least, `seed ${seed}: ${file}`);
    assert.equal(file.includes('runner'), false, `seed ${seed}: the slow kind walks`);
    for (let i = 0; i < sure; i++) assert.ok(now[i], `seed ${seed}: the place ${i}`);
    for (let i = sure; i < WALK.from; i++) if (!drawn[i]) assert.equal(now[i], null, 'nobody stands where nobody was drawn');
  }
  assert.ok(few > 400, `without this a run has fewer than ${WALK.least} often: ${few}`);
  const drawn = ['walker', null, 'runner'];
  assert.deepEqual(fileOf(drawn, null, 1), drawn, 'in a level where nobody walks nothing changes');
  assert.deepEqual([walksAt(WALK, WALK.from - 1), walksAt(WALK, WALK.from), walksAt(undefined, 30)], [false, true, false]);
  assert.deepEqual([LEVEL.spots.dormant.length, FILE.length], [27, 4], 'as many places as the stored runs have draws');
});

test('those who walk: their ground is the dyke and no water, their line lies along one edge with three metres free beside it, and their places are on it', () => {
  for (const r of WALK.ground) {
    for (const { r: s, look } of LEVEL.solids) {
      assert.ok(r[2] <= s[0] + 1e-9 || r[0] >= s[2] - 1e-9 || r[3] <= s[1] + 1e-9 || r[1] >= s[3] - 1e-9, `${r} lies on ${look || 'water'} ${s}`);
    }
  }
  for (const [x, z] of [...WALK.stands, ...FILE]) assert.ok(inside(x, z, 0.5), `${x}, ${z}`);
  let wide = 0;
  let all = 0;
  for (let i = 1; i < WALK.way.length; i++) {
    const [a, b] = [WALK.way[i - 1], WALK.way[i]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [dx, dz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    for (let d = 0; d <= l; d += 0.25) {
      const [x, z] = [a[0] + dx * d, a[1] + dz * d];
      assert.ok(inside(x, z, 0.9), `${x}, ${z}`);
      // To its right hand: from half a metre beside the line and the body's breadth to the edge.
      let free = 0;
      while (free < 8 && inside(x - dz * (free + 0.9), z + dx * (free + 0.9))) free += 0.05;
      all += 1;
      if (free >= 3) wide += 1;
    }
  }
  assert.ok(wide / all > 0.99, `${wide} of ${all}`);
});

test('those who walk: as many stand there as were drawn, made where nobody sees it, and none of them stirs before the north shutter rises', () => {
  for (const seed of [1, 4, 5, 12]) {
    dyke({ seed }, (s) => {
      const drawn = s.campaign.part('road').draws.standers;
      const want = fileOf(drawn, WALK, LEVEL.director.standers.sure).slice(WALK.from).filter(Boolean).length;
      assert.equal(s.file.length, want, `seed ${seed}`);
      const where = s.file.map((z) => [z.pos.x, z.pos.z]);
      s.run(8);
      s.file.forEach((z, i) => assert.ok(z.dormant && Math.hypot(z.pos.x - where[i][0], z.pos.z - where[i][1]) < 1e-9));
      assert.deepEqual(s.snap().walkers.map((w) => w.state), s.file.map(() => 'waits'));
      s.rise();
      s.run(3);
      s.file.forEach((z, i) => assert.ok(z.dormant && where[i][1] - z.pos.z > 1, `${i} is on its way`));
      assert.ok(s.snap().walkers.some((w) => w.state === 'walks'));
      assert.deepEqual(s.snap().walkers.map((w) => [w.x, w.z]).sort(), s.file.map((z) => [z.pos.x, z.pos.z]).sort());
    });
  }
});

test('those who walk: a dark before the north shutter has risen is none of theirs: with the squad in the hall behind it nobody turns, sets out or is gone, and when it rises they all walk', () => {
  for (const size of [4, 1]) {
    dyke({ seed: 12, size }, (s) => {
      s.ctx.zombies.spawn = () => null;             // (the dark's own tide does not come)
      s.all(3.5, -200);
      s.dark();
      assert.ok(s.file.filter((z) => apart(z, s.player) < FILM.turn.road - 1).length >= 2, 'near enough to come, but for the shutter');
      const yaw = s.file.map((z) => z.yaw);
      for (let i = 0; i < 40 * 60 && s.film().core.film === 'dark'; i++) { s.step(); assert.ok(s.file.every((z) => z.alive && z.dormant)); }
      s.file.forEach((z, i) => assert.equal(z.yaw, yaw[i], 'its back to the squad all the while'));
      assert.equal(s.snap().walkers.length, s.file.length);
      s.rise();
      s.run(8);
      s.file.forEach((z, i) => assert.ok(z.alive && z.dormant && z.pos.z < FILE[i][1] - 1, `${i} is on its way`));
    });
  }
});

// ---- how they walk -------------------------------------------------------------------------------------

test('those who walk: every one arrives at its place, on the dyke all the way, slowly and unevenly, with arms that hang, a raised chin and its face to the sheet', () => {
  const { sheet } = LEVEL.film;
  for (const seed of [2, 12]) {
    dyke({ seed }, (s) => {
      s.calm();
      s.rise();
      const still = new Map(s.file.map((z) => [z, 0]));
      const from = new Map(s.file.map((z) => [z, [z.pos.x, z.pos.z]]));
      const speeds = [];
      let worst = 0;
      let bunch = Infinity;
      let off = 0;
      for (let t = 0; t < 300 && s.snap().walkers.some((w) => w.state !== 'stands'); t++) {
        const before = s.file.map((z) => [z.pos.x, z.pos.z]);
        s.run(1);
        s.file.forEach((z, i) => {
          assert.ok(z.alive && z.dormant, `seed ${seed}: it watches`);
          assert.ok(inside(z.pos.x, z.pos.z, 0.38), `seed ${seed}: at ${z.pos.x}, ${z.pos.z} it is off the dyke`);
          const d = Math.hypot(z.pos.x - before[i][0], z.pos.z - before[i][1]);
          still.set(z, d < 0.05 && s.snap().walkers[i].state !== 'stands' ? still.get(z) + 1 : 0);
          worst = Math.max(worst, still.get(z));
          if (d > 0.2) speeds.push(d);
          const by = Math.atan2(-(sheet.x - z.pos.x), -(sheet.z - z.pos.z)) - z.yaw - z.stance.head;
          off = Math.max(off, Math.abs(Math.atan2(Math.sin(by), Math.cos(by))));
          assert.ok(t < 1 || (z.stance.hang === 1 && z.stance.up > 0.9));
          for (const o of s.file) if (o !== z) bunch = Math.min(bunch, apart(z, o));
        });
      }
      s.run(2);
      const places = WALK.stands.map(([x, z]) => ({ x, z }));
      for (const z of s.file) {
        const k = places.findIndex((p) => Math.hypot(p.x - z.pos.x, p.z - z.pos.z) < 0.6);
        assert.ok(k >= 0, `seed ${seed}: it stands at ${z.pos.x}, ${z.pos.z}`);
        places.splice(k, 1);
        assert.ok(Math.hypot(from.get(z)[0] - z.pos.x, from.get(z)[1] - z.pos.z) > 70);
      }
      const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
      assert.ok(mean > 0.55 && mean < 1, `${mean} m/s`);
      assert.ok(Math.max(...speeds) < 1.2 && Math.max(...speeds) > 1.3 * Math.min(...speeds), 'unevenly');
      assert.ok(worst <= 6, `one stood for ${worst} s`);
      assert.ok(bunch > 0.8, `two came as near as ${bunch}`);
      assert.ok(off < 0.75, `a face was ${off} rad off the sheet`);
      assert.equal(s.of('zombie:wake').length, 0);
    });
  }
});

test('those who walk: the foot that stands does not slide, and one that stops ends its step with its feet together', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    s.rise();
    const LEG = 0.92;         // thigh, shin and foot of the slow kind, at its scale
    const AMP = 0.4;
    const LIMP = 0.55;
    const z = s.file[0];
    // The foot on the ground, along the way the body looks: the left one while the cosine of the gait is below 0.
    const foot = () => {
      const left = Math.cos(z.phase) < 0;
      const swing = left ? AMP * z.move * Math.sin(z.phase) : -AMP * LIMP * z.move * Math.sin(z.phase);
      const on = LEG * z.scale * Math.sin(swing);
      return { left, x: z.pos.x + z.fx * on, z: z.pos.z + z.fz * on, yaw: z.yaw };
    };
    s.run(2);
    let first = foot();
    let most = 0;
    let steps = 0;
    for (let i = 0; i < 60 * 6; i++) {
      s.step();
      const now = foot();
      if (now.left !== first.left) { first = now; steps += 1; } else if (Math.abs(now.yaw - first.yaw) < 0.03) most = Math.max(most, Math.hypot(now.x - first.x, now.z - first.z));
    }
    assert.ok(steps >= 6, `${steps} steps`);
    assert.ok(most < 0.04, `a foot slid ${most} m`);
    const at = { x: z.pos.x, z: z.pos.z };
    s.ctx.zombies.walk(z, z.yaw, 0, 0, -380);
    s.film().step = () => {};
    s.campaign.part('film').core.step = () => [];
    let t = 0;
    while (z.stance.step > 0 && t < 90) { s.ctx.zombies.update(STEP); t += 1; }
    assert.ok(t < 60 && Math.hypot(z.pos.x - at.x, z.pos.z - at.z) < 0.75, `${t} frames`);
    assert.ok(Math.abs(Math.sin(z.phase)) < 1e-6);
  });
});

// ---- the law ----------------------------------------------------------------------------------

test('those who walk: the head comes round, the player\'s body at their side wakes one, a companion\'s does not, and its wake is told from where it has walked to', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    s.rise();
    s.run(4);
    const z = s.file[0];
    const beside = (b, d) => { b.pos.x = z.pos.x + d; b.pos.z = z.pos.z; if (b.vel) b.vel.set(0, 0, 0); };
    const mate = s.mates()[0];
    // Its head comes round from the sheet it looks at, which here lies aside of its way, and not from straight ahead.
    z.yaw = 0;
    s.ctx.zombies.walk(z, 0, 0.8, z.pos.x + 30, z.pos.z - 60);
    const sheet = z.stance.aside;
    s.ctx.zombies.look(z, z.pos.x - 1, z.pos.z, 0.01);
    assert.ok(Math.abs(sheet) > 0.4 && Math.abs(z.stance.aside - sheet) < 0.05, `${sheet} ${z.stance.aside}`);
    for (let i = 0; i < 180; i++) { beside(mate, 0.85); s.step(); }
    assert.ok(z.dormant, 'a companion wakes nobody');
    s.all(5, -197.5);
    const home = z.stance.head;
    for (let i = 0; i < 120; i++) { beside(s.player, 1.3); s.step(); }
    assert.ok(z.dormant, 'nobody has touched it');
    assert.ok(z.stance.head < home - 0.3, `its head came round: ${home} ${z.stance.head}`);
    s.heard.length = 0;
    let t = 0;
    for (; t < 90 && z.dormant; t++) { beside(s.player, 0.9); s.step(); }
    assert.ok(!z.dormant && t > 25 && t < 40, `after ${t} frames`);
    assert.deepEqual(s.of('campaign:wake').map((e) => [e.why, e.index]), [['touch', WALK.from]]);
    const woke = s.of('campaign:wake')[0];
    assert.ok(Math.hypot(woke.x - z.pos.x, woke.z - z.pos.z) < 0.5 && Math.hypot(woke.x - FILE[0][0], woke.z - FILE[0][1]) > 2);
    assert.equal(s.snap().disturbed, 1);
    assert.equal(s.snap().walkers.length, s.file.length - 1, 'one that hunts is none of them');
  });
});

test('those who walk: a shot among them turns the three nearest, and the fourth walks on', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    s.rise();
    s.run(5);
    assert.equal(s.file.length, 4);
    const z = s.file[1];
    s.events.emit('weapon:fire', { muzzle: { x: z.pos.x + 2, y: 1.4, z: z.pos.z } });
    s.step();
    assert.equal(s.file.filter((o) => !o.dormant).length, 3);
    const last = s.file.find((o) => o.dormant);
    const at = last.pos.z;
    s.run(3);
    assert.ok(last.dormant && (at - last.pos.z > 0.8 || last.pos.z < -230), 'it walks on');
    assert.equal(s.snap().disturbed, 3);
  });
});

// ---- whoever stands in their way -------------------------------------------------------------------------------

test('those who walk: they go round the player who stands on their line, at more than the metres at which a head comes round, and wake nobody', () => {
  for (const [x, z] of [[3.2, -222.5], [4.4, -224], [3.2, -231.3], [-3, -232], [-12.7, -240]]) {
    dyke({ seed: 12, size: 1 }, (s) => {
      s.calm();
      s.rise();
      // (Only those who come up behind: nobody is put before the nose of one.)
      for (const o of s.file) if (o.pos.z < z + 3) s.ctx.zombies.remove(o);
      s.file = s.file.filter((o) => o.pos.z >= z + 3);
      s.put(x, z);
      let near = Infinity;
      for (let t = 0; t < 110 * 60; t++) { s.step(); for (const o of s.file) near = Math.min(near, apart(o, s.player)); }
      assert.ok(s.file.length > 0 && s.file.every((o) => o.dormant), `${x}, ${z}`);
      assert.ok(near > FILM.touch.shows, `${x}, ${z}: one came as near as ${near}`);
      for (const o of s.file) assert.ok(Math.hypot(o.pos.x - x, o.pos.z - z) > 6, `${x}, ${z}: one is still at ${o.pos.x}, ${o.pos.z}`);
    });
  }
});

test('those who walk: the last of the file walks on before a player who comes after it, with a companion who stands ahead of the player beside it', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    s.rise();
    s.run(2);
    const last = s.file[0];
    const from = last.pos.z;
    let stood = 0;
    let at = null;
    for (let t = 0; t < 14 * 60; t++) {
      // As the squad stands when the player stops three metres behind one: a companion at its right hand a step ahead, two behind.
      if (t % 120 === 0) at = [last.pos.x, last.pos.z];
      s.put(at[0] + 0.3, at[1] + 2.9, NORTH);
      s.mates().forEach((b, i) => { b.pos.set(at[0] + [1.4, -0.6, 0.3][i], 0, at[1] + [-1.2, 4.2, 6.3][i]); b.vel.set(0, 0, 0); });
      s.step();
      if (last.stance.pace === 0) stood += 1;
    }
    assert.ok(s.file.every((o) => o.dormant));
    assert.ok(from - last.pos.z > 8, `${from} ${last.pos.z}`);
    assert.ok(stood < 4 * 60, `it stood for ${stood} steps`);
  });
});

test('those who walk: four who stand across the whole width are waited for, not walked into; when they give way the file goes on', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    s.rise();
    for (const o of s.file.slice()) if (o.pos.z < -224) { s.ctx.zombies.remove(o); s.file.splice(s.file.indexOf(o), 1); }
    const line = () => { s.put(2.9, -228.5, NORTH); s.mates().forEach((b, i) => { b.pos.set(4.4 + i * 1.4, 0, -228.5); b.vel.set(0, 0, 0); }); };
    let near = Infinity;
    for (let t = 0; t < 40 * 60; t++) { line(); s.step(); for (const o of s.file) for (const b of s.ctx.survivors) near = Math.min(near, apart(o, b) - (b === s.player ? RULE.keep : RULE.mates)); }
    assert.ok(near > -0.1, `one came as near as ${near}`);
    assert.ok(s.file.every((o) => o.dormant && o.pos.z > -227));
    assert.ok(s.snap().walkers.every((w) => w.state === 'waits'), JSON.stringify(s.snap().walkers));
    const from = s.file.map((o) => o.pos.z);
    s.all(6.6, -214);
    s.run(12);
    s.file.forEach((o, i) => assert.ok(from[i] - o.pos.z > 2, `${i}: ${from[i]} ${o.pos.z}`));
  });
});

test('those who walk: one of the dead who stands in the way is gone round; where they bar the whole way the file stays there and watches', () => {
  dyke({ seed: 12 }, (s) => {
    s.calm();
    const one = s.ctx.zombies.spawn('walker', 3.2, -229.6, undefined, { rise: false, dormant: true, quiet: true });
    s.film().seat(one);
    s.rise();
    let near = Infinity;
    for (let t = 0; t < 45 * 60; t++) { s.step(); for (const o of s.file) near = Math.min(near, apart(o, one)); }
    assert.ok(near > 0.85, `one came as near as ${near}`);
    for (const o of s.file) assert.ok(o.pos.z < -230.5, `one is at ${o.pos.x}, ${o.pos.z}`);
  });
  dyke({ seed: 12 }, (s) => {
    s.calm();
    for (let x = 2.5; x < 8; x += 1.1) s.film().seat(s.ctx.zombies.spawn('walker', x, -230.5, undefined, { rise: false, dormant: true, quiet: true }));
    s.rise();
    s.run(60);
    for (const o of s.file) assert.ok(o.dormant && o.pos.z > -230 && o.stance.pace === 0);
    assert.ok(s.snap().walkers.some((w) => w.state === 'stands'), 'it does not tread on the spot');
  });
});

test('those who walk: where the dead of a dark bar the way farther on, or leave it room to go to and fro and no more, it stays and watches within half a minute; for a survivor it waits', () => {
  // (Each of these waited or trod on the spot for as long as it was looked at.)
  const held = [
    { at: [3.37, -275.79], dead: [[4.39, -275.75], [6.2, -274.85], [2.3, -278.05]] },
    { at: [-12.45, -258.13], dead: [[-9.1, -257.17], [-11.52, -253.99], [-9.14, -255.89], [-11.35, -256.62]] },
    { at: [-11.17, -277.72], dead: [[-10.44, -276.72], [-12.49, -279.9], [-11.52, -279.22], [-8.63, -276.16], [-7.11, -278.03]] },
    { at: [-12.74, -276.77], dead: [[-10.77, -280.1], [-12.37, -278.81]] },
  ];
  const points = (list) => list.map(([x, z]) => ({ x, z }));
  for (const { at, dead } of held) {
    const { settled } = alone(RULE, { dead: points(dead), at, again: true, seconds: 90 });
    assert.ok(settled !== null && settled < 45, `${at}: ${settled}`);
  }
  // And these, who stood there as long, find a way: those who stand there are gone past at no less than they are kept from.
  for (const { at, dead } of [{ at: [3.64, -229.68], dead: [[3.51, -228.45], [1.1, -231.38], [4.14, -231.41]] }, { at: [0.73, -257.39], dead: [[1.31, -256.6], [2.84, -256.72], [-0.95, -255.15], [-2.11, -256.27]] }]) {
    const { settled, paces, near } = alone(RULE, { dead: points(dead), at, again: true, seconds: 40 });
    assert.ok(settled === null && paces.length > 20 * 60 && near > 0.76, `${at}: ${settled} ${paces.length} ${near}`);
  }
  // Where it goes to and fro before the dead it does not do so for ever because somebody stands farther on, and is not in its way.
  for (const { at, dead, people } of [
    { at: [-12.3, -254.5], dead: [[-10.86, -254.15], [-10.62, -255.98], [-9.44, -255.58]], people: [[-10.3, -257.9]] },
    { at: [-10.92, -277.17], dead: [[-12.78, -281.06], [-12.73, -279.41], [-13.64, -281.77], [-11.04, -281.16], [-10.02, -279.33], [-12.49, -280.3]], people: [[-14, -284.7]] },
  ]) {
    const { settled } = alone(RULE, { dead: points(dead), people: points(people), at, again: true, seconds: 90 });
    assert.ok(settled !== null && settled < 60, `${at}, somebody beyond: ${settled}`);
  }
  // A survivor before it, and one of the dead beside them: that one it waits for, however long.
  const both = alone(RULE, { people: points([[2.6, -222], [4.4, -222], [6.2, -222]]), dead: points([[7.6, -222.4]]), seconds: 60 });
  assert.equal(both.settled, null);
  // One who comes after it is none it waits for.
  const after = alone(RULE, { people: points([[3.2, -211]]), dead: points([2.5, 3.6, 4.7, 5.8, 6.9, 7.8].map((x) => [x, -222])), seconds: 40 });
  assert.ok(after.settled !== null);
});

// ---- dark, and light again -----------------------------------------------------------------------------------

test('those who walk: in the tell they walk on, in a dark they stop, turn and come; in the light they are held, turn back to the sheet, and after a moment walk on, those who hunted too', () => {
  dyke({ seed: 12, size: 1 }, (s) => {
    s.ctx.zombies.spawn = () => null;             // nobody comes with this dark: it is theirs
    s.rise();
    s.run(6);
    s.put(5.5, -210);
    const Z = s.ctx.zombies;
    s.dark();
    assert.equal(s.phases('tell').filter((e) => e.kind !== 'gen').length, 1);
    assert.deepEqual(s.snap().walkers.map((w) => w.state), s.file.map(() => 'waits'));
    const at = s.file.map((z) => [z.pos.x, z.pos.z]);
    for (let t = 0; t < FILM.turn.time * 60 - 2; t++) { s.step(); assert.ok(s.file.every((z) => z.dormant), 'nobody sets out before the turn is done'); }
    s.file.forEach((z, i) => assert.ok(Math.hypot(z.pos.x - at[i][0], z.pos.z - at[i][1]) < 0.8, 'it has stopped'));
    assert.equal(s.snap().walkers.length, 0, 'who has turned is none of the audience');
    s.run(1);
    assert.ok(s.file.some((z) => !z.dormant));
    const hunted = s.file.filter((z) => !z.dormant);
    for (let i = 0; i < 40 * 60 && s.film().core.film === 'dark'; i++) s.step();
    assert.equal(s.film().core.film, 'play');
    s.step();
    const light = s.file.map((z) => [z.pos.x, z.pos.z]);
    for (let t = 0; t < RULE.again[0] * 60; t++) {
      s.step();
      s.file.forEach((z, i) => assert.ok(t < 75 || z.dormant, `${i} is held`));
      s.file.forEach((z, i) => assert.ok(z.stance === null || z.stance.pace === 0, `${i} walks already after ${t} frames`));
    }
    assert.ok(hunted.length > 0 && s.file.every((z) => z.dormant && z.stance.upTo === 1));
    s.put(7, -203);
    const held = s.file.map((z) => [z.pos.x, z.pos.z]);
    s.run(10);
    s.file.forEach((z, i) => {
      assert.ok(z.dormant);
      assert.ok(held[i][1] - z.pos.z > 1.5 || z.pos.z < -230, `${i} walks on: ${held[i]} ${z.pos.x} ${z.pos.z} (${light[i]})`);
    });
    assert.ok(s.snap().walkers.length === s.file.length && s.snap().walkers.some((w) => w.state === 'walks'));
    assert.ok(Z.list.length === s.file.length);
  });
});

test('those who walk: who is too far from everybody in a dark stands still in it, and walks on when it is light', () => {
  dyke({ seed: 12, size: 1 }, (s) => {
    s.ctx.zombies.spawn = () => null;
    s.rise();
    s.run(25);
    s.put(5, -198);
    s.dark();
    const far = s.file.filter((z) => apart(z, s.player) > FILM.turn.road + 1);
    assert.ok(far.length > 0);
    s.run(1);
    const at = far.map((z) => [z.pos.x, z.pos.z]);
    s.run(4);
    far.forEach((z, i) => assert.ok(z.dormant && z.stance.upTo === 1 && Math.hypot(z.pos.x - at[i][0], z.pos.z - at[i][1]) < 1e-6));
    for (let i = 0; i < 40 * 60 && s.film().core.film === 'dark'; i++) s.step();
    s.run(9);
    far.forEach((z, i) => assert.ok(z.dormant && Math.hypot(z.pos.x - at[i][0], z.pos.z - at[i][1]) > 1.5, `${i}`));
  });
});

test('those who walk: one that has hunted somebody off the dyke and is held there stays there', () => {
  const walk = createWalk(RULE, WALK, mulberry32(5));
  const body = { id: 7, alive: true, dormant: true, yaw: 0, pos: { x: 3, z: -215 } };
  walk.add(body, WALK.from);
  walk.begin();
  assert.ok(walk.step(body, STEP, [], []).pace > 0);
  body.pos.z = -198;
  walk.again(body, 0);
  assert.equal(walk.step(body, STEP, [], []).there, true, 'at once: there is no way for it here');
  assert.equal(walk.stateOf(body), 'stands');
  body.id = 8;
  assert.equal(walk.stateOf(body), null, 'a record that was handed out again is somebody else');
});

// ---- the numbers of the rule -----------------------------------------------------------------------------------

/** One of them alone on the dyke, a point that does what it is told: what each number of the rule does. */
function alone(rule, { people = [], dead = [], mates = [], seconds = 60, again = false, seed = 3, at = [3.2, -214] } = {}) {
  const walk = createWalk(rule, WALK, mulberry32(seed));
  const body = { id: 1, alive: true, dormant: true, yaw: 0, pos: { x: at[0], z: at[1] } };
  walk.add(body, WALK.from);
  walk.begin();
  if (again) walk.again(body, 0);
  const seen = { paces: [], waits: [], first: null, near: Infinity, settled: null };
  let wait = 0;
  for (let t = 0; t < seconds * 60; t++) {
    const on = walk.step(body, STEP, people, dead, mates);
    const pace = on ? on.pace : 0;
    if (on) body.yaw = on.pace > 0 ? on.yaw : body.yaw;
    body.pos.x -= Math.sin(body.yaw) * pace * STEP;
    body.pos.z -= Math.cos(body.yaw) * pace * STEP;
    if (pace > 0) { if (seen.first === null) seen.first = t * STEP; seen.paces.push(pace); if (wait > 0) { seen.waits.push([t * STEP, wait]); wait = 0; } } else wait += STEP;
    for (const o of [...people, ...dead, ...mates]) seen.near = Math.min(seen.near, Math.hypot(o.x - body.pos.x, o.z - body.pos.z));
    if (on && on.there) { seen.settled = t * STEP; break; }
  }
  return seen;
}
const over = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
const CHECKS = {
  'pace': (r) => {
    const means = over(40, (seed) => { const p = alone(r, { seconds: 20, seed }).paces; return p.reduce((a, b) => a + b, 0) / p.length; });
    assert.ok(Math.min(...means) > 0.7 && Math.min(...means) < 0.85 && Math.max(...means) > 0.9 && Math.max(...means) < 1.08, `${Math.min(...means)} ${Math.max(...means)}`);
  },
  'sway': (r) => {
    const p = alone(r, { seconds: 60 }).paces.filter((v) => v > 0.4);
    const mid = (Math.max(...p) + Math.min(...p)) / 2;
    const by = (Math.max(...p) - mid) / mid;
    assert.ok(by > 0.11 && by < 0.18, `${by}`);
  },
  'rest': (r) => {
    const all = over(30, (seed) => alone(r, { seconds: 90, seed }).waits).flat().filter(([t]) => t > 1);
    const long = all.map(([, w]) => w);
    assert.ok(Math.min(...long) > 0.5 && Math.min(...long) < 0.8 && Math.max(...long) > 1.6 && Math.max(...long) < 1.95, `${Math.min(...long)} ${Math.max(...long)}`);
    const first = over(60, (seed) => alone(r, { seconds: 30, seed }).waits.find(([t]) => t > 1)?.[0] ?? 30);
    assert.ok(Math.min(...first) > 6 && Math.min(...first) < 9 && Math.max(...first) > 14 && Math.max(...first) < 19, `${Math.min(...first)} ${Math.max(...first)}`);
  },
  'again': (r) => {
    const first = over(60, (seed) => alone(r, { seconds: 8, again: true, seed }).first);
    assert.ok(Math.min(...first) > 1.1 && Math.min(...first) < 1.5 && Math.max(...first) > 3.2 && Math.max(...first) < 3.6, `${Math.min(...first)} ${Math.max(...first)}`);
  },
  'keep': (r) => {
    const { near } = alone(r, { people: [{ x: 3.2, z: -222 }], seconds: 25 });
    assert.ok(near > FILM.touch.shows && near < 2.3, `${near}`);
  },
  'mates': (r) => {
    const { near } = alone(r, { mates: [{ x: 3.2, z: -222 }], seconds: 25 });
    assert.ok(near > 1.05 && near < 1.5, `${near}`);
  },
  'apart': (r) => {
    const { near } = alone(r, { dead: [{ x: 3.2, z: -222 }], seconds: 25 });
    assert.ok(near > 0.85 && near < 1.3, `${near}`);
  },
  'close': (r) => {
    // As the dead of a dark stood in the next light at the bend, farther off than the next step: none of them leaves a metre on both sides.
    const held = [[1.21, -234.24], [2.45, -231.42], [2.33, -235.39], [4.47, -232.63], [1, -233.51], [2.71, -234.54], [3.47, -234.74]].map(([x, z]) => ({ x, z }));
    for (const at of [[2.98, -228.59], [3.45, -230.71]]) {
      for (const { near, settled, paces } of over(20, (seed) => alone(r, { dead: held, at, seed, again: true, seconds: 20 }))) {
        assert.ok(settled === null && paces.length > 8 * 60, `one that lived through the dark walks on between them: ${settled} ${paces.length}`);
        assert.ok(near > 0.76, `and through nobody: ${near}`);
      }
    }
    const { settled } = alone(r, { dead: [2.5, 4, 5.5, 7].map((x) => ({ x, z: -222 })), seconds: 40 });
    assert.ok(settled !== null, 'where two stand so near that it would brush both it stays');
  },
  'gives': (r) => {
    const { settled } = alone(r, { dead: [2.5, 3.6, 4.7, 5.8, 6.9, 7.8].map((x) => ({ x, z: -222 })), seconds: 40 });
    const { settled: waits } = alone(r, { people: [2.5, 4, 5.5, 7].map((x) => ({ x, z: -222 })), seconds: 40 });
    assert.ok(settled !== null && settled > 15 && settled < 19, `${settled}`);
    assert.equal(waits, null, 'for survivors it waits as long as they stand there');
  },
};
for (const [name, check] of Object.entries(CHECKS)) test(`those who walk: ${name}`, () => check(RULE));

test('those who walk: every number has a check that notices when it is half as much again, or half of it', () => {
  const numbers = (o, at = []) => Object.entries(o).flatMap(([k, v]) => (typeof v === 'number' ? [[...at, k]] : numbers(v, [...at, k])));
  const free = [];
  for (const path of numbers(RULE)) {
    for (const by of [1.5, 0.5]) {
      const rule = structuredClone(RULE);
      const place = path.slice(0, -1).reduce((o, key) => o[key], rule);
      place[path.at(-1)] *= by;
      let noticed = false;
      for (const check of Object.values(CHECKS)) { try { check(rule); } catch { noticed = true; break; } }
      if (!noticed) free.push(`${path.join('.')} x ${by}`);
    }
  }
  assert.deepEqual(free, []);
  assert.ok(RULE.keep > FILM.touch.shows, 'farther than the metres at which a head comes round');
});

// ---- tries, and who comes instead of one that was stuck ----------------------------------------------------------

test('those who walk: a try from the village has none of them, one from the station has the same again', () => {
  const made = (s) => s.of('campaign:stander').filter((e) => e.index >= WALK.from).map((e) => e.index).sort();
  const storage = storageStandIn();
  const enter = (seed, scene) => withSquad({ size: 1, armed: false }, () => { const s = stage({ seed, guns: true, storage }); s.ctx.debug.god = true; return scene(s); });
  const first = enter(5, (s) => {
    s.start({ chapter: 'c2' });
    s.step();
    s.put(2.5, -194);
    s.campaign.setDoor('shutterS', 0);      // (a room on the way counts when its shutter is down)
    s.run(1);
    assert.equal(s.of('campaign:checkpoint').at(-1).id, 'station');
    return made(s);
  });
  assert.ok(first.length >= WALK.least);
  enter(77, (s) => {
    s.start({ chapter: 'c2', resume: true });
    s.run(1);
    assert.deepEqual(made(s), first);
    s.campaign.setDoor('shutterN', s.campaign.chapter.level.doors.shutterN.steps);
    s.put(-4, -349);
    s.run(1);
    assert.equal(s.of('campaign:checkpoint').at(-1).id, 'village');
  });
  enter(78, (s) => {
    s.start({ chapter: 'c2', resume: true });
    s.run(3);
    assert.deepEqual(made(s), []);
    assert.deepEqual(s.campaign.part('film').snapshot().walkers, []);
  });
});

test('the road: one that is stuck where nobody sees it is taken out, and another is ordered for it, but not while the film plays', () => {
  const stuck = (plays) => dyke({ seed: 3, size: 1 }, (s) => {
    const road = s.campaign.part('road');
    const core = s.film().core;
    if (!plays) Object.defineProperty(core, 'plays', { get: () => false });
    core.step = () => [];
    s.rise();
    s.put(5, -198);
    for (const z of s.ctx.zombies.list.slice()) s.ctx.zombies.remove(z);
    const z = s.ctx.zombies.spawn('walker', -11, -250, undefined, { rise: false });
    s.heard.length = 0;
    let ordered = 0;
    const take = road.spawns.take;
    road.spawns.take = (orders) => { ordered += orders.filter((o) => o.why === 'stuck' && o.kind === 'spawn').length; return take(orders); };
    for (let i = 0; i < 60 * 60 && z.alive; i++) { z.pos.x = -11; z.pos.z = -250; s.step(); }
    assert.ok(s.of('campaign:cull').some((e) => e.why === 'stuck'), 'it is taken out');
    return ordered;
  });
  assert.equal(stuck(true), 0, 'while it plays nobody is ordered');
  assert.equal(stuck(false), 1, 'else one is');
});
