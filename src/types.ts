export interface StoredTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  cover: Blob | null;
  audio: Blob | null;
  demo?: number;
  duration?: number;
  addedAt: number;
  liked?: boolean;
  disliked?: boolean;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  hasCover: boolean;
  demo?: number;
  duration: number;
  addedAt: number;
  liked?: boolean;
  disliked?: boolean;
}

export type PlayStatus = 'playing' | 'paused' | 'stopped';

/** Media session reported by the desktop shell (Windows SMTC or the browser extension). */
export interface LiveSession {
  id: string;
  origin: 'smtc' | 'extension';
  appName: string;
  title: string;
  artist: string;
  album: string;
  status: PlayStatus;
  position: number;
  duration: number;
  /** URL or data: URI of artwork supplied by the source itself */
  thumb?: string;
  thumbId?: string;
  canNext: boolean;
  canPrev: boolean;
  canSeek: boolean;
  canLike?: boolean;
  canDislike?: boolean;
  liked?: boolean;
  disliked?: boolean;
  weak?: boolean;
  /** performance.now() moment when `position` was received */
  receivedAt: number;
}

export interface Settings {
  history: boolean;
  onlineCovers: boolean;
  volume: number;
  spinSpeed: number;
  /** 'auto' | 'local' | session id */
  sourceMode: string;
  lastTrackId: string | null;
}

export interface HistoryEntry {
  id: string;
  title: string;
  artist: string;
  album: string;
  source: string;
  at: number;
  thumb?: string;
}

export interface DesktopState {
  alwaysOnTop: boolean;
  autostart: boolean;
  scale: number;
  platform: string;
  smtc: 'running' | 'unavailable' | 'starting';
  extensionPort: number;
  extensionClients: number;
  yandexAppConnected?: boolean;
  yandexLibraryUpdatedAt?: number;
}

/* ---------------- Yandex Music library via browser extension ---------------- */
export type YandexLibrarySection = 'liked' | 'albums' | 'playlists';

export interface YandexLikedTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  coverUrl?: string;
  url?: string;
}

export interface YandexAlbumItem {
  id: string;
  title: string;
  artist: string;
  year?: number;
  trackCount?: number;
  coverUrl?: string;
  url?: string;
}

export interface YandexPlaylistItem {
  id: string;
  title: string;
  owner?: string;
  trackCount?: number;
  coverUrl?: string;
  url?: string;
}

export interface YandexLibrarySnapshot {
  updatedAt: number;
  source?: string;
  liked: YandexLikedTrack[];
  albums: YandexAlbumItem[];
  playlists: YandexPlaylistItem[];
}

export interface VinylBridge {
  isDesktop: true;
  onSessions(cb: (payload: { sessions: Omit<LiveSession, 'receivedAt'>[] }) => void): () => void;
  command(
    id: string,
    cmd: 'toggle' | 'play' | 'pause' | 'next' | 'prev' | 'seek' | 'volume' | 'like' | 'dislike',
    value?: number,
  ): void;
  getState(): Promise<DesktopState>;
  onState(cb: (s: DesktopState) => void): () => void;
  setExpanded(v: boolean): Promise<void>;
  setAlwaysOnTop(v: boolean): Promise<void>;
  setAutostart(v: boolean): Promise<void>;
  setScale(v: number): Promise<void>;
  hide(): void;
  quit(): void;
  openExtensionFolder(): void;
  launchYandexApp?: () => Promise<{ ok: boolean; reason?: string; exe?: string }>;
  getYandexLibrary?: () => Promise<YandexLibrarySnapshot | null>;
  refreshYandexLibrary?: () => Promise<{ ok: boolean }>;
  onYandexLibrary?: (cb: (snap: YandexLibrarySnapshot | null) => void) => () => void;
}

declare global {
  interface Window {
    vinylBridge?: VinylBridge;
  }
}