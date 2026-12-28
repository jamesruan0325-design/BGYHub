// Infected that think for themselves: the seam between the horde (src/zombies.js) and a game mode
// that brings creatures of its own (the journey's three: src/campaign/special/).
//
// The horde knows its six types and nothing about anybody else's. A definition that carries
// `brain: '<id>'` is thought for by `ctx.zombieBrains[id].think(z, dt, tools)`: once a step, in the
// place of the horde's own thinking, while it lives. Everything else about it stays the horde's:
// its body, its figure, its health, what a round and a blast do to it, how it falls. The wave game
// registers no brain and makes nobody who has one: no line of this seam runs in it.
//
//   ctx.zombieBrains = {
//     [id]: {
//       think(z, dt, tools)         required. What it does in this step (see the tools below).
//       harm?(z, amount, info)      what a blow is to take from it: the number that is returned is
//                                   what counts (0: nothing). info is what damage() was given:
//                                   {source: 'bullet' | 'squad' | 'explosion', headshot, point, dir,
//                                   weaponId, who?} (who: the companion whose round it was).
//     },
//   }
//
// A creature with a brain hunts nobody by itself (`prey` stays -1), is not staggered by a blow
// (its definition says staggerChance 0; what stuns it is its brain's to say), never re-emerges,
// and draws no number of the run's random stream: it is made with a stream of its own (the option
// `rng` of spawn()) and everything about it comes from that, so that whether it is there moves no
// other draw of the run.
//
// ---- the mind of one: z.mind -----------------------------------------------------------------
//
// The record of a zombie carries `mind`: null for every zombie of the horde's own, and for one
// with a brain an object made with it:
//
//   id       whose brain
//   own      {}: the brain's own notes, whatever it likes. Nobody else reads or writes it
//   depth    metres it stands below the ground (0: on it). Only the tools change it
//   under    true while nothing of it is above the ground. Nothing hits it, nobody sees it,
//            no barrel and no eye follows it, and the radar shows it only while its heap travels
//   shy      true while companions are to leave it alone: they do not aim at it, and hold back a
//            round that would strike it (the definition's `shy` at first)
//   apart    true while the director does not count it among the awake (`apart` at first)
//   heap     metres across the heap of earth that travels above it (0: none)
//   leaving  it goes at the end of this step: no body, no event
//
// The definition's flags `noAutoFire`, `shy` and `apart`, and the state of being under the ground,
// are each asked in one place, the four questions at the end of this file. Whoever walks the
// horde's list asks them there.
//
// ---- the tools -------------------------------------------------------------------------------
//
// One object, the same for every brain and every step. Each call names the zombie it is for. What
// steers holds for one step: a brain says anew every step where to.
//
//   along(z, field, speed)      walk down a path field (src/nav.js: sampleDir, distanceTo) at `speed`
//                               metres a second. Returns the metres of the way that are left,
//                               Infinity (and no step) where the field knows no way
//   toward(z, x, zz, speed)     walk straight at a place. Returns the metres to it
//   face(z, x, zz)              turn toward a place without walking. Returns the radians left to turn
//   quick(z, turn, accel)       in this step it turns `turn` times and gets going `accel` times as
//                               fast as its figure does by itself
//   place(z, x, zz, yaw?)       put it somewhere at once (nobody sees that of one that is under)
//   sink(z, depth, seconds)     go down or come up to `depth` metres below the ground in `seconds`
//                               (0: at once). Called again with the same depth it goes on as it was.
//                               Returns the metres still to go
//   whole(z)                    the depth at which nothing of it is above the ground
//   heap(z, across)             the travelling heap above it, metres across (0: none), until said anew
//   mound(x, zz, across, life)  a small heap of loose earth that stays there for `life` seconds
//   dust(x, zz, size)           a puff of dry earth
//   act(z, name, wind, strike?, recover?)
//                               play one of its figure's own motions (RIGS[type].acts in
//                               src/zombies.js): `wind` seconds to the moment it lands (Infinity:
//                               held until rest()), then the stroke and the way back
//   rest(z)                     let go of the motion
//   landed(z)                   true in the one step in which the motion lands
//   acting(z)                   the name of the motion that is on, or null
//   shy(z, on), apart(z, on)    see the mind
//   leave(z)                    it goes at the end of this step: no body, no event
//   draw(z)                     a number of its own random stream, 0 to 1
//
// In the ground deeper than its knees it stands in nobody's way and nothing stands in its way: it
// is moved by its brain alone, through whatever is there. What it may dig under is the brain's to
// know. On the ground it walks into walls, props and bodies like any other.
//
// Pure: no three.js and no DOM.

/** The whole of it is under the ground: nothing hits it and nobody sees it. */
export function isUnder(z) {
  return !!z.mind && z.mind.under;
}

/** Companions leave it alone: they do not aim at it, and no round of theirs is to strike it. */
export function isShy(z) {
  return !!z.mind && (z.mind.shy || z.mind.under);
}

/** The director does not count it among the awake. */
export function isApart(z) {
  return !!z.mind && z.mind.apart;
}

/** The touch page's auto-fire never fires at it: that shot is the thumb's. */
export function sparesTrigger(z) {
  return !!z.def && z.def.noAutoFire === true;
}
