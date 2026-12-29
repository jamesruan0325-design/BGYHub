// What a checkpoint keeps of the squad, and what a try that starts there gives back (design 6.6
// and 7.4, the owner's decision I-8; design 6.2: a checkpoint is a shelter). The form in storage
// is src/campaign/save.js; who writes and who reads the companions' block is
// src/campaign/squadlife.js (store, restore) through src/campaign/squad.js and checkpoint.js.
// The stage is tools/lib/squad-stage.js: the real campaign, the player's real body and real guns;
// two stages on one storage are a page that was closed and opened again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, alone, noLead, storageStandIn, NORTH } from '../tools/lib/squad-stage.js';

const save = await import('../src/campaign/save.js');
const { COMPANIONS } = await import('../src/campaign/squad.js');
const { COACH_LINES, COACH_WAS } = await import('../src/campaign/coach.js');

const S = CONFIG.campaign.squad;
const R = CONFIG.campaign.rules;
const KEY = save.SAVE_KEY;
const IDS = COMPANIONS.map((c) => c.id);
const raw = (storage) => JSON.parse(storage.getItem(KEY));
const block = (storage) => raw(storage).checkpoint.squad;
/** What is stored, changed by `change(checkpoint)`: another build, a hand, a cut write. */
const edit = (storage, change) => { const v = raw(storage); change(v.checkpoint, v); storage.setItem(KEY, JSON.stringify(v)); };

/** A checkpoint as the game writes one at the market with four walking. */
function checkpoint(squad = three()) {
  return {
    chapter: 'c1', id: 'market', time: 187.25,
    draws: { guns: ['smg', 'rifle', 'sniper'], standers: ['walker', null, 'runner'], items: ['box', 'ammo', null] },
    survivors: [{ id: 'human', health: 61, downs: 0, boxes: 1, dead: false }],
    ...(squad === undefined ? null : { squad }),
    weapons: { current: 'smg', grenades: 3, guns: [{ id: 'pistol', mag: 7, reserve: null }, { id: 'smg', mag: 23, reserve: 148 }] },
    taken: [0, 1], doors: { shutterA: 1, gate: 0 }, tally: { downs: 3, retries: 1, downsAll: 5 },
  };
}
function three() {
  return [
    { id: 'zhou', health: 41, downs: 0, boxes: 0, dead: false },
    { id: 'hui', health: 0, downs: 1, boxes: 0, dead: true },
    { id: 'shitou', health: 100, downs: 2, boxes: 1, dead: false },
  ];
}
/** Runs `scene` with `storage` as the page's, and puts back what was there. */
function onStorage(storage, scene) {
  const was = globalThis.window;
  globalThis.window = { localStorage: storage };
  try { return scene(); } finally { globalThis.window = was; }
}

// ---- the form in storage -------------------------------------------------------------------------------

test('the block: the companions in the form of the player\'s own, written and read back equal, under the version it was', () => {
  assert.deepEqual(save.COMPANION_IDS, IDS, 'the save knows the companions the squad has');
  onStorage(storageStandIn(), () => {
    assert.ok(save.writeCheckpoint(checkpoint()));
    assert.deepEqual(save.readCheckpoint(), checkpoint());
    assert.equal(save.readSave().v, 1);
    // What else is written to the same value leaves it as it is.
    save.markTaught('lift');
    save.countRetry('c1', 9);
    save.finishChapter('c0', { lamps: 4, time: 300.5 });
    assert.deepEqual(save.readCheckpoint().squad, three());
    assert.deepEqual(save.readCheckpoint().tally, { downs: 3, retries: 2, downsAll: 9 });
    // Its rows hold the five things and no other.
    const more = checkpoint();
    more.squad[0].face = 'grim';
    save.writeCheckpoint(more);
    assert.deepEqual(save.readCheckpoint().squad, three());
    // A run of two or three has a shorter block.
    const two = checkpoint([three()[2]]);
    save.writeCheckpoint(two);
    assert.deepEqual(save.readCheckpoint(), two);
  });
});

