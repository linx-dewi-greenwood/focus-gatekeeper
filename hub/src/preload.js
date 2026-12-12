// 中控窗口与主进程之间的桥
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hubBridge', {
  send: msg => ipcRenderer.invoke('hub:msg', msg),
  layout: info => ipcRenderer.send('hub:layout', info),
  hidePanel: () => ipcRenderer.send('hub:hidePanel'),
  winCtl: what => ipcRenderer.send('hub:winCtl', what),
  panelSize: info => ipcRenderer.send('hub:panelSize', info),
  onCard: cb => ipcRenderer.on('hub:card', (_e, card) => cb(card)),
  onState: cb => ipcRenderer.on('hub:state', (_e, state) => cb(state)),
  onShown: cb => ipcRenderer.on('hub:shown', () => cb()),
  onHidden: cb => ipcRenderer.on('hub:hidden', () => cb()),
  onRefresh: cb => ipcRenderer.on('hub:refresh', () => cb()),
  setup: cmd => ipcRenderer.invoke('hub:setup', cmd),
  share: req => ipcRenderer.invoke('hub:share', req),
  onReveal: cb => ipcRenderer.on('hub:badgeReveal', (_e, r) => cb(r))
});
