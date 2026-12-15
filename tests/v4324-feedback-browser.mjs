// v4.3.24 反馈①：裂隙等级升级需求悬浮窗——浏览器验收。
// v4.3.25 反馈② / v4.3.26 反馈①：悬浮拆分——等级名块只讲「下一级效果」，升级按钮只讲「升级需求」，可购性只由灰显按钮表达。
// ①行内常驻需求移除（无价格胶囊/无深入消耗副标题/无固定「悬浮查看升级需求」副标题/无原生 title）
// ②等级块 hover → 气泡只含下一级效果；按钮 hover → 气泡只含升级需求
// ③资源变化后按钮 disabled 状态实时刷新
// ④升级按钮购买链路不受影响
import { launchBrowser, gotoAndSettle } from './chapters/_boot.mjs';
import { readFileSync } from 'node:fs';

const browser = await launchBrowser();
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 120)));

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ok - ' + msg); } else { fail++; console.log('  NOT OK - ' + msg); } };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

await page.evaluateOnNewDocument(() => {
  localStorage.setItem('abyss_idle_v2', JSON.stringify({
    version: 6, chapter: '1', ep: 5e6, rp: 0, es: 0, dm: 500, pt: 0, vs: 0,
    // storage:8 → EP 上限 ≈250K，容得下 Lv0 升级需求 200K EP（tickCorruption 每帧把 EP 截回 cap——
    // 种子超额 EP 会被钳掉，必须先抬 cap 再种 EP）
    upgrades: { storage: 8 }, buildings: {}, tech: {}, cultists: [], faith: 0,
    religion: null, prestige: 0, prestigePoints: 0,
    resDiscovered: { ep: true, cps: true, run: true, dm: true },
    _riftSeen: true, riftsSealed: 1,
    lastSeen: Date.now(), startTime: Date.now(),
  }));
});
const V = (() => { const m = readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/工作台 v([\d.]+)/); return m ? m[1] : '?'; })();
console.log(`\n=== v${V} 浏览器验收：裂隙等级升级需求悬浮窗 ===`);

await gotoAndSettle(page);
await page.evaluate(() => document.getElementById('btn-rift-tab')?.click());
// v5.2.11：深渊页改为子页签，裂隙面板默认在「裂隙」子页（非 overview），需先切过去才能 hover。
await page.evaluate(() => [...document.querySelectorAll('#abyss-subtabs button')].find(b => b.dataset.abyssSubtab === 'rift')?.click());
await sleep(800);

// ===== [1] 行内常驻需求/固定副标题移除 + 双锚点 =====
console.log('[1] 行内常驻需求与固定副标题移除');
{
  const r = await page.evaluate(() => {
    const panel = document.getElementById('rift-tab-panel');
    const row = panel?.querySelector('[data-rift-level]');
    if (!row) return { err: 'no row' };
    const rowNoTip = row.cloneNode(true);
    rowNoTip.querySelectorAll('[data-rift-level-tip],[data-rift-buy-tip]').forEach(el => {
      el.removeAttribute('data-rift-level-tip');
      el.removeAttribute('data-rift-buy-tip');
    });
    const btn = row.querySelector('[data-rift-level-buy]');
    return {
      text: row.textContent,
      outerTip: row.hasAttribute('data-rift-level-tip'),
      outerBuyTip: row.hasAttribute('data-rift-buy-tip'),
      lvTip: !!row.querySelector('[data-rift-level-tip]'),
      buyTip: !!btn && btn.hasAttribute('data-rift-buy-tip'),
      titleAttr: row.getAttribute('title'),
      inlinePrice: /EP \+ [\d,.]+K? DM/.test(rowNoTip.textContent || ''),
      inlineDrain: /深入消耗/.test(rowNoTip.textContent || ''),
      subtitle: /悬浮查看升级需求/.test(rowNoTip.textContent || ''),
      hasBtn: !!btn,
      lvText: /Lv\.\d+/.test(row.textContent || ''),
    };
  });
  if (r.err) ok(false, r.err);
  else {
    ok(r.lvText, `行显示「裂隙等级 Lv.X」（实际「${r.text.slice(0, 24)}」）`);
    ok(r.hasBtn, '行内保留升级按钮（data-rift-level-buy）');
    ok(!r.inlinePrice, '行内无常驻价格胶囊（X EP + Y DM）');
    ok(!r.inlineDrain, '行内无常驻「深入消耗」副标题');
    ok(!r.subtitle, '「裂隙等级 +1 · 悬浮查看升级需求」固定副标题已删除');
    ok(!r.outerTip && !r.outerBuyTip, '外层行不再挂整行悬浮数据源');
    ok(r.lvTip, '等级名块挂 data-rift-level-tip 效果源');
    ok(r.buyTip, '升级按钮挂 data-rift-buy-tip 需求源');
    ok(r.titleAttr === null, '原生 title 已移除（~1s 延迟纪律）');
  }
}

