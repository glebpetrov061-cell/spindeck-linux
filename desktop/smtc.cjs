'use strict';
// Node side of the Windows SMTC bridge: runs smtc-monitor.ps1 and normalises its output.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const path = require('path');

const APP_NAMES = [
  [/spotify/i, 'Spotify'],
  [/yandex.*music|yandexmusic|music\.yandex/i, 'Яндекс Музыка'],
  [/yandex/i, 'Яндекс Браузер'],
  [/vk.*(music|музык)|vkmusic|vkontakte|vk\.com/i, 'VK Музыка'],
  [/msedge|edge/i, 'Microsoft Edge'],
  [/chrome/i, 'Google Chrome'],
  [/firefox/i, 'Firefox'],
  [/brave/i, 'Brave'],
  [/opera/i, 'Opera'],
  [/vivaldi/i, 'Vivaldi'],
  [/zunemusic|mediaplayer|groove/i, 'Медиаплеер Windows'],
  [/itunes|applemusic/i, 'Apple Music'],
  [/aimp/i, 'AIMP'],
  [/foobar/i, 'foobar2000'],
  [/vlc/i, 'VLC'],
  [/telegram/i, 'Telegram'],
  [/deezer/i, 'Deezer'],
  [/tidal/i, 'TIDAL'],
  [/soundcloud/i, 'SoundCloud'],
];

function prettyApp(id) {
  for (const [re, name] of APP_NAMES) if (re.test(id)) return name;
  return String(id).replace(/\.exe$/i, '').split(/[!\\/]/).pop() || id;
}

class SmtcMonitor extends EventEmitter {
  constructor() {
    super();
    this.status = process.platform === 'win32' ? 'starting' : 'unavailable';
    this.sessions = [];
    this.currentId = '';
    this.proc = null;
    this.buf = '';
    this.failures = 0;
    this.thumbs = new Map();
    this.stopped = false;
  }

  start() {
    if (process.platform !== 'win32' || this.stopped) return;
    const script = path.join(__dirname, 'smtc-monitor.ps1');
    const p = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    this.proc = p;
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (line) this.handle(line);
      }
    });
    p.stderr.on('data', () => {});
    p.stdin.on('error', () => {});
    p.on('exit', () => {
      this.proc = null;
      if (this.stopped) return;
      this.sessions = [];
      this.failures++;
      if (this.failures >= 4) {
        this.setStatus('unavailable');
      } else {
        this.setStatus('starting');
        setTimeout(() => this.start(), 2000 * this.failures);
      }
      this.emit('update');
    });
  }

  setStatus(s) {
    if (this.status !== s) {
      this.status = s;
      this.emit('status');
    }
  }

  handle(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.type !== 'sessions') return;
    this.failures = 0;
    this.setStatus('running');
    this.currentId = msg.current || '';
    const list = [];
    for (const s of msg.sessions || []) {
      if (s.thumb) this.thumbs.set(s.id, { tid: s.thumbId, thumb: s.thumb });
      const t = this.thumbs.get(s.id);
      const hasThumb = t && s.thumbId && t.tid === s.thumbId;
      if (!s.title && s.status !== 'playing') continue;
      list.push({
        id: s.id,
        origin: 'smtc',
        appName: prettyApp(s.id),
        title: s.title || '',
        artist: s.artist || '',
        album: s.album || '',
        status: s.status,
        position: s.pos || 0,
        duration: s.dur || 0,
        thumb: hasThumb ? t.thumb : undefined,
        thumbId: hasThumb ? String(t.tid) : '',
        canNext: !!s.next,
        canPrev: !!s.prev,
        canSeek: !!s.seek && (s.dur || 0) > 0,
      });
    }
    this.sessions = list;
    this.emit('update');
  }

  send(cmd) {
    if (this.proc && this.proc.stdin.writable) this.proc.stdin.write(JSON.stringify(cmd) + '\n');
  }

  stop() {
    this.stopped = true;
    if (this.proc) {
      try {
        this.proc.stdin.end();
        this.proc.kill();
      } catch {}
    }
  }
}

module.exports = { SmtcMonitor };
