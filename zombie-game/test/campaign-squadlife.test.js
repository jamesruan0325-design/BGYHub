// Harm, lifts and medicine among four (design 4.3 and 6, the owner's decisions H-1 to H-5):
// src/campaign/squadmind.js (the order), src/campaign/squadlife.js (what is done), and what the
// player's wiring, the use part, the doors, the result and the bots do beside companions.
// The stage is tools/lib/squad-stage.js: the real campaign, the real horde, the player's real body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { explosionFalloff } from '../src/mathutil.js';
import { stage, withSquad, alone, noLead, endsInTheHall, STEP, NORTH, SOUTH } from '../tools/lib/squad-stage.js';
import { careAmong, LIMITS } from '../tools/campaign-band.mjs';

const { plateOf } = await import('../src/hud.js');
const { RULES, decide, unable, held, dodge, free, liftYou, liftMate, give, healSelf, fight, fetch, keepSlot } = await import('../src/campaign/squadmind.js');
const { stepRing, createRing, USE_ORDER } = await import('../src/campaign/use.js');
const { HABITS } = await import('../src/campaign/bot.js');
const { createLie, createLift } = await import('../src/campaign/bot/mates.js');

const S = CONFIG.campaign.squad;
const R = CONFIG.campaign.rules;
const P = CONFIG.player;
const STILL = { hpMul: 50, speedMul: 0.001 };     // an infected that stays where it is put and outlasts a scene
const near = (a, b, by = 1e-6) => Math.abs(a - b) <= by;

/**
 * The squad on the street, the player at (0.5, -30) looking up the road, nobody else about, and
 * the player open to harm as in play. `fell(body)`: a blow no health survives.
 */
function street(options = {}) {
  const s = stage({ horde: false, ...options });
  s.start();
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(2);
  s.ctx.debug.god = false;
  const survivor = s.campaign.part('survivor');
  const snap = (id) => s.campaign.snapshot().squad.find((m) => m.id === id);
  const fig = (id) => s.squad().figures().find((f) => f.id === id);
  const rec = (id) => survivor.records.find((r) => r.id === id);
  const fell = (body) => body.damage(5000, body.pos, 'acid');
  const spawn = (type, x, z, mods = STILL) => s.spawnOne(type, x, z, mods, { rise: false });
  /** Steps until `test` holds; the seconds it took (Infinity: not within `max`). */
  const until = (check, max = 20) => { for (let i = 0; i < max * 60; i++) { if (check()) return i * STEP; s.step(); } return Infinity; };
  /** The run's clock when each fact of that name and shape was said. */
  const when = [];
  const emit = s.events.emit;
  s.events.emit = (name, e) => { if (name.startsWith('campaign:')) when.push({ name, e, t: s.campaign.snapshot().time }); return emit.call(s.events, name, e); };
  const facts = (name, like = () => true) => when.filter((w) => w.name === name && like(w.e));
  const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  return { ...s, survivor, snap, fig, rec, fell, spawn, until, facts, dist, life: s.squad().life };
}
/** Nobody lifts a companion: the scene is about something else. */
const noLifts = (scene) => withSquad({ liftFriendDelay: 1e9 }, scene);
/** The player's standing still works nothing (the ring by standing never begins): what the companions do is seen alone. */
function handsOff(scene) {
  const was = R.still.delay;
  R.still.delay = 1e9;
  try { return scene(); } finally { R.still.delay = was; }
}
/** Runs `scene` with a blow on the one who lifts taking `seconds` back (rules.lift.blowBack), and puts the number back. */
function blowBack(seconds, scene) {
  const was = R.lift.blowBack;
  R.lift.blowBack = seconds;
  try { return scene(); } finally { R.lift.blowBack = was; }
}
/** The rule before the step back: a blow takes the whole ring, which is the lift's three seconds. */
const wholeRing = (scene) => blowBack(R.liftTime, scene);
/** The companions' rounds strike nothing: an infected stays where the scene put it. */
const blanks = (scene) => withSquad({ hit: [[0, 0]] }, scene);

// ---- the order ----------------------------------------------------------------------------------------

const facts = (over) => ({
  alive: true, down: false, lost: false, waiting: false, target: null, reloading: false, health: 100, boxes: 0, threat: Infinity,
  youDown: false, youHealth: 100, nearestToYou: false, mateDown: false, mateDownFor: 0, giver: false, boxNear: false, ...over,
});

test('mind: the order is the design\'s: off a ring that opens under them, free who is held, lift the player, lift a companion, give the player medicine, heal itself, fight, fetch a box, keep the slot', () => {
  assert.deepEqual(RULES.map((r) => r.name), ['unable', 'held', 'dodge', 'free', 'liftYou', 'liftMate', 'give', 'heal', 'fight', 'fetch', 'slot']);
  assert.deepEqual(RULES.map((r) => r.decide), [unable, held, dodge, free, liftYou, liftMate, give, healSelf, fight, fetch, keepSlot]);
  assert.deepEqual([S.liftClear, S.liftFriendDelay, S.giveBelow, S.giveClear, S.selfBelow, S.fetchWithin, S.fetchAbove], [6, 2, 40, 8, 30, 6, 60]);
  const target = { id: 7 };
  const all = { target, youDown: true, nearestToYou: true, mateDown: true, mateDownFor: 5, youHealth: 20, boxes: 1, giver: true, health: 10, boxNear: true };
  // Each rule wins over all that come after it, and loses to the one before.
  assert.equal(decide(facts(all)), 'liftYou');
  assert.equal(decide(facts({ ...all, nearestToYou: false })), 'liftMate', 'the player is somebody else\'s: the companion on the ground');
  assert.equal(decide(facts({ ...all, youDown: false, mateDown: false })), 'give');
  assert.equal(decide(facts({ ...all, youDown: false, mateDown: false, giver: false })), 'heal');
  assert.equal(decide(facts({ ...all, youDown: false, mateDown: false, giver: false, health: 100 })), 'fight');
  assert.equal(decide(facts({ ...all, youDown: false, mateDown: false, youHealth: 100, health: 100, boxes: 0 })), 'fight', 'a box that lies near waits for the fight');
  assert.equal(decide(facts({ ...all, youDown: false, mateDown: false, youHealth: 100, health: 100, boxes: 0, target: null })), 'fetch');
  assert.equal(decide(facts({})), 'slot');
  // Whoever is dead, down or lost does none of it.
  for (const out of [{ alive: false }, { down: true }, { lost: true }]) assert.equal(decide(facts({ ...all, ...out })), 'slot');
});

test('mind: lifting the player: the one with the shortest way, at once, whatever is near', () => {
  assert.equal(liftYou(facts({ youDown: true, nearestToYou: true })), 'liftYou');
  assert.equal(liftYou(facts({ youDown: true, nearestToYou: true, threat: 0.5, target: { id: 1 }, health: 2 })), 'liftYou', 'with an infected at arm\'s length too');
  assert.equal(liftYou(facts({ youDown: true, nearestToYou: false })), null, 'somebody else is nearer');
  assert.equal(liftYou(facts({ youDown: false, nearestToYou: true })), null, 'nobody is down');
});

test('mind: lifting a companion: 2 s later than for the player, and only with no awake infected within 6 m of the one who lifts', () => {
  const down = { mateDown: true, mateDownFor: 2, threat: 6.01 };
  assert.equal(liftMate(facts(down)), 'liftMate');
  assert.equal(liftMate(facts({ ...down, mateDownFor: 1.99 })), null, 'not before 2 s');
  assert.equal(liftMate(facts({ ...down, threat: 6 })), null, 'an infected at 6 m');
  assert.equal(liftMate(facts({ ...down, threat: 2 })), null);
  assert.equal(liftMate(facts({ ...down, mateDown: false })), null);
  assert.equal(liftMate(facts({ ...down, threat: Infinity, mateDownFor: 30 })), 'liftMate');
});

test('mind: medicine for the player: under 40 health, on their feet, from the one whose turn it is who carries a box, with no awake infected within 8 m', () => {
  const hurt = { youHealth: 39.9, boxes: 1, giver: true, threat: 8.01 };
  assert.equal(give(facts(hurt)), 'give');
  assert.equal(give(facts({ ...hurt, youHealth: 40 })), null, 'at 40 health');
  assert.equal(give(facts({ ...hurt, boxes: 0 })), null, 'no box');
  assert.equal(give(facts({ ...hurt, giver: false })), null, 'somebody else gives first');
  assert.equal(give(facts({ ...hurt, threat: 8 })), null, 'an infected at 8 m');
  assert.equal(give(facts({ ...hurt, youDown: true, youHealth: 1 })), null, 'on the ground the player is lifted, not handed a box');
  assert.equal(give(facts({ ...hurt, youHealth: 0 })), null, 'nobody is there to take it');
});

test('mind: its own box under 30 health; a box that lies by its place when it carries none and the player is at 60 or more', () => {
  assert.equal(healSelf(facts({ health: 29.9, boxes: 1 })), 'heal');
  assert.equal(healSelf(facts({ health: 30, boxes: 1 })), null);
  assert.equal(healSelf(facts({ health: 5, boxes: 0 })), null);
  assert.equal(fetch(facts({ boxNear: true, boxes: 0, youHealth: 60 })), 'fetch');
  assert.equal(fetch(facts({ boxNear: true, boxes: 0, youHealth: 59.9 })), null, 'the player needs it more');
  assert.equal(fetch(facts({ boxNear: true, boxes: 1, youHealth: 100 })), null, 'it carries one');
  assert.equal(fetch(facts({ boxNear: false, boxes: 0, youHealth: 100 })), null);
});

// ---- harm ---------------------------------------------------------------------------------------------

test('harm: a companion takes its share of a blow (rules.teammateDamageMul); at 1 health it goes down, alive, with the player\'s bars: 40 s, then 25, then 12; a blow on the ground costs 1.5 s; the empty bar is death', () => noLead(() => noLifts(() => {
  assert.deepEqual([S.armed, R.teammateDamageMul, R.downBars, R.downHitCost, R.liftHealth], [true, 0.6, [40, 25, 12], 1.5, 25]);
  const s = street();
  const hui = s.mate('hui');
  assert.equal(hui.damage(50, hui.pos, 'acid'), 30);
  assert.equal(hui.health, 70);
  assert.deepEqual(s.facts('campaign:squad:hurt').map((w) => w.e), [{ who: 'hui', amount: 30, health: 70 }]);
  assert.equal(hui.damage(1000, hui.pos, 'acid'), 69, 'the blow stops at 1 health');
  assert.deepEqual([hui.health, hui.alive, hui.downed], [1, true, true]);
  const down = s.facts('campaign:squad:down');
  assert.deepEqual(down.map((w) => [w.e.who, w.e.count, w.e.bar]), [['hui', 1, 40]]);
  assert.ok(near(down[0].e.x, hui.pos.x) && near(down[0].e.z, hui.pos.z));
  s.step();
  let row = s.snap('hui');
  assert.deepEqual([row.down, row.dead, row.downs, row.barMax, row.doing, s.fig('hui').pose], [true, false, 1, 40, 'down', 'down']);
  assert.ok(near(row.bar, 40 - STEP, 1e-9));
  // A blow on the ground takes no health and costs 1.5 s of the bar; the bar runs by the clock.
  assert.equal(hui.damage(40, hui.pos, 'acid'), 0);
  s.run(1);
  row = s.snap('hui');
  assert.ok(near(row.bar, 40 - STEP - 1.5 - 1, 1e-6), `bar ${row.bar}`);
  assert.equal(hui.health, 1, 'on the ground health does not come back');
  // The player lifts them (USE, held) and they go down again: the second bar is 25 s, the third 12 s.
  const liftThem = () => { s.walkTo(hui.pos.x + 0.9, hui.pos.z, { max: 8 }); s.st.use = true; const took = s.until(() => !hui.downed, 5); s.st.use = false; return took; };
  assert.ok(liftThem() <= 3 + 2 * STEP);
  s.run(R.stand.grace + 0.1);
  s.fell(hui);
  s.step();
  assert.deepEqual([s.snap('hui').downs, s.snap('hui').barMax], [2, 25]);
  liftThem();
  s.run(R.stand.grace + 0.1);
  s.fell(hui);
  s.step();
  assert.deepEqual([s.snap('hui').downs, s.snap('hui').barMax], [3, 12]);
  // Nobody comes: the bar runs out and they are dead. Their lamp goes out and no rule moves them.
  s.put(0.5, -45, NORTH);
  s.run(11.9);
  assert.deepEqual([hui.alive, s.facts('campaign:squad:dead').length], [true, 0]);
  s.run(0.2);
  assert.deepEqual([hui.alive, hui.downed, hui.health], [false, false, 0]);
  const lay = { x: hui.pos.x, z: hui.pos.z };
  assert.deepEqual(s.facts('campaign:squad:dead').map((w) => w.e), [{ who: 'hui', x: lay.x, z: lay.z }]);
  s.run(3);
  row = s.snap('hui');
  assert.deepEqual([row.dead, row.down, row.doing, row.bar, s.fig('hui').pose, s.fig('hui').lamp], [true, false, 'dead', 0, 'dead', false]);
  assert.ok(near(hui.pos.x, lay.x) && near(hui.pos.z, lay.z), 'the body lies where it fell');
  assert.equal(hui.damage(50, hui.pos, 'acid'), 0, 'and nothing harms it');
  const care = s.squad().tally().find((t) => t.id === 'hui').care;
  assert.deepEqual([care.downs, care.deaths, care.liftsTaken], [3, 1, 2]);
})));

