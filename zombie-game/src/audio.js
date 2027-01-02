// Fully synthesised WebAudio sound for 尸潮之夜: every gunshot, groan, sting and the ambient and
// music beds are built from oscillators and noise at run time — there are no audio files.
//
// Signal flow (built lazily by unlock(), which must run inside a user gesture):
//
//   one-shot voice ─▶ [distance low-pass] ─▶ voice gain ─▶ [stereo panner] ─▶ bus
//                                               └─▶ send ─▶ reverb (generated impulse response)
//   sfx, voices, ambient, reverb return ─▶ muffle (low-pass that closes when badly hurt / dead) ─┐
//   music, ui ─────────────────────────────────────────────────────────────────────────────────┤
//   master gain (volume / mute / hidden tab) ─▶ limiter (DynamicsCompressor) ─▶ trim ─▶ soft clip ─▶ output
//
// One-shot sounds are pure builders `(audioContext, destination, startTime, params) → seconds`
// collected in the SOUNDS catalogue, so each of them can be rendered through an OfflineAudioContext.
// The live system adds voice management on top: a cap on simultaneous voices with priorities,
// per-sound rate limits, distance/pan spatialisation, and explicit stop + disconnect of every node.
import { clamp, clamp01, damp, lerp, smoothstep } from './mathutil.js';
import { TAPES } from './campaign/filmtape.js';

const MAX_ONE_SHOTS = 24;        // simultaneous one-shot voices (zombie voices included)
const MAX_ZOMBIE_VOICES = 6;     // of which zombie vocalisations
const MAX_MUSIC_NOTES = 12;      // scheduled notes of the music bed (counted separately)
const POOL_SIZE = 48;            // voice records; the slack holds voices that are fading out after a steal
const START_DELAY = 0.006;       // schedule slightly ahead so attacks are never truncated
const RELEASE_PAD = 0.06;        // seconds a voice is kept after its builder's reported length
const MUSIC_LOOKAHEAD = 0.25;    // seconds of music scheduled ahead of the audio clock
const START_GRACE_FRAMES = 45;   // update() calls a freshly unlocked context gets to start running
const AIR = 24;                  // metres in which the air takes a sound's highs to a third (the exponent of the low-pass)
const MIN_AUDIBLE = 0.006;       // spatial gain below which a sound is not worth a voice
const LOW_HEALTH = 0.3;          // health fraction under which the heartbeat starts
const HORDE_FULL = 26;           // living zombies at which the music intensity tops out
const MAX_ERRORS = 5;            // audio shuts itself down after this many unexpected exceptions
const HIDE_FADE = 0.08;          // time constant of the fade to silence when the tab goes to the background …
const SHOW_FADE = 0.15;          // … and of the fade back in
const IDLE_SUSPEND = 0.4;        // seconds of silence in the pause menu before the context is put to sleep
const VOLUME_SETTLE = 0.15;      // seconds the volume slider has to rest before its sample click
const UNLOCK_QUIET = 0.3;        // seconds after a weapon unlock during which the switch rustle is left out
const HIT_DELAY = 0.05;          // a body hit sounds this long after the shot, once the muzzle crack has died away
const REAR_CUTOFF = 1500;        // Hz: low-pass on a sound that is straight behind the listener

const GROUP_SHOT = 0;
const GROUP_ZOMBIE = 1;
const GROUP_MUSIC = 2;

const BUS_LEVEL = { sfx: 0.85, voices: 0.8, ambient: 0.5, music: 0.55, ui: 0.7 };
// The second game's two buses (made when a campaign run begins, gone when it is left): its cues
// that belong to the player's own body and hands, and its bed.
const ROAD_LEVEL = { cues: 0.8, bed: 0.15 };
/** The level of every bus, for a tool that measures a sound at the level it reaches the master chain with. */
export const MIX_LEVELS = { ...BUS_LEVEL, road: ROAD_LEVEL.cues, roadBed: ROAD_LEVEL.bed };
const ROAD_GUN_GAIN = 0.6;       // a companion's gun against the player's own, unless CONFIG.campaign.squad.sound.gain says otherwise
const ROAD_GUN_VOICES = 2;       // one-shot voices one companion's gun may hold at once (CONFIG.campaign.squad.sound.voicesEach)
const ROAD_CUE_VOICES = 4;       // one-shot voices the mode's cues may hold at once, unless CONFIG.campaign.sound.cueVoices says otherwise
const ROAD_LONG_VOICES = 3;       // of the 24: the loudspeaker, what runs near by (the machine or the generator), the crickets
const ROAD_FOLLOW = 0.05;        // time constant with which a followed cue moves to where it is heard from now
const ROAD_CLOSE = 0.12;         // seconds a bed that was left is given to fade before its nodes are freed
const REVERB_RETURN = 1;
const REVERB_SECONDS = 2.4;

const EMPTY = Object.freeze({});

// =========================================================================================
// Synthesis toolkit
// =========================================================================================

/** While a voice or a bed is being built, every node made by the helpers below is collected here. */
let sink = null;

function keep(node) {
  if (sink !== null) sink.push(node);
  return node;
}

function mkGain(ac, value) {
  const g = ac.createGain();
  g.gain.value = value;
  return keep(g);
}

function mkFilter(ac, type, freq, q) {
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return keep(f);
}

/** Oscillator running from t0 until t1 (t1 = 0: until its owner stops it). */
function mkOsc(ac, type, freq, t0, t1) {
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.start(t0);
  if (t1 > 0) o.stop(t1);
  return keep(o);
}

/** Looping noise from a random point of the shared buffer. kind: 'white' | 'pink' | 'brown'. */
function mkNoise(ac, kind, t0, t1) {
  const s = ac.createBufferSource();
  const buffer = noiseBuffer(ac, kind);
  s.buffer = buffer;
  s.loop = true;
  s.start(t0, Math.random() * (buffer.duration - 0.1));
  if (t1 > 0) s.stop(t1);
  return keep(s);
}

const NOISE_SECONDS = 2.5;
const noiseSets = new WeakMap();     // BaseAudioContext → { white?, pink?, brown? }

function noiseBuffer(ac, kind) {
  let set = noiseSets.get(ac);
  if (!set) { set = {}; noiseSets.set(ac, set); }
  return set[kind] || (set[kind] = makeNoise(ac, kind));
}

function makeNoise(ac, kind) {
  const rate = ac.sampleRate;
  const data = takePrepared(kind, rate) || noiseData(kind, rate);
  const buffer = ac.createBuffer(1, data.length, rate);
  buffer.getChannelData(0).set(data);
  return buffer;
}

/** The samples of one noise loop at `rate`. */
function noiseData(kind, rate) {
  const len = Math.floor(rate * NOISE_SECONDS);
  const fade = Math.floor(rate * 0.05);
  const raw = new Float32Array(len + fade);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'pink') {
      // Paul Kellet's economy filter: about −3 dB per octave.
      b0 = 0.99765 * b0 + w * 0.0990460;
      b1 = 0.96300 * b1 + w * 0.2965164;
      b2 = 0.57000 * b2 + w * 1.0526913;
      raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
    } else if (kind === 'brown') {
      // Leaky integrator: about −6 dB per octave.
      b0 = (b0 + 0.02 * w) / 1.02;
      raw[i] = b0 * 3.5;
    } else {
      raw[i] = w;
    }
  }
  // Equal-power cross-fade of the overhang into the head: the loop point of the filtered kinds is seamless.
  for (let i = 0; i < fade; i++) {
    raw[i] = raw[i] * Math.sqrt(i / fade) + raw[len + i] * Math.sqrt(1 - i / fade);
  }
  return raw.subarray(0, len);
}

/**
 * Stereo impulse response for the ConvolverNode "reverb": decaying noise that gets darker toward
 * the tail, after a short pre-delay. No feedback loop anywhere, so it can never run away.
 * Use it with `convolver.normalize = false`: the raw decaying noise is scaled to unit energy
 * BEFORE it is filtered, so the reverb has about unity gain in its pass band — a steady sound
 * comes back as loud as it was sent, a short hit as a much quieter tail — and the filters only
 * take away (rumble below ~150 Hz, and more and more of the highs as the tail decays).
 */
export function makeImpulseResponse(ac, seconds) {
  const rate = ac.sampleRate;
  const ir = ac.createBuffer(2, Math.floor(rate * seconds), rate);
  for (let ch = 0; ch < 2; ch++) {
    const ready = seconds === REVERB_SECONDS ? takePrepared(REVERB_PARTS[ch], rate) : null;
    ir.getChannelData(ch).set(ready || impulseData(rate, seconds));
  }
  return ir;
}

/** The samples of one channel of the impulse response at `rate`. */
function impulseData(rate, seconds) {
  const len = Math.floor(rate * seconds);
  const pre = Math.floor(rate * 0.012);
  const span = len - pre;
  const rumble = Math.min(0.5, (2 * Math.PI * 150) / rate);     // one-pole coefficient for 150 Hz
  const data = new Float32Array(len);
  let energy = 0;
  for (let i = pre; i < len; i++) {
    const x = (i - pre) / span;
    data[i] = (Math.random() * 2 - 1) * (1 - x) * (1 - x) * Math.exp(-3.2 * x);
    energy += data[i] * data[i];
  }
  const scale = 1 / Math.sqrt(energy);
  let lp = 0;
  let low = 0;
  for (let i = pre; i < len; i++) {
    const x = (i - pre) / span;
    lp += (0.45 - 0.38 * x) * (data[i] * scale - lp);           // low-pass that closes over time
    low += rumble * (lp - low);
    data[i] = lp - low;                                         // minus the lows = high-pass
  }
  return data;
}

// ---- sample data prepared before the first gesture ------------------------------------------
// Filling the noise loops and the impulse response is most of the script work of starting the
// sound engine, and it would all land on the tap that starts the game. None of it needs an
// AudioContext (which may only be created inside that gesture), only its sample rate, and nearly
// every output device runs at one of two. So while the title screen is up the data is computed
// for both, one buffer per idle slice. Whatever is not ready when the context is created — or
// was prepared for another rate — is computed on the spot.

const PREPARE_RATES = [48000, 44100];
const REVERB_PARTS = ['reverb-left', 'reverb-right'];
const PREPARE_PARTS = [...REVERB_PARTS, 'pink', 'brown', 'white'];   // most expensive first
const PREPARE_STEPS = PREPARE_RATES.length * PREPARE_PARTS.length;
const PREPARE_TIMEOUT = 100;         // ms an idle slice may be put off while the frame loop keeps the thread busy
const prepared = new Map();          // 'pink@48000' → Float32Array
let prepareStep = -1;                // −1 = not started; PREPARE_STEPS = finished or called off

function contextClass() {
  return typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext || null) : null;
}

function takePrepared(part, rate) {
  const key = part + '@' + rate;
  const data = prepared.get(key);
  if (!data) return null;
  prepared.delete(key);
  return data;
}

function startPreparing() {
  if (prepareStep >= 0) return;
  prepareStep = contextClass() ? 0 : PREPARE_STEPS;    // no WebAudio, nothing to prepare for
  if (prepareStep === 0) scheduleSlice();
}

function stopPreparing() {
  prepareStep = PREPARE_STEPS;
  prepared.clear();
}

function scheduleSlice() {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(prepareSlice, { timeout: PREPARE_TIMEOUT });
  else setTimeout(prepareSlice, PREPARE_TIMEOUT);
}

function prepareSlice() {
  if (prepareStep >= PREPARE_STEPS) return;
  const rate = PREPARE_RATES[Math.floor(prepareStep / PREPARE_PARTS.length)];
  const part = PREPARE_PARTS[prepareStep % PREPARE_PARTS.length];
  prepared.set(part + '@' + rate, REVERB_PARTS.includes(part) ? impulseData(rate, REVERB_SECONDS) : noiseData(part, rate));
  if (++prepareStep < PREPARE_STEPS) scheduleSlice();
}

/** Percussive envelope: silence → `peak` in `attack` s → exponential decay (−60 dB after `decay` s). */
function perc(param, t0, peak, attack, decay) {
  param.setValueAtTime(0, t0);
  param.linearRampToValueAtTime(peak, t0 + attack);
  param.exponentialRampToValueAtTime(peak * 0.001, t0 + attack + decay);
  param.linearRampToValueAtTime(0, t0 + attack + decay + 0.01);
}

/** Swell envelope: linear attack, hold, then a natural (exponential) release of about `release` s. */
function swell(param, t0, peak, attack, hold, release) {
  param.setValueAtTime(0, t0);
  param.linearRampToValueAtTime(peak, t0 + attack);
  param.setValueAtTime(peak, t0 + attack + hold);
  param.setTargetAtTime(0, t0 + attack + hold, release / 5);
}

/** Exponential glide of a (positive) parameter. */
function glide(param, t0, from, to, seconds) {
  param.setValueAtTime(from, t0);
  param.exponentialRampToValueAtTime(to, t0 + seconds);
}

function spreadBy(amount) {
  return 1 + (Math.random() * 2 - 1) * amount;
}

/**
 * Enveloped noise through one filter. `f1` > 0 sweeps the cutoff from f0 to f1 over the hit.
 * Returns the seconds after t0 at which the layer is silent.
 */
function noiseHit(ac, dest, t0, peak, attack, decay, type, f0, f1, q, kind) {
  const len = attack + decay + 0.02;
  const src = mkNoise(ac, kind, t0, t0 + len);
  const filter = mkFilter(ac, type, f0, q);
  if (f1 > 0) glide(filter.frequency, t0, f0, f1, attack + decay);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, peak, attack, decay);
  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
  return len;
}

/** Enveloped oscillator. `f1` > 0 glides the pitch from f0 to f1 within `sweep` seconds. */
function toneHit(ac, dest, t0, peak, attack, decay, type, f0, f1, sweep) {
  const len = attack + decay + 0.02;
  const osc = mkOsc(ac, type, f0, t0, t0 + len);
  if (f1 > 0) glide(osc.frequency, t0, f0, f1, sweep);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, peak, attack, decay);
  osc.connect(env);
  env.connect(dest);
  return len;
}

/** Small metallic tick: a narrow band of noise plus a very short ping. */
function click(ac, dest, t0, peak, freq, decay) {
  noiseHit(ac, dest, t0, peak, 0.0008, decay, 'bandpass', freq, 0, 5, 'white');
  toneHit(ac, dest, t0, peak * 0.5, 0.0008, decay * 0.7, 'triangle', freq * 0.62, 0, 0);
}

/** Debris: band-passed noise whose level follows a curve of random spikes that thin out. */
function rattle(ac, dest, t0, peak, seconds, freq, q, density) {
  const src = mkNoise(ac, 'white', t0, t0 + seconds + 0.02);
  const filter = mkFilter(ac, 'bandpass', freq, q);
  const env = mkGain(ac, 0);
  const n = Math.max(8, Math.round(seconds * 90));
  const curve = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    const fade = 1 - i / n;
    if (Math.random() < density) curve[i] = peak * (0.3 + 0.7 * Math.random()) * fade;
  }
  env.gain.setValueCurveAtTime(curve, t0, seconds);
  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
}

/** Soft sustained note (triangle + a quiet octave) for chords. */
function padNote(ac, dest, t0, freq, peak, attack, hold, release) {
  const end = t0 + attack + hold + release + 0.05;
  const env = mkGain(ac, 0);
  swell(env.gain, t0, peak, attack, hold, release);
  const body = mkOsc(ac, 'triangle', freq, t0, end);
  const air = mkOsc(ac, 'sine', freq * 2, t0, end);
  air.detune.value = 6;
  const airGain = mkGain(ac, 0.3);
  body.connect(env);
  air.connect(airGain);
  airGain.connect(env);
  env.connect(dest);
}

// =========================================================================================
// Voices (zombies and the player's grunt): detuned saw/pulse sources → moving formant filters
// =========================================================================================

const FORMANT_LEVELS = [1, 0.7, 0.4];

/**
 * @typedef {object} VoicePreset
 * @property {number} f0        base pitch in Hz
 * @property {number} dur       seconds
 * @property {number[]} bend    pitch multipliers at the start, at 35 % and at the end
 * @property {number} jitter    depth of the slow random pitch wobble (fraction of f0)
 * @property {Array} osc        glottal sources: [waveform, detune in cents, level]
 * @property {number[]} vib     vibrato [rate Hz, depth in cents]
 * @property {number[]} from    formant centre frequencies at the start (vowel shape)
 * @property {number[]} to      … and at the end
 * @property {number} q         formant sharpness
 * @property {number[]|null} chest   [level, low-pass Hz] of the unfiltered body under the formants
 * @property {Array|null} growl      amplitude roughness [rate Hz, depth 0..1, end rate (0 = constant), LFO waveform]
 * @property {number[]|null} breath  noise layer [level, band-pass Hz, Q]
 * @property {number} sub       level of a pure sine at f0 that bypasses the formants
 * @property {number} attack    seconds
 * @property {number} release   seconds
 * @property {number} level     output level
 */

/** Derive the attack snarl and the death rattle of a creature from its idle groan. */
function voiceSet(base) {
  const growl = base.growl;
  return {
    groan: base,
    snarl: {
      ...base,
      f0: base.f0 * 1.22,
      dur: Math.max(0.34, base.dur * 0.36),
      bend: [0.82, 1.38, 0.9],
      attack: 0.03,
      release: 0.16,
      growl: growl ? [growl[0] * 1.25, Math.min(0.95, growl[1] + 0.2), growl[2], growl[3]] : null,
    },
    death: {
      ...base,
      dur: Math.max(0.45, base.dur * 0.55),
      bend: [1.18, 1.0, 0.55],
      from: base.to,                 // the mouth closes as the voice falls
      to: base.from,
      attack: 0.03,
      release: Math.max(0.25, base.dur * 0.3),
    },
  };
}

export const VOICES = {
  // low, tired moan
  walker: voiceSet({
    f0: 92, dur: 1.5, bend: [0.92, 1.08, 0.8], jitter: 0.04,
    osc: [['sawtooth', -9, 0.6], ['square', 8, 0.22]], vib: [5, 16],
    from: [400, 850, 2300], to: [640, 1080, 2450], q: 6,
    chest: [0.14, 240], growl: [22, 0.4, 0, 'sawtooth'], breath: [0.04, 1600, 1], sub: 0,
    attack: 0.3, release: 0.55, level: 3.4,
  }),
  // raspy shriek
  runner: voiceSet({
    f0: 300, dur: 0.6, bend: [0.8, 1.45, 1.05], jitter: 0.09,
    osc: [['sawtooth', -14, 0.5], ['sawtooth', 17, 0.4]], vib: [7.5, 35],
    from: [650, 1700, 2900], to: [820, 1950, 3300], q: 5,
    chest: null, growl: [41, 0.6, 0, 'sawtooth'], breath: [0.3, 3400, 0.9], sub: 0,
    attack: 0.05, release: 0.2, level: 1.95,
  }),
  // wet, bubbling gurgle
  spitter: voiceSet({
    f0: 135, dur: 0.95, bend: [1.0, 0.9, 1.08], jitter: 0.1,
    osc: [['sawtooth', 0, 0.5], ['square', 11, 0.35]], vib: [6, 25],
    from: [450, 800, 2200], to: [330, 1000, 2100], q: 7,
    chest: [0.3, 300], growl: [13, 0.92, 17, 'sine'], breath: [0.22, 900, 2], sub: 0,
    attack: 0.08, release: 0.3, level: 3.0,
  }),
  // bubbling hiss
  exploder: voiceSet({
    f0: 170, dur: 0.8, bend: [1.0, 1.12, 1.0], jitter: 0.12,
    osc: [['square', -10, 0.3], ['sawtooth', 10, 0.3]], vib: [8, 30],
    from: [500, 1400, 2800], to: [600, 1700, 3000], q: 5,
    chest: null, growl: [16, 0.85, 22, 'sine'], breath: [0.5, 4200, 1.2], sub: 0,
    attack: 0.1, release: 0.3, level: 1.8,
  }),
  // deep growl
  brute: voiceSet({
    f0: 60, dur: 1.5, bend: [0.95, 1.1, 0.82], jitter: 0.04,
    osc: [['sawtooth', -12, 0.6], ['sawtooth', 10, 0.5]], vib: [4.5, 14],
    from: [330, 720, 2000], to: [520, 900, 2200], q: 5,
    chest: [0.15, 200], growl: [27, 0.6, 0, 'sawtooth'], breath: [0.1, 1100, 1], sub: 0.18,
    attack: 0.2, release: 0.5, level: 2.6,
  }),
  // huge roar with sub-bass
  boss: voiceSet({
    f0: 47, dur: 2.5, bend: [0.85, 1.2, 0.75], jitter: 0.05,
    osc: [['sawtooth', -15, 0.55], ['sawtooth', 13, 0.55], ['square', 4, 0.3]], vib: [4, 20],
    from: [380, 800, 2100], to: [700, 1150, 2500], q: 4,
    chest: [0.15, 220], growl: [21, 0.6, 0, 'sawtooth'], breath: [0.3, 1300, 0.7], sub: 0.25,
    attack: 0.25, release: 0.9, level: 1.9,
  }),
};

/** The player's own pained grunt. */
const HUMAN_GRUNT = {
  f0: 128, dur: 0.24, bend: [1.12, 1.0, 0.78], jitter: 0.03,
  osc: [['sawtooth', 0, 0.6], ['square', 5, 0.15]], vib: [5, 8],
  from: [620, 1050, 2400], to: [480, 950, 2300], q: 5,
  chest: [0.3, 280], growl: null, breath: [0.1, 2000, 1], sub: 0,
  attack: 0.015, release: 0.14, level: 2.2,
};

/**
 * Render one vocalisation of preset `v`. `pitch` and `stretch` are multipliers for variety.
 * @returns {number} length in seconds
 */
function vocal(ac, dest, t0, v, pitch, stretch) {
  const hold = Math.max(0, v.dur * stretch - v.attack - v.release);
  const dur = v.attack + hold + v.release;
  const end = t0 + dur + 0.05;
  const f0 = v.f0 * pitch;

  // Pitch contour with a slow random wobble on top: irregular, unlike a plain LFO.
  const steps = 16;
  const curve = new Float32Array(steps);
  let wobble = 0;
  for (let i = 0; i < steps; i++) {
    const x = i / (steps - 1);
    const bend = x < 0.35 ? lerp(v.bend[0], v.bend[1], x / 0.35) : lerp(v.bend[1], v.bend[2], (x - 0.35) / 0.65);
    wobble = wobble * 0.6 + (Math.random() - 0.5) * v.jitter;
    curve[i] = f0 * bend * (1 + wobble);
  }

  const vibrato = mkOsc(ac, 'sine', v.vib[0] * spreadBy(0.15), t0, end);
  const vibratoDepth = mkGain(ac, v.vib[1]);
  vibrato.connect(vibratoDepth);

  const env = mkGain(ac, 0);
  swell(env.gain, t0, v.level, v.attack, hold, v.release);
  env.connect(dest);

  // Everything voiced passes the roughness stage; `shaped` is 1 when there is no growl.
  const shaped = mkGain(ac, 1);
  shaped.connect(env);
  if (v.growl) {
    const depth = v.growl[1] * 0.5;
    shaped.gain.value = 1 - depth;
    const lfo = mkOsc(ac, v.growl[3], v.growl[0] * spreadBy(0.1), t0, end);
    if (v.growl[2] > 0) lfo.frequency.linearRampToValueAtTime(v.growl[2], t0 + dur);
    const lfoDepth = mkGain(ac, depth);
    lfo.connect(lfoDepth);
    lfoDepth.connect(shaped.gain);
  }

  const mix = mkGain(ac, 1);
  for (let i = 0; i < v.osc.length; i++) {
    const spec = v.osc[i];
    const osc = mkOsc(ac, spec[0], f0, t0, end);
    osc.frequency.setValueCurveAtTime(curve, t0, dur);
    osc.detune.value = spec[1];
    vibratoDepth.connect(osc.detune);
    const level = mkGain(ac, spec[2]);
    osc.connect(level);
    level.connect(mix);
  }

  for (let i = 0; i < v.from.length; i++) {
    const formant = mkFilter(ac, 'bandpass', v.from[i], v.q);
    formant.frequency.setValueAtTime(v.from[i], t0);
    formant.frequency.linearRampToValueAtTime(v.to[i], t0 + dur);
    const level = mkGain(ac, FORMANT_LEVELS[i]);
    mix.connect(formant);
    formant.connect(level);
    level.connect(shaped);
  }

  if (v.chest) {
    const body = mkFilter(ac, 'lowpass', v.chest[1], 0.7);
    const level = mkGain(ac, v.chest[0]);
    mix.connect(body);
    body.connect(level);
    level.connect(shaped);
  }

  if (v.breath) {
    const air = mkNoise(ac, 'white', t0, end);
    const band = mkFilter(ac, 'bandpass', v.breath[1], v.breath[2]);
    const level = mkGain(ac, v.breath[0]);
    air.connect(band);
    band.connect(level);
    level.connect(shaped);
  }

  if (v.sub > 0) {
    const sub = mkOsc(ac, 'sine', f0, t0, end);
    sub.frequency.setValueCurveAtTime(curve, t0, dur);
    const level = mkGain(ac, v.sub / v.level);    // not scaled by the formant make-up gain
    sub.connect(level);
    level.connect(env);
  }
  return dur + 0.05;
}

// =========================================================================================
// One-shot builders: (audioContext, destination, startTime, params) → length in seconds
// =========================================================================================

// ---- weapons ----------------------------------------------------------------------------

/** Sharp crack with a short low thump. */
function buildPistol(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 1.0, 0.001, 0.07, 'bandpass', 3400 * k, 0, 0.6, 'white');          // crack
  noiseHit(ac, dest, t0, 0.35, 0.001, 0.13, 'bandpass', 1500 * k, 800 * k, 0.9, 'white');   // bark
  toneHit(ac, dest, t0, 0.37, 0.002, 0.1, 'sine', 170 * k, 52, 0.07);                       // thump
  noiseHit(ac, dest, t0 + 0.02, 0.1, 0.01, 0.3, 'lowpass', 1600, 500, 0.5, 'pink');         // tail
  click(ac, dest, t0 + 0.055, 0.07, 3300 * k, 0.02);                                        // slide cycling
  return 0.36;
}

/** Fore-end racked back and forward. */
function buildPump(ac, dest, t0, p) {
  const k = p.pitch || 1;
  click(ac, dest, t0, 0.5, 1150 * k, 0.045);
  noiseHit(ac, dest, t0 + 0.01, 0.1, 0.05, 0.08, 'bandpass', 2600, 0, 1.2, 'white');        // slide rasp
  click(ac, dest, t0 + 0.16, 0.6, 1700 * k, 0.05);
  toneHit(ac, dest, t0 + 0.16, 0.3, 0.001, 0.05, 'triangle', 210, 120, 0.04);               // lock-up thunk
  return 0.25;
}

/** Big broadband blast with a longer tail; the pump follows a quarter of a second later. */
function buildShotgun(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 0.6, 0.001, 0.32, 'lowpass', 6000 * k, 700, 0.6, 'white');         // blast
  noiseHit(ac, dest, t0, 0.33, 0.001, 0.2, 'bandpass', 420 * k, 0, 0.8, 'white');           // chest crunch
  toneHit(ac, dest, t0, 0.53, 0.002, 0.3, 'sine', 120 * k, 36, 0.16);                       // boom
  noiseHit(ac, dest, t0 + 0.03, 0.18, 0.02, 0.6, 'lowpass', 1400, 350, 0.5, 'pink');        // rolling tail
  return 0.25 + buildPump(ac, dest, t0 + 0.25, p) + 0.2;
}

/** Tight and punchy so single shots stay distinct at full-auto rate. */
function buildRifle(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 0.9, 0.0008, 0.045, 'bandpass', 4600 * k, 0, 0.7, 'white');        // crack
  noiseHit(ac, dest, t0, 0.28, 0.001, 0.075, 'bandpass', 2400 * k, 1200 * k, 1.1, 'white'); // bark
  toneHit(ac, dest, t0, 0.32, 0.001, 0.055, 'triangle', 240 * k, 80, 0.035);                // punch
  noiseHit(ac, dest, t0 + 0.015, 0.07, 0.005, 0.14, 'lowpass', 1800, 700, 0.5, 'pink');     // short tail
  // Body: the crack alone is over in 45 ms and reads as thinner than a pistol. These two rise a few
  // milliseconds after it, so they lengthen the shot without adding to its peak, and they are kept
  // low (the noise is low-passed from 440 Hz downwards): the band around 1 kHz belongs to the
  // headshot crack, which must cut through.
  noiseHit(ac, dest, t0, 1.4, 0.006, 0.12, 'lowpass', 440 * k, 220 * k, 0.7, 'white');
  toneHit(ac, dest, t0, 0.3, 0.014, 0.09, 'triangle', 230 * k, 95, 0.07);
  return 0.19;
}

/**
 * Small and quick: a dry, high snap with a short papery body and the clack of the bolt slapping home,
 * so a burst at 1000 rounds a minute is a light, even rattle rather than the rifle's heavier hammering.
 */
function buildSmg(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 1.0, 0.0005, 0.028, 'bandpass', 5800 * k, 0, 0.8, 'white');       // snap
  noiseHit(ac, dest, t0, 0.42, 0.001, 0.05, 'bandpass', 3200 * k, 1800 * k, 1.2, 'white');  // bark
  toneHit(ac, dest, t0, 0.3, 0.001, 0.034, 'triangle', 330 * k, 150, 0.025);                // punch
  noiseHit(ac, dest, t0, 1.25, 0.003, 0.05, 'lowpass', 700 * k, 340 * k, 0.7, 'white');     // body, short
  click(ac, dest, t0 + 0.026, 0.16, 4400 * k, 0.012);                                       // bolt slaps home
  click(ac, dest, t0 + 0.031, 0.08, 2400 * k, 0.014);
  return 0.1;
}

