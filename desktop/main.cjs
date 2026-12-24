'use strict';
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, nativeImage, protocol, net, session, dialog, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { autoUpdater } = require('electron-updater');
const { SmtcMonitor } = require('./smtc.cjs');
const { ExtensionServer } = require('./extension-server.cjs');
const { YandexAppBridge } = require('./yandex-app.cjs');

/* ---------- constants ---------- */
const BASE_W = 380 + 28;
const COLLAPSED_H = 380 + 28;
const PANEL_WIN_H = 420 + 18;
const EXPANDED_H = 380 + 420 + 28;

const DEFAULT_HOTKEYS = {
  like: 'CommandOrControl+Alt+L',
  dislike: 'CommandOrControl+Alt+D',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
app.setAppUserModelId('com.spindeck.widget');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling,MediaSessionService');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

/* ---------- persisted window & library state ---------- */
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
const libraryFile = () => path.join(app.getPath('userData'), 'yandex-library.json');

let state = {
  x: null,
  bottom: null,
  alwaysOnTop: true,
  scale: 1,
  hotkeys: { ...DEFAULT_HOTKEYS },
};
function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    state = {
      ...state,
      ...parsed,
      hotkeys: {
        ...DEFAULT_HOTKEYS,
        ...(parsed?.hotkeys && typeof parsed.hotkeys === 'object' ? parsed.hotkeys : {}),
      },
    };
  } catch {}
}
function saveState() {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(state));
  } catch {}
}

let win = null;
let panelWin = null;
let tray = null;
let expanded = false;
let quitting = false;
let manualUpdateCheck = false;
let lastAppliedZoom = null;
const smtc = new SmtcMonitor();
const ext = new ExtensionServer();
const yandexApp = new YandexAppBridge(ext.port);
yandexApp.on('status', () => pushState());

function normalizeHotkeys(input) {
  return {
    like: typeof input?.like === 'string' ? input.like.trim() : DEFAULT_HOTKEYS.like,
    dislike: typeof input?.dislike === 'string' ? input.dislike.trim() : DEFAULT_HOTKEYS.dislike,
  };
}

function applyHotkeys() {
  globalShortcut.unregisterAll();
  const hk = normalizeHotkeys(state.hotkeys);
  state.hotkeys = hk;

  const register = (accelerator, action) => {
    if (!accelerator) return;
    try {
      const ok = globalShortcut.register(accelerator, () => {
        if (win && !win.isDestroyed()) {
          win.webContents.send('hotkey:action', action);
        }
      });
      if (!ok) {
        console.warn(`[hotkeys] Не удалось зарегистрировать ${accelerator} для ${action}`);
      }
    } catch (err) {
      console.warn(`[hotkeys] Ошибка регистрации ${accelerator}:`, err);
    }
  };

  register(hk.like, 'like');
  register(hk.dislike, 'dislike');
}

function loadLibraryCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(libraryFile(), 'utf8'));
    ext.loadCachedLibrary(raw);
  } catch {}
}
function saveLibraryCache(snap) {
  if (!snap) return;
  try {
    fs.mkdirSync(path.dirname(libraryFile()), { recursive: true });
    fs.writeFileSync(libraryFile(), JSON.stringify(snap));
  } catch {}
}
function pushLibrary() {
  const snap = ext.librarySnapshot();
  if (win && !win.isDestroyed()) win.webContents.send('yandex:library', snap);
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('yandex:library', snap);
}

ext.on('library', (snap) => {
  saveLibraryCache(snap);
  pushLibrary();
  pushState();
});

const extDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension'));

/* ---------- auto updater ---------- */
function setupAutoUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox({
        type: 'info',
        title: 'SpinDeck — Обновление',
        message: `Найдена новая версия ${info.version}. Идёт загрузка в фоне, виджет перезапустится автоматически.`,
      });
    }
  });

  autoUpdater.on('update-not-available', () => {
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox({
        type: 'info',
        title: 'SpinDeck — Обновление',
        message: `У вас установлена актуальная версия (${app.getVersion()}).`,
      });
    }
  });

  autoUpdater.on('error', () => {
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox({
        type: 'warning',
        title: 'SpinDeck — Обновление',
        message: 'Не удалось проверить обновления. Проверьте подключение к интернету.',
      });
    }
  });

  autoUpdater.on('update-downloaded', () => {
    setTimeout(() => {
      quitting = true;
      autoUpdater.quitAndInstall(true, true);
    }, 2500);
  });

  autoUpdater.checkForUpdates().catch(() => {});
}

