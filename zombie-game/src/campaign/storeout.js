// How chapter 2 ends in the storehouse of Willow Bend (design 6.4): the shutter is down behind the squad, and one
// sees, from where the sheet hangs, all who are left out there look this way in the white of a film that has ended;
// the white goes out, and only their eyes are left; it is black, they knock, and they stop; then somebody lights an
// oil lamp, and along the wall sit six people. They are the first living people of the journey who are not in the
// squad, and they are what the chapter was walked for.
//
// It is looked at and nothing else, as the bus that leaves is (src/campaign/busout.js): the run is over and stored
// before its first picture, main.js shows it in the place of the end screen's view, any press after `skip` seconds
// goes on to the screen, and a page that draws no frames (the measuring tools) is not kept waiting for it.
//
//   white    from behind the sheet's east edge out over the ground: who is left stands and looks at us, the last
//            picture mirrored on the cloth beside us
//   eyes     the same without the light. Whoever of the companions is a nurse says to leave the lamps off
//   black    nothing is seen. Knocks on the shutter, and then none
//   inside   the lamp is lit. The six, and before them whoever of the squad came in. They talk
//
// The six take three turns with the companions, and a companion who is not here says nothing: their half of a turn
// falls away, and so does an answer to it that means nothing without it. A run of one hears the living alone.
//
// Where a system asks for less motion the four views and the words are the same, and nothing travels, sways or flickers.
//
// Everything it needs of the place it reads from the level: the sheet, the audience's places, the room's zone, the sacks
// along its wall, the lamp that hangs there (the pin and the glow `oil`). A room without that lamp is lit by its air
// alone. It makes nothing before the run is over, and gives back the light it borrows when the run is left.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config.js';
import { createVillagers } from './villagers.js';
import { FIGURE_KIT } from './squadlook.js';

const SEAT = 0.44;             // m: how high one sits on the sacks (src/campaign/village.js has the same)
const EYE = CONFIG.player.eyeHeight;
const LAMP = { y: 2.2, before: 2.5, power: 74, reach: 17 };    // where one hears it lit: over the ground, before the seats; and how it burns
/** The air of the room: next to no light from outside, and what the lamp gives back from walls and roof, which is warm. */
const ROOM = { sky: 0xffcf96, ground: 0x7a4c28, dark: 0.02, lit: 0.62 };
const NIGHT = { eye: 0.4, sky: 0.22 };         // the ground once the film's light is gone: how far the eye is still open, and what of the night's own light is left. Who stands there is hardly seen, and their eyes are
/** Where one looks from and to in the first two views, from the middle of the sheet (x along it, z before it) and over the ground. */
const OUT = {
  from: [[9.7, 1.95, -2.6], [10.5, 1.8, -0.9]], to: [[-1.8, 3.4, 8], [1.6, 1.5, 9.5]], fov: 62,
  // (On a page taller than wide there is no room for both: first the cloth with its last picture, then the faces.)
  tall: { from: [[9.3, 1.95, -2.7], [9.9, 1.8, -0.9]], to: [[0.6, 3.7, 0.9], [2.9, 1.55, 9.5]] },
};
/** ...and in the room, from the middle of the row of the six: x along the wall, z before it. `across`: as wide as the page has to be for whoever stands before them to stay in the picture. */
const IN = { from: [[-0.5, EYE - 0.02, 7], [-0.4, EYE - 0.14, 6.3]], to: [[-0.15, 1.04, 0], [-0.05, 0.98, 0]], fov: 40, across: 2, most: 74,
  // (On a page taller than wide the nine have no room beside each other. First the row of the six from farther back, whole
  // and with what is written over it; then a step nearer and aside for whoever speaks at one of its ends or before it, and
  // for whom they speak to. Who is not named here is seen in every one of these.)
  tall: { from: [[0, EYE - 0.02, 9.1], [0, EYE - 0.08, 8.8]], to: [[0, 1.42, 0], [0, 1.38, 0]], steps: 0.9, early: 0.4,
    aside: { shitou: [2.1, -2.4], farmer: [2.1, -2.4], zhou: [-1.75, -2.4] } } };
