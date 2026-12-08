// v4.6.2 重构验收（第二组）：价格公式收口 + 架构守卫。
// 1) shop.js 的三处几何价格改走 core/pricing.js，数值必须与旧式逐位一致；
// 2) core/*Math.js 不得依赖全局状态/DOM；
// 3) 晋升/离线公式不得回流业务模块。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { geomCostBase } = await import('../src/core/pricing.js');
const { atriumUpgCost } = await import('../src/modules/shop.js');

test('v4.6.2 价格收口：atriumUpgCost 与旧式逐位一致（1~12 级）', () => {
  for (let n = 1; n <= 12; n++) {
    const legacy = Math.ceil((1.5e4) * Math.pow(2.2, n - 1));
    assert.equal(atriumUpgCost(n), legacy, `第 ${n} 级`);
  }
});

test('v4.6.2 价格原语：qty=0 与 qty=1 的语义差异被显式锁定', () => {
  assert.equal(geomCostBase({ base: 100, growth: 2, owned: 3, qty: 0 }), 800, 'base·growth^owned');
  assert.equal(geomCostBase({ base: 100, growth: 2, owned: 3, qty: 1 }), 1600, 'base·growth^(owned+1)');
});

test('v4.6.2 架构守卫：core 纯函数层不碰全局状态/DOM', () => {
  const files = readdirSync(join(ROOT, 'src/core')).filter(f => /Math\.js$/.test(f));
  assert.ok(files.length >= 2, '纯函数层至少包含 prestigeMath/offlineMath');
  for (const f of files) {
    const src = readFileSync(join(ROOT, 'src/core', f), 'utf8');
    assert.ok(!/from '\.\.\/state\.js'/.test(src), `${f} 不得 import state`);
    assert.ok(!/\bwindow\.|\bdocument\./.test(src), `${f} 不得碰 DOM`);
  }
});

test('v4.6.2 架构守卫：公式不得回流业务模块', () => {
  const shop = readFileSync(join(ROOT, 'src/modules/shop.js'), 'utf8');
  assert.ok(shop.includes("from '../core/pricing.js'"), 'shop 必须引用 pricing');
  // 允许 shop 里存在历史注释，但不得再有裸的几何取整实现（三处已收口）
  const rawPrice = /Math\.ceil\([^)]*Math\.pow\(/g;
  assert.equal((shop.match(rawPrice) || []).length, 0, 'shop 不应再内联 Math.ceil(...Math.pow(...)) 价格式');
  const econ = readFileSync(join(ROOT, 'src/modules/economy.js'), 'utf8');
  assert.ok(econ.includes("from '../core/prestigeMath.js'"), 'economy 必须引用晋升纯函数层');
  assert.ok(econ.includes("from '../core/offlineMath.js'") || readFileSync(join(ROOT, 'src/modules/offline.js'), 'utf8').includes("from '../core/offlineMath.js'"), '离线算术必须有唯一入口');
});