test('a save without the block is a save: read as it is, with no trace of a block', () => {
  onStorage(storageStandIn(), () => {
    const old = checkpoint(undefined);
    delete old.squad;
    assert.ok(save.writeCheckpoint(old));
    assert.deepEqual(save.readCheckpoint(), old);
    assert.equal('squad' in save.readCheckpoint(), false);
  });
});

test('a damaged block, or one that names somebody this build does not know, reads as a save without it; the checkpoint stands', () => {
  const bad = {
    'null': () => null,
    'a word': () => 'zhou',
    'an object': () => ({ 0: three()[0] }),
    'empty': () => [],
    'a row is null': (q) => [q[0], null, q[2]],
    'a row is a list': (q) => [q[0], [], q[2]],
    'an unknown id': (q) => { q[1].id = 'laozhao'; return q; },
    'the player\'s id': (q) => { q[1].id = 'human'; return q; },
    'no id': (q) => { delete q[0].id; return q; },
    'somebody twice': (q) => { q[1].id = 'zhou'; return q; },
    'four': (q) => [...q, { ...q[0] }],
    'health is text': (q) => { q[0].health = '41'; return q; },
    'health is missing': (q) => { delete q[2].health; return q; },
    'health is negative': (q) => { q[2].health = -1; return q; },
    'health is out of all measure': (q) => { q[2].health = 1e6; return q; },
    'falls are a fraction': (q) => { q[0].downs = 0.5; return q; },
    'falls are missing': (q) => { delete q[0].downs; return q; },
    'boxes are negative': (q) => { q[2].boxes = -1; return q; },
    'boxes are text': (q) => { q[2].boxes = 'two'; return q; },
    'dead is no flag': (q) => { q[1].dead = 1; return q; },
    'dead is missing': (q) => { delete q[1].dead; return q; },
  };
  const without = checkpoint();
  delete without.squad;
  for (const [name, make] of Object.entries(bad)) {
    const c = { ...checkpoint(), squad: make(three()) };
    assert.deepEqual(save.validateCheckpoint(c), without, name);
    // In a page: the raw value in storage, and a start from it.
    const storage = storageStandIn();
    storage.setItem(KEY, JSON.stringify({ v: 1, chapters: {}, checkpoint: c, taught: ['lift'] }));
    onStorage(storage, () => {
      assert.deepEqual(save.readCheckpoint(), without, name);
      assert.deepEqual(save.readSave().taught, ['lift'], name);
    });
  }
});