test('down: a companion on the ground crawls toward the player at 0.8 m/s, stops 1.2 m from them, and does not shoot; within the ring\'s reach of a player who stands, it lies still and is lifted', () => noLead(() => noLifts(() => handsOff(() => {
  assert.deepEqual([S.crawlTo, R.crawlSpeed], [1.2, 0.8]);
  const s = street();
  const hui = s.mate('hui');
  hui.pos.set(0.5, 0, -22);
  s.step();
  s.fell(hui);
  const z = s.spawn('walker', 5, -38);          // up the road, clear of the player's aim: the companions' own
  const from = s.dist(hui, s.player);
  s.run(3);
  const crawled = from - s.dist(hui, s.player);
  assert.ok(crawled > R.crawlSpeed * 3 * 0.85 && crawled <= R.crawlSpeed * 3 + 0.01, `crawled ${crawled.toFixed(2)} m in 3 s`);
  // The others shoot what stands on the road; the one on the ground does not.
  s.run(4);
  const by = (who) => s.of('campaign:squad:fire').filter((e) => e.who === who).length;
  assert.ok(by('zhou') + by('shitou') > 0 && by('hui') === 0, `rounds: zhou ${by('zhou')}, shitou ${by('shitou')}, hui ${by('hui')}`);
  assert.ok(z.alive);
  s.run(8);
  assert.ok(near(s.dist(hui, s.player), S.crawlTo, 0.1), `it lies ${s.dist(hui, s.player).toFixed(2)} m from the player`);
  assert.equal(s.snap('hui').doing, 'down');
  assert.equal(CONFIG.campaign.prey.down, 6);
  // A player who stands still beside them fills the ring without a control (design 6.3): from
  // the step it begins they lie still for it, and stand 3 s later.
  R.still.delay = 0.4;
  s.player.pos.z += 4;
  s.run(0.5);
  const crawling = s.dist(hui, s.player);
  assert.ok(crawling > 1.6);
  s.until(() => s.facts('campaign:squad:lift', (e) => e.by === 'you' && e.phase === 'start').length > 0, 6);
  const lay = s.dist(hui, s.player);
  assert.ok(lay <= R.useRange && lay > S.crawlTo + 0.1, `the ring began with them ${lay.toFixed(2)} m off`);
  s.run(2);
  assert.ok(near(s.dist(hui, s.player), lay, 0.1), `they lie still while they are lifted: ${lay.toFixed(2)} m, then ${s.dist(hui, s.player).toFixed(2)} m`);
  s.until(() => !hui.downed, 2);
  assert.deepEqual([hui.downed, hui.health], [false, 25]);
}))));

// ---- the companions lift ----------------------------------------------------------------------------------

test('the player down: the nearest companion on their feet sets out at once and sprints, says how far it is, kneels within 1.6 m and lifts in 3 s; the player stands with 25 health', () => noLead(() => {
  assert.deepEqual([R.liftTime, R.useRange, S.beside], [3, 1.6, 1.1]);
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  // 阿慧 is 9 m behind, the others farther: she is the one.
  zhou.pos.set(0.5, 0, -16); hui.pos.set(0.5, 0, -21); shitou.pos.set(-1.5, 0, -17);
  s.step();
  s.fell(s.player);
  assert.equal(s.player.downed, true);
  const t0 = s.campaign.snapshot().time;
  s.step();
  const coming = s.facts('campaign:squad:coming');
  assert.deepEqual([coming.length, coming[0].e.who, coming[0].e.whom], [1, 'hui', 'you'], 'said in the step after the fall');
  assert.ok(near(coming[0].e.metres, 9, 1.2), `the way is ${coming[0].e.metres} m`);
  assert.deepEqual([s.snap('hui').doing, s.snap('hui').coming, s.snap('zhou').coming, s.snap('shitou').coming, s.life.lifter], ['lift', 'you', null, null, 'hui']);
  let fastest = 0;
  let knelt = 0;
  const took = s.until(() => {
    fastest = Math.max(fastest, Math.hypot(hui.vel.x, hui.vel.z));
    if (s.fig('hui').pose === 'kneel') knelt += 1;
    return !s.player.downed;
  }, 12);
  assert.ok(fastest > P.sprintSpeed - 0.5, `she ran: ${fastest.toFixed(1)} m/s`);
  const lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => [w.e.phase, w.e.by, w.e.whom, w.e.seconds]), [['start', 'hui', 'you', 3], ['done', 'hui', 'you', 3]]);
  assert.ok(lift[0].t - t0 < 2.2, `beside the player ${(lift[0].t - t0).toFixed(2)} s after the fall`);
  assert.ok(near(lift[1].t - lift[0].t, 3, 2 * STEP), `the lift took ${(lift[1].t - lift[0].t).toFixed(3)} s`);
  assert.ok(knelt > 120, `she knelt for ${knelt} steps`);       // from when her feet stand: a moment after the lift has begun
  assert.ok(Number.isFinite(took));
  const stand = s.facts('campaign:stand');
  assert.deepEqual([stand.length, stand[0].e.by, stand[0].e.health, s.player.health, s.player.downed], [1, 'lift', 25, 25, false]);
  // The metres were told again while they changed, at most twice a second, and fell.
  const said = s.facts('campaign:squad:coming');
  assert.ok(said.length >= 2 && said.length <= 2 + Math.ceil((lift[0].t - t0) / S.coming));
  for (let i = 1; i < said.length; i++) assert.ok(said[i].t - said[i - 1].t >= S.coming - 2 * STEP && said[i].e.metres < said[i - 1].e.metres);
  // The other two kept to the squad.
  assert.ok(s.facts('campaign:squad:lift', (e) => e.by !== 'hui').length === 0);
  s.step();
  assert.deepEqual([s.snap('hui').coming, s.snap('hui').doing === 'lift'], [null, false], 'and it is over');
  const care = s.squad().tally().find((t) => t.id === 'hui').care;
  assert.deepEqual([care.liftsGiven, s.life.tally().lifted], [1, ['hui']]);
}));

test('with blowBack at the lift\'s 3 s the rule is the old one: a lift is broken when the one who lifts is hurt and when the one on the ground is out of reach; it begins again from nothing', () => noLead(() => wholeRing(() => {
  const s = street();
  const hui = s.mate('hui');
  s.mate('zhou').pos.set(0.5, 0, -12); s.mate('shitou').pos.set(-1.5, 0, -12);
  s.step();
  s.fell(s.player);
  s.until(() => s.facts('campaign:squad:lift').length === 1, 6);
  s.run(1.5);
  // A blow on her: broken, and begun again with the next step; three whole seconds from there.
  hui.damage(10, hui.pos, 'acid');
  s.run(3 * STEP);
  let lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'broken', 'start']);
  assert.ok(near(lift[1].t - lift[0].t, 1.5, 3 * STEP));
  s.run(2.9);
  assert.equal(s.player.downed, true, 'not yet: the three seconds began again');
  // The player is shoved 4 m away (a blast, say): broken; she comes after them and begins again.
  s.player.pos.x += 4;
  s.step();
  s.step();
  lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'broken', 'start', 'broken']);
  s.until(() => !s.player.downed, 8);
  lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'broken', 'start', 'broken', 'start', 'done']);
  assert.ok(near(lift[5].t - lift[4].t, 3, 2 * STEP));
  assert.equal(s.squad().tally().find((t) => t.id === 'hui').care.broken, 2);
  assert.equal(s.squad().tally().find((t) => t.id === 'hui').care.eased, 0);
  assert.equal(s.facts('campaign:squad:setback').length, 0, 'nothing steps back: a blow takes it all');
})));

test('a blow on the companion who lifts takes 0.5 s back and the lift goes on; never under nothing; two blows in one step take twice; a blow before the lift takes nothing', () => noLead(() => {
  assert.deepEqual(R.lift, { blowBack: 0.5, guard: 0.35 });
  const s = street();
  const hui = s.mate('hui');
  s.mate('zhou').pos.set(0.5, 0, -12); s.mate('shitou').pos.set(-1.5, 0, -12);
  s.step();
  s.fell(s.player);
  // On her way, a blow: there is no ring yet, and nothing is said of one.
  s.run(2 * STEP);
  assert.equal(s.facts('campaign:squad:lift').length, 0, 'she has not arrived');
  hui.damage(2, hui.pos, 'acid');
  s.until(() => s.facts('campaign:squad:lift').length === 1, 6);
  assert.equal(s.facts('campaign:squad:setback').length, 0);
  const t0 = s.facts('campaign:squad:lift')[0].t;
  // 1.5 s in, a blow: 0.5 s back, and no word of a broken lift.
  s.run(1.5);
  hui.damage(2, hui.pos, 'acid');
  s.run(2 * STEP);
  let back = s.facts('campaign:squad:setback');
  assert.equal(back.length, 1);
  assert.deepEqual([back[0].e.by, back[0].e.whom, back[0].e.seconds], ['hui', 'you', 3]);
  assert.ok(near(back[0].e.back, 0.5, 1e-9) && near(back[0].e.at, 1.0, 2 * STEP), `0.5 s back to about 1 s: ${JSON.stringify(back[0].e)}`);
  assert.ok(near(back[0].t - t0, 1.5, 2 * STEP));
  assert.equal(s.snap('hui').doing, 'lift', 'she kneels on');
  // Two blows in one step: 1 s back.
  s.run(1);
  hui.damage(2, hui.pos, 'acid');
  hui.damage(2, hui.pos, 'acid');
  s.run(2 * STEP);
  back = s.facts('campaign:squad:setback');
  assert.equal(back.length, 2);
  assert.ok(near(back[1].e.back, 1.0, 1e-9) && near(back[1].e.at, 1.0, 3 * STEP), JSON.stringify(back[1].e));
  // The lift is full 3 s after its start and the 1.5 s the blows took: 4.5 s.
  const stood = s.until(() => !s.player.downed, 8);
  assert.ok(stood < Infinity);
  const lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'done'], 'begun once, never broken');
  // To the step: a step in which a blow lands is a step of the lift like any other (the blow takes its seconds, the
  // step adds its own), so the two steps with blows cost nothing beyond what the blows took.
  // The step that says 'start' is the lift's first, so 270 steps of lifting are told 269 steps apart.
  assert.equal(Math.round((lift[1].t - lift[0].t) / STEP), 4.5 * 60 - 1, `the lift took ${lift[1].t - lift[0].t} s`);
  const care = s.squad().tally().find((t) => t.id === 'hui').care;
  assert.deepEqual([care.broken, care.eased, care.liftsGiven], [0, 2, 1]);
}));

test('whoever is lifting takes rules.lift.guard of a companion\'s share of a blow, from the first moment of the ring to its last: not on the way, not after, and nobody else', () => noLead(() => {
  const was = R.lift.guard;
  R.lift.guard = 0.25;
  try {
    const s = street();
    const hui = s.mate('hui');
    const zhou = s.mate('zhou');
    zhou.pos.set(0.5, 0, -12); s.mate('shitou').pos.set(-1.5, 0, -12);
    s.step();
    s.fell(s.player);
    s.run(2 * STEP);
    const full = 10 * R.teammateDamageMul;
    assert.equal(s.facts('campaign:squad:lift').length, 0, 'she is on her way');
    assert.ok(near(hui.damage(10, hui.pos, 'acid'), full, 1e-9), 'on the way: all of it');
    s.until(() => s.facts('campaign:squad:lift').length === 1, 6);
    assert.ok(near(hui.damage(10, hui.pos, 'acid'), full * 0.25, 1e-9), 'as the ring begins');
    assert.ok(near(zhou.damage(10, zhou.pos, 'acid'), full, 1e-9), 'the one who does not lift');
    s.run(1);
    assert.ok(near(hui.damage(10, hui.pos, 'acid'), full * 0.25, 1e-9), 'in the middle of it');
    s.until(() => !s.player.downed, 8);
    s.run(2 * STEP);
    assert.ok(near(hui.damage(10, hui.pos, 'acid'), full, 1e-9), 'afterwards: all of it');
    R.lift.guard = undefined;
    assert.ok(near(hui.damage(10, hui.pos, 'acid'), full, 1e-9), 'without the number');
  } finally { R.lift.guard = was; }
}));

