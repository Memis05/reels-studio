const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('studioDesktop', {
  folder: () => ipcRenderer.invoke('folder'),
  updates: action => ipcRenderer.invoke('updates', action),
  subscribe(listener) {
    const handler = (_,command) => listener(command)
    ipcRenderer.on('command',handler)
    return () => ipcRenderer.removeListener('command',handler)
  },
  state: dirty => ipcRenderer.send('dirty',dirty),
})
