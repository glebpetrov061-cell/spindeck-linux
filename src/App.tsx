import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Turntable, { SCENE_H, type TurntableHandle } from './components/Turntable';
import { Transport, TopBar, type BinPhase } from './components/Controls';
import { CustomizePopover, type ThemePrefs } from './components/CustomizePopover';
import Panel, { PANEL_H, type TabId } from './components/Panel';
import { CollectionTab, HistoryTab, SettingsTab, SourcesTab } from './components/Tabs';
import TrackEditor from './components/TrackEditor';
import { useSettings, useHistory } from './hooks/useSettings';
import { useLibrary } from './hooks/useLibrary';
import { useLocalPlayer } from './hooks/useLocalPlayer';
import { bridge, livePosition, useLive } from './hooks/useLive';
import { useYandexLibrary } from './hooks/useYandexLibrary';
import { clearCoverCache, coverKey, makePlaceholder, makeThumb, resolveCover } from './lib/covers';
import { uid } from './lib/format';
import type { DeckItem, DesktopState, Track } from './types';

const WIDGET_W = 380;
const FEEDBACK_BOT_URL = 'https://t.me/SpinDeckfedbackbot?start=spindeck_1_1_3';

type HotkeyConfig = {
  like: string;
  dislike: string;
};

const DEFAULT_HOTKEYS: HotkeyConfig = {
  like: 'CommandOrControl+Alt+L',
  dislike: 'CommandOrControl+Alt+D',
};

function eventToAccelerator(e: KeyboardEvent): string | null {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return null;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  else if (key === 'ArrowUp') key = 'Up';
  else if (key === 'ArrowDown') key = 'Down';
  else if (key === 'ArrowLeft') key = 'Left';
  else if (key === 'ArrowRight') key = 'Right';

  parts.push(key);
  return parts.join('+');
}

function formatAccelerator(acc: string): string {
  if (!acc) return 'Не задано';
  return acc.replace(/CommandOrControl/g, 'Ctrl').replace(/\+/g, ' + ');
}

