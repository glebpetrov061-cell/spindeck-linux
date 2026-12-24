import { useCallback, useEffect, useState } from 'react';
import type { YandexLibrarySnapshot } from '../types';

const EXT_LIBRARY_URL = 'http://127.0.0.1:41735/library';

export function useYandexLibrary() {
  const [library, setLibrary] = useState<YandexLibrarySnapshot | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const bridge = window.vinylBridge;

    if (bridge?.getYandexLibrary) {
      void bridge.getYandexLibrary().then((snap) => {
        if (!cancelled && snap) setLibrary(snap);
      });
    } else {
      void fetch(EXT_LIBRARY_URL)
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { ok?: boolean; library?: YandexLibrarySnapshot | null } | null) => {
          if (!cancelled && data?.library) setLibrary(data.library);
        })
        .catch(() => {});
    }

    const unsub = bridge?.onYandexLibrary?.((snap) => {
      if (!cancelled) {
        setLibrary(snap);
        setSyncing(false);
      }
    });

    return () => {
      cancelled = true;
      unsub?.();
    };
  }, []);

  const refresh = useCallback(async () => {
    const bridge = window.vinylBridge;
    if (!bridge?.refreshYandexLibrary) return false;
    setSyncing(true);
    try {
      const res = await bridge.refreshYandexLibrary();
      window.setTimeout(() => setSyncing(false), 8000);
      return !!res?.ok;
    } catch {
      setSyncing(false);
      return false;
    }
  }, []);

  return { library, syncing, refresh };
}