// How the country between Route 13 and Willow Bend is drawn, in Node: the maize and the reeds, the tunnels, the
// water and the earth, the bus in the ditch, the station with its lamps (src/campaign/countryside.js, land.js,
// routebus.js, filmlook.js, levelworld.js). What it pins: it moves no run; whoever walks between the rows has
// plants beside him and cannot see through them; no plume and no pole stands before the sheet for who comes along the
// dyke; what one would run into is in the colliders; what is left out because walls hide it is hidden by
// walls; the bus lies in the ditch with its lamps on; the lamps on the generator go and come with it, on the ground and in the water;
// and a chapter in the town has none of it.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STEP, stage, withSquad } from '../tools/lib/squad-stage.js';

const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');
const { LEVEL: TOWN } = await import('../src/campaign/levels/c1-oldstreet.js');
const { compileLevel } = await import('../src/campaign/level.js');
const { createLevelWorld } = await import('../src/campaign/levelworld.js');
const { createFilmLook } = await import('../src/campaign/filmlook.js');
const { slope } = await import('../src/campaign/countryside.js');
const { SEAT } = await import('../src/campaign/village.js');
const { VILLAGE_SIGN } = await import('../src/campaign/villagesigns.js');

const level = compileLevel(LEVEL);
const EYE = 1.66;
const bounds = LEVEL.bounds;
const solid = (look) => LEVEL.solids.filter((q) => q.look === look);
const land = LEVEL.dress.find((d) => d.use === 'land');
const within = (r, x, z, by = 0) => x > r[0] - by && x < r[2] + by && z > r[1] - by && z < r[3] + by;

/** The world of the second chapter, looked at and given back. */
function world(scene, options = {}) {
  const s = stage({ seed: 6067, ...options });
  const w = createLevelWorld(s.ctx, level);
  w.group.updateMatrixWorld(true);
  try { return scene(w, s); } finally { w.dispose(); }
}

/** The merged meshes of one material, or of all. */
const meshes = (w, name = '') => { const list = []; w.group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && /:(south|north)$/.test(o.name) && o.name.includes(name)) list.push(o); }); return list; };

/** Every triangle of a mesh: calls back with its three corners. */
function triangles(mesh, back) {
  const { index, attributes: { position } } = mesh.geometry;
  const n = index ? index.count : position.count;
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < n; i += 3) { for (let j = 0; j < 3; j++) p[j].fromBufferAttribute(position, index ? index.getX(i + j) : i + j); back(p[0], p[1], p[2], i); }
}

/** How often a ray from `from` toward `to` meets a face that looks at it, up to `far` metres. */
function hits(list, from, to, far = Infinity) {
  const ray = new THREE.Raycaster(from, to.clone().sub(from).normalize(), 0.02, far);
  return ray.intersectObjects(list, false);
}

test('the world and the film\'s look of the second chapter draw nothing from the runs\' own random numbers', () => {
  const s = stage({ seed: 6067 });
  const was = Math.random;
  let n = 0;
  Math.random = () => { n += 1; return was(); };
  try {
    createLevelWorld(s.ctx, level).dispose();
    assert.equal(n, 0);
    createLevelWorld(s.ctx, compileLevel(TOWN)).dispose();
    assert.ok(n > 0, 'while the town\'s does, as it always did');
  } finally { Math.random = was; }
  withSquad({ size: 2, armed: true }, () => {
    const t = stage({ seed: 6067 });
    t.start({ chapter: 'c2' });
    const { chapter } = t.campaign;
    n = 0;
    Math.random = () => { n += 1; return was(); };
    try { createFilmLook(t.ctx, chapter).drop(); } finally { Math.random = was; }
    assert.equal(n, 0);
  });
});

test('a chapter in the town has no earth, no water of ponds, and hides no part of itself', () => {
  const s = stage();
  const town = createLevelWorld(s.ctx, compileLevel(TOWN));
  assert.equal(town.materials.earth, undefined);
  assert.equal(town.materials.water, undefined);
  assert.deepEqual(TOWN.dress.filter((d) => ['land', 'hedge', 'poplars', 'grass', 'pond', 'hall'].includes(d.use)), []);
  town.setVisible(true);
  town.group.traverse((o) => { if (o.isMesh && !o.isInstancedMesh) assert.deepEqual([o.geometry.drawRange.start, o.geometry.drawRange.count], [0, Infinity], o.name); });
  town.dispose();
});

