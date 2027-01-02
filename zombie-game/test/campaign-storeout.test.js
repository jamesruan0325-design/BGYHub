// Tests in Node of how chapter 2 ends (src/campaign/storeout.js) and of the six who sit in the storehouse
// (src/campaign/villagers.js): the four views and how long they last; who says what when four, some or one of
// the squad came in; that whoever is left outside is seen from the sheet, each of them; that the six are alive
// and are made of nothing the infected are made of; the press that ends it, the form for a system that asks for
// less motion; and that the light it borrows is given back.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { STRINGS } from '../src/lang/campaign.js';
import { stage, withSquad, STEP } from '../tools/lib/squad-stage.js';

const { storeTimes, readTime, facesAt, STORE_LINES } = await import('../src/campaign/storeout.js');
const { createVillagers, seatOf, VILLAGERS } = await import('../src/campaign/villagers.js');
const { FIGURE_KIT } = await import('../src/campaign/squadlook.js');

const S = CONFIG.campaign.film.store;
const KEY = 'campaign.squad.line.c2.';
const DARK = S.white + S.eyes;           // when it is black
const LIT = DARK + S.black;
const said = (lang) => (key) => STRINGS[lang][key].replace('{who}', '').replace(/^\s*[:：]\s*/, '');
const plan = (here, lang = 'zh') => storeTimes((id) => here.includes(id), said(lang), S);
const keysOf = (p) => p.list.map((l) => l.key.slice(KEY.length));
const FOUR = ['zhou', 'hui', 'shitou'];

/** The second chapter finished, with the horde on the ground and whoever `left` names lying before the door. */
function finished({ size = 4, left = [], horde = 14, lang = 'zh', calm = false, chapter = 'c2' } = {}, scene) {
  return withSquad({ size, armed: true }, () => {
    const s = stage({ seed: 6079 });
    s.ctx.i18n = { t: (key, params = {}) => STRINGS[lang][key].replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '') };
    // The air of the page: what the scene borrows and has to give back.
    const { shared } = s.ctx.arena.world;
    shared.hemi = new THREE.HemisphereLight(0x223344, 0x111111, 0.9);
    shared.moon.intensity = 1.7;
    s.ctx.renderer.toneMappingExposure = 1.1;
    s.start({ chapter });
    if (calm) globalThis.window.matchMedia = (q) => ({ matches: /reduce/.test(q) });
    s.run(0.2);
    for (const z of s.ctx.zombies.list.slice()) if (z.alive) s.ctx.zombies.damage(z, 1e9, { source: 'test' });
    if (chapter === 'c2') {
      s.put(-17, -388);
      s.mates().forEach((b, i) => { b.pos.set(-19 + i * 2, 0, -389); if (left.includes(b.id)) { b.pos.set(-12, 0, -377); b.downed = true; } });
      for (let i = 0; i < horde; i++) s.ctx.zombies.spawn('walker', -20 + (i % 7), -380 + Math.floor(i / 7), undefined, { rise: false });
    }
    const { world } = s.campaign.chapter;
    s.before = world.group.children.length;
    s.air = () => ({ hemi: shared.hemi.intensity, sky: shared.hemi.color.getHex(), ground: shared.hemi.groundColor.getHex(), moon: shared.moon.intensity, eye: s.ctx.renderer.toneMappingExposure });
    s.was = s.air();
    s.campaign.finish();
    s.scene = s.campaign.scene();
    s.camera = s.ctx.camera;
    s.go = (seconds, each) => { let on = true; for (let i = 0; i < Math.round(seconds / STEP) && on; i++) { on = s.scene.step(STEP, s.camera); if (each) each(); } return on; };
    s.words = () => s.of('campaign:scene').filter((e) => e.key);
    return scene(s);
  });
}

// ---- what is said when -------------------------------------------------------------------------------------------

