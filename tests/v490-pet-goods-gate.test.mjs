// v4.8.9 反馈：
//   ① 通用零食的任务进度按「专用零食价格」换算（不再固定 1 点），并在高星异兽上低于 1 点；
//   ② 口粮三档 / 零食双轨分档解锁（先买够前者）；
//   ③ 异兽仓库文案改为「-x PT +y容量」；
//   ⑤ PT 上限门槛下调、PT 速率门槛抬高（饵料仓库等级闸门）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { S, defaultState } = await import('../src/state.js');
const P = await import('../src/modules/pets.js');
const D = await import('../src/data/pets.js');
const { UPGRADES } = await import('../src/data/upgrades.js');
const { BALANCE } = await import('../src/data/balance.js');
const { CROSS_RUN_KEYS } = await import('../src/core/stateSchema.js');

function fresh() {
  Object.assign(S, defaultState());
  S.pt = 1e9;
  S.petFood = 0;
  S.petSilo = { foodLv: 5, snackLv: 5 };
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 100 } };
}

test('G1 分档解锁阈值：干粮袋→鲜肉箱→秘酿桶，通用零食→专用零食', () => {
  assert.equal(D.petGoodsUnlocked({ _petBuys: {} }, 'dry'), true);
  assert.equal(D.petGoodsUnlocked({ _petBuys: {} }, 'snack'), true);
  assert.equal(D.petGoodsUnlocked({ _petBuys: {} }, 'meat'), false);
  assert.equal(D.petGoodsUnlocked({ _petBuys: { dry: D.PET_GOODS_GATE.meat } }, 'meat'), true);
  assert.equal(D.petGoodsUnlocked({ _petBuys: { dry: 5 } }, 'brew'), false);
  assert.equal(D.petGoodsUnlocked({ _petBuys: { dry: 5, meat: D.PET_GOODS_GATE.brew } }, 'brew'), true);
  assert.equal(D.petGoodsUnlocked({ _petBuys: { snack: 4 } }, 'special'), false);
  assert.equal(D.petGoodsUnlocked({ _petBuys: { snack: D.PET_GOODS_GATE.special } }, 'special'), true);
  assert.ok(CROSS_RUN_KEYS.includes('_petBuys'), '解锁计数跨晋升保留');
});

test('G2 未解锁档位不可买；买够 5 次干粮袋后鲜肉箱开放', () => {
  fresh();
  assert.equal(P.buyFoodGoods('meat'), false, '鲜肉箱未解锁');
  for (let i = 0; i < D.PET_GOODS_GATE.meat; i++) assert.ok(P.buyFoodGoods('dry'));
  assert.equal(S._petBuys.dry, D.PET_GOODS_GATE.meat);
  assert.equal(P.buyFoodGoods('meat')?.ok, true, '买够前者后解锁');
  assert.equal(S._petBuys.meat, 1);
});

test('G3 专用零食需先买够通用零食', () => {
  fresh();
  assert.equal(P.buySnackSpecial('hamster'), false, '专用零食未解锁');
  for (let i = 0; i < D.PET_GOODS_GATE.special; i++) assert.ok(P.buySnack());
  assert.equal(S._petBuys.snack, D.PET_GOODS_GATE.special);
  assert.equal(P.buySnackSpecial('hamster'), true);
});

test('G4 通用零食任务进度按专用价格换算（3 星 ≈0.36 点 < 1）', () => {
  fresh();
  const p = S.pets.hamster;
  p.tier = 3;
  p.quest = { total: 3, done: 0, need: 10, prog: 0 };
  S.petSnack = 1;
  assert.ok(P.feedPet('hamster'));
  const expect = Math.round(D.PET_QUEST.specialPoints * (D.PET_SNACK.price / D.snackSpecialPrice(3)) * 100) / 100;
  assert.equal(expect, 0.36);
  assert.ok(Math.abs(p.quest.prog - expect) < 1e-9, `实际 ${p.quest.prog} 应 ≈ ${expect}`);
});

test('G5 PT 门槛：上限更便宜/更大，速率更贵且有饵料仓库闸门', () => {
  const vault = UPGRADES.find(u => u.id === 'pt_vault');
  assert.equal(vault.base, 1.6e5);
  assert.equal(vault.growth, 1.45);
  assert.equal(vault.fx.value, 300);
  assert.equal(P.ptHatchUpgCost(1), 200000);
  // v4.8.10 反馈⑤：同级下 PT 速率 < RP，且 PT 的 EP 消耗 > RP
  const same = 10;
  const rpRate = BALANCE.atrium.rate * same;
  const ptRate = (BALANCE.hatch.epPerSec / BALANCE.hatch.epPerPt) * same;
  assert.ok(ptRate < rpRate, `PT ${ptRate}/s 应 < RP ${rpRate}/s`);
  assert.ok(BALANCE.hatch.epPerSec * same > BALANCE.atrium.epRate * same * same, 'PT 的 EP 消耗应 > RP');
  const shopSrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  assert.ok(/2 \+ 2 \* vaultLv|2 \+ 2 \* hatchVaultLv/.test(shopSrc), '孵化等级受饵料仓库等级限制');
  const petSrc = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(petSrc.includes('} 容量</div>'), '仓库文案 +y 容量');
});
