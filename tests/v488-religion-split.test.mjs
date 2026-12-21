// v4.8.7 宗教建筑三阶段：
//   ① 共同香火：每线 3 座通用建筑（FP / 残页 / 宗室），分宗前共用；
//   ② 分宗：ch5/9/12 一次性二选一，另一路线永久封存；
//   ③ 对决：分宗后玩家组织 vs 系统 NPC 对立组织。
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const data = await import('../src/data/faithBuildings.js');
const FC = await import('../src/modules/faithChronicle.js');
const state = await import('../src/state.js');
const { ledgerFlush } = await import('../src/core/flowEngine.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const { S } = state;

function fresh(chapter = 6) {
  const st = state.defaultState();
  for (const k of Object.keys(st)) S[k] = st[k];
  S.chapter = String(chapter);
  S.religion.unlocked = true;
  S.faith = 1000000;
  ledgerFlush();
  return S;
}
function cultist(id, org) {
  return { id, name: `宗室·${id}`, org, output: '', mood: '正常' };
}

test('S1 共同香火数据：每线 3 座、槽位/命名/效果齐备', () => {
  assert.equal(data.CORE_BUILDINGS.length, 9);
  const names = new Set();
  for (const line of ['zhongtu', 'oulu', 'west']) {
    const list = data.coreBuildingsByLine(line);
    assert.equal(list.length, 3, `${line} 应有 3 座通用建筑`);
    assert.deepEqual(list.map(b => b.slot).sort(), ['fp', 'loyal', 'relic']);
    for (const b of list) {
      assert.ok(b.name && b.icon && b.desc && b.fx, `${b.id} 字段齐备`);
      assert.ok(!names.has(b.name), `建筑名不重复：${b.name}`);
      names.add(b.name);
      assert.ok(b.base > 0 && b.growth > 1 && b.maxLv === 5);
    }
  }
  assert.deepEqual(data.SPLIT_CHAPTER, { zhongtu: 5, oulu: 9, west: 12 });
  assert.equal(data.coreBuildingDays(data.CORE_BUILDINGS[0], 1), 1);
  assert.ok(data.coreBuildingCost(data.CORE_BUILDINGS[0], 2) > data.coreBuildingCost(data.CORE_BUILDINGS[0], 1));
});

test('S2 通用建筑按游戏天营建，同线同时只开一个工地', () => {
  fresh(3);
  FC.ensureChron();
  const b = data.CORE_BUILDINGS.find(x => x.id === 'zt_xiangtang');
  assert.ok(FC.buyCoreBuilding(b.id).ok, '开工成功');
  assert.ok(!FC.buyCoreBuilding('zt_cangjing').ok, '同线第二个工地被拒绝');
  const rec = S.religion.buildings[b.id];
  const days = data.coreBuildingDays(b, 1);
  S.religion.duty.days = days - 0.1;
  FC.stepBuildings(0);
  assert.equal(rec.lv, 0, '工期未到不完工');
  S.religion.duty.days = days;
  FC.stepBuildings(0);
  assert.equal(rec.lv, 1, '工期到点完工');
  assert.equal(rec.startedAt, null);
});

test('S3 通用效果：香火 FP、斋堂忠诚、藏经阁寻访折扣', () => {
  fresh(3);
  FC.ensureChron();
  S.religion.buildings.zt_xiangtang.lv = 3;
  S.religion.buildings.zt_zhaitang.lv = 4;
  S.religion.buildings.zt_cangjing.lv = 2;
  assert.ok(Math.abs(data.coreFpPerSec(S) - 0.03) < 1e-9, '3 级香堂 +0.03 FP/s');
  assert.ok(Math.abs(data.coreLoyalBonus('zhongtu', S) - 0.20) < 1e-9, '4 级斋堂 +20% 忠诚');
  assert.ok(Math.abs(data.coreRelicDiscount('zhongtu', S) - 0.08) < 1e-9, '2 级藏经阁 -8% 寻访成本');
});

test('S4 分宗门控：ch5 前不可分宗，ch5 分宗后另一路线封存', () => {
  fresh(4);
  FC.ensureChron();
  assert.ok(!FC.splitLine('zhongtu', 'xuanmen').ok, 'ch4 不能分宗');

  fresh(5);
  FC.ensureChron();
  const r = FC.splitLine('zhongtu', 'xuanmen');
  assert.ok(r.ok, 'ch5 可分宗');
  assert.equal(FC.chosenOrgOfLine('zhongtu'), 'xuanmen');
  assert.equal(FC.npcOf('zhongtu').org, 'riyue', '另一组织转为 NPC 对手');
  assert.equal(FC.orgChosen('xuanmen'), true);
  assert.equal(FC.orgChosen('riyue'), false, '未选路线不再是玩家组织');
  assert.ok(!FC.splitLine('zhongtu', 'riyue').ok, '分宗不可逆');
});

test('S5 互斥营建：分宗后只能建所选组织的发源地', () => {
  fresh(5);
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  assert.ok(FC.buyBuilding('xuelang').ok, '所选路线可营建');
  const bad = FC.buyBuilding('rigui');
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /另一路线/);
});

