// What is on the film of chapter 2, and when (src/campaign/filmscenes.js): which two of the scenes that come and go a run
// sees on the road and which two on its last reel, that neither of the two of the road was there the time before, what the save
// keeps of it, and that a film which stopped goes on and does not begin again.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import { createFilmCore, filmInputs, filmRule } from '../src/campaign/film-core.js';
import {
  FIRST, LASTS, SEEN, TALES, TITLE, beginsAt, drawProgramme, goesOn, isProgramme, onSheet, pictureOf, programmeNamed, reelsOf, roundLasts, roundOf, sceneAt,
} from '../src/campaign/filmscenes.js';
import { SAVE_KEY, readProgramme, validateSave, writeProgramme } from '../src/campaign/save.js';
import { LEVEL } from '../src/campaign/levels/c2-willow.js';
import { stage, storageStandIn, withSquad } from '../tools/lib/squad-stage.js';

const STEP = 1 / 60;
const road = (programme) => programme.slice(0, 2);

test('the scenes: at least four that come and go, each long enough to be read and short enough to be waited for', () => {
  assert.ok(TALES.length >= 4 && new Set(TALES).size === TALES.length);
  for (const name of TALES) assert.ok(LASTS[name] >= 8 && LASTS[name] <= 14, `${name}: ${LASTS[name]} s`);
  assert.deepEqual(Object.keys(LASTS).sort(), ['walk', 'fire', ...TALES].sort());
  assert.ok(isProgramme(FIRST));
  for (const no of [null, undefined, 'ferry', [], FIRST.slice(0, 3), [...FIRST, 'walk'], ['ferry', 'ferry', 'rain', 'rest'], ['ferry', 'rain', 'rest', 'fire'], ['ferry', 'rain', 'rest', 'constructor']]) assert.equal(isProgramme(no), false, JSON.stringify(no));
});

test('the programme: whoever plays for the first time has the first one; after that neither of the two of the road was there the time before', () => {
  assert.deepEqual(drawProgramme(null, () => { throw new Error('a draw'); }), FIRST);
  assert.deepEqual(drawProgramme(['ferry', 'rain'], () => 0), FIRST, 'nor is half a programme one');
  const rand = mulberry32(5);
  let last = FIRST;
  const pairs = {};
  for (let i = 0; i < 4000; i++) {
    const now = drawProgramme(last, rand);
    assert.ok(isProgramme(now), now.join());
    assert.ok(road(now).every((name) => !road(last).includes(name)), `${last} and then ${now}`);
    pairs[road(now).join()] = (pairs[road(now).join()] || 0) + 1;
    last = now;
  }
  assert.deepEqual(drawProgramme(FIRST, () => 1 - 1e-12).slice().sort(), FIRST.slice().sort(), 'whatever the generator gives');
  assert.ok(Object.values(pairs).every((n) => n > 700), `both orders of both pairs: ${JSON.stringify(pairs)}`);
});

test('the programme: the walkers and the wolves are on both reels, and the last one shows the two that were left', () => {
  for (const programme of [FIRST, ['rest', 'bridge', 'rain', 'ferry']]) {
    const reels = reelsOf(programme);
    assert.deepEqual(reels, { road: ['walk', programme[0], programme[1], 'fire'], last: ['walk', programme[2], programme[3], 'fire'] });
    assert.deepEqual([...new Set([...reels.road, ...reels.last])].sort(), Object.keys(LASTS).sort(), 'whoever sees both has seen all there is');
  }
});

test('the programme: the tools name it by a number, and what is no number of one is none', () => {
  assert.equal(CONFIG.campaign.programme, 0, 'in the game each run has its own');
  assert.deepEqual(programmeNamed(31).slice(0, 2), [TALES[2], TALES[0]]);
  assert.deepEqual(programmeNamed(4321), [3, 2, 1, 0].map((i) => TALES[i]));
  for (let one = 1; one <= 4; one++) for (let other = 1; other <= 4; other++) assert.equal(isProgramme(programmeNamed(one * 10 + other)), one !== other, `${one}${other}`);
  for (const no of [0, 5, 11, 19, 12341, -3, NaN, undefined]) assert.equal(programmeNamed(no), null, String(no));
});

