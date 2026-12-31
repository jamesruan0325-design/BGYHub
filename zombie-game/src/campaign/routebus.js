// The Route 13 bus of the bus yard (level version 3: src/campaign/levels/c1-oldstreet.js): the one
// bus of the town that still stands on its wheels, cream over blue-green, and the parts of it that
// move or light up. It is a prop of the level like the wrecks (`use: 'routeBus'`), but it is not
// merged into the chapter's meshes: its door folds, its engine shakes it, its lamps can be
// switched and its board can say other words.
//
// The bus is two meshes, so two draw calls, under one group:
//
//   the body    everything that is painted steel, in the arena's `paint`: hollow behind the front
//               door, where the step, the floor, the driver's seat and three rows of seats show.
//               The four leaves of the door are the last corners of the same geometry; when the
//               door moves only those are written again.
//   the panes   what is painted on a canvas of its own: the LED board over the windscreen, on the
//               door side beside the door and at the back (one picture, shown three times), the
//               windows, the windscreen, the words on its side, the number plate. The picture is
//               painted again only when something on it changes.
//
// Its lamps are the chapter's own: glowing boxes of the one instanced mesh, and two places the
// pool of six point lights may stand on, one under the bus's ceiling and one ahead of its nose.
// No light is made here. As it is built the bus is dark, shut and still, with its board lit.
//
// Local frame, as every vehicle of src/world.js: +x is the nose, the door is on +z. The bus of the
// yard looks east, so its door side is the south one, toward the waiting hall.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CJK_FONT, TINT, TUBE_WHITE, createKit, makeCanvas, toTexture } from '../world.js';

const CREAM = 0xd8cfae;
const GREEN = 0x2f7f78;
const GREEN_DARK = 0x17403d;
const STEEL = 0x59615f;
const SEAT = 0x2c5f8e;
const POLE = 0xd9b23a;
const LAMP_WARM = 0xfff0cf;
const LAMP_RED = 0xff2a18;
const LAMP_AMBER = 0xff7a08;
/** The warning lamps at the four corners, seconds: how long from one flash to the next, and how much of it they burn. */
const FLASH = { every: 0.9, lit: 0.5 };

/** The body, in metres: half its length and width, the floor, the window band, the roof. */
const B = { x: 5.75, z: 1.275, wall: 0.06, floor: 0.42, sill: 1.5, lintel: 2.46, roof: 2.87 };
/** The front door: from post to post along the side, how high, and its four leaves (two fold to each post). */
export const BUS_DOOR = { x0: 3.8, x1: 5.0, y0: 0.36, y1: 2.42, fold: 1.42 };
const LEAF = (BUS_DOOR.x1 - BUS_DOOR.x0) / 4;
const AXLES = [2.55, -3.45];

/** The canvas of the panes, and what stands where on it: [x, y, w, h]. */
const SHEET = [512, 256];
const PANE = {
  board: [0, 0, 256, 64],
  windscreen: [256, 0, 256, 128],
  window: [0, 64, 128, 64],
  curtain: [128, 64, 128, 64],
  rear: [256, 128, 256, 96],
  side: [0, 192, 256, 40],
  plate: [0, 136, 128, 40],
};
const LED = { on: '#ffb020', off: '#07080a', px: 40 };

/** What is written on the bus, in the page's language (as src/campaign/signs.js: what a passenger reads is a notice). */
export const BUS_WORDS = {
  board: { zh: '13路  末班车', en: '13 · LAST BUS' },
  side: { zh: '红星镇 — 县城', en: 'RED STAR TOWN — COUNTY TOWN' },
  plate: { zh: '红星 · 00013', en: '红星 · 00013' },          // the same on both pages: a plate is a plate
};

/** One flat pane showing `rect` of the sheet: centred on (x, y, z), w by h, turned by ry; `gain` over 1 glows. */
function pane(list, rect, w, h, x, y, z, ry, gain = 1) {
  const geom = new THREE.PlaneGeometry(w, h);
  const uv = geom.attributes.uv;
  const pad = 1.5;
  const u0 = (rect[0] + pad) / SHEET[0];
  const u1 = (rect[0] + rect[2] - pad) / SHEET[0];
  const v0 = 1 - (rect[1] + rect[3] - pad) / SHEET[1];
  const v1 = 1 - (rect[1] + pad) / SHEET[1];
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  geom.setAttribute('color', new THREE.BufferAttribute(new Float32Array(uv.count * 3).fill(gain), 3));
  geom.rotateY(ry);
  geom.translate(x, y, z);
  list.push(geom);
}