// ===== [2] 双气泡：等级块只讲效果，按钮只讲需求 =====
console.log('[2] 双气泡文案拆分');
{
  // 先种足额资源（cap 内 90%）并等待 affordability 帧点亮按钮，再 hover
  await page.evaluate(async () => {
    window.S.ep = Math.floor(window.__qa.epStorageCap() * 0.9);
    window.S.dm = 500;
    await new Promise(r2 => setTimeout(r2, 600));
  });
  const hover = async (sel) => page.evaluate(async (s) => {
    const el = document.querySelector(s);
    if (!el) return { err: 'no ' + s };
    el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 60));
    const pop = document.getElementById('rift-level-tip-pop');
    const out = { shown: !!(pop && pop.classList.contains('show')), text: pop ? pop.textContent : '', fixed: pop ? getComputedStyle(pop).position : '' };
    el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    await new Promise(r2 => setTimeout(r2, 60));
    out.hiddenAfter = pop ? !pop.classList.contains('show') : false;
    return out;
  }, sel);

  const lv = await hover('[data-rift-level-tip]');
  if (lv.err) ok(false, lv.err);
  else {
    ok(lv.shown, '等级块 mouseover 即时显示气泡');
    ok(lv.fixed === 'fixed', `气泡 fixed 定位（实际 ${lv.fixed}）`);
    ok(/下一级效果：/.test(lv.text), '等级气泡含「下一级效果：」');
    ok(/深入消耗/.test(lv.text) && /封印奖励/.test(lv.text), '等级气泡含深入消耗/产出/封印奖励');
    ok(!/升级需求：/.test(lv.text), '等级气泡不再混入升级需求');
    ok(lv.hiddenAfter, 'mouseout 后气泡隐藏');
  }

  const buy = await hover('[data-rift-buy-tip]');
  if (buy.err) ok(false, buy.err);
  else {
    ok(buy.shown, '升级按钮 mouseover 即时显示气泡');
    ok(/升级需求：[\d,.KMB]+ EP \+ [\d,.KMB]+ DM/.test(buy.text), `按钮气泡含升级需求（「${(buy.text || '').split('\n')[0].slice(0, 50)}」）`);
    ok(!/可支付|余额不足/.test(buy.text), '按钮气泡不含可支付/余额不足状态字样');
    ok(!/下一级效果：/.test(buy.text), '按钮气泡不含下一级效果');
  }
}

// ===== [3] 资源变化后按钮灰显态实时刷新 =====
console.log('[3] 按钮灰显状态随资源实时刷新');
{
  const r = await page.evaluate(async () => {
    const btn = document.querySelector('[data-rift-level-buy]');
    const before = !!btn && !btn.disabled;
    window.S.ep = 0; window.S.dm = 0;
    await new Promise(r2 => setTimeout(r2, 800));
    const btn2 = document.querySelector('[data-rift-level-buy]');
    return { disabled: !!btn2?.disabled, before };
  });
  ok(r.before && r.disabled, '清空资源后升级按钮由可点变为灰显 disabled');
}

// ===== [4] 购买链路不受影响 =====
console.log('[4] 购买链路不受影响');
{
  const r = await page.evaluate(async () => {
    // cap 内种 EP（storage:8 → cap≈250K > 需求 200K），等 affordability 帧点亮按钮
    window.S.ep = Math.floor(window.__qa.epStorageCap() * 0.9);
    window.S.dm = 500;
    await new Promise(r2 => setTimeout(r2, 600));
    const lvBefore = window.S.riftLevelTech;
    const btn = document.querySelector('[data-rift-level-buy]');
    if (!btn) return { err: 'no btn' };
    if (btn.disabled) return { err: 'btn disabled after seeding', ep: window.S.ep, cap: window.__qa.epStorageCap() };
    btn.click();
    await new Promise(r2 => setTimeout(r2, 600));
    return { lvBefore, lvAfter: window.S.riftLevelTech };
  });
  if (r.err) ok(false, r.err + `（ep=${r.ep || '?'} cap=${r.cap || '?'}）`);
  else ok(r.lvAfter === r.lvBefore + 1, `升级按钮购买生效（Lv.${r.lvBefore} → Lv.${r.lvAfter}）`);
}

console.log(`\n页面错误: ${pageErrors.length}${pageErrors.length ? ' → ' + pageErrors.join(' | ') : ''}`);
ok(pageErrors.length === 0, '零页面错误');

await browser.close();
console.log(`\n浏览器专项：${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);