test('the floor of a step back: a blow 0.2 s into a lift takes the 0.2 s there are and no more, and the lift is full 3 s after it', () => noLead(() => {
  const s = street();
  const hui = s.mate('hui');
  s.mate('zhou').pos.set(0.5, 0, -12); s.mate('shitou').pos.set(-1.5, 0, -12);
  s.step();
  s.fell(s.player);
  s.until(() => s.facts('campaign:squad:lift').length === 1, 6);
  s.run(0.2);
  hui.damage(2, hui.pos, 'acid');
  s.run(2 * STEP);
  const back = s.facts('campaign:squad:setback');
  assert.equal(back.length, 1);
  assert.equal(back[0].e.at, 0, 'never under nothing');
  assert.ok(near(back[0].e.back, 0.2, 2 * STEP), `it took what there was: ${back[0].e.back}`);
  s.until(() => !s.player.downed, 8);
  const lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'done']);
  assert.ok(near(lift[1].t - back[0].t, 3, 3 * STEP), `full 3 s after the blow: ${lift[1].t - back[0].t}`);
  // And with 0 a blow takes nothing: no step is said, the lift takes its 3 s.
  blowBack(0, () => {
    s.run(R.stand.grace + 0.2);
    s.fell(s.player);
    s.until(() => s.facts('campaign:squad:lift').length === 3, 6);
    s.run(1);
    // The blow is on the one who lifts this time, whoever of the three it is.
    const lifter = s.mate(s.facts('campaign:squad:lift')[2].e.by);
    const health = lifter.health;
    lifter.damage(2, lifter.pos, 'acid');
    assert.ok(lifter.health < health, 'the blow landed');
    s.until(() => !s.player.downed, 8);
    const again = s.facts('campaign:squad:lift');
    assert.deepEqual(again.map((w) => w.e.phase), ['start', 'done', 'start', 'done']);
    assert.ok(near(again[3].t - again[2].t, 3, 2 * STEP));
    assert.equal(s.facts('campaign:squad:setback').length, 1, 'no step back was said');
  });
}));

test('the ways a companion\'s lift ends: full; the one who lifts goes down; the one on the ground is out of reach. A blow is none of them', () => noLead(() => {
  const s = street();
  const hui = s.mate('hui');
  s.mate('zhou').pos.set(0.5, 0, -12); s.mate('shitou').pos.set(-1.5, 0, -12);
  s.step();
  s.fell(s.player);
  s.until(() => s.facts('campaign:squad:lift').length === 1, 6);
  // Blow after blow, every 0.4 s for 4 s: the lift is never broken, and the ring is never under nothing.
  for (let i = 0; i < 10; i++) { s.run(0.4); hui.heal(100); hui.damage(2, hui.pos, 'acid'); }
  s.step();
  assert.deepEqual(s.facts('campaign:squad:lift').map((w) => w.e.phase), ['start']);
  assert.equal(s.facts('campaign:squad:setback').length, 10);
  for (const w of s.facts('campaign:squad:setback')) assert.ok(w.e.at >= 0 && w.e.back > 0 && w.e.back <= 0.5 + 1e-9, JSON.stringify(w.e));
  // The one who lifts goes down: broken with the blow that fells her, and somebody else comes.
  s.fell(hui);
  assert.deepEqual(s.facts('campaign:squad:lift').map((w) => w.e.phase), ['start', 'broken'], 'said as she falls');
  s.step(); s.step();
  let lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => [w.e.phase, w.e.by]), [['start', 'hui'], ['broken', 'hui']]);
  s.until(() => s.facts('campaign:squad:lift').length === 3, 12);
  lift = s.facts('campaign:squad:lift');
  assert.equal(lift[2].e.phase, 'start');
  assert.notEqual(lift[2].e.by, 'hui');
  // The player is shoved 4 m away: out of reach, broken.
  s.run(0.5);
  s.player.pos.x += 4;
  s.step(); s.step();
  lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => w.e.phase), ['start', 'broken', 'start', 'broken']);
  // And full: done.
  s.until(() => !s.player.downed, 12);
  assert.equal(s.facts('campaign:squad:lift').at(-1).e.phase, 'done');
}));

test('a companion down: another sets out 2 s after the fall and not before, and only while no awake infected is within 6 m of them; nobody goes for one the squad has left far behind', () => noLead(() => blanks(() => handsOff(() => {
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  s.fell(zhou);
  const t0 = s.campaign.snapshot().time;
  // The player stands 3.4 m off and does nothing: no ring of theirs.
  s.run(1.9);
  assert.equal(s.facts('campaign:squad:coming').length + s.facts('campaign:squad:lift').length, 0, 'nobody has set out before 2 s');
  s.until(() => s.facts('campaign:squad:lift', (e) => e.phase === 'done').length > 0, 12);
  const lift = s.facts('campaign:squad:lift');
  assert.deepEqual(lift.map((w) => [w.e.phase, w.e.whom]), [['start', 'zhou'], ['done', 'zhou']]);
  assert.ok(lift[0].t - t0 >= 2 && lift[0].t - t0 < 4.5, `begun ${(lift[0].t - t0).toFixed(2)} s after the fall`);
  assert.ok(near(lift[1].t - lift[0].t, 3, 2 * STEP));
  assert.deepEqual([zhou.downed, zhou.health, s.rec('zhou').down, s.rec('zhou').downs], [false, 25, false, 1]);
  const by = s.mate(lift[0].e.by);
  assert.ok(by === hui || by === shitou);
  assert.equal(s.squad().tally().find((t) => t.id === 'zhou').care.liftsTaken, 1);
  // Again, with an awake infected 3 m from the one on the ground: whoever came to kneel there
  // would be within 6 m of it, and nobody does.
  s.run(R.stand.grace + 0.2);
  s.fell(zhou);
  const zs = [s.spawn('walker', zhou.pos.x, zhou.pos.z + 3)];
  s.run(6);
  assert.equal(s.facts('campaign:squad:lift').length, 2, 'nobody began a lift');
  assert.equal(zhou.downed, true);
  // The infected is gone: now somebody comes.
  for (const z of zs) s.ctx.zombies.remove(z);
  s.until(() => !zhou.downed, 10);
  assert.equal(zhou.downed, false);
  // Left far behind (more than 26 m of path from the player), a companion on the ground is left.
  s.run(R.stand.grace + 0.2);
  s.fell(zhou);
  s.put(0.5, -62, NORTH);
  s.run(8);
  assert.ok(s.dist(zhou, s.player) > 26);
  assert.deepEqual([zhou.downed, s.snap('hui').doing === 'lift', s.snap('shitou').doing === 'lift'], [true, false, false]);
}))));

test('a companion down while the nearest on their feet has an awake infected within 6 m: the next nearest who has none is the one who lifts, whether the infected was there at the fall or comes when the first has set out', () => noLead(() => blanks(() => handsOff(() => {
  for (const comes of ['before the fall', 'after the first was chosen']) {
    const s = street();
    const [zhou, hui, shitou] = s.mates();
    const nearest = s.dist(hui, zhou) <= s.dist(shitou, zhou) ? hui : shitou;
    const other = nearest === hui ? shitou : hui;
    // 5 m from the nearest, on the side away from the other: within 6 m of the one, beyond 6 m of the other.
    const ux = nearest.pos.x - other.pos.x;
    const uz = nearest.pos.z - other.pos.z;
    const ul = Math.hypot(ux, uz);
    const at = { x: nearest.pos.x + (ux / ul) * 5, z: nearest.pos.z + (uz / ul) * 5 };
    let z = null;
    if (comes === 'before the fall') z = s.spawn('walker', at.x, at.z);
    s.fell(zhou);
    s.step();
    if (!z) {
      assert.equal(s.snap(nearest.id).coming, null, 'nobody has set out yet');
      z = s.spawn('walker', at.x, at.z);
    }
    let least = Infinity;
    const took = s.until(() => {
      least = Math.min(least, s.dist(z, other));
      return !zhou.downed || zhou.alive === false;
    }, 15);
    const lift = s.facts('campaign:squad:lift');
    assert.deepEqual(lift.map((w) => [w.e.phase, w.e.by, w.e.whom]), [['start', other.id, 'zhou'], ['done', other.id, 'zhou']], `${comes}: the other one lifted`);
    assert.ok(zhou.alive !== false && !zhou.downed && took < 10, `${comes}: on their feet after ${took.toFixed(2)} s`);
    assert.ok(s.dist(z, nearest) < S.liftClear && least > S.liftClear, `${comes}: the infected stayed within 6 m of the nearest (${s.dist(z, nearest).toFixed(1)} m) and beyond 6 m of the other (least ${least.toFixed(1)} m)`);
    assert.deepEqual([s.squad().tally().find((t) => t.id === other.id).care.liftsGiven, s.squad().tally().find((t) => t.id === nearest.id).care.liftsGiven], [1, 0]);
    s.games.enter('wave');
  }
}))));

test('a companion who lies by the player is lifted from a place that is free of the player: one who comes from straight across the player walks round them, kneels within 1.6 m of the one on the ground and lifts; the place she makes for is free of the player, so she is there at once', () => noLead(() => blanks(() => handsOff(() => withSquad({ liftFriendDelay: 0 }, () => {
  // 老周 lies north of the player: 1.2 m from them (where somebody who crawled to them stops),
  // and nearer and a little aside (0.95 m, 0.3 m aside). 阿慧 stands 3 m south of the player, on
  // the same line: the place beside him on her side is the player's own, and so are the first
  // places round him. `within`: seconds in which her hand is on him.
  for (const [metres, aside, within] of [[S.crawlTo, 0, 1.5], [S.keep + 0.05, 0.3, 0.75]]) {
    const s = street();
    const [zhou, hui, shitou] = s.mates();
    const P = s.player.pos;
    zhou.pos.set(P.x + aside, 0, P.z - metres);
    hui.pos.set(P.x, 0, P.z + 3);
    shitou.pos.set(P.x, 0, P.z + 6);
    for (const b of [zhou, hui, shitou]) b.vel.set(0, 0, 0);
    s.fell(zhou);
    const t0 = s.campaign.snapshot().time;
    let nearest = Infinity;
    const took = s.until(() => {
      nearest = Math.min(nearest, s.dist(hui, s.player));
      return !zhou.downed;
    }, 12);
    const lift = s.facts('campaign:squad:lift');
    const told = `老周 ${metres.toFixed(2)} m from the player`;
    assert.deepEqual(lift.map((w) => [w.e.phase, w.e.by, w.e.whom]), [['start', 'hui', 'zhou'], ['done', 'hui', 'zhou']], told);
    assert.ok(lift[0].t - t0 <= within, `${told}: her hand was on him after ${(lift[0].t - t0).toFixed(2)} s`);
    assert.ok(took < within + R.liftTime + 0.1, `${told}: on their feet after ${took.toFixed(2)} s`);
    assert.ok(s.dist(hui, zhou) <= R.useRange && s.dist(hui, s.player) >= S.keep, `${told}: she knelt ${s.dist(hui, zhou).toFixed(2)} m from him and ${s.dist(hui, s.player).toFixed(2)} m from the player`);
    assert.ok(nearest >= S.keep - 0.05, `${told}: she did not walk onto the player: nearest ${nearest.toFixed(2)} m`);
    s.games.enter('wave');
  }
})))));

/** The squad 3 s up the road from a place of it, nobody else about: how it stands in play when somebody falls there. */
function walked(x, z) {
  const s = street();
  s.put(x, z, NORTH);
  s.run(2);
  s.along(3);
  s.run(0.2);
  return s;
}

test('two on the ground side by side, a companion beside each: neither lifter presses the other out of reach, the player stands at once and the companion soon after, at places all along the road; so they do when the player fell over the one they were lifting', () => {
  // The player and a companion fall in one step and lie still. With the two who lift pressed apart
  // as everybody else is, the ring of each was broken by the other, some twenty times over, until
  // the player's 40 s were up: at each of these places.
  for (const [x, z, id] of [[0.5, -27, 'zhou'], [-1.58, -54.97, 'zhou'], [-2.26, -87.23, 'zhou'], [5.04, -120.55, 'zhou'], [2.54, -187.55, 'zhou'], [-0.64, -101.13, 'hui']]) {
    const s = walked(x, z);
    const mate = s.mate(id);
    const told = `at ${s.player.pos.x.toFixed(1)}, ${s.player.pos.z.toFixed(1)} with ${id}`;
    s.fell(s.player);
    s.fell(mate);
    const you = s.until(() => !s.player.downed, 45);
    const both = you + s.until(() => !mate.downed, 45);
    assert.ok(you < 5, `${told}: the player stands after ${you.toFixed(2)} s`);
    assert.ok(both < 8, `${told}: the companion stands after ${both.toFixed(2)} s`);
    assert.equal(s.facts('campaign:squad:lift', (e) => e.phase === 'broken' && e.whom === 'you').length, 0, `${told}: no lift of the player was broken`);
    s.games.enter('wave');
  }
  // The player stands by a companion on the ground, their hand on them, and is felled there.
  for (const [x, z, id] of [[2.61, -167.28, 'shitou'], [2.54, -187.55, 'shitou'], [0.5, -34, 'hui']]) {
    const s = walked(x, z);
    const mate = s.mate(id);
    s.fell(mate);
    s.walkTo(mate.pos.x, mate.pos.z, { within: 1.15, max: 6 });
    s.until(() => s.facts('campaign:squad:lift', (e) => e.phase === 'start' && e.by === 'you').length > 0, 2);
    s.fell(s.player);
    const you = s.until(() => !s.player.downed, 45);
    assert.ok(you < 5, `felled over ${id} at ${s.player.pos.z.toFixed(1)}: the player stands after ${you.toFixed(2)} s`);
    s.games.enter('wave');
  }
});

