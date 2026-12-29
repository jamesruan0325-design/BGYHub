// The Gong-Beater (src/campaign/special/gong.js): what it sees, how it beats, what its alarm takes and
// what it does to the road, what strikes it, what stops it; whom the companions leave alone and whom
// they shoot first (src/campaign/squadguns.js), where they stand while it passes (src/campaign/squad.js);
// what a new try finds and what a run that is left leaves behind. Where and when it is made, that it
// walks its round and that its plan is kept is tested in test/campaign-specials.test.js. The stage is
// tools/lib/squad-stage.js: the real campaign, the real horde and the player's own guns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { createPacing } from '../src/campaign/pacing.js';
import { createEyeSight } from '../src/campaign/spawns.js';
import { lineClear, ruleOf } from '../src/campaign/squadguns.js';
import { LINES, LINE_KEY } from '../src/campaign/squadtalk.js';
import { COACH_LINES } from '../src/campaign/coach.js';
import { createBot } from '../src/campaign/bot.js';
import { stringTables } from '../src/i18n.js';
import { stage, withSquad, storageStandIn, STEP } from '../tools/lib/squad-stage.js';

const { createReach } = await import('../src/campaign/special/gonglight.js');
const { SOUNDS } = await import('../src/audio.js');
const { gongMarkup, wavesOf, coachKey } = await import('../src/hud.js');
const C = CONFIG.campaign;
const G = C.specials.gong;
const D = C.director;

/** Runs `scene` with numbers changed ([object, key, value] each), and puts them back. */
function withNumbers(list, scene) {
  const was = list.map(([o, k]) => o[k]);
  list.forEach(([o, k, v]) => { o[k] = v; });
  try { return scene(); } finally { list.forEach(([o, k], i) => { o[k] = was[i]; }); }
}
/** Only the Gong-Beater walks, and the first tide of a run need not wait for the player's first steps. */
const gongOnly = (scene) => withNumbers([[C.specials.mole, 'count', 0], [C.specials.snuffer, 'count', 0], [D.tide.firstAfter, 'metres', 0], [D.tide.firstAfter, 'clock', 0]], scene);
/** And nobody of the squad fires. */
const unarmed = (scene) => gongOnly(() => withSquad({ hit: [[0, 0]] }, scene));

const [X, Z] = [0, -100];             // the middle of Old Street
const DOWN = Math.PI;                 // facing the way the squad comes from

/**
 * Old Street with the player at (px, pz) and nobody on it but the Gong-Beater, who stands at (X, Z) and
 * looks down the street (`look`: at that place) until something else holds it. `quiet`: the director's
 * own orders make nobody, only the alarm's runners are made.
 */
function street({ px = 0, pz = -88, look = [X, -60], seed = 4481, storage, standers = false, quiet = true } = {}) {
  const s = stage({ seed, guns: true, storage });
  const born = [];
  const make = s.ctx.zombies.spawn;
  s.ctx.zombies.spawn = (type, x, z, mods, how) => {
    if (type !== 'gong' && how && how.dormant && !standers) return null;
    if (type !== 'gong' && quiet && !(how && how.dormant) && !s.calling) return null;
    const it = make(type, x, z, mods, how);
    if (it && type !== 'gong' && !(how && how.dormant)) born.push(it);
    return it;
  };
  s.start();
  s.campaign.setDoor('shutterA', 1);
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', open: true });
  s.born = born;
  s.specials = s.campaign.part('specials');
  s.road = s.campaign.part('road');
  s.ctx.zombieBrains.gong.due = () => null;       // it is put there by hand, below
  s.run(0.05);
  s.put(px, pz);
  s.run(standers ? 1.2 : 0.1);
  const z = s.specials.make('gong', X, Z);
  assert.ok(z, 'it stands in the street');
  s.gong = z;
  s.mind = z.mind.own;
  s.stare = (x, zz) => { s.mind.doing = 'back'; s.mind.t = -1e9; s.mind.x = x; s.mind.z = zz; s.ctx.zombies.tools.place(z, X, Z, Math.atan2(-(x - X), -(zz - Z))); };
  s.stare(look[0], look[1]);
  s.heard.length = 0;
  s.said = (phase) => s.of('campaign:special:gong').filter((e) => !phase || e.phase === phase);
  /** The player's crosshair on it, at the height of its brass. */
  s.mark = () => {
    const p = s.player;
    p.yaw = Math.atan2(-(z.pos.x - p.pos.x), -(z.pos.z - p.pos.z));
    p.pitch = Math.atan2(1.1 - CONFIG.player.eyeHeight, Math.hypot(z.pos.x - p.pos.x, z.pos.z - p.pos.z));
    s.ctx.zombieBrains.gong.step(0);
  };
  /** A round of a gun from (x, z) into its body, or its head; the player means it unless it is a `stray`. */
  s.shoot = (x, zz, { head = false, gun = 'pistol', source = 'bullet', stray = false, amount = CONFIG.weapons[gun] ? CONFIG.weapons[gun].damage : 40 } = {}) => {
    if (source === 'bullet' && !stray) s.mark();
    const dx = z.pos.x - x;
    const dz = z.pos.z - zz;
    const d = Math.hypot(dx, dz);
    const dir = z.pos.clone().set(dx / d, 0, dz / d);
    return s.ctx.zombies.damage(z, amount, { source, headshot: head, weaponId: gun, point: z.pos.clone(), dir });
  };
  return s;
}
/** Seconds until something is true, at most `max`; Infinity when it never is. */
function until(s, is, max = 10) {
  for (let t = 0; t < max; t += STEP) { if (is()) return t; s.step(); }
  return Infinity;
}

// ---- what it sees ------------------------------------------------------------------------------------------

test('the light: up to its metres, to its degrees on either side, and to the first wall at the height of the eye; a lamp post and a gate of posts stop nothing', () => {
  const box = (minX, minZ, maxX, maxZ, more = {}) => ({ solid: true, active: true, minX, minZ, maxX, maxZ, minY: 0, maxY: 3, ...more });
  const level = { colliders: [box(-1, -6, 1, -5), box(4, -1, 5, 1, { maxY: 1 }), box(-6, -1, -5, 1, { tag: 'lamp' }), box(-1, 5, 1, 6, { bullets: false }), box(-4, -4, -3, -3, { active: false })] };
  const reach = createReach(level);
  reach.stand(0, 0, 20);
  assert.equal(reach.along(0, -1, 18), 5, 'a wall');
  assert.equal(reach.along(1, 0, 18), 18, 'over what is lower than the eye');
  assert.equal(reach.along(-1, 0, 18), 18, 'past a lamp post');
  assert.equal(reach.along(0, 1, 18), 18, 'through a gate of posts');
  assert.equal(reach.along(-Math.SQRT1_2, -Math.SQRT1_2, 18), 18, 'and where a door stands open');
  assert.equal(reach.along(0, -1, 3), 3, 'no farther than it is asked for');
});

