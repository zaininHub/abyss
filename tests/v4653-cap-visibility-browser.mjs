// v4.6.53 反馈：满仓/怠工可观测性——浏览器实测
// ① EP 贴满仓进入倒计时 → 四态行显示「将怠工 Xs」、浮窗出现倒计时说明（触发前不再静默）；
// ② 60s 后一步触发懒惰：徽章「懒惰」、cps 一步 ×0.25、浮窗出现「懒惰态 ×0.25」行；
// ③ 平潮（×1.00）时浮窗仍显示「深渊潮汐 ×1.00」（乘区行不再凭空消失）；
// ④ 解除（清 lazySince）后徽章回满薪圆点、倒计时说明消失。
import { launchBrowser, prepPage, gotoAndSettle, sleep } from './chapters/_boot.mjs';

const NOW = Date.now();
const mkSave = () => JSON.stringify({
  _version: 6, chapter: 4, ep: 3000, rp: 1e6, es: 0, dm: 0, pt: 0, faith: 0,
  buildings: {}, unlockedBuildings: { warmup_node: true, eff_tower: true },
  cultists: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: '线程 ' + (i + 1), mood: '正常', profession: 'acolyte', level: 1, boundTo: '' })),
  tech: {}, focusLevel: 10,
  resDiscovered: { ep: true, cps: true, run: true, tide: true, rank: true, rp: true, es: true, faith: true, pt: true, dm: true },
  prestige: 2, projectsDone: 9, prestigePoints: 3,
  lastSeen: NOW, startTime: NOW,
});

const browser = await launchBrowser();
const results = [];
const ok = (pass, name, detail = '') => { results.push({ pass: !!pass, name, detail }); console.log(`  ${pass ? '✓' : '✗'} ${name}${detail ? ' — ' + detail : ''}`); };
const bad = (pass, name, detail = '') => ok(pass, name, detail);

try {
  const { page, errs } = await prepPage(browser, { save: mkSave() });
  await gotoAndSettle(page);
  await sleep(300);

  // —— 驱动工具：虚拟钟推进 + 强制重渲 ——
  const advance = (steps) => page.evaluate((n) => {
    for (let i = 0; i < n; i++) { window.__vt += 10000; window.__tick(performance.now()); }
    const D = window.__gameDirty; if (D) for (const k of Object.keys(D)) D[k] = true;
    window.__qa.sim.render();
  }, steps);
  const showPop = () => page.evaluate(() => {
    const st = document.getElementById('h-output-stat');
    st.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    const D = window.__gameDirty; if (D) for (const k of Object.keys(D)) D[k] = true;
    window.__qa.sim.render();
    const pop = document.getElementById('flow-tip-pop');
    return { text: pop ? pop.innerText : '', shown: pop ? pop.classList.contains('show') : false };
  });
  const snap = () => page.evaluate(() => {
    const b = document.getElementById('staff-status');
    return {
      badge: b ? b.textContent : null,
      aria: b ? (b.getAttribute('aria-label') || '') : '',
      isDot: b ? b.classList.contains('is-dot') : null,
      cps: window.__qa.computeCps(),
      isLazy: !!window.S.lazySince && window.S.lazySince > 1e12 && Date.now() - window.S.lazySince >= 60000,
      pend: (() => { if (!(window.S.lazySince > 1e12)) return null; const left = 60 - (Date.now() - window.S.lazySince) / 1000; return left > 0 ? Math.ceil(left) : 0; })(),
      lazySince: !!window.S.lazySince,
      ep: window.S.ep,
    };
  });

  // —— 推进到贴满仓（lazySince 置位）——
  let base = null;
  for (let i = 0; i < 80; i++) {
    await advance(2);
    const s = await snap();
    if (s.lazySince) {
      if (!base) base = await page.evaluate(() => window.__qa.cpsBreakdown ? null : null); // 占位：基线在触发前取
      break;
    }
  }
  const s0 = await snap();
  const baseCps = s0.cps;
  console.log(`[贴满仓] ep=${s0.ep.toFixed(0)} cps=${baseCps.toFixed(2)} badge=${s0.badge} aria=${s0.aria}`);
  ok(/将怠工/.test(s0.badge || ''), 'A1 倒计时中四态行显示「将怠工」', `badge=${s0.badge}`);
  ok(/怠工倒计时 \d+s/.test(s0.aria), 'A1b 角标 aria 含倒计时秒数', s0.aria);

  const pop0 = await showPop();
  ok(/后线程怠工/.test(pop0.text), 'A2 浮窗出现怠工倒计时说明', pop0.text.split('\n').find((l) => /怠工/.test(l)) || '');

  // —— 推进 70s 虚拟钟 → 一步触发懒惰 ——
  await advance(7);
  const s1 = await snap();
  console.log(`[懒惰] cps=${s1.cps.toFixed(2)} (基线 ${baseCps.toFixed(2)}) badge=${s1.badge} isLazy=${s1.isLazy}`);
  ok(s1.badge === '懒惰' && s1.isLazy, 'A3 60s 后一步触发懒惰（徽章=懒惰）', `badge=${s1.badge}`);
  const ratio = baseCps > 0 ? s1.cps / baseCps : 0;
  ok(Math.abs(ratio - 0.25) < 0.02, 'A3b 产率一步降到 ×0.25（无渐变）', `ratio=${ratio.toFixed(3)}`);
  const pop1 = await showPop();
  ok(/懒惰态 ×0\.25/.test(pop1.text), 'A3c 浮窗出现「懒惰态 ×0.25」行', (pop1.text.split('\n').find((l) => /懒惰态/.test(l)) || ''));

  // —— 平潮 ×1.00：潮汐行不消失 ——
  await page.evaluate(() => { window.S.tidePhase = 1; const D = window.__gameDirty; if (D) for (const k of Object.keys(D)) D[k] = true; window.__qa.sim.render(); });
  const pop2 = await showPop();
  ok(/深渊潮汐 ×1\.00/.test(pop2.text), 'A4 平潮 ×1.00 时潮汐行仍显示', (pop2.text.split('\n').find((l) => /潮汐/.test(l)) || ''));

  // —— 解除：清 lazySince → 回满薪圆点，倒计时说明消失 ——
  await page.evaluate(() => { window.S.lazySince = null; window.S.lazyLowSince = null; const D = window.__gameDirty; if (D) for (const k of Object.keys(D)) D[k] = true; window.__qa.sim.render(); });
  const s2 = await snap();
  const pop3 = await showPop();
  ok(s2.badge === '满薪' && s2.isDot === true, 'A5 解除后徽章回满薪圆点', `badge=${s2.badge} isDot=${s2.isDot}`);
  ok(!/后线程怠工/.test(pop3.text), 'A5b 浮窗倒计时说明消失');

  if (errs.length) bad('页面错误', errs.slice(0, 3).join(' | '));
} catch (e) {
  bad('测试执行异常', String(e && e.stack || e).slice(0, 500));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n===== v4.6.53 满仓/怠工可观测性：${results.length - failed.length}/${results.length} 通过 =====`);
process.exit(failed.length ? 1 : 0);
