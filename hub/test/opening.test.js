// 今日开场：每天第一次打开中控只给“新建主线”
// 运行：npm test
const assert = require('assert');
const O = require('../../extension/opening.js');
let passed = 0;
function step(name, fn) {
  try { fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}
const idle = { focus: null, detours: [] };
const t = new Date(2026, 11, 12, 9, 30).getTime();
step('按本地日期记天', () => {
  assert.strictEqual(O.dayKey(t), '2026-12-12');
  assert.strictEqual(O.dayKey(new Date(2026, 11, 12, 0, 5).getTime()), '2026-12-12');
});
step('从没打开过：进入开场', () => assert.strictEqual(O.isDayOpening(null, t, idle), true));
step('同一天第二次打开：不进入', () => assert.strictEqual(O.isDayOpening('2026-12-12', t, idle), false));
step('跨天：进入', () => assert.strictEqual(O.isDayOpening('2026-12-11', t, idle), true));
step('有进行中的主线：不进入', () => assert.strictEqual(O.isDayOpening('2026-12-11', t, { focus: { title: 'x' }, detours: [] }), false));
step('有进行中的岔路：不进入', () => assert.strictEqual(O.isDayOpening('2026-12-11', t, { focus: null, detours: [{ title: 'y' }] }), false));
step('开始后：中控总是藏起来；减少动画时不播关机动画；0 档没有灵动岛', () => {
  assert.deepStrictEqual(O.afterStart(1, false), { hide: true, animate: true, island: true });
  assert.deepStrictEqual(O.afterStart(0, false), { hide: true, animate: true, island: false });
  assert.deepStrictEqual(O.afterStart(2, true), { hide: true, animate: false, island: true });
});
console.log(`\n${passed} passed`);
