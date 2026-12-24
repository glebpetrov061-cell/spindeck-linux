// Service worker: forwards playback state and Yandex Music library snapshots
// to the VINYL PLAYER desktop app (127.0.0.1 only).
const BASE = 'http://127.0.0.1:41735';
const YANDEX_TAB_URLS = ['*://music.yandex.ru/*', '*://music.yandex.com/*', '*://*.music.yandex.ru/*', '*://*.music.yandex.com/*'];

function postJson(path, body) {
  return fetch(BASE + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  });
}

function dispatchCommands(commands) {
  if (!Array.isArray(commands) || !commands.length) return;
  for (const cmd of commands) {
    if (!cmd || cmd.cmd !== 'sync-library') continue;
    chrome.tabs.query({ url: YANDEX_TAB_URLS }, (tabs) => {
      if (chrome.runtime.lastError || !Array.isArray(tabs)) return;
      for (const tab of tabs) {
        if (typeof tab.id !== 'number') continue;
        chrome.tabs.sendMessage(tab.id, { type: 'VINYL_SYNC_LIBRARY' }, () => {
          void chrome.runtime.lastError;
        });
      }
    });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'state' && sender.tab) {
    const client = `tab${sender.tab.id}:${sender.frameId || 0}`;
    postJson('/media', { ...msg.payload, client })
      .then((j) => {
        const commands = Array.isArray(j.commands) ? j.commands : [];
        dispatchCommands(commands);
        sendResponse({ commands });
      })
      .catch(() => sendResponse({ commands: [] })); // desktop app is not running
    return true; // async response
  }

  if (msg && msg.type === 'yandex-library' && msg.payload) {
    postJson('/library', msg.payload)
      .then((j) => sendResponse({ ok: true, updatedAt: j.updatedAt }))
      .catch(() => sendResponse({ ok: false }));
    return true; // async response
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  postJson('/media', { client: `tab${tabId}:0`, state: 'closed' }).catch(() => {});
});

// lets the widget show "extension connected" even when nothing is playing
chrome.alarms.create('ping', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => fetch(BASE + '/ping?client=bg').catch(() => {}));
chrome.runtime.onInstalled.addListener(() => fetch(BASE + '/ping?client=bg').catch(() => {}));
chrome.runtime.onStartup.addListener(() => fetch(BASE + '/ping?client=bg').catch(() => {}));