test('the largest state stays under 4 096 bytes: every gun with all it holds, every thing taken, every first-time line shown, the chapter finished before, three companions with boxes', () => {
  const s = stage({ guns: true, horde: false });
  s.start();
  const level = s.campaign.chapter.level;
  const longest = (list) => list.reduce((a, b) => (b.length > a.length ? b : a));
  const most = checkpoint([]);
  most.id = longest(level.checkpoints.map((c) => c.id));
  most.time = 5999.123456789012;
  most.draws.guns = level.spots.weapon.map(() => longest(CONFIG.weaponOrder));
  most.draws.standers = level.spots.dormant.map(() => longest(Object.keys(CONFIG.zombies)));
  most.draws.items = level.spots.item.map(() => 'grenade');
  most.taken = level.spots.item.map((_, i) => i);
  most.survivors[0] = { id: 'human', health: 100, downs: 99, boxes: 1, dead: false };
  most.squad = IDS.map((id) => ({ id, health: 100, downs: 99, boxes: 2, dead: false }));
  // The plans of the journey's own three, as large as this level lets them be, with every lamp out.
  const lamps = level.snuff.reduce((best, z) => (z.lamps.length > best.lamps.length ? z : best));
  most.specials = {
    mole: { at: new Array(CONFIG.campaign.specials.mole.count).fill(299.9) },
    gong: { round: longest(level.rounds.map((r) => r.id)), from: 99, way: -1, dead: false },
    snuffer: { zone: longest(level.snuff.map((z) => z.zone)), lamps: lamps.lamps.slice(), out: lamps.lamps.slice(), done: false },
  };
  most.weapons = {
    current: longest(CONFIG.weaponOrder), grenades: 99,
    guns: CONFIG.weaponOrder.map((id) => ({ id, mag: CONFIG.weapons[id].magSize, reserve: Number.isFinite(CONFIG.weapons[id].reserveMax) ? CONFIG.weapons[id].reserveMax : null })),
  };
  most.doors = Object.fromEntries(Object.keys(level.doors).map((id) => [id, level.doors[id].steps]));
  most.tally = { downs: 999, retries: 999, downsAll: 9999 };
  const storage = storageStandIn();
  onStorage(storage, () => {
    assert.ok(save.writeCheckpoint(most));
    for (const id of [...COACH_LINES, ...Object.values(COACH_WAS)]) assert.equal(save.markTaught(id), true, id);
    save.finishChapter('c0', { lamps: 4, time: 1234.567890123456 });
    const v = save.readSave();
    v.chapters.c1 = { done: true, lamps: 4, time: 1234.567890123456, best: 1234.567890123456 };
    assert.equal(save.writeSave(v), true);
    assert.deepEqual(save.readCheckpoint(), most, 'nothing of it was cut');
  });
  const bytes = Buffer.byteLength(storage.getItem(KEY), 'utf8');
  assert.equal(most.squad.length, 3);
  assert.ok(bytes < 4096, `${bytes} bytes`);
  const block3 = Buffer.byteLength(JSON.stringify(most.squad), 'utf8') + Buffer.byteLength('"squad":,', 'utf8');
  assert.ok(block3 < 256, `the block is ${block3} of them`);
});

// ---- passing a checkpoint, and a try that starts there --------------------------------------------------

/**
 * Four on the road with the first shutter open, short of the market's north door, at noon as it
 * were: nobody about, the player open to harm, nobody goes to lift anybody unless the scene says so.
 */
function road(storage = storageStandIn()) {
  const s = stage({ guns: true, horde: false, storage });
  s.start();
  s.open();
  const level = s.campaign.chapter.level;
  const market = level.checkpoints.find((cp) => cp.id === 'market');
  const beyond = level.checkpoints.find((cp) => cp.id === 'beyond');
  s.put(0.5, -30, NORTH);
  s.run(1);
  s.ctx.debug.god = false;
  return { ...s, level, market, beyond, storage, ...views(s) };
}
function views(s) {
  const survivor = s.campaign.part('survivor');
  return {
    survivor,
    you: () => survivor.records[0],
    rec: (id) => survivor.records.find((r) => r.id === id),
    snap: (id) => s.campaign.snapshot().squad.find((m) => m.id === id),
    fell: (body) => body.damage(5000, body.pos, 'acid'),
    hurtTo: (id, health) => { const b = s.mate(id); while (b.health > health) b.damage(Math.min(20, (b.health - health) / R.teammateDamageMul), b.pos, 'acid'); b.health = health; },
    kill: (id) => { const b = s.mate(id); if (!b.downed) b.damage(5000, b.pos, 'acid'); s.step(); survivor.records.find((r) => r.id === id).bar = 0.001; s.step(); },
    pass: (cp) => { s.put(cp.spawn[2].x, cp.spawn[2].z, NORTH); s.step(); },
  };
}
/** A page opened again on the same storage; the run entered as the title's Continue enters it. */
function again(storage, payload = { resume: true }) {
  const s = stage({ guns: true, horde: false, storage });
  s.start(payload);
  return { ...s, ...views(s) };
}
const noLifts = (scene) => withSquad({ liftFriendDelay: 1e9 }, scene);
/** What stands there of the companions: id, on their feet, health of the body and of the record, falls, boxes. */
const standing = (s) => IDS.map((id) => {
  const b = s.mate(id); const r = s.rec(id); const row = s.snap(id);
  assert.deepEqual([row.health, row.downs, row.boxes, row.down, row.dead], [b.health, r.downs, r.boxes, r.down, r.dead], `${id}: the snapshot says the same`);
  assert.deepEqual([b.downed, !b.alive, b.health], [r.down, r.dead, r.health], `${id}: the body is as the record`);
  return [id, b.alive && !b.downed, b.health, r.downs, r.boxes];
});

