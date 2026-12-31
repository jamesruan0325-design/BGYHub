// Chapter 1, 老街 / Old Street: version 2 of the layout (milestones 1 and 2), from the repair shop
// to the waiting hall of the bus station. Plain data, edited by hand; src/campaign/level.js says
// what every field means, compiles it for the game and holds the lint that every edit must pass:
//
//   node tools/level-view.mjs c1-oldstreet      prints the top view and the lint's numbers
//   npm test                                    fails when the lint fails
//
// Metres. +X is east, +Z is south; the squad travels north, toward -Z. A rectangle is
// [x0, z0, x1, z1] with x0 < x1 and z0 < z1. The rule every solid obeys: the gap between two
// solids is 0 or at least 3 m, because the path grid and the big infected need 3 m to pass.
//
// The chapter has a second form, version 3: the same street with the bus yard 发车场 behind the
// waiting hall, where the chapter ends (CONFIG.campaign.yard says which form a run plays).
// It is written at the foot of this file as what it adds to LEVEL and what it takes away:
//
//   node tools/level-view.mjs c1-oldstreet --yard     prints and checks that form

export const LEVEL = {
  id: 'c1-oldstreet',
  bounds: { minX: -30, maxX: 30, minZ: -288, maxZ: 20 },
  sectorLength: 44,          // the strip is drawn in 7 sectors of 44 m, counted from the start (10 with the bus yard)
  drawDistance: 130,         // farther sectors are hidden; 130 m because the river is seen across
  // The first view looks at the table the room's gun lies on, half a right angle to the right of the
  // shutter: the first objective is what lies on the tables, and its mark stands on that gun (owner's
  // decisions E-5 and E-10). Looking straight at the shutter, the gun was outside an upright phone's view
  // and under the right thumb's buttons on a phone held sideways. test/campaign-level.test.js holds the
  // view to the gun's spot.
  start: { x: 0, z: 13, yaw: -Math.PI / 4 },

  // The way through, in order: the objective line, the test bot, and "ahead / behind" for the
  // director. A point with a name is announced. An optional point is a place to visit, not a
  // step of the way, and is left out of the leg lengths.
  route: [
    { id: 'shelterA', x: 0, z: 13, zh: '红星汽修（出发）', en: 'Red Star Auto (start)' },
    { id: 'shutterA', x: 0, z: 5 },
    { id: 'arch', x: 0, z: -61, zh: '镇口牌坊', en: 'Town arch' },
    { id: 'clinic', x: -3, z: -97, zh: '卫生所', en: 'Clinic', optional: true },
    { id: 'marketIn', x: 9, z: -122, zh: '农贸市场', en: 'Wet market' },
    { id: 'marketOut', x: 18, z: -161.5 },
    { id: 'bridgeS', x: 0, z: -168, zh: '石桥', en: 'Stone bridge' },
    { id: 'bridgeN', x: 0, z: -202 },
    { id: 'gate', x: 0, z: -230, zh: '检查站伸缩门', en: 'Checkpoint gate' },
    { id: 'plaza', x: 0, z: -250, zh: '站前广场', en: 'Station forecourt' },
    { id: 'shutterB', x: 0, z: -268 },
    { id: 'shelterB', x: 0, z: -277, zh: '候车室（安置点）', en: 'Waiting hall (shelter)' },
  ],

  // Where the squad is. A point in two zones belongs to the smaller one, so a place inside a
  // bigger place needs no cutting up. mood: 'safe' (a shelter: the director rests), 'open',
  // 'tight' (smaller tides) or 'hold' (an event's ground). rush: a quiet spell ends here.
  zones: [
    { id: 'shelterA', r: [-6.5, 7.5, 6.5, 18.5], zh: '红星汽修', en: 'Red Star Auto', mood: 'safe' },
    { id: 'road', r: [-26, -60, 26, 7.5], zh: '县道', en: 'County road', mood: 'open' },
    { id: 'quarantine', r: [-12.5, -75.2, 12.5, -48.8], zh: '镇口封控', en: 'Quarantine line', mood: 'tight', rush: true },
    { id: 'oldstreet', r: [-28, -130, 21, -62], zh: '老街', en: 'Old Street', mood: 'tight' },
    { id: 'market', r: [5, -160, 30, -118], zh: '农贸市场', en: 'Wet market', mood: 'open', rush: true },
    { id: 'riverlane', r: [-12, -169, 30, -160], zh: '沿河巷', en: 'River lane', mood: 'open' },
    { id: 'bridge', r: [-4.4, -201, 4.4, -169], zh: '石桥', en: 'Stone bridge', mood: 'tight', rush: true },
    { id: 'checkpoint', r: [-26, -233, 26, -201], zh: '检查站', en: 'Checkpoint', mood: 'hold' },
    { id: 'forecourt', r: [-28, -270.5, 20.5, -233], zh: '站前广场', en: 'Station forecourt', mood: 'open' },
    { id: 'shelterB', r: [-10.5, -284.5, 10.5, -270.5], zh: '候车室', en: 'Waiting hall', mood: 'safe' },
  ],

  // Everything that stands and stops a body. h is the height in metres: under 1.7 m the eye
  // sees over it. kind: 'out' (ground nobody enters: closed fronts, plots behind walls),
  // 'wall' (a thin wall), 'building', 'stall' (a counter, a bench), 'rail', 'water'.
  solids: [
    // ---- 红星汽修 Red Star Auto, the start shelter: the room is x -6.5..6.5, z 7.5..18.5 ----
    { r: [-30, 19, 30, 20], h: 4, kind: 'out' },                  // the bank behind the shop: the south edge of the map
    { r: [-7, 18.5, 7, 19], h: 4, kind: 'wall', look: 'shopWall' },                 // shop, back wall
    { r: [-7, 7, -6.5, 18.5], h: 4, kind: 'wall', look: 'shopWall' },               // shop, west wall
    { r: [6.5, 7, 7, 18.5], h: 4, kind: 'wall', look: 'shopWall' },                 // shop, east wall
    { r: [-7, 7, -2, 7.5], h: 4, kind: 'wall', look: 'shopWall' },                  // shop front, west of the shutter
    { r: [2, 7, 7, 7.5], h: 4, kind: 'wall', look: 'shopWall' },                    // shop front, east of the shutter
    { r: [-6.5, 17.3, -3, 18.5], h: 0.9, kind: 'stall', look: 'workbench' },         // workbench along the back wall
    { r: [4.7, 10.5, 6.5, 14.9], h: 1.0, kind: 'stall', look: 'carOnBlocks' },         // car on blocks against the east wall
    { r: [-30, 0, -12.5, 19], h: 3, kind: 'out' },                // closed plots west of the shop's apron
    { r: [12.5, 0, 30, 19], h: 3, kind: 'out' },                  // closed plots east of the shop's apron
    { r: [-12.5, 7, -7, 19], h: 3, kind: 'out' },                 // the shop's west neighbour, shut
    { r: [7, 7, 12.5, 19], h: 3, kind: 'out' },                   // the shop's east neighbour, shut

    // ---- the county road, z -60..0: the road is x -12.5..12.5, with a yard on each side ----
    { r: [-30, -60, -26, 0], h: 3, kind: 'out' },                 // fields behind the west roadside: the map's edge
    { r: [-26, -60, -12.5, -38], h: 3, kind: 'out' },             // west roadside, north of the west yard
    { r: [-26, -24, -12.5, 0], h: 3, kind: 'out' },               // west roadside, south of the west yard
    { r: [-13, -38, -12.5, -32.5], h: 2.2, kind: 'wall' },        // west yard wall, north of its 3 m gap
    { r: [-13, -29.5, -12.5, -24], h: 2.2, kind: 'wall' },        // west yard wall, south of its 3 m gap
    { r: [26, -60, 30, 0], h: 3, kind: 'out' },                   // fields behind the east roadside: the map's edge
    { r: [12.5, -44, 26, 0], h: 3, kind: 'out' },                 // east roadside, south of the east yard
    { r: [12.5, -60, 26, -56], h: 3, kind: 'out' },               // east roadside, north of the east yard
    { r: [12.5, -56, 13, -51.5], h: 2.2, kind: 'wall' },          // east yard wall, north of its 3 m gap
    { r: [12.5, -48.5, 13, -44], h: 2.2, kind: 'wall' },          // east yard wall, south of its 3 m gap

    // ---- 牌坊, the town arch, z -62..-60: the opening is x -7..7 and 6 m high ----
    { r: [-30, -62, -7, -60], h: 6, kind: 'wall', look: 'townWall' },               // arch, west pier and the wall beside it
    { r: [7, -62, 30, -60], h: 6, kind: 'wall', look: 'townWall' },                 // arch, east pier and the wall beside it

    // ---- 老街 Old Street, z -130..-62: the street is x -5..5, rows 12 m deep, alleys 3 m, back lanes 4 m ----
    { r: [-17, -83, -5, -62], h: 7, kind: 'building' },           // west row, from the arch to the first alley
    { r: [-17, -91.5, -5, -86], h: 7, kind: 'building' },         // west row, between the first alley and the clinic
    { r: [-17, -92, -5, -91.5], h: 7, kind: 'wall', look: 'clinicWall' },             // 卫生所 clinic (room x -16.5..-5.5, z -102..-92), south wall
    { r: [-17, -102, -16.5, -92], h: 7, kind: 'wall', look: 'clinicWall' },           // clinic, back wall
    { r: [-17, -102.5, -5, -102], h: 7, kind: 'wall', look: 'clinicWall' },           // clinic, north wall
    { r: [-5.5, -95.5, -5, -92], h: 7, kind: 'wall', look: 'clinicWall' },            // clinic front, south of its 3 m door
    { r: [-5.5, -102, -5, -98.5], h: 7, kind: 'wall', look: 'clinicWall' },           // clinic front, north of its 3 m door
    { r: [-16.5, -101.5, -12, -100.5], h: 1.0, kind: 'stall', look: 'clinicCounter' },   // clinic counter, along the north wall
    { r: [-17, -107, -5, -102.5], h: 7, kind: 'building' },       // west row, between the clinic and the second alley
    { r: [-17, -130, -5, -110], h: 7, kind: 'building' },         // west row, from the second alley to the container wall
    { r: [5, -83, 17, -62], h: 7, kind: 'building' },             // east row, from the arch to the first alley
    { r: [5, -107, 17, -86], h: 7, kind: 'building' },            // east row, between the two alleys
    { r: [5, -118, 17, -110], h: 7, kind: 'building' },           // east row, from the second alley to the market forecourt
    { r: [-30, -92, -21, -62], h: 3, kind: 'out' },               // behind the west back lane, south of the dead-end yard
    { r: [-30, -100, -28, -92], h: 3, kind: 'out' },              // the dead-end yard's back wall (yard x -28..-21, z -100..-92)
    { r: [-30, -130, -21, -100], h: 3, kind: 'out' },             // behind the west back lane, north of the dead-end yard
    { r: [21, -118, 30, -62], h: 3, kind: 'out' },                // behind the east back lane
    { r: [-30, -160, 7, -130], h: 5.2, kind: 'out', look: 'containerWall' },             // stacked containers across the street, and the sealed quarter behind them
    { r: [5, -130, 7, -126], h: 5.2, kind: 'out', look: 'stack' },               // the container wall's end, at the market's corner

    // ---- 农贸市场 wet market: forecourt x 5..30, z -126..-118; hall x 7..29, z -158..-126 ----
    { r: [29, -160, 30, -126], h: 5, kind: 'wall', look: 'marketWall' },              // market hall, east wall
    { r: [7, -160, 16, -158], h: 5, kind: 'wall', look: 'marketWall' },               // market hall, north wall west of the 4 m door
    { r: [20, -160, 29, -158], h: 5, kind: 'wall', look: 'marketWall' },              // market hall, north wall east of the 4 m door
    { r: [17, -125, 21, -122], h: 2.8, kind: 'building', look: 'kiosk' },        // 公平秤 weighing booth: it closes the view down the east back lane
    { r: [10.25, -137, 11.75, -131], h: 1.0, kind: 'stall' },     // counter, row 1 (west), south
    { r: [10.25, -146, 11.75, -140], h: 1.0, kind: 'stall' },     // counter, row 1, middle
    { r: [10.25, -155, 11.75, -149], h: 1.0, kind: 'stall' },     // counter, row 1, north
    { r: [14.75, -137, 16.25, -131], h: 1.0, kind: 'stall' },     // counter, row 2, south
    { r: [14.75, -146, 16.25, -140], h: 1.0, kind: 'stall' },     // counter, row 2, middle
    { r: [14.75, -155, 16.25, -149], h: 1.0, kind: 'stall' },     // counter, row 2, north
    { r: [19.25, -137, 20.75, -131], h: 1.0, kind: 'stall' },     // counter, row 3, south
    { r: [19.25, -146, 20.75, -140], h: 1.0, kind: 'stall' },     // counter, row 3, middle; the rifle lies at its north end
    { r: [19.25, -155, 20.75, -149], h: 1.0, kind: 'stall' },     // counter, row 3, north
    { r: [23.75, -137, 25.25, -131], h: 1.0, kind: 'stall' },     // counter, row 4 (east), south
    { r: [23.75, -146, 25.25, -140], h: 1.0, kind: 'stall' },     // counter, row 4, middle
    { r: [23.75, -155, 25.25, -149], h: 1.0, kind: 'stall' },     // counter, row 4, north

    // ---- the river lane, x -12..30, z -168.5..-160 ----
    { r: [-30, -170, -12, -160], h: 3, kind: 'out' },             // the lane's closed west end
    { r: [-12, -169, -4.4, -168.5], h: 1.0, kind: 'rail' },       // river rail, west of the bridge
    { r: [4.4, -169, 30, -168.5], h: 1.0, kind: 'rail' },         // river rail, east of the bridge

    // ---- 石桥, the stone bridge: the deck is x -4..4, z -201..-169 ----
    { r: [-30, -201, -4.4, -169], h: 0.2, kind: 'water' },        // the river, west of the bridge
    { r: [4.4, -201, 30, -169], h: 0.2, kind: 'water' },          // the river, east of the bridge
    { r: [-4.4, -201, -4, -169], h: 1.0, kind: 'rail' },          // bridge parapet, west
    { r: [4, -201, 4.4, -169], h: 1.0, kind: 'rail' },            // bridge parapet, east

    // ---- 检查站 checkpoint: the ground is x -14.5..14.5, z -232..-201, with a yard on each side ----
    { r: [-14.5, -201.5, -4.4, -201], h: 1.0, kind: 'rail' },     // north bank rail, west of the bridge
    { r: [4.4, -201.5, 14.5, -201], h: 1.0, kind: 'rail' },       // north bank rail, east of the bridge
    { r: [-30, -232, -26, -201], h: 3, kind: 'out' },             // the map's west edge
    { r: [-26, -214, -14.5, -201], h: 3, kind: 'out' },           // west side, south of the west yard
    { r: [-26, -232, -14.5, -226], h: 3, kind: 'out' },           // west side, north of the west yard
    { r: [-15, -226, -14.5, -221.5], h: 2.2, kind: 'wall' },      // west yard fence, north of its 3 m gap
    { r: [-15, -218.5, -14.5, -214], h: 2.2, kind: 'wall' },      // west yard fence, south of its 3 m gap
    { r: [26, -232, 30, -201], h: 3, kind: 'out' },               // the map's east edge
    { r: [14.5, -204, 26, -201], h: 3, kind: 'out' },             // east side, south of the east yard
    { r: [14.5, -232, 26, -214], h: 3, kind: 'out' },             // east side, north of the east yard
    { r: [14.5, -214, 15, -210.5], h: 2.2, kind: 'wall' },        // east yard fence, north of its 3 m gap
    { r: [14.5, -207.5, 15, -204], h: 2.2, kind: 'wall' },        // east yard fence, south of its 3 m gap
    { r: [-14.5, -212, -10.5, -208], h: 2.6, kind: 'building', look: 'tent' },  // tent against the west fence
    { r: [10.5, -224, 14.5, -220], h: 2.6, kind: 'building', look: 'booth' },    // tent against the east fence
    { r: [-30, -233, -4, -232], h: 2.4, kind: 'wall', look: 'gateWall' },           // gate wall, west of the gate (the gate itself is a door)
    { r: [4, -233, 30, -232], h: 2.4, kind: 'wall', look: 'gateWall' },             // gate wall, east of the gate

    // ---- the station forecourt, x -20.5..20.5, z -270..-233, with a yard on its west side ----
    { r: [-30, -270, -28, -233], h: 3, kind: 'out' },             // the map's west edge
    { r: [-28, -250, -20.5, -233], h: 3, kind: 'out' },           // west side, south of the west yard
    { r: [-28, -270, -20.5, -262], h: 3, kind: 'out' },           // west side, north of the west yard
    { r: [-21, -262, -20.5, -257.5], h: 2.2, kind: 'wall' },      // west yard wall, north of its 3 m gap
    { r: [-21, -254.5, -20.5, -250], h: 2.2, kind: 'wall' },      // west yard wall, south of its 3 m gap
    { r: [20.5, -270, 30, -233], h: 3, kind: 'out' },             // the forecourt's closed east side
    { r: [-15, -266, -12, -263], h: 2.8, kind: 'building', look: 'kiosk' },      // ticket kiosk
    { r: [-3, -252.5, 3, -252], h: 2.4, kind: 'wall', look: 'noticeWall' },           // 宣传栏 notice wall: it closes the view from the gate to the hall door

    // ---- 候车室 waiting hall, the end shelter: the room is x -10.5..10.5, z -284.5..-270.5 ----
    { r: [-11, -270.5, -2, -270], h: 5, kind: 'wall', look: 'hallWall' },           // hall front, west of the shutter
    { r: [2, -270.5, 11, -270], h: 5, kind: 'wall', look: 'hallWall' },             // hall front, east of the shutter
    { r: [-11, -285, -10.5, -270.5], h: 5, kind: 'wall', look: 'hallWall' },        // hall, west wall
    { r: [10.5, -285, 11, -270.5], h: 5, kind: 'wall', look: 'hallWall' },          // hall, east wall
    { r: [-11, -285, 11, -284.5], h: 5, kind: 'wall', look: 'hallWall' },           // hall, back wall
    { r: [-8, -281, -3, -280], h: 0.6, kind: 'stall', look: 'seats' },           // bench row, west
    { r: [3, -281, 8, -280], h: 0.6, kind: 'stall', look: 'seats' },             // bench row, east
    { r: [-30, -288, -11, -270], h: 3, kind: 'out' },             // beside the hall, west
    { r: [11, -288, 30, -270], h: 3, kind: 'out' },               // beside the hall, east
    { r: [-11, -288, 11, -285], h: 3, kind: 'out' },              // behind the hall: the north edge of the map
  ],

  // Doors: solids that the rules take away. A 'shutter' is one sheet, down or up. A 'gate' draws
  // back from its middle in `steps` equal steps.
  doors: [
    // A shutter's hand chain hangs inside the shelter, beside the opening: `chain.at` is the chain
    // and `chain.stand` where a person stands to pull it.
    { id: 'shutterA', r: [-2, 7.1, 2, 7.4], h: 3, kind: 'shutter', chain: { at: [2.5, 7.5], stand: [2.5, 8.4] } },       // the repair shop's roller shutter, 4 m
    { id: 'gate', r: [-4, -232.8, 4, -232.2], h: 1.8, kind: 'gate', steps: 4 },    // 伸缩门, the checkpoint's retractable gate, 8 m
    { id: 'shutterB', r: [-2, -270.4, 2, -270.1], h: 3, kind: 'shutter', chain: { at: [2.5, -270.5], stand: [2.5, -271.4] } },   // the waiting hall's roller shutter, 4 m
  ],

  // Things built by the prop builders of src/world.js, each with the builder's own collider.
  // ry is where the prop's nose points, in degrees: 0 north (its long side lies along z),
  // 90 east (its long side lies along x). A barrier line takes axis 'x' or 'z' instead.
  props: [
    // the county road
    { use: 'carWreck', x: -3.5, z: -10, ry: 0 },                  // car left in the west lane
    { use: 'carWreck', x: 3.6, z: -17, ry: 0 },                   // car left in the east lane
    { use: 'barrierLine', x: 9.2, z: -21, axis: 'z' },            // low barrier along the east verge
    { use: 'carWreck', x: -8.4, z: -27, ry: 0 },                  // car on the west verge, by the west yard's gap
    { use: 'pickupWreck', x: 2.2, z: -34, ry: 0 },                // pickup truck in the middle of the road
    { use: 'carWreck', x: -3.8, z: -43, ry: 0 },                  // car before the quarantine line
    { use: 'carWreck', x: 7.6, z: -46, ry: 0 },                   // car by the east yard's gap
    // 镇口封控, the quarantine line: three single lanes, 12.8 m, 3.94 m and 3.94 m wide
    { use: 'container12', x: -6.405, z: -50, ry: 90 },            // 12 m container across the west of the road
    { use: 'container6', x: 1.97, z: -66, ry: 90 },               // 6 m container from the east row, just inside the arch
    { use: 'container6', x: -1.97, z: -74, ry: 90 },              // 6 m container from the west row, 8 m on
    // Old Street
    { use: 'barrierLine', x: 1.9, z: -90, axis: 'x' },            // low barrier across the east of the street
    { use: 'carWreck', x: 4.1, z: -104, ry: 0 },                  // car against the east row
    { use: 'barrierLine', x: -1.9, z: -116, axis: 'x' },          // low barrier across the west of the street
    // the stone bridge
    { use: 'carWreck', x: -3.1, z: -186, ry: 0 },                 // car abandoned on the bridge, against the west parapet
    // the checkpoint
    { use: 'barrierLine', x: -3, z: -208, axis: 'x' },            // low barrier, first of the slalom
    { use: 'barrierLine', x: 3, z: -217, axis: 'x' },             // low barrier, second
    { use: 'barrierLine', x: -3, z: -226, axis: 'x' },            // low barrier, third, before the gate
    // the station forecourt
    { use: 'carWreck', x: 16.5, z: -240, ry: 0 },                 // car by the east side
    { use: 'busWreck', x: -9.5, z: -247, ry: 0 },                 // dead bus, west
    { use: 'busWreck', x: 10.5, z: -256, ry: 0 },                 // dead bus, east
  ],

  // Signs, banners, tables, roofs, the fronts of the shop-houses: things with no collider, each
  // read by the builder its `use` names (src/campaign/dress.js). `face` is the way a thing looks:
  // 'n', 'e', 's' or 'w'. A sign's (x, z) lies on the face of the wall it hangs on and y is its
  // middle; atlas 'arena' takes a region of the petrol station's signs (src/world.js), any other
  // sign one of the town's own (src/campaign/signs.js).
  dress: [
    // ---- the ground: what a place is paved with. Where two overlap, the earlier lies on top ----
    { use: 'paving', r: [-6.5, 7.5, 6.5, 18.5], tint: 0x8c8e88, tile: 3 },          // the repair shop's floor
    { use: 'paving', r: [-16.5, -102, -5.5, -92], tint: 0xa9aea8, tile: 2 },        // the clinic's floor
    { use: 'paving', r: [-10.5, -284.5, 10.5, -270.5], tint: 0x8f9a8c, tile: 2 },   // the waiting hall's floor
    { use: 'paving', r: [-8, -62, 8, 7], tint: 0x4d5054, tile: 6 },                 // the county road's tarmac
    { use: 'paving', r: [-5, -130, 5, -62], tint: 0x8d8678, tile: 2 },              // Old Street's flagstones
    { use: 'paving', r: [5, -160, 30, -118], tint: 0x6d736f, tile: 3 },             // the market's wet concrete
    { use: 'paving', r: [-12, -168.5, 30, -160], tint: 0x8d8678, tile: 2 },         // the river lane
    { use: 'paving', r: [-4, -201, 4, -169], tint: 0x9a968a, tile: 2 },             // the bridge's stone deck
    { use: 'paving', r: [-14.5, -232, 14.5, -201], tint: 0x55585b, tile: 6 },       // the checkpoint's tarmac
    { use: 'paving', r: [-20.5, -270, 20.5, -233], tint: 0x7c7f7c, tile: 3 },       // the forecourt's slabs
    { use: 'roadLine', x: 0, z0: -46, z1: -2, every: 7 },                           // the road's centre line

    // ---- 红星汽修 Red Star Auto, shelter A ----
    { use: 'roof', r: [-7.2, 6.8, 7.2, 19.2], y: 4, tint: 0x8a8880 },
    { use: 'shutterFrame', door: 'shutterA', top: 4, inside: 's', tint: 0xb9b4a2 },
    { use: 'tube', x: 0, z: 12.5, y: 3.86, axis: 'x', len: 1.6 },
    { use: 'sign', id: 'banner', x: -4.25, z: 7.5, y: 2.75, w: 4.2, h: 0.63, face: 's' },       // inside, on the front wall, over the table
    // The register and the flasks. The medicine box on this table is the one that can be taken
    // (spots.item, src/campaign/items.js): a second one painted on would stay when it is gone.
    { use: 'table', x: -5, z: 9.5, face: 's', w: 2.4, d: 0.7, roster: -1.0, thermos: 0.85 },
    { use: 'table', x: 3.5, z: 9.5, face: 's', w: 1.3, d: 0.6 },                                 // where the gun lies
    { use: 'sign', id: 'tools', x: 4.7, z: 7.5, y: 1.95, w: 2.6, h: 1.3, face: 's' },            // the tool board, inside on the front wall
    { use: 'shelves', x: -4.25, z: 18.5, face: 'n', w: 3.2 },                                    // tins and boxes over the workbench
    { use: 'tyres', at: [[6.0, 8.05, 3], [-6.05, 16.4, 2]] },
    { use: 'jack', x: 4.3, z: 10.4, face: 'w' },
    { use: 'sign', id: 'redStar', x: 0, z: 7, y: 3.75, w: 5.6, h: 1.4, face: 'n', board: 0.18, gain: 1.7 },
    { use: 'sign', id: 'plate', x: 3.5, z: 7, y: 2.2, w: 1.8, h: 0.45, face: 'n', board: 0.04 },
    { use: 'sign', atlas: 'arena', id: 'survivors', x: 4.5, z: 7, y: 1.3, w: 4.0, h: 0.5, face: 'n', tint: 0xd8d4c8 },
    { use: 'shopRow', x: -9.75, z: 7, len: 5.5, face: 'n', h: 3, low: true, signs: ['tobacco'] },   // the neighbours, shut
    { use: 'shopRow', x: 9.75, z: 7, len: 5.5, face: 'n', h: 3, low: true, signs: ['general'] },

    // ---- the county road: the power line along its west side ----
    { use: 'pole', x: -13.2, z: -4, axis: 'x' },
    { use: 'pole', x: -13.2, z: -22, axis: 'x', box: true },
    { use: 'pole', x: -13.2, z: -41, axis: 'x' },
    { use: 'pole', x: -13.2, z: -58.5, axis: 'x' },
    { use: 'wires', from: [-13.2, 7.5, -4], to: [-13.2, 7.5, -22], count: 3, sag: 0.7 },
    { use: 'wires', from: [-13.2, 7.5, -22], to: [-13.2, 7.5, -41], count: 3, sag: 0.7 },
    { use: 'wires', from: [-13.2, 7.5, -41], to: [-13.2, 7.5, -58.5], count: 3, sag: 0.7 },
    { use: 'wires', from: [-13.2, 7.5, -4], to: [-7, 4.3, 8], count: 2, sag: 0.4 },              // the shop's own supply

    // ---- 镇口封控, the quarantine line, and 牌坊, the town arch ----
    { use: 'sign', atlas: 'arena', id: 'quarantine', x: -7.7, z: -48.78, y: 1.75, w: 9, h: 1.1, face: 's' },   // left of the container's own number
    { use: 'waterBarriers', x: -6.4, z: -48.4, axis: 'x', count: 6 },
    { use: 'cones', at: [[6.2, -49.6], [8.3, -50.3], [10.4, -49.7]] },
    { use: 'sandbags', x: 2, z: -64.5, len: 4.2, axis: 'x', rows: 2 },
    { use: 'sign', atlas: 'arena', id: 'keepShut', x: -2, z: -72.78, y: 1.5, w: 5.4, h: 0.68, face: 's', tint: 0xd8d4c8 },
    { use: 'arch', x0: -7, x1: 7, z: -61, h: 6 },

    // ---- 老街 Old Street: the fronts of the two rows, the clinic, the wires overhead ----
    { use: 'shopRow', x: -5, z: -72.5, len: 21, face: 'e', h: 7, signs: ['grain', 'tailor', null, 'tea', 'cobbler'] },
    { use: 'shopRow', x: -5, z: -88.75, len: 5.5, face: 'e', h: 7, signs: ['paper'] },
    { use: 'shopRow', x: -5, z: -97, len: 11, face: 'e', h: 7, upperOnly: true },
    { use: 'shopRow', x: -5, z: -104.75, len: 4.5, face: 'e', h: 7, signs: ['photo'] },
    { use: 'shopRow', x: -5, z: -120, len: 20, face: 'e', h: 7, signs: ['hardware', null, 'tobacco', 'farm', null] },
    { use: 'shopRow', x: 5, z: -72.5, len: 21, face: 'w', h: 7, signs: ['noodles', 'corner', null, 'repair', 'general'] },
    { use: 'shopRow', x: 5, z: -96.5, len: 21, face: 'w', h: 7, signs: ['breakfast', null, 'barber', 'fruit', null] },
    { use: 'shopRow', x: 5, z: -114, len: 8, face: 'w', h: 7, signs: ['pharmacy', 'clothes'] },
    { use: 'block', r: [-5.5, -98.5, -5, -95.5], y: 2.7, h: 4.3, tint: 0xc6c8c0 },                // the wall over the clinic's door
    { use: 'sign', id: 'clinic', x: -5, z: -97, y: 3.2, w: 2.9, h: 0.87, face: 'e', board: 0.12, gain: 1.6 },
    { use: 'roof', r: [-16.5, -102, -5.5, -92], y: 3.5, tint: 0xb9bbb4 },                         // the clinic's ceiling
    { use: 'tube', x: -10.5, z: -97, y: 3.38, axis: 'x', len: 1.5, power: 70, reach: 14 },
    { use: 'shelves', x: -14.25, z: -102, face: 's', w: 4.2 },
    { use: 'wallSeats', x: -10, z: -92, face: 'n', len: 3.1 },
    { use: 'sign', id: 'poster', x: -7.6, z: -92, y: 1.9, w: 0.9, h: 0.9, face: 'n' },
    { use: 'wires', from: [-5, 6.4, -70], to: [5, 6.1, -71.5], count: 3 },
    { use: 'wires', from: [-5, 6.0, -80], to: [5, 6.5, -79], count: 2 },
    { use: 'wires', from: [-5, 6.5, -93], to: [5, 6.2, -94.5], count: 3 },
    { use: 'wires', from: [-5, 6.2, -105], to: [5, 6.4, -104], count: 2 },
    { use: 'wires', from: [-5, 6.4, -114.5], to: [5, 6.0, -113.5], count: 3 },
    { use: 'wires', from: [-5, 6.1, -125], to: [5, 5.2, -124], count: 2 },

    // ---- 农贸市场, the wet market ----
    { use: 'marketRoof', r: [7, -158, 29, -126], y: 4.3, posts: [[11, -131.3], [11, -136.7], [11, -140.3], [11, -145.7], [11, -149.3], [11, -154.7], [15.5, -131.3], [15.5, -136.7], [15.5, -140.3], [15.5, -145.7], [15.5, -149.3], [15.5, -154.7], [20, -131.3], [20, -136.7], [20, -140.3], [20, -145.7], [20, -149.3], [20, -154.7], [24.5, -131.3], [24.5, -136.7], [24.5, -140.3], [24.5, -145.7], [24.5, -149.3], [24.5, -154.7]] },
    { use: 'tube', x: 13.25, z: -134, y: 3.5, axis: 'z', len: 1.5, drop: 0.9, power: 80, reach: 18 },
    { use: 'tube', x: 22.25, z: -148, y: 3.5, axis: 'z', len: 1.5, drop: 0.9, power: 80, reach: 18 },
    { use: 'goods', counters: [[10.25, -137, 11.75, -131], [10.25, -146, 11.75, -140], [10.25, -155, 11.75, -149], [14.75, -137, 16.25, -131], [14.75, -146, 16.25, -140], [14.75, -155, 16.25, -149], [19.25, -137, 20.75, -131], [19.25, -146, 20.75, -140], [19.25, -155, 20.75, -149], [23.75, -137, 25.25, -131], [23.75, -146, 25.25, -140], [23.75, -155, 25.25, -149]] },
    { use: 'block', mat: 'paint', r: [7, -126.2, 29, -125.9], y: 4.2, h: 0.5, tint: 0x3f4649 },   // the beam over the market's mouth
    { use: 'sign', id: 'market', x: 12.5, z: -125.9, y: 5.25, w: 6.0, h: 1.29, face: 's', board: 0.14, gain: 1.5 },
    { use: 'sign', id: 'scale', x: 19, z: -122, y: 2.35, w: 2.5, h: 0.71, face: 's', board: 0.08 },
    { use: 'sign', id: 'windowDark', x: 19, z: -122, y: 1.4, w: 1.6, h: 0.9, face: 's', tint: 0xb0b8c0 },
    { use: 'scale', x: 16.4, z: -121.5, face: 's' },

    // ---- 检查站, the checkpoint ----
    { use: 'gateFrame', door: 'gate', top: 2.7 },
    { use: 'controlBox', x: 5.5, z: -230.5, face: 's' },                                          // the gate event's `at`
    { use: 'speaker', x: 9, z: -229, height: 5.5 },                                               // the gate event's `speaker`
    { use: 'sign', id: 'checkpoint', x: 7.7, z: -232, y: 1.75, w: 2.4, h: 0.9, face: 's', board: 0.06 },
    { use: 'sign', id: 'checkpoint', x: 12.5, z: -220, y: 2.05, w: 2.0, h: 0.75, face: 's', board: 0.05 },
    { use: 'sign', id: 'plate', x: -6.4, z: -232, y: 1.85, w: 2.0, h: 0.5, face: 's', board: 0.04 },
    { use: 'sign', atlas: 'arena', id: 'survivors', x: -10.6, z: -232, y: 1.2, w: 4.4, h: 0.55, face: 's', tint: 0xd8d4c8 },
    { use: 'cones', at: [[-7.2, -207.6], [7.3, -216.6], [-7.4, -225.6], [6.6, -209.4]] },

    // ---- the station forecourt ----
    { use: 'sign', id: 'notice0', x: -2.1, z: -252, y: 1.45, w: 1.0, h: 1.45, face: 's', board: 0.03, boardTint: 0x3a2f28 },
    { use: 'sign', id: 'notice1', x: -0.7, z: -252, y: 1.45, w: 1.0, h: 1.45, face: 's', board: 0.03, boardTint: 0x3a2f28 },
    { use: 'sign', id: 'notice2', x: 0.7, z: -252, y: 1.4, w: 1.0, h: 1.45, face: 's', board: 0.03, boardTint: 0x3a2f28 },
    { use: 'sign', id: 'notice3', x: 2.1, z: -252, y: 1.45, w: 1.0, h: 1.45, face: 's', board: 0.03, boardTint: 0x3a2f28 },
    { use: 'sign', id: 'poster', x: 0.4, z: -252.5, y: 1.4, w: 1.2, h: 1.2, face: 'n' },
    { use: 'busStop', x: 19.6, z: -249, face: 'w' },
    { use: 'sign', id: 'ticket', x: -12, z: -264.5, y: 2.2, w: 2.2, h: 0.63, face: 'e' },
    { use: 'sign', id: 'windowDark', x: -12, z: -264.5, y: 1.35, w: 1.5, h: 0.9, face: 'e', tint: 0xb0b8c0 },

    // ---- 候车室, the waiting hall, shelter B ----
    { use: 'roof', r: [-11.3, -285.3, 11.3, -269.7], y: 5, tint: 0x8a8880 },
    { use: 'shutterFrame', door: 'shutterB', top: 5, inside: 'n', tint: 0xc7ba94 },
    { use: 'roofSign', x: 0, z: -269.9, y: 5.5, w: 11.2, h: 2.8, face: 's', gain: 4.5 },
    { use: 'canopy', x: 0, z: -270, face: 's', w: 7, d: 2.2, y: 3.5 },
    { use: 'sign', id: 'windowDark', x: -8.5, z: -270, y: 2.7, w: 1.5, h: 2.4, face: 's', tint: 0xa0a8b0 },
    { use: 'sign', id: 'windowLit', x: -5, z: -270, y: 2.7, w: 1.5, h: 2.4, face: 's', gain: 1.5 },
    { use: 'sign', id: 'windowDark', x: 5, z: -270, y: 2.7, w: 1.5, h: 2.4, face: 's', tint: 0xa0a8b0 },
    { use: 'sign', id: 'windowDark', x: 8.5, z: -270, y: 2.7, w: 1.5, h: 2.4, face: 's', tint: 0xa0a8b0 },
    { use: 'sign', id: 'plate', x: -3.1, z: -270, y: 2.1, w: 1.7, h: 0.43, face: 's', board: 0.04 },
    { use: 'sign', atlas: 'arena', id: 'survivors', x: -7, z: -270, y: 0.95, w: 4.0, h: 0.5, face: 's', tint: 0xd8d4c8 },
    { use: 'tube', x: 0, z: -277.5, y: 4.82, axis: 'x', len: 1.8, power: 110, reach: 22 },
    { use: 'sign', id: 'banner', x: 0, z: -284.5, y: 4.0, w: 6.4, h: 0.96, face: 's' },
    { use: 'sign', id: 'timetable', x: -6.6, z: -284.5, y: 2.3, w: 2.6, h: 2.08, face: 's', board: 0.05 },
    { use: 'ticketWindow', x: 5.6, z: -284.5, face: 's' },
    { use: 'wallSeats', x: -10.5, z: -277, face: 'e', len: 5.6 },
    { use: 'wallSeats', x: 10.5, z: -277, face: 'w', len: 5.6 },
    { use: 'table', x: 8.3, z: -272.5, face: 's', w: 2.0, d: 0.7, roster: -0.8, thermos: 0.55 },
    { use: 'table', x: -8, z: -272.5, face: 's', w: 1.3, d: 0.6 },
  ],

  // Street lamps: a 7 m pole with a collider, its arm reaching to the 'n', 'e', 's' or 'w'.
  // zone is the zone the lamp lights, for the rule that makes a dark zone more dangerous.
  lamps: [
    { x: -11.6, z: -8, zone: 'road', arm: 'e' },
    { x: 11.6, z: -31, zone: 'road', arm: 'w' },
    { x: -11.6, z: -57, zone: 'road', arm: 'e' },
    { x: -4.75, z: -66, zone: 'oldstreet', arm: 'e' },
    { x: 4.75, z: -95, zone: 'oldstreet', arm: 'w' },
    { x: -4.75, z: -123, zone: 'oldstreet', arm: 'e' },
    { x: 12, z: -160.4, zone: 'riverlane', arm: 'n' },            // on the market's north wall, west of the door
    { x: 3.75, z: -170, zone: 'bridge', arm: 'w' },
    { x: -3.75, z: -200, zone: 'bridge', arm: 'e' },
    { x: 13.6, z: -228, zone: 'checkpoint', arm: 'w' },
    { x: -19.6, z: -240, zone: 'forecourt', arm: 'e' },
    { x: 19.6, z: -264, zone: 'forecourt', arm: 'w' },
  ],
  // The zones whose lamps a Lamp-Snuffer may put out: one of them is drawn for a run. Each has a fuse
  // box that lights them again, on a wall about the middle of its lamps.
  snuff: ['road', 'oldstreet', 'forecourt'],
  fuses: [
    { id: 'fuseRoad', at: [-12.5, -35.5], face: 'e', zone: 'road' },            // on the west yard's wall, by its gap
    { id: 'fuseStreet', at: [5, -98.6], face: 'w', zone: 'oldstreet' },         // between two shop fronts, across from the clinic
    { id: 'fuseForecourt', at: [10.1, -270], face: 's', zone: 'forecourt' },    // on the waiting hall's front, at its east end
  ],

  // Where things may be. The director decides at run time which of them are used.
  spots: {
    // Standers: infected that stand still until somebody comes near.
    dormant: [
      [-4, -14], [5, -22], [-6, -30], [0, -38], [6, -40], [3, -47], [3, -57], [-20, -31], [19, -50],
      [-3, -69], [3, -76], [-1, -88], [2, -99], [-3, -112], [1, -121], [-19, -75], [19, -90], [-19, -112], [-24, -96],
      [-11, -97], [-9, -94],
      [12, -122], [24, -121], [9, -134], [13, -139], [18, -148], [22, -134], [27, -143], [13, -157], [26, -152],
      [22, -164], [8, -164], [-6, -164],
      [0, -180], [1, -193],
      [-6, -205], [7, -211], [-10, -219], [5, -224], [-20, -220], [20, -209],
      [-6, -240], [4, -246], [-14, -256], [15, -262], [0, -262], [-24, -256],
    ],
    // tier: 'sure' is always there, 'need' appears when the squad needs it, 'luck' is drawn per
    // run. kind: 'box' (a medicine box) or 'ammo'; without a kind the director chooses.
    // gear: true, on an item spot or a weapon spot: the thing is part of what the first room
    // lays out for the road. The room's shutter stays down while the gun among them lies there
    // (owner's decision E-5), and the objective sends the player to all of them first.
    item: [
      { at: [-5.5, 9.5], tier: 'sure', kind: 'box', gear: true },    // on the shop's folding table
      { at: [-4.5, 9.5], tier: 'sure', kind: 'ammo', gear: true },   // on the shop's folding table
      { at: [-20, -36], tier: 'luck' },                           // west yard of the county road
      { at: [20, -54], tier: 'luck' },                            // east yard of the county road
      { at: [-14, -99.5], tier: 'sure', kind: 'box' },            // the clinic, at its counter: the bait
      { at: [-25, -96], tier: 'luck' },                           // the dead-end yard off the west back lane
      { at: [24.5, -139], tier: 'need' },                         // market, east aisle
      { at: [12, -150.5], tier: 'need' },                         // market, west aisle
      { at: [-10, -205], tier: 'need' },                          // checkpoint, by the west tent
      { at: [20, -206], tier: 'luck' },                           // checkpoint, east yard
      { at: [-22, -220], tier: 'need' },                          // checkpoint, west yard
      { at: [-13.5, -261], tier: 'need' },                        // forecourt, by the ticket kiosk
      { at: [8, -272.5], tier: 'sure', kind: 'box' },             // the waiting hall
      { at: [-8, -272.5], tier: 'sure', kind: 'ammo' },           // the waiting hall
    ],
    weapon: [
      // The shop's folding table: one of the two, drawn per run. Somebody who walks alone finds the
      // sub-machine gun whatever was drawn: on a phone page the same 80 runs arrived at the first
      // try 79 times with it and 51 times with the shotgun, whose shots the page's own trigger
      // looses only within 16 m and one in 0.8 s. Which of two so different walks a first player
      // got was a draw they never saw.
      { at: [3.5, 9.5], pick: ['shotgun', 'smg'], alone: 'smg', gear: true },
      { at: [20, -147.5], pick: ['rifle'] },                      // the market, between two counters of row 3
      { at: [10, -218], pick: ['sniper'] },                       // the checkpoint, by the east tent
    ],
    drum: [[9, -12], [-9.5, -41], [24, -123.5], [10.5, -206.5], [-17, -244]],
    hold: [[-6, -229], [6, -229], [0, -224], [-10, -222]],       // where teammates stand while the gate opens
    // Spawn pockets of last resort: the six side yards, behind walls at least 2.2 m high.
    entry: [
      { at: [-19, -31], zone: 'road' },
      { at: [19, -50], zone: 'road' },
      { at: [-24.5, -96], zone: 'oldstreet' },
      { at: [-20, -220], zone: 'checkpoint' },
      { at: [20, -209], zone: 'checkpoint' },
      { at: [-24, -256], zone: 'forecourt' },
    ],
  },

  // Where a failed run starts again. `at` is the place that counts as reached once the last
  // living survivor has passed it; `spawn` is where the four stand afterwards. `door`: the
  // checkpoint lies behind that door, which an event opens, and counts only when the event says
  // a body is through it (src/campaign/events.js, through()); a run that starts there finds the
  // event over and the door open. `yaw`: where a run that starts there looks (up the road); the
  // chapter's start has none and takes the start's own view.
  // The start's places are where the three wait while the first shutter is down (the player's
  // own first, then the left, the right and the rear companion's): two beside the car, inside
  // the first view of a wide page (the view looks at the gun's table, 45 degrees right of the
  // shutter; they stand 30 and 50 degrees right of that, outside the line of fire of a gun that
  // points where the view looks), and one beside the shutter's west post. Nobody stands between
  // the player and a table, the chain or the door. An upright phone's first view is 19 degrees
  // to a side, which is all line of fire or wall: there nobody is in the first picture.
  checkpoints: [
    { id: 'start', at: [0, 13], zh: '红星汽修', en: 'Red Star Auto', spawn: [[0, 13], [3.8, 11.9], [3.8, 13.3], [-3.6, 8.5]] },
    // (Of a checkpoint's `spawn` the first place is the player's. The three after it are where
    // the companions wait, and are read in the room the chapter starts in alone: at a checkpoint
    // up the road the squad stands in its slots round the player, src/campaign/squad.js.)
    { id: 'market', at: [18, -161.5], yaw: 0, zh: '农贸市场北门', en: 'Market north door', spawn: [[17, -162], [19, -162], [17, -164.5], [19, -164.5]] },
    // The far side of the gate (owner's decision D-1): whoever has held the gate and got through
    // does not hold it again. The four stand in the open between the gate and the notice wall.
    { id: 'beyond', at: [0, -234], yaw: 0, door: 'gate', zh: '伸缩门北侧', en: 'North of the gate', spawn: [[0, -236], [-2, -237.5], [2, -237.5], [0, -239]] },
  ],

  // at: the thing the player uses to start the event. The gate's control box stands by the gate
  // wall, east of the gate; the loudspeaker is 5.5 m up a pole 3.5 m farther east.
  events: [
    // posts: where the companions at the player's sides stand while the gate opens: at the wall's
    // two ends beside the opening, clear of the way through it and of the control box.
    { id: 'gate', kind: 'gate', at: [5.5, -230.5], door: 'gate', seconds: 60, speaker: { at: [9, -229], height: 5.5 }, posts: { left: [-6, -230.8], right: [7.5, -230.8] } },
  ],

  // Where a Mole may dig: the first comes from the market on, and none under the bridge, which is stone, or in a
  // room, which has a floor. Elsewhere it digs where somebody could walk, so round houses, walls, stalls and
  // cars and never under them.
  dig: { from: 'market', never: ['bridge', 'shelterA', 'shelterB'] },

  // Where the finished screen looks from: the forecourt, at the waiting hall's front, the shutter down under its sign.
  endView: {
    done: { eye: [-7.5, 3.4, -251.5], look: [1.5, 3.1, -270], sway: 1.2, period: 26, fov: 62 },
  },

  // The Gong-Beater's rounds in Old Street: one of them is drawn for a run. The street is 10 m wide
  // between two rows of houses; two alleys lead through both rows to the lanes behind them, and the
  // east lane runs on into the market's forecourt.
  rounds: [
    // Up the street between the alleys and back by the west lane: the squad passes by the east lane.
    { id: 'west', zone: 'oldstreet', path: [[-3, -84.7], [-3, -108.7], [-19.5, -108.7], [-19.5, -84.7]] },
    // The same on the other side: the squad passes by the west lane, or waits until the street is free.
    { id: 'east', zone: 'oldstreet', path: [[-2.6, -84.7], [-2.6, -108.7], [19, -108.7], [19, -84.7]] },
    // From the east lane through the far alley into the street, down it a little way towards whoever comes,
    // and back the way it came. It is away for longer than it is there, its light ends before the near alley,
    // and in the street it turns round only with its face to them: they see it come, let it go and walk on
    // behind it, or go by the west lane, which it never sees. (It walked up and down the street itself
    // before and had all 10 m of it in its light all the time. Whom a tide drove along the street ran into
    // it, and whoever walked behind it was found when it turned. The saves know this round by its name.)
    { id: 'street', zone: 'oldstreet', path: [[17.5, -94], [17.5, -108.7], [-3, -108.7], [-3, -101], [-3, -108.7], [17.5, -108.7]] },
  ],
  variants: [],              // other forms of the street, each a list of added solids and props (milestone 3)

  // What the lint lets this chapter keep (src/campaign/level.js, rules 1 and 4). Every entry is a
  // place the lint measured, with its measure: a place that gets worse fails, and so does any
  // place that is not listed, and so does an entry the level no longer needs.
  lint: {
    // The longest line of sight, in metres: 80, as for every chapter.
    sightMax: 80,
    // Longer lines, each between two zones and up to the next whole metre above what the lint
    // measured (doors open, sampled every 2 m). Six run over the river, where closing them would
    // mean a wall along the water; the others are three slits the layout has left.
    sight: [
      { between: ['forecourt', 'market'], max: 156, why: 'over the river and through the open gate: 155.2 m' },
      { between: ['checkpoint', 'market'], max: 118, why: 'over the river: 117.0 m' },
      { between: ['forecourt', 'riverlane'], max: 116, why: 'over the river and through the open gate: 115.2 m' },
      { between: ['bridge', 'forecourt'], max: 101, why: 'from the bridge through the open gate: 100.5 m' },
      { between: ['checkpoint', 'riverlane'], max: 82, why: 'over the river: 81.6 m' },
      { between: ['bridge', 'market'], max: 81, why: 'from the bridge into the market: 80.3 m' },
      { between: ['market', 'oldstreet'], max: 95, why: 'from two market aisles up the east back lane: 94.2 m' },
      { between: ['oldstreet', 'riverlane'], max: 84, why: 'from the river lane through the market\'s north door into the street: 83.5 m' },
      { between: ['quarantine', 'shelterA'], max: 81, why: 'from the back of the repair shop through its shutter to the arch: 80.2 m' },
    ],
    // Places with less than 3 m between two solids, where the layout rule at the top of this
    // file asks for 3. In each the path grid has two cells across and the widest body (2.2 m)
    // goes through; each has open ground on its other side.
    narrow: [
      { r: [-10.5, -281, -8, -280], min: 2.5, why: 'between the hall\'s west wall and its bench: 2.50 m' },
      { r: [8, -281, 10.5, -280], min: 2.5, why: 'between the hall\'s bench and its east wall: 2.50 m' },
      { r: [-12, -60, -11, -57], min: 2.84, why: 'between the quarantine wall and a lamp post: 2.84 m' },
      { r: [9.5, -24, 12.5, -18], min: 2.99, why: 'between a barrier and the east roadside: 2.99 m' },
    ],
  },
};

