// The cloth a film is shown on (src/campaign/filmlook.js hangs it), and what one sees on it: one quad with a
// material of its own, which looks up the painted strip (src/campaign/filmpaint.js) and puts a picture
// together from it. The people walk, the hills go by behind them and the maize before them, eyes come out
// of the dark, a number is wiped away; over that lies what a film is made of: it stands not quite still, it
// is scratched and dirty, a hair hangs in the gate, the corners are soft and the middle is brighter. It
// browns when the machine fails, burns through where it breaks, and somebody who stands in the light has a
// shadow on it. The cloth itself has seams, creases and a black border, and shows a little moonlight when
// nothing plays.
//
// Nothing is painted or uploaded while it runs: a frame costs a few numbers. The picture never flutters
// by more than FLUTTER, and nothing in it changes more often than STEPS a second; with `calm` (a page that
// asks for less motion) it stands still, and the one shot of the film gives no light.
import * as THREE from 'three';
import { CELL_H, CELL_W, COLS, ROWS, STRIP } from './filmpaint.js';
import { SHOT_AT, onSheet, pictureOf } from './filmscenes.js';
import { BOAT, BRIDGE, BROLLY, MOUTH } from './scenepaint.js';

const FLUTTER = 0.04;                    // the picture's light goes up and down by so much at the most...
const STEPS = 4;                         // ...and stands, scratches and dirt change so many times a second
const SHOT = { light: 0.2, fades: 0.5 }; // the shot's light, as a share of the picture's, and how long it takes to go
const CUES = [[8, 7.6], [3.4, 3]];       // the round marks in the corner: from so many seconds before the reel ends to so many
const BURN = { from: 1.3, dark: 0.9 };   // s into the tell at which it begins to burn, and s into the dark at which nothing is left
const EMBER = 2.4;                       // s for which the slip of film still smoulders in the gate
export const CLOTH = { w: 14.3, h: 7.3, y: 0.7, border: 0.32 };      // metres; y is its lower edge
/** How bright the place is lit by each picture, as a share of the brightest. */
export const BRIGHT = { walk: 0.9, ferry: 0.8, rain: 0.86, rest: 0.78, bridge: 0.84, fire: 0.74, end: 1, title: 1, leader: 0.95 };
const SHOWS = { walk: 0, fire: 1, leader: 2, end: 3, title: 4, none: 5, ferry: 6, rain: 7, rest: 8, bridge: 9 };

/** Every picture there is, by its name, with the scene of the material that shows it. */
export const PICTURES = { walk: SHOWS.walk, ferry: SHOWS.ferry, rain: SHOWS.rain, rest: SHOWS.rest, bridge: SHOWS.bridge, fire: SHOWS.fire, end: SHOWS.end, title: SHOWS.title, 5: SHOWS.leader, 4: SHOWS.leader, 3: SHOWS.leader, 2: SHOWS.leader, 1: SHOWS.leader };

/** How far the light of a picture is off its middle at a time: smooth, never faster than STEPS a second. */
export function flutter(t) {
  return FLUTTER * (0.6 * Math.sin(t * 7.1) + 0.4 * Math.sin(t * 12.9 + 1.3));
}

const near = (n) => n.toFixed(5);
const cellOf = ([cell]) => `vec2(${near((cell % COLS) / COLS)}, ${near(1 - (Math.floor(cell / COLS) + 1) / ROWS)})`;
const maskOf = ([, channel]) => `vec3(${[0, 1, 2].map((c) => (c === channel ? '1.0' : '0.0')).join(', ')})`;
/** One look at a picture of the strip, written for the shader: `at` is a place in it, 0 to 1. */
const look = (name, at) => `strip(${cellOf(STRIP[name])}, ${maskOf(STRIP[name])}, ${at})`;
/** One look at a sheet of people of which frame `of` (a GLSL number) is on; beside the sheet there is nobody. */
const lookIn = (name, of, at) => `people(${STRIP[name].slice(1).reduce((rest, frame, i) => `${of} > ${i}.5 ? ${cellOf(frame)} : ${rest}`, cellOf(STRIP[name][0]))}, ${STRIP[name].slice(1).reduce((rest, frame, i) => `${of} > ${i}.5 ? ${maskOf(frame)} : ${rest}`, maskOf(STRIP[name][0]))}, ${at})`;
/** A place of the strip, in its points from the upper left, as the shader counts: across, and up from below. */
const across = (x) => near(x / CELL_W);
const up = (y) => near(1 - y / CELL_H);

