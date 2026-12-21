// v5.1.0-alpha 八补浏览器验收（先 npm run build；Chrome 走 tests/_chrome.mjs 单源）。
// ① 相对论研读改为「付 CPS 起研 + 游戏天推进」：点研读后进入研读中（剩余天数/进度条），存档落 paperResearch；
// ② 工期已过的存档，加载后首帧自动结题；
// ③ 分宗后被封存组织的幽灵宗室线程不再吃 FP：FP 气泡消耗区不出现「宗室线程」（同存档换成可见组织的线程则出现）。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };

const baseSave = extra => JSON.stringify({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 86400000,
  ep: 1e12, rp: 1e9, es: 1e5, dm: 1e6, pt: 1e6, faith: 5000, ss: 1e6, vs: 1e5,
  upgrades: { storage: 20, deep_bin: 14, rp_vault: 5, dm_vault: 2 },
  tech: { deep_space: true, ai_core: true },
  resDiscovered: { ep: true, rp: true, dm: true, es: true, pt: true, vs: true },
  rpTheories: {}, archives: {}, cultists: [],
  starCps: 5000, expeditions: [], expeditionsDone: 5, galaxyDone: {}, colonies: {},
  starchart: {
    day: 500, fuelUnlocked: true, papers: {}, starCore: 0,
    threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
    gacha: { pity5: 0, pity4: 0, total: 0, seed: 0, owned: {} },
  },
  ...extra,
});

