import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../lib/db';
import { makePlaceholder } from '../lib/covers';
import { DEMOS, demoAudioUrl, demoCoverBlob, demoDuration } from '../lib/demo';
import { readDuration, readFileMeta } from '../lib/id3';
import { uid } from '../lib/format';
import type { StoredTrack, Track } from '../types';

export interface TrackPatch {
  title?: string;
  artist?: string;
  album?: string;
  /** File = new cover, null = remove cover, undefined = keep */
  cover?: File | null;
  liked?: boolean;
  disliked?: boolean;
}

export function useLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [ready, setReady] = useState(false);
  const coverUrls = useRef(new Map<string, string>());
  const audioUrls = useRef(new Map<string, string>());
  const stored = useRef(new Map<string, StoredTrack>());

  const toTrack = useCallback((s: StoredTrack): Track => {
    const old = coverUrls.current.get(s.id);
    if (old) URL.revokeObjectURL(old);
    let coverUrl: string;
    if (s.cover) {
      coverUrl = URL.createObjectURL(s.cover);
      coverUrls.current.set(s.id, coverUrl);
    } else {
      coverUrls.current.delete(s.id);
      coverUrl = makePlaceholder(s.title, s.artist);
    }
    return {
      id: s.id,
      title: s.title,
      artist: s.artist || 'Неизвестный исполнитель',
      album: s.album,
      coverUrl,
      hasCover: !!s.cover,
      demo: s.demo,
      duration: s.duration ?? 0,
      addedAt: s.addedAt,
      liked: !!s.liked,
      disliked: !!s.disliked,
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      let all: StoredTrack[] = [];
      try {
        all = await db.all<StoredTrack>('tracks');
        if (!all.length && !localStorage.getItem('vinyl.seeded')) {
          for (let i = 0; i < DEMOS.length; i++) {
            const d = DEMOS[i];
            const rec: StoredTrack = {
              id: `demo-${i}`,
              title: d.title,
              artist: d.artist,
              album: d.album,
              cover: await demoCoverBlob(i),
              audio: null,
              demo: i,
              duration: demoDuration(i),
              addedAt: Date.now() + i,
            };
            await db.put('tracks', rec);
            all.push(rec);
          }
          localStorage.setItem('vinyl.seeded', '1');
        }
      } catch (e) {
        console.warn('IndexedDB unavailable', e);
      }
      if (!alive) return;
      all.sort((a, b) => a.addedAt - b.addedAt);
      all.forEach((s) => stored.current.set(s.id, s));
      setTracks(all.map(toTrack));
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [toTrack]);

  const addFiles = useCallback(
    async (files: File[]): Promise<string[]> => {
      const ids: string[] = [];
      const added: Track[] = [];
      for (const f of files) {
        if (!f.type.startsWith('audio/') && !/\.(mp3|flac|wav|ogg|oga|m4a|aac|opus|wma|webm)$/i.test(f.name)) continue;
        const meta = await readFileMeta(f);
        const rec: StoredTrack = {
          id: uid(),
          title: meta.title || f.name,
          artist: meta.artist,
          album: meta.album,
          cover: meta.cover,
          audio: f,
          duration: await readDuration(f),
          addedAt: Date.now(),
        };
        await db.put('tracks', rec);
        stored.current.set(rec.id, rec);
        ids.push(rec.id);
        added.push(toTrack(rec));
      }
      if (added.length) setTracks((t) => [...t, ...added]);
      return ids;
    },
    [toTrack],
  );

  const update = useCallback(
    async (id: string, p: TrackPatch) => {
      const cur = stored.current.get(id);
      if (!cur) return;
      const next: StoredTrack = {
        ...cur,
        title: p.title !== undefined ? p.title.trim() || cur.title : cur.title,
        artist: p.artist !== undefined ? p.artist.trim() : cur.artist,
        album: p.album !== undefined ? p.album.trim() : cur.album,
        cover: p.cover === undefined ? cur.cover : p.cover,
        liked: p.liked !== undefined ? p.liked : cur.liked,
        disliked: p.disliked !== undefined ? p.disliked : cur.disliked,
      };
      await db.put('tracks', next);
      stored.current.set(id, next);
      const t = toTrack(next);
      setTracks((all) => all.map((x) => (x.id === id ? t : x)));
    },
    [toTrack],
  );

  const remove = useCallback(async (id: string) => {
    await db.del('tracks', id);
    stored.current.delete(id);
    const cu = coverUrls.current.get(id);
    if (cu) URL.revokeObjectURL(cu);
    coverUrls.current.delete(id);
    const au = audioUrls.current.get(id);
    if (au) URL.revokeObjectURL(au);
    audioUrls.current.delete(id);
    setTracks((all) => all.filter((x) => x.id !== id));
  }, []);

  const audioUrl = useCallback((t: Track): string | null => {
    if (t.demo !== undefined) return demoAudioUrl(t.demo);
    let u = audioUrls.current.get(t.id);
    if (!u) {
      const s = stored.current.get(t.id);
      if (!s?.audio) return null;
      u = URL.createObjectURL(s.audio);
      audioUrls.current.set(t.id, u);
    }
    return u;
  }, []);

  return { tracks, ready, addFiles, update, remove, audioUrl };
}
