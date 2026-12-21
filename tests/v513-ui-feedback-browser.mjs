// 5.1.0-alpha 三补反馈浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ①深入探索状态块已从深渊页签删除（左列挂卡/紧急脱出仍在）；②「深渊科技」→「科技」；
// ③当前大模块 tab（.btn.on）鼠标悬停不变色。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

// 深入探索中的存档：until 用游戏时钟（gameMs + 60s），确保 renderRiftPanel 处于探索态。
const save = JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
  ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 6.9, riftsSealed: 3, _rpOverflowSeen: true,
  milesDone: { 10000: 1 },
  upgrades: { storage: 20, deep_bin: 14, rp_vault: 5, dm_vault: 2 },
  buildings: {}, tech: { ai_core: true, rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, vs: true },
  _riftSeen: true, _riftT: 0, _riftNextSec: 3600,
  riftExpedition: { level: 6, until: 60000, gainedDm: 12.7, gainedVs: 0 },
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

  console.log('\n[5.1 三补反馈三项]');
  const block = await page.evaluate(() => {
    const tab = document.getElementById('tab-rift-tab');
    const panel = tab?.querySelector('#rift-tab-panel');
    const text = panel?.textContent || '';
    return {
      text,
      progress: text.includes('探索进度'),
      dmGain: text.includes('已获 DM'),
      vsGain: text.includes('已获 VS'),
      corrupt: text.includes('当前腐化'),
      heroStatus: document.getElementById('rift-eta')?.textContent || '',
      abort: !!document.getElementById('abort-rift-ex'),
    };
  });
  !block.progress && !block.dmGain && !block.vsGain && !block.corrupt
    ? ok('深入探索状态块已从深渊页签删除') : bad('探索状态块仍存在', JSON.stringify(block));
  block.abort ? ok('紧急脱出按钮保留') : bad('紧急脱出按钮丢失');

  const title = await page.evaluate(() => document.getElementById('dm-shop-title')?.textContent?.trim() || '');
  title === '科技' ? ok('深渊科技改名科技', title) : bad('分区标题异常', title);
  const noOld = await page.evaluate(() => !document.body.textContent.includes('深渊科技'));
  noOld ? ok('页面无「深渊科技」残留文案') : bad('仍有「深渊科技」残留');

  const hover = await page.evaluate(() => {
    const btn = document.querySelector('.tabs .btn.on');
    if (!btn) return { err: '无选中 tab' };
    const before = getComputedStyle(btn);
    const beforeStyle = { bg: before.backgroundImage, border: before.borderColor, shadow: before.boxShadow };
    // hover 由 CSS 负责，用选择器匹配验证覆盖规则生效（Puppeteer 的 hover 受 headless 合成影响不稳定）
    const rule = [...document.styleSheets].flatMap(ss => {
      try { return [...ss.cssRules]; } catch { return []; }
    }).find(r => r.selectorText === '.tabs .btn.on:not(:disabled):hover');
    return { beforeStyle, hasRule: !!rule, ruleText: rule?.cssText || '' };
  });
  // CSSOM 把 #2757a6/#58a6ff 规范化为 rgb(39,87,166)/rgb(88,166,255)，按规范化值断言。
  hover.hasRule && /rgb\(39, 87, 166\), rgb\(88, 166, 255\)/.test(hover.ruleText)
    ? ok('选中 tab hover 有锁回蓝底的覆盖规则', hover.beforeStyle.bg.slice(0, 40))
    : bad('选中 tab hover 覆盖规则缺失', JSON.stringify(hover));

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现 pageerror', errors.join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  if (fail > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
