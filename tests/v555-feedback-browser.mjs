// v5.5（第 25 轮）浏览器验收：
//   ① 船坞建成一艘后才能继续建造、价格展示新值；
//   ② 英雄买不起时灰显禁用；
//   ③ 兵员来自星际线程，进攻占用空闲线程（倒计时/进度条），结束后释放；
//   ④ V21「锅炉房」「线程与职级」展开收起互不连带，已学区保持自身折叠态。
import puppeteer from 'puppeteer-core';
import { chromePath } from './_chrome.mjs';

const URL = 'file://' + process.cwd() + '/dist/index.html';
const CHROME = process.env.CHROME_PATH || chromePath();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (m, d = '') => { pass++; console.log(`  ✓ ${m}${d ? ' — ' + d : ''}`); };
const bad = (m, d = '') => { fail++; console.log(`  ✗ ${m}${d ? ' — ' + d : ''}`); };
const check = (cond, m, d = '') => cond ? ok(m, d) : bad(m, d);

const baseSave = () => ({
  _version: 6, chapter: '12', storyline: 'line_abyss', startedAt: Date.now() - 10 * 86400000,
  gameMs: 600000, allTimeEp: 1e12, chEpStart: 0, ep: 1e9, rp: 1e7, es: 1e7, dm: 1e7, pt: 1e7, faith: 1e7,
  starCps: 1e7, expeditionsDone: 24, _taskChapter: 1,
  resDiscovered: { ep: true, rp: true, dm: true, pt: true, faith: true, es: true, starCps: true },
  unlockedBuildings: {}, buildings: {}, upgrades: { rp_vault: 1, scooter: 1, storage: 20 }, tech: {}, milesDone: {}, boughtOrder: [],
  galactic: {
    faction: 'rebel', credits: 1e6, kyber: 0, troops: 0,
    fleet: { scout: 1 }, sectors: { local: { controlled: true, garrison: 0 }, mars: { controlled: false, garrison: 20 } },
    heroes: {}, builds: [], tasks: {}, attacks: {}, lastRaidDay: -100,
    deathStar: { progress: 0, phase: 0, won: false, penalized: false, assaulted: false },
  },
  starchart: { day: 1, starCore: 0, gacha: {}, papers: {}, threads: { st_luke: { lv: 1, active: false, mood: '正常' } }, lines: {} },
});

const browser = await puppeteer.launch({
  executablePath: CHROME, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--allow-file-access-from-files'],
});
const errors = [];
async function openWith(save) {
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);
  await page.setViewport({ width: 1600, height: 1000 });
  page.on('pageerror', e => errors.push(String(e).slice(0, 240)));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 240)); });
  await page.evaluateOnNewDocument(s => localStorage.setItem('abyss_idle_v2', s), JSON.stringify(save));
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);
  return page;
}

