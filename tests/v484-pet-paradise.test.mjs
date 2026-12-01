// v4.6.28 乐园（异兽新玩法）：宠物维持从「直接扣 PT」改为「扣粮食（乐园整包购买）」。
//   ① PT 只在玩家主动买粮/零食时离散扣减 → 「孵化→PT→维持」的连续 EP 涓流从机制上消失；
//   ② 粮食耗尽才休战（与旧 PT 耗尽休战同口径，判定纯函数 petsStarving 语义 pt→food）；
//   ③ 训练零食 = 一次性经验道具（不自动升级，升级仍由玩家手动点「升级」扣饼干）。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PET_FOOD_PACK, PET_SNACK, petsStarving } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');
const { readFileSync } = await import('fs');

function base() {
  Object.assign(S, defaultState());
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  S.activePets = ['hamster'];
  S.pt = 1000;
}

test('P1 维持吃粮食，不再直接扣 PT（pt:upkeep 流源码级）', async () => {
  const src = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');
  const start = src.indexOf("id: 'pt:upkeep'");
  const body = src.slice(start, src.indexOf('RESOURCE_FLOW_IDS', start));
  assert.ok(/S\.petFood/.test(body), 'pt:upkeep 应消耗 S.petFood');
  assert.ok(!/S\.pt = Math\.max\(0/.test(body), 'pt:upkeep 不再直接扣 PT');
  assert.ok(!/spendRes\('pt'/.test(body), '粮食消耗不再计入「消耗 PT」任务进度');
  // pt:hatch 不再感知维持（回填节奏退役）
  const hstart = src.indexOf("id: 'pt:hatch'");
  const hatch = src.slice(hstart, src.indexOf("id: 'fuel:burn'", hstart));
  assert.ok(!/petUpkeepTotalPerSec|upkeepPaceEp/.test(hatch), '孵化流不再被维持牵动');
});

test('P2 买粮：整包扣 PT 加粮食；买异兽附赠 100 口粮', () => {
  base();
  const pt0 = S.pt;
  assert.equal(P.buyFoodPack(), true);
  assert.equal(S.pt, pt0 - PET_FOOD_PACK.price);
  assert.equal(S.petFood, 200 + PET_FOOD_PACK.per);
  // 钱不够买不到
  S.pt = 10;
  const food0 = S.petFood;
  assert.equal(P.buyFoodPack(), false);
  assert.equal(S.petFood, food0);
  // 附赠口粮
  S.pt = 100;
  assert.equal(P.buyPet({ id: 'cat', icon: '🐈', name: '影猫', price: 50, tier: 1 }), true);
  assert.ok(S.petFood >= 200 + PET_FOOD_PACK.per + 100, '买异兽应附赠 100 口粮');
});

test('P3 零食：一次性经验（不出战买不到；不吃饼干升级）', () => {
  base();
  S.activePets = [];
  assert.equal(P.buySnack(), false, '没有出战异兽不能买零食');
  S.activePets = ['hamster'];
  S.pets.hamster.exp = 0;
  const pt0 = S.pt;
  assert.equal(P.buySnack(), true);
  assert.equal(S.pt, pt0 - PET_SNACK.price);
  assert.equal(S.pets.hamster.exp, PET_SNACK.exp, '经验 +120');
  // 不越经验上限（钳在 petExpNeed）
  S.pets.hamster.level = 1;
  S.pets.hamster.exp = P.petExpNeed(1) - 10;
  P.buySnack();
  assert.ok(S.pets.hamster.exp <= P.petExpNeed(1), '零食不把经验顶过升级线（升级由玩家手动）');
});

test('P4 休战判定改吃粮食：food=0 休战、food>0 出战（与旧 PT 语义等价）', () => {
  base();
  assert.equal(petsStarving(0, 1), true);
  assert.equal(petsStarving(5, 1), false);
  assert.equal(petsStarving(0, 0), false, '没有出战异兽谈不上休战');
  S.petFood = 0;
  assert.equal(P.petStarving(), true);
  S.petFood = 20;
  assert.equal(P.petStarving(), false);
});

test('P5 面板文案：商店标题无括号、乐园区块与粮食读数存在', async () => {
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(!/异兽商店（PT：/.test(src), '商店标题不应再带（PT：…）括号');
  assert.ok(/异兽商店<\/div>/.test(src), '商店标题保留');
  assert.ok(/乐园（粮食：/.test(src), '乐园区块应有粮食读数');
  assert.ok(/data-pet-food-buy/.test(src) && /data-pet-snack-buy/.test(src), '乐园两个商品按钮');
  assert.ok(/出战维持：-\$\{fmt\(upkeep\)\} 粮食\/s/.test(src), '维持按粮食口径展示');
  assert.ok(/粮食耗尽，异兽已回家休战/.test(src), '休战提示按粮食口径');
});
