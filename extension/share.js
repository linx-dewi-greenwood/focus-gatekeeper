// 一事一毕 · 分享图片：把阶段总结 / 长期统计画成一张图（墨水屏风格：纸面 + 墨，颜色跟着季节走），可以复制或保存
// 在中控窗口里通过 hubBridge 交给主进程（剪贴板、另存为对话框最可靠）；在网页/扩展里用浏览器自己的剪贴板和下载
(function (root) {
  const W = 720, PAD = 44;
  // 颜色来自 theme.js（docs/主题/主题色.csv 生成）；没有加载 theme.js 时用第一季的颜色
  const FALLBACK = { paper: '#f1e6cf', surface: '#f7f0e0', ink: '#1b1a17', 'ink-soft': '#5f5647', hair: '#b9a27c', dot: '#cdb892', dith: '#7a4e33',
    acc: '#e2532b', 'on-acc': '#ffffff', 'acc-text': '#b13b17', acc2: '#2e7b70', 'acc2-text': '#286b61', gold: '#c69c64' };
  let C = {};
  function palette(season) {
    const T = root.FocusTheme;
    const v = Object.assign({}, FALLBACK, T ? T.colors(season) : {});
    C = { bg: v.paper, text: v.ink, muted: v['ink-soft'], dim: v['ink-soft'], line: v.hair, tag: v.acc, onTag: v['on-acc'],
      dot: v.dot, dith: v.dith, today: v.acc, good: v['acc2-text'], bad: v['acc-text'], gold: v.gold, box: v.surface,
      name: T && T.seasons[T.pick(season)] ? T.seasons[T.pick(season)].name : '' };
  }
  const FONT = '"Microsoft YaHei", "PingFang SC", system-ui, "Segoe UI", sans-serif';
  const MONO = '"Cascadia Mono", Consolas, "Microsoft YaHei", monospace';
  const fm = (size, weight = 400) => `${weight} ${size}px ${MONO}`;
  // 网点填充（灰阶一律用抖动网点）
  function dots(ctx, x, y, w, h, color, step = 4) {
    ctx.fillStyle = color;
    for (let yy = y + 1; yy < y + h; yy += step) for (let xx = x + 1 + ((yy - y) / step % 2) * step / 2; xx < x + w; xx += step) ctx.fillRect(xx, yy, 1.4, 1.4);
  }
  const f = (size, weight = 400) => `${weight} ${size}px ${FONT}`;

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fit(ctx, text, max) {
    text = String(text ?? '');
    if (ctx.measureText(text).width <= max) return text;
    while (text.length > 1 && ctx.measureText(text + '…').width > max) text = text.slice(0, -1);
    return text + '…';
  }

  // 先量一遍高度（draw=false），再按这个高度真正画
  function paint(ctx, spec, draw) {
    let y = PAD;
    const inner = W - PAD * 2;
    const T = (text, x, yy, font, color, align = 'left') => { if (!draw) return; ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(text, x, yy); };

    // 顶部：主色小方块标签 + 右侧日期
    ctx.font = f(15, 700);
    const tag = spec.eyebrow || '一事一毕';
    const tw = ctx.measureText(tag).width + 24;
    if (draw) { ctx.fillStyle = C.tag; ctx.fillRect(PAD, y, tw, 30); }
    ctx.textBaseline = 'middle';
    T(tag, PAD + 12, y + 16, f(15, 700), C.onTag);
    if (spec.date) T(spec.date, W - PAD, y + 16, fm(14), C.muted, 'right');
    ctx.textBaseline = 'alphabetic';
    y += 30 + 54;

    if (spec.title) {
      ctx.font = f(30, 700);
      T(fit(ctx, spec.title, inner), PAD, y, f(30, 700), C.text);
      y += 14;
    }
    if (spec.sub) { y += 22; ctx.font = f(16); T(fit(ctx, spec.sub, inner), PAD, y, f(16), C.muted); }
    y += 26;

    // 大号数字：专注时长
    if (spec.hero) {
      y += 76;
      let x = PAD;
      for (const p of spec.hero.parts) {
        ctx.font = fm(84, 600); const vw = ctx.measureText(p.v).width;
        T(p.v, x, y, fm(84, 600), C.text);
        x += vw + 8;
        ctx.font = f(24, 500); const uw = ctx.measureText(p.u).width;
        T(p.u, x, y, f(24, 500), C.muted);
        x += uw + 18;
      }
      if (spec.hero.label) { y += 30; T(spec.hero.label, PAD, y, f(16), C.muted); }
      y += 28;
    }

    // 指标格子
    const kpis = (spec.kpis || []).slice(0, 4);
    if (kpis.length) {
      const gap = 12, bw = (inner - gap * (kpis.length - 1)) / kpis.length, bh = 92;
      kpis.forEach((k, i) => {
        const x = PAD + i * (bw + gap);
        if (draw) { ctx.strokeStyle = C.text; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, bw - 1, bh - 1); }
        ctx.font = fm(32, 600);
        T(fit(ctx, k.v, bw - 24), x + 18, y + 48, fm(32, 600), k.tone === 'good' ? C.good : k.tone === 'bad' ? C.bad : C.text);
        ctx.font = f(14);
        T(fit(ctx, k.k, bw - 24), x + 18, y + 74, f(14), C.muted);
      });
      y += bh + 30;
    }

    // 柱状图（每天/每周专注分钟数）
    const bars = spec.bars || null;
    if (bars && bars.length) {
      if (spec.barsTitle) { y += 4; T(spec.barsTitle, PAD, y, f(15, 600), C.muted); y += 18; }
      const ch = 150, max = Math.max(1, ...bars.map(b => b.value));
      const slot = inner / bars.length, bw = Math.max(4, Math.min(44, slot * 0.62));
      const base = y + ch;
      const showEvery = bars.length > 14 ? 5 : 1;
      let peak = bars.reduce((m, b, i) => (b.value > bars[m].value ? i : m), 0);
      bars.forEach((b, i) => {
        const cx = PAD + slot * i + slot / 2;
        const hgt = b.value > 0 ? Math.max(6, (b.value / max) * (ch - 26)) : 4;
        if (draw) {
          if (b.value > 0 && b.today) { ctx.fillStyle = C.today; ctx.fillRect(cx - bw / 2, base - hgt, bw, hgt); }
          else if (b.value > 0) { dots(ctx, cx - bw / 2, base - hgt, bw, hgt, C.dith, 3); ctx.strokeStyle = C.text; ctx.lineWidth = 1; ctx.strokeRect(cx - bw / 2 + .5, base - hgt + .5, bw - 1, hgt); }
        }
        if (i === peak && b.value > 0) T(String(Math.round(b.value)), cx, base - hgt - 8, fm(13, 600), C.text, 'center');
        if (i % showEvery === 0 || b.today || i === bars.length - 1) T(b.label, cx, base + 22, fm(12, b.today ? 700 : 400), b.today ? C.text : C.dim, 'center');
      });
      if (draw) { ctx.fillStyle = C.text; ctx.fillRect(PAD, base, inner, 1); }
      y = base + 22 + 30;
      if (spec.barsNote) { T(spec.barsNote, PAD, y - 6, f(13), C.dim); y += 18; }
    }

    // 清单（这一轮做完的事 / 做得最多的事）
    const list = spec.list || [];
    if (list.length) {
      if (spec.listTitle) { T(spec.listTitle, PAD, y, f(15, 600), C.muted); y += 14; }
      for (const it of list) {
        y += 44;
        if (draw) { ctx.fillStyle = C.line; for (let xx = PAD; xx < PAD + inner; xx += 6) ctx.fillRect(xx, y - 30, 3, 1); }
        ctx.font = f(15, 600); const rw = ctx.measureText(it.right || '').width;
        ctx.font = f(18, 500);
        T(fit(ctx, it.title, inner - rw - 56), PAD + 26, y, f(18, 500), it.muted ? C.dim : C.text);
        if (draw) { ctx.fillStyle = it.muted ? C.dim : C.text; ctx.fillRect(PAD + 3, y - 10, 8, 8); }
        T(it.right || '', W - PAD, y, f(15, 600), C.muted, 'right');
      }
      if (spec.more) { y += 34; T(spec.more, PAD + 26, y, f(14), C.dim); }
      y += 30;
    }

    // 页脚
    y += 18;
    if (draw) { ctx.fillStyle = C.text; ctx.fillRect(PAD, y - 24, inner, 1); }
    T((spec.footer || '一次只做一件事') + (C.name ? ' · ' + C.name : ''), PAD, y + 4, f(14), C.dim);
    T('一事一毕', W - PAD, y + 4, f(14, 600), C.muted, 'right');
    return y + 4 + PAD - 6;
  }

  function render(spec, scale = 2) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    palette(spec.season);
    const H = Math.ceil(paint(ctx, spec, false));
    canvas.width = W * scale; canvas.height = H * scale;
    ctx.scale(scale, scale);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    // 装饰色只做一圈细边框
    ctx.strokeStyle = C.gold; ctx.lineWidth = 1; ctx.strokeRect(14.5, 14.5, W - 29, H - 29);
    ctx.strokeRect(18.5, 18.5, W - 37, H - 37);
    paint(ctx, spec, true);
    return canvas;
  }

  const fileName = prefix => {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.png`;
  };
  const toBlob = canvas => new Promise(r => canvas.toBlob(r, 'image/png'));
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    (document.body || document.documentElement).append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // 返回 { ok, how, error }：how = 'copied' | 'saved' | 'downloaded'
  async function share(canvas, action, prefix = '一事一毕') {
    const name = fileName(prefix);
    const B = root.hubBridge;
    if (B?.share) {
      try { return await B.share({ action, dataUrl: canvas.toDataURL('image/png'), name }); }
      catch (e) { return { ok: false, error: String(e?.message || e) }; }
    }
    const blob = await toBlob(canvas);
    if (action === 'copy') {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return { ok: true, how: 'copied' };
      } catch { download(blob, name); return { ok: true, how: 'downloaded' }; } // 有些网页不允许写剪贴板：改为下载
    }
    download(blob, name);
    return { ok: true, how: 'downloaded' };
  }
  const shareText = r => !r?.ok ? (r?.error ? '没成功：' + r.error : '') : r.how === 'copied' ? '已复制，去聊天窗口粘贴吧' : r.how === 'saved' ? '已保存' : r.how === 'canceled' ? '' : '已下载到“下载”文件夹';

  root.FocusShare = { render, share, shareText };
})(typeof globalThis !== 'undefined' ? globalThis : this);
