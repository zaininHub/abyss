// v5.7（用户 12-18 第 29 轮反馈）：
// 宗室对决改为消耗 3 游戏天的拔河，进度条按双方战力逐日推进到点结算。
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
const { ledgerFlush } = await import('../src/core/flowEngine.js');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d, { chapter: '6' });
  S.religion.unlocked = true;
  ledgerFlush();
}

test('v563-1 宗室对决消耗游戏天，拔河条推进并由位置结算胜负', () => {
  fresh();
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  S.religion.buildings.xuelang.lv = 10;
  S.cultists = [
    { id: 'a', name: '宗室·a', org: 'xuanmen', output: '', mood: '正常' },
    { id: 'b', name: '宗室·b', org: 'xuanmen', output: '', mood: '正常' },
  ];
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 100, wins: 0, epBonus: 0, loyalty: 0 };
  S.religion.rivalry.zhongtu = { diff: 300, coolUntil: 0 };
  const oldRandom = Math.random;
  Math.random = () => 0.5;
  try {
    const startDay = S.religion.duty.days;
    assert.ok(FC.powerOf('xuanmen', S) > (S.religion.npc.zhongtu.power || 0), '夹具里玩家更强');
    const res = FC.duelRivalry('zhongtu', S);
    assert.equal(res.ok, true, res.reason || '');
    const r = S.religion.rivalry.zhongtu;
    assert.ok(r.duel, '发起后进入拔河阶段');
    assert.equal(r.coolUntil || 0, 0, '拔河结束前不进入冷却');

    S.religion.duty.days += RIVALRY.duelDays / 2;
    FC.stepRivalry(0, S);
    assert.ok(r.duel, '未到结束日不结算');
    assert.ok(r.duel.pos > 0, '玩家更强，拔河条偏向左侧');
    assert.equal(S.religion.orgs.xuanmen.wins || 0, 0, '中途不落胜场');
    assert.equal((S.religion.npc.zhongtu.wins || 0) + (S.religion.npc.zhongtu.losses || 0), 0);

    S.religion.duty.days = startDay + RIVALRY.duelDays;
    FC.stepRivalry(0, S);
    assert.equal(r.duel, null, '到点结束拔河');
    assert.equal(r.coolUntil, startDay + RIVALRY.duelDays + RIVALRY.coolDays, '结算后写冷静期');
    assert.ok((S.religion.orgs.xuanmen.wins || 0) > 0, '强侧赢下拔河');
    assert.ok(r.lastResult && r.lastResult.win === true, '记录最近战果');
  } finally {
    Math.random = oldRandom;
  }
});

test('v563-2 宗教面板带拔河进度条并在原地刷新', () => {
  const src = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
  assert.match(src, /function rivalTugHtml/);
  assert.match(src, /data-rival-tug/);
  assert.match(src, /data-rival-tug-knot/);
  assert.match(src, /对决中 · 剩余 \$\{duelLeft\} 天/);
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.religion-tug-track/);
  assert.match(css, /\.religion-tug-knot/);
});
