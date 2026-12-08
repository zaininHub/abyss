// v4.5.0 章节节奏重做：天数不再参与门控，节奏只由「内容量」决定。
//
// 用户口径（m01913）：「禁止使用游戏天/真实天去限制游戏内容（函数限制天数解锁等），
//   而是通过游戏数值、量来软控制天数」。因此 v4.5.0 把 minDays 全表移除，
//   章节推进 = ① 本章基础职守全部清空 ② 本章内至少晋升一次 ③ 下一章 cond 成立。
//
// 本文件锁死四条不变量：
//   A. 任何章节都不得声明 minDays / 不得再用 daysSince 做门控；
//   B. 主线 1~18 章每章都有「晋升前置职守」（gate task），章节节奏有内容抓手；
//   C. currentChapter（数据层）只做条件判定，一次调用只推进一章；
//   D. 晋升/章节推进都必须先过职守（tasks 模块），职守未清时 canPrestige=false。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHAPTERS, currentChapter } from '../src/data/chapters.js';
import { gateTasks, chapterTasksReady, prestigeTasksReady, markChapterTasksCleared } from '../src/modules/tasks.js';

globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
const { defaultState } = await import('../src/state.js');

const MAIN = CHAPTERS.filter(c => typeof c.id === 'number' && c.id >= 1 && c.id <= 18);

function rich(chapter) {
  return {
    chapter: String(chapter),
    tech: { ...Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['t' + i, true])), deep_space: true },
    unlockedBuildings: {}, prestige: 999, prestigePoints: 999, es: 1e9, faith: 999,
    expeditionsDone: 999, riftsSealed: 999, riftEmber: 1e9, dm: 1e9,
    allTimeEp: 1e21, projectsDone: 999, buildings: { end_shrine: 1 },
    upgrades: { warmup_node: 200 }, religion: { unlocked: true },
    // 5.3 世界指标门
    _epRate5d: 1e9, _rpRate5d: 1e8, cultists: [{ id: 't' }], _riftSeen: true,
    resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    wageState: { state: 'ok' }, storyline: 'default',
    delve: { unlocked: true, up: {}, xp: 120, cycleT: 0 },
    mirror: { merit: 1e6, techs: { recycle: 1 }, seen: { output: true }, allSeen: true },
    mirrorRun: { contract: 'conqueror', base: 0, council: 'output', meritBasis: 0 },
    resonance: { enabled: true },
  };
}

test('A 章节数据不再声明 minDays，也不再引入 daysSince 做门控', () => {
  for (const ch of CHAPTERS) {
    assert.equal(Object.hasOwn(ch, 'minDays'), false, `第 ${ch.id} 章仍声明了 minDays`);
  }
  const src = readFileSync(new URL('../src/data/chapters.js', import.meta.url), 'utf8');
  assert.ok(!/\bminDays\s*:/.test(src), '章节表不得再出现 minDays 字段');
  assert.ok(!/daysSince/.test(src), '章节判定不得再按天数门控');
});

test('B 主线 1~18 章每章都有晋升前置职守（内容抓手）', () => {
  for (const ch of MAIN) {
    assert.ok(gateTasks(ch.id).length >= 1, `第 ${ch.id} 章缺少晋升前置职守`);
    for (const t of gateTasks(ch.id)) {
      assert.equal(typeof t.progress, 'function', `${t.id} 缺少 progress(s)`);
      assert.ok(t.goal > 0, `${t.id} goal 必须为正`);
      assert.ok(t.name && t.desc, `${t.id} 缺少玩家向文案`);
    }
  }
});

test('B2 条件满足也只推进一章（连跳防护）', () => {
  for (const from of [1, 2, 5, 9, 14, 17]) {
    const ch = currentChapter(rich(from), CHAPTERS);
    assert.equal(ch.id, from + 1, `第 ${from} 章应只推进到 ${from + 1}，实际 ${ch.id}`);
  }
});

test('B3 条件不满足时停在本章', () => {
  const s = rich(3);
  s._epRate5d = 0; s._rpRate5d = 0; // 世界指标未达，第 4 章 cond 不成立
  assert.equal(currentChapter({ ...s, chapter: '3' }, CHAPTERS).id, 3, '第 4 章世界指标未达应停在 3');
});

test('C 职守未清时：不可晋升、不可推进章节', () => {
  const S = defaultState();
  Object.assign(S, { chapter: '3', prestige: 5, runEarned: 1e15, tech: { a: 1, b: 1, c: 1 } });
  S._taskChapter = 3;
  S.chapterPrestigeAt = 4; // 本章已晋升过一次
  assert.equal(prestigeTasksReady(S), false, '第 3 章职守未清，不得晋升');
  assert.equal(chapterTasksReady(S), false, '职守未清，不得推进章节');
});

test('C2 职守清空 + 本章晋升一次后：晋升与推进同时放行', () => {
  const S = defaultState();
  Object.assign(S, { chapter: '3', prestige: 5, runEarned: 1e15, tech: { a: 1, b: 1, c: 1 } });
  S._taskChapter = 3;
  S.chapterPrestigeAt = 4;
  markChapterTasksCleared(S, 3);
  assert.equal(prestigeTasksReady(S), true);
  assert.equal(chapterTasksReady(S), true);
});

test('C3 引导链未完成 → 章节仍不推进', () => {
  const S = defaultState();
  Object.assign(S, { chapter: '3', prestige: 5, runEarned: 1e15, tech: { a: 1, b: 1, c: 1 } });
  S._taskChapter = 3;
  S.chapterPrestigeAt = 5;
  // 只标记 5/7 项（cleared）但引导链未完成：chapterTasksReady 必须拒绝
  S.tasks = { cleared: { 3: true }, rewarded: {}, done: {} };
  assert.equal(chapterTasksReady(S), false, '引导链未完成不得推进章节');
  markChapterTasksCleared(S, 3);
  assert.equal(chapterTasksReady(S), true, '引导链补齐后放行（不再要求章内晋升）');
});

test('D 晋升面板源码仍保留「职守/回响」两段（面向玩家，不出现测试口径）', () => {
  const src = readFileSync(new URL('../src/modules/prestige.js', import.meta.url), 'utf8');
  assert.ok(src.includes('本章职守'), '晋升面板应展示本章职守');
  assert.ok(src.includes('隐藏回响'), '晋升面板应展示隐藏回响');
  // 只看玩家可见的渲染块（源码注释里保留历史说明是允许的）
  const block = src.slice(src.indexOf('export function renderPrestige'), src.indexOf('function taskRowHtml'));
  assert.ok(block.length > 200, '渲染块应存在');
  assert.ok(!/游戏天|真实天|minDays|coverage/.test(block), '玩家可见文案不得出现测试口径');
});
