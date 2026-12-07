// v4.8.8 反馈：
//   ① 灵感工坊卡面「+4.2 RP/s」实际达不到——卡面漏了 ÷rpEffScale（效率递增），
//      顶栏 RP 气泡、研究点开关行、真实结算三处口径分裂。统一到 rpProdPerSec ÷ rpEffScale × 流修饰器。
//   ② 异兽玩法完善后，孵化产出显示需与 pt:hatch 同式（班组绑定 + 效能编排/领导）。
//   ③ 中期 RP 需求过低：AI 相关研究点/科技/自动化激活大幅涨价。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { S } = await import('../src/state.js');
const eco = await import('../src/modules/economy.js');
const fe = await import('../src/core/flowEngine.js');
await import('../src/systems/resourceFlows.js');
const { BALANCE } = await import('../src/data/balance.js');
const { TECHS } = await import('../src/data/techs.js');

const SHOP_SRC = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
const MAIN_SRC = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const PETS_SRC = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
const FLOW_SRC = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');

test('R1 灵感工坊：RP 速率含效率折算，且与 rp:atrium 实扣逐帧一致', () => {
  assert.match(SHOP_SRC, /rpProdPerSec\(\)\s*\/\s*rpEffScale\(\)/, '卡面必须除以 rpEffScale');
  assert.match(FLOW_SRC, /rpGain = rpProdPerSec\(\) \* dt \/ rpEffScale\(\)/, '结算同式');
  S.upgrades = { atrium: 10 };
  S.converterOn = { atrium: true };
  S.atriumOn = true;
  S.prestigePoints = 4;
  S.cultists = [];
  S.ep = 1e12;
  S.rp = 0;
  S._atriumStalled = false;
  const expected = eco.rpProdPerSec() / eco.rpEffScale() * fe.flowMultiplier('rp', { S });
  fe.runFlows({ S, dt: 1, log: () => {} }, fe.FLOW_PHASES.EP_AUX);
  assert.ok(Math.abs(S.rp - expected) < 1e-6, `实际 ${S.rp} ≠ 卡面公式 ${expected}`);
  assert.ok(expected > 0 && expected < eco.rpProdPerSec(), '效率折算后应低于名义产出（压制中期 RP 泛滥）');
});

test('R2 顶栏 RP 气泡与卡面/结算同源（含 rpEffScale 与流修饰器）', () => {
  assert.ok(/rpProdPerSec\(\) \/ Math\.max\(1, rpEffScale\(\)\) \* flowMultiplier\('rp', \{ S \}\)/.test(MAIN_SRC),
    '顶栏 RP 速率必须与卡面同式');
});

test('R3 AI 相关研究点/科技/自动化大幅涨价（中期 RP 需求）', () => {
  const u = (id) => BALANCE.researchUpgs.find(x => x.id === id);
  assert.ok(u('rp_ai').base >= 5000, `拟我协议 base=${u('rp_ai').base} 应 ≥5000`);
  assert.ok(u('rp_ai_unit').base >= 1200 && u('rp_ai_unit').growth >= 1.2, '助手扩编协议应显著涨价');
  assert.ok(BALANCE.ai.aiAutoBuild.activateCost >= 6000, '自动购建激活 ≥6000 RP');
  assert.ok(BALANCE.ai.aiAutoFeed.activateCost >= 6000, '自动买粮激活 ≥6000 RP');
  assert.ok(TECHS.find(t => t.id === 'ai_core').cost.rp >= 300, 'AI 管理核心 ≥300 RP');
  assert.ok(TECHS.find(t => t.id === 'auto_tech').cost.rp >= 480, '自动研究 ≥480 RP');
});

test('R4 孵化产出三处口径一致（卡面/宠物面板/顶栏均含班组与编排）', () => {
  assert.match(SHOP_SRC, /hBoost = converterThreadBoost\('hatch'\)/);
  assert.match(SHOP_SRC, /hMult = flowMultiplier\('pt', \{ S \}\)/);
  assert.match(PETS_SRC, /hatchPtPerSec = [\s\S]{0,160}flowMultiplier\('pt', \{ S \}\)/);
  assert.match(MAIN_SRC, /converterThreadBoost\('hatch'\) \* flowMultiplier\('pt', \{ S \}\)/);
});
