// Guns, grenades and the first-person view-model.
//
//  * Weapon logic: per-slot ammunition, frame-rate independent fire timing, spread and bloom,
//    the reload / switch state machine, hit resolution against zombies, world and barrels, rounds
//    that pierce a line of zombies (sniper rifle).
//  * Grenades and launcher shells: pooled projectiles in the world scene with swept bounces; a
//    grenade goes off on its fuse, a shell on contact once armed (or on a short fuse if not).
//  * View-model: procedurally built pistol, pump shotgun, submachine gun, assault rifle, bolt-action
//    sniper rifle and revolving grenade launcher held by gloved hands, living in a private scene that
//    main.js draws as a second pass (renderViewModel), so the gun never clips into walls.
import * as THREE from 'three';
import {
  TAU, clamp, clamp01, damp, lerp, smoothstep, damageFalloff, rayAABB, pierceDamageMul, weaponAmmoShare,
  shellArmed, shellSelfDamage, shellPoolSize,
} from './mathutil.js';

const DEG = Math.PI / 180;

// ---- gameplay feel (everything that is not a tuning number in CONFIG) -------------------------
const SEMI_HOLD_RATE = 0.6;        // a semi-auto with the trigger held down repeats at this share of its rpm
const PRESS_BUFFER = 0.15;         // a tap this long before the gun is ready still fires once it is
const DRY_CLICK_INTERVAL = 0.45;   // repeat rate of the empty click while the trigger stays down
const BLOOM_HOLD = 1.15;           // bloom starts to recover this many shot intervals after the last round
const AIRBORNE_SPREAD = 1.5;
const ADS_LAMBDA = 16;             // aim-down-sights blend speed (1/s)
const ADS_RECOIL = 0.7;            // view kick multiplier while fully aiming
const MAX_SHOTS_PER_FRAME = 4;
const BARREL_FOOTPRINT = 0.85;     // a world hit this close (XZ) to a barrel's centre is the barrel's own collider

const THROW_TIME = 0.62;           // length of the left-arm swing, seconds
const THROW_RELEASE = 0.2;         // the grenade leaves the hand this long after the key press
const GRENADE_POOL = 8;
const GRENADE_VISUAL_SCALE = 2.6;  // the in-flight mesh is oversized so it reads at night…
const GRENADE_GROW_TIME = 0.35;    // …but leaves the hand at its real size and grows over this long
const GRENADE_REST_SPEED = 1.1;    // impacts slower than this (m/s) settle instead of bouncing
const GRENADE_FRICTION = 0.72;     // share of the tangential speed kept through a bounce
const GRENADE_ROLL_DRAG = 2.6;     // 1/s while rolling on a surface
const GRENADE_SKIN = 0.002;        // stand-off kept from a surface after a bounce
const GRENADE_MAX_BOUNCES = 4;     // per frame
const SHELL_VISUAL_SCALE = 1.8;    // a launcher shell is drawn oversized too, so its flight can be followed
const SHELL_SPAWN_AHEAD = 0.45;    // a shell starts this far ahead of the eye along the aim…
const SHELL_SPAWN_RIGHT = 0.07;    // …and this far right of and below it, where the barrel is
const SHELL_SPAWN_DROP = 0.07;
const SHELL_BOUNCE_SPIN = 9;       // rad/s of tumble a fused shell picks up per m/s of its speed
// What the eye follows at night: the burning tracer at the shell's base as a glow seen from any side,
// a hot streak behind it, and sparks left along the arc (effects.js draws them on 'shell:trail').
const SHELL_FLARE_SIZE = 0.24;     // glow sprite across, in shell units (before SHELL_VISUAL_SCALE)
const SHELL_STREAK_LENGTH = 0.34;  // streak behind the tracer, shell units…
const SHELL_STREAK_RADIUS = 0.015; // …and its radius at the tracer
const SHELL_TRAIL_STEP = 0.22;     // metres of flight between two trail sparks
const SHELL_TRAIL_START = 2.5;     // the trail starts this far from the gun, out of the shooter's face…
const SHELL_GLOW_GROW = 3;         // …and flare and streak grow to full size over this many metres

// ---- view-model presentation -------------------------------------------------------------------
const VIEW_FOV = 56;               // vertical field of view of the private camera, degrees
const VIEW_NEAR = 0.02;
const VIEW_FAR = 8;
const VIEW_MIN_ASPECT = 4 / 3;     // narrower screens show the 4:3 hip picture anchored to the bottom edge
const FLASH_TIME = 0.05;           // muzzle flash visibility, seconds
const ENV_INTENSITY = 1.35;
const BOB_RATE = 9.2;              // rad/s of the walk cycle at full walking speed
const BOB_RATE_SPRINT = 3.6;       // added while sprinting
const LAG_GAIN = 0.011;            // radians of gun lag per rad/s of view rotation
const LAG_MAX_RATE = 9;
const LAG_LAMBDA = 13;
const SPRING_STEP = 1 / 120;       // recoil springs are integrated in steps no longer than this
const BOLT_CYCLE_RATE = 1.15;      // the bolt-action cycle (boltCycle's 0..1) runs this many times a second…
const BOLT_LIFT_ANGLE = 1.05;      // …and turns the handle up this far, radians
const MAG_GRAB = [0.9, 0.2, -0.35];  // how the support hand turns to take a magazine (unless the model says)
const DRUM_TURN_START = 0.06;      // a drum turns on to the next chamber between these two times after a shot (s)
const DRUM_TURN_END = 0.2;

const NEUTRAL_INPUT = Object.freeze({
  fire: false, ads: false, reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0, lookX: 0, lookY: 0,
});

// Palette (sRGB). Kept fairly bright: the private scene is lit like a moonlit night and tone mapped.
const COL = {
  steel: 0x5f646c, steelDark: 0x383c43, steelLight: 0xa3a9b1, bore: 0x040405,
  poly: 0x2b2f34, polyLight: 0x3b4046, rubber: 0x141517,
  wood: 0x80502a, woodDark: 0x4f3018, woodLight: 0x9a6634,
  brass: 0xc79a3e, shell: 0xa8241b,
  glove: 0x33373c, glovePad: 0x4c5158, gloveGuard: 0x5b6068, gloveTrim: 0x1b1c1f, strap: 0x6a6e75,
  sleeve: 0x525b3a, sleeveDark: 0x3c4429,
  tritium: 0xb4ffb8, grenade: 0x5d6a3a, grenadeDark: 0x39422a,
  olive: 0x56603c, oliveDark: 0x3a4128, oliveLight: 0x6d7a4c, round40: 0xb89a3c, round40Tip: 0x4c5a35,
  scopeLens: 0x22384a, tan: 0x7c6c4c, tanDark: 0x5c5038,
};

// =================================================================================================
// Geometry kit. Every model is assembled from primitives that are baked (transform + vertex
// colour) into ONE merged geometry per material and rigid node, so a complete gun with both
// hands costs about a dozen draw calls. All of this runs once, at construction.
//
// Guns are authored in "bore coordinates": u = distance forward along the barrel, v = height,
// x = to the right. In three.js axes that is (x, v, -u).
// =================================================================================================
const _mat = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _vc = new THREE.Vector3();
const _color = new THREE.Color();
const AXIS_Y = new THREE.Vector3(0, 1, 0);

/** Bore coordinates → [x, y, z]. */
function at(u, v, x = 0) { return [x, v, -u]; }

function toVec2(flat) {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return out;
}

function extrude(flat, depth, bevel, hole) {
  const shape = new THREE.Shape(toVec2(flat));
  if (hole) shape.holes.push(new THREE.Path(toVec2(hole)));
  // The bevel is cut INTO the authored outline (bevelOffset), so sizes stay exactly as written.
  return new THREE.ExtrudeGeometry(shape, {
    depth: depth - 2 * bevel, steps: 1, curveSegments: 1,
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1,
  });
}

/** Collects the primitives of one rigid node; build() turns them into one mesh per material. */
function createParts() {
  const buckets = new Map();   // material key → { position, normal, color } flat arrays

  function bake(mat, geometry, hex) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    let b = buckets.get(mat);
    if (!b) { b = { position: [], normal: [], color: [] }; buckets.set(mat, b); }
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    _color.set(hex);
    for (let i = 0; i < p.length; i += 3) {
      b.position.push(p[i], p[i + 1], p[i + 2]);
      b.normal.push(n[i], n[i + 1], n[i + 2]);
      b.color.push(_color.r, _color.g, _color.b);
    }
  }

  return {
    /** Box spanning u0..u1 / v0..v1, `width` wide around x; optional pitch (rx) and roll (rz). */
    box(mat, hex, u0, u1, v0, v1, width, x = 0, rx = 0, rz = 0) {
      const g = new THREE.BoxGeometry(width, v1 - v0, u1 - u0);
      _quat.setFromEuler(_euler.set(rx, 0, rz));
      g.applyMatrix4(_mat.compose(_pos.set(x, (v0 + v1) / 2, -(u0 + u1) / 2), _quat, _one));
      bake(mat, g, hex);
    },

    /** Cylinder along the bore from u0 to u1 at height v. opt: { x, front, segs, flat, turn }. */
    rod(mat, hex, u0, u1, v, radius, opt = {}) {
      let g = new THREE.CylinderGeometry(opt.front ?? radius, radius, u1 - u0, opt.segs || 12);
      if (opt.turn) g.rotateY(opt.turn);
      if (opt.flat) { g = g.toNonIndexed(); g.computeVertexNormals(); }   // faceted, e.g. an octagonal handguard
      g.rotateX(-Math.PI / 2);   // cylinder axis (+Y, the "front" radius end) → forward (−Z)
      g.translate(opt.x || 0, v, -(u0 + u1) / 2);
      bake(mat, g, hex);
    },

    /** Cylinder across the gun (along x) — pins, buttons, knobs. */
    stud(mat, hex, u, v, x0, x1, radius, segs = 10) {
      const g = new THREE.CylinderGeometry(radius, radius, Math.abs(x1 - x0), segs);
      g.rotateZ(Math.PI / 2);
      g.translate((x0 + x1) / 2, v, -u);
      bake(mat, g, hex);
    },

    /** Axis-aligned ellipsoid at c = [x, y, z]. */
    ball(mat, hex, c, rx, ry = rx, rz = rx) {
      const g = new THREE.SphereGeometry(1, 10, 8);
      g.scale(rx, ry, rz);
      g.translate(c[0], c[1], c[2]);
      bake(mat, g, hex);
    },

    /** Ellipsoid with explicit semi-axis vectors (arrays). */
    blob(mat, hex, c, ax, ay, az) {
      const g = new THREE.SphereGeometry(1, 16, 10);
      _mat.set(ax[0], ay[0], az[0], c[0], ax[1], ay[1], az[1], c[1], ax[2], ay[2], az[2], c[2], 0, 0, 0, 1);
      if (_mat.determinant() < 0) {   // keep the triangles facing outwards
        _mat.set(ax[0], ay[0], -az[0], c[0], ax[1], ay[1], -az[1], c[1], ax[2], ay[2], -az[2], c[2], 0, 0, 0, 1);
      }
      g.applyMatrix4(_mat);
      bake(mat, g, hex);
    },

    /** Capsule (ra === rb) or tapered cylinder between two points a → b (arrays). */
    limb(mat, hex, a, b, ra, rb = ra) {
      _va.fromArray(a);
      _vb.fromArray(b);
      const length = _va.distanceTo(_vb);
      _vc.subVectors(_vb, _va).normalize();
      const around = Math.max(ra, rb) > 0.014 ? 16 : 8;
      const g = ra === rb ? new THREE.CapsuleGeometry(ra, length, 3, around) : new THREE.CylinderGeometry(rb, ra, length, around);
      _quat.setFromUnitVectors(AXIS_Y, _vc);
      g.applyMatrix4(_mat.compose(_pos.addVectors(_va, _vb).multiplyScalar(0.5), _quat, _one));
      bake(mat, g, hex);
    },

    /** Side profile [u, v, u, v, …] extruded across the gun. opt: { x, bevel, hole }. */
    profile(mat, hex, pts, width, opt = {}) {
      const bevel = opt.bevel ?? 0.0012;
      const g = extrude(pts, width, bevel, opt.hole);
      g.rotateY(Math.PI / 2);   // shape X (forward) → −Z, extrusion → +X
      g.translate((opt.x || 0) - width / 2 + bevel, 0, 0);
      bake(mat, g, hex);
    },

    /** Cross-section [x, v, x, v, …] extruded along the bore from u0 to u1. */
    section(mat, hex, pts, u0, u1, bevel = 0.001) {
      const g = extrude(pts, u1 - u0, bevel, null);
      g.translate(0, 0, -u1 + bevel);
      bake(mat, g, hex);
    },

    build(group, materials) {
      for (const [key, b] of buckets) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(b.position, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(b.normal, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(b.color, 3));
        const mesh = new THREE.Mesh(g, materials[key]);
        mesh.frustumCulled = false;      // always in front of the camera
        mesh.matrixAutoUpdate = false;   // rigid inside its node
        group.add(mesh);
      }
    },
  };
}

/**
 * A view-model under construction. The grip point (bore coordinates) becomes the origin of
 * `root`, so every pose and recoil rotation pivots around the firing hand.
 */
function createModel(id, gripU, gripV) {
  const root = new THREE.Group();
  root.name = `viewmodel-${id}`;
  const body = new THREE.Group();
  body.position.set(0, -gripV, gripU);
  root.add(body);
  const pending = [];

  const model = {
    id, root, body, gripU, gripV,
    nodes: {},
    muzzle: new THREE.Vector3(),   // in root space, set by setMuzzle
    leftHand: null, rightHand: null,
    /** Parts collector for a new rigid node (a Group under `parent`, kept in nodes[name]). */
    node(name, parent = body) {
      const group = new THREE.Group();
      parent.add(group);
      model.nodes[name] = group;
      const parts = createParts();
      pending.push([parts, group]);
      return parts;
    },
    setMuzzle(u, v) { model.muzzle.set(0, v - gripV, -u + gripU); },
    finish(materials) {
      for (const [parts, group] of pending) parts.build(group, materials);
      pending.length = 0;
    },
  };
  model.fixed = model.node('fixed');
  return model;
}

/**
 * Gloved hand with forearm, clamped around a grip. The grip is described in body space:
 * `origin` on its axis (the pivot of the hand's group), unit vector `cz` along the axis
 * (index finger → little finger) and `cy` pointing away from the side the fingers cross.
 * Angles around the grip: 0° = where the fingers cross, 90° = the palm side, 180° = the heel.
 *   o.side      +1 right hand, −1 left hand (mirrors the palm side)
 *   o.rx, o.ry  half extents of the grip across / along cy
 *   o.fingers   [{ z, r }] wrapped fingers at axis offset z;  o.angles = the four joint angles
 *   o.chains    explicit digits: { r, pts: [[x,y,z]…] } in body space or { r, ring: [[deg, d, z]…] }
 *   o.palm      [{ a, d, r, z0, z1 }] capsules lying along the grip
 *   o.plate     { a, d, z, rt, rn, rz } hard knuckle guard on the back of the hand
 *   o.wrist, o.elbow  body-space points of the forearm
 */
function addHand(model, name, o) {
  const parts = model.node(name);
  const group = model.nodes[name];
  const [ox, oy, oz] = o.origin;
  group.position.set(ox, oy, oz);
  const cy = _va.fromArray(o.cy).normalize().toArray();
  const cz = _vb.fromArray(o.cz).normalize().toArray();
  const cx = _vc.crossVectors(_va, _vb).toArray();

  const ring = (deg, d, z) => {
    const a = deg * DEG;
    const X = o.side * Math.sin(a) * (o.rx + d);
    const Y = -Math.cos(a) * (o.ry + d);
    return [cx[0] * X + cy[0] * Y + cz[0] * z, cx[1] * X + cy[1] * Y + cz[1] * z, cx[2] * X + cy[2] * Y + cz[2] * z];
  };
  const rel = (p) => [p[0] - ox, p[1] - oy, p[2] - oz];
  const chain = (pts, r) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const last = i === pts.length - 2;
      parts.limb('fabric', last ? COL.glovePad : COL.glove, pts[i], pts[i + 1], last ? r * 0.94 : r);
    }
  };

  for (const f of o.fingers) {
    chain(o.angles.map((deg) => ring(deg, f.r, f.z)), f.r);
    parts.ball('fabric', COL.glovePad, ring(o.angles[0], f.r * 1.35, f.z), f.r * 1.12);   // padded knuckle
  }
  for (const c of o.chains) {
    chain(c.pts ? c.pts.map(rel) : c.ring.map((q) => ring(q[0], q[1], q[2])), c.r);
  }
  for (const p of o.palm) parts.limb('fabric', COL.glove, ring(p.a, p.d, p.z0), ring(p.a, p.d, p.z1), p.r);
  if (o.plate) {
    const p = o.plate;
    const c = ring(p.a, p.d, p.z);
    const a = p.a * DEG;
    const n = [o.side * Math.sin(a), -Math.cos(a)];   // outward normal in the (cx, cy) plane
    const t = [-n[1], n[0]];
    const mix = (e, s) => [(cx[0] * e[0] + cy[0] * e[1]) * s, (cx[1] * e[0] + cy[1] * e[1]) * s, (cx[2] * e[0] + cy[2] * e[1]) * s];
    parts.blob('fabric', COL.gloveGuard, c, mix(t, p.rt), mix(n, p.rn), [cz[0] * p.rz, cz[1] * p.rz, cz[2] * p.rz]);
  }

  // Wrist, glove cuff with strap, olive sleeve.
  const w = rel(o.wrist);
  const e = rel(o.elbow);
  const dir = _va.fromArray(e).sub(_vb.fromArray(w)).normalize().toArray();
  const along = (d) => [w[0] + dir[0] * d, w[1] + dir[1] * d, w[2] + dir[2] * d];
  const heel = o.palm[0];
  parts.limb('fabric', COL.glove, ring(heel.a, heel.d, heel.z1 * 0.4), along(0.012), 0.0215);
  parts.limb('fabric', COL.glove, along(-0.012), along(0.062), 0.03, 0.033);
  parts.limb('fabric', COL.strap, along(0.022), along(0.036), 0.0328, 0.0336);
  parts.limb('fabric', COL.gloveTrim, along(0.056), along(0.066), 0.0345, 0.0345);
  parts.limb('fabric', COL.sleeveDark, along(0.06), along(0.085), 0.037, 0.0385);
  parts.limb('fabric', COL.sleeve, along(0.08), e, 0.0365, 0.05);
  for (let i = 0; i < 4; i++) {   // folds in the cloth
    const d = 0.125 + i * 0.062 + (i % 2) * 0.012;
    const r = 0.0376 + d * 0.0318;
    parts.limb('fabric', COL.sleeveDark, along(d), along(d + 0.009), r, r + 0.0006);
  }
  return group;
}

/** Fragmentation grenade (about 7 cm tall), standing on y; returns a merged geometry. */
function buildGrenadeGeometry() {
  const parts = createParts();
  parts.ball('body', COL.grenade, [0, 0, 0], 0.03, 0.034, 0.03);
  parts.limb('body', COL.grenadeDark, [0, -0.014, 0], [0, 0.014, 0], 0.0308, 0.0308);   // waist band
  parts.limb('body', COL.steelDark, [0, 0.028, 0], [0, 0.046, 0], 0.012, 0.01);          // fuse housing
  parts.limb('body', COL.steel, [0.004, 0.046, 0], [0.03, 0.02, 0], 0.0045, 0.0035);     // safety lever
  const holder = new THREE.Group();
  parts.build(holder, { body: null });
  return holder.children[0].geometry;
}

// =================================================================================================
// The six guns. Proportions are those of generic service firearms; nothing is copied from a
// specific real or fictional design.
// Each model says how its action moves (`action`): 'slide' (pistol), 'pump' (a fore-end racked after
// every shot, reloaded round by round through a port: shotgun), 'drum' (a cylinder that turns on to
// the next chamber after every shot, reloaded round by round through a gate: launcher), 'bolt'
// (worked by hand after every shot: sniper rifle) or 'auto' (a bolt that cycles by itself: rifle,
// SMG). A magazine gun's support hand reaches `magReach` [x, y, z, travel] from its rest to the
// magazine on a reload; a pump or drum gun's goes to `port` [x, y, z, push], at its loading port.
// =================================================================================================

