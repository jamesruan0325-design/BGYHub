// What is played from a tape in the chapter that plays before a sheet: the film's own tune, and the few
// sounds that go round for as long as something stands or runs (the crickets, the generator's one
// cylinder, the machine that shows the film, the tail of a reel that flaps). Every one of them is laid
// down here, sample by sample, from numbers alone: no recording, and nothing of the page's random
// stream. The sound system (src/audio.js) keeps them as buffers, so that a sound of eight minutes is
// one source and not a thousand notes; and a film that fails sinks in pitch and in speed at once, as a
// tape does that is slowed, because that is what it is.
//
// The tune. It is our own, bars of two in the five notes of D E F# A B, for a bowed string, a
// plucked one and a reed. Its strains are as long as the scenes they belong to (LASTS of
// src/campaign/filmscenes.js), so that the sound is of the picture:
//
//   walk    14 s   people on a road by night: the bowed string asks, the reed answers, and the last
//                  bar is empty. The second time round (`walk2`) the plucked string goes alone and what
//                  the bowed one asked is only hinted at: whoever hears it twenty times in a walk of
//                  eight minutes hears two of them, each with more rests than notes to the bar's end
//   ferry   11 s   the same question on the water: the bowed string takes twice as long over it, and the plucked
//                  one rocks under it, a stroke and its echo, like the pole
//   rain    10 s   it falls in single drops: the plucked string has the tune to itself, and leaves holes in it
//   rest    12 s   the slowest: the reed plays by the fire, and somebody hums one note
//   bridge  11 s   the child's: it goes up where the others go down, and the reed calls it twice
//   fire     8 s   the wolves: the plucked string runs, the bowed one trembles a half tone over it, and
//                  with the sixth bar, where the old man fires (SHOT_AT), everything is still
//   title    2.6 s the name of the film, when the last reel begins
//   last    14 s   that reel's own: they come home. The same five notes with the other end up, a sixth
//                  (G) that has been kept for it, and for the first time all three together
//
// The strains are written in eighths: 'F#5:3' is three of them, '-:2' a rest of two; '>' before a note
// draws it from the one before it, as a finger slides on a string; '.' after the length: quieter.
import { mulberry32 } from '../mathutil.js';

/** Samples a second of the tune and of what lies as low as it: the loudspeaker lets nothing through over 3200 Hz. */
export const LOW_RATE = 16000;
/** ... and of what lies higher. */
export const HIGH_RATE = 22050;
/** How many samples are laid before the work may be put off to the next frame. */
const PIECE = 2000;
const TAU = Math.PI * 2;

const STEPS = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

