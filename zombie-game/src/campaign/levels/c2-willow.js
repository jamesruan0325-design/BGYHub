// Chapter 2, 散场 / Last Reel: from the bus in the ditch through the maize, the sheds and the maize
// again, over a canal, past the machine station and along the dyke between the ponds into Willow Bend,
// where the whole village stands before a sheet, and across the threshing ground to the storehouse.
// Metres, +x east, +z south; the way runs toward -z.
//
// What the film of this chapter needs to know of its ground is at the end, under `film`
// (src/campaign/film.js reads it).
const solids = [];
const S = (x0, z0, x1, z1, h, kind = 'out', look) => { const s = { r: [x0, z0, x1, z1], h, kind }; if (look) s.look = look; solids.push(s); };
const CROP = 2.4;
/** The ways between the rows of maize, from [z0, z1]. */
const ROWS = [[-8, -5], [-18, -15], [-29, -26], [-39, -36], [-50, -47], [-107, -104], [-117, -114], [-128, -125], [-139, -136], [-150, -147]];
/** What a row of standing maize between z1 (south) and z0 (north) is made of, with openings [xa, xb]: its pieces, as solids. */
function rowOf(z1, z0, open, x0 = -30, x1 = 30) {
  const pieces = [];
  let x = x0;
  for (const [a, b] of [...open].sort((p, q) => p[0] - q[0]).concat([[x1, x1]])) {
    if (a - x > 0.01) pieces.push({ r: [x, z0, a, z1], h: CROP, kind: 'out', look: 'crop' });
    x = b;
  }
  return pieces;
}
/** A row of a field as it is written here: of its first form (`forms`, below). */
const row = (z1, z0, open) => solids.push(...rowOf(z1, z0, open).map((s) => ({ ...s, stretch: z1 > -60 ? 0 : 1 })));
// ---- 1 the county road and its ditch: z 3..22
S(-30, 22, 30, 26, 3, 'out', 'crop');
S(-30, 3, -6, 7, 0.2, 'water'); S(-1, 3, 30, 7, 0.2, 'water');
// ---- 2 the first maize: z -57..3, six rows
row(3, -5, [[-6, -1], [15, 18]]);
row(-8, -15, [[-18, -15], [4, 8], [22, 25]]);
row(-18, -26, [[-8, -4], [12, 15]]);
row(-29, -36, [[-22, -19], [6, 10], [20, 23]]);
row(-39, -47, [[-12, -8], [13, 16]]);
row(-50, -57, [[-24, -21], [-2, 2], [26, 29]]);
// ---- 3 the sheds: z -93..-57, two ranks of four, a cross way of 4 m between them
const shed = (x0, z0, x1, z1, look = 'shed') => S(x0, z0, x1, z1, 2.6, 'building', look);
S(-30, -75, -26, -61, 2.6, 'building', 'shed'); shed(-23, -75, -15, -61, 'shedLit'); shed(-12, -75, -4, -61); shed(-1, -75, 7, -61, 'shedLit'); shed(10, -75, 18, -61); shed(21, -75, 30, -61, 'shedLit');
shed(-30, -92, -20, -79); shed(-17, -92, -9, -79); shed(-6, -92, 2, -79); shed(5, -92, 13, -79, 'shedLit'); shed(16, -92, 24, -79, 'shedLit'); S(27, -92, 30, -79, 2.6, 'building', 'shed');
// ---- 4 the second maize: z -160..-96, six rows
row(-96, -104, [[-7, -3], [14, 17], [-26, -23]]);
row(-107, -114, [[-20, -17], [6, 10], [24, 27]]);
row(-117, -125, [[-14, -11], [15, 18]]);
row(-128, -136, [[-26, -23], [0, 4], [22, 25]]);
row(-139, -147, [[-12, -8], [12, 15]]);
row(-150, -157, [[-21, -18], [-2, 2], [20, 23]]);
// ---- 5 the canal: z -171..-164, one slab 4 m wide
S(-30, -171, -4, -164, 0.2, 'water', 'lined'); S(0, -171, 30, -164, 0.2, 'water', 'lined');
// ---- 6 the farm machine station: yard z -186..-175, room z -201.5..-186.5
S(-30, -202, -24, -175, 3, 'out', 'depot'); S(-24, -177, -12, -175, 3, 'out', 'depot'); S(-24, -202, -12, -185, 3, 'out', 'tractorShed');
S(-12.5, -185, -12, -182.5, 2.2, 'wall', 'mudWall'); S(-12.5, -179.5, -12, -177, 2.2, 'wall', 'mudWall');
S(12, -202, 30, -175, 3, 'out', 'depot'); S(10.4, -182, 12, -180, 1.4, 'stall', 'diesel');
S(-12, -187, -7, -186.5, 5, 'wall', 'hallWall'); S(-3, -187, 12, -186.5, 5, 'wall', 'hallWall');
S(-12, -201.5, -11.5, -187, 5, 'wall', 'hallWall'); S(11.5, -201.5, 12, -187, 5, 'wall', 'hallWall');
S(-12, -202, 3, -201.5, 5, 'wall', 'hallWall'); S(7, -202, 12, -201.5, 5, 'wall', 'hallWall');
S(-11.5, -201.5, -6, -200.3, 0.9, 'stall', 'workbench');
// ---- 7 the ponds and the dyke, 6 m wide: five legs, x 2..8 and x -14..-8 by turns, and four cross ways, at z -236..-230,
// -259..-253, -282..-276 and -305..-299; reeds as high as a man wherever one could see from one leg to the leg after the next
const reed = (x0, z0, x1, z1) => S(x0, z0, x1, z1, 2.1, 'out', 'reed');
S(-30, -207, -14, -202, 3, 'out', 'depot'); S(14, -207, 30, -202, 3, 'out', 'depot');
S(-30, -230, 2, -207, 0.2, 'water'); S(8, -323, 30, -207, 0.2, 'water'); S(-30, -323, -14, -230, 0.2, 'water');
S(-8, -253, 8, -236, 0.2, 'water'); S(-14, -276, 2, -259, 0.2, 'water'); S(-8, -299, 8, -282, 0.2, 'water'); S(-14, -323, 2, -305, 0.2, 'water');
reed(-13, -217, 2, -210); reed(8, -228, 15, -220); reed(-6, -230, -2, -229);
reed(-8, -243, 0, -236); reed(-22, -252, -14, -245); reed(1, -237, 8, -236);
reed(-5, -268, 2, -261); reed(8, -274, 15, -267); reed(-14, -260, -9, -259);
reed(-8, -289, 0, -282); reed(-22, -298, -14, -291); reed(1, -283, 8, -282);
reed(-5, -314, 2, -307); reed(8, -320, 15, -313); reed(-14, -306, -9, -305);
// ---- 8 the village mouth: z -351..-323; a lane x 2..8 between yard walls, a small square, and the way on at x -6..-2
S(20, -351, 30, -323, 2.6, 'out', 'farm'); S(8, -326.5, 20, -326, 2.2, 'wall', 'mudWall'); S(8, -326, 20, -323, 2.2, 'out', 'mudWall');
S(8, -339, 8.5, -334.5, 2.2, 'wall', 'mudWall'); S(8, -331.5, 8.5, -326.5, 2.2, 'wall', 'mudWall');
S(8, -339.5, 20, -339, 2.2, 'wall', 'mudWall');
S(-18, -339, 2, -326, 2.2, 'out', 'mudWall');      // no house in this yard: over its wall one sees the sheet from the dyke
S(-30, -339, -18, -326, 2.6, 'out', 'farm');
S(-30, -326, 2, -323, 2.2, 'out', 'mudWall');
S(-30, -347, -24, -339, 2.6, 'out', 'mudWall');
S(-30, -351, -6, -346, 2.2, 'out', 'mudWall'); S(-2, -351, 20, -346, 2.2, 'out', 'mudWall');
// ---- 9 the threshing ground: x -22..22, z -380.5..-351; the sheet before the storehouse's front, x -11.1..2.5
const cobs = (x0, z0, x1, z1) => S(x0, z0, x1, z1, 1, 'stall', 'cobs');
S(-30, -360, -22, -351, 2.6, 'out', 'farm'); S(-30, -384.2, -22, -373, 2.6, 'out', 'farm'); S(-30, -373, -28.5, -360, 2.6, 'out', 'mudWall');
S(-22.5, -364.5, -22, -360, 2.2, 'wall', 'mudWall'); S(-22.5, -373, -22, -367.5, 2.2, 'wall', 'mudWall');
S(22, -354, 30, -351, 2.6, 'out', 'mudWall'); S(22, -384.2, 30, -378, 2.6, 'out', 'farm'); S(28.5, -378, 30, -354, 2.6, 'out', 'mudWall'); S(22.5, -368.5, 28.5, -367, 2.2, 'wall', 'mudWall');
S(22, -359, 22.5, -354, 2.2, 'wall', 'mudWall'); S(22, -372.5, 22.5, -362, 2.2, 'wall', 'mudWall'); S(22, -378, 22.5, -375.5, 2.2, 'wall', 'mudWall');
S(-28.5, -364.1, -27.1, -360, 0.95, 'stall', 'cart'); S(27.1, -358.1, 28.5, -354, 0.95, 'stall', 'cart');      // a three-wheeler in either yard, sacks between it and the corner: the new reel's tin lies on one of them
S(-22, -371, -19.4, -368.4, 0.95, 'stall', 'heap'); S(19.4, -371, 22, -368.4, 0.95, 'stall', 'heap'); S(-24.1, -361.6, -22.5, -360, 0.6, 'stall', 'heap');      // maize nobody has shelled, in the corners
for (const z of [-356.5, -360, -363.5]) { S(-14.5, z - 0.5, -6.5, z, 0.45, 'stall', 'bench'); S(-0.5, z - 0.5, 7.5, z, 0.45, 'stall', 'bench'); }
S(-5.4, -368, -3.6, -367, 1, 'stall', 'projector');
cobs(-22, -372.5, -14, -371); cobs(-9, -372.5, 22, -371);     // the south bank, open at x -14..-9
cobs(-22, -377, 17, -375.5);     // the north bank, open at the east
S(-11.1, -381, 2.5, -380.7, 7.8, 'wall', 'sheet');     // on its two poles, a lane of 3.2 m behind it
S(13, -358, 18, -354.5, 3.2, 'out', 'straw');
// ---- 10 the storehouse: front at z -384.2, door x -19..-15, room x -24..-8
S(-30, -385.2, -19, -384.2, 6, 'wall', 'store'); S(-15, -385.2, 30, -384.2, 6, 'wall', 'store');
S(-30, -399, -24, -385.2, 6, 'out', 'store'); S(-8, -399, 30, -385.2, 6, 'out', 'store'); S(-24, -399, -8, -397, 6, 'out', 'store');
S(-24, -397, -8, -396.2, 1, 'stall', 'sacks'); S(-24, -396.2, -22.3, -392.8, 1.1, 'stall', 'bin'); S(-9.7, -396.2, -8, -392.8, 1.1, 'stall', 'bin');

