// 渐进组件排布：不重叠、主线不动、只共用 1px 边线
const assert = require('assert');
const { overlap, resolve } = require('../../extension/layout.js');
let passed = 0;
const step = (name, fn) => { fn(); passed++; console.log('✓', name); };
const box = (id, x, y, w, h) => ({ id, x, y, w, h });
const noOverlap = (rects, pos) => {
  const r = rects.map(b => ({ ...b, x: pos[b.id][0], y: pos[b.id][1] }));
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) assert.ok(!overlap(r[i], r[j]), `${r[i].id} 和 ${r[j].id} 重叠`);
};

step('共用一条 1px 边线不算重叠，多 1px 才算', () => {
  assert.ok(!overlap(box('a', 0, 0, 100, 100), box('b', 99, 0, 100, 100)));
  assert.ok(overlap(box('a', 0, 0, 100, 100), box('b', 98, 0, 100, 100)));
});
step('主线展开变高后压住下面的纹章：纹章往下让，主线不动、x 不变', () => {
  const rects = [box('main', 8, 8, 600, 580), box('emb', 8, 545, 480, 430)];
  const pos = resolve(rects);
  assert.deepStrictEqual(pos.main, [8, 8]);
  assert.deepStrictEqual(pos.emb, [8, 8 + 580 - 1]);
  noOverlap(rects, pos);
});
step('三块竖着叠在一起（存下的旧坐标）：依次往下排开，首尾相接', () => {
  const rects = [box('main', 8, 8, 400, 300), box('stack', 407, 8, 390, 120), box('later', 407, 60, 390, 120), box('rules', 407, 90, 390, 150)];
  const pos = resolve(rects);
  assert.deepStrictEqual(pos.stack, [407, 8]);
  assert.deepStrictEqual(pos.later, [407, 127]);
  assert.deepStrictEqual(pos.rules, [407, 246]);
  noOverlap(rects, pos);
});
step('挪下去以后又碰到别的块：继续往下，直到没有重叠', () => {
  const rects = [box('main', 0, 0, 300, 200), box('a', 0, 250, 300, 100), box('b', 0, 150, 300, 150)];
  noOverlap(rects, resolve(rects));
});
console.log(`\n${passed} passed`);
