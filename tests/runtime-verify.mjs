// v2.0 第三轮修复：运行时核心机制验证脚本
// 验证 P0-1 章节推进、P0-2 特殊任务、P0-3 数据接入、P1-1 门控、P1-2 死字段清理
import assert from 'node:assert';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

// 最小 DOM stub
global.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add(){}, remove(){} }, dataset: {} }), body: { classList: { add(){}, remove(){} } }, addEventListener(){} };
global.window = { addEventListener(){} };
global.performance = { now: () => Date.now() };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { S: _S, load, defaultState } = await import('../src/state.js');
const { getTechs, getBuildings, getEvents, getChapters, setStoryline, registerVariants, _resetProvider } = await import('../src/core/provider.js');
const { registerStoryline, loadStoryline, _resetStorylineManager } = await import('../src/core/storylineManager.js');
const { isStageUnlocked } = await import('../src/core/progressive.js');
const { MS_PER_DAY } = await import('../src/core/time.js'); // 2026-12-14 清理：不再硬编码 86400000（1 游戏天 = 600000ms）
const { checkGate, registerGate, _clearGates } = await import('../src/core/gates.js');
const { SPECIAL_TASKS, checkSpecialTasks, MUSEUM_STATION_IDS } = await import('../src/modules/progression.js');
const { currentChapter } = await import('../src/modules/story.js');

const slOrder = (await import('../src/storylines/line_order.js')).default;
const slAbyss = (await import('../src/storylines/line_abyss.js')).default;
const slFaith = (await import('../src/storylines/line_faith.js')).default;

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; console.log('  ✗ ' + name + ' :: ' + e.message); }
}

// 重置全局状态辅助
function freshState() {
  const s = defaultState();
  for (const k of Object.keys(s)) _S[k] = s[k];
  return _S;
}

console.log('[P0-1] 章节推进验证：字符串 chapter 与 storyline 章节比较');
{
  const S = freshState();
  t('chapter 初始值为字符串 "1"', () => assert.equal(S.chapter, '1'));
  t('默认线 currentChapter 返回数字 ID', () => {
    const ch = currentChapter(S);
    assert.equal(typeof ch.id, 'number');
    assert.equal(ch.id, 1);
  });

  // v4.5.0 起：章节推进不再有「驻留天数」门槛（用户口径：禁止用游戏天/真实天限制内容）。
  //   旧断言「驻留 0/4/6 天推进」验证的是已下线机制，2026-12-14 清理为当前数据层口径：
  //   currentChapter 是纯条件判定（章门 worldCond），一次最多推进一章且绝不回退。
  S.prestige = 2;
  S.chapterEnteredAt = Date.now();
  t('无驻留门槛：chapterEnteredAt 新旧都不影响判定', () => assert.equal(currentChapter(S).id, 1));
  t('一次调用最多推进一章（连跳防护）', () => {
    S.chapter = '1';
    const n = parseInt(String(currentChapter(S).id), 10);
    assert.ok(n <= 2, `一次最多推到第 2 章，实际 ${n}`);
  });
  t('currentChapter 绝不回退低于 S.chapter', () => {
    S.chapter = '5';
    assert.ok(parseInt(String(currentChapter(S).id), 10) >= 5, '不得回退到第 5 章之前');
    S.chapter = '1';
  });

  // 注册并切换到秩序线
  _resetStorylineManager();
  _resetProvider();
  registerStoryline(slOrder);
  loadStoryline('line_order');
  S.storyline = 'line_order';
  S._forkTriggered = true;

  t('秩序线 Provider 返回专属科技', () => {
    const techs = getTechs();
    assert.ok(techs.find(t => t.id === 'new_protocol'), '应含 new_protocol');
  });

  t('秩序线 Provider 返回专属建筑', () => {
    const blds = getBuildings();
    assert.ok(blds.find(b => b.id === 'compiler_temple'), '应含 compiler_temple');
  });

  t('秩序线 Provider 返回专属事件', () => {
    const evs = getEvents();
    assert.ok(evs.find(e => e.id === 'protocol_bug'), '应含 protocol_bug');
  });

  // v5.3：故事线已全部迁回 default（岔路口/岔线玩法下线），变体只在分叉带 [5,8] 内接管
  //   （chapters.js:235）。旧断言在 S.chapter='1' 时要求跳到 6A/7A，与分叉带防护直接冲突，已废。
  t('故事线变体不在分叉带外接管（S.chapter=1 时保持主线）', () => {
    S.chapter = '1';
    assert.equal(currentChapter(S).id, 1, '第 1 章不得被变体接管');
  });

  // v3.6.0 方向⑦：模块解锁与章节解耦，改按游玩天数推进（约 2 大块/天）
  // 2026-12-14 清理：原断言硬编码 86400000（真实日），而产品 1 游戏天 = MS_PER_DAY = 600000ms，
  //   2.6「真实日」被算成 374 游戏天，P6/P7 全解锁 → 假失败。改用 time.js 单一真源常量。
  t('渐进开放按游玩天数推进（P6 需 2.5 天，P7 需 3 天）', () => {
    const saved = S.startedAt;
    S.startedAt = Date.now() - 2.6 * MS_PER_DAY;
    assert.equal(isStageUnlocked('P6', S), true, '2.6 天：P6 解锁');
    assert.equal(isStageUnlocked('P7', S), false, '2.6 天：P7（3 天）仍锁定');
    S.startedAt = Date.now() - 3.1 * MS_PER_DAY;
    assert.equal(isStageUnlocked('P7', S), true, '3.1 天：P7 解锁');
    S.startedAt = saved;
  });

  // 深渊线验证
  _resetStorylineManager();
  _resetProvider();
  registerStoryline(slAbyss);
  loadStoryline('line_abyss');
  S.storyline = 'line_abyss';
  S.chapter = '5';
  t('深渊线 Provider 返回 chaos_born', () => {
    const techs = getTechs();
    assert.ok(techs.find(t => t.id === 'chaos_born'), '应含 chaos_born');
  });

  // 信仰线验证
  _resetStorylineManager();
  _resetProvider();
  registerStoryline(slFaith);
  loadStoryline('line_faith');
  S.storyline = 'line_faith';
  S.chapter = '5';
  t('信仰线 Provider 返回 divine_right', () => {
    const techs = getTechs();
    assert.ok(techs.find(t => t.id === 'divine_right'), '应含 divine_right');
  });
}

