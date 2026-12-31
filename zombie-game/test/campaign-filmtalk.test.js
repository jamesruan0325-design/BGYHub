// Tests in Node of what is said before the sheet (src/campaign/filmtalk.js, and the rules of
// src/campaign/squadtalk.js it lives by): the real campaign, the real second chapter and its real clock.
//
// What it pins: every line in both languages with the speaker's name before it, and by whom; which of the four
// openings, by who was left behind at the end of chapter 1; that nothing of the road's own talk that would speak
// against the law is said there; that each line is said when it is true and once; that what belongs to the story
// is not told again by the next try; that between the line on the ground and the changed reel two lines are said
// and no more; that a line of the machine is said by whoever minds it, and by nobody when nobody does; and that a
// player who walks alone hears the voice behind the door and nobody else. And of the first-time lines
// (src/campaign/coach.js): the five of the film, each at its occasion and once for a save, said to a run of one as
// well; and that nobody who stands before a sheet is called asleep.
// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CONFIG } from '../src/config.js';
import { stage, withSquad, NORTH, STEP } from '../tools/lib/squad-stage.js';
import { stringTables } from '../src/i18n.js';
import { LINES, LINE_KEY, RANKS, SPEAKERS } from '../src/campaign/squadtalk.js';

const { DOOR_LINE, DOOR_VOICE, FILM_LINES, FILM_MOST, MOST_THERE, SILENT, openingOf } = await import('../src/campaign/filmtalk.js');
const { STORE_LINES } = await import('../src/campaign/storeout.js');
const { COACH_LINES, FILM_COACH } = await import('../src/campaign/coach.js');
const { LEVEL } = await import('../src/campaign/levels/c2-willow.js');

const FILM = CONFIG.campaign.film;
const T = CONFIG.campaign.squadHud.talk;

/** A store in which chapter 1 was finished with these left behind. */
const finished = (left) => {
  const data = { 'zombie-night:campaign': JSON.stringify({ v: 1, chapters: { c1: { done: true, lamps: 4 - left.length, time: 500, best: 500, end: 'bus' } }, checkpoint: null, taught: [],
    carry: { from: 'c1', guns: [{ id: 'pistol', mag: 12, reserve: 40 }], grenades: 0, boxes: 0, left } }) };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
};

/** A run of the second chapter; nobody is hurt, and whoever comes is taken away before they are near. */
function show({ seed = 1, size = 4, guns = false, storage } = {}, scene) {
  return withSquad({ size, armed: true }, () => {
    const s = stage({ seed, guns, storage });
    s.ctx.debug.god = true;
    s.film = () => s.campaign.part('film');
    s.snap = () => s.film().snapshot();
    s.said = () => s.of('campaign:squad:say').map((e) => [e.who, e.key.slice(LINE_KEY.length)]);
    s.lines = () => s.said().map(([, line]) => line);
    s.empty = () => { for (const z of s.ctx.zombies.list.slice()) if (z.alive) s.ctx.zombies.damage(z, 1e9, { source: 'test' }); };
    s.stander = (x, z) => { const one = s.ctx.zombies.spawn('walker', x, z, undefined, { rise: false, dormant: true, quiet: true }); s.film().seat(one); return one; };
    s.until = (done, max = 60, each) => { for (let i = 0; i < max * 60; i++) { if (done()) return i * STEP; if (each) each(); s.step(); } return Infinity; };
    /** The player and the companions stand at a place, looking along the way. */
    s.go = (x, z) => { s.put(x, z, NORTH); s.mates().forEach((b, i) => { b.pos.set(x + (i - 1) * 0.9, 0, z + 1.6); b.vel.set(0, 0, 0); }); };
    s.stay = (x, z, seconds) => s.run(seconds, () => { s.empty(); s.go(x, z); });
    s.down = (id) => { const b = s.mates().find((m) => m.id === id); b.downed = true; return b; };
    s.start({ chapter: 'c2' });
    return scene(s);
  });
}

/** From the village on: the generator has run and the audience sits. */
function ground(options, scene) {
  return show(options, (s) => {
    s.go(5, -326);
    s.empty();
    s.film().leave();
    s.step();
    s.film().ready(s.campaign.chapter);
    s.heard.length = 0;
    return scene(s);
  });
}

