// 5.3 职守生成与引导链：每章 7 项、奖励不越界、引导链顺序、章节推进必须过引导。
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTER_RHYTHM, rhythmOf } from '../src/data/chapterRhythm.js';
import { chapterTasks, PRESTIGE_GATES } from '../src/data/tasks.js';

globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
const { defaultState } = await import('../src/state.js');
const { chapterTasksReady, markChapterTasksCleared, guideDone } = await import('../src/modules/tasks.js');

const MAIN = CHAPTER_RHYTHM.filter(c => !c.legacy);
const PRIMARY = { abyss: 'dm', pets: 'pt', religion: 'faith', star: 'starCps', mirror: 'merit', delve: 'vs' };
const TABS = new Set(['shop', 'tech', 'relics', 'pets', 'religion', 'expedition', 'mirror', 'delve']);

// v5.2.1：ch{N}_body 下线，本章 EP 体量只作晋升解锁条件；每章 6 项。
test('每章固定 6 项：引导 3 + 日常 2 + 隐藏 1（EP 体量不再入职守）', () => {
  for (const c of MAIN) {
    const list = chapterTasks(c.chapter);
    assert.equal(list.length, 6, `第 ${c.chapter} 章应有 6 项`);
    const kinds = list.reduce((m, t) => ((m[t.kind] = (m[t.kind] || 0) + 1), m), {});
    assert.deepEqual(kinds, { guide: 3, daily: 2, hidden: 1 }, `第 ${c.chapter} 章类型配比`);
    assert.ok(!list.some(t => t.kind === 'base' || t.id.endsWith('_body')), `第 ${c.chapter} 章不应残留体量职守`);
  }
});

test('奖励只发 featured 玩法主资源或 EP/RP；每个任务都有前往深链', () => {
  for (const c of MAIN) {
    const primary = PRIMARY[c.featured];
    for (const t of chapterTasks(c.chapter)) {
      if (t.kind === 'base') assert.equal(t.reward.res, 'ep');
      else {
        assert.ok(t.reward.res === primary || t.reward.res === 'ep' || t.reward.res === 'rp',
          `第 ${c.chapter} 章 ${t.id} 奖励不得跨玩法：${t.reward.res}`);
      }
      assert.ok(t.guide && TABS.has(t.guide.tab), `${t.id} 的 guide.tab 必填且合法`);
      assert.match(t.guide.anchor, /^[#[]/, `${t.id} 应有锚点选择器`);
    }
  }
});

test('引导链顺序：guide2 依赖 guide1、guide3 依赖 guide2', () => {
  for (let ch = 1; ch <= 12; ch++) {
    const [g1, g2, g3] = chapterTasks(ch).filter(t => t.kind === 'guide');
    assert.deepEqual(g1.requires, []);
    assert.deepEqual(g2.requires, [g1.id]);
    assert.deepEqual(g3.requires, [g2.id]);
  }
});

test('章节推进：5/7 已清但引导链未完成仍不推进；补齐引导后放行', () => {
  const S = defaultState();
  S.chapter = '3';
  S._taskChapter = 3;
  S.tasks = { cleared: { 3: true }, rewarded: {}, done: {} };
  assert.equal(guideDone(3, S), false);
  assert.equal(chapterTasksReady(S), false, '引导链未完成不得推进');
  markChapterTasksCleared(S, 3);
  assert.equal(guideDone(3, S), true);
  assert.equal(chapterTasksReady(S), true);
});

test('晋升门槛与本章 EP 目标同源（前五章）', () => {
  for (const ch of [1, 2, 3, 4, 5]) {
    assert.equal(PRESTIGE_GATES[ch], rhythmOf(ch).epTarget / 2, `第 ${ch} 章门槛 = epTarget/2`);
  }
  assert.equal(PRESTIGE_GATES[6], undefined, '第 6 章起不再单设晋升门槛');
});