console.log('[P0-2] 特殊任务触发验证');
{
  const S = freshState();
  S._specialTasksDone = {};

  t('sp2_last_thread：100 线程时触发', () => {
    S.cultists = Array.from({ length: 100 }, (_, i) => ({ id: i }));
    checkSpecialTasks(S, null, null);
    assert.ok(S._specialTasksDone['sp2_last_thread'], '应触发 sp2');
  });

  // v4.3.23 反馈③：sp1 条件已从「建筑 canteen/dorm」改为「3 种工位且等级和 ≥50」
  //   （工位 = UPGRADES 中 cps>0 且非资源/集市，见 progression.js MUSEUM_STATION_IDS）。
  t('sp1_museum：3 种工位且等级和≥50 时触发', () => {
    S._specialTasksDone = {};
    const ids = MUSEUM_STATION_IDS.slice(0, 3);
    assert.equal(ids.length, 3, '工位 id 集应至少有 3 项');
    S.upgrades = { [ids[0]]: 20, [ids[1]]: 20, [ids[2]]: 10 };
    checkSpecialTasks(S, null, null);
    assert.ok(S._specialTasksDone['sp1_museum'], '应触发 sp1');
  });

  t('sp3_farewell：流失预警状态时触发（v4.3.11 收紧：dormant 不再触发）', () => {
    S._specialTasksDone = {};
    S.buildings = {};
    S.wageState = { state: 'losing', debtSec: 0, dormantSec: 2000, bufferSec: 0, loseTimer: 10 };
    S._farewellBought = true; // 达成条件含「已购买离职礼盒」（1 EP），此前测试漏设 → 恒失败
    checkSpecialTasks(S, null, null);
    assert.ok(S._specialTasksDone['sp3_farewell'], '应触发 sp3');
  });

  // v5.3 线专属任务下线（岔路口/三条故事线编制取消）：sp_order_protocol / sp_abyss_gaze /
  //   sp_faith_mission 已从 SPECIAL_TASKS 移除。旧断言要求这三条「应触发」，属过期语义，
  //   2026-12-14 改为反向锁：表内不应再有这三项，且条件齐备时也不得触发。
  //   与 smoke.test.mjs / v22-crossroad.test.mjs 的「已下线」断言同一口径。
  const LEGACY_LINE_TASKS = ['sp_order_protocol', 'sp_abyss_gaze', 'sp_faith_mission'];
  t('线专属任务已下线：SPECIAL_TASKS 不含 sp_order_protocol / sp_abyss_gaze / sp_faith_mission', () => {
    const ids = new Set(SPECIAL_TASKS.map(x => x.id));
    for (const id of LEGACY_LINE_TASKS) assert.ok(!ids.has(id), `${id} 应已从 SPECIAL_TASKS 移除`);
  });
  t('线专属任务已下线：条件齐备也不再触发', () => {
    S._specialTasksDone = {};
    S.orderRewrites = { a: 1, b: 1, c: 1 };
    S.corruption = 90;
    S.cultists = Array.from({ length: 60 }, (_, i) => ({ id: i }));
    for (const line of ['line_order', 'line_abyss', 'line_faith']) {
      S.storyline = line;
      checkSpecialTasks(S, null, null);
    }
    for (const id of LEGACY_LINE_TASKS) assert.ok(!S._specialTasksDone[id], `${id} 不应再触发`);
    S.storyline = 'default';
    S.corruption = 0;
    S.cultists = [];
  });
}