/** Over the line, and the tin taken: the film is in its last minute. */
function tinInHand(s) {
  s.go(4, -345);
  s.step();
  s.empty();
  s.until(() => s.film().core.state === 'tail', 5, () => { s.empty(); s.put(-4.5, -352.6, NORTH); });
  s.step();
  s.empty();
}
/** The player takes the tin and puts it on, until the new reel runs. */
function putItOn(s) {
  const { tinAt } = s.snap();
  const machine = s.campaign.chapter.level.events.find((e) => e.id === 'show');
  s.until(() => s.snap().tin === 'carried', 5, () => { s.empty(); s.put(tinAt.x, tinAt.z, NORTH); });
  s.st.use = true;
  s.until(() => s.film().core.state === 'last', 20, () => { s.empty(); s.put(machine.x, machine.z + 0.7, NORTH); });
  s.st.use = false;
}

test('film lines: each has a speaker and a class, stands in both languages behind its speaker\'s name, and is one of the talk\'s own', () => {
  const names = Object.keys(FILM_LINES);
  assert.equal(names.length, 30);
  for (const name of names) {
    assert.equal(LINES[name], FILM_LINES[name]);
    assert.ok(SPEAKERS.includes(FILM_LINES[name].by) && RANKS.includes(FILM_LINES[name].rank), name);
  }
  for (const [lang, table] of Object.entries(stringTables())) {
    const keys = Object.keys(table).filter((key) => key.startsWith(`${LINE_KEY}c2.`)).map((key) => key.slice(LINE_KEY.length));
    // (And those of the scene the chapter ends with: src/campaign/storeout.js.)
    assert.deepEqual(keys.sort(), [...names, DOOR_LINE, 'c2.dark', ...STORE_LINES.map((line) => `c2.${line.key}`)].sort(), lang);
    for (const name of keys) assert.ok(table[LINE_KEY + name].startsWith(lang === 'zh' ? '{who}：' : '{who}: ') && !table[LINE_KEY + name].includes('{name}'), `${lang} ${name}`);
    assert.ok(table[`campaign.squad.name.${DOOR_VOICE}`]);
  }
});

test('film lines: the opening is by who was left behind in chapter 1, and nobody says of themselves what another did', () => {
  const of = (...left) => { const o = openingOf(left, SPEAKERS); return [o.open, o.was]; };
  assert.deepEqual(of(), [['c2.open', null], null]);
  assert.deepEqual(of('hui'), [['c2.openLeft', null], ['c2.wasLeft.1', 'hui']]);
  assert.deepEqual(of('shitou'), [['c2.openLeft', null], ['c2.wasLeft.1', 'shitou']]);
  assert.deepEqual(of('hui', 'shitou'), [['c2.openLeft', null], ['c2.wasLeft.1', 'hui']]);
  assert.deepEqual(of('zhou'), [['c2.openLeft.zhou', 'shitou'], ['c2.wasLeft.zhou', 'zhou']]);
  assert.deepEqual(of('zhou', 'shitou'), [['c2.openLeft.zhou', 'hui'], ['c2.wasLeft.zhou', 'zhou']]);
  assert.deepEqual(of('zhou', 'hui', 'shitou'), [['c2.openLeft.all', 'hui'], ['c2.wasLeft.zhou', 'zhou']]);
});

test('film lines: at the bus the run says why one walks, with who was left behind in it, and the one who was left says so at the first maize', () => {
  for (const [left, first, then] of [[[], ['zhou', 'c2.open'], null], [['shitou'], ['zhou', 'c2.openLeft'], ['shitou', 'c2.wasLeft.1']], [['zhou'], ['shitou', 'c2.openLeft.zhou'], ['zhou', 'c2.wasLeft.zhou']]]) {
    show({ storage: finished(left) }, (s) => {
      s.stay(2, 13, 4);
      assert.deepEqual(s.said()[0], first);
      s.stay(-3.5, 1, 8);
      assert.deepEqual(s.said().filter(([, line]) => line.startsWith('c2.wasLeft')), then ? [then] : []);
    });
  }
});

