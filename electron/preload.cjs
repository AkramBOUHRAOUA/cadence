// Bridge between the desktop shell and the page (contextIsolation on, sandboxed).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cadence', {
  desktop: true,
  onChange: (fn) => ipcRenderer.on('cadence:changed', (_e, rev) => fn(rev)),
  onOpenSession: (fn) => ipcRenderer.on('cadence:open-session', (_e, id) => fn(id)),
  pickFolder: () => ipcRenderer.invoke('cadence:pick-folder'),
  version: () => ipcRenderer.invoke('cadence:version'),
});
