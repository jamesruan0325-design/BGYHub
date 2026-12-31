// The first-time lines of a run with companions (src/campaign/coach.js; owner's decision I-5): a
// companion on the ground within a walk (`lift`), the player's own first fall beside companions
// (`down`, the one line that is read on the ground), a companion's death (`rejoin`, with the
// name), each at its occasion and once for a save; and the save, whose list takes the new ids
// with its version unchanged and reads what the previews wrote as before.
// The stage is tools/lib/squad-stage.js: the real campaign, the real horde, the player's real body.
// The seven lines of a run of one are in test/campaign-coach.test.js; the words of every line and
// which of them a page shows are in test/hud-squad.test.js.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, alone, noLead, STEP, NORTH } from '../tools/lib/squad-stage.js';

const {
  COACH_LINES, FILM_COACH, SQUAD_LINES, GROUND_LINES, mateToLift, downWithHelp, mateToRejoin, createCoachTurns,
} = await import('../src/campaign/coach.js');
const { SAVE_VERSION } = await import('../src/campaign/save.js');

const C = CONFIG.campaign.coach;
const S = CONFIG.campaign.squad;
const R = CONFIG.campaign.rules;
const KEY = 'zombie-night:campaign';
const SEVEN = COACH_LINES.filter((id) => !SQUAD_LINES.includes(id) && !FILM_COACH.includes(id) && id !== 'bus');     // (the bus's line came with the yard, after them)
const STILL = { hpMul: 50, speedMul: 0.001 };     // an infected that stays where it is put and outlasts a scene

/** Storage that keeps what it is given, as a page's does, and can be read by the test. */
function storageStandIn(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: (k) => { data.delete(k); } };
}
const stored = (storage) => (storage.data.has(KEY) ? JSON.parse(storage.data.get(KEY)) : null);
/** A storage whose save was taught every line but `open`: a scene of those is not told the others on its way. */
const taughtBut = (...open) => storageStandIn({ [KEY]: JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => !open.includes(id)) }) });

/**
 * The squad on the street, the player at (0.5, -30) looking up the road, nobody else about, and
 * the player open to harm as in play. `storage`: the page's storage (the stage makes a fresh one
 * otherwise). `screen.busy`: the screen is telling something else (src/hud.js telling()).
 */
function street(options = {}) {
  const s = stage({ horde: false, ...options });
  const storage = options.storage || storageStandIn();
  globalThis.window.localStorage = storage;
  const screen = { busy: false };
  s.ctx.hud = { telling: () => screen.busy };
  const begin = () => {
    s.start();
    s.open();
    s.put(0.5, -30, NORTH);
    s.run(2);
    s.ctx.debug.god = false;
  };
  begin();
  const survivor = s.campaign.part('survivor');
  const rec = (id) => survivor.records.find((r) => r.id === id);
  const fell = (body) => body.damage(5000, body.pos, 'acid');
  /** A companion dies: on the ground, and the bar run out. */
  const kill = (id) => { const b = s.mate(id); if (!b.downed) fell(b); s.step(); rec(id).bar = 0.001; s.step(); };
  const spawn = (type, x, z, mods = STILL) => s.spawnOne(type, x, z, mods, { rise: false });
  const told = () => s.of('campaign:coach').map((e) => e.id);
  const coach = () => s.campaign.snapshot().coach;
  const until = (check, max = 20) => { for (let i = 0; i < max * 60; i++) { if (check()) return i * STEP; s.step(); } return Infinity; };
  return { ...s, storage, screen, begin, survivor, rec, fell, kill, spawn, told, coach, until };
}
/** Nobody lifts a companion: who lies on the ground stays there. */
const noLifts = (scene) => withSquad({ liftFriendDelay: 1e9 }, scene);
/** The player's standing still works nothing (the ring by standing never begins). */
function handsOff(scene) {
  const was = R.still.delay;
  R.still.delay = 1e9;
  try { return scene(); } finally { R.still.delay = was; }
}
const quietly = (scene) => noLead(() => noLifts(() => handsOff(scene)));

// ---- the rule of each occasion ---------------------------------------------------------------------------

const body = (id, more = {}) => ({ id, alive: true, downed: false, pos: { x: 0, z: 0 }, ...more });
const straight = (px, pz) => (x, z) => Math.hypot(x - px, z - pz);

