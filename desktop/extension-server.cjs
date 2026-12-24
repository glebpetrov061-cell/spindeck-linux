'use strict';
// Local HTTP endpoint (127.0.0.1 only) that receives playback state and
// Yandex Music library snapshots from the browser extension, and hands queued
// control commands back to it.
const http = require('http');
const { EventEmitter } = require('events');

const PORT = 41735;
const EXPIRE_MS = 20000;
const MAX_BODY = 400 * 1024;
const MAX_LIBRARY_BODY = 2 * 1024 * 1024;

function siteLabel(hostRaw) {
  const h = String(hostRaw || '').replace(/^www\./, '');
  if (h === 'https://youtube.com') return 'YouTube Music';
  if (h.endsWith('youtube.com') || h === 'youtu.be') return 'YouTube';
  if (h === 'https://spotify.com') return 'Spotify (веб)';
  if (/(^|\.)music\.yandex\./.test(h) || /(^|\.)music\.yandex$/.test(h)) return 'Яндекс Музыка';
  if (h === 'desktop.music.yandex.ru') return 'Яндекс Музыка (приложение)';
  if (h === 'vk.com' || h.endsWith('.vk.com') || h === 'vkvideo.ru') return 'VK Музыка';
  if (h.endsWith('soundcloud.com')) return 'SoundCloud';
  if (h.endsWith('deezer.com')) return 'Deezer';
  if (h === 'https://apple.com') return 'Apple Music';
  if (h.endsWith('tidal.com')) return 'TIDAL';
  if (h.endsWith('bandcamp.com')) return 'Bandcamp';
  return h || 'Браузер';
}

