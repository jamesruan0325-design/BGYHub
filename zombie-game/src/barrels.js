// Explosive oil drums. They stand at the barrelSpots of their world, block movement and bullets through
// one collider each, take bullet damage and blow up through ctx.explode. A blast that reaches
// another drum lights a short fuse instead of detonating it on the spot, so chains cascade
// visibly and ctx.explode is never re-entered.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { blastCoverHeight, blastSheltered, clamp, mulberry32, rayCylinderY, TAU } from './mathutil.js';

const RADIUS = 0.42;              // hit-test and collision cylinder
const HEIGHT = 1.15;
const BLAST_HEIGHT = 0.6;         // explosion origin above the ground
const RESTOCK_CLEARANCE = 2;      // a drum is not restocked while somebody stands this close
const POP_TIME = 0.35;            // a restocked drum scales in over this long
const RADIAL_SEGMENTS = 20;

// Texture layout: the lower SIDE_V of the canvas wraps the drum's side, the top-left LID_UV
// square holds the lid, and a small dark patch next to it colours the bung cap.
const TEX_SIZE = 512;
const SIDE_V = 0.625;
const LID_UV = 0.375;
const BUNG_U = 0.44;
const BUNG_V = 0.94;

const FLAME_WIDTH = 0.6;
const FLAME_HEIGHT = 0.72;

