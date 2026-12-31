// Tests in Node of the companions' guns (src/campaign/squadguns.js), of what a companion does
// (src/campaign/squadmind.js) and of their share in the squad's part (src/campaign/squad.js), on
// the stage of the squad's own tests: the real campaign, chapter, horde and player's body.
//
// What it pins: the chance to hit by distance; each gun's damage and reach; whom they shoot, in
// the order of the design, and whom never (one asleep, one in the player's aim, one behind a
// wall, one with a survivor in the line); the reaction to a new target; the rifle's, the
// shotgun's and the SMG's rounds, magazines and reloads; the round that is held back; that a
// round is a real ray with source 'squad' and its streak starts at the companion's own gun
// (told so by the guns, and drawn so by src/effects.js);
// that no survivor's shot harms a survivor; the figure's poses and facing with a gun; what is
// told (events, snapshot, tally); that a sleeping Stander is woken by the player and by shots,
// not by a companion's nearness; and that a run of one has no gun at all.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, alone, noLead, STEP, NORTH, SOUTH } from '../tools/lib/squad-stage.js';

const { hitChance, reachOf, roundDamage, withinAngle, leftToHuman, atMate, lineClear, ruleOf, GUNS } = await import('../src/campaign/squadguns.js');
const { RULES, decide, unable, fight, keepSlot } = await import('../src/campaign/squadmind.js');
const { gunPose, COMPANIONS } = await import('../src/campaign/squad.js');

const S = CONFIG.campaign.squad;
const R = CONFIG.campaign.rules;
const DEG = Math.PI / 180;
const EAST = -Math.PI / 2;        // a yaw: looking along +X
const STILL = { hpMul: 50, speedMul: 0.001 };     // an infected that stays where it is put and outlasts a scene

/** The squad on the street, the player at (0.5, -30) looking up the road (north), nobody else about. */
function street(options = {}) {
  const s = stage({ horde: false, ...options });
  s.start();
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(2);
  // What the guns tell, copied as it is told (the payloads are reused), each with the run's clock.
  const told = { fires: [], reloads: [], rounds: [], hits: [], playerShots: 0 };
  // The scene's own clock: the seconds of the steps made since it was set.
  let clock = 0;
  const update = s.player.update;
  s.player.update = (dt) => { clock += dt; return update.call(s.player, dt); };
  const now = () => clock;
  s.events.on('campaign:squad:fire', (e) => told.fires.push({ t: now(), ...e }));
  s.events.on('campaign:squad:reload', (e) => told.reloads.push({ t: now(), ...e }));
  s.events.on('weapon:trace', (e) => told.rounds.push({ t: now(), who: e.who, index: e.index, gun: e.weaponId, kind: e.kind, source: e.source, from: { ...e.from }, to: { ...e.to } }));
  s.events.on('zombie:hit', (e) => told.hits.push({ t: now(), source: e.source, damage: e.damage, killed: e.killed, zombie: e.zombie }));
  s.events.on('weapon:fire', () => { told.playerShots += 1; });
  const snap = (id) => s.campaign.snapshot().squad.find((m) => m.id === id);
  const fig = (id) => s.squad().figures().find((f) => f.id === id);
  const tally = (id) => s.squad().tally().find((t) => t.id === id);
  const put = (type, x, z, mods = STILL, opts = {}) => s.spawnOne(type, x, z, mods, { rise: false, ...opts });
  const of = (list, who) => list.filter((e) => e.who === who);
  return { ...s, told, snap, fig, tally, spawn: put, of: of, now };
}
const near = (a, b, by = 1e-9) => Math.abs(a - b) <= by;
/** Every round hits (or none does): the game's random source answers one number. */
function always(s, number) { s.ctx.rng = () => number; }

// ---- the numbers ------------------------------------------------------------------------------------

test('guns: the chance to hit is 0.75 up to 8 m, 0.5 at 20 m, 0.25 at 35 m, straight lines between, and nothing beyond', () => {
  assert.deepEqual(S.hit, [[8, 0.75], [20, 0.5], [35, 0.25]]);
  const rows = [[0, 0.75], [4, 0.75], [8, 0.75], [14, 0.625], [20, 0.5], [27.5, 0.375], [35, 0.25], [35.01, 0], [60, 0]];
  for (const [metres, chance] of rows) assert.ok(near(hitChance(S.hit, metres), chance, 1e-12), `${metres} m: ${hitChance(S.hit, metres)}, expected ${chance}`);
  assert.equal(hitChance(S.hit, NaN), 0);
  assert.equal(hitChance([], 5), 0);
});

test('guns: 老周 carries the rifle, 阿慧 the shotgun, 石头 the SMG; a round does the gun\'s damage, the shotgun\'s falling from 70 at 6 m to 25 at 12 m, beyond which it does not reach', () => {
  assert.deepEqual(GUNS, { zhou: 'rifle', hui: 'shotgun', shitou: 'smg' });
  assert.deepEqual(COMPANIONS.map((w) => GUNS[w.id]), ['rifle', 'shotgun', 'smg']);
  assert.deepEqual(S.guns, {
    smg: { damage: 9, interval: 0.1, burst: [3, 5], rest: [0.4, 0.8], mag: 30, reload: 2.0 },
    rifle: { damage: 34, interval: 1.0, mag: 10, reload: 2.2 },
    shotgun: { damage: [70, 25], range: [6, 12], interval: 1.0, mag: 6, reload: 2.6 },
  });
  assert.deepEqual([S.reaction, S.leaveAim, S.backArc, S.close], [0.35, 12, 90, 3]);
  assert.deepEqual(S.fight, { threat: 6, clear: 0.5, guard: 6, onDowned: 2, onMate: 2, scan: 0.2, rays: 6, show: 0.25, topUp: 3, hold: 0.2 });
  for (const m of [0, 10, 34]) assert.deepEqual([roundDamage(S.guns.rifle, m), roundDamage(S.guns.smg, m)], [34, 9]);
  const shot = [[0, 70], [6, 70], [7.5, 58.75], [9, 47.5], [12, 25], [20, 25]];
  for (const [metres, damage] of shot) assert.ok(near(roundDamage(S.guns.shotgun, metres), damage, 1e-9), `${metres} m: ${roundDamage(S.guns.shotgun, metres)}`);
  assert.deepEqual([reachOf(S, S.guns.rifle), reachOf(S, S.guns.smg), reachOf(S, S.guns.shotgun)], [35, 35, 12]);
});

// ---- whom, as rules -----------------------------------------------------------------------------------

const HUMAN = { x: 0, z: 0, yaw: NORTH, alive: true, down: false, reloading: false };
const at = (bearing, metres) => ({ x: Math.sin(bearing * DEG) * metres, z: -Math.cos(bearing * DEG) * metres });   // bearing: degrees right of north

test('guns: an infected within 12 degrees of the player\'s aim is the player\'s own, unless it is within 3 m of them or they reload or are down', () => {
  assert.ok(withinAngle(12, 0, 0, NORTH, 0, -10) && withinAngle(12, 0, 0, SOUTH, 0, 10) && withinAngle(12, 0, 0, EAST, 10, 0));
  assert.ok(!withinAngle(12, 0, 0, NORTH, 0, 10) && !withinAngle(12, 0, 0, NORTH, 10, 0));
  for (const [bearing, metres, left] of [[0, 10, true], [11.5, 10, true], [-11.5, 30, true], [12.5, 10, false], [-13, 10, false], [90, 10, false], [180, 10, false], [0, 2.9, false], [5, 3, false], [0, 3.1, true]]) {
    const p = at(bearing, metres);
    assert.equal(leftToHuman(S, HUMAN, p.x, p.z), left, `${bearing} degrees off the aim at ${metres} m`);
  }
  const ahead = at(0, 10);
  assert.equal(leftToHuman(S, { ...HUMAN, reloading: true }, ahead.x, ahead.z), false, 'the player changes a magazine');
  assert.equal(leftToHuman(S, { ...HUMAN, down: true }, ahead.x, ahead.z), false, 'the player is down');
  assert.equal(leftToHuman(S, { ...HUMAN, shuts: true }, ahead.x, ahead.z), false, 'the player has the storehouse\'s shutter to pull');
  assert.equal(leftToHuman(S, { ...HUMAN, alive: false }, ahead.x, ahead.z), false, 'the player is dead');
});

test('guns: a round\'s line is not free while a living survivor nearer than the target stands within 0.5 m of it', () => {
  const body = (x, z, alive = true) => ({ pos: { x, z }, alive });
  const me = body(0, 0);
  const clear = (others) => lineClear(S.fight.clear, 0, 0, 0, -10, [me, ...others], me);
  assert.equal(clear([]), true, 'the one who shoots does not count');
  assert.equal(clear([body(0.49, -5)]), false);
  assert.equal(clear([body(-0.49, -9.9)]), false);
  assert.equal(clear([body(0.51, -5)]), true, 'half a metre and a little: free');
  assert.equal(clear([body(0, -10.5)]), true, 'beyond the target');
  assert.equal(clear([body(0.2, 0.5)]), true, 'behind the gun');
  assert.equal(clear([body(0, -5, false)]), true, 'the dead are no reason to hold');
  assert.equal(clear([body(3, -5), body(0.3, -2)]), false, 'any one of them');
  assert.equal(lineClear(S.fight.clear, 0, 0, 0, 0, [body(0, 0)], me), true, 'no line at all');
});