// ---- what has no collider: src/campaign/village.js says what each is
const LAMPS = [[-8.5, -371.75], [16.5, -376.25], [-11.9, -380.4]];
/** Every edge of the dyke that has water beside it: [x or z of the edge, from, to], and on which side of it the dyke is. */
const EDGES = [
  ...[[2, -230, -207], [-8, -253, -236], [2, -276, -259], [-8, -299, -282], [2, -323, -305]].map(([x, a, b]) => (x > 0 ? [[x, a], [x, b]] : [[x, b], [x, a]])),
  ...[[8, -207, -236], [8, -253, -282], [8, -299, -323]].map(([x, a, b]) => [[x, a], [x, b]]), ...[[-14, -259, -230], [-14, -305, -276]].map(([x, a, b]) => [[x, a], [x, b]]),
  ...[[-230, -14, 2], [-236, 8, -8], [-253, -8, 8], [-259, 2, -14], [-276, -14, 2], [-282, 8, -8], [-299, -8, 8], [-305, 2, -14]].map(([z, a, b]) => [[a, z], [b, z]]),
];
/**
 * Between the ponds and the threshing ground are the walls of the village. From the ground (`north`: from beyond z) nobody sees what is low by the ponds
 * or stands in the station, and from the dyke (`south`: from before z) nobody what is low on the ground or stands in the storehouse. [x0, z0, x1, z1, height]
 */
