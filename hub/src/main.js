// 一事一毕 · 中控（Electron 主进程）
// 窗口：控制面板（开始一件事、看状态）、置顶卡片窗口（提问/岔路/回程）、倒计时角标；系统托盘图标。
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, net, shell } = require('electron');
const { createCore } = require('./core');
const { startWatcher } = require('./watcher');
const { registerNativeHost } = require('./native-host');
const { IGNORED_APPS } = require('../../extension/engine.js');

// --background：由浏览器扩展自动拉起时带上，启动后不弹出控制面板
const BACKGROUND = process.argv.includes('--background');

const ROOT = path.join(__dirname, '..');
// 扩展文件夹：开发时是 Focus\extension；安装版里是 resources\extension（两种情况都在 ROOT 的上一级）
const EXT_DIR = path.join(ROOT, '..', 'extension');
const ICON = path.join(EXT_DIR, 'icons', 'icon48.png');
// 开机自启：开发时要把 hub 目录传给 electron.exe；安装版直接运行 FocusHub.exe（注册表里的名字固定为 YiShiYiBi，卸载时据此清理）
const loginOpts = () => (app.isPackaged
  ? { path: process.execPath, args: ['--background'], name: 'YiShiYiBi' }
  : { path: process.execPath, args: [app.getAppPath()] });