test('film lines: the first dark, the first light, the glow that browns the second time: said in this order, by who stands there, and nothing of the road\'s own that would be untrue', () => {
  show({}, (s) => {
    s.stay(2, 13, 6);
    // One who watches, before the player.
    s.empty();
    const one = s.stander(-3.5, -2.5);
    s.run(6, () => { s.go(-3.5, 1); });
    assert.ok(s.lines().includes('c2.backs') && one.dormant, s.lines().join());
    // The metre of the first dark is passed; one hunts, and the light holds it.
    s.until(() => s.film().core.film === 'dark', 30, () => s.go(0, -48));
    s.empty();
    const two = s.stander(0, -56);
    s.until(() => !two.dormant, 8, () => s.go(0, -48));
    s.until(() => s.film().core.film === 'play', 30, () => { s.go(0, -48); if (two.pos.z > -50) two.pos.set(0, 0, -56); for (const z of s.ctx.zombies.list.slice()) if (z !== two && z.alive) s.ctx.zombies.damage(z, 1e9, { source: 'test' }); });
    s.run(6, () => s.go(0, -48));
    const said = s.lines();
    assert.ok(said.indexOf('c2.firstDark') > said.indexOf('c2.backs') && said.indexOf('c2.firstLight') > said.indexOf('c2.firstDark'), said.join());
    assert.equal(said.includes('c2.tell'), false, 'the first time nobody knows yet what it means');
    s.stay(0, -48, 10);
    s.until(() => s.film().core.film === 'tell', 30, () => { s.empty(); s.go(0, -120); });
    s.until(() => s.film().core.film === 'dark', 5, () => { s.empty(); s.go(0, -120); });
    const order = s.heard.map((h) => (h.name === 'campaign:film' ? h.e.phase : h.name === 'campaign:squad:say' ? h.e.key.slice(LINE_KEY.length) : '')).filter((x) => ['tell', 'dark', 'c2.tell'].includes(x));
    assert.deepEqual(order, ['tell', 'dark', 'tell', 'c2.tell', 'dark'], 'said while there is time to act on it');
    s.stay(0, -120, 40);
    for (const line of s.lines()) assert.equal(SILENT.has(line), false, line);
    assert.ok(s.of('campaign:tide').length >= 2, 'though a tide came with each dark');
    assert.ok(s.lines().filter((line) => line === 'lull').length <= FILM_MOST.lull);
  });
});

test('film lines: what is told of the generator is true: where the can is while it lies there, and that it runs when it does', () => {
  show({}, (s) => {
    s.until(() => s.snap().gen !== 'off', 20, () => { s.empty(); s.go(-2, -178); });
    s.stay(-2, -178, 6);
    assert.ok(s.lines().includes('c2.power'), s.lines().join());
    s.until(() => s.snap().can === 'carried', 5, () => { s.empty(); s.go(-19, -181); });
    s.until(() => s.snap().gen === 'runs', 12, () => { s.empty(); s.go(9.6, -180.4); });
    s.stay(4, -181, 5);
    assert.ok(s.lines().includes('c2.powerBack'), s.lines().join());
  });
  show({}, (s) => {      // whoever has the can before the line's turn comes is not told where it is
    s.until(() => s.snap().gen !== 'off', 20, () => { s.empty(); s.go(-19, -181); });
    s.stay(-19, -181, 8);
    assert.equal(s.lines().includes('c2.power'), false, s.lines().join());
  });
});

test('film lines: nobody says that one may breathe while the film is dark; with the light it is said', () => {
  show({}, (s) => {
    const lull = () => s.ctx.events.emit('campaign:state', { state: 'lull', from: 'tide' });
    s.until(() => s.snap().gen === 'dead' && s.film().core.film === 'dark', 20, () => { s.empty(); s.go(-19, -181); });
    s.stay(-19, -181, 6);
    lull();
    s.stay(-19, -181, 6);
    assert.equal(s.lines().includes('lull'), false, `the generator stands still, and they come: ${s.lines().join()}`);
    s.until(() => s.snap().can === 'carried', 5, () => { s.empty(); s.go(-19, -181); });
    s.until(() => s.film().core.film === 'play', 12, () => { s.empty(); s.go(9.6, -180.4); });
    s.stay(4, -181, 8);
    lull();
    s.stay(4, -181, 4);
    assert.ok(s.lines().includes('lull'), s.lines().join());
  });
});

