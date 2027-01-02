// How the village of the second chapter is drawn, and what the film's light does to it, in Node: its own sheet
// of signs (src/campaign/villagesigns.js), the builders of its threshing ground (src/campaign/village.js), the
// lights that are pinned (src/campaign/levelworld.js), and what moves there (src/campaign/filmlook.js). What
// it pins: every region of the sheet has its own place and every word is Chinese on both pages; a chapter in the
// town never paints it; a pinned light goes before every lamp while one is near it, and never makes a seventh;
// nothing that is drawn stands higher than 2.2 m between the way in and the picture; nobody walks through what is
// as high as a table; the one number of the film works every light there is, and one stretch of the way burns at a
// time; who watches is dark against the cloth; and everything that was made for the chapter goes with it.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { NORTH, STEP, stage, withSquad } from '../tools/lib/squad-stage.js';

const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');
const { LEVEL: TOWN } = await import('../src/campaign/levels/c1-oldstreet.js');
const { compileLevel } = await import('../src/campaign/level.js');
const { createLevelWorld } = await import('../src/campaign/levelworld.js');
const { FREE, VILLAGE_SIGN, VILLAGE_WORDS, villageSigns } = await import('../src/campaign/villagesigns.js');
const { TOWN_SIGN } = await import('../src/campaign/signs.js');
const { AIR } = await import('../src/campaign/filmlook.js');
const { MACHINE, TIN_ASIDE, TIN_UP } = await import('../src/campaign/village.js');
const { BRIGHT, CLOTH } = await import('../src/campaign/cloth.js');
const { setLanguage } = await import('../src/i18n.js');

const close = (a, b, by = 1e-6) => Math.abs(a - b) <= by;

/** The second chapter with the arena's air to lend, and a list of its six lights as they were last written. */
function show(scene, options = {}) {
  return withSquad({ size: 2, armed: true }, () => {
    const s = stage({ seed: 6061, ...options });
    s.ctx.debug.god = true;
    const { shared } = s.ctx.arena.world;
    s.lights = Array.from({ length: 6 }, () => ({}));
    shared.setLamp = (i, x, y, z, color, reach, power) => { Object.assign(s.lights[i], { x, y, z, color, reach, power }); };
    Object.assign(shared, { hemi: new THREE.HemisphereLight(1, 1, 1.35), sky: { uHorizon: { value: new THREE.Color(0x334455) } } });
    s.ctx.renderer.toneMappingExposure = 1;
    s.film = () => s.campaign.part('film');
    s.snap = () => s.film().snapshot();
    s.world = () => s.campaign.chapter.world;
    s.until = (done, max = 60) => { for (let i = 0; i < max * 60; i++) { if (done()) return i * STEP; s.step(); s.world().update(STEP); } return Infinity; };
    s.on = (seconds) => { for (let i = 0; i < seconds * 60; i++) { s.step(); s.world().update(STEP); } };
    s.start({ chapter: 'c2' });
    return scene(s);
  });
}

/** On the threshing ground while the tail of the reel runs, the audience seated. */
function ground(scene, options) {
  return show((s) => {
    const { film } = LEVEL;
    const metres = s.campaign.chapter.fields.metresAt(4.5, -330);
    assert.ok(metres > film.metres.until);
    s.put(4.6, -330, NORTH);
    s.film().ready(s.campaign.chapter);
    s.mates().forEach((b) => b.pos.set(4, 0, -329));
    s.on(0.2);
    s.put(-4, -353, NORTH);
    s.mates().forEach((b) => b.pos.set(-3.4, 0, -352.4));
    s.on(0.2);
    assert.equal(s.snap().state, 'tail');
    return scene(s);
  }, options);
}

test('the village\'s sheet: every region has a place of its own, inside the sheet and beside what is still free', () => {
  // The floor is painted 16 points beyond its edges.
  const rects = [...Object.entries(VILLAGE_SIGN).map(([name, r]) => (name === 'floor' ? [name, [r[0] - 16, r[1] - 16, r[2] + 32, r[3] + 32]] : [name, r])), ...FREE.map((r, i) => [`free ${i}`, r])];
  for (const [name, [x, y, w, h]] of rects) assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1024 && y + h <= 1024, name);
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const [[a, p], [b, q]] = [rects[i], rects[j]];
      assert.ok(p[0] + p[2] <= q[0] || q[0] + q[2] <= p[0] || p[1] + p[3] <= q[1] || q[1] + q[3] <= p[1], `${a} lies on ${b}`);
    }
  }
  assert.deepEqual(VILLAGE_SIGN.shutter, TOWN_SIGN.shutter, 'a shutter is looked for where the town has it (src/campaign/levelworld.js)');
});

