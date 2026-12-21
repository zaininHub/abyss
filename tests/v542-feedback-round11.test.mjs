// v5.4.2（用户 12-16 第 11 轮反馈）：
//   ① 晋升面板并入顶栏「档案」首个子页，右列只留任务版 / 日志 / 故事线；
//   ② 相位共鸣面板文案写明层数含义、每层减速幅度与下限，去掉含糊的「潮汐正常流动」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const main = read('src/main.js');
const prestige = read('src/modules/prestige.js');
const html = read('index.html');
const css = read('src/style.css');

test('v542-1 晋升面板成为档案首个常驻子页，并由 renderArchive 统一渲染', () => {
  assert.match(prestige, /let prgAuxTab = 'prestige';/, '档案默认停在晋升子页');
  assert.match(prestige, /const PRG_AUX_TABS = \[\s*\{ id: 'prestige', name: '晋升' \},\s*\{ id: 'echo', name: '回响' \},/, '晋升是档案首个页签');
  assert.match(prestige, /if \(!prgAuxTabs\(\)\.some\(t => t\.id === prgAuxTab\)\) prgAuxTab = 'prestige';/, '非法页签回退到晋升');
  assert.match(prestige, /<div class="prg-subpane on" data-prg-pane="prestige">[\s\S]*?<div id="prestige-panel"><\/div>/, '晋升子页挂载 #prestige-panel 且默认展开');
  const arcFn = prestige.slice(prestige.indexOf('export function renderArchive'), prestige.indexOf('renderEchoShop', prestige.indexOf('export function renderArchive')));
  assert.match(arcFn, /const prestigeEl = container\.querySelector\('#prestige-panel'\);[\s\S]*?if \(prestigeEl\) renderPrestige\(prestigeEl\);/, '档案渲染时同步渲染晋升任务');
  assert.match(main, /registerPanel\(\{ key: 'prestige', render: \(\) => \{[\s\S]*?const arcEl = document\.getElementById\('archive-panel'\);[\s\S]*?renderArchive\(arcEl\);/, 'prestige 面板回调只重建档案');
  assert.ok(!/registerPanel\(\{ key: 'prestige'[\s\S]{0,200}?renderPrestige\(preEl\)/.test(main), '不再直接渲染旧右列晋升面板');
});

test('v542-2 右列只剩任务版 / 日志 / 故事线，旧 #tab-prestige 已移除', () => {
  assert.ok(!html.includes('id="tab-prestige"'), '旧右列晋升面板已从 index.html 移除');
  const side = html.slice(html.indexOf('<div class="side-col">'), html.indexOf('id="pet-float"'));
  const ids = ['id="projects"', 'id="log-panel"', 'id="storyline-panel"'];
  const pos = ids.map(id => side.indexOf(id));
  assert.ok(pos.every(p => p >= 0), '右列三块齐全');
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${ids[i]} 应在 ${ids[i - 1]} 之后`);
  assert.ok(!side.includes('id="prestige-panel"'), '右列不再包含晋升面板');
  assert.ok(!/\.side-col > #tab-prestige/.test(css), '旧右列晋升面板 CSS 已清理');
  assert.match(css, /\.side-col > \.projects-panel \{ flex: 0 0 auto; max-height: none;/, '任务版不再被固定限高裁掉第 3 个任务');
  assert.match(css, /#prestige-panel #prg-tasks \{[^}]*max-height:[^}]*overflow-y: auto;/, '档案内晋升任务限高内滚');
});

test('v542-3 顶栏「档案」在可晋升时显示提醒', () => {
  assert.match(main, /function syncArchivePrestigeBadge\(\) \{[\s\S]*?prestigePanelVisible\(\) && canPrestige\(\);[\s\S]*?arcBtn\.setAttribute\('data-prestige-ready', '1'\)/, '可晋升时挂提醒标记');
  assert.match(main, /syncPrestigePanelVisibility\(\);[\s\S]{0,80}syncArchivePrestigeBadge\(\);/, '显隐刷新后同步提醒');
  assert.match(main, /document\.getElementById\('archive-panel'\)\?\.addEventListener\('click'[\s\S]*?e\.target\.id !== 'prestige-btn'/, '晋升按钮点击委托在档案面板上');
  assert.match(css, /#btn-archive\[data-prestige-ready="1"\]::after \{[\s\S]*?content: '!';/, '档案页签显示感叹号');
});

test('v542-4 相位共鸣文案写清层数、每层增强与当前相位效果，并改用悬浮/高亮', () => {
  assert.match(main, /当前相位效果 \+\$\{effectPct\}%/, '面板显示当前相位效果增强');
  assert.match(main, /未对齐\$\{focus\.name\}：当前相位效果不提升/, '焦点未对齐时明确说明不提升');
  assert.match(main, /class="res-layer-info"[^>]*data-tip="效果 \+\$\{effectPct\}%，减益效果减少，增益增加"/, '层数悬浮说明共鸣效果百分比与增益/减益方向');
  assert.match(main, /未叠层：当前相位效果不提升/, '未叠层时说明当前相位不增强');
  assert.ok(!main.includes('>每 12 秒 +1 层（上限 20）·'), '叠层规则不再直接铺在面板上');
  assert.ok(!main.includes('· 当前'), '当前相位不再追加「当前」文字');
  assert.ok(!main.includes('· 焦点'), '焦点相位不再追加「焦点」文字');
  assert.match(main, /class="res-phase-row\$\{r\.current \? ' current' : ''\}\$\{r\.focused \? ' focused' : ''\}/, '当前/焦点相位改用高亮类名');
  assert.match(main, /RES_FOCUS_ICONS = \{ ep: '🌊', rp: '⚖️', pt: '⬇️', dm: '🌀' \}/, '四种共鸣焦点使用可区分的图标');
  assert.ok(!main.includes("RES_FOCUS_ICONS = { ep: '▲'"), '旧四三角图标已替换');
  assert.ok(!/潮汐时长 ×/.test(main), '面板不再把共鸣写成延长潮汐时长');
  assert.match(main, /S\.tideTimer -= dt;/, '潮汐倒计时不再乘共鸣倍率');
  assert.match(main, /res\.effectMult/, '结构签名包含当前相位效果增强数');
});

const rel = read('src/modules/religions.js');

test('v542-5 宗教一级线页签与二级分类视觉分级，总览不再像重复分类', () => {
  assert.match(rel, /const head = `<div class="religion-tabs">\$\{tabs\.map\(t => \{/, '一级线页签使用 religion-tabs 实底胶囊');
  assert.match(rel, /const head = `<div class="religion-subtabs">\$\{tabs\.map\(t => \{/, '二级分类使用 religion-subtabs 下划线页签');
  assert.match(css, /\.religion-tab\.on \{[^}]*background: var\(--accent\);[^}]*color: #0b0e14;/, '一级选中态为实底');
  assert.match(css, /\.religion-subtab \{[^}]*background: none; border: none; border-bottom: 2px solid transparent;/, '二级为下划线页签');
  assert.match(css, /\.religion-subtab\.on \{[^}]*border-bottom-color: var\(--accent\);/, '二级选中态为下划线高亮');
});

test('v542-6 宗室区不再重复挂「宗室」标题，忠诚/团结/对抗渐进说明', () => {
  const duty = rel.slice(rel.indexOf('function dutyHtml('), rel.indexOf('// v4.4.0 P3+P4（§8）：总览页的 FP 经济区'));
  assert.ok(!duty.includes('<span>宗室</span>'), '宗室模块内重复的宗室分类标题已删除');
  assert.match(duty, /const showLoyal = live \|\| loy > 0;/, '未落成且无忠诚时隐藏忠诚说明');
  assert.match(duty, /const showUnity = live \|\| unity > 0;/, '未落成且无团结时隐藏团结说明');
  assert.match(duty, /const showChips = rivalryUnlocked \|\| chips > 0;/, '第 6 章前隐藏对抗数值');
  assert.ok(duty.includes('religion-duty-summary'), 'v5.4.4：忠诚/团结/对抗汇总到宗室顶部');
  assert.ok(duty.includes('if (orgStats.some(s => s.showLoyal)) {'), '忠诚说明仍按发源地/第 6 章进度给出');
  assert.ok(duty.includes('忠诚：宗室线程持续产出并积累，第 6 章开启对战后可转化为对抗筹码'), '忠诚说明保留');
  assert.ok(duty.includes('if (orgStats.some(s => s.showUnity)) {'), '团结说明仍按进度出现');
  assert.ok(duty.includes('团结：每点 +1% 忠诚产出'), '团结说明保留');
  assert.ok(duty.includes('对抗：筹码用于对决，累积到 ${RIVALRY.threshold} 后可手动发起；冷静期与奖惩随堂口等级变化，平时每日自然衰减'), '对抗说明第 6 章解锁后给出');
  assert.ok(duty.includes("summaryHelp.join('<br>')"), '说明统一渲染在顶部摘要');
});

test('v542-7 协议区删除 PP 来源后续文案，专精下拉框按锁定条件灰显', () => {
  const meta = prestige.slice(prestige.indexOf('function renderMetaSection'), prestige.indexOf('export function renderTalentModal'));
  assert.ok(!/PP 来源/.test(meta), 'PP 来源后续文案已删除');
  assert.ok(!/晋升获得|每章获得|完成晋升.*PP/.test(meta), '不再罗列 PP 获取来源');
  assert.match(meta, /const gpLocked = p\.id === 'special' && \(!!entry \|\| !canPick\);/, '已选或 PP 不足时锁定玩法下拉框');
  assert.match(meta, /<select data-prg-pgame="\$\{p\.id\}" \$\{gpLocked \? 'disabled' : ''\} title="\$\{gpLocked \? \(entry \? '专精玩法已选定' : 'PP 不足'\)/, '锁定态 disabled 并给出原因');
  assert.match(meta, /gpLocked \? ';opacity:\.45;cursor:not-allowed' : ''/, '锁定态灰显');
});
