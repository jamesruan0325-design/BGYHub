// Scene tests of what the second game mode asks of the player's body (src/player.js), run in Node:
// the real player in a stand-in game with no world and no horde. What it pins: regeneration stops at
// player.regenCap, which starts as CONFIG.player.regenCap and which reset() leaves alone; without a
// floor a blow that takes the last health kills, as it always did; with one, health stops at 1, the
// player lives, player:died is not emitted and the floor is called with the damage that was cut off,
// for that blow and for every blow after it; down, the body crawls at crawlSpeed, does not sprint,
// jump or regenerate, and reset() stands it up again. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';
import { createPlayer } from '../src/player.js';

const STEP = 1 / 60;
const P = CONFIG.player;

/** A player in a stand-in game. `heard` collects player:hurt (amount, health, kind) and player:died. */
function scene() {
  const events = createEvents();
  const heard = [];
  events.on('player:hurt', (e) => heard.push({ name: 'hurt', amount: e.amount, health: e.health, kind: e.kind }));
  events.on('player:died', () => heard.push({ name: 'died' }));
  events.on('player:jump', () => heard.push({ name: 'jump' }));
  const input = { state: { moveX: 0, moveY: 0, lookX: 0, lookY: 0, sprint: false, ads: false, jumpPressed: false } };
  const ctx = { config: CONFIG, events, camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 300), input, debug: { god: false } };
  const player = createPlayer(ctx);
  ctx.player = player;
  player.reset();
  const run = (seconds, st = {}) => {
    Object.assign(input.state, { moveX: 0, moveY: 0, sprint: false, jumpPressed: false }, st);
    for (let i = 0, n = Math.round(seconds / STEP); i < n; i++) player.update(STEP);
  };
  const speed = () => Math.hypot(player.vel.x, player.vel.z);
  return { ctx, player, heard, run, speed };
}

test('player scene: a mode\'s fields start as the wave game has them', () => {
  const { player } = scene();
  assert.equal(player.regenCap, P.regenCap);
  assert.equal(player.floor, null);
  assert.equal(player.downed, false);
  assert.equal(player.crawlSpeed, 0);
});

test('player scene: regeneration stops at player.regenCap, and reset() leaves the cap alone', () => {
  const s = scene();
  s.player.damage(95, null, 'acid');
  assert.equal(s.player.health, 5);
  s.run(P.regenDelay + (P.regenCap - 5) / P.regenRate + 2);
  assert.equal(s.player.health, P.regenCap, 'the released cap');

  const t = scene();
  t.player.regenCap = 25;
  t.player.damage(95, null, 'acid');
  t.run(P.regenDelay + 1);
  assert.ok(t.player.health > 5 && t.player.health < 25, `on its way up: ${t.player.health}`);
  t.run(60);
  assert.equal(t.player.health, 25, 'the mode\'s cap');
  t.player.reset();
  assert.equal(t.player.regenCap, 25, 'who set the cap puts it back, not reset()');
  assert.equal(t.player.health, t.player.maxHealth);
  // Health above the cap is left where it is.
  t.player.damage(10, null, 'acid');
  t.run(30);
  assert.equal(t.player.health, t.player.maxHealth - 10);
});

test('player scene: without a floor the blow that takes the last health kills', () => {
  const s = scene();
  assert.equal(s.player.damage(40, null, 'acid'), 40);
  assert.equal(s.player.damage(500, null, 'explosion'), 60, 'what there was');
  assert.equal(s.player.health, 0);
  assert.equal(s.player.alive, false);
  assert.deepEqual(s.heard, [
    { name: 'hurt', amount: 40, health: 60, kind: 'acid' },
    { name: 'hurt', amount: 60, health: 0, kind: 'explosion' },
    { name: 'died' },
  ]);
});

test('player scene: with a floor health stops at 1 and the floor is told what was cut off, each time', () => {
  const s = scene();
  const calls = [];
  const source = new THREE.Vector3(3, 0, 4);
  s.player.floor = (cut, sourcePos, kind) => calls.push({ cut, sourcePos, kind });
  assert.equal(s.player.damage(30, null, 'acid'), 30);
  assert.equal(calls.length, 0, 'a blow that leaves health above 1 is an ordinary blow');
  assert.equal(s.player.damage(200, source, 'explosion'), 69, 'only down to 1');
  assert.equal(s.player.health, 1);
  assert.equal(s.player.alive, true);
  assert.deepEqual(calls, [{ cut: 131, sourcePos: source, kind: 'explosion' }]);
  // Every further blow is cut off whole and told as well: it is what a hit costs somebody who is down.
  assert.equal(s.player.damage(15, null, 'acid'), 0);
  assert.equal(s.player.health, 1);
  assert.equal(s.player.alive, true);
  assert.deepEqual(calls[1], { cut: 15, sourcePos: null, kind: 'acid' });
  assert.deepEqual(s.heard, [
    { name: 'hurt', amount: 30, health: 70, kind: 'acid' },
    { name: 'hurt', amount: 69, health: 1, kind: 'explosion' },
    { name: 'hurt', amount: 0, health: 1, kind: 'acid' },
  ], 'the blows are told as blows, and nobody died');
  // The floor is taken away again: the next blow kills.
  s.player.floor = null;
  s.player.damage(15, null, 'acid');
  assert.equal(s.player.alive, false);
});

test('player scene: a blow that lands exactly on 1 health is not cut off, and melee grace still holds', () => {
  const s = scene();
  let calls = 0;
  s.player.floor = () => { calls += 1; };
  assert.equal(s.player.damage(99, null, 'acid'), 99);
  assert.equal(s.player.health, 1);
  assert.equal(calls, 0);
  assert.equal(s.player.damage(20, null, 'melee'), 0);
  assert.equal(calls, 1);
  assert.equal(s.player.damage(20, null, 'melee'), 0, 'a second bite inside the grace time does not count');
  assert.equal(calls, 1);
});

test('player scene: down, the body crawls at crawlSpeed and neither sprints, jumps nor regenerates', () => {
  const s = scene();
  s.player.floor = () => { s.player.downed = true; };
  s.player.crawlSpeed = 0.8;
  s.player.damage(500, null, 'acid');
  assert.equal(s.player.downed, true);
  const stamina = s.player.stamina;
  s.heard.length = 0;
  s.run(2, { moveY: 1, sprint: true, jumpPressed: true });
  assert.ok(Math.abs(s.speed() - 0.8) < 1e-6, `crawling at ${s.speed()} m/s`);
  assert.equal(s.player.sprinting, false);
  assert.equal(s.player.stamina, stamina, 'crawling costs no stamina');
  assert.equal(s.player.onGround, true);
  assert.deepEqual(s.heard, [], 'no jump');
  s.run(P.regenDelay + 30, { moveY: 1 });
  assert.equal(s.player.health, 1, 'no regeneration while down');

  // On its feet again (the mode clears the flag and gives the health it gives).
  s.player.downed = false;
  s.player.health = 25;
  s.run(2, { moveY: 1 });
  assert.ok(Math.abs(s.speed() - P.walkSpeed) < 1e-6, `walking at ${s.speed()} m/s`);
  s.run(2, { moveY: 1, sprint: true });
  assert.equal(s.player.sprinting, true);

  // Without a crawl speed a downed body stays where it lies.
  s.player.downed = true;
  s.player.crawlSpeed = 0;
  s.run(2, { moveY: 1, sprint: true });
  assert.ok(s.speed() < 1e-9, `no crawl speed: ${s.speed()} m/s`);
  s.player.reset();
  assert.equal(s.player.downed, false, 'a new run starts standing');
});
