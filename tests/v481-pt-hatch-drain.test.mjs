// v4.6.23 反馈（用户存档实测）：消耗在 800↔20K 之间「迅速反复横跳」。
// 旧双态：room≥1 报名义速率（19.33K/s）、room<1 报 0/涓流——出战异兽维持不断腾位使
// ptRoom 高频穿越 0↔1，顶栏每秒在两态间跳变；且满仓涓流在 addPt 上限截断后变成
// 「-5万 EP 换 0 PT」纯浪费。改为：room<1 暂停补量 + 顶栏显示 EMA 平滑实际扣款
// （S._hatchEma，由 pt:hatch 流每帧写入/衰减），数字稳定且与真实扣款一致。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { S } = await import('../src/state.js');
const { hatchDrainPerSec, ptHatchEpPerSec, ptCap, totalDrainPerSec, drainBreakdown } = await import('../src/modules/economy.js');
const { hatchCfgFor } = await import('../src/data/balance.js');

function base() {
  S.ep = 2_000_000;
  S.ptHatchLv = 1;
  S.ptAutoHatch = true;
  S.ptDistillOn = true;
  S.upgrades = {};
  S.converterOn = {};
  S.religion = {};
  S.wageState = { state: 'ok' };
  S.cultists = [];
  S.rp = 0;
  S.dm = 0;
  S.pt = 0;
  S._hatchEma = 0;
}

test('H1 顶栏消耗 = EMA 平滑值（与真实扣款同源，不随边界二值跳变）', () => {
  base();
  S._hatchEma = 4321.5;
  assert.equal(hatchDrainPerSec(), 4321.5);
  S._hatchEma = 0;
  assert.equal(hatchDrainPerSec(), 0);
});

test('H2 满仓涓流已移除：pt:hatch 不再有「每 5s -5万 EP」的浪费分支（源码级）', async () => {
  const { readFileSync } = await import('fs');
  const src = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');
  const start = src.indexOf("id: 'pt:hatch'");
  const body = src.slice(start, src.indexOf("id: 'fuel:burn'", start));
  assert.ok(!/_ptTrickle/.test(body), '满仓涓流累计器应已移除');
  assert.ok(!/ledgerTake\('ep', 50000\)/.test(body), '不应再出现 -5万 EP 涓流扣款');
  assert.ok(/_hatchEma/.test(body), '应写入 EMA 平滑值');
  assert.ok(/ptRoom < 0\.02/.test(body), '贴满仓（余量<0.02）应暂停补量');
  // v4.6.28：维持改耗粮食（乐园），PT 只被玩家离散购买扣减 → 维持回填比例节奏退役
  assert.ok(!/upkeepPaceEp/.test(body), '维持回填节奏应随粮食制移除');
  assert.ok(!/petUpkeepTotalPerSec/.test(body), 'pt:hatch 不再感知异兽维持');
});

test('H3 PT 满仓时明细有「暂停补量」说明（玩家不困惑「孵化开着怎么没消耗」）', () => {
  base();
  S.pt = ptCap();
  const parts = drainBreakdown();
  assert.ok(parts.some(p => /异兽孵化·PT 已满/.test(p)), `明细应含暂停说明：${parts.join(' | ')}`);
  // 未满仓时不应出现暂停说明
  S.pt = 0;
  assert.ok(!drainBreakdown().some(p => /PT 已满/.test(p)));
});

test('H4 孵化/蒸馏开关关闭时不计任何消耗', () => {
  base(); S._hatchEma = 3000;
  S.ptAutoHatch = false;
  assert.ok(!drainBreakdown().some(p => /异兽孵化 -\d/.test(p)));
  base(); S.ptDistillOn = false;
  assert.ok(!drainBreakdown().some(p => /异兽孵化 -\d/.test(p)));
});

test('H5 总消耗包含 EMA 孵化项（真实扣款口径）', () => {
  base();
  S._hatchEma = 0;
  const without = totalDrainPerSec();
  S._hatchEma = 2500;
  const withHatch = totalDrainPerSec();
  assert.ok(withHatch > without, `EMA 计入后总消耗应更高（${withHatch} > ${without}）`);
  assert.ok(Math.abs((withHatch - without) - 2500) < 1, '差额应正好是 EMA 孵化项');
});

test('H6 名义速率仍由 ptHatchEpPerSec 暴露（升级提示/说明用）', () => {
  base();
  const nominal = ptHatchEpPerSec();
  assert.ok(nominal > 0, '孵化开着应有名义务率');
  // v5.2.0：名义速率按本章节奏折算（ch1 预算 cps 极低 → 折算到 ~9 EP/s），基数仍是 BALANCE.hatch.epPerSec
  assert.equal(nominal, hatchCfgFor(S.chapter).epPerSec, 'lv1 × hatchCfgFor(chapter).epPerSec（按章折算）');
});
