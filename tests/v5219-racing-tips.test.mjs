// v5.2.19（用户 12-15 第 3 轮反馈，v5.2.21 同步为精简文案 + 顶栏滑块）：
//   ① 赛车「🧠 内存」写清用途与各档消耗（从 RACE_TIERS 现算）；
//   ② 卡片动作说明全部精简成一行，挂 data-tip；自动参赛 / 自动维护在顶栏（无文字滑块）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const src = stripJs(read('src/modules/racingPanel.js'));
const seg = (a, b) => {
  const s = src.indexOf(a);
  const e = b ? src.indexOf(b) : src.length;
  assert.ok(s >= 0 && e > s, `racingPanel.js 缺少分段 ${a}`);
  return src.slice(s, e);
};

test('v5219-1 赛车内存：称号用内存条图标，悬浮只写用途', () => {
  const build = seg('function memTip', 'function pitShopHtml');
  assert.match(build, /function memTip\(\)/, '内存说明由 memTip() 统一产出');
  assert.match(build, /return '内存：维护消耗';/, '悬浮只保留用途，不再嵌套括号说明');
  assert.match(build, /<span class="race-mem" data-tip="\$\{memTip\(\)\}">\$\{MEM_ICON\} 内存 <b data-race-mem>/, '内存条图标旁有可见「内存」字样 + 悬浮说明');
  const buy = build.slice(build.indexOf('data-race-mem-buy'));
  assert.match(buy, /.+/, '+1 按钮存在');
  const btn = buy.slice(0, buy.indexOf('</button>'));
  assert.ok(btn.includes("${memFull ? '已满' : `+1 · ${fmt(RACE.memDmCost)} DM`}"), '按钮在未满时显示「+1 · 40 DM」，满上限显示「已满」');
  assert.ok(!/data-race-mem-buy="1"[^>]*data-tip=/.test(build), '+1 按钮不再带悬浮气泡（v5.2.22）');
});

test('v5219-2 卡片动作说明：参赛/维护悬浮提示精简成一行（可点写耗材，不可点写原因）', () => {
  const card = seg('function startTip', 'function visibleTiers');
  assert.match(card, /function startTip\(t, act\)/, '参赛说明统一由 startTip 产出');
  assert.match(card, /function maintTip\(t, act\)/, '维护说明统一由 maintTip 产出');
  assert.match(card, /act\.canStart \? `参赛：\$\{t\.raceDays\} 天 · 耗 \$\{fmt\(t\.raceDm\)\} DM` : `参赛：\$\{act\.startReason\}`/, '参赛说明一行（天数/耗 DM 或不可用原因）');
  assert.match(card, /act\.canMaint \? `维护：\$\{t\.maintDays\} 天 · 耗 \$\{t\.memPerMaint\} 内存` : `维护：\$\{act\.maintReason\}`/, '维护说明一行（天数/内存 或不可用原因）');
  assert.ok(!/胜出得|游戏天后出结果/.test(card), '旧长句悬浮文案应删除');
});

test('v5219-3 赛车悬浮说明样式：作用域换行限宽，图标气泡向右锚点向左展开', () => {
  const css = read('src/style.css');
  assert.match(css, /\.race-top \[data-tip\], \.race-top-switch\[data-tip\], \.race-acts \[data-tip\] \{ position: relative; \}/,
    '气泡锚点：内存行、自动开关外壳、卡片动作区');
  const block = css.slice(css.indexOf('.race-top [data-tip]:hover::after'));
  assert.ok(block.length > 0, '缺少赛车 [data-tip] 气泡规则');
  const rule = block.slice(0, block.indexOf('}') + 1);
  assert.match(rule, /content: attr\(data-tip\);/, '气泡内容取 data-tip');
  assert.match(rule, /white-space: normal;/, '气泡允许换行');
  assert.match(rule, /max-width: min\(240px, 60vw\);/, '限宽避免超宽条顶出面板');
  assert.match(css, /\.race-head \.race-acts \[data-tip\]:hover::after \{ left: auto; right: 0; \}/, '右上角图标气泡向左展开');
});