test('it sees the player where its light falls and nowhere else: not beyond it, not beside it, not behind it, not behind a wall', () => unarmed(() => {
  const at = (px, pz, look) => {
    const s = street({ px, pz, look });
    const seen = until(s, () => s.said('look').length > 0, 0.6) < 1;
    return seen;
  };
  const side = (degrees, metres) => [X + Math.sin((degrees * Math.PI) / 180) * metres, Z + Math.cos((degrees * Math.PI) / 180) * metres];
  assert.equal(at(0, Z + G.sees - 0.6), true, 'just inside the light');
  assert.equal(at(0, Z + G.sees + 0.6), false, 'just outside it');
  assert.equal(at(...side(G.view - 4, 5)), true, 'inside its edge');
  assert.equal(at(...side(G.view + 4, 5)), false, 'outside its edge');
  assert.equal(at(0, Z - 5), false, 'behind it');
  // The lane behind the west houses: nine metres off and before it, with a house between.
  assert.equal(at(-19, -96, [-40, -92]), false, 'behind a wall');
}));

test('somebody on the ground is not seen, nor is a companion who stands in the light with the player out of it', () => unarmed(() => {
  const s = street();
  s.player.downed = true;
  s.ctx.zombies.spawn = () => null;
  s.run(1.2, () => { s.player.downed = true; });
  assert.deepEqual(s.said().filter((e) => e.phase === 'look' || e.phase === 'alarm'), []);
  // The player far off, a companion five metres before its lantern for ten seconds.
  const o = street({ px: 0, pz: -60 });
  o.run(10, () => { o.mates()[0].pos.set(0, 0, Z + 5); });
  assert.deepEqual(o.said().filter((e) => e.phase === 'look' || e.phase === 'alarm'), []);
  assert.equal(o.specials.alive('gong'), o.gong);
}));

// ---- the round --------------------------------------------------------------------------------------------

test('on its round it beats every 2.4 s, whether it walks or stands at a corner, and each stroke is told with its place', () => unarmed(() => {
  const s = street({ px: 0, pz: -50, look: [X, -130] });
  s.mind.doing = 'round';
  const at = [];
  let t = 0;
  let n = 0;
  s.run(30, () => { t += STEP; const now = s.said('stroke').length; if (now > n) { at.push(t); n = now; } });
  assert.ok(at.length >= 11, `${at.length} strokes in 30 s`);
  for (let i = 1; i < at.length; i++) assert.ok(Math.abs(at[i] - at[i - 1] - G.stroke) <= 2 * STEP, `${(at[i] - at[i - 1]).toFixed(3)} s between two strokes`);
  assert.ok(s.said('stroke').every((e) => e.alarm === false && Number.isFinite(e.x) && Number.isFinite(e.z)));
}));

// ---- the alarm --------------------------------------------------------------------------------------------

test('seen: it stops, turns and lifts its stick; the first stroke falls when the moment is over, two more 0.6 s apart, and with the last of them the street wakes', () => unarmed(() => {
  const s = street({ standers: true, quiet: false });
  s.calling = true;
  const asleep = s.road.sleepers.map((r) => ({ d: Math.hypot(r.x - X, r.z - Z), r }));
  const near = asleep.filter((a) => a.d <= G.alarm.wake);
  assert.ok(near.length >= 3 , `${near.length} Standers near it`);
  const times = [];
  let t = 0;
  let n = 0;
  const { x, z } = s.gong.pos;
  while (!s.said('alarm').length && t < 5) {
    s.step();
    t += STEP;
    const now = s.said('stroke').length;
    if (now > n) { times.push(t); n = now; if (n < G.alarm.strokes) assert.equal(s.of('campaign:wake').filter((e) => e.why === 'alarm').length, 0, 'nobody has woken yet'); }
  }
  const close = (a, b) => Math.abs(a - b) <= 3 * STEP;
  assert.ok(times.length === G.alarm.strokes && close(times[0], G.notice) && close(times[1] - times[0], G.alarm.gap) && close(times[2] - times[1], G.alarm.gap), times.map((v) => v.toFixed(2)).join(' '));
  assert.ok(Math.hypot(s.gong.pos.x - x, s.gong.pos.z - z) < 0.3, 'it stood');
  const alarm = s.said('alarm');
  assert.deepEqual([alarm.length, alarm[0].by, alarm[0].woke], [1, 'seen', near.length]);
  assert.ok(near.every((a) => !a.r.zombie.dormant), 'every Stander within 35 m of it is awake');
  assert.ok(asleep.filter((a) => a.d > G.alarm.wake + 6).every((a) => a.r.zombie.dormant), 'and nobody beyond them');
  s.run(0.1);
  assert.equal(s.road.director.state, 'tide');
  assert.deepEqual(s.of('campaign:state').filter((e) => e.state === 'tide').map((e) => e.why), ['alarm']);
  assert.equal(s.of('campaign:tide').length, 1);
}));

test('out of its light before the moment is over it goes on with its round, and nothing has happened; back in it the moment begins where it was', () => unarmed(() => {
  const s = street();
  s.run(0.3);
  assert.equal(s.mind.doing, 'look');
  s.put(9, -140, 0);
  s.mates().forEach((m) => m.pos.set(9, 0, -141));
  assert.ok(until(s, () => s.mind.doing === 'round', 2) <= 0.5);
  assert.deepEqual(s.said().map((e) => e.phase), ['look', 'calm']);
  // Late in the moment the stick is up already: it comes down again.
  const o = street();
  o.run(G.notice - 0.1);
  assert.equal(o.ctx.zombies.tools.acting(o.gong), 'alarm');
  o.put(9, -140, 0);
  o.mates().forEach((m) => m.pos.set(9, 0, -141));
  o.run(2);
  assert.deepEqual(o.said().filter((e) => e.alarm || e.phase === 'alarm'), []);
}));