test('guns: whom a companion shoots, the first rule that matches: near the player or at their back, on somebody down, a spitter, within 6 m of itself, the nearest it sees; and never one asleep, the player\'s own, or out of reach', () => {
  const me = { x: 2, z: 3, reach: 35 };
  const one = (over) => ({ x: 20, z: 3, asleep: false, hunts: false, strikes: false, onDowned: false, spits: false, ...over });
  const rule = (it, human = HUMAN, who = me) => ruleOf(S, who, human, one(it));
  // 5: awake and in reach, and nothing else to say of it.
  assert.equal(rule({}), 5);
  // 4: within 6 m of the companion itself.
  assert.equal(rule({ x: 2, z: 8.9 }), 4);
  assert.equal(rule({ x: 2, z: 9.1 }), 5);
  // 3: a spitter, wherever it is in reach.
  assert.equal(rule({ spits: true }), 3);
  // 2: on a survivor who is down.
  assert.equal(rule({ onDowned: true }), 2);
  // 1: within 3 m of the player ...
  assert.equal(rule({ x: 2.9, z: 0 }), 1);
  assert.equal(rule({ x: 3.1, z: 0 }), 4, '3.1 m from the player: only near the companion');
  // ... or going for the player from outside the 90 degrees they look into: it hunts them and
  // strikes, or it hunts them within 6 m.
  assert.equal(rule({ x: 0, z: 5, hunts: true }), 1, 'behind the player, hunting them, 5 m off');
  assert.equal(rule({ x: 0, z: 5, hunts: false }), 4, 'behind the player but after somebody else');
  assert.equal(rule({ x: 0, z: 12, hunts: true }), 5, 'hunting them from 12 m: not yet');
  assert.equal(rule({ x: 0, z: 12, hunts: true, strikes: true }), 1, 'striking at them from behind');
  assert.equal(rule({ ...at(44, 5), hunts: true }), 5, 'inside the 90 degrees: the player sees it');
  assert.equal(rule({ ...at(46, 5), hunts: true }), 1, 'just outside them');
  // The first match wins: a spitter on somebody down within 3 m of the player is rule 1; and so on down.
  assert.equal(rule({ x: 1, z: 1, spits: true, onDowned: true }), 1);
  assert.equal(rule({ x: 2, z: 6, spits: true, onDowned: true }), 2);
  assert.equal(rule({ x: 2, z: 6, spits: true }), 3);
  // Never: asleep, whatever else it is.
  assert.equal(rule({ x: 1, z: 1, asleep: true }), 0);
  assert.equal(rule({ x: 2, z: 4, asleep: true, spits: true }), 0);
  // Never: the player's own (in their aim, beyond 3 m, while they neither reload nor are down).
  assert.equal(rule({ x: 0, z: -10 }), 0);
  assert.equal(rule({ x: 0, z: -10, spits: true }), 0);
  assert.equal(rule({ x: 0, z: -2.5 }), 1, 'in the aim but within 3 m');
  assert.equal(rule({ x: 0, z: -10 }, { ...HUMAN, reloading: true }), 5);
  assert.equal(rule({ x: 0, z: -10 }, { ...HUMAN, down: true }), 5);
  // Never: beyond the gun's reach. The shotgun reaches 12 m.
  assert.equal(rule({ x: 38, z: 3 }), 0);
  assert.equal(rule({ x: 15, z: 3 }, HUMAN, { ...me, reach: 12 }), 0);
  assert.equal(rule({ x: 13, z: 3 }, HUMAN, { ...me, reach: 12 }), 5);
  // A player who is dead is nobody to cover.
  assert.equal(rule({ x: 1, z: 1 }, { ...HUMAN, alive: false }), 4);
});

// ---- what a companion does ---------------------------------------------------------------------------

test('mind: each rule answers for itself, and the first of the list that answers names what a companion does', () => {
  const facts = (over) => ({ alive: true, down: false, lost: false, waiting: false, target: null, reloading: false, ...over });
  const target = { id: 7 };
  // (The rules between these three, and the order of all of them, are test/campaign-squadlife.test.js.)
  assert.deepEqual([RULES[0].name, RULES[RULES.length - 1].name], ['unable', 'slot']);
  assert.ok(RULES.findIndex((r) => r.name === 'fight') > 0);
  assert.deepEqual([RULES[0].decide, RULES.find((r) => r.name === 'fight').decide, RULES[RULES.length - 1].decide], [unable, fight, keepSlot]);
  // unable: the dead, the downed and the lost do nothing of their own; anybody else is not its business.
  assert.equal(unable(facts({})), null);
  assert.equal(unable(facts({ alive: false, target })), 'slot');
  assert.equal(unable(facts({ down: true, target })), 'slot');
  assert.equal(unable(facts({ lost: true, target })), 'slot');
  // fight: with a target, also while a magazine is changed; without one it has nothing to say.
  assert.equal(fight(facts({ target })), 'fight');
  assert.equal(fight(facts({ target, reloading: true })), 'fight');
  assert.equal(fight(facts({})), null);
  assert.equal(fight(facts({ reloading: true })), null);
  // slot: always.
  assert.equal(keepSlot(facts({ target })), 'slot');
  // The list, in its order.
  assert.equal(decide(facts({})), 'slot');
  assert.equal(decide(facts({ target })), 'fight');
  assert.equal(decide(facts({ target, down: true })), 'slot');
  assert.equal(decide(facts({ target, waiting: true })), 'fight', 'in the first room too');
  // Another rule goes where it is put: before `fight` it wins over a target, after it it does not.
  const lift = { name: 'lift', decide: (f) => (f.friendDown ? 'lift' : null) };
  const [first, shoot, last] = [RULES[0], RULES.find((r) => r.name === 'fight'), RULES[RULES.length - 1]];
  const before = [first, lift, shoot, last];
  const after = [first, shoot, lift, last];
  assert.equal(decide(facts({ target, friendDown: true }), before), 'lift');
  assert.equal(decide(facts({ target, friendDown: true }), after), 'fight');
  assert.equal(decide(facts({ friendDown: true }), after), 'lift');
  assert.equal(decide(facts({}), []), 'slot', 'a list that says nothing: the slot');
});

test('guns: the figure of somebody who stands shows what the gun does: reload, fire, aim; whoever walks or is down is drawn so; and a pose once taken is kept 0.35 s', () => {
  const F = S.figure;
  const pose = (was, legs, kept, reloading, firing, target) => gunPose(F, was, legs, kept, reloading, firing, target);
  // The legs first.
  for (const legs of ['walk', 'sprint', 'down', 'dead']) assert.equal(pose('aim', legs, 5, true, true, true), legs);
  // Standing: reload before fire before aim before stand.
  assert.equal(pose('stand', 'stand', 5, false, false, false), 'stand');
  assert.equal(pose('stand', 'stand', 5, false, false, true), 'aim');
  assert.equal(pose('aim', 'stand', 5, false, true, true), 'fire');
  assert.equal(pose('fire', 'stand', 5, true, true, true), 'reload');
  assert.equal(pose('reload', 'stand', 5, false, false, false), 'stand');
  // Kept `hold` seconds, each of the four; a pose of the legs that ends lets the gun's pose in at once.
  for (const was of ['stand', 'aim', 'fire', 'reload']) {
    const want = was === 'aim' ? 'fire' : 'aim';
    assert.equal(pose(was, 'stand', F.hold - 0.01, false, want === 'fire', true), was, `${was} is kept`);
    assert.equal(pose(was, 'stand', F.hold, false, want === 'fire', true), want, `${was} has been kept long enough`);
  }
  assert.equal(pose('walk', 'stand', 0, false, false, true), 'aim');
});

// ---- in play: one target ---------------------------------------------------------------------------------

test('guns: a companion with a target turns to it, brings the gun up and fires 0.35 s after it took it; the round is a real ray with source \'squad\', its streak starts at its own gun, and it is no shot of the player\'s', () => noLead(() => {
  const s = street();
  always(s, 0);
  assert.ok(s.squad().guns, 'a run with companions has guns');
  assert.deepEqual(s.campaign.snapshot().squad.map((m) => [m.id, m.gun, m.mag, m.reloading, m.target, m.doing]), [
    ['you', null, 0, false, null, 'free'], ['zhou', 'rifle', 10, false, null, 'slot'], ['hui', 'shotgun', 6, false, null, 'slot'], ['shitou', 'smg', 30, false, null, 'slot'],
  ]);
  // One awake infected 12 m behind the squad, in nobody's way: the rifle and the SMG reach it.
  const z = s.spawn('walker', 0.5, -15);
  const health = z.health;
  let took = null;
  for (let i = 0; i < 40 && took === null; i++) { s.step(); if (s.snap('zhou').target !== null) took = s.now(); }
  assert.ok(took !== null && s.snap('zhou').target === z.id, 'the rifle has it within one look (0.2 s) and a step');
  assert.equal(s.snap('zhou').doing, 'fight');
  assert.equal(s.told.fires.length, 0, 'not yet');
  s.run(1.2);
  const first = s.of(s.told.fires, 'zhou')[0];
  assert.ok(first, 'the rifle fired');
  assert.ok(first.t - took >= S.reaction - 1e-9 && first.t - took <= S.reaction + 2 * STEP, `the first round ${(first.t - took).toFixed(3)} s after the target was taken`);
  assert.deepEqual([first.who, first.index, first.gun, first.shots, first.target], ['zhou', 0, 'rifle', 1, z.id]);
  // The ray: the infected is hit, by 'squad', for the rifle's damage.
  const hit = s.told.hits.find((h) => h.zombie === z);
  assert.ok(hit && hit.source === 'squad' && near(hit.damage, 34 * S.damageMul) && z.health < health);
  // The streak: a round of the squad's, from a muzzle that is the companion's own.
  const zhou = s.mate('zhou');
  const round = s.of(s.told.rounds, 'zhou')[0];
  assert.deepEqual([round.source, round.gun, round.index, round.kind], ['squad', 'rifle', 0, 'zombie']);
  assert.ok(Math.hypot(round.from.x - zhou.pos.x, round.from.z - zhou.pos.z) < 1.3 && round.from.y > 0.9 && round.from.y < 1.9, `the muzzle is by the body: ${JSON.stringify(round.from)}`);
  assert.ok(Math.hypot(round.from.x - s.player.pos.x, round.from.z - s.player.pos.z) > 1.5, 'and not by the player');
  assert.ok(Math.hypot(round.to.x - z.pos.x, round.to.z - z.pos.z) < 1, 'it ends in the body');
  assert.deepEqual([round.from.x, round.from.y, round.from.z], [first.x, first.y, first.z], 'the shot is told from the place of the gun');
  assert.equal(s.told.playerShots, 0, 'weapon:fire is the player\'s event: no companion sends it');
  // The figure: it faces the infected with the gun up, or fires.
  const f = s.fig('zhou');
  assert.ok(f.pose === 'aim' || f.pose === 'fire', f.pose);
  const d = Math.hypot(z.pos.x - f.x, z.pos.z - f.z);
  assert.ok((-Math.sin(f.yaw) * (z.pos.x - f.x) - Math.cos(f.yaw) * (z.pos.z - f.z)) / d > Math.cos(6 * DEG), 'it faces what it shoots');
  const t = s.tally('zhou');
  assert.ok(t.shots >= 1 && t.hits === t.shots && near(t.damage, 34 * S.damageMul * t.hits, 1e-6) && t.kills === 0 && t.cone === 0 && t.held === 0 && t.bursts === t.shots);
  assert.ok(t.seconds.fight > 1 && t.seconds.fight <= 1.2 + 40 * STEP);
  // The shotgun does not reach 12 m and more: 阿慧 keeps her slot and shoots nobody.
  assert.deepEqual([s.snap('hui').target, s.snap('hui').doing, s.tally('hui').shots], [null, 'slot', 0]);
}));

