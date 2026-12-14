// End-to-end smoke test: loads the built game in headless Chromium and drives it with real input
// events and the debug hooks (window.__game). Three passes, one browser at a time:
//   desktop   title → start under the (emulated) pointer lock → the bot plays the waves
//             fast-forwarded → Esc pause, settings, resume → death → game over → play again → quit
//   fallback  the free-cursor look of a frame that is refused the pointer lock: mouse look, edge
//             turning, click to fire, P and Esc to pause and resume
//   touch     phone layout: on-screen controls, look drag, fire and pause buttons, a short fight
//
//   node tools/smoke.mjs [--waves 3] [--timeout 420] [--scale 10] [--shots dir] [--no-fallback] [--no-mobile]
//
// Nothing waits a fixed time for the game to get somewhere: every wait is on game state, on
// animation frames or on the run's own clock, under a cap that only a hang reaches.
// Exits 1 on any failed check, page error or console error. A pass that throws counts as a failed
// check naming the step it was in, and the remaining passes still run. The page's web fonts are
// optional, so a font host that is down or never answers fails nothing.
import fs from 'node:fs';
import path from 'node:path';
import { openGame, realErrors, screenshot, watchPage } from './lib/browser.mjs';

const USAGE = 'usage: node tools/smoke.mjs [--waves n] [--timeout seconds] [--scale n] [--shots dir] [--no-fallback] [--no-mobile]';
const args = process.argv.slice(2);
const opt = { waves: 3, shots: null, timeout: 420, scale: 10, fallback: true, mobile: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--waves') opt.waves = Number(args[++i]);
  else if (a === '--shots') opt.shots = args[++i];
  else if (a === '--timeout') opt.timeout = Number(args[++i]);
  else if (a === '--scale') opt.scale = Number(args[++i]);
  else if (a === '--no-fallback') opt.fallback = false;
  else if (a === '--no-mobile') opt.mobile = false;
  else { console.error(`unknown arg ${a}\n${USAGE}`); process.exit(2); }
}
if (!(Number.isInteger(opt.waves) && opt.waves >= 1) || !(opt.timeout > 0) || !(opt.scale > 0) || opt.shots === undefined) {
  console.error(USAGE);
  process.exit(2);
}
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });

const HANG_MS = 60000;      // cap on a wait that normally lasts a few frames; reaching it is a failure
const STALL_GAME_S = 150;   // the bot's run is given up after this much game time without a kill in an active wave
const WATCHDOG_S = opt.timeout + 300;

const firstLine = (err) => String((err && err.message) || err).split('\n')[0];

let failures = 0;
let stage = 'starting';     // what the test is doing, for the report of a pass that throws or hangs
let abandoned = false;      // the pass was given up on; a step of it that is still pending reports nothing more
function record(name, ok, detail = '') {
  if (ok) console.log(`  ok   ${name}${detail ? ' — ' + detail : ''}`);
  else { failures += 1; console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
function check(name, ok, detail) {
  if (!abandoned) record(name, ok, detail);
}

// Last resort, should the browser itself stop answering: exiting takes it down with this process.
const watchdog = setTimeout(() => {
  console.log(`  FAIL watchdog — no end after ${WATCHDOG_S} s, stuck at "${stage}"`);
  process.exit(1);
}, WATCHDOG_S * 1000);

// Told to stop: leave at once (which also ends the browser) rather than go on to the next pass.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    console.log(`\nstopped by ${signal} at "${stage}"`);
    process.exit(1);
  });
}

/**
 * Page-side bookkeeping: animation frames seen, how far the view has turned in total (summed
 * frame by frame, so the yaw wrapping round does not matter), event counts, and whatever text
 * the input layer has put on screen.
 */
