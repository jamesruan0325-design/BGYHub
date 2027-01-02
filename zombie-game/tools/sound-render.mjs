#!/usr/bin/env node
// Renders the sounds of the second game, and three of the wave game beside them, offline in
// headless Chromium through the builders the game itself plays them with (src/audio.js), measures
// each one, writes it as a WAV with a picture of its spectrum, and checks eleven things that must
// hold between them. The page that does the rendering is tools/lib/sound-page.js; how a sound is
// rendered and what each measure means is told there.
//
//   node tools/sound-render.mjs [--out DIR] [--only name,name] [--no-minute] [--json FILE]
//
//   --out        where the WAVs and pictures go (default: .shots/sound under the game's folder)
//   --only       render only these (names as the table prints them); the checks that lack a row are told as not run
//   --no-minute  leave out the scripted minutes (the checks from the fourth on are then not run)
//   --json       the table as data
//
// What is printed for every sound: its length, its peak, its loudness, the band its energy lies in.
//   peak     dBFS, of the sound at the level it reaches the master chain with (its own gain times its bus)
//   loudest  LUFS: the loudest 400 ms of it, K-weighted as ITU-R BS.1770 weights (momentary loudness, its maximum)
//   punch    LUFS: the same over 50 ms
//   level    LUFS, beds only: the K-weighted mean over the steady render
//   energy   Hz: 5 % of the energy lies below the first number and 5 % above the second; then its centre of gravity
//
// The checks:
//   1  no cue of the mode peaks above the loudest shot of the six guns
//   2  no bed is nearer than 12 dB to a pistol shot: the loudest 50 ms of each ("punch"), the bed with the
//      night's wind in it. A shot is over in a twentieth of a second, so a 400 ms window reads it
//      some 9 dB low, with the silence that fills the window; 50 ms holds the shot and is the
//      harder of the two windows on a bed. The 400 ms figures are printed beside it
//   3  the tide's warning is at least 6 dB above the Dread bed (the loudest 400 ms of each), also heard from behind
//   4  the full mix of the scripted minute (tools/lib/sound-minute.js), played through the game's own
//      sound system at full volume, does not clip after the master chain: no sample at full scale
//   5  the same minute with the three companions firing through all of it (each as fast as its gun
//      fires, magazine after magazine): by the sound system's own counts never more than 24
//      one-shot voices at once, the companions and the cues together never more than 16 of them
//      (8 are never theirs), every round and reload of theirs asked for; and no sample at full scale
//   6  the same counts and the same full scale for the end of the chapter in the yard: the bus started,
//      caught, running and pulling out, with the gun, the companions and the infected at their loudest;
//      and its engine, which runs under all of it, is at least 10 dB below a pistol shot (loudest 50 ms)
// and of the chapter that plays before a sheet (the rows from film-walk on: what has a place is measured from
// where it is heard, 18 m before the sheet, 200 m off at the generator, 385 m off at the bus):
//   7  every strain of its tune is at least 7 dB under a pistol shot on the ground (loudest 50 ms), and still heard for what it is where the bus
//      stands: between 400 and 3200 Hz, where the horn speaks, its loudest 400 ms are at least 6 dB over everything
//      else that is always there while it plays (the wind and the crickets)
//   8  on the road the light is quieter than the dark: the mean level of all that is always there
//   9  the only shot in the film is 5 to 9 dB under one's own pistol (loudest 50 ms), and nothing of a horn's lies
//      where a gun's body does: 95 % of it over 380 Hz
//  10  nothing leaves the horn that a horn does not give (90 % of every strain between 380 and 3300 Hz), and a film that
//      fails sinks to seven tenths of its pitch: read from the samples, before the tell and just before the dark
//  11  the counts and the full scale of the fifth for that chapter's own minute, and never more than three long voices
// Exit code 0 when every check that ran holds.
import { STRAINS } from '../src/campaign/filmtape.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openHarness, realErrors, ROOT } from './lib/browser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = { out: path.join(ROOT, '.shots', 'sound'), only: null, minute: true, json: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--out') opt.out = path.resolve(args[++i]);
  else if (a === '--only') opt.only = String(args[++i]).split(',');
  else if (a === '--no-minute') opt.minute = false;
  else if (a === '--json') opt.json = path.resolve(args[++i]);
  else {
    console.error('usage: node tools/sound-render.mjs [--out DIR] [--only name,name] [--no-minute] [--json FILE]');
    process.exit(2);
  }
}