test('guns: the streak of every round starts where the figure\'s muzzle is drawn in that step, for each of the three guns', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  s.spawn('walker', zhou.pos.x, zhou.pos.z + 7);
  const out = { x: 0, y: 0, z: 0 };
  const by = {};
  let off = 0;
  s.events.on('weapon:trace', (e) => {
    if (e.source !== 'squad') return;
    s.squad().look.muzzle(e.index, out);
    by[e.who] = (by[e.who] || 0) + 1;
    off = Math.max(off, Math.hypot(e.from.x - out.x, e.from.y - out.y, e.from.z - out.z));
    // And the muzzle is a gun's length ahead of the body, toward the target: not at the shoulder.
    const b = s.mate(e.who);
    assert.ok(Math.hypot(out.x - b.pos.x, out.z - b.pos.z) > 0.45, `${e.who}'s muzzle is ${Math.hypot(out.x - b.pos.x, out.z - b.pos.z).toFixed(2)} m from the middle of its body`);
  });
  s.run(4);
  assert.ok(by.zhou > 0 && by.hui > 0 && by.shitou > 0, `all three fired: ${JSON.stringify(by)}`);
  assert.equal(off, 0);
}));

test('guns: a round hits with the chance of its distance: under it the infected is struck, over it the round passes beside the body into the world and harms nobody', () => noLead(() => {
  // 老周 stands 3.4 m behind the player: an infected 5 m behind him is at 0.75, one 12 m behind at 0.75 - 0.25 * 4 / 12.
  for (const [metres, chance] of [[5, 0.75], [12, 0.75 - (0.25 * 4) / 12]]) {
    for (const [number, struck] of [[chance - 0.01, true], [chance + 0.01, false]]) {
      const s = street();
      const zhou = s.mate('zhou');
      const z = s.spawn('walker', zhou.pos.x, zhou.pos.z + metres);
      always(s, number);
      s.run(1.3);
      const rounds = s.of(s.told.rounds, 'zhou');
      assert.ok(rounds.length >= 1, 'the rifle fired');
      const hits = s.told.hits.filter((h) => h.zombie === z && h.source === 'squad' && near(h.damage, 34 * S.damageMul)).length;
      assert.equal(hits > 0, struck, `${metres} m, the source says ${number.toFixed(3)}: ${hits} hits of ${rounds.length} rounds`);
      if (!struck) {
        assert.deepEqual([z.health, s.told.hits.filter((h) => h.zombie === z).length], [z.maxHealth, 0], 'a round that misses harms nobody: the infected is whole and no blow is told');
        assert.ok(rounds.every((r) => r.kind !== 'zombie'), 'a round that misses strikes no infected');
        const r = rounds[0];
        const past = Math.hypot(r.to.x - r.from.x, r.to.z - r.from.z);
        assert.ok(past > metres - 1, 'it goes on past the body');
      }
      assert.equal(s.tally('zhou').hits, struck ? s.tally('zhou').shots : 0);
    }
  }
}));

// ---- in play: the three guns -----------------------------------------------------------------------------

test('guns: the rifle fires one round a second, ten to a magazine, and changes it in 2.2 s, told with whether an infected is within 6 m', () => noLead(() => {
  const s = street();
  always(s, 0.99);                                   // every round misses: the infected stays where it is
  const zhou = s.mate('zhou');
  s.spawn('walker', zhou.pos.x, zhou.pos.z + 12);
  s.run(11);
  const rounds = s.of(s.told.rounds, 'zhou');
  assert.equal(rounds.length, 10, 'a magazine');
  for (let i = 1; i < rounds.length; i++) assert.ok(near(rounds[i].t - rounds[i - 1].t, 1, 1e-6), `round ${i + 1} came ${(rounds[i].t - rounds[i - 1].t).toFixed(3)} s after the one before`);
  assert.equal(s.of(s.told.fires, 'zhou').length, 10, 'every shot of the rifle is told');
  const reload = s.of(s.told.reloads, 'zhou');
  assert.equal(reload.length, 1);
  assert.deepEqual([reload[0].index, reload[0].gun, reload[0].seconds, reload[0].pressed], [0, 'rifle', 2.2, false]);
  assert.ok(near(reload[0].t, rounds[9].t, 1e-9), 'it begins with the last round');
  assert.deepEqual([s.snap('zhou').mag, s.snap('zhou').reloading], [0, true]);
  assert.equal(s.fig('zhou').pose, 'reload');
  assert.equal(s.snap('zhou').doing, 'fight', 'it goes on facing what it will shoot');
  // 2.2 s later the magazine is full and the next round leaves.
  s.run(reload[0].t + 2.2 - s.now() - 2 * STEP);
  assert.equal(s.of(s.told.rounds, 'zhou').length, 10, 'no round while the magazine is changed');
  s.run(4 * STEP + S.figure.hold);
  const next = s.of(s.told.rounds, 'zhou')[10];
  assert.ok(next && next.t - reload[0].t >= 2.2 - 1e-9 && next.t - reload[0].t < 2.2 + S.figure.hold + 3 * STEP, 'the eleventh round follows the reload');
  assert.deepEqual([s.snap('zhou').mag, s.snap('zhou').reloading, s.tally('zhou').reloads], [9, false, 1]);
  // Pressed: an infected within 6 m when the magazine is changed.
  const s2 = street();
  always(s2, 0.99);
  const b = s2.mate('zhou');
  s2.spawn('walker', b.pos.x, b.pos.z + 5);
  s2.run(10.5);
  assert.deepEqual(s2.of(s2.told.reloads, 'zhou').map((r) => r.pressed), [true]);
  // One asleep within 6 m does not press anybody.
  const s3 = street();
  always(s3, 0.99);
  const c = s3.mate('zhou');
  s3.spawn('walker', c.pos.x - 2.5, c.pos.z + 3, STILL, { dormant: true });
  s3.spawn('walker', c.pos.x + 0.5, c.pos.z + 12);
  s3.run(10.5);
  assert.deepEqual(s3.of(s3.told.reloads, 'zhou').map((r) => r.pressed), [false]);
}));

test('guns: somebody who walks changes the magazine as somebody who stands does: once, for the gun\'s seconds, with no round in between', () => withSquad({ size: 2 }, () => {
  const s = street();
  always(s, 0.99);
  const zhou = s.mate('zhou');
  // The player walks slowly up the road with 老周 behind them, an infected following at its own pace.
  const it = s.spawn('walker', zhou.pos.x, zhou.pos.z + 9, { hpMul: 50, speedMul: 1 });
  let walking = 0;
  const dir = { x: 0, z: 0 };
  for (let i = 0; i < 16 * 60; i++) {
    s.campaign.chapter.fields.route.sampleDir(s.player.pos.x, s.player.pos.z, dir);
    s.toward(s.player.pos.x + dir.x * 2, s.player.pos.z + dir.z * 2);
    s.st.moveX *= 0.4; s.st.moveY *= 0.4;            // the stick pushed a little: a slow walk the infected keeps up with
    s.step();
    if (s.fig('zhou').pose === 'walk' && s.snap('zhou').reloading) walking += 1;
  }
  s.keys(0, 0);
  const rounds = s.of(s.told.rounds, 'zhou');
  const reloads = s.of(s.told.reloads, 'zhou');
  assert.ok(it.alive && rounds.length > 10, `more than a magazine was fired (${rounds.length} rounds)`);
  assert.ok(walking > 30, `and a magazine was changed on the walk (${walking} steps walking with the magazine out)`);
  assert.equal(reloads.length, 1, 'told once');
  const between = rounds.filter((r) => r.t > reloads[0].t + 1e-9 && r.t < reloads[0].t + 2.2 - 1e-9).length;
  assert.equal(between, 0, 'no round while the magazine is changed');
  assert.ok(rounds.some((r) => r.t >= reloads[0].t + 2.2 - 1e-9), 'and rounds again after it');
  assert.equal(s.tally('zhou').reloads, 1);
}));

test('guns: the SMG fires bursts of three to five rounds a tenth of a second apart and rests 0.4 to 0.8 s after each; thirty rounds, then 2.0 s for the magazine', () => noLead(() => {
  for (const [number, burst, rest] of [[0.999, 5, 0.8], [0.5, 4, 0.6], [0.3, 3, 0.52]]) {
    const s = street();
    always(s, number);                               // the length of a burst, its rest, and (0.3: a hit) each round
    const b = s.mate('shitou');
    s.spawn('walker', b.pos.x, b.pos.z + 12, { hpMul: 500, speedMul: 0.001 });
    s.run(12);
    const rounds = s.of(s.told.rounds, 'shitou');
    const fires = s.of(s.told.fires, 'shitou');
    assert.ok(rounds.length >= 30, `${rounds.length} rounds`);
    // The first magazine, burst by burst.
    const groups = [];
    for (const r of rounds.slice(0, 30)) {
      const last = groups[groups.length - 1];
      if (last && r.t - last[last.length - 1] < 0.15) last.push(r.t); else groups.push([r.t]);
    }
    const full = groups.slice(0, Math.floor(30 / burst));
    for (const g of full) {
      assert.equal(g.length, burst, `a burst of ${burst}`);
      for (let i = 1; i < g.length; i++) assert.ok(near(g[i] - g[i - 1], 0.1, 1e-6), `${(g[i] - g[i - 1]).toFixed(3)} s between two rounds`);
    }
    for (let i = 1; i < full.length; i++) {
      const gap = full[i][0] - full[i - 1][burst - 1];
      assert.ok(gap >= rest - 1e-6 && gap <= rest + STEP + 1e-6, `a rest of ${gap.toFixed(3)} s, expected ${rest}`);
    }
    assert.deepEqual(fires.slice(0, full.length).map((f) => f.shots), full.map(() => burst), 'a burst is told once, with its rounds');
    assert.ok(fires.slice(0, full.length).every((f, i) => near(f.t, full[i][0], 1e-9)));
    // The magazine: thirty, then 2.0 s.
    const reload = s.of(s.told.reloads, 'shitou')[0];
    assert.deepEqual([reload.gun, reload.seconds, reload.index], ['smg', 2.0, 2]);
    assert.ok(near(reload.t, rounds[29].t, 1e-9));
    assert.ok(rounds[30].t - reload.t >= 2.0 - 1e-9, 'no round while it is changed');
  }
}));

