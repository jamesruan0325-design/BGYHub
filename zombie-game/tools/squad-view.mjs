// Pictures of the three companions as src/campaign/squadlook.js draws them, in the built page, and
// what they cost a frame.
//
//   node tools/squad-view.mjs [--root <built page>] [--out <dir>] [--lang zh|en]
//        [--only poses,trio,beside,cost] [--page phone|desktop|both] [--preset low|medium|high]
//
//   --root   a page built with `node tools/build.mjs --out <dir>`; this tree's own build if absent
//   --out    where the pictures and cost.json go (default: squad-view/ under the system's temp folder)
//   --lang   the page's language (the town's signs are painted in it)
//   --only   some of the four parts (default: all)
//   --page   phone: the touch page at 844 x 390, pixel ratio 1.5; desktop: the mouse page at
//            1280 x 720, ratio 1; both (default)
//   --preset the picture quality (default low; medium and high have shadows, which the figures cast)
//
// The tool opens the page on the harness's driven clock (tools/campaign-sim.mjs), enters the
// chapter alone (campaign.squad.size 1 for this page: the run has no companions of its own, so
// the three in a picture are the tool's) with no Stander drawn for any spot, stands the player
// (who cannot be hurt) on the county road and places the figures by the module at fixed spots.
// Whoever the game itself sends into the street meanwhile is taken out before a picture, and
// counted. The game's clock is stopped for a picture; the interface's own layers and the gun in
// the player's hand are not in it. A run that is not alone after all fails the tool (NOT ALONE).
//
//   poses    each pose, the three side by side, 4 m away under a street lamp
//   trio     the three side by side 4 m, 12 m and 40 m away, under a street lamp that burns and
//            with the road's lamps put out; walking toward the camera, and at 12 m walking away
//   beside   the three between a walker and a runner that stand asleep, 12 m and 40 m away
//   cost     draw calls and triangles of a whole frame (the street and the gun in the hand)
//            without the three, with the three in view, with the three behind the camera and
//            with three plain infected in their place (what drawing a companion the infected's
//            way costs at the least), and how many geometries, textures and programs the
//            renderer holds before the look is built, with it, and after dispose()
//
// How the figures get into the page: through window.__game.debug.squadLook when the page offers it
// (a function (options) => createSquadLook(ctx, options), which a run never calls). A page that
// has no such hook is handed this tree's module by a script of the tool's own, bundled with its
// own copy of three.js; the copy's object ids are moved clear of the page's, so that the page's
// renderer keeps the two apart.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { BROWSER_LOCALES, ROOT, screenshot } from './lib/browser.mjs';
import { openCampaignPage, HZ } from './campaign-sim.mjs';

const LANGS = Object.keys(BROWSER_LOCALES);
const PARTS = ['poses', 'trio', 'beside', 'cost'];
const PAGES = { phone: { page: 'touch', ratio: 1.5, name: '844x390' }, desktop: { page: 'desktop', ratio: 1, name: '1280x720' } };
const PRESETS = ['low', 'medium', 'high'];
const USAGE = `usage: node tools/squad-view.mjs [--root <built page>] [--out <dir>] [--lang ${LANGS.join('|')}] [--only ${PARTS.join(',')}] [--page phone|desktop|both] [--preset ${PRESETS.join('|')}]`;
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };

const args = process.argv.slice(2);
const opt = { root: null, out: path.join(os.tmpdir(), 'squad-view'), lang: 'zh', only: PARTS, pages: ['phone', 'desktop'], preset: 'low' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const value = () => { const v = args[++i]; if (v === undefined || v.startsWith('--')) refuse(`${a} needs a value`); return v; };
  if (a === '--root') opt.root = path.resolve(value());
  else if (a === '--out') opt.out = path.resolve(value());
  else if (a === '--lang') opt.lang = value();
  else if (a === '--only') opt.only = value().split(',');
  else if (a === '--page') { const v = value(); opt.pages = v === 'both' ? ['phone', 'desktop'] : [v]; }
  else if (a === '--preset') opt.preset = value();
  else refuse(`unknown arg ${a}`);
}
if (!LANGS.includes(opt.lang)) refuse(`--lang needs one of: ${LANGS.join(', ')}`);
if (opt.only.some((p) => !PARTS.includes(p))) refuse(`--only needs some of: ${PARTS.join(', ')}`);
if (opt.pages.some((p) => !PAGES[p])) refuse('--page needs phone, desktop or both');
if (!PRESETS.includes(opt.preset)) refuse(`--preset needs one of: ${PRESETS.join(', ')}`);
if (opt.root && !fs.existsSync(path.join(opt.root, 'index.html'))) refuse(`no index.html in ${opt.root}`);

