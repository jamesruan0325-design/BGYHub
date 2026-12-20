// Scene test of the shot sounds in the audio system itself (src/audio.js), run in Node: the real system is woken
// with a stand-in AudioContext that takes every call and makes no sound, and hears the weapons' weapon:fire as the
// game sends it. Each sound's builder is watched (the SOUNDS catalogue is the one the system plays from). What it
// pins: every gun of weaponOrder fires with its own shot sound, and with no other gun's. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { createEvents } from '../src/events.js';

// A stand-in for Web Audio: any node, parameter or method is a callable stand-in itself; a few readings are numbers.
function standIn() {
  const target = function node() {};
  return new Proxy(target, {
    get: (o, k) => {
      if (k === 'value' || k === 'maxDelayTime' || k === 'length' || k === 'duration') return 0;
      if (k === Symbol.toPrimitive) return () => 0;
      if (!(k in o)) o[k] = standIn();
      return o[k];
    },
    set: (o, k, v) => { o[k] = v; return true; },
    apply: () => standIn(),
  });
}
class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 1;
    this.sampleRate = 8000;
    this.destination = standIn();
    return new Proxy(this, {
      get: (o, k) => {
        if (k in o) return o[k];
        if (k === 'createBuffer') {
          return (channels, length, rate) => {
            const data = Array.from({ length: channels }, () => new Float32Array(length));
            return { numberOfChannels: channels, length, sampleRate: rate, duration: length / rate, getChannelData: (c) => data[c] };
          };
        }
        if (k === 'resume' || k === 'suspend' || k === 'close') return () => Promise.resolve();
        return () => standIn();
      },
    });
  }
}
globalThis.window = { AudioContext: FakeAudioContext, addEventListener() {} };
const { createAudio, SOUNDS } = await import('../src/audio.js');

test('audio scene: every gun fires with its own shot sound', () => {
  const ORDER = CONFIG.weaponOrder;
  const heard = [];
  for (const id of ORDER) {
    assert.ok(SOUNDS[id] && typeof SOUNDS[id].build === 'function', `${id}: a shot sound`);
    const build = SOUNDS[id].build;
    SOUNDS[id].build = (...args) => { heard.push(id); build(...args); return 0.1; };
  }
  const events = createEvents();
  const audio = createAudio({ config: CONFIG, events, camera: null, player: null });
  audio.unlock();
  assert.ok(audio.context, 'the stand-in context is up');
  for (const id of ORDER) {
    heard.length = 0;
    events.emit('weapon:fire', { weaponId: id, muzzle: null, dir: null, hitZombie: false });
    assert.deepEqual(heard, [id], `${id}: its own sound and no other gun's`);
  }
});
