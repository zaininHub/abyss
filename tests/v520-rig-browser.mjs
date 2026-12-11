// v5.2.0（用户 12-11 反馈 11）浏览器验收：深渊赛车坊面板 + 深渊多级科技 + 遗物双价。
// 先 npm run build。Chrome 走 tests/_chrome.mjs 单源。
// ① 车队出车 + 见过 DM 后，探采平台下方出现赛车坊：开关 / 投资滑块 / 每游戏天收支读数；
// ② 开关与滑块真实点击后原地刷新（不重建整表，滑块不失焦）；
// ③ 深渊科技改多级：卡面显示 Lv.x/5、点击后进入「研发中」并出现进度条；
// ④ 「遗物强化」是间接解锁项：遗物总等级 0 时不出现，≥3 才揭示；
// ⑤ 遗物卡改为 DM + 余烬双价。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' - ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' - ' + d : ''}`); };

const BASE_UPG = { storage: 20, deep_bin: 14, rp_vault: 5, dm_vault: 2, scooter: 2, convoy: 1 };

function baseSave(extra = {}) {
  return JSON.stringify({
    _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
    ep: 1e12, rp: 1e9, es: 1e5, dm: 1e6, pt: 1e6, faith: 5000, ss: 1e6, vs: 1e5,
    upgrades: { ...BASE_UPG },
    tech: { deep_space: true, ai_core: true },
    resDiscovered: { ep: true, rp: true, dm: true, es: true, pt: true, vs: true },
    rpTheories: {}, archives: {}, cultists: [],
    starCps: 5000, expeditions: [], expeditionsDone: 5, galaxyDone: {}, colonies: {},
    _riftSeen: true, riftsSealed: 3,
    starchart: {
      day: 500, fuelUnlocked: true, papers: {}, starCore: 0,
      threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
      gacha: { pity5: 0, pity4: 0, total: 0, seed: 0, owned: {} },
    },
    ...extra,
  });
}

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
  await sleep(1400);
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    window.__qa.sim.switchTab('rift-tab');
  });
  await sleep(700);
  return { page, errors };
}

