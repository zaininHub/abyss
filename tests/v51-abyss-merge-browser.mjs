// v5.1.0-alpha UI 合并浏览器验收：裂隙 + 遗物合并为「深渊」单页签（玩法零改动）。
// 计时口径沿用 dev/5.1 已有的 gameNow 全局游戏时钟，本测试不涉及计时。
// 用法：node tests/v51-abyss-merge-browser.mjs （先 npm run build；Chrome 走 tests/_chrome.mjs 单源）
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

// 种子：给足资源 + 章节解锁，让 rift / relics 两个 tab 都可见、四分区都能渲染。
const mkSave = () => JSON.stringify({
  _version: 6, chapter: '8', storyline: 'line_order', startedAt: Date.now() - 86400000,
  ep: 1e9, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0,
  upgrades: { atrium: 5, rift: 5 }, buildings: {}, tech: { ai_core: true, rift_tech: true },
  discoveries: { dm: true, rift: true, abyss: true },
  _riftSeen: true, _whisperSeen1: true,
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
  await sleep(350);

  console.log('\n[深渊单页签合并]');
  // 1. 按钮结构
  const btns = await page.evaluate(() => {
    const rift = document.getElementById('btn-rift-tab');
    const relics = document.getElementById('btn-relics');
    return {
      riftText: rift?.textContent ?? '',
      riftVisible: rift ? getComputedStyle(rift).display !== 'none' : false,
      relicsExists: !!relics,
      relicsHidden: relics ? getComputedStyle(relics).display === 'none' : false,
    };
  });
  btns.riftText.includes('深渊') ? ok('裂隙入口改名「深渊」', btns.riftText) : bad('按钮文案不符', btns.riftText);
  btns.riftVisible ? ok('深渊按钮可见') : bad('深渊按钮不可见');
  btns.relicsExists && btns.relicsHidden ? ok('遗物按钮别名保留但隐藏') : bad('遗物别名异常', JSON.stringify(btns));

  // 2. pane 结构：四分区都在 #tab-rift-tab 内，旧 #tab-relics 为空
  const panes = await page.evaluate(() => {
    const abyss = document.getElementById('tab-rift-tab');
    const old = document.getElementById('tab-relics');
    const ids = ['rift-tab-panel', 'vehicle-shop', 'dm-shop', 'relics-panel'];
    return {
      allInAbyss: ids.every(id => abyss?.querySelector('#' + id)),
      oldEmpty: !old || old.children.length === 0,
    };
  });
  panes.allInAbyss ? ok('四分区全部迁入唯一深渊 pane') : bad('分区缺失');
  panes.oldEmpty ? ok('旧 #tab-relics 为空别名 pane') : bad('旧 pane 仍有内容');

  // 3. 两个入口 id 都能打开同一 pane；v5.2.18 起 pane 内是四个子页签，
  //    每个子页只显示自己的分区（旧断言按「全部同页可见」取元素，子页签上线后会假红）。
  for (const [id, sub] of [['rift-tab', 'rift'], ['relics', 'relics']]) {
    await page.evaluate(x => window.__qa.sim.switchTab(x), id);
    await sleep(250);
    const state = await page.evaluate(subId => {
      const abyss = document.getElementById('tab-rift-tab');
      const btn = [...document.querySelectorAll('#abyss-subtabs [data-abyss-subtab]')].find(b => b.dataset.abyssSubtab === subId);
      if (btn) btn.click();
      const subpane = document.querySelector(`#tab-rift-tab .abyss-subpane[data-abyss-subtab="${subId}"]`);
      const shown = el => !!el && el.getClientRects().length > 0;
      const vis = {
        rift: shown(document.getElementById('rift-tab-panel')),
        dm: shown(document.getElementById('dm-shop')),
        relic: shown(document.getElementById('relics-panel')),
      };
      return {
        paneOn: abyss?.classList.contains('on'),
        hasSubBtn: !!btn,
        subOn: !!subpane && subpane.classList.contains('on'),
        vis,
      };
    }, sub);
    const targetOk = sub === 'rift'
      ? state.subOn && state.vis.rift && !state.vis.dm && !state.vis.relic
      : state.subOn && state.vis.relic && !state.vis.rift && !state.vis.dm;
    state.paneOn && state.hasSubBtn && targetOk
      ? ok(`入口 ${id} → 深渊 pane + 「${sub}」子页可见（其余子页隐藏）`, JSON.stringify(state.vis))
      : bad(`入口 ${id} / 子页 ${sub} 异常`, JSON.stringify(state));
    await sleep(200);
  }

  // 4. 折叠边界仍在：dm-shop-title 是 13px 可折叠 h3（bindFoldToggle 动态加 foldable-h3），
  //    relic-title 是普通 h3 分隔（v2.8.0 起遗物卡本身不折叠）——两者都要在原位置。
  const fold = await page.evaluate(() => {
    const dm = document.getElementById('dm-shop-title');
    const relic = document.getElementById('relic-title');
    const abyss = document.getElementById('tab-rift-tab');
    const dmEl = abyss?.querySelector('#dm-shop'), relicEl = abyss?.querySelector('#relics-panel');
    return {
      dmFs: dm ? getComputedStyle(dm).fontSize : '',
      dmFoldable: !!dm?.classList.contains('foldable-h3'),
      relicTag: relic?.tagName,
      order: dm && relic && dmEl && relicEl
        ? dm.compareDocumentPosition(relic) === Node.DOCUMENT_POSITION_FOLLOWING
          && relic.compareDocumentPosition(relicEl) === Node.DOCUMENT_POSITION_FOLLOWING
        : false,
    };
  });
  fold.dmFs === '13px' && fold.dmFoldable ? ok('dm-shop-title 折叠边界保留（13px foldable-h3）', fold.dmFs) : bad('dm 折叠边界异常', JSON.stringify(fold));
  fold.relicTag === 'H3' && fold.order ? ok('relic-title 顺序边界保留（dm-shop → relic-title → relics-panel）') : bad('遗物边界顺序异常', JSON.stringify(fold));

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现 pageerror', errors.join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  if (fail > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