test('the village\'s sheet: what is on its walls is painted once, in Chinese, on the English page as on the other', () => {
  const written = (lang) => {
    const words = [];
    const grade = { addColorStop() {} };
    const g = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...args) => { if (k === 'fillText') words.push(String(args[0])); return grade; }), set: (o, k, v) => { o[k] = v; return true; } });
    setLanguage(lang);
    try {
      const signs = villageSigns({ width: 1024, height: 1024, getContext: () => g });
      assert.equal(signs.left, Object.keys(VILLAGE_SIGN).length);
      assert.equal(signs.next(99), 0);
      assert.equal(signs.next(1), 0, 'nothing is left to be painted a second time');
    } finally { setLanguage('zh'); }
    return words;
  };
  const words = written('zh');
  assert.deepEqual(written('en'), words);
  const all = words.join('').replace(/\s/g, '');
  for (const [name, say] of Object.entries(VILLAGE_WORDS)) {
    assert.ok(VILLAGE_SIGN[name], name);
    for (const ch of say.replace(/[\s《》]/g, '')) assert.ok(all.includes(ch), `${name}: ${ch}`);
  }
  assert.ok(!/[A-Za-z]/.test(all), all);
});

test('on the English page the town\'s sheet is painted over, and the village\'s is not', () => {
  const s = stage();
  const paintedOver = (level) => {
    const world = createLevelWorld(s.ctx, compileLevel(level));
    const { map } = world.materials.town;
    const before = map.version;
    setLanguage('en');
    try { world.setVisible(true); } finally { setLanguage('zh'); world.setVisible(false); }
    const n = map.version - before;
    world.dispose();
    return n > 0;
  };
  assert.deepEqual([paintedOver(TOWN), paintedOver(LEVEL)], [true, false]);
});

test('a chapter in the town has no pinned light and none of the village; one in the village has the lights its film works', () => {
  const s = stage();
  const town = createLevelWorld(s.ctx, compileLevel(TOWN));
  for (const id of ['clothW', 'clothE', 'desk', 'guide']) assert.equal(town.pin(id), null);
  assert.equal(TOWN.dress.some((d) => d.use === 'signs' || VILLAGE_SIGN[d.id] && !TOWN_SIGN[d.id]), false);
  const village = createLevelWorld(s.ctx, compileLevel(LEVEL));
  for (const id of ['clothW', 'clothE', 'desk', 'guide']) assert.equal(village.pin(id).level, 0, `${id} is dark until somebody works it`);
  for (const id of ['lanternW', 'lanternE', 'field0', 'field1']) assert.equal(village.pin(id).level, 1, `${id} burns by itself`);
  assert.equal(town.materials.town.customProgramCacheKey() === village.materials.town.customProgramCacheKey(), false, 'two sheets that glow differently are two programs');
  town.dispose();
  village.dispose();
});

