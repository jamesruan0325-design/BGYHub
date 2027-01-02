// Two chapters in one page (src/campaign/index.js: drop(), chapterOf()), the level's own fields a
// second chapter brings, and what a chapter gives the next: the real modules without a page, as
// test/campaign-rules.test.js has them.
//
// What it pins: one chapter is loaded at a time, and the one that was left is dropped before the
// other is built; every part forgets it, so that nothing of it is left for the collector to keep;
// nothing listens on the bus twice after ten times to and fro; the same chapter again is neither
// left nor built; and which chapter a start is of when it names none. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import v8 from 'node:v8';
import vm from 'node:vm';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createGames } from '../src/games.js';
import { mulberry32 } from '../src/mathutil.js';

const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createPlayer } = await import('../src/player.js');
const { createWeapons } = await import('../src/weapons.js');
const { createZombies } = await import('../src/zombies.js');
const { compileLevel, lintLevel } = await import('../src/campaign/level.js');
const { directorOf } = await import('../src/campaign/pacing.js');
const { LEVEL_YARD: C1 } = await import('../src/campaign/levels/c1-oldstreet.js');
const { LEVEL: C2 } = await import('../src/campaign/levels/c2-willow.js');
const { slope, judge, HEAP } = await import('../tools/chapters.mjs');
const { kitFor } = await import('../src/campaign/checkpoint.js');
const { validateSave } = await import('../src/campaign/save.js');
const { createCampaign, CHAPTERS, FIRST_CHAPTER, nextChapter } = await import('../src/campaign/index.js');

const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
const DT = 1 / 60;

/** The collector, asked for by hand: Node gives it to whoever sets the flag. */
v8.setFlagsFromString('--expose-gc');
const collect = vm.runInNewContext('gc');
const settled = async () => { for (let i = 0; i < 3; i++) { await new Promise((done) => setTimeout(done, 0)); collect(); } };

/** A storage that lasts as long as a scene. */
function storage(start = {}) {
  const data = { ...start };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
}

/** The shared director's table as the game is written, before any chapter was begun here. */
const SHARED = JSON.stringify(CONFIG.campaign.director);

/**
 * A page with the campaign in it: the real player, guns and horde, the arena's materials and lamps
 * for the rest, the game's own order of a step (src/main.js), and a bus that counts who listens.
 */
function page() {
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const moon = new THREE.DirectionalLight();
  moon.position.set(-30, 50, 20);
  const arenaWorld = {
    shared: { materials, lampCount: 6, moon, setLamp() {} },
    colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 }, setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = { now: 0 };
  const on = events.on;
  events.on = (name, fn) => {
    heard.now += 1;
    let off = on(name, fn);
    return () => { if (!off) return; off(); off = null; heard.now -= 1; };
  };
  const said = [];
  for (const name of ['campaign:checkpoint', 'campaign:end', 'campaign:door']) on(name, (e) => said.push([name, { ...e }]));
  const rand = mulberry32(7);
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300), quality: CONFIG.quality.low,
    state: { mode: 'playing' }, debug: { god: true }, rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, reset() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false }, explode: () => {},
    input: { state: {
      moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, jumpPressed: false,
      reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0,
    } },
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const player = createPlayer(ctx);
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  const weapons = createWeapons(ctx);
  ctx.weapons = weapons;
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };       // after the guns: they would warm their shaders on it
  ctx.endRun = () => { ctx.state.mode = 'chapterend'; };
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx));
  const fresh = () => { ctx.zombies.reset(); player.reset(); weapons.reset(); };
  /** A start as main.js makes one: the place, every shared system, then the run. */
  const start = (payload) => { ctx.state.mode = 'playing'; games.enter('campaign'); fresh(); campaign.enter({ game: 'campaign', ...payload }); };
  const steps = (n) => { for (let i = 0; i < n; i++) { player.update(DT); weapons.update(DT); campaign.step(DT); ctx.zombies.update(DT); } };
  const chapters = () => campaign.group.children.filter((o) => o.name !== 'squad:look');
  return { ctx, events, heard, said, player, weapons, games, campaign, start, steps, chapters, title: () => { games.enter('wave'); fresh(); } };
}

/** Two names of one object. (assert.equal would write a whole chapter out on the day they are not, which takes more memory than a machine has.) */
const same = (a, b, why = 'the same object') => assert.ok(a === b, why);

/** Runs a scene with a storage of its own. */
async function stored(data, scene) {
  const was = globalThis.window;
  const kept = storage(data);
  globalThis.window = { localStorage: kept };
  try { return await scene(kept.data); } finally { globalThis.window = was; }
}

/** What a chapter is made of, held so weakly that only the game can keep it. */
function traces(chapter) {
  const { level, world, fields, barrels } = chapter;
  return {
    chapter: new WeakRef(chapter), level: new WeakRef(level), world: new WeakRef(world), fields: new WeakRef(fields), route: new WeakRef(fields.route), barrels: new WeakRef(barrels),
    drum: new WeakRef(barrels.list[0] || barrels.list), wall: new WeakRef(level.colliders[0]), zone: new WeakRef(level.zones[0]), spot: new WeakRef(level.spots.item[0]), lamp: new WeakRef(level.lamps[0]),
    group: new WeakRef(world.group),
  };
}
const alive = (refs) => Object.keys(refs).filter((k) => refs[k].deref() !== undefined);

// ---- one chapter at a time ------------------------------------------------------------------------

test('chapters: a start of the other chapter drops the one that was played before it builds, and gives everything of it back', async () => {
  await stored({}, async () => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.steps(30);
    const c1 = p.campaign.chapter;
    // Everything that holds buffers of the graphics card: the geometries, and the meshes that are drawn many
    // times over (the places and colours of the copies are buffers of the mesh itself).
    const owed = new Map();
    c1.world.group.traverse((o) => {
      if (o.geometry) owed.set(o.geometry, `${o.name || o.type}: its geometry`);
      if (o.isInstancedMesh) owed.set(o, `${o.name || o.type}: the mesh`);
    });
    assert.ok(owed.size > 10);
    for (const one of owed.keys()) one.addEventListener('dispose', () => owed.delete(one));
    let there = null;
    const build = CHAPTERS.c2;
    // What is under the group at the moment the second chapter is compiled: nothing of the first.
    const probe = new Proxy(build, { get(o, k) { if (there === null && k === 'bounds') there = [p.chapters().length, c1.world.group.parent === null, p.campaign.chapter === null]; return o[k]; } });
    CHAPTERS.c2 = probe;
    try { p.start({ chapter: 'c2' }); } finally { CHAPTERS.c2 = build; }
    assert.deepEqual(there, [0, true, true], 'the first is gone before the second is built: never two worlds at once');
    assert.equal(p.campaign.chapter.id, 'c2');
    assert.equal(p.chapters().length, 1);
    same(p.chapters()[0], p.campaign.chapter.world.group);
    assert.deepEqual([...owed.values()], [], 'and what it had on the graphics card is given back');
    const snap = p.campaign.snapshot();
    assert.deepEqual([snap.chapter, snap.state, snap.done, snap.failed], ['c2', 'playing', false, false]);
    same(p.ctx.world, p.campaign.chapter.world);
    same(p.ctx.nav, p.campaign.chapter.fields.bySurvivor[0]);
    same(p.ctx.barrels, p.campaign.chapter.barrels);
    assert.deepEqual([p.player.pos.x, p.player.pos.z], [CHAPTERS.c2.start.x, CHAPTERS.c2.start.z], 'at the start of the second');
    assert.equal(snap.zone, p.campaign.chapter.level.start.zone);
    p.steps(30);
  });
});

test('chapters: nothing of a chapter that was dropped is kept by any part, straight from one to the other and by way of the title', async () => {
  await stored({}, async () => {
    for (const by of ['straight', 'title']) {
      const p = page();
      const visit = (id) => { p.start({ chapter: id }); p.steps(90); return traces(p.campaign.chapter); };
      const first = visit('c1');
      if (by === 'title') { p.title(); assert.equal(p.campaign.chapter.id, 'c1', 'left for the title: it stays, for the next start of it'); }
      const second = visit('c2');
      await settled();
      assert.deepEqual(alive(first), [], `${by}: of chapter 1, after chapter 2 has begun`);
      assert.ok(alive(second).length > 8, 'and this test would see it: the one that is loaded is there');
      if (by === 'title') p.title();
      const third = visit('c1');
      await settled();
      assert.deepEqual(alive(second), [], `${by}: of chapter 2, after chapter 1 has begun again`);
      assert.ok(alive(third).length > 8);
    }
  });
});