test('one companion is left to lift the player, and another lies beside them: whoever lies there holds nobody off, and nobody kneels on top of them', () => {
  // The third is dead. The one on the ground lies between the player and the one who comes, or
  // by the wall the player lies at: pressed off by them, the lifter stood a step short of the
  // player until the 40 s were up.
  // `before`: seconds the companion has lain there, crawling to the player, when the player falls.
  for (const [x, z, up, down, before] of [[9.03, -126.3, 'zhou', 'hui', 0], [12.33, -139.4, 'hui', 'zhou', 0], [16.19, -159.53, 'hui', 'zhou', 0], [0.21, -54.97, 'hui', 'shitou', 2.5], [1.8, -114.38, 'zhou', 'shitou', 2.5]]) {
    const s = walked(x, z);
    const dead = s.mates().find((b) => b.id !== up && b.id !== down);
    for (let i = 0; i < 41; i++) s.fell(dead);
    s.step();
    s.along(1);
    s.run(0.2);
    assert.equal(dead.alive, false);
    s.fell(s.mate(down));
    s.run(before);
    assert.equal(s.mate(down).downed, true);
    s.fell(s.player);
    const you = s.until(() => !s.player.downed, 45);
    const told = `${up} alone on their feet, ${down} on the ground, the player at ${s.player.pos.x.toFixed(1)}, ${s.player.pos.z.toFixed(1)}`;
    assert.ok(you < 5, `${told}: the player stands after ${you.toFixed(2)} s`);
    assert.ok(s.dist(s.mate(up), s.mate(down)) > S.keep - 0.15, `${told}: the lifter knelt ${s.dist(s.mate(up), s.mate(down)).toFixed(2)} m from the other one on the ground`);
    s.games.enter('wave');
  }
});

test('one who lifts a companion gives way to the player as ever: a player who walks at them meets nobody', () => noLead(() => handsOff(() => {
  const s = street();
  const zhou = s.mate('zhou');
  zhou.pos.set(s.player.pos.x, 0, s.player.pos.z - 6);
  s.fell(zhou);
  s.until(() => s.facts('campaign:squad:lift', (e) => e.phase === 'start').length > 0, 8);
  const by = s.mate(s.facts('campaign:squad:lift')[0].e.by);
  let nearest = Infinity;
  for (let i = 0; i < 2.5 * 60 && zhou.downed; i++) {
    s.toward(by.pos.x, by.pos.z);
    s.step();
    nearest = Math.min(nearest, s.dist(by, s.player));
  }
  assert.ok(nearest < 1.3 && nearest > 0.35, `the player came within ${nearest.toFixed(2)} m of ${by.id}`);
})));

test('the place beside somebody on the ground is one where a body can stand: with a stall between the player and the one who comes, they walk round it and lift', () => {
  // The straight way from her to the player ends in the stall's side, 1.1 m from the player. The
  // path grid calls that walk free (it ends at the open ground before the stall), and she stood
  // there, walking against it, until the 40 s were up.
  const s = walked(1.8, -114.38);
  const [zhou, hui, shitou] = s.mates();
  for (let i = 0; i < 41; i++) { s.fell(zhou); s.fell(shitou); }
  s.step();
  s.player.pos.set(12.2, 0, -132.21);
  hui.pos.set(9.85, 0, -130.96);
  hui.vel.set(0, 0, 0);
  s.fell(s.player);
  assert.ok(s.dist(hui, s.player) > R.useRange);
  const you = s.until(() => !s.player.downed, 45);
  assert.ok(you < 6, `the player stands after ${you.toFixed(2)} s`);
});

test('the shortest time a pose was kept, as the band reads it: a fall right after a step and a kneel cut short do not count, a pose that gave way to another of its kind does', () => noLead(() => noLifts(() => handsOff(() => {
  const s = street();
  const least = () => s.squad().tally().map((t) => t.briefest);
  const legs = CONFIG.campaign.squad.figure.hold;
  // Everybody walks a while, and 老周 falls in the third step of a pose; stood up again, the same once more.
  const zhou = s.mate('zhou');
  for (let k = 0; k < 2; k++) {
    s.st.moveY = 1;
    const was = s.fig('zhou').pose;
    assert.ok(s.until(() => s.fig('zhou').pose !== was, 10) < 10, 'a pose begins');
    s.step();
    s.step();
    s.fell(zhou);
    s.step();
    assert.equal(s.fig('zhou').pose, 'down', 'told at once');
    s.st.moveY = 0;
    s.put(zhou.pos.x + 1, zhou.pos.z, NORTH);
    withSquad({ liftFriendDelay: 0 }, () => s.until(() => !zhou.downed, 12));
    s.run(1);
  }
  for (const [i, t] of least().entries()) assert.ok(t === null || t >= legs - 1e-9, `${s.mates()[i].id}: ${t}`);
  assert.ok(least().some((t) => t !== null), 'and poses were counted');
}))));

// ---- medicine -----------------------------------------------------------------------------------------

test('medicine: under 40 health the player is brought a box by shitou, who starts with two (hui with one, zhou with none): 3 s beside them, 60 health; not at 40, not with an awake infected within 8 m, and by another only when shitou has none', () => noLead(() => blanks(() => {
  assert.deepEqual([S.medic, S.boxes, S.carry.shitou, R.box.heal, R.box.time], ['shitou', { zhou: 0, hui: 0, shitou: 2 }, 2, 60, 3]);
  const s = street();
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => s.snap(id).boxes), [0, 1, 2]);
  s.rec('hui').boxes = 0;               // hers comes last
  s.player.damage(60, s.player.pos, 'acid');
  s.run(5);
  assert.equal(s.player.health, 40);
  assert.equal(s.facts('campaign:squad:give').length, 0, 'at 40 health nobody brings a box');
  s.player.damage(5, s.player.pos, 'acid');
  const t0 = s.campaign.snapshot().time;
  s.until(() => s.facts('campaign:squad:give').length > 0, 10);
  const gave = s.facts('campaign:squad:give');
  assert.deepEqual(gave.map((w) => w.e), [{ by: 'shitou', whom: 'you', health: 95 }]);
  assert.ok(gave[0].t - t0 >= 3 && gave[0].t - t0 < 5, `it took ${(gave[0].t - t0).toFixed(2)} s`);
  assert.deepEqual([s.player.health, s.snap('shitou').boxes, s.survivor.boxes], [95, 1, 0], 'the giver\'s box, not the player\'s');
  assert.ok(s.dist(s.mate('shitou'), s.player) <= R.useRange);
  // With an awake infected 7 m from the one who gives: not now. It goes: the box comes.
  s.player.damage(70, s.player.pos, 'acid');
  const shitou = s.mate('shitou');
  const z = s.spawn('walker', shitou.pos.x + 7, shitou.pos.z);
  s.run(5);
  assert.deepEqual([s.facts('campaign:squad:give').length, s.player.health], [1, 25]);
  s.ctx.zombies.remove(z);
  s.until(() => s.facts('campaign:squad:give').length > 1, 10);
  assert.deepEqual([s.player.health, s.snap('shitou').boxes], [85, 0]);
  // 石头 has none left; 阿慧 carries one now: it is hers to give. With no box in the squad, nobody comes.
  s.player.damage(60, s.player.pos, 'acid');
  s.run(4);
  assert.equal(s.facts('campaign:squad:give').length, 2);
  s.rec('hui').boxes = 1;
  s.until(() => s.facts('campaign:squad:give').length > 2, 10);
  assert.deepEqual(s.facts('campaign:squad:give').map((w) => w.e.by), ['shitou', 'shitou', 'hui']);
  assert.deepEqual(s.squad().tally().map((t) => t.care.boxesGiven), [0, 1, 2]);
})));

test('medicine: in the chapter that ends at the bus hui starts with one box, her plate shows it and she uses it on herself; in the form that ends in the waiting hall nobody has more than before', () => noLead(() => blanks(() => {
  assert.deepEqual([CONFIG.campaign.bus.boxes, S.boxes], [{ hui: 1 }, { zhou: 0, hui: 0, shitou: 2 }]);
  const IDS = ['zhou', 'hui', 'shitou'];
  const shown = (s) => IDS.map((id) => plateOf(s.snap(id), 100, CONFIG.campaign.squadHud.hurt).box);
  endsInTheHall(() => {
    const s = street();
    assert.deepEqual([IDS.map((id) => s.snap(id).boxes), shown(s)], [[0, 0, 2], [false, false, true]]);
  });
  const s = street();
  assert.deepEqual([IDS.map((id) => s.snap(id).boxes), shown(s)], [[0, 1, 2], [false, true, true]]);
  const hui = s.mate('hui');
  hui.damage(75 / R.teammateDamageMul, hui.pos, 'acid');
  s.until(() => s.facts('campaign:squad:heal').length > 0, 6);
  assert.deepEqual(s.facts('campaign:squad:heal').map((w) => [w.e.who, Math.round(w.e.health)]), [['hui', 85]]);
  assert.deepEqual([IDS.map((id) => s.snap(id).boxes), shown(s)], [[0, 0, 2], [false, false, true]], 'and it is gone');
  // The chapter begun anew: she has one again.
  s.campaign.fail();
  s.start();
  assert.equal(s.snap('hui').boxes, 1);
})));

test('medicine: with a box in everybody\'s hands it is still shitou who brings the player theirs, though another carrier stands nearer', () => noLead(() => blanks(() => {
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  s.rec('zhou').boxes = 1;
  s.rec('hui').boxes = 1;
  // 石头 is put 4.5 m east of the player; 阿慧 stands in her place at their side, nearer by far.
  shitou.pos.set(s.player.pos.x + 4.5, 0, s.player.pos.z);
  s.step();
  assert.ok(s.dist(hui, s.player) + 1 < s.dist(shitou, s.player), `阿慧 ${s.dist(hui, s.player).toFixed(2)} m, 石头 ${s.dist(shitou, s.player).toFixed(2)} m from the player`);
  s.player.damage(65, s.player.pos, 'acid');
  s.until(() => s.facts('campaign:squad:give').length > 0, 12);
  assert.deepEqual(s.facts('campaign:squad:give').map((w) => [w.e.by, w.e.whom]), [['shitou', 'you']]);
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => s.snap(id).boxes), [1, 1, 1], 'his box, nobody else\'s');
  assert.ok(zhou.alive && s.facts('campaign:squad:give').length === 1);
})));

test('the player and a companion down in the same step: the one nearest the player lifts the player at once, and another sets out for the companion 2 s after the fall, while the first still kneels, though the first is by far the nearer to both; nobody waits for the first to be done', () => noLead(() => blanks(() => handsOff(() => {
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  const P = s.player.pos;
  // 阿慧 at the player's left and 老周 behind them are in their places. 石头 is put farther out
  // on the right and kept there until the 2 s are over (left alone he would walk to his place
  // at the player's side, as near to 老周 as she is).
  const out = { x: P.x + 4.2, z: P.z + 3.0 };
  const keepOut = () => { shitou.pos.set(out.x, 0, out.z); shitou.vel.set(0, 0, 0); };
  keepOut();
  s.fell(s.player);
  s.fell(zhou);
  const t0 = s.campaign.snapshot().time;
  while (s.campaign.snapshot().time - t0 < S.liftFriendDelay - 3 * STEP) { keepOut(); s.step(); }
  assert.equal(s.life.lifter, 'hui');
  assert.ok(s.dist(hui, zhou) + 2 < s.dist(shitou, zhou), `阿慧 is ${s.dist(hui, zhou).toFixed(2)} m from 老周, 石头 ${s.dist(shitou, zhou).toFixed(2)} m`);
  assert.equal(s.facts('campaign:squad:lift', (e) => e.whom === 'zhou').length, 0, 'nobody has begun on 老周 before 2 s');
  s.until(() => !s.player.downed && !zhou.downed, 15);
  const lift = s.facts('campaign:squad:lift').map((w) => ({ t: w.t - t0, what: `${w.e.phase} ${w.e.by}>${w.e.whom}` }));
  const at = (what) => { const w = lift.find((l) => l.what === what); return w ? w.t : NaN; };
  assert.deepEqual(lift.map((l) => l.what).sort(), ['done hui>you', 'done shitou>zhou', 'start hui>you', 'start shitou>zhou'], 'two lifters, each named once');
  assert.ok(at('start hui>you') < 1.5, `阿慧 began on the player ${at('start hui>you').toFixed(2)} s after the fall`);
  assert.ok(at('start shitou>zhou') >= S.liftFriendDelay && at('start shitou>zhou') < at('done hui>you'), `石头 began on 老周 after ${at('start shitou>zhou').toFixed(2)} s, before 阿慧 was done (${at('done hui>you').toFixed(2)} s)`);
  assert.deepEqual([s.player.health, zhou.health, s.life.tally().lifted], [25, 25, ['hui']]);
}))));