test('scene: four came in: fourteen seconds in Chinese, "don\'t turn on the light" by the eyes, then three turns, the projectionist first', () => {
  const p = plan(FOUR);
  assert.ok(Math.abs(p.time - 14) < 1e-9, `${p.time} s`);
  assert.deepEqual(keysOf(p), ['dark', 'told', 'told2', 'give', 'got', 'ask', 'yes']);
  assert.deepEqual(p.list.map((l) => l.name), ['hui', 'projectionist', 'projectionist', 'shitou', 'villager', 'zhou', 'projectionist']);
  const [dark] = p.list;
  assert.ok(dark.at > S.white + 0.3 && dark.at < DARK - 0.9, 'once the white is going, and long enough to be read before it is black');
  assert.ok(p.list.slice(1).every((l) => l.at >= LIT + 0.5), 'nobody speaks before the lamp shows them');
});

test('scene: its numbers are the design\'s: 2.5 s of white, 1.5 of eyes, one of black, nine inside; no light comes or goes in less than 0.6 s', () => {
  assert.deepEqual(S, { white: 2.5, eyes: 1.5, black: 1, inside: 9, skip: 0.5, out: 0.6, lamp: 0.9, knocks: 0.05, said: 0.45, lines: { first: 0.7, last: 0.8, least: 1, han: 11, latin: 24 } });
  assert.equal(S.white + S.eyes + S.black + S.inside, 14);
  assert.ok(S.out >= CONFIG.campaign.film.fade && S.lamp >= CONFIG.campaign.film.fade);
});

test('scene: a companion who is not inside says nothing, and nobody answers what was not said; one survivor hears the living alone', () => {
  assert.deepEqual(keysOf(plan([])), ['told', 'told2', 'got']);
  assert.deepEqual(keysOf(plan(['zhou', 'shitou'])), ['told', 'told2', 'give', 'got', 'ask', 'yes']);
  assert.deepEqual(keysOf(plan(['hui', 'shitou'])), ['dark', 'told', 'told2', 'give', 'got']);
  assert.deepEqual(keysOf(plan(['hui', 'zhou'])), ['dark', 'told', 'told2', 'got', 'ask', 'yes']);
  for (const here of [[], ['hui'], ['zhou'], FOUR]) assert.ok(plan(here).time >= 14 - 1e-9, 'the four views last as long whoever is there');
});

test('scene: every line of it stands long enough to be read, in both languages, and the last one with it', () => {
  for (const lang of ['zh', 'en']) {
    const p = plan(FOUR, lang);
    p.list.forEach((l, i) => {
      if (l.key.endsWith('.dark')) return;
      const until = i + 1 < p.list.length ? p.list[i + 1].at : p.time;
      const text = said(lang)(l.key);
      const need = i + 1 < p.list.length ? readTime(text, S.lines) : S.lines.last;
      assert.ok(until - l.at >= need - 1e-9, `${lang} ${l.key}: ${until - l.at} s`);
    });
    assert.ok(p.time <= 18, `${lang}: ${p.time} s`);
  }
  const { lines } = S;
  assert.ok(readTime('那你', lines) === lines.least && readTime('汉'.repeat(22), lines) === 2 && Math.abs(readTime('a'.repeat(48), lines) - 2) < 1e-9);
});

test('scene: its lines and names are there in both languages, each with the place for who says it', () => {
  for (const lang of ['zh', 'en']) {
    for (const line of [...STORE_LINES, { key: 'dark', name: 'hui' }]) {
      assert.match(STRINGS[lang][KEY + line.key], /\{who\}/, `${lang} ${line.key}`);
      assert.ok(STRINGS[lang][`campaign.squad.name.${line.name}`], `${lang} ${line.name}`);
    }
  }
});

// ---- who is left ---------------------------------------------------------------------------------------------------

