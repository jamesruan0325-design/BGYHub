// Unit tests for the weapons: that every gun of weaponOrder is complete wherever a weapon reaches (config,
// view-model, icon, sounds, muzzle light, names, keys), the crate schedule, and the rules of the guns that
// pierce and fire shells, as pure helpers (src/mathutil.js). The stats of the first three guns and the hand
// grenade are pinned: the later guns were added without touching them.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../src/config.js';
import { stringTables } from '../src/i18n.js';
import {
  adsLookScale, explosionFalloff, pierceDamageMul, shellAimPitch, shellArmed, shellPoolSize, shellRise, shellSelfDamage, weaponAmmoShare,
} from '../src/mathutil.js';
import { ACTION_CODES, AIM_CHEST } from '../src/input.js';
import { ICON } from '../src/hud.js';
import { MUZZLE_LIGHTS } from '../src/effects.js';
import { RELOAD_CUES, SOUNDS } from '../src/audio.js';
import { VIEW_BUILDERS, VIEW_TUNE } from '../src/weapons.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const W = CONFIG.weapons;
const ORDER = CONFIG.weaponOrder;
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// ---- the arsenal -------------------------------------------------------------------------------

test('weapons: six guns in the order of their keys, the rifle on key 4', () => {
  assert.deepEqual(ORDER, ['pistol', 'shotgun', 'smg', 'rifle', 'sniper', 'launcher']);
  assert.deepEqual(Object.keys(W).sort(), [...ORDER].sort(), 'a config entry for every gun of weaponOrder, and no other');
  ORDER.forEach((id, i) => {
    assert.equal(W[id].id, id);
    assert.equal(W[id].slot, i, `${id}: slot is its place in weaponOrder`);
  });
});

test('weapons: every gun has every field the first three have, of the same kind', () => {
  const fields = Object.keys(W.pistol);
  for (const id of ORDER) {
    for (const f of fields) {
      assert.ok(f in W[id], `${id} has ${f}`);
      assert.equal(typeof W[id][f], typeof W.pistol[f], `${id}.${f}`);
    }
    for (const f of ['damage', 'rpm', 'magSize', 'reloadTime', 'range', 'adsFov']) assert.ok(W[id][f] > 0, `${id}.${f} > 0`);
    assert.ok(W[id].reserveStart <= W[id].reserveMax, `${id}: the reserve starts within its cap`);
    assert.ok(W[id].falloffStart <= W[id].falloffEnd, `${id}: falloff runs forwards`);
  }
});

test('weapons: the pistol, shotgun, rifle and hand grenade keep their numbers', () => {
  const pinned = {
    pistol: {
      auto: false, damage: 40, pellets: 1, rpm: 400, magSize: 12, reserveStart: Infinity, reserveMax: Infinity, reloadTime: 1.2,
      spread: 0.004, spreadMove: 0.012, spreadBloom: 0.006, spreadMax: 0.03, spreadRecover: 0.09, recoilPitch: 0.016, recoilYaw: 0.006,
      range: 120, falloffStart: 28, falloffEnd: 65, falloffMin: 0.5, headshotMul: 3, adsFov: 58, adsSpreadMul: 0.35,
    },
    shotgun: {
      auto: false, damage: 17, pellets: 9, rpm: 72, magSize: 6, reserveStart: 30, reserveMax: 60, reloadTime: 2.2,
      spread: 0.05, spreadMove: 0.01, spreadBloom: 0.0, spreadMax: 0.06, spreadRecover: 0.2, recoilPitch: 0.06, recoilYaw: 0.015,
      range: 45, falloffStart: 8, falloffEnd: 24, falloffMin: 0.25, headshotMul: 1.6, adsFov: 64, adsSpreadMul: 0.75,
    },
    rifle: {
      auto: true, damage: 30, pellets: 1, rpm: 620, magSize: 30, reserveStart: 120, reserveMax: 300, reloadTime: 1.9,
      spread: 0.006, spreadMove: 0.018, spreadBloom: 0.0035, spreadMax: 0.045, spreadRecover: 0.07, recoilPitch: 0.011, recoilYaw: 0.007,
      range: 140, falloffStart: 40, falloffEnd: 90, falloffMin: 0.6, headshotMul: 2.5, adsFov: 50, adsSpreadMul: 0.3,
    },
  };
  for (const [id, stats] of Object.entries(pinned)) {
    for (const [k, v] of Object.entries(stats)) assert.equal(W[id][k], v, `${id}.${k}`);
    assert.equal(W[id].pierce, undefined, `${id} does not pierce`);
    assert.equal(W[id].shell, undefined, `${id} fires bullets`);
    assert.equal(W[id].ammoShareMul, undefined, `${id} takes ammunition by the common rule`);
    assert.equal(W[id].crateWithSupplies, undefined, `${id}: its crate takes the place of the supply crate, as it always did`);
  }
  assert.deepEqual(CONFIG.grenade, {
    start: 2, max: 5, fuse: 2.1, radius: 7, damage: 320, throwSpeed: 17, throwUp: 4.5, cooldown: 0.9,
    bounce: 0.35, selfDamageMul: 0.3, colliderRadius: 0.12,
  });
  assert.equal(CONFIG.switchTime, 0.35);
});

