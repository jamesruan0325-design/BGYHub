// The Mole (src/campaign/special/mole.js; design 5.2, the owner's decisions K-5 and K-7): whom it
// comes for and where it digs, the ground that cracks and the way out of the ring, what somebody
// who is held can and cannot do, everything that frees them, the companions' part in it, when one
// may come, and that nothing of it is left behind. The stage is tools/lib/squad-stage.js: the real
// campaign, the real horde, the player's real body and guns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { STEP } from '../tools/lib/squad-stage.js';
import { withMole, road, heldPlayer, ahead } from '../tools/lib/mole-stage.js';

const { loneliest } = await import('../src/campaign/special/mole.js');
const mind = await import('../src/campaign/squadmind.js');
const { ruleOf } = await import('../src/campaign/squadguns.js');

const M = CONFIG.campaign.specials.mole;
const R = CONFIG.campaign.rules;
const P = CONFIG.player;
const HEALTH = CONFIG.campaign.zombies.mole.health;
const BITE = CONFIG.campaign.zombies.mole.damage;

// ---- whom it comes for ---------------------------------------------------------------------------------------

test('whom: the one whose nearest companion is farthest away, of two alike the rearmost, and only of those it may have', () => {
  const at = (...xz) => xz.map(([x, z, alive = true]) => ({ x, z, alive }));
  const all = () => true;
  const metres = (x, z) => -z;                       // the way runs north
  assert.equal(loneliest(at([0, 0], [1, 0], [0, 1], [0, -12]), all, metres), 3, 'the one who has gone ahead');
  assert.equal(loneliest(at([0, 0], [1, 0], [0, 1], [0, 12]), all, metres), 3, 'the one who has stayed behind');
  assert.equal(loneliest(at([0, -10], [0, 0], [1, 0], [0, 1]), all, metres), 0, 'the player like anybody else');
  assert.equal(loneliest(at([0, -10], [0, -8], [0, 0], [0, 2]), all, metres), 3, 'two pairs: the rearmost of the four');
  assert.equal(loneliest(at([0, -10], [0, -8], [0, 0], [0, 2.4]), all, metres), 3);
  assert.equal(loneliest(at([0, -10], [0, -7.7], [0, 0], [0, 2]), all, metres), 3, 'and a hand\'s breadth more does not make the front the lonelier');
  assert.equal(loneliest(at([0, -10], [0, -7], [0, 0], [0, 2]), all, metres), 1, 'a metre does');
  assert.equal(loneliest(at([0, -10], [0, 0], [1, 0], [0, 1]), (i) => i !== 0, metres), 3, 'not the one it may not have');
  assert.equal(loneliest(at([0, 0], [0, -1, false], [0, 9, false], [0, 5]), (i) => i !== 1 && i !== 2, metres), 3, 'the dead stand beside nobody');
  assert.equal(loneliest(at([0, 0], [0, -1]), () => false, metres), -1);
});

test('whom: it does not come for one who is down, held, getting somebody up, using a box or working a thing, or who stands on the bridge; and nobody while anybody lies on the ground', () => {
  const s = road();
  const [zhou, hui, shitou] = s.mates();
  const life = s.campaign.part('squad').life;
  const whom = (change, undo) => {
    s.places([0, -40], [0, -27], [1, -30], [0, -20]);       // the player is the loneliest, then the one behind
    change();
    const z = s.special.make('mole', 0, -60);
    const said = s.said('dig').at(-1).whom;
    s.ctx.zombies.remove(z);
    s.campaign.part('specials').step(STEP);
    if (undo) undo();
    return said;
  };
  assert.equal(whom(() => {}), 'you');
  assert.equal(whom(() => { s.player.downed = true; }, () => { s.player.downed = false; }), shitou.id);
  assert.equal(whom(() => { s.player.held = true; }, () => { s.player.held = false; }), shitou.id);
  const survivor = s.campaign.part('survivor');
  const healing = Object.getOwnPropertyDescriptor(survivor, 'healing');
  assert.ok(healing, 'the player\'s part says when a box is being used');
  assert.equal(whom(() => { Object.defineProperty(survivor, 'healing', { configurable: true, get: () => true }); }, () => { Object.defineProperty(survivor, 'healing', healing); }), shitou.id);
  const ring = s.campaign.part('use').ring;
  assert.equal(whom(() => { ring.id = 'mate:hui'; ring.by = 'still'; }, () => { ring.id = null; ring.by = null; }), shitou.id, 'a lift');
  assert.equal(whom(() => { ring.id = 'mate:hui'; ring.by = null; }, () => { ring.id = null; }), 'you', 'beside somebody, with no hand on them');
  assert.equal(whom(() => { ring.id = 'chain:gate'; ring.by = 'use'; }, () => { ring.id = null; ring.by = null; }), shitou.id, 'a hand at a chain');
  assert.equal(whom(() => { ring.id = 'chain:gate'; ring.by = null; }, () => { ring.id = null; }), 'you', 'beside a chain, with no hand on it');
  const { lifting, healing: mends } = life;
  life.lifting = (i) => i === 3;
  assert.equal(whom(() => { s.player.held = true; }, () => { s.player.held = false; }), zhou.id, 'a companion with a hand on somebody');
  life.lifting = lifting;
  life.healing = (i) => i === 3;
  assert.equal(whom(() => { s.player.held = true; }, () => { s.player.held = false; }), zhou.id, 'a companion who brings a box, or uses one');
  life.healing = mends;
  // On the bridge.
  const z = (() => { s.places([0, -185], [0, -150], [1, -150], [0, -144]); return s.special.make('mole', 0, -140); })();
  assert.equal(s.said('dig').at(-1).whom, shitou.id);
  s.ctx.zombies.remove(z);
  s.campaign.part('specials').step(STEP);
  // Somebody lies on the ground: it stays where it is, and goes.
  s.places([0, -40], [0, -28], [1, -28], [0, -20]);
  s.still();
  const one = s.special.make('mole', 0, -60);
  s.run(1);
  assert.ok(one.pos.z > -58, 'it was on its way');
  hui.downed = true;
  const stood = one.pos.z;
  s.run(M.patience - 0.5);
  assert.ok(Math.abs(one.pos.z - stood) < 1 && s.mole() === one && one.mind.heap === 0);
  s.run(1);
  assert.equal(s.mole(), null);
});