test('medicine: a companion under 30 health uses its own box on itself in 3 s; a box that lies within 6 m of its place is fetched by one who carries none, while the player is at 60 health or more', () => noLead(() => {
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  s.rec('hui').boxes = 0;
  shitou.damage(70.5 / R.teammateDamageMul, shitou.pos, 'acid');
  assert.ok(near(shitou.health, 29.5), 'under 30');
  const t0 = s.campaign.snapshot().time;
  s.until(() => s.facts('campaign:squad:heal').length > 0, 6);
  const heal = s.facts('campaign:squad:heal');
  assert.deepEqual(heal.map((w) => [w.e.who, Math.round(w.e.health * 10) / 10]), [['shitou', 89.5]]);
  assert.ok(near(heal[0].t - t0, 3, 3 * STEP), `after ${(heal[0].t - t0).toFixed(2)} s`);
  assert.deepEqual([s.snap('shitou').boxes, s.squad().tally().find((t) => t.id === 'shitou').care.boxesUsed], [1, 1]);
  // At 30 health: not yet. 阿慧, who carries none, does nothing of the kind at 10.
  shitou.health = 30;
  hui.health = 10;
  s.run(4);
  assert.deepEqual([s.facts('campaign:squad:heal').length, s.snap('shitou').boxes], [1, 1]);
  hui.health = 100;
  shitou.health = 100;
  // A box on the road, 3 m to the player's left: within 6 m of everybody's place.
  const items = s.campaign.part('items');
  const box = items.lying.find((t) => t.kind === 'box' && t.zone !== 'shelterA');
  assert.ok(box, 'the road has a box');
  const stats = items.stats.fetched;
  // The player is at 59 health: nobody takes it.
  s.player.health = 59;
  s.put(box.x + 3, box.z, NORTH);
  s.player.health = 59;
  s.run(4);
  assert.equal(items.lying.includes(box), true, 'under 60 health the box is the player\'s to take');
  s.player.heal(1);
  s.until(() => s.facts('campaign:squad:take').length > 0, 10);
  const took = s.facts('campaign:squad:take');
  assert.deepEqual(took.map((w) => [w.e.kind, w.e.spot]), [['box', box.spot]]);
  const who = took[0].e.who;
  assert.ok(who === 'hui' || who === 'zhou', `${who} carried none`);
  assert.deepEqual([items.lying.includes(box), items.taken.includes(box.spot), items.stats.fetched - stats, s.snap(who).boxes], [false, true, 1, 1]);
  assert.equal(s.of('campaign:take').filter((e) => e.kind === 'box').length, 0, 'the player took nothing');
  assert.equal(s.survivor.boxes, 0);
  void zhou;
}));

// ---- the player and a companion ---------------------------------------------------------------------------

test('use: the player\'s ring on a companion: a blow on the player takes 0.5 s back and the ring fills on, never under nothing; walking away breaks it', () => noLead(() => noLifts(() => {
  const s = street();
  const hui = s.mate('hui');
  s.fell(hui);
  R.still.delay = 1e9;
  try {
    s.put(hui.pos.x + 1.0, hui.pos.z, NORTH);
    s.run(0.2);
    s.st.use = true;
    s.run(1.5);
    assert.ok(near(s.campaign.snapshot().use.progress, 0.5, 0.03));
    s.player.damage(4, s.player.pos, 'melee');
    s.step();
    const after = s.campaign.snapshot().use.progress;
    assert.ok(near(after, 1 / 3, 0.02), `the ring after the blow: ${after}`);
    let back = s.facts('campaign:squad:setback');
    assert.equal(back.length, 1);
    assert.deepEqual([back[0].e.by, back[0].e.whom, back[0].e.seconds], ['you', 'hui', 3]);
    assert.ok(near(back[0].e.back, 0.5, 1e-9) && near(back[0].e.at, 1.0, 0.05), JSON.stringify(back[0].e));
    // 2 s more fill it: 1.9 s do not.
    s.run(1.9);
    assert.equal(hui.downed, true);
    s.run(0.2);
    assert.equal(hui.downed, false);
    assert.deepEqual(s.facts('campaign:squad:lift').map((w) => [w.e.phase, w.e.by, w.e.whom]), [['start', 'you', 'hui'], ['done', 'you', 'hui']], 'begun once, never broken');
    // The floor: a blow 0.2 s into the next ring takes what there is, and the ring fills on from nothing with no new start.
    s.st.use = false;
    s.run(R.stand.grace + 0.2);
    s.fell(hui);
    s.put(hui.pos.x + 1.0, hui.pos.z, NORTH);
    s.run(0.2);
    s.st.use = true;
    s.run(0.2);
    s.player.damage(4, s.player.pos, 'melee');
    s.step();
    back = s.facts('campaign:squad:setback');
    assert.equal(back.length, 2);
    assert.equal(back[1].e.at, 0, 'never under nothing');
    assert.ok(back[1].e.back > 0 && back[1].e.back <= 0.2 + 2 * STEP);
    s.run(0.5);
    assert.deepEqual(s.facts('campaign:squad:lift').map((w) => w.e.phase), ['start', 'done', 'start']);
    // The player walks away from their ring: broken.
    s.st.use = false;
    s.put(hui.pos.x + 3, hui.pos.z, NORTH);
    s.step(); s.step();
    assert.deepEqual(s.facts('campaign:squad:lift').map((w) => w.e.phase), ['start', 'done', 'start', 'broken']);
    assert.equal(s.facts('campaign:squad:setback').length, 2);
  } finally { R.still.delay = 0.4; }
})));

test('use: a downed companion within 1.6 m is the player\'s to lift: the use fact names them, the ring takes 3 s, by the control or by standing; with blowBack at the lift\'s 3 s a blow on the player empties it, as before; nothing is offered beyond 1.6 m', () => noLead(() => noLifts(() => wholeRing(() => {
  assert.deepEqual(USE_ORDER, ['kick', 'mate', 'fuse', 'chain', 'event']);
  const s = street();
  const hui = s.mate('hui');
  const buttons = [];             // what the touch part asks of the page's two held buttons
  s.ctx.input.holdButtons = (b) => { buttons.push(b); };
  s.fell(hui);
  R.still.delay = 1e9;
  try {
    s.put(hui.pos.x + 1.8, hui.pos.z, NORTH);
    s.step();
    hui.vel.set(0, 0, 0);
    assert.equal(s.campaign.snapshot().use.id, null, 'at 1.8 m nothing is offered');
    s.put(hui.pos.x + 1.0, hui.pos.z, NORTH);
    s.run(0.2);
    const u = s.campaign.snapshot().use;
    assert.deepEqual([u.id, u.kind, u.who, u.verb, u.still, u.progress], ['mate:hui', 'mate', 'hui', 'lift', true, 0]);
    const said = s.of('campaign:use').filter((e) => e.id === 'mate:hui');
    assert.deepEqual(said[said.length - 1], { id: 'mate:hui', kind: 'mate', verb: 'lift', time: 3, still: true, blocked: null, refused: null, who: 'hui' });
    assert.equal(buttons[buttons.length - 1].use, 'campaign.squad.touch.lift', 'the thumbs\' use button is up, named for the lift');
    // Held 1.5 s, then a blow on the player: the ring is empty, the lift is told as broken, and it takes 3 s again.
    s.st.use = true;
    s.run(1.5);
    assert.ok(near(s.campaign.snapshot().use.progress, 0.5, 0.03));
    s.player.damage(4, s.player.pos, 'melee');
    s.step();
    assert.ok(s.campaign.snapshot().use.progress < 0.02, `the ring after the blow: ${s.campaign.snapshot().use.progress}`);
    s.run(2.8);
    assert.equal(hui.downed, true);
    s.run(0.3);
    assert.deepEqual([hui.downed, hui.health, s.rec('hui').down], [false, 25, false]);
    s.st.use = false;
    // For the 1.5 s after they stand nothing harms them (the player's own rule).
    assert.equal(hui.damage(50, hui.pos, 'acid'), 0);
    s.run(R.stand.grace - 0.2);
    assert.equal(hui.damage(50, hui.pos, 'acid'), 0);
    s.run(0.3);
    assert.equal(hui.damage(10, hui.pos, 'acid'), 10 * R.teammateDamageMul);
    hui.heal(10 * R.teammateDamageMul);
    assert.deepEqual(s.facts('campaign:squad:lift').map((w) => [w.e.phase, w.e.by, w.e.whom]), [['start', 'you', 'hui'], ['broken', 'you', 'hui'], ['start', 'you', 'hui'], ['done', 'you', 'hui']]);
    assert.equal(s.campaign.snapshot().use.id, null, 'on their feet and unhurt enough, nothing is offered');
  } finally { R.still.delay = 0.4; }
  // Standing still beside them fills it with no control (touch and keys alike).
  s.run(R.stand.grace + 0.2);
  s.fell(hui);
  s.run(0.1);
  s.put(hui.pos.x + 1.0, hui.pos.z, NORTH);
  const took = s.until(() => !hui.downed, 6);
  assert.ok(took > 3 && took < 3 + R.still.delay + 0.3, `standing lifted them in ${took.toFixed(2)} s`);
  assert.equal(s.squad().tally().find((t) => t.id === 'hui').care.liftsTaken, 2);
  assert.equal(s.facts('campaign:squad:setback').length, 0, 'nothing steps back: a blow takes it all');
}))));

test('use: two companions on the ground within the player\'s reach, crawling and pressing each other: the lift stays with the one it began for until they stand, then takes the other', () => noLead(() => noLifts(() => {
  // The checker's staging: one falls 1.4 m ahead, the other 2.2 m ahead and crawls up; nobody else is left to lift.
  for (const [first, second] of [['zhou', 'hui'], ['hui', 'zhou'], ['zhou', 'shitou']]) {
    const s = street();
    const other = ['zhou', 'hui', 'shitou'].find((id) => id !== first && id !== second);
    for (let i = 0; i < 41; i++) s.fell(s.mate(other));
    const P0 = s.player.pos;
    const a = s.mate(first); const b = s.mate(second);
    a.pos.set(P0.x - 0.7, 0, P0.z - 1.2); a.vel.set(0, 0, 0);
    b.pos.set(P0.x + 0.9, 0, P0.z - 2.0); b.vel.set(0, 0, 0);
    s.fell(a); s.fell(b);
    s.st.use = true;
    let nearer = 0;
    const up = s.until(() => { if (a.downed && b.downed && s.dist(s.player, b) < s.dist(s.player, a)) nearer += 1; return !a.downed && !b.downed; }, 12);
    s.st.use = false;
    const lifts = s.facts('campaign:squad:lift', (e) => e.by === 'you').map((w) => [w.e.phase, w.e.whom]);
    assert.deepEqual(lifts, [['start', first], ['done', first], ['start', second], ['done', second]], `${first} and ${second}: ${JSON.stringify(lifts)}`);
    assert.ok(up < 6.5, `${first} and ${second}: both stand after ${up.toFixed(2)} s`);
    if (first === 'zhou' && second === 'hui') assert.ok(nearer > 0, 'the other was the nearer one for a while: the scene shows the fault');
  }
})));

test('medicine: the player\'s box goes to a companion under 60 health within 1.6 m and 30 degrees of the aim, and gives their bar a step back; else it is the player\'s own', () => noLead(() => noLifts(() => {
  assert.deepEqual([R.box.friendBelow, R.box.friendCone, R.useRange], [60, 30, 1.6]);
  const s = street();
  const hui = s.mate('hui');
  s.rec('hui').boxes = 0;               // (at 25 health she would use her own)
  const buttons = [];
  s.ctx.input.holdButtons = (b) => { buttons.push(b); };
  const stand = (dx, dz, yaw) => { s.put(hui.pos.x + dx, hui.pos.z + dz, yaw); for (const b of s.mates()) b.vel.set(0, 0, 0); s.step(); };
  // Two falls: her next bar would be the third (12 s). The player lifts her twice.
  for (let i = 0; i < 2; i++) {
    s.fell(hui);
    s.step();
    stand(1.0, 0, NORTH);
    s.until(() => !hui.downed, 6);
    s.run(R.stand.grace + 0.2);
  }
  assert.deepEqual([s.rec('hui').downs, hui.health], [2, 25]);
  // She stands 1.2 m in front of the player's aim: the box is hers.
  s.survivor.takeBox();
  s.player.health = 50;
  hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.2);
  hui.vel.set(0, 0, 0);
  s.step();
  hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.2);
  s.step();
  assert.equal(s.survivor.boxFor, 'hui');
  assert.equal(buttons[buttons.length - 1].use, null, 'the use button is not up for it: the box is given with the heal control');
  assert.equal(buttons[buttons.length - 1].heal, 'campaign.squad.touch.give', 'the heal button is up, and named for what a hold would do now');
  const u = s.campaign.snapshot().use;
  assert.deepEqual([u.id, u.kind, u.who, u.verb, u.progress], ['mate:hui', 'mate', 'hui', 'give', 0], 'the HUD is told whom the box would go to');
  s.st.heal = true;
  for (let i = 0; i < (R.box.time + 0.1) * 60; i++) { hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.2); hui.vel.set(0, 0, 0); s.step(); }
  s.st.heal = false;
  assert.deepEqual([hui.health, s.player.health, s.survivor.boxes, s.rec('hui').downs], [85, 50, 0, 1], 'she has the 60 health and a step of her bar back');
  assert.deepEqual(s.facts('campaign:squad:give').map((w) => w.e), [{ by: 'you', whom: 'hui', health: 85 }]);
  const heal = s.of('campaign:heal');
  assert.deepEqual(heal.map((e) => [e.phase, e.whom]), [['start', 'hui'], ['done', 'hui']]);
  assert.deepEqual([heal[1].healed, heal[1].health, heal[1].stood, heal[1].boxes], [60, 50, false, 0]);
  assert.equal(buttons[buttons.length - 1].heal, false, 'the box is gone, and the button with it');
  s.fell(hui);
  s.step();
  assert.equal(s.snap('hui').barMax, 25, 'her next bar is the second again');
  stand(1.0, 0, NORTH);
  s.until(() => !hui.downed, 6);
  // Each condition alone: at 60 health, behind the player, at 1.8 m: the box is the player's own.
  const own = (why, place) => {
    s.survivor.takeBox();
    s.player.health = 50;
    hui.health = 40;
    s.st.heal = true;
    for (let i = 0; i < (R.box.time + 0.1) * 60; i++) { place(); hui.vel.set(0, 0, 0); s.step(); }
    s.st.heal = false;
    assert.deepEqual([s.player.health > 100, s.player.health, hui.health <= 60.5, s.survivor.boxes], [false, 100, true, 0], why);
  };
  own('a companion at 60 health', () => { hui.health = 60; hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.2); });
  own('a companion behind the aim', () => { hui.pos.set(s.player.pos.x, 0, s.player.pos.z + 1.2); });
  own('a companion 31 degrees off the aim', () => { hui.pos.set(s.player.pos.x + 1.2 * Math.sin(31 * Math.PI / 180), 0, s.player.pos.z - 1.2 * Math.cos(31 * Math.PI / 180)); });
  own('a companion at 1.8 m', () => { hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.8); });
  assert.equal(s.facts('campaign:squad:give').length, 1);
})));