test('faces: everybody who is left has a place of their own before whoever looks from the sheet: on open ground, seen past the cloth, apart, the near ones first', () => {
  finished({}, (s) => {
    const { level } = s.campaign.chapter;
    const { sheet, floor } = level.film;
    const from = { x: sheet.x + 10.5, z: sheet.z - 0.9, to: [sheet.x + 1.6, sheet.z + 9.5] };
    const edge = [sheet.x + sheet.half + 0.35, sheet.z];
    const list = facesAt(from, 24, floor, level.colliders, edge);
    assert.equal(list.length, 24, 'the most that ever stand there');
    for (const p of list) {
      assert.ok(p.x > floor[0] && p.x < floor[2] && p.z > floor[1] && p.z < floor[3], 'on the ground');
      assert.ok(!level.colliders.some((c) => c.solid && c.active !== false && p.x > c.minX - 0.4 && p.x < c.maxX + 0.4 && p.z > c.minZ - 0.4 && p.z < c.maxZ + 0.4), `in a thing at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`);
      assert.ok(Math.hypot(p.x - from.x, p.z - from.z) > 4, 'none of them before the lens');
      if (from.z < edge[1]) assert.ok(from.x + ((p.x - from.x) * (edge[1] - from.z)) / (p.z - from.z) > edge[0], 'the cloth is not between');
      for (const q of list) {
        if (q === p) continue;
        assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 1.3, 'nobody in anybody');
        const off = Math.abs(p.a - q.a) * Math.min(p.d, q.d);
        assert.ok(off > 0.19 && (off > 0.35 || list.indexOf(p) > 13 || list.indexOf(q) > 13), 'nobody behind anybody, and the last of a full ground a shoulder before a shoulder');
      }
    }
    const mean = (part) => part.reduce((n, p) => n + p.d, 0) / part.length;
    assert.ok(mean(list.slice(0, 5)) < mean(list.slice(-5)), 'the near ones first');
    assert.deepEqual(facesAt(from, 24, floor, level.colliders, edge), list, 'the same every time');
  });
});

test('scene: whoever is left outside stands still in the light and looks at whoever looks out from the sheet', () => {
  finished({}, (s) => {
    s.go(1);
    s.ctx.zombies.update(STEP);
    const list = s.ctx.zombies.list.filter((z) => z.alive);
    assert.equal(list.length, 14);
    const { sheet } = s.campaign.chapter.level.film;
    const places = new Set(list.map((z) => `${z.pos.x.toFixed(1)},${z.pos.z.toFixed(1)}`));
    assert.equal(places.size, 14);
    for (const z of list) {
      assert.ok(z.dormant || z.watching, 'they do not hunt');
      assert.ok(z.pos.z > sheet.z + 0.5, 'on the side the film was seen from');
    }
  });
});

// ---- the scene -----------------------------------------------------------------------------------------------------

test('scene: nothing of it is made before the run is over; then six people, a veil and a parcel, and after it they are gone again', () => {
  finished({}, (s) => {
    const { group } = s.campaign.chapter.world;
    assert.equal(group.getObjectByName('villagers').children.length, 6);
    assert.equal(group.children.length, s.before + 3);
    s.go(20);
    s.scene.settle();
    s.start({ chapter: 'c2', resume: true });             // (nothing is stored: from the beginning, on the ground it has; a new run would have another)
    assert.ok(!group.getObjectByName('villagers'), 'nobody sits there any more');
    assert.equal(group.children.length, s.before);
    assert.ok(!s.campaign.scene());
  });
});

test('scene: chapter 1 knows nothing of it: no scene of this kind, nobody made, not a word', () => {
  finished({ chapter: 'c1' }, (s) => {
    assert.ok(!s.campaign.scene());
    assert.ok(!s.campaign.chapter.world.group.getObjectByName('villagers'));
    assert.equal(s.campaign.part('film').scene.on, false);
    assert.equal(s.of('campaign:scene').length, 0);
    assert.deepEqual(s.air(), s.was);
  });
});

