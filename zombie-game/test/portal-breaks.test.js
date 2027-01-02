// The break before a run on a page of a site that shows advertising (src/portal/breaks.js): whatever the site does
// or fails to do, the run begins once, with its sound, and never under an advertisement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AFTER, LONGEST, WAIT, createBreaks } from '../src/portal/breaks.js';

/** A site of the test's own: `ad` holds what the last call gave it, `log` all that the game was told. */
function site({ press = false, ready = () => true, show = null } = {}) {
  const log = [];
  let now = 0;
  let timers = [];
  const s = {
    log, ad: null, offered: null, sound: true, runs: 0,
    pass(seconds) {
      const until = now + seconds;
      for (;;) {
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.call();
      }
      now = until;
    },
    waiting: () => timers.length,
  };
  s.breaks = createBreaks({
    ads: { ready, show: show || ((call) => { s.ad = call; log.push(`ask ${call.type} ${call.name}`); }) },
    hush: (on) => { s.sound = !on; },
    cover: { hold: () => log.push('hold'), under: () => log.push('under'), offer: (go, below) => { log.push(below ? 'offer below' : 'offer'); s.offered = go; }, off: () => log.push('off') },
    late: () => log.push('stop'),
    wantsPress: (shown) => press === 'always' || (press && shown),
    after: (seconds, call) => { const t = { at: now + seconds, call }; timers.push(t); return () => { timers = timers.filter((x) => x !== t); }; },
  });
  s.start = (name = 'run') => s.breaks.before('next', name, () => { s.runs += 1; log.push('run'); });
  return s;
}

test('an advertisement that is shown comes between the press and the run, without the game\'s sound', () => {
  const s = site();
  assert.equal(s.start(), true);
  assert.deepEqual(s.log, ['hold', 'ask next run']);
  s.ad.shown();
  assert.deepEqual([s.sound, s.runs], [false, 0]);
  s.pass(WAIT + 20);
  assert.equal(s.runs, 0, 'the run waits for as long as it is up');
  s.ad.closed();
  s.ad.done();
  assert.deepEqual([s.sound, s.runs, s.breaks.state(), s.waiting()], [true, 1, 'none', 0]);
  s.pass(LONGEST * 2);
  assert.equal(s.runs, 1);
});

test('where the mouse needs a press to be caught, the run begins on one after the advertisement, and only after one', () => {
  const s = site({ press: true });
  s.start();
  s.ad.shown(); s.ad.closed(); s.ad.done();
  assert.deepEqual([s.runs, s.breaks.state(), s.sound], [0, 'offered', true]);
  assert.equal(s.start(), false, 'no second break while the first one waits for its press');
  s.offered(); s.offered();
  assert.deepEqual([s.runs, s.breaks.state()], [1, 'none']);
  s.start();
  s.ad.done();
  assert.equal(s.runs, 2, 'none came: the press that asked for the run is fresh enough');
});

test('no advertisement, no answer, no script: the run begins all the same', () => {
  const none = site();
  none.start(); none.ad.done();
  assert.deepEqual([none.runs, none.sound], [1, true]);
  const silent = site();
  silent.start();
  silent.pass(WAIT - 0.01);
  assert.equal(silent.runs, 0);
  silent.pass(0.02);
  assert.deepEqual([silent.runs, silent.breaks.state()], [1, 'none']);
  silent.ad.done(); silent.ad.done();
  assert.equal(silent.runs, 1, 'an answer that comes too late begins nothing');
  for (const broken of [{ ready: () => { throw new Error('x'); } }, { ready: () => false }, { ready: () => 'yes' }, { show: () => { throw new Error('x'); } }]) {
    const s = site(broken);
    assert.equal(s.start(), true);
    assert.deepEqual([s.runs, s.breaks.state(), s.sound, s.waiting()], [1, 'none', true, 0]);
  }
});

