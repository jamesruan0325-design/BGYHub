#!/usr/bin/env node
// A band of campaign runs: tools/campaign-sim.mjs once for every page and seed asked for, two at a
// time, and one table out of them. The rows of the pacing bands (design 8.4, with the owner's
// decision B-9) are worked out as far as today's game lets them be measured; every rate comes
// with its standard error, so that nobody reads six runs as a law.
//
//   node tools/campaign-band.mjs --seeds 1-6 [--pages desktop,touch] [--bot shooter|idle|thumbs|newcomer]
//        [--jobs 2] [--out DIR] [--preset low] [--ratio 1.5] [--max 900] [--render 6] [--json FILE] [--reuse]
//        [--set campaign.director.tide.runners=0.5,...] [--retries 3] [--cpu 1] [--pixels] [--chapter c1]
//
//   --chapter which chapter is played (c1). The runs of another than the first keep their files beside the
//             first's, with the chapter in the name (thumbs-touch-c2-s1.json), and are read against that
//             chapter's own limits where it has some (CHAPTER_LIMITS below); a table is of one chapter
//   --seeds   1-6, or 1,2,5; one run for each on every page
//   --cpu, --pixels  handed on to every run (tools/campaign-sim.mjs)
//   --bot     thumbs plays through the touch controls: with it, --pages must be touch alone.
//             newcomer is the mouse player (shooter) with a second's reaction and 0.08 rad of
//             aiming error (NEWCOMER below), the instrument the road of four is sized for (owner's
//             decision I-15): with it, --pages must be desktop alone, and rows 12, 17 and 18 are judged
//   --jobs    runs at a time (2: the machine has four cores and is shared)
//   --out     where each run's JSON and text are kept (default: a folder under the system's
//             temporary directory); --reuse takes a run's JSON from there when it is already there
//   --json    the table as data
//   --render  handed on to every run: draw every Nth frame; 0 draws nothing (several times faster,
//             and the draw calls and triangles are then not counted)
//   --set     an experiment, handed on to every run: numbers of CONFIG changed for these runs only, or of the
//             chapter's own level (level.director.tide.squad.pulse=6: tools/campaign-sim.mjs).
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
// Beside a squad it also tells how long the player waited for a companion at each door, how long
// the three were in the line of fire in the gate's hold and outside it, and how many tries after
// the first began with everybody on their feet (atDoors below; told, not judged).
//
// Where the journey's own three walk (a squad, with campaign.specials.on at 1) four rows tell of them:
// 22 the Mole, 24 the Gong-Beater, 26 the Lamp-Snuffer, 27 how many of the three a run meets
// (tools/lib/specials-count.mjs). They have no row in runs without them.
//
// Where the chapter goes on to the bus (campaign.yard at 1) four rows tell of its end: 30 who leaves
// with the bus, 31 the infected of the yard, 34 how soon a lost try is at the bus again, 35 the clock
// there (tools/lib/bus-count.mjs). Its other rows are measured by tools/bus-hold.mjs.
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
import { fateCounts, huntedShares, THUMBS_NEED_TOUCH } from './campaign-sim.mjs';
import { specialsAmong, specialsLines } from './lib/specials-count.mjs';
import { busAmong, busLines } from './lib/bus-count.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// The limits a run is read against (CONFIG.campaign and design 8.3; the harness reports, this
// table marks what is over).
// firstAfter: the game's own wait of the first tide (CONFIG.campaign.director.tide.firstAfter; a
// test holds the two together). unmet: per cent of tides of which nobody came within 3 m.
// hunted: the band every survivor's share of the zombie-seconds of hunting lies in, in per cent
// (hunted evenly, with four walking).
// company: per cent of the frames of Quiet with the player walking forward in which a
// companion's lamp is in the picture and not hidden (company is visible; at least so many).
// pose: seconds; no companion's figure keeps a pose for less before it changes it (a figure that
// did would be seen to twitch: the game keeps a pose CONFIG.campaign.squad.figure.hold seconds).
// rescue: seconds from the player's going down, with a companion on their feet, to the start of
// a lift: the median and the 90th percentile over all such times of the runs (at most so many);
// with fewer than minDowns such times the row is not judged, and says so (row 11).
// friendsKills, humanDown, mateDown are the newcomer's (I-15) and told for any other bot.
// friendsKills: the companions' share of the kills, in per cent (row 12). humanDown: per cent of
// the runs in which the player goes down at least once (row 17: the rescue is part of the game).
// mateDown: per cent of the runs in which a companion goes down at least once (row 18: at least
// so many, aimed at). stood: per cent of the player's falls with a companion on their feet that end
// standing (row 19: at least so many).
// drawCalls, triangles: a drawn frame of a run of one; a run that tells how many companions each
// frame drew is held frame by frame against its own limit (BUDGET of tools/campaign-sim.mjs:
// 54 and 87 000 in a run of four, whoever is in the picture).
export const LIMITS = { drawCalls: 48, triangles: 78000, fieldMeanMs: 0.40, alive: 24, firstAfter: { metres: 45, clock: 40 }, unmet: 20, hunted: [15, 40], company: 60, pose: 0.3, friendsKills: [35, 60], rescue: { median: 6, p90: 12, minDowns: 15 }, humanDown: [30, 60], mateDown: 20, stood: 80, voices: { all: 24, free: 8 } };

/**
 * What another chapter than the first is read against where that is not LIMITS (limitsOf below lays it over them).
 * c2 (design of the chapter, section 13): nobody comes there by the director's clock. What looks like a tide in its
 * run files is ordered by the chapter itself, so no first tide is waited for (the level's own tide.firstAfter)
 * and a tide of which nobody comes near the player is told, not judged (unmet null).
 *   first    per cent of the runs that arrive at the first try, at least, by the bot (row 36); a run of one has
 *            its own (alone; row 40), and so has a bot that retries (retries: the runs that arrive within them)
 *   clock    seconds: the band the median clock of the phone player's finished first tries lies in (row 37)
 */
export const CHAPTER_LIMITS = {
  c2: {
    firstAfter: { metres: 0, clock: 0 }, unmet: null,
    first: { thumbs: 85, shooter: 85, newcomer: 65 }, retries: { newcomer: 95 }, alone: { first: { thumbs: 85 }, retries: { newcomer: 95 } },
    clock: [300, 440],
  },
};

/** The limits a chapter's runs are read against. */
export const limitsOf = (chapter) => ({ ...LIMITS, ...CHAPTER_LIMITS[chapter] });

/** The chapter a list of runs is of. A table of two chapters would say nothing of either. */
export function chapterOf(rows) {
  const ids = [...new Set(rows.map((r) => r.chapter || 'c1'))];
  if (ids.length > 1) throw new Error(`runs of more than one chapter in one table: ${ids.join(', ')}`);
  return ids[0] || 'c1';
}

/** The name of a run's file. The first chapter's runs have the names they always had; one with retries is another run than one without. */
export function runFile({ bot, page, seed, chapter = 'c1', retries = 0 }) {
  return `${bot}-${page}-${chapter === 'c1' ? '' : `${chapter}-`}s${seed}${retries > 0 ? `-r${retries}` : ''}.json`;
}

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

/**
 * The newcomer (owner's decision I-15): the mouse player who notices a thing after a second and aims
 * with a spread of 0.08 rad. Two switches of the test bots, not numbers of the game.
 */
export const NEWCOMER = 'campaign.bot.reaction=1,campaign.bot.aimError=0.08';