/** The pitch of a note by its name ('F#5'), in Hz. */
export function pitchOf(name) {
  const m = /^([A-G]#?)(\d)$/.exec(name);
  if (!m) throw new Error(`the tune: "${name}" is no note`);
  return 440 * Math.pow(2, (STEPS[m[1]] - 9) / 12 + (Number(m[2]) - 4));
}

/** One line of a strain as its notes: [{at, len (eighths), hz, from (Hz it is drawn from, or 0), loud}]; and its whole length. */
export function readLine(line) {
  const notes = [];
  let at = 0;
  let last = 0;
  for (const word of line.split(/[\s|]+/).filter(Boolean)) {
    const m = /^(>?)([A-G]#?\d|-):(\d+(?:\.\d+)?)(\.?)$/.exec(word);
    if (!m) throw new Error(`the tune: "${word}" cannot be read`);
    const len = Number(m[3]);
    if (m[2] !== '-') {
      const hz = pitchOf(m[2]);
      notes.push({ at, len, hz, from: m[1] ? last : 0, loud: m[4] ? 0.55 : 1 });
      last = hz;
    }
    at += len;
  }
  return { notes, length: at };
}

/**
 * The strains. seconds: how long it is; eighths: how many it is written in. bow, reed, pluck: the three
 * lines; `trembles`: the bow goes to and fro on every note of it.
 */
export const STRAINS = {
  walk: {
    seconds: 14, eighths: 32,
    bow: 'F#5:3 E5:1 | D5:2 B4:2 | A4:1 B4:1 >D5:2 | E5:3 -:1 | -:4 | -:4 | -:2 A4:2. | -:4',
    reed: '-:4 | -:4 | -:4 | -:4 | -:1 A5:1 F#5:2 | E5:1 F#5:1 >D5:2 | B4:3 -:1 | -:4',
    pluck: 'B3:2 -:2 | F#4:2. -:2 | D4:2 -:2 | A4:1. E4:1. -:2 | B3:2 -:2 | F#4:2. -:2 | E4:1. F#4:1. B4:2. | B3:2. -:2',
  },
  walk2: {
    seconds: 14, eighths: 32,
    bow: '-:4 | -:4 | -:4 | -:2 E5:2. | >F#5:3. -:1 | -:4 | -:4 | -:4',
    reed: '-:4 | -:4 | -:4 | -:4 | -:4 | -:2 A4:1. B4:1. | >D5:3. -:1 | -:4',
    pluck: 'B3:2 F#4:1 B4:1. | -:2 D4:2 | A3:2 E4:1 A4:1. | -:4 | B3:2 F#4:1 D5:1. | -:2 E4:2 | A4:1. F#4:1. B3:2 | -:4',
  },
  ferry: {
    seconds: 11, eighths: 24,
    bow: 'F#5:4 | >E5:1 >D5:3 | -:4 | A4:2. >B4:2. | >D5:4. | -:4',
    reed: '-:4 | -:4 | -:1 F#5:1. >E5:2. | -:4 | -:4 | -:4',
    pluck: 'B3:2 F#4:2. | B3:2 F#4:2. | D4:2 A4:2. | D4:2 A4:2. | B3:2 F#4:2. | B3:2. -:2',
  },
  rain: {
    seconds: 10, eighths: 24,
    bow: '-:4 | -:4 | -:4 | B4:2 A4:1. -:1 | -:4 | -:4',
    reed: '-:4 | -:4 | -:4 | -:4 | -:2 F#5:1 E5:1 | >D5:2. -:2',
    pluck: 'F#5:1 -:1 E5:1. D5:1 | -:1 B4:1 -:1 A4:1. | B4:1 -:1 D5:1 E5:1 | -:2 F#5:1. -:1 | E5:1 D5:1. -:1 B4:1 | A4:1 -:3',
  },
  rest: {
    seconds: 12, eighths: 24,
    bow: '-:4 | -:4 | -:4 | A4:4. | -:4 | -:4',
    reed: 'D5:2 E5:1 F#5:1 | >E5:3 -:1 | D5:1 B4:1 A4:2 | -:4 | A4:1 B4:1 >D5:2 | >B4:3. -:1',
    pluck: 'D4:4. | A3:4 | B3:4. | -:2 F#4:2. | D4:4. | B3:2. -:2',
  },
  bridge: {
    seconds: 11, eighths: 24,
    bow: '-:4 | -:4 | -:4 | F#5:1 E5:1 >D5:2 | -:4 | -:4',
    reed: 'D5:1 F#5:1 A5:2 | -:1 F#5:1 >A5:2 | >B5:3. -:1 | -:4 | A5:1 F#5:1 E5:1 F#5:1 | >D5:3. -:1',
    pluck: 'D4:2 A4:2. | D4:2 A4:2. | E4:2 B4:2. | -:4 | A3:2 E4:2. | D4:2. -:2',
  },
  fire: {
    seconds: 8, eighths: 32, trembles: true,
    bow: '-:4 | B4:4. | C5:4. | >B4:2 C5:2 | >D#5:4 | -:4 | -:2 >D5:2. | B4:2. -:2',
    reed: '-:4 | -:4 | -:3 F#5:1. | -:3 G5:1 | F#5:1 -:1 G5:1 -:1 | -:4 | -:4 | -:4',
    pluck: 'B3:1 B3:1. C4:1 B3:1. | B3:1 B3:1. C4:1 B3:1. | B3:1 B3:1. D#4:1 C4:1. | B3:1 B3:1. E4:1 D#4:1 | B3:1 F#4:1 E4:1 F#4:1 | -:4 | B3:2. -:2 | -:4',
  },
  title: {
    seconds: 2.6, eighths: 6,
    bow: '-:2 A4:1 >D5:3',
    reed: '-:3 F#5:1. A5:2',
    pluck: 'D4:0.5 A4:0.5 D5:0.5 F#5:0.5 A4:1. D4:3',
  },
  last: {
    seconds: 14, eighths: 32,
    bow: 'D5:2 E5:1 F#5:1 | A5:3 F#5:1 | E5:1 F#5:1 >E5:1 D5:1 | B4:2 -:2 | D5:1 E5:1 >F#5:2 | A5:2 >B5:2 | A5:1 F#5:1 >E5:2 | D5:3 -:1',
    reed: '-:4 | -:2 A4:2. | -:4 | -:2 A4:1. B4:1. | D5:2. >F#5:2. | F#5:2 >G5:2. | F#5:1 D5:1 B4:2. | A4:3. -:1',
    pluck: 'D4:1 A4:1. D5:1. A4:1. | F#4:1 A4:1. D5:1. A4:1. | G4:1 B4:1. D5:2. | A4:1 E4:1. A3:2 | B3:1 F#4:1. B4:1. F#4:1. | G4:1 B4:1. D5:1. B4:1. | A4:1 E4:1. A4:2. | D4:3 -:1',
  },
};

// ---- the three instruments ----------------------------------------------------------------------------

const TABLE = 1024;

/** One turn of a tone as a table: `level(n)` is the strength of its n-th partial, of which none lies over `top` Hz. */
function toneTable(hz, top, level) {
  const table = new Float32Array(TABLE + 1);
  const most = Math.max(1, Math.floor(top / hz));
  let sum = 0;
  for (let n = 1; n <= most; n++) {
    const a = level(n, n * hz);
    if (a === 0) continue;
    sum += a;
    // (Every partial begins at another point of its turn: together they are as loud and not so sharp.)
    const phase = n * n * 0.9;
    for (let i = 0; i < TABLE; i++) table[i] += a * Math.sin(TAU * n * i / TABLE + phase);
  }
  for (let i = 0; i < TABLE; i++) table[i] /= sum || 1;
  table[TABLE] = table[0];
  return table;
}

const bump = (hz, at, wide) => Math.exp(-(((hz - at) / wide) ** 2));
/** The body of a string box, and of a pipe of reed, as what they do to a partial at `hz`. */
const stringBody = (hz) => 0.35 + 1.1 * bump(hz, 780, 330) + 0.7 * bump(hz, 1750, 480) + 0.25 * bump(hz, 2700, 400);
const pipeBody = (hz) => 0.25 + 1.2 * bump(hz, 1180, 420) + 0.8 * bump(hz, 2400, 520);

/** How loud a note that is drawn or blown is, `t` s into it, of `len` s: it comes, swells a little, and goes. */
function breathOf(t, len, rise, fall) {
  if (t < rise) return t / rise;
  const end = len - fall;
  const held = 0.82 + 0.18 * Math.sin(Math.PI * Math.min(1, (t - rise) / Math.max(0.05, end - rise)));
  return t < end ? held : held * Math.max(0, 1 - (t - end) / fall);
}

/** A note of the bowed string or of the reed into `out` from sample `at` on. */
function* longNote(out, at, len, note, voice, trembles) {
  const { rate, level, rise, fall, vibrato, partial, body } = voice;
  const table = toneTable(note.hz, 3600, (n, hz) => partial(n) * body(hz));
  const samples = Math.min(out.length - at, Math.round(len * rate));
  const slide = note.from > 0 ? Math.log2(note.from / note.hz) : 0;
  let phase = 0;
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    // A finger that finds its place, and trembles once it is there.
    const drawn = slide * Math.exp(-t / 0.045);
    const shakes = vibrato.cents / 1200 * Math.sin(TAU * vibrato.hz * t) * Math.min(1, Math.max(0, (t - 0.16) / 0.3));
    phase += note.hz * Math.pow(2, drawn + shakes) / rate;
    phase -= Math.floor(phase);
    const k = phase * TABLE;
    const j = k | 0;
    const wave = table[j] + (table[j + 1] - table[j]) * (k - j);
    const bow = trembles ? 0.62 + 0.38 * Math.sin(TAU * 11 * t - 1.2) : 1;
    out[at + i] += wave * level * note.loud * bow * breathOf(t, len, rise, fall);
    if (i % PIECE === PIECE - 1) yield;
  }
}

const BOW = { rate: LOW_RATE, level: 1.35, rise: 0.075, fall: 0.1, vibrato: { hz: 5.4, cents: 17 }, partial: (n) => 1 / Math.pow(n, 0.85), body: stringBody };
const REED = { rate: LOW_RATE, level: 0.95, rise: 0.04, fall: 0.07, vibrato: { hz: 4.7, cents: 9 }, partial: (n) => (n % 2 ? 1 : 0.32) / Math.pow(n, 0.6), body: pipeBody };

/** A note of the plucked string: a burst goes round in a line as long as its pitch, and loses its edge at every turn. */
function* pluckedNote(out, at, note, random) {
  const rate = LOW_RATE;
  const turn = rate / note.hz - 0.5;                 // (the half sample is what the filter below holds back)
  const size = Math.ceil(turn) + 2;
  const line = new Float32Array(size);
  let soft = 0;
  for (let i = 0; i < size; i++) { soft += (random() * 2 - 1 - soft) * 0.55; line[i] = soft; }
  const lasts = Math.min(out.length - at, Math.round(rate * 1.5));
  const keeps = Math.pow(0.001, 1 / (note.hz * 1.35));         // 60 dB down after so many seconds
  const level = 0.85 * note.loud;
  let w = 0;
  let before = 0;
  for (let i = 0; i < lasts; i++) {
    let r = w - turn;
    if (r < 0) r += size;
    const j = r | 0;
    const u = r - j;
    const now = line[j] * (1 - u) + line[(j + 1) % size] * u;
    const next = (now + before) * 0.5 * keeps;
    before = now;
    line[w] = next;
    w = w + 1 === size ? 0 : w + 1;
    const edge = i < 24 ? i / 24 : i > lasts - 400 ? (lasts - i) / 400 : 1;
    out[at + i] += now * level * edge;
    if (i % PIECE === PIECE - 1) yield;
  }
}

/** One strain: the three lines, then what a worn film adds to them, a hiss and a crackle that are there in the rests too. */
function* layStrain(out, id) {
  const strain = STRAINS[id];
  const eighth = strain.seconds / strain.eighths;
  const random = mulberry32(0x51ee1 + id.length * 977 + id.charCodeAt(0));
  for (const [line, voice] of [['bow', BOW], ['reed', REED]]) {
    for (const note of readLine(strain[line]).notes) {
      yield* longNote(out, Math.round(note.at * eighth * LOW_RATE), note.len * eighth * 0.985, note, voice, line === 'bow' && !!strain.trembles);
    }
  }
  for (const note of readLine(strain.pluck).notes) yield* pluckedNote(out, Math.round(note.at * eighth * LOW_RATE), note, random);
  let tick = 0;
  for (let i = 0; i < out.length; i++) {
    if (random() < 1.4 / LOW_RATE) tick = (random() < 0.5 ? -1 : 1) * (0.03 + 0.05 * random());
    const edge = Math.min(1, i / 160, (out.length - 1 - i) / 480);
    const x = out[i] * LEVEL;
    // The amplifier of a village set: what is loud is rounded off.
    out[i] = (x / Math.sqrt(1 + x * x * 0.7) + (random() * 2 - 1) * 0.004 + tick) * edge;
    tick *= -0.72;
    if (i % PIECE === PIECE - 1) yield;
  }
}
const LEVEL = 0.62;              // of the three together, before the amplifier

// ---- what goes round --------------------------------------------------------------------------------------

/** Five crickets that do not listen to each other: [Hz, chirps in the loop, pulses to a chirp, level, where between left and right]. */
const CRICKETS = [[4310, 15, 3, 1, -0.75], [4620, 13, 3, 0.75, 0.6], [4130, 11, 4, 0.6, 0.15], [4880, 17, 2, 0.4, -0.3], [3950, 9, 3, 0.5, 0.95]];
const NIGHT = 9;                 // s of their loop

function* layCrickets(left, right) {
  const rate = HIGH_RATE;
  const random = mulberry32(0xc41c);
  const n = left.length;
  for (const [hz, chirps, pulses, level, side] of CRICKETS) {
    const l = level * Math.cos((side + 1) * Math.PI / 4);
    const r = level * Math.sin((side + 1) * Math.PI / 4);
    // Each of them rests once in the loop, somewhere, for two chirps.
    const rest = Math.floor(random() * chirps);
    for (let c = 0; c < chirps; c++) {
      if (c === rest || c === (rest + 1) % chirps) continue;
      const start = ((c + (random() - 0.5) * 0.12) / chirps) * n;
      for (let p = 0; p < pulses; p++) {
        const from = Math.round(start + p * 0.034 * rate);
        const len = Math.round(0.021 * rate);
        const loud = 0.16 * (0.7 + 0.3 * (p + 1) / pulses);
        for (let i = 0; i < len; i++) {
          const env = Math.sin(Math.PI * i / len);
          const x = Math.sin(TAU * (hz - 60 * i / len) * i / rate) * env * env * loud;
          const at = (((from + i) % n) + n) % n;
          left[at] += x * l;
          right[at] += x * r;
        }
      }
    }
    yield;
  }
}

/** Firings in the generator's loop, and the loop's seconds: one cylinder, some 780 turns a minute. */
export const FIRINGS = 26;
const RUN = 4;

/** The generator: one cylinder, and it is not a good one. Each firing comes a little early or late, some pull and some do not. */
function* layDiesel(out) {
  const rate = LOW_RATE;
  const random = mulberry32(0xd1e5);
  const n = out.length;
  for (let k = 0; k < FIRINGS; k++) {
    const at = Math.round(((k + (random() - 0.5) * 0.16) / FIRINGS) * n);
    const pulls = k % 7 === 5 ? 0.45 : 0.8 + 0.3 * random();
    let low = 0;
    let band = 0;
    let turn = 0;
    const len = Math.round(0.3 * rate);
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      turn += (62 + 70 * Math.exp(-t / 0.02)) / rate;
      const thump = Math.sin(TAU * turn) * Math.exp(-t / 0.055) * Math.min(1, i / 20);
      // The exhaust: a breath of noise through a pipe that rings at some 640 Hz. It and the valve are what a small loudspeaker has of it.
      const white = random() * 2 - 1;
      const cut = 2 * Math.sin(Math.PI * 640 / rate);
      low += cut * band;
      band += cut * (white * Math.exp(-t / 0.045) - low - 0.55 * band);
      const tick = i < 200 ? Math.sin(TAU * 1700 * t) * Math.exp(-t / 0.0032) : 0;
      out[(((at + i) % n) + n) % n] += (0.32 * thump + 0.72 * band + 0.23 * tick) * pulls * Math.min(1, (len - i) / 200);
    }
    if (k % 2 === 1) yield;
  }
}

