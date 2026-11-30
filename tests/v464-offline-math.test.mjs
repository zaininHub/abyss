// v4.6.2 重构验收：离线结算算术纯函数化（core/offlineMath.js）。
// 口径：有效时长 = min(真实离线, 上限)；原始收益 = cps×有效时长×效率；实发 = 受 EP 存储上限截断。
import test from 'node:test';
import assert from 'node:assert/strict';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

const { defaultState, S } = await import('../src/state.js');
const { offlineSettleOf } = await import('../src/core/offlineMath.js');
const { addEp, epStorageCap } = await import('../src/modules/economy.js');

function seed(over = {}) {
  const fresh = defaultState();
  for (const k of Object.keys(fresh)) delete S[k];
  Object.assign(S, fresh, over);
}

test('v4.6.2 纯函数：短离线不计、上限截断、存储上限截断', () => {
  assert.deepEqual(offlineSettleOf({ dtSec: 30, capSec: 36000, cps: 10 }), { effSec: 0, raw: 0, gain: 0, capped: false });
  const capped = offlineSettleOf({ dtSec: 72000, capSec: 36000, cps: 2, effRate: 0.5, ep: 0, epCap: 1e12 });
  assert.equal(capped.effSec, 36000, '有效时长被上限截断');
  assert.equal(capped.raw, 36000, '2/s × 36000s × 50%');
  assert.equal(capped.gain, 36000, '未触存储上限时全额入账');
  const full = offlineSettleOf({ dtSec: 3600, capSec: 36000, cps: 100, effRate: 1, ep: 9900, epCap: 10000 });
  assert.equal(full.gain, 100, '只补到存储上限');
  assert.equal(full.capped, true, '标记被截断');
});

test('v4.6.2 奇偶校验：纯函数 gain 与 addEp 实发逐位一致', () => {
  for (const [cps, eff, ep0] of [[3, 3600, 0], [7, 7200, 5000], [1000, 36000, 0]]) {
    seed({ ep: ep0 });
    const cap = epStorageCap();
    const plan = offlineSettleOf({ dtSec: eff, capSec: eff, cps, effRate: 1, ep: S.ep, epCap: cap });
    const before = S.ep;
    const real = addEp(plan.raw);
    assert.equal(real, plan.gain, `cps=${cps} 场景：实发与纯函数一致`);
    assert.equal(S.ep - before, plan.gain, 'EP 余额变化一致');
  }
});

test('v4.6.2 架构守卫：offline.js 必须走纯函数层（防回退）', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/modules/offline.js', import.meta.url), 'utf8');
  assert.ok(src.includes("from '../core/offlineMath.js'"), 'offline 必须引用算术层');
  assert.ok(src.includes('offlineSettleOf('), '必须调用纯函数');
});