/** Bolt handle turned up, the bolt drawn back to its stop (also the start of a reload). */
function buildBoltOpen(ac, dest, t0, p) {
  const k = p.pitch || 1;
  click(ac, dest, t0, 0.45, 1500 * k, 0.03);                                                // handle up
  toneHit(ac, dest, t0, 0.12, 0.001, 0.03, 'triangle', 380 * k, 300 * k, 0.02);
  noiseHit(ac, dest, t0 + 0.08, 0.17, 0.03, 0.09, 'bandpass', 2100 * k, 1400 * k, 1.2, 'white');   // drawn back
  click(ac, dest, t0 + 0.2, 0.4, 1100 * k, 0.04);                                           // at the stop
  return 0.26;
}

/** Bolt run home and turned down: the round is chambered (also the end of a reload). */
function buildBoltClose(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 0.15, 0.03, 0.08, 'bandpass', 1800 * k, 2500 * k, 1.2, 'white');   // run home
  click(ac, dest, t0 + 0.11, 0.6, 1700 * k, 0.04);
  toneHit(ac, dest, t0 + 0.11, 0.26, 0.001, 0.05, 'triangle', 200 * k, 130, 0.04);          // locked
  click(ac, dest, t0 + 0.2, 0.32, 2300 * k, 0.025);                                         // handle down
  return 0.26;
}

/** A whole bolt cycle, timed to the hand on the handle in weapons.js (boltCycle). */
function buildBolt(ac, dest, t0, p) {
  buildBoltOpen(ac, dest, t0, p);
  return 0.33 + buildBoltClose(ac, dest, t0 + 0.33, p);
}

/**
 * The heaviest report of the arsenal: a hard supersonic crack over a deep boom, a long rolling tail with
 * one late slap off the far buildings, then the bolt worked by hand, in step with the view model.
 */
function buildSniper(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 1.0, 0.0004, 0.045, 'bandpass', 4200 * k, 0, 0.55, 'white');      // crack
  noiseHit(ac, dest, t0, 0.42, 0.001, 0.18, 'bandpass', 1400 * k, 480 * k, 0.8, 'white');   // bark
  toneHit(ac, dest, t0, 0.5, 0.002, 0.42, 'sine', 105 * k, 32, 0.22);                       // boom
  noiseHit(ac, dest, t0, 1.05, 0.006, 0.26, 'lowpass', 360 * k, 150 * k, 0.7, 'white');     // body
  noiseHit(ac, dest, t0 + 0.04, 0.2, 0.05, 1.3, 'lowpass', 1100, 220, 0.5, 'pink');         // rolling tail
  noiseHit(ac, dest, t0 + 0.21, 0.07, 0.01, 0.35, 'bandpass', 900, 500, 0.9, 'pink');       // slap off the buildings
  return Math.max(1.4, 0.13 + buildBolt(ac, dest, t0 + 0.13, p));
}

/**
 * The hollow thump of a 40 mm round leaving a fat tube: a low pop with the bore ringing like a pipe,
 * then the drum turning on to the next chamber with a ratchet and a heavy detent.
 */
function buildLauncher(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.78, 0.003, 0.18, 'sine', 150 * k, 52, 0.11);                     // thump
  noiseHit(ac, dest, t0, 0.55, 0.002, 0.1, 'lowpass', 1000 * k, 320, 0.8, 'white');         // pop
  noiseHit(ac, dest, t0, 0.42, 0.003, 0.16, 'bandpass', 340 * k, 300 * k, 3.5, 'white');    // the tube resonates
  toneHit(ac, dest, t0 + 0.004, 0.16, 0.003, 0.2, 'triangle', 182 * k, 170 * k, 0.2);       // hollow ring
  noiseHit(ac, dest, t0 + 0.02, 0.12, 0.02, 0.4, 'lowpass', 650, 200, 0.5, 'pink');         // tail
  return Math.max(0.46, 0.07 + buildDrum(ac, dest, t0 + 0.07, { pitch: k }));
}

/** A drum turning one chamber on: ratchet clicks and a heavy detent (weapons.js turns it 0.06-0.2 s after the shot). */
function buildDrum(ac, dest, t0, p) {
  const k = p.pitch || 1;
  click(ac, dest, t0, 0.22, 2600 * k, 0.014);
  click(ac, dest, t0 + 0.04, 0.24, 2400 * k, 0.014);
  click(ac, dest, t0 + 0.08, 0.26, 2200 * k, 0.014);
  click(ac, dest, t0 + 0.12, 0.55, 1300 * k, 0.035);                                        // detent
  toneHit(ac, dest, t0 + 0.12, 0.3, 0.001, 0.05, 'triangle', 170 * k, 115, 0.04);
  return 0.18;
}

function buildDryFire(ac, dest, t0) {
  click(ac, dest, t0, 0.6, 2600, 0.025);
  toneHit(ac, dest, t0, 0.3, 0.001, 0.035, 'triangle', 420, 300, 0.03);
  return 0.07;
}

function buildMagOut(ac, dest, t0, p) {
  const k = p.pitch || 1;
  click(ac, dest, t0, 0.5, 900 * k, 0.035);
  noiseHit(ac, dest, t0 + 0.01, 0.2, 0.02, 0.07, 'bandpass', 1800 * k, 900 * k, 1.2, 'white');   // mag sliding out
  return 0.13;
}

function buildMagIn(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.5, 0.001, 0.05, 'triangle', 190 * k, 110 * k, 0.04);              // seated
  click(ac, dest, t0 + 0.03, 0.5, 1500 * k, 0.03);
  click(ac, dest, t0 + 0.048, 0.35, 2400 * k, 0.025);                                       // catch
  return 0.11;
}

/** Slide / bolt pulled and released, with a faint spring ring. */
function buildRack(ac, dest, t0, p) {
  const k = p.pitch || 1;
  click(ac, dest, t0, 0.5, 1300 * k, 0.035);
  noiseHit(ac, dest, t0 + 0.015, 0.14, 0.03, 0.06, 'bandpass', 2400 * k, 0, 1.2, 'white');
  click(ac, dest, t0 + 0.1, 0.65, 2000 * k, 0.04);
  toneHit(ac, dest, t0 + 0.1, 0.08, 0.001, 0.14, 'sine', 3100 * k, 0, 0);
  return 0.27;
}

/** One shell pushed into the tube. */
function buildShell(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.45, 0.001, 0.045, 'sine', 260 * k, 160 * k, 0.03);
  click(ac, dest, t0 + 0.012, 0.4, 1900 * k, 0.03);
  return 0.08;
}

function buildSwitch(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.3, 0.05, 0.1, 'bandpass', 500, 1900, 0.9, 'white');              // sling / cloth
  toneHit(ac, dest, t0 + 0.11, 0.3, 0.001, 0.05, 'triangle', 170, 110, 0.04);               // grip
  click(ac, dest, t0 + 0.12, 0.4, 1400, 0.03);
  return 0.19;
}

/** New weapon: a rack and a bright rising fifth. */
function buildUnlock(ac, dest, t0) {
  buildRack(ac, dest, t0, EMPTY);
  toneHit(ac, dest, t0 + 0.14, 0.32, 0.004, 0.2, 'triangle', 392.0, 0, 0);
  toneHit(ac, dest, t0 + 0.23, 0.32, 0.004, 0.2, 'triangle', 587.33, 0, 0);
  toneHit(ac, dest, t0 + 0.32, 0.36, 0.004, 0.45, 'triangle', 783.99, 0, 0);
  toneHit(ac, dest, t0 + 0.32, 0.12, 0.004, 0.4, 'sine', 1567.98, 0, 0);
  return 0.82;
}

function buildGrenadeThrow(ac, dest, t0) {
  click(ac, dest, t0, 0.3, 4200, 0.03);                                                     // spoon flies off
  toneHit(ac, dest, t0, 0.1, 0.001, 0.12, 'sine', 4300, 4100, 0.1);
  noiseHit(ac, dest, t0 + 0.02, 0.4, 0.08, 0.2, 'bandpass', 500, 1700, 1.4, 'white');       // arm swing
  return 0.33;
}

function buildGrenadeBounce(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.4, 0.0008, 0.07, 'sine', 1850 * k, 0, 0);
  toneHit(ac, dest, t0, 0.3, 0.0008, 0.05, 'sine', 2760 * k, 0, 0);
  toneHit(ac, dest, t0, 0.3, 0.001, 0.05, 'triangle', 240 * k, 150, 0.04);
  noiseHit(ac, dest, t0, 0.3, 0.0008, 0.025, 'bandpass', 3200, 0, 2, 'white');
  return 0.1;
}

/** Sub drop + fireball noise + debris. p.size ≈ 0.6..1.3, p.source: 'grenade' | 'barrel' | 'exploder'. */
function buildExplosion(ac, dest, t0, p) {
  const size = p.size || 1;
  const long = 0.7 + 0.5 * size;
  noiseHit(ac, dest, t0, 0.72, 0.001, 0.04, 'bandpass', 2600, 0, 0.6, 'white');             // initial crack
  toneHit(ac, dest, t0, 0.45, 0.004, long, 'sine', 95, 27, 0.45 * long);                    // sub drop
  toneHit(ac, dest, t0, 0.24, 0.004, 0.6 * long, 'triangle', 150, 40, 0.3);                 // body
  noiseHit(ac, dest, t0, 0.5, 0.004, 0.6 * long, 'lowpass', 5200, 300, 0.6, 'white');       // fireball roar
  noiseHit(ac, dest, t0 + 0.05, 0.23, 0.05, long, 'lowpass', 700, 120, 0.5, 'brown');       // rumble
  rattle(ac, dest, t0 + 0.12, 0.22, 0.9 * long, 2100, 0.8, 0.3);                            // debris
  if (p.source === 'barrel') {                                                              // torn steel drum
    toneHit(ac, dest, t0, 0.12, 0.001, 0.5, 'sine', 311, 0, 0);
    toneHit(ac, dest, t0, 0.09, 0.001, 0.38, 'sine', 487, 0, 0);
    toneHit(ac, dest, t0, 0.07, 0.001, 0.3, 'sine', 742, 0, 0);
  } else if (p.source === 'exploder') {                                                     // wet burst
    noiseHit(ac, dest, t0, 0.36, 0.004, 0.2, 'bandpass', 700, 300, 1.5, 'white');
  }
  return long + 0.16;
}

/** Bullet striking the world; p.ricochet adds a short falling whine. */
function buildImpact(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 0.6, 0.0005, 0.035, 'bandpass', 2600 * k, 1200, 1.2, 'white');
  noiseHit(ac, dest, t0, 0.2, 0.002, 0.09, 'lowpass', 900, 0, 0.6, 'pink');                 // dust
  if (!p.ricochet) return 0.12;
  toneHit(ac, dest, t0 + 0.01, 0.12, 0.005, 0.22, 'sine', 3100 * k, 1500 * k, 0.2);
  return 0.26;
}

/** Bullet on a steel drum. */
function buildBarrelHit(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.3, 0.0008, 0.26, 'sine', 287 * k, 0, 0);
  toneHit(ac, dest, t0, 0.25, 0.0008, 0.2, 'sine', 541 * k, 0, 0);
  toneHit(ac, dest, t0, 0.2, 0.0008, 0.14, 'sine', 823 * k, 0, 0);
  toneHit(ac, dest, t0, 0.14, 0.0008, 0.1, 'sine', 1310 * k, 0, 0);
  noiseHit(ac, dest, t0, 0.4, 0.0005, 0.03, 'bandpass', 2200, 0, 1.5, 'white');
  return 0.29;
}

// ---- zombies ----------------------------------------------------------------------------

/** p: { voice: VoicePreset, pitch, len }. */
function buildVocal(ac, dest, t0, p) {
  return vocal(ac, dest, t0, p.voice, p.pitch || 1, p.len || 1);
}

/** Exploder wind-up: a bubbling hiss that rises for p.dur seconds and cuts as it detonates. */
function buildFuse(ac, dest, t0, p) {
  const dur = clamp(p.dur || 0.55, 0.25, 3);
  const end = t0 + dur + 0.08;
  const bubbling = mkGain(ac, 0.5);
  const lfo = mkOsc(ac, 'sine', 9, t0, end);
  glide(lfo.frequency, t0, 9, 36, dur);                      // the bubbling speeds up
  const depth = mkGain(ac, 0.4);
  lfo.connect(depth);
  depth.connect(bubbling.gain);

  const hiss = mkNoise(ac, 'white', t0, end);
  const hissBand = mkFilter(ac, 'bandpass', 1800, 1.3);
  glide(hissBand.frequency, t0, 1800, 6200, dur);
  hiss.connect(hissBand);
  hissBand.connect(bubbling);

  const whine = mkOsc(ac, 'sawtooth', 170, t0, end);
  glide(whine.frequency, t0, 170, 560, dur);
  const whineBand = mkFilter(ac, 'bandpass', 700, 2);
  glide(whineBand.frequency, t0, 700, 2100, dur);
  const whineLevel = mkGain(ac, 0.9);
  whine.connect(whineBand);
  whineBand.connect(whineLevel);
  whineLevel.connect(bubbling);

  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0.06, t0);
  env.gain.exponentialRampToValueAtTime(1, t0 + dur);
  env.gain.linearRampToValueAtTime(0, t0 + dur + 0.04);
  bubbling.connect(env);
  env.connect(dest);
  return dur + 0.08;
}

/** Boss wind-up: a growl that climbs like a siren for p.dur seconds. p.kind: 'charge' | 'slam'. */
function buildTelegraph(ac, dest, t0, p) {
  const dur = clamp(p.dur || 0.9, 0.3, 4);
  const slam = p.kind === 'slam';
  const fromHz = slam ? 52 : 64;
  const toHz = slam ? 118 : 205;                             // the charge climbs higher, more siren-like
  const end = t0 + dur + 0.1;

  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0.08, t0);
  env.gain.exponentialRampToValueAtTime(1, t0 + dur);
  env.gain.linearRampToValueAtTime(0, t0 + dur + 0.06);
  env.connect(dest);

  const rough = mkGain(ac, 0.72);
  const lfo = mkOsc(ac, 'sawtooth', 24, t0, end);
  lfo.frequency.linearRampToValueAtTime(40, t0 + dur);
  const depth = mkGain(ac, 0.28);
  lfo.connect(depth);
  depth.connect(rough.gain);
  rough.connect(env);

  const mix = mkGain(ac, 1);
  for (let i = 0; i < 2; i++) {
    const osc = mkOsc(ac, 'sawtooth', fromHz, t0, end);
    glide(osc.frequency, t0, fromHz, toHz, dur);
    osc.detune.value = i === 0 ? -12 : 11;
    osc.connect(mix);
  }
  const low = mkFilter(ac, 'bandpass', 350, 3);
  glide(low.frequency, t0, 350, 900, dur);
  const high = mkFilter(ac, 'bandpass', 900, 4);
  glide(high.frequency, t0, 900, 2100, dur);
  const lowLevel = mkGain(ac, 1.5);
  const highLevel = mkGain(ac, 1.1);
  mix.connect(low);
  mix.connect(high);
  low.connect(lowLevel);
  high.connect(highLevel);
  lowLevel.connect(rough);
  highLevel.connect(rough);

  const breath = mkNoise(ac, 'pink', t0, end);
  const breathBand = mkFilter(ac, 'bandpass', 520, 0.8);
  const breathLevel = mkGain(ac, 0.35);
  breath.connect(breathBand);
  breathBand.connect(breathLevel);
  breathLevel.connect(rough);

  const sub = mkOsc(ac, 'sine', fromHz, t0, end);
  glide(sub.frequency, t0, fromHz, toHz * 0.5, dur);
  const subLevel = mkGain(ac, 0.3);
  sub.connect(subLevel);
  subLevel.connect(env);
  return dur + 0.1;
}

/** Boss ground slam: seismic thud with rubble. */
function buildSlam(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.6, 0.004, 1.1, 'sine', 78, 24, 0.5);                              // seismic drop
  toneHit(ac, dest, t0, 0.38, 0.003, 0.45, 'triangle', 230, 60, 0.25);                      // impact body
  noiseHit(ac, dest, t0, 0.62, 0.002, 0.4, 'lowpass', 3000, 320, 0.6, 'white');             // ground cracks
  noiseHit(ac, dest, t0 + 0.04, 0.32, 0.05, 0.9, 'lowpass', 400, 90, 0.5, 'brown');         // rumble
  rattle(ac, dest, t0 + 0.1, 0.3, 0.9, 1400, 1.2, 0.3);                                     // rubble
  return 1.25;
}

/** A zombie clawing its way out of the ground. */
function buildSpawnDirt(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.6, 0.06, 0.4, 'lowpass', 520, 200, 0.6, 'pink');
  rattle(ac, dest, t0 + 0.03, 0.3, 0.4, 1500, 1, 0.35);                                     // pebbles
  return 0.5;
}

/** Bullet into flesh. */
function buildHit(ac, dest, t0, p) {
  const k = p.pitch || 1;
  toneHit(ac, dest, t0, 0.5, 0.002, 0.08, 'sine', 200 * k, 90, 0.05);                       // body thud
  noiseHit(ac, dest, t0, 0.7, 0.001, 0.07, 'lowpass', 2200 * k, 700, 0.7, 'white');         // slap
  noiseHit(ac, dest, t0 + 0.01, 0.3, 0.005, 0.09, 'bandpass', 2400, 900, 2, 'white');       // wet
  return 0.13;
}

/** Sharper and brighter than a body hit: skull crack plus splatter. */
function buildHeadshot(ac, dest, t0, p) {
  const k = p.pitch || 1;
  noiseHit(ac, dest, t0, 0.8, 0.0005, 0.035, 'bandpass', 4200, 0, 0.8, 'white');            // crack
  toneHit(ac, dest, t0, 0.34, 0.001, 0.06, 'triangle', 1150 * k, 420, 0.04);                // pop
  toneHit(ac, dest, t0, 0.27, 0.001, 0.07, 'sine', 210, 90, 0.05);                          // weight
  noiseHit(ac, dest, t0 + 0.02, 0.24, 0.004, 0.13, 'bandpass', 1700, 600, 1.6, 'white');    // splatter
  return 0.19;
}

/** Subtle two-note confirmation; brighter for a headshot kill. */
function buildKillConfirm(ac, dest, t0, p) {
  const f = p.headshot ? 1318.5 : 880;
  toneHit(ac, dest, t0, 0.3, 0.001, 0.05, 'triangle', 240, 150, 0.04);
  toneHit(ac, dest, t0, 0.5, 0.002, 0.09, 'sine', f, 0, 0);
  toneHit(ac, dest, t0 + 0.05, 0.42, 0.002, 0.14, 'sine', f * 1.335, 0, 0);
  return 0.22;
}

function buildSpit(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.5, 0.03, 0.06, 'bandpass', 700, 1100, 2.5, 'white');             // throat
  noiseHit(ac, dest, t0 + 0.07, 0.8, 0.004, 0.1, 'bandpass', 1300, 3200, 1.4, 'white');     // spit
  toneHit(ac, dest, t0 + 0.07, 0.3, 0.004, 0.08, 'sine', 420, 180, 0.07);
  return 0.2;
}

function buildAcidSplash(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.7, 0.002, 0.1, 'lowpass', 2200, 500, 0.7, 'white');              // splat
  toneHit(ac, dest, t0, 0.3, 0.002, 0.07, 'sine', 260, 120, 0.06);
  rattle(ac, dest, t0 + 0.04, 0.35, 0.95, 5200, 0.9, 0.6);                                  // sizzle
  return 1.03;
}

// ---- player -----------------------------------------------------------------------------

/** Body blow plus a short grunt. p.hard 0..1 scales the impact. */
function buildHurt(ac, dest, t0, p) {
  const hard = 0.6 + 0.4 * (p.hard || 0);
  toneHit(ac, dest, t0, 0.8 * hard, 0.002, 0.14, 'sine', 120, 46, 0.09);
  noiseHit(ac, dest, t0, 0.5 * hard, 0.001, 0.08, 'lowpass', 900, 300, 0.7, 'white');
  return 0.02 + vocal(ac, dest, t0 + 0.02, HUMAN_GRUNT, p.pitch || 1, 1);
}

/** Acid on skin: sizzle and a wince. */
function buildAcidBurn(ac, dest, t0, p) {
  rattle(ac, dest, t0, 0.5, 0.4, 4600, 0.9, 0.7);
  noiseHit(ac, dest, t0, 0.25, 0.01, 0.25, 'highpass', 3500, 0, 0.7, 'white');
  return Math.max(0.42, 0.04 + vocal(ac, dest, t0 + 0.04, HUMAN_GRUNT, (p.pitch || 1) * 1.15, 0.8));
}

function buildHeal(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.4, 0.03, 0.3, 'sine', 523.25, 0, 0);
  toneHit(ac, dest, t0 + 0.1, 0.4, 0.03, 0.4, 'sine', 783.99, 0, 0);
  noiseHit(ac, dest, t0, 0.06, 0.12, 0.3, 'bandpass', 3000, 0, 1, 'white');                 // breath of relief
  return 0.55;
}

/** The hit that kills: heavy blow and a falling, fading groan. */
function buildPlayerDeath(ac, dest, t0) {
  const out = mkGain(ac, 0.8);                               // blow and groan overlap: leave headroom
  out.connect(dest);
  toneHit(ac, out, t0, 0.7, 0.004, 0.9, 'sine', 92, 30, 0.6);
  noiseHit(ac, out, t0, 0.4, 0.002, 0.25, 'lowpass', 1000, 200, 0.7, 'white');
  return 0.05 + vocal(ac, out, t0 + 0.05, HUMAN_GRUNT, 0.82, 4.2);
}

/** Lub-dub. p.level 0..1, p.tight 0..1 (1 = beats close together at a racing pulse). */
function buildHeartbeat(ac, dest, t0, p) {
  const level = p.level || 1;
  const gap = lerp(0.17, 0.115, p.tight || 0);
  // Each beat = a low thump, its octave, and a short mid knock: the first two carry the beat on
  // headphones, the knock is the only part a phone speaker (nothing below ~500 Hz) reproduces.
  toneHit(ac, dest, t0, 0.6 * level, 0.008, 0.12, 'triangle', 98, 52, 0.08);
  toneHit(ac, dest, t0, 0.42 * level, 0.006, 0.08, 'sine', 230, 125, 0.06);
  toneHit(ac, dest, t0, 0.35 * level, 0.004, 0.06, 'triangle', 560, 280, 0.045);
  toneHit(ac, dest, t0 + gap, 0.42 * level, 0.008, 0.11, 'triangle', 112, 60, 0.07);
  toneHit(ac, dest, t0 + gap, 0.3 * level, 0.006, 0.07, 'sine', 260, 140, 0.05);
  toneHit(ac, dest, t0 + gap, 0.26 * level, 0.004, 0.05, 'triangle', 620, 310, 0.04);
  return gap + 0.14;
}

/** Boot on packed dirt. p.sprint makes it heavier. */
function buildStep(ac, dest, t0, p) {
  const k = p.pitch || 1;
  const w = p.sprint ? 1.3 : 1;
  toneHit(ac, dest, t0, 0.36 * w, 0.003, 0.05 * w, 'sine', 115 * k, 60, 0.04);              // heel
  noiseHit(ac, dest, t0, 0.58 * w, 0.002, 0.055 * w, 'lowpass', 1200 * k, 400, 0.7, 'pink'); // sole
  noiseHit(ac, dest, t0 + 0.012, 0.24, 0.004, 0.045, 'bandpass', 2700 * k, 0, 1.2, 'white'); // grit
  return 0.1;
}

function buildJump(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.35, 0.003, 0.05, 'sine', 120, 70, 0.04);                          // push-off
  noiseHit(ac, dest, t0, 0.3, 0.04, 0.12, 'bandpass', 500, 1300, 1, 'white');               // cloth
  return 0.19;
}

/** p.force 0..1 from the landing speed. */
function buildLand(ac, dest, t0, p) {
  const f = 0.5 + 0.5 * (p.force || 0);
  toneHit(ac, dest, t0, 0.6 * f, 0.003, 0.11, 'sine', 115, 50, 0.07);
  noiseHit(ac, dest, t0, 0.8 * f, 0.002, 0.09, 'lowpass', 1200, 350, 0.7, 'pink');
  noiseHit(ac, dest, t0 + 0.015, 0.25 * f, 0.004, 0.06, 'bandpass', 2500, 0, 1.2, 'white');
  return 0.15;
}

// ---- pickups, power-ups, interface ------------------------------------------------------

const PICKUP_TUNES = {
  ammo:     { type: 'triangle', level: 0.42, step: 0.07,  notes: [659.26, 987.77] },
  health:   { type: 'sine',     level: 0.45, step: 0.08,  notes: [523.25, 659.26, 783.99] },
  grenade:  { type: 'triangle', level: 0.42, step: 0.085, notes: [329.63, 493.88] },
  double:   { type: 'sawtooth', level: 0.22, step: 0.055, notes: [440.0, 554.37, 659.26, 880.0] },
  infinite: { type: 'square',   level: 0.18, step: 0.055, notes: [392.0, 523.25, 587.33, 783.99] },
  crate:    { type: 'triangle', level: 0.42, step: 0.09,  notes: [293.66, 440.0, 587.33, 880.0] },
};

/** Short ascending blips, a different tune and timbre for each p.kind. */
function buildPickup(ac, dest, t0, p) {
  const tune = PICKUP_TUNES[p.kind] || PICKUP_TUNES.ammo;
  const notes = tune.notes;
  let t = t0;
  if (p.kind === 'ammo' || p.kind === 'grenade') {            // rounds / a metal body knocking together
    click(ac, dest, t0, 0.35, p.kind === 'ammo' ? 2600 : 3800, 0.03);
    t += 0.03;
  } else if (p.kind === 'crate') {                            // lid thumped open
    toneHit(ac, dest, t0, 0.6, 0.003, 0.12, 'triangle', 190, 85, 0.08);
    noiseHit(ac, dest, t0, 0.3, 0.002, 0.06, 'bandpass', 900, 0, 1.2, 'white');
    t += 0.05;
  }
  const soften = mkFilter(ac, 'lowpass', 3600, 0.5);          // takes the edge off the saw/square tunes
  soften.connect(dest);
  const last = notes.length - 1;
  for (let i = 0; i <= last; i++) {
    toneHit(ac, soften, t + i * tune.step, tune.level, 0.004, i === last ? 0.32 : 0.13, tune.type, notes[i], 0, 0);
  }
  toneHit(ac, dest, t + last * tune.step, 0.12, 0.004, 0.26, 'sine', notes[last] * 2, 0, 0);   // sparkle
  return t - t0 + last * tune.step + 0.36;
}

/** Loot dropping to the ground nearby. */
function buildDrop(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.5, 0.003, 0.08, 'sine', 700, 1150, 0.06);
  return 0.11;
}

/** Supply crate: heavy wooden landing, then two beacon pings. */
function buildCrateDrop(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.8, 0.003, 0.3, 'sine', 85, 38, 0.2);
  noiseHit(ac, dest, t0, 0.5, 0.002, 0.12, 'bandpass', 700, 300, 1, 'white');
  toneHit(ac, dest, t0 + 0.3, 0.25, 0.005, 0.16, 'sine', 1567.98, 0, 0);
  toneHit(ac, dest, t0 + 0.52, 0.25, 0.005, 0.26, 'sine', 1567.98, 0, 0);
  return 0.82;
}

/** Power-up shimmer: staggered bright partials. p.kind: 'double' | 'infinite'. */
function buildPowerStart(ac, dest, t0, p) {
  const base = p.kind === 'infinite' ? 783.99 : 880;
  const ratios = p.kind === 'infinite' ? POWER_RATIOS_INFINITE : POWER_RATIOS_DOUBLE;
  for (let i = 0; i < ratios.length; i++) {
    toneHit(ac, dest, t0 + i * 0.055, 0.2 - i * 0.02, 0.03, 0.5, 'sine', base * ratios[i], 0, 0);
  }
  noiseHit(ac, dest, t0, 0.07, 0.25, 0.45, 'highpass', 5000, 0, 0.7, 'white');
  return 0.86;
}
const POWER_RATIOS_DOUBLE = [1, 1.5, 2, 2.5, 3, 4];
const POWER_RATIOS_INFINITE = [1, 1.335, 2, 2.67, 3, 4];

/** Power-up running out: descending notes that dull as they fall. */
function buildPowerEnd(ac, dest, t0) {
  const dull = mkFilter(ac, 'lowpass', 4000, 0.5);
  glide(dull.frequency, t0, 4000, 500, 0.6);
  dull.connect(dest);
  toneHit(ac, dull, t0, 0.4, 0.004, 0.16, 'triangle', 880.0, 0, 0);
  toneHit(ac, dull, t0 + 0.09, 0.4, 0.004, 0.16, 'triangle', 659.26, 0, 0);
  toneHit(ac, dull, t0 + 0.18, 0.4, 0.004, 0.18, 'triangle', 523.25, 0, 0);
  toneHit(ac, dull, t0 + 0.27, 0.45, 0.004, 0.36, 'triangle', 392.0, 0, 0);
  return 0.66;
}

/** Ominous low brass-like swell; the boss wave adds a tritone and a second drum hit. */
function buildWaveStart(ac, dest, t0, p) {
  const boss = !!p.boss;
  const root = boss ? 55.0 : 73.42;
  const len = boss ? 3.4 : 2.6;
  const end = t0 + len + 0.05;
  // The filter opens with the swell, the way brass brightens as it gets louder.
  const brass = mkFilter(ac, 'lowpass', 180, 1.2);
  brass.frequency.setValueAtTime(180, t0);
  brass.frequency.linearRampToValueAtTime(boss ? 2000 : 1600, t0 + 0.9);
  brass.frequency.setTargetAtTime(240, t0 + 1.3, (len - 1.3) / 3);
  const env = mkGain(ac, 0);
  swell(env.gain, t0, 0.55, 0.9, 0.4, len - 1.3);
  brass.connect(env);
  env.connect(dest);
  const ratios = boss ? BRASS_RATIOS_BOSS : BRASS_RATIOS;
  for (let i = 0; i < ratios.length; i++) {
    const osc = mkOsc(ac, 'sawtooth', root * ratios[i], t0, end);
    osc.detune.value = (i % 2 === 0 ? -8 : 7) + i;
    const level = mkGain(ac, 0.5 / (1 + i * 0.35));
    osc.connect(level);
    level.connect(brass);
  }
  toneHit(ac, dest, t0, 0.6, 0.004, 0.8, 'sine', root * 1.5, root * 0.75, 0.25);            // drum
  if (boss) toneHit(ac, dest, t0 + 0.55, 0.6, 0.004, 0.9, 'sine', root * 1.5, root * 0.75, 0.25);
  return len + 0.05;
}
const BRASS_RATIOS = [1, 1.002, 1.5, 2];
const BRASS_RATIOS_BOSS = [1, 1.002, 1.4142, 2, 2.8284];

