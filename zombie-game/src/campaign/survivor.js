// A part of a campaign run (src/campaign/index.js): the rules the player lives by on the road
// (design 6.1, 6.2). It wires the pure rules of src/campaign/survivors.js to the player's body:
//
//   health    regeneration stops at rules.regenCap (25) while a run is on
//   medicine  one box is carried. The heal control (input.state.heal: F, and the touch button a
//             later stage draws) held for box.time seconds gives box.heal health. Letting go
//             starts it again from nothing. It needs health below the most, and it never starts
//             by itself
//   down      a blow that would kill stops at 1 health and the player goes down: alive, crawling
//             (rules.crawlSpeed), the pistol only (src/weapons.js), the eye low (rules.downEye).
//             A bar runs out: rules.downBars, the first time, the second, every later time. A
//             hit taken while down costs rules.downHitCost seconds of it
//   alone     a downed player may use their own box, by the same hold, and stands with
//             rules.liftHealth. The gun that was in the hand is in the hand again (src/weapons.js)
//   dead      the bar is empty: the player dies, and the chapter has failed
//
// Health itself stays where it always was, in src/player.js: the rules work on a record that is
// brought up to date from the body at every step. What the mode sets on the player (regenCap,
// floor, crawlSpeed, downEye, downed) is given back in leave(), on every way out of a run.
//
// What leaves this part (src/events.js): 'campaign:down', 'campaign:downhit', 'campaign:stand',
// 'campaign:dead', 'campaign:heal'; snapshot(), which campaign.snapshot() carries as `survivor`;
// and at the end of a run `downs` in its result. Nothing is drawn or sounded here.
import { CONFIG } from '../config.js';
import { createSurvivorRules } from './survivors.js';

/**
 * @param {object} ctx   the shared context (events, player, weapons, input)
 * @param {object} host  the frame of the run (src/campaign/index.js)
 * @returns the part {name: 'survivor', enter, leave, step, end, snapshot} and, for the parts that
 *   work with it:
 *     boxes        medicine boxes carried now;  carry: the most that can be
 *     takeBox()    one more box, if there is room: true when it was taken
 *     down         true while the player is on the ground
 *     downs        times the player went down in this run (the result's count)
 *     store()      what a checkpoint keeps of the survivors: [{id, health, downs, boxes, dead}]
 */