test('the lines: those of a run with companions, the special infected after the four of the squad, before the seven and the bus\'s, those of a chapter with a film last; one of them is read on the ground', () => {
  assert.deepEqual(SQUAD_LINES, ['lift', 'down', 'rejoin', 'board', 'mole', 'gong', 'lamps']);
  assert.deepEqual(GROUND_LINES, ['down']);
  assert.deepEqual(COACH_LINES, ['lift', 'down', 'rejoin', 'board', 'mole', 'gong', 'lamps', 'take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker', 'bus', ...FILM_COACH]);
  assert.deepEqual(FILM_COACH, ['gen', 'reel', 'backs', 'tell', 'film']);
  assert.deepEqual(SEVEN, ['take', 'box', 'cap', 'sleeper', 'saved', 'gate', 'speaker']);
  for (const id of COACH_LINES) assert.ok(id.length <= 40, `${id}: the save keeps ids of 40 characters at the most`);
});

test('lift, the rule: a companion who fell lies on the ground within the walk, and the player is on their feet', () => {
  const fellAll = () => true;
  const squad = [body('you'), body('zhou'), body('hui', { downed: true, pos: { x: 0, z: -10 } }), body('shitou')];
  assert.equal(mateToLift(squad, fellAll, 26, straight(0, 0)), 'hui');
  assert.equal(mateToLift(squad, fellAll, 9.9, straight(0, 0)), '', 'farther than the walk');
  assert.equal(mateToLift(squad, fellAll, 10, straight(0, 0)), 'hui', 'at the walk\'s end');
  assert.equal(mateToLift(squad, (id) => id !== 'hui', 26, straight(0, 0)), '', 'no fact named them');
  assert.equal(mateToLift([body('you', { downed: true }), ...squad.slice(1)], fellAll, 26, straight(0, 0)), '', 'the player is on the ground themselves');
  assert.equal(mateToLift([body('you', { alive: false }), ...squad.slice(1)], fellAll, 26, straight(0, 0)), '', 'or dead');
  assert.equal(mateToLift([body('you'), body('zhou'), body('hui', { downed: true, alive: false, pos: { x: 0, z: -10 } })], fellAll, 26, straight(0, 0)), '', 'the dead are not lifted');
  assert.equal(mateToLift([body('you'), body('zhou'), body('hui')], fellAll, 26, straight(0, 0)), '', 'nobody lies');
  // Two on the ground: the nearer by the way.
  const two = [body('you'), body('zhou', { downed: true, pos: { x: 0, z: -20 } }), body('hui', { downed: true, pos: { x: 0, z: -10 } }), body('shitou')];
  assert.equal(mateToLift(two, fellAll, 26, straight(0, 0)), 'hui');
  // The way is the path's, not the crow's: 10 m off behind a wall that takes 40 m to walk round is not within a walk.
  assert.equal(mateToLift(squad, fellAll, 26, () => 40), '');
  assert.equal(mateToLift(squad, fellAll, 26, () => Infinity), '', 'no way at all');
  assert.equal(mateToLift(squad, fellAll, 26, () => null), '');
  const asked = [];
  mateToLift(squad, fellAll, 26, (x, z) => { asked.push([x, z]); return 1; });
  assert.deepEqual(asked, [[0, -10]], 'the way is asked to where the one on the ground lies, and of nobody else');
});

test('lift, the number: as far as the squad itself goes back for one of its own', () => {
  const source = fs.readFileSync(new URL('../src/campaign/squadlife.js', import.meta.url), 'utf8');
  const short = /const LEFT_BEHIND = (\d+);/.exec(source);
  assert.ok(short, 'src/campaign/squadlife.js says how far short of the placing it leaves one behind');
  assert.equal(C.lift, S.placeBeyond - Number(short[1]));
  assert.equal(C.lift, 26);
});