try {
  console.log('\n[1 赛车坊面板：解锁 / 开关 / 滑块 / 收支]');
  {
    const { page, errors } = await openPage(baseSave());
    const boot = await page.evaluate(() => {
      const box = document.getElementById('rig-box');
      return {
        exists: !!box,
        text: box ? box.textContent.replace(/\s+/g, ' ').trim() : '',
        hasToggle: !!box?.querySelector('[data-rig-toggle]'),
        hasSlider: !!box?.querySelector('[data-rig-invest]'),
      };
    });
    boot.exists ? ok('赛车坊面板出现', boot.text.slice(0, 40)) : bad('赛车坊面板缺失');
    boot.hasToggle ? ok('转化器开关存在') : bad('缺开关');
    boot.hasSlider ? ok('投资滑块存在') : bad('缺滑块');
    /每游戏天/.test(boot.text) && /余烬/.test(boot.text) ? ok('收支读数按游戏天展示') : bad('收支读数缺游戏天口径', boot.text.slice(0, 60));
    /车速/.test(boot.text) && /漂移费/.test(boot.text) ? ok('车速 / 漂移费读数在面') : bad('缺车速或漂移费读数', boot.text.slice(0, 80));

    await page.evaluate(() => document.querySelector('[data-rig-toggle]')?.click());
    await sleep(500);
    const on = await page.evaluate(() => {
      const box = document.getElementById('rig-box');
      return {
        aria: box?.querySelector('[data-rig-toggle]')?.getAttribute('aria-checked') || '',
        state: box?.querySelector('[data-rig-out-state]')?.textContent || '',
        saved: JSON.parse(localStorage.getItem('abyss_idle_v2') || '{}')?.rig?.on,
      };
    });
    on.aria === 'true' && /运转中/.test(on.state) ? ok('开赛后状态显示运转中', on.state) : bad('开关未生效', JSON.stringify(on));

    await page.evaluate(() => {
      const sl = document.querySelector('[data-rig-invest]');
      sl.value = '5';
      sl.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await sleep(400);
    const inv = await page.evaluate(() => {
      const box = document.getElementById('rig-box');
      return {
        invest: box?.querySelector('[data-rig-out-invest]')?.textContent || '',
        dm: box?.querySelector('[data-rig-out-dm]')?.textContent || '',
        ember: box?.querySelector('[data-rig-out-ember]')?.textContent || '',
        savedInvest: JSON.parse(localStorage.getItem('abyss_idle_v2') || '{}')?.rig?.invest,
      };
    });
    inv.invest === '×5' ? ok('滑块 5 档即时生效', inv.invest) : bad('滑块未生效', JSON.stringify(inv));
    /-150 DM/.test(inv.dm) ? ok('每游戏天烧 150 DM（5 × 30）', inv.dm) : bad('DM 读数口径错', inv.dm);
    /\+15/.test(inv.ember) ? ok('每游戏天产 15 余烬（0.1 车速）', inv.ember) : bad('余烬读数口径错', inv.ember);
    inv.savedInvest === 5 ? ok('投资档位落盘') : bad('投资档位未落盘', String(inv.savedInvest));

    errors.length === 0 ? ok('1 场景零脚本错误') : bad('1 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[2 深渊科技多级 + 研发进度条 + 遗物强化隐藏]');
  {
    // 深渊科技走既有「链式渐进披露」（K = p + 1）：把前置一次性项与引擎满级补齐，让漂移省油进入窗口。
    const { page, errors } = await openPage(baseSave({
      upgrades: { ...BASE_UPG, dmsight: 1, dmfeed: 1, dmprotocol: 1, rig_engine: 5 },
    }));
    const shop = await page.evaluate(() => {
      const econ = document.querySelector('#dm-shop [data-buy="rig_econ"]');
      const forge = document.querySelector('#dm-shop [data-buy="relic_forge"]');
      const shopEl = document.getElementById('dm-shop');
      return {
        hasEcon: !!econ,
        econ: econ ? econ.textContent.replace(/\s+/g, ' ').trim() : '',
        hasForge: !!forge,
        forgeText: forge ? forge.textContent.replace(/\s+/g, ' ').trim() : '',
        ownedText: shopEl ? shopEl.textContent : '',
      };
    });
    shop.hasEcon && /Lv\.0\/5/.test(shop.econ) ? ok('多级科技显示 Lv.0/5', shop.econ.slice(0, 52)) : bad('多级等级未显示', shop.econ || '卡缺失');
    /赛车引擎/.test(shop.ownedText) ? ok('满级引擎进入「已解锁」折叠区') : bad('满级项未归档');
    !shop.hasForge ? ok('遗物强化在遗物总等级 <3 时不出现') : bad('隐藏项被提前摆出', shop.forgeText);

    await page.evaluate(() => document.querySelector('#dm-shop [data-buy="rig_econ"]')?.click());
    await sleep(700);
    const researching = await page.evaluate(() => {
      const bar = document.querySelector('#dm-shop [data-rig-tech-bar="rig_econ"]');
      const saved = JSON.parse(localStorage.getItem('abyss_idle_v2') || '{}');
      return {
        hasBar: !!bar,
        label: bar?.querySelector('.gd-bar-label')?.textContent || '',
        rid: saved?.rig?.research?.id || '',
        lv: saved?.upgrades?.rig_econ || 0,
      };
    });
    researching.hasBar ? ok('点击后出现研发进度条', researching.label) : bad('无研发进度条');
    /剩余/.test(researching.label) ? ok('进度条带剩余游戏天（一位小数）', researching.label) : bad('进度条文案缺天数', researching.label);
    researching.rid === 'rig_econ' ? ok('存档记录研发任务', researching.rid) : bad('未记录研发任务', researching.rid);
    researching.lv === 0 ? ok('起研当帧未直接升级') : bad('仍然即时生效', String(researching.lv));

    errors.length === 0 ? ok('2 场景零脚本错误') : bad('2 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[3 遗物双价 + 遗物强化间接解锁]');
  {
    const early = { ...BASE_UPG, dmsight: 1, dmfeed: 1, dmprotocol: 1, rig_engine: 5, rig_econ: 5 };
    const { page, errors } = await openPage(baseSave({ upgrades: early, relics: { tome: 3, eye: 1 } }));
    const relic = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('#relics-panel [data-relic]')].map(c => c.textContent.replace(/\s+/g, ' ').trim());
      const forge = document.querySelector('#dm-shop [data-buy="relic_forge"]');
      return { cards, hasForge: !!forge, forgeText: forge ? forge.textContent.replace(/\s+/g, ' ').trim() : '' };
    });
    const dual = relic.cards.filter(t => /DM \+/.test(t) && /🔥/.test(t));
    dual.length ? ok('遗物卡显示 DM + 余烬双价', dual[0].slice(-46)) : bad('遗物卡仍是单资源价', relic.cards.join(' | ').slice(0, 120));
    relic.hasForge ? ok('遗物总等级 ≥3 后「遗物强化」揭示', relic.forgeText.slice(0, 44)) : bad('达到门槛后仍不出现');

    errors.length === 0 ? ok('3 场景零脚本错误') : bad('3 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log(`\n通过 ${pass} / 失败 ${fail}`);
  if (fail) process.exitCode = 1;
} finally { await browser.close(); }
