// Every tuning number of the game lives here. Units: metres, seconds, radians, hit points.
// Systems read CONFIG at run time; nothing here is mutated.

export const CONFIG = {
  /** Square arena centred on the origin; the perimeter wall's inner faces sit at ±half. */
  arena: { half: 45, wallHeight: 4.5, navCell: 1, navAgentRadius: 0.5 },

  player: {
    radius: 0.4,
    eyeHeight: 1.66,
    walkSpeed: 5.2,
    sprintSpeed: 7.9,
    adsSpeedMul: 0.6,
    accel: 55,            // ground acceleration toward the wished velocity
    friction: 12,
    airControl: 0.35,
    jumpSpeed: 5.6,
    gravity: 17,
    maxHealth: 100,
    regenDelay: 6,        // seconds without damage before regeneration starts
    regenRate: 5,         // hp per second
    regenCap: 60,         // regeneration never lifts health above this; medkits do
    stamina: 100,
    staminaDrain: 20,     // per second while sprinting
    staminaRegen: 18,
    staminaRegenDelay: 0.8,
    hurtInvuln: 0.18,     // seconds of grace after a melee hit
    contactSlow: 0.55,    // speed multiplier while touching a zombie
    fov: 75,
    sprintFovAdd: 6,
  },

  /**
   * Order of `slot` is the 1-6 key order (weaponOrder). `reserve: Infinity` means endless spare ammo.
   * `name` is not what the player reads: the name shown is the string `common.weapon.<id>` in
   * the language in use (src/lang/common.js), whose Chinese entry is kept equal to it.
   * Fields only some guns have:
   *   pierce, pierceFalloff   the round passes through up to `pierce` zombies in a line; each one
   *                           after the first takes `pierceFalloff` of what the one before it took
   *   ammoShareMul            scales the share of the reserve an ammo pickup or a supply crate gives
   *                           this gun (default 1, see weaponAmmoShare in mathutil.js)
   *   adsLookZoom             aimed, a mouse move or a finger's drag turns the view less by as much as
   *                           the sights zoom, so the picture through a strong scope moves as far as it
   *                           does at the hip (see adsLookScale in mathutil.js)
   *   hipAutoFireReach        metres: touch auto-fire shoots this gun from the hip only at a zombie this
   *                           near; through its raised scope it reaches as far as with any other gun
   *   crateWithSupplies       its weapon crate also holds what the wave's supply crate would have: the
   *                           later guns' crates come after waves that always brought supplies (each
   *                           gun's reserve filled, the launcher's only by a drum's worth; a grenade; a
   *                           heal), and finding a gun must not cost them
   *   shell                   the gun fires an explosive shell instead of a bullet (see below)
   */
  weapons: {
    pistol: {
      id: 'pistol', name: '手枪', slot: 0, auto: false,
      damage: 40, pellets: 1, rpm: 400, magSize: 12,
      reserveStart: Infinity, reserveMax: Infinity, reloadTime: 1.2,
      spread: 0.004, spreadMove: 0.012, spreadBloom: 0.006, spreadMax: 0.03, spreadRecover: 0.09,
      recoilPitch: 0.016, recoilYaw: 0.006,
      range: 120, falloffStart: 28, falloffEnd: 65, falloffMin: 0.5,
      headshotMul: 3, adsFov: 58, adsSpreadMul: 0.35,
    },
    shotgun: {
      id: 'shotgun', name: '霰弹枪', slot: 1, auto: false,
      damage: 17, pellets: 9, rpm: 72, magSize: 6,
      reserveStart: 30, reserveMax: 60, reloadTime: 2.2,
      spread: 0.05, spreadMove: 0.01, spreadBloom: 0.0, spreadMax: 0.06, spreadRecover: 0.2,
      recoilPitch: 0.06, recoilYaw: 0.015,
      range: 45, falloffStart: 8, falloffEnd: 24, falloffMin: 0.25,
      headshotMul: 1.6, adsFov: 64, adsSpreadMul: 0.75,
    },
    rifle: {
      id: 'rifle', name: '突击步枪', slot: 3, auto: true,
      damage: 30, pellets: 1, rpm: 620, magSize: 30,
      reserveStart: 120, reserveMax: 300, reloadTime: 1.9,
      spread: 0.006, spreadMove: 0.018, spreadBloom: 0.0035, spreadMax: 0.045, spreadRecover: 0.07,
      recoilPitch: 0.011, recoilYaw: 0.007,
      range: 140, falloffStart: 40, falloffEnd: 90, falloffMin: 0.6,
      headshotMul: 2.5, adsFov: 50, adsSpreadMul: 0.3,
    },
    // Close-range bullet hose: more rounds a second than the rifle and a bigger magazine, but a
    // round that loses over half its punch by 30 m and a wider cone from the hip. Shot into the
    // body at 8 m it kills walkers and runners of waves 1-11 sooner than the rifle: a runner takes
    // the rifle 3 rounds (0.19 s) and the SMG 4, which at 1000 rpm is 0.18 s; 24 is the least
    // damage that also keeps it ahead on walkers of every one of those waves. Aimed at the head the
    // rifle's 2.5 multiplier still kills sooner up close; at 30 m the rifle wins either way.
    smg: {
      id: 'smg', name: '冲锋枪', slot: 2, auto: true,
      damage: 24, pellets: 1, rpm: 1000, magSize: 35,
      reserveStart: 140, reserveMax: 280, reloadTime: 1.6,
      spread: 0.009, spreadMove: 0.012, spreadBloom: 0.0025, spreadMax: 0.05, spreadRecover: 0.1,
      recoilPitch: 0.0065, recoilYaw: 0.005,
      range: 90, falloffStart: 10, falloffEnd: 30, falloffMin: 0.45,
      headshotMul: 2, adsFov: 62, adsSpreadMul: 0.5,
      crateWithSupplies: true,
    },
    // Bolt action: one heavy round that passes through a line of zombies, a strong zoom and a
    // pin-point cone while aiming, a wide one from the hip. Even a body shot (200) out-hits a
    // launcher shell bursting on a brute (193) or the boss (179), and a head shot (500) every gun.
    sniper: {
      id: 'sniper', name: '狙击枪', slot: 4, auto: false,
      damage: 200, pellets: 1, rpm: 48, magSize: 5,
      reserveStart: 20, reserveMax: 40, reloadTime: 2.6,
      spread: 0.03, spreadMove: 0.03, spreadBloom: 0, spreadMax: 0.07, spreadRecover: 0.2,
      recoilPitch: 0.05, recoilYaw: 0.01,
      range: 220, falloffStart: 90, falloffEnd: 180, falloffMin: 0.8,
      headshotMul: 2.5, adsFov: 24, adsSpreadMul: 0.02, adsLookZoom: true,
      pierce: 3, pierceFalloff: 0.7,
      // From the hip its cone is wide, and wider still on the move: touch auto-fire spent rounds out to
      // 60 m. Measured on the touch build (a walker held ahead, the view on its chest, 150 shots a
      // distance), a hip shot fired while walking hit it 0.59 of the time at 12 m, 0.50 at 14 m and
      // 0.33 at 16 m; standing still 0.89 at 15 m and 0.52 at 30 m. On a phone the thumb is on the
      // stick for most of a fight, so the reach is where a walking hip shot still lands half the time.
      // Farther off the scope button raises the scope, and the trigger is the thumb's.
      hipAutoFireReach: 14,
      crateWithSupplies: true,
    },
    // Revolving launcher: its drum has a chamber for each round of the magazine. `damage` is the
    // blast's peak on zombies; there is no bullet falloff. `range` is how far a shell fired straight
    // along the crosshair at a zombie's chest still meets its body: the arc drops 1.04 m by 18 m and
    // 1.21 m by 19 m, and a runner's chest, where the touch aim help sets the crosshair, is 1.19 m up.
    // Touch auto-fire fires along the crosshair and so reaches no further (aimed farther, the shell
    // came down about 18 m out whatever the target's distance); the test bot aims along the arc.
    // Scarce: an ammo pickup gives it one shell, as a grenade pickup gives one grenade, and a supply
    // crate a drum's worth, 4 (ammoShareMul of the usual shares, see weaponAmmoShare). With the usual
    // shares, a full drum a pickup and the whole reserve a crate, a shell fired into a packed crowd
    // (5.3 kills) brought 1.5 shells back in ammo pickups (one from 7 % of kills), so it never ran dry;
    // now 0.37. The shell:
    //   speed, gravity, lift   muzzle speed along the aim, its own gravity, and m/s added upwards
    //                          (the sights are set so the arc crosses the line of aim a few metres out)
    //   armDistance            it goes off on contact only this far from where it left the gun;
    //                          nearer, it bounces off what it hit and goes off after `fuse`; off a
    //                          zombie it keeps `glance` of its speed and drops at the zombie's feet
    //   life                   an armed shell that met nothing goes off after this long
    //   radius, selfDamageMul  blast radius; the shooter takes damage × selfDamageMul at most,
    //                          the hand grenade's rule (never a full health bar)
    //   safeDistance           nearer than this a blast on a zombie reaches the shooter: touch
    //                          auto-fire and the test bot do not fire the launcher at such a zombie
    //   bounce, colliderRadius as the hand grenade's
    launcher: {
      id: 'launcher', name: '榴弹发射器', slot: 5, auto: false,
      damage: 220, pellets: 1, rpm: 60, magSize: 4,
      reserveStart: 6, reserveMax: 12, reloadTime: 3,
      spread: 0.004, spreadMove: 0.01, spreadBloom: 0, spreadMax: 0.02, spreadRecover: 0.2,
      recoilPitch: 0.055, recoilYaw: 0.012,
      range: 18, falloffStart: 18, falloffEnd: 18, falloffMin: 1,
      headshotMul: 1, adsFov: 62, adsSpreadMul: 0.5,
      ammoShareMul: 0.3,
      crateWithSupplies: true,
      shell: {
        speed: 30, gravity: 9.8, lift: 1.2, armDistance: 3, fuse: 1.2, life: 5, glance: 0.05,
        radius: 5, selfDamageMul: 0.3, safeDistance: 7, bounce: 0.3, colliderRadius: 0.05,
      },
    },
  },
  weaponOrder: ['pistol', 'shotgun', 'smg', 'rifle', 'sniper', 'launcher'],
  switchTime: 0.35,   // keep above the muzzle light's re-flash interval (MUZZLE_REFLASH in effects.js)

  grenade: {
    start: 2, max: 5, fuse: 2.1, radius: 7, damage: 320,
    throwSpeed: 17, throwUp: 4.5, cooldown: 0.9,
    bounce: 0.35, selfDamageMul: 0.3, colliderRadius: 0.12,
  },

  /**
   * Zombie archetypes. `scale` multiplies the base humanoid (1.8 m tall at scale 1).
   * `radius`/`height` are the collision cylinder; the head is a sphere of `headRadius`
   * centred at `height - headRadius` (before any lean). As with the weapons, the name shown is
   * the string `common.zombie.<id>`, not `name`.
   */
  zombies: {
    walker: {
      id: 'walker', name: '行尸', health: 100, speed: 1.55, speedJitter: 0.25,
      damage: 12, attackRange: 1.35, attackWindup: 0.42, attackCooldown: 1.15,
      radius: 0.38, height: 1.8, headRadius: 0.2, scale: 1, score: 100, staggerChance: 0.5,
    },
    // Even the slowest runner gains on a player who walks (walkSpeed), and even the fastest one
    // at waves.speedMulMax stays under sprintSpeed: runners have to be shot, or outrun for as long
    // as the stamina lasts, never simply backed away from.
    runner: {
      id: 'runner', name: '疾行者', health: 60, speed: 5.9, speedJitter: 0.3,
      damage: 8, attackRange: 1.3, attackWindup: 0.26, attackCooldown: 0.8,
      radius: 0.34, height: 1.7, headRadius: 0.19, scale: 0.94, score: 150, staggerChance: 0.8,
    },
    spitter: {
      id: 'spitter', name: '喷吐者', health: 85, speed: 1.9, speedJitter: 0.2,
      damage: 10, attackRange: 1.3, attackWindup: 0.45, attackCooldown: 1.3,
      radius: 0.38, height: 1.8, headRadius: 0.22, scale: 1, score: 200, staggerChance: 0.6,
      spit: { minRange: 5, maxRange: 22, windup: 0.7, cooldown: 4.4, speed: 15, damage: 9, splashRadius: 1.6 },
    },
    exploder: {
      id: 'exploder', name: '爆裂者', health: 70, speed: 3.3, speedJitter: 0.3,
      damage: 0, attackRange: 1.9, attackWindup: 0.55, attackCooldown: 9,
      radius: 0.45, height: 1.7, headRadius: 0.2, scale: 1.02, score: 175, staggerChance: 0.3,
      // Detonates after the wind-up when it reaches the player, or at once when killed.
      explode: { radius: 4.6, playerDamage: 38, zombieDamage: 140 },
    },
    brute: {
      id: 'brute', name: '屠夫', health: 650, speed: 2.0, speedJitter: 0.15,
      damage: 30, attackRange: 2.1, attackWindup: 0.6, attackCooldown: 1.6,
      radius: 0.72, height: 2.6, headRadius: 0.27, scale: 1.45, score: 500, staggerChance: 0.06,
      knockback: 7,
    },
    boss: {
      id: 'boss', name: '尸王', health: 3800, speed: 2.5, speedJitter: 0,
      damage: 38, attackRange: 3.0, attackWindup: 0.7, attackCooldown: 1.7,
      radius: 1.1, height: 3.9, headRadius: 0.4, scale: 2.15, score: 3000, staggerChance: 0,
      knockback: 10, boss: true,
      // The run covers maxRange (speed × duration) and is far faster than a player walking
      // backwards, so backing straight off from a close charge does not get out of its way. Nor
      // does a step aside that ends before the boss arrives: it turns with the player all through
      // the telegraph and still steers a little in the run. A player who keeps moving sideways
      // until it has passed is missed.
      charge: { minRange: 8, maxRange: 22, telegraph: 0.9, speed: 13.5, duration: 1.7, damage: 34, cooldown: 7 },
      slam: { range: 5, telegraph: 0.75, radius: 6.5, damage: 26, cooldown: 6 },   // jump to dodge
      summon: { atHealthFractions: [0.66, 0.33], type: 'runner', count: 3 },
    },
  },
  zombie: {
    riseTime: 1.3,          // climbing out of the ground: cannot move or attack yet
    corpseTime: 5,          // seconds a body stays before sinking away
    staggerTime: 0.32,
    separation: 1.0,        // multiplier on (rA + rB) for crowd spacing
    groanInterval: [4, 11],
    headshotGibChance: 0.35,
  },

  /** Wave director. `n` is the 1-based wave number. */
  waves: {
    firstDelay: 3.5,
    intermission: 9,
    countBase: 8, countLinear: 4, countQuad: 0.4, countMax: 160,
    // How many are alive at once swamps a player sooner than a wave's total does, so this grows
    // slowly. It also does not exceed quality.*.maxZombies up to wave 7 on low and wave 13 on
    // medium: that far every preset plays the same game.
    concurrentBase: 10, concurrentPerWave: 2,
    spawnIntervalBase: 1.25, spawnIntervalDecay: 0.9, spawnIntervalMin: 0.22,
    spawnBurst: 3,                       // zombies released per spawn tick grows up to this
    hpPerWave: 0.05, speedPerWave: 0.015, speedMulMax: 1.25, damagePerWave: 0.04,
    // A boss wave is the boss with company, not a full wave with a boss on top: the count
    // formula is cut by bossCountMul and the number alive at once by bossConcurrentMul, and the
    // boss comes out once bossAtSpawnFraction of the others have. The boss grows by
    // bossHealthPerTier per appearance, so each fight with it lasts longer, and the others press
    // for all that time: a full crowd around the second boss leaves no way through.
    bossEvery: 5, bossCountMul: 0.55, bossConcurrentMul: 0.67, bossAtSpawnFraction: 0.75, bossHealthPerTier: 0.6,
    // The first boss is the first fight with charges and slams, and with a full company it was the
    // wall of the game (the test bot died in wave 5 in over half of the runs that got there). The
    // boss's own blows do the killing; the zombies around it draw fire off it and keep the fight
    // going, and its summons rise right next to it. So the boss brings less company the first time:
    // company(tier) = min(1, bossCompanyBase + bossCompanyPerTier * (tier - 1)) scales its wave's
    // count (on top of bossCountMul), how many live at once (on top of bossConcurrentMul) and how
    // many each of its summons raises, alike. From the second boss on the company is full again.
    // On wave 5 that is 10 instead of 17 (boss included; still one of every type unlocked by then),
    // 8 at once instead of 13, and 2 runners a summon instead of 3: 14 zombies in all, not 23.
    bossCompanyBase: 0.6, bossCompanyPerTier: 0.4,
    // weight(n) = min(max, base + perWave * (n - from)) for n >= from, else 0
    mix: {
      walker:   { from: 1, base: 10,  perWave: 0,    max: 10 },
      runner:   { from: 3, base: 1,   perWave: 0.6,  max: 7 },
      spitter:  { from: 4, base: 1.5, perWave: 0.2,  max: 3 },
      brute:    { from: 5, base: 0.6, perWave: 0.2,  max: 2.5 },
      exploder: { from: 6, base: 1,   perWave: 0.3,  max: 3.5 },
    },
    bruteMaxPerWave: (n) => Math.max(1, Math.floor(n / 2)),
    spawnMinDist: 16, spawnMaxDist: 40,
    // Weapon crate delivered when wave N has been cleared (a supply crate after the other waves).
    // The slots fill left to right in the order the guns are found.
    weaponCrateAfterWave: { 1: 'shotgun', 2: 'smg', 3: 'rifle', 4: 'sniper', 6: 'launcher' },
  },

  pickups: {
    dropChance: 0.14,
    dropTable: { ammo: 50, health: 22, grenade: 14, double: 7, infinite: 7 },
    maxOnGround: 8,
    lifetime: 30,
    collectRadius: 1.5,
    magnetRadius: 3.2,
    healthAmount: 35,
    ammoFraction: 0.35,       // of each unlocked weapon's reserveMax
    doubleDuration: 15,
    infiniteDuration: 12,
    crateCollectRadius: 2.2,
  },

  // playerDamageMul: three drums stand close enough to go off as one chain, and a full-health
  // player in the middle of it has to walk away from that.
  barrels: { health: 30, radius: 6, damage: 280, playerDamageMul: 0.16, chainDelay: 0.18, respawnEveryWaves: 3 },

  score: {
    headshotMul: 1.5,
    comboWindow: 4,
    comboStep: 0.1,
    comboMaxSteps: 20,        // multiplier tops out at 1 + 20 * 0.1 = 3x
    waveClearBonus: 200,      // times the wave number
    flawlessBonus: 300,       // wave cleared without taking damage
  },

  quality: {
    low:    { name: 'low',    pixelRatio: 1,   shadows: false, shadowMap: 0,    maxZombies: 24, particles: 0.45, antialias: false },
    medium: { name: 'medium', pixelRatio: 1.5, shadows: true,  shadowMap: 1024, maxZombies: 36, particles: 0.75, antialias: true },
    high:   { name: 'high',   pixelRatio: 2,   shadows: true,  shadowMap: 2048, maxZombies: 48, particles: 1,    antialias: true },
  },

  settingsDefaults: { sensitivity: 1, volume: 0.8, muted: false, quality: 'auto', invertY: false, autoFire: true },
};

/** Stable list of zombie type ids (also the order used for per-type stats). */
export const ZOMBIE_TYPES = Object.keys(CONFIG.zombies);
