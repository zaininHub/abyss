// v4.6.5 重构验收：浏览器保活模块 —— 用假 navigator 驱动「开关意图 ↔ 锁请求」收敛。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createKeepAwake } from '../src/ui/keepAwake.js';

// Node 的 globalThis.navigator 只有 getter，测试里换成可写属性
function setNavigator(v) {
  Object.defineProperty(globalThis, 'navigator', { value: v, configurable: true, writable: true });
}

function fakeBtn() {
  const ev = {};
  const node = {
    attrs: {}, classes: new Set(), title: '',
    setAttribute(k, v) { node.attrs[k] = v; },
    classList: { toggle: (c, on) => (on ? node.classes.add(c) : node.classes.delete(c)) },
    addEventListener: (t, fn) => { ev[t] = fn; },
    fire: () => ev.click && ev.click(),
  };
  return node;
}

test('v4.6.5 不支持 WakeLock：点击只提示，不写存档', async () => {
  const btn = fakeBtn(); globalThis.document = { getElementById: () => btn, addEventListener: () => {}, hidden: false };
  let saved = 0, msg = '';
  const S = { keepAwake: false };
  const ka = createKeepAwake({ S, save: () => saved++, toast: m => (msg = m), log: () => {}, supported: false });
  ka.bind(); btn.fire(); await new Promise(r => setTimeout(r, 0));
  assert.equal(S.keepAwake, false); assert.equal(saved, 0); assert.match(msg, /不支持屏幕保活/);
});

test('v4.6.5 申请被拒：开关回退为关并持久化', async () => {
  const btn = fakeBtn(); globalThis.document = { getElementById: () => btn, addEventListener: () => {}, hidden: false };
  setNavigator({ wakeLock: { request: async () => { throw new Error('denied'); } } });
  const S = { keepAwake: false }; let saved = 0, msg = '';
  const ka = createKeepAwake({ S, save: () => saved++, toast: m => (msg = m), log: () => {}, supported: true });
  ka.bind(); btn.fire(); await new Promise(r => setTimeout(r, 0));
  assert.equal(S.keepAwake, false); assert.equal(saved, 2); assert.match(msg, /被浏览器拒绝/);
  assert.equal(ka.sentinel, null);
});

test('v4.6.5 申请成功：selected sentinel 记录，关闭时释放', async () => {
  const btn = fakeBtn(); globalThis.document = { getElementById: () => btn, addEventListener: () => {}, hidden: false };
  let released = 0;
  const sentinel = { addEventListener: () => {}, release: async () => { released++; } };
  setNavigator({ wakeLock: { request: async () => sentinel } });
  const S = { keepAwake: false };
  const ka = createKeepAwake({ S, save: () => {}, toast: () => {}, log: () => {}, supported: true });
  ka.bind(); btn.fire(); await new Promise(r => setTimeout(r, 0));
  assert.equal(S.keepAwake, true); assert.equal(ka.sentinel, sentinel);
  btn.fire(); await new Promise(r => setTimeout(r, 0));
  assert.equal(S.keepAwake, false); assert.equal(released, 1); assert.equal(ka.sentinel, null);
});

test('v4.6.5 UI 同步：开关态写 aria-pressed / on / unsupported', () => {
  const btn = fakeBtn(); globalThis.document = { getElementById: () => btn, addEventListener: () => {}, hidden: false };
  const ka = createKeepAwake({ S: { keepAwake: true }, save: () => {}, toast: () => {}, log: () => {}, supported: true });
  ka.syncUI();
  assert.equal(btn.attrs['aria-pressed'], 'true');
  assert.ok(btn.classes.has('on') && !btn.classes.has('unsupported'));
  assert.match(btn.title, /已开启保活/);
});

test('v4.6.5 结构守卫：main.js 不再持有 wakeLock 状态机', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("from './ui/keepAwake.js'"));
  assert.ok(!/let wakeLockSentinel/.test(main), '状态应封装在模块内');
  assert.match(main, /const bindKeepAwake = \(\) => keepAwake\.bind\(\)/);
});
