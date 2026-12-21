// v4.6.7 重构验收：顶栏 tab 映射表 + 深渊交互（触手/凝视）——假 document 即可驱动。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAB_BUTTONS, bindTabButtons } from '../src/ui/tabButtons.js';

test('v4.6.7 tab 映射表覆盖全部面板且无重复（v5.4.1：晋升并入档案，旧 #tab-prestige 移除）', () => {
  assert.equal(TAB_BUTTONS.length, 15);
  assert.equal(new Set(TAB_BUTTONS).size, 15);
  assert.ok(TAB_BUTTONS.includes('archive'), 'v5.2.17：档案大模块已登记');
  assert.ok(!TAB_BUTTONS.includes('offline'), 'v5.1.11：offline 页签已下线');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of TAB_BUTTONS) assert.ok(html.includes(`id="btn-${id}"`), `index.html 缺按钮 ${id}`);
  for (const id of TAB_BUTTONS) {
    if (id === 'prestige') continue; // v5.4.1：晋升面板改为档案内的 #prestige-panel，不再有独立 #tab-prestige
    assert.ok(html.includes(`id="tab-${id}"`), `index.html 缺面板 ${id}`);
  }
  assert.ok(!html.includes('id="tab-prestige"'), '旧独立晋升面板已移除');
  const prestige = readFileSync(new URL('../src/modules/prestige.js', import.meta.url), 'utf8');
  assert.match(prestige, /data-prg-pane="prestige"[\s\S]*?id="prestige-panel"/, '晋升面板归入档案晋升子页');
});

test('v4.6.7 bindTabButtons：按钮存在才绑定，点击切到对应 tab', () => {
  const clicked = [];
  const nodes = Object.fromEntries(['pets', 'mirror'].map(id => ['btn-' + id, { addEventListener: (_t, fn) => (nodes['btn-' + id].fn = fn), fn: null }]));
  globalThis.document = { getElementById: id => nodes[id] || null };
  bindTabButtons(id => clicked.push(id));
  nodes['btn-pets'].fn(); nodes['btn-mirror'].fn();
  assert.deepEqual(clicked, ['pets', 'mirror']);
});

test('v4.6.7 深渊交互：5 秒内 5 次触手点击扣 1% EP 并解锁成就', async () => {
  const { bindAbyssInteract } = await import('../src/ui/abyssInteract.js');
  const nodes = {
    'tentacle-tap-zone': { addEventListener: (_t, fn) => (nodes['tentacle-tap-zone'].fn = fn) },
    'tentacle-deco': { classList: { add: () => {}, remove: () => {} }, offsetWidth: 1 },
  };
  globalThis.document = {
    getElementById: id => nodes[id] || null,
    querySelector: () => null,
    addEventListener: (_t, fn) => { nodes.doc = fn; }, // v4.6.26：document 级委托（触手本体命中）
  };
  globalThis.window = { setTimeout: () => 0, clearTimeout: () => {} };
  const S = { ep: 100000, achievements: {} };
  const logs = [], toasts = [];
  const dirty = {};
  bindAbyssInteract({
    S, dirty, save: () => {}, fmt: n => String(Math.round(n)),
    log: (m, k) => logs.push([m, k]), toast: m => toasts.push(m),
    setGazeInteract: () => {},
    // 模块内部直接用了 global setTimeout/clearTimeout，这里挂到全局
  });
  globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {};
  // v4.6.26 反馈①：命中判定改为「事件目标在触手臂内」（closest('.td-arm')）——
  //   夹具的事件对象带 closest 返回触手臂，等价于点在触手本体上。
  const armTarget = { closest: sel => sel === '.td-arm' ? ({}) : null };
  for (let i = 0; i < 5; i++) nodes['tentacle-tap-zone'].fn({ target: armTarget });
  assert.equal(S.ep, 99000, '扣 1%');
  assert.equal(logs.length, 0, '手动点击不写系统日志');
  assert.match(toasts[0], /深渊连击/);
  assert.equal(dirty.achievements, true);
});

test('v4.6.27 触手 SVG 子节点可通过 composedPath 命中', async () => {
  const { bindAbyssInteract } = await import('../src/ui/abyssInteract.js');
  const arm = { classList: { contains: name => name === 'td-arm' }, offsetParent: {}, getClientRects: () => [{}] };
  const nodes = {
    'tentacle-tap-zone': { addEventListener: (_t, fn) => (nodes['tentacle-tap-zone'].fn = fn) },
    'tentacle-deco': { classList: { add: () => {}, remove: () => {} }, offsetWidth: 1 },
  };
  globalThis.document = { getElementById: id => nodes[id] || null, addEventListener: (_t, fn) => { nodes.doc = fn; } };
  globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {};
  const S = { ep: 100000, achievements: {} };
  bindAbyssInteract({ S, dirty: {}, save: () => {}, fmt: n => String(n), log: () => {}, toast: () => {}, setGazeInteract: () => {} });
  const svgPart = { closest: undefined };
  for (let i = 0; i < 5; i++) nodes.doc({ target: svgPart, composedPath: () => [svgPart, arm] });
  assert.equal(S.ep, 99000, 'SVG 内部子节点同样应触发触手连击');
});

test('v4.6.26 触手交互只在触手本体上：目标不在 .td-arm 内不计数', async () => {
  const { bindAbyssInteract } = await import('../src/ui/abyssInteract.js');
  const nodes = {
    'tentacle-tap-zone': { addEventListener: (_t, fn) => (nodes['tentacle-tap-zone'].fn = fn) },
    'tentacle-deco': { classList: { add: () => {}, remove: () => {} }, offsetWidth: 1 },
  };
  globalThis.document = {
    getElementById: id => nodes[id] || null,
    querySelector: () => null,
    addEventListener: (_t, fn) => { nodes.doc = fn; },
  };
  globalThis.window = { setTimeout: () => 0, clearTimeout: () => {} };
  globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {};
  const S = { ep: 100000, achievements: {} };
  bindAbyssInteract({ S, dirty: {}, save: () => {}, fmt: n => String(n), log: () => {}, toast: () => {}, setGazeInteract: () => {} });
  // 点在条带空白处（非触手臂）：5 次也不应触发连击（走 document 委托路径）
  for (let i = 0; i < 5; i++) nodes.doc({ target: { closest: () => null } });
  assert.equal(S.ep, 100000, '空白区点击不应扣 EP');
});
