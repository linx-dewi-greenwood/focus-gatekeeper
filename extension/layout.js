// 一事一毕 · 渐进组件的“不重叠”排布（纯函数，中控面板和测试共用）
// 组件之间允许共用 1px 边线（贴边吸附的样子），再多就算重叠：后面的组件往下挪到挡住它的那块下面
(function (root) {
  const overlap = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
  // rects：[{ id, x, y, w, h }]，按优先级排好（越靠前越不动）；返回新的 { id: [x, y] }
  function resolve(rects) {
    const placed = [], out = {};
    let bottom = -Infinity;
    for (const r0 of rects) {
      const r = { ...r0 };
      // 按顶边升序扫一遍。已越过的块不会再挡路，下一块够远时即可停止。
      if (r.y < bottom) for (const p of placed) {
        if (p.y >= r.y + r.h - 1) break;
        if (overlap(r, p)) r.y = p.y + p.h - 1;
      }
      let i = placed.length;
      while (i && placed[i - 1].y > r.y) i--;
      if (i === placed.length) placed.push(r);
      else placed.splice(i, 0, r);
      bottom = Math.max(bottom, r.y + r.h - 1);
      out[r.id] = [r.x, r.y];
    }
    return out;
  }
  // 余弧只使用组件之间的空矩形。枚举左右边后，沿纵向合并遮挡区间。
  // 原角落享有 24% 的面积余量，避免拖动时在两个接近的候选区之间反复换边。
  function arcPocket(width, height, rects, previous) {
    const edges = [...new Set([0, width, ...rects.flatMap(b => [b.x, b.x + b.w])])];
    const ordered = [...rects].sort((a, b) => a.y - b.y);
    let best = null, score = 0;
    for (const x of edges) for (const right of edges) {
      const w = right - x;
      if (w < 46) continue;
      let y = 0;
      for (const b of [...ordered, { x: 0, y: height, w: width, h: 0 }]) {
        if (b.x >= right || b.x + b.w <= x) continue;
        const h = b.y - y;
        if (h >= 46) {
          const left = x + w / 2 < width / 2, top = y + h / 2 < height / 2;
          const same = previous && previous.left === left && previous.top === top;
          const value = w * h * Math.min(1, w / 120, h / 120) * (same ? 1.24 : 1);
          if (value > score) { score = value; best = { x, y, w, h, left, top }; }
        }
        y = Math.max(y, b.y + b.h);
      }
    }
    return best;
  }
  const api = { overlap, resolve, arcPocket };
  root.FocusLayout = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