/** Where the end screen looks from: the six stand beside its card. `tall`: from where, at what and how wide on a page taller than wide. */
const VIEW = { eye: [-0.4, 1.7, 7.2], look: [-3.35, 1.0, 0], sway: 0.22, period: 22, fov: 50, tall: { eye: [0, 1.7, 9.2], look: [0, -1.2, 0], fov: 74 } };
/** Where the companions stand and what they do there, from the same middle: the nurse kneels at the bound foot. */
const BEFORE = {
  zhou: { x: -3.2, z: 1.35, to: [-0.4, 0], pose: 'ease' },
  hui: { x: -0.98, z: 1.22, to: [-0.15, 0.82], pose: 'tend' },
  shitou: { x: 3.7, z: 2.9, to: [2.5, 0.1], pose: 'ease', steps: [3.15, 0.95], then: 'give' },
};
const PARCEL = [0, -0.02, -0.12];              // where the parcel is held, from the hand that holds it out
const RISE = 0.6;              // s in which the first view comes up out of the black: no light on this page comes or goes faster
const COMES = 1.1;             // s in which who has the parcel steps up with it
const HEM = 0.35;              // m of the cloth beyond the picture on it, to each side
const APART = 1.35;            // m between two of those who are left, and from their side of the picture to the other so that nobody stands behind another

/**
 * What is said inside, in its order. who: a companion's id, or one of the six (src/campaign/villagers.js); name: whose
 * name stands before it; needs: the companion without whom it is not said.
 */
export const STORE_LINES = [
  { key: 'told', who: 'projectionist', name: 'projectionist' },
  { key: 'told2', who: 'projectionist', name: 'projectionist' },
  { key: 'give', who: 'shitou', name: 'shitou', needs: 'shitou' },
  { key: 'got', who: 'farmer', name: 'villager' },
  { key: 'ask', who: 'zhou', name: 'zhou', needs: 'zhou' },
  { key: 'yes', who: 'projectionist', name: 'projectionist', needs: 'zhou' },
];
const DARK_LINE = { key: 'dark', who: 'hui', name: 'hui', needs: 'hui' };
const KEY = 'campaign.squad.line.c2.';
const FORE = FIGURE_KIT.on.foreL / 12;         // which bone the left hand hangs on
/** The voices of those who have no two notes of their own: how many syllables, and how high. */
const VOICES = { projectionist: { n: 5, pitch: 0.86 }, farmer: { n: 4, pitch: 0.74 } };

/** Seconds somebody needs to read a line: by its letters, those of a Chinese one and the others. */
export function readTime(text, L) {
  let han = 0;
  let latin = 0;
  for (const c of text) { if (/[\u3000-\u9fff\uff00-\uffef]/.test(c) || c === '…') han += 1; else latin += 1; }
  return Math.max(L.least, han / L.han + latin / L.latin);
}

/**
 * When everything of the scene is said: [{at, key, who, name}] and how long the scene is.
 * @param {(id: string) => boolean} here   is that companion inside
 * @param {(key: string) => string} text   the words of a line, without the name
 * @param {object} S                       CONFIG.campaign.film.store
 */