/** Relief: D minor resolving to D major with a small bell on top. */
function buildWaveClear(ac, dest, t0) {
  padNote(ac, dest, t0, 146.83, 0.22, 0.04, 1.3, 1.1);                                      // bass through both chords
  padNote(ac, dest, t0, 293.66, 0.16, 0.04, 0.3, 0.3);
  padNote(ac, dest, t0, 349.23, 0.16, 0.04, 0.3, 0.3);
  padNote(ac, dest, t0, 440.0, 0.16, 0.04, 0.3, 0.3);
  const t1 = t0 + 0.5;
  padNote(ac, dest, t1, 293.66, 0.16, 0.05, 0.6, 1.2);
  padNote(ac, dest, t1, 369.99, 0.17, 0.05, 0.6, 1.2);
  padNote(ac, dest, t1, 440.0, 0.16, 0.05, 0.6, 1.2);
  padNote(ac, dest, t1, 587.33, 0.13, 0.05, 0.6, 1.2);
  toneHit(ac, dest, t1, 0.16, 0.004, 1.3, 'sine', 1174.66, 0, 0);
  return 2.4;
}

/** p.final marks the last second before the wave. */
function buildCountdown(ac, dest, t0, p) {
  const f = p.final ? 1046.5 : 783.99;
  toneHit(ac, dest, t0, 0.5, 0.002, p.final ? 0.28 : 0.1, 'sine', f, 0, 0);
  toneHit(ac, dest, t0, 0.15, 0.002, 0.06, 'triangle', f * 2, 0, 0);
  return p.final ? 0.31 : 0.13;
}

/** Descending drone: everything sags an octave while a minor second grinds against the root. */
function buildGameOver(ac, dest, t0) {
  const len = 5.2;
  const end = t0 + len + 0.05;
  const dark = mkFilter(ac, 'lowpass', 900, 1);
  glide(dark.frequency, t0, 1000, 180, len);
  const env = mkGain(ac, 0);
  swell(env.gain, t0, 0.5, 0.3, 1.4, len - 1.7);
  dark.connect(env);
  env.connect(dest);
  for (let i = 0; i < GAME_OVER_VOICES.length; i += 3) {
    const osc = mkOsc(ac, 'sawtooth', GAME_OVER_VOICES[i], t0, end);
    glide(osc.frequency, t0 + 0.4, GAME_OVER_VOICES[i], GAME_OVER_VOICES[i + 1], len - 0.9);
    const level = mkGain(ac, GAME_OVER_VOICES[i + 2]);
    osc.connect(level);
    level.connect(dark);
  }
  const sub = mkOsc(ac, 'sine', 73.42, t0, end);
  glide(sub.frequency, t0 + 0.4, 73.42, 36.71, len - 0.9);
  const subLevel = mkGain(ac, 0.45);
  sub.connect(subLevel);
  subLevel.connect(env);
  toneHit(ac, dest, t0, 0.8, 0.004, 1.3, 'sine', 82, 30, 0.7);                              // final blow
  return len + 0.05;
}
// [start Hz, end Hz, level] per voice: D3 pair falling an octave, E♭3 falling a little further.
const GAME_OVER_VOICES = [146.83, 73.42, 0.4, 147.6, 73.0, 0.4, 155.56, 69.3, 0.3];

function buildUiClick(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.5, 0.001, 0.03, 'sine', 1400, 1100, 0.025);
  noiseHit(ac, dest, t0, 0.25, 0.0005, 0.012, 'bandpass', 3200, 0, 2, 'white');
  return 0.06;
}

// ---- ambient and music events -----------------------------------------------------------

/** Distant rusty metal groaning in the wind. */
function buildCreak(ac, dest, t0, p) {
  const f = 210 * (p.pitch || 1);
  const dur = 1.7;
  const end = t0 + dur + 0.3;
  const curve = new Float32Array(12);
  let drift = 1;
  for (let i = 0; i < curve.length; i++) {
    drift += (Math.random() - 0.5) * 0.09;
    curve[i] = f * drift;
  }
  const src = mkOsc(ac, 'sawtooth', f, t0, end);
  src.frequency.setValueCurveAtTime(curve, t0, dur);
  // Stick-slip friction: the metal catches and releases a few times a second.
  const grip = mkGain(ac, 0.55);
  const lfo = mkOsc(ac, 'sawtooth', 6 + Math.random() * 5, t0, end);
  const depth = mkGain(ac, 0.45);
  lfo.connect(depth);
  depth.connect(grip.gain);
  const env = mkGain(ac, 0);
  swell(env.gain, t0, 3, 0.35, 0.5, 0.85);
  // Two sharp resonances that the drifting harmonics sweep through.
  const low = mkFilter(ac, 'bandpass', f * 3.1, 16);
  const high = mkFilter(ac, 'bandpass', f * 5.4, 22);
  const highLevel = mkGain(ac, 0.6);
  src.connect(grip);
  grip.connect(low);
  grip.connect(high);
  low.connect(env);
  high.connect(highLevel);
  highLevel.connect(env);
  env.connect(dest);
  return dur + 0.3;
}

/** Music: soft low drum of the slow pulse. p: { f, level }. */
function buildPulse(ac, dest, t0, p) {
  toneHit(ac, dest, t0, 0.8 * p.level, 0.004, 0.3, 'triangle', p.f * 2.2, p.f, 0.07);
  toneHit(ac, dest, t0, 0.3 * p.level, 0.003, 0.12, 'sine', p.f * 4.4, p.f * 2, 0.06);       // skin of the drum
  // The stick: the only part of the drum above ~500 Hz, so the accented beats survive a phone speaker.
  toneHit(ac, dest, t0, 0.5 * p.level, 0.003, 0.07, 'triangle', p.f * 8, p.f * 4, 0.05);
  noiseHit(ac, dest, t0, 0.25 * p.level, 0.001, 0.03, 'lowpass', 1800, 0, 0.6, 'pink');
  return 0.33;
}

/** Music: muted bass pluck of the ostinato. p: { f, level }. */
function buildPluck(ac, dest, t0, p) {
  const end = t0 + 0.26;
  // The filter starts well above 500 Hz and the octave square is strong: the pluck of the string
  // has to carry the note on speakers that cannot reproduce its fundamental.
  const tone = mkFilter(ac, 'lowpass', p.f * 14, 3);
  glide(tone.frequency, t0, p.f * 14, p.f * 4, 0.14);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, 0.6 * p.level, 0.004, 0.22);
  const saw = mkOsc(ac, 'sawtooth', p.f, t0, end);
  const square = mkOsc(ac, 'square', p.f * 2, t0, end);
  square.detune.value = 9;
  const squareLevel = mkGain(ac, 0.5);
  saw.connect(tone);
  square.connect(squareLevel);
  squareLevel.connect(tone);
  tone.connect(env);
  env.connect(dest);
  return 0.26;
}

/** Music: inharmonic FM bell with a long decay. p: { f, level }. */
function buildBell(ac, dest, t0, p) {
  const len = 3.4;
  const end = t0 + len;
  const carrier = mkOsc(ac, 'sine', p.f, t0, end);
  const modulator = mkOsc(ac, 'sine', p.f * 3.51, t0, end);
  const index = mkGain(ac, 0);
  perc(index.gain, t0, p.f * 2.2, 0.002, 1.4);               // the clang darkens into a pure tone
  modulator.connect(index);
  index.connect(carrier.frequency);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, 0.5 * p.level, 0.004, len - 0.05);
  carrier.connect(env);
  env.connect(dest);
  toneHit(ac, dest, t0, 0.12 * p.level, 0.004, 1.2, 'sine', p.f * 2.76, 0, 0);
  return len;
}

/** Music: short brass-like stab on the root and its tritone. p: { f }. */
function buildStab(ac, dest, t0, p) {
  const end = t0 + 0.75;
  const brass = mkFilter(ac, 'lowpass', 300, 1.5);
  brass.frequency.setValueAtTime(300, t0);
  brass.frequency.linearRampToValueAtTime(1800, t0 + 0.07);
  brass.frequency.setTargetAtTime(350, t0 + 0.15, 0.12);
  const env = mkGain(ac, 0);
  swell(env.gain, t0, 0.45, 0.05, 0.12, 0.5);
  brass.connect(env);
  env.connect(dest);
  for (let i = 0; i < 3; i++) {
    const osc = mkOsc(ac, 'sawtooth', p.f * (i === 2 ? 1.4142 : 1), t0, end);
    osc.detune.value = i === 0 ? -9 : 8;
    const level = mkGain(ac, 0.33);
    osc.connect(level);
    level.connect(brass);
  }
  return 0.75;
}

// ---- The Road by Night (src/campaign/): the cues of the second game -----------------------
// None of these sounds in the wave game: src/campaign/sound.js asks for them through audio.road,
// which exists only while a campaign run is on. They are builders like every other, so
// tools/sound-render.mjs renders each one offline and draws what it sounds like.

/** Band-passed noise let through in short spikes, as many a second as `from` at the start and `to` at the end. */
function links(ac, dest, t0, seconds, peak, freq, q, from, to) {
  const src = mkNoise(ac, 'white', t0, t0 + seconds + 0.02);
  const filter = mkFilter(ac, 'bandpass', freq, q);
  const env = mkGain(ac, 0);
  const n = Math.max(8, Math.round(seconds * 120));
  const curve = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) {
    const rate = from + (to - from) * (i / n);
    if (Math.random() < rate / 120) curve[i] = peak * (0.35 + 0.65 * Math.random());
  }
  env.gain.setValueCurveAtTime(curve, t0, seconds);
  src.connect(filter);
  filter.connect(env);
  env.connect(dest);
}

const TIDE_ROOT = 92.5;          // an octave over the bed's drone
const TIDE_LEVEL = 1.8;          // at its top
// [times the root, detune in cents, level] for each of the five voices.
const TIDE_VOICES = [1, -17, 0.34, 1, 6, 0.34, 1, 19, 0.3, 2, -11, 0.2, 2, 14, 0.2];

/**
 * A tide's warning: five voices, none in tune with another, that rise a fifth over p.seconds and
 * stop when the tide is there. Their mouths open as they climb (two vowel formants that travel
 * from a closed sound to an open one), so it is a crowd drawing breath, not a horn and not a siren.
 * p.from (0 to 1): how much of the rise is already behind it, for a warning taken up again after
 * a pause; p.seconds is then what is left of it.
 */
function buildTideWarning(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.2, 8);
  const from = clamp01(p.from || 0);
  const at = (a, b) => a * Math.pow(b / a, from);      // where a glide from a to b stands at `from`
  const top = t0 + dur;
  const end = top + 0.9;
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  if (from < 0.2) env.gain.linearRampToValueAtTime(0.16 * TIDE_LEVEL, t0 + dur * (0.2 - from) / (1 - from));
  else env.gain.linearRampToValueAtTime(0.16 * TIDE_LEVEL * Math.pow(6.25, (from - 0.2) / 0.8), t0 + Math.min(0.06, dur / 2));
  env.gain.exponentialRampToValueAtTime(TIDE_LEVEL, top);
  env.gain.setTargetAtTime(0, top, 0.14);
  env.connect(dest);
  const mix = mkGain(ac, 1);
  for (let i = 0; i < TIDE_VOICES.length; i += 3) {
    const f = TIDE_ROOT * TIDE_VOICES[i];
    const osc = mkOsc(ac, 'sawtooth', f, t0, end);
    osc.detune.value = TIDE_VOICES[i + 1];
    glide(osc.frequency, t0, at(f, f * 1.5), f * 1.5, dur);
    const level = mkGain(ac, TIDE_VOICES[i + 2]);
    osc.connect(level);
    level.connect(mix);
  }
  const low = mkFilter(ac, 'bandpass', 380, 4);
  glide(low.frequency, t0, at(380, 730), 730, dur);
  const high = mkFilter(ac, 'bandpass', 860, 5);
  glide(high.frequency, t0, at(860, 1240), 1240, dur);
  const highLevel = mkGain(ac, 0.8);
  const chest = mkFilter(ac, 'lowpass', 300, 0.7);
  const chestLevel = mkGain(ac, 0.35);
  mix.connect(low);
  mix.connect(high);
  mix.connect(chest);
  low.connect(env);
  high.connect(highLevel);
  highLevel.connect(env);
  chest.connect(chestLevel);
  chestLevel.connect(env);
  return dur + 0.9;
}

/**
 * A roller shutter worked by its hand chain for p.seconds: the links run over the sprocket,
 * faster as the sheet gets going, and the sheet rumbles in its guides, slat after slat.
 */
function buildShutterWork(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.5, 8);
  const end = t0 + dur + 0.08;
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + 0.12);
  env.gain.setValueAtTime(1, t0 + dur);
  env.gain.linearRampToValueAtTime(0, t0 + dur + 0.06);
  env.connect(dest);
  links(ac, env, t0, dur, 0.5, 2900, 9, 8, 15);
  links(ac, env, t0, dur, 0.34, 4300, 12, 6, 12);
  const sheet = mkNoise(ac, 'brown', t0, end);
  const body = mkFilter(ac, 'bandpass', 110, 1.1);
  glide(body.frequency, t0, 110, 180, dur);
  const slats = mkGain(ac, 1.1);
  const lfo = mkOsc(ac, 'sine', 5, t0, end);
  glide(lfo.frequency, t0, 5, 11, dur);
  const depth = mkGain(ac, 0.7);
  lfo.connect(depth);
  depth.connect(slats.gain);
  sheet.connect(body);
  body.connect(slats);
  slats.connect(env);
  // The slats' own clatter: the same beat, higher up, where a small speaker can still find it.
  const clatter = mkFilter(ac, 'bandpass', 620, 2);
  const clatterLevel = mkGain(ac, 0.5);
  depth.connect(clatterLevel.gain);
  sheet.connect(clatter);
  clatter.connect(clatterLevel);
  clatterLevel.connect(env);
  return dur + 0.08;
}

/** The shutter is up: the roll runs against its stop and the sheet shivers once. */
function buildShutterStop(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.55, 0.002, 0.16, 'triangle', 150, 72, 0.08);
  noiseHit(ac, dest, t0, 0.45, 0.001, 0.07, 'bandpass', 760, 0, 1.2, 'white');
  rattle(ac, dest, t0 + 0.02, 0.26, 0.32, 1900, 2, 0.5);
  return 0.4;
}

const GONG_HZ = 180;
// [times GONG_HZ, level, seconds it rings]: a hammered plate's partials, none a multiple of another. The first
// is there twice, a hertz and a bit apart: the slow beat of a gong that hangs free. The highest are what a
// phone's speaker has of it.
const GONG_PARTIALS = [1, 0.4, 2.5, 1.007, 0.26, 2.3, 1.48, 0.34, 1.9, 2.02, 0.3, 1.5, 2.71, 0.25, 1.1, 3.43, 0.2, 0.8, 5.2, 0.12, 0.5, 7.3, 0.08, 0.3];

/**
 * A stroke of the Gong-Beater's gong (src/campaign/special/gong.js): the padded stick, then the plate, which
 * gives a little under the blow and rings for two and a half seconds. p.hard: a stroke of the alarm, with all
 * the arm behind it: brighter, and shorter, since the next one is on its way.
 */
function buildGong(ac, dest, t0, p) {
  const hard = p.hard === true;
  const last = hard ? 0.62 : 1;
  noiseHit(ac, dest, t0, hard ? 0.55 : 0.3, 0.001, hard ? 0.05 : 0.07, 'bandpass', hard ? 1300 : 620, hard ? 700 : 340, 0.9, 'white');
  for (let i = 0; i < GONG_PARTIALS.length; i += 3) {
    const f = GONG_HZ * GONG_PARTIALS[i];
    const up = hard ? 0.7 + 0.25 * GONG_PARTIALS[i] : 1;
    toneHit(ac, dest, t0, GONG_PARTIALS[i + 1] * up, hard ? 0.004 : 0.009, GONG_PARTIALS[i + 2] * last, 'sine', f * 1.025, f, 0.12);
  }
  return 2.6 * last;
}

/** A round on the gong: the same plate struck by something small and hard, and the round going off it. */
function buildGongBrass(ac, dest, t0) {
  click(ac, dest, t0, 0.6, 2600, 0.02);
  toneHit(ac, dest, t0, 0.34, 0.001, 0.55, 'sine', GONG_HZ * 2.71, 0, 0);
  toneHit(ac, dest, t0, 0.3, 0.001, 0.4, 'sine', GONG_HZ * 5.4, 0, 0);
  toneHit(ac, dest, t0, 0.22, 0.001, 0.28, 'sine', GONG_HZ * 8.9, 0, 0);
  toneHit(ac, dest, t0 + 0.01, 0.1, 0.004, 0.22, 'triangle', 3100, 1500, 0.2);
  return 0.6;
}

/** It has seen somebody: the pole stops with a rattle of the lantern's chain, and the stick is drawn up the rim. */
function buildGongLook(ac, dest, t0) {
  rattle(ac, dest, t0, 0.5, 0.2, 2900, 4, 0.5);
  toneHit(ac, dest, t0, 0.2, 0.002, 0.3, 'sine', GONG_HZ * 3.43, 0, 0);
  noiseHit(ac, dest, t0 + 0.12, 0.5, 0.34, 0.12, 'bandpass', 700, 2300, 5, 'white');
  toneHit(ac, dest, t0 + 0.12, 0.16, 0.34, 0.14, 'sawtooth', 240, 410, 0.4);
  return 0.62;
}

/** The last shutter comes down on the floor: the heaviest thing the mode has, and nothing after it. */
function buildShutterClose(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.8, 0.004, 0.85, 'sine', 66, 30, 0.4);
  toneHit(ac, dest, t0, 0.45, 0.003, 0.4, 'triangle', 190, 58, 0.2);
  noiseHit(ac, dest, t0, 0.6, 0.002, 0.3, 'lowpass', 1900, 220, 0.6, 'white');
  rattle(ac, dest, t0 + 0.05, 0.3, 0.6, 1500, 1.5, 0.45);
  click(ac, dest, t0 + 0.34, 0.22, 2900, 0.03);              // the chain swings against the wall, twice
  click(ac, dest, t0 + 0.62, 0.12, 2700, 0.03);
  return 1.05;
}

/** The control box's switch: a contactor pulls in, a relay answers, the mains begin to hum. */
function buildGateSwitch(ac, dest, t0) {
  click(ac, dest, t0, 0.6, 1500, 0.03);
  toneHit(ac, dest, t0, 0.5, 0.001, 0.07, 'triangle', 185, 92, 0.05);
  click(ac, dest, t0 + 0.075, 0.3, 2300, 0.02);
  const hum = mkOsc(ac, 'sawtooth', 100, t0 + 0.05, t0 + 0.5);
  const tone = mkFilter(ac, 'lowpass', 520, 0.7);
  const env = mkGain(ac, 0);
  swell(env.gain, t0 + 0.05, 0.16, 0.08, 0.1, 0.22);
  hum.connect(tone);
  tone.connect(env);
  env.connect(dest);
  return 0.5;
}

const BEEP_EVERY = 0.5;
const BEEP_HZ = 2350;

/** The piezo beeper of a sliding gate: `count` beeps from t0, each `length` seconds long. */
function beeps(ac, dest, t0, count, length, level) {
  const end = t0 + (count - 1) * BEEP_EVERY + length + 0.03;
  const osc = mkOsc(ac, 'square', BEEP_HZ, t0, end);
  const horn = mkFilter(ac, 'bandpass', BEEP_HZ, 5);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  for (let i = 0; i < count; i++) {
    const t = t0 + i * BEEP_EVERY;
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(level, t + 0.006);
    env.gain.setValueAtTime(level, t + length);
    env.gain.linearRampToValueAtTime(0, t + length + 0.012);
  }
  osc.connect(horn);
  horn.connect(env);
  env.connect(dest);
}

/**
 * The gate's leaves slide for p.seconds: a geared motor, small wheels on a rail, and the beeper.
 * p.from above 0: taken up again after a pause, the motor already at speed.
 */
function buildGateMotor(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 1.5, 0.2, 6);
  const end = t0 + dur + 0.1;
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + 0.07);
  env.gain.setValueAtTime(1, t0 + dur);
  env.gain.linearRampToValueAtTime(0, t0 + dur + 0.07);
  env.connect(dest);
  const spin = p.from > 0 ? 0.03 : Math.min(0.35, dur * 0.4);
  const motor = mkOsc(ac, 'sawtooth', 48, t0, end);
  glide(motor.frequency, t0, 48, 78, spin);
  const body = mkFilter(ac, 'bandpass', 260, 1.4);
  const rough = mkGain(ac, 0.9);
  const lfo = mkOsc(ac, 'sawtooth', 39, t0, end);
  const depth = mkGain(ac, 0.25);
  lfo.connect(depth);
  depth.connect(rough.gain);
  motor.connect(body);
  body.connect(rough);
  rough.connect(env);
  const whine = mkOsc(ac, 'triangle', 330, t0, end);
  glide(whine.frequency, t0, 330, 536, spin);
  const whineLevel = mkGain(ac, 0.06);
  whine.connect(whineLevel);
  whineLevel.connect(env);
  links(ac, env, t0, dur, 0.22, 950, 2.5, 18, 26);          // the wheels find every joint of the rail
  beeps(ac, env, t0 + 0.04, Math.max(1, Math.floor((dur - 0.1) / BEEP_EVERY) + 1), 0.13, 0.2);
  return dur + 0.1;
}

/** The leaves reach the end of a step: they knock against the stop, the bars ring, the motor runs down. */
function buildGateStop(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.6, 0.002, 0.13, 'triangle', 125, 62, 0.07);
  noiseHit(ac, dest, t0, 0.4, 0.001, 0.08, 'bandpass', 520, 0, 1, 'white');
  rattle(ac, dest, t0 + 0.01, 0.28, 0.36, 1350, 3, 0.5);
  const motor = mkOsc(ac, 'sawtooth', 78, t0, t0 + 0.36);
  glide(motor.frequency, t0, 78, 26, 0.3);
  const body = mkFilter(ac, 'bandpass', 260, 1.4);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, 0.5, 0.004, 0.3);
  motor.connect(body);
  body.connect(env);
  env.connect(dest);
  return 0.42;
}

/** The gate stands open: the stop, the latch falling in, and one long beep. */
function buildGateOpen(ac, dest, t0) {
  buildGateStop(ac, dest, t0);
  click(ac, dest, t0 + 0.2, 0.5, 1250, 0.035);
  toneHit(ac, dest, t0 + 0.2, 0.3, 0.001, 0.06, 'triangle', 210, 130, 0.04);
  beeps(ac, dest, t0 + 0.3, 1, 0.5, 0.15);
  return 0.86;
}

// The Route 13 bus (src/campaign/bus.js): an old diesel with a flat starter motor. Its engine is one
// source for all that is heard of it: `diesel` below, held at a pace or taken from one to another.
const DIESEL_IDLE = 27;          // firings a second at rest: six cylinders at some 540 turns a minute

/**
 * A diesel engine from t0 to t1: the firing as a saw behind a low-pass, the iron knock of every
 * firing as noise cut to its beat, and a limp, one cylinder in six that pulls less than the others.
 * paces: [seconds after t0, firings a second], glided from one to the next. knock: how loud the iron is.
 */
function diesel(ac, dest, t0, t1, paces, knock) {
  const turning = [];
  const osc = (type, times, out) => {
    const o = mkOsc(ac, type, paces[0][1] * times, t0, t1);
    o.frequency.setValueAtTime(paces[0][1] * times, t0);
    for (let i = 1; i < paces.length; i++) o.frequency.exponentialRampToValueAtTime(paces[i][1] * times, t0 + paces[i][0]);
    o.connect(out);
    turning.push(o);
  };
  const body = mkGain(ac, 0.8);
  const limp = mkGain(ac, 0.22);
  osc('triangle', 1 / 6, limp);
  limp.connect(body.gain);
  const deep = mkFilter(ac, 'lowpass', 180, 1.2);
  const deepLevel = mkGain(ac, 0.5);
  const chest = mkFilter(ac, 'bandpass', 430, 1.1);     // what is left of it on a small speaker
  const chestLevel = mkGain(ac, 2.4);
  const firing = mkGain(ac, 0.9);
  // Every edge of a saw is a stroke of all its harmonics at once: spread out in time they are as loud and half as high.
  const early = mkFilter(ac, 'allpass', 170, 0.6);
  const late = mkFilter(ac, 'allpass', 420, 0.6);
  osc('sawtooth', 1, firing);
  firing.connect(early);
  early.connect(late);
  late.connect(deep);
  late.connect(chest);
  chest.connect(chestLevel);
  deep.connect(deepLevel);
  deepLevel.connect(body);
  chestLevel.connect(body);
  // The knock: a gain that a saw at the firing's beat throws open and lets fall.
  const iron = mkNoise(ac, 'white', t0, t1);
  const ring = mkFilter(ac, 'bandpass', 1250, 0.9);
  const cut = mkGain(ac, 0.36 * knock);
  const beat = mkGain(ac, -0.36 * knock);
  osc('sawtooth', 1, beat);
  beat.connect(cut.gain);
  iron.connect(ring);
  ring.connect(cut);
  cut.connect(body);
  const floor = mkFilter(ac, 'highpass', 75, 0.7);      // under it is only what moves a loudspeaker and is not heard
  body.connect(floor);
  floor.connect(dest);
}

/** The starter motor from t0 for `seconds`: its howl sags with every stroke it has to push over, `strokes` of them a second at first and `last` at the end. */
function starter(ac, dest, t0, seconds, strokes, last, level) {
  const end = t0 + seconds + 0.28;
  click(ac, dest, t0, 0.5 * level, 1050, 0.035);           // the solenoid throws the pinion in
  toneHit(ac, dest, t0, 0.5 * level, 0.001, 0.08, 'triangle', 175, 80, 0.05);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0 + 0.03);
  env.gain.linearRampToValueAtTime(level, t0 + 0.07);
  env.connect(dest);
  const motor = mkOsc(ac, 'sawtooth', 150, t0, end);
  const teeth = mkOsc(ac, 'square', 610, t0, end);
  const howl = mkFilter(ac, 'bandpass', 560, 1.5);
  const teethLevel = mkGain(ac, 0.1);
  const howlLevel = mkGain(ac, 1.1);
  motor.connect(howl);
  teeth.connect(teethLevel);
  teethLevel.connect(howlLevel);
  howl.connect(howlLevel);
  howlLevel.connect(env);
  let t = t0 + 0.05;
  let k = 0;
  while (t < t0 + seconds - 0.05) {
    const share = (t - t0) / seconds;
    const gap = 1 / (strokes + (last - strokes) * share);
    const high = 205 - 60 * share;
    // Up to the stroke it slows and grows loud, over it it runs free again.
    for (const [osc, times] of [[motor, 1], [teeth, 4.1]]) {
      osc.frequency.setValueAtTime(high * times, t);
      osc.frequency.exponentialRampToValueAtTime(high * 0.62 * times, t + gap * 0.72);
      osc.frequency.exponentialRampToValueAtTime(high * 0.96 * times, t + gap);
    }
    env.gain.setValueAtTime(level * 0.55, t);
    env.gain.linearRampToValueAtTime(level, t + gap * 0.7);
    env.gain.linearRampToValueAtTime(level * 0.55, t + gap);
    noiseHit(ac, dest, t + gap * 0.72, 0.55 * level, 0.02, 0.09, 'lowpass', 420, 160, 0.8, 'brown');
    t += gap;
    k += 1;
  }
  // Let go: the motor runs down by itself.
  for (const [osc, times] of [[motor, 1], [teeth, 4.1]]) {
    osc.frequency.setValueAtTime(140 * times, t);
    osc.frequency.exponentialRampToValueAtTime(48 * times, t + 0.26);
  }
  env.gain.setValueAtTime(level * 0.5, t);
  env.gain.linearRampToValueAtTime(0, t + 0.26);
  return t + 0.28 - t0;
}

/** One firing that is not followed by a second: the engine coughs. */
function cough(ac, dest, t0, level) {
  toneHit(ac, dest, t0, 0.75 * level, 0.004, 0.2, 'triangle', 92, 44, 0.1);
  noiseHit(ac, dest, t0, 0.5 * level, 0.004, 0.16, 'bandpass', 700, 260, 0.8, 'white');
}

/**
 * The key is turned and the engine does not catch. p.hope: 0 at the first try, 1 at the last that
 * fails: the starter pushes the engine over faster each time and it coughs more often, so that the
 * ear knows how far this has got. What is always the same is the end: a last cough, and nothing.
 */
function buildBusTry(ac, dest, t0, p) {
  const hope = clamp01(p.hope || 0);
  const seconds = 1.18 + 0.1 * hope;
  const long = starter(ac, dest, t0, seconds, 5.2 + 2 * hope, 3 + 1.4 * hope, 0.8);
  const coughs = 1 + Math.round(3 * hope);
  for (let i = 0; i < coughs; i++) cough(ac, dest, t0 + seconds - 0.12 - 0.17 * i * (1 + 0.15 * i), 0.95 - 0.14 * i);
  noiseHit(ac, dest, t0 + seconds, 0.2, 0.05, 0.3, 'bandpass', 900, 380, 1, 'white');        // the air goes out of it
  return Math.max(long, seconds + 0.38);
}

const CATCH_SECONDS = 3;

