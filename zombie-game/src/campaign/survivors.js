// The rules of staying alive in a campaign chapter: the health floor and going down, the bar
// that runs out on the ground, the lift, the medicine box, being alone, dying, and when the
// chapter is lost. Pure logic (no three.js, no DOM). It owns no body and no player object: it
// works on plain survivor records, and every call answers with what changed, so that whoever
// calls it can move a body, play a sound or write a checkpoint.
//
// Written for a list of survivors: the human first, then the teammates. Milestone 1 has a list
// of one, and the rules are the same.
//
// A survivor record (makeSurvivor gives one; the game may keep more fields on it):
//
//   id, human        who it is; `human` is true for the player
//   x, z, yaw        where it stands and where it aims (yaw as src/player.js has it: 0 looks along -Z)
//   health, maxHealth
//   down, dead       down: on the ground with the bar running (alive, and the pistol still works)
//   downs            times gone down that still count: it picks the bar (0: the first, the longest;
//                    from the last bar on a medicine box counts back from the last bar)
//   bar, barMax      seconds left on the ground, and what the bar started with
//   boxes, carry     medicine boxes carried, and the most it can carry
//   act              null, or the action in work: {kind: 'lift' | 'box', target, t}

/**
 * @param {object} cfg  CONFIG.campaign.rules
 * @returns the rules, every one a function of plain records:
 *
 *   makeSurvivor(fields) -> record
 *   hurt(s, amount) -> {dealt, down, cost}      damage with the floor: health stops at 1 and the
 *                                               survivor goes down; a hit while down costs bar time
 *   goDown(s) -> boolean                        for a body whose health is kept elsewhere (the player)
 *   hitWhileDown(s) -> seconds taken off the bar
 *   update(dt, list) -> [{kind: 'dead', survivor}]   runs the bars; an empty bar is death
 *   failed(list) -> null | 'dead' | 'allDown'   the chapter is lost: the human is dead, or all of a squad are down at once
 *   alone(s, list) -> boolean                   every other survivor is down or dead (or there is none)
 *   canLift(by, s) -> boolean;  lift(by, s) -> boolean     the lifted stands with liftHealth
 *   canTreat(by, s) -> boolean                  `by` could use a box on `s`, somebody else, now
 *   boxTarget(by, list) -> record | null        whom a box used by `by` would heal now: a friend worse off than they are, under the aim, or themselves
 *   useBox(by, list, target?) -> null | {target, healed, stood, bar}   on `target`, or on whom boxTarget says
 *   heldFor(by) -> record | null                whom the box is being held for (work, 'box'), while they can take it
 *   work(by, kind, list, dt, target?) -> {kind, target, progress, done, result}   a held action, 3 s;
 *                                               a box goes to the one its hold began for
 *   stop(by)                                    the hold was let go (or the game paused): from zero again
 *   takeBox(s) -> boolean                       picks a box up if there is room
 *   shelter(list)                               a shelter gives every bar back whole: the next fall is the first
 *   store(list) -> plain data for a checkpoint;  restore(list, data, least?) -> list
 */
