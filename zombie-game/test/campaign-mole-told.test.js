// How the Mole is told and heard, and how the test bots deal with it (its rules: test/campaign-mole.test.js):
// the ring, the arc, the leg and the words on the player's screen (src/hud.js), a held companion's plate and the
// prompt for a kick, the companions' three lines and the one first-time line, what is heard and from where
// (src/campaign/sound.js), and the bots' habit (src/campaign/bot/mole.js). The page itself is measured by
// tools/hudfit.mjs, played by tools/touch-check.mjs and heard through tools/sound-render.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { setLanguage, getLanguage, stringTables } from '../src/i18n.js';
import { storageStandIn, STEP, NORTH, SOUTH } from '../tools/lib/squad-stage.js';
import { withMole, road } from '../tools/lib/mole-stage.js';
import { moleOnMe, moleArc, moleMarkup, plateOf, promptOnMate } from '../src/hud.js';

const { COACH_LINES } = await import('../src/campaign/coach.js');
const { SOUNDS } = await import('../src/audio.js');
const { LIMITS } = await import('../src/campaign/bot/thumbs.js');

const M = CONFIG.campaign.specials.mole;
const R = CONFIG.campaign.rules;
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const row = (phase, whom, more = {}) => ({ phase, whom, left: 1, all: 1, x: 0, z: -10, fromX: 0, fromZ: -13, atX: 0, atZ: 0, ...more });

// ---- the player's screen ---------------------------------------------------------------------------------------

test('told: the ring and the leg are the player\'s own, in the very step the game does it; a companion\'s are not on their screen', () => {
  assert.equal(moleOnMe(null), '');
  assert.equal(moleOnMe(row(null, null)), '');
  assert.equal(moleOnMe(row('dig', 'you')), '', 'it only comes');
  assert.equal(moleOnMe(row('crack', 'you')), 'crack');
  assert.equal(moleOnMe(row('hold', 'you')), 'hold');
  for (const phase of ['up', 'stun', 'down']) assert.equal(moleOnMe(row(phase, 'you')), '', phase);
  assert.equal(moleOnMe(row('crack', 'hui')), '');
  assert.equal(moleOnMe(row('hold', 'hui')), '');
  // Of the real thing: the row the screen reads says so in the step in which the feet are held.
  const s = road();
  s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  s.still();
  s.special.make('mole', 0, -55);
  const seen = [];
  for (let i = 0; i < 20 / STEP && s.phase() !== 'down'; i++) {
    s.step();
    const now = moleOnMe(s.row());
    assert.equal(now === 'hold', s.player.held === true, 'in no step the one without the other');
    if (now !== seen.at(-1)) seen.push(now);
  }
  assert.deepEqual(seen, ['', 'crack', 'hold', '']);
});

test('the arc: from where its heap comes, once that is near; for the player alone; while it holds them only when they look away from it', () => {
  const H = M.hud;
  const at = { x: 0, z: 0, yaw: NORTH };
  assert.equal(moleArc(row('dig', 'you', { z: -(H.from - 0.5) }), at, H), 0, 'straight ahead');
  assert.equal(moleArc(row('dig', 'you', { z: -(H.from + 0.5) }), at, H), null, 'too far off to be told');
  assert.equal(moleArc(row('dig', 'you', { x: 10, z: 0 }), at, H), 90, 'from the right');
  assert.equal(moleArc(row('dig', 'you', { x: 10, z: 0 }), { ...at, yaw: SOUTH }, H), 270, 'and from the left when they have turned round');
  assert.equal(moleArc(row('dig', 'shitou'), at, H), null, 'it comes for somebody else');
  assert.equal(moleArc(row('crack', 'you', { fromX: -3, fromZ: 0 }), at, H), 270, 'the side it came from');
  assert.equal(moleArc(row('hold', 'you', { x: 0, z: -1 }), at, H), null, 'it is before their eyes');
  assert.equal(moleArc(row('hold', 'you', { x: 0, z: -1 }), { ...at, yaw: SOUTH }, H), 180, 'it is behind them');
  assert.equal(moleArc(row('hold', 'hui'), at, H), null);
  assert.equal(moleArc(row('up', 'you'), at, H), null);
  assert.equal(moleArc(null, at, H), null);
  // Steps of the arc, so that the page is not written to in every frame.
  for (let a = 0; a < 6.28; a += 0.05) assert.equal(moleArc(row('dig', 'you', { x: 9 * Math.sin(a), z: -9 * Math.cos(a) }), at, H) % H.step, 0);
});

