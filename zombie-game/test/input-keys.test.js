// Scene test of the two keys the second game mode asks of the input layer (src/input.js), run in
// Node: the real layer listens on a stand-in window, and key events are handed to its own
// listeners. What it pins: E and F are held keys, read each frame as state.use and state.heal; they
// follow the key down and up, in a browser that reports event.code and in one that reports only
// event.key; a lost focus and a pause let go of them; and they change nothing else in the frame's
// state. There is no touch button for either yet. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvents } from '../src/events.js';

const listeners = {};
globalThis.window = {
  innerWidth: 1280, innerHeight: 720, location: { search: '' },
  addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
};
// The layer adds a style sheet to the page and, with no canvas to lock the pointer to, a line of
// advice: here an element that takes either and does nothing.
const sheet = () => ({ id: '', textContent: '', className: '', style: {}, dataset: {}, appendChild() {}, setAttribute() {}, addEventListener() {}, remove() {} });
globalThis.document = {
  hidden: false, documentElement: { dataset: {} }, head: sheet(), body: sheet(),
  addEventListener() {}, getElementById: () => null, createElement: sheet,
};
const { createInput, HELD_CODES, ACTION_CODES } = await import('../src/input.js');

/** Hand a key event to every listener the layer put on the window. */
function key(type, init) {
  const e = { repeat: false, ctrlKey: false, metaKey: false, altKey: false, prevented: false, preventDefault() { this.prevented = true; }, ...init };
  for (const fn of listeners[type] || []) fn(e);
  return e;
}

function scene() {
  for (const k of Object.keys(listeners)) delete listeners[k];
  const input = createInput({
    events: createEvents(), canvas: null, isTouch: false,
    settings: { sensitivity: 1, invertY: false, autoFire: true },
    state: { mode: 'playing', dying: false },
  });
  input.setEnabled(true);
  const frame = () => { input.update(1 / 60); const s = { ...input.state }; input.endFrame(); return s; };
  return { input, frame };
}

test('input: E and F are held keys, not keys that trigger once', () => {
  assert.ok(HELD_CODES.includes('KeyE') && HELD_CODES.includes('KeyF'));
  assert.ok(!ACTION_CODES.includes('KeyE') && !ACTION_CODES.includes('KeyF'));
});

test('input: state.use follows E and state.heal follows F, for as long as each is down', () => {
  const s = scene();
  let st = s.frame();
  assert.equal(st.use, false);
  assert.equal(st.heal, false);
  const rest = { ...st };

  const down = key('keydown', { code: 'KeyE' });
  assert.equal(down.prevented, true, 'the page does not get the key during play');
  for (let i = 0; i < 3; i++) {
    st = s.frame();
    assert.equal(st.use, true, `frame ${i}: still held`);
    assert.equal(st.heal, false);
  }
  assert.deepEqual({ ...st, use: false }, rest, 'nothing else in the frame\'s state moves');
  key('keydown', { code: 'KeyF' });
  st = s.frame();
  assert.deepEqual([st.use, st.heal], [true, true]);
  key('keyup', { code: 'KeyE' });
  st = s.frame();
  assert.deepEqual([st.use, st.heal], [false, true]);
  key('keyup', { code: 'KeyF' });
  st = s.frame();
  assert.deepEqual(st, rest);
});

test('input: a browser that reports only event.key gives the same', () => {
  const s = scene();
  key('keydown', { key: 'E' });
  key('keydown', { key: 'f' });
  const st = s.frame();
  assert.deepEqual([st.use, st.heal], [true, true]);
  key('keyup', { key: 'e' });
  key('keyup', { key: 'F' });
  assert.deepEqual([s.frame().use, s.frame().heal], [false, false]);
});

test('input: a lost focus and a pause let go of both', () => {
  const s = scene();
  key('keydown', { code: 'KeyE' });
  key('keydown', { code: 'KeyF' });
  assert.equal(s.frame().use, true);
  for (const fn of listeners.blur) fn({});
  let st = s.frame();
  assert.deepEqual([st.use, st.heal], [false, false], 'the key-up may never arrive: nothing stays held');

  key('keydown', { code: 'KeyE' });
  assert.equal(s.frame().use, true);
  s.input.setEnabled(false);
  assert.equal(s.input.state.use, false, 'a menu is up: the state is at rest');
  // A key that is still down when play goes on counts again (as a movement key does).
  s.input.setEnabled(true);
  st = s.frame();
  assert.equal(st.use, true);
  key('keyup', { code: 'KeyE' });
  assert.equal(s.frame().use, false);
});