/** What the claw of the machine does in a second: one frame less than it should, on this voltage. */
export const CLICKS = 18;
const SHOW = 2;

/** The machine that shows the film: eighteen times a second a claw pulls, and a blade goes by; and the wheel of the reel over it. */
function* layProjector(out) {
  const rate = HIGH_RATE;
  const random = mulberry32(0x9f0);
  const n = out.length;
  for (let k = 0; k < CLICKS * SHOW * 2; k++) {
    const claw = k % 2 === 0;
    const at = Math.round((k / (CLICKS * SHOW * 2)) * n + (random() - 0.5) * 0.002 * rate);
    const len = Math.round((claw ? 0.02 : 0.012) * rate);
    const hz = claw ? 2150 : 3300;
    const level = (claw ? 0.62 : 0.22) * (0.85 + 0.3 * random());
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      const x = ((random() * 2 - 1) * 0.6 + Math.sin(TAU * hz * t) * 0.7) * Math.exp(-t / (claw ? 0.0035 : 0.002)) * Math.min(1, i / 6);
      out[(((at + i) % n) + n) % n] += x * level;
    }
    if (k % 12 === 11) yield;
  }
  yield;
  // The motor, and the reel, which turns once in the loop and rubs at one place.
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const round = 0.5 + 0.5 * Math.cos(TAU * i / n);
    out[i] += 0.035 * Math.sin(TAU * 150 * t) + 0.02 * Math.sin(TAU * 450 * t) + 0.018 * Math.sin(TAU * 1050 * t) * round;
    if (i % PIECE === PIECE - 1) yield;
  }
}