test('passing a checkpoint writes how each companion stands: health, falls, boxes and whether dead; the one who lay dead is kept as dead and comes back after it is written', () => noLead(() => noLifts(() => {
  const s = road();
  assert.deepEqual(block(s.storage), IDS.map((id) => ({ id, health: 100, downs: 0, boxes: { zhou: 0, hui: 1, shitou: 2 }[id], dead: false })), 'the chapter\'s start is written with them too');
  s.hurtTo('zhou', 41);
  s.kill('hui');
  s.rec('shitou').boxes = 1;
  s.pass(s.market);
  assert.deepEqual(s.of('campaign:checkpoint').map((e) => [e.id, e.how]), [['start', 'start'], ['market', 'passed']]);
  assert.deepEqual(block(s.storage), [
    { id: 'zhou', health: 41, downs: 0, boxes: 0, dead: false },
    { id: 'hui', health: 0, downs: 0, boxes: 1, dead: true },
    { id: 'shitou', health: 100, downs: 0, boxes: 1, dead: false },
  ]);
  assert.deepEqual(raw(s.storage).checkpoint.survivors.map((r) => r.id), ['human'], 'the player\'s own record stays by itself');
  assert.equal(raw(s.storage).v, 1);
  assert.deepEqual([s.mate('hui').alive, s.mate('hui').health], [true, 25]);
})));

test('a blow in the very step the checkpoint is passed is in what is written', () => noLead(() => noLifts(() => {
  const s = road();
  s.put(s.market.spawn[2].x, s.market.spawn[2].z, NORTH);
  s.mate('zhou').damage(30, s.player.pos, 'acid');
  s.step();
  assert.equal(raw(s.storage).checkpoint.id, 'market');
  assert.equal(block(s.storage)[0].health, 100 - 30 * R.teammateDamageMul);
})));

test('a try from a checkpoint: everybody stands, the dead are back, nobody under 60 health, more is kept; the boxes and the falls are the stored ones; by a retry and by Continue on a page opened again', () => noLead(() => noLifts(() => {
  const s = road();
  s.hurtTo('zhou', 41);
  s.kill('hui');
  s.hurtTo('shitou', 83);
  s.rec('shitou').boxes = 1;
  s.pass(s.market);
  // Beyond it things get worse: none of that is what the next try has.
  s.run(1);
  s.fell(s.mate('zhou'));
  s.rec('shitou').boxes = 0;
  s.step();
  s.campaign.fail();
  assert.equal(s.ended.at(-1).failed, true);
  const kept = block(s.storage);
  const want = [['zhou', true, 60, 0, 0], ['hui', true, 60, 0, 1], ['shitou', true, 83, 0, 1]];
  s.start({ resume: true });
  assert.deepEqual(standing(s), want);
  const t = again(s.storage);
  assert.deepEqual(standing(t), want);
  // They stand by the player, and are told of nobody's coming back: nobody was seen to be dead.
  for (const b of t.mates()) assert.ok(Math.hypot(b.pos.x - t.player.pos.x, b.pos.z - t.player.pos.z) < 6, `${b.id} is not beside the player`);
  assert.deepEqual(t.of('campaign:squad:back'), []);
  assert.deepEqual(block(s.storage), kept, 'a start from it writes nothing');
  // It goes on: the falls are not an old fall's, and a step changes nothing of it.
  t.run(1);
  assert.deepEqual(standing(t).map((r) => [r[0], r[1], r[3], r[4]]), want.map((r) => [r[0], r[1], r[3], r[4]]));
})));

