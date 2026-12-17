// 一事一毕 · 中控面板 / 扩展弹窗
// 默认是“简化视图”（docs/原型/调性/06-简化模式.html）：窄一列，只显示当下需要的——空闲 / 专注 / 岔路。
// “回顾”和“⋯ → 画板视图”是组件画板（05 的版式，已去装饰）：⋯ → 编辑布局 后可拖标题栏换位、× 删除、添加组件。
// 视图、布局和季节都存在中控状态里。
// 只换前端呈现：所有动作照旧发给中控（engine.js），状态机、计时、规则都不在这里。
const QUAD_NAME = { IU: '重要且紧急', UNI: '紧急不重要', INU: '重要不紧急', NUNI: '不紧急不重要' };
const LEVELS = [
  { v: 0, name: '0 观察', tip: '不弹任何卡片，只记下你去了哪儿' },
  { v: 1, name: '1 轻提示', tip: '屏幕中间轻轻问一句，不抢焦点，3 秒后自己消失' },
  { v: 2, name: '2 坚定', tip: '屏幕中间弹出卡片，必须选一项' },
  { v: 3, name: '3 严格', tip: '默认返回；放行要输入确认句并等 30 秒' }
];
const PRESET_TIMES = [25, 50, 90];
const app = document.getElementById('app');
const IS_HUB = !!window.__focusHub;

// 组件：尺寸 [列, 行]、名字
const SIZES = { timer: [2, 2], stack: [2, 2], plot: [2, 2], act: [2, 1], later: [1, 1], rules: [1, 1], queue: [1, 1], emb: [2, 2], week: [4, 1], bars: [2, 2], top: [2, 2], where: [2, 2] };
const NAMES = { timer: '主线倒计时', stack: '岔路栈', plot: '坐标 · 准星读数', act: '动作', later: '稍后清单', rules: '放行规则', queue: '下一件 · 搁置', emb: '今日纹章', week: '本周图鉴', bars: '每天专注', top: '花时间最多的事', where: '去向' };
const PRESETS = { auto: [], focus: ['timer', 'stack', 'plot', 'act', 'later', 'rules'], review: ['emb', 'week', 'bars', 'top'] };

let state = null;
let hubInfo = {};
let records = null;        // 统计记录（回顾组件用），打开回顾时读一次
let statsRange = 'week';
let preset = null;
let order = null;
let timer = null;
let addOpen = false;
let menuOpen = false;      // 右上角“⋯”菜单
let editing = false;       // 画板：编辑布局时才出现拖动和 ×
let moreOpen = false;      // 新建主线：这一次临时展开“更多设置”
let lastFocus = 'auto';    // “专注”按钮回到哪种视图
const prevHtml = {};       // 每个组件上一次的内容：变了才做一次“局部刷新”
const blankForm = level => ({ title: '', timeboxMin: 50, customMin: '', level, sites: '', apps: [], nextUpId: null });
let form = blankForm(1);

const send = msg => chrome.runtime.sendMessage(msg);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = s => app.querySelector(s);
function fmt(ms) {
  const neg = ms < 0, t = Math.floor(Math.abs(ms) / 1000);
  return (neg ? '+' : '') + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
const clock = t => new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
// “⋯ → 配色”：基础色、季节色两组色块，悬停显示名字
function swatches(T) {
  if (!T) return '';
  const cur = T.pick(state?.season || 'b1');
  const groups = [];
  for (const s of T.order) { const g = T.seasons[s].group || ''; let e = groups.find(x => x.g === g); if (!e) groups.push(e = { g, list: [] }); e.list.push(s); }
  return '<hr>' + groups.map(({ g, list }) => `<div class="swg">${esc(g)}</div><div class="sws">${list.map(s => { const c = T.colors(s);
    return `<button class="sw${cur === s ? ' on' : ''}" data-season="${s}" title="${esc(T.seasons[s].nameLong || T.seasons[s].name)}" aria-label="${esc(T.seasons[s].name)}" style="background:linear-gradient(90deg,${c.acc} 0 33%,${c.acc2} 33% 66%,${c.paper} 66%)"></button>`; }).join('')}</div>`).join('');
}
const theme = () => (globalThis.FocusTheme ? globalThis.FocusTheme.colors(state?.season || 'b1') : {});

/* ---------- 词块、像素墨渍、四角控制点 ---------- */
let SEED = 7;
const rnd = () => (SEED = (SEED * 9301 + 49297) % 233280) / 233280;
const hash = s => { let n = 7; for (const c of String(s)) n = (n * 31 + c.charCodeAt(0)) % 9973; return n; };
// 当前这件事被一块像素墨渍盖住：几团椭圆拼成，边缘散几颗像素
function blob(w, h, seed) {
  SEED = seed || 7;
  const px = 4, pad = 9, W = Math.ceil(w + pad * 2), H = Math.ceil(h + pad * 2);
  let r = '';
  const L = [[W / 2, H / 2, W / 2 - 5, H / 2 - 5], [W * (.2 + rnd() * .2), H * (.3 + rnd() * .3), W * .28, H * .42], [W * (.6 + rnd() * .2), H * (.4 + rnd() * .3), W * .3, H * .44]];
  for (let y = 0; y < H; y += px) for (let x = 0; x < W; x += px) {
    let d = 9;
    for (const [cx, cy, rx, ry] of L) { const dx = (x + px / 2 - cx) / rx, dy = (y + px / 2 - cy) / ry; d = Math.min(d, dx * dx + dy * dy); }
    const n = rnd();
    if (d < .82 + n * .3 || (d < 1.5 && n > .95)) r += `<rect x="${x}" y="${y}" width="${px}" height="${px}"/>`;
  }
  for (let i = 0; i < 3; i++) r += `<rect x="${Math.floor(rnd() * W / px) * px}" y="${rnd() < .5 ? 0 : H - px}" width="${px}" height="${px}"/>`;
  return `<svg class="blob" aria-hidden="true" width="${W}" height="${H}" style="left:${-pad}px;top:${-pad + 1}px">${r}</svg>`;
}
const tlen = (t, fs) => { let n = 0; for (const c of String(t)) n += /[\x00-\x7f′]/.test(c) ? .58 : 1; return n * fs + 14; };
// o: { fs, cur, gone, park, act, attrs }
function tok(t, o = {}) {
  const fs = o.fs || 14;
  const cls = 'tok' + (o.cur ? ' cur' : '') + (o.gone ? ' gone' : '') + (o.park ? ' park' : '') + (o.act ? ' act' : '');
  return `<span class="${cls}" style="font-size:${fs}px"${o.attrs || ''}>${o.cur ? blob(Math.min(tlen(t, fs), 420), fs * 1.5 + 2, hash(t)) : ''}<b>${esc(t)}</b></span>`;
}
const sel = inner => `<span class="sel">${inner}<i></i><i></i><i></i><i></i></span>`;
// 可点的小格：选中的被墨渍盖住、带四角控制点
const pick = (t, on, attrs, fs = 13) => `<span class="tok act${on ? ' on' : ''}" style="font-size:${fs}px"${attrs || ''}><b>${esc(t)}</b></span>`; // 选中 = 实心墨底，不用墨渍

/* ---------- 抖动纹章：一件事 = 一瓣（出去再回来），按季节有限色点出来 ---------- */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const rgb = h => (h || '#000000').match(/\w\w/g).map(x => parseInt(x, 16));
// 余弧没有纸底，用主题墨色压住亮色，保留各主题的强调色和花尖色。
function arcPalette(t) {
  const blend = (a, b, weight) => a.map((v, i) => Math.round(v + (b[i] - v) * weight));
  const ink = rgb(t['emb-ink']), core = rgb(t['emb-core']);
  return {
    ink: blend(ink, core, .35), tip: blend(ink, rgb(t['emb-tip']), .65),
    ring: blend(ink, rgb(t['emb-ring']), .52), core: blend(ink, core, .75)
  };
}
function emblem(cv, L, spec, transparent = false) {
  const c = document.createElement('canvas'); c.width = c.height = L;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, L, L); g.translate(L / 2, L / 2);
  const R = L * .38, P = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];
  if (spec && spec.length) {
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(.6, 'rgba(0,0,0,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, R, 0, 7); g.fill();
    g.strokeStyle = '#000'; g.lineWidth = Math.max(1, L / 90);
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3 - Math.PI / 2;
      for (const [l, w] of spec) { const r = l * R * 1.3; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(...P(a - w, r), ...P(a + w, r), 0, 0); g.stroke(); }
    }
    g.globalAlpha = .35; g.beginPath(); g.arc(0, 0, R * 1.02, 0, 7); g.stroke(); g.globalAlpha = 1;
  }
  const d = g.getImageData(0, 0, L, L).data;
  cv.width = cv.height = L;
  const o = cv.getContext('2d'), out = o.createImageData(L, L), T = theme();
  const palette = transparent ? arcPalette(T) : {
    ink: rgb(T['emb-ink']), tip: rgb(T['emb-tip']), ring: rgb(T['emb-ring']), core: rgb(T['emb-core'])
  };
  const { ink: INK, tip: TIP, ring: RING, core: CORE } = palette, PAP = rgb(T.paper);
  for (let y = 0; y < L; y++) for (let x = 0; x < L; x++) {
    const i = (y * L + x) * 4, on = d[i] / 255 < (BAYER[(y % 4) * 4 + x % 4] + .5) / 16;
    const dx = x - L / 2, dy = y - L / 2, rr = Math.sqrt(dx * dx + dy * dy);
    let col = on ? INK : PAP;
    if (on && rr > R * .86 && rr < R * 1.22) col = TIP;
    if (spec && spec.length && (Math.abs(rr - L * .455) < .6 || Math.abs(rr - L * .485) < .5 || (Math.abs(rr - L * .47) < .5 && (x + y) % 3 === 0))) col = RING;
    if ((on && rr < L * .05) || (!(spec && spec.length) && rr < 2.2)) col = spec && spec.length ? CORE : INK;
    if (!transparent || col !== PAP) out.data.set([...col, 255], i);
  }
  o.putImageData(out, 0, 0);
}
const nDet = r => (Array.isArray(r.detours) ? r.detours.length : Number(r.detours) || 0);
const petals = recs => recs.filter(r => r.usedMin > 0).slice(-4).map(r => [Math.min(1, .38 + r.usedMin / 80), Math.min(.95, .26 + nDet(r) * .12)]);
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/* ---------- 组件 ---------- */
const onDetour = () => !!(state.focus && (state.detours || []).length);
const W = {};