function buildPistol() {
  const m = createModel('pistol', -0.036, -0.079);
  const f = m.fixed;

  // Polymer frame with dust cover, grip and beavertail (one side profile).
  f.profile('polymer', COL.poly, [
    -0.057, -0.020, -0.048, -0.011, 0.128, -0.011, 0.128, -0.022, 0.118, -0.029, 0.016, -0.029,
    0.011, -0.036, -0.026, -0.121, -0.082, -0.121, -0.058, -0.050, -0.053, -0.032,
  ], 0.027, { bevel: 0.0022 });
  f.profile('polymer', COL.polyLight, [0.000, -0.046, -0.030, -0.113, -0.071, -0.113, -0.051, -0.046], 0.0302, { bevel: 0.0012 });   // grip panels
  for (let i = 0; i < 3; i++) f.box('polymer', COL.rubber, 0.082 + i * 0.013, 0.089 + i * 0.013, -0.033, -0.028, 0.02);            // accessory rail
  f.profile('polymer', COL.poly, [0.014, -0.029, 0.082, -0.029, 0.082, -0.047, 0.070, -0.064, 0.002, -0.064, -0.004, -0.050], 0.013, {
    bevel: 0.0015, hole: [0.020, -0.033, 0.076, -0.033, 0.076, -0.046, 0.067, -0.058, 0.008, -0.058, 0.004, -0.050],
  });
  f.profile('metal', COL.steelDark, [0.040, -0.030, 0.046, -0.030, 0.044, -0.044, 0.048, -0.053, 0.044, -0.054, 0.038, -0.044], 0.006, { bevel: 0.0008 });   // trigger
  f.box('metal', COL.steel, -0.012, 0.022, -0.0172, -0.0125, 0.0022, -0.0142);      // slide stop
  f.box('metal', COL.steelDark, 0.040, 0.052, -0.0205, -0.0165, 0.0018, -0.0139);   // takedown tab
  f.stud('polymer', COL.polyLight, 0.006, -0.040, -0.0165, -0.0135, 0.0042);        // magazine release
  // Barrel: fixed to the frame, so it shows when the slide runs back.
  f.rod('metal', COL.steelLight, 0.0, 0.1405, 0, 0.0068);
  f.rod('polymer', COL.bore, 0.1403, 0.1409, 0, 0.0044);

  const s = m.node('slide');
  s.section('metal', COL.steel, [-0.0135, -0.012, 0.0135, -0.012, 0.0135, 0.009, 0.0095, 0.0165, -0.0095, 0.0165, -0.0135, 0.009], -0.047, 0.136, 0.0012);
  for (let i = 0; i < 6; i++) {   // cocking serrations, both sides
    const u = -0.042 + i * 0.0052;
    s.box('metal', COL.steelDark, u, u + 0.0026, -0.009, 0.0085, 0.0012, -0.0136);
    s.box('metal', COL.steelDark, u, u + 0.0026, -0.009, 0.0085, 0.0012, 0.0136);
  }
  s.box('polymer', COL.bore, 0.022, 0.058, 0.0162, 0.0168, 0.0092, 0.0048);         // ejection port (top)
  s.box('polymer', COL.bore, 0.022, 0.058, 0.002, 0.0092, 0.001, 0.0133);           // ejection port (side)
  s.box('metal', COL.steelLight, 0.024, 0.042, 0.0164, 0.017, 0.0072, 0.0048);      // barrel hood showing in the port
  s.box('metal', COL.steelDark, -0.0478, -0.047, -0.009, 0.009, 0.017);             // striker plate
  s.rod('polymer', COL.bore, 0.1358, 0.1364, -0.0068, 0.0032);                      // recoil spring guide
  s.box('metal', COL.steelLight, -0.047, 0.136, 0.0163, 0.0167, 0.0012, -0.0092);   // worn top edges
  s.box('metal', COL.steelLight, -0.047, 0.136, 0.0163, 0.0167, 0.0012, 0.0092);
  // Sights: U-notch rear with two dots, blade front with one.
  s.box('metal', COL.steelDark, -0.044, -0.030, 0.0165, 0.0192, 0.024);
  s.box('metal', COL.steelDark, -0.044, -0.031, 0.0192, 0.0238, 0.0068, -0.0078);
  s.box('metal', COL.steelDark, -0.044, -0.031, 0.0192, 0.0238, 0.0068, 0.0078);
  s.box('glow', COL.tritium, -0.0444, -0.044, 0.0204, 0.0226, 0.0022, -0.0078);
  s.box('glow', COL.tritium, -0.0444, -0.044, 0.0204, 0.0226, 0.0022, 0.0078);
  s.box('metal', COL.steelDark, 0.117, 0.129, 0.0165, 0.0228, 0.0036);
  s.box('glow', COL.tritium, 0.1166, 0.117, 0.0198, 0.022, 0.0022);

  const mag = m.node('mag');
  mag.profile('metal', COL.steelDark, [0.002, -0.045, -0.046, -0.045, -0.076, -0.122, -0.030, -0.122], 0.021, { bevel: 0.001 });
  mag.profile('polymer', COL.rubber, [-0.022, -0.121, -0.086, -0.121, -0.088, -0.130, -0.020, -0.130], 0.029, { bevel: 0.0015 });
  mag.rod('metal', COL.brass, -0.040, -0.006, -0.0425, 0.0046, { segs: 8 });

  m.setMuzzle(0.143, 0);
  m.sightV = 0.0238;
  m.magAxis = [0, -0.917, 0.399];   // out of the grip, in body space
  m.action = 'slide';

  const cy = [0, 0.399, 0.917];
  const cz = [0, -0.917, 0.399];
  m.rightHand = addHand(m, 'rightHand', {
    side: 1, origin: at(-0.036, -0.079), cy, cz, rx: 0.0145, ry: 0.0275,
    fingers: [{ z: -0.026, r: 0.0092 }, { z: -0.007, r: 0.0092 }, { z: 0.012, r: 0.0086 }],
    angles: [64, 10, -48, -80],
    chains: [
      { r: 0.0088, pts: [at(-0.012, -0.030, 0.021), at(0.026, -0.030, 0.019), at(0.044, -0.040, 0.010), at(0.046, -0.046, -0.002)] },       // index, on the trigger
      { r: 0.0098, pts: [at(-0.060, -0.026, 0.008), at(-0.052, -0.021, -0.016), at(-0.022, -0.021, -0.0235), at(0.004, -0.022, -0.024)] },  // thumb, high along the frame
    ],
    palm: [{ a: 95, d: 0.011, r: 0.017, z0: -0.034, z1: 0.026 }, { a: 150, d: 0.010, r: 0.0165, z0: -0.036, z1: 0.004 }],
    wrist: at(-0.094, -0.090, 0.028), elbow: at(-0.094 - 0.42, -0.090 - 0.225, 0.028 + 0.15),
  });
  m.leftHand = addHand(m, 'leftHand', {
    side: -1, origin: at(-0.034, -0.086), cy, cz, rx: 0.0235, ry: 0.046,
    fingers: [{ z: -0.030, r: 0.0092 }, { z: -0.011, r: 0.0092 }, { z: 0.008, r: 0.0092 }, { z: 0.026, r: 0.0085 }],
    angles: [58, 6, -50, -92],
    chains: [
      { r: 0.0098, pts: [at(-0.052, -0.052, -0.036), at(-0.020, -0.041, -0.034), at(0.012, -0.037, -0.030), at(0.036, -0.036, -0.027)] },   // thumb, forward under the slide
    ],
    palm: [{ a: 92, d: 0.012, r: 0.0175, z0: -0.034, z1: 0.032 }, { a: 140, d: 0.010, r: 0.016, z0: -0.030, z1: 0.010 }],
    plate: { a: 88, d: 0.0305, z: 0.0, rt: 0.02, rn: 0.005, rz: 0.026 },
    wrist: at(-0.090, -0.120, -0.042), elbow: at(-0.090 - 0.38, -0.120 - 0.25, -0.042 - 0.21),
  });
  return m;
}

function buildShotgun() {
  const m = createModel('shotgun', -0.092, -0.052);
  const f = m.fixed;

  // Receiver.
  f.section('metal', COL.steel, [-0.019, -0.046, 0.019, -0.046, 0.019, 0.012, 0.012, 0.022, -0.012, 0.022, -0.019, 0.012], -0.030, 0.200, 0.0018);
  f.box('polymer', COL.bore, 0.070, 0.150, -0.012, 0.010, 0.001, 0.0192);            // ejection port
  f.box('polymer', COL.bore, 0.030, 0.120, -0.0468, -0.0458, 0.024);                 // loading port
  f.box('metal', COL.steelLight, 0.036, 0.114, -0.0473, -0.0466, 0.018);             // shell lifter
  f.box('metal', COL.steelLight, -0.030, 0.200, 0.0218, 0.0222, 0.0014, -0.0118);    // worn top edges
  f.box('metal', COL.steelLight, -0.030, 0.200, 0.0218, 0.0222, 0.0014, 0.0118);
  f.stud('metal', COL.steelDark, 0.050, -0.030, -0.0198, -0.0188, 0.003);
  f.stud('metal', COL.steelDark, 0.105, -0.030, -0.0198, -0.0188, 0.003);
  f.stud('metal', COL.steelLight, -0.006, -0.038, -0.0205, -0.0188, 0.004);          // safety
  f.profile('metal', COL.steelDark, [-0.012, -0.046, 0.075, -0.046, 0.070, -0.062, 0.050, -0.080, 0.008, -0.080, -0.012, -0.064], 0.012, {
    bevel: 0.0015, hole: [-0.004, -0.050, 0.066, -0.050, 0.063, -0.060, 0.047, -0.074, 0.012, -0.074, -0.004, -0.062],
  });
  f.profile('metal', COL.steelLight, [0.030, -0.047, 0.037, -0.047, 0.035, -0.060, 0.039, -0.069, 0.035, -0.070, 0.029, -0.060], 0.006, { bevel: 0.0008 });

  // Shell carrier on the left side of the receiver: five spare rounds, brass up.
  f.box('polymer', COL.rubber, 0.044, 0.166, -0.032, 0.006, 0.0034, -0.0206);
  for (let i = 0; i < 5; i++) {
    const u = 0.058 + i * 0.0235;
    f.limb('polymer', COL.shell, at(u, -0.036, -0.0318), at(u, 0.008, -0.0318), 0.0098, 0.00981);
    f.limb('metal', COL.brass, at(u, 0.008, -0.0318), at(u, 0.019, -0.0318), 0.0102, 0.01021);
  }
  f.box('polymer', COL.rubber, 0.046, 0.164, -0.016, -0.006, 0.0215, -0.0318);

  // Barrel with ventilated rib and brass bead, magazine tube with cap and barrel band.
  f.rod('metal', COL.steel, 0.200, 0.722, 0.004, 0.0112, { segs: 14 });
  f.rod('metal', COL.steelDark, 0.704, 0.7225, 0.004, 0.0128, { segs: 14 });
  f.rod('polymer', COL.bore, 0.7222, 0.7228, 0.004, 0.0088);
  f.box('metal', COL.steelDark, 0.200, 0.716, 0.0168, 0.0196, 0.0076);
  for (let i = 0; i < 8; i++) f.box('metal', COL.steelDark, 0.222 + i * 0.066, 0.231 + i * 0.066, 0.0145, 0.0170, 0.004);
  f.ball('metal', COL.brass, at(0.706, 0.0226), 0.0034);
  f.rod('metal', COL.steel, 0.200, 0.600, -0.027, 0.0108, { segs: 14 });
  f.rod('metal', COL.steelDark, 0.600, 0.622, -0.027, 0.0124, { segs: 14 });
  f.rod('metal', COL.steelLight, 0.622, 0.628, -0.027, 0.0062);
  f.rod('metal', COL.steelDark, 0.578, 0.592, 0.004, 0.0136, { segs: 14 });
  f.rod('metal', COL.steelDark, 0.578, 0.592, -0.027, 0.0132, { segs: 14 });
  f.box('metal', COL.steelDark, 0.578, 0.592, -0.027, 0.004, 0.012);

  // Walnut stock with rubber recoil pad.
  f.profile('wood', COL.wood, [
    -0.028, 0.010, -0.028, -0.044, -0.052, -0.048, -0.082, -0.078, -0.098, -0.102, -0.120, -0.098, -0.128, -0.068,
    -0.172, -0.064, -0.365, -0.150, -0.365, -0.030, -0.150, -0.010, -0.100, -0.014, -0.060, -0.008,
  ], 0.034, { bevel: 0.006 });
  f.profile('polymer', COL.rubber, [-0.363, -0.028, -0.363, -0.152, -0.384, -0.150, -0.384, -0.030], 0.036, { bevel: 0.004 });
  f.profile('wood', COL.woodDark, [-0.066, -0.050, -0.088, -0.074, -0.100, -0.096, -0.116, -0.092, -0.120, -0.066, -0.100, -0.030], 0.0346, { bevel: 0.003 });   // chequered grip

  // Bolt, linked to the pump: it uncovers the ejection port when the action opens.
  const bolt = m.node('bolt');
  bolt.box('metal', COL.steelLight, 0.074, 0.146, -0.010, 0.008, 0.0008, 0.0196);

  // Wooden pump with ribs and the action bars that run into the receiver.
  const p = m.node('pump');
  p.rod('wood', COL.wood, 0.305, 0.475, -0.0305, 0.0225, { segs: 14 });
  p.rod('wood', COL.woodDark, 0.297, 0.305, -0.0305, 0.019, { front: 0.0225, segs: 14 });
  p.rod('wood', COL.woodDark, 0.475, 0.483, -0.0305, 0.0225, { front: 0.019, segs: 14 });
  for (let i = 0; i < 7; i++) p.rod('wood', COL.woodLight, 0.322 + i * 0.021, 0.329 + i * 0.021, -0.0305, 0.0236, { segs: 14 });
  p.box('metal', COL.steelDark, 0.212, 0.310, -0.031, -0.024, 0.0026, -0.0128);
  p.box('metal', COL.steelDark, 0.212, 0.310, -0.031, -0.024, 0.0026, 0.0128);

  m.setMuzzle(0.728, 0.004);
  m.sightV = 0.026;
  m.pumpTravel = 0.088;
  m.action = 'pump';
  m.port = [0.02, -0.052, 0.27, 0.03];
  m.shellPush = 0.05;

  m.rightHand = addHand(m, 'rightHand', {
    side: 1, origin: at(-0.092, -0.052), cy: [0, 0.525, 0.851], cz: [0, -0.851, 0.525], rx: 0.017, ry: 0.0225,
    fingers: [{ z: -0.020, r: 0.0092 }, { z: -0.001, r: 0.0092 }, { z: 0.018, r: 0.0086 }],
    angles: [64, 10, -50, -92],
    chains: [
      { r: 0.0088, pts: [at(-0.042, -0.042, 0.025), at(-0.004, -0.047, 0.023), at(0.024, -0.055, 0.012), at(0.031, -0.059, 0.0)] },      // index
      { r: 0.0098, pts: [at(-0.116, -0.014, 0.016), at(-0.094, -0.011, 0.0235), at(-0.068, -0.010, 0.0245), at(-0.046, -0.012, 0.0235)] },   // thumb along the right side, clear of the sight line
    ],
    palm: [{ a: 95, d: 0.011, r: 0.017, z0: -0.030, z1: 0.026 }, { a: 150, d: 0.010, r: 0.0165, z0: -0.032, z1: 0.004 }],
    wrist: at(-0.158, -0.082, 0.032), elbow: at(-0.158 - 0.43, -0.082 - 0.21, 0.032 + 0.125),
  });
  m.leftHand = addHand(m, 'leftHand', {
    side: -1, origin: at(0.390, -0.0305), cy: [0, 1, 0], cz: [0, 0, 1], rx: 0.0236, ry: 0.0236,
    fingers: [{ z: -0.032, r: 0.0092 }, { z: -0.011, r: 0.0095 }, { z: 0.010, r: 0.0092 }, { z: 0.030, r: 0.0085 }],
    angles: [35, -25, -80, -128],
    chains: [{ r: 0.0098, ring: [[122, 0.009, 0.032], [140, 0.009, -0.004], [150, 0.009, -0.038]] }],   // thumb along the left side
    palm: [{ a: 75, d: 0.013, r: 0.018, z0: -0.036, z1: 0.040 }, { a: 115, d: 0.011, r: 0.016, z0: -0.004, z1: 0.044 }],
    plate: { a: 72, d: 0.0335, z: 0.002, rt: 0.02, rn: 0.005, rz: 0.026 },
    wrist: at(0.312, -0.062, -0.048), elbow: at(0.312 - 0.385, -0.062 - 0.275, -0.048 - 0.16),
  });

  // Shell the left hand feeds during a reload (shown only then).
  const shell = m.node('shell', m.leftHand);
  shell.rod('polymer', COL.shell, -0.022, 0.034, 0, 0.0098, { segs: 10 });
  shell.rod('metal', COL.brass, -0.034, -0.022, 0, 0.0102, { segs: 10 });
  m.nodes.shell.position.set(0, 0.006, -0.01);
  m.nodes.shell.visible = false;
  return m;
}