test('the floor of 60 is under the companions\' health one by one, and never over what a body holds; boxes never over what each carries', () => {
  const s = road();
  s.pass(s.market);
  const cases = [
    [{ health: 0, dead: true }, 60], [{ health: 1 }, 60], [{ health: 59 }, 60], [{ health: 60 }, 60], [{ health: 61 }, 61], [{ health: 100 }, 100], [{ health: 900 }, 100],
  ];
  assert.equal(R.resumeHealth, 60);
  for (const [stored, health] of cases) {
    edit(s.storage, (c) => { c.squad[1] = { id: 'hui', downs: 0, boxes: 0, dead: false, ...stored }; });
    assert.deepEqual(standing(again(s.storage)).map((r) => [r[1], r[2]]), [[true, 100], [true, health], [true, 100]], JSON.stringify(stored));
  }
  edit(s.storage, (c) => { c.squad = IDS.map((id) => ({ id, health: 100, downs: 0, boxes: 7, dead: false })); });
  assert.deepEqual(standing(again(s.storage)).map((r) => r[4]), IDS.map((id) => (S.carry && S.carry[id]) || R.box.carry));
  assert.deepEqual([S.carry.shitou, R.box.carry], [2, 1]);
});

test('boxes and falls are the stored ones, not the start\'s: none left is none, and the next fall has the bar the count says; whoever is asked is found by name, not by the place in the list', () => noLead(() => noLifts(() => {
  const s = road();
  s.pass(s.market);
  edit(s.storage, (c) => {
    c.squad = [
      { id: 'shitou', health: 70, downs: 0, boxes: 0, dead: false },
      { id: 'zhou', health: 80, downs: 2, boxes: 1, dead: false },
      { id: 'hui', health: 90, downs: 1, boxes: 0, dead: false },
    ];
  });
  const t = again(s.storage);
  assert.deepEqual(standing(t), [['zhou', true, 80, 2, 1], ['hui', true, 90, 1, 0], ['shitou', true, 70, 0, 0]]);
  t.ctx.debug.god = false;
  for (const id of IDS) t.fell(t.mate(id));
  assert.deepEqual(t.of('campaign:squad:down').map((e) => [e.who, e.count, e.bar]), [['zhou', 3, 12], ['hui', 2, 25], ['shitou', 1, 40]]);
})));

test('a companion the block does not name starts fresh beside those it does', () => {
  const s = road();
  s.pass(s.market);
  edit(s.storage, (c) => { c.squad = [{ id: 'zhou', health: 70, downs: 1, boxes: 1, dead: false }]; });
  assert.deepEqual(standing(again(s.storage)), [['zhou', true, 70, 1, 1], ['hui', true, 100, 0, 1], ['shitou', true, 100, 0, 2]]);
});

test('the companions\' magazines are full in a try from a checkpoint, whatever they had when it was passed or when the try was lost', () => {
  const s = road();
  const mags = (x) => IDS.map((_, k) => [x.squad().guns.of(k).mag, x.squad().guns.of(k).reloading]);
  const full = IDS.map((_, k) => [s.squad().guns.of(k).def.mag, 0]);
  /** As after a fight: a round left in each, the shotgun being loaded. */
  const spent = () => { IDS.forEach((_, k) => { s.squad().guns.of(k).mag = 1; }); s.squad().guns.of(1).reloading = 1.5; };
  spent();
  s.pass(s.market);
  spent();
  assert.notDeepEqual(mags(s), full);
  s.campaign.fail();
  s.start({ resume: true });
  assert.deepEqual(mags(s), full);
  assert.deepEqual(mags(again(s.storage)), full);
});

