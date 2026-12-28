// The light the Gong-Beater's lantern throws (src/campaign/special/gong.js): how far it falls from
// where the lantern stands, and how it lies on the ground.
//
// The light is the rule and its picture at once. What the Gong-Beater sees is what the light falls
// on, so whoever stands in the dark beside it is not seen, and knows it: no other sign says where it
// looks. Both the brain and the picture ask the one function below, so that they cannot differ.
//
// No lamp is added for it (the page has its six point lights and no more): it is a fan of triangles
// that brightens the ground it lies on, one draw call while it is out and none in any other run.
import * as THREE from 'three';
import { CONFIG } from '../../config.js';
import { aside } from '../levelworld.js';

const RAYS = 30;                                   // pieces of the fan from side to side
const ROWS = [0.7, 2.5, 6, 11, 0.9, 1];            // where the fan is bent along a ray: metres, and the last two shares of its length
const SHINE = [0.5, 0.34, 0.2, 0.13, 0.1, 0];      // how bright it lies there
const LIFT = 0.04;                                 // metres above the ground
const COLOR = [1, 0.47, 0.11];                     // the lantern's, as light is added
const PALE = [1, 0.86, 0.6];                       // and while it has somebody in it

/**
 * How far light and sight go from a place over a level: at the height of the eye, up to the first
 * wall. What stops no bullet stops neither (a gate of posts), and a lamp post hides nobody (owner's
 * decision B-15). Doors count as they stand.
 *
 * @param {object} level  the compiled level: `colliders`, read whenever stand() is called
 * @returns {{stand: (x: number, z: number, radius: number) => void, along: (dx: number, dz: number, most: number) => number}}
 *   stand  where it goes out from, and how far it will be asked for at most
 *   along  metres to the first wall in the direction (dx, dz), a unit step; `most` when there is none nearer
 */
export function createReach(level) {
  const eye = CONFIG.player.eyeHeight;
  const near = [];
  let ax = 0;
  let az = 0;
  return {
    stand(x, z, radius) {
      ax = x;
      az = z;
      near.length = 0;
      for (const c of level.colliders) {
        if (!c.solid || c.bullets === false || c.active === false || c.tag === 'lamp' || c.minY >= eye || c.maxY <= eye) continue;
        if (c.maxX < x - radius || c.minX > x + radius || c.maxZ < z - radius || c.minZ > z + radius) continue;
        near.push(c);
      }
    },
    along(dx, dz, most) {
      let best = most;
      for (let i = 0; i < near.length; i++) {
        const c = near[i];
        let from = 0;
        let to = best;
        if (dx !== 0) {
          const t1 = (c.minX - ax) / dx;
          const t2 = (c.maxX - ax) / dx;
          from = Math.max(from, Math.min(t1, t2));
          to = Math.min(to, Math.max(t1, t2));
        } else if (ax <= c.minX || ax >= c.maxX) continue;
        if (dz !== 0) {
          const t1 = (c.minZ - az) / dz;
          const t2 = (c.maxZ - az) / dz;
          from = Math.max(from, Math.min(t1, t2));
          to = Math.min(to, Math.max(t1, t2));
        } else if (az <= c.minZ || az >= c.maxZ) continue;
        if (from < to) best = from;
      }
      return best;
    },
  };
}

/**
 * The fan on the ground, made for one run and taken away with it.
 * @param {object} ctx  the shared context: camera, scene (its fog)
 * @param {THREE.Object3D} parent  what it hangs under
 * @param {{sees: number, view: number}} G  metres ahead and degrees to either side
 * @returns {{show: Function, hide: () => void, remove: () => void, mesh: THREE.Mesh}}
 *   show(x, z, yaw, reach, pale)  it lies there now; reach: createReach() standing at (x, z);
 *                                 pale: 0 as it walks its round, 1 with somebody in it
 */
export function createGongLight(ctx, parent, G) {
  const rows = ROWS.length;
  const position = new Float32Array((RAYS + 1) * rows * 3);
  const color = new Float32Array(position.length);
  const index = [];
  for (let k = 0; k < RAYS; k++) {
    for (let r = 0; r < rows - 1; r++) {
      const a = k * rows + r;
      const b = a + rows;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // The same kind of material as the glow under what lies on the road (src/campaign/items.js): its
  // shader is there already. Made aside, so that the page's random stream stands where it stood.
  const mesh = aside(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(index);
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
  });
  mesh.name = 'gong:light';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 1;
  parent.add(mesh);
  const half = (G.view * Math.PI) / 180;

  return {
    mesh,
    show(x, z, yaw, reach, pale) {
      const r = COLOR[0] + (PALE[0] - COLOR[0]) * pale;
      const g = COLOR[1] + (PALE[1] - COLOR[1]) * pale;
      const b = COLOR[2] + (PALE[2] - COLOR[2]) * pale;
      let n = 0;
      for (let k = 0; k <= RAYS; k++) {
        const a = yaw + half * (1 - (2 * k) / RAYS);
        const dx = -Math.sin(a);
        const dz = -Math.cos(a);
        const free = reach.along(dx, dz, G.sees);
        const side = k === 0 || k === RAYS ? 0.35 : 1;
        for (let i = 0; i < rows; i++) {
          const m = i >= rows - 2 ? G.sees * ROWS[i] : ROWS[i];
          const at = Math.min(m, free);
          // Where a wall cuts it off it lies as bright as it would have there.
          let shine = SHINE[i];
          if (m > free && i > 0) {
            const from = i - 1 >= rows - 2 ? G.sees * ROWS[i - 1] : ROWS[i - 1];
            shine = from >= free ? SHINE[i - 1] : SHINE[i - 1] + ((SHINE[i] - SHINE[i - 1]) * (free - from)) / (m - from);
          }
          shine *= side * (1 + pale);
          position[n] = x + dx * at;
          position[n + 1] = LIFT;
          position[n + 2] = z + dz * at;
          color[n] = r * shine;
          color[n + 1] = g * shine;
          color[n + 2] = b * shine;
          n += 3;
        }
      }
      mesh.geometry.attributes.position.needsUpdate = true;
      mesh.geometry.attributes.color.needsUpdate = true;
      // The fog lies over it as over the ground. (Fog mixed into a light that is added would shine by itself.)
      const eye = ctx.camera ? ctx.camera.position : null;
      const fog = ctx.scene && ctx.scene.fog;
      const thick = fog && fog.density > 0 && eye ? fog.density * Math.hypot(eye.x - x, eye.z - z) : 0;
      mesh.material.color.setScalar(Math.exp(-thick * thick));
      mesh.visible = true;
    },
    hide() { mesh.visible = false; },
    remove() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
}
