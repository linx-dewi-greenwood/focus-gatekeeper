// 季节色：主题表 → theme.css / theme.js，以及中控保存所选季节
// 运行：npm test
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { build, parseCsv } = require('../build/gen-theme.js');
const { createCore } = require('../src/core');
const E = require('../../extension/engine.js');

let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}

(async () => {
  await step('CSV 解析：BOM、引号里的逗号和双引号', () => {
    const rows = parseCsv('\uFEFFa,b\r\nx,"1, ""2"""\n');
    assert.deepStrictEqual(rows, [['a', 'b'], ['x', '1, "2"']]);
  });

  await step('生成的 theme.js 和引擎的季节列表一致，每季令牌齐全', () => {
    const r = build();
    delete require.cache[require.resolve('../../extension/theme.js')];
    const T = require('../../extension/theme.js');
    assert.deepStrictEqual(T.order, E.SEASONS);
    assert.deepStrictEqual(r.order, E.SEASONS);
    const keys = Object.keys(T.seasons.s1.vars);
    for (const s of T.order) assert.deepStrictEqual(Object.keys(T.seasons[s].vars), keys, s + ' 的令牌和 s1 不一样');
    assert.strictEqual(T.seasons.s3.name, '雾紫');
    assert.deepStrictEqual(T.order.map(x => T.seasons[x].name), ['纯白', '纯黑', '红黑白', '墨绿黑', '黑白荧光绿', '纹样', '赤青撞墨', '雾紫']);
    assert.deepStrictEqual(T.order.map(x => T.seasons[x].group), [...Array(5).fill('基础色'), ...Array(3).fill('季节色')]);
    for (const x of T.order) assert.ok(!/第.季/.test(T.seasons[x].nameLong), x + ' 的全名里不再有“第几季”');
    assert.strictEqual(T.colors('b5')['on-acc'], '#111111', '荧光绿上一律黑字');
    assert.strictEqual(T.pick('不存在'), 'b1', '未知配色退回纯白');
    assert.ok(T.hostCss.startsWith(':host {'));
    const css = fs.readFileSync(path.join(__dirname, '../../extension/theme.css'), 'utf8');
    assert.ok(css.includes('[data-season="s2"]') && css.includes('勿手改'));
  });

  await step('面板点击只认面板里的按钮：<html> 上的 data-season 不能被当成“换配色”（否则点自定义分钟框会整页重画、输不进字）', () => {
    const js = fs.readFileSync(path.join(__dirname, '../../extension/popup.js'), 'utf8');
    const sel = js.match(/let t = e\.target\.closest\('([^']+)'\)/);
    assert.ok(sel, '找到点击选择器');
    assert.ok(!/(^|,)\[data-season\]/.test(sel[1]), '换配色只认 .sw[data-season]');
    assert.ok(js.includes('if (t && !app.contains(t)) t = null;'), '面板以外的元素不算按钮');
  });

  await step('专注页标题栏也有“专注 / 回顾”切换；换视图时收起 ⋯ 菜单', () => {
    const js = fs.readFileSync(path.join(__dirname, '../../extension/popup.js'), 'utf8');
    assert.ok(/data-view=\\?"review\\?">回顾<\/button><\/span><button class=\\?"ib\\?" data-act=\\?"menu/.test(js), '主线组件标题栏里有切换');
    const sp = js.slice(js.indexOf('function setPreset'), js.indexOf('function setPreset') + 300);
    assert.ok(sp.includes('menuOpen = false'), 'setPreset 收起菜单');
    assert.ok(js.includes("e.key === 'Escape' && (menuOpen"), 'Esc 收起菜单');
    const css = fs.readFileSync(path.join(__dirname, '../../extension/popup.css'), 'utf8');
    assert.ok(/\.embw canvas \{[^}]*align-self: flex-start;[^}]*aspect-ratio: 1;/.test(css), '回顾页纹章不被 flex 拉高');
  });

  await step('setSeason：保存到状态里，非法值被拒绝', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-theme-'));
    const core = createCore({
      statePath: path.join(dir, 'state.json'), port: 47398, log: () => {},
      activate: async () => true, ui: { showCard: () => true, pushState: () => {} }
    });
    assert.strictEqual((await core.engine.getState()).season, 'b1', '新用户默认纯白');
    for (const x of E.SEASONS) assert.deepStrictEqual(await core.engine.setSeason({ season: x }), { ok: true, season: x });
    assert.deepStrictEqual(await core.engine.setSeason({ season: 's3' }), { ok: true, season: 's3' });
    assert.strictEqual((await core.engine.getState()).season, 's3');
    assert.ok((await core.engine.setSeason({ season: 'x' })).error);
    assert.strictEqual((await core.engine.getState()).season, 's3');
    assert.ok((await core.engine.setSeason({ season: 'b6' })).error);
    core.close?.();
    // 老用户已经选过的配色重启后保留
    const core2 = createCore({ statePath: path.join(dir, 'state.json'), port: 47399, log: () => {}, activate: async () => true, ui: { showCard: () => true, pushState: () => {} } });
    assert.strictEqual((await core2.engine.getState()).season, 's3');
    core2.close?.();
  });

  await step('setLayout：简化视图是合法视图，组件顺序存在各自预设下，非法值被拒绝', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-layout-'));
    const core = createCore({
      statePath: path.join(dir, 'state.json'), port: 47397, log: () => {},
      activate: async () => true, ui: { showCard: () => true, pushState: () => {} }
    });
    assert.ok((await core.engine.setLayout({ preset: 'simple' })).ok);
    assert.strictEqual((await core.engine.getState()).layout.preset, 'simple');
    assert.ok((await core.engine.setLayout({ preset: 'review', order: ['emb', 'week'] })).ok);
    const L = (await core.engine.getState()).layout;
    assert.strictEqual(L.preset, 'review');
    assert.deepStrictEqual(L.review, ['emb', 'week']);
    assert.ok((await core.engine.setLayout({ preset: 'nope' })).error);
    assert.ok((await core.engine.setLayout({ preset: 'focus', order: ['<script>'] })).error);
    core.close?.();
  });

  await step('渐进组件：解锁判定只看状态，只增不减', () => {
    const base = { focus: null, detours: [], parked: [], later: [], remember: {}, history: [] };
    assert.deepStrictEqual(E.unlockFacts(base), { stack: false, later: false, rules: false, emb: false, week: false, plot: false, where: false });
    const day = i => new Date(2026, 11, 1 + i, 10).getTime();
    const hist = [
      { outcome: 'done', startedAt: day(0), stats: { detours: 4, passes: 1 } },
      { outcome: 'abandon', startedAt: day(1), stats: { detours: 3, passes: 0 } },
      { outcome: 'done', startedAt: day(2), stats: { detours: 3, passes: 0 } }
    ];
    const f = E.unlockFacts({ ...base, history: hist });
    assert.deepStrictEqual(f, { stack: true, later: false, rules: true, emb: true, week: true, plot: true, where: false });
    assert.strictEqual(E.unlockFacts({ ...base, history: hist.slice(0, 2) }).week, false, '2 天不够 3 天');
    assert.strictEqual(E.unlockFacts({ ...base, history: hist.slice(0, 1) }).plot, false, '4 条岔路不够 10 条');
    assert.strictEqual(E.unlockFacts({ ...base, history: [{ outcome: 'abandon', startedAt: day(0), stats: {} }] }).emb, false, '放弃不算完成');
    const s = E.applyUnlocks({ ...base, later: [{ id: 'a' }] }, 123);
    assert.deepStrictEqual(s.unlocked, { later: 123 });
    s.later = [];
    E.applyUnlocks(s, 456);
    assert.strictEqual(s.unlocked.later, 123, '清单清空后不收回');
    const old = E.applyUnlocks({ ...base, later: [{ id: 'a' }], unlocked: { later: 0 } }, 999);
    assert.strictEqual(old.unlocked.later, 0, '老用户推算的 0 不能被改成现在（否则每次都提示新组件）');
  });

  await step('渐进组件：新用户只有新建主线；第一次岔路解锁岔路栈；老用户按历史推算（时间记 0，不提示）', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-unlock-'));
    const statePath = path.join(dir, 'state.json');
    const mk = (port) => createCore({ statePath, port, log: () => {}, activate: async () => true, ui: { showCard: () => true, pushState: () => {} } });
    let core = mk(47396);
    assert.deepStrictEqual((await core.engine.getState()).unlocked, {});
    await core.handleUi({ type: 'startFocus', form: { title: '写报告', timeboxMin: 50, level: 1 } });
    assert.deepStrictEqual((await core.engine.getState()).unlocked, {});
    await core.handleUi({ type: 'registerDetour', form: { reason: '消息', title: '回消息', urgent: true, important: false, timeboxMin: 5 } });
    const u = (await core.engine.getState()).unlocked;
    assert.ok(u.stack > 0, '第一次岔路后解锁岔路栈，并记下时间');
    core.close?.();
    // 老用户：状态里有历史、没有 unlocked
    const old = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    old.focus = null; old.detours = []; delete old.unlocked;
    old.history = [{ outcome: 'done', startedAt: Date.now() - 86400000, stats: { detours: 2 } }];
    fs.writeFileSync(statePath, JSON.stringify(old));
    core = mk(47395);
    const u2 = (await core.engine.getState()).unlocked;
    assert.strictEqual(u2.stack, 0); assert.strictEqual(u2.emb, 0); assert.strictEqual(u2.week, undefined);
    core.close?.();
  });

  await step('setLayout：渐进组件的位置 / 收起 / 展开设置能存，格式不对被拒绝', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-auto-'));
    const core = createCore({ statePath: path.join(dir, 'state.json'), port: 47394, log: () => {}, activate: async () => true, ui: { showCard: () => true, pushState: () => {} } });
    assert.ok((await core.engine.setLayout({ preset: 'auto', auto: { pos: { stack: [407, 8] }, hidden: ['later'], expand: true } })).ok);
    assert.deepStrictEqual((await core.engine.getState()).layout.auto, { pos: { stack: [407, 8] }, hidden: ['later'], expand: true });
    assert.ok((await core.engine.setLayout({ preset: 'auto', auto: { pos: { stack: [-5, 8] } } })).error);
    assert.ok((await core.engine.setLayout({ preset: 'auto', auto: { hidden: ['<x>'] } })).error);
    core.close?.();
  });

  console.log(`\n${passed} passed`);
  process.exit();
})();
