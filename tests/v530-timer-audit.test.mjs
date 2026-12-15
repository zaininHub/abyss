// 5.3 计时口径：游戏内只有游戏天（1 天 = 600 游戏秒），玩法计时不再读现实时间。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gameNow, MS_PER_DAY } from '../src/core/time.js';
import { BALANCE } from '../src/data/balance.js';
import { PENDING_EXPIRE } from '../src/data/projects.js';
import { ABSOLUTE_CLOCK_PATHS, shiftAbsoluteClocks } from '../src/core/stateSchema.js';

const SRC = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('裂隙 / 项目计时不再出现 Date.now()', () => {
  for (const f of ['src/modules/rift.js', 'src/modules/projects.js']) {
    assert.ok(!/Date\.now\(\)/.test(SRC(f)), `${f} 不得再直接读现实时间`);
    assert.ok(/gameNow\(S\)/.test(SRC(f)), `${f} 应改用游戏时钟`);
  }
  const main = SRC('src/main.js');
  assert.ok(!/riftExpedition\.until = Date\.now\(\)/.test(main), '暂停恢复不再手工顺延裂隙（游戏时钟冻结）');
});

test('常量按游戏天表达：裂隙 6 天 / 首次与停留 1 天 / 深入 0.1 天 / 项目挂起 6 天', () => {
  const r = BALANCE.rift;
  assert.equal(r.spawnSec, 6 * 600);
  assert.equal(r.firstSpawnSec, 1 * 600);
  assert.equal(r.staySec, 1 * 600);
  assert.equal(r.delveDurSec, 0.1 * 600);
  assert.equal(PENDING_EXPIRE, 6 * MS_PER_DAY);
});

test('游戏时钟：显式 gameMs 优先，旧档回落到现实时间', () => {
  assert.equal(gameNow({ gameMs: 12345 }), 12345);
  const now = Date.now();
  const v = gameNow({});
  assert.ok(Math.abs(v - now) < 1000, '无 gameMs 时回落 Date.now');
});

test('主循环推进游戏时钟（暂停 / 离线冻结）', () => {
  const src = SRC('src/systems/resourceFlows.js');
  assert.match(src, /function tickGameClock\(S, dt\)/);
  assert.match(src, /S\.gameMs \+= dt \* 1000/, 'gameMs 只按运行帧累加');
});

test('gameNow 口径字段不得进绝对时钟清单（否则暂停时剩余时间凭空膨胀）', () => {
  // 实报 bug：深入剩余 103795s（约 28.8 小时）——until 用 gameNow 算、暂停时 gameMs 冻结，
  //   却仍在 ABSOLUTE_CLOCK_PATHS 里被按真实暂停时长顺延，一进一出剩余时间滚雪球。
  const gameClockPaths = ['riftExpedition.until', 'activeRift.expiresAt', '_collapseAt',
    'buffUntil', 'clickBuffUntil', 'petXpUntil', 'fuseLuckUntil'];
  for (const p of gameClockPaths) {
    assert.ok(!ABSOLUTE_CLOCK_PATHS.includes(p), `${p} 已改 gameNow 口径，不得在 ABSOLUTE_CLOCK_PATHS`);
  }
  const events = SRC('src/modules/events.js');
  for (const p of ['buffUntil', 'clickBuffUntil', 'petXpUntil', 'fuseLuckUntil']) {
    assert.ok(!new RegExp(`${p} = Date\\.now\\(\\)`).test(events), `${p} 不得用 Date.now 写入`);
  }
  // startedAt / runStartedAt 走 Date.now 算天数，必须保留顺延（v4330 约束）
  assert.ok(ABSOLUTE_CLOCK_PATHS.includes('startedAt'));
  assert.ok(ABSOLUTE_CLOCK_PATHS.includes('runStartedAt'));
});

test('暂停恢复不顺延 gameNow 计时——深入剩余时间不被真实暂停时长膨胀', () => {
  const S = {
    gameMs: 1_000_000,
    riftExpedition: { until: 1_000_000 + 60_000 }, // 深入刚开始，剩 60 游戏秒
    activeRift: { expiresAt: 1_000_000 + 600_000 },
    _collapseAt: 1_000_000 + 60_000,
    startedAt: 900_000,
  };
  shiftAbsoluteClocks(S, 3_600_000); // 模拟暂停 1 小时
  // gameMs 冻结：剩余时间应保持原值，不因真实时间顺延而膨胀
  assert.equal((S.riftExpedition.until - S.gameMs) / 1000, 60, '深入剩余仍为 60 游戏秒');
  assert.equal((S.activeRift.expiresAt - S.gameMs) / 1000, 600, '裂隙在场剩余不变');
  assert.equal((S._collapseAt - S.gameMs) / 1000, 60, '吞噬倒计时剩余不变');
  // 天数基准仍按真实暂停顺延（未回归 v4.3.29）
  assert.equal(S.startedAt, 900_000 + 3_600_000);
});
