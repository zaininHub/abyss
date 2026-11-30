// v2.2 缺陷 B 修复断言（架构方案第四章 + PM §4.2）
// tickCorruption 超 cap 存量 EP 不再直接丢弃，走与 addEp 相同的溢出池口径（公共记账 accountEpOverflow）
// 验收断言：构造 S.ep>cap 存档，tickCorruption 后 S.ep===cap、epOverflowTotal 增量===overflow、
// 同 overflow 值经 addEp 与 tickCorruption 两条路径的 RP 增量逐位相等（含 _overflowRpAcc 尾数逐位一致）
// 附：腐化积累语义不变（仍按溢出比例计算、位于截断前）；ep≤cap 时零记账零截断；
//     源码级断言（accountEpOverflow 恰 1 处定义 + 恰 2 处调用；旧截断行已移除）。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

global.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add(){}, remove(){} } }), body: { classList: { add(){}, remove(){} } }, addEventListener(){} };
global.window = { addEventListener(){} };
global.performance = { now: () => Date.now() };

let pass = 0, fail = 0, red = [];
const tests = [];
function t(name, fn) { tests.push([name, fn]); }

const { S } = await import('../src/state.js');
const { epStorageCap, addEp, tickCorruption } = await import('../src/modules/economy.js');

// 基线态：无任何扩容建筑/里程碑 → cap = 2000（epStorageCap 基础值）
// v3.0.9 反馈②：溢出转 RP 需已购「矩阵存储库」（RP 未解锁不转化）——本文件验证转换机制本身，统一授予仓库
function resetBaseline() {
  // v3.6.3 ①：首次溢出后上限按结构性值 ×4；本文件所有用例都以 CAP=2000 为基线，
  //   必须复位溢出标记，否则上一用例的 tickCorruption 会让后续 cap 跳到 8000。
  S._rpOverflowSeen = false;
  S.upgrades = { rp_vault: 1 }; S.buildings = {}; S.milesDone = {}; S.storyline = 'default';
  S.ep = 0; S.rp = 0; S.corruption = 0;
  S.epOverflowTotal = 0; S._overflowRpPool = 0;
  S.runEarned = 0; S.allTimeEp = 0;
}
const CAP = epStorageCap(); // 期望 2000
resetBaseline();

console.log('[1] tickCorruption 溢出记账（缺陷 B 主断言）');
t('基线 epStorageCap = 2000（fixture 前提）', () => { assert.strictEqual(CAP, 2000); });

t('超 cap 存量：tickCorruption 后 S.ep === cap 且 epOverflowTotal 增量 === overflow', () => {
  resetBaseline();
  const overflow = 1e6;
  S.ep = CAP + overflow;
  tickCorruption(0.1);
  assert.strictEqual(S.ep, CAP, `ep 应截断到 cap，实际 ${S.ep}`);
  assert.strictEqual(S.epOverflowTotal, overflow, `epOverflowTotal 应记 ${overflow}，实际 ${S.epOverflowTotal}`);
});

t('v2.8.23 溢出转 RP：overflow=1e6 → RP 增加（与蒸馏同效率，clamp 上限内）+ 溢出全额记账', () => {
  resetBaseline();
  const overflow = 1e6;
  S.ep = CAP + overflow;
  tickCorruption(0.1);
  assert.ok(S.rp > 0, `RP 应增加，实际 ${S.rp}`);
  assert.strictEqual(S.epOverflowTotal, overflow, '溢出应全额记账');
});

t('两路径逐位一致：同 overflow 值经 addEp 与 tickCorruption 的 RP/累计/尾数完全相等', () => {
  // 路径 A：addEp（cap 打满后注入，全额溢出）
  resetBaseline();
  const overflow = 1234567.89; // 故意选非整值，逼出浮点尾数差异
  S.ep = CAP;
  addEp(overflow);
  const a = { rp: S.rp, total: S.epOverflowTotal, acc: S._overflowRpPool };
  // 路径 B：tickCorruption（存量超 cap）
  resetBaseline();
  S.ep = CAP + overflow;
  tickCorruption(0.1);
  const b = { rp: S.rp, total: S.epOverflowTotal, acc: S._overflowRpPool };
  assert.strictEqual(a.rp, b.rp, `RP 增量不一致：addEp ${a.rp} vs tick ${b.rp}`);
  assert.strictEqual(a.total, b.total, `epOverflowTotal 不一致：${a.total} vs ${b.total}`);
  assert.strictEqual(a.acc, b.acc, `_overflowRpPool 尾数不一致（逐位）：${a.acc} vs ${b.acc}`);
});