test('whom: it stays with the one it has set out for, however the others move, and looks for another only when it may not have them any more', () => {
  const s = road();
  s.still();
  s.places([0, -40], [0, -28], [1, -28], [0, -20]);
  const z = s.special.make('mole', 0, -75);
  assert.equal(s.row().whom, 'you');
  s.places([0, -29], [0, -28], [1, -28], [0, -10]);   // the player has gone back among them
  s.run(0.5);
  assert.equal(s.row().whom, 'you');
  s.player.held = true;                               // (as if another had them)
  s.run(STEP);
  assert.equal(s.row().whom, 'shitou');
  s.player.held = false;
  s.run(0.5);
  assert.equal(s.row().whom, 'shitou');
  assert.equal(s.mole(), z);
});

// ---- the way ---------------------------------------------------------------------------------------------------

test('the way: 6 m/s with nothing of it above the ground, along ground somebody could walk on, a line of loose earth behind it', () => {
  const s = road();
  s.places([12, -140], [13, -126], [14, -126], [13, -125]);   // in the market, behind its stalls and cars
  s.still();
  s.player.pos.set(24, 0, -150);
  s.campaign.chapter.fields.place([s.player, ...s.mates()]);
  const z = s.special.make('mole', 0, -100);
  const nav = s.campaign.chapter.fields.bySurvivor[1];
  let metres = 0;
  let fastest = 0;
  let steps = 0;
  let off = 0;
  const mounds = [];
  const mound = s.ctx.zombies.tools.mound;
  s.ctx.zombies.tools.mound = (x, zz, across, life) => { mounds.push({ x, z: zz, across, life }); mound(x, zz, across, life); };
  const secs = s.until('crack', 20, () => {
    if (s.phase() !== 'dig') return;
    steps++;
    assert.ok(z.mind.under);
    assert.equal(z.mind.heap, M.heap);
    const d = Math.hypot(z.pos.x - z.prevX, z.pos.z - z.prevZ);
    metres += d;
    fastest = Math.max(fastest, d / STEP);
    if (!nav.isWalkable(z.pos.x, z.pos.z)) off++;
  });
  s.ctx.zombies.tools.mound = mound;
  assert.ok(metres > 45, `${metres.toFixed(1)} m`);
  assert.ok(fastest <= 6 + 1e-6 && metres / secs > 5.4, `${(metres / secs).toFixed(2)} m/s, ${fastest.toFixed(2)} at most`);
  assert.ok(off / steps < 0.06, `${off} of ${steps} steps under what nobody walks on`);
  assert.ok(Math.abs(mounds.length - metres / M.trail.every) < 6, `${mounds.length} heaps on ${metres.toFixed(1)} m`);
  assert.ok(s.of('ground:dust').length >= mounds.length);
  // Seen: it lies on the way a moment, no longer.
  assert.ok(mounds.every((m) => m.life === M.trail.life && m.across === M.trail.across));
});

test('the way: whom it does not get to in `chase` seconds it leaves alone', () => {
  const s = road();
  s.still();
  s.places([0, -40], [0, -28], [1, -28], [0, -27]);
  const z = s.special.make('mole', 0, -62);
  // They run before it, and are always as far off as they were.
  s.run(M.chase - 0.5, () => { s.player.pos.set(0, 0, -40); if (z.pos.z > -50) z.pos.z = -62; });
  assert.equal(s.mole(), z);
  s.run(1, () => { if (s.mole() === z && z.pos.z > -50) z.pos.z = -62; });
  assert.equal(s.mole(), null);
  assert.deepEqual(s.phases(), ['dig'], 'and it never opened the ground');
});

test('the way: a bridge is stone: at its end it waits for them to come back, and goes', () => {
  const s = road();
  s.still();
  s.places([0, -207], [0, -222], [1, -222], [0, -223]);   // beyond the river
  const z = s.special.make('mole', 0, -162);
  let farthest = 0;
  s.run(M.patience, () => { if (s.mole() === z) farthest = Math.min(farthest, z.pos.z); });
  assert.equal(s.mole(), z, 'it waits');
  assert.ok(farthest < -166.5, `it was on its way to them: ${farthest.toFixed(1)}`);
  s.run(3, () => { if (s.mole() === z) farthest = Math.min(farthest, z.pos.z); });
  assert.equal(s.mole(), null);
  assert.ok(farthest > -169.3, `not under the bridge, which begins at -169: ${farthest.toFixed(1)}`);
  assert.deepEqual(s.phases(), ['dig']);
});

// ---- the ring ----------------------------------------------------------------------------------------------------

test('the ring: it opens where they stand and stays there for its second; whoever still stands in it is held, whoever is out of it is not', () => {
  const s = road();
  s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  s.still();
  s.special.make('mole', 0, -55);
  s.until('crack');
  const e = s.said('crack')[0];
  assert.deepEqual([e.whom, e.seconds, e.ring, e.escape, e.x, e.z], ['you', M.crack, M.ring, M.escape, 0, -40]);
  assert.ok(!('sees' in e), 'what the player sees is not drawn');
  assert.deepEqual(s.of('ground:crack').map((c) => [c.across, c.reach, c.seconds]), [[2 * M.ring, M.escape, M.crack]]);
  assert.ok(s.mole().mind.under, 'nothing of it shows yet');
  s.run(M.crack / 2);
  s.player.pos.x = 1;                                // a step aside is not enough
  const row = s.row();
  assert.deepEqual([row.phase, row.whom, row.atX, row.atZ, row.all], ['crack', 'you', 0, -40, M.crack]);
  assert.ok(Math.abs(row.left - M.crack / 2) < 0.05);
  assert.equal(s.player.held, false);
  const left = s.until('hold');
  assert.ok(Math.abs(left - M.crack / 2) < 0.05, `it closed ${left.toFixed(2)} s later`);
  assert.equal(s.player.held, true);
  assert.deepEqual(s.said('hold').map((h) => [h.whom, h.seconds]), [['you', M.hold]]);
});

