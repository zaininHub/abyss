// v5.2.19（用户 12-15 第 3 轮反馈）：
//   ① 赛车「🧠 内存」没提示，不知道做什么 → 加可见「内存」字样 + +1 按钮写明「内存」+ 悬浮说明；
//   ② 卡片里的「自动」不知道做什么 → 改为「自动开赛」并说明：开启后该档空闲赛车会自动上场。
//   同批给 参赛 / 维护 / 自动维护滑块 补悬浮说明，全部复用 [data-tip] 气泡（长说明允许换行）。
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
  assert.match(build, /data-race-automaint-toggle="1" data-tip="开启后：赛车跑满场次进入「待维护」会自动开始维护并扣内存/,
    '自动维护滑块要有悬浮说明（与手动「维护」区分）');
});

test('v5219-2 卡片「自动」→「自动开赛」：说明做什么；参赛/维护同补说明', () => {
  const card = seg('function cardHtml', 'function visibleTiers');
  assert.ok(!/>自动</.test(card), '不得再出现无解释的裸「自动」按钮/状态');
  assert.match(card, /class="race-auto-on" data-tip="自动开赛已开启：该档空闲赛车会自动上场参赛（每场照常扣 DM）">自动开赛</,
    '已开启状态：文案「自动开赛」+ 说明自动上场');
  assert.match(card, /data-race-auto="\$\{t\.id\}"[^>]*data-tip="开启该档自动开赛：开启后该档空闲赛车会自动上场参赛（每场照常扣 DM）；未开启需手动点「参赛」">自动开赛 \$\{fmt\(raceAutoCost\(t\.id\)\)\} DM</,
    '未开启按钮：写明「自动开赛」并有说明');
  assert.match(card, /data-race-start="\$\{t\.id\}"[^>]*data-tip="派 1 辆空闲赛车上场：\$\{t\.raceDays\} 游戏天后出结果，每场耗 \$\{fmt\(t\.raceDm\)\} DM，胜出得 \$\{t\.emberPerWin\} 余烬">参赛</,
    '参赛按钮说明天数/耗 DM/胜出余烬');
  assert.match(card, /data-race-maint="\$\{t\.id\}"[^>]*data-tip="让 1 辆待维护赛车进场维护：耗 1 份内存，\$\{t\.maintDays\} 游戏天后恢复空闲">维护</,
    '维护按钮说明耗内存与维护天数');
  assert.ok(!/解锁/.test(card), 'v5218-4 口径保持：卡片内不出现解锁字样（含说明）');
});

test('v5219-3 赛车悬浮说明样式：限定作用域并允许换行（不撑出面板）', () => {
  const css = read('src/style.css');
  assert.match(css, /\.race-top \[data-tip\], \.race-acts \[data-tip\], \.race-auto-on\[data-tip\] \{ position: relative; \}/,
    '气泡锚点：内存行、卡片动作区、自动开赛状态');
  const block = css.slice(css.indexOf('.race-top [data-tip]:hover::after'));
  assert.ok(block.length > 0, '缺少赛车 [data-tip] 气泡规则');
  const rule = block.slice(0, block.indexOf('}') + 1);
  assert.match(rule, /content: attr\(data-tip\);/, '气泡内容取 data-tip');
  assert.match(rule, /white-space: normal;/, '长说明必须换行');
  assert.match(rule, /max-width: min\(240px, 60vw\);/, '限宽避免超宽条顶出面板');
});
