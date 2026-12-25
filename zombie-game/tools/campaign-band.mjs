#!/usr/bin/env node
// A band of campaign runs: tools/campaign-sim.mjs once for every page and seed asked for, two at a
// time, and one table out of them. The rows of the pacing bands (design 8.4, with the owner's
// decision B-9) are worked out as far as today's game lets them be measured; every rate comes
// with its standard error, so that nobody reads six runs as a law.
//
//   node tools/campaign-band.mjs --seeds 1-6 [--pages desktop,touch] [--bot shooter|idle|thumbs]
//        [--jobs 2] [--out DIR] [--preset low] [--ratio 1.5] [--max 900] [--render 6] [--json FILE] [--reuse]
//        [--set campaign.director.tide.runners=0.5,...] [--retries 3]
//
//   --seeds   1-6, or 1,2,5; one run for each on every page
//   --bot     thumbs plays through the touch controls: with it, --pages must be touch alone
//   --jobs    runs at a time (2: the machine has four cores and is shared)
//   --out     where each run's JSON and text are kept (default: a folder under the system's
//             temporary directory); --reuse takes a run's JSON from there when it is already there
//   --json    the table as data
//   --render  handed on to every run: draw every Nth frame; 0 draws nothing (several times faster,
//             and the draw calls and triangles are then not counted)
//   --set     an experiment, handed on to every run: numbers of CONFIG changed for these runs only.
//             The table says so in its first line; it measures the experiment, not the game
//
//   --retries a player who retries, handed on to every run: after a failure the run starts again
//             from the stored checkpoint, up to this many times (every run has a browser context
//             and so a storage of its own). A row then says how many tries it took and the
//             result's own count of retries, and the table gives two rates: completed at the
//             first try, and completed within the retries. The rows of the pacing bands are then
//             those of each run's last try: read them from a table made without --retries
//
// After the bands the table says what a tide is like (design 1.3, rules 4 and 6: how many of a
// tide reach the player, how soon, and how it ends) and the variety row of design 8.5 (the start
// guns, the overlap of the Stander sets, the spread of each tide's start along the way).
//
// The director's two rules beside the states have rows of their own (firstTides and passed below):
// no tide in the first steps (no first tide warned before tide.firstAfter, the dwell rule's
// breaks counted apart; 0, always), where and when the first tide was warned (mean and standard
// deviation), and the Dreads that passed without a tide, with where they fell: before a run's
// first tide, between two tides, or after its last (only one between two tides lengthens a gap
// between tide starts). The first is judged against the numbers
// the runs were held to; when an experiment (--set) changed them, a second line counts the same
// against the game's own. The tides of which nobody came within 3 m of the player are marked when
// they are more than one in five.
//
// "Not a clock" is the coefficient of variation of the gaps between tide starts, pooled over the
// runs, and it comes with its standard error: the spread of the same number over 2 000 tables
// drawn again from the runs at hand (gapsVariation below), because two gaps of one run are not
// two independent values.
//
// A run's time, in every row and band, is the chapter's clock at its end (snapshot().clock; owner's
// decision B-18): it stands at 0 until the first shutter is up.
// A run that the player does not survive is a failed run: "completes" here is "completes without
// a retry", which with --retries is "arrived at the first try".
// Exit code 0 when every run kept the things that hold always: nothing was created in view, the
// page logged no error, no first tide was warned before the wait it was held to was over (but by
// the dwell rule), and, with the phone player, no touch went beyond a thumb's limits.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fateCounts, THUMBS_NEED_TOUCH } from './campaign-sim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// The limits a run is read against (CONFIG.campaign and design 8.3; the harness reports, this
// table marks what is over).
// firstAfter: the game's own wait of the first tide (CONFIG.campaign.director.tide.firstAfter; a
// test holds the two together). unmet: per cent of tides of which nobody came within 3 m.
export const LIMITS = { drawCalls: 48, triangles: 78000, fieldMeanMs: 0.40, alive: 24, firstAfter: { metres: 45, clock: 40 }, unmet: 20 };

/** "1-3,7" -> [1, 2, 3, 7] */
export function seedList(text) {
  const out = [];
  for (const part of String(text).split(',')) {
    const m = /^(\d+)-(\d+)$/.exec(part.trim());
    if (m) for (let i = Number(m[1]); i <= Number(m[2]); i++) out.push(i);
    else if (part.trim() !== '') out.push(Number(part));
  }
  return out.filter((n) => Number.isFinite(n));
}

/** A share k of n with its standard error, both in points of a hundred. */
export function rate(k, n) {
  if (!(n > 0)) return { k, n, share: null, se: null, text: `${k} of ${n}` };
  const p = k / n;
  const se = Math.sqrt((p * (1 - p)) / n);
  return { k, n, share: p * 100, se: se * 100, text: `${(p * 100).toFixed(1)} % ± ${(se * 100).toFixed(1)} (${k} of ${n})` };
}

/** Mean and the standard error of the mean. */
export function mean(values) {
  const n = values.length;
  if (!n) return { n, mean: null, se: null, text: 'no value' };
  const m = values.reduce((a, b) => a + b, 0) / n;
  const v = n > 1 ? values.reduce((a, b) => a + (b - m) * (b - m), 0) / (n - 1) : 0;
  const se = Math.sqrt(v / n);
  return { n, mean: m, sd: Math.sqrt(v), se, text: `${m.toFixed(2)} ± ${se.toFixed(2)} (n ${n})` };
}