test('guns: the shotgun fires only inside 12 m, one round a second, six to a magazine, 2.6 s to change it; its damage is what the distance leaves of it', () => noLead(() => {
  const s = street();
  always(s, 0);
  const b = s.mate('hui');
  const z = s.spawn('walker', b.pos.x, b.pos.z + 13, { hpMul: 500, speedMul: 0.001 });
  s.run(2);
  assert.deepEqual([s.snap('hui').target, s.tally('hui').shots], [null, 0], 'at 13 m it has no target');
  z.pos.z = b.pos.z + 6.5;                            // (every round that strikes pushes it a little farther off)
  s.run(9);
  const rounds = s.of(s.told.rounds, 'hui');
  assert.ok(rounds.length >= 6, `${rounds.length} rounds`);
  for (let i = 1; i < 6; i++) assert.ok(near(rounds[i].t - rounds[i - 1].t, 1, 1e-6));
  const hits = s.told.hits.filter((h) => h.zombie === z && h.t <= rounds[5].t + 1e-9 && !near(h.damage, 34 * S.damageMul) && !near(h.damage, 9 * S.damageMul));
  assert.equal(hits.length, 6);
  for (const h of hits) assert.ok(h.damage >= 25 * S.damageMul && h.damage < 70 * S.damageMul, `a round's damage ${h.damage.toFixed(1)}`);
  assert.ok(hits[5].damage < hits[0].damage, 'farther off it does less');
  // The first round, by its own distance: from the gun to where it struck.
  const metres = Math.hypot(rounds[0].to.x - b.pos.x, rounds[0].to.z - b.pos.z);
  assert.ok(Math.abs(hits[0].damage - roundDamage(S.guns.shotgun, metres) * S.damageMul) < 3, `${hits[0].damage.toFixed(1)} at ${metres.toFixed(1)} m`);
  const reload = s.of(s.told.reloads, 'hui')[0];
  assert.deepEqual([reload.gun, reload.seconds, reload.index], ['shotgun', 2.6, 1]);
  assert.ok(near(reload.t, rounds[5].t, 1e-9));
}));

test('guns: a round of a companion takes damageMul of what the gun\'s round does, for a gun of one number and for the shotgun; what the player deals is not scaled by it', () => noLead(() => {
  // Five metres off, inside the shotgun's first distance: its round does the whole 70 there.
  for (const [who, full] of [['zhou', S.guns.rifle.damage], ['hui', S.guns.shotgun.damage[0]], ['shitou', S.guns.smg.damage]]) {
    for (const mul of [1, 0.5]) withSquad({ damageMul: mul }, () => {
      const s = street();
      always(s, 0);
      const b = s.mate(who);
      const z = s.spawn('walker', b.pos.x, b.pos.z + 5, { hpMul: 500, speedMul: 0.001 });
      s.run(3);
      const rounds = s.of(s.told.rounds, who);
      assert.ok(rounds.length > 0, `${who} fires`);
      const then = s.told.hits.filter((h) => h.zombie === z && near(h.t, rounds[0].t));
      assert.ok(then.some((h) => near(h.damage, full * mul)), `${who} at ${mul}: ${then.map((h) => h.damage)}`);
      const had = z.health;
      s.ctx.zombies.damage(z, 10, { source: 'bullet' });
      assert.ok(near(had - z.health, 10), 'what is not the squad\'s is taken whole');
    });
  }
}));
test('guns: with nobody left to shoot, a magazine under half is changed after 3 s; one that is half full or more is not', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  const b = s.mate('zhou');
  const z = s.spawn('walker', b.pos.x, b.pos.z + 12);
  s.run(4.6);                                        // five rounds: half a magazine
  assert.equal(s.snap('zhou').mag, 5);
  s.ctx.zombies.remove(z);
  s.run(5);
  assert.equal(s.of(s.told.reloads, 'zhou').length, 0, 'half a magazine is kept');
  const z2 = s.spawn('walker', b.pos.x, b.pos.z + 12);
  s.run(1.5);                                        // one round more
  assert.equal(s.snap('zhou').mag, 4);
  s.ctx.zombies.remove(z2);
  s.run(2.5);
  assert.equal(s.of(s.told.reloads, 'zhou').length, 0, 'not before 3 s');
  s.run(1);
  assert.deepEqual(s.of(s.told.reloads, 'zhou').map((r) => [r.seconds, r.pressed]), [[2.2, false]]);
  s.run(2.3);
  assert.equal(s.snap('zhou').mag, 10);
}));

// ---- in play: whom, and whom never -------------------------------------------------------------------------

test('guns: nobody fires at an infected in the player\'s aim; they do when the player looks away, when it is within 3 m of the player, and while the player changes a magazine', () => noLead(() => {
  const s = street({ guns: true });
  always(s, 0.99);
  // 10 m up the road, where the player looks.
  const z = s.spawn('walker', 0.5, -40);
  s.run(2.5);
  assert.equal(s.told.rounds.length, 0, 'it is the player\'s');
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => s.snap(id).target), [null, null, null]);
  // The player looks 30 degrees aside: it is anybody's.
  s.player.yaw = NORTH + 30 * DEG;
  s.run(1.5);
  const before = s.told.rounds.length;
  assert.ok(before > 0, 'now they fire');
  // The player looks at it again: whoever was firing stops, also in the middle of a burst.
  s.player.yaw = NORTH;
  s.run(0.1);
  const after = s.told.rounds.length;
  s.run(2);
  assert.equal(s.told.rounds.length, after, 'and they leave it again');
  // The player changes a magazine: they cover them.
  const slot = s.ctx.weapons.current;
  slot.reloading = true;
  slot.reloadLeft = 3;
  s.run(1.5);
  assert.ok(s.told.rounds.length > after, 'while the player reloads');
  slot.reloading = false;
  s.run(0.1);
  // The player has the storehouse's shutter to pull (src/campaign/film.js): whoever comes is everybody's.
  const film = s.campaign.part('film');
  const own = Object.getOwnPropertyDescriptor(film, 'indoors');
  const covered = s.told.rounds.length;
  Object.defineProperty(film, 'indoors', { configurable: true, get: () => true });
  s.run(1.5);
  assert.ok(s.told.rounds.length > covered, 'while there is that chain to pull');
  Object.defineProperty(film, 'indoors', own);
  s.run(0.1);
  const settled = s.told.rounds.length;
  s.run(1.5);
  assert.equal(s.told.rounds.length, settled);
  // Within 3 m of the player it is everybody's, whatever the aim.
  z.pos.set(0.5, 0, -32.6);
  s.run(1.5);
  assert.ok(s.told.rounds.length > settled, 'within 3 m of the player');
  for (const id of ['zhou', 'hui', 'shitou']) assert.equal(s.tally(id).cone, 0, 'no round left for an infected that was the player\'s own');
}));

test('guns: nobody fires at one asleep, however near; nor at one behind a wall; and with the size at 1 there is no gun and nothing is told', () => noLead(() => {
  const s = street();
  always(s, 0);
  const zhou = s.mate('zhou');
  const sleeper = s.spawn('walker', zhou.pos.x, zhou.pos.z + 4, STILL, { dormant: true });
  s.run(3);
  assert.ok(sleeper.dormant && sleeper.health === sleeper.maxHealth);
  assert.equal(s.told.rounds.length + s.told.fires.length, 0, 'everything in sight sleeps: nobody fires');
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => [s.snap(id).target, s.snap(id).doing]), [[null, 'slot'], [null, 'slot'], [null, 'slot']]);
  // It wakes: now it is shot.
  s.ctx.zombies.wake(sleeper);
  s.run(1.5);
  assert.ok(s.told.rounds.length > 0 && sleeper.health < sleeper.maxHealth);
  s.ctx.zombies.remove(sleeper);
  s.run(0.5);
  // One behind a wall: the world's own ray from the gun is stopped, and so is the round.
  const world = s.ctx.world;
  let hidden = null;
  for (let r = 5; r <= 14 && !hidden; r += 1) {
    for (let a = 0; a < 32 && !hidden; a++) {
      const x = zhou.pos.x + Math.cos((a * Math.PI) / 16) * r;
      const z = zhou.pos.z + Math.sin((a * Math.PI) / 16) * r;
      if (Math.hypot(x - s.player.pos.x, z - s.player.pos.z) < 4) continue;
      const free = (b) => {
        const d = Math.hypot(x - b.pos.x, z - b.pos.z);
        const hit = world.raycast({ x: b.pos.x, y: 1.38, z: b.pos.z }, { x: (x - b.pos.x) / d, y: 0, z: (z - b.pos.z) / d }, d);
        return !hit || hit.dist >= d - 0.5;
      };
      if (s.mates().every((b) => !free(b) && Math.hypot(x - b.pos.x, z - b.pos.z) < 11) && s.campaign.chapter.fields.bySurvivor[0].isWalkable(x, z)) hidden = { x, z };
    }
  }
  assert.ok(hidden, 'the street has a place behind a wall');
  const count = s.told.rounds.length;
  const behind = s.spawn('walker', hidden.x, hidden.z);
  s.run(1.5);
  assert.equal(s.told.rounds.length, count, 'no round through a wall');
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => s.snap(id).target), [null, null, null]);
  assert.equal(behind.health, behind.maxHealth);
  // A run of one: no gun exists, and an infected beside the player draws nothing from anybody.
  alone(() => {
    const one = stage({ horde: false });
    let heard = 0;
    one.events.on('campaign:squad:fire', () => { heard += 1; });
    one.events.on('campaign:squad:reload', () => { heard += 1; });
    one.events.on('weapon:trace', () => { heard += 1; });
    one.start();
    one.open();
    one.put(0.5, -30, NORTH);
    one.spawnOne('walker', 0.5, -20, STILL, { rise: false });
    one.run(3);
    assert.equal(one.squad().guns, null);
    assert.equal(heard, 0);
    assert.deepEqual(Object.keys(one.campaign.snapshot().squad[0]).slice(-4), ['gun', 'mag', 'reloading', 'target']);
    one.games.enter('wave');
  });
}));

test('guns: a round whose line would first strike one asleep is held back: the sleeper in front of the target is neither struck nor woken, and with it gone the target is shot', () => withSquad({ size: 2 }, () => {
  const s = street();                                // 老周 alone with the player: nobody else has another line to the target
  always(s, 0);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  const sleeper = s.spawn('walker', zhou.pos.x, zhou.pos.z + 5, STILL, { dormant: true });
  const awake = s.spawn('walker', zhou.pos.x, zhou.pos.z + 11);
  s.run(3);
  assert.equal(s.snap('zhou').target, awake.id, '老周 has the one that is awake for a target');
  assert.equal(s.of(s.told.rounds, 'zhou').length, 0, 'and fires no round through the sleeper');
  assert.ok(sleeper.dormant && sleeper.health === sleeper.maxHealth && awake.health === awake.maxHealth);
  s.ctx.zombies.remove(sleeper);
  s.run(1.5);
  assert.ok(s.of(s.told.rounds, 'zhou').length > 0 && awake.health < awake.maxHealth, 'the line is free: it fires');
}));

