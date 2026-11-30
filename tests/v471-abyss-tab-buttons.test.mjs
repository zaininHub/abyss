// v4.6.7 重构验收：顶栏 tab 映射表 + 深渊交互（触手/凝视）——假 document 即可驱动。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAB_BUTTONS, bindTabButtons } from '../src/ui/tabButtons.js';

test('v4.6.7 tab 映射表覆盖全部 16 个面板且无重复', () => {
  assert.equal(TAB_BUTTONS.length, 16);
  assert.equal(new Set(TAB_BUTTONS).size, 16);
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of TAB_BUTTONS) assert.ok(html.includes(`id="btn-${id}"`), `index.html 缺按钮 ${id}`);
  for (const id of TAB_BUTTONS) assert.ok(html.includes(`id="tab-${id}"`), `index.html 缺面板 ${id}`);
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
  };
  globalThis.window = { setTimeout: () => 0, clearTimeout: () => {} };
  const S = { ep: 100000, achievements: {} };
  const unlocked = [], logs = [], toasts = [];
  const dirty = {};
  bindAbyssInteract({
    S, dirty, save: () => {}, fmt: n => String(Math.round(n)),
    log: (m, k) => logs.push([m, k]), toast: m => toasts.push(m),
    setGazeInteract: () => {},
    // 模块内部直接用了 global setTimeout/clearTimeout，这里挂到全局
  });
  globalThis.setTimeout = () => 0; globalThis.clearTimeout = () => {};
  for (let i = 0; i < 5; i++) nodes['tentacle-tap-zone'].fn();
  assert.equal(S.ep, 99000, '扣 1%');
  assert.deepEqual(logs[0][1], 'bad');
  assert.match(toasts[0], /深渊连击/);
  assert.equal(dirty.achievements, true);
});
