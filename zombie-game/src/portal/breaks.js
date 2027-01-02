// The break before a run on a site that shows advertising: pure logic, no page and no site's own words in it.
// A player's press asks for a run; the site may show an advertisement first; the run begins when that is over,
// and it begins as well when none comes, when the site never answers and when the site's script fails. Nothing of
// the game is ever held by a break for good.

// s in which the site must have answered, or the run begins without it. Long, because an advertisement is fetched only
// when it is asked for, and one that comes into a run that has begun is the worst of all. It is waited for once: a
// site that has not answered is not asked again until it has.
export const WAIT = 8;
export const AFTER = 1;          // s after one has closed in which the site may say how it went
export const LONGEST = 180;      // s after which one that never said it was over no longer holds the run: a press begins it

/**
 * @param {{
 *   ads: {ready: () => boolean, show: (call: {type: string, name: string, shown: (watched?: boolean) => void, closed: () => void, done: () => void}) => void},
 *                                            shown(true): what is up is watched, and its end is sure to be told
 *   hush: (on: boolean) => void,             no sound while an advertisement is up
 *   cover: {hold: () => void, under: () => void, offer: (go: () => void, below: boolean) => void, off: () => void},
 *                                            offer(go, true): an advertisement may still be over the button
 *   late: () => void,                        one appeared after all, with the run begun: stop the run
 *   wantsPress: (shown: boolean) => boolean, does the run need a press of its own (the mouse is caught only on one)?
 *   after: (seconds: number, call: () => void) => (() => void),      a timer; gives back what cancels it
 * }} host
 * @returns {{before: (type: string, name: string, go: () => void) => boolean, state: () => string}}
 *   before(): false where a break is on already, and the press is not heard a second time.
 */
export function createBreaks(host) {
  let turn = 0;                  // counts the breaks: what an older one's advertisement calls back is not this one's
  let state = 'none';            // none | asked | up | offered | late
  let cancel = null;
  let owed = false;              // has the site not answered the last call yet?

  function timer(seconds, call) {
    if (cancel) cancel();
    cancel = seconds > 0 ? host.after(seconds, call) : null;
  }

  function before(type, name, go) {
    if (state !== 'none') return false;
    let able = false;
    try { able = !owed && host.ads.ready() === true; } catch { /* a site's script that fails shows nothing */ }
    if (!able) { go(); return true; }
    turn += 1;
    const mine = turn;
    let up = false;              // has it appeared?
    let begun = false;           // has the run?
    let missed = false;          // has it been up for LONGEST, with no word of its end?
    owed = true;
    state = 'asked';
    host.cover.hold();

    /** What the press was for: the run, or the one that an advertisement has stopped. */
    const onward = () => {
      const run = !begun;
      begun = true;
      state = 'none';
      host.hush(false);
      host.cover.off();
      if (run) go();
    };
    const offer = (below) => {
      state = 'offered';
      if (!below) host.hush(false);
      host.cover.offer(() => { if (mine === turn && state === 'offered') onward(); }, below);
    };
    /** Nothing is up, or not any more: on with the run, or back to the one that was stopped. */
    const end = () => {
      if (mine !== turn || state === 'none' || state === 'offered') return;
      timer(0);
      if (!begun && host.wantsPress(up)) offer(false);
      else onward();
    };
    /** It has been up for so long that its end may have been missed, or it may be up still: nothing begins by itself. */
    const overdue = () => { timer(0); offer(true); missed = true; };
    const over = () => {
      owed = false;
      if (!missed) return false;
      missed = false;
      if (state === 'offered') offer(false);
      return true;
    };

    timer(WAIT, end);
    try {
      host.ads.show({
        type,
        name,
        shown: (watched = false) => {
          if (up || mine !== turn) return;
          up = true;
          timer(watched ? 0 : LONGEST, overdue);
          host.hush(true);
          state = begun ? 'late' : 'up';
          if (begun) host.late();
          host.cover.under();
        },
        closed: () => {
          if (!up || mine !== turn) return;
          if (!over() && (state === 'up' || state === 'late')) timer(AFTER, end);
        },
        done: () => {
          if (mine !== turn) return;
          if (!over()) end();
        },
      });
    } catch {
      owed = false;
      end();
    }
    return true;
  }

  return { before, state: () => state };
}