test('scene: from the sheet, then black, then the room: the camera is where the view says, and the words come in their order', () => {
  finished({}, (s) => {
    const { film, zones } = s.campaign.chapter.level;
    const room = zones.find((z) => z.id === 'store');
    const { group } = s.campaign.chapter.world;
    const veil = group.getObjectByName('store:veil');
    const people = group.getObjectByName('villagers');
    assert.equal(s.scene.on, true);
    s.go(DARK - 0.3);
    assert.ok(s.camera.position.x > film.sheet.x + 7.15 && Math.abs(s.camera.position.z - film.sheet.z) < 4, 'beside the cloth');
    assert.ok(veil.material.uniforms.uDense.value < 0.05 && !people.visible);
    s.go(0.8);
    assert.equal(veil.material.uniforms.uDense.value, 1, 'black');
    s.go(LIT + S.lamp - DARK - 0.5 + 0.1);
    assert.ok(veil.material.uniforms.uDense.value < 0.05 && people.visible);
    const c = s.camera.position;
    assert.ok(c.x > room.minX && c.x < room.maxX && c.z > room.minZ && c.z < room.maxZ, 'in the room');
    s.go(20);
    assert.equal(s.scene.on, false);
    assert.deepEqual(s.words().map((e) => [e.key.slice(KEY.length), e.who]), [['dark', 'hui'], ['told', 'projectionist'], ['told2', 'projectionist'], ['give', 'shitou'], ['got', 'villager'], ['ask', 'zhou'], ['yes', 'projectionist']]);
    const all = s.of('campaign:scene');
    assert.equal(all[1].key, null, 'the line of the dark is taken away before the lamp');
    assert.equal(all[all.length - 1].key, null, 'and so is the last');
  });
});

test('scene: one of the companions lies outside: they are not seen in the room and say nothing; the others stand before the six, the rider with a parcel in the left hand', () => {
  finished({ left: ['hui'] }, (s) => {
    assert.deepEqual(s.scene.inside, ['zhou', 'shitou']);
    const { figures } = s.campaign.part('squad').look;
    s.go(13.5);
    const at = Object.fromEntries(s.campaign.part('squad').look.ids.map((id, i) => [id, figures[i]]));
    const middle = (f) => ({ x: f.bones[3], z: f.bones[11] });
    const parcel = s.campaign.chapter.world.group.getObjectByName('store:parcel');
    assert.equal(at.hui.mesh ? at.hui.mesh.visible : at.hui.visible, false, 'who is not inside is not drawn');
    for (const id of ['zhou', 'shitou']) { const p = middle(at[id]); assert.ok(p.x > -24 && p.x < -8 && p.z > -397 && p.z < -385, `${id} at ${p.x}, ${p.z}`); }
    assert.ok(parcel.visible && Math.hypot(parcel.position.x - middle(at.shitou).x, parcel.position.z - middle(at.shitou).z) < 0.9 && parcel.position.y > 0.7, 'the parcel is where the rider holds it');
    assert.ok(!s.words().some((e) => e.who === 'hui'));
  });
});

test('scene: on every page that is wider than tall, whoever speaks in the room is in the picture while they do, and so is everybody else', () => {
  for (const [w, h] of [[844, 390], [1280, 720], [900, 600], [1024, 768], [700, 690]]) {
    finished({}, (s) => {
      s.camera.aspect = w / h;
      s.camera.updateProjectionMatrix();
      s.go(LIT + 0.9);
      const { ids, figures } = s.campaign.part('squad').look;
      const at = new THREE.Vector3();
      const out = [];
      const seen = (who, x, z) => {
        s.camera.updateMatrixWorld();
        // (A shoulder to either side, seen from where one looks.)
        for (const side of [-0.28, 0.28]) if (Math.abs(at.set(x + side, 1.3, z).project(s.camera).x) > 1) out.push(`${w} x ${h}, ${s.scene.t.toFixed(1)} s: ${who}`);
      };
      s.go(20, () => {
        // (The rider comes in from the side.)
        ids.forEach((id, i) => { if (id !== 'shitou' || s.scene.t > LIT + 5.2) seen(id, figures[i].bones[3], figures[i].bones[11]); });
        for (const who of VILLAGERS) { const p = s.scene.people.place(who); seen(who, p.x, p.z); }
      });
      assert.deepEqual([...new Set(out)].slice(0, 6), []);
    });
  }
});