// 日志：同时打印到命令行和 %APPDATA%\focus-hub\hub.log（出问题时把这个文件发出来）
let logFile = null;
function log(...a) {
  const line = a.map(x => (x instanceof Error ? x.stack : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
  console.log('[中控]', line);
  if (!logFile) return;
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 1024 * 1024) fs.renameSync(logFile, logFile + '.old');
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let core, watcher, tray, panelWin, cardWin, badgeWin, setupWin;
let quitting = false;
const ownWindows = () => [panelWin, cardWin, badgeWin, setupWin].filter(w => w && !w.isDestroyed());

function hwndOf(win) {
  try {
    const b = win.getNativeWindowHandle();
    return String(b.length >= 8 ? b.readBigUInt64LE(0) : b.readUInt32LE(0));
  } catch { return ''; }
}
function workArea() {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
}
function makeWindow(file, opts) {
  const w = new BrowserWindow({
    show: false, icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
    ...opts
  });
  w.loadFile(path.join(ROOT, 'ui', file));
  return w;
}

function createWindows() {
  panelWin = makeWindow('panel.html', { width: 380, height: 680, minWidth: 340, title: '一事一毕 · 中控', autoHideMenuBar: true, backgroundColor: '#fbfaf6' });
  panelWin.on('close', e => { if (!quitting) { e.preventDefault(); panelWin.hide(); } });

  cardWin = makeWindow('card.html', {
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, width: 376, height: 600
  });
  cardWin.setAlwaysOnTop(true, 'screen-saver');
  cardWin.on('close', e => { if (!quitting) { e.preventDefault(); cardWin.hide(); } });
  // 卡片窗口卡死或崩溃时：立刻隐藏（不能让一个盖满屏幕的窗口挡住用户），然后重新加载
  cardWin.webContents.on('unresponsive', () => { log('卡片窗口无响应，已隐藏并重新加载'); cardWin.hide(); cardWin.webContents.reload(); });
  cardWin.webContents.on('render-process-gone', (_e, d) => { log('卡片窗口崩溃：', d?.reason); cardWin.hide(); cardWin.webContents.reload(); });

  badgeWin = makeWindow('badge.html', {
    frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, focusable: false, width: 420, height: 48
  });
  badgeWin.setAlwaysOnTop(true, 'screen-saver');
  badgeWin.setIgnoreMouseEvents(true, { forward: true }); // 平时藏着，鼠标直接穿过去
  badgeWin.on('close', e => { if (!quitting) { e.preventDefault(); badgeWin.hide(); } });
}

/* ---------- 顶部角标：平时藏在屏幕上沿，鼠标碰到上沿或到了倒计时节点时滑下来 ---------- */
const EDGE_ZONE = 80;    // 角标左右各多出多少像素也算“碰到上沿”
const EDGE_DWELL = 90;   // 鼠标在上沿停留多久才唤出（毫秒），避免点浏览器标签时误触
const LEAVE_DELAY = 350; // 鼠标离开角标多久后收起（毫秒）
const SWITCH_PEEK_MS = 2500; // 切到别的窗口时，灵动岛露出来提醒一下当前在做什么
const badge = { visible: false, w: 0, h: 0, hover: false, peekUntil: 0, shown: false, dwellAt: 0, leaveAt: 0, timer: null, intro: false, lastHwnd: null };

function badgeDisplay() { return screen.getPrimaryDisplay(); }
function placeBadge() {
  const wa = badgeDisplay().workArea;
  badgeWin.setBounds({ x: Math.round(wa.x + (wa.width - badge.w) / 2), y: wa.y, width: badge.w, height: badge.h });
}
function setBadgeShown(shown) {
  if (shown === badge.shown) return;
  badge.shown = shown;
  badgeWin.setIgnoreMouseEvents(!shown, { forward: true });
  // intro：开始一件事时的出场，以及之后第一次收起（缩成一粒收进顶端）
  badgeWin.webContents.send('hub:badgeReveal', { shown, intro: badge.intro });
  if (!shown) badge.intro = false;
}
function pollBadge() {
  if (!badge.visible || badgeWin.isDestroyed()) return;
  const now = Date.now();
  const p = screen.getCursorScreenPoint();
  const d = badgeDisplay(), b = badgeWin.getBounds();
  const atEdge = p.y <= d.bounds.y + 1 && p.x >= b.x - EDGE_ZONE && p.x <= b.x + b.width + EDGE_ZONE;
  const inside = p.x >= b.x - 8 && p.x <= b.x + b.width + 8 && p.y >= b.y - 2 && p.y <= b.y + b.height + 8;
  if (!badge.hover) {
    if (atEdge) { badge.dwellAt ||= now; if (now - badge.dwellAt >= EDGE_DWELL) badge.hover = true; }
    else badge.dwellAt = 0;
    if (badge.shown && inside) { badge.hover = true; badge.intro = false; } // 弹出提示时鼠标移上去：保持展开
    badge.leaveAt = 0;
  } else if (atEdge || inside) badge.leaveAt = 0;
  else {
    badge.leaveAt ||= now;
    if (now - badge.leaveAt >= LEAVE_DELAY) { badge.hover = false; badge.dwellAt = 0; }
  }
  setBadgeShown(badge.hover || now < badge.peekUntil);
}
// 切到一个新的窗口（不是中控自己的、也不是任务栏/开始菜单这类）：灵动岛弹下来提醒一下
function peekOnSwitch(w) {
  if (!badge.visible || w.self || !w.hwnd) return;
  const hwnd = String(w.hwnd);
  if (hwnd === badge.lastHwnd) return; // 同一个窗口只是标题变了
  badge.lastHwnd = hwnd;
  const app = String(w.app || '').toLowerCase().replace(/\.exe$/, '');
  if (!app || IGNORED_APPS.includes(app)) return;
  badge.peekUntil = Math.max(badge.peekUntil, Date.now() + SWITCH_PEEK_MS);
  pollBadge();
}
function startBadgePolling() {
  if (!badge.timer) badge.timer = setInterval(pollBadge, 50);
}
function stopBadgePolling() {
  clearInterval(badge.timer); badge.timer = null;
  Object.assign(badge, { hover: false, peekUntil: 0, dwellAt: 0, leaveAt: 0, intro: false });
  setBadgeShown(false);
}

// 强制关闭当前卡片（Alt+Shift+B / 托盘菜单）：任何情况下都能把盖住屏幕的卡片窗口收起来
function hideCards() {
  log('强制关闭卡片');
  try { cardWin.webContents.send('hub:card', { kind: 'clear' }); } catch {}
  cardWin.hide();
}

function showPanel() {
  panelWin.show();
  panelWin.focus();
  panelWin.webContents.send('hub:refresh');
}

/* ---------- 网页 → 主进程 ---------- */
ipcMain.handle('hub:msg', (_e, msg) => core.handleUi(msg));
ipcMain.on('hub:hidePanel', () => panelWin?.hide());
ipcMain.on('hub:layout', (e, info) => {
  const wa = workArea();
  if (e.sender === cardWin.webContents && info.type === 'card') {
    if (!info.visible) { cardWin.hide(); log('卡片隐藏'); return; }
    // 窗口永远只和卡片一样大，绝不盖满屏幕：就算出问题，也只挡住卡片这一小块
    const w = Math.min(Math.round(info.w), wa.width - 16), h = Math.min(Math.round(info.h), wa.height - 16);
    if (info.modal) { // 需要用户处理的卡片：屏幕中间，抢焦点
      const b = { x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 3), width: w, height: h };
      cardWin.setBounds(b);
      cardWin.show();
      cardWin.focus();
      log('卡片显示（中间）', info.kind, b);
    } else {          // 提示类卡片：右下角，不抢焦点
      const b = { x: wa.x + wa.width - w - 8, y: wa.y + wa.height - h - 8, width: w, height: h }; // 角标已移到屏幕上方，不用再给它让位
      cardWin.setBounds(b);
      cardWin.showInactive();
      log('卡片显示（角落）', info.kind, b);
    }
  } else if (e.sender === badgeWin.webContents && info.type === 'badge') {
    if (!info.visible) { badge.visible = false; stopBadgePolling(); badgeWin.hide(); return; }
    const first = !badge.visible;
    Object.assign(badge, { visible: true, w: Math.round(info.w), h: Math.round(info.h) });
    placeBadge();
    if (first) {
      badgeWin.showInactive();
      startBadgePolling();
      badge.intro = true;
      badge.peekUntil = Date.now() + 2200; // 刚开始一件事：出场，停 2 秒左右，再收进屏幕顶端
      pollBadge();
    }
  } else if (e.sender === badgeWin.webContents && info.type === 'badgePeek') {
    badge.peekUntil = Math.max(badge.peekUntil, Date.now() + (Number(info.ms) || 5000));
    log('角标节点提示');
    pollBadge();
  }
});

/* ---------- 首次使用：引导安装浏览器扩展 ---------- */
// 扩展没上架商店，朋友需要用“开发者模式 → 加载解压缩的扩展”装一次。这个小窗口把步骤和按钮放在一起，
// 并实时显示扩展是否已经连上中控。扩展第一次连上后记下来，以后启动不再自动弹出。
const setupFlag = () => path.join(app.getPath('userData'), 'setup.json');
function setupDone() { try { return !!JSON.parse(fs.readFileSync(setupFlag(), 'utf8')).extSeen; } catch { return false; } }
function markSetupDone() { try { fs.writeFileSync(setupFlag(), JSON.stringify({ extSeen: true, at: new Date().toISOString() })); } catch {} }
function showSetup() {
  if (setupWin && !setupWin.isDestroyed()) { setupWin.show(); setupWin.focus(); return; }
  setupWin = makeWindow('setup.html', { width: 560, height: 640, minWidth: 460, title: '一事一毕 · 安装浏览器扩展', autoHideMenuBar: true, backgroundColor: '#fbfaf6' });
  setupWin.once('ready-to-show', () => setupWin.show());
  setupWin.on('closed', () => { setupWin = null; });
}
function openBrowserExtPage(which) {
  const { spawn } = require('child_process');
  const [exe, url] = which === 'chrome' ? ['chrome', 'chrome://extensions/'] : ['msedge', 'edge://extensions/'];
  // start 能通过“App Paths”找到 msedge / chrome，不需要知道它们装在哪
  const p = spawn('cmd.exe', ['/d', '/c', `start "" ${exe} ${url}`], { windowsHide: true, windowsVerbatimArguments: true, detached: true, stdio: 'ignore' });
  p.on('error', e => log('打开浏览器扩展页失败', which, e.message));
  p.unref();
}
ipcMain.handle('hub:setup', (_e, cmd) => {
  if (cmd === 'status') {
    const browsers = core ? core.status().browsers : [];
    if (browsers.length) markSetupDone();
    return { extDir: EXT_DIR, browsers };
  }
  if (cmd === 'openFolder') return shell.openPath(EXT_DIR);
  if (cmd === 'copyPath') { require('electron').clipboard.writeText(EXT_DIR); return true; }
  if (cmd === 'edge' || cmd === 'chrome') { openBrowserExtPage(cmd); return true; }
  if (cmd === 'close') { setupWin?.close(); return true; }
  return null;
});

/* ---------- 托盘 ---------- */
function refreshTray(s) {
  if (!tray) return;
  const line = s?.focus ? (s.detours?.at(-1) || s.focus) : null;
  tray.setToolTip(line ? `一事一毕 · ${s.detours.length ? '岔路' : '主线'}：${line.title}` : '一事一毕 · 没有进行中的事');
  const login = app.getLoginItemSettings(loginOpts()).openAtLogin;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开控制面板', click: showPanel },
    { label: '我被打断了（Alt+B）', enabled: !!s?.focus, click: () => core.handleUi({ type: 'openDetourForm' }) },
    { label: '岔路完成，回去', enabled: !!s?.detours?.length, click: () => core.handleUi({ type: 'endDetour', outcome: 'done' }) },
    { label: '关闭当前卡片（Alt+Shift+B）', click: hideCards },
    { label: '安装浏览器扩展…', click: showSetup },
    { label: '打开日志', click: () => shell.openPath(logFile) },
    { type: 'separator' },
    { label: `浏览器扩展：${core.status().browsers.length ? '已连接 ' + core.status().browsers.join('、') : '未连接'}`, enabled: false },
    { label: `前台窗口检测：${watcher?.supported ? '运行中' : '不支持此系统'}`, enabled: false },
    {
      label: '开机自动启动', type: 'checkbox', checked: login,
      click: item => app.setLoginItemSettings({ ...loginOpts(), openAtLogin: item.checked })
    },
    { type: 'separator' },
    { label: '退出中控', click: () => { quitting = true; app.quit(); } }
  ]));
}

