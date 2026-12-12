// 今日开场：每天第一次打开中控，只给“新建主线”一块。判定写成纯函数，测试直接调用（hub/test/opening.test.js）。
(function (root) {
  // 本地日期，形如 2026-12-12（不用 UTC，避免早上 8 点前算成前一天）
  function dayKey(t) { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  // last：上次打开中控的日期；有进行中的主线或岔路（比如跨了午夜）就不进开场，照常显示倒计时
  function isDayOpening(last, now, s) {
    if (s && (s.focus || (s.detours && s.detours.length))) return false;
    return dayKey(now) !== last;
  }
  // 开始一件事之后中控窗口怎么做：总是藏起来；减少动画时不播关机动画；0 观察档没有灵动岛
  function afterStart(level, reduced) {
    return { hide: true, animate: !reduced, island: level !== 0 };
  }
  // “开始了一件事”统一由状态判断：主线从无到有，或换成了另一件（开始、开始下一件、拆出来接着做、恢复挂起的、从清单开始……）。
  // 所有窗口都看这一条，而不是各个按钮各管各的。第一次读到状态（prev 为 undefined）不算
  function focusStarted(prev, next) {
    if (prev === undefined) return false;
    const a = prev && prev.focus, b = next && next.focus;
    return !!b && (!a || a.id !== b.id);
  }
  const api = { dayKey, isDayOpening, afterStart, focusStarted };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FocusOpening = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
