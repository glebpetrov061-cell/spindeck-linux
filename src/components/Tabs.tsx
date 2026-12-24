import { useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Grid2x2,
  List,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DesktopState, HistoryEntry, LiveSession, Settings, Track, YandexLibrarySnapshot } from '../types';
import { fmtTime, timeAgo } from '../lib/format';

export function Switch({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-[20px] w-[36px] shrink-0 rounded-full transition-colors disabled:opacity-40 ${on ? 'bg-amber-400' : 'bg-white/20'}`}
    >
      <span className={`absolute top-[2px] h-[16px] w-[16px] rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-[2px]'}`} />
    </button>
  );
}

function Row({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-[12.5px]">{title}</div>
        {desc && <div className="text-[10.5px] leading-snug text-white/40">{desc}</div>}
      </div>
      {children}
    </div>
  );
}

/* ---------------- collection ---------------- */

type CollectionSection = 'local' | 'liked' | 'albums' | 'playlists';

interface CollectionProps {
  tracks: Track[];
  activeId: string | null;
  playing: boolean;
  onSelect: (id: string) => void;
  onAdd: (files: File[]) => void;
  onEdit: (t: Track) => void;
  onRemove: (t: Track) => void;
  yandexLibrary?: YandexLibrarySnapshot | null;
  yandexSyncing?: boolean;
  onSyncYandex?: () => void;
  onOpenExternal?: (url: string) => void;
}