test('weapons: every gun has a view-model, a pose, an icon, a shot sound, reload cues, a muzzle light and a name in both languages', () => {
  const { zh, en } = stringTables();
  for (const id of ORDER) {
    assert.equal(typeof VIEW_BUILDERS[id], 'function', `${id}: view-model`);
    const t = VIEW_TUNE[id];
    assert.ok(t && t.hip.length === 6 && t.sprint.length === 6 && t.kick && t.kick.omega > 0, `${id}: VIEW_TUNE`);
    assert.match(ICON[id] || '', /^<svg class="icon gun"/, `${id}: HUD icon`);
    assert.ok(SOUNDS[id] && typeof SOUNDS[id].build === 'function', `${id}: shot sound`);
    const cues = RELOAD_CUES[id];
    assert.ok(cues && cues.at.length === cues.cue.length && cues.at.length > 0, `${id}: reload cues`);
    for (const c of cues.cue) assert.ok(SOUNDS[c], `${id}: reload cue ${c} is a sound`);
    for (let i = 1; i < cues.at.length; i++) assert.ok(cues.at[i] > cues.at[i - 1] && cues.at[i] < 1, `${id}: cues in order, inside the reload`);
    const light = MUZZLE_LIGHTS[id];
    assert.ok(light && light.intensity > 0 && light.distance > 0 && light.life > 0, `${id}: muzzle light`);
    for (const [lang, table] of [['zh', zh], ['en', en]]) {
      assert.ok(typeof table[`common.weapon.${id}`] === 'string' && table[`common.weapon.${id}`].length > 0, `${id}: name (${lang})`);
    }
  }
  assert.equal(zh['common.weapon.smg'], '冲锋枪');
  assert.equal(zh['common.weapon.sniper'], '狙击枪');
  assert.equal(zh['common.weapon.launcher'], '榴弹发射器');
  assert.equal(en['common.weapon.smg'], 'SMG');
  assert.equal(en['common.weapon.sniper'], 'Sniper Rifle');
  assert.equal(en['common.weapon.launcher'], 'Grenade Launcher');
});

test('weapons: each view-model is complete for the way its action works', () => {
  for (const id of ORDER) {
    const m = VIEW_BUILDERS[id]();
    assert.equal(m.id, id);
    assert.ok(m.leftHand && m.rightHand, `${id}: both hands`);
    assert.ok(m.sightV > 0 && m.muzzle.z < 0, `${id}: sights above the bore, muzzle ahead of the grip`);
    assert.ok(['slide', 'pump', 'drum', 'bolt', 'auto'].includes(m.action), `${id}: action ${m.action}`);
    if (m.action === 'pump') {
      assert.ok(m.nodes.pump && m.nodes.bolt && m.nodes.shell && m.pumpTravel > 0 && m.port.length === 4 && m.shellPush > 0, `${id}: pump parts`);
    } else if (m.action === 'drum') {
      assert.ok(m.nodes.drum && m.nodes.shell && m.port.length === 4 && m.portTurn.length === 3 && m.shellPush > 0, `${id}: drum parts`);
      const chambers = (2 * Math.PI) / m.drumStep;
      assert.ok(Math.abs(chambers - Math.round(chambers)) < 1e-9, `${id}: the drum turns a whole number of chambers in a turn`);
      assert.equal(Math.round(chambers), CONFIG.weapons[id].magSize, `${id}: a chamber for every round of the magazine`);
    } else if (m.action === 'slide') {
      assert.ok(m.nodes.slide && m.nodes.mag && m.magAxis, `${id}: slide parts`);
    } else {
      assert.ok(m.nodes.bolt && m.nodes.mag && m.magAxis && m.magReach.length === 4, `${id}: magazine parts`);
      if (m.action === 'bolt') assert.ok(m.boltTravel > 0, `${id}: bolt travel`);
    }
  }
  assert.equal(VIEW_BUILDERS.smg().action, 'auto');
  assert.equal(VIEW_BUILDERS.sniper().action, 'bolt');
  assert.equal(VIEW_BUILDERS.launcher().action, 'drum');
  assert.ok(VIEW_TUNE.sniper.scope > 0 && VIEW_TUNE.sniper.scope < 1, 'the sniper rifle is aimed through its scope');
});

