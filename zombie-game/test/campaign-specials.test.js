// The journey's own infected, the Mole, the Gong-Beater and the Lamp-Snuffer, as far as they are one
// thing (src/campaign/specials.js): the switch, their random streams and plans, where and when each
// is made, what becomes of it, what a checkpoint keeps, what is told of them; and that each of them
// walks (src/campaign/special/). The seam they hang on in the horde is tested in
// test/zombies-mind.test.js. The stage is tools/lib/squad-stage.js: the real campaign and the real
// horde.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { placeOnRound } from '../src/campaign/level.js';
import { stage, withSquad, alone, storageStandIn, STEP } from '../tools/lib/squad-stage.js';

const save = await import('../src/campaign/save.js');
const { streamSeed } = await import('../src/campaign/specials.js');

const S = CONFIG.campaign.specials;
const Z = CONFIG.campaign.zombies;
const IDS = ['mole', 'gong', 'snuffer'];

/** Runs `scene` with numbers of the three changed ({on: 0}, {mole: {count: 0}}), and puts them back. */
function withSpecials(numbers, scene) {
  const was = [];
  const set = (to, from) => {
    for (const k of Object.keys(from)) {
      if (from[k] !== null && typeof from[k] === 'object' && !Array.isArray(from[k])) set(to[k], from[k]);
      else { was.push([to, k, to[k]]); to[k] = from[k]; }
    }
  };
  set(S, numbers);
  try { return scene(); } finally { for (const [to, k, v] of was.reverse()) to[k] = v; }
}
const only = (id, scene) => withSpecials(Object.fromEntries(IDS.filter((k) => k !== id).map((k) => [k, { count: 0 }])), scene);