test('film lines: the first thing heard over the maize is a shot, and one of them takes it for people: after the bus has been spoken of, and before it is ever dark', () => {
  show({}, (s) => {
    const { opens, shotAt } = CONFIG.campaign.sound.film;
    const at = {};
    let t = 0;
    s.events.on('campaign:squad:say', (e) => { const line = e.key.slice(LINE_KEY.length); if (at[line] === undefined) at[line] = [t, e.who]; });
    for (; t < 12 && s.snap().film !== 'dark'; t += STEP) { s.empty(); s.go(2, 13); s.step(); }
    assert.ok(opens >= 14 && at['c2.open'] && at['c2.shots'], JSON.stringify(at));
    assert.equal(at['c2.shots'][1], 'shitou');
    assert.ok(at['c2.shots'][0] >= shotAt - 0.05 && at['c2.shots'][0] < 11 && at['c2.shots'][0] > at['c2.open'][0], JSON.stringify(at));
  });
});

test('film lines: with a back on the way from the first second the shot is spoken of first and the back after it; what the shot was is told only to whoever took it for people', () => {
  /** When each line is said in the first 14 seconds, with one who watches seven metres before the player all the time. */
  const run = (before = () => {}, each = () => {}) => {
    const at = {};
    show({}, (s) => {
      before(s);
      s.events.on('campaign:squad:say', (e) => { const line = e.key.slice(LINE_KEY.length); if (at[line] === undefined) at[line] = s.campaign.snapshot().time; });
      s.empty();
      s.watcher = s.stander(2, 6);
      for (let t = 0; t < 14; t += STEP) { each(s, t); s.put(2, 13, NORTH); s.mates().forEach((b, i) => { b.pos.set(1 + i, 0, 14.6); }); s.step(); }
    });
    return at;
  };
  const said = run();
  assert.ok(said['c2.shots'] < 7 && said['c2.backs'] > said['c2.shots'] && said['c2.backs'] < 11, JSON.stringify(said));
  // Whoever has gone by the one that stood there is told of them all the same, and before it is ever dark.
  const by = run(() => {}, (s, t) => { if (t > 5.4) s.watcher.pos.z = 60; });
  assert.ok(by['c2.shots'] < 7 && by['c2.backs'] > by['c2.shots'] && by['c2.backs'] < 11, JSON.stringify(by));
  assert.equal(run(() => {}, (s, t) => { if (t > 4) s.watcher.pos.z = 60; })['c2.backs'], undefined, 'but not long after');
  // Without him another takes it for people.
  const without = run((s) => { s.mates().find((b) => b.id === 'shitou').alive = false; });
  assert.ok(without['c2.shots'] < 7 && without['c2.backs'] > without['c2.shots'], JSON.stringify(without));
  ground({}, (s) => {
    s.until(() => s.lines().includes('c2.eight'), 30, () => { s.empty(); s.go(5, -266); });
    s.stay(5, -266, 24);
    assert.equal(s.lines().includes('c2.shots'), false);
    assert.equal(s.lines().includes('c2.wolves'), false, 'and there is nothing to answer');
  });
});

test('film lines: from the dyke the sheet is named when it stands before the player, then the film, and at its shots what they were; at the village the parcel; a lamp is asked about and answered by another', () => {
  ground({}, (s) => {
    const at = [5, -266];
    const saidAt = {};               // the second each line was said at
    s.until(() => s.lines().includes('c2.shots'), 40, () => { s.empty(); s.go(2, 13); });
    s.ctx.events.on('campaign:squad:say', (e) => { saidAt[e.key.slice(LINE_KEY.length)] = s.campaign.snapshot().time; });
    s.stay(at[0], at[1], 0.2);
    s.run(3, () => { s.empty(); s.put(at[0], at[1], 0 + Math.PI); });
    assert.equal(s.lines().includes('c2.sheet'), false, 'not with one\'s back to it');
    s.stay(at[0], at[1], 40);
    const said = s.lines().filter((line) => line.startsWith('c2.'));
    assert.deepEqual(said.filter((line) => !['c2.open', 'c2.shots', 'c2.tell'].includes(line)).slice(0, 4), ['c2.sheet', 'c2.eight', 'c2.wolves', 'c2.wolves2'], said.join());
    s.stay(4, -326, 14);
    const there = s.said().filter(([, line]) => ['c2.parcel', 'c2.lamp', 'c2.lamp2'].includes(line));
    assert.deepEqual(there, [['shitou', 'c2.parcel'], ['shitou', 'c2.lamp'], ['zhou', 'c2.lamp2']]);
    // An answer waits for the question to be read, and for no other line: the last one is asked a few steps before the ground.
    for (const [ask, answer] of [['c2.wolves', 'c2.wolves2'], ['c2.lamp', 'c2.lamp2']]) {
      const [from, to] = [ask, answer].map((line) => saidAt[line]);
      assert.ok(to - from >= 1.9 && to - from <= 2.6, `${ask} at ${from} s, ${answer} at ${to} s`);
    }
  });
});

