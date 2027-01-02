// The film of chapter 2 (src/campaign/film-core.js), driven in Node with scripted inputs: its clock, its
// darks, its tells and its counts. Run: npm test
//
// The scripts are written in twentieths of a second: what the player does changes only on them, so that a
// step of 1/240, 1/60 or 1/20 s sees the same inputs, and every moment the film answers with must be the
// same. The numbers in the CHECKS are the design's, written out; the test after them moves every number of
// CONFIG.campaign.film by a half, up and down, and fails when no check notices.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { mulberry32 } from '../src/mathutil.js';
import {
  createFilmCore, createShots, drawDarks, drawDepth, drawReturn, drawSeats, drawTurn, filmInputs, filmRule, gazeAt, headShare, stepAside, tellLight, touchFor,
} from '../src/campaign/film-core.js';

// The metres of a way 33 m shorter than the chapter's, as the design wrote them; the chapter's own are the level's
// (test/campaign-film-part.test.js).
const METRES = { darks: [45, 125, 190, 290, 355], until: 385, seats: 404, breaks: [467, 491, 509], keeper: 489 };
const FILM = filmRule(CONFIG.campaign.film, METRES);
const GRID = 20;                             // a script's instants in a second
const middle = () => 0.5;                    // the draw that moves nothing: every metre is the design's own

/**
 * Plays a script: `act(now, t, seen, core)` sets the inputs at every twentieth of a second. `seen` is what the
 * film has said so far. Returns it, with the core as `seen.core` and what was true at each answer in `seen.when`.
 */
function play(rule, seconds, act, { hz = 20, rand = middle, ...options } = {}) {
  const core = createFilmCore(rule, { rand, power: true, ...options });
  const now = filmInputs();
  now.feet = 4;
  now.mates = 3;
  now.ready = 18;
  const seen = [];
  seen.core = core;
  seen.when = [];
  const each = hz / GRID;
  for (let i = 0; i < seconds * hz; i++) {
    if (i % each === 0) act(now, i / hz, seen, core);
    for (const e of core.step(1 / hz, now)) { seen.push(e); seen.when.push({ metres: now.metres, feet: now.feet, hunting: now.hunting }); }
  }
  return seen;
}
const of = (seen, ...phases) => seen.filter((e) => phases.includes(e.phase));
const first = (seen, phase) => seen.find((e) => e.phase === phase);
const at = (e) => Math.round(e.at * 1e4) / 1e4;
const times = (seen, ...phases) => of(seen, ...phases).map(at);
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-3, `${what}: ${a}, not ${b}`);

/** On the ground from the first moment on, with the tin in hand and the hand on the machine from `t0` on. */
const ground = (t0, more = () => {}) => (now, t, seen, core) => {
  now.line = true;
  now.metres = 440;
  now.tin = 'you';
  now.hand = t >= t0 ? 'you' : null;
  more(now, t, seen, core);
};
/** The same up to the last reel, and then `more(now, seconds since its light, seen)`. */
const reel = (more = () => {}) => ground(0.5, (now, t, seen, core) => {
  const r = first(seen, 'reel');
  if (r) more(now, Math.round((t - r.at) * GRID) / GRID, seen, core);
});

