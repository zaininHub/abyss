// v4.0.1 反馈②：裂隙 + 遗物 UI 合并为「深渊」单页签，玩法零改动。
// 保留两个旧按钮 / 面板 id 作兼容别名，唯一可见入口 = #btn-rift-tab（文案「深渊」）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTabRouter } from '../src/ui/tabRouter.js';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html');
const mainSrc = read('src/main.js');
const cssSrc = read('src/style.css');
const routerSrc = read('src/ui/tabRouter.js');

// 复用 v468 的假 DOM，验证两个入口 id 都能切到同一个合并 pane。
function fakeDom(ids) {
  const panes = ids.map(id => ({ id: 'tab-' + id, cls: new Set() }));
  const btns = ids.map(id => ({ id: 'btn-' + id, cls: new Set() }));
  const all = [...panes, ...btns].map(e => ({ classList: { add: c => e.cls.add(c), remove: c => e.cls.delete(c) }, id: e.id, dataset: {} }));
  globalThis.document = {
    querySelectorAll: sel => (sel === '.tab-pane' ? panes.map(p => ({ classList: { remove: () => p.cls.delete('on') } }))
      : btns.map(b => ({ classList: { remove: () => b.cls.delete('on') } }))),
    getElementById: id => all.find(e => e.id === id) || { classList: { add: () => {}, remove: () => {} }, dataset: {} },
  };
  return { panes, btns };
}
const mk = over => createTabRouter({
  dirty: {}, toast: () => {}, S: {}, petsModuleUnlocked: () => true, starChartUnlocked: () => true,
  shapesUnlocked: () => false, bindFoldToggle: () => {}, renderRpPanel: () => {},
  renderResearchUpgrades: () => {}, renderRpFamily: () => {}, renderFamilyUpgrades: () => {},
  renderVehicles: () => {}, renderDmShop: () => {}, renderAchievementPanel: () => {},
  renderOfflinePanel: () => {}, renderOfflineUpgrades: () => {}, renderStorylinePanel: () => {},
  renderReligionPanel: () => {}, renderPolicyPanel: () => {}, renderDelvePanel: () => {},
  renderRiftPanel: () => {}, renderBazaarPanel: () => {}, renderMirror: () => {}, ...over,
});

test('M1 合并 pane 同时承载裂隙与遗物四个分区，全部内部 id 原样保留', () => {
  const pane = html.match(/<div class="tab-pane" id="tab-rift-tab">[\s\S]*?\n        <\/div>/)?.[0] || '';
  for (const id of ['rift-tab-panel', 'vehicle-title', 'vehicle-collect', 'vehicle-shop', 'dm-shop-title', 'dm-shop', 'relic-title', 'relics-panel']) {
    assert.ok(pane.includes(`id="${id}"`), `合并 pane 缺失分区 ${id}`);
  }
  // 旧 tab-relics 保留为空别名 pane（不再承载内容）
  assert.match(html, /<div class="tab-pane" id="tab-relics"><\/div>/);
});

test('M2 按钮：唯一可见入口「深渊」，旧 btn-relics 保留为隐藏别名', () => {
  assert.match(html, /<button class="btn" id="btn-rift-tab">深渊<\/button>/);
  assert.ok(html.includes('id="btn-relics"'), '旧按钮 id 必须保留（测试 / 旧脚本按 id 取节点）');
  assert.match(cssSrc, /#btn-relics \{ display: none !important; \}/,
    '别名按钮用 !important 永久隐藏，防止 setTabStage 写回内联 display');
  assert.match(mainSrc, /'btn-rift-tab': '深渊'/, '解锁后重渲染文案必须是「深渊」');
});

test('M3 两个入口 id 都切到同一个 #tab-rift-tab，并高亮唯一按钮', () => {
  for (const entry of ['rift-tab', 'relics']) {
    const { panes, btns } = fakeDom(['rift-tab', 'relics']);
    mk().call(null, entry);
    assert.ok(panes[0].cls.has('on'), `${entry} 应激活合并 pane #tab-rift-tab`);
    assert.ok(!panes[1].cls.has('on'), `${entry} 不应激活空别名 pane #tab-relics`);
    assert.ok(btns[0].cls.has('on'), `${entry} 应高亮 #btn-rift-tab`);
    assert.ok(!btns[1].cls.has('on'), `${entry} 不应高亮隐藏别名 #btn-relics`);
  }
});

test('M4 switchTab 两个分支都改为 abyss 合并判定，两 id 都渲染四分区', () => {
  assert.match(routerSrc, /const abyss = id === 'rift-tab' \|\| id === 'relics';/);
  assert.equal((routerSrc.match(/if \(abyss\)/g) || []).length, 2, 'renderVehicles/renderDmShop 与 renderRiftPanel 两支都走 abyss');
  const hits = [];
  fakeDom(['rift-tab', 'relics']);
  mk({ renderVehicles: () => hits.push('vehicles'), renderDmShop: () => hits.push('dmShop'), renderRiftPanel: () => hits.push('rift') }).call(null, 'relics');
  assert.deepEqual(hits.sort(), ['dmShop', 'rift', 'vehicles'], '切「遗物」别名也要把裂隙分区一并渲染');
});

test('M5 玩法逻辑零改动：门控 / 面板键 / 事件委托宿主保持不变', () => {
  assert.match(mainSrc, /setTabStage\(document\.getElementById\('btn-relics'\), tabStage\(relicsTabOpen\(S\), 'relic\.tab'\)\)/,
    '遗物门控判定保留（兼容 v260 三态接线）');
  const panelKeys = read('src/core/panelKeys.js');
  assert.match(panelKeys, /'relics'/, 'dirty.relics 面板键保留');
  assert.match(panelKeys, /'riftTab'/, 'dirty.riftTab 面板键保留');
  assert.match(mainSrc, /getElementById\('rift-tab-panel'\)/, '裂隙升级事件委托宿主不变');
  assert.match(mainSrc, /getElementById\('relics-panel'\)/, '遗物购买事件委托宿主不变');
});