function buildRifle() {
  const m = createModel('rifle', -0.026, -0.098);
  const f = m.fixed;

  // Upper receiver with a full-length accessory rail.
  f.section('metal', COL.steel, [-0.018, -0.022, 0.018, -0.022, 0.018, 0.018, 0.012, 0.028, -0.012, 0.028, -0.018, 0.018], -0.065, 0.145, 0.0015);
  f.box('metal', COL.steelDark, -0.060, 0.402, 0.0265, 0.0312, 0.016);
  for (let i = 0; i < 43; i++) {
    const u = -0.057 + i * 0.0106;
    f.box('metal', COL.steelDark, u, u + 0.0056, 0.031, 0.0346, 0.021);
  }
  f.box('polymer', COL.bore, 0.030, 0.095, -0.008, 0.012, 0.0008, 0.0182);            // ejection port
  f.rod('metal', COL.steelDark, 0.030, 0.095, -0.011, 0.002, { x: 0.0186, segs: 6 });   // dust-cover hinge
  f.box('metal', COL.steelDark, 0.000, 0.020, -0.006, 0.012, 0.006, 0.020);           // case deflector
  f.box('metal', COL.steelDark, -0.076, -0.060, 0.016, 0.0255, 0.040);                // charging handle
  f.box('metal', COL.steel, -0.0768, -0.076, 0.018, 0.0235, 0.010, -0.014);

  // Lower receiver with magazine well, controls on the left side.
  f.profile('metal', COL.steelDark, [-0.065, -0.020, 0.126, -0.020, 0.126, -0.070, 0.062, -0.077, 0.058, -0.052, 0.000, -0.052, -0.010, -0.058, -0.065, -0.058], 0.034, { bevel: 0.002 });
  f.stud('metal', COL.steelLight, -0.022, -0.036, -0.0196, -0.0168, 0.0046);
  f.box('metal', COL.steelLight, -0.036, -0.022, -0.0385, -0.0335, 0.0018, -0.0178);   // selector lever
  f.box('metal', COL.steel, 0.044, 0.058, -0.036, -0.012, 0.0022, -0.0178);            // bolt catch
  f.stud('metal', COL.steelLight, 0.112, -0.030, -0.0178, -0.0168, 0.003);
  f.stud('metal', COL.steelLight, -0.052, -0.030, -0.0178, -0.0168, 0.003);
  f.profile('metal', COL.steelDark, [-0.004, -0.052, 0.066, -0.052, 0.066, -0.088, -0.004, -0.088], 0.011, {
    bevel: 0.0012, hole: [0.000, -0.056, 0.062, -0.056, 0.062, -0.084, 0.000, -0.084],
  });
  f.profile('metal', COL.steelLight, [0.024, -0.053, 0.031, -0.053, 0.029, -0.066, 0.033, -0.075, 0.029, -0.076, 0.023, -0.066], 0.006, { bevel: 0.0008 });

  // Pistol grip.
  f.profile('polymer', COL.poly, [-0.048, -0.056, 0.002, -0.056, -0.004, -0.072, -0.022, -0.142, -0.064, -0.146, -0.052, -0.085], 0.027, { bevel: 0.004 });
  f.profile('polymer', COL.polyLight, [-0.012, -0.078, -0.027, -0.134, -0.056, -0.137, -0.046, -0.082], 0.0284, { bevel: 0.0015 });

  // Octagonal handguard with cooling slots.
  f.rod('polymer', COL.poly, 0.145, 0.405, -0.002, 0.0282, { segs: 8, flat: true, turn: Math.PI / 8 });
  f.rod('metal', COL.steelDark, 0.405, 0.413, -0.002, 0.0235, { segs: 8, flat: true, turn: Math.PI / 8 });
  for (let i = 0; i < 5; i++) {
    const u = 0.168 + i * 0.046;
    f.box('polymer', COL.bore, u, u + 0.028, -0.008, 0.004, 0.0012, -0.0262);
    f.box('polymer', COL.bore, u, u + 0.028, -0.008, 0.004, 0.0012, 0.0262);
    f.box('polymer', COL.bore, u, u + 0.028, 0.0106, 0.0226, 0.0012, -0.0186, 0, -Math.PI / 4);
    f.box('polymer', COL.bore, u, u + 0.028, 0.0106, 0.0226, 0.0012, 0.0186, 0, Math.PI / 4);
  }

  // Gas block with folded front sight, barrel, slotted flash hider.
  f.box('metal', COL.steelDark, 0.430, 0.456, -0.014, 0.020, 0.022);
  f.box('metal', COL.steelDark, 0.432, 0.453, 0.020, 0.029, 0.014);
  f.rod('metal', COL.steel, 0.405, 0.560, 0, 0.0086);
  f.rod('metal', COL.steelDark, 0.535, 0.586, 0, 0.0116, { segs: 10 });
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    f.box('polymer', COL.bore, 0.548, 0.579, Math.sin(a) * 0.0114 - 0.002, Math.sin(a) * 0.0114 + 0.002, 0.0012, Math.cos(a) * 0.0114, 0, a);
  }
  f.rod('polymer', COL.bore, 0.5858, 0.5864, 0, 0.0056);

  // Buffer tube and polymer stock.
  f.rod('metal', COL.steelDark, -0.262, -0.065, 0.004, 0.0125);
  f.rod('metal', COL.steel, -0.076, -0.065, 0.004, 0.0165, { segs: 10, flat: true });
  f.profile('polymer', COL.poly, [-0.130, 0.026, -0.286, 0.026, -0.292, -0.095, -0.262, -0.095, -0.215, -0.030, -0.130, -0.022], 0.036, { bevel: 0.004 });
  f.box('polymer', COL.rubber, -0.304, -0.288, -0.097, 0.028, 0.038);

  // Holographic sight: low base, open hood, tinted window.
  f.box('metal', COL.steelDark, 0.008, 0.052, 0.0285, 0.0362, 0.040);                 // rail clamp
  f.stud('metal', COL.steelLight, 0.030, 0.0325, -0.0245, -0.020, 0.0045);
  f.box('polymer', COL.poly, -0.004, 0.072, 0.0346, 0.0475, 0.034);
  f.stud('polymer', COL.polyLight, 0.006, 0.041, -0.0205, -0.017, 0.0042);
  f.box('polymer', COL.poly, 0.030, 0.064, 0.047, 0.083, 0.0032, -0.0156);
  f.box('polymer', COL.poly, 0.030, 0.064, 0.047, 0.083, 0.0032, 0.0156);
  f.box('polymer', COL.poly, 0.030, 0.064, 0.0808, 0.084, 0.0344);
  f.box('polymer', COL.poly, -0.004, 0.030, 0.0475, 0.0555, 0.0032, -0.0156, 0.0);
  f.box('polymer', COL.poly, -0.004, 0.030, 0.0475, 0.0555, 0.0032, 0.0156, 0.0);
  f.box('glass', 0xffffff, 0.046, 0.0464, 0.048, 0.0808, 0.028);
  f.box('metal', COL.steelDark, -0.052, -0.022, 0.0346, 0.041, 0.016);                // folded rear sight

  const bolt = m.node('bolt');
  bolt.box('metal', COL.steelLight, 0.034, 0.091, -0.006, 0.010, 0.0006, 0.0187);

  const mag = m.node('mag');
  mag.profile('metal', COL.steel, [0.064, -0.040, 0.122, -0.040, 0.127, -0.095, 0.142, -0.150, 0.162, -0.198, 0.102, -0.214, 0.084, -0.160, 0.070, -0.100], 0.024, { bevel: 0.002 });
  mag.profile('metal', COL.steelDark, [0.086, -0.086, 0.094, -0.085, 0.124, -0.200, 0.116, -0.202], 0.0252, { bevel: 0.0006 });
  mag.profile('metal', COL.steelDark, [0.106, -0.084, 0.114, -0.083, 0.146, -0.194, 0.138, -0.196], 0.0252, { bevel: 0.0006 });
  mag.profile('metal', COL.steelDark, [0.098, -0.213, 0.164, -0.196, 0.166, -0.204, 0.100, -0.221], 0.027, { bevel: 0.0012 });
  mag.rod('metal', COL.brass, 0.074, 0.112, -0.0385, 0.0046, { segs: 8 });

  m.setMuzzle(0.590, 0);
  m.sightV = 0.0644;                 // centre of the sight window
  m.magAxis = [0, -0.982, -0.19];
  m.action = 'auto';
  m.magReach = [0.012, -0.172, 0.148, 0.12];

  m.rightHand = addHand(m, 'rightHand', {
    side: 1, origin: at(-0.026, -0.098), cy: [0, 0.46, 0.888], cz: [0, -0.888, 0.46], rx: 0.0142, ry: 0.0215,
    fingers: [{ z: -0.022, r: 0.0092 }, { z: -0.003, r: 0.0092 }, { z: 0.016, r: 0.0086 }],
    angles: [64, 10, -50, -96],
    chains: [
      { r: 0.0088, pts: [at(-0.004, -0.062, 0.022), at(0.026, -0.060, 0.0205), at(0.040, -0.066, 0.010), at(0.041, -0.070, -0.001)] },      // index
      { r: 0.0098, pts: [at(-0.060, -0.058, 0.006), at(-0.052, -0.055, -0.016), at(-0.028, -0.064, -0.0235), at(-0.006, -0.072, -0.0225)] },   // thumb
    ],
    palm: [{ a: 95, d: 0.011, r: 0.017, z0: -0.030, z1: 0.026 }, { a: 150, d: 0.010, r: 0.0165, z0: -0.032, z1: 0.004 }],
    wrist: at(-0.084, -0.114, 0.028), elbow: at(-0.084 - 0.435, -0.114 - 0.2, 0.028 + 0.14),
  });
  m.leftHand = addHand(m, 'leftHand', {
    side: -1, origin: at(0.270, -0.002), cy: [0, 1, 0], cz: [0, 0, 1], rx: 0.0268, ry: 0.0268,
    fingers: [{ z: -0.032, r: 0.0092 }, { z: -0.011, r: 0.0095 }, { z: 0.010, r: 0.0092 }, { z: 0.030, r: 0.0085 }],
    angles: [35, -25, -80, -126],
    chains: [{ r: 0.0098, ring: [[122, 0.009, 0.032], [140, 0.009, -0.004], [150, 0.009, -0.038]] }],
    palm: [{ a: 75, d: 0.013, r: 0.018, z0: -0.036, z1: 0.040 }, { a: 115, d: 0.011, r: 0.016, z0: -0.004, z1: 0.044 }],
    plate: { a: 72, d: 0.0335, z: 0.002, rt: 0.02, rn: 0.005, rz: 0.026 },
    wrist: at(0.192, -0.036, -0.052), elbow: at(0.192 - 0.38, -0.036 - 0.275, -0.052 - 0.17),
  });
  return m;
}

/** The pistol grip, trigger group and firing hand shared by the guns built on the rifle's lower half. */
function addRifleGrip(m, f) {
  f.profile('metal', COL.steelDark, [-0.004, -0.052, 0.066, -0.052, 0.066, -0.088, -0.004, -0.088], 0.011, {
    bevel: 0.0012, hole: [0.000, -0.056, 0.062, -0.056, 0.062, -0.084, 0.000, -0.084],
  });
  f.profile('metal', COL.steelLight, [0.024, -0.053, 0.031, -0.053, 0.029, -0.066, 0.033, -0.075, 0.029, -0.076, 0.023, -0.066], 0.006, { bevel: 0.0008 });
  f.profile('polymer', COL.poly, [-0.048, -0.056, 0.002, -0.056, -0.004, -0.072, -0.022, -0.142, -0.064, -0.146, -0.052, -0.085], 0.027, { bevel: 0.004 });
  f.profile('polymer', COL.polyLight, [-0.012, -0.078, -0.027, -0.134, -0.056, -0.137, -0.046, -0.082], 0.0284, { bevel: 0.0015 });
  m.rightHand = addHand(m, 'rightHand', {
    side: 1, origin: at(-0.026, -0.098), cy: [0, 0.46, 0.888], cz: [0, -0.888, 0.46], rx: 0.0142, ry: 0.0215,
    fingers: [{ z: -0.022, r: 0.0092 }, { z: -0.003, r: 0.0092 }, { z: 0.016, r: 0.0086 }],
    angles: [64, 10, -50, -96],
    chains: [
      { r: 0.0088, pts: [at(-0.004, -0.062, 0.022), at(0.026, -0.060, 0.0205), at(0.040, -0.066, 0.010), at(0.041, -0.070, -0.001)] },      // index
      { r: 0.0098, pts: [at(-0.060, -0.058, 0.006), at(-0.052, -0.055, -0.016), at(-0.028, -0.064, -0.0235), at(-0.006, -0.072, -0.0225)] },   // thumb
    ],
    palm: [{ a: 95, d: 0.011, r: 0.017, z0: -0.030, z1: 0.026 }, { a: 150, d: 0.010, r: 0.0165, z0: -0.032, z1: 0.004 }],
    wrist: at(-0.084, -0.114, 0.028), elbow: at(-0.084 - 0.435, -0.114 - 0.2, 0.028 + 0.14),
  });
}

/** Support hand wrapped round a fore-end of radius `r` whose axis is at (u, v). */
function addForeHand(m, u, v, r) {
  m.leftHand = addHand(m, 'leftHand', {
    side: -1, origin: at(u, v), cy: [0, 1, 0], cz: [0, 0, 1], rx: r, ry: r,
    fingers: [{ z: -0.032, r: 0.0092 }, { z: -0.011, r: 0.0095 }, { z: 0.010, r: 0.0092 }, { z: 0.030, r: 0.0085 }],
    angles: [35, -25, -80, -126],
    chains: [{ r: 0.0098, ring: [[122, 0.009, 0.032], [140, 0.009, -0.004], [150, 0.009, -0.038]] }],
    palm: [{ a: 75, d: 0.013, r: 0.018, z0: -0.036, z1: 0.040 }, { a: 115, d: 0.011, r: 0.016, z0: -0.004, z1: 0.044 }],
    plate: { a: 72, d: r + 0.0067, z: 0.002, rt: 0.02, rn: 0.005, rz: 0.026 },
    wrist: at(u - 0.078, v - 0.034 - (r - 0.0268), -0.052), elbow: at(u - 0.078 - 0.38, v - 0.034 - 0.275, -0.052 - 0.17),
  });
}

/** A round vent in a tube of radius `r` whose axis runs along the bore at height `v`; `deg` 0 = top, 90 = right. */
function addVent(p, u, v, r, deg, radius) {
  const a = deg * DEG;
  const sx = Math.sin(a);
  const sy = Math.cos(a);
  // A dark disc standing just proud of the surface reads as a hole at view-model distance.
  p.limb('polymer', COL.bore, at(u, v + sy * (r - 0.003), sx * (r - 0.003)), at(u, v + sy * (r + 0.0005), sx * (r + 0.0005)), radius, radius * 0.999);
}

/**
 * Compact submachine gun: round tubular receiver over a polymer lower, a short barrel in a vented
 * jacket, a long straight magazine raked a little forward, folding wire stock. The charging knob on
 * the left rides with the bolt, so it can be seen chattering during a burst.
 */
function buildSmg() {
  const m = createModel('smg', -0.026, -0.098);
  const f = m.fixed;

  // Tubular receiver with its end cap and takedown button.
  f.rod('metal', COL.steelDark, -0.072, 0.170, 0, 0.0195, { segs: 18 });
  f.rod('metal', COL.steel, -0.083, -0.072, 0, 0.0208, { segs: 18 });
  f.rod('metal', COL.steelLight, -0.0845, -0.083, 0, 0.0105, { segs: 12 });
  f.box('metal', COL.steelLight, -0.072, 0.170, 0.0188, 0.0198, 0.004);                // worn top line
  f.box('polymer', COL.bore, 0.018, 0.072, -0.007, 0.010, 0.001, 0.0188);            // ejection port (right)
  f.box('polymer', COL.bore, 0.046, 0.152, -0.0022, 0.0022, 0.0012, -0.0192);        // charging slot (left)
  f.rod('metal', COL.steel, 0.162, 0.172, 0, 0.0205, { segs: 18 });                   // front collar

  // Polymer lower: trigger housing, magazine well ahead of the guard, a thumb shelf at the back.
  f.profile('polymer', COL.poly, [
    -0.068, -0.010, 0.166, -0.010, 0.166, -0.030, 0.132, -0.050, 0.128, -0.070, 0.070, -0.070, 0.066, -0.052,
    0.000, -0.052, -0.010, -0.058, -0.068, -0.058,
  ], 0.034, { bevel: 0.0025 });
  f.profile('polymer', COL.polyLight, [0.074, -0.056, 0.124, -0.056, 0.122, -0.068, 0.076, -0.068], 0.0352, { bevel: 0.001 });   // well lip
  f.stud('metal', COL.steelLight, -0.022, -0.036, -0.0184, -0.0164, 0.0044);          // selector
  f.box('metal', COL.steelLight, -0.036, -0.022, -0.0385, -0.0335, 0.0018, -0.0174);
  f.stud('metal', COL.steelLight, 0.130, -0.040, 0.0166, 0.0182, 0.0034);             // magazine release
  addRifleGrip(m, f);

  // Vented barrel jacket, front cap, short barrel with a hex nut.
  f.rod('metal', COL.steel, 0.170, 0.300, 0, 0.0168, { segs: 18 });
  for (let i = 0; i < 5; i++) {
    const u = 0.186 + i * 0.024;
    for (const deg of [-105, -55, 0, 55, 105]) addVent(f, u + (deg === 0 ? 0.012 : 0), 0, 0.0168, deg, 0.0047);
  }
  f.rod('metal', COL.steel, 0.296, 0.308, 0, 0.0176, { segs: 18 });
  f.rod('metal', COL.steel, 0.300, 0.330, 0, 0.0078, { segs: 12 });
  f.rod('metal', COL.steelDark, 0.322, 0.338, 0, 0.0102, { segs: 6, flat: true });
  f.rod('polymer', COL.bore, 0.3378, 0.3384, 0, 0.0052);

  // Sights: hooded front post on the jacket cap, two-eared rear notch on the end of the receiver.
  const sv = 0.0345;
  f.box('metal', COL.steelDark, 0.282, 0.300, 0.0160, 0.0235, 0.014);
  f.box('metal', COL.steelDark, 0.288, 0.294, 0.0235, sv, 0.0028);
  f.box('metal', COL.steelDark, 0.284, 0.298, 0.0235, sv + 0.006, 0.0026, -0.0085);
  f.box('metal', COL.steelDark, 0.284, 0.298, 0.0235, sv + 0.006, 0.0026, 0.0085);
  f.box('glow', COL.tritium, 0.2876, 0.2880, sv - 0.0022, sv, 0.0024);
  f.box('metal', COL.steelDark, -0.064, -0.040, 0.0180, 0.0262, 0.018);
  f.box('metal', COL.steelDark, -0.058, -0.048, 0.0262, sv + 0.0095, 0.0042, -0.0072);
  f.box('metal', COL.steelDark, -0.058, -0.048, 0.0262, sv + 0.0095, 0.0042, 0.0072);
  f.box('metal', COL.steelDark, -0.058, -0.048, 0.0262, sv - 0.0055, 0.0104);
  f.box('metal', COL.steelDark, -0.058, -0.048, sv + 0.0062, sv + 0.0095, 0.0104);

  // Folding wire stock, unfolded: hinge block under the cap, two struts and a padded butt.
  f.box('metal', COL.steelDark, -0.088, -0.066, -0.040, -0.010, 0.026);
  f.rod('metal', COL.steel, -0.300, -0.080, -0.012, 0.0042, { x: -0.011, segs: 8 });
  f.rod('metal', COL.steel, -0.300, -0.080, -0.012, 0.0042, { x: 0.011, segs: 8 });
  f.rod('metal', COL.steel, -0.300, -0.074, -0.048, 0.0042, { segs: 8 });
  f.box('metal', COL.steelDark, -0.304, -0.294, -0.090, 0.008, 0.03);
  f.box('polymer', COL.rubber, -0.318, -0.302, -0.096, 0.012, 0.036);

  // Bolt face in the port, and the charging knob that rides with it.
  const bolt = m.node('bolt');
  bolt.box('metal', COL.steelLight, 0.024, 0.066, -0.005, 0.008, 0.0006, 0.0182);
  bolt.stud('metal', COL.steelDark, 0.140, 0, -0.030, -0.018, 0.0032);
  bolt.ball('metal', COL.steelLight, at(0.140, 0, -0.032), 0.0062, 0.0062, 0.0062);

  // Long straight magazine (35 rounds), raked a little forward; two rounds show at its lips.
  const mag = m.node('mag');
  mag.profile('metal', COL.steel, [0.078, -0.054, 0.116, -0.054, 0.128, -0.272, 0.090, -0.272], 0.022, { bevel: 0.0018 });
  mag.profile('metal', COL.steelDark, [0.087, -0.078, 0.108, -0.078, 0.119, -0.256, 0.098, -0.256], 0.0234, { bevel: 0.0006 });
  mag.profile('polymer', COL.rubber, [0.086, -0.270, 0.132, -0.270, 0.133, -0.284, 0.085, -0.284], 0.027, { bevel: 0.0014 });
  mag.rod('metal', COL.brass, 0.084, 0.110, -0.0555, 0.0042, { x: -0.003, segs: 8 });
  mag.rod('metal', COL.brass, 0.082, 0.108, -0.0605, 0.0042, { x: 0.003, segs: 8 });

  m.setMuzzle(0.340, 0);
  m.sightV = sv;
  const ax = [0, -0.998, -0.056];
  m.magAxis = ax;
  m.action = 'auto';
  // Support hand round the front of the vented jacket, where it is in view at the hip and aimed (on
  // the magazine it was below the frame, and the gun looked held in one hand); the vents behind it
  // still show. On a reload it reaches back and down to the magazine and draws it out along the well.
  m.magReach = [0.012, -0.13, 0.15, 0.16];
  addForeHand(m, 0.255, 0, 0.0185);
  return m;
}

/**
 * Bolt-action sniper rifle: long free-floating barrel with a brake, a big telescopic sight, a sand
 * coloured stock with an adjustable cheek rest, a bipod folded along the fore-end, and a short box
 * magazine. The reload opens the bolt, changes the magazine and runs the bolt home again.
 */
