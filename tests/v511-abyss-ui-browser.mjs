// 5.1.0-alpha 深渊模块优化浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// 覆盖：遗物改名去嵌套 / 统计三行下线 / 裂隙等级在裂隙科技内 / 深渊科技 / 探采平台位置。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const mkSave = () => JSON.stringify({
  _version: 6, chapter: '8', storyline: 'line_order', startedAt: Date.now() - 86400000,
  ep: 1e9, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0, riftsSealed: 3,
  upgrades: { atrium: 5, rift: 5 }, buildings: {}, tech: { ai_core: true, rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, vs: true },
  _riftSeen: true, _purifierSeen: true,
});

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.evaluateOnNewDocument(s => {
    localStorage.setItem('abyss_idle_v2', s);
    localStorage.removeItem('abyss_skin');
  }, mkSave());
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1300);
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    const D = window.__gameDirty;
    for (const k of Object.keys(D || {})) D[k] = true;
    window.__qa.sim.render();
  });
  await page.evaluate(() => window.__qa.sim.switchTab('rift-tab'));
  await sleep(400);

  console.log('\n[深渊模块 UI 优化]');
  const r = await page.evaluate(() => {
    const pane = document.getElementById('tab-rift-tab');
    const el = id => document.getElementById(id);
    // v5.2.18：撤掉「探采」并入总览、P房移入赛车 → 四个子页签；
    //   校验：子页签顺序 + 每个分区落在正确子页 + 子页内部顺序。
    const subTabIds = [...document.querySelectorAll('#abyss-subtabs [data-abyss-subtab]')].map(b => b.dataset.abyssSubtab);
    const paneOf = id => {
      const node = el(id);
      return node && pane.contains(node) ? (node.closest('.abyss-subpane')?.dataset.abyssSubtab || '') : '';
    };
    const expectPane = {
      'abyss-subres': 'overview', 'probe-title': 'overview', 'probe-switch-host': 'overview', 'vehicle-title': 'overview',
      'race-title': 'race', 'race-panel': 'race',
      'dm-shop-title': 'race', 'race-car-shop': 'race', 'dm-shop': 'race',
      'abyss-rift-sec-title': 'rift', 'rift-tab-panel': 'rift',
      'relic-title': 'relics', 'relics-panel': 'relics',
    };
    const subOrderOk = subTabIds.join(',') === 'overview,race,rift,relics';
    const subMapOk = Object.keys(expectPane).every(id => paneOf(id) === expectPane[id]);
    const idxInPane = id => {
      const node = el(id);
      const sp = node?.closest('.abyss-subpane');
      return sp ? [...sp.querySelectorAll('*')].indexOf(node) : -1;
    };
    const innerOrder = idxInPane('abyss-subres') < idxInPane('probe-title')
      && idxInPane('race-title') < idxInPane('race-panel')
      && idxInPane('race-panel') < idxInPane('dm-shop-title')
      && idxInPane('dm-shop-title') < idxInPane('race-car-shop')
      && idxInPane('race-car-shop') < idxInPane('dm-shop')
      && idxInPane('abyss-rift-sec-title') < idxInPane('rift-tab-panel')
      && idxInPane('relic-title') < idxInPane('relics-panel');
    const order = subOrderOk && subMapOk && innerOrder;
    const riftPanel = el('rift-tab-panel');
    const relics = el('relics-panel');
    const techHead = [...(riftPanel?.querySelectorAll('div') || [])]
      .find(d => d.textContent.trim() === '裂隙科技' && d.children.length === 0);
    const levelRow = riftPanel?.querySelector('.rift-level-row');
    return {
      order, subOrderOk, subMapOk, innerOrder, subTabIds,
      subRes: !!el('abyss-subres')?.querySelector('.sub-res-row'),
      subResText: el('abyss-subres')?.textContent?.trim() || '',
      dmTitle: el('dm-shop-title')?.textContent?.trim() || '',
      relicTitle: el('relic-title')?.textContent?.trim() || '',
      riftText: riftPanel?.textContent || '',
      etaGone: !riftPanel?.querySelector('#rift-eta-tab'),
      techHead: !!techHead,
      levelInTech: !!techHead && !!levelRow && techHead.nextElementSibling === levelRow,
      levelFirst: !!riftPanel && !!riftPanel.firstElementChild && riftPanel.firstElementChild.hasAttribute('data-rift-level'),
      relicNestedPanels: relics?.querySelectorAll('.panel').length ?? -1,
      relicCards: relics?.querySelectorAll('[data-relic]').length ?? 0,
      dmFoldable: !!el('dm-shop-title')?.classList.contains('foldable-h3'),
      relicAfterDm: !!el('dm-shop-title') && !!el('relic-title')
        && el('dm-shop-title').compareDocumentPosition(el('relic-title')) === Node.DOCUMENT_POSITION_FOLLOWING,
    };
  });

  r.order ? ok('四个子页签顺序正确，各分区落在对应子页且页内有序', JSON.stringify(r.subTabIds)) : bad('子页签/分区归属异常', JSON.stringify({ subOrderOk: r.subOrderOk, subMapOk: r.subMapOk, innerOrder: r.innerOrder }));
  r.subRes && r.subResText.includes('DM') && r.subResText.includes('余烬')
    ? ok('子资源余额行独立常显', r.subResText) : bad('子资源行缺失', r.subResText);
  /^▼?P房$/.test(r.dmTitle) ? ok('商店标题为 P房', r.dmTitle) : bad('商店标题异常', r.dmTitle);
  r.relicTitle === '遗物' ? ok('深渊遗物改名遗物', r.relicTitle) : bad('遗物标题异常', r.relicTitle);
  for (const t of ['封印次数', '裂隙间隔', '下次裂隙']) {
    !r.riftText.includes(t) ? ok(`统计行「${t}」已去除`) : bad(`统计行「${t}」仍存在`);
  }
  r.etaGone ? ok('#rift-eta-tab 快刷挂载点已移除') : bad('#rift-eta-tab 仍存在');
  // v5.1.0-alpha 再反馈：类目标题升为 pane 级 h3#abyss-rift-sec-title（改名「裂隙强化」），
  //   等级行因此成为面板内第一块内容；面板内不再有 11px 小字标题。
  r.levelFirst ? ok('裂隙等级位于「裂隙强化」分区内首位') : bad('裂隙等级位置异常', JSON.stringify(r));
  r.relicNestedPanels === 0 && r.relicCards > 0
    ? ok('遗物区无嵌套 .panel，卡片单层渲染', `${r.relicCards} 张卡`) : bad('遗物区仍有嵌套或卡片缺失', JSON.stringify(r));
  r.dmFoldable && r.relicAfterDm ? ok('折叠边界保持：科技可折叠、遗物标题在后') : bad('折叠边界异常', JSON.stringify(r));

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现 pageerror', errors.join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  if (fail > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