/** The painted steel of the bus without its door's leaves, into kit `k`, in the bus's own frame. */
function drawBody(k) {
  const f = k.at(0, 0, 0);
  const box = (sx, sy, sz, x, y, z, tint, o) => f.box('paint', sx, sy, sz, x, y, z, tint, o);
  const L = B.x * 2;
  const wallZ = B.z - B.wall / 2;
  const D = BUS_DOOR;
  /** A stretch of a side wall from x0 to x1, y0 to y1. */
  const wall = (side, x0, x1, y0, y1, tint, o) => box(x1 - x0, y1 - y0, B.wall, (x0 + x1) / 2, y0, side * wallZ, tint, o);

  // ---- the sides: a blue-green skirt, a cream line over it, the window band, cream up to the roof ----
  const stretches = { 1: [[-B.x, D.x0], [D.x1, B.x]], [-1]: [[-B.x, B.x]] };
  for (const side of [1, -1]) {
    for (const [x0, x1] of stretches[side]) {
      wall(side, x0, x1, 0.32, 1.2, GREEN, { bottom: GREEN_DARK, cast: true });
      wall(side, x0, x1, 1.2, 1.32, 0xf0ead2);
      wall(side, x0, x1, 1.32, B.sill, GREEN);
      wall(side, x0, x1, B.sill, B.lintel, CREAM, { cast: true });
    }
    wall(side, -B.x, B.x, B.lintel, B.roof, CREAM, { cast: true });
  }
  // ---- the two ends, the roof, the floor ----
  for (const end of [1, -1]) {
    const x = end * (B.x - B.wall / 2);
    box(B.wall, 0.98, 2.43, x, 0.32, 0, GREEN, { bottom: GREEN_DARK, cast: true });
    box(B.wall, 0.14, 2.43, x, 1.3, 0, 0xf0ead2);
    box(B.wall, B.roof - 1.44, 2.43, x, 1.44, 0, CREAM, { cast: true });
    box(0.2, 0.26, 2.5, end * (B.x + 0.02), 0.34, 0, STEEL);
  }
  box(L - 0.3, 0.18, 2.3, 0, B.roof, 0, 0xe2dcc4, { cast: true });
  box(2.2, 0.2, 1.4, -1.8, B.roof + 0.16, 0, 0x9da19a);
  box(L - 0.1, 0.1, 2.4, 0, B.floor - 0.1, 0, 0x3a3f3e);
  // Dark over the heads of who stands by the door: the lamp hangs a hand below the ceiling, and cream there
  // is a sheet of white, over which nobody reads anything.
  box(5.2, 0.03, 2.38, 2.95, B.roof - 0.04, 0, 0x23292b);
  box(2.1, B.roof - B.lintel, 0.02, 4.4, B.lintel - 0.02, B.z - B.wall - 0.014, 0x23292b);
  box(L - 2.0, 0.3, 1.7, -0.4, 0.14, 0, 0x15181a);                                  // what hangs under the floor, so that nobody looks through below it

  // ---- inside, as far as it is seen through the open door ----
  box(0.06, B.roof - B.floor, 2.4, 0.3, B.floor, 0, 0x55605f);                      // the bulkhead the view ends at
  box(D.x1 - D.x0, 0.04, 0.5, (D.x0 + D.x1) / 2, B.floor + 0.002, B.z - 0.36, 0x8b7f3a); // the step's worn edge
  box(0.5, 0.42, 0.5, 4.35, B.floor, -0.68, 0x33383a);                              // the driver's seat, on the left of the nose
  box(0.12, 0.62, 0.5, 4.06, B.floor + 0.42, -0.68, 0x33383a, { rz: 0.12 });
  box(0.4, 0.8, 2.3, 5.42, B.floor, 0, 0x4a5250);                                   // the dashboard
  f.rod('paint', 0.23, 0.04, 'x', 5.02, 1.42, -0.68, 0x16181a, { seg: 10 });        // the wheel
  box(0.05, 0.05, 0.9, 3.62, 1.5, 0.75, POLE);
  for (const [x, z] of [[3.62, 0.3], [3.62, 1.16], [2.0, 0.24], [2.0, -0.24]]) f.cyl('paint', 0.022, 0.022, B.roof - B.floor, x, B.floor, z, POLE, { seg: 5 });
  for (const x of [2.75, 1.85, 0.95]) {
    for (const z of [-0.78, 0.8]) {
      if (z > 0 && x > 2.3) continue;                                               // the first seat on the door side is left out: people come in there
      box(0.46, 0.08, 0.86, x, B.floor + 0.42, z, SEAT);
      box(0.08, 0.6, 0.86, x - 0.24, B.floor + 0.46, z, SEAT, { rz: 0.1 });
      box(0.4, 0.42, 0.1, x, B.floor, z, STEEL);
    }
  }

  // ---- wheels, in dark arches ----
  for (const side of [-1, 1]) {
    for (const x of AXLES) {
      box(1.26, 0.74, 0.03, x, 0.32, side * (B.z + 0.004), 0x0c0d0f);
      f.rod('paint', 0.5, 0.3, 'z', x, 0.5, side * 1.16, 0x1a1b1d, { seg: 12 });
      f.rod('paint', 0.24, 0.32, 'z', x, 0.5, side * 1.16, 0xb8bcae, { seg: 8 });
      box(1.34, 0.06, 0.05, x, 1.06, side * (B.z + 0.02), GREEN_DARK);              // the lip of the arch
    }
    // Between the axles a rail, and at the back the louvres of the engine.
    box(3.6, 0.05, 0.04, -0.45, 0.62, side * (B.z + 0.012), 0xb8bcae);
    for (let i = 0; i < 3; i++) box(0.9, 0.05, 0.03, -4.9, 0.7 + i * 0.13, side * (B.z + 0.01), GREEN_DARK);
  }

  // ---- the face: a grille, the sockets of the headlamps, wipers, mirrors on their arms; the tail lamps ----
  box(0.04, 0.24, 1.1, B.x + 0.02, 0.78, 0, 0x23292b);
  for (const sz of [-1, 1]) {
    box(0.06, 0.3, 0.5, B.x + 0.02, 0.74, sz * 0.88, 0xc5c9c2);
    box(0.03, 0.5, 0.03, B.x + 0.05, 1.5, sz * 0.5, 0x16181a, { rx: sz * 0.5 });
    f.beam('paint', 0.022, 0.022, B.x - 0.05, 2.5, sz * 1.2, B.x + 0.36, 2.38, sz * 1.36, 0x23292b, { seg: 4 });
    box(0.07, 0.46, 0.2, B.x + 0.36, 1.94, sz * 1.36, 0x23292b, { cast: true });
    box(0.05, 0.34, 0.24, -B.x - 0.02, 0.92, sz * 1.02, 0x4a100c);
  }
  // The frames of the boards.
  box(0.05, 0.44, 1.76, B.x + 0.015, 2.44, 0, 0x16181a);
  box(0.05, 0.36, 1.3, -B.x - 0.015, 2.48, 0, 0x16181a);
  box(1.72, 0.44, 0.05, 2.72, 2.44, B.z + 0.015, 0x16181a);
  // The posts of the door.
  for (const x of [D.x0 - 0.03, D.x1 + 0.03]) box(0.08, D.y1 - 0.3, 0.09, x, 0.32, B.z - 0.03, 0x3b4543);
  box(D.x1 - D.x0 + 0.14, 0.07, 0.09, (D.x0 + D.x1) / 2, D.y1, B.z - 0.03, 0x3b4543);
}

