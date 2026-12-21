// v5.2.17 用户反馈四项（12-15）：
//   ① 深渊子页签选中态误刷到子面板（整页蓝底）→ 只允许刷 #abyss-subtabs 里的按钮；
//   ② 异形分区标题删「组织常驻」文案；
//   ③ 分宗分区标题删「第 N 章 · 二选一」文案；
//   ④ 晋升面板内容过多 → 晋升任务留在常驻「晋升」面板，其余抽成顶栏「档案」大模块
//      （与异兽平级的独立 tab），模块内用子页签分目录展示。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');

test('v5217-1 深渊子页签：选中态只刷按钮，不刷当前子面板', () => {
  const src = read('src/modules/rift.js');
  assert.ok(!/pane\.querySelectorAll\('\[data-abyss-subtab\]'\)\s*\.forEach/.test(src),
    '不得直接在 pane 上遍历 [data-abyss-subtab]（子面板也带该属性）');
  assert.match(src, /const bar = document\.getElementById\('abyss-subtabs'\)/, '选中态应限定在子页签条内');
  assert.match(src, /const btns = bar \? bar\.querySelectorAll\('\[data-abyss-subtab\]'\) : \[\]/, '只遍历子页签按钮');
  assert.match(src, /ev\.target\.closest\('#abyss-subtabs \[data-abyss-subtab\]'\)/, '点击委托同样限定在子页签条');
});

test('v5217-2 异形分区标题不再显示「组织常驻」', () => {
  const src = read('src/modules/shapes.js');
  assert.ok(!src.includes('异形 · 组织常驻'), '异形标题文案应删除「组织常驻」');
  assert.match(src, /padding-top:8px">异形<\/div>/, '分区标题只保留「异形」');
});

test('v5217-3 分宗分区标题不再显示「第 N 章 · 二选一」', () => {
  const src = read('src/modules/religions.js');
  assert.ok(!src.includes('· 二选一</span>'), '分宗标题不应再拼「第 ${splitCh} 章 · 二选一」');
  assert.match(src, /splitHtml = `<div class="religion-sec-head"><span>分宗<\/span><\/div>/, '未分宗时标题只留「分宗」');
});

test('v5217-4 晋升拆分：任务留在晋升面板，其余抽成顶栏「档案」大模块（与异兽平级）+ 四子页签', () => {
  // ① 顶栏大模块：档案 tab 与异兽同处 .tabs；面板独立 #tab-archive
  const html = read('index.html');
  assert.match(html, /id="btn-archive">档案<\/button>/, '顶栏应有「档案」大模块按钮');
  assert.match(html, /id="tab-archive">\s*<div id="archive-panel"><\/div>/, '应有独立的档案面板挂载点');
  const tabsBar = html.slice(html.indexOf('<div class="tabs">'), html.indexOf('<div class="tab-content">'));
  assert.ok(tabsBar.includes('id="btn-archive"') && tabsBar.includes('id="btn-pets"'), '档案与异兽同在顶栏大模块层');

  // ② 晋升面板只剩任务与晋升按钮，不再内嵌档案
  const src = read('src/modules/prestige.js');
  const prgFn = src.slice(src.indexOf('export function renderPrestige'), src.indexOf('// v5.2.17（用户 12-15 第 4 条）：顶栏「档案」大模块'));
  assert.ok(prgFn.includes('id="prg-tasks"'), '晋升面板保留晋升任务');
  assert.ok(!prgFn.includes('id="prg-meta"'), '晋升面板不得再内嵌档案块（已抽成独立大模块）');
  assert.match(prgFn, /container\._prgChapter = null; return; \}/, '门槛关闭时清章签，重开后同章也能重建面板');

  // ③ 档案大模块：四子目录 + 挂载点归属（晋升任务仍留在右列晋升面板）
  assert.match(src, /const PRG_AUX_TABS = \[[\s\S]*?id: 'prestige'[\s\S]*?id: 'echo'[\s\S]*?id: 'rank'[\s\S]*?id: 'depth'[\s\S]*?id: 'memory'[\s\S]*?\];/,
    '应有 晋升/回响/职级/深度/记忆 五个子目录');
  const arcFn = src.slice(src.indexOf('export function renderArchive'));
  assert.ok(!/<span>档案<\/span>/.test(arcFn), '档案内不再嵌套重复标题');
  assert.ok(!/class="prg-aux"/.test(arcFn), '档案内不再嵌套盒壳');
  assert.match(arcFn, /data-prg-pane="echo"[\s\S]*?id="echo-shop-slot"/, '回响商店挂载点归入回响子页');
  assert.match(arcFn, /data-prg-pane="prestige"[\s\S]*?id="prestige-panel"/, '晋升面板归入晋升子页');
  assert.match(arcFn, /data-prg-pane="rank"[\s\S]*?id="prg-meta-rank"/, '职级与协议归入职级子页');
  assert.match(arcFn, /data-prg-pane="depth"[\s\S]*?id="prg-meta-depth"/, 'ES 深度节点归入深度子页');
  assert.match(arcFn, /data-prg-pane="memory"[\s\S]*?id="prg-meta-memory"/, '拾取记忆归入记忆子页');

  // ④ 接线：main.js 同帧渲染档案面板，显隐与晋升面板同源，tab 路由置脏
  const main = read('src/main.js');
  assert.match(main, /renderArchive\(arcEl\)/, 'main.js 应把档案渲染进独立挂载点');
  assert.match(main, /getElementById\('btn-archive'\)[\s\S]{0,120}style\.display = shown/, '档案 tab 与晋升面板同源显隐');
  // _switchTabRef 必须先声明再在 switchTab 创建后回填，否则模块求值期 TDZ 直接白屏
  assert.ok(main.indexOf('let _switchTabRef') >= 0 && main.indexOf('let _switchTabRef') < main.indexOf('_switchTabRef = switchTab'),
    '_switchTabRef 声明必须先于赋值');
  assert.match(read('src/ui/tabRouter.js'), /if \(id === 'archive'\) dirty\.prestige = true/, '切到档案 tab 触发同帧渲染');

  const css = read('src/style.css');
  assert.match(css, /\.prg-subpane \{ display: none; \}/, '子目录默认隐藏');
  assert.match(css, /\.prg-subpane\.on \{ display: block; \}/, '当前子目录才显示');
});
