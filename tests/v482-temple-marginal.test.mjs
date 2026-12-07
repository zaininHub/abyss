// v4.6.23 反馈：圣所头部「下一级 +0.010 FP/s · -7.20K EP」与总计「+0.020 FP/s -70 EP/s」对不上。
// 根因：头部写的是名义每级产出 + 「单位 FP 的 EP 系数」（templeEpPerUnit，单位是 EP/(FP/s)，
//   不是价格也不是速率），读者无法把它与总计行联系起来。修复：templeMarginalNext() 导出真实
//   边际（乘区后 FP/s 增量 + 买后新增 EP/s 消耗），头部改写「下一级 +X FP/s · 消耗将 +Y EP/s · 价格 Z EP」。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { TEMPLE, templeCost, templeFaithPerSec } = await import('../src/data/religions.js');
const R = await import('../src/modules/religions.js');

function base(lv) {
  Object.assign(S, defaultState());
  S.religion = { unlocked: true, temple: lv, templeOff: false, branch: 'sun' };
  S.hasTech = {}; // divine_light 未研究 → faithTechMult=1
  S.rpTheories = {};
  S.delve = null;
  S.secretSanctums = {};
  S.storyline = 'default';
}

test('T1 边际与总计同口径：Lv2 总计 +0.020 FP/s 时，下一级边际应为 +0.010 FP/s', () => {
  base(2);
  const total = templeFaithPerSec();
  const marg = R.templeMarginalNext();
  assert.ok(Math.abs(total - 0.020) < 1e-9, `总计应为 0.020，实际 ${total}`);
  assert.ok(Math.abs(marg.fp - 0.010) < 1e-9, `边际 FP 应为 0.010（=总计/级数），实际 ${marg.fp}`);
  // 买下一级后总计应精确等于 当前总计 + 边际
  S.religion.temple = 3;
  const after = templeFaithPerSec();
  S.religion.temple = 2;
  assert.ok(Math.abs(after - (total + marg.fp)) < 1e-9, `买后总计 ${after} ≠ 当前 ${total} + 边际 ${marg.fp}`);
});

test('T2 边际 EP 消耗 = 买后新总消耗 − 当前总消耗（含单位 FP 消耗随级递增）', () => {
  base(2);
  const dNow = R.faithDrainPerSec();
  const marg = R.templeMarginalNext();
  S.religion.temple = 3;
  const dAfter = R.faithDrainPerSec();
  S.religion.temple = 2;
  assert.ok(Math.abs((dAfter - dNow) - marg.ep) < 1e-6, `边际 EP ${marg.ep} ≠ 差值 ${dAfter - dNow}`);
  // 用户场景标定（M=1）：买一级连既有 2 级的单位消耗也涨（v4.8.14 指数 ×1.18，lv2→lv3）：
  //   lv2 单价 8000×1.18=9440，lv3 单价 8000×1.18²=11139.2
  //   新 0.030×11139.2=334.176 − 旧 0.020×9440=188.8 → 边际 145.376
  assert.ok(Math.abs(marg.ep - (0.030 * 11139.2 - 0.020 * 9440)) < 1e-6, `边际 EP 应为 145.376，实际 ${marg.ep}`);
});

test('T3 Lv0（首次建造）也有正确的边际', () => {
  base(0);
  const marg = R.templeMarginalNext();
  assert.ok(Math.abs(marg.fp - 0.010) < 1e-9, `Lv0 边际 FP 应为 0.010，实际 ${marg.fp}`);
  assert.ok(Math.abs(marg.ep - 0.010 * 8000) < 1e-6, `Lv0 边际消耗应为 80 EP/s，实际 ${marg.ep}`);
  S.religion.temple = 1;
  assert.ok(Math.abs(templeFaithPerSec() - marg.fp) < 1e-9, '买 1 级后总计 = 边际');
});

test('T4 圣所关闭时边际归零（与「已关闭（停止产出/不消耗 EP）」一致）', () => {
  base(2);
  S.religion.templeOff = true;
  const marg = R.templeMarginalNext();
  assert.equal(marg.fp, 0);
  assert.equal(marg.ep, 0);
});

test('T5 头部文案包含真实边际与价格，不再出现「单位 FP 系数」伪装成价格的 -7.20K EP', async () => {
  base(2);
  const html = R.renderReligionPanelInner ? null : null; // 面板函数需容器，源码断言足够
  const { readFileSync } = await import('fs');
  const src = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
  assert.ok(/templeMarginalNext\(\)\.fp\.toFixed\(3\)/.test(src), '头部应展示边际 FP');
  assert.ok(/templeMarginalNext\(\)\.ep/.test(src), '头部应展示边际 EP 消耗');
  assert.ok(!/价格 \$\{fmt\(tCost\)\} EP/.test(src), '头部不再展示价格（v4.6.28 用户要求精简）');
  assert.ok(/-\$\{fmt\(templeMarginalNext\(\)\.ep\)\} EP\/s/.test(src), '边际消耗按「-X EP/s」并入头部');
  assert.ok(!/下一级 \$\{\s*TEMPLE\.faithPerSec\.toFixed/.test(src), '不再写名义值');
  assert.ok(!/templeEpPerUnit\(\)\)\} EP）/.test(src), '不再把单位 FP 系数当价格展示');
  assert.equal(typeof templeCost, 'function');
  assert.ok(TEMPLE.faithEpPerUnit === 8000 && TEMPLE.epPerUnitGrowth === 0.18); // v4.8.14：购买降价、单位 EP 提到 8000 且改指数 ×1.18
});
