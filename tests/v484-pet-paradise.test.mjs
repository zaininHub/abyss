// v4.6.29 乐园双轨零食 + 双仓库存：宠物维持吃粮食（v4.6.28），PT 只在玩家主动购买时离散扣减。
//   ① 通用零食便宜效果差：入零食仓，手动「投喂全体」消耗 1 份 → 全体出战 +60 经验；
//   ② 专用零食效果好且贵：按宠物类型买即投喂单只 +240 经验，价格 60×tier；
//   ③ 粮食/零食各有仓库（解锁 PT 同步送初始仓 200/20），PT 升级扩容 ×2/级。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PET_FOOD_PACK, PET_SNACK, PET_SNACK_SPECIAL_EXP, snackSpecialPrice, petSiloFoodCap, petSiloSnackCap, siloFoodCost, siloSnackCost, petsStarving } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');
const { readFileSync } = await import('fs');

function base() {
  Object.assign(S, defaultState());
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  S.activePets = ['hamster'];
  S.pt = 100000;
  S.petFood = 0;
  S.petSnack = 0;
}

test('P1 维持吃粮食，不再直接扣 PT（pt:upkeep 流源码级）', async () => {
  const src = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');
  const start = src.indexOf("id: 'pt:upkeep'");
  const body = src.slice(start, src.indexOf('RESOURCE_FLOW_IDS', start));
  assert.ok(/S\.petFood/.test(body), 'pt:upkeep 应消耗 S.petFood');
  assert.ok(!/S\.pt = Math\.max\(0/.test(body), 'pt:upkeep 不再直接扣 PT');
  assert.ok(!/spendRes\('pt'/.test(body), '粮食消耗不再计入「消耗 PT」任务进度');
  const hstart = src.indexOf("id: 'pt:hatch'");
  const hatch = src.slice(hstart, src.indexOf("id: 'fuel:burn'", hstart));
  assert.ok(!/petUpkeepTotalPerSec|upkeepPaceEp/.test(hatch), '孵化流不再被维持牵动');
});

test('P2 粮仓：买粮入仓受容量限制，满仓买不进；买异兽附赠 100 口粮也受限', () => {
  base();
  assert.equal(petSiloFoodCap(0), 200, '初始粮仓 200');
  S.petFood = 190;
  assert.equal(P.buyFoodPack(), true);
  assert.equal(S.petFood, 200, '超出部分被仓容截断');
  assert.equal(P.buyFoodPack(), false, '满仓买不进');
  S.pt = 10; const f0 = S.petFood;
  assert.equal(P.buyFoodPack(), false);
  assert.equal(S.petFood, f0);
  // 附赠口粮同样受仓容限制
  S.pt = 100; S.petFood = 150;
  assert.equal(P.buyPet({ id: 'cat', icon: '🐈', name: '影猫', price: 50, tier: 1 }), true);
  assert.equal(S.petFood, 200, '附赠 100 被截到仓容上限');
});

test('P3 通用零食：入零食仓 → 投喂全体消耗 1 份；专用零食买即投喂单只（贵 4 倍效果）', () => {
  base();
  assert.equal(petSiloSnackCap(0), 20, '初始零食仓 20');
  // 通用：买入仓（不需要出战）
  S.activePets = [];
  const pt0 = S.pt;
  assert.equal(P.buySnack(), true);
  assert.equal(S.petSnack, 1);
  assert.equal(S.pt, pt0 - PET_SNACK.price);
  S.petSnack = petSiloSnackCap(0);
  assert.equal(P.buySnack(), false, '零食仓满买不进');
  // 投喂全体
  S.petSnack = 2; S.activePets = ['hamster'];
  S.pets.hamster.exp = 0;
  assert.equal(P.feedSnacks(), true);
  assert.equal(S.petSnack, 1);
  assert.equal(S.pets.hamster.exp, PET_SNACK.exp);
  assert.equal(P.feedSnacks(), true);
  assert.equal(S.petSnack, 0);
  assert.equal(P.feedSnacks(), false, '库存为空不能投喂');
  // 专用：价格按档位、买即投喂、不占零食仓
  assert.equal(snackSpecialPrice(1), 60);
  assert.equal(snackSpecialPrice(4), 240);
  S.pets.hamster.exp = 0;
  const pt1 = S.pt;
  assert.equal(P.buySnackSpecial('hamster'), true);
  assert.equal(S.pt, pt1 - 60);
  assert.equal(S.pets.hamster.exp, PET_SNACK_SPECIAL_EXP);
  assert.equal(S.petSnack, 0, '专用零食不占零食仓');
  // 专用零食不越经验上限
  S.pets.hamster.exp = P.petExpNeed(1) - 10;
  P.buySnackSpecial('hamster');
  assert.ok(S.pets.hamster.exp <= P.petExpNeed(1), '专用零食也不顶破升级线');
});

test('P4 仓库升级：PT 扩容 ×2/级，两仓独立', () => {
  base();
  const pt0 = S.pt;
  assert.equal(P.upgradeSilo('food'), true);
  assert.equal(petSiloFoodCap(1), 400);
  assert.equal(P.petFoodCap(), 400);
  assert.equal(P.upgradeSilo('snack'), true);
  assert.equal(petSiloSnackCap(1), 40);
  assert.equal(P.petSnackCap(), 40);
  const spent = siloFoodCost(0) + siloSnackCost(0);
  assert.equal(S.pt, pt0 - spent);
  // 钱不够升不了
  S.pt = 10;
  assert.equal(P.upgradeSilo('food'), false);
  assert.equal(P.petFoodCap(), 400);
});

test('P5 休战判定与面板文案（双仓读数、专用零食、仓库升级按钮齐全）', () => {
  base();
  assert.equal(petsStarving(0, 1), true);
  assert.equal(petsStarving(5, 1), false);
  S.petFood = 0;
  assert.equal(P.petStarving(), true);
  S.petFood = 20;
  assert.equal(P.petStarving(), false);
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(/乐园（粮食：\$\{food\}\/\$\{fCap\}/.test(src), '乐园标题带粮食仓读数 x/cap');
  assert.ok(/零食：\$\{snackStock\}\/\$\{sCap\}/.test(src), '乐园标题带零食仓读数 x/cap');
  assert.ok(/data-pet-snack-feed/.test(src), '投喂全体按钮');
  assert.ok(/data-pet-snack-special/.test(src), '专用零食卡');
  assert.ok(/data-pet-silo-food/.test(src) && /data-pet-silo-snack/.test(src), '两座仓库升级按钮');
  assert.ok(/通用零食/.test(src) && /专用零食·/.test(src), '零食双轨文案');
  assert.ok(!/异兽商店（PT：/.test(src), '商店标题保持无括号');
});
