// v4.8.7 隐藏异兽：达成条件才出现，不展示条件；日志只给含蓄提示
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { HIDDEN_PETS, hiddenPetEvents, enqueueHiddenPets, hiddenPetLogTick, petBaseMult, petReligionRelicDiscount, petReligionStepDiscount, petGenericSnackExpMult } = await import('../src/data/pets.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const { isUnlocked, feedPet } = await import('../src/modules/pets.js');
const { PET_SNACK } = await import('../src/data/pets.js');

function fresh() {
  Object.assign(S, defaultState());
  S._petActs = { feed: 0, food: 0, care: 0 };
  delete S._hiddenPetSeen;
  delete S._hiddenPetHinted;
  delete S._hiddenPetLogQueue;
  delete S._hiddenPetLogClock;
}

test('H1 隐藏异兽默认不可见/不可购买', () => {
  fresh();
  assert.equal(HIDDEN_PETS.length, 3);
  assert.deepEqual(HIDDEN_PETS.map(p => p.scope).sort(), ['religion', 'religion', 'world'], '分为宗教 / 大世界');
  for (const p of HIDDEN_PETS) assert.equal(isUnlocked(p), false, `${p.id} 未达成条件不应可见`);
});

test('H2 投喂 50/100 次：一次含糊提示 + 一次揭示，且不重复', () => {
  fresh();
  S._petActs.feed = 49;
  assert.equal(hiddenPetEvents(S).length, 0);
  S._petActs.feed = 50;
  const hint = hiddenPetEvents(S);
  assert.equal(hint.length, 1);
  assert.equal(hint[0].id, 'table_guest');
  assert.equal(hint[0].type, 'hint');
  assert.equal(hiddenPetEvents(S).length, 0, '提示只写一次');
  S._petActs.feed = 100;
  const reveal = hiddenPetEvents(S);
  assert.equal(reveal.length, 1);
  assert.equal(reveal[0].id, 'table_guest');
  assert.equal(reveal[0].type, 'reveal');
  assert.equal(hiddenPetEvents(S).length, 0, '揭示只写一次');
});

test('H3 残页补全 / 分宗揭示隐藏异兽', () => {
  fresh();
  S.religion.chron = { lines: { zhongtu: { pages: 2, splitOrg: null } } };
  let ev = hiddenPetEvents(S);
  assert.ok(ev.some(e => e.id === 'relic_moth' && e.type === 'hint'), '残页 2/3 给含糊提示');
  S.religion.chron.lines.zhongtu.pages = 3;
  ev = hiddenPetEvents(S);
  assert.ok(ev.some(e => e.id === 'relic_moth' && e.type === 'reveal'), '残页补全揭示');
  S.religion.chron.lines.zhongtu.splitOrg = 'xuanmen';
  ev = hiddenPetEvents(S);
  assert.ok(ev.some(e => e.id === 'schism_witness' && e.type === 'reveal'), '分宗揭示');
});

test('H4 宗教系走宗教机制、大世界系走玩法规则', () => {
  fresh();
  S.activePets = ['relic_moth'];
  assert.equal(petReligionRelicDiscount(S), 0.08, '残页蠹：残页寻访 -8%');
  S.activePets = ['schism_witness'];
  assert.equal(petReligionStepDiscount(S), 0.10, '分宗见证者：本线推进 FP -10%');
  assert.equal(petBaseMult('schism_witness', 'exp'), 1, '宗教系不走数值乘区');
  S.activePets = ['table_guest'];
  assert.equal(petGenericSnackExpMult(S), 2, '斋堂食客：通用零食经验翻倍');
  assert.equal(petGenericSnackExpMult({ activePets: [] }), 1, '未出战不翻倍');
  const tg = HIDDEN_PETS.find(p => p.id === 'table_guest');
  assert.equal(tg.price, 32000, '斋堂食客价格 ×10');
  assert.equal(tg.desc, '出战 通用零食经验翻倍');
  assert.equal(petBaseMult('relic_moth', 'exp'), 1, '宗教系不再走数值乘区');
  assert.equal(petBaseMult('table_guest', 'click'), 1, '大世界系不再走数值乘区');
});

test('H6 斋堂食客出战时，通用零食投喂经验 ×2', () => {
  fresh();
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 100 } };
  S.activePets = [];
  S.petSnack = 1;
  assert.ok(feedPet('hamster'));
  assert.equal(S.pets.hamster.exp, PET_SNACK.exp, '常规：通用零食 +60 经验');
  S.pets.hamster.exp = 0;
  S.petSnack = 1;
  S.activePets = ['table_guest'];
  assert.ok(feedPet('hamster'));
  assert.equal(S.pets.hamster.exp, PET_SNACK.exp * 2, '斋堂食客出战：+120 经验');
});

test('H5 隐藏异兽日志按游戏天逐条出现', () => {
  fresh();
  S._petActs.feed = 50;
  enqueueHiddenPets(S);
  assert.equal(S._hiddenPetLogQueue.length, 1, '接近条件时先入队');
  assert.equal(hiddenPetLogTick(S, SEC_PER_DAY - 1), null, '不足一个游戏天不写日志');
  const first = hiddenPetLogTick(S, 1);
  assert.equal(first.id, 'table_guest');
  assert.equal(first.type, 'hint');
  assert.equal(S._hiddenPetLogQueue.length, 0);
  assert.equal(hiddenPetLogTick(S, 1), null);
});