/** One leaf of the door in its own frame: it reaches from its hinge at 0 to LEAF along +x, thin along z. */
function drawLeaf(k) {
  const f = k.at(0, 0, 0);
  const h = BUS_DOOR.y1 - BUS_DOOR.y0;
  f.box('paint', LEAF - 0.012, h, 0.035, LEAF / 2, BUS_DOOR.y0, 0, GREEN, { bottom: GREEN_DARK, cast: true });
  f.box('paint', LEAF - 0.1, h * 0.72, 0.045, LEAF / 2, BUS_DOOR.y0 + h * 0.22, 0, 0x1a242b);
}

/**
 * Where the four leaves stand with the door `t` open (0 shut, 1 folded back): for each, in the
 * order they are drawn, its hinge {x, z} on the bus and the angle it is turned by. A pair is
 * hinged at its post; its second leaf hangs on the first and comes back to the line of the side.
 */
export function leavesAt(t) {
  const a = Math.min(1, Math.max(0, t)) * BUS_DOOR.fold;
  const z = B.z - 0.03;
  const c = Math.cos(a) * LEAF;
  const s = Math.sin(a) * LEAF;
  return [
    { x: BUS_DOOR.x0, z, turn: a }, { x: BUS_DOOR.x0 + c, z: z - s, turn: -a },
    { x: BUS_DOOR.x1, z, turn: Math.PI - a }, { x: BUS_DOOR.x1 - c, z: z - s, turn: Math.PI + a },
  ];
}