/** Painted steel drum: red body, hazard tape between the ribs, flame placards, grime. */
function makeDrumTexture(renderer) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEX_SIZE;
  const g = canvas.getContext('2d');
  const rand = mulberry32(7);
  const S = TEX_SIZE;
  const sideTop = S * (1 - SIDE_V);
  const sideH = S * SIDE_V;
  /** Canvas y of a height in metres above the ground on the drum's side. */
  const yAt = (m) => sideTop + (1 - m / HEIGHT) * sideH;
  // Pixels per metre differ along and around the drum; placards must compensate to look square.
  const pxPerMeterU = S / (TAU * RADIUS);
  const pxPerMeterV = sideH / HEIGHT;

  g.fillStyle = '#a52219';
  g.fillRect(0, 0, S, S);

  // ---- side ----
  const paint = g.createLinearGradient(0, sideTop, 0, S);
  paint.addColorStop(0, '#d63022');
  paint.addColorStop(0.55, '#c4291d');
  paint.addColorStop(1, '#9c2017');
  g.fillStyle = paint;
  g.fillRect(0, sideTop, S, sideH);

  // Hazard tape between the two ribs.
  const bandTop = yAt(0.7);
  const bandBottom = yAt(0.45);
  const bandH = bandBottom - bandTop;
  g.save();
  g.beginPath();
  g.rect(0, bandTop, S, bandH);
  g.clip();
  g.fillStyle = '#f2b91d';
  g.fillRect(0, bandTop, S, bandH);
  g.fillStyle = '#15130f';
  const stripe = S / 16;                      // 16 stripes: the pattern closes around the drum
  const slant = bandH * (pxPerMeterU / pxPerMeterV);
  for (let x = -stripe; x < S + stripe; x += stripe) {
    g.beginPath();
    g.moveTo(x, bandBottom);
    g.lineTo(x + stripe * 0.5, bandBottom);
    g.lineTo(x + stripe * 0.5 + slant, bandTop);
    g.lineTo(x + slant, bandTop);
    g.closePath();
    g.fill();
  }
  g.restore();
  g.fillStyle = 'rgba(20, 14, 10, 0.55)';
  g.fillRect(0, bandTop - 2, S, 2);
  g.fillRect(0, bandBottom, S, 2);

  // Flammable placards (yellow diamond, black flame) on opposite sides of the upper third.
  const placardH = 0.24 * pxPerMeterV;
  const placardW = 0.24 * pxPerMeterU;
  for (let k = 0; k < 2; k++) {
    const cx = S * (0.25 + 0.5 * k);
    const cy = yAt(0.95);
    g.fillStyle = '#f2b91d';
    g.strokeStyle = '#15130f';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx, cy - placardH / 2);
    g.lineTo(cx + placardW / 2, cy);
    g.lineTo(cx, cy + placardH / 2);
    g.lineTo(cx - placardW / 2, cy);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#15130f';
    g.beginPath();                            // flame: a teardrop leaning to one side
    g.moveTo(cx, cy - placardH * 0.3);
    g.bezierCurveTo(cx + placardW * 0.3, cy - placardH * 0.02, cx + placardW * 0.2, cy + placardH * 0.24, cx, cy + placardH * 0.24);
    g.bezierCurveTo(cx - placardW * 0.22, cy + placardH * 0.24, cx - placardW * 0.26, cy + placardH * 0.04, cx - placardW * 0.06, cy - placardH * 0.08);
    g.bezierCurveTo(cx - placardW * 0.02, cy - placardH * 0.14, cx - placardW * 0.02, cy - placardH * 0.22, cx, cy - placardH * 0.3);
    g.fill();
  }

  // Ribs: light catches the upper edge, shade gathers underneath.
  for (const m of [0.38, 0.77]) {
    g.fillStyle = 'rgba(255, 190, 170, 0.22)';
    g.fillRect(0, yAt(m + 0.035), S, yAt(m) - yAt(m + 0.035));
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.fillRect(0, yAt(m), S, yAt(m - 0.04) - yAt(m));
  }
  // Rolled rims with chipped paint.
  g.fillStyle = '#5c1711';
  g.fillRect(0, yAt(HEIGHT), S, yAt(HEIGHT - 0.055) - yAt(HEIGHT));
  g.fillRect(0, yAt(0.055), S, yAt(0) - yAt(0.055));

  // Streaks of rust and dirt running down, scratches, and mud splashed up from the ground.
  for (let i = 0; i < 90; i++) {
    const x = rand() * S;
    const y = sideTop + rand() * sideH * 0.8;
    const len = 20 + rand() * 90;
    g.fillStyle = rand() < 0.6 ? `rgba(40, 12, 8, ${0.06 + rand() * 0.12})` : `rgba(255, 170, 140, ${0.04 + rand() * 0.07})`;
    g.fillRect(x, y, 1 + rand() * 3, len);
  }
  g.strokeStyle = 'rgba(255, 205, 190, 0.22)';
  g.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const x = rand() * S;
    const y = sideTop + rand() * sideH;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 26, y + (rand() - 0.5) * 10);
    g.stroke();
  }
  const mud = g.createLinearGradient(0, yAt(0.3), 0, S);
  mud.addColorStop(0, 'rgba(24, 16, 12, 0)');
  mud.addColorStop(1, 'rgba(24, 16, 12, 0.4)');
  g.fillStyle = mud;
  g.fillRect(0, yAt(0.3), S, S - yAt(0.3));

  // ---- lid (top-left square) and the bung patch ----
  const lid = S * LID_UV;
  const lidPaint = g.createRadialGradient(lid / 2, lid / 2, lid * 0.05, lid / 2, lid / 2, lid * 0.5);
  lidPaint.addColorStop(0, '#b3261b');
  lidPaint.addColorStop(0.8, '#9c2018');
  lidPaint.addColorStop(0.9, '#5c1711');
  lidPaint.addColorStop(1, '#7a1c15');
  g.fillStyle = lidPaint;
  g.fillRect(0, 0, lid, lid);
  g.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  g.lineWidth = 2;
  for (const r of [0.2, 0.33]) {                // pressed rings
    g.beginPath();
    g.arc(lid / 2, lid / 2, lid * r, 0, TAU);
    g.stroke();
  }
  g.fillStyle = '#2a2523';
  g.fillRect(S * BUNG_U - 20, S * (1 - BUNG_V) - 20, 40, 40);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  return texture;
}

const painted = new WeakMap();

/**
 * That paint for one more set of drums: a texture of the set's own over the one picture of the page (the
 * renderer), which lies on the graphics card once and is never taken off it. The renderer draws all shadows with
 * one material, which still points at the paint of the last drum: a set that took its picture with it had it put on
 * the card once more with the next shadow, and then nobody was left to take it off again. (A texture of its
 * own, because making one draws random numbers: a run with a seed is the run it was.)
 */
function drumPaint(renderer) {
  const first = painted.get(renderer);
  if (first) return first.clone();
  const texture = makeDrumTexture(renderer);
  painted.set(renderer, texture);
  return texture;
}

