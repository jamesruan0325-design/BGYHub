// First-person body and camera: walking, sprinting, jumping, collision with the world and the
// horde, health and stamina, and every bit of camera feel (head bob, landing dip, recoil kick,
// trauma shake, strafe lean, FOV blending, death camera).
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, resolveCircleAABB, wrapAngle } from './mathutil.js';

// ---- feel constants (balance numbers live in CONFIG.player) -----------------------------------
const PITCH_LIMIT = 1.5;           // aim pitch clamp (contract)
const VIEW_PITCH_LIMIT = 1.55;     // camera pitch incl. recoil and shake: never tips over the pole

const STOP_SPEED = 1.6;            // m/s; below this friction acts as if moving this fast (crisp stops)
const MAX_SPEED = 14;              // m/s; hard cap on horizontal speed (stacked knock-backs)
const SUBSTEP_LENGTH = 0.15;       // metres moved between collision resolutions (well under the radius)
const MAX_SUBSTEPS = 8;
const RESOLVE_PASSES = 4;          // per sub-step, so corners formed by several boxes settle
const SLIM_SIZE = 0.9;             // metres; boxes no wider than this (posts, trunks, barrels) collide as round
const SLIM_DEFLECT = 0.5;          // share of the speed a slim obstacle blocks that is turned into sliding round it
const JUMP_BUFFER = 0.12;          // seconds a jump press is remembered before touching down

export const SPRINT_MIN_FORWARD = 0.3;   // forward input needed to sprint (no sprinting sideways or backwards)
const SPRINT_MIN_SPEED = 0.5;      // × walkSpeed: slower than this is not "sprinting" (pushing a wall)
const EXHAUST_RECOVER = 0.2;       // fraction of stamina to win back after running dry

const ZOMBIE_PUSH_SHARE = 0.6;     // the player resolves 60% of an overlap, the zombie the rest
const MAX_ZOMBIE_PUSH = 0.3;       // metres per frame; less than the radius so a shove cannot cross a wall
const CONTACT_MARGIN = 0.06;       // metres of slack before a zombie counts as touching
const CONTACT_HOLD = 0.12;         // seconds the contact slow-down lingers (no flicker in a scrum)

const SHOVE_TIME = 0.3;            // seconds of reduced grip after a knock-back, so the shove carries
const SHOVE_CONTROL = 0.15;

const MOVE_SMOOTH = 12;            // 1/s, smoothing of moveAmount
const STRIDE_WALK = 1.7;           // metres per footstep
const STRIDE_SPRINT = 2.2;
const STEP_MIN_SPEED = 0.8;        // m/s; slower shuffling makes no footsteps
const BOB_Y_WALK = 0.045;          // metres the eye dips at each foot plant
const BOB_Y_SPRINT = 0.075;
const BOB_X = 0.02;                // metres of side sway per stride
const BOB_FADE = 9;                // 1/s
const BOB_REST_TIME = 0.3;         // seconds standing still before the stride restarts from neutral
const BOB_ADS_DAMP = 0.65;         // fraction of the bob removed while aiming down sights
const STRAFE_ROLL = 0.016;         // radians of lean at walk speed sideways
const STRAFE_ROLL_RATE = 9;        // 1/s
const SPRINT_FOV_RATE = 7;         // 1/s
const NARROW_MIN_HFOV = 58;        // degrees; a narrow view (phone held upright) widens until it shows this much sideways
const NARROW_MAX_FOV = 100;        // degrees; ...but the vertical field of view stops here, beyond it the edges stretch

const LAND_DIP = 0.42;             // eye velocity gained per m/s of landing speed
const LAND_DIP_STIFFNESS = 14;     // rad/s of the critically damped spring that brings the eye back

const KICK_ATTACK = 45;            // 1/s; recoil is fed in over ~50 ms instead of snapping in one frame
const KICK_RECOVER = 9;            // 1/s; the recoverable part settles back
const KICK_PERMANENT = 0.35;       // share of every kick that stays as real aim climb
const CLIMB_HOLD = 0.3;            // free cursor: seconds after the last shot before that climb is given back
const CLIMB_RECOVER = 6;           // 1/s
const CLIMB_MIN_RATE = 0.03;       // rad/s; floor of the give-back, so it finishes instead of tailing off

const TRAUMA_DECAY = 1 / 0.6;      // per second: full trauma is gone in 0.6 s
const SHAKE_SPEED = 34;            // rad/s of the base wobble
const SHAKE_PITCH = 0.06;          // radians at trauma 1
const SHAKE_YAW = 0.06;
const SHAKE_ROLL = 0.09;

