// v5.1.9 裂隙时长游戏天化浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 左列挂卡深入状态：剩余 53s → 「剩余 0.09 游戏天」，暂停时仍是冻结文案；
// ② 裂隙卡：剩余时间 / 拥抱时长 / 深入时长 / 按钮悬浮文案全部按游戏天，卡内不再出现裸秒。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const base = extra => JSON.stringify({
  _version: 6, chapter: '8', storyline: 'line_order', startedAt: Date.now() - 86400000,
  gameMs: 5_000_000,
  ep: 1e9, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 1.1,
  upgrades: { atrium: 5, rift: 5 }, buildings: {}, tech: { ai_core: true, rift_tech: true },
  discoveries: { dm: true, rift: true, abyss: true },
  resDiscovered: { ep: true, rp: true, dm: true, faith: true, pt: true },
  _riftSeen: true, _whisperSeen1: true,
  ...extra,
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
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  await page.evaluateOnNewDocument(s => {
    localStorage.setItem('abyss_idle_v2', s);
    localStorage.removeItem('abyss_skin');
  }, save);
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1400);
  // 冻结定时器，避免 gameMs 自然推进让倒计时漂移
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    const D = window.__gameDirty;
    for (const k of Object.keys(D || {})) D[k] = true;
    window.__qa.sim.render();
  });
  await sleep(250);
  return { page, errors };
}

try {
  console.log('\n[① 深入状态行：剩余时长按游戏天]');
  {
    const { page, errors } = await openPage(base({
      riftExpedition: { until: 5_053_000, level: 6, sealCost: 100, gainedDm: 6.5, gainedVs: 0 },
    }));
    const st = await page.evaluate(() => document.getElementById('rift-exp-status')?.textContent || '');
    // 载入期间游戏时钟已推进几秒：0.05~0.10 天都算同一口径（单位正确即可，不再锁单值）
    /剩余 0\.(0[5-9]|10) 游戏天/.test(st) ? ok('60 秒窗口 → 剩余 0.05~0.10 游戏天', st.slice(0, 70)) : bad('剩余时长未游戏天化', st);
    /已获 DM \d+\.\d/.test(st) ? ok('已获 DM 保留', st.slice(0, 70)) : bad('已获 DM 丢失', st);
    !/剩余\s*[\d.]+\s*s\b/.test(st) ? ok('行内无裸秒') : bad('仍有裸秒', st);

    // 暂停：冻结文案不变（且不含倒计时）
    await page.evaluate(() => document.getElementById('pauseBtn')?.click());
    await sleep(1200);
    const paused = await page.evaluate(() => document.getElementById('rift-exp-status')?.textContent || '');
    /已暂停（探索计时冻结）/.test(paused) ? ok('暂停时冻结文案') : bad('暂停文案异常', paused);
    !/剩余/.test(paused) ? ok('暂停时不显示倒计时') : bad('暂停时仍显示剩余', paused);
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');
    await page.close();
  }

  console.log('\n[② 裂隙卡：剩余 / 拥抱 / 深入 三处时长全游戏天]');
  {
    const { page, errors } = await openPage(base({
      activeRift: { power: 3, level: 6, expiresAt: 5_090_000, sealCost: 8000, firstRift: false },
      riftExpedition: null,
    }));
    const card = await page.evaluate(() => {
      const c = document.getElementById('rift-panel');
      const btn = document.getElementById('delve-rift');
      return { text: c?.innerText || '', title: btn?.getAttribute('title') || '', shown: document.getElementById('rift-card')?.style.display };
    });
    /剩余 0\.15 游戏天/.test(card.text) ? ok('裂隙剩余 90 秒 → 0.15 游戏天') : bad('裂隙剩余未游戏天化', card.text.slice(0, 80));
    /0\.10 游戏天 ×5 爆发/.test(card.text) ? ok('拥抱时长按游戏天') : bad('拥抱时长未游戏天化', card.text.slice(0, 120));
    /（0\.10 游戏天）/.test(card.text) ? ok('深入时长按游戏天') : bad('深入时长未游戏天化', card.text.slice(0, 160));
    !/\d+\s*秒/.test(card.text) ? ok('卡内无「秒」') : bad('卡内仍有秒', card.text.match(/\d+\s*秒[^\n]*/)?.[0]);
    /深入裂隙：0\.10 游戏天探索/.test(card.title) ? ok('深入按钮悬浮文案按游戏天') : bad('悬浮文案未游戏天化', card.title.slice(0, 60));
    card.shown === '' ? ok('裂隙卡可见') : bad('裂隙卡未显示', String(card.shown));
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');
    await page.close();
  }

  console.log('\n[③ 图鉴：裂隙章节时长同步游戏天]');
  {
    const { page } = await openPage(base({ activeRift: null, riftExpedition: null }));
    await page.evaluate(() => document.getElementById('btn-wiki')?.click());
    await sleep(500);
    await page.evaluate(() => document.querySelector('[data-wiki="rift"]')?.click()); // 定位「裂隙与余烬」章
    await sleep(400);
    const wiki = await page.evaluate(() => document.getElementById('wiki-body')?.innerText || '');
    /0\.1 游戏天探索/.test(wiki) ? ok('深入探索写 0.1 游戏天') : bad('深入探索仍非游戏天', wiki.slice(0, 120));
    /6 游戏天一次/.test(wiki) ? ok('裂隙间隔写 6 游戏天') : bad('间隔非游戏天', wiki.slice(0, 120));
    !/60s 探索/.test(wiki) ? ok('旧「60s 探索」已下线') : bad('仍存在 60s 探索');
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(`\n[result] ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