const str = (v, n = 500) => (typeof v === 'string' ? v.slice(0, n) : '');
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
const safeUrl = (v) => (/^https?:\/\//.test(v || '') ? str(v, 2000) : undefined);

function normalizeLibrary(body) {
  const raw = body && typeof body === 'object' ? body : {};
  const likedIn = Array.isArray(raw.liked) ? raw.liked : [];
  const albumsIn = Array.isArray(raw.albums) ? raw.albums : [];
  const playlistsIn = Array.isArray(raw.playlists) ? raw.playlists : [];

  const liked = likedIn.slice(0, 1000).map((t, i) => ({
    id: str(t && t.id, 120) || `liked-${i}`,
    title: str(t && t.title, 240) || 'Без названия',
    artist: str(t && t.artist, 240) || 'Неизвестный исполнитель',
    album: str(t && t.album, 240) || undefined,
    duration: num(t && t.duration) || undefined,
    coverUrl: safeUrl(t && t.coverUrl),
    url: safeUrl(t && t.url),
  }));

  const albums = albumsIn.slice(0, 500).map((a, i) => ({
    id: str(a && a.id, 120) || `album-${i}`,
    title: str(a && a.title, 240) || 'Без названия',
    artist: str(a && a.artist, 240) || 'Неизвестный исполнитель',
    year: num(a && a.year) || undefined,
    trackCount: num(a && a.trackCount) || undefined,
    coverUrl: safeUrl(a && a.coverUrl),
    url: safeUrl(a && a.url),
  }));

  const playlists = playlistsIn.slice(0, 500).map((p, i) => ({
    id: str(p && p.id, 120) || `playlist-${i}`,
    title: str(p && p.title, 240) || 'Без названия',
    owner: str(p && p.owner, 240) || undefined,
    trackCount: num(p && p.trackCount) || undefined,
    coverUrl: safeUrl(p && p.coverUrl),
    url: safeUrl(p && p.url),
  }));

  return {
    updatedAt: Date.now(),
    source: str(raw.source, 120) || 'extension:yandex-music',
    liked,
    albums,
    playlists,
  };
}

class ExtensionServer extends EventEmitter {
  constructor() {
    super();
    this.clients = new Map();
    this.pings = new Map();
    this.queues = new Map();
    this.yandexLibrary = null;
    this.server = null;
    this.port = PORT;
  }

  start() {
    this.server = http.createServer((req, res) => this.onRequest(req, res));
    this.server.on('error', (e) => console.warn('[extension-server]', e.message));
    this.server.listen(PORT, '127.0.0.1');
  }

  cors(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  readJson(req, maxBytes) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      let aborted = false;
      req.on('data', (c) => {
        if (aborted) return;
        size += c.length;
        if (size > maxBytes) {
          aborted = true;
          req.destroy();
          reject(new Error('payload too large'));
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        if (aborted) return;
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', (err) => {
        if (!aborted) reject(err);
      });
    });
  }

  onRequest(req, res) {
    this.cors(res);
    const host = String(req.headers.host || '');
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/ping') {
      this.pings.set(url.searchParams.get('client') || 'bg', Date.now());
      this.emit('update');
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, app: 'vinyl-player' }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/media') {
      this.readJson(req, MAX_BODY)
        .then((body) => {
          const commands = this.ingest(body);
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, commands }));
        })
        .catch(() => {
          if (!res.headersSent) res.writeHead(400).end();
        });
      return;
    }
    if (req.method === 'GET' && url.pathname === '/library') {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ ok: true, library: this.yandexLibrary }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/library') {
      this.readJson(req, MAX_LIBRARY_BODY)
        .then((body) => {
          this.setLibrarySnapshot(body);
          res
            .writeHead(200, { 'Content-Type': 'application/json' })
            .end(JSON.stringify({ ok: true, updatedAt: this.yandexLibrary.updatedAt }));
        })
        .catch(() => {
          if (!res.headersSent) res.writeHead(400).end();
        });
      return;
    }
    res.writeHead(404).end();
  }

  ingest(b) {
    const client = str(b.client, 80);
    if (!client) throw new Error('no client');
    if (b.state === 'none' || b.state === 'closed') {
      if (this.clients.delete(client)) this.emit('update');
      this.queues.delete(client);
      return [];
    }
    const host = str(b.host, 120);
    const data = {
      id: 'ext:' + client,
      origin: 'extension',
      appName: siteLabel(host),
      title: str(b.title),
      artist: str(b.artist),
      album: str(b.album),
      status: b.state === 'playing' ? 'playing' : 'paused',
      position: num(b.position),
      duration: num(b.duration),
      thumb: safeUrl(b.artwork),
      canNext: !!b.canNext,
      canPrev: !!b.canPrev,
      canLike: !!b.canLike,
      canDislike: !!b.canDislike,
      liked: !!b.liked,
      disliked: !!b.disliked,
      canSeek: num(b.duration) > 0,
      weak: !!b.weak,
    };
    data.thumbId = data.thumb || '';
    const prev = this.clients.get(client);
    this.clients.set(client, { data, seen: Date.now() });
    if (
      !prev ||
      prev.data.title !== data.title ||
      prev.data.status !== data.status ||
      prev.data.liked !== data.liked ||
      prev.data.disliked !== data.disliked
    ) {
      this.emit('update');
    }
    const q = this.queues.get(client) || [];
    this.queues.delete(client);
    return q;
  }

  setLibrarySnapshot(raw) {
    this.yandexLibrary = normalizeLibrary(raw);
    this.emit('library', this.yandexLibrary);
  }

  loadCachedLibrary(snap) {
    if (!snap || typeof snap !== 'object') return;
    this.yandexLibrary = normalizeLibrary(snap);
    if (typeof snap.updatedAt === 'number' && Number.isFinite(snap.updatedAt)) {
      this.yandexLibrary.updatedAt = snap.updatedAt;
    }
  }

  librarySnapshot() {
    return this.yandexLibrary;
  }

  libraryUpdatedAt() {
    return this.yandexLibrary ? this.yandexLibrary.updatedAt : 0;
  }

  enqueue(id, cmd, value) {
    const client = String(id).replace(/^ext:/, '');
    const q = this.queues.get(client) || [];
    q.push({ cmd, value });
    this.queues.set(client, q.slice(-10));
  }

  requestLibrarySync() {
    this.prune();
    const targets = new Set();
    for (const [client, entry] of this.clients) {
      if (/yandex/i.test(entry.data.appName || '') || /yandex/i.test(client)) {
        targets.add(client);
      }
    }
    if (!targets.size) {
      for (const client of this.clients.keys()) targets.add(client);
      for (const client of this.pings.keys()) targets.add(client);
    }
    if (!targets.size) return false;
    for (const client of targets) {
      const q = this.queues.get(client) || [];
      if (!q.some((item) => item.cmd === 'sync-library')) {
        q.push({ cmd: 'sync-library' });
        this.queues.set(client, q.slice(-10));
      }
    }
    return true;
  }

  prune() {
    const now = Date.now();
    let changed = false;
    for (const [k, v] of this.clients) {
      if (now - v.seen > EXPIRE_MS) {
        this.clients.delete(k);
        changed = true;
      }
    }
    for (const [k, v] of this.pings) if (now - v > 90000) this.pings.delete(k);
    return changed;
  }

  sessions() {
    this.prune();
    return [...this.clients.values()].map((c) => ({ ...c.data }));
  }

  connectedCount() {
    this.prune();
    const ids = new Set([...this.clients.keys(), ...this.pings.keys()]);
    return ids.size;
  }

  stop() {
    if (this.server) this.server.close();
  }
}

module.exports = { ExtensionServer, PORT };