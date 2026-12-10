// v5.1.13 顶栏加成/减益状态游戏天化浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 顶栏 #h-buff 增益：剩余 5 游戏天 → 「全局+100%（4.9x 游戏天）」，无「分/秒」；
// ② 同一处减益：buffMult 0.5 → 「产出-50%（…游戏天）」；
// ③ 顺带验收哨站卡「最短 1 游戏天」（旧文案「下限 10 分钟」既残留分钟口径、也与实际下限不符）。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const GAME_MS = 5_000_000;
const base = extra => JSON.stringify({
  _version: 6, chapter: '8', storyline: 'line_order', startedAt: Date.now() - 86400000,
  gameMs: GAME_MS,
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
  // 冻结定时器：避免游戏时钟自然推进让剩余天数漂移
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    const D = window.__gameDirty;
    for (const k of Object.keys(D || {})) D[k] = true;
    window.__qa.sim.render();
  });
  await sleep(250);
  return { page, errors };
}

const buffText = page => page.evaluate(() => document.getElementById('h-buff')?.textContent || '');

try {
  console.log('\n[① 顶栏增益：剩余 5 游戏天]');
  {
    // buffUntil 写游戏时钟（gameNow 读 S.gameMs）→ 领先 3_000_000ms = 5 游戏天（1 天 = 600000ms）
    const { page, errors } = await openPage(base({ buffMult: 2, buffUntil: GAME_MS + 3_000_000 }));
    const txt = await buffText(page);
    /全局\+100%/.test(txt) ? ok('增益幅度保留 +100%') : bad('幅度异常', txt);
    /全局\+100%（(4\.9\d|5\.00) 游戏天）/.test(txt) ? ok('剩余时长按游戏天（4.9x~5.00 游戏天）', txt) : bad('顶栏增益未游戏天化', txt);
    !/分|秒/.test(txt) ? ok('无「分/秒」残留') : bad('仍有分秒口径', txt);
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');
    await page.close();
  }

  console.log('\n[② 顶栏减益：同一处状态条]');
  {
    const { page, errors } = await openPage(base({ buffMult: 0.5, buffUntil: GAME_MS + 3_000_000 }));
    const txt = await buffText(page);
    /产出-50%/.test(txt) ? ok('减益幅度保留 -50%') : bad('减益幅度异常', txt);
    /产出-50%（(4\.9\d|5\.00) 游戏天）/.test(txt) ? ok('减益剩余时长按游戏天', txt) : bad('顶栏减益未游戏天化', txt);
    !/分|秒/.test(txt) ? ok('无「分/秒」残留') : bad('仍有分秒口径', txt);
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');
    await page.close();
  }

  console.log('\n[③ 哨站卡：间隔按游戏天，无「分钟」]');
  {
    const { page, errors } = await openPage(base({ activeRift: null, riftExpedition: null }));
    await page.evaluate(() => document.getElementById('btn-rift-tab')?.click());
    await sleep(600);
    const row = await page.evaluate(() => {
      const el = document.querySelector('[data-rift-upg="sentinel"]');
      return { text: el?.innerText || '', found: !!el };
    });
    row.found ? ok('哨站行已渲染') : bad('找不到 sentinel 行');
    /裂隙出现间隔 [\d.]+ 游戏天/.test(row.text) ? ok('间隔按游戏天', row.text) : bad('间隔未游戏天化', row.text);
    !/分钟/.test(row.text) ? ok('无「分钟」残留') : bad('仍有分钟', row.text);
    errors.length ? bad('页面报错', errors[0]) : ok('无页面错误');
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(`\n[result] ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