test('medicine: a hold keeps whom it began for: hurt companions who cross the aim neither empty the player\'s ring nor take the box; nobody else is named meanwhile', () => noLead(() => noLifts(() => {
  const s = street();
  const [zhou, hui] = s.mates();
  s.survivor.takeBox();
  s.player.health = 39;
  for (const b of [zhou, hui]) b.health = 30;
  const here = (b, ahead) => { b.pos.set(s.player.pos.x, 0, s.player.pos.z - ahead); b.vel.set(0, 0, 0); };
  s.st.heal = true;
  let least = 0;
  for (let i = 0; i < 2.9 * 60; i++) {
    // From half a second on one of the two, by turns, stands 1.2 m in front of the player.
    if (i > 30) { here(i % 40 < 20 ? zhou : hui, 1.2); here(i % 40 < 20 ? hui : zhou, 6); }
    s.step();
    const now = s.survivor.snapshot();
    assert.ok(now.heal > least, `the ring only fills: ${now.heal.toFixed(2)} after ${least.toFixed(2)} at ${(i / 60).toFixed(2)} s`);
    assert.equal(s.survivor.boxFor, null, 'nobody else is named while the player\'s own is held');
    least = now.heal;
  }
  for (let i = 0; i < 12; i++) { here(zhou, 1.2); s.step(); }
  s.st.heal = false;
  assert.deepEqual([s.player.health, zhou.health, hui.health, s.survivor.boxes], [99, 30, 30, 0]);
  assert.deepEqual(s.of('campaign:heal').map((e) => [e.phase, e.whom]), [['start', undefined], ['done', undefined]]);
  assert.equal(s.facts('campaign:squad:give').length, 0);
  // A hold for a companion: they are named to its end, though the player looks away.
  s.survivor.takeBox();
  here(hui, 1.2);
  s.step();
  here(hui, 1.2);
  s.st.heal = true;
  for (let i = 0; i < 3.1 * 60; i++) {
    here(hui, 1.2);
    if (i === 30) s.player.yaw = Math.PI / 2;
    if (i < 2.8 * 60) { s.step(); assert.equal(s.survivor.boxFor, 'hui'); } else s.step();
  }
  s.st.heal = false;
  assert.deepEqual([hui.health, s.player.health, s.survivor.boxes], [90, 99, 0]);
})));

test('medicine: the player\'s box is for whoever is worse off: a companion in the way who has more health than they have does not get it, one who has less does; a companion who brings the player theirs gives it however hurt they are', () => noLead(() => noLifts(() => {
  const s = street();
  const [, hui, shitou] = s.mates();
  const here = () => { hui.pos.set(s.player.pos.x, 0, s.player.pos.z - 1.2); hui.vel.set(0, 0, 0); };
  for (const [mine, theirs, whom] of [[30, 50, null], [50, 30, 'hui'], [100, 59, 'hui']]) {
    s.survivor.takeBox();
    s.player.health = mine;
    hui.health = theirs;
    here();
    s.step();
    assert.equal(s.survivor.boxFor, whom, `the player at ${mine}, 阿慧 at ${theirs}: named before the hold`);
    s.st.heal = true;
    for (let i = 0; i < 4 * 60 && s.survivor.boxes > 0; i++) { here(); s.step(); }
    s.st.heal = false;
    s.step();
    assert.deepEqual([s.player.health, hui.health, s.survivor.boxes], whom ? [mine, Math.min(100, theirs + 60), 0] : [mine + 60, theirs, 0]);
  }
  // 石头 at 31 brings theirs to a player at 39.
  hui.health = 100;
  s.player.health = 39;
  shitou.health = 31;
  s.until(() => s.facts('campaign:squad:give', (e) => e.by === 'shitou').length > 0, 10);
  assert.deepEqual([s.player.health, shitou.health, s.snap('shitou').boxes], [99, 31, 1]);
})));

// ---- the try is lost; the dead ----------------------------------------------------------------------------

/** A companion on the ground whose bar has run out: dead in the next step. */
const kill = (s, id) => { const b = s.mate(id); if (!b.downed) s.fell(b); s.step(); s.rec(id).bar = 0.001; s.step(); };

test('lost: all four on the ground at once end the try, whatever the player carries; three on the ground and the player standing do not', () => noLead(() => noLifts(() => handsOff(() => {
  const s = street();
  s.survivor.takeBox();
  for (const b of s.mates()) s.fell(b);
  s.run(2);
  assert.deepEqual([s.ended.length, s.campaign.snapshot().state], [0, 'playing']);
  s.fell(s.player);
  s.step();
  s.step();
  assert.deepEqual([s.ended.length, s.ended[0].failed, s.ended[0].done, s.ended[0].lost], [1, true, false, 'allDown']);
  const dead = s.of('campaign:dead');
  assert.deepEqual([dead.length, dead[0].why, s.survivor.lost, s.player.alive], [1, 'allDown', 'allDown', false]);
}))));

test('lost: on the screen that ends the run each companion is drawn as they are: who fell last lies, the dead are dark, who walked stands', () => noLead(() => noLifts(() => handsOff(() => {
  const s = street();
  const poses = () => s.squad().figures().map((f) => [f.id, f.pose, f.speed, f.lamp]);
  const chest = (i) => s.squad().look.lampPlace(i, { x: 0, y: 0, z: 0 }).y;
  // The player and two lie; 石头 falls in the horde's step, which comes after the squad's: told standing, and the try is over in the next.
  s.fell(s.player);
  for (const id of ['zhou', 'hui']) s.fell(s.mate(id));
  s.run(1);
  assert.equal(s.ended.length, 0);
  s.fell(s.mate('shitou'));
  assert.notEqual(s.fig('shitou').pose, 'down', 'not drawn anew yet');
  s.step();
  assert.deepEqual([s.ended.length, s.ended[0].lost], [1, 'allDown']);
  assert.deepEqual(poses(), [['zhou', 'down', 0, true], ['hui', 'down', 0, true], ['shitou', 'down', 0, true]]);
  for (let i = 0; i < 3; i++) assert.ok(chest(i) < 0.8, `${s.mates()[i].id} is drawn lying at once: the lamp is ${chest(i).toFixed(2)} m up`);
  // 阿慧 is dead, the other two run after a player who gives the run up.
  s.start();
  s.open();
  s.put(0.5, -30, NORTH);
  s.run(1);
  kill(s, 'hui');
  s.put(0.5, -30, NORTH);
  s.st.moveY = 1;
  s.run(2);
  assert.ok(s.squad().figures().some((f) => f.pose === 'walk' || f.pose === 'sprint'), 'on the move');
  s.campaign.fail();
  assert.deepEqual(poses(), [['zhou', 'stand', 0, true], ['hui', 'dead', 0, false], ['shitou', 'stand', 0, true]]);
  assert.ok(chest(0) > 1.1 && chest(1) < 0.8 && chest(2) > 1.1, [0, 1, 2].map((i) => chest(i).toFixed(2)).join(', '));
  for (const f of s.squad().figures()) assert.deepEqual([f.x, f.z], [s.mate(f.id).pos.x, s.mate(f.id).pos.z]);
}))));

test('lost: giving up is offered only with no box and nobody on their feet; the player\'s own bar, run out among the dead, ends the try as it does alone', () => noLead(() => noLifts(() => handsOff(() => {
  const s = street();
  kill(s, 'zhou');
  kill(s, 'hui');
  assert.deepEqual(s.mates().map((b) => b.alive), [false, false, true]);
  // 石头 is on their feet, far off (held there): on the ground the player is not offered giving up, and has no box to use.
  const shitou = s.mate('shitou');
  const hold = () => { shitou.pos.set(0.5, 0, -8); shitou.vel.set(0, 0, 0); };
  hold();
  s.fell(s.player);
  for (let i = 0; i < 90; i++) { hold(); s.step(); }
  assert.deepEqual([s.survivor.snapshot().reach.giveUp.offered, s.survivor.snapshot().reach.box], [false, null]);
  s.st.heal = true;
  for (let i = 0; i < 30; i++) { hold(); s.step(); }
  s.st.heal = false;
  s.step();
  // With a box in the bag it is the same, and the box is not theirs to use while somebody can come:
  // the touch page's MED button is not put up for it (a button that would do nothing).
  const buttons = [];
  s.ctx.input.holdButtons = (b) => { buttons.push(b); };
  const touch = s.campaign.part('touch');
  s.survivor.takeBox();
  hold();
  s.step();
  s.step();
  assert.deepEqual([s.survivor.boxes, s.survivor.boxWaits, touch.snapshot().heal, buttons.filter((b) => b && b.heal).length], [1, true, false, 0]);
  s.st.heal = true;
  for (let i = 0; i < (R.box.time + 0.5) * 60; i++) { hold(); s.step(); }
  s.st.heal = false;
  s.step();
  const refused = s.of('campaign:heal').filter((e) => e.phase === 'refused');
  assert.deepEqual(refused.map((e) => e.why), ['none', 'wait'], 'no box; then a box, and somebody on their feet who can lift');
  assert.deepEqual([s.player.downed, s.survivor.boxes, s.survivor.snapshot().reach.giveUp.offered], [true, 1, false]);
  s.st.use = true;
  for (let i = 0; i < 120; i++) { hold(); s.step(); }
  s.st.use = false;
  assert.equal(s.ended.length, 0, 'the use control held gives nothing up');
  // 石头 dies too: now it is offered, and the control held 1.5 s ends the try.
  kill(s, 'shitou');
  s.step();
  assert.equal(s.survivor.snapshot().reach.giveUp.offered, false, 'alone now, with a box: the box is the way up');
  s.step();
  assert.deepEqual([s.survivor.boxWaits, touch.snapshot().heal, buttons.at(-1).heal], [false, true, true], 'and the MED button is up for it');
  s.st.heal = true;
  s.run(R.box.time + 0.2);
  s.st.heal = false;
  assert.deepEqual([s.player.downed, s.survivor.boxes], [false, 0]);
  s.run(R.stand.grace + 0.2);
  s.fell(s.player);
  s.run(0.5);
  assert.equal(s.survivor.snapshot().reach.giveUp.offered, true);
  s.st.use = true;
  s.run(R.giveUpTime + 0.1);
  s.st.use = false;
  assert.deepEqual([s.ended.length, s.ended[0].failed, s.ended[0].lost], [1, true, 'giveup']);

  const t = street();
  for (const id of ['zhou', 'hui', 'shitou']) kill(t, id);
  t.fell(t.player);
  t.run(39.5);
  assert.equal(t.ended.length, 0);
  t.run(1);
  assert.deepEqual([t.ended.length, t.ended[0].failed, t.ended[0].lost, t.of('campaign:dead')[0].why], [1, true, 'bar', 'bar']);
}))));