function installProbe(page) {
  return page.evaluate(() => {
    const { ctx } = window.__game;
    const probe = { frames: 0, turned: 0, events: {}, types: {}, weapons: {}, crates: 0, hint: '' };
    window.__smoke = probe;
    let lastYaw = ctx.player.yaw;
    const tick = () => {
      probe.frames += 1;
      const yaw = ctx.player.yaw;
      probe.turned += Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
      lastYaw = yaw;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    for (const name of ['wave:start', 'wave:clear', 'zombie:spawn', 'zombie:killed', 'weapon:fire', 'weapon:reload',
      'weapon:unlock', 'grenade:throw', 'explosion', 'pickup:spawn', 'pickup:collect', 'player:hurt', 'score:add',
      'boss:spawn', 'powerup:start', 'zombie:attack', 'zombie:spit']) {
      ctx.events.on(name, (p) => {
        probe.events[name] = (probe.events[name] || 0) + 1;
        if (name === 'zombie:spawn' && p && p.zombie) probe.types[p.zombie.type] = (probe.types[p.zombie.type] || 0) + 1;
        if (name === 'weapon:unlock' && p) probe.weapons[p.weaponId] = true;
        if (name === 'pickup:spawn' && p && p.kind === 'crate') probe.crates += 1;
      });
    }
    new MutationObserver((records) => {
      for (const r of records) for (const node of r.addedNodes) if (node.textContent) probe.hint = node.textContent;
    }).observe(document.querySelector('#touch-root'), { childList: true, subtree: true });
  });
}

/** The game's snapshot plus what the checks need about the view, the input mode and the probe. */
const snap = (page) => page.evaluate(() => {
  const g = window.__game;
  const { ctx } = g;
  const probe = window.__smoke;
  return {
    ...g.snapshot(),
    maxHealth: ctx.player.maxHealth, pitch: ctx.player.pitch, turned: probe.turned,
    look: ctx.input.mode, locked: ctx.input.locked, lockHeld: document.pointerLockElement === ctx.canvas,
    fires: probe.events['weapon:fire'] || 0, cleared: probe.events['wave:clear'] || 0, crates: probe.crates,
  };
});

/** Poll a predicate in the page; false when the cap is reached. Any other failure is passed on. */
async function until(page, fn, arg, timeoutMs = HANG_MS) {
  try {
    await page.waitForFunction(fn, arg, { timeout: timeoutMs, polling: 100 });
    return true;
  } catch (err) {
    if (err && err.name === 'TimeoutError') return false;
    throw err;
  }
}
const untilMode = (page, mode) => until(page, (m) => window.__game.ctx.state.mode === m, mode);

/** Let the game run `n` whole frames: input sent before the call has been through an update by then. */
async function frames(page, n = 2) {
  const target = (await page.evaluate(() => window.__smoke.frames)) + n;
  await page.waitForFunction((t) => window.__smoke.frames >= t, target, { timeout: HANG_MS, polling: 'raf' });
}

/** Let the run's clock advance by `seconds`; returns how far the view turned meanwhile. */
async function turnOver(page, seconds) {
  const from = await snap(page);
  await page.waitForFunction((t) => window.__game.ctx.state.time >= t, from.time + seconds, { timeout: HANG_MS, polling: 'raf' });
  const to = await snap(page);
  return { yaw: to.turned - from.turned, pitch: to.pitch - from.pitch };
}

/**
 * A run opens with the gun still being raised: wait on the run's clock until it is ready to fire.
 * Reported as a check of its own, so that a wait which can never end (the setting it reads is
 * gone) is named at once instead of running into the cap unseen.
 */
async function gunRaised(page) {
  const raiseTime = await page.evaluate(() => window.__game.ctx.config.switchTime);
  const known = Number.isFinite(raiseTime) && raiseTime >= 0;
  const up = known && await until(page, (t) => window.__game.ctx.state.time > t, 2 * raiseTime);
  const why = !known ? `ctx.config.switchTime is ${raiseTime}` : up ? '' : `the run's clock has not passed ${2 * raiseTime} s`;
  check('the gun is raised before the first shot', up, why);
}

async function visible(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
  }, selector);
}