test('chapters: ten times to and fro nobody listens twice, and the page holds one chapter', async () => {
  await stored({}, () => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.steps(5);
    const heard = p.heard.now;
    const inScene = p.ctx.scene.children.length;
    for (let round = 1; round <= 10; round++) {
      p.start({ chapter: 'c2' });
      p.steps(5);
      p.start({ chapter: 'c1' });
      p.steps(5);
      assert.equal(p.heard.now, heard, `round ${round}: as many listeners as in the first run`);
      assert.equal(p.chapters().length, 1);
    }
    assert.equal(p.ctx.scene.children.length, inScene, 'and the scene holds as much');
    // A wave's end reaches the drums of the arena and of the chapter that is loaded, and no others.
    p.events.emit('wave:clear', { wave: 1 });
  });
});

test('chapters: a chapter may also be let go from outside, but never the one that is played', async () => {
  await stored({}, async () => {
    const p = page();
    p.start({ chapter: 'c2' });
    p.steps(5);
    const c2 = p.campaign.chapter;
    p.campaign.drop('c2');
    same(p.campaign.chapter, c2, 'it is being played');
    p.campaign.drop('c1');            // never built: nothing to do
    p.title();
    p.campaign.drop('c2');
    assert.deepEqual([p.campaign.chapter === null, p.chapters().length], [true, 0]);
    p.start({ chapter: 'c2' });
    assert.ok(p.campaign.chapter !== c2, 'the next start builds it anew');
    p.steps(5);
    assert.equal(p.campaign.snapshot().state, 'playing');
  });
});

test('chapters: the tool that goes to and fro on the page says which count is not what it was, and how fast the memory grows', () => {
  assert.ok(Math.abs(slope([1, 3, 5, 7]) - 2) < 1e-12);
  assert.deepEqual([slope([4]), slope([])], [0, 0]);
  const at = (buffers, heap) => ({ buffers, worlds: 1, heap });
  // The first reading is not judged: the first start makes what the page needs once.
  assert.deepEqual(judge([at(90, 1), at(100, 9), at(100, 9.1), at(100, 9.2)]).off, []);
  assert.equal(judge([at(90, 1), at(100, 9), at(100, 9.1), at(100, 9.2)]).ok, true);
  const leaks = judge([at(100, 9), at(100, 9), at(102, 9), at(104, 9)]);
  assert.deepEqual([leaks.ok, leaks.off], [false, ['buffers 100 -> 104']]);
  assert.equal(judge([at(100, 9), at(100, 9), at(100, 9 + HEAP), at(100, 9 + 2 * HEAP)]).ok, false, 'half a megabyte a round is too much');
  assert.equal(judge([at(100, 9), at(100, 9)]).ok, false, 'two rounds say nothing');
});

test('chapters: the same chapter again is neither left nor built', async () => {
  await stored({}, () => {
    const p = page();
    for (const id of ['c1', 'c2']) {
      p.start({ chapter: id });
      const c = p.campaign.chapter;
      p.steps(5);
      const left = [];
      for (const part of p.campaign.parts) { const was = part.leave; if (was) part.leave = () => { left.push(part.name); was(); }; }
      // (A chapter with several forms of its ground has another one in a new run: test/campaign-forms.test.js.)
      const again = { chapter: id, resume: !!c.form };
      p.start(again);
      p.start({ chapter: id, resume: true, retry: true });
      same(p.campaign.chapter, c, `${id}: the very same`);
      assert.deepEqual(left, []);
      p.title();
      assert.ok(left.length > 5);
      p.start(again);
      same(p.campaign.chapter, c, `${id}: and after the title`);
    }
  });
});

test('chapters: a start that names none is of the chapter that is loaded for a retry, of the checkpoint for "continue", else of the first', async () => {
  await stored({}, () => {
    const p = page();
    p.start({});
    assert.equal(p.campaign.chapter.id, FIRST_CHAPTER);
    p.start({ chapter: 'c2' });
    assert.equal(p.campaign.stored().chapter, 'c2', 'the start of the second is what storage holds');
    p.start({ resume: true, retry: true });
    assert.equal(p.campaign.chapter.id, 'c2', 'a retry stays where it is');
    p.title();
    const other = page();
    other.start({ resume: true });
    assert.equal(other.campaign.chapter.id, 'c2', '"continue" goes on where the save is');
    other.start({});
    assert.equal(other.campaign.chapter.id, FIRST_CHAPTER);
    assert.throws(() => p.campaign.enter({ chapter: 'c9' }), /no chapter/);
  });
});

// ---- the forms of a chapter's ground (src/campaign/level.js; who has which: src/campaign/checkpoint.js, formFor) ----

/** The pair a run is in, as everybody who asks for it is told. */
const formIn = (p) => {
  const form = p.campaign.snapshot().form;
  assert.deepEqual([p.campaign.chapter.form, p.campaign.chapter.level.form], [form, form]);
  return form;
};
/** Is no field of the one the same as in the other? */
const unlike = (a, b) => a.split('-').every((id, k) => id !== b.split('-')[k]);

test('forms: the first run has the ground as it was, without a number of the run drawn for it; every run that is begun after has other fields, both of them', async () => {
  const drawn = Math.random;
  const seen = new Set();
  try {
    for (let seed = 1; seed <= 4; seed++) {
      await stored({}, (data) => {
        const p = page();
        let asked = 0;
        Math.random = () => { asked += 1; return 0.5; };
        assert.equal(p.campaign.part('checkpoint').formFor('c2', { chapter: 'c2' }), 'a-a');
        assert.equal(asked, 0);
        Math.random = mulberry32(seed);
        p.start({ chapter: 'c2' });
        assert.equal(formIn(p), 'a-a');
        assert.deepEqual([kept(data).form, kept(data).checkpoint.form], ['a-a', 'a-a']);
        let last = 'a-a';
        for (let run = 0; run < 3; run++) {
          if (run === 1) { p.campaign.finish(); p.steps(1); }              // whatever became of the one before
          if (run === 2) p.title();
          p.start({ chapter: 'c2' });
          assert.ok(unlike(formIn(p), last), `${last}, then ${formIn(p)}`);
          assert.deepEqual([kept(data).form, kept(data).checkpoint.form], [formIn(p), formIn(p)]);
          last = formIn(p);
          seen.add(last);
          assert.equal(p.chapters().length, 1);
        }
        // Another visit knows the last one, and the one before it.
        const was = kept(data).formBefore;
        assert.ok(was && unlike(was, last));
        const next = page().campaign.part('checkpoint');
        const all = new Set(Array.from({ length: 80 }, () => next.formFor('c2', { chapter: 'c2' })));
        assert.ok([...all].every((form) => unlike(form, last) && form !== was) && all.size === 3, `${was}, ${last}: ${[...all]}`);
      });
    }
  } finally { Math.random = drawn; }
  assert.ok(seen.size >= 5, [...seen].join(' '));
});