export function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** The coefficient of variation of a list (standard deviation of the sample over its mean), or null. */
export function variation(values) {
  if (values.length < 2) return null;
  const m = mean(values);
  return m.mean > 0 ? m.sd / m.mean : null;
}

/**
 * The coefficient of variation of the gaps between tide starts, pooled over a list of rows, with
 * its standard error. Two gaps of one run are not two independent draws (a run that is slow is
 * slow twice), so the error is not the books' formula for a sample: it is the spread of the same
 * number over `draws` tables made by drawing the runs again, with replacement, from the runs at
 * hand. The draws follow a small generator of their own from a fixed seed, so a table reads the
 * same every time it is made. `se` is null with fewer than two gaps.
 */
export function gapsVariation(rows, draws = 2000, seed = 20261) {
  const gaps = rows.flatMap((r) => r.gaps || []);
  const out = { n: gaps.length, cv: variation(gaps), mean: gaps.length ? mean(gaps).mean : null, se: null };
  if (out.cv === null) return out;
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const found = [];
  for (let i = 0; i < draws; i++) {
    const again = [];
    for (let k = 0; k < rows.length; k++) for (const g of rows[Math.floor(next() * rows.length)].gaps || []) again.push(g);
    const v = variation(again);
    if (v !== null) found.push(v);
  }
  out.se = found.length > 1 ? mean(found).sd : null;
  return out;
}

const known = (v) => (v === undefined ? null : v);

/**
 * Where a run's passed Dreads fell: before its first tide (they move where and when the first
 * tide begins), between two tides (the only ones that lengthen a gap between tide starts), or
 * after its last tide (the gate or the end came before another tide could). Read from the run's
 * events; null for a run that tells no state changes.
 */
export function passPlaces(res) {
  const events = res.events;
  if (!Array.isArray(events)) return null;
  const tides = events.filter((e) => e[1] === 'campaign:tide').map((e) => e[0]);
  const where = { before: 0, between: 0, after: 0 };
  for (const e of events) {
    if (e[1] !== 'campaign:state' || !e[2] || e[2].why !== 'pass') continue;
    if (!tides.length || e[0] < tides[0]) where.before += 1;
    else if (e[0] > tides[tides.length - 1]) where.after += 1;
    else where.between += 1;
  }
  return where;
}

/** One run's row of the table, from the JSON of tools/campaign-sim.mjs. */
export function rowOf(res) {
  const e = res.end || {};
  const road = e.road || {};
  const d = res.director || { shares: {}, tides: [] };
  const how = e.state === 'done' ? 'arrived' : e.state === 'failed' ? 'died' : 'ran out of time';
  const gaps = [];
  for (let i = 1; i < d.tides.length; i++) gaps.push(d.tides[i].at - d.tides[i - 1].at);
  return {
    page: res.page, seed: res.seed, bot: res.bot,
    how, done: e.state === 'done', died: e.state === 'failed',
    // The run's time is the chapter's clock (B-18), not the seconds since the run was entered.
    metres: e.metres, zone: e.zone, time: e.clock,
    tides: d.tides.length, gaps, lifts: d.tides.map((t) => t.strainPeak - t.strainBefore),
    mostAlive: road.mostAlive || 0,
    created: res.created.length, inView: res.inView, edgeInView: res.edgeInView,
    calls: res.worst && res.worst.calls ? res.worst.calls.calls : null,
    triangles: res.worst && res.worst.triangles ? res.worst.triangles.triangles : null,
    fieldMs: res.fields.meanMs, fieldWorstMs: res.fields.maxMs,
    stuck: res.stuck.seconds, stuckByGame: road.stuckSeconds || 0,
    errors: res.errors.length,
    calm: (d.shares.quiet || 0) + (d.shares.lull || 0), outside: d.outside,
    calmSeconds: ((d.shares.quiet || 0) + (d.shares.lull || 0)) * d.outside, holdSeconds: (d.shares.hold || 0) * d.outside,
    deathState: res.death ? res.death.state : null,
    // Where the run was lost: the zone and the metres of the last time down, and the director's state then.
    death: res.death ? { zone: res.death.down ? res.death.down.zone : res.death.zone, metres: res.death.down ? res.death.down.metres : res.death.metres, state: res.death.state } : null,
    // The guns: rounds fired, rounds that hit a zombie, kills, kills by a head shot.
    shots: res.shots ? res.shots.fired : null, hits: res.shots ? res.shots.hit : null,
    heads: res.kills.filter((k) => k[2]).length,
    // Seconds each habit of the bot had the step ('none': no habit had it).
    habits: Object.fromEntries(Object.entries((res.botStats && res.botStats.seconds) || {}).map(([k, v]) => [k || 'none', v])),
    // The phone player: touches beyond a thumb's limits.
    breaches: res.thumbs ? res.thumbs.breaches.length : 0,
    // The rules of a run: times down, medicine boxes used, things taken (guns, boxes, ammunition, grenades).
    downs: e.survivor ? e.survivor.downs : 0,
    heals: (res.events || []).filter((ev) => ev[1] === 'campaign:heal' && ev[2] && ev[2].phase === 'done').length,
    took: e.items ? e.items.took : { gun: 0, box: 0, ammo: 0, grenade: 0 },
    kills: res.kills.length, hurt: res.hurts.reduce((a, h) => a + h[1], 0), health: e.health,
    fates: fateCounts(res.fates || []),
    waveGame: res.waveGame,
    // A player who retries: the starts it took (1: none), how many retries were allowed, the
    // result's own count (the checkpoint part's, which the finished screen shows), and how each
    // failed try ended.
    tries: res.tries || 1, retries: res.retries || 0,
    ownRetries: e.checkpoint && Number.isFinite(e.checkpoint.retries) ? e.checkpoint.retries : null,
    attempts: (res.attempts || []).map((a) => ({
      metres: a.metres, zone: a.zone, clock: a.clock, state: a.death ? a.death.state : null, down: a.death && a.death.down ? { zone: a.death.down.zone, metres: a.death.down.metres } : null, from: a.again ? a.again.metres : null,
      passes: known(a.passes), firstTide: a.firstTide || null, breaks: known(a.breaks), held: known(a.held),
    })),
    // The director's two rules in the run's last try: Dreads that passed, the first tide's
    // warning {clock, metres}, whether the dwell rule broke its wait, whether the try was held to
    // the wait at all (null: a page from before the rules); and the rules' numbers as the page ran them.
    passes: known(d.passes), firstTide: d.firstTide || null, breaks: known(d.breaks), held: known(d.held),
    passWhere: passPlaces(res),
    rules: (res.start && res.start.rules) || null,
    // Every tide with what became of its own creatures (tideRows of the harness), where each
    // began, and what the run drew at its start.
    tideRows: res.tides || [], tideMetres: d.tides.map((t) => t.metres),
    guns: res.draws ? res.draws.guns : null,
    standers: res.draws ? res.draws.standers.map((s) => (s ? 1 : 0)) : null,
    // How the page was set: a seed is one run only with these beside it (settingsOf below).
    preset: res.preset || null, ratio: Number.isFinite(res.ratio) ? res.ratio : null,
    drawn: res.render === undefined || res.render === null ? null : Number(res.render) > 0,
  };
}