test('the maize and the reeds: along every side of a row that somebody can stand before, there are plants, and behind them it is dark', () => {
  world((w) => {
    const plants = meshes(w, 'town');
    const free = (x, z) => x > bounds.minX + 0.4 && x < bounds.maxX - 0.4 && z < bounds.maxZ && !level.colliders.some((c) => c.solid && x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ);
    let looked = 0;
    let grown = 0;
    const bare = [];
    for (const s of [...solid('crop'), ...solid('reed')]) {
      const [x0, z0, x1, z1] = s.r;
      const sides = [[1, 0, x1, 'z'], [-1, 0, x0, 'z'], [0, 1, z1, 'x'], [0, -1, z0, 'x']];
      for (const [nx, nz, edge, along] of sides) {
        const [a, b] = along === 'x' ? [x0, x1] : [z0, z1];
        for (let t = Math.max(a, along === 'x' ? bounds.minX : -1e9) + 0.9; t < Math.min(b, along === 'x' ? bounds.maxX : 1e9) - 0.8; t += 1.7) {
          const [x, z] = along === 'x' ? [t, edge] : [edge, t];
          if (!free(x + nx * 1.2, z + nz * 1.2)) continue;
          looked += 1;
          for (const y of [0.5, 1.2, 1.55]) {
            const from = new THREE.Vector3(x + nx * 1.2, y, z + nz * 1.2);
            const met = hits(plants, from, new THREE.Vector3(x - nx, y, z - nz), 2.6);
            const dark = met.filter((h) => h.uv.x > 896 / 1024 && h.uv.y > 1 - 768 / 1024 && h.uv.y < 1 - 544 / 1024).length;
            if (!dark) bare.push(`${s.look} ${s.r}: ${x.toFixed(1)}, ${z.toFixed(1)} at ${y}`);
            if (met.length > dark) grown += 1;
          }
        }
      }
    }
    assert.ok(looked > 400, `${looked}`);
    assert.deepEqual(bare.slice(0, 8), []);
    assert.ok(grown / (looked * 3) > 0.97, `${grown} of ${looked * 3}`);
  });
});

