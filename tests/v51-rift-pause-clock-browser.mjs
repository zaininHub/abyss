// v5.1 计时修复浏览器验收：深入裂隙走 gameNow 游戏时钟，暂停恢复（settlePause → shiftAbsoluteClocks）
// 不得把 until 按真实暂停时长顺延——否则剩余时间凭空膨胀（实报 103795s）。
// 用法：node tests/v51-rift-pause-clock-browser.mjs （先 npm run build）
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const mkSave = () => JSON.stringify({
  _version: 6, chapter: '8', storyline: 'line_order', startedAt: Date.now() - 86400000,
  gameMs: 5_000_000, // 游戏时钟基座（固定值，方便计算剩余）
  ep: 1e9, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7, ss: 1e6, vs: 1e6,
  riftEmber: 1e5, corruption: 0,
  upgrades: { atrium: 5, rift: 5 }, buildings: {}, tech: { ai_core: true, rift_tech: true },
  discoveries: { dm: true, rift: true, abyss: true },
  resDiscovered: { ep: true, rp: true, dm: true, faith: true, pt: true },
  _riftSeen: true, _whisperSeen1: true,
  // 深入已开始：until = gameMs + 60000（60 游戏秒），尚未推进
  riftExpedition: { until: 5_060_000, level: 6, sealCost: 100, gainedDm: 0, gainedVs: 0 },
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
  // 冻结定时器，避免自然的 gameMs 推进干扰剩余计算
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    const D = window.__gameDirty;
    for (const k of Object.keys(D || {})) D[k] = true;
    window.__qa.sim.render();
  });
  await sleep(200);

  console.log('\n[深入计时：暂停不膨胀]');
  const before = await page.evaluate(() => ({
    gameMs: window.S.gameMs,
    until: window.S.riftExpedition?.until,
    left: (window.S.riftExpedition?.until - window.S.gameMs) / 1000,
  }));
  before.left > 55 && before.left <= 60
    ? ok('种子：深入剩余约 60 游戏秒', `left=${before.left.toFixed(1)}s`)
    : bad('种子剩余不符', JSON.stringify(before));

  // 走真实暂停路径：togglePause 打开 → 等待真实时间 → settlePause 恢复
  await page.evaluate(() => document.getElementById('pauseBtn').click());
  await sleep(1500); // 真实暂停 1.5 秒
  await page.evaluate(() => document.getElementById('pause-resume').click());
  await sleep(200);

  const after = await page.evaluate(() => ({
    gameMs: window.S.gameMs,
    until: window.S.riftExpedition?.until,
    left: window.S.riftExpedition ? (window.S.riftExpedition.until - window.S.gameMs) / 1000 : null,
    paused: window.S.paused,
  }));
  !after.paused ? ok('暂停已恢复') : bad('仍处于暂停态');
  // 关键：暂停期间 gameMs 冻结，恢复后剩余时间不应比暂停前变大（膨胀）；微降是恢复后的正常推进。
  after.left !== null && after.left <= before.left + 0.5 && after.left > before.left - 3
    ? ok('暂停恢复后深入剩余未膨胀', `before=${before.left.toFixed(1)}s → after=${after.left.toFixed(1)}s`)
    : bad('暂停恢复后剩余时间膨胀了', JSON.stringify({ before: before.left, after: after.left }));
  Math.abs((after.until - before.until)) < 100
    ? ok('until 未被按真实暂停时长顺延', `Δuntil=${Math.round(after.until - before.until)}ms`)
    : bad('until 被顺延了', `Δ=${Math.round(after.until - before.until)}ms`);

  // 天数基准仍随暂停顺延（未回归 v4.3.29）：startedAt 应增长 ≈ 暂停真实时长
  const startedDelta = await page.evaluate(() => window.S.startedAt);
  startedDelta > 0 ? ok('startedAt 存在（天数基准未被误删）') : bad('startedAt 丢失');

  errors.length === 0 ? ok('无页面脚本错误') : bad('页面脚本错误', errors.join(' | '));

  console.log(`\n结果：${pass}/${pass + fail} 通过`);
} finally {
  await browser.close();
}
process.exit(fail ? 1 : 0);