const UNSEEN = {
  north: { z: -351.5, what: [[-120, -323.4, 120, -202, 2.5], [-13, -202.6, 13, -186, 5.4]] },
  south: { z: -323.4, what: [[-30, -384.2, 30, -351, 2.25], [-24.1, -397.1, -7.9, -385.1, 5.5]] },
};
const dress = [
  { use: 'signs', of: 'village' }, { use: 'land', mat: 'earth', tint: 0xb4aa96, tile: 3, beyond: 80, water: 0.6, mirrors: ['stationYard', 'village'], unseen: UNSEEN },
  // The county road, which goes on into the fog at both ends: 9 m of tarmac, poplars, the ditch and its crossing.
  { use: 'paving', r: [-110, 9.8, 110, 19.2], tint: 0x55585a },
  { use: 'marks', at: Array.from({ length: 25 }, (_, i) => [-73.2 + i * 6, 14.4, -71.2 + i * 6, 14.54]) },
  { use: 'poplars', from: [-27, 23.3], to: [27, 23.3], every: 6.8, h: 13 },
  { use: 'poplars', from: [-110, 22.6], to: [-34, 22.6], every: 7, h: 13, seen: [0, 13] }, { use: 'poplars', from: [34, 22.6], to: [110, 22.6], every: 7, h: 13, seen: [0, 13] },
  { use: 'poplars', from: [-110, 7.6], to: [-36, 7.6], every: 7, h: 13, seen: [0, 13] }, { use: 'poplars', from: [36, 7.6], to: [110, 7.6], every: 7, h: 13, seen: [0, 13] },
  { use: 'crossing', r: [-6, 3, -1, 7] }, { use: 'stone', x: -8.6, z: 6.8, face: 's' },
  { use: 'grass', from: [-6.4, 7.05], to: [-30, 7.05] }, { use: 'grass', from: [30, 7.05], to: [-0.6, 7.05] }, { use: 'grass', from: [-6.3, 2.9], to: [-30, 2.9], h: 0.7 }, { use: 'grass', from: [30, 2.9], to: [-0.7, 2.9], h: 0.7 },
  // Why the bus lies where it lies: a load of straw across the road, and the marks of its wheels from there back to where somebody trod on the brake. It took a pole with it.
  { use: 'bales', x: 32.6, z: 14.6, face: 'w', wide: 11 }, { use: 'felled', foot: [-31.6, 5.6], head: [-31.4, 16.4] },
  ...[0, 0.32, 1.9, 2.22].map((d) => ({ use: 'skid', at: [[-24, 13.9 + d], [-12, 13.7 + d], [-3, 12.6 + d], [4, 10.6 + d], [8.4, 8.5 + d * 0.86], ...(d < 1 ? [[12.6, 6.9 + d]] : [])] })),
  { use: 'posts', at: [[-28, 6.86], [-22, 6.86], [-16, 6.86, 0.07], [3, 6.86], [7.4, 6.8, -0.9], [23.4, 6.86, 0.05], [29, 6.86]] },
  // More maize where the rows would end at the map's sides.
  ...ROWS.flatMap(([z0, z1]) => [{ use: 'hedge', from: [-30.4, z0 - 0.6], to: [-30.4, z1 + 0.6] }, { use: 'hedge', from: [30.4, z1 + 0.6], to: [30.4, z0 - 0.6] }]),
  ...[[3, 1], [-157, -1]].flatMap(([z, way]) => [[-75, -30], [30, 75]].map(([a, b]) => ({ use: 'hedge', from: [way > 0 ? b : a, z], to: [way > 0 ? a : b, z] }))),
  { use: 'hedge', from: [-30.4, -80], to: [-30.4, -74] }, { use: 'hedge', from: [30.4, -74], to: [30.4, -80] }, { use: 'hedge', from: [-30.4, -61.4], to: [-30.4, -56.6] }, { use: 'hedge', from: [30.4, -56.6], to: [30.4, -61.4] }, { use: 'hedge', from: [-30.4, -96.4], to: [-30.4, -91.6] }, { use: 'hedge', from: [30.4, -91.6], to: [30.4, -96.4] },
  { use: 'puddles', at: [[-2.2, -65.5, 0.9], [-2.9, -72.4, 0.7], [8.7, -71, 0.8], [3.4, -77.6, 1.1], [-13.4, -76.6, 0.9], [-18.6, -84, 0.8], [14.6, -88, 0.7], [-7.4, -88.5, 0.8]] },
  // Which way it goes at the first two bends: a lantern at the opening one goes through next.
  { use: 'fieldLamps', stretch: 0, at: [[3.7, -7.75], [11.7, -17.75]] },
  // The canal, lined, with one slab over it; and the machine station behind it.
  { use: 'paving', r: [-4, -171, 0, -164], tint: 0x9a968a }, { use: 'crossing', r: [-4, -171, 0, -164], h: 0.2 },
  { use: 'poplars', from: [-110, -176.5], to: [-36, -176.5], every: 7, h: 12, seen: [0, -160] }, { use: 'poplars', from: [36, -176.5], to: [110, -176.5], every: 7, h: 12, seen: [0, -160] },
  { use: 'grass', from: [-4.4, -163.8], to: [-30, -163.8] }, { use: 'grass', from: [30, -163.8], to: [0.4, -163.8] },
  // Lanterns that hang there for the nights when the set stands still.
  { use: 'lantern', id: 'lanternS', x: -18, z: -185, y: 1.9, face: 's' }, { use: 'lantern', id: 'lanternH', x: -11.5, z: -196, y: 1.9, face: 'e' },
  { use: 'puddles', at: [[2.6, -177.2, 0.9], [-7.4, -181.6, 0.7]] },
  { use: 'skid', at: [[-20.6, -185], [-20.6, -183], [-19.6, -180], [-17, -178.6], [-12, -181], [-7, -179], [-4.4, -175], [-3, -171]], w: 0.3, tint: 0x2c261c }, { use: 'skid', at: [[-18.9, -185], [-18.9, -183.4], [-18.2, -181.4], [-16.6, -180.4], [-12, -182.4], [-6, -180.6], [-2.8, -176], [-1.4, -171]], w: 0.3, tint: 0x2c261c },
  { use: 'writing', id: 'station', x: 1.6, z: -186.5, y: 4.1, w: 4.4, h: 1.1, face: 's', gain: 1.2 }, { use: 'writing', id: 'mend', x: 5.6, z: -186.5, y: 2.3, w: 9.0, h: 1.5, face: 's' },
  { use: 'paving', r: [-12, -202, 12, -186.5], tint: 0x8a867a }, { use: 'hall', r: [-12, -202, 12, -186.5], h: 5.1 },
  { use: 'line', from: [11.8, 1.5, -181.6], at: [[12.4, -176.4, 6.2]], to: [11.6, 5.2, -187] },
  // The ponds: the current for the village on poles along them, what one feeds and drains them with.
  { use: 'line', from: [11.6, 5.2, -201.8], at: [[13, -216, 6.4], [13, -240, 6.2], [13, -264, 6.4], [13, -288, 6.2], [13, -312, 6.4], [21.4, -325, 6.6], [23.4, -350, 6.6]], to: [23.4, 6.1, -384.4] },
  { use: 'pond', feeders: [[20, -238], [-24, -272], [18, -296], [-20, -311]], sluice: [-1.6, -259.5, 's'], punt: [-6.6, -311, 1.25] },
  ...EDGES.map(([from, to]) => ({ use: 'grass', from, to, h: 0.34 })),
  { use: 'willow', x: 13.6, z: -321.2, h: 7.4 },
  { use: 'poplars', from: [-110, -331], to: [-36, -331], every: 9, h: 12, seen: [0, -290] }, { use: 'poplars', from: [36, -331], to: [110, -331], every: 9, h: 12, seen: [0, -290] },
  // The lane of Willow Bend.
  { use: 'paving', r: [2, -346, 8, -323], tint: 0x8f8672 },
  { use: 'writing', id: 'village', x: 5, z: -346, y: 1.55, w: 3.2, h: 1.03, face: 's', gain: 0.95 },     // at the lane's end: one reads it from the dyke
  { use: 'gate', x: 2, z: -334.6, face: 'e' }, { use: 'gate', x: 8, z: -337, face: 'w' }, { use: 'cobPile', x: 2, z: -328.6, face: 'e', w: 3 }, { use: 'strings', x: 2, z: -331.6, y: 1.35, face: 'e', n: 1 },
  // The threshing ground: cement between its walls and as far as the storehouse's step, and the way in.
  { use: 'paving', r: [-22, -384.2, 22, -351], mat: null }, { use: 'slabs', r: [-22, -384.2, 22, -351] },
  { use: 'paving', r: [-6, -351, -2, -346], mat: null }, { use: 'slabs', r: [-6, -351, -2, -346], tint: 0xd8cfbc },
  // The machine on its table, and its cable along the bank, under the cloth and to the wall.
  { use: 'machine', x: -4.5, z: -367.5 },
  { use: 'cable', at: [[-5, -367.9], [-5.6, -369.6], [-8.8, -370.7], [-9.2, -372.8], [-12.8, -375], [-14.2, -377.4], [-13.2, -383.8]] },
  { use: 'cable', at: [[-3.9, -367.9], [-3.2, -369.4], [-8.7, -370.4], [-9.6, -373.2], [-12.4, -374.6], [-13.9, -377.6], [-12.4, -380.6]] },
  { use: 'lampWay', from: [-4.9, -367.9], at: LAMPS, path: [[-4.9, -367.9], LAMPS[0], [0, -371.3], [8.4, -371.3], [16.4, -371.6], LAMPS[1], [8, -376.9], [-0.4, -376.9], [-8.6, -376.9], LAMPS[2], [-14.9, -384.1]] },
  { use: 'clothLight', x: -4.3, z: -404, half: 26 }, { use: 'guideLight' },
  // Brought from home: beside the benches, along the walls, before the banks.
  { use: 'stools', at: [[-6, -357.5, 1], [-15.6, -360.7], [-16.4, -362.6, 1], [-16.1, -364.7], [8.7, -357.6, 2], [9.3, -360.4], [10.6, -362.1, 1], [8.8, -364.2], [11.8, -365.3], [-9.6, -366.1], [-11.3, -366.7, 1], [1.2, -369.2], [3.1, -365.9], [5.2, -367.2, 1], [-1.3, -363.3, 2], [12.6, -360.2], [14.3, -361.5, 1], [-19.2, -356.6], [-18.7, -361.5]] },
  // On the walls round the ground.
  { use: 'writing', id: 'poster', x: -6.6, z: -351, y: 1.45, w: 1.1, h: 1.48, face: 'n' }, { use: 'writing', id: 'burn', x: 6, z: -351, y: 1.35, w: 8.5, h: 0.9, face: 'n' },
  { use: 'writing', id: 'poster', x: -1.35, z: -346, y: 1.3, w: 0.98, h: 1.32, face: 's' }, { use: 'writing', id: 'pond', x: -7.4, z: -346, y: 1.35, w: 1.2, h: 0.9, face: 's' },
  { use: 'tools', x: 19.6, z: -354, face: 'n', what: ['fork', 'broom', 'shovel'], apart: 0.6 },
  { use: 'tools', x: -22, z: -356.2, face: 'e', what: ['mat', 'sieve', 'fork', 'shovel', 'broom'], apart: 0.8 },
  { use: 'tools', x: 22, z: -364.6, face: 'w', what: ['roller', 'broom', 'basket'], apart: 1.3 },
  { use: 'strings', x: -22, z: -370.2, y: 1.45, face: 'e', n: 4 }, { use: 'strings', x: 22, z: -369.4, y: 1.45, face: 'w', n: 4 },
  // The yard in the west and the one in the east.
  { use: 'tools', x: -28.5, z: -368.6, face: 'e', what: ['basket', 'sieve', 'shovel', 'basket'], apart: 0.95 },
  { use: 'strings', x: -25.4, z: -360, y: 1.6, face: 's', n: 4 },
  { use: 'tools', x: 28.5, z: -362.4, face: 'w', what: ['sacks', 'roller'], apart: 2.2 },
  { use: 'tools', x: 28.5, z: -372.8, face: 'w', what: ['mat', 'basket', 'fork'], apart: 1.0 },
  { use: 'lantern', id: 'lanternW', x: -28.5, z: -365.2, y: 1.6, face: 'e' }, { use: 'lantern', id: 'lanternE', x: 28.5, z: -354.8, y: 1.6, face: 'w' },
  { use: 'paving', r: [-28.5, -373, -22, -360], mat: null }, { use: 'slabs', r: [-28.5, -373, -22, -360], tint: 0xc8b896 },
  { use: 'paving', r: [22, -378, 28.5, -354], mat: null }, { use: 'slabs', r: [22, -378, 28.5, -354], tint: 0xc8b896 },
  // The storehouse's front, and what is behind it.
  { use: 'storeRoom', r: [-24, -397, -8, -385.2], scales: [-8, -390.6, 'w'], oil: [-16, 2.2, -393.9] },
  { use: 'paving', r: [-24, -397, -8, -384.2], tint: 0x8a8372 }, { use: 'writing', id: 'seed', x: -16, z: -397, y: 2.7, w: 5.4, h: 1.3, face: 's' },
  { use: 'tools', x: -24, z: -389.6, face: 'e', what: ['shovel', 'broom', 'sieve', 'mat'], apart: 0.8 },
  { use: 'storeDoor', door: 'storeDoor', z: -384.2, top: 6 },
  { use: 'writing', id: 'store', x: -17, z: -384.2, y: 4.35, w: 3.7, h: 0.92, face: 's', gain: 1.2 },
  { use: 'writing', id: 'grain', x: -21.6, z: -384.2, y: 2.2, w: 1.7, h: 1.28, face: 's' }, { use: 'writing', id: 'grain', x: -12.3, z: -384.2, y: 2.2, w: 1.7, h: 1.28, face: 's' },
  { use: 'writing', id: 'burn', x: 12.3, z: -384.2, y: 2.4, w: 11.8, h: 1.25, face: 's' },
  { use: 'tools', x: -9.4, z: -384.2, face: 's', what: ['sacks', 'broom', 'shovel'], apart: 1.1 }, { use: 'tools', x: 5, z: -384.2, face: 's', what: ['sacks', 'broom', 'fork'], apart: 1.0 },
];

