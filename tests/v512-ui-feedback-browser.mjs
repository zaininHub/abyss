// 5.1.0-alpha 反馈浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ①「下一次裂隙」按游戏天显示；② 商店卡无「本级无提升/已达上限」；③ 设施收起条在列表下方且可折叠。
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
  buildings: {}, tech: { ai_core: true, rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, vs: true },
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

  console.log('\n[5.1 反馈三项]');
  const eta = await page.evaluate(() => document.getElementById('rift-eta')?.textContent?.trim() || '');
  /^\d+\.\d{2} 游戏天$/.test(eta) ? ok('下一次裂隙按游戏天显示', eta) : bad('下一次裂隙文案异常', eta);

  const cards = await page.evaluate(() => [...document.querySelectorAll('#shop-list .item')]
    .map(el => el.querySelector('.desc')?.textContent?.trim() || ''));
  const badCards = cards.filter(t => /无提升|已达上限/.test(t));
  badCards.length === 0 ? ok('商店卡无「本级无提升/已达上限」', `扫描 ${cards.length} 张`) : bad('仍存在否定式文案', badCards.join(' | '));

  const fold = await page.evaluate(() => {
    const t = document.getElementById('bld-title');
    const list = document.getElementById('building-list');
    const idx = el => el && el.parentElement ? [...el.parentElement.children].indexOf(el) : -1;
    return { titleBefore: idx(t) >= 0 && idx(t) < idx(list), arrow: !!t?.querySelector('.rp-fold-arrow'), listItems: list?.children.length || 0 };
  });
  fold.titleBefore ? ok('设施类目标题在卡片列表上方', `列表 ${fold.listItems} 项`) : bad('收起条位置异常', JSON.stringify(fold));
  fold.arrow ? ok('收起条仍带折叠箭头') : bad('折叠箭头缺失');

  await page.click('#bld-title');
  const hidden = await page.evaluate(() => getComputedStyle(document.getElementById('building-list')).display);
  hidden === 'none' ? ok('点击收起条隐藏设施列表') : bad('收起未生效', hidden);
  await page.click('#bld-title');
  const shown = await page.evaluate(() => getComputedStyle(document.getElementById('building-list')).display);
  shown !== 'none' ? ok('再次点击展开设施列表') : bad('展开未生效', shown);

  errors.length === 0 ? ok('无页面脚本错误') : bad('页面脚本错误', errors.join(' | '));
  console.log(`\n通过 ${pass} / 失败 ${fail}`);
  if (fail) process.exitCode = 1;
} finally { await browser.close(); }
