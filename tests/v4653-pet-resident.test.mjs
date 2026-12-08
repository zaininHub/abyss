// v4.6.53 用户反馈：「常住类型的就不显示出战，而是显示常驻，并且也需要消耗食物也会长经验，
//   常驻类型的不可出战，然后做食物涨价，目前pt第三章消耗太少」——异兽双型落地：
//   常驻型（resident：机巧兵/深渊龙/圣光蛾）不可出战、在册即全额生效、吃粮长经验、断粮同样失效；
//   出战型（deploy，默认）保持 v4.6.50 双轨；口粮涨价 + 进食速率减半把 PT 消耗抬起来。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState, load, SAVE_KEY } = await import('../src/state.js');
const { PETS, petKindOf, petFedIds, petOwnedBaseMult, PET_FOOD_GOODS, PET_FOOD_PACK, PET_SNACK, HUNGER_EAT_RATE } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');
const { petMult } = await import('../src/modules/economy.js');

function base() {
  Object.assign(S, defaultState());
  S.pets = {};
  S.activePets = [];
  S.pt = 100000;
  S.petFood = 500;
}

test('R1 双型名单：机巧兵/深渊龙/圣光蛾常驻；实例 kind 优先；融合/其余出战型不受影响', () => {
  assert.equal(petKindOf('robot', null), 'resident');
  assert.equal(petKindOf('dragon', null), 'resident');
  assert.equal(petKindOf('holy_moth', null), 'resident', '旧档实例无 kind 字段也按名单兜底');
  for (const id of ['hamster', 'cat', 'ghost', 'pixel']) assert.equal(petKindOf(id, null), 'deploy');
  assert.equal(petKindOf('robot', { kind: 'deploy' }), 'deploy', '实例显式声明优先于名单');
  assert.equal(petKindOf('fused_x', { mixed: { global: 1.1 }, fused: true }), 'deploy', '融合宠恒为出战型');
  assert.equal(PETS.find(p => p.id === 'robot').desc, '常驻 全局 +6%', '机巧兵描述只留效果（v3.13.0 ×0.6）');
  assert.ok(!PETS.find(p => p.id === 'dragon').desc.includes('（'), '深渊龙描述无括号解释');
});

test('R2 常驻型在册即全额生效（不折 0.4），断粮才退回常驻档', () => {
  base();
  S.pets = { robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 100 } };
  S.activePets = []; // 不出战
  S.petFood = 100;
  const full = petMult('global');
  assert.ok(Math.abs(full - 1.06 * 1.02) < 1e-9, `常驻机巧兵在册 → ${full}（期望满额 1.06×1.02=1.0812，不是折算档）`);
  S.petFood = 0; // 断粮
  const starved = petMult('global');
  assert.ok(Math.abs(starved - petOwnedBaseMult('robot', 'global') * 1.02) < 1e-9, `断粮退回常驻档 → ${starved}（1.02×1.02）`);
});

test('R3 常驻型不占出战位：buyPet 不入 activePets，togglePetActive 拒绝', () => {
  base();
  const robotDef = PETS.find(p => p.id === 'robot');
  assert.equal(P.buyPet(robotDef), true);
  assert.ok(S.pets.robot, '买入成功');
  assert.ok(!S.activePets.includes('robot'), '常驻型买入不进出战位');
  assert.equal(P.togglePetActive('robot'), false, '手动上阵被拒绝');
  assert.ok(!S.activePets.includes('robot'));
  // 出战型照旧：买入自动占位
  const hamDef = PETS.find(p => p.id === 'hamster');
  assert.equal(P.buyPet(hamDef), true);
  assert.ok(S.activePets.includes('hamster'), '出战型买入仍自动上阵');
});

test('R4 常驻型吃粮长经验；出战型待命不吃不饿', () => {
  base();
  S.pets = {
    robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 50, starveSec: 0 },
    hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 50, starveSec: 0 },
  };
  S.activePets = []; // 都不上阵：只有常驻型被伺候
  S.petFood = 100;
  const food0 = S.petFood;
  P.gainPetExp(1);
  assert.equal(S.pets.robot.hunger, 100, '常驻型饿了就吃、一口吃饱');
  const bite = (100 - 50) / HUNGER_EAT_RATE; // 一口吃饱扣粮 = 果腹缺口 / 速率（v3.12.16：50/4 = 12.5）
  assert.ok(Math.abs(S.petFood - (food0 - bite)) < 1e-9, `一口吃饱扣粮 (100-50)/${HUNGER_EAT_RATE}=${bite} → ${S.petFood}`);
  assert.ok(S.pets.robot.exp > 0, '常驻型照样攒经验');
  assert.equal(S.pets.hamster.hunger, 50, '出战型待命不吃不饿（果腹不动）');
  assert.equal(S.pets.hamster.exp, 0, '出战型待命不长经验（v4.6.50 口径不变）');
});

test('R5 休战判定人口含常驻型：只剩常驻型也断粮休战', () => {
  base();
  S.pets = { robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 100 } };
  S.activePets = [];
  S.petFood = 0;
  assert.equal(P.petStarving(), true, '粮空 + 常驻在册 → 休战');
  S.petFood = 100;
  assert.equal(P.petStarving(), false);
  const ids = petFedIds(S);
  assert.deepEqual(ids, ['robot'], 'fed 名单 = 在册常驻型');
});