/**
 * How the pages of a list of runs were set, as words for the table's first line, or '' when the
 * runs do not say. A seed gives one run only on one picture preset: the sparks and the blood
 * round their count at random from the stream the director draws from, and the preset sets the
 * count; on "high" a drawn frame takes from that stream too. So a seed is read with its preset
 * and with "drawn" or "undrawn" beside it, and a rate with the preset it was read on.
 */
export function settingsOf(rows) {
  const said = rows.filter((r) => r.preset);
  if (!said.length) return '';
  const list = (values) => [...new Set(values)].sort().join(' and ');
  const drawn = [...new Set(said.map((r) => r.drawn))];
  const how = drawn.length > 1 ? 'some drawn, some undrawn' : drawn[0] === null ? '' : drawn[0] ? 'drawn' : 'undrawn';
  const ratios = said.filter((r) => r.ratio !== null).map((r) => r.ratio);
  return `picture preset ${list(said.map((r) => r.preset))}${ratios.length ? `, pixel ratio ${list(ratios)}` : ''}${how ? `, ${how}` : ''}`;
}

/**
 * Arrived at the first try, by the gun the run's draw laid at the start: one rate for each gun.
 * The one rate over all runs hides it when two guns give two different walks.
 */
export function byStartGun(rows) {
  const out = {};
  for (const r of rows) {
    if (!r.guns || !r.guns.length) continue;
    const g = out[r.guns[0]] || (out[r.guns[0]] = { k: 0, n: 0 });
    g.n += 1;
    if (r.done && (r.tries || 1) === 1) g.k += 1;
  }
  for (const id of Object.keys(out)) out[id] = rate(out[id].k, out[id].n);
  return out;
}

/**
 * What a tide is like, over every tide of a list of runs (design 1.3: rule 4, a tide reaches the
 * player; rule 6, a tide ends). `unmet`: tides of which nobody ever came within 3 m of the player.
 * `ends`: how the director ended them ('spent': all out and at most tide.endAwake awake; 'time':
 * cut off after tide.maxTime; 'mercy'; 'hold' and 'shutter': an event took over; 'run': the run
 * ended in it). `unended`: tides that were cut off by the clock or in which the run ended.
 */
export function tideBands(rows) {
  const tides = rows.flatMap((r) => r.tideRows || []);
  const n = tides.length;
  const got = (key) => tides.map((t) => t[key]).filter((v) => v !== null && v !== undefined);
  const ends = {};
  for (const t of tides) { const k = t.end === null || t.end === undefined ? 'run' : t.end; ends[k] = (ends[k] || 0) + 1; }
  const made = tides.reduce((a, t) => a + t.made, 0);
  // Tides an event cut off (the gate's hold, a shutter) were never given their time: the rows
  // that judge a tide are also told without them.
  const own = tides.filter((t) => t.end !== 'hold' && t.end !== 'shutter');
  return {
    n, own: own.length,
    size: mean(tides.map((t) => t.total)), made: mean(tides.map((t) => t.made)),
    near3: mean(tides.map((t) => t.near3)), near10: mean(tides.map((t) => t.near10)),
    near3Share: rate(tides.reduce((a, t) => a + t.near3, 0), made),
    unmet: rate(tides.filter((t) => t.near3 === 0).length, n),
    unmetOwn: rate(own.filter((t) => t.near3 === 0).length, own.length),
    lifts: rate(tides.filter((t) => t.lift >= 20).length, n),
    liftsOwn: rate(own.filter((t) => t.lift >= 20).length, own.length),
    lift: mean(tides.map((t) => t.lift)),
    first10: { n: got('first10').length, median: median(got('first10')), never: rate(n - got('first10').length, n) },
    first3: { n: got('first3').length, median: median(got('first3')) },
    seconds: { n: got('seconds').length, median: median(got('seconds')), max: got('seconds').length ? Math.max(...got('seconds')) : null },
    rest: { n: got('rest').length, median: median(got('rest')), max: got('rest').length ? Math.max(...got('rest')) : null },
    gone: { n: got('gone').length, median: median(got('gone')), max: got('gone').length ? Math.max(...got('gone')) : null },
    ends,
    unended: rate(tides.filter((t) => t.end === 'time' || t.end === null || t.end === undefined).length, n),
  };
}