test('the page: every node the Mole puts there is made with it and has a rule in the page\'s style; nothing of it stands there before one comes', () => {
  const page = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const parts = moleMarkup();
  const all = parts.fx + parts.act + parts.leg;
  for (const id of ['cg-feet', 'cg-burrow', 'cg-held', 'cg-leg', 'cg-held-title', 'cg-held-how', 'cg-held-ring', 'cg-feet-claw']) {
    assert.equal(all.split(`id="${id}"`).length, 2, id);
    assert.ok(!page.includes(`id="${id}"`), `${id} is not in the page from the start`);
  }
  for (const name of ['cg-feet', 'cg-held', 'cg-leg', 'cg-feet-ring', 'cg-feet-out', 'cg-feet-claw', 'cg-mate-leg']) assert.ok(page.includes(`.${name}`), `.${name} has a style`);
  assert.ok(!/NaN|undefined/.test(all));
});

test('a held companion: their plate says so, unless they lie on the ground, and the kick is named with whom it frees', () => {
  const mate = { id: 'zhou', health: 80, down: false, dead: false, boxes: 0, bar: 0, barMax: 30 };
  assert.equal(plateOf({ ...mate }, 100, 0.3).state, 'up');
  assert.equal(plateOf({ ...mate, held: true }, 100, 0.3).state, 'held');
  assert.equal(plateOf({ ...mate, held: true, health: 10 }, 100, 0.3).state, 'held', 'before "hurt"');
  assert.equal(plateOf({ ...mate, held: true, down: true, bar: 9 }, 100, 0.3).state, 'down');
  assert.equal(plateOf({ ...mate, held: true, dead: true }, 100, 0.3).state, 'dead');
  const was = getLanguage();
  try {
    setLanguage('zh');
    assert.equal(promptOnMate('kick', 'zhou'), '帮 老周 踢开地鼠');
    setLanguage('en');
    assert.equal(promptOnMate('kick', 'zhou'), 'Free Lao Zhou');
    assert.equal(promptOnMate('kick', 'you'), '');
  } finally { setLanguage(was); }
});

test('the words: every one in both languages and short; the name is the one that was decided, in the texts and in the sources', () => {
  const tables = stringTables();
  const keys = Object.keys(tables.en).filter((k) => /^campaign\.(mole\.|coach\.mole$|squad\.line\.mole|squad\.use\.kick|squad\.touch\.kick)/.test(k));
  assert.equal(keys.length, 11);
  for (const k of keys) {
    assert.ok(tables.zh[k] && tables.en[k], k);
    assert.ok(tables.en[k].length <= 62 && Array.from(tables.zh[k]).length <= 24, `${k}: a line one can read while running`);
    assert.ok(!/[一-鿿]/.test(tables.en[k]), k);
  }
  assert.match(tables.zh['campaign.mole.hold'], /地鼠/);
  assert.match(tables.en['campaign.mole.hold'], /The Mole/);
  // At most two short clauses, and what to do is one of them.
  assert.equal(tables.zh['campaign.coach.mole'].split(' · ').length, 2);
  assert.equal(tables.en['campaign.coach.mole'].split('. ').length, 2);
  // The first name the design had is nowhere.
  const old = new RegExp(['tun', 'neler'].join(''), 'i');
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of [...walk(path.join(root, 'src')), ...walk(path.join(root, 'tools')), ...walk(path.join(root, 'test')), path.join(root, 'README.md'), path.join(root, 'index.html')]) {
    if (/\.(js|mjs|md|html)$/.test(file)) assert.ok(!old.test(fs.readFileSync(file, 'utf8')), file);
  }
});

// ---- the companions' lines and the first-time line -----------------------------------------------------------------

const lines = (s) => s.of('campaign:squad:say').map((e) => [e.who, e.key.split('.').at(-1), e.about || null]);

