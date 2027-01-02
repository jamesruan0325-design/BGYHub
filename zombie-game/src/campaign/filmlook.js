// What is seen of the film of a chapter that plays before a sheet (src/campaign/film.js runs it), and what its
// light does to the place. The picture on the cloth is made by src/campaign/cloth.js, and the place itself, with
// the machine on its table, by the level's dressing (src/campaign/village.js); here is what moves, comes and goes:
// the two reels, the beam, the shadows on the ground, the can and the new reel, the rings where a hand is wanted; and
// the light. One number,
// the clock's `light` with the picture on it, is asked by everything: the cloth, the two lights that stand
// behind it for the threshing ground, the sky over the whole chapter, and the glow over the horizon by
// which one sees from the road that it plays, or that it has stopped.
//
// Everything is made for a chapter with a film and for no other, hangs in that chapter's own group, adds no
// light to the scene (it works those the level's world has pinned for it), and is given back with the
// chapter (drop()). The air (the light from the sky, the moon, the horizon, the fog, how far the eye is
// open) is the arena's and is lent: end() puts it back as it was.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createKit } from '../world.js';
import { mulberry32 } from '../mathutil.js';
import { CLOTH, createCloth } from './cloth.js';
import { aside } from './levelworld.js';
import { CELL_H, CELL_W, COLS, ROWS, paintStrip } from './filmpaint.js';
import { createShedLook } from './shedlook.js';
import { MACHINE, TIN_ASIDE, TIN_UP, WAY_ARM } from './village.js';
import { VILLAGE_SIGN } from './villagesigns.js';

export { PICTURES } from './cloth.js';
export { pictureOf } from './filmscenes.js';

const LENS_AHEAD = 0.6;                // m from the middle of the machine to the front of its lens
/**
 * The light of the chapter's air, on the road and on the threshing ground, while the film plays and in the
 * dark. sky, moon: the strength of the two lights that are everywhere. eye: how far the eye is open (the
 * renderer's exposure). On the road the film is what makes the night lighter. On the ground the cloth is the
 * light: before something so bright the eye closes a little and the sky's light is little beside it, so that
 * who stands there is dark against it with a bright edge; in the dark the eye opens, and the moon is enough.
 */
export const AIR = {
  road: { play: { sky: 1.5, moon: 2.1, eye: 1 }, dark: { sky: 0.9, moon: 1.6, eye: 1 } },
  ground: { play: { sky: 0.38, moon: 0.3, eye: 0.8 }, dark: { sky: 0.62, moon: 0.62, eye: 1 } },
  near: 14,                            // m before the way in to the ground over which one becomes the other
};
const HORIZON = { night: 0x0e1520, film: 0xc9c4b0, brown: 0xb07a3c, share: 0.09 };       // what the sky's edge is in the dark, and what the film adds to it
const COLD = 0xe8ecec;                 // the cloth's light on people and on the ground, and when it browns
const BROWN = 0xc07a34;
const POWER = 4200;                    // of each of the two lights behind the cloth
const GLOW = { far: 170, wide: 104, high: 84, share: 0.52 };       // the fan of light over the horizon: how far off it is drawn, how far it reaches there to either side and up, its strength
const BEAM = 0.22;
const THROUGH = 0.5;                   // how much of it shines through the heads of the maize and the reeds and lies on the water (src/campaign/levelworld.js)
const SEEN = 80;                      // m from which the can is drawn: it stands behind the walls of the station's yard
const NEAR = { desk: 40, sheet: 184 };       // m to the sheet's side of the ground from which what stands on the table is drawn, and to the sheet from which the cloth and its beam are: from farther off there is a wall before them
const LONG = { most: 40, dark: 0.85 };       // the shadows on the ground: how many at most, how dark at the feet
const GUIDE = { way: 60, sill: 7, hand: 22, open: 130, step: 0.35, reach: 13, room: 24 };     // the light that says where to go, by what it stands on; s to go out and to come on
const SET = { runs: 0x66ff88, off: 0x66ff88, dies: 0xffb040, dead: 0xff3a22 };          // the little lamp of the diesel set

