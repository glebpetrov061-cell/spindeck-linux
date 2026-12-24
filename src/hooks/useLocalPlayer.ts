import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** Wrapper over a single HTMLAudioElement used for the user's own collection. */
export function useLocalPlayer(volume: number, onEnded: () => void) {
  const ref = useRef<HTMLAudioElement | null>(null);
  if (!ref.current && typeof Audio !== 'undefined') {
    ref.current = new Audio();
    ref.current.preload = 'auto';
  }
  const audio = ref.current!;
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const endedRef = useRef(onEnded);
  endedRef.current = onEnded;

  useEffect(() => {
    const a = audio;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnd = () => endedRef.current();
    const onDur = () => setDuration(isFinite(a.duration) ? a.duration : 0);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onEnd);
    a.addEventListener('loadedmetadata', onDur);
    a.addEventListener('durationchange', onDur);
    return () => {
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onEnd);
      a.removeEventListener('loadedmetadata', onDur);
      a.removeEventListener('durationchange', onDur);
    };
  }, [audio]);

  useEffect(() => {
    audio.volume = Math.max(0, Math.min(1, volume));
  }, [audio, volume]);

  const load = useCallback(
    (url: string | null) => {
      audio.pause();
      if (url) {
        audio.src = url;
        audio.load();
      } else {
        audio.removeAttribute('src');
        audio.load();
      }
      setDuration(0);
    },
    [audio],
  );
  const play = useCallback(() => audio.play().catch(() => undefined), [audio]);
  const pause = useCallback(() => audio.pause(), [audio]);
  const seek = useCallback(
    (t: number) => {
      if (isFinite(t)) audio.currentTime = t;
    },
    [audio],
  );
  const position = useCallback(() => audio.currentTime || 0, [audio]);

  return useMemo(
    () => ({ playing, duration, load, play, pause, seek, position }),
    [playing, duration, load, play, pause, seek, position],
  );
}
