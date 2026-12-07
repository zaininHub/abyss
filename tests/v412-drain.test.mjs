// v4.1.2 BUGFIX：RP 满仓时灵感工坊转「满仓涓流」（周期扣减），不计入连续消耗速率。
// 旧实现 atriumDrainPerSec 不判满仓 → 顶栏消耗虚高 n²×150/s，与 cps 比较误报红色❗，
// 玩家看到「产出<消耗但 EP 仍在涨」（用户截图 778<863 却 EP 上涨）。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { S } = await import('../src/state.js');
const { atriumDrainPerSec, drainBreakdown, rpCap, totalDrainPerSec } = await import('../src/modules/economy.js');

function base() {
  S.ep = 215600; S.rp = 0; S.upgrades = { atrium: 3 };
  S.atriumOn = true; S.converterOn = { vehicles: true, atrium: true };
  S.religion = {}; S.ptAutoHatch = false; S.ptDistillOn = false;
  S.wageState = { state: 'ok' }; S.cultists = [];
}

test('D1 RP 未满：工坊按 150×n² 连续扣（3 级 = 1350/s）', () => {
  base(); S.rp = 0;
  assert.ok(S.rp < rpCap());
  assert.equal(atriumDrainPerSec(), 1350);
});

test('D2 RP 满仓：工坊不计连续消耗（避免顶栏❗误报）', () => {
  base(); S.rp = rpCap();
  assert.ok(S.rp >= rpCap());
  assert.equal(atriumDrainPerSec(), 0, '满仓涓流是每 5s 周期扣减，不能按连续速率计入');
});

test('D3 满仓时明细有暂停说明（玩家不困惑「工坊开着怎么消耗没变」）', () => {
  base(); S.rp = rpCap();
  const parts = drainBreakdown();
  assert.ok(parts.some(p => /RP 已满/.test(p)), `明细应含满仓说明：${parts.join(' | ')}`);
  assert.ok(!parts.some(p => /灵感工坊 -\d/.test(p)), '不应再有「灵感工坊 -1350/s」的连续速率文案');
});

test('D4 工坊开关关闭时两种口径都不计', () => {
  base(); S.rp = 0; S.atriumOn = false;
  assert.equal(atriumDrainPerSec(), 0);
  base(); S.rp = rpCap(); S.converterOn = { vehicles: true, atrium: false };
  assert.equal(atriumDrainPerSec(), 0);
  assert.ok(!drainBreakdown().some(p => /涓流/.test(p)));
});

test('D5 总消耗随满仓口径回落（与 computeCps 比较不再虚假净流为负）', () => {
  base(); S.rp = 0;
  const full = totalDrainPerSec();
  S.rp = rpCap();
  const capped = totalDrainPerSec();
  assert.ok(capped < full, `满仓总消耗应低于未满（${capped} < ${full}）`);
  assert.equal(full - capped, 1350, '差额正好是工坊连续扣减 1350/s');
});

// v4.3.8 BUGFIX：结算侧 rp:atrium EP 扣费补 ×n² 对齐显示口径——
//   旧结算 150×n 线性、economy.atriumDrainPerSec 显示 150×n²（v3.12.13 反馈⑫），
//   4 级工坊实扣 600/s 而顶栏显示 2400/s，用户存档实测净流 +1549/s 被误报 -256/s。
// 区间取法：id 到下一条流 'upgrades:produces'（v4.6.52 重写后「满仓涓流」注释已不在源码中）
const { readFileSync } = await import('fs');
function atriumFlowBody() {
  const src = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');
  const start = src.indexOf("id: 'rp:atrium'");
  const end = src.indexOf("id: 'upgrades:produces'", start);
  return src.slice(start, end);
}
test('D6 结算 EP 扣费 = 150×n²（源码级：rp:atrium 流 epNeed 口径）', () => {
  const body = atriumFlowBody();
  assert.ok(/\* atriumN \* atriumN \* dt/.test(body), `epNeed 应为 150×n²×dt（平方口径）：${(body.match(/const epNeed[^\n]*/) || [''])[0]}`);
});

test('D7 RP 产出与卡面同源（rpProdPerSec÷rpEffScale，独立于 epNeed；v4.6.52 欠供停产不折算）', () => {
  const body = atriumFlowBody();
  assert.ok(/const rpGain = rpProdPerSec\(\) \* dt \/ rpEffScale\(\) \* mult \* scale;/.test(body), 'RP 产出 = 名义产出 ÷ 效率递增 × 流修饰器');
  assert.ok(/const scale = funded \? 1 : 0;/.test(body), 'v4.6.52：欠供停产 scale 二值（不再按 used/epNeed 比例折算）');
  assert.ok(/S\._atriumStalled = !funded;/.test(body), '欠供状态写入 _atriumStalled（气泡定性标注用）');
});

// v4.6.52 反馈①：欠供语义——EP=0 时「应付」照计（余额被需求吸收钉 0，产出侧停产）
test('D8 EP=0：工坊应付消耗照计 1350/s（欠供不折算、不归零）', () => {
  base(); S.ep = 0; S.rp = 0;
  assert.equal(atriumDrainPerSec(), 1350, 'EP 已空但工坊开着：应付需求照计');
});