/**
 * No tide in the first steps (owner's decision D-7 a), over every try of a list of runs: the
 * failed tries of a run with retries and its last one. A try is counted when it was held to the
 * wait (it began in the first shelter) and had a first tide.
 *
 *   tries     tries the rule held, with or without a tide
 *   n         of them, those with a first tide
 *   early     first tides warned before the wait was over and not by the dwell rule: 0, always
 *   breaks    first tides warned before it was over because the squad gained no ground (the dwell
 *             rule, the one thing that may break the wait): counted apart
 *   clock, metres   mean and standard deviation of where and when the first tide was warned
 *   free      tries that were not held (from a checkpoint beyond the start)
 *   unknown   tries of a page that does not tell (from before the rule)
 *   against   the wait the tries were judged by: `against` when given, else each run's own
 *             numbers (start.rules of its JSON), else the game's (LIMITS.firstAfter); `mixed`
 *             says the runs did not all have the same
 */
export function firstTides(rows, against = null) {
  const out = { tries: 0, n: 0, early: 0, breaks: 0, free: 0, unknown: 0, clocks: [], metres: [], against: null, mixed: false, list: [] };
  for (const r of rows) {
    const F = against || (r.rules && r.rules.firstAfter) || LIMITS.firstAfter;
    if (out.against && (out.against.metres !== F.metres || out.against.clock !== F.clock)) out.mixed = true;
    out.against = out.against || { metres: F.metres, clock: F.clock };
    for (const t of [...(r.attempts || []), r]) {
      if (t.held === null || t.held === undefined) { out.unknown += 1; continue; }
      if (!t.held) { out.free += 1; continue; }
      out.tries += 1;
      if (!t.firstTide) continue;
      out.n += 1;
      out.clocks.push(t.firstTide.clock);
      out.metres.push(t.firstTide.metres);
      if (!(t.firstTide.clock < F.clock || t.firstTide.metres < F.metres)) continue;
      // Sooner than the wait: by the dwell rule (the director counted the break), or a fault.
      const broke = (t.breaks || 0) > 0;
      if (broke) out.breaks += 1; else out.early += 1;
      out.list.push({ page: r.page, seed: r.seed, clock: t.firstTide.clock, metres: t.firstTide.metres, dwell: broke });
    }
  }
  out.clock = mean(out.clocks);
  out.metre = mean(out.metres);
  delete out.clocks; delete out.metres;
  return out;
}

/**
 * The Dreads that passed without a tide (owner's decision D-18), over the last tries of a list of
 * runs: how many a run, and their share of the Dreads that ended in a tide or passed.
 */
export function passed(rows) {
  const mine = rows.filter((r) => r.passes !== null && r.passes !== undefined);
  const k = mine.reduce((a, r) => a + r.passes, 0);
  // Where they fell, over the runs that tell it (passPlaces): only one between two tides lengthens a gap.
  const told = mine.filter((r) => r.passWhere);
  const where = told.length ? told.reduce((a, r) => ({ before: a.before + r.passWhere.before, between: a.between + r.passWhere.between, after: a.after + r.passWhere.after }), { before: 0, between: 0, after: 0 }) : null;
  return { runs: mine.length, total: k, perRun: mean(mine.map((r) => r.passes)), share: rate(k, k + mine.reduce((a, r) => a + r.tides, 0)), where };
}

/**
 * The variety row of design 8.5 over a list of runs: which gun lay at the start (the level's
 * first weapon spot), how much two runs' sets of Standers have in common, and how far apart the
 * runs begin their first, second, third tide along the way.
 * The overlap of two sets is the number of spots at which a Stander stands in both, over the mean
 * size of the two sets (1: the same set; with every spot drawn by itself with chance p it comes
 * to p); `jaccard` is the same count over the spots at which one stands in either.
 */