test('guns: an infected whose prey is a companion and which is within 2 m of them is nobody\'s own; one whose prey is the player, one farther off, one at a dead companion are not; with onMate 0 none is', () => {
  assert.equal(S.fight.onMate, 2);
  const mate = (x, z, over) => ({ pos: { x, z }, alive: true, downed: false, ...over });
  const squad = [mate(0, 0), mate(5, 0), mate(-5, 0)];
  assert.equal(atMate(S, squad, 1, 5, 2), true, 'at 2 m');
  assert.equal(atMate(S, squad, 1, 5, 2.01), false, 'at 2.01 m');
  assert.equal(atMate(S, squad, 1, 6, 1), true);
  assert.equal(atMate(S, squad, 2, 5, 1), false, 'its prey is the other companion, 10 m off');
  assert.equal(atMate(S, squad, 0, 5, 1), false, 'its prey is the player: beside a companion it is still the player\'s');
  assert.equal(atMate(S, squad, 0, 0, 1), false, 'at the player');
  assert.equal(atMate(S, squad, -1, 5, 1), false, 'it hunts nobody');
  assert.equal(atMate(S, squad, undefined, 5, 1), false);
  assert.equal(atMate(S, squad, 7, 5, 1), false, 'nobody of that number');
  assert.equal(atMate(S, [squad[0], mate(5, 0, { downed: true })], 1, 5, 1), true, 'on the ground they are theirs to guard as well');
  assert.equal(atMate(S, [squad[0], mate(5, 0, { alive: false })], 1, 5, 1), false, 'a dead one is nobody');
  withSquad({ fight: { ...S.fight, onMate: 0 } }, () => {
    assert.equal(atMate(CONFIG.campaign.squad, squad, 1, 5, 1), false, 'with 0: never');
    assert.equal(atMate(CONFIG.campaign.squad, squad, 1, 5, 0), false, 'with 0: never, not even one that stands where the companion stands');
  });
  withSquad({ fight: { ...S.fight, onMate: 3.5 } }, () => {
    assert.equal(atMate(CONFIG.campaign.squad, squad, 1, 5, 3.4), true);
    assert.equal(atMate(CONFIG.campaign.squad, squad, 1, 5, 3.6), false);
  });
  // The order of targets: in the player's aim it is nobody's target (0) unless it is at a companion; then by the rules as they are.
  const human = { x: 0, z: 0, yaw: NORTH, alive: true, down: false, reloading: false };
  const me = { x: 3, z: -10, reach: 40 };
  const it = (over) => ({ x: 0, z: -10, asleep: false, hunts: false, strikes: false, onDowned: false, spits: false, ...over });
  assert.equal(ruleOf(S, me, human, it({})), 0, 'in the aim: the player\'s own');
  assert.equal(ruleOf(S, me, human, it({ onMate: true })), 4, 'at a companion: within 6 m of this one, rule 4');
  assert.equal(ruleOf(S, { ...me, x: 12 }, human, it({ onMate: true })), 5, 'and from farther off, rule 5');
  assert.equal(ruleOf(S, me, human, it({ onMate: true, onDowned: true })), 2);
  assert.equal(ruleOf(S, me, human, it({ onMate: true, asleep: true })), 0, 'one asleep stays asleep');
  assert.equal(ruleOf(S, { ...me, reach: 2 }, human, it({ onMate: true })), 0, 'and one out of the gun\'s reach out of reach');
});

test('guns: in the player\'s aim, an infected that is on a companion is shot by the squad and the rounds are counted apart from the cone; while its prey is the player, while it is more than 2 m from her, and with onMate 0, no round leaves', () => noLead(() => {
  const scene = (how) => {
    const s = street({ guns: true });
    always(s, 0);                                      // every round strikes
    const hui = s.mate('hui');
    const h = s.player;
    // The infected is held 6 m up the road, in the middle of the player's aim; 阿慧 is held `gap` metres to its left,
    // out of everybody's line to it.
    const at = { x: 0.5 - how.gap, z: -36 };
    const hold = () => { h.yaw = NORTH; hui.pos.x = at.x; hui.pos.z = at.z; hui.vel.set(0, 0, 0); s.step(); };
    // (how.yours: it is put while the player is the nearest to it, and keeps whom it hunts whoever comes nearer.)
    let z = how.yours ? s.spawn('walker', 0.5, -36, { hpMul: 50, speedMul: 0.001, damageMul: 0 }) : null;
    for (let i = 0; i < 0.5 / STEP; i++) hold();
    if (!z) z = s.spawn('walker', 0.5, -36, { hpMul: 50, speedMul: 0.001, damageMul: 0 });
    const preys = new Set();
    for (let i = 0; i < 4 / STEP; i++) {
      h.yaw = NORTH; h.pitch = 0;
      hui.pos.x = at.x; hui.pos.z = at.z; hui.vel.set(0, 0, 0);
      z.pos.x = 0.5; z.pos.z = -36;
      s.step();
      preys.add(z.prey);
    }
    assert.ok(leftToHuman(S, { x: h.pos.x, z: h.pos.z, yaw: h.yaw, alive: true, down: false, reloading: false }, z.pos.x, z.pos.z), 'it stands in the player\'s aim, beyond 3 m');
    const tallies = ['zhou', 'hui', 'shitou'].map((id) => s.tally(id));
    return { s, z, preys: [...preys], rounds: s.told.rounds.length, hits: s.told.hits.filter((e) => e.zombie === z).length, cone: tallies.reduce((a, t) => a + t.cone, 0), mate: tallies.reduce((a, t) => a + t.mate, 0), shots: tallies.reduce((a, t) => a + t.shots, 0), playerShots: s.told.playerShots };
  };
  const hers = scene({ gap: 1.5 });
  assert.deepEqual(hers.preys, [2], 'its prey is 阿慧');
  assert.ok(hers.rounds > 0 && hers.hits > 0, `the squad shoots it: ${hers.rounds} rounds`);
  assert.deepEqual([hers.cone, hers.mate, hers.playerShots], [0, hers.shots, 0], 'every round is counted as one at a companion\'s, none as one into the player\'s cone');
  const far = scene({ gap: 2.5 });
  assert.deepEqual(far.preys, [2]);
  assert.deepEqual([far.rounds, far.hits, far.cone, far.mate], [0, 0, 0, 0], '2.5 m from her: it is the player\'s own');
  const keep = CONFIG.campaign.prey.keep;
  CONFIG.campaign.prey.keep = 1e6;
  let yours;
  try { yours = scene({ gap: 1.5, yours: true }); } finally { CONFIG.campaign.prey.keep = keep; }
  assert.deepEqual(yours.preys, [0]);
  assert.deepEqual([yours.rounds, yours.hits, yours.cone, yours.mate], [0, 0, 0, 0], 'its prey is the player: the player\'s own, beside her or not');
  withSquad({ fight: { ...S.fight, onMate: 0 } }, () => {
    const off = scene({ gap: 1.5 });
    assert.deepEqual([off.rounds, off.hits, off.cone, off.mate], [0, 0, 0, 0], 'with onMate 0 the crosshair is the player\'s as before');
  });
}));

test('guns: a round harms the first infected on its line, so one that is the player\'s own between a gun and its target outside the aim holds the round back: it is not struck while the player aims at it, and is when they look away; with it gone the target is shot', () => withSquad({ size: 2 }, () => {
  const s = street();                                // 老周 alone with the player: nobody else has another line to the target
  always(s, 0);                                      // every round strikes
  s.player.yaw = EAST;
  s.run(0.5);
  const zhou = s.mate('zhou');
  const P = s.player.pos;
  const human = () => ({ x: P.x, z: P.z, yaw: s.player.yaw, alive: true, down: false, reloading: false });
  // X stands 6 m along the player's aim. T stands beyond it on 老周's line through X, outside the player's 12 degrees.
  const X = { x: P.x + 6, z: P.z };
  const T = { x: zhou.pos.x + (X.x - zhou.pos.x) * 2.2, z: zhou.pos.z + (X.z - zhou.pos.z) * 2.2 };
  assert.ok(leftToHuman(S, human(), X.x, X.z) && !leftToHuman(S, human(), T.x, T.z), 'X is the player\'s own, T is not');
  assert.ok(lineClear(S.fight.clear, zhou.pos.x, zhou.pos.z, T.x, T.z, [s.player, zhou], zhou), 'and no survivor stands in 老周\'s line');
  const own = s.spawn('walker', X.x, X.z);
  const far = s.spawn('walker', T.x, T.z);
  for (let i = 0; i < 3 / STEP; i++) {
    s.step();
    assert.ok(s.fig('zhou').pose !== 'fire', 'the gun is not seen to fire while the round is held');
  }
  assert.equal(s.snap('zhou').target, far.id, '老周 has the one outside the aim for a target');
  assert.equal(s.of(s.told.rounds, 'zhou').length, 0, 'and fires no round through the player\'s own');
  assert.ok(own.health === own.maxHealth && far.health === far.maxHealth, 'nobody is struck');
  assert.ok(s.tally('zhou').spared > 0 && s.tally('zhou').held === 0 && s.tally('zhou').cone === 0, 'the round was held back for it, and counted so');
  // The player looks away: what stood in their aim is anybody's, and the first on the line is struck.
  s.player.yaw = NORTH;
  s.run(1.5);
  const struck = s.told.hits.filter((e) => e.zombie === own).length;
  assert.ok(struck > 0 && own.health < own.maxHealth && s.told.hits.every((e) => e.source === 'squad'), 'now it is struck');
  // They aim at it again: it is theirs again, from the next round on (老周 may have stepped to a free line to the other by now).
  s.player.yaw = EAST;
  s.run(0.1);
  const left = own.health;
  s.run(2);
  assert.deepEqual([own.health, s.told.hits.filter((e) => e.zombie === own).length], [left, struck], 'and left alone again');
  // With it gone the line is free.
  s.ctx.zombies.remove(own);
  s.run(1.5);
  assert.ok(far.health < far.maxHealth, 'the line is free: the target is shot');
  assert.equal(s.tally('zhou').cone, 0, 'no round left for, or struck, an infected that was the player\'s own');
}));

