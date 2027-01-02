// The film on the cloth of a chapter that plays before a sheet: the strip that is painted once
// (src/campaign/filmpaint.js) and the cloth that shows it (src/campaign/cloth.js), in Node, with a canvas
// that only counts. What it pins: every picture has a place of its own on the strip and nothing is
// painted or uploaded again while the film runs; what is on when; how fast and how far the light may
// change (it never flutters, no light comes or goes at once, one shot in a round); that a page which asks
// for less motion gets none; that only a break burns; and whose shadow falls on the cloth, and how big.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createFilmCore, filmInputs, filmRule } from '../src/campaign/film-core.js';
import { BRIGHT, CLOTH, PICTURES, createCloth, flutter } from '../src/campaign/cloth.js';
import { FIRST, LASTS, SHOT_AT, TALES, onSheet, pictureOf, reelsOf, roundLasts } from '../src/campaign/filmscenes.js';
import { CELL_H, CELL_W, COLS, ROWS, STRIP, paintStrip } from '../src/campaign/filmpaint.js';
import { LEVEL } from '../src/campaign/levels/c2-willow.js';

const STEP = 1 / 60;
const LENS = [-4.5, 1.42, -368];
const AT = [-4.3, -380.58];
const cloth = (more = {}) => createCloth({ strip: null, lens: LENS, at: AT, ...more });
const plays = { state: 'tail', film: 'play', kind: null, light: 1, since: 100, left: 60, broken: 0, number: null };
const close = (a, b, d) => Math.abs(a - b) <= d;

/** A canvas that takes every call and counts them. */
function counting() {
  const state = { calls: 0, rects: [] };
  const grade = { addColorStop() {} };
  const g = new Proxy({}, {
    get(o, k) {
      if (k in o) return o[k];
      return (...args) => { state.calls += 1; if (k === 'rect') state.rects.push(args); return grade; };
    },
    set(o, k, v) { o[k] = v; return true; },
  });
  return { g, state };
}

test('the strip: every picture has a cell and a colour of its own, and there is room for all of them', () => {
  const places = Object.values(STRIP).flatMap((at) => (Array.isArray(at[0]) ? at : [at]));
  assert.equal(new Set(places.map(String)).size, places.length);
  for (const [cell, channel] of places) assert.ok(cell >= 0 && cell < COLS * ROWS && channel >= 0 && channel < 3, `${cell}, ${channel}`);
  assert.deepEqual([CELL_W * COLS, CELL_H * ROWS], [1024, 1536], 'one canvas of 1024 x 1536 points: six megabytes');
  const { g, state } = counting();
  paintStrip(g);
  assert.equal(state.rects.length, places.length, 'and every one of them is painted, inside its own cell');
  for (const rect of state.rects) assert.deepEqual(rect, [0, 0, CELL_W, CELL_H]);
});

test('the film: people who walk, two scenes that come and go, the bit with the wolves, and again; a reel begins with its number and its name and ends with the end', () => {
  const { road, last } = reelsOf(FIRST);
  const names = Array.from({ length: roundLasts(road) + LASTS.walk }, (_, t) => pictureOf({ ...plays, round: road, from: 0 }, t + 0.5));
  assert.deepEqual(names, [...road, 'walk'].flatMap((name) => Array(LASTS[name]).fill(name)));
  assert.deepEqual([5, 4, 3, 2, 1].map((number) => pictureOf({ state: 'leader', film: 'dark', number }, 0)), [5, 4, 3, 2, 1]);
  const reel = { ...plays, state: 'last', round: last, from: -2.6 };
  assert.deepEqual([0, 2.5, 2.7, 16.7].map((t) => pictureOf(reel, t)), ['title', 'title', 'walk', last[1]]);
  assert.deepEqual([pictureOf({ state: 'white', film: 'white' }, 0), pictureOf({ state: 'over', film: 'dark' }, 0), pictureOf({ ...reel, film: 'dark' }, 3)], ['end', 'end', null]);
  const all = ['walk', ...TALES, 'fire', 'end', 'title', 5];
  for (const name of [...all, 1, 2, 3, 4]) assert.ok(Number.isInteger(PICTURES[name]), `${name} can be shown`);
  assert.equal(new Set(all.map((name) => PICTURES[name])).size, all.length, 'each by a part of the material of its own');
  // The place before the sheet is never darker for a scene that comes and goes than for the wolves, nor brighter than for the walkers.
  for (const name of TALES) assert.ok(BRIGHT[name] >= BRIGHT.fire && BRIGHT[name] <= BRIGHT.walk, name);
});

test('the film: a run begins where its sound does, with the wolves on the cloth', () => {
  const c = cloth();
  c.begin();
  const film = createFilmCore(filmRule(CONFIG.campaign.film, LEVEL.film.metres), { rand: () => 0.5 }).snapshot();
  c.set(STEP, film, []);
  assert.equal(c.picture, 'fire');
  assert.deepEqual(onSheet(film, 0), ['fire', 0]);
});

