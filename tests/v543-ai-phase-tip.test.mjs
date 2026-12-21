// v5.4.3 反馈：删除 AI 自动采购；相位效果在当前相位共鸣行通过悬浮窗展示。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const REG = read('src/core/aiActionRegistry.js');
const AI = read('src/modules/ai.js');
const MAIN = read('src/main.js');
const ECON = read('src/modules/economy.js');
const STATE = read('src/state.js');

test('v543-1 AI 自动采购已删除，旧开关不再留默认值与执行器', () => {
  assert.ok(!REG.includes("id: 'utility'"), '注册表不再声明自动采购');
  assert.ok(!REG.includes('autoUtility'), '注册表不再引用 autoUtility');
  assert.ok(!AI.includes('function aiUtilityPick'), '不再有自动采购选品函数');
  assert.ok(!AI.includes('utility(ctx, workers)'), '不再有自动采购执行器');
  assert.ok(!STATE.includes('autoUtility'), '默认状态不再保留 autoUtility');
});

test('v543-2 相位效果按相位计算，并在当前相位共鸣行悬浮展示', () => {
  assert.match(ECON, /export function tideMultForPhase\(key, phaseIdx, st = S\)/, '提供按相位计算倍率的单一实现');
  assert.match(ECON, /export function tideMult\(key, st = S\) \{\s*return tideMultForPhase\(key, st\.tidePhase, st\);/, 'tideMult 继续委托新实现');
  assert.match(MAIN, /function tideEffectRowsHtml\(phaseIdx\)/, '相位效果行由相位参数生成');
  assert.match(MAIN, /function resPhaseTipHtml\(phaseIdx\)/, '相位悬浮内容按该行相位生成');
  assert.ok(MAIN.includes('row && row.current ? \'（当前相位）\''), '当前相位行在气泡中明确标记');
  assert.ok(MAIN.includes('data-phase-idx="${r.phase}" tabindex="0"'), '相位行携带相位索引并支持键盘聚焦');
  assert.match(MAIN, /zone\.addEventListener\('mousemove', \(e\) => \{[\s\S]*?closest\('\[data-phase-idx\]'\)[\s\S]*?show\(row\); else hide\(\);/, '稳定宿主委托悬浮事件');
  assert.match(MAIN, /bindResPhaseTipPop\(\);/, '启动时绑定四相位效果气泡');
  assert.ok(MAIN.includes('tideEffectRowsHtml(S.tidePhase)'), '顶栏潮汐气泡继续复用当前相位效果行');
});