async function shot(page, name) {
  if (!opt.shots) return;
  // A screenshot needs the picture on screen to be current: draw every frame, at normal speed, for a moment.
  const saved = await page.evaluate(() => {
    const d = window.__game.debug; const s = { r: d.renderEvery, t: d.timeScale };
    d.renderEvery = 1; d.timeScale = Math.min(d.timeScale, 1); return s;
  });
  await frames(page, 3);
  await screenshot(page, path.join(opt.shots, name + '.png'));
  await page.evaluate((s) => { const d = window.__game.debug; d.renderEvery = s.r; d.timeScale = s.t; }, saved);
}

const fmt = (v) => v.toFixed(3);

/**
 * Open the game, run `body`, then report console errors. Whatever happens (a step throws, the
 * page stops answering), the browser and the server are closed before the next pass.
 */
async function runPass(label, openOptions, body) {
  console.log(label);
  stage = `${label}: opening the page`;
  const startedAt = Date.now();
  let s = null;
  let watch = null;
  abandoned = false;
  try {
    s = await openGame(openOptions);
    s.page.setDefaultTimeout(HANG_MS);
    watch = watchPage(s.page, HANG_MS);
    await Promise.race([body(s.page, s.errors), watch.hung]);
  } catch (err) {
    abandoned = true;
    record(`${label}: ran to the end`, false, `stopped at "${stage}": ${firstLine(err)}`);
  }
  if (watch) watch.stop();
  if (!s) return;
  const errs = realErrors(s.errors);
  record(`no console or page errors (${label})`, errs.length === 0, errs.slice(0, 6).join(' | '));
  if (errs.length > 6) console.log(`    … ${errs.length - 6} more`);
  stage = `${label}: closing the browser`;
  try { await s.close(); } catch (err) { record(`${label}: browser and server closed`, false, firstLine(err)); }
  console.log(`    took ${Math.round((Date.now() - startedAt) / 1000)} s`);
}

/**
 * Wait for the game, pick the low preset (software GL is fill-rate bound) and install the probe.
 * A page that reports an error and still has no game a little later is not waited for any longer.
 */
async function boot(page, errors) {
  stage = 'booting';
  const isUp = () => !!window.__game;
  const deadline = Date.now() + HANG_MS;
  let booted = false;
  while (!booted && Date.now() < deadline) {
    booted = await until(page, isUp, null, 500);
    if (!booted && realErrors(errors).length > 0) { booted = await until(page, isUp, null, 5000); break; }
  }
  check('game booted', booted, booted ? '' : realErrors(errors)[0] || `no window.__game after ${HANG_MS / 1000} s`);
  if (!booted) return false;
  await page.evaluate(() => window.__game.ctx.events.emit('ui:setting', { key: 'quality', value: 'low' }));
  await installProbe(page);
  await frames(page);
  return true;
}