test('a start at the chapter\'s start has three fresh companions with their start boxes, whatever is stored there; so has a checkpoint without the block, or with a damaged one', () => {
  const fresh = [['zhou', true, 100, 0, 0], ['hui', true, 100, 0, 1], ['shitou', true, 100, 0, 2]];
  assert.deepEqual([S.boxes.zhou, S.boxes.hui, S.boxes.shitou], [0, 0, 2]);
  const s = road();
  assert.equal(raw(s.storage).checkpoint.id, 'start');
  edit(s.storage, (c) => { c.squad = IDS.map((id) => ({ id, health: 70, downs: 2, boxes: 0, dead: false })); });
  assert.deepEqual(standing(again(s.storage)), fresh, 'the start');
  s.pass(s.market);
  s.campaign.fail();
  assert.deepEqual(standing(again(s.storage, {})), fresh, 'begun anew');
  const t = road();
  t.hurtTo('hui', 30);
  t.pass(t.market);
  edit(t.storage, (c) => { delete c.squad; });
  assert.deepEqual(standing(again(t.storage)), fresh, 'a save from before the block was kept');
  assert.equal(again(t.storage).campaign.snapshot().checkpoint.reached, 'market');
  edit(t.storage, (c) => { c.squad = [{ id: 'nobody', health: 70, downs: 0, boxes: 0, dead: false }]; });
  const u = again(t.storage);
  assert.deepEqual(standing(u), fresh, 'an unknown name');
  // And the next checkpoint it passes writes the block as any other run's.
  u.campaign.setDoor('gate', u.campaign.chapter.level.doors.gate.steps);
  u.campaign.part('checkpoint').write('beyond');
  assert.deepEqual(block(t.storage).map((r) => r.id), IDS);
});

test('a save that a run of one wrote starts a run of four with three fresh companions; a save with the block starts a run of one that knows nothing of it and writes none', () => {
  const storage = storageStandIn();
  alone(() => {
    const s = road(storage);
    s.pass(s.market);
    assert.equal('squad' in raw(storage).checkpoint, false);
  });
  assert.deepEqual(standing(again(storage)), [['zhou', true, 100, 0, 0], ['hui', true, 100, 0, 1], ['shitou', true, 100, 0, 2]]);
  const four = road();
  four.hurtTo('zhou', 41);
  four.pass(four.market);
  assert.equal(block(four.storage)[0].health, 41);
  alone(() => {
    const s = again(four.storage);
    assert.deepEqual([s.campaign.snapshot().checkpoint.reached, s.ctx.survivors.length], ['market', 1]);
    s.campaign.part('checkpoint').write('market');
    assert.equal('squad' in raw(four.storage).checkpoint, false);
  });
});

// ---- a checkpoint is a shelter (design 6.2) -----------------------------------------------------------------

test('shelter: beside companions, passing a checkpoint gives everybody the first bar again, the player too, before it is written; what the result counts goes on', () => noLead(() => noLifts(() => {
  const s = road();
  s.you().downs = 2;
  s.rec('zhou').downs = 1;
  s.rec('hui').downs = 3;
  s.rec('shitou').boxes = 0;            // a box given to the player would give them a step back as well
  assert.equal(s.campaign.snapshot().survivor.nextBar, 12);
  // One real fall of the player: the result counts it, and a passed checkpoint does not take it away.
  s.fell(s.player);
  assert.deepEqual([s.you().downs, s.survivor.downs, s.you().bar], [3, 1, 12]);
  s.survivor.lifted();
  s.pass(s.market);
  assert.deepEqual([s.you().downs, ...IDS.map((id) => s.rec(id).downs)], [0, 0, 0, 0]);
  const c = raw(s.storage).checkpoint;
  assert.deepEqual([c.id, c.survivors[0].downs, ...c.squad.map((r) => r.downs)], ['market', 0, 0, 0, 0]);
  assert.deepEqual([s.survivor.downs, c.tally.downs, c.tally.downsAll], [1, 1, 1]);
  assert.equal(s.campaign.snapshot().survivor.nextBar, 40);
  // The next fall of each has 40 s; the one after it 25.
  s.run(2);
  for (const id of ['zhou', 'hui']) s.fell(s.mate(id));
  assert.deepEqual(s.of('campaign:squad:down').map((e) => [e.who, e.count, e.bar]), [['zhou', 1, 40], ['hui', 1, 40]]);
  s.fell(s.player);
  assert.deepEqual([s.you().bar, s.you().downs, s.survivor.downs], [40, 1, 2]);
  s.survivor.lifted();
  s.run(2);
  s.fell(s.player);
  assert.equal(s.you().bar, 25);
})));

