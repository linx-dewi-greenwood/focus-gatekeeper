// 任意 Chromium 系浏览器：扩展只会报“我是 chrome”，中控按连接端口查出真正的进程名（这里用假的 identifyPeer 代替 netstat）
// 运行：npm test
const assert = require('assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const { createCore } = require('../src/core');
const { normalizeRoot } = require('../src/native-host');
const { exeFromCommand } = require('../src/browsers');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0;
async function step(name, fn) {
  try { await fn(); passed++; console.log('PASS', name); }
  catch (e) { console.log('FAIL', name, '\n  ', e.message); process.exitCode = 1; }
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'focus-browsers-'));
  const cards = [];
  const peers = new Map(); // 本地端口 → 假装查到的进程名
  const core = createCore({
    statePath: path.join(dir, 'state.json'),
    port: 47398,
    log: () => {},
    activate: async () => true,
    identifyPeer: async port => peers.get(port) || null,
    ui: { showCard: card => { cards.push(card); return true; }, pushState: () => {} }
  });
  async function connect(proc) {
    const ws = new WebSocket('ws://127.0.0.1:47398', { origin: 'chrome-extension://abc' });
    ws.on('message', raw => {
      const m = JSON.parse(raw);
      if (m.type === 'cmd') ws.send(JSON.stringify({ type: 'reply', id: m.id, result: m.cmd === 'activeTab' ? { kind: 'tab', tabId: 1, host: 'overleaf.com', url: 'https://overleaf.com/' } : true }));
    });
    await new Promise(r => ws.on('open', r));
    peers.set(ws._socket.localPort, proc);
    ws.send(JSON.stringify({ type: 'hello', role: 'browser', browser: 'chrome', version: 'test' }));
    await sleep(80);
    return ws;
  }

  const a = await connect('360chrome');
  await step('扩展报 chrome，中控认出是 360 极速浏览器', async () => {
    assert.deepStrictEqual(core.status().browsers, ['360chrome']);
  });

  await step('Chrome 和 360 同时连上，不会因为都报 chrome 而互相踢掉', async () => {
    const b = await connect('chrome');
    assert.deepStrictEqual(core.status().browsers.sort(), ['360chrome', 'chrome']);
    assert.strictEqual(a.readyState, WebSocket.OPEN);
    b.close();
    await sleep(50);
  });

  await step('切到 360 窗口时交给扩展按网站判断，不弹“切换到 360chrome”的应用卡', async () => {
    core.onForeground({ app: 'code', hwnd: 1, pid: 1, title: 'x' });
    await sleep(30);
    const r = await core.handleUi({ type: 'startFocus', form: { title: '写代码', timeboxMin: 30, level: 2 } });
    assert.ok(r.ok);
    const before = cards.length;
    core.onForeground({ app: '360chrome.exe', hwnd: 2, pid: 2, title: '新标签页' });
    await sleep(900);
    assert.strictEqual(cards.length, before, JSON.stringify(cards.at(-1)));
  });

  await step('注册表位置：接受注册表编辑器地址栏的写法，拒绝 HKLM', async () => {
    assert.strictEqual(normalizeRoot('计算机\\HKEY_CURRENT_USER\\Software\\Vivaldi'), 'HKCU\\Software\\Vivaldi\\NativeMessagingHosts');
    assert.strictEqual(normalizeRoot('HKCU/Software/X/NativeMessagingHosts/com.focus_gatekeeper.hub'), 'HKCU\\Software\\X\\NativeMessagingHosts');
    assert.strictEqual(normalizeRoot('HKLM\\Software\\X'), null);
  });

  await step('从“打开方式”命令里取出程序路径', async () => {
    assert.strictEqual(exeFromCommand('"C:\\Program Files\\Q\\QQBrowser.exe" -- "%1"'), 'C:\\Program Files\\Q\\QQBrowser.exe');
    assert.strictEqual(exeFromCommand('C:\\Program Files\\Internet Explorer\\iexplore.exe'), 'C:\\Program Files\\Internet Explorer\\iexplore.exe');
  });

  a.close();
  core.close();
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  process.exit(process.exitCode || 0);
})();
