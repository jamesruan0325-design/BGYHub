// The journey's own infected beside one another (src/campaign/specials.js): what each of the three
// leaves to another, and what the squad, the screen and the road make of two or three at once. What
// each does by itself is tested in test/campaign-mole.test.js, test/campaign-gong.test.js and
// test/campaign-snuffer.test.js; how many voices the three hold at once in test/campaign-sound.test.js.
// The stage is tools/lib/squad-stage.js, with nobody on the road but whom the test makes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, storageStandIn, STEP, NORTH } from '../tools/lib/squad-stage.js';

const { COACH_LINES, createCoachTurns } = await import('../src/campaign/coach.js');
const { stringTables } = await import('../src/i18n.js');

const C = CONFIG.campaign;
const S = C.specials;
const M = S.mole;
const G = S.gong;

/**
 * Old Street (the shutter up), the player at `at`, the companions behind them, nobody else about.
 * `runners`: what an alarm or a tide calls is made; without it only the journey's own are.
 */
function street({ at = [0, -80], runners = false, ...options } = {}) {
  const s = stage({ horde: false, guns: true, seed: 4561, ...options });
  s.ctx.zombies.spawn = (type, x, z, mods, how) => (C.zombies[type] || (runners && !(how && how.dormant)) ? s.spawnOne(type, x, z, mods, how) : null);
  s.start();
  s.open();
  s.specials = s.campaign.part('specials');
  s.road = s.campaign.part('road');
  s.brains = s.ctx.zombieBrains;
  // Nobody of the three comes by itself: each is put there, or asked whether it would come.
  s.due = s.brains.mole.due;
  for (const id of ['mole', 'gong', 'snuffer']) s.brains[id].due = () => null;
  s.stand = (x, z, others = [[-1.5, 4], [0, 5], [1.5, 4]]) => {
    [s.player, ...s.mates()].forEach((b, i) => { const [dx, dz] = i ? others[i - 1] : [0, 0]; b.pos.set(x + dx, 0, z + dz); b.vel.set(0, 0, 0); });
    s.campaign.chapter.fields.place([s.player, ...s.mates()]);
    s.road.step(0);
  };
  s.stand(...at);
  s.run(0.05);
  /** The Gong-Beater at (x, z), standing and looking at `look` until something else holds it. */
  s.gong = (x, z, look) => {
    const g = s.specials.make('gong', x, z);
    assert.ok(g, 'it stands there');
    const own = g.mind.own;
    s.look = (lx, lz) => { own.doing = 'back'; own.t = -1e9; own.x = lx; own.z = lz; s.ctx.zombies.tools.place(g, x, z, Math.atan2(-(lx - x), -(lz - z))); };
    s.look(...look);
    return g;
  };
  /** Would a Mole set out now, were it its turn? (Asked over and over: a hidden place is not found at every try.) */
  s.comes = () => {
    s.brains.mole.enter({ at: [0] });
    const facts = { metres: 1e6, time: 1e6, clock: 1e6, zone: 'road', state: 'quiet', resting: false };
    for (let i = 0; i < 40; i++) { const p = s.due.call(s.brains.mole, facts); if (p) return p; }
    return null;
  };
  s.phase = () => { const m = s.specials.alive('mole'); return m ? m.mind.own.phase : null; };
  s.until = (is, most = 20) => { for (let i = 0; i < most / STEP; i++) { if (is()) return i * STEP; s.step(); } return Infinity; };
  s.said = (who, phase) => s.of(`campaign:special:${who}`).filter((e) => !phase || e.phase === phase);
  return s;
}
const unarmed = (scene) => withSquad({ hit: [[0, 0]] }, scene);

// ---- the Mole and the Gong-Beater ------------------------------------------------------------------------

test('no Mole sets out while the Gong-Beater walks near with its face or its side to the player: who waits for it to pass is left standing; one does when it has turned its back, is far off or dead', () => unarmed(() => {
  const s = street();
  assert.ok(s.comes(), 'without it one would come');
  const g = s.gong(0, -100, [0, -60]);
  s.step();
  assert.equal(s.comes(), null, 'it comes toward them');
  s.look(-40, -100);
  s.step();
  assert.equal(s.comes(), null, 'it looks across the street');
  s.look(0, -140);
  s.step();
  assert.ok(s.comes(), 'it has turned its back');
  s.look(0, -60);
  s.stand(0, -100 + (G.squad.lead + M.fromGong) / 2);
  s.step();
  assert.equal(s.brains.gong.near(), false, 'far enough for somebody to lead');
  assert.equal(s.comes(), null, 'and not for a Mole');
  s.stand(0, -100 + M.fromGong + 4);
  s.step();
  assert.ok(s.comes(), 'far off');
  s.stand(0, -80);
  s.step();
  assert.equal(s.comes(), null);
  s.ctx.zombies.damage(g, 1e6, { source: 'bullet', headshot: true });
  s.step();
  assert.ok(s.comes(), 'dead');
}));