/** Whether a run file is a newcomer's: the mouse player with both of those numbers set as NEWCOMER has them. */
export function isNewcomer(res) {
  const set = new Map(res.set || []);
  return res.bot === 'shooter' && NEWCOMER.split(',').every((kv) => { const [k, v] = kv.split('='); return set.get(k) === Number(v); });
}

/**
 * How many of those who watch the player disturbed, over the runs that arrived and know it: the record of a run that
 * disturbed nobody is for a careful person to have, and comes to nobody by itself. null where no run knows.
 */
export function disturbedOf(rows) {
  const knows = rows.filter((r) => r.done && Number.isInteger(r.disturbed));
  if (!knows.length) return null;
  const counts = knows.map((r) => r.disturbed);
  return { n: knows.length, median: median(counts), least: Math.min(...counts), most: Math.max(...counts), none: rate(counts.filter((c) => c === 0).length, counts.length), each: knows.map((r) => [r.page, r.seed, r.disturbed]) };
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
    page: res.page, seed: res.seed, bot: isNewcomer(res) ? 'newcomer' : res.bot, chapter: res.chapter || 'c1',
    how, done: e.state === 'done', died: e.state === 'failed',
    // The run's time is the chapter's clock (B-18), not the seconds since the run was entered.
    metres: e.metres, zone: e.zone, time: e.clock,
    tides: d.tides.length, gaps, lifts: d.tides.map((t) => t.strainPeak - t.strainBefore),
    mostAlive: road.mostAlive || 0,
    created: res.created.length, inView: res.inView, edgeInView: res.edgeInView,
    // Beside a squad: zombie-seconds each survivor was hunted, by id (null in a run of one).
    hunted: res.hunted && Object.keys(res.hunted).length > 1 ? res.hunted : null,
    // Harm, lifts and medicine among the survivors, over all tries (null in a run of one).
    care: res.care || null,
    // The journey's own three, over all tries (null in a run that has none, and in an older run file).
    specials: res.specials || null,
    // The end at the Route 13 bus, over all tries (null in a chapter that ends in the waiting hall).
    bus: res.bus || null,
    // At the doors and in the gate's hold, over all tries (null in a run of one, and in a run file from before the tool counted them).
    doors: res.doors || null,
    // The companions that walked: what the game and the tool counted of each (without the tracks).
    mates: (res.squad || []).filter((m) => m.seconds).map(({ track, ...counts }) => counts),
    calls: res.worst && res.worst.calls ? res.worst.calls.calls : null,
    triangles: res.worst && res.worst.triangles ? res.worst.triangles.triangles : null,
    // A drawn run that says how many companions each frame drew: frames over the limit for that
    // many, the least a frame had to spare, and the dearest frame for each number drawn.
    budget: res.budget ? {
      over: res.budget.over, spare: { calls: res.budget.nearest.calls, triangles: res.budget.nearest.triangles },
      by: Object.fromEntries(Object.keys(res.budget.by).map((n) => [n, { frames: res.budget.by[n].frames, calls: res.budget.by[n].calls.calls, triangles: res.budget.by[n].triangles.triangles, limit: res.budget.by[n].limit }])),
    } : null,
    frameCost: res.frameCost || null, cpu: res.cpu || 1, buildMs: res.start ? res.start.build : null, lookMs: res.start && res.start.look ? res.start.look.ms : null,
    // Company is visible, and companions put back into the player's picture (null in a run of one).
    company: res.company || null, placings: res.placings || [],
    // The kills by their source, and those a companion made of an infected asleep (null in a run file from before they fought).
    killsBy: res.killsBy || null, squadAsleep: res.squadAsleep || 0,
    // Before a sheet: how many of those who watch the player has disturbed on the way that led to the end, and what of it (null:
    // a chapter without a film, or a page from before they were counted).
    disturbed: known(e.film ? e.film.disturbed : null), wokeBy: known(e.film ? e.film.woke : null),
    fieldMs: res.fields.meanMs, fieldWorstMs: res.fields.maxMs,
    // A frame's cost on the real clock: all the followings of the fields over the steps of the
    // run, and the squad's own step (null in a run file from before the tool timed them).
    fieldFrameMs: res.squadStep && res.squadStep.steps > 0 && Number.isFinite(res.fields.ms) ? res.fields.ms / res.squadStep.steps : null,
    squadMs: res.squadStep && res.squadStep.steps > 0 ? res.squadStep.meanMs : null, squadWorstMs: res.squadStep ? res.squadStep.maxMs : null,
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
      // How the next try began: at which checkpoint, and the four as they stood there (null: a run of one, or an older run file).
      start: a.again && a.again.squad ? { at: a.again.reached, you: a.again.you, squad: a.again.squad } : null,
    })),
    // The director's two rules in the run's last try: Dreads that passed, the first tide's
    // warning {clock, metres}, whether the dwell rule broke its wait, whether the try was held to
    // the wait at all (null: a page from before the rules); and the rules' numbers as the page ran them.
    passes: known(d.passes), firstTide: d.firstTide || null, breaks: known(d.breaks), held: known(d.held),
    passWhere: passPlaces(res),
    rules: (res.start && res.start.rules) || null,
    // The numbers of the game that tuning moves, as the run's page ran them (null: a run file from before the harness wrote them).
    tuning: (res.start && res.start.tuning) || null,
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

/** One run's tuning numbers as words (rowOf().tuning). */
function tuningWords(t) {
  const n = (v) => (v === null || v === undefined ? 'none' : String(v));
  return `squad.size ${n(t.size)}, squad.damageMul ${n(t.damageMul)}, tide.squad ${t.tide ? `${n(t.tide.base)} + ${n(t.tide.perProgress)}p, pulse ${n(t.tide.pulse)}, runners ${n(t.tide.runners)}, mercy ${n(t.tide.mercy)}` : 'none'}, ` +
    `gate.squad ${t.gate ? `awake ${t.gate.awake.join(' to ')}, refill ${n(t.gate.refill)}, notice ${n(t.gate.notice)}, runners ${n(t.gate.runners)}` : 'none'}, teammateDamageMul ${n(t.teammateDamageMul)}, lift.blowBack ${n(t.blowBack)}, lift.guard ${n(t.guard)}, ` +
    `fight.onMate ${n(t.onMate)}, bot.sleeperPatience ${n(t.sleeperPatience)}`;
}

/**
 * The numbers of the game that tuning moves, as the pages of a list of runs ran them, for the
 * table's head: two tables are read side by side only when these lines are the same. Read from
 * the run files (start.tuning of tools/campaign-sim.mjs), not from the code that prints the table.
 * @returns {{text: string, sets: {words: string, runs: number}[], untold: number}}
 *   sets: each different set of numbers with the runs that had it; untold: runs whose file does
 *   not say (made before the harness wrote them)
 */
