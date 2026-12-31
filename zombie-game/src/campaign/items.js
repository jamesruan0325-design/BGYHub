// A part of a campaign run (src/campaign/index.js): what lies on the road, and how it is taken
// (design 6.3, 6.4, 3.6).
//
//   guns        one on each weapon spot of the level: which one, where the level offers a choice
//               (a shotgun or an SMG on the first shelter's table), is the run's draw
//   items       on the level's item spots, by their tier: `sure` spots always hold what the level
//               says; `luck` spots hold something in the runs the draw says so; `need` spots are
//               empty until the director orders a medicine box or ammunition there, as the
//               player comes near and is short of it ('campaign:item' of the road part)
//
// Everything lies where it was put until it is taken, and it is taken by walking over it
// (within rules.takeRadius), when there is room: a medicine box when fewer than `carry` are
// carried, ammunition when a gun's reserve is not full, a grenade when the belt is not full, a
// gun always. A gun found is unlocked with its starting reserve (weapons.unlock). Ammunition
// gives each unlocked gun rules.ammoFraction of its reserve (weapons.addAmmo). There are no
// drops and nothing comes back.
//
// The first room's things (owner's decision E-5): the level marks the spots of the shelter a
// chapter starts in whose things are laid out for the road (`gear` on a spot,
// src/campaign/level.js). This part says which of them still lie there: `gear`, {gun, left}.
// While the gun among them lies, the room's shutter stays down (src/campaign/doors.js asks
// here), and the objective sends the player to what is left (src/campaign/guide.js). A run that
// begins at a checkpoint beyond the chapter's start has no such room to leave: the room is
// behind it, whatever was left there, and `gear` is null as in a chapter that marks nothing.
//
// The wave game's loot (src/pickups.js) is not used: it is a pool of eight that hover, are
// pulled in and time out, and its events are the wave game's own. What lies on the road is drawn
// here, in two draw calls for the whole chapter: one mesh of small lit models with vertex
// colours, and one of soft pools of light under them, coloured by kind (medicine green,
// ammunition amber, grenade orange, a gun pale blue) in the way the wave game marks its loot.
// Only what lies within `drawWithin` metres of the player is in the meshes' index, so the
// triangles of a frame are those of a handful of things. A household medicine box is a white
// box with a green cross, as on the tables of the shelters.
//
// What leaves this part (src/events.js): 'campaign:lay' (a thing lies there now),
// 'campaign:take', 'campaign:full' (the player stands on a thing there is no room for);
// snapshot(), which campaign.snapshot() carries as `items`, with `gear` in it.
import * as THREE from 'three';
import { CONFIG } from '../config.js';

const TABLE_TOP = 0.76;           // metres: the top of a shelter's folding table (src/campaign/dress.js)
const GLOW_LIFT = 0.04;           // a pool of light floats this far above what it lies on
const POOL_SEGMENTS = 12;
const DRAW_BEAT = 0.25;           // seconds between two looks at what is near enough to be drawn

/** The colour of the pool of light under a thing, and how wide it is, by kind. */
const POOL = {
  box: { color: 0x35ff6c, radius: 0.62 },
  ammo: { color: 0xffb41f, radius: 0.62 },
  grenade: { color: 0xff5f1a, radius: 0.5 },
  gun: { color: 0x9fd0ff, radius: 0.95 },
};

// ---- models: boxes and flat patches, in metres, x along the thing, y up from what it lies on ----
// A box is [w, h, d, x, y, z, colour] with (x, y, z) the middle of its bottom face. A patch is
// ['top' | 'z', w, h, x, y, z, colour]: a flat rectangle painted on a box, a hair outside it,
// facing up, or standing across z and facing away from the middle.
const WHITE = 0xf2f1ea;
const GREEN = 0x1faa55;
const GREY = 0x8d918c;
const OLIVE = 0x7c8c3c;
const OLIVE_DARK = 0x55622a;
const AMBER = 0xffb41f;
const BRASS = 0xe2aa3c;
const STEEL = 0x9aa3ad;
const GUNMETAL = 0x4d545c;
const WOOD = 0xa8743c;
const POLYMER = 0x2e3236;