test('forms: no run has the pair of the one before the last one, whether the save keeps it or only the page; a try after a lost one is no new run', async () => {
  const drawn = Math.random;
  try {
    for (const refuses of [false, true]) {
      for (let seed = 1; seed <= 6; seed++) {
        await stored({}, (data) => {
          const set = globalThis.window.localStorage.setItem;
          if (refuses) globalThis.window.localStorage.setItem = () => { throw new Error('full'); };
          try {
            const p = page();
            Math.random = mulberry32(seed);
            const all = [];
            for (let run = 0; run < 7; run++) {
              p.start({ chapter: 'c2' });
              all.push(formIn(p));
              if (run % 2) { p.campaign.fail(); p.steps(1); p.start({ chapter: 'c2', resume: true }); assert.equal(formIn(p), all.at(-1)); }
              if (run > 0) assert.ok(unlike(all[run], all[run - 1]), all.join(' '));
              if (run > 1) assert.notEqual(all[run], all[run - 2], all.join(' '));
            }
            assert.equal(!!data[KEY], !refuses);
          } finally { globalThis.window.localStorage.setItem = set; }
        });
      }
    }
  } finally { Math.random = drawn; }
  // What is no form there is not kept and harms nothing; one that no chapter has is as good as none.
  for (const bad of [null, 5, '', {}, ['b', 'c'], 'z-z', '__proto__']) {
    const save = { v: 1, chapters: {}, checkpoint: null, taught: ['take'], form: 'b-c', formBefore: bad };
    await stored({ [KEY]: JSON.stringify(save) }, (data) => {
      const p = page();
      p.start({ chapter: 'c2' });
      assert.ok(unlike(formIn(p), 'b-c'), JSON.stringify(bad));
      assert.deepEqual([kept(data).form, kept(data).formBefore, kept(data).taught], [formIn(p), 'b-c', ['take']], JSON.stringify(bad));
    });
  }
});

test('forms: who played the chapter before a save kept its form has walked the first: neither of the two runs after that has it again', async () => {
  const drawn = Math.random;
  const old = { v: 1, chapters: { c2: { done: true, lamps: 4, time: 300, best: 300 } }, checkpoint: null, taught: [] };
  try {
    for (const refuses of [false, true]) {
      await stored({}, (data) => {
        const set = globalThis.window.localStorage.setItem;
        const p = page();
        for (let seed = 1; seed <= 30; seed++) {
          data[KEY] = JSON.stringify(old);
          const fresh = seed % 10 === 1 || refuses ? page() : p;             // (a page remembers only what storage did not take)
          if (refuses) globalThis.window.localStorage.setItem = () => { throw new Error('full'); };
          try {
            Math.random = mulberry32(seed);
            const all = [];
            for (let run = 0; run < 2; run++) { fresh.start({ chapter: 'c2' }); all.push(formIn(fresh)); }
            assert.ok(!all.includes('a-a') && unlike(all[0], 'a-a') && unlike(...all), `${refuses} ${seed}: ${all}`);
            if (!refuses) assert.deepEqual([kept(data).form, kept(data).formBefore], [all[1], all[0]]);
          } finally { globalThis.window.localStorage.setItem = set; }
        }
      });
    }
  } finally { Math.random = drawn; }
});

test('forms: a stored place has the ground it was stored in: a retry at once, after a lost try, and in another visit', async () => {
  await stored({}, (data) => {
    CONFIG.campaign.form = 23;
    let p = page();
    try { p.start({ chapter: 'c2' }); } finally { CONFIG.campaign.form = 0; }
    assert.equal(formIn(p), 'b-c');
    const c = p.campaign.chapter;
    p.steps(2);
    assert.ok(p.campaign.part('checkpoint').write('station'));
    assert.equal(kept(data).checkpoint.form, 'b-c');
    for (const payload of [{ resume: true, retry: true }, { resume: true }]) {
      p.start({ chapter: 'c2', ...payload });
      same(p.campaign.chapter, c, 'it is not even built again');
      assert.deepEqual([p.campaign.part('checkpoint').reached, p.campaign.part('checkpoint').beyond], ['station', true]);
    }
    p.campaign.fail();
    p.steps(1);
    p.start({ chapter: 'c2', resume: true });
    same(p.campaign.chapter, c);
    // A start from a stored place is no new run: what was begun last is still that.
    assert.equal(kept(data).form, 'b-c');
    p = page();
    assert.equal(p.campaign.stored().form, 'b-c');
    p.start({ resume: true });
    assert.deepEqual([formIn(p), p.campaign.part('checkpoint').beyond], ['b-c', true]);
    // Begun anew instead, the place goes, and the ground with it.
    p.start({ chapter: 'c2' });
    assert.ok(unlike(formIn(p), 'b-c'));
    assert.equal(kept(data).checkpoint.id, 'start');
  });
});

test('forms: a place that was stored before there were several has the first, and so has one whose form is none; the rest of the save holds', async () => {
  const first = {};
  await stored(first, (data) => { const p = page(); p.start({ chapter: 'c2' }); p.steps(1); p.campaign.part('checkpoint').write('station'); first[KEY] = data[KEY]; });
  const old = JSON.parse(first[KEY]);
  for (const form of [undefined, null, 5, '', 'z-z', 'b', 'b-c-a', {}, ['b', 'c'], 'x'.repeat(99)]) {
    const save = structuredClone(old);
    save.chapters.c1 = { done: true, lamps: 4, time: 900, best: 900, end: 'bus' };
    for (const part of [save, save.checkpoint]) { if (form === undefined) delete part.form; else part.form = form; }
    await stored({ [KEY]: JSON.stringify(save) }, (data) => {
      const p = page();
      assert.equal(p.campaign.stored().id, 'station', `${JSON.stringify(form)}: the place holds`);
      p.start({ resume: true });
      assert.deepEqual([formIn(p), p.campaign.part('checkpoint').reached], ['a-a', 'station'], JSON.stringify(form));
      assert.equal(kept(data).chapters.c1.best, 900);
      // Who was on the way in it has seen the first: the next run has another.
      p.start({ chapter: 'c2' });
      assert.ok(unlike(formIn(p), 'a-a'), formIn(p));
      assert.equal(kept(data).form, formIn(p));
    });
  }
  // The same for somebody who finished it before there were several, and has no place on the way.
  const done = { v: 1, chapters: { c2: { done: true, lamps: 2, time: 700, best: 700 } }, checkpoint: null, taught: [] };
  await stored({ [KEY]: JSON.stringify(done) }, () => { const p = page(); p.start({ chapter: 'c2' }); assert.ok(unlike(formIn(p), 'a-a')); });
  // Who has only chosen it has not been there.
  await stored({ [KEY]: JSON.stringify({ ...done, chapters: {}, pick: 'c2' }) }, () => { const p = page(); p.start({ chapter: 'c2' }); assert.equal(formIn(p), 'a-a'); });
});

test('forms: a chapter that has one only says nothing of it, keeps nothing of it and draws nothing for it; to and fro between the two the second has others each time', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    const begun = () => [p.campaign.snapshot(), p.campaign.chapter.level, kept(data), kept(data).checkpoint].map((o) => 'form' in o);
    assert.deepEqual(begun(), [false, false, false, false]);
    assert.equal(p.campaign.chapter.form, null);
    assert.equal(p.campaign.part('checkpoint').formFor('c1', { chapter: 'c1' }), null);
    p.steps(2);
    const heard = p.heard.now;
    let last = null;
    for (let round = 0; round < 3; round++) {
      p.start({ chapter: 'c2' });
      if (last) assert.ok(unlike(formIn(p), last)); else assert.equal(formIn(p), 'a-a');
      last = formIn(p);
      p.steps(2);
      p.start({ chapter: 'c1' });
      assert.equal('form' in p.campaign.snapshot(), false);
      p.steps(2);
      assert.equal(p.heard.now, heard, 'nobody listens twice');
      assert.equal(p.chapters().length, 1);
    }
  });
});

test('forms: a new run on other ground takes the old one away as another chapter would: every part leaves it, and nobody listens twice', async () => {
  await stored({}, () => {
    const p = page();
    p.start({ chapter: 'c2' });
    p.steps(3);
    const heard = p.heard.now;
    const inScene = p.ctx.scene.children.length;
    for (let round = 0; round < 4; round++) {
      const was = p.campaign.chapter;
      const left = [];
      const undo = p.campaign.parts.map((part) => { const { leave, drop } = part; if (leave) part.leave = () => { left.push(part.name); leave(); }; return () => { part.leave = leave; part.drop = drop; }; });
      p.start({ chapter: 'c2' });
      undo.forEach((back) => back());
      assert.ok(left.length > 5 && p.campaign.chapter !== was);
      same(p.ctx.world, p.campaign.chapter.world);
      same(p.ctx.nav, p.campaign.chapter.fields.bySurvivor[0]);
      same(p.ctx.barrels, p.campaign.chapter.barrels);
      p.steps(3);
      assert.deepEqual([p.heard.now, p.ctx.scene.children.length, p.chapters().length], [heard, inScene, 1]);
      assert.equal(p.campaign.snapshot().state, 'playing');
    }
  });
});