test('the film goes on where it stopped: what was hardly seen comes again from its beginning, what was seen has been', () => {
  const round = roundOf(FIRST);
  const all = roundLasts(round);
  for (const [i, name] of round.entries()) {
    const from = beginsAt(round, name);
    const then = beginsAt(round, round[(i + 1) % round.length]);
    assert.deepEqual(sceneAt(round, from), [name, 0]);
    assert.equal(goesOn(round, from + 0.1), from, `${name} begins again`);
    assert.equal(goesOn(round, from + LASTS[name] * 0.45), from);
    assert.equal(goesOn(round, from + LASTS[name] * 0.55), then, `after ${name} comes the next`);
    assert.equal(goesOn(round, from + LASTS[name] - 0.1 + 3 * all), then, 'after three rounds too');
    assert.equal(goesOn(round, from + 0.1, 0), then, 'where the torn piece is gone the next one begins at once');
    assert.equal(goesOn(round, from, 0), from, 'unless nothing of it was on yet');
  }
  for (const seen of [undefined, 0]) assert.equal(goesOn(round, -1, seen), 0, 'a reel that stops in its title begins with its walkers');
  assert.deepEqual(onSheet({ round, from: 14 }, 3), [round[1], 3]);
  assert.deepEqual(onSheet({ round, from: -TITLE }, 1), ['title', 1]);
  assert.equal(pictureOf({ state: 'road', film: 'play' }, 15), FIRST[0], 'a clock that says nothing of it plays the first programme');
});

/** A run by the clock alone: every picture that was on, in its order, with the film's state. Whoever plays walks, and does what is wanted at once. */
function film(programme, pace = 2.2, before = 20) {
  const { metres } = LEVEL.film;
  const core = createFilmCore(filmRule(CONFIG.campaign.film, metres), { rand: mulberry32(3), power: true, solo: true, programme });
  const now = filmInputs();
  const seen = [];
  let t = 0;
  let was = false;
  for (let i = 0; i < 60 * 900 && core.state !== 'over'; i++) {
    const s = core.snapshot();
    const again = s.plays && !was;
    t = was && s.plays ? t + STEP : 0;
    was = s.plays;
    const name = pictureOf(s, t);
    if (again || (s.plays && seen.at(-1).name !== name)) seen.push({ name, state: s.state, s: 0 });
    if (s.plays) seen.at(-1).s += STEP;
    now.spent = true;
    if (s.state === 'road') now.metres += pace * STEP;
    now.line = now.metres > metres.until + 20;
    if (s.state === 'change') Object.assign(now, { tin: 'you', hand: 'you' });
    if (s.state === 'last') { now.metres = Math.max(now.metres + 1.6 * STEP, metres.breaks[0] - before); now.door = now.metres > metres.breaks[2] + 12; }
    core.step(STEP, now);
  }
  return seen;
}

test('the film of a run: it begins with the wolves, each scene of the road is seen on the way, and the last reel shows its title, the walkers and then what has not been seen', () => {
  for (const programme of [FIRST, ['rest', 'bridge', 'rain', 'ferry']]) {
    const seen = film(programme);
    const on = (state) => seen.filter((p) => p.state === state).map((p) => p.name);
    assert.equal(seen[0].name, 'fire');
    const way = [...on('road'), ...on('tail')];
    assert.deepEqual([...new Set(way)].sort(), reelsOf(programme).road.slice().sort(), way.join(' '));
    for (const name of road(programme)) assert.ok(seen.some((p) => p.name === name && p.s > 7), `${name} long enough for a line`);
    const last = on('last');
    assert.deepEqual(last.slice(0, 2), ['title', 'walk'], last.join(' '));
    assert.ok(last.includes(programme[2]) && !last.some((name) => road(programme).includes(name)), last.join(' '));
    assert.equal(last.filter((name) => name === 'title').length, 1, 'its name once, not after each break');
    // Whoever runs for the door has seen the walkers for four seconds when it breaks.
    const ran = film(programme, 2.2, 7).filter((p) => p.state === 'last');
    assert.deepEqual(ran.map((p) => p.name).slice(0, 4), ['title', 'walk', programme[2], programme[3]], 'a break costs the rest of the scene, and the new ones are shown');
    assert.ok(ran[1].s < LASTS.walk * SEEN, `the walkers were on for ${ran[1].s.toFixed(1)} s`);
  }
});