test('one that never says it is over does not hold the run for good', () => {
  const shut = site();
  shut.start(); shut.ad.shown(); shut.ad.closed();
  shut.pass(AFTER + 0.01);
  assert.deepEqual([shut.runs, shut.sound], [1, true]);
});

test('one that is up for very long, and may be so still, lets nothing begin under it by itself', () => {
  for (const ending of ['press', 'closed', 'done']) {
    const s = site();
    s.start(); s.ad.shown();
    s.pass(LONGEST - 1);
    assert.deepEqual(s.log.slice(-1), ['under']);
    s.pass(2);
    assert.deepEqual([s.runs, s.sound, s.breaks.state()], [0, false, 'offered'], 'a press is asked for, and there is no sound until then');
    assert.deepEqual(s.log.slice(-1), ['offer below']);
    if (ending !== 'press') {
      s.ad[ending]();
      assert.deepEqual([s.runs, s.sound, s.breaks.state(), s.log.slice(-1)[0]], [0, true, 'offered', 'offer'], 'its end is heard all the same');
      s.ad.done();
    }
    s.offered(); s.offered();
    assert.deepEqual([s.runs, s.sound, s.breaks.state(), s.waiting()], [1, true, 'none', 0]);
  }
  const panel = site();
  panel.start(); panel.ad.shown(true);
  panel.pass(LONGEST * 10);
  assert.deepEqual([panel.runs, panel.breaks.state(), panel.waiting()], [0, 'up', 0], 'what is watched is waited for as long as it is there');
  panel.ad.closed(); panel.ad.done();
  assert.equal(panel.runs, 1);
});

test('one that appears when the run has begun stops the run, and nothing is begun twice', () => {
  for (const ending of ['closed', 'done', 'never']) {
    const s = site();
    s.start();
    s.pass(WAIT + 1);
    assert.equal(s.runs, 1);
    s.ad.shown(); s.ad.shown();
    assert.deepEqual([s.log.filter((l) => l === 'stop').length, s.sound, s.breaks.state()], [1, false, 'late']);
    assert.equal(s.start(), false, 'no other break under it');
    if (ending === 'never') { s.pass(LONGEST + 1); assert.deepEqual([s.runs, s.sound, s.breaks.state()], [1, false, 'offered']); s.offered(); } else s.ad[ending]();
    if (ending === 'closed') s.pass(AFTER + 0.01);
    assert.deepEqual([s.runs, s.sound, s.breaks.state()], [1, true, 'none']);
    assert.deepEqual(s.log.slice(-1), ['off'], 'nothing is left over the run');
    s.ad.closed(); s.ad.done();
    s.start('again');
    assert.equal(s.breaks.state(), 'asked', 'the next one is asked for as ever');
  }
});

test('a site that has not answered is waited for once, and asked again when it has', () => {
  const s = site();
  s.start(); s.pass(WAIT + 1);
  const old = s.ad;
  s.start('again');
  assert.deepEqual([s.runs, s.breaks.state(), s.ad], [2, 'none', old], 'the second press begins its run at once');
  old.done();
  assert.equal(s.runs, 2);
  s.start('third');
  assert.equal(s.breaks.state(), 'asked');
  s.ad.done();
  assert.equal(s.runs, 3);
  old.shown(); old.closed(); old.done();
  assert.deepEqual([s.runs, s.sound, s.breaks.state()], [3, true, 'none'], 'and what an older call says is not taken for the last one');
});

test('a press that a long wait has used up is asked for again, with nothing shown', () => {
  const s = site({ press: 'always' });
  s.start(); s.pass(WAIT + 1);
  assert.deepEqual([s.runs, s.breaks.state()], [0, 'offered']);
  s.ad.shown();
  assert.deepEqual([s.runs, s.sound, s.breaks.state()], [0, false, 'up'], 'one that comes while the press is awaited is no late one');
  s.ad.closed(); s.ad.done();
  assert.equal(s.breaks.state(), 'offered');
  s.offered();
  assert.deepEqual([s.runs, s.sound], [1, true]);
});
