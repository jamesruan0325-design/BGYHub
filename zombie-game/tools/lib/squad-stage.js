// The stage of the squad's tests (test/campaign-squad.test.js, test/campaign-squadguns.test.js) and of
// the tool that stages a scene of its own (tools/squad-range.mjs): a
// page without a page. The real campaign with its real chapter, the real horde and the player's
// real body (src/player.js), which a test steers by its keys as a player does.
import * as THREE from 'three';
import { CONFIG } from '../../src/config.js';
import { createEvents } from '../../src/events.js';
import { createGames } from '../../src/games.js';
import { createZombies } from '../../src/zombies.js';
import { createPlayer } from '../../src/player.js';
import { createWeapons } from '../../src/weapons.js';
import { mulberry32 } from '../../src/mathutil.js';

// The arena's kit and the drums paint textures on a canvas: in Node one that takes every call.
const paint = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => paint), set: (o, k, v) => { o[k] = v; return true; } });
if (typeof globalThis.document === 'undefined') {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, style: {}, getContext: () => paint }) };
}
const { createCampaign, PARTS } = await import('../../src/campaign/index.js');
const { COMPANIONS } = await import('../../src/campaign/squad.js');

export const STEP = 1 / 60;
const S = CONFIG.campaign.squad;
const MATERIALS = ['concrete', 'metal', 'wood', 'paint', 'matte', 'glow', 'signGlow', 'signLit', 'signFlicker'];
export const NORTH = 0;          // a yaw: looking along -Z
export const SOUTH = Math.PI;

/** Runs `scene` with numbers of the squad changed, and puts them back. */
export function withSquad(numbers, scene) {
  const was = {};
  for (const k of Object.keys(numbers)) { was[k] = S[k]; S[k] = numbers[k]; }
  try { return scene(); } finally { Object.assign(S, was); }
}
export const alone = (scene) => withSquad({ size: 1 }, scene);
/**
 * Runs `scene` in the chapter's form that ends in the waiting hall (CONFIG.campaign.yard 0): what a last shutter does
 * when the chapter ends behind it. The form the game ships goes on to the bus (test/campaign-yard.test.js).
 */
export function endsInTheHall(scene) {
  const C = CONFIG.campaign;
  const was = C.yard;
  C.yard = 0;
  try { return scene(); } finally { C.yard = was; }
}
/** Runs `scene` with nobody leading: the third companion keeps its side slot whatever the road's state. */
export function noLead(scene) {
  const who = COMPANIONS.find((w) => w.quiet);
  const quiet = who.quiet;
  delete who.quiet;
  try { return scene(); } finally { who.quiet = quiet; }
}
/** And with the third companion leading whatever the road's state: its slot is the point. */
export function leading(scene) {
  const who = COMPANIONS.find((w) => w.quiet);
  const slot = who.slot;
  who.slot = who.quiet;
  try { return scene(); } finally { who.slot = slot; }
}

/** Storage that keeps what it is given, as a page's does. */
export function storageStandIn() {
  const data = new Map();
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); }, removeItem: (k) => { data.delete(k); } };
}

/**
 * A page without a page: the campaign registered, the real horde, the player's real body with
 * its own camera and input, and every event of the page's bus collected in `heard`.
 * @param {{seed?: number, horde?: boolean, guns?: boolean, storage?: object}} [options]  horde false:
 *   nothing is created on the road; guns: the player's own guns, without which no checkpoint is
 *   written; storage: the browser's storage (storageStandIn): two stages on one are a page that
 *   was closed and opened again
 */