const CHECKS = {
  'a hand on the chain does not wait for the four seconds, and nothing begins over a tide'(rule) {
    // The first dark, over at 11 s; the player comes into the yard as it gets light, and to the chain after 12.5 s.
    const yard = (more) => (now, t) => { now.metres = t < 1 ? 46 : 230; now.spent = true; now.yard = t >= 11; more(now, t); };
    assert.deepEqual(times(play(rule, 20, yard((now, t) => { now.chain = t >= 12.5; }), { power: false }), 'gen'), [12.5]);
    // At the chain the moment it is light: there have been four seconds of light when it is dark again.
    assert.deepEqual(times(play(rule, 20, yard((now) => { now.chain = true; }), { power: false }), 'gen'), [12]);
    assert.deepEqual(times(play(rule, 25, yard((now, t) => { now.quiet = t < 11 || t >= 19; }), { power: false }), 'gen'), [19]);
    assert.deepEqual(times(play(rule, 25, (now, t) => { now.metres = 60; now.quiet = t >= 7; }), 'tell'), [7]);
    assert.deepEqual(times(play(rule, 25, (now, t) => { now.metres = 60; now.sealed = t < 9; }), 'tell'), [9], 'R6: not in a room between two shutters');
  },
  'whoever comes into the yard in a dark of the road finds the set dead, and that dark is its own'(rule) {
    const come = (when, more = () => {}) => (now, t) => { now.metres = t < 1 ? 46 : 230; now.quiet = t < 1; now.yard = t >= when; more(now, t); };
    const told = (seen) => of(seen, 'tell', 'dark', 'gen', 'light', 'power').map((e) => [at(e), e.phase, e.kind || e.by || null]);
    // In the dark: it has died, and nothing begins anew. The can and the hand, and it is light.
    const dark = play(rule, 30, come(7, (now, t) => { now.can = t >= 12 ? 'you' : null; now.hand = t >= 20 ? 'you' : null; }), { power: false });
    assert.deepEqual(told(dark), [[0, 'tell', 'road'], [3, 'dark', 'road'], [7, 'gen', null], [23, 'power', 'you'], [23, 'light', 'gen']]);
    // In the tell: it dies with the film, and the can may be taken at once.
    const tell = play(rule, 30, come(1.5, (now, t) => { now.can = t >= 2 ? 'you' : null; now.hand = t >= 5 ? 'you' : null; }), { power: false });
    assert.deepEqual(told(tell), [[0, 'tell', 'road'], [1.5, 'gen', null], [3, 'dark', 'gen'], [8, 'power', 'you'], [8, 'light', 'gen']]);
    assert.deepEqual(times(tell, 'can'), [2]);
    // Nobody does anything: a companion is asked 20 s after the player has come, and it is light a minute after the dark began.
    const idle = play(rule, 80, come(7), { power: false });
    assert.deepEqual([of(idle, 'help').map((e) => [at(e), e.what]), times(idle, 'power')], [[[27, 'can']], [63]]);
    // Its own tide comes when the road's is over, less those who hunt still; in the tell the road's is all there is.
    const tides = (seen) => of(seen, 'tide').map((e) => [at(e), e.tide.n, e.tide.runners, e.tide.most]);
    const over = (when, more = () => {}) => (now, t) => { come(when)(now, t); now.quiet = t < 1 || t >= 12; now.hunting = 2; more(now, t); };
    assert.deepEqual(tides(play(rule, 30, over(7), { power: false })), [[12, 14, 0.5, 60]]);
    assert.deepEqual(tides(play(rule, 30, over(7), { power: false, solo: true })), [[12, 4, 0.5, 60]]);
    assert.deepEqual(tides(play(rule, 30, over(7, (now, t) => { now.can = t >= 11 ? 'you' : null; }), { power: false })), [], 'not to whoever has the can by then');
    assert.deepEqual(tides(play(rule, 30, over(7, (now) => { now.hunting = 16; }), { power: false })), [], 'nor on top of as many');
    assert.deepEqual(tides(play(rule, 30, over(1.5), { power: false })), []);
    // Where the set runs already the yard is a place like any other.
    assert.deepEqual(told(play(rule, 20, come(7), { power: true })), [[0, 'tell', 'road'], [3, 'dark', 'road'], [17, 'light', 'road']]);
  },
  'the line ends a dark of the road'(rule) {
    const seen = play(rule, 20, (now, t) => { now.metres = t < 5 ? 60 : 437; now.line = t >= 5; });
    assert.deepEqual(of(seen, 'dark', 'light', 'line').map((e) => [at(e), e.phase]), [[3, 'dark'], [5, 'light'], [5, 'line']]);
  },
  'the can may be taken while the generator still coughs'(rule) {
    const seen = play(rule, 20, (now, t) => { now.metres = 230; now.yard = true; now.can = t >= 1.5 ? 'you' : null; now.hand = t >= 2 ? 'you' : null; }, { power: false });
    assert.deepEqual(times(seen, 'can', 'dark', 'hand', 'power'), [1.5, 3, 3, 6]);
  },
  'whoever was asked is not needed any more when the player does it'(rule) {
    const can = play(rule, 60, (now, t) => { now.metres = 230; now.yard = true; now.can = t >= 25 ? 'you' : null; }, { power: false });
    assert.deepEqual(of(can, 'help').map((e) => [at(e), e.what]), [[23, 'can']], 'and to the set nobody is sent without it');
    const reel = play(rule, 60, ground(1, (now, t) => { if (t >= 2 && !(t >= 12 && t < 13)) now.hand = null; }));
    assert.deepEqual(of(reel, 'help').map((e) => at(e)), [10, 21], 'and eight seconds later somebody is asked again');
    assert.equal(at(first(reel, 'leader')), 34, 'who had two seconds of it before them and does the third');
  },
  'only the player stops the film by hand'(rule) {
    const seen = play(rule, 70, (now, t) => { now.line = true; now.metres = 440; now.tin = 'you'; now.hand = t >= 5 ? 'mate' : null; });
    assert.deepEqual(of(seen, 'dark').map((e) => [at(e), e.kind]), [[60, 'ran']]);
  },
  'nobody sets out who is not there, and nothing is lost by it'(rule) {
    const seen = play(rule, 40, ground(1, (now, t) => { now.ready = t < 6 ? 0 : 18; now.mates = 0; if (t > 1.5) now.hand = null; }));
    const free = times(seen, 'free');
    assert.equal(free.length, 8);
    assert.ok(free[0] >= 6 && free[0] < 6.4, `${free[0]}`);
  },
  'late ones wait for the tin, and in the last reel for the light'(rule) {
    const seen = play(rule, 60, (now, t) => { now.line = true; now.metres = 440; now.mates = 0; now.tin = t >= 65 ? 'you' : null; });
    assert.equal(of(seen, 'late').length, 0);
    const lying = play(rule, 90, (now, t) => { now.line = true; now.metres = 440; now.mates = 0; now.tin = t >= 70 ? 'you' : null; });
    assert.equal(times(lying, 'late')[0], 70, 'ten seconds of the dark without the tin, and nobody came');
    const last = play(rule, 60, reel((now, t) => { now.metres = t < 1 ? 440 : 468; now.alive = t < 6 ? 18 : 0; }));
    const zero = at(first(last, 'reel'));
    const late = times(last, 'late').filter((t) => t > zero).map((t) => Math.round((t - zero) * 100) / 100);
    assert.deepEqual(late.slice(0, 2), [6, 13], 'the break is from 7 s to 13 s');
  },
  'the darks of the road stand where the design has them, with their tides'(rule) {
    assert.deepEqual(drawDarks(rule.road, middle, false), [
      { at: 45, n: 8, runners: 0, most: 14 }, { at: 125, n: 12, runners: 0.3, most: 18 }, { at: 190, n: 14, runners: 0.5, most: 21 },
      { at: 290, n: 16, runners: 0.5, most: 23 }, { at: 355, n: 18, runners: 0.6, most: 25 },
    ]);
    assert.deepEqual(drawDarks(rule.road, middle, true).map((d) => d.n), [3, 5, 6, 6, 7], 'R3: to a squad of one');
    assert.deepEqual(drawDarks(rule.road, () => 0, false).map((d) => d.at), [37, 117, 182, 282, 347], 'R1: 8 m to either side');
  },
  'a walk of 2 m/s through five darks'(rule) {
    const seen = play(rule, 260, (now, t) => { now.metres = t < 230 ? Math.min(2 * t, 380) : 404.5; });
    // The third metre is passed 11.5 s after the light and waits for the twelfth second, the fifth 6.5 s after it.
    assert.deepEqual(times(seen, 'tell'), [22.5, 62.5, 95.5, 145, 183]);
    assert.deepEqual(times(seen, 'dark'), [25.5, 65.5, 98.5, 148, 186]);
    assert.deepEqual(times(seen, 'light'), [39.5, 83.5, 119.5, 171, 211]);
    assert.deepEqual(of(seen, 'tell').map((e) => [e.seconds, e.tide.n, e.tide.runners, e.tide.most]), [[3, 8, 0, 14], [3, 12, 0.3, 18], [3, 14, 0.5, 21], [3, 16, 0.5, 23], [3, 18, 0.6, 25]]);
    assert.deepEqual(times(seen, 'seats'), [230]);
  },
  'whoever is with the audience before the dark is over has light, and then they are seated'(rule) {
    const seen = play(rule, 260, (now, t) => { now.metres = 2 * t; });
    assert.deepEqual(of(seen, 'dark', 'light', 'seats').slice(-3).map((e) => [at(e), e.phase]), [[186, 'dark'], [202, 'light'], [202, 'seats']]);
    const quick = play(rule, 60, (now, t) => { now.metres = t < 1 ? 384 : 410; }, { from: 340 });
    assert.deepEqual(times(quick, 'dark', 'light', 'seats'), [3, 11, 11], 'not before its eight seconds');
  },
  'a dark whose tide is spent ends, and none before 8 s'(rule) {
    const seen = play(rule, 60, (now, t) => { now.metres = 2 * t; now.spent = t > 27; });
    assert.deepEqual(times(seen, 'dark', 'light'), [25.5, 33.5]);
    const later = play(rule, 60, (now, t) => { now.metres = 2 * t; now.spent = t >= 36; });
    assert.deepEqual(times(later, 'dark', 'light'), [25.5, 36]);
  },
  'beyond metre 385 none begins'(rule) {
    const from = (metre) => play(rule, 10, (now) => { now.metres = metre; }, { from: 340 });
    assert.equal(of(from(384), 'tell').length, 1);
    assert.equal(of(from(386), 'tell').length, 0);
  },
  'the fourth and the fifth wait for the generator, and the others do not'(rule) {
    const walk = (now, t) => { now.metres = 2 * t; };
    assert.deepEqual(times(play(rule, 185, walk, { power: false }), 'tell'), [22.5, 62.5, 95.5]);
    assert.equal(times(play(rule, 185, walk, { power: true }), 'tell').length, 5);
  },
  'whoever is at the generator before the second and the third dark have been meets neither of them after it'(rule) {
    // The first dark, over at 11 s, and out of it into the yard; the set runs at 21 s; at 40 s the far shutter is up.
    const quick = (solo) => play(rule, 120, (now, t) => {
      now.metres = t < 11 ? 46 : t < 40 ? 230 : t < 60 ? 285 : 292;
      now.spent = true;
      now.yard = t >= 11 && t < 40;
      now.sealed = t >= 21 && t < 40;
      now.can = 'you';
      now.hand = t >= 18 ? 'you' : null;
    }, { power: false, solo });
    for (const solo of [false, true]) {
      const seen = quick(solo);
      assert.deepEqual([times(seen, 'power'), of(seen, 'tell').map((e) => [at(e), e.kind])], [[21], [[0, 'road'], [15, 'gen'], [60, 'road']]], `${solo}`);
      assert.equal(of(seen, 'tell').at(-1).tide.n, solo ? 6 : 16, 'the one after it is the fourth, at its own metre');
    }
  },
  'the generator: three seconds of coughing, a can, a hand of three seconds'(rule) {
    const seen = play(rule, 60, (now, t) => {
      now.metres = t < 20 ? 46 : 230;                       // the first dark, and out of it into the yard
      now.spent = true;
      now.yard = t >= 11;
      now.can = t >= 25 ? 'you' : null;
      now.hand = (t >= 30 && t < 31) || t >= 40 ? 'you' : null;
    }, { power: false });
    // Tell 0, dark 3, light 11, and four seconds of light before it coughs.
    assert.deepEqual(times(seen, 'gen'), [15]);
    assert.deepEqual(of(seen, 'tell').slice(0, 2).map((e) => [at(e), e.kind, e.tide.n, e.tide.runners]), [[0, 'road', 8, 0], [15, 'gen', 16, 0.5]]);
    assert.deepEqual(times(seen, 'can', 'hand', 'power'), [25, 30, 42], 'what one second of the hand has done is kept');
    assert.deepEqual(of(seen, 'dark', 'light').slice(0, 4).map((e) => [at(e), e.kind]), [[3, 'road'], [11, 'road'], [18, 'gen'], [42, 'gen']]);
  },
  'the generator to a squad of one, and when nobody comes to it'(rule) {
    const alone = play(rule, 100, (now) => { now.metres = 230; now.yard = true; now.feet = 1; now.mates = 0; }, { power: false, solo: true });
    assert.equal(first(alone, 'tell').tide.n, 6);
    assert.deepEqual(times(alone, 'dark', 'power').slice(0, 2), [3, 63], 'after 60 s it catches by itself');
    assert.equal(first(alone, 'power').by, 'itself');
    assert.equal(of(alone, 'help').length, 0);
    const four = play(rule, 60, (now, t) => { now.metres = 230; now.yard = true; now.can = t >= 30 ? 'mate' : null; now.hand = t >= 40 ? 'mate' : null; }, { power: false });
    assert.deepEqual(of(four, 'help').map((e) => [at(e), e.what]), [[23, 'can'], [30, 'set']], 'after 20 s a companion is asked');
    assert.deepEqual(times(four, 'power'), [43]);
    // The player has the can: without it nobody else fills the set, however long they carry it about. After a minute it catches.
    const mine = (hand) => play(rule, 80, (now, t) => { now.metres = 230; now.yard = true; now.can = t >= 10 ? 'you' : null; now.hand = t >= hand ? 'you' : null; }, { power: false });
    assert.deepEqual([of(mine(1e9), 'help').length, times(mine(1e9), 'power'), first(mine(1e9), 'power').by], [0, [63], 'itself']);
    assert.deepEqual([of(mine(45), 'help').length, times(mine(45), 'power'), first(mine(45), 'power').by], [0, [48], 'you']);
    // They take it when a companion has been sent for it: nobody is sent on to the set.
    const late = play(rule, 60, (now, t) => { now.metres = 230; now.yard = true; now.can = t >= 25 ? 'you' : null; now.hand = t >= 50 ? 'you' : null; }, { power: false });
    assert.deepEqual([of(late, 'help').map((e) => [at(e), e.what]), times(late, 'power')], [[[23, 'can']], [53]]);
  },
  'the audience: 18 places, never more than 24 alive, a fifth runners'(rule) {
    const seats = (alive) => first(play(rule, 1, (now) => { now.metres = 404.5; now.alive = alive; }), 'seats').n;
    assert.deepEqual([seats(0), seats(6), seats(10), seats(24)], [18, 18, 14, 0]);
    assert.equal(of(play(rule, 1, (now) => { now.metres = 403.5; }), 'seats').length, 0);
    let k = 0;
    const draws = [0, 0.19, 0, 0.21];                       // a place, a kind, a place, a kind
    assert.deepEqual(drawSeats(rule.seats, 18, 2, () => draws[k++]), [{ seat: 0, type: 'runner' }, { seat: 1, type: 'walker' }]);
  },
  'the tail runs out after 60 s, and says so 2.5 s before'(rule) {
    const seen = play(rule, 70, (now) => { now.line = true; now.metres = 440; });
    assert.deepEqual(of(seen, 'line', 'tell', 'dark').map((e) => [at(e), e.phase, e.kind]), [[0, 'line', undefined], [57.5, 'tell', 'tail'], [60, 'dark', 'ran']]);
    assert.equal(seen.core.snapshot().of, null);
  },
  'the hand stops the film, and three seconds of it change the reel'(rule) {
    const seen = play(rule, 40, ground(10, (now, t) => { if (t >= 11 && t < 14) now.hand = null; now.tin = t >= 4 ? 'you' : null; }));
    assert.deepEqual(times(seen, 'tin', 'hand', 'dark'), [4, 10, 10]);
    assert.deepEqual(of(seen, 'leader').map((e) => [at(e), e.n]), [[16, 5], [17, 4], [18, 3], [19, 2], [20, 1]]);
    assert.deepEqual(times(seen, 'reel', 'light'), [21, 21]);
    near(seen.core.snapshot().of, 70, 'the last reel');
  },
  'nobody at the machine, no tin: a companion'(rule) {
    const seen = play(rule, 120, (now, t) => { now.line = true; now.metres = 440; now.tin = t >= 80 ? 'mate' : null; now.hand = t >= 85 ? 'mate' : null; });
    assert.deepEqual(of(seen, 'help').map((e) => [at(e), e.what]), [[75, 'tin'], [80, 'reel']]);
    assert.equal(at(first(seen, 'leader')), 88);
    const idle = play(rule, 40, ground(1, (now, t) => { if (t >= 2) now.hand = null; }));
    assert.deepEqual(of(idle, 'help').map((e) => [at(e), e.what]), [[10, 'reel']], '8 s without a hand');
    assert.equal(at(first(idle, 'leader')), 24, 'and one who does not get there has done it 12 s later');
    const lost = play(rule, 120, (now) => { now.line = true; now.metres = 440; });
    assert.deepEqual(of(lost, 'help').map((e) => [at(e), e.what]), [[75, 'tin'], [87, 'reel']]);
    const fallen = play(rule, 60, ground(1, (now, t) => { if (t >= 2) now.hand = null; now.mates = t < 12 ? 3 : 0; }));
    assert.equal(of(fallen, 'help').length, 1);
    assert.equal(of(fallen, 'leader').length, 0, 'whoever has fallen since does nothing');
  },
  'in the dark of the change two for each survivor set out, two at once, one every 0.4 s, none before 1.2 s'(rule) {
    const seen = play(rule, 40, ground(1, (now, t, s) => { now.hunting = 0; if (t > 1.5) now.hand = null; now.mates = 0; now.alive = s.length > 1e9 ? 1 : 18; }));
    assert.deepEqual(times(seen, 'free'), [2.2, 2.6, 3, 3.4, 3.8, 4.2, 4.6, 5]);
    const two = play(rule, 40, ground(1, (now, t) => { now.hunting = t < 10 ? 7 : 8; now.mates = 0; if (t > 1.5) now.hand = null; }));
    assert.deepEqual(times(two, 'free').at(-1), 5, 'seven hunt: there is room for one more');
    const full = play(rule, 40, ground(1, (now, t) => { now.hunting = 8; now.mates = 0; if (t > 1.5) now.hand = null; }));
    assert.equal(of(full, 'free').length, 0, 'eight hunt: nobody more');
  },
  'late ones: two every 2.5 s, 14 in all, none while 18 are alive'(rule) {
    const seen = play(rule, 60, reel());
    assert.deepEqual(times(seen, 'late'), [1.7, 4.2, 6.7, 9.2, 11.7, 14.2, 16.7]);
    assert.equal(of(seen, 'late').reduce((n, e) => n + e.types.length, 0), 14);
    const alone = play(rule, 60, reel(), { solo: true });
    assert.deepEqual(of(alone, 'late').map((e) => e.types.length), [1, 1, 1, 1, 1, 1], 'to a squad of one, one at a time and six');
    const full = (alive) => of(play(rule, 5, ground(0.5, (now) => { now.alive = alive; })), 'late').map((e) => e.types.length)[0];
    assert.deepEqual([full(16), full(17), full(18)], [2, 1, undefined]);
    assert.deepEqual([0.24, 0.26].map((r) => of(play(rule, 5, ground(0.5), { rand: () => r }), 'late')[0].types[0]), ['runner', 'walker'], 'a quarter runners');
  },
  'the last reel breaks at its metres'(rule) {
    const walk = (options) => play(rule, 120, reel((now, t) => { now.metres = 440 + 2 * t; now.tin = null; now.hand = null; }), options);
    const seen = walk({ solo: true });
    const zero = at(first(seen, 'reel'));
    // To a squad of one: 467 after 13.5 s; the dark goes on to metre 484 (22 s); 491 after 25.5 s, 509 after 34.5 s in the dark that has just begun.
    assert.deepEqual(of(seen, 'tell').map((e) => at(e) - zero), [13.5, 26.5]);
    assert.deepEqual(times(seen, 'dark').slice(1).map((t) => t - zero), [16, 29]);
    assert.deepEqual(times(seen, 'splice').map((t) => t - zero), [22, 35]);
    assert.deepEqual(times(seen, 'over').map((t) => t - zero), [70]);
    const slow = play(rule, 120, reel((now, t) => { now.metres = Math.min(510, 460 + t); }), { solo: true });
    assert.deepEqual(of(slow, 'tell').map((e) => at(e) - zero), [7, 31, 49], 'and at all three to whoever is slow');
    // To a squad: as long as somebody is there to mend it. They leave at metre 489, and it runs on.
    const four = walk();
    assert.deepEqual(['tell', 'splice', 'keeper', 'over'].map((phase) => of(four, phase).filter((e) => e.kind !== 'tail').map((e) => at(e) - zero)), [[13.5], [22], [24.5], [70]]);
    const jitter = (r) => createFilmCore(rule, { rand: () => r }).breaks;
    assert.deepEqual([jitter(0), jitter(0.5)], [[464, 488, 506], [467, 491, 509]]);
  },
  'whoever minds the machine leaves it when the player has gone on, not before they have mended what breaks on the way, and nothing breaks after that'(rule) {
    const run = (metres, { door = 1e9, from = 440, solo = false } = {}) => {
      const seen = play(rule, 120, ground(0.5, (now, t, list) => {
        const begun = first(list, 'reel');
        const since = begun ? Math.round((t - begun.at) * GRID) / GRID : -1;
        now.metres = begun ? metres(since) : from;
        now.door = since >= door;
      }), { solo });
      const zero = at(first(seen, 'reel'));
      return of(seen.slice(seen.indexOf(first(seen, 'reel'))), 'tell', 'splice', 'keeper', 'over').map((e) => [e.phase, Math.round((e.at - zero) * 10) / 10]);
    };
    const past = (list) => list.map(([phase, t]) => `${phase} ${t}`).join(', ');
    // The player walks at five metres a second: at metre 489 while it is dark. They mend it first.
    assert.equal(past(run((t) => 440 + 5 * t)), 'tell 5.4, splice 13.9, keeper 13.9, over 70');
    // And whoever set out while the leader ran is there before the film may break at all: it breaks once, with somebody at the machine.
    assert.equal(past(run((t) => 470 + 5 * t, { from: 470 })), 'tell 4.5, splice 13, keeper 13, over 70');
    // Who stands still before it has it mended again and again, and they leave when the player goes on; in the dark they mend it first.
    assert.equal(past(run((t) => (t < 40 ? 480 : 489)).slice(0, 5)), 'tell 4.5, splice 13, tell 31, splice 39.5, keeper 40');
    assert.equal(past(run((t) => (t < 36 ? 480 : 489)).slice(0, 5)), 'tell 4.5, splice 13, tell 31, splice 39.5, keeper 39.5');
    // Who is past the last place where it breaks when it begins: there is nothing to wait for.
    assert.equal(past(run(() => 511, { from: 511 })), 'keeper 0, over 70');
    // And when the film is over nobody has anything to mend.
    assert.equal(past(run(() => 460, { door: 3 })), 'keeper 3, over 3');
    // To a squad of one, whom nobody can leave, it goes on as it was; but a place passed in the dark is behind, and two of them are.
    assert.equal(past(run((t) => 440 + 5 * t, { solo: true }).filter(([phase]) => phase !== 'keeper')), 'tell 5.4, splice 13.9, over 70');
  },
  'to whoever stands it breaks 18 s after the light, three times'(rule) {
    const seen = play(rule, 120, reel());
    const zero = at(first(seen, 'reel'));
    assert.deepEqual(of(seen, 'tell').map((e) => at(e) - zero), [18, 44.5], 'and the third would be at 71 s');
    assert.deepEqual(times(seen, 'over').map((t) => t - zero), [70]);
  },
  'never less than seven seconds of light, the tell among them'(rule) {
    const seen = play(rule, 60, reel((now, t) => { now.metres = t < 1 ? 440 : t < 12 ? 468 : 492; }), { solo: true });
    const zero = at(first(seen, 'reel'));
    assert.deepEqual(of(seen, 'tell').map((e) => at(e) - zero), [4.5, 31]);
    assert.deepEqual(times(seen, 'dark').slice(1).map((t) => t - zero), [7, 33.5]);
  },
  'in a break one for each survivor sets out'(rule) {
    const seen = play(rule, 60, reel((now, t) => { now.metres = t < 1 ? 440 : 468; }));
    const zero = at(first(seen, 'reel'));
    assert.deepEqual(times(seen, 'free').filter((t) => t > zero && t < zero + 15).map((t) => Math.round((t - zero) * 10) / 10), [8.2, 8.6, 9, 9.4]);
  },
  'before the storehouse the film ends, and then they turn'(rule) {
    const seen = play(rule, 90, reel((now, t) => { now.metres = 450; now.door = t >= 3; now.alive = t < 10 ? 0 : 20; now.hunting = t < 20 ? 0 : 16; }));
    const end = at(first(seen, 'over'));
    near(end - at(first(seen, 'reel')), 3, 'the end');
    const turned = at(first(seen, 'turn'));
    near(turned - end, 1.2, 'the silence');
    const since = (phase) => of(seen, phase).filter((e) => e.at > turned).map((e) => Math.round((e.at - turned) * 100) / 100);
    assert.deepEqual(since('free').slice(0, 4), [1.2, 1.45, 1.7, 1.95], 'four for each survivor, one every 0.25 s, none before they have turned');
    assert.deepEqual(since('more'), [1.2, 7.2, 13.2, 19.2].slice(0, since('more').length));
    assert.deepEqual(of(seen, 'more').map((e) => e.types.length), [5, 4, 1], 'five at a time, ten in all, never more than 24 alive');
    assert.deepEqual(of(seen, 'door').map((e) => [Math.round((e.at - turned) * 100) / 100, e.share]), [[1.5, 'line'], [6, 'hand'], [8, 'open']]);
  },
  'after the end: so many at once, so many in all, by who stands'(rule) {
    const run = (feet, hunting, r = 0.5) => {
      const seen = play(rule, 60, reel((now) => { now.metres = 450; now.door = true; now.feet = feet; now.hunting = hunting; }), { rand: () => r });
      const turned = at(first(seen, 'turn'));
      return { more: of(seen, 'more'), free: of(seen, 'free').filter((e) => e.at > turned).length };
    };
    assert.deepEqual([1, 2, 3, 4].map((feet) => run(feet, 0).more.map((e) => e.types.length)), [[2, 2], [3, 3], [4, 4], [5, 5]]);
    for (const feet of [1, 2, 3, 4]) assert.deepEqual([run(feet, 4 * feet - 1).free > 0, run(feet, 4 * feet).free], [true, 0], `${feet} on their feet`);
    assert.deepEqual([0.39, 0.41].map((r) => run(4, 0, r).more[0].types[0]), ['runner', 'walker'], 'two fifths runners');
    assert.deepEqual([0.49, 0.51].map((r) => run(4, 0, r).more[0].sides), [Array(5).fill('behind'), Array(5).fill('entry')], 'and half of them from where the squad came');
  },
  'how they turn, and turn back'(rule) {
    assert.deepEqual([drawTurn(rule, () => 0), drawTurn(rule, () => 1)].map((t) => [t.wait, Math.round(t.time * 1e6) / 1e6]), [[0, 1.2], [0.8, 0.4]]);
    assert.deepEqual([drawReturn(rule, () => 0), drawReturn(rule, () => 1)], [0.3, 1.5]);
    assert.deepEqual([drawDepth(rule, () => 0), drawDepth(rule, () => 1)], [0, 6], 'and how far in one that comes late goes before that');
  },
  'two held in an opening step aside'(rule) {
    // In an opening of 3 m a body of 0.38 m may stand 1.07 m from the middle, in one of 4 m up to 1.57 m.
    const steps = (from, to, ...xs) => xs.map((x) => Math.round(stepAside(rule, x, from, to, 0.38) * 100) / 100);
    assert.deepEqual(steps(12, 15, 13.08, 13.92, 14.4, 14.6), [-0.55, 0.55, 0.17, 0]);
    assert.deepEqual(steps(4, 8, 4.4, 4.6, 6.1, 7.4), [0, -0.17, 0.55, 0.17], 'beyond 1.5 m of the middle nobody steps');
    assert.deepEqual(steps(0, 5, 0.9, 1.1), [0, -0.55]);
  },
  'touching one'(rule) {
    assert.deepEqual([1.75, 1.7, 1.325, 0.95, 0.5].map((d) => Math.round(headShare(rule.touch, d) * 100) / 100), [0, 0, 0.5, 1, 1]);
    let held = 0;
    let steps = 0;
    while (held < rule.touch.hold - 1e-9) { held = touchFor(rule.touch, held, 0.94, 1 / 20); steps++; }
    assert.equal(steps, 10, 'half a second');
    assert.equal(touchFor(rule.touch, 0.4, 0.96, 1 / 20), 0, 'a step away and it is forgotten');
  },
  'the player\'s shot'(rule) {
    const backs = [9, 7.9, 1, 4, 3, 5].map((x) => ({ x, z: 0 }));
    const shots = createShots(rule.shot);
    assert.deepEqual(shots.heard(0, 0, 0, backs).map((b) => b.x), [1, 3, 4], 'the three nearest');
    assert.deepEqual(shots.heard(0.75, 0, 0, backs), [], 'still the same shot');
    assert.deepEqual(shots.heard(0.8, 0, 0, backs).length, 3);
    assert.deepEqual(shots.heard(0.9, 0, 0, backs, true).map((b) => b.x), [1, 3, 4, 5, 7.9], 'a blast: all within 8 m');
    assert.deepEqual(shots.heard(1.6, 20, 0, backs), []);
  },
  'light and dark change in 0.6 s, and the leader is half lit'(rule) {
    const lights = {};
    play(rule, 12, (now, t, seen, core) => { ground(1)(now, t, seen, core); lights[t] = Math.round(core.light * 1000) / 1000; });
    assert.deepEqual([1, 1.3, 1.6, 3.95].map((t) => lights[t]), [1, 0.5, 0, 0]);
    assert.deepEqual([4, 4.3, 4.6, 8.95].map((t) => lights[t]), [0, 0.25, 0.5, 0.5]);
    assert.deepEqual([9, 9.3, 9.6].map((t) => lights[t]), [0.5, 0.75, 1]);
  },
  'what the part reads by itself is the design\'s'(rule) {
    assert.deepEqual([rule.turn.road, rule.turn.ground, rule.gen.near, rule.tail.near, rule.last.door, rule.held.foot], [25, 60, 1.6, 1.6, 6, 0.4]);
  },
};

