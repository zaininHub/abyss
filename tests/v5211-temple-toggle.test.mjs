// v5.2.11（12-13 ch6 校准实锤）：圣所「关→攒够→再开」回路被两个开关口径拆成两半。
//   产品有两个关态读取点：
//     ① data/religions.templeFaithPerSec() 首行 `if (templeOff) return 0`（r=0 ⇒ 不产不耗）；
//     ② modules/threadBinding.converterEnabled('temple')
//        首行 `if (converterOn.temple === false) return false`
//        （tickReligion 用它做产出闸，false ⇒ 直接早退）。
//   toggleTemple() 关闭时双写（templeOff + setConverterEnabled false），重启时却只手写 templeOff=false，
//   converterOn.temple 的 false 没人清 ⇒ 重启后面板显示「运行中」，实际 tickReligion 一直早退，
//   信仰永久不涨。ch6 实测：章内晋升（prestige.js 只写 templeOff=true）→ 玩家重启无效 →
//   faith 钉死 204、赞颂攒不到八成、整章 D615 仍 4/6 不推进。
// 本测试锁三件事：关闭双写一致、重启双写一致、converterEnabled 与 templeOff 永远同真值。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = {
  getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {} }),
  body: { classList: { add() {}, remove() {} } }, addEventListener() {},
};
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const R = await import('../src/modules/religions.js');
const TB = await import('../src/modules/threadBinding.js');
const RD = await import('../src/data/religions.js'); // templeFaithPerSec 在数据层（产出公式真源）

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked: true, temple: 3, seal: 1, templeOff: false };
  S.converterOn = {};
  S.faith = 1000;
  S.devotion = 100;
  S.ep = 1e9;
  return S;
}

test('圣所关闭：templeOff 与 converterOn.temple 必须同时为关', () => {
  fresh();
  assert.equal(TB.converterEnabled('temple'), true, '前置：开局在产');
  const r = R.toggleTemple();
  assert.equal(r.ok, true);
  assert.equal(S.religion.templeOff, true, 'templeOff 应为 true');
  assert.equal(S.converterOn.temple, false, 'converterOn.temple 应为 false');
  assert.equal(TB.converterEnabled('temple'), false, '产品闸应关闭');
  assert.equal(RD.templeFaithPerSec(), 0, '关态不产 FP');
});

test('圣所重启：两个口径都要恢复（v5.2.11 回归锁）', () => {
  fresh();
  R.toggleTemple(); // 关
  R.toggleTemple(); // 重开
  assert.equal(S.religion.templeOff, false, 'templeOff 应清回 false');
  assert.notEqual(S.converterOn.temple, false,
    '重启后 converterOn.temple 不得残留 false——残留即「面板运行中、实际不产出」');
  assert.equal(TB.converterEnabled('temple'), true, '产品闸必须恢复，否则信仰永久不涨');
  assert.ok(RD.templeFaithPerSec() > 0, '重启后圣所必须真的产 FP');
});

test('其它关闭路径（晋升/快捷开关）与面板重启后仍一致', () => {
  fresh();
  // 晋升路径 = setConverterEnabled('temple', false)（prestige.js 单入口）
  TB.setConverterEnabled('temple', false);
  assert.equal(S.religion.templeOff, true, '单入口关闭要写 templeOff');
  assert.equal(TB.converterEnabled('temple'), false);
  // 玩家回面板点「重启」
  R.toggleTemple();
  assert.equal(TB.converterEnabled('temple'), true, '面板重启必须把单入口那份关态也清掉');
  assert.equal(S.religion.templeOff, false);
  assert.ok(RD.templeFaithPerSec() > 0);
});

test('templeDrainAtLevel：关态下仍能读出「假设开着」的实付消耗', () => {
  fresh();
  const on = R.templeDrainAtLevel(3);
  assert.ok(on > 0, '开着时应为正消耗');
  R.toggleTemple(); // 关
  assert.equal(R.faithDrainPerSec(), 0, '关态实付消耗为 0（旧判定的漏洞来源）');
  const off = R.templeDrainAtLevel(3);
  assert.ok(Math.abs(off - on) < 1e-6, '关态探针应还原出与开态相同的潜在消耗');
  assert.ok(R.templeDrainAtLevel(4) > off, '升级后消耗应更高（1.18^lv 指数）');
  assert.equal(R.templeDrainAtLevel(0), 0, '0 级不消耗');
});