test('film lines: between the line on the ground and the changed reel two lines are said and no more, whatever happens there', () => {
  ground({}, (s) => {
    s.stay(4, -340, 14);
    s.heard.length = 0;
    tinInHand(s);
    s.mates().forEach((b) => { b.held = true; });
    // The player walks off, is hurt, and there is a tide's end: the road has a line for each.
    s.run(8, () => { s.empty(); s.put(-10, -355, NORTH); s.ctx.player.health = 20; });
    const { x, z } = s.campaign.chapter.level.events.find((e) => e.id === 'show');
    s.mates().forEach((b, i) => { b.held = false; b.pos.set(x - 1 - i, 0, z + 1.4); });
    putItOn(s);
    const reel = s.heard.findIndex((h) => h.name === 'campaign:film' && h.e.phase === 'reel');
    const before = s.heard.slice(0, reel).filter((h) => h.name === 'campaign:squad:say').map((h) => h.e.key.slice(LINE_KEY.length));
    assert.deepEqual(before, ['c2.line', 'c2.hand']);
    assert.equal(MOST_THERE, 2);
    // Then whoever minds the machine says so, by name.
    s.run(6, () => s.empty());
    assert.deepEqual(s.said().at(-1), [s.snap().keeper, 'c2.keeper']);
    assert.equal(s.snap().keeper, 'zhou');
  });
});

test('film lines: a player who touches nothing hears from whoever puts the reel on that they are doing it', () => {
  ground({}, (s) => {
    tinInHand(s);
    s.until(() => s.film().core.state === 'leader', 90, () => { s.empty(); s.put(-10, -355, NORTH); });
    s.run(4, s.empty);
    const hand = s.of('campaign:film').find((e) => e.phase === 'hand' && e.what === 'reel');
    assert.ok(hand && hand.by === 'mate' && SPEAKERS.includes(hand.who));
    assert.deepEqual(s.said().filter(([, line]) => line.startsWith('c2.hand')), [[hand.who, 'c2.handMate']]);
  });
});

test('film lines: a break is called by who stands beside the player, and mended by who is at the machine; when nobody is, nobody says so', () => {
  for (const alive of [true, false]) {
    ground({}, (s) => {
      tinInHand(s);
      putItOn(s);
      const keeper = s.mates().find((b) => b.id === s.snap().keeper);
      s.heard.length = 0;
      const machine = LEVEL.events.find((e) => e.id === 'show').at;
      const others = s.mates().filter((b) => b !== keeper);
      s.until(() => s.of('campaign:film').some((e) => e.phase === 'splice'), 40, () => {
        s.empty();
        s.put(0, -374, NORTH);
        others.forEach((b, i) => b.pos.set(i, 0, -373));
        if (alive) keeper.pos.set(machine[0] - 0.9, 0, machine[1]); else for (const b of s.mates()) b.downed = true;
      });
      s.run(2, s.empty);
      const said = s.said().filter(([, line]) => line === 'c2.snap' || line === 'c2.splice');
      if (alive) {
        assert.deepEqual(said.map(([, line]) => line), ['c2.snap', 'c2.splice']);
        assert.ok(said[0][0] !== keeper.id && said[1][0] === keeper.id);
      } else assert.deepEqual(said, []);
    });
  }
});

