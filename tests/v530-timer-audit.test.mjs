// 5.3 计时口径：游戏内只有游戏天（1 天 = 600 游戏秒），玩法计时不再读现实时间。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gameNow, MS_PER_DAY } from '../src/core/time.js';
import { BALANCE } from '../src/data/balance.js';
import { PENDING_EXPIRE } from '../src/data/projects.js';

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
