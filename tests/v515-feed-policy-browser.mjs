// v5.1.0-alpha 六补浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 异兽投喂：Lv5+ 任务需求 >5 且存量 ≥5 → 「投喂×5」；存量 3 份 → 降级「投喂」且可点。
// ② 周期政策面板：顶部规则说明整行下线（不再出现「逐组选定」「每轮（晋升后）重选」）。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const baseSave = spec => JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
  ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0, riftsSealed: 3, _rpOverflowSeen: true,
  milesDone: { 10000: 1 },
  upgrades: { storage: 20, deep_bin: 14, rp_vault: 5, dm_vault: 2 },
  buildings: {}, tech: { ai_core: true, rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, pt: true, vs: true },
  _riftSeen: true, _riftT: 0, _riftNextSec: 3600,
  petFood: 500, petSilo: { foodLv: 5, snackLv: 5 },
  petSnack: 0, petSnackSpecial: spec ? { hamster: spec } : {},
  _petBuys: { snack: 30 }, // 已买够通用零食 → 专用货架开张（货架徽标用于核对消耗份数）
  pets: {
    hamster: { icon: '🐹', name: '庭鼠', level: 6, exp: 0, gen: 1, tier: 1, hunger: 100,
      quest: { total: 4, done: 0, need: 12, prog: 0 } },
  },
});

async function openWith(browser, spec) {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), baseSave(spec));
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
    window.__qa.sim.render();
    window.__qa.sim.switchTab('pets');
  });
  await sleep(600);
  return { page, errors };
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});
try {
  console.log('\n[A 存量 5 份 → 投喂×5]');
  {
    const { page, errors } = await openWith(browser, 5);
    const btn = await page.evaluate(() => {
      const b = document.querySelector('[data-pet-card="hamster"] [data-pet-feed]');
      return b ? { text: b.textContent.trim(), disabled: b.disabled, count: b.dataset.petFeedCount } : null;
    });
    btn ? (btn.text === '🍽️ 投喂×5' && !btn.disabled
      ? ok('5 份专用零食：按钮为「投喂×5」且可点', btn.text)
      : bad('按钮状态异常', JSON.stringify(btn))) : bad('未渲染投喂按钮');
    btn && btn.count === '5' ? ok('点击批次 data-pet-feed-count=5') : bad('批次数据异常', btn && btn.count);

    await page.click('[data-pet-card="hamster"] [data-pet-feed]');
    await sleep(400);
    const after = await page.evaluate(() => {
      const shelf = document.querySelector('[data-pet-snack-special="hamster"] .pet-stock-badge');
      const b = document.querySelector('[data-pet-card="hamster"] [data-pet-feed]');
      return { stock: shelf ? Number(shelf.textContent.trim()) : null, label: b ? b.textContent.trim() : '' };
    });
    after.stock === 0 ? ok('一次投喂吃掉 5 份专用零食', `余 ${after.stock}`) : bad('批量投喂结算异常', JSON.stringify(after));
    errors.length === 0 ? ok('A 场景零脚本错误') : bad('A 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[B 存量 3 份 → 降级投喂]');
  {
    const { page, errors } = await openWith(browser, 3);
    const btn = await page.evaluate(() => {
      const b = document.querySelector('[data-pet-card="hamster"] [data-pet-feed]');
      return b ? { text: b.textContent.trim(), disabled: b.disabled, count: b.dataset.petFeedCount } : null;
    });
    btn ? (btn.text === '🍽️ 投喂' && !btn.disabled
      ? ok('库存不足 5 份：降级为「投喂」且可点', btn.text)
      : bad('降级异常', JSON.stringify(btn))) : bad('未渲染投喂按钮');
    btn && btn.count === '1' ? ok('点击批次 data-pet-feed-count=1') : bad('批次数据异常', btn && btn.count);

    await page.click('[data-pet-card="hamster"] [data-pet-feed]');
    await sleep(400);
    const after = await page.evaluate(() => {
      const shelf = document.querySelector('[data-pet-snack-special="hamster"] .pet-stock-badge');
      const b = document.querySelector('[data-pet-card="hamster"] [data-pet-feed]');
      return { stock: shelf ? Number(shelf.textContent.trim()) : null, label: b ? b.textContent.trim() : '' };
    });
    after.stock === 2 ? ok('只消耗 1 份专用零食', `余 ${after.stock}`) : bad('单份投喂结算异常', JSON.stringify(after));
    after.label === '🍽️ 投喂' ? ok('投喂后仍为单份模式并保持可点', after.label) : bad('投喂后按钮状态异常', after.label);
    errors.length === 0 ? ok('B 场景零脚本错误') : bad('B 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[C 周期政策面板文案]');
  {
    const { page, errors } = await openWith(browser, 5);
    await page.evaluate(() => window.__qa.sim.switchTab('policy'));
    await sleep(500);
    const txt = await page.evaluate(() => document.getElementById('policy-panel')?.textContent || '');
    const hasDesc = /逐组选定|每轮（晋升后）重选/.test(txt);
    hasDesc ? bad('顶部规则说明仍存在') : ok('顶部规则说明已下线');
    !/距上次选择还需|约 1\.0 年/.test(txt) ? ok('冷却倒计时文案已下线') : bad('仍残留组间冷却倒计时');
    txt.includes('当前生效') || txt.includes('可选用') || txt.includes('冷却中')
      ? ok('政策卡仍正常渲染', `${txt.length} 字`)
      : bad('政策面板疑似空渲染', txt.slice(0, 120));
    errors.length === 0 ? ok('C 场景零脚本错误') : bad('C 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log(`\n通过 ${pass} / 失败 ${fail}`);
  if (fail) process.exitCode = 1;
} finally { await browser.close(); }