const DEATH_FALL_TIME = 0.55;      // simulated seconds for the camera to hit the ground
const DEATH_ROLL_TIME = 0.7;
const DEATH_EYE_HEIGHT = 0.3;      // far enough above the ground for the rolled near plane
const DEATH_ROLL = 1.25;           // radians
const DEATH_PITCH = 0.1;
const DEATH_SIDE = 0.12;           // metres the head ends up toward the side it fell to
const TUG_RATE = 9;                // 1/s; how fast a body that is held by the legs leans to where the stick asks
const TUG_SIDE = 0.14;             // metres the head goes to the side for it
const TUG_AHEAD = 0.12;            // ... and forward or back
const TUG_ROLL = 0.05;             // radians
const TUG_DIP = 0.04;              // metres lower at the end of the lean
const DOWN_EYE_RATE = 7;           // 1/s; how fast the eye sinks when a mode puts the body down, and comes back up

const DEG2RAD = Math.PI / 180;
const DEFAULT_START = { x: 0, z: 0, yaw: 0 };
const NEUTRAL_INPUT = {
  moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, ads: false, jumpPressed: false,
};
const NO_PAYLOAD = Object.freeze({});

/** Smooth pseudo-noise in [-1, 1]; `channel` decorrelates the three shake axes. */
function wobble(t, channel) {
  const o = channel * 17.31;
  return Math.sin(t + o) * 0.62 + Math.sin(t * 2.37 + o * 1.7) * 0.38;
}

/**
 * @param {object} ctx shared game context (see main.js)
 */
