import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Heart,
  LayoutGrid,
  Minus,
  Pause,
  Pin,
  PinOff,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  ThumbsDown,
  X,
} from 'lucide-react';
import { fmtTime } from '../lib/format';
import type { DeckItem } from '../types';

export type BinPhase = 'idle' | 'open' | 'closing';

/* ---------------- progress / seek ---------------- */

interface ProgressProps {
  getPosition: () => number;
  duration: number;
  playing: boolean;
  canSeek: boolean;
  onSeek: (t: number) => void;
  tickMs?: number;
  labels?: boolean;
  resetKey?: string;
}

export function ProgressBar({
  getPosition,
  duration,
  playing,
  canSeek,
  onSeek,
  tickMs = 250,
  labels = true,
  resetKey,
}: ProgressProps) {
  const [, force] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const dragRef = useRef<number | null>(null);

  useEffect(() => {
    dragRef.current = null;
    setDrag(null);
    force((n) => n + 1);
  }, [resetKey]);

  useEffect(() => {
    force((n) => n + 1);
    if (!playing) return;
    const id = setInterval(() => force((n) => n + 1), tickMs);
    return () => clearInterval(id);
  }, [playing, tickMs, resetKey, duration]);

  const rawPos = getPosition();
  const clampedPos = duration > 0 ? Math.min(Math.max(0, rawPos), duration) : Math.max(0, rawPos);
  const pos = drag ?? clampedPos;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (pos / duration) * 100)) : 0;

  const commit = (val?: number) => {
    const target = val ?? dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (target !== null && Number.isFinite(target) && canSeek && duration > 0) {
      onSeek(Math.min(Math.max(0, target), duration));
    }
  };

  return (
    <div className="flex items-center gap-2.5 text-[11px] tabular-nums text-white/55">
      {labels && <span className="w-9 text-right">{fmtTime(pos)}</span>}
      <input
        type="range"
        className="rng"
        min={0}
        max={duration > 0 ? duration : 1}
        step={0.1}
        value={duration > 0 ? pos : 0}
        disabled={!canSeek || duration <= 0}
        style={{ ['--p' as string]: `${pct}%` }}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          dragRef.current = v;
          setDrag(v);
        }}
        onPointerUp={(e) => commit(parseFloat(e.currentTarget.value))}
        onPointerCancel={() => commit()}
        onMouseUp={(e) => commit(parseFloat(e.currentTarget.value))}
        onKeyUp={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
            commit(parseFloat(e.currentTarget.value));
          }
        }}
        aria-label="Перемотка"
      />
      {labels && <span className="w-9">{duration > 0 ? fmtTime(duration) : '--:--'}</span>}
    </div>
  );
}

/* ---------------- compact transport (always visible at the bottom of the scene) ---------------- */

interface TransportProps {
  item: DeckItem | null;
  playing: boolean;
  expanded: boolean;
  busy: boolean;
  canLike: boolean;
  canDislike: boolean;
  liked: boolean;
  disliked: boolean;
  binPhase: BinPhase;
  getPosition: () => number;
  duration: number;
  onPrev: () => void;
  onNext: () => void;
  onToggle: () => void;
  onLike: () => void;
  onDislike: (binEl: HTMLButtonElement | null) => void;
  onExpand: () => void;
  onCollection: () => void;
}