for (const [name, check] of Object.entries(CHECKS)) test(`film: ${name}`, () => check(FILM));

/** Every number of the rules, by its path. */
function numbers(node, path = []) {
  if (typeof node === 'number') return [path];
  return Object.keys(node).flatMap((key) => numbers(node[key], [...path, key]));
}

test('film: every number has a check that notices when it is half as much again, or half of it', () => {
  const free = [];
  // (`behind` and `over.apart` are the road's to keep, and `held.spares` is the count's: test/campaign-film-part.test.js. `store` is the scene after the end: test/campaign-storeout.test.js. `walk` is who goes to the film: test/campaign-filmwalk.test.js.)
  for (const path of numbers(FILM).filter((p) => p[0] !== 'walk' && p[0] !== 'behind' && p[0] !== 'store' && !['over.apart', 'held.spares'].includes(p.join('.')))) {
    for (const by of [1.5, 0.5]) {
      const rule = structuredClone(FILM);
      const last = path.at(-1);
      const place = path.slice(0, -1).reduce((o, key) => o[key], rule);
      place[last] = place[last] === 0 ? 0.5 : place[last] * by;
      let noticed = false;
      for (const check of Object.values(CHECKS)) {
        try { check(rule); } catch { noticed = true; break; }
      }
      if (!noticed) free.push(`${path.join('.')} x ${by}`);
    }
  }
  assert.deepEqual(free, []);
});

