const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('studioDesktop', {
  graphics: () => ipcRenderer.invoke('graphics'),
  folder: () => ipcRenderer.invoke('folder'),
  updates: (action) => ipcRenderer.invoke('updates', action),
  window: (action) => ipcRenderer.invoke('window', action),
  framing(listener) {
    const handler = (_, state) => listener(state)
    ipcRenderer.on('window-state', handler)
    return () => ipcRenderer.removeListener('window-state', handler)
  },
  subscribe(listener) {
    const handler = (_, command) => listener(command)
    const shortcut = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.repeat) return
      const key = event.key.toLowerCase()
      const command = key === 's' ? (event.shiftKey ? 'copy' : 'save')
        : key === 'o' ? 'open' : key === ',' ? 'settings' : null
      if (command) {
        event.preventDefault()
        listener(command)
      }
    }
    window.addEventListener('keydown',shortcut,true)
    ipcRenderer.on('command', handler)
    return () => {
      window.removeEventListener('keydown',shortcut,true)
      ipcRenderer.removeListener('command', handler)
    }
  },
  state: (dirty) => ipcRenderer.send('dirty', dirty),
  recover: () => ipcRenderer.invoke('recover'),
  snapshot: (draft) => ipcRenderer.invoke('snapshot',draft),
})
