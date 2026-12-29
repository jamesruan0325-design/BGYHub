// The three special infected where the road ends for them (src/campaign/specials.js, shut()), and the
// Lamp-Snuffer that the bus's hold asks for (src/campaign/bus.js; src/campaign/special/snuffer.js,
// call()): what is still about of the three when the hall's shutter comes down, and in a run taken up
// there; from where the yard's one comes and when it does not, what it does to the four lamps, the box
// on the hall's wall and the clock meanwhile, what a dark yard changes about who comes, and what is left
// of all that when the bus has gone, when a try is lost, and on the page. The stage is
// tools/lib/yard-stage.js: the real campaign in Node.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { stage, noLead, withSquad, storageStandIn, NORTH, STEP } from '../tools/lib/squad-stage.js';
import { yard, hall, dress } from '../tools/lib/yard-stage.js';

const save = await import('../src/campaign/save.js');
const coach = await import('../src/campaign/coach.js');
const { createSpawns } = await import('../src/campaign/spawns.js');
const C = CONFIG.campaign;
const R = C.rules;
const B = C.bus;
const D = C.director;
const N = C.specials.snuffer;
const THREE_OF_THEM = ['mole', 'gong', 'snuffer'];

/** (The companions fire, and hit nothing.) */
const inYard = (name, scene, squad = { hit: [[0, 0]] }) => test(name, () => yard(() => noLead(() => withSquad(squad, scene))));
/** Of the horde only the three are made, and whom a scene makes itself. */
function onlyThree(s) {
  s.ctx.zombies.spawn = (type, ...how) => (THREE_OF_THEM.includes(type) ? s.spawnOne(type, ...how) : null);
  s.specials = s.part('specials');
  s.lamp = (phase) => s.of('campaign:special:lamp').filter((e) => !phase || e.phase === phase);
  s.lampRow = () => s.snap().specials.snuffer;
  s.burning = () => s.campaign.chapter.level.lamps.map((l, i) => i).filter((i) => s.campaign.chapter.level.lamps[i].zone === 'yard' && s.campaign.chapter.world.lampHeads[i].lit);
  return s;
}
/** The squad in the waiting hall, come in from the forecourt, its south shutter still up, the player at its chain. */
function arriving({ seed = 1, storage = storageStandIn() } = {}) {
  const s = onlyThree(dress(stage({ guns: true, horde: false, storage, seed }), storage));
  s.start();
  for (const id of ['shutterA', 'gate']) s.campaign.setDoor(id, s.campaign.chapter.level.doors[id].steps);
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', open: true });
  s.brains = s.ctx.zombieBrains;
  // (Nobody comes by a plan while the squad arrives: the scenes make whom they need.)
  s.asked = { mole: 0, gong: 0, snuffer: 0 };
  s.may = false;
  for (const id of THREE_OF_THEM) { const { due } = s.brains[id]; s.brains[id].due = function count(facts) { s.asked[id] += 1; return s.may ? due.call(this, facts) : null; }; }
  const { chain } = s.campaign.chapter.level.doors.shutterB;
  s.part('gate').through = () => true;           // (they are put beyond the gate, not led through it)
  for (const cp of s.campaign.chapter.level.checkpoints.slice(1, -1)) { s.put(cp.x, cp.z - 4, NORTH); s.run(0.1); }
  s.inside = () => { s.put(chain.stand.x, chain.stand.z, NORTH); s.mates().forEach((m, i) => m.pos.set(-1 + i, 0, -278)); };
  s.inside();
  s.run(0.3);
  /** The south shutter comes down by its chain. */
  s.shut = () => { s.st.use = true; s.run(R.chainTime + 0.1); s.st.use = false; assert.equal(s.campaign.chapter.level.doors.shutterB.step, 0, 'the shutter is down'); };
  return s;
}

// ---- where the road ends ------------------------------------------------------------------------------------