function religionSave({ threadOrg }) {
  return baseSave({
    religion: {
      unlocked: true,
      temple: 0, templeOff: false,
      duty: { state: 'ok', off: {}, days: 100, debtGh: 0, supplyDays: 0 },
      chron: {
        migrated: true, seenCh: 12, feed: [], oath: { history: [] },
        lines: {
          zhongtu: {
            days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
            steps: {}, lastCh: 4, gateMet: true, ann: 4, org: 'xuanmen',
            splitOrg: 'xuanmen', splitAt: 200,
          },
        },
      },
      buildings: {
        xuelang: { lv: 3, startedAt: null, startLv: 2 },
        rigui: { lv: 3, startedAt: null, startLv: 2 },
      },
      orgs: { xuanmen: { lv: 0, startedAt: null, chips: 0, wins: 0, loyalty: 0 } },
    },
    // 分宗至玄门 → 日轮被封存；这里只留日轮线程（幽灵）
    cultists: [{ id: 1, name: '幽灵·巡礼者', profession: null, level: 1, xp: 0, leader: false, boundTo: null, output: 8, mood: '正常', moodTimer: 99, hiredAt: Date.now(), earned: 0, org: threadOrg }],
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
  await sleep(1300);
  return { page, errors };
}

try {
  console.log('\n[① 相对论：起研进入研读中]');
  {
    const { page, errors } = await openPage(baseSave({}));
    await page.evaluate(() => {
      (window.__timerIds || []).forEach(id => clearInterval(id));
      window.__qa.sim.switchTab('expedition');
    });
    await sleep(600);
    const hasResearchTab = await page.evaluate(() => !!document.querySelector('[data-star-subtab="research"]'));
    hasResearchTab ? ok('研究子页签存在') : bad('研究子页签缺失');
    if (hasResearchTab) {
      await page.evaluate(() => document.querySelector('[data-star-subtab="research"]')?.click());
      await sleep(500);
      const before = await page.evaluate(() => {
        const row = document.querySelector('[data-rel-paper="rel_light"]')?.closest('.off-upg');
        return { text: row?.textContent?.replace(/\s+/g, ' ').trim() || '', hasBtn: !!document.querySelector('[data-rel-paper="rel_light"]') };
      });
      /工期 1 游戏天/.test(before.text) ? ok('起研卡标注工期', before.text.slice(-24)) : bad('起研卡缺工期', before.text);
      if (!before.hasBtn) bad('未找到研读按钮');
      else {
        await page.evaluate(() => document.querySelector('[data-rel-paper="rel_light"]')?.click());
        await sleep(700);
        const after = await page.evaluate(() => {
          const panel = document.getElementById('expedition-panel');
          const saved = JSON.parse(localStorage.getItem('abyss_idle_v2') || '{}');
          return {
            text: panel?.textContent?.replace(/\s+/g, ' ').trim() || '',
            eta: panel?.querySelector('[data-paper-eta]')?.textContent?.trim() || '',
            fill: !!panel?.querySelector('[data-paper-fill]'),
            btn: [...panel.querySelectorAll('button')].map(b => b.textContent.trim()),
            etaBtn: [...panel.querySelectorAll('button')].find(b => b.querySelector('[data-paper-eta]'))?.textContent.replace(/\s+/g, ' ').trim() || '',
            savedId: saved?.starchart?.paperResearch?.id || '',
            learned: !!(saved?.starchart?.papers?.rel_light),
          };
        });
        !/研读中/.test(after.text) && /^剩余 \d+\.\d 游戏天$/.test(after.etaBtn) && Number(after.eta) > 0
          ? ok('起研后倒计时收进按钮、进度条上方无重复文案', after.etaBtn)
          : bad('研读按钮倒计时异常', JSON.stringify(after));
        after.fill ? ok('研读进度条挂点存在') : bad('缺进度条');
        after.savedId === 'rel_light' ? ok('存档记录 paperResearch', after.savedId) : bad('存档无 paperResearch', after.savedId);
        after.learned === false ? ok('起研当帧未直接完成') : bad('仍然即时完成', String(after.learned));
        !after.btn.some(t => t === '研读') ? ok('研读按钮已切为禁用态') : bad('按钮仍可研读', after.btn.join(','));
      }
    }
    errors.length === 0 ? ok('① 场景零脚本错误') : bad('① 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[② 相对论：工期已过 → 加载首帧自动结题]');
  {
    const save = baseSave({});
    const sj = JSON.parse(save);
    sj.starchart.paperResearch = { id: 'rel_light', startDay: 400, durDays: 1 };
    const { page, errors } = await openPage(JSON.stringify(sj));
    await page.evaluate(() => { (window.__timerIds || []).forEach(id => clearInterval(id)); window.__qa.sim.switchTab('expedition'); });
    await sleep(600);
    await page.evaluate(() => { const b = document.querySelector('[data-star-subtab="research"]'); if (b) b.click(); });
    await sleep(600);
    const r = await page.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('abyss_idle_v2') || '{}');
      return {
        learned: !!(saved?.starchart?.papers?.rel_light),
        pending: !!saved?.starchart?.paperResearch,
        text: document.getElementById('expedition-panel')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      };
    });
    r.learned && !r.pending ? ok('过期研读在首帧结题并清空槽位') : bad('未自动结题', JSON.stringify(r));
    /✓ 《论光的产生与转化》/.test(r.text) ? ok('面板显示已完成论文') : bad('面板未标记完成', r.text.slice(0, 80));
    errors.length === 0 ? ok('② 场景零脚本错误') : bad('② 场景脚本错误', errors.join(' | '));
    await page.close();
  }

  console.log('\n[③ 宗室 FP：幽灵线程不再计入消耗]');
  async function fpTip(save) {
    const { page, errors } = await openPage(save);
    await page.evaluate(() => {
      (window.__timerIds || []).forEach(id => clearInterval(id));
      const z = document.getElementById('h-faith-stat');
      if (z) z.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    });
    await sleep(400);
    const tip = await page.evaluate(() => document.getElementById('flow-tip-pop')?.textContent?.replace(/\s+/g, ' ').trim() || '');
    await page.close();
    return { tip, errors };
  }
  const ghost = await fpTip(religionSave({ threadOrg: 'riyue' }));
  !/宗室线程/.test(ghost.tip)
    ? ok('被封存组织的线程不再显示 FP 消耗', ghost.tip.slice(0, 60) || '(空)')
    : bad('幽灵线程仍在扣 FP', ghost.tip);
  const live = await fpTip(religionSave({ threadOrg: 'xuanmen' }));
  /宗室线程 -0\.2\/s/.test(live.tip)
    ? ok('当前路线组织的线程照常计入消耗', live.tip.slice(0, 60))
    : bad('正常线程消耗丢失', live.tip);

  console.log(`\n通过 ${pass} / 失败 ${fail}`);
  if (fail) process.exitCode = 1;
} finally { await browser.close(); }
