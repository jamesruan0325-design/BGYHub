// The world of one campaign chapter: what createWorld (src/world.js) is to the arena, built from a
// compiled level (src/campaign/level.js) instead of by hand. The systems of the game play against
// it through the same interface: bounds, colliders, playerStart, crateSpots, barrelSpots,
// titleShot, raycast, update. On top of that it can be shown and hidden, its doors move by step,
// its lamps can be put out, and it can be thrown away.
//
// What is drawn is a small county town at night: the ground with its pavings and the river, every
// solid in the look of what it is, the props and lamp posts from the arena's own builders, and
// the level's dressing (src/campaign/dress.js). How it stays cheap:
//
//   sectors      The strip is cut across into the level's sectors (44 m in chapter 1), each with a
//                building kit of its own and a group that is hidden beyond the level's drawDistance.
//   bucket rule  Everything of one material is one bucket, whether it casts a shadow or not. A
//                material that holds more than CONFIG.campaign.world.bucketTriangles triangles
//                in the whole chapter becomes one mesh for each sector, so that what is far away
//                is not drawn; a material that holds less becomes one mesh for the chapter,
//                because a draw call costs more than the triangles it would save.
//   two sides    A level may name a room between two shutters that are never up together
//                (`passage`): then every mesh of the chapter is made twice, the room's sector and
//                all south of it, and the room's sector and all north of it, and one of the two is
//                drawn: the bus yard costs the street nothing, nor the street the yard.
//   one atlas    The town's signs are one more texture and one more material, made here with the
//                chapter and thrown away with it (src/campaign/signs.js). The build paints the
//                regions the first room shows; the rest is painted a few a frame after that.
//   lamps        Every glowing thing (a lamp's head, a tube, a button, a beacon) is one instance
//                of a single InstancedMesh, and the halos are one THREE.Points: two draw calls
//                for the chapter, and a single lamp is put out by its instance's colour.
//   lights       No light is created. The arena's six point lights (its `shared.setLamp`) stand on
//                the six burning lamps and tubes nearest the camera; the choice is made again a
//                few times a second and a light fades out before it moves. The number of lights
//                in the scene never changes, so no lit shader is compiled a second time. A builder
//                may pin a light (env.pin): whoever is near enough has it before any lamp, wherever
//                the camera is, and whoever made it moves, colours and dims it (`pin(id)`).
//   doors        A door is one mesh that changes with its step: a shutter's sheet rolls up under
//                its lintel, the retractable gate has a geometry for each of its steps, made
//                the first time the gate stands at that step.
//   the bus      The Route 13 bus of a level with the bus yard is two meshes of its own, because
//                its door, its lamps, its board and its engine work (src/campaign/routebus.js).
//   one group    Everything drawn hangs under `group`; setVisible shows or hides the chapter whole.
//
// Nothing here draws from Math.random by name: every random choice comes from a generator seeded
// with the level's id, so a chapter looks the same on every visit and the wave game's stream of
// random numbers never sees it. (three.js itself draws four numbers for the id of each object it
// makes; a chapter is therefore built on entering the campaign, never during a wave run.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, rayAABB } from '../mathutil.js';
import {
  createKit, barrierLine, carWreck, pickupWreck, busWreck, tankerTruck, container, lampPost, SODIUM, TINT, toTexture,
} from '../world.js';
import { townSigns, TOWN_SIGN, arenaInEnglish, putBack } from './signs.js';
import { villageSigns } from './villagesigns.js';
import { getLanguage } from '../i18n.js';
import { GROUND, RY, drawDress, drawSolid, pavingsOf } from './dress.js';
import { createRouteBus } from './routebus.js';
import { createEarth, createWater } from './land.js';
import { slope } from './countryside.js';

const WATER = { mat: 'matte', tint: 0x1d3b4a, depth: 1.3, beyond: 220 }; // the surface lies `depth` under the ground and runs on past the map's edge into the fog
const BANK = { mat: 'concrete', tint: 0x7d7a70, bottom: 0x3f4440, thick: 0.3, lip: 0.02 };
const SHUTTER = { stub: 0.3, thick: 0.06, tint: 0xd6dcdf };              // an open shutter is a stub of its sheet this high under the lintel
const GATE = { posts: 9, post: 0.05, depth: 0.34, steel: 0xb4babd, head: 0x2f5488, parked: 0.28 };   // the retractable gate: posts a leaf, their size, the look
const SPEAKER_BOX = { side: 1.2, below: 0.34, above: 0.36, back: 0.1, front: 0.7 };     // a loudspeaker as a target: metres from the pole at the horns' height
const UNSEEN_UNDER = 2.1;                 // m: a camera above it looks over the walls of a village (`unseen`)
const SIGNS_AT_START = ['shutter', 'banner', 'tools', 'cross', 'roster'];       // what a shelter shows from inside: painted with the build
const VILLAGE_FLOOR = 0.1;                                               // how much of its own colour the village's sheet gives back in the dark: most of it is ground and maize, not signs
/**
 * What the village's sheet does with the plants on it, wherever a point of it is one (the lower left of the
 * sheet: src/campaign/villagesigns.js). far: seen from afar a leaf is thinner than a point of the picture, and
 * would be cut out whole: the farther, the more of its edge is kept. A stand is also in its own shade up to the
 * height of a head, so that whoever stands before it is lighter than what is behind him. glow: the light over the
 * threshing ground stands behind them, and shines through whatever of them is above the rest (`uFilm`,
 * src/campaign/filmlook.js).
 */
const PLANTS = {
  far: `
\tif ( vMapUv.x < 0.5 && vMapUv.y > 0.25 && vMapUv.y < 0.594 ) {
\t\tvec2 step1 = fwidth( vMapUv ) * 1024.0;
\t\tdiffuseColor.a *= 1.0 + 0.32 * max( 0.0, log2( max( step1.x, step1.y ) ) );
\t\tdiffuseColor.rgb *= mix( 0.5, 1.0, smoothstep( 0.44, 0.54, vMapUv.y ) );
\t}`,
  glow: `
\tif ( vMapUv.x < 0.5 && vMapUv.y > 0.25 && vMapUv.y < 0.594 ) totalEmissiveRadiance += diffuseColor.rgb * uFilm * smoothstep( 0.42, 0.585, vMapUv.y );`,
};
const GLOW_OUT = 0x101214;                                               // the colour of a lamp's glass when it does not burn
const HALO_FOV = 0.767;                                                  // tan of half the game's 75 degrees: a point's size is given for 90
const CAR_BODIES = [0x7a2f2a, 0x2f4a6a, 0x6a6d70, 0x8a8468, 0x3c5a48, 0x1d1f22];
const CONTAINER_TINTS = [0x7a4a2c, 0x2c6e73, 0x55626a, 0x8f6a44];
const CONTAINER = { container6: 6.06, container12: 12.19, halfWidth: 1.22, height: 2.59 };
const LAMP_OUT_Y = -60;                                                  // where a light of the pool waits while no lamp needs it

/**
 * What marks a dead bus of the yard as one that goes nowhere: its destination board is black, and
 * planks are nailed over its front door. (The buses of the forecourt still show the route.)
 */
function darkBus(f) {
  f.box('paint', 0.05, 0.46, 1.76, 5.8, 2.58, 0, 0x0b0c0e);
  for (const [y, tilt] of [[0.95, 0.09], [1.5, -0.12], [2.0, 0.06]]) f.box('wood', 1.5, 0.15, 0.04, 4.5, y, 1.32, 0x8a7450, { rz: tilt });
}

