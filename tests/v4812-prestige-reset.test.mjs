// v4.8.12 反馈（第二批）：
//   ① 去除「政策组…已开放」日志（保留 toast）；
//   ② 晋升后清空日志，新章节公告落在干净面板上；
//   ③ 晋升后宗教圣所（EP→FP 转化）默认关闭，FP/PT/DM 不携带到下一章节；
//   ④ ES 未解锁时顶部不显示；
//   ⑤ 游戏天晋升后归零（从第 0 天重新计）；
//   ⑥ 宗室未解锁时班组旁不显示「宗室」子页。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const LOG_KEY = 'abyss_idle_v2_logcache';
const { S, defaultState } = await import('../src/state.js');
const { RUN_RESET_KEYS, ABSOLUTE_CLOCK_PATHS, resetRunState } = await import('../src/core/stateSchema.js');
const { log, clearLogs } = await import('../src/core/runtime.js');
const { anchorDone, anchorShown } = await import('../src/modules/disclosure.js');
const pg = await import('../src/modules/prestige.js');
const { crossRunUpgradeSubset } = await import('../src/data/upgrades.js');

const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const prestigeSrc = readFileSync(new URL('../src/modules/prestige.js', import.meta.url), 'utf8');
const shopSrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
const { availableResKinds, spawnProject } = await import('../src/modules/projects.js');

function logCount() {
  return JSON.parse(store.get(LOG_KEY) || '[]').length;
}

test('v5.0 净化节点晋升不保留，深渊科技仍保留', () => {
  const keep = crossRunUpgradeSubset({ purifier1: 3, purifier3: 1, dmsight: 2, dmprotocol: 1, storage: 9 });
  assert.equal(keep.purifier1, undefined, '净化节点 I 应在本局重置');
  assert.equal(keep.purifier3, undefined, '净化节点 III 应在本局重置');
  assert.equal(keep.dmsight, 2, 'DM 科技跨晋升保留');
  assert.equal(keep.dmprotocol, 1, 'DM 科技跨晋升保留');
  assert.equal(keep.storage, undefined, '普通 EP 升级不保留');
});

test('L1 政策组开放不再写日志，只保留 toast', () => {
  assert.ok(!mainSrc.includes('「${g.name}」已开放'), '已移除「政策组…已开放」日志');
  assert.ok(!mainSrc.includes('可到政策页选用'), '日志尾句一并移除');
  assert.ok(mainSrc.includes('新政策组开放'), 'toast 提示保留');
});

test('L2 晋升后清空当前日志', () => {
  assert.ok(typeof clearLogs === 'function');
  log('旧日志 A', 'good');
  log('旧日志 B', '');
  assert.equal(logCount(), 2, '日志已落盘');
  clearLogs();
  assert.equal(logCount(), 0, 'clearLogs 清空缓存');
  // doPrestige 末尾调用 clearLogs：晋升过程中的日志一起清掉，等待新章节日志
  assert.match(prestigeSrc, /clearLogs\(\);\s*\n\s*return \{ gain, esg, echo, legacy \}/);
});

test('L3 FP / PT / DM 归入本局重置（不携带到下一章节）', () => {
  for (const k of ['faith', 'pt', 'dm']) assert.ok(RUN_RESET_KEYS.includes(k), `${k} 应在 RUN_RESET_KEYS`);
  const s = { faith: 12, pt: 345, dm: 678 };
  resetRunState(s, defaultState(), {});
  assert.equal(s.faith, 0);
  assert.equal(s.pt, 0);
  assert.equal(s.dm, 0);
});

test('L4 晋升后宗教圣所默认关闭', () => {
  Object.assign(S, defaultState(), {
    ep: 1e9, runEarned: 1e12, prestige: 1, prestigePoints: 1, es: 100,
    upgrades: {}, tech: {}, projects: [], cultists: [], chapter: '1',
    religion: { unlocked: true, temple: 3, templeOff: false },
  });
  const rand = Math.random;
  Math.random = () => 0.5; // 避免 10% 随机信仰影响断言
  try { pg.doPrestige('legacy'); } finally { Math.random = rand; }
  assert.equal(S.religion.templeOff, true, '圣所转化默认关闭');
  assert.equal(S.faith, 0, 'FP 已刷新');
  assert.equal(S.pt, 0, 'PT 已刷新');
  assert.equal(S.dm, 0, 'DM 已刷新');
  assert.equal(S.religion.temple, 3, '圣所等级跨局保留');
  assert.equal(logCount(), 0, '晋升结束时日志已清空');
});

