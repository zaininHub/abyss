// v4.8.7 异兽隐藏投喂任务：
//   ① 每级随机 3~5 次任务，经验涨到分段节点即冻结（卡面「？？？」）；
//   ② 冻结期间照常吃粮，只是不涨经验；
//   ③ 投喂推进任务：专用零食 2 点、通用零食 1 点；
//   ④ 完成后恢复涨经验，升级时重新掷任务。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PET_QUEST, petQuestCount, petQuestNeed, petQuestHint } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');

function base(overrides = {}) {
  Object.assign(S, defaultState());
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1, hunger: 100, quest: { total: 3, done: 0, need: 0, prog: 0 }, ...overrides } };
  S.activePets = ['hamster'];
  S.pt = 100000;
  S.petFood = 1000;
  S.petSnack = 0;
  S.petSnackSpecial = {};
  S._petActs = { feed: 0, food: 0, care: 0 };
}

test('Q1 数值：每级 3~5 次、Lv1=2 点且每级 +2 点、专用 2 倍进度', () => {
  assert.equal(PET_QUEST.minPerLevel, 3);
  assert.equal(PET_QUEST.maxPerLevel, 5);
  assert.equal(PET_QUEST.specialPoints, 2);
  assert.equal(petQuestNeed(1), 2);
  assert.equal(petQuestNeed(3), 6);
  assert.equal(petQuestNeed(5), 10);
  assert.equal(petQuestNeed(10), 20);
  assert.equal(petQuestNeed(21), 42);
  assert.equal(petQuestNeed(41), 82);
  assert.equal(petQuestNeed(61), 122);
  assert.equal(petQuestNeed(81), 162);
  assert.equal(petQuestNeed(100), 200);
  // v4.8.7：3 级任务不再一包专用零食做完（6 点 = 3 包专用）
  assert.ok(petQuestNeed(3) / PET_QUEST.specialPoints >= 3, '3 级任务至少 3 包专用零食');
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(petQuestCount());
  assert.deepEqual([...seen].sort((a, b) => a - b), [3, 4, 5]);
});

test('Q2 经验分段触发：涨到第一个节点即冻结（经验钉在节点）', () => {
  base({ exp: 299 });
  P.gainPetExp(30); // 1 级经验速率 1/3 /s → +10，跨过 1200/4 = 300
  const p = S.pets.hamster;
  assert.equal(p.exp, 300, '经验被钉在分段节点');
  assert.equal(P.petQuestActive(p), true, '任务已激活（卡面转「？？？」）');
  assert.equal(p.quest.need, petQuestNeed(1), '任务需求 = 本级投喂点数');
  assert.equal(p.quest.prog, 0);
});

test('Q3 任务冻结经验但继续吃粮：饥饿回满、口粮扣减、经验不动', () => {
  base({ exp: 300, hunger: 50, quest: { total: 3, done: 0, need: 2, prog: 0 } });
  const food0 = S.petFood;
  P.gainPetExp(1);
  const p = S.pets.hamster;
  assert.equal(p.hunger, 100, '一口吃饱，照常进食');
  assert.ok(S.petFood < food0, '口粮照常消耗');
  assert.equal(p.exp, 300, '任务期间经验冻结');
  assert.equal(P.petQuestActive(p), true);
});