/** Ribbed drum with a recessed lid and a bung cap, base centred on the origin. */
function makeDrumGeometry() {
  const side = new THREE.LatheGeometry([
    [0.395, 0], [0.41, 0.015], [0.41, 0.045], [0.39, 0.06],
    [0.39, 0.345], [0.42, 0.365], [0.42, 0.395], [0.39, 0.415],
    [0.39, 0.735], [0.42, 0.755], [0.42, 0.785], [0.39, 0.805],
    [0.39, 1.09], [0.41, 1.105], [0.41, HEIGHT],
  ].map(([r, y]) => new THREE.Vector2(r, y)), RADIAL_SEGMENTS);
  const sidePos = side.getAttribute('position');
  const sideUv = side.getAttribute('uv');
  for (let i = 0; i < sideUv.count; i++) sideUv.setY(i, (sidePos.getY(i) / HEIGHT) * SIDE_V);

  const lidY = HEIGHT - 0.045;
  const lid = new THREE.LatheGeometry([
    [0.41, HEIGHT], [0.375, HEIGHT], [0.365, lidY], [0, lidY],
  ].map(([r, y]) => new THREE.Vector2(r, y)), RADIAL_SEGMENTS);
  const lidPos = lid.getAttribute('position');
  const lidUv = lid.getAttribute('uv');
  for (let i = 0; i < lidUv.count; i++) {
    lidUv.setXY(i,
      (lidPos.getX(i) / 0.41 * 0.5 + 0.5) * LID_UV,
      1 - LID_UV + (lidPos.getZ(i) / 0.41 * 0.5 + 0.5) * LID_UV);
  }

  const bung = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 8);
  bung.translate(0.2, lidY + 0.015, 0.08);
  const bungUv = bung.getAttribute('uv');
  for (let i = 0; i < bungUv.count; i++) bungUv.setXY(i, BUNG_U, BUNG_V);

  const merged = mergeGeometries([side, lid, bung]);
  side.dispose();
  lid.dispose();
  bung.dispose();
  return merged;
}

