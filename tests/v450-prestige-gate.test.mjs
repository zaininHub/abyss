// v4.6.0：晋升经济准入门槛——本章累计产出达到门槛后，晋升模块才出现。
// 门槛 = 该章「最快玩法」资源量的一半（约 4 天量），门槛本身不在面板里展示。
import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESTIGE_GATES, prestigeGate, chapterEp, chapterTasks } from '../src/data/tasks.js';
import { prestigeGateOpen } from '../src/modules/tasks.js';

test('v4.6.0 经济准入门槛：前两章 = 本章 EP 职守的一半；3~5 章按半程自然产量单列', () => {
  for (const ch of [1, 2]) {
    const body = chapterTasks(ch).find(t => t.id === `ch${ch}_body`);
    assert.ok(body, `第 ${ch} 章应有 EP 体量职守`);
    assert.equal(prestigeGate(ch), body.goal / 2, `第 ${ch} 章门槛应为 body 目标的一半`);
  }
  // 3~5 章改为玩法体量职守，门槛不再由 body 推导，按「半程自然产量」单独标定
  for (const ch of [3, 4, 5]) assert.ok(prestigeGate(ch) > 0, `第 ${ch} 章应有经济准入门槛`);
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
  assert.ok(gs[0] >= 1e7 && gs[0] < 1e8, '第 1 章：千万级');
  assert.ok(gs[2] >= 1e8 && gs[2] < 1e10, '第 3 章：亿级');
  assert.ok(gs[4] >= 1e10 && gs[4] < 1e12, '第 5 章：百亿级（改为玩法体量后，不再到亿亿级）');
});
