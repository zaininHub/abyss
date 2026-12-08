// v4.2.6 分章节测试体系 · 单测护栏（方案文档步骤 5）
//
// 锁死三类不变量（纯 Node，不依赖浏览器）：
//   A. 预算表条目完整性：1~18 章无缺、区间形状合法；
//   B. 预算值与公式重算一致：es/prestigeNeed 推导口径不被静默改动；
//   C. 链式可达性：上一章预算的「晋升产出」必须足以满足下一章 cond 的晋升类门槛
//      （防预算表自身把主线线性链弄断——v4.0.0 终章断链教训的预算侧镜像）；
//   D. 快照键一致性：run-range.mjs 页面侧内联 KEYS 与 _snapshot.mjs SNAPSHOT_KEYS 同步。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUDGET, MAIN_CHAPTERS, budgetIntegrity } from './chapters/budget.mjs';
import { SNAPSHOT_KEYS, PROGRESS_KEYS } from './chapters/_snapshot.mjs';
import { CROSS_RUN_KEYS } from '../src/core/stateSchema.js';
import { CHAPTERS } from '../src/data/chapters.js';
import { powerScale } from '../src/core/pricing.js';

const need = p => Math.floor(powerScale({ base: 3e9, exponent: 1.5, index: p }));
const esAt = runEarned => Math.floor(Math.sqrt(runEarned / 2e7));

test('A1. 预算表 1~18 章条目完整且形状合法', () => {
  const r = budgetIntegrity();
  assert.equal(r.ok, true, `缺失/非法条目：${JSON.stringify(r.missing)}`);
  for (let n = 1; n <= MAIN_CHAPTERS; n++) {
    const b = BUDGET[n];
    for (const key of ['es', 'pp', 'rp']) {
      assert.ok(Array.isArray(b[key]) && b[key].length === 2
        && b[key][0] >= 0 && b[key][0] <= b[key][1], `ch${n}.${key} 区间非法`);
    }
  }
});

test('A2. MAIN_CHAPTERS 与 chapters.js 主线一致（1~18）', () => {
  const mainIds = CHAPTERS.filter(c => typeof c.id === 'number' && c.id >= 1 && c.id <= 18).map(c => c.id);
  assert.deepEqual(mainIds, Array.from({ length: MAIN_CHAPTERS }, (_, i) => i + 1));
});

test('B1. 第 1 章 ES 预算下界 ≤ 公式推导首两升 ES 合计', () => {
  // 首升 runEarned≈need(0)=3e9 → ES≈12；二升 need(1)=8.49e9 → ES≈20；合计≈32
  const two = esAt(need(0)) + esAt(need(1));
  assert.ok(two >= BUDGET[1].es[0], `公式推导 ES 合计 ${two} 应落在预算下界 ${BUDGET[1].es[0]} 之上`);
  // v4.3.6 口径反转：区间上界只作观察（esDelta 锁下界），不再断言推导值 ≤ 上界。
});

test('B2. 各章「单次晋升 ES 增量」随章号单调不减（幂律 presteeNeed 的必然结论）', () => {
  let prev = 0;
  for (let n = 1; n <= 14; n++) {
    const p0 = BUDGET[n] && entryStartPrestige(n);
    if (p0 == null) continue;
    const es = esAt(need(p0));
    assert.ok(es >= prev, `ch${n} 起点晋升 ES(${es}) 不应低于上一章(${prev})`);
    prev = es;
  }
});