// ---- in the game -------------------------------------------------------------------------------------------

/** A page whose storage is `storage`, in the second chapter. */
function page({ storage, seed = 1, programme = 0, guns = false, start = { chapter: 'c2' } } = {}, scene) {
  return withSquad({ size: 4, armed: true }, () => {
    const was = CONFIG.campaign.programme;
    CONFIG.campaign.programme = programme;
    try {
      const s = stage({ seed, guns, storage });
      s.ctx.debug.god = true;
      s.shows = () => s.campaign.snapshot().film.programme;
      s.start(start);
      return scene(s);
    } finally { CONFIG.campaign.programme = was; }
  });
}

test('the save keeps the programme of the last run that was begun, and believes nothing else', () => {
  const save = (programme) => validateSave({ v: 1, chapters: {}, checkpoint: null, taught: [], programme });
  assert.deepEqual(save(FIRST).programme, FIRST);
  for (const no of [undefined, null, 'ferry', ['ferry', 'rain'], ['ferry', 'rain', 'rest', 'boat'], { 0: 'ferry', length: 4 }]) assert.equal('programme' in save(no), false, JSON.stringify(no));
  page({}, () => {
    assert.deepEqual(readProgramme(), FIRST);
    assert.equal(writeProgramme(['ferry']), false);
    assert.deepEqual(readProgramme(), FIRST);
  });
});

test('a run shows what it says: the first time the first programme, always the same; begun again another; taken up again its own', () => {
  for (const seed of [1, 2, 3]) page({ seed }, (s) => assert.deepEqual(s.shows(), FIRST, 'a page with an empty storage'));
  page({ guns: true }, (s) => {
    let last = s.shows();
    for (let i = 0; i < 6; i++) {
      s.campaign.leave?.();
      s.start({ chapter: 'c2' });
      const now = s.shows();
      assert.ok(road(now).every((name) => !road(last).includes(name)), `${last} and then ${now}`);
      assert.deepEqual(readProgramme(), now);
      const film = s.campaign.part('film').core.snapshot();
      assert.deepEqual([film.round, film.from], [reelsOf(now).road, beginsAt(reelsOf(now).road, 'fire')]);
      s.start({ chapter: 'c2', resume: true, retry: true });
      assert.ok(s.campaign.part('checkpoint').resume, 'it was taken up again');
      assert.deepEqual(s.shows(), now, 'and shows what it showed');
      last = now;
    }
  });
});

test('a try after a lost one shows what the lost one showed, also where its beginning is not stored because a place of chapter 1 is kept', () => {
  const storage = storageStandIn();
  storage.setItem(SAVE_KEY, readFileSync(new URL('./saves/preview-6.json', import.meta.url), 'utf8'));
  page({ storage, guns: true }, (s) => {
    const kept = JSON.parse(storage.getItem(SAVE_KEY)).checkpoint;
    assert.deepEqual([kept.chapter, kept.id], ['c1', 'market']);
    let last = s.shows();
    for (let i = 0; i < 3; i++) {
      s.start({ chapter: 'c2', resume: true, retry: true });
      assert.equal(s.campaign.part('checkpoint').resume, null, 'there is nothing of it to go on from');
      assert.deepEqual(s.shows(), last, `try ${i + 2}`);
    }
    s.start({ chapter: 'c2' });
    assert.ok(road(s.shows()).every((name) => !road(last).includes(name)), 'a run that is begun anew has another');
    last = s.shows();
    s.start({ chapter: 'c2', resume: true, retry: true });
    assert.deepEqual(s.shows(), last);
  });
});

