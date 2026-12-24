import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import { flushSync } from 'react-dom';
import type { DeckItem } from '../types';
import type { BinPhase } from './Controls';
import { sleep } from '../lib/format';

export const SCENE_W = 380;
export const SCENE_H = 380;
const D = 236;
const CX = 190;
const CY = 166;
const OFF = 530;
const IN = 150;
const PIVOT = { x: 334, y: 54 };
const ARM_REST = 93;
const ARM_START = 112;
const ARM_SPAN = 22;
const RPM_DEG = 200;

const EASE_OUT = 'cubic-bezier(.22,.61,.36,1)';
const EASE_IN_OUT = 'cubic-bezier(.45,.05,.25,1)';

const T = (x: number, s = 1) => `translate3d(${x}px,0,0) scale(${s})`;

function setT(el: HTMLElement, x: number, s = 1) {
  el.style.transform = T(x, s);
}

function animate(el: HTMLElement, frames: string[], duration: number, easing: string, instant: boolean): Promise<void> {
  const last = frames[frames.length - 1];
  if (instant) {
    el.style.transform = last;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const a = el.animate(frames.map((transform) => ({ transform })), { duration, easing, fill: 'both' });
    const fin = () => {
      if (done) return;
      done = true;
      el.style.transform = last;
      a.cancel();
      resolve();
    };
    a.onfinish = fin;
    setTimeout(fin, duration + 150);
  });
}

async function imagesReady(root: HTMLElement | null) {
  if (!root) return;
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.race([Promise.all(imgs.map((i) => i.decode().catch(() => undefined))), sleep(900)]);
}

export interface TurntableHandle {
  triggerLike: () => Promise<void>;
  triggerDislike: (binEl: HTMLElement | null) => Promise<void>;
}

interface Props {
  item: DeckItem | null;
  playing: boolean;
  progress: number;
  spinSpeed?: number;
  dirRef: MutableRefObject<1 | -1>;
  onSettled: (key: string | null) => void;
  onSwipe: (dir: 1 | -1) => void;
  onTap: () => void;
  onBusyChange: (busy: boolean) => void;
  onBinPhase: (phase: BinPhase) => void;
}

