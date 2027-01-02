// The tapes of the chapter that plays before a sheet (src/campaign/filmtape.js): the film's own tune and
// what goes round beside it, laid from numbers alone.
//
// What it pins:
//   - every strain is as long as its scene on the sheet, and each of its lines fills it to the last eighth
//   - in the wolves' strain nothing begins and nothing sounds on at the second at which the old man fires
//   - the tune leaves room: no strain of the road has all three instruments in more than a third of its time
//   - what is laid is what is written (the pitch of its long notes, read from the samples)
//   - a tape is laid in small pieces, is the same every time, never over full scale, and draws no number of the page
//   - what goes round closes: its last sample leads into its first
//   - which strain goes with which picture, how a tell slows it, and how far somebody is from a row of maize
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { FIRST, LASTS, SHOT_AT, TALES, pictureOf, reelsOf } from '../src/campaign/filmscenes.js';
import { fromRect, strainOf, tellRate } from '../src/campaign/filmsound.js';
import { layWhole, pitchOf, readLine, STRAINS, TAPES, tapeOrder } from '../src/campaign/filmtape.js';

/** The pictures that are on while a film plays, one after the other from its light on: [[name, seconds], ...]. */
function scenesOf(film) {
  const list = [];
  for (let k = 0; k < 6000; k++) {
    const name = pictureOf(film, (k + 0.5) / 100);
    if (list.length === 0 || list[list.length - 1][0] !== name) list.push([name, 0]);
    list[list.length - 1][1] = Math.round((list[list.length - 1][1] + 0.01) * 100) / 100;
  }
  return list;
}

const LINES = ['bow', 'reed', 'pluck'];
const tapes = {};
const tape = (id) => tapes[id] || (tapes[id] = layWhole(id));