const VERTEX = `
varying vec2 vPlace;
uniform float uWind;
void main() {
  vPlace = uv * vec2(${near(CLOTH.w)}, ${near(CLOTH.h)});
  vec3 p = position;
  p.z += 0.07 * sin(uWind + uv.x * 5.0) * sin(uv.y * 3.1416);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = `
uniform sampler2D uStrip;
uniform float uScene, uT, uNumber, uWipe, uCue, uSlip, uBurn, uEmber, uBrown, uLight, uPuff, uStep, uScratch, uKeep;
uniform vec3 uDark;
uniform vec4 uShade[4];
varying vec2 vPlace;
float fine;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float strip(vec2 cell, vec3 mask, vec2 at) {
  at = clamp(at, vec2(${near(1.6 / CELL_W)}, ${near(1.6 / CELL_H)}), vec2(${near(1 - 1.6 / CELL_W)}, ${near(1 - 1.6 / CELL_H)}));
  return dot(textureLod(uStrip, cell + at * vec2(${near(1 / COLS)}, ${near(1 / ROWS)}), fine).rgb, mask);
}
float blob(vec2 at, vec2 where, float r) { vec2 d = (at - where) * vec2(2.0, 1.0); return smoothstep(r, r * 0.35, length(d)); }
float walkers(float frame, vec2 at) {
  if (at.x < 0.0 || at.x > 1.0) return 0.5;
  vec2 cell = frame < 3.0 ? ${cellOf(STRIP.walk[0])} : ${cellOf(STRIP.walk[3])};
  float c = mod(frame, 3.0);
  return strip(cell, vec3(step(c, 0.5), step(0.5, c) * step(c, 1.5), step(1.5, c)), at);
}
float people(vec2 cell, vec3 mask, vec2 at) { return at.x < 0.0 || at.x > 1.0 || at.y > 1.0 ? 0.5 : strip(cell, mask, at); }
/** What stands before a picture: a grey sheet with dark figures and bright lights on it. */
float before(float v, float who) { return v * min(1.0, who * 2.0) + max(0.0, who * 2.0 - 1.0) * 0.6; }
/** The boat and who is in it. The ferryman sets his pole down, leans on it while the boat goes on, and lifts it. */
float afloat(vec2 q) {
  float turn = fract(uT / 3.4);
  float leans = smoothstep(0.0, 0.66, turn) * (1.0 - smoothstep(0.74, 1.0, turn));
  vec2 b = q - vec2(-0.06 + uT * 0.011, 0.005 * sin(uT * 1.7));
  float shear = mix(-0.04, 0.2, leans);
  vec2 hand = vec2(${across(BOAT.hand[0])} + shear * ${near((BOAT.deck - BOAT.hand[1]) / CELL_H)}, ${up(BOAT.hand[1])});
  vec2 d = (b - hand) * vec2(2.0, 1.0);
  float a = mix(0.06, 0.62, leans);
  float along = d.x * sin(a) + d.y * cos(a);
  float pole = smoothstep(0.013, 0.007, abs(d.x * cos(a) - d.y * sin(a))) * step(-0.9, along) * step(along, 0.3);
  float bent = b.x - shear * max(0.0, b.y - ${up(BOAT.deck)});
  if (bent < ${across(BOAT.stern)}) b.x = bent;
  return ${look('boat', 'b').replace('strip(', 'people(')} * (1.0 - pole);
}
void main() {
  vec2 size = vec2(${near(CLOTH.w - 2 * CLOTH.border)}, ${near(CLOTH.h - 2 * CLOTH.border)});
  vec2 p = (vPlace - ${near(CLOTH.border)}) / size;
  // How fine the strip is looked at is reckoned once for all the looks below. Seen from the side it is
  // kept finer than it should be: a film may shimmer a little, and several looks for one cost half a frame.
  vec2 dx = dFdx(p) * vec2(${near(CELL_W)}, ${near(CELL_H)}), dy = dFdy(p) * vec2(${near(CELL_W)}, ${near(CELL_H)});
  fine = 0.5 * log2(max(max(abs(dx.x * dy.y - dx.y * dy.x), 0.08 * max(dot(dx, dx), dot(dy, dy))), 1e-6));
  float v = 0.0;
  // Where the film stands: not quite where it stood a moment ago, and out of its frame when the claw misses it.
  vec2 q = p + (vec2(hash(uStep), hash(uStep + 7.0)) - 0.5) * vec2(0.004, 0.008) * uScratch;
  q.y = fract(q.y + uSlip);
  if (uScene < 0.5) {
    v = ${look('sky', 'q')};
    v = min(v, ${look('hills', 'vec2(fract(q.x + uT * 0.011), q.y)')});
    float who = walkers(floor(mod(uT * 5.5, 6.0)), vec2(q.x + 0.07 - uT * 0.0095, q.y));
    v = v * min(1.0, who * 2.0) + max(0.0, who * 2.0 - 1.0) * 0.6;
    v *= ${look('stalks', 'vec2(fract(q.x + uT * 0.085), q.y)')};
  } else if (uScene < 1.5) {
    v = ${look('maize', 'q')};
    float gone = smoothstep(${near(SHOT_AT + 0.15)}, ${near(SHOT_AT + 1.4)}, uT);
    float come = 0.42 * (1.0 - smoothstep(0.8, 4.4, uT)) + 0.9 * gone;
    v *= mix(0.4, 1.0, q.x - come < 0.0 ? 1.0 : ${look('shadows', 'vec2(q.x - come, q.y)')});
    vec2 e = vec2((q.x - 0.35) / 0.65, (q.y - 0.5) / 0.65 + 0.5);
    if (e.x > 0.0 && e.y > 0.0 && e.y < 1.0) {
      float third = floor(e.x * 3.0);
      float shut = step(0.94, fract(uT * 0.41 + third * 0.37));
      float open = smoothstep(0.7 + third * 0.9, 1.1 + third * 0.9, uT) * (1.0 - step(${near(SHOT_AT + 0.2)} + third * 0.25, uT));
      float eyes = ${look('eyes', 'e')};
      v = mix(v, v * min(1.0, eyes * 2.0), open) + max(0.0, eyes * 2.0 - 1.0) * open * (1.0 - shut);
    }
    float up = step(${near(SHOT_AT - 1.1)}, uT) * step(uT, ${near(SHOT_AT + 1.6)});
    if (q.x < 0.5) v *= ${look('hunter', 'vec2(q.x + up * 0.5, q.y)')};
    v = mix(v, 1.0, 0.9 * uPuff * blob(q, vec2(0.43 + 0.05 * (1.0 - uPuff), 0.83 + 0.05 * (1.0 - uPuff)), 0.26 - 0.16 * uPuff));
  } else if (uScene < 2.5) {
    v = 0.93 * ${look('leader', 'q')};
    vec2 d = (q - 0.5) * vec2(2.0, 1.0);
    v *= fract(atan(d.x, d.y) / 6.28318 + 1.0) < uWipe ? 0.62 : 1.0;
    if (abs(q.x - 0.5) < 0.1) v *= ${look('digits', 'vec2((uNumber + (q.x - 0.4) / 0.2) * 0.2, q.y)')};
  } else if (uScene < 3.5) v = 0.96 * ${look('end', 'q')};
  else if (uScene < 4.5) v = 0.95 * ${look('title', 'q')};
  else if (uScene < 5.5) v = 0.0;
  else if (uScene < 6.5) {
    // The ferry. Under its water line the boat is seen once more, upside down and broken by the waves, and its lantern as a long streak.
    float deep = ${up(BOAT.water)} - q.y;
    v = ${look('river', 'vec2(fract(q.x + step(q.y, 0.49) * uT * 0.014), q.y)')};
    if (deep < 0.0) v = before(v, afloat(q));
    else {
      float c = afloat(vec2(q.x + 0.007 * sin(q.y * 105.0 + uT * 2.7) * (0.5 + 7.0 * deep), ${up(BOAT.water)} + deep));
      v = v * mix(1.0, min(1.0, c * 2.0), 0.7) + max(0.0, c * 2.0 - 1.0) * 0.5;
    }
  } else if (uScene < 7.5) {
    // The rain falls aslant, near and far, and not under the umbrella.
    v = ${look('downpour', 'q')};
    vec2 at = vec2(q.x + 0.05 - uT * 0.01, q.y + 0.006 * abs(sin(uT * 7.2)));
    float frame = mod(floor(uT * 4.6), 3.0);
    v = before(v, ${lookIn('brolly', 'frame', 'at')});
    float under = ${up(BROLLY.rim)} + 0.07 - at.y;
    float dry = smoothstep(${across(BROLLY.half)}, ${across(BROLLY.half - 16)}, abs(at.x + 0.15 * under - ${across(BROLLY.x)})) * smoothstep(-0.02, 0.02, under);
    float fall = uT * 1.5;
    float near1 = ${look('weather', 'vec2(fract(q.x * 1.5 + fall * 0.3) * 0.5, fract(q.y * 0.75 + fall))')};
    float far1 = ${look('weather', 'vec2(fract(q.x * 2.7 + 0.4 + fall * 0.33) * 0.5, fract(q.y * 1.35 + fall * 1.1))')};
    v += (max(0.0, near1 * 2.0 - 1.0) * 0.5 + max(0.0, far1 * 2.0 - 1.0) * 0.3) * (1.0 - dry);
  } else if (uScene < 8.5) {
    // The kiln: flames in its mouth, smoke over it, and its light that breathes a little.
    v = ${look('kiln', 'q')};
    vec2 m = (q - vec2(${across(MOUTH.x)}, ${up(MOUTH.y)})) / vec2(${across(MOUTH.half)}, ${near(MOUTH.h / CELL_H)});
    float in1 = smoothstep(1.0, 0.94, length(vec2(m.x, max(0.0, m.y - 0.5) * 2.0))) * step(0.0, m.y);
    // Tongues that lick up and sink back, each in its own time: brighter under their edge, and it is never dark over them.
    float tongue = 0.6 + 0.2 * sin(m.x * 7.0 + uT * 2.9) * sin(m.x * 3.1 - uT * 1.7) + 0.13 * sin(m.x * 15.0 - uT * 4.3);
    float fire = 0.5 + 0.34 * smoothstep(0.1, -0.1, m.y - tongue) + 0.34 * smoothstep(0.1, -0.1, m.y - tongue * 0.58);
    v = mix(v * (1.0 + 0.05 * sin(uT * 4.1) * sin(uT * 2.3) * smoothstep(0.5, 0.0, length((q - vec2(0.57, 0.3)) * vec2(2.0, 1.0)))), fire, in1);
    vec2 s = q - vec2(${across(MOUTH.x + 4)}, ${up(MOUTH.chimney)});
    s.x += s.y * s.y * 1.6 + 0.01 * sin(uT * 0.8 + q.y * 14.0) * min(1.0, s.y * 9.0);
    if (s.y > 0.0) v += 0.5 * smoothstep(0.0, 0.03, s.y) * max(0.0, ${look('weather', 'vec2(0.75 + clamp(s.x / (0.05 + s.y * 0.7), -1.0, 1.0) * 0.24, fract(s.y * 1.1 - uT * 0.15))')} * 2.0 - 1.0);
    float later = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(uT * 1.25 - 1.2));
    v = before(v, mix(${lookIn('sitters', '0.0', 'q')}, ${lookIn('sitters', '1.0', 'q')}, later));
  } else {
    // The footbridge: they go over it, up and down again, and the water under it moves the moon.
    v = ${look('gorge', 'vec2(q.x + step(q.y, 0.18) * 0.005 * sin(q.y * 90.0 + uT * 2.2), q.y)')};
    float u = (q.x - ${across(BRIDGE.from)}) / ${across(BRIDGE.to - BRIDGE.from)};
    float deck = ${up(BRIDGE.y)} + ${near(BRIDGE.rise / CELL_H)} * 4.0 * u * (1.0 - u);
    vec2 at = vec2(q.x + 0.2 - uT * 0.034, q.y - deck + ${up(BRIDGE.foot)});
    float frame = mod(floor(uT * 4.2), 3.0);
    if (at.y > ${up(BRIDGE.foot + 3)}) v = before(v, ${lookIn('over', 'frame', 'at')});
  }
  // The line between two frames, seen only when it slips.
  if (uSlip > 0.0) v *= step(abs(q.y - 0.5), 0.485);
  // What is on every film that has been shown a hundred times.
  v *= 0.86 + 0.28 * ${look('grain', 'fract(q * 0.93 + vec2(hash(uStep + 3.0), hash(uStep + 5.0)))')};
  for (int i = 0; i < 3; i++) {
    float n = float(i) * 17.0 + floor(uStep / (1.0 + float(i) * 2.0)) * 1.7;
    float x = hash(n) + 0.0022 * sin(q.y * 7.0 + n);
    float line = smoothstep(0.0019, 0.0004, abs(q.x - x)) * step(0.35, hash(n + 2.0)) * smoothstep(0.0, 0.2, hash(n + 4.0) + 0.6 - q.y);
    v = mix(v, i == 1 ? 0.12 : 1.0, line * 0.6);
  }
  v = mix(v, 1.0, uCue * blob(q, vec2(0.93, 0.88), 0.05));
  v *= ${look('gate', 'p')};
  // The machine's light: brightest in the middle, soft at the edge, round at the corners.
  vec2 off = abs(p - 0.5) * vec2(2.0, 1.0);
  float edge = length(max(off - vec2(0.93, 0.43), 0.0)) - 0.055;
  float lit = smoothstep(0.012, -0.02, edge) * (1.1 - 0.62 * dot(p - 0.5, p - 0.5));
  // To the cloth's own scale, and warm where it browns.
  vec3 light = pow(max(v, 0.0), 1.8) * mix(vec3(1.0, 0.985, 0.94), vec3(0.86, 0.5, 0.2), uBrown);
  if (uBurn > 0.0) {
    float b = ${look('burn', 'p')} - uBurn;
    light *= mix(vec3(0.3, 0.12, 0.03), vec3(1.0), smoothstep(0.0, 0.16, b));
    light = mix(light, vec3(1.5, 0.52, 0.1), smoothstep(0.035, 0.0, abs(b)) * 0.8);
    light = mix(light, vec3(0.72, 0.6, 0.42), smoothstep(-0.02, -0.07, b));
  }
  light *= uLight * lit;
  for (int i = 0; i < 4; i++) {
    vec4 s = uShade[i];
    if (s.w <= 0.0) continue;
    vec2 at = vec2((p.x - s.x) / s.z + (s.w > 1.5 ? 0.75 : 0.25), (p.y - s.y) / s.z);
    if (at.y < 0.0 || at.y > 1.0 || abs(at.x - (s.w > 1.5 ? 0.75 : 0.25)) > 0.24) continue;
    light *= mix(0.08, 1.0, ${look('person', 'at')});
  }
  light += uEmber * vec3(0.075, 0.016, 0.002) * smoothstep(0.3, 0.0, abs(length((p - vec2(0.5, 0.48)) * vec2(2.0, 1.0)) - 0.09));
  vec2 c = vPlace / vec2(${near(CLOTH.w)}, ${near(CLOTH.h)});
  float cloth = ${look('cloth', 'c')};
  light = (light * 1.18 + uDark) * mix(0.72, 1.0, cloth) * (0.88 + 0.12 * cloth);
  vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
  light = mix(uDark * 0.12, light, inside.x * inside.y);
  if (!gl_FrontFacing) light *= 0.62;
  gl_FragColor = vec4(light * uKeep, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * @param {{strip: THREE.Texture|null, lens: number[], at: number[], calm?: boolean}} options
 *   strip: the painted strip. lens: where the light comes from, [x, y, z]. at: the middle of the cloth's
 *   lower edge, [x, z]. calm: no flutter, no scratches that jump, no light of a shot
 * @returns {{mesh: THREE.Mesh, light: number, tint: number, set: Function, dispose: Function}}
 *   set(dt, film, bodies)  a frame: the clock's snapshot, and who may stand in the light ([{x, z, tall, gun}])
 *   light                  how bright the place is lit by what is on it now, 0 to 1 (a little more in the shot)
 *   brown                  how brown that light is, 0 to 1
 *   picture                which of PICTURES is on it
 */
export function createCloth({ strip, lens, at, calm = false }) {
  const uniforms = {
    uStrip: { value: strip }, uScene: { value: SHOWS.none }, uT: { value: 0 }, uNumber: { value: 0 }, uWipe: { value: 0 }, uCue: { value: 0 },
    uSlip: { value: 0 }, uBurn: { value: 0 }, uEmber: { value: 0 }, uBrown: { value: 0 }, uLight: { value: 0 }, uPuff: { value: 0 },
    uStep: { value: 1 }, uScratch: { value: calm ? 0 : 1 }, uWind: { value: 0 }, uKeep: { value: 1 }, uDark: { value: new THREE.Color(0.008, 0.011, 0.016) },
    uShade: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, fog: false });
  material.name = 'film:cloth';
  const geometry = new THREE.PlaneGeometry(CLOTH.w, CLOTH.h, 10, 4);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'film:cloth';
  mesh.position.set(at[0], CLOTH.y + CLOTH.h / 2, at[1]);
  const pictured = { w: CLOTH.w - 2 * CLOTH.border, h: CLOTH.h - 2 * CLOTH.border };
  const low = [at[0] - pictured.w / 2, CLOTH.y + CLOTH.border];      // the picture's own corner
  let played = 0;                 // s of light since it last came on
  let clock = 0;
  let shown = null;
  let light = 0;
  let brown = 0;
  let level = BRIGHT.walk;        // the brightness of the picture, which the place follows a little later

  function shade(bodies) {
    let n = 0;
    for (const b of bodies || []) {
      if (n === uniforms.uShade.value.length) break;
      // On the line from the lens through the body to the cloth: the nearer to the lens, the bigger.
      const deep = b.z - lens[2];
      if (deep > -1.2 || b.z < at[1] + 0.1) continue;
      const k = (at[1] - lens[2]) / deep;
      const x = (lens[0] + (b.x - lens[0]) * k - low[0]) / pictured.w;
      const feet = (lens[1] - lens[1] * k - low[1]) / pictured.h;
      const tall = (b.tall * k) / pictured.h;
      if (x < -0.2 || x > 1.2 || feet + tall < 0) continue;
      uniforms.uShade.value[n++].set(x, feet, tall, b.gun ? 1 : 2);
    }
    for (; n < uniforms.uShade.value.length; n++) uniforms.uShade.value[n].w = 0;
  }

  function set(dt, film, bodies) {
    const on = film.film === 'play' || film.film === 'tell';
    const U = uniforms;
    clock += dt;
    played = on ? played + dt : 0;
    U.uWind.value = calm ? 0 : clock * 0.7;
    U.uStep.value = calm ? 1 : Math.floor(clock * STEPS) % 997;
    const name = pictureOf(film, played);
    if (name !== null) {
      shown = name;
      U.uScene.value = PICTURES[name];
      if (typeof name === 'number') {
        if (U.uNumber.value !== 5 - name) U.uWipe.value = 0;
        U.uNumber.value = 5 - name;
        U.uWipe.value = Math.min(1, U.uWipe.value + dt);
      }
    }
    const [scene, t] = onSheet(film, played);
    if (on) U.uT.value = t;
    const shot = on && scene === 'fire' && name === 'fire' && t >= SHOT_AT ? t - SHOT_AT : -1;
    U.uPuff.value = shot >= 0 ? clamp01(1 - shot / 1.5) : 0;
    U.uCue.value = film.left !== null && on && CUES.some(([from, to]) => film.left <= from && film.left > to) ? 1 : 0;
    // The tell: it browns, and the claw misses the film twice, just when the light pumps.
    const tell = film.film === 'tell' ? film.since : -1;
    const ends = film.film === 'dark' && film.state !== 'leader' ? film.since : -1;
    if (tell >= 0) brown = clamp01(tell / 1.2) * 0.85;
    else if (ends < 0) brown = 0;
    U.uBrown.value = brown;
    U.uSlip.value = tell >= 0 && !calm ? 0.05 * clamp01((tell - 0.5) / 0.3) * Math.abs(Math.sin(tell * 2.2)) : 0;
    // It breaks by burning through; the hand that stops it, or the end of the reel, does not burn it.
    const breaks = film.kind === 'break';
    U.uBurn.value = !breaks ? 0 : tell >= 0 ? 0.42 * clamp01((tell - BURN.from) / 1.2) : ends >= 0 ? 0.42 + 0.7 * clamp01(ends / BURN.dark) : 0;
    U.uEmber.value = breaks && ends >= 0 ? clamp01(ends / 0.5) * clamp01(1 - ends / EMBER) : 0;
    const flash = shot >= 0 && !calm ? SHOT.light * clamp01(1 - shot / SHOT.fades) : 0;
    const wave = calm || !on ? 0 : flutter(clock);
    const gives = film.light;
    U.uLight.value = gives * (1 + wave + flash);
    const bright = BRIGHT[typeof shown === 'number' ? 'leader' : shown] || 1;
    level += (bright - level) * clamp01(dt / 0.3);
    light = gives * level * (1 + wave + flash);
    shade(gives > 0.05 ? bodies : null);
  }

  return {
    mesh, set, uniforms,
    get light() { return light; },
    get brown() { return brown; },
    get picture() { return shown; },
    begin() { played = 0; clock = 0; shown = null; brown = 0; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