inYard('the shutter behind the squad: whatever lives of the three outside is gone, without a corpse and without a kill; and what they had going ends there', () => {
  const s = arriving();
  const { level, world } = s.campaign.chapter;
  const lamps = level.snuff.find((z) => z.zone === 'forecourt').lamps;
  s.brains.snuffer.enter({ zone: 'forecourt', lamps: lamps.slice(), out: lamps.slice(0, 2), done: false });
  assert.equal(s.specials.dark(0, -262), true, 'the forecourt lies dark');
  const kills = s.of('zombie:killed').length;
  for (const [id, x, z] of [['mole', 4, -256], ['gong', 0, -250], ['snuffer', -8, -262]]) assert.ok(s.specials.make(id, x, z), id);
  s.shut();
  assert.deepEqual(THREE_OF_THEM.map((id) => s.specials.alive(id)), [null, null, null]);
  assert.deepEqual(s.specials.log.map((e) => e.how), ['behind', 'behind', 'behind']);
  assert.equal(s.of('zombie:killed').length, kills);
  assert.ok(lamps.every((i) => level.lamps[i].dead || (world.lampHeads[i].lit && world.lampHeads[i].flicker === 1)), 'the lamps outside burn');
  assert.deepEqual([s.lampRow().out, s.lampRow().box, s.specials.dark(0, -262)], [[], null, false]);
  assert.ok(s.ctx.survivors.every((b) => !b.held), 'nobody is held');
  // What the hall keeps is what is left then: nothing.
  s.run(0.5);
  const kept = save.readCheckpoint();
  assert.equal(kept.id, 'hall');
  assert.deepEqual([kept.specials.snuffer.out, kept.specials.snuffer.done], [[], true]);
});