/** A whole last act by the clock itself: the tail, the change, the leader, the last reel with its breaks, the end. Whoever plays does what is wanted at once. */
function act(sees) {
  const c = cloth();
  const { metres } = LEVEL.film;
  const core = createFilmCore(filmRule(CONFIG.campaign.film, metres), { rand: () => 0.5, from: metres.until + 1, power: true, solo: true });          // (to one alone it breaks three times)
  const now = filmInputs();
  Object.assign(now, { alive: 18, metres: metres.until + 2, line: true });
  c.begin();
  for (let i = 0; i < 60 * 240; i++) {
    const film = core.snapshot();
    c.set(STEP, film, []);
    sees(c, film);
    if (film.state === 'over' && film.door === 'open') break;
    if (film.state === 'change') Object.assign(now, { tin: 'you', hand: 'you' });
    if (film.state === 'last') { now.metres = Math.max(now.metres + 1.6 * STEP, metres.breaks[0] - 20); now.door = now.metres > metres.breaks[2] + 12; }
    core.step(STEP, now);
  }
}

test('the light of the film: it never flutters, no light comes or goes at once, and one shot in a round is all there is', () => {
  // The flutter by itself: how far, and how often it turns.
  let turns = 0;
  let was = [flutter(0), 0];
  for (let i = 1; i <= 600; i++) {
    const at = flutter(i * STEP);
    const up = Math.sign(at - was[0]);
    if (was[1] !== 0 && up !== was[1]) turns += 1;
    was = [at, up];
    assert.ok(Math.abs(at) <= 0.05, 'by a twentieth either way at most');
  }
  assert.ok(turns / 2 <= 4 * 10, `${turns / 20} times a second`);
  // Played for two rounds: the picture's light in every step.
  const c = cloth();
  const round = roundLasts(reelsOf(FIRST).road);
  let flashes = 0;
  let before = null;
  for (let i = 0; i < 2 * round * 60; i++) {
    c.set(STEP, plays, []);
    const lit = c.uniforms.uLight.value;
    assert.ok(lit >= 0.95 && lit <= 1.25, `${lit} at ${i * STEP} s`);
    if (before !== null && lit - before > 0.1) flashes += 1;
    before = lit;
  }
  assert.equal(flashes, 2, 'one shot in each round of the film');
  assert.ok(SHOT_AT + 1 < LASTS.fire);
});

test('the light of the film: from light to dark and from dark to light takes its time, whatever the clock does', () => {
  const was = {};
  const steepest = {};
  const seen = new Set();
  let breaks = 0;
  let film0 = null;
  act((c, film) => {
    for (const [what, lit] of [['cloth', c.uniforms.uLight.value], ['place', c.light]]) {
      const shot = c.uniforms.uPuff.value > 0.98;             // the shot (a fifth) is the one step there is
      if (was[what] !== undefined && !shot) steepest[what] = Math.max(steepest[what] || 0, Math.abs(lit - was[what]));
      was[what] = lit;
    }
    seen.add(film.state);
    if (film.film === 'dark' && film0 !== 'dark' && film.kind === 'break') breaks += 1;
    film0 = film.film;
  });
  assert.deepEqual([...seen], ['road', 'tail', 'change', 'leader', 'last', 'white', 'over'], 'it was the whole of it');
  assert.equal(breaks, 3);
  // Nothing else is faster than the clock's own fade, but for the flutter that lies on it.
  const most = STEP / CONFIG.campaign.film.fade;
  assert.ok(steepest.cloth <= most * 1.3 && steepest.place <= most * 1.3, `${JSON.stringify(steepest)} in a step, ${most} is the fade`);
});

test('the film on a page that asks for less motion: nothing flutters, nothing jumps, the shot gives no light', () => {
  const c = cloth({ calm: true });
  for (let i = 0; i < 30 * 60; i++) {
    c.set(STEP, plays, []);
    const U = c.uniforms;
    assert.deepEqual([U.uLight.value, U.uScratch.value, U.uStep.value, U.uWind.value, U.uSlip.value], [1, 0, 1, 0, 0]);
  }
  c.set(STEP, { ...plays, film: 'tell', kind: 'tail', light: 0.7, since: 1 }, []);
  assert.equal(c.uniforms.uSlip.value, 0, 'nor does the picture slip out of its frame');
  assert.ok(c.brown > 0.5, 'it browns all the same: that is what it has to say');
});

