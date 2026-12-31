// The six who sit in the storehouse of chapter 2 (src/campaign/storeout.js): the first living people of the
// journey who are not in the squad. They are built as the companions are (src/campaign/squadlook.js, FIGURE_KIT):
// the same body, the same bones, one mesh and one draw call each, and nothing of the infected's. What tells them
// from the infected at a glance is what they are and do: whole clothes of a village at harvest in warm colours,
// skin the lamp makes warmer, a straw hat, a white towel, a headscarf, a child; they sit, breathe, hold a bowl, look up.
//
//   grandpa        a white towel round the head, a short beard, both hands on a stick
//   granny         a red headscarf, a padded waistcoat with flowers; holds an enamel bowl
//   projectionist  a blue work jacket, glasses; one foot bound in white and laid up on a box, a reel at their side
//   child          a red padded jacket; sits against its mother, its feet do not reach the ground
//   mother         a long plait, a flowered jacket, an arm round the child
//   farmer         a straw hat, a waistcoat, sleeves rolled up; sits bent over, and lifts the head
//
// They give no light, cast no shadow into the moon's map (they are under a roof), and are nobody's target: no body,
// no health, no place in ctx.survivors. They are made when the scene begins and given back with the chapter.
import * as THREE from 'three';
import { FIGURE_KIT } from './squadlook.js';

const { on: ON, DIM, addBody } = FIGURE_KIT;
const HAIR = 0x1d1713;
const WHITE = 0xece6d6;

/** Three small things every living face has beside its eyes: a nose, brows, a mouth. */
function face(add, pair, skin, brow, mouth = 0x9a5244) {
  add('box', ON.head, skin, 0, DIM.head - 0.012, -0.118, 0.026, 0.05, 0.03, 0.2);   // nose
  pair('box', ON.head, brow, -0.044, DIM.head + 0.048, -0.107, 0.05, 0.011, 0.012, 0, 0, -0.08);   // brow
  add('box', ON.head, mouth, 0, DIM.head - 0.066, -0.099, 0.056, 0.013, 0.012);   // mouth
  pair('bead', ON.head, skin, -0.1, DIM.head + 0.004, 0, 0.034, 0.066, 0.045);   // ear
}

const HAND_ON_KNEE = { lhx: -0.12, lhy: 0.61, lhz: -0.36, rhx: 0.12, rhy: 0.61, rhz: -0.36, poleL: 0.35, poleR: 0.35 };
/** Sitting: the thighs level, the shins down. */
const SEATED = { legL: 0.72, kneeL: 1.5, legR: 0.72, kneeR: 1.5, legLOut: 0.1, legROut: 0.1 };

/**
 * Who they are, from the west end of the wall to the east. x: metres along the wall from its middle; scale; turn: how far
 * the body is turned from square to the wall (+ to their left); pose: how they sit; lift: what of the pose goes when the
 * head comes up; breath: seconds of one; build: what is on their bones.
 */
