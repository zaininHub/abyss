// v4.4.0 单测：分章节测试的「体验口径」换算（真实天数 / 可玩性 / 故事线）
//
// 背景：v2.8.0 是大幅改动，用户要求报告不只看预算区间，还要回答
//   ① 一章 = 几个现实天；② 本章新系统是否被真实玩到；③ 章节是否按叙事顺序推进。
// 这些口径一旦漂移（例如 1 游戏天当成 1 分钟），报告会给出完全错误的节奏结论，
// 所以把换算与判别锁进纯函数单测；页面侧的 content 采样只做字段透传，不在此测。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REAL_MINUTES_PER_GAME_DAY, REAL_DAY_CADENCES, TARGET_GAME_DAYS,
  realTimeMetrics, coverageFor, isCovered, storylineCheck, buildMetrics,
} from './chapters/_metrics.mjs';
import { MS_PER_DAY } from '../src/core/time.js';

test('v4.4.0 真实天数换算与游戏时钟同源（1 游戏天 = 10 分钟）', () => {
  // time.js 是唯一真源；_metrics 是报告口径，必须同步，否则「5~7 现实天」全部算错
  assert.equal(REAL_MINUTES_PER_GAME_DAY, MS_PER_DAY / 60000);
  assert.equal(REAL_MINUTES_PER_GAME_DAY, 10);
  // v4.4.6 用户口径：一天 6~8 小时 → 36~48 游戏天/现实天
  assert.equal(REAL_DAY_CADENCES.light6.gameDaysPerRealDay, 36);
  assert.equal(REAL_DAY_CADENCES.heavy8.gameDaysPerRealDay, 48);
  // v5.2.6（用户 12-12）：对角口径 8天×8h / 10天×6h → 360~384
  assert.deepEqual(TARGET_GAME_DAYS, [360, 384]);
});

test('v4.4.6 realTimeMetrics：6~8h/天口径 + 第 1 章放宽', () => {
  const m = realTimeMetrics(360);
  assert.equal(m.gameDays, 360);
  assert.equal(m.realMinutes, 3600);
  assert.equal(m.realHours, 60);
  assert.equal(m.realDays.light6, 10);   // 36 游戏天/现实天
  assert.equal(m.realDays.heavy8, 7.5);   // 48 游戏天/现实天
  assert.equal(m.realDays.idle, 2.5);     // 24h 挂机
  assert.equal(m.pacing, 'ok');

  assert.equal(realTimeMetrics(359).pacing, 'fast');   // 低于目标带下界
  assert.equal(realTimeMetrics(385).pacing, 'slow');   // 高于目标带上界
  assert.equal(realTimeMetrics(360).pacing, 'ok');
  assert.equal(realTimeMetrics(384).pacing, 'ok');
  // 第 1 章看解锁量（新手内容最多），下界放宽到 300 天
  assert.equal(realTimeMetrics(300, 1).pacing, 'ok');
  assert.equal(realTimeMetrics(299, 1).pacing, 'fast');
  assert.equal(realTimeMetrics(385, 1).pacing, 'slow');
  // 非法输入归零，不产生 NaN 报告
  assert.deepEqual(realTimeMetrics(undefined).gameDays, 0);
  assert.equal(realTimeMetrics(-5).realMinutes, 0);
});

test('v4.4.0 章节内容覆盖：第 2 章要异兽+晋升，第 3 章要宗教+政策', () => {
  const ch2none = coverageFor(2, {});
  assert.deepEqual(ch2none.missing.sort(), ['pet', 'prestige']);
  const ch2ok = coverageFor(2, { maxPrestige: 1, pets: 1 });
  assert.deepEqual(ch2ok.missing, []);
  assert.deepEqual(ch2ok.covered.sort(), ['pet', 'prestige']);

  const ch3 = coverageFor(3, { religion: true, policyPicks: 2, unlockedBuildings: 1 });
  assert.deepEqual(ch3.missing, []);
  assert.equal(ch3.optionalMissing.length, 0);

  const ch4 = coverageFor(4, { expeditionsDone: 1, maxEs: 12 });
  assert.deepEqual(ch4.missing, []); // 第 4 章只要求星图开张（≥1 次），expedition(≥8) 是第 5 章的主角
  assert.deepEqual(coverageFor(5, { expeditionsDone: 7 }).missing.sort(), ['expedition', 'resonance']); // 星际章差一次远征 + 未开共鸣
  assert.deepEqual(coverageFor(5, { expeditionsDone: 8, resonanceEnabled: true }).missing, []);
  assert.equal(coverageFor(99, {}).required.length, 0); // 未知章不假阴性
});

