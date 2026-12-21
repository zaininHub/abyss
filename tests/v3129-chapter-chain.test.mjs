// v3.12.9 章节链防回归：故事线变体分支不得在主线分叉点之前越权接管。
//
// 背景（真实浏览器实测）：主线第 1 章 + line_order + 富资产存档，3 天后 S.chapter 直接
// 变成字符串变体 '11A'，主线 1~4 章剧情整段丢失。根因是 currentChapter 的变体段在
// at === -1（当前为数字章）时从索引 0 起遍历全部变体并连续覆盖 vCur，
// 且 `return vCur || cur` 让变体盖掉主线；frameSystems 再按 chapterRank 写成字符串章。
//
// 本测试同时覆盖：① 纯函数 data/chapters.js；② 真实调用链 modules/story.js + provider。
import assert from 'node:assert/strict';
import test from 'node:test';
import { MS_PER_DAY } from '../src/core/time.js';

globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };

const { CHAPTERS, currentChapter } = await import('../src/data/chapters.js');
const provider = await import('../src/core/provider.js');
const { currentChapter: storyChapter, nextChapterOnPrestige } = await import('../src/modules/story.js');

// 富状态：让主线 2~6 章的 cond 全部成立（tech 造 30 项假钥匙，仅用于 techCount 计数）
function rich(chapter, daysAgo) {
  // v4.5.0：章节推进改为「职守全清 + 本章内晋升一次」，夹具直接视为该章职守已清
  // 5.3：chapterTasksReady 还要求引导链完成 → done 里预置每章引导任务。
  const num = parseInt(String(chapter), 10) || 1;
  const cleared = {};
  const done = {};
  for (let i = 1; i <= 18; i++) {
    cleared[i] = true;
    done[i] = { [`ch${i}_guide1`]: true, [`ch${i}_guide2`]: true, [`ch${i}_guide3`]: true };
  }
  return {
    chapter: String(chapter), chapterEnteredAt: Date.now() - daysAgo * MS_PER_DAY,
    tasks: { cleared, rewarded: {}, done }, _taskChapter: num, chapterPrestigeAt: 0,
    tech: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['t' + i, true])),
    unlockedBuildings: {}, prestige: 999, prestigePoints: 999, es: 1e6, faith: 1e6,
    expeditionsDone: 999, riftsSealed: 999, riftEmber: 1e9, dm: 1e9,
    allTimeEp: 1e18, projectsDone: 999, buildings: {}, upgrades: { warmup_node: 200 }, religion: { unlocked: true },
    wageState: { state: 'ok' }, storyline: 'line_order',
    // 5.3：世界指标门
    _epRate5d: 1e9, _rpRate5d: 1e8, cultists: [{ id: 't' }], _riftSeen: true,
    resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    resonance: { enabled: true }, policies: { route: { id: 'order_route', lv: 1 } },
    // v2.8.0 反馈⑧ 的动作门槛产物：让 8~12 章的 cond 也能成立
    delve: { unlocked: true, up: {}, xp: 120, cycleT: 0 },
    mirror: { merit: 1e6, techs: { recycle: 1 }, seen: { output: true }, allSeen: true },
    mirrorRun: { contract: 'conqueror', base: 0, council: 'output', meritBasis: 0 },
  };
}

const VARIANTS = [
  { id: '5A', name: '立誓章', desc: '需定向建筑', cond: () => false, minDays: 5 },
  { id: '6A', name: '协议草案', desc: '线专属', cond: () => true, minDays: 3 },
  { id: '7A', name: '编译器觉醒', desc: '线专属', cond: () => true, minDays: 3 },
  { id: '8A', name: '逻辑门', desc: '线专属', cond: () => true, minDays: 5 },
];
// 主线只截到 6 章，避免 7~46 章的 cond 干扰本测试关注的分叉行为
const LIST = [...CHAPTERS.filter(c => typeof c.id === 'number' && c.id <= 6), ...VARIANTS];

console.log('[v3.12.9] 章节链 / 变体分支门控');

test('C1 主线未到分叉点时，变体不得覆盖主线章节', () => {
  const S = rich(1, 3);
  const ch = currentChapter(S, LIST);
  assert.equal(typeof ch.id, 'number', '第 1 章不应被字符串变体接管');
  // v4.5.0：无天数门；数据层只看条件，一次只推进一章
  assert.equal(ch.id, 2, '第 2 章条件满足 → 只推进一章到 2，且不被变体接管');
});

test('C2 到达分叉点后进入变体分支，且一次只推进一章', () => {
  const ch = currentChapter(rich(5, 10), LIST);
  assert.equal(ch.id, '6A', '应从第一个满足条件的变体进入，而不是跳到分支末尾 8A');
});

test('C3 已在变体分支内同样逐章推进', () => {
  const ch = currentChapter(rich('6A', 10), LIST);
  assert.equal(ch.id, '7A', '6A → 7A，不应一次跳到 8A');
});

test('C4 变体条件不满足时跳过而非断链', () => {
  const list = [...CHAPTERS.filter(c => typeof c.id === 'number' && c.id <= 6),
    { id: '5A', cond: () => false, minDays: 3, name: '', desc: '' },
    { id: '6A', cond: () => false, minDays: 3, name: '', desc: '' },
    { id: '7A', cond: () => true, minDays: 3, name: '', desc: '' }];
  assert.equal(currentChapter(rich(5, 10), list).id, '7A');
});

test('C5 默认线（无变体）一次只推进一章且不回退（v4.1.0 F5 连跳防护）', () => {
  assert.equal(currentChapter(rich(2, 1), CHAPTERS).id, 3, '第 3 章条件满足 → 只推进一章到 3');
  assert.equal(currentChapter(rich(1, 3), CHAPTERS).id, 2, '第 1 章 → 第 2 章（一次一章）');
  // 不回退：第 10 章世界指标不满足时保持 9
  const stuck = rich(9, 0); stuck.mirrorRun = {}; stuck._epRate5d = 0; stuck._rpRate5d = 0;
  assert.equal(currentChapter(stuck, CHAPTERS).id, 9, '条件不满足时保持当前章，不回退');
  assert.equal(currentChapter(rich(9, 0), CHAPTERS).id, 10, '条件满足则推进一章');
});

test('C6 真实调用链（modules/story + provider 合并表）不越权', () => {
  try {
    provider._resetProvider();
    provider.setStoryline('line_order');
    provider.registerVariants({ chapters: { append: VARIANTS } });
    // 真实故事层只展示已经落盘的章节；条件满足后由晋升入口给出下一章。
    const early = storyChapter(rich(1, 3));
    assert.equal(String(early.id), '1', `未点击晋升时真实链不得把第 1 章改成 ${early.id}`);
    assert.equal(String(nextChapterOnPrestige(rich(1, 3)).id), '2', '晋升入口一次只推进到下一章');
    // 到达分叉点后，晋升入口进入变体且一次只推进一章
    const forked = storyChapter(rich(5, 10));
    assert.equal(String(forked.id), '5', '未点击晋升时仍停在第 5 章');
    assert.equal(String(nextChapterOnPrestige(rich(5, 10)).id), '6A', `晋升入口分叉结果异常：${forked.id}`);
  } finally {
    provider._resetProvider();
  }
});
