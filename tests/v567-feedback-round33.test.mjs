// v5.8：自动探索研究逐星球解锁 / 兵营上限与能量 / 星球大战「敌方卷土重来」。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} } }),
  createDocumentFragment: () => ({ appendChild() {} }),
  body: { appendChild() {} },
  addEventListener() {},
};

const { S, defaultState } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');
const { STAR_THREADS } = await import('../src/data/starThreads.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const { galacticState, starState } = await import('../src/modules/starState.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');
const shop = await import('../src/modules/shop.js');

function base(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), {
    chapter: '8', expeditionsDone: 0, ep: 1e9, rp: 1e9, starCps: 1e6, prestige: 0,
    starchart: {
      day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 0, seed: 1, owned: {} }, papers: {},
      threads: {},
      lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
    },
  }, patch);
}

test('v567-1 自动探索研究按对应星际探索解锁', () => {
  base({ chapter: '5', tech: { deep_space: true }, galaxyDone: {} });
  const uMoon = BALANCE.researchUpgs.find(x => x.id === 'rp_auto_moon');
  const uMars = BALANCE.researchUpgs.find(x => x.id === 'rp_auto_mars');
  assert.equal(shop.researchResourceUnlocked(uMoon, S), true, '月球开放后可见');
  assert.equal(shop.researchResourceUnlocked(uMars, S), false, '火星需先探索月球');
  assert.equal(shop.researchUpgradeAvailable(uMars, S), false);
  S.galaxyDone = { moon: 1 };
  assert.equal(shop.researchResourceUnlocked(uMars, S), true, '月球完成后火星研究开放');
  assert.equal(shop.researchUpgradeAvailable(uMars, S), true);
});

test('v567-2 兵营提供兵员上限，产兵消耗探索能量', () => {
  base();
  W.chooseFaction('rebel');
  const tid = STAR_THREADS[0].id;
  starState().threads[tid] = { lv: 1, active: false, mood: '正常' };
  starState().energy = 10;
  assert.equal(W.troopCap(), 50, '兵营 Lv.0 上限 50');
  W.tickGalactic(SEC_PER_DAY);
  assert.ok(Math.abs(W.troopCount() - 2) < 1e-9, '1 线程每日产 2 兵员');
  assert.equal(starState().energy, 8, '每名兵员消耗 1 能量');
  galacticState().barrackLv = 1;
  assert.equal(W.troopCap(), 125, '兵营 Lv.1 上限 +75');
  starState().energy = 0;
  const before = W.troopCount();
  W.tickGalactic(SEC_PER_DAY);
  assert.equal(W.troopCount(), before, '没有能量不能产兵');
  galacticState().troops = W.troopCap();
  starState().energy = 1000;
  W.tickGalactic(SEC_PER_DAY);
  assert.equal(W.troopCount(), W.troopCap(), '兵员不超过上限');
  // 探索完成发放能量
  base({ chapter: '4' });
  S.expeditions = [{ galaxyId: 'moon', startDay: 0, durDays: 1 }];
  starState().day = 1;
  starState().energy = 0;
  E.tickExpeditions(0);
  assert.equal(starState().energy, 10, '月球探索完成 +10 能量');
  assert.ok(E.barrackSectionHtml().includes('上限'));
});

test('v567-3 敌方卷土重来影响我方兵员与星区，文案不再混入获取', () => {
  base({ chapter: '8', prestige: 0, expeditionsDone: 24 });
  W.chooseFaction('rebel');
  W.sectorState('local').controlled = true;
  W.sectorState('mars').controlled = true;
  galacticState().lastRaidDay = -100;
  starState().day = 0;
  galacticState().troops = 100;
  assert.equal(W.raidPowerFor('mars'), 190, '火星反攻战力=守军 30 + 8×20');
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '反攻先作为任务待迎战');
  assert.ok(E.warSectionHtml().includes('data-raid-fight'), '星球大战显示迎战按钮');
  assert.ok(E.tasksSectionHtml().includes('data-raid-fight'), '卷土重来出现在星际任务卡');
  assert.equal(W.fightRaid().won, false, '防御不足迎战失败');
  assert.equal(W.sectorState('mars').controlled, false, '防御不足失守');
  assert.equal(galacticState().troops, 70, '失守损失 30% 兵员');
  assert.equal(W.sectorState('mars').garrison, 15, '失守守军回填一半');
  W.sectorState('mars').controlled = true;
  galacticState().troops = 200;
  galacticState().lastRaidDay = -100;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '再次刷出待迎战任务');
  assert.equal(W.fightRaid().won, true, '200 兵员主动迎战可击退');
  assert.equal(W.sectorState('mars').controlled, true);
  const html = E.warSectionHtml();
  assert.ok(!html.includes('约 8 天后'), '未到 3 天内不显示反攻倒计时');
  assert.ok(html.includes('敌方兵员'));
  assert.ok(html.includes('获取：+0.2 信用点/s'));
  assert.ok(!html.includes('获取：+0.2 信用点/s · 敌方兵员'), '兵员不再混在获取行');
});