test('killed with one shot in the head at any moment before the last stroke of the alarm it has woken nobody: no tide, no runner, no Stander', () => unarmed(() => {
  for (const after of [0.2, G.notice - 0.1, G.notice + G.alarm.gap + 0.1]) {
    const s = street({ standers: true });
    s.calling = true;
    s.run(after);
    assert.equal(s.shoot(0, -88, { head: true }).killed, true);
    const wakes = s.of('campaign:wake').length;
    s.run(4);
    assert.deepEqual([s.said('alarm').length, s.said('dead').length, s.of('campaign:tide').length, s.of('campaign:wake').length - wakes, s.of('campaign:spawn').filter((e) => e.why === 'gong').length], [0, 1, 0, 0, 0], `after ${after} s`);
  }
}));

test('the runners: some at once, some again after 20 s, never more than its most, each from a hidden place; none any more once it is dead or the player is far', () => withNumbers([[D.tide.squad, 'base', 0], [D.tide.squad, 'perProgress', 0], [D.dread, 'awakeBelow', 0]], () => unarmed(() => {
  // (The tide it calls is nobody and the Dreads bring nobody: only the runners are made here.)
  const ran = (s) => s.of('campaign:spawn').filter((e) => e.why === 'gong');
  const s = street();
  s.calling = true;
  const unseen = [];
  s.events.on('campaign:spawn', (e) => { if (e.why === 'gong') unseen.push(s.road.spawns.seen(e.x, e.z, s.road.survivors)); });
  const { alarm } = G;
  until(s, () => s.said('alarm').length > 0);
  s.run(3);
  assert.equal(ran(s).length, alarm.runners);
  assert.ok(ran(s).every((e) => e.type === 'runner'));
  s.run(alarm.every - 4);
  assert.equal(ran(s).length, alarm.runners, 'not before the time');
  s.run(4);
  assert.equal(ran(s).length, Math.min(alarm.most, 2 * alarm.runners));
  s.run(3 * alarm.every);
  assert.equal(ran(s).length, alarm.most, 'and that was all of them');
  assert.ok(unseen.length === alarm.most && unseen.every((v) => v === false), 'nobody saw one come');
  assert.equal(s.campaign.snapshot().specials.gong.runners, alarm.most);
  // Killed after the first of them: nobody else.
  const o = street();
  o.calling = true;
  until(o, () => o.said('alarm').length > 0);
  o.run(3);
  assert.equal(o.shoot(0, -88, { head: true }).killed, true);
  o.run(alarm.every + 3);
  assert.equal(ran(o).length, alarm.runners);
  // The player gone beyond `far`: nobody else either.
  const far = street();
  far.calling = true;
  until(far, () => far.said('alarm').length > 0);
  far.run(3);
  far.put(0, Z + alarm.far + 12);
  far.run(alarm.every + 3);
  assert.equal(ran(far).length, alarm.runners);
  // A most that is no whole number of handfuls: the last of them is smaller.
  withNumbers([[alarm, 'most', alarm.runners + 1]], () => {
    const odd = street();
    odd.calling = true;
    until(odd, () => odd.said('alarm').length > 0);
    odd.run(alarm.every + 3);
    assert.equal(ran(odd).length, alarm.runners + 1);
  });
})));

test('it rings on until it is dead, stands where it rang, and rings the street awake once', () => unarmed(() => {
  const s = street();
  until(s, () => s.said('alarm').length > 0);
  const { x, z } = s.gong.pos;
  const n = s.said('stroke').length;
  s.run(12);
  const more = s.said('stroke').length - n;
  assert.ok(Math.abs(more - 12 / G.alarm.beat) <= 1, `${more} strokes in 12 s`);
  assert.ok(s.said('stroke').slice(n).every((e) => e.alarm === true));
  assert.equal(s.said('alarm').length, 1);
  assert.ok(Math.hypot(s.gong.pos.x - x, s.gong.pos.z - z) < 1);
}));

// ---- the director ------------------------------------------------------------------------------------------

test('the director: an alarm in a Quiet, a Dread or a Lull is a tide at once; in a tide, in a hold, at rest and before the first steps it adds none', () => {
  const inputs = (more) => ({ survivors: [{ alive: true, health: 100, near: 0, hunt: 0 }], metres: 120, clock: 100, zone: null, awake: 0, alive: 0, pending: 0, close: 0, ammo: 1, spare: true, shutter: false, hold: null, ...more });
  const level = { length: 300, spots: { item: [], weapon: [], dormant: [] } };
  const fresh = () => { const p = createPacing(C, mulberry32(7)); p.reset({ level, solo: false, metres: 0 }); p.update(0.1, inputs({ shutter: true })); return p; };
  const to = (state, max = 400) => { const p = fresh(); for (let t = 0; t < max && p.state !== state; t += 0.1) p.update(0.1, inputs()); assert.equal(p.state, state); return p; };
  for (const state of ['quiet', 'dread', 'lull']) {
    const p = to(state);
    const tides = p.tides.length;
    const orders = p.update(0.1, inputs({ alarm: true })).map((o) => ({ ...o }));
    assert.equal(p.state, 'tide', `from ${state}`);
    assert.equal(p.tides.length, tides + 1);
    assert.deepEqual(orders.filter((o) => o.kind === 'state').map((o) => [o.from, o.why]), [[state, 'alarm']]);
    assert.equal(orders.filter((o) => o.kind === 'warn').length, 1, 'with its warning, as any tide');
    assert.equal(orders.some((o) => o.kind === 'drop' && o.why === 'dread'), state === 'dread');
    assert.equal(p.snapshot().breaks, 0);
  }
  const tide = to('tide');
  const n = tide.tides.length;
  tide.update(0.1, inputs({ alarm: true }));
  assert.deepEqual([tide.state, tide.tides.length], ['tide', n]);
  const hold = fresh();
  const gate = { id: 'gate', rise: 0, awake: [4, 8], refill: 2, sides: { behind: 1 }, notices: 0, perNotice: 0 };
  hold.update(0.1, inputs({ hold: gate }));
  hold.update(0.1, inputs({ hold: gate, alarm: true }));
  assert.deepEqual([hold.state, hold.tides.length], ['hold', 0]);
  const early = fresh();
  early.update(0.1, inputs({ metres: D.tide.firstAfter.metres - 5, alarm: true }));
  assert.equal(early.state, 'quiet');
  const rest = createPacing(C, mulberry32(7));
  rest.reset({ level, solo: false, metres: 0 });
  rest.update(0.1, inputs({ alarm: true }));
  assert.deepEqual([rest.resting, rest.tides.length], [true, 0]);
  // An input that is not there changes nothing: the same stream, the same orders.
  const a = fresh();
  const b = fresh();
  for (let i = 0; i < 3000; i++) assert.deepEqual(a.update(0.1, inputs()), b.update(0.1, inputs({ alarm: false })));
});