/** The try that catches: two strokes of the starter, a cough, another, and the engine is there, runs up and settles. */
function buildBusCatch(ac, dest, t0) {
  starter(ac, dest, t0, 0.42, 7.5, 6, 0.75);
  cough(ac, dest, t0 + 0.26, 0.7);
  cough(ac, dest, t0 + 0.42, 1);
  const from = 0.46;
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0 + from);
  env.gain.linearRampToValueAtTime(0.9, t0 + from + 0.1);
  env.gain.linearRampToValueAtTime(1.15, t0 + 1.25);
  env.gain.linearRampToValueAtTime(0.62, t0 + 2.2);
  env.gain.linearRampToValueAtTime(0, t0 + CATCH_SECONDS);       // the idle has come up under it
  env.connect(dest);
  diesel(ac, env, t0 + from, t0 + CATCH_SECONDS + 0.02, [[0, 13], [0.22, 24], [0.8, 58], [1.75, DIESEL_IDLE * 0.94], [2.1, DIESEL_IDLE]], 1.2);
  noiseHit(ac, dest, t0 + from + 0.1, 0.35, 0.25, 0.9, 'lowpass', 1500, 300, 0.7, 'brown');
  return CATCH_SECONDS + 0.02;
}

/** The engine at rest for p.seconds. p.lead: seconds in which it comes up (under the catch, or out of the one before it). */
function buildBusIdle(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 6, 0.5, 60) + 0.4;
  const rise = Math.min(dur / 2, p.lead > 0 ? p.lead : 0.4);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(0.62, t0 + rise);
  env.gain.setValueAtTime(0.62, t0 + dur - 0.4);
  env.gain.linearRampToValueAtTime(0, t0 + dur);
  env.connect(dest);
  diesel(ac, env, t0, t0 + dur + 0.02, [[0, DIESEL_IDLE]], 1);
  return dur + 0.02;
}

/** The bus's folding door, p.seconds on its way. p.open: it folds back; else it folds shut, and its rubber edges meet. Air, a dry hinge, the leaves' knock. */
function buildBusDoor(ac, dest, t0, p) {
  const at = clamp(p.seconds || 0.7, 0.4, 2) - 0.1;          // the leaves are there
  noiseHit(ac, dest, t0, 0.5, 0.012, p.open ? 0.4 : 0.3, 'bandpass', 3300, 2100, 0.7, 'white');
  click(ac, dest, t0, 0.35, 1500, 0.025);
  const hinge = mkOsc(ac, 'sawtooth', 300, t0, t0 + at + 0.05);
  glide(hinge.frequency, t0 + 0.06, p.open ? 262 : 330, p.open ? 330 : 247, at - 0.1);
  const dry = mkFilter(ac, 'bandpass', 1450, 6);
  const env = mkGain(ac, 0);
  swell(env.gain, t0 + 0.06, 0.3, 0.1, at - 0.26, 0.1);
  hinge.connect(dry);
  dry.connect(env);
  env.connect(dest);
  for (let i = 0; i < 2; i++) {                              // two leaves, one after the other
    const t = t0 + at + i * 0.085;
    const level = i === 0 ? 0.55 : 0.8;
    toneHit(ac, dest, t, level, 0.002, 0.14, 'triangle', p.open ? 150 : 118, 60, 0.07);
    noiseHit(ac, dest, t, 0.55 * level, 0.001, 0.07, 'bandpass', p.open ? 900 : 420, 0, 1, 'white');
  }
  if (!p.open) click(ac, dest, t0 + at + 0.17, 0.4, 1150, 0.03);       // the bolt falls
  return at + 0.32;
}

/**
 * The bus pulls out, p.seconds long and longer: the brake lets its air go, first gear goes in with
 * a knock, the engine takes the weight; a gear up, and up again on the road.
 */
function buildBusLeave(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 6, 2, 12);
  noiseHit(ac, dest, t0 + 0.12, 0.6, 0.01, 0.42, 'highpass', 2300, 3800, 0.7, 'white');
  toneHit(ac, dest, t0 + 0.4, 0.7, 0.002, 0.12, 'triangle', 130, 66, 0.07);
  click(ac, dest, t0 + 0.4, 0.4, 800, 0.04);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(0.62, t0 + 0.08);
  env.gain.linearRampToValueAtTime(0.6, t0 + 0.42);
  env.gain.linearRampToValueAtTime(1.15, t0 + 1.5);
  env.gain.setValueAtTime(1.15, t0 + 2.75);
  env.gain.linearRampToValueAtTime(0.5, t0 + 2.95);          // the clutch
  env.gain.linearRampToValueAtTime(1.15, t0 + 3.3);
  env.gain.setValueAtTime(1.15, t0 + 5.1);
  env.gain.linearRampToValueAtTime(0.5, t0 + 5.3);
  env.gain.linearRampToValueAtTime(0.95, t0 + 5.7);
  env.gain.setValueAtTime(0.95, t0 + Math.max(5.7, dur - 0.5));
  env.gain.linearRampToValueAtTime(0, t0 + Math.max(6.2, dur));
  env.connect(dest);
  const end = Math.max(6.2, dur);
  const I = DIESEL_IDLE;
  diesel(ac, env, t0, t0 + end + 0.02, [[0, I], [0.42, I], [0.8, I * 0.86], [2.75, 61], [2.98, 36], [5.1, 63], [5.33, 42], [end, 58]], 1.35);
  const wheels = mkNoise(ac, 'brown', t0, t0 + end + 0.02);          // tyres over the yard's gravel
  const ground = mkFilter(ac, 'bandpass', 520, 0.6);
  const rolling = mkGain(ac, 0);
  rolling.gain.setValueAtTime(0, t0 + 0.45);
  rolling.gain.linearRampToValueAtTime(0.7, t0 + 2.2);
  wheels.connect(ground);
  ground.connect(rolling);
  rolling.connect(env);
  return end + 0.02;
}

const NOTICE_LEAD = 1.15;        // seconds of chime before the voice, unless the cue says otherwise (p.lead)
// Vowel shapes the voice moves between: the three formants of each, in Hz.
const NOTICE_VOWELS = [[750, 1250, 2550], [420, 2050, 2750], [330, 880, 2450], [540, 1750, 2500], [600, 1000, 2650], [300, 2250, 3000]];

/**
 * A notice from the checkpoint's loudspeaker: two chime notes, 660 Hz and then 528 Hz, and then
 * p.seconds of a voice that says nothing. The voice is one buzzing source cut into syllables,
 * its three formants jumping from vowel to vowel in no order a language has, a hiss where a
 * consonant would be, phrases that start high and sink, and a breath between them. All of it
 * comes through a horn, which passes little below 500 Hz and rings near 1.6 kHz.
 * p.lead: seconds from the first chime note to the voice. p.chime false: the voice alone, for a
 * notice taken up again after a pause; p.seconds is then what is left of it.
 */
function buildNotice(ac, dest, t0, p) {
  const speak = clamp(p.seconds || 6, 0.3, 12);
  const chime = p.chime !== false;
  const lead = chime ? clamp(p.lead || NOTICE_LEAD, 0.9, 3) : 0.04;
  const horn = mkFilter(ac, 'highpass', 480, 0.8);
  const ring = mkFilter(ac, 'peaking', 1650, 1.4);
  ring.gain.value = 8;
  const top = mkFilter(ac, 'lowpass', 3900, 0.7);
  horn.connect(ring);
  ring.connect(top);
  top.connect(dest);

  for (let i = 0; chime && i < 2; i++) {
    const t = t0 + i * 0.44;
    const f = i === 0 ? 660 : 528;
    toneHit(ac, horn, t, 0.5, 0.004, 0.95, 'sine', f, 0, 0);
    toneHit(ac, horn, t, 0.1, 0.004, 0.5, 'sine', f * 2, 0, 0);
    toneHit(ac, horn, t, 0.04, 0.004, 0.3, 'sine', f * 3.01, 0, 0);
  }

  const v0 = t0 + lead;
  const end = v0 + speak;
  const throat = mkOsc(ac, 'sawtooth', 205, v0, end + 0.1);
  const gate = mkGain(ac, 0);
  gate.gain.setValueAtTime(0, v0);
  gate.connect(horn);
  const formants = [];
  for (let i = 0; i < 3; i++) {
    const f = mkFilter(ac, 'bandpass', NOTICE_VOWELS[0][i], 6 + i);
    const level = mkGain(ac, FORMANT_LEVELS[i] * 2.2);
    throat.connect(f);
    f.connect(level);
    level.connect(gate);
    formants.push(f);
  }
  const air = mkNoise(ac, 'white', v0, end + 0.1);
  const hiss = mkFilter(ac, 'bandpass', 3100, 1.6);
  const hissGate = mkGain(ac, 0);
  hissGate.gain.setValueAtTime(0, v0);
  air.connect(hiss);
  hiss.connect(hissGate);
  hissGate.connect(horn);

  let t = v0 + 0.04;
  while (t < end - 0.25) {
    let pitch = 228 * spreadBy(0.07);                        // a phrase starts high …
    const count = 3 + Math.floor(Math.random() * 5);
    for (let i = 0; i < count && t < end - 0.2; i++) {
      const last = i === count - 1;
      const len = (last ? 0.2 : 0.085) + Math.random() * 0.12;
      const vowel = NOTICE_VOWELS[Math.floor(Math.random() * NOTICE_VOWELS.length)];
      if (Math.random() < 0.45) {                            // where a consonant would be
        hissGate.gain.setTargetAtTime(0.35 + 0.3 * Math.random(), t, 0.006);
        hissGate.gain.setTargetAtTime(0, t + 0.035, 0.01);
        t += 0.05;
      }
      for (let k = 0; k < 3; k++) formants[k].frequency.setTargetAtTime(vowel[k], t, 0.02);
      throat.frequency.setTargetAtTime(pitch * (1 + (Math.random() - 0.5) * 0.1), t, 0.03);
      gate.gain.setTargetAtTime(0.55 + 0.45 * Math.random(), t, 0.012);
      gate.gain.setTargetAtTime(0, t + len, 0.022);
      t += len + 0.03 + Math.random() * 0.05;
      pitch *= last ? 0.9 : 0.965;                           // … and sinks to its end
    }
    t += 0.28 + Math.random() * 0.3;                         // a breath
  }
  gate.gain.setTargetAtTime(0, end, 0.02);
  hissGate.gain.setTargetAtTime(0, end, 0.02);
  return lead + speak + 0.12;
}

/** A bullet through the loudspeaker's horn: the cone tears and spits. */
function buildSpeakerHit(ac, dest, t0) {
  const tin = mkFilter(ac, 'bandpass', 2100, 0.9);
  tin.connect(dest);
  noiseHit(ac, tin, t0, 0.9, 0.0005, 0.03, 'highpass', 1200, 0, 0.7, 'white');
  rattle(ac, tin, t0 + 0.01, 0.8, 0.24, 2600, 1.2, 0.6);
  toneHit(ac, dest, t0, 0.25, 0.001, 0.09, 'sine', 1480, 0, 0);     // the horn's own ring
  return 0.28;
}

/** The loudspeaker dies: a pop, a howl that falls away, the last sparks. */
function buildSpeakerDie(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.8, 0.001, 0.09, 'lowpass', 2600, 300, 0.7, 'white');
  toneHit(ac, dest, t0, 0.32, 0.004, 0.4, 'sawtooth', 1750, 120, 0.36);
  rattle(ac, dest, t0 + 0.04, 0.45, 0.5, 2400, 1.2, 0.5);
  toneHit(ac, dest, t0 + 0.02, 0.4, 0.002, 0.14, 'sine', 140, 60, 0.1);
  return 0.6;
}

/**
 * A medicine box in use for p.seconds: the lid, the wrapper, and then gauze wound round and
 * round, one pass after another, until the hands are done or let go.
 */
function buildHealWork(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.5, 8);
  const end = t0 + dur + 0.06;
  click(ac, dest, t0, 0.28, 1900, 0.02);
  rattle(ac, dest, t0 + 0.03, 0.22, 0.3, 5200, 1.5, 0.5);
  const src = mkNoise(ac, 'pink', t0, end);
  const band = mkFilter(ac, 'bandpass', 900, 1.6);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  band.frequency.setValueAtTime(900, t0);
  const every = 0.43;
  for (let t = t0 + 0.3; t < t0 + dur - 0.15; t += every) {
    band.frequency.setValueAtTime(820 + 300 * Math.random(), t);
    band.frequency.exponentialRampToValueAtTime(2300 + 600 * Math.random(), t + 0.3);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.75, t + 0.13);
    env.gain.linearRampToValueAtTime(0, t + 0.34);
  }
  src.connect(band);
  band.connect(env);
  env.connect(dest);
  return dur + 0.06;
}

/** The dressing is on: the tape torn off, the box snapped shut. */
function buildHealDone(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.4, 0.004, 0.06, 'bandpass', 3100, 1500, 1.4, 'white');
  click(ac, dest, t0 + 0.1, 0.4, 1700, 0.03);
  toneHit(ac, dest, t0 + 0.1, 0.3, 0.001, 0.05, 'triangle', 240, 160, 0.04);
  return 0.2;
}

/** One dull tick: nothing to use it on, or no room for it. */
function buildDullTick(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.6, 0.002, 0.07, 'sine', 180, 115, 0.05);
  noiseHit(ac, dest, t0, 0.3, 0.001, 0.03, 'lowpass', 600, 0, 0.7, 'pink');
  return 0.1;
}

/** Going down: the knees, then the rest of the body and what it carries. */
function buildFall(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.6, 0.004, 0.2, 'sine', 120, 52, 0.1);
  noiseHit(ac, dest, t0, 0.35, 0.002, 0.1, 'lowpass', 900, 300, 0.7, 'pink');
  const t1 = t0 + 0.17;
  toneHit(ac, dest, t1, 0.85, 0.004, 0.36, 'sine', 92, 38, 0.18);
  noiseHit(ac, dest, t1, 0.5, 0.002, 0.18, 'lowpass', 1100, 220, 0.7, 'pink');
  rattle(ac, dest, t1 + 0.02, 0.24, 0.3, 2100, 1.5, 0.4);
  return 0.62;
}

/** On the feet again: cloth, a breath drawn in, one boot and then the other. */
function buildStandUp(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.4, 0.16, 0.22, 'bandpass', 480, 1700, 1, 'white');
  noiseHit(ac, dest, t0 + 0.1, 0.16, 0.2, 0.12, 'bandpass', 1500, 2700, 2, 'white');
  for (let i = 0; i < 2; i++) {
    const t = t0 + 0.34 + i * 0.2;
    toneHit(ac, dest, t, 0.4, 0.003, 0.06, 'sine', 115, 60, 0.04);
    noiseHit(ac, dest, t, 0.5, 0.002, 0.06, 'lowpass', 1200, 400, 0.7, 'pink');
  }
  return 0.68;
}

/** The bar has run out: two beats, the second late and weak, and one long breath that does not come back. */
function buildBarOut(ac, dest, t0) {
  toneHit(ac, dest, t0, 0.5, 0.008, 0.14, 'triangle', 96, 50, 0.08);
  toneHit(ac, dest, t0, 0.3, 0.004, 0.06, 'triangle', 540, 270, 0.045);
  toneHit(ac, dest, t0 + 0.62, 0.28, 0.008, 0.16, 'triangle', 88, 44, 0.09);
  toneHit(ac, dest, t0 + 0.62, 0.16, 0.004, 0.06, 'triangle', 500, 250, 0.045);
  const end = t0 + 1.75;
  const src = mkNoise(ac, 'pink', t0 + 0.2, end);
  const band = mkFilter(ac, 'bandpass', 1150, 1.2);
  glide(band.frequency, t0 + 0.2, 1150, 260, 1.4);
  const env = mkGain(ac, 0);
  swell(env.gain, t0 + 0.2, 0.5, 0.18, 0.2, 1.1);
  src.connect(band);
  band.connect(env);
  env.connect(dest);
  return 1.75;
}

/** A checkpoint is stored: two soft notes, low, the second a fifth over the first. */
function buildCheckpoint(ac, dest, t0) {
  for (let i = 0; i < 2; i++) {
    const t = t0 + i * 0.3;
    const f = i === 0 ? 220 : 329.63;
    toneHit(ac, dest, t, 0.4, 0.03, 0.8, 'sine', f, 0, 0);
    toneHit(ac, dest, t, 0.1, 0.03, 0.5, 'triangle', f * 2, 0, 0);
  }
  return 1.15;
}

/** A lamp's buzz: mains hum through its glass, `peak` high, let through by [seconds, level] steps up to `end`. */
function buzz(ac, dest, t0, peak, end, steps) {
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  for (const [at, level] of steps) env.gain.setTargetAtTime(level * peak, t0 + at, 0.006);
  env.connect(dest);
  for (const [f, level] of [[100, 0.5], [200, 0.35], [600, 0.16]]) {
    const osc = mkOsc(ac, 'sawtooth', f, t0, t0 + end);
    const part = mkGain(ac, level);
    osc.connect(part);
    part.connect(env);
  }
}

// The Lamp-Snuffer's hook jolts the lamp at these shares of its strike: where the lamp goes dark
// (stutter() in src/campaign/special/snuffer.js).
const JOLTS = [0.1, 0.36, 0.62, 0.92];

/**
 * A hook works at a lamp overhead for p.seconds: iron drags over iron, and at every jolt it catches,
 * the arm rings and the lamp's buzz breaks off. p.from above 0: taken up again after a pause.
 */
function buildLampHook(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 1.5, 0.2, 4);
  const whole = p.from > 0 ? dur / (1 - Math.min(0.9, p.from)) : dur;
  const past = whole - dur;
  const env = mkGain(ac, 1);
  env.connect(dest);
  links(ac, env, t0, dur, 0.55, 2100, 6, 16, 26);
  links(ac, env, t0, dur, 0.4, 3300, 9, 10, 20);
  const steps = [[0, 1]];
  for (const share of JOLTS) {
    const at = share * whole - past;
    if (at < 0) continue;
    click(ac, env, t0 + at, 0.55, 1150, 0.05);
    toneHit(ac, env, t0 + at, 0.34, 0.001, 0.22, 'triangle', 640, 610, 0.2);
    toneHit(ac, env, t0 + at, 0.18, 0.001, 0.3, 'sine', 1730, 0, 0);
    steps.push([at, 0.05], [at + 0.13, 1]);
  }
  buzz(ac, env, t0, 0.3, dur, steps);
  return dur + 0.35;
}

/** A lamp is struck out: the glass goes, its buzz sinks and is gone, the splinters land below it. */
function buildLampOut(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.8, 0.001, 0.09, 'bandpass', 2600, 1400, 0.9, 'white');
  toneHit(ac, dest, t0, 0.5, 0.001, 0.12, 'triangle', 520, 190, 0.08);
  const hum = mkOsc(ac, 'sawtooth', 200, t0, t0 + 0.75);
  glide(hum.frequency, t0, 200, 46, 0.6);
  const tone = mkFilter(ac, 'lowpass', 900, 0.8);
  const env = mkGain(ac, 0);
  perc(env.gain, t0, 0.42, 0.004, 0.65);
  hum.connect(tone);
  tone.connect(env);
  env.connect(dest);
  for (const [at, f, peak] of [[0.24, 4100, 0.3], [0.31, 5200, 0.24], [0.4, 3600, 0.26], [0.52, 4700, 0.14]]) toneHit(ac, dest, t0 + at, peak, 0.001, 0.07, 'sine', f * spreadBy(0.06), 0, 0);
  return 0.85;
}

/** A fuse box is worked for p.seconds: one switch after another is thrown, and the current comes up behind them. */
function buildFuseWork(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 4, 0.2, 8);
  const end = t0 + dur + 0.08;
  const from = clamp01(p.from || 0);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + 0.08);
  env.gain.setValueAtTime(1, t0 + dur);
  env.gain.linearRampToValueAtTime(0, t0 + dur + 0.06);
  env.connect(dest);
  const hum = mkOsc(ac, 'sawtooth', 100, t0, end);
  const tone = mkFilter(ac, 'lowpass', 260, 1);
  glide(tone.frequency, t0, 260 + 700 * from, 960, dur);
  const level = mkGain(ac, 0);
  level.gain.setValueAtTime(0.05 + 0.3 * from, t0);
  level.gain.linearRampToValueAtTime(0.35, t0 + dur);
  hum.connect(tone);
  tone.connect(level);
  level.connect(env);
  for (let at = 0.3; at < dur - 0.1; at += 0.52) {
    click(ac, env, t0 + at, 0.6, 1700 + 500 * (at / dur), 0.03);
    toneHit(ac, env, t0 + at, 0.4, 0.001, 0.06, 'triangle', 230, 130, 0.04);
  }
  return dur + 0.08;
}

/** The main switch of the fuse box goes home: a heavy contact, and the current takes hold. */
function buildFuseOn(ac, dest, t0) {
  click(ac, dest, t0, 0.7, 1200, 0.04);
  toneHit(ac, dest, t0, 0.8, 0.001, 0.14, 'triangle', 150, 62, 0.08);
  noiseHit(ac, dest, t0 + 0.01, 0.4, 0.002, 0.12, 'bandpass', 3400, 0, 1.2, 'white');
  buzz(ac, dest, t0, 0.34, 0.75, [[0.03, 1], [0.24, 0.5], [0.55, 0]]);
  return 0.8;
}

/** A lamp comes on again: its starter ticks, the buzz catches at the second try and settles. */
function buildLampLit(ac, dest, t0) {
  click(ac, dest, t0, 0.45, 3100, 0.02);
  click(ac, dest, t0 + 0.2, 0.35, 3400, 0.02);
  toneHit(ac, dest, t0 + 0.2, 0.3, 0.004, 0.34, 'sine', 880, 0, 0);
  buzz(ac, dest, t0, 0.42, 0.85, [[0, 0.7], [0.09, 0.1], [0.2, 1], [0.45, 0.45], [0.65, 0]]);
  return 0.9;
}

/** Something taken from the road, by what it is. p.kind: 'box' | 'ammo' | 'grenade'. */
function buildTake(ac, dest, t0, p) {
  if (p.kind === 'box') {                                    // a plastic case, pills inside
    toneHit(ac, dest, t0, 0.5, 0.002, 0.06, 'triangle', 330, 210, 0.04);
    click(ac, dest, t0, 0.3, 1250, 0.03);
    rattle(ac, dest, t0 + 0.04, 0.4, 0.2, 3500, 3, 0.6);
    return 0.26;
  }
  if (p.kind === 'grenade') {                                // one heavy iron body
    toneHit(ac, dest, t0, 0.28, 0.001, 0.1, 'sine', 1850, 0, 0);
    toneHit(ac, dest, t0, 0.5, 0.002, 0.08, 'triangle', 300, 170, 0.05);
    click(ac, dest, t0, 0.3, 900, 0.035);
    noiseHit(ac, dest, t0 + 0.03, 0.2, 0.03, 0.09, 'bandpass', 700, 1400, 1, 'white');
    return 0.24;
  }
  click(ac, dest, t0, 0.7, 2900, 0.03);                      // brass into a pouch
  click(ac, dest, t0 + 0.05, 0.6, 3500, 0.028);
  click(ac, dest, t0 + 0.115, 0.65, 2500, 0.03);
  toneHit(ac, dest, t0 + 0.115, 0.3, 0.001, 0.05, 'triangle', 420, 300, 0.03);
  noiseHit(ac, dest, t0 + 0.02, 0.35, 0.04, 0.1, 'bandpass', 650, 1500, 1, 'white');
  return 0.24;
}

const wakeVoices = {};           // zombie type → the voice of its start out of sleep

/** How a sleeper of that type starts awake: its own groan, a fifth up, cut short and bent upward. */
function wakeVoice(type) {
  const base = (VOICES[type] || VOICES.walker).groan;
  return wakeVoices[type] || (wakeVoices[type] = {
    ...base, f0: base.f0 * 1.5, dur: 0.44, bend: [0.72, 1.3, 1.12], attack: 0.035, release: 0.15,
  });
}

/** A sleeper wakes: air dragged in through a dry throat, then its voice breaking upward. p.type: a zombie type. */
function buildWakeStart(ac, dest, t0, p) {
  const src = mkNoise(ac, 'white', t0, t0 + 0.3);
  const band = mkFilter(ac, 'bandpass', 650, 2.2);
  glide(band.frequency, t0, 650, 2700, 0.24);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(0.6, t0 + 0.2);
  env.gain.linearRampToValueAtTime(0, t0 + 0.26);
  src.connect(band);
  band.connect(env);
  env.connect(dest);
  return 0.2 + vocal(ac, dest, t0 + 0.2, wakeVoice(p.type), p.pitch || 1, 1);
}

// The Mole's voice (src/campaign/special/mole.js): a small beast's snarl, wet and close to the ground; let go it squeals.
const MOLE_SNARL = {
  f0: 118, dur: 0.62, bend: [0.8, 1.3, 0.95], jitter: 0.11,
  osc: [['sawtooth', -12, 0.55], ['square', 14, 0.35]], vib: [9, 30],
  from: [420, 1150, 2500], to: [640, 1500, 2700], q: 5,
  chest: [0.2, 300], growl: [31, 0.85, 0, 'sawtooth'], breath: [0.35, 2600, 1], sub: 0,
  attack: 0.03, release: 0.22, level: 2.4,
};
const MOLE_SQUEAL = {
  ...MOLE_SNARL, f0: 330, dur: 0.4, bend: [1.0, 1.35, 0.6], growl: [38, 0.5, 0, 'sawtooth'], chest: null,
  from: [700, 1900, 3000], to: [520, 1300, 2700], attack: 0.015, release: 0.18, level: 1.7,
};

/** A gain that a slow triangle opens and shuts `rate` times a second, from nothing to `level`. */
function strokes(ac, dest, t0, end, rate, level) {
  const gate = mkGain(ac, level / 2);
  const beat = mkOsc(ac, 'triangle', rate, t0, end);
  const depth = mkGain(ac, level / 2);
  beat.connect(depth);
  depth.connect(gate.gain);
  gate.connect(dest);
  return gate;
}

/**
 * Something digs along under the road, for p.seconds: the ground rumbles, and through it go its paws, seven
 * strokes a second, each one a shovel of gravel. It has no start and no end of its own: it comes nearer.
 */
function buildMoleDig(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.3, 24);
  const end = t0 + dur + 0.15;
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + 0.25);
  env.gain.setTargetAtTime(0, t0 + dur, 0.04);
  env.connect(dest);
  const rumble = mkNoise(ac, 'brown', t0, end);
  const low = mkFilter(ac, 'lowpass', 210, 0.8);
  const body = mkGain(ac, 1.1);
  rumble.connect(low);
  low.connect(body);
  body.connect(env);
  const paws = strokes(ac, env, t0, end, 7.3, 1.5);
  const gravel = mkNoise(ac, 'pink', t0, end);
  const band = mkFilter(ac, 'bandpass', 640, 0.9);
  gravel.connect(band);
  band.connect(paws);
  const claws = strokes(ac, env, t0, end, 14.6, 0.34);
  const grit = mkNoise(ac, 'white', t0, end);
  const high = mkFilter(ac, 'bandpass', 2300, 1.4);
  grit.connect(high);
  high.connect(claws);
  return dur + 0.15;
}

/** The ground cracks in a ring, for p.seconds: snap after snap, ever closer together, over a groan that climbs. */
function buildMoleCrack(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 1, 0.2, 4);
  const end = t0 + dur + 0.05;
  noiseHit(ac, dest, t0, 0.8, 0.002, 0.12, 'bandpass', 1500, 500, 0.8, 'white');      // the first one, at once
  toneHit(ac, dest, t0, 0.7, 0.002, 0.16, 'sine', 150, 60, 0.08);
  links(ac, dest, t0 + 0.05, dur - 0.05, 1.5, 1750, 1.6, 14, 70);
  links(ac, dest, t0 + 0.05, dur - 0.05, 1.2, 560, 1.2, 10, 40);
  const osc = mkOsc(ac, 'sawtooth', 58, t0, end);
  glide(osc.frequency, t0, 58, 150, dur);
  const mouth = mkFilter(ac, 'lowpass', 300, 1);
  glide(mouth.frequency, t0, 300, 1100, dur);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(0.55, t0 + dur);
  env.gain.linearRampToValueAtTime(0, end);
  osc.connect(mouth);
  mouth.connect(env);
  env.connect(dest);
  return dur + 0.05;
}

/** Earth thrown up from below: a blow, and what falls back. */
function earth(ac, dest, t0, peak) {
  toneHit(ac, dest, t0, peak, 0.003, 0.24, 'sine', 125, 42, 0.12);
  noiseHit(ac, dest, t0, peak, 0.003, 0.26, 'lowpass', 1500, 260, 0.7, 'pink');
  rattle(ac, dest, t0 + 0.05, peak * 0.6, 0.45, 1500, 1.2, 0.5);
}

/** It is up and has somebody by the legs: the earth, the claws shut, a snarl. */
function buildMoleGrab(ac, dest, t0) {
  earth(ac, dest, t0, 0.9);
  click(ac, dest, t0 + 0.07, 0.7, 1300, 0.05);
  click(ac, dest, t0 + 0.11, 0.6, 980, 0.05);
  return 0.08 + vocal(ac, dest, t0 + 0.08, MOLE_SNARL, 1, 1);
}

/** It is up with nothing in its hands: the earth, and air blown through its teeth. */
function buildMoleUp(ac, dest, t0) {
  earth(ac, dest, t0, 0.7);
  noiseHit(ac, dest, t0 + 0.12, 0.4, 0.12, 0.4, 'bandpass', 2900, 1700, 1.6, 'white');
  return 0.68;
}

/** It holds on, for p.seconds: snarl after snarl, chewed. */
function buildMoleHold(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.3, 10);
  let t = t0 + 0.02;
  while (t < t0 + dur - 0.3) {
    vocal(ac, dest, t, MOLE_SNARL, 0.78 * spreadBy(0.08), 0.62);
    rattle(ac, dest, t + 0.12, 0.35, 0.2, 1100, 1.4, 0.5);
    t += 0.5;
  }
  return dur;
}