test('down, the rule: the player lies on the ground, alive, and a companion is on their feet', () => {
  assert.equal(downWithHelp([body('you', { downed: true }), body('zhou'), body('hui'), body('shitou')]), true);
  assert.equal(downWithHelp([body('you'), body('zhou'), body('hui'), body('shitou')]), false, 'on their feet');
  assert.equal(downWithHelp([body('you', { downed: true, alive: false }), body('zhou')]), false, 'dead');
  assert.equal(downWithHelp([body('you', { downed: true }), body('zhou', { downed: true }), body('hui', { alive: false }), body('shitou', { downed: true })]), false, 'nobody can come: nothing is promised');
  assert.equal(downWithHelp([body('you', { downed: true }), body('zhou', { downed: true }), body('hui', { alive: false }), body('shitou')]), true, 'one is enough');
  assert.equal(downWithHelp([body('you', { downed: true })]), false, 'a run of one');
});

test('rejoin, the rule: a companion who died is dead still, and a checkpoint lies ahead', () => {
  const diedAll = () => true;
  const squad = [body('you'), body('zhou'), body('hui', { alive: false }), body('shitou', { alive: false })];
  assert.equal(mateToRejoin(squad, diedAll, 2), 'hui', 'the first of them, in the order of the plates');
  assert.equal(mateToRejoin(squad, (id) => id === 'shitou', 1), 'shitou');
  assert.equal(mateToRejoin(squad, diedAll, 0), '', 'after the last checkpoint nobody comes back: nothing is promised');
  assert.equal(mateToRejoin(squad, () => false, 2), '', 'no fact named them');
  assert.equal(mateToRejoin([body('you'), body('zhou'), body('hui'), body('shitou')], diedAll, 2), '', 'back already');
  assert.equal(mateToRejoin([body('you', { alive: false }), body('zhou')], diedAll, 2), '', 'the player is nobody\'s companion');
});

// ---- whose turn it is ------------------------------------------------------------------------------------

test('turns: a line that is read on the ground comes up there and nowhere else; the others on the player\'s feet only', () => {
  const list = [];
  const turns = createCoachTurns(C, (id) => list.includes(id), (id) => list.push(id));
  const run = (seconds, there, free, covered = false) => {
    const up = [];
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { const id = turns.step(STEP, there, free, () => true, covered); if (id) up.push(id); }
    return up;
  };
  const onGround = (id) => GROUND_LINES.includes(id);
  const onFeet = (id) => !GROUND_LINES.includes(id);
  // On the ground: the fall's line, not the others that wait.
  assert.deepEqual(run(STEP, { down: true, cap: true, lift: 'hui' }, onGround), ['down']);
  assert.deepEqual(turns.waiting, ['lift', 'cap']);
  // Its seconds run there (nothing covers it), and the next comes after the gap, on the player's feet.
  assert.deepEqual(run(C.show + C.gap - 0.2, {}, onGround), []);
  assert.deepEqual(run(1, {}, onGround), [], 'still on the ground: the others wait');
  assert.deepEqual(run(STEP, {}, onFeet), ['lift'], 'standing: the first of them, in the list\'s order');
  // On their feet, the fall's line does not come.
  const b = createCoachTurns(C, () => false, () => {});
  assert.equal(b.step(STEP, { down: true }, onFeet, () => true, false), null);
  assert.deepEqual(b.waiting, ['down']);
  // A plain yes or no still speaks for every line (the rule of a run of one).
  const c = createCoachTurns(C, () => false, () => {});
  assert.equal(c.step(STEP, { cap: true }, false, () => true, false), null);
  assert.equal(c.step(STEP, {}, true, () => true, false), 'cap');
});

test('turns: a line whose moment is over goes, once it has been up 2 s; the next comes after the gap; one with no such moment stays its 6 s', () => {
  assert.equal(C.least, 2);
  const turns = createCoachTurns(C, () => false, () => {});
  let over = false;
  const asked = [];
  const run = (seconds, there = {}, covered = false) => {
    const up = [];
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      const id = turns.step(STEP, there, true, () => true, covered, (line) => { asked.push(line); return over; });
      if (id) up.push(id);
    }
    return up;
  };
  assert.deepEqual(run(STEP, { lift: 'hui' }), ['lift']);
  over = true;
  run(C.least - 0.1);
  assert.equal(turns.up, 'lift', 'not yet read');
  run(0.2, { box: true });
  assert.equal(turns.up, null);
  assert.ok(asked.length > 0 && asked.every((line) => line === 'lift'), 'the line that is up is asked of, and no other');
  assert.deepEqual(run(C.gap - 0.3), []);
  assert.deepEqual(run(0.6), ['box']);
  // Not over: its whole time. Over later than the 2 s: it goes in that step.
  over = false;
  run(C.show - 0.6);
  assert.equal(turns.up, 'box');
  turns.reset();
  assert.deepEqual(run(STEP, { down: true }), ['down']);
  run(3.5);
  over = true;
  run(STEP);
  assert.equal(turns.up, null);
  // Covered seconds are not read: under a toast the 2 s do not run.
  turns.reset();
  assert.deepEqual(run(STEP, { rejoin: 'hui' }), ['rejoin']);
  run(5, {}, true);
  assert.equal(turns.up, 'rejoin');
});

