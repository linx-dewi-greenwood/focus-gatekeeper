// 一事一毕 · 中控（Electron 主进程）
// 窗口：控制面板（开始一件事、看状态）、置顶卡片窗口（提问/岔路/回程）、倒计时角标；系统托盘图标。
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Tray, Menu, ipcMain, screen, globalShortcut, nativeImage, net, shell, clipboard, ClipboardItem, dialog } = require('electron');
const { createCore, PORT, appLabel } = require('./core');
const { startWatcher } = require('./watcher');
const { registerNativeHost, addHostRoot, readExtraRoots } = require('./native-host');
const { detectBrowsers, peerProcess } = require('./browsers');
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
  panelWin = makeWindow('panel.html', { width: 416, height: 420, minWidth: 380, minHeight: 240, title: '一事一毕 · 中控', autoHideMenuBar: true, backgroundColor: '#f1e6cf',
    frame: false, resizable: true, thickFrame: true }); // 无边框：不要 Windows 的标题栏，顶栏和窗口按钮由面板自己画（见 popup.js）
  panelWin.on('close', e => { if (!quitting) { e.preventDefault(); panelWin.hide(); } });
  // 告诉面板窗口什么时候真的出现 / 藏起（今日开场按“窗口第一次出现”算，开机自启在后台加载页面不算）
  panelWin.on('show', () => panelWin.webContents.send('hub:shown'));
  panelWin.on('hide', () => panelWin.webContents.send('hub:hidden'));
  panelWin.webContents.on('did-finish-load', () => { if (panelWin.isVisible()) panelWin.webContents.send('hub:shown'); });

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
// 无边框面板自己画的窗口按钮：最小化 / 最大化·还原（关闭仍走 hub:hidePanel，和原来点 × 一样只是藏到托盘）
// 渐进组件视图（fit）：窗口正好包住组件，组件多了就变大、少了就变小；回顾 / 画板视图（board）：至少 1000×820
let panelMode = null;
const FocusOpening = require('../../extension/opening.js');
let lastPushed;  // 上一次推给窗口的状态（判断“刚开始了一件事”）
ipcMain.on('hub:panelSize', (_e, info) => {
  if (!panelWin || panelWin.isMaximized() || !info) return;
  const wa = workArea(), [w, h] = panelWin.getSize();
  if (info.mode === 'fit') {
    const nw = Math.max(380, Math.min(Math.ceil(Number(info.w) || 0), wa.width - 20));
    const nh = Math.max(240, Math.min(Math.ceil(Number(info.h) || 0), wa.height - 20));
    if (nw !== w || nh !== h) panelWin.setSize(nw, nh);
  } else if (panelMode !== 'board') {
    panelWin.setSize(Math.max(w, Math.min(1000, wa.width - 40)), Math.max(h, Math.min(820, wa.height - 40)));
  }
  const b = panelWin.getBounds(); // 变大后别超出屏幕
  const x = Math.max(wa.x, Math.min(b.x, wa.x + wa.width - b.width)), y = Math.max(wa.y, Math.min(b.y, wa.y + wa.height - b.height));
  if (x !== b.x || y !== b.y) panelWin.setPosition(x, y);
  panelMode = info.mode === 'fit' ? 'fit' : 'board';
});
ipcMain.on('hub:winCtl', (_e, what) => {
  if (!panelWin) return;
  if (what === 'min') panelWin.minimize();
  else if (what === 'max') { if (panelWin.isMaximized()) panelWin.unmaximize(); else panelWin.maximize(); }
});
ipcMain.on('hub:layout', (e, info) => {
  const wa = workArea();
  if (e.sender === cardWin.webContents && info.type === 'card') {
    if (!info.visible) { cardWin.hide(); log('卡片隐藏'); return; }
    // 窗口永远只和卡片一样大，绝不盖满屏幕：就算出问题，也只挡住卡片这一小块
    const w = Math.min(Math.round(info.w), wa.width - 16), h = Math.min(Math.round(info.h), wa.height - 16);
    if (info.modal || info.center) { // 需要用户处理的卡片：屏幕中间，抢焦点；回程卡（center）也放中间，但不抢焦点
      const b = { x: Math.round(wa.x + (wa.width - w) / 2), y: Math.round(wa.y + (wa.height - h) / 2), width: w, height: h }; // 当前屏幕（鼠标所在）的工作区正中
      cardWin.setBounds(b);
      if (info.modal) { cardWin.show(); cardWin.focus(); } else cardWin.showInactive();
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
      const intro = () => {
        if (!badge.visible || badgeWin.isDestroyed()) return;
        badge.lastHwnd = null; // 新的一件事：上一件事最后待的窗口不算“同一个窗口”，切过去照样弹一下
        badgeWin.showInactive();
        startBadgePolling();
        badge.intro = true;
        badge.peekUntil = Date.now() + 2200; // 刚开始一件事：出场，停 2 秒左右，再收进屏幕顶端
        pollBadge();
      };
      // 在中控窗口里点的“开始”：等窗口关机动画播完、藏起来，灵动岛再出来（最多等 1 秒）
      // 开始了一件事：中控面板、卡片窗口都在播关机动画，等它们都藏好灵动岛再出来（最多等 1 秒）
      const busy = () => [panelWin, cardWin].some(w => w && !w.isDestroyed() && w.isVisible() && !w.isMinimized());
      if (busy()) {
        const t0 = Date.now();
        const wait = () => (!busy() || Date.now() - t0 > 1000) ? setTimeout(intro, 60) : setTimeout(wait, 50);
        wait();
      } else intro();
    }
  } else if (e.sender === badgeWin.webContents && info.type === 'badgePeek') {
    badge.peekUntil = Math.max(badge.peekUntil, Date.now() + (Number(info.ms) || 5000));
    log('角标节点提示');
    pollBadge();
  }
});