const MODELS = {
  // 药箱: a household medicine box, white, a green cross on its lid and on each long side.
  box: [
    [0.46, 0.26, 0.3, 0, 0, 0, WHITE],
    ['top', 0.24, 0.08, 0, 0.262, 0, GREEN], ['top', 0.08, 0.24, 0, 0.262, 0, GREEN],
    ['z', 0.18, 0.06, 0, 0.13, 0.152, GREEN], ['z', 0.06, 0.18, 0, 0.13, 0.152, GREEN],
    ['z', 0.18, 0.06, 0, 0.13, -0.152, GREEN], ['z', 0.06, 0.18, 0, 0.13, -0.152, GREEN],
    [0.16, 0.035, 0.035, 0, 0.275, -0.11, GREY],
  ],
  // An olive ammunition tin with an amber band, and three rounds stood beside it.
  ammo: [
    [0.42, 0.24, 0.22, 0, 0, 0, OLIVE],
    [0.44, 0.035, 0.24, 0, 0.24, 0, OLIVE_DARK],
    ['z', 0.42, 0.07, 0, 0.12, 0.112, AMBER], ['z', 0.42, 0.07, 0, 0.12, -0.112, AMBER],
    ['top', 0.2, 0.07, 0, 0.277, 0, AMBER],
    [0.045, 0.14, 0.045, 0.3, 0, 0.06, BRASS], [0.045, 0.14, 0.045, 0.36, 0, -0.02, BRASS], [0.045, 0.14, 0.045, 0.29, 0, -0.08, BRASS],
  ],
  // A hand grenade stood on end, larger than life as the wave game's is: body, neck, lever.
  grenade: [
    [0.15, 0.05, 0.15, 0, 0, 0, 0x55683a],                  // the egg of the body, in three steps
    [0.22, 0.17, 0.22, 0, 0.05, 0, 0x55683a],
    [0.15, 0.05, 0.15, 0, 0.22, 0, 0x55683a],
    [0.235, 0.035, 0.235, 0, 0.115, 0, 0x364426],           // the band round it
    [0.09, 0.06, 0.09, 0, 0.27, 0, STEEL],                  // neck
    [0.05, 0.025, 0.2, 0, 0.33, 0.055, 0xc9ced3],           // the lever: over the top
    [0.05, 0.22, 0.025, 0, 0.115, 0.15, 0xc9ced3],          // and down the side
    [0.03, 0.09, 0.09, 0.075, 0.27, 0, 0xfff1c9],           // the ring of the pin
  ],
};

// The guns, each in profile and a little larger than life: [length, thickness, height, x, 0, z,
// colour], with z the gun's own up and down. A gun does not lie flat, where from five metres it
// would be a line on the ground: it rests upright on two small blocks, as somebody would leave a
// gun they meant to be found, and shows its profile to whoever comes along the road.
const PROFILES = {
  shotgun: [
    [0.62, 0.05, 0.035, 0.36, 0, 0.035, GUNMETAL],          // barrel
    [0.5, 0.05, 0.035, 0.3, 0, -0.01, GUNMETAL],            // magazine tube
    [0.2, 0.065, 0.06, 0.25, 0, -0.015, WOOD],              // the pump
    [0.26, 0.06, 0.1, -0.08, 0, 0.005, STEEL],              // receiver
    [0.34, 0.055, 0.1, -0.38, 0, -0.03, WOOD],              // stock
    [0.07, 0.05, 0.1, -0.2, 0, -0.085, WOOD],               // grip
  ],
  smg: [
    [0.36, 0.06, 0.09, 0, 0, 0.02, POLYMER],                // receiver
    [0.16, 0.045, 0.035, 0.26, 0, 0.03, GUNMETAL],          // barrel
    [0.06, 0.055, 0.26, 0.06, 0, -0.15, STEEL],             // the long magazine
    [0.065, 0.055, 0.12, -0.1, 0, -0.08, POLYMER],          // grip
    [0.26, 0.04, 0.03, -0.31, 0, 0.045, STEEL],             // the wire stock, top
    [0.03, 0.04, 0.1, -0.43, 0, 0.0, STEEL],                // and its butt
  ],
  rifle: [
    [0.34, 0.06, 0.1, -0.02, 0, 0.01, GUNMETAL],            // receiver
    [0.3, 0.06, 0.075, 0.3, 0, 0.015, WOOD],                // handguard
    [0.26, 0.04, 0.03, 0.58, 0, 0.025, GUNMETAL],           // barrel
    [0.085, 0.055, 0.2, 0.08, 0, -0.12, STEEL],             // magazine
    [0.075, 0.055, 0.2, 0.115, 0, -0.2, STEEL],             // and its curve
    [0.06, 0.05, 0.11, -0.13, 0, -0.085, WOOD],             // grip
    [0.3, 0.055, 0.1, -0.34, 0, -0.01, WOOD],               // stock
  ],
  sniper: [
    [0.36, 0.06, 0.09, -0.02, 0, 0, GUNMETAL],              // receiver
    [0.7, 0.04, 0.03, 0.51, 0, 0.015, GUNMETAL],            // the long barrel
    [0.34, 0.06, 0.055, 0.0, 0, 0.1, POLYMER],              // scope
    [0.06, 0.065, 0.075, 0.2, 0, 0.1, STEEL],               // its front lens
    [0.07, 0.05, 0.11, 0.03, 0, -0.09, STEEL],              // magazine
    [0.4, 0.055, 0.12, -0.4, 0, -0.025, WOOD],              // stock
    [0.03, 0.04, 0.2, 0.62, 0, -0.1, STEEL],                // bipod, folded out
  ],
};
const GUN_SCALE = 1.2;
const REST = 0.07;                // metres a gun's lowest part is held above what it rests on
const REST_IRON = 0x2b2e33;        // the two rods a gun stands on: dark and thin, so that the gun is what is seen

