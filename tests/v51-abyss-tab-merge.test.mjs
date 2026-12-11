// v5.1.0-alpha：裂隙 + 遗物 UI 合并为「深渊」单页签（玩法零改动）结构守卫。
// 计时口径沿用 dev/5.1 已有的 gameNow 全局游戏时钟，本测试只锁 UI 合并结构。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');
const router = read('src/ui/tabRouter.js');
const main = read('src/main.js');
const css = read('src/style.css');

test('v51-M1 按钮：裂隙改名深渊，遗物按钮 id 保留（兼容别名）', () => {
  assert.match(html, /id="btn-rift-tab">深渊</, '裂隙入口应改名「深渊」');
  assert.match(html, /id="btn-relics">遗物</, '#btn-relics 必须保留（兼容旧脚本按 id 寻址）');
});

test('v51-M2 面板：遗物四分区迁入 #tab-rift-tab，#tab-relics 为空别名', () => {
  const relicsPane = html.match(/<div class="tab-pane" id="tab-relics">([\s\S]*?)<\/div>/)?.[1] ?? null;
  assert.equal(relicsPane?.trim() ?? '', '', '#tab-relics 应为空别名 pane');
  const abyss = html.match(/<div class="tab-pane" id="tab-rift-tab">([\s\S]*?)\n {8}<\/div>/)?.[1] ?? '';
  for (const id of ['abyss-rift-title', 'rift-tab-panel', 'vehicle-title', 'vehicle-shop', 'dm-shop-title', 'dm-shop', 'relic-title', 'relics-panel']) {
    assert.ok(abyss.includes(`id="${id}"`), `深渊 pane 必须含分区 ${id}`);
  }
});

test('v51-M3 折叠边界：relic-title 仍是 dm-shop 与 relics-panel 之间的 h3', () => {
  const abyss = html.match(/<div class="tab-pane" id="tab-rift-tab">([\s\S]*?)\n {8}<\/div>/)?.[1] ?? '';
  const dm = abyss.indexOf('id="dm-shop"');
  const title = abyss.indexOf('id="relic-title"');
  const panel = abyss.indexOf('id="relics-panel"');
  assert.ok(dm >= 0 && title > dm && panel > title, 'h3#relic-title 必须夹在 dm-shop 与 relics-panel 之间（v425 折叠边界）');
});

test('v51-M4 router：rift-tab / relics 两入口归一到同一 pane 且两渲染分支都执行', () => {
  assert.match(router, /const abyss = id === 'rift-tab' \|\| id === 'relics'/, '应有 abyss 别名判定');
  assert.match(router, /const key = abyss \? 'rift-tab' : id/, '别名应归一到 rift-tab');
  assert.match(router, /getElementById\('tab-' \+ key\)/, 'pane 应按归一后的 key 取');
  // v5.2.3：探采平台已类灵感工坊化，abyss 分支只渲染深渊商店；旧载具渲染分支整体撤下。
  assert.match(router, /if \(abyss\)[\s\S]*?renderDmShop/, 'DM 资源渲染分支应对 abyss 执行');
  assert.doesNotMatch(router, /renderVehicles/, '旧载具面板不应再由 tab 路由渲染');
  assert.match(router, /if \(abyss\)[\s\S]*?renderRiftPanel/, '裂隙渲染分支应对 abyss 执行');
});

test('v51-M5 main：TAB_LABELS 裂隙文案深渊，且不回退为裂隙', () => {
  assert.match(main, /TAB_LABELS[^;]*'btn-rift-tab': '深渊'/);
  assert.doesNotMatch(main, /'btn-rift-tab': '裂隙'/);
});

test('v51-M6 CSS：别名按钮用 !important 隐藏（压过 setTabStage 逐帧内联 display）', () => {
  assert.match(css, /#btn-relics\s*\{[^}]*display:\s*none\s*!important/);
});