// 主线倒计时；没有进行中的事时是“新建主线”
W.timer = () => {
  const f = state.focus;
  if (!f) return newFocusBody();
  const det = onDetour();
  const total = f.timeboxMin * 60000, left = f.endsAt - Date.now(), done = Math.max(0, Math.min(1, 1 - left / total));
  return `<div class="mm">${clock(f.startedAt)} 开始 · 盒 ${f.timeboxMin}′ · ${esc(LEVELS[f.level].name)}</div>
    <div class="ttl">${det ? tok(f.title, { fs: 20 }) : sel(tok(f.title, { fs: 20, cur: 1 }))}</div>
    <div class="big ${det ? 'dt' : ''}" data-tick="main">${fmt(left)}</div>
    <div class="m" data-tick="mainNote">${det ? `主线暂停中 · 你在第 ${state.detours.length} 层岔路上` : left < 0 ? '已超时' : `剩余 · 走完 ${Math.round(done * 100)}%`}</div>
    <div class="prog"><div class="f" data-tick="bar" style="width:${done * 100}%"></div><div class="k" data-tick="knob" style="left:${done * 100}%"></div></div>
    <div class="mm scale"><span>0′</span><span>${Math.round(f.timeboxMin / 3)}′</span><span>${Math.round(f.timeboxMin * 2 / 3)}′</span><span>${f.timeboxMin}′</span></div>
    ${f.pauseUntil > Date.now() ? `<div class="mm" style="margin-top:6px">暂停中，${clock(f.pauseUntil)} 恢复提醒</div>` : ''}`;
};
function newFocusBody() {
  const sp = (state.suspended || []).at(-1);
  const next = state.nextUp || [];
  const cv = customValue();
  const recent = hubInfo.recentApps || [];
  return `${sp ? '<div class="mm">有一条被挂起的主线</div>' : ''}
    ${sp ? `<div class="susp">${tok('挂起', { fs: 11, park: 1 })}${tok(sp.title, { fs: 14 })}${sp.note ? `<span class="mm">断点：${esc(sp.note)}</span>` : ''}
      <span class="row">${tok('恢复', { fs: 12, act: 1, attrs: ' data-act="restore"' })}${tok('放弃', { fs: 12, act: 1, attrs: ' data-act="discard"' })}</span></div>` : ''}
    <input class="line-in" type="text" data-in="title" placeholder="写一件事，如：写完报告第 3 节" value="${esc(form.title)}">
    ${next.length && !opening ? `<div class="pk"><span class="lab">下一件</span>${next.map(n => pick(n.title, form.nextUpId === n.id, ` data-next="${esc(n.id)}"`, 12)).join('')}</div>` : ''}
    <div class="pk"><span class="lab">时间盒</span>${PRESET_TIMES.map(m => pick(m + '′', cv === null && form.timeboxMin === m, ` data-min="${m}"`)).join('')}
      <input class="tok-in${cv !== null && !Number.isNaN(cv) ? ' on' : ''}${Number.isNaN(cv) ? ' bad' : ''}" type="text" inputmode="numeric" data-in="custom" placeholder="自定义" value="${esc(form.customMin)}"><span class="mm">分钟</span></div>
    ${preset === 'auto' && !opening && !autoLayout().expand && !moreOpen ? `<button class="more" data-act="more">提醒：${esc(LEVELS[form.level].name.slice(2))}${form.apps.length ? ' · 应用 ' + form.apps.length : ''}${String(form.sites).trim() ? ' · 网站' : ''}　更多设置 ▾</button>` : `
    <div class="pk"><span class="lab">提醒</span>${LEVELS.map(l => pick(l.name, form.level === l.v, ` data-level="${l.v}" title="${esc(l.tip)}"`)).join('')}</div>
    <div class="mm tip">${esc(LEVELS[form.level].tip)}</div>
    ${recent.length && !opening ? `<div class="pk"><span class="lab">应用</span>${recent.slice(0, 6).map(a => pick(a.label || a.app, form.apps.includes(a.app), ` data-app="${esc(a.app)}" title="${esc(a.title || a.app)}"`, 12)).join('')}</div>` : ''}
    <div class="pk"><span class="lab">网站</span><input class="line-in sm" type="text" data-in="sites" placeholder="${IS_HUB ? 'overleaf.com, docs.google.com（可留空）' : '当前页面自动加入；可再写几个'}" value="${esc(form.sites)}"></div>`}
    <div class="act"><button class="a p" data-act="start">开始</button></div>
    <div class="err" data-part="err"></div>`;
}
function customValue() {
  const raw = String(form.customMin || '').trim();
  if (!raw) return null;
  const v = Number(raw);
  return Number.isInteger(v) && v >= 1 && v <= 240 ? v : NaN;
}

// 岔路栈：主线在最上，每深一层缩进一格；当前那层被墨渍盖住
W.stack = () => {
  const f = state.focus, ds = state.detours || [];
  if (!f) {
    const parked = state.parked || [];
    const back = (state.history || []).filter(h => h.endedAt >= dayStart(Date.now())).reduce((a, h) => a + ((h.stats && h.stats.detours) || 0), 0);
    return `<div class="mm">现在没有岔路${back ? ` · 今天收回 ${back} 条` : ''}</div>
      ${parked.length ? `<div class="mm" style="margin-top:10px">搁置的重要岔路</div><div class="tree">${parked.slice(-4).map(p => `<div>${tok(p.title, { fs: 13, park: 1 })}<button class="mini" data-list="parked" data-id="${esc(p.id)}" data-do="toNext">↑ 作为下一件</button></div>`).join('')}</div>` : ''}`;
  }
  // 有岔路：一行一层，缩进表示深度；墨渍只留给主组件里的“现在做”，这里用粗体标出当前这层
  const rows = [`<div class="t${ds.length ? '' : ' cur'}"><span>主线 · ${esc(f.title)}</span><em>${ds.length ? '暂停' : '在线上'}</em></div>`];
  ds.forEach((d, i) => {
    rows.push(`<div class="t${i === ds.length - 1 ? ' cur' : ''}" style="padding-left:${(i + 1) * 14}px"><span>└ ${esc(d.title)}</span><em data-tick="d${i}">${fmt(d.endsAt - Date.now())}</em></div>`);
    if (d.note) rows.push(`<div class="t nt" style="padding-left:${(i + 1) * 14 + 14}px"><span>断点：${esc(d.note)}</span></div>`);
  });
  const parked = (state.parked || []).slice(-2);
  return `<div class="mm">${ds.length ? `离主线 ${ds.length} 层${ds.length >= 3 ? ' · 再往下就看不见主线了' : ' · 做完这一层就往回走'}` : '在主线上'}</div>
    <div class="trail">${rows.join('')}</div>
    ${parked.length ? `<div class="mm" style="margin-top:6px">搁置：${parked.map(p => esc(p.title)).join('、')}</div>` : ''}`;
};

