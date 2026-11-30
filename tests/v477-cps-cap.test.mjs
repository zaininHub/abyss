import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CPS_CAP_BASE, CPS_CAP_GROWTH, cpsCapFor, compressCps } from '../src/data/curve.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const econ = readFileSync(join(ROOT, 'src/modules/economy.js'), 'utf8');

test('v4.6.21 第 1~4 章不压缩（逐位不变）', () => {
  for (const ch of [1, 2, 3, 4]) {
    assert.equal(cpsCapFor(ch), Infinity);
    assert.equal(compressCps(3e11, cpsCapFor(ch)), 3e11);
  }
});

test('v4.6.21 第 5 章起上限按 ×10 递增', () => {
  assert.equal(cpsCapFor(5), CPS_CAP_BASE);
  assert.equal(cpsCapFor(6), CPS_CAP_BASE * CPS_CAP_GROWTH);
  assert.equal(cpsCapFor(12), CPS_CAP_BASE * CPS_CAP_GROWTH ** 7);
  for (let ch = 5; ch < 18; ch++) assert.ok(cpsCapFor(ch + 1) > cpsCapFor(ch));
});

test('v4.6.21 压缩函数：阈值内原样、阈值外对数、严格单调', () => {
  const cap = 1e6;
  assert.equal(compressCps(999999, cap), 999999);
  assert.equal(compressCps(cap, cap), cap);
  assert.ok(compressCps(1e9, cap) > cap);
  // 对数压缩：raw 再大也只按 log 增长，10 个数量级 → 约 24 倍上限
  const a = compressCps(1e11, cap);
  const b = compressCps(3e11, cap);
  assert.ok(b > a && b / a < 1.2, `b/a=${b / a}`);
  assert.ok(Math.abs(compressCps(1e11, cap) / cap - (1 + Math.log(1 + 1e5))) < 1e-9);
  // 单调：抽样递增
  let prev = -1;
  for (const raw of [0, 1, cap, cap * 2, cap * 1e2, cap * 1e4, cap * 1e6, cap * 1e9]) {
    const v = compressCps(raw, cap);
    assert.ok(v >= prev, `not monotonic at ${raw}`);
    prev = v;
  }
  assert.equal(compressCps(NaN, cap), 0);
  assert.equal(compressCps(-5, cap), 0);
});

test('v4.6.21 computeCps 必须走 compressCps(cpsCapFor(...))，不得内联阈值', () => {
  assert.ok(econ.includes('compressCps(r, cpsCapFor(st.chapter))'), 'computeCps 未接压缩层');
  assert.ok(!/if \(r > 1e6\)/.test(econ), '阈值不得内联');
});
