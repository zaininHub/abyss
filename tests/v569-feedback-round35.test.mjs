// v5.8：兵营丰富为属性面板（伤兵营/修复补能/转化训练），反攻倒计时改为隐晦预警，战场属性改版。
import test from 'node:test';
import assert from 'node:assert/strict';

const logStore = new Map();
globalThis.localStorage = {
  getItem: (k) => logStore.get(k) ?? null,
  setItem: (k, v) => logStore.set(k, v),
  removeItem: (k) => logStore.delete(k),
  clear: () => logStore.clear(),
};
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} } }), body: { appendChild() {} }, addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const { STAR_THREADS } = await import('../src/data/starThreads.js');
const { WAR } = await import('../src/data/galacticWar.js');
const { galacticState, starState } = await import('../src/modules/starState.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');

function base(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), {
    chapter: '8', expeditionsDone: 24, starCps: 1e6, prestige: 0,
    starchart: {
      day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 0, seed: 1, owned: {} }, papers: {},
      threads: {}, energy: 0,
      lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
    },
  }, patch);
  W.chooseFaction('rebel');
  W.sectorState('local').controlled = true;
  W.sectorState('mars').controlled = true;
  galacticState().lastRaidDay = 0;
  starState().day = 0;
}

test('v569-1 舰队属性改为属性板，不再用点串成一行', () => {
  base();
  const html = E.warSectionHtml();
  assert.ok(html.includes('star-war-stats'), '使用属性板布局');
  assert.ok(html.includes('舰队战力') && html.includes('进攻伤害') && html.includes('反攻防御') && html.includes('我方兵员'));
  assert.ok(!html.includes('舰队战力：<b'), '不再渲染旧的句点串联行');
});

test('v569-2 反攻倒计时仅在剩余 3 天内显示，之前只留隐晦日志', () => {
  base();
  galacticState().troops = 200;
  starState().day = 3; // 距下次反攻 5 天，仍不显示倒计时
  W.tickGalactic(0);
  assert.equal(galacticState().raid, null, '未到任务期不刷任务');
  assert.ok(!E.warSectionHtml().includes('天后'), '未到 3 天内不显示倒计时');
  const logs = JSON.parse(logStore.get('abyss_idle_v2_logcache') || '[]');
  assert.ok(logs.some(e => e.h.includes('星图边缘传来零星的舰队信号')), '通过日志隐晦预警');
  const hinted = galacticState().raidHintAt;
  W.tickGalactic(0);
  assert.equal(galacticState().raidHintAt, hinted, '同一轮只提示一次');
  starState().day = WAR.raidIntervalDays - 3;
  W.tickGalactic(0);
  assert.ok(E.warSectionHtml().includes('约 3 天后'), '剩 3 天时显示倒计时');
});

test('v569-3 失守后停止产出信用点，伤兵可以治疗', () => {
  base();
  galacticState().barrackLv = 1;
  galacticState().troops = 100;
  starState().energy = 20;
  const beforeIncome = W.sectorIncomePerSec();
  starState().day = 100;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '刷出反攻任务');
  assert.equal(W.fightRaid().won, false, '防御不足失守');
  assert.equal(W.sectorState('mars').controlled, false, '失去控制权');
  assert.ok(W.sectorIncomePerSec() < beforeIncome, '失守后不再产出该星区信用点');
  assert.equal(galacticState().wounded, 15, '30% 兵员损失中一半进入伤兵营');
  const r = W.healWounded();
  assert.equal(r.ok, true);
  assert.equal(r.healed, 15);
  assert.equal(galacticState().wounded, 0);
  assert.equal(galacticState().troops, 85);
});

test('v569-4 兵营支持修复补能/转化训练，且不再显示公式文字', () => {
  base();
  galacticState().credits = 2000;
  S.starCps = 2000;
  starState().energy = 10;
  const tid = STAR_THREADS[0].id;
  starState().threads[tid] = { lv: 1, active: false, mood: '正常' };
  const r = W.refillEnergy();
  assert.equal(r.ok, true);
  assert.equal(galacticState().credits, 2000 - WAR.energyRefillCredits);
  assert.equal(starState().energy, 10 + WAR.energyRefillGain);
  const before = W.troopLevyPerDay();
  const up = W.upgradeDrill();
  assert.equal(up.ok, true);
  assert.equal(galacticState().drillLv, 1);
  assert.ok(W.troopLevyPerDay() > before, '提升线程转化率');
  const html = E.barrackSectionHtml();
  assert.ok(html.includes('伤兵营') && html.includes('修复补能') && html.includes('转化训练'));
  assert.ok(html.includes('data-wounded-heal') && html.includes('data-energy-refill') && html.includes('data-drill-up'));
  assert.ok(!html.includes('产兵：星际线程') && !html.includes('每线程每天'), '不再显示公式文字');
  assert.ok(html.includes('我方兵员') && html.includes('兵员/天') && html.includes('星际线程'));
});
