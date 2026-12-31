// The arithmetic of tools/lib/bus-count.mjs: what a run file says of the end at the Route 13 bus, and
// the rows 30, 31, 34 and 35 of the band table; and that what it collects in the page is what the
// events say. The records are made up here, in the form collectBus() writes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { busOf, busAmong, busLines, collectBus, BUS_LIMITS } from '../tools/lib/bus-count.mjs';
import { rowOf, table, bands } from '../tools/campaign-band.mjs';

const EVENTS = (t0, more = []) => [[t0, 'seat', 0, 'zhou'], [t0 + 2, 'board', 0, 'zhou'], ...[5, 25, 45, 65, 85].map((s, i) => [t0 + s, 'try', i + 1, 'zhou']), [t0 + 85, 'catch', 5, 'zhou'], [t0 + 88, 'door', 5, 'zhou'], ...more];
const tried = (n, more = {}) => ({ try: n, from: n === 1 ? 'start' : 'hall', events: [], clock: null, health: { at: null, door: null, board: null }, falls: [], dead: [], hurts: [], ends: { time: 300, failed: true, lost: 'bar', t: 0, state: 'waiting', aboard: null, left: null }, samples: [], ...more });
const leaves = (n, t0, aboard, more = {}) => tried(n, {
  events: EVENTS(t0, [[t0 + 95, 'board', 5, 'you'], [t0 + 97, 'leave', 5, 'zhou']]), clock: 250, health: { at: 60, door: 40, board: 38 },
  ends: { time: t0 + 97, failed: false, lost: null, t: 88, state: 'left', aboard, left: ['hui', 'shitou', 'zhou'].filter((id) => !aboard.includes(id)) }, ...more,
});
const FOUR = ['you', 'zhou', 'hui', 'shitou'];
const raw = (tries, more = {}) => ({ tries, made: [], stuck: [], ...more });

test('the block: no bus is no block; a try that never touched the door has nothing; one that left has its seconds from the hand on the door', () => {
  assert.equal(busOf(null), null);
  assert.equal(busOf(raw([])), null);
  const b = busOf(raw([tried(1), leaves(2, 14, FOUR, { falls: [[34, 'hui'], [110, 'you']], dead: [[60, 'hui']], hurts: [[20, 10, 'melee'], [30, 5.4, 'melee']], samples: [[1, 60, 4, -309, 5, 9, 2], [30, 50, 4, -309, 9, 3, 2]] })], { made: [[2, 20, 1, -300, 0, 0], [2, 21, 1, -300, 1, 1], [2, 22, 1, -300, 0, 1]], stuck: [[2, 40, 'walker', 1, -300]] }));
  assert.deepEqual([b.made, b.inView, b.edgeInView, b.seen.length, b.stuck.length], [3, 1, 2, 2, 1]);
  assert.deepEqual([b.tries[0].began, b.tries[0].left, b.tries[0].driver], [null, false, null]);
  const t = b.tries[1];
  assert.deepEqual([t.from, t.began, t.clock, t.driver, t.tries, t.door, t.aboardAt, t.left, t.aboard, t.behind], ['hall', 14, 250, ['zhou'], [5, 25, 45, 65, 85], 88, 95, true, FOUR, []]);
  assert.deepEqual([t.falls, t.dead, t.harm, t.most], [[[34, 20, 'hui'], [110, 96, 'you']], [[60, 46, 'hui']], 15, 9]);
});

const row = (bot, done, tries, more = {}) => ({ bot, done, bus: busOf(raw(tries, more)) });

test('row 30: the first try at the bus of every run that started it; the four aboard among the finished runs; each held to its own limit', () => {
  const lost = (n, t0, why) => tried(n, { events: EVENTS(t0).slice(0, 4), clock: 240, health: { at: 50, door: null, board: null }, ends: { time: t0 + 40, failed: true, lost: why, t: 40, state: 'trying', aboard: null, left: null } });
  const rows = [
    row('newcomer', true, [tried(1), leaves(2, 13, FOUR)]),                        // lost before the yard: its first at the bus counts
    row('newcomer', true, [lost(1, 200, 'bar'), leaves(2, 12, ['you', 'zhou'])]),  // lost there once
    row('newcomer', true, [leaves(1, 210, FOUR)]),
    row('newcomer', true, [leaves(1, 220, ['you', 'zhou', 'hui'])]),
    row('newcomer', false, [tried(1)]),                                            // never came to it
    { bot: 'newcomer', done: true, bus: null },                                    // a chapter without one
  ];
  const b = busAmong(rows);
  assert.deepEqual([b.runs, b.begun, b.leave.k, b.leave.n, b.limit, b.leaveOk], [5, 5, 3, 4, BUS_LIMITS.leave.newcomer, false]);
  assert.deepEqual([b.four.k, b.four.n, b.fourJudged, b.fourOk, b.count], [2, 4, true, true, { 2: 1, 3: 1, 4: 2 }]);
  assert.deepEqual([b.lost, b.again, b.againOk], [{ bar: 1 }, [13, 12], true]);
  assert.equal(busAmong(rows.slice(2, 4)).leaveOk, true);
  assert.equal(busAmong([row('shooter', true, [leaves(1, 210, FOUR)])]).limit, BUS_LIMITS.leave.bot);
  assert.equal(busAmong([row('shooter', true, [leaves(1, 210, FOUR)])]).fourOk, null, 'the band of the four is the newcomer\'s');
  assert.equal(busAmong([row('idle', true, [leaves(1, 210, FOUR)])]).leaveOk, null, 'a player who does nothing is not held to it');
  assert.equal(busAmong([row('newcomer', true, [tried(1), leaves(2, BUS_LIMITS.retry + 1, FOUR)])]).againOk, false);
});

