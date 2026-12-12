// 浏览器相关的小工具（只在 Windows 上有用）：
// 1. detectBrowsers()：找出电脑上装了哪些浏览器，判断哪些是 Chromium 内核（能装我们的扩展）
// 2. peerProcess()：浏览器扩展连上中控时，查出是哪个进程连的（chrome / msedge / 360chrome / qqbrowser …），
//    这样不管朋友用的是哪个 Chromium 系浏览器，中控都能认出它的窗口。
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const run = (file, args, opts = {}) => new Promise(resolve => {
  execFile(file, args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, out) => resolve(err ? '' : String(out || '')));
});

/* ---------- 找浏览器 ---------- */
// Windows 把“可以设为默认浏览器的程序”登记在 Clients\StartMenuInternet 下（每个用户、整机、32 位各一处）。
// 用 PowerShell 读，输出 UTF-8 JSON，避免中文路径在 reg.exe 输出里乱码。
const PS_LIST = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$out = @()
foreach ($root in 'HKCU:\\SOFTWARE\\Clients\\StartMenuInternet','HKLM:\\SOFTWARE\\Clients\\StartMenuInternet','HKLM:\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet') {
  if (-not (Test-Path $root)) { continue }
  foreach ($k in Get-ChildItem $root -ErrorAction SilentlyContinue) {
    $name = (Get-ItemProperty $k.PSPath -ErrorAction SilentlyContinue).'(default)'
    $cmd = (Get-ItemProperty (Join-Path $k.PSPath 'shell\\open\\command') -ErrorAction SilentlyContinue).'(default)'
    if ($cmd) { $out += @{ name = "$name"; key = $k.PSChildName; cmd = "$cmd" } }
  }
}
ConvertTo-Json -Compress -InputObject @($out)
`;

// 常见浏览器在不登记 StartMenuInternet 时也去默认安装位置找一找
const COMMON_PATHS = () => {
  const L = process.env.LOCALAPPDATA || '', P = process.env.ProgramFiles || 'C:\\Program Files', P86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  return [
    ['360 极速浏览器', path.join(L, '360Chrome\\Chrome\\Application\\360chrome.exe')],
    ['360 极速浏览器 X', path.join(L, '360ChromeX\\Chrome\\Application\\360ChromeX.exe')],
    ['360 安全浏览器', path.join(P86, '360\\360se6\\Application\\360se.exe')],
    ['QQ 浏览器', path.join(P86, 'Tencent\\QQBrowser\\QQBrowser.exe')],
    ['搜狗浏览器', path.join(P86, 'SogouExplorer\\SogouExplorer.exe')],
    ['Vivaldi', path.join(L, 'Vivaldi\\Application\\vivaldi.exe')],
    ['Opera', path.join(L, 'Programs\\Opera\\opera.exe')],
    ['Opera GX', path.join(L, 'Programs\\Opera GX\\opera.exe')],
    ['Brave', path.join(P, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe')],
    ['Chromium', path.join(L, 'Chromium\\Application\\chrome.exe')],
    ['Yandex', path.join(L, 'Yandex\\YandexBrowser\\Application\\browser.exe')]
  ];
};

function exeFromCommand(cmd) {
  const s = String(cmd || '').trim();
  const m = s.startsWith('"') ? s.match(/^"([^"]+)"/) : s.match(/^(.+?\.exe)/i);
  return m ? m[1] : null;
}

// Chromium 系浏览器的程序目录（或里面的版本号子目录）里有 *.pak 资源包和 xxx_elf.dll；
// Firefox、IE 都没有。认不准时宁可当成“可能可以”，让用户自己试。
function isChromium(exe) {
  const dir = path.dirname(exe);
  const looks = d => {
    try { return fs.readdirSync(d).some(f => /(^|_)elf\.dll$|^chrome\.dll$|^resources\.pak$|\.pak$/i.test(f)); } catch { return false; }
  };
  if (looks(dir)) return true;
  try {
    for (const sub of fs.readdirSync(dir)) if (/^\d+(\.\d+){2,}$/.test(sub) && looks(path.join(dir, sub))) return true;
  } catch {}
  return false;
}

// 扩展管理页的地址：Edge 用 edge://，其余 Chromium 系浏览器基本都认 chrome://
const extPageFor = proc => (proc === 'msedge' ? 'edge://extensions/' : 'chrome://extensions/');

async function detectBrowsers() {
  if (process.platform !== 'win32') return [];
  const found = [];
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_LIST]);
  let list = [];
  try { list = JSON.parse(out.replace(/^\uFEFF/, '').trim() || '[]'); } catch {}
  if (!Array.isArray(list)) list = [list];
  for (const b of list) {
    const exe = exeFromCommand(b.cmd);
    if (exe) found.push({ name: b.name || b.key, exe });
  }
  for (const [name, exe] of COMMON_PATHS()) found.push({ name, exe });
  const seen = new Set(), result = [];
  for (const b of found) {
    if (!b.exe || !fs.existsSync(b.exe)) continue;
    const id = b.exe.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    const proc = path.basename(b.exe).toLowerCase().replace(/\.exe$/, '');
    if (proc === 'iexplore') continue;
    result.push({ name: b.name, exe: b.exe, proc, chromium: proc !== 'firefox' && isChromium(b.exe), extPage: extPageFor(proc) });
  }
  return result;
}

/* ---------- 查出是哪个浏览器连上来的 ---------- */
// netstat 里找“本机 remotePort → 中控端口”这条连接，拿到对方的进程号，再用 tasklist 查进程名。
// Chromium 的网络服务是浏览器自己的子进程，进程名和浏览器主程序一样（chrome.exe、360chrome.exe …）。
async function peerProcess(remotePort, hubPort) {
  if (process.platform !== 'win32' || !remotePort) return null;
  const net = await run('netstat.exe', ['-ano', '-p', 'TCP']);
  let pid = null;
  for (const line of net.split(/\r?\n/)) {
    const c = line.trim().split(/\s+/);
    if (c.length >= 5 && c[1].endsWith(':' + remotePort) && c[2].endsWith(':' + hubPort)) { pid = c[4]; break; }
  }
  if (!pid || !/^\d+$/.test(pid)) return null;
  const t = await run('tasklist.exe', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
  const m = t.match(/^"([^"]+)"/m);
  return m ? m[1].toLowerCase().replace(/\.exe$/, '') : null;
}

module.exports = { detectBrowsers, peerProcess, isChromium, exeFromCommand, extPageFor };