// ---- version 3: the bus yard behind the waiting hall ------------------------------------------

/** The solids of version 2 that give way to the yard: the hall's back wall and the ground behind it. */
const GIVES_WAY = [[-11, -285, 11, -284.5], [-11, -288, 11, -285]];
/** The hall's own thing on that wall that gives way as well: the ticket window hung where the north shutter is. */
const MOVES = (d) => d.use === 'ticketWindow' && d.z === -284.5;
const sameRect = (a, b) => a.every((v, i) => v === b[i]);

/**
 * What version 3 adds. What a stored checkpoint knows by its place in a list (the item spots) is
 * added at the END of its list, and LEVEL_YARD.grown says how long the list was: a checkpoint
 * that was written before the yard was there still fits (src/campaign/checkpoint.js).
 */
const YARD = {
  minZ: -344,
  route: [
    { id: 'shutterC', x: 7, z: -286.5 },
    { id: 'busDoor', x: 4.4, z: -308.9, zh: '13路车门', en: 'Route 13 door' },      // before the front door of the Route 13 bus
  ],
  zones: [
    { id: 'yard', r: [-29, -344, 29, -285], zh: '发车场', en: 'Bus yard', mood: 'hold' },
  ],
  solids: [
    { r: [-11, -285, 5, -284.5], h: 5, kind: 'wall', look: 'hallWall' },            // hall, north wall west of its shutter
    { r: [9, -285, 11, -284.5], h: 5, kind: 'wall', look: 'hallWall' },             // hall, north wall east of its shutter
    // ---- 发车场, the bus yard: x -22..22, z -328..-288, with the porch before the hall's door
    //      (x -11..11, z -288..-285), a walled pocket on each side and the way out to the ring road ----
    { r: [-30, -304, -22, -288], h: 3, kind: 'out', look: 'yardPlot' },             // west side, south of the west pocket
    { r: [-30, -316, -29, -304], h: 3, kind: 'out', look: 'yardPlot' },             // the west pocket's back wall (pocket x -29..-22.5, z -316..-304)
    { r: [-30, -344, -22, -316], h: 3, kind: 'out', look: 'yardPlot' },             // west side, north of the west pocket
    { r: [-22.5, -316, -22, -311.5], h: 2.2, kind: 'wall', look: 'yardWall' },      // west pocket wall, north of its 3 m gap
    { r: [-22.5, -308.5, -22, -304], h: 2.2, kind: 'wall', look: 'yardWall' },      // west pocket wall, south of its 3 m gap
    { r: [22, -300, 30, -288], h: 3, kind: 'out', look: 'yardPlot' },               // east side, south of the east pocket
    { r: [29, -312, 30, -300], h: 3, kind: 'out', look: 'yardPlot' },               // the east pocket's back wall (pocket x 22.5..29, z -312..-300)
    { r: [22, -344, 30, -312], h: 3, kind: 'out', look: 'yardPlot' },               // east side, north of the east pocket
    { r: [22, -312, 22.5, -307.5], h: 2.2, kind: 'wall', look: 'yardWall' },        // east pocket wall, north of its 3 m gap
    { r: [22, -304.5, 22.5, -300], h: 2.2, kind: 'wall', look: 'yardWall' },        // east pocket wall, south of its 3 m gap
    { r: [-22, -344, -6, -328], h: 3, kind: 'out', look: 'yardPlot' },              // north side, west of the way out
    { r: [6, -344, 22, -328], h: 3, kind: 'out', look: 'yardPlot' },                // north side, east of the way out
    // The way out is closed at the ring road, the map's north edge: concrete to both sides, and a pole across
    // the gap between, wide enough for the bus that leaves by it (src/campaign/busout.js).
    { r: [-6, -344, 0.4, -343], h: 0.9, kind: 'rail', look: 'roadblock' },
    { r: [0.4, -344, 5, -343], h: 0.9, kind: 'rail', look: 'roadPole' },
    { r: [5, -344, 6, -343], h: 0.9, kind: 'rail', look: 'roadblock' },
    { r: [-19, -289.2, -13, -288], h: 0.6, kind: 'stall', look: 'seats' },          // the bench under the rain shelter
    { r: [13, -289.2, 19, -288], h: 1.0, kind: 'stall', look: 'handcarts' },        // the station's luggage carts, pushed together
    { r: [-10, -328, -7, -325], h: 2.6, kind: 'building', look: 'booth' },          // the guard's booth at the way out
  ],
  doors: [
    // 7 m off the line of the south shutter, so that nobody sees the yard through the hall.
    { id: 'shutterC', r: [5, -284.9, 9, -284.6], h: 3, kind: 'shutter', chain: { at: [4.5, -284.5], stand: [4.5, -283.6] } },
  ],
  props: [
    { use: 'routeBus', x: 0, z: -312, ry: 90 },                   // the Route 13 bus, across the yard: its door side to the hall
    { use: 'busWreck', x: -13, z: -300, ry: 0, dark: true },      // dead bus, west
    { use: 'busWreck', x: 13, z: -318, ry: 0, dark: true },       // dead bus, east
  ],
  dress: [
    // ---- in the hall: its north wall and the shutter in it ----
    { use: 'ticketWindow', x: 0.6, z: -284.5, face: 's' },
    { use: 'shutterFrame', door: 'shutterC', top: 5, inside: 's', tint: 0xc7ba94 },
    { use: 'sign', atlas: 'yard', id: 'toBuses', x: 7, z: -284.5, y: 4.1, w: 2.2, h: 1.1, face: 's', gain: 1.4, board: 0.05 },
    // ---- the porch and the hall's outer wall ----
    { use: 'paving', r: [-11, -288, 11, -285], tint: 0x86857d, tile: 2 },
    { use: 'canopy', x: 7, z: -285, face: 'n', w: 7.4, d: 2.6, y: 3.35 },
    { use: 'tube', x: 7, z: -286.5, y: 3.27, axis: 'x', len: 1.5, power: 70, reach: 14 },      // the porch's lamp
    { use: 'sign', id: 'hall', x: 7, z: -285, y: 4.3, w: 4.4, h: 1.1, face: 'n', gain: 1.6 },
    { use: 'sign', atlas: 'yard', id: 'slogan', x: -5.4, z: -285, y: 3.7, w: 6.4, h: 1.2, face: 'n' },
    { use: 'sign', id: 'windowDark', x: -9.4, z: -285, y: 2.0, w: 1.3, h: 1.7, face: 'n', tint: 0xa0a8b0 },
    { use: 'sign', id: 'windowLit', x: -2.6, z: -285, y: 2.0, w: 1.3, h: 1.7, face: 'n', gain: 1.5 },
    // ---- the yard: its slabs, the road that leaves it, the bays, the place before the bus's door ----
    { use: 'paving', r: [-6, -344, 6, -328], tint: 0x44474a, tile: 4 },
    { use: 'paving', r: [-22, -328, 22, -288], tint: 0x6b6f6e, tile: 4 },
    { use: 'roadBeyond', x0: -6, x1: 6, z: -344, len: 66 },
    { use: 'bays', bays: [[-18, 1], [-13, 2], [-8, 3]], w: 5, z0: -306.5, z1: -294.5, at: -293 },
    { use: 'bays', bays: [[8, 4], [13, 5], [18, 6]], w: 5, z0: -324.5, z1: -312.5, at: -310.6 },
    { use: 'waitHere', r: [2.6, -310.2, 6.2, -307.9] },
    { use: 'busShelter', x: -16, z: -288, face: 'n', w: 7, d: 2.4, y: 2.75 },
    { use: 'sign', atlas: 'yard', id: 'duty', x: -8.5, z: -325, y: 2.2, w: 1.5, h: 0.56, face: 's', board: 0.05 },
    { use: 'boom', x: -5.6, z: -327.4, side: -1 },
    { use: 'cones', at: [[-10.6, -307.4], [-15.4, -307.8], [10.4, -311.6], [4.8, -329.4]] },
    { use: 'tyres', at: [[-28.3, -315.2, 3]] },
    { use: 'luggage', at: [[-12.4, -288.5], [-11.9, -289.1], [-19.6, -288.6], [28.3, -311.2], [27.5, -311.5], [28.5, -310.3], [10.4, -285.5]] },
    { use: 'sandbags', x: -3.2, z: -342.5, len: 4.2, rows: 3 },
    { use: 'sheet', x: 27.6, y: 0.02, z: -301.2, w: 2, d: 1.4 },
  ],
  lamps: [
    { x: -21.2, z: -292, zone: 'yard', arm: 'e' },
    { x: 21.2, z: -292, zone: 'yard', arm: 'w' },
    { x: -21.2, z: -324, zone: 'yard', arm: 'e' },
    { x: 21.2, z: -324, zone: 'yard', arm: 'w' },
  ],
  // On the hall's outer wall, west of the porch. The yard is not among the zones of `snuff`: of those one
  // is drawn for a run, and the yard's lamps are the finale's.
  fuses: [{ id: 'yardFuse', at: [-6, -285], face: 'n', zone: 'yard' }],
  item: [
    { at: [-25.5, -310], tier: 'luck' },                          // the west pocket
    { at: [25.5, -306], tier: 'need' },                           // the east pocket
    // What the hold round the bus is stood through with: seen from its door, and no two together.
    { at: [8.6, -304.6], tier: 'sure', kind: 'ammo' },            // on the bays, east of the door
    { at: [-8.8, -308.6], tier: 'sure', kind: 'ammo' },           // off the tail of the bus
    { at: [-1.4, -302.6], tier: 'sure', kind: 'box' },            // on the way from the hall to the door
    { at: [12.4, -309.4], tier: 'sure', kind: 'grenade' },        // off its nose, toward the east pocket
    { at: [-6.6, -303.4], tier: 'sure', kind: 'grenade' },        // by the dead bus on the west side
  ],
  hold: [[-4, -306], [4, -306], [-8, -316], [8, -306]],           // round the Route 13 bus
  // Where the infected of the finale come from: beside a pocket's gap, behind its wall, where nobody
  // in the yard sees them made, and on the way out to the ring road, behind the bus.
  entry: [
    { at: [-24.5, -314.5], zone: 'yard' },                        // the west pocket, north of its gap
    { at: [-24.5, -305.5], zone: 'yard' },                        // and south of it
    { at: [24.5, -310.5], zone: 'yard' },                         // the east pocket, north of its gap
    { at: [24.5, -301.5], zone: 'yard' },                         // and south of it
    { at: [0, -340], zone: 'yard' },                              // the way out to the ring road
    { at: [-4.5, -340], zone: 'yard' },
    { at: [4.5, -340], zone: 'yard' },
  ],
  // The waiting hall, between its two shutters. `shut`: it counts when that door is down behind
  // everybody, and a run that starts here finds it down.
  checkpoints: [
    { id: 'hall', at: [0, -277], yaw: -0.6, shut: 'shutterB', zh: '候车室', en: 'Waiting hall', spawn: [[0, -276], [-2.5, -277.5], [2.5, -277.5], [0, -278.5]] },
  ],
  // The bus door. `at` is where the hand goes: the front door's leaves, one step from the way's end.
  events: [
    // `posts`: where whoever does not drive stands while it will not start: the tail side toward the
    // west pocket, the nose side toward the east one, both within a few steps of the door.
    // `seat`: on the front seat behind the door, looking back at the hall. `eye`: from the hall's side of the yard.
    {
      id: 'bus', kind: 'bus', at: [4.4, -310.5], posts: { left: [1, -307.8], right: [7.8, -307.8] },
      seat: { x: 4.4, y: 0.42, z: -311.35, yaw: 180 }, eye: [6.5, 2.3, -302],
    },
  ],
  // For a run that ends with the bus: from the ring road after it as it drives away. It goes to the right of the
  // middle, where the screen's card leaves room on a phone too. (On a page taller than wide the room is over the card.)
  endView: { eye: [-1.8, 2.3, -347], look: [-5.4, 0.1, -362], tall: [1.4, -0.6, -362], sway: 0.5, period: 26, fov: 58 },
  // Where the companion on the left stands while the gate opens, on the way that goes on to the bus: before
  // the opening's middle, 4.3 m from the control box, not at the wall's west end as in LEVEL. The west end is
  // 10 m from everybody else and the nearest place to the gap of the west side yard: whoever stood there was
  // hunted by more than the others, fell, and had nobody near enough to lift them. With a longer way to go,
  // one who dies at the gate is missed at the bus.
  posts: { gate: { left: [1.2, -230.4] } },
  // The one long line the yard adds. The lint opens every door at once; in play the south shutter
  // is down before the north one can go up (src/campaign/doors.js).
  sight: [
    { between: ['forecourt', 'yard'], max: 97, why: 'through both of the hall\'s shutters, which are never up together: 96.8 m' },
  ],
};