test('while the alarm rings no Mole sets out, and one that still digs goes; it comes again when the gong is silent or far behind', () => unarmed(() => {
  const s = street();
  const g = s.gong(0, -100, [0, -140]);
  s.specials.make('mole', 0, -50);
  s.run(0.3);
  assert.equal(s.phase(), 'dig');
  g.mind.own.doing = 'alarm';
  g.mind.own.t = 0;
  s.run(0.2);
  assert.equal(s.phase(), null, 'it has gone');
  assert.deepEqual(s.said('mole').map((e) => e.phase), ['dig', 'left'].slice(0, s.said('mole').length), 'and has nobody');
  assert.ok(s.until(() => g.mind.own.doing === 'call', 10) < 10, 'the alarm has been beaten');
  s.look = null;
  assert.equal(s.comes(), null, 'it goes on ringing');
  s.stand(0, -100 + G.alarm.far + 6);
  s.step();
  assert.ok(s.comes(), 'the street with the gong lies behind them');
  s.stand(0, -80);
  s.step();
  assert.equal(s.comes(), null);
  s.ctx.zombies.damage(g, 1e6, { source: 'bullet', headshot: true });
  s.step();
  assert.ok(s.comes(), 'the gong is silent');
}));

test('a Mole that has somebody when the alarm begins keeps them no longer and no shorter for it: a kick frees them, and it does not dig again', () => unarmed(() => {
  const s = street();
  s.campaign.part('squad').step = () => {};        // nobody comes to the player's help yet
  s.stand(0, -40, [[-1, 12], [0, 12], [1, 12]]);
  s.player.yaw = NORTH;
  s.specials.make('mole', 0, -55);
  assert.ok(s.until(() => s.phase() === 'hold') < 15);
  const g = s.gong(0, -70, [0, -110]);
  g.mind.own.doing = 'alarm';
  g.mind.own.t = 0;
  s.run(1);
  assert.equal(s.phase(), 'hold');
  assert.equal(s.player.held, true);
  assert.ok(s.brains.mole.kick('zhou'));
  assert.equal(s.player.held, false);
  s.run(3);
  assert.equal(s.phase(), null);
  assert.equal(s.said('mole', 'dig').length, 1);
  // One that has missed digs once more on a quiet road, and not into an alarm.
  const missed = (rings) => {
    const q = street();
    q.campaign.part('squad').step = () => {};
    q.stand(0, -40, [[-1, 12], [0, 12], [1, 12]]);
    q.specials.make('mole', 0, -55);
    assert.ok(q.until(() => q.phase() === 'crack') < 15);
    q.stand(0, -36, [[-1, 12], [0, 12], [1, 12]]);
    assert.ok(q.until(() => q.phase() === 'up') < 3);
    if (rings) { const one = q.gong(0, -70, [0, -110]); one.mind.own.doing = 'alarm'; one.mind.own.t = 0; }
    q.run(M.rise + M.exposed + 2);
    return q.said('mole', 'dig').length;
  };
  assert.deepEqual([missed(false), missed(true)], [2, 1]);
}));

test('the Mole takes nobody whose hands are on something: from a player at a fuse box it turns to another', () => unarmed(() => {
  const s = street({ at: [0, -40] });
  s.campaign.part('squad').step = () => {};
  const f = s.campaign.chapter.level.fuses.find((one) => one.zone === 'road');
  s.brains.snuffer.enter({ zone: 'road', lamps: [0, 1, 2], out: [0], done: true });
  const x = f.x + (f.x < 0 ? 0.7 : -0.7);
  const alone = () => s.stand(x, f.z, [[0, 9], [0, 10], [0, 11]]);
  alone();
  s.specials.make('mole', x, f.z + 28);
  const o = s.specials.alive('mole').mind.own;
  s.step();
  assert.equal(o.whom, 0, 'the player stands alone, farthest from the others: it is theirs');
  s.st.use = true;
  assert.ok(s.until(() => s.campaign.part('use').ring.by !== null, 2) < 2, 'the ring runs');
  s.run(0.1);
  assert.ok(o.whom > 0, `now it digs for a companion (${o.whom})`);
  assert.equal(s.phase(), 'dig');
}));

// ---- the Lamp-Snuffer's dark ------------------------------------------------------------------------------