/* ---------- window helpers ---------- */
function workArea() {
  const b = win && !win.isDestroyed() ? win.getBounds() : null;
  const d = b ? screen.getDisplayMatching(b) : screen.getPrimaryDisplay();
  return d.workArea;
}
function effScale() {
  const wa = workArea();
  return Math.min(state.scale, (wa.height - 8) / EXPANDED_H, (wa.width - 8) / BASE_W);
}
function playerSizeFor() {
  const s = effScale();
  return { width: Math.round(BASE_W * s), height: Math.round(COLLAPSED_H * s), s };
}
function panelSizeFor() {
  const s = effScale();
  return { width: Math.round(BASE_W * s), height: Math.round(PANEL_WIN_H * s), s };
}
function syncPanelBounds() {
  if (!win || win.isDestroyed() || !panelWin || panelWin.isDestroyed()) return;
  const wb = win.getBounds();
  const { width, height, s } = panelSizeFor();
  const wa = workArea();
  const overlap = Math.round(14 * s);
  const x = Math.min(Math.max(wb.x, wa.x), wa.x + wa.width - width);
  const y = Math.max(wa.y, wb.y - height + overlap);
  panelWin.setBounds({ x, y, width, height }, false);
}
function applyBounds(anchorPos) {
  if (!win || win.isDestroyed()) return;
  const { width, height, s } = playerSizeFor();
  const wa = workArea();
  const x = Math.min(Math.max(anchorPos.x, wa.x), wa.x + wa.width - width);
  const bottom = Math.min(anchorPos.bottom, wa.y + wa.height);
  const y = Math.max(wa.y, bottom - height);
  if (lastAppliedZoom === null || Math.abs(lastAppliedZoom - s) > 0.001) {
    lastAppliedZoom = s;
    win.webContents.setZoomFactor(s);
    if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.setZoomFactor(s);
  }
  win.setBounds({ x, y, width, height }, false);
  syncPanelBounds();
}
function anchor() {
  const b = win.getBounds();
  return { x: b.x, bottom: b.y + b.height };
}
function rememberPosition() {
  if (!win || win.isDestroyed() || win.isMinimized()) return;
  const a = anchor();
  state.x = a.x;
  state.bottom = a.bottom;
  saveState();
}
let moveTimer = null;

function minimizeToTaskbar() {
  if (!win || win.isDestroyed()) return;
  rememberPosition();
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) {
    panelWin.hide();
  }
  win.setSkipTaskbar(false);
  if (!win.isVisible()) win.show();
  win.minimize();
}