test('weapons: keys 1 to n and numpad 1 to n select the n guns; the controls card says so', () => {
  const input = source('src/input.js');
  ORDER.forEach((id, i) => {
    const k = i + 1;
    assert.match(input, new RegExp(`case 'Digit${k}': case 'Numpad${k}': raw\\.switchTo = ${i}; break;`), `key ${k} → slot ${i} (${id})`);
    // A key that is not an action key never reaches that switch (the keydown handler drops it first).
    assert.ok(ACTION_CODES.includes(`Digit${k}`), `Digit${k} is an action key`);
    assert.ok(ACTION_CODES.includes(`Numpad${k}`), `Numpad${k} is an action key`);
  });
  assert.ok(!ACTION_CODES.includes(`Digit${ORDER.length + 1}`) && !ACTION_CODES.includes(`Numpad${ORDER.length + 1}`), 'no key for a slot that does not exist');
  assert.doesNotMatch(input, new RegExp(`'Digit${ORDER.length + 1}'`), 'no key for a slot that does not exist');
  assert.match(source('src/hud.js'), new RegExp(`\\['hud\\.action\\.weapons', \\['1-${ORDER.length}', 'Q', 'hud\\.key\\.wheel'\\]\\]`));
});

// ---- crates ------------------------------------------------------------------------------------

