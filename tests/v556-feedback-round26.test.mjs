// v5.5（用户 12-17 第 26 轮）：星际线程 CPS 耗速下调 / 探索 CPS 奖励提高 /
// 返航结算与面板统一口径 / 相关 Wiki 文案同步。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
};
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { S, defaultState } = await import('../src/state.js');
const { STAR_THREADS, starThreadDrain } = await import('../src/data/starThreads.js');
const E = await import('../src/modules/expedition.js');
const T = await import('../src/modules/starThreads.js');

function setup(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), {
    chapter: '4', tech: { deep_space: true }, upgrades: { rp_vault: 1, pt_vault: 1 },
    ep: 1e9, rp: 1e6, pt: 1e5, expeditions: [], expeditionsDone: 0, galaxyDone: {}, colonies: {},
    starCps: 0, starRes: {}, jumpUses: 0, fuelMode: false, rpTheories: {},
    activePets: [], pets: {}, tidePhase: 1,
  }, patch);
  if (patch.starchart === undefined) S.starchart = { day: 0, fuelUnlocked: false };
}

test('v556-1 线程 CPS 耗速大幅下调：4★ 0.02/s，5★ 0.05/s', () => {
  for (const t of STAR_THREADS) {
    assert.equal(t.cps, t.rarity === 5 ? 0.05 : 0.02, `${t.name} 的耗速应已下调`);
    assert.equal(starThreadDrain(t, { lv: 1 }), t.cps, 'Lv1 耗速等于基础值');
  }
  const luke = STAR_THREADS.find(t => t.id === 'st_luke');
  assert.ok(Math.abs(starThreadDrain(luke, { lv: 10 }) - 0.05 * 1.9) < 1e-9, 'Lv10 仍按 +10%/级');
});

test('v556-2 探索 CPS 基础奖励提升到原来的 25 倍', () => {
  assert.deepEqual(E.GALAXIES.map(g => g.cps), [50, 250, 1000, 5000, 20000, 75000]);
});

test('v556-3 单条 5★ 线程一整天耗速不超过一次月球探索奖励', () => {
  const moon = E.GALAXIES.find(g => g.id === 'moon');
  for (const t of STAR_THREADS) {
    assert.ok(starThreadDrain(t, { lv: 1 }) * 600 <= moon.cps,
      `${t.name} 一天（600 秒）耗速应 <= 月球一次探索 ${moon.cps} CPS`);
  }
});

test('v556-4 返航结算与面板共用 expeditionCpsReward（含探索线加成）', () => {
  setup({ starchart: { day: 0, fuelUnlocked: false, lines: { explore: { lv: 3, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } } });
  const moon = E.GALAXIES.find(g => g.id === 'moon');
  assert.equal(E.expeditionCpsReward(moon), 62, '50 × 探索线 Lv3 +24% = 62');
  const r = E.launchExpedition('moon');
  assert.equal(r.ok, true);
  assert.equal(S.expeditions[0].durDays, 0.85);
  E.tickExpeditions(510);
  assert.equal(S.starCps, 62, '结算必须与面板显示一致');
  assert.equal(S.expeditionsDone, 1);
});

test('v556-5 线程真实扣费：5★ 线程运行 1 游戏天只扣 30 CPS', () => {
  setup({
    starCps: 1000,
    starchart: {
      day: 0, fuelUnlocked: false,
      threads: { st_luke: { lv: 1, active: true, line: 'explore', mood: '正常' } },
      lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
    },
  });
  assert.equal(T.starDrainPerSec(), 0.05);
  T.tickStarThreads(600);
  assert.equal(S.starCps, 970, '600 秒 × 0.05 = 30 CPS');
  assert.ok(S.starchart.lines.explore.points > 0, '线程继续产出线路进度');
});

test('v556-6 Wiki 文案与新机制一致', () => {
  const wiki = readFileSync(new URL('../src/data/wiki.js', import.meta.url), 'utf8');
  assert.ok(wiki.includes('4★ 0.02 CPS/s、5★ 0.05 CPS/s'), '写明线程新耗速');
  assert.ok(wiki.includes('月球 50 → 仙女座 75,000'), '写明探索新奖励区间');
  assert.ok(!wiki.includes('殖民地按秒产 RP'), '不再声称殖民地按秒产 RP');
  assert.ok(!wiki.includes('每秒燃烧 2 CPS 换全局产出 ×1.5'), '燃料模式不再声称放大全局');
  assert.ok(!wiki.includes('建殖民地滚 RP'), '不再保留殖民地滚 RP 的旧取舍');
});