// ---- the place ------------------------------------------------------------------------------
// The county road outside the repair shop. Its first lamp stands at (-11.6, -8) with its head over
// the road; the row of figures stands across the road under it at z = -6, and the camera looks
// back up the road at it. Cars are parked on this stretch: seen from 4 m and 12 m the row is
// clear of them about x = -7.5, seen from 40 m about x = -6.4 and no wider than 4 m
// (node tools/level-view.mjs c1-oldstreet shows the ground).
const SPOT = { x: -7.5, z: -6 };
const FAR = { x: -6.4, three: 1.5, five: 1 };      // the row's middle and its spacings when seen from 40 m
const ROAD_LAMPS = [0, 1, 2];       // the level's lamps that light this stretch
const SPACING = 1.5;                // metres between two figures of a row of three
const CLOSER = 1.25;                // and of a row of five
const WALK = 5.2;                   // m/s: CONFIG.player.walkSpeed
const SPRINT = 7.9;
// Seconds after which a figure that sets out is in the middle of its first step (a quarter of the
// legs' cycle: CONFIG.campaign.squadLook.stride).
const STEP_WALK = 0.18;
const STEP_SPRINT = 0.16;

/** The page's own part of the tool: everything below runs in the page. */
const SETUP = () => {
  const G = window.__game; const ctx = G.ctx;
  ctx.config.campaign.director.standers.share = 0;        // no Stander is drawn for any spot
  // The run is walked alone: the three in a picture are the tool's own, placed by it. (A run of
  // four has its own three, who would stand before the tool's row and be counted with it.)
  ctx.config.campaign.squad.size = 1;
  G.debug.god = true; G.debug.bot = false; G.debug.timeScale = 1; G.debug.renderEvery = 1e9;
  window.localStorage.removeItem('zombie-night:campaign');
  G.start({ game: 'campaign' });
  // The interface's layers are not what these pictures are of.
  const style = document.createElement('style');
  style.textContent = '#hud-root, #touch-root { visibility: hidden !important; }';
  document.head.appendChild(style);
  const r = ctx.renderer; const draw = r.render.bind(r);
  const V = window.__view = { look: null, calls: 0, triangles: 0, placed: [], strays: 0, t: 1000, streetOnly: false };
  // Draw calls and triangles of a frame: the scene and the gun in the hand are two renders.
  r.render = (scene, camera) => {
    if (V.streetOnly && scene !== ctx.scene) return;
    draw(scene, camera); V.calls += r.info.render.calls; V.triangles += r.info.render.triangles;
  };
  V.memory = () => ({ geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length });
  V.make = () => {
    V.look = G.debug.squadLook ? G.debug.squadLook({}) : window.__squadLookModule.createSquadLook(ctx, {});
    return V.look.stats();
  };
  // Who else is in the run, and what of a companion the scene already holds: nobody, nothing.
  let own = 0;
  ctx.scene.traverse((o) => { if (typeof o.name === 'string' && o.name.startsWith('squad:')) own += 1; });
  return { hook: !!G.debug.squadLook, lamps: G.campaign.chapter.world.lampHeads.length, survivors: ctx.survivors.length, own };
};

/**
 * Put a scene up: where the player stands and looks, which lamps burn, who stands where.
 * scene: {eye: {x, z, yaw, pitch}, dark, figures: [{i, x, z, yaw, pose, speed, aim, fire, lead}], infected: [{type, x, z, yaw}]}
 */
