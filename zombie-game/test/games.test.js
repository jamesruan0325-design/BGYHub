// Tests of the switch between the two games (src/games.js) and of how main.js uses it. The switch
// is run for real, in a stand-in context whose worlds, path fields and drums only record what is
// asked of them; main.js needs a page and a WebGL context, so what it does with the switch is read
// from its source (as test/zombies.test.js reads the zombie record). What it pins: a start that
// asks for the campaign in a build that holds none is refused with one warning and nothing else;
// the same game again changes nothing, so a page that only plays waves never shows, hides or swaps
// anything; into the campaign the arena is hidden and its drums put away; back, the campaign
// leaves and the arena's three are in the context again; and in main.js the refusal comes before
// anything is touched, the record is guarded, and the wave block is the wave game's. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createGames, GAMES } from '../src/games.js';

/** A context with an arena that records every call made to it, in order. */
function scene() {
  const calls = [];
  const warnings = [];
  const ctx = {
    world: { name: 'arena world', setVisible: (on) => calls.push(`arena.world.setVisible(${on})`) },
    nav: { name: 'arena nav' },
    barrels: { name: 'arena barrels', setActive: (on) => calls.push(`arena.barrels.setActive(${on})`) },
  };
  const arena = { world: ctx.world, nav: ctx.nav, barrels: ctx.barrels };
  const games = createGames(ctx, { warn: (message) => warnings.push(message) });
  /** A campaign as src/campaign/index.js will hand one over: enter() puts its own three into the context. */
  const level = { world: { name: 'level world' }, nav: { name: 'level nav' }, barrels: { name: 'level barrels' } };
  const campaign = {
    enter(options) { calls.push(`campaign.enter(${JSON.stringify(options)})`); ctx.world = level.world; ctx.nav = level.nav; ctx.barrels = level.barrels; },
    leave() { calls.push('campaign.leave()'); },
    step() { calls.push('campaign.step()'); },
  };
  const held = () => ({ game: ctx.game, world: ctx.world, nav: ctx.nav, barrels: ctx.barrels, campaign: ctx.campaign });
  return { ctx, games, arena, level, campaign, calls, warnings, held };
}

test('games: a page starts in the wave game, with no campaign and the arena kept by name', () => {
  const s = scene();
  assert.deepEqual(GAMES, ['wave', 'campaign']);
  assert.equal(s.ctx.game, 'wave');
  assert.equal(s.ctx.campaign, null);
  assert.deepEqual(s.ctx.arena, s.arena);
  assert.equal(s.games.arena, s.ctx.arena);
  assert.deepEqual(s.calls, []);
});

test('games: a start names the wave game unless it asks for another', () => {
  const s = scene();
  for (const payload of [undefined, null, {}, { game: 'wave' }, { game: undefined }, { game: null }, { type: 'click' }]) {
    assert.equal(s.games.wanted(payload), 'wave', JSON.stringify(payload));
  }
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(s.calls, []);
});

test('games: with no campaign registered, a start that asks for it is refused: one warning, nothing changed', () => {
  const s = scene();
  const before = s.held();
  assert.equal(s.games.wanted({ game: 'campaign' }), null);
  assert.equal(s.warnings.length, 1, 'one warning');
  assert.match(s.warnings[0], /refused/);
  assert.match(s.warnings[0], /no campaign/);
  assert.deepEqual(s.held(), before, 'the context holds what it held');
  assert.deepEqual(s.calls, [], 'nothing was shown, hidden or put away');
  // Asked again, it is refused again, with one warning for each asking.
  assert.equal(s.games.wanted({ game: 'campaign', chapter: 'c1' }), null);
  assert.equal(s.warnings.length, 2);
  // A game nobody knows is refused the same way.
  assert.equal(s.games.wanted({ game: 'versus' }), null);
  assert.equal(s.warnings.length, 3);
  assert.match(s.warnings[2], /versus/);
  assert.deepEqual(s.held(), before);
  // And the switch itself cannot be forced past the refusal.
  assert.throws(() => s.games.enter('campaign'), /no campaign/);
  assert.deepEqual(s.held(), before);
  assert.deepEqual(s.calls, []);
});