console.log('[P0-3] 故事线数据接入验证：渲染层通过 Provider 获取数据');
{
  const techSrc = fs.readFileSync(join(__dirname, '../src/modules/tech.js'), 'utf8');
  const shopSrc = fs.readFileSync(join(__dirname, '../src/modules/shop.js'), 'utf8');
  const eventsSrc = fs.readFileSync(join(__dirname, '../src/modules/events.js'), 'utf8');

  t('tech.js 不再硬编码导入 data/techs.js', () => {
    assert.ok(!techSrc.includes("from '../data/techs.js'"), 'tech.js 不应硬编码导入 techs');
    assert.ok(techSrc.includes("from '../core/provider.js'"), 'tech.js 应从 provider 导入');
  });

  t('shop.js 不再硬编码导入 BUILDINGS', () => {
    assert.ok(!shopSrc.includes("BUILDINGS } from '../data/buildings.js'"), 'shop.js 不应硬编码导入 BUILDINGS');
    assert.ok(shopSrc.includes("from '../core/provider.js'"), 'shop.js 应从 provider 导入');
  });

  // v3.7.0 起事件池唯一入口是 core/storylineContent.js（含线专属变体规范化），
  //   不再走 provider —— 旧断言「应从 provider 导入」已过期，改为断言当前唯一入口。
  t('events.js 不再硬编码导入 data/events.js', () => {
    assert.ok(!eventsSrc.includes("from '../data/events.js'"), 'events.js 不应硬编码导入 events');
    assert.ok(eventsSrc.includes("from '../core/storylineContent.js'"), 'events.js 应从 storylineContent 唯一入口取事件池');
  });
}

console.log('[P1-1] 门控系统接入验证');
{
  _clearGates();
  registerGate('test_panel', () => false, '测试锁定');

  t('checkGate 在主循环中被调用（源码断言）', () => {
    const mainSrc = fs.readFileSync(join(__dirname, '../src/main.js'), 'utf8');
    assert.ok(mainSrc.includes('checkGate'), 'main.js 应调用 checkGate');
    assert.ok(mainSrc.includes('getAllGates'), 'main.js 应调用 getAllGates');
  });

  t('checkGate 返回 false 时门控生效', () => {
    assert.equal(checkGate('test_panel'), false);
  });
}

console.log('[P1-2] storyChapter 死字段清理验证');
{
  const stateSrc = fs.readFileSync(join(__dirname, '../src/state.js'), 'utf8');
  t('defaultState 不再定义 storyChapter', () => {
    assert.ok(!stateSrc.includes('storyChapter:'), 'defaultState 应删除 storyChapter');
  });
  t('迁移代码不再兜底 storyChapter', () => {
    assert.ok(!stateSrc.includes("data.storyChapter"), '迁移不应处理 storyChapter');
  });
}

console.log('\n========================');
console.log(`运行时验证结果：${pass} 通过，${fail} 失败`);
console.log('========================');
process.exit(fail > 0 ? 1 : 0);
