// v5.5（用户 12-17 第 25 轮）：船坞涨价 + 单艘建造 / 英雄买不起灰显 /
// 星区解释文案移除 + 兵员来自星际线程 / 进攻占空闲线程按天数推进带进度条 /
// 锅炉房与线程与职级组折叠修复。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const mkEl = (tag = 'div') => {
  const el = {
    tagName: String(tag).toUpperCase(), children: [], parentNode: null,
    dataset: {}, style: {}, _innerHTML: '', _text: '', listeners: {},
    get className() { return this._className || ''; },
    set className(v) { this._className = v; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; if (v === '') this.children = []; },
    get textContent() { return this._text; },
    set textContent(v) { this._text = v; },
    classList: {
      add(...names) { const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean)); for (const n of names) set.add(n); el.className = [...set].join(' '); },
      remove(...names) { const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean)); for (const n of names) set.delete(n); el.className = [...set].join(' '); },
      contains(n) { return String(el.className || '').split(/\s+/).includes(n); },
    },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    prepend(c) { c.parentNode = this; this.children.unshift(c); },
    insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    querySelectorAll(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (cls ? c.classList && c.classList.contains(cls) : c.tagName === String(sel).toUpperCase()) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    get parentElement() { return this.parentNode; },
    get previousElementSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return i > 0 ? this.parentNode.children[i - 1] : null; },
    get nextElementSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null; },
    contains(n) { if (n === this) return true; return (this.children || []).some(c => c.contains && c.contains(n)); },
  };
  return el;
};
globalThis.document = {
  getElementById: () => null,
  createElement: (tag) => mkEl(tag),
  createDocumentFragment: () => mkEl('fragment'),
  body: mkEl('body'),
  addEventListener() {},
};

const { S, defaultState } = await import('../src/state.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');
const shop = await import('../src/modules/shop.js');
const buildings = await import('../src/data/buildings.js');
const { galacticState, starState } = await import('../src/modules/starState.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const { RESOURCE_REGISTRY } = await import('../src/data/resources.js');
const { subResourcesOf } = await import('../src/data/gameplays.js');
const { SECTORS } = await import('../src/data/galacticWar.js');
const { STAR_THREADS: THREAD_DEFS } = await import('../src/data/starThreads.js');

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function reset(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), extra);
}
function base(patch = {}) {
  reset(Object.assign({
    chapter: '9', expeditionsDone: 24, ep: 1e9, starCps: 1e6, prestige: 0,
    starchart: { day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 0, seed: 1, owned: {} }, papers: {}, threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } },
  }, patch));
}
function addThreads(...ids) {
  const t = starState().threads;
  for (const id of ids) t[id] = { lv: 1, active: false, mood: '正常' };
}
function v21ReadyState() {
  reset({
    startedAt: Date.now() - 3 * 86400000,
    chapter: '1', allTimeEp: 1e12, chEpStart: 0,
    rp: 1e6, resDiscovered: { rp: true },
    unlockedBuildings: {}, buildings: {}, milesDone: {}, boughtOrder: [],
    _taskChapter: 1,
  });
  for (const b of buildings.V21_BUILDINGS) {
    if (b.via === 'upgrade') continue;
    if (b.cat !== 'E') S.unlockedBuildings[b.id] = true;
  }
}