test('the ring: who has put a hand on somebody since it opened is left to it; who uses a box is not', () => {
  for (const [hands, phase] of [['lift', 'up'], ['box', 'hold']]) {
    const s = road();
    s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
    s.still();
    s.special.make('mole', 0, -55);
    s.until('crack');
    const use = s.campaign.part('use');
    use.step = () => {};
    if (hands === 'lift') { use.ring.id = 'mate:hui'; use.ring.by = 'still'; }
    else Object.defineProperty(s.campaign.part('survivor'), 'healing', { configurable: true, get: () => true });
    s.run(M.crack + 2 * STEP);
    assert.deepEqual([hands, s.phase(), s.player.held], [hands, phase, phase === 'hold']);
  }
});

test('the ring: it closes on nobody when the gate\'s hold or a rest in a shelter began while it stood open', () => {
  for (const [what, value] of [['state', 'hold'], ['resting', true]]) {
    const s = road();
    s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
    s.still();
    s.special.make('mole', 0, -55);
    s.until('crack');
    s.run(M.crack / 2);
    Object.defineProperty(s.campaign.part('road').director, what, { configurable: true, get: () => value });
    let held = 0;
    s.run(M.crack, () => { if (s.player.held) held++; });
    assert.equal(held, 0, `${what}: not for one step`);
    assert.deepEqual(s.phases(), ['dig', 'crack', 'miss'], what);
  }
});

test('the ring: a person who begins to walk 0.35 s after it opened is out of it in every direction, on a phone too; with the 0.7 s of the design nobody was', () => {
  const walk = (deg, wait, { up = 0 } = {}) => {
    const s = road();
    s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
    s.still();
    s.special.make('mole', 0, -55);
    s.until('crack');
    s.run(wait);
    // A thumb takes its time up the glass: the stick is full after `up` seconds.
    const a = (deg * Math.PI) / 180;
    let t = 0;
    for (let i = 0; i < 120 && s.phase() === 'crack'; i++) {
      t += STEP;
      const k = up > 0 ? Math.min(1, t / up) : 1;
      s.keys(Math.sin(a) * k, Math.cos(a) * k);
      s.step();
    }
    s.run(STEP);
    return { phase: s.phase(), metres: Math.hypot(s.player.pos.x, s.player.pos.z + 40) };
  };
  for (const deg of [0, 45, 90, 180, -90]) {
    const plain = walk(deg, 0.35);
    assert.equal(plain.phase, 'up', `${deg} degrees: ${plain.metres.toFixed(2)} m`);
    assert.ok(plain.metres > 2.9, `${plain.metres.toFixed(2)} m`);
    assert.equal(walk(deg, 0.35, { up: 0.12 }).phase, 'up', `${deg} degrees, with a thumb`);
  }
  assert.equal(walk(0, 0.7).phase, 'hold', 'half a second later it is too late');
  // The sum that is written beside the number.
  const reach = (crack) => (crack - 0.35) * P.walkSpeed - (P.walkSpeed * P.walkSpeed) / (2 * 55);
  assert.ok(reach(1) > M.escape + 0.5 && reach(0.7) < M.escape);
  withMole({ crack: 0.7 }, () => assert.equal(walk(0, 0.35).phase, 'hold'));
});

test('a miss: it comes up in the middle of the ring with nothing in its hands, stands open to fire for three seconds, sinks and digs once more, and not a third time', () => {
  const s = road();
  s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  s.still();
  const z = s.special.make('mole', 0, -55);
  for (let round = 1; round <= 2; round++) {
    s.until('crack');
    const { x, z: zz } = s.said('crack').at(-1);
    s.player.pos.x += 4;
    s.until('up');
    assert.ok(Math.hypot(z.pos.x - x, z.pos.z - zz) < 1e-6, 'in the middle of the ring');
    s.run(M.rise + 0.05);
    assert.ok(!z.mind.under && Math.abs(z.mind.depth - M.up) < 1e-6);
    // Open to fire: a round strikes it, and counts in full.
    const had = z.health;
    const dir = { x: 0, y: -0.2, z: -1 };
    assert.ok(s.ctx.zombies.raycast({ x: z.pos.x, y: 0.9, z: z.pos.z + 3 }, dir, 10), 'a round finds it');
    s.ctx.zombies.damage(z, 10, { source: 'bullet', headshot: false, point: z.pos, dir });
    assert.equal(had - z.health, 10);
    const stood = s.until('down');
    assert.ok(Math.abs(stood + M.rise + 0.05 - M.rise - M.exposed) < 0.05, `${stood.toFixed(2)} s`);
  }
  s.run(M.sink + 0.1);
  assert.equal(s.mole(), null);
  assert.deepEqual(s.phases(), ['dig', 'crack', 'miss', 'dig', 'crack', 'miss']);
  assert.equal(s.special.log.at(-1).how, 'left');
});

// ---- held -----------------------------------------------------------------------------------------------------------

test('held: the feet stay where they are, whatever the stick asks, whoever pushes and whatever strikes; let go, they walk', () => {
  const s = heldPlayer();
  const at = { x: s.player.pos.x, z: s.player.pos.z };
  let steps = 0;
  const stays = () => { steps++; assert.ok(s.player.pos.x === at.x && s.player.pos.z === at.z, `${s.player.pos.x}, ${s.player.pos.z}`); assert.ok(s.player.pos.y < 1e-6, 'nor does it jump'); };
  for (const [x, y, sprint] of [[0, 1, false], [1, 0, false], [0, -1, true], [-1, 1, true]]) {
    s.keys(x, y, sprint);
    s.st.jumpPressed = true;
    s.step();
    s.st.jumpPressed = false;
    s.run(0.4, stays);
    assert.equal(s.player.sprinting, false);
  }
  assert.ok(steps > 90);
  s.player.knockback(6, 0, -3);
  s.run(0.2, stays);
  const walker = s.spawnOne('walker', at.x + 0.3, at.z, undefined, { rise: false });   // one that stands in the player
  walker.speed = 0;
  s.run(0.3, stays);
  s.ctx.zombies.remove(walker);
  // The stick is not dead: the upper body goes where it asks.
  s.keys(1, 0);
  s.run(0.5);
  assert.ok(Math.abs(s.ctx.camera.position.x - at.x) > 0.08, `the view leans ${(s.ctx.camera.position.x - at.x).toFixed(3)} m`);
  s.brain.kick('zhou');
  assert.equal(s.player.held, false);
  s.keys(0, 1);
  s.run(0.5);
  assert.ok(Math.hypot(s.player.pos.x - at.x, s.player.pos.z - at.z) > 1.5, 'free again');
});

