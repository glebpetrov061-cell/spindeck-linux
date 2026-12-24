import { useCallback, useState } from 'react';
import type { HistoryEntry, Settings } from '../types';

const KEY = 'vinyl.settings';
const HKEY = 'vinyl.history';

const defaults: Settings = {
  history: true,
  onlineCovers: true,
  volume: 0.8,
  spinSpeed: 1,
  sourceMode: 'auto',
  lastTrackId: null,
};

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings>;
    const spinSpeed =
      typeof raw.spinSpeed === 'number' && Number.isFinite(raw.spinSpeed) && raw.spinSpeed > 0
        ? raw.spinSpeed
        : defaults.spinSpeed;
    return { ...defaults, ...raw, spinSpeed };
  } catch {
    return defaults;
  }
}

export function useSettings() {
  const [s, setS] = useState<Settings>(loadSettings);
  const update = useCallback((p: Partial<Settings>) => {
    setS((prev) => {
      const n = { ...prev, ...p };
      try {
        localStorage.setItem(KEY, JSON.stringify(n));
      } catch {
        /* quota */
      }
      return n;
    });
  }, []);
  return [s, update] as const;
}

export function useHistory() {
  const [list, setList] = useState<HistoryEntry[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(HKEY) || '[]');
    } catch {
      return [];
    }
  });
  const persist = (l: HistoryEntry[]) => {
    try {
      localStorage.setItem(HKEY, JSON.stringify(l));
    } catch {
      /* quota */
    }
    return l;
  };
  const add = useCallback((e: HistoryEntry) => {
    setList((prev) => persist([e, ...prev].slice(0, 100)));
  }, []);
  const patchThumb = useCallback((id: string, thumb: string) => {
    setList((prev) => persist(prev.map((x) => (x.id === id ? { ...x, thumb } : x))));
  }, []);
  const clear = useCallback(() => setList(persist([])), []);
  return { list, add, patchThumb, clear };
}