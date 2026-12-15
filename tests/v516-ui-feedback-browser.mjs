// v5.1.0-alpha 七补浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ①「设施」类目标题在卡片列表上方，点击照常折叠列表（内容不再跑到标题之上）。
// ②「星际同调」研究卡文案为白话口径，且一次性解锁项不带「+100%」尾巴。
// ③ 深渊四类目（探采平台 / 裂隙强化 / 科技 / 遗物）字号与颜色统一；「裂隙科技」已改名。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const save = JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
  ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0, riftsSealed: 3, _rpOverflowSeen: true,
  milesDone: { 10000: 1 },
  upgrades: { storage: 20, deep_bin: 14, rp_vault: 5, dm_vault: 2 },
  buildings: {},
  tech: { ai_core: true, rift_tech: true, deep_space: true },
  // 深渊协议组累计 4 级 → 「星际」研究组开放（rp_sync 在该组）
  rpTheories: { rp_policy: 2, rp_crew: 2 },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, pt: true, vs: true },
  _riftSeen: true, _riftT: 0, _riftNextSec: 3600,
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
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), save);
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1300);
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
    window.__qa.sim.render();
  });

  console.log('\n[① 设施类目：标题在上、内容在下]');
  const shop = await page.evaluate(() => {
    const t = document.getElementById('bld-title');
    const list = document.getElementById('building-list');
    const idx = el => el && el.parentElement ? [...el.parentElement.children].indexOf(el) : -1;
    return { titleBefore: idx(t) >= 0 && idx(t) < idx(list), gap: idx(list) - idx(t), arrow: !!t?.querySelector('.rp-fold-arrow') };
  });
  shop.titleBefore && shop.gap === 1
    ? ok('设施标题紧挨在卡片列表之前', `相邻 index 差 ${shop.gap}`)
    : bad('设施布局异常', JSON.stringify(shop));
  shop.arrow ? ok('收起箭头挂在类目标题上') : bad('折叠箭头缺失');

  await page.click('#bld-title');
  const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('building-list')).display);
  hidden === 'none' ? ok('点击类目标题收起设施列表') : bad('收起未生效', hidden);
  await page.click('#bld-title');
  const shown = await page.evaluate(() => getComputedStyle(document.getElementById('building-list')).display);
  shown !== 'none' ? ok('再次点击展开设施列表') : bad('展开未生效', shown);

  console.log('\n[② 星际同调文案]');
  await page.evaluate(() => window.__qa.sim.switchTab('rp'));
  await sleep(700);
  const sync = await page.evaluate(() => {
    const card = document.querySelector('[data-research="rp_sync"]');
    if (!card) return null;
    return {
      name: card.querySelector('.name span')?.textContent?.trim() || '',
      desc: card.querySelector('.desc')?.textContent?.trim() || '',
      title: card.getAttribute('title') || '',
    };
  });
  if (!sync) bad('未找到星际同调研究卡（研究组未开放）');
  else {
    sync.desc === 'RP / PT 上限跟随 EP 上限提高'
      ? ok('卡面写明具体加成，无「产出基座/联动」术语', sync.desc)
      : bad('卡面文案异常', sync.desc);
    !/\+100%|产出基座|联动/.test(sync.desc + sync.title)
      ? ok('一次性解锁项不再拼 +100%')
      : bad('仍含旧口径', `${sync.desc} | ${sync.title}`);
  }

  console.log('\n[③ 深渊类目：改名 + 字体统一]');
  await page.evaluate(() => window.__qa.sim.switchTab('rift-tab'));
  await sleep(900);
  const abyss = await page.evaluate(() => {
    // v5.2.18：类目标题分属子页——探采平台在总览、P房在赛车、裂隙/遗物各自子页，逐个切子页确认可见。
    const subBtn = id => [...document.querySelectorAll('#abyss-subtabs [data-abyss-subtab]')].find(b => b.dataset.abyssSubtab === id);
    const ids = ['vehicle-title', 'abyss-rift-sec-title', 'dm-shop-title', 'relic-title'];
    const subOf = { 'vehicle-title': 'overview', 'dm-shop-title': 'race', 'abyss-rift-sec-title': 'rift', 'relic-title': 'relics' };
    const cats = ids.map(id => {
      const el = document.getElementById(id);
      if (!el) return { id, missing: true };
      subBtn(subOf[id])?.click(); // 每次取数前都切到它所在的子页（同组会重复点，幂等）
      const cs = getComputedStyle(el);
      return { id, text: el.textContent.trim(), font: cs.fontSize, color: cs.color, cls: el.className, shown: !!el.getClientRects().length };
    });
    const panel = document.getElementById('rift-tab-panel');
    const title = document.getElementById('abyss-rift-sec-title');
    return {
      cats,
      // vehicle-title（探采平台）无载具时按设计整区隐藏（renderProbeSwitch），不纳入可见性断言
      allShown: cats.filter(c => c.id !== 'vehicle-title').every(c => c.shown === true),
      titleBeforePanel: !!(title && panel && title.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING),
      firstIsLevel: panel.firstElementChild ? panel.firstElementChild.hasAttribute('data-rift-level') : false,
      innerLabel: /裂隙科技|裂隙强化/.test(panel.textContent || ''),
      bodyHasOldName: /裂隙科技/.test(document.querySelector('#tab-rift-tab')?.textContent || ''),
    };
  });
  const fonts = new Set(abyss.cats.map(c => c.font));
  const colors = new Set(abyss.cats.map(c => c.color));
  abyss.allShown ? ok('P房/裂隙/遗物类目标题在各自子页切出后真实可见') : bad('存在隐藏子页内不可见的类目标题', JSON.stringify(abyss.cats));
  fonts.size === 1 && abyss.cats.every(c => c.font === '13px')
    ? ok('四类目字号统一 13px', abyss.cats.map(c => `${c.text}=${c.font}`).join(' / '))
    : bad('类目字号不一致', JSON.stringify(abyss.cats));
  colors.size === 1 ? ok('四类目颜色统一', [...colors][0]) : bad('类目颜色不一致', JSON.stringify(abyss.cats));
  abyss.cats.some(c => c.text === '裂隙强化') ? ok('「裂隙科技」已改名「裂隙强化」') : bad('改名未生效', JSON.stringify(abyss.cats.map(c => c.text)));
  abyss.titleBeforePanel && abyss.firstIsLevel
    ? ok('裂隙强化标题在面板上方，等级行是面板首块')
    : bad('裂隙分区结构异常', JSON.stringify({ t: abyss.titleBeforePanel, f: abyss.firstIsLevel }));
  !abyss.innerLabel ? ok('面板内不再有 11px 小字重复标题') : bad('面板内仍残留小字标题');
  !abyss.bodyHasOldName ? ok('深渊页无「裂隙科技」残留') : bad('旧名残留');

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现 pageerror', errors.join(' | '));
  console.log(`\n通过 ${pass} / 失败 ${fail}`);
  if (fail) process.exitCode = 1;
} finally { await browser.close(); }