// ---- in a run of four ------------------------------------------------------------------------------------

test('lift: a companion goes down within a walk of a player on their feet: the line comes up, stays 6 s, and is said once for the save', () => quietly(() => {
  const storage = taughtBut('lift');
  const s = street({ storage });
  assert.deepEqual([s.told(), s.coach().line], [[], null], 'nobody has fallen');
  s.fell(s.mate('hui'));
  s.run(0.1);
  assert.deepEqual(s.told(), ['lift']);
  assert.deepEqual(s.of('campaign:coach'), [{ id: 'lift', args: {} }]);
  const up = s.coach();
  assert.deepEqual([up.line, up.args, up.lane], ['lift', {}, false], 'it stands where the other lines stand');
  assert.ok(up.left > C.show - 0.3);
  // The save's list takes the new id, and its version is the one it had.
  assert.deepEqual([stored(storage).v, SAVE_VERSION], [1, 1]);
  assert.ok(stored(storage).taught.includes('lift'));
  s.run(C.show + 0.1);
  assert.equal(s.coach().line, null);
  // Another goes down: nothing more is said. Nor in a new try on the same save, nor on a new page with the same storage.
  s.run(C.gap + 1);
  s.fell(s.mate('zhou'));
  s.run(3);
  assert.deepEqual(s.told(), ['lift']);
  s.begin();
  s.fell(s.mate('shitou'));
  s.run(3);
  assert.deepEqual(s.told(), ['lift'], 'a new try');
  const t = street({ storage });
  assert.ok(t.coach().taught.includes('lift'));
  t.fell(t.mate('hui'));
  t.run(3);
  assert.deepEqual(t.told(), [], 'a new page');
}));

test('lift: not of one the squad has left more than 26 m of path behind; nor in a fight at arm\'s length, nor while the screen tells something else: then it waits', () => quietly(() => {
  const s = street({ storage: taughtBut('lift') });
  const zhou = s.mate('zhou');
  s.fell(zhou);
  // The player is far up the road before a step is made: the line has no occasion.
  s.put(0.5, -62, NORTH);
  s.run(1);
  assert.ok(s.ctx.nav.distanceTo(zhou.pos.x, zhou.pos.z) > C.lift, `${s.ctx.nav.distanceTo(zhou.pos.x, zhou.pos.z).toFixed(1)} m of path`);
  assert.deepEqual([s.told(), s.coach().waiting], [[], []]);
  // Back within the walk, with an infected awake at arm's length: it waits.
  s.put(zhou.pos.x + 6, zhou.pos.z, NORTH);
  const z = s.spawn('walker', s.player.pos.x + 2, s.player.pos.z);
  assert.ok(z && !z.dormant);
  s.ctx.debug.god = true;
  s.run(0.5);
  assert.deepEqual([s.told(), s.coach().waiting], [[], ['lift']]);
  s.ctx.zombies.remove(z);
  // The fight is over, and a toast is up: it waits on.
  s.screen.busy = true;
  s.run(1);
  assert.deepEqual([s.told(), s.coach().waiting], [[], ['lift']]);
  s.screen.busy = false;
  s.step();
  assert.deepEqual(s.told(), ['lift'], 'said when the screen is free');
}));