/** It lets go. p.kick: a boot did it. */
function buildMoleOff(ac, dest, t0, p) {
  if (p.kick) {
    toneHit(ac, dest, t0, 0.9, 0.002, 0.13, 'sine', 170, 58, 0.06);
    noiseHit(ac, dest, t0, 0.7, 0.001, 0.08, 'lowpass', 1900, 500, 0.7, 'pink');
  }
  return 0.04 + vocal(ac, dest, t0 + 0.04, MOLE_SQUEAL, spreadBy(0.06), 1);
}

// ---- The Road by Night, the chapter before the sheet (src/campaign/film.js) --------------------------
//
// What sounds for as long as the film plays, or as something runs, comes off a tape: src/campaign/filmtape.js
// writes it sample by sample, a few milliseconds of every frame once such a chapter has begun, and here it is
// kept for the life of the context. A sound of a tape is one source, so that a film that fails can be slowed
// as a whole: `playbackRate` is its pitch and its speed (audio.road.turn).

const shelves = new WeakMap();   // BaseAudioContext → {tape id: {buffer, work}}: `work` is null once it is whole

/** Lay on at the tapes of `order` for at most `ms` milliseconds (0: until they are whole). True when all of them are. */
export function layTapes(ac, order, ms) {
  let shelf = shelves.get(ac);
  if (!shelf) { shelf = {}; shelves.set(ac, shelf); }
  const until = ms > 0 ? performance.now() + ms : Infinity;
  for (const id of order) {
    let one = shelf[id];
    if (!one) {
      const tape = TAPES[id];
      const buffer = ac.createBuffer(tape.sides, Math.round(tape.seconds * tape.rate), tape.rate);
      one = shelf[id] = { buffer, work: tape.lay(...Array.from({ length: tape.sides }, (_, side) => buffer.getChannelData(side))) };
    }
    while (one.work !== null) {
      if (performance.now() >= until) return false;
      if (one.work.next().done) one.work = null;
    }
  }
  return true;
}

/** Is that tape whole for this context? */
export function tapeReady(ac, id) {
  const shelf = shelves.get(ac);
  return !!shelf && !!shelf[id] && shelf[id].work === null;
}

/** A tape that runs from `from` seconds of it on, at `rate` of its speed. One that is not whole yet is laid now. */
function mkTape(ac, id, t0, from, rate) {
  if (!tapeReady(ac, id)) layTapes(ac, [id], 0);
  const s = ac.createBufferSource();
  s.buffer = shelves.get(ac)[id].buffer;
  s.loop = TAPES[id].loops;
  s.playbackRate.value = rate;
  s.start(t0, TAPES[id].loops ? from % TAPES[id].seconds : from);
  return keep(s);
}

/** Into the village's loudspeaker, a horn on a pole: nothing under 400 Hz comes out of it and nothing over 3200, and the first wall sends it back once. */
function horn(ac, dest) {
  const low = mkFilter(ac, 'highpass', 400, 0.8);
  const ring = mkFilter(ac, 'peaking', 1500, 1.1);
  ring.gain.value = 5;
  const top = mkFilter(ac, 'lowpass', 3200, 0.8);
  low.connect(ring);
  ring.connect(top);
  top.connect(dest);
  const wall = keep(ac.createDelay(0.5));
  wall.delayTime.value = ECHO;
  const back = mkGain(ac, 0.26);
  const dull = mkFilter(ac, 'lowpass', 1900, 0.7);
  top.connect(wall);
  wall.connect(dull);
  dull.connect(back);
  back.connect(dest);
  return low;
}
const ECHO = 0.28;               // s from the horn to the wall and back

const LONG = 3600;               // s a sound that goes round is given: it sounds until it is stopped

/** What the loudspeaker plays: p.strain, one of the tune's, from p.from seconds of it on, at p.rate of its speed. */
function buildFilmTune(ac, dest, t0, p) {
  const id = p.strain || 'walk';
  const from = clamp(p.from || 0, 0, TAPES[id].seconds - 0.05);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + (p.rise > 0 ? p.rise : 0.012));
  env.connect(horn(ac, dest));
  mkTape(ac, id, t0, from, p.rate > 0 ? p.rate : 1).connect(env);
  // (A tape that is slowed on the way lasts longer: as long as it would at the slowest it ever runs at.)
  return (TAPES[id].seconds - from) / TELL_RATE + ECHO + 0.1;
}
const TELL_RATE = 0.7;           // of its pitch and its speed, to which a failing film sinks

/** A sound that goes round: p.tape, coming up in p.rise seconds, at p.rate of its speed. */
function buildRound(ac, dest, t0, p) {
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1, t0 + (p.rise > 0 ? p.rise : 0.05));
  env.connect(dest);
  mkTape(ac, p.tape, t0, p.from || 0, p.rate > 0 ? p.rate : 1).connect(env);
  return LONG;
}

/** The only shot in the film: an old man's gun, forty years ago, through the horn. Soft at the edge, and no bang one could take for one's own. */
function buildFilmShot(ac, dest, t0) {
  const into = horn(ac, dest);
  noiseHit(ac, into, t0, 1.5, 0.006, 0.3, 'lowpass', 2600, 520, 0.7, 'white');
  noiseHit(ac, into, t0 + 0.03, 0.55, 0.03, 0.75, 'bandpass', 820, 480, 0.8, 'pink');
  toneHit(ac, into, t0, 0.8, 0.005, 0.2, 'triangle', 640, 300, 0.12);
  return 1.15;
}

/** One number of the leader: a short tone; p.last: the one before the picture, a fifth over the others. */
function buildFilmTone(ac, dest, t0, p) {
  const into = horn(ac, dest);
  const hz = p.last ? 1245 : 830;
  const tone = mkOsc(ac, 'sine', hz, t0, t0 + 0.24);
  const second = mkOsc(ac, 'sine', hz * 2, t0, t0 + 0.24);
  const env = mkGain(ac, 0);
  swell(env.gain, t0, 0.55, 0.012, p.last ? 0.14 : 0.07, 0.09);
  const thin = mkGain(ac, 0.12);
  tone.connect(env);
  second.connect(thin);
  thin.connect(env);
  env.connect(into);
  return 0.24 + ECHO + 0.06;
}

/**
 * The generator runs dry, in p.seconds: it goes on as it went, misses, coughs, catches itself; the second time
 * it takes longer; after the third there is only the wheel that runs down.
 */
function buildGenCough(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 1.5, 6);
  const at = (share) => t0 + share * dur;
  const run = mkTape(ac, 'diesel', t0, 0, 1);
  const pull = mkGain(ac, 1);
  const speed = run.playbackRate;
  speed.setValueAtTime(1, t0);
  pull.gain.setValueAtTime(1, t0);
  // [when it misses, how far it sinks, when it has caught itself, at what speed]
  let was = 1;
  for (const [miss, low, caught, again] of [[0.14, 0.55, 0.27, 0.95], [0.42, 0.42, 0.57, 0.8], [0.7, 0.3, 0.99, 0.12]]) {
    speed.setValueAtTime(was, at(miss));
    speed.linearRampToValueAtTime(low, at(miss + 0.07));
    speed.linearRampToValueAtTime(again, at(caught));
    pull.gain.setTargetAtTime(0.12, at(miss), 0.02);
    pull.gain.setTargetAtTime(again > 0.5 ? 1 : 0.3, at(miss + 0.07), 0.03);
    cough(ac, dest, at(miss + 0.05), 0.75);
    was = again;
  }
  pull.gain.setTargetAtTime(0, at(0.93), 0.05 * dur);
  run.connect(pull);
  pull.connect(dest);
  noiseHit(ac, dest, at(0.78), 0.18, 0.05, dur * 0.3, 'bandpass', 620, 210, 1.2, 'pink');      // the belt on the wheel
  return dur * 1.2;
}

/** Oil goes into a tank for p.seconds: the can knocks on the rim, and gulps. */
function gulps(ac, dest, t0, from, to) {
  click(ac, dest, t0 + from, 0.4, 780, 0.04);
  for (let t = from + 0.1; t < to; t += 0.19) {
    const hz = 210 + 190 * (t - from) / Math.max(0.2, to - from);
    toneHit(ac, dest, t0 + t, 0.4, 0.02, 0.11, 'sine', hz * 1.5, hz, 0.09);
    noiseHit(ac, dest, t0 + t, 0.12, 0.02, 0.1, 'bandpass', 900, 600, 1.5, 'pink');
  }
}

/** A pull on the starter's cord: it whirs out, the wheel is turned over once, and the cord runs back. */
function pullCord(ac, dest, t0, level) {
  noiseHit(ac, dest, t0, 0.5 * level, 0.05, 0.16, 'bandpass', 900, 2600, 1.4, 'white');
  toneHit(ac, dest, t0 + 0.1, 0.7 * level, 0.006, 0.17, 'triangle', 105, 58, 0.1);
  noiseHit(ac, dest, t0 + 0.12, 0.45 * level, 0.004, 0.12, 'lowpass', 620, 200, 0.8, 'pink');
  noiseHit(ac, dest, t0 + 0.27, 0.2 * level, 0.03, 0.14, 'bandpass', 2400, 1100, 1.6, 'white');
}

/**
 * The hand at the generator, for p.seconds: oil out of the can, and three pulls on its cord. p.from: how much of
 * it is done already. Whether it catches is not said here (buildGenCatch).
 */
function buildGenWork(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.1, 8);
  const done = clamp01(p.from || 0);
  const whole = dur / Math.max(0.03, 1 - done);
  const at = (share) => (share - done) * whole;
  if (done < 0.4) gulps(ac, dest, t0, Math.max(0, at(0)), at(0.44));
  for (const [i, share] of [0.52, 0.7, 0.88].entries()) if (at(share) >= -0.01) pullCord(ac, dest, t0 + Math.max(0, at(share)), 0.8 + 0.1 * i);
  return dur + 0.3;
}

/** The third pull has caught: two firings, a run up into full smoke, and it settles; the loop has come up under it by then. */
function buildGenCatch(ac, dest, t0) {
  cough(ac, dest, t0, 0.9);
  cough(ac, dest, t0 + 0.17, 0.8);
  const run = mkTape(ac, 'diesel', t0 + 0.24, 0, 0.5);
  const speed = run.playbackRate;
  speed.setValueAtTime(0.5, t0 + 0.24);
  speed.linearRampToValueAtTime(1.6, t0 + 1.1);
  speed.linearRampToValueAtTime(1, t0 + 2.1);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0 + 0.24);
  env.gain.linearRampToValueAtTime(1.15, t0 + 0.4);
  env.gain.setValueAtTime(1.15, t0 + 1.2);
  env.gain.linearRampToValueAtTime(0, t0 + 2.3);
  run.connect(env);
  env.connect(dest);
  return 2.35;
}

/** The hand at the machine, for p.seconds: the lid, the empty reel off, the new one on, the film threaded through the gate, the switch. p.from: as above. */
function buildReelWork(ac, dest, t0, p) {
  const dur = clamp(p.seconds || 3, 0.1, 8);
  const done = clamp01(p.from || 0);
  const whole = dur / Math.max(0.03, 1 - done);
  const steps = [
    [0.02, (t) => { click(ac, dest, t, 0.6, 1500, 0.03); toneHit(ac, dest, t, 0.4, 0.001, 0.07, 'triangle', 260, 170, 0.05); }],
    [0.14, (t) => { noiseHit(ac, dest, t, 0.35, 0.03, 0.12, 'bandpass', 2100, 1300, 2.5, 'white'); click(ac, dest, t + 0.13, 0.5, 900, 0.05); }],
    [0.36, (t) => { click(ac, dest, t, 0.7, 760, 0.06); toneHit(ac, dest, t, 0.35, 0.001, 0.2, 'sine', 1240, 0, 0); }],
    ...[0, 1, 2, 3, 4, 5, 6].map((k) => [0.5 + k * 0.045, (t) => click(ac, dest, t, 0.32 + 0.03 * k, 2500 + 160 * (k % 3), 0.018)]),
    [0.84, (t) => { click(ac, dest, t, 0.55, 1350, 0.03); }],
    [0.96, (t) => { click(ac, dest, t, 0.75, 2100, 0.025); toneHit(ac, dest, t, 0.4, 0.001, 0.05, 'triangle', 330, 210, 0.04); }],
  ];
  for (const [share, make] of steps) if (share >= done) make(t0 + (share - done) * whole);
  return dur + 0.25;
}

// The throats of a crowd that turns round, and of one of them as the light takes it.
const CROWD = {
  ...VOICES.walker.groan, f0: 78, dur: 1.7, bend: [0.8, 1.12, 0.9], attack: 0.6, release: 0.7, growl: [17, 0.5, 0, 'sawtooth'], breath: [0.12, 1300, 0.8], level: 2.6,
};
const LAST = { bend: [1.04, 0.92, 0.55], attack: 0.05, release: 0.75 };
const lastVoices = {};           // zombie type → how it falls silent

/** They have turned round: p.n of them (1 to 6) at once, low, one after the other, and their feet on dry leaves. */
function buildCrowdTurn(ac, dest, t0, p) {
  const n = clamp(Math.round(p.n || 3), 1, 6);
  let end = 0;
  for (let i = 0; i < Math.min(3, n); i++) {
    const t = 0.12 + i * 0.21;
    end = Math.max(end, t + vocal(ac, dest, t0 + t, CROWD, [1, 0.84, 1.22][i] * spreadBy(0.05), spreadBy(0.12)));
  }
  rattle(ac, dest, t0, 0.12 + 0.05 * n, 0.9, 1500, 0.8, 0.35);
  return end;
}

/** One of those who hunted, as it is light again: its groan sinks and goes out. p.type: a zombie type. */
function buildLastGroan(ac, dest, t0, p) {
  const base = (VOICES[p.type] || VOICES.walker).groan;
  const v = lastVoices[p.type] || (lastVoices[p.type] = { ...base, ...LAST, dur: clamp(base.dur, 0.9, 1.2), level: base.level * 0.8 });
  return vocal(ac, dest, t0, v, p.pitch || 1, 1);
}

/** One that watches, and somebody is too close: air drawn in through a dry throat, close by. It says "do not touch". */
function buildNearBreath(ac, dest, t0) {
  const end = t0 + 0.72;
  const src = mkNoise(ac, 'pink', t0, end);
  const throat = mkFilter(ac, 'bandpass', 720, 2.4);
  glide(throat.frequency, t0, 720, 1750, 0.5);
  const env = mkGain(ac, 0);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(1.6, t0 + 0.4);
  env.gain.linearRampToValueAtTime(0, t0 + 0.6);
  // It catches on something, eighteen times a second.
  const catches = mkGain(ac, 0.7);
  const rough = mkOsc(ac, 'triangle', 18, t0, end);
  const depth = mkGain(ac, 0.3);
  rough.connect(depth);
  depth.connect(catches.gain);
  src.connect(throat);
  throat.connect(catches);
  catches.connect(env);
  env.connect(dest);
  return 0.72;
}

/** One's own breath, in the 1.2 s in which nothing else is heard: in, held, and half of it out. */
function buildOwnBreath(ac, dest, t0) {
  noiseHit(ac, dest, t0 + 0.02, 0.42, 0.34, 0.12, 'bandpass', 900, 2100, 1.3, 'pink');
  noiseHit(ac, dest, t0 + 0.78, 0.3, 0.09, 0.4, 'bandpass', 1300, 520, 1.1, 'pink');
  return 1.3;
}

/** Leaves of maize along a sleeve: dry, long, a few of them. */
function buildLeaves(ac, dest, t0, p) {
  const pitch = p.pitch || 1;
  for (let i = 0; i < 3; i++) {
    const t = t0 + i * 0.075 * spreadBy(0.4);
    noiseHit(ac, dest, t, 0.5 - 0.1 * i, 0.045, 0.16, 'bandpass', 2700 * pitch * spreadBy(0.2), 5200 * pitch, 0.9, 'white');
  }
  rattle(ac, dest, t0 + 0.02, 0.3, 0.26, 6200 * pitch, 1.1, 0.4);
  return 0.42;
}

/** Fingers on the film of a lit greenhouse, from within: one after the other they drum on something taut and thin. p.n: how many. p.pitch. */
function buildShedHands(ac, dest, t0, p) {
  const pitch = p.pitch || 1;
  const n = clamp(Math.round(p.n || 3), 1, 5);
  let t = 0;
  for (let i = 0; i < n; i++) {
    const hard = i === 0 ? 1 : 0.45 + 0.35 * Math.random();
    // (Its voice is high enough for the little loudspeaker of a phone, which has nothing under 400 Hz.)
    toneHit(ac, dest, t0 + t, 0.3 * hard, 0.003, 0.1, 'sine', 210 * pitch * spreadBy(0.08), 120 * pitch, 0.07);
    toneHit(ac, dest, t0 + t, 0.22 * hard, 0.002, 0.07, 'sine', 560 * pitch * spreadBy(0.08), 430 * pitch, 0.05);
    noiseHit(ac, dest, t0 + t, 1.5 * hard, 0.002, 0.045, 'bandpass', 900 * pitch, 620 * pitch, 1.4, 'pink');
    noiseHit(ac, dest, t0 + t + 0.004, 0.09 * hard, 0.004, 0.07, 'bandpass', 3600, 0, 0.8, 'white');        // the film gives, and crackles
    t += 0.085 * spreadBy(0.35);
  }
  return t + 0.16;
}

/** Those in a greenhouse turn: cloth, and the leaves they stand among, behind film. p.n: how many. */
function buildShedTurn(ac, dest, t0, p) {
  const n = clamp(Math.round(p.n || 3), 1, 5);
  for (let i = 0; i < n; i++) {
    const t = t0 + i * 0.2 * spreadBy(0.5);
    noiseHit(ac, dest, t, 0.5 - 0.06 * i, 0.12, 0.3, 'bandpass', 760 * spreadBy(0.2), 1500 * spreadBy(0.2), 0.8, 'pink');
  }
  rattle(ac, dest, t0 + 0.05, 0.16, 0.25 + 0.17 * n, 1900, 1, 0.3);
  return 0.5 + 0.22 * n;
}

/** The storehouse's door. p.share: 'line' (somebody draws the bars, inside), 'hand' (it comes loose, and stands a hand's breadth up), 'open' (p.seconds: up it goes). */
function buildStoreDoor(ac, dest, t0, p) {
  const sheet = (t, level) => {
    toneHit(ac, dest, t, 0.6 * level, 0.002, 0.2, 'triangle', 148, 88, 0.1);
    noiseHit(ac, dest, t, 0.55 * level, 0.001, 0.16, 'bandpass', 760, 420, 0.9, 'white');
    toneHit(ac, dest, t, 0.13 * level, 0.001, 0.26, 'square', 418, 0, 0);
    rattle(ac, dest, t + 0.01, 0.42 * level, 0.3, 2100, 1.4, 0.55);
  };
  if (p.share === 'line') {
    for (const [t, hz] of [[0, 165], [0.34, 138]]) {                   // two bars of wood out of their irons
      noiseHit(ac, dest, t0 + t, 0.3, 0.05, 0.1, 'bandpass', 1100, 700, 2, 'pink');
      toneHit(ac, dest, t0 + t + 0.13, 0.75, 0.002, 0.13, 'triangle', hz, hz * 0.6, 0.07);
      toneHit(ac, dest, t0 + t + 0.13, 0.4, 0.001, 0.07, 'triangle', hz * 4.6, hz * 3.9, 0.05);
      noiseHit(ac, dest, t0 + t + 0.13, 0.6, 0.001, 0.07, 'lowpass', 2200, 0, 0.8, 'white');
    }
    return 0.66;
  }
  if (p.share === 'hand') {
    sheet(t0, 1);
    links(ac, dest, t0 + 0.06, 0.42, 0.9, 1900, 1.4, 26, 14);
    sheet(t0 + 0.5, 0.7);
    return 0.95;
  }
  const dur = clamp(p.seconds || 0.9, 0.4, 3);
  sheet(t0, 0.7);
  links(ac, dest, t0, dur, 1.5, 1650, 1.2, 22, 44);
  links(ac, dest, t0, dur, 1.1, 620, 1.1, 14, 26);
  return dur + 0.1;
}

/** Fists on the shutter from outside, heard from inside: p.n blows. Dull, and the sheet rings after each. */
function buildKnock(ac, dest, t0, p) {
  const n = clamp(Math.round(p.n || 3), 1, 5);
  const gaps = [0, 0.44, 0.83, 1.32, 1.7];
  for (let i = 0; i < n; i++) {
    const t = t0 + gaps[i];
    const level = i === n - 1 ? 0.75 : 1;
    toneHit(ac, dest, t, 0.95 * level, 0.002, 0.22, 'sine', 132, 66, 0.09);
    toneHit(ac, dest, t, 0.4 * level, 0.002, 0.16, 'triangle', 262, 204, 0.08);
    noiseHit(ac, dest, t, 0.75 * level, 0.001, 0.09, 'lowpass', 1500, 320, 0.8, 'white');
    toneHit(ac, dest, t, 0.22 * level, 0.001, 0.12, 'triangle', 610, 540, 0.05);
    rattle(ac, dest, t + 0.015, 0.55 * level, 0.36, 1450, 1.3, 0.5);
  }
  return gaps[n - 1] + 0.42;
}

/**
 * Somebody who lives says something: no words, five or six syllables of a mouth that is not dry. p.pitch: whose;
 * p.n: syllables; p.wall: there is a shutter between.
 */
function buildVoice(ac, dest, t0, p) {
  const n = clamp(Math.round(p.n || 5), 1, 9);
  const f0 = 150 * (p.pitch || 1);
  const len = 0.145;
  const end = t0 + n * len + 0.2;
  const out = mkFilter(ac, 'lowpass', p.wall ? 720 : 2900, 0.7);
  out.connect(dest);
  const gate = mkGain(ac, 0);
  gate.gain.setValueAtTime(0, t0);
  gate.connect(out);
  const throat = mkOsc(ac, 'sawtooth', f0, t0, end);
  const formants = [0, 1, 2].map((i) => {
    const f = mkFilter(ac, 'bandpass', NOTICE_VOWELS[0][i], 5);
    const level = mkGain(ac, FORMANT_LEVELS[i] * 1.6);
    throat.connect(f);
    f.connect(level);
    level.connect(gate);
    return f;
  });
  for (let k = 0; k < n; k++) {
    const t = t0 + 0.01 + k * len;
    const vowel = NOTICE_VOWELS[(k * 2 + n) % NOTICE_VOWELS.length];
    for (let i = 0; i < 3; i++) formants[i].frequency.setTargetAtTime(vowel[i], t, 0.018);
    throat.frequency.setTargetAtTime(f0 * (1.1 - 0.2 * (k / n)) * (k % 2 ? 1.04 : 0.97), t, 0.025);
    gate.gain.setTargetAtTime(k === n - 1 ? 0.8 : 1, t, 0.014);
    gate.gain.setTargetAtTime(0.06, t + len * 0.66, 0.02);
  }
  gate.gain.setTargetAtTime(0, t0 + n * len, 0.03);
  return n * len + 0.2;
}

/** The oil lamp is lit: a match, its flame, the glass set back; and the room is there. */
function buildLampOil(ac, dest, t0) {
  noiseHit(ac, dest, t0, 0.6, 0.02, 0.2, 'bandpass', 3000, 4800, 0.9, 'white');
  noiseHit(ac, dest, t0 + 0.16, 0.4, 0.05, 0.5, 'bandpass', 700, 380, 0.7, 'pink');
  toneHit(ac, dest, t0 + 0.92, 0.12, 0.001, 0.2, 'sine', 2350, 0, 0);
  click(ac, dest, t0 + 0.92, 0.2, 3100, 0.02);
  // Not music: four notes of the tune's last strain that are there as warmth is, and go again.
  padNote(ac, dest, t0 + 0.5, 146.83, 0.08, 1.2, 2.2, 2.6);
  padNote(ac, dest, t0 + 0.8, 293.66, 0.07, 1.3, 2.1, 2.4);
  padNote(ac, dest, t0 + 1.2, 440, 0.05, 1.4, 1.9, 2.2);
  padNote(ac, dest, t0 + 1.7, 739.99, 0.022, 1.4, 1.5, 2);
  return 6.6;
}

// =========================================================================================
// Catalogue
// =========================================================================================

/**
 * @typedef {object} SoundDef
 * @property {string} id
 * @property {(ac: BaseAudioContext, dest: AudioNode, t0: number, p: object) => number} build
 * @property {'sfx'|'voices'|'ambient'|'music'|'ui'} bus
 * @property {number} gain     mix level
 * @property {number} prio     when the voice cap is reached, lower numbers are dropped / stolen first
 * @property {number} gap      minimum seconds between two triggers (rate limit)
 * @property {number} reverb   send level into the shared reverb
 * @property {number} near     spatial sounds: full level inside this distance (metres) …
 * @property {number} far      … inaudible beyond this one (0 = not spatial)
 * @property {number} floor    spatial gain never falls below this (feedback the player must hear)
 * @property {number} air      metres in which the air takes the highs of a spatial sound to 1/e
 * @property {boolean} long    it sounds until it is stopped (only through audio.road): counted among the long voices
 * @property {number} group    GROUP_SHOT | GROUP_ZOMBIE | GROUP_MUSIC
 * @property {boolean} keep    survives the stop-everything of a restart (interface clicks)
 * @property {object[]} demos  representative params; demos[0] is used when none are given
 */

function sound(build, bus, gain, prio, opts) {
  return {
    id: '', index: 0, build, bus, gain, prio,
    gap: 0, reverb: 0, near: 0, far: 0, floor: 0, air: AIR, long: false, group: GROUP_SHOT, keep: false, demos: [EMPTY],
    ...opts,
  };
}

const TYPE_DEMOS = (mode) => Object.keys(VOICES).map((type) => ({ voice: VOICES[type][mode], pitch: 1, len: 1 }));