/**
 * @param {object} o
 *   prop       the level's prop {x, z, angle, ditch?}. ditch {x, y, z, turn, lean, nose, burns?}: where it has gone off the
 *              road: its middle, and radians it is turned from `angle`, leans toward its door side and holds
 *              its nose up. It stands there from its first reset on, its door open; and while it `burns`,
 *              its lamps are on and its warning lamps flash
 *   material   the arena's `paint`
 *   parent     the THREE.Group of its sector
 *   env        the level world's builders' environment (its glow and light: src/campaign/levelworld.js)
 *   lang       the page's language
 *   lamps      {head(i, on), glow(i, on), move(i, x, y, z, ry), moveHead(i, x, y, z)}: how a light of the
 *              chapter and a glowing box are switched, and how each is put somewhere else (move takes
 *              the index of a glow, moveHead that of a light)
 *   anisotropy filter taps on the canvas
 * @returns {{
 *   setDoor(t), setLights(on), setCabin(on), setWarning(on), setShake(level), setBoard(words), place(x, z, ry, lean), roll(speed, metres),
 *   speak(lang), reset(), update(dt), dispose(), state, group, meshes, triangles, home: {x, z, ry},
 *   heads: {cabin: number, ahead: number},
 * }}
 *   setDoor     the front door: 0 shut, 1 folded back, anything between on its way
 *   setLights   the two headlamps with the light ahead of the nose, and the tail lamps
 *   setCabin    the lamp inside: the windows are lit, and the light falls out of the open door
 *   setWarning  the four amber lamps at its corners flash: the door is open. Each stands out on both
 *               sides of its corner, so that this is seen from behind and from the far side too
 *   setShake    how hard the engine shakes the body: 0 still, 1 running, up to 2 for a try that fails
 *   setBoard    the board's words, one line of up to about 14 letters or 7 characters: '发动中 1/5'.
 *               null: what it says as it is built, in the page's language (BUS_WORDS.board)
 *   place       puts the whole bus somewhere, its middle at (x, z) and its nose the way `ry` turns +x,
 *               with every lamp of it; `lean`: radians it leans toward its door side. Its collider
 *               stays where the level has it: whoever moves the bus sees to that
 *   roll        from now on it goes straight on by itself, `speed` metres a second for `metres`, and
 *               then its lamps are out and it is not drawn: gone in the dark (update)
 *   speak       the page's language has changed: the words that depend on it are painted again
 *   reset       as it was built: in its place, shut, dark, still, its own words on the board
 *   state       {door, lights, cabin, warning, shake, board, x, z, ry, gone}: what the calls above have set (read it, do not write it)
 *   home        {x, z, ry}: where the level has it
 *   heads       the indexes in world.lampHeads of the lamp inside and of the light ahead
 */