export function variety(rows) {
  const guns = {};
  for (const r of rows) if (r.guns && r.guns.length) guns[r.guns[0]] = (guns[r.guns[0]] || 0) + 1;
  const sets = rows.filter((r) => r.standers).map((r) => r.standers);
  const overlaps = []; const jaccards = [];
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      let both = 0; let either = 0; let a = 0; let b = 0;
      for (let k = 0; k < sets[i].length; k++) {
        if (sets[i][k]) a++;
        if (sets[j][k]) b++;
        if (sets[i][k] && sets[j][k]) both++;
        if (sets[i][k] || sets[j][k]) either++;
      }
      if (a + b > 0) overlaps.push((2 * both) / (a + b));
      if (either > 0) jaccards.push(both / either);
    }
  }
  const starts = [];
  for (let k = 0; ; k++) {
    const at = rows.filter((r) => (r.tideMetres || []).length > k).map((r) => r.tideMetres[k]);
    if (at.length === 0) break;
    const m = mean(at);
    starts.push({ tide: k + 1, n: at.length, mean: m.mean, sd: at.length > 1 ? m.sd : null });
  }
  return {
    runs: rows.length, guns,
    standing: mean(sets.map((set) => set.reduce((a, v) => a + v, 0))),
    overlap: overlaps.length ? mean(overlaps).mean : null, jaccard: jaccards.length ? mean(jaccards).mean : null, pairs: overlaps.length,
    starts,
  };
}

/** The rows of design 8.4 that can be measured from a list of runs of one bot. */
export function bands(rows) {
  const out = {};
  const pages = [...new Set(rows.map((r) => r.page))];
  out.completes = {};
  // Without a retry: arrived at the first try. A table made with --retries has the second rate too.
  const first = (r) => r.done && (r.tries || 1) === 1;
  for (const page of pages) {
    const mine = rows.filter((r) => r.page === page);
    out.completes[page] = rate(mine.filter(first).length, mine.length);
  }
  out.completes.all = rate(rows.filter(first).length, rows.length);
  out.completesByGun = byStartGun(rows);
  out.retries = rows.reduce((a, r) => Math.max(a, r.retries || 0), 0);
  out.withRetries = rate(rows.filter((r) => r.done).length, rows.length);
  out.tries = rows.reduce((a, r) => { const k = r.done ? String(r.tries || 1) : 'never'; a[k] = (a[k] || 0) + 1; return a; }, {});
  // Every try that failed, the last one of a run that never arrived among them.
  out.failedTries = rows.flatMap((r) => [
    ...(r.attempts || []).map((a, i) => ({ page: r.page, seed: r.seed, try: i + 1, zone: a.down ? a.down.zone : a.zone, metres: a.down ? a.down.metres : a.metres, state: a.state })),
    ...(r.died ? [{ page: r.page, seed: r.seed, try: r.tries || 1, ...(r.death || {}) }] : []),
  ]);
  if (out.completes.desktop && out.completes.touch && out.completes.desktop.share !== null && out.completes.touch.share !== null) {
    const a = out.completes.desktop; const b = out.completes.touch;
    out.pagesApart = { points: b.share - a.share, se: Math.hypot(a.se, b.se) };
  }
  const times = rows.filter((r) => r.done).map((r) => r.time);
  out.medianTime = median(times);
  out.times = mean(times);
  // Not a clock (B-9): the gaps between tide starts, pooled over all runs.
  out.gaps = gapsVariation(rows);
  const three = rows.filter((r) => r.tides >= 3);
  out.gapsPerRun = rate(three.filter((r) => variation(r.gaps) >= 0.25).length, three.length);
  const lifts = rows.flatMap((r) => r.lifts);
  out.lifts = rate(lifts.filter((l) => l >= 20).length, lifts.length);
  // Quiet exists: Quiet plus Lull, of the time outside holds; pooled, and run by run.
  const calm = rows.reduce((a, r) => a + r.calmSeconds, 0);
  const outside = rows.reduce((a, r) => a + r.outside - r.holdSeconds, 0);
  out.calm = { pooled: outside > 0 ? (calm / outside) * 100 : null, perRun: mean(rows.filter((r) => r.outside > 0).map((r) => (r.calmSeconds / Math.max(1e-9, r.outside - r.holdSeconds)) * 100)) };
  const deaths = rows.filter((r) => r.died);
  out.deathsInLull = rate(deaths.filter((r) => r.deathState === 'lull').length, deaths.length);
  out.deathStates = deaths.reduce((a, r) => { a[r.deathState] = (a[r.deathState] || 0) + 1; return a; }, {});
  out.created = rows.reduce((a, r) => a + r.created, 0);
  out.inView = rows.reduce((a, r) => a + r.inView, 0);
  out.edgeInView = rows.reduce((a, r) => a + r.edgeInView, 0);
  out.errors = rows.reduce((a, r) => a + r.errors, 0);
  // The guns and the bot, over all runs: shots, shots that hit, head shots' share of the kills,
  // where each lost run fell, the seconds in each habit, and the thumbs' breaches.
  const counted = rows.filter((r) => r.shots !== null && r.shots !== undefined);
  out.shots = { fired: counted.reduce((a, r) => a + r.shots, 0), hit: counted.reduce((a, r) => a + r.hits, 0) };
  out.shots.share = rate(out.shots.hit, out.shots.fired);
  out.heads = rate(rows.reduce((a, r) => a + (r.heads || 0), 0), rows.reduce((a, r) => a + r.kills, 0));
  out.deaths = deaths.map((r) => ({ page: r.page, seed: r.seed, ...(r.death || {}) }));
  out.habits = {};
  for (const r of rows) for (const [k, v] of Object.entries(r.habits || {})) out.habits[k] = (out.habits[k] || 0) + v;
  out.breaches = rows.reduce((a, r) => a + (r.breaches || 0), 0);
  // What became of the creatures, by why they were made, over all runs.
  out.fates = {};
  for (const r of rows) {
    for (const why of Object.keys(r.fates || {})) {
      const sum = out.fates[why] || (out.fates[why] = {});
      for (const k of Object.keys(r.fates[why])) sum[k] = (sum[k] || 0) + r.fates[why][k];
    }
  }
  out.healthLeft = mean(rows.filter((r) => r.done).map((r) => r.health));
  out.downs = mean(rows.map((r) => r.downs));
  out.wentDown = rate(rows.filter((r) => r.downs > 0).length, rows.length);
  out.heals = mean(rows.map((r) => r.heals));
  out.tides = tideBands(rows);
  out.variety = variety(rows);
  // The director's two rules beside the states. The first tide is judged against the wait the
  // runs were held to, and counted against the game's own beside it (the same, but in an experiment).
  out.firstTide = firstTides(rows);
  out.firstTideGame = firstTides(rows, LIMITS.firstAfter);
  out.passed = passed(rows);
  out.tidesPerRun = mean(rows.map((r) => r.tides));
  return out;
}

