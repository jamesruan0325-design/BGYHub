// The page of a site that shows advertising: what the site's script and the game have to do with one another. Only a
// build for such a site has this in it (tools/build.mjs --portal); the game's own page knows nothing of it.
import { createBreaks } from './breaks.js';
import { createY8 } from './y8.js';
import { t } from '../i18n.js';

const SITES = { y8: createY8 };
const WORD_AFTER = 600;          // ms a player waits before a word says so: most answers come sooner
const LOOK_EVERY = 250;          // ms between two looks at where the focus is, while an advertisement is up
const BACK_FOR = 400;            // ms after the player's return in which a press is part of the return
// The keys that scroll a page, and which way.
const SCROLLS = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], PageUp: [0, -1], PageDown: [0, 1], Home: [0, -1], End: [0, 1], ' ': [0, 1] };

const COVER_CSS = 'position:fixed;inset:0;z-index:60;display:none;align-items:center;justify-content:center;outline:0;background:rgb(8 10 12 / .72);'
  + 'touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none';
// The word has a ground of its own: the title and its buttons show through the cover.
const WORD_CSS = 'margin:0;padding:.7em 1.3em;border-left:3px solid #f2a33a;background:#0d1013;color:#f1ede2;font:600 18px/1.3 var(--font-body)';

/**
 * What lies over the game from the press until the run. Under it nothing of the game can be pressed or focused
 * (#app is inert, and src/hud.js leaves its keys alone then); what the site lays on top of it is the site's own,
 * and works.
 * @param {() => boolean} gone      is the player somewhere else? Then the focus is not taken from there
 */