/** How often a second the end of a film that has run out strikes the arm it ran over. */
export const FLAPS = 5.5;

/** The reel has run out, and its tail strikes at every turn of the wheel. */
function* layFlap(out) {
  const rate = HIGH_RATE;
  const random = mulberry32(0xf1a9);
  const n = out.length;
  const strokes = Math.round(FLAPS * n / rate);
  for (let k = 0; k < strokes; k++) {
    const at = Math.round((k + (random() - 0.5) * 0.06) / strokes * n);
    const level = 0.6 + 0.35 * random();
    const len = Math.round(0.07 * rate);
    let soft = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      soft += ((random() * 2 - 1) - soft) * 0.5;
      const slap = soft * Math.exp(-t / 0.011) * 1.1;
      const board = Math.sin(TAU * 330 * t) * Math.exp(-t / 0.018) * 0.35;
      out[(((at + i) % n) + n) % n] += (slap + board) * level * Math.min(1, i / 10);
    }
    if (k % 2 === 1) yield;
  }
  yield;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    out[i] += 0.03 * Math.sin(TAU * 150 * t) + 0.018 * Math.sin(TAU * 450 * t);
  }
}

/**
 * The tapes. rate: samples a second; seconds; sides: 1 or 2; loops: it goes round without a seam; lay(...sides):
 * a generator that fills them, and stops to breathe every few thousand samples.
 */