export function createPlayer(ctx) {
  const cfg = ctx.config.player;
  const events = ctx.events;
  const camera = ctx.camera;
  camera.rotation.order = 'YXZ';

  const player = {
    /** Feet position. */
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    /** Aim angles; plain numbers that other systems (the test bot) may write. */
    yaw: 0,
    pitch: 0,
    radius: cfg.radius,
    health: cfg.maxHealth,
    maxHealth: cfg.maxHealth,
    stamina: cfg.stamina,
    maxStamina: cfg.stamina,
    alive: true,
    onGround: true,
    sprinting: false,
    /** 0..1 smoothed horizontal speed / walk speed. */
    moveAmount: 0,
    touchingZombie: false,
    // ---- what a game mode may set (the wave game leaves all four as they are) ----
    /** Regeneration never lifts health above this. reset() does not touch it: who sets it puts it back. */
    regenCap: cfg.regenCap,
    /**
     * null, or a function (cut, sourcePos, kind): then health never falls below 1. A blow that would
     * take it lower stops there and the function is called with the damage that was cut off, every
     * time, also for each further blow at 1 health. The player does not die and player:died is not
     * emitted; what being down means is the mode's business.
     */
    floor: null,
    /**
     * Down: alive, but on the ground. The mode sets and clears it; reset() clears it. While it is
     * set the body moves at crawlSpeed at most, does not sprint or jump, and health does not regenerate.
     */
    downed: false,
    /** Metres a second a downed body can crawl. */
    crawlSpeed: 0,
    /**
     * Metres above the ground of the eye of a downed body: the view, and where its shots start.
     * 0 (the wave game's value) leaves the eye where it is. reset() does not touch it.
     */
    downEye: 0,
    // (A mode may also set `held`: something has the body by the legs. The wave game's body has no such
    // field. While it is true the feet stay where they are: nothing moves the body along the ground, it
    // does not run or jump. All the rest of it is free: it turns, aims, fires, reloads and heals, and
    // what the stick asks for is answered by the upper body, which leans that way.)
    reset, update, damage, heal, knockback, addViewKick, addTrauma, getEyePosition, getAimDirection,
  };

  // ---- private state --------------------------------------------------------------------------
  let sinceHurt = 0;        // seconds since the last damage (regeneration delay)
  let invuln = 0;           // seconds of melee grace left
  let staminaIdle = 0;      // seconds since the last sprinting frame
  let exhausted = false;    // ran dry: no sprinting until EXHAUST_RECOVER is won back
  let wantSprint = false;
  let jumpBuffer = 0;
  let contactTimer = 0;
  let shoveTimer = 0;

  let kickPitch = 0;        // recoverable recoil currently applied to the view (radians, up +)
  let kickYaw = 0;          // (radians, right +)
  let pendKickPitch = 0;    // recoil not yet fed into the view
  let pendKickYaw = 0;
  let owedPitch = 0;        // aim climb that a free cursor gets back (radians, up +)
  let owedYaw = 0;          // (radians, right +)
  let climbHold = 0;        // seconds until the give-back starts
  let trauma = 0;
  let shakeClock = 0;

  let bobPhase = 0;         // advances by PI per footstep
  let stepIndex = 0;
  let bobWeight = 0;
  let restTime = 0;
  let dipPos = 0;           // landing dip spring (metres, negative = lower)
  let dipVel = 0;
  let strafeRoll = 0;
  let sprintBlend = 0;
  let tugX = 0;             // held by the legs: how far the upper body leans to where the stick asks, right +
  let tugY = 0;             // ... and forward +, both -1 to 1

  let deathTime = 0;
  let deathSide = 1;        // +1: the body falls to its left, -1: to its right
  let low = 0;              // 0 on its feet … 1 down on the ground (only a mode that sets `downed` moves it)

  let baseFov = cfg.fov;    // resting vertical field of view for the current aspect ratio
  let baseFovAspect = 0;    // the aspect ratio it was worked out for

  // Solid colliders close enough to matter this frame (refilled every update, never reallocated).
  const near = [];
  let nearCount = 0;
  const hitNormal = { x: 0, z: 0 };

  const hurtPayload = { amount: 0, health: 0, sourcePos: null, kind: 'melee' };
  const healPayload = { amount: 0, health: 0 };
  const stepPayload = { sprinting: false };
  const landPayload = { speed: 0 };

  // ---- public API -----------------------------------------------------------------------------

  /** Full health at the world's start point, standing still, alive. Safe at any moment. */
  function reset() {
    const start = (ctx.world && ctx.world.playerStart) || DEFAULT_START;
    player.pos.set(start.x || 0, 0, start.z || 0);
    player.vel.set(0, 0, 0);
    player.yaw = start.yaw || 0;
    player.pitch = 0;
    player.health = player.maxHealth;
    player.stamina = player.maxStamina;
    player.alive = true;
    player.onGround = true;
    player.sprinting = false;
    player.moveAmount = 0;
    player.touchingZombie = false;
    player.downed = false;

    sinceHurt = 0; invuln = 0; staminaIdle = 0; exhausted = false; wantSprint = false;
    jumpBuffer = 0; contactTimer = 0; shoveTimer = 0;
    kickPitch = 0; kickYaw = 0; pendKickPitch = 0; pendKickYaw = 0; trauma = 0; shakeClock = 0;
    owedPitch = 0; owedYaw = 0; climbHold = 0;
    bobPhase = 0; stepIndex = 0; bobWeight = 0; restTime = 0; dipPos = 0; dipVel = 0;
    strafeRoll = 0; sprintBlend = 0; tugX = 0; tugY = 0;
    deathTime = 0; deathSide = 1;
    low = 0;
    placeCamera();
  }

  /**
   * One simulation step. Looking is applied even when dt is 0 (frozen time); everything that
   * integrates over time is skipped then.
   */
  function update(dt) {
    const st = (ctx.input && ctx.input.state) || NEUTRAL_INPUT;
    sanitiseAim();
    if (player.alive) applyLook(st);
    if (dt > 0) {
      tickTimers(dt);
      if (player.alive) steer(st, dt);
      else coast(dt);
      move(dt);
      if (player.alive) {
        updateStamina(dt);
        regenerate(dt);
      } else {
        deathTime += dt;
      }
      updateFeel(dt);
    }
    placeCamera();
  }

  /**
   * @param {number} amount
   * @param {THREE.Vector3|null} sourcePos where the damage came from (may be a scratch vector)
   * @param {'melee'|'acid'|'explosion'|'slam'|'charge'|'mole'} kind
   * @returns {number} damage actually dealt
   */
  function damage(amount, sourcePos, kind) {
    if (!player.alive || !(amount > 0) || (ctx.debug && ctx.debug.god)) return 0;
    if (kind === 'melee') {
      if (invuln > 0) return 0;
      invuln = cfg.hurtInvuln;
    }
    // With a floor the blow stops at 1 health (see `floor` above); without one it takes what there is.
    const floored = typeof player.floor === 'function';
    const dealt = Math.min(amount, floored ? Math.max(0, player.health - 1) : player.health);
    player.health -= dealt;
    sinceHurt = 0;
    const died = player.health <= 0;
    if (died) {
      player.health = 0;
      player.alive = false;
      player.sprinting = false;
      player.touchingZombie = false;
      wantSprint = false;
      jumpBuffer = 0;
      deathTime = 0;
      deathSide = fallSideAwayFrom(sourcePos);
    }
    hurtPayload.amount = dealt;
    hurtPayload.health = player.health;
    hurtPayload.sourcePos = sourcePos || null;
    hurtPayload.kind = kind;
    events.emit('player:hurt', hurtPayload);
    hurtPayload.sourcePos = null;       // do not keep a caller's scratch vector alive
    if (died) events.emit('player:died', NO_PAYLOAD);
    else if (floored && amount > dealt) player.floor(amount - dealt, sourcePos || null, kind);
    return dealt;
  }

  /** @returns {number} amount actually healed */
  function heal(amount) {
    if (!player.alive || !(amount > 0)) return 0;
    const healed = Math.min(amount, player.maxHealth - player.health);
    if (!(healed > 0)) return 0;
    player.health += healed;
    healPayload.amount = healed;
    healPayload.health = player.health;
    events.emit('player:heal', healPayload);
    return healed;
  }

  /** Shove horizontally along (dirX, dirZ) at `speed` m/s; grip is reduced briefly so it carries. */
  function knockback(dirX, dirZ, speed) {
    const len = Math.hypot(dirX, dirZ);
    if (!(len > 1e-6) || !(speed > 0)) return;
    const vel = player.vel;
    vel.x += (dirX / len) * speed;
    vel.z += (dirZ / len) * speed;
    const total = Math.hypot(vel.x, vel.z);
    if (total > MAX_SPEED) {
      vel.x *= MAX_SPEED / total;
      vel.z *= MAX_SPEED / total;
    }
    shoveTimer = SHOVE_TIME;
  }

  /**
   * Weapon recoil in radians (up, right). Fed in over a few frames; part of it stays as aim climb
   * (with a free cursor only until the trigger rests, see updateFeel).
   */
  function addViewKick(pitchUp, yawRight) {
    if (Number.isFinite(pitchUp)) pendKickPitch += pitchUp;
    if (Number.isFinite(yawRight)) pendKickYaw += yawRight;
    climbHold = CLIMB_HOLD;
  }

  /** Screen-shake impulse, 0..1 (the shake itself follows trauma squared). */
  function addTrauma(amount) {
    if (amount > 0) trauma = Math.min(1, trauma + amount);
  }

  /** Eye position without head bob (stable origin for shots and distance checks). */
  function getEyePosition(out) {
    return out.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z);
  }

  /** How high the eye is above the feet now: the body's own height, or less for one that is down. */
  function eyeHeight() {
    return low > 0 ? lerp(cfg.eyeHeight, player.downEye, low) : cfg.eyeHeight;
  }

  /** Unit forward of the view: aim plus the current recoil kick, without screen shake. */
  function getAimDirection(out) {
    const pitch = clamp(player.pitch + kickPitch, -VIEW_PITCH_LIMIT, VIEW_PITCH_LIMIT);
    const yaw = player.yaw - kickYaw;
    const c = Math.cos(pitch);
    return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  }

  // ---- simulation -----------------------------------------------------------------------------

  /** yaw/pitch are writable from outside: keep them finite and inside their ranges. */
  function sanitiseAim() {
    if (!Number.isFinite(player.yaw)) player.yaw = 0;
    if (!Number.isFinite(player.pitch)) player.pitch = 0;
    player.pitch = clamp(player.pitch, -PITCH_LIMIT, PITCH_LIMIT);
  }

  function applyLook(st) {
    const lx = st.lookX;
    const ly = st.lookY;
    if (lx && Number.isFinite(lx)) player.yaw = wrapAngle(player.yaw - lx);
    if (ly && Number.isFinite(ly)) player.pitch = clamp(player.pitch - ly, -PITCH_LIMIT, PITCH_LIMIT);
  }

  function tickTimers(dt) {
    sinceHurt += dt;
    if (invuln > 0) invuln -= dt;
    if (jumpBuffer > 0) jumpBuffer -= dt;
    if (shoveTimer > 0) shoveTimer -= dt;
    if (contactTimer > 0) contactTimer -= dt;
    player.touchingZombie = player.alive && contactTimer > 0;
  }

  /** Turn the movement input into horizontal velocity, and start jumps. */
  function steer(st, dt) {
    let ix = clamp(+st.moveX || 0, -1, 1);
    let iy = clamp(+st.moveY || 0, -1, 1);
    let amount = Math.hypot(ix, iy);
    if (amount > 1) { ix /= amount; iy /= amount; amount = 1; }

    const weapons = ctx.weapons;
    const ads = weapons ? clamp01(weapons.adsAmount || 0) : 0;

    wantSprint = !!st.sprint && !st.ads && iy > SPRINT_MIN_FORWARD && !exhausted && player.stamina > 0;
    let maxSpeed = (wantSprint ? cfg.sprintSpeed : cfg.walkSpeed) * lerp(1, cfg.adsSpeedMul, ads);
    if (player.touchingZombie) maxSpeed *= cfg.contactSlow;
    if (player.downed) {
      // Down, the body crawls: at the mode's speed and no faster, whatever the keys ask for.
      wantSprint = false;
      maxSpeed = Math.min(maxSpeed, player.crawlSpeed > 0 ? player.crawlSpeed : 0);
    }
    if (player.held === true) {
      stayPut(ix, iy, dt);
      return;
    }

    // World-space wish velocity: forward is (-sin yaw, -cos yaw), right is (cos yaw, -sin yaw).
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const wishX = (cos * ix - sin * iy) * maxSpeed;
    const wishZ = (-sin * ix - cos * iy) * maxSpeed;

    const grip = shoveTimer > 0 ? SHOVE_CONTROL : 1;
    if (player.onGround) {
      if (amount > 0) approachVelocity(wishX, wishZ, cfg.accel * grip * dt);
      else applyFriction(cfg.friction * grip * dt);
    } else if (amount > 0) {
      approachVelocity(wishX, wishZ, cfg.accel * cfg.airControl * grip * dt);
    }

    if (st.jumpPressed && !player.downed) jumpBuffer = JUMP_BUFFER;
    if (jumpBuffer > 0 && player.onGround) {
      jumpBuffer = 0;
      player.vel.y = cfg.jumpSpeed;
      player.onGround = false;
      events.emit('player:jump', NO_PAYLOAD);
    }
  }

  /** Held by the legs: no step, no jump, no slide. The stick is answered by the lean (placeCamera). */
  function stayPut(ix, iy, dt) {
    wantSprint = false;
    jumpBuffer = 0;
    player.vel.x = 0;
    player.vel.z = 0;
    tugX = damp(tugX, ix, TUG_RATE, dt);
    tugY = damp(tugY, iy, TUG_RATE, dt);
  }

  /** A dead body only slides to a halt. */
  function coast(dt) {
    if (player.onGround) applyFriction(cfg.friction * (shoveTimer > 0 ? SHOVE_CONTROL : 1) * dt);
  }

  /** Move the horizontal velocity toward (tx, tz) by at most maxDelta m/s. */
  function approachVelocity(tx, tz, maxDelta) {
    const vel = player.vel;
    const dx = tx - vel.x;
    const dz = tz - vel.z;
    const d = Math.hypot(dx, dz);
    if (d <= maxDelta) {
      vel.x = tx;
      vel.z = tz;
    } else {
      vel.x += (dx / d) * maxDelta;
      vel.z += (dz / d) * maxDelta;
    }
  }

  /** Ground friction with no input: exponential, with a floor so the last metre per second dies fast. */
  function applyFriction(amount) {
    const vel = player.vel;
    const speed = Math.hypot(vel.x, vel.z);
    if (speed <= 0) return;
    const drop = Math.max(speed, STOP_SPEED) * amount;
    const k = Math.max(0, speed - drop) / speed;
    vel.x *= k;
    vel.z *= k;
  }

  /** Integrate gravity and the horizontal move, then collide with the world, the horde and the bounds. */
  function move(dt) {
    const pos = player.pos;
    const vel = player.vel;

    if (!player.onGround) {
      // Exact integration under constant gravity, so the apex does not depend on the frame rate.
      const y0 = pos.y;
      const v0 = vel.y;
      pos.y = y0 + v0 * dt - 0.5 * cfg.gravity * dt * dt;
      vel.y = v0 - cfg.gravity * dt;
      if (pos.y <= 0 && vel.y < 0) land(Math.sqrt(Math.max(0, v0 * v0 + 2 * cfg.gravity * y0)));
    }

    // Held by the legs: neither its own speed nor a crowd moves it off the spot.
    if (player.held === true && player.alive) {
      vel.x = 0;
      vel.z = 0;
      return;
    }

    const dx = vel.x * dt;
    const dz = vel.z * dt;
    const dist = Math.hypot(dx, dz);
    gatherColliders(dist + MAX_ZOMBIE_PUSH);
    const steps = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dist / SUBSTEP_LENGTH)));
    for (let i = 0; i < steps; i++) {
      pos.x += dx / steps;
      pos.z += dz / steps;
      resolveWorld();
    }

    if (player.alive && pushOutOfZombies()) resolveWorld();   // the horde never shoves the body into a wall
    clampToBounds();
  }

  function land(impactSpeed) {
    player.pos.y = 0;
    player.vel.y = 0;
    player.onGround = true;
    dipVel -= Math.min(impactSpeed, 9) * LAND_DIP;
    landPayload.speed = impactSpeed;
    events.emit('player:land', landPayload);
  }

  function gatherColliders(travel) {
    nearCount = 0;
    const list = ctx.world && ctx.world.colliders;
    if (!list) return;
    const reach = player.radius + travel + 0.05;
    const x = player.pos.x;
    const z = player.pos.z;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || !c.solid || c.active === false) continue;
      if (x < c.minX - reach || x > c.maxX + reach || z < c.minZ - reach || z > c.maxZ + reach) continue;
      near[nearCount++] = c;
    }
  }

  /**
   * Slim obstacles collide as the circle around their box, so the body rolls round a lamp post
   * instead of stopping dead on a flat face. Same contract as resolveCircleAABB.
   */
  function resolveSlim(pos, radius, box, outNormal) {
    const hx = (box.maxX - box.minX) * 0.5;
    const hz = (box.maxZ - box.minZ) * 0.5;
    const cx = box.minX + hx;
    const cz = box.minZ + hz;
    const min = radius + Math.hypot(hx, hz);
    let nx = pos.x - cx;
    let nz = pos.z - cz;
    const d2 = nx * nx + nz * nz;
    if (d2 >= min * min) return false;
    const d = Math.sqrt(d2);
    if (d > 1e-6) {
      nx /= d;
      nz /= d;
    } else {              // dead centre: leave backwards
      nx = Math.sin(player.yaw);
      nz = Math.cos(player.yaw);
    }
    pos.x = cx + nx * min;
    pos.z = cz + nz * min;
    outNormal.x = nx;
    outNormal.z = nz;
    return true;
  }

  /**
   * Push the body out of every nearby box, a few passes so corners between boxes settle, and
   * remove the velocity that points into each surface so the body slides along it. Off a slim
   * obstacle part of the blocked speed is kept and turned sideways (a glancing blow, not a stop).
   */
  function resolveWorld() {
    const pos = player.pos;
    const vel = player.vel;
    for (let pass = 0; pass < RESOLVE_PASSES; pass++) {
      let hit = false;
      for (let i = 0; i < nearCount; i++) {
        const box = near[i];
        const slim = box.maxX - box.minX <= SLIM_SIZE && box.maxZ - box.minZ <= SLIM_SIZE;
        const moved = slim
          ? resolveSlim(pos, player.radius, box, hitNormal)
          : resolveCircleAABB(pos, player.radius, box, hitNormal);
        if (!moved) continue;
        hit = true;
        const into = vel.x * hitNormal.x + vel.z * hitNormal.z;
        if (into >= 0) continue;
        vel.x -= hitNormal.x * into;
        vel.z -= hitNormal.z * into;
        if (slim) {
          // Tangent = normal turned 90 degrees; deflect to the side the body already drifts toward.
          const drift = vel.z * hitNormal.x - vel.x * hitNormal.z;
          const turn = -into * SLIM_DEFLECT * (drift < 0 ? -1 : 1);
          vel.x -= hitNormal.z * turn;
          vel.z += hitNormal.x * turn;
        }
      }
      if (!hit) return;
    }
  }

  /** Soft collision with living zombies. Returns true when the body was moved. */
  function pushOutOfZombies() {
    const zombies = ctx.zombies;
    const list = zombies && zombies.list;
    if (!list) return false;
    const pos = player.pos;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      // Rising zombies are still half underground: they do not block (the zombie side agrees).
      if (!z || !z.alive || z.state === 'rising' || pos.y >= z.pos.y + z.height) continue;
      const dx = pos.x - z.pos.x;
      const dz = pos.z - z.pos.z;
      const min = player.radius + z.radius;
      const d2 = dx * dx + dz * dz;
      const touch = min + CONTACT_MARGIN;
      if (d2 >= touch * touch) continue;
      contactTimer = CONTACT_HOLD;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const push = (min - d) * ZOMBIE_PUSH_SHARE;
      if (d > 1e-4) {
        pushX += (dx / d) * push;
        pushZ += (dz / d) * push;
      } else {
        // Exactly on top of each other: back away from where the player is facing.
        pushX += Math.sin(player.yaw) * push;
        pushZ += Math.cos(player.yaw) * push;
      }
    }
    const total = Math.hypot(pushX, pushZ);
    if (total <= 0) return false;
    const k = total > MAX_ZOMBIE_PUSH ? MAX_ZOMBIE_PUSH / total : 1;
    pos.x += pushX * k;
    pos.z += pushZ * k;
    return true;
  }

  function clampToBounds() {
    const b = ctx.world && ctx.world.bounds;
    if (!b) return;
    const pos = player.pos;
    const vel = player.vel;
    const r = player.radius;
    if (pos.x < b.minX + r) { pos.x = b.minX + r; if (vel.x < 0) vel.x = 0; }
    else if (pos.x > b.maxX - r) { pos.x = b.maxX - r; if (vel.x > 0) vel.x = 0; }
    if (pos.z < b.minZ + r) { pos.z = b.minZ + r; if (vel.z < 0) vel.z = 0; }
    else if (pos.z > b.maxZ - r) { pos.z = b.maxZ - r; if (vel.z > 0) vel.z = 0; }
  }

  function updateStamina(dt) {
    const speed = Math.hypot(player.vel.x, player.vel.z);
    player.sprinting = wantSprint && speed > cfg.walkSpeed * SPRINT_MIN_SPEED;
    if (player.sprinting) {
      staminaIdle = 0;
      player.stamina = Math.max(0, player.stamina - cfg.staminaDrain * dt);
      if (player.stamina <= 0) exhausted = true;
      return;
    }
    staminaIdle += dt;
    if (staminaIdle >= cfg.staminaRegenDelay) {
      player.stamina = Math.min(player.maxStamina, player.stamina + cfg.staminaRegen * dt);
    }
    if (exhausted && player.stamina >= player.maxStamina * EXHAUST_RECOVER) exhausted = false;
  }

  function regenerate(dt) {
    if (player.downed) return;
    if (sinceHurt < cfg.regenDelay || player.health >= player.regenCap) return;
    player.health = Math.min(player.regenCap, player.health + cfg.regenRate * dt);
  }

  /** Everything that only shapes the view: stride, bob, lean, recoil settle, shake decay, dip spring. */
  function updateFeel(dt) {
    const vel = player.vel;
    const speed = Math.hypot(vel.x, vel.z);
    const speedRatio = clamp01(speed / cfg.walkSpeed);
    player.moveAmount = damp(player.moveAmount, speedRatio, MOVE_SMOOTH, dt);
    const sprintTarget = player.sprinting ? 1 : 0;
    sprintBlend = damp(sprintBlend, sprintTarget, SPRINT_FOV_RATE, dt);
    if (Math.abs(sprintTarget - sprintBlend) < 0.002) sprintBlend = sprintTarget;   // settle exactly: no endless FOV updates

    // Stride: the bob phase advances with distance walked; a footstep lands at each low point.
    const walking = player.alive && player.onGround && speed > STEP_MIN_SPEED;
    if (walking) {
      restTime = 0;
      bobPhase += (speed * dt / lerp(STRIDE_WALK, STRIDE_SPRINT, sprintBlend)) * Math.PI;
      const index = Math.floor(bobPhase / Math.PI + 0.5);
      if (index !== stepIndex) {
        stepIndex = index;
        stepPayload.sprinting = player.sprinting;
        events.emit('player:step', stepPayload);
      }
    } else {
      restTime += dt;
      if (restTime > BOB_REST_TIME && bobWeight < 0.02) { bobPhase = 0; stepIndex = 0; }
    }
    bobWeight = damp(bobWeight, walking ? speedRatio : 0, BOB_FADE, dt);

    // Lean into strafes (right vector is (cos yaw, -sin yaw)).
    const lateral = player.alive
      ? clamp((vel.x * Math.cos(player.yaw) - vel.z * Math.sin(player.yaw)) / cfg.walkSpeed, -1.5, 1.5)
      : 0;
    strafeRoll = damp(strafeRoll, -lateral * STRAFE_ROLL, STRAFE_ROLL_RATE, dt);

    // Recoil: feed the pending kick in quickly, keep a share as real aim climb, let the rest settle.
    const feed = 1 - Math.exp(-KICK_ATTACK * dt);
    const dp = pendKickPitch * feed;
    const dy = pendKickYaw * feed;
    pendKickPitch -= dp;
    pendKickYaw -= dy;
    kickPitch += dp * (1 - KICK_PERMANENT);
    kickYaw += dy * (1 - KICK_PERMANENT);
    if (player.alive) {
      const pitch = clamp(player.pitch + dp * KICK_PERMANENT, -PITCH_LIMIT, PITCH_LIMIT);
      const drift = dy * KICK_PERMANENT;
      // With the pointer locked the hand pulls the climb back down. A free cursor cannot keep doing
      // that (it runs out of frame), so there the climb is only lent: the aim rises the same way
      // while the gun fires and settles back to where the hand left it once the trigger rests.
      if (ctx.input && ctx.input.mode === 'fallback') {
        owedPitch += pitch - player.pitch;
        owedYaw += drift;
      }
      player.pitch = pitch;
      player.yaw = wrapAngle(player.yaw - drift);
      if (climbHold > 0) climbHold -= dt;
      else if (owedPitch !== 0 || owedYaw !== 0) settleClimb(dt);
    }
    const settle = Math.exp(-KICK_RECOVER * dt);
    kickPitch *= settle;
    kickYaw *= settle;

    trauma = Math.max(0, trauma - TRAUMA_DECAY * dt);
    shakeClock += dt * SHAKE_SPEED;

    if (player.held !== true && (tugX !== 0 || tugY !== 0)) {
      tugX = damp(tugX, 0, TUG_RATE, dt);
      tugY = damp(tugY, 0, TUG_RATE, dt);
      if (Math.abs(tugX) + Math.abs(tugY) < 0.002) { tugX = 0; tugY = 0; }
    }

    // Down, the eye sinks to the ground, and it comes back up on standing. Nothing here runs for
    // a body that was never put down.
    if (player.downed || low > 0) {
      low = damp(low, player.downed && player.downEye > 0 ? 1 : 0, DOWN_EYE_RATE, dt);
      if (!player.downed && low < 0.002) low = 0;
    }

    // Landing dip: exact step of a critically damped spring (stable at any dt).
    const w = LAND_DIP_STIFFNESS;
    const decay = Math.exp(-w * dt);
    const k = (dipVel + w * dipPos) * dt;
    dipPos = (dipPos + k) * decay;
    dipVel = (dipVel - w * k) * decay;
  }

  /** Give back part of the aim climb that is owed: exponential, with a floor so it reaches zero. */
  function settleClimb(dt) {
    const owed = Math.hypot(owedPitch, owedYaw);
    const step = Math.max(owed * (1 - Math.exp(-CLIMB_RECOVER * dt)), CLIMB_MIN_RATE * dt);
    const k = step < owed ? step / owed : 1;
    player.pitch = clamp(player.pitch - owedPitch * k, -PITCH_LIMIT, PITCH_LIMIT);
    player.yaw = wrapAngle(player.yaw + owedYaw * k);
    owedPitch -= owedPitch * k;
    owedYaw -= owedYaw * k;
  }

  // ---- camera ---------------------------------------------------------------------------------

  /** Which way the body topples: away from the side the killing blow came from. */
  function fallSideAwayFrom(sourcePos) {
    if (!sourcePos) return 1;
    const dx = sourcePos.x - player.pos.x;
    const dz = sourcePos.z - player.pos.z;
    const fromRight = dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw);
    return fromRight >= 0 ? 1 : -1;
  }

  function placeCamera() {
    const pos = player.pos;
    const weapons = ctx.weapons;
    const ads = weapons ? clamp01(weapons.adsAmount || 0) : 0;
    const shake = trauma * trauma;

    let pitch = player.pitch + kickPitch + shake * SHAKE_PITCH * wobble(shakeClock, 0);
    const yaw = player.yaw - kickYaw + shake * SHAKE_YAW * wobble(shakeClock, 1);
    let roll = strafeRoll + shake * SHAKE_ROLL * wobble(shakeClock, 2);
    let eyeY = pos.y + eyeHeight();
    let side = 0;   // metres along the body's right vector
    let ahead = 0;  // metres along its forward one

    if (player.alive) {
      const bob = bobWeight * (1 - ads * BOB_ADS_DAMP);
      eyeY += dipPos + (Math.cos(2 * bobPhase) - 1) * 0.5 * lerp(BOB_Y_WALK, BOB_Y_SPRINT, sprintBlend) * bob;
      side = Math.sin(bobPhase) * BOB_X * bob;
      if (tugX !== 0 || tugY !== 0) {
        side += tugX * TUG_SIDE;
        ahead = tugY * TUG_AHEAD;
        roll -= tugX * TUG_ROLL;
        eyeY -= Math.abs(tugY) * TUG_DIP;
      }
    } else {
      // Death camera: the head drops like a falling body, thuds once, and the view rolls onto its side.
      const fall = clamp01(deathTime / DEATH_FALL_TIME);
      const sinceImpact = deathTime - DEATH_FALL_TIME;
      const thud = sinceImpact > 0 ? 0.05 * Math.exp(-7 * sinceImpact) * Math.abs(Math.sin(13 * sinceImpact)) : 0;
      const t = clamp01(deathTime / DEATH_ROLL_TIME);
      const tilt = t * t * (3 - 2 * t);
      eyeY = pos.y + lerp(eyeHeight(), DEATH_EYE_HEIGHT, fall * fall) + thud;
      pitch = lerp(pitch, DEATH_PITCH, tilt);
      roll += deathSide * DEATH_ROLL * tilt;
      side = -deathSide * DEATH_SIDE * tilt;
    }

    camera.position.set(pos.x + Math.cos(player.yaw) * side, eyeY, pos.z - Math.sin(player.yaw) * side);
    if (ahead !== 0) {
      camera.position.x -= Math.sin(player.yaw) * ahead;
      camera.position.z -= Math.cos(player.yaw) * ahead;
    }
    camera.rotation.set(clamp(pitch, -VIEW_PITCH_LIMIT, VIEW_PITCH_LIMIT), yaw, roll);

    if (camera.aspect !== baseFovAspect && camera.aspect > 0) {
      // The configured field of view is vertical, so an upright screen would show only a sliver
      // of the world side to side. Below the aspect ratio at which the horizontal view gets
      // narrower than NARROW_MIN_HFOV, the vertical one grows to hold it there.
      baseFovAspect = camera.aspect;
      const needed = 2 * Math.atan(Math.tan(NARROW_MIN_HFOV * DEG2RAD * 0.5) / camera.aspect) / DEG2RAD;
      baseFov = clamp(needed, cfg.fov, Math.max(cfg.fov, NARROW_MAX_FOV));
    }
    let fov = baseFov + cfg.sprintFovAdd * sprintBlend;
    if (ads > 0 && weapons.current && weapons.current.def && weapons.current.def.adsFov > 0) {
      // Sights zoom by the same ratio whatever the resting field of view is.
      fov = lerp(fov, weapons.current.def.adsFov * baseFov / cfg.fov, ads);
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  // ---- trauma sources -------------------------------------------------------------------------

  function distanceToEye(p) {
    return Math.hypot(p.x - player.pos.x, p.y - (player.pos.y + eyeHeight()), p.z - player.pos.z);
  }

  events.on('explosion', (e) => {
    if (!e || !e.position || !(e.radius > 0)) return;
    const k = 1 - distanceToEye(e.position) / (e.radius * 2.5);
    if (k > 0) addTrauma(0.9 * k * k);
  });
  events.on('boss:slam', (e) => {
    if (!e || !e.position || !(e.radius > 0)) return;
    const k = 1 - distanceToEye(e.position) / (e.radius * 3);
    if (k > 0) addTrauma(0.75 * k);
  });
  events.on('player:hurt', (e) => {
    // (What holds the legs bites twice a second: a view that is thrown about by it could not aim at it.)
    if (e && e.amount > 0) addTrauma(e.kind === 'mole' ? 0.12 : clamp(0.3 + e.amount * 0.015, 0.3, 0.75));
  });
  // A paused game does not step the player, yet the frame behind the menu is still drawn: a
  // screen turned over meanwhile gets its field of view here.
  events.on('resize', () => {
    if (ctx.state && ctx.state.mode === 'paused') placeCamera();
  });

  reset();
  return player;
}