test('S6 分宗祝祷：团结路线强化 FP/宗室，对抗路线强化残页/宗室', () => {
  fresh(5);
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen'); // xuanmen = unity
  assert.ok(Math.abs(data.coreTraitMult('zhongtu', 'fp', S) - 1.2) < 1e-9);
  assert.ok(Math.abs(data.coreTraitMult('zhongtu', 'loyal', S) - 1.2) < 1e-9);
  assert.equal(data.coreTraitMult('zhongtu', 'relic', S), 1);

  fresh(5);
  FC.ensureChron();
  FC.splitLine('zhongtu', 'riyue'); // riyue = siege
  assert.equal(data.coreTraitMult('zhongtu', 'fp', S), 1);
  assert.ok(Math.abs(data.coreTraitMult('zhongtu', 'relic', S) - 1.2) < 1e-9);
  assert.ok(Math.abs(data.coreTraitMult('zhongtu', 'loyal', S) - 1.2) < 1e-9);
});

test('S7 NPC 对决：手动发起，玩家略占优时赢下对决，进入冷却', () => {
  fresh(6);
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  S.religion.buildings.xuelang.lv = 10;
  S.cultists = [cultist('a', 'xuanmen'), cultist('b', 'xuanmen')];
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 100, wins: 0, epBonus: 0, loyalty: 0 };
  S.religion.rivalry.zhongtu = { diff: 300, coolUntil: 0 };
  const oldRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const res = FC.duelRivalry('zhongtu', S);
    assert.equal(res.ok, true, res.reason || '');
  } finally {
    Math.random = oldRandom;
  }
  S.religion.duty.days += data.RIVALRY.duelDays;
  FC.stepRivalry(SEC_PER_DAY, S);
  const npc = S.religion.npc.zhongtu;
  assert.equal((npc.wins || 0) + (npc.losses || 0), 1, '发生一场对决');
  assert.ok((S.religion.orgs.xuanmen.wins || 0) > 0, '玩家获胜计胜场');
  assert.ok(S.religion.rivalry.zhongtu.coolUntil > 0, '进入冷却');
});

test('S9 通用建筑循序渐进：前置 2 级才解锁下一座', () => {
  fresh(3);
  FC.ensureChron();
  const second = data.CORE_BUILDINGS.find(x => x.id === 'zt_cangjing');
  assert.equal(data.coreBuildingUnlocked(second, S), false, '初始只开放第一座');
  const bad = FC.buyCoreBuilding('zt_cangjing');
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /升至 2 级/);
  S.religion.buildings.zt_xiangtang.lv = 2;
  assert.equal(data.coreBuildingUnlocked(second, S), true, '前置 2 级后解锁');
  assert.ok(FC.buyCoreBuilding('zt_cangjing').ok, '解锁后可开工');
});

test('S10 NPC 对决：玩家无战力时手动对决也会输，且不逐出线程', () => {
  fresh(6);
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  S.cultists = [];
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0, loyalty: 0 };
  S.religion.npc.zhongtu.power = 50;
  S.religion.rivalry.zhongtu = { diff: 300, coolUntil: 0 };
  const oldRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const res = FC.duelRivalry('zhongtu', S);
    assert.equal(res.ok, true, res.reason || '');
  } finally {
    Math.random = oldRandom;
  }
  S.religion.duty.days += data.RIVALRY.duelDays;
  FC.stepRivalry(SEC_PER_DAY, S);
  const npc = S.religion.npc.zhongtu;
  assert.equal((npc.wins || 0) + (npc.losses || 0), 1, '发生一场对决');
  assert.equal(npc.wins, 1, '玩家无战力时落败');
  assert.equal((S.religion.orgs.xuanmen.wins || 0), 0, '败方没有胜场');
  assert.ok(S.religion.rivalry.zhongtu.coolUntil > 0, '败方进入冷静期');
});