// ---- whole runs, drawn ---------------------------------------------------------------------------------

/**
 * A player drawn from `seed` goes through the chapter: legs of the way at 1 to 5 m/s and halts, the can, the
 * tin and the hand after a while or never, companions who fall and stand up again, infected who are shot
 * sooner or later. Everything changes on twentieths of a second. The model counts who hunts: whoever the film
 * sets free or lets in, less those who are shot.
 */
function drawnRun(seed, hz, rule = FILM) {
  const dice = mulberry32(seed * 7919 + 1);
  const solo = dice() < 0.25;
  const size = solo ? 1 : 4;
  const pace = Array.from({ length: 400 }, () => (dice() < 0.25 ? 0 : 1 + 4 * dice()));      // m/s, for two seconds each
  const falls = Array.from({ length: 400 }, () => dice());
  const kills = 0.3 + 1.2 * dice();           // a second
  const lazy = !solo && dice() < 0.2;         // does nothing at the generator and at the machine
  const slow = 2 + 20 * dice();
  let metres = 0;
  let hunting = 0;
  let alive = 0;
  let read = 0;
  let owed = 0;
  let wantedAt = null;
  const seen = play(rule, 700, (now, t, said, core) => {
    for (; read < said.length; read++) {
      const e = said[read];
      if (e.phase === 'free') hunting++;
      if (e.phase === 'late' || e.phase === 'more') { hunting += e.types.length; alive += e.types.length; }
      if (e.phase === 'seats') alive += e.n;
      if (e.phase === 'light') hunting = 0;
    }
    const s = core.snapshot();
    const wants = s.gen === 'dead' || s.state === 'tail' || s.state === 'change';
    if (!wants) wantedAt = null;
    else if (wantedAt === null) wantedAt = t;
    const there = wants && !lazy && t - wantedAt > slow;
    const leg = Math.floor(t / 2) % 400;
    const ready = s.gen !== 'dead' && (s.state === 'road' || s.state === 'last');
    if (ready) metres += pace[leg] / GRID;
    if (s.state === 'road' && metres > 452) metres = 452;
    now.metres = metres;
    now.yard = metres > 232;
    now.line = metres > 437;
    now.feet = Math.max(1, size - Math.floor(falls[leg] * 1.5 * size) % size);
    now.mates = solo ? 0 : now.feet - 1;
    now.can = there ? 'you' : null;
    now.tin = there ? 'you' : null;
    now.hand = there && t - wantedAt > slow + 5 && falls[(leg + 7) % 400] < 0.7 ? 'you' : null;
    owed += kills / GRID;
    while (owed >= 1) { owed -= 1; if (hunting > 0) { hunting--; alive--; } }
    now.hunting = hunting;
    now.alive = alive;
    now.ready = Math.max(0, Math.min(18, alive - hunting));
    now.spent = s.film === 'dark' && s.since > 10 + slow / 2;
    now.quiet = falls[(leg + 3) % 400] > 0.05;
    now.door = metres > 511;
  }, { hz, rand: mulberry32(seed), power: false, solo });
  return { seen, solo };
}

