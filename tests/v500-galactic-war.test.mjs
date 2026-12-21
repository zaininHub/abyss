// v5.0 战争线：阵营 / 星区 / 舰队 / 帝国反攻 / 死星，以及章节 OR 备用路径。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const { CHAPTERS } = await import('../src/data/chapters.js');
const { SECTORS, SHIPS, WAR, STAR_TASKS } = await import('../src/data/galacticWar.js');
const W = await import('../src/modules/galacticWar.js');
const { starState, galacticState } = await import('../src/modules/starState.js');

function reset(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), patch);
}
function base(patch = {}) {
  reset(Object.assign({
    chapter: '9', expeditionsDone: 24, ep: 1e9, starCps: 1e6, prestige: 0,
    starchart: { day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 0, seed: 1, owned: {} }, papers: {}, threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } },
  }, patch));
}

test('W1 战争线解锁：12 次探索 ∧ 第 5 章', () => {
  base({ expeditionsDone: 11 });
  assert.equal(W.warUnlocked(), false);
  S.expeditionsDone = 12;
  assert.equal(W.warUnlocked(), true);
  S.chapter = '4';
  assert.equal(W.warUnlocked(), false);
});

test('W2 阵营：首次免费选择，星区母港也需进攻攻占', () => {
  base();
  assert.equal(W.faction(), null);
  assert.equal(W.chooseFaction('rebel').ok, true);
  assert.equal(W.faction(), 'rebel');
  assert.equal(W.sectorState('local').controlled, false, '母港不再默认控制');
  assert.equal(W.sectorState('mars').controlled, false);
  starState().threads = { st_luke: { lv: 1, active: false, mood: '正常' } };
  galacticState().fleet.scout = 1;
  const r = W.attackSector('local');
  assert.equal(r.ok, true, '本地泡需要进攻');
  assert.equal(r.started, true, '进攻占用线程并按天数推进');
  starState().day += 1;
  W.tickGalactic(0);
  assert.equal(W.sectorState('local').controlled, true, '打掉本地守备队后控制');
});

test('W3 舰队：建造扣信用点/CPS，游戏天推进后入列，战力生效', () => {
  base();
  W.chooseFaction('rebel');
  // v5.5：船坞按外星星区数逐步解锁，突击舰需已控制 3 个外星星区
  for (const id of ['mars', 'jupiter', 'centauri']) W.sectorState(id).controlled = true;
  galacticState().credits = 10000;
  starState().threads.st_luke = { lv: 1, active: false, mood: '正常' };
  const before = W.fleetPower();
  assert.equal(W.buildShip('assault').ok, true);
  starState().day += 3; // assault 建造 2 天
  W.tickGalactic(0);
  assert.equal(W.fleetCount('assault'), 1);
  assert.ok(W.fleetPower() > before);
  assert.ok(W.fleetCount('assault') * SHIPS.assault.power >= SHIPS.assault.power);
});

test('W4 星区：进攻削减驻军，归零后控制并产生收益', () => {
  base();
  W.chooseFaction('rebel');
  starState().threads = { st_luke: { lv: 1, active: false, mood: '正常' } };
  galacticState().fleet.assault = 5; // 450 战力
  const income0 = W.sectorIncomePerSec();
  assert.equal(W.attackSector('local').ok, true, '先攻占本地泡');
  starState().day += 1;
  W.tickGalactic(0);
  const r = W.attackSector('mars'); // 驻军 30
  assert.equal(r.ok, true);
  starState().day += 2;
  W.tickGalactic(0);
  assert.equal(W.sectorState('mars').controlled, true);
  assert.ok(W.sectorIncomePerSec() > income0);
});

test('W5 基础任务：首次征召后开放，需空闲线程并扣 CPS，完成发放星核', () => {
  base();
  starState().threads = { st_luke: { lv: 1, active: false, mood: '正常' } };
  assert.equal(W.startStarTask('scout').ok, false, '首次征召前不可派遣');
  starState().gacha.total = 1; // v5.0 反馈⑤：首次征召后才开放星际任务
  const core0 = starState().starCore;
  const cps0 = S.starCps;
  assert.equal(W.startStarTask('scout').ok, true);
  assert.equal(S.starCps, cps0 - STAR_TASKS.scout.cps, '派遣扣除 CPS');
  starState().day += STAR_TASKS.scout.durDays + 0.1;
  W.tickGalactic(0);
  assert.equal(starState().starCore, core0 + STAR_TASKS.scout.reward.starCore);
  // v5.0 反馈②：完成后绑定线程下线休息，休息期间不可再派遣
  const th = starState().threads.st_luke;
  assert.equal(th.active, false, '任务完成后线程下线');
  assert.ok(th.restUntilDay >= starState().day, '线程进入休息期');
  assert.equal(W.freeStarThreads().length, 0, '休息期间没有空闲线程');
  assert.equal(W.startStarTask('cruise').ok, false, '休息期间不可派遣');
});