/** @type {Record<string, SoundDef>} */
export const SOUNDS = {
  // weapons
  pistol:        sound(buildPistol, 'sfx', 0.88, 9, { gap: 0.03, reverb: 0.7 }),
  shotgun:       sound(buildShotgun, 'sfx', 0.94, 9, { gap: 0.05, reverb: 0.8 }),
  rifle:         sound(buildRifle, 'sfx', 0.92, 9, { gap: 0.03, reverb: 0.5 }),
  smg:           sound(buildSmg, 'sfx', 0.95, 9, { gap: 0.025, reverb: 0.4 }),
  sniper:        sound(buildSniper, 'sfx', 0.96, 9, { gap: 0.2, reverb: 1 }),
  launcher:      sound(buildLauncher, 'sfx', 0.9, 9, { gap: 0.2, reverb: 0.6 }),
  dryFire:       sound(buildDryFire, 'sfx', 0.5, 6, { gap: 0.05 }),
  // The key of a locked slot, or the grenade key with none left: the empty click again, but kept under
  // the gun's own, and with a gap that a mashed key cannot turn into a rattle.
  denied:        sound(buildDryFire, 'sfx', 0.28, 3, { gap: 0.15 }),
  magOut:        sound(buildMagOut, 'sfx', 0.5, 6),
  magIn:         sound(buildMagIn, 'sfx', 0.55, 6),
  rack:          sound(buildRack, 'sfx', 0.55, 6),
  boltOpen:      sound(buildBoltOpen, 'sfx', 0.85, 6),
  boltClose:     sound(buildBoltClose, 'sfx', 0.55, 6),
  drum:          sound(buildDrum, 'sfx', 0.55, 6),
  shell:         sound(buildShell, 'sfx', 0.5, 6),
  pump:          sound(buildPump, 'sfx', 0.6, 6),
  switchWeapon:  sound(buildSwitch, 'sfx', 0.45, 5, { gap: 0.08 }),
  unlock:        sound(buildUnlock, 'ui', 0.55, 7, { gap: 0.2 }),
  grenadeThrow:  sound(buildGrenadeThrow, 'sfx', 0.5, 6, { gap: 0.1 }),
  grenadeBounce: sound(buildGrenadeBounce, 'sfx', 0.5, 4, { gap: 0.05, near: 2, far: 40 }),
  explosion:     sound(buildExplosion, 'sfx', 0.94, 10, {
    gap: 0.06, reverb: 0.9, near: 7, far: 150, floor: 0.1,
    demos: [{ size: 1, source: 'grenade' }, { size: 0.86, source: 'barrel' }, { size: 0.66, source: 'exploder' }],
  }),
  impact:        sound(buildImpact, 'sfx', 0.3, 1, { gap: 0.07, near: 2, far: 45, demos: [{ pitch: 1 }, { pitch: 1, ricochet: true }] }),
  barrelHit:     sound(buildBarrelHit, 'sfx', 0.5, 3, { gap: 0.06, reverb: 0.3, near: 3, far: 50 }),
  // zombies
  groan:         sound(buildVocal, 'voices', 0.6, 2, { gap: 0.25, reverb: 0.1, near: 2.5, far: 55, group: GROUP_ZOMBIE, demos: TYPE_DEMOS('groan') }),
  snarl:         sound(buildVocal, 'voices', 0.8, 5, { gap: 0.1, reverb: 0.08, near: 3, far: 45, floor: 0.25, group: GROUP_ZOMBIE, demos: TYPE_DEMOS('snarl') }),
  deathCry:      sound(buildVocal, 'voices', 0.65, 3, { gap: 0.1, reverb: 0.1, near: 3, far: 45, group: GROUP_ZOMBIE, demos: TYPE_DEMOS('death') }),
  fuse:          sound(buildFuse, 'voices', 0.8, 7, { gap: 0.1, near: 4, far: 50, floor: 0.3, group: GROUP_ZOMBIE, demos: [{ dur: 0.55 }] }),
  bossRoar:      sound(buildVocal, 'voices', 0.9, 10, { gap: 0.5, reverb: 0.3, near: 10, far: 160, floor: 0.55, group: GROUP_ZOMBIE, demos: [{ voice: VOICES.boss.groan, pitch: 1, len: 1.1 }] }),
  bossTelegraph: sound(buildTelegraph, 'voices', 0.85, 9, {
    gap: 0.2, reverb: 0.2, near: 8, far: 120, floor: 0.45, group: GROUP_ZOMBIE,
    demos: [{ kind: 'charge', dur: 0.9 }, { kind: 'slam', dur: 0.75 }],
  }),
  bossSlam:      sound(buildSlam, 'sfx', 0.88, 10, { gap: 0.2, reverb: 0.8, near: 8, far: 140, floor: 0.4 }),
  spawnDirt:     sound(buildSpawnDirt, 'sfx', 0.7, 1, { gap: 0.12, near: 14, far: 60 }),
  hit:           sound(buildHit, 'sfx', 0.5, 4, { gap: 0.045, near: 4, far: 60, floor: 0.35 }),
  headshot:      sound(buildHeadshot, 'sfx', 0.75, 6, { gap: 0.05, reverb: 0.3, near: 4, far: 70, floor: 0.5 }),
  killConfirm:   sound(buildKillConfirm, 'ui', 0.26, 5, { gap: 0.07, demos: [{ headshot: false }, { headshot: true }] }),
  spit:          sound(buildSpit, 'sfx', 0.5, 4, { gap: 0.1, near: 4, far: 45 }),
  acidSplash:    sound(buildAcidSplash, 'sfx', 0.5, 4, { gap: 0.1, near: 3, far: 40 }),
  // player
  hurt:          sound(buildHurt, 'ui', 0.6, 8, { gap: 0.12, demos: [{ hard: 0.5, pitch: 1 }] }),
  acidBurn:      sound(buildAcidBurn, 'ui', 0.5, 7, { gap: 0.15 }),
  heal:          sound(buildHeal, 'ui', 0.3, 4, { gap: 0.3 }),
  playerDeath:   sound(buildPlayerDeath, 'ui', 0.94, 10),
  heartbeat:     sound(buildHeartbeat, 'ui', 0.6, 7, { gap: 0.2, demos: [{ level: 1, tight: 0.5 }] }),
  step:          sound(buildStep, 'sfx', 0.6, 2, { gap: 0.08, demos: [{ pitch: 1, sprint: false }, { pitch: 1, sprint: true }] }),
  jump:          sound(buildJump, 'sfx', 0.45, 2, { gap: 0.1 }),
  land:          sound(buildLand, 'sfx', 0.5, 3, { gap: 0.1, demos: [{ force: 0.6 }] }),
  // pickups, power-ups, interface
  pickup:        sound(buildPickup, 'ui', 0.42, 6, { gap: 0.05, demos: Object.keys(PICKUP_TUNES).map((kind) => ({ kind })) }),
  drop:          sound(buildDrop, 'sfx', 0.25, 1, { gap: 0.1, near: 2, far: 30 }),
  crateDrop:     sound(buildCrateDrop, 'sfx', 0.5, 5, { reverb: 0.6, near: 10, far: 150, floor: 0.3 }),
  powerStart:    sound(buildPowerStart, 'ui', 0.42, 6, { gap: 0.2, demos: [{ kind: 'double' }, { kind: 'infinite' }] }),
  powerEnd:      sound(buildPowerEnd, 'ui', 0.42, 6, { gap: 0.2 }),
  waveStart:     sound(buildWaveStart, 'music', 0.9, 9, { reverb: 0.25, demos: [{ boss: false }, { boss: true }] }),
  waveClear:     sound(buildWaveClear, 'music', 0.75, 9, { reverb: 0.3 }),
  countdown:     sound(buildCountdown, 'ui', 0.38, 7, { demos: [{ final: false }, { final: true }] }),
  gameOver:      sound(buildGameOver, 'music', 0.9, 10, { reverb: 0.3 }),
  uiClick:       sound(buildUiClick, 'ui', 0.35, 8, { gap: 0.05, keep: true }),
  // ambient and music events
  creak:         sound(buildCreak, 'ambient', 0.3, 1, { reverb: 0.6 }),
  pulse:         sound(buildPulse, 'music', 0.24, 5, { group: GROUP_MUSIC, demos: [{ f: 73.42, level: 1 }] }),
  pluck:         sound(buildPluck, 'music', 0.27, 5, { group: GROUP_MUSIC, demos: [{ f: 73.42, level: 1 }] }),
  bell:          sound(buildBell, 'music', 0.14, 5, { reverb: 0.5, group: GROUP_MUSIC, demos: [{ f: 587.33, level: 1 }] }),
  stab:          sound(buildStab, 'music', 0.4, 5, { reverb: 0.25, group: GROUP_MUSIC, demos: [{ f: 146.83 }] }),
  // The Road by Night: played only through audio.road (below), never by the wave game. Bus 'road' is
  // the mode's own bus for what the player's own body and hands sound like; it exists while a run is on.
  // No priority reaches a gun's 9: a cue can never take a shot's voice. follow: a long cue that is
  // placed again every frame, so that it stays where it is while the listener turns.
  tideWarning:   sound(buildTideWarning, 'road', 0.8, 8, { near: 60, far: 200, follow: true, demos: [{ seconds: 3 }] }),
  roadCreak:     sound(buildCreak, 'ambient', 0.4, 1, { gap: 2, reverb: 0.7, demos: [{ pitch: 0.7 }] }),
  shutterWork:   sound(buildShutterWork, 'sfx', 0.7, 6, { near: 4, far: 45, floor: 0.3, demos: [{ seconds: 3 }] }),
  shutterStop:   sound(buildShutterStop, 'sfx', 0.7, 6, { reverb: 0.3, near: 4, far: 50, floor: 0.3 }),
  shutterClose:  sound(buildShutterClose, 'sfx', 0.75, 7, { reverb: 0.5, near: 5, far: 60, floor: 0.5 }),
  gateSwitch:    sound(buildGateSwitch, 'sfx', 0.7, 6, { near: 3, far: 40, floor: 0.4 }),
  gateMotor:     sound(buildGateMotor, 'sfx', 0.6, 6, { reverb: 0.15, near: 6, far: 70, floor: 0.2, follow: true, demos: [{ seconds: 1.5 }] }),
  gateStop:      sound(buildGateStop, 'sfx', 0.7, 5, { reverb: 0.3, near: 6, far: 70, floor: 0.2 }),
  gateOpen:      sound(buildGateOpen, 'sfx', 0.7, 6, { reverb: 0.3, near: 6, far: 80, floor: 0.3 }),
  // The Route 13 bus: heard from anywhere in the yard, and in the hall behind it. The idle and the way out
  // are held for as long as the engine runs (src/campaign/sound.js), and go with the bus.
  busTry:        sound(buildBusTry, 'sfx', 0.62, 7, { reverb: 0.25, near: 8, far: 110, floor: 0.35, demos: [{ hope: 0 }, { hope: 1 }] }),
  busCatch:      sound(buildBusCatch, 'sfx', 0.45, 7, { reverb: 0.25, near: 8, far: 110, floor: 0.35 }),
  busIdle:       sound(buildBusIdle, 'sfx', 0.26, 6, { near: 6, far: 90, floor: 0.16, follow: true, demos: [{ seconds: 6 }] }),
  busDoor:       sound(buildBusDoor, 'sfx', 0.6, 6, { reverb: 0.15, near: 4, far: 50, floor: 0.3, demos: [{ open: true }, { open: false }] }),
  busLeave:      sound(buildBusLeave, 'sfx', 0.42, 7, { reverb: 0.2, near: 9, far: 130, floor: 0.12, follow: true, demos: [{ seconds: 9 }] }),
  notice:        sound(buildNotice, 'sfx', 0.45, 7, { reverb: 0.5, near: 12, far: 110, floor: 0.2, follow: true, demos: [{ seconds: 6 }] }),
  speakerHit:    sound(buildSpeakerHit, 'sfx', 0.6, 4, { gap: 0.08, near: 12, far: 110, floor: 0.2 }),
  speakerDie:    sound(buildSpeakerDie, 'sfx', 0.8, 7, { reverb: 0.4, near: 12, far: 110, floor: 0.3 }),
  healWork:      sound(buildHealWork, 'road', 0.7, 4, { demos: [{ seconds: 3 }] }),
  healDone:      sound(buildHealDone, 'road', 0.7, 4),
  dullTick:      sound(buildDullTick, 'road', 0.55, 3, { gap: 0.15 }),
  fall:          sound(buildFall, 'road', 0.8, 7),
  standUp:       sound(buildStandUp, 'road', 0.7, 5),
  barOut:        sound(buildBarOut, 'road', 0.6, 6),
  checkpoint:    sound(buildCheckpoint, 'road', 0.4, 5),
  take:          sound(buildTake, 'road', 0.8, 5, { gap: 0.05, demos: [{ kind: 'box' }, { kind: 'ammo' }, { kind: 'grenade' }] }),
  wakeStart:     sound(buildWakeStart, 'voices', 0.6, 5, { gap: 0.25, reverb: 0.1, near: 3, far: 50, floor: 0.2, demos: [{ type: 'walker' }, { type: 'runner' }] }),
  // The Mole's (src/campaign/sound.js): its heap is heard coming from where it is, and the ground under somebody's
  // feet over all but a gun: whoever does not look down hears it.
  moleDig:       sound(buildMoleDig, 'sfx', 0.36, 4, { near: 4, far: 40, floor: 0.12, follow: true, demos: [{ seconds: 3 }] }),
  moleCrack:     sound(buildMoleCrack, 'sfx', 0.62, 8, { near: 5, far: 55, floor: 0.3, demos: [{ seconds: 1 }] }),
  moleGrab:      sound(buildMoleGrab, 'sfx', 0.7, 8, { reverb: 0.15, near: 5, far: 60, floor: 0.3 }),
  moleUp:        sound(buildMoleUp, 'sfx', 0.7, 6, { reverb: 0.15, near: 5, far: 60, floor: 0.25 }),
  moleHold:      sound(buildMoleHold, 'voices', 0.5, 4, { near: 4, far: 50, floor: 0.2, demos: [{ seconds: 3 }] }),
  moleOff:       sound(buildMoleOff, 'voices', 0.6, 6, { near: 4, far: 50, floor: 0.2, demos: [{ kick: true }, { kick: false }] }),
  // The Gong-Beater's: a stroke is as loud 60 m off as it needs to be to be heard, and no quieter anywhere.
  // Each stroke takes the place of the one before it (src/campaign/sound.js), so it never holds two voices.
  gong:          sound(buildGong, 'sfx', 0.42, 5, { reverb: 0.5, near: 14, far: 200, floor: 0.5, demos: [{ hard: false }] }),
  gongAlarm:     sound(buildGong, 'sfx', 0.52, 7, { reverb: 0.5, near: 16, far: 200, floor: 0.5, demos: [{ hard: true }] }),
  gongBrass:     sound(buildGongBrass, 'sfx', 0.6, 5, { gap: 0.05, reverb: 0.3, near: 8, far: 90, floor: 0.3 }),
  gongLook:      sound(buildGongLook, 'sfx', 1.1, 6, { reverb: 0.2, near: 8, far: 60, floor: 0.4 }),
  // The Lamp-Snuffer at a lamp, and the fuse box that lights them again: each from where it is.
  lampHook:      sound(buildLampHook, 'sfx', 0.6, 5, { reverb: 0.3, near: 6, far: 60, floor: 0, follow: true, demos: [{ seconds: 1.5 }] }),
  lampOut:       sound(buildLampOut, 'sfx', 0.75, 6, { reverb: 0.35, near: 8, far: 70, floor: 0.1 }),
  fuseWork:      sound(buildFuseWork, 'sfx', 0.6, 6, { near: 3, far: 35, floor: 0.3, demos: [{ seconds: 4 }] }),
  fuseOn:        sound(buildFuseOn, 'sfx', 0.75, 6, { reverb: 0.3, near: 4, far: 60, floor: 0.3 }),
  lampLit:       sound(buildLampLit, 'sfx', 0.6, 4, { gap: 0.1, reverb: 0.25, near: 8, far: 70, floor: 0.1 }),
  // The companions' guns, played only through audio.road.gun (below): the player's own three
  // sounds, heard from where the companion stands and at CONFIG.campaign.squad.sound.gain of
  // their level, so the gun in the player's hands is always the loudest. A companion holds at
  // most `voicesEach` voices; their priority is under a gun's 9, so the player's shot takes a
  // companion's voice and never the other way round.
  squadSmg:      sound(buildSmg, 'sfx', 0.95, 5, { reverb: 0.4, near: 5, far: 95, demos: [{ pitch: 1 }] }),
  squadRifle:    sound(buildRifle, 'sfx', 0.92, 5, { reverb: 0.5, near: 5, far: 95, demos: [{ pitch: 1 }] }),
  squadShotgun:  sound(buildShotgun, 'sfx', 0.94, 5, { reverb: 0.8, near: 5, far: 95, demos: [{ pitch: 1 }] }),
  squadReload:   sound(buildMagIn, 'sfx', 0.55, 3, { near: 2, far: 28, demos: [{ pitch: 1 }] }),
  // The chapter before the sheet (src/campaign/film.js). long: it sounds until it is stopped, and is no cue: such
  // voices have a cap of their own (ROAD_LONG_VOICES) and no cue takes their place. air: the metres in which the air
  // takes the edge off a sound, where that is not the 24 of everything else: a horn is made to carry, and the tune
  // is to be known for a tune at the bus, 390 m from it. Its level there, and at 300 m, is a sixth of what it is on the ground.
  filmTune:      sound(buildFilmTune, 'sfx', 0.085, 8, { long: true, near: 22, far: 700, floor: 1 / 6, air: 170, follow: true, demos: [{ strain: 'walk' }, { strain: 'walk2' }, { strain: 'fire' }, { strain: 'title' }, { strain: 'last' }] }),
  filmShot:      sound(buildFilmShot, 'sfx', 0.14, 6, { near: 22, far: 700, floor: 0.3, air: 170 }),
  filmTone:      sound(buildFilmTone, 'sfx', 0.11, 7, { near: 22, far: 700, floor: 1 / 6, air: 170, demos: [{}, { last: true }] }),
  crickets:      sound(buildRound, 'sfx', 0.35, 8, { long: true, demos: [{ tape: 'crickets' }] }),
  genRun:        sound(buildRound, 'sfx', 0.38, 8, { long: true, near: 4, far: 95, air: 45, follow: true, demos: [{ tape: 'diesel' }] }),
  genCough:      sound(buildGenCough, 'sfx', 0.4, 7, { reverb: 0.1, near: 5, far: 100, floor: 0.2, air: 45, demos: [{ seconds: 3 }] }),
  genWork:       sound(buildGenWork, 'sfx', 0.55, 6, { near: 3, far: 40, floor: 0.12, demos: [{ seconds: 3 }] }),
  genCatch:      sound(buildGenCatch, 'sfx', 0.42, 7, { reverb: 0.1, near: 5, far: 110, floor: 0.25, air: 45 }),
  projector:     sound(buildRound, 'sfx', 0.3, 8, { long: true, near: 1.5, far: 24, follow: true, demos: [{ tape: 'projector' }, { tape: 'flap' }] }),
  reelWork:      sound(buildReelWork, 'sfx', 0.6, 6, { near: 3, far: 30, floor: 0.15, demos: [{ seconds: 3 }] }),
  crowdTurn:     sound(buildCrowdTurn, 'voices', 0.34, 6, { gap: 1, reverb: 0.25, near: 6, far: 90, floor: 0.25, demos: [{ n: 4 }] }),
  lastGroan:     sound(buildLastGroan, 'voices', 0.34, 3, { gap: 0.1, reverb: 0.2, near: 3, far: 48, demos: [{ type: 'walker' }, { type: 'runner' }] }),
  nearBreath:    sound(buildNearBreath, 'voices', 0.5, 6, { gap: 0.8, near: 2, far: 12 }),
  ownBreath:     sound(buildOwnBreath, 'road', 0.42, 7),
  shedHands:     sound(buildShedHands, 'sfx', 0.34, 3, { gap: 0.12, near: 1.8, far: 13 }),
  shedTurn:      sound(buildShedTurn, 'sfx', 0.42, 3, { gap: 0.6, near: 3, far: 26, demos: [{ n: 4 }] }),
  leaves:        sound(buildLeaves, 'road', 0.16, 1, { gap: 0.25 }),
  storeDoor:     sound(buildStoreDoor, 'sfx', 0.62, 7, { reverb: 0.3, near: 6, far: 90, floor: 0.3, demos: [{ share: 'line' }, { share: 'hand' }, { share: 'open', seconds: 0.9 }] }),
  // The scene the chapter ends with (src/campaign/storeout.js), heard from where it is looked at.
  knock:         sound(buildKnock, 'sfx', 0.62, 7, { reverb: 0.4, demos: [{ n: 4 }] }),
  voice:         sound(buildVoice, 'voices', 0.3, 5, { reverb: 0.12, near: 4, far: 60, floor: 0.4, demos: [{ n: 5 }, { n: 4, wall: true }] }),
  lampOil:       sound(buildLampOil, 'sfx', 0.6, 6, { reverb: 0.15 }),
};

const SOUND_COUNT = (() => {
  let n = 0;
  for (const id in SOUNDS) {
    SOUNDS[id].id = id;
    SOUNDS[id].index = n++;
  }
  return n;
})();

const S = SOUNDS;

// =========================================================================================
// Ambient bed: wind with slow gusts, a distant drone, and the murmur of the horde
// =========================================================================================

/**
 * Starts the looping night ambience into `dest`. Everything is modulated by audio-rate LFO
 * nodes, so nothing needs per-frame attention.
 * @returns {{ setHorde(level: number): void, stop(): void }}
 */
export function createAmbientBed(ac, dest) {
  const nodes = [];
  const t = ac.currentTime;
  let murmurGain = null;
  let murmurLevel = 0;

  const outer = sink;
  sink = nodes;
  try {
    const lfo = (rate) => mkOsc(ac, 'sine', rate, t, 0);
    const drive = (source, amount, param) => {
      const depth = mkGain(ac, amount);
      source.connect(depth);
      depth.connect(param);
    };
    // Two LFOs at unrelated rates: their sum never quite repeats, which reads as gusts.
    const gustA = lfo(0.071);
    const gustB = lfo(0.113);
    const drift = lfo(0.047);

    // wind body
    const wind = mkNoise(ac, 'pink', t, 0);
    const body = mkFilter(ac, 'bandpass', 430, 0.5);
    const bodyGain = mkGain(ac, 0.16);
    drive(gustA, 150, body.frequency);
    drive(gustB, 90, body.frequency);
    drive(gustA, 0.075, bodyGain.gain);
    drive(gustB, 0.05, bodyGain.gain);
    wind.connect(body);
    body.connect(bodyGain);
    bodyGain.connect(dest);

    // thin whistle that only shows in the stronger gusts
    const whistle = mkFilter(ac, 'bandpass', 1150, 9);
    const whistleGain = mkGain(ac, 0.03);
    drive(drift, 260, whistle.frequency);
    drive(gustB, 0.025, whistleGain.gain);
    wind.connect(whistle);
    whistle.connect(whistleGain);
    whistleGain.connect(dest);

    // low rumble of the open night
    const rumble = mkNoise(ac, 'brown', t, 0);
    const rumbleLow = mkFilter(ac, 'lowpass', 130, 0.5);
    const rumbleGain = mkGain(ac, 0.1);
    rumble.connect(rumbleLow);
    rumbleLow.connect(rumbleGain);
    rumbleGain.connect(dest);

    // distant drone: two sines a fraction of a hertz apart beat slowly against each other
    const droneGain = mkGain(ac, 0.02);
    mkOsc(ac, 'sine', 55, t, 0).connect(droneGain);
    mkOsc(ac, 'sine', 55.6, t, 0).connect(droneGain);
    mkOsc(ac, 'triangle', 82.6, t, 0).connect(droneGain);
    drive(drift, 0.008, droneGain.gain);
    droneGain.connect(dest);

    // horde murmur: noise through two wandering vowel formants, raised with the size of the horde
    murmurGain = mkGain(ac, 0);
    const formantA = mkFilter(ac, 'bandpass', 270, 5);
    const formantB = mkFilter(ac, 'bandpass', 640, 6);
    drive(gustB, 45, formantA.frequency);
    drive(drift, 120, formantB.frequency);
    const formantBGain = mkGain(ac, 0.6);
    rumble.connect(formantA);
    rumble.connect(formantB);
    formantA.connect(murmurGain);
    formantB.connect(formantBGain);
    formantBGain.connect(murmurGain);
    murmurGain.connect(dest);
  } finally {
    sink = outer;
  }

  return {
    /** level 0..1: how much of the arena is filled with zombies. */
    setHorde(level) {
      if (Math.abs(level - murmurLevel) < 0.03) return;
      murmurLevel = level;
      murmurGain.gain.setTargetAtTime(level * 0.9, ac.currentTime, 0.6);
    },
    stop() {
      stopNodes(nodes);
    },
  };
}

function stopNodes(nodes) {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node.stop) {
      try { node.stop(); } catch { /* already stopped */ }
    }
    node.disconnect();
  }
  nodes.length = 0;
}

// =========================================================================================
// Music bed: generative low tension in D (phrygian colour), three tiers that cross-fade
// =========================================================================================

const D2 = 73.42;
const WAVE_NOTES = [D2, D2, 87.31, D2, D2, 77.78, D2, 65.41];             // off-beat plucks, one per beat
const BOSS_NOTES = [D2, D2, 87.31, D2, 103.83, D2, 98.0, 77.78];          // eighth-note ostinato (tritone on 5)
const BELL_NOTES = [587.33, 698.46, 880.0, 622.25, 830.61, 554.37, 1174.66, 466.16];
const PULSE_ACCENTS = [1, 0.55, 0.8, 0.55];

/**
 * beat: seconds per scheduler step (an eighth note). drone/pad/cluster: layer levels.
 * cutoff + open × intensity: the drone's low-pass. bells: [min, max] seconds between bell tones.
 */
const TIERS = {
  calm: { beat: 0.5,          drone: 0.42, cutoff: 260, open: 0,   pad: 0.75, cluster: 0,    bells: [7, 15] },
  wave: { beat: 60 / 76 / 2,  drone: 0.52, cutoff: 320, open: 500, pad: 0.26, cluster: 0.75, bells: [5, 11] },
  boss: { beat: 60 / 132 / 2, drone: 0.68, cutoff: 750, open: 300, pad: 0,    cluster: 0.75, bells: [0, 0] },
  over: { beat: 0.5,          drone: 0.52, cutoff: 180, open: 0,   pad: 0.19, cluster: 0,    bells: [9, 17] },
  // A campaign run has a bed of its own (createRoadBed): the music holds its breath until the run is over or left.
  road: { beat: 0.5,          drone: 0,    cutoff: 180, open: 0,   pad: 0,    cluster: 0,    bells: [0, 0] },
};

/**
 * Starts the music layers into `dest`.
 * @param {(def: SoundDef, t0: number, params: object) => void} [playNote]  how scheduled notes are
 *   played; the live system passes its voice manager, the default renders straight into `dest`.
 * @returns {{ setTier(name: string, instant?: boolean): void, setIntensity(x: number): void,
 *             advance(horizon: number): void, stop(): void }}
 */
export function createMusicBed(ac, dest, playNote) {
  const nodes = [];
  const t = ac.currentTime;
  const emit = playNote || ((def, t0, params) => {
    const level = ac.createGain();
    level.gain.value = def.gain;
    level.connect(dest);
    def.build(ac, level, t0, params);
  });
  let droneGain = null;
  let droneTone = null;
  let padGain = null;
  let clusterGain = null;

  const outer = sink;
  sink = nodes;
  try {
    const voice = (type, freq, detune, level, target) => {
      const osc = mkOsc(ac, type, freq, t, 0);
      osc.detune.value = detune;
      const gain = mkGain(ac, level);
      osc.connect(gain);
      gain.connect(target);
      return gain;
    };
    const lfo = (rate, amount, param) => {
      const depth = mkGain(ac, amount);
      mkOsc(ac, 'sine', rate, t, 0).connect(depth);
      depth.connect(param);
    };

    // drone: detuned saws on D2 with an octave, a fifth and a sub, behind a slowly breathing low-pass
    droneTone = mkFilter(ac, 'lowpass', 190, 0.9);
    droneGain = mkGain(ac, 0);
    droneTone.connect(droneGain);
    droneGain.connect(dest);
    voice('sawtooth', D2, -6, 0.1, droneTone);
    voice('sawtooth', D2, 7, 0.1, droneTone);
    voice('sawtooth', D2 * 2, -4, 0.035, droneTone);
    voice('triangle', D2 * 1.5, 2, 0.06, droneTone);
    voice('sine', D2 / 2, 0, 0.05, droneTone);
    lfo(0.06, 45, droneTone.frequency);

    // pad: D minor add 9, each note with its own slow tremolo so the chord shimmers
    const padTone = mkFilter(ac, 'lowpass', 1300, 0.5);
    padGain = mkGain(ac, 0);
    padTone.connect(padGain);
    padGain.connect(dest);
    lfo(0.11, 0.012, voice('sine', 293.66, 0, 0.02, padTone).gain);
    lfo(0.16, 0.01, voice('sine', 349.23, 4, 0.017, padTone).gain);
    lfo(0.21, 0.01, voice('triangle', 440.0, -3, 0.015, padTone).gain);
    lfo(0.09, 0.007, voice('sine', 659.25, 5, 0.01, padTone).gain);

    // tension cluster: A4 against B♭4 and E♭5, band-passed, with a nervous tremolo
    const clusterTone = mkFilter(ac, 'bandpass', 1500, 0.9);
    const tremolo = mkGain(ac, 0.65);
    clusterGain = mkGain(ac, 0);
    clusterTone.connect(tremolo);
    tremolo.connect(clusterGain);
    clusterGain.connect(dest);
    lfo(5.3, 0.35, tremolo.gain);
    voice('sawtooth', 440.0, -5, 0.035, clusterTone);
    voice('sawtooth', 466.16, 6, 0.035, clusterTone);
    voice('sawtooth', 622.25, 0, 0.025, clusterTone);
  } finally {
    sink = outer;
  }

  let tier = '';
  let intensity = 0;
  let applied = -1;                    // intensity last written to the graph
  let step = 0;
  let nextStep = t + 0.1;
  let nextBell = t + 3 + Math.random() * 5;
  const note = { f: 0, level: 0 };     // scratch params: builders read them synchronously

  function fade(param, value, seconds) {
    const now = ac.currentTime;
    if (seconds > 0) param.setTargetAtTime(value, now, seconds);
    else param.setValueAtTime(value, now);
  }

  function apply(seconds) {
    const T = TIERS[tier];
    const i = tier === 'boss' ? Math.max(intensity, 0.85) : intensity;
    applied = intensity;
    fade(droneGain.gain, T.drone, seconds);
    fade(droneTone.frequency, T.cutoff + T.open * i, seconds);
    fade(padGain.gain, T.pad, seconds);
    fade(clusterGain.gain, T.cluster * smoothstep(0.4, 1, i), seconds);
  }

  function play(def, time, f, level) {
    note.f = f;
    note.level = level;
    emit(def, time, note);
  }

  function scheduleStep(time) {
    const i = intensity;
    if (tier === 'wave') {
      if ((step & 1) === 0) {
        play(S.pulse, time, D2, PULSE_ACCENTS[(step >> 1) & 3] * (0.6 + 0.4 * i));
      } else if (i > 0.3) {
        play(S.pluck, time, WAVE_NOTES[(step >> 1) & 7], 0.35 + 0.65 * clamp01((i - 0.3) / 0.5));
      }
    } else if (tier === 'boss') {
      play(S.pluck, time, BOSS_NOTES[step & 7], (step & 3) === 0 ? 1 : 0.7);
      if ((step & 1) === 0) play(S.pulse, time, D2, (step & 7) === 0 ? 1 : 0.8);
      if ((step & 31) === 0) play(S.stab, time, D2 * 2, 1);
    }
    const bells = TIERS[tier].bells;
    if (time >= nextBell && bells[1] > 0) {
      const f = BELL_NOTES[Math.floor(Math.random() * BELL_NOTES.length)];
      play(S.bell, time, tier === 'over' ? f / 2 : f, 0.6 + 0.4 * Math.random());
      nextBell = time + lerp(bells[0], bells[1], Math.random());
    }
  }

  return {
    /** name: 'calm' | 'wave' | 'boss' | 'over'. `instant` skips the cross-fade. */
    setTier(name, instant) {
      if (name === tier || !TIERS[name]) return;
      tier = name;
      step = 0;                        // patterns restart on their downbeat
      apply(instant ? 0 : 1.1);
    },
    /** 0..1, how hard the current wave presses. Cheap to call every frame. */
    setIntensity(x) {
      intensity = x;
      if (tier && Math.abs(x - applied) > 0.04) apply(0.6);
    },
    /** Schedule notes up to `horizon` (audio-clock seconds). */
    advance(horizon) {
      if (!tier) return;
      const now = ac.currentTime;
      if (nextStep < now) nextStep = now + 0.03;     // fell behind (pause, hidden tab): skip, never burst
      const beat = TIERS[tier].beat;
      for (let n = 0; nextStep < horizon && n < 512; n++) {
        scheduleStep(nextStep);
        nextStep += beat;
        step++;
      }
    },
    stop() {
      stopNodes(nodes);
    },
  };
}

// =========================================================================================
// The road's bed: what a campaign run sounds like between its cues (design 7.5)
// =========================================================================================

/**
 * The beds of the second game, by the director's state. Two voices make all of them:
 *   hum    what a light sounds like: a buzz at 100 Hz, twice the mains, behind a low-pass. `cut`
 *          is that low-pass: low for a street lamp heard from the road, high for the tube over
 *          one's head in the room before the first shutter
 *   drone  46 Hz and its octave behind a low-pass that `open` sets; `pulse` is how deep a slow
 *          swell goes into it (the hold)
 * `wind` is no voice of the bed: it is how much of the night's own ambience (the wave game's
 * wind, which sounds in every game) is let through. None in the room, none once the last shutter
 * is down; between the houses of the road less than on the open ground of the arena, and less
 * again when the drone is there: the wind drops as the dread comes.
 * The levels are set by measurement (tools/sound-render.mjs): no bed, the wind in it, comes
 * nearer than 12 dB to a pistol shot, and the Dread bed stays 6 dB and more under a tide's warning.
 */