export function createRouteBus({ prop, material, parent, env, lang, lamps, anisotropy = 1 }) {
  const group = new THREE.Group();
  group.name = 'level:routebus';
  group.position.set(prop.x, 0, prop.z);
  group.rotation.y = prop.angle || 0;
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  group.rotation.order = 'YXZ';                     // the engine's shake rolls it about its own length, whichever way it looks
  parent.add(group);
  const cos = Math.cos(prop.angle || 0);
  const sin = Math.sin(prop.angle || 0);
  const place = (lx, lz) => [prop.x + lx * cos + lz * sin, prop.z - lx * sin + lz * cos];

  // ---- the body, with the leaves of the door last ----
  const geometryOf = (draw) => {
    const kit = createKit(() => 0.5);              // nothing of the bus is left to chance
    draw(kit);
    const list = [...kit.buckets.values()].flat();
    const made = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    return made;
  };
  const leaf = geometryOf(drawLeaf);
  const leafCorners = leaf.attributes.position.count;
  const shell = geometryOf(drawBody);
  const bodyCorners = shell.attributes.position.count;
  const body = mergeGeometries([shell, leaf, leaf, leaf, leaf], false);
  shell.dispose();
  const leafAt = leaf.attributes.position;
  const leafFacing = leaf.attributes.normal;

  const mesh = new THREE.Mesh(body, material);
  mesh.name = 'level:routebus:body';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  group.add(mesh);

  // ---- the panes ----
  const list = [];
  const S = Math.PI / 2;
  const out = B.z + 0.008;
  pane(list, PANE.board, 1.62, 0.36, B.x + 0.045, 2.66, 0, S, 1.9);
  pane(list, PANE.board, 1.2, 0.28, -B.x - 0.045, 2.66, 0, -S, 1.9);
  pane(list, PANE.board, 1.62, 0.36, 2.72, 2.66, B.z + 0.045, 0, 1.9);
  pane(list, PANE.windscreen, 2.3, 1.0, B.x + 0.006, 1.93, 0, S);
  pane(list, PANE.rear, 2.1, 0.86, -B.x - 0.006, 2.0, 0, -S);
  // The windows: seven behind the door, on the other side one more beside the driver.
  for (let i = 0; i < 7; i++) pane(list, i === 2 || i === 5 ? PANE.curtain : PANE.window, 1.2, 0.86, 3.04 - i * 1.32, 1.98, out, 0);
  for (let i = 0; i < 8; i++) pane(list, i === 4 ? PANE.curtain : PANE.window, 1.2, 0.86, 4.6 - i * 1.32, 1.98, -out, Math.PI);
  pane(list, PANE.side, 3.4, 0.4, -0.45, 0.94, out, 0, 0.27);
  pane(list, PANE.side, 3.4, 0.4, -0.45, 0.94, -out, Math.PI, 0.27);
  pane(list, PANE.plate, 0.62, 0.19, B.x + 0.125, 0.47, 0, S, 0.4);
  pane(list, PANE.plate, 0.62, 0.19, -B.x - 0.125, 0.47, 0, -S, 0.4);
  const paneGeometry = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  const canvas = makeCanvas(SHEET[0], SHEET[1]);
  const texture = toTexture(canvas, { anisotropy });
  const paneMaterial = new THREE.MeshBasicMaterial({ map: texture, vertexColors: true });
  paneMaterial.name = 'level:routebus';
  const panes = new THREE.Mesh(paneGeometry, paneMaterial);
  panes.name = 'level:routebus:panes';
  panes.matrixAutoUpdate = false;
  group.add(panes);

  // ---- its lamps: glowing boxes and two places for a light of the pool ----
  const ry = prop.angle || 0;
  const glowAt = (lx, y, lz, o) => { const [x, z] = place(lx, lz); return env.glow({ x, y, z, ry, lit: false, ...o }); };
  const lampAt = (lx, y, lz, o) => { const [x, z] = place(lx, lz); return env.light({ x, y, z, ry, ...o, kind: 'bus' }); };
  const [aheadX, aheadZ] = place(B.x + 2.6, 0);
  const heads = {
    // The strip under the ceiling behind the door; a headlamp, whose light stands ahead of the nose.
    cabin: lampAt(3.0, 2.76, 0, { sx: 1.9, sy: 0.05, sz: 0.12, color: TUBE_WHITE, gain: 2.6, reach: 10, power: 46 }),
    ahead: lampAt(B.x + 0.06, 0.89, 0.88, { sx: 0.05, sy: 0.17, sz: 0.3, color: LAMP_WARM, gain: 5, halo: true, reach: 18, power: 170, at: { x: aheadX, y: 1.1, z: aheadZ } }),
  };
  const others = [
    glowAt(B.x + 0.06, 0.89, -0.88, { sx: 0.05, sy: 0.17, sz: 0.3, color: LAMP_WARM, gain: 5, halo: true }),
    glowAt(-B.x - 0.05, 1.09, 1.02, { sx: 0.04, sy: 0.26, sz: 0.18, color: LAMP_RED, gain: 1.8 }),
    glowAt(-B.x - 0.05, 1.09, -1.02, { sx: 0.04, sy: 0.26, sz: 0.18, color: LAMP_RED, gain: 1.8 }),
  ];
  const CORNERS = [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([end, side]) => [end * (B.x + 0.03), 1.4, side * (B.z + 0.03)]);
  const corners = CORNERS.map(([lx, y, lz]) => glowAt(lx, y, lz, { sx: 0.2, sy: 0.2, sz: 0.2, color: LAMP_AMBER, gain: 2.2, halo: true }));

  // Where each of them is on the bus, for the moments it is moved: a glowing box, or a light's place.
  const ON_BUS = {
    glows: [[env.glowOf(heads.cabin), 3.0, 2.76, 0], [env.glowOf(heads.ahead), B.x + 0.06, 0.89, 0.88], [others[0], B.x + 0.06, 0.89, -0.88], [others[1], -B.x - 0.05, 1.09, 1.02], [others[2], -B.x - 0.05, 1.09, -1.02],
      ...corners.map((i, k) => [i, ...CORNERS[k]])],
    heads: [[heads.cabin, 3.0, 2.76, 0], [heads.ahead, B.x + 2.6, 1.1, 0]],
  };

  // ---- what the canvas shows ----
  const state = { door: 0, lights: false, cabin: false, warning: false, shake: 0, board: null, x: prop.x, z: prop.z, ry, gone: false };
  let tongue = lang === 'en' ? 'en' : 'zh';
  const g = canvas.getContext('2d');
  const words = (str, x, y, px, color, most) => {
    g.font = `800 ${px}px ${CJK_FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(str, x, y, most);
  };
  const into = (rect, draw) => {
    g.save();
    g.translate(rect[0], rect[1]);
    g.beginPath();
    g.rect(0, 0, rect[2], rect[3]);
    g.clip();
    draw(rect[2], rect[3]);
    g.restore();
    texture.needsUpdate = true;
  };
  const fill = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };

  function paintBoard() {
    into(PANE.board, (w, h) => {
      fill(LED.off, 0, 0, w, h);
      words(state.board === null ? BUS_WORDS.board[tongue] : state.board, w / 2, h / 2 + 2, LED.px, LED.on, w - 16);
      g.fillStyle = 'rgba(7,8,10,0.5)';
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.4);                       // the rows and columns of its lamps
      for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1.4, h);
    });
  }
  function paintWords() {
    into(PANE.side, (w, h) => { fill('#2f7f78', 0, 0, w, h); words(BUS_WORDS.side[tongue], w / 2, h / 2 + 1, tongue === 'en' ? 17 : 28, '#f0ead2', w - 12); });
    into(PANE.plate, (w, h) => { fill('#1f4f9a', 0, 0, w, h); g.strokeStyle = '#e8ecef'; g.lineWidth = 2; g.strokeRect(3, 3, w - 6, h - 6); words(BUS_WORDS.plate[tongue], w / 2, h / 2 + 1, 19, '#e8ecef', w - 14); });
  }
  /** The glass, dark or with the lamp on behind it. */
  function paintGlass() {
    const lit = state.cabin;
    const glass = (w, h) => {
      const fade = g.createLinearGradient(0, 0, 0, h);
      if (lit) { fade.addColorStop(0, '#ffeec4'); fade.addColorStop(0.55, '#e3b878'); fade.addColorStop(1, '#7c5c3a'); }
      else { fade.addColorStop(0, '#2b3942'); fade.addColorStop(0.5, '#141c22'); fade.addColorStop(1, '#0d1216'); }
      g.fillStyle = fade;
      g.fillRect(0, 0, w, h);
    };
    const window = (w, h, curtain) => {
      fill(lit ? '#8f8870' : '#5b584c', 0, 0, w, h);                                 // the frame: a picture lights itself, so it is painted as dark as its wall is
      g.save(); g.beginPath(); g.rect(5, 4, w - 10, h - 9); g.clip();
      glass(w, h);
      if (lit) fill('rgba(40,58,78,0.85)', 14, h - 22, 40, 20);                       // the back of a seat against the light
      if (lit) fill('rgba(40,58,78,0.85)', 74, h - 22, 40, 20);
      if (curtain) fill(lit ? 'rgba(150,74,48,0.8)' : 'rgba(58,40,34,0.85)', 5, 4, w * 0.36, h);
      if (!lit) { g.fillStyle = 'rgba(170,190,200,0.10)'; g.beginPath(); g.moveTo(w * 0.55, 0); g.lineTo(w * 0.72, 0); g.lineTo(w * 0.5, h); g.lineTo(w * 0.33, h); g.closePath(); g.fill(); }
      fill('#6f756f', w / 2 - 1.5, 4, 3, h - 9);                                      // the two halves of a sliding window
      g.restore();
    };
    into(PANE.window, (w, h) => window(w, h, false));
    into(PANE.curtain, (w, h) => window(w, h, true));
    into(PANE.windscreen, (w, h) => {
      fill('#23292b', 0, 0, w, h);
      g.save(); g.beginPath(); g.rect(6, 6, w - 12, h - 12); g.clip();
      glass(w, h);
      if (lit) { fill('rgba(30,38,42,0.8)', 24, h - 48, 54, 48); fill('rgba(30,38,42,0.8)', 0, h - 18, w, 18); }   // the driver's seat, the dashboard
      else { g.fillStyle = 'rgba(170,190,200,0.12)'; g.beginPath(); g.moveTo(150, 0); g.lineTo(196, 0); g.lineTo(140, h); g.lineTo(94, h); g.closePath(); g.fill(); }
      g.restore();
      fill('#23292b', w / 2 - 3, 0, 6, h);
    });
    into(PANE.rear, (w, h) => { fill('#23292b', 0, 0, w, h); g.save(); g.beginPath(); g.rect(6, 6, w - 12, h - 12); g.clip(); glass(w, h); g.restore(); });
  }

  // ---- the door ----
  const position = body.attributes.position;
  const normal = body.attributes.normal;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  function drawDoor() {
    leavesAt(state.door).forEach((at, k) => {
      const c = Math.cos(at.turn);
      const s = Math.sin(at.turn);
      const from = bodyCorners + k * leafCorners;
      for (let i = 0; i < leafCorners; i++) {
        const x = leafAt.getX(i);
        const z = leafAt.getZ(i);
        // Turned inward, toward the middle of the bus: +x goes to -z.
        position.setXYZ(from + i, at.x + x * c + z * s, leafAt.getY(i), at.z - x * s + z * c);
        const nx = leafFacing.getX(i);
        const nz = leafFacing.getZ(i);
        normal.setXYZ(from + i, nx * c + nz * s, leafFacing.getY(i), -nx * s + nz * c);
      }
    });
    for (const attribute of [position, normal]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(bodyCorners * 3, leafCorners * 4 * 3);
      attribute.needsUpdate = true;
    }
  }

  // ---- the calls ----
  let clock = 0;
  let flash = 0;                     // seconds the warning lamps have flashed
  let flashed = false;               // and whether they burn now
  const burn = (on) => { if (on === flashed) return; flashed = on; for (const i of corners) lamps.glow(i, on); };
  let tilt = 0;                      // how far it leans in a bend
  const rolls = { speed: 0, left: 0 };
  const still = () => { group.position.set(state.x, 0, state.z); group.rotation.set(tilt, state.ry, 0); group.updateMatrix(); };
  /** Everything of the bus at (x, z), looking the way of `turn`: the meshes, then its lamps. */
  function stand(x, z, turn) {
    state.x = x;
    state.z = z;
    state.ry = turn;
    still();
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (const [i, lx, y, lz] of ON_BUS.glows) lamps.move(i, x + lx * c + lz * s, y, z - lx * s + lz * c, turn);
    for (const [i, lx, y, lz] of ON_BUS.heads) lamps.moveHead(i, x + lx * c + lz * s, y, z - lx * s + lz * c);
  }

  /** Where it has gone off the road: the meshes and every lamp of them, turned about all three axes. */
  const lamp = new THREE.Vector3();
  function lie({ x, y, z, turn, lean, nose, burns = true }) {
    Object.assign(state, { x, z, ry: ry + turn });
    tilt = lean;
    group.position.set(x, y, z);
    group.rotation.set(lean, state.ry, nose);
    group.updateMatrix();
    for (const [i, lx, ly, lz] of ON_BUS.glows) { lamp.set(lx, ly, lz).applyMatrix4(group.matrix); lamps.move(i, lamp.x, lamp.y, lamp.z, state.ry); }
    // The light ahead stands farther out and higher than on the road: the nose is down, and before it the ground is near.
    for (const [i, lx, ly, lz] of ON_BUS.heads) { lamp.set(i === heads.ahead ? lx + 2 : lx, ly, lz).applyMatrix4(group.matrix); lamps.moveHead(i, lamp.x, Math.max(1.5, lamp.y), lamp.z); }
    bus.setDoor(1);
    bus.setLights(burns);
    bus.setCabin(burns);
    bus.setWarning(burns);
  }

  const bus = {
    group, state, heads,
    home: { x: prop.x, z: prop.z, ry },
    meshes: 2,
    triangles: (body.index.count + paneGeometry.index.count) / 3,
    setDoor(t) {
      const want = Math.min(1, Math.max(0, Number(t) || 0));
      if (want === state.door) return;
      state.door = want;
      drawDoor();
    },
    setLights(on) {
      state.lights = !!on;
      lamps.head(heads.ahead, state.lights);
      for (const i of others) lamps.glow(i, state.lights);
    },
    setCabin(on) {
      const want = !!on;
      lamps.head(heads.cabin, want);
      if (want === state.cabin) return;
      state.cabin = want;
      paintGlass();
    },
    setWarning(on) {
      const want = !!on;
      if (want === state.warning) return;
      state.warning = want;
      flash = 0;
      burn(want);
    },
    setShake(level) {
      state.shake = Math.min(2, Math.max(0, Number(level) || 0));
      if (state.shake === 0) still();
    },
    setBoard(say) {
      const want = say === null || say === undefined ? null : String(say);
      if (want === state.board) return;
      state.board = want;
      paintBoard();
    },
    place(x, z, turn, lean = 0) {
      tilt = lean;
      stand(x, z, turn);
    },
    roll(speed, metres) {
      rolls.speed = Math.max(0, Number(speed) || 0);
      rolls.left = Math.max(0, Number(metres) || 0);
    },
    speak(now) {
      const want = now === 'en' ? 'en' : 'zh';
      if (want === tongue) return;
      tongue = want;
      paintBoard();
      paintWords();
    },
    reset() {
      if (prop.ditch) { lie(prop.ditch); return; }
      rolls.speed = rolls.left = 0;
      tilt = 0;
      if (state.gone) { state.gone = false; group.visible = true; }
      if (state.x !== prop.x || state.z !== prop.z || state.ry !== ry) stand(prop.x, prop.z, ry);
      bus.setDoor(0);
      bus.setLights(false);
      bus.setCabin(false);
      bus.setWarning(false);
      bus.setShake(0);
      bus.setBoard(null);
    },
    /** The metres it rolls by itself, its warning lamps, and the engine's shake: a centimetre up and down and a hair of roll, for as long as it runs. */
    update(dt) {
      if (!(dt > 0)) return;
      if (rolls.speed > 0 && !state.gone) {
        const by = Math.min(rolls.left, rolls.speed * dt);
        rolls.left -= by;
        stand(state.x + Math.cos(state.ry) * by, state.z - Math.sin(state.ry) * by, state.ry);
        if (rolls.left <= 0) {
          rolls.speed = 0;
          state.gone = true;
          group.visible = false;
          bus.setLights(false);
          bus.setCabin(false);
        }
      }
      if (state.warning) { flash += dt; burn(flash % FLASH.every < FLASH.lit); }
      if (!(state.shake > 0)) return;
      clock += dt;
      const s = state.shake;
      group.position.set(state.x, 0.006 * s * (Math.sin(clock * 61) + 0.6 * Math.sin(clock * 37.7)), state.z);
      group.rotation.set(tilt + 0.0022 * s * Math.sin(clock * 43.3), state.ry, 0);
      group.updateMatrix();
    },
    dispose() {
      body.dispose();
      leaf.dispose();
      paneGeometry.dispose();
      texture.dispose();
      paneMaterial.dispose();
      if (group.parent) group.parent.remove(group);
    },
  };

  paintBoard();
  paintWords();
  paintGlass();
  drawDoor();
  return bus;
}
