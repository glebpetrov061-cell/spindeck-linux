import { useRef, useState, type ReactNode } from 'react';
import { Disc3, History, Library, Radio, Settings, Volume1, Volume2, VolumeX } from 'lucide-react';
import { ProgressBar } from './Controls';
import type { DeckItem } from '../types';

export const PANEL_H = 420;

export type TabId = 'collection' | 'history' | 'sources' | 'settings';

const TABS: { id: TabId; label: string; icon: typeof Library }[] = [
  { id: 'collection', label: 'Коллекция', icon: Library },
  { id: 'history', label: 'История', icon: History },
  { id: 'sources', label: 'Источники', icon: Radio },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

interface Props {
  item: DeckItem | null;
  playing: boolean;
  sourceLabel: string;
  sourceHint?: ReactNode;
  duration: number;
  getPosition: () => number;
  canSeek: boolean;
  onSeek: (t: number) => void;
  volume: number;
  volumeEnabled: boolean;
  volumeNote?: string;
  onVolume: (v: number) => void;
  tab: TabId;
  onTab: (t: TabId) => void;
  children: ReactNode;
}

export default function Panel(p: Props) {
  const lastVol = useRef(0.8);
  const [, setN] = useState(0);
  const VolIcon = p.volume === 0 ? VolumeX : p.volume < 0.5 ? Volume1 : Volume2;
  const effectiveCanSeek = p.canSeek && p.duration > 0;

  return (
    <div className="absolute inset-x-0 bottom-0 flex flex-col px-5 pt-11" style={{ height: PANEL_H }}>
      {/* now playing */}
      <div className="flex items-center gap-3.5">
        <div className="relative h-[68px] w-[68px] shrink-0">
          {p.item ? (
            <img
              key={p.item.cover}
              src={p.item.cover}
              alt=""
              className="h-full w-full rounded-lg object-cover ring-1 ring-white/15 shadow-lg"
              draggable={false}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10">
              <Disc3 className="text-white/30" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16px] font-semibold leading-tight" title={p.item?.title}>
            {p.item?.title ?? 'Ничего не играет'}
          </div>
          <div className="truncate text-[13px] text-white/70">{p.item?.artist ?? '—'}</div>
          <div className="truncate text-[11.5px] text-white/40">{p.item?.album || ' '}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-amber-300/90">
            <span className={`eq ${p.playing ? 'on' : ''}`}>
              <i />
              <i />
              <i />
            </span>
            <span className="truncate">{p.sourceLabel}</span>
            {p.sourceHint}
          </div>
        </div>
      </div>

      {/* progress */}
      <div className="mt-3">
        <ProgressBar
          getPosition={p.getPosition}
          duration={p.duration}
          playing={p.playing}
          canSeek={effectiveCanSeek}
          onSeek={p.onSeek}
          resetKey={p.item?.key}
        />
      </div>

      {/* volume */}
      <div className="mt-1 flex items-center gap-2.5 text-white/55" title={p.volumeEnabled ? 'Громкость' : p.volumeNote}>
        <span className="w-9 flex justify-end">
          <button
            className="hover:text-white transition-colors disabled:opacity-40"
            disabled={!p.volumeEnabled}
            onClick={() => {
              if (p.volume > 0) {
                lastVol.current = p.volume;
                p.onVolume(0);
              } else p.onVolume(lastVol.current || 0.8);
              setN((n) => n + 1);
            }}
          >
            <VolIcon size={15} />
          </button>
        </span>
        <input
          type="range"
          className="rng"
          min={0}
          max={1}
          step={0.01}
          value={p.volume}
          disabled={!p.volumeEnabled}
          style={{ ['--p' as string]: `${p.volume * 100}%` }}
          onChange={(e) => p.onVolume(parseFloat(e.target.value))}
          aria-label="Громкость"
        />
        <span className="w-9 text-[11px] tabular-nums">{p.volumeEnabled ? `${Math.round(p.volume * 100)}%` : '—'}</span>
      </div>

      {/* tabs */}
      <div className="mt-2.5 flex gap-1 rounded-xl bg-white/[0.05] p-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = p.tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => p.onTab(t.id)}
              className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-0.5 py-1.5 text-[10.5px] whitespace-nowrap transition-colors ${
                on ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white/80'
              }`}
              title={t.label}
            >
              <Icon size={13} />
              <span className="hidden min-[0px]:inline">{t.label}</span>
            </button>
          );
        })}
      </div>

      <div className="thin-scroll mt-2 min-h-0 flex-1 overflow-y-auto pr-1 pb-2">{p.children}</div>
    </div>
  );
}