function restoreFromTaskbar() {
  if (!win || win.isDestroyed()) return;
  win.setSkipTaskbar(false);
  if (win.isMinimized()) win.restore();
  const wa = workArea();
  const { width, height } = playerSizeFor();
  applyBounds({
    x: state.x ?? wa.x + wa.width - width - 24,
    bottom: state.bottom ?? wa.y + wa.height - 24,
  });
  win.setIgnoreMouseEvents(false);
  win.show();
  win.focus();
  if (expanded && panelWin && !panelWin.isDestroyed()) {
    syncPanelBounds();
    panelWin.showInactive();
  }
  pushState();
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const { width, height, s } = playerSizeFor();
  let x = state.x ?? wa.x + wa.width - width - 24;
  let bottom = state.bottom ?? wa.y + wa.height - 24;
  const visible = screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    return x + 40 > a.x && x < a.x + a.width - 40 && bottom - 40 > a.y && bottom - height < a.y + a.height;
  });
  if (!visible) {
    x = wa.x + wa.width - width - 24;
    bottom = wa.y + wa.height - 24;
  }

  const sharedWebPrefs = {
    preload: path.join(__dirname, 'preload.cjs'),
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    backgroundThrottling: false,
  };

  win = new BrowserWindow({
    width,
    height,
    x,
    y: bottom - height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    skipTaskbar: false,
    title: 'SpinDeck',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    alwaysOnTop: !!state.alwaysOnTop,
    webPreferences: sharedWebPrefs,
  });

  const pSize = panelSizeFor();
  panelWin = new BrowserWindow({
    width: pSize.width,
    height: pSize.height,
    x,
    y: bottom - height - pSize.height + Math.round(14 * s),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    skipTaskbar: true,
    parent: win,
    alwaysOnTop: !!state.alwaysOnTop,
    webPreferences: sharedWebPrefs,
  });

  if (state.alwaysOnTop) {
    win.setAlwaysOnTop(true, 'floating');
    panelWin.setAlwaysOnTop(true, 'floating');
  }
  win.setMenuBarVisibility(false);
  panelWin.setMenuBarVisibility(false);
  win.webContents.setVisualZoomLevelLimits(1, 1);
  panelWin.webContents.setVisualZoomLevelLimits(1, 1);

  win.loadURL('app://vinyl/index.html');
  panelWin.loadURL('app://vinyl/index.html?view=panel');

  win.webContents.on('did-finish-load', () => {
    if (!win || win.isDestroyed()) return;
    lastAppliedZoom = s;
    win.webContents.setZoomFactor(playerSizeFor().s);
    pushState();
    pushLibrary();
    emitSessions(true);
  });
  panelWin.webContents.on('did-finish-load', () => {
    if (!panelWin || panelWin.isDestroyed()) return;
    panelWin.webContents.setZoomFactor(panelSizeFor().s);
    pushState();
    pushLibrary();
    emitSessions(true);
  });

  win.once('ready-to-show', () => {
    if (win && !win.isDestroyed()) win.show();
  });

  win.on('move', () => {
    syncPanelBounds();
    clearTimeout(moveTimer);
    moveTimer = setTimeout(rememberPosition, 400);
  });
  win.on('moved', () => {
    syncPanelBounds();
    clearTimeout(moveTimer);
    rememberPosition();
  });
  win.on('restore', () => {
    restoreFromTaskbar();
  });
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      minimizeToTaskbar();
    }
  });
  panelWin.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      expanded = false;
      panelWin.hide();
      pushState();
    }
  });

  const openExt = ({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  };
  win.webContents.setWindowOpenHandler(openExt);
  panelWin.webContents.setWindowOpenHandler(openExt);
}

/* ---------- tray ---------- */
function toggleVisible() {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible() || win.isMinimized()) restoreFromTaskbar();
  else minimizeToTaskbar();
}
function autostartEnabled() {
  return app.getLoginItemSettings(loginArgs()).openAtLogin;
}
function loginArgs() {
  return { path: process.execPath, args: app.isPackaged ? [] : [app.getAppPath()] };
}
function setAutostart(v) {
  app.setLoginItemSettings({ openAtLogin: !!v, ...loginArgs() });
}
function setPinned(v) {
  state.alwaysOnTop = !!v;
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(state.alwaysOnTop, 'floating');
  if (panelWin && !panelWin.isDestroyed()) panelWin.setAlwaysOnTop(state.alwaysOnTop, 'floating');
  saveState();
  buildTrayMenu();
  pushState();
}
function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() ? 'Свернуть SpinDeck' : 'Показать SpinDeck', click: toggleVisible },
      { label: 'Поверх всех окон', type: 'checkbox', checked: !!state.alwaysOnTop, click: (i) => setPinned(i.checked) },
      {
        label: 'Запускать вместе с Windows',
        type: 'checkbox',
        checked: autostartEnabled(),
        click: (i) => {
          setAutostart(i.checked);
          pushState();
        },
      },
      { type: 'separator' },
      { label: 'Папка расширения браузера', click: () => shell.openPath(extDir()) },
      {
        label: `Проверить обновления (v${app.getVersion()})`,
        click: () => {
          if (!app.isPackaged) {
            dialog.showMessageBox({ type: 'info', title: 'SpinDeck', message: 'Проверка обновлений работает только в установленной версии (.exe).' });
            return;
          }
          manualUpdateCheck = true;
          autoUpdater.checkForUpdates().catch(() => {});
        },
      },
      { type: 'separator' },
      { label: 'Выход', click: quitApp },
    ]),
  );
}
function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('SpinDeck');
  tray.on('click', toggleVisible);
  buildTrayMenu();
}
function quitApp() {
  quitting = true;
  app.quit();
}