test('dead: a companion whose bar ran out lies where they fell until the player passes the next checkpoint; there they stand again with 25 health; a new try starts everybody fresh', () => noLead(() => noLifts(() => {
  const s = street({ guns: true });
  const level = s.campaign.chapter.level;
  const market = level.checkpoints.find((cp) => cp.id === 'market');
  s.mate('shitou').damage(60, s.player.pos, 'acid');
  s.rec('shitou').boxes = 0;
  kill(s, 'hui');
  const hui = s.mate('hui');
  const lay = { x: hui.pos.x, z: hui.pos.z };
  // A stretch of road, well short of the checkpoint: she stays dead, where she fell.
  s.put(0.5, -70, NORTH);
  s.run(6);
  assert.deepEqual([hui.alive, hui.pos.x, hui.pos.z, s.facts('campaign:squad:back').length], [false, lay.x, lay.z, 0]);
  assert.deepEqual([s.snap('hui').dead, s.snap('hui').health], [true, 0]);
  // The market's north door is passed.
  s.put(market.x, market.z + 3, NORTH);
  s.run(0.5);
  s.put(market.spawn[2].x, market.spawn[2].z, NORTH);
  s.run(0.5);
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]).slice(-1), [['market', 'passed']]);
  assert.deepEqual(s.facts('campaign:squad:back').map((w) => w.e), [{ who: 'hui', health: 25, at: 'market' }]);
  assert.deepEqual([hui.alive, hui.downed, hui.health, s.snap('hui').dead, s.rec('hui').dead, s.rec('hui').down], [true, false, 25, false, false, false]);
  assert.ok(s.dist(hui, s.player) < 15, `she stands ${s.dist(hui, s.player).toFixed(1)} m from the player`);
  assert.equal(s.squad().tally().find((x) => x.id === 'hui').care.back, 1);
  s.run(3);
  assert.equal(s.fig('hui').lamp, true);
  assert.ok(s.dist(hui, s.player) < 4, 'and walks with the squad again');
  // A new try (the chapter entered again): everybody stands with full health, their own boxes and no fall behind them.
  s.start();
  s.step();
  assert.deepEqual(s.mates().map((b) => [b.alive, b.downed, b.health]), [[true, false, 100], [true, false, 100], [true, false, 100]]);
  assert.deepEqual(['zhou', 'hui', 'shitou'].map((id) => [s.snap(id).boxes, s.snap(id).downs, s.snap(id).dead]), [[0, 0, false], [1, 0, false], [2, 0, false]]);
  assert.deepEqual(s.squad().tally().map((x) => x.care.downs), [0, 0, 0]);
})));

// ---- doors (H-5) ----------------------------------------------------------------------------------------

/** The squad on the forecourt, 6 m short of the last room, the gate open behind it. */
function forecourt(options = {}) {
  const s = street(options);
  const c = s.campaign.chapter;
  const door = c.level.doors.shutterB;
  const hall = c.level.zones.find((z) => z.id === door.chain.zone);
  s.campaign.setDoor('gate', c.level.doors.gate.steps);
  s.put(0, hall.maxZ + 6, NORTH);
  s.run(2);
  const inside = (b) => !(b.pos.x < hall.minX + b.radius || b.pos.x > hall.maxX - b.radius || b.pos.z < hall.minZ + b.radius || b.pos.z > hall.maxZ - b.radius);
  const toChain = () => { s.walkTo(0, hall.maxZ - 2, { max: 6 }); s.walkTo(door.chain.stand.x, door.chain.stand.z, { max: 6 }); s.player.yaw = NORTH; };
  return { ...s, door, hall, inside, toChain };
}