test('the film fails: it browns in the tell, and only one that breaks burns, once', () => {
  const c = cloth();
  const U = c.uniforms;
  const tell = (kind, since) => { c.set(STEP, { ...plays, state: 'last', film: 'tell', kind, light: 0.7, since }, []); return U.uBurn.value; };
  const dark = (kind, since) => { c.set(STEP, { ...plays, state: 'last', film: 'dark', kind, light: Math.max(0, 1 - since / 0.6), since }, []); return U.uBurn.value; };
  assert.deepEqual([tell('road', 2), tell('tail', 2.4), dark('own', 0.3), dark('ran', 1), dark('road', 1)], [0, 0, 0, 0, 0]);
  assert.equal(tell('break', 1.2), 0, 'first it browns');
  assert.ok(c.brown > 0.8);
  const burns = [tell('break', 1.6), tell('break', 2.4), dark('break', 0.2), dark('break', 0.6), dark('break', 5)];
  for (let i = 1; i < burns.length; i++) assert.ok(burns[i] >= burns[i - 1], String(burns));
  assert.ok(burns[4] > 1, 'nothing of it is left');
  dark('break', 0.8);
  assert.ok(U.uEmber.value > 0.5, 'the slip smoulders in the gate');
  dark('break', 5);
  assert.equal(U.uEmber.value, 0);
  c.set(STEP, { ...plays, state: 'last', broken: 1, kind: 'break' }, []);
  assert.deepEqual([U.uBurn.value, c.brown], [0, 0], 'and it is mended when it plays again');
});

test('the round marks in the corner: twice before a reel ends, and at no other time', () => {
  const c = cloth();
  const at = [];
  for (let left = 60; left > 0; left -= 0.1) { c.set(0.1, { ...plays, left }, []); if (c.uniforms.uCue.value) at.push(left); }
  assert.ok(at.length > 0 && at.every((left) => (left > 7.5 && left <= 8.01) || (left > 2.9 && left <= 3.41)), String(at.map((v) => v.toFixed(1))));
  c.set(0.1, { ...plays, state: 'road', left: null }, []);
  assert.equal(c.uniforms.uCue.value, 0);
});

test('a shadow on the cloth: on the line from the lens through whoever stands in the light, the bigger the nearer to the lens', () => {
  const c = cloth();
  const shades = (bodies, film = plays) => { c.set(STEP, film, bodies); return c.uniforms.uShade.value.filter((s) => s.w > 0).map((s) => s.toArray()); };
  const corridor = { x: -4.5, z: -374, tall: 1.75, gun: true };
  const [one] = shades([corridor]);
  const wide = CLOTH.w - 2 * CLOTH.border;
  const high = CLOTH.h - 2 * CLOTH.border;
  const k = (AT[1] - LENS[2]) / (corridor.z - LENS[2]);
  assert.ok(close(one[2] * high, 1.75 * k, 1e-6) && k > 2 && k < 2.2, `in the corridor it is ${k.toFixed(2)} times as high as they are`);
  assert.ok(close(one[0] * wide + AT[0] - wide / 2, LENS[0], 1e-6), 'straight before the lens it stands straight before the lens');
  const top = one[1] * high + CLOTH.y + CLOTH.border + one[2] * high;
  assert.ok(close(top, LENS[1] + (1.75 - LENS[1]) * k, 1e-6), 'and its head is where the line meets the cloth');
  const [near] = shades([{ ...corridor, z: -377.8 }]);
  assert.ok(near[2] < one[2]);
  assert.deepEqual(shades([{ ...corridor, z: -366 }]), [], 'nobody behind the machine has one');
  assert.deepEqual(shades([{ ...corridor, z: -383 }]), [], 'nor behind the cloth');
  assert.deepEqual(shades([{ ...corridor, x: 15 }]), [], 'nor beside the light');
  assert.equal(shades([corridor, corridor, corridor, corridor, corridor]).length, 4, 'four at the most');
  assert.deepEqual(shades([corridor], { ...plays, film: 'dark', kind: 'break', light: 0, since: 3 }), [], 'and in the dark nobody');
});

test('the cloth: how fine the strip is looked at is reckoned once, for a cloth that fills the view of a phone', () => {
  // Several looks for one, along the slope of a cloth seen from the side, made a frame before it twice as dear.
  const { mesh } = createCloth({ strip: null, lens: [0, 1.4, 13], at: [0, 0] });
  const shader = mesh.material.fragmentShader;
  assert.ok(!/textureGrad|texture2D|texture\(/.test(shader));
  assert.equal(shader.match(/textureLod\(/g).length, 1, 'in the one place all looks go through');
});

test('the cloth gives back what it is made of', () => {
  const c = cloth();
  let gone = 0;
  c.mesh.geometry.addEventListener('dispose', () => { gone += 1; });
  c.mesh.material.addEventListener('dispose', () => { gone += 1; });
  c.dispose();
  assert.equal(gone, 2);
  assert.ok(c.mesh instanceof THREE.Mesh);
});