export const ROAD_BEDS = {
  none:  { hum: 0,    cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 1 },
  shut:  { hum: 0,    cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 0 },
  room:  { hum: 0.32, cut: 1700, drone: 0,    open: 110, pulse: 0,    wind: 0 },
  quiet: { hum: 0.34, cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 0.55 },
  dread: { hum: 0.2,  cut: 300,  drone: 0.38, open: 150, pulse: 0,    wind: 0.35 },
  tide:  { hum: 0.1,  cut: 300,  drone: 0.44, open: 640, pulse: 0,    wind: 0.35 },
  lull:  { hum: 0.3,  cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 0.55 },
  hold:  { hum: 0.1,  cut: 300,  drone: 0.3,  open: 330, pulse: 0.55, wind: 0.35 },
  // The chapter before the sheet, where no lamp hangs over the road: the open country while the film plays, a room
  // there under its bulbs, the dark, and the 1.2 s in which the film has ended and nothing is heard at all.
  field: { hum: 0,    cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 0.2 },
  indoors: { hum: 0.16, cut: 700, drone: 0,   open: 110, pulse: 0,    wind: 0.1 },
  night: { hum: 0,    cut: 300,  drone: 0.44, open: 640, pulse: 0,    wind: 0.35 },
  hush:  { hum: 0,    cut: 300,  drone: 0,    open: 110, pulse: 0,    wind: 0 },
};
const ROAD_DRONE = 46;           // Hz
const ROAD_PULSE = 0.42;         // Hz: the hold's swell

/**
 * Starts the two voices of the road's bed into `dest`, both silent until set() names a bed.
 * Like the ambient bed it needs no attention between changes: a change is a handful of
 * parameters gliding to their new values.
 * @returns {{ set(name: string, seconds?: number): boolean, stop(): void, nodes: AudioNode[] }}
 *   set: cross over to that bed of ROAD_BEDS in about `seconds` (2 when left out; 0 at once);
 *   false for a name the table does not have. nodes: every node of the bed, for an owner that
 *   frees them itself.
 */
export function createRoadBed(ac, dest) {
  const nodes = [];
  const t = ac.currentTime;
  let humTone = null;
  let humGain = null;
  let droneTone = null;
  let droneGain = null;
  let pulseDepth = null;

  const outer = sink;
  sink = nodes;
  try {
    // voice 1, the hum: a saw holds every harmonic of 100 Hz; the low-pass decides how many are heard
    humTone = mkFilter(ac, 'lowpass', 300, 1.1);
    humGain = mkGain(ac, 0);
    const buzz = mkOsc(ac, 'sawtooth', 100, t, 0);
    const flutter = mkGain(ac, 0.6);
    const waver = mkOsc(ac, 'sine', 0.37, t, 0);
    const waverDepth = mkGain(ac, 0.085);
    waver.connect(waverDepth);
    waverDepth.connect(flutter.gain);
    buzz.connect(humTone);
    humTone.connect(flutter);
    flutter.connect(humGain);
    humGain.connect(dest);

    // voice 2, the drone: two saws a third of a hertz apart, one half as strong as the other so that
    // they shimmer against each other and never cancel, and a triangle on the octave
    droneTone = mkFilter(ac, 'lowpass', 110, 0.9);
    const swellGain = mkGain(ac, 1);
    droneGain = mkGain(ac, 0);
    const voice = (type, freq, level) => {
      const gain = mkGain(ac, level);
      mkOsc(ac, type, freq, t, 0).connect(gain);
      gain.connect(droneTone);
    };
    voice('sawtooth', ROAD_DRONE, 0.32);
    voice('sawtooth', ROAD_DRONE + 0.33, 0.14);
    voice('triangle', ROAD_DRONE * 2 + 0.2, 0.2);
    pulseDepth = mkGain(ac, 0);
    mkOsc(ac, 'sine', ROAD_PULSE, t, 0).connect(pulseDepth);
    pulseDepth.connect(swellGain.gain);
    droneTone.connect(swellGain);
    swellGain.connect(droneGain);
    droneGain.connect(dest);
  } finally {
    sink = outer;
  }

  function glideTo(param, value, tau) {
    const now = ac.currentTime;
    if (tau > 0) param.setTargetAtTime(value, now, tau);
    else param.setValueAtTime(value, now);
  }

  return {
    nodes,
    set(name, seconds) {
      const B = ROAD_BEDS[name];
      if (!B) return false;
      const tau = (seconds === undefined ? 2 : seconds) / 3;     // 95 % of the way after `seconds`
      glideTo(humGain.gain, B.hum, tau);
      glideTo(humTone.frequency, B.cut, tau);
      glideTo(droneGain.gain, B.drone, tau);
      glideTo(droneTone.frequency, B.open, tau);
      glideTo(pulseDepth.gain, B.pulse, tau);
      return true;
    },
    stop() {
      stopNodes(nodes);
    },
  };
}

// =========================================================================================
// Master chain
// =========================================================================================

const LIMITER_THRESHOLD_DB = -9;
const LIMITER_RATIO = 14;
/** Gain after the compressor (which adds its own make-up gain); also see softClipCurve(). */
const LIMITER_TRIM = 1;

let clipCurve = null;

/**
 * Transfer curve for the final WaveShaper. The stage before it halves the signal so that
 * inputs up to ±2 fit the shaper's ±1 domain: linear up to 0.75, then a smooth knee that
 * approaches (and never exceeds) full scale.
 */
function softClipCurve() {
  if (clipCurve) return clipCurve;
  const n = 2049;
  clipCurve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(y);
    clipCurve[i] = a <= 0.75 ? y : Math.sign(y) * (0.75 + 0.25 * Math.tanh((a - 0.75) / 0.25));
  }
  return clipCurve;
}

/**
 * master gain → limiter → trim → soft clip → dest.
 * @returns {{ master: GainNode, limiter: DynamicsCompressorNode }}
 */
export function createMasterChain(ac, dest) {
  const master = ac.createGain();
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = LIMITER_THRESHOLD_DB;
  limiter.knee.value = 6;
  limiter.ratio.value = LIMITER_RATIO;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.13;
  const trim = ac.createGain();
  trim.gain.value = LIMITER_TRIM * 0.5;
  const clip = ac.createWaveShaper();
  clip.curve = softClipCurve();
  master.connect(limiter);
  limiter.connect(trim);
  trim.connect(clip);
  clip.connect(dest);
  return { master, limiter };
}

// =========================================================================================
// The audio system
// =========================================================================================

/** Reload click timelines: fractions of the reload time at which each cue sounds (one per weapon, see test/weapons.test.js). */
export const RELOAD_CUES = {
  pistol:  { pitch: 1.2,  at: [0.1, 0.55, 0.84],             cue: ['magOut', 'magIn', 'rack'] },
  shotgun: { pitch: 0.9,  at: [0.08, 0.27, 0.46, 0.65, 0.85], cue: ['shell', 'shell', 'shell', 'shell', 'pump'] },
  rifle:   { pitch: 0.85, at: [0.1, 0.52, 0.82],             cue: ['magOut', 'magIn', 'rack'] },
  smg:     { pitch: 1.05, at: [0.2, 0.68, 0.84],             cue: ['magOut', 'magIn', 'rack'] },
  // In step with weapons.js: reloadBolt (bolt open, magazine out and in, bolt home) and reloadDrum (a
  // round pushed into each chamber, the drum turning on after each, a last detent).
  sniper:  { pitch: 0.8,  at: [0.04, 0.33, 0.57, 0.8],        cue: ['boltOpen', 'magOut', 'magIn', 'boltClose'] },
  launcher: { pitch: 0.75, at: [0.2, 0.27, 0.375, 0.445, 0.55, 0.62, 0.725, 0.795, 0.88],
    cue: ['shell', 'drum', 'shell', 'drum', 'shell', 'drum', 'shell', 'drum', 'magIn'] },
};

/**
 * @param {object} ctx  shared game context (see main.js). Reads ctx.events, ctx.camera, ctx.settings,
 *   ctx.state, ctx.config and — lazily, every frame — ctx.player and ctx.zombies.
 */
