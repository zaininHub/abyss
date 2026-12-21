// v5.5.2：章节只在玩家亲自点击晋升、且本章职守已清时推进。
// 之前 modules/story.js 的 currentChapter 会在每帧自动返回下一章，
// 导致玩家没点晋升就一路被推到第八章。
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
  querySelectorAll: () => [],
};
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { fillChapterPromotion } = await import('../src/core/devCheat.js');
const story = await import('../src/modules/story.js');
const { doPrestige } = await import('../src/modules/prestige.js');
const { chapterCode } = await import('../src/core/storylineContent.js');
const { MS_PER_DAY } = await import('../src/core/time.js');

function reset(extra = {}) {
  Object.assign(S, defaultState(), extra);
  store.clear();
}

test('职守与世界指标都满足后，不点晋升仍停在当前章', () => {
  reset({ chapter: '1' });
  fillChapterPromotion(S, 1);
  assert.equal(story.currentChapter(S).id, 1, '渲染/主循环不得代写章节');
  assert.equal('1', S.chapter, 'S.chapter 保持不变');
  assert.equal(story.nextChapterOnPrestige(S).id, 2, '下一次晋升的目标章应为第 2 章');
});

test('满足条件后点击晋升，只推进一章并发放章节馈赠', () => {
  reset({ chapter: '1' });
  fillChapterPromotion(S, 1);
  doPrestige('legacy');
  assert.equal(S.chapter, '2', '晋升后进入第 2 章');
  assert.equal(story.currentChapter(S).id, 2);
  assert.ok(S.chaptersUnlocked.default.includes(chapterCode('2')), '图鉴记录第 2 章');
  assert.ok(S.rp >= 10, '第 2 章馈赠 RP 已入账');
  const logs = JSON.parse(store.get('abyss_idle_v2_logcache') || '[]');
  assert.ok(logs.some(l => String(l.h || '').includes('章节推进')), '晋升后写出章节推进日志');
  // 同一次晋升不可能连跳到第 3 章
  assert.notEqual(S.chapter, '3');
  // 未清第 2 章职守时，再晋升也不能推进
  doPrestige('legacy');
  assert.equal(S.chapter, '2', '第 2 章职守未清 → 再点晋升仍停在第 2 章');
});

test('未满足职守条件时点击晋升不推进章节', () => {
  reset({ chapter: '3' });
  S._taskChapter = 3;
  S.chapterPrestigeAt = Math.max(0, (Number(S.prestige) || 0) - 1);
  doPrestige('legacy');
  assert.equal(S.chapter, '3', '职守未清，章节不动');
});

test('晋升重置时间口径：跨章时 chapterEnteredAt 重置为当前时间', () => {
  reset({ chapter: '1', chapterEnteredAt: Date.now() - 5 * MS_PER_DAY });
  fillChapterPromotion(S, 1);
  doPrestige('legacy');
  assert.ok(Date.now() - S.chapterEnteredAt < 5000, '跨章后驻留从当前时刻重新计');
});