test('Q4 通用零食 +1 点、专用零食 +2 点，任务态不涨经验', () => {
  base({ exp: 300, quest: { total: 3, done: 0, need: 10, prog: 0 } });
  S.petSnack = 2;
  assert.ok(P.feedPet('hamster'));
  assert.equal(S.pets.hamster.quest.prog, 1.07, '通用零食按专用价格换算（2×80/150≈1.07）');
  assert.equal(S.pets.hamster.exp, 300, '任务态不涨经验');
  assert.equal(P.petQuestActive(S.pets.hamster), true);

  S.petSnackSpecial.hamster = 1;
  assert.ok(P.feedPet('hamster'));
  assert.ok(Math.abs(S.pets.hamster.quest.prog - 3.07) < 1e-9, '专用零食 +2');
  assert.equal(S.pets.hamster.exp, 300, '任务态仍不涨经验');
  assert.equal(P.petQuestActive(S.pets.hamster), true, '未投满仍激活');

  // v4.8.7：10 点需求 → 再投 4 包专用（8 点）才满
  S.petSnackSpecial.hamster = 4;
  for (let i = 0; i < 4; i++) assert.ok(P.feedPet('hamster'));
  assert.equal(P.petQuestActive(S.pets.hamster), false, '投满即完成');
  assert.equal(S.pets.hamster.quest.done, 1);
  assert.equal(S.pets.hamster.quest.prog, 0, '完成后进度清零');
  assert.equal(S._petActs.feed, 6, '加餐时光口径照常累计');
});

test('Q5 完成后恢复涨经验，直到下一个分段节点', () => {
  base({ exp: 300, quest: { total: 3, done: 1, need: 0, prog: 0 } });
  P.gainPetExp(30); // +10 → 310，未到第二节点 600
  assert.equal(S.pets.hamster.exp, 310, '任务完成后经验继续增长');
  assert.equal(P.petQuestActive(S.pets.hamster), false);
  S.pets.hamster.exp = 599;
  P.gainPetExp(30); // +10 → 跨过第二节点 600（避免大 dt 导致饥饿归零）
  assert.equal(S.pets.hamster.exp, 600, '跨过第二节点再次冻结');
  assert.equal(P.petQuestActive(S.pets.hamster), true);
});

test('Q6 升级重掷：本级任务清零、重新随机 3~5 次', () => {
  base({ exp: P.petExpNeed(1), quest: { total: 3, done: 3, need: 0, prog: 0 } });
  const r = P.levelUpPet('hamster');
  assert.equal(r.ok, true);
  const q = S.pets.hamster.quest;
  assert.equal(S.pets.hamster.level, 2);
  assert.ok(q.total >= 3 && q.total <= 5, `新等级任务数 ${q.total} 落在 3~5`);
  assert.equal(q.done, 0);
  assert.equal(q.need, 0);
  assert.equal(q.prog, 0);
});

test('Q7 旧档懒初始化：已积累经验不倒退，满经验档不会凭空触发任务', () => {
  base();
  S.pets.hamster = { icon: '🐀', name: '庭鼠', level: 1, exp: P.petExpNeed(1), gen: 1, tier: 1, hunger: 100 };
  P.gainPetExp(1);
  const p = S.pets.hamster;
  assert.ok(p.quest, '首次接触补上任务状态');
  assert.equal(p.quest.done, p.quest.total, '已越过全部分段节点');
  assert.equal(P.petQuestActive(p), false, '满经验档不凭空冻结');
  assert.ok(p.exp <= P.petExpNeed(1), '经验不倒退也不越上限');
});

test('Q9 旧档已激活任务：需求只升不降，按新公式补齐', () => {
  base({ level: 5, quest: { total: 3, done: 0, need: 2, prog: 0 } });
  S.petSnack = 5;
  P.feedPet('hamster');
  assert.equal(S.pets.hamster.quest.need, petQuestNeed(5), '旧任务需求上调到新值');
  assert.ok(S.pets.hamster.quest.prog < S.pets.hamster.quest.need, '不会因旧进度直接完成');
});

test('Q8 悬浮文案：专属互动文案 + 兜底，不显式说明投喂', () => {
  assert.match(petQuestHint('hamster', '庭鼠'), /庭鼠/);
  assert.match(petQuestHint('cat', '影猫'), /影猫/);
  assert.match(petQuestHint('fused_x', '星噬 G2'), /星噬 G2.*期待/);
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(/？？？/.test(src), '卡面出现「？？？」');
  assert.ok(/petQuestHint\(id, p\.name\)/.test(src), '任务态悬浮走异兽互动文案');
});
