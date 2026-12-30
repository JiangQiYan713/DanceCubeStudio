'use strict';
/* What the page may ask of the Windows client: the same names as the Android client, so the site needs no
   second way of updating (dist/js/settings/update-center.js, update-terminal.js, app/storage-report.js). */
const { contextBridge, ipcRenderer } = require('electron');

if (location.origin === 'app://studio' || location.href.startsWith('app://studio/')) {
  const ask = (name, ...args) => ipcRenderer.sendSync('dc', name, ...args),
    tell = (name, ...args) => ipcRenderer.send('dc', name, ...args);
  contextBridge.exposeInMainWorld('DC_DESKTOP', true);
  contextBridge.exposeInMainWorld('DCUpdate', {
    info: () => ask('info'),
    lastExit: () => ask('lastExit'),
    setAuto: (on) => tell('setAuto', !!on),
    pageChecks: () => {},
    check: () => tell('check'),
    cancel: () => tell('cancel'),
    updateSite: () => tell('updateSite'),
    updateApp: () => tell('updateApp'),
    installSite: (ref) => tell('installSite', String(ref)),
  });
  contextBridge.exposeInMainWorld('DCStorage', {
    info: () => ask('storage'),
    clearCache: () => tell('clearCache'),
    openData: () => tell('openData'),
  });
}
