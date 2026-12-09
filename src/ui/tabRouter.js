// v4.6.4：Tab 路由（switchTab）从 main.js 抽出——依赖显式注入，便于单测与后续拆分。
// 只做「切面板 + 置脏 + 按需渲染」，不持有时钟/存档等业务状态。
export function createTabRouter(deps) {
  const {
    dirty, toast, S, petsModuleUnlocked, starChartUnlocked, bindFoldToggle,
    renderRpPanel, renderResearchUpgrades, renderRpFamily, renderFamilyUpgrades,
    renderVehicles, renderDmShop, renderAchievementPanel, renderOfflinePanel,
    renderOfflineUpgrades, renderStorylinePanel, renderReligionPanel,
    renderPolicyPanel, renderDelvePanel, renderRiftPanel, renderBazaarPanel, renderMirror,
    shapesUnlocked, // v4.1.0：异形例外——组织玩家未过 PT 锚点也放行 pets tab（只开异形分区）
  } = deps;
  return function switchTab(id) {
  // v3.7.2 反馈①：程序化切换也走同一解锁判定源，防止绕过 nav 的 disabled 打开未解锁模块
  // v4.1.0：异形例外——shapesUnlocked（首组织解锁）时放行，引导行 + 异形分区在 tab 内渲染
  if (id === 'pets' && !(petsModuleUnlocked(S) || shapesUnlocked(S))) { toast('🔒 异兽将在解锁 PT 后开放'); return; }
  // v3.12.9：星图同样堵住程序化切换（QA / 自动化），与 nav 锁定态同源
  if (id === 'expedition' && !starChartUnlocked(S)) return;
  // v4.0.1 反馈②：裂隙 / 遗物合并——两个入口 id 都指向同一个「深渊」pane（#tab-rift-tab），
  // 并同时高亮唯一可见的 #btn-rift-tab；#tab-relics / #btn-relics 仅作兼容别名，永不显示。
  // 玩法不变：下方两个渲染分支对两个 id 都执行，四个分区内容完整保留。
  const abyss = id === 'rift-tab' || id === 'relics';
  const key = abyss ? 'rift-tab' : id;
  document.querySelectorAll('.tab-pane').forEach(el => el.classList.remove('on'));
  document.querySelectorAll('.tabs button').forEach(el => el.classList.remove('on'));
  const pane = document.getElementById('tab-' + key);
  const btn = document.getElementById('btn-' + key);
  if (pane) pane.classList.add('on');
  if (btn) btn.classList.add('on');
  if (id === 'shop') dirty.shop = true;
  if (id === 'tech') {
    dirty.tech = true;
    // v4.3.14 反馈③：科技树「裂隙等级」分类已删除（迁入裂隙模块）——rift-tech-title fold 绑定下线
  }
  if (id === 'rp') {
    renderRpPanel(); renderResearchUpgrades(document.getElementById('research-upgrade-list')); renderRpFamily(document.getElementById('rp-upgrade-list')); renderFamilyUpgrades(document.getElementById('family-upgrade-list'));
    // v4.2.5 反馈①：纯类目 h3 统一折叠——「晋升 RP 加成」「族升级」接入 foldable-h3（与商店设施同范式）
    for (const tid of ['rp-upgrade-title', 'family-upgrade-title']) {
      const el = document.getElementById(tid);
      if (el && !el.dataset.foldBound) { el.dataset.foldBound = '1'; bindFoldToggle(el); }
    }
  } // v3.3.1 反馈①：灵感工坊开关并入研究点页 // v2.5 ④ + v2.8.4 ④：研究升级：研究点独立栏目 + v2.7.5 ④：族升级并入 + v2.8.2 ④：RP 加成组并入
  if (abyss) {
    renderVehicles(document.getElementById('vehicle-shop'));
    renderDmShop(document.getElementById('dm-shop'));
    // v4.2.5 反馈①：「深渊商店」「深渊遗物」纯类目 h3 接入折叠（探采平台带数据行保持页级观感）；
    // 遗物标题同时是深渊商店的折叠边界（foldSiblings 到 h3 即停），防越界收起遗物面板
    // v2.8.0 反馈②：深渊遗物不再折叠（去下拉框）——遗物是纯类目，收起再展开只是多一次点击
    for (const tid of ['dm-shop-title']) {
      const t = document.getElementById(tid);
      if (t && !t.dataset.foldBound) { t.dataset.foldBound = '1'; bindFoldToggle(t); }
    }
  } // v2.7.5 ⑦：探采平台与深渊商店并入遗物 tab（DM 资源系统合一）
  if (id === 'pets') dirty.pets = true;
  if (id === 'prestige') dirty.prestige = true;
  if (id === 'achievement') renderAchievementPanel(document.getElementById('achievement-panel'));
  if (id === 'offline') {
    const offPanel = document.getElementById('offline-panel');
    if (offPanel) renderOfflinePanel(offPanel);
    // v1.3 E：离线升级列表改走分区渲染（可购置前 + 已解锁折叠 + 委托购买）
    renderOfflineUpgrades(document.getElementById('offline-upg-list'));
  }
  if (id === 'expedition') dirty.expedition = true;
  if (id === 'storyline') renderStorylinePanel();
  if (id === 'religion') {
    const relPanel = document.getElementById('religion-panel');
    if (relPanel) renderReligionPanel(relPanel);
  }
  if (id === 'policy') {
    const polPanel = document.getElementById('policy-panel');
    if (polPanel) renderPolicyPanel(polPanel);
  }
  if (id === 'delve') {
    const dvPanel = document.getElementById('delve-panel');
    if (dvPanel) renderDelvePanel(dvPanel);
  }
  if (abyss) {
    const rtPanel = document.getElementById('rift-tab-panel');
    if (rtPanel) renderRiftPanel(rtPanel);
  }
  if (id === 'bazaar') { // v3.0.0：深渊集市
    const bzPanel = document.getElementById('bazaar-panel');
    if (bzPanel) renderBazaarPanel(bzPanel);
  }
  if (id === 'mirror') { // v2.5.0：镜像协议
    const mPanel = document.getElementById('mirror-panel');
    if (mPanel) renderMirror(mPanel);
  }
}
}
