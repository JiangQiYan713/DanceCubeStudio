/* 6.16.0: whether the device is online. In the Android app the system says so (DCUpdate.network: also
   "limited" when Wi-Fi is connected but has no internet); in a browser navigator.onLine. reach() checks
   one address for real and is used only where the page is about to use that service anyway. */
'use strict';
(function (root) {
  const subs = new Set();
  let last = null;
  function state() {
    try {
      const v = root.DCUpdate?.network?.();
      if (v === 'online' || v === 'offline' || v === 'limited') return v;
    } catch {
      // An older app: the browser's own answer.
    }
    return root.navigator?.onLine === false ? 'offline' : 'online';
  }
  const online = () => state() === 'online';
  function changed() {
    const now = state();
    if (now === last) return;
    last = now;
    for (const f of subs) f(now);
  }
  /** True when the address answers at all (any status) within ms. */
  async function reach(url, ms = 5000) {
    if (!online()) return false;
    const stop = new AbortController(),
      timer = setTimeout(() => stop.abort(), ms);
    try {
      await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: stop.signal });
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  root.DCNetChanged = changed;
  root.addEventListener?.('online', changed);
  root.addEventListener?.('offline', changed);
  root.document?.addEventListener('visibilitychange', changed);
  root.DCNet = {
    state,
    online,
    reach,
    on(f) {
      subs.add(f);
    },
  };
})(typeof window === 'undefined' ? globalThis : window);