test('a pinned light goes before every lamp while the camera is near it; there are never more than six; and it is let go again', () => {
  const s = stage();
  const lights = Array.from({ length: 6 }, () => ({}));
  s.ctx.arena.world.shared.setLamp = (i, x, y, z, color, reach, power) => { assert.ok(i >= 0 && i < 6); Object.assign(lights[i], { x, z, power }); };
  const lamps = Array.from({ length: 8 }, (_, i) => ({ x: -10.5 + i * 3, z: -351.2, zone: 'ground', arm: 's' }));
  const world = createLevelWorld(s.ctx, compileLevel({ ...LEVEL, lamps }));
  world.setVisible(true);
  Object.assign(world.pin('guide'), { x: -8.5, z: -372 });
  for (const id of ['clothW', 'clothE', 'desk', 'guide']) world.pin(id).level = 1;
  const on = (id) => { const p = world.pin(id); return lights.filter((l) => l.power > 0 && l.x === p.x && l.z === p.z).length; };
  const at = (x, z) => { s.ctx.camera.position.set(x, 1.7, z); for (let i = 0; i < 120; i++) world.update(STEP); };
  at(0, -352);
  assert.deepEqual(['clothW', 'clothE', 'desk', 'guide'].map(on), [1, 1, 1, 1], 'though six of eight lamps are nearer');
  assert.equal(lights.filter((l) => l.power > 0).length, 6, 'and two lamps have the two that are left');
  world.pin('desk').lit = false;
  at(0, -352);
  assert.deepEqual([on('desk'), lights.filter((l) => l.power > 0).length], [0, 6]);
  at(0, -100);
  assert.deepEqual(['clothW', 'clothE', 'desk', 'guide'].map(on), [0, 0, 0, 0]);
  world.dispose();
});

test('the threshing ground: nothing that is drawn stands higher than 2.2 m between the way in and the picture', () => {
  const s = stage();
  const world = createLevelWorld(s.ctx, compileLevel(LEVEL));
  const { sheet } = LEVEL.film;
  const seen = [];
  const at = new THREE.Vector3();
  world.group.updateMatrixWorld(true);
  world.group.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const { position } = o.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld);
      // Up to the cloth's own poles and ropes, which are nearer to it than 1 m.
      if (at.z < -351.2 && at.z > sheet.z + 1 && Math.abs(at.x - sheet.x) < sheet.half + 1 && at.y > 2.2 + 1e-6) seen.push(`${o.name}: ${at.x.toFixed(1)}, ${at.y.toFixed(2)}, ${at.z.toFixed(1)}`);
    }
  });
  assert.deepEqual(seen, []);
  for (const [, y, , r] of MACHINE.reels) assert.ok(y + r <= 2.2, 'nor do the reels, which turn');
  // And the lamps of the way hang under it, too.
  const bulbs = world.glows.filter((g) => /^way\d/.test(g.id));
  assert.ok(LEVEL.film.way.every((_, i) => bulbs.some((g) => g.id === `way${i}`)));
  for (const g of bulbs) assert.ok(g.y > 1.4 && g.y < 2.2, `${g.id}: ${g.y}`);
  world.dispose();
});

test('the threshing ground: whatever is as high as a table is in the colliders, and the tin of either yard lies on one of them', () => {
  const level = compileLevel(LEVEL);
  for (const [x, z] of LEVEL.film.tins) {
    const lies = x + Math.sign(x) * TIN_ASIDE;
    const under = LEVEL.solids.find((q) => q.look === 'cart' && lies > q.r[0] && lies < q.r[2] && z > q.r[1] && z < q.r[3]);
    assert.ok(under, `the tin at ${x}, ${z}`);
    assert.ok(TIN_UP >= under.h - 0.02 && TIN_UP < under.h + 0.1);
    assert.ok(!level.colliders.some((c) => c.solid && x > c.minX - 0.35 && x < c.maxX + 0.35 && z > c.minZ - 0.35 && z < c.maxZ + 0.35), 'and one can stand where one takes it');
  }
});

test('the audience\'s seats: nobody stands in a bench or in a stool somebody brought', () => {
  const stools = LEVEL.dress.filter((d) => d.use === 'stools').flatMap((d) => d.at);
  assert.ok(stools.length > 10);
  for (const [x, z] of LEVEL.film.seats) {
    for (const q of LEVEL.solids) if (q.h > 0.21) assert.ok(x < q.r[0] - 0.3 || x > q.r[2] + 0.3 || z < q.r[1] - 0.3 || z > q.r[3] + 0.3, `${x}, ${z} in ${q.look || q.kind} ${q.r}`);
    for (const [sx, sz] of stools) assert.ok(Math.hypot(x - sx, z - sz) > 0.7, `${x}, ${z} on the stool at ${sx}, ${sz}`);
  }
});