test('the director does not count it after the alarm either: a Quiet and the end of a tide do not wait for one that hurts nobody', () => unarmed(() => {
  const s = street();
  until(s, () => s.said('alarm').length > 0);
  s.run(1);
  assert.equal(s.mind.doing, 'call');
  assert.equal(s.road.snapshot().awake, 0);
}));

// ---- what strikes it ------------------------------------------------------------------------------------------

test('one round in the head kills it, from every gun a player can carry, at the least it can do there, before the alarm and after it', () => unarmed(() => {
  for (const id of CONFIG.weaponOrder) {
    const def = CONFIG.weapons[id];
    if (def.shell) continue;                 // its shell bursts: see below
    for (const rang of [false, true]) {
      const s = street();
      if (rang) until(s, () => s.said('alarm').length > 0);
      s.gong.health = s.gong.maxHealth;
      const amount = def.damage * def.falloffMin * def.headshotMul;
      assert.equal(s.shoot(0, -60, { head: true, gun: id, amount }).killed, true, `${id}, ${amount.toFixed(0)} of ${s.gong.maxHealth}, ${rang ? 'after' : 'before'} the alarm`);
    }
  }
  // The launcher's shell, and a grenade: what bursts at it kills it.
  assert.ok(CONFIG.weapons.launcher.damage > C.zombies.gong.health && CONFIG.grenade.damage > C.zombies.gong.health);
}));

test('three rounds on the brass within 4 s are an alarm, and hurt nothing; two are not, nor are three that come slower; a cartridge of nine pellets is one, and a round the crosshair was not on is none', () => unarmed(() => {
  const front = (s, gaps, gun) => {
    for (const gap of gaps) {
      s.stare(X, -60);
      for (let i = 0; i < (gun === 'shotgun' ? CONFIG.weapons.shotgun.pellets : 1); i++) assert.equal(s.shoot(3, -70, { gun }).killed, false);
      s.run(gap);
    }
  };
  const s = street({ px: 3, pz: -70 });
  front(s, [0.5, 0.5, 0.2]);
  assert.deepEqual(s.said('brass').map((e) => [e.n, e.of]), [[1, 3], [2, 3], [3, 3]]);
  assert.equal(s.gong.health, s.gong.maxHealth);
  assert.equal(s.of('metal:ring').length, 3);
  assert.equal(s.of('zombie:hit').length, 0, 'no blood, and no mark of a hit');
  assert.ok(until(s, () => s.said('alarm').length > 0, 3) < 1.6);
  assert.equal(s.said('alarm')[0].by, 'brass');
  const two = street({ px: 3, pz: -70 });
  front(two, [0.5, 4]);
  assert.equal(two.said('alarm').length, 0);
  assert.equal(two.mind.doing === 'alarm', false);
  const slow = street({ px: 3, pz: -70 });
  front(slow, [2.1, 2.1, 4]);
  assert.deepEqual([slow.said('brass').length, slow.said('alarm').length], [3, 0]);
  const pellets = street({ px: 3, pz: -70 });
  front(pellets, [0.8, 3], 'shotgun');
  assert.deepEqual([pellets.said('brass').length, pellets.said('alarm').length], [2, 0]);
  // What strays from a fight before it rings and is over: it counts nothing, and nobody looks round.
  const strays = street({ px: 3, pz: -70 });
  strays.player.yaw = 0;
  strays.run(1);
  for (let i = 0; i < 6; i++) { strays.shoot(3, -70, { stray: true }); strays.run(0.3); }
  assert.equal(strays.campaign.snapshot().specials.gong.rings, 0);
  assert.equal(strays.mind.doing, 'back', 'it goes on with what it did');
  strays.run(2.5);
  assert.deepEqual([strays.said('brass').length, strays.said('alarm').length, strays.said('look').length], [6, 0, 0]);
  assert.equal(strays.gong.health, strays.gong.maxHealth);
}));

test('from behind a round hurts it and rings nothing; it looks back to where that came from for a moment; three of the pistol\'s kill it there', () => unarmed(() => {
  const s = street({ px: 0, pz: -125, look: [X, -60] });
  s.shoot(0, -125);
  assert.equal(s.gong.health, s.gong.maxHealth - CONFIG.weapons.pistol.damage);
  assert.equal(s.said('brass').length, 0);
  s.run(1);
  assert.ok(s.gong.fz < -0.9, 'it looks back');
  const d = Math.hypot(s.player.pos.x - X, s.player.pos.z - Z);
  assert.ok(d > G.sees && s.said('look').length === 0, 'and sees nobody so far off');
  s.run(1);
  assert.equal(s.mind.doing, 'round');
  s.stare(X, -60);
  s.shoot(0, -125);
  assert.equal(s.shoot(0, -125).killed, true);
  s.run(2);
  assert.equal(s.said('alarm').length, 0);
  // Nearer than it sees, it finds the one who shot.
  const near = street({ px: 0, pz: Z - 10, look: [X, -60] });
  near.shoot(0, Z - 10);
  assert.ok(until(near, () => near.said('look').length > 0, 2) < 1.2);
}));

test('after the alarm the brass stops no round: from before it a body shot hurts it as anybody', () => unarmed(() => {
  const s = street();
  until(s, () => s.said('alarm').length > 0);
  const n = s.said('brass').length;
  s.shoot(0, -88);
  assert.equal(s.gong.health, s.gong.maxHealth - CONFIG.weapons.pistol.damage);
  assert.equal(s.said('brass').length, n);
}));

// ---- the companions ------------------------------------------------------------------------------------------------