test('C1. 预算链：carry 锚点 + rush 推导满足晋升类章节门槛（v4.3.5 口径反转）', () => {
  // 晋升类门槛：第 2(>=2)/7(>=15)/8(>=40)/13(>=70)/14(>=130)/15(>=260) 章
  // v4.3.5 反转：口径从「minPrestige 累计下界」改为「carry 锚点 + rush 推导」——
  //   实测（ch5 D12 / ch4 D75）晋升周期在 carry ES 复利下 ≈3~25 天，rush 章门槛若当章
  //   不可达会顺延下一章（门槛堆积），预算按「reach=门槛即成功」标定：
  //   断言改为「本章输出锚点 carry.prestige + 顺延余量（下一章冲刺 Δ8）≥ 门槛」，
  //   只拦「链条整体永不可达」的断链（ch8 承接 ch7 顺延、ch14/15 同理）。
  const gates = { 2: 2, 7: 15, 8: 40, 13: 70, 14: 130, 15: 260 };
  // 门槛 N 可达 = 三章窗口内任一输出锚点 ≥ 门槛（N-1 章末提前跨越 / N 章内冲线 / 顺延 N+1 章）。
  //   carry.prestige 是下界锚点（链式只垫底不封顶），rush 形态下真实值远高于锚点。
  for (const [gateStr, threshold] of Object.entries(gates)) {
    const N = Number(gateStr);
    const anchors = [BUDGET[N - 1], BUDGET[N], BUDGET[N + 1]]
      .filter(Boolean).map(b => b.carry.prestige);
    const best = Math.max(...anchors);
    assert.ok(best >= threshold,
      `ch${N} 门槛 prestige>=${threshold}：三章窗口锚点 [${anchors.join(', ')}] 最高 ${best} 应可达`);
  }
  // 终局锚点兜底：ch16 输出 ≥ ch15 门槛（260 由 ch15~16 连续冲刺跨越）
  assert.ok(BUDGET[16].carry.prestige >= 260,
    `ch16 输出锚点 carry.prestige(${BUDGET[16].carry.prestige}) 应兜底覆盖 ch15 门槛 260`);
});

test('C2. 第 11 章改为世界指标门；ES 配额仍可累计（不再作为章节门槛）', async () => {
  const { esQuota } = await import('../src/data/rewardCaps.js');
  let es = 0;
  for (let n = 5; n <= 11; n++) es += esQuota(n);
  assert.ok(es >= 150, `第 5~11 章 ES 配额累计 ${es} 应 ≥ 150（玩法深度钥匙仍够用）`);
  const { CHAPTERS } = await import('../src/data/chapters.js');
  const ch11 = CHAPTERS.find((c) => parseInt(c.id, 10) === 11);
  assert.ok(ch11 && typeof ch11.cond === 'function', '第 11 章应有可求值的 cond');
  assert.equal(ch11.cond({ es: 150 }), false, '5.3：纯 ES 存量不再放行第 11 章');
  assert.equal(ch11.cond({
    chapter: '10', _epRate5d: 1e9, _rpRate5d: 1e8, upgrades: { warmup_node: 200 },
    cultists: [{ id: 't' }], projectsDone: 1, _riftSeen: true,
    resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    tech: { deep_space: true }, religion: { unlocked: true }, delve: { unlocked: true },
    mirror: { techs: { recycle: 1 } }, resonance: { enabled: true }, prestige: 1,
  }), true, '第 11 章 cond 在世界指标达标后成立');
});

test('D1. 快照键 = CROSS_RUN_KEYS ∪ PROGRESS_KEYS（无遗漏无孤儿）', () => {
  for (const k of CROSS_RUN_KEYS) assert.ok(SNAPSHOT_KEYS.includes(k), `CROSS_RUN_KEY ${k} 未入快照`);
  for (const k of ['prestige', 'chapter', 'chapterEnteredAt', 'expeditionsDone', 'milesDone', 'projectsDone']) {
    assert.ok(PROGRESS_KEYS.includes(k), `进度键 ${k} 未入 PROGRESS_KEYS`);
  }
  // 无孤儿：SNAPSHOT_KEYS 中的进度键都在 PROGRESS_KEYS；其余必须来自 CROSS_RUN_KEYS
  for (const k of SNAPSHOT_KEYS) {
    assert.ok(CROSS_RUN_KEYS.includes(k) || PROGRESS_KEYS.includes(k), `快照孤儿键 ${k}`);
  }
});

test('D2. run-range.mjs 页面侧内联 KEYS 与 SNAPSHOT_KEYS 逐字一致', () => {
  const src = readFileSync('./tests/chapters/run-range.mjs', 'utf8');
  const m = src.match(/const KEYS = \[([^\]]+)\]/);
  assert.ok(m, 'run-range.mjs 未找到页面侧 KEYS 内联清单');
  const inline = m[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
  assert.deepEqual(inline.sort(), [...SNAPSHOT_KEYS].sort());
});

/** 章节起点晋升数（各章 minPrestige 累计到该章之前），仅用于 B2 单调性检查。 */
const startCache = {};
function entryStartPrestige(n) {
  if (startCache[n] !== undefined) return startCache[n];
  let acc = 0;
  for (let i = 1; i < n; i++) acc += BUDGET[i] ? BUDGET[i].minPrestige : 0;
  startCache[n] = acc;
  return acc;
}