test('the light of it: one number works the cloth, the two lights behind it, the air and the glow; in the dark nothing of it is left', () => {
  ground((s) => {
    const { shared } = s.ctx.arena.world;
    const cloth = s.ctx.scene.getObjectByName('film:cloth');
    const parts = ['film:beam', 'film:shadows'].map((name) => s.ctx.scene.getObjectByName(name));
    const [west, east] = ['clothW', 'clothE'].map((id) => s.world().pin(id));
    s.on(1);
    // (A run begins with the wolves on the cloth, and the place is as bright as the picture is.)
    assert.ok(west.level > 0.7 && west.level === east.level && close(west.level, cloth.material.uniforms.uLight.value * BRIGHT.fire, 0.02), `${west.level}`);
    assert.deepEqual(parts.map((m) => m.visible), [true, true]);
    assert.ok(shared.hemi.intensity < AIR.road.play.sky / 2 && s.ctx.renderer.toneMappingExposure < 1, 'the sky is little beside it');
    assert.ok(close(cloth.material.uniforms.uKeep.value * s.ctx.renderer.toneMappingExposure, 1), 'and the cloth is as bright as ever');
    // Where the reel lies, and then to the machine: the dark in which it is changed.
    const { tins } = LEVEL.film;
    for (const [x, z] of tins) { s.put(x, z); s.on(0.4); if (s.snap().tin !== 'lies') break; }
    s.put(-4.5, -365.7);
    s.st.use = true;
    assert.ok(s.until(() => s.snap().film === 'dark', 6) < 6);
    s.on(0.7);
    s.st.use = false;
    assert.deepEqual([west.level, east.level, cloth.material.uniforms.uLight.value], [0, 0, 0]);
    assert.deepEqual(parts.map((m) => m.visible), [false, false]);
    assert.deepEqual([shared.hemi.intensity, shared.moon.intensity, s.ctx.renderer.toneMappingExposure].map((v) => +v.toFixed(6)), [AIR.ground.dark.sky, AIR.ground.dark.moon, AIR.ground.dark.eye]);
  });
});

test('the glow over the horizon: it stands over the sheet and is seen from the road alone, white while it plays, brown in the tell, gone in the dark', () => {
  show((s) => {
    const glow = s.ctx.scene.getObjectByName('film:glow');
    const { sheet } = LEVEL.film;
    s.on(0.2);
    const { position: eye } = s.ctx.camera;
    assert.ok(glow.visible);
    const [ax, az] = [glow.position.x - eye.x, glow.position.z - eye.z];
    assert.ok(close(Math.atan2(ax, az), Math.atan2(sheet.x - eye.x, sheet.z - eye.z), 1e-6) && Math.hypot(ax, az) < 180, 'where the sheet is, but no farther than is drawn');
    const white = glow.material.color.clone();
    const [x, z] = [LEVEL.start.x, -40];
    s.put(x, z);
    assert.ok(s.until(() => s.snap().film === 'tell', 20) < 20);
    s.on(1.4);
    const brown = glow.material.color;
    assert.ok(brown.b / brown.r < (white.b / white.r) * 0.7, 'it browns before it goes');
    assert.ok(s.until(() => s.snap().film === 'dark', 5) < 5);
    s.on(0.8);
    assert.equal(glow.visible, false);
  });
  ground((s) => assert.equal(s.ctx.scene.getObjectByName('film:glow').visible, false, 'from the ground one sees the cloth itself'));
});

test('the glow over the horizon: it never stands before the sheet: whoever sees that from the side sees the whole picture', () => {
  show((s) => {
    const glow = s.ctx.scene.getObjectByName('film:glow');
    const { sheet } = LEVEL.film;
    const at = new THREE.Vector3();
    // The dyke's legs, which lie to either side of the sheet, the lane of the village, and its end.
    for (const [x, z] of [[5, -233], [-11, -247], [5, -268], [-11, -291], [5, -320.6], [1, -342.5]]) {
      s.put(x, z);
      s.on(0.1);
      assert.ok(glow.visible, `seen from ${x}, ${z}`);
      glow.updateMatrixWorld(true);
      const { position } = glow.geometry.attributes;
      const eye = s.ctx.camera.position;
      // Each corner of it, drawn in to the sheet's width where it is wider: on the eye's line through there it is farther off than the cloth.
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i);
        at.x = Math.max(-1, Math.min(1, at.x * glow.scale.x / (sheet.half + 0.5))) * (sheet.half + 0.5) / glow.scale.x;
        at.applyMatrix4(glow.matrixWorld);
        assert.ok(at.z < sheet.z, `from ${x}, ${z}: ${at.x.toFixed(1)}, ${at.z.toFixed(1)} is before the sheet`);
      }
      // And it is as wide to the eye as ever.
      assert.ok(close(glow.scale.x / Math.hypot(glow.position.x - eye.x, glow.position.z - eye.z), 104 / 170, 1e-6));
    }
  });
});