const STAGE = ({ scene, lamps }) => {
  const G = window.__game; const ctx = G.ctx; const V = window.__view;
  const world = G.campaign.chapter.world;
  for (const i of lamps) world.setLamp(i, !scene.dark);
  for (const z of V.placed) ctx.zombies.remove(z);
  V.placed = [];
  for (const z of [...ctx.zombies.list]) { ctx.zombies.remove(z); V.strays += 1; }
  for (const who of scene.infected || []) {
    const z = ctx.zombies.spawn(who.type, who.x, who.z, null, { rise: false, dormant: true });
    z.yaw = who.yaw; z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
    V.placed.push(z);
  }
  const P = ctx.player;
  P.pos.set(scene.eye.x, 0, scene.eye.z); P.vel.set(0, 0, 0); P.yaw = scene.eye.yaw; P.pitch = scene.eye.pitch || 0;
  if (!V.look) return;
  for (let i = 0; i < V.look.ids.length; i++) {
    const f = (scene.figures || []).find((each) => each.i === i);
    if (!f) { V.look.set(i, { pose: 'away' }); continue; }
    // A stride is shown in the middle of a step: the figure is walked on the spot for `lead` seconds first.
    const state = { x: f.x, y: 0, z: f.z, yaw: f.yaw, pose: f.fire ? 'aim' : f.pose, speed: f.speed || 0, aim: f.aim || 0, t: V.t, snap: true, work: f.work || 0 };
    V.look.set(i, state);
    state.snap = false;
    const steps = Math.round((f.lead || 0) * 60);
    for (let k = 0; k < steps; k++) { V.t += 1 / 60; state.t = V.t; V.look.set(i, state); }
    if (f.fire) { state.pose = 'fire'; state.firing = true; V.t += 1 / 60; state.t = V.t; V.look.set(i, state); }
    V.t += 10;
  }
};

/**
 * Draw the game as it stands and say what a frame of it cost: the street and the gun in the
 * player's hand. The frame left on the canvas for a picture is the street alone: at 4 m the hand
 * would stand before a figure.
 */
const DRAW = (ms) => {
  const G = window.__game; const V = window.__view;
  G.debug.renderEvery = 1;
  window.__pump.run(1, ms);                  // the shader warm-up of a first frame is not the frame that counts
  V.calls = 0; V.triangles = 0;
  window.__pump.run(1, ms);
  const calls = V.calls; const triangles = V.triangles;
  V.streetOnly = true;
  window.__pump.run(1, ms);
  V.streetOnly = false;
  G.debug.renderEvery = 1e9;
  const ctx = G.ctx;
  const out = { calls, triangles, infected: ctx.zombies.count, strays: V.strays };
  if (V.look) {
    out.drawn = V.look.figures.map((f) => f.mesh.visible);
    const lamp = { x: 0, y: 0, z: 0 };
    out.lamps = V.look.figures.map((f, i) => { V.look.lampPlace(i, lamp); return [+lamp.x.toFixed(2), +lamp.y.toFixed(2), +lamp.z.toFixed(2)]; });
  }
  return out;
};

/** The module, bundled for a page that has no hook; its three.js keeps its object ids clear of the page's. */
async function bundleModule() {
  const entry = `
    import * as THREE from 'three';
    import { createSquadLook, SQUAD_IDS, SQUAD_POSES } from ${JSON.stringify(path.join(ROOT, 'src/campaign/squadlook.js'))};
    // The page's renderer tells geometries, materials and objects apart by a number each copy of
    // three.js counts for itself. One of each kind from the page says how far its counts are.
    const ctx = window.__game.ctx;
    let geometry = 0; let material = 0;
    ctx.scene.traverse((o) => {
      if (!o.isMesh || geometry) return;
      try { geometry = new o.geometry.constructor().id; material = new (Array.isArray(o.material) ? o.material[0] : o.material).constructor().id; } catch (e) { geometry = 0; }
    });
    const object = new ctx.scene.constructor().id;
    const clear = 4096;
    while (new THREE.BufferGeometry().id < geometry + clear);
    while (new THREE.Material().id < material + clear);
    while (new THREE.Object3D().id < object + clear);
    window.__squadLookModule = { createSquadLook, SQUAD_IDS, SQUAD_POSES, clear: { geometry, material, object } };
  `;
  const result = await build({
    stdin: { contents: entry, resolveDir: ROOT, sourcefile: 'squad-view-entry.js' }, bundle: true, write: false,
    format: 'iife', target: ['es2020'], logLevel: 'warning', nodePaths: [path.join(ROOT, 'node_modules')],
  });
  return result.outputFiles[0].text;
}

