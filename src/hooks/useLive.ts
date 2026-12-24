import { useEffect, useMemo, useRef, useState } from 'react';
import type { LiveSession } from '../types';

export const bridge = typeof window !== 'undefined' ? window.vinylBridge : undefined;

/**
 * Receives media sessions from the desktop shell (Windows SMTC + browser extension)
 * and chooses which one drives the turntable.
 *
 * mode: 'auto'  – follow a "sticky" session; only switch when it stops and another one is playing
 *       'local' – ignore external sessions
 *       <id>    – manually pinned session
 */
export function useLive(mode: string, localPlaying: boolean) {
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [sticky, setSticky] = useState<string | null>(null);
  const thumbs = useRef(new Map<string, { tid: string; url: string }>());

  useEffect(() => {
    if (!bridge) return;
    return bridge.onSessions(({ sessions: list }) => {
      const now = performance.now();
      setSessions(
        list.map((s) => {
          if (s.thumb) thumbs.current.set(s.id, { tid: s.thumbId ?? '', url: s.thumb });
          const t = thumbs.current.get(s.id);
          return {
            ...s,
            thumb: t && t.tid === (s.thumbId ?? '') ? t.url : undefined,
            receivedAt: now,
          } as LiveSession;
        }),
      );
    });
  }, []);

  useEffect(() => {
    if (mode !== 'auto') return;
    setSticky((prev) => {
      const cur = sessions.find((s) => s.id === prev);
      if (cur && cur.status === 'playing') return prev;
      const playing = sessions.find((s) => s.status === 'playing');
      if (playing) return playing.id;
      if (cur) return prev;
      return sessions[0]?.id ?? null;
    });
  }, [sessions, mode]);

  const active = useMemo(() => {
    if (mode === 'local') return null;
    if (mode === 'auto') {
      if (localPlaying) return null;
      return sessions.find((s) => s.id === sticky) ?? null;
    }
    return sessions.find((s) => s.id === mode) ?? null;
  }, [sessions, sticky, mode, localPlaying]);

  return { sessions, active };
}

export function livePosition(s: LiveSession): number {
  if (s.status !== 'playing') return s.position;
  const p = s.position + (performance.now() - s.receivedAt) / 1000;
  return s.duration > 0 ? Math.min(p, s.duration) : p;
}