test('the way to the storehouse: one stretch of its wire burns at a time, the next one of the way, and its light is out before it is somewhere else', () => {
  ground((s) => {
    for (const [x, z] of LEVEL.film.tins) { s.put(x, z); s.on(0.4); if (s.snap().tin !== 'lies') break; }
    s.put(-4.5, -365.7);
    s.st.use = true;
    assert.ok(s.until(() => s.snap().state === 'last', 20) < 20);
    s.st.use = false;
    const guide = s.world().pin('guide');
    const bulbs = s.world().glows.filter((g) => /^way\d/.test(g.id));
    const burning = () => [...new Set(bulbs.filter((g) => g.lit).map((g) => g.id))];
    // A lantern at each place, and before it bulbs along the wire that lead there: all of one name, lit together.
    for (const [i, n] of [2, 4, 4].entries()) {
      const row = bulbs.filter((g) => g.id === `way${i}`);
      assert.equal(row.length, n, `way${i}`);
      assert.ok(new Set(row.map((g) => g.lit)).size === 1);
      // One that was reached goes out before the eyes of whoever passes it: it is red paper then, not a black box.
      const paper = row.filter((g) => g.out !== undefined);
      assert.equal(paper.length, 1, `one lantern of way${i}`);
      const [r, gr, b] = [paper[0].out >> 16, (paper[0].out >> 8) & 255, paper[0].out & 255];
      assert.ok(r >= 0x50 && r > gr * 1.5 && r > b * 1.5, `way${i}: ${paper[0].out.toString(16)}`);
    }
    const seen = [];
    let from = null;
    const walk = [[-4.5, -366], [-9.6, -369.5], [-11.6, -372.2], [-6, -374], [8, -374], [17.6, -374.4], [18.8, -377], [6, -378.8], [-4, -378.8], [-11.9, -378.8]];
    for (let leg = 1; leg < walk.length; leg++) {
      const [a, b] = [walk[leg - 1], walk[leg]];
      for (let i = 0; i < 60; i++) {
        s.put(a[0] + ((b[0] - a[0]) * i) / 60, a[1] + ((b[1] - a[1]) * i) / 60);
        s.on(STEP);
        if (s.snap().state !== 'last') break;
        const now = burning();
        assert.ok(now.length <= 1, `${now}`);
        if (now.length && seen[seen.length - 1] !== now[0]) seen.push(now[0]);
        const at = `${guide.x}, ${guide.z}`;
        if (from !== null && from !== at) assert.equal(guide.level, 0, 'it is out when it goes');
        from = at;
      }
    }
    assert.deepEqual(seen, ['way0', 'way1', 'way2']);
  });
});

