// 一事一毕 · 规则引擎（浏览器扩展和中控共用这一份文件）
//
// 引擎只管状态和规则，不直接碰浏览器或操作系统。所有“副作用”通过 io 交给调用方：
//   io.load() / io.save(state)          读写状态
//   io.schedule(name, when) / io.clear(name)   计时器（'focus'、'detour:<id>'）
//   io.show(card, place)                在某个位置显示卡片（place 为 null 表示“当前位置”），返回是否显示成功
//   io.switchTo(place, opts)            切回某个位置，返回是否成功；opts.reopen：标签页已关掉时按网址重新打开
//
// “位置”（place）统一描述用户在哪：
//   { kind: 'tab', tabId, host, url, title }        浏览器标签页（由浏览器扩展提供）
//   { kind: 'app', app, hwnd, pid, title }          桌面应用（由中控提供，app 为小写进程名，不带 .exe）
(function (root) {
  const SWAP_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 小时内最多置换一次
  const DISTRACT_DWELL_MS = 2 * 60 * 1000;   // 未确认的切换：停留超过 2 分钟预判为“分心”，否则预判为“必要”
  const MAX_SWITCH_LOG = 100;
  const MAX_TRAIL = 500; // 0 观察档：一件事里最多记多少段“在哪个窗口 / 网站待了多久”
  const MAX_DEPTH = 3;
  const ROUND_GAP_MS = 45 * 60 * 1000; // 两件事之间隔了这么久，就不算同一轮了
  const QUAD_NAME = { IU: '重要且紧急', UNI: '紧急不重要', INU: '重要不紧急', NUNI: '不紧急不重要' };
  const REASON_TITLE = { 网络: '修网络', 报错: '修报错', 找资料: '找资料', 消息: '回消息', 其他: '神秘突发情况' }; // 没写名称、也猜不出原因时的名字
  // 没问原因时，按岔路名称猜一个（猜不出就是“其他”）
  function guessReason(title) {
    const t = String(title || '').toLowerCase();
    if (/网|wifi|vpn|断线|连不上/.test(t)) return '网络';
    if (/报错|bug|错误|崩|异常|error/.test(t)) return '报错';
    if (/消息|微信|qq|回复|电话|邮件|钉钉|飞书/.test(t)) return '消息';
    if (/查|资料|搜|文献/.test(t)) return '找资料';
    return '其他';
  }
  /* 登记岔路：按档位补齐没问的字段（缺省值只在这一处）
     0 观察：不弹表，只记一条“岔路”；1 轻提示：只问名称，其他按“紧急不重要、立即开始、5 分钟”；
     2 坚定：问名称、多久、紧急 / 重要，断点备注可选；3 严格：完整表单，什么都不补 */
  function detourDefaults(level, form) {
    const f = { ...(form || {}) };
    if (level === 0 || level === 1) {
      if (f.urgent == null) f.urgent = true;
      if (f.important == null) f.important = false;
      if (!Number(f.timeboxMin)) f.timeboxMin = 5;
      if (level === 0 && !String(f.title || '').trim()) f.title = '神秘突发情况';
    }
    if (level <= 2 && !f.reason) f.reason = guessReason(f.title);
    return f;
  }
  const REASON_SITES = {
    网络: ['tplogin.cn', 'melogin.cn', 'falogin.cn', 'miwifi.com', 'routerlogin.net', 'speedtest.net', 'speedtest.cn', 'fast.com'],
    报错: ['stackoverflow.com', 'stackexchange.com', 'github.com', 'developer.mozilla.org', 'learn.microsoft.com',
      'docs.python.org', 'pypi.org', 'npmjs.com', 'segmentfault.com', 'csdn.net'],
    找资料: ['drive.google.com', 'docs.google.com', 'onedrive.live.com', 'sharepoint.com', 'outlook.office.com',
      'outlook.live.com', 'mail.google.com', 'mail.qq.com', 'pan.baidu.com', 'scholar.google.com'],
    消息: ['web.whatsapp.com', 'wx.qq.com', 'teams.microsoft.com', 'app.slack.com', 'discord.com', 'outlook.office.com'],
    其他: []
  };
  // 各类岔路默认放行的桌面应用（小写进程名）
  const REASON_APPS = {
    网络: ['systemsettings', 'control', 'mmc', 'ncpa'],
    报错: ['code', 'windowsterminal', 'cmd', 'powershell', 'pwsh', 'devenv', 'pycharm64', 'idea64'],
    找资料: ['onedrive', 'acrord32', 'acrobat', 'sumatrapdf', 'foxitpdfreader'],
    消息: ['wechat', 'weixin', 'qq', 'teams', 'ms-teams', 'slack', 'discord', 'outlook', 'olk', 'whatsapp', 'telegram', 'dingtalk', 'feishu', 'lark'],
    其他: []
  };
  // 切换到这些应用时从不提问（桌面、任务栏、开始菜单、锁屏、任务切换界面等）
  const IGNORED_APPS = ['explorer', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'searchapp',
    'lockapp', 'applicationframehost', 'textinputhost', 'shellhost', 'taskmgr', 'snippingtool', 'screenclippinghost', 'idle'];
  // 常见浏览器的进程名；名单外的 Chromium 系浏览器在扩展连上中控时会被自动认出来（见 hub/src/browsers.js）
  const BROWSER_APPS = ['chrome', 'msedge', 'brave', 'vivaldi', 'opera', 'firefox', 'arc',
    '360chrome', '360chromex', '360se', 'qqbrowser', 'sogouexplorer', '2345explorer', 'liebao', 'thorium', 'quark'];

  const DEFAULT_STATE = {
    focus: null, detours: [], suspended: [], parked: [], later: [], nextUp: [],
    lastSwapAt: 0, history: [],
    restAt: 0, // 上一次选择“休息”的时间：阶段总结只统计这之后连着做的事
    remember: {}, // 记住的放行：{ 事情名称: { hosts: [], apps: [] } }，下次做同名的事自动放行
    season: 'b1', // 界面配色（docs/主题/主题色.csv 的列名：b1…b5 基础色，s1…s3 季节色）：中控和扩展共用；新用户默认纯白
    layout: null, // 中控面板的布局：{ preset, auto: { pos, hidden, expand }, review: [组件…] }；null = 默认
    unlocked: null // 渐进组件：{ 组件: 解锁时间 }；0 = 老用户按历史一次性推算出来的（不提示）。null = 还没推算过
  };
  const SEASONS = ['b1', 'b2', 'b3', 'b4', 'b5', 's1', 's2', 's3']; // 和 docs/主题/主题色.csv 的配色列一致
  // 渐进组件：用户第一次碰到某个情况，处理它的组件才出现（docs/原型/调性/07-渐进组件.html）
  const UNLOCK_KEYS = ['stack', 'later', 'rules', 'emb', 'week', 'plot', 'where'];
  const UNLOCK_WEEK_DAYS = 3;      // 累计用了几天 → 本周图鉴
  const UNLOCK_PLOT_DETOURS = 10;  // 累计几条岔路 → 坐标 · 准星

  const uid = () => Math.random().toString(36).slice(2, 10);
  const now = () => Date.now();
  const clone = o => JSON.parse(JSON.stringify(o));
  const clock = t => new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });

  function hostOf(url) {
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return null;
      return u.hostname.replace(/^www\./, '');
    } catch { return null; }
  }
  const matchHost = (h, list) => !!h && (list || []).some(d => h === d || h.endsWith('.' + d));
  const isPrivateIp = h => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h || '');
  function isSearchUrl(url) {
    try {
      const u = new URL(url);
      const h = u.hostname.replace(/^www\./, '');
      if (/(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === '/search') return true;
      if (/(^|\.)bing\.com$/.test(h) && u.pathname === '/search') return true;
      if (/(^|\.)baidu\.com$/.test(h) && u.pathname === '/s') return true;
      if (/(^|\.)duckduckgo\.com$/.test(h) && u.searchParams.has('q')) return true;
      if (/(^|\.)sogou\.com$/.test(h) && u.pathname.startsWith('/web')) return true;
      return false;
    } catch { return false; }
  }
  const normApp = a => String(a || '').toLowerCase().replace(/\.exe\s*$/, '').trim();
  const currentLine = s => (s.detours && s.detours.at(-1)) || s.focus;
  const swapQuota = s => {
    const next = (s.lastSwapAt || 0) + SWAP_WINDOW_MS;
    return { ok: !s.lastSwapAt || now() >= next, next };
  };
  const placeName = p => !p ? '' : p.kind === 'tab' ? (p.host || '网页') : (p.app || '应用');
  const samePlace = (a, b) => !!a && !!b && a.kind === b.kind &&
    (a.kind === 'tab' ? a.tabId === b.tabId : a.app === b.app);
  const switchName = p => !p ? '' : p.kind === 'tab' ? (p.host || hostOf(p.url) || '') : normApp(p.app);

  // 一次切换属于哪一类：
  //   needed 必要切换（点了“属于”，或预判/确认为必要）  detour 突发情况（登记了岔路）
  //   caught 拦下的分心（点了“返回”/“记到稍后”）      distracted 分心（预判/确认为分心）  pending 还没法判断
  function classify(e, dwellMs = DISTRACT_DWELL_MS) {
    if (e.choice === 'pass') return 'needed';
    if (e.choice === 'detour') return 'detour';
    if (e.choice === 'back' || e.choice === 'later') return 'caught';
    if (e.verdict) return e.verdict;
    return guess(e, dwellMs);
  }
  function guess(e, dwellMs = DISTRACT_DWELL_MS) {
    if (e.dwellMs == null) return 'pending';
    return e.dwellMs >= dwellMs ? 'distracted' : 'needed';
  }
  // 小结用：四类计数 + 需要用户确认的切换（0 档只记录的、轻提示自动消失的）
  function summarizeSwitches(list, dwellMs = DISTRACT_DWELL_MS) {
    const counts = { needed: 0, detour: 0, caught: 0, distracted: 0 };
    const review = [];
    for (const e of list || []) {
      const c = classify(e, dwellMs);
      if (counts[c] != null) counts[c]++;
      if (e.choice === 'observed' || e.choice === 'ignored') {
        review.push({ id: e.id, kind: e.kind, name: e.name, label: e.label, dwellMs: e.dwellMs, guess: guess(e, dwellMs), verdict: e.verdict || null });
      }
    }
    return { counts, review };
  }

  // 0 观察档的轨迹：每段 { k: 'app' | 'tab', n: 应用名或网站域名, s: 从开始算第几秒进去, d: 待了几秒 }
  // 只记应用名和域名，不记窗口标题和完整网址
  function closeTrail(trail, endSec) {
    const out = (trail || []).map((x, i, a) => ({ k: x.k, n: x.n, s: x.s, d: Math.max(0, (i + 1 < a.length ? a[i + 1].s : endSec) - x.s) }));
    return out;
  }
  // 汇总：打开了几个窗口（应用）、几个网页（标签页）、几个网站，每个应用 / 网站一共待了多久、进去几次
  // main：开始时写下的网站 / 应用（属于主线的），用来标出哪些是主线相关；k 为 'gap' 的段（岔路中、暂停中）不计
  function observeSummary(trail, tabs = [], main = {}) {
    const per = new Map();
    const sites = main.sites || [], apps = main.apps || [];
    for (const x of trail || []) {
      if (x.k === 'gap') continue;
      const key = x.k + '|' + x.n;
      const e = per.get(key) || { k: x.k, n: x.n, sec: 0, visits: 0, main: x.k === 'tab' ? matchHost(x.n, sites) : apps.includes(x.n) };
      e.sec += x.d || 0; e.visits++;
      per.set(key, e);
    }
    const list = [...per.values()].sort((a, b) => b.sec - a.sec);
    return {
      windows: list.filter(e => e.k === 'app').length,
      pages: new Set(tabs).size,
      sites: list.filter(e => e.k === 'tab').length,
      segments: (trail || []).length,
      top: list.slice(0, 30)
    };
  }

  // 去向汇总（0 观察档的小结、回顾里的“去向”）：把若干条记录的停留时长合起来，按时长排，前 8 个 + 其他
  function dwellSummary(lists, top = 8) {
    const per = new Map();
    for (const list of lists || []) for (const e of list || []) {
      if (!e || !e.n) continue;
      const key = e.k + '|' + e.n;
      const x = per.get(key) || { k: e.k, n: e.n, sec: 0, main: false };
      x.sec += e.sec || 0; x.main = x.main || !!e.main;
      per.set(key, x);
    }
    const all = [...per.values()].filter(x => x.sec > 0).sort((a, b) => b.sec - a.sec);
    const total = all.reduce((a, x) => a + x.sec, 0);
    const mainSec = all.filter(x => x.main).reduce((a, x) => a + x.sec, 0);
    const rows = all.slice(0, top);
    const rest = all.slice(top);
    if (rest.length) rows.push({ k: 'other', n: `其他 ${rest.length} 处`, sec: rest.reduce((a, x) => a + x.sec, 0), main: false, other: true });
    return { total, rows, mainPct: total ? Math.round(mainSec / total * 100) : 0, count: all.length };
  }

  // 一条完成记录（长期统计用）：只留数字和标题，不带切换明细
  function finishRecord(h) {
    const b = h.breakdown || {};
    return {
      id: h.focusId, title: h.title, outcome: h.outcome, startedAt: h.startedAt, endedAt: h.endedAt,
      plannedMin: h.plannedMin, usedMin: h.usedMin,
      detours: h.stats?.detours || 0, prompts: h.stats?.prompts || 0,
      caught: b.caught || 0, distracted: b.distracted || 0, needed: b.needed || 0,
      // 这件事从哪来：{ id, via, branch }。via：split 拆分接着做 / swap 岔路顶替主线 / detour 捡回以前的岔路
      ...(h.from ? { from: h.from } : {}),
      // 每条岔路：at 从开始算第几分钟，min 做了几分钟，end 结局（done / parked / later / promoted / swap / carried）
      branches: (h.branches || []).map(x => ({ id: x.id, at: x.at, min: x.min ?? 0, end: x.end || 'parked', q: x.q, depth: x.depth })),
      ...(h.priorMin ? { priorMin: h.priorMin } : {}),
      // 0 观察档：完整轨迹（按顺序）和汇总，画注意力地图用
      ...(h.observe ? { level: 0, observe: h.observe, dwell: (h.observe.top || []).map(e => ({ k: e.n, t: e.k === 'tab' ? 'site' : 'app', s: e.sec, main: !!e.main })), ...(h.trail ? { trail: h.trail } : {}) } : {})
    };
  }
  // “这一轮”：上次休息之后、一件接一件连着做的事（history 新的在前）。两件事之间隔太久就算断开。
  // 最后一件和现在之间不算间隔：小结卡开着放久了再点“先歇一会”，也照样给出这一轮的总结
  function roundOf(history, restAt = 0, t = Date.now(), gapMs = ROUND_GAP_MS) {
    const items = [];
    for (const h of history || []) {
      if (!h || !(h.endedAt > restAt)) break;
      if (items.length && items.at(-1).startedAt - h.endedAt > gapMs) break;
      items.push(finishRecord(h));
    }
    items.reverse();
    const sum = k => items.reduce((a, x) => a + (x[k] || 0), 0);
    const finished = items.filter(x => x.outcome !== 'abandon');
    return {
      count: finished.length, abandoned: items.length - finished.length, items,
      startedAt: items[0]?.startedAt || t, endedAt: items.at(-1)?.endedAt || t,
      spanMin: items.length ? Math.max(1, Math.round((items.at(-1).endedAt - items[0].startedAt) / 60000)) : 0,
      focusMin: sum('usedMin'), plannedMin: sum('plannedMin'),
      onTime: finished.filter(x => x.usedMin <= x.plannedMin).length,
      detours: sum('detours'), caught: sum('caught'), distracted: sum('distracted'), needed: sum('needed'),
      // 这一轮有 0 观察档的事：合出去向（小结卡改成“这 X 分钟你去了哪儿”）
      ...(items.some(x => x.observe) ? { observeOnly: items.every(x => x.observe), dwell: dwellSummary(items.map(x => x.observe && x.observe.top)) } : {})
    };
  }

  // 旧版（v0.1）状态迁移：lastTabId → lastPlace，returnTabId → returnPlace
  function migrate(s) {
    const fixLine = l => {
      if (!l) return;
      if (!l.apps) l.apps = [];
      if (!l.allowed) l.allowed = [];
      if (l.lastPlace === undefined) l.lastPlace = l.lastTabId != null ? { kind: 'tab', tabId: l.lastTabId } : null;
      if (l.returnTabId != null && l.returnPlace === undefined) l.returnPlace = { kind: 'tab', tabId: l.returnTabId };
      delete l.lastTabId; delete l.returnTabId;
    };
    fixLine(s.focus);
    (s.detours || []).forEach(fixLine);
    (s.suspended || []).forEach(fixLine);
    return s;
  }

  // 从状态里看出用户已经“第一次做过”哪些事（只看状态，老用户的历史也算）
  function unlockFacts(s) {
    const hist = s.history || [], f = s.focus;
    const detOf = h => (h.stats && h.stats.detours) || (h.branches || []).length || 0;
    const det = hist.reduce((a, h) => a + detOf(h), 0) + (f ? detOf(f) : 0);
    const days = new Set(hist.map(h => new Date(h.startedAt || h.endedAt).toDateString()));
    if (f) days.add(new Date(f.startedAt).toDateString());
    return {
      stack: det > 0 || (s.detours || []).length > 0 || (s.parked || []).length > 0,   // 第一次登记岔路
      later: (s.later || []).length > 0,                                                // 第一次记到稍后
      rules: ((f && f.stats && f.stats.passes) || 0) > 0 || hist.some(h => h.stats && h.stats.passes > 0) || Object.keys(s.remember || {}).length > 0, // 第一次“属于，继续”
      emb: hist.some(h => h.outcome === 'done' || h.outcome === 'split'),               // 第一次完成一件事
      week: days.size >= UNLOCK_WEEK_DAYS,
      plot: det >= UNLOCK_PLOT_DETOURS,
      where: hist.some(h => h.observe && h.outcome !== 'abandon')                       // 第一次做完一件 0 观察档的事
    };
  }
  // 解锁只增不减；t = 解锁时间（老用户第一次推算时传 0，界面不提示“新组件”）
  function applyUnlocks(s, t) {
    if (!s.unlocked) s.unlocked = {};
    const facts = unlockFacts(s);
    for (const k of UNLOCK_KEYS) if (facts[k] && s.unlocked[k] == null) s.unlocked[k] = t; // 0 也算已解锁（老用户推算），不能被改成现在
    return s;
  }

  // 这个位置属于当前这条线吗？
  function isAllowed(s, place) {
    if (!s.focus || !place) return true;
    const line = currentLine(s);
    const onDetour = line !== s.focus;
    if (place.kind === 'tab') {
      const host = place.host || hostOf(place.url);
      if (!host) return true;
      if (isSearchUrl(place.url)) return true; // 搜索结果页放行；从结果页点进的新域名会再问
      if (matchHost(host, line.allowed)) return true;
      if (onDetour) {
        if (matchHost(host, s.focus.allowed)) return true; // 回到主线总是可以的
        if (s.detours.some(d => matchHost(host, d.allowed))) return true;
        if (matchHost(host, REASON_SITES[line.reason])) return true;
        if (line.reason === '网络' && isPrivateIp(host)) return true; // 路由器后台
      }
      return false;
    }
    const app = normApp(place.app);
    if (!app || IGNORED_APPS.includes(app)) return true;
    if (line.apps.includes(app)) return true;
    if (onDetour) {
      if (s.focus.apps.includes(app)) return true;
      if (s.detours.some(d => d.apps.includes(app))) return true;
      if ((REASON_APPS[line.reason] || []).includes(app)) return true;
    }
    return false;
  }

  function createEngine(io, opts = {}) {
    const dwellMs = opts.distractDwellMs || DISTRACT_DWELL_MS;
    let chain = Promise.resolve();
    let lastOffline = 0;

    async function load() {
      const raw = await io.load();
      return migrate(Object.assign(clone(DEFAULT_STATE), raw || {}));
    }
    function update(fn) {
      const p = chain.then(async () => {
        const s = await load();
        const seed = !s.unlocked;
        const r = await fn(s);
        applyUnlocks(s, seed ? 0 : now());
        await io.save(s);
        return r;
      });
      chain = p.catch(() => {});
      return p;
    }
    const schedule = (name, when) => io.schedule(name, Math.max(when, now() + 1000));

    function newFocus({ id, title, timeboxMin, level, allowed = [], apps = [], lastPlace = null, endsAt, swappedFrom = null, from = null, branches = [], priorMin = 0 }) {
      const t = now();
      return {
        id: id || uid(), title, from, branches, priorMin, timeboxMin, level, startedAt: t,
        endsAt: endsAt || t + timeboxMin * 60000,
        extended: false, pauseUsed: false, pauseUntil: 0, wrapPending: false,
        allowed: [...new Set(allowed.filter(Boolean))], apps: [...new Set(apps.map(normApp).filter(Boolean))],
        lastPlace, swappedFrom,
        stats: { prompts: 0, passes: 0, offTrack: 0, detours: 0 },
        switches: [], openSwitchId: null,
        ...(level === 0 ? { trail: [], trailTabs: [] } : {})
      };
    }
    // 记下岔路所在的位置（标签页 / 应用），以后接着做时能直接跳回去
    function parkDetour(s, d) {
      const place = d.lastPlace || d.place || null;
      const from = s.focus ? { id: s.focus.id, via: 'detour', branch: d.id } : null;
      closeBranch(s.focus, d, d.quadrant === 'NUNI' ? 'later' : 'parked');
      if (d.quadrant === 'NUNI') s.later.push({ id: d.id, text: d.title, url: place?.url || null, note: d.note, from, createdAt: now() });
      else s.parked.push({ id: d.id, title: d.title, reason: d.reason, quadrant: d.quadrant, note: d.note, place, from, createdAt: now() });
    }
    // 岔路记录（长期统计画“注意力的形状”用）：每条岔路在主线的第几分钟分出去、做了多久、最后怎样
    const workMin = f => (f.priorMin || 0) + Math.max(0, Math.round((now() - f.startedAt) / 60000));
    function addBranch(f, d, depth, end = null) {
      if (!f) return;
      if (!f.branches) f.branches = [];
      f.branches.push({ id: d.id, at: workMin(f), min: end ? 0 : null, end, q: d.quadrant, depth });
    }
    function closeBranch(f, d, end) {
      const b = (f?.branches || []).find(x => x.id === d.id && x.end == null);
      if (b) { b.end = end; b.min = Math.max(0, Math.round((now() - (d.startedAt || now())) / 60000)); }
    }
    const nextOf = item => {
      const place = item.place || (item.url ? { kind: 'tab', url: item.url, host: hostOf(item.url) } : null);
      return { id: item.id, title: item.title || item.text, ...(place ? { place } : {}), ...(item.from ? { from: item.from } : {}) };
    };
    function placeAllow(line, place) {
      if (!place) return;
      if (place.kind === 'tab') {
        const h = place.host || hostOf(place.url);
        if (h && !line.allowed.includes(h)) line.allowed.push(h);
      } else {
        const a = normApp(place.app);
        if (a && !line.apps.includes(a)) line.apps.push(a);
      }
    }

    /* ---------- 查询与记录 ---------- */
    async function getState() {
      const s = await load();
      if (s.unlocked) return s;
      await update(() => {}); // 第一次：按已有历史推算解锁状态并存下来
      return load();
    }
    // 切换记录：用户离开一个“未确认”的位置时，记下停留了多久
    function closeOpenSwitch(f) {
      if (!f || !f.openSwitchId) return;
      const e = (f.switches || []).find(x => x.id === f.openSwitchId);
      if (e && e.dwellMs == null) e.dwellMs = now() - e.at;
      f.openSwitchId = null;
    }
    // 找到这个位置最近一条还没有回答的切换记录
    function pendingSwitch(f, place) {
      const name = switchName(place);
      const list = f.switches || [];
      for (let i = list.length - 1; i >= 0; i--) if (list[i].choice == null && list[i].name === name) return list[i];
      return null;
    }
    async function touch(place) { // 用户在当前这条线允许的位置上
      return update(s => {
        if (!s.focus) return;
        closeOpenSwitch(s.focus);
        currentLine(s).lastPlace = place;
      });
    }
    // 0 观察档：每切到一个窗口或网站就记一段（同一个地方连着出现只算一段）。返回 true 表示是观察档、已经记下
    async function observe(place) {
      return update(s => {
        const f = s.focus;
        if (!f || f.level !== 0) return false;
        if (!place) return true;
        if (!f.trail) f.trail = [];
        if (!f.trailTabs) f.trailTabs = [];
        const k = place.kind === 'tab' ? 'tab' : 'app';
        const n = switchName(place);
        if (!n) return true;
        if (k === 'tab' && place.tabId != null && !f.trailTabs.includes(place.tabId)) f.trailTabs.push(place.tabId);
        const last = f.trail.at(-1);
        // 岔路中、暂停中不计入去向：记一段空白
        const away = (s.detours && s.detours.length) || (f.pauseUntil && now() < f.pauseUntil);
        if (away) {
          if (!last || last.k !== 'gap') f.trail.push({ k: 'gap', n: '', s: Math.max(0, Math.round((now() - f.startedAt) / 1000)) });
          return true;
        }
        if (last && last.k === k && last.n === n) return true;
        f.trail.push({ k, n, s: Math.max(0, Math.round((now() - f.startedAt) / 1000)) });
        if (f.trail.length > MAX_TRAIL) f.trail.shift();
        return true;
      });
    }
    async function recordPrompt(place) { // 记一次“不属于当前线”的切换，返回档位；0 档只记录不提问
      return update(s => {
        if (!s.focus) return null;
        const f = s.focus;
        closeOpenSwitch(f);
        f.stats.prompts++;
        if (!f.switches) f.switches = [];
        const e = {
          id: uid(), at: now(), kind: place?.kind || 'app', name: switchName(place),
          label: place?.label || placeName(place), choice: f.level === 0 ? 'observed' : null, dwellMs: null, verdict: null
        };
        f.switches.push(e);
        if (f.switches.length > MAX_SWITCH_LOG) f.switches.shift();
        if (f.level === 0) { f.stats.offTrack++; f.openSwitchId = e.id; }
        const line = currentLine(s);
        return { level: f.level, lineId: line.id, lineTitle: line.title, onDetour: line !== f, switchId: e.id };
      });
    }
    async function decision(choice, place) {
      return update(s => {
        if (!s.focus) return { ok: false };
        const f = s.focus;
        const line = currentLine(s);
        const e = pendingSwitch(f, place);
        if (e) e.choice = choice;
        if (choice === 'pass') {
          placeAllow(line, place);
          line.lastPlace = place;
          f.stats.passes++;
        } else if (choice === 'ignored' || choice === 'back' || choice === 'later') {
          f.stats.offTrack++;
          if (choice === 'ignored' && e) f.openSwitchId = e.id; // 轻提示没回答：等离开时记下停留多久
          if (choice !== 'ignored' && e) e.dwellMs = now() - e.at;
          if (choice === 'later') s.later.push({ id: uid(), text: place?.title || placeName(place), url: place?.url || null, createdAt: now() });
        }
        return { ok: true, returnPlace: line.lastPlace };
      });
    }

    // 小结里给一次未确认的切换改标：verdict = 'needed' | 'distracted'；remember = 下次做同名的事时自动放行
    async function labelSwitch({ focusId, switchId, verdict, remember }) {
      if (!['needed', 'distracted'].includes(verdict)) return { error: 'bad verdict' };
      return update(s => {
        const h = (s.history || []).find(x => x.focusId === focusId);
        if (!h) return { error: '找不到这次记录' };
        const e = (h.switches || []).find(x => x.id === switchId);
        if (!e) return { error: '找不到这次切换' };
        e.verdict = verdict;
        const sum = summarizeSwitches(h.switches, dwellMs);
        h.breakdown = sum.counts;
        let remembered = false;
        if (remember && verdict === 'needed' && e.name) {
          if (!s.remember) s.remember = {};
          const r = s.remember[h.title] || (s.remember[h.title] = { hosts: [], apps: [] });
          const list = e.kind === 'tab' ? r.hosts : r.apps;
          if (!list.includes(e.name)) list.push(e.name);
          remembered = true;
        }
        return { ok: true, breakdown: sum.counts, review: sum.review, remembered };
      });
    }
    async function forget({ title, kind, name }) { // 取消一条“记住的放行”
      return update(s => {
        const r = s.remember?.[title];
        if (!r) return { ok: true };
        const key = kind === 'tab' ? 'hosts' : 'apps';
        r[key] = r[key].filter(x => x !== name);
        if (!r.hosts.length && !r.apps.length) delete s.remember[title];
        return { ok: true };
      });
    }

    async function setSeason({ season }) { // 换季节色：只改外观，不影响任何规则
      if (!SEASONS.includes(season)) return { error: '没有这个配色：' + season };
      return update(s => { s.season = season; return { ok: true, season }; });
    }

    async function setLayout({ preset, order, auto }) { // 存面板布局：当前视图、画板里组件的顺序、渐进组件的位置 / 收起 / 设置展开
      if (!['auto', 'simple', 'focus', 'review', 'mini'].includes(preset)) return { error: '没有这个预设：' + preset };
      const okId = x => typeof x === 'string' && /^[a-z]{2,12}$/.test(x);
      if (order != null && (!Array.isArray(order) || order.length > 16 || !order.every(okId))) return { error: '布局格式不对' };
      if (auto != null) {
        const pos = auto.pos || {}, hidden = auto.hidden || [];
        const okPos = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && n >= 0 && n <= 4000);
        if (typeof auto !== 'object' || !Array.isArray(hidden) || hidden.length > 16 || !hidden.every(okId) ||
          Object.keys(pos).length > 16 || !Object.entries(pos).every(([k, v]) => okId(k) && okPos(v)) ||
          (auto.expand != null && typeof auto.expand !== 'boolean')) return { error: '布局格式不对' };
      }
      return update(s => {
        s.layout = Object.assign({}, s.layout || {}, { preset });
        if (order) s.layout[preset] = order;
        if (auto) s.layout.auto = { pos: auto.pos || {}, hidden: auto.hidden || [], expand: !!auto.expand };
        return { ok: true, layout: s.layout };
      });
    }

    /* ---------- 主线 ---------- */
    async function startFocus(form, place) {
      const title = String(form.title || '').trim();
      if (!title) return { error: '先写下这一件事' };
      const timeboxMin = Math.max(1, Math.min(240, Number(form.timeboxMin) || 50));
      const level = [0, 1, 2, 3].includes(Number(form.level)) ? Number(form.level) : 1;
      const sites = String(form.sites || '').split(/[,，\s]+/)
        .map(x => x.trim().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '')).filter(Boolean);
      const apps = (form.apps || []).map(normApp);
      if (place?.kind === 'app') apps.push(place.app);
      if (place?.kind === 'tab' && place.app) apps.push(place.app);
      const r = await update(s => {
        if (s.focus) return { error: '已经有一件事在进行中了' };
        // 从“下一件事”里挑的、带着位置的（比如被搁置的岔路）：新主线就在那个位置上，开始后跳过去
        const picked = form.nextUpId ? s.nextUp.find(x => x.id === form.nextUpId) : null;
        const goTo = picked?.place || null;
        const at = goTo || place || null;
        const host = at?.kind === 'tab' ? (at.host || hostOf(at.url)) : null;
        if (goTo?.kind === 'app') apps.push(goTo.app);
        if (goTo?.kind === 'tab' && goTo.app) apps.push(goTo.app);
        const remembered = (s.remember || {})[title] || { hosts: [], apps: [] };
        s.focus = newFocus({
          title, timeboxMin, level, lastPlace: at, from: picked?.from || null,
          allowed: [host, ...sites, ...remembered.hosts], apps: [...apps, ...remembered.apps]
        });
        s.detours = [];
        if (form.nextUpId) s.nextUp = s.nextUp.filter(x => x.id !== form.nextUpId);
        return { ok: true, endsAt: s.focus.endsAt, goTo };
      });
      if (r.ok) schedule('focus', r.endsAt);
      if (r.ok && r.goTo) r.moved = !!(await io.switchTo(r.goTo, { reopen: true }));
      delete r.goTo;
      return r;
    }

    async function showFocusEnd(extra = '') {
      const s = await load();
      if (!s.focus) return;
      const f = s.focus;
      await io.show({
        kind: 'focus-end', level: f.level, title: f.title, extra,
        canExtend: !f.extended, extendMin: Math.max(1, Math.ceil(f.timeboxMin / 2)), timeboxMin: f.timeboxMin,
        elapsedMin: Math.round((now() - f.startedAt) / 60000)
      }, null);
    }

    async function focusTimeout() {
      const s = await load();
      if (!s.focus) return;
      if (s.focus.level === 0) return; // 观察档：时间到也不打扰，一直记到用户自己结束
      if (s.detours.length === 0) { await showFocusEnd(); return; }
      const quota = swapQuota(s);
      let iu = -1;
      for (let i = s.detours.length - 1; i >= 0; i--) if (s.detours[i].quadrant === 'IU') { iu = i; break; }
      if (iu >= 0 && quota.ok) { await doSwap(iu); return; }
      const urgent = s.detours.find(d => d.quadrant === 'IU' || d.quadrant === 'UNI');
      if (urgent) {
        await update(st => { if (st.focus) st.focus.wrapPending = true; });
        const text = iu >= 0
          ? `主线「${s.focus.title}」时间到。置换额度已用完（${clock(quota.next)} 后可再置换），「${s.detours[iu].title}」按“紧急不重要”处理：先做完岔路，再回主线收尾。`
          : `主线「${s.focus.title}」时间到，但「${urgent.title}」紧急，岔路优先。做完后回到主线收尾。`;
        await io.show({ kind: 'toast', level: s.focus.level, text, sticky: true }, null);
        return;
      }
      // 只有“现在就做”的不紧急岔路在进行：以主线为准
      const r = await update(st => {
        const ids = st.detours.map(d => d.id);
        for (const d of st.detours) parkDetour(st, d);
        const target = st.detours[0].returnPlace || st.focus.lastPlace;
        st.detours = [];
        return { ids, target };
      });
      r.ids.forEach(id => io.clear('detour:' + id));
      await io.switchTo(r.target);
      await showFocusEnd('主线时间到，以主线为准：进行中的不紧急岔路已搁置。');
    }

    async function doSwap(idx) {
      const r = await update(s => {
        const d = s.detours[idx];
        const old = s.focus;
        const parkedIds = s.detours.slice(0, idx).map(b => b.id);
        for (const b of s.detours.slice(0, idx)) parkDetour(s, b);
        closeBranch(old, d, 'swap');
        const carried = s.detours.slice(idx + 1);
        carried.forEach(b => closeBranch(old, b, 'carried'));
        s.suspended.push({
          id: old.id, title: old.title, timeboxMin: old.timeboxMin, level: old.level,
          allowed: old.allowed, apps: old.apps,
          lastPlace: d.returnPlace || old.lastPlace, note: d.note, suspendedAt: now(), stats: old.stats,
          from: old.from || null, branches: old.branches || [], priorMin: workMin(old)
        });
        s.focus = newFocus({
          title: d.title, timeboxMin: d.timeboxMin, level: old.level,
          allowed: d.allowed, apps: d.apps, lastPlace: d.lastPlace,
          endsAt: Math.max(d.endsAt, now() + 5 * 60000), swappedFrom: old.title,
          from: { id: old.id, via: 'swap', branch: d.id }
        });
        carried.forEach((b, i) => addBranch(s.focus, b, i + 1));
        s.focus.stats.detours = s.detours.length - idx - 1;
        s.detours = s.detours.slice(idx + 1);
        s.lastSwapAt = now();
        return { newTitle: d.title, oldTitle: old.title, endsAt: s.focus.endsAt, level: old.level, ids: [d.id, ...parkedIds] };
      });
      r.ids.forEach(id => io.clear('detour:' + id));
      schedule('focus', r.endsAt);
      await io.show({
        kind: 'toast', level: r.level, sticky: true,
        text: `主线「${r.oldTitle}」时间到。「${r.newTitle}」重要且紧急，已置换为新主线；原主线已挂起，做完后会提示你恢复。2 小时内不能再置换。`
      }, null);
    }

    // opts.quiet：不弹收尾小结（拆分后马上开始下一件时用）
    async function focusAction(action, title, opts = {}) {
      if (action === 'extend') {
        const r = await update(s => {
          if (!s.focus || s.focus.extended) return { error: '只能延长一次' };
          // opts.minutes：用户自定义的延长分钟数；不给就用默认的短时选项（时长的一半）
          const custom = Math.round(Number(opts?.minutes));
          if (opts?.minutes != null && !(custom >= 1 && custom <= 240)) return { error: '请填 1–240 之间的分钟数' };
          const min = opts?.minutes != null ? custom : Math.max(1, Math.ceil(s.focus.timeboxMin / 2));
          s.focus.extended = true;
          s.focus.endsAt = now() + min * 60000;
          s.focus.wrapPending = false;
          return { ok: true, endsAt: s.focus.endsAt };
        });
        if (r.ok) schedule('focus', r.endsAt);
        return r;
      }
      // done / split / abandon：结束这一件事
      const r = await update(s => {
        const f = s.focus;
        if (!f) return { error: '没有进行中的主线' };
        let next = null;
        if (action === 'split' && title && String(title).trim()) s.nextUp.push(next = { id: uid(), title: String(title).trim(), from: { id: f.id, via: 'split' } });
        const ids = s.detours.map(d => d.id);
        for (const d of s.detours) parkDetour(s, d);
        s.detours = [];
        closeOpenSwitch(f);
        const sum = summarizeSwitches(f.switches, dwellMs);
        const summary = {
          focusId: f.id, title: f.title, outcome: action, startedAt: f.startedAt, endedAt: now(),
          plannedMin: f.timeboxMin, usedMin: Math.max(1, Math.round((now() - f.startedAt) / 60000)),
          stats: f.stats, breakdown: sum.counts, review: sum.review, distractMin: Math.round(dwellMs / 60000),
          swappedFrom: f.swappedFrom, laterCount: s.later.length,
          from: f.from || null, branches: f.branches || [], priorMin: f.priorMin || 0
        };
        if (f.level === 0) {
          summary.trail = closeTrail(f.trail, Math.round((now() - f.startedAt) / 1000));
          summary.observe = observeSummary(summary.trail, f.trailTabs, { sites: f.allowed, apps: f.apps });
        }
        s.history.unshift({ ...summary, review: undefined, trail: undefined, switches: f.switches || [] }); // 轨迹只进统计文件，不撑大状态文件
        s.history = s.history.slice(0, 30);
        s.focus = null;
        return { ok: true, ids, summary, next, nextUp: s.nextUp.slice(), level: f.level, parked: s.parked, suspended: s.suspended.at(-1) || null };
      });
      if (!r.ok) return r;
      io.clear('focus');
      r.ids.forEach(id => io.clear('detour:' + id));
      if (action !== 'abandon' && !opts?.quiet) {
        await io.show({ kind: 'summary', level: r.level, summary: r.summary, next: r.next, nextUp: r.nextUp, parked: r.parked, suspended: r.suspended }, null);
      }
      try { io.onFinish?.(finishRecord(r.summary)); } catch {}
      return { ok: true, summary: r.summary, next: r.next, level: r.level };
    }

    // 用户在小结里选了“先歇一会”：算出这一轮的总结，并记下休息时间（下一轮从这里重新算）
    // 一件接一件做下去（直接开始下一件）时不会走到这里，不打断心流
    async function rest() {
      return update(s => {
        if (s.focus) return { error: '还有一件事在进行中' };
        const round = roundOf(s.history, s.restAt || 0, now());
        s.restAt = now();
        return { ok: true, round };
      });
    }

    async function restore(timeboxMin) {
      const r = await update(s => {
        if (s.focus) return { error: '先结束当前主线' };
        const sp = s.suspended.pop();
        if (!sp) return { error: '没有被挂起的主线' };
        const tb = Math.max(1, Number(timeboxMin) || Math.ceil(sp.timeboxMin / 2));
        // 沿用原来的 id 和岔路记录：恢复的主线和挂起前是同一件事
        s.focus = newFocus({ id: sp.id, title: sp.title, timeboxMin: tb, level: sp.level, allowed: sp.allowed, apps: sp.apps, lastPlace: sp.lastPlace, from: sp.from || null, branches: sp.branches || [], priorMin: sp.priorMin || 0 });
        return { ok: true, title: sp.title, note: sp.note, place: sp.lastPlace, endsAt: s.focus.endsAt, level: sp.level };
      });
      if (!r.ok) return r;
      schedule('focus', r.endsAt);
      const moved = await io.switchTo(r.place);
      await io.show({ kind: 'return', level: r.level, title: r.title, toMain: true, note: r.note, restored: true }, moved ? r.place : null);
      return { ok: true };
    }

    async function discardSuspended() { return update(s => { s.suspended.pop(); return { ok: true }; }); }

    async function pause() {
      return update(s => {
        if (!s.focus) return { error: '没有进行中的主线' };
        if (s.focus.pauseUsed) return { error: '每件事只能暂停一次' };
        s.focus.pauseUsed = true;
        s.focus.pauseUntil = now() + 10 * 60000;
        return { ok: true };
      });
    }

    /* ---------- 岔路 ---------- */
    // place：登记时用户所在的位置；returnPlace：岔路结束后要回到的位置（不填则用当前线上次的位置）
    async function registerDetour(form, place, returnPlace) {
      const cur = await load();
      form = detourDefaults(cur.focus ? cur.focus.level : 3, form);
      if (form.urgent == null || form.important == null) return { error: '请先回答两个问题' };
      const quadrant = form.urgent ? (form.important ? 'IU' : 'UNI') : (form.important ? 'INU' : 'NUNI');
      const startNow = !!(form.urgent || form.doNow);
      const r = await update(s => {
        if (!s.focus) return { error: '还没有开始一件事' };
        const line = currentLine(s);
        if (startNow && s.detours.length >= MAX_DEPTH) return { error: `已经有 ${MAX_DEPTH} 层岔路了，先结束一层再开新的` };
        s.focus.stats.detours++;
        if (place) { const e = pendingSwitch(s.focus, place); if (e) { e.choice = 'detour'; e.dwellMs = 0; } }
        const item = {
          id: uid(), reason: form.reason || '其他',
          title: String(form.title || '').trim() || REASON_TITLE[form.reason] || '神秘突发情况',
          quadrant, timeboxMin: Math.max(1, Math.min(240, Number(form.timeboxMin) || 5)),
          note: String(form.note || '').trim()
        };
        const back = returnPlace || form.returnPlace || line.lastPlace || place || null;
        if (place && !samePlace(place, back)) item.place = place; // 用户是在岔路的网页上登记的：记下它
        if (!startNow) {
          addBranch(s.focus, item, s.detours.length + 1);
          parkDetour(s, item);
          return { ok: true, started: false, quadrant, title: item.title, level: s.focus.level, returnPlace: back };
        }
        const d = {
          ...item, startedAt: now(), endsAt: now() + item.timeboxMin * 60000, extended: false,
          returnPlace: back, lastPlace: place || null, parentTitle: line.title, allowed: [], apps: []
        };
        if (place && !samePlace(place, back)) placeAllow(d, place);
        s.detours.push(d);
        addBranch(s.focus, d, s.detours.length);
        return { ok: true, started: true, quadrant, id: d.id, endsAt: d.endsAt, depth: s.detours.length, title: d.title, level: s.focus.level, returnPlace: back };
      });
      if (r.error) return r;
      if (r.started) {
        schedule('detour:' + r.id, r.endsAt);
        if (r.depth >= MAX_DEPTH) {
          await io.show({ kind: 'toast', level: r.level, text: `已经离主线 ${MAX_DEPTH} 步远了。这一层做完就往回走吧。` }, place);
        }
      } else {
        const where = r.quadrant === 'INU' ? '已搁置，主线收尾时会提醒你' : '已存入稍后清单';
        r.toast = { kind: 'toast', level: r.level, text: `「${r.title}」${QUAD_NAME[r.quadrant]}：${where}。继续主线。` };
      }
      return r;
    }

    async function endDetour(outcome = 'done') {
      const r = await update(s => {
        if (!s.focus) return null;
        const d = s.detours.pop();
        if (!d) return null;
        if (outcome === 'parked') parkDetour(s, d);
        else closeBranch(s.focus, d, outcome);
        if (outcome === 'promoted') s.nextUp.push(nextOf({ ...d, place: d.lastPlace || d.place, from: { id: s.focus.id, via: 'detour', branch: d.id } }));
        const parent = currentLine(s);
        return {
          d, parentTitle: parent.title, toMain: s.detours.length === 0,
          wrapPending: s.focus.wrapPending && s.detours.length === 0,
          target: d.returnPlace || parent.lastPlace, fallback: parent.lastPlace, level: s.focus.level
        };
      });
      if (!r) return { error: '没有进行中的岔路' };
      io.clear('detour:' + r.d.id);
      let place = r.target;
      if (!(await io.switchTo(place))) {
        place = r.fallback;
        if (!(await io.switchTo(place))) place = null;
      }
      if (r.wrapPending) await showFocusEnd('紧急岔路已结束，现在给主线收尾。');
      else await io.show({ kind: 'return', level: r.level, title: r.parentTitle, from: r.d.title, toMain: r.toMain, note: r.d.note }, place);
      return { ok: true };
    }

    async function extendDetour() {
      const r = await update(s => {
        const d = s.detours.at(-1);
        if (!d) return { error: '没有进行中的岔路' };
        if (d.extended) return { error: '每条岔路只能延长一次' };
        d.extended = true;
        d.endsAt = now() + 5 * 60000;
        return { ok: true, id: d.id, endsAt: d.endsAt };
      });
      if (r.ok) schedule('detour:' + r.id, r.endsAt);
      return r;
    }

    async function detourTimeout(id) {
      const s = await load();
      if (!s.focus) return;
      const d = s.detours.find(x => x.id === id);
      if (!d) return;
      if (d !== s.detours.at(-1)) { schedule('detour:' + id, now() + 60000); return; } // 里面还有更深一层
      const level = s.focus.level;
      if (level === 0) return;
      if (level === 3) { // 严格档：自动搁置并切回
        await endDetour('parked');
        await io.show({ kind: 'toast', level, text: `严格档：岔路「${d.title}」超时，已自动搁置并带你回到「${d.parentTitle}」。` }, null);
        return;
      }
      await io.show({ kind: 'detour-timeout', level, title: d.title, parentTitle: d.parentTitle, canExtend: !d.extended, quadrant: d.quadrant }, null);
    }

    async function onAlarm(name) {
      if (name === 'focus') return focusTimeout();
      if (name.startsWith('detour:')) return detourTimeout(name.slice(7));
    }

    // 按当前状态重新安排计时器（中控重启、扩展从中控模式退回单机时用）
    async function resync() {
      const s = await load();
      if (!s.focus) return;
      schedule('focus', s.focus.endsAt);
      for (const d of s.detours) schedule('detour:' + d.id, d.endsAt);
    }

    /* ---------- 卡片 ---------- */
    async function detourFormCard(place, extra = {}) {
      const s = await load();
      if (!s.focus) return null;
      // 0 观察档不弹表：调用方见到 quick 就直接登记一条“岔路”
      return { kind: 'detour-form', level: s.focus.level, quick: s.focus.level === 0 && !extra.offline, returnPlace: place || null, lineTitle: currentLine(s).title, ...extra };
    }
    async function offlineCard(place) {
      const s = await load();
      if (!s.focus || s.focus.level === 0) return null;
      if (s.detours.some(d => d.reason === '网络')) return null;
      if (now() - lastOffline < 60000) return null;
      lastOffline = now();
      return detourFormCard(place, { offline: true, preset: { reason: '网络', title: '修网络', urgent: true } });
    }

    /* ---------- 列表 ---------- */
    async function listAction({ list, id, action }) {
      return update(s => {
        const arr = s[list];
        if (!Array.isArray(arr)) return { error: 'bad list' };
        const i = arr.findIndex(x => x.id === id);
        if (i < 0) return { error: 'not found' };
        const [item] = arr.splice(i, 1);
        if (action === 'toNext') { const n = nextOf(item); s.nextUp.push(n); return { ok: true, item: n }; }
        return { ok: true };
      });
    }

    // 中控接手：中控没有进行中的事、而扩展有，就采用扩展的状态
    async function adopt(other) {
      if (!other || !other.focus) return { adopted: false };
      const r = await update(s => {
        if (s.focus) return false;
        Object.assign(s, migrate(Object.assign(clone(DEFAULT_STATE), clone(other))));
        return true;
      });
      if (r) await resync();
      return { adopted: r };
    }

    return {
      getState, touch, observe, recordPrompt, decision, labelSwitch, forget, setSeason, setLayout, startFocus, focusAction, rest, restore, discardSuspended, pause,
      registerDetour, endDetour, extendDetour, onAlarm, resync, detourFormCard, offlineCard, listAction, adopt
    };
  }

  const api = {
    createEngine, isAllowed, currentLine, swapQuota, hostOf, isSearchUrl, normApp, samePlace, placeName, migrate,
    classify, summarizeSwitches, DISTRACT_DWELL_MS, roundOf, finishRecord, closeTrail, observeSummary, ROUND_GAP_MS, MAX_TRAIL,
    SEASONS, dwellSummary, detourDefaults, guessReason, UNLOCK_KEYS, UNLOCK_WEEK_DAYS, UNLOCK_PLOT_DETOURS, unlockFacts, applyUnlocks, QUAD_NAME, REASON_TITLE, REASON_SITES, REASON_APPS, IGNORED_APPS, BROWSER_APPS, SWAP_WINDOW_MS, MAX_DEPTH
  };
  root.FocusEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
