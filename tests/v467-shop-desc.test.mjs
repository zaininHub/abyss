// v4.6.2 重构验收（第四刀）：卡面描述工厂 —— 依赖注入后可脱离全局状态单测。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { createShopDesc } = await import('../src/ui/shopDesc.js');

const fmt = v => (v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : String(Math.round(v)));

function mk(over = {}) {
  const caps = { rp_vault: 2900, dm_vault: 1000, pt_vault: 1200, faith_vault: 60 };
  return createShopDesc({
    fmt,
    epCapAfterBuy: id => (id === 'storage' ? 12000 : id === 'cache' ? 9000 : 2000),
    epStorageCap: () => 8000,
    staffSalaryPerSec: () => 10,
    staffOutputPerSec: () => 5,
    withTempLv: (_b, id, fn) => fn() + (id === 'rp_vault' ? 400 : 0) + (id === 'cache' ? 1 : 0)
      + (['cpu', 'gpu', 'subsist1', 'subsist2', 'subsist3', 'mem'].includes(id) ? 0.5 : 0),
    vaultCaps: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, () => v])),
    vaultParts: { rp_vault: () => ({ floor: 5000, ratio: 0.25 }) },
    ...over,
  });
}

test('v4.6.2 仓库卡：本级增量口径 + 产出基座附注', () => {
  const d = mk();
  const s = d.storageDesc({ id: 'rp_vault' });
  assert.equal(s, 'RP 上限 +400 · 产出基座 5.00K（EP 上限 +25%）');
});

test('v4.6.2 仓库卡：本级已达上限时的兜底文案', () => {
  const d = mk({ withTempLv: (_b, _id, fn) => fn() });
  assert.equal(d.storageDesc({ id: 'pt_vault' }), 'PT 上限 1.20K（本级已达上限）');
});

test('v4.6.2 存储卡：EP 存储上限总量 + 增量（v4.6.65：满仓 floor 抖动不再出现「+-」）', () => {
  assert.equal(mk().storageDesc({ id: 'storage' }), 'EP 存储上限 12.00K（+4.00K）');
  assert.equal(mk().storageDesc({ id: 'scribble', desc: '产出 +0.12/s' }), '产出 +0.12/s', '非存储项回落静态 desc');
});

test('v4.6.2 线程卡：产出/消耗变化量与 cache 双口径', () => {
  const d = mk({ staffOutputPerSec: () => (mk.__o || 5), staffSalaryPerSec: () => (mk.__s || 10) });
  assert.ok(d.threadEffectDesc({ id: 'cpu', desc: '线程产出 +5/s' }).startsWith('线程产出 +'));
  // 消耗上升是正号（+薪资），文案沿用旧口径：花的是「线程消耗 +x EP/s」
  assert.ok(d.threadEffectDesc({ id: 'mem', desc: '线程消耗 -4%/级' }).startsWith('线程消耗 +'));
  const cache = d.threadEffectDesc({ id: 'cache', desc: '存储 +8%/级' });
  assert.ok(cache.startsWith('EP 存储上限 +'), cache);
  assert.equal(d.threadEffectDesc({ id: 'unknown' }), null);
});

test('v4.6.2 架构守卫：shop.js 不再自己实现卡面描述', () => {
  const shop = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  assert.ok(shop.includes("from '../ui/shopDesc.js'"));
  assert.ok(!shop.includes('function vaultDesc(') && !shop.includes('function storageDesc(') && !shop.includes('function threadEffectDesc('), '描述函数必须只剩 view 层一份');
  const view = readFileSync(new URL('../src/ui/shopDesc.js', import.meta.url), 'utf8');
  assert.ok(!/from '\.\.\/state\.js'/.test(view), 'view 层不得 import 全局状态');
});