test('lift: not while the player is on the ground themselves; and a companion who stands again before the line came is not spoken of', () => noLead(() => handsOff(() => {
  const s = street({ storage: taughtBut('lift') });
  const hui = s.mate('hui');
  // Both fall in the same step. The player is lifted first (the squad's rule); the line about lifting waits meanwhile.
  s.fell(hui);
  s.fell(s.player);
  s.run(1);
  assert.deepEqual([s.player.downed, hui.downed, s.told(), s.coach().waiting], [true, true, [], []], 'no occasion while the player lies');
  // Everybody is up again before the player could have read anything: nothing is said afterwards.
  const up = s.until(() => !s.player.downed && !hui.downed, 30);
  assert.ok(up < 30, 'the companions lift both');
  const said = s.told();
  s.run(C.drop + 2);
  assert.deepEqual(s.told(), said);
  assert.ok(said.length <= 1, 'at the most the one time she lay there while the player stood');
})));

test('lift: the line goes when nobody lies there any more: lifted by another, or dead; while one of two still lies it stays', () => noLead(() => handsOff(() => {
  const s = street({ storage: taughtBut('lift') });
  // Two lie; 阿慧 and 老周 are the ones: 石头 lifts them one after the other.
  s.fell(s.mate('hui'));
  s.fell(s.mate('zhou'));
  assert.ok(s.until(() => s.coach().line === 'lift', 2) < 1);
  let last = null;
  for (let i = 0; i < 12 * 60 && s.coach().line === 'lift'; i++) { last = [s.mate('hui').downed, s.mate('zhou').downed]; s.step(); }
  const lie = [s.mate('hui').downed, s.mate('zhou').downed].filter(Boolean).length;
  assert.ok(lie === 0 || s.coach().left <= 0, `the line has gone with ${lie} on the ground, ${JSON.stringify(last)} a step before`);
  // Dead: with them the line, once it has been read.
  withSquad({ liftFriendDelay: 1e9 }, () => {
    const t = street({ storage: taughtBut('lift') });
    t.fell(t.mate('hui'));
    assert.ok(t.until(() => t.coach().line === 'lift', 2) < 1);
    t.run(0.5);
    t.kill('hui');
    t.run(C.least - 0.7);
    assert.equal(t.coach().line, 'lift', 'it stands its 2 s');
    t.run(0.3);
    assert.equal(t.coach().line, null);
    // One of two dead: the other lies there still, and the line with them.
    const u = street({ storage: taughtBut('lift') });
    u.fell(u.mate('hui'));
    u.fell(u.mate('shitou'));
    assert.ok(u.until(() => u.coach().line === 'lift', 2) < 1);
    u.kill('hui');
    u.run(C.show - 0.5);
    assert.equal(u.coach().line, 'lift');
  });
})));

test('lift: learned by doing: whoever has lifted a companion before the line came is not told, and the save keeps it as taught', () => noLead(() => noLifts(() => {
  const storage = taughtBut('lift');
  const s = street({ storage });
  const hui = s.mate('hui');
  s.screen.busy = true;                   // the first-run hint is still up: the line waits
  s.fell(hui);
  s.put(hui.pos.x + 1.0, hui.pos.z, NORTH);
  const done = s.until(() => s.of('campaign:squad:lift').some((e) => e.phase === 'done' && e.by === 'you' && e.whom === 'hui'), 6);
  assert.ok(done < 6, `the player lifts her by standing still (${done.toFixed(2)} s)`);
  assert.deepEqual(s.told(), []);
  s.step();
  assert.ok(s.coach().taught.includes('lift'));
  assert.ok(stored(storage).taught.includes('lift'), 'kept as taught');
  // Nothing is said of it afterwards, whoever goes down.
  s.screen.busy = false;
  s.run(R.stand.grace + 0.5);
  withSquad({ liftFriendDelay: 1e9 }, () => { s.fell(s.mate('zhou')); s.run(3); });
  assert.deepEqual(s.told(), [], 'never said: no fact of it');
  // A lift by a companion teaches the player nothing.
  const t = street({ storage: taughtBut('lift') });
  t.events.emit('campaign:squad:lift', { phase: 'done', by: 'zhou', whom: 'hui', seconds: 3 });
  t.events.emit('campaign:squad:lift', { phase: 'start', by: 'you', whom: 'hui', seconds: 3 });
  t.events.emit('campaign:squad:lift', { phase: 'broken', by: 'you', whom: 'hui', seconds: 3 });
  t.run(0.5);
  assert.ok(!t.coach().taught.includes('lift'));
})));

