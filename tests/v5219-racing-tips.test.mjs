// v5.2.19（用户 12-15 第 3 轮反馈）：
//   ① 赛车「🧠 内存」没提示 → 可见「内存」字样 + +1 按钮写明「内存」+ 悬浮说明；
//   ② 卡片动作补悬浮说明（v5.2.20 起动作按钮只留图标，说明全部走 data-tip 气泡，
//      且自动参赛 / 自动维护为无文字滑块，说明挂在滑块/开关外壳上）。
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

test('v5219-1 赛车「🧠 内存」：可见写「内存」，并说明用途与档位消耗', () => {
  const build = seg('function memTip', 'function pitShopHtml');
  assert.match(build, /function memTip\(\)/, '内存说明应由 memTip() 统一产出');
  assert.match(build, /RACE_TIERS\.map\(t => `\$\{t\.name\} 每 \$\{t\.racesPerMaint\} 场 \$\{t\.memPerMaint\} 份`\)/,
    '档位消耗必须从 RACE_TIERS 现算（不得写死数字）');
  assert.match(build, /<span class="race-mem" data-tip="\$\{memTip\(\)\}">🧠 内存 <b data-race-mem>/,
    '🧠 旁要有可见「内存」字样 + 悬浮说明');
  assert.match(build, /data-race-mem-buy="1"[^>]*data-tip="花 \$\{fmt\(RACE\.memDmCost\)\} DM 买 1 份内存，维护赛车时消耗">\+1 内存 ·/,
    '+1 按钮写明买的是「内存」，并有悬浮说明');
  assert.match(build, /<span class="race-top-switch" data-tip="自动维护开关：开启后赛车跑满场次进入「待维护」会自动开始维护并扣内存，维护按钮隐藏">🔧\$\{switchHtml\(\{ on: amOn, attrs: 'data-race-automaint-toggle="1"', aria: '自动维护开关' \}\)\}<\/span>/,
    '自动维护滑块无文字标签（🔧 图标 + 悬浮说明）');
});

test('v5219-2 卡片动作说明：参赛/维护图标与自动滑块都有悬浮提示', () => {
  const card = seg('function cardHtml', 'function visibleTiers');
  assert.match(card, /<button class="btn tiny race-ico-btn" data-race-start="\$\{t\.id\}" data-race-cost="\$\{t\.raceDm\}" data-tip="参赛：派 1 辆空闲赛车上场，\$\{t\.raceDays\} 游戏天后出结果，每场耗 \$\{fmt\(t\.raceDm\)\} DM，胜出得 \$\{t\.emberPerWin\} 余烬" aria-label="参赛">🏁<\/button>/,
    '参赛：仅 🏁 图标 + 悬浮说明 + aria-label');
  assert.match(card, /<button class="btn tiny race-ico-btn" data-race-maint="\$\{t\.id\}" data-race-cost="0" data-tip="维护：让 1 辆待维护赛车进场维护，耗 1 份内存，\$\{t\.maintDays\} 游戏天后恢复空闲" aria-label="维护">🔧<\/button>/,
    '维护：仅 🔧 图标 + 悬浮说明 + aria-label');
  assert.match(card, /data-race-auto-toggle="\$\{t\.id\}" data-tip="自动参赛开关：开启后该档空闲赛车会自动上场参赛（每场照常扣 DM），参赛按钮隐藏"/,
    '自动参赛滑块带悬浮说明');
  assert.ok(!/>参赛</.test(card) && !/>维护</.test(card), '动作按钮不得再带文字文案');
});

test('v5219-3 赛车悬浮说明样式：限定作用域并允许换行（不撑出面板）', () => {
  const css = read('src/style.css');
  assert.match(css, /\.race-top \[data-tip\], \.race-top-switch\[data-tip\], \.race-acts \[data-tip\], \.race-pit-acts \[data-tip\] \{ position: relative; \}/,
    '气泡锚点：内存行、自动维护外壳、卡片动作区、P房升级按钮');
  const block = css.slice(css.indexOf('.race-top [data-tip]:hover::after'));
  assert.ok(block.length > 0, '缺少赛车 [data-tip] 气泡规则');
  const rule = block.slice(0, block.indexOf('}') + 1);
  assert.match(rule, /content: attr\(data-tip\);/, '气泡内容取 data-tip');
  assert.match(rule, /white-space: normal;/, '长说明必须换行');
  assert.match(rule, /max-width: min\(240px, 60vw\);/, '限宽避免超宽条顶出面板');
});
