// Small ID3v2 reader (MP3): title, artist, album and embedded cover.
// Other formats fall back to filename parsing.

export interface FileMeta {
  title: string;
  artist: string;
  album: string;
  cover: Blob | null;
}

function decode(bytes: Uint8Array, enc: number): string {
  try {
    if (enc === 0) return new TextDecoder('windows-1251').decode(bytes);
    if (enc === 1) {
      const le = !(bytes[0] === 0xfe && bytes[1] === 0xff);
      return new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(bytes.subarray(2));
    }
    if (enc === 2) return new TextDecoder('utf-16be').decode(bytes);
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

const clean = (s: string) => s.replace(/\0/g, '').trim();

function syncsafe(b: Uint8Array, o: number) {
  return (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
}

function parseApic(data: Uint8Array, v22: boolean): Blob | null {
  const enc = data[0];
  let p = 1;
  let mime: string;
  if (v22) {
    const f = String.fromCharCode(...data.subarray(1, 4)).toLowerCase();
    mime = f === 'png' ? 'image/png' : 'image/jpeg';
    p = 4;
  } else {
    let e = p;
    while (e < data.length && data[e] !== 0) e++;
    mime = String.fromCharCode(...data.subarray(p, e)) || 'image/jpeg';
    if (!mime.includes('/')) mime = 'image/' + mime;
    p = e + 1;
  }
  p += 1; // picture type
  // description, terminated according to encoding
  if (enc === 1 || enc === 2) {
    while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2;
    p += 2;
  } else {
    while (p < data.length && data[p] !== 0) p++;
    p += 1;
  }
  if (p >= data.length) return null;
  return new Blob([data.slice(p)], { type: mime });
}

export function parseFilename(name: string): { title: string; artist: string } {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.split(/\s[-–—]\s/);
  if (m.length >= 2) return { artist: m[0].trim(), title: m.slice(1).join(' - ').trim() };
  return { title: base, artist: '' };
}

export async function readFileMeta(file: File): Promise<FileMeta> {
  const fallback = parseFilename(file.name);
  const out: FileMeta = { title: fallback.title, artist: fallback.artist, album: '', cover: null };
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (String.fromCharCode(head[0], head[1], head[2]) !== 'ID3') return out;
    const ver = head[3];
    const size = syncsafe(head, 6);
    const buf = new Uint8Array(await file.slice(0, Math.min(size + 10, 12 * 1024 * 1024)).arrayBuffer());
    let p = 10;
    const hdr = ver === 2 ? 6 : 10;
    while (p + hdr < buf.length) {
      let id: string;
      let len: number;
      if (ver === 2) {
        id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2]);
        len = (buf[p + 3] << 16) | (buf[p + 4] << 8) | buf[p + 5];
      } else {
        id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
        len = ver === 4 ? syncsafe(buf, p + 4) : ((buf[p + 4] << 24) | (buf[p + 5] << 16) | (buf[p + 6] << 8) | buf[p + 7]) >>> 0;
      }
      if (!/^[A-Z0-9]{3,4}$/.test(id) || len <= 0 || p + hdr + len > buf.length) break;
      const data = buf.subarray(p + hdr, p + hdr + len);
      const text = () => clean(decode(data.subarray(1), data[0]));
      if (id === 'TIT2' || id === 'TT2') out.title = text() || out.title;
      else if (id === 'TPE1' || id === 'TP1') out.artist = text() || out.artist;
      else if (id === 'TALB' || id === 'TAL') out.album = text();
      else if ((id === 'APIC' || id === 'PIC') && !out.cover) out.cover = parseApic(data, ver === 2);
      p += hdr + len;
    }
  } catch {
    /* use filename fallback */
  }
  return out;
}

export function readDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio();
    const url = URL.createObjectURL(file);
    const done = (v: number) => {
      URL.revokeObjectURL(url);
      resolve(isFinite(v) ? v : 0);
    };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    setTimeout(() => done(0), 4000);
    a.src = url;
  });
}