test('a companion\'s round neither rings it nor hurts it before the alarm; after it they shoot it first, whatever else is there and wherever the player aims', () => gongOnly(() => {
  const s = street({ px: 0, pz: -84, look: [X, -130] });
  const { health } = s.gong;
  for (let i = 0; i < 5; i++) s.shoot(0, -70, { source: 'squad', gun: 'rifle', amount: 60 });
  s.stare(X, -60);
  for (let i = 0; i < 5; i++) s.shoot(0, -70, { source: 'squad', gun: 'rifle', amount: 60, head: i > 2 });
  assert.deepEqual([s.gong.health, s.said('brass').length], [health, 0]);
  // They leave it alone though it stands twelve metres before them; the player stands out of its light.
  const o = street({ px: 0, pz: -85, look: [X, -130] });
  o.run(5);
  assert.equal(o.of('campaign:squad:fire').length, 0);
  // It has rung; a walker stands as near to them. The player aims straight at the Gong-Beater.
  o.ctx.zombieBrains.gong.harm = () => 0;                 // it shall stand there for the length of this
  const other = o.spawnOne('walker', 3, -96, { hpMul: 1000, speedMul: 0 }, { rise: false });
  o.mind.doing = 'call';
  o.ctx.zombies.tools.shy(o.gong, false);
  o.player.yaw = 0;
  const at = { gong: 0, other: 0 };
  o.run(6, () => {
    o.mates().forEach((m, i) => {
      const g = o.squad().guns.of(i);
      if (g.target === o.gong) at.gong += 1;
      // The other one only while somebody stands in the line to the first.
      else if (g.target === other && g.scanIn > C.squad.fight.scan - 1.5 * STEP && lineClear(C.squad.fight.clear, m.pos.x, m.pos.z, o.gong.pos.x, o.gong.pos.z, o.ctx.survivors, m)) at.other += 1;
    });
  });
  assert.ok(other.alive && at.gong > 200 && at.other === 0, JSON.stringify(at));
  const tally = o.squad().tally();
  assert.ok(tally.reduce((a, t) => a + t.mate, 0) > 0);
  assert.equal(tally.reduce((a, t) => a + t.cone, 0), 0, 'and none of it counts as shooting what is the player\'s own');
}));

test('nor while the three strokes of the alarm fall: until the last of them a companion\'s round does nothing to it, in the body or in the head', () => unarmed(() => {
  const s = street();                                     // the player stands in its light
  assert.ok(until(s, () => s.mind.doing === 'alarm', 3) < 3);
  let rounds = 0;
  assert.ok(until(s, () => {
    if (s.mind.doing !== 'alarm') return true;
    for (const head of [false, true]) { s.shoot(0, -70, { source: 'squad', gun: 'rifle', amount: 60, head }); rounds++; }
    return false;
  }, 4) < 4);
  assert.deepEqual([s.mind.doing, s.gong.health, s.said('dead').length], ['call', s.gong.maxHealth, 0], `${rounds} rounds`);
  assert.ok(rounds > 100, `${rounds} rounds`);
  s.shoot(0, -70, { source: 'squad', gun: 'rifle', amount: 60 });
  assert.equal(s.gong.health, s.gong.maxHealth - 60, 'from then on it is theirs');
}));

test('nobody fires through it before the alarm: a round whose line would first strike it is held back; with it gone the one behind it is shot', () => gongOnly(() => withSquad({ size: 2 }, () => {
  const s = street({ px: 0, pz: -84, look: [X, -130] });
  s.ctx.rng = () => 0;                                    // every round would strike
  s.player.yaw = Math.PI;                                 // nothing in front of the squad is the player's own
  const zhou = s.mate('zhou');
  // 老周, the Gong-Beater, a walker: one line.
  const far = s.spawnOne('walker', zhou.pos.x + (X - zhou.pos.x) * 1.5, zhou.pos.z + (Z - zhou.pos.z) * 1.5, { hpMul: 1000, speedMul: 0 }, { rise: false });
  let aimed = 0;
  const hold = { x: zhou.pos.x, z: zhou.pos.z };
  s.run(4, () => {
    zhou.pos.x = hold.x; zhou.pos.z = hold.z;             // he stays on that line
    if (s.squad().guns.of(0).target === far) aimed++;
  });
  assert.ok(aimed > 60, `he has the one behind it for a target in ${aimed} steps`);
  assert.equal(s.of('campaign:squad:fire').length, 0, 'and fires no round through it');
  assert.ok(s.squad().tally()[0].spared > 0, 'they were held back for it');
  assert.deepEqual([s.gong.health, far.health, s.said('brass').length], [s.gong.maxHealth, far.maxHealth, 0]);
  s.ctx.zombies.remove(s.gong);
  s.run(2, () => { zhou.pos.x = hold.x; zhou.pos.z = hold.z; });
  assert.ok(s.of('campaign:squad:fire').length > 0 && far.health < far.maxHealth, 'the line is free: he fires');
})));

test('the order of targets: the one that has rung comes before every other rule, also in the player\'s aim; out of reach it is nobody\'s', () => {
  const S = C.squad;
  const human = { x: 0, z: 0, yaw: 0, alive: true, down: false, reloading: false };
  const me = { x: 1, z: 0, reach: 30 };
  const it = { x: 0, z: -12, asleep: false, hunts: false, strikes: false, onDowned: false, spits: false, onMate: false };
  assert.equal(ruleOf(S, me, human, it), 0, 'in the player\'s aim: theirs');
  assert.equal(ruleOf(S, me, human, { ...it, rang: true }), 1);
  assert.equal(ruleOf(S, { ...me, reach: 5 }, human, { ...it, rang: true }), 0);
});

test('while it passes, a player who waits round a corner has the squad beside them in the dark: nobody leads, no goal and hardly a step in its light', () => unarmed(() => {
  // The mouth of the west alley: the player stands in it, the Gong-Beater comes up the street and goes by.
  const s = street({ px: -8, pz: -96, look: [X, -60] });
  assert.ok(s.road.director.state === 'quiet', 'a Quiet: the third companion would lead');
  s.specials.alive('gong');
  const brain = s.ctx.zombieBrains.gong;
  let goals = 0;
  let steps = 0;
  let lit = 0;
  let led = 0;
  let close = 0;
  let z = -72;
  s.run(2);
  s.mind.doing = 'back';
  s.mind.t = -1e9;
  s.run(26, () => {
    z -= 1.4 * STEP;
    s.ctx.zombies.tools.place(s.gong, -1, z, 0);
    s.mind.x = -1; s.mind.z = z - 10;
    // (z -100: it is by, and its back is turned on the alley.)
    // (Nor is it near before it is within `lead` metres.)
    const near = Math.hypot(s.player.pos.x - s.gong.pos.x, s.player.pos.z - s.gong.pos.z) <= G.squad.lead - 0.5 && z > -100;
    if (near) close += 1;
    for (const m of s.mates()) { steps += 1; if (brain.dodge(m.pos.x, m.pos.z)) lit += 1; if (m.slot === 'point' && near) led += 1; }
    for (const g of s.squad().goals()) if (brain.dodge(g.x, g.z)) goals += 1;
  });
  assert.equal(s.said('look').length, 0, 'the player was never seen');
  assert.ok(close > 400, `${close} steps with it near`);
  assert.equal(led, 0, 'nobody led');
  assert.equal(goals, 0, `${goals} goals in its light`);
  assert.ok(lit / steps < 0.02, `${((100 * lit) / steps).toFixed(1)} % of the companions' steps in its light`);
}));