/** The road without its horde: nobody is made but the three. `born` says of each where, when and whether anybody saw the place. */
function town(options = {}) {
  const s = stage({ horde: false, seed: 4401, ...options });
  s.born = [];
  s.ctx.zombies.spawn = (type, x, z, mods, opts) => {
    if (!Z[type]) return null;
    const road = s.campaign.part('road');
    s.born.push({ type, x, z, seen: road.spawns.seen(x, z, road.survivors), away: road.spawns.nearest(x, z, road.survivors), metres: s.campaign.snapshot().metres, rise: opts.rise });
    return s.spawnOne(type, x, z, mods, opts);
  };
  s.open = () => { s.campaign.setDoor('shutterA', 1); s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', open: true }); };
  s.specials = s.campaign.part('specials');
  s.row = (id) => s.campaign.snapshot().specials[id];
  /** The player and the companions stand at a place of the way at once. */
  s.stand = (x, z) => { s.player.pos.set(x, 0, z); s.mates().forEach((m, i) => m.pos.set(x + (i - 1) * 1.5, 0, z + 2)); s.campaign.chapter.fields.place([s.player, ...s.mates()]); s.run(0.05); };
  return s;
}

// ---- the switch -------------------------------------------------------------------------------------------

test('the switch: at 0, and for whoever walks alone, there is none of the three: no brain, no plan, nothing in the save, no lamp on a fuse box, and nobody made on the whole way', () => {
  const none = (s, what) => {
    s.start();
    assert.equal(s.ctx.zombieBrains, undefined, what);
    assert.deepEqual(s.campaign.snapshot().specials, { on: false, mole: null, gong: null, snuffer: null }, what);
    assert.equal(s.specials.store(), null, what);
    assert.ok(!('specials' in save.readCheckpoint()), `${what}: the checkpoint has no such field`);
    assert.ok(s.campaign.chapter.world.glows.filter((g) => /^fuse/.test(g.id)).every((g) => !g.lit), what);
    assert.equal(s.specials.make('mole', 0, -30), null, what);
    s.open();
    s.along(60);
    assert.equal(s.born.length, 0, what);
  };
  withSpecials({ on: 0 }, () => none(town({ guns: true }), 'on = 0'));
  alone(() => none(town({ guns: true }), 'one walks'));
  // And with it on there are three.
  const s = town({ guns: true });
  s.start();
  assert.deepEqual(Object.keys(s.ctx.zombieBrains), IDS);
  assert.ok(IDS.every((id) => s.row(id).made === 0 && s.row(id).alive === false));
  assert.deepEqual(Object.keys(save.readCheckpoint().specials), IDS);
  assert.ok(s.campaign.chapter.world.glows.filter((g) => /^fuse/.test(g.id)).every((g) => g.lit), 'the small lamps of the fuse boxes burn');
  // The wave game finds nothing of them.
  s.campaign.leave();
  assert.equal(s.ctx.zombieBrains, undefined);
  assert.ok(!('held' in s.ctx.player), 'and the player\'s body is as it was');
});

test('chance: none of the three draws a number of the run\'s stream or the page\'s, made, walking or killed; the run\'s own draws are what they were; each has its own stream', () => {
  const s = town({ seed: 4402 });
  const rng = s.ctx.rng;
  const page = Math.random;
  let drawn = 0;
  let theirs = false;
  s.ctx.rng = () => { if (theirs) drawn++; return rng(); };
  // Only the three are on the road: what the horde and the part draw in a step is drawn for them.
  const own = (on, name) => { const call = on[name]; on[name] = (...a) => { theirs = true; try { return call.apply(on, a); } finally { theirs = false; } }; };
  own(s.ctx.zombies, 'update');
  own(s.specials, 'step');
  s.start();
  const draws = structuredClone(s.campaign.part('road').draws);
  Math.random = () => { if (theirs) drawn++; return page(); };
  try {
    s.open();
    s.along(45);
    s.stand(0, -30);
    for (const id of IDS) {
      const z = s.specials.alive(id) || s.specials.make(id, 4, -40);
      s.run(id === 'mole' ? 5 : 0.2);
      theirs = true;
      s.ctx.zombies.damage(z, 9999, { source: 'bullet', headshot: true, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
      theirs = false;
      s.run(1);
    }
  } finally { Math.random = page; }
  assert.ok(s.born.length >= 5, `${s.born.length} made`);
  assert.equal(drawn, 0);
  const without = withSpecials({ on: 0 }, () => { const t = town({ seed: 4402 }); t.start(); return t.campaign.part('road').draws; });
  assert.deepEqual(draws, without, 'the director drew what it draws without them');
  // Without one of them the two others have the plans they had.
  for (const id of IDS) {
    const rest = withSpecials({ [id]: { count: 0 } }, () => { const s = town({ seed: 4402 }); s.start(); assert.equal(s.row(id), null); return s.specials.store(); });
    const all = withSpecials({}, () => { const s = town({ seed: 4402 }); s.start(); return s.specials.store(); });
    assert.deepEqual(rest, Object.fromEntries(Object.entries(all).filter(([k]) => k !== id)), `without the ${id}`);
  }
});

test('chance: one of them thinks with its own stream: the same run gives the same numbers, another run others', () => {
  const numbers = (seed, id) => {
    const s = town({ seed });
    s.start();
    const z = s.specials.make(id, 3, -20);
    return [z.seedA, ...[1, 2, 3].map(() => s.ctx.zombies.tools.draw(z))];
  };
  for (const id of IDS) {
    const first = numbers(4402, id);
    assert.equal(new Set(first).size, 4, `${id}: ${first}`);
    assert.deepEqual(numbers(4402, id), first, id);
    assert.notDeepEqual(numbers(4403, id), first, id);
  }
  assert.notDeepEqual(numbers(4402, 'gong'), numbers(4402, 'snuffer'));
});

test('plans: drawn from the run\'s draws and the creature\'s name; every round both ways, every zone in every order and every stretch of the way come up', () => {
  assert.equal(streamSeed('c1', 'mole', [1, null]), streamSeed('c1', 'mole', [1, null]));
  assert.notEqual(streamSeed('c1', 'mole', [1, null]), streamSeed('c1', 'gong', [1, null]));
  const s = town();
  s.start();
  const level = s.campaign.chapter.level;
  const { mole, gong, snuffer } = s.ctx.zombieBrains;
  const seen = { round: {}, zone: {}, first: {} };
  const market = level.route.find((p) => p.id === 'marketIn').metres;
  for (let i = 0; i < 600; i++) {
    const g = gong.plan(mulberry32(i), level);
    assert.ok(gong.fits(g, level) && g.dead === false);
    seen.round[`${g.round}${g.way}`] = (seen.round[`${g.round}${g.way}`] || 0) + 1;
    const n = snuffer.plan(mulberry32(i), level);
    assert.ok(snuffer.fits(n, level) && n.out.length === 0 && !n.done);
    seen.zone[n.zone] = (seen.zone[n.zone] || 0) + 1;
    seen.first[n.lamps[0]] = (seen.first[n.lamps[0]] || 0) + 1;
    const m = mole.plan(mulberry32(i), level);
    assert.equal(m.at.length, S.mole.count);
    // (The road's way: in the yard behind the hall there is no Mole.)
    const stretch = (level.paceLength - market) / S.mole.count;
    m.at.forEach((x, k) => assert.ok(x >= market + k * stretch - 0.1 && x <= market + (k + 1) * stretch + 0.1, `Mole ${k} at ${x} m`));
    assert.ok(mole.fits(m, level));
  }
  assert.equal(Object.keys(seen.round).length, 6);
  for (const [k, n] of Object.entries(seen.round)) assert.ok(n > 60 && n < 145, `${k}: ${n} of 600`);
  assert.deepEqual(Object.keys(seen.zone).sort(), ['forecourt', 'oldstreet', 'road']);
  for (const [k, n] of Object.entries(seen.zone)) assert.ok(n > 150 && n < 255, `${k}: ${n} of 600`);
  assert.equal(Object.keys(seen.first).length, 8, 'every lamp of the three zones is somebody\'s first');
});

// ---- how they come ---------------------------------------------------------------------------------------------

test('how they come: along the whole way each is made where nobody sees the place, standing, at the distance its numbers say, never two of a kind, and each has been met by the end', () => {
  const met = { mole: 0, gong: 0, snuffer: 0 };
  let moles = 0;
  for (const seed of [4403, 4404, 4405, 4406]) {
    const s = town({ seed });
    s.start();
    s.run(2);
    assert.equal(s.born.length, 0, 'while the first shutter is down the director rests and nobody comes');
    s.open();
    const two = () => { for (const id of IDS) assert.ok(s.ctx.zombies.list.filter((z) => z.type === id).length <= 1); };
    s.along(75, { each: two });
    s.campaign.setDoor('gate', 4);
    s.along(40, { each: two });
    for (const b of s.born) {
      assert.equal(b.seen, false, `seed ${seed}: a ${b.type} came into view at ${b.x}, ${b.z}`);
      assert.equal(b.rise, false);
      if (b.type === 'gong') assert.ok(b.away > S.gong.sees, `the Gong-Beater ${b.away} m of way off`);
      else assert.ok(b.away >= S[b.type].band[0] || b.type === 'snuffer' && b.away >= CONFIG.campaign.director.spawn.entryClear, `seed ${seed}: a ${b.type} ${b.away} m of way off`);
    }
    const round = s.campaign.chapter.level.rounds.find((r) => r.id === s.row('gong').round);
    const g = s.born.find((b) => b.type === 'gong');
    assert.ok(g && g.metres >= round.metres[0] - S.gong.within && g.metres <= round.metres[1], 'the Gong-Beater, once the player is near its round');
    const first = s.born.find((b) => b.type === 'mole');
    assert.ok(first && first.metres >= 146, 'no Mole before the market');
    assert.ok(s.born.filter((b) => b.type === 'gong').length === 1 && s.born.filter((b) => b.type === 'snuffer').length === 1);
    const log = s.specials.log.filter((l) => l.id === 'mole');
    moles += log.length;
    for (let i = 1; i < log.length; i++) assert.ok(log[i].made - log[i - 1].end >= S.mole.every, `${log[i].made - log[i - 1].end} s between two Moles`);
    for (const id of IDS) met[id] += s.row(id).met > 0 ? 1 : 0;
  }
  assert.ok(moles >= 4, `${moles} Moles in four runs`);
  assert.ok(met.gong >= 3 && met.mole >= 3 && met.snuffer >= 3, JSON.stringify(met));
});

test('how they come: none while there are as many infected as there may be, no Mole in a hold or a rest, on the bridge or in a shelter; what the player has passed does not come', () => {
  only('mole', () => {
    const s = town({ seed: 4407 });
    s.start();
    s.open();
    const kind = s.ctx.zombieBrains.mole;
    const facts = { metres: 300, zone: 'forecourt', clock: 100, time: 100, state: 'quiet', resting: false };
    s.stand(0, -250);
    s.campaign.setDoor('gate', 4);
    const asks = (more) => { let n = 0; for (let i = 0; i < 40; i++) if (kind.due({ ...facts, ...more })) n++; return n; };
    assert.ok(asks({}) > 0);
    for (const no of [{ state: 'hold' }, { resting: true }, { zone: 'bridge' }, { zone: 'shelterB' }, { metres: 100 }]) assert.equal(asks(no), 0, JSON.stringify(no));
  });
  only('gong', () => {
    const s = town({ seed: 4407 });
    s.start();
    s.open();
    s.stand(12, -140);                             // the market: past every round of Old Street
    s.run(3);
    assert.equal(s.born.length, 0, 'the Gong-Beater of a street that lies behind');
    const cap = CONFIG.campaign.aliveCap;
    CONFIG.campaign.aliveCap = 0;
    try { s.stand(0, -55); s.run(2); assert.equal(s.born.length, 0, 'no room for one more'); } finally { CONFIG.campaign.aliveCap = cap; }
    s.run(1);
    assert.equal(s.born.length, 1);
  });
});

test('the Gong-Beater is made on the first place of its round, going its way, that nobody sees and that is farther off than it sees itself', () => {
  only('gong', () => {
    const s = town({ seed: 4407 });
    s.start();
    s.open();
    const road = s.campaign.part('road');
    const kind = s.ctx.zombieBrains.gong;
    const level = s.campaign.chapter.level;
    const facts = { metres: 100, zone: 'oldstreet', clock: 60, time: 60, state: 'quiet', resting: false };
    const start = { x: 0, z: 0 };
    const near = (q) => road.survivors.some((b) => Math.hypot(b.x - q.x, b.z - q.z) <= S.gong.sees);
    const seen = (q) => road.spawns.seen(q.x, q.z, road.survivors);
    const passed = { seen: 0, near: 0 };           // first places it was not made on, and which of the two rules alone said so
    let made = 0;
    for (const [x, z] of [[0, -80], [-12, -85], [-8, -100]]) {
      s.stand(x, z);
      for (const round of level.rounds) for (const way of [1, -1]) for (let from = 0; from < round.length; from += 6) {
        kind.enter({ round: round.id, from, way, dead: false });
        const at = kind.due(facts);
        if (!at) continue;
        made++;
        assert.ok(!seen(at) && !near(at), `${round.id} from ${from} m, way ${way}: (${at.x}, ${at.z})`);
        placeOnRound(round.path, from, start);
        if (seen(start) && !near(start)) passed.seen++;
        if (!seen(start) && near(start)) passed.near++;
      }
    }
    assert.ok(made > 60 && passed.seen > 3 && passed.near > 3, `${made} made, ${JSON.stringify(passed)}`);
  });
});

test('the Lamp-Snuffer of a zone behind a shut gate waits until a way leads there', () => {
  only('snuffer', () => {
    const s = town({ seed: 4404 });
    s.start();
    assert.equal(s.row('snuffer').zone, 'forecourt', 'this seed\'s zone');
    s.open();
    s.stand(0, -226);
    s.run(3);
    assert.equal(s.born.length, 0);
    s.campaign.setDoor('gate', 4);
    s.run(1);
    assert.equal(s.born.length, 1);
    assert.ok(s.born[0].z < -233, 'beyond the gate');
  });
});

// ---- how they go, and what is told -----------------------------------------------------------------------------

test('how they go: killed (its event says by what), of its own accord, or left behind; the row and the log say which', () => {
  only('gong', () => {
    const s = town({ seed: 4408 });
    s.start();
    s.open();
    s.stand(0, -55);
    s.run(1);
    const z = s.specials.alive('gong');
    assert.ok(z);
    s.ctx.zombies.damage(z, 500, { source: 'bullet', headshot: true, weaponId: 'pistol', point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
    const said = s.of('campaign:special:gong').filter((e) => e.phase === 'dead');
    assert.deepEqual(said.map((e) => [e.phase, e.by]), [['dead', { source: 'bullet', weapon: 'pistol', headshot: true }]]);
    assert.ok(Number.isFinite(said[0].x) && Number.isFinite(said[0].z));
    s.run(20);
    assert.equal(s.born.length, 1, 'dead, it does not come again');
    const row = s.row('gong');
    assert.deepEqual([row.made, row.dead, row.left, row.behind, row.alive, row.killed], [1, 1, 0, 0, false, true]);
    assert.deepEqual([s.specials.log[0].how, s.specials.log[0].by.weapon], ['dead', 'pistol']);
  });
  only('gong', () => {
    const s = town({ seed: 4408 });
    s.start();
    s.open();
    s.stand(0, -55);
    s.run(1);
    assert.ok(s.specials.alive('gong'));
    s.stand(12, -200);
    s.run(CONFIG.campaign.director.behind.unseen + 1);
    assert.equal(s.specials.alive('gong'), null);
    assert.equal(s.row('gong').behind, 1);
    assert.equal(s.ctx.zombies.count, 0);
    assert.deepEqual(s.of('campaign:cull').map((e) => [e.why, e.type]), [['behind', 'gong']]);
    assert.equal(s.specials.store().gong.dead, false, 'a new try meets it again');
  });
});

test('for tools: make() puts one at a place at once, seen or not; it is not counted, takes nothing from the plan, and there is never a second', () => {
  const s = town({ seed: 4409 });
  s.start();
  const plans = s.specials.store();
  for (const id of IDS) {
    const z = s.specials.make(id, 3, -20);
    assert.ok(z && z.alive && z.type === id);
    assert.deepEqual([z.pos.x, z.pos.z], [3, -20]);
    assert.equal(s.specials.make(id, 3, -20), null, 'one of a kind');
    s.ctx.zombies.damage(z, 999, { source: 'bullet', headshot: true, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
    if (id === 'mole') { assert.ok(z.alive, 'in the ground nothing hits it'); s.ctx.zombies.remove(z); s.run(STEP); }
    assert.equal(s.specials.alive(id), null);
    assert.deepEqual([s.row(id).made, s.row(id).dead, s.row(id).left], [0, 0, 0], id);
  }
  assert.deepEqual(s.specials.store(), plans);
  assert.throws(() => s.specials.make('walker', 0, 0), /no special infected "walker"/);
});

// ---- each walks ----------------------------------------------------------------------------------------------------

test('the Mole: its heap travels at 6 m/s with nothing of it above the ground, it comes up where a survivor stood, is open to fire for its seconds, sinks and is gone', () => {
  only('mole', () => withSpecials({ mole: { again: 0 } }, () => {
    const s = town({ seed: 4410 });
    s.start();
    s.campaign.part('squad').guns.think = () => ({ target: null, reloading: 0 });      // nobody fires at it
    s.open();
    s.stand(0, -28);
    const z = s.specials.make('mole', 0, -48);
    assert.deepEqual(s.of('campaign:special:mole').map((e) => [e.phase, typeof e.whom]), [['dig', 'string']]);
    const at = { up: null, down: null, gone: null };
    let fastest = 0;
    let travelled = 0;
    let ring = null;
    let t = 0;
    s.run(12, () => {
      t += STEP;
      if (s.specials.alive('mole') !== z) { if (at.gone === null) at.gone = t; return; }
      const m = z.mind;
      if (m.own.phase === 'dig') {
        assert.ok(m.under, 'nothing of it shows');
        assert.equal(m.heap, S.mole.heap);
        const d = Math.hypot(z.pos.x - z.prevX, z.pos.z - z.prevZ);
        travelled += d;
        fastest = Math.max(fastest, d / STEP);
      } else if (m.own.phase === 'crack') {
        // Whom it came for is not there when the ring closes.
        const b = m.own.whom === 0 ? s.player : s.mates()[m.own.whom - 1];
        if (!ring) ring = { x: b.pos.x, z: b.pos.z };
        b.pos.set(m.own.x + S.mole.escape + 0.1, 0, m.own.z);
      } else if (at.up === null) {
        at.up = t;
        const off = Math.hypot(ring.x - z.pos.x, ring.z - z.pos.z);
        assert.ok(off < 0.2, `${off} m from where they stood`);
      }
      if (m.own.phase === 'down' && at.down === null) at.down = t;
    });
    assert.ok(travelled > 10 && fastest > 5.5 && fastest <= Z.mole.speed + 0.1, `${travelled.toFixed(1)} m, ${fastest.toFixed(2)} m/s at most`);
    assert.ok(Math.abs(at.down - at.up - S.mole.rise - S.mole.exposed) < 0.1, `up for ${(at.down - at.up).toFixed(2)} s`);
    assert.ok(at.gone - at.down < S.mole.sink + 0.1);
    assert.equal(s.ctx.zombies.count, 0);
  }));
});

test('the Mole digs for the one who stands farthest from the others: not for one who is down, nor for one who is held; when there is nobody it goes', () => {
  only('mole', () => {
    const s = town({ seed: 4410 });
    s.start();
    s.open();
    const whom = (change) => {
      s.stand(0, -28);
      const bodies = [s.player, ...s.mates()];
      for (const b of bodies) { b.held = false; b.downed = false; }
      s.player.pos.set(0, 0, -30);                 // the player 3 m ahead of the others, who stand 2 m one behind the other
      s.mates().forEach((m, i) => m.pos.set(0, 0, -27 + 2 * i));
      change(bodies);
      s.campaign.part('road').step(STEP);
      const z = s.specials.make('mole', 0, -50);
      const said = s.of('campaign:special:mole').at(-1).whom;
      s.ctx.zombies.remove(z);
      s.run(STEP);
      return said;
    };
    const [, second, third] = s.mates().map((m) => m.id);
    assert.equal(whom(() => {}), 'you');
    assert.equal(whom(([you]) => { you.held = true; }), third, 'of those who stand alike the rearmost');
    assert.equal(whom(([you]) => { you.downed = true; }), third);
    assert.equal(whom(([you, , , last]) => { you.held = true; last.downed = true; }), second);
    assert.equal(whom((all) => { for (const b of all) b.held = true; }), null);
    // Nobody to take: it waits a moment in the ground and is gone, and was never up.
    const z = s.specials.make('mole', 0, -50);
    let up = false;
    s.run(6, () => { for (const b of [s.player, ...s.mates()]) b.held = true; if (s.specials.alive('mole') === z && !z.mind.under) up = true; });
    assert.equal(up, false);
    assert.equal(s.specials.alive('mole'), null);
  });
});

test('the Mole never digs under the bridge or a shelter: at their edge it waits a moment and goes', () => {
  only('mole', () => {
    const s = town({ seed: 4411 });
    s.start();
    s.open();
    s.stand(0, -185);                              // on the bridge
    const z = s.specials.make('mole', 0, -160);
    s.run(8, () => { if (s.specials.alive('mole') === z) assert.notEqual(s.campaign.chapter.level.zoneAt(z.pos.x, z.pos.z).id, 'bridge'); });
    assert.equal(s.specials.alive('mole'), null);
  });
});

test('the Gong-Beater walks each of its rounds, every corner of it, either way about, at its own pace, and nothing holds it up', () => {
  for (const id of ['west', 'east', 'street']) for (const way of [1, -1]) only('gong', () => withSquad({ armed: 0 }, () => {
    const s = town({ seed: 4412 });
    s.start();
    s.ctx.zombieBrains.gong.enter({ round: id, from: 40, way, dead: false });
    s.open();
    s.stand(0, -58);
    s.run(1);
    const z = s.specials.alive('gong');
    assert.ok(z, `${id}, way ${way}`);
    const plan = s.specials.store().gong;
    assert.deepEqual([plan.round, plan.way], [id, way]);
    const round = s.campaign.chapter.level.rounds.find((r) => r.id === plan.round);
    const path = round.path;
    const reached = [];
    let last = z.mind.own.corner;
    let off = 0;
    s.stand(0, -45);                               // out of its way
    s.run(round.length / Z.gong.speed + path.length * (S.gong.wait + 1.5), () => {
      const corner = z.mind.own.corner;
      if (corner !== last) { reached.push(last); last = corner; }
      // Never far from the line of its round.
      let d = Infinity;
      for (let k = 0; k < path.length; k++) {
        const a = path[k];
        const b = path[(k + 1) % path.length];
        const l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
        const u = Math.max(0, Math.min(1, ((z.pos.x - a.x) * (b.x - a.x) + (z.pos.z - a.z) * (b.z - a.z)) / l2));
        d = Math.min(d, Math.hypot(a.x + (b.x - a.x) * u - z.pos.x, a.z + (b.z - a.z) * u - z.pos.z));
      }
      off = Math.max(off, d);
    });
    assert.equal(s.specials.store().gong.way, way, `${id}: it never stood against anything`);
    assert.ok(off < 0.8, `${plan.round}: ${off.toFixed(2)} m off its round`);
    assert.ok(reached.length >= path.length, `${plan.round}: ${reached.length} corners of ${path.length} in one time round`);
    for (let i = 1; i < reached.length; i++) assert.equal(reached[i], (reached[i - 1] + plan.way + path.length) % path.length, 'corner after corner, one way about');
    assert.ok(s.ctx.zombies.list[0] === z && z.mind.apart && z.mind.shy);
    assert.equal(s.campaign.part('road').snapshot().awake, 0, 'and the director does not count it among the awake');
  }));
});

test('a save that knows the round of the street as it was before, 62 m long, is taken as it is, wherever on it the Gong-Beater began', () => {
  only('gong', () => {
    const s = town({ seed: 4412 });
    s.start();
    const { gong } = s.ctx.zombieBrains;
    const { level } = s.campaign.chapter;
    for (const from of [0, 30, 61]) assert.equal(gong.fits({ round: 'street', from, way: -1, dead: false }, level), true, `from ${from} m`);
    assert.equal(gong.fits({ round: 'street', from: 86, way: 1, dead: false }, level), false, 'a place beyond its end is none of it');
    assert.equal(gong.fits({ round: 'square', from: 0, way: 1, dead: false }, level), false);
  });
});

test('the Gong-Beater turns back where something holds it up, and goes its round the other way', () => {
  only('gong', () => withSquad({ armed: 0 }, () => {
    const s = town({ seed: 4412 });
    s.start();
    s.open();
    s.stand(0, -58);
    s.run(1);
    s.stand(0, -45);
    const z = s.specials.alive('gong');
    const way = s.row('gong').way;
    const n = s.campaign.chapter.level.rounds.find((r) => r.id === s.row('gong').round).path.length;
    s.run(1, () => { if (z.mind.own.wait > 0) z.mind.own.wait = 0; });
    const corner = z.mind.own.corner;
    const { x, z: zz } = z.pos;
    let t = 0;
    while (s.row('gong').way === way && t < 6) { s.step(); s.ctx.zombies.tools.place(z, x, zz); t += STEP; }
    assert.ok(t > 2 && t < 3, `${t.toFixed(2)} s against it`);
    assert.equal(z.mind.own.corner, (corner - way + n) % n, 'back to the corner it came from');
    assert.equal(s.specials.store().gong.way, -way, 'and a new try finds it going that way');
  }));
});

test('the director counts the Lamp-Snuffer among the awake, and neither the Gong-Beater on its round nor the Mole', () => {
  const s = town({ seed: 4412 });
  s.start();
  s.open();
  const director = s.campaign.part('road').director;
  let facts = null;
  const update = director.update;
  director.update = (dt, inputs) => { facts = { awake: inputs.awake, alive: inputs.alive }; return update(dt, inputs); };
  for (const [id, awake] of [['mole', 0], ['gong', 0], ['snuffer', 1]]) {
    for (const z of [...s.ctx.zombies.list]) s.ctx.zombies.remove(z);
    s.run(STEP);
    const z = s.specials.alive(id) || s.specials.make(id, 0, -110);
    assert.ok(z, id);
    s.campaign.part('road').step(STEP);
    assert.deepEqual(facts, { awake, alive: s.ctx.zombies.count }, id);
  }
});

test('the Lamp-Snuffer runs to its lamps in the order of its plan, stands a strike at each, runs home and is gone unseen', () => {
  only('snuffer', () => withSquad({ armed: 0 }, () => {
    const s = town({ seed: 4403 });
    s.start();
    assert.equal(s.row('snuffer').zone, 'road');
    const order = s.row('snuffer').lamps;
    s.open();
    s.stand(0, -20);
    s.run(1);
    const z = s.specials.alive('snuffer');
    assert.ok(z);
    z.health = 1e6;                                // whatever the companions make of it
    const lamps = s.campaign.chapter.level.lamps;
    const strikes = [];
    let on = 0;
    s.run(60, () => {
      if (s.specials.alive('snuffer') !== z) return;
      if (z.mind.own.phase === 'strike') {
        if (on === 0) strikes.push({ lamp: z.mind.own.lamp, d: Math.hypot(lamps[z.mind.own.lamp].x - z.pos.x, lamps[z.mind.own.lamp].z - z.pos.z), t: 0 });
        on = 1;
        strikes[strikes.length - 1].t += STEP;
      } else on = 0;
    });
    assert.deepEqual(strikes.map((k) => k.lamp), order);
    for (const k of strikes) {
      assert.ok(k.d <= S.snuffer.reach + 0.05, `${k.d.toFixed(2)} m from its lamp`);
      assert.ok(Math.abs(k.t - S.snuffer.strike) < 0.1, `${k.t.toFixed(2)} s at it`);
    }
    assert.equal(s.specials.alive('snuffer'), null, 'gone within the minute');
    assert.deepEqual([s.row('snuffer').left, s.row('snuffer').done, s.row('snuffer').made], [1, true, 1]);
  }));
});

test('the Lamp-Snuffer runs home to a yard a way leads to: never to one behind the shut gate; when there is none it goes from where it stands', () => {
  only('snuffer', () => withSquad({ armed: 0 }, () => {
    const s = town({ seed: 4403 });
    s.start();
    s.open();
    s.stand(0, -20);
    const entry = s.campaign.chapter.level.spots.entry;
    const as = entry.slice();
    const goes = (list) => {
      entry.splice(0, entry.length, ...list);
      const old = s.specials.alive('snuffer');
      if (old) { s.ctx.zombies.remove(old); s.run(STEP); }
      s.stand(0, -20);
      const z = s.specials.alive('snuffer') || s.specials.make('snuffer', 0, -14);
      z.health = 1e6;
      z.mind.own.phase = 'home';
      z.mind.own.home = null;
      const from = { x: z.pos.x, z: z.pos.z };
      s.step();
      const home = { ...z.mind.own.home };
      s.run(1);
      return { home, from, went: Math.hypot(z.pos.x - from.x, z.pos.z - from.z) };
    };
    const beyond = as.filter((e) => e.zone === 'forecourt');
    try {
      const a = goes([...beyond, ...as.filter((e) => e.zone !== 'forecourt')]);
      assert.ok(a.home.z > -233 && as.some((e) => e.x === a.home.x && e.z === a.home.z), `(${a.home.x}, ${a.home.z})`);
      assert.ok(a.went > 2, `${a.went.toFixed(1)} m in a second`);
      const b = goes(beyond);
      assert.ok(Math.hypot(b.home.x - b.from.x, b.home.z - b.from.z) < 0.5 && b.went < 0.5, 'no way out: it stays where it is');
    } finally { entry.splice(0, entry.length, ...as); }
  }));
});

test('the Lamp-Snuffer that has run home is there as long as somebody sees it', () => {
  only('snuffer', () => withSquad({ armed: 0 }, () => {
    const s = town({ seed: 4403 });
    s.start();
    s.open();
    s.stand(0, -20);
    const z = s.specials.alive('snuffer') || s.specials.make('snuffer', 0, -40);
    z.health = 1e6;
    // (From its last lamp on: with nobody near when the hook comes down it would be gone in that second.)
    s.run(40, () => { if (z.mind && z.mind.own.phase !== 'home' && z.mind.own.turn < S.snuffer.lamps - 1) s.stand(0, -20); else if (z.mind) s.stand(z.pos.x + 2, z.pos.z); });
    assert.equal(s.specials.alive('snuffer'), z, 'the player walks beside it');
    const home = z.mind.own.home;
    assert.ok(Math.hypot(home.x - z.pos.x, home.z - z.pos.z) < 2, 'at home');
    s.stand(0, -20);
    s.run(1);
    assert.equal(s.specials.alive('snuffer'), null);
  }));
});

// ---- the checkpoint --------------------------------------------------------------------------------------------------

/** Walks a page to the market's checkpoint; what it stored is in `storage`. */
function toMarket(storage, seed, before) {
  const s = town({ seed, guns: true, storage });
  s.start();
  if (before) before(s);
  s.open();
  s.stand(18, -159);
  s.along(4);
  assert.equal(save.readCheckpoint().id, 'market');
  return s;
}

test('the checkpoint keeps the plans as they stand: a new try has the same round and zone, no dead Gong-Beater and no Mole more; the save stays small', () => {
  const storage = storageStandIn();
  const s = toMarket(storage, 4416, (page) => {
    const kind = page.ctx.zombieBrains;
    kind.gong.gone(null, 'dead', false);
    kind.mole.gone(null, 'left', false);
  });
  const kept = save.readCheckpoint().specials;
  assert.deepEqual(kept, s.specials.store());
  assert.equal(kept.gong.dead, true);
  assert.equal(kept.mole.at.length, S.mole.count - 1);
  assert.ok(storage.getItem(save.SAVE_KEY).length < 4096, `${storage.getItem(save.SAVE_KEY).length} characters`);
  const again = town({ seed: 4417, guns: true, storage });
  again.start({ resume: true });
  assert.deepEqual(again.specials.store(), kept);
  assert.equal(again.row('gong').killed, true);
  // The same line of play begun again from the start has a fresh draw.
  again.start();
  assert.equal(again.specials.store().gong.dead, false);
  assert.equal(again.specials.store().mole.at.length, S.mole.count);
});

test('a checkpoint without the plans, with damaged ones or with those of another level starts, with a fresh draw of all three', () => {
  const storage = storageStandIn();
  toMarket(storage, 4418);
  const good = JSON.parse(storage.getItem(save.SAVE_KEY));
  const draws = [
    ['none', (c) => { delete c.specials; }, false],
    ['no object', (c) => { c.specials = 7; }, false],
    ['a name nobody has', (c) => { c.specials.digger = { at: [] }; }, false],
    ['a way that is none', (c) => { c.specials.gong.way = 0; }, false],
    ['a Mole at no place', (c) => { c.specials.mole.at = ['far']; }, false],
    ['a round of another level', (c) => { c.specials.gong.round = 'harbour'; }, true],
    ['a lamp of another zone', (c) => { c.specials.snuffer.lamps[0] = 7; }, true],
    ['more Moles than there may be', (c) => { c.specials.mole.at = [150, 160, 170, 180]; }, true],
  ];
  for (const [what, change, reads] of draws) {
    const bad = structuredClone(good);
    bad.checkpoint.specials.gong.dead = true;      // what a fresh draw does not have
    change(bad.checkpoint);
    storage.setItem(save.SAVE_KEY, JSON.stringify(bad));
    const s = town({ seed: 4419, guns: true, storage });
    assert.equal(!!save.readCheckpoint().specials, reads, `${what}: what is read`);
    s.start({ resume: true });
    assert.equal(s.campaign.part('checkpoint').snapshot().resumed, true, `${what}: the checkpoint stands`);
    assert.equal(s.specials.store().gong.dead, false, `${what}: drawn afresh`);
    assert.ok(IDS.every((id) => s.ctx.zombieBrains[id].fits(s.specials.store()[id], s.campaign.chapter.level)), what);
  }
});

// ---- what the others know of them ---------------------------------------------------------------------------------------

test('held: a survivor who is held says so in the squad\'s rows and in the director\'s records, and is let go when the run is left', () => {
  const s = town({ seed: 4420 });
  s.start();
  assert.ok(s.campaign.snapshot().squad.every((row) => row.held === false));
  const mate = s.mates()[1];
  s.player.held = true;
  mate.held = true;
  s.run(STEP);
  assert.deepEqual(s.campaign.snapshot().squad.map((row) => row.held), [true, false, true, false]);
  assert.deepEqual(s.campaign.part('road').survivors.map((r) => r.held), [true, false, true, false]);
  s.campaign.leave();
  assert.equal(s.player.held, undefined);
  s.start();
  assert.ok(s.ctx.survivors.every((b) => b.held === false), 'and nobody begins a run held');
});

test('the companions leave the Gong-Beater alone: no gun is aimed at it, none is fired with it in the line, and it lives; at a Lamp-Snuffer they fire', () => {
  only('gong', () => {
    const s = town({ seed: 4420, guns: true });
    s.start();
    s.ctx.zombieBrains.gong.due = () => null;       // it is put there by hand
    s.open();
    s.stand(0, -20);
    const z = s.specials.make('gong', 0, -30);
    s.ctx.zombieBrains.gong.think = () => {};      // it stands where it is, in front of all four
    s.run(6, () => assert.ok(s.campaign.snapshot().squad.every((row) => row.target === null)));
    assert.equal(z.health, z.maxHealth);
    assert.equal(s.of('campaign:squad:fire').length, 0);
    // A walker straight behind it: whoever has the two in one line waits, and nobody strikes the one in front.
    const behind = s.spawnOne('walker', 0, -33);
    behind.speed = 0;
    s.run(6);
    assert.equal(z.health, z.maxHealth, 'not a round of theirs struck it');
  });
  only('snuffer', () => {
    const s = town({ seed: 4420, guns: true });
    s.start();
    s.open();
    s.stand(0, -20);
    s.specials.make('snuffer', 0, -30);
    s.run(6);
    assert.ok(s.of('campaign:squad:fire').length > 0);
  });
});