test('scene: on a page that is taller than wide the row of the six is seen whole, whoever speaks is in the picture as they do, and the parcel is handed over in it; the screen after it has the row again', () => {
  for (const [w, h, calm] of [[390, 844, false], [390, 844, true], [360, 780, false], [768, 1024, false]]) {
    finished({ calm }, (s) => {
      s.camera.aspect = w / h;
      s.camera.updateProjectionMatrix();
      const { ids, figures } = s.campaign.part('squad').look;
      const parcel = s.campaign.chapter.world.group.getObjectByName('store:parcel');
      const at = new THREE.Vector3();
      const inside = (x, z, y = 1.3) => { s.camera.updateMatrixWorld(); return [-0.25, 0.25].every((side) => { at.set(x + side, y, z).project(s.camera); return Math.abs(at.x) <= 1 && Math.abs(at.y) <= 1; }); };
      const where = (who) => { if (VILLAGERS.includes(who)) { const p = s.scene.people.place(who); return [p.x, p.z]; } const f = figures[ids.indexOf(who)]; return [f.bones[3], f.bones[11]]; };
      s.go(LIT + 0.9);
      for (const who of VILLAGERS) assert.ok(inside(...where(who)), `${w} x ${h}: ${who} in the row`);
      const lines = s.scene.lines.filter((l) => l.at > LIT);
      assert.equal(lines.length, 6);
      const seen = new Set();
      for (const line of lines) {
        // (Half a second into it the step aside is done.)
        s.go(line.at + 0.5 - s.scene.t);
        const ends = lines[lines.indexOf(line) + 1];
        s.go((ends ? ends.at - 0.42 : s.scene.time - 0.1) - s.scene.t, () => assert.ok(inside(...where(line.who)), `${w} x ${h}, ${s.scene.t.toFixed(1)} s: ${line.who} speaks`));
        for (const who of [...ids, ...VILLAGERS]) if (inside(...where(who))) seen.add(who);
        if (line.who === 'farmer') assert.ok(parcel.visible && inside(parcel.position.x, parcel.position.z, parcel.position.y), 'the parcel in the hand that holds it out');
      }
      assert.equal(seen.size, 9, `all nine of them: ${[...seen]}`);
      const v = s.campaign.endView(s.ended[0]);
      s.camera.fov = v.fov; s.camera.position.set(...v.eye); s.camera.lookAt(...v.tall); s.camera.updateProjectionMatrix();
      for (const who of VILLAGERS) assert.ok(inside(...where(who)), `${w} x ${h}: ${who} over the card`);
      s.camera.aspect = 16 / 9;
      assert.ok(v.fov < 60 && v.eye[0] < where('projectionist')[0] && v.eye[2] !== s.camera.position.z, 'and a wide page looks from where it did');
    });
  }
});

test('scene: one survivor: the same views, the living speak, and nobody of a squad is drawn', () => {
  finished({ size: 1 }, (s) => {
    s.go(13.9);
    assert.equal(s.scene.on, true);
    s.go(0.2);
    assert.equal(s.scene.on, false);
    assert.deepEqual(s.words().map((e) => e.who), ['projectionist', 'projectionist', 'villager']);
    assert.equal(s.campaign.chapter.world.group.getObjectByName('store:parcel').visible, false);
  });
});

test('scene: a press in its first half second does nothing, any later one ends it; the screen after it looks at the lit room and at six people, however early it came', () => {
  for (const seconds of [0.6, 3, 4.5, 9]) {
    finished({}, (s) => {
      s.go(0.3);
      assert.equal(s.scene.skip(), false);
      s.go(seconds - 0.3);
      assert.equal(s.scene.skip(), true);
      assert.equal(s.scene.step(STEP, s.camera), false);
      s.scene.settle();
      const { group } = s.campaign.chapter.world;
      assert.equal(group.getObjectByName('villagers').visible, true);
      assert.equal(group.getObjectByName('store:veil').visible, false);
      const air = s.air();
      assert.ok(air.hemi > 0.4 && air.moon === 0 && air.eye === s.was.eye, 'warm, and lit by nothing from outside');
      assert.ok(s.campaign.endView(s.ended[0]), 'and the screen knows where to look from');
      const all = s.of('campaign:scene');
      if (all.length) assert.equal(all[all.length - 1].key, null, 'no word stays under the screen');
    });
  }
});