t('多轮溢出持续累计（第二次 tick 再记一笔）', () => {
  resetBaseline();
  S.ep = CAP + 1000;
  tickCorruption(0.1);
  // v3.6.3 ①：第一次溢出会把上限抬到结构性 ×4，第二次注入需按「当前上限」构造
  S.ep = epStorageCap() + 2000; // 模拟再次超 cap（如离线注入）
  tickCorruption(0.1);
  assert.strictEqual(S.epOverflowTotal, 3000);
});

console.log('[2] 语义保持：不溢出/不越界路径零副作用');
t('ep ≤ cap：tickCorruption 不记账、不截断', () => {
  resetBaseline();
  S.ep = CAP - 500;
  tickCorruption(0.1);
  assert.strictEqual(S.ep, CAP - 500);
  assert.strictEqual(S.epOverflowTotal, 0);
  assert.strictEqual(S.rp, 0);
});

t('ep 恰等于 cap：零溢出零记账（边界）', () => {
  resetBaseline();
  S.ep = CAP;
  tickCorruption(0.1);
  assert.strictEqual(S.ep, CAP);
  assert.strictEqual(S.epOverflowTotal, 0);
});

t('v2.8.21 腐化语义：EP 触顶不再产生腐化（溢出只走记账/转 RP）', () => {
  resetBaseline();
  const overflow = CAP;
  S.ep = CAP + overflow;
  S.corruption = 0;
  tickCorruption(1);
  assert.strictEqual(S.corruption, 0, `腐化应为 0，实际 ${S.corruption}`);
  assert.strictEqual(S.ep, CAP, '记账后 ep 仍应截断到 cap');
});

t('addEp 部分入账回归：ep=cap-100 注入 1000 → 入账 100、溢出 900 记账', () => {
  resetBaseline();
  S.ep = CAP - 100;
  const gained = addEp(1000);
  assert.strictEqual(gained, 100);
  assert.strictEqual(S.ep, CAP);
  assert.strictEqual(S.epOverflowTotal, 900);
  assert.ok(S._overflowRpPool > 0, '溢出转 RP：900 EP 尾数滞留溢出池');
});

console.log('[3] 源码级断言（公共记账单点）');
const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const econSrc = readFileSync(join(SRC_DIR, 'modules', 'economy.js'), 'utf8');
t('accountEpOverflow 恰 1 处定义 + 恰 3 处调用（addEp 正常路 / addEp 满仓闸 / tickCorruption）', () => {
  const defs = (econSrc.match(/function accountEpOverflow\(/g) || []).length;
  const calls = (econSrc.match(/accountEpOverflow\(/g) || []).length;
  assert.strictEqual(defs, 1, `定义应恰 1 处，实际 ${defs}`);
  // v4.6.2：addEp 增加「EP 已高于上限」的早退闸，满仓时同样必须记溢出（不能静默吞掉）。
  assert.strictEqual(calls, 4, `出现总数应=1定义+3调用=4，实际 ${calls}`);
});
t('旧截断行已移除：tick 路径不再直接丢弃溢出 EP', () => {
  assert.ok(!econSrc.includes('if (S.ep > cap) S.ep = cap'), '旧截断行仍存在');
});
t('记账口径注释同源（v2.8.23：溢出经 accountEpOverflow 按 5% 转 RP，累加器保留）', () => {
  assert.ok(econSrc.includes('记入溢出池（5% 转 RP）'), '公共函数内应注明溢出转换口径');
  assert.ok(econSrc.includes('accountEpOverflow'), '溢出记账单点函数应存在');
});

for (const [name, fn] of tests) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; red.push(name); console.log('  ✗ ' + name + ' :: ' + e.message); }
}
console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
if (fail > 0) { console.log('失败项:', red.join(' | ')); process.exit(1); }