export function storeTimes(here, text, S) {
  const L = S.lines;
  const list = [];
  const said = (line, at) => list.push({ at, key: KEY + line.key, who: line.who, name: line.name });
  if (here(DARK_LINE.needs)) said(DARK_LINE, S.white + S.said);
  const lit = S.white + S.eyes + S.black;
  let at = lit + L.first;
  for (const line of STORE_LINES) {
    if (line.needs && !here(line.needs)) continue;
    said(line, at);
    at += readTime(text(KEY + line.key), L);
  }
  return { list, lit, time: Math.max(lit + S.inside, at + L.last) };
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => { const k = clamp01(t); return k * k * (3 - 2 * k); };
const mix = (a, b, k) => a + (b - a) * k;

/**
 * Where those who are left stand to be seen from the sheet, every face of them: places on the open ground before
 * whoever looks, the near ones first, none in a thing that stands there and none behind another.
 * @param {{x: number, z: number, to: number[]}} from   where one looks from, and what at
 * @param {number} n               how many places are wanted
 * @param {number[]} floor         the ground: [minX, minZ, maxX, maxZ]
 * @param {object[]} colliders     what stands on it
 * @param {number[]} edge          [x, z] of the cloth's edge: whoever looks past it from behind sees nobody on its far side
 */
export function facesAt(from, n, floor, colliders, edge) {
  const ahead = Math.atan2(from.to[0] - from.x, from.to[1] - from.z);
  const free = (x, z) => x > floor[0] + 1 && x < floor[2] - 1 && z > floor[1] + 3.8 && z < floor[3] - 1
    && !colliders.some((c) => c.solid && c.active !== false && x > c.minX - 0.45 && x < c.maxX + 0.45 && z > c.minZ - 0.45 && z < c.maxZ + 0.45);
  const list = [];
  // First nobody before anybody; if there are more of them than that has room for, a shoulder before a shoulder.
  for (const hides of [0.4, 0.2]) {
    for (let i = 0; i < 14 * 17 && list.length < n; i++) {
      // A fan of places, ring after ring, from its middle to its sides, each a little off its ring.
      const ring = Math.floor(i / 17);
      const k = i % 17;
      const a = ahead + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.095 + (ring % 2) * 0.05;
      const d = 5 + ring * 1.55 + 0.55 * Math.sin(ring * 5.3 + k * 2.4);
      const x = from.x + Math.sin(a) * d;
      const z = from.z + Math.cos(a) * d;
      const past = edge && from.z < edge[1] ? from.x + ((x - from.x) * (edge[1] - from.z)) / (z - from.z) : Infinity;
      if (!free(x, z) || past < edge[0] + 0.4) continue;
      if (list.some((p) => Math.hypot(p.x - x, p.z - z) < APART || Math.abs(p.a - a) < hides / Math.min(p.d, d))) continue;
      list.push({ x, z, a, d });
    }
  }
  return list;
}

/** Does the system of whoever looks ask for less motion? */
function calmWanted() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** A black sheet over the whole picture, as dense as asked: for the second in which nothing is seen, and for what is cut. */
function createVeil() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uDense: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    fragmentShader: 'uniform float uDense; void main() { gl_FragColor = vec4( 0.0, 0.0, 0.0, uDense ); }',
    transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false,
  });
  material.name = 'store:veil';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.name = 'store:veil';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.visible = false;
  return { mesh, set(v) { material.uniforms.uDense.value = v; mesh.visible = v > 0.002; }, dispose() { mesh.removeFromParent(); mesh.geometry.dispose(); material.dispose(); } };
}

/** A small parcel in brown paper with a string round it and a white slip on its top. */
function createParcel() {
  const box = (w, h, d, x, y, z, hex) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, z);
    const c = new THREE.Color(hex);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return g;
  };
  const parts = [box(0.3, 0.15, 0.22, 0, 0.075, 0, 0xb98a55), box(0.308, 0.158, 0.02, 0, 0.076, 0, 0xe8dcc0), box(0.02, 0.158, 0.228, -0.05, 0.076, 0, 0xe8dcc0), box(0.11, 0.004, 0.08, 0.075, 0.153, 0.04, 0xf6f1e2)];
  const geometry = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.name = 'store:parcel';
  mesh.visible = false;
  return mesh;
}

/**
 * The scene. The part `film` begins it as the run ends (src/campaign/film.js, end()); the frame hands it to main.js
 * (src/campaign/index.js, scene()), which steps it in the place of the end screen's view.
 *
 * @param {object} ctx
 * @param {object} host   the frame of the run
 * @param {() => {look: object, film: object}} place   what is seen of the film (src/campaign/filmlook.js) and what its clock said last
 * @returns {{begin, step, skip, settle, drop, forget, on, t, still, time, lines, people}}
 *   begin()            the run has ended inside: the scene is on
 *   step(dt, camera)   one step of it. False when it is over
 *   skip()             a press: it is over at the next step, unless it has only just begun (`skip` seconds). True when it is
 *   settle()           what the end screen looks at, however the scene ended or if none was shown: the room by its lamp
 *   drop()             the run is left, or begins again: the light is given back, the lamp is out, nobody sits there
 *   forget()           the chapter goes for good
 */
