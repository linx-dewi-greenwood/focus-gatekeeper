// 0 观察档：不弹任何卡片，按顺序记下每段在哪个窗口 / 网站、待了多久，结束时写进统计
// 运行：npm test
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { createCore } = require('../src/core');
const E = require('../../extension/engine.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-observe-'));
  const cards = [];
  const core = createCore({
    statePath: path.join(dir, 'state.json'),
    port: 47397,
    log: () => {},
    activate: async () => true,
    ui: { showCard: card => { cards.push(card); return true; }, pushState: () => {} }
  });
  const win = (app, hwnd) => core.onForeground({ app, hwnd, pid: hwnd, title: 'x' });
  const S = () => core.engine.getState();

  // 模拟浏览器扩展：当前标签页是 github.com
  const ext = new WebSocket('ws://127.0.0.1:47397', { origin: 'chrome-extension://abc' });
  ext.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.type === 'cmd') ext.send(JSON.stringify({ type: 'reply', id: m.id, result: m.cmd === 'activeTab' ? { kind: 'tab', tabId: 5, host: 'github.com', url: 'https://github.com/' } : true }));
  });
  await new Promise(r => ext.on('open', r));
  ext.send(JSON.stringify({ type: 'hello', role: 'browser', browser: 'chrome', version: 'test' }));
  await sleep(80);
  let seq = 0;
  const rpc = (method, ...args) => new Promise(resolve => {
    const id = ++seq;
    const on = raw => { const m = JSON.parse(raw); if (m.type === 'reply' && m.id === id) { ext.off('message', on); resolve(m.result); } };
    ext.on('message', on);
    ext.send(JSON.stringify({ type: 'rpc', id, method, args }));
  });

  await step('开始 0 档的一件事：带上空的轨迹', async () => {
    win('code', 1);
    await sleep(800);
    const r = await core.handleUi({ type: 'startFocus', form: { title: '随便看看', timeboxMin: 1, level: 0 } });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepStrictEqual((await S()).focus.trail, []);
  });

  await step('切窗口、切网页都记一段，不弹任何卡片', async () => {
    win('QQ.exe', 2); await sleep(800);
    win('explorer', 3); await sleep(800);           // 桌面也算一段
    win('chrome', 4); await sleep(900);             // 浏览器：取当前标签页的网站
    await rpc('observe', { kind: 'tab', tabId: 6, host: 'bilibili.com', url: 'https://bilibili.com/' });
    await rpc('observe', { kind: 'tab', tabId: 6, host: 'bilibili.com', url: 'https://bilibili.com/v' }); // 同一网站连着：不重复记
    win('QQ.exe', 2); await sleep(800);             // 第二次去 QQ 照样记
    const t = (await S()).focus.trail.map(x => x.n);
    assert.deepStrictEqual(t, ['qq', 'explorer', 'github.com', 'bilibili.com', 'qq']);
    assert.strictEqual(cards.length, 0, JSON.stringify(cards));
  });

  await step('时间到也不弹卡', async () => {
    await core.engine.onAlarm('focus');
    assert.strictEqual(cards.length, 0, JSON.stringify(cards));
    assert.ok((await S()).focus, '还在记录');
  });

  await step('结束时汇总写进统计：窗口数、网页数、每段停留', async () => {
    const r = await core.handleUi({ type: 'focusAction', action: 'done', quiet: true });
    assert.ok(r.ok, JSON.stringify(r));
    const rec = core.readStats().at(-1);
    assert.strictEqual(rec.level, 0);
    assert.strictEqual(rec.trail.length, 5);
    assert.ok(rec.trail.every(x => typeof x.d === 'number' && x.d >= 0));
    assert.strictEqual(rec.observe.windows, 2);   // qq、explorer
    assert.strictEqual(rec.observe.sites, 2);     // github.com、bilibili.com
    assert.strictEqual(rec.observe.pages, 2);     // 标签页 5、6
    assert.strictEqual(rec.observe.top.find(x => x.n === 'qq').visits, 2);
    const s = await S();
    assert.ok(!s.history[0].trail, '轨迹不留在状态文件里');
    assert.ok(s.history[0].observe, '汇总留着');
  });

  await step('1 档照旧：不记轨迹，离开当前线照样提问', async () => {
    win('code', 1); await sleep(800);
    await core.handleUi({ type: 'startFocus', form: { title: '写代码', timeboxMin: 30, level: 1 } });
    assert.strictEqual((await S()).focus.trail, undefined);
    win('QQ.exe', 2); await sleep(900);
    assert.strictEqual(cards.at(-1)?.kind, 'switch');
  });

  await step('轨迹工具函数', async () => {
    const t = E.closeTrail([{ k: 'app', n: 'a', s: 0 }, { k: 'tab', n: 'b.com', s: 10 }], 25);
    assert.deepStrictEqual(t.map(x => x.d), [10, 15]);
  });

  ext.close();
  core.close();
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  process.exit(process.exitCode || 0);
})();
