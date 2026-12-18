const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('handle', { show: () => ipcRenderer.send('sidebar-toggle') });
