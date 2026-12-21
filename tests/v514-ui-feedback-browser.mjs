// 5.1.0-alpha 五补反馈浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ①顶栏天数满一年显示「X年X天」；②律令演绎不再在无政策时凭空加成（读侧乘区）。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const DAY_MS = 600000; // = core/time.js MS_PER_DAY
// 400 游戏天前开局 → 顶栏应显示「1年35天」。
const save = JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss',
  startedAt: Date.now() - 400 * DAY_MS,
  runStartedAt: Date.now() - 400 * DAY_MS,
  ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0, riftsSealed: 3, _rpOverflowSeen: true,
  milesDone: { 10000: 1 },
  upgrades: { storage: 20, deep_bin: 14 },
  buildings: {}, tech: { ai_core: true, rift_tech: true },
  policies: {}, rpTheories: { rp_policy: 8 }, // 律令 Lv8 + 零政策 → 乘区应恒 1
  resDiscovered: { ep: true, rp: true, dm: true, es: true, vs: true, faith: true },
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

  console.log('\n[5.1 五补反馈两项]');
  const dayText = await page.evaluate(() => document.querySelector('#h-tide .tide-day')?.textContent?.trim() || '');
  /^\d+年(\d+天)?$/.test(dayText) ? ok('顶栏满一年显示「X年X天」', dayText) : bad('顶栏天格式异常', dayText);

  // 律令演绎读侧修正由 v514-U3 单测精确锁数值；这里只确认页面在「律令Lv8+零政策」存档下可正常渲染。
  const bodyOk = await page.evaluate(() => !!document.getElementById('h-tide') && document.body.textContent.length > 0);
  bodyOk ? ok('律令Lv8+零政策存档正常渲染') : bad('页面渲染异常');

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现 pageerror', errors.join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败\n`);
  if (fail > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