export function Transport({
  item,
  playing,
  expanded,
  busy,
  canLike,
  canDislike,
  liked,
  disliked,
  binPhase,
  getPosition,
  duration,
  onPrev,
  onNext,
  onToggle,
  onLike,
  onDislike,
  onExpand,
  onCollection,
}: TransportProps) {
  const dislikeRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="absolute inset-x-0 bottom-0 z-[7] pointer-events-none">
      <div className="px-6 pb-1.5 text-center leading-tight">
        <div className="truncate text-[13px] font-medium text-white/90">{item ? item.title : 'VINYL PLAYER'}</div>
        <div className="truncate text-[11px] text-white/45">{item ? item.artist : 'Нет пластинки'}</div>
      </div>

      <div className="relative flex items-center justify-center gap-2.5 pb-3 pointer-events-auto">
        <button className="glass-btn h-7 w-7 absolute left-3.5" onClick={onCollection} title="Вся коллекция">
          <LayoutGrid size={13} />
        </button>

        <button
          ref={dislikeRef}
          className={`glass-btn h-8 w-8 transition-all duration-300 ${
            binPhase !== 'idle'
              ? '!bg-red-500/25 !border-red-400/60 text-red-300 scale-110'
              : disliked
                ? 'text-orange-400 !border-orange-400/40'
                : ''
          } ${!canDislike ? 'opacity-30 cursor-not-allowed' : ''}`}
          disabled={!canDislike || busy}
          onClick={() => onDislike(dislikeRef.current)}
          title={canDislike ? 'Дизлайк' : 'Не поддерживается источником'}
        >
          {binPhase === 'idle' ? (
            <ThumbsDown size={14} fill={disliked ? 'currentColor' : 'none'} />
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <g
                style={{
                  transformOrigin: '19px 6px',
                  transform: binPhase === 'open' ? 'rotate(44deg) translate(2px, -3px)' : 'rotate(0deg)',
                  transition: 'transform 340ms cubic-bezier(.22,1,.36,1)',
                }}
              >
                <path d="M3 6h18" />
                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
              </g>
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <line x1="10" y1="11" x2="10" y2="17" />
              <line x1="14" y1="11" x2="14" y2="17" />
            </svg>
          )}
        </button>

        <button className="glass-btn h-9 w-9" onClick={onPrev} title="Предыдущая (←)">
          <SkipBack size={15} fill="currentColor" />
        </button>

        <button className="glass-btn play-btn h-11 w-11" onClick={onToggle} title="Играть / Пауза (Пробел)">
          {playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" className="ml-0.5" />}
        </button>

        <button className="glass-btn h-9 w-9" onClick={onNext} title="Следующая (→)">
          <SkipForward size={15} fill="currentColor" />
        </button>

        <button
          className={`glass-btn h-8 w-8 transition-colors ${
            liked ? 'text-rose-400 !border-rose-400/50 bg-rose-500/15' : ''
          } ${!canLike ? 'opacity-30 cursor-not-allowed' : ''}`}
          disabled={!canLike || busy}
          onClick={onLike}
          title={canLike ? 'Лайк' : 'Не поддерживается источником'}
        >
          <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
        </button>

        <button className="glass-btn h-7 w-7 absolute right-3.5" onClick={onExpand} title={expanded ? 'Свернуть' : 'Развернуть'}>
          {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      <div className="h-[2px] bg-white/10" style={{ visibility: expanded ? 'hidden' : 'visible' }}>
        <MiniLine getPosition={getPosition} duration={duration} playing={playing} />
      </div>
    </div>
  );
}

function MiniLine({ getPosition, duration, playing }: { getPosition: () => number; duration: number; playing: boolean }) {
  const [, force] = useState(0);
  useEffect(() => {
    force((n) => n + 1);
    if (!playing) return;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [playing, duration]);
  const pct = duration > 0 ? Math.min(100, (getPosition() / duration) * 100) : 0;
  return (
    <div
      className="h-full"
      style={{
        width: `${pct}%`,
        background: 'var(--accent)',
        opacity: 0.85,
      }}
    />
  );
}

/* ---------------- top bar (real window drag region + window actions) ---------------- */

interface TopBarProps {
  desktop: boolean;
  pinned: boolean;
  onCustomize: () => void;
  onPin: () => void;
  onHide: () => void;
  onClose: () => void;
}

export function TopBar({ desktop, pinned, onCustomize, onPin, onHide, onClose }: TopBarProps) {
  return (
    <div className="absolute inset-x-0 top-0 z-[9] h-9 drag flex items-center justify-between px-4 group">
      <span className="text-[10px] font-semibold tracking-[0.28em] text-white/35 group-hover:text-white/60 transition-colors">
        SPINDECK
      </span>
      {desktop && (
        <div className="flex items-center gap-1 opacity-40 group-hover:opacity-100 transition-opacity no-drag">
          <button className="glass-btn h-6 w-6 no-drag" onClick={onCustomize} title="Кастомизация">
            <SlidersHorizontal size={12} />
          </button>
          <button className="glass-btn h-6 w-6 no-drag" onClick={onPin} title={pinned ? 'Открепить от верха' : 'Поверх всех окон'}>
            {pinned ? <Pin size={12} style={{ color: 'var(--accent)' }} /> : <PinOff size={12} />}
          </button>
          <button className="glass-btn h-6 w-6 no-drag" onClick={onHide} title="Свернуть в панель задач">
            <Minus size={13} />
          </button>
          <button className="glass-btn h-6 w-6 no-drag hover:!bg-red-500/70" onClick={onClose} title="Закрыть программу">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}