// ---- the scenes -----------------------------------------------------------------------------

/**
 * The place of the k-th of `n` things in a row across the road, the middle one on the spot; the
 * first stands on the picture's left. `metres`: from how far the row is to be seen.
 */
function rowAt(n, k, metres = 4) {
  const far = metres > 20;
  return (far ? FAR.x : SPOT.x) - (k - (n - 1) / 2) * (far ? (n > 3 ? FAR.five : FAR.three) : (n > 3 ? CLOSER : SPACING));
}
/** The camera `metres` south of the spot, looking at it; the look is lowered so that a body's middle is in the middle. */
function eyeAt(metres) {
  return { x: metres > 20 ? FAR.x : SPOT.x, z: SPOT.z - metres, yaw: Math.PI, pitch: -Math.atan2(0.75, metres) };
}
const FACING = 0;                   // a figure with yaw 0 faces -Z: toward this camera
const POSE_SCENES = [
  { pose: 'stand' },
  { pose: 'walk', speed: WALK, lead: STEP_WALK },
  { pose: 'sprint', speed: SPRINT, lead: STEP_SPRINT },
  { pose: 'aim' },
  { pose: 'fire', fire: true },
  { pose: 'reload', lead: 0.3 },
  { pose: 'kneel' },
  { pose: 'kick', work: 0.3 },
  { pose: 'down', speed: 0.8, lead: 0.5 },
  { pose: 'dead' },
];

function scenes() {
  const list = [];
  if (opt.only.includes('poses')) {
    for (const p of POSE_SCENES) {
      // Three quarters on, so that what the arms and the gun do is seen.
      list.push({ part: 'poses', name: `pose-${p.pose}`, eye: eyeAt(4), dark: false,
        figures: [0, 1, 2].map((i) => ({ i, x: rowAt(3, i), z: SPOT.z, yaw: FACING + 0.55, ...p })) });
    }
    list.push({ part: 'poses', name: 'pose-aim-side', eye: eyeAt(4), dark: false,
      figures: [0, 1, 2].map((i) => ({ i, x: rowAt(3, i), z: SPOT.z, yaw: FACING + 1.45, pose: 'aim' })) });
  }
  if (opt.only.includes('trio')) {
    for (const dark of [false, true]) {
      for (const metres of [4, 12, 40]) {
        list.push({ part: 'trio', name: `trio-${dark ? 'dark' : 'lamp'}-${metres}m`, eye: eyeAt(metres), dark,
          figures: [0, 1, 2].map((i) => ({ i, x: rowAt(3, i, metres), z: SPOT.z, yaw: FACING, pose: 'walk', speed: WALK, lead: STEP_WALK })) });
      }
      list.push({ part: 'trio', name: `trio-${dark ? 'dark' : 'lamp'}-12m-away`, eye: eyeAt(12), dark,
        figures: [0, 1, 2].map((i) => ({ i, x: rowAt(3, i), z: SPOT.z, yaw: FACING + Math.PI, pose: 'walk', speed: WALK, lead: STEP_WALK })) });
    }
  }
  if (opt.only.includes('beside')) {
    for (const [dark, metres] of [[false, 12], [true, 12], [true, 40], [false, 40]]) {
      list.push({ part: 'beside', name: `beside-${dark ? 'dark' : 'lamp'}-${metres}m`, eye: eyeAt(metres), dark,
        figures: [0, 1, 2].map((i) => ({ i, x: rowAt(5, i + 1, metres), z: SPOT.z, yaw: FACING, pose: 'stand' })),
        infected: [{ type: 'walker', x: rowAt(5, 0, metres), z: SPOT.z, yaw: FACING }, { type: 'runner', x: rowAt(5, 4, metres), z: SPOT.z, yaw: FACING }] });
    }
  }
  return list;
}

