import { db } from './db';

/* ---------- text normalisation ---------- */

const NOISE =
  /\b(official|video|music video|audio|lyrics?|lyric video|hd|hq|4k|remaster(ed)?( \d{4})?|clip|visuali[sz]er|explicit|topic|караоке|клип|официальн\w+)\b/gi;

export function norm(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\.?.*$/i, ' ')
    .replace(NOISE, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** If a source provides only "Artist - Title" in the title field, split it. */
export function splitMeta(title: string, artist: string): { title: string; artist: string } {
  const t = title.trim();
  const a = artist.trim();
  if (!a) {
    const m = t.split(/\s[-–—]\s/);
    if (m.length >= 2) return { artist: m[0].trim(), title: m.slice(1).join(' - ').trim() };
  }
  return { title: t, artist: a };
}

export function coverKey(artist: string, title: string): string {
  const m = splitMeta(title, artist);
  return `${norm(m.artist)}|${norm(m.title)}`;
}

function similar(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const ta = new Set(a.split(' ').filter((w) => w.length > 1));
  const tb = b.split(' ').filter((w) => w.length > 1);
  if (!tb.length || !ta.size) return false;
  const hit = tb.filter((w) => ta.has(w)).length;
  return hit / Math.max(ta.size, tb.length) >= 0.6;
}

/* ---------- placeholder art ---------- */

const placeholderCache = new Map<string, string>();

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Tasteful default sleeve used when no real cover could be found. */
export function makePlaceholder(title: string, artist: string): string {
  const k = `${artist}|${title}`;
  const hit = placeholderCache.get(k);
  if (hit) return hit;
  const h = hash(k || 'vinyl');
  const hue = h % 360;
  const c = document.createElement('canvas');
  c.width = c.height = 400;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, 400, 400);
  bg.addColorStop(0, `hsl(${hue} 38% 24%)`);
  bg.addColorStop(1, `hsl(${(hue + 40) % 360} 45% 9%)`);
  g.fillStyle = bg;
  g.fillRect(0, 0, 400, 400);
  g.strokeStyle = 'rgba(255,255,255,0.07)';
  g.lineWidth = 1.2;
  for (let r = 40; r < 330; r += 14) {
    g.beginPath();
    g.arc(260, 250, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = `hsl(${hue} 55% 62% / 0.9)`;
  g.beginPath();
  g.arc(260, 250, 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#0c0c0e';
  g.beginPath();
  g.arc(260, 250, 5, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.88)';
  g.font = '600 26px system-ui, sans-serif';
  g.textBaseline = 'alphabetic';
  const t = (title || 'Без названия').slice(0, 22);
  g.fillText(t, 28, 330);
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.font = '400 17px system-ui, sans-serif';
  g.fillText((artist || 'Неизвестный исполнитель').slice(0, 30), 28, 360);
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = '300 60px system-ui, sans-serif';
  g.fillText('♪', 28, 88);
  const url = c.toDataURL('image/jpeg', 0.88);
  placeholderCache.set(k, url);
  return url;
}

/* ---------- helpers ---------- */

async function fetchWithTimeout(url: string, ms = 6500): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('img'));
    img.src = src;
  });
}

async function isSquareish(src: string): Promise<boolean> {
  try {
    const img = await loadImage(src);
    const r = img.naturalWidth / img.naturalHeight;
    return r > 0.9 && r < 1.1;
  } catch {
    return false;
  }
}

/* ---------- cache ---------- */

interface CoverRecord {
  key: string;
  blob?: Blob;
  url?: string;
  source: string;
  at: number;
  miss?: boolean;
}

const MISS_TTL = 6 * 3600 * 1000;
const memory = new Map<string, string>();

async function cacheGet(key: string): Promise<CoverRecord | undefined> {
  try {
    return await db.get<CoverRecord>('covers', key);
  } catch {
    return undefined;
  }
}

async function cachePut(rec: CoverRecord) {
  try {
    await db.put('covers', rec);
    const all = await db.all<CoverRecord>('covers');
    if (all.length > 400) {
      all.sort((a, b) => a.at - b.at);
      for (const r of all.slice(0, all.length - 350)) await db.del('covers', r.key);
    }
  } catch {
    /* cache is best-effort */
  }
}

export async function clearCoverCache() {
  memory.clear();
  await db.clear('covers');
}

async function toBlobUrl(src: string): Promise<{ blob?: Blob; url: string }> {
  if (src.startsWith('blob:')) return { url: src };
  try {
    const r = await fetchWithTimeout(src);
    if (!r.ok) throw new Error(String(r.status));
    const blob = await r.blob();
    if (!blob.type.startsWith('image/') || blob.size < 500) throw new Error('not an image');
    return { blob, url: URL.createObjectURL(blob) };
  } catch {
    // CORS blocked: we can still show the image by URL but cannot cache the bytes
    return { url: src };
  }
}

/* ---------- online databases ---------- */

