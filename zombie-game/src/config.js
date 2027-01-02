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
      id: 'spitter', name: '投毒者', health: 85, speed: 1.9, speedJitter: 0.2,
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

  /**
   * The campaign mode (src/campaign/). Every number of it starts here and nothing in the campaign
   * writes to CONFIG at run time. The wave mode reads none of this.
   * Units as above, with one difference: angles here are in degrees, as a level designer reads
   * them. A pair [a, b] is a range that is drawn from, or a value that rises from a to b.
   * These are starting values: the stage that measures a number writes the tuned one back here.
   */
  campaign: {
    // The most infected alive at once. The same on every quality preset, unlike
    // quality.*.maxZombies: a chapter is one game, and a tide must not be smaller on a phone.
    aliveCap: 24,
    // Where the chapter ends. 0: in the waiting hall, when its shutter comes down behind the squad.
    // 1: at the Route 13 bus in the yard behind it (LEVEL_YARD of src/campaign/levels/c1-oldstreet.js):
    // the hall is a checkpoint with a second shutter, the bus's door is the end. Read when the
    // chapter is built, once a page. With 0 nothing of the yard is built, drawn or drawn at random:
    // the older form, which the tools still play for comparison.
    yard: 1,
    // Which form a chapter's ground has where its way comes in several (src/campaign/level.js, forms). 0: today's the
    // first time and another with every run that is begun after it, which the save keeps. For the tools, a figure for each
    // stretch: 23 is the second form of the first and the third of the second. Read when a run begins.
    form: 0,
    // How a chapter is drawn (src/campaign/levelworld.js). A material with more triangles than
    // bucketTriangles in the whole chapter is one mesh for each sector, any other one mesh for the
    // chapter. The number is high on purpose: a frame of a chapter is short of draw calls long
    // before it is short of triangles, and a material cut by sector costs a call for every sector
    // in sight. The arena's six point lights stand on the nearest burning lamps: chosen again
    // every relight seconds, a light fades over `fade` seconds before it moves. lampReach and
    // lampPower are the arena's own street lamp; tubeReach and tubePower a fluorescent tube's,
    // unless the level gives a tube its own. moonStep: the moon's shadow box follows the camera
    // in steps of this many metres. haloSize: metres across a lamp's halo. signFloor: the part of
    // its own colour a sign of the town's atlas gives back with no light on it, so that every
    // board can be read at night; signAnisotropy: filter taps on that atlas. paintedSign: how
    // bright a painted sign of the arena's atlas is drawn in a chapter, where it shares the one
    // mesh of the arena's lit signs (1 is a sign that glows). signsPerFrame: regions of the
    // town's atlas painted in a frame after the build has painted the first room's.
    world: {
      bucketTriangles: 16000, relight: 0.5, fade: 0.4, lampReach: 27, lampPower: 240, moonStep: 4,
      tubeReach: 15, tubePower: 60, haloSize: 3.4, signFloor: 0.25, signAnisotropy: 4, paintedSign: 0.42,
      signsPerFrame: 4,
    },
    // Path fields (src/campaign/fields.js): one for each survivor, built out to `reach` metres of
    // path. One of the `turns` places in the squad has its turn every `turn` seconds, so a field
    // is turns * turn = 0.2 s old at most, the wave game's own interval.
    fields: { reach: 72, turn: 0.05, turns: 4 },
    // Whom a zombie hunts beside a squad (src/zombies.js, choosePrey): the survivor that costs it
    // least, in metres. The cost is the metres of the way to them, `perHunter` for every other
    // zombie already hunting them, `keep` less for the one it hunts now, `down` more for one on
    // the ground. beyond: a survivor the path field knows no way to (farther than fields.reach, or
    // walled off) counts as this far plus the straight line. Where one survivor walks alone none
    // of it is read.
    prey: { perHunter: 1.5, keep: 4, down: 6, beyond: 200 },
    // The road (src/campaign/road.js), which turns the director's orders into infected. types: the
    // prologue's cast (owner's decision B-4); an order for any other type comes as a walker. Every
    // standerBeat seconds the road looks which Stander spots can be filled unseen; every cullBeat
    // seconds it judges who is left behind. stuck: an awake zombie farther than `near` metres from
    // its prey that has got on less than `moved` metres in `window` seconds is hunting without
    // moving; after `after` more seconds of that, unseen, it is taken out and one of its kind is
    // ordered again from a hidden place. body: half the width of a body, in metres, for the test
    // whether a place is in view (the widest of the cast is 0.45 m; a hand's breadth on top).
    road: {
      types: ['walker', 'runner', 'spitter', 'exploder'],
      standerBeat: 0.2, cullBeat: 0.5, stuck: { near: 3, window: 2, moved: 0.5, after: 6 }, body: 0.5,
    },
    rules: {
      regenCap: 25, liftHealth: 25, liftTime: 3, useRange: 1.6,
      // resumeHealth: a run that starts at a checkpoint beyond the chapter's start has at least
      // this much health, on a retry and on "Continue" alike (owner's decision D-2); what is
      // stored stays the health as it was.
      resumeHealth: 60,
      // resumeAmmo: a run that starts at a checkpoint beyond the chapter's start has every gun
      // that was carried there loaded: its magazine full, and in reserve at least `magazines`
      // magazines' worth, never more than the gun holds (owner's decision E-4). A gun whose
      // reserve is endless keeps it; grenades and the medicine box are as stored; and what is
      // stored stays what was carried, as with health. At the chapter's start nothing is added.
      resumeAmmo: { magazines: 1 },
      box: { heal: 60, time: 3, carry: 1, friendBelow: 60, friendCone: 30 },
      // Seconds on the ground before dying: the first, the second, the third and every later time.
      // downEye: metres above the ground of the eye of a player who is down.
      downBars: [40, 25, 12], downHitCost: 1.5, crawlSpeed: 0.8, downEye: 0.55,
      // Standing up clears a space (D-5): every infected within `shove` metres of a player who
      // gets up is moved `push` metres straight away (it stops at a wall), travelling for `glide`
      // seconds, and does not strike for `calm` seconds; the player takes no harm for `grace`.
      stand: { shove: 3, push: 2.5, calm: 1.5, grace: 1.5, glide: 0.2 },
      // Down and alone without a box (D-6): a lying box is in reach when the metres of the way to
      // it are at most crawlSpeed times the seconds left on the bar times reachShare, looked at
      // every reachBeat seconds; with none in reach, the use control held giveUpTime seconds
      // ends the try.
      reachShare: 0.85, reachBeat: 1, giveUpTime: 1.5,
      // What lies on the road (src/campaign/items.js) is taken within takeRadius metres. Only
      // what lies within itemDrawWithin metres of the player is drawn; itemGlow is the share of
      // its own colour a thing gives back with no light on it.
      takeRadius: 1.5, itemDrawWithin: 45, itemGlow: 0.45,
      still: { speed: 0.5, delay: 0.4, leave: 1.0 }, kickTime: 1, chainTime: 3, fuseTime: 4, eventUseTime: 1,
      ammoFraction: 0.35,
      // teammateDamageMul: the share of a blow a companion takes. 0.6, was 0.5. The newcomer at the
      // first try and the idle player arrived, companions at 0.65 of their strength, the gate's
      // notice 3: 0.35 95 % ± 5 (20 runs) and 73 ± 8 (30); 0.5 90 ± 7 (20) and 60 ± 7 (50); 0.7 75 ± 7
      // (40) and 28 ± 6 (50). With notice 5, 100 runs each: 0.55 70 ± 5 and 29 ± 5; 0.6 69 ± 5 and 24 ± 4.
      teammateDamageMul: 0.6,
      // lift.blowBack: seconds a blow on the one who lifts takes back from the ring of a lift, a
      // companion's and the player's alike; the ring is never under nothing, and the lift goes
      // on (owner's decision I-1). 0: a blow changes nothing. At liftTime or more a blow empties
      // the ring and the lift is broken and begins again, which was the rule before this number.
      // It stays 0.5. Of the falls with a companion on their feet those that ended standing, newcomer
      // and idle player, 100 runs each: 0 74 % ± 7 and 74 ± 3, 0.5 71 ± 7 and 57 ± 4; and at another
      // strength of the companions 0.5 48 ± 9 and 51 ± 5, 1 36 ± 9 and 37 ± 5 (3 as 1). But with 0
      // the idle player arrives in 49 % ± 5 of runs where 0.5 has 33 ± 5, and the newcomer's first
      // tries do not move (73 against 71): the lifts that 0 saves are the idle player's.
      // lift.guard: the share of its usual part of a blow that a companion takes while the ring of a
      // lift it gives is filling: it is bent over somebody and cannot fight (1: all of it; the player
      // who lifts takes everything). 0.35. Without it whoever knelt by the player was felled over them
      // in every lift that failed the newcomer, 7 of 7. Of the falls with a companion on their feet those that
      // ended standing, newcomer, 40 runs each at the gate as it was: 0.5 9 of 11, 0.25 10 of 11.
      lift: { blowBack: 0.5, guard: 0.35 },
    },
    // The director (src/campaign/pacing.js). The solo numbers were tuned on this chapter with the
    // test bots (design stage 1.8): the phone player on the touch page, the mouse
    // player on the desktop page, low preset, pixel ratio 1.5. "Choosing" is seeds 101 to 120,
    // 20 runs a bot; "confirming" is seeds 201 to 240 for the phone player and 201 to 220 for
    // the mouse player, run once on the numbers below. A rate comes with its standard error.
    // Confirming, the numbers below: the phone player arrived without a retry in 62.5 % ± 7.7
    // (25 of 40) and with up to 3 retries in 20 of 20 (seeds 201 to 220); the mouse player in
    // 85 % ± 8 (17 of 20). Tides that lift strain by 20: 84 % ± 4 (70 of 83) and 78 % ± 9
    // (18 of 23); tides of which nobody came within 3 m of the player: 10 % ± 3 and 13 % ± 7.
    // The squad's numbers (tide.squad here, events.gate.squad, squad.damageMul,
    // rules.teammateDamageMul) were tuned together, with four walking (design stage 2.6),
    // on the same preset and ratio. Beside the two bots stands the newcomer, the
    // mouse player who notices a thing after a second and aims with a spread of 0.08 rad
    // (tools/campaign-band.mjs, NEWCOMER): a person new to the game, and the road is sized for
    // them (owner's decision I-15). "Idle" is a player who only walks. Choosing is seeds 3661 to
    // 3760: 100 runs of the newcomer and 100 idle for each set near the choice, 40 of each
    // fighting bot; a set farther off had 20 to 60 runs. The choice was made three times. The first
    // (gate [14, 20] refill 4, damageMul 0.67) failed on seeds 3761 to 3840. The second (runners 0.8,
    // pulse 8, gate [16, 12] refill 5 notice 5) held on seeds 3861 to 3900, the newcomer at the first
    // try in 70 % ± 7, but 28 of 30 falls were in the gate's hold and only 2 of the newcomer's 9 with a
    // companion on their feet ended standing. The numbers below are the third: whoever lifts is
    // guarded (rules.lift.guard), the gate is softer and the tides on the road run more.
    // Confirming them, seeds 3901 to 3960, 60 runs of each player who fights: the mouse and the phone
    // player arrived at the first try in 60 of 60 runs each, the newcomer in 85 % ± 5 (51 of 60;
    // 85 % ± 4 of the 100 choosing runs), all 60 within 3 retries; the idle player in 52 % ± 8 (21 of 40). The newcomer fell in 27 % ± 6
    // of runs and had 39.1 % of the kills made by the companions; of the three players' falls with
    // a companion on their feet 12 of 14 ended standing. 3 of 23 falls were on the road; the
    // newcomer's choosing runs had 20 of 46 there: the two together 23 of 65.
    // Before: 18 + 8p, pulse 6, 0.45 runners, mercy 85, gate [10, 16] refill 4 notice 3 runners
    // 0.35, damageMul 1, teammateDamageMul 0.5: the player fell in none of 60 runs of the three who
    // fight, no try was lost, and the idle player arrived in 10 of 10.
    // Where two targets pull against each other they do so in one place, the gate's hold: what
    // stops the idle player there also stops the newcomer, half as much at best. So the idle
    // player is not a target any more, only told.
    // What a chapter is begun with where that is not the pistol alone, by the chapter's id
    // (kitFor() in src/campaign/checkpoint.js). guns: with full magazines and the reserve they are
    // found with. hand: the gun that is in the hand. grenades, boxes: how many the player has. The
    // last finished run of the chapter before can only add to it: a gun that is not in the list, more
    // grenades, more boxes up to rules.box.carry. The companions come with what is theirs.
    kit: {
      c2: { guns: ['pistol', 'shotgun', 'smg'], hand: 'smg', grenades: 2, boxes: 1 },
    },
    director: {
      strain: { perHealth: 1, near: { range: 7, perWeight: 2 }, hunt: { range: 25, each: 0.4, max: 4 }, down: 22, held: 12,
                calmAfter: 2, calmRate: 6, slowRate: 1.5, humanShare: 0.6,
                weights: { walker: 1, runner: 1.5, spitter: 1.5, exploder: 2, brute: 4, special: 2 } },
      quiet: { length: [18, 34], afterShutter: [12, 18], strainBelow: 30, rushAfter: 6, dwell: 75, dwellMetres: 20 },
      // dread.runners stays 0.2. Choosing, phone player, tides of 10 + 7p with 0.2 of them
      // runners: 0.1 and 0.3 both arrived without a retry in 85 % ± 8 (17 of 20) against 80 % ± 9
      // (16 of 20) with 0.2, and moved no other band by more than its error.
      // dread.pass: the chance that a Dread which would turn into a tide ends in a Quiet instead,
      //   with no warning and no dip of the lamps; never twice without a tide between (owner's
      //   decision D-18: the gaps between tides did not vary, 0.22 where 0.25 is asked). A start
      //   value, 0.25; 0 switches the rule off and leaves every draw of a run where it was.
      //   It stays 0.25. Second tuning, phone player, seeds 501 to 540, the gaps between tide
      //   starts pooled: 0.15 0.22 ± 0.03 (35 gaps), 0.20 0.22 ± 0.03 (34), 0.25 0.20 ± 0.02 (31),
      //   0.30 0.20 ± 0.02 (30), 0.35 0.20 ± 0.02 (28): no value reaches the 0.25 asked, and none
      //   differs from another by more than its error. Of the 22 Dreads that passed at 0.25, 12
      //   fell before a run's first tide and 6 after its last; the 4 between two tides made gaps
      //   of 91 to 115 s where the others are 55 to 119 s. What it does move: tides in a run,
      //   1.88 at 0.15 and 1.70 at 0.35. Confirming, seeds 601 to 640: 0.22 ± 0.03 (32 gaps).
      dread: { length: [14, 36], every: [3.5, 5.5], awakeBelow: 6, runners: 0.2, ahead: 0.7, toTide: 60, mercy: 85, pass: 0.25 },
      // tide.solo: 10 + 7p, was 7 + 5p. Choosing, phone player, arrived without a retry: 6 + 4p
      //   95 % ± 5 (19 of 20), 7 + 5p 100 % (20 of 20), 9 + 6p 90 % ± 7, 10 + 7p 80 % ± 9; tides
      //   that lift strain by 20: 49 % ± 7, 53 % ± 7, 67 % ± 7, 70 % ± 6; tides of which nobody
      //   came within 3 m of the player: 53 % ± 7, 45 % ± 7, 35 % ± 7, 26 % ± 6. Mouse player:
      //   100, 100, 95, 95 % ± 5.
      // tide.runners: 0.45, was 0.2; the hold's refills use the same share. Choosing, 10 + 7p,
      //   arrived without a retry, phone player: 0.2 80 % ± 9, 0.4 85 % ± 8, 0.45 65 % ± 11,
      //   0.5 45 % ± 11, 0.6 55 % ± 11; mouse player: 95 ± 5, 90 ± 7, 80 ± 9, 60 ± 11, 65 ± 11.
      //   Tides of which nobody came within 3 m (phone): 26 % ± 6, 8 % ± 4, 15 % ± 5, 12 % ± 5,
      //   17 % ± 6.
      // The three together with lull.notWhile.count 0, choosing: phone player 70 % ± 10
      //   (14 of 20), mouse player 85 % ± 8 (17 of 20).
      // Second tuning, after the rules of the first walk (a found gun in the hand, room on
      //   standing up, the first tide's wait, a Dread that may pass, the gate's own runners).
      //   Phone player, seeds 501 to 540, arrived without a retry, 40 runs a set:
      //   10 + 7p with 0.45: 90 % ± 5 (36 of 40); with 0.40: 83 % ± 6 (33 of 40).
      //   12 + 8p with 0.45: 60 % ± 8 (24 of 40); with 0.40: 73 % ± 7; with 0.35: 70 % ± 7.
      //   Both stay: the larger tide costs 30 points ± 7 and puts the phone player at the lower
      //   edge of the band it had then (60 to 85 %, aimed at 72 to 82 %), with 8 of its 16 lost
      //   tries in a tide on the road; a step of tide.runners shows no effect beyond its error
      //   at either size. The one number that tuning moved was the gate's
      //   (events.gate.solo.awake, to [6, 10]); the owner has taken it back since (decision
      //   E-1), and what was measured of it is written there.
      //   With the gate's count at [6, 10], as it was then, the same seeds, tide.solo.base
      //   alone: 9 73 % ± 7 (29 of 40), 10 80 % ± 6 (32 of 40), 11 68 % ± 7 (27 of 40). One step
      //   either way reads lower, seed by seed by 8 points ± 7 and 13 ± 8: a step of one is not
      //   told from a new draw of the same runs. At 11, 11 of the 13 lost tries fell in the
      //   gate's hold and 2 in a Lull. base stays 10 (E-1). If a player says the prologue is
      //   too easy, base is the number to move first, to 11: on seeds 701 to 724 it read the
      //   phone player at 71 % ± 9 (17 of 24), with the gate's count at [6, 10].
      // tide.squad: runners 0.9, was the shared 0.45, and mercy 101, was the shared 85 (nobody's
      //   strain passes 100: such a tide ends by its number or its time). Both are the squad's
      //   own; one alone keeps tide.runners and tide.mercy. The size stays 18 + 8p.
      //   What presses is who comes and how long they may press, not how many: walkers are shot
      //   long before they arrive. Runners, newcomer, 40 runs each beside 100 at 0.8: they fell
      //   in 40 % of runs with 0.8, 50 with 0.85, 48 with 0.9; on the road (not in the gate's
      //   hold) 0.16, 0.25 and 0.38 times a run; arrived at the first try 71, 63 and 73 %, no
      //   step beyond its error (7 to 8). 0.9 since the gate is softer and whoever lifts is guarded:
      //   the newcomer, 100 runs, fell in 35 % of them, 20 of 46 times on the road, and arrived at
      //   the first try in 85 % ± 4. 1 with pulse 12 and the gate at [12, 12], 40 runs: 28 % and 85 ± 6.
      //   Mercy, 100 newcomers each: 101, 93 (and 40 at 85) arrived 71, 69 (70) %; fell on the
      //   road 16, 10 (of 40: 3) times; Quiet plus Lull 32.6, 35.5 (37) % of the time: a tide
      //   that is let go leaves more rest and less danger on the road. The bots rest 42 % at 101.
      //   Size, newcomer, 20 runs each: 18 + 8p 90 % ± 7, 21 + 9p and 24 + 10p 75 % ± 10; and 100
      //   runs each at a harder gate: 16 + 8p 74 % ± 4, 18 + 8p 64 % ± 5, with the idle player at
      //   33 and 34 %. The larger tide cost first tries both times.
      //   pulse 10, was 6: how many come at once. 6 and 8 told apart no row (20 runs: 95 % ± 5 and
      //   90 ± 7). With 0.9 runners and the softer gate, 40 runs each, the newcomer's falls on the
      //   road were 5 of 21 with 8 and 11 of 20 with 10. A Quiet of its own length for a squad
      //   ([10, 20] and [22, 40] against the shared [18, 34]) moved nothing either and is gone.
      tide:  { solo: { base: 10, perProgress: 7, pulse: 4 }, squad: { base: 18, perProgress: 8, pulse: 10, runners: 0.9, mercy: 101 },
               pulseEvery: 2.5, tightLess: 2, runners: 0.45, spitterFrom: 0.35, exploderFrom: 0.5,
               maxTime: 45, endAwake: 4, mercy: 85, mercyFor: 3, warn: 3,
               // firstAfter: the first tide of a run from the chapter's start is not warned before the
               //   player has gone `metres` of the way and `clock` seconds are on the chapter's clock
               //   (owner's decision D-7 a); the first Dread goes on until then. Only the rule for
               //   a squad that gains no ground (quiet.dwell) breaks it. Start values; 0 and 0
               //   switch the rule off. They stay 45 and 40. Second tuning, phone player, seeds
               //   501 to 540, arrived without a retry: 35 m and 30 s 73 % ± 7 (29 of 40), 45
               //   and 40 90 % ± 5 (36 of 40), 60 and 50 78 % ± 7 (31 of 40): both ends lower,
               //   no direction to follow. The first tide was warned at 64 s and 66 m, 70 s
               //   and 74 m, 81 s and 86 m on average; the dwell rule broke the wait in 4 of
               //   40 runs each time.
               firstAfter: { metres: 45, clock: 40 } },
      // lull.notWhile.count: 0, was 4: a Lull begins when no awake infected is within `within`
      //   metres of a survivor. With 4, in the choosing runs of nine sets of numbers (both bots),
      //   14 of 58 lost runs (24 % ± 6) went down for the last time 0.7 to 6.8 s into a Lull that
      //   had begun with 2 to 12 awake around the player. With 0: 0 of 9 choosing, 0 of 18
      //   confirming. The price: the state stays 'tide' or 'hold' until the player is clear, a
      //   median of 6.4 s after the director's end of a tide and 51 s at the longest (phone
      //   player, confirming, 79 tides); nothing is created in that time.
      lull:  { length: [10, 18], afterDown: [20, 28], notWhile: { count: 0, within: 14 }, endAwake: 3 },
      hold:  { refillEvery: 4, mercy: 85, mercyFor: 3, mercyOff: 6, mercyMax: 2 },
      // band: metres of path from the nearest survivor at which a hidden cell may take a spawn.
      // The level lint (src/campaign/level.js) counts hidden cells in this same band.
      // entryJitter: cells around an entry spot in which its yard is tried for a free one,
      // entryTries times.
      spawn: { band: [14, 34], darkBandMin: 9, probes: 48, picks: 3, wait: 6, entryClear: 12, entryJitter: 2, entryTries: 6 },
      // standers.share stays 0.6. Choosing, phone player, arrived without a retry: with 0.4 of a
      // tide runners, a share of 0.8 gave 70 % ± 10 against 85 % ± 8; with 0.5 of a tide runners,
      // 0.8 gave 70 % ± 10 and 0.4 gave 80 % ± 9 against 45 % ± 11. More Standers made it harder
      // in one pair and easier in the other: no direction to follow, so nothing was moved.
      // sure: the first so many of a level's places have one in every run, whatever the share (a level sets it: levels/c2-willow.js).
      standers: { share: 0.6, runners: 0.1, sure: 0, create: 80, skip: 45, max: 10,
                  wake: { view: 10, viewAngle: 120, near: 4, shot: 12, chain: 5, chainDelay: 0.4 } },
      behind: { metres: 60, unseen: 10, lost: 2 },
      items: { luck: 0.35, needWithin: 40, boxBelow: 50, ammoBelow: 0.4 },
    },
    events: {
      // slide: seconds the leaves take to travel one step; the opening can be walked when they have arrived.
      // speaker.touchLeast: on a touch page, while the hold runs, one shot that finds the loudspeaker takes at
      // least this much of its health, whatever the gun and the distance: three shots are enough (E-7). The
      // pellets of one cartridge are one shot. On a mouse page a shot takes what the gun gives.
      // gate.solo stays at the start values (first tuning). Choosing, phone player, tides of
      // 10 + 7p with 0.4 of them runners, arrived without a retry: awake [6, 10], refill 4 and
      // notice 3, each moved alone, 80 % ± 9 (16 of 20) against 85 % ± 8 (17 of 20): no move
      // larger than its error.
      // solo.runners, squad.runners: the share of a refill that runs (D-20). It was the tide's
      // (director.tide.runners, 0.45 when the gate was last measured) and is the gate's own now,
      // at the start value 0.35. What a notice calls runs, all of it, as before.
      // solo.awake: [5, 8], the count of the design and of the first preview. The second preview
      //   had [6, 10]: the second tuning raised it to make the hold harder, when the phone
      //   player was to arrive without a retry in 60 to 85 % of its runs. The owner has taken
      //   it back (decision E-1): the prologue stays on the easy side (that band has no upper
      //   edge now), and the one place where first tries are lost is to have fewer infected
      //   at once. The reason is a person's, not a measurement: nobody should expect an effect
      //   in the bots' rates, because three readings of [5, 8] against [6, 10] for the phone
      //   player disagree: 3.75 points ± 3.7 more runs arrived without a retry over 80 seeds
      //   (501 to 540 and 601 to 640), 19 against 22 of 24 on seeds 701 to 724, 18 against 20
      //   of 24 on seeds 961 to 984; the mouse player read 9 against 8 of 12 (701 to 712) and
      //   23 against 21 of 24 (961 to 984).
      //   What the second tuning measured, the same runs up to the gate, arrived without a
      //   retry. Choosing, seeds 501 to 540: phone player [5, 8] 90 % ± 5 (36 of 40), [6, 10]
      //   80 % ± 6 (32 of 40), four runs lost in the hold and none won; mouse player 88 % ± 5
      //   (35 of 40) and 93 % ± 4 (37 of 40), two lost and four won. Moved alone the other
      //   two did as much to the phone player within their errors (runners 0.45 83 % ± 6,
      //   refill 4 83 % ± 6), and the count with runners 0.45 gave 85 % ± 6: the three cannot
      //   be told apart, and two together are not harder than one. solo.runners and
      //   solo.refill stayed.
      //   Confirming, seeds 601 to 640 and 601 to 620, with [6, 10]: phone player 90 % ± 5
      //   (36 of 40), mouse player 70 % ± 10 (14 of 20). All runs with [6, 10] together:
      //   phone 85 % ± 4 (68 of 80), mouse 85 % ± 5 (51 of 60). With [5, 8] on the confirming
      //   seeds: phone 88 % ± 5 (35 of 40), mouse 80 % ± 9 (16 of 20). So [6, 10] against
      //   [5, 8], seed by seed over all those seeds: phone 6 runs lost and 3 won of 80; mouse
      //   5 lost and 5 won of 60. Lost in this hold, phone player, of 40 runs: [4, 6] none,
      //   [5, 8] 1 and 4, [6, 10] 5 and 3 (choosing and confirming seeds). Two of three lost
      //   first tries fall in this hold (phone 8 of 12, mouse 6 of 9): if the prologue is
      //   still too hard for a person, [4, 6] is the next step (93 % ± 4, 37 of 40, on the
      //   choosing seeds).
      // squad: awake [14, 12], was [10, 16]; runners 0.5, was 0.35; refill 4 and notice 3 as they were.
      //   The hold is what stops a player who does nothing (all their lost runs end there) and where
      //   four of five of the newcomer's lost tries are lost.
      //   Tuned last at [16, 12] refill 5 notice 5; then taken back a step on all three, for the
      //   newcomer's falls were in this hold and nowhere else (owner's order; tide.squad took over).
      //   awake falls over the hold where the design's rises, because the two are stopped at
      //   different times: three of four of the idle player's falls come in its first 30 s (they
      //   walk through at 35 s), four of five of the newcomer's after them. The newcomer at the
      //   first try and the idle player arrived, notice 5, companions at 0.65 to 0.75:
      //     [14, 20] refill 4  69 % ± 5 and 24 % ± 4 (100 runs each), but 58 ± 8 and 35 ± 8 on the
      //                        first confirming set, where it failed
      //     [14, 14] refill 4  80 ± 6 (40) and 50 ± 6 (60)
      //     [14, 14] refill 5  88 ± 5 (40) and 45 ± 6 (60)
      //     [16, 12] refill 5  76 ± 4 and 38 ± 5 (100 each); the mouse 40 of 40, the phone 39 of 40
      //     [18, 9]  refill 6  73 ± 7 (40) and 28 ± 6 (60; [16, 12] on the same seeds 73 and 35), with a
      //                        companion down in 36 of 40 runs
      //   The most awake at once is 14 where [14, 20] has 20.
      //   notice, the same seeds, crowd [14, 20], newcomer (40) and idle (60 runs):
      //   1: 83 % ± 6 and 57 % ± 6; 3: 73 ± 7 and 42 ± 6; 5: 68 ± 7 and 27 ± 6. 7, with the crowd at
      //   [14, 14]: 50 ± 8 and 28 ± 6, where 5 had 88 and 45: too many at once for the newcomer.
      //   runners (teammateDamageMul 0.7): 0.5 75 % ± 7 and 28 % ± 6; 0.65 55 ± 8 and 22 ± 6.
      //   refill, [14, 20], notice 3, 20 runs each: 3 90 ± 7 and 70 ± 10; 4 95 ± 5 and 35 ± 11; 5 80 ± 9
      //   and 50 ± 11.
      //   The idle player was asked to arrive in at most 30 % of runs. That is given up for the
      //   newcomer's first tries (owner's order): over 53 sets, whatever stopped the one also
      //   stopped the other. If a player who does nothing should be stopped more often, awake
      //   [18, 9] with refill 6 is the way.
      gate: { steps: 4, stepTime: 15, stepWidth: 2, passFrom: 2, noticeEvery: 15, bridgeShare: 0.7, slide: 1.5,
              solo: { awake: [5, 8], refill: 3, notice: 2, runners: 0.35 }, squad: { awake: [14, 12], refill: 4, notice: 3, runners: 0.5 },
              speaker: { health: 60, saves: 15, touchLeast: 20 }, bruteAtStep: 4 },
    },
    // The end of the chapter with the yard (src/campaign/bus.js): the Route 13 bus is started, its
    // starter motor fails four times and catches at the fifth, the door opens, whoever can gets in.
    // tries: seconds after the hand at the door (rules.eventUseTime) at which the key is turned;
    //   the last of them is the one that catches. open: the second at which the door opens. The
    //   clock is the game's own: a pause stops it.
    // near: metres from the bus's front door within which the clock runs, in the yard: all of it
    //   with the porch and the fuse box (27 m), not the west pocket's end, the ring road or, as near
    //   as it is, the hall. Beyond that it stands still: whoever sits the hold out in the hall wins
    //   nothing by it, and has only to come back. Within it the two who do not drive keep the bus.
    // seat: how the driver gets to the wheel. reach: metres from the door's leaves at which a
    //   companion is in (they come past a player who stands there); late: seconds on the way after
    //   which they are taken in the moment the player does not see them. A try waits for whoever
    //   drives: nobody turns the key from the yard.
    // board: with the player in. min: seconds that always pass before the bus leaves; max: the most
    //   it waits for those who are on their feet; whoever is on their feet then is in.
    // hold: who comes meanwhile (src/campaign/pacing.js). awake: awake infected the yard is kept
    //   at, from the first second to the door's opening; refill: the most that come at a time, every
    //   director.hold.refillEvery seconds; breath: the seconds before the next try in which nobody
    //   is sent (the howl of the starter calls them; then there is a moment to reload and to look
    //   round); runners: the share of runners among them; perTry: runners that a try calls; brute:
    //   the try that calls one brute (0: none). With the door open: openRefill at a time, and no
    //   more runners. solo: the share of the crowd and of the runners that comes for a survivor who
    //   is alone.
    //   Three runners a try were run beside two (24 runs of a first-time player, the same seeds): all
    //   leave at their first try there with either, and the player loses as much (23 health, 20); but
    //   three cost the friends: all four are aboard in 12 of the 24 and not in 15.
    // snuffer: the second of the clock from which the finale asks for the Lamp-Snuffer, which goes for
    //   all four lamps of the yard (specials.snuffer.lamps is the road's number): by foot from lamp to
    //   lamp they are out 25 to 35 s later, when nobody stops it.
    // tryTime: seconds a failing try shakes the bus and dips its lamp, after which whoever drives says
    //   what became of it; slide: seconds its door takes.
    // boxes: the medicine boxes a companion starts with in the chapter that ends here, where that is
    //   not what squad.boxes says: hui has one. In the holds she goes down oftener than the other two,
    //   and came to them with half her health and nothing to mend it. 24 runs of a first-time player on
    //   the same seeds: she died in 7 of them and not in 14, and all four were aboard in 20 and not in
    //   15; how often the player fell did not move. The form that ends in the waiting hall never reads it.
    // leave: the scene the chapter ends with (src/campaign/busout.js). time: its seconds, of which
    //   the first `skip` cannot be skipped; inside: seconds of it seen from the player's place in
    //   the bus, the door folding shut; rolls: the second at which the wheels turn. still, stillAt:
    //   where the system asks for less motion, the seconds the one picture stays, and the second
    //   of the scene it shows. The way: `lead` metres straight on, a quarter turn with the rear
    //   axle on a bend of `radius`, straight on to `metres`; `slow` m/s through the bend, gathered
    //   and then left behind at `pull` m/s2; lean: radians the body leans out of the bend. room:
    //   metres round the bus in which nobody who was left lies. (Where the yard is seen from is the
    //   level's: the bus event's `eye`.) look: metres along the bus the view rests on, at first and at last, and over
    //   the ground; fov: degrees at first and at last; on a page narrower than `across` (width by
    //   height) the same is taken from side to side, up to `most` degrees. away, far: behind the
    //   end screen it drives on at `away` m/s and is out of sight after `far` metres.
    bus: {
      tries: [5, 25, 45, 65, 85], open: 88, near: 28,
      seat: { reach: 1.9, late: 10 },
      board: { min: 2, max: 6 },
      hold: { awake: [6, 10], refill: 3, breath: 8, runners: 0.1, perTry: 2, brute: 0, openRefill: 1, solo: 0.5 },
      snuffer: 30,
      tryTime: 1.6, slide: 0.7,
      boxes: { hui: 1 },
      leave: {
        time: 6, skip: 0.5, inside: 0.75, rolls: 0.45, still: 3, stillAt: 5,
        lead: 0.3, radius: 4.8, metres: 46, slow: 3.8, pull: 2, lean: 0.03, room: 1.1,
        look: [2.5, -4, 1.5], fov: [56, 38], across: 1.3, most: 80,
        away: 4, far: 110,
      },
    },
    // Which pictures that film shows between its walkers and its wolves (src/campaign/filmscenes.js). 0: each run its
    // own, which the save keeps. For the tools, a figure for each: 31 is the third and the first of TALES on
    // the road, and the other two on the last reel.
    programme: 0,
    // The film of chapter 2 (src/campaign/film-core.js, src/campaign/film.js): while it plays the dead
    // stand and watch it, when it stops they come. Metres, seconds, shares; every number with the
    // name of the rule it is the start of. Read when a run begins; nothing here is read in a level
    // without a film.
    film: {
      touch: { near: 0.95, hold: 0.5, shows: 1.7 },            // L3: the player's body this near for this long wakes one; from `shows` on its head comes round
      shot: { reach: 8, heads: 3, together: 0.8 },             // L4: the player's shot turns the nearest `heads` of those within `reach`; shots within `together` are one; a blast turns all within `reach`
      tell: { road: 3, ground: 2.5 },                          // L6, D12: from the first sign to the dark
      turn: { road: 25, ground: 60, time: 1.2, wait: 0.8 },    // L7: who is within so many metres of a survivor turns to the nearest in `time`, each after up to `wait`; nobody sets out before `time`
      free: { per: 2, every: 0.4 },                            // L8: of those who have turned one more sets out every so often while fewer than `per` for each survivor on their feet hunt
      // L9: how long a foot stays in the air, and the turn back to the sheet; nearer than `mid` to the middle of an opening
      // of the maize it steps `aside` in that turn. Whom the player wakes within `spares` of that is not told as disturbed:
      // so long the light takes to come up (`fade`), and so long somebody who was shooting needs to see that it has.
      held: { foot: 0.4, turn: [0.3, 1.5], mid: 1.5, aside: 0.55, spares: 0.6 },
      // Those who walk on the dyke: none of them is one more than stood there before, and while the film plays they see and
      // hear no more than those who stand (src/campaign/filmwalk.js; who they are and where is the level's film.walk).
      // `pace` m/s, each its own, and by a share of `sway` uneven; every so often (`rest.every` s) one stands still for a
      // moment. After a dark one sets out again so long after the light (`again`). `keep`: m from the player it keeps as
      // it walks, more than those at which its head comes round (touch.shows); `mates`: m from a companion, who often
      // stand before the player and would bar the dyke at more; `apart`: m from another of the dead, and `close` where they
      // leave no way at that (they touch at 0.76); where there is none for so many seconds (`gives`) it stays and watches.
      walk: { pace: [0.75, 1], sway: 0.15, rest: { every: [6, 16], time: [0.6, 1.8] }, again: [1.2, 3.5], keep: 1.9, mates: 1.2, apart: 1, close: 0.8, gives: 6 },
      behind: { metres: 25, unseen: 0.5, lost: 2 },            // one that stands and watches is taken out sooner than one that hunts (director.behind): after every light a crowd stands behind the squad, and the audience needs its places
      fade: 0.6,                                               // light to dark and dark to light, never quicker
      // R1: the darks of the road, in their order: who comes with each, the share of runners among
      // them, and how long it lasts at the most (R5: each longer than the last). `jitter`: the metres
      // by which it begins sooner or later than its place, drawn once a run. `gap`: light between two of
      // them. `least`: none is shorter (R2). `solo`: the share of `n` that comes to a squad of one (R3).
      // `power`: from this one on (counted from 0) they wait until the generator has run (R4).
      // Where on the way they begin, and beyond which metre none does (R7), is the level's: its
      // film.metres, with the metres of the audience, of the breaks and of the keeper below.
      road: {
        jitter: 8, gap: 12, least: 8, solo: 0.4, power: 3,
        darks: [
          { n: 8, runners: 0, most: 14 }, { n: 12, runners: 0.3, most: 18 }, { n: 14, runners: 0.5, most: 21 },
          { n: 16, runners: 0.5, most: 23 }, { n: 18, runners: 0.6, most: 25 },
        ],
      },
      // G1: the generator coughs when the player is in its yard and the film has played for `after`.
      // G2: the can is taken within `near`. G3: the hand at the set, `time`. G4: after `help` in which
      // nobody has touched anything a companion does it, unless the player carries the can, and after `most`
      // it catches by itself.
      gen: { after: 4, n: 16, runners: 0.5, near: 1.6, time: 3, help: 20, most: 60 },
      seats: { n: 18, runners: 0.2, alive: 24 },               // A1: filled when the player passes their metre while it plays; no more stand in the chapter than `alive`
      tail: { left: 60, near: 1.6 },                           // B3: what is left of the reel at the line; B4: the tin is taken within `near`
      // C6: `total` for each survivor are set free in this dark. C7: the hand at the machine, `time`.
      // C8: nobody there for `help`, or no tin after `helpTin`: a companion does it. One who does not
      // get there is not waited for longer than `wait`. C9: 5 4 3 2 1, the sheet lit by `lit`.
      change: { total: 2, time: 3, help: 8, helpTin: 15, wait: 12, leader: 5, lit: 0.5 },
      late: { pair: 2, every: 2.5, n: 14, solo: 6, room: 18, runners: 0.25, deep: 6 },     // C6, D13: they enter by the yards, `n` in all (`solo`, one at a time, to a squad of one) and none while `room` are alive; in the light each goes in up to `deep` metres before it is held
      // D11: the last reel lasts `most` or until the player is within `door` of the storehouse. D12: it
      // breaks at the level's metres (give or take `jitter`), or `clock` after the light; each break has its
      // tell and its dark of `dark`, in which `total` for each survivor are set free; never less than
      // `least` of light, the tell among it. D14: whoever minds the machine leaves it once they have mended it
      // and the player is past the metre `keeper`; after that it does not break again.
      last: { most: 70, door: 6, jitter: 3, clock: 18, least: 7, dark: 6, total: 1 },
      // E16: silence. E17: `per` for each survivor hunt at once, one more every `every`; new ones every
      // `pulse`, by how many are on their feet (one to four): so many at a time, one after the other (`apart`),
      // so many in all, a share of them (`behind`) from where the squad came and the others by the yards.
      // E18: the door: a line of light under it, a hand's breadth, open.
      over: { silence: 1.2, per: 4, every: 0.25, pulse: 6, apart: 0.6, n: [2, 3, 4, 5], total: [4, 6, 8, 10], runners: 0.4, behind: 0.5, door: [1.5, 6, 8] },
      // The end of the chapter (src/campaign/storeout.js): seconds of its four views, from the sheet over the
      // ground, the same without its light, black, and inside, 14 in all. A press before `skip` does nothing. The
      // light goes out in `out`; the lamp is lit in `lamp`. The lines inside: the first after `first`, each stands
      // alone for as long as it takes to read (letters a second, by the kind of script, and never less than
      // `least`), and `last` after the final one the scene is over: where a language needs longer than
      // `inside`, the view inside lasts as long as that. `said`: when somebody asks for no light.
      store: {
        white: 2.5, eyes: 1.5, black: 1, inside: 9, skip: 0.5, out: 0.6, lamp: 0.9, knocks: 0.05, said: 0.45,
        lines: { first: 0.7, last: 0.8, least: 1, han: 11, latin: 24 },
      },
    },
    // The squad (src/campaign/squad.js). size: survivors in a run, the player counted (1: the
    // player walks alone, as in the prologue before there were companions; read when a run is
    // entered). armed: see below; while it is false (0) no blow
    // harms them, and the director and the gate keep the numbers of a survivor alone
    // (director.tide.solo, events.gate.solo). slots: metres from the player in the frame of the
    // way, which is read from the route's field where the player stands: `side` to either hand
    // and `back` behind for the two at the flanks, `rear` straight behind for the third, `point`
    // ahead for the one who leads while the road is quiet. keep: metres a companion keeps from
    // the player and from the others by its own steering. lane: the player's line of fire,
    // `angle` degrees to either side of the aim out to `length` metres, which a companion leaves.
    // sprintBeyond: metres of path from the player beyond which it sprints; catchUp: metres it
    // may fall behind its own place, measured the way the player goes, before it does too.
    // brisk: m/s a companion that does not run may walk faster than the player walks, to close
    // on its place and to step to a place that has moved aside; with it added the walk stays
    // under figure.sprintBelow, so a brisk walk is drawn as a walk. placeBeyond, placeAfter: metres of path from the player, or seconds with no
    // way to them, after which it is put into a cell nobody sees, placeBand metres of path behind
    // the player. clear: metres round a chain's standing place and an event's control box in
    // which no companion is asked to stand. figure: how a companion's figure follows its body
    // (src/campaign/squadlook.js draws it): slower than `standBelow` m/s over the ground it is
    // drawn standing, from `walkFrom` walking (between the two it goes on with what it did),
    // from `sprintFrom` sprinting until it is slower than `sprintBelow`; that speed is the
    // ground covered over the last `over` seconds, and a pose once taken is kept `hold` seconds
    // at least (longer than squadLook.blend, in which one pose passes into the next, and than
    // the 0.3 s under which the band marks a pose as a twitch); it turns `turn` radians
    // a second; standing, it faces the nearest awake infected within `watch` metres that it has
    // a free line to, looked for every `watchEvery` seconds.
    // The guns (src/campaign/squadguns.js; who carries which is COMPANIONS in squad.js).
    // reaction: seconds between taking a new target and the first round at it. hit: the chance
    // that a round hits, [metres, chance] with straight lines between, the first chance up to the
    // first distance and none beyond the last. leaveAim: degrees to either side of the player's
    // aim in which an infected is the player's and is left alone, unless it is within `close`
    // metres of the player or the player reloads or is down. backArc: the degrees of the
    // player's view; what goes for the player outside it comes first. guns: damage a round;
    // seconds between rounds; the SMG fires bursts of `burst` rounds and rests `rest` seconds
    // after each; the shotgun's damage falls from the first number at range[0] metres to the
    // second at range[1], beyond which it does not fire; mag rounds, reload seconds.
    // fight: `threat` metres within which the nearest infected comes before a farther one, and
    // within which a reload is told as pressed; `clear` metres a round's line keeps from another
    // survivor nearer than the target; `guard` metres from the player within which an infected
    // that hunts them counts as going for them; `onDowned` metres from a survivor on the ground;
    // `scan` seconds between two looks for a target and `rays` the most lines of sight tried
    // in one; `show` seconds a figure stays in its firing pose after a round; `topUp` seconds without a target
    // after which a magazine under half is changed; `hold` seconds a round that was held back
    // waits before it is tried again.
    // What a companion does besides fighting (src/campaign/squadmind.js, squadlife.js; design 4.3).
    // armed: true (or 1; a tool may set 0): a blow, a glob and an infected's burst harm a
    // companion, with rules.teammateDamageMul of what they would do to the player; the director
    // and the gate use the squad's numbers; the first table draws its gun. liftClear: metres
    // within which no awake infected may be for a companion to lift another companion;
    // liftFriendDelay: seconds a companion has to have been down before another sets out for
    // them (for the player they set out at once). giveBelow, giveClear: a companion who carries
    // a medicine box uses it on the player when the player's health is under the one and no
    // awake infected is within the other metres; `medic` gives first. selfBelow: under this
    // health it uses a box on itself. fetchWithin, fetchAbove: it picks up a lying box within so
    // many metres of its place when it carries none and the player's health is at least the
    // other. boxes: what each starts a try with (on the way to the bus: bus.boxes over it); carry:
    // the most each can carry where that is not rules.box.carry. beside: metres from somebody at
    // which it stands to lift them or to hand them a box. crawlTo: metres from the player at which a companion on the ground stops
    // crawling toward them. coming: seconds between two tellings of how far a companion who has
    // set out to lift somebody still has to go. doorWait: seconds the last shutter and the
    // gate's hold (and so the checkpoint behind a gate) wait for a companion who is on their
    // feet and not yet inside or through; after them the companion is put beside the player.
    // hold: while a gate's hold runs and the player is on this side of it, the slots lie on the
    // gate's side of the player, and the two at the player's sides keep the places the level gives
    // them (an event's `posts`) while the player is within `within` metres of theirs (at the bus:
    // for as long as its clock runs, bus.near, whatever the metres); once passing
    // counts and the player stands before the opening, nearer to it than `passing` metres, they
    // fall in behind instead and go through with them.
    squad: {
      size: 4, armed: true,
      slots: { side: 1.7, back: 2.0, rear: 3.4, point: 4 }, keep: 0.9, lane: { angle: 12, length: 10 },
      sprintBeyond: 12, catchUp: 1.5, brisk: 0.45, placeBeyond: 30, placeAfter: 4, placeBand: [8, 14], clear: 1.2,
      figure: { standBelow: 0.15, walkFrom: 0.4, sprintFrom: 6.2, sprintBelow: 5.7, over: 0.3, hold: 0.35, turn: 9, watch: 14, watchEvery: 0.25 },
      // damageMul: the share of its gun's damage that a companion's round takes. The first number to
      // turn when the company is too strong or too weak for the road; a run of one never reads it.
      // 0.72, was 1. What it moves is whose kills they are: the companions' share of the newcomer's
      // kills is 53 % at 1 (the road as it was) and, on the road as it is now, 35.4 % ± 0.6 at 0.65,
      // 37.3 ± 0.5 at 0.7 and 38.1 ± 0.6 at 0.72 (100 runs each; the band is 35 to 60; the two fighting
      // bots, who shoot better, read 26.8 and 28.4 % in 60 confirming runs each). 0.67 read 33.7 ± 1.0
      // on the first confirming set, under the band. The idle player arrives in about 7 % more runs for
      // each 0.1; the newcomer's first tries do not tell the steps apart.
      damageMul: 0.72,
      reaction: 0.35, hit: [[8, 0.75], [20, 0.5], [35, 0.25]], leaveAim: 12, backArc: 90, close: 3,
      guns: { smg:     { damage: 9, interval: 0.1, burst: [3, 5], rest: [0.4, 0.8], mag: 30, reload: 2.0 },
              rifle:   { damage: 34, interval: 1.0, mag: 10, reload: 2.2 },
              shotgun: { damage: [70, 25], range: [6, 12], interval: 1.0, mag: 6, reload: 2.6 } },
      // fight.onMate: an infected whose prey is a companion and which is within this many metres
      // of them is nobody's own: any companion may shoot it, inside the player's aim too (design
      // 1.3, rule 2: "unless it is about to hit somebody"; owner's decision I-3). 0: never.
      fight: { threat: 6, clear: 0.5, guard: 6, onDowned: 2, onMate: 2, scan: 0.2, rays: 6, show: 0.25, topUp: 3, hold: 0.2 },
      liftClear: 6, liftFriendDelay: 2, giveBelow: 40, giveClear: 8, selfBelow: 30, fetchWithin: 6, fetchAbove: 60,
      medic: 'shitou', boxes: { zhou: 0, hui: 0, shitou: 2 }, carry: { shitou: 2 },
      beside: 1.1, crawlTo: 1.2, coming: 0.5, doorWait: 6,
      hold: { within: 21, passing: 3 },
      lines: { every: 4, repeat: 30, uprightMax: 2 }, sound: { gain: 0.6, voicesEach: 2 },
    },
    // How the three companions are drawn (src/campaign/squadlook.js). colours: each one's lamp and
    // mark (amber, mint, cyan). lamp: the glows, which are no lights: `size` and `back` are metres
    // across of the chest lamp's and the back lamp's glow where they are, `flash` of the muzzle
    // flash; a glow is never smaller on the screen than `minPx` CSS pixels (so that a lamp 40 m
    // away in the fog is still a dot) and never larger than `maxPx`; gain, backGain, flashGain:
    // how bright (1 is the lamp's own colour); bias: metres toward the eye at which a glow is
    // tested against what stands before it (the hands and the gun before a chest do not put it
    // out, a wall does); flashTime: seconds a muzzle flash lasts. floor: the share of its own
    // colour a figure gives back unlit (the infected's is 0.2), rim: how strongly facets seen
    // edge-on catch light. blend: seconds in which one pose passes into the next; snap: a call of
    // set() later than this many seconds after the last takes its pose at once. walkFull: m/s
    // from which the stride is a full one. recoil: seconds it takes to fall off, metres the gun
    // comes back, radians its muzzle rises and the chest rocks. stride: metres of ground to one
    // cycle of the legs, `base` + `perSpeed` for every m/s (5.2 m/s: 3.7 m, 1.4 cycles a second),
    // and of a crawl. cull: metres round a figure's middle within which all of it lies (the
    // sphere the camera is asked about).
    squadLook: {
      colours: { zhou: 0xffb347, hui: 0x6affb0, shitou: 0x4fd8ff },
      lamp: { size: 0.34, back: 0.26, flash: 0.55, minPx: 3, maxPx: 120, gain: 1.25, backGain: 1, flashGain: 2.2, bias: 0.12, flashTime: 0.05 },
      floor: 0.22, rim: 1, blend: 0.22, snap: 0.5, walkFull: 1.2,
      recoil: { time: 0.07, back: 0.05, rise: 0.07, rock: 0.03 },
      stride: { base: 1.4, perSpeed: 0.45, crawl: 0.9 },
      cull: 2.1,
    },
    // The companions on the screen and in the notice lane (src/hud.js, src/campaign/squadtalk.js,
    // src/campaign/squadblip.js). hurt: the share of its health under which a plate's bar is
    // amber. arc: a trouble arc is turned in steps of `step` degrees, and a companion down
    // closer than `near` metres has no side to point to. radar: a companion's mark, in design
    // pixels (the radar is 132 across), and how far a plate's seconds are from zero when they
    // begin to pulse faster. line: seconds a companion's line stays in the notice lane, shorter
    // than squad.lines.every, so that one line has gone before the next is said.
    // talk: what the companions say, and when. keep: seconds an occasion stays worth a line, by
    // its class (a line that could not be said in that time is not said late: with a line every
    // 4 s, a rescue waits out two lines before it, a special or a tide one, and small talk is
    // said at once or not at all). look: seconds
    // between two looks at the road. standers, hush: metres from the player within which a
    // Stander that can be seen from there is called out, and within which nobody speaks up.
    // burster, butcher, spitter: metres within which an awake one is named. low: health under
    // which the player is told to use the box (no tide on). far, farFor: metres from every
    // companion on their feet, for that many seconds. supplies: metres from a companion within
    // which rounds that lie on the road are called. most: how often a line is said in a try at the
    // most (measured on 12 runs before this was set: the Standers were called 3 to 7 times a run,
    // more than a third of everything said). hangFrom: metres of the way to a player on the ground
    // from which the one who sets out says so ("Hang on, I'm coming!"); from nearer, the hand on
    // the player is what speaks ("Up you get"). after: seconds after a companion's death in which
    // there is no small talk; nor is there any while somebody of the four lies on the ground.
    // busWait: seconds after which whoever drives says once more that the bus waits for a friend who
    // lies outside its open door.
    // blip: the two notes before a line, in hertz, low for the first, middle for the second and
    // high for the third companion; note and gap: seconds a note lasts and from one note's
    // start to the next's; gain: how loud, before the page's volume (the guns' bus stands at 0.85).
    squadHud: {
      hurt: 0.5,
      arc: { step: 2, near: 1.5 },
      radar: { r: 3.4 },
      line: 3.6,
      talk: {
        keep: { rescue: 8, special: 6, tide: 5, talk: 3 }, look: 0.5,
        standers: 24, hush: 9, burster: 8, butcher: 30, spitter: 26,
        low: 40, far: 16, farFor: 3, supplies: 8, hangFrom: 3, after: 5,
        mole: 24,
        gong: 45,                        // metres within which somebody says that the Gong-Beater is in sight
        most: { standers: 2, gong: 1, gongSeen: 1, gongAlarm: 1 }, busWait: 16,
        // Before a sheet (src/campaign/filmtalk.js), metres unless it says otherwise. first: seconds into the run at which
        // it is said why one walks. view: radians to either side of the look in which a thing is before the player. backs:
        // to one who watches. sheet: from where the picture is seen over the walls. slab, lamp: to the stone, and to the
        // village's lamp. beside: to the companion who speaks because they stand nearest. walkers: to those who walk while
        // they watch. store: from the storehouse's door, within which nobody calls any more that they are coming.
        // before: to the line on the ground, from where no remark is begun that would hold up what is said there. calm:
        // seconds since anybody of the squad fired, before which nobody says how quiet the way has been.
        film: { first: 1.5, view: 0.9, backs: 14, sheet: 118, slab: 14, lamp: 14, beside: 20, walkers: 34, store: 8, before: 18, calm: 10 },
      },
      blip: { gain: 0.05, note: 0.07, gap: 0.085, notes: { zhou: [196, 247], hui: [330, 415], shitou: [523, 659] } },
    },
    // The journey's own infected. Three of them, each thought for by a brain of its own
    // (src/campaign/special/, through the seam of src/minds.js); the six types above keep their
    // numbers, and these stand here and not beside them because the wave game has none of them.
    // The form is that of `zombies` above. brain: which of ctx.zombieBrains thinks for it, and so
    // the name of its block in `specials` below. noAutoFire: the touch page's auto-fire never
    // fires at it. shy: companions leave it alone until its brain says otherwise. apart: the
    // director does not count it among the awake until its brain says otherwise (src/minds.js).
    // None is staggered by a blow or strikes as the horde does: what they do to a survivor is in
    // `specials`, and staggerChance, attackRange and the two seconds beside it are not read by it.
    zombies: {
      // The Mole. speed: metres a second through the ground. damage: health a second while it holds.
      mole: {
        id: 'mole', name: '地鼠', health: 180, speed: 6.0, speedJitter: 0,
        damage: 6, attackRange: 1.6, attackWindup: 0.3, attackCooldown: 1,
        radius: 0.45, height: 1.8, headRadius: 0.22, scale: 1.06, score: 300, staggerChance: 0,
        brain: 'mole', apart: true,
      },
      // The Gong-Beater. 120 health is one head shot of the pistol. speed: its walk on the round.
      gong: {
        id: 'gong', name: '敲锣人', health: 120, speed: 1.4, speedJitter: 0,
        damage: 0, attackRange: 1.35, attackWindup: 0.4, attackCooldown: 1,
        radius: 0.36, height: 1.86, headRadius: 0.2, scale: 1.02, score: 250, staggerChance: 0,
        brain: 'gong', noAutoFire: true, shy: true, apart: true,
      },
      // The Lamp-Snuffer. It runs at `speed` from lamp to lamp and hurts nobody.
      snuffer: {
        id: 'snuffer', name: '灭灯人', health: 90, speed: 6.5, speedJitter: 0,
        damage: 0, attackRange: 1.35, attackWindup: 0.4, attackCooldown: 1,
        radius: 0.32, height: 1.84, headRadius: 0.18, scale: 1.02, score: 250, staggerChance: 0,
        brain: 'snuffer',
      },
    },
    // What the three do and when they come (src/campaign/specials.js; the file of each in
    // src/campaign/special/). on: 1; at 0 none of them is made, drawn, drawn for at random, shown
    // or said, and a run of four is the run it was before there were any. They come to a squad
    // only: whoever walks alone (squad.size 1) meets none. Each draws from a random stream of its
    // own, so that none of them moves another draw of the run. count: how many of its kind a
    // chapter holds at most; 0 leaves that one out and changes nothing for the other two.
    specials: {
      on: 1,
      beat: 0.25,                        // seconds between two looks at whether one is to come and what became of the living
      meet: 30,                          // metres within which a survivor who has one in free sight has met it (what the tools count)
      // The gate's hold in a run that has the three: these numbers take the place of events.gate.squad's
      // (gateSize, src/campaign/pacing.js); its refill and its share of runners stand. With the squad's own
      // the hold was where a newcomer lost first tries and nothing else was: all 7 of 40 with the three,
      // all 6 of 40 without them, all 4 of 40 without the Gong-Beater alone. A fall on the road is lifted;
      // in the hold the player fell when the companions lay there already, and seven of ten such tries were lost.
      //   The newcomer, 40 first tries each on the same seeds, health lost in the hold, tries in which
      //   they fell in it, and first tries that arrived:
      //     [14, 12] notice 3   33 ± 6   9   83 % ± 6
      //     [10, 12] notice 3   25 ± 5   7   88 ± 5
      //     [14, 8]  notice 3   30 ± 5   8   88 ± 5
      //     [12, 10] notice 2   26 ± 4   6   93 ± 4
      //     [10, 10] notice 1   18 ± 4   4   93 ± 4; on 40 other seeds, twice, 1 and 2 fell in it, which is no hold
      //   With the Gong-Beater's numbers as they are below, 80 first tries each (the last on other seeds), and
      //   in how many of the runs they fell anywhere:
      //     [14, 12] notice 3   32 ± 4  20   76 % ± 5   36 % ± 5
      //     [13, 11] notice 3   29 ± 4  11   83 ± 4     30 ± 5
      //     [12, 10] notice 2   20 ± 3   7   88 ± 4     26 ± 5
      //   and [12, 10] on 60 fresh seeds: 95 % ± 3 arrived at the first try, all 60 in the end, and they fell in
      //   20 % ± 5 of the runs, where 27 is the least the mode asks for. A larger hold is the one thing found that
      //   makes them fall oftener (by 5 % ± 5 on the same seeds), and it costs 11 % ± 5 of the first tries, at the gate.
      gate: { awake: [12, 10], notice: 2 },
      // The Mole holds one survivor by the legs and leaves them everything else.
      mole: {
        count: 3,                        // in a chapter at most, and never more than one alive
        // (From which zone the first may come, and under which none digs, is the level's: its `dig`.)
        every: 40,                       // seconds at least between the end of one and the next
        // (Five of them, 20 s apart, were tried for more danger between the market and the gate: 1.3 a run came
        // where 1.1 had, and in 80 first tries nothing else moved; the player fell in 25 % of them and not in 26.)
        first: 20,                       // ... and from the beginning of a try: who starts again at a checkpoint looks round them first
        // None sets out while the director stands in one of these states: a tide is trouble enough
        // by itself, the lull after it is there to breathe in, and at the gate and in a shelter there
        // is nothing to dig in. (Nor while somebody is on the ground: special/mole.js.) What has set
        // out comes on through a tide; the gate's hold and a shelter send it away.
        notIn: ['tide', 'lull', 'hold', 'rest'],
        // (The checkpoint before the gate was tried as well, so that they come to the hold unhurt: they fell
        // in it in 17 % ± 4 of 80 tries where 23 ± 7 % had, and 41 of the 80 met no Mole at all, where 14 did.)
        band: [14, 34],                  // metres of path from the nearest survivor at which its heap first shows, unseen
        // None sets out while the Gong-Beater walks within so many metres of the player and has not turned
        // its back on them (nor while its alarm rings): twice its light's length. Whoever stands in the
        // dark there until it has passed is not to be driven out into the light.
        fromGong: 28,
        patience: 4,                     // seconds it waits in the ground, with nobody it may take or no way to them, before it goes
        chase: 20,                       // seconds it digs after somebody at most: who runs is not caught
        // What shows while it digs: a heap of earth 1.5 times the one the dead rise from (metres
        // across), and behind it, every `trail.every` metres, loose earth that lies `trail.life` seconds.
        heap: 1.8, trail: { every: 0.6, across: 0.75, life: 2.6 },
        // The ground cracks in a ring of `ring` metres under its victim for `crack` seconds; the ring
        // stays where it opened. Whoever is `escape` metres from its middle when it closes is not held:
        // it comes up with nothing in its hands and stands open to fire for `exposed` seconds.
        //
        // crack: 1.0, was 0.7 in the design. The sum: a person begins to push the stick 0.35 s after the
        // ring is there; the body gets to 5.2 m a second at 55 m a second each second, which costs 0.25 m
        // of the way. In 0.7 s that is (0.7 - 0.35) x 5.2 - 0.25 = 1.57 m: nobody got out. In 1.0 s it is
        // (1.0 - 0.35) x 5.2 - 0.25 = 3.13 m, and the thumb has 0.12 s to spare for its way up the glass.
        ring: 1.2, crack: 1.0, escape: 2.5, exposed: 3,
        under: 1.0,                      // metres from its victim at which its heap has reached them, and the ring opens
        again: 1,                        // how often it digs once more after it came up with nothing
        hold: 8,                         // seconds it holds at most (its harm a second is its `damage` above)
        bite: 0.5,                       // seconds between two bites of that harm: every step of it would be a cry a step
        grip: 1.15,                      // metres before its victim's feet at which it stands while it holds: at the foot of their view
        // (Whoever is free kicks it off in rules.kickTime seconds from within rules.useRange.)
        victimMul: 0.5,                  // what a round of the one it holds counts against it
        stun: { within: 3, seconds: 2 }, // whatever bursts within `within` metres of it stuns it for so long, above the ground
        // The companions: how often one sees the ground crack under their own feet in time to run, and
        // after how long; a free one within `kick` metres of path goes and kicks, the others shoot. When it
        // still holds after `late` seconds (nobody was that near, and nobody had a line of fire that did not
        // pass the one it holds), the nearest within `come` metres goes as well.
        mates: { dodge: 0.5, after: 0.35, kick: 7, late: 1, come: 18 },
        // On the screen (src/hud.js): the arc stands on the side its heap comes from while it comes for the player,
        // from `from` metres on; while it holds them it stands only when the Mole is more than `aside` degrees off
        // the middle of the view. Degrees between two positions of the arc; metres nearer than which there is no side.
        hud: { from: 16, aside: 30, step: 3, near: 0.4 },
        up: 0.9, rise: 0.35, sink: 0.6, // how deep it stands when it is up (metres below the ground: it shows from the chest), and the seconds up and down
      },
      // The Gong-Beater walks a round with a lantern, one of the level's `rounds`, and wakes the street when it sees the player.
      gong: {
        count: 1,
        within: 60,                      // metres of the way before its round begins at which it is made, on a hidden part of it
        wait: 0.6,                       // seconds it stands at a corner of the round before it turns
        stroke: 2.4, heard: 60,          // a stroke of the gong every so many seconds, heard so many metres off
        // What it sees is what its lantern lights: so many metres ahead, and so many degrees to either
        // side. The light lies on the ground in that shape (src/campaign/special/gonglight.js), cut off
        // where a wall stands. It sees the player alone, on their feet: a companion in its light, or
        // somebody on the ground, sets nothing off.
        // sees: 14, was 18. A squad that waits for its moment gets past the three rounds unseen within 31, 37 and
        // 21 s, where it took 34, 52 and 30 (lintLevel, stats.rounds, the slowest start), and with `lead`
        // below in step with it the squad is ahead of the player again while they are near it.
        sees: 14, view: 40,
        // Seconds the player may stand in its light: it has stopped, turned and lifted its stick by then,
        // and the first stroke of the alarm falls. Out of the light before that, it goes on with its round.
        //
        // 1.2, was 0.8. The sum, as for the Mole's ring: who is seen begins to move 0.35 s later and gets
        // (0.8 - 0.35) x 5.2 - 0.25 = 2.1 m in what is left of 0.8 s, and 4.2 m in what is left of 1.2: from the
        // middle of the light to its edge 5 m before it. The newcomer was out in time in 8 of the 76 times they
        // stood in its light with 0.8, in 8 of 55 with 1.0 and in 42 of 181 with 1.2.
        notice: 1.2,
        turn: 1.2,                       // seconds it looks back to where a round came from that struck it
        // The alarm: `strokes` strokes `gap` seconds apart. Killed before the last of them has fallen it
        // has woken nobody. With the last every Stander within `wake` metres wakes, a tide starts (where
        // none runs, and no event holds), and `runners` runners come at once and again every `every`
        // seconds, `most` in all, until it is dead or the player is `far` metres off. It stands and beats
        // on, every `beat` seconds.
        alarm: { strokes: 3, gap: 0.6, wake: 35, beat: 1.2, runners: 3, every: 20, most: 6, far: 60 },
        // A round that strikes its body from the front half strikes the gong: it rings, and hurts nobody.
        // `rings` of them within `within` seconds are an alarm as well.
        brass: { rings: 3, within: 4 },
        // The companions keep out of its light until it has rung: `spare` metres and degrees more than
        // it lights, and nobody leads the player while it walks within `lead` metres of them (its light's
        // length and what they keep clear of it) and has not turned its back on them.
        // lead: 16, was 28 (what a companion is ahead on top): from 28 m on nobody was to be seen for most of
        // Old Street. While the player walked within 28 m of it a companion was in the picture in 30 % of
        // moments with 28, in all of Old Street in 38 % (without it: 73 %), and in 55 and 56 % with 20, on the
        // same 40 seeds; on 80 seeds in 52 and 57 % with 20 and in 67 and 66 % with 16 and the shorter light.
        squad: { spare: [2, 15], lead: 16 },
        // On the screen: a stroke's arc stands for `show` seconds, with one wave, two from `near[1]`
        // metres and three from `near[0]` (nearer than `at` metres it has no side and there is none).
        hud: { show: 1.1, near: [20, 40], at: 1.5, step: 3 },
      },
      // The Lamp-Snuffer runs from lamp to lamp of one zone and puts them out.
      snuffer: {
        count: 1,
        within: 30,                      // metres of the way before its zone's first lamp at which it may come, from a hidden place ahead
        band: [14, 34],                  // metres of path from the nearest survivor at which it is made
        reach: 1.2,                      // metres from a lamp post at which its hook reaches the lamp
        strike: 1.5,                     // seconds of a strike; the lamp is out when it lands
        lamps: 3,                        // lamps it puts out at most before it runs home; one that a hold has called (the bus's) puts out all of its zone
        // With so many lamps of a zone out the dark holds there: hidden places in it may be used from
        // director.spawn.darkBandMin metres instead of band[0]. A fuse box (the level's `fuses`)
        // lights them again: rules.fuseTime seconds at it, then one lamp every `relight` seconds.
        dark: 2, relight: 0.5,
        turn: 0.9,                       // radians a second at which the Standers of a lamp that went out turn to the nearest that burns
        tell: 45,                        // metres from the player within which it is told: a companion's line, the first-time line, the fuse box on the radar
      },
    },
    // The touch page's own numbers. tideMul: a tide's total is multiplied by it there. bracket: while the
    // gate is held and its loudspeaker plays, the loudspeaker's bracket is never smaller than this many CSS
    // pixels there, wide and high, and what the bracket encloses is what a shot finds (E-7; the hit is taken
    // on the screen: src/campaign/events.js). On a mouse page the bracket keeps hud.bracketMin and the
    // loudspeaker its box.
    touch: { tideMul: 1, bracket: 44 },
    // The test bots (src/campaign/bot.js). Switches for measuring, not numbers of the game; every one is 0 as
    // the game ships. speaker: 0, the bot leaves the gate's loudspeaker alone; above 0, it shoots it out once
    // the hold has run that many seconds. reaction and aimError: 0, every bot has its own (the mouse player's
    // are in its files, the phone player's in bot/thumbs.js); above 0, the bots that play with keys and mouse
    // notice a thing after `reaction` seconds and aim every shot with a spread of `aimError` radians, so that
    // the mouse player can be run with the phone player's two numbers and without its thumbs.
    // sleeperPatience is the one number here that is a habit's own and not 0: seconds a bot aims at
    // one sleeping Stander without a round leaving for it before it gives that one up for the try and
    // walks on (src/campaign/bot/careful.js; owner's decision I-4). 0: never, which is how the bots of
    // the prologue played: a run of one is held against those runs with it at 0.
    // clumsy: 1, and before a sheet it walks straight on into whoever stands there, as somebody does who does
    // not see that they are near (src/campaign/bot/film.js); chapter 1 has nothing it is read in.
    bot: { speaker: 0, reaction: 0, aimError: 0, sleeperPatience: 6, clumsy: 0 },
    // The play HUD of a run (src/campaign/guide.js, src/hud.js). Metres: within `straight` of the
    // goal's own thing (a chain, the control box) the objective's arrow points straight at it and
    // no longer along the way; a named place counts as reached `arrive` short of it, and as ahead
    // again only `back` farther back. Seconds: a notice of the loudspeaker stays `notice`, any
    // other toast of the mode as long as the wave game's; a refusal's word stays `refusal`; the
    // tide's arc stays for the warning's own seconds and `tideAfter` more; the notch a blow takes
    // out of the down bar is seen for `notch`. bracket: the loudspeaker's mark is drawn while the
    // loudspeaker is within `bracketWithin` metres, `bracketSize` metres across where it hangs,
    // and never smaller than `bracketMin` or larger than `bracketMax` CSS pixels.
    hud: {
      straight: 30, arrive: 4, back: 3,
      notice: 5, refusal: 1.6, tideAfter: 2, notch: 0.9,
      bracketWithin: 70, bracketSize: 1.5, bracketMin: 18, bracketMax: 64,
      // The mark on the goal's own thing (a chain, the control box, a thing on a table): shown
      // within `markWithin` metres, `markChain` and `markBox` metres over the ground (the chain's
      // loop, the box's button), `markThing` metres over what a thing to take lies on. edge: how far out from the middle of the screen the arrow to a loudspeaker that
      // is off the screen stands, as parts of half the width (`x`) and half the height (`y`);
      // upward it keeps `top` of the height under the screen's top edge (the objective, the
      // toasts and a touch page's gun strip are there);
      // `half` is half the arrow's own size in CSS pixels. On a touch page the width between the
      // thumbs' parts counts instead of `x`; on an upright one the arrow keeps over the
      // crosshair, at most `up` of half the height above it and never lower than `lift` (the
      // sine of the angle over the level) lets it. hint: seconds of play the mode's first-run
      // hint stays up, and hintGap: seconds after it before a first-time line may come (its
      // fade); hintLeast: seconds after which it gives way to a line that speaks of what stands before the
      // player now (src/campaign/coach.js, `backs`); unlock: seconds the new-weapon plate is up (its animation's length).
      markWithin: 40, markChain: 1.9, markBox: 1.6, markThing: 0.35,
      edge: { x: 0.8, y: 0.66, top: 0.35, half: 34, up: 0.3, lift: 0.5 },
      hint: 10, hintGap: 1, hintLeast: 5, unlock: 4.6,
    },
    // What a first run is told (src/campaign/coach.js). Seconds: a line stays up `show`, the next
    // comes no sooner than `gap` after it, and one that has waited `drop` since its occasion was
    // last there is dropped; `cap`: how long health must have stood at the cap; `least`: a line about
    // companions, whose moment can pass while it is up, goes with it, but no sooner than this. Metres: no line
    // comes up while an infected that is awake is within `fight`; the gate's control box counts
    // as in view within `gateBox`, the bus's door within `bus`. viewShare: the part of the view's width, from its middle, in
    // which a thing counts as in view.
    // `take`: a thing to take counts as near within these metres, whichever way the player looks.
    // The sleeper's line shows a sleeper (owner's decision E-8): one that sleeps within `sleeper`
    // metres, the middle of its body inside the middle `sleeperShare` of the view both ways (0.5:
    // the middle half), and nothing awake within `sleeperCalm` metres of the player.
    // `lift` (a run with companions): the line about lifting is said of a companion on the ground no
    // more than this many metres of path from the player: as far as the squad itself goes back for
    // one of its own (squad.placeBeyond less the 4 m of src/campaign/squadlife.js).
    coach: {
      show: 6, least: 2, gap: 4, drop: 20, fight: 4, cap: 3, gateBox: 20, bus: 26, take: 6, viewShare: 0.8,
      sleeper: 12, sleeperShare: 0.5, sleeperCalm: 15, lift: 26,
      mole: 20,
      gong: 45,                          // metres within which the Gong-Beater is in view while the line about it comes up
      backs: 8,                          // the same for one who watches the film, in the middle of the view
    },
    // How the mode sounds (src/campaign/sound.js; the cues and the beds themselves are in
    // src/audio.js). cueVoices: one-shot voices the mode's cues may hold at once (design 7.5: 4 of
    // 24, so that 8 stay free for the player's gun). cross: seconds a bed takes to cross over to
    // the next; lullFade: the same for the Lull, in which the drone fades; roomIn: for the first
    // bed of a run. warnAt: metres from the listener, toward the side the tide comes from, at
    // which its warning is placed. notice: the loudspeaker's: `lead` seconds from the first note
    // of its chime to its voice, which goes on for `seconds`. heart: seconds between beats while down, `slow` with a full bar and `fast` with
    // an empty one, and how loud a beat is at each end (soft, loud; 1 is the wave game's loudest);
    // first: seconds from the fall to the first beat. creak: seconds between metal creaks while
    // the director is in Dread. chainY, gateY, wakeY: metres above the ground at which a chain,
    // the gate's motor and a sleeper's throat sound; lampY: a street lamp's head, where it buzzes and breaks.
    // bus: the Route 13 bus. Its engine sounds `engine` metres before its middle, `y` over the
    // ground. While it runs it is made of pieces of `piece` seconds, each coming up in the last
    // `join` seconds of the one before; the first comes up `under` seconds after the engine
    // caught, in `rise` seconds, as the sound of the catch goes. fade: how the bus is lost once the
    // end screen is there (a time constant, in seconds).
    // dip: the lamps before a tide (src/campaign/omens.js): every burning lamp within `reach`
    // metres of the player dips once for each entry of `at`. An entry is the share of the
    // warning's seconds at which a dip begins; it lasts `width` of them, falls to `depth` of the
    // lamp's light in the first `fall` of its length and comes back in the last `rise` of it.
    sound: {
      cueVoices: 4, cross: 2, lullFade: 6, roomIn: 0.4, warnAt: 25, notice: { lead: 1.15, seconds: 6 },
      heart: { slow: 1.0, fast: 0.36, soft: 0.55, loud: 1, first: 0.7 },
      creak: [6, 13], chainY: 1.5, gateY: 0.6, wakeY: 1.4, lampY: 7,
      bus: { engine: 4.4, y: 1, piece: 40, join: 0.4, under: 2, rise: 1, fade: 0.6 },
      dip: { reach: 60, at: [0.1, 0.5], width: 0.24, depth: 0.3, fall: 0.2, rise: 0.4 },
      // The chapter before the sheet (src/campaign/filmsound.js). hornY, machineY, genY: the heights the loudspeaker,
      // the machine and the generator are heard from. sink: the share of its pitch and speed to which a failing film
      // sinks. shotAt: the second of the wolves' scene at which the old man's shot falls (as on the sheet). rise: s in
      // which the tune comes up when the chapter begins. lay: ms of a frame that go into writing the tapes, until they
      // are whole. machine, gen: metres within which each is heard. caught: s after the generator has caught until its
      // own sound follows. crickets: they come back `after` s of light, in `rise`, and are `inside` as loud under a
      // roof. crowd: they are heard to turn within `near` m on the road and `ground` before the sheet; at most `last`
      // of those within `reach` groan once more in the light, one every `every` s. leaves: a brush of maize at every
      // so many `metres` walked within `reach` m of a row, by whoever is faster than `speed`. breath: s before the same
      // one breathes at the player again. roll: s the storehouse's door is on its way up. cross: s from bed to bed.
      film: {
        hornY: 6.4, machineY: 1.2, genY: 0.7, sink: 0.7, shotAt: 5, rise: 1.6, lay: 2.5, machine: 24, gen: 95, caught: 1.3, cross: 1.2, roll: 0.9, breath: 6,
        crickets: { after: 1.6, rise: 2.8, inside: 0.25 },
        crowd: { near: 32, ground: 60, last: 4, reach: 36, every: 0.62 },
        leaves: { reach: 0.5, metres: [1.1, 2], speed: 1 },
      },
    },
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