// 坐标：横轴 = 这件事做了几分钟，纵轴 = 离主线几层；准星停在“现在”
W.plot = () => {
  const f = state.focus;
  if (!f) return todayPlot();
  const ds = state.detours || [];
  const work = (f.priorMin || 0) + (Date.now() - f.startedAt) / 60000;
  const span = Math.max(f.timeboxMin, Math.ceil(work / 5) * 5, 10);
  const X = m => 52 + Math.min(m, span) * 336 / span, Y = [252, 186, 134, 82];
  // 由 branches 还原每一刻在第几层
  const ev = [];
  for (const b of f.branches || []) { ev.push([b.at, b.depth]); if (b.min != null && b.end) ev.push([b.at + b.min, b.depth - 1]); }
  ev.sort((a, b) => a[0] - b[0]);
  let p = `M${X(0)} ${Y[0]}`, depth = 0;
  for (const [t, dd] of ev) { const d2 = Math.max(0, Math.min(3, dd)); p += ` H${X(t)} V${Y[d2]}`; depth = d2; }
  const cur = Math.min(3, ds.length), cx = X(work), cy = Y[cur];
  p += ` H${cx}` + (depth !== cur ? ` V${cy}` : '');
  const labels = ['主线', ...[0, 1, 2].map(i => ds[i] ? ds[i].title : 'D' + (i + 1))];
  const ticks = [0, span / 3, span * 2 / 3, span].map(Math.round);
  const t = Math.floor(work), s = Math.floor((work - t) * 60);
  const up = cur === 0, bx = cx > 220 ? cx - 172 : cx + 14;
  return `<svg viewBox="0 0 400 300" preserveAspectRatio="xMidYMid meet" class="plot" shape-rendering="crispEdges">
    ${labels.map((n, i) => `<line x1="52" x2="392" y1="${Y[i]}" y2="${Y[i]}" stroke="var(--ink)" stroke-dasharray="1 3"/><text x="46" y="${Y[i] + 4}" text-anchor="end" class="ax">${esc(String(n).slice(0, 5))}</text>`).join('')}
    ${ticks.map(m => `<line x1="${X(m)}" x2="${X(m)}" y1="262" y2="270" stroke="var(--ink)"/><text x="${X(m)}" y="286" text-anchor="middle" class="axm">${m}′</text>`).join('')}
    <line x1="52" x2="392" y1="262" y2="262" stroke="var(--ink)"/>
    <path d="${p}" fill="none" stroke="var(--ink)" stroke-width="2"/>
    <line x1="${cx}" x2="${cx}" y1="56" y2="262" stroke="var(--ink)" stroke-dasharray="2 2"/><line x1="52" x2="392" y1="${cy}" y2="${cy}" stroke="var(--ink)" stroke-dasharray="2 2"/>
    <circle cx="${cx}" cy="${cy}" r="11" fill="none" stroke="var(--acc2)"/><circle cx="${cx}" cy="${cy}" r="17" fill="none" stroke="var(--acc2)" stroke-dasharray="2 2"/>
    <rect x="${cx - 5}" y="${cy - 5}" width="10" height="10" fill="var(--acc)"/>
    <rect x="${bx}" y="${cy + (up ? -50 : 14)}" width="158" height="34" fill="var(--paper)" stroke="var(--acc2)"/>
    <text x="${bx + 8}" y="${cy + (up ? -36 : 28)}" class="rd">T+${String(t).padStart(2, '0')}:${String(s).padStart(2, '0')}  D${cur}${cur ? '' : ' 主线'}</text>
    <text x="${bx + 8}" y="${cy + (up ? -23 : 41)}" class="rd2">${up ? `收回 ${(f.branches || []).filter(b => b.end).length} 条 · 在主线上` : esc(String(ds[ds.length - 1].title).slice(0, 10)) + ' · 第 ' + cur + ' 层'}</text></svg>`;
};
// 没有进行中的事：今天的坐标（横轴 = 一天中的时刻，每件事一块网点）
function todayPlot() {
  const recs = (records || []).filter(r => r.endedAt >= dayStart(Date.now()));
  const h0 = 6, h1 = 24, X = t => { const d = new Date(t); return 52 + Math.max(0, Math.min(1, (d.getHours() + d.getMinutes() / 60 - h0) / (h1 - h0))) * 336; };
  const blocks = recs.map(r => {
    const x1 = X(r.startedAt || r.endedAt - r.usedMin * 60000), x2 = Math.max(x1 + 3, X(r.endedAt));
    const hgt = 30 + Math.min(4, nDet(r)) * 34;
    return `<rect x="${x1}" y="${262 - hgt}" width="${x2 - x1}" height="${hgt}" fill="url(#dt)" stroke="var(--ink)"/>`;
  }).join('');
  const nx = X(Date.now());
  return `<svg viewBox="0 0 400 300" class="plot" shape-rendering="crispEdges">
    <defs><pattern id="dt" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="1.2" height="1.2" fill="var(--dith)"/></pattern></defs>
    ${[0, 1, 2, 3].map(i => `<line x1="52" x2="392" y1="${262 - 30 - i * 34}" y2="${262 - 30 - i * 34}" stroke="var(--ink)" stroke-dasharray="1 3"/>`).join('')}
    <text x="46" y="236" text-anchor="end" class="ax">主线</text><text x="46" y="130" text-anchor="end" class="ax">岔路多</text>
    ${[6, 9, 12, 15, 18, 21, 24].map(hh => `<line x1="${52 + (hh - h0) * 336 / (h1 - h0)}" x2="${52 + (hh - h0) * 336 / (h1 - h0)}" y1="262" y2="270" stroke="var(--ink)"/><text x="${52 + (hh - h0) * 336 / (h1 - h0)}" y="286" text-anchor="middle" class="axm">${hh}</text>`).join('')}
    <line x1="52" x2="392" y1="262" y2="262" stroke="var(--ink)"/>${blocks}
    <line x1="${nx}" x2="${nx}" y1="40" y2="262" stroke="var(--ink)" stroke-dasharray="2 2"/>
    <rect x="${nx - 5}" y="257" width="10" height="10" fill="var(--acc)"/>
    <text x="${Math.min(nx + 8, 300)}" y="52" class="rd">今天 ${recs.length} 件 · ${recs.reduce((a, r) => a + (r.usedMin || 0), 0)} 分钟</text></svg>`;
}

// 动作：主按钮用主色，其余细线框
W.act = () => {
  const f = state.focus;
  if (!f) {
    const n = (state.later || []).length;
    return `<div class="mm" style="margin-bottom:10px">没有进行中的事</div>
      <div class="act"><button class="a" data-act="toNew">写下一件事</button><button class="a" data-go="review">看看回顾</button></div>
      <div class="mm" style="margin-top:10px">稍后清单 ${n} 条 · 下一件 ${(state.nextUp || []).length} 条</div>`;
  }
  const ds = state.detours || [], quotaOk = !state.lastSwapAt || Date.now() >= state.lastSwapAt + 2 * 3600 * 1000;
  const line = ds.at(-1);
  return `<div class="mm" style="margin-bottom:10px">${line ? `在岔路上：${esc(line.title)} · ${line.timeboxMin || ''}′ 盒` : `在主线上：${esc(f.title)}`}</div>
    <div class="act">${line
      ? `<button class="a p" data-act="endDetour">岔路完成，回去</button><button class="a" data-act="interrupt">被打断</button><button class="a" data-act="done">完成主线</button>`
      : `<button class="a p" data-act="done">完成主线</button><button class="a" data-act="interrupt">被打断</button>${!f.pauseUsed ? '<button class="a" data-act="pause">暂停 10′</button>' : ''}`}
      <button class="a" data-act="abandon">放弃</button></div>
    <div class="mm" style="margin-top:10px">Alt+B 登记岔路 · 置换额度 ${quotaOk ? '可用' : clock(state.lastSwapAt + 2 * 3600 * 1000) + ' 后恢复'}</div>
    <div class="err" data-part="err"></div>`;
};

const listRows = (list, items, toNext) => items.map(it => `<div class="li"><span class="bx"></span><span class="lt" title="${esc(it.url || it.note || '')}">${it.url ? `<a href="${esc(it.url)}" target="_blank">${esc(it.text || it.title)}</a>` : esc(it.title || it.text)}</span>
  ${toNext ? `<button class="mini" data-list="${list}" data-id="${esc(it.id)}" data-do="toNext" title="设为下一件">↑</button>` : ''}<button class="x" data-list="${list}" data-id="${esc(it.id)}" title="删除">×</button></div>`).join('');
W.later = () => {
  const items = state.later || [];
  return `<div class="mm">${items.length} 条</div><div class="lst">${items.length ? listRows('later', items, true) : '<div class="mm" style="margin-top:8px">空的。被打断时选“记到稍后”，就会放到这里。</div>'}</div>`;
};
W.queue = () => {
  const next = state.nextUp || [], parked = state.parked || [];
  return `<div class="mm">下一件 ${next.length} · 搁置 ${parked.length}</div><div class="lst">${listRows('nextUp', next, false)}${listRows('parked', parked, true)}${!next.length && !parked.length ? '<div class="mm" style="margin-top:8px">没有排队的事</div>' : ''}</div>`;
};
W.rules = () => {
  const f = state.focus;
  const allowed = f ? [...(f.allowed || []), ...(f.apps || [])] : [];
  const rem = Object.entries(state.remember || {}).flatMap(([title, r]) => [...(r.apps || []).map(name => ({ title, kind: 'app', name })), ...(r.hosts || []).map(name => ({ title, kind: 'tab', name }))]);
  if (!allowed.length && !rem.length) return `<div class="mm">${f ? '只放行开始时用到的页面。' : '还没有放行规则。'}卡片上点“属于，继续”的网站和应用会记在这里。</div>`;
  return `<div class="tokwrap">${allowed.map(a => tok(a + ' ✓', { fs: 11 })).join('') || (f ? '<span class="mm">只放行开始时用到的页面</span>' : '')}</div>
    ${rem.length ? `<div class="mm" style="margin-top:6px">记住的放行</div><div class="tokwrap">${rem.map(r => `<span class="tok gone" style="font-size:11px" title="做「${esc(r.title)}」时自动放行"><b>${esc(r.name)}</b><button class="x in" data-forget='${esc(JSON.stringify(r))}' title="不再自动放行">×</button></span>`).join('')}</div>` : ''}`;
};

// 去向：今天 0 观察档的事去了哪些网站 / 应用（只有应用名和域名），按时长排
function whereToday() {
  const per = new Map();
  for (const r of (records || []).filter(r => r.endedAt >= dayStart(Date.now()) && r.observe)) {
    for (const e of r.observe.top || []) {
      const key = e.k + '|' + e.n, x = per.get(key) || { n: e.n, k: e.k, sec: 0, main: false };
      x.sec += e.sec || 0; x.main = x.main || !!e.main; per.set(key, x);
    }
  }
  const all = [...per.values()].filter(x => x.sec > 0).sort((a, b) => b.sec - a.sec);
  const total = all.reduce((a, x) => a + x.sec, 0), mainSec = all.filter(x => x.main).reduce((a, x) => a + x.sec, 0);
  return { rows: all.slice(0, 8), rest: all.slice(8).reduce((a, x) => a + x.sec, 0), restN: Math.max(0, all.length - 8), total, mainPct: total ? Math.round(mainSec / total * 100) : 0, count: all.length };
}
W.where = () => {
  if (!records) return '<div class="mm">读取中…</div>';
  const d = whereToday();
  if (!d.count) return '<div class="mm">今天还没有 0 观察档的记录。开始一件事时选“0 观察”，做完后这里会列出去了哪儿。</div>';
  const rows = d.rest ? [...d.rows, { n: `其他 ${d.restN} 处`, sec: d.rest, main: false }] : d.rows;
  const max = Math.max(...rows.map(x => x.sec));
  const t = sec => sec < 60 ? Math.max(1, Math.round(sec)) + ' 秒' : Math.round(sec / 60) + ' 分';
  return `<div class="mm">今天 · 共 ${t(d.total)}${d.mainPct ? ` · 主线相关 ${d.mainPct}%` : ''}</div>
    <div class="dw">${rows.map(x => `<div class="dw-r${x.main ? ' dw-m' : ''}"><span class="dw-n" title="${esc(x.n)}">${esc(x.n)}</span><span class="dw-b"><i style="width:${Math.max(3, x.sec / max * 100)}%"></i></span><span class="dw-t">${t(x.sec)}</span></div>`).join('')}</div>`;
};

