import { Palette, RotateCcw, X } from 'lucide-react';

export type SurfaceMode = 'accent' | 'walnut' | 'oak' | 'ebony' | 'cherry';

export interface ThemePrefs {
  mode: SurfaceMode;
  accent: string;
  bgTint: string;
  glassOpacity: number;
  spinSpeed: number;
}

export const DEFAULT_THEME: ThemePrefs = {
  mode: 'accent',
  accent: '#fbbf24',
  bgTint: '#141418',
  glassOpacity: 0.72,
  spinSpeed: 1,
};

const ACCENT_PRESETS = [
  { name: 'Янтарь', value: '#fbbf24' },
  { name: 'Роза', value: '#fb7185' },
  { name: 'Циан', value: '#22d3ee' },
  { name: 'Фиолет', value: '#a78bfa' },
  { name: 'Изумруд', value: '#34d399' },
];

const BG_PRESETS = [
  { name: 'Графит', value: '#141418' },
  { name: 'Тёмный синий', value: '#111827' },
  { name: 'Слива', value: '#1e1326' },
  { name: 'Хвоя', value: '#10211c' },
  { name: 'Бордо', value: '#241216' },
];

const WOODS: { id: Exclude<SurfaceMode, 'accent'>; label: string; cls: string }[] = [
  { id: 'walnut', label: 'Орех', cls: 'wood-walnut' },
  { id: 'oak', label: 'Дуб', cls: 'wood-oak' },
  { id: 'cherry', label: 'Вишня', cls: 'wood-cherry' },
  { id: 'ebony', label: 'Эбен', cls: 'wood-ebony' },
];

interface Props {
  value: ThemePrefs;
  onChange: (next: ThemePrefs) => void;
  onReset?: () => void;
  onClose: () => void;
}

export function CustomizePopover({ value, onChange, onReset, onClose }: Props) {
  const currentBg = value.bgTint || DEFAULT_THEME.bgTint;

  const handleReset = () => {
    if (onReset) onReset();
    else onChange({ ...DEFAULT_THEME });
  };

  return (
    <div
      className="no-drag absolute right-3 top-10 z-30 w-64 rounded-2xl border border-white/15 bg-neutral-950/92 p-3.5 text-xs text-white shadow-2xl backdrop-blur-xl"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="font-medium text-white/90">Кастомизация</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="glass-btn h-6 px-2 text-[10px] text-white/80 hover:text-white"
            onClick={handleReset}
            title="Вернуть базовые настройки"
          >
            <RotateCcw size={11} className="mr-1 inline" />
            Сброс
          </button>
          <button className="glass-btn h-6 w-6" onClick={onClose} title="Закрыть">
            <X size={12} />
          </button>
        </div>
      </div>

      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-white/55">
          <span>Цвет кнопок</span>
          <span className="font-mono text-[10px] text-white/40">{value.accent.toUpperCase()}</span>
        </div>
        <div className="flex items-center gap-2">
          {ACCENT_PRESETS.map((c) => {
            const active = value.accent.toLowerCase() === c.value.toLowerCase();
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => onChange({ ...value, accent: c.value })}
                className={`h-6 w-6 rounded-full border transition-transform ${
                  active ? 'scale-110 border-white ring-2 ring-white/25' : 'border-white/20'
                }`}
                style={{ backgroundColor: c.value }}
                title={c.name}
              />
            );
          })}
          <label
            className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/5 hover:border-white/45"
            title="Свой цвет кнопок"
          >
            <Palette size={12} className="text-white/85" />
            <input
              type="color"
              value={value.accent}
              onChange={(e) => onChange({ ...value, accent: e.target.value })}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      <div className="mb-3">
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-white/55">
          <span>Задний фон</span>
          <span className="font-mono text-[10px] text-white/40">{currentBg.toUpperCase()}</span>
        </div>
        <div className="flex items-center gap-2">
          {BG_PRESETS.map((c) => {
            const active = value.mode === 'accent' && currentBg.toLowerCase() === c.value.toLowerCase();
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => onChange({ ...value, mode: 'accent', bgTint: c.value })}
                className={`h-6 w-6 rounded-full border transition-transform ${
                  active ? 'scale-110 border-white ring-2 ring-white/25' : 'border-white/20'
                }`}
                style={{ backgroundColor: c.value }}
                title={c.name}
              />
            );
          })}
          <label
            className={`relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border ${
              value.mode === 'accent' ? 'border-white/50 bg-white/10' : 'border-white/20 bg-white/5'
            }`}
            title="Свой цвет заднего фона"
          >
            <Palette size={12} className="text-white/85" />
            <input
              type="color"
              value={currentBg}
              onChange={(e) => onChange({ ...value, mode: 'accent', bgTint: e.target.value })}
              className="sr-only"
            />
          </label>
        </div>
      </div>

      <div className="mb-3">
        <div className="mb-1.5 text-[11px] text-white/55">Деревянные текстуры</div>
        <div className="grid grid-cols-4 gap-1.5">
          {WOODS.map((w) => {
            const active = value.mode === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => onChange({ ...value, mode: w.id })}
                className={`group flex flex-col items-center gap-1 rounded-xl border p-1 transition ${
                  active ? 'border-amber-300/80 bg-white/10' : 'border-white/10 bg-white/5 hover:border-white/25'
                }`}
              >
                <span className={`relative block h-7 w-full overflow-hidden rounded-lg border border-white/15 shadow-inner ${w.cls}`} />
                <span className="text-[10px] text-white/75">{w.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-3">
        <div className="mb-1 flex justify-between text-[11px] text-white/55">
          <span>Прозрачность стекла</span>
          <span>{Math.round(value.glassOpacity * 100)}%</span>
        </div>
        <input
          type="range"
          className="rng w-full"
          min={0.35}
          max={0.96}
          step={0.02}
          value={value.glassOpacity}
          onChange={(e) => onChange({ ...value, glassOpacity: parseFloat(e.target.value) })}
        />
      </div>

      <div>
        <div className="mb-1 flex justify-between text-[11px] text-white/55">
          <span>Скорость пластинки</span>
          <span>{value.spinSpeed.toFixed(1)}x</span>
        </div>
        <input
          type="range"
          className="rng w-full"
          min={0.5}
          max={2}
          step={0.1}
          value={value.spinSpeed}
          onChange={(e) => onChange({ ...value, spinSpeed: parseFloat(e.target.value) })}
        />
      </div>
    </div>
  );
}