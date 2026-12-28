// What a companion does (design 4.3): one thing in every step, named by the first rule of an
// ordered list that has an answer. The squad's part (src/campaign/squad.js) asks once a step for
// each companion and acts on the name: it is what `doing` in the squad's snapshot begins from.
//
// A RULE is {name, decide}: decide(facts) returns the name of what the companion does, or null
// when the rule has nothing to say, and the next rule is asked. A rule is a pure function of the
// facts it is handed and of the configuration's numbers: it reads nothing else and changes
// nothing, so each has a test of its own (test/campaign-squadlife.test.js). The last rule
// always answers.
//
// The order is the design's (4.3). The numbers are CONFIG.campaign.squad's, and for the Mole's three
// rules (src/campaign/special/mole.js) CONFIG.campaign.specials.mole.mates:
//
//   'dodge'     the ground cracks under its own feet and it has seen it in time: it runs out of the ring
//   'held'      the Mole has it by the legs: it cannot go anywhere; it uses a box of its own when it is
//               badly hurt, and fires at what its gun has chosen, which is the Mole (squadguns.js)
//   'free'      the Mole has somebody, and of those who can this one is the nearest and near enough: it
//               runs there and kicks it off. For the player before anything else; for a companion after
//               the player's lift. Who is too far for a kick shoots (its gun takes the Mole first of
//               all); when that has not freed them after `late` seconds, the nearest comes all the same
//   'liftYou'   the player is on the ground and this companion, of those on their feet, has the
//               shortest way to them: it sets out at once and sprints, whatever is near, kneels
//               beside them and lifts them
//   'liftMate'  a companion is on the ground, this one is the nearest on their feet who is not
//               going to the player, the one on the ground has been there liftFriendDelay
//               seconds (so much later than for the player it sets out), and no awake infected
//               is within liftClear metres of this one
//   'give'      the player is on their feet under giveBelow health, this one carries a medicine
//               box and is the one to give (`medic` first, when they carry one), and no awake
//               infected is within giveClear metres: it goes to the player and uses the box on them
//   'heal'      it is under selfBelow health and carries a box: it uses it on itself
//   'fight'     its gun has a target (src/campaign/squadguns.js chose one by its own order, and
//               goes on looking while a magazine is changed): it turns to the target, may stand
//               still for the shot where the squad's walk lets it, and fires
//   'fetch'     a medicine box lies within fetchWithin metres of its place, it carries none and
//               the player is at fetchAbove health or more: it goes and picks the box up
//   'slot'      it keeps its place in the squad
//
// Somebody who is down, dead, or lost and waiting to be put back does nothing of its own: the
// first rule says so. What the squad's part does with each name is in src/campaign/squadlife.js.
import { CONFIG } from '../config.js';

const N = CONFIG.campaign.squad;

/**
 * @typedef {object} Facts  what a rule may know of one companion in this step
 * @property {boolean} alive
 * @property {boolean} down       on the ground
 * @property {boolean} lost       it has lost the squad and waits to be put back
 * @property {boolean} waiting    the squad waits in the first room behind its shutter
 * @property {object|null} target the infected its gun has chosen, or null
 * @property {boolean} reloading  it is changing a magazine
 * @property {number} health      its own
 * @property {number} boxes       medicine boxes it carries
 * @property {number} threat      metres to the nearest awake infected (Infinity: none)
 * @property {boolean} youDown    the player is on the ground (and not dead)
 * @property {number} youHealth   the player's health
 * @property {boolean} nearestToYou  of the companions on their feet, this one has the shortest way to the player
 * @property {boolean} mateDown   a companion is on the ground and this one is the one to lift them
 * @property {number} mateDownFor seconds that companion has been on the ground
 * @property {boolean} giver      of those who carry a box, this one gives first
 * @property {boolean} boxNear    a medicine box lies within reach of its place
 * @property {boolean} [cracks]   the ground cracks under it, and it has seen that and had its time to react
 * @property {boolean} [held]     the Mole has it by the legs
 * @property {boolean} [frees]    the Mole has somebody else, and this one is the one to kick it off
 */

/** Nobody who is dead, down or lost decides anything: the body does what its state says. */
export function unable(facts) {
  return facts.alive === false || facts.down || facts.lost ? 'slot' : null;
}

/** The ground cracks under its feet: out of the ring, whatever it had in hand. */
export function dodge(facts) {
  return facts.cracks ? 'dodge' : null;
}

/** Held by the legs: what can be done without a step. */
export function held(facts) {
  if (!facts.held) return null;
  return healSelf(facts) || fight(facts) || 'slot';
}

/** Somebody is held and this one is to kick it off: before everything, but for the player's lift. */
export function free(facts) {
  return facts.frees && !(facts.youDown && facts.nearestToYou) ? 'free' : null;
}

/** The player is on the ground: the nearest companion on their feet goes, at once, whatever is near. */
export function liftYou(facts) {
  return facts.youDown && facts.nearestToYou ? 'liftYou' : null;
}

/** A companion is on the ground: later than for the player, and only with nothing awake near the one who lifts. */
export function liftMate(facts) {
  return facts.mateDown && facts.mateDownFor >= N.liftFriendDelay && facts.threat > N.liftClear ? 'liftMate' : null;
}

/** The player is hurt and on their feet: the one whose turn it is brings a box, with nothing awake near. */
export function give(facts) {
  return !facts.youDown && facts.youHealth > 0 && facts.youHealth < N.giveBelow && facts.boxes > 0 && facts.giver && facts.threat > N.giveClear ? 'give' : null;
}

/** Badly hurt with a box of its own: it uses it. */
export function healSelf(facts) {
  return facts.health < N.selfBelow && facts.boxes > 0 ? 'heal' : null;
}

/** With a target it fights, also while it changes a magazine: it keeps facing what it will shoot next. */
export function fight(facts) {
  return facts.target ? 'fight' : null;
}

/** A box lies by its place, it carries none, and the player does not need it more. */
export function fetch(facts) {
  return facts.boxNear && facts.boxes <= 0 && facts.youHealth >= N.fetchAbove ? 'fetch' : null;
}

/** What is left: its place in the squad. */
export function keepSlot() {
  return 'slot';
}

/** The rules in the order they are asked. */
export const RULES = [
  { name: 'unable', decide: unable },
  { name: 'held', decide: held },
  { name: 'dodge', decide: dodge },
  { name: 'free', decide: free },
  { name: 'liftYou', decide: liftYou },
  { name: 'liftMate', decide: liftMate },
  { name: 'give', decide: give },
  { name: 'heal', decide: healSelf },
  { name: 'fight', decide: fight },
  { name: 'fetch', decide: fetch },
  { name: 'slot', decide: keepSlot },
];

/**
 * The one thing a companion does in this step.
 * @param {Facts} facts
 * @param {{name: string, decide: (facts: Facts) => string|null}[]} [rules]
 * @returns {string} 'dodge', 'free', 'liftYou', 'liftMate', 'give', 'heal', 'fight', 'fetch' or 'slot'
 */
export function decide(facts, rules = RULES) {
  for (let i = 0; i < rules.length; i++) {
    const what = rules[i].decide(facts);
    if (what) return what;
  }
  return 'slot';
}