function HotkeySettings({
  hotkeys,
  onChange,
}: {
  hotkeys: HotkeyConfig;
  onChange: (next: HotkeyConfig) => void;
}) {
  const [recording, setRecording] = useState<'like' | 'dislike' | null>(null);

  useEffect(() => {
    if (!recording) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecording(null);
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        onChange({ ...hotkeys, [recording]: '' });
        setRecording(null);
        return;
      }

      const acc = eventToAccelerator(e);
      if (!acc) return;

      onChange({ ...hotkeys, [recording]: acc });
      setRecording(null);
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recording, hotkeys, onChange]);

  const rows: { id: 'like' | 'dislike'; label: string }[] = [
    { id: 'like', label: 'Лайк треку' },
    { id: 'dislike', label: 'Дизлайк / пропуск' },
  ];

  return (
    <div className="mt-3 rounded-2xl border border-white/10 bg-white/5 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-white/80">Глобальные хоткеи</span>
        <button
          type="button"
          onClick={() => {
            setRecording(null);
            onChange({ ...DEFAULT_HOTKEYS });
          }}
          className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-white/70 hover:bg-white/20"
        >
          Сбросить
        </button>
      </div>
      <div className="flex flex-col gap-2">
        {rows.map(({ id, label }) => (
          <div key={id} className="flex items-center justify-between gap-2">
            <span className="text-xs text-white/80">{label}</span>
            <button
              type="button"
              onClick={() => setRecording(recording === id ? null : id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                recording === id
                  ? 'bg-amber-400/25 text-amber-200 ring-1 ring-amber-400/60'
                  : 'bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              {recording === id ? 'Нажмите клавиши...' : formatAccelerator(hotkeys[id])}
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2 text-[10px] text-white/45">
        Кликните по комбинации и нажмите клавиши. Esc — отмена, Backspace/Delete — очистить.
      </div>
    </div>
  );
}

const DEFAULT_THEME: ThemePrefs = {
  mode: 'accent',
  accent: '#fbbf24',
  bgTint: '#141418',
  glassOpacity: 0.72,
  spinSpeed: 1,
};

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 20, g: 20, b: 24 };
}

export default function App() {
  const [settings, setSettings] = useSettings();
  const lib = useLibrary();
  const hist = useHistory();
  const yandexLib = useYandexLibrary();
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<TabId>('collection');
  const [desktop, setDesktop] = useState<DesktopState | null>(null);
  const [editing, setEditing] = useState<Track | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(settings.lastTrackId);
  const [fit, setFit] = useState(1);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [hotkeys, setHotkeys] = useState<HotkeyConfig>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('spindeck.hotkeys') || 'null') as Partial<HotkeyConfig> | null;
      if (saved) return { ...DEFAULT_HOTKEYS, ...saved };
    } catch {}
    return { ...DEFAULT_HOTKEYS };
  });

  const isPanelView = useMemo(
    () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('view') === 'panel',
    [],
  );

  const [theme, setTheme] = useState<ThemePrefs>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('spindeck.theme') || 'null') as Partial<ThemePrefs> | null;
      if (saved) return { ...DEFAULT_THEME, ...saved };
    } catch {}
    return DEFAULT_THEME;
  });

  const turntableRef = useRef<TurntableHandle>(null);
  const [binPhase, setBinPhase] = useState<BinPhase>('idle');
  const [turntableBusy, setTurntableBusy] = useState(false);

  const dirRef = useRef<1 | -1>(1);
  const wantPlay = useRef(false);
  const settledKey = useRef<string | null>(null);
  const loadedId = useRef<string | null>(null);
  const pendingExpRef = useRef<boolean | null>(null);
  const prevAutoTrackRef = useRef<string | null>(null);
  const manualSwitchUntilRef = useRef<number>(0);
  const autoToggleTimersRef = useRef<number[]>([]);

  const tracks = lib.tracks;
  const localTrack = useMemo(
    () => tracks.find((t) => t.id === selectedId) ?? tracks[0] ?? null,
    [tracks, selectedId],
  );

  /* ---------------- players ---------------- */
  const S = useRef(
    {} as {
      tracks: Track[];
      localTrack: Track | null;
      liveActive: ReturnType<typeof useLive>['active'];
      sessions: ReturnType<typeof useLive>['sessions'];
    },
  );
  const endedRef = useRef<() => void>(() => undefined);
  const player = useLocalPlayer(settings.volume, () => endedRef.current());
  const live = useLive(settings.sourceMode, player.playing);
  S.current = { tracks, localTrack, liveActive: live.active, sessions: live.sessions };

  const liveActive = live.active;
  const playing = liveActive ? liveActive.status === 'playing' : player.playing;
  const duration = liveActive ? liveActive.duration : player.duration || localTrack?.duration || 0;
  const getPosition = useCallback(
    () => (liveActive ? livePosition(liveActive) : player.position()),
    [liveActive, player],
  );

  /* ---------------- deck item ---------------- */
  const localItem = useMemo<DeckItem | null>(
    () =>
      localTrack
        ? {
            key: `local:${localTrack.id}`,
            title: localTrack.title,
            artist: localTrack.artist,
            album: localTrack.album,
            cover: localTrack.coverUrl,
            origin: 'local',
            sourceLabel: 'Моя коллекция',
          }
        : null,
    [localTrack],
  );

  const [liveItem, setLiveItem] = useState<DeckItem | null>(null);
  const liveKey = liveActive ? `live:${liveActive.id}:${coverKey(liveActive.artist, liveActive.title)}` : null;
  const lTitle = liveActive?.title ?? '';
  const lArtist = liveActive?.artist ?? '';
  const lAlbum = liveActive?.album ?? '';
  const lApp = liveActive
    ? `${liveActive.appName}${liveActive.origin === 'extension' ? ' · расширение' : ' · Windows SMTC'}`
    : '';
  const lThumb = liveActive?.thumb;

  useEffect(() => {
    if (!liveKey) return;
    let cancelled = false;
    let applied = false;
    const base = {
      key: liveKey,
      title: lTitle,
      artist: lArtist,
      album: lAlbum,
      origin: 'live' as const,
      sourceLabel: lApp,
    };
    const apply = (cover: string) => {
      if (cancelled) return;
      applied = true;
      setLiveItem({ ...base, cover });
    };
    let giveUp = 0;
    const start = window.setTimeout(() => {
      giveUp = window.setTimeout(() => !applied && apply(makePlaceholder(lTitle, lArtist)), 1500);
      resolveCover({ title: lTitle, artist: lArtist, art: lThumb, online: settings.onlineCovers }).then((r) => {
        window.clearTimeout(giveUp);
        apply(r.url);
      });
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.clearTimeout(giveUp);
    };
  }, [liveKey, lTitle, lArtist, lAlbum, lApp, lThumb, settings.onlineCovers]);

  const lastItem = useRef<DeckItem | null>(null);
  const liveReady = liveItem && liveItem.key === liveKey;
  const item: DeckItem | null = liveActive ? (liveReady ? liveItem : lastItem.current) : localItem;
  lastItem.current = item;

  /* ---------------- history of detected tracks ---------------- */
  const lastHist = useRef<string | null>(null);
  useEffect(() => {
    if (!settings.history || !liveActive || !liveReady || !liveItem || liveActive.status !== 'playing') return;
    if (lastHist.current === liveItem.key) return;
    lastHist.current = liveItem.key;
    const id = uid();
    hist.add({
      id,
      title: liveItem.title,
      artist: liveItem.artist,
      album: liveItem.album,
      source: liveActive.appName,
      at: Date.now(),
    });
    void makeThumb(liveItem.cover).then((t) => t && hist.patchThumb(id, t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItem?.key, liveActive?.status, settings.history]);

  /* ---------------- local playback control ---------------- */
  const ensureLoaded = useCallback(() => {
    const t = S.current.localTrack;
    if (!t) return false;
    if (loadedId.current === t.id) return true;
    const url = lib.audioUrl(t);
    if (!url) return false;
    player.load(url);
    loadedId.current = t.id;
    return true;
  }, [lib, player]);

  const localId = localTrack?.id;
  useEffect(() => {
    player.pause();
    loadedId.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localId]);

  const pauseExternal = () => {
    S.current.sessions
      .filter((s) => s.status === 'playing')
      .forEach((s) => bridge?.command(s.id, 'pause'));
  };

  const playLocalNow = useCallback(() => {
    if (ensureLoaded()) void player.play();
  }, [ensureLoaded, player]);

  const onSettledRef = useRef<(k: string | null) => void>(() => undefined);
  onSettledRef.current = (key) => {
    settledKey.current = key;
    if (!key) return;
    const st = S.current;
    if (st.liveActive || !st.localTrack || key !== `local:${st.localTrack.id}`) return;
    if (wantPlay.current) playLocalNow();
  };

  const onSettled = useCallback((k: string | null) => onSettledRef.current(k), []);

  const toggle = useCallback(() => {
    const st = S.current;
    if (st.liveActive) {
      manualSwitchUntilRef.current = Date.now() + 1600;
      bridge?.command(st.liveActive.id, 'toggle');
      return;
    }
    if (!st.localTrack) return;
    if (player.playing) {
      wantPlay.current = false;
      player.pause();
    } else {
      wantPlay.current = true;
      pauseExternal();
      if (settledKey.current === `local:${st.localTrack.id}`) playLocalNow();
    }
  }, [player, playLocalNow]);

  const step = useCallback(
    (dir: 1 | -1) => {
      const st = S.current;
      dirRef.current = dir;
      manualSwitchUntilRef.current = Date.now() + 1600;
      if (st.liveActive) {
        bridge?.command(st.liveActive.id, dir > 0 ? 'next' : 'prev');
        return;
      }
      if (!st.tracks.length) return;
      wantPlay.current = wantPlay.current || player.playing;
      const idx = Math.max(0, st.tracks.findIndex((t) => t.id === st.localTrack?.id));
      const next = st.tracks[(idx + dir + st.tracks.length) % st.tracks.length];
      if (next.id === st.localTrack?.id) return;
      setSelectedId(next.id);
      setSettings({ lastTrackId: next.id });
    },
    [player, setSettings],
  );

  useEffect(() => {
    const trackSig = liveActive ? `${liveActive.title}::${liveActive.artist}` : null;
    if (!trackSig) {
      prevAutoTrackRef.current = null;
      return;
    }

    if (
      prevAutoTrackRef.current &&
      prevAutoTrackRef.current !== trackSig &&
      Date.now() > manualSwitchUntilRef.current
    ) {
      const activeId = liveActive!.id;
      const wasPlaying = liveActive!.status === 'playing';

      for (const id of autoToggleTimersRef.current) window.clearTimeout(id);
      autoToggleTimersRef.current = [];

      if (wasPlaying) {
        autoToggleTimersRef.current.push(
          window.setTimeout(() => bridge?.command(activeId, 'toggle'), 120),
          window.setTimeout(() => bridge?.command(activeId, 'toggle'), 1150),
        );
      }
    }

    prevAutoTrackRef.current = trackSig;
  }, [liveActive?.title, liveActive?.artist, liveActive?.id, liveActive?.status]);

  useEffect(() => {
    return () => {
      for (const id of autoToggleTimersRef.current) window.clearTimeout(id);
      autoToggleTimersRef.current = [];
    };
  }, []);

  endedRef.current = () => {
    if (S.current.tracks.length > 1) {
      wantPlay.current = true;
      step(1);
    } else {
      wantPlay.current = false;
      player.seek(0);
    }
  };

  /* ---------------- Like & Dislike ---------------- */
  const canLike = liveActive ? !!liveActive.canLike : !!localTrack;
  const canDislike = liveActive ? !!liveActive.canDislike : !!localTrack;
  const isLiked = liveActive ? !!liveActive.liked : !!localTrack?.liked;
  const isDisliked = liveActive ? !!liveActive.disliked : !!localTrack?.disliked;

  const handleLike = useCallback(async () => {
    if (!canLike || turntableBusy) return;
    if (liveActive) {
      bridge?.command(liveActive.id, 'like');
      if (!isLiked) await turntableRef.current?.triggerLike();
      return;
    }
    if (!localTrack) return;
    const nextLiked = !localTrack.liked;
    await lib.update(localTrack.id, { liked: nextLiked, disliked: false });
    if (nextLiked) await turntableRef.current?.triggerLike();
  }, [canLike, turntableBusy, liveActive, isLiked, localTrack, lib]);

  const handleDislike = useCallback(
    async (binEl: HTMLButtonElement | null) => {
      if (!canDislike || turntableBusy) return;
      if (liveActive) {
        bridge?.command(liveActive.id, 'dislike');
        await turntableRef.current?.triggerDislike(binEl);
        return;
      }
      if (!localTrack) return;
      const wasPlaying = player.playing;
      if (wasPlaying) player.pause();
      await turntableRef.current?.triggerDislike(binEl);
      await lib.update(localTrack.id, { disliked: true, liked: false });
      if (tracks.length > 1) {
        wantPlay.current = wasPlaying;
        step(1);
      }
    },
    [canDislike, turntableBusy, liveActive, localTrack, player, lib, tracks.length, step],
  );

  /* ---------------- Global hotkeys ---------------- */
  const updateHotkeys = useCallback((next: HotkeyConfig) => {
    const normalized: HotkeyConfig = {
      like: typeof next?.like === 'string' ? next.like : '',
      dislike: typeof next?.dislike === 'string' ? next.dislike : '',
    };
    setHotkeys(normalized);
    try {
      localStorage.setItem('spindeck.hotkeys', JSON.stringify(normalized));
    } catch {}
    const b = bridge as { setHotkeys?: (hk: HotkeyConfig) => Promise<HotkeyConfig> } | null;
    void b?.setHotkeys?.(normalized);
  }, []);

  useEffect(() => {
    const b = bridge as {
      getHotkeys?: () => Promise<HotkeyConfig>;
      onHotkeyAction?: (cb: (action: 'like' | 'dislike') => void) => () => void;
    } | null;
    if (!b) return;

    void b.getHotkeys?.().then((hk) => {
      if (hk && typeof hk === 'object') {
        const normalized: HotkeyConfig = {
          like: typeof hk.like === 'string' ? hk.like : '',
          dislike: typeof hk.dislike === 'string' ? hk.dislike : '',
        };
        setHotkeys(normalized);
        try {
          localStorage.setItem('spindeck.hotkeys', JSON.stringify(normalized));
        } catch {}
      }
    });

    if (isPanelView) return;
    return b.onHotkeyAction?.((action) => {
      if (action === 'like') void handleLike();
      if (action === 'dislike') void handleDislike(null);
    });
  }, [isPanelView, handleLike, handleDislike]);

  const selectTrack = useCallback(
    (id: string) => {
      if (isPanelView) {
        try {
          localStorage.setItem('spindeck.playTrackId', `${id}:${Date.now()}`);
        } catch {}
        return;
      }
      const st = S.current;
      const cur = st.tracks.findIndex((t) => t.id === st.localTrack?.id);
      const idx = st.tracks.findIndex((t) => t.id === id);
      dirRef.current = idx >= cur ? 1 : -1;
      if (settings.sourceMode !== 'local') setSettings({ sourceMode: 'local' });
      pauseExternal();
      wantPlay.current = true;
      setSelectedId(id);
      setSettings({ lastTrackId: id });
      if (!st.liveActive && st.localTrack?.id === id && settledKey.current === `local:${id}` && !player.playing) {
        playLocalNow();
      }
    },
    [isPanelView, settings.sourceMode, setSettings, player, playLocalNow],
  );

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'spindeck.playTrackId' && e.newValue && !isPanelView) {
        selectTrack(e.newValue.split(':')[0]);
      }
      if (e.key === 'spindeck.tab' && e.newValue && isPanelView) {
        setTab(e.newValue as TabId);
      }
      if (e.key === 'spindeck.hotkeys' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as Partial<HotkeyConfig>;
          setHotkeys({
            like: typeof parsed?.like === 'string' ? parsed.like : '',
            dislike: typeof parsed?.dislike === 'string' ? parsed.dislike : '',
          });
        } catch {}
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isPanelView, selectTrack]);

  const openExternalUrl = useCallback((url: string) => {
    if (!/^https?:\/\//.test(url)) return;
    const b = bridge as { openExternal?: (u: string) => Promise<boolean> } | null;
    if (b?.openExternal) {
      void b.openExternal(url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const seek = useCallback(
    (t: number) => {
      const st = S.current;
      if (st.liveActive) bridge?.command(st.liveActive.id, 'seek', t);
      else player.seek(t);
    },
    [player],
  );

  const setSource = (m: string) => {
    if (m !== 'local' && player.playing) {
      wantPlay.current = false;
      player.pause();
    }
    setSettings({ sourceMode: m });
  };

  /* ---------------- expand / collapse ---------------- */
  const setExp = useCallback(async (v: boolean) => {
    pendingExpRef.current = v;
    setExpanded(v);
    try {
      const confirmed = await bridge?.setExpanded(v);
      if (typeof confirmed === 'boolean' && pendingExpRef.current === v) {
        setExpanded(confirmed);
      }
    } finally {
      if (pendingExpRef.current === v) pendingExpRef.current = null;
    }
  }, []);
  const expRef = useRef(expanded);
  expRef.current = expanded;
  const onTap = useCallback(() => void setExp(!expRef.current), [setExp]);
  const onSwipe = useCallback((d: 1 | -1) => step(d), [step]);

  /* ---------------- desktop shell state ---------------- */
  useEffect(() => {
    if (!bridge) return;
    (bridge as { setIgnoreMouse?: (v: boolean) => void }).setIgnoreMouse?.(false);
    void bridge.getState().then((st) => {
      setDesktop(st);
      if (typeof st?.expanded === 'boolean' && pendingExpRef.current === null) {
        setExpanded(st.expanded);
      }
    });
    return bridge.onState((st) => {
      setDesktop(st);
      if (typeof st?.expanded === 'boolean' && pendingExpRef.current === null) {
        setExpanded(st.expanded);
      }
    });
  }, []);

  /* ---------------- misc effects ---------------- */
  const [armProg, setArmProg] = useState(0);
  const itemKey = item?.key;
  useEffect(() => {
    setArmProg(0);
    if (!playing) return;
    const upd = () => {
      const d = duration;
      setArmProg(d > 0 ? Math.round(Math.min(1, getPosition() / d) * 100) / 100 : 0);
    };
    upd();
    const id = window.setInterval(upd, 2000);
    return () => window.clearInterval(id);
  }, [itemKey, playing, duration, getPosition]);

  useEffect(() => {
    if (isPanelView) return;
    document.title = item ? `${item.title} — ${item.artist} · SpinDeck` : 'SpinDeck';
  }, [isPanelView, item]);

  useEffect(() => {
    if (isPanelView || !('mediaSession' in navigator) || liveActive || !localTrack) return;
    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: localTrack.title,
      artist: localTrack.artist,
      album: localTrack.album,
      artwork: [{ src: localTrack.coverUrl }],
    });
    ms.playbackState = player.playing ? 'playing' : 'paused';
    ms.setActionHandler('play', () => toggle());
    ms.setActionHandler('pause', () => toggle());
    ms.setActionHandler('nexttrack', () => step(1));
    ms.setActionHandler('previoustrack', () => step(-1));
    return () => {
      for (const a of ['play', 'pause', 'nexttrack', 'previoustrack'] as const) ms.setActionHandler(a, null);
    };
  }, [isPanelView, liveActive, localTrack, player.playing, toggle, step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const tag = el?.tagName;
      const isRange = tag === 'INPUT' && (el as HTMLInputElement).type === 'range';
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && !isRange)) return;
      if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
      if (isRange && e.code.startsWith('Arrow')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggle();
      } else if (e.code === 'ArrowRight') step(1);
      else if (e.code === 'ArrowLeft') step(-1);
      else if (e.code === 'ArrowUp' && !S.current.liveActive) {
        e.preventDefault();
        setSettings({ volume: Math.min(1, settings.volume + 0.05) });
      } else if (e.code === 'ArrowDown' && !S.current.liveActive) {
        e.preventDefault();
        setSettings({ volume: Math.max(0, settings.volume - 0.05) });
      } else if (e.code === 'Enter') void setExp(!expRef.current);
      else if (e.code === 'Escape') {
        if (customizeOpen) setCustomizeOpen(false);
        else if (expRef.current) void setExp(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, step, setExp, setSettings, settings.volume, customizeOpen]);

  useEffect(() => {
    if (bridge) return;
    const f = () =>
      setFit(Math.min(1, window.innerHeight / (SCENE_H + PANEL_H + 70), window.innerWidth / (WIDGET_W + 40)));
    f();
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  /* ---------------- library actions ---------------- */
  const addFiles = async (files: File[]) => {
    const ids = await lib.addFiles(files);
    if (ids.length && !S.current.tracks.length) setSelectedId(ids[0]);
  };
  const removeTrack = async (t: Track) => {
    if (t.id === S.current.localTrack?.id) {
      player.pause();
      wantPlay.current = false;
    }
    await lib.remove(t.id);
  };

  /* ---------------- render ---------------- */
  const isExternal = !!liveActive;
  const spinSpeed =
    typeof settings.spinSpeed === 'number' && Number.isFinite(settings.spinSpeed) && settings.spinSpeed > 0
      ? settings.spinSpeed
      : theme.spinSpeed;

  const updateTheme = (next: ThemePrefs) => {
    const normalized: ThemePrefs = { ...DEFAULT_THEME, ...next };
    setTheme(normalized);
    try {
      localStorage.setItem('spindeck.theme', JSON.stringify(normalized));
    } catch {}
    if (Math.abs(normalized.spinSpeed - spinSpeed) > 0.01) {
      setSettings({ spinSpeed: normalized.spinSpeed });
    }
  };

  const resetTheme = () => {
    updateTheme({ ...DEFAULT_THEME });
  };

  const bgRgb = hexToRgb(theme.bgTint || DEFAULT_THEME.bgTint);

  const sourceLabel = item?.sourceLabel ?? (tracks.length ? 'Моя коллекция' : 'Нет источника');
  const sourceHint =
    settings.sourceMode !== 'auto' && live.sessions.length > 0 ? (
      <button
        className="ml-auto shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70 hover:bg-white/20"
        onClick={() => setSource('auto')}
      >
        Авто
      </button>
    ) : null;

  const setActiveTab = useCallback((nextTab: TabId) => {
    setTab(nextTab);
    try {
      localStorage.setItem('spindeck.tab', nextTab);
    } catch {}
  }, []);

  let tabContent;
  if (tab === 'collection') {
    tabContent = (
      <CollectionTab
        tracks={tracks}
        activeId={!isExternal ? (localTrack?.id ?? null) : null}
        playing={playing}
        onSelect={selectTrack}
        onAdd={addFiles}
        onEdit={setEditing}
        onRemove={removeTrack}
        yandexLibrary={yandexLib.library}
        yandexSyncing={yandexLib.syncing}
        onSyncYandex={() => void yandexLib.refresh()}
        onOpenExternal={openExternalUrl}
      />
    );
  } else if (tab === 'history') {
    tabContent = (
      <HistoryTab
        list={hist.list}
        enabled={settings.history}
        onToggle={(v) => setSettings({ history: v })}
        onClear={hist.clear}
      />
    );
  } else if (tab === 'sources') {
    tabContent = (
      <SourcesTab
        desktop={desktop}
        isDesktop={!!bridge}
        sessions={live.sessions}
        activeId={liveActive?.id ?? null}
        mode={settings.sourceMode}
        onMode={setSource}
        onOpenExtension={() => bridge?.openExtensionFolder()}
        onLaunchYandex={() => bridge?.launchYandexApp?.()}
      />
    );
  } else {
    tabContent = (
      <div>
        <SettingsTab
          settings={settings}
          onSettings={setSettings}
          desktop={desktop}
          isDesktop={!!bridge}
          onPin={(v) => void bridge?.setAlwaysOnTop(v)}
          onAutostart={(v) => void bridge?.setAutostart(v)}
          onScale={(v) => void bridge?.setScale(v)}
          onClearCache={() => void clearCoverCache()}
          onQuit={() => bridge?.quit()}
          onFeedback={() => openExternalUrl(FEEDBACK_BOT_URL)}
        />
        <HotkeySettings hotkeys={hotkeys} onChange={updateHotkeys} />
      </div>
    );
  }

  if (bridge && isPanelView) {
    return (
      <div className="flex h-full w-full items-end justify-center px-[14px] pt-[14px] pb-[4px]">
        <div
          className={`widget relative w-full overflow-hidden rounded-t-[28px] rounded-b-[18px] transition-all duration-200 ease-out ${
            theme.mode !== 'accent' ? `wood-${theme.mode}` : ''
          }`}
          onMouseEnter={() => (bridge as { setIgnoreMouse?: (v: boolean) => void })?.setIgnoreMouse?.(false)}
          style={{
            width: WIDGET_W,
            height: PANEL_H,
            opacity: expanded ? 1 : 0,
            transform: expanded ? 'translateY(0)' : 'translateY(16px)',
            ['--accent' as string]: theme.accent,
            ['--bg-r' as string]: String(bgRgb.r),
            ['--bg-g' as string]: String(bgRgb.g),
            ['--bg-b' as string]: String(bgRgb.b),
            ['--glass-alpha' as string]: theme.glassOpacity,
          }}
        >
          <Panel
            item={item}
            playing={playing}
            sourceLabel={sourceLabel}
            sourceHint={sourceHint}
            duration={duration}
            getPosition={getPosition}
            canSeek={liveActive ? liveActive.canSeek : !!localTrack}
            onSeek={seek}
            volume={settings.volume}
            volumeEnabled={!isExternal}
            volumeNote="Громкость внешнего источника регулируется в самом приложении или микшере Windows"
            onVolume={(v) => setSettings({ volume: v })}
            tab={tab}
            onTab={setActiveTab}
          >
            {tabContent}
          </Panel>

          {editing && (
            <TrackEditor
              track={editing}
              onClose={() => setEditing(null)}
              onSave={async (p) => {
                await lib.update(editing.id, p);
                setEditing(null);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  if (bridge) {
    return (
      <div className="flex h-full w-full items-end justify-center" style={{ padding: 14 }}>
        <div
          className={`widget relative overflow-hidden rounded-[28px] ${
            theme.mode !== 'accent' ? `wood-${theme.mode}` : ''
          }`}
          onMouseEnter={() => (bridge as { setIgnoreMouse?: (v: boolean) => void })?.setIgnoreMouse?.(false)}
          style={{
            width: WIDGET_W,
            height: SCENE_H,
            ['--accent' as string]: theme.accent,
            ['--bg-r' as string]: String(bgRgb.r),
            ['--bg-g' as string]: String(bgRgb.g),
            ['--bg-b' as string]: String(bgRgb.b),
            ['--glass-alpha' as string]: theme.glassOpacity,
          }}
        >
          <div className="absolute inset-x-0 bottom-0" style={{ height: SCENE_H }}>
            <Turntable
              ref={turntableRef}
              item={item}
              playing={playing}
              progress={armProg}
              spinSpeed={spinSpeed}
              dirRef={dirRef}
              onSettled={onSettled}
              onSwipe={onSwipe}
              onTap={onTap}
              onBusyChange={setTurntableBusy}
              onBinPhase={setBinPhase}
            />
            <Transport
              item={item}
              playing={playing}
              expanded={expanded}
              busy={turntableBusy}
              canLike={canLike}
              canDislike={canDislike}
              liked={isLiked}
              disliked={isDisliked}
              binPhase={binPhase}
              getPosition={getPosition}
              duration={duration}
              onPrev={() => step(-1)}
              onNext={() => step(1)}
              onToggle={toggle}
              onLike={() => void handleLike()}
              onDislike={(el) => void handleDislike(el)}
              onExpand={() => void setExp(!expanded)}
              onCollection={() => {
                setActiveTab('collection');
                void setExp(true);
              }}
            />
          </div>

          <TopBar
            desktop={!!bridge}
            pinned={!!desktop?.alwaysOnTop}
            onCustomize={() => setCustomizeOpen((v) => !v)}
            onPin={() => void bridge?.setAlwaysOnTop(!desktop?.alwaysOnTop)}
            onHide={() => bridge?.hide()}
            onClose={() => bridge?.quit()}
          />

          {customizeOpen && (
            <CustomizePopover
              value={{ ...theme, bgTint: theme.bgTint || DEFAULT_THEME.bgTint, spinSpeed }}
              onChange={updateTheme}
              onReset={resetTheme}
              onClose={() => setCustomizeOpen(false)}
            />
          )}

          {editing && (
            <TrackEditor
              track={editing}
              onClose={() => setEditing(null)}
              onSave={async (p) => {
                await lib.update(editing.id, p);
                setEditing(null);
              }}
            />
          )}
        </div>
      </div>
    );
  }

  const widget = (
    <div
      className={`widget relative overflow-hidden rounded-[28px] ${
        theme.mode !== 'accent' ? `wood-${theme.mode}` : ''
      }`}
      style={{
        width: WIDGET_W,
        height: expanded ? SCENE_H + PANEL_H : SCENE_H,
        ['--accent' as string]: theme.accent,
        ['--bg-r' as string]: String(bgRgb.r),
        ['--bg-g' as string]: String(bgRgb.g),
        ['--bg-b' as string]: String(bgRgb.b),
        ['--glass-alpha' as string]: theme.glassOpacity,
      }}
    >
      <div
        className="absolute inset-x-0"
        style={{
          bottom: SCENE_H,
          height: PANEL_H,
          display: expanded ? 'block' : 'none',
        }}
        aria-hidden={!expanded}
      >
        <Panel
          item={item}
          playing={playing}
          sourceLabel={sourceLabel}
          sourceHint={sourceHint}
          duration={duration}
          getPosition={getPosition}
          canSeek={liveActive ? liveActive.canSeek : !!localTrack}
          onSeek={seek}
          volume={settings.volume}
          volumeEnabled={!isExternal}
          volumeNote="Громкость внешнего источника регулируется в самом приложении или микшере Windows"
          onVolume={(v) => setSettings({ volume: v })}
          tab={tab}
          onTab={setActiveTab}
        >
          {tabContent}
        </Panel>
      </div>

      <div
        className="absolute inset-x-0 bottom-0"
        style={{ height: SCENE_H, boxShadow: expanded ? '0 -1px 0 rgba(255,255,255,.07)' : 'none' }}
      >
        <Turntable
          ref={turntableRef}
          item={item}
          playing={playing}
          progress={armProg}
          spinSpeed={spinSpeed}
          dirRef={dirRef}
          onSettled={onSettled}
          onSwipe={onSwipe}
          onTap={onTap}
          onBusyChange={setTurntableBusy}
          onBinPhase={setBinPhase}
        />
        <Transport
          item={item}
          playing={playing}
          expanded={expanded}
          busy={turntableBusy}
          canLike={canLike}
          canDislike={canDislike}
          liked={isLiked}
          disliked={isDisliked}
          binPhase={binPhase}
          getPosition={getPosition}
          duration={duration}
          onPrev={() => step(-1)}
          onNext={() => step(1)}
          onToggle={toggle}
          onLike={() => void handleLike()}
          onDislike={(el) => void handleDislike(el)}
          onExpand={() => void setExp(!expanded)}
          onCollection={() => {
            setActiveTab('collection');
            void setExp(true);
          }}
        />
      </div>

      <TopBar
        desktop={!!bridge}
        pinned={!!desktop?.alwaysOnTop}
        onCustomize={() => setCustomizeOpen((v) => !v)}
        onPin={() => void bridge?.setAlwaysOnTop(!desktop?.alwaysOnTop)}
        onHide={() => bridge?.hide()}
        onClose={() => bridge?.quit()}
      />

      {customizeOpen && (
        <CustomizePopover
          value={{ ...theme, bgTint: theme.bgTint || DEFAULT_THEME.bgTint, spinSpeed }}
          onChange={updateTheme}
          onReset={resetTheme}
          onClose={() => setCustomizeOpen(false)}
        />
      )}

      {editing && (
        <TrackEditor
          track={editing}
          onClose={() => setEditing(null)}
          onSave={async (p) => {
            await lib.update(editing.id, p);
            setEditing(null);
          }}
        />
      )}
    </div>
  );

  return (
    <div className="wallpaper relative flex h-full w-full items-center justify-center">
      <div style={{ zoom: fit, height: SCENE_H + PANEL_H }} className="flex items-end">
        {widget}
      </div>
      <div className="pointer-events-none absolute bottom-3 left-0 right-0 text-center text-[11px] text-white/30">
        Веб-превью · автоопределение музыки Windows работает в desktop-версии (папка desktop/)
      </div>
    </div>
  );
}