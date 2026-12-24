// Isolated world: relays state from the page script to the background worker
// (which talks to the local widget) and brings control commands back.
(() => {
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.__vinyl !== 'state') return;
    try {
      chrome.runtime.sendMessage({ type: 'state', payload: ev.data.payload }, (res) => {
        if (chrome.runtime.lastError || !res || !res.commands) return;
        for (const c of res.commands) window.postMessage({ __vinyl: 'cmd', cmd: c.cmd, value: c.value }, '*');
      });
    } catch (e) {
      /* extension was reloaded; the page needs a refresh */
    }
  });
})();