const Turntable = forwardRef<TurntableHandle, Props>(function Turntable(
  { item, playing, progress, spinSpeed = 1, dirRef, onSettled, onSwipe, onTap, onBusyChange, onBinPhase },
  ref,
) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const sleeveRef = useRef<HTMLDivElement>(null);
  const heartRef = useRef<HTMLDivElement>(null);

  const [recItem, setRecItem] = useState<DeckItem | null>(null);
  const [slvItem, setSlvItem] = useState<DeckItem | null>(null);
  const [busy, setBusy] = useState(false);

  const setBusyState = useCallback(
    (v: boolean) => {
      setBusy(v);
      onBusyChange(v);
    },
    [onBusyChange],
  );

  const recItemRef = useRef<DeckItem | null>(null);
  recItemRef.current = recItem;
  const deckKey = useRef<string | null>(null);
  const latest = useRef(item);
  latest.current = item;
  const running = useRef(false);
  const settledCb = useRef(onSettled);
  settledCb.current = onSettled;

  const spin = useRef({ angle: 0, vel: 0, target: 0, brake: false, raf: 0, last: 0 });

  const loop = useCallback((t: number) => {
    const s = spin.current;
    const dt = Math.min((t - s.last) / 1000, 0.05);
    s.last = t;
    const tau = s.brake ? 0.28 : s.target > s.vel ? 1.1 : 1.0;
    s.vel += (s.target - s.vel) * (1 - Math.exp(-dt / tau));
    if (s.target === 0 && s.vel < 0.15) s.vel = 0;
    s.angle = (s.angle + s.vel * dt) % 360;
    if (spinRef.current) spinRef.current.style.transform = `rotate(${s.angle.toFixed(2)}deg)`;
    s.raf = s.vel === 0 && s.target === 0 ? 0 : requestAnimationFrame(loop);
  }, []);

  const kick = useCallback(() => {
    const s = spin.current;
    if (!s.raf) {
      s.last = performance.now();
      s.raf = requestAnimationFrame(loop);
    }
  }, [loop]);

  useEffect(() => {
    const s = spin.current;
    s.target = playing && !busy ? RPM_DEG * spinSpeed : 0;
    s.brake = busy;
    kick();
  }, [playing, busy, spinSpeed, kick]);

  useEffect(
    () => () => {
      cancelAnimationFrame(spin.current.raf);
      spin.current.raf = 0;
    },
    [],
  );

  useLayoutEffect(() => {
    if (recRef.current) setT(recRef.current, -OFF);
    if (sleeveRef.current) setT(sleeveRef.current, -OFF);
  }, []);

    const waitSpinDown = async () => {
    const t0 = performance.now();
    while (spin.current.vel > 10 && performance.now() - t0 < 1200 && !document.hidden) await sleep(40);
  };

  const swap = useCallback(async () => {
    const rec = recRef.current;
    const slv = sleeveRef.current;
    if (!rec || !slv) return;
    const instant = document.hidden;
    const dir = dirRef.current;
    dirRef.current = 1;
    const side = dir > 0 ? 1 : -1;

    if (deckKey.current !== null) {
      await waitSpinDown();
      flushSync(() => setSlvItem(recItemRef.current));
      await imagesReady(slv);
      setT(slv, side * OFF);
      await animate(slv, [T(side * OFF), T(side * IN)], 750, EASE_OUT, instant);
      await animate(rec, [T(0, 1), T((side * IN) / 2, 1.045), T(side * IN, 1)], 950, EASE_IN_OUT, instant);
      await sleep(instant ? 0 : 60);
      await Promise.all([
        animate(slv, [T(side * IN), T(side * OFF)], 850, EASE_IN_OUT, instant),
        animate(rec, [T(side * IN), T(side * OFF)], 850, EASE_IN_OUT, instant),
      ]);
      deckKey.current = null;
    }

    const target = latest.current;
    if (target) {
      const s = -side;
      flushSync(() => {
        setRecItem(target);
        setSlvItem(target);
      });
      await imagesReady(slv);
      await imagesReady(rec);
      setT(slv, s * OFF);
      setT(rec, s * OFF);
      await Promise.all([
        animate(slv, [T(s * OFF), T(s * IN)], 900, EASE_OUT, instant),
        animate(rec, [T(s * OFF), T(s * IN)], 900, EASE_OUT, instant),
      ]);
      await sleep(instant ? 0 : 60);
      await animate(rec, [T(s * IN, 1), T((s * IN) / 2, 1.045), T(0, 1)], 1050, EASE_IN_OUT, instant);
      await sleep(instant ? 0 : 60);
      await animate(slv, [T(s * IN), T(s * OFF)], 850, EASE_IN_OUT, instant);
      deckKey.current = target.key;
    } else {
      flushSync(() => setRecItem(null));
    }
  }, [dirRef]);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBusyState(true);
    try {
      let guard = 0;
      while ((latest.current?.key ?? null) !== deckKey.current && guard++ < 20) await swap();
    } catch (e) {
      console.error('turntable', e);
    }
    running.current = false;
    setBusyState(false);
    settledCb.current(deckKey.current);
  }, [swap, setBusyState]);

  useImperativeHandle(
    ref,
    () => ({
      async triggerLike() {
        const slv = sleeveRef.current;
        const heart = heartRef.current;
        if (!slv || !heart || !recItemRef.current || running.current) return;
        running.current = true;
        setBusyState(true);
        try {
          flushSync(() => setSlvItem(recItemRef.current));
          await imagesReady(slv);

          heart.style.opacity = '0';
          heart.style.transform = 'scale(2.2) rotate(-24deg)';
          slv.style.opacity = '1';
          setT(slv, -OFF);
          await animate(slv, [T(-OFF), T(-IN)], 650, EASE_OUT, false);

          heart.style.opacity = '1';
          await animate(
            heart,
            ['scale(2.2) rotate(-24deg)', 'scale(0.9) rotate(-8deg)', 'scale(1) rotate(-12deg)'],
            420,
            'cubic-bezier(.18,.89,.32,1.28)',
            false,
          );
          await sleep(220);

          const flyAnim = slv.animate(
            [
              { transform: T(-IN, 1), opacity: 1 },
              { transform: 'translate3d(-360px, -220px, 0) scale(0.6) rotate(-18deg)', opacity: 0 },
            ],
            { duration: 700, easing: EASE_IN_OUT, fill: 'both' },
          );
          await flyAnim.finished;
          flyAnim.cancel();

          setT(slv, -OFF);
          slv.style.opacity = '1';
          heart.style.opacity = '0';
        } finally {
          running.current = false;
          setBusyState(false);
          if ((latest.current?.key ?? null) !== deckKey.current) void run();
        }
      },

      async triggerDislike(binEl: HTMLElement | null) {
        const rec = recRef.current;
        const slv = sleeveRef.current;
        const scene = sceneRef.current;
        if (!rec || !slv || !scene || !recItemRef.current || running.current) return;
        running.current = true;
        setBusyState(true);
        try {
          onBinPhase('open');
          await sleep(360);

          await waitSpinDown();
          await animate(rec, [T(0, 1), T(IN * 0.45, 1.045), T(IN, 1)], 700, EASE_IN_OUT, false);
          await sleep(60);

          flushSync(() => setSlvItem(recItemRef.current));
          await imagesReady(slv);
          slv.style.opacity = '1';
          setT(slv, OFF);
          await animate(slv, [T(OFF), T(IN)], 580, EASE_OUT, false);
          await animate(rec, [T(IN, 1), T(IN + 14, 0.96)], 400, EASE_IN_OUT, false);
          setT(rec, -OFF);
          await sleep(60);

          const sceneRect = scene.getBoundingClientRect();
          const binRect = binEl?.getBoundingClientRect();
          const targetX = binRect ? binRect.left + binRect.width / 2 - (sceneRect.left + CX) : -95;
          const targetY = binRect ? binRect.top + binRect.height / 2 - (sceneRect.top + CY) : 175;

          const binAnim = slv.animate(
            [
              { transform: T(IN, 1), opacity: 1 },
              {
                transform: `translate3d(${targetX * 0.55}px, ${targetY * 0.35}px, 0) scale(0.58) rotate(12deg)`,
                opacity: 1,
                offset: 0.6,
              },
              {
                transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(0.06) rotate(26deg)`,
                opacity: 0,
              },
            ],
            { duration: 720, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' },
          );
          await binAnim.finished;
          binAnim.cancel();

          setT(slv, -OFF);
          slv.style.opacity = '1';
          deckKey.current = null;

          onBinPhase('closing');
          await sleep(320);
          onBinPhase('idle');
        } finally {
          running.current = false;
          setBusyState(false);
          dirRef.current = 1;
          void run();
        }
      },
    }),
    [onBinPhase, setBusyState, run, dirRef],
  );

  const key = item?.key ?? null;
  useEffect(() => {
    if (key !== deckKey.current) void run();
  }, [key, run]);

  useEffect(() => {
    if (!busy && item && item.key === deckKey.current) {
      setRecItem(item);
      setSlvItem(item);
    }
  }, [item, busy]);

  /* ---------- gestures ---------- */
  const g = useRef({ x: 0, down: false, moved: false });
  const wheel = useRef({ acc: 0, last: 0, t: 0 });

  const armAngle = busy || !playing ? ARM_REST : ARM_START + ARM_SPAN * Math.min(1, Math.max(0, progress));
  const lifted = busy || !playing;

  return (
    <div ref={sceneRef} className="absolute inset-0 overflow-hidden" style={{ width: SCENE_W, height: SCENE_H }}>
      {/* platter */}
      <div
        className="absolute z-[1] platter"
        style={{ left: CX - (D + 30) / 2, top: CY - (D + 30) / 2, width: D + 30, height: D + 30 }}
      />

      {/* record */}
      <div
        ref={recRef}
        className="absolute z-[2]"
        style={{ left: CX - D / 2, top: CY - D / 2, width: D, height: D, willChange: 'transform' }}
      >
        <div ref={spinRef} className="vinyl-disc" style={{ willChange: 'transform' }}>
          <div className="vinyl-grooves" />
          <div className="vinyl-sheen" />
          <div className="vinyl-label">
            {recItem && <img src={recItem.cover} alt="" draggable={false} />}
            <div className="vinyl-ring" />
          </div>
        </div>
      </div>

      {/* spindle */}
      <div className="absolute z-[3] spindle" style={{ left: CX - 6, top: CY - 6 }} />

      {/* tonearm */}
      <div className="absolute z-[4] pointer-events-none" style={{ left: PIVOT.x, top: PIVOT.y, width: 0, height: 0 }}>
        <div
          style={{
            transform: `rotate(${armAngle.toFixed(1)}deg) scale(${lifted ? 1.06 : 1})`,
            transition: 'transform 900ms cubic-bezier(.4,0,.2,1)',
            transformOrigin: '0 0',
            filter: `drop-shadow(0 ${lifted ? 9 : 4}px ${lifted ? 7 : 3}px rgba(0,0,0,.5))`,
          }}
        >
          <Tonearm />
        </div>
      </div>

      {/* sleeve + physical heart sticker */}
      <div
        ref={sleeveRef}
        className="absolute z-[5] sleeve"
        style={{ left: CX - D / 2, top: CY - D / 2, width: D, height: D, willChange: 'transform' }}
      >
        {slvItem && <img src={slvItem.cover} alt="" draggable={false} />}
        <div className="sleeve-gloss" />
        <div
          ref={heartRef}
          className="pointer-events-none absolute bottom-4 right-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-500 text-white shadow-xl ring-2 ring-white/80"
          style={{ opacity: 0, willChange: 'transform, opacity' }}
        >
          <span className="text-[22px] leading-none">♥</span>
        </div>
      </div>

      {!item && !busy && (
        <div className="absolute z-[1] left-0 right-0 text-center text-[12px] text-white/40" style={{ top: CY + D / 2 + 4 }}>
          Коллекция пуста — добавьте музыку
        </div>
      )}

      {/* swipe / tap / wheel surface */}
      <div
        className="absolute inset-0 z-[6] cursor-grab active:cursor-grabbing touch-none select-none"
        onPointerDown={(e) => {
          g.current = { x: e.clientX, down: true, moved: false };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (g.current.down && Math.abs(e.clientX - g.current.x) > 8) g.current.moved = true;
        }}
        onPointerUp={(e) => {
          const s = g.current;
          if (!s.down) return;
          s.down = false;
          const dx = e.clientX - s.x;
          if (s.moved) {
            if (Math.abs(dx) > 45) onSwipe(dx < 0 ? 1 : -1);
          } else onTap();
        }}
        onPointerCancel={() => (g.current.down = false)}
        onWheel={(e) => {
          const w = wheel.current;
          const now = performance.now();
          clearTimeout(w.t);
          w.t = window.setTimeout(() => (w.acc = 0), 220);
          if (now - w.last < 650) return;
          w.acc += Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
          if (Math.abs(w.acc) >= 40) {
            onSwipe(w.acc > 0 ? 1 : -1);
            w.acc = 0;
            w.last = now;
          }
        }}
      />
    </div>
  );
});

function Tonearm() {
  return (
    <div style={{ position: 'relative', width: 0, height: 0 }}>
      {/* противовес слева */}
      <div
        style={{
          position: 'absolute',
          left: -42,
          top: -8,
          width: 28,
          height: 16,
          borderRadius: 4,
          background: 'linear-gradient(180deg, #3a3b41, #1a1b1e)',
          border: '1px solid rgba(255,255,255,.12)',
        }}
      />
      {/* основная трубка вдоль оси X */}
      <div
        style={{
          position: 'absolute',
          left: -16,
          top: -2.6,
          width: 124,
          height: 5.2,
          borderRadius: 2.6,
          background: 'linear-gradient(180deg, #f2f2f4, #a9abb2 45%, #5d5f66)',
        }}
      />
      {/* картридж с иглой на конце */}
      <div
        style={{
          position: 'absolute',
          left: 105,
          top: -6.5,
          width: 25,
          height: 13,
          borderRadius: 2.5,
          transform: 'rotate(13deg)',
          transformOrigin: '0 6.5px',
          background: '#202124',
          border: '1px solid rgba(255,255,255,.15)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 9,
            top: 1.5,
            width: 12,
            height: 10,
            borderRadius: 1.5,
            background: '#d9a441',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 21,
            top: 5.5,
            width: 6,
            height: 2,
            borderRadius: 1,
            background: '#e8e8ea',
          }}
        />
      </div>
      {/* основание оси вращения */}
      <div
        style={{
          position: 'absolute',
          left: -17,
          top: -17,
          width: 34,
          height: 34,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 30%, #4b4d55, #17181b)',
          border: '1px solid rgba(255,255,255,.14)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: '#0d0d0f',
            border: '1px solid rgba(255,255,255,.2)',
          }}
        />
      </div>
    </div>
  );
}

export default memo(Turntable);

