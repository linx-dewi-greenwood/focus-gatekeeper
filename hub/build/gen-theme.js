// 一事一毕 · 由主题表生成样式：docs/主题/主题色.csv + 主题参数.csv → extension/theme.css + extension/theme.js
// 用法（在 Focus 文件夹里）：node hub/build/gen-theme.js
// 零依赖。表格是唯一的数据源，生成出来的两个文件不要手改。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'docs', '主题');
const OUT = path.join(ROOT, 'extension');

// 读 CSV：支持引号包住的字段（字段里可以有逗号，"" 表示一个引号），去掉 Excel 写入的 BOM
function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows.map(r => r.map(x => x.trim()));
}

function build() {
  const colors = parseCsv(fs.readFileSync(path.join(DIR, '主题色.csv'), 'utf8'));
  const params = parseCsv(fs.readFileSync(path.join(DIR, '主题参数.csv'), 'utf8'));
  const head = colors[0];
  // 配色列：b1、b2…（基础色）和 s1、s2…（季节色）；第一列是新用户的默认配色
  const seasonCols = head.map((h, i) => [h, i]).filter(([h]) => /^[bs]\d+$/.test(h));
  if (!seasonCols.length) throw new Error('主题色.csv 第一行要有 b1、s1… 这样的配色列');

  const seasons = {};
  for (const [s] of seasonCols) seasons[s] = { vars: {} };
  for (const r of colors.slice(1)) {
    const token = r[0];
    if (!token) continue;
    if (!/^[a-z][a-z0-9-]*$/.test(token)) throw new Error('令牌名只能用小写字母、数字和 -：' + token);
    for (const [s, i] of seasonCols) {
      const v = r[i] || '';
      if (!v) throw new Error(`主题色.csv 里 ${token} 在 ${s} 列是空的`);
      if (token === 'name' || token === 'name-long' || token === 'group') seasons[s][{ name: 'name', 'name-long': 'nameLong', group: 'group' }[token]] = v;
      else seasons[s].vars[token] = v;
    }
  }
  const P = {};
  for (const r of params.slice(1)) if (r[0]) P[r[0]] = r[1];

  const decl = obj => Object.entries(obj).map(([k, v]) => `  --${k}: ${v};`).join('\n');
  const order = seasonCols.map(([s]) => s);
  // scope = ':root'（扩展弹窗、中控面板）或 ':host'（注入网页的 Shadow DOM）
  const cssFor = scope => {
    const def = order[0];
    const blocks = [`${scope} {\n${decl(P)}\n${decl(seasons[def].vars)}\n}`];
    for (const s of order.slice(1)) {
      const sel = scope === ':host' ? `:host([data-season="${s}"])` : `[data-season="${s}"]`;
      blocks.push(`${sel} {\n${decl(seasons[s].vars)}\n}`);
    }
    return blocks.join('\n');
  };

  const banner = '由 docs/主题/主题色.csv、主题参数.csv 生成（node hub/build/gen-theme.js），勿手改';
  fs.writeFileSync(path.join(OUT, 'theme.css'), `/* ${banner} */\n${cssFor(':root')}\n`);
  const data = { order, seasons, params: P, hostCss: cssFor(':host') };
  fs.writeFileSync(path.join(OUT, 'theme.js'),
    `// ${banner}\n// 给注入网页的卡片（Shadow DOM）和分享图（canvas）用：FocusTheme.hostCss、FocusTheme.colors(季节)\n` +
    `(function (root) {\n  const T = ${JSON.stringify(data, null, 2).replace(/\n/g, '\n  ')};\n` +
    `  T.colors = s => (T.seasons[s] || T.seasons[T.order[0]]).vars;\n` +
    `  T.pick = s => (T.seasons[s] ? s : T.order[0]);\n` +
    `  root.FocusTheme = T;\n  if (typeof module !== 'undefined' && module.exports) module.exports = T;\n` +
    `})(typeof globalThis !== 'undefined' ? globalThis : this);\n`);
  return { order, tokens: Object.keys(seasons[order[0]].vars).length, params: Object.keys(P).length };
}

if (require.main === module) {
  const r = build();
  console.log(`已生成 extension/theme.css、extension/theme.js：${r.order.length} 套配色（${r.order.join('、')}），${r.tokens} 个颜色令牌，${r.params} 个参数`);
}
module.exports = { build, parseCsv };
