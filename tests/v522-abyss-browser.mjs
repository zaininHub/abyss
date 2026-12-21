// v5.2.2 浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 政策面板不再出现组间冷却倒计时；
// ② 裂隙强化 / 遗物按类递进揭示（初始只显示第一类）；
// ③ 单个升级项起游戏天工期：卡内出现进度条、按钮「解锁中」、等级不即时生效；
// ④ 工期到点结算后揭示下一类；
// ⑤ 旧档余烬按 10:1 折算并封顶 5。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const baseSave = () => JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
  gameMs: 1 + 600000, ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7,
  riftEmber: 1e5, corruption: 0, riftsSealed: 3,
  upgrades: { scooter: 1, storage: 20 }, tech: { rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, pt: true, faith: true, es: true },
  _riftSeen: true, _riftT: 0, _riftNextSec: 3600,
  riftUpgrades: {}, relics: {}, abyssWork: { rift: {}, relic: {} },
});

async function openWith(browser) {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), baseSave());
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);
  await page.evaluate(() => {
    for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
    window.__qa.sim.switchTab('rift-tab');
    window.__qa.sim.render();
  });
  await sleep(500);
  return { page, errors };
}

// v5.3.3：深渊已分「总揽 / 赛车 / 裂隙」子页签；本脚本的裂隙/遗物验收先切到对应子页。
async function switchAbyssSub(page, id) {
  await page.evaluate((sub) => {
    document.querySelector(`#abyss-subtabs [data-abyss-subtab="${sub}"]`)?.click();
    window.__qa.sim.render();
  }, id);
  await sleep(250);
}

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});
try {
  const { page, errors } = await openWith(browser);

  console.log('\n[A 政策冷却倒计时下线]');
  {
    const txt = await page.evaluate(() => {
      window.__qa.sim.switchTab('policy'); window.__qa.sim.render();
      return document.getElementById('policy-panel')?.textContent || '';
    });
    !/距上次选择还需|约 1\.0 年/.test(txt) ? ok('顶部倒计时已下线') : bad('仍残留倒计时');
    /当前生效|可选用|冷却中/.test(txt) ? ok('政策卡仍正常渲染') : bad('政策面板疑似空渲染');
  }

  console.log('\n[B 按类递进揭示]');
  await page.evaluate(() => { window.__qa.sim.switchTab('rift-tab'); window.__qa.sim.render(); });
  await sleep(400);
  await switchAbyssSub(page, 'overview');
  {
    const got = await page.evaluate(() => ({
      rift: [...document.querySelectorAll('#rift-tab-panel [data-rift-upg]')].map(e => e.dataset.riftUpg),
      relic: [...document.querySelectorAll('#relics-panel [data-relic]')].map(e => e.dataset.relic),
      ember: window.S.riftEmber,
    }));
    JSON.stringify(got.rift) === JSON.stringify(['sentinel', 'lens', 'charm'])
      ? ok('裂隙强化初始只显示第一类 3 项', got.rift.join(',')) : bad('裂隙强化揭示范围不对', got.rift.join(','));
    JSON.stringify(got.relic) === JSON.stringify(['tome', 'prayer'])
      ? ok('遗物初始只显示第一类 2 件', got.relic.join(',')) : bad('遗物揭示范围不对', got.relic.join(','));
    got.ember === 5 ? ok('旧档余烬 1e5 折算封顶 5') : bad('旧档余烬迁移不对', String(got.ember));
  }

  console.log('\n[C 单个升级项各自消耗游戏天]');
  await switchAbyssSub(page, 'rift');
  {
    const btn = await page.$('#rift-tab-panel [data-rift-buy="sentinel"]');
    btn ? ok('首项可购买') : bad('找不到首项购买按钮');
    if (btn) await btn.click();
    await sleep(400);
    const got = await page.evaluate(() => ({
      bars: [...document.querySelectorAll('[data-abyss-bar]')].map(e => e.dataset.abyssBar),
      label: document.querySelector('#rift-tab-panel [data-rift-upg="sentinel"] button[data-rift-buy]')?.textContent,
      disabled: document.querySelector('#rift-tab-panel [data-rift-upg="sentinel"] button[data-rift-buy]')?.disabled,
      lv: window.S.riftUpgrades.sentinel || 0,
    }));
    got.bars.includes('rift:sentinel') ? ok('卡内出现游戏天进度条') : bad('无进度条', got.bars.join(','));
    String(got.label).startsWith('剩余') && got.disabled ? ok('按钮显示剩余工期且不可重复点') : bad('按钮状态不对', String(got.label));
    got.lv === 0 ? ok('工期未到点，等级不即时生效') : bad('等级提前生效', String(got.lv));
  }

  console.log('\n[D 到点结算揭示下一类]');
  {
    await page.evaluate(() => {
      window.S.gameMs += 600000; // 推进 1.0 游戏天
      window.__qa.stepAbyssWork(0);
      for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
      window.__qa.sim.render();
    });
    await sleep(500);
    const got = await page.evaluate(() => ({
      lv: window.S.riftUpgrades.sentinel || 0,
      bars: document.querySelectorAll('[data-abyss-bar]').length,
      ids: [...document.querySelectorAll('#rift-tab-panel [data-rift-upg]')].map(e => e.dataset.riftUpg),
    }));
    got.lv === 1 ? ok('到点后等级生效') : bad('等级未生效', String(got.lv));
    got.bars === 0 ? ok('结算后进度条清除') : bad('进度条残留', String(got.bars));
    got.ids.includes('auto_seal') ? ok('完成第一类后揭示第二类') : bad('第二类未揭示', got.ids.join(','));
  }

  console.log('\n[E 零脚本错误]');
  errors.length === 0 ? ok('页面零脚本错误') : bad('页面脚本错误', errors.join(' | '));
  await page.close();
} finally {
  await browser.close();
}
console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
