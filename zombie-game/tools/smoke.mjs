// End-to-end smoke test: loads the built game in headless Chromium and drives a whole session
// through the debug hooks (window.__game): title → play (bot, fast-forward) → pause/resume →
// death → game over → restart → quit to title, then a short touch-layout pass.
//
//   node tools/smoke.mjs [--waves 3] [--shots dir] [--timeout 420] [--scale 10] [--no-mobile]
//
// Exits 1 on any failed check, page error or console error.
import fs from 'node:fs';
import path from 'node:path';
import { openGame } from './lib/browser.mjs';

const args = process.argv.slice(2);
const opt = { waves: 3, shots: null, timeout: 420, scale: 10, mobile: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--waves') opt.waves = Number(args[++i]);
  else if (a === '--shots') opt.shots = args[++i];
  else if (a === '--timeout') opt.timeout = Number(args[++i]);
  else if (a === '--scale') opt.scale = Number(args[++i]);
  else if (a === '--no-mobile') opt.mobile = false;
  else { console.error('unknown arg', a); process.exit(2); }
}
if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });

// Software-GL noise that is not a defect of the page.
const IGNORED = [/GPU stall due to ReadPixels/i, /Automatic fallback to software WebGL/i, /fonts\.g(oogleapis|static)\.com/i];
const realErrors = (list) => list.filter((l) => !IGNORED.some((re) => re.test(l)));