test('v555-1 船坞涨价且一次只能建造一艘', () => {
  base();
  W.chooseFaction('rebel');
  assert.deepEqual(W.shipCost('scout'), { credits: 160, cps: 20, durDays: 0.5 });
  assert.deepEqual(W.shipCost('destroyer'), { credits: 10000, cps: 1000, durDays: 6 });
  galacticState().credits = 1e6;
  const tid = THREAD_DEFS[0].id;
  addThreads(tid); // v5.7：船坞建造必须占 1 名空闲线程
  W.sectorState('mars').controlled = true; // 解锁护卫舰
  assert.equal(W.buildShip('scout').ok, true);
  assert.equal(W.freeStarThreads().length, 0, '建造占用空闲线程');
  const r = W.buildShip('corvette');
  assert.equal(r.ok, false, '已有舰船在建时不能再开一艘');
  assert.match(r.reason, /一次只能建造一艘/);
  const html = E.warSectionHtml();
  assert.ok(html.includes('建造中'));
  assert.ok(!html.includes('data-ship-build='), '建造中所有建造按钮灰显');
  starState().day += 0.5;
  W.tickGalactic(0);
  assert.equal(galacticState().builds.length, 0);
  assert.deepEqual(W.freeStarThreads(), [tid], '完工释放线程');
  assert.equal(W.buildShip('corvette').ok, true, '前一艘下水后可继续建造');
});

test('v555-2 英雄买不起时灰显禁用，买得起时恢复可点', () => {
  base();
  W.chooseFaction('rebel');
  let html = E.warSectionHtml();
  assert.ok(html.includes('<button class="btn cant" data-hero-recruit="pilot" disabled>招募</button>'), '凯伯不足时英雄按钮灰显');
  galacticState().kyber = 3;
  html = E.warSectionHtml();
  assert.ok(html.includes('<button class="btn" data-hero-recruit="pilot">招募</button>'), '凯伯足够时恢复可点');
  assert.ok(!/btn cant[^>]*data-hero-recruit="pilot"/.test(html));
});

test('v555-3 兵员来自已拥有的星际线程，不再由星区征兵产出', () => {
  base();
  W.chooseFaction('rebel');
  assert.equal(W.troopLevyPerDay(), 0);
  const t0 = THREAD_DEFS[0].id, t1 = THREAD_DEFS[1].id;
  addThreads(t0);
  assert.equal(W.troopLevyPerDay(), 2, '未控制任何星区也有线程产兵');
  W.tickGalactic(SEC_PER_DAY);
  assert.ok(Math.abs(W.troopCount() - 2) < 1e-9, '1 线程 1 游戏天 +2 兵员');
  addThreads(t1);
  assert.equal(W.troopLevyPerDay(), 4, '2 线程 4 兵员/天');
  W.tickGalactic(SEC_PER_DAY);
  assert.ok(Math.abs(W.troopCount() - 6) < 1e-9);
  // 星区不再征兵/不补守军
  const mars = W.sectorState('mars');
  mars.garrison = 10;
  W.tickGalactic(SEC_PER_DAY * 10);
  assert.equal(mars.garrison, 10, '未控制星区不再靠征兵补回');
  assert.ok(!('levy' in SECTORS[0]), '星区 levy 字段已删除');
  assert.ok(!('garrisonSource' in SECTORS[0]), '星区 garrisonSource 字段已删除');
});

test('v555-4 进攻占用空闲线程、耗时天数并显示进度条，结束时释放线程', () => {
  base();
  W.chooseFaction('rebel');
  const tid = THREAD_DEFS[0].id;
  addThreads(tid);
  galacticState().fleet.scout = 1;
  W.sectorState('local').controlled = true;
  starState().day = 0;
  const r = W.attackSector('mars');
  assert.equal(r.ok, true);
  assert.equal(r.started, true);
  assert.equal(r.threadId, tid);
  assert.equal(r.durDays, 2, '火星进攻 2 天');
  assert.equal(W.freeStarThreads().length, 0, '线程被进攻占用');
  assert.equal(W.attackSector('mars').ok, false, '同一星区不能重复开攻');
  let html = E.warSectionHtml();
  assert.ok(html.includes('data-war-fill="mars"'), '显示进度条');
  assert.ok(html.includes('data-war-left="mars">2</span>'), '显示剩余 2 天');
  starState().day += 1;
  W.tickGalactic(0);
  assert.equal(W.sectorState('mars').controlled, false, '1 天未到，未结算');
  assert.equal(W.attackInfo('mars').pct, 0.5);
  assert.equal(W.attackInfo('mars').remain, 1);
  assert.equal(W.freeStarThreads().length, 0, '进攻中线程仍占用');
  html = E.warSectionHtml();
  assert.ok(html.includes('data-war-left="mars">1</span>'));
  galacticState().troops = 30;
  starState().day += 1;
  W.tickGalactic(0);
  assert.equal(W.sectorState('mars').controlled, true, '舰队 10 + 兵员 30 攻克火星');
  assert.equal(W.attackOf('mars'), null);
  assert.deepEqual(W.freeStarThreads(), [tid], '进攻结束线程释放');
  html = E.warSectionHtml();
  assert.ok(html.includes('✓ 已控制'));
  assert.ok(!html.includes('data-war-fill="mars"'));
});

