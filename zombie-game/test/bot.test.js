// Unit tests for the test bot's rules of gun (src/main.js: botGun, botTopUp, botTrigger, botShellBlocked). The
// bot is what the balance of the guns is measured with, so its rules are pinned: with only the first three guns
// it keeps its first rule (the highest unlocked gun with ammunition, whatever is near), which keeps a run
// the same as before the later guns until the first of their crates, and forgets any choice of the later rules,
// so a new run never inherits the last one's. With a later gun: the rifle first while it has rounds, an empty
// rifle close in reloaded rather than swapped for the SMG, the sniper rifle handing over to the rifle close in,
// and taken up only at a brute far enough off for two rounds; the quiet-moment top-up is for the later guns
// alone, and only with nothing within BOT_CALM; the sniper rifle fires only through its raised scope; a
// launcher shell is held back inside its safe distance, with the next gun on its way, and when cover is nearer
// than that distance. botTrigger is what runBot does with the gun in hand once it has chosen one.
// main.js starts the game when the page has loaded: here the page never finishes loading, so it only
// defines its functions. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';

if (typeof globalThis.document === 'undefined') {
  globalThis.document = { readyState: 'loading', title: '', addEventListener() {}, getElementById: () => null };
}
const { botGun, botShellBlocked, botTopUp, botTrigger } = await import('../src/main.js');

const ORDER = CONFIG.weaponOrder;
const W = CONFIG.weapons;
const slotOf = (id) => ORDER.indexOf(id);
const DT = 1 / 60;

/**
 * Weapon slots as weapons.slots has them. `have` maps a gun id to [mag, reserve] (the pistol is always
 * there, with a full magazine unless given); every other gun is locked.
 */
function kit(have) {
  return ORDER.map((id) => {
    const def = W[id];
    const own = have[id] || (id === 'pistol' ? [def.magSize, Infinity] : null);
    return { id, def, unlocked: !!own, mag: own ? own[0] : 0, reserve: own ? own[1] : 0, reloading: false };
  });
}
const zombie = (type, x = 0, z = 0) => ({ type, alive: true, pos: { x, y: 0, z } });
const fresh = () => ({ choice: -1, hold: 0, later: false });
/** botGun for one frame with the nearest zombie, `target`, at `dist` (alone unless `list` is given). */
const gun = (mem, slots, cur, target, dist, list = [target]) => botGun(mem, slots, cur, target, dist, list, DT);

// ---- the first rule: only the first three guns -----------------------------------------------------

test('bot: with only the first three guns it takes the highest one with ammunition, whatever is near', () => {
  const slots = kit({ shotgun: [6, 30], rifle: [30, 120] });
  const walker = zombie('walker');
  for (const dist of [2, 5, 8.9, 12, 30]) {
    for (const held of ['pistol', 'shotgun']) {
      const mem = fresh();
      assert.equal(gun(mem, slots, slots[slotOf(held)], walker, dist), slotOf('rifle'), `${held} in hand, a walker at ${dist} m: the rifle`);
      assert.equal(mem.later, false, 'no later gun in the kit');
    }
    assert.equal(gun(fresh(), slots, slots[slotOf('rifle')], walker, dist), -1, `rifle in hand at ${dist} m: it stays`);
  }
  // An empty magazine with rounds in reserve still counts: the gun is reloaded, not put away.
  const empty = kit({ shotgun: [6, 30], rifle: [0, 40] });
  assert.equal(gun(fresh(), empty, empty[slotOf('rifle')], walker, 3), -1, 'an empty rifle with a reserve stays in hand');
  const dry = kit({ shotgun: [6, 30], rifle: [0, 0] });
  assert.equal(gun(fresh(), dry, dry[slotOf('rifle')], walker, 3), slotOf('shotgun'), 'a dry rifle gives way to the shotgun');
  const pistolOnly = kit({});
  assert.equal(gun(fresh(), pistolOnly, pistolOnly[slotOf('pistol')], walker, 3), -1, 'the pistol alone stays');
});

test('bot: the first rule ignores a brute and a pack, and forgets the choice of the later rules', () => {
  const slots = kit({ shotgun: [6, 30], rifle: [30, 120] });
  const brute = zombie('brute');
  const pack = [brute, zombie('walker', 1, 0), zombie('walker', 0, 1)];
  const mem = { choice: 4, hold: 1, later: true };
  assert.equal(gun(mem, slots, slots[slotOf('shotgun')], brute, 20, pack), slotOf('rifle'));
  assert.deepEqual(mem, fresh(), 'a memory as at the start of a run');
});