test('a dark zone brings the hidden places of the horde nearer, and none of the Mole\'s', () => {
  // The forecourt has hidden places near: elsewhere the dark hardly shows.
  const s = street();
  const { level } = s.campaign.chapter;
  s.campaign.setDoor('gate', level.doors.gate.steps);
  s.stand(0, -250);
  const { spawns, survivors } = s.road;
  const nearest = (pick) => {
    let least = Infinity;
    for (let i = 0; i < 1200; i++) { const p = pick(i); if (p) least = Math.min(least, spawns.nearest(p.x, p.z, survivors)); }
    return least;
  };
  const mole = () => nearest(() => s.comes());
  const horde = () => nearest((i) => spawns.pickHidden(i % 2 ? 'ahead' : 'behind', M.band, survivors));
  assert.ok(horde() >= M.band[0]);
  const lamps = level.lamps.map((l, i) => i).filter((i) => level.zoneAt(level.lamps[i].x, level.lamps[i].z).id === 'forecourt');
  s.brains.snuffer.enter({ zone: 'forecourt', lamps, out: lamps, done: true });
  assert.equal(s.specials.dark(0, -250), true, 'it is dark there');
  assert.ok(horde() < M.band[0], 'the horde\'s are nearer');
  assert.ok(mole() >= M.band[0] && M.band[0] >= 14, 'the Mole sets out as far off as ever');
});

// ---- one of them held, the player on the ground -----------------------------------------------------------

test('a companion is held while the player goes down beside them: another comes and lifts the player, the held one is never the one who is waited for; and both are free in the end', () => {
  const s = street({ at: [0, -40] });
  s.stand(0, -40, [[-1, 8], [6, 14], [1, 8]]);
  s.specials.make('mole', 3, -14).mind.own.whom = 2;
  const was = M.mates.dodge;
  M.mates.dodge = 0;
  try { assert.ok(s.until(() => s.phase() === 'hold') < 15); } finally { M.mates.dodge = was; }
  const caught = s.mates().find((m) => m.held);
  assert.ok(caught !== undefined, 'somebody is held');
  // The player falls right beside whoever is held; the other two are farther off.
  s.player.pos.set(caught.pos.x, 0, caught.pos.z - 1.4);
  s.ctx.debug.god = false;
  s.player.damage(5000, s.player.pos, 'acid');
  assert.equal(s.player.downed, true);
  let wrong = 0;
  const came = new Set();
  const took = s.until(() => {
    const { lifter } = s.campaign.part('squad').life;
    if (lifter) came.add(lifter);
    if (lifter === caught.id && caught.held) wrong += 1;
    return !s.player.downed;
  }, 25);
  assert.equal(wrong, 0, 'nobody waits for one who cannot come');
  assert.ok(came.size > 0);
  assert.ok(s.said('mole').some((e) => e.phase === 'free' && e.by === 'kick'), 'and the third kicks the Mole off');
  assert.ok(took < 12, `${took.toFixed(1)} s to the player's feet`);
  assert.ok(s.until(() => s.ctx.survivors.every((b) => !b.held && !b.downed), M.hold + 6) < Infinity);
  assert.ok(s.ctx.survivors.every((b) => b.alive));
});

// ---- the gong's street in a tide --------------------------------------------------------------------------

test('an alarm in a tide: what it calls comes on top of the tide, and there are never more alive than the road allows; the gong silent, nobody more is called', () => unarmed(() => {
  const s = street({ runners: true });
  const alive = () => s.ctx.zombies.count;
  let most = 0;
  // A tide's own: as many as the road holds but three.
  for (let i = 0; i < C.aliveCap - 4; i++) s.spawnOne('walker', -3 + (i % 5) * 1.5, -140 - Math.floor(i / 5) * 2, { hpMul: 50, speedMul: 0.01 }, { rise: false });
  const g = s.gong(0, -100, [0, -140]);
  const before = alive();
  g.mind.own.doing = 'alarm';
  g.mind.own.t = 0;
  s.run(14, () => { most = Math.max(most, alive()); });
  assert.ok(most <= C.aliveCap, `${most} alive of ${C.aliveCap}`);
  assert.ok(most > before, 'and some of those it called did come');
  const called = s.brains.gong.row().runners;
  s.ctx.zombies.damage(g, 1e6, { source: 'bullet', headshot: true });
  s.run(12);
  assert.equal(s.brains.gong.row().runners, 0, 'nobody is called any more');
  assert.ok(called > 0);
}));

// ---- the three first-time lines ---------------------------------------------------------------------------