/** Whether the page asks for less motion: then nothing on the cloth flutters or jumps. */
function calm() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** The strip, painted once. Without a page to paint on there is none. */
function paint() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * ROWS;
  const g = canvas.getContext('2d');
  if (g && g.beginPath && g.ellipse && g.createRadialGradient) paintStrip(g);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

/** One geometry out of what `build` puts into a kit, in one material. */
function made(build) {
  const kit = createKit(mulberry32(5));
  build(kit);
  const list = [...kit.buckets.values()].flat();
  const geometry = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return geometry;
}

/**
 * The beam, from the lens to the picture's edge: a round skin whose brightness goes with how squarely one
 * looks at it, which is how a body of dusty air looks from outside and from under it.
 */
function beamOf(lens, at) {
  const w = CLOTH.w / 2 - CLOTH.border;
  const h = CLOTH.h / 2 - CLOTH.border;
  const middle = [at[0], CLOTH.y + CLOTH.h / 2, at[1] + 0.15];
  const N = 20;
  const point = [];
  const normal = [];
  const share = [];
  const ring = (i) => {
    const a = (i / N) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const flat = (v) => Math.sign(v) * Math.abs(v) ** 0.55;             // nearly the picture's own four corners
    return { p: [middle[0] + flat(c) * w, middle[1] + flat(s) * h, middle[2]], n: [c, s, 0], a: i / N };
  };
  for (let i = 0; i < N; i++) {
    const [a, b] = [ring(i), ring(i + 1)];
    const quad = [[lens, a, 0], [a.p, a, 1], [b.p, b, 1], [lens, b, 0]];
    for (const j of [0, 1, 2, 0, 2, 3]) { const [p, from, along] = quad[j]; point.push(...p); normal.push(...from.n); share.push(along, from.a); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(point, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(share, 2));
  const material = new THREE.ShaderMaterial({
    uniforms: { uLight: { value: new THREE.Color() }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vN, vTo; varying vec2 vAt;
void main() { vec4 p = modelMatrix * vec4(position, 1.0); vN = normal; vTo = cameraPosition - p.xyz; vAt = uv; gl_Position = projectionMatrix * viewMatrix * p; }`,
    // Brightest at the lens; streaks go round it slowly, as the picture lets more or less of it through.
    fragmentShader: `uniform vec3 uLight; uniform float uTime; varying vec3 vN, vTo; varying vec2 vAt;
void main() {
  float square = abs(dot(normalize(vN), normalize(vTo)));
  float a = vAt.y * 6.28318;
  float ray = 0.72 + 0.28 * sin(a * 7.0 + uTime * 0.5) * sin(a * 4.0 - uTime * 0.33 + 1.0);
  float fall = 0.35 / (0.12 + vAt.x) * (1.0 - 0.55 * vAt.x);
  gl_FragColor = vec4(uLight * square * square * ray * fall, 1.0);
}`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false, toneMapped: false,
  });
  material.name = 'film:beam';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'film:beam';
  mesh.renderOrder = 5;
  return mesh;
}

/** The fan of light: half a disc that stands on the horizon, brightest where it stands, in faint rays, black at its edge. */
function fanOf() {
  const rings = [[0, 1], [0.12, 0.78], [0.3, 0.46], [0.54, 0.21], [0.8, 0.06], [1, 0]];
  const N = 24;
  const point = [];
  const strength = [];
  const corner = (i, j) => {
    const a = (i / N) * Math.PI;
    const [r, s] = rings[j];
    const ray = 1 - 0.3 * Math.min(1, r * 4) * (0.5 + 0.5 * Math.sin(i * 2.4 + 0.6) * Math.cos(i * 0.9));
    point.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    strength.push(s * ray, s * ray, s * ray);
  };
  for (let i = 0; i < N; i++) for (let j = 1; j < rings.length; j++) for (const [p, q] of [[i, j - 1], [i, j], [i + 1, j], [i, j - 1], [i + 1, j], [i + 1, j - 1]]) corner(p, q);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(point, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(strength, 3));
  return geometry;
}

/**
 * @param {object} ctx      the shared context: `arena.world.shared` and `scene` are lent
 * @param {object} chapter  {level, world, fields}: the level's `film` says where the sheet hangs
 * @returns {{begin: Function, step: Function, end: Function, drop: Function, picture: string|null, light: number, shades: number}}
 *   shades: how many stand in the greenhouses whose lamps burn (src/campaign/shedlook.js)
 */
export function createFilmLook(ctx, chapter) { return aside(() => makeLook(ctx, chapter)); }     // made aside: what is added to it moves no run (src/campaign/levelworld.js)

function makeLook(ctx, chapter) {
  const { level, world } = chapter;
  const film = level.film;
  const show = level.events.find((e) => e.kind === 'show');
  const gen = level.events.find((e) => e.kind === 'gen');
  const shared = (ctx.arena && ctx.arena.world && ctx.arena.world.shared) || {};
  const materials = world.materials || shared.materials || {};
  const group = new THREE.Group();
  group.name = 'film';
  const mine = [];                    // geometries, materials, instanced meshes and the strip, given back by drop()
  const keep = (x) => { mine.push(x); return x; };
  const add = (mesh, name) => { mesh.name = name; group.add(mesh); return mesh; };
  const mx = show.x;
  const mz = show.z - 1.3;            // the machine stands on the table's middle
  const lens = [mx, MACHINE.lens, mz - LENS_AHEAD];
  const hang = [film.sheet.x, film.sheet.z + 0.02];

  // ---- the cloth and the beam ----
  const strip = paint();
  if (strip) keep(strip);
  const cloth = keep(createCloth({ strip, lens, at: hang, calm: calm() }));
  group.add(cloth.mesh);
  const beam = beamOf(lens, hang);
  keep(beam.geometry);
  keep(beam.material);
  group.add(beam);

  // ---- the two reels: a wheel at each side of the film that is on them ----
  const reelGeometry = keep(made((k) => {
    for (const side of [-1, 1]) for (const turn of [0, 1]) k.sign('town', VILLAGE_SIGN.reel, 2, 2, side * 0.16, 0, 0, side > 0 === (turn === 0) ? Math.PI / 2 : -Math.PI / 2);
    k.rod('town', 0.56, 0.3, 'x', 0, 0, 0, 0x17110c, { seg: 14 });
  }));
  {
    // The film itself has no picture on the sheet of signs: its corners all look at one dark spot of it.
    const uv = reelGeometry.attributes.uv;
    const [x, y, w, h] = VILLAGE_SIGN.reel;
    for (let i = 16; i < uv.count; i++) uv.setXY(i, (x + w / 2 + 9) / 1024, 1 - (y + h / 2) / 1024);
  }
  const reels = keep(add(new THREE.InstancedMesh(reelGeometry, materials.town, MACHINE.reels.length), 'film:reels'));
  const place = new THREE.Matrix4();
  const spin = new THREE.Quaternion();
  const askew = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), MACHINE.askew);
  const axle = new THREE.Vector3(1, 0, 0);
  const pos = new THREE.Vector3();
  const size = new THREE.Vector3();
  let turned = 0;
  const still = calm();
  let turning = 0;                    // s the chapter has been looked at, for what stutters
  function turnReels() {
    MACHINE.reels.forEach(([x, y, z, r], i) => {
      const c = Math.cos(MACHINE.askew);
      const s = Math.sin(MACHINE.askew);
      pos.set(mx + x * c + z * s, y, mz - x * s + z * c);
      spin.setFromAxisAngle(axle, turned * (i ? 1.2 : 1)).premultiply(askew);
      reels.setMatrixAt(i, place.compose(pos, spin, size.set(r, r, r)));
    });
    reels.instanceMatrix.needsUpdate = true;
  }
  turnReels();

  // ---- the can, and the new reel in its tin on whatever it was put down on ----
  const can = add(new THREE.Mesh(keep(made((k) => {
    k.box('paint', 0.36, 0.44, 0.17, 0, 0, 0, 0xb3261c, { bottom: 0x6e1610 });
    k.box('paint', 0.3, 0.3, 0.18, 0, 0.07, 0, 0xc8362a);
    for (const x of [-0.08, 0, 0.08]) k.box('paint', 0.025, 0.05, 0.13, x, 0.44, 0, 0xb3261c);
    k.box('paint', 0.22, 0.025, 0.13, 0, 0.48, 0, 0xb3261c);
    k.cyl('paint', 0.035, 0.045, 0.08, 0.15, 0.42, 0, 0xc9a23a, { seg: 8, rz: -0.6 });
  })), materials.paint), 'film:can');
  const tin = add(new THREE.Mesh(keep(made((k) => {
    k.cyl('paint', 0.3, 0.3, 0.075, 0, 0, 0, 0xb7c0c0, { seg: 20 });
    k.cyl('paint', 0.31, 0.31, 0.025, 0, 0.055, 0, 0xd2d9d8, { seg: 20 });
    k.box('paint', 0.3, 0.004, 0.15, 0, 0.081, 0, 0xe0d6b2);
    k.box('paint', 0.22, 0.005, 0.05, 0, 0.082, 0, 0xa8281c);
  })), materials.paint), 'film:tin');
  can.position.set(film.can[0], 0, film.can[1]);

  // ---- a ring on the ground round what is wanted next ----
  const hoop = keep(new THREE.TorusGeometry(0.6, 0.035, 5, 28).rotateX(Math.PI / 2));
  hoop.setAttribute('color', new THREE.BufferAttribute(new Float32Array(hoop.attributes.position.count * 3).fill(1), 3));
  const RINGS = ['can', 'tin', 'gen', 'show', 'door'];
  const rings = keep(add(new THREE.InstancedMesh(hoop, materials.glow, RINGS.length), 'film:rings'));
  rings.frustumCulled = false;
  rings.renderOrder = 1;
  const warm = new THREE.Color(0xffc37a).multiplyScalar(1.5);
  RINGS.forEach((_, i) => rings.setColorAt(i, warm));
  const door = level.doors[film.door];
  const doorX = (door.r[0] + door.r[2]) / 2;
  const doorZ = door.r[3];
  const ringAt = { can: [...film.can, 0.8], tin: [0, 0, 1], gen: [gen.x, gen.z, 1], show: [show.x, show.z, 1], door: [doorX, doorZ + 1.5, 1.2] };
  const ringOn = {};
  function ring(on) {
    let n = 0;
    let same = true;
    for (const id of RINGS) {
      if (on[id]) n += 1;
      const [x, z] = ringAt[id];
      const key = on[id] ? `${x},${z}` : '';
      if (ringOn[id] !== key) { ringOn[id] = key; same = false; }
    }
    rings.visible = n > 0;
    if (same) return;
    let i = 0;
    for (const id of RINGS) if (on[id]) { const [x, z, r] = ringAt[id]; rings.setMatrixAt(i++, place.compose(pos.set(x, 0.03, z), spin.identity(), size.set(r, 1, r))); }
    rings.count = n;
    rings.instanceMatrix.needsUpdate = true;
  }

  // ---- the shadows that who stands before the cloth throws on the ground behind them ----
  const longGeometry = keep(new THREE.BufferGeometry());
  {
    // From the feet away from the light, wider and fainter: a strip along +z, its strength in the corners' alpha.
    const at = [];
    const rgba = [];
    const across = [[-0.1, 0.26, 0.9], [0.35, 0.3, 0.85], [2.4, 0.46, 0.45], [6.5, 0.8, 0]];
    for (let i = 1; i < across.length; i++) {
      const [[az, aw, aa], [bz, bw, ba]] = [across[i - 1], across[i]];
      for (const [s, t] of [[-1, 0], [0, 1]]) {                     // the middle dark, both sides soft
        const quad = [[aw * s, az, s ? 0 : aa], [bw * s, bz, s ? 0 : ba], [bw * t, bz, t ? 0 : ba], [aw * t, az, t ? 0 : aa]];
        for (const j of [0, 1, 2, 0, 2, 3]) { const [x, z, a] = quad[j]; at.push(x, 0, z); rgba.push(0, 0, 0, a); }
      }
    }
    longGeometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    longGeometry.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
  }
  const longMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false }));
  longMaterial.name = 'film:shadows';
  const long = keep(add(new THREE.InstancedMesh(longGeometry, longMaterial, LONG.most), 'film:shadows'));
  long.frustumCulled = false;
  long.renderOrder = 0;
  const upright = new THREE.Vector3(0, 1, 0);
  const lone = new THREE.Vector3(1, 1, 1);
  function layShadows(l) {
    let n = 0;
    const throwOne = (p) => {
      if (n === LONG.most || p.z > film.line + 1 || p.z < hang[1] + 0.8) return;
      const dx = p.x - film.sheet.x;
      const dz = p.z - film.sheet.z;
      const far = Math.min(1, 9 / (dz + 6)) * 1.4 + 0.2;               // nearer to the cloth its light comes from higher up: shorter
      spin.setFromAxisAngle(upright, Math.atan2(dx, dz));
      long.setMatrixAt(n++, place.compose(pos.set(p.x, 0.012, p.z), spin, lone.set(1, 1, 1.5 - far * 0.55)));
    };
    for (const z of (ctx.zombies && ctx.zombies.list) || []) if (z.alive) throwOne(z.pos);
    for (const b of ctx.survivors || []) if (b.pos && b.alive !== false) throwOne(b.pos);
    long.count = n;
    long.visible = n > 0 && l > 0.05;
    longMaterial.opacity = LONG.dark * Math.min(1, l);
    if (n) long.instanceMatrix.needsUpdate = true;
  }

  // ---- the glow over the horizon, seen from the road ----
  const glowMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true }));
  glowMaterial.name = 'film:glow';
  const glow = add(new THREE.Mesh(keep(fanOf()), glowMaterial), 'film:glow');
  glow.frustumCulled = false;
  glow.renderOrder = -1;

  // ---- what the level's world has for it: pinned lights and named glows ----
  const pin = (id) => (world.pin ? world.pin(id) : null) || { level: 0, power: 0, color: 0, x: 0, y: 0, z: 0 };
  const lights = { west: pin('clothW'), east: pin('clothE'), desk: pin('desk'), guide: pin('guide') };
  // The lamps that hang on the set by the canal: those of its yard, and the tubes of the workshop behind it.
  const fed = (world.lampHeads || []).flatMap((h, i) => (h.fed || (film.fed && level.lamps[i] && level.lamps[i].zone === film.fed) ? [i] : []));
  let current = 1;                    // how much of it there is
  const said = {};
  /** A named glow, written only when it has changed. */
  const signal = (id, strength) => { const v = Math.round(strength * 50) / 50; if (said[id] === v) return; said[id] = v; if (world.setSignal) world.setSignal(id, v); };
  const way = (film.way || []).map(([x, z], i) => ({
    id: `way${i}`, x, z: z - WAY_ARM,
    metres: chapter.fields.metresAt(x, z + 1.5) ?? chapter.fields.metresAt(x, z - 1.5) ?? Infinity,
  }));
  // ---- the greenhouses whose lamps burn, and who stands in them ----
  const sheds = createShedLook(ctx, chapter, { calm: still });
  if (sheds) group.add(sheds.group);
  world.sheds = sheds;                // what the sounds hear of them, and who asks how many stand there

  world.group.add(group);

  // ---- the arena's air, lent: how it was before ----
  let lent = null;
  const color = new THREE.Color();
  const glowColor = new THREE.Color();
  const tint = { brown: new THREE.Color(HORIZON.brown), film: new THREE.Color(HORIZON.film), night: new THREE.Color(HORIZON.night), cold: new THREE.Color(COLD), warm: new THREE.Color(BROWN) };
  const mix = (a, b, t) => a + (b - a) * t;

  /** Where on the way whoever looks is. */
  const eyeAt = () => (ctx.camera && ctx.camera.position ? ctx.camera.position.z : 0);
  /** How far that is on the threshing ground: 0 on the road, 1 inside. */
  const ground = () => Math.min(1, Math.max(0, (film.line + AIR.near - eyeAt()) / AIR.near));

  const inLight = [];
  /** Who may stand in the machine's light: the survivors, as high as they stand. */
  function inTheLight() {
    inLight.length = 0;
    for (const b of ctx.survivors || []) if (b.alive !== false && b.pos) inLight.push({ x: b.pos.x, z: b.pos.z, tall: b.downed ? 0.7 : 1.75, gun: true });
    return inLight;
  }

  function light(dt) {
    const l = cloth.light;
    const b = cloth.brown;
    const g = ground();
    if (g > 0) layShadows(l); else long.visible = false;
    color.copy(tint.cold).lerp(tint.warm, b);
    if (world.filmLight) world.filmLight.copy(color).multiplyScalar(THROUGH * l);
    for (const side of [lights.west, lights.east]) { side.level = l; side.power = POWER; side.color = color.getHex(); }
    beam.visible = l > 0.02 && eyeAt() < film.sheet.z + NEAR.sheet;
    beam.material.uniforms.uLight.value.copy(color).multiplyScalar(BEAM * l);
    beam.material.uniforms.uTime.value += dt;
    // The glow stands where the sheet is, but never nearer than it can be drawn: it is as wide from the bus as from the dyke.
    glow.visible = l > 0.02 && g < 1;
    if (glow.visible && ctx.camera && ctx.camera.position) {
      const eye = ctx.camera.position;
      const dx = film.sheet.x - eye.x;
      const dz = film.sheet.z - eye.z;
      const far = Math.hypot(dx, dz) || 1;
      // (And behind the sheet with all its width: it is turned to the eye, and half of it would stand before a sheet that is seen
      // from the side, and wash out what is on it.)
      const stands = Math.min(far + 0.5 + (CLOTH.w / 2) * Math.abs(dx) / far, GLOW.far);
      const k = stands / far;
      glow.position.set(eye.x + dx * k, 0, eye.z + dz * k);
      glow.rotation.y = Math.atan2(-dx, -dz);
      const s = stands / GLOW.far;
      glow.scale.set(GLOW.wide * s, GLOW.high * s, 1);
      glowMaterial.color.copy(glowColor.copy(tint.film).lerp(tint.brown, b)).multiplyScalar(GLOW.share * l * (1 - g));
    }
    if (!lent) return;
    const air = (what) => mix(mix(AIR.road.dark[what], AIR.road.play[what], l), mix(AIR.ground.dark[what], AIR.ground.play[what], l), g);
    lent.hemi.intensity = air('sky');
    if (lent.moon) lent.moon.intensity = air('moon');
    if (lent.renderer) {
      lent.renderer.toneMappingExposure = lent.eyeWas * air('eye');
      cloth.uniforms.uKeep.value = 1 / air('eye');             // the cloth is what the eye goes by: it stays as it is
    }
    color.copy(tint.film).lerp(tint.brown, b);
    lent.horizon.copy(tint.night).lerp(lent.sky, 0.3 + 0.7 * l).lerp(color, HORIZON.share * l);
    if (lent.fog) lent.fog.color.copy(lent.horizon);
  }

  // The one light that says where to go: it goes out where it stands before it comes on somewhere else.
  const guide = { on: null, level: 0 };
  let reached = 0;
  function lead(dt, f, metres) {
    let to = null;
    // The next lamp of the way; one that was reached comes on again only for whoever goes well back.
    let next = null;
    if (f.state === 'last') {
      let i = way.findIndex((b) => metres < b.metres + 2);
      if (i < 0) i = way.length;
      if (i > reached || (i < reached && metres < way[i].metres - 5)) reached = i;
      next = way[reached] || null;
    } else reached = 0;
    if (next) to = { id: next.id, x: next.x, y: 1.8, z: next.z, power: GUIDE.way };
    else if (f.door === 'open') to = { id: 'room', x: doorX, y: 3, z: doorZ - 3.6, power: GUIDE.open };
    else if (f.door) to = { id: 'sill', x: doorX, y: 0.35, z: doorZ + 0.9, power: GUIDE[f.door === 'line' ? 'sill' : f.door] };
    for (const b of way) signal(b.id, b === next ? 1 : 0);
    if (guide.on !== (to ? to.id : null)) {
      guide.level = Math.max(0, guide.level - dt / GUIDE.step);
      if (guide.level === 0) guide.on = to ? to.id : null;
    } else if (to) guide.level = Math.min(1, guide.level + dt / GUIDE.step);
    const L = lights.guide;
    if (to && guide.on === to.id) { L.x = to.x; L.y = to.y; L.z = to.z; L.reach = to.id === 'room' ? GUIDE.room : GUIDE.reach; L.power += (to.power - L.power) * Math.min(1, dt * 3); }
    L.level = guide.level;
  }

  function begin(f, at) {
    if (shared.hemi && shared.sky && shared.sky.uHorizon && !lent) {
      const fog = ctx.scene && ctx.scene.fog ? ctx.scene.fog : null;
      const moon = shared.moon || null;
      lent = {
        renderer: ctx.renderer || null, eyeWas: ctx.renderer ? ctx.renderer.toneMappingExposure : 1,
        hemi: shared.hemi, was: shared.hemi.intensity, moon, moonWas: moon ? moon.intensity : 0,
        horizon: shared.sky.uHorizon.value, sky: shared.sky.uHorizon.value.clone(), fog, fogWas: fog ? fog.color.clone() : null,
      };
    }
    cloth.begin();
    if (sheds) sheds.begin();
    guide.on = null;
    guide.level = 0;
    step(0, f, at);
  }

  /** at: where the new reel lies, null while somebody carries it. metres: how far on the way the player is. */
  function step(dt, f, at, metres = 0) {
    const on = f.film === 'play' || f.film === 'tell';
    cloth.set(dt, f, inTheLight());
    if (on || f.state === 'leader' || f.film === 'white') { turned += dt * 3.2; turnReels(); }
    const near = eyeAt() < film.line + NEAR.desk;
    reels.visible = near;
    cloth.mesh.visible = eyeAt() < film.sheet.z + NEAR.sheet;
    can.visible = f.can === 'lies' && Math.abs(eyeAt() - film.can[1]) < SEEN;
    tin.visible = f.tin === 'lies' && !!at && near;
    if (at) {
      // In its yard it lies on the crate of the three-wheeler; where somebody fell with it, on the ground.
      const home = (film.tins || []).find(([x, z]) => x === at.x && z === at.z);
      tin.position.set(at.x + (home ? Math.sign(at.x) * TIN_ASIDE : 0), home ? TIN_UP + 0.04 : 0.04, at.z);
      ringAt.tin[0] = at.x;
      ringAt.tin[1] = at.z;
    }
    ring({
      can: can.visible, tin: tin.visible,
      gen: f.gen !== 'runs' && f.gen !== 'off' && f.can !== 'lies',
      show: (f.state === 'tail' || f.state === 'change') && f.tin !== 'lies',
      door: (f.state === 'last' || f.state === 'over') && f.door !== 'open' && f.door !== null,
    });
    // The set stutters before it dies, and its lamps with it, twice in a second at the most (or, where less motion is asked for,
    // they are only weak); when it catches again they come up.
    turning += dt;
    const strong = f.gen === 'dead' ? 0 : f.gen === 'dies' ? still ? 0.5 : 0.35 + 0.35 * Math.abs(Math.sin(turning * 7) * Math.sin(turning * 2.3)) : 1;
    current = strong > current ? Math.min(strong, current + dt * 0.9) : strong;
    if (said.current !== current) { said.current = current; for (const i of fed) world.setLampFlicker(i, current); }
    if (said.setColor !== f.gen) { said.setColor = f.gen; const i = (world.glows || []).findIndex((g) => g.id === 'set'); if (i >= 0) { world.glows[i].color = SET[f.gen]; world.setSignal('set', f.gen === 'off' ? 0.4 : 1); } }
    // The desk's lamp: whoever works there sees by it. In the last reel it is out: nothing is wanted there, and what burns is the way.
    const desk = f.state === 'last' || f.state === 'over' ? 0 : 1;
    signal('desk', desk);
    lights.desk.level = desk;
    signal('sill', f.door === null || f.door === 'open' ? 0 : f.door === 'line' ? 0.6 : 1);
    signal('room', f.door === null ? 0 : 1);
    lead(dt, f, metres);
    light(dt);
    if (sheds) sheds.step(dt, f);
  }

  function end() {
    if (sheds) sheds.end();
    if (!lent) return;
    lent.hemi.intensity = lent.was;
    if (lent.moon) lent.moon.intensity = lent.moonWas;
    if (lent.renderer) lent.renderer.toneMappingExposure = lent.eyeWas;
    lent.horizon.copy(lent.sky);
    if (lent.fog) lent.fog.color.copy(lent.fogWas);
    lent = null;
  }

  function drop() {
    end();
    group.removeFromParent();
    if (sheds) sheds.drop();
    world.sheds = null;
    for (const x of mine) x.dispose();
    mine.length = 0;
  }

  return { begin, step, end, drop, group, shades: sheds ? sheds.shades : 0, get picture() { return cloth.picture; }, get light() { return cloth.light; } };
}