test('forms: where storage takes nothing the page knows the last one, and a retry stays where it is; so it does beside a place of the other chapter', async () => {
  await stored({}, () => {
    globalThis.window.localStorage.setItem = () => { throw new Error('full'); };
    const p = page();
    p.start({ chapter: 'c2' });
    assert.equal(formIn(p), 'a-a');
    p.start({ chapter: 'c2' });
    const second = formIn(p);
    assert.ok(unlike(second, 'a-a'));
    const c = p.campaign.chapter;
    p.start({ chapter: 'c2', resume: true, retry: true });
    same(p.campaign.chapter, c);
    p.campaign.fail();
    p.steps(1);
    p.start({ chapter: 'c2', resume: true });
    same(p.campaign.chapter, c);
    p.start({ chapter: 'c2' });
    assert.ok(unlike(formIn(p), second));
  });
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.steps(1);
    p.campaign.part('checkpoint').write('market');
    p.start({ chapter: 'c2' });
    p.start({ chapter: 'c2' });
    const c = p.campaign.chapter;
    assert.equal(kept(data).checkpoint.chapter, 'c1', 'the place on the way of the first is kept');
    p.start({ chapter: 'c2', resume: true, retry: true });
    same(p.campaign.chapter, c);
  });
});

test('forms: a tool names one by a figure for each field, over whatever the save says; one that there is not is refused', async () => {
  await stored({}, () => {
    const p = page();
    try {
      for (const [figures, form] of [[11, 'a-a'], [23, 'b-c'], [23, 'b-c'], [32, 'c-b'], [13, 'a-c']]) {
        CONFIG.campaign.form = figures;
        p.start({ chapter: 'c2' });
        assert.equal(formIn(p), form);
      }
      CONFIG.campaign.form = 21;
      p.start({ chapter: 'c2', resume: true });
      assert.equal(formIn(p), 'b-a');
      p.start({ chapter: 'c1' });
      assert.equal(p.campaign.chapter.form, null);
      for (const figures of [2, 14, 123]) {
        CONFIG.campaign.form = figures;
        assert.throws(() => p.start({ chapter: 'c2' }), /no form/, String(figures));
      }
    } finally { CONFIG.campaign.form = 0; }
  });
});

// ---- a level's own fields ----------------------------------------------------------------------------

/** The second chapter with a change to a copy of its data. */
const changed = (edit) => { const data = structuredClone(C2); edit(data); return data; };
const refuses = (edit, what) => assert.throws(() => compileLevel(changed(edit)), what);

test('a level\'s own fields: the first chapter has none of the director, the three, the machine and the film; what is not a number, a place or a name of the game is refused', () => {
  const c1 = compileLevel(C1);
  assert.deepEqual([c1.specials, c1.director, c1.mind, c1.film], [null, null, null, null]);
  assert.deepEqual(c1.dig, { from: 'market', never: ['bridge', 'shelterA', 'shelterB', 'yard'] });
  const c2 = compileLevel(C2);
  assert.deepEqual(c2.specials, []);
  assert.equal(c2.zoneAt(c2.mind.x, c2.mind.z).id, c2.mind.zone);
  assert.equal(c2.dig.from, null, 'a level that says nothing of digging: from where the way begins');
  assert.deepEqual(c2.dig.never, C2.zones.filter((z) => z.mood === 'safe').map((z) => z.id), 'and never under a shelter');

  refuses((d) => { d.specials = ['mole', 'wolf']; }, /specials names "wolf"/);
  refuses((d) => { d.specials = 'mole'; }, /specials must be a list/);
  refuses((d) => { d.dig = { from: 'market' }; }, /market/);
  refuses((d) => { d.dig = { never: ['bridge'] }; }, /bridge/);
  refuses((d) => { d.mind = [0]; }, /mind/);
  refuses((d) => { d.events = [...d.events, { id: 'x', kind: 'parade', at: [2, 13] }]; }, /"parade".*gate, bus, gen, show/);
  refuses((d) => { d.events = [...d.events, { id: 'x', kind: 'bus', at: [2, 13] }]; }, /needs seat/);
  refuses((d) => { d.events = [...d.events, { id: 'x', kind: 'bus', at: [2, 13], seat: { x: 0, y: 0, z: 0, yaw: 0 } }]; }, /eye/);
  refuses((d) => { d.endView = { done: { eye: [0, 1, 2], look: [0, 1], sway: 1, period: 1, fov: 60 } }; }, /endView\.done\.look/);
  refuses((d) => { d.endView = { done: { eye: [0, 1, 2], look: [0, 1, 0], sway: 1, period: 1 } }; }, /endView\.done needs fov/);
});