/** The rules with every time of them a little longer, so that hardly a moment falls on the end of a step. */
function odd(rule) {
  const r = structuredClone(rule);
  const longer = (o, ...keys) => { for (const k of keys) o[k] = Array.isArray(o[k]) ? o[k].map((v) => v * 1.0371) : o[k] * 1.0371; };
  longer(r.tell, 'road', 'ground'); longer(r.turn, 'time'); longer(r.free, 'every'); longer(r.road, 'gap', 'least'); longer(r.gen, 'after', 'time', 'help', 'most');
  for (const d of r.road.darks) longer(d, 'most');
  longer(r.tail, 'left'); longer(r.change, 'time', 'help', 'helpTin', 'wait'); longer(r.late, 'every'); longer(r.last, 'most', 'clock', 'least', 'dark');
  longer(r.over, 'silence', 'every', 'pulse', 'door');
  return r;
}

test('film: steps of 1/240, 1/60 and 1/20 s give the same moments', () => {
  for (let run = 0; run < 24; run++) {
    const seed = 6021 + run % 12;
    const [a, b, c] = [240, 60, 20].map((hz) => drawnRun(seed, hz, run < 12 ? FILM : odd(FILM)).seen);
    for (const other of [b, c]) {
      assert.equal(other.length, a.length, `seed ${seed}`);
      a.forEach((e, i) => {
        const f = other[i];
        assert.ok(Math.abs(f.at - e.at) < 1e-6, `seed ${seed}: ${e.phase} at ${e.at}, and ${f.phase} at ${f.at}`);
        assert.deepEqual({ ...f, at: 0, seconds: 0 }, { ...e, at: 0, seconds: 0 });
      });
    }
    assert.ok(first(a, 'over'), `seed ${seed} came to the end of the film`);
  }
});

