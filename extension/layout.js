// 一事一毕 · 渐进组件的“不重叠”排布（纯函数，中控面板和测试共用）
// 组件之间允许共用 1px 边线（贴边吸附的样子），再多就算重叠：后面的组件往下挪到挡住它的那块下面
(function (root) {
  const overlap = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  // rects：[{ id, x, y, w, h }]，按优先级排好（越靠前越不动）；返回新的 { id: [x, y] }
  function resolve(rects) {
    const placed = [], out = {};
    for (const r0 of rects) {
      const r = { ...r0 };
      for (let guard = 0; guard < 200; guard++) {
        const hit = placed.filter(p => overlap(r, p));
        if (!hit.length) break;
        r.y = Math.max(...hit.map(p => p.y + p.h - 1)); // 挪到挡住它的最低那块的下边（共用一条边线）
      }
      placed.push(r);
      out[r.id] = [r.x, r.y];
    }
    return out;
  }
  const api = { overlap, resolve };
  root.FocusLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