function buildSniper() {
  const m = createModel('sniper', -0.026, -0.098);
  const f = m.fixed;

  // Round receiver with its scope base; ejection port on the right.
  f.rod('metal', COL.steelDark, -0.072, 0.152, 0, 0.0165, { segs: 16 });
  f.box('metal', COL.steel, -0.062, 0.150, 0.0142, 0.0205, 0.017);
  f.box('polymer', COL.bore, -0.004, 0.064, -0.005, 0.011, 0.0008, 0.0164);
  f.box('metal', COL.steelLight, -0.072, 0.152, 0.0158, 0.0166, 0.005, -0.006);      // worn edge

  // One-piece stock: fore-end, bedding, grip and butt in one side profile, sand coloured.
  f.profile('polymer', COL.tan, [
    0.450, -0.006, 0.450, -0.036, 0.150, -0.054, 0.070, -0.054, 0.010, -0.054, -0.050, -0.060, -0.170, -0.078,
    -0.392, -0.120, -0.392, 0.020, -0.330, 0.020, -0.150, 0.016, -0.082, 0.012, -0.074, -0.014, 0.152, -0.014,
  ], 0.038, { bevel: 0.004 });
  f.profile('polymer', COL.tanDark, [0.20, -0.040, 0.43, -0.031, 0.43, -0.035, 0.20, -0.047], 0.0392, { bevel: 0.001 });   // grip texture
  f.profile('polymer', COL.rubber, [-0.390, 0.018, -0.390, -0.118, -0.412, -0.115, -0.412, 0.015], 0.040, { bevel: 0.004 });
  // Cheek rest raised on two posts above the comb.
  f.profile('polymer', COL.poly, [-0.330, 0.024, -0.170, 0.022, -0.176, 0.044, -0.312, 0.049, -0.330, 0.043], 0.032, { bevel: 0.003 });
  for (const u of [-0.290, -0.215]) f.limb('metal', COL.steelLight, at(u, 0.016), at(u, 0.026), 0.0034, 0.00339);
  f.stud('metal', COL.steelDark, -0.252, 0.032, -0.0175, 0.0175, 0.004);              // lock screw
  addRifleGrip(m, f);

  // Barrel, tapering, with a two-port brake.
  f.rod('metal', COL.steelDark, 0.152, 0.690, 0, 0.0108, { front: 0.0086, segs: 14 });
  f.rod('metal', COL.steelDark, 0.680, 0.742, 0, 0.0128, { segs: 12 });
  for (const u of [0.696, 0.716]) {
    f.box('polymer', COL.bore, u, u + 0.012, -0.006, 0.006, 0.0012, -0.0124);
    f.box('polymer', COL.bore, u, u + 0.012, -0.006, 0.006, 0.0012, 0.0124);
  }
  f.rod('polymer', COL.bore, 0.7418, 0.7424, 0, 0.0062);

  // Bipod on the tip of the fore-end, its legs folded forward under the barrel, rubber feet.
  f.box('metal', COL.steelDark, 0.430, 0.462, -0.036, -0.010, 0.034);
  f.stud('metal', COL.steelLight, 0.448, -0.026, -0.020, 0.020, 0.0042);
  for (const x of [-0.0125, 0.0125]) {
    f.rod('metal', COL.steelDark, 0.455, 0.610, -0.020, 0.0048, { x, segs: 10 });
    f.rod('metal', COL.steel, 0.515, 0.545, -0.020, 0.0058, { x, segs: 10 });           // leg lock
    f.rod('polymer', COL.rubber, 0.606, 0.632, -0.020, 0.0068, { x, front: 0.0056, segs: 10 });
  }

  // Telescopic sight: eyepiece, tube with turrets, objective bell, tinted lenses. Looking through it
  // is the HUD's scope view (VIEW_TUNE.sniper.scope), which takes over from the model while aiming.
  const sv = 0.064;
  f.box('metal', COL.steelDark, -0.004, 0.016, 0.0205, sv - 0.010, 0.016);            // rings
  f.box('metal', COL.steelDark, 0.116, 0.136, 0.0205, sv - 0.010, 0.016);
  f.rod('metal', COL.steelDark, -0.004, 0.016, sv, 0.0168, { segs: 16 });
  f.rod('metal', COL.steelDark, 0.116, 0.136, sv, 0.0168, { segs: 16 });
  f.rod('metal', COL.poly, -0.050, 0.192, sv, 0.0142, { segs: 18 });
  f.rod('metal', COL.poly, -0.098, -0.050, sv, 0.0168, { front: 0.0142, segs: 18 });
  f.rod('polymer', COL.rubber, -0.108, -0.098, sv, 0.0172, { segs: 18 });
  f.rod('polymer', COL.scopeLens, -0.1084, -0.108, sv, 0.0138, { segs: 18 });
  f.rod('metal', COL.poly, 0.192, 0.240, sv, 0.0142, { front: 0.0205, segs: 18 });
  f.rod('metal', COL.steelDark, 0.240, 0.254, sv, 0.0212, { segs: 18 });
  f.rod('polymer', COL.scopeLens, 0.254, 0.2544, sv, 0.018, { segs: 18 });
  f.box('metal', COL.steelDark, 0.058, 0.084, sv + 0.012, sv + 0.025, 0.021);         // elevation turret
  f.box('metal', COL.steelLight, 0.061, 0.081, sv + 0.025, sv + 0.027, 0.018);
  f.stud('metal', COL.steelDark, 0.071, sv, 0.012, 0.029, 0.0102);                    // windage turret
  f.stud('metal', COL.steelDark, 0.071, sv, -0.024, -0.012, 0.0078);                  // focus knob

  // Bolt: shroud at the back, handle down on the right with a big knob. It turns up about the bore
  // and draws back.
  const bolt = m.node('bolt');
  bolt.rod('metal', COL.steelLight, -0.100, -0.070, 0, 0.0128, { segs: 12 });
  bolt.rod('metal', COL.steelDark, -0.112, -0.100, 0, 0.0105, { segs: 12 });
  bolt.limb('metal', COL.steelLight, at(-0.040, 0.002, 0.012), at(-0.050, -0.012, 0.048), 0.0044);
  bolt.ball('metal', COL.steelDark, at(-0.052, -0.014, 0.052), 0.0095);
  bolt.box('metal', COL.steelLight, 0.000, 0.060, 0.000, 0.009, 0.0006, 0.0166);       // bolt body in the port

  // Detachable five-round box magazine ahead of the guard; the top round shows at the lips.
  const mag = m.node('mag');
  mag.profile('metal', COL.steelDark, [0.075, -0.050, 0.132, -0.050, 0.130, -0.090, 0.077, -0.090], 0.026, { bevel: 0.002 });
  mag.profile('polymer', COL.rubber, [0.073, -0.088, 0.134, -0.088, 0.134, -0.097, 0.073, -0.097], 0.028, { bevel: 0.0012 });
  mag.rod('metal', COL.brass, 0.078, 0.124, -0.0525, 0.0052, { segs: 10, front: 0.003 });

  m.setMuzzle(0.746, 0);
  m.sightV = sv;
  m.magAxis = [0, -1, 0];
  m.action = 'bolt';
  m.boltTravel = 0.075;
  m.magReach = [0.012, -0.07, 0.235, 0.07];
  addForeHand(m, 0.33, -0.028, 0.0252);
  return m;
}

/**
 * Revolving grenade launcher: a fat 40 mm barrel in a ribbed handguard, a four-chamber drum that
 * turns a quarter after every shot, a ladder sight over the drum, pistol grip and a collapsible
 * stock. Reloaded through a gate on the left of the drum, round by round, the drum turning a
 * quarter after each.
 */
function buildLauncher() {
  const m = createModel('launcher', -0.026, -0.098);
  const f = m.fixed;
  const axisV = -0.036;     // the drum turns about this line, under the bore; its top chamber is the barrel's

  // Frame behind the drum, top strap over it to the barrel.
  f.profile('polymer', COL.oliveDark, [
    -0.080, 0.026, 0.074, 0.026, 0.074, -0.060, 0.066, -0.060, 0.066, -0.052, 0.000, -0.052, -0.010, -0.058, -0.080, -0.058,
  ], 0.036, { bevel: 0.003 });
  f.box('metal', COL.oliveDark, 0.060, 0.214, 0.024, 0.040, 0.028);
  f.box('metal', COL.steelDark, 0.066, 0.080, -0.006, 0.026, 0.034);                 // breech face over the fired chamber
  f.stud('metal', COL.steelLight, 0.030, -0.030, -0.0185, 0.0185, 0.0034);
  f.stud('metal', COL.steelLight, -0.022, -0.036, -0.0196, -0.0176, 0.0044);          // safety
  addRifleGrip(m, f);

  // Spindle under the barrel and the plate that carries it.
  f.rod('metal', COL.steelLight, 0.074, 0.222, axisV, 0.0085, { segs: 12 });
  f.box('metal', COL.oliveDark, 0.198, 0.214, axisV - 0.014, 0.024, 0.026);

  // 40 mm barrel with a muzzle ring, ribbed polymer handguard round it.
  f.rod('metal', COL.steelDark, 0.200, 0.468, 0, 0.0305, { segs: 22 });
  f.rod('metal', COL.steel, 0.452, 0.472, 0, 0.0332, { segs: 22 });
  f.rod('polymer', COL.bore, 0.4718, 0.4724, 0, 0.0215, { segs: 20 });
  f.rod('polymer', COL.olive, 0.240, 0.410, 0, 0.0352, { segs: 8, flat: true, turn: Math.PI / 8 });
  f.rod('polymer', COL.oliveDark, 0.232, 0.240, 0, 0.031, { front: 0.0352, segs: 8, flat: true, turn: Math.PI / 8 });
  f.rod('polymer', COL.oliveDark, 0.410, 0.418, 0, 0.0352, { front: 0.031, segs: 8, flat: true, turn: Math.PI / 8 });
  for (let i = 0; i < 6; i++) {
    const u = 0.254 + i * 0.026;
    f.box('polymer', COL.oliveDark, u, u + 0.012, -0.012, 0.012, 0.0014, -0.0338);
    f.box('polymer', COL.oliveDark, u, u + 0.012, -0.012, 0.012, 0.0014, 0.0338);
  }

  // Ladder sight standing on the strap (the rear sight: aim through the gap above its first rung),
  // post with ears at the muzzle.
  const sv = 0.054;
  f.box('metal', COL.steelDark, 0.120, 0.150, 0.040, 0.044, 0.030);
  for (const x of [-0.0125, 0.0125]) f.box('metal', COL.steelDark, 0.132, 0.138, 0.044, 0.098, 0.003, x);
  for (const v of [sv - 0.010, sv + 0.010, sv + 0.022, sv + 0.034]) f.box('metal', COL.steelLight, 0.133, 0.137, v - 0.0012, v + 0.0012, 0.022);
  f.box('metal', COL.steelDark, 0.132, 0.138, 0.096, 0.099, 0.028);
  f.box('metal', COL.steelDark, 0.436, 0.450, 0.030, 0.038, 0.012);
  f.box('metal', COL.steelDark, 0.440, 0.446, 0.038, sv, 0.0032);
  f.box('metal', COL.steelDark, 0.438, 0.448, 0.034, sv + 0.003, 0.0024, -0.008);
  f.box('metal', COL.steelDark, 0.438, 0.448, 0.034, sv + 0.003, 0.0024, 0.008);
  f.box('glow', COL.tritium, 0.4396, 0.4400, sv - 0.0022, sv, 0.0028);

  // Collapsible stock on a buffer tube, thick recoil pad.
  f.rod('metal', COL.steelDark, -0.262, -0.080, 0.004, 0.0128);
  f.profile('polymer', COL.olive, [-0.126, 0.026, -0.282, 0.026, -0.290, -0.098, -0.258, -0.098, -0.212, -0.032, -0.126, -0.022], 0.038, { bevel: 0.004 });
  f.profile('polymer', COL.oliveDark, [-0.160, 0.012, -0.262, 0.012, -0.262, -0.002, -0.160, -0.004], 0.0392, { bevel: 0.001 });
  f.box('polymer', COL.rubber, -0.312, -0.288, -0.100, 0.030, 0.040);

  // The drum (its node sits on the axis): fluted steel cylinder, four chambers, brass bases at the back.
  const drum = m.node('drum');
  const R = 0.036;          // chamber centres from the axis; the top one lines up with the bore
  drum.rod('metal', COL.steel, 0.082, 0.198, 0, 0.0615, { segs: 28 });
  drum.rod('metal', COL.steelDark, 0.080, 0.084, 0, 0.0585, { segs: 28 });
  drum.rod('metal', COL.steelDark, 0.196, 0.200, 0, 0.0585, { segs: 28 });
  for (let k = 0; k < 4; k++) {
    const a = (k + 0.5) * Math.PI / 2;    // flutes between the chambers
    drum.box('metal', COL.steelDark, 0.092, 0.188, Math.cos(a) * 0.0598 - 0.0022, Math.cos(a) * 0.0598 + 0.0022, 0.016, Math.sin(a) * 0.0598, 0, -a);
    const c = k * Math.PI / 2;
    const cx = Math.sin(c) * R;
    const cy = Math.cos(c) * R;
    drum.rod('metal', COL.round40, 0.0786, 0.0806, cy, 0.0198, { x: cx, segs: 16 });   // case rim
    drum.rod('metal', COL.steelDark, 0.0782, 0.0788, cy, 0.0045, { x: cx, segs: 8 });  // primer
    drum.rod('polymer', COL.bore, 0.1998, 0.2004, cy, 0.0188, { x: cx, segs: 16 });    // chamber mouth
  }
  m.nodes.drum.position.y = axisV;

  m.setMuzzle(0.474, 0);
  m.sightV = sv;
  m.action = 'drum';
  m.drumStep = Math.PI / 2;
  m.drumAt = 0;             // chamber in line with the barrel, counted in quarter turns from the start (0..3)
  // The support hand goes to `port` [x, y, z, push]: behind the left chamber, pushing the round forward.
  m.port = [-0.036, -0.048, 0.345, 0.04];
  m.portTurn = [0, 0, -0.25];   // the round lies along the bore, held by its base in the fingertips
  m.shellAt = -0.05;            // the round sits this far ahead of the hand (z) before it is pushed
  m.shellPush = 0.04;
  addForeHand(m, 0.328, 0, 0.0352);

  // 40 mm round the support hand feeds during a reload (shown only then): brass case, olive nose.
  const round = m.node('shell', m.leftHand);
  round.rod('metal', COL.round40, -0.040, 0.008, 0, 0.0198, { segs: 14 });
  round.rod('polymer', COL.round40Tip, 0.008, 0.044, 0, 0.0198, { front: 0.012, segs: 14 });
  m.nodes.shell.position.set(0, 0.012, m.shellAt);
  m.nodes.shell.visible = false;
  return m;
}

// Per-weapon presentation. Poses are [x, y, z, pitch, yaw, roll] of the grip in view space
// (metres / radians; +pitch lifts the muzzle, +yaw swings it left, +roll leans the top left).
// flashAds scales the muzzle flash while fully aiming, when it sits on the sight line: the shotgun's
// is cut back the most; the rifle's and pistol's are already mostly hidden behind their sights.
export const VIEW_TUNE = {
  pistol: {
    hip: [0.104, -0.16, -0.35, 0.055, 0.15, -0.04],
    sprint: [0.045, -0.215, -0.44, -0.5, 0.5, -0.12],
    adsZ: -0.43, sightDrop: 0.004,
    kick: { back: 0.03, pitch: 0.12, roll: 0.035, omega: 21, zeta: 0.6 },
    flash: 0.13, flashAds: 0.9, light: 0.5,
  },
  shotgun: {
    hip: [0.117, -0.19, -0.30, 0.0, 0.045, -0.06],
    sprint: [0.03, -0.20, -0.30, 0.42, 0.72, 0.28],
    adsZ: -0.07, sightDrop: 0.005,
    kick: { back: 0.07, pitch: 0.13, roll: 0.03, omega: 13, zeta: 0.75 },
    flash: 0.21, flashAds: 0.75, light: 1.4,
  },
  rifle: {
    hip: [0.117, -0.215, -0.30, 0.01, 0.075, -0.05],
    sprint: [0.03, -0.25, -0.28, 0.42, 0.72, 0.28],
    adsZ: -0.17, sightDrop: 0,
    kick: { back: 0.022, pitch: 0.03, roll: 0.02, omega: 19, zeta: 0.6 },
    flash: 0.17, flashAds: 1, light: 0.8,
  },
  // Light and quick: a short, fast-settling kick that a 15-rounds-a-second burst does not pile up.
  smg: {
    hip: [0.1, -0.172, -0.33, 0.03, 0.11, -0.1],
    sprint: [0.035, -0.24, -0.3, 0.42, 0.72, 0.28],
    adsZ: -0.24, sightDrop: 0.003,
    kick: { back: 0.014, pitch: 0.02, roll: 0.018, omega: 24, zeta: 0.62 },
    flash: 0.13, flashAds: 0.9, light: 0.6,
  },
  // Heavy single shot: a long, slow shove. Aimed, the eye comes up behind the scope (sightV), and from
  // `scope` of the way into the aim on the HUD draws the view through it and the model is put away.
  sniper: {
    hip: [0.12, -0.225, -0.3, 0.01, 0.07, -0.05],
    sprint: [0.03, -0.25, -0.26, 0.42, 0.72, 0.28],
    adsZ: -0.15, sightDrop: 0, scope: 0.85,
    kick: { back: 0.06, pitch: 0.1, roll: 0.03, omega: 11, zeta: 0.7 },
    flash: 0.24, flashAds: 0.3, light: 1.5,
  },
  // A thump more than a crack: big slow kick, modest flash.
  launcher: {
    hip: [0.13, -0.215, -0.33, 0.015, 0.18, -0.05],
    sprint: [0.03, -0.25, -0.3, 0.42, 0.72, 0.28],
    adsZ: -0.19, sightDrop: 0.003,
    kick: { back: 0.075, pitch: 0.16, roll: 0.03, omega: 11, zeta: 0.75 },
    flash: 0.2, flashAds: 0.6, light: 1.1,
  },
};

// =================================================================================================
// Procedural textures (drawn once on a canvas).
// =================================================================================================

/** Star-shaped burst seen from behind the gun. `seed` varies the spikes. */
function makeBurstTexture(seed) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const h = size / 2;
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  g.globalCompositeOperation = 'lighter';
  const spikes = 5 + Math.floor(rnd() * 3);
  for (let i = 0; i < spikes; i++) {
    const a = (i + rnd() * 0.6) / spikes * TAU;
    const len = h * (0.55 + rnd() * 0.43);
    const wide = h * (0.1 + rnd() * 0.09);
    const grad = g.createLinearGradient(h, h, h + Math.cos(a) * len, h + Math.sin(a) * len);
    grad.addColorStop(0, 'rgba(255,240,200,0.95)');
    grad.addColorStop(0.35, 'rgba(255,190,90,0.75)');
    grad.addColorStop(1, 'rgba(255,110,20,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(h - Math.sin(a) * wide, h + Math.cos(a) * wide);
    g.lineTo(h + Math.cos(a) * len, h + Math.sin(a) * len);
    g.lineTo(h + Math.sin(a) * wide, h - Math.cos(a) * wide);
    g.closePath();
    g.fill();
  }
  const core = g.createRadialGradient(h, h, 0, h, h, h * 0.62);
  core.addColorStop(0, 'rgba(255,255,245,1)');
  core.addColorStop(0.22, 'rgba(255,225,150,0.9)');
  core.addColorStop(0.55, 'rgba(255,140,40,0.32)');
  core.addColorStop(1, 'rgba(255,90,10,0)');
  g.fillStyle = core;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tongue of flame seen from the side: hot at the left edge (the muzzle), fading to the right. */
function makeFlameTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const len = 120 - i * 34;
    const half = 26 - i * 7;
    const grad = g.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, `rgba(255,${235 - i * 10},${170 + i * 30},0.85)`);
    grad.addColorStop(0.5, 'rgba(255,160,60,0.45)');
    grad.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(0, 32 - half * 0.45);
    g.quadraticCurveTo(len * 0.35, 32 - half, len, 32);
    g.quadraticCurveTo(len * 0.35, 32 + half, 0, 32 + half * 0.45);
    g.closePath();
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Tiny equirectangular night sky that the metal parts reflect: cool overcast glow above, a
 * brighter band at the horizon, a moon patch behind the left shoulder, dark ground.
 */
function makeEnvironmentTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 64);
  sky.addColorStop(0, '#465468');
  sky.addColorStop(0.36, '#62718a');
  sky.addColorStop(0.5, '#9aa2ae');
  sky.addColorStop(0.56, '#34322e');
  sky.addColorStop(1, '#1a1815');
  g.fillStyle = sky;
  g.fillRect(0, 0, 128, 64);
  const blob = (x, y, r, rgb, alpha) => {
    for (const dx of [-128, 0, 128]) {   // wrap around the seam
      const grad = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      grad.addColorStop(0, `rgba(${rgb},${alpha})`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grad;
      g.fillRect(x + dx - r, y - r, r * 2, r * 2);
    }
  };
  blob(112, 14, 20, '235,242,255', 1);      // moon, up and behind-left
  blob(30, 12, 30, '190,205,235', 0.55);    // bright cloud ahead, what the top of the gun mirrors
  blob(64, 30, 16, '255,170,90', 0.5);      // warm glow low on the right (a distant fire)
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// =================================================================================================
// View-model: private scene, camera, lights, the three rigs and all first-person animation.
// =================================================================================================

function bump(a, b, p) {   // 0 → 1 → 0 across [a, b]
  if (p <= a || p >= b) return 0;
  const s = Math.sin(Math.PI * (p - a) / (b - a));
  return s * s;
}

/** The view-model of each weapon id (exported for the tests). */
export const VIEW_BUILDERS = {
  pistol: buildPistol, shotgun: buildShotgun, smg: buildSmg, rifle: buildRifle, sniper: buildSniper, launcher: buildLauncher,
};

function createViewModel(ctx, grenadeGeometry) {
  const scene = new THREE.Scene();
  scene.matrixWorldAutoUpdate = false;   // update() refreshes the matrices once per frame
  const camera = new THREE.PerspectiveCamera(VIEW_FOV, 16 / 9, VIEW_NEAR, VIEW_FAR);

  // Cool moon key from behind the left shoulder (lights the top, back and left of the gun — the
  // faces the player sees), a soft sky/ground fill, a blue rim from the far right.
  scene.add(new THREE.HemisphereLight(0x9fb3cc, 0x6e6a66, 1.9));
  const key = new THREE.DirectionalLight(0xd4e0f7, 3.4);
  key.position.set(-1.0, 0.85, 0.55);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffc08a, 0.9);
  rim.position.set(0.9, 0.3, -0.6);
  scene.add(rim);

  const materials = {
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.82, roughness: 0.4 }),
    polymer: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.08, roughness: 0.62 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.48 }),
    fabric: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.85 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x7fb3c4, metalness: 0, roughness: 0.06, transparent: true, opacity: 0.16, depthWrite: false,
    }),
    body: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.6 }),
  };

  // The reflections are prefiltered into a render target, and a render target does not survive
  // the loss of the WebGL context: it is dropped when the context goes and built again when it
  // comes back, or the metal would stay unlit by its surroundings for the rest of the session.
  let environment = null;
  function buildEnvironment() {
    try {
      const pmrem = new THREE.PMREMGenerator(ctx.renderer);
      const source = makeEnvironmentTexture();
      environment = pmrem.fromEquirectangular(source);
      scene.environment = environment.texture;
      scene.environmentIntensity = ENV_INTENSITY;
      source.dispose();
      pmrem.dispose();
    } catch (err) {
      console.warn('[weapons] view-model reflections unavailable', err);
    }
  }
  function dropEnvironment() {
    scene.environment = null;
    // Disposed now rather than after the restore: with the context lost this only clears the
    // renderer's records, later it would ask the new context to delete objects of the old one.
    if (environment) environment.dispose();
    environment = null;
  }

  // ---- rigs ----------------------------------------------------------------------------------
  const rig = new THREE.Group();
  rig.rotation.order = 'YXZ';
  scene.add(rig);

  const order = ctx.config.weaponOrder;
  const models = order.map((id) => {
    const m = (VIEW_BUILDERS[id] || buildPistol)();
    const t = VIEW_TUNE[id] || VIEW_TUNE.pistol;
    m.tune = t;
    // Aim pose: the sight line runs through the centre of the screen (minus a small drop that
    // keeps iron sights just under the crosshair).
    m.ads = [0, -(m.sightV - m.gripV) - t.sightDrop, t.adsZ, 0, 0, 0];
    // Grenade prop for the throw animation, held in the support hand.
    const prop = new THREE.Mesh(grenadeGeometry, materials.body);
    prop.frustumCulled = false;
    prop.visible = false;
    m.leftHand.add(prop);
    m.grenadeProp = prop;
    m.handRest = m.leftHand.position.clone();
    m.gripRest = m.rightHand.position.clone();
    m.finish(materials);
    m.root.visible = false;
    rig.add(m.root);
    return m;
  });

  // ---- muzzle flash: a camera-facing burst plus two crossed tongues along the barrel -----------
  const flash = new THREE.Group();
  flash.visible = false;
  rig.add(flash);
  const flashOptions = {
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false,
  };
  const burstMaterials = [
    new THREE.MeshBasicMaterial({ map: makeBurstTexture(7), ...flashOptions }),
    new THREE.MeshBasicMaterial({ map: makeBurstTexture(1931), ...flashOptions }),
  ];
  const flameMaterial = new THREE.MeshBasicMaterial({ map: makeFlameTexture(), ...flashOptions });
  const burst = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), burstMaterials[0]);
  const flameGeometry = new THREE.PlaneGeometry(1, 1);
  flameGeometry.translate(0.5, 0, 0);
  flameGeometry.rotateY(Math.PI / 2);   // texture u (hot → cool) now runs forward from the muzzle
  const flameA = new THREE.Mesh(flameGeometry, flameMaterial);
  const flameB = new THREE.Mesh(flameGeometry, flameMaterial);
  for (const mesh of [burst, flameA, flameB]) { mesh.frustumCulled = false; flash.add(mesh); }
  // The light stays in the scene at intensity 0 between shots: toggling it would recompile shaders.
  const flashLight = new THREE.PointLight(0xffb060, 0, 3, 2);
  rig.add(flashLight);

  // ---- animation state -------------------------------------------------------------------------
  let shown = -1;
  let aspect = 16 / 9;
  let projAspect = 0;
  let projAds = -1;
  let hipShift = 1;          // moves the hip pose outwards on wide screens
  let time = 0;
  let bobPhase = 0;
  let sprint = 0;
  let grounded = 1;
  let lagYaw = 0;
  let lagPitch = 0;
  let fall = 0;
  let flashLeft = 0;
  let flashFresh = false;    // the flash was lit during this frame: do not age it yet
  let lightLevel = 0;
  let flashScale = 1;
  // Recoil springs: displacement and velocity of kick-back (m), muzzle climb and roll (rad).
  let kz = 0; let kzV = 0;
  let kp = 0; let kpV = 0;
  let kr = 0; let krV = 0;
  // Offsets accumulated every frame by the action layers (reload / pump / throw).
  const gun = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  const hand = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 };
  const grip = { x: 0, y: 0, z: 0 };       // the firing hand, off the grip to work a bolt
  const bolt = { lift: 0, draw: 0 };
  const magOff = { x: 0, y: 0, z: 0, visible: true };
  const muzzleView = new THREE.Vector3();

  function addGun(w, x, y, z, rx, ry, rz) {
    gun.x += x * w; gun.y += y * w; gun.z += z * w;
    gun.rx += rx * w; gun.ry += ry * w; gun.rz += rz * w;
  }
  function addHandPose(w, x, y, z, rx, ry, rz) {
    hand.x += x * w; hand.y += y * w; hand.z += z * w;
    hand.rx += rx * w; hand.ry += ry * w; hand.rz += rz * w;
  }

  function show(index) {
    shown = index;
    for (let i = 0; i < models.length; i++) models[i].root.visible = i === index;
    const m = models[index];
    flash.position.copy(m.muzzle);
    flashLight.position.copy(m.muzzle);
    flashLight.position.z -= 0.06;
  }

  function updateProjection(adsE) {
    if (aspect === projAspect && adsE === projAds) return;
    projAspect = aspect;
    projAds = adsE;
    // Screens at least 4:3 wide get a plain symmetric frustum. Narrower ones (a phone held upright)
    // keep the horizontal framing of 4:3 at the hip and show that picture anchored to the bottom
    // edge, so the gun is not cropped; aiming blends back to the plain frustum, which brings the
    // sights up to the centre at their normal size.
    const halfV = VIEW_NEAR * Math.tan(VIEW_FOV * DEG / 2);
    const halfW = halfV * lerp(Math.max(aspect, VIEW_MIN_ASPECT), aspect, adsE);
    const halfH = halfW / aspect;
    camera.projectionMatrix.makePerspective(-halfW, halfW, 2 * halfH - halfV, -halfV, VIEW_NEAR, VIEW_FAR);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }

  function setAspect(value) {
    if (!(value > 0)) return;
    aspect = value;
    hipShift = clamp(aspect / 1.6, 0.86, 1.22);
  }

  /** A round left the barrel: light the flash and kick the springs. */
  function kick(adsAmount) {
    const m = models[shown];
    if (!m) return;
    const t = m.tune;
    const k = t.kick;
    const scale = 1 - 0.55 * adsAmount;   // shouldered: the gun moves less
    kz = Math.min(kz + k.back * scale, k.back * 1.7);
    kp = Math.min(kp + k.pitch * scale, k.pitch * 1.8);
    kr += (Math.random() - 0.5) * 2 * k.roll;
    kzV += k.back * 6;
    if (m.action === 'drum') m.drumAt = (m.drumAt + 1) % Math.round(TAU / m.drumStep);   // turned on after the shot (update)
    flashLeft = FLASH_TIME;
    flashFresh = true;
    lightLevel = 1;
    // Every flash looks different: spin, size, which burst, mirrored tongues.
    flashScale = t.flash * (0.8 + Math.random() * 0.45) * lerp(1, t.flashAds, adsAmount);
    burst.material = burstMaterials[Math.random() < 0.5 ? 0 : 1];
    burst.rotation.z = Math.random() * TAU;
    flameA.rotation.z = Math.random() * TAU;
    flameB.rotation.z = flameA.rotation.z + Math.PI / 2 + (Math.random() - 0.5) * 0.6;
  }

  function stepSprings(dt, k) {
    const stiffness = k.omega * k.omega;
    const damping = 2 * k.zeta * k.omega;
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(left, SPRING_STEP);
      left -= h;
      kzV += (-stiffness * kz - damping * kzV) * h; kz += kzV * h;
      kpV += (-stiffness * kp - damping * kpV) * h; kp += kpV * h;
      krV += (-stiffness * kr - damping * krV) * h; kr += krV * h;
    }
  }

  // ---- action layers -----------------------------------------------------------------------------

  /** Pistol: drop the empty magazine, fetch a fresh one with the support hand, seat it, re-grip. */
  function reloadPistol(m, p, fromEmpty) {
    const tilt = smoothstep(0, 0.14, p) - smoothstep(0.86, 1, p);
    addGun(tilt, -0.035, 0.03, 0.03, 0.34, 0.2, -0.6);
    addGun(bump(0.6, 0.74, p), 0, 0.007, 0, 0.03, 0, 0);            // the magazine slams home
    const leave = smoothstep(0.02, 0.2, p);
    const back = smoothstep(0.4, 0.6, p);
    const push = smoothstep(0.6, 0.68, p);
    const regrip = smoothstep(0.74, 0.9, p);
    const away = leave - back;        // 1 while the hand is out of view
    const insert = back - regrip;     // 1 while the hand is under the magazine well
    const below = back * (1 - push);  // the fresh magazine still sticks out
    const ax = m.magAxis;
    const travel = 0.105;
    addHandPose(away, -0.06, -0.3, 0.14, -0.3, 0, 0.4);
    addHandPose(insert, 0.014, -0.066, 0.03, 0.25, 0, -0.5);
    hand.x += ax[0] * travel * below; hand.y += ax[1] * travel * below; hand.z += ax[2] * travel * below;
    if (p < 0.4) {
      // Old magazine: released at once, falls clear under its own weight.
      const drop = clamp01((p - 0.07) / 0.2);
      const d = drop * drop * 0.32;
      magOff.x = ax[0] * d; magOff.y = ax[1] * d; magOff.z = ax[2] * d;
      magOff.visible = drop < 1;
    } else {
      // Fresh magazine: rides in the hand until it is seated.
      const far = 1 - back;
      magOff.x = (-0.06 - 0.014) * far + ax[0] * travel * below;
      magOff.y = (-0.3 + 0.066) * far + ax[1] * travel * below;
      magOff.z = (0.14 - 0.03) * far + ax[2] * travel * below;
    }
    // The slide stays locked open on an empty gun until the hand is back and releases it.
    return fromEmpty ? 1 - smoothstep(0.84, 0.87, p) : 0;
  }

  /** Rifle, SMG, sniper rifle: pull the magazine, swap it out of view, rock the new one in, back to the fore-end. */
  function reloadRifle(m, p) {
    const tilt = smoothstep(0, 0.12, p) - smoothstep(0.86, 1, p);
    addGun(tilt, -0.045, 0.035, 0.03, 0.2, 0.28, -0.5);
    addGun(bump(0.66, 0.8, p), 0, 0.009, 0, 0.035, 0, 0);
    const reach = smoothstep(0.04, 0.17, p);
    const pull = smoothstep(0.19, 0.27, p);
    const leave = smoothstep(0.27, 0.42, p);
    const back = smoothstep(0.5, 0.66, p);
    const push = smoothstep(0.66, 0.73, p);
    const regrip = smoothstep(0.79, 0.94, p);
    const grab = reach - leave + back - regrip;              // 1 while the hand holds the magazine in place
    const away = leave - back;
    const below = pull * (1 - leave) + back * (1 - push);    // magazine drawn out along the well
    const ax = m.magAxis;
    const reachTo = m.magReach;                                // from the fore-end to the magazine
    const travel = reachTo[3];
    const gx = reachTo[0]; const gy = reachTo[1]; const gz = reachTo[2];
    const turn = m.magGrab || MAG_GRAB;
    addHandPose(grab, gx, gy, gz, turn[0], turn[1], turn[2]);
    addHandPose(away, -0.05, -0.42, 0.3, 0.6, 0, 0.2);
    hand.x += ax[0] * travel * below; hand.y += ax[1] * travel * below; hand.z += ax[2] * travel * below;
    if (p > 0.19 && p < 0.73) {
      magOff.x = hand.x - gx; magOff.y = hand.y - gy; magOff.z = hand.z - gz;
    }
  }

  /** Shotgun, launcher: roll the loading port up, thumb rounds in one after another, rack if it ran dry. */
  function reloadTube(m, p, fromEmpty) {
    const tilt = smoothstep(0, 0.1, p) - smoothstep(0.82, 0.92, p);
    addGun(tilt, -0.05, 0.05, 0.02, 0.22, 0.16, -0.95);
    const leave = smoothstep(0.02, 0.12, p);
    const regrip = smoothstep(0.8, 0.88, p);
    let port = 0;
    let q = 0;
    if (p > 0.12 && p < 0.8) {
      q = ((p - 0.12) / 0.68) * 4;
      q -= Math.floor(q);
      port = smoothstep(0, 0.42, q) - smoothstep(0.68, 1, q);
    }
    const away = leave - regrip - port;
    const push = smoothstep(0.42, 0.62, q);
    const at = m.port;
    addHandPose(away, -0.02, -0.26, 0.1, 0.4, 0, 0.5);
    addHandPose(port, at[0], at[1], at[2] - at[3] * push, 0.9, 0, 0.6);
    addGun(port * bump(0.42, 0.75, q), 0, 0.005, 0, 0.02, 0, 0);
    const shell = m.nodes.shell;
    shell.visible = port > 0.02 && q < 0.62;
    shell.position.z = -0.01 - m.shellPush * push;
    // A final rack chambers the first shell when the gun was empty.
    return fromEmpty ? bump(0.89, 0.995, p) : 0;
  }

  /** Launcher: tip the gun to show the gate on the left of the drum, push a round into each chamber, the drum turning on after each. Returns the quarter turns made so far. */
  function reloadDrum(m, p) {
    const tilt = smoothstep(0, 0.1, p) - smoothstep(0.84, 0.95, p);
    addGun(tilt, -0.07, 0.03, -0.07, 0.12, 0.55, -0.45);
    const leave = smoothstep(0.02, 0.12, p);
    const regrip = smoothstep(0.82, 0.9, p);
    const chambers = Math.round(TAU / m.drumStep);
    let port = 0;
    let q = 0;
    let turns = 0;
    if (p > 0.12 && p < 0.82) {
      const r = ((p - 0.12) / 0.7) * chambers;
      const k = Math.floor(r);
      q = r - k;
      port = smoothstep(0, 0.35, q) - smoothstep(0.62, 0.9, q);
      turns = k + smoothstep(0.55, 0.8, q);
    } else if (p >= 0.82) {
      turns = chambers;
    }
    const away = leave - regrip - port;
    const push = smoothstep(0.35, 0.55, q);
    const at = m.port;
    addHandPose(away, -0.02, -0.26, 0.1, 0.4, 0, 0.5);
    const turn = m.portTurn;
    addHandPose(port, at[0], at[1], at[2] - at[3] * push, turn[0], turn[1], turn[2]);
    addGun(port * bump(0.35, 0.6, q), 0, 0.004, 0, 0.015, 0, 0);
    const shell = m.nodes.shell;
    shell.visible = port > 0.02 && q < 0.55;
    shell.position.z = m.shellAt - m.shellPush * push;
    return turns;
  }

  /**
   * The firing hand on the bolt: `reach` takes it from the grip to the handle (the gun cants over so
   * the bolt can be seen), `lift` turns the handle up about the bore, `draw` pulls it back.
   */
  function boltPose(m, reach, lift, draw) {
    addGun(reach, -0.02, 0.03, 0, 0, -0.06, 0.28);
    grip.x += 0.056 * reach - 0.014 * lift;
    grip.y += 0.052 * reach + 0.045 * lift;
    grip.z += 0.03 * reach + m.boltTravel * draw;
    bolt.lift = lift;
    bolt.draw = draw;
  }

  /** Bolt action, `t` seconds after the shot: up, back, home, down. */
  function boltCycle(m, t) {
    const lift = smoothstep(0.16, 0.28, t) - smoothstep(0.72, 0.84, t);
    const draw = smoothstep(0.3, 0.46, t) - smoothstep(0.54, 0.7, t);
    const reach = smoothstep(0.08, 0.2, t) - smoothstep(0.84, 0.98, t);
    boltPose(m, reach, lift, draw);
  }

  /** Bolt-action rifle: open the bolt, change the magazine (the rifle's moves, in the middle of the time), run the bolt home. */
  function reloadBolt(m, p) {
    const reach = smoothstep(0, 0.06, p) - smoothstep(0.18, 0.26, p) + smoothstep(0.72, 0.8, p) - smoothstep(0.94, 1, p);
    const lift = smoothstep(0.03, 0.08, p) - smoothstep(0.9, 0.95, p);
    const draw = smoothstep(0.08, 0.16, p) - smoothstep(0.8, 0.89, p);
    boltPose(m, reach, lift, draw);
    reloadRifle(m, clamp01((p - 0.22) / 0.52));
  }

  /** Grenade: the support arm cocks back out of view, then sweeps forward through the frame. */
  function throwSwing(m, s) {
    const cock = smoothstep(0, 0.2, s) - smoothstep(0.28, 0.4, s);
    const fling = bump(0.26, 0.68, s);
    addHandPose(cock, -0.16, -0.14, 0.26, 0.5, 0, 0.5);
    addHandPose(fling, -0.12, 0.09, -0.06, 0.45, 0.25, 0.3);
    addGun(bump(0, 1, s), 0.02, -0.02, 0.012, -0.05, -0.09, -0.1);
    m.grenadeProp.visible = s > 0.04 && s < THROW_RELEASE / THROW_TIME + 0.02;
  }

  /**
   * Advance every animation and place the rig.
   * `f` (owned by the weapon logic): { index, raise, ads, reload, reloadFromEmpty, magEmpty,
   * sinceShot, throwT, sprint, move, lookX, lookY, onGround, velY }.
   */
  function update(dt, f) {
    if (f.index !== shown) show(f.index);
    const m = models[shown];
    const t = m.tune;
    time += dt;

    // ---- smoothed drivers ----
    const adsE = f.ads * f.ads * (3 - 2 * f.ads);
    sprint = damp(sprint, f.sprint ? 1 : 0, 9, dt);
    const sprintE = sprint * sprint * (3 - 2 * sprint) * (1 - adsE);
    grounded = damp(grounded, f.onGround ? 1 : 0, 12, dt);
    bobPhase += dt * f.move * (BOB_RATE + sprint * BOB_RATE_SPRINT);
    if (dt > 0) {
      const inv = 1 / dt;
      lagYaw = damp(lagYaw, clamp(f.lookX * inv, -LAG_MAX_RATE, LAG_MAX_RATE) * LAG_GAIN, LAG_LAMBDA, dt);
      lagPitch = damp(lagPitch, clamp(f.lookY * inv, -LAG_MAX_RATE, LAG_MAX_RATE) * LAG_GAIN, LAG_LAMBDA, dt);
    }
    fall = damp(fall, clamp(-f.velY * 0.0035, -0.022, 0.022), 10, dt);
    stepSprings(dt, t.kick);

    // ---- base pose: hip → aim → sprint ----
    const hip = t.hip;
    const ads = m.ads;
    const spr = t.sprint;
    let px = hip[0] * hipShift;
    let py = hip[1];
    let pz = hip[2];
    let rx = hip[3];
    let ry = hip[4];
    let rz = hip[5];
    const hx = px;
    px += (ads[0] - hx) * adsE + (spr[0] * hipShift - hx) * sprintE;
    py += (ads[1] - hip[1]) * adsE + (spr[1] - hip[1]) * sprintE;
    pz += (ads[2] - hip[2]) * adsE + (spr[2] - hip[2]) * sprintE;
    rx += (ads[3] - hip[3]) * adsE + (spr[3] - hip[3]) * sprintE;
    ry += (ads[4] - hip[4]) * adsE + (spr[4] - hip[4]) * sprintE;
    rz += (ads[5] - hip[5]) * adsE + (spr[5] - hip[5]) * sprintE;

    // ---- idle sway and walk bob (both nearly vanish while aiming) ----
    const calm = 1 - 0.78 * adsE;
    px += Math.sin(time * 0.9) * 0.0016 * calm;
    py += Math.sin(time * 1.37 + 1.3) * 0.0024 * calm;
    rx += Math.sin(time * 1.37 + 0.5) * 0.005 * calm;
    rz += Math.sin(time * 0.71) * 0.006 * calm;
    const stride = f.move * grounded * (1 - 0.8 * adsE) * (1 + 1.1 * sprint);
    const swing = Math.sin(bobPhase);
    px += swing * 0.0052 * stride;
    py += (Math.cos(bobPhase * 2) - 1) * 0.0034 * stride;
    rz += swing * 0.014 * stride;
    ry += swing * 0.009 * stride;

    // ---- look lag, landing lag ----
    const lag = 1 - 0.55 * adsE;
    ry += lagYaw * lag;
    rx += lagPitch * lag;
    px -= lagYaw * 0.22 * lag;
    py += lagPitch * 0.18 * lag + fall;
    rz += lagYaw * 0.5 * lag;

    // ---- recoil ----
    pz += kz;
    rx += kp;
    rz += kr;
    py += kp * 0.06;

    // ---- raise / lower on a weapon switch ----
    const low = 1 - f.raise;
    const lowE = low * low * (3 - 2 * low);
    py -= 0.18 * lowE;
    px += 0.04 * lowE;
    rx -= 0.7 * lowE;
    rz -= 0.3 * lowE;

    // ---- actions: reload, pump, grenade throw ----
    gun.x = gun.y = gun.z = gun.rx = gun.ry = gun.rz = 0;
    hand.x = hand.y = hand.z = hand.rx = hand.ry = hand.rz = 0;
    grip.x = grip.y = grip.z = 0;
    bolt.lift = bolt.draw = 0;
    magOff.x = magOff.y = magOff.z = 0;
    magOff.visible = true;
    let action = 0;   // pistol: slide locked open (0..1); pump guns: pump stroke (0..1)
    const reloading = f.reload >= 0;
    const kind = m.action;
    if (kind === 'slide') {
      action = f.magEmpty && !reloading ? 1 : 0;
      if (reloading) action = reloadPistol(m, f.reload, f.reloadFromEmpty);
    } else if (kind === 'pump') {
      if (reloading) action = reloadTube(m, f.reload, f.reloadFromEmpty);
      else m.nodes.shell.visible = false;
      action = Math.max(action, bump(0.16, 0.6, f.sinceShot));   // rack the pump after every shot
      addGun(action, 0, -0.012, 0.004, -0.045, 0, 0.06);
    } else if (kind === 'drum') {
      // A quarter turn just after each shot (kick() counted it), one more for every round loaded.
      let turn = smoothstep(DRUM_TURN_START, DRUM_TURN_END, f.sinceShot) - 1;
      if (reloading) turn += reloadDrum(m, f.reload);
      else m.nodes.shell.visible = false;
      m.nodes.drum.rotation.z = -(m.drumAt + turn) * m.drumStep;
    } else if (kind === 'bolt') {
      if (reloading) reloadBolt(m, f.reload);
      else boltCycle(m, f.sinceShot * BOLT_CYCLE_RATE);
    } else if (reloading) {
      reloadRifle(m, f.reload);
    }
    if (f.throwT >= 0) {
      // The throw takes the support hand over from whatever it was doing.
      const s = f.throwT / THROW_TIME;
      const own = 1 - (smoothstep(0, 0.15, s) - smoothstep(0.72, 1, s));
      hand.x *= own; hand.y *= own; hand.z *= own;
      hand.rx *= own; hand.ry *= own; hand.rz *= own;
      throwSwing(m, s);
    } else {
      m.grenadeProp.visible = false;
    }

    rig.position.set(px + gun.x, py + gun.y, pz + gun.z);
    rig.rotation.set(rx + gun.rx, ry + gun.ry, rz + gun.rz);

    // ---- moving parts ----
    const nodes = m.nodes;
    const cycle = bump(0, 0.085, f.sinceShot);   // slide / bolt snapping back and forth
    if (kind === 'slide') {
      nodes.slide.position.z = Math.max(cycle, action) * 0.034;
    } else if (kind === 'pump') {
      const stroke = action * m.pumpTravel;
      nodes.pump.position.z = stroke;
      nodes.bolt.position.z = stroke * 0.9;
      hand.z += stroke;
    } else if (kind === 'bolt') {
      nodes.bolt.rotation.z = BOLT_LIFT_ANGLE * bolt.lift;
      nodes.bolt.position.z = m.boltTravel * bolt.draw;
      const g = m.gripRest;
      m.rightHand.position.set(g.x + grip.x, g.y + grip.y, g.z + grip.z);
    } else if (kind === 'auto') {
      nodes.bolt.position.z = cycle * 0.05;
    }
    if (nodes.mag) {
      nodes.mag.position.set(magOff.x, magOff.y, magOff.z);
      nodes.mag.visible = magOff.visible;
    }
    const rest = m.handRest;
    m.leftHand.position.set(rest.x + hand.x, rest.y + hand.y, rest.z + hand.z);
    m.leftHand.rotation.set(hand.rx, hand.ry, hand.rz);

    // ---- muzzle flash (about 50 ms) and its light ----
    if (flashFresh) flashFresh = false;
    else if (flashLeft > 0) flashLeft -= dt;
    if (flashLeft > 0) {
      const life = flashLeft / FLASH_TIME;
      const size = flashScale * (0.55 + 0.45 * life);
      flash.visible = true;
      burst.scale.set(size, size, 1);
      burst.position.z = -size * 0.12;
      flameA.scale.set(size * 0.5, size * 0.5, size * 1.5);
      flameB.scale.set(size * 0.5, size * 0.5, size * 1.5);
    } else {
      flash.visible = false;
      lightLevel = damp(lightLevel, 0, 45, dt);
    }
    flashLight.intensity = t.light * lightLevel;

    // A gun with a scope is put away once the HUD's view through the scope has taken over.
    view.scoped = t.scope > 0 && adsE >= t.scope;
    rig.visible = !view.scoped;

    updateProjection(adsE);
    scene.updateMatrixWorld();
    muzzleView.setFromMatrixPosition(flash.matrixWorld);
  }

  function reset(index) {
    time = 0; bobPhase = 0; sprint = 0; grounded = 1; lagYaw = 0; lagPitch = 0; fall = 0;
    kz = kzV = kp = kpV = kr = krV = 0;
    flashLeft = 0; flashFresh = false; lightLevel = 0;
    flash.visible = false;
    flashLight.intensity = 0;
    view.scoped = false;
    rig.visible = true;
    for (const m of models) {
      m.grenadeProp.visible = false;
      if (m.nodes.shell) m.nodes.shell.visible = false;
      m.rightHand.position.copy(m.gripRest);
      if (m.action === 'bolt') { m.nodes.bolt.rotation.z = 0; m.nodes.bolt.position.z = 0; }
      if (m.action === 'drum') { m.drumAt = 0; m.nodes.drum.rotation.z = 0; }
    }
    show(index);
  }

  setAspect(ctx.camera && ctx.camera.aspect > 0 ? ctx.camera.aspect : 16 / 9);
  show(0);
  updateProjection(0);
  scene.updateMatrixWorld(true);

  /** GPU-side set-up of the private scene, repeated when a lost WebGL context has been restored. */
  function prepare() {
    buildEnvironment();
    // Compile every shader of the private scene now, so the first shot does not hitch.
    try {
      ctx.renderer.compile(scene, camera);
    } catch (err) {
      console.warn('[weapons] view-model warm-up failed', err);
    }
  }
  if (ctx.renderer) {
    prepare();
    const canvas = ctx.renderer.domElement;
    if (canvas) {
      canvas.addEventListener('webglcontextlost', dropEnvironment);
      canvas.addEventListener('webglcontextrestored', prepare);
    }
  }

  const view = { scene, camera, models, muzzleView, update, kick, reset, setAspect, scoped: false };
  return view;
}