test('a level\'s own fields: a number of the director that the shared table does not have, or has in another form, is an error of the level', () => {
  refuses((d) => { d.director = { quite: { length: [1, 2] } }; }, /director\.quite is not a number of the director/);
  refuses((d) => { d.director = { quiet: { len: [1, 2] } }; }, /director\.quiet\.len is not/);
  refuses((d) => { d.director = { quiet: { length: 5 } }; }, /director\.quiet\.length must be a list of 2/);
  refuses((d) => { d.director = { quiet: { length: [5, Infinity] } }; }, /director\.quiet\.length must be a list of 2/);
  refuses((d) => { d.director = { quiet: { dwell: Infinity } }; }, /director\.quiet\.dwell must be a number/);
  refuses((d) => { d.director = { quiet: 5 }; }, /director\.quiet must be \{name/);
  refuses((d) => { d.director = { tide: { squad: { pulse: [8] } } }; }, /director\.tide\.squad\.pulse must be a number/);
});

test('a level\'s own fields: a chapter has a beginning, called so and in the zone where one stands first, and the place at the machine is a place to stand', () => {
  const errors = (edit) => lintLevel({ ...changed(edit), forms: undefined }).errors;      // (its forms: test/campaign-forms.test.js)
  assert.deepEqual(errors(() => {}), []);
  const none = errors((d) => { d.checkpoints = d.checkpoints.filter((c) => c.id !== 'start'); });
  assert.equal(none.length, 1);
  assert.match(none[0], /rule 9: no checkpoint is called "start": "station" at .* would be taken for the chapter's beginning/);
  const away = errors((d) => { d.checkpoints.find((c) => c.id === 'start').at = [...d.checkpoints.find((c) => c.id !== 'start').at]; });
  assert.ok(away.some((e) => /rule 9: .*another zone/.test(e)), away.join('\n'));
  const walled = errors((d) => { d.mind = [-7.9, -338]; const b = d.solids[0]; d.mind = [(b.x !== undefined ? b.x : (b.r[0] + b.r[2]) / 2), (b.z !== undefined ? b.z : (b.r[1] + b.r[3]) / 2)]; });
  assert.ok(walled.some((e) => /the place at the machine \(mind\)/.test(e)), walled.join('\n'));
});

test('the director of a chapter: the level\'s numbers lie over the shared table, which is never written to; without any it is the table itself', () => {
  const D = CONFIG.campaign.director;
  assert.equal(directorOf(compileLevel(C1), D), D);
  assert.equal(directorOf(null, D), D);
  const own = directorOf(compileLevel(C2), D);
  const at = (o, path) => path.split('.').reduce((v, k) => v[k], o);
  const names = (o, path = '') => Object.keys(o).flatMap((k) => (o[k] !== null && typeof o[k] === 'object' && !Array.isArray(o[k]) ? names(o[k], `${path}${k}.`) : [`${path}${k}`]));
  const mine = names(C2.director);
  assert.ok(mine.length > 8);
  for (const path of names(D)) {
    if (mine.includes(path)) assert.deepEqual(at(own, path), at(C2.director, path), path);
    else assert.equal(at(own, path), at(D, path), path);
  }
  assert.equal(own.strain, D.strain, 'what the level does not name is the same object');
  assert.equal(JSON.stringify(D), SHARED, 'by this and by every chapter that was begun before');
});

test('the director of a chapter: it goes by the chapter\'s own numbers in the second and by the shared table in the first, whichever was played before', async () => {
  await stored({}, () => {
    const D = CONFIG.campaign.director;
    const before = JSON.stringify(D);
    const p = page();
    const road = () => p.campaign.part('road');
    p.start({ chapter: 'c1' });
    assert.equal(road().table, D);
    p.start({ chapter: 'c2' });
    assert.deepEqual(road().table.quiet.length, C2.director.quiet.length);
    const director = () => road().director.snapshot();
    p.steps(2);
    assert.equal(director().stateLength, C2.director.quiet.length[0], 'the first Quiet does not end');
    // Two minutes at one place: chapter 1's director would have come for who stands so long (quiet.dwell).
    for (let i = 0; i < 120; i++) { p.campaign.step(1); p.ctx.zombies.reset(); }
    assert.deepEqual([director().state, director().tides.length], ['quiet', 0]);
    p.start({ chapter: 'c1' });
    p.steps(2);
    assert.equal(road().table, D);
    assert.ok(director().stateLength < 1000, `nothing of the second is left in it: ${director().stateLength}`);
    assert.equal(JSON.stringify(D), before);
  });
});

test('the three of a chapter: none is planned, made, stored or shown where the level lets none come, and only those it names where it names some', async () => {
  await stored({}, (data) => {
    const p = page();
    const three = () => p.campaign.snapshot().specials;
    const kept = () => JSON.parse(data['zombie-night:campaign']).checkpoint;
    p.start({ chapter: 'c1' });
    assert.equal(three().on, true);
    assert.deepEqual(Object.keys(kept().specials).sort(), ['gong', 'mole', 'snuffer']);
    p.start({ chapter: 'c2' });
    assert.deepEqual(three(), { on: false, mole: null, gong: null, snuffer: null });
    assert.equal(kept().specials, undefined);
    assert.equal(p.campaign.part('specials').make('mole', 2, 0), null);
    assert.equal(p.campaign.part('specials').call('snuffer', 'station'), false);
    C2.specials.push('mole');
    try {
      p.start({ chapter: 'c1' });
      p.start({ chapter: 'c2' });
      assert.ok(three().on && three().mole && three().mole.made === 0 && !three().gong && !three().snuffer, JSON.stringify(three()));
      assert.deepEqual(Object.keys(kept().specials), ['mole']);
    } finally { C2.specials.length = 0; }
    p.start({ chapter: 'c1' });
    assert.ok(three().mole && three().gong && three().snuffer);
  });
});

// ---- what a chapter gives the next, and the one place that is stored ---------------------------------

const KEY = 'zombie-night:campaign';
const kept = (data) => JSON.parse(data[KEY]);
const HELD = (p) => p.weapons.slots.filter((w) => w.unlocked).map((w) => [w.id, w.mag, w.reserve]);
const W = CONFIG.weapons;
const full = (...ids) => ids.map((id) => [id, W[id].magSize, W[id].reserveStart]);

test('the kit: the second chapter is begun with three loaded guns, two grenades and a medicine box, the submachine gun in the hand; the first with what it always was', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    assert.deepEqual(HELD(p), full('pistol'));
    assert.equal(p.campaign.part('checkpoint').kit, null);
    assert.equal(p.campaign.part('checkpoint').armed, null);
    p.start({ chapter: 'c2' });
    assert.deepEqual(HELD(p), full('pistol', 'shotgun', 'smg'));
    assert.deepEqual([p.weapons.current.id, p.weapons.grenades, p.campaign.part('survivor').boxes, p.player.health], ['smg', 2, 1, 100]);
    assert.deepEqual(p.campaign.part('checkpoint').kit.added, { guns: [], grenades: 0, boxes: 0 }, 'nothing on top, and nothing to say');
    assert.deepEqual(kept(data).checkpoint.weapons.guns.map((g) => g.id), ['pistol', 'shotgun', 'smg'], 'the stored beginning has it');
    assert.equal(kept(data).checkpoint.survivors[0].boxes, 1);
    assert.ok(p.campaign.part('items').lying.some((t) => t.kind === 'gun' && t.gun === 'rifle'), 'the rifle lies at the sheds');
    p.start({ chapter: 'c1' });
    assert.deepEqual(HELD(p), full('pistol'), 'and the first is as it was');
    assert.equal(p.campaign.part('survivor').boxes, 0);
  });
});

test('what is carried: the last finished run of the first chapter adds its other guns, and grenades where it had more; it takes nothing away, and a try taken up again has what was given', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    for (const id of ['rifle', 'smg', 'launcher']) p.weapons.unlock(id);
    const slot = (id) => p.weapons.slots.find((w) => w.id === id);
    slot('rifle').reserve = 7;           // fired nearly empty: the reserve is the one it is found with
    slot('rifle').mag = 1;
    slot('launcher').reserve = 9;        // more than it is found with: that is kept
    slot('smg').reserve = 0;
    p.weapons.addGrenades(1);
    p.steps(2);
    const mates = p.ctx.survivors.slice(1);
    mates.find((m) => m.id === 'hui').alive = false;
    p.campaign.finish();
    p.steps(1);
    const carry = kept(data).carry;
    assert.deepEqual([carry.from, carry.grenades, carry.boxes], ['c1', 3, 0]);
    assert.deepEqual(carry.guns.map((g) => [g.id, g.reserve]), [['pistol', null], ['smg', 0], ['rifle', 7], ['launcher', 9]]);
    assert.ok(carry.left.includes('hui'), 'who did not arrive');

    const next = page();
    next.start({ chapter: 'c2' });
    assert.deepEqual(HELD(next).map((g) => g[0]).sort(), ['launcher', 'pistol', 'rifle', 'shotgun', 'smg']);
    const has = (id) => HELD(next).find((g) => g[0] === id).slice(1);
    assert.deepEqual([has('rifle'), has('launcher'), has('smg')], [[W.rifle.magSize, W.rifle.reserveStart], [W.launcher.magSize, 9], [W.smg.magSize, W.smg.reserveStart]]);
    assert.equal(next.weapons.grenades, 3);
    assert.equal(next.campaign.part('survivor').boxes, 1);
    const kit = next.campaign.part('checkpoint').kit;
    assert.deepEqual([kit.added, kit.left], [{ guns: ['rifle', 'launcher'], grenades: 3, boxes: 0 }, carry.left]);
    assert.equal(next.campaign.part('items').lying.some((t) => t.kind === 'gun' && t.gun === 'rifle'), false, 'a gun that is carried lies nowhere');
    // Fired, thrown and lost: the beginning is stored with what was given, and gives it again.
    next.weapons.slots.find((w) => w.id === 'launcher').reserve = 0;
    next.weapons.grenades -= 2;
    next.campaign.fail();
    next.steps(1);
    next.start({ chapter: 'c2', resume: true });
    assert.deepEqual([has('launcher')[1], next.weapons.grenades, next.campaign.part('survivor').boxes, next.campaign.part('checkpoint').kit], [9, 3, 1, null]);
    // The first chapter does not read it.
    next.start({ chapter: 'c1' });
    assert.deepEqual(HELD(next), full('pistol'));
    // The next finished run of the first chapter is the one that counts, whatever the last one had.
    next.steps(1);
    next.campaign.finish();
    next.steps(1);
    assert.deepEqual(kept(data).carry.guns.map((g) => g.id), ['pistol']);
    // The second chapter hands nothing on: nothing comes after it.
    next.start({ chapter: 'c2' });
    assert.deepEqual(HELD(next), full('pistol', 'shotgun', 'smg'));
    next.weapons.unlock('sniper');
    next.campaign.finish();
    next.steps(1);
    assert.deepEqual(kept(data).carry.guns.map((g) => g.id), ['pistol']);
    assert.deepEqual([kept(data).chapters.c2.done, kept(data).chapters.c1.done], [true, true], 'a record for each');
  });
});