test('the companions say it: something comes under the road; who aims at it says so to the player; whom it has is named', () => {
  withMole({ mates: { dodge: 0, kick: 0, late: 99 } }, () => {
    const s = road();
    s.places([0, -44], [-3, -30], [3, -30], [0, -28]);
    s.special.make('mole', 0, -58);
    s.until('hold', 20, () => { s.mates().forEach((m, i) => { m.pos.set([-4, 4, -5][i], 0, [-32, -30, -31][i]); m.vel.set(0, 0, 0); }); });
    assert.ok(lines(s).some(([who, key]) => who === 'shitou' && key === 'mole'), JSON.stringify(lines(s)));
    s.mole().health = 1e6;                             // it outlasts the scene
    s.run(4);
    const said = lines(s).filter(([, key]) => key === 'moleYou');
    assert.equal(said.length, 1, JSON.stringify(lines(s)));
    // One of the three. (Nobody aims at anything, so that it is held for as long as this takes.)
    const t = road();
    t.campaign.part('squad').guns.think = () => ({ target: null, reloading: 0 });
    t.places([0, -28], [-1, -28], [1, -28], [0, -40]);
    t.special.make('mole', 0, -55);
    t.until('hold', 20, () => { t.mates().forEach((m, i) => { m.pos.set([-1, 1, 0][i], 0, [-28, -28, -40][i]); m.vel.set(0, 0, 0); }); });
    t.run(4);
    assert.ok(lines(t).some(([, key, about]) => key === 'moleMate' && about === 'shitou'), JSON.stringify(lines(t)));
    assert.ok(!lines(t).some(([, key]) => key === 'moleYou'), 'nobody tells the player to hold still');
    // "I'll shoot it" waits its turn after another line; when nobody aims at it any more, it is not said.
    const u = road({ seed: 4443 });
    const guns = u.campaign.part('squad').guns;
    const think = guns.think;
    u.places([0, -44], [-3, -30], [3, -30], [0, -28]);
    u.special.make('mole', 0, -52);
    const pin = () => u.mates().forEach((m, i) => { m.pos.set([-4, 4, -5][i], 0, [-32, -30, -31][i]); m.vel.set(0, 0, 0); });
    u.until('hold', 20, pin);
    u.mole().health = 1e6;
    const aims = () => [0, 1, 2].some((i) => guns.of(i).target === u.mole());
    for (let i = 0; i < 60 && !aims(); i++) u.step();
    assert.ok(aims());
    for (let i = 0; i < 90 && u.campaign.part('squadtalk').snapshot().waiting === 0; i++) u.step();
    assert.ok(u.campaign.part('squadtalk').snapshot().waiting > 0 && !lines(u).some(([, key]) => key === 'moleYou'), 'it waits');
    guns.think = () => ({ target: null, reloading: 0 });
    for (const m of [0, 1, 2]) guns.of(m).target = null;
    u.run(5);
    guns.think = think;
    assert.ok(!lines(u).some(([, key]) => key === 'moleYou'), JSON.stringify(lines(u)));
  });
});

test('the first-time line: once, when the heap comes in view or the ground cracks, and never while the player stands in the ring or is held', () => {
  const taught = () => {
    const storage = storageStandIn();
    storage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => id !== 'mole') }));
    return storage;
  };
  const s = road({ storage: taught() });
  s.ctx.hud = { telling: () => false };
  s.places([0, -28], [-1, -28], [1, -28], [0, -40]);
  s.player.yaw = NORTH;
  s.still();
  const told = () => s.of('campaign:coach').filter((e) => e.id === 'mole').length;
  s.run(1);
  assert.equal(told(), 0);
  s.special.make('mole', 0, -58);
  s.until('hold');
  s.run(2);
  assert.equal(told(), 1);
  s.ctx.zombies.remove(s.mole());
  s.step();
  s.mates()[2].pos.set(0, 0, -40);
  s.special.make('mole', 0, -58);
  s.until('hold');
  assert.equal(told(), 1, 'once for a save');
  // The player alone is its victim, looking away: nothing is explained while they have to run or to shoot.
  const t = road({ storage: taught() });
  t.ctx.hud = { telling: () => false };
  t.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  t.player.yaw = SOUTH;
  t.still();
  t.special.make('mole', 0, -55);
  t.until('hold');
  assert.equal(t.of('campaign:coach').filter((e) => e.id === 'mole').length, 0);
  // Nor is anything else of the road: a box in front of them is told of when they are free again.
  const storage = storageStandIn();
  const u = road({ storage });
  let busy = true;                                   // the page has something to say until the ring opens
  u.ctx.hud = { telling: () => busy };
  u.campaign.leave();                                // (the first room has boxes of its own, and told of them)
  storage.setItem('zombie-night:campaign', JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => id !== 'take') }));
  u.start();
  u.open();
  const before = u.of('campaign:coach').length;
  const box = u.campaign.part('items').lying.find((one) => one.kind === 'box' && one.z < -80);
  u.places([box.x, box.z + 3], [box.x, box.z + 15], [box.x, box.z + 15.5], [box.x + 0.5, box.z + 15]);
  u.player.yaw = NORTH;
  u.still();
  u.special.make('mole', box.x, box.z + 6);
  u.until('crack');
  busy = false;
  const taken = () => u.of('campaign:coach').slice(before).filter((e) => e.id === 'take').length;
  u.until('hold');
  u.run(2);
  assert.equal(taken(), 0, 'not in the ring, and not while it has them by the legs');
  u.ctx.zombies.remove(u.mole());
  u.run(3);
  assert.equal(taken(), 1, 'free again');
});