test('held: there is no step of it in which they cannot turn, aim, fire, change a magazine or use a box', () => {
  const s = heldPlayer();
  const w = s.ctx.weapons;
  s.ctx.debug.god = false;
  // Turn.
  const yaw = s.player.yaw;
  const pitch = s.player.pitch;
  let still = 0;
  s.st.lookX = 20;
  s.st.lookY = 5;
  let was = s.player.yaw;
  s.run(0.5, () => { if (s.player.yaw === was) still++; was = s.player.yaw; assert.equal(s.player.held, true); });
  s.st.lookX = 0;
  s.st.lookY = 0;
  assert.equal(still, 0, 'steps in which the view did not turn');
  assert.ok(Math.abs(s.player.yaw - yaw) > 0.3 && s.player.pitch !== pitch);
  // Aim, fire, and at the last round change the magazine.
  s.st.ads = true;
  s.run(0.4);
  assert.ok(w.adsAmount > 0.9);
  s.st.ads = false;
  s.player.yaw = Math.PI;                            // away from it: this is about the gun
  const mag = w.current.mag;
  let shots = 0;
  s.events.on('weapon:fire', () => { shots++; });
  s.run(0.6, () => { s.st.fire = !s.st.fire; });
  s.st.fire = false;
  assert.ok(shots >= 3 && w.current.mag === mag - shots, `${shots} shots`);
  s.st.reloadPressed = true;
  s.step();
  s.st.reloadPressed = false;
  s.run(0.2);
  assert.equal(w.current.reloading, true);
  s.run(1.3);
  assert.equal(w.current.mag, w.current.def.magSize);
  // The box: 3 s of the medicine control in the 8 s it holds.
  const t = heldPlayer();
  t.player.health = 40;
  t.campaign.part('survivor').records[0].boxes = 1;
  t.st.heal = true;
  t.run(R.box.time + 0.1, () => assert.equal(t.player.held, true));
  assert.deepEqual(t.of('campaign:heal').map((e) => e.phase).slice(0, 2), ['start', 'done']);
  assert.ok(t.player.health > 60);
});

test('held: 6 health a second for 8 seconds at the most, in two bites a second that come from it and do not throw the view about', () => {
  const s = heldPlayer();
  s.ctx.debug.god = false;
  const from = s.player.health;
  const bites = [];
  s.events.on('player:hurt', (e) => { bites.push({ ...e }); });
  s.run(4);
  assert.ok(bites.length >= 7 && bites.length <= 8);
  assert.ok(bites.every((e) => e.kind === 'mole' && Math.abs(e.amount - BITE * M.bite) < 1e-9 && e.sourcePos));
  assert.ok(Math.abs(from - s.player.health - bites.length * BITE * M.bite) < 1, `${from - s.player.health} health in 4 s`);
  const t = s.until('down', 5);
  assert.ok(Math.abs(t + 4 - M.hold) < 0.1, `let go after ${(t + 4).toFixed(2)} s`);
  assert.equal(s.player.held, false);
  assert.deepEqual(s.said('free').map((e) => [e.whom, e.by]), [['you', 'time']]);
  s.run(1);
  assert.equal(s.mole(), null, 'and it does not come back up');
  assert.ok(s.player.health > 100 - BITE * M.hold - 1, `${s.player.health} left`);
  // The view: of 0.5 s in which it bites, no more than a shiver.
  const v = heldPlayer();
  v.ctx.debug.god = false;
  let most = 0;
  v.run(0.4);
  const pitch = v.ctx.camera.rotation.x;
  v.run(1.5, () => { most = Math.max(most, Math.abs(v.ctx.camera.rotation.x - pitch)); });
  assert.ok(most < 0.002, `${((most * 180) / Math.PI).toFixed(2)} degrees`);
});

test('held: it stands before their feet, where a look down finds it, and beside them when there is no room there', () => {
  const s = heldPlayer();
  const z = s.mole();
  const d = Math.hypot(z.pos.x - s.player.pos.x, z.pos.z - s.player.pos.z);
  assert.ok(Math.abs(d - M.grip) < 1e-6 && z.pos.z < s.player.pos.z, 'the player looks north');
  s.run(M.rise + 0.1);
  assert.ok(!z.mind.under);
  // Against a wall.
  const t = road();
  t.places([0, -40], [-1, -28], [0, -28], [1, -28]);
  t.still();
  const nav = t.campaign.chapter.fields.bySurvivor[0];
  let x = 0;
  while (nav.isWalkable(x + 0.1, -40)) x += 0.1;
  t.player.pos.set(x, 0, -40);
  t.player.yaw = -Math.PI / 2;                       // into the wall
  t.campaign.chapter.fields.place([t.player, ...t.mates()]);
  t.special.make('mole', 0, -55);
  t.until('hold');
  assert.ok(nav.isWalkable(t.mole().pos.x, t.mole().pos.z), 'not in the wall');
  assert.ok(Math.hypot(t.mole().pos.x - t.player.pos.x, t.mole().pos.z - t.player.pos.z) < M.grip + 1e-6);
});

// ---- and freed -------------------------------------------------------------------------------------------------------

