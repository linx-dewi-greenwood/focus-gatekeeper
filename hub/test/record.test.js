// 长期统计记录里的 from（这件事从哪来）和 branches（每条岔路的时间和结局）。
// 直接用规则引擎和一个假的 io，用假时钟控制分钟数。运行：npm test
const assert = require('assert');
const E = require('../../extension/engine.js');

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.stack); process.exitCode = 1; }
}

(async () => {
  let t = Date.UTC(2026, 11, 9, 6, 0);
  const realNow = Date.now;
  Date.now = () => t;
  const min = m => { t += m * 60000; };

  let state = null;
  const records = [];
  const engine = E.createEngine({
    load: async () => state, save: async s => { state = JSON.parse(JSON.stringify(s)); },
    schedule: () => {}, clear: () => {}, show: async () => true, switchTo: async () => true,
    onFinish: rec => records.push(rec)
  });
  const S = () => engine.getState();
  const yes = { urgent: true, important: true };

  await step('岔路记下第几分钟分出去、做了几分钟、结局', async () => {
    await engine.startFocus({ title: '写报告', timeboxMin: 50, level: 1 });
    min(10);
    await engine.registerDetour({ ...yes, title: '回消息' });
    min(4);
    await engine.endDetour('done');
    min(6);
    await engine.registerDetour({ urgent: false, important: true, title: '查个资料' }); // 不紧急：直接搁置
    min(5);
    await engine.registerDetour({ urgent: true, important: false, title: '修网络' });
    min(3);
    await engine.focusAction('split', '写报告第 2 节', { quiet: true }); // 收尾时还开着的岔路会被搁置
    const r = records.at(-1);
    assert.strictEqual(r.from, undefined);
    assert.deepStrictEqual(r.branches.map(b => [b.at, b.min, b.end, b.q]), [
      [10, 4, 'done', 'IU'], [20, 0, 'parked', 'INU'], [25, 3, 'parked', 'UNI']
    ]);
  });

  await step('拆分出的下一件 → from.via = split', async () => {
    const s = await S();
    const next = s.nextUp.find(x => x.title === '写报告第 2 节');
    await engine.startFocus({ title: next.title, nextUpId: next.id, timeboxMin: 25 });
    min(20);
    await engine.focusAction('done', null, { quiet: true });
    const r = records.at(-1);
    assert.deepStrictEqual(r.from, { id: records[0].id, via: 'split' });
  });

  await step('捡回搁置的岔路 → from.via = detour，指向当初那条岔路', async () => {
    const s = await S();
    const p = s.parked.find(x => x.title === '查个资料');
    const n = await engine.listAction({ list: 'parked', id: p.id, action: 'toNext' });
    await engine.startFocus({ title: n.item.title, nextUpId: n.item.id, timeboxMin: 25 });
    min(15);
    await engine.focusAction('done', null, { quiet: true });
    const r = records.at(-1);
    const parent = records[0];
    assert.strictEqual(r.from.via, 'detour');
    assert.strictEqual(r.from.id, parent.id);
    assert.ok(parent.branches.some(b => b.id === r.from.branch && b.end === 'parked'));
  });

  await step('岔路做完后选“作为下一件” → 结局 promoted，下一件 from.via = detour', async () => {
    await engine.startFocus({ title: '整理笔记', timeboxMin: 30 });
    min(5);
    await engine.registerDetour({ ...yes, title: '顺手改个脚本' });
    min(8);
    await engine.endDetour('promoted');
    min(2);
    await engine.focusAction('done', null, { quiet: true });
    const mainRec = records.at(-1);
    assert.deepStrictEqual(mainRec.branches.map(b => [b.at, b.min, b.end]), [[5, 8, 'promoted']]);
    const n = (await S()).nextUp.find(x => x.title === '顺手改个脚本');
    assert.deepStrictEqual(n.from, { id: mainRec.id, via: 'detour', branch: mainRec.branches[0].id });
  });

  await step('岔路顶替主线 → 新主线 from.via = swap；恢复的原主线沿用原 id，岔路分钟数接着算', async () => {
    state.nextUp = [];
    await engine.startFocus({ title: '准备面试', timeboxMin: 30 });
    min(12);
    await engine.registerDetour({ ...yes, title: '紧急改简历', timeboxMin: 60 });
    min(18); // 主线时间到，岔路重要且紧急 → 置换
    await engine.onAlarm('focus');
    let s = await S();
    assert.strictEqual(s.focus.title, '紧急改简历');
    const oldId = s.suspended.at(-1).id;
    assert.deepStrictEqual(s.focus.from, { id: oldId, via: 'swap', branch: s.suspended.at(-1).branches[0].id });
    min(25);
    await engine.focusAction('done', null, { quiet: true });
    const swapRec = records.at(-1);
    assert.strictEqual(swapRec.from.via, 'swap');

    await engine.restore(15);
    s = await S();
    assert.strictEqual(s.focus.id, oldId);
    min(4);
    await engine.registerDetour({ ...yes, title: '回个电话' });
    min(2);
    await engine.endDetour('done');
    await engine.focusAction('done', null, { quiet: true });
    const back = records.at(-1);
    assert.strictEqual(back.id, oldId);
    assert.strictEqual(back.priorMin, 30);
    assert.deepStrictEqual(back.branches.map(b => [b.at, b.min, b.end]), [[12, 18, 'swap'], [34, 2, 'done']]);
  });

  await step('旧记录（没有这两个字段）照样能转成统计记录', async () => {
    const r = E.finishRecord({ focusId: 'x', title: '旧', outcome: 'done', startedAt: 1, endedAt: 2, plannedMin: 25, usedMin: 20, stats: { detours: 2 } });
    assert.strictEqual(r.from, undefined);
    assert.deepStrictEqual(r.branches, []);
    assert.strictEqual(r.detours, 2);
  });

  Date.now = realNow;
  console.log(`\n${passed} passed`);
})();
