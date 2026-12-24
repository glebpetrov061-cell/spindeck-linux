'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vinylBridge', {
  isDesktop: true,
  onSessions(cb) {
    const fn = (_e, p) => cb(p);
    ipcRenderer.on('media:sessions', fn);
    return () => ipcRenderer.removeListener('media:sessions', fn);
  },
  command(id, cmd, value) {
    if (typeof id !== 'string' || typeof cmd !== 'string') return;
    ipcRenderer.send('media:command', { id, cmd, value });
  },
  getState() {
    return ipcRenderer.invoke('win:getState');
  },
  onState(cb) {
    const fn = (_e, s) => cb(s);
    ipcRenderer.on('win:state', fn);
    return () => ipcRenderer.removeListener('win:state', fn);
  },
  setExpanded(v) {
    return ipcRenderer.invoke('win:setExpanded', !!v);
  },
  setAlwaysOnTop(v) {
    return ipcRenderer.invoke('win:setAlwaysOnTop', !!v);
  },
  setAutostart(v) {
    return ipcRenderer.invoke('win:setAutostart', !!v);
  },
  setScale(v) {
    const n = Number(v);
    return ipcRenderer.invoke('win:setScale', Number.isFinite(n) ? n : 1);
  },
  setIgnoreMouse(v) {
    ipcRenderer.send('win:setIgnoreMouse', !!v);
  },
  hide() {
    ipcRenderer.send('win:hide');
  },
  quit() {
    ipcRenderer.send('win:quit');
  },
  openExtensionFolder() {
    ipcRenderer.send('win:openExtensionFolder');
  },
  launchYandexApp() {
    return ipcRenderer.invoke('win:launchYandexApp');
  },
  getYandexLibrary() {
    return ipcRenderer.invoke('yandex:getLibrary');
  },
  refreshYandexLibrary() {
    return ipcRenderer.invoke('yandex:refreshLibrary');
  },
  onYandexLibrary(cb) {
    const fn = (_e, snap) => cb(snap);
    ipcRenderer.on('yandex:library', fn);
    return () => ipcRenderer.removeListener('yandex:library', fn);
  },
  getHotkeys() {
    return ipcRenderer.invoke('hotkeys:get');
  },
  setHotkeys(hotkeys) {
    return ipcRenderer.invoke('hotkeys:set', hotkeys);
  },
  onHotkeyAction(cb) {
    const fn = (_e, action) => cb(action);
    ipcRenderer.on('hotkey:action', fn);
    return () => ipcRenderer.removeListener('hotkey:action', fn);
  },
  openExternal(url) {
    return ipcRenderer.invoke('shell:openExternal', url);
  },
});