test('freed by rounds: the held one\'s own count half, everybody else\'s whole; the last one frees them and is said to, before it is dead', () => {
  const s = heldPlayer();
  s.run(0.5);
  const z = s.mole();
  const hit = (amount, info) => s.ctx.zombies.damage(z, amount, { headshot: false, point: z.pos, dir: { x: 0, y: -1, z: 0 }, ...info });
  let had = z.health;
  hit(40, { source: 'bullet' });
  assert.equal(had - z.health, 40 * M.victimMul);
  had = z.health;
  hit(34, { source: 'squad', who: 'zhou' });
  assert.equal(had - z.health, 34);
  hit(9999, { source: 'squad', who: 'zhou', weaponId: 'rifle' });
  assert.equal(s.player.held, false);
  assert.deepEqual(s.said().slice(-2).map((e) => [e.phase, e.whom, typeof e.by === 'string' ? e.by : e.by.source, e.who]), [['free', 'you', 'shot', 'zhou'], ['dead', undefined, 'squad', undefined]]);
  // A companion's own rounds count half against the one that has them, the player's whole.
  const t = road();
  t.places([0, -28], [-1, -28], [1, -28], [0, -40]);
  t.still();
  t.special.make('mole', 0, -55);
  t.until('hold');
  t.run(0.4);
  const y = t.mole();
  assert.equal(t.row().whom, 'shitou');
  assert.equal(t.mate('shitou').held, true);
  const blow = (info) => { const h = y.health; t.ctx.zombies.damage(y, 20, { headshot: false, point: y.pos, dir: { x: 0, y: -1, z: 0 }, ...info }); return h - y.health; };
  assert.deepEqual([blow({ source: 'squad', who: 'shitou' }), blow({ source: 'squad', who: 'hui' }), blow({ source: 'bullet' })], [10, 20, 20]);
});

test('freed by their own gun: a look down at their feet and a full pistol magazine are enough, in two and a half seconds', () => {
  const s = heldPlayer();
  const w = s.ctx.weapons;
  assert.equal(w.current.def.id, 'pistol');
  const mag = w.current.mag;
  s.run(0.35);                                       // they look down
  const z = s.mole();
  s.player.yaw = Math.atan2(s.player.pos.x - z.pos.x, s.player.pos.z - z.pos.z);
  const aim = () => { s.player.pitch = Math.atan2(z.bodyTop * 0.6 - P.eyeHeight, M.grip); };
  let t = 0.35;
  for (let i = 0; i < 600 && s.player.held; i++) {
    aim();
    s.st.fire = i % 12 === 0;                        // five presses a second
    s.step();
    t += STEP;
  }
  assert.equal(s.player.held, false);
  assert.ok(w.current.mag >= 0 && mag - w.current.mag <= mag && t <= 2.5, `${mag - w.current.mag} rounds, ${t.toFixed(2)} s`);
  assert.deepEqual(s.said('free').map((e) => [e.by, e.who]), [['shot', 'you']]);
});

test('freed by a kick of the player\'s: standing still beside the companion it has, or by USE, one second; not from farther off, and not for themselves', () => {
  const scene = () => {
    const s = road();
    s.places([0, -28], [-1, -28], [1, -28], [0, -40]);
    s.still();
    s.special.make('mole', 0, -55);
    s.until('hold');
    return s;
  };
  // By standing still.
  let s = scene();
  s.put(1.3, -40);
  let t = 0;
  while (s.mate('shitou').held && t < 5) { s.step(); t += STEP; if (t > 0.6 && t < 0.7) { const u = s.campaign.snapshot().use; assert.deepEqual([u.id, u.verb, u.who], ['kick:mole', 'kick', 'shitou']); } }
  assert.ok(Math.abs(t - R.still.delay - R.kickTime) < 0.05, `${t.toFixed(2)} s`);
  assert.deepEqual(s.said('free').map((e) => [e.whom, e.by, e.who]), [['shitou', 'kick', 'you']]);
  s.run(1);
  assert.equal(s.mole(), null);
  // By the control.
  s = scene();
  s.put(1.3, -40);
  s.st.use = true;
  t = 0;
  while (s.mate('shitou').held && t < 5) { s.step(); t += STEP; }
  assert.ok(Math.abs(t - R.kickTime) < 0.05, `${t.toFixed(2)} s`);
  // Two metres and a half off: nothing.
  s = scene();
  s.put(2.6, -38.9);
  s.st.use = true;
  s.run(3);
  assert.equal(s.mate('shitou').held, true);
  // Whoever is held themselves has no kick.
  s = heldPlayer();
  s.st.use = true;
  s.run(3);
  assert.equal(s.player.held, true);
});

test('freed by a kick: it comes before everything else within reach, a lift too', () => {
  const s = road();
  s.places([0, -28], [-1, -28], [1, -28], [0, -40]);
  s.still();
  s.special.make('mole', 0, -55);
  s.until('hold');
  s.put(1.2, -40);
  const use = s.campaign.part('use');
  use.offer({ id: 'mate:test', kind: 'mate', x: 1.3, z: -40, time: 3, still: true, verb: 'lift', on: () => true, done() {} });
  s.run(0.6);
  assert.equal(use.ring.id, 'kick:mole');
});

test('a grenade within 3 m: it lets go, hangs there stunned for two seconds above the ground, and is gone; in the ground it comes up for it; from farther off nothing', () => {
  const bang = (s, dx) => { const z = s.mole(); s.events.emit('explosion', { position: { x: z.pos.x + dx, y: 0.1, z: z.pos.z }, radius: 6, source: 'grenade' }); };
  const s = heldPlayer();
  s.run(0.5);
  bang(s, 3.2);
  assert.equal(s.phase(), 'hold');
  bang(s, 2.8);
  assert.equal(s.player.held, false);
  assert.deepEqual(s.said('free').map((e) => e.by), ['blast']);
  const z = s.mole();
  assert.equal(z.mind.motion, 'stun');
  const t = s.until('down');
  assert.ok(Math.abs(t - M.stun.seconds) < 0.05, `${t.toFixed(2)} s`);
  s.run(M.sink + 0.1);
  assert.equal(s.mole(), null);
  // On its way, and under the ring.
  for (const phase of ['dig', 'crack']) {
    const u = road();
    u.places([0, -40], [-1, -28], [0, -28], [1, -28]);
    u.still();
    u.special.make('mole', 0, -55);
    u.until(phase);
    u.run(0.2);
    bang(u, 1);
    assert.equal(u.phase(), 'stun', phase);
    u.run(M.rise + 0.05);
    assert.ok(!u.mole().mind.under && u.mole().mind.heap === 0, `${phase}: it is up`);
    u.run(M.stun.seconds + M.sink + 0.1);
    assert.equal(u.mole(), null, `${phase}: and gone`);
    assert.equal(u.player.held, false);
    assert.equal(u.said('hold').length, 0);
  }
});