const PEOPLE = {
  grandpa: {
    x: -2.5, scale: 0.97, turn: -0.22, breath: 4.6,
    pose: { ...SEATED, lean: 0.24, nod: -0.1, gx: 0.03, gy: 0.1, gz: -0.5, onL: 1, onR: 1, poleL: 0.5, poleR: 0.5 },
    fore: [-0.035, 0.035, -0.005],
    build(add, pair) {
      const coat = 0x3c5478; const skin = 0xc88d61;
      addBody(add, pair, { bulk: 1.06, top: coat, sleeve: coat, pants: 0x34302e, shoes: 0x1b1917, skin, hand: skin, arm: 0.118, leg: 0.155 });
      face(add, pair, skin, 0xd8d4c8);
      add('tube', ON.head, WHITE, 0, DIM.head + 0.118, 0.004, 0.232, 0.07, 0.25, -0.06);   // towel
      add('bead', ON.head, WHITE, 0.03, DIM.head + 0.085, -0.13, 0.09, 0.075, 0.06, 0, 0, 0.5);   // towel knot
      add('dome', ON.head, 0xbdb8ac, 0, DIM.head + 0.1, 0.004, 0.19, 0.04, 0.2);   // white hair
      add('box', ON.head, 0xd9d5c9, 0, DIM.head - 0.115, -0.08, 0.1, 0.075, 0.05, 0.15);   // beard
      add('box', ON.pelvis, coat, 0, 0.045, 0, 0.42, 0.17, 0.27);   // coat hem
      for (const y of [0.09, 0.19, 0.29]) add('box', ON.chest, 0xcdbb8a, 0, y, -0.139, 0.075, 0.018, 0.012);   // cloth button
      add('box', ON.chest, 0x2a3d59, 0, 0.432, 0, 0.2, 0.05, 0.19);   // collar
      add('tube', ON.held, 0x8a6236, 0, 0.055, 0, 0.032, 0.8, 0.032);   // stick
      add('bead', ON.held, 0x9b7244, 0, 0.06, 0, 0.06, 0.06, 0.06);   // stick head
    },
  },
  granny: {
    x: -1.45, scale: 0.9, turn: -0.12, breath: 4.1,
    pose: { ...SEATED, lean: 0.12, nod: 0.12, gx: 0.075, gy: 0.2, gz: -0.3, onL: 1, onR: 1, poleL: 0.45, poleR: 0.45 },
    fore: [-0.15, 0, 0],
    build(add, pair) {
      const quilt = 0x8e2f4a; const sleeve = 0x7d8fa8; const scarf = 0xc4452f; const skin = 0xd49d74;
      addBody(add, pair, { bulk: 1.08, top: quilt, sleeve, pants: 0x3a3442, shoes: 0x27211f, skin, hand: skin, arm: 0.112, leg: 0.16 });
      face(add, pair, skin, 0xb9b3a8);
      add('dome', ON.head, scarf, 0, DIM.head - 0.02, 0.018, 0.246, 0.18, 0.25, -0.12);   // headscarf
      pair('box', ON.head, scarf, -0.099, DIM.head - 0.055, -0.02, 0.026, 0.15, 0.14, 0, 0, 0.12);   // headscarf side
      add('bead', ON.head, scarf, 0, DIM.head - 0.132, -0.075, 0.08, 0.05, 0.06);   // headscarf knot
      add('box', ON.head, 0xb9b3a8, 0, DIM.head + 0.088, -0.103, 0.13, 0.03, 0.02, 0.3);   // grey hair
      // Flowers on the waistcoat: small, few, and not in rows.
      for (const [x, y, c] of [[-0.12, 0.1, 0xf0c9a0], [0.1, 0.06, 0xe9a24a], [0.02, 0.21, 0xf0c9a0], [-0.1, 0.32, 0xe9a24a], [0.13, 0.29, 0xf0c9a0], [0.05, 0.36, 0xe9a24a]]) add('box', ON.chest, c, x, y, -0.142, 0.034, 0.034, 0.012, 0, 0, 0.6);   // flower
      add('box', ON.pelvis, 0x6d2238, 0, 0.075, 0, 0.42, 0.1, 0.27);   // waistcoat hem
      // The bowl: white enamel, a blue rim, something warm in it.
      add('skirt', ON.held, 0xf2efe6, -0.075, -0.045, 0, 0.19, 0.085, 0.19, Math.PI);   // bowl
      add('tube', ON.held, 0x2f5fa8, -0.075, 0.047, 0, 0.196, 0.014, 0.196);   // bowl rim
      add('tube', ON.held, 0xe8c070, -0.075, 0.05, 0, 0.16, 0.012, 0.16);   // porridge
    },
  },
  projectionist: {
    x: -0.3, scale: 1, turn: 0.04, breath: 3.8,
    // The right leg is laid up on a box: straight out, the heel on it.
    pose: { ...SEATED, legR: 1.32, kneeR: 0.26, legROut: 0.16, lean: 0.02, nod: 0, lhx: -0.14, lhy: 0.61, lhz: -0.33, rhx: 0.13, rhy: 0.66, rhz: -0.42, poleL: 0.4, poleR: 0.3 },
    build(add, pair) {
      const jacket = 0x2f6ea6; const skin = 0xd9a47a;
      addBody(add, pair, { bulk: 1, top: jacket, sleeve: jacket, pants: 0x47505c, shoes: 0x2a2623, skin, hand: skin, arm: 0.11, leg: 0.15 });
      face(add, pair, skin, 0x3b3532);
      add('dome', ON.head, 0x3b3532, 0, DIM.head + 0.02, 0.014, 0.216, 0.12, 0.236);   // hair
      add('box', ON.head, 0x3b3532, 0, DIM.head + 0.01, 0.075, 0.196, 0.12, 0.08);   // hair at the back
      add('box', ON.head, 0x3b3532, 0.012, DIM.head + 0.098, -0.082, 0.18, 0.05, 0.07, 0.35, 0, -0.1);   // hair over the brow
      pair('box', ON.head, 0xb7c7cf, -0.045, DIM.head + 0.02, -0.121, 0.06, 0.042, 0.008);   // glasses
      add('box', ON.head, 0x2b2b2b, 0, DIM.head + 0.03, -0.123, 0.15, 0.009, 0.01);   // glasses frame
      pair('box', ON.head, 0x1c1d20, -0.043, DIM.head + 0.02, -0.126, 0.022, 0.018, 0.004);   // eye behind the glass
      add('box', ON.chest, 0xf0ead9, 0, 0.4, -0.082, 0.1, 0.09, 0.06, 0.2);   // shirt
      pair('box', ON.chest, jacket, -0.075, 0.42, -0.07, 0.07, 0.085, 0.09, 0.2, 0, 0.35);   // collar
      pair('box', ON.chest, 0x265a88, -0.1, 0.24, -0.128, 0.1, 0.1, 0.012);   // pocket
      add('box', ON.chest, 0xe6c34a, -0.125, 0.3, -0.137, 0.012, 0.05, 0.01);   // pencil
      add('box', ON.pelvis, 0x265a88, 0, 0.07, 0, 0.39, 0.09, 0.25);   // jacket hem
      // The bound foot: white cloth round ankle and foot, over trouser and shoe, tied off on top, and what it lies on.
      add('limb', ON.shinR, WHITE, 0, -0.24, 0, 0.158, 0.22, 0.158);   // bandage
      add('box', ON.shinR, WHITE, 0, -DIM.shin - 0.035, -0.055, 0.14, 0.12, 0.29);   // bandage
      add('box', ON.shinR, 0xcfc6b0, 0, -DIM.shin - 0.035, -0.09, 0.146, 0.126, 0.03);   // bandage turn
      add('box', ON.shinR, 0xcfc6b0, 0, -DIM.shin - 0.035, 0.0, 0.146, 0.126, 0.03);   // bandage turn
      add('box', ON.shinR, 0xf6f2e6, 0.03, -DIM.shin + 0.02, -0.12, 0.03, 0.02, 0.09, 0, 0.5);   // bandage end
      add('box', ON.pelvis, 0x8c6a40, 0.2, -0.44, -0.78, 0.36, 0.2, 0.3, 0, 0.1);   // box under the foot
      add('box', ON.pelvis, 0x6e5230, 0.2, -0.335, -0.78, 0.39, 0.025, 0.33, 0, 0.1);   // box lid
      add('box', ON.pelvis, 0xd8cda8, 0.2, -0.31, -0.78, 0.3, 0.035, 0.26, 0, 0.1);   // folded cloth
      // The reel that ran out leans against the sacks at their other side, its face to the room.
      const reel = [Math.PI / 2 - 0.24, 0, 0];
      add('skirt', ON.pelvis, 0xa9b1b3, -0.36, -0.335, -0.27, 0.36, 0.014, 0.36, ...reel);   // reel
      add('skirt', ON.pelvis, 0x17110c, -0.36, -0.332, -0.256, 0.29, 0.034, 0.29, ...reel);   // film
      add('skirt', ON.pelvis, 0x8e979a, -0.36, -0.338, -0.284, 0.13, 0.012, 0.13, ...reel);   // reel
    },
  },
  child: {
    x: 0.7, scale: 0.63, turn: -0.16, breath: 3.1, swings: 0.16,
    pose: { ...SEATED, lean: -0.02, sway: 0.2, tilt: 0.22, nod: 0.04, lhx: -0.1, lhy: 0.62, lhz: -0.3, rhx: 0.08, rhy: 0.62, rhz: -0.3, poleL: 0.3, poleR: 0.3 },
    build(add, pair) {
      const coat = 0xd8432e; const skin = 0xe3b089;
      addBody(add, pair, { bulk: 1.2, top: coat, sleeve: coat, pants: 0x4b6a86, shoes: 0xe9dcc0, skin, hand: skin, arm: 0.135, leg: 0.17 });
      face(add, pair, skin, HAIR);
      // (A child's head is big for its body.)
      add('head', ON.head, skin, 0, DIM.head + 0.012, -0.002, 0.232, 0.27, 0.24);   // round face
      pair('box', ON.head, 0x1c1d20, -0.048, DIM.head + 0.02, -0.119, 0.036, 0.026, 0.014);   // big eye
      add('box', ON.head, 0xb0563f, 0, DIM.head - 0.062, -0.112, 0.05, 0.013, 0.012);   // mouth
      add('dome', ON.head, HAIR, 0, DIM.head + 0.035, 0.012, 0.25, 0.13, 0.264);   // hair
      add('box', ON.head, HAIR, 0, DIM.head + 0.08, -0.108, 0.19, 0.045, 0.03, 0.25);   // fringe
      pair('bead', ON.head, HAIR, -0.125, DIM.head + 0.1, 0.02, 0.1, 0.1, 0.1);   // bunch
      pair('box', ON.head, 0xf0c23a, -0.105, DIM.head + 0.09, 0.02, 0.026, 0.05, 0.05);   // ribbon
      add('box', ON.pelvis, 0xa8301f, 0, 0.06, 0, 0.46, 0.12, 0.29);   // jacket hem
      add('box', ON.chest, 0xf0c23a, 0, 0.42, -0.02, 0.23, 0.05, 0.22);   // scarf
    },
  },
  mother: {
    x: 1.17, scale: 0.95, turn: 0.14, breath: 4.3,
    pose: { ...SEATED, lean: 0.05, nod: 0.18, look: -0.2, tilt: -0.1, lhx: -0.14, lhy: 0.61, lhz: -0.36, rhx: 0.53, rhy: 0.86, rhz: -0.13, poleL: 0.4, poleR: 0.25 },
    build(add, pair) {
      const coat = 0xd9826a; const skin = 0xdda981;
      addBody(add, pair, { bulk: 0.96, top: coat, sleeve: coat, pants: 0x33475e, shoes: 0x5b2f2a, skin, hand: skin, arm: 0.106, leg: 0.148 });
      face(add, pair, skin, HAIR, 0xa8493c);
      add('dome', ON.head, HAIR, 0, DIM.head + 0.012, 0.014, 0.22, 0.13, 0.242);   // hair
      add('box', ON.head, HAIR, 0, DIM.head - 0.01, 0.072, 0.2, 0.15, 0.09);   // hair at the back
      pair('box', ON.head, HAIR, -0.052, DIM.head + 0.085, -0.092, 0.1, 0.055, 0.05, 0.3, 0, 0.42);   // parted hair
      add('box', ON.head, HAIR, 0, DIM.head + 0.108, -0.088, 0.09, 0.04, 0.05, 0.3);   // parting
      pair('box', ON.head, HAIR, -0.1, DIM.head + 0.02, -0.02, 0.022, 0.12, 0.12);   // hair at the side
      // The plait comes over the shoulder.
      for (let i = 0; i < 5; i++) add('bead', ON.chest, HAIR, -0.12 + i * 0.006, 0.39 - i * 0.085, -0.085 - Math.min(i, 2) * 0.026, 0.068 - i * 0.004, 0.105, 0.062, 0, 0, i % 2 ? 0.2 : -0.2);   // plait
      add('box', ON.chest, 0xe24a35, -0.095, 0.0, -0.137, 0.05, 0.035, 0.035);   // plait ribbon
      for (const [x, y, c] of [[0.1, 0.1, 0xf6e4c4], [0.02, 0.2, 0xb9473a], [0.12, 0.3, 0xf6e4c4], [-0.03, 0.08, 0xb9473a], [0.03, 0.36, 0xf6e4c4]]) add('box', ON.chest, c, x, y, -0.125, 0.036, 0.036, 0.012, 0, 0, 0.7);   // flower
      add('box', ON.chest, 0xf0ead9, 0, 0.43, -0.012, 0.18, 0.045, 0.18);   // collar
      add('box', ON.pelvis, 0xc26e58, 0, 0.06, 0, 0.38, 0.1, 0.25);   // jacket hem
    },
  },
  farmer: {
    x: 2.35, scale: 1.02, turn: 0.26, breath: 4.9,
    pose: { ...SEATED, legLOut: 0.2, legROut: 0.2, lean: 0.62, nod: 0.5, lhx: -0.07, lhy: 0.52, lhz: -0.6, rhx: 0.07, rhy: 0.5, rhz: -0.58, poleL: 0.7, poleR: 0.7 },
    lift: { lean: -0.2, nod: -0.86, look: -0.1 },
    build(add, pair) {
      const vest = 0xa06a34; const shirt = 0xe6dcc2; const skin = 0xb97b50;
      addBody(add, pair, { bulk: 1.12, top: vest, sleeve: shirt, pants: 0x5f6b48, shoes: 0x3a2d22, skin, hand: skin, arm: 0.12, leg: 0.162 });
      face(add, pair, skin, HAIR);
      pair('limb', ON.foreL, skin, 0, -0.06, 0, 0.098, DIM.foreArm - 0.03, 0.098);   // bare forearm
      pair('box', ON.foreL, shirt, 0, -0.06, 0, 0.118, 0.045, 0.118);   // rolled sleeve
      add('box', ON.head, HAIR, 0, DIM.head + 0.03, 0.05, 0.206, 0.13, 0.15);   // hair
      add('box', ON.head, 0x5b4636, 0, DIM.head - 0.1, -0.075, 0.12, 0.05, 0.07);   // stubble
      add('skirt', ON.head, 0xe3bf6b, 0, DIM.head + 0.105, 0, 0.56, 0.06, 0.56, -0.06);   // straw brim
      add('dome', ON.head, 0xd9b25c, 0, DIM.head + 0.085, 0.002, 0.26, 0.13, 0.28, -0.06);   // straw crown
      add('tube', ON.head, 0x9c4a2c, 0, DIM.head + 0.128, 0.002, 0.264, 0.03, 0.284, -0.06);   // hat band
      add('box', ON.chest, shirt, 0, 0.36, -0.07, 0.13, 0.2, 0.14, 0.14);   // shirt front
      add('box', ON.pelvis, 0x86562a, 0, 0.06, 0, 0.41, 0.09, 0.27);   // waistcoat hem
      add('box', ON.chest, 0xd8cda8, 0.15, 0.4, -0.05, 0.09, 0.1, 0.2, 0, 0, -0.3);   // towel over the shoulder
    },
  },
};
/** The six by name, from the west end of the wall to the east. */
export const VILLAGERS = Object.keys(PEOPLE);

