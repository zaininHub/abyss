// v5.7（用户 12-18 第 31 轮反馈）：堂口等级联动冷静期/奖惩、精简兵营与战页文案、统一“天”口径。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const { S, defaultState } = await import('../src/state.js');
const FC = await import('../src/modules/faithChronicle.js');
const { RIVALRY } = await import('../src/data/faithBuildings.js');
const { DUTY } = await import('../src/data/faithCampaigns.js');
const { ledgerFlush } = await import('../src/core/flowEngine.js');

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d, { chapter: '6' });
  S.religion.unlocked = true;
  ledgerFlush();
}

test('v565-1 堂口等级缩短冷静期并放大对决奖惩', () => {
  assert.equal(FC.duelCoolDays(0), RIVALRY.coolDays);
  assert.equal(FC.duelCoolDays(3), 6);
  assert.equal(FC.dutyCoolDays(0), DUTY.coolDays);
  assert.equal(FC.dutyCoolDays(3), 2);
  assert.equal(FC.duelStakeMult(0), 1);
  assert.equal(FC.duelStakeMult(2), 1.4);

  fresh();
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  S.religion.buildings.xuelang.lv = 10;
  S.cultists = [
    { id: 'a', name: '宗室·a', org: 'xuanmen', output: '', mood: '正常' },
    { id: 'b', name: '宗室·b', org: 'xuanmen', output: '', mood: '正常' },
  ];
  S.religion.orgs.xuanmen = { lv: 2, startedAt: null, chips: 1000, wins: 0, loyalty: 0 };
  S.religion.rivalry.zhongtu = { diff: 300, coolUntil: 0 };
  const oldRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const startDay = S.religion.duty.days;
    assert.equal(FC.duelRivalry('zhongtu', S).ok, true);
    S.religion.duty.days = startDay + RIVALRY.duelDays;
    FC.stepRivalry(0, S);
    const r = S.religion.rivalry.zhongtu;
    assert.equal(r.duel, null);
    assert.equal(r.coolUntil, startDay + RIVALRY.duelDays + FC.duelCoolDays(2), 'Lv.2 冷却缩短到 9 天');
    assert.equal(S.religion.orgs.xuanmen.chips, 1350, 'Lv.2 胜方 +350 筹码');
  } finally {
    Math.random = oldRandom;
  }
});

test('v565-2 宗室文案：胜负直观、冷静期不重复、不再出现“游戏天”', () => {
  const rel = read('../src/modules/religions.js');
  assert.ok(rel.includes('对决战绩：胜 ${po.wins || 0} · 负 ${npc.wins || 0}'));
  assert.ok(rel.includes('对决战绩：${orgs[0].def.name} 胜 ${winsA} · ${orgs[1].def.name} 胜 ${winsB}'));
  assert.ok(!rel.includes('胜场 ${player.name}'));
  assert.ok(!rel.includes('对抗 · 剩余 ${coolLeft} 天'), '最近战果不再重复冷静期');
  assert.ok(rel.includes('冷静期与奖惩随堂口等级变化'));
});

test('v565-3 兵营与星区文案精简，玩家可见时长统一为“天”', () => {
  const exp = read('../src/modules/expedition.js');
  assert.ok(!exp.includes('每名兵员提供'));
  assert.ok(!exp.includes('本轮可攻克'));
  assert.ok(!exp.includes('预计 ${kills} 轮攻克'));
  assert.ok(exp.includes('兵员/天'));
});