test('film: a pause changes nothing', () => {
  const act = ground(2, (now, t) => { if (t > 3 && t < 6) now.hand = null; });
  const core = createFilmCore(FILM, { rand: mulberry32(1), power: true });
  const now = filmInputs();
  now.feet = 4;
  now.ready = 9;
  const seen = [];
  for (let i = 0; i < 30 * 60; i++) {
    if (i % 3 === 0) act(now, i / 60, seen, core);
    const before = JSON.stringify(core.snapshot());
    assert.equal(core.step(0, now).length, 0);
    assert.equal(JSON.stringify(core.snapshot()), before);
    for (const e of core.step(1 / 60, now)) seen.push(e);
  }
  const whole = play(FILM, 30, (n, t, s, c) => { act(n, t, s, c); n.mates = 0; n.ready = 9; }, { hz: 60, rand: mulberry32(1) });
  assert.deepEqual(seen, [...whole]);
});

test('film: two hundred runs keep the law', () => {
  const kinds = {};
  for (let seed = 1; seed <= 200; seed++) {
    const { seen, solo } = drawnRun(seed, 20);
    let dark = null;
    let light = -Infinity;
    let set = 0;
    let seats = false;
    seen.forEach((e, i) => {
      const { metres, feet, hunting } = seen.when[i];
      if (e.phase === 'tell' && e.kind === 'road') {
        assert.ok(metres < 385, `seed ${seed}: a dark of the road begins at metre ${metres}`);
        assert.ok(!seats, `seed ${seed}: with the audience seated`);
        assert.ok(e.at - light > 12 - 1e-6, `seed ${seed}: after ${e.at - light} s of light`);
      }
      if (e.phase === 'dark') {
        dark = { at: e.at, kind: e.kind, feet };
        set = 0;
        kinds[e.kind] = (kinds[e.kind] || 0) + 1;
        if (e.kind === 'break') assert.ok(e.at - light > 7 - 1e-6, `seed ${seed}: a break after ${e.at - light} s of light`);
        if (e.kind === 'road') assert.ok(!seats, `seed ${seed}: dark on the road with the audience seated`);
      }
      if (e.phase === 'light') { light = e.at; dark = null; }
      if (e.phase === 'turn') dark = { at: e.at, kind: 'end', feet };
      if (e.phase === 'seats') { assert.ok(!dark, `seed ${seed}: the seats are filled in the dark`); seats = true; assert.ok(e.n <= 18); }
      if (e.phase === 'free') {
        assert.ok(dark, `seed ${seed}: somebody sets out while it plays`);
        assert.ok(e.at - dark.at > 1.2 - 1e-6, `seed ${seed}: somebody sets out ${e.at - dark.at} s into the dark`);
        const per = dark.kind === 'end' ? 4 : 2;
        assert.ok(hunting < per * feet, `seed ${seed}: ${hunting} hunt ${feet} when one more sets out`);
        set++;
        if (dark.kind === 'own' || dark.kind === 'ran') assert.ok(set <= 2 * dark.feet, `seed ${seed}: ${set} have set out in the change, ${dark.feet} on their feet`);
        if (dark.kind === 'break') assert.ok(set <= dark.feet, `seed ${seed}: ${set} in a break`);
      }
    });
    assert.ok(of(seen, 'late').reduce((n, e) => n + e.types.length, 0) <= (solo ? 6 : 14));
    assert.ok(of(seen, 'more').reduce((n, e) => n + e.types.length, 0) <= 10);
    assert.ok(times(seen, 'tell').length <= 5 + 1 + 1 + 3);
    assert.ok(first(seen, 'over') && first(seen, 'door'), `seed ${seed}: the film cannot be lost`);
  }
  for (const kind of ['road', 'gen', 'own', 'ran', 'break']) assert.ok(kinds[kind] > 20, `${kind}: ${kinds[kind]} in 200 runs`);
});