inYard('one that has come into the hall with the squad is there still when the shutter is down, and is shot like anything else', () => {
  const s = arriving();
  const z = s.specials.make('snuffer', 1, -276);
  z.def = { ...z.def, speed: 0 };
  s.shut();
  assert.equal(s.specials.alive('snuffer'), z);
  s.ctx.zombies.damage(z, 1e6, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  assert.deepEqual([s.specials.alive('snuffer'), s.specials.log[0].how], [null, 'dead']);
});

inYard('an alarm ends at the shutter: nobody it still calls comes any more', () => {
  const play = (shut) => {
    const s = arriving();
    s.ctx.zombies.spawn = s.spawnOne;
    const came = () => s.of('campaign:spawn').filter((e) => e.why === 'gong').length;
    const z = s.specials.make('gong', 0, -250);
    // (Its alarm is one stroke from done.)
    Object.assign(z.mind.own, { doing: 'alarm', strokes: C.specials.gong.alarm.strokes - 1, beat: 0, next: z.mind.own.beats, by: 'seen' });
    assert.ok(s.until(() => s.of('campaign:special:gong').some((e) => e.phase === 'alarm'), 8) < Infinity, 'it rings');
    if (shut) s.shut(); else { s.put(0, -277, NORTH); s.run(R.chainTime + 0.1); }      // (whoever stands still at a chain works it)
    const was = came();
    s.run(C.specials.gong.alarm.every + 8);
    return came() - was;
  };
  assert.ok(play(false) > 0, 'with the shutter up they come');
  assert.equal(play(true), 0);
});

inYard('nor does one that rings in the hall itself, shut in with the squad, call anybody through a shutter that is down', () => {
  const s = arriving();
  const calls = [];
  const { spawns } = s.part('road');
  const { take } = spawns;
  spawns.take = (orders) => { calls.push(...orders.filter((o) => o.why === 'gong' && o.kind === 'spawn')); return take.call(spawns, orders); };
  try {
    const z = s.specials.make('gong', 1, -276);
    z.def = { ...z.def, speed: 0 };
    Object.assign(z.mind.own, { doing: 'alarm', strokes: C.specials.gong.alarm.strokes - 1, beat: 0, next: z.mind.own.beats, by: 'seen' });
    assert.ok(s.until(() => calls.length > 0, 8) < Infinity, 'it rings, and calls');
    s.shut();
    assert.equal(s.specials.alive('gong'), z, 'it is there still');
    const was = calls.length;
    s.run(C.specials.gong.alarm.every * 2);
    assert.equal(calls.length, was);
  } finally { spawns.take = take; }
});

inYard('behind the shutter none of the three is looked for any more: not in the hall, not in the yard, not in a run that is taken up there; only the bus asks for one', () => {
  const s = arriving();
  s.may = true;
  s.asked = { mole: 0, gong: 0, snuffer: 0 };
  s.run(1);
  assert.ok(Object.values(s.asked).every((n) => n > 0), `before: ${JSON.stringify(s.asked)}`);
  s.shut();
  s.asked = { mole: 0, gong: 0, snuffer: 0 };
  s.go();
  s.run(10);
  assert.deepEqual(s.asked, { mole: 0, gong: 0, snuffer: 0 });
  // The page is closed and opened again, with plans in the store that were never played out.
  const v = JSON.parse(s.storage.getItem(save.SAVE_KEY));
  assert.equal(v.checkpoint.id, 'hall');
  assert.ok(v.checkpoint.specials.mole.at.length > 0, JSON.stringify(v.checkpoint.specials));
  const again = onlyThree(hall({ storage: s.storage }));
  const looked = [];
  for (const id of THREE_OF_THEM) { const { due } = again.ctx.zombieBrains[id]; again.ctx.zombieBrains[id].due = function told(facts) { looked.push(id); return due.call(this, facts); }; }
  again.go().run(5);
  assert.deepEqual(looked, [], 'nor in a run that begins in the hall');
  again.to('caught');
  assert.deepEqual([...new Set(looked)], ['snuffer']);
  assert.deepEqual(again.specials.log.map((e) => e.id), ['snuffer'], 'the bus\'s, and nobody else');
});

inYard('the Mole\'s three places lie on the road, one in each third of the way from the market to the hall, and none beyond', () => {
  const s = arriving();
  const { level } = s.campaign.chapter;
  assert.ok(level.length > level.paceLength + 30, 'the way goes on beyond the hall');
  for (const [draw, name] of [[() => 0.999, 'latest'], [() => 0, 'earliest']]) {
    const { at } = s.ctx.zombieBrains.mole.plan(draw, level);
    assert.equal(at.length, C.specials.mole.count);
    assert.ok(at.at(-1) < level.paceLength, `the ${name} last one at ${at.at(-1)} m, the hall at ${level.paceLength.toFixed(1)} m`);
  }
});

inYard('on the road before the hall every shutter and every gate leaves the three as they are', () => {
  const s = arriving();
  s.specials.make('snuffer', 0, -100);
  assert.equal(s.part('road').spawns.seen(0, -100, s.ctx.survivors.map((b) => ({ x: b.pos.x, z: b.pos.z, yaw: b.yaw, alive: true }))), false, 'far down the street, seen by nobody');
  for (const id of ['shutterA', 'gate']) { s.events.emit('campaign:door', { id, kind: 'shutter', step: 0, open: false }); assert.ok(s.specials.alive('snuffer'), id); }
});

// ---- the one the bus asks for ---------------------------------------------------------------------------------

/** The bus's clock has run so far that the Lamp-Snuffer is about to be asked for. */
const toTheCall = (s) => { s.go().to('trying'); assert.ok(s.until(() => s.bus().t >= B.snuffer - 0.05, 40) < Infinity); return s; };

inYard('it comes by one of the yard\'s own entries, unseen and not near anybody, whatever became of the one on the road; it puts out all four lamps, runs home, and none comes after it', () => {
  for (const seed of [1, 2, 3]) {
    const storage = storageStandIn();
    const s = onlyThree(hall({ seed, storage }));
    // (As the hall keeps it: the road's own is over with.)
    assert.equal(s.lampRow().done, s.lampRow().done);
    toTheCall(s);
    assert.equal(s.lampRow().alive, false);
    let made = null;
    s.ctx.events.on('zombie:spawn', () => {});
    assert.ok(s.until(() => { const z = s.specials.alive('snuffer'); if (z && !made) made = { x: z.pos.x, z: z.pos.z, t: s.bus().t, seen: s.part('road').spawns.seen(z.pos.x, z.pos.z, s.part('road').survivors), near: s.part('road').spawns.nearest(z.pos.x, z.pos.z, s.part('road').survivors) }; return made; }, 15) < Infinity, `seed ${seed}: it comes`);
    const entry = s.campaign.chapter.level.spots.entry.filter((e) => e.zone === 'yard' && Math.hypot(e.x - made.x, e.z - made.z) < 2.5);
    assert.ok(entry.length > 0, `made at ${made.x}, ${made.z}`);
    assert.ok(!made.seen && made.near >= D.spawn.entryClear, JSON.stringify(made));
    assert.ok(made.t - B.snuffer < 2, `at ${made.t}`);
    assert.ok(s.until(() => s.burning().length === 0, 60) < Infinity, 'all four are out');
    assert.ok(s.bus().t < B.open, `the last at ${s.bus().t.toFixed(1)} s of the clock`);
    assert.equal(s.lamp('out').length, 4);
    assert.equal(s.world().cabin, true, 'the bus is the one lit thing');
    s.until(() => s.bus().state === 'open', 60);
    assert.equal(s.specials.alive('snuffer'), null, 'it has run home');
    assert.equal(s.specials.log.length, 1);
  }
});

inYard('where it cannot come in a fair way it waits, and when the engine has caught before there was one it does not come at all', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  const was = D.spawn.entryClear;
  D.spawn.entryClear = 200;                      // no entry lies right
  try {
    s.until(() => s.bus().caught, 90);
    assert.equal(s.specials.log.length, 0, 'not from a hidden corner of the hall either');
  } finally { D.spawn.entryClear = was; }
  const { snuffer } = s.ctx.zombieBrains;
  const { due } = snuffer;
  let looked = 0;
  snuffer.due = (facts) => { looked += 1; return due.call(snuffer, facts); };
  s.run(15);
  assert.deepEqual([s.specials.log.length, s.lampRow().done, looked], [0, true, 0], 'and no place is looked for any more');
  assert.equal(s.burning().length, 4);
  // And with a place that comes free while the engine is still being started, it does.
  const t = onlyThree(hall());
  toTheCall(t);
  D.spawn.entryClear = 200;
  try { t.run(6); assert.equal(t.specials.log.length, 0); } finally { D.spawn.entryClear = was; }
  t.run(1);
  assert.equal(t.specials.log.length, 1);
});

