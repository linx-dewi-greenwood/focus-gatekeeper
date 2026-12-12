// 一事一毕 · 中控核心（纯 Node.js，不依赖 Electron，方便测试）
// 负责：规则引擎（与浏览器扩展共用 extension/engine.js）、状态文件、计时器、
//       前台窗口切换的判断、与浏览器扩展的 WebSocket 通信、把卡片分发到网页或中控窗口。
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const E = require('../../extension/engine.js');

const PORT = 47321;
const DEBOUNCE_MS = 700; // 窗口停留这么久才算一次切换（避免 Alt+Tab 一闪而过也提问）
const RPC_METHODS = ['getState', 'touch', 'recordPrompt', 'decision', 'labelSwitch', 'forget', 'setSeason', 'setLayout', 'startFocus', 'focusAction', 'rest', 'restore',
  'discardSuspended', 'pause', 'observe', 'registerDetour', 'endDetour', 'extendDetour', 'detourFormCard', 'offlineCard', 'listAction'];
const APP_NAMES = {
  winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', onenote: 'OneNote', outlook: 'Outlook', olk: 'Outlook',
  code: 'VS Code', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', brave: 'Brave',
  vivaldi: 'Vivaldi', opera: 'Opera', '360chrome': '360 极速浏览器', '360chromex': '360 极速浏览器', '360se': '360 安全浏览器',
  qqbrowser: 'QQ 浏览器', sogouexplorer: '搜狗浏览器', '2345explorer': '2345 浏览器', liebao: '猎豹浏览器', quark: '夸克',
  wechat: '微信', weixin: '微信', qq: 'QQ', dingtalk: '钉钉', feishu: '飞书', lark: '飞书',
  teams: 'Teams', 'ms-teams': 'Teams', slack: 'Slack', discord: 'Discord', telegram: 'Telegram', whatsapp: 'WhatsApp',
  notion: 'Notion', obsidian: 'Obsidian', zotero: 'Zotero', acrord32: 'Acrobat Reader', acrobat: 'Acrobat',
  sumatrapdf: 'SumatraPDF', windowsterminal: '终端', cmd: '命令提示符', powershell: 'PowerShell', pwsh: 'PowerShell',
  rstudio: 'RStudio', pycharm64: 'PyCharm', spotify: 'Spotify', cloudmusic: '网易云音乐', steam: 'Steam', bilibili: '哔哩哔哩'
};
const appLabel = app => APP_NAMES[app] || app;