// =================================================================================================
// Projectiles in flight (grenades, launcher shells), swept against the ground, the arena bounds and
// every `bullets && active` collider. A projectile record carries what the sweep needs:
//   mesh.position, vel (THREE.Vector3), grounded, radius, gravity, bounce.
// =================================================================================================

function createSweeper(ctx) {
  const events = ctx.events;
  const box = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  const normal = { x: 0, y: 0, z: 0 };

  /**
   * A grenade released within a radius of `c` can meet one of its faces with its centre nearer
   * than a radius (see move()): part of it, up to half, is inside the box, and on a top it would
   * settle and roll like that. It is set back to one radius off the face, where a sweep from
   * outside the skin would have stopped it. Not where that place is taken: under the ground,
   * outside the arena or within a radius of another collider. There it stays as it is, which is
   * never inside a solid.
   */
  function seat(p, c, nx, ny, nz, r) {
    const world = ctx.world;
    const x = nx > 0 ? c.maxX + r : nx < 0 ? c.minX - r : p.x;
    const y = ny > 0 ? c.maxY + r : ny < 0 ? c.minY - r : p.y;
    const z = nz > 0 ? c.maxZ + r : nz < 0 ? c.minZ - r : p.z;
    if (y < r) return;
    const bounds = world.bounds;
    if (bounds && (x > bounds.maxX - r || x < bounds.minX + r || z > bounds.maxZ - r || z < bounds.minZ + r)) return;
    const colliders = world.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const o = colliders[i];
      if (o === c || !o.bullets || !o.active) continue;
      if (x > o.minX - r && x < o.maxX + r && y > o.minY - r && y < o.maxY + r && z > o.minZ - r && z < o.maxZ + r) return;
    }
    p.set(x, y, z);
  }

  /**
   * Move one projectile through `dt`, bouncing off whatever it meets on the way. With `stop` it
   * halts where it first meets a surface instead (an armed shell). True when it met one.
   */
  function move(g, dt, stop) {
    const p = g.mesh.position;
    const v = g.vel;
    const r = g.radius;
    const world = ctx.world;
    const colliders = world && world.colliders;
    const bounds = world && world.bounds;
    let touched = false;

    if (g.grounded) {   // rolling: drag instead of free flight
      const drag = Math.exp(-GRENADE_ROLL_DRAG * dt);
      v.x *= drag;
      v.z *= drag;
    }
    g.grounded = false;
    v.y -= g.gravity * dt;

    let left = dt;
    for (let iter = 0; iter < GRENADE_MAX_BOUNCES && left > 1e-6; iter++) {
      const speed = v.length();
      if (speed < 1e-5) break;
      const dx = v.x / speed;
      const dy = v.y / speed;
      const dz = v.z / speed;
      const reach = speed * left;
      let best = reach;
      let hit = false;
      let nx = 0;
      let ny = 0;
      let nz = 0;
      let near = null;   // the collider whose face is met with the centre nearer to it than a radius

      // Ground plane (the grenade's centre stops one radius above it).
      if (dy < 0) {
        const tt = Math.max(0, (r - p.y) / dy);
        if (tt <= best) { best = tt; hit = true; nx = 0; ny = 1; nz = 0; }
      }
      // Arena bounds act as infinitely tall walls: a lob over the perimeter comes back.
      if (bounds) {
        if (dx > 0) { const tt = Math.max(0, (bounds.maxX - r - p.x) / dx); if (tt < best) { best = tt; hit = true; nx = -1; ny = 0; nz = 0; } }
        if (dx < 0) { const tt = Math.max(0, (bounds.minX + r - p.x) / dx); if (tt < best) { best = tt; hit = true; nx = 1; ny = 0; nz = 0; } }
        if (dz > 0) { const tt = Math.max(0, (bounds.maxZ - r - p.z) / dz); if (tt < best) { best = tt; hit = true; nx = 0; ny = 0; nz = -1; } }
        if (dz < 0) { const tt = Math.max(0, (bounds.minZ + r - p.z) / dz); if (tt < best) { best = tt; hit = true; nx = 0; ny = 0; nz = 1; } }
      }
      if (colliders) {
        for (let i = 0; i < colliders.length; i++) {
          const c = colliders[i];
          if (!c.bullets || !c.active) continue;
          box.minX = c.minX - r; box.maxX = c.maxX + r;
          box.minY = c.minY - r; box.maxY = c.maxY + r;
          box.minZ = c.minZ - r; box.maxZ = c.maxZ + r;
          if (p.x > box.minX && p.x < box.maxX && p.y > box.minY && p.y < box.maxY && p.z > box.minZ && p.z < box.maxZ) {
            // Already within a radius of the box (thrown while hugging it), where the sweep would
            // report a hit at once whatever the heading. Inside the solid itself the grenade is
            // let out instead of being trapped. In the skin around it, it is in front of a face:
            // heading into that face it bounces off here, heading away it simply leaves.
            const fx = p.x <= c.minX ? -1 : p.x >= c.maxX ? 1 : 0;
            const fy = p.y <= c.minY ? -1 : p.y >= c.maxY ? 1 : 0;
            const fz = p.z <= c.minZ ? -1 : p.z >= c.maxZ ? 1 : 0;
            if (fx * fx + fy * fy + fz * fz > 1) {
              // Past an edge it is in front of no face at all: a lob from just above the top edge of
              // whatever the thrower leans on goes over it. Only the box itself can still be hit,
              // and has to be looked for: the skin is thinner than one frame of flight.
              const tt = rayAABB(p.x, p.y, p.z, dx, dy, dz, c, best, normal);
              if (tt >= 0 && tt < best) { best = tt; hit = true; nx = normal.x; ny = normal.y; nz = normal.z; near = c; }
              continue;
            }
            // Off a side or an underside the bounce takes it out of the skin. On a top it would fall
            // back and settle where it is, so there it is first set clear of the face (see seat()).
            if (dx * fx < 0) { best = 0; hit = true; nx = fx; ny = 0; nz = 0; near = null; }
            else if (dz * fz < 0) { best = 0; hit = true; nx = 0; ny = 0; nz = fz; near = null; }
            else if (dy * fy < 0) { best = 0; hit = true; nx = 0; ny = fy; nz = 0; near = fy > 0 ? c : null; }
            continue;
          }
          const tt = rayAABB(p.x, p.y, p.z, dx, dy, dz, box, best, normal);
          if (tt < 0 || tt >= best) continue;
          best = tt; hit = true; nx = normal.x; ny = normal.y; nz = normal.z; near = null;
        }
      }

      p.x += dx * best;
      p.y += dy * best;
      p.z += dz * best;
      if (!hit) break;
      touched = true;
      if (stop) return true;
      left *= 1 - best / reach;
      if (near) seat(p, near, nx, ny, nz, r);
      p.x += nx * GRENADE_SKIN;
      p.y += ny * GRENADE_SKIN;
      p.z += nz * GRENADE_SKIN;

      const vn = v.x * nx + v.y * ny + v.z * nz;   // < 0: moving into the surface
      if (vn >= 0) continue;
      if (ny > 0.7 && -vn < GRENADE_REST_SPEED) {
        // Too slow to bounce on a floor-like surface: settle and roll.
        v.x -= vn * nx; v.y -= vn * ny; v.z -= vn * nz;
        g.grounded = true;
      } else {
        const k = (1 + g.bounce) * vn;
        v.x -= k * nx; v.y -= k * ny; v.z -= k * nz;
        const keep = -g.bounce * vn;               // new normal speed
        v.x = nx * keep + (v.x - nx * keep) * GRENADE_FRICTION;
        v.y = ny * keep + (v.y - ny * keep) * GRENADE_FRICTION;
        v.z = nz * keep + (v.z - nz * keep) * GRENADE_FRICTION;
        events.emit('grenade:bounce', { position: p });
      }
    }
    return touched;
  }

  return { move };
}

// =================================================================================================
// Grenades in flight: pooled meshes in the world scene that go off on their fuse.
// =================================================================================================

function createGrenades(ctx, geometry, sweeper) {
  const cfg = ctx.config.grenade;
  const events = ctx.events;
  const bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.15, roughness: 0.6 });
  const ledMaterial = new THREE.MeshBasicMaterial({ color: 0xff3018, toneMapped: false });
  const ledGeometry = new THREE.SphereGeometry(0.0075, 8, 6);
  const pool = [];
  for (let i = 0; i < GRENADE_POOL; i++) {
    const mesh = new THREE.Mesh(geometry, bodyMaterial);
    mesh.visible = false;
    const led = new THREE.Mesh(ledGeometry, ledMaterial);   // blinks faster as the fuse burns down
    led.position.set(0, 0.05, 0);
    mesh.add(led);
    ctx.scene.add(mesh);
    pool.push({
      active: false, mesh, led, vel: new THREE.Vector3(), fuse: 0, blink: 0, grounded: false,
      radius: cfg.colliderRadius, gravity: ctx.config.player.gravity, bounce: cfg.bounce,
    });
  }
  let live = 0;

  const blast = new THREE.Vector3();
  // Read-only options shared by every detonation.
  const explodeOptions = {
    radius: cfg.radius, damage: cfg.damage, source: 'grenade', weaponId: 'grenade', playerDamage: cfg.damage * cfg.selfDamageMul,
  };

  function launch(origin, velocity) {
    let g = null;
    for (let i = 0; i < pool.length; i++) if (!pool[i].active) { g = pool[i]; break; }
    if (!g) return false;
    g.active = true;
    g.mesh.position.copy(origin);
    g.mesh.rotation.set(Math.random() * TAU, Math.random() * TAU, 0);
    g.mesh.scale.setScalar(1);
    g.mesh.visible = true;
    g.led.visible = true;
    g.vel.copy(velocity);
    g.fuse = cfg.fuse;
    g.blink = 0;
    g.grounded = false;
    live += 1;
    events.emit('grenade:throw', { position: g.mesh.position });
    return true;
  }

  function retire(g) {
    g.active = false;
    g.mesh.visible = false;
    live -= 1;
  }

  function update(dt) {
    if (live === 0 || !(dt > 0)) return;
    for (let i = 0; i < pool.length; i++) {
      const g = pool[i];
      if (!g.active) continue;
      g.fuse -= dt;
      if (g.fuse <= 0) {
        blast.copy(g.mesh.position);
        retire(g);   // before the callback: an explosion may reach back into this system
        if (typeof ctx.explode === 'function') ctx.explode(blast, explodeOptions);
        continue;
      }
      sweeper.move(g, dt, false);
      g.mesh.scale.setScalar(lerp(1, GRENADE_VISUAL_SCALE, clamp01((cfg.fuse - g.fuse) / GRENADE_GROW_TIME)));
      const roll = Math.hypot(g.vel.x, g.vel.z);
      g.mesh.rotation.x += roll * dt * 4;
      g.mesh.rotation.z += roll * dt * 1.7;
      g.blink += dt * (3 + 13 * (1 - g.fuse / cfg.fuse));
      g.led.visible = g.blink % 1 < 0.5;
    }
  }

  function reset() {
    for (let i = 0; i < pool.length; i++) if (pool[i].active) retire(pool[i]);
    live = 0;
  }

  return {
    launch, update, reset, pool,
    get live() { return live; },
  };
}

// =================================================================================================
// Launcher shells in flight: pooled meshes in the world scene. A shell flies on an arc of its own
// gravity, nose along its path. Armed (`armDistance` from where it left the gun) it goes off where
// it first meets a zombie, the ground, a prop or the arena wall; before that it bounces off what it
// met and goes off on a short fuse instead, so a shot into a zombie at arm's length does not blow up
// in the shooter's face. The pool holds as many shells as the gun can have in the air at once.
// =================================================================================================

