// v4.6.0：晋升经济准入门槛——本章累计产出达到门槛后，晋升模块才出现。
// 门槛 = 该章「最快玩法」资源量的一半（约 4 天量），门槛本身不在面板里展示。
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESTIGE_GATES, prestigeGate, chapterEp, chapterTasks } from '../src/data/tasks.js';
import { prestigeGateOpen } from '../src/modules/tasks.js';

// v5.2.1：本章累计产出 EP 只作为晋升面板 / 晋升的解锁条件（prestigeGateOpen），不再是职守。
test('v4.6.0 经济准入门槛：体量职守下线，门槛仍由 epTarget 派生', () => {
  for (const ch of [1, 2, 3, 4, 5]) {
    assert.ok(!chapterTasks(ch).some(t => t.id === `ch${ch}_body`), `第 ${ch} 章不应再有 EP 体量职守`);
    assert.ok(prestigeGate(ch) > 0, `第 ${ch} 章仍应有晋升解锁门槛`);
  }
  for (const ch of [13, 14, 15, 16, 17, 18]) {
    assert.ok(!chapterTasks(ch).some(t => t.id === `ch${ch}_body` || t.id === 'ch18_ascend'), `第 ${ch} 章不应残留 EP 体量职守`);
  }
});

test('v4.6.0 无门槛章节直接开放', () => {
  assert.equal(prestigeGate(6), 0);
  assert.equal(prestigeGate(19), 0);
  assert.equal(prestigeGateOpen({ chapter: '6', allTimeEp: 0, chEpStart: 0 }), true);
});

test('v4.6.0 chapterEp 只算本章增量', () => {
  assert.equal(chapterEp({ allTimeEp: 10_000_000, chEpStart: 4_000_000 }), 6_000_000);
  assert.equal(chapterEp({ allTimeEp: 0, chEpStart: 0 }), 0);
});

test('v4.6.0 门槛未达时晋升不可用，达到后开放', () => {
  const gate = PRESTIGE_GATES[2];
  assert.equal(prestigeGateOpen({ chapter: '2', allTimeEp: gate - 1, chEpStart: 0 }), false);
  assert.equal(prestigeGateOpen({ chapter: '2', allTimeEp: gate, chEpStart: 0 }), true);
  // 门槛按「本章增量」判定：已计入历史的部分不重复算，所以门槛不会被反复刷
  assert.equal(prestigeGateOpen({ chapter: '2', allTimeEp: gate + 1, chEpStart: 2 }), false);
});

test('v4.6.0 门槛覆盖前五章且与各章产量同量级', () => {
  const gs = [1, 2, 3, 4, 5].map(prestigeGate);
  assert.equal(gs.length, 5);
  for (const g of gs) assert.ok(g > 0, '前五章都应有经济准入门槛');
  // 门槛只与本章产量同量级比较（第 2 章产量低于第 1 章，不做跨章单调假设）
  // v5.2.0：章节 epTarget 按实测重标定（ch1 2.5e7→2e6、ch5 2e10→6e8），门槛 = epTarget/2 同源下移。
  //   量级断言保留「不跨章单调」的语义，只放宽档位。
  // v5.2.6：epTarget 改「2 × 实测 chEp@372」，门槛随之落到 1e7~3e8 档（不再有亿级以上的空门）
  assert.ok(gs[0] >= 1e6 && gs[0] < 1e8, '第 1 章：千万级（首升 need 6e6 的量级）');
  assert.ok(gs[2] >= 1e7 && gs[2] < 1e9, '第 3 章：千万~亿级');
  assert.ok(gs[4] >= 1e8 && gs[4] < 1e10, '第 5 章：亿级');
  // 门槛必须低于该章 372 天的累计产出上限（否则永远开不了）：用 epTarget/2 与 epTarget 同源保证
  for (let ch = 1; ch <= 5; ch++) assert.ok(prestigeGate(ch) < 5e8);
});