test('down: the player\'s first fall beside companions: the line comes up on the ground, fight or no fight, in the notice lane, and its seconds run there', () => noLead(() => {
  const storage = taughtBut('down');
  const s = street({ storage });
  // An infected stands awake at arm's length: the other lines wait for less.
  const z = s.spawn('walker', s.player.pos.x + 2, s.player.pos.z);
  assert.ok(z && !z.dormant);
  s.fell(s.player);
  s.step();
  s.step();
  assert.equal(s.player.downed, true);
  assert.deepEqual(s.of('campaign:coach'), [{ id: 'down', args: {} }]);
  const up = s.coach();
  assert.deepEqual([up.line, up.args, up.lane], ['down', {}, true], 'the snapshot says where it is read');
  assert.deepEqual([stored(storage).v, stored(storage).taught.includes('down')], [1, true]);
  // One second on the ground: one second of the line is spent (a line at the foot of the screen stands covered there).
  const left = up.left;
  s.run(1);
  assert.equal(s.player.downed, true);
  assert.ok(Math.abs(left - s.coach().left - 1) < 2 * STEP, `${left.toFixed(2)} s, then ${s.coach().left.toFixed(2)} s`);
  // It has gone after its 6 s, whatever became of the player, and is said once.
  s.ctx.zombies.remove(z);
  s.run(C.show);
  assert.deepEqual([s.coach().line, s.coach().lane], [null, false]);
  s.until(() => !s.player.downed, 20);
  s.run(R.stand.grace + C.gap + 0.5);
  s.fell(s.player);
  s.run(2);
  assert.deepEqual(s.told(), ['down'], 'the second fall is not spoken of');
  const t = street({ storage });
  t.fell(t.player);
  t.run(2);
  assert.deepEqual(t.told(), [], 'nor a fall on a new page with the same storage');
}));

test('down: the line goes when the player stands, not before', () => noLead(() => handsOff(() => {
  const s = street({ storage: taughtBut('down') });
  s.fell(s.player);
  const down = s.until(() => s.coach().line === 'down', 2);
  assert.ok(down < 1);
  let left = 0;
  const lay = s.until(() => { if (!s.player.downed) return true; left = s.coach().left; return false; }, 8);
  assert.ok(lay > C.least && left > 0.5, `the player lies ${lay.toFixed(2)} s, and the line has ${left.toFixed(2)} s left when they stand`);
  s.step();
  s.step();
  assert.deepEqual([s.coach().line, s.coach().lane], [null, false]);
})));

test('down: it waits while the screen tells something else; and no other line comes up on the ground', () => noLead(() => noLifts(() => {
  const s = street({ storage: taughtBut('down', 'lift') });
  s.screen.busy = true;
  // A companion and the player fall in the same step: on the ground the line about lifting has no occasion.
  s.fell(s.mate('hui'));
  s.fell(s.player);
  s.run(1);
  assert.deepEqual([s.player.downed, s.mate('hui').downed], [true, true]);
  assert.deepEqual([s.told(), s.coach().waiting], [[], ['down']], 'a toast is up: the fall\'s line waits, and it alone');
  s.screen.busy = false;
  s.step();
  assert.deepEqual(s.told(), ['down']);
  assert.deepEqual(s.coach().waiting, []);
})));

test('down: with nobody on their feet nothing is promised; and a run of one is told none of the three', () => {
  noLead(() => noLifts(() => handsOff(() => {
    const s = street({ storage: taughtBut('down') });
    s.survivor.takeBox();
    s.fell(s.mate('zhou'));
    s.kill('hui');
    s.fell(s.mate('shitou'));
    s.run(0.5);
    s.fell(s.player);
    s.run(1);
    assert.deepEqual(s.told(), [], 'three on the ground or dead, and the player: no line says a companion will come');
  })));
  alone(() => {
    const storage = taughtBut(...SQUAD_LINES);
    const s = street({ storage });
    assert.equal(s.ctx.survivors.length, 1);
    s.survivor.takeBox();
    s.fell(s.player);
    s.run(3);
    assert.equal(s.player.downed, true);
    // Facts of a squad, sent by hand into a run of one: nobody is there to be meant.
    s.events.emit('campaign:squad:down', { who: 'hui', count: 1, bar: 40, x: 0, z: 0 });
    s.events.emit('campaign:squad:dead', { who: 'hui', x: 0, z: 0 });
    s.run(3);
    assert.deepEqual([s.told(), s.coach().waiting, s.coach().lane], [[], [], false]);
    const known = COACH_LINES.filter((id) => !SQUAD_LINES.includes(id));
    assert.deepEqual(s.coach().taught, known);
    assert.deepEqual(stored(storage).taught, known, 'the save is as it was');
  });
});