const pad = (v, n) => String(v).padStart(n);
const over = (v, limit) => (v !== null && v > limit ? '!' : ' ');

/** The table as lines of text. */
export function table(rows, bot) {
  const lines = [];
  const set = settingsOf(rows);
  lines.push(`bot ${bot}: ${rows.length} runs${set ? `; ${set} (a seed gives this run with these settings only)` : ''}`);
  lines.push('page    seed  ended            at m  zone       clock s  tides  most  made  seen  edge  calls   tris    field ms  stuck s  errors  down  heals  took g/b/a/n  tries  own count');
  for (const r of rows) {
    lines.push(`${r.page.padEnd(7)} ${pad(r.seed, 4)}  ${r.how.padEnd(15)} ${pad(r.metres.toFixed(0), 5)}  ${String(r.zone).padEnd(10)} ${pad(r.time.toFixed(1), 7)} ${pad(r.tides, 6)} ${pad(r.mostAlive, 5)}${over(r.mostAlive, LIMITS.alive)}${pad(r.created, 5)} ${pad(r.inView, 5)} ${pad(r.edgeInView, 5)} ` +
      `${pad(r.calls, 6)}${over(r.calls, LIMITS.drawCalls)}${pad(r.triangles, 6)}${over(r.triangles, LIMITS.triangles)}  ${pad(r.fieldMs.toFixed(3), 7)}${over(r.fieldMs, LIMITS.fieldMeanMs)} ${pad(r.stuck.toFixed(1), 7)} ${pad(r.errors, 6)} ${pad(r.downs, 5)} ${pad(r.heals, 6)}  ${`${r.took.gun}/${r.took.box}/${r.took.ammo}/${r.took.grenade}`.padEnd(12)} ${pad(r.tries, 5)} ${pad(r.ownRetries === null ? '-' : r.ownRetries, 10)}`);
  }
  const b = bands(rows);
  lines.push('');
  lines.push(`the bands (design 8.4; a death is a failed run), bot ${bot}:`);
  for (const page of Object.keys(b.completes)) lines.push(`  completes without a retry, ${page.padEnd(7)}  ${b.completes[page].text}`);
  const byGun = Object.keys(b.completesByGun).sort();
  if (byGun.length > 0) lines.push(`  the same, by the gun at the start   ${byGun.map((id) => `${id} ${b.completesByGun[id].text}`).join('; ')}`);
  if (b.retries > 0) {
    lines.push(`  completes with up to ${b.retries} retries      ${b.withRetries.text}; tries it took: ${Object.keys(b.tries).sort().map((k) => `${k === 'never' ? 'never arrived' : `${k}`}: ${b.tries[k]}`).join(', ')}`);
    for (const f of b.failedTries) lines.push(`  a try failed: ${f.page} seed ${f.seed}, try ${f.try}`.padEnd(38) + `in ${f.zone} at ${Number(f.metres).toFixed(1)} m${f.state ? `, the director in ${f.state}` : ''}`);
    lines.push('  the rows below are of each run\'s last try; the pacing bands are read from a table made without --retries');
  }
  if (b.pagesApart) lines.push(`  touch against desktop               ${b.pagesApart.points.toFixed(1)} points ± ${b.pagesApart.se.toFixed(1)}`);
  lines.push(`  median clock of completed runs      ${b.medianTime === null ? 'no completed run' : `${b.medianTime.toFixed(1)} s (${(b.medianTime / 60).toFixed(2)} min); mean ${b.times.text} s`}`);
  lines.push(`  not a clock: gaps between tides     ${b.gaps.n} gaps pooled, coefficient of variation ${b.gaps.cv === null ? 'not defined' : `${b.gaps.cv.toFixed(2)}${b.gaps.se === null ? '' : ` ± ${b.gaps.se.toFixed(2)}`}`}${b.gaps.mean === null ? '' : `, mean gap ${b.gaps.mean.toFixed(1)} s`}; runs with 3 or more tides at 0.25 or more: ${b.gapsPerRun.text}`);
  lines.push(`  tides that lift strain by 20        ${b.lifts.text}`);
  lines.push(`  Quiet plus Lull, outside holds      ${b.calm.pooled === null ? 'no time outside' : `${b.calm.pooled.toFixed(1)} % of all seconds; run by run ${b.calm.perRun.text} %`}`);
  lines.push(`  deaths in a Lull                    ${b.deathsInLull.text}; deaths by state ${JSON.stringify(b.deathStates)}`);
  lines.push(`  created in view                     ${b.inView} of ${b.created} by the line to the middle of the body; ${b.edgeInView} with the middle or an edge`);
  lines.push(`  page errors                         ${b.errors}`);
  const ft = b.firstTide; const fg = b.firstTideGame;
  if (ft.tries > 0) {
    const same = !ft.mixed && ft.against.metres === fg.against.metres && ft.against.clock === fg.against.clock;
    const count = (f) => `${f.early} of ${f.n} first tides${f.early > 0 ? ' !' : ''}; by the dwell rule, counted apart: ${f.breaks}`;
    lines.push(`  no tide in the first steps          ${count(ft)}  (warned before the ${ft.mixed ? 'wait each run was held to' : `${ft.against.metres} m and ${ft.against.clock} s the runs were held to`}; ${ft.tries} tries from the start${ft.free ? `, ${ft.free} from a checkpoint beyond it and not held` : ''})`);
    if (!same) lines.push(`  the same against the game's wait    ${count(fg)}  (warned before ${fg.against.metres} m or ${fg.against.clock} s; these runs were not held to it)`);
    for (const x of fg.list) lines.push(`  in the first steps: ${x.page} seed ${x.seed}`.padEnd(38) + `the first tide was warned with ${x.clock.toFixed(1)} s on the clock at ${x.metres.toFixed(1)} m${x.dwell ? ', by the dwell rule' : ''}`);
  }
  lines.push('  not a band, told for the reading of the bands:');
  if (ft.n > 0) {
    const sd = (m, unit) => `${m.mean.toFixed(1)} ${unit}, standard deviation ${m.n > 1 ? `${m.sd.toFixed(1)} ${unit}` : 'not defined'}`;
    lines.push(`  the first tide, where and when      on the clock ${sd(ft.clock, 's')}; along the way ${sd(ft.metre, 'm')} (n ${ft.n})`);
  }
  lines.push(`  tides in a run                      ${b.tidesPerRun.text}`);
  if (b.passed.runs > 0) lines.push(`  Dreads that passed without a tide   ${b.passed.perRun.text} a run; ${b.passed.share.text} of the Dreads that ended in a tide or passed`);
  if (b.passed.runs > 0 && b.passed.where) lines.push(`  where the passed Dreads fell        before the run's first tide ${b.passed.where.before}, between two tides ${b.passed.where.between}, after its last tide ${b.passed.where.after} (only one between two tides lengthens a gap)`);
  lines.push(`  health left on arrival              ${b.healthLeft.text}`);
  lines.push(`  times down in a run                 ${b.downs.text}; runs in which the player went down: ${b.wentDown.text}`);
  lines.push(`  medicine boxes used in a run        ${b.heals.text}`);
  if (b.shots.fired > 0) {
    lines.push(`  shots that hit a zombie             ${b.shots.share.text}`);
    lines.push(`  kills by a head shot                ${b.heads.text}`);
  }
  const all = Object.values(b.habits).reduce((a, v) => a + v, 0);
  if (all > 0) lines.push(`  seconds in each habit               ${Object.entries(b.habits).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v.toFixed(0)} (${((v / all) * 100).toFixed(0)} %)`).join(', ')}`);
  for (const d of b.deaths) lines.push(`  lost: ${d.page} seed ${d.seed}`.padEnd(38) + `went down for the last time in ${d.zone} at ${d.metres} m, the director in ${d.state}`);
  if (bot === 'thumbs') lines.push(`  touches beyond a thumb's limits     ${b.breaches}`);
  const t = b.tides;
  if (t.n > 0) {
    const s = (v, d = 1) => (v === null || v === undefined ? 'no value' : v.toFixed(d));
    lines.push(`  what a tide is like (${t.n} tides; ${t.own} of them not cut off by a hold or a shutter):`);
    lines.push(`  ordered, and created                ${t.size.text} ordered a tide, ${t.made.text} created`);
    lines.push(`  of a tide within 3 m of the player  ${t.near3.text} a tide (${t.near3Share.text} of all created); within 10 m ${t.near10.text}`);
    lines.push(`  tides of which nobody came so near  ${t.unmet.text}${t.unmet.share !== null && t.unmet.share > LIMITS.unmet ? ' !' : ''} (at most ${LIMITS.unmet} %, the phone player); without those cut off ${t.unmetOwn.text}`);
    lines.push(`  lift of strain                      ${t.lift.text}; by 20 or more ${t.lifts.text}; without those cut off ${t.liftsOwn.text}`);
    lines.push(`  warning to the first within 10 m    median ${s(t.first10.median)} s (n ${t.first10.n}); never: ${t.first10.never.text}; to the first within 3 m: median ${s(t.first3.median)} s (n ${t.first3.n})`);
    lines.push(`  warning to the director's end       median ${s(t.seconds.median)} s, longest ${s(t.seconds.max)} s (n ${t.seconds.n}); how they ended: ${Object.keys(t.ends).sort().map((k) => `${k} ${t.ends[k]}`).join(', ')}`);
    lines.push(`  warning to the Lull                 median ${s(t.rest.median)} s, longest ${s(t.rest.max)} s (n ${t.rest.n})`);
    lines.push(`  warning to the last of it gone      median ${s(t.gone.median)} s, longest ${s(t.gone.max)} s (n ${t.gone.n})`);
    lines.push(`  cut off by the clock, or the run ended in it   ${t.unended.text}`);
  }
  const v = b.variety;
  if (v.pairs > 0) {
    lines.push(`  variety (design 8.5) over ${v.runs} runs:`);
    lines.push(`  the gun at the start                ${Object.keys(v.guns).sort().map((k) => `${k} ${v.guns[k]}`).join(', ')}`);
    lines.push(`  Standers drawn in a run             ${v.standing.text}; overlap of two runs' sets ${v.overlap.toFixed(3)} (shared spots over the mean size; ${v.pairs} pairs), ${v.jaccard.toFixed(3)} over the spots of either`);
    lines.push(`  where each tide begins              ${v.starts.map((x) => `tide ${x.tide}: ${x.mean.toFixed(0)} m, standard deviation ${x.sd === null ? 'not defined' : `${x.sd.toFixed(1)} m`} (n ${x.n})`).join('; ')}`);
  }
  for (const why of Object.keys(b.fates)) {
    const f = b.fates[why];
    lines.push(`  made for "${why}"`.padEnd(38) + `${f.made}: ${Object.keys(f).filter((k) => k !== 'made' && k !== 'near').map((k) => `${k} ${f[k]}`).join(', ')}; came within 3 m of the player: ${rate(f.near, f.made).text}`);
  }
  return lines;
}