test('what is carried: for any store of the first chapter the second begins with at least its own kit, and never with more than can be carried', () => {
  const carry = { from: 'c1', guns: [{ id: 'sniper', mag: 0, reserve: 99999 }, { id: 'cannon', mag: 1, reserve: 1 }, { id: 'shotgun', mag: 0, reserve: 60 }, { id: 'sniper', mag: 1, reserve: 1 }], grenades: 90, boxes: 9, left: ['zhou'] };
  const before = JSON.stringify(carry);
  const kit = kitFor('c2', carry);
  assert.deepEqual(kit.weapons.guns, [
    { id: 'pistol', mag: W.pistol.magSize, reserve: null }, { id: 'shotgun', mag: W.shotgun.magSize, reserve: W.shotgun.reserveStart },
    { id: 'smg', mag: W.smg.magSize, reserve: W.smg.reserveStart }, { id: 'sniper', mag: W.sniper.magSize, reserve: W.sniper.reserveMax },
  ], 'a gun this build does not have, and one named twice, are passed over');
  assert.deepEqual([kit.weapons.grenades, kit.boxes, kit.added], [CONFIG.grenade.max, CONFIG.campaign.rules.box.carry, { guns: ['sniper'], grenades: CONFIG.grenade.max, boxes: 0 }]);
  assert.equal(JSON.stringify(carry), before);
  const poor = kitFor('c2', { from: 'c1', guns: [], grenades: 0, boxes: 0, left: [] });
  assert.deepEqual([poor.weapons, poor.boxes], [kitFor('c2', null).weapons, kitFor('c2', null).boxes], 'somebody who arrived with nothing has the kit');
  assert.equal(kitFor('c2', { from: 'c1', guns: [], grenades: 1, boxes: 0, left: [] }).weapons.grenades, 2, 'and so has somebody who had fewer than it holds');
  assert.equal(kitFor('c1', carry), null);
  assert.deepEqual([nextChapter('c1'), nextChapter('c2'), nextChapter('c9')], ['c2', null, null]);
});

test('what is carried is believed whole or not at all, and a save without it, or with a damaged one, is a whole save', () => {
  const good = { from: 'c1', guns: [{ id: 'rifle', mag: 3, reserve: 40 }], grenades: 3, boxes: 1, left: ['hui'] };
  const save = (carry) => validateSave({ v: 1, chapters: { c1: { done: true, lamps: 3, time: 400, best: 390, end: 'bus' } }, checkpoint: null, taught: ['move'], carry });
  assert.deepEqual(save(good).carry, good);
  assert.equal('carry' in save(undefined), false);
  assert.deepEqual(save({ ...good, extra: 1 }).carry, good, 'what it does not know is left out');
  const damaged = [null, 5, [], {}, { ...good, from: 7 }, { ...good, guns: null }, { ...good, guns: [{ id: 'rifle', mag: -1, reserve: 3 }] }, { ...good, guns: [{ id: 'rifle', mag: 1 }] },
    { ...good, grenades: 1.5 }, { ...good, boxes: '1' }, { ...good, left: 'hui' }, { ...good, left: '' }, { ...good, left: undefined }, { ...good, left: { 0: 'hui', length: 1 } }, { ...good, left: ['hui', 'hui'] }, { ...good, left: ['nobody'] }];
  for (const one of damaged) {
    const read = save(one);
    assert.equal('carry' in read, false, JSON.stringify(one));
    assert.deepEqual([read.chapters.c1.best, read.taught], [390, ['move']]);
  }
});

test('one place is stored: the beginning of a chapter does not take the place of another one\'s place on the way; a place of its own does, and so does a beginning over a beginning', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.campaign.part('checkpoint').write('market');
    p.said.length = 0;
    p.start({ chapter: 'c2' });
    p.steps(5);
    assert.deepEqual([kept(data).checkpoint.chapter, kept(data).checkpoint.id], ['c1', 'market']);
    const told = p.said.filter(([name]) => name === 'campaign:checkpoint').map(([, e]) => [e.id, e.how, e.stored]);
    assert.deepEqual(told, [['start', 'start', false]]);
    // A try of the second that is lost there begins at its beginning, and leaves the first one's count alone.
    p.campaign.fail();
    p.steps(1);
    assert.deepEqual([p.campaign.stored().chapter, kept(data).checkpoint.tally.retries], ['c1', 0]);
    p.start({ chapter: 'c2', resume: true });
    assert.deepEqual([p.campaign.chapter.id, p.campaign.snapshot().checkpoint.reached, p.campaign.snapshot().checkpoint.resumed], ['c2', 'start', false]);
    assert.deepEqual(HELD(p), full('pistol', 'shotgun', 'smg'), 'with its kit');
    // "Continue" is still the market.
    p.start({ resume: true });
    assert.deepEqual([p.campaign.chapter.id, p.campaign.snapshot().checkpoint.reached], ['c1', 'market']);
    // The first place of its own is stored over it.
    p.start({ chapter: 'c2' });
    const station = p.campaign.chapter.level.checkpoints.find((c) => c.id !== 'start');
    assert.equal(p.campaign.part('checkpoint').write(station.id), true);
    assert.deepEqual([kept(data).checkpoint.chapter, kept(data).checkpoint.id], ['c2', station.id]);
    // The other way about it is the same; and a beginning gives way to a beginning.
    p.start({ chapter: 'c1' });
    assert.equal(kept(data).checkpoint.chapter, 'c2');
    p.start({ chapter: 'c2' });
    assert.deepEqual([kept(data).checkpoint.chapter, kept(data).checkpoint.id], ['c2', 'start'], 'its own, begun again');
    p.start({ chapter: 'c1' });
    assert.deepEqual([kept(data).checkpoint.chapter, kept(data).checkpoint.id], ['c1', 'start']);
  });
});

test('one place is stored: a try that is lost where no place of its chapter can be kept is counted all the same, and its falls, until the chapter is begun anew', async () => {
  const refuses = new Proxy({}, { get: () => () => { throw new Error('no room'); } });
  for (const room of ['the place of the other chapter', 'no storage']) {
    await stored({}, (data) => {
      if (room === 'no storage') globalThis.window = { localStorage: refuses };
      const p = page();
      const tally = () => { const s = p.campaign.part('checkpoint'); return [s.retries, p.campaign.snapshot().checkpoint.downsAll]; };
      let result = null;
      p.ctx.endRun = (e) => { p.ctx.state.mode = 'chapterend'; result = e; };
      const end = () => [result.retries, result.downsAll];
      /** The player goes down once in this try. */
      const fall = () => { p.ctx.debug.god = false; p.player.damage(1e9, null, {}); p.ctx.debug.god = true; p.steps(1); };
      p.start({ chapter: 'c1' });
      if (room !== 'no storage') p.campaign.part('checkpoint').write('market');
      p.start({ chapter: 'c2' });
      p.steps(5);
      assert.deepEqual(tally(), [0, 0], room);
      fall();
      p.campaign.fail();
      p.steps(1);
      assert.deepEqual(end(), [0, 1], 'the try that is lost was the first');
      p.start({ chapter: 'c2', resume: true });
      assert.deepEqual(tally(), [1, 1]);
      p.steps(5);
      // Given up for its place: that is a retry too, and the fall in it is not lost.
      fall();
      p.start({ chapter: 'c2', resume: true, retry: true });
      assert.deepEqual(tally(), [2, 2]);
      p.steps(5);
      if (room !== 'no storage') {
        // A place of its own takes the count with it, and storage counts on from there.
        const station = p.campaign.chapter.level.checkpoints.find((c) => c.id !== 'start');
        p.campaign.part('checkpoint').write(station.id);
        assert.deepEqual([kept(data).checkpoint.tally.retries, kept(data).checkpoint.tally.downsAll], [2, 2]);
        p.campaign.fail();
        p.steps(1);
        p.start({ chapter: 'c2', resume: true });
        assert.deepEqual([tally(), kept(data).checkpoint.tally.retries], [[3, 2], 3], 'once, not twice');
        p.steps(5);
      }
      const was = tally();
      p.campaign.finish();
      p.steps(1);
      assert.deepEqual(end(), was, 'and the result says so');
      p.start({ chapter: 'c2' });
      p.campaign.fail();
      p.steps(1);
      // Begun anew, and the other chapter: neither has anything of it.
      p.start({ chapter: 'c2' });
      assert.deepEqual(tally(), [0, 0]);
      p.steps(1);
      p.campaign.fail();
      p.steps(1);
      p.start({ chapter: 'c2', resume: true });
      assert.deepEqual(tally(), [1, 0], 'one try is lost since it was begun anew');
      p.steps(1);
      p.start({ chapter: 'c1', resume: true });
      assert.deepEqual(tally(), [0, 0]);
    });
  }
});