test('the lines: none without a bus; a fault is marked and nothing else is', () => {
  assert.deepEqual(busLines(busAmong([{ bot: 'shooter', done: true, bus: null }])), []);
  const good = busLines(busAmong([row('newcomer', true, [leaves(1, 210, FOUR)]), row('newcomer', true, [leaves(1, 210, ['you', 'zhou'])])]));
  assert.equal(good.length, 4);
  assert.deepEqual(good.map((l) => Number(l.trim().split(' ')[0])), [30, 31, 34, 35]);
  assert.ok(good.every((l) => !l.includes('!')), good.join('\n'));
  const bad = busLines(busAmong([row('newcomer', true, [leaves(1, 210, FOUR)], { made: [[1, 1, 0, -300, 1, 1]], stuck: [[1, 30, 'walker', 0, -300]] })]));
  assert.ok(bad[1].includes('in view 1') && bad[1].includes('!'));
});

test('the band table: a run file with the block has the rows, one without has none', () => {
  const file = (bus) => ({
    page: 'desktop', seed: 5001, bot: 'shooter', end: { state: 'done', metres: 352, zone: 'yard', clock: 300, time: 310, health: 50, road: { mostAlive: 12, stuckSeconds: 0 } },
    director: { shares: { quiet: 0.3, dread: 0.4, tide: 0.2, lull: 0.1, hold: 0 }, tides: [], outside: 199 }, created: [], inView: 0, edgeInView: 0, kills: [], hurts: [], death: null,
    worst: { calls: { calls: 40 }, triangles: { triangles: 30000 } }, fields: { meanMs: 0.2, maxMs: 0.6 }, stuck: { seconds: 0 }, errors: [], waveGame: {}, ...(bus ? { bus } : null),
  });
  assert.equal(bands([rowOf(file(busOf(raw([leaves(1, 210, FOUR)]))))]).bus.runs, 1);
  const lines = (bus) => table([rowOf(file(bus))], 'shooter').join('\n');
  assert.match(lines(busOf(raw([leaves(1, 210, FOUR)]))), /30 leaving with the bus/);
  assert.doesNotMatch(lines(null), /leaving with the bus/);
});

test('what is collected in the page: the events, who fell while the bus was being started, the health at the door, who is stuck', () => {
  const heard = {};
  const zombies = { list: [] };
  const player = { health: 80, pos: { x: 4, z: -309 } };
  const bus = { clock: { state: 'waiting', t: 0 } };
  const at = { time: 100, clock: 90, tries: 1 };
  const campaign = {
    part: (id) => (id === 'bus' ? bus : null), snapshot: () => ({ clock: at.clock, checkpoint: { reached: 'hall', resumed: true } }),
    chapter: { level: { events: [{ kind: 'gate', zone: 'road' }, { kind: 'bus', zone: 'yard' }], zoneAt: (x, z) => (z < -285 ? { id: 'yard' } : null) } },
  };
  const c = collectBus({ hear: (name, fn) => { heard[name] = fn; }, now: () => at.time, tryNo: () => at.tries, campaign, ctx: { player, zombies, survivors: [player, { alive: true }, { alive: true, downed: true }, { alive: false }] } });
  heard['campaign:squad:down']({ who: 'hui' });
  c.step();
  assert.deepEqual([c.records.tries.length, c.records.tries[0].from, c.records.tries[0].falls], [1, 'hall', []], 'a fall before the hand is not the event\'s');
  bus.clock.state = 'seat';
  heard['campaign:bus']({ phase: 'seat', n: 0, who: 'zhou' });
  zombies.list.push({ id: 7, alive: true, dormant: false, state: 'chase', type: 'walker', def: {}, pos: { x: 15, z: -300 } }, { id: 8, alive: true, dormant: false, state: 'chase', type: 'walker', def: {}, pos: { x: 4, z: -307.5 } });
  for (let i = 0; i < 12 * 60; i++) { at.time += 1 / 60; bus.clock.t += 1 / 60; c.step(); }
  heard['campaign:down']({});
  heard['player:hurt']({ amount: 12, kind: 'melee' });
  player.health = 33;
  heard['campaign:bus']({ phase: 'door', n: 5, who: 'zhou' });
  heard['campaign:end']({ failed: false, aboard: ['you'], left: ['hui'] });
  const t = c.records.tries[0];
  assert.deepEqual([t.clock, t.health.at, t.health.door, t.falls.map((f) => f[1]), t.hurts.length, t.samples.length], [90, 80, 33, ['you'], 1, 12]);
  assert.deepEqual(t.samples.at(-1).slice(1), [80, 4, -309, 2, 1.5, 1], 'health, place, awake, the nearest, companions on their feet');
  assert.deepEqual(c.records.stuck.map((s) => [s[2], s[3]]), [['walker', 15]], 'once, ten seconds after it last moved; one that is at somebody is not stuck');
  c.made(5, -300, true, true);
  c.made(5, -200, true, true);
  assert.equal(c.records.made.length, 1, 'the yard\'s alone');
  // It stands alone: its text is what the page gets.
  assert.doesNotThrow(() => new Function(`return ${collectBus.toString()}`)());
});