try {
  // ================= ① 星战面板 =================
  const warSave = baseSave();
  const sp = await openWith(warSave);
  check(errors.length === 0, '打开 dist 无脚本错误', errors.join(' | '));
  await sp.evaluate(() => { window.__qa.sim.switchTab('expedition'); window.__qa.sim.render(); });
  await sleep(500);
  const hasWar = await sp.$('[data-star-subtab="war"]');
  if (!hasWar) bad('未找到星球大战子页签');
  else {
    await sp.click('[data-star-subtab="war"]');
    await sleep(500);
    const txt0 = await sp.evaluate(() => document.querySelector('#expedition-panel')?.innerText || '');
    check(!/💂 兵员/.test(txt0), '兵员移出星球大战总揽');
    check(!/🌌 星球大战/.test(txt0), '顶部星球大战文案已删除');
    check(/空闲线程 1/.test(txt0), '显示空闲线程 1');
    check(!/征兵|驻军|军队资源「兵员」来源/.test(txt0), '星区解释性文案已移除且兵员称谓统一', txt0.slice(0, 200));
    check(/进攻（2 天）/.test(txt0), '未控制星区显示进攻所需天数');
    const hasBarrack = await sp.$('[data-star-subtab="barrack"]');
    check(!!hasBarrack, '存在独立兵营页签');
    if (hasBarrack) {
      await sp.click('[data-star-subtab="barrack"]');
      await sleep(500);
      const txt1 = await sp.evaluate(() => document.querySelector('#expedition-panel')?.innerText || '');
      check(/🪖 兵营/.test(txt1), '兵营页、页标题');
      check(/我方兵员/.test(txt1), '兵营显示我方兵员');
      check(/星际线程/.test(txt1) && /兵员 \/ 游戏天/.test(txt1), '兵营显示线程产兵转化');
      check(/敌方兵员/.test(txt1), '兵营区分敌方守军');
      await sp.click('[data-star-subtab="war"]');
      await sleep(300);
    }

    const hero0 = await sp.evaluate(() => {
      const b = document.querySelector('[data-hero-recruit="pilot"]');
      return b ? { disabled: b.disabled, cls: b.className } : null;
    });
    check(!!hero0 && hero0.disabled === true && /cant/.test(hero0.cls), '英雄买不起时按钮灰显禁用', JSON.stringify(hero0));

    const scout = await sp.$('[data-ship-build="scout"]');
    check(!!scout, '可建造侦察艇');
    if (scout) {
      await scout.click();
      await sleep(400);
      const shipTxt = await sp.evaluate(() => ({
        txt: document.querySelector('#expedition-panel')?.innerText || '',
        buildBtns: document.querySelectorAll('[data-ship-build]').length,
      }));
      check(shipTxt.buildBtns === 0 && /建造中：侦察艇/.test(shipTxt.txt), '建造开始后其他船按钮全部变为建造中（一次只建一艘）', JSON.stringify(shipTxt));
    }

    const attack = await sp.$('[data-sector-attack="mars"]');
    if (!attack) bad('火星进攻按钮缺失');
    else {
      await attack.click();
      await sleep(500);
      const atkTxt = await sp.evaluate(() => ({
        txt: document.querySelector('#expedition-panel')?.innerText || '',
        fill: !!document.querySelector('[data-war-fill="mars"]'),
        left: document.querySelector('[data-war-left="mars"]')?.textContent || '',
        free: document.querySelector('#expedition-panel')?.innerText.match(/空闲线程\s+(\d+)/)?.[1] || '',
      }));
      check(/进攻中 · 剩余/.test(atkTxt.txt) && atkTxt.fill && atkTxt.left === '2', '点击进攻后出现进度条与剩余 2 天', JSON.stringify(atkTxt));
      check(atkTxt.free === '0', '进攻占用 1 条空闲线程（剩余 0）', atkTxt.free);
      await sleep(1300);
      const pct = await sp.evaluate(() => {
        const f = document.querySelector('[data-war-fill="mars"]');
        return f ? parseFloat(f.style.width) : 0;
      });
      check(pct > 0 && pct < 100, '进度条随天数推进', String(pct));
    }
    await sp.close();

    // 进攻完成并释放线程（用到期存档重开）
    const doneSave = baseSave();
    doneSave.galactic.troops = 30;
    doneSave.galactic.lastRaidDay = 1; // 避免首帧帝国反攻干扰到期结算断言
    doneSave.galactic.attacks = { mars: { threadId: 'st_luke', startDay: -3000, durDays: 2 } };
    const dp = await openWith(doneSave);
    await dp.evaluate(() => { window.__qa.sim.switchTab('expedition'); window.__qa.sim.render(); });
    await sleep(500);
    if (await dp.$('[data-star-subtab="war"]')) {
      await dp.click('[data-star-subtab="war"]');
      await sleep(500);
      const done = await dp.evaluate(() => {
        const panel = document.querySelector('#expedition-panel');
        const cards = [...(panel?.querySelectorAll('.star-war-card') || [])];
        const mars = cards.find(c => /火星/.test(c.querySelector('.name')?.textContent || ''));
        return {
          txt: panel?.innerText || '',
          fill: !!panel?.querySelector('[data-war-fill="mars"]'),
          done: !!mars?.querySelector('.star-war-done'),
          attack: !!mars?.querySelector('[data-sector-attack]'),
        };
      });
      check(/空闲线程 1/.test(done.txt), '进攻结束后线程释放（空闲线程回到 1）', done.txt.slice(0, 250));
      check(done.done && !done.attack && !done.fill, '到期自动结算并显示已控制', JSON.stringify(done));
    } else bad('到期存档缺少星战页签');
    await dp.close();
  }

  // ================= ④ V21 折叠 =================
  const foldSave = baseSave();
  for (const id of ['warmup_node', 'eff_tower', 'double_workshop', 'dispatch_hub', 'quantum_stacker', 'singularity_core',
    'transcend_temple', 'ascend_spire', 'eternity_hall', 'end_shrine', 'bargain_shop', 'negotiate_seat',
    'purchase_office', 'purchase_office_2', 'purchase_office_3', 'focus_core', 'chance_sensor', 'chance_sensor_2',
    'lucky_nebula', 'event_tide_lab', 'proj_supervisor', 'proj_parallel']) foldSave.unlockedBuildings[id] = true;
  const fp = await openWith(foldSave);
  await fp.click('#btn-shop');
  await sleep(700);
  const foldSnap = () => fp.evaluate(() => {
    const list = document.getElementById('v21-building-list');
    if (!list) return null;
    return [...list.children].map(el => ({
      cls: el.className, gk: el.dataset.groupKey || '', rpf: el.dataset.rpFold || '',
      txt: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 20),
      disp: getComputedStyle(el).display,
    }));
  });
  const s0 = await foldSnap();
  if (!s0) bad('找不到 #v21-building-list');
  else {
    const titles = s0.filter(r => r.rpf);
    check(titles.some(t => t.txt.includes('锅炉房')) && titles.some(t => t.txt.includes('线程与职级')), '渲染出锅炉房与线程与职级组标题', titles.map(t => t.txt).join('/'));
    const eTitleIdx = s0.findIndex(r => r.rpf === '线程与职级');
    const eFirstIdx = s0.findIndex(r => r.gk === '线程与职级');
    check(eTitleIdx >= 0 && eFirstIdx >= 0 && eTitleIdx < eFirstIdx, '线程与职级标题位于本组内容上方', JSON.stringify({ eTitleIdx, eFirstIdx }));
    const clickFold = async (key) => {
      await fp.evaluate(k => {
        [...document.querySelectorAll('#v21-building-list .group-title')].find(t => t.dataset.rpFold === k)?.click();
      }, key);
      await sleep(200);
      return foldSnap();
    };
    const sA = await clickFold('锅炉房');
    const hiddenA = sA.filter(r => r.disp === 'none');
    check(hiddenA.length > 0 && hiddenA.every(r => r.gk === '锅炉房'), '锅炉房收起只隐藏本组卡片', JSON.stringify(hiddenA));
    check(sA.filter(r => r.gk === '线程与职级').every(r => r.disp !== 'none' || /owned-box/.test(r.cls)), '锅炉房收起不影响线程与职级');
    const sA2 = await clickFold('锅炉房');
    check(sA2.filter(r => r.gk === '锅炉房').every(r => r.disp !== 'none'), '锅炉房再点展开');

    const sE = await clickFold('线程与职级');
    const hiddenE = sE.filter(r => r.disp === 'none');
    check(hiddenE.length > 0 && hiddenE.every(r => r.gk === '线程与职级'), '线程与职级收起只隐藏本组卡片', JSON.stringify(hiddenE));
    check(sE.filter(r => r.gk === '研究与事件' || r.gk === '成本折扣' || r.gk === '锅炉房').every(r => r.disp !== 'none'), '线程与职级收起不影响相邻组');
    const sE2 = await clickFold('线程与职级');
    check(sE2.filter(r => r.gk === '线程与职级').every(r => r.disp !== 'none'), '线程与职级再点展开');
  }
  await fp.close();
  check(errors.length === 0, '全程无脚本/控制台错误', errors.join(' | '));
} finally {
  await browser.close();
}
console.log(`\n通过 ${pass} / 失败 ${fail}`);
process.exit(fail ? 1 : 0);