/** A 40 mm round (about 10 cm long), its nose up +y; returns a merged geometry. */
function buildShellGeometry() {
  const parts = createParts();
  parts.limb('body', COL.round40, [0, -0.05, 0], [0, 0.0, 0], 0.0205, 0.0205);
  parts.limb('body', COL.round40Tip, [0, 0.0, 0], [0, 0.044, 0], 0.0205, 0.012);
  parts.limb('body', COL.steelDark, [0, -0.052, 0], [0, -0.046, 0], 0.0215, 0.0215);   // base rim
  const holder = new THREE.Group();
  parts.build(holder, { body: null });
  return holder.children[0].geometry;
}

/** Soft round glow for the shell's tracer: white-hot core, orange falloff (drawn once on a canvas). */
function makeFlareTexture() {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const h = size / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  grad.addColorStop(0, 'rgba(255,250,230,1)');
  grad.addColorStop(0.18, 'rgba(255,210,130,0.9)');
  grad.addColorStop(0.45, 'rgba(255,130,40,0.35)');
  grad.addColorStop(1, 'rgba(255,90,10,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Open cone hanging below its tip at the origin (−y, length SHELL_STREAK_LENGTH), hot at the top, black at the tail. */
function buildStreakGeometry() {
  const g = new THREE.CylinderGeometry(SHELL_STREAK_RADIUS, 0, SHELL_STREAK_LENGTH, 8, 1, true);
  g.translate(0, -SHELL_STREAK_LENGTH / 2, 0);
  const p = g.attributes.position;
  const colors = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = 1 + p.getY(i) / SHELL_STREAK_LENGTH;   // 1 at the tracer, 0 at the tail (additive: black is nothing)
    colors[i * 3] = 1.0 * t * t;
    colors[i * 3 + 1] = 0.55 * t * t;
    colors[i * 3 + 2] = 0.18 * t * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function createShells(ctx, def, sweeper) {
  const cfg = def.shell;
  const events = ctx.events;
  const geometry = buildShellGeometry();
  const bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.5 });
  // The burning tracer element at its base: the shell is small and fast, this is what the eye follows.
  // Its glow, streak and flare go out with it when the shell glances off unarmed (fuseShell).
  const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffb35a, toneMapped: false, fog: false });
  const glowGeometry = new THREE.SphereGeometry(0.016, 8, 6);
  const streakMaterial = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    side: THREE.DoubleSide,
  });
  const streakGeometry = buildStreakGeometry();
  const flareMaterial = new THREE.SpriteMaterial({
    map: makeFlareTexture(), color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    toneMapped: false, fog: false,
  });
  const pool = [];
  const size = shellPoolSize(def);
  for (let i = 0; i < size; i++) {
    const mesh = new THREE.Mesh(geometry, bodyMaterial);
    mesh.visible = false;
    const glow = new THREE.Mesh(glowGeometry, glowMaterial);
    glow.position.set(0, -0.058, 0);
    mesh.add(glow);
    const streak = new THREE.Mesh(streakGeometry, streakMaterial);
    streak.frustumCulled = false;
    glow.add(streak);
    const flare = new THREE.Sprite(flareMaterial);
    flare.scale.setScalar(SHELL_FLARE_SIZE);
    glow.add(flare);
    ctx.scene.add(mesh);
    pool.push({
      active: false, mesh, glow, vel: new THREE.Vector3(), origin: new THREE.Vector3(), grounded: false,
      radius: cfg.colliderRadius, gravity: cfg.gravity, bounce: cfg.bounce,
      age: 0, fused: false, fuse: 0, damage: 0, serial: 0, trail: 0, flare, streak,
    });
  }
  let live = 0;
  let serial = 0;

  const blast = new THREE.Vector3();
  const heading = new THREE.Vector3();
  const NOSE = new THREE.Vector3(0, 1, 0);
  // Shared by every detonation; damage is set per shell (double damage when it was fired).
  const explodeOptions = {
    radius: cfg.radius, damage: def.damage, source: 'launcher', weaponId: def.id, playerDamage: shellSelfDamage(def),
  };
  // Zombies a detonation hurt: a shell that reached any counts as a hit for the accuracy stat.
  let counting = false;
  let struck = 0;
  const hitPayload = { weaponId: def.id };
  const bouncePayload = { position: null };
  const trailPoint = new THREE.Vector3();
  const trailPayload = { position: trailPoint, vel: null };
  events.on('zombie:hit', (e) => { if (counting && e && e.source === 'explosion') struck += 1; });

  function retire(g) {
    g.active = false;
    g.mesh.visible = false;
    live -= 1;
  }

  function detonate(g) {
    blast.copy(g.mesh.position);
    explodeOptions.damage = g.damage;
    retire(g);   // before the callback: an explosion may reach back into this system
    if (typeof ctx.explode !== 'function') return;
    counting = true;
    struck = 0;
    try {
      ctx.explode(blast, explodeOptions);
    } finally {
      counting = false;
    }
    if (struck > 0) events.emit('weapon:hit', hitPayload);
  }

  /** Fire one shell from `origin` at `velocity`; `damageMul` is the double-damage power-up as it stands now. */
  function launch(origin, velocity, damageMul) {
    let g = null;
    let oldest = null;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if (!c.active) { g = c; break; }
      if (!oldest || c.serial < oldest.serial) oldest = c;
    }
    if (!g) {
      // Cannot happen at the gun's rate of fire (shellPoolSize), but a full pool must not swallow a shot.
      detonate(oldest);
      g = oldest;
    }
    g.active = true;
    g.mesh.position.copy(origin);
    g.origin.copy(origin);
    g.vel.copy(velocity);
    g.mesh.quaternion.setFromUnitVectors(NOSE, heading.copy(velocity).normalize());
    g.mesh.scale.setScalar(SHELL_VISUAL_SCALE);
    g.mesh.visible = true;
    g.glow.visible = true;
    g.grounded = false;
    g.age = 0;
    g.fused = false;
    g.fuse = 0;
    g.damage = def.damage * damageMul;
    g.serial = ++serial;
    g.trail = SHELL_TRAIL_START;
    g.flare.scale.setScalar(0);
    g.streak.scale.y = 0;
    live += 1;
    return g;
  }

  /** The shell met something before it was armed: it glances off and its fuse starts. */
  function fuseShell(g) {
    if (g.fused) return;
    g.fused = true;
    g.fuse = cfg.fuse;
    g.glow.visible = false;
  }

  /**
   * Did the shell's path through this frame (a straight line at its present velocity, which is
   * what it is over 1/60 s) meet a zombie before anything solid? Leaves the hit in `zombieHit`.
   */
  let zombieHit = null;
  function meetsZombie(g, dt) {
    zombieHit = null;
    const zombies = ctx.zombies;
    if (!zombies || typeof zombies.raycast !== 'function') return false;
    const speed = g.vel.length();
    if (!(speed > 1e-4)) return false;
    heading.copy(g.vel).multiplyScalar(1 / speed);
    const reach = speed * dt + g.radius;
    const hit = zombies.raycast(g.mesh.position, heading, reach);
    if (!hit) return false;
    const world = ctx.world;
    const wall = world && typeof world.raycast === 'function' ? world.raycast(g.mesh.position, heading, hit.dist) : null;
    if (wall && wall.dist < hit.dist) return false;
    zombieHit = hit;
    return true;
  }

  function update(dt) {
    if (live === 0 || !(dt > 0)) return;
    for (let i = 0; i < pool.length; i++) {
      const g = pool[i];
      if (!g.active) continue;
      g.age += dt;
      const p = g.mesh.position;
      if (g.fused) {
        g.fuse -= dt;
        if (g.fuse <= 0) { detonate(g); continue; }
        sweeper.move(g, dt, false);
        const roll = Math.hypot(g.vel.x, g.vel.z);
        g.mesh.rotation.x += roll * dt * SHELL_BOUNCE_SPIN;
        continue;
      }
      if (g.age >= cfg.life) { detonate(g); continue; }
      const armed = shellArmed(cfg, p.distanceTo(g.origin));
      if (meetsZombie(g, dt)) {
        if (armed) {
          p.copy(zombieHit.point);
          detonate(g);
          continue;
        }
        // Too close to the gun: it glances off the body and drops at the zombie's feet, fuse burning.
        g.vel.x *= -cfg.glance;
        g.vel.z *= -cfg.glance;
        g.vel.y = Math.min(g.vel.y, 0) * cfg.glance;
        fuseShell(g);
        bouncePayload.position = p;
        events.emit('grenade:bounce', bouncePayload);
        continue;
      }
      if (sweeper.move(g, dt, armed)) {
        if (armed) { detonate(g); continue; }
        fuseShell(g);
      }
      if (!g.fused && g.vel.lengthSq() > 1e-6) g.mesh.quaternion.setFromUnitVectors(NOSE, heading.copy(g.vel).normalize());
      if (!g.fused) {
        const grown = clamp01(p.distanceTo(g.origin) / SHELL_GLOW_GROW);
        g.flare.scale.setScalar(SHELL_FLARE_SIZE * grown);
        g.streak.scale.y = grown;
        leaveTrail(g, dt);
      }
    }
  }

  /** Sparks every SHELL_TRAIL_STEP of the path this frame, spaced back along it from where the shell is now. */
  function leaveTrail(g, dt) {
    const speed = g.vel.length();
    if (!(speed > 1e-3)) return;
    g.trail -= speed * dt;
    trailPayload.vel = g.vel;
    while (g.trail <= 0) {
      trailPoint.copy(g.mesh.position).addScaledVector(g.vel, g.trail / speed);   // g.trail ≤ 0: behind the shell
      events.emit('shell:trail', trailPayload);
      g.trail += SHELL_TRAIL_STEP;
    }
  }

  function reset() {
    for (let i = 0; i < pool.length; i++) if (pool[i].active) retire(pool[i]);
    live = 0;
  }

  return {
    launch, update, reset, pool,
    get live() { return live; },
  };
}

// =================================================================================================
// Weapon system.
// =================================================================================================