// 回顾组件（统计）
const S = () => globalThis.FocusStats;
function agg(range) { return records && records.length ? S().aggregate(records, range, Date.now()) : null; }
W.emb = () => {
  if (!records) return '<div class="mm">读取中…</div>';
  const today = records.filter(r => r.endedAt >= dayStart(Date.now()));
  const mins = today.reduce((a, r) => a + (r.usedMin || 0), 0), det = today.reduce((a, r) => a + nDet(r), 0);
  // 季节名不再显示在纹章旁
  const d = new Date();
  if (!today.length) return `<div class="mm" style="padding:24px 0">今天还没有做完的事。做完第一件，这里会长出今天的纹章。</div>
    <div class="act"><button class="a sm" data-share="copy">复制本周分享图</button><button class="a sm" data-share="save">保存</button></div><div class="mm" data-part="sharemsg"></div>`;
  return `<div class="embw"><canvas class="px" data-emb="today" style="width:236px;height:236px"></canvas>
    <div class="embs"><div class="mm">${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}</div>
    <div class="mm" style="margin-top:12px">今天专注</div><div class="tot">${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}</div>
    ${[['完成', today.filter(r => r.outcome === 'done').length], ['岔路', det], ['拉回', today.reduce((a, r) => a + (r.caught || 0), 0)], ['做过的事', today.length]].map(r => `<div class="m kv">${r[0]}<span>${r[1]}</span></div>`).join('')}
    <div class="act" style="margin-top:auto"><button class="a p sm" data-share="copy">复制分享图</button><button class="a sm" data-share="save">保存</button></div>
    <div class="mm" data-part="sharemsg"></div></div></div>`;
};
W.week = () => {
  if (!records) return '<div class="mm">读取中…</div>';
  const now = new Date(), wd = (now.getDay() + 6) % 7, mon = dayStart(Date.now()) - wd * 86400000;
  return `<div class="weekw">${['一', '二', '三', '四', '五', '六', '日'].map((n, i) => {
    const t0 = mon + i * 86400000, rs = records.filter(r => r.endedAt >= t0 && r.endedAt < t0 + 86400000);
    const m = rs.reduce((a, r) => a + (r.usedMin || 0), 0);
    return `<div class="wd"><div class="mm${i === wd ? ' td' : ''}">${i === wd ? '今天' : '周' + n}</div>
      <canvas class="px" data-day="${i}" style="width:64px;height:64px"></canvas><div class="m">${t0 > Date.now() ? '—' : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0')}</div></div>`;
  }).join('')}</div>`;
};
W.bars = () => {
  const a = agg(statsRange);
  const chips = Object.entries(S().RANGES).map(([k, name]) => pick(name, statsRange === k, ` data-range="${k}"`, 12)).join('');
  if (!a) return `<div class="pk">${chips}</div><div class="mm" style="margin-top:12px">${records ? '还没有记录。做完第一件事后，这里会显示每天的专注时长。' : '读取中…'}</div>`;
  const max = Math.max(1, ...a.bars.map(b => b.value)), every = a.bars.length > 14 ? 5 : 1;
  return `<div class="pk">${chips}</div>
    <div class="kpis">${[[Math.floor(a.focusMin / 60) + ':' + String(Math.round(a.focusMin % 60)).padStart(2, '0'), a.rangeName + '专注'], [a.count, '完成'], [a.count ? a.onTimeRate + '%' : '—', '按时'], [a.caught, '拦下分心']].map(k => `<div class="kpi"><b>${esc(k[0])}</b><span>${k[1]}</span></div>`).join('')}</div>
    <div class="bars${a.bars.length > 14 ? ' dense' : ''}">${a.bars.map((b, i) => `<div class="bar-col${b.today ? ' today' : ''}" title="${esc(b.label)}：${esc(S().fmtMin(b.value).text)}"><div class="bar-track"><div class="bar${b.value ? '' : ' zero'}" style="height:${b.value ? Math.max(6, b.value / max * 100) : 3}%"></div></div><div class="bar-label">${i % every === 0 || b.today ? esc(b.label) : ''}</div></div>`).join('')}</div>`;
};
W.top = () => {
  const a = agg(statsRange);
  if (!a) return `<div class="mm">${records ? '还没有记录' : '读取中…'}</div>`;
  const items = statsRange === 'today' ? a.items.slice(0, 7).map(x => [x.title, x.usedMin + ' 分钟']) : a.top.map(x => [x.title, S().fmtMin(x.min).text + (x.count > 1 ? ' · ' + x.count + ' 次' : '')]);
  return `<div class="mm">${statsRange === 'today' ? '今天做了' : a.rangeName + ' · 花时间最多'}</div><div class="lst">${items.map(([t, r]) => `<div class="li"><span class="bx on"></span><span class="lt">${esc(t)}</span><span class="rt">${esc(r)}</span></div>`).join('') || '<div class="mm">—</div>'}</div>
    <div class="mm" style="margin-top:8px">突发岔路 ${a.detours} 次 · 分心 ${a.distracted} 次${a.abandoned ? ` · 放弃 ${a.abandoned} 件` : ''} · 累计 ${esc(S().fmtMin(a.totalMin).text)}</div>`;
};

/* ---------- 渐进组件（默认视图，对照 docs/原型/调性/07-渐进组件.html） ----------
   一点进来只有“新建主线”；开始后它原地变成倒计时。别的组件在用户第一次碰到对应情况时解锁（解锁判定在 engine.js 的 unlockFacts）。
   每块组件是一个独立的 <section class="aw" data-id>：内容由 W[id]() 生成，位置存在 state.layout.auto.pos。
   以后要把组件拖出窗口变成桌面小组件，只需要把同一个 W[id]() 放进单独的窗口——这里不依赖组件之间的 DOM 关系。 */
const UNLOCK_UI = ['stack', 'later', 'rules', 'emb', 'week', 'plot', 'where'];
const UNLOCK_WHEN = { stack: '第一次登记岔路后', later: '第一次记到稍后后', rules: '第一次“属于，继续”后', emb: '第一次做完一件事后', week: '累计用满 3 天后', plot: '累计 10 条岔路后', where: '第一次做完一件 0 观察档的事后' };
const UNLOCK_TIP = {
  stack: '你刚登记了第一条岔路，它记着回去的路。', later: '先放在这儿，做完这件事再看。', rules: '你放行过的网站和应用在这里，可以取消。',
  emb: '做完的事会长成一枚纹章，可以分享。', week: '这周每天一枚。', plot: '看一件事里你什么时候、走得多远。',
  where: '0 观察档时去了哪些网站和应用、各待了多久。'
};
const AUTO_W = { main: 400, stack: 260, later: 260, rules: 260, emb: 320, week: 330, plot: 400, where: 360 };
const RIGHT = ['stack', 'later', 'rules'];
const GAP = 8;            // 组件离窗口边的距离
const SNAP = 12;          // 靠近多少像素就吸附
let autoL = null;
// 今日开场：每天第一次打开中控时只有“新建主线”（提醒、网站直接展开，不显示应用、下一件、⋯ 和别的组件）。
// 点开始、点“显示全部组件”或把窗口藏起来，就退出开场；当天再打开照常。
let opening = false;
let shownPending = false; // 窗口出现时页面还没读到状态：读到后再判断
const OPEN_KEY = 'focus.panelShownDay'; // 换过名字：旧版在后台加载时就记了日期（不准），换名后重新开始记
function checkOpening() {
  const O = globalThis.FocusOpening;
  if (!IS_HUB || !O || !state) return false;
  let last = null; try { last = localStorage.getItem(OPEN_KEY); } catch {}
  const today = O.dayKey(Date.now());
  if (last === today) return false;
  try { localStorage.setItem(OPEN_KEY, today); } catch {}
  opening = O.isDayOpening(last, Date.now(), state);
  if (opening) { preset = 'auto'; menuOpen = false; }
  return opening;
}         // { pos: {id: [x, y]}, hidden: [id], expand }
let prevIds = null;       // 上一次画了哪些组件：新出现的刷新一次
function autoLayout() {
  if (!autoL) { const a = state.layout?.auto || {}; autoL = { pos: { ...(a.pos || {}) }, hidden: [...(a.hidden || [])], expand: !!a.expand }; }
  return autoL;
}
function saveAuto() { send({ type: 'setLayout', preset: IS_HUB ? preset : (state.layout?.preset || 'auto'), auto: autoL }).catch(() => {}); }
const isUnlocked = k => state.unlocked && state.unlocked[k] != null;
function autoIds() { if (opening && !state.focus) return ['main']; const L = autoLayout(); return ['main', ...UNLOCK_UI.filter(k => isUnlocked(k) && !L.hidden.includes(k))]; }

// 主组件：没事时是新建主线，开始后原地变成倒计时
function focusBody() {
  const f = state.focus;
  const ds = state.detours || [], cur = ds.at(-1), T = cur || f;
  const left = T.endsAt - Date.now(), total = (T.timeboxMin || f.timeboxMin) * 60000;
  const done = Math.max(0, Math.min(1, 1 - left / total));
  return `<div class="sv">
    <div class="lbl">${cur ? `现在做 · 岔路第 ${ds.length} 层` : '现在做'}</div>
    <div class="nowrow"><span class="now">${esc(T.title)}</span></div>
    <div class="bigs" data-tick="${cur ? 'd' + (ds.length - 1) : 'main'}">${fmt(left)}</div>
    <div class="pl"><i data-tick="${cur ? 'dbar' : 'bar'}" style="width:${done * 100}%"></i></div>
    <div class="meta"><span>${cur ? `岔路 · 共 ${cur.timeboxMin || ''}′` : `剩余 · 共 ${f.timeboxMin}′`}</span><span>${cur ? `主线还剩 <b data-tick="main">${fmt(f.endsAt - Date.now())}</b>` : clock(f.startedAt) + ' 开始'}</span></div>
    ${f.pauseUntil > Date.now() ? `<div class="note">暂停中，${clock(f.pauseUntil)} 恢复提醒</div>` : ''}
    <div class="sbtns"><button class="b p" data-act="${cur ? 'endDetour' : 'done'}">${cur ? '岔路完成，回主线' : '完成'}</button><button class="b" data-act="interrupt">我被打断了</button></div>
    <div class="links">${cur ? '<button data-act="done">完成主线</button>' : (!f.pauseUsed ? '<button data-act="pause">暂停 10 分钟</button>' : '')}<button data-act="abandon">放弃</button></div>
    <div class="err" data-part="err"></div></div>`;
}
// 解锁提示：主组件底部一行小字（30 分钟内解锁的最新一块）；还没登记过岔路时，教一句怎么登记
function hintLine() {
  const u = state.unlocked || {};
  const recent = UNLOCK_UI.filter(k => u[k] > 0 && Date.now() - u[k] < 30 * 60000).sort((a, b) => u[b] - u[a])[0];
  if (recent) return `<div class="unlock"><b>新组件 · ${NAMES[recent]}</b>：${UNLOCK_TIP[recent]}</div>`;
  if (state.focus && !isUnlocked('stack')) return '<div class="unlock">被打断时点“我被打断了”，或按 Alt+B。</div>';
  return '';
}
// 当前这件事：整个窗口唯一一块像素墨渍（量好文字宽度再画）
function inkNow() {
  app.querySelectorAll('.now').forEach(el => {
    el.querySelector('.blob')?.remove();
    el.insertAdjacentHTML('afterbegin', blob(el.offsetWidth - 14, el.offsetHeight - 4, hash(el.textContent)));
  });
}
function autoMenu() {
  const T = globalThis.FocusTheme, L = autoLayout();
  return `<div class="menu amenu"><div class="hd">组件</div>
    ${UNLOCK_UI.map(k => isUnlocked(k)
      ? `<div data-toggle="${k}">${NAMES[k]}<small>${L.hidden.includes(k) ? '已收起 · 找回' : '✓'}</small></div>`
      : `<div class="off">${NAMES[k]}<small>${UNLOCK_WHEN[k]}</small></div>`).join('')}
    <hr><div data-act="expand">总是展开设置<small>${L.expand ? '✓' : ''}</small></div>
    ${swatches(T)}
  </div>`;
}
/* ---------- 局部刷新：只在少数有意义的时刻轻轻过渡一下（白名单，想加减就改这里） ----------
   点按钮、选时间盒 / 档位、输入、展开设置、每秒计时、数字变化：一律不动。
   会动的只有：开始一件事（新建主线变成倒计时）、岔路回到主线、一件事做完、新组件第一次出现。 */
let lastMoment = null; // 上一次画时的状态快照
function momentNow() {
  const f = state?.focus;
  return { on: !!f, depth: (state?.detours || []).length, done: (state?.history || []).length };
}
function flashMoment() {
  const a = lastMoment, b = momentNow();
  lastMoment = b;
  if (!a) return null;
  if (!a.on && b.on) return 'start';
  if (a.on && b.depth < a.depth) return 'back';
  if (a.on && !b.on && b.done > a.done) return 'done';
  return null;
}
const FLASH_ON = { start: ['main', 'timer'], back: ['main', 'timer', 'stack'], done: ['main', 'timer', 'emb'] };
// 一次刷新会跨过好几次重画（开始后状态推送、load 各画一次）：记下每块从什么时候开始刷新，重画时接着播，不被打断
const flashing = {};
const RF_MS = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--refresh-ms')) || 280;
function rfTag(id, trigger) {
  const t = Date.now();
  if (trigger && !(flashing[id] && t - flashing[id] < RF_MS())) flashing[id] = t;
  const el = flashing[id] ? t - flashing[id] : Infinity;
  if (el >= RF_MS()) { delete flashing[id]; return ''; }
  return `<i class="rf" style="animation-delay:-${el}ms"></i>`;
}
function renderAuto(moment) {
  const f = state.focus, ds = state.detours || [];
  const ids = autoIds();
  if (f) opening = false;
  const hasMenu = !opening && (UNLOCK_UI.some(isUnlocked) || (records && records.length) || !!f);
  const tiles = ids.map(id => {
    const main = id === 'main';
    const body = main ? (f ? focusBody() : newFocusBody()) + (opening ? '<div class="allw"><button data-act="allWidgets">显示全部组件</button></div>' : hintLine()) : W[id]();
    const fresh = prevIds && !prevIds.includes(id) && state.unlocked?.[id] > Date.now() - 60000; // 刚解锁的新组件（收起后找回、开场结束时回来的不算）
    const changed = (moment && FLASH_ON[moment].includes(id)) || fresh;
    const title = main ? (f ? (ds.length ? '主线 · 岔路中' : '主线') : '新建主线') : NAMES[id];
    const ctl = main
      ? `${hasMenu ? '<span class="segt"><button data-view="focus" class="on">专注</button><button data-view="review">回顾</button></span><button class="ib" data-act="menu" title="组件、配色">⋯</button>' : ''}${IS_HUB ? '<button class="ib" data-win="close" title="藏到托盘">×</button>' : ''}`
      : `<button class="ib" data-hide="${id}" title="收起（从 ⋯ 找回）">×</button>`;
    return `<section class="w aw" data-id="${id}" style="${IS_HUB ? `width:${AUTO_W[id]}px` : ''}">
      <div class="wh${main ? ' wmain' : ''}"${!main && IS_HUB ? ' data-drag="1"' : ''}><span>${title}</span><span class="sp"></span>${ctl}</div>
      <div class="wb">${body}</div>${rfTag(id, changed && prevIds)}</section>`;
  }).join('');
  app.innerHTML = `<div class="adesk">${tiles}${menuOpen ? autoMenu() : ''}</div>`;
  prevIds = ids;
  inkNow();
  drawCanvases();
  if (IS_HUB) { placeAuto(ids); watchAutoSizes(); }
}
// 摆放：用户拖过的组件在原位；没拖过的按默认吸附——岔路栈 / 稍后 / 放行贴主组件右边往下排，纹章 / 图鉴 / 坐标贴下边往右排
function placeAuto(ids) {
  const L = autoLayout(), el = id => app.querySelector(`.aw[data-id="${id}"]`);
  const at = (e, x, y) => { e.style.left = x + 'px'; e.style.top = y + 'px'; };
  const m = el('main'); at(m, GAP, GAP);
  const mw = m.offsetWidth, mh = m.offsetHeight;
  let ry = GAP, rBottom = GAP + mh;
  const rx = GAP + mw - 1;
  for (const id of ids.filter(x => RIGHT.includes(x))) {
    const e = el(id);
    if (L.pos[id]) at(e, ...L.pos[id]); else { at(e, rx, ry); ry += e.offsetHeight - 1; rBottom = Math.max(rBottom, ry + 1); }
  }
  const bottom = ids.filter(x => x !== 'main' && !RIGHT.includes(x) && !L.pos[x]);
  const rowW = bottom.reduce((a, id) => a + el(id).offsetWidth - 1, 0);
  let bx = GAP;
  const by = (rowW > mw + 1 ? Math.max(GAP + mh, rBottom) : GAP + mh) - 1;
  for (const id of ids.filter(x => x !== 'main' && !RIGHT.includes(x))) {
    const e = el(id);
    if (L.pos[id]) at(e, ...L.pos[id]); else { at(e, bx, by); bx += e.offsetWidth - 1; }
  }
  unoverlap();
}
// 不重叠：组件长高了（展开更多设置、纹章画出来）或存下的旧位置和新尺寸冲突时，后面的组件往下让；
// 主线永远不动，拖动中的那块最后排（它挪，别人不动）
function unoverlap(last) {
  const all = [...app.querySelectorAll('.aw')];
  if (!all.length || !globalThis.FocusLayout) return sizeDesk();
  const rank = e => (e.dataset.id === 'main' ? -1 : e === last ? 1 : 0);
  const rects = all.sort((a, b) => rank(a) - rank(b) || a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft)
    .map(e => ({ id: e.dataset.id, x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight, e }));
  const pos = FocusLayout.resolve(rects);
  const L = autoLayout();
  for (const r of rects) {
    const [x, y] = pos[r.id];
    if (y !== r.y) { r.e.style.top = y + 'px'; if (L.pos[r.id]) L.pos[r.id] = [x, y]; }
  }
  sizeDesk();
}
// 组件内容变高 / 变矮时（字体晚到、统计数据回来、展开收起）重新避让，窗口跟着变
let autoRO = null;
function watchAutoSizes() {
  autoRO?.disconnect();
  if (!IS_HUB || preset !== 'auto' || typeof ResizeObserver === 'undefined') return;
  let pending = false;
  autoRO = new ResizeObserver(() => { if (pending || adrag) return; pending = true; requestAnimationFrame(() => { pending = false; unoverlap(); fitWindow(); }); });
  app.querySelectorAll('.aw').forEach(e => autoRO.observe(e));
}
// 窗口贴着组件：算出所有组件（和打开的菜单）的外框，窗口就这么大
// 纯余弧复用主线时钟。只在内容变化时生成位图，每秒只转动贴图、更新已过的墨点。
let focusArc = null;
function positionArc(desk, width, height, rects) {
  const old = focusArc;
  const b = FocusLayout.arcPocket(width, height, rects, old?.box);
  if (!b) { old?.el.remove(); focusArc = null; return; }
  const flip = old && (old.box.left !== b.left || old.box.top !== b.top);
  if (!old || flip) {
    const el = document.createElement('div'), cv = document.createElement('canvas');
    el.className = 'focus-arc';
    el.setAttribute('aria-hidden', 'true');
    el.append(cv);
    const dots = Array.from({ length: 50 }, () => el.appendChild(document.createElement('i')));
    desk.prepend(el);
    focusArc = { el, cv, dots, box: b, previewStart: Date.now() };
    if (flip) {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        old.el.animate([{ opacity: .24 }, { opacity: 0 }], 260).onfinish = () => old.el.remove();
        el.animate([{ opacity: 0 }, { opacity: .24 }], 260);
      } else old.el.remove();
    }
  }
  const a = focusArc;
  a.box = b;
  const { x, y, w, h, left, top } = b;
  Object.assign(a.el.style, { left: x+'px', top: y+'px', width: w+'px', height: h+'px',
    transform: 'scale(' + (left ? -1 : 1) + ',' + (top ? -1 : 1) + ')' });
  const narrow = Math.min(w, h) < 100;
  const R = Math.min(Math.min(w, h) * 1.58, Math.max(w, h) * .90);

  a.cv.style.width = a.cv.style.height = R * 1.84 + 'px';
  const lo = Math.acos(Math.min(1, (w-9)/R)) + .028;
  const hi = Math.asin(Math.min(1, (h-9)/R)) - .028;
  a.dots.forEach((dot, i) => {
    const t = i / 49, angle = lo + (hi-lo)*t;
    dot.style.left = (narrow ? (w > h ? 9+(w-18)*t : w/2) : w-R*Math.cos(angle)) + 'px';
    dot.style.top = (narrow ? (h >= w ? 9+(h-18)*t : h/2) : h-R*Math.sin(angle)) + 'px';
  });
  if (a !== old) updateArc(state.focus);
}
function updateArc(f) {
  const a = focusArc;
  if (!a || !a.el.isConnected) return;
  const now = Date.now(), day = dayStart(now);
  if (a.day !== day || a.records !== records || a.season !== state.season) {
    const spec = petals((records || []).filter(r => r.endedAt >= day));
    // 首件事尚无历史时只作预览，不向统计写入记录。
    emblem(a.cv, 300, spec.length ? spec : petals([{ usedMin: f?.timeboxMin || 50 }]), true);
    a.el.style.color = 'rgb(' + arcPalette(theme()).ink.join(',') + ')';
    a.day = day; a.records = records; a.season = state.season;
  }
  // 未开始时仅慢转预览，刻度不消耗。
  const total = (f?.timeboxMin || 50) * 60000;
  const elapsed = f ? Math.max(0, Math.min(total, total - (f.endsAt - now))) : 0;
  const progress = f ? elapsed / total : (now - a.previewStart) / total;
  const angle = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : progress * 30;
  a.cv.style.transform = 'translate(-50%, -50%) rotate(' + (11 + angle) + 'deg)';
  const faded = Math.floor(50 * elapsed / total);
  if (a.faded !== faded) {
    a.dots.forEach((dot, i) => { dot.style.opacity = i < faded ? '.13' : '1'; });
    a.faded = faded;
  }
}
function sizeDesk() {
  const desk = app.querySelector('.adesk');
  if (!desk) return;
  let w = 0, h = 0;
  const rects = [...desk.querySelectorAll('.aw, .amenu')].map(e => ({
    x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight
  }));
  for (const r of rects) { w = Math.max(w, r.x + r.w); h = Math.max(h, r.y + r.h); }
  desk.style.width = w + GAP + 'px'; desk.style.height = h + GAP + 'px';
  if (IS_HUB) refreshArcBounds();
}
function refreshArcBounds() {
  const desk = app.querySelector('.adesk');
  if (!desk || !IS_HUB || !state) return;
  // 背景按当前可见区域排布。窗口尺寸仍由组件决定，避免缩放触发反复自动贴合。
  const { clientWidth: width, clientHeight: height } = document.documentElement;
  const rects = [];
  for (const el of desk.querySelectorAll('.aw, .amenu')) {
    const b = el.getBoundingClientRect();
    const x = Math.max(0, b.left), y = Math.max(0, b.top);
    const w = Math.min(width, b.right) - x, h = Math.min(height, b.bottom) - y;
    if (w > 0 && h > 0) rects.push({ x, y, w, h });
  }
  positionArc(desk, width, height, rects);
}
if (IS_HUB) {
  let queued = false;
  const followViewport = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; refreshArcBounds(); });
  };
  window.addEventListener('resize', followViewport);
  window.addEventListener('scroll', followViewport, { passive: true });
}
// 拖标题栏移动；靠近别的组件 12px 内吸附（贴边、对齐），拖开就拆开
let adrag = null;
function bindAutoDrag() {
  if (!IS_HUB || preset !== 'auto') { app.onpointerdown = app.onpointermove = app.onpointerup = null; return; }
  app.onpointerdown = e => {
    const hd = e.target.closest('.wh[data-drag]');
    if (!hd || e.target.closest('button')) return;
    const w = hd.closest('.aw');
    adrag = { id: w.dataset.id, w, dx: e.clientX - w.offsetLeft, dy: e.clientY - w.offsetTop, x0: w.offsetLeft, y0: w.offsetTop };
    w.classList.add('dragging'); hd.setPointerCapture?.(e.pointerId); e.preventDefault();
  };
  app.onpointermove = e => {
    if (!adrag) return;
    let x = Math.max(GAP, e.clientX - adrag.dx), y = Math.max(GAP, e.clientY - adrag.dy);
    const me = [x, y, adrag.w.offsetWidth, adrag.w.offsetHeight];
    for (const o of app.querySelectorAll('.aw')) {
      if (o === adrag.w) continue;
      const r = [o.offsetLeft, o.offsetTop, o.offsetWidth, o.offsetHeight];
      const vOv = me[1] < r[1] + r[3] && me[1] + me[3] > r[1], hOv = me[0] < r[0] + r[2] && me[0] + me[2] > r[0];
      if (vOv && Math.abs(me[0] - (r[0] + r[2] - 1)) < SNAP) { x = r[0] + r[2] - 1; if (Math.abs(y - r[1]) < SNAP) y = r[1]; }
      else if (vOv && Math.abs(me[0] + me[2] - 1 - r[0]) < SNAP) { x = r[0] - me[2] + 1; if (Math.abs(y - r[1]) < SNAP) y = r[1]; }
      if (hOv && Math.abs(me[1] - (r[1] + r[3] - 1)) < SNAP) { y = r[1] + r[3] - 1; if (Math.abs(x - r[0]) < SNAP) x = r[0]; }
      else if (hOv && Math.abs(me[1] + me[3] - 1 - r[1]) < SNAP) { y = r[1] - me[3] + 1; if (Math.abs(x - r[0]) < SNAP) x = r[0]; }
    }
    x = Math.max(GAP, x); y = Math.max(GAP, y);
    adrag.w.style.left = x + 'px'; adrag.w.style.top = y + 'px';
    sizeDesk(); fitWindow();
  };
  app.onpointerup = () => {
    if (!adrag) return;
    const d = adrag; adrag = null;
    d.w.classList.remove('dragging');
    // 只是点了一下标题栏（没拖动）：不把默认位置固定下来，免得以后组件长高时互相压住
    if (Math.abs(d.w.offsetLeft - d.x0) + Math.abs(d.w.offsetTop - d.y0) < 3) return;
    unoverlap(d.w); // 松手时压住别人：拖动的这块往下让到空处
    autoLayout().pos[d.id] = [d.w.offsetLeft, d.w.offsetTop];
    saveAuto(); fitWindow();
  };
}

/* ---------- 视图与画板 ---------- */
function layoutFromState() {
  if (!preset) preset = 'auto'; // 每次打开都从渐进组件开始；旧版存下的 focus / simple / mini 画板不再恢复（回顾从 ⋯ 进入）
  if (preset !== 'review') lastFocus = preset;
  const saved = state.layout?.[preset];
  order = Array.isArray(saved) && saved.length ? saved.filter(id => SIZES[id]) : PRESETS[preset].slice();
}
function saveLayout() { if (IS_HUB) send({ type: 'setLayout', preset, order: preset === 'auto' ? null : order }).catch(() => {}); }
function setPreset(p) {
  preset = p;
  menuOpen = false; addOpen = false; // 换视图时收起 ⋯ 菜单（点了菜单里的“回顾”，菜单不该跟到回顾页上）
  if (p === 'auto') editing = false;
  layoutFromState();
  saveLayout(); refreshAll();
}

let seenState;            // 上一次读到的状态（判断“刚开始了一件事”用；第一次读到时是 undefined）
async function load() {
  const r = await send({ type: 'getState' });
  state = r.state || { focus: null, detours: [], suspended: [], parked: [], later: [], nextUp: [] };
  const started = globalThis.FocusOpening?.focusStarted(seenState, state);
  if (seenState?.focus && seenState.focus.id !== state.focus?.id) records = null;
  seenState = state;
  hubInfo = r.hub || {};
  document.documentElement.dataset.season = state.season || 'b1';
  if (!order) layoutFromState();
  if (shownPending) { shownPending = false; checkOpening(); }
  render();
  if (started) powerOff(); // 不管从哪儿开始的（这里、卡片、扩展、清单、快捷键）：中控 / 扩展弹窗都关机收起
  if (!records && (IS_HUB || hubInfo.connected)) send({ type: 'getStats' }).then(x => { records = x?.records || []; render(); }).catch(() => {});
}
const refreshAll = () => { Object.keys(prevHtml).forEach(k => delete prevHtml[k]); render(true); };

function menuHtml() {
  const T = globalThis.FocusTheme, board = preset !== 'auto';
  return `<div class="menu">
    ${board && IS_HUB ? `<div data-act="edit">编辑布局<small>${editing ? '✓' : ''}</small></div>` : ''}
    ${board && IS_HUB && editing ? '<div data-act="addOpen">添加组件…</div>' : ''}
    ${swatches(T)}
  </div>`;
}
function render(flashAll) {
  focusArc = null;
  clearInterval(timer);
  document.body.classList.toggle('hub', IS_HUB);
  document.body.classList.toggle('auto', preset === 'auto' || !preset);
  const connected = IS_HUB || hubInfo.connected;
  const f = state?.focus, ds = state?.detours || [];
  const st = !connected ? '中控未运行' : f ? (ds.length ? `岔路 ${ds.length} 层` : '主线') : '';
  const head = `<header class="top">
    <div class="brand"><b>一事一毕</b>${st ? `<span class="st${f ? (ds.length ? ' det' : ' on') : ''}"><i></i>${st}</span>` : ''}</div>
    <div class="tbar">${connected ? `<span class="segt"><button data-view="focus" class="${preset !== 'review' ? 'on' : ''}">专注</button><button data-view="review" class="${preset === 'review' ? 'on' : ''}">回顾</button></span>
      <span class="menuw"><button class="ib" data-act="menu" title="更多">⋯</button>${menuOpen ? menuHtml() : ''}</span>` : ''}
      ${IS_HUB && window.hubBridge?.winCtl ? `<span class="winctl"><button data-win="min" title="最小化">–</button><button data-win="close" title="关闭（藏到托盘）">×</button></span>` : ''}</div></header>`;
  if (!connected) { app.innerHTML = head; renderHubDown(); bind(); fitWindow(); return; }
  const moment = flashMoment();
  if (preset === 'auto') { renderAuto(moment); bind(); tick(); timer = setInterval(tick, 1000); fitWindow(); const t0 = $('[data-in="title"]'); if (t0 && !state.focus && document.activeElement === document.body) t0.focus(); return; }
  if (preset === 'auto') {
    renderAuto(moment);
  } else {
    const ord = preset === 'review' && whereToday().count && !order.includes('where') ? [...order, 'where'] : order; // 今天有 0 观察档记录：回顾里多一块“去向”
    const tiles = ord.map(id => {
      const body = W[id]();
      const [c, r] = SIZES[id];
      const changed = moment && FLASH_ON[moment].includes(id);
      return `<section class="w" data-id="${id}" style="--c:${c};--r:${r}">
        <div class="wh"${editing ? ' draggable="true"' : ''}><span>${id === 'timer' && !state.focus ? '新建主线' : NAMES[id]}</span>${editing ? `<span class="wx" data-remove="${id}" title="删除这个组件">×</span>` : ''}</div>
        <div class="wb">${body}</div>${rfTag(id, changed)}</section>`;
    }).join('');
    const ghost = editing ? `<div class="ghost" data-act="addOpen"><span>+ 添加组件</span></div>` : '';
    app.innerHTML = head + `<div class="board${editing ? ' editing' : ''}">${tiles}${ghost}</div>${addOpen ? addPanel() : ''}` +
      (editing ? '<div class="foot mm">拖组件标题栏换位置 · × 删除 · 布局会记住 · 再点“⋯ → 编辑布局”结束</div>' : '');
    drawCanvases();
  }
  bind();
  tick();
  timer = setInterval(tick, 1000);
  fitWindow();
  const t = $('[data-in="title"]');
  if (t && !state.focus && document.activeElement === document.body) t.focus();
}
// 中控窗口：简化视图时高度贴着内容，画板时放大
let lastPanelFit = null;
function fitWindow() {
  if (!IS_HUB || !window.hubBridge?.panelSize) return;
  requestAnimationFrame(() => {
    const d = app.querySelector('.adesk');
    const fit = preset === 'auto' && d ? { mode: 'fit', w: d.offsetWidth, h: d.offsetHeight } : null;
    // 内容外框没变时保留用户手调的窗口大小（例如换主题、刷新面板）。
    if (fit && lastPanelFit?.w === fit.w && lastPanelFit.h === fit.h) return;
    lastPanelFit = fit;
    window.hubBridge.panelSize(fit || { mode: 'board' });
  });
}
function addPanel() {
  const miss = Object.keys(SIZES).filter(k => !order.includes(k));
  return `<div class="add"><div class="addh">添加组件<span class="x" data-act="addOpen">×</span></div>${miss.length ? miss.map(k => `<div data-add="${k}">${NAMES[k]}<span class="mm">${SIZES[k].join('×')}</span></div>`).join('') : '<div class="mm">所有组件都在板上了</div>'}</div>`;
}
function drawCanvases() {
  app.querySelectorAll('canvas[data-emb]').forEach(cv => {
    const today = (records || []).filter(r => r.endedAt >= dayStart(Date.now()));
    emblem(cv, 150, petals(today));
  });
  const wd = (new Date().getDay() + 6) % 7, mon = dayStart(Date.now()) - wd * 86400000;
  app.querySelectorAll('canvas[data-day]').forEach(cv => {
    const t0 = mon + Number(cv.dataset.day) * 86400000;
    emblem(cv, 64, petals((records || []).filter(r => r.endedAt >= t0 && r.endedAt < t0 + 86400000)));
  });
}
function tick() {
  if (focusArc && state) updateArc(state.focus);
  const f = state?.focus;
  if (!f) return;
  const left = f.endsAt - Date.now(), done = Math.max(0, Math.min(1, 1 - left / (f.timeboxMin * 60000)));
  const set = (k, fn) => app.querySelectorAll(`[data-tick="${k}"]`).forEach(fn);
  set('main', el => { el.textContent = fmt(left); el.classList.toggle('over', left < 0); });
  set('bar', el => { el.style.width = done * 100 + '%'; });
  set('knob', el => { el.style.left = done * 100 + '%'; });
  const cur = (state.detours || []).at(-1);
  if (cur) set('dbar', el => { el.style.width = Math.max(0, Math.min(1, 1 - (cur.endsAt - Date.now()) / ((cur.timeboxMin || 10) * 60000))) * 100 + '%'; });
  (state.detours || []).forEach((d, i) => set('d' + i, el => { const l = d.endsAt - Date.now(); el.textContent = fmt(l); el.classList.toggle('over', l < 0); }));
}

/* ---------- 交互 ---------- */
const err = msg => { const e = $('[data-part="err"]'); if (e) e.textContent = msg || ''; };
async function act(msg, close) {
  const r = await send(msg);
  if (r?.error) { err(r.error); return r; }
  if (close && !IS_HUB) { await load(); if (!powering) window.close(); } else load(); // 扩展弹窗：如果刚开始了一件事，load() 会先播关机再关
  return r;
}
/* ---------- 中控窗口的开机 / 关机（像老式显像管：压成一条细线 → 收成一点 → 熄灭；开机反过来） ----------
   开始一件事、点 × 时关机后藏到托盘（灵动岛由中控照常弹出，0 观察档没有灵动岛）；窗口每次出现时开机 */
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const POWER_MS = 460;
let powering = false;
async function powerOff() {
  if (powering) return;
  const plan = globalThis.FocusOpening?.afterStart(state?.focus?.level, reduceMotion()) || { animate: !reduceMotion() };
  if (!plan.animate) return IS_HUB ? window.hubBridge.hidePanel() : window.close();
  powering = true;
  document.body.classList.remove('pon');
  document.body.classList.add('poff');
  await new Promise(r => setTimeout(r, POWER_MS));
  if (!IS_HUB) return window.close(); // 浏览器扩展的弹窗：播完就关
  window.hubBridge.hidePanel();
  setTimeout(() => { document.body.classList.remove('poff'); powering = false; }, 120); // 窗口已经藏起来了，再还原
}
function powerOn() {
  if (!IS_HUB || reduceMotion()) return;
  document.body.classList.remove('poff', 'pon');
  void document.body.offsetWidth; // 重新触发动画
  document.body.classList.add('pon');
  setTimeout(() => document.body.classList.remove('pon'), 520);
}
async function doStart() {
  const cv = customValue();
  if (Number.isNaN(cv)) { err('时间盒请输入 1–240 之间的整数分钟'); return; }
  if (cv) form.timeboxMin = cv;
  if (!String(form.title).trim()) { err('先写下这一件事'); $('[data-in="title"]')?.focus(); return; }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = await send({ type: 'startFocus', form: { ...form, tabId: tab?.id } });
  if (r.error) { err(r.error); return; }
  form = blankForm(form.level);
  load(); // 读到新状态后由 load() 统一关机收起
}
let dragId = null;
function bind() {
  app.onclick = async e => {
    const w = e.target.closest('[data-win]');
    if (w) { if (w.dataset.win === 'close') powerOff(); else window.hubBridge.winCtl(w.dataset.win); return; }
    // 只认面板里的按钮：<html> 上也有 data-season（当前配色），不限定的话点哪儿都会被当成“换配色”，整页重画，输入框丢焦点
    let t = e.target.closest('[data-act],[data-view],.sw[data-season],[data-add],[data-remove],[data-min],[data-level],[data-app],[data-next],[data-list],[data-forget],[data-range],[data-share],[data-go],[data-toggle],[data-hide]');
    if (t && !app.contains(t)) t = null;
    if (menuOpen && (!t || !t.closest('.menu')) && t?.dataset.act !== 'menu') { menuOpen = false; if (!t) return render(); }
    if (!t) { if (addOpen && !e.target.closest('.add')) { addOpen = false; render(); } return; }
    const d = t.dataset;
    if (d.view) return setPreset(d.view === 'review' ? 'review' : lastFocus);
    if (d.hide) { const L = autoLayout(); if (!L.hidden.includes(d.hide)) L.hidden.push(d.hide); saveAuto(); return render(); }
    if (d.toggle) { const L = autoLayout(); L.hidden = L.hidden.includes(d.toggle) ? L.hidden.filter(x => x !== d.toggle) : [...L.hidden, d.toggle]; menuOpen = false; saveAuto(); return render(); }
    if (d.go) return setPreset(d.go);
    if (d.season) { const r = await send({ type: 'setSeason', season: d.season }); if (!r?.error) { state.season = d.season; document.documentElement.dataset.season = d.season; menuOpen = false; refreshAll(); } return; }
    if (d.add) { order.push(d.add); addOpen = false; saveLayout(); render(); app.querySelector(`.w[data-id="${d.add}"]`)?.insertAdjacentHTML('beforeend', '<i class="rf"></i>'); return; }
    if (d.remove) { order = order.filter(x => x !== d.remove); delete prevHtml[d.remove]; saveLayout(); render(); return; }
    if (d.min) { form.timeboxMin = Number(d.min); form.customMin = ''; return render(); }
    if (d.level != null && d.level !== '') { form.level = Number(d.level); return render(); }
    if (d.app) { form.apps = form.apps.includes(d.app) ? form.apps.filter(x => x !== d.app) : [...form.apps, d.app]; return render(); }
    if (d.next) { const n = (state.nextUp || []).find(x => x.id === d.next); if (n) { form.title = n.title; form.nextUpId = n.id; } return render(); }
    if (d.list) { await send({ type: 'listAction', list: d.list, id: d.id, ...(d.do ? { action: d.do } : {}) }); return load(); }
    if (d.forget) { await send({ type: 'forget', ...JSON.parse(d.forget) }); return load(); }
    if (d.range) { statsRange = d.range; return render(); }
    if (d.share) return shareImg(d.share);
    switch (d.act) {
      case 'addOpen': addOpen = !addOpen; menuOpen = false; return render();
      case 'menu': menuOpen = !menuOpen; return render();
      case 'allWidgets': opening = false; return render();
      case 'expand': { const L = autoLayout(); L.expand = !L.expand; menuOpen = false; saveAuto(); return render(); }
      case 'edit': editing = !editing; menuOpen = false; addOpen = false; return render();
      case 'more': moreOpen = !moreOpen; return render();
      case 'start': return doStart();
      case 'restore': { const r = await send({ type: 'restore' }); if (r?.error) err(r.error); else if (!IS_HUB) { await load(); if (!powering) window.close(); } else load(); return; }
      case 'discard': await send({ type: 'discardSuspended' }); return load();
      case 'toNew': if (preset === 'review') setPreset(lastFocus); return $('[data-in="title"]')?.focus();
      case 'interrupt': return act({ type: 'openDetourForm' }, true);
      case 'endDetour': return act({ type: 'endDetour', outcome: 'done' }, true);
      case 'done': return act({ type: 'focusAction', action: 'done' }, true);
      case 'pause': return act({ type: 'pause' });
      case 'abandon': return act({ type: 'focusAction', action: 'abandon' });
    }
  };
  app.oninput = e => {
    const k = e.target.dataset.in;
    if (k === 'title') { form.title = e.target.value; form.nextUpId = null; }
    else if (k === 'sites') form.sites = e.target.value;
    else if (k === 'custom') {
      e.target.value = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
      form.customMin = e.target.value;
      const cv = customValue();
      e.target.classList.toggle('bad', Number.isNaN(cv)); e.target.classList.toggle('on', cv !== null && !Number.isNaN(cv));
      app.querySelectorAll('[data-min]').forEach(x => x.classList.toggle('on', cv === null && form.timeboxMin === Number(x.dataset.min))); // 用了自定义：预设格先不选
      err(Number.isNaN(cv) ? '请输入 1–240 之间的整数分钟' : '');
    }
  };
  app.onkeydown = e => { if (e.key === 'Enter' && e.target.dataset?.in) doStart(); };
  document.onkeydown = e => { if (e.key === 'Escape' && (menuOpen || addOpen)) { menuOpen = addOpen = false; render(); } }; // Esc 收起 ⋯ 菜单
  bindAutoDrag();
  if (!IS_HUB || !editing) return;
  app.querySelectorAll('.w').forEach(el => {
    const hd = el.querySelector('.wh');
    hd.ondragstart = e => { dragId = el.dataset.id; el.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); };
    hd.ondragend = () => { el.classList.remove('drag'); app.querySelectorAll('.over').forEach(x => x.classList.remove('over')); };
    el.ondragover = e => { if (dragId) { e.preventDefault(); el.classList.add('over'); } };
    el.ondragleave = () => el.classList.remove('over');
    el.ondrop = e => {
      e.preventDefault();
      const to = el.dataset.id;
      if (!dragId || dragId === to) return;
      order.splice(order.indexOf(dragId), 1);
      order.splice(order.indexOf(to), 0, dragId);
      const moved = dragId; dragId = null;
      saveLayout(); render();
    };
  });
}

/* ---------- 分享图（今日 / 回顾范围） ---------- */
function statsShareSpec(a) {
  const d = new Date(a.now), St = S();
  return {
    eyebrow: `我的专注 · ${a.rangeName}`,
    date: `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`,
    title: a.count ? `${a.rangeName}专注做完了 ${a.count} 件事` : `${a.rangeName}还没有完成的事`,
    sub: `${a.streak ? `已连续专注 ${a.streak} 天 · ` : ''}累计 ${St.fmtMin(a.totalMin).text}，${a.totalCount} 件事`,
    hero: { parts: St.fmtMin(a.focusMin).parts, label: `${a.rangeName}专注时长` },
    kpis: [
      { v: String(a.count), k: '完成的事' },
      { v: a.count ? a.avgMin + ' 分' : '—', k: '平均每件' },
      { v: a.count ? a.onTimeRate + '%' : '—', k: '按时完成' },
      { v: String(a.caught), k: '拦下的分心', tone: 'good' }
    ],
    bars: a.bars, barsTitle: a.range === 'all' ? '近 12 周（分钟）' : '每天专注（分钟）',
    list: a.range === 'today' ? a.items.slice(0, 8).map(x => ({ title: x.title, right: `${x.usedMin} 分钟`, muted: x.outcome === 'abandon' }))
      : a.top.map(x => ({ title: x.title, right: `${St.fmtMin(x.min).text}${x.count > 1 ? ' · ' + x.count + ' 次' : ''}` })),
    listTitle: a.range === 'today' ? '今天做了' : '花时间最多的事',
    more: a.range === 'today' && a.items.length > 8 ? `还有 ${a.items.length - 8} 件` : '',
    footer: '岔路成纹，归途成章'
  };
}
async function shareImg(action) {
  const a = agg(statsRange);
  const msg = $('[data-part="sharemsg"]');
  if (!a) { if (msg) msg.textContent = '还没有记录'; return; }
  const canvas = globalThis.FocusShare.render({ season: state?.season, ...statsShareSpec(a) });
  const r = await globalThis.FocusShare.share(canvas, action, '一事一毕-' + a.rangeName.replace(/\s/g, ''));
  if (msg) msg.textContent = globalThis.FocusShare.shareText(r);
}

/* ---------- 中控没在运行（只在浏览器扩展里） ---------- */
function renderHubDown() {
  const box = document.createElement('div');
  box.className = 'board one';
  box.innerHTML = `<section class="w"><div class="wh"><span>中控 · 未运行</span></div><div class="wb">
    <p class="mm" style="line-height:1.8;margin:0 0 10px">计时和规则都在电脑上的“中控”里，扩展只负责浏览器里的提醒。中控没在运行，先把它启动起来。</p>
    <div class="act"><button class="a p" data-hub="launch">启动中控</button></div><div class="err" data-part="err">${esc(hubInfo.launchError || '')}</div>
    <p class="mm" style="line-height:1.8">第一次使用：在电脑上双击一次 Focus 文件夹里的“启动中控.bat”。中控会自动完成登记，以后扩展就能自己启动它。</p></div></section>`;
  app.append(box);
  const btn = box.querySelector('[data-hub]');
  btn.onclick = async () => {
    btn.disabled = true; btn.textContent = '正在启动中控…'; err('');
    const r = await send({ type: 'launchHub' });
    if (r?.ok) { load(); return; }
    err(r?.error || '中控没有启动'); btn.disabled = false; btn.textContent = '再试一次';
  };
}

load();
// 中控窗口真的出现 / 藏起（主进程的 show / hide 事件）：藏起就结束今日开场；当天第一次出现就进入开场
if (IS_HUB && window.hubBridge.onShown) {
  window.hubBridge.onShown(() => { powerOn(); if (!state) { shownPending = true; return; } if (checkOpening()) render(); });
  window.hubBridge.onHidden(() => { if (opening) { opening = false; render(); } });
}