inYard('killed, it leaves the lamps it has not been to; the box on the hall\'s wall lights the others, and whoever stands there does not stop the bus\'s clock; none comes a second time', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  assert.ok(s.until(() => s.lamp('out').length === 2, 60) < Infinity);
  const z = s.specials.alive('snuffer');
  s.ctx.zombies.damage(z, 1e6, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  assert.equal(s.burning().length, 2);
  const { box } = s.lampRow();
  assert.deepEqual([box.id, box.zone, box.out], ['yardFuse', 'yard', 2]);
  const f = s.campaign.chapter.level.fuses.find((one) => one.id === 'yardFuse');
  s.put(f.stand.x, f.stand.z, NORTH);
  const { t } = s.bus();
  const at = s.snap().time;
  const took = s.until(() => s.burning().length === 4, 10);
  assert.ok(took < R.fuseTime + 2 * N.relight + 0.5, `${took} s`);
  assert.ok(Math.abs((s.bus().t - t) - (s.snap().time - at)) < 0.05 && s.bus().waits === null, 'the clock ran all the while');
  assert.equal(s.lampRow().box, null);
  s.until(() => s.bus().state === 'open', 60);
  assert.equal(s.specials.log.length, 1);
});

inYard('whoever sits at the wheel is in nobody\'s way: it runs round a companion who stands before it, and not round who drives', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  const driver = s.mate(s.bus().driver);
  assert.deepEqual([driver.aboard, driver.alive], [true, false]);
  assert.ok(s.until(() => s.specials.alive('snuffer'), 10) < Infinity);
  const z = s.specials.alive('snuffer');
  s.until(() => z.pos.x < 21.6 && z.pos.x > -21.6, 5);       // out of the pocket
  /** That body two and a half metres before it, as it runs, for half a second: whom it goes round. */
  const before = (body) => {
    const was = body.pos.clone();
    const round = new Set();
    let { x, z: zz } = z.pos;
    s.run(0.5, () => {
      const d = Math.hypot(z.pos.x - x, z.pos.z - zz) || 1;
      body.pos.x = z.pos.x + ((z.pos.x - x) / d) * 2.5;
      body.pos.z = z.pos.z + ((z.pos.z - zz) / d) * 2.5;
      ({ x, z: zz } = z.pos);
      round.add(z.mind.own.round);
    });
    body.pos.copy(was);
    return [...round];
  };
  assert.deepEqual(before(driver), [-1]);
  const mate = s.mates().find((m) => m.alive);
  assert.ok(before(mate).includes(s.ctx.survivors.indexOf(mate)), 'somebody on their feet it goes round');
});