/** A gun's profile stood upright on its two rests, as a model of boxes. */
function stood(profile) {
  let low = Infinity;
  let from = Infinity;
  let to = -Infinity;
  for (const [w, , up, x, , z] of profile) {
    low = Math.min(low, z - up / 2);
    from = Math.min(from, x - w / 2);
    to = Math.max(to, x + w / 2);
  }
  const parts = profile.map(([w, thick, up, x, , z, tint]) => [w, up, thick, x, REST + (z - up / 2 - low), 0, tint]);
  // The rests: one under each third of the gun.
  const span = to - from;
  for (const at of [from + span * 0.25, from + span * 0.72]) {
    let under = Infinity;
    for (const [w, , up, x, , z] of profile) if (Math.abs(x - at) <= w / 2) under = Math.min(under, z - up / 2 - low);
    parts.push([0.03, REST + (Number.isFinite(under) ? under : 0), 0.035, at, 0, 0, REST_IRON]);
  }
  return parts;
}
for (const id of Object.keys(PROFILES)) MODELS[id] = stood(PROFILES[id]);
/** The models by what they are, for a test that counts their triangles. */
export const ITEM_MODELS = MODELS;

/** Triangles of a model: 12 for a box, 2 for a patch. */
export function modelTriangles(parts) {
  let n = 0;
  for (const p of parts) n += typeof p[0] === 'number' ? 12 : 2;
  return n;
}

/**
 * Appends a model to plain arrays, turned by `yaw` and moved to (x, y, z).
 * @returns {{start: number, count: number}} the indices it added to `index`
 */