export function createWeapons(ctx) {
  const config = ctx.config;
  const events = ctx.events;
  const grenadeCfg = config.grenade;
  const rng = () => (ctx.rng ? ctx.rng() : Math.random());

  // Fire timing and bloom belong to each gun and keep running while it is put away: switching
  // weapons must never make a gun ready sooner than its own rate of fire allows.
  const slots = config.weaponOrder.map((id) => ({
    id, def: config.weapons[id], unlocked: false, mag: 0, reserve: 0, reloading: false, reloadLeft: 0,
    fireTimer: 0,    // seconds until the rpm allows the next round
    holdTimer: 0,    // semi-auto: seconds until a held trigger repeats
    // Radians that firing has added to the cone. Other modules may read it (touch auto-fire rests the
    // trigger by it), and a gun left alone comes back to exactly 0, not to a small remainder.
    bloom: 0,
    bloomHold: 0,    // seconds before bloom starts to recover
  }));

  const grenadeGeometry = buildGrenadeGeometry();
  const view = createViewModel(ctx, grenadeGeometry);
  const sweeper = createSweeper(ctx);
  const grenades = createGrenades(ctx, grenadeGeometry, sweeper);
  // A shell pool for each gun that fires shells (the launcher), by weapon id.
  const shellPools = {};
  const shellList = [];
  for (let i = 0; i < slots.length; i++) {
    const def = slots[i].def;
    if (!def.shell) continue;
    shellPools[def.id] = createShells(ctx, def, sweeper);
    shellList.push(shellPools[def.id]);
  }
  // Rounds that pierce: the zombies one round passes through, nearest first (scratch, sized once).
  let pierceMax = 1;
  for (let i = 0; i < slots.length; i++) if (slots[i].def.pierce > pierceMax) pierceMax = Math.floor(slots[i].def.pierce);
  const pierceZombie = new Array(pierceMax).fill(null);
  const pierceDist = new Float64Array(pierceMax);
  const pierceHead = new Uint8Array(pierceMax);
  const piercePoint = Array.from({ length: pierceMax }, () => new THREE.Vector3());
  const pierceSkip = [];

  // ---- state ---------------------------------------------------------------------------------
  let shownIndex = 0;        // slot whose model is on screen (lags `current` while switching)
  let raise = 1;             // 0 = lowered out of view … 1 = ready to fire
  let pressBuffer = 0;       // semi-auto: a fresh press waits this long for the gun to be ready
  let prevFire = false;
  let dryTimer = 0;
  let reloadQueued = false;  // R was pressed while the action was still cycling
  let reloadFromEmpty = false;
  let sinceShot = 10;
  let grenadeCooldown = 0;
  let throwT = -1;           // seconds into the throw animation, −1 when idle
  let throwReleased = true;
  let putAway = 0;           // slot of the gun that was put away for the pistol when the player went down; 0: none

  // Scratch (never allocate while playing).
  const eye = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();
  const hitNormal = new THREE.Vector3();
  const muzzle = new THREE.Vector3();
  const spawn = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const WORLD_UP = new THREE.Vector3(0, 1, 0);
  // Reused payloads of the two hot events and of zombies.damage (listeners read them at once).
  const hitInfo = { point: hitPoint, dir, headshot: false, source: 'bullet', weaponId: '' };
  const tracePayload = { from: eye, to: hitPoint, kind: 'none', normal: null, headshot: false, weaponId: '' };
  const firePayload = { weaponId: '', muzzle, dir: aim, hitZombie: false };
  const frame = {
    index: 0, raise: 1, ads: 0, reload: -1, reloadFromEmpty: false, magEmpty: false, sinceShot: 10, throwT: -1,
    sprint: false, move: 0, lookX: 0, lookY: 0, onGround: true, velY: 0,
  };

  const api = {
    slots,
    current: slots[0],
    grenades: grenadeCfg.start,
    adsAmount: 0,
    scoped: false,      // the gun's scope is up: the HUD draws the view through it, the model is away
    reset, update, getSpread, unlock, addAmmo, addGrenades, renderViewModel, getMuzzleWorldPosition, hasScope,
    snapshot, restore,
    // The view-model's own scene and camera: main.js draws them once in its shader warm-up.
    viewScene: view.scene,
    viewCamera: view.camera,
    // Not part of the contract: handles for tests and debugging.
    grenadesInFlight: grenades.pool,
    shellsInFlight: shellList.length ? shellList[0].pool : [],
  };

  function isReady() { return slots[shownIndex] === api.current && raise >= 1; }

  /**
   * Is the player down (player.downed, which a game mode sets)? Then the pistol is the only gun:
   * whatever else was in hand is put away, no other comes out, and no grenade is thrown. The gun
   * that was put away is in the hand again when the player stands (see update()).
   */
  function pistolOnly() {
    const player = ctx.player;
    return !!(player && player.downed);
  }

  /**
   * Has the gun in `slot` (the one in hand when none is given) a scope, which aiming looks through
   * (VIEW_TUNE scope)? The touch controls show their scope button only for such a gun.
   */
  function hasScope(slot) {
    const s = slot || api.current;
    const tune = s ? VIEW_TUNE[s.id] : null;
    return !!(tune && tune.scope > 0);
  }

  function cancelReload(slot) {
    slot.reloading = false;
    slot.reloadLeft = 0;
    reloadQueued = false;
  }

  // ---- switching -------------------------------------------------------------------------------
  function switchTo(index) {
    const slot = slots[index];
    if (!slot || !slot.unlocked || slot === api.current) return false;
    if (index !== 0 && pistolOnly()) return false;
    cancelReload(api.current);
    api.current = slot;
    pressBuffer = 0;
    events.emit('weapon:switch', { weaponId: slot.id });
    return true;
  }

  /**
   * A press that asks for something the player does not have changes nothing, but it is answered (the
   * HUD and the audio listen): silence would read as a key that was not taken.
   */
  function deny(what, index) {
    events.emit('weapon:denied', { what, index });
  }

  /** A slot asked for by its own key. Wheel and swap button go through cycle(), which passes locked slots over. */
  function selectSlot(index) {
    const slot = slots[index];
    if (slot && (!slot.unlocked || (index !== 0 && pistolOnly()))) deny('slot', index);
    else switchTo(index);
  }

  function cycle(delta) {
    const n = slots.length;
    let i = slots.indexOf(api.current);
    for (let step = 0; step < n; step++) {
      i = (i + delta + n) % n;
      if (slots[i].unlocked) { switchTo(i); return; }
    }
  }

  /**
   * Highest unlocked slot other than the current one that can still shoot, or −1. Never the
   * launcher: a trigger still held on a dry gun would fire it into whatever is at arm's length.
   */
  function findLoadedSlot() {
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i];
      if (s !== api.current && s.unlocked && !s.def.shell && (s.mag > 0 || s.reserve > 0)) return i;
    }
    return -1;
  }

  function advanceSwitch(dt) {
    const rate = 2 / config.switchTime;   // half the time down, half up
    if (slots[shownIndex] !== api.current) {
      raise -= rate * dt;
      if (raise <= 0) {
        // Out of view: swap the model; time left over from this frame already lifts the new gun.
        shownIndex = slots.indexOf(api.current);
        raise = Math.min(1, -raise);
        // The gun coming up is as far through its cycle as its own cooldown says, so a pump
        // stroke cut short by the switch is seen finishing before the gun fires again.
        const incoming = api.current;
        sinceShot = incoming.fireTimer > 0 ? Math.max(0, 60 / incoming.def.rpm - incoming.fireTimer) : 10;
      }
    } else if (raise < 1) {
      raise = Math.min(1, raise + rate * dt);
    }
  }

  // ---- reloading -------------------------------------------------------------------------------
  function startReload(slot) {
    if (slot.reloading || slot.mag >= slot.def.magSize || !(slot.reserve > 0)) return false;
    slot.reloading = true;
    slot.reloadLeft = slot.def.reloadTime;
    reloadFromEmpty = slot.mag === 0;
    reloadQueued = false;
    pressBuffer = 0;
    events.emit('weapon:reload', { weaponId: slot.id, duration: slot.def.reloadTime });
    return true;
  }

  function advanceReload(dt) {
    const slot = api.current;
    if (!slot.reloading) return;
    slot.reloadLeft -= dt;
    if (slot.reloadLeft > 0) return;
    const take = Math.min(slot.def.magSize - slot.mag, slot.reserve);
    slot.mag += take;
    if (slot.reserve !== Infinity) slot.reserve -= take;
    slot.reloading = false;
    slot.reloadLeft = 0;
    events.emit('weapon:reloaded', { weaponId: slot.id });
  }

  // ---- shooting --------------------------------------------------------------------------------
  function getSpread() {
    const def = api.current.def;
    const player = ctx.player;
    const move = player ? clamp01(player.moveAmount || 0) : 0;
    let spread = Math.min(def.spreadMax, def.spread + def.spreadMove * move + api.current.bloom);
    spread *= lerp(1, def.adsSpreadMul, api.adsAmount);
    if (player && player.onGround === false) spread *= AIRBORNE_SPREAD;
    return spread;
  }

  /** Resolve one pellet along `dir` from `eye`; returns true when it struck a zombie. */
  function tracePellet(def, damageMul) {
    const range = def.range;
    let kind = 'none';
    let best = range;
    let zombie = null;
    let barrel = null;
    let headshot = false;

    const zombies = ctx.zombies;
    let hit = zombies ? zombies.raycast(eye, dir, range) : null;
    if (hit && hit.dist < best) {
      kind = 'zombie'; best = hit.dist; zombie = hit.zombie; headshot = !!hit.headshot;
      hitPoint.copy(hit.point);
    }
    const world = ctx.world;
    hit = world ? world.raycast(eye, dir, range) : null;
    if (hit && hit.dist < best) {
      kind = 'world'; best = hit.dist;
      hitPoint.copy(hit.point);
      hitNormal.copy(hit.normal);
    }
    const barrels = ctx.barrels;
    hit = barrels ? barrels.raycast(eye, dir, range) : null;
    if (hit) {
      // A barrel also owns a box collider in the world list, which the world ray meets a hair
      // before the barrel's own shape. That box must not shield the barrel from bullets.
      let wins = hit.dist < best;
      if (!wins && kind === 'world' && hit.barrel && hit.barrel.pos && hit.dist - best < 2 * BARREL_FOOTPRINT) {
        const bx = hitPoint.x - hit.barrel.pos.x;
        const bz = hitPoint.z - hit.barrel.pos.z;
        wins = hitPoint.y > 0.02 && bx * bx + bz * bz < BARREL_FOOTPRINT * BARREL_FOOTPRINT;
      }
      if (wins) {
        kind = 'barrel'; best = hit.dist; barrel = hit.barrel;
        hitPoint.copy(hit.point);
        hitNormal.copy(hit.normal);
      }
    }
    if (kind === 'none') hitPoint.copy(eye).addScaledVector(dir, range);
    const struckZombie = kind === 'zombie';

    tracePayload.kind = kind;
    tracePayload.weaponId = def.id;
    tracePayload.normal = kind === 'world' || kind === 'barrel' ? hitNormal : null;
    tracePayload.headshot = struckZombie && headshot;
    events.emit('weapon:trace', tracePayload);

    if (struckZombie) {
      const damage = def.damage * damageFalloff(def, best) * (headshot ? def.headshotMul : 1) * damageMul;
      hitInfo.headshot = headshot;
      hitInfo.weaponId = def.id;
      zombies.damage(zombie, damage, hitInfo);
    } else if (kind === 'barrel') {
      barrels.damage(barrel, def.damage * damageFalloff(def, best) * damageMul);
    }
    return struckZombie;
  }

  /**
   * A round that pierces (def.pierce): it stops in the world or a drum as tracePellet's does, and on
   * the way passes through up to def.pierce zombies, each taking less (pierceDamageMul). The trace
   * ends in the last of them when it is the def.pierce-th, else where the round stopped. Returns
   * true when it struck a zombie.
   */
  function tracePierce(def, damageMul) {
    const range = def.range;
    let kind = 'none';
    let best = range;
    let barrel = null;
    const world = ctx.world;
    let hit = world ? world.raycast(eye, dir, range) : null;
    if (hit && hit.dist < best) {
      kind = 'world'; best = hit.dist;
      hitPoint.copy(hit.point);
      hitNormal.copy(hit.normal);
    }
    const barrels = ctx.barrels;
    hit = barrels ? barrels.raycast(eye, dir, range) : null;
    if (hit) {
      let wins = hit.dist < best;
      if (!wins && kind === 'world' && hit.barrel && hit.barrel.pos && hit.dist - best < 2 * BARREL_FOOTPRINT) {
        const bx = hitPoint.x - hit.barrel.pos.x;
        const bz = hitPoint.z - hit.barrel.pos.z;
        wins = hitPoint.y > 0.02 && bx * bx + bz * bz < BARREL_FOOTPRINT * BARREL_FOOTPRINT;
      }
      if (wins) {
        kind = 'barrel'; best = hit.dist; barrel = hit.barrel;
        hitPoint.copy(hit.point);
        hitNormal.copy(hit.normal);
      }
    }
    if (kind === 'none') hitPoint.copy(eye).addScaledVector(dir, range);

    // The zombies in front of where it stops, nearest first, as many as it passes through.
    const zombies = ctx.zombies;
    const count = Math.min(pierceMax, def.pierce > 1 ? Math.floor(def.pierce) : 1);
    let struck = 0;
    pierceSkip.length = 0;
    while (zombies && struck < count) {
      hit = zombies.raycast(eye, dir, best, pierceSkip);
      if (!hit) break;
      pierceZombie[struck] = hit.zombie;
      pierceDist[struck] = hit.dist;
      pierceHead[struck] = hit.headshot ? 1 : 0;
      piercePoint[struck].copy(hit.point);
      pierceSkip.push(hit.zombie);
      struck += 1;
    }
    pierceSkip.length = 0;
    const stopped = struck > 0 && struck === count;   // the last zombie took what was left of it
    if (stopped) {
      kind = 'zombie';
      hitPoint.copy(piercePoint[struck - 1]);
    }

    tracePayload.kind = kind;
    tracePayload.weaponId = def.id;
    tracePayload.normal = kind === 'world' || kind === 'barrel' ? hitNormal : null;
    tracePayload.headshot = stopped && pierceHead[struck - 1] === 1;
    events.emit('weapon:trace', tracePayload);

    const barrelDamage = kind === 'barrel' ? def.damage * damageFalloff(def, best) * damageMul * pierceDamageMul(def, struck) : 0;
    for (let k = 0; k < struck; k++) {
      const head = pierceHead[k] === 1;
      const damage = def.damage * damageFalloff(def, pierceDist[k]) * (head ? def.headshotMul : 1) * damageMul * pierceDamageMul(def, k);
      hitPoint.copy(piercePoint[k]);
      hitInfo.headshot = head;
      hitInfo.weaponId = def.id;
      zombies.damage(pierceZombie[k], damage, hitInfo);
      pierceZombie[k] = null;
    }
    if (barrelDamage > 0) barrels.damage(barrel, barrelDamage);
    return struck > 0;
  }

  /** The launcher: one shell along `dir`, from beside the eye where the barrel is. */
  function launchShell(def, damageMul) {
    const cfg = def.shell;
    spawn.copy(eye).addScaledVector(dir, SHELL_SPAWN_AHEAD).addScaledVector(right, SHELL_SPAWN_RIGHT);
    spawn.y -= SHELL_SPAWN_DROP;
    velocity.copy(dir).multiplyScalar(cfg.speed);
    velocity.y += cfg.lift;
    shellPools[def.id].launch(spawn, velocity, damageMul);
  }

  function fireShot(slot) {
    const def = slot.def;
    const player = ctx.player;
    const pickups = ctx.pickups;
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    // Basis across the line of fire for the spread cone.
    right.crossVectors(aim, WORLD_UP);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, aim);

    const spread = getSpread();
    const damageMul = pickups && pickups.damageMultiplier > 0 ? pickups.damageMultiplier : 1;
    const pellets = def.pellets;
    let hitZombie = false;
    for (let i = 0; i < pellets; i++) {
      // Uniform over the cone's disc; multi-pellet loads are spread evenly around the clock so a
      // blast never clumps on one side.
      const radius = spread * Math.sqrt(rng());
      const angle = (pellets > 1 ? (i + rng()) / pellets : rng()) * TAU;
      dir.copy(aim).addScaledVector(right, Math.cos(angle) * radius).addScaledVector(up, Math.sin(angle) * radius).normalize();
      if (def.shell) launchShell(def, damageMul);              // its hits are counted when it goes off
      else if (def.pierce > 1) { if (tracePierce(def, damageMul)) hitZombie = true; }
      else if (tracePellet(def, damageMul)) hitZombie = true;
    }

    if (!(pickups && pickups.infiniteAmmo)) slot.mag -= 1;
    slot.bloom = Math.min(slot.bloom + def.spreadBloom, Math.max(0, def.spreadMax - def.spread));
    slot.bloomHold = BLOOM_HOLD * 60 / def.rpm;
    sinceShot = 0;

    getMuzzleWorldPosition(muzzle);
    firePayload.weaponId = def.id;
    firePayload.hitZombie = hitZombie;
    events.emit('weapon:fire', firePayload);

    const ads = api.adsAmount;
    player.addViewKick(
      def.recoilPitch * (0.85 + 0.3 * rng()) * lerp(1, ADS_RECOIL, ads),
      def.recoilYaw * (rng() * 2 - 1) * lerp(1, ADS_RECOIL, ads),
    );
    view.kick(ads);
  }

  /** The trigger was pulled on an empty magazine. */
  function handleEmpty(slot, pressed) {
    pressBuffer = 0;
    if (slot.reserve > 0) { startReload(slot); return; }
    if (!pressed && dryTimer > 0) return;
    dryTimer = DRY_CLICK_INTERVAL;
    events.emit('weapon:dryfire', { weaponId: slot.id });
    // Completely dry: after the click, fall back to a gun that can still shoot.
    const fallback = findLoadedSlot();
    if (fallback >= 0) switchTo(fallback);
  }

  function updateTrigger(st, dt) {
    const held = !!st.fire;
    const pressed = held && !prevFire;
    prevFire = held;

    // The timers stop at zero while idle, but keep their (negative) remainder across the frame in
    // which they run out: the next round is scheduled from when the gun was actually ready, so
    // the rate of fire does not depend on the frame rate.
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      s.fireTimer = s.fireTimer > 0 ? s.fireTimer - dt : 0;
      s.holdTimer = s.holdTimer > 0 ? s.holdTimer - dt : 0;
    }
    if (dryTimer > 0) dryTimer -= dt;
    if (pressed) pressBuffer = PRESS_BUFFER;
    else if (pressBuffer > 0) pressBuffer -= dt;

    const slot = api.current;
    if (!isReady() || slot.reloading) return;
    // A requested reload goes ahead of the next round, as soon as the action has finished cycling.
    if (reloadQueued && slot.fireTimer <= 0) {
      reloadQueued = false;
      if (startReload(slot)) return;
    }
    const def = slot.def;
    const interval = 60 / def.rpm;
    const pickups = ctx.pickups;

    for (let shots = 0; shots < MAX_SHOTS_PER_FRAME; shots++) {
      const tapped = pressBuffer > 0;
      if (slot.fireTimer > 0 || !(held || tapped)) return;
      if (slot.mag <= 0 && !(pickups && pickups.infiniteAmmo)) { handleEmpty(slot, pressed); return; }

      // `carry` (≤ 0) is how long before the end of this frame the round became due.
      let carry;
      if (def.auto || tapped) carry = slot.fireTimer;   // a tap fires the moment the gun is ready
      else if (slot.holdTimer <= 0) carry = slot.holdTimer;
      else return;                                      // held semi-auto: wait for the slower repeat

      fireShot(slot);
      pressBuffer = 0;
      slot.fireTimer = interval + carry;
      slot.holdTimer = (def.auto ? interval : interval / SEMI_HOLD_RATE) + carry;
    }
  }

  // ---- grenades --------------------------------------------------------------------------------
  function releaseGrenade() {
    throwReleased = true;
    if (api.grenades <= 0) return;
    const player = ctx.player;
    player.getEyePosition(eye);
    player.getAimDirection(aim);
    right.crossVectors(aim, WORLD_UP);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    // From the support hand: a little ahead, left of and below the eye.
    spawn.copy(eye).addScaledVector(aim, 0.3).addScaledVector(right, -0.12);
    spawn.y -= 0.08;
    velocity.copy(aim).multiplyScalar(grenadeCfg.throwSpeed);
    velocity.y += grenadeCfg.throwUp;
    if (grenades.launch(spawn, velocity)) api.grenades -= 1;
  }

  function updateThrow(st, dt) {
    if (grenadeCooldown > 0) grenadeCooldown -= dt;
    if (st.grenadePressed && pistolOnly()) {
      deny('grenade', -1);
    } else if (st.grenadePressed) {
      // None left is answered at once, also while the arm still finishes the throw of the last one
      // (the belt shows empty from the moment it has left the hand). A press with some left that
      // comes during a throw or its cooldown is simply early, and is not answered.
      if (api.grenades <= 0 && (throwT < 0 || throwReleased)) {
        deny('grenade', -1);
      } else if (throwT < 0 && grenadeCooldown <= 0) {
        throwT = 0;
        throwReleased = false;
        grenadeCooldown = grenadeCfg.cooldown;
      }
    }
    if (throwT < 0) return;
    throwT += dt;
    if (!throwReleased && throwT >= THROW_RELEASE) releaseGrenade();
    if (throwT >= THROW_TIME) throwT = -1;
  }

  // ---- frame -----------------------------------------------------------------------------------
  function update(dt) {
    const step = dt > 0 ? dt : 0;
    grenades.update(step);
    for (let i = 0; i < shellList.length; i++) shellList[i].update(step);

    const player = ctx.player;
    if (!player || !player.alive) {
      // Dead: nothing is fired, reloaded, switched or thrown, and a tap buffered before death is
      // forgotten. Grenades already in the air (above) keep flying and can still go off until the run
      // ends; they are cleared on game:over.
      prevFire = false;
      pressBuffer = 0;
      api.scoped = false;
      // The view through a scope goes with the hand that held it: its zoom eases off as the body
      // falls, or the camera would tumble magnified with the scope picture gone.
      const tune = VIEW_TUNE[api.current.id];
      if (tune && tune.scope > 0 && api.adsAmount > 0) {
        api.adsAmount = clamp01(damp(api.adsAmount, 0, ADS_LAMBDA, step));
        if (api.adsAmount < 0.001) api.adsAmount = 0;
      }
      return;
    }
    const st = (ctx.input && ctx.input.state) || NEUTRAL_INPUT;

    if (step > 0) {
      // Down, whatever was in hand is put away for the pistol; on standing it is in the hand again.
      if (api.current !== slots[0] && pistolOnly()) {
        putAway = slots.indexOf(api.current);
        switchTo(0);
      } else if (putAway > 0 && !pistolOnly()) {
        const back = putAway;
        putAway = 0;
        switchTo(back);
      }
      if (st.switchTo !== null && st.switchTo !== undefined) selectSlot(st.switchTo);
      else if (st.switchDelta) cycle(st.switchDelta > 0 ? 1 : -1);
      advanceSwitch(step);
      advanceReload(step);

      sinceShot = Math.min(sinceShot + step, 10);
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        if (s.bloomHold > 0) s.bloomHold -= step;
        else if (s.bloom > 0) s.bloom = Math.max(0, s.bloom - s.def.spreadRecover * step);
      }

      const slot = api.current;
      if (st.reloadPressed && !slot.reloading && slot.mag < slot.def.magSize && slot.reserve > 0) reloadQueued = true;
      updateTrigger(st, step);
      updateThrow(st, step);

      const aiming = st.ads && isReady() && !api.current.reloading && !player.sprinting;
      api.adsAmount = clamp01(damp(api.adsAmount, aiming ? 1 : 0, ADS_LAMBDA, step));
      if (api.adsAmount < 0.001) api.adsAmount = 0;
      else if (api.adsAmount > 0.999) api.adsAmount = 1;
    }

    const slot = api.current;
    const showing = slots[shownIndex] === slot;
    frame.index = shownIndex;
    frame.raise = raise;
    frame.ads = api.adsAmount;
    frame.reload = showing && slot.reloading ? clamp01(1 - slot.reloadLeft / slot.def.reloadTime) : -1;
    frame.reloadFromEmpty = reloadFromEmpty;
    frame.magEmpty = slots[shownIndex].mag <= 0;
    frame.sinceShot = sinceShot;
    frame.throwT = throwT;
    frame.sprint = !!player.sprinting && !slot.reloading && !st.fire && sinceShot > 0.3 && throwT < 0;
    frame.move = clamp01(player.moveAmount || 0);
    frame.lookX = st.lookX || 0;
    frame.lookY = st.lookY || 0;
    frame.onGround = player.onGround !== false;
    frame.velY = player.vel ? player.vel.y : 0;
    view.update(step, frame);
    api.scoped = view.scoped;
  }

  function reset() {
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      s.unlocked = i === 0;
      s.mag = s.def.magSize;
      s.reserve = s.def.reserveStart;
      s.reloading = false;
      s.reloadLeft = 0;
      s.fireTimer = 0; s.holdTimer = 0; s.bloom = 0; s.bloomHold = 0;
    }
    api.current = slots[0];
    api.grenades = grenadeCfg.start;
    api.adsAmount = 0;
    shownIndex = 0;
    raise = 0;              // the run opens with the pistol being raised
    pressBuffer = 0; prevFire = false; dryTimer = 0;
    reloadQueued = false; reloadFromEmpty = false;
    sinceShot = 10;
    grenadeCooldown = 0; throwT = -1; throwReleased = true;
    putAway = 0;
    grenades.reset();
    for (let i = 0; i < shellList.length; i++) shellList[i].reset();
    view.reset(0);
    frame.index = 0; frame.raise = 0; frame.ads = 0; frame.reload = -1; frame.reloadFromEmpty = false;
    frame.magEmpty = false; frame.sinceShot = 10; frame.throwT = -1; frame.sprint = false;
    frame.move = 0; frame.lookX = 0; frame.lookY = 0; frame.onGround = true; frame.velY = 0;
    view.update(0, frame);
    api.scoped = false;
  }

  // ---- inventory -------------------------------------------------------------------------------
  function unlock(weaponId) {
    const index = config.weaponOrder.indexOf(weaponId);
    const slot = slots[index];
    if (!slot || slot.unlocked) return false;
    slot.unlocked = true;
    slot.mag = slot.def.magSize;
    slot.reserve = slot.def.reserveStart;
    events.emit('weapon:unlock', { weaponId });
    switchTo(index);
    return true;
  }

  function addAmmo(fraction) {
    let changed = false;
    if (!(fraction > 0)) return changed;
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      const max = s.def.reserveMax;
      if (!s.unlocked || !Number.isFinite(max) || s.reserve >= max) continue;
      s.reserve = Math.min(max, s.reserve + weaponAmmoShare(s.def, fraction));
      changed = true;
    }
    return changed;
  }

  function addGrenades(n) {
    const count = Math.max(0, Math.floor(n) || 0);
    const added = Math.min(count, Math.max(0, grenadeCfg.max - api.grenades));
    api.grenades += added;
    return added;
  }

  /**
   * What a checkpoint keeps of the guns: which are unlocked, each one's magazine and reserve, the
   * grenades and the gun in hand. Plain data that goes through JSON as it is: an endless reserve
   * (the pistol's) is written as null, because JSON has no Infinity.
   * @returns {{current: string, grenades: number, guns: Array<{id: string, mag: number, reserve: number|null}>}}
   */
  function snapshot() {
    const guns = [];
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.unlocked) guns.push({ id: s.id, mag: s.mag, reserve: Number.isFinite(s.reserve) ? s.reserve : null });
    }
    return { current: api.current.id, grenades: api.grenades, guns };
  }

  /**
   * Put back what snapshot() gave: everything starts as reset() leaves it (timers, the model, what
   * was in the air), then the guns, the grenades and the gun in hand are as the snapshot has them.
   * The data may come from storage, so nothing in it is trusted: a gun this game does not have is
   * passed over, a count is cut to what the gun can hold, a gun whose reserve is endless keeps it,
   * and the pistol is always there. Without a usable snapshot it is a plain reset(), and false.
   */
  function restore(s) {
    reset();
    if (!s || typeof s !== 'object' || !Array.isArray(s.guns)) return false;
    for (let i = 0; i < s.guns.length; i++) {
      const g = s.guns[i];
      const index = g && typeof g.id === 'string' ? config.weaponOrder.indexOf(g.id) : -1;
      const slot = slots[index];
      if (!slot) continue;
      const def = slot.def;
      slot.unlocked = true;
      slot.mag = clamp(Math.floor(+g.mag) || 0, 0, def.magSize);
      if (Number.isFinite(def.reserveMax)) slot.reserve = clamp(Math.floor(+g.reserve) || 0, 0, def.reserveMax);
    }
    api.grenades = clamp(Math.floor(+s.grenades) || 0, 0, grenadeCfg.max);
    const index = typeof s.current === 'string' ? config.weaponOrder.indexOf(s.current) : -1;
    if (index > 0 && slots[index].unlocked) {
      // In hand and coming up, as the pistol is when a run opens.
      api.current = slots[index];
      shownIndex = index;
      view.reset(index);
      frame.index = index;
      view.update(0, frame);
    }
    return true;
  }

  // ---- presentation ----------------------------------------------------------------------------
  function renderViewModel(renderer) {
    renderer.clearDepth();
    renderer.render(view.scene, view.camera);
  }

  /**
   * World-space point that appears exactly where the muzzle is drawn: the muzzle's position on
   * the view-model camera's image, re-projected through the main camera at the same depth.
   */
  function getMuzzleWorldPosition(out) {
    const camera = ctx.camera;
    const depth = Math.max(0.05, -view.muzzleView.z);
    out.copy(view.muzzleView).applyMatrix4(view.camera.projectionMatrix);   // → normalised device coordinates
    const tan = Math.tan(camera.fov * DEG / 2);
    out.set(out.x * tan * camera.aspect * depth, out.y * tan * depth, -depth);
    // Position and quaternion are read directly: the camera's world matrix is only refreshed at render time.
    return out.applyQuaternion(camera.quaternion).add(camera.position);
  }

  events.on('resize', ({ width, height }) => { if (height > 0) view.setAspect(width / height); });
  // Nothing steps grenades or shells once the run has ended, so one still in the air would hang there.
  const clearTheAir = () => {
    grenades.reset();
    for (let i = 0; i < shellList.length; i++) shellList[i].reset();
  };
  events.on('game:over', clearTheAir);
  events.on('campaign:end', clearTheAir);         // a campaign run ends with an event of its own

  reset();
  return api;
}