// ---- what a dark yard changes about who comes ------------------------------------------------------------------

inYard('with two lamps of the yard out the hold\'s infected may use an entry from nine metres, never one that is seen; not with fewer out, not while nobody has begun with the bus; and the Lamp-Snuffer itself keeps its twelve', () => {
  const s = onlyThree(hall());
  s.go();
  const road = s.part('road');
  const { level, fields } = s.campaign.chapter;
  const lamps = level.lamps.map((l, i) => i).filter((i) => level.lamps[i].zone === 'yard');
  const [a] = level.spots.entry.filter((e) => e.zone === 'yard' && e.x > 20 && e.z < -305);
  // Everybody in the mouth of the east pocket, ten and a half metres of path from an entry in it that none of them sees.
  const place = () => {
    for (let x = 22; x > 8; x -= 0.25) {
      s.put(x, a.z, NORTH);
      s.mates().forEach((m) => { m.pos.x = x; m.pos.z = a.z; });
      fields.place([s.player, ...s.mates()]);
      s.step();
      const d = road.spawns.nearest(a.x, a.z, road.survivors);
      if (d > 10 && d < 11 && !road.spawns.seen(a.x, a.z, road.survivors)) return true;
    }
    return false;
  };
  const used = (spawns, side = null) => { let n = 0; for (let k = 0; k < 300; k++) { const at = spawns.pickEntry(side, road.survivors, true); if (at && at.entry === a) n += 1; } return n; };
  const out = (n) => s.ctx.zombieBrains.snuffer.enter({ zone: 'yard', lamps: lamps.slice(), out: lamps.slice(0, n), done: true });
  assert.ok(place());
  out(2);
  assert.equal(used(road.spawns), 0, 'dark, and the bus stands as it stood');
  s.stand();
  s.use();
  assert.ok(place());
  out(1);
  assert.equal(used(road.spawns), 0, 'held, and one lamp out');
  out(2);
  assert.ok(used(road.spawns) > 20, `held and dark: ${used(road.spawns)} of 300`);
  assert.equal(used(road.spawns, 'ahead'), 0, 'an entry that is looked for on a side keeps its twelve metres');
  const own = createSpawns(level, fields, D, mulberry32(1), { sight: road.sight, dark: (x, z) => s.specials.dark(x, z) });
  assert.equal(used(own), 0, 'and so has whoever looks for one without the rule: the Lamp-Snuffer');
  const watched = createSpawns(level, fields, D, mulberry32(1), { sight: () => true, darkEntry: () => true });
  assert.equal(used(watched), 0, 'one that is seen is used by nobody');
});