// ---- how many were disturbed -----------------------------------------------------------------------------

/** One who watches stands far before the player and is hit: the player has disturbed them. */
function disturb(p) {
  const z = p.ctx.zombies.spawn('walker', p.player.pos.x + 12, p.player.pos.z, undefined, { rise: false, dormant: true, quiet: true });
  p.campaign.part('film').seat(z);
  p.steps(1);
  p.ctx.zombies.damage(z, 1e6, { source: 'bullet' });
}
const DISTURBED = (p) => p.campaign.snapshot().film.disturbed;
/** The result of a run of the second chapter as the screen gets it, and what is kept of the chapter. */
function finished(p, data) {
  let result = null;
  p.ctx.endRun = (e) => { p.ctx.state.mode = 'chapterend'; result = e; };
  p.campaign.finish();
  p.steps(1);
  return [result.disturbed, result.fewest, kept(data).chapters.c2.disturbed, p.campaign.record('c2').disturbed];
}

test('whom the player has disturbed: kept with the place, taken up again from there by a retry and by "continue", told by the result beside the fewest before it, and kept as the fewest; alone as with three', async () => {
  const size = CONFIG.campaign.squad.size;
  for (const four of [true, false]) {
    CONFIG.campaign.squad.size = four ? 4 : 1;
    try {
      await stored({}, (data) => {
        const p = page();
        p.start({ chapter: 'c2' });
        p.steps(5);
        assert.equal('disturbed' in kept(data).checkpoint, false, 'a beginning needs no number');
        disturb(p);
        disturb(p);
        assert.equal(DISTURBED(p), 2);
        const station = p.campaign.chapter.level.checkpoints.find((c) => c.id !== 'start').id;
        p.campaign.part('checkpoint').write(station);
        assert.equal(kept(data).checkpoint.disturbed, 2);
        // What happens after it belongs to the try that is lost.
        disturb(p);
        assert.equal(DISTURBED(p), 3);
        p.campaign.fail();
        p.steps(1);
        assert.equal(kept(data).checkpoint.disturbed, 2);
        p.start({ chapter: 'c2', resume: true });
        assert.equal(DISTURBED(p), 2);
        p.steps(5);
        // The page is opened again.
        const q = page();
        q.start({ resume: true });
        assert.equal(DISTURBED(q), 2);
        q.steps(5);
        disturb(q);
        assert.deepEqual(finished(q, data), [3, null, 3, 3], 'the first number there is');
        // Begun anew it is none, and that is the record.
        q.start({ chapter: 'c2' });
        q.steps(5);
        assert.equal(DISTURBED(q), 0);
        assert.equal('disturbed' in kept(data).checkpoint, false, 'nor has the one before left its own there');
        assert.deepEqual(finished(q, data), [0, 3, 0, 0]);
        q.start({ chapter: 'c2' });
        q.steps(5);
        disturb(q);
        assert.deepEqual(finished(q, data), [1, 0, 0, 0], 'a worse one leaves it');
      });
    } finally { CONFIG.campaign.squad.size = size; }
  }
});

test('whom the player has disturbed: a run from a place that an older version stored has no number, and its result none; the best that is kept stays', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c2' });
    p.steps(5);
    disturb(p);
    assert.deepEqual(finished(p, data), [1, null, 1, 1]);
    p.start({ chapter: 'c2' });
    p.campaign.part('checkpoint').write(p.campaign.chapter.level.checkpoints.find((c) => c.id !== 'start').id);
    const old = kept(data);
    delete old.checkpoint.disturbed;
    data[KEY] = JSON.stringify(old);
    const q = page();
    q.start({ resume: true });
    q.steps(5);
    assert.equal(DISTURBED(q), null);
    // A place passed from there on does not pretend to know either.
    q.campaign.part('checkpoint').write(q.campaign.chapter.level.checkpoints.at(-1).id);
    assert.equal('disturbed' in kept(data).checkpoint, false);
    assert.deepEqual(finished(q, data), [undefined, undefined, 1, 1]);
  });
});

test('whom the player has disturbed: the first chapter knows nothing of it, in its places, in its result and in what is kept', async () => {
  await stored({}, (data) => {
    const p = page();
    let result = null;
    p.ctx.endRun = (e) => { p.ctx.state.mode = 'chapterend'; result = e; };
    p.start({ chapter: 'c1' });
    p.campaign.part('checkpoint').write('market');
    assert.equal(data[KEY].includes('disturbed'), false);
    p.campaign.finish();
    p.steps(1);
    assert.equal('disturbed' in result || 'fewest' in result, false);
    assert.equal(data[KEY].includes('disturbed'), false);
    assert.deepEqual(Object.keys(p.campaign.record('c1')), ['done', 'best', 'lamps']);
  });
});

// ---- saves of the previews -------------------------------------------------------------------------------

// test/saves/preview-1.json to preview-6.json: a save of each preview, written by that preview's own
// modules (commits b75bf60, 2678e9e, 1dd45b7, 53ca5f1, a283884, f1ac178) in Node, its bot at the
// controls, seed 5: the chapter finished once and played again as far as the market's north door.
const PREVIEWS = [1, 2, 3, 4, 5, 6].map((n) => ({ n, raw: fs.readFileSync(new URL(`./saves/preview-${n}.json`, import.meta.url), 'utf8').trim() }));

for (const { n, raw } of PREVIEWS) {
  test(`a save of preview ${n} goes on in the first chapter, and is kept while the second is begun`, async () => {
    const was = JSON.parse(raw);
    assert.deepEqual([was.v, was.checkpoint.chapter, was.checkpoint.id, was.chapters.c1.done, 'carry' in was], [1, 'c1', 'market', true, false]);
    await stored({ [KEY]: raw }, (data) => {
      const p = page();
      const offer = p.campaign.stored();
      assert.deepEqual([offer.chapter, offer.id, offer.beyond], ['c1', 'market', true]);
      // The second chapter begins with its kit and takes nothing from this save.
      p.start({ chapter: 'c2' });
      p.steps(5);
      assert.deepEqual(HELD(p), full('pistol', 'shotgun', 'smg'));
      assert.deepEqual(p.campaign.part('checkpoint').kit.left, []);
      assert.deepEqual(kept(data).checkpoint, validateSave(was).checkpoint, 'nothing of the place has changed');
      // Continue.
      p.start({ resume: true, chapter: offer.chapter });
      const s = p.campaign.snapshot();
      assert.deepEqual([p.campaign.chapter.id, s.checkpoint.reached, s.checkpoint.resumed, s.clock], ['c1', 'market', true, was.checkpoint.time]);
      assert.deepEqual(HELD(p).map((g) => g[0]).sort(), was.checkpoint.weapons.guns.map((g) => g.id).sort());
      assert.ok(Math.hypot(p.player.pos.x - p.campaign.chapter.level.checkpoints.find((c) => c.id === 'market').x, p.player.pos.z - p.campaign.chapter.level.checkpoints.find((c) => c.id === 'market').z) < 6);
      p.steps(5);
      // Lost there: this build writes it, under the same version, with one retry more.
      p.campaign.fail();
      p.steps(1);
      const now = kept(data);
      assert.deepEqual([now.v, now.checkpoint.id, now.checkpoint.tally.retries, 'carry' in now], [1, 'market', was.checkpoint.tally.retries + 1, false]);
      assert.deepEqual(now.taught.slice(0, was.taught.length), was.taught, 'what was told stays told');
      assert.equal(now.chapters.c1.time, was.chapters.c1.time);
      p.start({ resume: true, chapter: 'c1' });
      p.campaign.finish();
      p.steps(1);
      assert.equal(kept(data).carry.from, 'c1', 'and the chapter finished from it hands on what it had');
    });
  });
}