export function createStoreOut(ctx, host, place) {
  let S = null;                  // CONFIG.campaign.film.store
  let at = null;                 // {x, z}: the middle of the row of the six, under their hips
  let sheet = null;
  let door = null;
  let t = 0;
  let over = false;
  let still = false;
  let plan = null;               // what is said when, and how long it all is
  let next = 0;                  // the first of plan.list that has not been said
  let speaks = { who: null, until: 0 };
  let inside = [];               // the companions who came in: {id, i, x, z}
  let people = null;
  let veil = null;
  let parcel = null;             // what the rider has carried for them for three days
  let lent = null;               // the air as it was, and the lamp
  let knocked = false;
  let lit = false;
  let settled = 0;               // on the page's clock, when the end screen came; 0 before
  const seen = {};               // the film as it is shown from here: its clock's last word, and what has changed since
  const say = { up: 0, who: null };
  const shown = { x: 0, y: 0, z: 0, yaw: 0, pose: 'stand', speed: 0, aim: 0, t: 0, firing: false, lamp: 1, snap: false, work: 0 };

  const part = (name) => host.part(name);
  const words = (key) => (ctx.i18n && typeof ctx.i18n.t === 'function' ? ctx.i18n.t(key, { who: '' }) : '').replace(/^\s*[:：]\s*/, '');
  const inRoom = (id) => inside.some((m) => m.id === id);

  function begin() {
    drop();
    const chapter = host.chapter;
    const film = chapter && chapter.level.film;
    if (!film) return;
    const { level, world } = chapter;
    S = CONFIG.campaign.film.store;
    sheet = film.sheet;
    const shutter = level.doors[film.door];
    door = { x: (shutter.r[0] + shutter.r[2]) / 2, y: 1.2, z: shutter.r[3] };
    const room = level.zones.find((z) => z.id === shutter.chain.zone) || { minX: door.x - 7, maxX: door.x + 9, minZ: door.z - 12, maxZ: door.z };
    const sacks = level.solids.find((s) => s.look === 'sacks' && s.r[0] >= room.minX - 1 && s.r[2] <= room.maxX + 1 && s.r[1] >= room.minZ - 1 && s.r[3] <= room.maxZ);
    at = { x: sacks ? (sacks.r[0] + sacks.r[2]) / 2 : (room.minX + room.maxX) / 2, z: sacks ? sacks.r[3] - 0.2 : room.minZ + 0.95 };
    inside = [];
    for (let i = 1; i < host.squad.length; i++) {
      const b = host.squad[i];
      if (b.alive !== false && !b.downed && BEFORE[b.id]) inside.push({ id: b.id, i });
    }
    t = 0;
    next = 0;
    over = knocked = lit = false;
    settled = 0;
    still = calmWanted();
    plan = storeTimes(inRoom, words, S);
    speaks = { who: null, until: 0 };
    Object.assign(seen, place().film, { state: 'over', film: 'white', light: 1, door: null, kind: null, number: null, left: null, since: 0 });

    // The air and the lamp, lent: put back by drop().
    const shared = (ctx.arena && ctx.arena.world && ctx.arena.world.shared) || {};
    const oil = world.pin ? world.pin('oil') : null;
    lent = {
      world, oil, renderer: ctx.renderer || null, eye: ctx.renderer ? ctx.renderer.toneMappingExposure : 1, hemi: shared.hemi || null, moon: shared.moon || null,
      sky: shared.hemi && shared.hemi.color ? shared.hemi.color.clone() : null, ground: shared.hemi && shared.hemi.groundColor ? shared.hemi.groundColor.clone() : null,
      strong: shared.hemi ? shared.hemi.intensity : 0, moonWas: shared.moon ? shared.moon.intensity : 0,
      oilWas: oil ? { power: oil.power, reach: oil.reach, level: oil.level, lit: oil.lit } : null,
    };
    if (ctx.scene && ctx.scene.isObject3D && world.group) {
      people = createVillagers({ x: at.x, z: at.z, seat: SEAT });
      people.group.visible = false;
      veil = createVeil();
      parcel = createParcel();
      world.group.add(people.group, veil.mesh, parcel);
      // Under the end screen nobody steps the scene, and still they breathe: by the page's clock, when they are drawn.
      const first = people.group.children[0];
      for (const mesh of people.group.children) mesh.onBeforeRender = () => { if (settled && mesh === first) live(t + (performance.now() - settled) / 1000); };
    }
    // The screen that follows looks at the room: the level says from where, or it is said here.
    const views = level.endView || {};
    if (!views.store) level.endView = { ...views, store: viewOf() };
    look();
  }

  const viewOf = () => {
    const p = ([x, y, z]) => [at.x + x, y, at.z + z];
    const [wide, tall] = [p(VIEW.eye), p(VIEW.tall.eye)];
    const upright = () => !!ctx.camera && ctx.camera.aspect < 1;
    return { get eye() { return upright() ? tall : wide; }, look: p(VIEW.look), tall: p(VIEW.tall.look), sway: calmWanted() ? 0 : VIEW.sway, period: VIEW.period, get fov() { return upright() ? VIEW.tall.fov : VIEW.fov; } };
  };

  /** Everybody who is left stands on the ground, where the audience stood, and looks at whoever looks out from the sheet. */
  let posted = null;
  function look() {
    const film = host.chapter.level.film;
    const x = sheet.x + OUT.from[1][0];
    const z = sheet.z + OUT.from[1][2];
    const all = ((ctx.zombies && ctx.zombies.list) || []).filter((one) => one.alive && !one.mind);
    const spots = facesAt({ x, z, to: [sheet.x + OUT.to[1][0], sheet.z + OUT.to[1][2]] }, all.length, film.floor, host.chapter.level.colliders, [sheet.x + sheet.half + HEM, sheet.z]);
    // (Nearer ones first: whoever has no place in the picture stays where they are.)
    posted = new Map(all.slice(0, spots.length).map((one, i) => [one, { ...spots[i], stands: false }]));
  }
  function keepLooking() {
    const zombies = ctx.zombies;
    const x = sheet.x + OUT.from[1][0];
    const z = sheet.z + OUT.from[1][2];
    for (const [one, p] of posted) {
      if (!one.alive) { posted.delete(one); continue; }
      if (p.stands) continue;
      one.pos.x = p.x; one.pos.z = p.z;
      if (!zombies.hold || !zombies.hold(one, 0)) continue;
      p.stands = true;
      zombies.watch(one, x, z);
      zombies.turn(one, x, z, 0, 0.05, false);
    }
  }

  // ---- the companions -------------------------------------------------------------------------------

  function companions(time) {
    const mates = part('squad');
    const figures = mates && mates.look;
    if (!figures) return;
    for (const m of inside) {
      const i = figures.ids.indexOf(m.id);
      if (i < 0) continue;
      const B = BEFORE[m.id];
      if (!lit) { shown.pose = 'away'; figures.set(i, shown); continue; }
      // Who has the parcel steps up to them with it, and stands.
      const from = B.steps && m.gave === undefined ? 0 : B.steps ? smooth((time - m.gave) / COMES) : 0;
      const x = B.steps ? mix(B.x, B.steps[0], from) : B.x;
      const z = B.steps ? mix(B.z, B.steps[1], from) : B.z;
      const walks = B.steps && from > 0 && from < 1;
      shown.x = at.x + x; shown.y = 0; shown.z = at.z + z;
      shown.yaw = Math.atan2(-(B.to[0] - x), -(B.to[1] - z));
      shown.pose = walks && !still ? 'walk' : from >= 1 ? B.then : B.pose;
      shown.speed = walks ? 1.2 : 0;
      shown.t = time;
      shown.lamp = 0.45;
      shown.snap = m.stands !== true;
      m.stands = true;
      figures.set(i, shown);
      if (B.then !== 'give' || !parcel) continue;
      // The parcel is in their left hand, and stays level.
      const hand = figures.figures ? figures.figures[i].bones : null;
      parcel.visible = !!hand && from > 0.5;
      if (parcel.visible) {
        const F = FORE * 12;
        const down = -0.31;
        const [hx, hy, hz] = [hand[F + 1] * down + hand[F + 3], hand[F + 5] * down + hand[F + 7], hand[F + 9] * down + hand[F + 11]];
        parcel.rotation.y = shown.yaw;
        parcel.position.set(hx + Math.sin(shown.yaw) * PARCEL[2], hy + PARCEL[1], hz + Math.cos(shown.yaw) * PARCEL[2]);
      }
    }
  }
  /** Who was left outside is not seen inside. */
  function hideOthers() {
    const mates = part('squad');
    const figures = mates && mates.look;
    if (!figures) return;
    shown.pose = 'away';
    for (let i = 0; i < figures.ids.length; i++) if (!inRoom(figures.ids[i])) figures.set(i, shown);
  }

  // ---- the light -----------------------------------------------------------------------------------

  /** How far the eye is open: as the chapter has it, and the night's light with it, or (`more`) a share of what it is now. */
  function open(share, more = false) {
    const { renderer } = lent;
    if (renderer) renderer.toneMappingExposure = (more ? renderer.toneMappingExposure : lent.eye) * share;
    if (more) return;
    if (lent.hemi) lent.hemi.intensity = lent.strong;
    if (lent.moon) lent.moon.intensity = lent.moonWas;
  }

  /** The room by its lamp, `k` of its light. */
  function burn(k, time) {
    // A flame is never quite still; it is not seen to flicker.
    const f = still ? 1 : 1 + 0.025 * Math.sin(time * 5.1) + 0.015 * Math.sin(time * 8.7 + 1);
    const { world, oil, hemi, moon } = lent;
    if (oil) { oil.lit = true; oil.power = LAMP.power; oil.reach = LAMP.reach; oil.level = k * f; }
    if (world.setSignal) world.setSignal('oil', Math.round(k * 50) / 50);
    if (hemi) {
      hemi.intensity = mix(ROOM.dark, ROOM.lit, k);
      if (hemi.color && hemi.color.setHex) { hemi.color.setHex(ROOM.sky); hemi.groundColor.setHex(ROOM.ground); }
    }
    if (moon) moon.intensity = 0;
  }

  function live(time) {
    if (people) { say.up = still ? 1 : say.up; people.set(still ? 0 : time, say); }
    if (settled) { companions(time); burn(1, time); }
  }

  // ---- the views -----------------------------------------------------------------------------------

  const eye = new THREE.Vector3();
  const goal = new THREE.Vector3();
  function aim(camera, V, x, z, k, near = 0) {
    for (const [v, [a, b]] of [[eye, V.from], [goal, V.to]]) v.set(x + mix(a[0], b[0], k), mix(a[1], b[1], k), z + mix(a[2], b[2], k));
    eye.z += near;
    camera.position.copy(eye);
    camera.lookAt(goal.x, goal.y, goal.z);
  }
  /** How far a view of the room has gone aside and nearer by now, for whoever speaks: [x, z]. Where nothing travels it is there with the line. */
  const gone = [0, 0];
  function asideAt(V) {
    gone[0] = gone[1] = 0;
    if (V.aside) {
      for (const line of plan.list) {
        const to = V.aside[line.who];
        if (!to) continue;
        const k = still ? (t < line.at ? 0 : 1) : smooth((t - line.at + V.early) / V.steps);
        gone[0] = mix(gone[0], to[0], k);
        gone[1] = mix(gone[1], to[1], k);
      }
    }
    return gone;
  }
  /** The angle from top to bottom: as asked, and on a page narrower than `across` (width over height) as wide as it would be there, up to `most`. */
  function widen(camera, fov, across = 0, most = 80) {
    const narrow = Math.max(1, across / (camera.aspect || 1));
    const want = Math.min(most, (Math.atan(Math.tan((fov * Math.PI) / 360) * narrow) * 360) / Math.PI);
    if (camera.fov !== want) { camera.fov = want; camera.updateProjectionMatrix(); }
  }

  function step(dt, camera) {
    if (!S || over) return false;
    t += dt;
    const dark = S.white + S.eyes;             // when nothing is seen any more
    const sound = part('sound');
    keepLooking();
    if (t < dark) {
      const tall = camera.aspect < 1;
      aim(camera, tall ? OUT.tall : OUT, sheet.x, sheet.z, still ? (tall ? 0.57 : 0.35) : smooth(t / dark));
      widen(camera, OUT.fov, 1, 76);
      const off = clamp01((t - S.white) / S.out);
      seen.film = off > 0 ? 'dark' : 'white';
      seen.light = 1 - smooth(off);
      seen.since = off > 0 ? t - S.white : t;
      open(1);
      place().look.step(dt, seen, null, host.run.metres);
      open(mix(1, NIGHT.eye, smooth(off)), true);
      const left = mix(1, NIGHT.sky, smooth(off));
      if (lent.hemi) lent.hemi.intensity *= left;
      if (lent.moon) lent.moon.intensity *= left;
      veil.set(Math.max(1 - smooth(t / RISE), smooth((t - dark + 0.22) / 0.2)));
      companionsOut();
    } else {
      if (!lit) enterRoom();
      const into = t - plan.lit;
      if (!knocked && t >= dark + S.knocks) {
        knocked = true;
        if (sound && sound.tell) { sound.mood('hush', 0.1); sound.tell('knock', { n: 3 }, door); }
      }
      const V = camera.aspect < 1 ? IN.tall : IN;
      const [aside, near] = asideAt(V);
      aim(camera, V, at.x + aside, at.z, still ? 0.5 : smooth(into / (plan.time - plan.lit)), near);
      widen(camera, IN.fov, IN.across, IN.most);
      open(1);
      place().look.step(dt, seen, null, host.run.metres);
      if (into >= 0 && into - dt < 0 && sound && sound.tell) { sound.tell('lampOil', null, { x: at.x, y: LAMP.y, z: at.z + LAMP.before }); sound.mood('indoors', 2); }
      const k = smooth(into / S.lamp);
      burn(k, t);
      veil.set(into < 0 ? 1 : 1 - smooth(into / 0.3));       // the room is dark behind it: what comes up is the lamp
      say.up = smooth((t - upFrom) / 0.9);
      say.who = t < speaks.until ? speaks.who : null;
      live(t);
      companions(t);
    }
    talk(sound);
    if (sound && sound.during) sound.during();
    if (t >= plan.time) { over = true; quiet(); }
    return true;
  }

  let upFrom = Infinity;         // when the one who sits bent over lifts the head
  function enterRoom() {
    lit = true;
    seen.film = 'dark';
    seen.light = 0;
    seen.since = 9;
    if (people) people.group.visible = true;
    const mine = plan.list.find((l) => l.who === 'farmer');
    upFrom = mine ? mine.at - 0.7 : plan.lit + 1;
    for (const m of inside) m.stands = false;
    hideOthers();
  }
  /** Until the lamp burns nobody of the squad is seen but who was left out there. */
  function companionsOut() { companions(t); }

  function talk(sound) {
    while (next < plan.list.length && t >= plan.list[next].at) {
      const line = plan.list[next++];
      const after = plan.list[next];
      const until = after ? after.at : plan.time;
      speaks = { who: line.who, until: Math.min(until, line.at + 1.6) };
      if (line.who === 'shitou') inside.find((m) => m.id === 'shitou').gave = t - 0.3;
      ctx.events.emit('campaign:scene', { key: line.key, who: line.name, seconds: until - line.at });
      const v = VOICES[line.who];
      if (v && sound && sound.tell) sound.tell('voice', { ...v }, people ? people.place(line.who) : at);
    }
    // Black has no words in it.
    if (!cleared && t >= S.white + S.eyes) { cleared = true; if (next > 0) quiet(); }
  }
  let cleared = false;
  function quiet() { ctx.events.emit('campaign:scene', { key: null, who: null, seconds: 0 }); }

  function settle() {
    if (!S || settled) return;
    if (!lit) enterRoom();
    quiet();
    over = true;
    upFrom = -Infinity;
    say.up = 1;
    say.who = null;
    for (const m of inside) if (BEFORE[m.id].steps) m.gave = -9;
    open(1);
    place().look.step(0, seen, null, host.run.metres);
    if (veil) veil.set(0);
    settled = typeof performance === 'undefined' ? 1 : performance.now();
    live(t);
    const sound = part('sound');
    if (sound && sound.mood) sound.mood('shut', 3);
  }

  function drop() {
    if (lent) {
      const { oil, oilWas, world, hemi } = lent;
      if (oil) Object.assign(oil, oilWas);
      if (world.setSignal) world.setSignal('oil', false);
      if (hemi && lent.sky) { hemi.color.copy(lent.sky); hemi.groundColor.copy(lent.ground); }
      open(1);
      lent = null;
    }
    if (people) people.dispose();
    if (veil) veil.dispose();
    if (parcel) { parcel.removeFromParent(); parcel.geometry.dispose(); parcel.material.dispose(); }
    people = veil = parcel = null;
    posted = null;
    S = null;
    plan = null;
    inside = [];
    settled = 0;
    cleared = false;
    upFrom = Infinity;
    say.up = 0;
    over = false;
  }

  return {
    begin, step, settle, drop,
    skip() { if (S && !over && t >= S.skip) over = true; return over; },
    forget: drop,
    get on() { return !!S && !over; },
    get t() { return t; },
    get still() { return still; },
    get time() { return plan ? plan.time : 0; },
    get lines() { return plan ? plan.list : []; },
    get people() { return people; },
    get inside() { return inside.map((m) => m.id); },
  };
}