export function createAudio(ctx) {
  const events = ctx.events;

  /** @type {AudioContext|null} */
  let ac = null;
  let failed = false;            // audio unavailable or shut down: every method is a no-op
  let errors = 0;
  let grace = 0;                 // update() calls left for a just-unlocked context to start running
  let hasPanner = false;

  let master = null;
  let muffle = null;
  let reverbIn = null;
  let ambient = null;
  let music = null;
  const buses = { sfx: null, voices: null, ambient: null, music: null, ui: null };
  /** Gains that fade out while the game is paused: { node, level, rise } (rise = fade-in time constant at boot). */
  const faders = [];

  // ---- voices ---------------------------------------------------------------------------
  const voices = [];
  for (let i = 0; i < POOL_SIZE; i++) {
    voices.push({ busy: false, dying: false, end: 0, prio: 0, group: 0, keep: false, out: null, nodes: [] });
  }
  const live = [0, 0, 0];                               // sounding voices per group (fading ones excluded)
  const lastAt = new Float64Array(SOUND_COUNT).fill(-1e9);
  const stats = { voices: 0, nodes: 0, peakVoices: 0, played: 0, dropped: 0, stolen: 0, live };
  const place = { gain: 1, pan: 0, cutoff: 0, wet: 0 }; // scratch result of locate()

  // ---- game state mirrored from events ----------------------------------------------------
  let paused = false;
  let hidden = typeof document !== 'undefined' && document.hidden === true;   // tab in the background
  let hushed = false;            // hush(): something that is not the game has the page
  let idleTimer = 0;             // pending timeout that puts the context to sleep in the pause menu
  let asleep = false;            // suspend() was asked for in the pause menu; ac.state may not show it yet
  let uiQuietAt = 0;             // audio-clock time at which the last sound on the (never faded) ui bus ends
  let volumeClickAt = 0;         // audio-clock time of the pending volume sample click (0 = none)
  let over = false;              // the player died: music sinks to the drone
  let waveActive = false;
  let bossWave = false;
  let hordeLevel = 0;            // smoothed 0..1
  let beatTimer = 0;
  let stepSide = 1;
  let creakTimer = 6 + Math.random() * 10;
  let muffleAt = 20000;
  let reloadCues = null;
  let reloadIndex = 0;
  let reloadTime = 0;
  let reloadDur = 0;
  let roadOn = false;            // a campaign run has opened its sound (audio.road): the music is silent under its bed
  let heartHeld = false;         // … and beats the heart itself (the player is down: the bar sets the pace)
  const beatParams = { level: 1, tight: 0 };            // scratch params for timer-driven sounds
  const cueParams = { pitch: 1 };
  const creakParams = { pitch: 1, pan: 0 };

  // ---- failure handling -------------------------------------------------------------------

  function shutdown() {
    failed = true;
    asleep = false;
    cancelIdle();
    stopPreparing();
    const context = ac;
    ac = null;
    if (!context) return;
    try {
      if (ambient) ambient.stop();
      if (music) music.stop();
      for (let i = 0; i < voices.length; i++) if (voices[i].busy) release(voices[i]);
      const closing = context.close();
      if (closing && closing.catch) closing.catch(() => {});
    } catch { /* nothing left to clean up */ }
  }

  /** An unexpected exception: warn once, and give up on audio if they keep coming. */
  function report(err) {
    errors++;
    if (errors === 1) console.warn('[audio] sound error (audio keeps running)', err);
    if (errors >= MAX_ERRORS) {
      console.warn('[audio] too many errors, sound disabled');
      shutdown();
    }
  }

  // ---- graph ------------------------------------------------------------------------------

  /** Every write to the master gain goes through here, so a tab in the background stays silent whatever else changes. */
  function masterLevel() {
    const s = ctx.settings;
    if (hidden || hushed || (s && s.muted)) return 0;
    const v = s && typeof s.volume === 'number' ? clamp01(s.volume) : 0.8;
    return Math.pow(v, 1.5);       // perceptually even slider
  }

  function boot() {
    const Ctor = contextClass();
    if (!Ctor) { failed = true; return; }
    try {
      ac = new Ctor({ latencyHint: 'interactive' });
    } catch {
      ac = new Ctor();
    }
    const t = ac.currentTime;
    hasPanner = typeof ac.createStereoPanner === 'function';

    master = createMasterChain(ac, ac.destination).master;
    master.gain.value = masterLevel();

    muffle = ac.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = muffleAt;
    muffle.Q.value = 0.3;
    muffle.connect(master);

    for (const name in buses) {
      const bus = ac.createGain();
      bus.connect(name === 'music' || name === 'ui' ? master : muffle);
      buses[name] = bus;
      if (name === 'ui') {
        bus.gain.value = BUS_LEVEL.ui;
        continue;
      }
      // The beds fade in gently; the rest is simply there.
      bus.gain.value = 0;
      faders.push({ node: bus, level: BUS_LEVEL[name], rise: name === 'ambient' || name === 'music' ? 0.9 : 0.03 });
    }

    reverbIn = ac.createGain();
    const reverb = ac.createConvolver();
    reverb.normalize = false;                          // the impulse response is already scaled
    reverb.buffer = makeImpulseResponse(ac, REVERB_SECONDS);
    const reverbOut = ac.createGain();
    reverbOut.gain.value = 0;
    reverbIn.connect(reverb);
    reverb.connect(reverbOut);
    reverbOut.connect(muffle);
    faders.push({ node: reverbOut, level: REVERB_RETURN, rise: 0.03 });

    ambient = createAmbientBed(ac, buses.ambient);
    music = createMusicBed(ac, buses.music, playNote);
    music.setTier(currentTier(false), true);
    noiseBuffer(ac, 'white');                          // the last prepared buffer: the beds already took pink and brown
    stopPreparing();
    if (!paused) {
      for (let i = 0; i < faders.length; i++) faders[i].node.gain.setTargetAtTime(faders[i].level, t, faders[i].rise);
    }
  }

  /**
   * Create / resume the AudioContext. Must be called inside a user gesture; safe to call again.
   * Never throws: without WebAudio the whole system stays silent.
   */
  function unlock() {
    if (failed) return;
    try {
      if (!ac) boot();
      if (ac && (asleep || ac.state !== 'running')) {
        grace = START_GRACE_FRAMES;
        resumeContext();
      }
      if (ac && paused) armIdle();                     // a click in the pause menu woke the context: let it doze off again
    } catch (err) {
      console.warn('[audio] WebAudio unavailable, continuing without sound', err);
      shutdown();
    }
  }

  function resumeContext() {
    asleep = false;
    const resuming = ac.resume();
    if (resuming && resuming.catch) resuming.catch(() => {});
  }

  /**
   * The browser can stop a running context on its own (a phone call, an audio route change, a
   * refused first start) and only lets it restart inside a user gesture: any key, click or tap
   * during play is one. Unlike unlock() this grants no grace period, so input on a context that
   * stays blocked never queues sounds. In the pause menu the context sleeps on purpose.
   */
  function wake(e) {
    if (e.repeat) return;                              // a held key is one gesture, not thirty a second
    if (failed || ac === null || paused || (!asleep && ac.state === 'running')) return;
    if (e.type === 'pointerdown' && e.pointerType !== 'mouse') return;   // a touch only counts as a gesture when it lifts
    try {
      resumeContext();
    } catch { /* still asleep: the next gesture tries again */ }
  }

  // ---- sleeping in the pause menu ---------------------------------------------------------
  // Paused, every bus but `ui` is faded out, yet a running context still renders the whole graph
  // (beds, reverb) for nothing. So it is suspended once the fade and the last menu click are over.
  // Every way out of the pause menu, by a button or by a key, wakes it again: resuming and restarting
  // go through main.js (resume(), startRun()), which calls unlock() first, and so does the ui:quit
  // handler below.

  function armIdle() {
    cancelIdle();
    idleTimer = setTimeout(idle, IDLE_SUSPEND * 1000);
  }

  function cancelIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = 0;
  }

  function idle() {
    idleTimer = 0;
    if (ac === null || !paused) return;
    if (ac.state !== 'running') {
      if (grace > 0) armIdle();                        // a menu click is still waking the context: look again later
      return;
    }
    const wait = uiQuietAt - ac.currentTime;
    if (wait > 0) {                                    // a jingle or a click is still sounding: cutting it would pop
      idleTimer = setTimeout(idle, wait * 1000 + 30);
      return;
    }
    try {
      const suspending = ac.suspend();
      asleep = true;
      if (suspending && suspending.catch) suspending.catch(() => {});
    } catch { /* the context simply keeps running */ }
  }

  /** Sounds may be queued while running, or for a moment after unlock() while the context spins up. */
  function canPlay() {
    return ac !== null && (ac.state === 'running' || grace > 0);
  }

  // ---- voice management -------------------------------------------------------------------

  function release(v) {
    stats.nodes -= v.nodes.length;
    stopNodes(v.nodes);
    if (!v.dying) live[v.group]--;
    v.busy = false;
    v.dying = false;
    v.out = null;
    stats.voices--;
  }

  /** Fade a voice out quickly; it no longer counts against the caps. */
  function silence(v, now) {
    if (v.dying) return;
    v.dying = true;
    live[v.group]--;
    if (v.out) v.out.gain.setTargetAtTime(0, now, 0.012);
    if (v.end > now + 0.08) v.end = now + 0.08;
  }

  function sweep(now) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const v = voices[i];
      if (v.busy && now >= v.end) release(v);
    }
  }

  /** Free everything at once (the context never ran, so nothing of it was ever heard). */
  function flush() {
    for (let i = 0; i < POOL_SIZE; i++) if (voices[i].busy) release(voices[i]);
  }

  function stopVoices() {
    if (!ac) return;
    const now = ac.currentTime;
    for (let i = 0; i < POOL_SIZE; i++) {
      const v = voices[i];
      if (v.busy && !v.keep) silence(v, now);
    }
  }

  /**
   * Make room by silencing the least important sounding voice (of `group`, or of any one-shot
   * group when group < 0) — but only if it matters less than the newcomer.
   */
  function steal(group, prio, now) {
    let victim = null;
    for (let i = 0; i < POOL_SIZE; i++) {
      const v = voices[i];
      if (!v.busy || v.dying || v.group === GROUP_MUSIC) continue;
      if (group >= 0 && v.group !== group) continue;
      if (victim === null || v.prio < victim.prio || (v.prio === victim.prio && v.end < victim.end)) victim = v;
    }
    if (victim === null || victim.prio >= prio) return false;
    silence(victim, now);
    stats.stolen++;
    return true;
  }

  function claim(def, prio, now) {
    sweep(now);
    if (def.group === GROUP_MUSIC) {
      if (live[GROUP_MUSIC] >= MAX_MUSIC_NOTES) return null;
    } else {
      if (def.group === GROUP_ZOMBIE && live[GROUP_ZOMBIE] >= MAX_ZOMBIE_VOICES && !steal(GROUP_ZOMBIE, prio, now)) return null;
      if (live[GROUP_SHOT] + live[GROUP_ZOMBIE] >= MAX_ONE_SHOTS && !steal(-1, prio, now)) return null;
    }
    for (let i = 0; i < POOL_SIZE; i++) {
      const v = voices[i];
      if (v.busy) continue;
      v.busy = true;
      v.prio = prio;
      v.group = def.group;
      v.keep = def.keep;
      live[def.group]++;
      stats.voices++;
      if (stats.voices > stats.peakVoices) stats.peakVoices = stats.voices;
      if (roadOn && def.group !== GROUP_MUSIC && live[GROUP_SHOT] + live[GROUP_ZOMBIE] > roadStats.peakLive) roadStats.peakLive = live[GROUP_SHOT] + live[GROUP_ZOMBIE];
      return v;
    }
    return null;
  }

  /**
   * Where a world position sits relative to the listener (ctx.camera): writes gain, stereo pan,
   * low-pass cutoff (0 = none) and wetness into `place`. Returns false when it is out of earshot.
   */
  function locate(pos, def) {
    place.gain = 1;
    place.pan = 0;
    place.cutoff = 0;
    place.wet = 0;
    const cam = ctx.camera;
    if (!cam || !pos) return true;
    const dx = pos.x - cam.position.x;
    const dy = pos.y - cam.position.y;
    const dz = pos.z - cam.position.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!(dist >= 0)) return true;                     // NaN somewhere: play it centred rather than not at all

    // Level: full inside `near`, then a steep inverse-like curve that reaches zero at `far`.
    const x = clamp01((dist - def.near) / (def.far - def.near));
    let gain = ((1 - x) * (1 - x)) / (1 + 3 * x);
    if (gain < def.floor) gain = def.floor;
    if (gain < MIN_AUDIBLE) return false;

    // Direction in the listener's horizontal frame. Yaw 0 looks down −Z, positive yaw turns left.
    const yaw = cam.rotation.y;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const flat = Math.sqrt(dx * dx + dz * dz);
    let side = 0;
    let front = 1;
    if (flat > 1e-4) {
      side = (dx * cos - dz * sin) / flat;             // +1 = fully to the right
      front = (-dx * sin - dz * cos) / flat;           // +1 = straight ahead
    }
    const behind = front < 0 ? -front : 0;
    place.pan = clamp(side * (flat / (flat + 1.5)) * 0.9, -1, 1);   // sources at the listener's feet stay centred
    place.gain = gain * (1 - 0.18 * behind);
    // Air absorbs the highs of far sounds. Behind the head a sound is duller still: the further round
    // it is, the closer the cutoff slides to REAR_CUTOFF. That tilt, not a drop in level, is what
    // tells a groan at the back from one ahead; a threat from behind must not get quieter.
    let cutoff = 18000 * Math.exp(-dist / def.air);
    if (behind > 0 && cutoff > REAR_CUTOFF) cutoff *= Math.pow(REAR_CUTOFF / cutoff, behind);
    place.cutoff = cutoff < 12000 ? Math.max(cutoff, 700) : 0;
    place.wet = x;
    return true;
  }

  /**
   * Start a catalogue sound at audio-clock time `t0`.
   * @param {SoundDef} def
   * @param {object|null} params  builder params; `params.pan` (−1..1) offsets the stereo position
   * @param {{x:number,y:number,z:number}|null} pos  world position for spatial sounds
   */
  function launch(def, params, pos, t0) {
    const now = ac.currentTime;
    if (now - lastAt[def.index] < def.gap) return;
    const p = params || def.demos[0];
    let level = def.gain;
    let pan = p.pan || 0;
    let cutoff = 0;
    let send = def.reverb;
    let prio = def.prio;
    if (def.far > 0 && pos) {
      if (!locate(pos, def)) return;
      level *= place.gain;
      pan = clamp(pan + place.pan, -1, 1);
      cutoff = place.cutoff;
      send += place.wet * (def.group === GROUP_ZOMBIE ? 0.35 : 0.15);   // distant = more of the space
      prio += place.gain;                                              // nearer sounds win a contested voice
    }
    const v = claim(def, prio, now);
    if (v === null) { stats.dropped++; return; }
    lastAt[def.index] = now;
    stats.played++;

    sink = v.nodes;
    try {
      const out = mkGain(ac, level);
      v.out = out;
      v.end = t0 + 1;                                  // provisional, in case the builder throws
      let tail = out;
      if (pan !== 0 && hasPanner) {
        tail = keep(ac.createStereoPanner());
        tail.pan.value = pan;
        out.connect(tail);
      }
      tail.connect(buses[def.bus]);
      if (send > 0.01) {
        const sendGain = mkGain(ac, send);
        out.connect(sendGain);
        sendGain.connect(reverbIn);
      }
      let head = out;
      if (cutoff > 0) {
        head = mkFilter(ac, 'lowpass', cutoff, 0.5);
        head.connect(out);
      }
      v.end = t0 + def.build(ac, head, t0, p) + RELEASE_PAD;
      if (def.bus === 'ui' && v.end > uiQuietAt) uiQuietAt = v.end;
    } finally {
      sink = null;
      stats.nodes += v.nodes.length;
    }
  }

  function play(def, params, pos, delay) {
    if (!canPlay()) return;
    launch(def, params, pos || null, ac.currentTime + START_DELAY + (delay || 0));
  }

  /** Note player handed to the music bed: notes go through the voice manager like everything else. */
  function playNote(def, t0, params) {
    if (canPlay()) launch(def, params, null, t0);
  }

  // ---- the second game (src/campaign/sound.js) --------------------------------------------
  // A campaign run has cues and a bed of its own, and asks for them here. Nothing of them exists
  // before a run opens them, and nothing is left when it closes them:
  //   two buses    `road` (cues of the player's own body and hands → master) and the bed's (→ muffle),
  //                both faded with the others when the game is paused;
  //   the bed      two voices that sound for as long as the run is open (createRoadBed). They are
  //                nodes of their own, never voices of the pool, so no cue and no shot can take them;
  //   cues         catalogue sounds like any other, through the same pool of one-shot voices, but at
  //                most `roadCap` of them at once: a fifth takes the place of the least important
  //                cue, or is left out when all four matter more than it does. A cue's priority is
  //                below a shot's, so it never takes a gun's voice;
  //   long voices  of the pool too, and counted among its 24, but not among the four: what sounds for as long
  //                as a film plays or something runs (`long` in the catalogue), three at the most.
  // While a run is open the music bed is silent (tier 'road') and the night's own ambience is let
  // through as far as the bed says (ROAD_BEDS.wind). close() gives both back.

  const roadCues = [];                                  // handles of the cue voices that sound now
  const roadStats = {
    open: false, cues: 0, peakCues: 0, played: 0, dropped: 0, stolen: 0, bed: '',
    // The companions' guns: voices sounding at the last count and the most there ever were;
    // rounds played and left out; the most voices the companions and the cues held together;
    // and the most one-shot voices that sounded at once while a run was open (the cap's own count).
    guns: 0, peakGuns: 0, gunsPlayed: 0, gunsDropped: 0, peakOwn: 0, peakLive: 0,
    longs: 0, peakLongs: 0,
  };
  const roadLongs = [];                                 // handles of the long voices that sound now
  const roadGuns = [];                                  // handles of the companions' voices that sound now: {voice, out, who}
  let gunGain = ROAD_GUN_GAIN;
  let gunsEach = ROAD_GUN_VOICES;
  let roadBus = null;
  let roadBedBus = null;
  let roadBed = null;
  let roadCap = ROAD_CUE_VOICES;
  let windFader = null;                                 // the ambient bus's fader while a run sets its level

  /** A handle stays good for as long as the voice it was given still plays that cue. */
  function cueAlive(h) {
    const v = h.voice;
    return v.busy && !v.dying && v.out === h.out;
  }

  /** Forget the cues that are over. Returns how many still sound. */
  function countCues(now) {
    sweep(now);
    let n = 0;
    for (let i = 0; i < roadCues.length; i++) if (cueAlive(roadCues[i])) roadCues[n++] = roadCues[i];
    roadCues.length = n;
    roadStats.cues = n;
    return n;
  }

  /**
   * Room for a cue of that priority among the mode's own: the least important one goes, unless it
   * matters more than the newcomer. Among equals the newer event is the one to hear, and the cue
   * that gives way is the one nearest its end.
   */
  function stealCue(prio, now) {
    let victim = null;
    for (let i = 0; i < roadCues.length; i++) {
      const h = roadCues[i];
      if (victim === null || h.def.prio < victim.def.prio || (h.def.prio === victim.def.prio && h.voice.end < victim.voice.end)) victim = h;
    }
    if (victim === null || victim.def.prio > prio) return false;
    silence(victim.voice, now);
    roadStats.stolen++;
    countCues(now);
    return true;
  }

  /**
   * Hand nodes that are fading out to the pool: a free voice record holds them as it holds a
   * stolen voice, and the sweep after `end` stops and frees them. With no record free they stop now.
   */
  function retire(nodes, end) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const v = voices[i];
      if (v.busy) continue;
      v.busy = true;
      v.dying = true;
      v.prio = 0;
      v.group = GROUP_SHOT;
      v.keep = false;
      v.out = null;
      v.end = end;
      for (let k = 0; k < nodes.length; k++) v.nodes.push(nodes[k]);
      nodes.length = 0;
      stats.voices++;
      stats.nodes += v.nodes.length;
      return;
    }
    stopNodes(nodes);
  }

  /** A campaign run begins: its buses and its bed are made. False without sound. Safe to call again. */
  function openRoad() {
    if (failed || ac === null) return false;
    if (roadOn) return true;
    try {
      const t = ac.currentTime;
      const sound = ctx.config && ctx.config.campaign ? ctx.config.campaign.sound : null;
      roadCap = sound && sound.cueVoices > 0 ? sound.cueVoices : ROAD_CUE_VOICES;
      const guns = ctx.config && ctx.config.campaign && ctx.config.campaign.squad ? ctx.config.campaign.squad.sound : null;
      gunGain = guns && guns.gain > 0 ? Math.min(1, guns.gain) : ROAD_GUN_GAIN;
      gunsEach = guns && guns.voicesEach > 0 ? Math.floor(guns.voicesEach) : ROAD_GUN_VOICES;
      roadBus = ac.createGain();
      roadBus.gain.value = 0;
      roadBus.connect(master);
      roadBedBus = ac.createGain();
      roadBedBus.gain.value = 0;
      roadBedBus.connect(muffle);
      roadBed = createRoadBed(ac, roadBedBus);
      faders.push({ node: roadBus, level: ROAD_LEVEL.cues, rise: 0.03 }, { node: roadBedBus, level: ROAD_LEVEL.bed, rise: 0.15 });
      if (!paused) {
        roadBus.gain.setTargetAtTime(ROAD_LEVEL.cues, t, 0.03);
        roadBedBus.gain.setTargetAtTime(ROAD_LEVEL.bed, t, 0.15);
      }
      windFader = null;
      for (let i = 0; i < faders.length; i++) if (faders[i].node === buses.ambient) windFader = faders[i];
      roadOn = true;
      roadStats.open = true;
      roadStats.bed = '';
      return true;
    } catch (err) {
      report(err);
      return false;
    }
  }

  /**
   * The run is left: every cue stops, the bed fades and is freed, the two buses go, and the
   * music, the night's ambience and the heartbeat are the wave game's again. Safe at any moment.
   */
  function closeRoad() {
    if (!roadOn) return;
    roadOn = false;
    heartHeld = false;
    roadStats.open = false;
    roadStats.bed = '';
    roadStats.cues = 0;
    roadStats.guns = 0;
    roadStats.longs = 0;
    const bed = roadBed;
    const bus = roadBus;
    const bedBus = roadBedBus;
    roadBed = null;
    roadBus = null;
    roadBedBus = null;
    for (let i = faders.length - 1; i >= 0; i--) if (faders[i].node === bus || faders[i].node === bedBus) faders.splice(i, 1);
    const wind = windFader;
    windFader = null;
    if (wind) wind.level = BUS_LEVEL.ambient;
    if (failed || ac === null) { roadCues.length = 0; roadLongs.length = 0; roadGuns.length = 0; return; }      // the context is gone, and its nodes with it
    try {
      const now = ac.currentTime;
      for (let i = 0; i < roadCues.length; i++) if (cueAlive(roadCues[i])) silence(roadCues[i].voice, now);
      roadCues.length = 0;
      for (let i = 0; i < roadLongs.length; i++) if (cueAlive(roadLongs[i])) silence(roadLongs[i].voice, now);
      roadLongs.length = 0;
      for (let i = 0; i < roadGuns.length; i++) if (cueAlive(roadGuns[i])) silence(roadGuns[i].voice, now);
      roadGuns.length = 0;
      if (wind && !paused) wind.node.gain.setTargetAtTime(wind.level, now, 0.15);
      bus.gain.setTargetAtTime(0, now, 0.02);
      bedBus.gain.setTargetAtTime(0, now, 0.02);
      const nodes = bed.nodes;
      nodes.push(bedBus, bus);
      retire(nodes, now + ROAD_CLOSE);
    } catch (err) {
      report(err);
    }
  }

  /**
   * Start a cue of the mode at audio-clock time t0, as launch() starts any sound, with two
   * differences: it counts against the mode's own cap, and a sound that has a place always gets
   * a panner and a low-pass, so that follow() can move it while it plays.
   * @returns the cue's handle, or null when it was not played
   */
  function launchCue(def, params, pos, t0) {
    const now = ac.currentTime;
    if (now - lastAt[def.index] < def.gap) return null;
    const p = params || def.demos[0];
    const placed = def.far > 0 && pos !== null;
    let level = def.gain;
    let pan = p.pan || 0;
    let cutoff = 0;
    let send = def.reverb;
    let prio = def.prio;
    if (placed) {
      if (!locate(pos, def)) return null;
      level *= place.gain;
      pan = clamp(pan + place.pan, -1, 1);
      cutoff = place.cutoff;
      send += place.wet * 0.15;
      prio += place.gain * 0.5;                        // nearer cues win a contested voice; none reaches a gun's 9
    }
    if (def.long ? countLongs(now) >= ROAD_LONG_VOICES : countCues(now) >= roadCap && !stealCue(def.prio, now)) { roadStats.dropped++; return null; }
    const v = claim(def, prio, now);
    if (v === null) { roadStats.dropped++; stats.dropped++; return null; }
    lastAt[def.index] = now;
    stats.played++;
    roadStats.played++;

    const handle = { voice: v, out: null, def, pos: placed ? pos : null, panner: null, lowpass: null, offset: p.pan || 0 };
    sink = v.nodes;
    try {
      const out = mkGain(ac, level);
      v.out = out;
      handle.out = out;
      v.end = t0 + 1;                                  // provisional, in case the builder throws
      let tail = out;
      if ((placed || pan !== 0) && hasPanner) {
        tail = keep(ac.createStereoPanner());
        tail.pan.value = pan;
        out.connect(tail);
        handle.panner = tail;
      }
      tail.connect(def.bus === 'road' ? roadBus : buses[def.bus]);
      if (send > 0.01) {
        const sendGain = mkGain(ac, send);
        out.connect(sendGain);
        sendGain.connect(reverbIn);
      }
      let head = out;
      if (placed) {
        head = mkFilter(ac, 'lowpass', cutoff > 0 ? cutoff : 20000, 0.5);
        head.connect(out);
        handle.lowpass = head;
      }
      v.end = t0 + def.build(ac, head, t0, p) + RELEASE_PAD;
    } finally {
      sink = null;
      stats.nodes += v.nodes.length;
    }
    if (def.long) {
      roadLongs.push(handle);
      roadStats.longs = roadLongs.length;
      if (roadLongs.length > roadStats.peakLongs) roadStats.peakLongs = roadLongs.length;
    } else {
      roadCues.push(handle);
      roadStats.cues = roadCues.length;
      if (roadCues.length > roadStats.peakCues) roadStats.peakCues = roadCues.length;
    }
    countOwn(now);
    return handle;
  }

  /** The most that is the mode's own at once: its cues, its long voices and the companions' guns. */
  function countOwn(now) {
    const own = roadCues.length + countLongs(now) + countGuns(now);
    if (own > roadStats.peakOwn) roadStats.peakOwn = own;
  }

  /** Forget the long voices that are over. Returns how many still sound. */
  function countLongs(now) {
    sweep(now);
    let n = 0;
    for (let i = 0; i < roadLongs.length; i++) if (cueAlive(roadLongs[i])) roadLongs[n++] = roadLongs[i];
    roadLongs.length = n;
    roadStats.longs = n;
    return n;
  }

  /** Forget the companions' voices that are over. Returns how many still sound. */
  function countGuns(now) {
    sweep(now);
    let n = 0;
    for (let i = 0; i < roadGuns.length; i++) if (cueAlive(roadGuns[i])) roadGuns[n++] = roadGuns[i];
    roadGuns.length = n;
    roadStats.guns = n;
    return n;
  }

  /**
   * A round of a companion's gun, or the click of its reload: the catalogue sound `id` from
   * where the companion stands, at `gunGain` of its level. Companion `who` (0, 1, 2) holds at
   * most `gunsEach` voices: one more takes the place of its own oldest, the newest round being
   * the one to hear. These voices are no cues: they do not count against the cues' cap and take
   * no cue's place; like any voice under priority 9 they give way to the player's own gun.
   * @returns true when it was played
   */
  function roadGun(who, id, pos, delay) {
    if (!roadOn || failed || !canPlay()) return false;
    const def = S[id];
    if (!def || !(who >= 0)) return false;
    try {
      const now = ac.currentTime;
      const t0 = now + START_DELAY + (delay || 0);
      let level = def.gain * gunGain;
      let pan = 0;
      let cutoff = 0;
      let send = def.reverb;
      const placed = def.far > 0 && !!pos;
      if (placed) {
        if (!locate(pos, def)) return false;
        level *= place.gain;
        pan = place.pan;
        cutoff = place.cutoff;
        send += place.wet * 0.15;
      }
      countGuns(now);
      let own = 0;
      let oldest = null;
      for (let i = 0; i < roadGuns.length; i++) {
        if (roadGuns[i].who !== who) continue;
        own += 1;
        if (oldest === null) oldest = roadGuns[i];
      }
      if (own >= gunsEach) { silence(oldest.voice, now); countGuns(now); }
      const v = claim(def, def.prio, now);
      if (v === null) { roadStats.gunsDropped++; stats.dropped++; return false; }
      stats.played++;
      roadStats.gunsPlayed++;
      sink = v.nodes;
      try {
        const out = mkGain(ac, level);
        v.out = out;
        v.end = t0 + 1;                                // provisional, in case the builder throws
        let tail = out;
        if (pan !== 0 && hasPanner) {
          tail = keep(ac.createStereoPanner());
          tail.pan.value = pan;
          out.connect(tail);
        }
        tail.connect(buses[def.bus]);
        if (send > 0.01) {
          const sendGain = mkGain(ac, send);
          out.connect(sendGain);
          sendGain.connect(reverbIn);
        }
        let head = out;
        if (cutoff > 0) {
          head = mkFilter(ac, 'lowpass', cutoff, 0.5);
          head.connect(out);
        }
        v.end = t0 + def.build(ac, head, t0, def.demos[0]) + RELEASE_PAD;
        roadGuns.push({ voice: v, out, who });
      } finally {
        sink = null;
        stats.nodes += v.nodes.length;
      }
      roadStats.guns = roadGuns.length;
      if (roadGuns.length > roadStats.peakGuns) roadStats.peakGuns = roadGuns.length;
      countCues(now);
      countOwn(now);
      return true;
    } catch (err) {
      report(err);
      return false;
    }
  }

  /**
   * Play a cue of the catalogue by its id. pos: where in the world it sounds, for a sound that
   * has a place. Returns a handle for stop(), or null when nothing was played (no sound, the
   * run not open, the cue's own rate limit, no voice to be had).
   */
  function roadCue(id, params, pos, delay) {
    if (!roadOn || failed || !canPlay()) return null;
    const def = S[id];
    if (!def) return null;
    try {
      return launchCue(def, params || null, pos || null, ac.currentTime + START_DELAY + (delay || 0));
    } catch (err) {
      report(err);
      return null;
    }
  }

  /** Cut a cue short: at once, or over `fade` seconds (a time constant). A handle whose cue is over does nothing. */
  function stopCue(handle, fade) {
    if (!handle || failed || ac === null || !cueAlive(handle)) return;
    const now = ac.currentTime;
    const v = handle.voice;
    if (!(fade > 0.012)) { silence(v, now); return; }
    v.dying = true;
    live[v.group]--;
    v.out.gain.setTargetAtTime(0, now, fade);
    if (v.end > now + fade * 6) v.end = now + fade * 6;
  }

  /** Does that cue still sound? (A long one can have lost its voice to something that mattered more.) */
  function cueSounds(handle) {
    return !!handle && !failed && ac !== null && cueAlive(handle) && ac.currentTime < handle.voice.end;
  }

  /** Once a frame of a run: the long cues that have a place are heard from where the listener is now. */
  function followCues() {
    if (!roadOn || failed || ac === null || roadCues.length + roadLongs.length === 0) return;
    try {
      const now = ac.currentTime;
      for (let i = 0; i < roadCues.length; i++) followOne(roadCues[i], now);
      for (let i = 0; i < roadLongs.length; i++) followOne(roadLongs[i], now);
    } catch (err) {
      report(err);
    }
  }

  function followOne(h, now) {
    if (!h.def.follow || h.pos === null || !cueAlive(h)) return;
    const heard = locate(h.pos, h.def);
    h.out.gain.setTargetAtTime(heard ? h.def.gain * place.gain : 0, now, ROAD_FOLLOW);
    if (h.panner !== null) h.panner.pan.setTargetAtTime(clamp(h.offset + place.pan, -1, 1), now, ROAD_FOLLOW);
    if (h.lowpass !== null) h.lowpass.frequency.setTargetAtTime(place.cutoff > 0 ? place.cutoff : 20000, now, ROAD_FOLLOW);
  }

  /** Slow what runs off a tape in that voice, or bring it back: to `rate` of its pitch and its speed in `seconds`. */
  function turnCue(handle, rate, seconds) {
    if (!handle || failed || ac === null || !cueAlive(handle)) return;
    const now = ac.currentTime;
    const nodes = handle.voice.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const speed = nodes[i].playbackRate;
      if (!speed) continue;
      speed.cancelScheduledValues(now);
      speed.setValueAtTime(speed.value, now);
      if (seconds > 0) speed.linearRampToValueAtTime(rate, now + seconds);
      else speed.setValueAtTime(rate, now);
    }
  }

  /** How loud a long voice without a place is, of its own level, in about `seconds`. */
  function levelCue(handle, share, seconds) {
    if (!handle || failed || ac === null || !cueAlive(handle)) return;
    handle.out.gain.setTargetAtTime(handle.def.gain * share, ac.currentTime, Math.max(0.02, seconds / 3));
  }

  /** Lay on at the tapes named in `order`, for at most `ms` milliseconds. True when all of them are whole. */
  function layRoadTapes(order, ms) {
    if (!roadOn || failed || ac === null) return false;
    try { return layTapes(ac, order, ms); } catch (err) { report(err); return false; }
  }

  /** Cross over to a bed of ROAD_BEDS in about `seconds`; the night's own wind follows what that bed lets through. */
  function setRoadBed(name, seconds) {
    if (!roadOn || failed || ac === null || !ROAD_BEDS[name]) return false;
    try {
      const time = seconds === undefined ? 2 : seconds;
      roadBed.set(name, time);
      if (windFader !== null) {
        windFader.level = BUS_LEVEL.ambient * ROAD_BEDS[name].wind;
        if (!paused) windFader.node.gain.setTargetAtTime(windFader.level, ac.currentTime, Math.max(0.03, time / 3));
      }
      roadStats.bed = name;
      return true;
    } catch (err) {
      report(err);
      return false;
    }
  }

  const road = {
    open: openRoad,
    close: closeRoad,
    cue: roadCue,
    gun: roadGun,
    stop: stopCue,
    sounds: cueSounds,
    follow: followCues,
    turn: turnCue,
    level: levelCue,
    tapes: layRoadTapes,
    /** Is that tape whole? One that is not can be asked for all the same, and is then laid at one go. */
    ready: (id) => roadOn && !failed && ac !== null && tapeReady(ac, id),
    bed: setRoadBed,
    /** true: the run beats the heart itself (cue 'heartbeat'), and the wave game's rule by health is silent. */
    holdHeart(flag) { heartHeld = roadOn && !!flag; },
    /** How many of the mode's cues sound at this moment (those that have ended are forgotten first). */
    count() { return failed || ac === null ? 0 : countCues(ac.currentTime); },
    /** How many long voices sound at this moment. */
    longs() { return failed || ac === null ? 0 : countLongs(ac.currentTime); },
    /** How many voices the companions' guns hold at this moment. */
    guns() { return failed || ac === null ? 0 : countGuns(ac.currentTime); },
    /**
     * open; cues sounding at the last count, and the most there ever were; cues played, left out,
     * taken by a more important one; the bed; and of the companions' guns: guns, peakGuns,
     * gunsPlayed, gunsDropped, peakOwn (companions, cues and long voices together), peakLive (every
     * one-shot voice of the pool, the long ones among them, while a run was open); longs, peakLongs.
     */
    stats: roadStats,
  };

  // ---- mix state --------------------------------------------------------------------------

  function setPaused(flag) {
    paused = flag;
    if (!ac) return;
    if (flag) armIdle();
    else {
      cancelIdle();
      if (asleep || ac.state !== 'running') {          // a backstop: the caller left the pause without unlock()
        try {
          grace = START_GRACE_FRAMES;
          resumeContext();
        } catch { /* the next key, click or tap tries again through wake() */ }
      }
    }
    const t = ac.currentTime;
    for (let i = 0; i < faders.length; i++) {
      const f = faders[i];
      f.node.gain.setTargetAtTime(flag ? 0 : f.level, t, flag ? 0.07 : 0.15);
    }
  }

  /** Tab hidden or shown again. Hidden, nothing may sound: not the beds of the title or game-over screen, not a ui cue. */
  /** No sound at all while something that is not the game has the page (src/portal/). */
  function hush(flag) {
    if (hushed === flag) return;
    hushed = flag;
    if (ac) master.gain.setTargetAtTime(masterLevel(), ac.currentTime, flag ? HIDE_FADE : SHOW_FADE);
  }

  function setHidden(flag) {
    hidden = flag;
    if (ac) master.gain.setTargetAtTime(masterLevel(), ac.currentTime, flag ? HIDE_FADE : SHOW_FADE);
  }

  function setMuffle(cutoff) {
    if (Math.abs(cutoff - muffleAt) < muffleAt * 0.04) return;
    muffleAt = cutoff;
    muffle.frequency.setTargetAtTime(cutoff, ac.currentTime, 0.3);
  }

  function currentTier(bossAlive) {
    if (over) return 'over';
    if (roadOn) return 'road';
    if (!waveActive) return 'calm';
    return bossAlive ? 'boss' : 'wave';
  }

  function cancelReload() {
    reloadCues = null;
  }

  /** Back to the state of a fresh run / the title screen. Safe at any moment. */
  function reset() {
    over = false;
    waveActive = false;
    bossWave = false;
    hordeLevel = 0;
    beatTimer = 0;
    cancelReload();
    stopVoices();
    setPaused(false);
  }

  // ---- per-frame --------------------------------------------------------------------------

  function tick(dt) {
    if (ac.state !== 'running') {
      // The context did not start (autoplay blocked, tab interrupted). Once the grace period is
      // over, drop what was queued so it cannot all sound at once when the context finally runs.
      if (grace > 0 && --grace === 0) flush();
      return;
    }
    grace = 0;
    const now = ac.currentTime;
    sweep(now);

    const state = ctx.state;
    const playing = !!state && state.mode === 'playing';
    const player = ctx.player;
    const horde = ctx.zombies;

    // Horde size → music intensity and the distant murmur of the ambience.
    let count = 0;
    let bossAlive = false;
    if (horde) {
      count = typeof horde.count === 'number' ? horde.count : (horde.list ? horde.list.length : 0);
      bossAlive = !!horde.boss;
    }
    const pressure = waveActive && !over ? clamp01(count / HORDE_FULL + (bossWave ? 0.2 : 0)) : 0;
    hordeLevel = damp(hordeLevel, pressure, 0.8, dt);
    music.setTier(currentTier(bossAlive), false);
    music.setIntensity(hordeLevel);
    ambient.setHorde(hordeLevel);
    if (!paused) music.advance(now + MUSIC_LOOKAHEAD);

    // Heartbeat below 30 % health: faster and louder the closer to death.
    const alive = !player || player.alive !== false;
    let danger = 0;
    if (player && alive && playing && player.maxHealth > 0) {
      const frac = player.health / player.maxHealth;
      if (frac < LOW_HEALTH) danger = clamp01(1 - frac / LOW_HEALTH);
    }
    if (danger > 0 && !heartHeld) {
      beatTimer -= dt;
      if (beatTimer <= 0) {
        beatTimer = lerp(0.9, 0.42, danger);
        beatParams.level = 0.55 + 0.45 * danger;
        beatParams.tight = danger;
        play(S.heartbeat, beatParams, null, 0);
      }
    } else {
      beatTimer = 0;
    }

    // The world goes dull when the player is dead, and slightly so when badly hurt.
    if (over || (playing && !alive)) setMuffle(650);
    else setMuffle(danger > 0 ? 20000 * Math.pow(0.25, danger) : 20000);

    // Reload clicks follow game time, so pausing or switching weapons mid-reload behaves.
    if (reloadCues !== null) {
      reloadTime += dt;
      while (reloadCues !== null && reloadTime >= reloadCues.at[reloadIndex] * reloadDur) playReloadCue();
    }

    if (volumeClickAt > 0 && now >= volumeClickAt) {
      volumeClickAt = 0;
      play(S.uiClick, null, null, 0);
    }

    // Distant metallic creaks at long random intervals.
    creakTimer -= dt;
    if (creakTimer <= 0) {
      creakTimer = 14 + Math.random() * 24;
      creakParams.pitch = 0.7 + Math.random() * 0.8;
      creakParams.pan = Math.random() * 1.6 - 0.8;
      play(S.creak, creakParams, null, 0);
    }
  }

  function playReloadCue() {
    cueParams.pitch = reloadCues.pitch * spreadBy(0.04);
    play(S[reloadCues.cue[reloadIndex]], cueParams, null, 0);
    reloadIndex++;
    if (reloadIndex >= reloadCues.at.length) reloadCues = null;
  }

  /**
   * Once per frame, in every game mode. dt may be 0 (paused): timers that follow game time hold
   * still, while finished voices are still collected. Before unlock() there is no context yet and
   * the frames only set the preparation of sample data going.
   */
  function update(dt) {
    if (failed) return;
    if (ac === null) {
      startPreparing();                                // from the first frame on: the title screen is up
      return;
    }
    try {
      tick(dt > 0 ? dt : 0);
    } catch (err) {
      report(err);
    }
  }

  // ---- events -----------------------------------------------------------------------------

  function on(name, handler) {
    events.on(name, (payload) => {
      if (failed) return;
      try {
        handler(payload || EMPTY);
      } catch (err) {
        report(err);
      }
    });
  }

  function uiClick() {
    unlock();                      // menu events are emitted inside the click: a valid gesture
    play(S.uiClick, null, null, 0);
  }

  function zombieType(p) {
    const type = p.type || (p.zombie && p.zombie.type);
    return VOICES[type] ? type : 'walker';
  }

  function zombiePos(p) {
    return p.position || (p.zombie && p.zombie.pos) || null;
  }

  // interface and run state
  on('ui:start', uiClick);
  on('ui:restart', uiClick);
  on('ui:resume', uiClick);
  on('ui:click', uiClick);
  on('ui:setting', (p) => {
    unlock();
    if (p.key === 'sensitivity') return;               // nothing to hear
    if (p.key === 'volume') {
      // The slider reports every step of a drag: one sample at the level it comes to rest on, not a rattle.
      if (ac) volumeClickAt = ac.currentTime + VOLUME_SETTLE;
      return;
    }
    play(S.uiClick, null, null, 0);
  });
  on('ui:quit', () => {
    unlock();
    reset();
    play(S.uiClick, null, null, 0);
  });
  on('game:start', reset);
  on('game:pause', () => setPaused(true));
  on('game:resume', () => setPaused(false));
  on('game:over', () => {
    over = true;
    cancelReload();
    play(S.gameOver, null, null, 0);
  });
  // A campaign run that failed ends as a wave run does. One that was finished only stops what the
  // hands were doing: the music stays as it was, there is nothing to mourn.
  on('campaign:end', (p) => {
    cancelReload();
    if (!p || !p.failed) return;
    over = true;
    play(S.gameOver, null, null, 0);
  });
  on('settings:change', (p) => {
    if (ac && (p.key === 'volume' || p.key === 'muted')) master.gain.setTargetAtTime(masterLevel(), ac.currentTime, 0.03);
  });
  if (typeof document !== 'undefined') {
    // main.js pauses a run when the tab is hidden, but the title and game-over screens have nothing to pause.
    document.addEventListener('visibilitychange', () => {
      if (!failed) setHidden(document.hidden === true);
    });
  }
  if (typeof window !== 'undefined') {
    const listening = { capture: true, passive: true };
    window.addEventListener('pointerdown', wake, listening);
    window.addEventListener('pointerup', wake, listening);
    window.addEventListener('touchend', wake, listening);
    window.addEventListener('keydown', wake, listening);
  }

  // waves
  on('wave:start', (p) => {
    waveActive = true;
    bossWave = !!p.isBoss;
    play(S.waveStart, { boss: bossWave }, null, 0);
  });
  on('wave:clear', () => {
    waveActive = false;
    bossWave = false;
    play(S.waveClear, null, null, 0.25);
  });
  on('wave:countdown', (p) => play(S.countdown, { final: p.seconds <= 1 }, null, 0));

  // weapons
  on('weapon:fire', (p) => {
    const id = p.weaponId;
    if (id === 'shotgun') play(S.shotgun, { pitch: spreadBy(0.03), pan: 0.06 }, null, 0);
    else if (id === 'rifle') play(S.rifle, { pitch: spreadBy(0.05), pan: 0.06 }, null, 0);
    else if (id === 'smg') play(S.smg, { pitch: spreadBy(0.05), pan: 0.06 }, null, 0);
    else if (id === 'sniper') play(S.sniper, { pitch: spreadBy(0.02), pan: 0.06 }, null, 0);
    else if (id === 'launcher') play(S.launcher, { pitch: spreadBy(0.03), pan: 0.06 }, null, 0);
    else play(S.pistol, { pitch: spreadBy(0.04), pan: 0.06 }, null, 0);
  });
  on('weapon:trace', (p) => {
    if (p.kind === 'world' && p.to) play(S.impact, { pitch: spreadBy(0.25), ricochet: Math.random() < 0.12 }, p.to, 0);
  });
  on('weapon:dryfire', () => play(S.dryFire, null, null, 0));
  on('weapon:denied', () => play(S.denied, null, null, 0));
  on('weapon:reload', (p) => {
    reloadCues = RELOAD_CUES[p.weaponId] || RELOAD_CUES.pistol;
    reloadIndex = 0;
    reloadTime = 0;
    reloadDur = p.duration > 0 ? p.duration : 1.5;
  });
  on('weapon:reloaded', () => {
    // Frame timing can leave the closing cue unplayed: make sure the reload ends on it.
    if (reloadCues !== null) {
      reloadIndex = reloadCues.at.length - 1;
      playReloadCue();
    }
  });
  on('weapon:switch', () => {
    cancelReload();
    // A weapon that was just unlocked is announced by its fanfare, which opens with the action being racked.
    if (ac && ac.currentTime - lastAt[S.unlock.index] < UNLOCK_QUIET) return;
    play(S.switchWeapon, null, null, 0);
  });
  on('weapon:unlock', () => play(S.unlock, null, null, 0.12));
  on('grenade:throw', () => play(S.grenadeThrow, null, null, 0));
  on('grenade:bounce', (p) => play(S.grenadeBounce, { pitch: spreadBy(0.12) }, p.position, 0));
  on('explosion', (p) => {
    const size = clamp((p.radius || 6) / 7, 0.6, 1.3);
    play(S.explosion, { size, source: p.source }, p.position, 0);
  });
  on('barrel:hit', (p) => play(S.barrelHit, { pitch: spreadBy(0.1) }, p.position, 0));

  // zombies
  on('zombie:spawn', (p) => { if (!p.quiet) play(S.spawnDirt, null, zombiePos(p), 0); });
  on('zombie:groan', (p) => {
    const type = zombieType(p);
    play(S.groan, { voice: VOICES[type].groan, pitch: spreadBy(0.12), len: type === 'boss' ? 0.6 : spreadBy(0.2) }, zombiePos(p), 0);
  });
  on('zombie:attack', (p) => {
    const type = zombieType(p);
    if (type === 'exploder') {
      const def = p.zombie && p.zombie.def;
      play(S.fuse, { dur: def && def.attackWindup > 0 ? def.attackWindup : 0.55 }, zombiePos(p), 0);
    } else {
      play(S.snarl, { voice: VOICES[type].snarl, pitch: spreadBy(0.1), len: 1 }, zombiePos(p), 0);
    }
  });
  on('zombie:hit', (p) => {
    if (p.source === 'explosion') return;              // the blast itself is the sound
    const pos = p.point || zombiePos(p);
    if (p.headshot) play(S.headshot, { pitch: spreadBy(0.1) }, pos, 0);
    else play(S.hit, { pitch: spreadBy(0.12) }, pos, HIT_DELAY);
  });
  on('zombie:killed', (p) => {
    if (p.source !== 'squad') play(S.killConfirm, { headshot: !!p.headshot }, null, 0.03);   // a companion's kill is not confirmed to the player
    const type = zombieType(p);
    if (type === 'boss') {
      play(S.bossRoar, { voice: VOICES.boss.death, pitch: 0.92, len: 1.3 }, zombiePos(p), 0);
    } else if (type !== 'exploder' && p.source !== 'explosion') {
      play(S.deathCry, { voice: VOICES[type].death, pitch: spreadBy(0.12), len: spreadBy(0.15) }, zombiePos(p), 0);
    }
  });
  on('zombie:spit', (p) => play(S.spit, null, p.position, 0));
  on('acid:splash', (p) => play(S.acidSplash, null, p.position, 0));
  on('boss:spawn', (p) => play(S.bossRoar, { voice: VOICES.boss.groan, pitch: 1, len: 1.1 }, zombiePos(p), 0));
  on('boss:telegraph', (p) => play(S.bossTelegraph, { kind: p.kind, dur: p.duration }, zombiePos(p), 0));
  on('boss:slam', (p) => play(S.bossSlam, null, p.position, 0));

  // player
  on('player:hurt', (p) => {
    if (p.health <= 0) return;                         // the fatal blow: player:died follows and has its own sound
    if (p.kind === 'acid') play(S.acidBurn, { pitch: spreadBy(0.06) }, null, 0);
    else play(S.hurt, { hard: clamp01((p.amount || 0) / 35), pitch: spreadBy(0.06) }, null, 0);
  });
  on('player:heal', () => play(S.heal, null, null, 0));
  on('player:died', () => {
    over = true;
    cancelReload();
    play(S.playerDeath, null, null, 0);
  });
  on('player:step', (p) => {
    stepSide = -stepSide;                              // left foot, right foot
    play(S.step, { pitch: spreadBy(0.08) * (1 + 0.03 * stepSide), sprint: !!p.sprinting, pan: 0.12 * stepSide }, null, 0);
  });
  on('player:jump', () => play(S.jump, null, null, 0));
  on('player:land', (p) => play(S.land, { force: clamp01(((p.speed || 0) - 2) / 8) }, null, 0));

  // pickups and power-ups
  on('pickup:spawn', (p) => play(p.kind === 'crate' ? S.crateDrop : S.drop, null, p.position, 0));
  on('pickup:collect', (p) => play(S.pickup, { kind: p.kind }, null, 0));
  on('powerup:start', (p) => play(S.powerStart, { kind: p.kind }, null, 0.1));
  on('powerup:end', () => play(S.powerEnd, null, null, 0));

  return {
    unlock,
    update,
    reset,
    hush,
    /** Is there no sound to be heard just now, whatever plays (the page hidden, hushed or muted)? */
    get silent() { return masterLevel() === 0; },
    /** The AudioContext once unlocked, else null (tests, debugging). */
    get context() { return ac; },
    /**
     * The sound of a campaign run, for src/campaign/sound.js: open(), close(), cue(id, params, pos, delay),
     * stop(handle, fade), follow(), turn(handle, rate, seconds), level(handle, share, seconds), tapes(order, ms),
     * ready(tape), bed(name, seconds), holdHeart(flag), count(), longs(), stats. Every call is
     * safe without sound, and all but open() do nothing while no run is open.
     */
    road,
    /**
     * Live counters: `voices` / `nodes` in use (voices fading out after a steal included), `live` =
     * sounding voices per group [one-shots, zombie voices, music notes], totals played / dropped / stolen.
     */
    stats,
  };
}