export function stage(options = {}) {
  globalThis.window = { localStorage: options.storage || storageStandIn() };
  const materials = {};
  for (const name of MATERIALS) materials[name] = new THREE.MeshBasicMaterial();
  const shared = { materials, lampCount: 6, moon: new THREE.DirectionalLight(), setLamp() {} };
  const arenaWorld = {
    shared, colliders: [], barrelSpots: [], bounds: { minX: -45, maxX: 45, minZ: -45, maxZ: 45 }, playerStart: { x: 0, z: 0, yaw: 0 },
    setVisible() {}, raycast: () => null,
  };
  const events = createEvents();
  const heard = [];
  const emit = events.emit;
  events.emit = (name, payload) => { heard.push({ name, e: payload }); return emit.call(events, name, payload); };
  const rand = mulberry32(options.seed || 1);
  const input = { state: {
    moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, ads: false, sprint: false, use: false, heal: false, jumpPressed: false,
    reloadPressed: false, grenadePressed: false, switchTo: null, switchDelta: 0,
  } };
  const ctx = {
    config: CONFIG, events, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300),
    quality: CONFIG.quality.low,
    state: { mode: 'playing' }, debug: { god: true },
    rng: () => rand(),
    world: arenaWorld, nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive() {}, overlaps: () => false, raycast: () => null, damage() {} },
    pickups: { damageMultiplier: 1, infiniteAmmo: false },
    explode: () => {}, input,
  };
  ctx.arena = { world: arenaWorld, nav: ctx.nav, barrels: ctx.barrels };
  const player = createPlayer(ctx);
  ctx.player = player;
  ctx.zombies = createZombies(ctx);
  const weapons = options.guns ? createWeapons(ctx) : null;
  if (weapons) ctx.weapons = weapons;
  ctx.renderer = { capabilities: { getMaxAnisotropy: () => 1 } };      // after the guns: they would warm their shaders on it
  const spawnOne = ctx.zombies.spawn;                                  // the horde's own call, for a scene that wants one creature
  if (options.horde === false) ctx.zombies.spawn = () => null;
  const ended = [];
  ctx.endRun = (result) => { ended.push(result); };
  const games = createGames(ctx);
  const campaign = games.register(createCampaign(ctx, PARTS));
  const st = input.state;
  const start = (payload = {}) => { games.enter('campaign'); ctx.zombies.reset(); player.reset(); if (weapons) weapons.reset(); campaign.enter(payload); };
  /** One step of the game as main.js makes it: the player's body, the guns, the campaign, the horde. */
  const step = (dt = STEP) => { player.update(dt); if (weapons) weapons.update(dt); campaign.step(dt); ctx.zombies.update(dt); };
  const run = (seconds, each) => { for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) { step(); if (each) each(); } };
  const keys = (moveX, moveY, sprint = false) => { st.moveX = moveX; st.moveY = moveY; st.sprint = sprint; };
  /** The keys that walk the player toward a place, looking where `look` says (default: where they go). True when there. */
  const toward = (x, z, { sprint = false, look = null, within = 0.12 } = {}) => {
    const dx = x - player.pos.x;
    const dz = z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < within) { keys(0, 0); return true; }
    player.yaw = look === null ? Math.atan2(-dx, -dz) : look;
    const sin = Math.sin(player.yaw);
    const cos = Math.cos(player.yaw);
    const k = Math.min(1, d / 0.3);
    keys(((cos * dx - sin * dz) / d) * k, ((-sin * dx - cos * dz) / d) * k, sprint);
    return false;
  };
  /** Walks the player to a place; returns the seconds it took (Infinity: not there in `max` seconds). */
  const walkTo = (x, z, { max = 20, each = null, ...how } = {}) => {
    for (let i = 0; i < max * 60; i++) {
      if (toward(x, z, how)) return i * STEP;
      step();
      if (each) each();
    }
    keys(0, 0);
    return Infinity;
  };
  /** Walks the player along the way for so many seconds. */
  const dir = { x: 0, z: 0 };
  const along = (seconds, { each = null, ...how } = {}) => {
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) {
      campaign.chapter.fields.route.sampleDir(player.pos.x, player.pos.z, dir);
      toward(player.pos.x + dir.x * 2, player.pos.z + dir.z * 2, how);
      step();
      if (each) each();
    }
    keys(0, 0);
  };
  /** Puts the player somewhere, as a tool does. */
  const put = (x, z, yaw = NORTH) => { player.pos.set(x, 0, z); player.vel.set(0, 0, 0); player.yaw = yaw; keys(0, 0); };
  const squad = () => campaign.part('squad');
  const mates = () => ctx.survivors.slice(1);
  const mate = (id) => ctx.survivors.find((b) => b.id === id);
  const of = (name) => heard.filter((h) => h.name === name).map((h) => h.e);
  /** The first shutter goes up, as the chain raises it, and the road's clock runs. */
  const open = () => { campaign.setDoor('shutterA', campaign.chapter.level.doors.shutterA.steps); step(); };
  return { ctx, events, heard, of, player, st, games, campaign, start, step, run, keys, toward, walkTo, along, put, squad, mates, mate, open, ended, spawnOne };
}