test('rejoin: a companion dies with a checkpoint ahead: the line names them, once for the save', () => quietly(() => {
  const storage = taughtBut('rejoin');
  const s = street({ storage });
  assert.deepEqual(s.campaign.part('checkpoint').snapshot().ahead, ['market', 'beyond', 'hall']);
  s.fell(s.mate('shitou'));
  s.run(1);
  assert.deepEqual(s.told(), [], 'on the ground is not dead');
  s.kill('shitou');
  s.run(0.1);
  assert.equal(s.mate('shitou').alive, false);
  assert.deepEqual(s.of('campaign:coach'), [{ id: 'rejoin', args: { who: 'shitou' } }]);
  assert.deepEqual([s.coach().line, s.coach().args, s.coach().lane], ['rejoin', { who: 'shitou' }, false]);
  assert.deepEqual([stored(storage).v, stored(storage).taught.includes('rejoin')], [1, true]);
  // A second death while the line is up: the line keeps the name it was said of, and is not said again.
  s.kill('hui');
  s.run(1);
  assert.deepEqual(s.coach().args, { who: 'shitou' });
  s.run(C.show + C.gap + 2);
  assert.deepEqual(s.told(), ['rejoin']);
  s.begin();
  s.kill('zhou');
  s.run(2);
  assert.deepEqual(s.told(), ['rejoin'], 'a new try on the same save');
}));

test('rejoin: after the last checkpoint nobody comes back, and nothing is promised; the promise is kept at the one ahead', () => quietly(() => {
  const s = street({ storage: taughtBut('rejoin'), guns: true });
  const level = s.campaign.chapter.level;
  const pass = (id) => {
    const cp = level.checkpoints.find((c) => c.id === id);
    s.put(cp.x, cp.z + 3, NORTH);
    s.run(0.5);
    s.put(cp.spawn[2].x, cp.spawn[2].z, NORTH);
    s.run(0.5);
  };
  // Dies before the market: told, and at the market she is back.
  s.kill('hui');
  s.run(0.2);
  assert.deepEqual(s.of('campaign:coach'), [{ id: 'rejoin', args: { who: 'hui' } }]);
  pass('market');
  assert.deepEqual(s.of('campaign:squad:back').map((e) => [e.who, e.at]), [['hui', 'market']], 'what the line said is what happens');
  assert.equal(s.mate('hui').alive, true);
  s.run(Math.max(0, C.least - 1.2) + 0.2);
  assert.equal(s.coach().line, null, 'she is back, and the line has gone with its moment');
  // A fresh save past every checkpoint (the gate held and gone through): a death there is not spoken of.
  const t = street({ storage: taughtBut('rejoin'), guns: true });
  const pass2 = (id) => {
    const cp = level.checkpoints.find((c) => c.id === id);
    t.put(cp.x, cp.z + 3, NORTH);
    t.run(0.5);
    t.put(cp.spawn[2].x, cp.spawn[2].z, NORTH);
    t.run(0.5);
  };
  t.ctx.debug.god = true;
  pass2('market');
  const gate = level.events.find((e) => e.kind === 'gate');
  t.put(gate.at[0] - 1, gate.at[1] + 1.5, NORTH);
  t.run(0.5);
  assert.equal(t.campaign.part('gate').start(), true, 'the gate starts');
  t.run(gate.seconds + 8);
  pass2('beyond');
  assert.deepEqual(t.campaign.part('checkpoint').snapshot().ahead, ['hall'], 'the waiting hall is one more: whoever dies on the forecourt is back in it');
  // The hall, its shutter pulled down behind the squad: no checkpoint is left.
  const down = level.doors.shutterB.chain;
  t.put(down.stand.x, down.stand.z, NORTH);
  t.mates().forEach((m, i) => { m.pos.x = -1 + i; m.pos.z = -276; });
  t.st.use = true;
  t.run(R.chainTime + 0.5);
  t.st.use = false;
  assert.equal(t.campaign.part('checkpoint').snapshot().reached, 'hall');
  assert.deepEqual(t.campaign.part('checkpoint').snapshot().ahead, []);
  t.kill('zhou');
  t.run(3);
  assert.equal(t.mate('zhou').alive, false);
  assert.deepEqual([t.told().includes('rejoin'), t.coach().waiting.includes('rejoin')], [false, false]);
}));