test('somebody leads a player who is behind its back, nobody one it shows its face or its side, nobody within the length of its light and a lead', () => unarmed(() => {
  const leads = (pz, look) => {
    const s = street({ px: 0, pz, look });
    assert.ok(s.road.director.state === 'quiet');
    s.run(3);
    const led = s.mates().filter((m) => m.slot === 'point').length;
    for (const g of s.squad().goals()) assert.equal(s.ctx.zombieBrains.gong.dodge(g.x, g.z), false, 'and no goal in its light');
    return led;
  };
  assert.equal(leads(Z + 14, [X, -200]), 1, 'behind its back');
  assert.equal(leads(Z + 14, [X + 50, Z]), 0, 'at its side');
  assert.ok(G.squad.lead > G.sees, 'the length of its light at the least');
  assert.equal(leads(Z + G.squad.lead - 1, [X, -60]), 0, 'before it, out of its light');
  assert.equal(leads(Z + G.squad.lead + 3, [X, -60]), 1, 'farther off than it matters');
}));

test('a player who has gone by, just out of its light, has the squad on the dark side of them: a place in the light is no goal', () => unarmed(() => withNumbers([[G, 'sees', 18], [G.squad, 'lead', 28]], () => {
  // (A light of 18 m, whatever the game's is: at this bend of the way it takes one so long for somebody's place to lie in it.)
  // It stands behind the player and looks after them, 21 m off: at their heels is where its light ends.
  const s = street({ px: 0, pz: Z - 21, look: [X, -200] });
  const brain = s.ctx.zombieBrains.gong;
  const inLight = () => s.squad().goals().filter((g) => brain.dodge(g.x, g.z)).length;
  s.run(2);
  assert.equal(brain.dodge(s.player.pos.x, s.player.pos.z), false, 'the player is out of it');
  assert.equal(inLight(), 0, 'no goal in it');
  const kept = s.squad().goals().map((g) => [g.x, g.z]);
  const dodge = brain.dodge;
  brain.dodge = () => false;
  s.run(2);
  brain.dodge = dodge;
  assert.ok(inLight() >= 2, `asked nothing they would stand in it, ${inLight()} of 3`);
  s.run(2);
  assert.deepEqual([inLight(), s.squad().goals().length, kept.length], [0, 3, 3]);
  assert.equal(s.said('look').length, 0);
})));

// ---- before and after a run ---------------------------------------------------------------------------------------------

test('the light on the ground is there while it walks and gone when it rings, when it is dead and when the run is left; the page\'s random stream does not notice it', () => unarmed(() => {
  const s = street({ px: 0, pz: -50 });
  const mesh = () => { let found = null; s.ctx.scene.traverse((o) => { if (o.name === 'gong:light') { assert.ok(found === null, 'one of it'); found = o; } }); return found; };
  s.run(0.1);
  const m = mesh();
  assert.ok(m && m.visible);
  // It lies where it sees: no corner of it farther than that, none on the far side of a wall.
  const at = m.geometry.attributes.position;
  let most = 0;
  for (let i = 0; i < at.count; i++) most = Math.max(most, Math.hypot(at.getX(i) - s.gong.pos.x, at.getZ(i) - s.gong.pos.z));
  assert.ok(most <= G.sees + 0.01 && most > G.sees - 0.5, `${most.toFixed(2)} m`);
  const eye = createEyeSight(s.campaign.chapter.level);
  const { x, z } = s.gong.pos;
  for (let i = 0; i < at.count; i++) assert.ok(eye(x, z, x + (at.getX(i) - x) * 0.98, z + (at.getZ(i) - z) * 0.98), `the light at ${at.getX(i).toFixed(1)}, ${at.getZ(i).toFixed(1)} is not seen from the lantern`);
  s.put(0, -88);
  until(s, () => s.said('alarm').length > 0);
  s.run(0.1);
  assert.equal(m.visible, false);
  s.shoot(0, -88, { head: true });
  s.run(0.1);
  assert.equal(m.visible, false);
  s.start();
  assert.ok(mesh() && mesh() !== m, 'a new run has one of its own');
  s.campaign.leave();
  assert.ok(mesh() === null, 'and a run that is left takes it along');     // (never an object of the scene in an assertion that prints)
  const page = Math.random;
  let drawn = 0;
  Math.random = () => { drawn += 1; return page(); };
  try { s.ctx.zombieBrains = undefined; s.start(); } finally { Math.random = page; }
  const with1 = drawn;
  drawn = 0;
  Math.random = () => { drawn += 1; return page(); };
  try { withNumbers([[G, 'count', 0]], () => { s.campaign.leave(); s.start(); }); } finally { Math.random = page; }
  assert.equal(with1, drawn, 'a run with it draws as many numbers as one without');
}));

test('a new run, and a run after one that was left in the middle of an alarm, knows nothing of it: no runner comes, nobody has rung', () => unarmed(() => {
  const s = street();
  s.calling = true;
  until(s, () => s.said('alarm').length > 0);
  s.start();
  s.campaign.setDoor('shutterA', 1);
  s.events.emit('campaign:door', { id: 'shutterA', kind: 'shutter', open: true });
  s.heard.length = 0;
  s.run(3);
  assert.deepEqual([s.of('campaign:spawn').filter((e) => e.why === 'gong').length, s.road.spawns.pending, s.campaign.snapshot().specials.gong.runners], [0, 0, 0]);
  assert.equal(s.road.director.state, 'quiet');
}));

// ---- what the player is told -----------------------------------------------------------------------------------------------

test('the snapshot says what of it the crosshair rests on, the brass or the head, and nothing through a wall, beside it or where it is not; and how often the brass has rung of late', () => unarmed(() => {
  const s = street({ px: 0, pz: -85, look: [X, -130] });
  const row = () => s.campaign.snapshot().specials.gong;
  const aimAt = (y, off = 0) => { const p = s.player; const d = Math.hypot(X - p.pos.x, Z - p.pos.z); p.yaw = Math.atan2(-(X - p.pos.x), -(Z - p.pos.z)) + off; p.pitch = Math.atan2(y - (p.pos.y + CONFIG.player.eyeHeight), d); s.step(); return row().aimed; };
  assert.equal(aimAt(1.1), 'body');
  assert.equal(aimAt(s.gong.headY), 'head');
  assert.equal(aimAt(1.1, 0.2), null, 'beside it');
  assert.equal(aimAt(3.2), null, 'over it');
  aimAt(1.1);
  s.ctx.world.raycast = (from, dir, d) => ({ dist: Math.min(4, d) });
  s.step();
  assert.equal(row().aimed, null, 'a wall between');
  s.ctx.world.raycast = () => null;
  const b = street({ px: 3, pz: -70 });
  const rings = () => b.campaign.snapshot().specials.gong.rings;
  b.shoot(3, -70);
  b.run(0.5);
  b.stare(X, -60);
  b.shoot(3, -70);
  assert.equal(rings(), 2);
  b.run(G.brass.within - 0.3);
  assert.equal(rings(), 1, 'the first is forgotten');
  b.run(1);
  assert.equal(rings(), 0);
}));

