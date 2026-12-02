// v4.6.50 用户提议「是否考虑做多种类型的，常驻生效/出战生效，就可避免纠结了」：
//   异兽效果双轨制——出战份（满额，需出战 ∧ 未休战）+ 常驻份（出战份×0.4，在册即生效）。
//   上阵不再是异兽有价值的唯一路径；休战从 v4.6.28「整体失效=1」软化为「退回常驻档」；
//   base===1 的键（该宠没有这条乘区）常驻份恒 1，绝不凭空造 0.4 惩罚。经验停摆口径不变。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PETS, petBaseMult, petOwnedBaseMult, PET_OWNED_RATIO } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');
const { petMult } = await import('../src/modules/economy.js');

function base() {
  Object.assign(S, defaultState());
  S.pets = {
    hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 70 },
    ghost: { icon: '👁', name: '窥视者', level: 1, exp: 0, gen: 1, tier: 3, hunger: 70 },
  };
  S.activePets = [];
  S.pt = 100000;
  S.petFood = 500;
}

test('T1 常驻份基础值：出战份×0.4 百分位取整；无该键的乘区恒 1', () => {
  assert.equal(PET_OWNED_RATIO, 0.4);
  assert.equal(petOwnedBaseMult('hamster', 'global'), 1.02, '1.05×0.4=1.02');
  assert.equal(petOwnedBaseMult('ghost', 'exp'), 1.08, '1.20×0.4=1.08');
  assert.equal(petOwnedBaseMult('hamster', 'exp'), 1, '庭鼠无经验键 → 常驻也是 1，不造惩罚');
  assert.equal(petOwnedBaseMult('logic_dove', 'offline'), 1.05, '1.12×0.4=1.048 → 百分位 1.05');
  assert.equal(petOwnedBaseMult('holy_moth', 'global'), 1.03, '1.08×0.4=1.032 → 百分位 1.03');
});

test('T2 petMult 双轨：待命在册吃常驻份，出战顶替为满额（不叠加）', () => {
  base();
  S.activePets = [];
  const owned = petMult('global');
  assert.ok(Math.abs(owned - 1.02 * 1.02) < 1e-9, `待命庭鼠 → ${owned}（期望 1.02×1.02=1.0404）`);
  S.activePets = ['hamster'];
  const deployed = petMult('global');
  assert.ok(Math.abs(deployed - 1.05 * 1.02) < 1e-9, `出战庭鼠 → ${deployed}（期望 1.05×1.02=1.071，满额顶替）`);
});

test('T3 休战退回常驻档：断粮不再整体失效（v4.6.28 口径更新）', () => {
  base();
  S.activePets = ['hamster', 'ghost'];
  S.petFood = 0; // 全队断粮
  const g = petMult('global');
  assert.ok(Math.abs(g - 1.02 * 1.02) < 1e-9, `休战庭鼠退回常驻档 → ${g}（不是 1，也不是出战档 1.071）`);
  S.activePets = ['ghost'];
  const e = petMult('exp');
  assert.ok(Math.abs(e - 1.08 * 1.02) < 1e-9, `休战窥视者经验退回常驻档 → ${e}`);
});

test('T4 融合宠双轨：待命融合宠按 mixed×0.4 生效，出战满额；无键仅剩等级乘区（历史行为）', () => {
  base();
  const fused = { icon: '✨', name: '融合', level: 1, exp: 0, gen: 1, tier: 6, mixed: { global: 1.05 }, fused: true };
  S.pets = { fused };
  S.activePets = [];
  assert.ok(Math.abs(petMult('global') - 1.02 * 1.02) < 1e-9, `待命融合宠 → ${petMult('global')}（常驻份 1.02×1.02）`);
  S.activePets = ['fused'];
  assert.ok(Math.abs(petMult('global') - 1.05 * 1.02) < 1e-9, `出战融合宠 → ${petMult('global')}（满额 1.05×1.02）`);
  assert.ok(Math.abs(petMult('exp') - 1.02) < 1e-9, '融合宠无 exp 键：仅等级乘区 1.02（不新增常驻惩罚）');
});

test('T5 卡面双轨文案：出战/常驻成对显示，无键乘区不显示', () => {
  base();
  const txt = P.petEffectText('hamster', S.pets.hamster);
  assert.match(txt, /出战 全局 \+\d+% · 常驻 全局 \+\d+%/, `双轨文案：${txt}`);
  assert.ok(!/点击/.test(txt), '庭鼠无点击键：不显示点击项');
  assert.ok(PETS.find(p => p.id === 'ghost').desc.includes('常驻 +8%'), '窥视者卡面描述带常驻档');
});