test('guns: what stands first on the line is looked at again when the round leaves: an infected that is the player\'s own, or one asleep, that came to stand there after the trigger said yes is not struck, and the round stays in the magazine', () => withSquad({ size: 2 }, () => {
  for (const kind of ['own', 'asleep']) {
    const s = street();
    always(s, 0);
    s.player.yaw = EAST;
    s.run(0.5);
    const zhou = s.mate('zhou');
    const P = s.player.pos;
    const T = { x: zhou.pos.x + (P.x + 6 - zhou.pos.x) * 2.2, z: zhou.pos.z + (P.z - zhou.pos.z) * 2.2 };
    const far = s.spawn('walker', T.x, T.z);
    s.run(1.2);
    const guns = s.squad().guns;
    const gun = guns.of(0);
    assert.ok(gun.target === far && s.tally('zhou').shots >= 1, '老周 fires at the one outside the aim');
    // The gun is ready and the trigger says yes; then, before the round leaves (as when the
    // round of another companion in the same step fells what stood first), a body stands in
    // the line, where the player aims.
    gun.wait = 0;
    gun.react = 0;
    assert.equal(guns.trigger(0, true, true), true);
    const X = { x: zhou.pos.x + (far.pos.x - zhou.pos.x) / 2.2, z: zhou.pos.z + (far.pos.z - zhou.pos.z) / 2.2 };
    assert.ok(leftToHuman(S, { x: P.x, z: P.z, yaw: s.player.yaw, alive: true, down: false, reloading: false }, X.x, X.z), 'the place is in the player\'s aim');
    const between = s.spawn('walker', X.x, X.z, STILL, { dormant: kind === 'asleep' });
    const before = { ...s.tally('zhou') };
    const mag = gun.mag;
    const rounds = s.told.rounds.length;
    guns.shoot(0, null);
    assert.deepEqual([between.health, s.tally('zhou').shots, gun.mag, s.told.rounds.length], [between.maxHealth, before.shots, mag, rounds], `${kind}: no round left`);
    assert.equal(s.tally('zhou').spared, before.spared + 1, `${kind}: it was held back, and counted`);
    assert.equal(!!between.dormant, kind === 'asleep', `${kind}: and one asleep sleeps on`);
    // Without anybody in the line the same call fires.
    s.ctx.zombies.remove(between);
    gun.wait = 0;
    assert.equal(guns.trigger(0, true, true), true);
    guns.shoot(0, null);
    assert.equal(s.tally('zhou').shots, before.shots + 1, `${kind}: with the line free it leaves`);
    s.games.enter('wave');
  }
}));

test('guns: somebody who is down has no target and fires nothing; back on their feet they fight again', () => noLead(() => {
  const s = street();
  always(s, 0);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  const it = s.spawn('walker', zhou.pos.x, zhou.pos.z + 5);
  s.run(1.5);
  assert.ok(s.of(s.told.rounds, 'zhou').length > 0 && s.snap('zhou').target === it.id);
  zhou.downed = true;
  s.run(0.1);
  const before = s.of(s.told.rounds, 'zhou').length;
  s.run(3);
  assert.deepEqual([s.snap('zhou').down, s.snap('zhou').target, s.snap('zhou').doing === 'fight', s.of(s.told.rounds, 'zhou').length - before], [true, null, false, 0]);
  zhou.downed = false;
  s.run(1.5);
  assert.ok(s.of(s.told.rounds, 'zhou').length > before && s.snap('zhou').target === it.id, 'up again, it fights');
}));

test('guns: nobody fires while they sprint: with the player running up the road and infected left behind in reach, every round leaves a body that does not sprint', () => noLead(() => {
  const s = street();
  always(s, 0);
  const zhou = s.mate('zhou');
  for (const dx of [-1.5, 0, 1.5]) s.spawn('walker', zhou.pos.x + dx, zhou.pos.z + 7);
  let sprinting = 0;
  let fired = 0;
  // What the body does in the step of the round: `doing` is set before the round is asked for.
  s.events.on('weapon:trace', (e) => { if (e.source === 'squad') { fired += 1; if (s.snap(e.who).doing === 'sprint') sprinting += 1; } });
  // Three times: stand and let them shoot, then run on up the road.
  let sprintSteps = 0;
  for (let k = 0; k < 3; k++) {
    s.run(1.2);
    s.along(1.6, { sprint: true, each: () => { for (const m of s.campaign.snapshot().squad) if (m.doing === 'sprint') sprintSteps += 1; } });
  }
  assert.ok(fired > 6, `rounds were fired (${fired})`);
  assert.ok(sprintSteps > 60, `and the companions sprinted (${sprintSteps} steps)`);
  assert.equal(sprinting, 0, 'no round from a body that sprints');
}));

test('guns: no round leaves before the figure has turned to the target: a figure that turns slowly fires later, and at its first round it faces what it shoots', () => noLead(() => withSquad({ figure: { ...S.figure, turn: 2 } }, () => {
  const s = street();
  always(s, 0);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  const off = () => { const it = s.ctx.zombies.list.find((z) => z.alive); const want = Math.atan2(zhou.pos.x - it.pos.x, zhou.pos.z - it.pos.z); let d = s.fig('zhou').yaw - want; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return Math.abs(d); };
  s.spawn('walker', zhou.pos.x + 0.3, zhou.pos.z + 6);            // behind it: it stands looking up the road
  assert.ok(off() > 2.5, `it looks away from it by ${off().toFixed(2)} rad`);
  const t0 = s.now();
  let first = null;
  s.events.on('weapon:trace', (e) => { if (e.who === 'zhou' && first === null) first = { t: s.now() - t0, off: off() }; });
  s.run(3);
  assert.ok(first !== null, 'it fires in the end');
  // 2 rad a second: the turn takes longer than the 0.35 s of the reaction, and the round waits for it.
  assert.ok(first.t > 1.0 && first.t < 2.0, `the first round after ${first.t.toFixed(2)} s`);
  assert.ok(first.off < 0.3 + 2 * STEP + 1e-9, `the figure ${first.off.toFixed(3)} rad off its target at the round`);
})));

test('guns: a round is not fired past a survivor: with the player in the line the rifle takes no target; a round that is due when somebody steps into the line is held back and counted', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  // The player looks east. An infected 6 m up the road: 老周, straight behind the player, has the
  // player in his line; the two at the sides have not.
  s.player.yaw = EAST;
  const z = s.spawn('walker', 0.5, -36);
  s.run(2.5);
  assert.deepEqual([s.snap('zhou').target, s.tally('zhou').shots], [null, 0], 'the rifle has no free line and takes no target');
  assert.ok(s.tally('shitou').shots > 0 && s.tally('hui').shots > 0, 'the others fire');
  assert.ok(s.told.rounds.every((r) => {
    // No round's line passed within 0.5 m of the player on its way to the body.
    const b = s.mate(r.who);
    return lineClear(S.fight.clear, b.pos.x, b.pos.z, z.pos.x, z.pos.z, [s.player, ...s.mates()], b);
  }));
  // Held back: 老周 fires at one behind the squad; 阿慧 is put into his line the step his next round is due.
  const s2 = street();
  always(s2, 0.99);
  const zhou = s2.mate('zhou');
  const hui = s2.mate('hui');
  s2.spawn('walker', zhou.pos.x, zhou.pos.z + 10);
  s2.run(1);
  const fired = s2.tally('zhou').shots;
  assert.ok(fired >= 1 && s2.tally('zhou').held === 0);
  const gun = s2.squad().guns.of(0);
  while (gun.wait > 2 * STEP) s2.step();
  hui.pos.set(zhou.pos.x, 0, zhou.pos.z + 4);
  hui.vel.set(0, 0, 0);
  for (let i = 0; i < 4; i++) { hui.pos.set(zhou.pos.x, 0, zhou.pos.z + 4); s2.step(); }
  assert.equal(s2.tally('zhou').shots, fired, 'the round did not leave');
  assert.equal(s2.tally('zhou').held, 1, 'it was held back, once');
  assert.equal(s2.snap('zhou').target, null, 'and the infected is nobody to shoot while somebody stands in the line');
  // 阿慧 walks back to her place: the line is free again and he fires.
  s2.run(2.5);
  assert.ok(s2.tally('zhou').shots > fired);
}));

test('guns: among infected of one rule the nearest is the target; one within 3 m of the player comes before one that is nearer to the companion; the target it has is kept against one a little nearer', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  s.player.yaw = EAST;                               // nothing behind or beside the squad is in the player's aim
  const zhou = s.mate('zhou');
  const far = s.spawn('walker', zhou.pos.x, zhou.pos.z + 12);
  s.run(0.5);
  assert.equal(s.snap('zhou').target, far.id);
  // One a little nearer (11 m against 12 m): the target is kept.
  const little = s.spawn('walker', zhou.pos.x + 1.5, zhou.pos.z + 10.8);
  s.run(0.6);
  assert.equal(s.snap('zhou').target, far.id, 'kept against one a little nearer');
  // One much nearer of the same rule (8 m, beyond 6 m: both are rule 5): it is taken, 0.35 s pass before the next round.
  const nearer = s.spawn('walker', zhou.pos.x - 1.5, zhou.pos.z + 8);
  s.run(0.3);
  assert.equal(s.snap('zhou').target, nearer.id, 'the nearest');
  // One within 6 m of 老周 comes before that (rule 4 before rule 5) ...
  const close = s.spawn('walker', zhou.pos.x - 1.5, zhou.pos.z + 3.5);
  s.run(0.3);
  assert.equal(s.snap('zhou').target, close.id, 'within 6 m of itself');
  // ... and one within 3 m of the player before all of them, though it is farther from 老周.
  const atPlayer = s.spawn('walker', s.player.pos.x - 2.2, s.player.pos.z - 1.2);
  s.run(0.3);
  assert.equal(s.snap('zhou').target, atPlayer.id, 'within 3 m of the player');
  assert.ok(Math.hypot(atPlayer.pos.x - zhou.pos.x, atPlayer.pos.z - zhou.pos.z) > Math.hypot(close.pos.x - zhou.pos.x, close.pos.z - zhou.pos.z));
  assert.ok(little.alive);
}));

test('guns: of two infected within 3 m of the player the one nearest the player is the target, though the other is nearer to the companion', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  const P = s.player.pos;
  const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const atPlayer = s.spawn('walker', P.x - 1.0, P.z - 0.9);
  const atZhou = s.spawn('walker', P.x + 0.9, P.z + 1.5);
  assert.ok(d(atPlayer.pos, P) < d(atZhou.pos, P) && d(atZhou.pos, P) < S.close, 'both within 3 m of the player, the first the nearer to them');
  assert.ok(d(atZhou.pos, zhou.pos) < d(atPlayer.pos, zhou.pos), 'the second the nearer to 老周');
  assert.ok(lineClear(S.fight.clear, zhou.pos.x, zhou.pos.z, atPlayer.pos.x, atPlayer.pos.z, s.ctx.survivors, zhou) && lineClear(S.fight.clear, zhou.pos.x, zhou.pos.z, atZhou.pos.x, atZhou.pos.z, s.ctx.survivors, zhou), 'a free line to both');
  s.run(0.5);
  assert.equal(s.snap('zhou').target, atPlayer.id);
}));

