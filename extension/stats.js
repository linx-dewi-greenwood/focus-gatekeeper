// 一事一毕 · 长期统计的汇总（纯函数，中控统计页和测试共用）
// 记录（record）来自中控的 stats.jsonl，每结束一件事一条：
//   { id, title, outcome: done|split|abandon, startedAt, endedAt, plannedMin, usedMin, detours, prompts, caught, distracted, needed }
(function (root) {
  const DAY = 24 * 60 * 60 * 1000;
  const WEEK_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
  const RANGES = { today: '今天', week: '本周', month: '近 30 天', all: '全部' };

  const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); }; // 跨夏令时也按日历走
  const startOfWeek = t => { const d0 = startOfDay(t); const wd = (new Date(d0).getDay() + 6) % 7; return addDays(d0, -wd); }; // 周一开始
  const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  const md = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };

  // 分钟 → 文字（“2 小时 5 分” / “45 分钟”）和大号数字用的分段（[{ v: '2', u: '小时' }, { v: '5', u: '分' }]）
  function fmtMin(min) {
    min = Math.max(0, Math.round(min || 0));
    if (min < 60) return { text: `${min} 分钟`, parts: [{ v: String(min), u: '分钟' }] };
    const h = Math.floor(min / 60), m = min % 60;
    return m ? { text: `${h} 小时 ${m} 分`, parts: [{ v: String(h), u: '小时' }, { v: String(m), u: '分' }] }
      : { text: `${h} 小时`, parts: [{ v: String(h), u: '小时' }] };
  }

  // 连续专注天数：从今天（今天还没做就从昨天）往回数，每天至少完成一件
  function streak(records, now) {
    const days = new Set(records.filter(r => r.outcome !== 'abandon').map(r => dayKey(r.endedAt)));
    let t = startOfDay(now);
    if (!days.has(dayKey(t))) t = addDays(t, -1);
    let n = 0;
    while (days.has(dayKey(t))) { n++; t = addDays(t, -1); }
    return n;
  }

  function rangeBounds(range, now) {
    const today = startOfDay(now);
    if (range === 'today') return { from: today, to: addDays(today, 1) };
    if (range === 'week') { const w = startOfWeek(now); return { from: w, to: addDays(w, 7) }; }
    if (range === 'month') return { from: addDays(today, -29), to: addDays(today, 1) };
    return { from: addDays(startOfWeek(now), -7 * 11), to: addDays(today, 1) }; // 全部：柱状图画近 12 周；数字统计全部记录
  }

  function aggregate(records, range = 'week', now = Date.now()) {
    records = (records || []).filter(r => r && r.endedAt);
    const { from, to } = rangeBounds(range, now);
    const inRange = range === 'all' ? records : records.filter(r => r.endedAt >= from && r.endedAt < to);
    const done = inRange.filter(r => r.outcome !== 'abandon');
    const sum = (list, k) => list.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const focusMin = sum(inRange, 'usedMin');

    // 柱状图：本周 7 天、近 30 天按天、全部按周（近 12 周）；今天不画柱子，直接列出做过的事
    let bars = null;
    if (range === 'week' || range === 'month') {
      const n = range === 'week' ? 7 : 30;
      bars = Array.from({ length: n }, (_, i) => {
        const t = addDays(from, i);
        return { key: dayKey(t), from: t, label: range === 'week' ? WEEK_NAMES[new Date(t).getDay()] : String(new Date(t).getDate()), value: 0, today: dayKey(t) === dayKey(now), future: t > now };
      });
      const idx = new Map(bars.map((b, i) => [b.key, i]));
      for (const r of inRange) { const i = idx.get(dayKey(r.endedAt)); if (i != null) bars[i].value += r.usedMin || 0; }
    } else if (range === 'all') {
      bars = Array.from({ length: 12 }, (_, i) => {
        const t = addDays(from, i * 7);
        return { from: t, to: addDays(t, 7), label: md(t), value: 0, today: now >= t && now < addDays(t, 7), future: false };
      });
      for (const r of records) { const b = bars.find(x => r.endedAt >= x.from && r.endedAt < x.to); if (b) b.value += r.usedMin || 0; }
    }

    // 做得最多的事（按标题合并）
    const byTitle = new Map();
    for (const r of done) {
      const k = String(r.title || '').trim() || '（未命名）';
      const x = byTitle.get(k) || { title: k, min: 0, count: 0 };
      x.min += r.usedMin || 0; x.count++;
      byTitle.set(k, x);
    }
    const top = [...byTitle.values()].sort((a, b) => b.min - a.min || b.count - a.count).slice(0, 5);
    const activeDays = new Set(done.map(r => dayKey(r.endedAt))).size;

    return {
      range, rangeName: RANGES[range] || range, from, to, now,
      count: done.length, abandoned: inRange.length - done.length,
      focusMin, avgMin: done.length ? Math.round(sum(done, 'usedMin') / done.length) : 0,
      onTime: done.filter(r => r.usedMin <= r.plannedMin).length,
      onTimeRate: done.length ? Math.round(done.filter(r => r.usedMin <= r.plannedMin).length / done.length * 100) : 0,
      detours: sum(inRange, 'detours'), caught: sum(inRange, 'caught'), distracted: sum(inRange, 'distracted'),
      activeDays, streak: streak(records, now), totalMin: sum(records, 'usedMin'), totalCount: records.filter(r => r.outcome !== 'abandon').length,
      bars, top,
      items: range === 'today' ? inRange.slice().sort((a, b) => a.startedAt - b.startedAt) : []
    };
  }

  const api = { aggregate, fmtMin, streak, startOfDay, startOfWeek, dayKey, RANGES };
  root.FocusStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
