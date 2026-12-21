// v5.2.3 浏览器验收：探采平台类灵感工坊化（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 设施区探采平台升级卡：×N + 纯数值行（-X EP/天 +Y DM/天，K/M 两位小数）+ 价格；
// ② 研究点页探采开关：标签固定「探采」，状态只由滑块颜色/aria 表达；
// ③ 点击卡片沿用既有载具购买链路；④ 深渊页旧载具卡与状态页头整体撤下；⑤ 零脚本错误。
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
  corruption: 0, riftsSealed: 3,
  upgrades: { scooter: 3, convoy: 1, rp_vault: 1, storage: 20 },
  tech: { rift_tech: true },
  resDiscovered: { ep: true, rp: true, dm: true, pt: true, faith: true, es: true },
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
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), baseSave());
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);
  await page.evaluate(() => {
    for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
    window.__qa.sim.switchTab('shop');
    window.__qa.sim.render();
  });
  await sleep(500);

  console.log('\n[A 设施区探采平台升级卡]');
  {
    const card = await page.evaluate(() => {
      const el = document.querySelector('#building-list .probe-platform-upg');
      if (!el) return null;
      return {
        name: el.querySelector('.name')?.textContent || '',
        desc: el.querySelector('.desc')?.textContent.trim() || '',
        cost: el.querySelector('.cost')?.textContent.trim() || '',
      };
    });
    card && /探采平台/.test(card.name) && /×4/.test(card.name)
      ? ok('设施区出现探采平台 ×4（现有载具总数）', card.name) : bad('探采平台卡缺失或计数错误', JSON.stringify(card));
    card && /^-\d[\d.]*[KMBT]? EP\/天\s+\+\d[\d.]*[KMBT]? DM\/天$/.test(card.desc)
      ? ok('卡面只有 -X EP/天 +Y DM/天（K/M 两位小数）', card.desc) : bad('卡面速率行格式不符', card?.desc);
    card && !/EP\/s|DM\/s|暂停|已满|关闭|探采中/.test(card.desc + card.cost)
      ? ok('卡面零状态文案与每秒口径') : bad('卡面仍有状态/每秒文案', card.desc + card.cost);
    card && /^[\d.]+[KMBT]? EP$/.test(card.cost)
      ? ok('价格为下一辆载具真实价（EP）', card.cost) : bad('价格行格式不符', card?.cost);
  }

  console.log('\n[B 点击沿用既有载具链路]');
  {
    const before = await page.evaluate(() => {
      const u = window.S.upgrades;
      return (u.scooter || 0) + (u.convoy || 0) + (u.orbital || 0) + (u.submersible || 0);
    });
    await page.click('#building-list .probe-platform-upg');
    await sleep(350);
    const after = await page.evaluate(() => {
      const el = document.querySelector('#building-list .probe-platform-upg');
      const u = window.S.upgrades;
      return {
        total: (u.scooter || 0) + (u.convoy || 0) + (u.orbital || 0) + (u.submersible || 0),
        name: el?.querySelector('.name')?.textContent || '',
      };
    });
    after.total === before + 1 && /×5/.test(after.name)
      ? ok('点击后购入一辆并原地更新 ×N', `${before} → ${after.total}`) : bad('购买链路或计数未更新', JSON.stringify(after));
  }

  console.log('\n[C 深渊页探采开关（v5.2.5：从研究点页移回深渊）]');
  await page.evaluate(() => window.__qa.sim.switchTab('rift-tab'));
  await sleep(350);
  {
    const rpLeft = await page.evaluate(() => {
      window.__qa.sim.switchTab('rp'); window.__qa.sim.render();
      const n = document.querySelectorAll('#tab-rp #probe-switch-host [data-probe-switch]').length;
      window.__qa.sim.switchTab('rift-tab'); window.__qa.sim.render();
      return n;
    });
    rpLeft === 0 ? ok('研究点页已无探采开关') : bad('研究点页仍有探采开关', String(rpLeft));
    await sleep(200);
    const sw = await page.evaluate(() => {
      const el = document.querySelector('#probe-switch-host [data-probe-switch]');
      if (!el) return null;
      return { text: el.textContent, role: el.getAttribute('role'), checked: el.getAttribute('aria-checked') };
    });
    sw && sw.text.trim() === '探采' && sw.role === 'switch' && sw.checked === 'true'
      ? ok('开关标签固定「探采」（无状态文字）', JSON.stringify(sw)) : bad('开关形态不符', JSON.stringify(sw));
    await page.click('#probe-switch-host [data-probe-switch]');
    await sleep(200);
    const off = await page.evaluate(() => ({
      flag: window.S._probeEnabled,
      text: document.querySelector('#probe-switch-host [data-probe-switch]')?.textContent,
      checked: document.querySelector('#probe-switch-host [data-probe-switch]')?.getAttribute('aria-checked'),
    }));
    off.flag === false && off.text.trim() === '探采' && off.checked === 'false'
      ? ok('点击后关闭：仅 aria/颜色变化，文案不变', JSON.stringify(off)) : bad('开关状态同步异常', JSON.stringify(off));
    await page.click('#probe-switch-host [data-probe-switch]');
    await sleep(200);
    const on = await page.evaluate(() => window.S._probeEnabled);
    on === true ? ok('再次点击恢复开启') : bad('开关未恢复', String(on));
  }

  console.log('\n[D 旧载具面板撤下 / 新探采分区就位]');
  await page.evaluate(() => { window.__qa.sim.switchTab('rift-tab'); window.__qa.sim.render(); });
  await sleep(350);
  {
    const old = await page.evaluate(() => {
      const vis = id => {
        const el = document.getElementById(id);
        return !!el && getComputedStyle(el).display !== 'none';
      };
      return {
        title: vis('vehicle-title'), collect: vis('vehicle-collect'), shop: vis('vehicle-shop'),
        lines: document.querySelectorAll('#vehicle-shop .veh-line').length,
      };
    });
    !old.title && !old.collect && !old.shop && old.lines === 0
      ? ok('旧探采标题/页头/载具卡均不可见') : bad('旧面板仍可见', JSON.stringify(old));
    const sec = await page.evaluate(() => {
      const t = document.getElementById('probe-title');
      const row = document.querySelector('#probe-switch-host .atrium-row');
      return {
        titleShown: !!t && getComputedStyle(t).display !== 'none',
        title: t ? t.textContent.trim() : '',
        rate: row ? row.querySelector('span:nth-child(2)')?.textContent.trim() || '' : '',
      };
    });
    sec.titleShown && /^探采平台$/.test(sec.title) && /^-\S+ EP\/天\s+\+\S+ DM\/天$/.test(sec.rate)
      ? ok('深渊页出现「探采平台」分区（标题 + 每游戏天速率）', JSON.stringify(sec))
      : bad('深渊页探采分区缺失或速率行格式不符', JSON.stringify(sec));
  }

  console.log('\n[E 零脚本错误]');
  errors.length === 0 ? ok('页面零脚本错误') : bad('页面出现脚本错误', errors.join(' | '));
} finally {
  await browser.close();
}
console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exitCode = fail ? 1 : 0;