export function createSurvivor(ctx, host) {
  const R = CONFIG.campaign.rules;
  const rules = createSurvivorRules(R);
  const events = ctx.events;
  const player = ctx.player;
  const me = rules.makeSurvivor({ id: 'human', human: true });
  const list = [me];

  let on = false;               // a run is on: the player's fields are the mode's
  let downs = 0;                // times down in this run
  let lastDown = null;          // the last going down: {count, time, bar, zone, metres, state}
  let healing = false;          // the heal control is held and a box is being used
  let progress = 0;             // 0 to 1 of that hold
  let refused = false;          // the control is held and there is nothing to use: said once
  let dead = false;             // the bar has run out
  let ending = false;           // the death in progress is this part's own

  const director = () => {
    const road = host.part('road');
    return road && road.director ? (road.director.resting ? 'rest' : road.director.state) : null;
  };

  /** The record follows the body: regeneration and blows happen in src/player.js. */
  function mirror() {
    me.x = player.pos.x;
    me.z = player.pos.z;
    me.yaw = player.yaw;
    me.health = player.health;
    me.maxHealth = player.maxHealth;
  }

  /**
   * player.floor: called by the player's damage() for the blow that is cut short at 1 health and
   * for every blow after it. The first puts the player down; the later ones cost bar.
   */
  function floor() {
    if (!on || dead) return;
    mirror();
    if (!me.down) {
      if (!rules.goDown(me)) return;
      player.downed = true;
      downs += 1;
      healing = false;
      progress = 0;
      const run = host.run;
      lastDown = { count: downs, time: run.time, bar: me.bar, zone: run.zone, metres: run.metres, state: director() };
      events.emit('campaign:down', { ...lastDown, x: player.pos.x, z: player.pos.z, boxes: me.boxes });
    } else {
      const cost = rules.hitWhileDown(me);
      events.emit('campaign:downhit', { cost, bar: me.bar });
    }
  }

  function enter() {
    on = true;
    downs = 0;
    lastDown = null;
    healing = false;
    progress = 0;
    refused = false;
    dead = false;
    ending = false;
    Object.assign(me, rules.makeSurvivor({ id: 'human', human: true }));
    // A start at a checkpoint: what was carried there, on the feet, with at least liftHealth.
    const checkpoint = host.part('checkpoint');
    const resume = checkpoint ? checkpoint.resume : null;
    if (resume) {
      rules.restore(list, resume.survivors);
      player.health = me.health;
      if (ctx.weapons && typeof ctx.weapons.restore === 'function') ctx.weapons.restore(resume.weapons);
      downs = resume.tally ? resume.tally.downs : 0;
    }
    player.regenCap = R.regenCap;
    player.floor = floor;
    player.crawlSpeed = R.crawlSpeed;
    player.downEye = R.downEye;
    player.downed = false;
    mirror();
  }

  /** Every way out of a run comes through here: the player is the wave game's again. */
  function leave() {
    on = false;
    healing = false;
    progress = 0;
    const P = ctx.config.player;
    player.regenCap = P.regenCap;
    player.floor = null;
    player.crawlSpeed = 0;
    player.downEye = 0;
    player.downed = false;
  }

  function cancel() {
    if (!healing) return;
    healing = false;
    progress = 0;
    rules.stop(me);
    events.emit('campaign:heal', { phase: 'cancel' });
  }

  /** The box has been used: the record has its health already, the body gets it now. */
  function used(result) {
    healing = false;
    progress = 0;
    refused = true;             // the control is still held: that asks for nothing more until it is let go
    const before = player.health;
    if (result.stood) player.downed = false;
    // Through the player's own heal(), so that whoever shows or sounds a heal hears of it.
    if (me.health > before) player.heal(me.health - before);
    mirror();
    if (result.stood) events.emit('campaign:stand', { health: player.health, by: 'box', boxes: me.boxes, time: host.run.time });
    events.emit('campaign:heal', { phase: 'done', healed: player.health - before, health: player.health, stood: result.stood, boxes: me.boxes, bar: result.bar });
  }

  function medicine(dt) {
    const held = !!(ctx.input && ctx.input.state && ctx.input.state.heal) && player.alive;
    if (!held) { cancel(); refused = false; return; }
    const hold = rules.work(me, 'box', list, dt);
    if (!hold.target) {
      // Nothing to use, or nothing to heal: said once for each press, for whoever shows it.
      cancel();
      if (!refused) {
        refused = true;
        events.emit('campaign:heal', { phase: 'refused', why: me.boxes <= 0 ? 'none' : 'full' });
      }
      return;
    }
    if (!healing) {
      healing = true;
      events.emit('campaign:heal', { phase: 'start', seconds: R.box.time, down: me.down });
    }
    progress = hold.progress;
    if (hold.done && hold.result) used(hold.result);
  }

  /** The bar is empty. The body dies as any body does, and the chapter has failed. */
  function die() {
    dead = true;
    ending = true;
    events.emit('campaign:dead', { time: host.run.time, downs, zone: host.run.zone, metres: host.run.metres, state: lastDown ? lastDown.state : null });
    player.floor = null;
    player.damage(player.health + 1, null, 'bar');
    ending = false;
    host.fail();
  }

  function step(dt) {
    if (!on || dead) return;
    mirror();
    // The medicine before the bar: a hold that ends in this step stands the player up.
    medicine(dt);
    if (me.down && rules.update(dt, list).length > 0) die();
  }

  // With the floor in place nothing else kills in a run; if something does (a rule to come, a
  // tool), a dead player has failed the chapter all the same. The death comes out of the middle
  // of somebody's step, so the frame ends the run at the start of the next.
  events.on('player:died', () => {
    if (host.playing && !ending) host.endAtNextStep('failed');
  });

  function end(result) {
    result.downs = downs;
  }

  function snapshot() {
    return {
      health: player.health, regenCap: player.regenCap, down: me.down, dead,
      bar: me.down ? me.bar : 0, barMax: me.down ? me.barMax : 0, nextBar: rules.barFor(me.downs),
      downs, boxes: me.boxes, carry: me.carry,
      healing, heal: progress, lastDown: lastDown ? { ...lastDown } : null,
    };
  }

  return {
    name: 'survivor',
    enter, leave, step, end, snapshot,
    takeBox: () => rules.takeBox(me),
    store: () => { mirror(); return rules.store(list); },
    get boxes() { return me.boxes; },
    get carry() { return me.carry; },
    get down() { return me.down; },
    get downs() { return downs; },
  };
}
