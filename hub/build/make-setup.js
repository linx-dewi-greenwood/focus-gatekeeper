// 用 NSIS 把 dist/win-unpacked 打成安装包 dist/YiShiYiBi-Setup-<版本>.exe
// 需要 makensis：Windows 上装 NSIS（https://nsis.sourceforge.io/），Linux 上 apt install nsis。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const version = require('../package.json').version;
const candidates = ['makensis', 'C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'];
const makensis = candidates.find(c => !c.includes('\\') || fs.existsSync(c));
if (!fs.existsSync(path.join(__dirname, '..', 'dist', 'win-unpacked', 'FocusHub.exe'))) {
  console.error('没有找到 dist/win-unpacked/FocusHub.exe，先运行 electron-builder --win zip');
  process.exit(1);
}
execFileSync(makensis, ['-INPUTCHARSET', 'UTF8', `-DVERSION=${version}`, path.join(__dirname, 'setup.nsi')], { stdio: 'inherit' });