export function createSurvivorRules(cfg) {
  const B = cfg.box;
  const cosCone = Math.cos((B.friendCone * Math.PI) / 180);

  function makeSurvivor(fields = {}) {
    return {
      id: 'human', human: true, x: 0, z: 0, yaw: 0,
      health: 100, maxHealth: 100,
      down: false, dead: false, downs: 0, bar: 0, barMax: 0,
      boxes: 0, carry: B.carry, act: null,
      ...fields,
    };
  }

  /** The bar a survivor gets who goes down now: the first, the second, the third and every later one. */
  function barFor(downs) {
    return cfg.downBars[Math.min(Math.max(0, downs), cfg.downBars.length - 1)];
  }

  function goDown(s) {
    if (s.dead || s.down) return false;
    s.down = true;
    s.health = 1;
    s.barMax = barFor(s.downs);
    s.bar = s.barMax;
    s.downs += 1;
    s.act = null;
    return true;
  }

  function hitWhileDown(s) {
    if (s.dead || !s.down) return 0;
    const cost = Math.min(s.bar, cfg.downHitCost);
    s.bar -= cost;
    return cost;
  }

  function hurt(s, amount) {
    if (s.dead || !(amount > 0)) return { dealt: 0, down: false, cost: 0 };
    if (s.down) return { dealt: 0, down: false, cost: hitWhileDown(s) };
    const before = s.health;
    s.health = Math.max(1, s.health - amount);
    const down = s.health <= 1 && goDown(s);
    return { dealt: before - s.health, down, cost: 0 };
  }

  function update(dt, list) {
    const changes = [];
    if (!(dt > 0)) return changes;
    for (const s of list) {
      if (s.dead || !s.down) continue;
      s.bar -= dt;
      if (s.bar > 0) continue;
      s.bar = 0;
      s.down = false;
      s.dead = true;
      s.health = 0;
      s.act = null;
      changes.push({ kind: 'dead', survivor: s });
    }
    return changes;
  }

  function failed(list) {
    const human = list.find((s) => s.human) || list[0];
    if (!human || human.dead) return 'dead';
    // One survivor down is not the end: the bar runs and the pistol works. A whole squad on the
    // ground at once has nobody left to lift anybody.
    if (list.length > 1 && list.every((s) => s.down)) return 'allDown';
    return null;
  }

  function alone(s, list) {
    for (const other of list) if (other !== s && !other.down && !other.dead) return false;
    return true;
  }

  const inReach = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= cfg.useRange;

  function canLift(by, s) {
    return by !== s && !by.dead && !by.down && s.down && !s.dead && inReach(by, s);
  }

  function lift(by, s) {
    if (!canLift(by, s)) return false;
    s.down = false;
    s.bar = 0;
    s.health = cfg.liftHealth;
    return true;
  }

  /**
   * May `by` use a box on `s`, somebody else: with a box in hand and on their feet, on one who is
   * hurt (under box.friendBelow health; whoever lies on the ground is) and within reach?
   */
  function canTreat(by, s) {
    return s !== by && !by.dead && !by.down && by.boxes > 0 && !s.dead && s.health < B.friendBelow && inReach(by, s);
  }

  function boxTarget(by, list) {
    if (by.dead || by.boxes <= 0) return null;
    // On the ground a box is for nobody, unless there is nobody left to do the lifting.
    if (by.down) return alone(by, list) ? by : null;
    // A friend who needs it more than the one who holds it, close and under the aim, comes first;
    // the prompt names them. (Not one who is better off: players at 15 and 16 health lost
    // their box to a friend who had more and stood in the way.)
    const aimX = -Math.sin(by.yaw);
    const aimZ = -Math.cos(by.yaw);
    let friend = null;
    let best = -Infinity;
    for (const s of list) {
      if (!canTreat(by, s) || !(s.health < by.health)) continue;
      const dx = s.x - by.x;
      const dz = s.z - by.z;
      const d = Math.hypot(dx, dz);
      const along = d > 1e-6 ? (dx * aimX + dz * aimZ) / d : 1;
      if (along < cosCone - 1e-9 || along <= best) continue;
      best = along;
      friend = s;
    }
    if (friend) return friend;
    return by.health < by.maxHealth ? by : null;
  }

  function useBox(by, list, target = boxTarget(by, list)) {
    if (!target) return null;
    by.boxes -= 1;
    const before = target.health;
    let stood = false;
    if (target.down) {
      stood = true;
      target.down = false;
      target.bar = 0;
      // One's own box, used on the ground with nobody near, only puts one back on one's feet.
      target.health = target === by ? cfg.liftHealth : Math.min(target.maxHealth, target.health + B.heal);
    } else {
      target.health = Math.min(target.maxHealth, target.health + B.heal);
    }
    // The box also gives one step of the bar back: the next time down is a longer one again
    // (12 to 25, 25 to 40). The step is taken from the bar that would come next, not from the
    // count of falls: after the third fall and every later one the next bar is the last, and a
    // box makes it the one before the last.
    // Not one's own box used on the ground: there it stands in for the lift that nobody is left
    // to give, and a lift gives no step back. (With a step back there too, a survivor who is
    // alone would only ever see the first bar: every way to their feet would reset it.)
    if (!(stood && target === by)) target.downs = Math.max(0, Math.min(target.downs, cfg.downBars.length - 1) - 1);
    return { target, healed: target.health - before, stood, bar: barFor(target.downs) };
  }

  function stop(by) {
    by.act = null;
  }

  /**
   * Whom the box in the hand is being held for, while they can still take it: a hold that has begun
   * is theirs until it is done or let go, whoever steps under the aim meanwhile. (In a fight
   * everybody is hurt and close: asked anew in every step, the ring of a player at 20 health
   * emptied each time a companion crossed their view.) null: nobody, and boxTarget says who.
   */
  function heldFor(by) {
    const s = by.act && by.act.kind === 'box' && by.boxes > 0 && !by.down ? by.act.target : null;
    if (!s || s.dead) return null;
    if (s === by) return s.health < s.maxHealth ? s : null;
    return canTreat(by, s) ? s : null;
  }

  function work(by, kind, list, dt, wanted) {
    const target = kind === 'lift' ? wanted : heldFor(by) || boxTarget(by, list);
    const able = kind === 'lift' ? !!target && canLift(by, target) : !!target;
    if (!able) {
      by.act = null;
      return { kind, target: null, progress: 0, done: false, result: null };
    }
    // Another action, or another survivor under it: the hold starts again.
    if (!by.act || by.act.kind !== kind || by.act.target !== target) by.act = { kind, target, t: 0 };
    const need = kind === 'lift' ? cfg.liftTime : B.time;
    by.act.t += dt > 0 ? dt : 0;
    if (by.act.t < need) return { kind, target, progress: by.act.t / need, done: false, result: null };
    by.act = null;
    const result = kind === 'lift' ? lift(by, target) : useBox(by, list, target);
    return { kind, target, progress: 1, done: true, result };
  }

  function takeBox(s) {
    if (s.dead || s.boxes >= s.carry) return false;
    s.boxes += 1;
    return true;
  }

  /**
   * A shelter was reached: everybody's count of falls starts again, so that whoever goes down
   * next has the first and longest bar. Nobody is stood up by it, no health is given, and a bar
   * that runs at that moment runs on as it is. (The dead who return there are the caller's: they
   * need a body and a place, src/campaign/squadlife.js, back().)
   */
  function shelter(list) {
    for (const s of list) s.downs = 0;
  }

  /** What a checkpoint keeps of each survivor (design 6.6): plain numbers and flags. */
  function store(list) {
    return list.map((s) => ({ id: s.id, health: Math.round(s.health), downs: s.downs, boxes: s.boxes, dead: !!s.dead }));
  }

  /**
   * A run starts again at a checkpoint with what was carried there: everybody is on their feet,
   * also who was on the ground when it was written, with at least `least` health
   * (cfg.resumeHealth unless the caller says otherwise: the chapter's start gives all there is),
   * and the dead are back. `downs`, which picks the next bar, is as it was stored.
   */
  function restore(list, data, least = cfg.resumeHealth) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const d = (data && (data.find((r) => r && r.id === s.id) || data[i])) || {};
      const health = Number.isFinite(d.health) ? d.health : s.maxHealth;
      s.health = Math.min(s.maxHealth, Math.max(least, health));
      s.downs = Number.isFinite(d.downs) ? Math.max(0, Math.floor(d.downs)) : 0;
      s.boxes = Number.isFinite(d.boxes) ? Math.min(s.carry, Math.max(0, Math.floor(d.boxes))) : 0;
      s.dead = false;
      s.down = false;
      s.bar = 0;
      s.barMax = 0;
      s.act = null;
    }
    return list;
  }

  return {
    makeSurvivor, barFor, hurt, goDown, hitWhileDown, update, failed, alone,
    canLift, lift, canTreat, boxTarget, useBox, heldFor, work, stop, takeBox, shelter, store, restore,
  };
}