test('v555-5 没有空闲线程不能进攻；进攻失败也按时结算并释放线程', () => {
  base();
  W.chooseFaction('rebel');
  galacticState().fleet.scout = 1; // 10 战力
  W.sectorState('local').controlled = true;
  let r = W.attackSector('mars');
  assert.equal(r.ok, false);
  assert.match(r.reason, /空闲星际线程/);
  const tid = THREAD_DEFS[0].id;
  addThreads(tid);
  r = W.attackSector('mars');
  assert.equal(r.ok, true);
  starState().day += 2;
  W.tickGalactic(0);
  assert.equal(W.sectorState('mars').controlled, false, '仅 10 战力打不下 30 驻军');
  assert.equal(W.sectorState('mars').garrison, 20);
  assert.deepEqual(W.freeStarThreads(), [tid], '进攻结束线程释放');
});

test('v555-6 兵员仍计入帝国反攻防御', () => {
  base({ chapter: '8' });
  W.chooseFaction('rebel');
  W.sectorState('local').controlled = true;
  W.sectorState('mars').controlled = true;
  galacticState().lastRaidDay = -100;
  starState().day = 0;
  galacticState().troops = 100;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '反攻刷成待迎战任务');
  W.fightRaid();
  assert.equal(W.sectorState('mars').controlled, false, '100 兵员不足，迎战失败');
  assert.equal(W.sectorState('mars').garrison, 15, '失守后驻军回到一半');
  W.sectorState('mars').controlled = true;
  galacticState().troops = 200;
  galacticState().lastRaidDay = -100;
  const repelled0 = galacticState().raidsRepelled || 0;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '再次刷出迎战任务');
  W.fightRaid();
  assert.equal(W.sectorState('mars').controlled, true);
  assert.equal(galacticState().raidsRepelled, repelled0 + 1);
});

test('v555-7 面板/Wiki 改写为新来源，移除了星区解释性文案', () => {
  assert.equal(RESOURCE_REGISTRY.troops?.name, '兵员');
  assert.equal(RESOURCE_REGISTRY.troops?.owner, 'star');
  assert.equal(RESOURCE_REGISTRY.troops?.parent, 'starCps');
  assert.ok(subResourcesOf('star').includes('troops'));
  base();
  W.chooseFaction('rebel');
  addThreads(THREAD_DEFS[0].id);
  const html = E.warSectionHtml();
  assert.ok(!html.includes('💂 兵员：'), '兵员信息移入独立兵营页');
  assert.ok(!html.includes('🌌 星球大战'), '顶部星球大战文案已删除');
  assert.ok(!html.includes('驻军'), '面板不再出现驻军文案');
  assert.ok(html.includes('空闲线程 1'));
  const barrack = E.barrackSectionHtml();
  assert.ok(barrack.includes('🪖 兵营'));
  assert.ok(barrack.includes('我方兵员'));
  assert.ok(barrack.includes('星际线程'));
  assert.ok(barrack.includes('兵员/天'));
  assert.ok(!barrack.includes('每名兵员提供'), '兵营不再堆砌长说明');
  assert.ok(!html.includes('驻军来源：'));
  assert.ok(!html.includes('征兵'));
  assert.ok(!html.includes('军队资源「兵员」来源'));
  const wiki = read('src/data/wiki.js');
  assert.ok(wiki.includes('每名线程每日 2 兵员'));
  assert.ok(!wiki.includes('已控制星区每日征兵'));
  const gw = read('src/data/galacticWar.js');
  assert.ok(gw.includes('troopLevyPerThreadDay: 2'));
  assert.ok(!gw.includes('garrisonSource'));
});