test('a grenade beside one that sinks, kicked off or gone after a miss, does not bring it up again', () => {
  for (const how of ['kick', 'miss']) {
    const s = how === 'kick' ? heldPlayer() : road();
    if (how === 'kick') s.brain.kick('hui');
    else {
      s.places([0, -40], [-1, -28], [0, -28], [1, -28]);
      s.still();
      s.special.make('mole', 0, -55).mind.own.tries = M.again;
      s.until('crack');
      s.player.pos.z += M.escape + 1;
      s.until('down');
    }
    s.step();
    const z = s.mole();
    assert.equal(s.phase(), 'down', how);
    s.events.emit('explosion', { position: { x: z.pos.x + 1, y: 0.1, z: z.pos.z }, radius: 6, source: 'grenade' });
    assert.equal(s.phase(), 'down', `${how}: it goes on sinking`);
    s.run(M.sink + 0.1);
    assert.equal(s.mole(), null, `${how}: and is gone in its own time`);
  }
});

test('it lets go of one who goes down, who is put somewhere else, when the gate is held and when it is taken out of the run; and says each time what for', () => {
  const s = heldPlayer();
  s.ctx.debug.god = false;
  s.player.health = 5;
  s.run(1.2);
  assert.equal(s.player.downed, true, 'its bite brings them down like anything else');
  assert.equal(s.player.held, false);
  assert.deepEqual(s.said('free').map((e) => e.by), ['down']);

  const t = heldPlayer();
  t.player.pos.x += 3;
  t.step();
  assert.equal(t.player.held, false);
  assert.deepEqual(t.said('free').map((e) => e.by), ['away']);

  const g = heldPlayer();
  Object.defineProperty(g.campaign.part('road').director, 'state', { configurable: true, get: () => 'hold' });
  g.step();
  assert.equal(g.player.held, false);
  assert.deepEqual(g.said('free').map((e) => e.by), ['hold']);

  const r = heldPlayer();
  r.ctx.zombies.remove(r.mole());
  r.step();
  assert.equal(r.player.held, false);
  assert.deepEqual(r.said('free').map((e) => e.by), ['away']);
});

// ---- the companions --------------------------------------------------------------------------------------------------

test('the mind: out of the ring first; held, what can be done without a step; then the kick, before every lift but the player\'s', () => {
  const f = (more) => ({
    alive: true, down: false, lost: false, waiting: false, target: null, reloading: false, health: 100, boxes: 0, threat: Infinity,
    youDown: false, youHealth: 100, nearestToYou: false, mateDown: false, mateDownFor: 0, giver: false, boxNear: false, cracks: false, held: false, frees: false, ...more,
  });
  const N = CONFIG.campaign.squad;
  const all = { cracks: true, frees: true, youDown: true, nearestToYou: true, mateDown: true, mateDownFor: 60, target: {} };
  assert.equal(mind.decide(f(all)), 'dodge');
  assert.equal(mind.decide(f({ ...all, down: true })), 'slot');
  assert.equal(mind.decide(f({ ...all, cracks: false })), 'liftYou');
  assert.equal(mind.decide(f({ ...all, cracks: false, nearestToYou: false })), 'free');
  assert.equal(mind.decide(f({ frees: true, mateDown: true, mateDownFor: 60, target: {} })), 'free');
  assert.equal(mind.decide(f({ mateDown: true, mateDownFor: 60, target: {} })), 'liftMate');
  assert.equal(mind.decide(f({ ...all, held: true })), 'fight');
  assert.equal(mind.decide(f({ ...all, held: true, target: null })), 'slot');
  assert.equal(mind.decide(f({ ...all, held: true, health: N.selfBelow - 1, boxes: 1 })), 'heal');
  assert.deepEqual(mind.RULES.map((r) => r.name), ['unable', 'held', 'dodge', 'free', 'liftYou', 'liftMate', 'give', 'heal', 'fight', 'fetch', 'slot']);
});

test('the guns: a Mole that has somebody is the first of all, for everybody, in the player\'s aim too', () => {
  const N = CONFIG.campaign.squad;
  const human = { x: 0, z: 0, yaw: 0, alive: true, down: false, reloading: false };
  const me = { x: 3, z: 0, reach: 40 };
  const it = { x: 0, z: -12, asleep: false, hunts: false, strikes: false, onDowned: false, spits: false, onMate: false, grips: false };
  assert.equal(ruleOf(N, me, human, it), 0, 'the player aims at it');
  assert.equal(ruleOf(N, me, human, { ...it, grips: true }), 1);
  assert.equal(ruleOf(N, { ...me, reach: 5 }, human, { ...it, grips: true }), 0, 'out of the gun\'s reach all the same');
  // In a scene: walkers nearer to everybody, and the companion who is held as well shoots what has them.
  const s = road();
  s.places([0, -30], [-3, -30], [3, -30], [0, -40]);
  withMole({ mates: { kick: 0, late: 99, dodge: 0 } }, () => {
    s.special.make('mole', 0, -55);
    s.until('hold', 20, () => { if (s.phase() !== 'dig' && s.phase() !== 'crack') return; s.mates()[0].pos.set(-5, 0, -34); s.mates()[1].pos.set(3, 0, -30); s.mates()[2].pos.set(0, 0, -40); });
    const z = s.mole();
    for (const [x, zz] of [[-6, -30], [3, -24]]) s.spawnOne('walker', x, zz).speed = 0;
    s.run(0.6);
    const rows = s.campaign.snapshot().squad;
    for (const id of ['zhou', 'shitou']) assert.equal(rows.find((r) => r.id === id).target, z.id, id);
    assert.equal(rows.find((r) => r.id === 'shitou').doing, 'held');
    s.run(3);
    assert.ok(z.health < HEALTH - 40, `${z.health} left of it`);
  });
});