export function tuningOf(rows) {
  const sets = [];
  let untold = 0;
  for (const r of rows) {
    if (!r.tuning) { untold += 1; continue; }
    const words = tuningWords(r.tuning);
    const had = sets.find((x) => x.words === words);
    if (had) had.runs += 1; else sets.push({ words, runs: 1 });
  }
  let text;
  if (sets.length === 0) text = 'not told by these run files (made before the harness wrote them)';
  else if (sets.length === 1 && untold === 0) text = sets[0].words;
  else text = `MIXED, these runs are not one table: ${sets.map((x) => `[${x.runs} runs: ${x.words}]`).join(' ')}${untold ? ` [${untold} runs: not told]` : ''}`;
  return { text, sets, untold };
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
 *             numbers (start.rules of its JSON), else the chapter's (limitsOf(...).firstAfter); `mixed`
 *             says the runs did not all have the same
 */
export function firstTides(rows, against = null) {
  const out = { tries: 0, n: 0, early: 0, breaks: 0, free: 0, unknown: 0, clocks: [], metres: [], against: null, mixed: false, list: [] };
  for (const r of rows) {
    const F = against || (r.rules && r.rules.firstAfter) || limitsOf(r.chapter).firstAfter;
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
/**
 * Hunted evenly (with four walking): each survivor's share of the zombie-seconds of hunting.
 * Over the runs that had a squad and in which somebody was hunted:
 *   runs      how many those are;  seconds: their zombie-seconds in all
 *   pooled    {id: per cent of all those zombie-seconds}
 *   perRun    {id: mean and standard error of the run's own share}
 *   inside    the rate of runs in which every survivor's share lies within LIMITS.hunted
 *   even      true when every pooled share lies within it; null without such a run
 */
export function huntedEvenly(rows) {
  const [low, high] = LIMITS.hunted;
  const mine = rows.filter((r) => r.hunted && huntedShares(r.hunted));
  const out = { runs: mine.length, seconds: 0, pooled: null, perRun: null, inside: rate(0, 0), even: null };
  if (!mine.length) return out;
  const ids = Object.keys(mine[0].hunted);
  const sum = Object.fromEntries(ids.map((id) => [id, 0]));
  const shares = Object.fromEntries(ids.map((id) => [id, []]));
  let inside = 0;
  for (const r of mine) {
    const s = huntedShares(r.hunted);
    let ok = true;
    for (const id of ids) {
      sum[id] += r.hunted[id] || 0;
      shares[id].push(s[id] || 0);
      if (!(s[id] >= low && s[id] <= high)) ok = false;
    }
    if (ok) inside += 1;
  }
  out.seconds = ids.reduce((a, id) => a + sum[id], 0);
  out.pooled = huntedShares(sum);
  out.perRun = Object.fromEntries(ids.map((id) => [id, mean(shares[id])]));
  out.inside = rate(inside, mine.length);
  out.even = ids.every((id) => out.pooled[id] >= low && out.pooled[id] <= high);
  return out;
}

/**
 * The companions' walk (with four walking), over the runs in which companions walked:
 *   runs        how many those are
 *   shortened   frames in which a companion shortened the player's step, in all (band 9: 0)
 *   placed      times a companion was put back, in all; why {far, lost}; perRun: mean and
 *               standard error a run; inView: placings the tool saw from another survivor's eye (0)
 *   walled      seconds a companion's middle was in a solid or beyond a shut door, in all (0);
 *               solid: the tool's own seconds in a solid
 *   lane        seconds a run in the player's line of fire, summed over the companions: mean and
 *               standard error (the game's count); laneTool: the same by the tool's own test
 *   close       seconds a run nearer than squad.keep to the player, summed over the companions;
 *               crowd: to another companion; nearest: the least metres to the player in any run
 *   farthest    the most metres of path a companion was from the player in any run
 *   seconds     {slot, sprint, placed}: per cent of the companions' seconds in each `doing`
 *   off         mean metres a companion was from its goal
 *   poses       changes of pose a second, each figure: mean and standard error over the
 *               companions of every run that tells it (a figure's changes over its seconds);
 *               briefest: the fewest seconds any figure kept a pose, null when no run tells it
 *               (LIMITS.pose: no pose is kept for less)
 *   byId        {id: {shortened, placed, lane, close, farthest}}: the same for each companion
 */
export function squadWalk(rows) {
  const mine = rows.filter((r) => r.mates && r.mates.length);
  const out = {
    runs: mine.length, shortened: 0, placed: 0, why: { far: 0, lost: 0 }, perRun: mean([]), inView: 0, walled: 0, solid: 0,
    lane: mean([]), laneTool: mean([]), close: mean([]), crowd: mean([]), nearest: null, farthest: 0,
    seconds: { slot: 0, sprint: 0, placed: 0, fight: 0 }, off: mean([]), poses: mean([]), briefest: null, byId: {},
  };
  if (!mine.length) return out;
  const sum = (list, f) => list.reduce((a, m) => a + (f(m) || 0), 0);
  const all = { slot: 0, sprint: 0, placed: 0, fight: 0 };
  for (const r of mine) {
    for (const m of r.mates) {
      const tool = m.tool || {};
      out.shortened += m.shortened || 0;
      out.placed += m.placed || 0;
      out.why.far += (m.why && m.why.far) || 0;
      out.why.lost += (m.why && m.why.lost) || 0;
      out.inView += tool.placedInView || 0;
      out.walled += m.walled || 0;
      out.solid += tool.solid || 0;
      if (m.nearest !== null && m.nearest !== undefined && (out.nearest === null || m.nearest < out.nearest)) out.nearest = m.nearest;
      if (m.farthest > out.farthest) out.farthest = m.farthest;
      for (const k of Object.keys(all)) all[k] += m.seconds[k] || 0;
      const one = out.byId[m.id] || (out.byId[m.id] = { shortened: 0, placed: 0, lane: 0, close: 0, farthest: 0 });
      one.shortened += m.shortened || 0;
      one.placed += m.placed || 0;
      one.lane += m.lane || 0;
      one.close += m.close || 0;
      if (m.farthest > one.farthest) one.farthest = m.farthest;
    }
  }
  const total = all.slot + all.sprint + all.placed + all.fight;
  for (const k of Object.keys(all)) out.seconds[k] = total > 0 ? (all[k] / total) * 100 : 0;
  out.perRun = mean(mine.map((r) => sum(r.mates, (m) => m.placed)));
  out.lane = mean(mine.map((r) => sum(r.mates, (m) => m.lane)));
  out.laneTool = mean(mine.map((r) => sum(r.mates, (m) => m.tool && m.tool.lane)));
  out.close = mean(mine.map((r) => sum(r.mates, (m) => m.close)));
  out.crowd = mean(mine.map((r) => sum(r.mates, (m) => m.crowd)));
  out.off = mean(mine.flatMap((r) => r.mates.map((m) => m.off || 0)));
  const told = mine.flatMap((r) => r.mates).filter((m) => Number.isFinite(m.poses));
  out.poses = mean(told.map((m) => { const t = m.seconds.slot + m.seconds.sprint + m.seconds.placed + (m.seconds.fight || 0); return t > 0 ? m.poses / t : 0; }));
  for (const m of told) if (Number.isFinite(m.briefest) && (out.briefest === null || m.briefest < out.briefest)) out.briefest = m.briefest;
  return out;
}

/**
 * The companions' guns over the runs in which they had them (brief section 6, rows 10 and 12):
 *   runs, rounds, hits, kills, damage   summed over the companions and the runs
 *   cone        rounds whose target, or the body they struck, was the player's own, by the
 *               game's count; coneTool: by the tool's own geometry at every round (row 10: both
 *               must be 0); ownTool of hitsTool: the tool's hits by the body struck alone (run
 *               files written before the tool counted so have neither: read as 0 of 0)
 *   held        rounds held back for a survivor in the line; spared: held back because the first
 *               infected on the line slept or was the player's own; past: rounds the tool found
 *               fired past a survivor (must be 0); asleep: rounds at one asleep, and kills by a
 *               companion of one asleep (must be 0)
 *   mate, mateTool  rounds at, or striking, an infected inside the player's aim that was at a
 *               companion (squad.fight.onMate: nobody's own, allowed), by the game's count and by
 *               the tool's; none of them is in cone, coneTool or ownTool
 *   share       the companions' kills as per cent of all kills: pooled, and run by run (mean
 *               and standard error); judged: every run is a newcomer's; ok: the pooled share
 *               lies within LIMITS.friendsKills (null where it is not judged)
 *   killsBy     the kills by their source, summed
 *   seconds     seconds a run the three fought, summed over them: mean and standard error
 *   byId        for each companion {rounds, hits, kills, damage, seconds}
 */
export function squadFight(rows) {
  const mine = rows.filter((r) => r.mates && r.mates.some((m) => m.guns));
  const out = {
    runs: mine.length, rounds: 0, hits: 0, kills: 0, damage: 0, cone: 0, coneTool: 0, ownTool: 0, hitsTool: 0, mate: 0, mateTool: 0, held: 0, spared: 0, past: 0, asleep: 0,
    share: { pooled: null, perRun: mean([]), judged: false, ok: null }, killsBy: {}, seconds: mean([]), byId: {},
  };
  if (!mine.length) return out;
  let all = 0;
  let friends = 0;
  const shares = [];
  for (const r of mine) {
    for (const m of r.mates) {
      const g = m.guns;
      if (!g) continue;
      const tool = m.tool || {};
      out.rounds += g.shots; out.hits += g.hits; out.kills += g.kills; out.damage += g.damage;
      out.cone += g.cone; out.coneTool += tool.cone || 0; out.held += g.held; out.past += tool.past || 0; out.asleep += tool.asleep || 0;
      out.ownTool += tool.own || 0; out.hitsTool += tool.hits || 0; out.spared += g.spared || 0;
      out.mate += g.mate || 0; out.mateTool += tool.mate || 0;
      const one = out.byId[m.id] || (out.byId[m.id] = { rounds: 0, hits: 0, kills: 0, damage: 0, seconds: 0 });
      one.rounds += g.shots; one.hits += g.hits; one.kills += g.kills; one.damage += g.damage; one.seconds += m.seconds.fight || 0;
    }
    out.asleep += r.squadAsleep || 0;
    for (const [by, n] of Object.entries(r.killsBy || {})) out.killsBy[by] = (out.killsBy[by] || 0) + n;
    const mineKills = (r.killsBy && r.killsBy.squad) || 0;
    all += r.kills || 0;
    friends += mineKills;
    if (r.kills > 0) shares.push((mineKills / r.kills) * 100);
  }
  out.share.pooled = all > 0 ? (friends / all) * 100 : null;
  out.share.perRun = mean(shares);
  out.share.judged = out.share.pooled !== null && mine.every((r) => r.bot === 'newcomer');
  out.share.ok = out.share.judged ? out.share.pooled >= LIMITS.friendsKills[0] && out.share.pooled <= LIMITS.friendsKills[1] : null;
  out.seconds = mean(mine.map((r) => r.mates.reduce((a, m) => a + ((m.seconds && m.seconds.fight) || 0), 0)));
  return out;
}

/**
 * "Company is visible" (brief section 6, row 14) over the runs that looked for it: of the frames
 * of Quiet in which the player walked forward, those with a companion's lamp in the picture and
 * not hidden.
 *   runs, frames     the runs with at least one such frame, and their frames together
 *   seen, ray        per cent of those frames, pooled, by the spawn picks' test and by a free
 *                    line from the camera; perRun: the same run by run, mean and standard error
 *   byId             {id: per cent of the frames with that companion's lamp so (the spawn picks' test)}
 *   lamps            {chest, back}: which lamp the first one found in a frame was
 *   picture          null, or what the drawn frames of runs made with --pixels showed: {frames,
 *                    lit, ray (per cent), rayLit, rayDark, hidLit (lamps)}
 *   placed, inSight  companions put back in these runs, and those of them in the player's
 *                    picture in the first frame they were drawn at the new place (must be 0)
 *   ok               the pooled share by the spawn picks' test is at least LIMITS.company
 */
export function companyVisible(rows) {
  const mine = rows.filter((r) => r.company && r.company.frames > 0);
  const out = { runs: mine.length, frames: 0, seen: null, ray: null, perRun: { seen: mean([]), ray: mean([]) }, byId: {}, lamps: { chest: 0, back: 0 }, picture: null, placed: 0, inSight: 0, ok: true };
  for (const r of rows) for (const p of r.placings || []) { out.placed += 1; if (p[4]) out.inSight += 1; }
  if (!mine.length) return out;
  let seen = 0; let ray = 0;
  const pic = { frames: 0, lit: 0, ray: 0, rayLit: 0, rayDark: 0, hidLit: 0 };
  for (const r of mine) {
    const c = r.company;
    out.frames += c.frames; seen += c.seen; ray += c.ray;
    for (const id of Object.keys(c.by)) out.byId[id] = (out.byId[id] || 0) + c.by[id].seen;
    out.lamps.chest += c.lamps.chest; out.lamps.back += c.lamps.back;
    if (c.picture) for (const k of Object.keys(pic)) pic[k] += c.picture[k] || 0;
  }
  out.seen = (seen / out.frames) * 100;
  out.ray = (ray / out.frames) * 100;
  for (const id of Object.keys(out.byId)) out.byId[id] = (out.byId[id] / out.frames) * 100;
  out.perRun.seen = mean(mine.map((r) => (r.company.seen / r.company.frames) * 100));
  out.perRun.ray = mean(mine.map((r) => (r.company.ray / r.company.frames) * 100));
  if (pic.frames > 0) out.picture = { ...pic, lit: (pic.lit / pic.frames) * 100, ray: (pic.ray / pic.frames) * 100, lamps: { rayLit: pic.rayLit, rayDark: pic.rayDark, hidLit: pic.hidLit } };
  out.ok = out.seen >= LIMITS.company;
  return out;
}

/**
 * The drawn frames of the runs that say how many companions each frame drew, against the limit
 * of the run: {runs, frames, over {calls, triangles} (frames over their limit), by {n: {frames,
 * calls, triangles, limit}} (the dearest frame of any run for each number drawn), spare {calls,
 * triangles} (the least any frame had to spare, with how many were drawn and alive)}.
 */
export function drawBudget(rows) {
  const mine = rows.filter((r) => r.budget);
  const out = { runs: mine.length, frames: 0, over: { calls: 0, triangles: 0 }, by: {}, spare: { calls: null, triangles: null } };
  for (const r of mine) {
    out.over.calls += r.budget.over.calls; out.over.triangles += r.budget.over.triangles;
    for (const n of Object.keys(r.budget.by)) {
      const b = r.budget.by[n];
      const row = out.by[n] || (out.by[n] = { frames: 0, calls: 0, triangles: 0, limit: b.limit });
      row.frames += b.frames; out.frames += b.frames;
      if (b.calls > row.calls) row.calls = b.calls;
      if (b.triangles > row.triangles) row.triangles = b.triangles;
    }
    for (const k of ['calls', 'triangles']) {
      const s = r.budget.spare[k];
      if (s && (!out.spare[k] || s.spare < out.spare[k].spare)) out.spare[k] = { ...s, page: r.page, seed: r.seed };
    }
  }
  return out;
}

/**
 * Harm, lifts and medicine among the survivors, over the runs that had a squad (all tries of
 * each run):
 *   mates     for each companion the sums of what its facts said: downs, deaths, back, lifts
 *             given and taken, boxes given, used, picked up and got, seconds on the ground
 *   human     times down, with a companion on their feet, lifted by whom, died waiting; lifts
 *             of the player begun and broken
 *   standing  the seconds from the player's going down (with a companion on their feet) to
 *             standing by a lift: n, median, p90, worst; null where no run recorded one (a run
 *             file made before the harness kept them has none). It has no target of its own: it
 *             is told beside row 11, whose seconds end where a lift starts
 *   rescue    the seconds from the player's going down (with a companion on their feet) to the
 *             start of a lift: n, median, p90; judged: n is at least LIMITS.rescue.minDowns; ok:
 *             median <= LIMITS.rescue.median and p90 <= LIMITS.rescue.p90, or null where the row
 *             is not judged (the band's row 11); null with no such wait
 *   humanDown the runs in which the player went down at least once, as a rate (row 17; whether it
 *             is judged depends on the bot: bands())
 *   mateDown  the runs in which a companion went down at least once, as a rate (row 18)
 *   stoodUp   of the player's falls with a companion on their feet, those that ended standing by
 *             a lift, as a rate, with ok: at least LIMITS.stood per cent, null with no such fall
 *             (row 19); the seconds are `standing`
 *   deaths    row 20: {runs: the runs with a companion's death as a rate, dead, back: companions
 *             who died, and who stood again at a checkpoint}
 *   lost      why each failed try was lost: {bar, giveup, allDown, ...}
 *   brought   times a door had a companion put beside the player
 */
export function careAmong(rows) {
  const mine = rows.filter((r) => r.care);
  const out = { runs: mine.length, mates: {}, human: { downs: 0, downsWith: 0, lifted: {}, unlifted: 0, lifts: 0, gave: 0, boxesGot: 0, begun: 0, broken: 0, eased: 0 }, rescue: null, standing: null, lost: {}, brought: 0, humanDown: rate(0, 0), mateDown: rate(0, 0), stoodUp: { ...rate(0, 0), ok: null }, deaths: { runs: rate(0, 0), dead: 0, back: 0 } };
  const waits = [];
  const stood = [];
  let kept = true;                // every run's file kept the seconds to standing
  let fellRuns = 0;
  let mateRuns = 0;
  let deathRuns = 0;
  for (const r of mine) {
    const c = r.care;
    for (const id of Object.keys(c.mates)) {
      const to = out.mates[id] || (out.mates[id] = {});
      for (const k of Object.keys(c.mates[id])) to[k] = (to[k] || 0) + c.mates[id][k];
    }
    const h = c.human;
    for (const k of ['downs', 'downsWith', 'unlifted', 'lifts', 'gave', 'boxesGot', 'begun', 'broken', 'eased']) out.human[k] += h[k] || 0;
    if (!h.stood) kept = false;
    if (h.downs > 0) fellRuns += 1;
    const ones = Object.values(c.mates);
    if (ones.some((m) => m.downs > 0)) mateRuns += 1;
    if (ones.some((m) => m.deaths > 0)) deathRuns += 1;
    for (const m of ones) { out.deaths.dead += m.deaths || 0; out.deaths.back += m.back || 0; }
    for (const by of Object.keys(h.lifted)) out.human.lifted[by] = (out.human.lifted[by] || 0) + h.lifted[by];
    for (const w of h.waits) waits.push(w);
    for (const w of h.stood || []) stood.push(w);
    for (const why of c.lost) out.lost[why] = (out.lost[why] || 0) + 1;
    out.brought += c.brought || 0;
  }
  if (waits.length > 0) {
    const sorted = waits.slice().sort((a, b) => a - b);
    const p90 = sorted[Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1)];
    const mid = median(sorted);
    const judged = sorted.length >= LIMITS.rescue.minDowns;
    out.rescue = { n: sorted.length, median: mid, p90, worst: sorted[sorted.length - 1], judged, ok: judged ? mid <= LIMITS.rescue.median && p90 <= LIMITS.rescue.p90 : null };
  }
  out.humanDown = rate(fellRuns, mine.length);
  out.mateDown = rate(mateRuns, mine.length);
  out.deaths.runs = rate(deathRuns, mine.length);
  // Row 19. A run file from before the harness kept the seconds to standing is read by its lifts of the player.
  const ended = kept ? stood.length : Object.values(out.human.lifted).reduce((a, n) => a + n, 0);
  const up = rate(Math.min(ended, out.human.downsWith), out.human.downsWith);
  out.stoodUp = { ...up, ok: up.share === null ? null : up.share >= LIMITS.stood };
  if (stood.length > 0) {
    const sorted = stood.slice().sort((a, b) => a - b);
    out.standing = { n: sorted.length, median: median(sorted), p90: sorted[Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1)], worst: sorted[sorted.length - 1] };
  }
  return out;
}

/**
 * At the doors and in the gate's hold beside a squad, over the runs that tell (all tries of each):
 *   waits   {door: {n, refused, behind, longest}} for each shutter with a chain and for the gate:
 *           per run the seconds it refused the player for a companion's sake, and the seconds a
 *           companion on their feet was still behind, each {median, max}; longest: the longest
 *           stretch of the latter in any run. n: the runs that came to the door
 *   brought companions put beside the player at a door
 *   hold, road {seconds, perMinute}: the seconds of the gate's hold and of the way outside it, and
 *           the seconds in a minute of them the three were in the player's line of fire
 *   stands  {id: {seconds, opening, box}}: of the hold's seconds, the per cent each companion was
 *           in the gate's own place in the wall, and near the control box
 *   starts  the tries after a run's first: {n, whole: those that began with everybody on their feet}
 */
export function atDoors(rows) {
  const mine = rows.filter((r) => r.doors);
  const out = { runs: mine.length, waits: {}, brought: 0, hold: { seconds: 0, lane: 0 }, road: { seconds: 0, lane: 0 }, stands: {}, starts: { n: 0, whole: 0 } };
  const lists = {};
  for (const r of mine) {
    const d = r.doors;
    for (const id of Object.keys(d.waits)) {
      const to = lists[id] || (lists[id] = { refused: [], behind: [], longest: [] });
      for (const k of Object.keys(to)) to[k].push(d.waits[id][k]);
    }
    out.brought += d.brought.length;
    for (const part of ['hold', 'road']) for (const k of ['seconds', 'lane']) out[part][k] += d[part][k];
    for (const id of Object.keys(d.stands)) {
      const to = out.stands[id] || (out.stands[id] = { seconds: 0, opening: 0, box: 0 });
      for (const k of Object.keys(to)) to[k] += d.stands[id][k];
    }
    for (const a of r.attempts || []) {
      if (!a.start) continue;
      out.starts.n += 1;
      if (Object.values(a.start.squad).every((m) => !m.dead && !m.down)) out.starts.whole += 1;
    }
  }
  for (const id of Object.keys(lists)) {
    const spread = (values) => ({ median: median(values), max: Math.max(...values) });
    out.waits[id] = { n: lists[id].refused.length, refused: spread(lists[id].refused), behind: spread(lists[id].behind), longest: Math.max(...lists[id].longest) };
  }
  for (const part of ['hold', 'road']) out[part] = { seconds: out[part].seconds, perMinute: out[part].seconds > 0 ? (60 * out[part].lane) / out[part].seconds : null };
  for (const id of Object.keys(out.stands)) {
    const s = out.stands[id];
    out.stands[id] = { seconds: s.seconds, opening: (100 * s.opening) / s.seconds, box: (100 * s.box) / s.seconds };
  }
  return out;
}

/**
 * Whether a chapter with limits of its own for it is kept: how many arrive at the first try or within the retries,
 * and the clock of those who do. Each is null where the chapter, the bot or the size of the squad has no number.
 */
function arrivals(rows, out, L) {
  const bot = rows.length && rows.every((r) => r.bot === rows[0].bot) ? rows[0].bot : null;
  const alone = rows.length > 0 && rows.every((r) => r.tuning && r.tuning.size === 1);
  const of = alone ? L.alone || {} : L;
  const least = (share, limit) => (limit === undefined || share === null ? null : { limit, ok: share >= limit });
  return {
    alone,
    first: least(out.completes.all.share, (of.first || {})[bot]),
    within: out.retries > 0 ? least(out.withRetries.share, (of.retries || {})[bot]) : null,
    clock: L.clock && !alone && bot === 'thumbs' && out.medianFirst !== null ? { limit: L.clock, ok: out.medianFirst >= L.clock[0] && out.medianFirst <= L.clock[1] } : null,
  };
}

export function bands(rows) {
  const out = { chapter: chapterOf(rows) };
  const L = limitsOf(out.chapter);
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
  out.medianFirst = median(rows.filter(first).map((r) => r.time));
  out.arrive = arrivals(rows, out, L);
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
  out.hunted = huntedEvenly(rows);
  out.care = careAmong(rows);
  out.doors = atDoors(rows);
  out.specials = specialsAmong(rows);
  out.bus = busAmong(rows);
  out.squad = squadWalk(rows);
  out.fight = squadFight(rows);
  out.company = companyVisible(rows);
  out.draw = drawBudget(rows);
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
  // Rows 17 and 18 are judged by who played: both are the newcomer's (row 12 too: squadFight).
  const newcomers = rows.length > 0 && rows.every((r) => r.bot === 'newcomer');
  const hd = out.care.humanDown;
  out.row17 = { ...hd, judged: newcomers && hd.share !== null, ok: newcomers && hd.share !== null ? hd.share >= LIMITS.humanDown[0] && hd.share <= LIMITS.humanDown[1] : null };
  const md = out.care.mateDown;
  out.row18 = { ...md, judged: newcomers && md.share !== null, ok: newcomers && md.share !== null ? md.share >= LIMITS.mateDown : null };
  out.heals = mean(rows.map((r) => r.heals));
  out.tides = tideBands(rows);
  out.variety = variety(rows);
  // The director's two rules beside the states. The first tide is judged against the wait the
  // runs were held to, and counted against the game's own beside it (the same, but in an experiment).
  out.firstTide = firstTides(rows);
  out.firstTideGame = firstTides(rows, L.firstAfter);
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
  const chapter = chapterOf(rows);
  const L = limitsOf(chapter);
  lines.push(`bot ${bot}: ${rows.length} runs${chapter === 'c1' ? '' : ` of chapter ${chapter}`}${set ? `; ${set} (a seed gives this run with these settings only)` : ''}`);
  lines.push(`the game's numbers in these runs: ${tuningOf(rows).text}`);
  lines.push('page    seed  ended            at m  zone       clock s  tides  most  made  seen  edge  calls   tris    field ms  stuck s  errors  down  heals  took g/b/a/n  tries  own count');
  for (const r of rows) {
    lines.push(`${r.page.padEnd(7)} ${pad(r.seed, 4)}  ${r.how.padEnd(15)} ${pad(r.metres.toFixed(0), 5)}  ${String(r.zone).padEnd(10)} ${pad(r.time.toFixed(1), 7)} ${pad(r.tides, 6)} ${pad(r.mostAlive, 5)}${over(r.mostAlive, LIMITS.alive)}${pad(r.created, 5)} ${pad(r.inView, 5)} ${pad(r.edgeInView, 5)} ` +
      `${pad(r.calls, 6)}${r.budget ? (r.budget.over.calls > 0 ? '!' : ' ') : over(r.calls, LIMITS.drawCalls)}${pad(r.triangles, 6)}${r.budget ? (r.budget.over.triangles > 0 ? '!' : ' ') : over(r.triangles, LIMITS.triangles)}  ${pad(r.fieldMs.toFixed(3), 7)}${over(r.fieldMs, LIMITS.fieldMeanMs)} ${pad(r.stuck.toFixed(1), 7)} ${pad(r.errors, 6)} ${pad(r.downs, 5)} ${pad(r.heals, 6)}  ${`${r.took.gun}/${r.took.box}/${r.took.ammo}/${r.took.grenade}`.padEnd(12)} ${pad(r.tries, 5)} ${pad(r.ownRetries === null ? '-' : r.ownRetries, 10)}`);
  }
  const b = bands(rows);
  lines.push('');
  lines.push(`the bands (design 8.4; a death is a failed run), bot ${bot}:`);
  for (const page of Object.keys(b.completes)) lines.push(`  completes without a retry, ${page.padEnd(7)}  ${b.completes[page].text}`);
  const arrive = b.arrive;
  if (arrive.first) lines.push(`  arrive at the first try${arrive.alone ? ', alone' : ''}`.padEnd(38) + `${b.completes.all.text}${arrive.first.ok ? '' : ' !'} (at least ${arrive.first.limit} %)`);
  if (arrive.within) lines.push(`  arrive within the retries${arrive.alone ? ', alone' : ''}`.padEnd(38) + `${b.withRetries.text}${arrive.within.ok ? '' : ' !'} (at least ${arrive.within.limit} %)`);
  if (arrive.clock) lines.push(`  clock of finished first tries       median ${b.medianFirst.toFixed(1)} s${arrive.clock.ok ? '' : ' !'} (${arrive.clock.limit[0]} to ${arrive.clock.limit[1]} s)`);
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
  lines.push(`  created in view                     ${b.inView} of ${b.created} by the line to the middle of the body; ${b.edgeInView} with the middle or an edge${b.hunted.runs > 0 ? ' (from the eye of any survivor)' : ''}`);
  if (b.hunted.runs > 0) {
    const h = b.hunted;
    const ids = Object.keys(h.pooled);
    lines.push(`  hunted evenly (each ${LIMITS.hunted[0]} to ${LIMITS.hunted[1]} %)       ${ids.map((id) => `${id} ${h.pooled[id].toFixed(1)} %`).join(', ')} of ${h.seconds.toFixed(0)} zombie-seconds in ${h.runs} runs${h.even ? '' : ' !'}; ` +
      `run by run ${ids.map((id) => `${id} ${h.perRun[id].mean.toFixed(1)} ± ${h.perRun[id].se.toFixed(1)}`).join(', ')}; runs with every share inside: ${h.inside.text}`);
  }
  if (b.care && b.care.runs > 0) {
    const c = b.care; const h = c.human; const r = c.rescue;
    const liftedAll = Object.values(h.lifted).reduce((a, n) => a + n, 0);
    lines.push(`  rescue (median <= ${LIMITS.rescue.median} s, p90 <= ${LIMITS.rescue.p90} s)   ${r ? `median ${r.median.toFixed(2)} s, p90 ${r.p90.toFixed(2)} s, longest ${r.worst.toFixed(2)} s over ${r.n} times the player went down with a companion on their feet and a lift began${r.judged ? (r.ok ? '' : ' !') : ` (NOT JUDGED: ${r.n} such downs, the row needs ${LIMITS.rescue.minDowns})`}` : `the player never went down with a companion on their feet and a lift begun (NOT JUDGED: 0 such downs, the row needs ${LIMITS.rescue.minDowns})`}; ` +
      `the player was down ${h.downs} times in ${c.runs} runs (${h.downsWith} with a companion on their feet), lifted ${liftedAll} times${liftedAll ? ` (${Object.keys(h.lifted).map((id) => `${id} ${h.lifted[id]}`).join(', ')})` : ''}, died waiting ${h.unlifted}`);
    // Row 11 ends where a lift starts. Beside it: how many of those downs ended on their feet by a lift, and after how long.
    const st = c.standing;
    const up = c.stoodUp;
    lines.push(`  lifted to standing (at least ${LIMITS.stood} %)   ${up.share === null ? 'the player never fell with a companion on their feet' : `${up.text} of the player's falls with a companion on their feet ended standing${up.ok ? '' : ' !'}`}${st ? `; on their feet by a lift after median ${st.median.toFixed(2)} s, p90 ${st.p90.toFixed(2)} s, longest ${st.worst.toFixed(2)} s (n ${st.n})` : ''}; lifts of the player begun ${h.begun}, taken back by a blow ${h.eased} times, broken ${h.broken}`);
    // Rows 17, 18 and 20.
    const r17 = b.row17; const r18 = b.row18; const dd = c.deaths;
    lines.push(`  the player goes down (${LIMITS.humanDown[0]} to ${LIMITS.humanDown[1]} % of runs)  ${r17.text}${r17.judged ? (r17.ok ? '' : ' !') : ' (told: the target is the newcomer\'s)'}`);
    lines.push(`  a companion goes down (${LIMITS.mateDown} % or more)   ${r18.text} of runs${r18.judged ? (r18.ok ? '' : ' ! (under what is aimed at)') : ' (told: the aim is the newcomer\'s)'}`);
    lines.push(`  a companion dies (told)             runs with a death ${dd.runs.text}; ${dd.dead} died, ${dd.back} stood again at a checkpoint`);
    lines.push(`  the try was lost because            ${Object.keys(c.lost).length ? Object.keys(c.lost).map((why) => `${({ bar: 'the player was dead (the bar ran out)', giveup: 'the player gave the try up', allDown: 'all were down at once' })[why] || why} ${c.lost[why]}`).join(', ') : 'no try was lost'}`);
    for (const id of Object.keys(c.mates)) {
      const m = c.mates[id];
      lines.push(`  ${`${id}:`.padEnd(36)}down ${m.downs} times (${(m.secondsDown || 0).toFixed(0)} s on the ground), dead ${m.deaths}, back at a checkpoint ${m.back}; lifts given ${m.liftsGiven}, taken ${m.liftsTaken}; boxes given ${m.boxesGiven}, used ${m.boxesUsed}, picked up ${m.boxesTaken}, got from the player ${m.boxesGot}`);
    }
    lines.push(`  the player among them               lifted a companion ${h.lifts} times, gave a box ${h.gave} times, was given one ${h.boxesGot} times; a door had a companion put beside the player ${c.brought} times`);
  }
  if (b.doors.runs > 0) {
    const d = b.doors; const each = (part) => (part.perMinute === null ? 'no time' : `${part.perMinute.toFixed(2)} s a minute (of ${part.seconds.toFixed(0)} s)`);
    lines.push(`  waited at a door for a companion    ${Object.keys(d.waits).map((id) => { const w = d.waits[id]; return `${id}: refused median ${w.refused.median.toFixed(2)} s, most ${w.refused.max.toFixed(2)} s; somebody behind median ${w.behind.median.toFixed(2)} s, longest ${w.longest.toFixed(2)} s (n ${w.n})`; }).join('; ') || 'no door was come to'}; put beside the player ${d.brought}`);
    lines.push(`  the three in the line of fire       in the gate's hold ${each(d.hold)}, on the way outside it ${each(d.road)}`);
    if (Object.keys(d.stands).length) lines.push(`  in the gate's hold                  ${Object.keys(d.stands).map((id) => `${id} in the gateway ${d.stands[id].opening.toFixed(1)} %, by the control box ${d.stands[id].box.toFixed(1)} %`).join(', ')} of its seconds`);
    if (d.starts.n > 0) lines.push(`  tries after the first               ${d.starts.n}, begun with everybody on their feet ${d.starts.whole}${d.starts.whole < d.starts.n ? ' !' : ''}`);
  }
  if (b.squad.runs > 0) {
    const q = b.squad;
    lines.push(`  never in the way                    ${q.shortened} frames in which a companion shortened the player's step, in ${q.runs} runs${q.shortened > 0 ? ' !' : ''}`);
    lines.push(`  companions put back                 ${q.placed} in ${q.runs} runs (${q.perRun.text} a run): ${q.why.far} farther than the way allows, ${q.why.lost} with no way; in a survivor's view ${q.inView}${q.inView > 0 ? ' !' : ''}`);
    lines.push(`  companions in the line of fire      ${q.lane.text} s a run (the tool's own test: ${q.laneTool.text} s), the three together`);
    lines.push(`  companions in a solid or shut out   ${q.walled.toFixed(2)} s in ${q.runs} runs (the tool, in a solid: ${q.solid.toFixed(2)} s)${q.walled > 0 || q.solid > 0 ? ' !' : ''}`);
    lines.push(`  companions nearer than they keep    the player ${q.close.text} s a run (the nearest ${q.nearest === null ? 'not told' : `${q.nearest.toFixed(2)} m`}); another companion ${q.crowd.text} s a run`);
    const timed = rows.filter((r) => r.squadMs !== null && r.squadMs !== undefined && r.mates && r.mates.length);
    if (timed.length) {
      const ms = (list) => { const m = mean(list); return `${m.mean.toFixed(4)} ± ${m.se.toFixed(4)} (n ${m.n})`; };
      lines.push(`  a frame's cost (told, real clock)   the fields ${ms(timed.map((r) => r.fieldFrameMs))} ms, the squad's step ${ms(timed.map((r) => r.squadMs))} ms (the worst step ${Math.max(...timed.map((r) => r.squadWorstMs)).toFixed(2)} ms)`);
    }
    lines.push(`  companions' walk                    in their place ${q.seconds.slot.toFixed(1)} %, fighting ${q.seconds.fight.toFixed(1)} %, sprinting ${q.seconds.sprint.toFixed(1)} %, lost ${q.seconds.placed.toFixed(1)} % of their seconds; ${q.off.text} m from their goal; the farthest ${q.farthest.toFixed(1)} m of path from the player`);
    if (q.poses.n > 0) {
      const brief = q.briefest !== null && q.briefest < LIMITS.pose;
      lines.push(`  companions' poses                   ${q.poses.text} changes a second, each figure; the shortest a pose was kept ${q.briefest === null ? 'not told' : `${q.briefest.toFixed(2)} s`} (no pose under ${LIMITS.pose} s)${brief ? ' !' : ''}`);
    }
  }
  if (b.fight.runs > 0) {
    const f = b.fight;
    const ids = Object.keys(f.byId);
    lines.push(`  the crosshair is yours (0)          ${f.cone} rounds of a companion at, or striking, an infected inside the player's aim outside the exceptions, by the game's count; ${f.coneTool} by the tool's own test at every round, of ${f.rounds} rounds in ${f.runs} runs; by the body struck alone ${f.ownTool} of ${f.hitsTool} hits${f.cone > 0 || f.coneTool > 0 || f.ownTool > 0 ? ' !' : ''}; ` +
      `beside it, allowed: ${f.mate} rounds inside the aim at an infected that was at a companion (nobody's own), by the game's count, ${f.mateTool} by the tool's`);
    lines.push(`  strength (friends' kills ${LIMITS.friendsKills[0]} to ${LIMITS.friendsKills[1]} %)  ${f.share.pooled === null ? 'no kills' : `${f.share.pooled.toFixed(1)} %`} of all kills${f.share.judged ? (f.share.ok ? '' : ' !') : ' (told: the band is the newcomer\'s)'}; run by run ${f.share.perRun.text} %; kills by source ${JSON.stringify(f.killsBy)}; ` +
      `${ids.map((id) => `${id} ${f.byId[id].kills} kills, ${f.byId[id].rounds} rounds, ${f.byId[id].hits} hits, ${f.byId[id].damage.toFixed(0)} damage in ${f.byId[id].seconds.toFixed(0)} s of fighting`).join('; ')}`);
    lines.push(`  companions' fire                    fighting ${f.seconds.text} s a run, the three together; rounds held back for a survivor in the line ${f.held}, for one asleep or the player's own first on the line ${f.spared}; fired past a survivor (the tool) ${f.past}${f.past > 0 ? ' !' : ''}; at one asleep, or one killed asleep ${f.asleep}${f.asleep > 0 ? ' !' : ''}`);
    lines.push(`  sound (at most ${LIMITS.voices.all} voices, ${LIMITS.voices.free} never theirs)  not read here: a run of this tool has no sound system. Read by npm test (test/campaign-sound.test.js, "the scripted minute with all three companions firing") and by tools/sound-render.mjs (check 5), which play that minute through the sound system and read its own counts`);
  }
  for (const line of specialsLines(b.specials)) lines.push(line);
  const some = disturbedOf(rows);
  if (some) {
    lines.push(`  the audience disturbed by the player  median ${some.median}, ${some.least} to ${some.most} in ${some.n} runs that arrived; none at all in ${some.none.text}`);
    lines.push(`                                      ${some.each.map(([page, seed, c]) => `${page} ${seed}: ${c}`).join(', ')}`);
  }
  for (const line of busLines(b.bus)) lines.push(line);
  const co = b.company;
  if (co.runs > 0) {
    lines.push(`  company is visible (at least ${LIMITS.company} %)   ${co.seen.toFixed(1)} % of ${co.frames} frames of Quiet with the player walking forward, in ${co.runs} runs${co.ok ? '' : ' !'} (a lamp in the picture, not hidden by the spawn picks' test); run by run ${co.perRun.seen.text} %; ` +
      `by a free line from the camera ${co.ray.toFixed(1)} % (run by run ${co.perRun.ray.text} %); ${Object.keys(co.byId).map((id) => `${id} ${co.byId[id].toFixed(1)} %`).join(', ')}; the first lamp found on a chest ${co.lamps.chest}, on a back ${co.lamps.back}`);
    if (co.picture) {
      lines.push(`  the same in the picture             of ${co.picture.frames} drawn frames a lamp's own colour was where a lamp should be in ${co.picture.lit.toFixed(1)} % (the free line said ${co.picture.ray.toFixed(1)} %); ` +
        `lamps called free and shown ${co.picture.lamps.rayLit}, called free and not shown ${co.picture.lamps.rayDark}, called hidden and shown ${co.picture.lamps.hidLit}`);
    }
  }
  if (co.placed > 0) lines.push(`  put back into the player's picture  ${co.inSight} of ${co.placed} placings${co.inSight > 0 ? ' !' : ''} (the figure in the first frame it is drawn at its new place)`);
  if (b.draw.runs > 0 && b.draw.frames > 0) {
    const dr = b.draw;
    lines.push(`  a drawn frame, by companions drawn  ${Object.keys(dr.by).sort().map((n) => `${n}: most ${dr.by[n].calls} draw calls of ${dr.by[n].limit.calls}, ${dr.by[n].triangles} triangles of ${dr.by[n].limit.triangles} (${dr.by[n].frames} frames)`).join('; ')}; ` +
      `frames over their limit: ${dr.over.calls} by draw calls, ${dr.over.triangles} by triangles${dr.over.calls + dr.over.triangles > 0 ? ' !' : ''}; ` +
      `the least to spare ${dr.spare.calls.spare} draw calls (${dr.spare.calls.page} seed ${dr.spare.calls.seed}, ${dr.spare.calls.mates} drawn, ${dr.spare.calls.alive} alive, ${dr.spare.calls.zone}), ${dr.spare.triangles.spare} triangles (${dr.spare.triangles.page} seed ${dr.spare.triangles.seed}, ${dr.spare.triangles.mates} drawn, ${dr.spare.triangles.alive} alive)`);
    const costs = rows.filter((r) => r.frameCost);
    if (costs.length) {
      const m = (f) => { const v = mean(costs.map(f)); return `${v.mean.toFixed(2)} ± ${v.se.toFixed(2)}`; };
      lines.push(`  the frame's script (told, cpu x${[...new Set(costs.map((r) => r.cpu))].join(', x')})   median ${m((r) => r.frameCost.median)} ms, 95th percentile ${m((r) => r.frameCost.p95)} ms, run by run (n ${costs.length}); the chapter's build ${m((r) => r.buildMs)} ms` +
        `${costs.some((r) => r.lookMs !== null) ? `, the figures ${m((r) => r.lookMs || 0)} ms` : ''}`);
    }
  }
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
    lines.push(`  tides of which nobody came so near  ${t.unmet.text}${L.unmet !== null && t.unmet.share !== null && t.unmet.share > L.unmet ? ' !' : ''} (${L.unmet === null ? 'told' : `at most ${L.unmet} %, the phone player`}); without those cut off ${t.unmetOwn.text}`);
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
    const file = path.join(options.out, runFile({ bot: options.bot, chapter: options.chapter, retries: options.retries, ...job }));
    if (options.reuse && fs.existsSync(file)) { resolve({ ...job, file, code: 0, reused: true }); return; }
    const newcomer = options.bot === 'newcomer';
    const set = [options.set, newcomer ? NEWCOMER : ''].filter(Boolean).join(',');
    const args = [path.join(here, 'campaign-sim.mjs'), '--seed', String(job.seed), '--page', job.page, '--bot', newcomer ? 'shooter' : options.bot,
      '--preset', options.preset, '--ratio', String(options.ratio), '--max', String(options.max), '--out', file];
    if (options.chapter !== 'c1') args.push('--chapter', options.chapter);
    if (options.root) args.push('--root', options.root);
    if (options.render !== undefined) args.push('--render', String(options.render));
    if (set) args.push('--set', set);
    if (options.retries > 0) args.push('--retries', String(options.retries));
    if (options.cpu > 1) args.push('--cpu', String(options.cpu));
    if (options.pixels) args.push('--pixels');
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
    cpu: Number(arg('cpu', 1)) || 1, pixels: process.argv.includes('--pixels'),
    chapter: arg('chapter', 'c1'),
  };
  if (options.bot === 'thumbs' && options.pages.some((page) => page !== 'touch')) {
    console.error(`${THUMBS_NEED_TOUCH} Ask for --pages touch.`);
    process.exit(2);
  }
  if (options.bot === 'newcomer' && options.pages.some((page) => page !== 'desktop')) {
    console.error('The newcomer plays with keys and mouse. Ask for --pages desktop.');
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