/** Additive flame sprite: white-hot core, orange body, red fringe; a round belly tapering to a curling tip. */
function makeFlameTexture() {
  const W = 64;
  const H = 128;
  const BELLY = 0.24;                                          // height of the widest point
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const image = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const v = 1 - (y + 0.5) / H;                               // 0 at the base, 1 at the tip
    const t = v < BELLY ? (BELLY - v) / BELLY : (v - BELLY) / (1 - BELLY);
    const width = 0.74 * (v < BELLY ? Math.sqrt(1 - t * t) : 1 - Math.pow(t, 1.5));
    const lean = 0.2 * Math.sin(v * 5) * v;                    // the tip curls to one side
    for (let x = 0; x < W; x++) {
      const u = Math.abs(((x + 0.5) / W - 0.5) * 2 - lean);
      const edge = width > 0 ? Math.max(0, 1 - u / width) : 0;
      const heat = Math.pow(edge, 0.95) * (1 - v * 0.5);
      const o = (y * W + x) * 4;
      image.data[o] = 255 * Math.min(1, heat * 2.6);
      image.data[o + 1] = 255 * Math.min(1, Math.pow(heat, 1.6) * 1.9);
      image.data[o + 2] = 255 * Math.min(1, Math.pow(heat, 3.5) * 1.3);
      image.data[o + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * @param {object} ctx  shared context (see main.js)
 * @param {object} [world]  the world whose barrelSpots these drums stand at, whose colliders they
 *   join and whose props shelter them. Passed in, because each world of the game has drums of its
 *   own; left out, it is the world the context holds when the drums are made.
 * @param {THREE.Object3D} [parent]  what the drums and their flames hang under: the scene, unless a
 *   world keeps everything it draws under a group of its own (a level does, src/campaign/levelworld.js).
 */
export function createBarrels(ctx, world = ctx.world, parent = ctx.scene) {
  const cfg = ctx.config.barrels;
  const events = ctx.events;
  const spots = (world && world.barrelSpots) || [];
  const count = spots.length;

  // ---- visuals -----------------------------------------------------------------------------
  const drumTexture = drumPaint(ctx.renderer);
  const drums = new THREE.InstancedMesh(
    makeDrumGeometry(),
    // A little of the paint is emissive so the red and the hazard tape stay readable in shadow.
    new THREE.MeshStandardMaterial({
      map: drumTexture, roughness: 0.58, metalness: 0.15,
      emissive: 0xffffff, emissiveMap: drumTexture, emissiveIntensity: 0.2,
    }),
    Math.max(1, count),
  );
  drums.count = count;
  drums.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  drums.castShadow = true;
  drums.receiveShadow = true;
  drums.frustumCulled = false;                 // the drums are spread over the whole arena
  drums.name = 'barrels';
  parent.add(drums);

  const flameGeometry = new THREE.PlaneGeometry(1, 1);
  flameGeometry.translate(0, 0.5, 0);          // grows upwards from its base
  const flameMaterial = new THREE.MeshBasicMaterial({
    map: makeFlameTexture(), transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, fog: false, toneMapped: false,
  });

  // Shader warm-up: a throwaway flame drawn once out of sight, so the first bullet hole does
  // not cost a shader compile in the middle of a fight.
  const primer = new THREE.Mesh(flameGeometry, flameMaterial);
  primer.position.y = -20;                     // under the ground
  primer.scale.setScalar(0.01);
  primer.frustumCulled = false;
  primer.onAfterRender = () => primer.removeFromParent();
  parent.add(primer);

  // ---- records -----------------------------------------------------------------------------
  /** Every drum, standing or not: { pos, alive, health, maxHealth, ... }. */
  const list = [];
  const look = mulberry32(20231);              // fixed seed: the drums look the same every run
  for (let i = 0; i < count; i++) {
    const spot = spots[i];
    const shade = 0.86 + look() * 0.2;
    const flame = new THREE.Mesh(flameGeometry, flameMaterial);
    flame.position.set(spot.x, HEIGHT - 0.12, spot.z);
    flame.visible = false;
    parent.add(flame);
    const barrel = {
      index: i,
      pos: new THREE.Vector3(spot.x, 0, spot.z),
      alive: false,
      health: 0,
      maxHealth: cfg.health,
      armed: false,                            // a blast lit the fuse
      fuse: 0,
      owed: false,                             // could not be restocked: retry on the next wave clear
      pop: 1,                                  // 0..1 scale-in after a restock
      yaw: look() * TAU,
      size: 0.97 + look() * 0.06,
      tint: new THREE.Color(shade * (0.96 + look() * 0.08), shade, shade * (0.92 + look() * 0.1)),
      phase: look() * 100,
      flame,
      collider: {
        minX: spot.x - RADIUS, maxX: spot.x + RADIUS,
        minY: 0, maxY: HEIGHT,
        minZ: spot.z - RADIUS, maxZ: spot.z + RADIUS,
        solid: true, bullets: true, active: false, tag: 'barrel',
      },
    };
    list.push(barrel);
  }

  // ---- scratch -----------------------------------------------------------------------------
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const blastPos = new THREE.Vector3();
  const eventPos = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const hit = { barrel: null, dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3() };
  const blastOptions = { radius: 0, damage: 0, source: 'barrel', playerDamage: 0 };
  const coverFrom = { x: 0, y: 0, z: 0 };
  const coverRay = { x: 0, y: 0, z: 0 };
  const due = [];                              // drums whose fuse ran out this frame
  let time = 0;
  let resolving = false;                       // inside our own ctx.explode call
  let active = true;                           // false while another world is the one played in (setActive)

  function writeMatrix(b) {
    let s = 0;
    if (b.alive) {
      const k = b.pop;
      const c = k - 1;
      s = b.size * (k >= 1 ? 1 : 1 + 2.70158 * c * c * c + 1.70158 * c * c);   // ease-out-back
    }
    quat.setFromAxisAngle(UP, b.yaw);
    scale.set(s, s, s);
    matrix.compose(b.pos, quat, scale);
    drums.setMatrixAt(b.index, matrix);
    drums.instanceMatrix.needsUpdate = true;
  }

  /** Instance colour and flame for the drum's current state; `flicker` is 0..1 noise, `side` ±1 mirrors the flame. */
  function writeLook(b, flicker, side = 1) {
    const hurt = b.alive ? clamp(1 - b.health / b.maxHealth, 0, 1) : 0;
    const burning = b.alive && (b.armed || hurt > 0);
    // Scorched paint, plus a hot flicker once it burns (blinding while the fuse runs).
    const soot = 1 - 0.4 * hurt;
    const heat = burning ? (b.armed ? 0.55 + 0.75 * flicker : (0.08 + 0.2 * hurt) * (0.5 + flicker)) : 0;
    color.setRGB(b.tint.r * soot + heat * 1.5, b.tint.g * soot + heat * 0.55, b.tint.b * soot + heat * 0.12);
    drums.setColorAt(b.index, color);
    drums.instanceColor.needsUpdate = true;

    b.flame.visible = burning;
    if (burning) {
      const size = b.armed ? 1.8 : 0.8 + 0.6 * hurt;
      b.flame.scale.set(side * FLAME_WIDTH * size * (0.85 + 0.3 * flicker), FLAME_HEIGHT * size * (0.7 + 0.6 * flicker), 1);
    }
  }

  function stand(b, animate) {
    b.alive = true;
    b.health = b.maxHealth = cfg.health;
    b.armed = false;
    b.fuse = 0;
    b.owed = false;
    b.pop = animate ? 0 : 1;
    b.collider.active = active;
    writeMatrix(b);
    writeLook(b, 0);
  }

  function remove(b) {
    b.alive = false;
    b.armed = false;
    b.fuse = 0;
    b.collider.active = false;
    writeMatrix(b);
    writeLook(b, 0);
  }

  function arm(b) {
    if (b.armed) return;                       // the first fuse keeps running
    b.armed = true;
    b.health = 0;                              // as good as gone: any further hit sets it off at once
    b.fuse = cfg.chainDelay;
    writeLook(b, 1);
  }

  function explode(b) {
    remove(b);                                 // gone before the blast is resolved: it cannot hit itself
    blastPos.set(b.pos.x, BLAST_HEIGHT, b.pos.z);
    blastOptions.radius = cfg.radius;
    blastOptions.damage = cfg.damage;
    blastOptions.playerDamage = cfg.damage * cfg.playerDamageMul;
    if (typeof ctx.explode !== 'function') return;
    const outer = resolving;
    resolving = true;
    try {
      ctx.explode(blastPos, blastOptions);
    } finally {
      resolving = outer;
    }
  }

  // ---- public API --------------------------------------------------------------------------
  /** Stand every drum back up at full health (new run). Colliders are registered only once. */
  function reset() {
    const colliders = world && world.colliders;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (colliders && colliders.indexOf(b.collider) < 0) colliders.push(b.collider);
      stand(b, false);
    }
  }

  /** Bullet (or other direct) damage. Emits barrel:hit; the drum explodes when its health is gone. */
  function damage(barrel, amount) {
    if (!active || !barrel || !barrel.alive || !(amount > 0)) return;
    eventPos.set(barrel.pos.x, BLAST_HEIGHT, barrel.pos.z);
    events.emit('barrel:hit', { position: eventPos });
    if (!barrel.alive) return;                 // a listener reset the game
    barrel.health -= amount;
    if (barrel.health > 0) {
      writeLook(barrel, 0.5);
    } else if (resolving) {
      arm(barrel);                             // hit from inside a blast being resolved: wait for update()
    } else {
      explode(barrel);
    }
  }

  /**
   * A blast: every drum inside the radius lights its fuse and detonates `chainDelay` later
   * from update(). Nothing explodes inside this call, so explosions never nest.
   */
  function damageRadius(position, radius, amount) {
    if (!active || !position || !(radius > 0)) return;
    if (amount !== undefined && !(amount > 0)) return;
    // Cover that shelters a body from a blast shelters a drum as well. A drum's own blast is
    // exempt (NaN: no cover to be had), so drums stacked round a prop still go up as one chain.
    const coverY = !resolving && world && typeof world.raycast === 'function'
      ? blastCoverHeight(world, position.x, position.y, position.z, coverFrom, coverRay) : NaN;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (!b.alive) continue;
      // Distance to the nearest point of the drum's axis.
      const dx = b.pos.x - position.x;
      const dz = b.pos.z - position.z;
      const dy = clamp(position.y, 0, HEIGHT) - position.y;
      if (dx * dx + dy * dy + dz * dz >= radius * radius) continue;
      if (blastSheltered(world, position.x, coverY, position.z, b.pos.x, b.pos.z, RADIUS, HEIGHT * 0.5, HEIGHT, coverFrom, coverRay)) continue;
      arm(b);
    }
  }

  /** True when an upright body of `radius` centred on (x, z) would stand in a standing drum. */
  function overlaps(x, z, radius) {
    if (!active) return false;
    const min = RADIUS + radius;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (!b.alive) continue;
      const dx = b.pos.x - x;
      const dz = b.pos.z - z;
      if (dx * dx + dz * dz < min * min) return true;
    }
    return false;
  }

  /** Nearest standing drum hit by a ray (dir normalised). The result is reused by the next call. */
  function raycast(origin, dir, maxDist) {
    if (!active) return null;
    let best = maxDist;
    let found = null;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (!b.alive) continue;
      const t = rayCylinderY(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, b.pos.x, b.pos.z, RADIUS, 0, HEIGHT, best);
      if (t < 0) continue;
      best = t;
      found = b;
    }
    if (!found) return null;
    hit.barrel = found;
    hit.dist = best;
    hit.point.copy(dir).multiplyScalar(best).add(origin);
    const rx = hit.point.x - found.pos.x;
    const rz = hit.point.z - found.pos.z;
    const r2 = rx * rx + rz * rz;
    if (best <= 0) hit.normal.copy(dir).negate();                         // fired from inside
    else if (r2 < RADIUS * RADIUS * 0.98) hit.normal.set(0, hit.point.y > HEIGHT * 0.5 ? 1 : -1, 0);   // a cap
    else hit.normal.set(rx, 0, rz).multiplyScalar(1 / Math.sqrt(r2));
    return hit;
  }

  function update(dt) {
    if (!(dt > 0) || !active) return;
    time += dt;

    // Fuses run down first and detonations follow, so a drum armed by this frame's blasts
    // waits its full delay and the cascade stays readable.
    let dueCount = 0;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (!b.alive || !b.armed) continue;
      b.fuse -= dt;
      if (b.fuse <= 0) due[dueCount++] = b;
    }
    for (let i = 0; i < dueCount; i++) {
      const b = due[i];
      due[i] = null;
      if (b.alive && b.armed) explode(b);
    }

    const cam = ctx.camera && ctx.camera.position;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (!b.alive) continue;
      if (b.pop < 1) {
        b.pop = Math.min(1, b.pop + dt / POP_TIME);
        writeMatrix(b);
      }
      if (!b.armed && b.health >= b.maxHealth) continue;
      const t = time + b.phase;
      const flicker = 0.5 + 0.25 * Math.sin(t * 23) + 0.25 * Math.sin(t * 37.3 + 1.7);
      writeLook(b, flicker, Math.sin(t * 9.1) > 0 ? 1 : -1);   // the tip whips from side to side
      if (cam) b.flame.rotation.y = Math.atan2(cam.x - b.pos.x, cam.z - b.pos.z);   // upright billboard
    }
  }

  function spotIsClear(b) {
    const limit = RESTOCK_CLEARANCE * RESTOCK_CLEARANCE;
    const player = ctx.player;
    if (player && player.pos) {
      const dx = player.pos.x - b.pos.x;
      const dz = player.pos.z - b.pos.z;
      if (dx * dx + dz * dz < limit) return false;
    }
    const zombies = ctx.zombies && ctx.zombies.list;
    if (zombies) {
      for (let i = 0; i < zombies.length; i++) {
        const z = zombies[i];
        if (!z || !z.pos) continue;
        const dx = z.pos.x - b.pos.x;
        const dz = z.pos.z - b.pos.z;
        if (dx * dx + dz * dz < limit) return false;
      }
    }
    return true;
  }

  /**
   * Put this set of drums away, or bring it back: the game has one set for each world and plays
   * in one world at a time. Away, the drums are not drawn, block nothing, are met by no ray and
   * no blast, and are not restocked. Brought back, they stand as they stood; reset() stands them
   * all up again.
   */
  function setActive(on) {
    active = !!on;
    drums.visible = active;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      b.collider.active = active && b.alive;
      if (active) writeLook(b, 0);
      else b.flame.visible = false;
    }
  }

  const unhear = events.on('wave:clear', (e) => {
    if (!active) return;
    const every = cfg.respawnEveryWaves;
    const scheduled = !!e && every > 0 && e.wave % every === 0;
    for (let i = 0; i < count; i++) {
      const b = list[i];
      if (b.alive || !(scheduled || b.owed)) continue;
      if (spotIsClear(b)) stand(b, true);
      else b.owed = true;
    }
  });

  reset();

  /**
   * The set goes for good, with the chapter it stands in (src/campaign/index.js, drop()): what it
   * holds of the graphics card is given back (the paint stays, all sets share it), and it hears of no
   * wave any more. Its meshes hang under the chapter's group, which leaves the scene with the world. The arena's set stays.
   */
  function dispose() {
    unhear();
    drums.geometry.dispose();
    drums.material.dispose();
    drums.dispose();
    flameGeometry.dispose();
    flameMaterial.map.dispose();
    flameMaterial.dispose();
  }

  return { list, reset, update, raycast, damage, damageRadius, overlaps, setActive, dispose };
}