test('v555-8 锅炉房/线程与职级展开收起只收本组，且保留组内已学折叠态', () => {
  v21ReadyState();
  S.unlockedBuildings.coop_hall = true;
  S.buildings.coop_hall = 5;
  S.boughtOrder = ['coop_hall'];
  const c = mkEl();
  shop.renderV21Buildings(c);
  const titles = c.querySelectorAll('.group-title');
  const aTitle = titles.find(t => String(t._text || '').trim() === '锅炉房');
  const eTitle = titles.find(t => String(t._text || '').includes('线程与职级'));
  assert.ok(aTitle, '锅炉房组标题存在');
  assert.ok(eTitle, '线程与职级组标题存在');
  const aMembers = c.children.filter(el => el.dataset && el.dataset.groupKey === '锅炉房');
  const eMembers = c.children.filter(el => el.dataset && el.dataset.groupKey === '线程与职级');
  assert.ok(aMembers.length > 0, '锅炉房组有归属卡片');
  assert.ok(eMembers.length > 0, '线程与职级组有归属卡片');

  const eOwnedHeader = eMembers.find(el => el.classList.contains('owned-header'));
  const eOwnedBox = eMembers.find(el => el.classList.contains('owned-box'));
  assert.ok(eOwnedHeader && eOwnedBox, 'E 组有已学区');
  // 已学区默认可能处于收起态；确保它收起，组展开时不得把它意外打开（旧实现会盲置 display=''）。
  if (eOwnedBox.style.display !== 'none') eOwnedHeader.listeners.click[0]();
  assert.equal(eOwnedBox.style.display, 'none', '已学区先被收起');
  const eCards = eMembers.filter(el => !el.classList.contains('owned-box') && !el.classList.contains('owned-header'));

  // 锅炉房收起：仅本组隐藏；展开恢复
  aTitle.listeners.click[0]();
  assert.equal(aMembers.every(el => el.style.display === 'none'), true);
  assert.equal(eCards.every(el => el.style.display !== 'none'), true, '不影响线程与职级卡片');
  assert.equal(eOwnedHeader.style.display !== 'none', true, '不影响线程与职级已学区标题');
  aTitle.listeners.click[0]();
  assert.equal(aMembers.every(el => el.style.display !== 'none'), true);

  // 线程与职级收起/展开：本组卡片与已学区标题一起收放，已学区自身保持收起
  eTitle.listeners.click[0]();
  assert.equal(eCards.every(el => el.style.display === 'none'), true, '组收起时含本组卡片');
  assert.equal(eOwnedHeader.style.display, 'none', '组收起时含已学区标题');
  assert.equal(aMembers.every(el => el.style.display !== 'none'), true, '不影响锅炉房');
  eTitle.listeners.click[0]();
  assert.equal(eOwnedBox.style.display, 'none', '组展开后已学区保持原有收起态');
  assert.equal(eCards.every(el => el.style.display !== 'none'), true, '组内卡片恢复显示');
  assert.equal(eOwnedHeader.style.display !== 'none', true, '已学区标题恢复显示');
});

// ===== v5.6（用户 12-18 第 27 轮）=====
test('v561-1 线程产兵吃研究，且文案区分我方兵员与敌方兵员', () => {
  base();
  W.chooseFaction('rebel');
  addThreads(THREAD_DEFS[0].id);
  assert.equal(W.troopLevyPerDay(), 2);
  S.rpTheories = { rp_troop: 3 };
  assert.equal(W.troopLevyPerDay(), 2.6);
  const html = E.warSectionHtml();
  assert.ok(!html.includes('💂 兵员：'));
  assert.ok(html.includes('敌方兵员'));
  const barrack = E.barrackSectionHtml();
  assert.ok(barrack.includes('我方兵员'));
  assert.ok(barrack.includes('2.6') && barrack.includes('兵员/天'), '研究后日产 2.6 兵员');
});

