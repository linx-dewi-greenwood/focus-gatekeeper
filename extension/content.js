// 一事一毕 · 页面内的角标与卡片（Shadow DOM，不受网页样式影响）
(() => {
  if (window.__focusShieldInjected) return;
  window.__focusShieldInjected = true;

  const QUAD = {
    IU: { name: '重要且紧急', tip: '立即开始。主线时间到时，它会置换为新主线。' },
    UNI: { name: '紧急不重要', tip: '立即开始，做完回到主线。主线不变。' },
    INU: { name: '重要不紧急', tip: '默认搁置，以主线为准；主线收尾时会提醒你。' },
    NUNI: { name: '不紧急不重要', tip: '存入稍后清单，以主线为准。' }
  };
  const REASONS = ['网络', '报错', '找资料', '消息', '其他'];
  const REASON_TITLE = { 网络: '修网络', 报错: '修报错', 找资料: '找资料', 消息: '回消息', 其他: '' };
  const SWAP_WINDOW_MS = 2 * 60 * 60 * 1000;
  const STRICT_PHRASE = '我确定现在要看';

  const CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: var(--font-sans); }
  .time, .stat .v, .hero b { font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
  .badge { position: fixed; right: 16px; bottom: 16px; display: flex; align-items: center; gap: 8px; max-width: min(560px, calc(100vw - 32px));
    background: var(--isle); color: var(--isle-text); border-radius: 999px; padding: 7px 8px 7px 14px; font-size: 13px; line-height: 1.2;
    box-shadow: 0 6px 24px rgba(0,0,0,.22); pointer-events: auto; }
  .badge.detour { background: var(--isle); }
  .badge .tag { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--isle-tag); color: var(--isle-tag-text); font-weight: 700; white-space: nowrap; }
  .badge.detour .tag { background: var(--isle-tag-det); color: var(--isle-tag-det-text); }
  .badge .ttl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 240px; }
  .badge .sub { color: var(--isle-dim); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px; }
  .badge .time { font-variant-numeric: tabular-nums; font-weight: 600; }
  .badge .time.over { color: var(--isle-tag); }
  .badge button { all: unset; cursor: pointer; font-size: 12px; padding: 4px 9px; border-radius: 999px; background: rgba(255,255,255,.1); color: var(--isle-text); white-space: nowrap; }
  .badge button:hover { background: rgba(255,255,255,.2); }
  .badge.mini { padding: 6px 10px; cursor: pointer; }
  .overlay { position: fixed; inset: 0; background: var(--shade); display: flex; align-items: center; justify-content: center; pointer-events: auto; padding: 16px; }
  .card { background: var(--paper); color: var(--ink); border: var(--line) solid var(--ink); border-radius: var(--radius); width: min(460px, 100%); padding: 20px 22px; box-shadow: 6px 6px 0 var(--ink); font-size: 14px; line-height: 1.55; pointer-events: auto; max-height: calc(100vh - 32px); overflow: auto; }
  .card.corner { position: fixed; right: 16px; bottom: 64px; width: min(360px, calc(100vw - 32px)); padding: 16px 18px; }
  .eyebrow { font: 500 var(--fs-1) var(--font-sans); color: var(--ink-soft); letter-spacing: .06em; margin-bottom: 4px; }
  h2 { font-size: 18px; margin: 0 0 6px; font-weight: 650; }
  .card.corner h2 { font-size: 15px; }
  h2 em { font-style: normal; color: var(--ink); background: var(--acc); color: var(--on-acc); padding: 0 5px; }
  p { margin: 6px 0; }
  .muted { color: var(--ink-soft); font-size: 13px; word-break: break-all; }
  .note { background: var(--surface); border: var(--line) dashed var(--hair); border-radius: var(--radius); padding: 8px 10px; margin: 10px 0; font-size: 13px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .btn { all: unset; cursor: pointer; padding: 8px 13px; border-radius: var(--radius); border: var(--line) solid var(--ink); background: var(--surface); color: var(--ink); font-size: 13px; }
  .btn:hover { box-shadow: inset 0 0 0 var(--line) var(--ink); }
  .btn.primary { background: var(--acc); border-color: var(--acc); color: var(--on-acc); font-weight: 700; }
  .btn.primary:hover { box-shadow: inset 0 0 0 2px var(--ink); }
  .btn.warn { background: var(--ink); border-color: var(--ink); color: var(--paper); }
  .btn[disabled] { opacity: .45; pointer-events: none; }
  .btn:focus-visible, .chip:focus-visible { outline: var(--line-strong) solid var(--ink); outline-offset: 2px; }
  .hint-enter { margin-top: 6px; font-size: 12px; }
  .dwell { list-style: none; margin: 12px 0 4px; padding: 0; display: grid; gap: 6px; }
  .dwell li { display: grid; grid-template-columns: minmax(0, 9em) 1fr auto; align-items: center; gap: 10px; font-size: 13px; }
  .dwell .n { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: .7; }
  .dwell .b { height: 8px; }
  .dwell .b i { display: block; height: 100%; background: currentColor; opacity: .28; }
  .dwell li.main .n { opacity: 1; }
  .dwell li.main .b i { opacity: .9; }
  .dwell .t { font-variant-numeric: tabular-nums; opacity: .8; white-space: nowrap; }
  .link { all: unset; cursor: pointer; color: var(--ink-soft); font-size: 12px; text-decoration: underline; margin-top: 10px; display: inline-block; }
  label.f { display: block; font-size: var(--fs-1); color: var(--ink-soft); letter-spacing: .06em; margin: 12px 0 5px; }
  input[type=text], input[type=number], textarea { width: 100%; border: var(--line) solid var(--ink); border-radius: var(--radius); padding: 8px 10px; font-size: 14px; background: var(--surface); color: var(--ink); }
  textarea { resize: vertical; min-height: 54px; }
  input:focus, textarea:focus { outline: var(--line-strong) solid var(--ink); outline-offset: 1px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { all: unset; cursor: pointer; padding: 5px 11px; border-radius: var(--radius); border: var(--line) solid var(--hair); font-size: 13px; background: var(--surface); color: var(--ink); }
  .chip:hover { border-color: var(--ink); }
  .chip.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
  .q { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; font-size: 14px; }
  .quad { margin-top: 12px; border-radius: var(--radius); padding: 10px 12px; border: var(--line) solid var(--ink); background: var(--surface); font-size: 13px; }
  .quad b { display: inline-block; margin-right: 6px; padding: 0 6px; border: var(--line) solid var(--ink-soft); border-radius: var(--radius); color: var(--ink-soft); font-size: 12px; font-weight: 600; }
  .q-IU b { color: var(--acc-text); border-color: var(--acc-text); } .q-INU b { color: var(--acc2-text); border-color: var(--acc2-text); }
  .err { color: var(--acc-text); font-size: 13px; margin-top: 8px; }
  .row { display: flex; gap: 10px; align-items: center; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0; }
  .stat { border: var(--line) solid var(--hair); border-radius: var(--radius); padding: 8px; text-align: center; }
  .stat .v { font-size: 18px; font-weight: 650; font-variant-numeric: tabular-nums; }
  .stat .k { font-size: 11px; color: var(--ink-soft); }
  .list { margin: 6px 0 0; padding: 0; list-style: none; }
  .list li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-top: var(--line) dashed var(--hair); font-size: 13px; }
  .list li .full { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; color: var(--ink-soft); }
  .seg { display: flex; gap: 4px; margin-left: auto; }
  .err:empty { display: none; }
  details > summary { list-style: none; } details > summary::-webkit-details-marker { display: none; }
  details > summary::before { content: '▸ '; } details[open] > summary::before { content: '▾ '; }
  .seg .chip { padding: 3px 10px; font-size: 12px; }
  .stat .v.good { color: var(--acc2-text); } .stat .v.bad { color: var(--acc-text); }
  .bar { height: 3px; background: var(--ink); border-radius: 0; margin-top: 12px; transform-origin: left; }
  /* 在中控的置顶窗口里运行时：窗口大小贴合卡片/角标 */
  /* 中控卡片窗口：窗口和卡片一样大（不再盖满屏幕），卡片贴着窗口左上角 8px */
  :host([data-mode=card]) .card.inwin { position: fixed; left: 8px; top: 8px; box-shadow: none; }
  :host([data-mode=card]) .card.inwin.modal { width: 460px; border: 2px solid var(--ink); }
  :host([data-mode=card]) .card.inwin.side { width: 360px; padding: 16px 18px; }
  :host([data-mode=card]) .card.inwin { scrollbar-width: none; } /* 窗口跟着卡片大小走，不显示滚动条 */
  .split { margin-top: 12px; padding-top: 12px; border-top: var(--line) solid var(--hair); }
  .split .row { margin-top: 10px; flex-wrap: wrap; }
  .split .row .grow { flex: 1; }
  .btn.on { background: var(--ink); color: var(--paper); }
  .ext { margin-top: 12px; padding-top: 12px; border-top: var(--line) solid var(--hair); }
  .ext .row { flex-wrap: wrap; }
  .ext .row .grow { flex: 1; }
  .xseg { display: inline-flex; }
  .xseg .btn:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
  .xseg .btn.caret { margin-left: -1px; padding: 8px 9px; border-top-left-radius: 0; border-bottom-left-radius: 0; color: var(--ink-soft); }
  .xseg .btn:hover, .xseg .btn.on { position: relative; }
  .xseg .btn.caret.on { color: var(--paper); }
  /* 展开的输入区：用 clip-path 从上往下揭开，不用 scale */
  .split.open, .ext.open { animation: unveil .22s cubic-bezier(.2, .8, .2, 1); }
  @keyframes unveil { from { clip-path: inset(0 0 100% 0); } to { clip-path: inset(0); } }
  /* 中控角标窗口：贴在屏幕正上方，平时藏在屏幕上沿之外；被唤出时用弹簧曲线滑下来，收起时快速收回（参考 macOS 的动效） */
  :host([data-mode=badge]) .badge { left: 16px; top: 6px; right: auto; bottom: auto; max-width: none;
    transform: translateY(calc(-100% - 12px)); opacity: 0;
    transition: transform .26s cubic-bezier(.4, 0, 1, 1), opacity .2s ease-in .06s; }
  :host([data-mode=badge]) .badge.shown { transform: none; opacity: 1;
    transition: transform .62s linear(0, 0.024, 0.0856, 0.1714, 0.2705, 0.3747, 0.4777, 0.5753, 0.6645, 0.7436, 0.812, 0.8695, 0.9166, 0.9541, 0.9831, 1.0046, 1.0198, 1.0298, 1.0356, 1.0381, 1.0382, 1.0365, 1.0336, 1.0301, 1.0261, 1.0221, 1.0182, 1.0146, 1.0114, 1.0085, 1.0061, 1.0041, 1.0025, 1.0012, 1.0002, 0.9995, 0.999, 0.9987, 0.9986, 0.9985, 1),
      opacity .18s ease-out; }
  .badge .hint { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(255,255,255,.14); color: var(--isle-acc2); white-space: nowrap; }
  .badge .hint:empty { display: none; }
  .badge.peek { color: var(--isle-text); padding: 8px 16px; font-size: 14px; gap: 6px; }
  .badge.peek .time { color: var(--isle-text); font-size: 15px; }
  /* 开始一件事时：灵动岛从上沿冒出一粒，横向舒展成整条，停一下，再收成一粒缩回屏幕顶端。
     形状变化用 clip-path 的圆角裁切（round 999px 永远是半圆头），不缩放元素，所以两端不会变方、文字也不会糊 */
  :host([data-mode=badge]) .badge.shown.intro { animation: island-in .95s both; }
  :host([data-mode=badge]) .badge.intro > * { animation: island-fade-in .3s ease-out .42s both; }
  :host([data-mode=badge]) .badge.tuck { animation: island-tuck .8s both; }
  :host([data-mode=badge]) .badge.tuck > * { animation: island-fade-out .18s ease-in both; }
  @keyframes island-in {
    0%   { transform: translateY(calc(-100% - 12px)); clip-path: inset(8% calc(50% - 60px) round 999px); opacity: 1; animation-timing-function: cubic-bezier(.3, 1.3, .5, 1); }
    35%  { transform: translateY(0); clip-path: inset(0 calc(50% - 64px) round 999px); animation-timing-function: cubic-bezier(.22, 1, .36, 1); }
    100% { transform: translateY(0); clip-path: inset(0 0 round 999px); opacity: 1; }
  }
  @keyframes island-tuck {
    0%   { transform: translateY(0); clip-path: inset(0 0 round 999px); opacity: 1; animation-timing-function: cubic-bezier(.5, 0, .2, 1); }
    50%  { transform: translateY(0); clip-path: inset(8% calc(50% - 60px) round 999px); opacity: 1; animation-timing-function: cubic-bezier(.6, 0, .8, .4); }
    100% { transform: translateY(calc(-100% - 12px)); clip-path: inset(8% calc(50% - 60px) round 999px); opacity: 1; }
  }
  @keyframes island-fade-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes island-fade-out { from { opacity: 1; } to { opacity: 0; } }
  /* 阶段总结卡：和灵动岛一样的深色 */
  .card.island { background: var(--isle); color: var(--isle-text); border-color: var(--isle); box-shadow: 6px 6px 0 var(--acc); }
  :host([data-mode=card]) .card.inwin.modal.island { border-color: var(--isle); }
  .island .eyebrow { display: inline-block; background: var(--isle-tag); color: var(--isle-tag-text); border-radius: var(--radius); padding: 2px 8px; letter-spacing: .04em; font-weight: 700; }
  .island h2 { font-size: var(--fs-3); margin-top: 10px; } .island h2 em { background: none; color: var(--isle-acc2); padding: 0; }
  .island .muted { color: var(--isle-dim); }
  .island .hero { display: flex; align-items: baseline; gap: 4px; margin: 12px 0 2px; font-variant-numeric: tabular-nums; }
  .island .hero b { font-size: 44px; font-weight: 600; line-height: 1; } .island .hero span { color: var(--isle-dim); font-size: 14px; margin-right: 10px; }
  .island .stat { background: none; border-color: var(--isle-line); } .island .stat .k { color: var(--isle-dim); }
  .island .stat .v.good { color: var(--isle-acc2); } .island .stat .v.bad { color: var(--isle-tag); }
  .island .list li { border-top-color: var(--isle-line); } .island .list li .dim { color: var(--isle-dim); }
  .island .note { background: none; border-color: var(--isle-line); }
  .island .btn { background: none; border-color: var(--isle-dim); color: var(--isle-text); }
  .island .btn:hover { border-color: var(--isle-text); box-shadow: inset 0 0 0 var(--line) var(--isle-text); }
  .island .btn.primary { background: var(--isle-tag); border-color: var(--isle-tag); color: var(--isle-tag-text); } .island .btn.primary:hover { box-shadow: inset 0 0 0 2px var(--isle-text); }
  .island .shot { display: flex; gap: 12px; align-items: center; margin-top: 12px; }
  .island .shot img { height: 120px; border: var(--line) solid var(--isle-dim); }
  .island .ok { color: var(--isle-acc2); font-size: 13px; }
  /* 回程卡：放在屏幕正中间（不抢焦点）。入场用 clip-path 揭开，标题逐字旋转弹入（参考 React Bits 的 Rotating Text），不缩放 */
  /* 正中：四边贴住视口再 margin:auto，不用 transform——入场 / 关机动画都要改 transform，用它居中会被动画冲掉（卡片跑到右下） */
  .card.center { position: fixed; inset: 0; margin: auto; height: fit-content; width: min(400px, calc(100vw - 32px)); }
  :host([data-mode=card]) .card.inwin.center { inset: 8px auto auto 8px; margin: 0; height: auto; width: 400px; padding: 20px 22px; }
  /* 居中卡片统一风格：标题、说明、按钮居中；展开的输入区（自定义延长、拆分）仍左对齐 */
  .card.c-mid > .eyebrow, .card.c-mid > h2, .card.c-mid > p, .card.c-mid > .note { text-align: center; }
  .card.c-mid > .actions { justify-content: center; }
  .card.c-mid > h2 { font-size: 20px; line-height: 1.4; margin: 6px 0 4px; }
  .card.c-mid > h2 em { display: inline-block; background: var(--acc); color: var(--on-acc); padding: 0 7px; margin: 0 2px;
    clip-path: polygon(0 3px, 3px 3px, 3px 0, calc(100% - 3px) 0, calc(100% - 3px) 3px, 100% 3px, 100% calc(100% - 3px), calc(100% - 3px) calc(100% - 3px), calc(100% - 3px) 100%, 3px 100%, 3px calc(100% - 3px), 0 calc(100% - 3px)); }
  .card.c-mid > p.lead { font-size: 15px; color: var(--ink); line-height: 1.6; }
  .rt { display: grid; }
  .rt > .rt-line { grid-area: 1 / 1; }
  .rt > .rt-line.ghost { visibility: hidden; }
  .rt-w { display: inline-block; overflow: hidden; vertical-align: bottom; padding-bottom: .08em; }
  .rt-ch { display: inline-block; white-space: pre; }
  .badge button.done { background: var(--isle-tag); color: var(--isle-tag-text); font-weight: 700; }
  .badge button.done:hover { background: var(--isle-tag); box-shadow: inset 0 0 0 1.5px var(--isle-text); }
  .badge button.done.confirm { background: var(--isle-text); color: var(--isle); }
  /* 简化：卡片只一层细框，无标题条、无硬阴影；背后只是一层淡淡的纸色遮罩 */
  .card { box-shadow: 0 2px 10px rgba(0,0,0,.12); border-radius: 0; }
  .card.island { box-shadow: 0 2px 10px rgba(0,0,0,.25); }
  .overlay { background: color-mix(in srgb, var(--paper) 55%, transparent); }
  /* 像素墨渍：只盖卡片标题里的事情名，不加控制点和外框 */
  .card > h2 em.inked { position: relative; background: none !important; clip-path: none !important; color: var(--on-acc); margin: 0 5px; }
  .island > h2 em.inked { color: var(--isle-tag-text); } .island > h2 em.inked .blob rect { fill: var(--isle-tag) !important; }
  .card > h2 em.inked .blob { position: absolute; z-index: -1; shape-rendering: crispEdges; pointer-events: none; }
  .card > h2 em.inked .blob rect { fill: var(--acc); }
  .card > h2 em.inked { isolation: isolate; }
  /* 卡片出现：柔和淡入（不反色、不闪），和中控里的局部刷新同一种节奏 */
  .card.refresh { animation: ink-refresh var(--refresh-ms) cubic-bezier(.2, .7, .3, 1) both; }
  @keyframes ink-refresh { 0% { opacity: 0; transform: translateY(4px); } 100% { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .card.refresh, .split.open, .ext.open { animation: none !important; } }
  `;

  const hostEl = document.createElement('div');
  hostEl.id = 'focus-shield-root';
  hostEl.setAttribute('style', 'all:initial;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;');
  // 'page'：普通网页；'card' / 'badge'：中控的置顶卡片窗口 / 角标窗口
  const MODE = window.__focusShieldMode || 'page';
  hostEl.setAttribute('data-mode', MODE);
  // 单实例：扩展重新加载后，已打开的网页里还留着旧版脚本（“孤儿”，再也收不到中控的消息），它画的卡片会和新卡片叠在一起。
  // 新脚本一来就拆掉旧的根节点，并在页面上登记自己的编号；旧脚本发现编号不是自己、或扩展已经失效，就自己退场
  const INSTANCE = Math.random().toString(36).slice(2);
  if (MODE === 'page') {
    document.querySelectorAll('#focus-shield-root').forEach(el => el.remove());
    document.documentElement?.setAttribute('data-focus-shield', INSTANCE);
  }
  let retired = false;
  const extAlive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  function retireIfStale() {
    if (retired || MODE !== 'page') return retired;
    if (extAlive() && document.documentElement?.getAttribute('data-focus-shield') === INSTANCE) return false;
    retired = true;
    try { clearCard(true); } catch {}
    hostEl.remove();
    return true;
  }
  const layout = info => { try { window.__focusShieldLayout?.(info); } catch {} };
  const root = hostEl.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  // 季节色变量（由 docs/主题/主题色.csv 生成的 theme.js）放在 Shadow DOM 的 :host 上，不会漏到网页里
  style.textContent = (globalThis.FocusTheme?.hostCss || '') + CSS;
  // 配色以中控当前的为准；中控暂时断开（state 为空）时用最后一次收到的配色，而不是退回默认色
  let lastSeason = null;
  const applySeason = () => hostEl.setAttribute('data-season', state?.season || lastSeason || 'b1');
  const $badge = document.createElement('div');
  const $layer = document.createElement('div');
  root.append(style, $badge, $layer);
  (document.documentElement || document.body).appendChild(hostEl);

  let state = null;
  let ui = { collapsed: false };

  function send(msg) {
    try { return chrome.runtime.sendMessage(msg).catch(e => ({ error: String(e) })); }
    catch (e) { return Promise.resolve({ error: '扩展已更新，请刷新本页' }); }
  }
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  // append / replaceChildren 遇到 null 会显示成文字 "null"，统一过滤掉
  const keep = kids => kids.flat().filter(k => k != null && k !== false);
  const add = (el, ...kids) => el.append(...keep(kids));
  function fmt(ms) {
    const neg = ms < 0;
    const t = Math.floor(Math.abs(ms) / 1000);
    return (neg ? '+' : '') + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }
  const clock = t => new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  const currentLine = () => state?.detours?.at(-1) || state?.focus;

  /* ---------- 角标 ---------- */
  let $time = null, $hint = null;
  let revealed = false;          // 中控说角标现在该不该露出来
  let hint = { text: '', until: 0 }; // 倒计时节点提示（还剩 80% / 50% / 20%）
  const showClass = () => (revealed ? ' shown' : '');
  function renderBadge() {
    applySeason();
    $badge.replaceChildren();
    $time = null; $hint = null;
    // 角标只画在中控的桌面角标窗口里（任何应用都看得到）。网页里不再画，免得和中控的角标叠在一起
    if (MODE !== 'badge') return;
    // 没有进行中的事、或者是 0 观察档（纯观察，什么界面都不出）：不显示灵动岛
    if (!state || !state.focus || state.focus.level === 0) { if (MODE === 'badge') layout({ type: 'badge', visible: false }); return; }
    const f = state.focus, ds = state.detours || [];
    const line = currentLine();
    const onDetour = ds.length > 0;
    if (hint.until > Date.now()) { // 倒计时节点：只单独显示剩余时间（白字），不带主线、事项和按钮
      $time = h('span', { class: 'time' });
      $badge.append(h('div', { class: 'badge peek' + (onDetour ? ' detour' : '') + showClass() }, h('span', {}, '还剩'), $time));
      tick();
      reportBadge();
      return;
    }
    if (ui.collapsed) {
      $time = h('span', { class: 'time' });
      $hint = h('span', { class: 'hint' });
      $badge.append(h('div', { class: 'badge mini' + (onDetour ? ' detour' : '') + showClass(), title: '展开', onclick: () => setUi({ collapsed: false }) }, $hint, $time));
      tick();
      reportBadge();
      return;
    }
    $time = h('span', { class: 'time' });
    $hint = h('span', { class: 'hint' });
    const kids = [
      h('span', { class: 'tag' }, onDetour ? `岔路 ${ds.length}/3` : '主线'),
      h('span', { class: 'ttl', title: line.title }, line.title),
      onDetour ? h('span', { class: 'sub', title: f.title }, '← ' + (ds.length > 1 ? ds.at(-2).title : f.title)) : null,
      $hint,
      $time,
      h('button', { onclick: () => (MODE === 'badge' ? send({ type: 'openDetourForm' }) : detourForm({ lineTitle: line.title })) }, '被打断'),
      onDetour ? h('button', { onclick: () => send({ type: 'endDetour', outcome: 'done' }) }, '岔路完成') : null,
      !onDetour && MODE === 'badge' ? doneButton() : null,
      h('button', { title: '收起', onclick: () => setUi({ collapsed: true }) }, '–')
    ];
    $badge.append(h('div', { class: 'badge' + (onDetour ? ' detour' : '') + showClass() }, kids));
    tick();
    reportBadge();
  }
  // 灵动岛上的“完成”：点一下变成“确认完成？”，3 秒内再点一下才真的结束，防止误触
  function doneButton() {
    let armed = null;
    const b = h('button', { class: 'done', title: '这件事做完了', onclick: async () => {
      if (!armed) {
        b.textContent = '确认完成？'; b.classList.add('confirm');
        armed = setTimeout(() => { armed = null; b.textContent = '完成'; b.classList.remove('confirm'); }, 3000);
        reportBadge();
        return;
      }
      clearTimeout(armed); armed = null;
      b.disabled = true;
      await send({ type: 'focusAction', action: 'done' });
    } }, '完成');
    return b;
  }
  function reportBadge() {
    if (MODE !== 'badge') return;
    setTimeout(() => { // 隐藏的窗口里 requestAnimationFrame 不触发，用 setTimeout
      const el = $badge.firstElementChild;
      if (!el) return;
      // 用 offsetWidth/Height（不受滑入滑出的 transform 影响）；左右各留 16px、下方留 16px 给阴影和弹簧的回弹
      layout({ type: 'badge', visible: true, w: el.offsetWidth + 32, h: el.offsetHeight + 22 });
    });
  }
  function tick() {
    if (retireIfStale()) return;
    if (!$time || !state?.focus) return;
    const left = currentLine().endsAt - Date.now();
    $time.textContent = fmt(left);
    $time.classList.toggle('over', left < 0);
    if (state.focus.pauseUntil > Date.now()) $time.textContent += ' · 暂停中';
    checkMarks();
    if ($hint) $hint.textContent = hint.until > Date.now() ? hint.text : '';
  }
  // 倒计时走到“还剩 80% / 50% / 20%”时，让中控把角标短暂弹出来提示一下
  const MARKS = [0.8, 0.5, 0.2];
  const PEEK_MS = 5000;
  let markKey = null, marksDone = new Set();
  function checkMarks() {
    if (MODE !== 'badge') return;
    const line = currentLine();
    if (!line || state.focus.pauseUntil > Date.now()) return;
    const total = line.endsAt - line.startedAt;
    if (!(total > 0)) return;
    const frac = (line.endsAt - Date.now()) / total;
    // 换了一件事、或者时间被延长/重排（endsAt 变了）：重新计节点；已经过去的节点不补弹
    const key = line.id + ':' + line.endsAt;
    if (key !== markKey) { markKey = key; marksDone = new Set(MARKS.filter(m => frac <= m)); return; }
    const hit = MARKS.find(m => frac <= m && !marksDone.has(m));
    if (hit == null) return;
    MARKS.filter(m => frac <= m).forEach(m => marksDone.add(m));
    hint = { text: `还剩 ${Math.round(hit * 100)}%`, until: Date.now() + PEEK_MS };
    renderBadge(); // 先换成只显示剩余时间的小胶囊，窗口按它的大小重新摆好，再弹出来
    setTimeout(() => layout({ type: 'badgePeek', ms: PEEK_MS }), 60);
    setTimeout(() => { if (hint.until <= Date.now()) renderBadge(); }, PEEK_MS + 500); // 收回去之后再换回完整的灵动岛
  }
  // 中控（主进程）决定角标露出/收起：鼠标碰到屏幕上沿、或者到了倒计时节点
  // r.intro：刚开始一件事时的出场；收起时 r.intro 为真则播放“缩成一粒收进顶端”的动画
  window.__focusShieldOnReveal = r => {
    revealed = !!r?.shown;
    const el = $badge.firstElementChild;
    if (!el) return;
    el.classList.remove('intro', 'tuck');
    if (revealed && r.intro) void el.offsetWidth; // 重新触发动画
    el.classList.toggle('shown', revealed);
    if (r?.intro) el.classList.add(revealed ? 'intro' : 'tuck');
  };
  $badge.addEventListener('animationend', e => {
    if (e.animationName === 'island-in' || e.animationName === 'island-tuck') e.target.classList.remove('intro', 'tuck');
  });
  function setUi(patch) {
    ui = Object.assign({}, ui, patch);
    chrome.storage.local.set({ fsUi: ui }).catch(() => {});
    renderBadge();
  }
  chrome.storage.local.get(['fs', 'fsUi', 'fsSeason']).then(r => {
    lastSeason = r.fsSeason || null;
    state = r.fs || null;
    ui = Object.assign(ui, r.fsUi || {});
    renderBadge();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.fs) {
      const prev = state;
      state = ch.fs.newValue || null;
      // 开始了一件事（不管从哪儿点的）：一事一毕自己的卡片都关机收起；回程卡、提示条不收（灵动岛也不收）
      if (MODE !== 'badge' && globalThis.FocusOpening?.focusStarted(prev ?? null, state)) {
        const c = $layer.querySelector('.card');
        if (c && !['return', 'toast'].includes(c.dataset.card)) powerOffCard(c);
      }
    }
    if (ch.fsSeason) lastSeason = ch.fsSeason.newValue || lastSeason;
    if (ch.fsUi) ui = Object.assign({}, ui, ch.fsUi.newValue || {});
    if (ch.fs || ch.fsUi) renderBadge();
  });
  setInterval(tick, 1000);

  /* ---------- 卡片容器 ---------- */
  let cleanup = [];
  // 注意：silent 必须严格是 true 才不通知中控。以前按钮直接写 onclick: clearCard，
  // 点击事件被当成 silent 传进来，导致中控窗口没被隐藏，留下一层看不见的窗口挡住其他程序。
  // 关机收起：和中控窗口同一种显像管动效（压成细线 → 收成一点 → 熄灭），然后移除；减少动画时直接移除
  function powerOffCard(card) {
    if (!card || !card.isConnected || card.dataset.off) return;
    card.dataset.off = '1';
    if (reduceMotion()) { clearIf(card); return; }
    const a = card.animate([
      { transform: 'scale(1, 1)', filter: 'brightness(1)', opacity: 1 },
      { transform: 'scale(1, 1)', filter: 'brightness(1.12)', opacity: 1, offset: .15 },
      { transform: 'scale(1, .006)', filter: 'brightness(1.3)', opacity: 1, offset: .55 },
      { transform: 'scale(.012, .006)', opacity: .9, offset: .82 },
      { transform: 'scale(0, 0)', opacity: 0 }
    ], { duration: 460, easing: 'cubic-bezier(.55, 0, .7, .2)', fill: 'forwards' });
    a.onfinish = () => clearIf(card);
    setTimeout(() => clearIf(card), 700); // 动画被打断时的兜底
  }
  function clearCard(silent) {
    silent = silent === true;
    cleanup.forEach(fn => fn());
    cleanup = [];
    $layer.replaceChildren();
    if (!silent && MODE === 'card') layout({ type: 'card', visible: false });
  }
  // 卡片内容变高/变矮后（比如展开小结），让中控按新大小重新摆窗口
  function relayout(card, modal) {
    if (MODE !== 'card' || !card.isConnected) return;
    card.style.maxHeight = 'none';
    const r = card.getBoundingClientRect();
    card.style.maxHeight = 'calc(100vh - 16px)';
    const w = Math.ceil(r.width) + 16, hh = Math.ceil(r.height) + 16;
    if (card.dataset.size === w + 'x' + hh) return; // 大小没变就不打扰中控，也避免来回触发
    card.dataset.size = w + 'x' + hh;
    layout({ type: 'card', visible: true, modal, center: card.dataset.place === 'center', kind: card.dataset.card, w, h: hh });
  }
  // onEscape：按 Esc（或 outside=true 时点卡片外面）做什么。每张卡片都必须能被关掉，
  // 这样中控的全屏卡片窗口出任何问题时，用户都不会被困住。
  // 像素墨渍：标题里的事情名（em）被一块像素色块盖住，四角带控制点（同中控画板）
  function inkBlob(em) {
    const w = em.offsetWidth, hh = em.offsetHeight;
    if (!w || em.querySelector('.blob')) return;
    let seed = 7; for (const c of em.textContent) seed = (seed * 31 + c.charCodeAt(0)) % 9973;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const px = 4, pad = 6, padY = 2, W = w + pad * 2, H = hh + padY * 2;
    const L = [[W / 2, H / 2, W / 2 - 5, H / 2 - 4], [W * (.2 + rnd() * .2), H * (.3 + rnd() * .3), W * .28, H * .45], [W * (.6 + rnd() * .2), H * (.4 + rnd() * .3), W * .3, H * .45]];
    let r = '';
    for (let y = 0; y < H; y += px) for (let x = 0; x < W; x += px) {
      let d = 9;
      for (const [cx, cy, rx, ry] of L) { const dx = (x + px / 2 - cx) / rx, dy = (y + px / 2 - cy) / ry; d = Math.min(d, dx * dx + dy * dy); }
      const n = rnd();
      if (d < .82 + n * .3 || (d < 1.5 && n > .95)) r += `<rect x="${x}" y="${y}" width="${px}" height="${px}"/>`;
    }
    em.classList.add('inked');
    // 墨渍按文字框的比例铺开（viewBox + 不保持比例）：卡片后来变宽、换行、字体晚到，墨渍都跟着文字走，不会错位
    em.insertAdjacentHTML('afterbegin', `<svg class="blob" aria-hidden="true" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="left:${-pad}px;top:${-padY}px;width:calc(100% + ${pad * 2}px);height:calc(100% + ${padY * 2}px)">${r}</svg>`);
  }
  function mount(card, modal, onEscape = () => clearCard(), outside = false) {
    clearCard(true);
    requestAnimationFrame(() => card.querySelectorAll(':scope > h2 em').forEach(inkBlob));
    if (card.dataset.place === 'center') card.classList.add('c-mid');
    if (MODE === 'card') {
      // 中控里：不用全屏遮罩。窗口只和卡片一样大，modal 的卡片由中控放在屏幕中间并抢焦点
      card.classList.add('inwin', modal ? 'modal' : 'side');
      if (card.dataset.place === 'center') card.classList.add('center');
      card.style.maxHeight = 'none';
      $layer.append(card);
    } else if (modal) {
      const ov = h('div', { class: 'overlay' }, card);
      if (outside) ov.addEventListener('click', e => { if (e.target === ov) onEscape(); });
      $layer.append(ov);
    } else { card.classList.add(card.dataset.place === 'center' ? 'center' : 'corner'); $layer.append(card); }
    if (modal || MODE === 'card') { // 网页里的角落小卡片不抢 Esc，免得影响网页本身
      const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onEscape(); } };
      window.addEventListener('keydown', onKey, true);
      cleanup.push(() => window.removeEventListener('keydown', onKey, true));
    }
    if (MODE === 'card') {
      // 量出卡片的自然大小再让中控显示窗口；中控会把高度限制在屏幕内，之后卡片在窗口里滚动
      setTimeout(() => {
        if (!card.isConnected) return;
        relayout(card, modal);
        // 卡片内容变了（展开拆分输入框、出现错误提示、展开小结……）：窗口跟着变大变小，不出现滚动条
        let pending = false;
        const ro = new ResizeObserver(() => {
          if (pending) return;
          pending = true;
          setTimeout(() => { pending = false; relayout(card, modal); }, 30);
        });
        ro.observe(card);
        cleanup.push(() => ro.disconnect());
      });
    }
    // 居中卡片统一入场：clip-path 揭开 + 标题逐字旋转弹入，其余内容随后浮现（回程卡有自己的两行版本）
    return card.dataset.place === 'center' && card.dataset.intro !== 'own' ? centerIntro(card) : 0;
  }
  const introStart = () => (MODE === 'card' ? 140 : 0); // 中控里窗口量好大小才显示，动画稍等一下
  function cardReveal(card, start) {
    if (reduceMotion()) return;
    // 柔和淡入（替换原来的反色一闪）
    card.style.animationDelay = start + 'ms';
    card.classList.add('refresh');
  }
  function riseIn(els, at) {
    if (reduceMotion()) return;
    els.forEach((el, i) => el.animate(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 360, delay: at + i * 80, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }));
  }
  // 把元素里的文字拆成一个个字（英文单词、数字整体算一个），保留 em / b 等标签
  function splitChars(el) {
    const out = [];
    const walk = node => {
      for (const n of Array.from(node.childNodes)) {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const piece of n.textContent.match(/[A-Za-z0-9:.%+\-]+|[\s\S]/gu) || []) {
            const ch = h('span', { class: 'rt-ch' }, piece);
            frag.append(h('span', { class: 'rt-w' }, ch));
            out.push(ch);
          }
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      }
    };
    walk(el);
    return out;
  }
  function centerIntro(card) {
    const start = introStart();
    cardReveal(card, start);
    const head = card.querySelector(':scope > h2') || card.querySelector(':scope > p');
    if (!head) return start;
    const chars = splitChars(head);
    const stagger = Math.min(28, 520 / Math.max(1, chars.length)); // 长句子也在半秒左右弹完
    const d0 = start + 160;
    if (!reduceMotion()) chars.forEach((c, i) => c.animate(
      [{ transform: 'translateY(105%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
      { duration: 560, delay: d0 + i * stagger, easing: SPRING, fill: 'backwards' }));
    const after = d0 + chars.length * stagger + 200;
    const rest = Array.from(card.children).filter(el => el !== head && !el.classList.contains('eyebrow') && !el.classList.contains('bar'));
    riseIn(rest, after);
    return reduceMotion() ? 0 : after;
  }
  // 按钮发出请求后关掉这张卡片——但如果中控已经在这个窗口换上了新卡片（回程卡、小结等），就不要误关新卡片
  const clearIf = card => { if (card.isConnected) clearCard(); };
  const later = (fn, ms) => { const t = setTimeout(fn, ms); cleanup.push(() => clearTimeout(t)); };
  const every = (fn, ms) => { const t = setInterval(fn, ms); cleanup.push(() => clearInterval(t)); };

  /* ---------- 切换提问 ---------- */
  function switchCard(c) {
    const lvl = c.level;
    const decide = choice => { clearCard(); send({ type: 'decision', choice }); };
    const card = h('div', { class: 'card', 'data-card': 'switch', 'data-place': 'center' });
    add(card, 
      h('div', { class: 'eyebrow' }, c.onDetour ? '你正在岔路上' : '你正在主线上'),
      h('h2', {}, '这一步属于「', h('em', {}, c.lineTitle), '」吗？'),
      h('p', { class: 'muted' }, c.verb || '正在打开', ' ', h('b', {}, c.host), c.title ? ` · ${c.title}` : '')
    );
    const back = h('button', { class: 'btn' + (lvl === 3 ? ' primary' : ''), 'data-act': 'back', onclick: () => decide('back') }, '返回');
    const pass = h('button', { class: 'btn' + (lvl === 3 ? '' : ' primary'), 'data-act': 'pass', onclick: () => decide('pass') }, '属于，继续');
    const detour = h('button', { class: 'btn', 'data-act': 'detour', onclick: () => { send({ type: 'decision', choice: 'detour' }); detourForm({ lineTitle: c.lineTitle, fromSwitch: c, level: lvl }); } }, '这是突发情况');
    const laterBtn = h('button', { class: 'btn', 'data-act': 'later', onclick: () => decide('later') }, '记到稍后');

    if (lvl === 3) {
      // 严格档：默认返回；放行需要输入确认句并等待 30 秒
      const wrap = h('div');
      const reveal = h('button', { class: 'link', onclick: () => { reveal.remove(); wrap.append(strictBox()); } }, '我确定现在要看…');
      wrap.append(reveal);
      function strictBox() {
        let left = 30;
        const input = h('input', { type: 'text', placeholder: `输入：${STRICT_PHRASE}` });
        const ok = h('button', { class: 'btn', disabled: true, 'data-act': 'strict-pass', onclick: () => decide('pass') }, `放行（${left}）`);
        const refresh = () => {
          const typed = input.value.trim() === STRICT_PHRASE;
          ok.textContent = left > 0 ? `放行（${left}）` : '放行';
          if (typed && left <= 0) ok.removeAttribute('disabled'); else ok.setAttribute('disabled', '');
        };
        input.addEventListener('input', refresh);
        every(() => { left = Math.max(0, left - 1); refresh(); }, 1000);
        return h('div', {}, h('label', { class: 'f' }, '输入确认句并等待 30 秒'), h('div', { class: 'row' }, input, ok));
      }
      add(card, h('div', { class: 'actions' }, back, detour, laterBtn), wrap);
      mount(card, true, () => decide('back'));
      back.focus();
      return;
    }
    add(card, h('div', { class: 'actions' }, pass, detour, laterBtn, back));
    if (lvl === 1) {
      // 轻提示：屏幕中间问一句，不抢焦点，3 秒后消失（鼠标悬停时不消失）
      const bar = h('div', { class: 'bar' });
      add(card, bar);
      const t0 = mount(card, false, () => decide('ignored')); // 先挂载（挂载会清掉上一张卡的计时器），再开始计时；3 秒从入场动画播完算起
      bar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 3000, delay: t0, fill: 'both' });
      const timer = setTimeout(() => decide('ignored'), 3000 + t0);
      cleanup.push(() => clearTimeout(timer));
      card.addEventListener('mouseenter', () => { clearTimeout(timer); bar.remove(); }, { once: true });
      return;
    }
    mount(card, true, () => decide('back')); // 坚定档：必须选一项（Esc 等于“返回”）
  }

  /* ---------- 登记岔路（含四象限） ---------- */
  // 登记岔路：按档位决定问多少（缺省值在 engine.js 的 detourDefaults）。1 档只问名称，2 档问名称 / 多久 / 紧急 / 重要，3 档完整表单
  function detourForm(c) {
    const preset = c.preset || {};
    const lvl = c.level ?? state?.focus?.level ?? 3;
    const st = {
      reason: preset.reason || '', title: preset.title || '',
      urgent: preset.urgent ?? (lvl <= 1 ? true : null), important: preset.important ?? (lvl <= 1 ? false : null),
      timeboxMin: 5, note: '', doNow: false
    };
    let titleTouched = !!preset.title;
    const card = h('div', { class: 'card', 'data-card': 'detour-form' });
    const err = h('div', { class: 'err' });

    const reasonChips = h('div', { class: 'chips' });
    const titleIn = h('input', { type: 'text', placeholder: '这条岔路要做什么？例如：修网络', value: st.title });
    titleIn.addEventListener('input', () => { st.title = titleIn.value; titleTouched = true; });
    const yn = key => {
      const box = h('div', { class: 'chips' });
      const draw = () => {
        box.replaceChildren(
          h('button', { class: 'chip' + (st[key] === true ? ' on' : ''), 'data-yn': key + '-yes', onclick: () => { st[key] = true; draw(); refresh(); } }, '是'),
          h('button', { class: 'chip' + (st[key] === false ? ' on' : ''), 'data-yn': key + '-no', onclick: () => { st[key] = false; draw(); refresh(); } }, '否')
        );
      };
      draw();
      return box;
    };
    const quad = h('div', { class: 'quad' }, '回答上面两个问题，确定这条岔路的象限。');
    const doNow = h('label', { class: 'q', style: 'justify-content:flex-start;gap:6px;font-size:13px;display:none' },
      h('input', { type: 'checkbox', onchange: e => { st.doNow = e.target.checked; refresh(); } }), '我还是要现在就做');
    const timeIn = h('input', { type: 'number', min: '1', max: '240', value: '5', style: 'width:90px' });
    timeIn.addEventListener('input', () => { st.timeboxMin = Number(timeIn.value) || 5; });
    const noteIn = h('textarea', { placeholder: `「${c.lineTitle}」做到哪了？回来时会显示这句话（可留空）` });
    noteIn.addEventListener('input', () => { st.note = noteIn.value; });
    const submit = h('button', { class: 'btn primary', 'data-act': 'submit-detour', disabled: true }, '确定');
    const cancel = h('button', { class: 'btn', onclick: () => (c.fromSwitch ? switchCard(c.fromSwitch) : clearCard()) }, '取消');

    function drawReasons() {
      reasonChips.replaceChildren(...REASONS.map(r => h('button', {
        class: 'chip' + (st.reason === r ? ' on' : ''), 'data-reason': r,
        onclick: () => {
          st.reason = r;
          if (!titleTouched) { st.title = REASON_TITLE[r]; titleIn.value = st.title; }
          drawReasons();
        }
      }, r)));
    }
    function refresh() {
      const known = st.urgent != null && st.important != null;
      if (!known) { submit.setAttribute('disabled', ''); doNow.style.display = 'none'; return; }
      const q = st.urgent ? (st.important ? 'IU' : 'UNI') : (st.important ? 'INU' : 'NUNI');
      quad.className = 'quad q-' + q;
      quad.replaceChildren(h('b', {}, QUAD[q].name), QUAD[q].tip);
      if (q === 'IU') {
        const next = (state?.lastSwapAt || 0) + SWAP_WINDOW_MS;
        const ok = !state?.lastSwapAt || Date.now() >= next;
        quad.append(h('div', { class: 'muted', style: 'margin-top:4px' },
          ok ? '置换额度：可用（2 小时内仅一次）' : `置换额度已用完，${clock(next)} 后恢复；到时按“紧急不重要”处理。`));
      }
      doNow.style.display = st.urgent ? 'none' : 'flex';
      submit.textContent = st.urgent || st.doNow ? '开始岔路' : (q === 'INU' ? '搁置，继续主线' : '存入稍后，继续主线');
      submit.removeAttribute('disabled');
    }
    submit.addEventListener('click', async () => {
      submit.setAttribute('disabled', '');
      const res = await send({ type: 'registerDetour', form: { ...st, title: titleIn.value, returnPlace: c.returnPlace } });
      if (res?.error) { err.textContent = res.error; submit.removeAttribute('disabled'); return; }
      clearIf(card);
    });

    drawReasons();
    const head = [
      h('div', { class: 'eyebrow' }, c.offline ? '检测到网络断开' : `主线：${state?.focus?.title || c.lineTitle}`),
      h('h2', {}, c.offline ? '网络断了，要开一条「修网络」岔路吗？' : '登记岔路')
    ];
    const qUrgent = h('div', { class: 'q' }, h('span', {}, '不马上处理会出问题吗？', h('span', { class: 'muted' }, '（紧急）')), yn('urgent'));
    const qImportant = h('div', { class: 'q' }, h('span', {}, '这件事本身重要吗？', h('span', { class: 'muted' }, '（重要）')), yn('important'));
    if (lvl <= 1) {
      // 轻提示：只要一个名称，回车就开始（紧急不重要、5 分钟）
      titleIn.placeholder = '这条岔路叫什么？例如：回消息';
      titleIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit.click(); } });
      add(card, ...head, titleIn, h('div', { class: 'muted hint-enter' }, '回车开始 · 5 分钟 · Esc 取消'), err);
    } else if (lvl === 2) {
      // 坚定：名称 + 多久 + 两个是 / 否问题；断点备注折叠
      const mins = h('div', { class: 'chips' });
      const drawMins = () => mins.replaceChildren(...[5, 10, 20].map(m => h('button', { class: 'chip' + (st.timeboxMin === m ? ' on' : ''), 'data-min': m, onclick: () => { st.timeboxMin = m; drawMins(); } }, m + ' 分钟')));
      drawMins();
      const noteWrap = h('div');
      const noteLink = h('button', { class: 'link', onclick: () => { noteLink.remove(); noteWrap.append(noteIn); noteIn.focus(); } }, '+ 断点备注');
      noteWrap.append(noteLink);
      add(card, ...head, h('label', { class: 'f' }, '岔路名称'), titleIn, h('label', { class: 'f' }, '需要多久'), mins,
        qUrgent, qImportant, quad, doNow, noteWrap, err, h('div', { class: 'actions' }, submit, cancel));
    } else {
      add(card, ...head,
        h('label', { class: 'f' }, '原因'), reasonChips,
        h('label', { class: 'f' }, '岔路名称'), titleIn,
        qUrgent, qImportant, quad, doNow,
        h('label', { class: 'f' }, '需要多久（分钟）'), timeIn,
        h('label', { class: 'f' }, '断点备注'), noteIn,
        err,
        h('div', { class: 'actions' }, submit, cancel)
      );
    }
    refresh();
    mount(card, true, () => cancel.click());
    titleIn.focus();
  }

  /* ---------- 岔路超时 ---------- */
  function detourTimeoutCard(c) {
    const card = h('div', { class: 'card', 'data-card': 'detour-timeout', 'data-place': 'center' });
    const err = h('div', { class: 'err' });
    const act = (type, extra = {}) => async () => {
      const res = await send({ type, ...extra });
      if (res?.error) { err.textContent = res.error; return; }
      clearIf(card);
    };
    add(card, 
      h('div', { class: 'eyebrow' }, '岔路时间到'),
      h('h2', {}, '「', h('em', {}, c.title), '」解决了吗？'),
      h('p', { class: 'muted' }, `解决后回到「${c.parentTitle}」。`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', 'data-act': 'done', onclick: act('endDetour', { outcome: 'done' }) }, '已解决，回去'),
        c.canExtend ? h('button', { class: 'btn', 'data-act': 'extend', onclick: act('extendDetour') }, '再给 5 分钟') : null,
        h('button', { class: 'btn', 'data-act': 'park', onclick: act('endDetour', { outcome: 'parked' }) }, '搁置，先回去'),
        h('button', { class: 'btn', 'data-act': 'promote', onclick: act('endDetour', { outcome: 'promoted' }) }, '升级为下一件事')
      ),
      err
    );
    mount(card, c.level >= 2, () => clearCard(), true);
  }

  /* ---------- 回程 ---------- */
  // 逐字旋转文字（参考 React Bits「Rotating Text」）：旧的一行逐字向上滑出，新的一行逐字从下方弹入。
  // lines：每行是若干段 [文字, 是否高亮]；几行叠在同一个格子里，容器高度取最高的那行，切换时卡片不跳动。
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const SPRING = 'linear(0, 0.06, 0.22, 0.43, 0.63, 0.79, 0.9, 0.97, 1.01, 1.03, 1.03, 1.02, 1.01, 1)';
  function rotatingText(lines, { delay = 0, hold = 1100, stagger = 28 } = {}) {
    const box = h('span', { class: 'rt' });
    const rows = lines.map(segs => {
      const row = h('span', { class: 'rt-line ghost' });
      for (const [text, hi] of segs) {
        const host = hi ? h('em') : row;
        // 一个字一个遮罩：字从遮罩下边升上来，看起来像从一条缝里弹出来
        for (const ch of Array.from(text)) host.append(h('span', { class: 'rt-w' }, h('span', { class: 'rt-ch' }, ch)));
        if (hi) row.append(host);
      }
      box.append(row);
      return row;
    });
    const chars = row => Array.from(row.querySelectorAll('.rt-ch'));
    const show = (row, d) => {
      row.classList.remove('ghost');
      if (reduceMotion()) return;
      chars(row).forEach((c, i) => c.animate(
        [{ transform: 'translateY(105%)', opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: 560, delay: d + i * stagger, easing: SPRING, fill: 'backwards' }));
    };
    const hide = row => {
      const cs = chars(row);
      if (reduceMotion() || !cs.length) { row.classList.add('ghost'); return 0; }
      cs.forEach((c, i) => c.animate(
        [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-110%)', opacity: 0 }],
        { duration: 260, delay: i * (stagger * 0.6), easing: 'cubic-bezier(.5, 0, .75, 0)', fill: 'forwards' }));
      const total = 260 + (cs.length - 1) * stagger * 0.6;
      setTimeout(() => row.classList.add('ghost'), total);
      return total;
    };
    // 时间表先算好（lastAt：最后一行开始弹入的时刻），play() 要在 mount 之后调用——mount 会清掉之前登记的计时器
    const steps = [];
    let at = delay + chars(rows[0]).length * stagger + 560 + hold;
    for (let i = 1; i < rows.length; i++) {
      steps.push([at, rows[i - 1], rows[i]]);
      if (i < rows.length - 1) at += chars(rows[i]).length * stagger + 560 + hold;
    }
    const lastAt = rows.length > 1 ? at + 200 : delay;
    const play = () => {
      show(rows[0], delay);
      for (const [t, prev, next] of steps) later(() => { const out = hide(prev); show(next, Math.max(0, out - 120)); }, t);
    };
    return { el: box, play, lastAt };
  }

  function returnCard(c) {
    const card = h('div', { class: 'card', 'data-card': 'return', 'data-place': 'center', 'data-intro': 'own' });
    const where = c.restored ? '恢复被挂起的主线' : (c.toMain ? '回到主线' : '回到上一层岔路');
    const start = introStart();
    const lines = [];
    if (c.from) lines.push([['岔路「'], [c.from, true], ['」结束']]);
    else if (!c.restored) lines.push([['岔路结束']]);
    lines.push([['继续「'], [c.title, true], ['」']]);
    const rt = rotatingText(lines, { delay: start + 160, hold: 550 });
    const note = c.note ? h('div', { class: 'note' }, '断点：', c.note) : h('p', { class: 'muted' }, '离开时没有写断点备注。');
    const ok = h('button', { class: 'btn primary', onclick: () => clearCard() }, '好，继续');
    const actions = h('div', { class: 'actions' }, ok);
    add(card, h('div', { class: 'eyebrow' }, where), h('h2', {}, rt.el), note, actions);
    mount(card, false);
    rt.play();
    cardReveal(card, start);
    riseIn([note, actions], rt.lastAt); // 断点和按钮等标题换完再出现
    if (c.level <= 1) later(clearCard, 10000 + rt.lastAt);
  }

  function toastCard(c) {
    const card = h('div', { class: 'card', 'data-card': 'toast', 'data-place': 'center' });
    add(card, h('p', { class: 'lead' }, c.text), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => clearCard() }, '知道了')));
    mount(card, false);
    if (!c.sticky) later(clearCard, 8000);
  }

  /* ---------- 主线时间到 ---------- */
  function focusEndCard(c) {
    const card = h('div', { class: 'card', 'data-card': 'focus-end', 'data-place': 'center' });
    const err = h('div', { class: 'err' });
    const splitIn = h('input', { type: 'text', placeholder: '例如：写完 3.3 节，回车马上开始' });
    const minIn = h('input', { type: 'number', min: '1', max: '240', value: String(c.timeboxMin || 25), style: 'width:72px' });
    splitIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); splitAndStart(); } });
    // 拆出来马上开始：结束这一件（不弹小结），直接开始下一件，不用回中控
    const splitAndStart = async () => {
      const t = splitIn.value.trim();
      if (!t) { err.textContent = '先写下剩下的部分叫什么'; return; }
      const res = await send({ type: 'focusAction', action: 'split', title: t, quiet: true });
      if (res?.error) { err.textContent = res.error; return; }
      const r2 = await send({ type: 'startFocus', form: { title: t, timeboxMin: Number(minIn.value) || c.timeboxMin || 25, level: res.level ?? c.level, nextUpId: res.next?.id } });
      if (r2?.error) { err.textContent = r2.error; return; }
      powerOffCard(card);
    };
    // 拆分区：名字一行；分钟数和两个按钮同一行，排不下时自动换行（窗口会跟着变高，不出滚动条）
    const splitRow = h('div', { class: 'split', style: 'display:none' },
      h('label', { class: 'f', style: 'margin-top:0' }, '剩下的部分叫什么？'),
      splitIn,
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, '给它'), minIn, h('span', { class: 'muted' }, '分钟'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn primary', 'data-act': 'split-start', onclick: splitAndStart }, '马上开始'),
        h('button', { class: 'btn', 'data-act': 'split-ok', onclick: () => act('split', splitIn.value)() }, '先记下')));
    // 自定义延长：短时选项不够时，自己填分钟数（和默认延长一样只能用一次）
    const extIn = h('input', { type: 'number', min: '1', max: '240', value: String(Math.max(c.extendMin || 0, 10)), style: 'width:72px' });
    const extendCustom = async () => {
      const m = Math.round(Number(extIn.value));
      if (!(m >= 1 && m <= 240)) { err.textContent = '请填 1–240 之间的分钟数'; return; }
      const res = await send({ type: 'focusAction', action: 'extend', minutes: m });
      if (res?.error) { err.textContent = res.error; return; }
      clearIf(card);
    };
    extIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); extendCustom(); } });
    const extRow = h('div', { class: 'ext', style: 'display:none' },
      h('div', { class: 'row' },
        h('span', { class: 'muted' }, '自定义：再给'), extIn, h('span', { class: 'muted' }, '分钟'),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn primary', 'data-act': 'extend-custom-ok', onclick: extendCustom }, '继续')));
    // 自定义区和拆分区同一时间只展开一个，卡片不会变挤
    const toggle = (row, other, btn, focusEl) => {
      const open = row.style.display === 'none';
      row.style.display = open ? 'block' : 'none';
      row.classList.toggle('open', open);
      btn.classList.toggle('on', open);
      if (open) {
        other.row.style.display = 'none'; other.row.classList.remove('open'); other.btn?.classList.remove('on');
        err.textContent = '';
        focusEl.focus(); focusEl.select?.();
      }
    };
    const extPair = { row: extRow, btn: null }, splitPair = { row: splitRow, btn: null };
    const act = (action, title) => async () => {
      const res = await send({ type: 'focusAction', action, title });
      if (res?.error) { err.textContent = res.error; return; }
      clearIf(card); // 小结可能显示在别的地方（比如浏览器里），这张全屏卡片必须收起来
    };
    add(card, 
      h('div', { class: 'eyebrow' }, `已用 ${c.elapsedMin} 分钟`),
      h('h2', {}, '「', h('em', {}, c.title), '」时间到'),
      c.extra ? h('p', { class: 'muted' }, c.extra) : null,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', 'data-act': 'done', onclick: act('done') }, '完成了'),
        // 延长：左边是默认的短时选项，右边小三角展开“自定义分钟数”（连成一个按钮，窄卡片里也排得下一行）
        c.canExtend ? h('span', { class: 'xseg' },
          h('button', { class: 'btn', 'data-act': 'extend', title: '只能延长一次', onclick: act('extend') }, `延长 ${c.extendMin} 分钟`),
          (extPair.btn = h('button', { class: 'btn caret', 'data-act': 'extend-custom', title: '自定义延长分钟数', 'aria-label': '自定义延长分钟数',
            onclick: () => toggle(extRow, splitPair, extPair.btn, extIn) }, '▾'))) : null,
        (splitPair.btn = h('button', { class: 'btn', 'data-act': 'split',
          onclick: () => toggle(splitRow, extPair, splitPair.btn, splitIn) }, '拆成下一件'))
      ),
      extRow, splitRow, err
    );
    mount(card, c.level >= 1, () => clearCard(), true);
  }

  /* ---------- 收尾小结 ---------- */
  function summaryCard(c) {
    const s = c.summary;
    const card = h('div', { class: 'card', 'data-card': 'summary' });
    const stat = (v, k, cls = '') => h('div', { class: 'stat' }, h('div', { class: 'v ' + cls }, v), h('div', { class: 'k' }, k));
    // 切换分四类：必要切换 / 突发情况（岔路）/ 拦下的分心（点了返回、稍后）/ 分心（没回答且停留久，或你确认的）
    const b = Object.assign({ needed: 0, detour: s.stats?.detours || 0, caught: 0, distracted: 0 }, s.breakdown || {});
    const statsEl = h('div', { class: 'stats', 'data-part': 'breakdown' });
    const drawStats = () => statsEl.replaceChildren(
      stat(b.needed, '必要切换'), stat(b.detour, '突发情况'), stat(b.caught, '拦下的分心', 'good'), stat(b.distracted, '分心', b.distracted ? 'bad' : ''));
    drawStats();
    // 延续心流：结束一件事后，先问“下一件事是什么？”，填好就能直接开始，不用打开中控
    const nextIn = h('input', { type: 'text', placeholder: '写下下一件事，回车开始', value: c.next?.title || '' });
    const minIn = h('input', { type: 'number', min: '1', max: '240', value: String(s.plannedMin || 25), style: 'width:80px' });
    const nErr = h('div', { class: 'err' });
    let nextUpId = c.next?.id || null;
    nextIn.addEventListener('input', () => { nextUpId = null; chips.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); });
    const queue = (c.nextUp || []).filter(n => n.id !== c.next?.id).slice(0, 5);
    const chips = h('div', { class: 'chips', style: 'margin-top:8px' }, queue.map(n => {
      const chip = h('button', { class: 'chip', title: '从“下一件事”清单里选', onclick: () => {
        nextIn.value = n.title; nextUpId = n.id;
        chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === chip));
        nextIn.focus();
      } }, n.title);
      return chip;
    }));
    const startNext = async () => {
      const title = nextIn.value.trim();
      if (!title) { nErr.textContent = '先写下下一件事'; nextIn.focus(); return; }
      const r = await send({ type: 'startFocus', form: { title, timeboxMin: Number(minIn.value) || s.plannedMin || 25, level: c.level, nextUpId } });
      if (r?.error) { nErr.textContent = r.error; return; }
      powerOffCard(card);
    };
    nextIn.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); startNext(); } });
    // 选择休息：这时才弹出这一轮的阶段总结（一件接一件做下去时不会打扰）
    const takeRest = async () => {
      const r = await send({ type: 'rest' });
      if (r?.ok && r.round && r.round.items.length) restCard(r.round);
      else clearCard();
    };
    const nextBox = h('div', { class: 'note', 'data-part': 'next' },
      h('label', { class: 'f', style: 'margin-top:0' }, '下一件事是什么？'),
      nextIn,
      queue.length ? chips : null,
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('span', { class: 'muted' }, '给它'), minIn, h('span', { class: 'muted' }, '分钟'),
        h('button', { class: 'btn primary', 'data-act': 'start-next', style: 'margin-left:auto', onclick: startNext }, '开始'),
        h('button', { class: 'btn', 'data-act': 'rest', onclick: takeRest }, '先歇一会')),
      nErr);
    // 这次的小结收进折叠区，展开时让窗口跟着长高
    const details = h('details', { 'data-part': 'recap', style: 'margin-top:10px' },
      h('summary', { class: 'muted', style: 'cursor:pointer' }, `这次小结 · 用时 ${s.usedMin} 分钟 / 计划 ${s.plannedMin} 分钟`),
      s.swappedFrom ? h('p', { class: 'muted' }, `（由岔路置换而来，原主线：${s.swappedFrom}）`) : null,
      h('p', { class: 'muted' }, `稍后清单 ${s.laterCount} 条`),
      statsEl);
    details.addEventListener('toggle', () => relayout(card, true));
    add(card, 
      h('div', { class: 'eyebrow' }, s.outcome === 'split' ? '已拆分，下一件事已记下' : '这件事结束了 ✓'),
      h('h2', {}, s.title),
      nextBox,
      details
    );
    setTimeout(() => { nextIn.focus(); if (nextIn.value) nextIn.select(); }, 80);
    const fmtDur = ms => ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} 秒` : `${Math.round(ms / 60000)} 分钟`;
    function reviewItem(e) {
      let v = e.verdict || e.guess;
      const li = h('li', { 'data-switch': e.id });
      const err = h('span', { class: 'err' });
      const draw = extra => li.replaceChildren(...keep([
        h('span', {}, h('b', {}, e.label || e.name), ' · ',
          e.dwellMs == null ? '停留时长未知' : `停留 ${fmtDur(e.dwellMs)}`, e.verdict ? '' : (v === 'pending' ? '' : ' · 预判')),
        h('span', { class: 'seg' },
          h('button', { class: 'chip' + (v === 'needed' ? ' on' : ''), 'data-verdict': 'needed', onclick: () => set('needed') }, '必要'),
          h('button', { class: 'chip' + (v === 'distracted' ? ' on' : ''), 'data-verdict': 'distracted', onclick: () => set('distracted') }, '分心')),
        extra, err]));
      async function set(verdict, remember = false) {
        const r = await send({ type: 'labelSwitch', focusId: s.focusId, switchId: e.id, verdict, remember });
        if (r?.error) { err.textContent = r.error; return; }
        v = verdict; e.verdict = verdict;
        Object.assign(b, r.breakdown || {});
        drawStats();
        if (remember && r.remembered) draw(h('div', { class: 'full' }, `已记住：下次做「${s.title}」时自动放行 ${e.label || e.name}`));
        else if (verdict === 'needed') draw(h('div', { class: 'full' }, `下次做「${s.title}」时自动放行 ${e.label || e.name}？`,
          h('button', { class: 'chip', 'data-act': 'remember', onclick: () => set('needed', true) }, '记住'),
          h('button', { class: 'link', style: 'margin:0', onclick: () => draw() }, '不用')));
        else draw();
      }
      draw();
      return li;
    }
    if (s.review && s.review.length) {
      add(details, 
        h('label', { class: 'f' }, `这些切换当时没有回答。停留不到 ${s.distractMin || 2} 分钟的预判为必要，超过的预判为分心，点一下可以改正：`),
        h('ul', { class: 'list', 'data-part': 'review' }, s.review.map(reviewItem)));
    }
    if (c.parked && c.parked.length) {
      const ul = h('ul', { class: 'list' });
      for (const p of c.parked) {
        // 接着做：把这条岔路变成下一件事并马上开始（时长用上面填的），然后跳回它的网页
        const li = h('li', {}, h('span', {}, p.title),
          h('button', { class: 'btn', 'data-act': 'resume-parked', onclick: async () => {
            const r = await send({ type: 'listAction', list: 'parked', id: p.id, action: 'toNext' });
            if (r?.error || !r?.item) { nErr.textContent = r?.error || '没能接着做这条岔路'; return; }
            li.remove();
            nextIn.value = r.item.title; nextUpId = r.item.id;
            await startNext();
          } }, '接着做'));
        ul.append(li);
      }
      add(card, h('label', { class: 'f' }, '还有被搁置的重要岔路：'), ul);
    }
    if (c.suspended) {
      const sp = c.suspended;
      const tIn = h('input', { type: 'number', min: '1', max: '240', value: String(Math.max(1, Math.ceil(sp.timeboxMin / 2))), style: 'width:90px' });
      const err = h('div', { class: 'err' });
      add(card, h('div', { class: 'note' },
        h('div', {}, h('b', {}, `恢复被挂起的主线「${sp.title}」？`)),
        sp.note ? h('div', { class: 'muted' }, '断点：' + sp.note) : null,
        h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'muted' }, '再给它'), tIn, h('span', { class: 'muted' }, '分钟')),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', 'data-act': 'restore', onclick: async () => {
            const tb = Number(tIn.value);
            clearCard(); // 回程卡会在原主线的标签页上出现
            const r = await send({ type: 'restore', timeboxMin: tb });
            if (r?.error) toastCard({ text: r.error });
          } }, '恢复'),
          h('button', { class: 'btn', onclick: async () => { await send({ type: 'discardSuspended' }); clearCard(); } }, '放弃')),
        err));
    }
    mount(card, true, () => clearCard(), true);
  }

  /* ---------- 阶段总结（选择休息时） ---------- */
  const FS = () => globalThis.FocusStats;
  const minText = m => FS()?.fmtMin(m).text || `${m} 分钟`;
  const OUTCOME = { split: '已拆分', abandon: '放弃' };
  function roundShareSpec(r) {
    const d = new Date(r.startedAt);
    return {
      eyebrow: '本轮小结',
      date: `${d.getMonth() + 1}月${d.getDate()}日 ${clock(r.startedAt)}–${clock(r.endedAt)}`,
      title: r.count > 1 ? `一口气做完了 ${r.count} 件事` : r.count === 1 ? `做完了「${r.items.find(x => x.outcome !== 'abandon')?.title}」` : '这一轮告一段落',
      sub: `历时 ${minText(r.spanMin)}，中途${r.detours ? `处理了 ${r.detours} 次突发情况` : '没有被打断'}`,
      hero: { parts: FS()?.fmtMin(r.focusMin).parts || [{ v: String(r.focusMin), u: '分钟' }], label: '专注时长' },
      kpis: [
        { v: String(r.count), k: '完成的事' },
        { v: r.count ? `${r.onTime}/${r.count}` : '—', k: '按时完成' },
        { v: String(r.detours), k: '突发岔路' },
        r.distracted ? { v: String(r.distracted), k: '分心', tone: 'bad' } : { v: String(r.caught), k: '拦下的分心', tone: 'good' }
      ],
      list: r.items.slice(0, 8).map(x => ({ title: x.title, right: `${x.usedMin} 分钟${OUTCOME[x.outcome] ? ' · ' + OUTCOME[x.outcome] : ''}`, muted: x.outcome === 'abandon' })),
      listTitle: '这一轮做了',
      more: r.items.length > 8 ? `还有 ${r.items.length - 8} 件` : '',
      footer: '一次只做一件事，做完再休息'
    };
  }
  // 分享区：生成图片 → 复制 / 保存，旁边放一张缩略图
  function shareBox(specFn, prefix) {
    const msg = h('span', { class: 'ok' });
    const thumb = h('img', { alt: '分享图预览' });
    let canvas = null;
    const make = () => (canvas ||= globalThis.FocusShare.render({ season: state?.season, ...specFn() }));
    const run = action => async () => {
      if (!globalThis.FocusShare) { msg.textContent = '这个页面不能生成图片'; return; }
      msg.textContent = '';
      const cv = make();
      thumb.src = cv.toDataURL('image/png');
      box.style.display = 'flex';
      const r = await globalThis.FocusShare.share(cv, action, prefix);
      msg.textContent = globalThis.FocusShare.shareText(r);
    };
    const box = h('div', { class: 'shot', style: 'display:none' }, thumb, msg);
    const buttons = [
      h('button', { class: 'btn', 'data-act': 'share-copy', onclick: run('copy') }, '复制分享图'),
      h('button', { class: 'btn', 'data-act': 'share-save', onclick: run('save') }, '保存图片')
    ];
    return { box, buttons };
  }
  // 0 观察档的去向：按时长排的横条（主线相关的实色，其他的淡色；不评判、不打分）
  const secText = sec => sec < 60 ? `${Math.max(1, Math.round(sec))} 秒` : minText(Math.round(sec / 60));
  function dwellBars(d) {
    const max = Math.max(1, ...d.rows.map(x => x.sec));
    return h('ul', { class: 'dwell', 'data-part': 'dwell' }, d.rows.map(x => h('li', { class: x.main ? 'main' : '' },
      h('span', { class: 'n', title: x.n }, x.n),
      h('span', { class: 'b' }, h('i', { style: `width:${Math.max(3, x.sec / max * 100)}%` })),
      h('span', { class: 't' }, secText(x.sec)))));
  }
  const dwellLine = d => d.mainPct ? `主线相关 ${d.mainPct}%，其他 ${100 - d.mainPct}%` : `去了 ${d.count} 个地方；开始时没写网站，所以不分主线和其他`;
  function observeShareSpec(r) {
    const d = new Date(r.startedAt), mins = Math.max(1, Math.round(r.dwell.total / 60));
    return {
      eyebrow: '观察小结', date: `${d.getMonth() + 1}月${d.getDate()}日 ${clock(r.startedAt)}–${clock(r.endedAt)}`,
      title: `这 ${minText(mins)}你去了哪儿`, sub: dwellLine(r.dwell),
      hero: { parts: FS()?.fmtMin(mins).parts || [{ v: String(mins), u: '分钟' }], label: '观察时长' },
      kpis: [],
      list: r.dwell.rows.map(x => ({ title: x.n, right: secText(x.sec), muted: !x.main })),
      listTitle: '按时长', more: '', footer: '先看清自己怎么走神，再决定怎么收'
    };
  }
  function restCard(r) {
    const card = h('div', { class: 'card island', 'data-card': 'rest' });
    if (r.observeOnly && r.dwell) return observeRestCard(r, card);
    const spec = roundShareSpec(r);
    const stat = (k) => h('div', { class: 'stat' }, h('div', { class: 'v' + (k.tone ? ' ' + k.tone : '') }, k.v), h('div', { class: 'k' }, k.k));
    const restMin = Math.max(5, Math.min(30, Math.round(r.focusMin / 5 / 5) * 5)); // 大约专注时长的 1/5，取整到 5 分钟
    const sh = shareBox(() => spec, '一事一毕-本轮小结');
    add(card,
      h('div', { class: 'eyebrow' }, '本轮小结 · 休息一下'),
      h('h2', {}, spec.title),
      h('div', { class: 'muted' }, `${clock(r.startedAt)} – ${clock(r.endedAt)} · ${spec.sub}`),
      h('div', { class: 'hero' }, spec.hero.parts.flatMap(p => [h('b', {}, p.v), h('span', {}, p.u)])),
      h('div', { class: 'muted' }, `专注时长（计划 ${minText(r.plannedMin)}）`),
      h('div', { class: 'stats' }, spec.kpis.map(stat)),
      h('ul', { class: 'list', 'data-part': 'round-items' }, r.items.map(x => h('li', {},
        h('span', { class: x.outcome === 'abandon' ? 'dim' : '' }, x.title),
        h('span', { class: 'muted' }, `${x.usedMin} 分钟${OUTCOME[x.outcome] ? ' · ' + OUTCOME[x.outcome] : ''}`)))),
      r.dwell && r.dwell.rows.length ? h('label', { class: 'f' }, '观察档的去向') : null,
      r.dwell && r.dwell.rows.length ? dwellBars(r.dwell) : null,
      h('div', { class: 'note' }, `辛苦了。建议离开屏幕休息 ${restMin} 分钟，喝口水、走一走。`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', 'data-act': 'rest-ok', onclick: () => clearCard() }, '好，去休息'),
        sh.buttons),
      sh.box
    );
    mount(card, true, () => clearCard(), true);
  }

  // 这一轮全是 0 观察档：不显示完成数 / 按时 / 岔路 / 分心四格，只看去向
  function observeRestCard(r, card) {
    const d = r.dwell, mins = Math.max(1, Math.round(d.total / 60));
    const spec = observeShareSpec(r);
    const sh = shareBox(() => spec, '一事一毕-观察小结');
    add(card,
      h('div', { class: 'eyebrow' }, '观察小结 · 休息一下'),
      h('h2', {}, `这 ${minText(mins)}你去了哪儿`),
      h('div', { class: 'muted' }, `${clock(r.startedAt)} – ${clock(r.endedAt)} · 只记应用名和网站域名，不记网址和标题`),
      d.rows.length ? dwellBars(d) : h('div', { class: 'muted' }, '这段时间没有切换过窗口。'),
      h('div', { class: 'note' }, dwellLine(d)),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', 'data-act': 'rest-ok', onclick: () => clearCard() }, '好，去休息'),
        sh.buttons),
      sh.box
    );
    mount(card, true, () => clearCard(), true);
  }

  /* ---------- 消息 ---------- */
  let lastCid = null;
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.cmd !== 'card' || retireIfStale()) return false;
    const c = msg.card;
    // 同一张卡片（中控给的编号相同）只画一次
    if (c.cid && c.cid === lastCid && c.kind !== 'clear' && $layer.querySelector('.card')) { reply({ ok: true }); return false; }
    lastCid = c.cid || null;
    switch (c.kind) {
      case 'switch': switchCard(c); break;
      case 'detour-form': detourForm(c); break;
      case 'detour-timeout': detourTimeoutCard(c); break;
      case 'return': returnCard(c); break;
      case 'toast': toastCard(c); break;
      case 'focus-end': focusEndCard(c); break;
      case 'summary': summaryCard(c); break;
      case 'clear': clearCard(); break; // 中控的“强制关闭卡片”
    }
    reply({ ok: true });
    return false;
  });

  window.addEventListener('offline', () => {
    if (document.visibilityState === 'visible') send({ type: 'offline' });
  });
})();