test('shelter: whoever lies on the ground at that moment lies on with the bar that runs, and the fall after it is the first again; nobody\'s health or boxes change', () => noLead(() => noLifts(() => {
  const s = road();
  s.hurtTo('zhou', 52);
  s.rec('hui').downs = 1;
  s.fell(s.mate('hui'));
  s.step();
  assert.equal(s.rec('hui').barMax, 25);
  const bar = s.rec('hui').bar;
  s.pass(s.market);
  assert.deepEqual([s.rec('hui').down, s.rec('hui').downs, s.rec('hui').barMax, s.mate('hui').downed, s.mate('hui').health], [true, 0, 25, true, 1]);
  assert.equal(s.rec('hui').bar, bar);
  s.run(1);
  assert.ok(Math.abs(s.rec('hui').bar - (bar - 1)) < 1e-6, `the bar runs on: ${s.rec('hui').bar} s of ${bar}`);
  assert.deepEqual([s.mate('zhou').health, s.rec('shitou').boxes], [52, 2]);
  assert.deepEqual(block(s.storage)[1], { id: 'hui', health: 1, downs: 0, boxes: 1, dead: false });
  assert.deepEqual(standing(again(s.storage))[1], ['hui', true, 60, 0, 1], 'and a try from there has her on her feet');
})));

test('shelter: the dead who stand there again have the first bar before them as well; a checkpoint storage will not keep is a shelter all the same', () => noLead(() => noLifts(() => {
  const storage = storageStandIn();
  const s = road(storage);
  s.rec('hui').downs = 2;
  s.kill('hui');
  s.you().downs = 1;
  storage.setItem = () => { throw new Error('full'); };
  s.pass(s.market);
  assert.deepEqual(s.of('campaign:checkpoint').at(-1).how, 'refused');
  assert.deepEqual([s.mate('hui').alive, s.mate('hui').health, s.rec('hui').downs, s.you().downs], [true, 25, 0, 0]);
  s.run(3);
  s.fell(s.mate('hui'));
  assert.equal(s.rec('hui').barMax, 40);
})));

test('shelter: the chapter\'s start is none, and a stretch of road between two checkpoints is none', () => {
  const s = road();
  s.rec('zhou').downs = 1;
  s.you().downs = 1;
  s.put(0.5, -100, NORTH);
  s.run(0.5);
  assert.deepEqual([s.rec('zhou').downs, s.you().downs], [1, 1]);
});

test('no shelter in a run of one: the count of falls goes on past a checkpoint, is stored, and a try from there has the bar it says', () => alone(() => {
  const s = road();
  s.you().downs = 2;
  s.pass(s.market);
  assert.equal(raw(s.storage).checkpoint.id, 'market');
  assert.deepEqual([s.you().downs, raw(s.storage).checkpoint.survivors[0].downs, s.campaign.snapshot().survivor.nextBar], [2, 2, 12]);
  const t = again(s.storage);
  assert.deepEqual([t.you().downs, t.campaign.snapshot().survivor.nextBar], [2, 12]);
}));

test('with the companions out of harm\'s way (squad.armed 0) nothing of them is kept, and a checkpoint is no shelter: the rules know the player alone', () => withSquad({ armed: false }, () => {
  const s = road();
  s.you().downs = 1;
  s.pass(s.market);
  assert.deepEqual([raw(s.storage).checkpoint.id, 'squad' in raw(s.storage).checkpoint, s.you().downs], ['market', false, 1]);
}));
