// 让浏览器扩展能在中控没开时把它拉起来：向 Chrome / Edge 登记一个“原生消息主机”。
// 中控每次启动都会调用 registerNativeHost()（只写当前用户的注册表，不需要管理员权限），
// 所以用户只要手动启动过一次中控，以后扩展就能自动启动它。
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const HOST_NAME = 'com.focus_gatekeeper.hub';
// 扩展的 ID 由 extension/manifest.json 里的 "key" 固定，Chrome 和 Edge 里都一样
const EXTENSION_ID = 'jkoppfcpiceehbfcbloeggopnieekhoo';
const REG_ROOTS = [
  'HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts',
  'HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts',
  'HKCU\\Software\\Chromium\\NativeMessagingHosts',
  'HKCU\\Software\\BraveSoftware\\Brave-Browser\\NativeMessagingHosts'
];

function hostManifest(hubDir) {
  return {
    name: HOST_NAME,
    description: '一事一毕：在中控没运行时由浏览器扩展启动中控',
    path: path.join(hubDir, 'native-host.bat'),
    type: 'stdio',
    allowed_origins: [`chrome-extension://${EXTENSION_ID}/`]
  };
}

function regAdd(key, value) {
  return new Promise(resolve => {
    execFile('reg', ['add', key, '/ve', '/t', 'REG_SZ', '/d', value, '/f'], { windowsHide: true },
      err => resolve(!err));
  });
}

// 其他 Chromium 系浏览器（360、QQ、Vivaldi …）有的读 Chrome 的位置，有的有自己的位置。
// 首次设置里可以手动填写浏览器的 NativeMessagingHosts 注册表位置，记在 browsers.json 里，以后每次启动一起登记。
// 只接受当前用户（HKCU）下的位置，不需要管理员权限。
function normalizeRoot(input) {
  // 允许直接粘贴注册表编辑器地址栏里的内容（“计算机\HKEY_CURRENT_USER\…”），斜杠方向、结尾多余的 \ 都不要紧
  let r = String(input || '').trim().replace(/^(计算机|Computer)\\/i, '').replace(/\//g, '\\').replace(/\\+$/, '');
  r = r.replace(/^HKEY_CURRENT_USER\\/i, 'HKCU\\');
  if (!/^HKCU\\Software\\/i.test(r)) return null;
  if (r.toLowerCase().endsWith('\\' + HOST_NAME)) r = r.slice(0, -HOST_NAME.length - 1);
  if (!/\\NativeMessagingHosts$/i.test(r)) r += '\\NativeMessagingHosts';
  return /^[^"%]+$/.test(r) ? r : null;
}
const extraFile = dataDir => path.join(dataDir, 'browsers.json');
function readExtraRoots(dataDir) {
  try { return (JSON.parse(fs.readFileSync(extraFile(dataDir), 'utf8')).hostRoots || []).map(normalizeRoot).filter(Boolean); } catch { return []; }
}
async function addHostRoot({ dataDir, root }) {
  const r = normalizeRoot(root);
  if (!r) return { ok: false, error: '请填写 HKCU\\Software\\…\\NativeMessagingHosts 这样的位置（只支持当前用户 HKCU）' };
  const manifestPath = path.join(dataDir, 'native-host.json');
  if (!fs.existsSync(manifestPath)) return { ok: false, error: '中控还没登记过，请重启一次中控再试' };
  const ok = await regAdd(`${r}\\${HOST_NAME}`, manifestPath);
  if (!ok) return { ok: false, error: '写注册表失败' };
  const roots = [...new Set([...readExtraRoots(dataDir), r])];
  fs.writeFileSync(extraFile(dataDir), JSON.stringify({ hostRoots: roots }, null, 2));
  return { ok: true, root: r, roots };
}

async function registerNativeHost({ hubDir, dataDir, log = console.log }) {
  if (process.platform !== 'win32') return { ok: false, reason: 'not windows' };
  const manifestPath = path.join(dataDir, 'native-host.json');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(hostManifest(hubDir), null, 2));
  const results = await Promise.all([...REG_ROOTS, ...readExtraRoots(dataDir)].map(root => regAdd(`${root}\\${HOST_NAME}`, manifestPath)));
  const ok = results.some(Boolean);
  log(ok ? '已登记自动启动（浏览器扩展可在中控没开时启动它）' : '登记自动启动失败', manifestPath);
  return { ok, manifestPath };
}

module.exports = { HOST_NAME, EXTENSION_ID, hostManifest, registerNativeHost, addHostRoot, readExtraRoots, normalizeRoot };