test('film lines: whoever minds the machine says that they mended it and then that they come; when the film is over first, that is told first', () => {
  const machine = LEVEL.events.find((e) => e.id === 'show').at;
  /** The player stands on the way until it breaks, and then on there or before the storehouse; what is said from the new reel on. */
  const run = (door) => ground({}, (s) => {
    tinInHand(s);
    putItOn(s);
    const keeper = s.mates().find((b) => b.id === s.snap().keeper);
    const { core } = s.film();
    s.heard.length = 0;
    let dark = false;
    let at = false;
    const stand = () => {
      s.empty();
      dark = dark || core.film === 'dark';
      const to = dark && door ? [-17, -382] : [-4, -379.4];
      if (at !== dark) s.go(...to); else s.put(...to, NORTH);
      at = dark;
      if (core.state === 'last' && core.snapshot().keeping) keeper.pos.set(machine[0] - 0.9, 0, machine[1]);
    };
    s.until(() => s.of('campaign:film').some((e) => e.phase === 'keeper'), 40, stand);
    s.run(9, stand);
    return s.said().filter(([, line]) => ['c2.snap', 'c2.splice', 'c2.keeperGo', 'c2.over'].includes(line)).map(([who, line]) => (who === keeper.id ? `${line} (there)` : line));
  });
  assert.deepEqual(run(false), ['c2.snap', 'c2.splice (there)', 'c2.keeperGo (there)']);
  assert.deepEqual(run(true), ['c2.snap', 'c2.over', 'c2.keeperGo (there)'], 'the player is at the door when it is light again');
});

test('film lines: when they have all turned one says so, and a voice behind the door calls whoever is left, also a player who walks alone', () => {
  for (const size of [4, 1]) {
    ground({ size }, (s) => {
      tinInHand(s);
      putItOn(s);
      s.heard.length = 0;
      s.until(() => s.of('campaign:film').some((e) => e.phase === 'door' && e.share === 'open'), 40, () => { s.empty(); s.go(-17, -382); });
      s.run(3, s.empty);
      const said = s.said();
      assert.deepEqual(said.at(-1), [DOOR_VOICE, DOOR_LINE]);
      if (size === 4) assert.ok(said.some(([, line]) => line === 'c2.over'));
      else assert.equal(said.length, 1);
    });
  }
});

test('film lines: the next try is not told the story a second time, and one begun anew is', () => {
  // Also where a place of the first chapter is kept, so that none of this one's beginning is.
  const kept = finished([]);
  const place = JSON.parse(fs.readFileSync(new URL('./saves/preview-6.json', import.meta.url), 'utf8'));
  kept.setItem('zombie-night:campaign', JSON.stringify({ ...JSON.parse(kept.data['zombie-night:campaign']), checkpoint: place.checkpoint }));
  for (const storage of [undefined, kept]) show({ guns: true, storage }, (s) => {
    s.stay(2, 13, 5);
    assert.ok(s.lines().includes('c2.open'));
    s.campaign.fail();
    s.step();
    s.heard.length = 0;
    s.start({ chapter: 'c2', resume: true });
    s.stay(2, 13, 5);
    assert.equal(s.campaign.part('checkpoint').retries, 1);
    assert.equal(s.lines().includes('c2.open'), false, s.lines().join());
    s.heard.length = 0;
    s.start({ chapter: 'c2' });
    s.stay(2, 13, 5);
    assert.ok(s.lines().includes('c2.open'), 'a start from the beginning');
  });
});

test('film lines: chapter 1 has none of them, and says its own as it did', () => {
  withSquad({ size: 4, armed: true }, () => {
    const s = stage({ seed: 1, guns: false });
    s.ctx.debug.god = true;
    s.start({ chapter: 'c1' });
    const talk = s.campaign.part('squadtalk');
    for (const line of SILENT) assert.equal(talk.raise(line), true, line);
    s.run(5);
    const said = s.of('campaign:squad:say').map((e) => e.key.slice(LINE_KEY.length));
    assert.ok(said.length > 0 && said.every((line) => !line.startsWith('c2.')), said.join());
    assert.ok(Object.keys(T.most).every((name) => !name.startsWith('c2.')));
  });
});

/** What was told, in its order; and the run in which it is looked for: nothing but the film's own lines is still to be told, or the ones named. */
const untold = (...open) => {
  const data = { 'zombie-night:campaign': JSON.stringify({ v: 1, chapters: {}, checkpoint: null, taught: COACH_LINES.filter((id) => !open.includes(id)) }) };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
};
const told = (s) => s.of('campaign:coach').map((e) => e.id);