// ---- the bots ---------------------------------------------------------------------------------------------------

inYard('a bot that fights lights the yard it holds, across all of it, in a moment without anybody near; not one that only walks, and not once the engine runs', () => {
  const play = ({ kind = 'shooter', state = 'trying', near = false }) => {
    const s = onlyThree(hall());
    s.ctx.campaign = s.campaign;
    s.go().to(state);
    const lamps = s.campaign.chapter.level.lamps.map((l, i) => i).filter((i) => s.campaign.chapter.level.lamps[i].zone === 'yard');
    s.ctx.zombieBrains.snuffer.enter({ zone: 'yard', lamps: lamps.slice(), out: lamps.slice(), done: true });
    s.stand();
    // (Awake, about ten metres off, and nobody can hurt them: on every side, for the bot knows only of those it has
    // seen, and which way it looks as it takes what lies in the yard is not the same twice.)
    if (near) for (const [x, z] of [[4.4, -299], [-4, -302], [12, -302], [-6, -309.4]]) { const w = s.spawnOne('walker', x, z); w.def = { ...w.def, speed: 0 }; w.health = 1e9; }
    s.campaign.botKind = kind;
    let went = false;
    let far = 0;
    const ground = s.part('bus').place;
    for (let i = 0; i < 18 / STEP; i++) {
      s.campaign.bot(STEP);
      s.step();
      went = went || s.campaign.botStats.habit === 'fuse';
      far = Math.max(far, Math.hypot(s.player.pos.x - ground.x, s.player.pos.z - ground.z));
    }
    return { lit: s.burning().length, went, far };
  };
  const one = play({});
  assert.deepEqual([one.lit, one.went], [4, true], JSON.stringify(one));
  assert.ok(one.far > 24, 'the box is across the yard');
  assert.deepEqual([play({ kind: 'idle' }).lit, play({ state: 'caught' }).went, play({ near: true }).went], [0, false, false]);
});

// ---- what is told of it ----------------------------------------------------------------------------------------

inYard('three first-time lines due within ten seconds of the hand on the door: the bus, a friend on the ground, a lamp that goes out; each once, one at a time, with its gap, and each while it is true', () => {
  const storage = storageStandIn();
  const { COACH_LINES } = coach;
  storage.setItem(save.SAVE_KEY, JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => !['bus', 'lift', 'lamps'].includes(id)) }));
  const s = onlyThree(hall({ storage }));
  const was = B.snuffer;
  B.snuffer = 1;                        // (it is asked for half a minute into the hold: here at once)
  try {
    const up = [];
    const watch = () => {
      const { coach: c, time } = s.snap();
      const last = up[up.length - 1];
      if (c.line && (!last || last.id !== c.line || last.to !== null)) up.push({ id: c.line, from: time, to: null });
      else if (!c.line && last && last.to === null) last.to = time;
    };
    s.go();
    s.use(undefined, 'zhou');
    const from = s.snap().time;
    s.fell(s.mate('hui'));
    for (let i = 0; i < 45 * 60; i++) { s.mate('hui').pos.set(16, 0, -297); s.rec('hui').bar = 20; s.step(); watch(); }
    const out = s.lamp('out');
    assert.ok(out.length > 0 && s.of('campaign:squad:down').length > 0, 'a lamp went out and she fell');
    assert.deepEqual(up.map((u) => u.id).sort(), ['bus', 'lamps', 'lift'], JSON.stringify(up));
    for (let i = 1; i < up.length; i++) assert.ok(up[i].from - up[i - 1].to >= C.coach.gap - 0.05, JSON.stringify(up));
    assert.ok(up.at(-1).from - from < 40, JSON.stringify(up));
    assert.ok(JSON.parse(storage.getItem(save.SAVE_KEY)).taught.length === COACH_LINES.length);
  } finally { B.snuffer = was; }
}, { hit: [[0, 0]], liftFriendDelay: 1e9 });       // (nobody but the player would lift her)

