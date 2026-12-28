const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hub', {
  do: (name, arg) => ipcRenderer.invoke('do', name, arg),
  onFind: fn => ipcRenderer.on('find', () => fn()),
  onState: fn => ipcRenderer.on('state', (e, s) => fn(s)),
});
