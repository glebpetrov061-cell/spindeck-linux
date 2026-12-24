'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const { EventEmitter } = require('events');
const WebSocket = require('ws');

const CDP_PORT = 9222;
const CLIENT_ID = 'yandex-desktop-app';

function findYandexExe() {
  const local = process.env.LOCALAPPDATA || '';
  const candidates = [
    path.join(local, 'Programs', 'YandexMusic', 'Яндекс Музыка.exe'),
    path.join(local, 'Programs', 'YandexMusic', 'YandexMusic.exe'),
    path.join(local, 'Yandex', 'YandexMusic', 'Яндекс Музыка.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/* Выражение для чтения состояния плеера напрямую через CDP (без fetch и блокировок CSP) */
const READ_STATE_EXPR = `(() => {
  const ms = navigator.mediaSession;
  const md = ms && ms.metadata;
  const els = Array.from(document.querySelectorAll('video,audio'));
  const media =
    els.find((e) => !e.paused && !e.ended && e.readyState > 1 && isFinite(e.duration) && e.duration > 0) ||
    els.find((e) => isFinite(e.duration) && e.duration > 0) ||
    els[0] ||
    null;
  const mediaPlaying = !!media && !media.paused && !media.ended;

  const likeBtn = document.querySelector('button[data-test-id="LIKE_BUTTON"]');
  const dislikeBtn = document.querySelector('button[data-test-id="DISLIKE_BUTTON"]');
  const nextBtn = document.querySelector('button[data-test-id="NEXT_TRACK_BUTTON"]');
  const prevBtn = document.querySelector('button[data-test-id="PREVIOUS_TRACK_BUTTON"]');

  const isPressed = (btn) =>
    !!btn &&
    (btn.getAttribute('aria-pressed') === 'true' ||
      btn.getAttribute('aria-checked') === 'true' ||
      btn.querySelector('[aria-pressed="true"]') !== null);

  let artwork = '';
  if (md && md.artwork && md.artwork.length) {
    const list = Array.from(md.artwork);
    const size = (a) => parseInt(String(a.sizes || '0').split('x')[0], 10) || 0;
    list.sort((a, b) => size(b) - size(a));
    artwork = list[0].src || '';
  }

  let state = 'none';
  if (md && md.title) {
    state = media ? (mediaPlaying ? 'playing' : 'paused') : ms.playbackState === 'playing' ? 'playing' : 'paused';
    if (!media && ms.playbackState === 'none') state = 'none';
  }

  return JSON.stringify({
    client: '${CLIENT_ID}',
    host: 'desktop.music.yandex.ru',
    state,
    title: (md && md.title) || '',
    artist: (md && md.artist) || '',
    album: (md && md.album) || '',
    artwork,
    position: media && isFinite(media.currentTime) ? media.currentTime : 0,
    duration: media && isFinite(media.duration) ? media.duration : 0,
    canNext: !!nextBtn,
    canPrev: !!prevBtn,
    canLike: !!likeBtn,
    canDislike: !!dislikeBtn,
    liked: isPressed(likeBtn),
    disliked: isPressed(dislikeBtn),
  });
})()`;

/* Выражение для выполнения команды управления плеером */
function buildCmdExpr(cmd, value) {
  return `(() => {
    const cmd = ${JSON.stringify(cmd)};
    const value = ${JSON.stringify(value ?? null)};
    const els = Array.from(document.querySelectorAll('video,audio'));
    const media =
      els.find((e) => !e.paused && !e.ended && e.readyState > 1 && isFinite(e.duration) && e.duration > 0) ||
      els.find((e) => isFinite(e.duration) && e.duration > 0) ||
      els[0] ||
      null;

    const nextBtn = document.querySelector('button[data-test-id="NEXT_TRACK_BUTTON"]');
    const prevBtn = document.querySelector('button[data-test-id="PREVIOUS_TRACK_BUTTON"]');
    const likeBtn = document.querySelector('button[data-test-id="LIKE_BUTTON"]');
    const dislikeBtn = document.querySelector('button[data-test-id="DISLIKE_BUTTON"]');
    const playerBox = nextBtn ? nextBtn.parentElement : document;
    const playBtn =
      playerBox.querySelector('button[data-test-id="PAUSE_BUTTON"]') ||
      playerBox.querySelector('button[data-test-id="PLAY_BUTTON"]') ||
      Array.from(document.querySelectorAll('button[data-test-id="PAUSE_BUTTON"], button[data-test-id="PLAY_BUTTON"]')).pop() ||
      null;

    const clickBtn = (btn) => {
      if (!btn) return;
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      btn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      btn.click();
      btn.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      btn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    };

    if (cmd === 'toggle' || cmd === 'play' || cmd === 'pause') {
      clickBtn(playBtn);
    } else if (cmd === 'next') {
      clickBtn(nextBtn);
    } else if (cmd === 'prev') {
      clickBtn(prevBtn);
    } else if (cmd === 'like') {
      clickBtn(likeBtn);
    } else if (cmd === 'dislike') {
      clickBtn(dislikeBtn);
    } else if (cmd === 'seek' && media && typeof value === 'number' && isFinite(value)) {
      const maxDur = isFinite(media.duration) && media.duration > 0 ? media.duration : value;
      const target = Math.min(Math.max(0, value), maxDur);
      if (typeof media.fastSeek === 'function') {
        try {
          media.fastSeek(target);
          return 'fastSeek';
        } catch {}
      }
      media.currentTime = target;
      return 'currentTime';
    }
    return null;
  })()`;
}

class YandexAppBridge extends EventEmitter {
  constructor(extPort = 41735) {
    super();
    this.extPort = extPort;
    this.ws = null;
    this.targetId = null;
    this.connected = false;
    this.pollTimer = null;
    this.syncTimer = null;
    this.msgId = 10;
  }

  start() {
    this.pollTimer = setInterval(() => this.poll(), 3000);
    this.syncTimer = setInterval(() => this.requestState(), 1000);
    this.poll();
  }

  stop() {
    clearInterval(this.pollTimer);
    clearInterval(this.syncTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }

  setConnected(v) {
    if (this.connected !== v) {
      this.connected = v;
      this.emit('status', v);
    }
  }

  fetchTargets() {
    return new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${CDP_PORT}/json/list`, { timeout: 1200 }, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve([]);
          }
        });
      });
      req.on('error', () => resolve([]));
      req.on('timeout', () => {
        req.destroy();
        resolve([]);
      });
    });
  }

  async poll() {
    const targets = await this.fetchTargets();
    const page = targets.find(
      (t) =>
        t.type === 'page' &&
        t.webSocketDebuggerUrl &&
        (/music\.yandex|yandex/i.test(t.url || '') || /яндекс музыка|yandex music/i.test(t.title || '')),
    );

    if (!page) {
      if (this.ws) {
        try {
          this.ws.close();
        } catch {}
        this.ws = null;
        this.targetId = null;
      }
      this.setConnected(false);
      return;
    }

    if (this.ws && this.targetId === page.id && this.ws.readyState === 1) {
      return;
    }

    this.connect(page);
  }

  connect(page) {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }
    this.targetId = page.id;
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      this.setConnected(true);
      this.requestState();
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.id === 1 && msg.result?.result?.value) {
          this.forwardToExtensionServer(msg.result.result.value);
        }
      } catch {}
    });

    ws.addEventListener('close', () => {
      if (this.ws === ws) {
        this.ws = null;
        this.targetId = null;
        this.setConnected(false);
      }
    });

    ws.addEventListener('error', () => {});
  }

  requestState() {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: {
            expression: READ_STATE_EXPR,
            returnByValue: true,
          },
        }),
      );
    } catch {}
  }

  sendCommand(cmd, value) {
    if (!this.ws || this.ws.readyState !== 1) return;
    try {
      this.ws.send(
        JSON.stringify({
          id: this.msgId++,
          method: 'Runtime.evaluate',
          params: {
            expression: buildCmdExpr(cmd, value),
            returnByValue: true,
          },
        }),
      );
      setTimeout(() => this.requestState(), 200);
      if (cmd === 'seek') {
        setTimeout(() => this.requestState(), 750);
      }
    } catch {}
  }

  forwardToExtensionServer(jsonPayload) {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: this.extPort,
        path: '/media',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(jsonPayload),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const data = JSON.parse(raw);
            if (data && Array.isArray(data.commands)) {
              for (const c of data.commands) {
                this.sendCommand(c.cmd, c.value);
              }
            }
          } catch {}
        });
      },
    );
    req.on('error', () => {});
    req.write(jsonPayload);
    req.end();
  }

  launchWithSync() {
    const exe = findYandexExe();
    if (!exe) return { ok: false, reason: 'not-found' };

    const startProc = () => {
      const child = spawn(exe, [`--remote-debugging-port=${CDP_PORT}`], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      setTimeout(() => this.poll(), 2500);
    };

    if (!this.connected) {
      execFile('taskkill', ['/IM', path.basename(exe), '/F'], () => {
        setTimeout(startProc, 600);
      });
    } else {
      startProc();
    }
    return { ok: true, exe };
  }
}

module.exports = { YandexAppBridge, CLIENT_ID };