async function desktopPass(page, errors) {
  if (!(await boot(page, errors))) return;
  stage = 'title screen';
  let st = await snap(page);
  check('title screen is the first mode', st.mode === 'menu', `mode=${st.mode}`);
  check('start button visible', await visible(page, '#btn-start'));
  await shot(page, 'desktop-title');

  stage = 'starting a run';
  await page.click('#btn-start');
  await frames(page);
  st = await snap(page);
  check('clicking start begins a run', st.mode === 'playing', `mode=${st.mode}`);
  check('player starts alive at full health', st.alive && st.health === st.maxHealth, `health=${st.health}/${st.maxHealth}`);
  const firstWeapon = await page.evaluate(() => window.__game.ctx.config.weaponOrder[0]);
  check('first weapon in hand', st.weapon === firstWeapon, `weapon=${st.weapon}`);
  check('start takes the pointer lock', st.look === 'pointerlock' && st.locked && st.lockHeld, `look=${st.look} locked=${st.locked}`);

  // The game drops mouse deltas for a moment after locking, so the first moves may not count.
  stage = 'mouse look under the lock';
  await page.mouse.move(400, 300);
  let turn = 0;
  for (let i = 1; i <= 10 && !(turn < -0.02); i++) {
    const before = (await snap(page)).turned;
    await page.mouse.move(400 + 40 * i, 300);
    await frames(page);
    turn = (await snap(page)).turned - before;
  }
  check('moving the mouse right turns the view right under the lock', turn < -0.02, `yaw ${fmt(turn)} rad`);
  await shot(page, 'desktop-start');

  // --- fast-forward with the bot ---------------------------------------------------------
  stage = 'bot run';
  await page.evaluate((scale) => {
    const d = window.__game.debug;
    d.god = true; d.bot = true; d.timeScale = scale; d.renderEvery = 8;
  }, opt.scale);
  const t0 = Date.now();
  const realSeconds = () => Math.round((Date.now() - t0) / 1000);
  let last = '';
  let shotAt = 0;
  let lastKills = -1;
  let lastKillTime = 0;
  for (;;) {
    const done = await until(page, (n) => window.__game.ctx.state.mode !== 'playing' || (window.__smoke.events['wave:clear'] || 0) >= n, opt.waves, 3000);
    st = await snap(page);
    const line = `wave ${st.wave} ${st.phase} zombies=${st.zombies} left=${st.remaining} kills=${st.kills} score=${st.score} hp=${Math.round(st.health)} ${st.weapon}`;
    if (line !== last) { console.log(`    [${realSeconds()}s t=${st.time.toFixed(0)}] ${line}`); last = line; }
    if (done) break;
    if (st.kills !== lastKills || st.phase !== 'active') { lastKills = st.kills; lastKillTime = st.time; }
    if (st.time - lastKillTime > STALL_GAME_S) { console.log(`    no kill for ${STALL_GAME_S} s of game time — giving up`); break; }
    if (realSeconds() > opt.timeout) { console.log(`    --timeout ${opt.timeout} s reached — giving up`); break; }
    if (st.zombies >= 6 && shotAt < 2) { shotAt += 1; await shot(page, `desktop-fight-${shotAt}`); }
  }
  const seen = await page.evaluate(() => window.__smoke);
  console.log('    events:', JSON.stringify(seen.events));
  console.log('    spawned types:', JSON.stringify(seen.types), 'unlocked:', Object.keys(seen.weapons).join(',') || '-');
  check(`bot cleared ${opt.waves} wave(s)`, st.cleared >= opt.waves, `wave:clear x${st.cleared}, now wave ${st.wave} ${st.phase}`);
  check('zombies spawned and died', (seen.events['zombie:spawn'] || 0) > 0 && st.kills > 0, `spawned ${seen.events['zombie:spawn'] || 0}, kills ${st.kills}`);
  check('shots registered hits', st.shots > 0 && st.hits > 0, `shots ${st.shots}, hits ${st.hits}`);
  check('score increased', st.score > 0, `score ${st.score}`);
  check('still playing after the fast-forward', st.mode === 'playing', `mode=${st.mode}`);
  const half = await page.evaluate(() => window.__game.ctx.config.arena.half);
  check('player inside the arena', Math.abs(st.pos[0]) <= half && Math.abs(st.pos[2]) <= half && Number.isFinite(st.pos[1]), `pos=${st.pos.map((v) => v.toFixed(1))}`);
  // The crate is reported when it lands, a moment of game time after the wave was cleared.
  const crate = st.cleared > 0 && await until(page, () => window.__smoke.crates > 0);
  check('a supply crate landed after a cleared wave', crate, st.cleared > 0 ? '' : 'no wave was cleared');
  await shot(page, 'desktop-after-waves');

  // --- pause / resume --------------------------------------------------------------------
  stage = 'pausing with Esc';
  await page.evaluate(() => { const d = window.__game.debug; d.timeScale = 1; d.bot = false; });
  await page.keyboard.press('Escape');
  await untilMode(page, 'paused');
  st = await snap(page);
  check('Esc releases the pointer lock and pauses', st.mode === 'paused' && !st.locked && !st.lockHeld, `mode=${st.mode} locked=${st.locked}`);
  check('resume button visible while paused', await visible(page, '#btn-resume'));
  await shot(page, 'desktop-pause');
  await frames(page, 3);
  check('time stands still while paused', (await snap(page)).time === st.time);

  stage = 'settings panel';
  await page.click('#btn-settings');
  check('settings panel opens', await visible(page, '#set-volume') && !(await visible(page, '#btn-resume')));
  await shot(page, 'desktop-settings');
  await page.click('#btn-settings-back');
  check('settings panel closes', !(await visible(page, '#set-volume')) && await visible(page, '#btn-resume'));

  stage = 'resuming';
  await page.click('#btn-resume');
  const running = await until(page, (t) => window.__game.ctx.state.time > t, st.time);
  st = await snap(page);
  check('resume button resumes', st.mode === 'playing' && running, `mode=${st.mode}`);
  check('the pointer lock is held again after resuming', st.locked && st.lockHeld && st.look === 'pointerlock', `look=${st.look} locked=${st.locked}`);

  // --- cover from a blast ------------------------------------------------------------------
  // In one call, so that no frame passes: the same blast at the same distance, once with a container
  // between it and the player and once on open ground. The player is back in place before play goes on.
  stage = 'blast cover';
  const blast = await page.evaluate(() => {
    const g = window.__game;
    const { player, world } = g.ctx;
    const box = world.colliders.find((c) => c.tag === 'container' && c.minY === 0 && c.active);
    if (!box) return null;
    const alongX = box.maxX - box.minX > box.maxZ - box.minZ;
    const mid = alongX ? (box.minX + box.maxX) / 2 : (box.minZ + box.maxZ) / 2;
    const near = (alongX ? box.maxZ : box.maxX) + 1.2;      // the player, 1.2 m off one long side
    const far = (alongX ? box.minZ : box.minX) - 1.2;       // the blast, as far off the other
    const was = { x: player.pos.x, y: player.pos.y, z: player.pos.z, health: player.health, god: g.debug.god };
    const hurtBy = (px, pz, bx, bz) => {
      player.pos.set(px, 0, pz);
      player.health = player.maxHealth;
      g.ctx.explode({ x: bx, y: 0.2, z: bz }, { radius: 7, damage: 120, source: 'grenade' });
      return player.maxHealth - player.health;
    };
    g.debug.god = false;
    const behind = alongX ? hurtBy(mid, near, mid, far) : hurtBy(near, mid, far, mid);
    const start = world.playerStart;
    const open = hurtBy(start.x, start.z, start.x, start.z - (near - far));
    g.debug.god = was.god;
    player.pos.set(was.x, was.y, was.z);
    player.health = was.health;
    return { behind, open };
  });
  check('a container between them shelters the player from a blast', !!blast && blast.behind === 0 && blast.open > 0,
    blast ? `damage behind the container ${blast.behind}, on open ground ${blast.open.toFixed(1)}` : 'no container on the ground');

  // --- death → game over → restart ---------------------------------------------------------
  stage = 'death';
  const died = await page.evaluate(() => {
    const g = window.__game;
    g.debug.god = false;
    g.ctx.player.damage(g.ctx.player.maxHealth * 100, null, 'test');
    return !g.ctx.player.alive;
  });
  check('lethal damage kills the player', died);
  check('game over reached after dying', await untilMode(page, 'gameover'));
  st = await snap(page);
  check('game over releases the pointer lock', !st.locked && !st.lockHeld);
  check('play-again button visible', await visible(page, '#btn-again'));
  await shot(page, 'desktop-gameover');
  stage = 'playing again';
  await page.click('#btn-again');
  await frames(page);
  st = await snap(page);
  check('play again starts a fresh run', st.mode === 'playing' && st.alive && st.health === st.maxHealth && st.kills === 0 && st.score === 0 && st.locked,
    `mode=${st.mode} health=${st.health} kills=${st.kills} score=${st.score} wave=${st.wave} locked=${st.locked}`);

  // --- quit to title ---------------------------------------------------------------------
  stage = 'quitting to the title';
  await page.evaluate(() => window.__game.pause());
  st = await snap(page);
  check('pause() pauses', st.mode === 'paused', `mode=${st.mode}`);
  await page.click('#btn-quit');
  await frames(page);
  st = await snap(page);
  check('quit returns to the title', st.mode === 'menu' && await visible(page, '#btn-start'), `mode=${st.mode}`);
}