test('bot: a new run takes up its first later gun at once, whatever the last run had chosen', () => {
  // The last run ended with the shotgun chosen and its hold still running (main.js resetRun clears this too).
  const mem = { choice: slotOf('shotgun'), hold: 1.2, later: true };
  const walker = zombie('walker');
  const start = kit({});
  assert.equal(gun(mem, start, start[slotOf('pistol')], walker, 20), -1, 'the new run: the pistol alone');
  const found = kit({ shotgun: [6, 30] });
  assert.equal(gun(mem, found, found[slotOf('pistol')], walker, 20), slotOf('shotgun'), 'the shotgun, by the first rule');
  const later = kit({ shotgun: [6, 30], smg: [W.smg.magSize, 0] });
  assert.equal(gun(mem, later, later[slotOf('shotgun')], walker, 20), slotOf('smg'), 'the SMG found: taken up the same frame');
});

test('bot: one later gun in the kit and the first rule gives way to the later rules', () => {
  for (const id of ['smg', 'sniper', 'launcher']) {
    const mem = fresh();
    const slots = kit({ shotgun: [6, 30], rifle: [30, 120], [id]: [W[id].magSize, 0] });
    gun(mem, slots, slots[slotOf('rifle')], zombie('walker'), 20);
    assert.equal(mem.later, true, `${id} unlocked`);
  }
});

// ---- the later rules ----------------------------------------------------------------------------------

/** The kit of a run in wave 6: everything but the launcher, the rifle and the SMG loaded. */
const wave6 = (over = {}) => kit({ shotgun: [6, 54], smg: [35, 245], rifle: [30, 270], sniper: [5, 35], ...over });

test('bot: close in, an empty rifle is reloaded in hand, not swapped for a loaded SMG', () => {
  const walker = zombie('walker');
  for (const dist of [2, 5, 8]) {
    const slots = wave6({ rifle: [0, 270] });
    const rifle = slots[slotOf('rifle')];
    assert.equal(gun(fresh(), slots, rifle, walker, dist), -1, `empty rifle, a walker at ${dist} m: it stays`);
    rifle.reloading = true;
    assert.equal(gun(fresh(), slots, rifle, walker, dist), -1, `rifle reloading, a walker at ${dist} m: the reload goes on`);
  }
  // The SMG in hand (the rifle was dry until an ammo pickup) is likewise reloaded close in.
  const slots = wave6({ smg: [0, 245] });
  assert.equal(gun(fresh(), slots, slots[slotOf('smg')], walker, 5), -1, 'empty SMG close in: it stays');
});

test('bot: the rifle first at every range while it has rounds; the SMG once it is dry', () => {
  for (const type of ['walker', 'runner', 'exploder', 'spitter']) {
    // Beyond BOT_NEAR it takes the rifle up; close in it keeps whatever it holds that can fire.
    for (const dist of [12, 25, 50]) {
      const slots = wave6();
      const mem = fresh();
      assert.equal(gun(mem, slots, slots[slotOf('pistol')], zombie(type), dist), slotOf('rifle'), `${type} at ${dist} m`);
      assert.equal(mem.later, true);
    }
    for (const dist of [3, 8, 12, 25, 50]) {
      const slots = wave6();
      assert.equal(gun(fresh(), slots, slots[slotOf('rifle')], zombie(type), dist), -1, `rifle in hand, ${type} at ${dist} m: it stays`);
    }
  }
  const dry = wave6({ rifle: [0, 0] });
  assert.equal(gun(fresh(), dry, dry[slotOf('rifle')], zombie('walker'), 20), slotOf('smg'), 'rifle dry, far: the SMG');
  assert.equal(gun(fresh(), dry, dry[slotOf('rifle')], zombie('walker'), 5), slotOf('smg'), 'rifle dry, close in: the SMG');
  const noRifle = kit({ shotgun: [6, 54], smg: [35, 245] });
  assert.equal(gun(fresh(), noRifle, noRifle[slotOf('shotgun')], zombie('walker'), 20), slotOf('smg'), 'before the rifle: the SMG');
});