test('v561-2 船坞/英雄上限吃研究，英雄满额拦截招募', () => {
  base();
  W.chooseFaction('rebel');
  galacticState().kyber = 100;
  assert.equal(W.fleetCapacity(), 6);
  S.rpTheories = { rp_fleet_cap: 2 };
  assert.equal(W.fleetCapacity(), 8);
  assert.equal(W.heroCapacity(), 1);
  S.rpTheories = { rp_hero_cap: 2 };
  assert.equal(W.heroCapacity(), 3);
  S.rpTheories = {};
  W.sectorState('mars').controlled = true;
  assert.equal(W.recruitHero('pilot').ok, true);
  let r = W.recruitHero('commander');
  assert.equal(r.ok, false);
  assert.match(r.reason, /英雄编制已满/);
  S.rpTheories = { rp_hero_cap: 1 };
  assert.equal(W.recruitHero('commander').ok, true);
});

test('v561-3 每个星球单独学会自动探索后，按星球滑块自动派遣', () => {
  base();
  S.ep = 1e7;
  S.rp = 1e7;
  S.pt = 1e6;
  S.upgrades = { rp_vault: 1 };
  S.galaxyDone = { moon: 1 };
  S.expeditionAuto = { moon: true, mars: true };
  E.tickExpeditions(0);
  assert.equal(S.expeditions.length, 0, '未研究不自动派');
  S.rpTheories = { rp_auto_moon: 1 };
  assert.equal(E.autoExploreUnlocked('moon'), true);
  assert.equal(E.autoExploreUnlocked('mars'), false, '火星未学对应研究不自动派');
  E.tickExpeditions(0);
  assert.equal(S.expeditions.length, 1);
  assert.equal(S.expeditions[0].galaxyId, 'moon');
  S.expeditionAuto.moon = false; // 探索中关闭自动探索
  starState().day += 1;
  E.tickExpeditions(0);
  E.tickExpeditions(0);
  assert.equal(S.expeditions.length, 0, '探索中关掉后完成不再续派');
});

test('v561-4 AI 自动买零食/喂零食：动作已注册，未绑定不执行，绑定后执行', async () => {
  const { AI_ACTIONS } = await import('../src/core/aiActionRegistry.js');
  const { getStorylinePets } = await import('../src/core/storylineContent.js');
  const AI = await import('../src/modules/ai.js');
  assert.deepEqual(AI_ACTIONS.filter(a => a.id === 'snack' || a.id === 'snackFeed').map(a => a.switchKey),
    ['autoSnack', 'autoSnackFeed']);
  base();
  S.tech = { ai_core: true };
  S.ai.assistants = 1;
  S.pt = 1000;
  const pdef = getStorylinePets()[0];
  S.pets = { [pdef.id]: { level: 1, exp: 0, hunger: 100, active: false } };
  S.ai.autoSnack = true;
  AI.tickAI(1e6);
  assert.equal(S.petSnack || 0, 0, '未绑定工人不买零食');
  S.ai.crew.snack = 1;
  AI.tickAI(1e6);
  assert.equal(S.petSnack, 1, '绑定 1 人买 1 份通用零食');
  S.ai.autoSnack = false;
  S.ai.crew.snack = 0;
  S.ai.autoSnackFeed = true;
  S.ai.crew.snackFeed = 1;
  AI.tickAI(1e6);
  assert.equal(S.petSnack, 0, '投喂消耗通用零食');
  assert.ok(S.pets[pdef.id].exp > 0, '投喂增加异兽经验');
});
