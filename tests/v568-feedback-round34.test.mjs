// v5.8：敌方卷土重来成为限时任务，玩家必须主动迎战；逾期默认判负。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');
const { galacticState, starState } = await import('../src/modules/starState.js');

function base(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), {
    chapter: '8', expeditionsDone: 24, starCps: 1e6, prestige: 0, ...patch,
  });
  starState().day = 0;
  W.chooseFaction('rebel');
  W.sectorState('local').controlled = true;
  W.sectorState('mars').controlled = true;
  galacticState().lastRaidDay = -100;
}

test('v568-1 敌方卷土重来先刷任务，不迎战到期限默认判负', () => {
  base();
  galacticState().troops = 200;
  W.tickGalactic(0);
  const raid = galacticState().raid;
  assert.ok(raid, '期内刷出待迎战任务');
  assert.equal(raid.sectorId, 'mars');
  assert.equal(raid.dueDay, W.WAR?.raidResponseDays ?? 3);
  assert.equal(W.sectorState('mars').controlled, true, '任务期内不自动结算');
  starState().day = raid.dueDay;
  W.tickGalactic(0);
  assert.equal(galacticState().raid, null, '逾期任务清除');
  assert.equal(W.sectorState('mars').controlled, false, '200 兵员但未迎战仍判失守');
  assert.equal(galacticState().raidsRepelled || 0, 0, '未迎战不计击退');
});

test('v568-2 主动迎战按当前防御结算，按钮和任务卡都存在', () => {
  base();
  galacticState().troops = 200;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '刷出迎战任务');
  const war = E.warSectionHtml();
  const tasks = E.tasksSectionHtml();
  assert.ok(war.includes('data-raid-fight') && war.includes('迎战'));
  assert.ok(tasks.includes('敌方卷土重来') && tasks.includes('data-raid-fight'));
  const r = W.fightRaid();
  assert.equal(r.ok, true);
  assert.equal(r.won, true);
  assert.equal(W.sectorState('mars').controlled, true);
  assert.equal(galacticState().raidsRepelled, 1);
  assert.equal(galacticState().raid, null);
});