async function fromItunes(title: string, artist: string): Promise<string | null> {
  const term = encodeURIComponent(`${artist} ${title}`.trim());
  const r = await fetchWithTimeout(`https://itunes.apple.com/search?term=${term}&media=music&entity=song&limit=10`);
  if (!r.ok) return null;
  const data = (await r.json()) as { results?: { trackName: string; artistName: string; artworkUrl100?: string }[] };
  const nt = norm(title);
  const na = norm(artist);
  for (const it of data.results ?? []) {
    if (!it.artworkUrl100) continue;
    if (!similar(norm(it.trackName), nt)) continue;
    if (na && !similar(norm(it.artistName), na)) continue;
    return it.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x600bb.');
  }
  return null;
}

async function fromMusicBrainz(title: string, artist: string): Promise<string | null> {
  const q = encodeURIComponent(`recording:"${title.replace(/"/g, '')}"${artist ? ` AND artist:"${artist.replace(/"/g, '')}"` : ''}`);
  const r = await fetchWithTimeout(`https://musicbrainz.org/ws/2/recording/?query=${q}&fmt=json&limit=6`);
  if (!r.ok) return null;
  const data = (await r.json()) as {
    recordings?: { title: string; 'artist-credit'?: { name: string }[]; releases?: { id: string }[] }[];
  };
  const nt = norm(title);
  const na = norm(artist);
  const ids: string[] = [];
  for (const rec of data.recordings ?? []) {
    if (!similar(norm(rec.title), nt)) continue;
    if (na && !(rec['artist-credit'] ?? []).some((c) => similar(norm(c.name), na))) continue;
    for (const rel of rec.releases ?? []) if (!ids.includes(rel.id)) ids.push(rel.id);
  }
  for (const id of ids.slice(0, 4)) {
    const url = `https://coverartarchive.org/release/${id}/front-500`;
    try {
      const res = await fetchWithTimeout(url, 7000);
      if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) return url;
    } catch {
      /* try next release */
    }
  }
  return null;
}

/* ---------- public API ---------- */

export interface CoverResult {
  url: string;
  source: 'cache' | 'source' | 'itunes' | 'musicbrainz' | 'placeholder';
}

export interface CoverQuery {
  title: string;
  artist: string;
  /** artwork supplied by the playback source (SMTC thumbnail, Media Session artwork) */
  art?: string | null;
  online: boolean;
}

const inflight = new Map<string, Promise<CoverResult>>();

export function resolveCover(q: CoverQuery): Promise<CoverResult> {
  const m = splitMeta(q.title, q.artist);
  const key = `${norm(m.artist)}|${norm(m.title)}`;
  const flightKey = `${key}#${q.art ? 1 : 0}#${q.online ? 1 : 0}`;
  const cur = inflight.get(flightKey);
  if (cur) return cur;
  const p = doResolve(key, m.title, m.artist, q).finally(() => inflight.delete(flightKey));
  inflight.set(flightKey, p);
  return p;
}

async function doResolve(key: string, title: string, artist: string, q: CoverQuery): Promise<CoverResult> {
  // 1. cache
  const mem = memory.get(key);
  if (mem) return { url: mem, source: 'cache' };
  const rec = await cacheGet(key);
  if (rec && !rec.miss) {
    const url = rec.blob ? URL.createObjectURL(rec.blob) : rec.url;
    if (url) {
      memory.set(key, url);
      return { url, source: 'cache' };
    }
  }

  const store = async (src: string, source: string): Promise<CoverResult> => {
    const { blob, url } = await toBlobUrl(src);
    memory.set(key, url);
    void cachePut({ key, blob, url: blob ? undefined : url, source, at: Date.now() });
    return { url, source: source as CoverResult['source'] };
  };

  // 2. the playback source itself
  let sourceArt: string | null = q.art || null;
  if (sourceArt) {
    const square = await isSquareish(sourceArt);
    if (square || !q.online) return store(sourceArt, 'source');
  }

  // 3. music databases (only when the user allows network lookups)
  const recentMiss = rec?.miss && Date.now() - rec.at < MISS_TTL;
  if (q.online && title && !recentMiss) {
    try {
      const it = await fromItunes(title, artist);
      if (it) return store(it, 'itunes');
    } catch {
      /* fall through */
    }
    try {
      const mb = await fromMusicBrainz(title, artist);
      if (mb) return store(mb, 'musicbrainz');
    } catch {
      /* fall through */
    }
    if (!sourceArt) void cachePut({ key, source: 'none', at: Date.now(), miss: true });
  }

  // 4. non-square artwork from the source is still a real cover — better than nothing
  if (sourceArt) return store(sourceArt, 'source');

  // 5. placeholder
  return { url: makePlaceholder(title, artist), source: 'placeholder' };
}

/** Tiny JPEG used by the listening history. */
export async function makeThumb(src: string, size = 72): Promise<string | undefined> {
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.75);
  } catch {
    return undefined;
  }
}
