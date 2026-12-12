// 档位差异：登记岔路按档位问多少；0 观察档的去向（停留时长）
// 运行：npm test
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createCore } = require('../src/core');
const E = require('../../extension/engine.js');

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}
let port = 47380;
function mk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-levels-'));
  const cards = [];
  const core = createCore({ statePath: path.join(dir, 'state.json'), port: port++, log: () => {}, activate: async () => true,
    ui: { showCard: c => { cards.push(c); return true; }, pushState: () => {} } });
  return { core, cards };
}

(async () => {
  await step('缺省值：1 档只给名称也能开始（紧急不重要、5 分钟），原因按名称猜', () => {
    const f = E.detourDefaults(1, { title: '回微信消息' });
    assert.strictEqual(f.urgent, true); assert.strictEqual(f.important, false);
    assert.strictEqual(f.timeboxMin, 5); assert.strictEqual(f.reason, '消息');
    assert.strictEqual(E.detourDefaults(0, {}).title, '神秘突发情况');
    const two = E.detourDefaults(2, { title: '修 bug', timeboxMin: 10 });
    assert.strictEqual(two.urgent, undefined, '2 档必须自己回答紧急 / 重要');
    assert.strictEqual(two.reason, '报错');
    assert.deepStrictEqual(E.detourDefaults(3, { title: 'x' }), { title: 'x' }, '3 档什么都不补');
  });

  await step('1 档登记：只填名称就开始岔路', async () => {
    const { core } = mk();
    await core.handleUi({ type: 'startFocus', form: { title: '写报告', timeboxMin: 50, level: 1 } });
    const r = await core.handleUi({ type: 'registerDetour', form: { title: '回消息' } });
    assert.ok(r.ok && r.started, JSON.stringify(r));
    const d = (await core.engine.getState()).detours[0];
    assert.strictEqual(d.title, '回消息'); assert.strictEqual(d.quadrant, 'UNI'); assert.strictEqual(d.timeboxMin, 5); assert.strictEqual(d.note, '');
    core.close?.();
  });

  await step('1 档什么都没写就回车：岔路叫“神秘突发情况”，灵动岛马上弹出', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-levels-'));
    let peeks = 0;
    const core = createCore({ statePath: path.join(dir, 'state.json'), port: port++, log: () => {}, activate: async () => true,
      ui: { showCard: () => true, pushState: () => {}, peek: () => { peeks++; } } });
    await core.handleUi({ type: 'startFocus', form: { title: '写报告', timeboxMin: 50, level: 1 } });
    const r = await core.handleUi({ type: 'registerDetour', form: { title: '' } });
    assert.ok(r.ok && r.started);
    assert.strictEqual((await core.engine.getState()).detours[0].title, '神秘突发情况');
    assert.strictEqual(peeks, 1, '登记完马上让灵动岛弹出');
    core.close?.();
  });

  await step('2 档登记：没回答紧急 / 重要时拒绝；3 档同样', async () => {
    const { core } = mk();
    await core.handleUi({ type: 'startFocus', form: { title: '写报告', timeboxMin: 50, level: 2 } });
    assert.ok((await core.handleUi({ type: 'registerDetour', form: { title: '回消息' } })).error);
    const r = await core.handleUi({ type: 'registerDetour', form: { title: '回消息', urgent: true, important: true, timeboxMin: 10 } });
    assert.ok(r.ok); assert.strictEqual((await core.engine.getState()).detours[0].timeboxMin, 10);
    core.close?.();
  });

  await step('0 档“我被打断了”：不弹表，直接记一条“神秘突发情况”', async () => {
    const { core, cards } = mk();
    await core.handleUi({ type: 'startFocus', form: { title: '随便看看', timeboxMin: 30, level: 0 } });
    const r = await core.handleUi({ type: 'openDetourForm' });
    assert.ok(r.ok && r.started, JSON.stringify(r));
    assert.ok(!cards.some(c => c.kind === 'detour-form'), '不该弹登记表');
    assert.strictEqual((await core.engine.getState()).detours[0].title, '神秘突发情况');
    core.close?.();
  });

  await step('去向：岔路中 / 暂停中的段不计，主线网站标出来', () => {
    const trail = E.closeTrail([
      { k: 'tab', n: 'docs.google.com', s: 0 }, { k: 'app', n: 'wechat', s: 100 }, { k: 'gap', n: '', s: 160 }, { k: 'tab', n: 'github.com', s: 400 }
    ], 500);
    const o = E.observeSummary(trail, [], { sites: ['google.com'], apps: [] });
    const by = Object.fromEntries(o.top.map(e => [e.n, e]));
    assert.strictEqual(by['docs.google.com'].sec, 100); assert.strictEqual(by['docs.google.com'].main, true);
    assert.strictEqual(by.wechat.sec, 60); assert.strictEqual(by.wechat.main, false);
    assert.strictEqual(by['github.com'].sec, 100);
    assert.ok(!o.top.some(e => e.k === 'gap'), '空白段不进汇总');
  });

  await step('去向汇总：多条记录合并，前 8 个 + 其他，主线占比', () => {
    const a = Array.from({ length: 10 }, (_, i) => ({ k: 'tab', n: 's' + i + '.com', sec: (10 - i) * 10, main: i === 0 }));
    const d = E.dwellSummary([a, [{ k: 'tab', n: 's0.com', sec: 50, main: true }]]);
    assert.strictEqual(d.rows.length, 9); assert.strictEqual(d.rows[0].n, 's0.com'); assert.strictEqual(d.rows[0].sec, 150);
    assert.ok(d.rows[8].other); assert.strictEqual(d.rows[8].sec, 20 + 10);
    assert.strictEqual(d.total, 600); assert.strictEqual(d.mainPct, 25);
  });

  await step('0 档做完：统计记录带 dwell（域名 / 应用名 + 秒数），小结这一轮带去向', async () => {
    const { core } = mk();
    await core.handleUi({ type: 'startFocus', form: { title: '看看去了哪', timeboxMin: 30, level: 0, sites: 'github.com' } });
    await core.engine.observe({ kind: 'tab', tabId: 1, host: 'github.com', url: 'https://github.com/x' });
    await new Promise(r => setTimeout(r, 1100));
    await core.engine.observe({ kind: 'app', app: 'wechat' });
    await new Promise(r => setTimeout(r, 1100));
    const fin = await core.engine.focusAction('done');
    assert.ok(fin.ok, JSON.stringify(fin));
    const rec = E.finishRecord(fin.summary);
    assert.ok(Array.isArray(rec.dwell) && rec.dwell.length >= 2, JSON.stringify(rec.dwell));
    const g = rec.dwell.find(x => x.k === 'github.com');
    assert.strictEqual(g.t, 'site'); assert.strictEqual(g.main, true); assert.ok(g.s >= 1);
    assert.ok(!JSON.stringify(rec.dwell).includes('/x'), '不记网址路径');
    const round = E.roundOf((await core.engine.getState()).history, 0, Date.now());
    assert.strictEqual(round.observeOnly, true); assert.ok(round.dwell.total >= 1);
    core.close?.();
  });

  await step('0 档岔路中切窗口：记成空白段，不算进去向', async () => {
    const { core } = mk();
    await core.handleUi({ type: 'startFocus', form: { title: '看看', timeboxMin: 30, level: 0 } });
    await core.engine.observe({ kind: 'tab', tabId: 1, host: 'github.com', url: 'https://github.com/' });
    await core.handleUi({ type: 'openDetourForm' });
    await core.engine.observe({ kind: 'app', app: 'wechat' });
    const t = (await core.engine.getState()).focus.trail;
    assert.deepStrictEqual(t.map(x => x.k), ['tab', 'gap'], JSON.stringify(t));
    core.close?.();
  });

  await step('开始一件事统一成一个信号：新开始、做完接着开始下一件、拆出来接着做，都让推给窗口的状态出现一次“刚开始”', async () => {
    const O = require('../../extension/opening.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-start-'));
    const pushed = [];
    const core = createCore({ statePath: path.join(dir, 'state.json'), port: port++, log: () => {}, activate: async () => true,
      ui: { showCard: () => true, pushState: st => pushed.push(JSON.parse(JSON.stringify(st))) } });
    const starts = () => { let n = 0, prev = null; for (const st of pushed) { if (O.focusStarted(prev, st)) n++; prev = st; } return n; };
    await core.handleUi({ type: 'startFocus', form: { title: '第一件', timeboxMin: 25, level: 1 } });
    await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(starts(), 1, '从中控 / 扩展 / 清单开始');
    await core.handleUi({ type: 'focusAction', action: 'done' });
    await core.handleUi({ type: 'startFocus', form: { title: '第二件', timeboxMin: 25, level: 0 } });
    await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(starts(), 2, '小结卡里“开始下一件”');
    await core.handleUi({ type: 'focusAction', action: 'split', title: '第二件剩下的', quiet: true });
    await core.handleUi({ type: 'startFocus', form: { title: '第二件剩下的', timeboxMin: 25, level: 0 } });
    await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(starts(), 3, '收尾卡“拆出来接着做”');
    assert.strictEqual(O.afterStart((await core.engine.getState()).focus.level, false).island, false, '0 档不弹灵动岛');
    assert.strictEqual(O.focusStarted(undefined, pushed.at(-1)), false, '第一次读到状态不算开始');
    core.close?.();
  });

  console.log(`\n${passed} passed`);
  process.exit(process.exitCode || 0);
})();
