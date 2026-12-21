// v3.13.0 用户反馈「可出战的宠物，常驻没有加成；下调宠物所有的加成，低级宠物加成过高」：
//   出战型废除 v4.6.50 双轨——不出战/断粮 = 零加成，上阵才有价值；
//   常驻型保持「在册满额，断粮退 ×0.4 档」；全线 base ×0.6（低级宠不再性价比失衡）。
//   本文件前身为 v4.6.50 双轨制测试，双轨废止后原位改写为单轨语义守门。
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
    robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 70 },
  };
  S.activePets = [];
  S.pt = 100000;
  S.petFood = 500;
}

test('T1 全线数值下调：九只异兽 base ×0.6（新基准表）', () => {
  assert.equal(petBaseMult('hamster', 'global'), 1.03, '庭鼠 1.05→1.03');
  assert.equal(petBaseMult('cat', 'click'), 1.12, '影猫 1.20→1.12');
  assert.equal(petBaseMult('robot', 'global'), 1.06, '机巧兵 1.10→1.06');
  assert.equal(petBaseMult('ghost', 'exp'), 1.12, '窥视者 1.20→1.12');
  assert.equal(petBaseMult('dragon', 'global'), 1.15, '深渊龙 1.25→1.15');
  assert.equal(petBaseMult('pixel', 'event'), 1.12, '深潜者 1.20→1.12');
  assert.equal(petBaseMult('logic_dove', 'offline'), 1.07, '逻辑鸽 1.12→1.07');
  assert.equal(petBaseMult('little_chaos', 'event'), 1.09, '小混沌 1.15→1.09');
  assert.equal(petBaseMult('holy_moth', 'global'), 1.05, '圣光蛾 1.08→1.05');
});

test('T2 常驻型断粮档：petOwnedBaseMult 新基准（折算只服务常驻型断粮）', () => {
  assert.equal(PET_OWNED_RATIO, 0.4);
  assert.equal(petOwnedBaseMult('robot', 'global'), 1.02, '1.06×0.4=1.024 → 百分位 1.02');
  assert.equal(petOwnedBaseMult('hamster', 'global'), 1.01, '1.03×0.4=1.012 → 百分位 1.01');
  assert.equal(petOwnedBaseMult('hamster', 'exp'), 1, '无该键的乘区恒 1，不造惩罚');
});

test('T3 出战型单轨：待命 = 零加成，出战 = 满额', () => {
  base();
  delete S.pets.robot; // 常驻机巧兵在册即满额，会污染纯出战型断言
  S.activePets = [];
  assert.equal(petMult('global'), 1, `待命庭鼠零加成 → ${petMult('global')}`);
  S.activePets = ['hamster'];
  const deployed = petMult('global');
  assert.ok(Math.abs(deployed - 1.03 * 1.02) < 1e-9, `出战庭鼠 → ${deployed}（满额 1.03×1.02=1.0506）`);
});

test('T4 出战型断粮 = 零加成（休战归零，v4.6.28 口径回归）', () => {
  base();
  delete S.pets.robot;
  S.activePets = ['hamster'];
  S.petFood = 0;
  assert.equal(petMult('global'), 1, `断粮庭鼠零加成 → ${petMult('global')}`);
  // 常驻型断粮退四折档
  S.pets = { robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 70 } };
  S.activePets = [];
  const starved = petMult('global');
  assert.ok(Math.abs(starved - 1.02 * 1.02) < 1e-9, `断粮机巧兵退常驻档 → ${starved}（1.02×1.02=1.0404）`);
  S.petFood = 500;
  assert.ok(Math.abs(petMult('global') - 1.06 * 1.02) < 1e-9, '常驻型在册满额 1.06×1.02');
});

test('T5 融合宠单轨：待命零贡献（不再残留等级乘区），出战按 mixed 满额', () => {
  base();
  const fused = { icon: '✨', name: '融合', level: 1, exp: 0, gen: 1, tier: 6, mixed: { global: 1.03 }, fused: true };
  S.pets = { fused };
  S.activePets = [];
  assert.equal(petMult('global'), 1, `待命融合宠零加成 → ${petMult('global')}`);
  S.activePets = ['fused'];
  assert.ok(Math.abs(petMult('global') - 1.03 * 1.02) < 1e-9, `出战融合宠 → ${petMult('global')}（mixed 满额）`);
  assert.equal(petMult('exp'), 1, '融合宠无 exp 键：出战也不凭空贡献经验乘区');
});

test('T6 卡面单轨文案：出战型一行「出战 X +a%」，desc 无常驻括号', () => {
  base();
  const txt = P.petEffectText('hamster', S.pets.hamster);
  assert.match(txt, /^全局 \+\d+%$/, `单轨文案（出战态由滑块表达，不再标字样）：${txt}`);
  assert.ok(!/常驻/.test(txt), '出战型卡面不再显示常驻轨');
  assert.equal(PETS.find(p => p.id === 'ghost').desc, '出战 经验 +12%', '窥视者 desc 新值新格式');
  for (const def of PETS) {
    if (petBaseMult(def.id, 'global') === 1 && !def.desc.startsWith('常驻')) {
      assert.ok(!def.desc.includes('常驻'), `${def.id} 出战型 desc 无常驻字样`);
    }
  }
});