test('the companions free the player: the nearest within reach of a kick runs there and kicks, one second beside it; nobody lifts anybody before', () => {
  const s = road();
  s.places([0, -40], [-1, -35], [2, -33], [0, -34]);
  s.ctx.weapons.current.mag = 0;
  withMole({ mates: { dodge: 0 } }, () => {
    s.special.make('mole', 0, -55);
    // They stand where they are until it has the player.
    s.until('hold', 20, () => { s.mates()[0].pos.set(-1, 0, -35); s.mates()[1].pos.set(2, 0, -33); s.mates()[2].pos.set(0, 0, -34); });
    const kicker = s.campaign.part('squad').life;
    s.step();
    assert.equal(kicker.kicker, 'zhou', 'the nearest');
    let beside = 0;
    let kicking = 0;
    let nearest = Infinity;     // of the kicker to the line the player's own rounds take to the Mole, once the kick has begun
    let t = 0;
    while (s.player.held && t < 6) {
      s.step();
      t += STEP;
      const b = s.mate('zhou');
      const z = s.mole();
      if (z && s.player.held && Math.hypot(b.pos.x - z.pos.x, b.pos.z - z.pos.z) <= R.useRange) {
        beside += STEP;
        const lx = z.pos.x - s.player.pos.x;
        const lz = z.pos.z - s.player.pos.z;
        nearest = Math.min(nearest, Math.abs((b.pos.x - s.player.pos.x) * lz - (b.pos.z - s.player.pos.z) * lx) / Math.hypot(lx, lz));
      }
      if (s.player.held) assert.equal(s.campaign.snapshot().squad[1].doing, 'free');
      if (s.player.held && s.campaign.part('squad').figures()[0].pose === 'kick') kicking += STEP;
    }
    assert.ok(kicking > 0.6, `drawn kicking for ${kicking.toFixed(2)} s`);
    assert.ok(nearest > 0.6, `the kick is given from the side: ${nearest.toFixed(2)} m from the player's own line of fire`);
    assert.deepEqual(s.said('free').map((e) => [e.whom, e.by, e.who]), [['you', 'kick', 'zhou']]);
    assert.ok(Math.abs(beside - R.kickTime) < 0.1, `${beside.toFixed(2)} s beside it`);
    assert.ok(t < 3, `${t.toFixed(2)} s`);
    s.step();
    assert.equal(kicker.kicker, null);
  });
  // Too far for a kick: they shoot it, and no line of theirs passes the player nearer than it may.
  const far = road({ seed: 4442 });
  far.places([0, -44], [-3, -30], [3, -30], [0, -28]);
  withMole({ mates: { dodge: 0 } }, () => {
    far.special.make('mole', 0, -58);
    far.until('hold', 20, () => { far.mates()[0].pos.set(-4, 0, -32); far.mates()[1].pos.set(4, 0, -30); far.mates()[2].pos.set(-5, 0, -31); far.mates().forEach((m) => m.vel.set(0, 0, 0)); });
    const near = [];
    far.events.on('weapon:trace', (e) => {
      if (e.source !== 'squad') return;
      const m = far.mate(e.who).pos;
      const lx = e.to.x - m.x;
      const lz = e.to.z - m.z;
      const l = Math.hypot(lx, lz);
      const ox = far.player.pos.x - m.x;
      const oz = far.player.pos.z - m.z;
      const along = (ox * lx + oz * lz) / l;
      if (along > 0 && along < l) near.push(Math.abs(ox * lz - oz * lx) / l);
    });
    far.run(5);
    assert.ok(far.said('free').length === 1 && ['shot', 'kick'].includes(far.said('free')[0].by), JSON.stringify(far.said('free')));
    assert.ok(near.every((d) => d > 0.45), `a round ${Math.min(...near).toFixed(2)} m past the player`);
  });
});

test('the companions free one another too, but whoever is to lift the player lifts the player', () => {
  const s = road();
  withMole({ mates: { dodge: 0 } }, () => {
    s.places([0, -28], [-1, -34], [1, -30], [0, -40]);
    s.special.make('mole', 0, -52);
    s.until('hold', 20, () => { const m = s.mates(); m[0].pos.set(-1, 0, -34); m[1].pos.set(1, 0, -30); if (s.phase() !== 'hold') m[2].pos.set(0, 0, -40); s.player.pos.set(0, 0, -28); });
    assert.equal(s.row().whom, 'shitou');
    const life = s.campaign.part('squad').life;
    s.step();
    assert.equal(life.kicker, 'zhou');
    s.until('down', 5);
    assert.deepEqual(s.said('free').map((e) => [e.whom, e.by, e.who]), [['shitou', 'kick', 'zhou']]);
  });
  // The one next to both goes to the player, who has gone down since; the other one comes for the kick.
  const t = road();
  withMole({ mates: { dodge: 0, late: 0, come: 40 } }, () => {
    t.campaign.part('squad').guns.think = () => ({ target: null, reloading: 0 });
    const at = [[0, -34], [4, -30], [0, -40]];
    t.places([0, -30], ...at);
    t.special.make('mole', 0, -52);
    t.until('hold', 20, () => { t.mates().forEach((m, i) => { m.pos.set(at[i][0], 0, at[i][1]); m.vel.set(0, 0, 0); }); t.player.pos.set(0, 0, -30); });
    assert.equal(t.row().whom, 'shitou');
    t.ctx.debug.god = false;
    t.player.damage(5000, t.player.pos, 'acid');
    assert.equal(t.player.downed, true);
    t.step();
    t.step();
    const life = t.campaign.part('squad').life;
    assert.deepEqual([life.lifter, life.kicker], ['zhou', 'hui']);
    t.run(1);
    assert.deepEqual(t.campaign.snapshot().squad.slice(1, 3).map((r) => r.doing), ['lift', 'free']);
  });
});

test('the guns: a round that misses the Mole passes it on the side where the held one does not stand', () => {
  const s = road();
  // The player is held from the side, so that they and the Mole stand next to one another as the companions see them.
  const at = [[-1.2, -28], [-2.6, -27], [0.4, -28]];
  s.places([0, -40], ...at);
  s.player.yaw = Math.PI / 2;                         // looking west
  const pin = () => s.mates().forEach((m, i) => { m.pos.set(at[i][0], 0, at[i][1]); m.vel.set(0, 0, 0); });
  const near = [];
  s.events.on('weapon:trace', (e) => {
    if (e.source !== 'squad' || !s.player.held) return;
    const m = s.mate(e.who).pos;
    const lx = e.to.x - m.x;
    const lz = e.to.z - m.z;
    const l = Math.hypot(lx, lz);
    const along = ((s.player.pos.x - m.x) * lx + (s.player.pos.z - m.z) * lz) / l;
    if (along < l) near.push(Math.abs((s.player.pos.x - m.x) * lz - (s.player.pos.z - m.z) * lx) / l);
  });
  withMole({ mates: { dodge: 0, kick: 0, late: 99 } }, () => {
    s.special.make('mole', 0, -55);
    s.until('hold', 20, pin);
    assert.ok(Math.abs(s.mole().pos.x + M.grip) < 0.1 && Math.abs(s.mole().pos.z + 40) < 0.1, 'it stands west of them');
    s.mole().health = 1e6;
    s.mates().forEach((m) => { m.held = true; });     // (they shoot from where they stand)
    s.run(6);
  });
  assert.ok(near.length > 10, `${near.length} rounds went past`);
  assert.ok(Math.min(...near) > 0.45, `one ${Math.min(...near).toFixed(2)} m from the player`);
});