test('guns: a new target is fired at 0.35 s after it is taken, however ready the gun; the same target is fired at as the gun allows', () => noLead(() => {
  const s = street();
  always(s, 0.99);
  s.player.yaw = EAST;
  const zhou = s.mate('zhou');
  const a = s.spawn('walker', zhou.pos.x, zhou.pos.z + 12);
  s.run(2.6);                                        // three rounds at the first
  const rounds = () => s.of(s.told.rounds, 'zhou');
  assert.equal(rounds().length, 3);
  // The first goes; another stands there already. The gun is ready 1 s after its last round, the
  // target is new: the next round waits for whichever is later.
  const b = s.spawn('walker', zhou.pos.x + 1, zhou.pos.z + 10);
  s.ctx.zombies.remove(a);
  let took = null;
  for (let i = 0; i < 30 && took === null; i++) { s.step(); if (s.snap('zhou').target === b.id) took = s.now(); }
  assert.ok(took !== null);
  s.run(1.2);
  const next = rounds()[3];
  assert.ok(next.t - took >= S.reaction - 1e-9, `${(next.t - took).toFixed(3)} s after the new target was taken`);
  assert.ok(next.t - rounds()[2].t >= 1 - 1e-9, 'and not sooner than the gun fires');
  // With a gun that has rested for long, the reaction alone decides.
  s.ctx.zombies.remove(b);
  s.run(2);
  const c = s.spawn('walker', zhou.pos.x, zhou.pos.z + 12);
  took = null;
  for (let i = 0; i < 30 && took === null; i++) { s.step(); if (s.snap('zhou').target === c.id) took = s.now(); }
  s.run(1);
  const last = rounds()[rounds().length - 1];
  const firstAtC = rounds().find((r) => r.t >= took);
  assert.ok(firstAtC.t - took >= S.reaction - 1e-9 && firstAtC.t - took <= S.reaction + 2 * STEP, `${(firstAtC.t - took).toFixed(3)} s`);
  assert.ok(last.t >= firstAtC.t);
}));

// ---- no survivor's shot harms a survivor (H-2) ----------------------------------------------------------------

test('effects: the streak of a companion\'s round starts at the companion\'s own gun, wherever the player\'s gun is; the streak of the player\'s round starts at the player\'s gun as it did', async () => {
  const THREE = await import('three');
  const { createEffects } = await import('../src/effects.js');
  const { createEvents } = await import('../src/events.js');
  const events = createEvents();
  const scene = new THREE.Scene();
  const gun = new THREE.Vector3(0.2, 1.5, -0.4);                       // where the player's gun is
  const fx = createEffects({
    config: CONFIG, events, scene, camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300), quality: CONFIG.quality.low,
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, state: { mode: 'playing' },
    weapons: { getMuzzleWorldPosition: (v) => v.copy(gun) },
  });
  let streaks = null;
  scene.traverse((o) => { if (o.isMesh && o.geometry.attributes.aStart) streaks = o.geometry.attributes.aStart.data.array; });
  assert.ok(streaks, 'the streaks are drawn from one array: [start x, y, z, width, end x, y, z, strength] each');
  /** Where the streak of one round starts, and whether one is drawn. */
  const startOf = (round) => {
    fx.reset();
    events.emit('weapon:trace', { kind: 'none', normal: null, headshot: false, weaponId: 'rifle', ...round });
    fx.update(1e-4);
    return { x: streaks[0], y: streaks[1], z: streaks[2], drawn: streaks[7] > 0 };
  };
  // 0.35 m of every streak are left out at its start (the flash itself): the start is that far along the line.
  const along = (from, to) => { const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z); const k = 0.35 / d; return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k }; };
  const same = (a, b, what) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-3, `${what}: (${a.x.toFixed(3)}, ${a.y.toFixed(3)}, ${a.z.toFixed(3)}) for (${b.x.toFixed(3)}, ${b.y.toFixed(3)}, ${b.z.toFixed(3)})`);
  const to = { x: 5, y: 1.2, z: -20 };
  // The player's round is cast from the eye; its streak starts at their gun.
  const eye = { x: 0, y: 1.6, z: 0 };
  const theirs = startOf({ from: eye, to });
  assert.ok(theirs.drawn);
  same(theirs, along(gun, to), 'the player\'s streak starts at the player\'s gun');
  // A companion 12 m off: its streak starts at the muzzle it names.
  const far = { x: 3, y: 1.35, z: 12 };
  same(startOf({ from: far, to, source: 'squad', who: 'zhou', index: 0 }), along(far, to), 'a companion\'s streak starts at its own gun');
  // A companion at the player's shoulder, its muzzle nearer to the player's eye than the player's own gun may be: still its own.
  const beside = { x: 0.6, y: 1.4, z: -0.3 };
  same(startOf({ from: beside, to, source: 'squad', who: 'hui', index: 1 }), along(beside, to), 'beside the player too');
  // The same round without its source is taken for the player's: that is what the source is for.
  same(startOf({ from: beside, to }), along(gun, to), 'a round that names no source is the player\'s');
});

test('harness: a run file keeps every count of a companion\'s gun that the game keeps (the band reads them from there)', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(new URL('../tools/campaign-sim.mjs', import.meta.url), 'utf8');
  const at = text.indexOf('guns: Number.isFinite(t.shots) ? {');
  assert.ok(at > 0, 'the line that writes a companion\'s gun counts');
  const literal = text.slice(at, text.indexOf('}', at));
  const s = street({ guns: true });
  const counts = Object.keys(s.tally('zhou')).filter((k) => ['shots', 'hits', 'kills', 'damage', 'cone', 'mate', 'held', 'spared', 'bursts', 'reloads'].includes(k));
  assert.equal(counts.length, 10, `the game's counts: ${Object.keys(s.tally('zhou'))}`);
  for (const k of counts) assert.ok(new RegExp(`\\b${k}: `).test(literal), `the run file has no "${k}"`);
});