test('film tapes: every strain is as long as its scene, and each of its lines fills it', () => {
  const { road, last } = reelsOf(FIRST);
  const seen = scenesOf({ state: 'road', film: 'play', number: null, round: road, from: 0 });
  assert.deepEqual(seen.slice(0, 4).map((s) => s[0]), road);
  const scenes = { ...Object.fromEntries(seen.slice(0, 4)) };
  const reel = scenesOf({ state: 'last', film: 'play', number: null, round: last, from: -2.6 });
  assert.deepEqual(reel.slice(0, 5).map((s) => s[0]), ['title', ...last]);
  Object.assign(scenes, Object.fromEntries(reel.slice(0, 5)));
  assert.deepEqual(Object.keys(scenes).sort(), ['title', 'walk', 'fire', ...TALES].sort(), 'between them the two reels show all there is');
  for (const [name, seconds] of Object.entries(scenes)) assert.equal(STRAINS[name].seconds, seconds, name);
  assert.equal(STRAINS.walk2.seconds, scenes.walk);
  assert.equal(STRAINS.last.seconds, scenes.walk);
  // One people, one tempo: no strain is played half as fast again as another, and all of them but the end are of the same five notes.
  for (const [id, { seconds, eighths }] of Object.entries(STRAINS)) assert.ok(id === 'fire' || (seconds / eighths > 0.4 && seconds / eighths <= 0.5), `${id}: ${seconds / eighths} s an eighth`);
  for (const id of ['walk', 'walk2', ...TALES]) for (const line of LINES) assert.ok([...STRAINS[id][line].matchAll(/[A-G]#?/g)].every(([note]) => ['D', 'E', 'F#', 'A', 'B'].includes(note)), `${id}, ${line}`);
  for (const [id, strain] of Object.entries(STRAINS)) {
    for (const line of LINES) assert.equal(readLine(strain[line]).length, strain.eighths, `${id}, ${line}`);
    assert.equal(TAPES[id].seconds, strain.seconds, `${id}: the tape is as long as the strain`);
  }
  assert.throws(() => readLine('H4:2'), /cannot be read/);
});

/** Every note of a strain in seconds: [{line, from, to}]. */
function notesOf(id) {
  const strain = STRAINS[id];
  const beat = strain.seconds / strain.eighths;
  return LINES.flatMap((line) => readLine(strain[line]).notes.map((n) => ({ line, from: n.at * beat, to: (n.at + n.len) * beat })));
}

test('film tapes: at the film\'s one shot the strain of the wolves is still', () => {
  const at = CONFIG.campaign.sound.film.shotAt;
  assert.ok(at === SHOT_AT && at + 1 < LASTS.fire, 'the second at which he fires on the cloth');
  const notes = notesOf('fire');
  assert.ok(notes.every((n) => n.to <= at + 1e-9 || n.from >= at + 0.9), 'no note goes over the shot, none begins in the second after it');
  assert.ok(notes.some((n) => Math.abs(n.to - at) < 1e-9), 'and one leads up to it');
  const [x] = tape('fire');
  const rate = TAPES.fire.rate;
  const rms = (from, to) => { let sum = 0; const a = Math.round(from * rate); const b = Math.round(to * rate); for (let i = a; i < b; i++) sum += x[i] * x[i]; return Math.sqrt(sum / (b - a)); };
  assert.ok(rms(at + 0.35, at + 0.9) < 0.12 * rms(at - 1.5, at - 0.1), 'heard: what is left is the ring of the string');
});

test('film tapes: the strains of the road leave room: in a quarter of the second of them nothing at all is heard, never three at once for long, and the last bar is empty but for a string that rings', () => {
  for (const id of ['walk', 'walk2', ...TALES]) {
    const notes = notesOf(id);
    const { seconds } = STRAINS[id];
    let all = 0;
    let none = 0;
    for (let t = 0.01; t < seconds; t += 0.02) {
      const on = LINES.filter((line) => notes.some((n) => n.line === line && n.from <= t && n.to > t)).length;
      if (on === 3) all += 1;
      if (on === 0) none += 1;
    }
    const whole = Math.floor((seconds - 0.01) / 0.02) + 1;
    assert.ok(all / whole < 1 / 3, `${id}: all three in ${(100 * all / whole).toFixed(0)} % of it`);
    assert.ok(notes.filter((n) => n.line !== 'pluck').every((n) => n.to <= seconds - 0.4), `${id}: bow and reed are done before its end`);
    if (id.startsWith('walk')) assert.ok(notes.filter((n) => n.line !== 'pluck').every((n) => n.to <= seconds * 28 / 32 + 1e-9), `${id}: neither bow nor reed in the last bar`);
    if (id === 'walk2') assert.ok(none / whole > 0.25, `${id}: nothing at all in ${(100 * none / whole).toFixed(0)} % of it`);
  }
});

/** How strongly a frequency is in a stretch of samples (a single bin of a Fourier sum, under a window). */
function strength(x, from, n, hz, rate) {
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    re += w * x[from + i] * Math.cos(2 * Math.PI * hz * i / rate);
    im += w * x[from + i] * Math.sin(2 * Math.PI * hz * i / rate);
  }
  return Math.hypot(re, im);
}

test('film tapes: the long notes of the bow stand at the pitch that is written', () => {
  for (const id of ['walk', 'last']) {
    const strain = STRAINS[id];
    const [x] = tape(id);
    const { rate } = TAPES[id];
    const beat = strain.seconds / strain.eighths;
    const long = readLine(strain.bow).notes.filter((n) => n.len >= 3);
    assert.ok(long.length >= 2);
    for (const n of long) {
      const from = Math.round((n.at + 0.8) * beat * rate);
      const size = Math.round(1.6 * beat * rate);
      const here = strength(x, from, size, n.hz, rate);
      for (const off of [-1, 1]) assert.ok(here > 3 * strength(x, from, size, n.hz * Math.pow(2, off / 12), rate), `${id}: ${n.hz.toFixed(1)} Hz at eighth ${n.at} against its neighbour`);
    }
  }
  assert.equal(pitchOf('A4'), 440);
});

test('film tapes: laid in small pieces, the same every time, inside full scale, and with no number of the page', () => {
  const random = Math.random;
  Math.random = () => { throw new Error('a tape drew from the page'); };
  try {
    const order = tapeOrder(reelsOf(FIRST));
    assert.deepEqual(order.slice().sort(), Object.keys(TAPES).sort(), 'every tape is laid');
    const other = tapeOrder(reelsOf(['rest', 'bridge', 'rain', 'ferry']));
    assert.deepEqual([other.slice().sort(), other.slice(0, 3), other.slice(-2)], [order.slice().sort(), ['fire', 'walk', 'rest'], ['rain', 'ferry']], 'in the order in which this film needs them');
    for (const id of order) {
      const { rate, seconds, sides, lay } = TAPES[id];
      const out = Array.from({ length: sides }, () => new Float32Array(Math.round(rate * seconds)));
      let pieces = 0;
      for (const piece of lay(...out)) { void piece; pieces += 1; }
      assert.ok(pieces >= 4, `${id}: ${pieces} pieces`);
      const again = tape(id);
      let peak = 0;
      let same = true;
      for (let s = 0; s < sides; s++) for (let i = 0; i < out[s].length; i++) { peak = Math.max(peak, Math.abs(out[s][i])); if (out[s][i] !== again[s][i]) same = false; }
      assert.ok(same, `${id}: the same twice`);
      assert.ok(peak > 0.05 && peak < 1, `${id}: its peak is ${peak.toFixed(3)}`);
    }
  } finally {
    Math.random = random;
  }
});

test('film tapes: what goes round closes without a step', () => {
  for (const [id, t] of Object.entries(TAPES)) {
    if (!t.loops) continue;
    for (const x of tape(id)) {
      let most = 0;
      for (let i = 1; i < x.length; i++) most = Math.max(most, Math.abs(x[i] - x[i - 1]));
      assert.ok(Math.abs(x[0] - x[x.length - 1]) <= most, `${id}: ${Math.abs(x[0] - x[x.length - 1]).toFixed(4)} from the last sample to the first, ${most.toFixed(4)} at the most within`);
    }
  }
  assert.deepEqual(Object.keys(TAPES).filter((id) => !TAPES[id].loops).sort(), Object.keys(STRAINS).sort(), 'the tune is what does not');
});

test('film sound: which strain goes with a picture, how a tell slows it, and the way to a row of maize', () => {
  assert.equal(strainOf('walk', false, 0), 'walk');
  assert.equal(strainOf('walk', false, 1), 'walk2');
  assert.equal(strainOf('walk', false, 2), 'walk');
  assert.equal(strainOf('walk', true, 1), 'last');
  assert.equal(strainOf('fire', true, 0), 'fire');
  assert.equal(strainOf('title', true, 0), 'title');
  for (const picture of [null, 'end', 5, 1]) assert.equal(strainOf(picture, false, 0), null);
  // Every picture of the walk to the sheet has a strain.
  for (const name of TALES) assert.equal(strainOf(name, false, 1), name);
  for (let t = 0; t < 90; t += 0.5) assert.ok(strainOf(pictureOf({ state: 'road', film: 'play', number: null, broken: false }, t), false, 0), `at ${t} s`);
  assert.equal(tellRate(0, 3, 0.7), 1);
  assert.ok(Math.abs(tellRate(1.5, 3, 0.7) - 0.85) < 1e-12);
  assert.ok(Math.abs(tellRate(9, 3, 0.7) - 0.7) < 1e-12);
  assert.equal(fromRect([0, 0, 2, 4], 1, 2), 0);
  assert.equal(fromRect([0, 0, 2, 4], 5, 8), 5);
});