test('games: without options a refusal goes to console.warn, once', () => {
  const ctx = { world: {}, nav: {}, barrels: {} };
  const games = createGames(ctx);
  const real = console.warn;
  const seen = [];
  console.warn = (...args) => seen.push(args);
  try {
    assert.equal(games.wanted({ game: 'campaign' }), null);
  } finally {
    console.warn = real;
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0].length, 1);
  assert.match(seen[0][0], /^\[game\] start refused/);
});

test('games: the same game again changes nothing', () => {
  const s = scene();
  const before = s.held();
  s.games.enter('wave');
  s.games.enter('wave');
  assert.deepEqual(s.held(), before);
  assert.deepEqual(s.calls, [], 'a page that only plays waves never shows, hides or swaps anything');
});

test('games: register() takes a campaign that can be run and refuses one that cannot', () => {
  const s = scene();
  assert.throws(() => s.games.register(null), /enter\(\)/);
  assert.throws(() => s.games.register({ enter() {}, leave() {} }), /step\(\)/);
  assert.equal(s.ctx.campaign, null);
  assert.equal(s.games.register(s.campaign), s.campaign);
  assert.equal(s.ctx.campaign, s.campaign);
  assert.equal(s.games.wanted({ game: 'campaign' }), 'campaign');
  assert.equal(s.games.wanted(), 'wave');
  assert.deepEqual(s.warnings, []);
  assert.deepEqual(s.calls, [], 'registering shows and starts nothing');
});

test('games: into the campaign the arena is hidden and its drums put away; back, the arena is as it was', () => {
  const s = scene();
  s.games.register(s.campaign);

  s.games.enter('campaign');
  assert.equal(s.ctx.game, 'campaign');
  assert.deepEqual(s.calls, ['arena.world.setVisible(false)', 'arena.barrels.setActive(false)']);
  // main.js resets the shared systems now, then calls the campaign's enter(), which brings its level.
  s.ctx.campaign.enter({ game: 'campaign' });
  assert.equal(s.ctx.world, s.level.world);
  assert.deepEqual(s.ctx.arena, s.arena, 'the arena is still known by name');

  // A restart of the campaign: the same game again.
  s.calls.length = 0;
  s.games.enter('campaign');
  assert.deepEqual(s.calls, []);

  s.games.enter('wave');
  assert.equal(s.ctx.game, 'wave');
  assert.deepEqual(s.calls, ['campaign.leave()', 'arena.world.setVisible(true)', 'arena.barrels.setActive(true)']);
  assert.equal(s.ctx.world, s.arena.world);
  assert.equal(s.ctx.nav, s.arena.nav);
  assert.equal(s.ctx.barrels, s.arena.barrels);
  assert.equal(s.ctx.campaign, s.campaign, 'the campaign stays registered');
});

// ---- main.js: how the switch is used ---------------------------------------------------------
const MAIN = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

/** The source of a function of main.js, by its first line, up to the line that closes it at the same indent. */
function codeOf(head) {
  const start = MAIN.indexOf(head);
  assert.ok(start >= 0, `main.js has no "${head}"`);
  const indent = /^ */.exec(MAIN.slice(MAIN.lastIndexOf('\n', start) + 1))[0];
  const end = MAIN.indexOf(`\n${indent}}`, start);
  return MAIN.slice(start, end);
}

/** The statements of a piece of source, without comments and blank lines. */
const statements = (code) => code.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter(Boolean);