function appendModel(out, parts, x, y, z, yaw, scale) {
  const start = out.index.length;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const color = new THREE.Color();
  const vertex = (lx, ly, lz, nx, ny, nz) => {
    out.position.push(x + (lx * cos + lz * sin) * scale, y + ly * scale, z + (-lx * sin + lz * cos) * scale);
    out.normal.push(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
    out.color.push(color.r, color.g, color.b);
    return out.position.length / 3 - 1;
  };
  // A flat rectangle from four corners in order round its normal.
  const face = (a, b, c, d, nx, ny, nz) => {
    const i0 = vertex(a[0], a[1], a[2], nx, ny, nz);
    const i1 = vertex(b[0], b[1], b[2], nx, ny, nz);
    const i2 = vertex(c[0], c[1], c[2], nx, ny, nz);
    const i3 = vertex(d[0], d[1], d[2], nx, ny, nz);
    out.index.push(i0, i1, i2, i0, i2, i3);
  };
  for (const p of parts) {
    if (typeof p[0] === 'number') {
      const [w, h, d, cx, by, cz, tint] = p;
      color.setHex(tint);
      const x0 = cx - w / 2; const x1 = cx + w / 2; const y0 = by; const y1 = by + h; const z0 = cz - d / 2; const z1 = cz + d / 2;
      face([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 1, 0);
      face([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 0, -1, 0);
      face([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 1, 0, 0);
      face([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], -1, 0, 0);
      face([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 0, 0, 1);
      face([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 0, 0, -1);
    } else {
      const [kind, w, h, cx, cy, cz, tint] = p;
      color.setHex(tint);
      if (kind === 'top') {
        face([cx - w / 2, cy, cz + h / 2], [cx + w / 2, cy, cz + h / 2], [cx + w / 2, cy, cz - h / 2], [cx - w / 2, cy, cz - h / 2], 0, 1, 0);
      } else {
        const a = [cx - w / 2, cy - h / 2, cz]; const b = [cx + w / 2, cy - h / 2, cz]; const c = [cx + w / 2, cy + h / 2, cz]; const d = [cx - w / 2, cy + h / 2, cz];
        if (cz >= 0) face(a, b, c, d, 0, 0, 1); else face(b, a, d, c, 0, 0, -1);
      }
    }
  }
  return { start, count: out.index.length - start };
}

/** A pool of light: a fan that is its colour in the middle and nothing at its rim (it is drawn additive). */
function appendPool(out, x, y, z, radius, tint) {
  const start = out.index.length;
  const color = new THREE.Color(tint);
  const centre = out.position.length / 3;
  out.position.push(x, y, z);
  out.color.push(color.r * 0.55, color.g * 0.55, color.b * 0.55);
  for (let i = 0; i < POOL_SEGMENTS; i++) {
    const a = (i / POOL_SEGMENTS) * Math.PI * 2;
    out.position.push(x + Math.cos(a) * radius, y, z + Math.sin(a) * radius);
    out.color.push(0, 0, 0);
  }
  for (let i = 0; i < POOL_SEGMENTS; i++) out.index.push(centre, centre + 1 + ((i + 1) % POOL_SEGMENTS), centre + 1 + i);
  return { start, count: out.index.length - start };
}

/** The reserve of the unlocked guns as a share of the most they hold, 0 to 1; 1 when no gun has a reserve that ends. */
export function ammoShare(weapons) {
  const slots = weapons && weapons.slots;
  if (!Array.isArray(slots)) return 1;
  let have = 0;
  let most = 0;
  for (const s of slots) {
    if (!s || !s.unlocked || !s.def || !Number.isFinite(s.def.reserveMax)) continue;
    have += s.reserve;
    most += s.def.reserveMax;
  }
  return most > 0 ? Math.min(1, have / most) : 1;
}

/** True when ammunition would give something: an unlocked gun whose reserve is not full. */
export function ammoWanted(weapons) {
  const slots = weapons && weapons.slots;
  if (!Array.isArray(slots)) return false;
  for (const s of slots) {
    if (s && s.unlocked && s.def && Number.isFinite(s.def.reserveMax) && s.reserve < s.def.reserveMax) return true;
  }
  return false;
}

/**
 * @param {object} ctx   the shared context (events, player, weapons, config)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'items', build, enter, leave, step, snapshot} and, for the parts and
 *   the bots that work with it:
 *     lying        the things that lie there now: [{id, kind: 'box' | 'ammo' | 'grenade' | 'gun',
 *                  gun (a weapon id, for a gun), spot, x, z, y (what it lies on), tier, metres}]
 *     taken        indices of the item spots that were emptied, for a checkpoint
 *     laid         per item spot what lies or lay there in this run ('box' | 'ammo' | 'grenade' |
 *                  null): the run's draw with what the director has ordered since, for a checkpoint
 *     roomFor(thing)   true when the player would take it now
 *     boxWaiting   true while a medicine box the director ordered still lies ahead of the player,
 *                  or behind them by less than the distance at which the director fills a spot
 *                  (director.items.needWithin): the director gives no second one meanwhile
 *     ammoShare()  the reserve of the unlocked guns as a share of the most they hold, 0 to 1
 *     stats        {triangles, shown}: of the last look at what is near enough to draw
 *     gear         the first room's things in this run, or null (a chapter that marks none; a
 *                  run that began beyond the chapter's start; a stage of a test that has no
 *                  guns): {gun, left}. gun: true while the room's found gun lies untaken. left:
 *                  the things of the room that lie untaken, [{id, kind, x, z}], the gun first,
 *                  then by the straight distance from the chapter's start. The record is the
 *                  part's own and is written when a thing is laid or taken: read it, do not keep
 *                  or change it. The snapshot's `gear` is a copy of it
 */
export function createItems(ctx, host) {
  const R = CONFIG.campaign.rules;
  const events = ctx.events;
  const player = ctx.player;
  const byChapter = new Map();        // chapter id -> {things, lit, glow}
  let own = null;                     // that record, of the chapter being played
  const lying = [];
  const taken = [];
  let laid = [];
  let drawTimer = 0;
  const stats = { triangles: 0, shown: 0, took: { box: 0, ammo: 0, grenade: 0, gun: 0 }, fetched: 0 };
  const gearNow = { gun: false, left: [] };       // the first room's things that lie untaken
  let gear = null;                    // gearNow in a run that has such a room, else null

  function build(chapter) {
    const level = chapter.level;
    const tables = level.dress.filter((d) => d.use === 'table');
    const onTable = (x, z) => tables.some((t) => Math.abs(t.x - x) <= (t.w || 1.8) / 2 && Math.abs(t.z - z) <= (t.d || 0.7) / 2);
    // Every thing the chapter can hold has its place in the two meshes from the start: each item
    // spot in each form it can take, each weapon spot with each gun it offers. Which of them are
    // drawn is the index, written again when something is laid or taken or comes near.
    const lit = { position: [], normal: [], color: [], index: [] };
    const glow = { position: [], color: [], index: [] };
    const things = [];
    const add = (kind, gun, spot, place, tier, turn) => {
      const y = onTable(place.x, place.z) ? TABLE_TOP : 0;
      const model = kind === 'gun' ? MODELS[gun] : MODELS[kind];
      const pool = POOL[kind];
      const litRange = appendModel(lit, model, place.x, y, place.z, turn, kind === 'gun' ? GUN_SCALE : 1);
      const glowRange = appendPool(glow, place.x, y + GLOW_LIFT, place.z, pool.radius, pool.color);
      const id = `${kind === 'gun' ? 'gun' : 'item'}${spot}:${gun || kind}`;
      // A thing of the first room (the level says so) has the record the room's list holds of it.
      const gear = place.gear === true;
      things.push({
        id, kind, gun: gun || null, spot,
        x: place.x, z: place.z, y, tier, metres: place.metres, zone: place.zone,
        lit: litRange, glow: glowRange, here: false, near: false, shown: false, full: false,
        gear, said: gear ? { id, kind, x: place.x, z: place.z } : null,
      });
    };
    // A thing lies as a hand put it down: turned a little, each spot its own way.
    const turnOf = (i) => ((i * 0.618034) % 1 - 0.5) * 0.7;
    level.spots.item.forEach((spot, k) => {
      // What a spot can come to hold (src/campaign/pacing.js): the kind the level names; a hand
      // grenade on a luck spot it names none for; a box or ammunition on a need spot.
      const kinds = spot.kind ? [spot.kind] : spot.tier === 'luck' ? ['grenade'] : ['box', 'ammo'];
      for (const kind of kinds) add(kind, null, k, spot, spot.tier, turnOf(k));
    });
    // A gun shows its profile to whoever comes along the open ground it stands on. The longest
    // straight way one can walk up to it decides: its length lies across that way. Where the
    // longest way east or west is as long as the longest north or south (the table in a room,
    // with the room on one side and the door on the other), it lies across the corner between
    // the two and is seen from both. Turned a little besides, as a thing put down by hand is.
    const nav = chapter.fields ? chapter.fields.bySurvivor[0] : null;
    const open = (spot, dx, dz) => {
      let n = 0;
      for (let m = 0.75; m <= 6; m += 0.75) { if (!nav || !nav.isWalkable(spot.x + dx * m, spot.z + dz * m)) break; n += 1; }
      return n;
    };
    level.spots.weapon.forEach((spot, i) => {
      const east = open(spot, 1, 0); const west = open(spot, -1, 0); const south = open(spot, 0, 1); const north = open(spot, 0, -1);
      const alongX = Math.max(east, west); const alongZ = Math.max(south, north);
      const corner = (east >= west ? 1 : -1) * (south >= north ? 1 : -1) * Math.PI / 4;
      const across = alongX > alongZ ? Math.PI / 2 : alongZ > alongX ? 0 : corner;
      for (const gun of spot.pick) add('gun', gun, i, spot, 'gun', across + turnOf(i + 7) * 0.4);
    });

    const litGeometry = new THREE.BufferGeometry();
    litGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lit.position, 3));
    litGeometry.setAttribute('normal', new THREE.Float32BufferAttribute(lit.normal, 3));
    litGeometry.setAttribute('color', new THREE.Float32BufferAttribute(lit.color, 3));
    litGeometry.setIndex(new THREE.Uint16BufferAttribute(new Uint16Array(lit.index.length), 1));
    litGeometry.setDrawRange(0, 0);
    // A little of each colour glows by itself, as the wave game's loot does, so that a thing is
    // made out on the dark road beyond the last lamp.
    const litMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: R.itemGlow });
    litMaterial.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;',
      );
    };
    const litMesh = new THREE.Mesh(litGeometry, litMaterial);
    litMesh.name = 'items';
    litMesh.frustumCulled = false;            // the things lie along the whole chapter
    litMesh.visible = false;

    const glowGeometry = new THREE.BufferGeometry();
    glowGeometry.setAttribute('position', new THREE.Float32BufferAttribute(glow.position, 3));
    glowGeometry.setAttribute('color', new THREE.Float32BufferAttribute(glow.color, 3));
    glowGeometry.setIndex(new THREE.Uint16BufferAttribute(new Uint16Array(glow.index.length), 1));
    glowGeometry.setDrawRange(0, 0);
    const glowMesh = new THREE.Mesh(glowGeometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    glowMesh.name = 'items:glow';
    glowMesh.frustumCulled = false;
    glowMesh.visible = false;
    glowMesh.renderOrder = 1;

    // The first room's things in the order its list has them: the gun first, then by the
    // straight distance from the chapter's start, the nearer first (and by spot where two are as far).
    const from = (t) => Math.hypot(t.x - level.start.x, t.z - level.start.z);
    const room = things.filter((t) => t.gear).sort((a, b) => (a.kind === 'gun' ? 0 : 1) - (b.kind === 'gun' ? 0 : 1) || from(a) - from(b) || a.spot - b.spot);

    chapter.world.group.add(litMesh, glowMesh);
    byChapter.set(chapter.id, { things, room, lit: litMesh, glow: glowMesh, litIndex: lit.index, glowIndex: glow.index });
  }

  /** The first room's list as it stands now: written again whenever one of its things is laid or taken. */
  function regear() {
    if (!gear) return;
    gearNow.gun = false;
    gearNow.left.length = 0;
    for (const t of own.room) {
      if (!t.here) continue;
      if (t.kind === 'gun') gearNow.gun = true;
      gearNow.left.push(t.said);
    }
  }

  /** The guns, or null on a stage that has none (a test): then only medicine can be taken. */
  const guns = () => (ctx.weapons && typeof ctx.weapons.unlock === 'function' ? ctx.weapons : null);

  /** The thing of a spot in the form that lies there: (kind, spot) for an item, the gun for a weapon spot. */
  const thingOf = (kind, spot, gun) => own.things.find((t) => t.spot === spot && (kind === 'gun' ? t.kind === 'gun' && t.gun === gun : t.kind === kind)) || null;

  /** Writes the indices of the things that lie near into the meshes: what is drawn from now on. */
  function redraw() {
    let n = 0;
    let m = 0;
    let shown = 0;
    const litIndex = own.lit.geometry.index;
    const glowIndex = own.glow.geometry.index;
    for (const t of own.things) {
      t.shown = t.here && t.near;
      if (!t.shown) continue;
      shown += 1;
      for (let i = 0; i < t.lit.count; i++) litIndex.array[n++] = own.litIndex[t.lit.start + i];
      for (let i = 0; i < t.glow.count; i++) glowIndex.array[m++] = own.glowIndex[t.glow.start + i];
    }
    litIndex.needsUpdate = true;
    glowIndex.needsUpdate = true;
    own.lit.geometry.setDrawRange(0, n);
    own.glow.geometry.setDrawRange(0, m);
    own.lit.visible = n > 0;
    own.glow.visible = m > 0;
    stats.triangles = (n + m) / 3;
    stats.shown = shown;
  }

  /** Looks which things lie near enough to be drawn; true when that has changed. */
  function lookNear() {
    let changed = false;
    const px = player.pos.x;
    const pz = player.pos.z;
    for (const t of own.things) {
      const near = t.here && Math.hypot(t.x - px, t.z - pz) <= R.itemDrawWithin;
      if (near !== t.near) { t.near = near; changed = true; }
    }
    return changed;
  }

  function lay(thing, why) {
    if (!thing || thing.here) return false;
    thing.here = true;
    thing.full = false;
    lying.push(thing);
    if (thing.kind !== 'gun') laid[thing.spot] = thing.kind;
    if (thing.gear) regear();
    events.emit('campaign:lay', { id: thing.id, kind: thing.kind, gun: thing.gun, spot: thing.spot, x: thing.x, z: thing.z, tier: thing.tier, why });
    return true;
  }

  function enter(chapter) {
    own = byChapter.get(chapter.id);
    lying.length = 0;
    taken.length = 0;
    stats.took.box = stats.took.ammo = stats.took.grenade = stats.took.gun = 0;
    stats.fetched = 0;
    for (const t of own.things) { t.here = false; t.near = false; t.shown = false; t.full = false; }
    const road = host.part('road');
    const draws = (road && road.draws) || { guns: [], items: [] };
    const checkpoint = host.part('checkpoint');
    const resume = checkpoint ? checkpoint.resume : null;
    // The first room has a list in a run that begins in it: at the chapter's start, fresh or
    // from the stored start. A run that begins beyond it has left the room, with or without
    // what lay there (a save of a preview may have left the gun), and is not sent back. And a
    // stage without guns (a test) has no gun that could be taken, so no room is kept shut for one.
    gear = own.room.length > 0 && guns() && !(checkpoint && checkpoint.beyond) ? gearNow : null;
    gearNow.gun = false;
    gearNow.left.length = 0;
    laid = chapter.level.spots.item.map((spot, k) => draws.items[k] || null);
    if (resume) for (const k of resume.taken) if (!taken.includes(k)) taken.push(k);
    // The guns of a start at a checkpoint, or of a chapter that is begun with some, are in the hand
    // already: a gun that is carried lies nowhere.
    const carried = new Set();
    const armed = resume ? resume.weapons : checkpoint && checkpoint.kit ? checkpoint.kit.weapons : null;
    if (armed) for (const g of armed.guns) carried.add(g.id);
    chapter.level.spots.item.forEach((spot, k) => {
      if (laid[k] && !taken.includes(k)) lay(thingOf(laid[k], k), 'start');
    });
    chapter.level.spots.weapon.forEach((spot, i) => {
      const gun = draws.guns[i];
      if (gun && !carried.has(gun)) lay(thingOf('gun', i, gun), 'start');
    });
    drawTimer = 0;
    lookNear();
    redraw();
  }

  function leave() {
    if (own) { own.lit.visible = false; own.glow.visible = false; }
    own = null;
    lying.length = 0;
    gear = null;
  }

  /** The chapter goes for good: its two meshes give back what they hold. (The world takes them out of the scene, and frees their geometry too.) */
  function drop(chapter) {
    const gone = byChapter.get(chapter.id);
    if (!gone) return;
    byChapter.delete(chapter.id);
    gearNow.left.length = 0;
    for (const mesh of [gone.lit, gone.glow]) { mesh.geometry.dispose(); mesh.material.dispose(); }
  }

  // The director orders a medicine box or ammunition onto a `need` spot (design 3.6).
  events.on('campaign:item', (order) => {
    if (!own || !host.playing || !order) return;
    if (taken.includes(order.spot) || lying.some((t) => t.kind !== 'gun' && t.spot === order.spot)) return;
    if (lay(thingOf(order.item, order.spot), 'need')) { lookNear(); redraw(); }
  });

  function roomFor(thing) {
    if (thing.kind === 'box') { const s = host.part('survivor'); return !!s && s.boxes < s.carry; }
    const weapons = guns();
    if (!weapons) return false;
    if (thing.kind === 'gun') return true;
    if (thing.kind === 'ammo') return ammoWanted(weapons);
    if (thing.kind === 'grenade') return weapons.grenades < ctx.config.grenade.max;
    return false;
  }

  function take(thing) {
    const weapons = guns();
    const said = { id: thing.id, kind: thing.kind, gun: thing.gun, spot: thing.spot, x: thing.x, z: thing.z, tier: thing.tier, time: host.run.time };
    if (thing.kind === 'gun') {
      // Unlocked with its starting reserve, and in the hand at once (owner's decision D-4;
      // weapons.unlock changes guns the way the game's own change does, so a reload in progress
      // on the gun that was in the hand is dropped). A player who is down keeps the pistol: the
      // found gun is carried, and `inHand` is not said. A gun carried already gives what an
      // ammunition item would have given.
      if (!weapons.unlock(thing.gun)) weapons.addAmmo(R.ammoFraction);
      else if (weapons.current && weapons.current.id === thing.gun) said.inHand = true;
    } else if (thing.kind === 'box') {
      if (!host.part('survivor').takeBox()) return false;
      said.boxes = host.part('survivor').boxes;
    } else if (thing.kind === 'ammo') {
      if (!weapons.addAmmo(R.ammoFraction)) return false;
      said.share = R.ammoFraction;
    } else if (thing.kind === 'grenade') {
      if (weapons.addGrenades(1) < 1) return false;
      said.grenades = weapons.grenades;
    }
    thing.here = false;
    thing.near = false;
    lying.splice(lying.indexOf(thing), 1);
    if (thing.kind !== 'gun' && !taken.includes(thing.spot)) taken.push(thing.spot);
    if (thing.gear) regear();
    stats.took[thing.kind] += 1;
    events.emit('campaign:take', said);
    return true;
  }

  /**
   * A companion has picked a medicine box up (src/campaign/squadlife.js gives it to them and
   * says so with 'campaign:squad:take'): the box is gone from the road as one the player took
   * is, and its place is a taken one for a checkpoint. False when it does not lie there.
   */
  function fetched(thing, who) {
    const at = lying.indexOf(thing);
    if (at < 0 || thing.kind !== 'box' || !who) return false;
    thing.here = false;
    thing.near = false;
    lying.splice(at, 1);
    if (!taken.includes(thing.spot)) taken.push(thing.spot);
    if (thing.gear) regear();
    stats.fetched += 1;
    return true;
  }

  function step(dt) {
    if (!own) return;
    let changed = false;
    if (player.alive) {
      const px = player.pos.x;
      const pz = player.pos.z;
      for (let i = lying.length - 1; i >= 0; i--) {
        const t = lying[i];
        const inReach = Math.hypot(t.x - px, t.z - pz) <= R.takeRadius;
        if (!inReach) { t.full = false; continue; }
        if (roomFor(t) && take(t)) { changed = true; continue; }
        // No room: it stays where it lies, and whoever shows such things is told once for each visit.
        if (!t.full) {
          t.full = true;
          events.emit('campaign:full', { id: t.id, kind: t.kind, spot: t.spot });
        }
      }
    }
    drawTimer -= dt;
    if (drawTimer <= 0) {
      drawTimer += DRAW_BEAT;
      if (lookNear()) changed = true;
    }
    if (changed) redraw();
  }

  function snapshot() {
    return {
      lying: lying.map((t) => ({ id: t.id, kind: t.kind, gun: t.gun, spot: t.spot, x: t.x, z: t.z, y: t.y, tier: t.tier, shown: t.shown })),
      taken: taken.slice(), laid: laid.slice(), took: { ...stats.took },
      triangles: stats.triangles, shown: stats.shown,
      gear: gear ? { gun: gear.gun, left: gear.left.map((t) => ({ id: t.id, kind: t.kind, x: t.x, z: t.z })) } : null,
    };
  }

  return {
    name: 'items',
    build, enter, leave, drop, step, snapshot,
    lying, taken, stats, roomFor, fetched,
    get laid() { return laid; },
    get gear() { return gear; },
    get boxWaiting() {
      const behind = host.run.metres - host.part('road').table.items.needWithin;
      return lying.some((t) => t.kind === 'box' && t.tier === 'need' && t.metres !== null && t.metres > behind);
    },
    ammoShare: () => ammoShare(ctx.weapons),
  };
}