function runOne(job, options) {
  return new Promise((resolve) => {
    // A run with retries is another run than the one without: it has a file of its own.
    const file = path.join(options.out, `${options.bot}-${job.page}-s${job.seed}${options.retries > 0 ? `-r${options.retries}` : ''}.json`);
    if (options.reuse && fs.existsSync(file)) { resolve({ ...job, file, code: 0, reused: true }); return; }
    const args = [path.join(here, 'campaign-sim.mjs'), '--seed', String(job.seed), '--page', job.page, '--bot', options.bot,
      '--preset', options.preset, '--ratio', String(options.ratio), '--max', String(options.max), '--out', file];
    if (options.root) args.push('--root', options.root);
    if (options.render !== undefined) args.push('--render', String(options.render));
    if (options.set) args.push('--set', options.set);
    if (options.retries > 0) args.push('--retries', String(options.retries));
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d) => { text += d; });
    child.stderr.on('data', (d) => { text += d; });
    child.on('close', (code) => {
      fs.writeFileSync(file.replace(/\.json$/, '.txt'), text);
      resolve({ ...job, file, code, text });
    });
  });
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
  const options = {
    seeds: seedList(arg('seeds', '1-6')), pages: arg('pages', 'desktop,touch').split(','), bot: arg('bot', 'shooter'),
    jobs: Math.max(1, Number(arg('jobs', 2))), preset: arg('preset', 'low'), ratio: Number(arg('ratio', 1.5)), max: Number(arg('max', 900)),
    out: arg('out', fs.mkdtempSync(path.join(os.tmpdir(), 'campaign-band-'))), root: arg('root', undefined), reuse: process.argv.includes('--reuse'),
    set: arg('set', ''), render: arg('render', undefined), retries: Math.max(0, Math.floor(Number(arg('retries', 0)) || 0)),
  };
  if (options.bot === 'thumbs' && options.pages.some((page) => page !== 'touch')) {
    console.error(`${THUMBS_NEED_TOUCH} Ask for --pages touch.`);
    process.exit(2);
  }
  fs.mkdirSync(options.out, { recursive: true });
  const queue = [];
  for (const page of options.pages) for (const seed of options.seeds) queue.push({ page, seed });
  const done = [];
  const t0 = Date.now();
  const worker = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const r = await runOne(job, options);
      done.push(r);
      console.error(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s] ${r.page} seed ${r.seed}: ${r.reused ? 'taken from the folder' : `exit ${r.code}`}`);
    }
  };
  await Promise.all(Array.from({ length: options.jobs }, worker));
  const rows = [];
  const lost = [];
  for (const page of options.pages) {
    for (const seed of options.seeds) {
      const r = done.find((d) => d.page === page && d.seed === seed);
      if (!r || !fs.existsSync(r.file)) { lost.push(`${page} seed ${seed}: no result (${r ? (r.text || '').trim().split('\n').pop() : 'not run'})`); continue; }
      rows.push(rowOf(JSON.parse(fs.readFileSync(r.file, 'utf8'))));
    }
  }
  const lines = table(rows, options.bot);
  if (options.set) lines.unshift(`AN EXPERIMENT, not the game as it is: ${options.set}`);
  if (options.retries > 0) lines.unshift(`A player who retries: up to ${options.retries} starts from the stored checkpoint after a failure`);
  for (const l of lost) lines.push(`LOST: ${l}`);
  for (const line of lines) console.log(line);
  console.log(`runs and their JSON: ${options.out}`);
  const json = arg('json', '');
  if (json) fs.writeFileSync(json, JSON.stringify({ options, rows, bands: bands(rows), lost }, null, 1));
  const b = bands(rows);
  process.exit(lost.length === 0 && b.inView === 0 && b.errors === 0 && b.breaches === 0 && b.firstTide.early === 0 ? 0 : 1);
}