export const LEVEL_YARD = {
  ...LEVEL,
  // The road the director's numbers were set on runs to the waiting hall: its measure of how far
  // along a run is stays the hall's in this form as well (src/campaign/pacing.js).
  paceTo: 'shelterB',
  // The south shutter is down before the north one can go up, so the street and the yard are
  // never seen together: the world draws one or the other (src/campaign/levelworld.js).
  passage: { south: 'shutterB', north: 'shutterC', z: -269 },
  grown: { item: LEVEL.spots.item.length },
  bounds: { ...LEVEL.bounds, minZ: YARD.minZ },
  route: [...LEVEL.route, ...YARD.route],
  zones: [...LEVEL.zones, ...YARD.zones],
  solids: [...LEVEL.solids.filter((s) => !GIVES_WAY.some((r) => sameRect(r, s.r))), ...YARD.solids],
  doors: [...LEVEL.doors, ...YARD.doors],
  props: [...LEVEL.props, ...YARD.props],
  dress: [...LEVEL.dress.filter((d) => !MOVES(d)), ...YARD.dress],
  lamps: [...LEVEL.lamps, ...YARD.lamps],
  fuses: [...LEVEL.fuses, ...YARD.fuses],
  spots: {
    ...LEVEL.spots,
    item: [...LEVEL.spots.item, ...YARD.item],
    hold: [...LEVEL.spots.hold, ...YARD.hold],
    entry: [...LEVEL.spots.entry, ...YARD.entry],
  },
  checkpoints: [...LEVEL.checkpoints, ...YARD.checkpoints],
  events: [...LEVEL.events.map((e) => (YARD.posts[e.id] ? { ...e, posts: { ...e.posts, ...YARD.posts[e.id] } } : e)), ...YARD.events],
  dig: { ...LEVEL.dig, never: [...LEVEL.dig.never, 'yard'] },
  endView: { ...LEVEL.endView, bus: YARD.endView },
  lint: { ...LEVEL.lint, sight: [...LEVEL.lint.sight, ...YARD.sight] },
};