test('R6 卡面：常驻型单行「常驻 X +a%」，不显示出战轨', () => {
  base();
  S.pets = { robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 100 } };
  const txt = P.petEffectText('robot', S.pets.robot);
  assert.match(txt, /常驻 全局 \+\d+%/, `单行常驻文案：${txt}`);
  assert.ok(!/出战/.test(txt), '常驻型不再显示「出战」字样');
  // 出战型单轨（v3.13.0）：单行、无「· 常驻」第二轨（庭鼠 Lv1：1.03×1.02→+5%）
  S.pets.hamster = { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 100 };
  const ham = P.petEffectText('hamster', S.pets.hamster);
  assert.match(ham, /^全局 \+\d+%$/, `出战型单轨（不标「出战」字样）：${ham}`);
  assert.ok(!/·/.test(ham), '出战型不再有第二轨');
});

test('R7 卡面：常驻标 + 果腹条常驻显示（无需出战）', () => {
  base();
  S.pets = { robot: { icon: '🦾', name: '机巧兵', level: 1, exp: 0, gen: 1, tier: 2, hunger: 70, starveSec: 0 } };
  S.activePets = [];
  assert.equal(P.petInService('robot'), true, '常驻型在册即服役');
  // 结构断言走源码级（petCardHtml 未导出，与 v484 同思路）
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  const start = src.indexOf('function petCardHtml');
  const body = src.slice(start, src.indexOf('function refreshPetGridLive'));
  assert.ok(!/🏠 常驻/.test(body), 'Lv 行常驻标已撤（v3.13.1）');
  assert.ok(/inSvc\s*\?\s*`<div class="pet-bar \$\{hgCls\}" data-food-bar/.test(body), '果腹条按服役口径显示（常驻型也有）');
  assert.ok(!/visibility:hidden/.test(body), '未服役不再渲染隐形空果腹条（不占一行空白）');
  assert.ok(!body.includes('进食中'), 'v5.0：删除「进食中」状态词');
  assert.ok(body.includes('断粮'), '常驻型仍保留断粮提示');
  assert.ok(!/'常驻'|"常驻"|'待食'/.test(body), '常驻/待食状态词已全部撤除（v3.13.1）');
  assert.ok(!/'常驻 · 在册即生效'|'已回家 · 停扣'|'进食中…（一口吃饱）'|'待食 · 饿了才进食，一口吃饱'|'未出战 · 不消耗'/.test(body), '出战/常驻/待食解释文案已全部撤除');
});

test('R9 出战滑块并入等级行：整卡不切换、等级/效果行不标「出战」且不额外占行', () => {
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function petCardHtml'), src.indexOf('function refreshPetGridLive'));
  assert.match(body, /data-pet-active-toggle="\$\{id\}"/, '卡面出战滑块');
  const toggleAt = body.indexOf('data-pet-active-toggle');
  const foodAt = body.indexOf('data-food-bar');
  assert.ok(toggleAt > 0 && toggleAt < foodAt, '滑块随等级行位于果腹条上方');
  assert.match(body, /const lvRight = isRes[\s\S]*?switchHtml\(\{ on: isActive, attrs: `data-pet-active-toggle/, '滑块放在等级行右侧');
  assert.match(body, /const lvRow = `<div class="lv" style="position:relative;display:flex;align-items:center;justify-content:center/, '等级文字居中、滑块绝对定位不参与居中');
  assert.ok(!body.includes('pet-active-row') && !body.includes('upkLine'), '不再为滑块/状态单占一行');
  assert.ok(!/· 出战/.test(body), '等级行不再拼接「出战」');
  assert.ok(!/'出战 ' \+/.test(body), '效果行不再拼「出战」前缀');
  assert.ok(!/togglePetActive\(id\)/.test(src.slice(src.indexOf("container.addEventListener('click'"))), '整卡点击不再切换出战');
});

test('R10 卡面紧凑：效果行不再固定两行高度', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const m = css.match(/\.pet-grid \.pet-card \.pet-fx\s*\{([^}]+)\}/);
  assert.ok(m, '存在 pet-fx 规则');
  assert.ok(!/height:\s*26px/.test(m[1]), '效果行不再固定 26px，单行加成不会留一行空白');
});

test('R8 旧档迁移：出战位里的常驻型自动摘下（幂等，不 bump 版本）', () => {
  const raw = JSON.stringify({
    _version: 6, ep: 1000, pt: 5000, petFood: 200,
    pets: {
      robot: { icon: '🦾', name: '机巧兵', level: 3, exp: 0, gen: 1, tier: 2 },
      hamster: { icon: '🐀', name: '庭鼠', level: 2, exp: 0, gen: 1, tier: 1 },
    },
    activePets: ['robot', 'hamster'],
  });
  const ls = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => (k === SAVE_KEY ? raw : null), setItem() {}, removeItem() {} };
  try {
    const loaded = load();
    assert.deepEqual(loaded.activePets, ['hamster'], '机巧兵被摘下，庭鼠保留');
    assert.ok(loaded.pets.robot, '常驻型本体保留（在册即生效，不损失）');
  } finally {
    globalThis.localStorage = ls;
  }
});

test('R9 食物定价与 PT 速率同步：三档口粮 ×0.4、EAT_RATE=4、零食仍贵于口粮卡', () => {
  assert.deepEqual(PET_FOOD_GOODS.map(g => g.price), [30, 170, 850], '三档口粮新价（v4.8.10 随 PT 产出 ×0.4）');
  assert.deepEqual(PET_FOOD_GOODS.map(g => g.per), [50, 300, 2000], '分量不变');
  assert.equal(HUNGER_EAT_RATE, 4, '进食速率 4 点/粮：果腹线一口 = 10 粮（平均 0.10 粮/s/只）');
  assert.ok(PET_SNACK.price > PET_FOOD_PACK.price, '通用零食 32 仍贵于口粮卡 30');
});