test('bot: the sniper rifle hands over to the rifle close in, even with the rifle to reload', () => {
  const runner = zombie('runner');
  const slots = wave6({ rifle: [0, 270], smg: [0, 245], shotgun: [1, 54] });
  const mem = { choice: slotOf('sniper'), hold: 1, later: true };
  assert.equal(gun(mem, slots, slots[slotOf('sniper')], runner, 5), slotOf('rifle'), 'not the shotgun with one shell left');
  const dry = wave6({ rifle: [0, 0], smg: [0, 245], shotgun: [1, 54] });
  assert.equal(gun({ choice: slotOf('sniper'), hold: 1, later: true }, dry, dry[slotOf('sniper')], runner, 5), slotOf('smg'),
    'rifle dry: the next of the order that can shoot');
});

test('bot: the sniper rifle at a brute far off, held until the brute has come a few metres nearer', () => {
  const brute = zombie('brute');
  const sniper = slotOf('sniper');
  const slots = wave6();
  const rifle = slots[slotOf('rifle')];
  assert.equal(gun(fresh(), slots, rifle, brute, 13), -1, 'a brute at 13 m: the rifle stays (one bolt round before it is close)');
  assert.equal(gun(fresh(), slots, rifle, brute, 20), sniper, 'a brute at 20 m: the sniper rifle');
  assert.equal(gun(fresh(), slots, rifle, zombie('walker'), 40), -1, 'a walker at 40 m: the rifle stays');
  // Held, it is weighed again once its hold is over: kept down to 4 m nearer than where it is taken up.
  const mem = { choice: sniper, hold: 0, later: true };
  assert.equal(gun(mem, slots, slots[sniper], brute, 13), -1, 'held, the brute at 13 m: kept');
  assert.equal(gun(mem, slots, slots[sniper], brute, 11), slotOf('rifle'), 'held, the brute at 11 m: back to the rifle');
  const empty = wave6({ sniper: [0, 0] });
  assert.equal(gun(fresh(), empty, empty[slotOf('rifle')], brute, 20), -1, 'no sniper rounds: the rifle stays');
});

// ---- the top-up: later guns only --------------------------------------------------------------------

test('bot: a quiet moment tops up a later gun running low, never one of the first three', () => {
  const slots = kit({ shotgun: [1, 30], smg: [5, 100], rifle: [5, 100], sniper: [1, 20] });
  const at = (id) => slots[slotOf(id)];
  assert.equal(botTopUp(slots, at('smg'), true), true, 'SMG at 5 of 35, calm: top up');
  assert.equal(botTopUp(slots, at('sniper'), true), true, 'sniper at 1 of 5, calm: top up');
  for (const id of ['pistol', 'shotgun', 'rifle']) {
    at(id).mag = 1;
    assert.equal(botTopUp(slots, at(id), true), false, `${id} at 1 round, calm: reloads as on base, when empty`);
  }
  assert.equal(botTopUp(slots, at('smg'), false), false, 'not while a zombie is near');
  at('smg').mag = Math.ceil(W.smg.magSize / 2);
  assert.equal(botTopUp(slots, at('smg'), true), false, 'not at half a magazine');
  at('smg').mag = 5;
  at('smg').reserve = 0;
  assert.equal(botTopUp(slots, at('smg'), true), false, 'not with nothing in reserve');
  at('smg').reserve = 100;
  at('smg').reloading = true;
  assert.equal(botTopUp(slots, at('smg'), true), false, 'not while reloading');
});

// ---- the trigger with the gun in hand (runBot after its choice) -----------------------------------------

/** The input state runBot hands botTrigger: aimed at the target, so `fire` is on. */
const aimed = () => ({ fire: true, ads: false, reloadPressed: false });
/** A cover check that finds nothing in the way, and keeps the reaches it was asked about. */
const openGround = (asked = []) => (d) => { asked.push(d); return false; };

test('bot trigger: a later gun running low is topped up only with nothing within 14 m', () => {
  const slots = wave6({ smg: [5, 245] });
  const smg = slots[slotOf('smg')];
  const mem = { choice: slotOf('smg'), hold: 1, later: true };
  for (const [dist, want] of [[13.9, false], [14, true], [30, true]]) {
    const st = aimed();
    botTrigger(st, mem, slots, smg, dist, 0, openGround());
    assert.equal(st.reloadPressed, want, `nearest zombie at ${dist} m`);
    assert.equal(st.fire, true, 'the trigger is left alone');
  }
  // The first three guns are not topped up (botTopUp), here either.
  const rifle = slots[slotOf('rifle')];
  rifle.mag = 1;
  const st = aimed();
  botTrigger(st, { choice: slotOf('rifle'), hold: 1, later: true }, slots, rifle, 30, 0, openGround());
  assert.deepEqual(st, aimed(), 'the rifle at 1 round, calm: nothing changes');
});