test('effects: a companion\'s streak that passes within 1.5 m of the camera is drawn at a third of its width over the part within 3 m of the camera; one that passes farther off, and the player\'s own, are drawn as they were', async () => {
  const THREE = await import('three');
  const { createEffects, nearPart } = await import('../src/effects.js');
  const { createEvents } = await import('../src/events.js');
  // The geometry by itself: a line along x past the origin at 1 m, 1.5 m and 2 m.
  const out = [0, 0];
  assert.equal(nearPart(-10, 0, 1, 10, 0, 1, 0, 0, 0, 1.5, 3, out), true);
  const half = Math.sqrt(9 - 1) / 20;
  assert.ok(Math.abs(out[0] - (0.5 - half)) < 1e-12 && Math.abs(out[1] - (0.5 + half)) < 1e-12, `${out}`);
  assert.equal(nearPart(-10, 0, 1.5, 10, 0, 1.5, 0, 0, 0, 1.5, 3, out), false, 'at 1.5 m it does not pass within 1.5 m');
  assert.equal(nearPart(-10, 0, 1.49, 10, 0, 1.49, 0, 0, 0, 1.5, 3, out), true);
  assert.equal(nearPart(-10, 0, 2, 10, 0, 2, 0, 0, 0, 1.5, 3, out), false);
  assert.equal(nearPart(4, 0, 1, 10, 0, 1, 0, 0, 0, 1.5, 3, out), false, 'the piece begins beyond the camera: the line would pass, the piece does not');
  assert.equal(nearPart(2, 0, 1, 10, 0, 1, 0, 0, 0, 1.5, 3, out), false, 'the piece begins 2.2 m from the camera and leads away: inside the 3 m, but it is the piece that must pass within 1.5 m, not its line');
  assert.equal(nearPart(1, 0, 1, 10, 0, 1, 0, 0, 0, 1.5, 3, out), true, 'it begins beside the camera');
  assert.ok(out[0] === 0 && Math.abs(out[1] - (Math.sqrt(8) - 1) / 9) < 1e-12, `from its start to where it leaves the 3 m: ${out}`);
  assert.equal(nearPart(-10, 0, 1, -1, 0, 1, 0, 0, 0, 1.5, 3, out), true, 'it ends beside the camera');
  assert.ok(Math.abs(out[0] - (10 - Math.sqrt(8)) / 9) < 1e-12 && out[1] === 1, `${out}`);
  assert.equal(nearPart(1, 1, 1, 1, 1, 1, 0, 0, 0, 1.5, 3, out), false, 'no line at all');

  const events = createEvents();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300);
  camera.position.set(0, 1.6, 0);
  const fx = createEffects({
    config: CONFIG, events, scene, camera, quality: CONFIG.quality.low,
    renderer: { capabilities: { getMaxAnisotropy: () => 1 } }, state: { mode: 'playing' },
    weapons: { getMuzzleWorldPosition: (v) => v.set(0.2, 1.5, -0.4) },
  });
  let streaks = null;
  scene.traverse((o) => { if (o.isMesh && o.geometry.attributes.aStart) streaks = o.geometry.attributes.aStart.data.array; });
  /** The streaks one round is drawn with: [{from, to, width}], in the order they were made. */
  const drawn = (round) => {
    fx.reset();
    events.emit('weapon:trace', { kind: 'none', normal: null, headshot: false, weaponId: 'rifle', ...round });
    fx.update(1e-4);
    const list = [];
    for (let o = 0; o < 8 * 6; o += 8) if (streaks[o + 7] > 0) list.push({ from: [streaks[o], streaks[o + 1], streaks[o + 2]], to: [streaks[o + 4], streaks[o + 5], streaks[o + 6]], width: streaks[o + 3] });
    return list;
  };
  const fromCamera = (p) => Math.hypot(p[0] - camera.position.x, p[1] - camera.position.y, p[2] - camera.position.z);
  const close = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3;
  // A companion 10 m behind the player and 1 m to the right fires up the road past their head.
  const past = drawn({ from: { x: 1, y: 1.4, z: 10 }, to: { x: 1, y: 1.4, z: -25 }, source: 'squad', who: 'zhou', index: 0 });
  assert.equal(past.length, 3, 'three pieces: to the camera, past it, and on');
  assert.ok(Math.abs(past[0].width - 1) < 1e-6 && Math.abs(past[1].width - 1 / 3) < 1e-6 && Math.abs(past[2].width - 1) < 1e-6, `widths ${past.map((p) => p.width)}`);
  assert.ok(close(past[0].from, [1, 1.4, 10 - 0.35]) && close(past[2].to, [1, 1.4, -25]), 'from the gun to where the round went');
  assert.ok(close(past[0].to, past[1].from) && close(past[1].to, past[2].from), 'the pieces join');
  assert.ok(Math.abs(fromCamera(past[1].from) - 3) < 1e-3 && Math.abs(fromCamera(past[1].to) - 3) < 1e-3, 'the thin piece is the part within 3 m of the camera');
  // A companion at the player's shoulder: the streak is thin from the gun on.
  const beside = drawn({ from: { x: 0.6, y: 1.4, z: -0.3 }, to: { x: 5, y: 1.2, z: -20 }, source: 'squad', who: 'hui', index: 1 });
  assert.equal(beside.length, 2);
  assert.ok(Math.abs(beside[0].width - 1 / 3) < 1e-6 && Math.abs(beside[1].width - 1) < 1e-6);
  assert.ok(fromCamera(beside[0].from) < 1.5 && Math.abs(fromCamera(beside[0].to) - 3) < 1e-3 && close(beside[1].to, [5, 1.2, -20]));
  // The sniper's width is the companion's too: a third of 2.4.
  const heavy = drawn({ from: { x: 1, y: 1.4, z: 10 }, to: { x: 1, y: 1.4, z: -25 }, source: 'squad', who: 'zhou', index: 0, weaponId: 'sniper' });
  assert.ok(Math.abs(heavy[1].width - 0.8) < 1e-6 && Math.abs(heavy[0].width - 2.4) < 1e-6);
  // 2 m to the side: one streak, as before.
  const wide = drawn({ from: { x: 2, y: 1.6, z: 10 }, to: { x: 2, y: 1.6, z: -25 }, source: 'squad', who: 'zhou', index: 0 });
  assert.equal(wide.length, 1);
  assert.ok(Math.abs(wide[0].width - 1) < 1e-6 && close(wide[0].to, [2, 1.6, -25]));
  // A companion ahead who fires away from the player: one streak.
  assert.equal(drawn({ from: { x: 1, y: 1.4, z: -6 }, to: { x: 1, y: 1.4, z: -25 }, source: 'squad', who: 'shitou', index: 2 }).length, 1);
  // The player's own round, from the gun in their hand 0.4 m from the camera: one streak at its own width.
  const own = drawn({ from: { x: 0, y: 1.6, z: 0 }, to: { x: 1, y: 1.4, z: -25 } });
  assert.equal(own.length, 1);
  assert.ok(Math.abs(own[0].width - 1) < 1e-6);

  // The pieces are one streak in time: the line's tail races from the gun through all of them, as it does through
  // a streak drawn whole. Half the streak's life on, the tail of this line (34.65 m, 0.06 s) is 22.6 % along it:
  // the piece before the camera is gone, the thin piece begins at the tail, the far piece is whole. A streak
  // drawn whole along a line beside it (2 m off: never thin) has its tail at the same place at the same time.
  const later = (round, seconds) => { drawn(round); fx.update(seconds - 1e-4); const list = []; for (let o = 0; o < 8 * 6; o += 8) if (streaks[o + 7] > 0) list.push({ from: [streaks[o], streaks[o + 1], streaks[o + 2]], to: [streaks[o + 4], streaks[o + 5], streaks[o + 6]], width: streaks[o + 3], strength: streaks[o + 7] }); return list; };
  const round = { from: { x: 1, y: 1.4, z: 10 }, to: { x: 1, y: 1.4, z: -25 }, source: 'squad', who: 'zhou', index: 0 };
  const whole = later({ ...round, from: { x: 2, y: 1.6, z: 10 }, to: { x: 2, y: 1.6, z: -25 } }, 0.03);
  assert.equal(whole.length, 1);
  const tailZ = whole[0].from[2];
  assert.ok(Math.abs(tailZ - (9.65 - 0.25 * 0.9 * 34.65)) < 0.02, `the whole streak's tail at ${tailZ}`);
  const midway = later(round, 0.03);
  assert.equal(midway.length, 2, 'the piece from the gun to the camera is behind the tail: gone');
  assert.ok(Math.abs(midway[0].width - 1 / 3) < 1e-6 && Math.abs(midway[0].from[2] - tailZ) < 1e-4, `the thin piece begins at the line's tail: ${midway[0].from[2]} for ${tailZ}`);
  assert.ok(close(midway[0].to, past[1].to) && close(midway[1].from, past[2].from) && close(midway[1].to, [1, 1.4, -25]) && Math.abs(midway[1].width - 1) < 1e-6, 'its end and the far piece are where they were');
  assert.ok(Math.abs(midway[0].strength - whole[0].strength) < 1e-6 && Math.abs(midway[1].strength - whole[0].strength) < 1e-6, 'and they fade as the whole streak fades');
  // Later still the tail is past the camera's 3 m: only the far piece is left, and it begins at the tail.
  const wholeLate = later({ ...round, from: { x: 2, y: 1.6, z: 10 }, to: { x: 2, y: 1.6, z: -25 } }, 0.05);
  const late = later(round, 0.05);
  assert.equal(late.length, 1, 'nothing is left beside the camera');
  assert.ok(Math.abs(late[0].width - 1) < 1e-6 && Math.abs(late[0].from[2] - wholeLate[0].from[2]) < 1e-4 && late[0].from[2] < -3, `the far piece from the tail on: ${late[0].from[2]}`);
  // And the streak is gone when a whole one is gone.
  assert.equal(later(round, 0.061).length, 0);
});

test('guns: no survivor\'s shot harms a survivor: the player\'s round passes through a companion and strikes the infected behind them, and a companion\'s ray is never tested against anybody of the squad', () => withSquad({ armed: true }, () => noLead(() => {
  const s = street({ guns: true });
  const zhou = s.mate('zhou');
  // The player turns round: 老周 stands 3.4 m behind them, an infected 6 m behind him, all on one line.
  const z = s.spawn('walker', zhou.pos.x, zhou.pos.z + 6);
  s.player.yaw = SOUTH;
  s.player.pitch = 0;
  const health = zhou.health;
  assert.ok(Math.abs(zhou.pos.x - s.player.pos.x) < 0.2 && zhou.pos.z > s.player.pos.z + 3 && z.pos.z > zhou.pos.z + 5, 'the companion stands between the gun and the infected');
  assert.ok(zhou.damage(1, s.player.pos, 'melee') > 0 && near(zhou.health, health - R.teammateDamageMul), 'armed: a blow would count, its share of it');
  s.st.fire = true;
  s.step();
  s.st.fire = false;
  assert.equal(s.told.playerShots, 1, 'the player fired');
  const hit = s.told.hits.find((h) => h.zombie === z && h.source === 'bullet');
  assert.ok(hit, 'the round struck the infected behind the companion');
  assert.ok(near(zhou.health, health - R.teammateDamageMul), 'and did nothing to the companion');
  // The companions' own rounds: fired past each other for a while, with the squad armed, nobody is harmed by them.
  always(s, 0);
  s.player.yaw = EAST;
  s.spawn('walker', 0.5, -36);
  s.spawn('walker', -6, -28);
  s.spawn('walker', 7, -28);
  const was = [s.player.health, ...s.mates().map((b) => b.health)];
  const hurt = [];
  for (const b of [s.player, ...s.mates()]) {
    const damage = b.damage.bind(b);
    b.damage = (amount, from, kind) => { if (kind !== 'melee') hurt.push([b.id || 'you', kind]); return damage(amount, from, kind); };
  }
  s.run(4);
  assert.ok(s.told.rounds.length > 10, `${s.told.rounds.length} rounds were fired`);
  assert.deepEqual(hurt, [], 'no body of the squad was asked to take a round');
  assert.ok(was.length === 4);
})));

// ---- the Standers (H-6) ------------------------------------------------------------------------------------

test('road: a sleeping Stander is woken by the player\'s nearness, by a shot fired near it (the player\'s or a companion\'s) and by harm; not by a companion who stands beside it', () => noLead(() => {
  const wake = CONFIG.campaign.director.standers.wake;
  /** A run with the road's own Standers; returns one that sleeps, far from everybody. */
  const scene = () => {
    const s = stage();
    s.start();
    s.open();
    s.run(0.5);
    const woke = [];
    s.events.on('campaign:wake', (e) => woke.push(e));
    const far = (z) => Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z) > wake.view + 6;
    let sleeper = null;
    for (let i = 0; i < 600 && !sleeper; i++) {
      s.along(0.25);
      sleeper = s.ctx.zombies.list.find((z) => z.alive && z.dormant && far(z)) || null;
    }
    assert.ok(sleeper, 'the road has a sleeping Stander ahead');
    return { s, sleeper, woke };
  };
  // A companion is put beside it, and stays 2 s: it sleeps on. (The squad's walk takes the
  // companion back at once: it is put there again at every step.)
  {
    const { s, sleeper, woke } = scene();
    const hui = s.mate('hui');
    s.keys(0, 0);
    for (let i = 0; i < 120; i++) {
      hui.pos.set(sleeper.pos.x + 1.2, 0, sleeper.pos.z);
      hui.vel.set(0, 0, 0);
      s.step();
      if (!sleeper.dormant) break;
    }
    assert.ok(Math.hypot(hui.pos.x - sleeper.pos.x, hui.pos.z - sleeper.pos.z) < wake.near, 'the companion stood within the 4 m');
    assert.ok(sleeper.dormant, 'a companion\'s nearness wakes nobody');
    assert.equal(woke.length, 0);
    // A companion's shot within 12 m of it does.
    s.events.emit('campaign:squad:fire', { who: 'hui', index: 1, gun: 'shotgun', shots: 1, target: -1, x: sleeper.pos.x + wake.shot - 0.5, y: 1.4, z: sleeper.pos.z });
    s.step();
    assert.ok(!sleeper.dormant, 'a companion\'s shot near it wakes it');
  }
  // A companion's shot farther off than 12 m does not; the player's nearness does.
  {
    const { s, sleeper } = scene();
    s.events.emit('campaign:squad:fire', { who: 'hui', index: 1, gun: 'shotgun', shots: 1, target: -1, x: sleeper.pos.x + wake.shot + 0.5, y: 1.4, z: sleeper.pos.z });
    s.step();
    assert.ok(sleeper.dormant, 'a shot 12.5 m off is not heard');
    s.put(sleeper.pos.x + wake.near - 0.5, sleeper.pos.z);
    s.step();
    s.step();
    assert.ok(!sleeper.dormant, 'the player within 4 m wakes it');
  }
}));