test('a run of an older save that is taken up again has the first programme, and the one after it another', () => {
  const storage = storageStandIn();
  page({ storage, guns: true }, () => {});
  const save = JSON.parse(storage.getItem(SAVE_KEY));
  assert.ok(save.checkpoint && save.checkpoint.chapter === 'c2');
  delete save.programme;
  storage.setItem(SAVE_KEY, JSON.stringify(save));
  // (Another page: this one has seen nothing yet.)
  page({ storage, guns: true, start: { chapter: 'c2', resume: true } }, (s) => {
    assert.ok(s.campaign.part('checkpoint').resume);
    assert.deepEqual(s.shows(), FIRST);
    assert.deepEqual(readProgramme(), FIRST, 'and the save knows it from here on');
    s.start({ chapter: 'c2' });
    assert.ok(road(s.shows()).every((name) => !road(FIRST).includes(name)));
  });
});

test('where storage keeps nothing the page does', () => {
  const storage = { ...storageStandIn(), setItem() { throw new Error('full'); } };
  page({ storage }, (s) => {
    const first = s.shows();
    assert.deepEqual([first, readProgramme()], [FIRST, null]);
    s.start({ chapter: 'c2' });
    assert.ok(road(s.shows()).every((name) => !road(first).includes(name)));
  });
});

test('where storage is full and keeps an older film, a try after a lost one shows the film of the lost one', () => {
  const storage = storageStandIn();
  page({ storage }, () => {});
  const full = { ...storage, setItem() { throw new Error('full'); } };
  page({ storage: full }, (s) => {
    const seen = [];
    for (let run = 0; run < 4; run++) {
      const shown = s.shows();
      seen.push(shown.join());
      assert.ok(run > 0 || road(shown).every((name) => !road(FIRST).includes(name)));
      s.campaign.fail();
      s.step();
      s.start({ chapter: 'c2', resume: true, retry: true });
      assert.deepEqual(s.shows(), shown, `run ${run}`);
      s.start({ chapter: 'c2' });
      assert.ok(road(s.shows()).join() !== road(shown).join());
    }
    assert.deepEqual(readProgramme(), FIRST);
    assert.ok(new Set(seen).size > 1);
  });
});

test('the switch of the tools: the run shows what it names, and the save is not asked and not written', () => {
  page({ programme: 43 }, (s) => {
    assert.deepEqual(s.shows(), programmeNamed(43));
    assert.equal(readProgramme(), null);
  });
});

test('the programme draws no number of the page, and a run of chapter 1 knows nothing of it', () => {
  const random = Math.random;
  const numbers = (shown, named = 0) => page({ seed: 4 }, (s) => {
    if (shown) writeProgramme(shown);
    CONFIG.campaign.programme = named;
    Math.random = mulberry32(11);
    try {
      s.start({ chapter: 'c2' });
      s.run(1);
      return [s.shows().join(), Math.random(), s.campaign.part('film').core.darks.map((d) => d.at).join()];
    } finally { Math.random = random; }
  });
  const [one, other] = [numbers(null), numbers(['rest', 'bridge', 'rain', 'ferry'])];
  assert.notEqual(one[0], other[0]);
  assert.deepEqual(one.slice(1), other.slice(1), 'another film, the same run');
  assert.deepEqual(numbers(null, 43).slice(1), one.slice(1), 'nor is anything drawn that is not drawn where the tools name it');
  withSquad({ size: 4, armed: true }, () => {
    const s = stage({ seed: 1, guns: false });
    s.start({ chapter: 'c1' });
    s.run(0.5);
    assert.equal(s.campaign.snapshot().film, null);
    assert.equal(readProgramme(), null);
  });
});