test('L5 ES 未解锁（首次晋升前）顶部不显示', () => {
  const before = { resDiscovered: { es: true }, prestige: 0 };
  assert.equal(anchorDone('es', before), false, 'ES 锚点要求首次晋升');
  assert.equal(anchorShown('es', before), true, '持久标记仍会误点亮（旧口径）');
  assert.ok(mainSrc.includes("discAnchorKeys[i] === 'es'"), '顶栏 ES 改走 anchorDone 即时门控');
});

test('L6 游戏天晋升后归零，从第 0 天重新计', () => {
  assert.ok(RUN_RESET_KEYS.includes('runStartedAt'), '本局天数基准随晋升重置');
  assert.ok(ABSOLUTE_CLOCK_PATHS.includes('runStartedAt'), '暂停/弹框期间天数基准同样顺延');
  const s = { runStartedAt: 1 };
  const defs = defaultState();
  resetRunState(s, defs, {});
  assert.equal(s.runStartedAt, defs.runStartedAt, '重置为本局默认基准');
  assert.match(mainSrc, /const dayStart = S\.runStartedAt \|\| S\.startedAt;/, '顶栏天数改读本局基准');
});

test('L7 宗室未解锁时班组旁不显示宗室子页', () => {
  const crewSrc = readFileSync(new URL('../src/modules/crew.js', import.meta.url), 'utf8');
  assert.match(crewSrc, /function faithSubReady\(st = S\)/);
  assert.match(crewSrc, /line\.splitOrg && orgActive\(o\.id, st\)/, '需已分宗且组织发源地落成');
  assert.match(crewSrc, /const faithTab = religionUnlocked\(\) && faithSubReady\(st\);/, '未解锁不渲染宗室 tab');
});

test('L8 晋升未开启时，研究点 RP 加成与商店「研究与事件」不显示', () => {
  Object.assign(S, defaultState(), {
    chapter: '3', startedAt: Date.now() - 2 * 86400000, runStartedAt: Date.now() - 2 * 86400000,
    allTimeEp: 0, chEpStart: 0,
  });
  assert.equal(pg.prestigePanelVisible(), false, '本章累计产出未达阈值 → 晋升未开启');
  S.allTimeEp = 5e8;
  assert.equal(pg.prestigePanelVisible(), true, '达到阈值后开启');
  assert.match(shopSrc, /const preShown = prestigePanelVisible\(S\);/, 'RP 加成用本局晋升门控');
  assert.match(shopSrc, /prestigeOn \|\| !\['E', 'F', 'H', 'I'\]\.includes\(b\.cat \|\| ''\)/, '线程与职级（E/I）+ 研究与事件（F/H）随晋升门控过滤');
});

test('L9 晋升后资源清零：不发 DM/FP/RP 货币任务，首任务只发 EP', () => {
  Object.assign(S, defaultState(), {
    chapter: '7', prestige: 1, startedAt: Date.now() - 2 * 86400000, runStartedAt: Date.now(),
    upgrades: { rp_vault: 1, dm_vault: 1 }, religion: { unlocked: true },
    rp: 0, dm: 0, faith: 0, es: 0, projects: [], _clickTutorialDone: true, _projOnce: {},
    _riftSeen: true, riftsSealed: 1, resDiscovered: { dm: true, ep: true },
  });
  let keys = availableResKinds().map(k => `${k.key}.${k.metric}`);
  assert.ok(keys.includes('ep.gain'), 'EP 始终可发');
  assert.ok(!keys.some(k => /^(dm|fp|rp|es)\./.test(k)), '余额 0 且无产出时不发货币任务');
  S.rp = 100; S.dm = 150; S.faith = 20;
  keys = availableResKinds().map(k => `${k.key}.${k.metric}`);
  assert.ok(keys.includes('rp.spend') || keys.includes('rp.buy'), '有余额后恢复 RP 任务');
  assert.ok(keys.includes('dm.spend') || keys.includes('dm.buy'), '有余额后恢复 DM 任务');
  S.projects = [];
  assert.equal(spawnProject({ fresh: true }), true);
  assert.equal(S.projects[0].resKey, 'ep', '晋升后首任务只从 EP 类抽');
});