test('the first two bends of the maize: at the opening the way goes through next burns a lantern, seen from the bend and over the maize, in the light and in the dark', () => {
  show((s) => {
    const { chapter } = s.campaign;
    const lamps = LEVEL.dress.find((d) => d.use === 'fieldLamps').at;
    const at = lamps.map((_, i) => s.world().glows.find((g) => g.id === `field${i}`));
    assert.equal(at.length, 2);
    // The way, walked by the chapter's own field from the road on: where it goes through each row.
    const dir = { x: 0, z: 0 };
    const way = [];
    for (let [x, z, i] = [-3.5, 1, 0]; i < 400 && z > -30; i++) { chapter.fields.route.sampleDir(x, z, dir); x += dir.x * 0.1; z += dir.z * 0.1; way.push([x, z]); }
    const rows = [[-8, -15], [-18, -26]];                            // the second row and the third: beyond the first bend, and the second
    const bends = [[-3.5, -5.4], [6, -15.4]];                        // who comes out of the row before stands here
    for (const [i, [south, north]] of rows.entries()) {
      const [x, z] = lamps[i];
      const through = way.find((p) => p[1] < south - 0.5);
      const wall = LEVEL.solids.filter((r) => r.look === 'crop' && r.r[3] === south && r.r[1] === north);
      const west = Math.max(...wall.map(({ r }) => r[2]).filter((edge) => edge <= through[0]));
      assert.ok(Math.abs(x - west) < 0.6 && z > south && z < south + 0.6, `lantern ${i} stands at the edge of the opening the way goes through (${west}), before the maize`);
      assert.ok(at[i].y > 2.4 + 0.4 && at[i].z > z, `and hangs over the maize (${at[i].y} m), over the way`);
      const [bx, bz] = bends[i];
      assert.ok(chapter.fields.bySurvivor[0].hasLineOfSight(bx, bz, x, z + 0.4), `lantern ${i} is seen from the bend before it`);
      assert.ok(Math.hypot(x - bx, z - bz) < 12);
    }
    // They burn by themselves: neither the film nor the dark puts one out.
    const burn = () => lamps.map((_, i) => [at[i].lit, s.world().pin(`field${i}`).level]);
    s.on(0.2);
    assert.deepEqual(burn(), [[true, 1], [true, 1]]);
    s.put(LEVEL.start.x, -40);
    assert.ok(s.until(() => s.snap().film === 'dark', 30) < 30);
    s.on(0.8);
    assert.deepEqual(burn(), [[true, 1], [true, 1]]);
    assert.equal(s.world().pin('guide').level, 0, 'and the light that goes ahead of one on the ground is not theirs');
  });
});

test('the shadows on the ground: one for everybody who stands before the cloth, away from it, and none for who is on the road', () => {
  ground((s) => {
    s.on(0.5);
    const long = s.ctx.scene.getObjectByName('film:shadows');
    const { line, sheet } = LEVEL.film;
    const all = [...s.ctx.zombies.list.filter((z) => z.alive).map((z) => z.pos), ...s.ctx.survivors.map((b) => b.pos)].filter((p) => p.z < line + 1 && p.z > sheet.z + 0.8);
    assert.ok(all.length > 15);
    assert.equal(long.count, all.length);
    const m = new THREE.Matrix4();
    const along = new THREE.Vector3();
    for (let i = 0; i < long.count; i++) {
      long.getMatrixAt(i, m);
      const [x, z] = [m.elements[12], m.elements[14]];
      along.set(m.elements[8], 0, m.elements[10]).normalize();
      const off = Math.hypot(x - sheet.x, z - sheet.z);
      assert.ok(close(along.x, (x - sheet.x) / off, 0.02) && close(along.z, (z - sheet.z) / off, 0.02), `${i}`);
    }
  });
});

test('the storehouse\'s door: a line of light under it, then the light inside when it is open', () => {
  ground((s) => {
    const lit = (id) => s.world().glows.find((g) => g.id === id).lit;
    s.on(0.1);
    assert.deepEqual([lit('sill'), lit('room')], [false, false], 'dark until the film is over');
    for (const [x, z] of LEVEL.film.tins) { s.put(x, z); s.on(0.4); if (s.snap().tin !== 'lies') break; }
    s.put(-4.5, -365.7);
    s.st.use = true;
    assert.ok(s.until(() => s.snap().state === 'last', 20) < 20);
    s.st.use = false;
    s.put(-17, -383.4);
    s.mates().forEach((b, i) => b.pos.set(-16 + i, 0, -383));
    assert.ok(s.until(() => s.snap().door === 'line', 60) < 60);
    s.on(0.6);
    assert.deepEqual([lit('sill'), lit('room')], [true, true]);
    const guide = s.world().pin('guide');
    assert.ok(guide.level > 0.5 && guide.z > LEVEL.doors[2].r[3], 'its light lies before the door');
    if (s.until(() => s.snap().door === 'open', 40) < 40) {
      s.on(1);
      assert.equal(lit('sill'), false);
      assert.ok(guide.z < LEVEL.doors[2].r[1], 'and then behind it');
    } else assert.fail('the door did not open');
  });
});