test('first-time lines: before the sheet the law is told when the film has come back, the backs when one stands before you, the glow the second time, and the generator when it is dead; in a run of one as well', () => {
  for (const size of [4, 1]) {
    show({ size, storage: untold(...FILM_COACH, 'sleeper') }, (s) => {
      s.stay(2, 13, 3);
      assert.deepEqual(told(s), []);
      s.empty();
      const one = s.stander(-3.5, -5);
      s.run(2, () => s.put(-3.5, 1, NORTH));
      assert.deepEqual(told(s), ['backs']);
      assert.ok(one.dormant, 'one who watches; no sentence calls it asleep');
      s.stay(-3.5, 1, 12);
      s.until(() => s.film().core.film === 'dark', 30, () => { s.empty(); s.go(0, -48); });
      assert.deepEqual(told(s), ['backs'], 'the first time nobody knows yet what the glow means');
      s.until(() => s.film().core.film === 'play', 60, () => { s.empty(); s.go(0, -48); });
      s.stay(0, -48, 2);
      assert.deepEqual(told(s), ['backs', 'film']);
      s.stay(0, -48, 12);
      s.until(() => s.film().core.film === 'tell', 40, () => { s.empty(); s.go(0, -120); });
      s.stay(0, -120, 1);
      assert.deepEqual(told(s), ['backs', 'film', 'tell']);
      s.stay(0, -120, 40);
      s.until(() => s.snap().gen !== 'off', 60, () => { s.empty(); s.go(-2, -178); });
      s.stay(-2, -178, 3);
      assert.deepEqual(told(s), ['backs', 'film', 'tell', 'gen']);
    });
  }
});

test('first-time lines: the first back is told of while the hint of the first screen is still up, and that the generator wants oil before what the glow means', () => {
  show({ storage: untold(...FILM_COACH, 'take') }, (s) => {
    // The page has a hint up (src/hud.js telling()): first for everybody, and then for all but what stands before the player.
    let first = true;
    s.ctx.hud = { telling: (what) => (what === 'sight' ? first : what !== 'plate') };
    s.stander(-3.5, -5);
    s.run(3, () => s.put(-3.5, 1, NORTH));
    assert.deepEqual(told(s), [], 'as long as it has not been read');
    first = false;
    s.run(0.1, () => s.put(-3.5, 1, NORTH));
    assert.deepEqual(told(s), ['backs']);
    s.stay(-3.5, 1, 12);
    assert.deepEqual(told(s), ['backs'], 'and nothing else is');
  });
  show({ storage: untold(...FILM_COACH) }, (s) => {
    let free = false;
    s.ctx.hud = { telling: () => !free };
    // Nothing could be told until the generator dies; it is the second time that the film is about to stop.
    s.stay(0, -48, 1);
    s.until(() => s.film().core.film === 'dark', 30, () => { s.empty(); s.go(0, -48); });
    s.until(() => s.film().core.film === 'play', 60, () => { s.empty(); s.go(0, -48); });
    s.until(() => s.snap().gen === 'dies', 60, () => { s.empty(); s.go(-2, -178); });
    free = true;
    s.stay(-2, -178, 1);
    assert.equal(s.film().core.film, 'tell', 'the glow browns');
    assert.deepEqual(told(s), ['gen']);
  });
});

test('first-time lines: with the new reel in somebody\'s hands it is told that to begin is to stop the film, and it goes when that is done', () => {
  ground({ storage: untold(...FILM_COACH) }, (s) => {
    tinInHand(s);
    s.mates().forEach((b) => { b.held = true; });
    s.run(2, () => { s.empty(); s.put(-10, -354, NORTH); });
    assert.equal(told(s).includes('reel'), false);
    const { tinAt } = s.snap();
    s.run(3, () => { s.empty(); s.put(tinAt.x, tinAt.z, NORTH); });
    assert.equal(told(s).at(-1), 'reel');
    assert.equal(s.campaign.part('coach').snapshot().line, 'reel');
    putItOn(s);
    assert.notEqual(s.campaign.part('coach').snapshot().line, 'reel');
  });
});

test('first-time lines: chapter 1 has no occasion for any of the film\'s', () => {
  withSquad({ size: 4, armed: true }, () => {
    const s = stage({ seed: 3, guns: false });
    s.ctx.debug.god = true;
    s.start({ chapter: 'c1' });
    s.run(30);
    const c = s.campaign.part('coach').snapshot();
    for (const id of FILM_COACH) assert.ok(!c.waiting.includes(id) && !c.told.includes(id), id);
  });
});
