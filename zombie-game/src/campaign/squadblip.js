// A part of a campaign run (src/campaign/index.js): the two notes that come before a companion's
// line (owner's decision H-7: the lines are text, and each speaker has a blip of their own, low
// for the first, middle for the second, high for the third). It hears 'campaign:squad:say'
// (src/campaign/squadtalk.js) and plays two short sine notes, the second a third above the first.
//
// The notes are made on the sound system's own context (ctx.audio.context, src/audio.js) and go
// straight to its output: quiet (squadHud.blip.gain against 0.85 for the guns' bus) and scaled by
// the page's volume as the master is, silent when the page is muted. They last a fifth of a
// second, are never more than one blip at a time (a line comes every four seconds at the most),
// and nothing of them is left when they have sounded. Without sound, or while the context is
// not running, nothing is made.
import { CONFIG } from '../config.js';

/**
 * The two notes of a speaker: [{at, hz, seconds}], `at` seconds after the line is said. Empty
 * for anybody who has no blip.
 */
export function blipNotes(who) {
  const B = CONFIG.campaign.squadHud.blip;
  const notes = B.notes[who];
  if (!notes) return [];
  return notes.map((hz, i) => ({ at: i * B.gap, hz, seconds: B.note }));
}

/** How loud a blip is for the page's settings: nothing when muted, else the master's own curve. */
export function blipGain(settings) {
  if (settings && settings.muted) return 0;
  const v = settings && typeof settings.volume === 'number' ? Math.min(1, Math.max(0, settings.volume)) : 0.8;
  return CONFIG.campaign.squadHud.blip.gain * Math.pow(v, 1.5);
}

/**
 * @param {object} ctx   the shared context (events, settings, audio once main.js has made it)
 * @param {object} host  the frame of the run
 * @returns the part {name: 'squadblip', snapshot}. snapshot(): {played}: blips sounded on this page.
 */
export function createSquadBlip(ctx, host) {
  let played = 0;

  function sound(who) {
    const ac = ctx.audio ? ctx.audio.context : null;
    if (!ac || ac.state !== 'running') return false;
    const gain = blipGain(ctx.settings);
    const notes = blipNotes(who);
    if (!(gain > 0) || notes.length === 0) return false;
    const now = ac.currentTime;
    for (const note of notes) {
      const from = now + note.at;
      const osc = ac.createOscillator();
      const amp = ac.createGain();
      osc.type = 'sine';
      osc.frequency.value = note.hz;
      // A soft edge at both ends: no click.
      amp.gain.setValueAtTime(0, from);
      amp.gain.linearRampToValueAtTime(gain, from + 0.008);
      amp.gain.setValueAtTime(gain, from + note.seconds * 0.6);
      amp.gain.linearRampToValueAtTime(0, from + note.seconds);
      osc.connect(amp);
      amp.connect(ac.destination);
      osc.onended = () => { osc.disconnect(); amp.disconnect(); };
      osc.start(from);
      osc.stop(from + note.seconds + 0.01);
    }
    return true;
  }

  const say = (who) => { try { if (sound(who)) played += 1; } catch { /* a context that refuses a node: the line is read without its blip */ } };
  ctx.events.on('campaign:squad:say', (e) => { if (e && host.playing) say(e.who); });
  // In the scene a chapter ends with the run is over, and whoever of the companions speaks there has their two notes.
  ctx.events.on('campaign:scene', (e) => { if (e && e.key) say(e.who); });

  return { name: 'squadblip', snapshot: () => ({ played }) };
}