test('bot trigger: the sniper rifle is fired through its raised scope, once it is nearly up', () => {
  const slots = wave6();
  const sniper = slots[slotOf('sniper')];
  const mem = { choice: slotOf('sniper'), hold: 1, later: true };
  let st = aimed();
  botTrigger(st, mem, slots, sniper, 20, 0.5, openGround());
  assert.equal(st.ads, true, 'the scope is raised at 20 m');
  assert.equal(st.fire, false, 'not fired half way into the aim');
  st = aimed();
  botTrigger(st, mem, slots, sniper, 20, 0.95, openGround());
  assert.equal(st.ads, true);
  assert.equal(st.fire, true, 'fired once the scope is nearly up');
  st = aimed();
  botTrigger(st, mem, slots, sniper, 8, 0, openGround());
  assert.deepEqual(st, aimed(), 'close in (it hands over to the rifle): no scope, the trigger left alone');
});

test('bot trigger: a shell is held inside the safe distance, with the next gun on its way, and behind cover', () => {
  const safe = W.launcher.shell.safeDistance;
  const slots = wave6({ launcher: [W.launcher.magSize, 6] });
  const launcher = slots[slotOf('launcher')];
  const chosen = { choice: slotOf('launcher'), hold: 1, later: true };
  const asked = [];
  let st = aimed();
  botTrigger(st, chosen, slots, launcher, safe + 5, 0, openGround(asked));
  assert.equal(st.fire, true, `open ground, a pack ${safe + 5} m off: fired`);
  assert.deepEqual(asked, [safe], 'the cover is looked for as far as the safe distance');
  st = aimed();
  botTrigger(st, chosen, slots, launcher, safe + 5, 0, () => true);
  assert.equal(st.fire, false, 'cover nearer than the safe distance: held');
  st = aimed();
  botTrigger(st, chosen, slots, launcher, safe - 0.5, 0, openGround());
  assert.equal(st.fire, false, 'a zombie inside the safe distance: held');
  st = aimed();
  botTrigger(st, { choice: slotOf('rifle'), hold: 1, later: true }, slots, launcher, safe + 5, 0, openGround());
  assert.equal(st.fire, false, 'the rifle on its way: held');
  // Any other gun is never held for cover.
  const rifle = slots[slotOf('rifle')];
  st = aimed();
  botTrigger(st, { choice: slotOf('rifle'), hold: 1, later: true }, slots, rifle, 3, 0, () => true);
  assert.equal(st.fire, true, 'the rifle at 3 m with a wall ahead: fired');
});

// ---- the launcher's cover check ----------------------------------------------------------------------

test('bot: a shell is held back by cover nearer than the safe distance, not by cover beyond it', () => {
  const safe = W.launcher.shell.safeDistance;
  const eye = { x: 0, y: 1.6, z: 0 };
  const aim = { x: 0, y: 0, z: -1 };
  const asked = [];
  /** A world whose ray cast meets a wall `at` metres along the aim (null: nothing within reach). */
  const world = (at) => ({
    raycast(origin, dir, maxDist) {
      asked.push(maxDist);
      return at !== null && at <= maxDist ? { dist: at } : null;
    },
  });
  assert.equal(botShellBlocked(world(2), eye, aim, safe), true, 'a prop 2 m ahead');
  assert.equal(botShellBlocked(world(safe - 0.01), eye, aim, safe), true, 'a wall just inside the safe distance');
  assert.equal(botShellBlocked(world(null), eye, aim, safe), false, 'open ground');
  assert.equal(botShellBlocked(world(safe), eye, aim, safe), false, 'a wall at the safe distance itself');
  assert.ok(asked.every((d) => d === safe), 'the ray goes as far as the safe distance');
  assert.equal(botShellBlocked({ raycast: () => ({ dist: safe + 5 }) }, eye, aim, safe), false, 'a hit beyond the reach asked for');
  assert.equal(botShellBlocked(null, eye, aim, safe), false, 'no world: nothing in the way');
  assert.equal(botShellBlocked({}, eye, aim, safe), false, 'a world without a ray cast: nothing in the way');
});