// ---- what is left of it ----------------------------------------------------------------------------------------

inYard('a try lost in the yard begins again with four lamps lit, and the next hold has its own Lamp-Snuffer', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  assert.ok(s.until(() => s.lamp('out').length === 2, 60) < Infinity);
  s.campaign.fail();
  s.start({ resume: true });
  s.step();
  assert.deepEqual([s.burning().length, s.lampRow().out, s.lampRow().box, s.specials.alive('snuffer')], [4, [], null, null]);
  toTheCall(s);
  assert.ok(s.until(() => s.specials.alive('snuffer'), 15) < Infinity);
});

inYard('with lamps out and nobody at the box: whoever gets into the bus is asked for nothing any more', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  assert.ok(s.until(() => s.lamp('out').length === 3, 60) < Infinity);
  const z = s.specials.alive('snuffer');
  s.ctx.zombies.damage(z, 1e6, { source: 'bullet', headshot: false, point: z.pos.clone(), dir: { x: 0, y: 0, z: -1 } });
  s.until(() => s.bus().state === 'open', 90);
  assert.equal(s.lampRow().box.id, 'yardFuse', 'before the door it is wanted');
  s.to('leaving');
  assert.equal(s.part('bus').safe, true);
  assert.deepEqual([s.burning().length, s.lampRow().box], [1, null]);
});

inYard('the run is over while the lamps come on again one after the other: all of them burn at once, and none stutters on behind the screen', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  assert.ok(s.until(() => s.lamp('out').length === 3, 60) < Infinity);
  const f = s.campaign.chapter.level.fuses.find((one) => one.id === 'yardFuse');
  s.put(f.stand.x, f.stand.z, NORTH);
  assert.ok(s.until(() => s.lampRow().box === null, 8) < Infinity, 'the switch is thrown');
  assert.ok(s.burning().length < 4, 'and they come one after the other');
  s.campaign.finish();
  const { level, world } = s.campaign.chapter;
  assert.equal(s.burning().length, 4);
  assert.deepEqual(level.lamps.map((l, i) => (l.zone === 'yard' ? world.lampHeads[i].flicker : 1)).filter((v) => v !== 1), []);
});

inYard('the player gets in while it is at a lamp: that lamp goes out behind the bus, nothing is told of it, and nothing is wanted of anybody', () => {
  const s = onlyThree(hall());
  toTheCall(s);
  s.until(() => s.bus().state === 'open', 90);
  s.until(() => !s.specials.alive('snuffer'), 30);
  const f = s.campaign.chapter.level.fuses.find((one) => one.id === 'yardFuse');
  s.put(f.stand.x, f.stand.z, NORTH);
  assert.ok(s.until(() => s.burning().length === 1, 8) < Infinity);      // three are to come
  s.to('leaving');
  assert.equal(s.lampRow().box, null, 'nobody looks for a box from the bus');
  // One stands at a lamp as the bus leaves.
  const z = s.specials.make('snuffer', 19, -293);
  z.mind.own.lamp = z.mind.own.lamp === null ? s.burning()[0] : z.mind.own.lamp;
  s.until(() => s.ended.length > 0, 8);
  assert.equal(s.ended[0].done, true);
  const { world } = s.campaign.chapter;
  const heads = () => s.campaign.chapter.level.lamps.map((l, i) => (l.zone === 'yard' ? world.lampHeads[i].flicker : 1));
  const sound = s.part('sound');
  const held = sound.snapshot().held.slice();
  const scene = s.campaign.scene();
  for (let i = 0; i < 12 * 60; i++) { if (scene) scene.step(STEP, s.ctx.camera); s.ctx.zombies.update(STEP); }
  assert.deepEqual(sound.snapshot().held.filter((slot) => !held.includes(slot)), [], 'no new sound after the end');
  assert.ok(heads().every((v, i) => v === 1 || i === z.mind?.own?.lamp), `${heads()}`);
});