function createCover(page, gone) {
  const doc = page.document;
  const game = doc.getElementById('app');
  const el = doc.createElement('div');
  el.id = 'portal-cover';
  el.tabIndex = -1;
  el.style.cssText = COVER_CSS;
  const word = doc.createElement('p');
  word.setAttribute('role', 'status');
  word.style.cssText = WORD_CSS;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'btn btn--go';
  el.append(word, button);
  doc.body.append(el);
  let press = null;
  let below = false;             // may an advertisement still be over the button?
  let wait = 0;
  let on = false;
  let wanted = null;             // what has the focus when the player is back
  let from = null;               // what of the game's had it before
  button.addEventListener('click', () => { const go = press; press = null; if (go) go(); });

  function focus(node) {
    wanted = null;
    if (gone()) wanted = node;
    else node.focus({ preventScroll: true });
  }
  page.addEventListener('focus', () => { if (on && wanted) focus(wanted); });

  function say(text) {
    word.textContent = text;
    word.style.display = text ? '' : 'none';
  }
  function put(flag, offered) {
    if (flag && !on) from = game && game.contains(doc.activeElement) ? doc.activeElement : null;
    on = flag;
    page.clearTimeout(wait);
    say('');
    el.style.display = flag ? 'flex' : 'none';
    button.style.display = offered ? '' : 'none';
    if (game) game.inert = flag;
    if (flag && !(offered && below)) focus(offered ? button : el);
  }
  // A key that the site's own things do not have means nothing but a press of the button, where there is one. Escape
  // and every release go on: the one may be what closes the site's panel, and the input must hear the other.
  page.addEventListener('keydown', (e) => {
    if (!on || (e.target !== el && e.target !== button && e.target !== doc.body && e.target !== doc.documentElement)) return;
    if (e.key === 'Tab' || e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
    const presses = e.key === 'Enter' || e.key === ' ';
    if (presses && !e.repeat && e.target === button) return;
    e.preventDefault();
    if (!presses || e.repeat || !press || below) return;
    e.stopPropagation();          // the run begins within the click, and would hear the same Space as a jump
    button.click();
  }, true);
  put(false, false);

  return {
    hold() {
      press = null;
      below = false;
      put(true, false);
      wait = page.setTimeout(() => say(t('hud.portal.wait')), WORD_AFTER);
    },
    /** Something of the site's is on top: no word of the game's beside it. */
    under() { press = null; below = false; put(true, false); },
    offer(go, under) { press = go; below = under; button.textContent = t('hud.portal.go'); put(true, true); },
    off() {
      press = null;
      wanted = null;
      put(false, false);
      // The frame of an advertisement takes the focus with it when it goes, or keeps it where it is only hidden. Without
      // the focus the page would neither hear a key nor learn that the player has left.
      if (gone()) return;
      const at = doc.activeElement;
      const framed = !!at && at.tagName === 'IFRAME';
      if (framed) at.blur();
      if (framed || !doc.hasFocus()) page.focus();
      if (from && from.isConnected && from.offsetParent !== null) from.focus({ preventScroll: true });
    },
  };
}

/** Does something between this and the game's own edge scroll that way still? */
function canScroll(page, from, edge, [x, y]) {
  for (let el = from; el && el !== edge; el = el.parentElement) {
    const style = page.getComputedStyle(el);
    if (y !== 0 && /auto|scroll/.test(style.overflowY) && (y > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)) return true;
    if (x !== 0 && /auto|scroll/.test(style.overflowX) && (x > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0)) return true;
  }
  return false;
}

/**
 * The game lies in a page that is longer than the window: no key of the game's may move it out of sight, nor may the
 * wheel, which changes the weapon, where there is nothing to scroll and play has only just stopped. (On the title and
 * on a result it scrolls the page, so that a visitor gets past the game.)
 */
function keepInPlace(page) {
  const doc = page.document;
  const app = doc.getElementById('app');
  page.addEventListener('keydown', (e) => {
    const way = SCROLLS[e.key];
    const at = e.target;
    if (!way || e.ctrlKey || e.metaKey || e.altKey) return;
    if (at !== doc.body && at !== doc.documentElement && !(app && app.contains(at))) return;
    // What a control does with the key stays: a slider moves, a button is pressed by Space.
    if (at.closest(e.key === ' ' ? 'button,input,select,textarea' : 'input:not([type=checkbox]),select,textarea')) return;
    if (e.key !== ' ' && canScroll(page, at, app, way)) return;
    e.preventDefault();
  }, true);
  page.addEventListener('wheel', (e) => {
    if (!e.target.closest || !e.target.closest('#app,#portal-cover')) return;
    if (app && (app.inert || app.querySelector('[data-screen="scene"],#menu.is-arming'))) e.preventDefault();
  }, { passive: false });
  // The right button aims, and is still being pressed as a run ends.
  page.addEventListener('contextmenu', (e) => {
    if (e.target.closest && e.target.closest('#app,#portal-cover')) e.preventDefault();
  });
}

/**
 * @param {object} ctx             the shared context; ctx.audio is there by the time of the first press
 * @param {string} name            the site: a key of SITES
 * @param {{pause: () => void}} game
 * @returns {{before: (type: string, name: string, go: () => void) => void, holds: () => boolean, returning: () => boolean}}
 */
export function createPortal(ctx, name, game, page = window) {
  const doc = page.document;
  const quiet = { ad: false, away: false };
  let backAt = -Infinity;
  let looking = 0;
  const hush = (why, on) => { quiet[why] = on; if (ctx.audio) ctx.audio.hush(quiet.ad || quiet.away); };
  // The site asks for silence when the player has left the page for another or for what lies around the game, and not
  // only when it cannot be seen. (A run is paused then by src/main.js, on every page.) An advertisement takes the
  // focus as well, but inside the page: that is not leaving, and its silence is its own.
  const look = () => {
    const away = !doc.hasFocus();
    if (quiet.away && !away) backAt = page.performance.now();
    if (quiet.away !== away) hush('away', away);
  };
  const back = () => {
    if (!quiet.away) return;
    backAt = page.performance.now();
    hush('away', false);
  };
  // At once, since a slow machine is long in coming to a timer; and once more when the focus has come to rest.
  page.addEventListener('blur', () => { look(); page.setTimeout(look, 0); });
  for (const type of ['focus', 'pointerdown', 'keydown', 'click']) page.addEventListener(type, back, true);
  // A finger on the picture does not bring the focus with it (src/input.js keeps the browser's part of a touch away), and
  // a page without the focus is not told when the player leaves it.
  page.addEventListener('pointerdown', () => { if (!doc.hasFocus()) page.focus(); }, true);
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) backAt = page.performance.now(); });
  const gone = () => quiet.away || doc.hidden;
  keepInPlace(page);

  const breaks = createBreaks({
    ads: SITES[name](page),
    hush: (on) => {
      hush('ad', on);
      // While the focus is in the frame of an advertisement nothing tells the page that the player goes on from there.
      page.clearInterval(looking);
      // (A frame that is taken away leaves the focus nowhere, and its end may be told a little later: nobody has left.)
      if (on) looking = page.setInterval(() => { if (doc.hasFocus() || quiet.away || doc.activeElement !== doc.body) look(); }, LOOK_EVERY);
    },
    cover: createCover(page, gone),
    late: () => game.pause(),
    // A run does not begin while the player is somewhere else. And the mouse is caught only on a press, and one that an
    // advertisement or a long wait has come after is used up.
    wantsPress: (shown) => gone() || (!ctx.isTouch && (shown || (!!page.navigator.userActivation && !page.navigator.userActivation.isActive))),
    after: (seconds, call) => { const id = page.setTimeout(call, seconds * 1000); return () => page.clearTimeout(id); },
  });
  return {
    before: (type, what, go) => { breaks.before(type, what, go); },
    /** Is the player somewhere else, or an advertisement up? Nothing of the game goes on then. */
    holds: () => quiet.ad || gone(),
    /** Is a press now the one that brought the player back? It means nothing else. */
    returning: () => quiet.ad || gone() || page.performance.now() - backAt < BACK_FOR,
  };
}
