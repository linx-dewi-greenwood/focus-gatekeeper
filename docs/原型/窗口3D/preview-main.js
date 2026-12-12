// 原型预览：透明、无边框的窗口，直接叠在桌面壁纸上
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 960, height: 600, transparent: true, frame: false, resizable: false,
    hasShadow: false, backgroundColor: '#00000000', title: '一事一毕 · 窗口原型'
  });
  win.loadFile(path.join(__dirname, 'index.html'));
});
app.on('window-all-closed', () => app.quit());