test('the can, the tin and the desk\'s lamp: what is wanted is seen, and what is not wanted any more stands back', () => {
  show((s) => {
    const { film } = LEVEL;
    const can = s.ctx.scene.getObjectByName('film:can');
    assert.equal(s.snap().can, 'lies');
    s.on(0.1);
    assert.equal(can.visible, false, 'the station is far from the bus');
    s.put(film.can[0] + 1, film.can[1] + 60, NORTH);
    s.on(0.1);
    assert.equal(can.visible, true);
    s.put(-6, -300, NORTH);
    s.on(0.1);
    assert.equal(can.visible, false, 'and behind whoever is on the dyke');
  });
  ground((s) => {
    const tin = s.ctx.scene.getObjectByName('film:tin');
    const desk = s.world().pin('desk');
    s.on(0.2);
    assert.ok(tin.visible && close(tin.position.y, TIN_UP + 0.04) && LEVEL.film.tins.some(([x, z]) => close(Math.abs(tin.position.x - x), TIN_ASIDE) && close(tin.position.z, z)), 'it lies on the crate of the three-wheeler');
    const working = desk.level;
    for (const [x, z] of LEVEL.film.tins) { s.put(x, z); s.on(0.4); if (s.snap().tin !== 'lies') break; }
    assert.equal(tin.visible, false, 'whoever has it carries it');
    s.put(-4.5, -365.7);
    s.st.use = true;
    assert.ok(s.until(() => s.snap().state === 'last', 20) < 20);
    s.st.use = false;
    assert.ok(working > 0.9);
    assert.equal(desk.level, 0, 'in the last reel nothing is wanted at the table: what burns is the way');
  });
});

test('the arena\'s air is lent: when the chapter is left everything is as it was', () => {
  ground((s) => {
    const { shared } = s.ctx.arena.world;
    s.on(0.5);
    const mid = [shared.hemi.intensity, s.ctx.renderer.toneMappingExposure];
    s.film().leave();
    assert.ok(mid[0] !== 1.35 && mid[1] !== 1);
    assert.deepEqual([shared.hemi.intensity, s.ctx.renderer.toneMappingExposure, shared.sky.uHorizon.value.getHex()], [1.35, 1, 0x334455]);
  });
});

test('everything that was made for the film goes with the chapter', () => {
  show((t) => {
    const group = t.ctx.scene.getObjectByName('film');
    const alive = new Set();
    const watch = (x) => { if (x && x.addEventListener && !alive.has(x)) { alive.add(x); x.addEventListener('dispose', () => alive.delete(x)); } };
    const theirs = new Set(Object.values(t.world().materials));
    group.traverse((o) => { if (!o.isMesh) return; watch(o.geometry); if (!theirs.has(o.material)) watch(o.material); if (o.isInstancedMesh) watch(o); });
    assert.ok(alive.size >= 14, `${alive.size}`);
    t.campaign.part('film').drop(t.campaign.chapter);
    assert.deepEqual([...alive].map((x) => x.name || x.type), []);
    assert.equal(t.ctx.scene.getObjectByName('film'), undefined);
  });
});

test('the audience: who watches is half as bright as who has turned, so that they are shapes against the cloth', () => {
  const s = stage({ horde: false });
  const one = s.spawnOne('walker', 0, -5, undefined, { rise: false, dormant: true, quiet: true });
  const brightness = () => {
    s.ctx.zombies.update(STEP);
    let sum = 0;
    s.ctx.scene.traverse((o) => { if (o.isInstancedMesh && o.material.isMeshLambertMaterial) for (let i = 0; i < o.count * 3; i++) sum += o.instanceColor.array[i]; });
    return sum;
  };
  s.ctx.camera.position.set(0, 1.7, 0);
  const plain = brightness();
  assert.ok(plain > 0);
  s.ctx.zombies.watch(one, 0, -30);
  for (let i = 0; i < 60; i++) s.ctx.zombies.update(STEP);
  assert.ok(close(brightness() / plain, 0.5, 0.02), `${brightness() / plain}`);
  s.ctx.zombies.turn(one, 0, 0, 0, 0.4);
  for (let i = 0; i < 120; i++) s.ctx.zombies.update(STEP);
  assert.ok(brightness() / plain > 0.97, `${brightness() / plain}`);
});