/* ---------- 分享图片：复制到剪贴板 / 另存为 ---------- */
ipcMain.handle('hub:share', async (e, { action, dataUrl, name } = {}) => {
  const img = nativeImage.createFromDataURL(String(dataUrl || ''));
  if (img.isEmpty()) return { ok: false, error: '图片是空的' };
  if (action === 'copy') {
    // Electron 44 起剪贴板改成了和网页一样的异步接口（write + ClipboardItem），旧版还是 writeImage
    if (typeof clipboard.writeImage === 'function') clipboard.writeImage(img);
    else await clipboard.write([new ClipboardItem({ 'image/png': new Blob([img.toPNG()], { type: 'image/png' }) })]);
    log('分享图已复制到剪贴板');
    return { ok: true, how: 'copied' };
  }
  const parent = BrowserWindow.fromWebContents(e.sender);
  const safe = String(name || '一事一毕.png').replace(/[\\/:*?"<>|]/g, '-');
  const r = await dialog.showSaveDialog(parent, {
    title: '保存分享图片', defaultPath: path.join(app.getPath('pictures'), safe),
    filters: [{ name: 'PNG 图片', extensions: ['png'] }]
  });
  if (r.canceled || !r.filePath) return { ok: true, how: 'canceled' };
  fs.writeFileSync(r.filePath, img.toPNG());
  log('分享图已保存');
  shell.showItemInFolder(r.filePath);
  return { ok: true, how: 'saved' };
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
function openBrowserExtPage(which, exe, url) {
  const { spawn } = require('child_process');
  let p;
  if (exe) {
    // 首次设置里检测到的浏览器：直接用它的程序路径打开扩展页（任何 Chromium 系浏览器都行）
    if (!fs.existsSync(exe) || !/\.exe$/i.test(exe)) return false;
    p = spawn(exe, [/^(chrome|edge):\/\/extensions\/$/.test(url) ? url : 'chrome://extensions/'], { detached: true, stdio: 'ignore' });
  } else {
    const [name, page] = which === 'chrome' ? ['chrome', 'chrome://extensions/'] : ['msedge', 'edge://extensions/'];
    // start 能通过“App Paths”找到 msedge / chrome，不需要知道它们装在哪
    p = spawn('cmd.exe', ['/d', '/c', `start "" ${name} ${page}`], { windowsHide: true, windowsVerbatimArguments: true, detached: true, stdio: 'ignore' });
  }
  p.on('error', e => log('打开浏览器扩展页失败', which || exe, e.message));
  p.unref();
  return true;
}
let browserList = null; // 检测一次就够了，首次设置窗口每秒刷新状态时不用重复查
ipcMain.handle('hub:setup', async (_e, cmd) => {
  if (cmd === 'status') {
    const browsers = core ? core.status().browsers : [];
    if (browsers.length) markSetupDone();
    return { extDir: EXT_DIR, browsers: browsers.map(appLabel) };
  }
  if (cmd === 'openFolder') return shell.openPath(EXT_DIR);
  if (cmd === 'copyPath') { await clipboard.writeText(EXT_DIR); return true; }
  if (cmd === 'edge' || cmd === 'chrome') { openBrowserExtPage(cmd); return true; }
  if (cmd === 'browsers') {
    browserList ||= detectBrowsers().catch(e => { log('检测浏览器失败', e.message); return []; });
    return { list: await browserList, hostRoots: readExtraRoots(app.getPath('userData')) };
  }
  if (cmd?.type === 'openExt') {
    // 只打开检测列表里的程序，不接受页面随便传来的路径
    const b = (await (browserList || [])).find(x => x.exe === cmd.exe);
    return b ? openBrowserExtPage(null, b.exe, b.extPage) : false;
  }
  if (cmd?.type === 'hostRoot') {
    const r = await addHostRoot({ dataDir: app.getPath('userData'), root: cmd.root });
    log('手动登记浏览器自动启动位置', r.ok ? r.root : r.error);
    return r;
  }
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
    { label: `浏览器扩展：${core.status().browsers.length ? '已连接 ' + core.status().browsers.map(appLabel).join('、') : '未连接'}`, enabled: false },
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
    identifyPeer: remotePort => peerProcess(remotePort, PORT),
    activate: async place => { const ok = await watcher.activate(place); log('切回窗口', place?.app, place?.hwnd, ok ? '成功' : '失败'); return ok; },
    minimize: async place => { const ok = await watcher.minimize(place); log('最小化窗口', place?.app, place?.hwnd, ok ? '成功' : '失败'); return ok; },
    ui: {
      // 网页里已经弹了卡片：中控的卡片窗口若还开着旧卡片，收起来
      clearCard: () => { if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible()) cardWin.webContents.send('hub:card', { kind: 'clear' }); },
      // 灵动岛弹出一会儿（登记完岔路时用）；没在显示（比如 0 档）就什么都不做
      peek: ms => { if (!badge.visible) return; badge.peekUntil = Math.max(badge.peekUntil, Date.now() + (ms || 4000)); pollBadge(); },
      showCard: card => { log('发出卡片', card.kind, `档位${card.level ?? ''}`); cardWin.webContents.send('hub:card', card); return true; },
      pushState: s => {
        // 开始了一件事：安装向导这类辅助窗口直接收起（面板、卡片自己播关机动画后收起，灵动岛照常）
        if (FocusOpening.focusStarted(lastPushed, s) && setupWin && !setupWin.isDestroyed() && setupWin.isVisible()) setupWin.hide();
        lastPushed = s;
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