test('the marks: a pip for each ring an alarm takes, three waves near, two farther off, one from far', () => {
  const parts = gongMarkup(G.brass.rings);
  assert.equal(parts.at.match(/cg-pip/g).length, G.brass.rings);
  assert.equal(parts.fx.match(/<path /g).length, 3);
  assert.ok(!parts.fx.includes('cg-arc-') && parts.fx.includes('id="cg-toll"'), 'it is no trouble arc of a companion\'s');
  // Its ink lies within the trouble arcs' (54 % of the radius) but for the gong itself, and off the crosshair.
  const r = [...parts.fx.matchAll(/A(\d+) /g)].map((m) => +m[1]);
  assert.ok(50 - Math.max(...r) >= 25, 'a quarter of the radius is free round the crosshair');
  assert.deepEqual([0, 20, 20.1, 40, 40.1, 60].map((d) => wavesOf(d, G.hud.near)), [3, 3, 2, 2, 1, 1]);
});

test('its sounds: a stroke from where it stands, each in the place of the one before; the alarm\'s, a round on the brass, the moment it has seen the player; none beyond where it is heard, none after its death', () => unarmed(() => {
  const played = [];
  const stopped = [];
  const road = { open() {}, close() {}, follow() {}, bed() {}, holdHeart() {}, count: () => 0, gun() {}, guns: () => 0, stats: { open: true }, cue(id, params, pos) { const h = { id, params, pos }; played.push(h); return h; }, stop(h) { stopped.push(h); } };
  const of = (id) => played.filter((h) => h.id === id);
  const s = stage({ seed: 4481, guns: true });
  s.ctx.audio = { road };
  s.start();
  const at = (phase, z, more) => s.events.emit('campaign:special:gong', { phase, x: 0, z, ...more });
  s.put(0, -60);
  at('stroke', -60 - G.heard + 1, { alarm: false });
  assert.deepEqual(of('gong').map((h) => [h.pos.z, h.params.hard]), [[-60 - G.heard + 1, false]]);
  at('stroke', -60 - G.heard - 1, { alarm: false });
  assert.equal(of('gong').length, 1, 'too far');
  at('stroke', -90, { alarm: false });
  assert.deepEqual(stopped, [of('gong')[0]], 'the hand is on the plate before the next stroke');
  at('look', -90);
  at('stroke', -90, { alarm: true });
  assert.deepEqual([of('gongLook').length, of('gongAlarm').length, stopped.length], [1, 1, 2]);
  at('brass', -90, { n: 1, of: 3 });
  assert.equal(of('gongBrass').length, 1);
  at('dead', -90, { by: 'player' });
  assert.equal(stopped.length, 3, 'its gong falls silent with it');
  at('stroke', -90, { alarm: false });
  s.events.emit('game:pause', {});
  assert.equal(stopped.length, 4, 'and in a pause');
  for (const id of ['gong', 'gongAlarm', 'gongBrass', 'gongLook']) assert.ok(SOUNDS[id].prio < 8.5 && SOUNDS[id].far > G.heard - 1, `${id} is placed, and below a gun`);
  // No quieter anywhere it is heard than it is at the end of that.
  const x = (G.heard - SOUNDS.gong.near) / (SOUNDS.gong.far - SOUNDS.gong.near);
  assert.ok(SOUNDS.gong.floor >= ((1 - x) * (1 - x)) / (1 + 3 * x));
}));

test('the words: three lines of the companions and one first-time line, in both languages, each said of what is there', () => unarmed(() => {
  const tables = stringTables();
  for (const lang of ['zh', 'en']) {
    for (const name of ['gong', 'gongSeen', 'gongAlarm']) assert.ok(tables[lang][LINE_KEY + name].startsWith('{who}'), `${lang} ${name}`);
    assert.ok(tables[lang][coachKey('gong', false, true)].length > 10);
  }
  assert.equal(coachKey('gong', true, true), coachKey('gong', false, true), 'no control is named: one sentence for both pages');
  assert.ok(tables.en['campaign.coach.gong'].length <= 92);
  assert.deepEqual(['gong', 'gongSeen', 'gongAlarm'].map((n) => [LINES[n].by, LINES[n].rank]), [['hui', 'special'], ['shitou', 'special'], ['zhou', 'special']]);
  assert.ok(COACH_LINES.includes('gong'));

  // Heard and not seen: behind the houses. Then in sight on its round. Then it has rung.
  const s = street({ px: 14, pz: -62, look: [X, -130] });
  const said = () => s.of('campaign:squad:say').map((e) => e.key.slice(LINE_KEY.length)).filter((n) => n.startsWith('gong'));
  const told = () => s.of('campaign:coach').filter((e) => e.id === 'gong').length;
  s.mind.doing = 'round';
  s.mind.wait = 1e9;
  s.run(4);
  assert.deepEqual([said(), told()], [['gong'], 0], 'heard, and not in sight');
  s.put(-1, -79, 0);
  s.player.yaw = 0;
  s.run(8);
  assert.deepEqual([said(), told()], [['gong', 'gongSeen'], 1]);
  assert.equal(s.campaign.snapshot().coach.line, 'gong');
  assert.ok(s.campaign.snapshot().coach.taught.includes('gong'), 'once for a save');
  s.stare(X, -60);
  s.put(0, -88);
  until(s, () => s.said('alarm').length > 0);
  s.run(0.1);
  assert.notEqual(s.campaign.snapshot().coach.line, 'gong', 'it speaks of one that has not rung');
  s.run(7);
  assert.deepEqual(said(), ['gong', 'gongSeen', 'gongAlarm']);
  // Killed at once by somebody who needed no words: nobody speaks of it.
  const o = street({ px: -1, pz: -79, look: [X, -130] });
  o.shoot(-1, -79, { head: true });
  o.run(10);
  assert.deepEqual([o.of('campaign:squad:say').filter((e) => e.key.startsWith(`${LINE_KEY}gong`)).length, o.of('campaign:coach').filter((e) => e.id === 'gong').length], [0, 0]);
}));