test('v4.4.0 覆盖判据逐键布尔化（缺字段不抛错）', () => {
  assert.equal(isCovered('prestige', {}), false);
  assert.equal(isCovered('prestige', { maxPrestige: 2 }), true);
  assert.equal(isCovered('esEarned', { maxEs: 0.5 }), true);
  assert.equal(isCovered('expedition', { expeditionsDone: 7 }), false);
  assert.equal(isCovered('expedition', { expeditionsDone: 8 }), true);
  assert.equal(isCovered('bazaar', { bazaarTrades: 1 }), true);
  assert.equal(isCovered('mirror', { mirrorContract: true }), true);
  assert.equal(isCovered('unknown-key', { anything: 1 }), false);
});

test('v4.4.0 故事线：只认「真实推进且不跳章」', () => {
  const ok = storylineCheck(2, { chapter: 3, storyline: 'default' }, 4);
  assert.equal(ok.advanced, true);
  assert.equal(ok.skipped, false);
  assert.equal(ok.ok, true);
  assert.equal(ok.headline, '觉醒 → 矩阵');

  // 从没进过第 3 章、直接出现在第 4 章 → 叙事断裂，单独告警
  const skipped = storylineCheck(2, { chapter: 4, storyline: 'default' }, 4, ['2', '4']);
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.ok, false);

  // v4.4.8：跑完第 3 章后继续玩到第 4 章不算跳章（ch5 实测：240 天进第 6 章，259 天进第 7 章）
  const continued = storylineCheck(2, { chapter: 4, storyline: 'default' }, 4, ['2', '3', '4']);
  assert.equal(continued.skipped, false);
  assert.equal(continued.ok, true);

  const notAdvanced = storylineCheck(2, { chapter: 2, storyline: 'default' }, 0);
  assert.equal(notAdvanced.advanced, false);
  assert.equal(notAdvanced.ok, false);

  // 非默认故事线（变体线）视为不一致
  assert.equal(storylineCheck(1, { chapter: 2, storyline: 'mirror' }, 1).ok, false);
});

test('v4.4.0 buildMetrics：报告四块口径齐全且可序列化', () => {
  const m = buildMetrics({
    chapter: 2, daysUsed: 12, advancedDay: 10,
    content: { maxPrestige: 2, pets: 1, eventsSeen: 3, totalBuys: 40, totalClicks: 900,
      projectsDone: 6, capStalls: 864, techCount: 6 },
    endSnapshot: { chapter: 3, storyline: 'default', totalBuys: 41, totalClicks: 1000 },
    stats: { capStalls: 864, prestiges: 2 },
    health: { buyFails: 1, flowErrors: 0, sysErrors: 0, panelErrs: 0, pageErrors: 0 },
  });
  assert.equal(m.pacing.gameDays, 12);
  assert.equal(m.pacing.advancedDay, 10);
  assert.equal(m.pacing.realDays.light6, 0.3);
  assert.equal(m.coverage.missing.length, 0);
  assert.equal(m.storyline.ok, true);
  assert.equal(m.playability.buyFails, 1);
  assert.equal(m.playability.prestiges, 2);
  // capStallRatio 以游戏 tick 为分母（12 天 × 60，v4.4.0 时间基座：1 游戏日 = 10 分钟）
  assert.equal(m.playability.capStallRatio, +(864 / (12 * 60)).toFixed(4));
  assert.equal(m.playability.content.pets, 1);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(m)));
});

test('health：系统/面板/页面错误必须为零才算健康', async () => {
  const { buildMetrics } = await import('../tests/chapters/_metrics.mjs');
  const base = { chapter: 10, daysUsed: 360, advancedDay: 360, content: {}, endSnapshot: {}, stats: {} };
  assert.equal(buildMetrics({ ...base, health: {} }).health.ok, true);
  const bad = buildMetrics({ ...base, health: { sysErrors: 50 } }).health;
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.issues, ['sysErrors=50']);
  assert.equal(buildMetrics({ ...base, health: { pageErrors: 1 } }).health.ok, false);
  assert.equal(buildMetrics({ ...base, health: { panelErrs: 2 } }).health.ok, false);
});