test('the companions and the ring: as often as the number says one sees it under their own feet, and is out of it before it closes; who does not see it is held', () => {
  const run = (dodge) => withMole({ mates: { dodge } }, () => {
    const s = ahead();
    s.special.make('mole', 0, -56);
    s.until('crack', 20);
    const e = s.said('crack')[0];
    const m = s.mate(e.whom);
    const at = { x: m.pos.x, z: m.pos.z };
    let moved = null;
    let t = 0;
    while (s.phase() === 'crack') { s.step(); t += STEP; if (moved === null && Math.hypot(m.pos.x - at.x, m.pos.z - at.z) > 0.3) moved = t; }
    return { sees: e.sees, phase: s.phase(), moved, away: Math.hypot(m.pos.x - e.x, m.pos.z - e.z), whom: e.whom };
  });
  const sees = run(1);
  assert.deepEqual([sees.sees, sees.phase, sees.whom], [true, 'up', 'shitou']);
  assert.ok(sees.moved > M.mates.after && sees.moved < M.mates.after + 0.25, `it set off after ${sees.moved} s`);
  assert.ok(sees.away > M.escape + 0.3, `${sees.away.toFixed(2)} m`);
  const blind = run(0);
  assert.deepEqual([blind.sees, blind.phase], [false, 'hold']);
  // Of many rings about that share.
  const s = road();
  s.still();
  let saw = 0;
  const n = 60;
  for (let i = 0; i < n; i++) {
    s.places([0, -28], [-1, -29], [1, -29], [0, -40]);
    const z = s.special.make('mole', 0, -41.5);
    s.until('crack', 3);
    if (s.said('crack').at(-1).sees) saw++;
    s.ctx.zombies.remove(z);
    s.step();
    s.mates().forEach((m) => { m.held = false; });
  }
  assert.ok(Math.abs(saw / n - M.mates.dodge) < 0.2, `${saw} of ${n}`);
});

test('a companion who is held stays where they are, however far the player goes, and says so; the bite reaches them as a blow does', () => {
  const s = ahead();
  withMole({ mates: { dodge: 0, kick: 0, late: 99 } }, () => {
    s.campaign.part('squad').guns.think = () => ({ target: null, reloading: 0 });   // nobody shoots
    s.special.make('mole', 0, -56);
    s.until('hold', 20);
    const m = s.mate('shitou');
    const at = { x: m.pos.x, z: m.pos.z };
    s.keys(0, -1);
    s.run(4, () => assert.ok(m.pos.x === at.x && m.pos.z === at.z));
    assert.ok(Math.hypot(s.player.pos.x - at.x, s.player.pos.z - at.z) > 20, 'the player has left');
    const row = s.campaign.snapshot().squad.find((r) => r.id === 'shitou');
    assert.deepEqual([row.held, row.doing], [true, 'held']);
    assert.ok(s.of('campaign:squad:hurt').filter((e) => e.who === 'shitou').length >= 7);
    assert.ok(m.health < 100 && m.health > 100 - BITE * 4 - 1, `${m.health}`);
  });
});

// ---- when one comes -----------------------------------------------------------------------------------------------------

test('when: not in a tide, the lull after it, a hold or a rest, and not while anybody lies on the ground; at least `every` seconds after the last was gone, and `first` seconds into a try', () => {
  const s = road({ seed: 4443 });
  s.stand = () => {};
  s.places([12, -140], [13, -138], [11, -138], [12, -145]);
  s.still();
  const facts = { metres: 300, zone: 'market', clock: 100, time: 100, state: 'quiet', resting: false };
  const asks = (more) => { let n = 0; for (let i = 0; i < 40; i++) if (s.brain.due({ ...facts, ...more })) n++; return n; };
  assert.ok(asks({}) > 0 && asks({ state: 'dread' }) > 0);
  assert.equal(asks({ time: M.first - 0.1 }), 0, 'whoever begins again at a checkpoint looks round them first');
  assert.ok(asks({ time: M.first }) > 0);
  for (const state of ['tide', 'lull', 'hold', 'rest']) assert.equal(asks({ state }), 0, state);
  assert.equal(asks({ resting: true }), 0);
  assert.equal(asks({ zone: 'bridge' }), 0);
  s.mates()[0].downed = true;
  assert.equal(asks({}), 0, 'somebody lies there');
  s.mates()[0].downed = false;
  assert.ok(asks({}) > 0);
  // One is gone, however: the next not before `every` seconds.
  s.special.make('mole', 12, -130);
  s.ctx.zombies.damage(s.mole(), 1, { source: 'bullet' });
  s.ctx.zombies.remove(s.mole());
  s.step();
  const now = s.special.log.at(-1).end;
  assert.equal(asks({ time: now + M.every - 1 }), 0);
  assert.ok(asks({ time: now + M.every }) > 0);
});

test('nothing is left behind: a run that ends with somebody held begins the next with nobody held, no Mole and the player\'s feet free', () => {
  const s = heldPlayer();
  assert.equal(s.player.held, true);
  s.campaign.leave();
  assert.ok(!('held' in s.player));
  assert.ok(s.mates().every((m) => m.held !== true));
  s.start();
  assert.equal(s.campaign.part('specials').alive('mole'), null);
  assert.equal(s.player.held, false);
  assert.deepEqual(s.campaign.snapshot().specials.mole.phase, null);
  s.keys(0, 1);
  const z = s.player.pos.z;
  s.run(0.5);
  assert.ok(Math.abs(s.player.pos.z - z) > 0.3, 'they walk');
});
