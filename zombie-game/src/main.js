// Entry point: builds the renderer and the shared context, creates every system, runs the
// state machine (menu → playing ⇄ paused → gameover) and the frame loop.
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { createEvents } from './events.js';
import { createScore } from './score.js';
import { loadJSON, saveJSON } from './storage.js';
import { angleDelta, clamp, explosionFalloff } from './mathutil.js';
import { createInput } from './input.js';
import { createWorld } from './world.js';
import { createNav } from './nav.js';
import { createWaveDirector } from './waves.js';
import { createPlayer } from './player.js';
import { createWeapons } from './weapons.js';
import { createZombies } from './zombies.js';
import { createBarrels } from './barrels.js';
import { createPickups } from './pickups.js';
import { createEffects } from './effects.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';

const MAX_FRAME_DT = 0.05;      // simulation never advances more than this per frame
const DEATH_SLOWMO_TIME = 2.2;  // real seconds between dying and the game-over screen
const NAV_RETARGET_INTERVAL = 0.2;

function showFatal(message) {
  let el = document.getElementById('fatal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal';
    el.style.cssText = 'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;' +
      'padding:24px;background:#0b0e10;color:#e8e2d4;font:16px/1.6 system-ui,sans-serif;text-align:center;z-index:999';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.hidden = false;
}

function detectTouch() {
  try {
    return window.matchMedia('(pointer: coarse)').matches && (navigator.maxTouchPoints > 0 || 'ontouchstart' in window);
  } catch {
    return 'ontouchstart' in window;
  }
}

function resolveQuality(name, isTouch) {
  const key = name in CONFIG.quality ? name : (isTouch ? 'low' : 'high');
  return { ...CONFIG.quality[key] };
}

function boot() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) { showFatal('页面缺少 #game-canvas，无法启动游戏。'); return; }

  const isTouch = detectTouch();
  const settings = { ...CONFIG.settingsDefaults, ...loadJSON('settings', {}) };
  const quality = resolveQuality(settings.quality, isTouch);

  /** @type {THREE.WebGLRenderer} */
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
  } catch (err) {
    console.error(err);
    showFatal('无法创建 WebGL 画面。请换用支持 WebGL 的浏览器，或在浏览器设置中开启硬件加速后重试。');
    return;
  }
  renderer.shadowMap.enabled = true;               // per-light castShadow follows ctx.quality.shadows
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.autoClear = false;                      // the view-model is a second pass over the same frame

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CONFIG.player.fov, 16 / 9, 0.08, 400);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  const events = createEvents();
  const ctx = {
    config: CONFIG,
    events,
    renderer,
    scene,
    camera,
    canvas,
    isTouch,
    settings,
    quality,
    rng: Math.random,
    /** mode: 'menu' | 'playing' | 'paused' | 'gameover'. time: seconds of play in this run. */
    state: { mode: 'menu', time: 0, dying: false },
    /** renderEvery: draw only every Nth frame (tests fast-forward without paying for pixels). */
    debug: { god: false, timeScale: 1, bot: false, noSpawn: false, renderEvery: 1 },
    score: createScore(CONFIG.score),
    // systems, filled in below
    input: null, world: null, nav: null, director: null, player: null, weapons: null,
    zombies: null, barrels: null, pickups: null, effects: null, audio: null, hud: null,
    /** Shared explosion resolution, set below. */
    explode: null,
  };

  // ---- systems (construction order matters only where a factory reads another system) ----
  ctx.input = createInput(ctx);
  ctx.world = createWorld(ctx);
  ctx.nav = createNav({
    bounds: ctx.world.bounds,
    colliders: ctx.world.colliders,
    cellSize: CONFIG.arena.navCell,
    agentRadius: CONFIG.arena.navAgentRadius,
  });
  ctx.director = createWaveDirector(CONFIG.waves, ctx.rng);
  ctx.player = createPlayer(ctx);
  ctx.weapons = createWeapons(ctx);
  ctx.zombies = createZombies(ctx);
  ctx.barrels = createBarrels(ctx);
  ctx.pickups = createPickups(ctx);
  ctx.effects = createEffects(ctx);
  ctx.audio = createAudio(ctx);
  ctx.hud = createHud(ctx);

  const { input, world, nav, director, player, weapons, zombies, barrels, pickups, effects, audio, hud, score, state } = ctx;

  // ---- shared combat helper ---------------------------------------------------------------
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();

  /**
   * Resolve an explosion: visuals/sound via the 'explosion' event, then damage to zombies,
   * barrels and the player (linear falloff, see mathutil.explosionFalloff).
   * @param {THREE.Vector3} position
   * @param {{radius:number, damage:number, source:'grenade'|'barrel'|'exploder', weaponId?:string,
   *          playerDamage?:number, zombieDamage?:number}} opts
   *   playerDamage / zombieDamage override the peak damage dealt to that side (default: damage).
   */
  ctx.explode = function explode(position, opts) {
    const pos = tmpV2.copy(position);            // callers may pass scratch vectors
    const radius = opts.radius;
    events.emit('explosion', { position: pos, radius, source: opts.source });
    const zombieDamage = opts.zombieDamage ?? opts.damage;
    const playerDamage = opts.playerDamage ?? opts.damage;
    zombies.damageRadius(pos, radius, zombieDamage, { source: 'explosion', weaponId: opts.weaponId || opts.source });
    barrels.damageRadius(pos, radius, opts.damage);
    if (player.alive && playerDamage > 0) {
      player.getEyePosition(tmpV);
      tmpV.y -= CONFIG.player.eyeHeight * 0.5;   // measure to the body centre
      const f = explosionFalloff(tmpV.distanceTo(pos), radius);
      if (f > 0) player.damage(playerDamage * f, pos, 'explosion');
    }
  };

  // ---- run bookkeeping --------------------------------------------------------------------
  let best = loadJSON('best', { score: 0, wave: 0 });
  let waveFlawless = true;
  let deathTimer = 0;
  let navTimer = 0;

  function resetRun() {
    state.time = 0;
    state.dying = false;
    deathTimer = 0;
    navTimer = 0;
    waveFlawless = true;
    score.reset();
    effects.reset();
    zombies.reset();
    barrels.reset();
    pickups.reset();
    player.reset();
    weapons.reset();
    director.start();
    nav.updateTarget(player.pos.x, player.pos.z);
  }

  function setMode(mode) {
    state.mode = mode;
    input.setEnabled(mode === 'playing');
  }

  function showTitle() {
    resetRun();
    setMode('menu');
    input.exitLock();
    hud.showScreen('title', { best });
  }

  /** Must run inside a user gesture (menu click): it unlocks audio and requests pointer lock. */
  function startRun() {
    audio.unlock();
    input.requestLock();
    resetRun();
    setMode('playing');
    hud.showScreen(null);
    events.emit('game:start', {});
  }

  function pause() {
    if (state.mode !== 'playing' || state.dying) return;
    setMode('paused');
    input.exitLock();
    hud.showScreen('pause', {});
    events.emit('game:pause', {});
  }

  /** Must run inside a user gesture. */
  function resume() {
    if (state.mode !== 'paused') return;
    audio.unlock();
    input.requestLock();
    setMode('playing');
    hud.showScreen(null);
    events.emit('game:resume', {});
  }

  function buildStats() {
    const st = score.stats;
    return {
      score: score.score,
      wave: director.wave,
      time: state.time,
      kills: st.kills,
      headshots: st.headshots,
      accuracy: score.accuracy(),
      bestCombo: st.bestCombo,
      grenadeKills: st.grenadeKills,
      byType: { ...st.byType },
      best: best.score,
      bestWave: best.wave,
      isNewBest: false,
    };
  }

  function gameOver() {
    const stats = buildStats();
    if (stats.score > (best.score || 0)) {
      stats.isNewBest = true;
      best = { score: stats.score, wave: Math.max(stats.wave, best.wave || 0) };
    } else if (stats.wave > (best.wave || 0)) {
      best = { score: best.score || 0, wave: stats.wave };
    }
    saveJSON('best', best);
    stats.best = best.score;
    stats.bestWave = best.wave;
    state.dying = false;
    setMode('gameover');
    input.exitLock();
    hud.showScreen('gameover', stats);
    events.emit('game:over', { stats });
  }

  // ---- event wiring -----------------------------------------------------------------------
  events.on('ui:start', startRun);
  events.on('ui:restart', startRun);
  events.on('ui:resume', resume);
  events.on('ui:quit', showTitle);

  events.on('input:lockchange', ({ locked }) => {
    if (!locked && state.mode === 'playing') pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  window.addEventListener('blur', () => pause());

  events.on('weapon:fire', ({ hitZombie }) => {
    score.stats.shots += 1;
    if (hitZombie) score.stats.hits += 1;
  });

  events.on('zombie:killed', ({ zombie, type, headshot, source }) => {
    const def = CONFIG.zombies[type] || (zombie && zombie.def);
    const r = score.onKill({ type, baseScore: def ? def.score : 100, headshot, source, time: state.time });
    events.emit('score:add', {
      amount: r.points, reason: 'kill', headshot: !!headshot, combo: r.combo, multiplier: r.multiplier, total: score.score,
    });
  });

  events.on('player:hurt', ({ amount }) => {
    score.stats.damageTaken += amount;
    waveFlawless = false;
  });

  events.on('player:died', () => {
    if (state.mode !== 'playing' || state.dying) return;
    state.dying = true;
    deathTimer = DEATH_SLOWMO_TIME;
  });

  function applyQuality() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, ctx.quality.pixelRatio));
    resize(true);
    events.emit('quality:change', { quality: ctx.quality });
  }

  events.on('ui:setting', ({ key, value }) => {
    if (!(key in CONFIG.settingsDefaults)) return;
    settings[key] = value;
    saveJSON('settings', settings);
    if (key === 'quality') {
      Object.assign(ctx.quality, resolveQuality(value, isTouch));
      autoQualityLocked = value !== 'auto';
      applyQuality();
    }
    events.emit('settings:change', { key, value });
  });

  // ---- viewport ---------------------------------------------------------------------------
  let viewW = 0;
  let viewH = 0;
  function resize(force) {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    if (!force && w === viewW && h === viewH) return;
    viewW = w;
    viewH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    events.emit('resize', { width: w, height: h });
  }
  window.addEventListener('resize', () => resize(false));

  // ---- adaptive quality (only when the setting is 'auto') ---------------------------------
  let autoQualityLocked = settings.quality !== 'auto';
  let perfTime = 0;
  let perfFrames = 0;
  let perfStrikes = 0;

  function stepDownQuality() {
    const q = ctx.quality;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    if (dpr > 1.01) q.pixelRatio = Math.max(1, dpr - 0.5);
    else if (q.shadows) { q.shadows = false; q.particles = Math.min(q.particles, 0.75); }
    else if (q.pixelRatio > 0.65) { q.pixelRatio = Math.max(0.6, q.pixelRatio * 0.8); q.particles = Math.min(q.particles, 0.45); }
    else return;
    applyQuality();
  }

  function trackPerformance(rawDt) {
    if (autoQualityLocked || state.mode !== 'playing' || rawDt > 0.25) return;
    perfTime += rawDt;
    perfFrames += 1;
    if (perfTime < 2.5) return;
    const fps = perfFrames / perfTime;
    perfTime = 0;
    perfFrames = 0;
    if (fps < 33) {
      perfStrikes += 1;
      if (perfStrikes >= 2) { perfStrikes = 0; stepDownQuality(); }
    } else {
      perfStrikes = 0;
    }
  }

  // ---- test bot (window.__game.debug.bot = true) ------------------------------------------
  const botEye = new THREE.Vector3();
  const botHead = new THREE.Vector3();
  let botGrenadeTimer = 6;

  function runBot(dt) {
    const st = input.state;
    st.fire = false;
    st.ads = false;
    st.sprint = false;
    st.moveX = 0;
    st.moveY = 0;
    if (!player.alive) return;

    let target = null;
    let bestD2 = Infinity;
    const list = zombies.list;
    for (let i = 0; i < list.length; i++) {
      const z = list[i];
      if (!z.alive) continue;
      const dx = z.pos.x - player.pos.x;
      const dz = z.pos.z - player.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; target = z; }
    }
    // Nothing within 14 m: go and collect the nearest loot or supply crate.
    if (!target || bestD2 > 14 * 14) {
      const loot = pickups.list;
      let goal = null;
      let goalD2 = Infinity;
      for (let i = 0; i < loot.length; i++) {
        const p = loot[i];
        if (p.pos.y > 1.2) continue;             // a crate still falling
        const dx = p.pos.x - player.pos.x;
        const dz = p.pos.z - player.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < goalD2) { goalD2 = d2; goal = p; }
      }
      if (goal) {
        const wantYaw = Math.atan2(-(goal.pos.x - player.pos.x), -(goal.pos.z - player.pos.z));
        player.yaw += angleDelta(player.yaw, wantYaw) * Math.min(1, 10 * dt);
        player.pitch += (0 - player.pitch) * Math.min(1, 10 * dt);
        st.moveY = 1;
        st.sprint = goalD2 > 36;
        // Sidestep now and then so a prop in the way does not hold the bot forever.
        st.moveX = Math.sin(state.time * 1.7) > 0.6 ? 1 : 0;
        return;
      }
    }
    if (!target) return;

    player.getEyePosition(botEye);
    zombies.getHeadPosition(target, botHead);
    const dx = botHead.x - botEye.x;
    const dy = botHead.y - botEye.y;
    const dz = botHead.z - botEye.z;
    const wantYaw = Math.atan2(-dx, -dz);
    const wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
    const k = Math.min(1, 16 * dt);
    const dyaw = angleDelta(player.yaw, wantYaw);
    const dpitch = wantPitch - player.pitch;
    player.yaw += dyaw * k;
    player.pitch = clamp(player.pitch + dpitch * k, -1.5, 1.5);
    st.fire = Math.abs(dyaw) < 0.05 && Math.abs(dpitch) < 0.05;

    const dist = Math.sqrt(bestD2);
    if (dist < 7) { st.moveY = -1; st.sprint = dist < 3.5; }
    st.moveX = Math.sin(state.time * 0.8) > 0 ? 1 : -1;

    botGrenadeTimer -= dt;
    if (botGrenadeTimer <= 0 && dist > 7 && dist < 18) { st.grenadePressed = true; botGrenadeTimer = 9; }

    // Prefer the highest unlocked weapon that still has ammunition.
    const slots = weapons.slots;
    for (let i = slots.length - 1; i >= 0; i--) {
      const s = slots[i];
      if (s.unlocked && (s.mag > 0 || s.reserve > 0)) {
        if (weapons.current !== s) st.switchTo = i;
        break;
      }
    }
  }

  // ---- simulation -------------------------------------------------------------------------
  function spawnFromDirector(type) {
    const w = CONFIG.waves;
    const p = nav.pickSpawn(player.pos.x, player.pos.z, { minDist: w.spawnMinDist, maxDist: w.spawnMaxDist, rng: ctx.rng });
    if (!p) return false;
    return !!zombies.spawn(type, p.x, p.z, director.modifiers);
  }

  function stepPlaying(dt) {
    state.time += dt;

    player.update(dt);
    weapons.update(dt);            // also while dying: grenades already in flight still go off

    navTimer -= dt;
    if (navTimer <= 0) {
      navTimer = NAV_RETARGET_INTERVAL;
      nav.updateTarget(player.pos.x, player.pos.z);
    }

    if (!ctx.debug.noSpawn && player.alive) {
      const res = director.update(dt, zombies.count, ctx.quality.maxZombies);
      if (res.countdown != null) events.emit('wave:countdown', { wave: director.wave + 1, seconds: res.countdown });
      if (res.started) {
        waveFlawless = true;
        events.emit('wave:start', res.started);
      }
      for (let i = 0; i < res.spawns.length; i++) {
        if (!spawnFromDirector(res.spawns[i])) director.requeue(res.spawns[i]);
      }
      if (res.cleared) {
        const { bonus } = score.onWaveClear(res.cleared.wave, waveFlawless);
        events.emit('score:add', {
          amount: bonus, reason: waveFlawless ? 'flawless' : 'wave', combo: score.combo, multiplier: score.multiplier, total: score.score,
        });
        events.emit('wave:clear', { ...res.cleared, bonus, flawless: waveFlawless });
      }
    }

    zombies.update(dt);
    barrels.update(dt);
    pickups.update(dt);

    const ended = score.update(state.time);
    if (ended > 1) events.emit('combo:end', { count: ended });
  }

  let titleAngle = 0;
  function stepTitleCamera(dt) {
    titleAngle += dt * 0.045;
    const shot = world.titleShot || { radius: 27, height: 8.5, lookY: 1.2 };
    camera.position.set(Math.cos(titleAngle) * shot.radius, shot.height, Math.sin(titleAngle) * shot.radius);
    camera.lookAt(0, shot.lookY, 0);
    if (camera.fov !== CONFIG.player.fov) { camera.fov = CONFIG.player.fov; camera.updateProjectionMatrix(); }
  }

  let lastMs = performance.now();
  let frameCount = 0;
  function frame(nowMs) {
    requestAnimationFrame(frame);
    const rawDt = Math.max(0, (nowMs - lastMs) / 1000);
    lastMs = nowMs;
    const frameDt = Math.min(rawDt, MAX_FRAME_DT);
    // debug.timeScale > 1 runs several fixed-size simulation steps per frame (fast-forward for
    // tests) instead of one oversized step; values below 1 are plain slow motion.
    const scale = Math.max(0, ctx.debug.timeScale);
    const steps = scale > 1 ? Math.min(24, Math.ceil(scale)) : 1;
    const stepDt = (frameDt * scale) / steps;
    let dt = 0;                   // simulated seconds this frame, shared by world/effects/audio/hud
    resize(false);
    trackPerformance(rawDt);

    input.update(frameDt);

    if (state.mode === 'playing') {
      if (input.state.pausePressed) {
        pause();
      } else {
        for (let s = 0; s < steps && state.mode === 'playing'; s++) {
          if (s > 0) input.endFrame();          // one-shot presses count once per frame
          if (ctx.debug.bot) runBot(stepDt);
          let d = stepDt;
          if (state.dying) {
            deathTimer -= frameDt / steps;      // the death pause runs on real time
            d *= 0.35;
          }
          stepPlaying(d);
          dt += d;
          if (state.dying && deathTimer <= 0) gameOver();
        }
      }
    } else if (state.mode === 'menu') {
      dt = frameDt;
      stepTitleCamera(dt);
    } else if (state.mode === 'gameover') {
      dt = frameDt * 0.5;
      player.update(dt);
      zombies.update(dt);
    }                             // paused: dt stays 0, menus animate on their own clocks

    world.update(dt);
    effects.update(dt);
    audio.update(dt);
    hud.update(dt);

    frameCount += 1;
    if (!(ctx.debug.renderEvery > 1) || frameCount % ctx.debug.renderEvery === 0) {
      renderer.clear();
      renderer.render(scene, camera);
      if ((state.mode === 'playing' || state.mode === 'paused') && player.alive) weapons.renderViewModel(renderer);
    }

    input.endFrame();
  }

  // ---- go ---------------------------------------------------------------------------------
  applyQuality();
  showTitle();
  requestAnimationFrame((t) => { lastMs = t; frame(t); });

  // Hooks for automated tests and debugging from the console.
  window.__game = {
    ctx,
    start: startRun,
    pause,
    resume,
    gameOver,
    debug: ctx.debug,
    /** Compact snapshot used by the smoke test. */
    snapshot() {
      return {
        mode: state.mode, time: state.time, wave: director.wave, phase: director.phase,
        zombies: zombies.count, remaining: director.remaining, score: score.score,
        health: player.health, alive: player.alive,
        weapon: weapons.current ? weapons.current.id : null,
        mag: weapons.current ? weapons.current.mag : 0,
        kills: score.stats.kills, shots: score.stats.shots, hits: score.stats.hits,
        pos: [player.pos.x, player.pos.y, player.pos.z],
      };
    },
  };
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