// ---- the other forms of the two fields of maize (level.js, forms) ----
//
// The first of each, `a`, is what is written above. In all of them one comes in by the same opening and the way is as
// long as in the first within 2 m: the metres of `film` below hold in each. Wherever one comes out of the first
// field a greenhouse stands right before one. An opening in which somebody stands is 4 m wide or more: one can pass
// them at 1.5 m.
/**
 * A field from its layers, south to north: [z of its south side, of its north side, the openings in it]. A layer is a
 * row, a part of one, or a way between two rows that is not open from end to end. Where a layer lies against the
 * next, its pieces are cut at the openings of that one too, so that a piece's side is free all along or hidden all along.
 */
function fieldOf(layers) {
  return layers.flatMap(([z1, z0, open], i) => {
    const ends = [layers[i - 1], layers[i + 1]].filter((l) => l && (l[0] === z0 || l[1] === z1)).flatMap((l) => l[2].flat());
    return rowOf(z1, z0, open).flatMap((s) => {
      const at = [s.r[0], ...[...new Set(ends)].filter((x) => x > s.r[0] && x < s.r[2]).sort((p, q) => p - q), s.r[2]];
      return at.slice(1).map((x, k) => ({ ...s, r: [at[k], z0, x, z1] }));
    });
  });
}
/** Places for spots, from the one with the number `from` on. */
const placed = (from, list) => Object.fromEntries(list.map((at, i) => [from + i, at]));
const ALL = [[-30, 30]];
const FORMS = [
  [{ id: 'a' }, {
    // A furrow that runs askew through all the rows, from the west side to the east side: one sees along it, and whoever stands in it.
    id: 'b',
    solids: fieldOf([[3, -5, [[-6, -1], [15, 18]]],
      [-8, -12, [[-23, -17], [12, 15]]], [-12, -15, [[-20, -14], [12, 15]]],
      [-18, -22, [[-13, -7]]], [-22, -26, [[-10, -4]]],
      [-29, -33, [[-3, 3], [-22, -19]]], [-33, -36, [[0, 6], [-22, -19]]],
      [-39, -43, [[7, 13]]], [-43, -47, [[10, 16]]],
      [-50, -53, [[17, 23], [-22, -18]]], [-53, -57, [[20, 26], [-22, -18]]]]),
    dress: [{ use: 'fieldLamps', at: [[-16.7, -7.7], [-6.7, -17.7]] }],
    spots: {
      dormant: placed(0, [[-8.5, -7.2], [-20.5, -10.6], [-10.5, -20], [-5, -25], [2, -31], [1, -36.5], [9, -41], [14, -46], [-20, -53]]),
      item: { 2: [-20.5, -33] },
    },
    route: { sheds: [23, -59], maize2: [15.5, -94.5] },
  }, {
    // Two ways from the second bend: to the east one lane straight through, and somebody at every few steps of it; to the
    // west, where the lantern hangs, from one opening to the next, 12 m longer, and nobody.
    id: 'c',
    solids: fieldOf([[3, -5, [[-6, -1], [15, 18]]],
      [-8, -15, [[-15, -11], [22, 25]]], [-15, -18, ALL],
      [-18, -26, [[-26, -23], [5, 9]]], [-26, -29, [[-30, -8], [5, 9]]], [-29, -36, [[-13, -10], [5, 9]]],
      [-36, -39, [[-30, -8], [5, 9]]], [-39, -47, [[-26, -23], [5, 9]]], [-47, -50, ALL],
      [-50, -57, [[-21, -17], [-1, 3]]]]),
    dress: [{ use: 'fieldLamps', at: [[-10.7, -7.75], [-22.7, -17.75]] }],
    spots: {
      dormant: placed(0, [[-7.6, -7.3], [-13, -11.5], [3.6, -17.3], [5.9, -23], [8.2, -30], [5.9, -37.5], [8.2, -43], [1, -53], [11, -49.2]]),
      item: { 2: [-11.5, -33] }, weapon: { 0: [12.2, -77.8] },
    },
    route: { sheds: [1, -59], maize2: [15.5, -94.5] },
  }],
  [{ id: 'a' }, {
    // Two straights: along the first row to the west side, and from there one lane north, 40 m of it.
    id: 'b',
    solids: fieldOf([[-96, -104, [[14, 17], [25, 28]]], [-104, -107, ALL],
      [-107, -114, [[-18, -12], [20, 23]]], [-114, -117, [[-18, -12], [0, 30]]], [-117, -125, [[-18, -12], [4, 8]]], [-125, -128, ALL],
      [-128, -136, [[-18, -12], [20, 23]]], [-136, -139, [[-18, 30]]], [-139, -147, [[-18, -12], [8, 12]]], [-147, -150, ALL],
      [-150, -157, [[-4, 0], [20, 23]]]]),
    spots: {
      dormant: placed(13, [[10, -106.3], [-5, -104.8], [-17, -112], [-14.6, -122], [-17, -132], [-14.6, -142], [-2, -153.5], [10, -143], [10, -127.3], [22, -125.7]]),
      item: placed(6, [[21.5, -111], [21.5, -132], [-5, -137.5]]),
    },
    route: { maize2: [15.5, -94.5] },
  }, {
    // A piece in the middle has been mown, and a rick of straw stands in it: across it, past those who stand there, or
    // round it, 9 m longer, and nobody.
    id: 'c',
    solids: [...fieldOf([[-96, -104, [[14, 17], [25, 28]]], [-104, -107, ALL],
      [-107, -114, [[-2, 2], [14, 17]]], [-114, -117, [[-30, 17]]],
      [-117, -125, [[-10, 8], [14, 17]]], [-125, -128, [[-10, 8], [14, 17]]], [-128, -136, [[-10, 8], [14, 17]]], [-136, -139, ALL],
      [-139, -147, [[-19, -15], [-28, -25]]], [-147, -150, ALL],
      [-150, -157, [[-2, 2], [20, 23]]]]), { r: [-3, -128, 2, -124.5], h: 3.2, kind: 'out', look: 'straw' }],
    spots: {
      dormant: placed(13, [[8, -106.2], [24, -104.8], [5, -117.6], [-6, -119.5], [4.5, -126], [-7, -127.5], [-2, -133.5], [-17, -143], [-10, -149.3], [0, -153.5]]),
      item: placed(6, [[26.5, -100], [-26.5, -143], [3, -137.5]]),
    },
    route: { maize2: [15.5, -94.5] },
  }],
];