test('scene: the light it borrows is the same as it was after it, wherever it was left, and does not sink from step to step while it is on', () => {
  for (const seconds of [0, 1, 3.6, 4.5, 8]) {
    finished({}, (s) => {
      s.go(seconds);
      if (seconds === 3.6) {
        const { moon, eye } = s.air();
        s.go(0.2);
        assert.deepEqual([s.air().moon, s.air().eye], [moon, eye], 'the night without the film stays as dark as it is');
        assert.ok(moon > 0 && moon < s.was.moon * 0.3 && eye < s.was.eye * 0.5, 'and that is dark');
      }
      s.campaign.leave();
      assert.deepEqual(s.air(), s.was, `left after ${seconds} s`);
    });
  }
});

test('scene: whoever\'s system asks for less motion sees the same four views and reads the same words, and nothing travels or sways', () => {
  finished({ calm: true }, (s) => {
    assert.equal(s.scene.still, true);
    const eyes = new Set();
    const bones = new Set();
    let t = 0;
    const { people } = s.scene;
    for (; s.scene.step(STEP, s.camera); t += STEP) {
      eyes.add([...s.camera.position.toArray(), ...s.camera.quaternion.toArray()].map((v) => v.toFixed(4)).join());
      bones.add(people.ids.map((id) => Array.from(people.bones(id)).map((v) => v.toFixed(4)).join()).join('|'));
    }
    assert.equal(eyes.size, 2, 'one place outside, one in the room');
    assert.ok(bones.size <= 1 + s.words().length * 2, `the six keep still but for who speaks: ${bones.size}`);
    assert.ok(Math.abs(t - 14) < 0.05);
    assert.equal(s.words().length, 7);
  });
});

// ---- the six ---------------------------------------------------------------------------------------------------------

/** Every corner of one of them where it stands, by its bones. */
function corners(people, id) {
  const mesh = people.group.children[people.ids.indexOf(id)];
  const at = mesh.geometry.attributes.position.array;
  const bone = mesh.geometry.attributes.squadBone.array;
  const b = people.bones(id);
  const out = [];
  for (let i = 0; i < bone.length; i++) {
    const o = Math.round(bone[i]) * 12;
    const [x, y, z] = [at[i * 3], at[i * 3 + 1], at[i * 3 + 2]];
    out.push([b[o] * x + b[o + 1] * y + b[o + 2] * z + b[o + 3], b[o + 4] * x + b[o + 5] * y + b[o + 6] * z + b[o + 7], b[o + 8] * x + b[o + 9] * y + b[o + 10] * z + b[o + 11]]);
  }
  return out;
}

test('six: they sit on the sacks along the wall, side by side, on the ground with their feet and not in it, all of them looking into the room', () => {
  const people = createVillagers({ x: 0, z: 0, seat: 0.44 });
  people.set(0, { up: 1, who: null });
  assert.deepEqual(people.ids, VILLAGERS);
  assert.equal(VILLAGERS.length, 6);
  const at = VILLAGERS.map((id) => people.place(id));
  for (let i = 1; i < 6; i++) assert.ok(at[i].x - at[i - 1].x > 0.4, 'side by side');
  for (const id of VILLAGERS) {
    const all = corners(people, id);
    const low = Math.min(...all.map((p) => p[1]));
    assert.ok(low > -0.03 && (low < 0.06 || id === 'child'), `${id} stands ${low.toFixed(3)} m over the ground`);
    const head = people.place(id);
    assert.ok(head.y > (id === 'child' ? 0.75 : 1) && head.y < 1.4, `${id} sits, the head at ${head.y.toFixed(2)} m`);
    const nose = people.bones(id);
    assert.ok(nose[3 * 12 + 10] < -0.6, `${id} looks away from the wall`);       // the head's own forward is -z: into the room is +z
  }
  assert.ok(seatOf('grandpa') > 0.3 && seatOf('grandpa') < 0.5);
  people.dispose();
});

