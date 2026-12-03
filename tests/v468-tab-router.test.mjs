// v4.6.4 重构验收：Tab 路由工厂 —— 注入假面板即可验证「切面板 + 置脏 + 按需渲染」。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTabRouter } from '../src/ui/tabRouter.js';

function fakeDom(ids) {
  const panes = ids.map(id => ({ id: 'tab-' + id, cls: new Set() }));
  const btns = ids.map(id => ({ id: 'btn-' + id, cls: new Set() }));
  const all = [...panes, ...btns].map(e => ({ classList: { add: c => e.cls.add(c), remove: c => e.cls.delete(c) }, id: e.id }));
  globalThis.document = {
    querySelectorAll: sel => (sel === '.tab-pane' ? panes.map(p => ({ classList: { remove: () => p.cls.delete('on') } }))
      : btns.map(b => ({ classList: { remove: () => b.cls.delete('on') } }))),
    // 未知 id 回一个空壳节点：真实页面里这些面板始终存在，抽出来的路由只关心「有没有」
    getElementById: id => all.find(e => e.id === id) || { classList: { add: () => {}, remove: () => {} }, dataset: {} },
  };
  return { panes, btns };
}

const mk = over => createTabRouter({
  dirty: {}, toast: () => {}, S: {}, petsModuleUnlocked: () => true, starChartUnlocked: () => true,
  shapesUnlocked: () => false, // v4.1.0：异形例外谓词（默认关闭，锁态测试可覆写）
  bindFoldToggle: () => {}, renderRpPanel: () => {}, renderResearchUpgrades: () => {},
  renderRpFamily: () => {}, renderFamilyUpgrades: () => {}, renderVehicles: () => {},
  renderDmShop: () => {}, renderAchievementPanel: () => {}, renderOfflinePanel: () => {},
  renderOfflineUpgrades: () => {}, renderStorylinePanel: () => {}, renderReligionPanel: () => {},
  renderPolicyPanel: () => {}, renderDelvePanel: () => {}, renderRiftPanel: () => {},
  renderBazaarPanel: () => {}, renderMirror: () => {}, ...over,
});

test('v4.6.4 切换 tab：面板与按钮的高亮互斥转移', () => {
  const { panes } = fakeDom(['shop', 'tech']);
  panes[0].cls.add('on');
  mk().call(null, 'tech');
  assert.ok(!panes[0].cls.has('on') && panes[1].cls.has('on'));
});

test('v4.6.4 切换 tab：按 id 置脏（shop/tech/pets/prestige/expedition）', () => {
  fakeDom(['shop', 'tech', 'pets', 'prestige', 'expedition']);
  const dirty = {};
  const sw = mk({ dirty });
  for (const id of ['shop', 'tech', 'pets', 'prestige', 'expedition']) sw(id);
  assert.deepEqual(dirty, { shop: true, tech: true, pets: true, prestige: true, expedition: true });
});

test('v4.6.4 切换 tab：解锁判定不放行时直接返回且不切面板', () => {
  const { panes } = fakeDom(['pets', 'expedition']);
  const dirty = {};
  const sw = mk({ dirty, petsModuleUnlocked: () => false, starChartUnlocked: () => false });
  sw('pets'); sw('expedition');
  assert.ok(!panes[0].cls.has('on') && !panes[1].cls.has('on'));
  assert.deepEqual(dirty, {});
});

test('v4.1.0 异形例外：PT 锚点未过但组织已归槽（shapesUnlocked）时 pets tab 放行', () => {
  const { panes } = fakeDom(['pets']);
  const dirty = {};
  const sw = mk({ dirty, petsModuleUnlocked: () => false, shapesUnlocked: () => true });
  sw('pets');
  assert.ok(panes[0].cls.has('on'), '组织玩家可进入异兽 tab 的异形分区');
  assert.equal(dirty.pets, true);
});

test('v4.6.4 切换 tab：非脏键 tab（如 religion）按需立即渲染', () => {
  fakeDom(['religion', 'bazaar', 'mirror']);
  const hits = [];
  const sw = mk({
    renderReligionPanel: () => hits.push('religion'),
    renderBazaarPanel: () => hits.push('bazaar'),
    renderMirror: () => hits.push('mirror'),
  });
  sw('religion'); sw('bazaar'); sw('mirror');
  assert.deepEqual(hits, ['religion', 'bazaar', 'mirror']);
});

test('v4.6.4 结构守卫：switchTab 只在 ui/tabRouter.js 实现，main.js 只装配', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("from './ui/tabRouter.js'"));
  assert.ok(!/function switchTab\(id\)/.test(main), 'main.js 不得再有 switchTab 实现');
  assert.match(main, /const switchTab = createTabRouter\(\{/);
});