/* ---------- media sessions: SMTC + browser extension + Yandex Desktop ---------- */
const OWN = /vinylplayer|vinyl-player|spindeck/i;
const BROWSER = /chrome|msedge|edge|firefox|opera|brave|vivaldi|yandex|яндекс/i;
const normTitle = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function sameTrack(a, b) {
  const x = normTitle(a.title);
  const y = normTitle(b.title);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
}
function mergedSessions() {
  const extS = ext.sessions();
  let sm = smtc.sessions.filter((s) => !OWN.test(s.id));
  sm = sm.filter((s) => !(BROWSER.test(s.id) && extS.some((e) => sameTrack(e, s))));
  const all = [...extS, ...sm];
  const rank = (s) => (s.status === 'playing' ? 0 : 1) * 2 + (s.id.startsWith('ext:') ? 0 : 1);
  return all.sort((a, b) => rank(a) - rank(b));
}

const lastPos = new Map();
const lastThumb = new Map();
let lastKey = '';
function emitSessions(force) {
  if (!win || win.isDestroyed()) return;
  const list = mergedSessions();
  const key = list
    .map((s) =>
      [s.id, s.title, s.artist, s.album, s.status, Math.round(s.duration), s.thumbId, s.canNext, s.canPrev, s.canLike, s.canDislike, s.liked, s.disliked].join('|'),
    )
    .join('||');
  const now = Date.now();
  let drift = false;
  for (const s of list) {
    const p = lastPos.get(s.id);
    if (!p) drift = true;
    else {
      const expected = p.pos + (p.status === 'playing' ? (now - p.at) / 1000 : 0);
      if (Math.abs(expected - s.position) > 2.2) drift = true;
    }
  }
  if (!force && !drift && key === lastKey) return;
  lastKey = key;
  lastPos.clear();
  const out = list.map((s) => {
    lastPos.set(s.id, { pos: s.position, at: now, status: s.status });
    const copy = { ...s };
    if (copy.thumb && lastThumb.get(s.id) === copy.thumbId && !force) delete copy.thumb;
    else if (copy.thumb) lastThumb.set(s.id, copy.thumbId);
    return copy;
  });
  win.webContents.send('media:sessions', { sessions: out });
  if (panelWin && !panelWin.isDestroyed()) {
    panelWin.webContents.send('media:sessions', { sessions: out });
  }
}
smtc.on('update', () => emitSessions(false));
smtc.on('status', () => pushState());
ext.on('update', () => {
  emitSessions(false);
  pushState();
});

/* ---------- state for the renderer ---------- */
let lastStateJson = '';
function currentState() {
  return {
    alwaysOnTop: !!state.alwaysOnTop,
    autostart: autostartEnabled(),
    scale: state.scale,
    expanded,
    hotkeys: normalizeHotkeys(state.hotkeys),
    platform: process.platform,
    smtc: smtc.status,
    extensionPort: ext.port,
    extensionClients: ext.connectedCount(),
    yandexAppConnected: yandexApp.connected,
    yandexLibraryUpdatedAt: ext.libraryUpdatedAt(),
  };
}
function pushState() {
  const s = currentState();
  const j = JSON.stringify(s);
  if (j === lastStateJson) return;
  lastStateJson = j;
  if (win && !win.isDestroyed()) win.webContents.send('win:state', s);
  if (panelWin && !panelWin.isDestroyed()) panelWin.webContents.send('win:state', s);
}