test('W6 帝国反攻：防御不足丢星区，防御足够计入击退次数', () => {
  base({ chapter: '8' });
  W.chooseFaction('rebel');
  W.sectorState('local').controlled = true;
  W.attackSector('mars');
  galacticState().sectors.mars.controlled = true;
  galacticState().lastRaidDay = -100;
  // 无舰队 → 反攻成功，火星失守
  starState().day = 0;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '反攻先刷成待迎战任务');
  assert.equal(W.sectorState('mars').controlled, true, '未迎战前星区不会自动丢失');
  assert.equal(W.fightRaid().won, false, '无舰队迎战失败');
  assert.equal(W.sectorState('mars').controlled, false);
  // 有强大舰队 → 主动迎战击退
  galacticState().sectors.mars.controlled = true;
  galacticState().fleet.destroyer = 5;
  galacticState().lastRaidDay = -100;
  const repelled0 = galacticState().raidsRepelled || 0;
  W.tickGalactic(0);
  assert.ok(galacticState().raid, '再次刷出迎战任务');
  assert.equal(W.fightRaid().won, true, '强大舰队主动迎战成功');
  assert.equal(galacticState().raidsRepelled, repelled0 + 1);
});

test('W7 死星：24 次探索 + 第 8 章揭示，满进度触发惩罚，第 9 章可攻坚', () => {
  base({ chapter: '8', expeditionsDone: 24 });
  starState().day = 0;
  assert.equal(W.deathStarStatus().revealed, true);
  galacticState().deathStar.progress = WAR.deathStarGoal - 1;
  starState().day = 10; // 2/天
  W.tickGalactic(600);
  assert.equal(galacticState().deathStar.penalized, true, '满 100 触发惩罚');
  assert.equal(W.sectorIncomePerSec(), 0, '惩罚期间星区收益停摆');
  S.chapter = '9';
  for (const id of ['local', 'mars', 'jupiter', 'centauri']) W.sectorState(id).controlled = true;
  galacticState().fleet.destroyer = 3; // 2400 战力
  const r = W.assaultDeathStar();
  assert.equal(r.ok, true);
  assert.equal(galacticState().deathStar.won, true);
});

test('W8 5.3：第 7/8/9 章由世界指标门裁决，战争动作不再是章门槛', () => {
  base({ chapter: '6', prestige: 0 });
  const ch7 = CHAPTERS.find(c => c.id === 7);
  const ch8 = CHAPTERS.find(c => c.id === 8);
  const ch9 = CHAPTERS.find(c => c.id === 9);
  assert.equal(ch7.cond(S), false);
  W.sectorState('mars').controlled = true;
  assert.equal(ch7.cond(S), false, '战争动作不再直接放行章节');
  Object.assign(S, {
    chapter: '6', _epRate5d: 1e9, _rpRate5d: 1e8, upgrades: { warmup_node: 200 },
    cultists: [{ id: 't' }], projectsDone: 1, _riftSeen: true,
    resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    tech: { deep_space: true }, religion: { unlocked: true }, delve: { unlocked: true },
    mirror: { techs: { recycle: 1 } }, resonance: { enabled: true }, prestige: 7,
  });
  assert.equal(ch7.cond(S), true, '世界指标达标可推进第 7 章');
  assert.equal(ch8.cond(S), true, '世界指标达标可推进第 8 章');
  assert.equal(ch9.cond(S), true, '世界指标达标可推进第 9 章');
});

test('W9 战争线只使用星际货币：不直接改动大世界资源', () => {
  base();
  W.chooseFaction('rebel');
  galacticState().credits = 1e6;
  galacticState().fleet.assault = 5;
  const main = { ep: S.ep, rp: S.rp, pt: S.pt, dm: S.dm, faith: S.faith, es: S.es, vs: S.vs };
  W.sectorState('local').controlled = true;
  W.attackSector('mars');
  W.buildShip('scout');
  W.tickGalactic(0);
  for (const k of Object.keys(main)) assert.equal(S[k], main[k], `战争线不得改动 ${k}`);
});
