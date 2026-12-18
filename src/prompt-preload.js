const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('promptApi', {
  onShow: (cb) => ipcRenderer.on('prompt', (_e, d) => cb(d)),
  answer: (a) => ipcRenderer.send('prompt-answer', a)
});
