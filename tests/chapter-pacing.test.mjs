import test from 'node:test';
import assert from 'node:assert/strict';
import { prestigeNeedFor } from '../src/data/curve.js';
import { chapterTasks, chapterEp } from '../src/data/tasks.js';
import { syncTasks } from '../src/modules/tasks.js';

test('高晋升旧档：九章后门槛逐章递增，不再无限复利；普通新档不涨价', () => {
  let last = 0;
  for (let chapter = 9; chapter <= 18; chapter++) {
    const need = prestigeNeedFor(350, String(chapter));
    assert.ok(need > last && need <= 2.5e10);
    assert.equal(prestigeNeedFor(1, chapter), prestigeNeedFor(1));
    last = need;
  }
  assert.equal(prestigeNeedFor(350, 8), prestigeNeedFor(350));
});

test('章节累计目标：只计算换章后的产出，同章重写保留基线', () => {
  const state = { chapter: '12', expeditionsDone: 30, allTimeEp: 1e10 };
  syncTasks(state);
  state.expeditionsDone += 5;
  state.allTimeEp += 8e9;
  state.prestige = 100;
  syncTasks(state);
  assert.equal(chapterEp(state), 8e9);
  assert.equal(chapterTasks(12)[2].progress(state), 5);
  state.chapter = '13';
  syncTasks(state);
  assert.equal(chapterEp(state), 0);
  assert.equal(state._chTaskBase.expeditionsDone, 35);
});
