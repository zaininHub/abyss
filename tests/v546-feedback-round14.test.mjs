// v5.4.6 第 14 轮反馈验收：
// ① 晋升只能由玩家手动点「晋升」→ 确认 → 选天赋触发；
// ② AI 助手恢复两列，自动买内存不再独占整行；
// ③ 顶栏 CPS 等短数值不再与后续资源隔出一大段空白；
// ④ 相对论面板删除旧的跃迁提示，跃迁加速提升到剩余时间减半。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/data/balance.js';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../src/style.css');
const main = read('../src/main.js');
const prestige = read('../src/modules/prestige.js');
const aiRegistry = read('../src/core/aiActionRegistry.js');
const expedition = read('../src/modules/expedition.js');

test('v546-1 晋升只能通过玩家点击晋升按钮并确认天赋触发', () => {
  const calls = main.match(/\bdoPrestige\(/g) || [];
  assert.equal(calls.length, 1, '游戏主流程只有天赋选择处调用 doPrestige');
  assert.match(main, /if \(e\.target\.id !== 'prestige-btn'\) return;/, '只有手动点击晋升按钮进入');
  assert.match(main, /askConfirm\('确认重写？'[\s\S]*?openTalentModal\(\)/, '必须先经过二次确认');
  assert.match(main, /box\.querySelectorAll\('\.talent-option'\)[\s\S]*?doPrestige\(tid\)/, '选天赋后才真正晋升');
  assert.ok(!/autoPrestige|auto_prestige|自动晋升|自动转生/.test(main + prestige + aiRegistry),
    '源码不存在自动晋升入口');
  assert.ok(!/prestige|rebirth/i.test(aiRegistry), 'AI 自动化清单没有晋升动作');
});

test('v546-2 AI 助手保持两列，自动买内存不独占整行', () => {
  assert.match(css, /\.ai-action-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/,
    'AI 操作区仍为两列');
  assert.ok(!/\.ai-action-grid > \.ai-action:last-child:nth-child\(odd\)/.test(css),
    '奇数末卡不再拉满整行');
  assert.ok(aiRegistry.includes("id: 'mem'"), '自动买内存仍作为普通基础动作存在');
});

test('v546-3 顶栏收紧留白，短数值贴近下一个资源', () => {
  const topbar = css.match(/\.topbar\s*\{[^}]*\}/)?.[0] || '';
  assert.match(topbar, /gap:\s*8px/, '顶栏资源间距收紧');
  const stat = css.match(/\.stat\s*\{[^}]*\}/)?.[0] || '';
  assert.match(stat, /gap:\s*3px/, '标签与数值间距收紧');
  const value = css.match(/\.topbar > \.stat > span:not\(\.drain-warn\)\s*\{[^}]*\}/)?.[0] || '';
  assert.match(value, /min-width:\s*40px/, '短数值不再预留 66px 空白');
  assert.match(value, /text-align:\s*left/, '数值仍贴近标签');
});

test('v546-4 旧跃迁提示删除，跃迁加速提升为剩余时间减半', () => {
  assert.ok(!expedition.includes('跃迁加速已开放（后三篇仍可继续研读'), '删除旧长文案');
  assert.ok(Math.abs(BALANCE.jump.baseSpeed - Math.sqrt(3) / 2) < 1e-9, '跃迁基础速度 √3/2 c');
  const gamma = 1 / Math.sqrt(1 - BALANCE.jump.baseSpeed ** 2);
  assert.ok(Math.abs(gamma - 2) < 1e-9, 'γ=2：一次跃迁把剩余时间压缩一半');
  assert.ok(expedition.includes('Math.round(100 / gamma)}%'), '按钮显示跃迁后的剩余时间比例');
});
