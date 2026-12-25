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
      ammoFraction: 0.35, teammateDamageMul: 0.5,
    },
    // The director (src/campaign/pacing.js). The solo numbers were tuned on this chapter with the
    // test bots (design stage 1.8; report c-tune): the phone player on the touch page, the mouse
    // player on the desktop page, low preset, pixel ratio 1.5. "Choosing" is seeds 101 to 120,
    // 20 runs a bot; "confirming" is seeds 201 to 240 for the phone player and 201 to 220 for
    // the mouse player, run once on the numbers below. A rate comes with its standard error.
    // Confirming, the numbers below: the phone player arrived without a retry in 62.5 % ± 7.7
    // (25 of 40) and with up to 3 retries in 20 of 20 (seeds 201 to 220); the mouse player in
    // 85 % ± 8 (17 of 20). Tides that lift strain by 20: 84 % ± 4 (70 of 83) and 78 % ± 9
    // (18 of 23); tides of which nobody came within 3 m of the player: 10 % ± 3 and 13 % ± 7.
    // The squad's numbers are still the start values of design 7.7.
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
      tide:  { solo: { base: 10, perProgress: 7, pulse: 4 }, squad: { base: 18, perProgress: 8, pulse: 6 },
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
      standers: { share: 0.6, runners: 0.1, create: 80, skip: 45, max: 10,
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
      gate: { steps: 4, stepTime: 15, stepWidth: 2, passFrom: 2, noticeEvery: 15, bridgeShare: 0.7, slide: 1.5,
              solo: { awake: [5, 8], refill: 3, notice: 2, runners: 0.35 }, squad: { awake: [10, 16], refill: 4, notice: 3, runners: 0.35 },
              speaker: { health: 60, saves: 15, touchLeast: 20 }, bruteAtStep: 4 },
      bus:  { seat: 5, tries: [5, 25, 45, 65, 85], open: 88, awake: [8, 16], refill: 4, perTry: 4, bruteAtTry: 4, leaveAfter: 2 },
    },
    squad: {
      slots: { side: 1.7, back: 2.0, rear: 3.4, point: 4 }, keep: 0.9, lane: { angle: 12, length: 10 },
      sprintBeyond: 12, placeBeyond: 30, placeAfter: 4, placeBand: [8, 14],
      reaction: 0.35, hit: [[8, 0.75], [20, 0.5], [35, 0.25]], leaveAim: 12, backArc: 90, close: 3,
      guns: { smg:     { damage: 9, interval: 0.1, burst: [3, 5], rest: [0.4, 0.8], mag: 30, reload: 2.0 },
              rifle:   { damage: 34, interval: 1.0, mag: 10, reload: 2.2 },
              shotgun: { damage: [70, 25], range: [6, 12], interval: 1.0, mag: 6, reload: 2.6 } },
      liftClear: 6, liftFriendDelay: 2, giveBelow: 40, giveClear: 8, selfBelow: 30, fetchWithin: 6,
      lines: { every: 4, repeat: 30, uprightMax: 2 }, sound: { gain: 0.6, voicesEach: 2 },
    },
    // The campaign's own infected (milestone 3). The six types above keep their numbers.
    zombies: {
      tunneler: { health: 180, speed: 6.0, ring: 1.2, tell: 0.7, escape: 2.5, exposed: 3, hold: 8, damage: 6,
                  victimMul: 0.5, kick: 1, stun: { within: 3, time: 2 }, max: 3 },
      gong:     { health: 120, speed: 1.4, strokeEvery: 2.4, heard: 60, sees: 18, noAutoFire: true,
                  alarm: { strokes: 3, gap: 0.6, wake: 35, runners: 6, every: 20 }, brass: { rings: 3, within: 4 } },
      snuffer:  { health: 90, speed: 6.5, strike: 1.5, lamps: 3, darkAt: 2 },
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
    bot: { speaker: 0, reaction: 0, aimError: 0 },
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
      // fade); unlock: seconds the new-weapon plate is up (its animation's length).
      markWithin: 40, markChain: 1.9, markBox: 1.6, markThing: 0.35,
      edge: { x: 0.8, y: 0.66, top: 0.35, half: 34, up: 0.3, lift: 0.5 },
      hint: 10, hintGap: 1, unlock: 4.6,
    },
    // What a first run is told (src/campaign/coach.js). Seconds: a line stays up `show`, the next
    // comes no sooner than `gap` after it, and one that has waited `drop` since its occasion was
    // last there is dropped; `cap`: how long health must have stood at the cap. Metres: no line
    // comes up while an infected that is awake is within `fight`; the gate's control box counts
    // as in view within `gateBox`. viewShare: the part of the view's width, from its middle, in
    // which a thing counts as in view.
    // `take`: a thing to take counts as near within these metres, whichever way the player looks.
    // The sleeper's line shows a sleeper (owner's decision E-8): one that sleeps within `sleeper`
    // metres, the middle of its body inside the middle `sleeperShare` of the view both ways (0.5:
    // the middle half), and nothing awake within `sleeperCalm` metres of the player.
    coach: {
      show: 6, gap: 4, drop: 20, fight: 4, cap: 3, gateBox: 20, take: 6, viewShare: 0.8,
      sleeper: 12, sleeperShare: 0.5, sleeperCalm: 15,
    },
    // The screens of the mode (src/hud.js, src/main.js). endView: where the finished screen of a
    // chapter looks from and at, each [x, y, z] in the chapter's own metres; the view sways `sway`
    // metres to either side once in `period` seconds, with a field of view of `fov` degrees.
    // c1: from the forecourt at the waiting hall's front, the shutter down under its sign.
    screens: {
      endView: { c1: { eye: [-7.5, 3.4, -251.5], look: [1.5, 3.1, -270], sway: 1.2, period: 26, fov: 62 } },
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
    // the gate's motor and a sleeper's throat sound.
    // dip: the lamps before a tide (src/campaign/omens.js): every burning lamp within `reach`
    // metres of the player dips once for each entry of `at`. An entry is the share of the
    // warning's seconds at which a dip begins; it lasts `width` of them, falls to `depth` of the
    // lamp's light in the first `fall` of its length and comes back in the last `rise` of it.
    sound: {
      cueVoices: 4, cross: 2, lullFade: 6, roomIn: 0.4, warnAt: 25, notice: { lead: 1.15, seconds: 6 },
      heart: { slow: 1.0, fast: 0.36, soft: 0.55, loud: 1, first: 0.7 },
      creak: [6, 13], chainY: 1.5, gateY: 0.6, wakeY: 1.4,
      dip: { reach: 60, at: [0.1, 0.5], width: 0.24, depth: 0.3, fall: 0.2, rise: 0.4 },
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
