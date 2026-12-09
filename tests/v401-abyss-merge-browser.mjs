// v4.0.1 反馈①+② 浏览器验收：① 深入倒计时改 dt 游戏时钟（暂停冻结 / 后台不偷跑）；
//   ② 裂隙 + 遗物 UI 合并为「深渊」单页签（两个入口 id 都能打开同一 pane、四分区齐全）。
// 用法：node tests/v401-abyss-merge-browser.mjs （先 npm run build；Chrome 走 tests/_chrome.mjs 单源）
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#app', { timeout: 30000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'networkidle0' });
  await sleep(1200);

  // ============ ① UI 合并：唯一入口「深渊」 ============
  console.log('\n[① 深渊单页签]');
  const d0 = await page.evaluate(() => {
    const btn = document.getElementById('btn-rift-tab');
    const alias = document.getElementById('btn-relics');
    return {
      text: btn ? btn.textContent.trim() : null,
      aliasHidden: alias ? getComputedStyle(alias).display === 'none' : null,
      aliasPaneEmpty: (document.getElementById('tab-relics')?.children.length || 0) === 0,
      mergedChildren: ['rift-tab-panel', 'vehicle-shop', 'dm-shop', 'relics-panel']
        .filter(id => !!document.getElementById(id)),
      mergedParentSame: ['rift-tab-panel', 'vehicle-shop', 'dm-shop', 'relics-panel']
        .every(id => document.getElementById(id)?.closest('#tab-rift-tab')),
    };
  });
  // 新档未解锁时按钮为「???」锁定态；文案断言放到下方 seed 解锁后进行。
  d0.text === '深渊' || d0.text === '???'
    ? ok('按钮入口存在（未解锁显示锁定态）', d0.text)
    : bad('按钮文案异常', d0.text);
  d0.aliasHidden ? ok('遗物按钮别名隐藏') : bad('遗物按钮仍可见');
  d0.aliasPaneEmpty ? ok('旧 tab-relics 为空别名 pane') : bad('旧 tab-relics 仍有内容');
  d0.mergedChildren.length === 4 && d0.mergedParentSame
    ? ok('四分区全部迁入同一 #tab-rift-tab')
    : bad('合并 pane 分区不全', JSON.stringify(d0));

  // 两个入口 id 都能打开同一 pane（用程序化 click，别名隐藏不影响）
  await page.evaluate(() => {
    window.S._riftSeen = true;
    window.S.chapter = '3';
    window.S.resDiscovered = Object.assign({}, window.S.resDiscovered, { dm: true });
    window.__qa.sim.render();
  });
  await sleep(1300);
  const unlockedText = await page.evaluate(() => document.getElementById('btn-rift-tab')?.textContent.trim());
  unlockedText === '深渊' ? ok('解锁后按钮文案「深渊」', unlockedText) : bad('解锁后文案不符', unlockedText);
  for (const entry of ['btn-rift-tab', 'btn-relics']) {
    await page.evaluate(id => document.getElementById(id)?.click(), entry);
    await sleep(400);
    const st = await page.evaluate(() => ({
      mergedOn: document.getElementById('tab-rift-tab')?.classList.contains('on'),
      aliasOn: document.getElementById('tab-relics')?.classList.contains('on'),
      riftVisible: getComputedStyle(document.getElementById('rift-tab-panel')).display !== 'none',
      relicsVisible: getComputedStyle(document.getElementById('relics-panel')).display !== 'none',
    }));
    st.mergedOn && !st.aliasOn && st.riftVisible && st.relicsVisible
      ? ok(`${entry} 打开合并 pane 且两分区可见`)
      : bad(`${entry} 打开状态异常`, JSON.stringify(st));
  }

  // ============ ② 深入倒计时游戏时钟：暂停冻结 ============
  console.log('\n[② 深入计时口径]');
  const clock = await page.evaluate(() => {
    const S = window.S;
    S.ep = 1e9;
    S.riftExpedition = { remainSec: 60, level: 1, sealCost: 100, gainedDm: 0, gainedVs: 0 };
    return { remainSec: S.riftExpedition.remainSec, hasUntil: 'until' in S.riftExpedition };
  });
  clock.remainSec === 60 && !clock.hasUntil ? ok('深入状态写 remainSec 游戏时钟') : bad('深入状态口径异常', JSON.stringify(clock));

  // 跑 3 秒游戏时间（__advance 按 10s 步长推进 dt，实际 ≥3s），remainSec 应减少但不到期
  await page.evaluate(() => window.__advance(3));
  await sleep(200);
  const afterAdvance = await page.evaluate(() => window.S.riftExpedition?.remainSec ?? null);
  // __advance(3) 向上取整为 1 个 10s 步，故剩余约 50s；允许 40~59 的区间（含页面上真实帧推进）。
  afterAdvance !== null && afterAdvance < 60 && afterAdvance > 40
    ? ok('游戏时间推进 → remainSec 递减', `remainSec=${afterAdvance?.toFixed(1)}`)
    : bad('remainSec 未按 dt 递减', String(afterAdvance));

  // 暂停 1 秒真实时间后 remainSec 不变（游戏时钟冻结；旧 Date.now() 口径会偷跑）
  await page.evaluate(() => document.getElementById('pauseBtn').click());
  const pausedBefore = await page.evaluate(() => window.S.riftExpedition?.remainSec ?? null);
  await sleep(1100);
  const pausedAfter = await page.evaluate(() => window.S.riftExpedition?.remainSec ?? null);
  pausedBefore !== null && pausedAfter === pausedBefore
    ? ok('暂停期间真实时间流逝 → remainSec 冻结（不再偷跑）', `${pausedBefore?.toFixed(2)} → ${pausedAfter?.toFixed(2)}`)
    : bad('暂停期间倒计时仍在流逝', `${pausedBefore} → ${pausedAfter}`);

  // 恢复后继续推进
  await page.evaluate(() => document.getElementById('pauseBtn').click());
  await sleep(200);
  await page.evaluate(() => window.__advance(2));
  await sleep(200);
  const afterResume = await page.evaluate(() => window.S.riftExpedition?.remainSec ?? null);
  afterResume !== null && afterResume < pausedAfter
    ? ok('恢复后游戏时钟继续推进', `remainSec=${afterResume?.toFixed(1)}`)
    : bad('恢复后倒计时未继续', String(afterResume));

  // 到点自动结算
  await page.evaluate(() => {
    window.S.riftExpedition = { remainSec: 0, level: 1, sealCost: 100, gainedDm: 5, gainedVs: 0 };
    window.__advance(1);
  });
  await sleep(200);
  const settled = await page.evaluate(() => ({
    cleared: !window.S.riftExpedition,
    logged: document.getElementById('log-content').textContent.includes('深入完成'),
  }));
  settled.cleared && settled.logged ? ok('remainSec=0 自动终局结算') : bad('到期未结算', JSON.stringify(settled));

  errors.length === 0 ? ok('全流程零 pageerror') : bad('出现脚本错误', errors.slice(0, 3).join(' | '));
  console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
  if (fail) process.exitCode = 1;
} finally {
  await browser.close();
}