test('film: whoever stands still on the road meets nothing', () => {
  const still = (from) => play(FILM, 300, (now) => { now.metres = 60; }, { rand: mulberry32(3), power: false, from });
  assert.deepEqual([...still(60)], [], 'who starts there');
  assert.deepEqual(of(still(0), 'tell').length, 1, 'and who has come there meets the one of the way');
});

test('film: a try from the village has the road behind it and the audience before it', () => {
  const seen = play(FILM, 5, (now) => { now.metres = 425; }, { from: 425, rand: mulberry32(9) });
  assert.deepEqual(seen.map((e) => [e.phase, e.at]), [['seats', 0]]);
});

test('film: under the sheet they look at it and not along it', () => {
  const sheet = { x: -4.3, z: -357.65, half: 6.8 };
  assert.deepEqual(gazeAt(sheet, -5), { x: -5, z: -357.65 });
  assert.ok(Math.abs(gazeAt(sheet, 13).x - (-4.3 + 6.8 * 2 / 3)) < 1e-9);
});

test('film: the tell pumps twice and never dims in less than a fifth of a second', () => {
  assert.equal(tellLight(0), 1);
  assert.ok(Math.abs(tellLight(1) - 0.55) < 1e-9);
  let falls = 0;
  let down = false;
  let steepest = 0;
  for (let i = 1; i <= 1000; i++) {
    const d = tellLight(i / 1000) - tellLight((i - 1) / 1000);
    if (d > 0) down = false;
    else if (!down && d < -0.001) { down = true; falls++; }
    steepest = Math.max(steepest, -d * 1000 / 2.5);        // a second, in the shorter of the two tells
  }
  assert.equal(falls, 2);
  assert.ok(steepest < 1.7, `${steepest} of the light in a second: whole to dark takes 0.6 s or more`);
});

test('film: nothing is drawn but from the stream handed in, and always as often', () => {
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random'); };
  try {
    let draws = 0;
    const count = () => { draws++; return 0.5; };
    createFilmCore(FILM, { rand: count });
    assert.equal(draws, 9, 'five darks, three breaks, the tin');
    drawnRun(4, 20);
  } finally { Math.random = real; }
});
