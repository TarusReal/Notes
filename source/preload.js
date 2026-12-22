'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getInitialPath: () => ipcRenderer.invoke('get-initial-path'),
  openDialog: () => ipcRenderer.invoke('open-dialog'),
  readFile: (p) => ipcRenderer.invoke('read-file', p),
  saveDialog: (defaultPath) => ipcRenderer.invoke('save-dialog', defaultPath),
  writeFile: (p, data) => ipcRenderer.invoke('write-file', p, data),
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  recentList: () => ipcRenderer.invoke('recent-list'),
  recentAdd: (p) => ipcRenderer.invoke('recent-add', p),
  recentRemove: (p) => ipcRenderer.invoke('recent-remove', p),
  recentClear: () => ipcRenderer.invoke('recent-clear'),
  fileExists: (p) => ipcRenderer.invoke('file-exists', p),
  askUnsaved: () => ipcRenderer.invoke('ask-unsaved'),
  setDirty: (v, name, path) => ipcRenderer.send('set-dirty', v, name, path),
  closeCancelled: () => ipcRenderer.send('close-cancelled'),
  checkUpdates: () => ipcRenderer.send('check-updates'),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, u) => cb(u)),
  setTitle: (t) => ipcRenderer.send('set-title', t),
  closeNow: () => ipcRenderer.send('close-now'),
  onCommand: (cb) => ipcRenderer.on('command', (_e, name) => cb(name)),
  onOpenPath: (cb) => ipcRenderer.on('open-path', (_e, p) => cb(p)),
});