app.whenReady().then(() => {
  logFile = path.join(app.getPath('userData'), 'hub.log');
  log('—— 中控启动 ——', `Electron ${process.versions.electron}`, `Windows ${process.getSystemVersion?.() || ''}`);
  createWindows();

  watcher = startWatcher({
    log,
    onWindow: w => {
      // 中控自己的窗口（卡片、面板、角标）不算切换
      const self = w.pid === process.pid || ownWindows().some(x => hwndOf(x) === String(w.hwnd));
      log('前台', self ? '(中控自己)' : w.app, w.hwnd); // 只记进程名，不记窗口标题
      core?.onForeground({ ...w, self });
      peekOnSwitch({ ...w, self });
    }
  });

  core = createCore({
    statePath: path.join(app.getPath('userData'), 'state.json'),
    log,
    activate: async place => { const ok = await watcher.activate(place); log('切回窗口', place?.app, place?.hwnd, ok ? '成功' : '失败'); return ok; },
    minimize: async place => { const ok = await watcher.minimize(place); log('最小化窗口', place?.app, place?.hwnd, ok ? '成功' : '失败'); return ok; },
    ui: {
      showCard: card => { log('发出卡片', card.kind, `档位${card.level ?? ''}`); cardWin.webContents.send('hub:card', card); return true; },
      pushState: s => {
        for (const w of ownWindows()) w.webContents.send('hub:state', s);
        refreshTray(s);
      }
    }
  });

  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.on('click', showPanel);
  core.engine.getState().then(refreshTray);
  setInterval(() => core.engine.getState().then(refreshTray), 30000);

  // 保险：卡片窗口可见时，每 1.5 秒确认里面真的有卡片；空的就立刻隐藏，绝不留下看不见的窗口挡住别的程序
  setInterval(async () => {
    if (!cardWin || cardWin.isDestroyed() || !cardWin.isVisible()) return;
    const has = await cardWin.webContents.executeJavaScript(
      "!!document.getElementById('focus-shield-root')?.shadowRoot?.querySelector('[data-card]')").catch(() => false);
    if (!has) { log('卡片窗口是空的，自动隐藏'); cardWin.hide(); }
  }, 1500);

  globalShortcut.register('Alt+B', () => core.handleUi({ type: 'openDetourForm' }));
  globalShortcut.register('Alt+Shift+B', hideCards);

  // 断网检测：每 5 秒看一次
  let online = net.isOnline();
  setInterval(() => {
    const now = net.isOnline();
    if (online && !now) core.onOffline();
    online = now;
  }, 5000);

  // 换分辨率、插拔显示器、任务栏挪位置：重新把角标摆到主屏正上方
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, () => { if (badge.visible) placeBadge(); });

  global.__focusHub = { core, panelWin, cardWin, badgeWin }; // 调试用：在开发者工具/测试脚本里可以访问
  // 安装版的 native-host.bat 在 resources 目录（app.asar 里的文件浏览器运行不了）
  registerNativeHost({ hubDir: app.isPackaged ? process.resourcesPath : ROOT, dataDir: app.getPath('userData'), log }).catch(e => log('登记自动启动出错', e));
  if (!process.env.FOCUS_HUB_HIDDEN && !BACKGROUND) showPanel();
  if (BACKGROUND) log('由浏览器扩展自动启动');
  // 从没连上过浏览器扩展：等几秒（扩展可能正在连），还没连上就弹出安装引导
  if (!BACKGROUND && !setupDone()) setTimeout(() => { if (!core.status().browsers.length) showSetup(); else markSetupDone(); }, 4000);
  log('中控已启动，状态文件：', path.join(app.getPath('userData'), 'state.json'));
});

app.on('second-instance', (_e, argv) => { if (!argv.includes('--background')) showPanel(); });
app.on('window-all-closed', e => e.preventDefault()); // 常驻托盘
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  watcher?.stop();
  core?.close();
});
