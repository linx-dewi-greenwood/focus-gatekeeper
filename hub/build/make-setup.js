// 用 NSIS 把 dist/win-unpacked 打成安装包 dist/YiShiYiBi-Setup-<版本>.exe
// 需要 makensis：Windows 上装 NSIS（https://nsis.sourceforge.io/），Linux 上 apt install nsis。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const version = require('../package.json').version;
// 没装 NSIS 时，也可以用 electron-builder 自己下载到缓存里的那份（跑过一次 electron-builder --win nsis 就会有）
const ebCache = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache');
const cached = [];
try {
  for (const v of fs.readdirSync(ebCache).filter(d => /^nsis-\d/.test(d)))
    for (const d of fs.readdirSync(path.join(ebCache, v))) cached.push(path.join(ebCache, v, d, 'makensis.exe'));
} catch {}
const candidates = ['C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe', ...cached];
const makensis = candidates.find(c => fs.existsSync(c)) || 'makensis';
if (!fs.existsSync(path.join(__dirname, '..', 'dist', 'win-unpacked', 'FocusHub.exe'))) {
  console.error('没有找到 dist/win-unpacked/FocusHub.exe，先运行 electron-builder --win zip');
  process.exit(1);
}
execFileSync(makensis, ['-INPUTCHARSET', 'UTF8', `-DVERSION=${version}`, path.join(__dirname, 'setup.nsi')], { stdio: 'inherit' });
