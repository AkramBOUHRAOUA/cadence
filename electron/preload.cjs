// Bridge between the desktop shell and the page (contextIsolation on, sandboxed).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cadence', {
  desktop: true,
  onChange: (fn) => ipcRenderer.on('cadence:changed', (_e, rev) => fn(rev)),
  onOpenSession: (fn) => ipcRenderer.on('cadence:open-session', (_e, id) => fn(id)),
  pickFolder: () => ipcRenderer.invoke('cadence:pick-folder'),
  version: () => ipcRenderer.invoke('cadence:version'),
  setTheme: () => ipcRenderer.invoke('cadence:set-theme'),
  update: {
    get: () => ipcRenderer.invoke('cadence:update-get'),
    check: () => ipcRenderer.invoke('cadence:update-check'),
    install: () => ipcRenderer.invoke('cadence:update-install'),
    onChange: (fn) => ipcRenderer.on('cadence:update', (_e, u) => fn(u)),
  },
});