test('six: they are alive: everybody breathes, the child\'s feet swing, the bent head comes up, whoever speaks moves with it, and nothing runs away with the time', () => {
  const people = createVillagers({ x: 0, z: 0, seat: 0.44 });
  const say = { up: 0, who: null };
  const pose = (id, t) => { people.set(t, say); return Array.from(people.bones(id)); };
  for (const id of VILLAGERS) {
    // (The chest itself, and not a head that looks round.)
    const chest = (t) => pose(id, t).slice(FIGURE_KIT.on.chest, FIGURE_KIT.on.chest + 12);
    const [a, ...rest] = [1, 1.8, 2.7].map(chest);
    assert.ok(rest.some((b) => a.some((v, i) => Math.abs(v - b[i]) > 0.004)), `${id} breathes`);
  }
  // The same moment is the same picture, however many pictures came before it.
  const first = pose('projectionist', 5);
  for (let t = 0; t < 40; t += 0.05) people.set(t, say);
  assert.deepEqual(pose('projectionist', 5), first);
  const foot = (t) => { people.set(t, say); return Math.max(...corners(people, 'child').map((p) => p[2])); };
  assert.ok(Math.max(...[0, 1, 2, 3].map(foot)) - Math.min(...[0, 1, 2, 3].map(foot)) > 0.02, 'the feet of the child');
  const chin = (up) => { say.up = up; people.set(1, say); return { y: people.place('farmer').y, nods: people.bones('farmer')[3 * 12 + 6] }; };
  const [bent, level] = [chin(0), chin(1)];
  assert.ok(level.y > bent.y + 0.04 && Math.abs(level.nods - bent.nods) > 0.5, `from ${JSON.stringify(bent)} to ${JSON.stringify(level)}`);
  say.up = 1;
  const quiet = pose('farmer', 3);
  say.who = 'farmer';
  assert.ok(pose('farmer', 3).some((v, i) => Math.abs(v - quiet[i]) > 0.01));
  people.dispose();
});

test('six: nothing of theirs is the infected\'s: every face is a warm brown, no two wear the same, and no one is in anybody\'s list', () => {
  const people = createVillagers({ x: 0, z: 0, seat: 0.44 });
  const coats = new Set();
  for (const mesh of people.group.children) {
    const bone = mesh.geometry.attributes.squadBone.array;
    const colour = mesh.geometry.attributes.color.array;
    const weigh = new Map();
    for (let i = 0; i < bone.length; i += 3) {
      const hex = [0, 1, 2].map((c) => colour[i * 3 + c]);
      const key = Math.round(bone[i]);
      weigh.set(key, (weigh.get(key) || []).concat([hex]));
    }
    // (The skin is the first thing on the head: its colour is warm, red before green before blue.)
    const skin = weigh.get(FIGURE_KIT.on.head / 12).slice(0, 12);
    assert.ok(skin.every(([r, g, b]) => r > g * 1.25 && g > b * 1.1), `${mesh.name}: ${skin[0]}`);
    const [r, g, b] = weigh.get(FIGURE_KIT.on.chest / 12)[0];
    coats.add([r, g, b].map((v) => v.toFixed(2)).join());
    assert.equal(mesh.castShadow, false);
    assert.equal(mesh.raycast(), undefined);
  }
  assert.equal(coats.size, 6);
  const { drawCalls, triangles } = people.stats();
  assert.equal(drawCalls, 6);
  assert.ok(triangles < 6500, `${triangles} triangles`);
  people.dispose();
  finished({}, (s) => {
    assert.equal(s.ctx.survivors.length, 4);
    assert.equal(s.ctx.zombies.list.filter((z) => z.alive).length, 14);
  });
});
