// Pictures of the nine infected as src/zombies.js draws them, in the built page: the six of the
// horde and the journey's own three (src/campaign/special/), side by side.
//
//   node tools/infected-view.mjs [--root <built page>] [--out <dir>] [--preset low,high]
//        [--page phone|desktop] [--only row,near,shape,acts]
//
//   --root    a page built with `node tools/build.mjs --out <dir>`; this tree's own build if absent
//   --out     where the pictures go (default: infected-view/ under the system's temp folder)
//   --preset  the picture qualities, with commas (default low,high)
//   --page    phone: the touch page at 844 x 390, pixel ratio 1.5 (default); desktop: 1280 x 720, ratio 1
//   --only    some of the parts (default: all)
//
//   row     all nine side by side 25 m away, each in the middle of a step, as the game lights them
//   shape   the same row with every body black before a pale ground: the silhouettes alone
//   near    the same nine in two rows of six and three, 6 m and 5 m away
//   acts    the motions of the three's own figures (RIGS[type].acts), 5 m away
//
// They stand on the forecourt of the bus station. The tool enters the chapter alone
// (squad.size 1, no Stander drawn), takes out whoever the game sends, and stops the clock for a
// picture. The interface and the gun in the hand are not in it. The three are made with brains of the
// tool's own that do nothing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { screenshot } from './lib/browser.mjs';
import { openCampaignPage } from './campaign-sim.mjs';

const PARTS = ['row', 'shape', 'near', 'acts'];
const PAGES = { phone: { page: 'touch', ratio: 1.5, name: '844x390' }, desktop: { page: 'desktop', ratio: 1, name: '1280x720' } };
const PRESETS = ['low', 'medium', 'high'];
const USAGE = `usage: node tools/infected-view.mjs [--root <built page>] [--out <dir>] [--preset ${PRESETS.join(',')}] [--page phone|desktop] [--only ${PARTS.join(',')}]`;
const refuse = (message) => { console.error(`${message}\n${USAGE}`); process.exit(2); };

const args = process.argv.slice(2);
const opt = { root: null, out: path.join(os.tmpdir(), 'infected-view'), presets: ['low', 'high'], page: 'phone', only: PARTS };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const value = () => { const v = args[++i]; if (v === undefined || v.startsWith('--')) refuse(`${a} needs a value`); return v; };
  if (a === '--root') opt.root = path.resolve(value());
  else if (a === '--out') opt.out = path.resolve(value());
  else if (a === '--preset') opt.presets = value().split(',');
  else if (a === '--page') opt.page = value();
  else if (a === '--only') opt.only = value().split(',');
  else refuse(`unknown arg ${a}`);
}
if (!PAGES[opt.page]) refuse('--page needs phone or desktop');
if (opt.presets.some((p) => !PRESETS.includes(p))) refuse(`--preset needs some of: ${PRESETS.join(', ')}`);
if (opt.only.some((p) => !PARTS.includes(p))) refuse(`--only needs some of: ${PARTS.join(', ')}`);
if (opt.root && !fs.existsSync(path.join(opt.root, 'index.html'))) refuse(`no index.html in ${opt.root}`);

const HORDE = ['walker', 'runner', 'spitter', 'exploder', 'brute', 'boss'];
const OWN = ['mole', 'gong', 'snuffer'];
// The one stretch of the chapter with 25 m of open ground before a row as wide as nine bodies (measured
// against the level's colliders): the forecourt of the bus station, from its west side to its east.
const LINE = 8;                    // the row's x; the camera stands at LINE - metres and looks along +X, its right hand at +Z
const MID = -260;                  // the z of the row's middle
const TURN = Math.PI / 2 - 0.5;    // bodies face the camera, three quarters on

const SETUP = () => {
  const G = window.__game; const ctx = G.ctx;
  ctx.config.campaign.director.standers.share = 0;
  ctx.config.campaign.squad.size = 1;
  G.debug.god = true; G.debug.bot = false; G.debug.timeScale = 1; G.debug.renderEvery = 1e9;
  window.localStorage.removeItem('zombie-night:campaign');
  G.start({ game: 'campaign' });
  const style = document.createElement('style');
  style.textContent = '#hud-root, #touch-root { visibility: hidden !important; }';
  document.head.appendChild(style);
  const idle = { think() {} };
  const V = window.__view = { placed: [], streetOnly: false, calls: 0, triangles: 0 };
  V.brains = { mole: idle, gong: idle, snuffer: idle };
  const r = ctx.renderer; const draw = r.render.bind(r);
  r.render = (scene, camera) => {
    if (V.streetOnly && scene !== ctx.scene) return;
    draw(scene, camera); V.calls += r.info.render.calls; V.triangles += r.info.render.triangles;
  };
};

/** scene: {eye: {x, z, yaw, pitch}, shape, bodies: [{type, x, z, yaw, act?, strike?, depth?}]} */
const STAGE = (scene) => {
  const G = window.__game; const ctx = G.ctx; const V = window.__view;
  ctx.zombieBrains = V.brains;
  for (const z of [...ctx.zombies.list]) ctx.zombies.remove(z);
  let k = 0;
  let s = 7;
  const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (const who of scene.bodies) {
    const z = ctx.zombies.spawn(who.type, who.x, who.z, null, { rise: false, rng });
    z.yaw = who.yaw; z.fx = -Math.sin(z.yaw); z.fz = -Math.cos(z.yaw);
    z.seedA = 0.2; z.seedB = 0.2; z.animT = 3 + k * 0.37; z.phase = 1.1; z.move = who.act ? 0 : 1;
    if (z.mind) {
      const depth = who.depth !== undefined ? who.depth : who.type === 'mole' ? ctx.config.campaign.specials.mole.up : 0;
      ctx.zombies.tools.sink(z, depth, 0);
      if (who.act) {
        ctx.zombies.tools.act(z, who.act, who.strike ? 0.3 : Infinity, 0.3, 0.3);
        z.actT = who.strike ? 0.36 : 1; z.actW = 1;
      }
      if (who.heap) ctx.zombies.tools.heap(z, who.heap);
    }
    if (scene.shape) z.col.fill(0);
    k += 1;
  }
  const P = ctx.player;
  P.pos.set(scene.eye.x, 0, scene.eye.z); P.vel.set(0, 0, 0); P.yaw = scene.eye.yaw; P.pitch = scene.eye.pitch;
};