test('main.js: a start asks the switch first, and a refusal returns before anything is touched', () => {
  const lines = statements(codeOf('function startRun(payload) {'));
  assert.deepEqual(lines.slice(0, 3), [
    'function startRun(payload) {',
    'const game = games.wanted(payload);',
    'if (game === null) return;',
  ]);
  // After the refusal, a wave start does what it always did, in the order it always did it; the
  // two steps between are nothing in the wave game (the same game again) and the campaign's alone.
  assert.deepEqual(lines.slice(3), [
    'if (halted || pictureLost()) return;',
    'bankRun();',
    'audio.unlock();',
    'input.requestLock();',
    'enterGame(game);',
    'resetRun();',
    "if (game === 'campaign') ctx.campaign.enter(payload);",
    "setMode('playing');",
    'hud.showScreen(null);',
    "events.emit('game:start', {});",
  ]);
  // A press goes through askRun(): on a site's page an advertisement may come first, on the game's own there is no portal.
  assert.match(MAIN, /events\.on\('ui:start', askRun\);/);
  const ask = statements(codeOf('function askRun(payload) {'));
  assert.match(ask[1], /^if \(portal === null \|\| .*\) \{ startRun\(payload\); return; \}$/, 'without a portal a press is a start and nothing else');
  assert.match(MAIN, /const portal = ZG_PORTAL \? createPortal\(.*\) : null;/);
  // What a site's page adds to the loop and to the scene a chapter ends with is nothing on the game's own.
  assert.match(MAIN, /const held = portal !== null && portal\.holds\(\);/);
  assert.match(MAIN, /!\(portal !== null && portal\.returning\(\)\)\) seenOff\.scene\.skip\(\);/);
  assert.match(MAIN, /if \(portal !== null\) setTimeout\(skipScene, 120\);\s+else skipScene\(\);/);
  assert.match(MAIN, /events\.on\('ui:restart', \(\) => askRun\(ctx\.game === 'campaign' \? \{ game: 'campaign', chapter: ctx\.campaign\.chapter\.id \} : \{ game: ctx\.game \}\)\);/);
  assert.match(MAIN, /start: startRun,/, 'window.__game.start takes the payload');
  assert.match(MAIN, /game: ctx\.game,\n\s+mode: state\.mode,/, 'snapshot() names the game');
});

test('main.js: the record, the end of a run and the three listeners are the wave game\'s', () => {
  const guard = "if (ctx.game !== 'wave') return;";
  for (const head of ['function commitBest(stats) {', 'function bankRun() {', 'function gameOver() {']) {
    assert.equal(statements(codeOf(head))[1], guard, `${head} starts with the guard`);
  }
  for (const name of ['zombie:killed', 'player:hurt', 'player:died']) {
    const at = MAIN.indexOf(`events.on('${name}', `);
    assert.ok(at >= 0, `main.js listens to ${name}`);
    assert.equal(statements(MAIN.slice(at, at + 400))[1], guard, `the listener of ${name} starts with the guard`);
  }
  // The only write of the record is inside commitBest, behind its guard.
  assert.equal(MAIN.split("saveJSON('best'").length - 1, 1);
  assert.ok(codeOf('function commitBest(stats) {').includes("saveJSON('best', best)"));
});

test('main.js: the world, the path field and the drums are read from the context at each use', () => {
  assert.doesNotMatch(MAIN, /const \{[^}]*\b(world|nav|barrels)\b[^}]*\} = ctx;/, 'none of the three is taken out of the context once');
  const body = MAIN.slice(MAIN.indexOf('const games = createGames(ctx);'));
  const bare = body.split('\n').filter((l) => /(^|[^.\w])(world|nav|barrels)\.\w+\(/.test(l.replace(/\/\/.*$/, '')));
  assert.deepEqual(bare, [], 'no call on a captured world, nav or barrels');
  // The wave block of a step is the wave game's; the campaign steps in its place.
  const step = statements(codeOf('function stepPlaying(dt) {'));
  const open = step.indexOf("if (ctx.game === 'wave') {");
  const other = step.indexOf('} else {');
  assert.ok(open > 0 && other > open);
  assert.ok(step.indexOf('navTimer -= dt;') > open && step.indexOf('navTimer -= dt;') < other);
  assert.ok(step.findIndex((l) => l.startsWith('const res = director.update(')) < other);
  assert.equal(step[other + 1], 'ctx.campaign.step(dt);');
  assert.deepEqual(step.slice(other + 2, other + 6), ['}', 'zombies.update(dt);', 'ctx.barrels.update(dt);', 'pickups.update(dt);']);
});
