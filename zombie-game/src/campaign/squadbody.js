// A companion's body (design 4.2): a second instance of the player's own body, createPlayer of
// src/player.js, over a stand-in context. It walks, sprints, slides along walls, is pushed by
// the horde and shoved by a blow exactly as the player's body is, because it is the same code
// with the same numbers (CONFIG.player); and it has what the infected need of a body: pos, vel,
// radius, alive, onGround, downed, health, damage(), knockback().
//
// What createPlayer reads of its context, and what an instance made here is given:
//
//   config    the game's own                      the same walking and collision numbers
//   events    a bus that tells nobody             'player:hurt', 'player:died', 'player:heal',
//             (emit does nothing, on keeps        'player:step', 'player:jump' and 'player:land'
//             no listener)                        of a companion are heard by no HUD and no sound;
//                                                 and a blast or a blow to the player shakes no
//                                                 view but the player's
//   camera    a record of its own that takes      the page's camera is the player's alone: no
//             every write and shows nothing       position, turn or field of view of it is touched
//   input     a record of its own: `state` is     the page's input device is the player's alone;
//             what the squad's steering writes    nothing reads a key, a pointer or a touch
//             (moveX, moveY, sprint)
//   weapons   none                                no sights raised: full speed, no zoom
//   debug     none                                the tools' switch that spares the player spares
//                                                 nobody else
//   world,    the page's own, looked up at each   the colliders and bounds of the chapter being
//   zombies   use                                 played, and the horde
//
// Nothing here creates a three.js object with an id (a vector has none), so the page's random
// stream is where the wave game leaves it; and nothing is made before a run asks for a squad.
import { CONFIG } from '../config.js';
import { createPlayer } from '../player.js';

/** A bus on which nothing is heard and to which nobody listens. */
const MUTE = Object.freeze({ on() { return () => {}; }, off() {}, emit() {} });

/** What steers a body: the fields of the input's frame state that createPlayer reads. */
function createDrive() {
  return { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, ads: false, jumpPressed: false };
}

/**
 * The context a companion's body lives in (see the table above).
 * @param {object} ctx    the page's shared context
 * @param {object} drive  the frame state its steering writes
 */
export function standInContext(ctx, drive) {
  // A view nobody looks through. `aspect` 0: the body never works out a field of view for it.
  const camera = {
    aspect: 0, fov: 0,
    rotation: { order: 'YXZ', set() {} },
    position: { set() {} },
    updateProjectionMatrix() {},
  };
  return {
    config: ctx.config,
    events: MUTE,
    camera,
    input: { state: drive },
    weapons: null,
    debug: null,
    state: null,
    get world() { return ctx.world; },
    get zombies() { return ctx.zombies; },
  };
}

/**
 * @param {object} ctx  the page's shared context
 * @param {{id: string, slot: string}} who  the companion (COMPANIONS of src/campaign/squad.js)
 * @returns the body: everything createPlayer returns, and
 *   id, slot    who it is and the slot it keeps now
 *   drive       the frame state its steering writes: {moveX, moveY, sprint, ...}; (moveX, moveY)
 *               is in the frame of its own `yaw`, as a player's keys are
 *   damage()    while CONFIG.campaign.squad.armed is false (0) a blow does nothing and answers
 *               0; armed, it is the body's own (the player's rules of health) with
 *               rules.teammateDamageMul of the amount: whatever reaches a companion comes from
 *               an infected (a blow, a glob, a burst), and a companion takes a part of it
 *   guard       null, or () => number: a further share of a blow it takes just now (1: all of
 *               it); a companion who is lifting somebody takes less (rules.lift.guard)
 *   spared      seconds left in which nothing harms it (it has just been lifted)
 *   struck      null, or (dealt, from, kind) => void: called for every blow that took health
 */
export function createBody(ctx, who) {
  const drive = createDrive();
  const body = createPlayer(standInContext(ctx, drive));
  const hurt = body.damage;
  body.id = who.id;
  body.slot = who.slot;
  body.drive = drive;
  body.spared = 0;
  body.guard = null;
  body.struck = null;
  body.damage = (amount, from, kind) => {
    if (!CONFIG.campaign.squad.armed || body.spared > 0) return 0;
    const dealt = hurt(amount * CONFIG.campaign.rules.teammateDamageMul * (body.guard ? body.guard() : 1), from, kind);
    if (dealt > 0 && body.struck) body.struck(dealt, from, kind);
    return dealt;
  };
  return body;
}