let failures = 0;
function check(name, ok, detail = '') {
  if (ok) console.log(`  ok   ${name}${detail ? ' — ' + detail : ''}`);
  else { failures += 1; console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}

const snap = (page) => page.evaluate(() => window.__game.snapshot());
async function shot(page, name) {
  if (!opt.shots) return;
  // Screenshots need real frames: drop the fast-forward for a moment.
  const saved = await page.evaluate(() => {
    const d = window.__game.debug; const s = { r: d.renderEvery, t: d.timeScale };
    d.renderEvery = 1; d.timeScale = Math.min(d.timeScale, 1); return s;
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(opt.shots, name + '.png') });
  await page.evaluate((s) => { const d = window.__game.debug; d.renderEvery = s.r; d.timeScale = s.t; }, saved);
}
async function waitFor(page, fn, timeoutMs, arg) {
  try { await page.waitForFunction(fn, arg, { timeout: timeoutMs, polling: 250 }); return true; } catch { return false; }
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

async function desktopPass() {
  console.log('desktop 1280x720');
  const s = await openGame({ width: 1280, height: 720 });
  const { page } = s;
  try {
    check('game booted', await waitFor(page, () => !!window.__game, 45000));
    // Software GL is fill-rate bound: the low preset keeps the run short.
    await page.evaluate(() => window.__game.ctx.events.emit('ui:setting', { key: 'quality', value: 'low' }));
    await page.waitForTimeout(1500);
    let st = await snap(page);
    check('title screen is the first mode', st.mode === 'menu', `mode=${st.mode}`);
    check('start button visible', await visible(page, '#btn-start'));
    await shot(page, 'desktop-title');

    await page.click('#btn-start');
    await page.waitForTimeout(600);
    st = await snap(page);
    check('clicking start begins a run', st.mode === 'playing', `mode=${st.mode}`);
    check('player starts alive at full health', st.alive && st.health === 100, `health=${st.health}`);
    check('pistol in hand', st.weapon === 'pistol', `weapon=${st.weapon}`);
    await page.waitForTimeout(1200);
    await shot(page, 'desktop-start');

    // --- fast-forward with the bot ---------------------------------------------------------
    await page.evaluate((scale) => {
      const g = window.__game;
      g.debug.god = true; g.debug.bot = true; g.debug.timeScale = scale; g.debug.renderEvery = 8;
      window.__seen = { events: {}, weapons: {}, maxZombies: 0, types: {} };
      const ev = g.ctx.events;
      for (const name of ['wave:start', 'wave:clear', 'zombie:spawn', 'zombie:killed', 'weapon:fire', 'weapon:reload',
        'weapon:unlock', 'grenade:throw', 'explosion', 'pickup:spawn', 'pickup:collect', 'player:hurt', 'score:add',
        'boss:spawn', 'powerup:start', 'zombie:attack', 'zombie:spit']) {
        ev.on(name, (p) => {
          window.__seen.events[name] = (window.__seen.events[name] || 0) + 1;
          if (name === 'zombie:spawn' && p && (p.type || (p.zombie && p.zombie.type))) {
            const t = p.type || p.zombie.type;
            window.__seen.types[t] = (window.__seen.types[t] || 0) + 1;
          }
          if (name === 'weapon:unlock' && p) window.__seen.weapons[p.weaponId || p.id || '?'] = true;
        });
      }
    }, opt.scale);

    const t0 = Date.now();
    let last = '';
    let shotAt = 0;
    let stuckSince = Date.now();
    let lastKills = -1;
    while ((Date.now() - t0) / 1000 < opt.timeout) {
      await page.waitForTimeout(3000);
      st = await snap(page);
      const line = `wave ${st.wave} ${st.phase} zombies=${st.zombies} left=${st.remaining} kills=${st.kills} score=${st.score} hp=${Math.round(st.health)} ${st.weapon}`;
      if (line !== last) { console.log(`    [${Math.round((Date.now() - t0) / 1000)}s t=${st.time.toFixed(0)}] ${line}`); last = line; }
      if (st.kills !== lastKills || st.phase !== 'active') { lastKills = st.kills; stuckSince = Date.now(); }
      if (st.zombies >= 6 && shotAt < 2) { shotAt += 1; await shot(page, `desktop-fight-${shotAt}`); }
      if (st.mode !== 'playing') break;
      if (st.wave > opt.waves || (st.wave === opt.waves && st.phase !== 'active' && st.zombies === 0)) break;
      if (Date.now() - stuckSince > 90000) { console.log('    no kill for 90 s of real time — giving up'); break; }
    }
    const seen = await page.evaluate(() => window.__seen);
    console.log('    events:', JSON.stringify(seen.events));
    console.log('    spawned types:', JSON.stringify(seen.types), 'unlocked:', Object.keys(seen.weapons).join(',') || '-');
    st = await snap(page);
    check(`bot cleared ${opt.waves} wave(s)`, (seen.events['wave:clear'] || 0) >= opt.waves, `wave:clear x${seen.events['wave:clear'] || 0}, now wave ${st.wave} ${st.phase}`);
    check('zombies spawned and died', (seen.events['zombie:spawn'] || 0) > 0 && st.kills > 0, `spawned ${seen.events['zombie:spawn'] || 0}, kills ${st.kills}`);
    check('shots registered hits', st.shots > 0 && st.hits > 0, `shots ${st.shots}, hits ${st.hits}`);
    check('score increased', st.score > 0, `score ${st.score}`);
    check('still playing after the fast-forward', st.mode === 'playing', `mode=${st.mode}`);
    check('player inside the arena', Math.abs(st.pos[0]) <= 45 && Math.abs(st.pos[2]) <= 45 && Number.isFinite(st.pos[1]), `pos=${st.pos.map((v) => v.toFixed(1))}`);
    if (opt.waves >= 2) check('a supply crate arrived', (seen.events['pickup:spawn'] || 0) > 0);
    await shot(page, 'desktop-after-waves');

    // --- pause / resume --------------------------------------------------------------------
    await page.evaluate(() => { const g = window.__game; g.debug.timeScale = 1; g.debug.renderEvery = 1; g.debug.bot = false; g.pause(); });
    await page.waitForTimeout(700);
    st = await snap(page);
    check('pause() pauses', st.mode === 'paused', `mode=${st.mode}`);
    const tPaused = st.time;
    check('resume button visible while paused', await visible(page, '#btn-resume'));
    await shot(page, 'desktop-pause');
    await page.waitForTimeout(600);
    check('time stands still while paused', (await snap(page)).time === tPaused);

    // Settings panel opens and closes.
    if (await visible(page, '#btn-settings')) {
      await page.click('#btn-settings');
      await page.waitForTimeout(500);
      check('settings panel opens', await visible(page, '#set-volume'));
      await shot(page, 'desktop-settings');
      if (await visible(page, '#btn-settings-back')) await page.click('#btn-settings-back');
      await page.waitForTimeout(400);
    }
    await page.click('#btn-resume');
    await page.waitForTimeout(500);
    st = await snap(page);
    check('resume button resumes', st.mode === 'playing', `mode=${st.mode}`);

    // --- death → game over → restart ---------------------------------------------------------
    await page.evaluate(() => {
      const g = window.__game;
      g.debug.god = false; g.debug.bot = false; g.debug.timeScale = 1;
      g.ctx.player.damage(9999, null, 'test');
    });
    check('game over reached after dying', await waitFor(page, () => window.__game.snapshot().mode === 'gameover', 60000));
    await page.waitForTimeout(1500);
    check('play-again button visible', await visible(page, '#btn-again'));
    await shot(page, 'desktop-gameover');
    await page.click('#btn-again');
    await page.waitForTimeout(700);
    st = await snap(page);
    check('play again starts a fresh run', st.mode === 'playing' && st.alive && st.health === 100 && st.kills === 0 && st.score === 0,
      `mode=${st.mode} health=${st.health} kills=${st.kills} score=${st.score} wave=${st.wave}`);

    // --- quit to title ---------------------------------------------------------------------
    await page.evaluate(() => window.__game.pause());
    await page.waitForTimeout(500);
    await page.click('#btn-quit');
    await page.waitForTimeout(600);
    st = await snap(page);
    check('quit returns to the title', st.mode === 'menu', `mode=${st.mode}`);

    const errs = realErrors(s.errors);
    check('no console or page errors', errs.length === 0, errs.slice(0, 6).join(' | '));
    if (errs.length > 6) console.log(`    … ${errs.length - 6} more`);
  } finally {
    await s.close();
  }
}

async function mobilePass() {
  console.log('touch 844x390');
  const s = await openGame({ mobile: true });
  const { page } = s;
  try {
    check('game booted (touch)', await waitFor(page, () => !!window.__game, 45000));
    await page.waitForTimeout(1500);
    check('touch detected', await page.evaluate(() => window.__game.ctx.isTouch === true));
    await shot(page, 'mobile-title');
    await page.tap('#btn-start');
    await page.waitForTimeout(1500);
    let st = await snap(page);
    check('tap on start begins a run', st.mode === 'playing', `mode=${st.mode}`);
    const touchChildren = await page.evaluate(() => document.querySelector('#touch-root').children.length);
    check('touch controls present', touchChildren > 0, `${touchChildren} element(s) in #touch-root`);
    await page.evaluate(() => { const g = window.__game; g.debug.god = true; g.debug.bot = true; g.debug.timeScale = 8; g.debug.renderEvery = 8; });
    await waitFor(page, () => window.__game.snapshot().zombies >= 4, 60000);
    await page.evaluate(() => { const d = window.__game.debug; d.timeScale = 1; d.renderEvery = 1; });
    await page.waitForTimeout(800);
    await shot(page, 'mobile-fight');
    st = await snap(page);
    check('run still alive on touch', st.mode === 'playing' && st.alive, `mode=${st.mode}`);
    const errs = realErrors(s.errors);
    check('no console or page errors (touch)', errs.length === 0, errs.slice(0, 6).join(' | '));
  } finally {
    await s.close();
  }
}

await desktopPass();
if (opt.mobile) await mobilePass();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