/** How high the hips are when one sits like this with the feet on the ground, for the tests and for whoever makes them a seat. */
export const seatOf = (id) => (FIGURE_KIT.hips(PEOPLE[id].pose) - 0.1) * PEOPLE[id].scale;

/** Cloth and skin by lamplight: flat facets as everybody's, a little of its own colour always given back, and that warm. */
function material(bones) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  m.name = 'villager:body';
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * vec3( 0.12, 0.085, 0.05 );`,
    );
  };
  return FIGURE_KIT.withBones(m, bones, 'villager-body');
}

/**
 * The six on their seat along a wall.
 * @param {{x: number, z: number, seat: number}} at   the middle of the row under their hips, and how high they sit; they look to +z
 * @returns {{group, ids, set, place, stats, dispose}}
 *   set(t, say)  everybody as they are `t` seconds on: they breathe, the child's feet swing, whoever says something moves
 *                with it. say: {up: 0 to 1, how far the bent head has come up; who: the one who speaks, or null; to: x they look at}
 *   place(id)    {x, y, z}: where the head of one is
 */
export function createVillagers(at) {
  const group = new THREE.Group();
  group.name = 'villagers';
  const ground = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const people = VILLAGERS.map((id, index) => {
    const who = PEOPLE[id];
    const baked = FIGURE_KIT.bake(who.build);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(baked.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(baked.colour, 3));
    geometry.setAttribute('squadBone', new THREE.BufferAttribute(baked.bone, 1));
    const bones = new Float32Array(FIGURE_KIT.bones * 12);
    const mesh = new THREE.Mesh(geometry, material(bones));
    mesh.name = `villager:${id}`;
    mesh.matrixAutoUpdate = false;
    mesh.raycast = () => {};
    const sits = { x: at.x + who.x, y: Math.max(0, at.seat - seatOf(id)), z: at.z };
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(sits.x, 0.7, sits.z), 1.4);
    group.add(mesh);
    return { id, who, mesh, bones, sits, seed: index * 1.7, pose: { ...who.pose }, triangles: baked.triangles };
  });

  function set(t, say) {
    for (const p of people) {
      const { who, pose, sits } = p;
      for (const c in pose) pose[c] = who.pose[c] || 0;
      const breath = Math.sin((t / who.breath) * Math.PI * 2 + p.seed);
      const up = say.up || 0;
      if (who.lift) for (const c in who.lift) pose[c] = (who.pose[c] || 0) + who.lift[c] * up;
      pose.lean += 0.014 * breath;
      pose.nod = (pose.nod || 0) - 0.02 * breath;
      pose.look = (pose.look || 0) + 0.05 * Math.sin(t * 0.43 + p.seed * 2);
      if (who.pose.gy !== undefined) pose.gy += 0.004 * breath;
      if (who.swings) {
        pose.kneeL += who.swings * Math.sin(t * 2.1); pose.legL -= who.swings * 0.5 * Math.sin(t * 2.1);
        pose.kneeR += who.swings * Math.sin(t * 2.1 + 2.4); pose.legR -= who.swings * 0.5 * Math.sin(t * 2.1 + 2.4);
      }
      if (say.who === p.id) { pose.nod -= 0.07 + 0.05 * Math.sin(t * 7.3); pose.tilt = (pose.tilt || 0) + 0.04 * Math.sin(t * 3.1); }
      ground.x = sits.x; ground.y = sits.y; ground.z = sits.z;
      ground.yaw = Math.PI + who.turn;
      ground.scale = who.scale;
      FIGURE_KIT.pose(p.bones, ground, pose, who.fore);
    }
  }
  set(0, { up: 0, who: null });

  const HEAD = 3 * 12;                 // the head's bone, among those of the shader (three rows a bone)
  return {
    group, ids: VILLAGERS, set,
    place(id) { const b = people.find((p) => p.id === id).bones; return { x: b[HEAD + 3], y: b[HEAD + 7], z: b[HEAD + 11] }; },
    bones: (id) => people.find((p) => p.id === id).bones,
    stats: () => ({ drawCalls: people.length, triangles: people.reduce((n, p) => n + p.triangles, 0), figures: people.map((p) => ({ id: p.id, triangles: p.triangles })) }),
    dispose() {
      group.removeFromParent();
      for (const p of people) { p.mesh.geometry.dispose(); p.mesh.material.dispose(); }
    },
  };
}