/** A seed from the level's id (FNV-1a), so that each chapter has its own, fixed, stream. */
function seedOf(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** `rect` [x0, z0, x1, z1] with the rectangle `cut` taken out of it: up to four rectangles. */
function without(rect, cut) {
  const [x0, z0, x1, z1] = rect;
  const cx0 = Math.max(x0, cut[0]);
  const cz0 = Math.max(z0, cut[1]);
  const cx1 = Math.min(x1, cut[2]);
  const cz1 = Math.min(z1, cut[3]);
  if (cx0 >= cx1 || cz0 >= cz1) return [rect];
  const out = [];
  if (z0 < cz0) out.push([x0, z0, x1, cz0]);
  if (cz1 < z1) out.push([x0, cz1, x1, z1]);
  if (x0 < cx0) out.push([x0, cz0, cx0, cz1]);
  if (cx1 < x1) out.push([cx1, cz0, x1, cz1]);
  return out;
}

const trianglesOf = (geometry) => (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3;

/**
 * Builds something without moving the page's random stream. three.js names every object it makes with
 * four numbers of Math.random, and the measuring tools put one seeded stream there for a whole run:
 * a few boxes more on a wall would make another run of every seed. What a chapter has had added to
 * it since the runs it is held against is built aside: for so long Math.random is another stream.
 */
export function aside(build) {
  const page = Math.random;
  Math.random = mulberry32(1);
  try { return build(); } finally { Math.random = page; }
}

/**
 * @param {object} ctx  the shared context: scene, camera, config, and `arena.world.shared`, the
 *   arena's materials, moon and six point lights (src/world.js)
 * @param {object} level  a compiled level (compileLevel). The world moves the level's own door
 *   colliders, so one compiled level belongs to one world.
 * @param {{parent?: THREE.Object3D, now?: () => number}} [options]  parent: what the chapter's group
 *   hangs under (the scene). now: a clock in milliseconds for stats.buildMs (Date.now)
 * @returns the interface of createWorld, and:
 *   group             the THREE.Group everything of the chapter hangs under (hidden at first)
 *   setVisible(on)    show or hide the chapter. Shown, it takes the six lights and the moon's
 *                     shadow box; hidden, it leaves them as they are (the arena's setVisible(true)
 *                     puts its own back)
 *   setDoor(id, step) move a door: colliders (through level.setDoor) and its look at that step.
 *                     Returns the door. The path grid does not notice: the caller rebuilds it
 *                     (fields.js)
 *   setDoorTravel(id, t)  draw a shutter t (0 to 1) of the way from where its step has it to the
 *                     other end of its run, while its chain is pulled; colliders are not touched,
 *                     and the next setDoor draws it at its step again. Returns the door
 *   setLamp(i, on)    put out, or light again, light i of lampHeads: the level's lamps in their
 *                     order, then the tubes of its dressing. The lamp's glass, its halo and the
 *                     pool of six lights all follow. False for a lamp the level lists as dead,
 *                     or does not have
 *   setLampLevel(i, level)  how bright that light burns for the moment, 0 to 1 (a dip before
 *                     a tide): glass, halo and pooled light follow; a lamp that is out stays out
 *   setLampFlicker(i, flicker)  the same, a second number of one lamp's own (a hook is on it),
 *                     multiplied with the level: a dip and a flicker leave each other alone
 *   setSignal(id, on) light or put out a named glow that is no lamp: 'gateButton', 'beacon'
 *   pin(id)           the record of a pinned light {x, y, z, lit, level, color, reach, power, within}, to be
 *                     written to by whoever works it, or null. Dark (level 0) until somebody does
 *   bus               the Route 13 bus of a level that has it, with the calls that work it
 *                     (src/campaign/routebus.js), or null. Its two lamps stand at the end of
 *                     lampHeads, of the kind 'bus' and out until it is told to light them
 *   dispose()         take the chapter out of the scene and free its geometry, its sign atlas
 *                     and the halos' material (never the arena's materials)
 *   filmLight         THREE.Color: the light of a film, as it shines through plants and on water;
 *                     black until whoever runs the film writes it (src/campaign/filmlook.js)
 *   level, lampHeads [{x, y, z, lit, level, flicker, kind: 'lamp' | 'tube' | 'bus', color, reach, power, glow}],
 *   glows [{id, x, y, z, color, gain, halo, lit}], sectorGroups, materials (the arena's and
 *   `town`), stats {buildMs, meshes, triangles, buckets, doorTriangles, glows, halos},
 *   builderColliders {props: [[collider]], lamps: [collider]}: what the arena's builders
 *   registered, for the test that holds them against the compiled level
 */
export function createLevelWorld(ctx, level, options = {}) {
  // A chapter with a film is dressed later than it was first played: its world is built aside, whole.
  return level.film ? aside(() => buildWorld(ctx, level, options)) : buildWorld(ctx, level, options);
}

function buildWorld(ctx, level, options) {
  const now = options.now || (() => Date.now());
  const startedAt = now();
  const cfg = ctx.config.campaign.world;
  const shared = ctx.arena.world.shared;
  const camera = ctx.camera;
  const parent = options.parent || ctx.scene;
  const rand = mulberry32(seedOf(level.id));
  const B = level.bounds;

  const group = new THREE.Group();
  group.name = `level:${level.id}`;
  group.visible = false;
  parent.add(group);
  const sectorGroups = level.sectors.map((sector) => {
    const g = new THREE.Group();
    g.name = `sector:${sector.index}`;
    group.add(g);
    return g;
  });
  const kits = level.sectors.map(() => createKit(rand));

  // ---- the town's sign atlas: one more texture, one more material ----
  // A sign is lit like a wall (the lamps warm it), and besides that it always gives back a part
  // of its own colour, so that no board is ever too dark to read; a sign that is a light itself
  // (the station's name, a lit window) is the same material painted brighter than white.
  const maxAnisotropy = ctx.renderer && ctx.renderer.capabilities ? ctx.renderer.capabilities.getMaxAnisotropy() : 1;
  // Painting the whole atlas is the dearest single thing of a chapter's build, so the build
  // paints only what the room the run starts in shows with its shutter down; the rest follows
  // a few regions a frame once the chapter is shown (see update), long before a door opens.
  // The signs are painted in the page's language as it is now (src/campaign/signs.js); a start
  // of a run on a page whose language has changed since paints them again (signsFor below).
  const yardSigns = { yard: level.props.some((p) => p.use === 'routeBus') };
  const village = level.dress.some((d) => d.use === 'signs' && d.of === 'village');      // a sheet of its own instead (src/campaign/villagesigns.js)
  let signs = village ? villageSigns() : townSigns(getLanguage(), null, yardSigns);
  signs.paint(SIGNS_AT_START);
  const townTexture = toTexture(signs.canvas, { anisotropy: Math.min(cfg.signAnisotropy, maxAnisotropy) });
  const filmLight = { value: new THREE.Color(0, 0, 0) };      // the light of a film that plays in the chapter, as far as it reaches plants and water: whoever runs it writes it (filmlook.js)
  const townMaterial = new THREE.MeshLambertMaterial({ map: townTexture, alphaTest: 0.5, vertexColors: true });
  townMaterial.name = 'level:town';
  townMaterial.onBeforeCompile = (shader) => {
    const more = `#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ${(village ? VILLAGE_FLOOR : cfg.signFloor).toFixed(3)};`;
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', village ? more + PLANTS.glow : more);
    if (!village) return;
    shader.uniforms.uFilm = filmLight;
    shader.fragmentShader = `uniform vec3 uFilm;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `#include <map_fragment>${PLANTS.far}`);
  };
  if (village) townMaterial.customProgramCacheKey = () => 'village';
  // In the country the plain ground is bare earth (src/campaign/land.js), and it runs on past the map's sides into the fog.
  const land = level.dress.find((d) => d.use === 'land') || null;
  const earth = land ? createEarth(Math.min(cfg.signAnisotropy, maxAnisotropy)) : null;
  const water = land ? createWater({
    sky: shared.sky || null, film: filmLight, sheet: level.film ? level.film.sheet : null, fog: ctx.scene && ctx.scene.fog,
    lamps: level.lamps.flatMap((l, i) => (!l.dead && land.mirrors && land.mirrors.includes(l.zone) ? [{ x: l.x + l.dirX * 1.4, y: 6.6, z: l.z + l.dirZ * 1.4, head: i }] : [])),
  }) : null;
  const materials = { ...shared.materials, town: townMaterial, ...(land ? { earth: earth.material, water: water.material } : null) };

  // ---- what the builders of the dressing are handed (src/campaign/dress.js) ----
  // A glow is one instance of the chapter's glowing boxes; a light is a glow that the pool of
  // six point lights may stand on. Both lists are in the order things are built in, which is the
  // level's own order, so an index means the same thing on every visit.
  const glows = [];          // {id, x, y, z, sx, sy, sz, ry, color, gain, halo, lit}
  const heads = [];          // the lamps of the level, then its tubes: {x, y, z, lit, kind, color, reach, power, glow}
  const pins = [];           // lights that go before any lamp: {id, x, y, z, lit, level, flicker, color, reach, power, within}
  const env = {
    level,
    land,                    // the open country's ground {mat, tint, tile, ...}, or null in a town
    rand,
    pick: (list) => list[Math.floor(rand() * list.length)],
    kitOf: (sector) => kits[sector],
    kitAt: (z) => kits[level.sectorAt(z)],
    frame(x, z, face) {
      const ry = RY[face] || 0;
      const c = Math.cos(ry);
      const sn = Math.sin(ry);
      return { ...kits[level.sectorAt(z)].at(x, z, ry), world: (lx, lz) => [x + lx * c + lz * sn, z - lx * sn + lz * c] };
    },
    glow(g) {
      glows.push({ id: null, sx: 0.1, sy: 0.1, sz: 0.1, ry: 0, gain: 1, halo: false, lit: true, ...g });
      return glows.length - 1;
    },
    light(l) {
      const glow = env.glow(l);
      const at = l.at || l;                      // where the light stands, when not in its own glass (a headlamp's stands ahead of it)
      heads.push({
        x: at.x, y: at.y, z: at.z, lit: true, level: 1, flicker: 1, kind: l.kind || 'tube', color: l.color,
        reach: l.reach || cfg.tubeReach, power: l.power || cfg.tubePower, glow, ...(l.fed ? { fed: true } : null),
      });
      return heads.length - 1;
    },
    glowOf: (head) => heads[head].glow,
    /** A light of the pool that is kept for one thing, for as long as the camera is `within` so many metres of it. It has no glass of its own. */
    pin(id, l) { pins.push({ id, lit: true, level: 0, flicker: 1, within: Infinity, ...l }); },
  };

  // ---- the ground and the river ----
  // The ground is one flat quad for each sector, with the river's rectangles cut out of it: the
  // water lies lower, and two surfaces at one height would flicker far away.
  const waters = level.solids.filter((s) => s.kind === 'water');
  const color = new THREE.Color();
  function flat(kit, look, r, y) {
    const w = r[2] - r[0];
    const d = r[3] - r[1];
    const geom = new THREE.PlaneGeometry(w, d);
    geom.rotateX(-Math.PI / 2);
    geom.translate((r[0] + r[2]) / 2, y, (r[1] + r[3]) / 2);
    const pos = geom.attributes.position;
    const uv = geom.attributes.uv;
    const tile = look.tile || 1;
    const col = new Float32Array(pos.count * 3);
    color.set(look.tint);
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);     // in world metres, so that sectors join without a seam
      col[i * 3] = color.r; col[i * 3 + 1] = color.g; col[i * 3 + 2] = color.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
    let list = kit.buckets.get(look.mat);
    if (!list) { list = []; kit.buckets.set(look.mat, list); }
    list.push(geom);
  }
  // A paving (a road's tarmac, a street's flagstones, a hall's floor) is cut out of the plain
  // ground in the same way and laid in the hole.
  const pavings = pavingsOf(level);
  const plain = land || GROUND;
  const past = land ? land.beyond : 0;
  /** A water's rectangle as it is cut out of the ground: in the country as far as the water itself runs. */
  const cut = (w) => (land ? [w.r[0] <= B.minX ? w.r[0] - WATER.beyond : w.r[0], w.r[1], w.r[2] >= B.maxX ? w.r[2] + WATER.beyond : w.r[2], w.r[3]] : w.r);
  for (const sector of level.sectors) {
    let rects = [[B.minX - past, sector.minZ, B.maxX + past, sector.maxZ]];
    for (const w of waters) rects = rects.flatMap((r) => without(r, cut(w)));
    for (const p of pavings) rects = rects.flatMap((r) => without(r, p.r));
    for (const r of rects) flat(kits[sector.index], plain, r, 0);
  }
  pavings.forEach((p, i) => {
    let rects = [p.r];
    for (const w of waters) rects = rects.flatMap((r) => without(r, w.r));
    for (const q of pavings.slice(0, i)) rects = rects.flatMap((r) => without(r, q.r));      // an earlier paving lies on top
    if (p.mat === null) return;                                   // only cut out: a builder lays something there
    const look = { mat: p.mat || 'concrete', tint: p.tint, tile: p.tile || GROUND.tile };
    for (const r of rects) {
      for (const sector of level.sectors) {                       // each sector lays its own part
        const z0 = Math.max(r[1], sector.minZ);
        const z1 = Math.min(r[3], sector.maxZ);
        if (z1 > z0) flat(kits[sector.index], look, [r[0], z0, r[2], z1], 0);
      }
    }
  });
  /** Water in the country: a bank of earth that slopes down to it, or one of concrete (`look` 'lined'); the surface is the water's own material. */
  function layWater(kit, w, x0, x1, west, east) {
    const down = land.water;
    const lean = w.look === 'lined' ? 0.25 : 0.55;
    const [, z0, , z1] = w.r;
    flat(kit, { mat: 'water', tint: 0xffffff }, [x0, z0, x1, z1], -down);
    const bank = w.look === 'lined' ? { mat: BANK.mat, tint: BANK.tint, tile: 2.4 } : { mat: land.mat, tint: 0x8e8474, tile: land.tile };
    const [xa, xb] = [west ? x0 : x0 + lean, east ? x1 : x1 - lean];
    const foot = -down - 0.05;
    slope(kit, bank, [[x1, 0, z1], [x0, 0, z1], [xa, foot, z1 - lean], [xb, foot, z1 - lean]]);
    slope(kit, bank, [[x0, 0, z0], [x1, 0, z0], [xb, foot, z0 + lean], [xa, foot, z0 + lean]]);
    if (!west) slope(kit, bank, [[x0, 0, z1], [x0, 0, z0], [xa, foot, z0 + lean], [xa, foot, z1 - lean]]);
    if (!east) slope(kit, bank, [[x1, 0, z0], [x1, 0, z1], [xb, foot, z1 - lean], [xb, foot, z0 + lean]]);
  }
  for (const w of waters) {
    // Where the water reaches the edge of the map it runs on into the fog: a river has no end in sight.
    const west = w.r[0] <= B.minX;
    const east = w.r[2] >= B.maxX;
    const x0 = west ? w.r[0] - WATER.beyond : w.r[0];
    const x1 = east ? w.r[2] + WATER.beyond : w.r[2];
    const kit = kits[w.sector];
    if (land) { layWater(kit, w, x0, x1, west, east); continue; }
    flat(kit, WATER, [x0, w.r[1], x1, w.r[3]], -WATER.depth);
    // The banks, and the sides of whatever crosses the river (a bridge deck is ground between two
    // waters): faces from the ground down to the water, or the ground would hang over nothing.
    // They stand inside the water's rectangle and end a finger under the ground, so that no two
    // surfaces share a plane.
    const h = WATER.depth - BANK.lip;
    const t = BANK.thick;
    const stone = { bottom: BANK.bottom, uv: 1.6 };
    kit.box(BANK.mat, x1 - x0, h, t, (x0 + x1) / 2, -WATER.depth, w.r[3] - t / 2, BANK.tint, stone);
    kit.box(BANK.mat, x1 - x0, h, t, (x0 + x1) / 2, -WATER.depth, w.r[1] + t / 2, BANK.tint, stone);
    if (!west) kit.box(BANK.mat, t, h, w.r[3] - w.r[1], x0 + t / 2, -WATER.depth, (w.r[1] + w.r[3]) / 2, BANK.tint, stone);
    if (!east) kit.box(BANK.mat, t, h, w.r[3] - w.r[1], x1 - t / 2, -WATER.depth, (w.r[1] + w.r[3]) / 2, BANK.tint, stone);
  }

  // ---- solids: each in the look of what it is ----
  for (const s of level.solids) drawSolid(env, s);

  // ---- props and lamp posts, from the arena's builders ----
  // A builder registers its collider with the kit it builds on. The level has compiled the same
  // colliders from the data already (the lint needs them without three.js), so the kits' lists
  // are not added to the world's; they are kept for the test that compares the two.
  const builderColliders = { props: [], lamps: [] };
  let busProp = null;                            // the Route 13 bus: made after the dressing, on its own
  for (const p of level.props) {
    const kit = kits[p.sector];
    const from = kit.colliders.length;
    if (p.use === 'carWreck') {
      carWreck(kit, p.x, p.z, p.angle, CAR_BODIES[Math.floor(rand() * CAR_BODIES.length)], p.kind || 'sedan', rand);
    } else if (p.use === 'pickupWreck') {
      pickupWreck(kit, p.x, p.z, p.angle, CAR_BODIES[Math.floor(rand() * CAR_BODIES.length)]);
    } else if (p.use === 'busWreck') {
      busWreck(kit, p.x, p.z, p.angle);
      if (p.dark) darkBus(kit.at(p.x, p.z, p.angle));
    } else if (p.use === 'routeBus') {
      kit.at(p.x, p.z, p.angle).collide(-5.75, 5.75, -1.275, 1.275, 3.05, { tag: 'bus' });
      busProp = p;
    } else if (p.use === 'tankerTruck') {
      tankerTruck(kit, p.x, p.z, p.angle);
    } else if (p.use === 'barrierLine') {
      barrierLine(kit, p.x, p.z, p.axis, p.count || 2, rand);
    } else if (CONTAINER[p.use]) {
      const len = CONTAINER[p.use];
      container(kit, p.x, p.z, p.angle, len, CONTAINER_TINTS[Math.floor(rand() * CONTAINER_TINTS.length)], 0, true);
      kit.at(p.x, p.z, p.angle).collide(-len / 2, len / 2, -CONTAINER.halfWidth, CONTAINER.halfWidth, CONTAINER.height, { tag: 'container' });
    } else {
      throw new Error(`level ${level.id}: no builder for the prop "${p.use}"`);
    }
    builderColliders.props.push(kit.colliders.slice(from));
  }
  // The arena's lamp post brings a glowing box of its own under its head. In a chapter that box
  // is an instance of the one glowing mesh instead, so that a single lamp can be put out: the
  // builder's box is taken out of the kit again and an instance stands where it was.
  for (const lamp of level.lamps) {
    const kit = kits[lamp.sector];
    const before = (kit.buckets.get('glow') || []).length;
    const head = lampPost(kit, lamp.x, lamp.z, lamp.dirX, lamp.dirZ, lamp.dead);
    builderColliders.lamps.push(kit.colliders[kit.colliders.length - 1]);
    const made = kit.buckets.get('glow') || [];
    while (made.length > before) made.pop().dispose();
    const glow = lamp.dead ? -1 : env.glow({
      x: head.x, y: head.y + 0.08, z: head.z, sx: 0.56, sy: 0.04, sz: 0.24, ry: Math.atan2(-lamp.dirZ, lamp.dirX),
      color: SODIUM, gain: 5, halo: true,
    });
    heads.push({ x: head.x, y: head.y, z: head.z, lit: !lamp.dead, level: 1, flicker: 1, kind: 'lamp', color: SODIUM, reach: cfg.lampReach, power: cfg.lampPower, glow });
  }
  const lampHeads = heads;

  // ---- the dressing: everything of the level that has no collider ----
  for (const d of level.dress) drawDress(env, d);
  // The fuse boxes last, and aside: what is drawn before them stands as it did, piece for piece, and
  // so does the page's random stream (see aside() below).
  aside(() => { for (const f of level.fuses) drawDress(env, { use: 'fuseBox', ...f }); });

  // ---- the Route 13 bus: two meshes of its own, and its lamps after all the others ----
  let bus = null;
  if (busProp) {
    bus = createRouteBus({
      prop: busProp, material: materials.paint, parent: sectorGroups[busProp.sector], env, lang: getLanguage(),
      lamps: {
        head: (i, on) => setLamp(i, on), glow: (i, on) => { glows[i].lit = !!on; paintGlow(i); },
        move: (i, x, y, z, ry) => moveGlow(i, x, y, z, ry), moveHead: (i, x, y, z) => { heads[i].x = x; heads[i].y = y; heads[i].z = z; },
      },
      anisotropy: Math.min(cfg.signAnisotropy, maxAnisotropy),
    });
    for (const i of Object.values(bus.heads)) { heads[i].lit = false; glows[heads[i].glow].lit = false; }
  }

  // ---- the bucket rule: one mesh for each sector, or one for the chapter ----
  // A kit files what casts a shadow apart from what does not. Here the two are one bucket (a
  // mesh of the chapter casts if any part of it does): half as many draw calls, and on the
  // presets that draw shadows the moon simply sees a little more.
  const stats = { buildMs: 0, meshes: 0, triangles: 0, buckets: [], doorTriangles: 0, glows: 0, halos: 0 };
  // The arena's sign atlas has two materials, one for a sign that glows and one for a sign that
  // is paint. A chapter draws both with the first: a painted sign joins the glowing ones with
  // its colour turned down (cfg.paintedSign), which also keeps it readable where no lamp stands.
  const dim = (geometry) => {
    const c = geometry.attributes.color;
    for (let i = 0; i < c.array.length; i++) c.array[i] *= cfg.paintedSign;
    return geometry;
  };
  const bucketsOf = (kit) => {
    const byMaterial = new Map();
    for (const [key, list] of kit.buckets) {
      if (!list.length) continue;
      const from = key.split('|')[0];
      const name = from === 'signLit' ? 'signGlow' : from;
      if (!byMaterial.has(name)) byMaterial.set(name, []);
      byMaterial.get(name).push(...(from === 'signLit' ? list.map(dim) : list));
    }
    return byMaterial;
  };
  const sorted = kits.map(bucketsOf);
  const totals = new Map();
  for (const byMaterial of sorted) {
    for (const [key, list] of byMaterial) {
      let n = 0;
      for (const g of list) n += trianglesOf(g);
      totals.set(key, (totals.get(key) || 0) + n);
    }
  }
  const sideGroups = level.passage ? ['south', 'north'].map((side) => {
    const g = new THREE.Group();
    g.name = `side:${side}`;
    group.add(g);
    return g;
  }) : null;
  // What walls hide from everybody who stands in one part of the level is left out while the camera is there (`unseen` of the level's `land`):
  // each mesh begins with what is not seen from beyond `north`, and ends with what is not seen from before `south`.
  const unseen = land && land.unseen;
  const parts = [];                 // {mesh, from, to, all}: its triangles' corners: the first that is seen from beyond, the last that is seen from before
  const box = new THREE.Box3();
  const inside = (g, rects) => {
    g.computeBoundingBox();
    box.copy(g.boundingBox);
    return rects.some(([x0, z0, x1, z1, h]) => box.max.y <= h && box.min.x >= x0 && box.max.x <= x1 && box.min.z >= z0 && box.max.z <= z1);
  };
  const cornersOf = (list) => list.reduce((n, g) => n + trianglesOf(g) * 3, 0);
  function meshOf(key, given, to, name) {
    let list = given;
    let cut = null;
    if (unseen && !name.endsWith(':south')) {
      const first = given.filter((g) => inside(g, unseen.north.what));
      const last = given.filter((g) => !first.includes(g) && inside(g, unseen.south.what));
      if (first.length || last.length) {
        const rest = given.filter((g) => !first.includes(g) && !last.includes(g));
        list = [...first, ...rest, ...last];
        cut = [cornersOf(first), cornersOf(first) + cornersOf(rest)];
      }
    }
    const geometry = mergeGeometries(list, false);
    const mesh = new THREE.Mesh(geometry, materials[key]);
    if (cut) parts.push({ mesh, from: cut[0], to: cut[1], all: geometry.index ? geometry.index.count : geometry.attributes.position.count });
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    to.add(mesh);
    stats.meshes += 1;
  }
  for (const key of Array.from(totals.keys()).sort()) {
    const triangles = totals.get(key);
    const split = triangles > cfg.bucketTriangles;
    stats.buckets.push({ key, triangles, split });
    stats.triangles += triangles;
    if (split) {
      sorted.forEach((byMaterial, i) => {
        const list = byMaterial.get(key);
        if (list && list.length) meshOf(key, list, sectorGroups[i], `level:${key}:${i}`);
      });
    } else {
      const from = (first, last) => {
        const all = [];
        for (let i = first; i <= last; i++) { const list = sorted[i].get(key); if (list) all.push(...list); }
        return all;
      };
      if (!sideGroups) meshOf(key, from(0, sorted.length - 1), group, `level:${key}`);
      else {
        const { sector } = level.passage;
        [from(0, sector), from(sector, sorted.length - 1)].forEach((list, i) => {
          if (list.length) meshOf(key, list, sideGroups[i], `level:${key}:${i ? 'north' : 'south'}`);
        });
      }
    }
  }
  for (const byMaterial of sorted) for (const list of byMaterial.values()) for (const g of list) g.dispose();
  for (const kit of kits) kit.buckets.clear();
  if (bus) { stats.meshes += bus.meshes; stats.triangles += bus.triangles; }

  // ---- doors: one mesh each, which changes with the door's step ----
  /** The geometry of everything a throw-away kit holds under one material. */
  function geometryOf(kit, material) {
    const list = [];
    for (const [key, made] of kit.buckets) {
      if (key.split('|')[0] === material) list.push(...made);
      else for (const g of made) g.dispose();
    }
    const geometry = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    return geometry;
  }

  /**
   * A roller shutter's sheet: slats on both faces, one unit high and hanging from y = 0, so that
   * the mesh's scale is how much of the sheet is out and its place is the lintel.
   */
  function shutterGeometry(door) {
    const kit = createKit(rand);
    const f = kit.at(0, 0, door.axis === 'x' ? 0 : Math.PI / 2);
    f.sign('town', TOWN_SIGN.shutter, door.width, 1, 0, -0.5, SHUTTER.thick / 2, 0, { tint: SHUTTER.tint });
    f.sign('town', TOWN_SIGN.shutter, door.width, 1, 0, -0.5, -SHUTTER.thick / 2, Math.PI, { tint: SHUTTER.tint });
    return geometryOf(kit, 'town');
  }

  /**
   * The retractable gate with `open` metres drawn back from the middle on each side: two leaves
   * of steel posts on wheels, tied by the scissor bars that fold as a leaf shortens, each with
   * its drive head at the free end. Fully open, what is left of a leaf is its head, parked at
   * the pillar.
   */
  function gateGeometry(door, open) {
    const kit = createKit(() => 0.5);            // nothing of a gate is left to chance, whenever it is made
    const alongX = door.axis === 'x';
    const a0 = alongX ? door.r[0] : door.r[1];
    const a1 = alongX ? door.r[2] : door.r[3];
    const across = alongX ? (door.r[1] + door.r[3]) / 2 : (door.r[0] + door.r[2]) / 2;
    const f = kit.at(alongX ? (a0 + a1) / 2 : across, alongX ? across : (a0 + a1) / 2, alongX ? 0 : Math.PI / 2);
    const half = (a1 - a0) / 2;
    const h = door.h;
    for (const side of [-1, 1]) {
      const len = Math.max(GATE.parked, half - open);            // from the pillar to the leaf's free end
      const gap = (len - 0.16) / (GATE.posts - 1);
      const at = (i) => side * (half - 0.04 - gap * i);          // post i, counted from the pillar
      for (let i = 0; i < GATE.posts; i++) {
        const tall = i % 2 === 0;
        f.box('paint', GATE.post, tall ? h - 0.12 : h - 0.3, GATE.depth, at(i), 0.1, 0, GATE.steel, { cast: true });
        if (tall) f.box('paint', GATE.post + 0.03, 0.05, GATE.depth + 0.04, at(i), h - 0.03, 0, 0x8d918c);
        if (i % 4 === 0) for (const sz of [-1, 1]) f.rod('matte', 0.05, 0.04, 'z', at(i), 0.05, sz * (GATE.depth / 2 - 0.02), 0x1b1c1e, { seg: 6 });
        if (i === GATE.posts - 1) break;
        // The scissor between two posts: two flat bars crossing, steeper the closer the posts stand.
        for (const sz of [-1, 1]) {
          const z = sz * 0.05;
          f.beam('paint', 0.024, 0.024, at(i), sz > 0 ? 0.4 : h - 0.5, z, at(i + 1), sz > 0 ? h - 0.5 : 0.4, z, 0x8d959a, { seg: 4 });
        }
      }
      // The drive head at the free end: a painted box with a warning stripe, on its own wheels.
      const head = side * (half - len + 0.17);                   // its inner edge is the edge of the opening
      f.box('paint', 0.3, h * 0.72, GATE.depth + 0.16, head, 0.08, 0, GATE.head, { bottom: 0x1c3550, cast: true });
      f.box('paint', 0.32, 0.12, GATE.depth + 0.18, head, h * 0.72 - 0.1, 0, 0xc9a23a);
      for (const sz of [-1, 1]) f.rod('matte', 0.07, 0.05, 'z', head, 0.07, sz * (GATE.depth / 2 + 0.06), 0x1b1c1e, { seg: 7 });
    }
    return geometryOf(kit, 'paint');
  }

  const doorMeshes = {};
  const lift = {};                   // shutter id -> how far it is up, 0 to 1
  const gateSteps = {};
  const gateSlides = {};             // door id -> the geometry of a gate between two steps
  for (const id of Object.keys(level.doors)) {
    const door = level.doors[id];
    const to = sectorGroups[level.sectorAt((door.r[1] + door.r[3]) / 2)];
    let mesh;
    if (door.kind === 'shutter') {
      mesh = new THREE.Mesh(shutterGeometry(door), materials.town);
      mesh.position.set((door.r[0] + door.r[2]) / 2, door.h, (door.r[1] + door.r[3]) / 2);
    } else {
      // The geometry of a step is made the first time the gate stands at it: the build pays for one.
      gateSteps[id] = [gateGeometry(door, 0)];
      mesh = new THREE.Mesh(gateSteps[id][0], materials.paint);
      stats.doorTriangles += trianglesOf(gateSteps[id][0]);
    }
    mesh.name = `level:door:${id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    to.add(mesh);
    stats.meshes += 1;
    doorMeshes[id] = mesh;
    showDoor(door, 0);
  }

  /** The gate's geometry at a step, made the first time it is asked for. */
  function gateAt(door, step) {
    const steps = gateSteps[door.id];
    if (!steps[step]) steps[step] = gateGeometry(door, (door.width / 2) * (step / door.steps));
    return steps[step];
  }

  /**
   * Draw a door as it stands at its step. `travel` (0 to 1) draws it that far on its way: a
   * shutter to the other end of its run, for the seconds its chain is being pulled; a gate to its
   * next step, for the seconds its leaves slide. The colliders are not asked.
   */
  function showDoor(door, travel) {
    const mesh = doorMeshes[door.id];
    const t = Math.min(1, Math.max(0, travel || 0));
    if (door.kind === 'shutter') {
      const from = door.step ? 1 : 0;                              // 1: up
      const up = from + (1 - 2 * from) * t;
      lift[door.id] = up;
      mesh.scale.y = SHUTTER.stub + (door.h - SHUTTER.stub) * (1 - up);
      mesh.updateMatrix();
    } else if (t <= 0 || door.step >= door.steps) {
      mesh.geometry = gateAt(door, door.step);
    } else if (t >= 1) {
      mesh.geometry = gateAt(door, door.step + 1);
    } else {
      // Between two steps: every step's geometry has the same corners in the same order (the
      // posts only stand closer), so the leaves on their way are the two steps mixed. One
      // geometry is kept for that, made at the first slide of the gate.
      const a = gateAt(door, door.step);
      const b = gateAt(door, door.step + 1);
      let mix = gateSlides[door.id];
      if (!mix) {
        mix = gateAt(door, 0).clone();
        mix.attributes.position.setUsage(THREE.DynamicDrawUsage);
        gateSlides[door.id] = mix;
      }
      const from = a.attributes.position.array;
      const to = b.attributes.position.array;
      const at = mix.attributes.position.array;
      for (let i = 0; i < at.length; i++) at[i] = from[i] + (to[i] - from[i]) * t;
      mix.attributes.position.needsUpdate = true;
      mesh.geometry = mix;
    }
  }

  function setDoor(id, step) {
    const door = level.setDoor(id, step);
    showDoor(door, 0);
    return door;
  }

  /** A door part of the way: a shutter to its other end, a gate to its next step (see showDoor). */
  function setDoorTravel(id, travel) {
    const door = level.doors[id];
    if (!door) throw new Error(`level ${level.id}: no door "${id}"`);
    showDoor(door, travel);
    return door;
  }

  // ---- everything that glows: one instanced mesh, and one set of points for the halos ----
  const glowGeometry = new THREE.BoxGeometry(1, 1, 1);
  glowGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(glowGeometry.attributes.position.count * 3).fill(1), 3));
  const glowMesh = new THREE.InstancedMesh(glowGeometry, materials.glow, Math.max(1, glows.length));
  glowMesh.name = 'level:glows';
  glowMesh.count = glows.length;
  glowMesh.matrixAutoUpdate = false;
  glowMesh.frustumCulled = false;                    // its instances stand all along the chapter
  const haloOf = [];                                 // glow index -> its point among the halos, or -1
  const haloAt = [];
  const glowAt = new THREE.Matrix4();
  const glowTurn = new THREE.Quaternion();
  const glowUp = new THREE.Vector3(0, 1, 0);
  const glowPos = new THREE.Vector3();
  const glowSize = new THREE.Vector3();
  /** Glow i's instance, where its record has it. */
  function setGlow(i) {
    const g = glows[i];
    glowTurn.setFromAxisAngle(glowUp, g.ry);
    glowAt.compose(glowPos.set(g.x, g.y, g.z), glowTurn, glowSize.set(g.sx, g.sy, g.sz));
    glowMesh.setMatrixAt(i, glowAt);
  }
  glows.forEach((g, i) => {
    setGlow(i);
    haloOf.push(g.halo ? haloAt.length / 3 : -1);
    if (g.halo) haloAt.push(g.x, g.y, g.z);
  });
  const haloGeometry = new THREE.BufferGeometry();
  haloGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(haloAt), 3));
  haloGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(haloAt.length), 3));
  const haloMaterial = new THREE.PointsMaterial({
    map: shared.glowTexture || null, size: cfg.haloSize / HALO_FOV, sizeAttenuation: true, vertexColors: true,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  haloMaterial.name = 'level:halos';
  const halos = new THREE.Points(haloGeometry, haloMaterial);
  halos.name = 'level:halos';
  halos.matrixAutoUpdate = false;
  halos.frustumCulled = false;
  group.add(glowMesh);
  group.add(halos);
  stats.meshes += 1;
  stats.glows = glows.length;
  stats.halos = haloAt.length / 3;

  /** Glow i somewhere else, its halo with it: a lamp of something that drives. */
  function moveGlow(i, x, y, z, ry) {
    Object.assign(glows[i], { x, y, z, ry });
    setGlow(i);
    glowMesh.instanceMatrix.needsUpdate = true;
    if (haloOf[i] < 0) return;
    haloGeometry.attributes.position.setXYZ(haloOf[i], x, y, z);
    haloGeometry.attributes.position.needsUpdate = true;
  }

  /** Paint glow i as it stands: lit in its own colour, or dark; its halo with it. `level` dims it. */
  function paintGlow(i, strength = 1) {
    const g = glows[i];
    const on = g.lit ? strength : 0;
    if (on > 0) color.set(g.color).multiplyScalar(g.gain * on);
    else color.set(g.out === undefined ? GLOW_OUT : g.out);
    glowMesh.setColorAt(i, color);
    glowMesh.instanceColor.needsUpdate = true;
    const point = haloOf[i];
    if (point < 0) return;
    if (on > 0) color.set(g.color).multiplyScalar(Math.min(1, on));
    else color.setRGB(0, 0, 0);
    haloGeometry.attributes.color.setXYZ(point, color.r, color.g, color.b);
    haloGeometry.attributes.color.needsUpdate = true;
  }
  for (let i = 0; i < glows.length; i++) paintGlow(i);

  /**
   * Light or put out a glow that has a name (the gate's button 'gateButton', the loudspeaker's
   * beacon 'beacon'): true or false, or a strength (1 is its full colour) for one that pulses.
   * Several may have one name: a row of bulbs on one wire. False for a name the chapter does not have.
   */
  function setSignal(id, on) {
    const strength = on === true ? 1 : Math.max(0, Number(on) || 0);
    let found = false;
    glows.forEach((g, i) => {
      if (g.id !== id) return;
      g.lit = strength > 0;
      paintGlow(i, strength);
      found = true;
    });
    return found;
  }

  // ---- lamps: the arena's six point lights on the nearest burning lamps ----
  const poolSize = shared.lampCount;
  const pool = [];
  for (let i = 0; i < poolSize; i++) pool.push({ lamp: -1, want: -1, level: 0 });
  const nearest = new Int32Array(poolSize);
  const taken = new Uint8Array(Math.max(1, lampHeads.length + pins.length));       // the pins are counted on behind the lamps
  const lightOf = (i) => (i < lampHeads.length ? lampHeads[i] : pins[i - lampHeads.length]);
  let relightIn = 0;

  /** Which lamp each light of the pool should stand on: the nearest burning ones, moving as few lights as possible. */
  function choose() {
    let count = 0;
    taken.fill(0);
    for (let i = 0; i < pins.length && count < poolSize; i++) {
      const L = pins[i];
      if (!L.lit || Math.hypot(L.x - camera.position.x, L.z - camera.position.z) > L.within) continue;
      taken[lampHeads.length + i] = 1;
      nearest[count++] = lampHeads.length + i;
    }
    while (count < poolSize) {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < lampHeads.length; i++) {
        const L = lampHeads[i];
        if (!L.lit || taken[i]) continue;
        const dx = L.x - camera.position.x;
        const dz = L.z - camera.position.z;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best < 0) break;
      taken[best] = 1;
      nearest[count++] = best;
    }
    // A light that stands on a lamp still among the nearest stays there (taken: 2).
    for (const slot of pool) {
      if (slot.want >= 0 && taken[slot.want] === 1) taken[slot.want] = 2;
      else slot.want = -1;
    }
    let n = 0;
    for (const slot of pool) {
      if (slot.want >= 0) continue;
      while (n < count && taken[nearest[n]] !== 1) n++;
      if (n >= count) break;
      slot.want = nearest[n];
      taken[nearest[n]] = 2;
    }
  }

  function writeLights() {
    for (let k = 0; k < poolSize; k++) {
      const slot = pool[k];
      const L = slot.lamp >= 0 ? lightOf(slot.lamp) : null;
      if (L) shared.setLamp(k, L.x, L.y, L.z, L.color, L.reach, L.power * slot.level * L.level * L.flicker);
      else shared.setLamp(k, 0, LAMP_OUT_Y, 0, SODIUM, cfg.lampReach, 0);
    }
  }

  /** Choose now and put every light where it belongs at full strength: on entry nothing should fade in. */
  function relightNow() {
    choose();
    for (const slot of pool) { slot.lamp = slot.want; slot.level = slot.lamp >= 0 ? 1 : 0; }
    relightIn = cfg.relight;
    writeLights();
  }

  function stepLights(dt) {
    relightIn -= dt;
    if (relightIn <= 0) { relightIn = cfg.relight; choose(); }
    const step = cfg.fade > 0 ? dt / cfg.fade : 1;
    for (const slot of pool) {
      if (slot.lamp !== slot.want) {
        slot.level = Math.max(0, slot.level - step);
        if (slot.level === 0) slot.lamp = slot.want;
      } else if (slot.lamp >= 0 && slot.level < 1) {
        slot.level = Math.min(1, slot.level + step);
      }
    }
    writeLights();
  }

  function setLamp(i, on) {
    const head = lampHeads[i];
    if (!head || head.glow < 0) return false;    // no such lamp, or one the level lists as dead
    head.lit = !!on;
    glows[head.glow].lit = head.lit;
    paintGlow(head.glow, head.level * head.flicker);
    relightIn = 0;                               // the pool is chosen again at the next update
    return true;
  }

  /**
   * How bright light i of lampHeads burns for the moment: 1 as it is built, 0 dark, anything
   * between for a lamp that dips (src/campaign/omens.js). Its glass, its halo and the light of
   * the pool that stands on it follow at the next frame. This is not setLamp: a lamp that is out
   * stays out whatever its level, and comes back at this level when it is lit again; the pool
   * goes on choosing by what burns, so no light moves because a lamp dips. Nothing is created.
   * False for a lamp the chapter does not have, or one the level lists as dead.
   */
  function setLampLevel(i, level) {
    const head = lampHeads[i];
    if (!head || head.glow < 0) return false;
    head.level = Math.min(1, Math.max(0, Number(level) || 0));
    paintGlow(head.glow, head.level * head.flicker);
    return true;
  }

  /**
   * The same for a single lamp that somebody has their hands on: 1 as it is built, 0 dark (the hook
   * of the Lamp-Snuffer, src/campaign/special/snuffer.js, and a lamp that is just coming on again).
   * It is a number of its own beside the level, and the two are multiplied: the dips before a tide,
   * which are written over every lamp around, neither wipe out a flicker nor are wiped out by one.
   */
  function setLampFlicker(i, flicker) {
    const head = lampHeads[i];
    if (!head || head.glow < 0) return false;
    head.flicker = Math.min(1, Math.max(0, Number(flicker) || 0));
    paintGlow(head.glow, head.level * head.flicker);
    return true;
  }

  // ---- the moon's shadow box follows the camera ----
  // The arena fits the box round itself once. A chapter is six times as long, so the same box is
  // carried along: light and target move together, in whole steps so that shadows do not crawl.
  const moon = shared.moon;
  const moonOffset = new THREE.Vector3();
  let moonX = NaN;
  let moonZ = NaN;
  function followMoon() {
    const x = Math.round(camera.position.x / cfg.moonStep) * cfg.moonStep;
    const z = Math.round(camera.position.z / cfg.moonStep) * cfg.moonStep;
    if (x === moonX && z === moonZ) return;
    moonX = x;
    moonZ = z;
    moon.target.position.set(x, 0, z);
    moon.position.set(x + moonOffset.x, moonOffset.y, z + moonOffset.z);
  }

  // ---- showing, hiding, the frame ----
  let shown = false;

  // The two sides of the level's passage. The room is in both: from inside it the street is drawn
  // while its shutter is up, and else the yard's side, which is the smaller; what stands in the
  // yard's own sectors is there once the way to it begins to open. (Both shutters up at once is
  // no state of a run: then both sides are drawn.)
  const way = level.passage;
  const middle = (id) => (level.doors[id].r[1] + level.doors[id].r[3]) / 2;
  function showSides(z) {
    const south = lift[way.south] > 0;
    const north = lift[way.north] > 0;
    const before = z > middle(way.south);
    const beyond = z < middle(way.north);
    const street = before || south;
    const yard = beyond || (north && south) || (!before && !south);
    sideGroups[0].visible = street;
    sideGroups[1].visible = yard;
    for (let i = 0; i < sectorGroups.length; i++) {
      if ((i < way.sector && !street) || (i > way.sector && !(beyond || (yard && north)))) sectorGroups[i].visible = false;
    }
  }

  /** Which part of each mesh is drawn from where the camera is; from higher up than a head everything is. */
  function showParts(z) {
    const low = camera.position.y < UNSEEN_UNDER;
    const beyond = low && z < unseen.north.z;
    const before = low && z > unseen.south.z;
    for (const p of parts) {
      const from = beyond ? p.from : 0;
      const to = before ? p.to : p.all;
      p.mesh.geometry.setDrawRange(from, to - from);
      p.mesh.visible = to > from;
    }
  }

  function showSectors() {
    const z = camera.position.z;
    if (parts.length) showParts(z);
    for (let i = 0; i < sectorGroups.length; i++) {
      const s = level.sectors[i];
      const away = z > s.maxZ ? z - s.maxZ : z < s.minZ ? s.minZ - z : 0;
      sectorGroups[i].visible = away <= level.drawDistance;
    }
    if (way) showSides(z);
  }

  // Four regions of the arena's atlas hang in this town too. While the chapter is shown on the
  // English page they are in English; when it is hidden the arena has its own back, pixel for
  // pixel, so the wave game's station is as it was released on either page.
  const arenaMap = shared.materials.signLit ? shared.materials.signLit.map : null;
  const arenaCanvas = arenaMap && arenaMap.image && typeof arenaMap.image.getContext === 'function' ? arenaMap.image : null;
  let arenaKept = null;                         // what the English was painted over, while it is

  /** The town's signs in the page's language: painted over when it has changed since they were painted. */
  function townIn(lang) {
    if (village) return;                        // what is on the village's walls is in Chinese on both pages
    const want = lang === 'en' ? 'en' : 'zh';
    if (signs.lang === want) return;
    // The first room's at once, the rest a few regions a frame (update).
    signs = townSigns(want, signs.canvas, yardSigns);
    signs.paint(SIGNS_AT_START);
    townTexture.needsUpdate = true;
  }

  /** The arena's four regions in English, or as the arena painted them. */
  function arenaIn(english) {
    if (!arenaCanvas || english === !!arenaKept) return;
    const g = arenaCanvas.getContext('2d');
    if (english) {
      arenaKept = arenaInEnglish(g);
      if (!arenaKept) return;
    } else {
      putBack(g, arenaKept);
      arenaKept = null;
    }
    arenaMap.needsUpdate = true;
  }

  function setVisible(on) {
    const now = !!on;
    // The signs follow the page's language, asked at every showing (a start of a run).
    if (now) { const lang = getLanguage(); townIn(lang); arenaIn(lang === 'en'); if (bus) bus.speak(lang); } else arenaIn(false);
    if (now && !shown) {
      // The moon stands where the arena has it at this moment; the offset is taken afresh at every
      // showing, and the arena's own setVisible(true) puts light and target back.
      moonOffset.copy(moon.position).sub(moon.target.position);
      moonX = NaN;
      moonZ = NaN;
    }
    shown = now;
    group.visible = shown;
    if (!shown) return;
    showSectors();
    followMoon();
    relightNow();
  }

  function update(dt) {
    if (!shown) return;
    if (signs.left) {                            // the rest of the sign atlas, a few regions a frame
      signs.next(cfg.signsPerFrame);
      townTexture.needsUpdate = true;
    }
    showSectors();
    followMoon();
    stepLights(dt > 0 ? dt : 0);
    if (bus) bus.update(dt);
    if (water) water.step(dt, lampHeads);
  }

  // ---- ray casting: the ground and every collider that stops a bullet, as in the arena ----
  const colliders = level.colliders.slice();     // the drums add theirs to this list, not to the level's
  const hit = { dist: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), collider: null };
  const tmpNormal = { x: 0, y: 0, z: 0 };

  /** Same contract as the arena's raycast (src/world.js): the returned object is reused by the next call. */
  function raycast(origin, dir, maxDist, skipTag) {
    let best = maxDist;
    let found = false;
    hit.collider = null;
    if (dir.y < -1e-6 && origin.y >= 0) {
      const t = -origin.y / dir.y;
      if (t <= best) {
        best = t;
        found = true;
        hit.normal.set(0, 1, 0);
      }
    }
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.bullets || !c.active || (skipTag && c.tag === skipTag)) continue;
      const t = rayAABB(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, c, best, tmpNormal);
      if (t < 0 || t > best) continue;
      best = t;
      found = true;
      hit.collider = c;
      hit.normal.set(tmpNormal.x, tmpNormal.y, tmpNormal.z);
    }
    if (!found) return null;
    hit.dist = best;
    hit.point.copy(dir).multiplyScalar(best).add(origin);
    return hit;
  }

  function dispose() {
    setVisible(false);
    if (bus) bus.dispose();
    const geometries = new Set();
    group.traverse((object) => { if ((object.isMesh || object.isPoints) && object.geometry) geometries.add(object.geometry); });
    for (const id of Object.keys(gateSteps)) for (const geometry of gateSteps[id]) if (geometry) geometries.add(geometry);
    for (const id of Object.keys(gateSlides)) geometries.add(gateSlides[id]);
    for (const geometry of geometries) geometry.dispose();
    glowMesh.dispose();             // the places and colours of its lights are buffers of the mesh and not of its geometry
    // The sign atlas and the halos' material are the chapter's own; every other material is the arena's.
    townTexture.dispose();
    townMaterial.dispose();
    haloMaterial.dispose();
    if (land) { earth.dispose(); water.dispose(); }
    if (group.parent) group.parent.remove(group);
  }

  // ---- what a shot can find beside the walls and the drums ----
  // The loudspeaker of an event: the box round its two horns as dress.js draws them (speaker():
  // they hang 0.35 m to each side of the pole at `height` and open toward +z and outward, 0.8 m
  // long and 0.27 m wide at the mouth). Plain numbers: whoever works the event makes it a target.
  const targetBoxes = {};
  for (const e of level.events) {
    if (!e.speaker) continue;
    const [sx, sz] = e.speaker.at;
    const h = e.speaker.height;
    targetBoxes[e.id] = { minX: sx - SPEAKER_BOX.side, maxX: sx + SPEAKER_BOX.side, minY: h - SPEAKER_BOX.below, maxY: h + SPEAKER_BOX.above, minZ: sz - SPEAKER_BOX.back, maxZ: sz + SPEAKER_BOX.front };
  }

  if (bus && busProp.ditch) bus.reset();         // it stands as it was left: nobody drives it here
  stats.buildMs = now() - startedAt;

  return {
    bounds: { ...B },
    colliders,
    playerStart: { x: level.start.x, z: level.start.z, yaw: level.start.yaw },
    crateSpots: [],                              // no crate falls in a chapter
    barrelSpots: level.spots.drum.map((p) => ({ x: p.x, z: p.z })),
    titleShot: { radius: 30, height: 12, lookY: 2 },
    raycast,
    update,
    group,
    setVisible,
    setDoor,
    setDoorTravel,
    setLamp,
    setLampLevel,
    setLampFlicker,
    setSignal,
    bus,
    targetBoxes,
    dispose,
    level,
    lampHeads,
    pin: (id) => pins.find((p) => p.id === id) || null,
    glows,
    sectorGroups,
    stats,
    builderColliders,
    materials,
    filmLight: filmLight.value,
  };
}
