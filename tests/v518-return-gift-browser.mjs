// v5.1.8 回归礼包浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 离线 9 小时回程：EP 按 48 游戏天上限结算，礼包给最高档 ×2.0 / 5 游戏天，日志无「小时/分钟」；
// ② 暂停预览：按游戏天展示，给出礼包档位，不再有离线升级；
// ③ 离线面板：折算上限 48 天、礼包档位表，offline-upg-list 挂载点已移除。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const offlineSave = () => JSON.stringify({
  _version: 6, chapter: '6', storyline: 'default',
  startedAt: Date.now() - 30 * 86400000, runStartedAt: Date.now() - 86400000,
  ep: 0, rp: 0,
  upgrades: { storage: 12, scribble: 60 },
  tech: { offline1: true },
  resDiscovered: { ep: true, rp: true },
  lastSeen: Date.now() - 9 * 3600 * 1000,
});

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});

async function openPage(save) {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), save);
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1600);
  return { page, errors };
}

try {
  console.log('\n[① 离线 9 小时回程：礼包最高档 + 游戏天口径]');
  {
    const { page, errors } = await openPage(offlineSave());
    const log = await page.evaluate(() => document.getElementById('log-content')?.innerText || '');
    /回归礼包 ×2\.0/.test(log)
      ? ok('回程发最高档礼包', log.split('\n').find(l => /回归礼包/.test(l))?.slice(0, 60))
      : bad('未发礼包', log.slice(-120));
    /48天/.test(log) ? ok('离线时长按游戏天展示', '48天') : bad('未见 48 天', log.slice(-80));
    !/小时|分钟/.test(log) ? ok('日志无小时/分钟口径') : bad('日志仍出现小时/分钟', log.slice(-80));
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');

    console.log('\n[② 暂停预览：游戏天 + 礼包档位]');
    await page.evaluate(() => document.getElementById('pauseBtn')?.click());
    await sleep(1400);
    const p = await page.evaluate(() => ({
      info: document.getElementById('pause-info')?.innerText || '',
      open: document.getElementById('pause-modal')?.style.display,
    }));
    p.open === 'flex' ? ok('暂停弹框打开') : bad('暂停弹框未打开');
    const title = await page.evaluate(() => document.getElementById('pause-modal-title')?.textContent || '');
    title.trim() === '系统暂停' ? ok('标题不再带「模拟离线」') : bad('标题仍有多余后缀', title);
    /回归礼包/.test(p.info) ? ok('预览给出礼包档位') : bad('预览缺礼包', p.info.slice(0, 80));
    !/已暂停/.test(p.info) ? ok('已暂停时长行已删除') : bad('仍有「已暂停」行', p.info.slice(0, 60));
    !/预计离线收入/.test(p.info) ? ok('预计收入行已删除') : bad('仍有预计收入行', p.info.slice(0, 60));
    !/按离线效率/.test(p.info) ? ok('底部算法解释已删除') : bad('仍有底部解释', p.info.slice(0, 60));
    !/模拟离线/.test(p.info) ? ok('预览无「模拟离线」') : bad('预览仍有模拟离线');
    !/离线升级/.test(p.info) ? ok('预览无离线升级') : bad('预览仍有离线升级');
    !/\d+\s*小时|分钟/.test(p.info) ? ok('预览无小时/分钟') : bad('预览仍有小时/分钟', p.info.slice(0, 80));
    await page.evaluate(() => document.getElementById('pause-resume')?.click());
    await sleep(900);

    console.log('\n[③ 离线面板：折算上限与档位表]');
    await page.evaluate(() => {
      (window.__timerIds || []).forEach(id => clearInterval(id));
      window.__qa.sim.switchTab('offline');
    });
    await sleep(700);
    const panel = await page.evaluate(() => ({
      text: document.getElementById('offline-panel')?.innerText || '',
      hasUpg: !!document.getElementById('offline-upg-list'),
    }));
    /离线折算上限/.test(panel.text) ? ok('上限改「折算」口径') : bad('缺折算上限行', panel.text.slice(0, 80));
    /48 ?天/.test(panel.text) ? ok('上限显示 48 游戏天') : bad('上限非 48 天', panel.text.slice(0, 80));
    /回归礼包/.test(panel.text) ? ok('面板列出礼包档位') : bad('面板缺礼包');
    /48 游戏天 · ×2\.0 · 持续 5 天/.test(panel.text) ? ok('最高档持续 5 游戏天') : bad('最高档未收到 5 天', panel.text.match(/48 游戏天[^\n]*/)?.[0] || '');
    !panel.hasUpg ? ok('offline-upg-list 已移除') : bad('仍存在离线升级挂载点');
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(`\n[result] ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