ipcMain.handle('win:getState', () => currentState());
ipcMain.handle('media:getSessions', () => ({ sessions: mergedSessions() }));
ipcMain.handle('win:setExpanded', (_e, v) => {
  const next = !!v;
  if (next === expanded) {
    pushState();
    return expanded;
  }
  expanded = next;
  if (panelWin && !panelWin.isDestroyed()) {
    if (expanded) {
      syncPanelBounds();
      panelWin.showInactive();
    } else {
      panelWin.hide();
    }
  }
  pushState();
  return expanded;
});
ipcMain.on('win:setIgnoreMouse', (_e, ignore) => {
  if (!win || win.isDestroyed()) return;
  if (ignore) win.setIgnoreMouseEvents(true, { forward: true });
  else win.setIgnoreMouseEvents(false);
});
ipcMain.handle('win:setAlwaysOnTop', (_e, v) => setPinned(v));
ipcMain.handle('win:setAutostart', (_e, v) => {
  setAutostart(v);
  buildTrayMenu();
  pushState();
});
ipcMain.handle('win:setScale', (_e, v) => {
  const s = Number(v);
  if (!(s >= 0.6 && s <= 2)) return;
  state.scale = s;
  saveState();
  applyBounds(anchor());
  pushState();
});
ipcMain.handle('hotkeys:get', () => normalizeHotkeys(state.hotkeys));
ipcMain.handle('hotkeys:set', (_e, nextHotkeys) => {
  state.hotkeys = normalizeHotkeys(nextHotkeys);
  saveState();
  applyHotkeys();
  pushState();
  return state.hotkeys;
});
ipcMain.handle('shell:openExternal', async (_event, url) => {
  if (typeof url !== 'string') return false;
  try {
    const parsed = new URL(url);
    const allowed =
      parsed.protocol === 'https:' &&
      (parsed.hostname === 't.me' || parsed.hostname === 'www.t.me');
    if (!allowed) return false;
    await shell.openExternal(parsed.toString());
    return true;
  } catch {
    return false;
  }
});
ipcMain.on('win:hide', () => minimizeToTaskbar());
ipcMain.on('win:quit', quitApp);
ipcMain.on('win:openExtensionFolder', () => shell.openPath(extDir()));
ipcMain.handle('win:launchYandexApp', () => yandexApp.launchWithSync());
ipcMain.handle('yandex:getLibrary', () => ext.librarySnapshot());
ipcMain.handle('yandex:refreshLibrary', () => ({ ok: ext.requestLibrarySync() }));
ipcMain.on('media:command', (_e, { id, cmd, value }) => {
  if (typeof id !== 'string' || typeof cmd !== 'string') return;
  if (id.startsWith('ext:')) ext.enqueue(id, cmd, value);
  else smtc.send({ cmd, id, value });
});

/* ---------- app lifecycle ---------- */
app.on('second-instance', () => {
  restoreFromTaskbar();
});

app.whenReady().then(() => {
  loadState();
  loadLibraryCache();
  applyHotkeys();

  const bundled = path.join(__dirname, 'dist');
  const DIST = fs.existsSync(path.join(bundled, 'index.html')) ? bundled : path.join(__dirname, '..', 'dist');
  protocol.handle('app', (req) => {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p === '/' || p === '') p = '/index.html';
    const file = path.normalize(path.join(DIST, p));
    if (!file.startsWith(DIST)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://musicbrainz.org/*', 'https://coverartarchive.org/*'] }, (d, cb) => {
    d.requestHeaders['User-Agent'] = `SpinDeck/1.1 (${app.getVersion()}; desktop widget)`;
    cb({ requestHeaders: d.requestHeaders });
  });
  ses.webRequest.onHeadersReceived((d, cb) => {
    if (d.url.startsWith('app://')) {
      cb({ responseHeaders: d.responseHeaders });
      return;
    }
    const h = d.responseHeaders || {};
    if (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') {
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'access-control-allow-origin') delete h[k];
      h['Access-Control-Allow-Origin'] = ['*'];
    }
    cb({ responseHeaders: h });
  });

  createWindow();
  createTray();
  ext.start();
  yandexApp.start();
  smtc.start();
  setupAutoUpdater();

  setInterval(() => {
    emitSessions(false);
    pushState();
  }, 1500);
});

app.on('before-quit', () => {
  quitting = true;
  globalShortcut.unregisterAll();
  smtc.stop();
  yandexApp.stop();
  ext.stop();
});
app.on('window-all-closed', () => {
  /* stay alive in the tray */
});