function createCore({ statePath, statsPath = null, ui, activate, minimize = async () => false, port = PORT, log = console.log, engineOptions = {}, identifyPeer = null }) {
  // ui:       { showCard(card) → bool, pushState(state) }  中控自己的窗口
  // identifyPeer: (remotePort) → Promise<进程名|null>      查出连上来的扩展属于哪个浏览器进程（见 browsers.js）
  // activate: (place) → Promise<bool>                        把某个应用窗口切到前台
  // minimize: (place) → Promise<bool>                        把某个应用窗口最小化
  const timers = new Map();
  const exts = new Map();    // 已连接的浏览器扩展：ws → { ws, seq, waiting, browser }（Chrome、Edge 可以同时连）
  let fg = null;             // 当前前台窗口
  let lastFgHwnd = null;     // 上一个前台窗口（包括中控自己的卡片）
  let lastWork = null;       // 最近一个“用户在用的”窗口（不含中控自己和系统界面）
  let browserWin = null;     // 最近一次在前台的浏览器窗口
  let pending = null;        // 应用级提问卡 { place, prevPlace, key }
  let debounce = null;
  const suppress = {};       // app → 时间：程序自己切过去的，短时间内不提问
  const asked = new Set();   // 这条线里已经问过的应用
  const recent = [];         // 最近用过的应用

  /* ---------- 状态与引擎 ---------- */
  function readFile() {
    try { return JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { return null; }
  }
  function writeFile(s) {
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const tmp = statePath + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(s));
    fs.renameSync(tmp, statePath);
  }
  /* ---------- 长期统计：每结束一件事追加一行（JSON Lines），和状态文件分开，不会越存越慢 ---------- */
  statsPath = statsPath || path.join(path.dirname(statePath), 'stats.jsonl');
  function appendStats(rec) {
    try {
      fs.mkdirSync(path.dirname(statsPath), { recursive: true });
      fs.appendFileSync(statsPath, JSON.stringify(rec) + '\n');
    } catch (e) { log('写统计记录失败', e); }
  }
  function readStats() {
    let text = '';
    try { text = fs.readFileSync(statsPath, 'utf8'); } catch { return []; }
    const out = [], seen = new Set();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r && r.id && !seen.has(r.id)) { seen.add(r.id); out.push(r); } } catch {}
    }
    return out;
  }
  // 第一次用上统计功能：把状态里已有的最近 30 条记录导进来，统计页不至于一片空白
  if (!fs.existsSync(statsPath)) {
    const old = (readFile()?.history || []).slice().reverse().filter(h => h && h.focusId && h.endedAt);
    try {
      fs.mkdirSync(path.dirname(statsPath), { recursive: true });
      fs.writeFileSync(statsPath, old.map(h => JSON.stringify(E.finishRecord(h)) + '\n').join(''));
    } catch (e) { log('初始化统计文件失败', e); }
  }

  const engine = E.createEngine({
    onFinish: rec => appendStats(rec),
    load: async () => readFile(),
    save: async s => { writeFile(s); broadcast(s); },
    schedule: (name, when) => {
      clearTimeout(timers.get(name));
      timers.set(name, setTimeout(() => { timers.delete(name); engine.onAlarm(name).catch(e => log('alarm', e)); }, Math.max(0, when - Date.now())));
    },
    clear: name => { clearTimeout(timers.get(name)); timers.delete(name); },
    show: (card, place) => show(card, place),
    switchTo: (place, opts) => switchTo(place, opts)
  }, engineOptions);
  function broadcast(s) {
    try { ui.pushState(s); } catch (e) { log('pushState', e); }
    for (const e of exts.values()) sendTo(e, { type: 'state', state: s });
  }

  /* ---------- 位置 ---------- */
  const appPlace = w => (w ? { kind: 'app', app: w.app, label: appLabel(w.app), hwnd: w.hwnd, pid: w.pid } : null);
  // 除了内置名单，扩展连上来时查到的浏览器进程（360chrome、qqbrowser …）也算浏览器
  const learnedBrowsers = new Set();
  const isBrowser = w => !!w && (E.BROWSER_APPS.includes(w.app) || learnedBrowsers.has(w.app));
  // 找到某个浏览器（进程名，如 chrome / msedge）对应的扩展；只连了一个时就用那一个
  function extFor(browser) {
    const list = [...exts.values()];
    if (!list.length) return null;
    return list.find(e => e.browser === browser) || (list.length === 1 ? list[0] : null) || list.at(-1);
  }
  function rememberRecent(w) {
    const i = recent.findIndex(r => r.app === w.app);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift({ app: w.app, label: appLabel(w.app) });
    recent.length = Math.min(recent.length, 8);
  }
  // 用户“正在工作的位置”：浏览器在前台且扩展已连接时取当前标签页，否则取应用窗口
  async function workPlace() {
    if (!lastWork) return null;
    const e = isBrowser(lastWork) && extFor(lastWork.app);
    if (e) {
      const tab = await extCmd(e, 'activeTab', {}).catch(() => null);
      if (tab) return { ...tab, app: lastWork.app, browser: e.browser };
    }
    return appPlace(lastWork);
  }

  /* ---------- 卡片与切换 ---------- */
  // 一张卡片只出现在一个地方：浏览器里画得了就画在网页里（同时收起中控的卡片窗口），否则用中控的卡片窗口（同时收起所有网页里的卡片）
  let cardSeq = 0;
  async function show(card, place) {
    if (!card) return false;
    card.cid = card.cid || `c${Date.now().toString(36)}${++cardSeq}`; // 卡片编号：同一张卡片重复送达时只画一次
    const e = place?.kind === 'tab' ? extFor(place.browser) : (!place && isBrowser(lastWork) ? extFor(lastWork.app) : null);
    if (e) {
      const ok = await extCmd(e, 'show', { card, place }).catch(() => false);
      if (ok) { ui.clearCard?.(); return true; }
    }
    for (const x of exts.values()) extCmd(x, 'clearAll', {}).catch(() => {});
    return ui.showCard(card) !== false;
  }
  async function switchTo(place, opts = {}) {
    if (!place) return false;
    if (place.kind === 'tab') {
      const e = extFor(place.browser);
      if (!e) return false;
      const ok = await extCmd(e, 'switchTo', { place, reopen: !!opts.reopen }).catch(() => false);
      if (ok && browserWin && !isBrowser(fg)) { suppress[browserWin.app] = Date.now() + 1500; await activate(appPlace(browserWin)); }
      return !!ok;
    }
    suppress[place.app] = Date.now() + 1500;
    return activate(place);
  }

  /* ---------- 前台窗口 ---------- */
  // win: { hwnd, pid, app, title, self }，self 表示是中控自己的窗口
  function onForeground(win) {
    win = { ...win, app: E.normApp(win.app) };
    const prevFgHwnd = lastFgHwnd;
    lastFgHwnd = win.hwnd;
    fg = win;
    if (win.self || !win.app) return;
    if (E.IGNORED_APPS.includes(win.app)) {
      // 桌面、开始菜单、锁屏等：平时不管；0 观察档里也算一段（离开了刚才的窗口）
      if (prevFgHwnd === win.hwnd) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => { if (fg?.hwnd === win.hwnd) observeWin(win).catch(e => log('observe', e)); }, DEBOUNCE_MS);
      return;
    }
    if (isBrowser(win)) browserWin = win;
    rememberRecent(win);
    const prev = lastWork;
    lastWork = win;
    if (prevFgHwnd === win.hwnd) return; // 同一窗口只是标题变了
    // 注意：从中控卡片回到同一个窗口（比如按了“返回”却没切走）也会走到这里，重新判断一次
    clearTimeout(debounce);
    const prevOther = prev && prev.hwnd !== win.hwnd ? prev : null;
    debounce = setTimeout(() => evaluateApp(win, prevOther).catch(e => log('evaluate', e)), DEBOUNCE_MS);
  }

  // 0 观察档：记下这一段在哪（浏览器里取当前标签页的网站）。返回 true 表示是观察档，不再往下判断
  async function observeWin(win) {
    const s = await engine.getState();
    if (!s.focus || s.focus.level !== 0) return false;
    const e = isBrowser(win) && extFor(win.app);
    const tab = e ? await extCmd(e, 'activeTab', {}).catch(() => null) : null;
    await engine.observe(tab ? { ...tab, app: win.app, browser: e.browser } : appPlace(win));
    return true;
  }

  async function evaluateApp(win, prev) {
    if (!fg || fg.hwnd !== win.hwnd) return; // 已经又切走了
    if (await observeWin(win)) return;
    if (isBrowser(win) && extFor(win.app)) return; // 浏览器里交给扩展按网站判断
    if (Date.now() < (suppress[win.app] || 0)) return;
    const s = await engine.getState();
    if (!s.focus) return;
    if (s.focus.pauseUntil && Date.now() < s.focus.pauseUntil) return;
    const place = appPlace(win);
    if (E.isAllowed(s, place)) { await engine.touch(place); return; }
    const line = E.currentLine(s);
    const key = `${line.id}|${win.app}`;
    if (asked.has(key)) return;
    asked.add(key);
    const info = await engine.recordPrompt(place);
    if (!info || info.level === 0) return;
    // “返回”的目标：这条线上最后待过的位置；没有时用上一个窗口
    const lp = line.lastPlace;
    const prevPlace = lp && !(lp.kind === 'app' && lp.app === win.app) ? lp : (prev ? appPlace(prev) : null);
    pending = { place, prevPlace, key };
    ui.showCard({
      kind: 'switch', level: info.level, verb: '切换到', host: appLabel(win.app),
      title: shortTitle(win.title, win.app), lineTitle: info.lineTitle, onDetour: info.onDetour
    });
  }
  // 窗口标题只用来在卡片上显示，不保存
  function shortTitle(title, app) {
    const t = String(title || '').trim();
    if (!t || t.toLowerCase() === app || t === appLabel(app)) return '';
    return t.length > 60 ? t.slice(0, 58) + '…' : t;
  }

  // “返回”：先把让人分心的窗口最小化，再切回原来的位置
  async function goBackApp(p) {
    if (p?.place?.kind === 'app') await minimize(p.place).catch(() => false);
    const target = p?.prevPlace;
    if (!target) return;
    if (target.kind === 'tab') await switchTo(target);
    else { suppress[target.app] = Date.now() + 1500; await activate(target); }
  }

  /* ---------- 中控界面发来的消息（卡片窗口、角标、控制面板） ---------- */
  async function handleUi(msg) {
    switch (msg.type) {
      case 'getState':
        return {
          state: await engine.getState(),
          hub: { connected: exts.size > 0, browsers: [...exts.values()].map(e => e.browser), recentApps: recent.slice(), workApp: lastWork ? appLabel(lastWork.app) : null }
        };
      case 'startFocus': {
        const r = await engine.startFocus(msg.form || {}, await workPlace());
        if (r.ok) asked.clear();
        return r;
      }
      case 'decision': {
        const p = pending;
        if (!p) return { ok: false };
        if (msg.choice === 'detour') return { ok: true };
        pending = null;
        await engine.decision(msg.choice, p.place);
        if (msg.choice === 'back' || msg.choice === 'later') { asked.delete(p.key); await goBackApp(p); }
        return { ok: true };
      }
      case 'registerDetour': {
        const p = pending;
        pending = null;
        const place = p ? p.place : await workPlace();
        const returnPlace = msg.form.returnPlace || (p ? null : place);
        const r = await engine.registerDetour(msg.form, place, returnPlace);
        if (r.ok && r.started) ui.peek?.(4000); // 岔路开始了：灵动岛马上弹出来，显示新的岔路（0 档没有灵动岛，这句什么都不做）
        if (r.ok && !r.started) {
          if (p) await goBackApp(p);
          if (r.toast) await show(r.toast, null);
        }
        return r;
      }
      case 'openDetourForm': {
        const place = await workPlace();
        const card = await engine.detourFormCard(place);
        if (!card) return { error: '还没有开始一件事' };
        if (card.quick) return engine.registerDetour({}, place, place); // 0 观察档：不弹表，只记一条
        await show(card, place?.kind === 'tab' ? place : null);
        return { ok: true };
      }
      case 'offline': return { ok: true }; // 中控自己检测断网（见 onOffline）
      case 'endDetour': return engine.endDetour(msg.outcome || 'done');
      case 'extendDetour': return engine.extendDetour();
      case 'focusAction': return engine.focusAction(msg.action, msg.title, { quiet: !!msg.quiet, minutes: msg.minutes });
      case 'rest': return engine.rest();
      case 'getStats': return { records: readStats(), now: Date.now() };
      case 'restore': return engine.restore(msg.timeboxMin);
      case 'discardSuspended': return engine.discardSuspended();
      case 'pause': return engine.pause();
      case 'listAction': return engine.listAction(msg);
      case 'labelSwitch': return engine.labelSwitch(msg);
      case 'forget': return engine.forget(msg);
      case 'setSeason': return engine.setSeason(msg);
      case 'setLayout': return engine.setLayout(msg);
      default: return { error: 'unknown message' };
    }
  }

  async function onOffline() {
    const place = await workPlace();
    const card = await engine.offlineCard(place);
    if (card) await show(card, place?.kind === 'tab' ? place : null);
  }

  /* ---------- 浏览器扩展（WebSocket） ---------- */
  function sendTo(e, obj) {
    if (e && e.ws.readyState === 1) e.ws.send(JSON.stringify(obj));
  }
  function extCmd(e, cmd, payload) {
    return new Promise((resolve, reject) => {
      if (!e || e.ws.readyState !== 1) return reject(new Error('浏览器扩展未连接'));
      const id = ++e.seq;
      e.waiting.set(id, { resolve, reject });
      e.ws.send(JSON.stringify({ type: 'cmd', id, cmd, ...payload }));
      setTimeout(() => { if (e.waiting.has(id)) { e.waiting.delete(id); reject(new Error('扩展没有响应')); } }, 5000);
    });
  }
  const wss = new WebSocketServer({
    host: '127.0.0.1', port,
    // 只接受浏览器扩展和本机程序，拒绝普通网页（网页里的脚本也能连本机端口）
    verifyClient: ({ origin }) => !origin || /^(chrome-extension|extension|moz-extension):\/\//.test(origin)
  });
  wss.on('error', e => log('WebSocket 服务启动失败（端口 ' + port + ' 被占用？）', e.message));
  wss.on('connection', (ws, req) => {
    ws.on('message', async raw => {
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (msg.type === 'hello') {
        // 扩展自己只能猜“我大概是 Chrome”；按连接的端口查出真正的进程名更准，任何 Chromium 系浏览器都能认出来
        let browser = E.normApp(msg.browser || 'chrome');
        const real = identifyPeer ? E.normApp(await identifyPeer(req?.socket?.remotePort).catch(() => null)) : '';
        if (real && !E.IGNORED_APPS.includes(real)) { browser = real; learnedBrowsers.add(real); }
        if (ws.readyState !== 1) return;
        // 同一个浏览器重复连接（比如扩展重新加载）时，关掉旧的那条
        for (const old of exts.values()) if (old.browser === browser && old.ws !== ws) { try { old.ws.close(); } catch {} exts.delete(old.ws); }
        exts.set(ws, { ws, seq: 0, waiting: new Map(), version: msg.version, browser });
        log('浏览器扩展已连接', browser, msg.version || '');
        ws.send(JSON.stringify({ type: 'state', state: await engine.getState() }));
      } else if (msg.type === 'rpc') {
        let result = null, error = null;
        try {
          if (msg.method === 'showDesktopCard') result = ui.showCard(msg.args?.[0]) !== false; // 网页里画不了卡片时，由中控的卡片窗口显示
          else if (!RPC_METHODS.includes(msg.method)) throw new Error('不支持的调用：' + msg.method);
          else result = await engine[msg.method](...(msg.args || []));
          if (msg.method === 'startFocus' && result?.ok) asked.clear();
        } catch (e) { error = String(e?.message || e); }
        ws.send(JSON.stringify({ type: 'reply', id: msg.id, result, error }));
      } else if (msg.type === 'reply' && exts.has(ws)) {
        const e = exts.get(ws);
        const w = e.waiting.get(msg.id);
        if (!w) return;
        e.waiting.delete(msg.id);
        if (msg.error) w.reject(new Error(msg.error)); else w.resolve(msg.result);
      }
    });
    ws.on('close', () => {
      const e = exts.get(ws);
      if (!e) return;
      for (const [, w] of e.waiting) w.reject(new Error('扩展已断开'));
      exts.delete(ws);
      log('浏览器扩展已断开', e.browser);
    });
  });
  const ping = setInterval(() => { for (const e of exts.values()) sendTo(e, { type: 'ping' }); }, 20000); // 保持扩展的 service worker 不休眠

  engine.resync().catch(e => log('resync', e));

  return {
    engine, handleUi, onForeground, onOffline, readStats,
    status: () => ({ extConnected: exts.size > 0, browsers: [...exts.values()].map(e => e.browser), fg, lastWork }),
    close: () => {
      clearInterval(ping); clearTimeout(debounce); timers.forEach(clearTimeout);
      for (const c of wss.clients) c.terminate(); // 断开扩展，让它退回单机模式
      wss.close();
    }
  };
}

module.exports = { createCore, PORT, appLabel };