// ---- heard -----------------------------------------------------------------------------------------------------------

/** The sound system's side of a run, that writes down what it is asked for. */
function listen(s) {
  const log = [];
  let n = 0;
  const road = {
    stats: { open: true, bed: '', cues: 0, peakCues: 0, played: 0, dropped: 0, heartHeld: false, gunsNow: 0, peakGuns: 0, guns: 0, gunsDropped: 0, peakOwn: 0, live: 0 },
    open() {}, close() { for (const h of log) h.on = false; }, bed() {}, holdHeart() {}, count: () => 0, follow() {}, gun() {}, reload() {},
    cue(id, params, pos) { const h = { n: ++n, id, params, pos, on: true }; log.push(h); return h; },
    stop(h) { if (h) h.on = false; },
  };
  s.ctx.audio = { road };
  const part = s.campaign.part('sound');
  part.leave();
  part.enter(s.campaign.chapter, {});
  return { log, of: (id) => log.filter((h) => h.id === id), held: () => part.snapshot().held, on: () => log.filter((h) => h.on).length, part };
}

test('heard: the digging where the heap is for as long as it travels, the crack in the ring, the hold where it stands until it lets go', () => {
  const s = road();
  s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  s.still();
  const ear = listen(s);
  s.special.make('mole', 0, -55);
  s.run(0.5);
  assert.deepEqual(ear.held(), ['dig']);
  const dig = ear.of('moleDig')[0];
  const z = s.mole();
  assert.ok(Math.hypot(dig.pos.x - z.pos.x, dig.pos.z - z.pos.z) < M.under + 0.2, 'the place moves with it (the sound system reads it anew in every frame)');
  const was = dig.pos.z;
  s.run(0.5);
  assert.ok(Math.abs(dig.pos.z - was) > 2);
  s.until('crack');
  s.step();
  assert.deepEqual(ear.held(), ['crack']);
  assert.equal(dig.on, false);
  const crack = ear.of('moleCrack')[0];
  assert.deepEqual([crack.params.seconds, crack.pos.x, crack.pos.z], [M.crack, 0, -40]);
  s.until('hold');
  s.step();
  assert.deepEqual(ear.held(), ['hold']);
  assert.equal(ear.of('moleGrab').length, 1);
  s.brain.kick('zhou');
  s.run(0.2);
  assert.deepEqual(ear.held(), []);
  assert.equal(ear.of('moleHold')[0].on, false);
  assert.deepEqual(ear.of('moleOff').map((h) => h.params.kick), [true]);
  // Got away from: it is up with nothing.
  const t = road();
  t.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  t.still();
  const other = listen(t);
  t.special.make('mole', 0, -55);
  t.until('crack');
  t.player.pos.set(0, 0, -36);
  t.until('up');
  assert.deepEqual([other.of('moleUp').length, other.of('moleGrab').length], [1, 0]);
  assert.deepEqual(other.held(), []);
  // Shot dead while it holds: silent at once. A run that ends takes everything with it.
  const v = road();
  v.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  v.still();
  const third = listen(v);
  v.special.make('mole', 0, -55);
  v.until('hold');
  v.run(M.rise + 0.1);
  v.ctx.zombies.damage(v.mole(), 9999, { source: 'squad', who: 'hui', point: v.mole().pos, dir: { x: 0, y: -1, z: 0 } });
  v.step();
  assert.deepEqual(third.held(), []);
  assert.equal(third.of('moleHold')[0].on, false);
  const w = road();
  w.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  w.still();
  const fourth = listen(w);
  w.special.make('mole', 0, -55);
  w.until('hold');
  w.step();
  assert.deepEqual(fourth.held(), ['hold']);
  fourth.part.leave();
  assert.equal(fourth.of('moleHold')[0].on, false);
});

test('heard: every sound of it stands under the guns, is heard from where it is, and the crack over whatever else the mode has to say', () => {
  const ids = ['moleDig', 'moleCrack', 'moleGrab', 'moleUp', 'moleHold', 'moleOff'];
  for (const id of ids) {
    const d = SOUNDS[id];
    assert.ok(d.prio < 9 && d.near > 0 && d.far > d.near, id);
  }
  assert.equal(SOUNDS.moleDig.follow, true, 'the digging moves');
  assert.ok(ids.every((id) => SOUNDS[id].prio <= SOUNDS.moleCrack.prio));
  assert.ok(SOUNDS.moleCrack.floor >= 0.3, 'and is not lost to who has gone a few steps');
});

