// v4.6.49 用户反馈「窥视者效果改了，离线10%不可能让他一直出战」：
//   离线 +10% 占 1/3 出战位却在线零贡献，offlineRate 顶帽（300%）后还完全无效 → 改为「出战经验 +20%」。
//   v4.6.50 双轨制更新：petMult 拆出战份/常驻份（在册即生效 ×0.4），本文件口径同步——
//   未出战/休战不再 =1，而是退回常驻档（见 v4650-pet-scope.test.mjs 的系统性断言）。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PETS, petBaseMult, HUNGER_SLOW_BELOW } = await import('../src/data/pets.js');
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

test('G1 窥视者效果替换：exp +20% 上表，offline 分支收回（不是叠加）', () => {
  assert.equal(petBaseMult('ghost', 'exp'), 1.2, 'ghost 出战经验基础 1.2');
  assert.equal(petBaseMult('ghost', 'offline'), 1, 'ghost 不再持有离线加成（logic_dove 等不受影响）');
  assert.equal(petBaseMult('logic_dove', 'offline'), 1.12, '故事线离线宠保留');
  const card = PETS.find(p => p.id === 'ghost');
  assert.equal(card.desc, '出战经验 +20%（常驻 +8%）', '卡面描述同步（v4.6.50 双轨）');
});

test('G2 petMult(exp) 双轨口径：出战满额、未出战/休战退回常驻档（v4.6.50），等级里程碑照常放大', () => {
  base();
  S.activePets = ['hamster'];
  // 未出战窥视者 → 常驻份 1.08（=1.2×0.4）× 等级乘区 1.02
  assert.ok(Math.abs(petMult('exp') - 1.08 * 1.02) < 1e-9, `未出战窥视者 → ${petMult('exp')}（常驻档 1.1016）`);
  S.activePets = ['hamster', 'ghost'];
  // Lv1：base 1.2 × levelMult 1.02（与其他乘区同口径，等级/世代/里程碑/永恒宠物照常放大）
  assert.ok(Math.abs(petMult('exp') - 1.2 * 1.02) < 1e-9, `出战窥视者 → ${petMult('exp')}（期望 1.224）`);
  S.pets.ghost.level = 25;
  assert.ok(petMult('exp') > 1.2 * 1.5, 'Lv25 里程碑 ×1.25 照常放大');
  S.petFood = 0;
  // 此时窥视者 Lv25：常驻档 1.08 × 等级 1.5 × 里程碑 1.25（退回常驻档但仍随养成放大）
  assert.ok(Math.abs(petMult('exp') - 1.08 * 1.5 * 1.25) < 1e-9, `粮食耗尽休战 → 退回常驻档 ${petMult('exp')}（v4.6.28「整体失效=1」口径更新）`);
});

test('G3 gainPetExp 接线：出战窥视者时全队经验按 petMult(exp) 提速；无窥视者时严格原速率', () => {
  base();
  S.activePets = ['hamster'];
  delete S.pets.ghost; // v4.6.50：窥视者待命也有常驻份，测「严格原速率」需先移出在册
  S.pets.hamster.exp = 0;
  P.gainPetExp(5);
  assert.ok(Math.abs(S.pets.hamster.exp - P.petXpPerSec(1) * 5) < 1e-9, '无窥视者在册：经验 ×1（v484 原断言口径不回归）');
  S.pets.ghost = { icon: '👁', name: '窥视者', level: 1, exp: 0, gen: 1, tier: 3, hunger: 70 };
  S.activePets = ['hamster', 'ghost'];
  S.pets.hamster.exp = 0;
  P.gainPetExp(5);
  const want = P.petXpPerSec(1) * 5 * petMult('exp');
  assert.ok(Math.abs(S.pets.hamster.exp - want) < 1e-9, '出战窥视者：队友经验同步提速');
  assert.ok(S.pets.hamster.exp > P.petXpPerSec(1) * 5, '提速方向正确');
});

test('G4 卡面与融合：petEffectText 显示「经验 +x%」，融合混入 exp 键（旧融合宠兼容）', () => {
  base();
  const txt = P.petEffectText('ghost', S.pets.ghost);
  assert.match(txt, /经验 \+\d+%/, `卡面实际加成含经验项：${txt}`);
  assert.ok(!/离线/.test(txt), '窥视者卡面不再显示离线项');
  // 融合：exp 进入混乘键表；旧存档融合宠缺 mixed.exp → 按 1 处理，petEffectText 不显示
  S.pets.ghost.level = 50; S.pets.cat = { icon: '🐈', name: '影猫', level: 50, exp: 0, gen: 1, tier: 1, hunger: 70 };
  const fused = P.fusePets('ghost', 'cat');
  assert.ok(fused && fused.mixed.exp >= 1 && fused.mixed.exp <= 1.13, `融合宠 mixed.exp=${fused?.mixed?.exp}`);
  const legacy = { icon: '✨', name: '旧融合 G2', level: 60, exp: 0, gen: 2, tier: 6, mixed: { global: 1.05, click: 1.1, offline: 1.08, event: 1.04 }, fused: true };
  S.pets.legacy = legacy; S.activePets = ['legacy'];
  assert.ok(!/经验/.test(P.petEffectText('legacy', legacy)), '旧融合宠无 mixed.exp：卡面不显示经验项');
});