const DRAW = (ms) => {
  const G = window.__game; const V = window.__view;
  G.debug.renderEvery = 1;
  window.__pump.run(1, ms);
  V.calls = 0; V.triangles = 0;
  V.streetOnly = true;
  window.__pump.run(1, ms);
  V.streetOnly = false;
  G.debug.renderEvery = 1e9;
  return { calls: V.calls, triangles: V.triangles, infected: G.ctx.zombies.count };
};

/** The place of a body `at` metres to the right of the row's middle, as the camera sees it. */
const place = (body) => ({ x: LINE, z: MID + (body.at || 0), yaw: TURN, ...body });
const rowOf = (types, gap, more = {}) => types.map((type, i) => place({ type, at: (i - (types.length - 1) / 2) * gap, ...more }));
const eyeAt = (metres, aim = 1.0) => ({ x: LINE - metres, z: MID, yaw: -Math.PI / 2, pitch: -Math.atan2(1.62 - aim, metres) });

const scenes = [];
// The three first: they stand before the plain wall, the big ones of the horde before the bus.
if (opt.only.includes('row')) scenes.push({ name: 'row-25m', eye: eyeAt(25), bodies: rowOf([...OWN, ...HORDE], 1.7) });
if (opt.only.includes('shape')) scenes.push({ name: 'shape-25m', shape: true, eye: eyeAt(25), bodies: rowOf([...OWN, ...HORDE], 1.7) });
if (opt.only.includes('near')) {
  scenes.push({ name: 'near-horde', eye: eyeAt(6.5), bodies: rowOf(HORDE, 1.8) });
  scenes.push({ name: 'near-own', eye: eyeAt(5), bodies: rowOf(OWN, 2.2) });
  scenes.push({ name: 'near-own-back', eye: eyeAt(5), bodies: rowOf(OWN, 2.2, { yaw: TURN + Math.PI }) });
}
if (opt.only.includes('acts')) {
  scenes.push({ name: 'acts-mole', eye: eyeAt(5, 0.7), bodies: [
    place({ type: 'mole', at: -4, depth: 99, heap: 1.8 }), place({ type: 'mole', at: -1.6, act: 'reach' }),
    place({ type: 'mole', at: 0.8, act: 'hold' }), place({ type: 'mole', at: 3.4, act: 'stun' })] });
  scenes.push({ name: 'acts-gong', eye: eyeAt(5), bodies: [
    place({ type: 'gong', at: -4, act: 'look' }), place({ type: 'gong', at: -2.2, act: 'stroke' }),
    place({ type: 'gong', at: -0.4, act: 'stroke', strike: true }), place({ type: 'gong', at: 1.5, act: 'alarm' }), place({ type: 'gong', at: 3.6, act: 'brass' })] });
  scenes.push({ name: 'acts-snuffer', eye: eyeAt(5, 1.6), bodies: [
    place({ type: 'snuffer', at: -2 }), place({ type: 'snuffer', at: 0, act: 'hook' }), place({ type: 'snuffer', at: 2, act: 'hook', strike: true })] });
}

let failed = false;
const def = PAGES[opt.page];
fs.mkdirSync(opt.out, { recursive: true });
for (const preset of opt.presets) {
  const session = await openCampaignPage({ root: opt.root || undefined, seed: 3001, page: def.page, preset, ratio: def.ratio });
  const p = session.page;
  try {
    await p.evaluate(SETUP);
    for (const scene of scenes) {
      await p.evaluate(() => { window.__game.debug.timeScale = 1; });
      await p.evaluate(STAGE, { ...scene, bodies: [] });
      await session.pump(150);                   // the pool of lights settles on the lamps round the place
      await p.evaluate(() => { window.__game.debug.timeScale = 0; });
      await p.evaluate(STAGE, scene);
      if (scene.shape) await p.evaluate(() => { const s = window.__game.ctx.scene; window.__fog = s.fog && s.fog.color.getHex(); if (s.fog) s.fog.color.set(0xc9ced6); s.background = s.fog ? s.fog.color.clone() : s.background; });
      const drawn = await p.evaluate(DRAW, session.stepMs);
      const file = path.join(opt.out, `${scene.name}-${def.name}-${preset}.png`);
      await screenshot(p, file);
      if (scene.shape) await p.evaluate(() => { const s = window.__game.ctx.scene; if (s.fog) s.fog.color.set(window.__fog); });
      if (drawn.infected !== scene.bodies.length) { failed = true; console.log(`${scene.name}: ${drawn.infected} infected stand, ${scene.bodies.length} were put up`); }
      console.log(`${preset}: ${scene.name}: ${drawn.calls} draw calls, ${drawn.triangles} triangles -> ${file}`);
    }
    const errors = session.errors();
    if (errors.length) { failed = true; console.log(errors.slice(0, 5).join('\n')); }
  } finally { await session.close().catch(() => {}); }
}
process.exit(failed ? 1 : 0);