// ---- the bots ----------------------------------------------------------------------------------------------------------

/** Everybody in Old Street, the player played by a bot, the companions standing where they are put. */
function botRoad(kind, places, options = {}) {
  const s = road({ ...options });
  s.places(...places);
  s.player.yaw = NORTH;
  s.still();
  s.campaign.botKind = kind;
  s.tick = () => { s.campaign.bot(STEP); s.step(); };
  s.play = (phase, most = 20) => { for (let i = 0; i < most / STEP; i++) { if (s.phase() === phase) return i * STEP; s.tick(); } return Infinity; };
  return s;
}
const ALONE = [[0, -40], [-1, -27], [0, -27], [1, -27]];

test('the bots and the ring: a practised player is out of it before it closes; one who needs a second to notice is not, and the idle one never is', () => {
  const meets = (kind, reaction = 0) => {
    const was = CONFIG.campaign.bot.reaction;
    CONFIG.campaign.bot.reaction = reaction;
    try {
      // The bot stands where the ring opens (it would walk on by itself): what is looked at is what it does then.
      const s = botRoad(kind, ALONE);
      const z = s.special.make('mole', 0, -55);
      for (let i = 0; i < 10 / STEP && s.phase() === 'dig'; i++) { s.player.pos.set(0, 0, -40); s.player.vel.set(0, 0, 0); s.tick(); }
      assert.equal(s.phase(), 'crack');
      let first = null;
      let t = 0;
      while (s.phase() === 'crack') { s.tick(); t += STEP; if (first === null && s.campaign.botStats.habit === 'mole') first = t; }
      return { phase: s.phase(), first, away: Math.hypot(s.player.pos.x - 0, s.player.pos.z + 40), z };
    } finally { CONFIG.campaign.bot.reaction = was; }
  };
  const good = meets('shooter');
  assert.equal(good.phase, 'up');
  assert.ok(good.first >= 0.3 - 1e-6 && good.first < 0.3 + 3 * STEP, `it set off after ${good.first} s`);
  assert.ok(good.away > M.escape, `${good.away.toFixed(2)} m`);
  const late = meets('shooter', 1);
  assert.ok(late.first === null || late.first >= 1 - 1e-6);
  assert.equal(meets('idle').first, null);
});

test('the bots, held: they look down at it and shoot it off with one magazine of the pistol, in at most 2.5 s, though it is not before their eyes', () => {
  for (const yaw of [NORTH, SOUTH]) {
    const s = botRoad('shooter', ALONE);
    s.special.make('mole', 0, -55);
    s.until('hold');
    s.player.yaw = yaw;
    s.ctx.debug.god = false;
    let t = 0;
    let shots = 0;
    s.events.on('weapon:fire', () => { shots++; });
    while (s.player.held && t < 9) { s.tick(); t += STEP; }
    assert.deepEqual(s.said('free').map((e) => [e.whom, e.by, e.who]), [['you', 'shot', 'you']]);
    assert.ok(t <= 2.5, `${t.toFixed(2)} s`);
    assert.ok(shots <= s.ctx.weapons.current.def.magSize, `${shots} rounds`);
  }
});

test('the bots and a held companion: near by they go there and stand still beside them, which is the kick; far off they shoot', () => {
  const s = botRoad('shooter', [[0, -28], [-3, -27], [3, -27], [0, -34]]);
  s.special.make('mole', 0, -48);
  s.until('hold');
  let t = 0;
  while (s.said('free').length === 0 && t < 9) { s.tick(); t += STEP; }
  assert.deepEqual(s.said('free').map((e) => [e.whom, e.by, e.who]), [['shitou', 'kick', 'you']]);
  assert.ok(t < 4, `${t.toFixed(2)} s`);
  assert.ok(t > R.kickTime);
  const far = botRoad('shooter', [[0, -28], [-3, -27], [3, -27], [0, -44]]);
  far.special.make('mole', 0, -58);
  far.until('hold');
  t = 0;
  while (far.said('free').length === 0 && t < 9) { far.tick(); t += STEP; }
  assert.deepEqual(far.said('free').map((e) => [e.whom, e.by]), [['shitou', 'shot']]);
});

test('the bots without a Mole: the habit draws nothing and takes no step', () => {
  const s = botRoad('shooter', ALONE);
  for (let i = 0; i < 5 / STEP; i++) { s.tick(); assert.notEqual(s.campaign.botStats.habit, 'mole'); }
  assert.ok(!('mole' in s.campaign.botStats.seconds));
  assert.equal(LIMITS.REACTION, 0.45, 'and the phone player is as late for the ring as for anything');
});