test('three first-time lines due within ten seconds: they come one after another, each while it is true; one that has waited too long is not said late, and is not lost', () => {
  const c = C.coach;
  const run = (occasions, seconds) => {
    const taught = new Set();
    const turns = createCoachTurns(c, (id) => taught.has(id), (id) => taught.add(id));
    const up = [];
    for (let t = 0; t < seconds; t += STEP) {
      const there = {};
      for (const [id, from, to] of occasions) there[id] = t >= from && t < to;
      const came = turns.step(STEP, there, true, (id) => !!there[id] || id === 'lamps', false, null);
      if (came) up.push([came, Math.round(t * 10) / 10]);
    }
    return { up, dropped: turns.dropped, waiting: turns.waiting };
  };
  // A lamp goes out, the gong comes in view, and the ground cracks, all within ten seconds, and stay a while.
  const all = run([['lamps', 1, 1.1], ['gong', 4, 30], ['mole', 9, 30]], 40);
  assert.deepEqual(all.up.map(([id]) => id), ['lamps', 'mole', 'gong'], 'the one whose danger is under their feet before the one down the street');
  for (let i = 1; i < all.up.length; i++) assert.ok(all.up[i][1] - all.up[i - 1][1] >= c.show + c.gap - 0.1, 'one at a time, with its gap');
  // Over before its turn: not said of nothing, and dropped untold: it has its occasion again.
  const over = run([['gong', 0, 30], ['mole', 2, 8]], 40);
  assert.deepEqual(over.up.map(([id]) => id), ['gong']);
  assert.deepEqual(over.dropped, ['mole']);
  const again = run([['gong', 0, 30], ['mole', 2, 8], ['mole', 36, 40]], 45);
  assert.deepEqual(again.up.map(([id]) => id), ['gong', 'mole']);
});

test('the same on the road: a lamp goes out, the Gong-Beater comes in view, a Mole sets out, all within ten seconds: each line once, one at a time, and only while there is something it speaks of', () => unarmed(() => {
  const storage = storageStandIn();
  storage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => !['mole', 'gong', 'lamps'].includes(id)) }));
  const s = street({ at: [0, -80], storage });
  s.campaign.part('squad').step = () => {};
  s.player.yaw = NORTH;
  s.stand(0, -80, [[-1, 6], [0, 6], [1, 6]]);
  s.run(1);
  const up = [];
  const watch = () => {
    const line = s.campaign.snapshot().coach.line;
    const last = up[up.length - 1];
    if (line && (!last || last.id !== line || last.to !== null)) up.push({ id: line, from: s.campaign.snapshot().time, to: null });
    else if (!line && last && last.to === null) last.to = s.campaign.snapshot().time;
  };
  const from = s.campaign.snapshot().time;
  s.brains.snuffer.enter({ zone: 'oldstreet', lamps: [4, 3, 5], out: [4], done: true });
  const near = s.campaign.chapter.level.lamps[4];
  s.events.emit('campaign:special:lamp', { phase: 'out', zone: 'oldstreet', lamp: 4, x: near.x, z: near.z });
  s.run(4, watch);
  s.gong(0, -104, [0, -140]);
  s.run(5, watch);
  // It digs, in view, and is kept from arriving: whom it has by the legs is told nothing else meanwhile.
  const m = s.specials.make('mole', 1, -92);
  const speed = m.def.speed;
  m.def.speed = 0.01;
  try { s.run(8, watch); } finally { m.def.speed = speed; }
  s.ctx.zombies.remove(m);
  s.run(14, watch);
  assert.deepEqual(up.map((u) => u.id), ['lamps', 'mole', 'gong'], JSON.stringify(up));
  for (let i = 1; i < up.length; i++) assert.ok(up[i].from - up[i - 1].to >= C.coach.gap - 0.05, JSON.stringify(up));
  assert.ok(up[0].from - from < 0.2 && up[2].from - from < 26, JSON.stringify(up));
  const kept = JSON.parse(storage.getItem('zombie-night:campaign')).taught;
  assert.ok(['mole', 'gong', 'lamps'].every((id) => kept.includes(id)));
}));

test('the lines of the three stand together, before the seven and after what has happened to one of the squad; and each names its kind as the rest of the game does', () => {
  assert.deepEqual(COACH_LINES.slice(3, 6), ['mole', 'gong', 'lamps']);
  const tables = stringTables();
  const names = { mole: ['地鼠', 'Mole'], gong: ['敲锣人', 'Gong-Beater'], lamps: ['灭灯人', 'Lamp-Snuffer'] };
  for (const [id, [zh, en]] of Object.entries(names)) {
    assert.ok(tables.zh[`campaign.coach.${id}`].includes(zh), id);
    assert.ok(tables.en[`campaign.coach.${id}`].includes(en), id);
  }
});