async function fallbackPass(page, errors) {
  if (!(await boot(page, errors))) return;
  const { width, height } = page.viewportSize();
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  // Nothing but the mouse may turn the view or hurt the player here.
  await page.evaluate(() => { const d = window.__game.debug; d.noSpawn = true; d.god = true; d.renderEvery = 4; });

  stage = 'starting a run without the pointer lock';
  await page.click('#btn-start');
  await frames(page);
  let st = await snap(page);
  check('a run starts although the lock is refused', st.mode === 'playing', `mode=${st.mode}`);
  check('look mode is the free-cursor fallback', st.look === 'fallback' && !st.locked && !st.lockHeld, `look=${st.look} locked=${st.locked}`);
  const hint = await page.evaluate(() => window.__smoke.hint);
  check('a hint explains the free-cursor look', hint.trim().length > 0, hint.replace(/\s+/g, ' '));

  stage = 'free-cursor mouse look';
  await page.mouse.move(cx, cy);
  await frames(page);
  let before = await snap(page);
  await page.mouse.move(cx + 80, cy);
  await frames(page);
  st = await snap(page);
  check('moving the mouse right turns the view right', st.turned - before.turned < -0.02, `yaw ${fmt(st.turned - before.turned)} rad`);
  before = st;
  await page.mouse.move(cx + 80, cy - 50);
  await frames(page);
  st = await snap(page);
  check('moving the mouse up looks up', st.pitch - before.pitch > 0.02, `pitch ${fmt(st.pitch - before.pitch)} rad`);
  let turn = await turnOver(page, 0.25);
  check('the view rests while the cursor rests in the middle', Math.abs(turn.yaw) < 1e-3 && Math.abs(turn.pitch) < 1e-3, `yaw ${fmt(turn.yaw)} pitch ${fmt(turn.pitch)} rad`);

  stage = 'edge turning';
  await page.mouse.move(width - 2, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  const further = await turnOver(page, 0.2);
  check('the cursor resting at the right edge keeps turning right', turn.yaw < -0.03 && further.yaw < -0.03, `yaw ${fmt(turn.yaw)} then ${fmt(further.yaw)} rad`);
  await page.mouse.move(1, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  check('the cursor resting at the left edge keeps turning left', turn.yaw > 0.03, `yaw ${fmt(turn.yaw)} rad`);
  await page.mouse.move(cx, cy);
  await frames(page);
  turn = await turnOver(page, 0.2);
  check('turning stops when the cursor is back in the middle', Math.abs(turn.yaw) < 1e-3, `yaw ${fmt(turn.yaw)} rad`);

  stage = 'click to fire';
  await gunRaised(page);
  before = await snap(page);
  await page.mouse.click(cx, cy);
  const fired = await until(page, (n) => (window.__smoke.events['weapon:fire'] || 0) > n, before.fires);
  st = await snap(page);
  check('a click fires', fired && st.mode === 'playing' && st.look === 'fallback', `shots ${before.shots} → ${st.shots}, mode=${st.mode}`);

  stage = 'pause keys';
  await page.keyboard.press('KeyP');
  check('P pauses', await untilMode(page, 'paused'));
  check('resume button visible while paused', await visible(page, '#btn-resume'));
  await page.keyboard.press('KeyP');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('P resumes, and the same press does not pause again', st.mode === 'playing', `mode=${st.mode}`);
  await page.keyboard.press('Escape');
  check('Esc pauses', await untilMode(page, 'paused'));
  await page.keyboard.press('Escape');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('Esc resumes without the lock', st.mode === 'playing' && st.look === 'fallback', `mode=${st.mode} look=${st.look}`);

  // After a menu the cursor has to enter the picture again before it steers.
  stage = 'mouse look after resuming';
  await page.mouse.move(cx + 20, cy);
  await frames(page);
  before = await snap(page);
  await page.mouse.move(cx + 100, cy);
  await frames(page);
  st = await snap(page);
  check('mouse look works again after resuming', st.turned - before.turned < -0.02, `yaw ${fmt(st.turned - before.turned)} rad`);
  await shot(page, 'fallback-play');
}

async function mobilePass(page, errors) {
  if (!(await boot(page, errors))) return;
  const controlsShown = () => page.evaluate(() => Array.from(document.querySelectorAll('#touch-root *')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).length);
  stage = 'title screen';
  let st = await snap(page);
  check('touch detected', st.look === 'touch' && await page.evaluate(() => window.__game.ctx.isTouch === true), `look=${st.look}`);
  check('no touch controls on the title screen', (await controlsShown()) === 0);
  await shot(page, 'mobile-title');

  stage = 'starting a run';
  await page.evaluate(() => { const d = window.__game.debug; d.noSpawn = true; d.god = true; });
  await page.tap('#btn-start');
  await frames(page);
  st = await snap(page);
  check('tap on start begins a run', st.mode === 'playing', `mode=${st.mode}`);
  const shown = await controlsShown();
  check('touch controls shown during play', shown > 0, `${shown} element(s) on screen in #touch-root`);

  stage = 'look drag';
  const spot = await page.evaluate(() => {
    const root = document.querySelector('#touch-root');
    for (const fy of [0.4, 0.3, 0.5]) {
      for (const fx of [0.62, 0.7, 0.55]) {
        const x = Math.round(window.innerWidth * fx);
        const y = Math.round(window.innerHeight * fy);
        const el = document.elementFromPoint(x, y);
        if (el && root.contains(el) && !el.closest('[role="button"]')) return { x, y };
      }
    }
    return null;
  });
  check('the right half of the screen takes look drags', !!spot);
  if (spot) {
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const from = await snap(page);
    await touch('touchStart', spot.x, spot.y);
    for (let i = 1; i <= 4; i++) await touch('touchMove', spot.x - 25 * i, spot.y);
    await touch('touchEnd');
    await frames(page);
    st = await snap(page);
    check('dragging left on the right half turns the view left', st.turned - from.turned > 0.02, `yaw ${fmt(st.turned - from.turned)} rad`);
  }

  stage = 'fire button';
  await gunRaised(page);
  const before = await snap(page);
  await page.tap('#touch-root [aria-label="开火"]');
  const fired = await until(page, (n) => (window.__smoke.events['weapon:fire'] || 0) > n, before.fires);
  check('a tap on the fire button fires', fired, `shots ${before.shots} → ${(await snap(page)).shots}`);

  stage = 'pause button';
  await page.tap('#touch-root [aria-label="暂停"]');
  check('the pause button pauses', await untilMode(page, 'paused'));
  check('touch controls hidden while paused', (await controlsShown()) === 0);
  await page.tap('#btn-resume');
  await untilMode(page, 'playing');
  await frames(page, 3);
  st = await snap(page);
  check('tap on resume resumes', st.mode === 'playing' && (await controlsShown()) > 0, `mode=${st.mode}`);

  stage = 'touch fight';
  await page.evaluate((scale) => {
    const d = window.__game.debug;
    d.noSpawn = false; d.bot = true; d.timeScale = scale; d.renderEvery = 8;
  }, opt.scale);
  check('the horde arrives and the bot kills on touch', await until(page, () => window.__game.snapshot().kills > 0), `kills ${(await snap(page)).kills}`);
  if (opt.shots) {
    // Only for the picture: a few of them in view, if that many come at once.
    await until(page, () => window.__game.snapshot().zombies >= 4, null, 20000);
    await shot(page, 'mobile-fight');
  }
  st = await snap(page);
  check('run still going on touch', st.mode === 'playing' && st.alive, `mode=${st.mode}`);
}

await runPass('desktop 1280x720', { width: 1280, height: 720 }, desktopPass);
if (opt.fallback) await runPass('fallback look 960x540', { width: 960, height: 540, pointerLock: 'deny' }, fallbackPass);
if (opt.mobile) await runPass('touch 844x390', { mobile: true }, mobilePass);
clearTimeout(watchdog);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