const pad = (v, n) => String(v).padStart(n);
const fixed = (v, d = 1) => (typeof v === 'number' ? v.toFixed(d) : '');

fs.mkdirSync(opt.out, { recursive: true });
const h = await openHarness(path.join(here, 'lib', 'sound-page.js'), { width: 320, height: 200 });
const rows = [];
const minutes = [];
let failed = 0;
try {
  await h.page.waitForFunction(() => window.__sound, null, { timeout: 60000 });
  const about = await h.page.evaluate(() => window.__sound.about());
  const list = (await h.page.evaluate(() => window.__sound.list())).filter((item) => !opt.only || opt.only.includes(item.name));
  console.log(`rendered at ${about.rate} Hz, numbers the mean of ${about.repeats} performances (the peak the highest); files in ${opt.out}`);
  // The measure itself, read off a tone whose numbers are known.
  const tone = await h.page.evaluate(() => window.__sound.calibrate());
  const true_ = Math.abs(tone.peak - tone.expected.peak) <= 0.1 && [tone.level, tone.loud, tone.punch].every((v) => Math.abs(v - tone.expected.level) <= 0.2);
  if (!true_) failed += 1;
  console.log(`the measure ${true_ ? 'holds' : 'IS OFF'}: a 997 Hz sine of peak -20 dBFS reads ${fixed(tone.peak, 2)} dBFS, level ${fixed(tone.level, 2)} LUFS, loudest 400 ms ${fixed(tone.loud, 2)}, loudest 50 ms ${fixed(tone.punch, 2)} (the standard: ${tone.expected.level})`);
  console.log('');
  console.log(`${'sound'.padEnd(22)}${'of'.padEnd(15)}${pad('length s', 9)}${pad('peak dBFS', 11)}${pad('loudest LUFS', 14)}${pad('punch LUFS', 12)}${pad('level LUFS', 12)}   energy Hz (5 %–95 %, centre)`);
  for (const item of list) {
    const row = await h.page.evaluate(([name, files]) => window.__sound.measure(name, files), [item.name, true]);
    if (row.png) fs.writeFileSync(path.join(opt.out, `${row.name}.png`), Buffer.from(row.png, 'base64'));
    if (row.wav) fs.writeFileSync(path.join(opt.out, `${row.name}.wav`), Buffer.from(row.wav, 'base64'));
    row.files = !!row.png;
    delete row.png;
    delete row.wav;
    rows.push(row);
    console.log(`${row.name.padEnd(22)}${row.of.padEnd(15)}${pad(fixed(row.kind === 'cue' ? row.length : row.seconds, 2), 9)}${pad(fixed(row.peak), 11)}${pad(fixed(row.loud), 14)}${pad(fixed(row.punch), 12)}${pad(row.kind === 'cue' ? '' : fixed(row.level), 12)}   ${row.band.low}–${row.band.high}, ${row.band.centre}${row.files ? '' : '   (measured only)'}`);
  }

  // What two of the pictures must show, read from the samples.
  const notice = rows.find((r) => r.role === 'notice');
  const warning = rows.find((r) => r.role === 'warning');
  console.log('');
  if (warning && warning.facts) {
    const f = warning.facts;
    console.log(`tide-warning: the low voices' fundamental at ${f.track.map(([t, hz]) => `${t} s ${hz} Hz`).join(', ')}`);
    console.log(`              ${f.cents} cents in ${f.over} s, which is ${f.wholeRise} cents over the whole rise (a fifth is 702); its last half second is ${f.swell} dB over its first`);
  }
  if (notice && notice.facts) {
    const f = notice.facts;
    console.log(`notice: the chime's notes are ${f.chime[0]} Hz and then ${f.chime[1]} Hz (asked for: 660 and 528)`);
    console.log(`        the voice: ${f.bursts} bursts, sounding for ${f.sounding} s of its seconds; its first formant moves between ${f.f1[0]} and ${f.f1[1]} Hz, its second between ${f.f2[0]} and ${f.f2[1]} Hz, and jumps more than 250 Hz from one 20 ms to the next ${f.jumps} times`);
  }

  const fails = rows.find((r) => r.role === 'sinks');
  if (fails) {
    const f = fails.facts;
    console.log(`film-fails: a note written as A5 is heard at ${f.before} Hz before the tell (${f.beforeShare} of it), one written as D5 at ${f.end} Hz 0.12 s before the dark (${f.endShare} of it; asked for: ${f.asked})`);
  }
  const alone = rows.find((r) => r.role === 'lightAlone');
  const far = rows.find((r) => r.role === 'tuneFar');
  if (alone && far) console.log(`film-walk-bus: between 400 and 3200 Hz its loudest 400 ms are ${fixed(far.horn.loud)} dB and its mean ${fixed(far.horn.level)}; the wind and the crickets there ${fixed(alone.horn.loud)} and ${fixed(alone.horn.level)}`);

  if (opt.minute && !opt.only) {
    console.log('');
    for (const [campaign, squad, finale, film] of [[true, false, false], [false, false, false], [true, true, false], [true, true, true], [true, true, false, true]]) {
      const m = await h.page.evaluate(([c, files, q, f, v]) => window.__sound.minute(c, files, q, f, v), [campaign, true, squad, finale, !!film]);
      if (m.png) fs.writeFileSync(path.join(opt.out, `${m.name}.png`), Buffer.from(m.png, 'base64'));
      if (m.wav) fs.writeFileSync(path.join(opt.out, `${m.name}.wav`), Buffer.from(m.wav, 'base64'));
      delete m.png;
      delete m.wav;
      minutes.push(m);
      console.log(`${m.name}: ${m.played} sounds played (${m.cues} cues of the mode, at most ${m.cuePeak} at once; ${m.cuesLeftOut} left out, ${m.cuesGaveWay} gave way), ${m.dropped} dropped, at most ${m.peakVoices} voices`);
      console.log(`${' '.repeat(m.name.length)}  after the master chain at full volume: peak ${fixed(m.peak, 2)} dBFS (sample ${m.peakSample} at ${m.peakAt} s), ${m.full} samples at full scale, ${m.knee} % of the samples in the soft clip's bend; whole minute ${fixed(m.level)} LUFS, loudest 400 ms ${fixed(m.loud)} LUFS`);
      if (squad) console.log(`${' '.repeat(m.name.length)}  the companions: ${m.squadRounds} rounds and ${m.squadReloads} reloads sent, ${m.guns} played, ${m.gunsLeftOut} left out; at most ${m.gunPeak} voices of theirs at once, ${m.ownPeak} with the cues; at most ${m.livePeak} one-shot voices at once of 24${film ? `, ${m.longPeak} of them long` : ''}`);
    }
  }

  // ---- the checks ----
  console.log('');
  const say = (n, ok, text) => {
    if (ok === false) failed += 1;
    console.log(`check ${n}  ${ok === null ? 'NOT RUN' : ok ? 'PASS   ' : 'FAIL   '}  ${text}`);
  };
  const guns = rows.filter((r) => r.role === 'gun' || r.role === 'pistol');
  const cues = rows.filter((r) => r.of === 'the mode' && r.kind === 'cue');
  const beds = rows.filter((r) => r.kind === 'bed');
  const pistol = rows.find((r) => r.role === 'pistol');
  const dread = rows.find((r) => r.role === 'dread');
  const behind = rows.find((r) => r.role === 'warningBehind');

  if (guns.length === 6 && cues.length > 0) {
    const gun = guns.reduce((a, b) => (b.peak > a.peak ? b : a));
    const cue = cues.reduce((a, b) => (b.peak > a.peak ? b : a));
    say(1, cue.peak <= gun.peak, `the loudest gun peaks at ${fixed(gun.peak)} dBFS (${gun.name}); the highest peak of the ${cues.length} cues is ${fixed(cue.peak)} dBFS (${cue.name}), ${fixed(gun.peak - cue.peak)} dB under it; the pistol peaks at ${fixed(pistol.peak)}`);
  } else say(1, null, 'needs the six guns and the cues');
  if (pistol && beds.length > 0) {
    const bed = beds.reduce((a, b) => (b.punch > a.punch ? b : a));
    say(2, beds.every((b) => pistol.punch - b.punch >= 12), `a pistol shot's loudest 50 ms is ${fixed(pistol.punch)} LUFS; the loudest bed is ${bed.name} at ${fixed(bed.punch)} LUFS, ${fixed(pistol.punch - bed.punch)} dB under it (${beds.map((b) => `${b.name.replace('bed-', '')} ${fixed(pistol.punch - b.punch)}`).join(', ')})`);
    console.log(`                  by 400 ms windows the shot reads ${fixed(pistol.loud)} LUFS and the beds are under it by: ${beds.map((b) => `${b.name.replace('bed-', '')} ${fixed(pistol.loud - b.loud)}`).join(', ')}`);
  } else say(2, null, 'needs the pistol and the beds');
  if (warning && dread && behind) {
    say(3, warning.loud - dread.loud >= 6 && behind.loud - dread.loud >= 6, `the warning's loudest 400 ms is ${fixed(warning.loud)} LUFS, ${fixed(warning.loud - dread.loud)} dB over the Dread bed's ${fixed(dread.loud)} (its level: ${fixed(dread.level)}); heard from behind ${fixed(behind.loud)} LUFS, ${fixed(behind.loud - dread.loud)} dB over it`);
  } else say(3, null, 'needs the warning, the warning from behind and the Dread bed');
  const mix = minutes.find((m) => m.name === 'minute');
  if (mix) {
    const wave = minutes.find((m) => m.name === 'minute-wave-only');
    say(4, mix.full === 0 && mix.peakSample < 1, `the minute's full mix peaks at ${fixed(mix.peak, 2)} dBFS after the master chain, no sample at full scale; the same minute without the mode's sounds peaks at ${fixed(wave.peak, 2)} dBFS`);
  } else say(4, null, 'the scripted minute was left out');
  const crowd = minutes.find((m) => m.name === 'minute-squad');
  if (crowd) {
    say(5, crowd.livePeak <= 24 && crowd.ownPeak <= 16 && crowd.guns + crowd.gunsLeftOut === crowd.squadSent && crowd.guns > 0 && crowd.full === 0 && crowd.peakSample < 1,
      `with the three companions firing through the minute: at most ${crowd.livePeak} one-shot voices at once (24), the companions and the cues together at most ${crowd.ownPeak} (16: ${24 - crowd.ownPeak} never theirs), ${crowd.guns} of their ${crowd.squadSent} rounds and reloads played and ${crowd.gunsLeftOut} left out; the mix peaks at ${fixed(crowd.peak, 2)} dBFS, ${crowd.full} samples at full scale`);
  } else say(5, null, 'the scripted minute was left out');
  const yard = minutes.find((m) => m.name === 'finale-squad');
  const idle = rows.find((r) => r.name === 'bus-idle');
  if (yard && idle && pistol) {
    say(6, yard.livePeak <= 24 && yard.ownPeak <= 16 && yard.cuePeak <= 4 && yard.full === 0 && yard.peakSample < 1 && pistol.punch - idle.punch >= 10,
      `the end in the yard, with the three companions firing: at most ${yard.livePeak} one-shot voices at once (24), ${yard.ownPeak} of the companions and the cues together (16), ${yard.cuePeak} cues (4), ${yard.cuesLeftOut} left out and ${yard.cuesGaveWay} given way; the mix peaks at ${fixed(yard.peak, 2)} dBFS, ${yard.full} samples at full scale; the running engine is ${fixed(pistol.punch - idle.punch)} dB under a pistol shot`);
  } else say(6, null, 'needs the scripted minutes, the pistol and the running engine');

  const tune = rows.find((r) => r.role === 'tune');
  const strains = rows.filter((r) => r.role === 'tune' || r.role === 'horn');
  if (tune && far && alone && pistol) {
    const over = far.horn.loud - alone.horn.level;
    const loudest = strains.reduce((a, b) => (b.punch > a.punch ? b : a));
    say(7, pistol.punch - loudest.punch >= 7 && over >= 6, `on the ground the tune's loudest 50 ms are ${fixed(pistol.punch - tune.punch)} dB under a pistol shot, those of its loudest strain (${loudest.name}) ${fixed(pistol.punch - loudest.punch)} (loudest 400 ms ${fixed(tune.loud)} and ${fixed(loudest.loud)} LUFS); where the bus stands (${fixed(far.loud)} LUFS) it is ${fixed(over)} dB over the wind and the crickets in the horn's range`);
  } else say(7, null, 'needs the tune near and far, the road in the light and the pistol');
  const light = rows.find((r) => r.role === 'light');
  const night = rows.find((r) => r.role === 'dark');
  if (light && night) say(8, light.level < night.level, `where the bus stands the light is ${fixed(light.level)} LUFS and the dark ${fixed(night.level)}: ${fixed(night.level - light.level)} dB louder`);
  else say(8, null, 'needs the road in the light and in the dark');
  const old = rows.find((r) => r.role === 'filmShot');
  if (old && pistol) say(9, pistol.punch - old.punch >= 5 && pistol.punch - old.punch <= 9 && old.band.low >= 380, `the film's shot is ${fixed(pistol.punch - old.punch)} dB under one's own pistol on the ground; its energy lies between ${old.band.low} and ${old.band.high} Hz, the pistol's between ${pistol.band.low} and ${pistol.band.high}`);
  else say(9, null, 'needs the film\'s shot and the pistol');
  if (strains.length === Object.keys(STRAINS).length && fails) {
    const f = fails.facts;
    say(10, strains.every((r) => r.band.low >= 380 && r.band.high <= 3300) && Math.abs(f.beforeShare - 1) < 0.01 && Math.abs(f.endShare - f.asked) < 0.02,
      `the strains lie between ${Math.min(...strains.map((r) => r.band.low))} and ${Math.max(...strains.map((r) => r.band.high))} Hz; before the tell the pitch is ${f.beforeShare} of what is written, just before the dark ${f.endShare}`);
  } else say(10, null, 'needs every strain and the one that fails');
  const ground = minutes.find((m) => m.name === 'film-squad');
  if (ground) {
    say(11, ground.livePeak <= 24 && ground.ownPeak <= 16 && ground.cuePeak <= 4 && ground.longPeak <= 3 && ground.longPeak > 0 && ground.full === 0 && ground.peakSample < 1,
      `the chapter's own minute, with the three companions firing: at most ${ground.livePeak} one-shot voices at once (24), ${ground.longPeak} long ones (3), ${ground.cuePeak} cues (4), ${ground.ownPeak} of the mode in all (16), ${ground.cuesLeftOut} cues left out and ${ground.cuesGaveWay} given way; the mix peaks at ${fixed(ground.peak, 2)} dBFS, ${ground.full} samples at full scale`);
  } else say(11, null, 'the scripted minutes were left out');

  const errors = realErrors(h.errors);
  if (errors.length) {
    failed += 1;
    console.log(`the page logged ${errors.length} errors:`);
    for (const line of errors.slice(0, 10)) console.log(`  ${line}`);
  }
  if (opt.json) fs.writeFileSync(opt.json, JSON.stringify({ about, tone, rows, minutes }, null, 1));
} finally {
  await h.close();
}
process.exit(failed ? 1 : 0);