export function CollectionTab({
  tracks,
  activeId,
  playing,
  onSelect,
  onAdd,
  onEdit,
  onRemove,
  yandexLibrary,
  yandexSyncing = false,
  onSyncYandex,
  onOpenExternal,
}: CollectionProps) {
  const [section, setSection] = useState<CollectionSection>('local');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<string | null>(null);

  const liked = yandexLibrary?.liked ?? [];
  const albums = yandexLibrary?.albums ?? [];
  const playlists = yandexLibrary?.playlists ?? [];

  const updatedLabel = yandexLibrary?.updatedAt
    ? new Date(yandexLibrary.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1">
        {(
          [
            ['local', `Локальные (${tracks.length})`],
            ['liked', `Лайки (${liked.length})`],
            ['albums', `Альбомы (${albums.length})`],
            ['playlists', `Плейлисты (${playlists.length})`],
          ] as const
        ).map(([id, label]) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`min-w-0 flex-1 truncate rounded-lg px-1.5 py-1 text-[10px] transition ${
                active ? 'bg-white/15 font-medium text-white' : 'text-white/55 hover:text-white/85'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {section === 'local' ? (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac,.opus"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) onAdd(Array.from(e.target.files));
              e.target.value = '';
            }}
          />
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] text-white/45">Пластинок: {tracks.length}</span>
            <div className="flex items-center gap-1.5">
              <button className="glass-btn h-7 w-7 rounded-lg" onClick={() => setView(view === 'grid' ? 'list' : 'grid')} title="Вид">
                {view === 'grid' ? <List size={13} /> : <Grid2x2 size={13} />}
              </button>
              <button className="glass-btn play-btn h-7 gap-1 rounded-lg px-2.5 text-[11.5px] font-medium" onClick={() => fileRef.current?.click()}>
                <Plus size={13} /> Добавить музыку
              </button>
            </div>
          </div>

          {tracks.length === 0 && (
            <div className="rounded-xl border border-dashed border-white/15 p-5 text-center text-[12px] text-white/45">
              Коллекция пуста. Добавьте аудиофайлы — обложка и теги (MP3/ID3) будут прочитаны автоматически, обложку можно загрузить вручную.
            </div>
          )}

          {view === 'grid' ? (
            <div className="grid grid-cols-4 gap-2">
              {tracks.map((t) => {
                const on = t.id === activeId;
                return (
                  <div
                    key={t.id}
                    className={`group relative aspect-square cursor-pointer overflow-hidden rounded-lg ring-1 transition-all ${
                      on ? 'ring-2 ring-amber-400' : 'ring-white/10 hover:ring-white/40'
                    }`}
                    onClick={() => onSelect(t.id)}
                    title={`${t.title} — ${t.artist}`}
                  >
                    <img src={t.coverUrl} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" draggable={false} />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-1.5 pb-1 pt-4">
                      <div className="truncate text-[9.5px] font-medium leading-tight">{t.title}</div>
                    </div>
                    {on && (
                      <span className={`eq absolute left-1.5 top-1.5 ${playing ? 'on' : ''}`}>
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    <div className="absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        className="glass-btn h-5 w-5 !bg-black/60"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEdit(t);
                        }}
                        title="Редактировать"
                      >
                        <Pencil size={10} />
                      </button>
                      <button
                        className="glass-btn h-5 w-5 !bg-black/60 hover:!bg-red-500/80"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(t);
                        }}
                        title="Удалить"
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1">
              {tracks.map((t) => {
                const on = t.id === activeId;
                return (
                  <div
                    key={t.id}
                    onClick={() => onSelect(t.id)}
                    className={`group flex cursor-pointer items-center gap-2.5 rounded-lg p-1.5 transition-colors ${on ? 'bg-white/10' : 'hover:bg-white/[0.06]'}`}
                  >
                    <img src={t.coverUrl} alt="" className="h-9 w-9 rounded-md object-cover" draggable={false} />
                    <div className="min-w-0 flex-1">
                      <div className={`truncate text-[12.5px] ${on ? 'text-amber-300' : ''}`}>{t.title}</div>
                      <div className="truncate text-[10.5px] text-white/45">{t.artist}</div>
                    </div>
                    {on && (
                      <span className={`eq ${playing ? 'on' : ''}`}>
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    {confirm === t.id ? (
                      <button
                        className="rounded-md bg-red-500/80 px-2 py-1 text-[10.5px]"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirm(null);
                          onRemove(t);
                        }}
                      >
                        Удалить?
                      </button>
                    ) : (
                      <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          className="glass-btn h-6 w-6"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(t);
                          }}
                          title="Редактировать"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          className="glass-btn h-6 w-6 hover:!bg-red-500/70"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirm(t.id);
                            setTimeout(() => setConfirm(null), 3000);
                          }}
                          title="Удалить"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-white/45">
              {updatedLabel ? `Яндекс Музыка · обн. ${updatedLabel}` : 'Яндекс Музыка (через расширение)'}
            </span>
            {onSyncYandex && (
              <button
                type="button"
                className="glass-btn h-7 gap-1.5 rounded-lg px-2.5 text-[11px]"
                onClick={onSyncYandex}
                disabled={yandexSyncing}
              >
                <RefreshCw size={12} className={yandexSyncing ? 'animate-spin' : ''} />
                {yandexSyncing ? 'Синхр…' : 'Обновить'}
              </button>
            )}
          </div>

          <div className="space-y-1">
            {section === 'liked' &&
              (liked.length === 0 ? (
                <EmptyYandexHint text="Список «Мне нравится» пока пуст. Откройте Яндекс Музыку в браузере и нажмите «Обновить»." />
              ) : (
                liked.map((t) => (
                  <YandexRow
                    key={t.id}
                    title={t.title}
                    subtitle={`${t.artist}${t.album ? ` · ${t.album}` : ''}`}
                    meta={t.duration ? fmtTime(t.duration) : ''}
                    coverUrl={t.coverUrl}
                    url={t.url}
                    onOpenExternal={onOpenExternal}
                  />
                ))
              ))}

            {section === 'albums' &&
              (albums.length === 0 ? (
                <EmptyYandexHint text="Сохранённые альбомы пока не получены от расширения." />
              ) : (
                albums.map((a) => (
                  <YandexRow
                    key={a.id}
                    title={a.title}
                    subtitle={`${a.artist}${a.year ? ` · ${a.year}` : ''}`}
                    meta={a.trackCount ? `${a.trackCount} тр.` : ''}
                    coverUrl={a.coverUrl}
                    url={a.url}
                    onOpenExternal={onOpenExternal}
                  />
                ))
              ))}

            {section === 'playlists' &&
              (playlists.length === 0 ? (
                <EmptyYandexHint text="Плейлисты пока не получены от расширения." />
              ) : (
                playlists.map((p) => (
                  <YandexRow
                    key={p.id}
                    title={p.title}
                    subtitle={p.owner || 'Плейлист'}
                    meta={p.trackCount ? `${p.trackCount} тр.` : ''}
                    coverUrl={p.coverUrl}
                    url={p.url}
                    onOpenExternal={onOpenExternal}
                  />
                ))
              ))}
          </div>
        </>
      )}
    </div>
  );
}

function EmptyYandexHint({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-white/15 p-4 text-center text-[11.5px] text-white/45">
      {text}
    </div>
  );
}

function YandexRow({
  title,
  subtitle,
  meta,
  coverUrl,
  url,
  onOpenExternal,
}: {
  title: string;
  subtitle: string;
  meta: string;
  coverUrl?: string;
  url?: string;
  onOpenExternal?: (url: string) => void;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-white/[0.06]">
      {coverUrl ? (
        <img src={coverUrl} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover bg-white/10" draggable={false} />
      ) : (
        <div className="h-9 w-9 shrink-0 rounded-md bg-white/10" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] text-white/95">{title}</div>
        <div className="truncate text-[10.5px] text-white/45">{subtitle}</div>
      </div>
      {meta && <span className="shrink-0 font-mono text-[10px] text-white/40">{meta}</span>}
      {url && onOpenExternal && (
        <button
          type="button"
          className="glass-btn h-7 w-7 rounded-lg"
          onClick={() => onOpenExternal(url)}
          title="Открыть в Яндекс Музыке"
        >
          <ExternalLink size={12} />
        </button>
      )}
    </div>
  );
}

/* ---------------- history ---------------- */

export function HistoryTab({
  list,
  enabled,
  onToggle,
  onClear,
}: {
  list: HistoryEntry[];
  enabled: boolean;
  onToggle: (v: boolean) => void;
  onClear: () => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <label className="flex items-center gap-2 text-[11.5px] text-white/70">
          <Switch on={enabled} onChange={onToggle} /> Записывать историю
        </label>
        {list.length > 0 && (
          <button className="text-[11px] text-white/45 hover:text-white" onClick={onClear}>
            Очистить
          </button>
        )}
      </div>
      {list.length === 0 && (
        <div className="mt-3 rounded-xl border border-dashed border-white/15 p-4 text-center text-[12px] text-white/45">
          {enabled
            ? 'Здесь появятся композиции, обнаруженные в Spotify, YouTube, Яндекс Музыке и других источниках (desktop-версия).'
            : 'История выключена.'}
        </div>
      )}
      <div className="space-y-1">
        {list.map((h) => (
          <div key={h.id} className="flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-white/[0.05]">
            {h.thumb ? (
              <img src={h.thumb} alt="" className="h-9 w-9 rounded-md object-cover" />
            ) : (
              <div className="h-9 w-9 rounded-md bg-white/10" />
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px]">{h.title}</div>
              <div className="truncate text-[10.5px] text-white/45">
                {h.artist || '—'} · {h.source}
              </div>
            </div>
            <span className="shrink-0 text-[10px] text-white/35">{timeAgo(h.at)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------------- sources ---------------- */

interface SourcesProps {
  desktop: DesktopState | null;
  isDesktop: boolean;
  sessions: LiveSession[];
  activeId: string | null;
  mode: string;
  onMode: (m: string) => void;
  onOpenExtension: () => void;
  onLaunchYandex?: () => Promise<{ ok: boolean; reason?: string; exe?: string } | undefined>;
}

export function SourcesTab({
  desktop,
  isDesktop,
  sessions,
  activeId,
  mode,
  onMode,
  onOpenExtension,
  onLaunchYandex,
}: SourcesProps) {
  const [yandexMsg, setYandexMsg] = useState<string | null>(null);

  const handleLaunchYandex = async () => {
    if (!onLaunchYandex) return;
    setYandexMsg('Запуск Яндекс Музыки с синхронизацией…');
    const res = await onLaunchYandex();
    if (!res) {
      setYandexMsg(null);
      return;
    }
    if (res.ok) {
      setYandexMsg('Яндекс Музыка запущена, подключаемся…');
      setTimeout(() => setYandexMsg(null), 4000);
    } else {
      setYandexMsg('Не найден Яндекс Музыка.exe — запустите его с параметром --remote-debugging-port=9222');
    }
  };

  const opt = (id: string, title: string, sub: string, dot?: string) => (
    <button
      key={id}
      onClick={() => onMode(id)}
      className={`flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors ${
        mode === id ? 'bg-white/12 ring-1 ring-amber-400/60' : 'hover:bg-white/[0.06]'
      }`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${dot ?? 'bg-white/25'}`} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px]">{title}</span>
        <span className="block truncate text-[10.5px] text-white/45">{sub}</span>
      </span>
      {activeId === id && <span className="text-[10px] text-amber-300">активен</span>}
    </button>
  );

  return (
    <div className="space-y-2">
      {!isDesktop && (
        <div className="flex gap-2 rounded-xl bg-amber-400/10 p-3 text-[11.5px] leading-snug text-amber-100/90 ring-1 ring-amber-400/30">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            Это веб-версия. Браузер не позволяет сайту видеть, что играет в других вкладках и программах, поэтому автоопределение
            (Windows SMTC и расширение браузера) работает только в desktop-версии для Windows. Здесь доступна собственная коллекция.
          </span>
        </div>
      )}

      {isDesktop && desktop && (
        <div className="space-y-1.5 rounded-xl bg-white/[0.05] p-2.5 text-[11px]">
          <div className="flex items-center gap-2">
            {desktop.smtc === 'running' ? (
              <CheckCircle2 size={13} className="text-emerald-400" />
            ) : (
              <AlertTriangle size={13} className="text-amber-300" />
            )}
            <span>
              Windows SMTC:{' '}
              {desktop.smtc === 'running' ? 'работает' : desktop.smtc === 'starting' ? 'запуск…' : 'недоступен (нужна Windows 10/11)'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 size={13} className={desktop.extensionClients > 0 ? 'text-emerald-400' : 'text-white/30'} />
            <span>
              Расширение браузера: {desktop.extensionClients > 0 ? `подключено (${desktop.extensionClients})` : 'не подключено'} · порт{' '}
              {desktop.extensionPort}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2 size={13} className={desktop.yandexAppConnected ? 'text-emerald-400' : 'text-white/30'} />
            <span>
              Яндекс Музыка (приложение):{' '}
              {desktop.yandexAppConnected ? 'синхронизировано (лайки и обложки активны)' : 'не подключено'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              className="rounded-lg bg-amber-400/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 ring-1 ring-amber-400/30 hover:bg-amber-400/25 transition-colors"
              onClick={() => void handleLaunchYandex()}
            >
              {desktop.yandexAppConnected ? 'Переподключить Яндекс Музыку' : 'Подключить приложение Яндекс Музыки'}
            </button>
            <button className="flex items-center gap-1.5 text-white/60 hover:text-white/90" onClick={onOpenExtension}>
              <FolderOpen size={12} /> Папка расширения
            </button>
          </div>

          {yandexMsg && <div className="pt-0.5 text-[10.5px] text-amber-200/80">{yandexMsg}</div>}
        </div>
      )}

      <div className="space-y-1">
        {opt('auto', 'Автоопределение', 'Следовать за активным источником, не прыгая между сеансами', 'bg-emerald-400')}
        {opt('local', 'Только моя коллекция', 'Игнорировать внешние источники', 'bg-sky-400')}
      </div>

      <div className="pt-1 text-[10.5px] uppercase tracking-wider text-white/35">Найденные сеансы ({sessions.length})</div>
      {sessions.length === 0 && (
        <div className="rounded-lg border border-dashed border-white/15 p-3 text-center text-[11.5px] text-white/40">
          {isDesktop ? 'Сейчас ничего не воспроизводится. Запустите музыку в Spotify, браузере и т.д.' : 'Недоступно в веб-версии'}
        </div>
      )}
      {sessions.map((s) =>
        opt(
          s.id,
          `${s.appName}${s.title ? ' · ' + s.title : ''}`,
          `${s.artist || 'без исполнителя'} · ${s.origin === 'extension' ? 'расширение' : 'SMTC'} · ${
            s.status === 'playing' ? 'играет' : 'пауза'
          }`,
          s.status === 'playing' ? 'bg-emerald-400' : 'bg-white/30',
        ),
      )}
    </div>
  );
}

/* ---------------- settings ---------------- */

interface SettingsProps {
  settings: Settings;
  onSettings: (p: Partial<Settings>) => void;
  desktop: DesktopState | null;
  isDesktop: boolean;
  onPin: (v: boolean) => void;
  onAutostart: (v: boolean) => void;
  onScale: (v: number) => void;
  onClearCache: () => void;
  onQuit: () => void;
  onFeedback?: () => void;
}

export function SettingsTab({
  settings,
  onSettings,
  desktop,
  isDesktop,
  onPin,
  onAutostart,
  onScale,
  onClearCache,
  onQuit,
  onFeedback,
}: SettingsProps) {
  const [cleared, setCleared] = useState(false);
  return (
    <div className="divide-y divide-white/[0.06]">
      {isDesktop && desktop && (
        <>
          <Row title="Поверх всех окон" desc="Always on Top">
            <Switch on={desktop.alwaysOnTop} onChange={onPin} />
          </Row>
          <Row title="Запускать вместе с Windows">
            <Switch on={desktop.autostart} onChange={onAutostart} />
          </Row>
          <Row title="Размер окна" desc="Запоминается между запусками">
            <div className="flex gap-1">
              {[0.8, 1, 1.25].map((s) => (
                <button
                  key={s}
                  onClick={() => onScale(s)}
                  className={`rounded-md px-2 py-1 text-[11px] ${Math.abs(desktop.scale - s) < 0.01 ? 'bg-amber-400 text-black' : 'bg-white/10 text-white/70'}`}
                >
                  {Math.round(s * 100)}%
                </button>
              ))}
            </div>
          </Row>
        </>
      )}
      <Row title="Скорость вращения винила" desc="Обороты пластинки при воспроизведении">
        <div className="flex gap-1">
          {[
            { v: 0.5, label: '0.5×' },
            { v: 1, label: '33⅓' },
            { v: 1.35, label: '45' },
            { v: 2, label: '2×' },
          ].map((opt) => (
            <button
              key={opt.v}
              onClick={() => onSettings({ spinSpeed: opt.v })}
              className={`rounded-md px-2 py-1 text-[11px] ${
                Math.abs((settings.spinSpeed ?? 1) - opt.v) < 0.01 ? 'bg-amber-400 text-black' : 'bg-white/10 text-white/70'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </Row>
      <Row title="Искать обложки в интернете" desc="iTunes Search и MusicBrainz / Cover Art Archive. Отправляется только «исполнитель + название».">
        <Switch on={settings.onlineCovers} onChange={(v) => onSettings({ onlineCovers: v })} />
      </Row>
      <Row title="История прослушивания" desc="Записывать обнаруженные композиции">
        <Switch on={settings.history} onChange={(v) => onSettings({ history: v })} />
      </Row>
      <Row title="Кэш обложек" desc="Хранится локально в IndexedDB">
        <button
          className="glass-btn rounded-lg px-2.5 py-1 text-[11px]"
          onClick={() => {
            onClearCache();
            setCleared(true);
            setTimeout(() => setCleared(false), 1500);
          }}
        >
          {cleared ? 'Готово ✓' : 'Очистить'}
        </button>
      </Row>
      <div className="pb-1 pt-3 text-[10.5px] leading-snug text-white/35">
        Горячие клавиши: Пробел — играть/пауза · ←/→ — предыдущая/следующая · ↑/↓ — громкость · Enter — развернуть · колесо/перетаскивание по пластинке — листать
      </div>
      {onFeedback && (
        <div className="pt-2">
          <button
            type="button"
            className="glass-btn w-full gap-2 rounded-lg py-2 text-[12px] hover:bg-white/15"
            onClick={onFeedback}
          >
            <ExternalLink size={13} /> Оставить отзыв в Telegram
          </button>
        </div>
      )}
      {isDesktop && (
        <div className="pt-2">
          <button className="glass-btn w-full gap-2 rounded-lg py-2 text-[12px] hover:!bg-red-500/60" onClick={onQuit}>
            <Power size={13} /> Выйти из программы
          </button>
        </div>
      )}
    </div>
  );
}