const SETTLE = 150;      // frames for the pool of lights to stand on the lamps round a new place (2.5 s)

async function viewPage(name) {
  const def = PAGES[name];
  const session = await openCampaignPage({ root: opt.root || undefined, seed: 3001, page: def.page, preset: opt.preset, ratio: def.ratio, lang: opt.lang });
  const p = session.page;
  const report = { page: def.name, ratio: def.ratio, preset: opt.preset, pictures: [], cost: null };
  let failed = false;
  try {
    const setup = await p.evaluate(SETUP);
    report.hook = setup.hook;
    report.alone = setup.survivors === 1 && setup.own === 0;
    if (!report.alone) {
      failed = true;
      console.log(`${def.name}: NOT ALONE: the run the tool entered has ${setup.survivors} survivors and ${setup.own} objects of companions in the scene before the tool made its own: the pictures hold more than the tool's three`);
    }
    if (!setup.hook) {
      await p.addScriptTag({ content: await bundleModule() });
      console.log(`${def.name}: the page has no debug.squadLook: the module is handed to it by this tool's own script`);
    }
    report.stats = await p.evaluate(() => window.__view.make());
    console.log(`${def.name}: the module says ${report.stats.drawCalls} draw calls and ${report.stats.triangles} triangles for three (${report.stats.figures.map((f) => `${f.id} ${f.triangles}`).join(', ')}), ${report.stats.lights} lights, ${report.stats.textures} textures`);
    // A scene is put up, the game runs on for the pool of lights to settle, and then its clock is
    // stopped: frames of a stopped game differ in nothing but what the tool changes between them.
    // `settle` false: the scene is put up in the stopped game the last one left.
    const show = async (scene, settle = true) => {
      if (settle) {
        await p.evaluate(() => { window.__game.debug.timeScale = 1; });
        await p.evaluate(STAGE, { scene, lamps: ROAD_LAMPS });
        await session.pump(SETTLE);
        await p.evaluate(() => { window.__game.debug.timeScale = 0; });
      }
      await p.evaluate(STAGE, { scene, lamps: ROAD_LAMPS });
      return p.evaluate(DRAW, session.stepMs);
    };
    for (const scene of scenes()) {
      const drawn = await show(scene);
      const file = path.join(opt.out, `${scene.name}-${def.name}${opt.preset === 'low' ? '' : `-${opt.preset}`}.png`);
      await screenshot(p, file);
      report.pictures.push({ name: scene.name, file, ...drawn });
      console.log(`${def.name}: ${scene.name}: ${drawn.calls} draw calls, ${drawn.triangles} triangles${drawn.infected ? `, ${drawn.infected} infected` : ''} -> ${file}`);
    }
    if (opt.only.includes('cost')) {
      // One stopped moment of the game, drawn with nobody, with the three 4 m ahead, with nobody
      // again (the same numbers as the first time, or the moment was not stopped), with the
      // camera turned round, and with three plain infected in the three's place.
      const row = [0, 1, 2].map((i) => ({ i, x: rowAt(3, i), z: SPOT.z, yaw: FACING, pose: 'walk', speed: WALK, lead: STEP_WALK }));
      const walkers = [0, 1, 2].map((i) => ({ type: 'walker', x: rowAt(3, i), z: SPOT.z, yaw: FACING }));
      const less = (a, b) => ({ calls: a.calls - b.calls, triangles: a.triangles - b.triangles });
      const cost = { places: [] };
      for (const [label, eye] of [['looking at the repair shop from the road', eyeAt(4)], ['looking down the road toward the town', { ...eyeAt(4), z: SPOT.z + 4, yaw: 0 }]]) {
        const turnedEye = { ...eye, yaw: eye.yaw + Math.PI };
        const none = await show({ eye, dark: false, figures: [] });
        const three = await show({ eye, dark: false, figures: row }, false);
        const again = await show({ eye, dark: false, figures: [] }, false);
        const turned = await show({ eye: turnedEye, dark: false, figures: [] }, false);
        const behind = await show({ eye: turnedEye, dark: false, figures: row }, false);
        const asInfected = await show({ eye, dark: false, figures: [], infected: walkers }, false);      // last: what they leave on the ground stays
        const place = {
          label, without: none, withThree: three, withThreeInfected: asInfected, withoutAgain: again,
          added: less(three, none), behind: less(behind, turned), addedByInfected: less(asInfected, none),
          steady: again.calls === none.calls && again.triangles === none.triangles,
        };
        cost.places.push(place);
        if (!place.steady) { failed = true; console.log(`${def.name}: cost, ${label}: NOT STEADY: the same frame with nobody was ${none.calls} draw calls and ${none.triangles} triangles, then ${again.calls} and ${again.triangles}`); }
        console.log(`${def.name}: cost, ${label}: without ${none.calls} draw calls, ${none.triangles} triangles; with the three in view ${three.calls}, ${three.triangles}: +${place.added.calls} draw calls, +${place.added.triangles} triangles; with the three behind the camera +${place.behind.calls}, +${place.behind.triangles}; three walkers of the infected in their place (no gun, no lamp): +${place.addedByInfected.calls}, +${place.addedByInfected.triangles}`);
      }
      // What the renderer holds: with no look, with one that is drawn, with it gone, and once more,
      // as a second visit to the chapter builds one. Nothing may be left behind.
      const standing = { eye: eyeAt(4), dark: false, figures: [0, 1, 2].map((i) => ({ i, x: rowAt(3, i), z: SPOT.z, yaw: FACING, pose: 'stand' })) };
      const empty = { eye: eyeAt(4), dark: false, figures: [] };
      const memory = [];
      const held = async () => { memory.push(await p.evaluate(() => window.__view.memory())); };
      await p.evaluate(() => { window.__view.look.dispose(); window.__view.look = null; });
      await show(empty); await held();
      for (let round = 0; round < 2; round++) {
        await p.evaluate(() => { window.__view.make(); });
        await show(standing, false); await held();
        await p.evaluate(() => { window.__view.look.dispose(); window.__view.look = null; });
        await show(empty, false); await held();
      }
      const same = (a, b) => a.geometries === b.geometries && a.textures === b.textures && a.programs === b.programs;
      const told = (m) => `${m.geometries} geometries, ${m.textures} textures, ${m.programs} programs`;
      cost.memory = { without: memory[0], built: memory[1], disposed: memory[2], builtAgain: memory[3], disposedAgain: memory[4] };
      cost.memory.clean = same(memory[0], memory[2]) && same(memory[0], memory[4]) && same(memory[1], memory[3]);
      if (!cost.memory.clean) failed = true;
      console.log(`${def.name}: the renderer holds ${told(memory[0])} with no look; ${told(memory[1])} with one drawn; ${told(memory[2])} after dispose(); ${told(memory[3])} with a second one; ${told(memory[4])} after that is gone: ${cost.memory.clean ? 'nothing is left behind' : 'SOMETHING IS LEFT BEHIND'}`);
      report.cost = cost;
    }
    report.errors = session.errors();
    report.failed = failed;
  } finally {
    await session.close();
  }
  return report;
}

fs.mkdirSync(opt.out, { recursive: true });
const reports = [];
let failed = false;
for (const name of opt.pages) {
  const report = await viewPage(name);
  reports.push(report);
  if (report.failed) failed = true;
  if (report.errors.length) { failed = true; console.log(`${report.page}: PAGE ERRORS:\n${report.errors.join('\n')}`); }
  const strays = report.pictures.reduce((n, pic) => Math.max(n, pic.strays || 0), 0);
  if (strays) console.log(`${report.page}: ${strays} infected the tool had not placed were taken out of the street`);
}
fs.writeFileSync(path.join(opt.out, 'cost.json'), JSON.stringify({ root: opt.root || ROOT, lang: opt.lang, hz: HZ, pages: reports }, null, 1));
console.log(`${reports.reduce((n, r) => n + r.pictures.length, 0)} pictures and cost.json in ${opt.out}`);
process.exitCode = failed ? 1 : 0;