test('its first-time line comes in the very step in which its light finds a player who was never told: in a fight, beside a toast, in the place of the line that is up; it stands on when the alarm has rung, goes when it is dead, and is said once for a save', () => unarmed(() => {
  const told = (s) => s.of('campaign:coach').map((e) => e.id);
  const coach = (s) => s.campaign.snapshot().coach;
  const storage = storageStandIn();
  // Behind the houses it is out of sight, and nobody has been told. A walker stands at arm's length.
  const s = street({ px: 14, pz: -62, storage });
  s.ctx.hud = { telling: (what) => what !== 'plate' };        // a toast is up all the time
  s.calling = true;
  s.run(1);
  s.put(0, -88);
  const z = s.ctx.zombies.spawn('walker', 1.5, -88);
  assert.ok(z && Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z) < C.coach.fight, 'a fight at arm\'s length');
  assert.deepEqual([s.said('look').length, told(s), coach(s).line, coach(s).urgent], [0, [], 'take', false], 'the first room\'s line is still up');
  while (!s.said('look').length) s.step();
  assert.deepEqual([told(s), coach(s).line, coach(s).urgent], [['gong'], 'gong', true], 'in the step of the look');
  const left = coach(s).left;
  s.run(0.5);
  assert.ok(Math.abs(left - coach(s).left - 0.5) < 2 * STEP, 'its seconds run beside the toast');
  until(s, () => s.said('alarm').length > 0);
  s.run(1);
  assert.equal(coach(s).line, 'gong', 'it says why the street is awake, and what still helps');
  s.ctx.zombies.damage(s.gong, 1000, { source: 'bullet', headshot: true });
  s.run(0.2);
  assert.equal(coach(s).line, null, 'and goes with it');
  // The save has it: the next run on it is told nothing.
  const t = street({ px: 14, pz: -62, storage });
  t.put(0, -88);
  t.run(0.5);
  assert.deepEqual([t.said('look').length > 0, told(t).includes('gong')], [true, false]);
}));

// ---- the bots ----------------------------------------------------------------------------------------------------------------

/** The mouse player's bot at the controls, its legs moved as the player's would be. */
function driven(s) {
  s.ctx.input = s.ctx.input || {};
  s.ctx.input.state = { moveX: 0, moveY: 0 };
  const bot = createBot(s.ctx, () => s.campaign.chapter, () => 'shooter');
  return { bot, step() {
    bot.step(STEP);
    const st = s.ctx.input.state;
    const p = s.player;
    const len = Math.max(1, Math.hypot(st.moveX, st.moveY));
    const v = ((st.sprint ? CONFIG.player.sprintSpeed : CONFIG.player.walkSpeed) * STEP) / len;
    const x = p.pos.x + (st.moveX * Math.cos(p.yaw) - st.moveY * Math.sin(p.yaw)) * v;
    const z = p.pos.z + (-st.moveX * Math.sin(p.yaw) - st.moveY * Math.cos(p.yaw)) * v;
    const ground = s.campaign.chapter.fields.route;
    if (ground.isWalkable(x, p.pos.z)) p.pos.x = x;
    if (ground.isWalkable(p.pos.x, z)) p.pos.z = z;
    s.step();
    return st;
  } };
}

test('the bot: it leaves the Gong-Beater alone while it walks, steps out of the light before it comes, and goes at it when it has rung', () => unarmed(() => {
  const s = street({ px: 0, pz: -74, look: [X, -60] });
  // It comes down the street towards the bot, at its own pace.
  s.stare(X, -60);
  let z = Z;
  const d = driven(s);
  let fired = 0;
  for (let t = 0; t < 12; t += STEP) {
    z += 1.4 * STEP;
    s.ctx.zombies.tools.place(s.gong, X, Math.min(z, -78), DOWN);
    s.mind.x = X; s.mind.z = z + 20;
    if (d.step().fire) fired += 1;
  }
  assert.equal(fired, 0, 'not a shot at it');
  assert.equal(s.said('alarm').length, 0, 'and out of its light before the moment is over');
  assert.ok(d.bot.stats.seconds.gong > 1, `${d.bot.stats.seconds.gong} s of it`);
  assert.equal(d.bot.me.awake.length, 0);
  // It knows of it from the radar before it sees it, and does not walk up to its light: it stops as
  // far off as the light goes while the figure faces it or shows it a side, and goes on when that
  // has turned its back.
  const w = street({ px: 0, pz: -52, look: [X, -60] });
  const b = driven(w);
  const sees = b.bot.me.sees;
  b.bot.me.sees = () => false;                  // (not in its picture: the radar is all it has)
  let least = Infinity;
  for (let t = 0; t < 9; t += STEP) { w.stare(X + 5, Z); b.step(); least = Math.min(least, Math.hypot(w.gong.pos.x - w.player.pos.x, w.gong.pos.z - w.player.pos.z)); }
  assert.ok(least > G.sees - 1 && least < G.sees + 9.5, `it waits ${least.toFixed(1)} m off`);
  assert.ok(b.bot.stats.seconds.gong > 3, `${b.bot.stats.seconds.gong} s of it`);
  b.bot.me.sees = sees;
  const stood = w.player.pos.z;
  for (let t = 0; t < 3; t += STEP) { w.stare(X, Z - 20); b.step(); }
  assert.ok(w.player.pos.z < stood - 5, `${(stood - w.player.pos.z).toFixed(1)} m on behind its back`);
  assert.equal(w.said('look').length, 0);
  // Rung: it is a target like any other. (Nobody it calls is let come here, so that every round is for it;
  // how many of them hit is the bot's luck.)
  const o = street({ px: 0, pz: -86 });
  until(o, () => o.said('alarm').length > 0);
  const e = driven(o);
  let at = 0;
  for (let t = 0; t < 12 && o.gong.health > 0; t += STEP) if (e.step().fire) at += 1;
  assert.ok(at > 0 && o.gong.health <= 0, `${at} steps with a finger on the trigger, ${o.gong.health} health left`);
  // With nobody of its kind there the habit is not there either.
  withNumbers([[G, 'count', 0]], () => {
    const n = stage({ seed: 4481, guns: true });
    n.start();
    const f = driven(n);
    for (let t = 0; t < 1; t += STEP) f.step();
    assert.deepEqual([f.bot.me.shy.length, f.bot.stats.seconds.gong], [0, undefined]);
  });
}));