test('rejoin: a companion who is back before the line could be said is not spoken of', () => quietly(() => {
  const s = street({ storage: taughtBut('rejoin'), guns: true });
  const market = s.campaign.chapter.level.checkpoints.find((c) => c.id === 'market');
  s.screen.busy = true;
  s.kill('hui');
  s.run(1);
  assert.deepEqual([s.told(), s.coach().waiting], [[], ['rejoin']]);
  s.put(market.x, market.z + 3, NORTH);
  s.run(0.5);
  s.put(market.spawn[2].x, market.spawn[2].z, NORTH);
  s.run(0.5);
  assert.equal(s.mate('hui').alive, true, 'back at the market');
  s.screen.busy = false;
  s.run(C.drop + 2);
  assert.deepEqual([s.told(), s.coach().dropped], [[], ['rejoin']], 'it waited its 20 s and was dropped, untold');
}));

test('order: a companion on the ground is spoken of before what lies about; the three are tried before the seven', () => quietly(() => {
  const s = street({ storage: taughtBut('lift', 'cap') });
  // Health stands at the cap (the line about it waits), and a companion falls: both lines wait under a toast.
  s.screen.busy = true;
  s.ctx.debug.god = false;
  for (const id of ['shitou', 'hui']) s.rec(id).boxes = 0;     // nobody brings the player a box: their health stays where it stands
  s.player.damage(s.player.health - R.regenCap, null, 'acid');
  s.run(C.cap + 0.5);
  s.fell(s.mate('hui'));
  s.run(0.2);
  assert.deepEqual(s.coach().waiting.slice().sort(), ['cap', 'lift'], 'the cap\'s line has waited longer');
  s.screen.busy = false;
  s.step();
  assert.deepEqual(s.told(), ['lift']);
  s.run(C.show + C.gap + 0.2);
  assert.deepEqual(s.told(), ['lift', 'cap']);
}));

// ---- the save ----------------------------------------------------------------------------------------------

test('the save: one that a preview wrote reads as before, is told the three new lines among four, and keeps its version', () => quietly(() => {
  // What previews 1 to 3 could have written: the seven ids (one of them by its first name), a finished chapter, no squad.
  const preview = { v: 1, chapters: { c1: { done: true, lamps: 1, time: 301.5 } }, checkpoint: null, taught: ['take', 'box', 'cap', 'sleeper', 'saved', 'box-at-gate', 'speaker'] };
  const storage = storageStandIn({ [KEY]: JSON.stringify(preview) });
  const s = street({ storage });
  assert.deepEqual(s.coach().taught, SEVEN, 'the seven are taught, the gate\'s by the name the preview gave it');
  s.fell(s.mate('hui'));
  s.run(0.2);
  assert.deepEqual(s.told(), ['lift']);
  const save = stored(storage);
  assert.equal(save.v, 1);
  assert.deepEqual([save.chapters.c1.done, save.chapters.c1.lamps, save.chapters.c1.time], [true, 1, 301.5], 'what the preview stored is kept');
  assert.deepEqual(save.taught, [...preview.taught, 'lift'], 'the list grows by the new id, and nothing of it is rewritten');
  // All three, in one save, with the seven: ten ids and the old name, well inside the list's 64.
  s.run(C.show + C.gap + 0.5);
  s.kill('hui');
  s.run(C.show + C.gap + 0.5);
  withSquad({ liftFriendDelay: S.liftFriendDelay }, () => { s.fell(s.player); s.run(1); });
  assert.deepEqual(s.told(), ['lift', 'rejoin', 'down']);
  assert.deepEqual(stored(storage).taught, [...preview.taught, 'lift', 'rejoin', 'down']);
  assert.ok(JSON.stringify(stored(storage)).length < 4096);
}));