// test/saves/preview-7.json: a save of the seventh, by its own modules (commit e4b792b) in the same way: both chapters
// finished once, and the second walked again as far as the village.
test('a save of preview 7 goes on in the second chapter at the village: everything of it is there, and how many were disturbed on the way is not known', async () => {
  const raw = fs.readFileSync(new URL('./saves/preview-7.json', import.meta.url), 'utf8').trim();
  const was = JSON.parse(raw);
  assert.deepEqual([was.v, was.checkpoint.chapter, was.checkpoint.id, raw.includes('disturbed')], [1, 'c2', 'village', false]);
  assert.deepEqual(validateSave(was), was, 'this build reads every field of it');
  await stored({ [KEY]: raw }, (data) => {
    const p = page();
    assert.equal(p.campaign.picked(), 'c2');
    assert.deepEqual(p.campaign.record('c2'), { done: true, best: was.chapters.c2.best, lamps: 4 });
    const offer = p.campaign.stored();
    assert.deepEqual([offer.chapter, offer.id, offer.beyond, offer.time], ['c2', 'village', true, was.checkpoint.time]);
    p.start({ resume: true, chapter: offer.chapter });
    const s = p.campaign.snapshot();
    assert.deepEqual([s.checkpoint.reached, s.checkpoint.resumed, s.clock, s.film.disturbed], ['village', true, was.checkpoint.time, null]);
    assert.deepEqual(HELD(p).map((g) => g[0]).sort(), was.checkpoint.weapons.guns.map((g) => g.id).sort());
    p.steps(5);
    p.campaign.fail();
    p.steps(1);
    assert.deepEqual([kept(data).checkpoint.id, kept(data).checkpoint.tally.retries, 'disturbed' in kept(data).checkpoint], ['village', was.checkpoint.tally.retries + 1, false]);
    p.start({ resume: true, chapter: 'c2' });
    p.steps(5);
    assert.deepEqual(finished(p, data), [undefined, undefined, undefined, undefined], 'no number, and none is made up');
    assert.deepEqual([kept(data).chapters.c2.done, kept(data).chapters.c2.lamps, kept(data).checkpoint], [true, 4, null]);
    // The next one is walked from the beginning, and has one.
    p.start({ chapter: 'c2' });
    p.steps(5);
    assert.deepEqual(finished(p, data), [0, null, 0, 0]);
  });
});

test('the chapter the title chooses: the first on a fresh page, the one after it for whoever finished it, else the last that was chosen or begun; only a change is written', async () => {
  const bus = { done: true, lamps: 3, time: 500, best: 500, end: 'bus' };
  await stored({}, (data) => {
    const p = page();
    assert.equal(p.campaign.picked(), 'c1');
    // A first run of the first chapter writes nothing about a choice: the save is what it was before there were two.
    p.start({ chapter: 'c1' });
    assert.equal('pick' in kept(data), false);
    // It is finished: the title chooses the one after it.
    p.campaign.finish();
    p.steps(1);
    assert.equal(p.campaign.picked(), 'c2');
    assert.equal(kept(data).pick, 'c2');
    // The first is walked again: whoever leaves it finds it chosen.
    p.start({ chapter: 'c1' });
    assert.equal(p.campaign.picked(), 'c1');
    // The switch: a choice is kept, one that is no chapter is not.
    assert.equal(p.campaign.choose('c2'), true);
    assert.equal(p.campaign.choose('c9'), false);
    assert.equal(p.campaign.picked(), 'c2');
    p.start({ chapter: 'c2' });
    p.campaign.finish();
    p.steps(1);
    assert.equal(p.campaign.picked(), 'c2', 'the last one has none after it');
    // Each chapter has its record.
    assert.deepEqual([p.campaign.record('c1').done, p.campaign.record('c2').done], [true, true]);
  });
  const save = (more) => ({ 'zombie-night:campaign': JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: [], ...more }) });
  // A save of a preview says nothing of a choice; one that names what this build does not have says nothing either.
  for (const [more, want] of [[{}, 'c1'], [{ chapters: { c1: bus } }, 'c2'], [{ chapters: { c1: { ...bus, end: undefined } } }, 'c1'], [{ chapters: { c1: bus }, pick: 'c1' }, 'c1'], [{ pick: 'c9' }, 'c1'], [{ pick: 7 }, 'c1'], [{ chapters: { c1: bus, c2: { done: true, lamps: 4, time: 400, best: 400 } } }, 'c2']]) {
    await stored(save(more), () => assert.equal(page().campaign.picked(), want, JSON.stringify(more)));
  }
  // A place on the way of the first, by somebody who had finished it before: the title goes on there.
  await stored(save({ chapters: { c1: bus } }), (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.campaign.part('checkpoint').write('market');
    const old = kept(data);
    delete old.pick;
    data['zombie-night:campaign'] = JSON.stringify(old);
    assert.equal(p.campaign.picked(), 'c1');
  });
});

test('one press on: the finished screen of the first chapter begins the second, the first of its world is dropped, and the place it had is none any more', async () => {
  await stored({}, (data) => {
    const p = page();
    p.start({ chapter: 'c1' });
    p.campaign.part('checkpoint').write('market');
    p.campaign.finish();
    p.steps(1);
    assert.equal(kept(data).checkpoint, null);
    assert.equal(p.campaign.next(p.campaign.chapter.id), 'c2');
    p.start({ chapter: p.campaign.next('c1') });
    assert.deepEqual([p.campaign.chapter.id, p.chapters().length, p.campaign.snapshot().state], ['c2', 1, 'playing']);
    assert.ok(p.campaign.snapshot().checkpoint.kit, 'with its kit');
    assert.equal(p.campaign.next('c2'), null);
  });
});

test('a damaged save of a preview is refused as it always was: no save where it cannot be read, no checkpoint where that is damaged, and the rest is kept', async () => {
  const raw = PREVIEWS[5].raw;
  const broken = (edit) => { const s = JSON.parse(raw); edit(s); return JSON.stringify(s); };
  const cases = [
    ['cut short', raw.slice(0, 400), false],
    ['of another version', broken((s) => { s.v = 2; }), false],
    ['no save at all', '"zombie"', false],
    ['a draw that is no word', broken((s) => { s.checkpoint.draws.items[0] = 7; }), true],
    ['health below nothing', broken((s) => { s.checkpoint.survivors[0].health = -1; }), true],
    ['draws for another level', broken((s) => { s.checkpoint.draws.items.length = 3; }), true],
    ['a place this build does not have', broken((s) => { s.checkpoint.id = 'nowhere'; }), true],
    ['a chapter this build does not have', broken((s) => { s.checkpoint.chapter = 'c9'; }), true],
    ['the first chapter\'s place under the second\'s name', broken((s) => { s.checkpoint.chapter = 'c2'; }), true],
  ];
  for (const [what, text, rest] of cases) {
    await stored({ [KEY]: text }, () => {
      const p = page();
      assert.equal(p.campaign.stored(), null, what);
      assert.equal(!!p.campaign.record('c1'), rest, what);
      p.start({ resume: true });
      assert.equal(p.campaign.snapshot().checkpoint.resumed, false, what);
      assert.equal(p.campaign.snapshot().checkpoint.reached, 'start', what);
    });
  }
});

// ---- the buttons ---------------------------------------------------------------------------------------

test('every button that goes back into a run of the journey says of which chapter, and the page says it for "restart"', () => {
  const hud = fs.readFileSync(new URL('../src/hud.js', import.meta.url), 'utf8');
  const starts = hud.match(/events\.emit\('ui:start', .*$/gm);
  const journey = starts.filter((line) => line.includes("game: 'campaign'"));
  assert.equal(starts.length, journey.length + 1, 'the wave game\'s button is the other one');
  assert.equal(journey.length, 6);
  for (const line of journey) assert.match(line, /game: 'campaign', chapter: (shownPick|chapterOn\(\)|id)[ ,]/, line);
  // The title's two are of the chapter that is chosen, and the finished screen's of the one that comes next.
  assert.deepEqual(journey.map((line) => /chapter: (\w+)/.exec(line)[1]).sort(), ['chapterOn', 'chapterOn', 'chapterOn', 'id', 'shownPick', 'shownPick']);
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /events\.on\('ui:restart', .*chapter: ctx\.campaign\.chapter\.id/);
});