test('weapons: the crate schedule brings each later gun once, in slot order', () => {
  const table = CONFIG.waves.weaponCrateAfterWave;
  assert.deepEqual(table, { 1: 'shotgun', 2: 'smg', 3: 'rifle', 4: 'sniper', 6: 'launcher' });
  const waves = Object.keys(table).map(Number).sort((a, b) => a - b);
  const ids = waves.map((w) => table[w]);
  assert.deepEqual(ids, ORDER.slice(1), 'every gun but the pistol comes in a crate, in the order of the slots');
  assert.equal(new Set(ids).size, ids.length);
  // Supply crates come after the other waves: the boss wave (5) among them. The later guns' crates come after
  // waves that brought a supply crate with three guns, and hold those supplies as well (src/pickups.js
  // collectCrate), so the supplies a run gets before the first boss are what they were.
  assert.ok(!(5 in table) && !(CONFIG.waves.bossEvery in table));
  for (const id of ['smg', 'sniper', 'launcher']) assert.equal(W[id].crateWithSupplies, true, `${id}: its crate holds the supplies`);
  assert.match(source('src/pickups.js'), /if \(def && def\.crateWithSupplies && !isUnlocked\(weaponId\)\) \{\s*\/\/[^\n]*\n[^\n]*\n\s*const given = giveSupplies\(\);\s*weapons\.unlock\(weaponId\);/);
});

// ---- piercing ----------------------------------------------------------------------------------

test('weapons: the sniper round passes through three zombies, each taking 70 % of what the one before took', () => {
  const s = W.sniper;
  assert.equal(s.pierce, 3);
  assert.equal(s.pierceFalloff, 0.7);
  assert.equal(pierceDamageMul(s, 0), 1);
  assert.ok(near(pierceDamageMul(s, 1), 0.7));
  assert.ok(near(pierceDamageMul(s, 2), 0.49));
  assert.equal(pierceDamageMul(s, 3), 0, 'the fourth is never reached');
  assert.equal(pierceDamageMul(s, -1), 0);
  for (const id of ORDER) {
    if (W[id].pierce) continue;
    assert.equal(pierceDamageMul(W[id], 0), 1, `${id}: the first zombie takes it all`);
    assert.equal(pierceDamageMul(W[id], 1), 0, `${id}: stops in the first`);
  }
  // Out-hits every other gun on a brute or the boss shot for shot, by the head or by the body.
  for (const id of ['pistol', 'shotgun', 'smg', 'rifle']) {
    const w = W[id];
    assert.ok(s.damage * s.headshotMul > w.damage * w.pellets * w.headshotMul, `head: sniper over ${id}`);
    assert.ok(s.damage > w.damage * w.pellets, `body: sniper over ${id}`);
  }
  assert.ok(s.damage > W.launcher.damage * explosionFalloff(CONFIG.zombies.brute.radius, W.launcher.shell.radius), 'body: sniper over a shell on a brute');
  assert.ok(s.adsSpreadMul * s.spread * 60 < CONFIG.zombies.walker.headRadius / 4, 'aimed, the cone at 60 m is a fraction of a head');
  assert.ok(s.spread * 20 > CONFIG.zombies.walker.radius, 'from the hip the cone at 20 m is wider than a body');
});

// ---- the launcher ------------------------------------------------------------------------------

test('weapons: a launcher shell arms 3 m out; nearer it only bounces and fuses', () => {
  const sh = W.launcher.shell;
  assert.equal(sh.armDistance, 3);
  assert.equal(shellArmed(sh, 0), false);
  assert.equal(shellArmed(sh, 2.99), false);
  assert.equal(shellArmed(sh, 3), true);
  assert.equal(shellArmed(sh, 30), true);
  assert.ok(sh.fuse > 0.5 && sh.fuse < 3, 'a short fuse, long enough to step back from');
  assert.ok(sh.glance >= 0 && sh.glance < sh.bounce, 'off a zombie it drops more than it bounces');
});

test('weapons: a shell cannot kill its shooter from full health, by the hand grenade\'s rule', () => {
  const L = W.launcher;
  assert.equal(L.shell.selfDamageMul, CONFIG.grenade.selfDamageMul);
  const peak = shellSelfDamage(L);
  assert.ok(near(peak, L.damage * CONFIG.grenade.selfDamageMul));
  assert.ok(peak * explosionFalloff(0, L.shell.radius) < CONFIG.player.maxHealth, `peak ${peak} is under a full health bar`);
  assert.ok(peak < CONFIG.player.maxHealth / 1.4, 'with room to spare');
  // The shooter's share is fixed at the peak: double damage raises what the blast does to zombies only.
  assert.match(source('src/weapons.js'), /playerDamage: shellSelfDamage\(def\)/);
  assert.match(source('src/weapons.js'), /g\.damage = def\.damage \* damageMul;/);
});

test('weapons: the launcher\'s safe distance keeps a blast on any zombie away from the shooter', () => {
  const sh = W.launcher.shell;
  const widest = Math.max(...Object.values(CONFIG.zombies).map((z) => z.radius));
  // A shell bursts at a zombie's surface: the nearest a zombie at the safe distance brings it is safeDistance - radius.
  assert.ok(sh.safeDistance - widest >= sh.radius, `${sh.safeDistance} - ${widest} >= blast radius ${sh.radius}`);
  assert.ok(sh.safeDistance > sh.armDistance, 'beyond the safe distance every shell is armed');
});

test('weapons: a pickup gives the launcher its share and every other gun what it always had', () => {
  const frac = CONFIG.pickups.ammoFraction;
  for (const id of ['shotgun', 'rifle', 'smg', 'sniper']) {
    const w = W[id];
    const old = Math.max(1, Math.round(frac * w.reserveMax));
    if (id === 'shotgun' || id === 'rifle') assert.equal(weaponAmmoShare(w, frac), old, `${id}: unchanged`);
    assert.equal(weaponAmmoShare(w, 1), Math.max(1, Math.round((w.ammoShareMul > 0 ? Math.min(1, w.ammoShareMul) : 1) * w.reserveMax)), `${id}: a crate`);
  }
  assert.equal(weaponAmmoShare({ reserveMax: 300 }, 0.35), 105);
  assert.equal(weaponAmmoShare({ reserveMax: 2 }, 0.1), 1, 'at least one round');
  const L = W.launcher;
  const pickup = weaponAmmoShare(L, frac);
  assert.ok(pickup >= 1 && pickup <= L.magSize, `an ammo pickup gives the launcher ${pickup} shells, at most a magazine`);
  assert.ok(weaponAmmoShare(L, 1) <= L.reserveMax);
});

test('weapons: the shell pool outlasts the rate of fire', () => {
  const L = W.launcher;
  const size = shellPoolSize(L);
  const inAir = (L.shell.life + L.shell.fuse) * L.rpm / 60;   // at most this many fired before the first is gone
  assert.ok(size > inAir, `${size} > ${inAir}`);
  assert.ok(size <= 16, 'and stays small');
});

test('weapons: a shell aimed by shellAimPitch comes down where it was aimed', () => {
  const sh = W.launcher.shell;
  for (const [dist, dy] of [[8, 0], [15, -0.6], [25, -0.8], [30, 0.5]]) {
    const p = shellAimPitch(sh, dist, dy);
    assert.ok(Number.isFinite(p), `${dist} m`);
    const vx = sh.speed * Math.cos(p);
    const t = dist / vx;
    const y = (sh.speed * Math.sin(p) + sh.lift) * t - 0.5 * sh.gravity * t * t;
    assert.ok(Math.abs(y - dy) < 0.01, `${dist} m: ${y.toFixed(3)} vs ${dy}`);
  }
  // Aimed straight at a head the arc stays within a head's height of the line to ~8 m and drops below the body by 25 m.
  assert.ok(Math.abs(shellRise(sh, 8)) < 0.25);
  assert.ok(shellRise(sh, 25) < -1.6);
});

test('weapons: launcher ammunition is scarce: a shell fired into a packed crowd does not pay for itself in pickups', () => {
  const L = W.launcher;
  const P = CONFIG.pickups;
  const weights = Object.values(P.dropTable).reduce((a, b) => a + b, 0);
  const perKill = P.dropChance * (P.dropTable.ammo / weights) * weaponAmmoShare(L, P.ammoFraction);   // shells a kill brings, on average
  // The balance checker's crowd: 16 packed walkers at 18 m fell to 3 shells.
  const crowdKillsPerShell = 16 / 3;
  assert.ok(perKill * crowdKillsPerShell < 1, `${(perKill * crowdKillsPerShell).toFixed(2)} shells back per shell`);
  assert.ok(weaponAmmoShare(L, 1) < L.reserveMax, 'a supply crate does not fill its reserve either');
  assert.ok(weaponAmmoShare(L, 1) >= L.magSize, 'but it gives at least a magazine');
});

test('weapons: touch auto-fire reaches no farther with the launcher than a shell along the crosshair still meets a chest', () => {
  const L = W.launcher;
  const chest = AIM_CHEST * Math.min(...Object.values(CONFIG.zombies).map((z) => z.height));   // the shortest zombie's
  assert.ok(shellRise(L.shell, L.range) > -chest, `at ${L.range} m it has dropped ${(-shellRise(L.shell, L.range)).toFixed(2)} m of ${chest.toFixed(2)}`);
  assert.ok(shellRise(L.shell, L.range + 1) < -chest, 'a metre farther it would come down short: the reach is not needlessly short');
  assert.ok(L.range > L.shell.safeDistance, 'there is a band between the safe distance and the reach');
  assert.equal(L.falloffStart, L.range);
  assert.equal(L.falloffEnd, L.range);
});

test('weapons: aimed, the sniper rifle turns the view less by its zoom; every other gun as it always did', () => {
  const fov = CONFIG.player.fov;
  const S = W.sniper;
  const zoom = Math.tan(S.adsFov * Math.PI / 360) / Math.tan(fov * Math.PI / 360);
  assert.ok(Math.abs(adsLookScale(S, fov, 1) - zoom) < 1e-12 && zoom < 0.3, `aimed: ${zoom.toFixed(3)}`);
  assert.equal(adsLookScale(S, fov, 0), 1, 'at the hip');
  assert.ok(Math.abs(adsLookScale(S, fov, 0.5) - (1 + zoom) / 2) < 1e-12, 'half way into the aim');
  for (const id of ORDER) if (id !== 'sniper') assert.equal(adsLookScale(W[id], fov, 1), 1, `${id}`);
});
