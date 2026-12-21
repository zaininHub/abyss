// v5.2.4 浏览器验收：设施「已建成 ×N」收起框在所有卡片之后（非顶层），且点击可展开/收起。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';
const URL = 'file://' + process.cwd() + '/dist/index.html';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || chromePath(), headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'] });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1100 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 160)));
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), JSON.stringify({
    _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
    gameMs: 1 + 600000, ep: 1e12, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7,
    corruption: 0, riftsSealed: 3,
    upgrades: { scooter: 3, convoy: 1, rp_vault: 1, storage: 20 },
    buildings: { canteen: 3, dorm: 2 },
    tech: { rift_tech: true },
    resDiscovered: { ep: true, rp: true, dm: true, pt: true, faith: true, es: true },
    _riftSeen: true, _riftT: 0, _riftNextSec: 3600,
  }));
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);
  await page.evaluate(() => {
    for (const k of Object.keys(window.__gameDirty || {})) window.__gameDirty[k] = true;
    window.__qa.sim.switchTab('shop');
    window.__qa.sim.render();
  });
  await sleep(600);

  console.log('\n[A 已建成框在设施区底部]');
  const order = await page.evaluate(() => [...document.getElementById('building-list').children]
    .filter(c => getComputedStyle(c).display !== 'none')
    .map(c => c.className));
  const ownedIdx = order.findIndex(c => c.includes('owned-header'));
  const firstCard = Math.min(...order.map((c, i) => c.includes('item') ? i : 99));
  order.includes('owned-header') && ownedIdx > firstCard
    ? ok('已建成收起框位于卡片之后（不再跑顶层）', `idx=${ownedIdx} order=${order.join(',')}`)
    : bad('已建成框仍在顶层', order.join(','));
  const count = await page.evaluate(() => document.querySelector('#building-list .owned-count')?.textContent);
  count === '×2' ? ok('已建成计数正确 ×2', count) : bad('计数错误', count);

  console.log('\n[B 点击展开/收起仍生效]');
  const state = () => page.evaluate(() => {
    const h = document.querySelector('#building-list .owned-header');
    const b = document.querySelector('#building-list .owned-box');
    return { arrow: h?.querySelector('.owned-arrow')?.textContent, display: b ? getComputedStyle(b).display : null };
  });
  const s0 = await state();
  await page.evaluate(() => document.querySelector('#building-list .owned-header').click());
  await sleep(200);
  const s1 = await state();
  await page.evaluate(() => document.querySelector('#building-list .owned-header').click());
  await sleep(200);
  const s2 = await state();
  s0.arrow === '▸' && s0.display === 'none' && s1.arrow === '▾' && s1.display !== 'none' && s2.arrow === '▸' && s2.display === 'none'
    ? ok('展开/收起三态正常（▸/▾ 翻转、显隐正确）', JSON.stringify([s0, s1, s2]))
    : bad('点击行为异常', JSON.stringify([s0, s1, s2]));

  console.log('\n[C 零脚本错误]');
  errors.length === 0 ? ok('页面零脚本错误') : bad('页面脚本错误', errors.join(' | '));
} finally { await browser.close(); }
console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exitCode = fail ? 1 : 0;