/** Where the audience stands. */
const SEATS = [
  // in the middle aisle and on the benches, between the way in and the table
  [-2.2, -356.4], [-4.9, -360.4], [-10.8, -355.6], [-9, -359.1], [2.6, -358.6], [4.4, -362.2], [-17.6, -358.4], [13.2, -363.8],
  // round the table
  [-8.6, -367.4], [1.8, -367.6],
  // between the two banks of cobs
  [-12.2, -373.2], [-3.4, -374.8], [5.4, -373.2], [13.4, -374.8],
  // the front row, under the sheet
  [12.6, -379.8], [3.2, -377.7], [-5.6, -379.8], [-12.4, -377.7],
];

export const LEVEL = {
  id: 'c2', bounds: { minX: -30, maxX: 30, minZ: -399, maxZ: 26 }, sectorLength: 46, drawDistance: 130,
  start: { x: 2, z: 13, yaw: 0.35 },
  route: [
    { id: 'bus', x: 2, z: 13, zh: '13路车', en: 'Route 13' },
    { id: 'track', x: -3.5, z: 1 },
    { id: 'sheds', x: 0, z: -59, zh: '大棚', en: 'Greenhouses' },
    { id: 'maize2', x: -5, z: -94.5, zh: '玉米地', en: 'Maize field' },
    { id: 'slab', x: -2, z: -167, zh: '渠上的石板', en: 'Canal slab' },
    { id: 'stationS', x: -5, z: -184 },
    { id: 'station', x: 0, z: -194, zh: '农机站', en: 'Farm machine station' },
    { id: 'stationN', x: 5, z: -204 },
    { id: 'dyke', x: 5, z: -233, zh: '鱼塘埂', en: 'Pond dyke' },
    { id: 'dyke2', x: -11, z: -247 },
    { id: 'dyke3', x: 5, z: -268 },
    { id: 'dyke4', x: -11, z: -291 },
    { id: 'village', x: 5, z: -328, zh: '柳湾村口', en: 'Willow Bend' },
    { id: 'ground', x: -4, z: -352.5, zh: '晒谷场', en: 'Threshing ground' },
    { id: 'projector', x: -5, z: -366, zh: '放映机', en: 'the projector' },
    { id: 'gap', x: -11.5, z: -371.8 },
    { id: 'gapE', x: 19, z: -376.2 },
    { id: 'door', x: -17, z: -382.6, zh: '仓库门', en: 'Storehouse door' },
    { id: 'end', x: -17, z: -391, zh: '柳湾仓库', en: 'Willow Bend storehouse' },
  ],
  zones: [
    { id: 'road', r: [-30, 3, 30, 22], zh: '县道', en: 'County road', mood: 'open' },
    { id: 'maize1', r: [-30, -57, 30, 3], zh: '玉米地', en: 'Maize field', mood: 'tight' },
    { id: 'sheds', r: [-30, -93, 30, -57], zh: '大棚', en: 'Greenhouses', mood: 'tight' },
    { id: 'maize2', r: [-30, -160, 30, -93], zh: '玉米地深处', en: 'Deep in the maize', mood: 'tight' },
    { id: 'canal', r: [-30, -175, 30, -160], zh: '水渠', en: 'The canal', mood: 'open' },
    { id: 'stationYard', r: [-24, -186.5, 12, -175], zh: '农机站院子', en: 'Station yard', mood: 'open' },
    { id: 'station', r: [-11.5, -201.5, 11.5, -186.5], zh: '农机站', en: 'Farm machine station', mood: 'safe' },
    { id: 'dyke', r: [-30, -323, 30, -201.5], zh: '鱼塘埂', en: 'Pond dyke', mood: 'open' },
    { id: 'village', r: [-30, -351, 30, -323], zh: '柳湾村口', en: 'Willow Bend', mood: 'tight' },
    { id: 'ground', r: [-30, -384.7, 30, -351], zh: '晒谷场', en: 'Threshing ground', mood: 'hold' },
    { id: 'store', r: [-24, -397, -8, -384.7], zh: '柳湾仓库', en: 'Willow Bend storehouse', mood: 'safe' },
  ],
  solids, forms: FORMS,
  doors: [
    { id: 'shutterS', r: [-7, -186.9, -3, -186.6], h: 3, kind: 'shutter', chain: { at: [-2.5, -187], stand: [-2.5, -187.9] } },
    { id: 'shutterN', r: [3, -201.9, 7, -201.6], h: 3, kind: 'shutter', chain: { at: [2.5, -201.5], stand: [2.5, -200.6] } },
    { id: 'storeDoor', r: [-19, -384.85, -15, -384.55], h: 3, kind: 'shutter', chain: { at: [-14.4, -385.2], stand: [-14.4, -386.3] } },
  ],
  props: [{ use: 'routeBus', x: 14, z: 8.4, ry: 90, ditch: { x: 14.2, y: -0.28, z: 7.75, turn: 0.09, lean: -0.17, nose: -0.05 } }],
  dress, fuses: [],
  lamps: [{ x: -8, z: -60.84, zone: 'sheds', arm: 's' }, { x: 3, z: -75.16, zone: 'sheds', arm: 'n' }, { x: 11.8, z: -179, zone: 'stationYard', arm: 'w' }, { x: 2.2, z: -330, zone: 'village', arm: 'e' }],
  spots: {
    // Backs on the road: they all stand with their faces to the sheet. The first three stand there in every run
    // (director.standers.sure): they are the first anybody sees of it. None may lie in sight of the bus: nothing is
    // made where somebody sees it. The last four are on the dyke's first leg: they walk (film.walk below).
    dormant: [[1.6, -7.3], [6, -11], [-6, -22], [8, -32], [-20, -33], [-10, -43], [14, -44], [0, -53], [-23, -53],
      [-2.5, -68], [8.5, -77], [3.5, -86], [-13.5, -77],
      [-5, -100], [15, -100], [8, -110], [-18, -110], [-12.5, -121], [2, -132], [-24.5, -132], [-10, -143], [13.5, -143], [0, -153.5],
      [2.9, -215.5], [3.7, -219], [3, -223], [3.6, -227.2]],
    item: [{ at: [6, 12], tier: 'sure', kind: 'ammo' }, { at: [16.5, -2], tier: 'luck' }, { at: [-20.5, -33], tier: 'luck' }, { at: [19.5, -70], tier: 'luck' }, { at: [8.5, -65], tier: 'sure', kind: 'ammo' }, { at: [-18.5, -88], tier: 'need' },
      { at: [25.5, -111], tier: 'luck' }, { at: [23.5, -132], tier: 'luck' }, { at: [3, -137.5], tier: 'sure', kind: 'ammo' },
      { at: [-8, -198], tier: 'sure', kind: 'box' }, { at: [14, -333], tier: 'need' },
      // Where every way through the chapter is one way, there is ammunition on it: from chain to chain in the station, and in the
      // way in to the threshing ground. Nobody is to stand there without; and what they bring is enough for it.
      { at: [1.2, -197], tier: 'sure', kind: 'ammo' }, { at: [-1.6, -344.4], tier: 'sure', kind: 'ammo' }],
    weapon: [{ at: [17.4, -77.8], pick: ['rifle'] }],
    drum: [[10, -185], [-25.5, -371.5], [25.5, -365]],
    entry: [{ at: [-18, -181], zone: 'stationYard' }, { at: [14, -333], zone: 'village' }, { at: [-25.5, -366], zone: 'ground' }, { at: [25.5, -360.5], zone: 'ground' }, { at: [25.5, -373.5], zone: 'ground' }],
  },
  checkpoints: [
    { id: 'start', at: [2, 13], zh: '13路车', en: 'Route 13', spawn: [[2, 13], [-0.5, 14.5], [4.5, 14.5], [2, 16]] },
    { id: 'station', at: [2.5, -194], shut: 'shutterS', zh: '农机站', en: 'Farm machine station', spawn: [[2, -192], [-1, -193], [5, -193], [2, -195]] },
    { id: 'village', at: [1, -342.5], zh: '柳湾村口', en: 'Willow Bend', spawn: [[3, -342], [5, -341], [5, -343], [1, -341.5]] },
  ],
  passage: { south: 'shutterS', north: 'shutterN', z: -186.5 },
  // Where one works: at the set that feeds the cable, and at the machine. What it does is the film's (below).
  events: [{ id: 'gen', kind: 'gen', at: [9.6, -181] }, { id: 'show', kind: 'show', at: [-4.5, -366.2] }],
  // None of the journey's own three. Nobody comes on this road by the director's clock: it says nothing until it is asked.
  specials: [],
  director: {
    quiet: { length: [1e6, 1e6], afterShutter: [1e6, 1e6], dwell: 1e6 },
    dread: { length: [5, 9], every: [1e6, 1e6], pass: 0 },
    lull: { length: [4, 7] },
    tide: { firstAfter: { metres: 0, clock: 0 }, endAwake: 2, spitterFrom: 9, exploderFrom: 9, squad: { pulse: 8 }, solo: { pulse: 3 } },
    standers: { max: 10, sure: 3 },
  },
  // From the machine it is 80 m round the banks to the storehouse's chain, from the seats up to 99, from the yard in the
  // east 114: with the shared 72 m whoever came from there after the end stood before the cobs.
  reach: 95,
  mind: [-4.5, -366.2],
  // The ground as the film knows it (src/campaign/film.js, with the numbers of CONFIG.campaign.film).
  //   sheet    where it hangs, and half its width            line     z of the way in to the threshing ground
  //   seats    where the audience stands                      yard     z of the way in to the generator's yard
  //   tins     where the new reel may lie, one of them        can      where the fuel stands
  //   door     the storehouse's, which opens at the end       fed      the zone whose lamps hang on the generator
  //   floor    the ground itself, [x0, z0, x1, z1], within its walls
  //   metres   of the way: the darks of the road, the metre beyond which none begins (`until`), the one at which
  //            the audience is seated (`seats`), the breaks of the last reel, and the one at which whoever minds
  //            the machine leaves it (`keeper`)
  //   walk     who walks along the dyke to the film (src/campaign/filmwalk.js): those of spots.dormant from the one with
  //            the number `from` on, `least` of them in every run; they set out as `door` rises. `ground`: where they
  //            may set a foot, leg and cross way laid over each other at the corners; `way`: their line, a good metre
  //            from the edge that is at their left hand all along, so that the other side is free; `stands`: where each
  //            arrives
  film: {
    sheet: { x: -4.3, z: -380.6, half: 6.8 },
    seats: SEATS,
    line: -351.5, yard: -174.5, floor: [-21.6, -384.2, 21.6, -351.6],
    can: [-20, -181], tins: [[-26.5, -363], [26.5, -357]],
    way: LAMPS,     // the lamps from the machine to the storehouse: at each opening of the banks, and at the sheet's west end
    door: 'storeDoor', fed: 'stationYard',
    posts: { left: [-20.3, -387.4], right: [-12.9, -382.2] },     // who holds the storehouse's door until the player is in: one in the room, one before it on the side they all come by
    walk: {
      from: 23, least: 3, door: 'shutterN',
      ground: [[2, -236, 8, -202], [-14, -236, 8, -230], [-14, -259, -8, -230], [-14, -259, 8, -253], [2, -282, 8, -253],
        [-14, -282, 8, -276], [-14, -305, -8, -276], [-14, -305, 8, -299], [2, -323, 8, -299]],
      way: [[3.2, -212], [3.2, -231.3], [-12.7, -231.3], [-12.7, -257.7], [3.2, -257.7], [3.2, -277.3], [-12.7, -277.3], [-12.7, -303.7], [3.2, -303.7]],
      stands: [[3.6, -309], [6.4, -312.5], [3.8, -316], [6.2, -319.5]],
    },
    metres: { darks: [45, 125, 190, 314, 388], until: 418, seats: 437, breaks: [500, 524, 542], keeper: 522 },
  },
  lint: { sightMax: 80 },
};