test('doors: the last shutter does not wait for a companion who is down outside: nobody goes out for them, the chain is worked, their lamp stays dark and the result names who arrived', () => noLead(() => endsInTheHall(() => {
  const s = forecourt();
  const hui = s.mate('hui');
  hui.pos.set(3, 0, s.hall.maxZ + 9);
  s.step();
  s.fell(hui);
  // The player walks on at once (nobody has begun a lift), and stands at the chain.
  s.toChain();
  const t0 = s.campaign.snapshot().time;
  const took = s.until(() => s.campaign.snapshot().state !== 'playing', 14);
  assert.ok(took < R.chainTime + R.still.delay + 1.5, `the shutter was down ${took.toFixed(2)} s after the player stood at the chain`);
  assert.deepEqual([s.ended.length, s.ended[0].done, s.ended[0].failed], [1, true, false]);
  assert.deepEqual(s.ended[0].arrived, ['you', 'zhou', 'shitou']);
  assert.equal(JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign')).chapters.c1.lamps, 3);
  assert.deepEqual([hui.downed, s.inside(hui), s.inside(s.mate('zhou')), s.inside(s.mate('shitou'))], [true, false, true, true]);
  assert.equal(s.facts('campaign:squad:lift', (e) => e.whom === 'hui').length, 0, 'nobody went out to lift her');
  assert.ok(s.campaign.snapshot().time - t0 < 8);
  assert.equal(s.facts('campaign:squad:placed', (e) => e.why === 'door').length, 0);
})));

test('doors: a companion on their feet who does not come in is waited for 6 s and no longer: then they are put beside the player, and the shutter comes down behind four', () => noLead(() => endsInTheHall(() => {
  assert.equal(S.doorWait, 6);
  const s = forecourt();
  const zhou = s.mate('zhou');
  // 老周 is kept on the forecourt (something they cannot get past, say), in sight of the door, 9 m of path away.
  const spot = { x: 2.5, z: s.hall.maxZ + 5 };
  let keep = true;
  const hold = () => { if (keep && s.facts('campaign:squad:placed', (e) => e.why === 'door').length === 0) { zhou.pos.set(spot.x, 0, spot.z); zhou.vel.set(0, 0, 0); } };
  s.walkTo(0, s.hall.maxZ - 2, { max: 6, each: hold });
  s.walkTo(s.door.chain.stand.x, s.door.chain.stand.z, { max: 6, each: hold });
  s.player.yaw = NORTH;
  const t0 = s.campaign.snapshot().time;
  for (let i = 0; i < 5 * 60; i++) { hold(); s.step(); }
  assert.deepEqual([s.campaign.snapshot().state, s.facts('campaign:squad:placed', (e) => e.why === 'door').length, s.inside(zhou)], ['playing', 0, false], 'for 5 s the door waits');
  const use = s.campaign.snapshot().use;
  assert.equal(use.refused || use.blocked ? true : use.progress === 0, true, 'and the chain is not worked meanwhile');
  let took = Infinity;
  for (let i = 0; i < 4 * 60; i++) { hold(); s.step(); if (s.inside(zhou)) { took = s.campaign.snapshot().time - t0; break; } }
  const placed = s.facts('campaign:squad:placed', (e) => e.why === 'door');
  assert.deepEqual(placed.map((w) => [w.e.who, w.e.why]), [['zhou', 'door']]);
  assert.ok(took > 5 && took <= S.doorWait + 1.5, `put inside ${took.toFixed(2)} s after the player stood at the chain`);
  assert.ok(s.dist(zhou, s.player) < 5 && s.dist(zhou, s.player) >= S.clear - 0.3, `by the player: ${s.dist(zhou, s.player).toFixed(2)} m`);
  assert.equal(s.squad().tally().find((t) => t.id === 'zhou').brought, 1);
  s.until(() => s.campaign.snapshot().state !== 'playing', 8);
  assert.deepEqual([s.ended.length, s.ended[0].done, s.ended[0].arrived], [1, true, ['you', 'zhou', 'hui', 'shitou']]);
  assert.equal(JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign')).chapters.c1.lamps, 4);
})));

test('doors: the gate\'s hold does not wait for a companion who is down on the near side, and waits 6 s at most for one on their feet there', () => noLead(() => noLifts(() => {
  const s = street({ guns: true });
  const c = s.campaign.chapter;
  const gate = c.level.doors.gate;
  const box = c.level.events.find((e) => e.kind === 'gate');
  const part = s.campaign.part('gate');
  s.ctx.debug.god = true;
  s.put(box.x, box.z + 1, NORTH);
  s.run(1);
  s.st.use = true;
  for (let i = 0; i < 600 && part.clock.state === 'idle'; i++) s.step();
  s.st.use = false;
  for (let i = 0; i < 60 * 60 && gate.step < CONFIG.campaign.events.gate.passFrom; i++) s.step();
  assert.equal(s.campaign.snapshot().gate.hold, true);
  // 阿慧 goes down south of the leaves; 老周 is kept south of them, on their feet.
  const [zhou, hui] = s.mates();
  s.ctx.debug.god = false;
  hui.pos.set(1.5, 0, gate.r[3] + 14);
  s.step();
  s.fell(hui);
  const spot = { x: -1.5, z: gate.r[3] + 5 };
  const hold = () => { if (s.facts('campaign:squad:placed', (e) => e.why === 'door').length === 0) { zhou.pos.set(spot.x, 0, spot.z); zhou.vel.set(0, 0, 0); } };
  s.walkTo(0, gate.r[3] + 2, { max: 8, each: hold });
  s.walkTo(0, gate.r[1] - 3, { max: 6, each: hold });
  const t0 = s.campaign.snapshot().time;
  for (let i = 0; i < 5 * 60; i++) { hold(); s.step(); }
  assert.deepEqual([s.campaign.snapshot().gate.hold, s.facts('campaign:squad:placed', (e) => e.why === 'door').length], [true, 0], 'for 5 s the hold waits for the one on their feet');
  let took = Infinity;
  for (let i = 0; i < 4 * 60; i++) { hold(); s.step(); if (!s.campaign.snapshot().gate.hold) { took = s.campaign.snapshot().time - t0; break; } }
  assert.ok(took > 5 && took <= S.doorWait + 1.5, `the hold ended ${took.toFixed(2)} s after the player was through`);
  assert.deepEqual(s.facts('campaign:squad:placed', (e) => e.why === 'door').map((w) => w.e.who), ['zhou']);
  assert.ok(zhou.pos.z < gate.r[1] - zhou.radius, 'put through, beside the player');
  assert.deepEqual([hui.downed, hui.pos.z > gate.r[3]], [true, true], 'the one on the ground is left south of the gate');
  const stored = JSON.parse(globalThis.window.localStorage.getItem('zombie-night:campaign'));
  assert.equal(stored.checkpoint.id, 'beyond', 'and the place beyond the gate is kept');
})));

// ---- blasts (H-2) -----------------------------------------------------------------------------------------

test('blasts: an infected\'s burst harms every companion it reaches, by the distance and by half; not behind a wall; a survivor\'s grenade or drum harms none', () => noLead(() => noLifts(() => {
  const s = street();
  const [zhou, hui, shitou] = s.mates();
  const most = CONFIG.zombies.exploder.explode.playerDamage;
  const radius = CONFIG.zombies.exploder.explode.radius;
  const eye = P.eyeHeight;
  zhou.pos.set(0.5, 0, -24); hui.pos.set(-2.5, 0, -24); shitou.pos.set(0.5, 0, -8);
  for (const b of s.mates()) b.vel.set(0, 0, 0);
  const at = { x: 0.5 + 1.5, y: eye * 0.5, z: -24 };
  const before = s.mates().map((b) => b.health);
  s.events.emit('explosion', { position: at, radius, source: 'exploder' });
  const f = (b) => explosionFalloff(Math.hypot(b.pos.x - at.x, b.pos.z - at.z), radius);
  assert.ok(f(zhou) > f(hui) && f(hui) > 0 && f(shitou) === 0, `falloff ${f(zhou).toFixed(2)}, ${f(hui).toFixed(2)}, ${f(shitou)}`);
  assert.ok(near(before[0] - zhou.health, most * f(zhou) * R.teammateDamageMul, 1e-6), `zhou lost ${before[0] - zhou.health}`);
  assert.ok(near(before[1] - hui.health, most * f(hui) * R.teammateDamageMul, 1e-6), `hui lost ${before[1] - hui.health}`);
  assert.equal(shitou.health, before[2], 'out of its reach');
  // The same blast from a survivor's grenade, shell or drum: nobody is harmed.
  s.run(0.5);
  const then = s.mates().map((b) => b.health);
  for (const source of ['grenade', 'launcher', 'barrel', undefined]) s.events.emit('explosion', { position: at, radius, source });
  assert.deepEqual(s.mates().map((b) => b.health), then);
  // Sheltered as the player is (the released blast's own cover): with every line from the blast
  // cut by something that stops a bullet, nobody is harmed. (The stage's world has no solids of
  // its own to cut a line; a stand-in answers for a wall.)
  const raycast = s.ctx.world.raycast;
  s.ctx.world.raycast = (from, dir) => (dir.y > 0.99 ? null : { dist: 0.5 });
  try { s.events.emit('explosion', { position: at, radius, source: 'exploder' }); } finally { s.ctx.world.raycast = raycast; }
  assert.deepEqual(s.mates().map((b) => b.health), then, 'a wall stands between');
  // On the ground a blast costs bar and no health; the dead are not asked.
  s.fell(hui);
  s.step();
  const bar = s.rec('hui').bar;
  s.events.emit('explosion', { position: { x: hui.pos.x + 1, y: eye * 0.5, z: hui.pos.z }, radius, source: 'exploder' });
  assert.ok(near(s.rec('hui').bar, bar - R.downHitCost, 1e-9) && hui.health === 1);
})));

// ---- the bots ---------------------------------------------------------------------------------------------

/** A bot plays the player for some seconds. */
const play = (s, kind, seconds, each) => {
  s.campaign.botKind = kind;
  for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { s.campaign.bot(STEP); s.step(); if (each) each(); }
};

test('bots: the shooter and the thumbs go to a companion on the ground within 15 m of path and stand by them until they are up, with nothing awake within 6 m; the idle bot does not', () => noLead(() => noLifts(() => {
  assert.deepEqual(HABITS.find((h) => h.make === createLie).bots, ['shooter', 'idle', 'thumbs']);
  assert.deepEqual(HABITS.find((h) => h.make === createLift).bots, ['shooter', 'thumbs']);
  // (The thumbs walk by the touch part's sticks, which this stage does not have: their habit is
  // the same one, by the list above, and is seen in the browser's runs.)
  for (const kind of ['shooter']) {
    const s = street({ guns: true });
    const hui = s.mate('hui');
    hui.pos.set(0.5, 0, -20);          // 10 m behind the player
    s.step();
    s.fell(hui);
    play(s, kind, 12, () => { if (hui.downed) hui.vel.set(0, 0, 0); });
    assert.equal(hui.downed, false, `${kind}: lifted`);
    assert.deepEqual(s.facts('campaign:squad:lift', (e) => e.phase === 'done').map((w) => [w.e.by, w.e.whom]), [['you', 'hui']], kind);
    // With an awake infected 5 m from the bot it does not kneel down: they stay on the ground.
    s.run(R.stand.grace + 0.2);
    s.fell(hui);
    s.step();
    const z = s.spawn('walker', s.player.pos.x + 5, s.player.pos.z);
    void z;
    let nearest = Infinity;
    play(s, kind, 4, () => { nearest = Math.min(nearest, 5); });
    assert.equal(s.facts('campaign:squad:lift', (e) => e.by === 'you' && e.phase === 'done').length, 1, `${kind}: not with an infected beside it`);
  }
  // 20 m behind: too far to go back for.
  const far = street();
  const zhou = far.mate('zhou');
  zhou.pos.set(0.5, 0, -8);
  far.step();
  far.fell(zhou);
  const from = far.player.pos.z;
  play(far, 'shooter', 6, () => { zhou.pos.set(0.5, 0, -8); });
  assert.deepEqual([zhou.downed, far.player.pos.z < from - 5], [true, true], 'the shooter walked on');
  // The idle bot goes for nothing.
  const idle = street();
  const hui = idle.mate('hui');
  hui.pos.set(0.5, 0, -24);
  idle.step();
  idle.fell(hui);
  play(idle, 'idle', 8, () => { if (hui.downed) { hui.pos.set(0.5, 0, -24); } });
  assert.deepEqual([hui.downed, idle.facts('campaign:squad:lift').length], [true, 0]);
})));

test('bots: on the ground with a companion on their feet every bot lies where it fell and keeps its box; a companion lifts it', () => noLead(() => {
  for (const kind of ['shooter', 'thumbs', 'idle']) {
    const s = street();
    for (const b of s.mates()) b.pos.z += 8;      // the squad is 8 m and more behind
    s.step();
    s.survivor.takeBox();
    s.fell(s.player);
    const lay = { x: s.player.pos.x, z: s.player.pos.z };
    let moved = 0;
    let boxes = null;
    play(s, kind, 8, () => {
      if (s.player.downed) moved = Math.max(moved, Math.hypot(s.player.pos.x - lay.x, s.player.pos.z - lay.z));
      else if (boxes === null) boxes = s.survivor.boxes;
    });
    assert.ok(moved < 0.3, `${kind}: it crawled ${moved.toFixed(2)} m`);
    assert.deepEqual([s.player.downed, boxes, s.of('campaign:stand').map((e) => e.by)], [false, 1, ['lift']], `${kind}: up by a companion's hand, the box still in the bag`);
    assert.equal(s.of('campaign:heal').filter((e) => e.phase === 'refused').length, 0, `${kind}: it did not hold the heal control on the ground`);
  }
}));

test('bots: the habit of lifting asks for nothing awake within 6 m of the bot, whatever else the bot is doing', () => noLead(() => noLifts(() => {
  const s = street();
  const hui = s.mate('hui');
  hui.pos.set(0.5, 0, -24);
  s.step();
  s.fell(hui);
  const went = [];
  const me = { awake: [], goTo: (x, z) => went.push([x, z]), stop: () => went.push('stop') };
  const habit = createLift(s.ctx, me);
  assert.equal(habit.name, 'lift');
  assert.equal(habit.step(STEP), true, 'nothing awake: it goes');
  assert.ok(went.length === 1 && went[0][0] === hui.pos.x && went[0][1] === hui.pos.z);
  me.awake = [{ d: 5.9 }];
  assert.equal(habit.step(STEP), false, 'an awake infected at 5.9 m');
  me.awake = [{ d: 6 }, { d: 9 }];
  assert.equal(habit.step(STEP), true, 'at 6 m it goes');
  assert.equal(went.length, 2);
})));

test('doors: with the player inside the last room nobody goes out again for a box that lies outside it; with the player outside, it is fetched', () => noLead(() => handsOff(() => {
  const s = forecourt();
  const items = s.campaign.part('items');
  // The player stands a few steps inside the doorway: everybody comes in.
  s.walkTo(0, s.hall.maxZ - 1.5, { max: 6 });
  s.player.yaw = NORTH;
  s.run(3);
  assert.deepEqual(s.mates().map(s.inside), [true, true, true]);
  // A box is laid in the doorway's line, 1 m outside: in sight, and within 6 m of where they stand.
  const box = { id: 'box:test', kind: 'box', x: 0, z: s.hall.maxZ + 1, spot: 99, zone: 'forecourt', here: true, full: false };
  items.lying.push(box);
  const goals = s.squad().goals().filter((g) => g.id !== 'shitou');
  assert.ok(goals.some((g) => Math.hypot(g.x - box.x, g.z - box.z) < S.fetchWithin), 'somebody\'s place is within 6 m of it');
  s.run(5);
  assert.deepEqual([items.lying.includes(box), s.facts('campaign:squad:take').length, s.mates().map(s.inside)], [true, 0, [true, true, true]]);
  // The player (who carries a box already, and so walks past this one) goes out again: now it is somebody's to take.
  s.survivor.takeBox();
  s.walkTo(0, s.hall.maxZ + 4, { max: 8 });
  s.until(() => s.facts('campaign:squad:take').length > 0, 8);
  assert.deepEqual([items.lying.includes(box), s.facts('campaign:squad:take').map((w) => w.e.spot)], [false, [99]]);
})));

test('words: the prompt on a companion and the reason a box waits are in both languages, for the keys and for the thumbs', async () => {
  const { STRINGS } = await import('../src/lang/campaign.js');
  for (const lang of ['zh', 'en']) {
    for (const key of ['campaign.squad.use.lift', 'campaign.squad.use.give', 'campaign.squad.touch.lift', 'campaign.squad.touch.give', 'campaign.mate.giveHow', 'campaign.mate.touchGiveHow', 'campaign.med.wait']) {
      assert.ok(typeof STRINGS[lang][key] === 'string' && STRINGS[lang][key].length > 0, `${lang}: ${key}`);
    }
  }
  assert.ok(STRINGS.en['campaign.mate.giveHow'].includes('F') && STRINGS.zh['campaign.mate.giveHow'].includes('F'));
  assert.ok(STRINGS.en['campaign.mate.touchGiveHow'].toLowerCase().includes(STRINGS.en['campaign.touch.med'].toLowerCase()) && STRINGS.zh['campaign.mate.touchGiveHow'].includes(STRINGS.zh['campaign.touch.med']));
});

// ---- one alone; the numbers a tool reads ----------------------------------------------------------------------

test('alone: a run of one knows nothing of all this: no companion\'s record, no fact of the squad\'s, and the facts of a fall, a box and a death carry what they always carried', () => alone(() => {
  const s = street();
  assert.deepEqual([s.ctx.survivors.length, s.survivor.records.length, s.campaign.snapshot().squad.length, s.squad().life.records().length], [1, 1, 1, 0]);
  s.survivor.takeBox();
  s.fell(s.player);
  s.run(1);
  assert.equal(s.survivor.snapshot().reach.giveUp.offered, false);
  s.st.heal = true;
  s.run(R.box.time + 0.2);
  s.st.heal = false;
  assert.equal(s.player.downed, false);
  s.run(R.stand.grace + 0.2);
  s.fell(s.player);
  s.run(41);
  assert.deepEqual([s.ended.length, s.ended[0].failed], [1, true]);
  assert.deepEqual(['lost', 'arrived'].map((k) => k in s.ended[0]), [false, false]);
  const names = [...new Set(s.facts('campaign:dead').concat(s.facts('campaign:heal'), s.facts('campaign:down'), s.facts('campaign:stand')).map((w) => w.name))].sort();
  assert.deepEqual(names, ['campaign:dead', 'campaign:down', 'campaign:heal', 'campaign:stand']);
  assert.deepEqual(Object.keys(s.of('campaign:dead')[0]), ['time', 'downs', 'zone', 'metres', 'state']);
  for (const e of s.of('campaign:heal')) assert.equal('whom' in e, false);
  assert.deepEqual(s.of('campaign:heal').map((e) => e.phase), ['start', 'done']);
  assert.equal(s.heard.filter((h) => String(h.name || h[0]).startsWith('campaign:squad:')).length, 0);
  for (const e of s.of('campaign:use')) assert.equal('who' in e, false);
}));

test('harness: the band\'s table reads the survivors\' rows: sums a companion, who lifted the player, the seconds on the ground before a lift began (median 6 s, p90 12 s at most) and until they stood, and why a try was lost', () => {
  assert.deepEqual(LIMITS.rescue, { median: 6, p90: 12, minDowns: 15 });
  const mate = (over) => ({ downs: 0, deaths: 0, liftsGiven: 0, liftsTaken: 0, boxesGiven: 0, boxesUsed: 0, boxesTaken: 0, boxesGot: 0, back: 0, secondsDown: 0, harm: 0, blows: 0, broken: 0, ...over });
  const row = (human, lost, mates) => ({ care: { mates: { zhou: mate(mates), hui: mate({}), shitou: mate({}) }, human: { downs: 0, downsWith: 0, lifted: {}, waits: [], unlifted: 0, lifts: 0, gave: 0, boxesGot: 0, ...human }, lost, brought: 1 } });
  const rows = [
    row({ downs: 2, downsWith: 2, lifted: { hui: 1, zhou: 1 }, waits: [1, 3], stood: [4, 9.5], begun: 4, broken: 2 }, [], { downs: 1, deaths: 1, secondsDown: 40 }),
    row({ downs: 1, downsWith: 1, lifted: { hui: 1 }, waits: [5], stood: [8], begun: 1, unlifted: 1 }, ['allDown', 'bar'], { downs: 2, liftsGiven: 1 }),
    { care: null },
    row({ waits: [2, 4, 6, 7, 8, 9, 13] }, ['allDown'], {}),
  ];
  const c = careAmong(rows);
  assert.deepEqual([c.runs, c.brought, c.lost], [3, 3, { allDown: 2, bar: 1 }]);
  assert.deepEqual([c.mates.zhou.downs, c.mates.zhou.deaths, c.mates.zhou.secondsDown, c.mates.zhou.liftsGiven, c.mates.hui.downs], [3, 1, 40, 1, 0]);
  assert.deepEqual([c.human.downs, c.human.downsWith, c.human.lifted, c.human.unlifted], [3, 3, { hui: 2, zhou: 1 }, 1]);
  // Ten waits: 1 2 3 4 5 6 7 8 9 13. The median is 5.5 s, the ninth of ten is 9 s, the worst 13 s.
  // With ten such downs the row is not judged (it needs 15): the seconds are told, and ok is neither yes nor no.
  assert.deepEqual(c.rescue, { n: 10, median: 5.5, p90: 9, worst: 13, judged: false, ok: null });
  const fifteen = (waits) => careAmong([row({ waits }, [], {})]).rescue;
  assert.deepEqual(fifteen([1, 2, 3, 4, 5, 5, 5, 6, 6, 6, 7, 8, 9, 12, 13]), { n: 15, median: 6, p90: 12, worst: 13, judged: true, ok: true });
  assert.deepEqual([fifteen(new Array(14).fill(1)).judged, fifteen(new Array(14).fill(1)).ok], [false, null], '14 downs: not judged, however quick');
  assert.deepEqual([fifteen(new Array(15).fill(7)).judged, fifteen(new Array(15).fill(7)).ok], [true, false], 'a median over 6 s');
  assert.equal(fifteen([...new Array(13).fill(1), 13, 13]).ok, false, 'a p90 over 12 s');
  assert.equal(fifteen([...new Array(14).fill(1), 13]).ok, true, 'one in fifteen over 12 s is not the 90th percentile');
  assert.equal(careAmong([{ care: null }]).rescue, null);
  // To standing: 4, 8 and 9.5 s after going down, of 3 downs with a companion on their feet; 5 lifts of the player begun, 2 broken.
  assert.deepEqual(c.standing, { n: 3, median: 8, p90: 9.5, worst: 9.5 });
  assert.deepEqual([c.human.begun, c.human.broken], [5, 2]);
  // A run file made before the harness kept them: nothing to tell, and nothing counted.
  const old = careAmong([row({ downs: 1, downsWith: 1, waits: [1] }, [], {})]);
  assert.deepEqual([old.standing, old.human.begun, old.human.broken], [null, 0, 0]);
});