test('the dark behind the plants ends behind the plants of the next side: at a corner one sees leaves and no edge of a sheet', () => {
  world((w) => {
    const stands = [...solid('crop'), ...solid('reed')];
    const holds = (q, x, z) => x > q.r[0] && x < q.r[2] && z > q.r[1] && z < q.r[3];
    let sheets = 0;
    const bare = [];
    for (const mesh of meshes(w, 'town')) {
      const { position, uv } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        if (!(uv.getX(i) > 896 / 1024 && uv.getY(i) > 1 - 768 / 1024 && uv.getY(i) < 1 - 544 / 1024)) continue;
        const [x, z] = [position.getX(i), position.getZ(i)];
        const s = stands.find((q) => within(q.r, x, z, 0.02));
        if (!s) continue;                                  // the plants across the end of a way
        sheets += 1;
        const [x0, z0, x1, z1] = s.r;
        for (const [px, pz, far] of [[x1 + 0.1, (z0 + z1) / 2, x1 - x], [x0 - 0.1, (z0 + z1) / 2, x - x0], [(x0 + x1) / 2, z1 + 0.1, z1 - z], [(x0 + x1) / 2, z0 - 0.1, z - z0]]) {
          const open = within([bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ], px, pz) && !stands.some((q) => q.look === s.look && holds(q, px, pz));
          if (open && far < 0.3) bare.push(`${s.look} ${s.r}: ${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
      }
    }
    assert.ok(sheets > 400, `${sheets}`);
    assert.deepEqual([...new Set(bare)].slice(0, 8), []);
  });
});

test('where the dark sheet ends it has a straight edge: leaves stand before every one of them, and reach over it', () => {
  world((w) => {
    /** The feet of the cards of some pictures, each as its left and its right corner. */
    const feet = (names) => {
      const rects = names.map((n) => VILLAGE_SIGN[n]);
      const list = [];
      for (const mesh of meshes(w, 'town')) {
        const { position, uv } = mesh.geometry.attributes;
        const is = (i) => i < position.count && rects.some(([x, y, rw, rh]) => uv.getX(i) * 1024 > x && uv.getX(i) * 1024 < x + rw && (1 - uv.getY(i)) * 1024 > y && (1 - uv.getY(i)) * 1024 < y + rh);
        for (let i = 0; i < position.count;) {
          if (!is(i)) { i += 1; continue; }
          list.push([2, 3].map((v) => [position.getX(i + v), position.getZ(i + v)]));
          i += 4;
        }
      }
      return list;
    };
    const sheets = feet(['inside']);
    const plants = feet(['maize', 'maize2', 'reeds']);
    const near = ([ax, az], [bx, bz], by) => Math.hypot(ax - bx, az - bz) < by;
    let ends = 0;
    const bare = [];
    for (const sheet of sheets) {
      for (const i of [0, 1]) {
        const [end, other] = [sheet[i], sheet[1 - i]];
        // (Two sheets in a row overlap by a hand's breadth; where a side ends at the map's edge, or at more plants, nobody comes by.)
        if (sheets.some((q) => q !== sheet && q.some((c) => near(c, end, 0.06)))) continue;
        const s = [...solid('crop'), ...solid('reed')].find((q) => within(q.r, ...end, 0.02));
        if (!s) continue;
        const long = Math.hypot(end[0] - other[0], end[1] - other[1]);
        const [ux, uz] = [(end[0] - other[0]) / long, (end[1] - other[1]) / long];
        const beyond = [end[0] + ux * 1.2, end[1] + uz * 1.2];
        if (!within([bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ], ...beyond) || [...solid('crop'), ...solid('reed')].some((q) => within(q.r, ...beyond))) continue;
        ends += 1;
        // A plant's card that crosses the line of the edge within a step before it, and goes on for a hand's breadth or more.
        const over = plants.some(([a, b]) => {
          const at = (c) => [(c[0] - end[0]) * ux + (c[1] - end[1]) * uz, (c[0] - end[0]) * -uz + (c[1] - end[1]) * ux];
          const [[a0, a1], [b0, b1]] = [at(a), at(b)];
          if (Math.min(a0, b0) > -0.3 || Math.max(a0, b0) < 0.3) return false;
          const deep = a1 + ((b1 - a1) * (0 - a0)) / (b0 - a0);
          return Math.abs(deep) > 0.005 && Math.abs(deep) < 0.2;
        });
        if (!over) bare.push(`${s.look} ${s.r}: ${end.map((v) => v.toFixed(2))}`);
      }
    }
    assert.ok(ends > 80, `${ends}`);
    assert.deepEqual(bare.slice(0, 8), []);
  });
});

test('no row of maize ends at the side of the map: an aisle that runs into it ends before more maize', () => {
  world((w) => {
    const plants = meshes(w, 'town');
    for (const z of [-6.5, -16.5, -27.5, -37.5, -48.5, -105.5, -115.5, -126.5, -137.5, -148.5]) {
      for (const side of [-1, 1]) {
        const met = hits(plants, new THREE.Vector3(side * 26, EYE, z), new THREE.Vector3(side * 40, EYE, z), 12);
        assert.ok(met.length >= 2, `${side}, ${z}: ${met.length}`);
      }
    }
  });
});

test('from the last crossing and the last leg of the dyke nothing that is drawn stands before the sheet: no plume, no willow, no pole, no roof', () => {
  world((w) => {
    const all = meshes(w);
    for (const m of all) m.material = Object.assign(m.material.clone(), { side: THREE.DoubleSide });
    const sheet = LEVEL.solids.find((q) => q.look === 'sheet');
    const share = (x, z) => {
      let n = 0;
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 3; j++) {
          const to = new THREE.Vector3(sheet.r[0] + 0.7 + i * 2, 5 + j, sheet.r[3] + 1.6);
          const from = new THREE.Vector3(x, EYE, z);
          if (!hits(all, from, to, from.distanceTo(to)).length) n += 1;
        }
      }
      return n / 21;
    };
    // Where the way turns toward the village, and along its last leg: the picture is free to the eye, or nearly.
    const seen = [[-9, -300.2], [-7.4, -300.6], [-5.4, -300.6], [4.4, -307], [4.4, -314], [4.6, -321]].map(([x, z]) => +share(x, z).toFixed(2));
    assert.ok(seen.every((v) => v >= 0.5) && seen.filter((v) => v > 0.7).length >= 5, `${seen}`);
    for (const m of all) m.material.dispose();
  });
});

test('whatever is drawn between a knee and an eye on the road is in the colliders, or stands in water', () => {
  world((w) => {
    const waters = LEVEL.solids.filter((q) => q.kind === 'water');
    const near = (x, z, by) => level.colliders.some((c) => c.solid && x > c.minX - by && x < c.maxX + by && z > c.minZ - by && z < c.maxZ + by) || waters.some((q) => within(q.r, x, z, 0.12));
    const loose = new Map();
    const at = new THREE.Vector3();
    for (const mesh of meshes(w)) {
      triangles(mesh, (a, b, c) => {
        // Corners and middles, so that a rail or a rope between two posts is met too.
        for (const [p, q] of [[a, a], [b, b], [c, c], [a, b], [b, c], [c, a]]) {
          at.addVectors(p, q).multiplyScalar(0.5);
          if (at.z < -350.9 || at.y < 0.62 || at.y > 1.6 || Math.abs(at.x) > bounds.maxX - 0.2 || at.z > bounds.maxZ - 4) continue;
          if (!near(at.x, at.z, 0.42)) loose.set(`${mesh.name} ${at.x.toFixed(0)}, ${at.z.toFixed(0)}`, at.y.toFixed(2));
        }
      });
    }
    // The stone and the posts beside the road, between its edge and the ditch, are what one brushes past.
    const left = [...loose].filter(([k]) => { const [x, z] = k.split(' ').slice(1).map(parseFloat); return !(z >= 6 && z <= 7) || Math.abs(x) > 30; });
    assert.deepEqual(left, []);
  });
});

/** Whether a wall, a house or a shut door stands between an eye and a point: the solids as high as their colliders are. */
function walled(ex, ez, x, y, z, eye = EYE) {
  return LEVEL.solids.some(({ r, h, kind }) => {
    if (h < 2 || kind === 'water') return false;
    let from = 0;
    let to = 1;
    for (const [p, d, lo, hi] of [[ex, x - ex, r[0], r[2]], [ez, z - ez, r[1], r[3]], [eye, y - eye, -1, h]]) {
      if (Math.abs(d) < 1e-9) { if (p < lo || p > hi) return false; continue; }
      from = Math.max(from, Math.min((lo - p) / d, (hi - p) / d));
      to = Math.min(to, Math.max((lo - p) / d, (hi - p) / d));
    }
    return from < to;
  });
}

test('what is left out while one stands on the ground, or on the dyke, is behind walls from everywhere there', () => {
  world((w, s) => {
    const eye = s.ctx.camera.position;
    const parts = (y) => { eye.y = y; w.update(STEP); return new Map(meshes(w).map((m) => [m.name, m.visible ? { ...m.geometry.drawRange } : null])); };
    w.setVisible(true);
    w.setDoor('shutterS', 0);
    w.setDoor('shutterN', 1);
    const free = (x, z) => !level.colliders.some((c) => c.solid && x > c.minX - 0.3 && x < c.maxX + 0.3 && z > c.minZ - 0.3 && z < c.maxZ + 0.3);
    const grid = (r, by) => { const list = []; for (let x = r[0]; x <= r[2]; x += by) for (let z = r[1]; z <= r[3]; z += by) if (free(x, z)) list.push([x, z]); return list; };
    for (const [z, eyes, all] of [[-360, [[-5.7, -351.8], [-4, -351.6], [-2.3, -351.8], ...grid([-28, -383.4, 28, -352.4], 2.6)], false], [-300, [...grid([2.4, -322.6, 7.6, -203], 3), ...grid([-13.6, -304.6, 7.6, -299.4], 2.4)], true]]) {
      eye.set(0, EYE, z);
      const shown = parts(EYE);
      let gone = 0;
      let seen = 0;
      for (const m of meshes(w, 'north')) {
        const range = shown.get(m.name);
        const n = m.geometry.index.count;
        let k = 0;
        triangles(m, (a, b, c, i) => {
          if (range && i >= range.start && i < range.start + range.count) return;
          gone += 1;
          if ((k++) % 9) return;
          const [x, y, tz] = [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3];
          // Beyond 130 m nothing is left of it in the fog.
          for (const [ex, ez] of eyes) if (Math.hypot(ex - x, ez - tz) < 130 && !walled(ex, ez, x, y, tz) && !(all && tz < -385.2)) { seen += 1; assert.fail(`${m.name}: ${x.toFixed(1)}, ${y.toFixed(2)}, ${tz.toFixed(1)} from ${ex.toFixed(1)}, ${ez.toFixed(1)}`); }
        });
        assert.ok(n > 0);
      }
      assert.ok(gone > 1500, `${gone} triangles are not drawn`);
      assert.equal(seen, 0);
      // From higher up one looks over the walls: then all of it is there.
      for (const [name, range] of parts(3)) if (name.endsWith('north')) assert.ok(range && range.start === 0, name);
      for (const m of meshes(w, 'north')) assert.ok(m.geometry.drawRange.count >= m.geometry.index.count, m.name);
    }
    // In the lane between them nothing is left out.
    eye.set(5, EYE, -335);
    parts(EYE);
    for (const m of meshes(w, 'north')) assert.ok(m.visible && m.geometry.drawRange.start === 0 && m.geometry.drawRange.count >= m.geometry.index.count, m.name);
  });
});

test('the bus lies in the ditch: down at its door side, its door open, its lamps on, and so again after it was put back', () => {
  world((w) => {
    const { bus } = w;
    const { ditch } = LEVEL.props[0];
    const up = new THREE.Vector3();
    const look = () => {
      bus.group.updateMatrixWorld(true);
      up.set(0, 1, 0).transformDirection(bus.group.matrixWorld);
      assert.ok(up.y > 0.9 && up.y < 0.995, `it leans: ${up.y}`);
      assert.deepEqual([bus.group.position.x, bus.group.position.y, bus.group.position.z].map((v) => +v.toFixed(3)), [ditch.x, ditch.y, ditch.z]);
      assert.deepEqual([bus.state.door, bus.state.lights, bus.state.cabin, bus.state.warning], [1, true, true, true]);
      // Every lamp of it is where the bus is, not where it would stand on the road.
      const [x, z] = [LEVEL.props[0].x, LEVEL.props[0].z];
      for (const i of Object.values(bus.heads)) { const h = w.lampHeads[i]; assert.ok(h.lit && Math.hypot(h.x - x, h.z - z) < 11 && h.y >= 1.5, `${h.x}, ${h.y}, ${h.z}`); }
    };
    look();
    bus.setLights(false);
    bus.setDoor(0);
    bus.reset();
    look();
  });
});

test('the lamps that hang on the generator go out with it and come up again with it, on the ground and in the water, and are never put out for the runs', () => {
  withSquad({ size: 2, armed: true }, () => {
    const s = stage({ seed: 6068 });
    s.ctx.debug.god = true;
    s.start({ chapter: 'c2' });
    const film = s.campaign.part('film');
    const w = s.campaign.chapter.world;
    const yard = LEVEL.lamps.findIndex((l) => l.zone === LEVEL.film.fed);
    const lane = LEVEL.lamps.findIndex((l) => l.zone === 'village');
    const fed = [yard, ...w.lampHeads.flatMap((h, i) => (h.fed ? [i] : []))];
    assert.equal(fed.length, 3, 'the one of the yard, and two tubes in the workshop');
    const { snapshot } = film.core;
    let gen = 'runs';
    film.core.snapshot = () => ({ ...snapshot.call(film.core), gen });
    const on = (seconds) => { const seen = []; for (let i = 0; i < seconds * 60; i++) { s.step(); w.update(STEP); seen.push(w.lampHeads[yard].flicker); } return seen; };
    const water = w.materials.water.uniforms.uLamps.value;
    const { x } = LEVEL.lamps[yard];
    const shown = () => water.find((l) => l.w >= 0 && Math.abs(l.x - x) < 2 && Math.abs(l.z - LEVEL.lamps[yard].z) < 2).w;
    on(0.5);
    assert.deepEqual([...fed.map((i) => w.lampHeads[i].flicker), shown()], [1, 1, 1, 1]);
    gen = 'dies';
    const weak = on(4);
    assert.ok(weak.every((v) => v < 0.75) && Math.max(...weak) - Math.min(...weak) > 0.1, 'it stutters');
    let turns = 0;
    for (let i = 2; i < weak.length; i++) if (weak[i - 1] > weak[i - 2] + 1e-9 && weak[i] < weak[i - 1] - 1e-9) turns += 1;
    assert.ok(turns / 4 <= 3, `${turns / 4} times a second`);
    gen = 'dead';
    on(0.2);
    assert.deepEqual([...fed.map((i) => w.lampHeads[i].flicker), shown()], [0, 0, 0, 0]);
    assert.ok(fed.every((i) => w.lampHeads[i].lit), 'they are dark, not put out: nothing that asks for burning lamps hears of it');
    assert.equal(w.lampHeads[lane].flicker, 1, 'and the village has its own line');
    gen = 'runs';
    const rising = on(1.4);
    assert.ok(rising[0] < 0.1 && rising[rising.length - 1] === 1);
  });
});

test('the light over the threshing ground lies on the plants and on the water while the film plays, and is gone from both in the dark', () => {
  withSquad({ size: 2, armed: true }, () => {
    const s = stage({ seed: 6069 });
    s.ctx.debug.god = true;
    s.start({ chapter: 'c2' });
    const film = s.campaign.part('film');
    const w = s.campaign.chapter.world;
    assert.equal(w.materials.water.uniforms.uFilm.value, w.filmLight, 'one light for both');
    const { snapshot } = film.core;
    let now = { film: 'play', light: 1 };
    film.core.snapshot = () => ({ ...snapshot.call(film.core), ...now });
    const on = (seconds) => { for (let i = 0; i < seconds * 60; i++) s.step(); };
    on(1);
    assert.ok(w.filmLight.r > 0.05 && w.filmLight.b > 0.05, `${w.filmLight.r}`);
    now = { film: 'dark', light: 0 };
    on(1);
    assert.deepEqual([w.filmLight.r, w.filmLight.g, w.filmLight.b], [0, 0, 0]);
  });
});

test('a stand of plants is in its own shade up to the height of a head, and in the light above it: whoever stands before it is lighter than it', () => {
  world((w) => {
    const shader = { uniforms: {}, fragmentShader: '#include <map_fragment>\n#include <emissivemap_fragment>' };
    w.materials.town.onBeforeCompile(shader);
    const [, share, from, to] = /diffuseColor\.rgb \*= mix\( ([\d.]+), 1\.0, smoothstep\( ([\d.]+), ([\d.]+), vMapUv\.y \) \)/.exec(shader.fragmentShader).map(Number);
    const [, top, , high] = VILLAGE_SIGN.maize;
    const metres = (v) => ((v * 1024 - (1024 - top - high)) / high) * 2.72;          // a card of maize is 2.72 m high
    assert.ok(share <= 0.6, `${share} of its light`);
    assert.ok(metres(from) > 1.4 && metres(from) < 1.75, `the shade is whole up to ${metres(from).toFixed(2)} m`);
    assert.ok(metres(to) > 1.9 && metres(to) < 2.5, `the light is whole from ${metres(to).toFixed(2)} m`);
  });
});

test('the name of the village is what one looks at from the last leg of the dyke to the end of the lane', () => {
  world((w) => {
    const board = LEVEL.dress.find((d) => d.use === 'writing' && d.id === 'village');
    const list = meshes(w);
    for (const z of [-305, -315, -322, -335, -342]) {
      const [hit] = hits(list, new THREE.Vector3(5, EYE, z), new THREE.Vector3(board.x, board.y, board.z));
      assert.ok(hit && Math.abs(hit.point.z - board.z) < 0.15 && hit.object.name.includes('town'), `from z ${z}: ${hit && [hit.object.name, hit.point.z.toFixed(2)]}`);
    }
  });
});

test('what stands on the table is drawn on the ground and in the lane, the cloth and its beam as far as the dyke, and none of it from the road', () => {
  withSquad({ size: 2, armed: true }, () => {
    const s = stage({ seed: 6070 });
    s.ctx.debug.god = true;
    s.start({ chapter: 'c2' });
    const part = (name) => s.ctx.scene.getObjectByName(name).visible;
    const at = (x, z) => { s.put(x, z); for (let i = 0; i < 12; i++) s.step(); return ['film:cloth', 'film:beam', 'film:reels'].map(part); };
    assert.deepEqual(at(-2, -160), [false, false, false]);
    assert.deepEqual(at(5, -206), [true, true, false]);
    assert.deepEqual(at(5, -330), [true, true, true]);
  });
});

test('earth and water go with the chapter', () => {
  const s = stage();
  const w = createLevelWorld(s.ctx, level);
  const gone = [];
  for (const m of ['earth', 'water']) w.materials[m].addEventListener('dispose', () => gone.push(m));
  w.materials.earth.map.addEventListener('dispose', () => gone.push('picture'));
  w.dispose();
  assert.deepEqual(gone.sort(), ['earth', 'picture', 'water']);
});

test('a piece with four corners looks at whoever sees its corners in their order', () => {
  const k = { buckets: new Map() };
  slope(k, { mat: 'matte' }, [[-1, 2, 0], [1, 2, 0], [1, 0, 0], [-1, 0, 0]]);
  const [g] = k.buckets.get('matte');
  assert.ok(g.attributes.normal.getZ(0) > 0.99);
});

test('the storehouse: a row of sacks to sit on along its back wall, a lamp before them that nobody has lit, and it takes no light from the way until somebody does', () => {
  world((w) => {
    const [sacks] = solid('sacks');
    const [x0, z0, x1, z1] = sacks.r;
    assert.ok(SEAT > 0.4 && SEAT < 0.5 && x1 - x0 > 9);
    // In the front half of it nothing is higher than one sits; and the pile is no higher than its collider.
    const at = new THREE.Vector3();
    for (const mesh of meshes(w, 'matte')) {
      triangles(mesh, (a, b, c) => {
        for (const p of [a, b, c]) {
          at.copy(p);
          if (!within(sacks.r, at.x, at.z)) continue;
          assert.ok(at.y <= sacks.h + 0.05, `${at.y}`);
          if (at.z > z1 - 0.36 && at.x > x0 + 2 && at.x < x1 - 2) assert.ok(at.y <= SEAT + 0.03, `${at.x}, ${at.y}, ${at.z}`);
        }
      });
    }
    const pin = w.pin('oil');
    const glow = w.glows.find((g) => g.id === 'oil');
    assert.deepEqual([pin.lit, pin.level, glow.lit], [false, 0, false]);
    assert.ok(pin.x > x0 && pin.x < x1 && pin.z > z1 + 1 && pin.z < z1 + 4 && pin.y > 1.95, 'over the heads, before the faces');
    assert.ok(z0 < z1);
  });
});

test('the air over the land is asked and never written: the sky\'s own numbers are as they were', () => {
  const s = stage();
  const sky = { uHorizon: { value: new THREE.Color(0x334455) }, uZenith: { value: new THREE.Color(0x101820) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonColor: { value: new THREE.Color(1, 1, 1) } };
  s.ctx.arena.world.shared.sky = sky;
  const was = JSON.stringify(sky);
  const w = createLevelWorld(s.ctx, level);
  assert.equal(w.materials.water.uniforms.uHorizon, sky.uHorizon, 'the water goes dark in the same moment as the sky');
  w.setVisible(true);
  for (let i = 0; i < 10; i++) w.update(STEP);
  w.dispose();
  assert.equal(JSON.stringify(sky), was);
  assert.ok(land.water > 0.4);
});
