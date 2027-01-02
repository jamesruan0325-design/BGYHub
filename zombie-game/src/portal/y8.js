// Y8's own script, as far as the game needs it (docs.y8.com: Getting started, Advertising). The page loads it from Y8
// and names the game in window.Y8_GAME = {appId, gameId}, both from the game's own entry in Y8's developer portal
// (tools/build.mjs --portal y8 --y8-app … --y8-game …). Until Y8 says that its advertisements are ready (and it never
// does without those numbers, off line, or where a blocker stops them) ready() is false and the game plays without.

const READY = 'y8sdk.ready';
// In a game that is a draft or in review Y8 lays a panel over the page where it had no advertisement to show. It comes
// with the answer, and the run waits for it to be closed as for an advertisement. A live game never has one.
const PANEL = '[role="dialog"][aria-label="No ad available"]';

/**
 * @param {Window} page
 * @returns {{ready: () => boolean, show: (call: {type: string, name: string, shown: (watched?: boolean) => void, closed: () => void, done: () => void}) => void}}
 */
export function createY8(page) {
  const doc = page.document;
  let sdk = null;
  let open = false;              // may an advertisement be asked for?

  function begin() {
    if (sdk || !page.y8 || typeof page.y8.sdk !== 'function') return;
    const { appId = '', gameId = '' } = page.Y8_GAME || {};
    if (!appId) { console.warn('Y8: the page names no App ID'); return; }
    try {
      sdk = page.y8.sdk();
      // No account is asked for: the game keeps its progress in the browser.
      const made = sdk.init({ appId, autoLogin: false }, gameId ? { gameId, onReady: () => { open = true; } } : undefined);
      Promise.resolve(made).catch((err) => console.warn('Y8:', err));
    } catch (err) {
      console.warn('Y8:', err);
    }
  }

  page.addEventListener(READY, begin);
  // The script loads by itself and may have come first: then it says once more that it is there.
  if (page.y8 && typeof page.y8.emitReadyEvent === 'function') page.y8.emitReadyEvent();

  /** Calls back when Y8's panel, which is on the page now, has been closed. */
  function whenGone(panel, call) {
    const watch = new page.MutationObserver(() => {
      if (panel.isConnected) return;
      watch.disconnect();
      call();
    });
    watch.observe(panel.parentNode, { childList: true });
  }

  return {
    ready: () => open,
    /** Shown and closed are called only where something covers the game; done in every case, and once. */
    show({ type, name, shown, closed, done }) {
      let told = false;
      const over = () => {
        if (told) return;
        told = true;
        // The panel is put up when this call has returned.
        Promise.resolve().then(() => {
          const panel = doc.querySelector(PANEL);
          if (!panel) { done(); return; }
          shown(true);
          whenGone(panel, () => { closed(); done(); });
        });
      };
      const call = sdk.showAd({ type, name, beforeAd: () => shown(), afterAd: () => closed(), adBreakDone: over });
      if (call && typeof call.catch === 'function') call.catch((err) => { console.warn('Y8:', err); over(); });
    },
  };
}