export const TAPES = {
  ...Object.fromEntries(Object.keys(STRAINS).map((id) => [id, { rate: LOW_RATE, seconds: STRAINS[id].seconds, sides: 1, loops: false, lay: (out) => layStrain(out, id) }])),
  crickets: { rate: HIGH_RATE, seconds: NIGHT, sides: 2, loops: true, lay: layCrickets },
  diesel: { rate: LOW_RATE, seconds: RUN, sides: 1, loops: true, lay: layDiesel },
  projector: { rate: HIGH_RATE, seconds: SHOW, sides: 1, loops: true, lay: layProjector },
  flap: { rate: HIGH_RATE, seconds: 2, sides: 1, loops: true, lay: layFlap },
};

/**
 * The order in which they are laid when a run begins: what is heard first comes first. `road`, `last`: the scenes of its
 * two reels (reelsOf of src/campaign/filmscenes.js).
 */
export function tapeOrder({ road, last }) {
  const tales = (round) => round.filter((name) => name !== 'walk' && name !== 'fire');
  const [one, other] = tales(road);
  return ['fire', 'walk', one, 'crickets', other, 'walk2', 'diesel', 'projector', 'flap', 'title', 'last', ...tales(last)];
}

/** A tape laid at one go, as its sides (for the tests and the tools). */
export function layWhole(id) {
  const tape = TAPES[id];
  const sides = Array.from({ length: tape.sides }, () => new Float32Array(Math.round(tape.seconds * tape.rate)));
  for (const piece of tape.lay(...sides)) void piece;
  return sides;
}
