// 5.3 章节节奏表：12 章排期、单高潮、常驻深渊不占 featured、四闸参数可用。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHAPTER_RHYTHM, capCeilingOf, capSoftOf, chapterGateOf, cpsSoftCapOf,
  rpRatioOf, slotCapOf, validateChapterRhythm,
} from '../src/data/chapterRhythm.js';

test('节奏表：自检无错误', () => {
  assert.deepEqual(validateChapterRhythm(), []);
});

test('1~12 章都有 featured 与唯一高潮，13~18 为 legacy', () => {
  for (let ch = 1; ch <= 12; ch++) {
    const c = CHAPTER_RHYTHM.find(x => x.chapter === ch);
    assert.ok(c.featured, `第 ${ch} 章缺 featured`);
    assert.ok(c.climax?.id, `第 ${ch} 章缺高潮`);
  }
  for (let ch = 13; ch <= 18; ch++) {
    assert.equal(CHAPTER_RHYTHM.find(x => x.chapter === ch).legacy, true);
  }
});

test('深渊只在第 1 章作为教学 featured，其它章不占名额', () => {
  for (const c of CHAPTER_RHYTHM) {
    if (c.legacy) continue;
    if (c.chapter === 1) assert.equal(c.featured, 'abyss');
    else assert.notEqual(c.featured, 'abyss');
  }
});

test('源闸：第 1 章 cpsSoftCap 由 EP 目标与预算天数反推', () => {
  const cap = cpsSoftCapOf(1);
  assert.ok(Math.abs(cap - 2e6 / (180 * 600)) < 1e-6); // v5.2.0：ch1 epTarget 2.5e7→2e6（实测 2.7e6 重标定）
  assert.equal(Number.isFinite(cap), true);
});

test('仓储与转化：软/硬上限为正，槽位上限随章节单调不减', () => {
  for (let ch = 1; ch <= 12; ch++) {
    assert.ok(capSoftOf(ch) > 0);
    assert.ok(capCeilingOf(ch) >= capSoftOf(ch));
    assert.ok(slotCapOf('star', ch) >= slotCapOf('star', ch - 1));
  }
  assert.equal(slotCapOf('star', 1), 0);
  assert.ok(slotCapOf('star', 12) >= 1);
});

test('章节门：EP 速率、RP 速率、世界模块/升级数、任务 5/7', () => {
  const gate = chapterGateOf(5);
  assert.ok(gate.epRate > 0);
  assert.equal(gate.rpRate, gate.epRate * rpRatioOf(5));
  assert.ok(gate.worldModules > 0);
  assert.ok(gate.worldUpgrades > 0);
  assert.equal(gate.tasks, '5/7');
  assert.equal(chapterGateOf(13), null);
});
