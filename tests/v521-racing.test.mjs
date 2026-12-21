// v5.2.1：P房 / 深渊赛车专项单测。
//
// 锁四件事：
//   ① 数值真源：4 档单调递增、T1 一轮 9 天、前期更快；赛车链不新增 EP 出口。
//   ② 状态机：空闲 → 比赛中 → 休息 → (待维护) → 空闲，四态之和恒等于购车数，
//      所有计时按 gameNow 游戏时钟，暂停（gameMs 不动）时绝不推进。
//   ③ 胜率：前期 50%，每 20 把保底 ≥12 胜；超线程岗位按 +2%/条抬高胜率（封顶 70%）。
//   ④ 解锁：P房 是全局门禁；自动赛车按挡位逐个解锁；自动维护单独解锁；
//      内存不足时车卡在待维护，不能上场。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
};

const { S, defaultState } = await import('../src/state.js');
const { MS_PER_DAY, SEC_PER_DAY, DAYS_PER_GAME_YEAR } = await import('../src/core/time.js');
const DATA = await import('../src/data/racing.js');
const R = await import('../src/modules/racing.js');
const UP = await import('../src/data/upgrades.js');
const { startTimed } = await import('../src/core/timed.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    tech: { ai_core: true }, // v5.3.3：自动参赛/自动维护需先解锁 AI 助手
    upgrades: { scooter: 1 }, resDiscovered: { dm: true },
    gameMs: 1 + MS_PER_DAY, // gameNow > 0，计时完全由测试推进
  }, extra);
  R.ensureRacing(S);
  return S;
}
/** 推进 n 个游戏天，并跑一帧结算。 */
function advance(st, days, dt = 0) {
  st.gameMs += days * MS_PER_DAY;
  return R.stepRacing(dt, st);
}

// ---------------------------------------------------------------- ① 数值真源
test('R1 4 档赛车数值单调递增：价格/耗 DM/每胜余烬/比赛天/冷静天/维护成本', () => {
  const T = DATA.RACE_TIERS;
  assert.equal(T.length, 4, 'F4 / F3 / F2 / F1 四档');
  assert.deepEqual(T.map(t => t.name), ['F4', 'F3', 'F2', 'F1']);
  for (const key of ['carDm', 'raceDm', 'emberPerWin', 'raceDays', 'coolDays', 'racesPerMaint', 'memPerMaint', 'maintDays']) {
    for (let i = 1; i < T.length; i++) assert.ok(T[i][key] > T[i - 1][key], `${key} 应随挡位提高`);
  }
  assert.equal(DATA.raceAutoCost('f4'), Math.ceil(T[0].carDm * 1.5), '自动解锁价 = 购车价 ×1.5');
  assert.equal(DATA.raceTier('nope'), null, '未知挡位返回 null');
});

test('R2 前期提速：T1 单车 9 天一轮、20 场中保底 12 胜', () => {
  const t = DATA.RACE_TIERS[0];
  const cycle = t.raceDays + t.coolDays;
  const racesPerYear = DAYS_PER_GAME_YEAR / cycle;
  const emberPerYear = racesPerYear * (DATA.RACE.windowWins / DATA.RACE.windowSize) * t.emberPerWin;
  assert.equal(cycle, 9, '比赛 4 天 + 冷静 5 天 = 9 天');
  assert.ok(emberPerYear > 2.3 && emberPerYear < 2.5, `前期年产量约 2.4 余烬，实际 ${emberPerYear.toFixed(2)}`);
});

test('R3 胜率：基础 50%，超线程 +2%/条且封顶 70%', () => {
  assert.equal(DATA.raceWinRate({ cultists: [] }), 0.5);
  assert.ok(Math.abs(DATA.raceWinRate({ cultists: [{ boundTo: 'hyper' }, { boundTo: 'hyper' }] }) - 0.54) < 1e-9);
  const many = Array.from({ length: 40 }, () => ({ boundTo: 'hyper' }));
  assert.equal(DATA.raceWinRate({ cultists: many }), 0.7, '封顶 70%');
});

test('R4 每 20 把保底 ≥12 胜（确定性、连续 10 组）', () => {
  const st = base();
  for (let g = 0; g < 10; g++) {
    let wins = 0;
    for (let i = 0; i < DATA.RACE.windowSize; i++) if (R.rollRaceWin(st)) wins++;
    assert.ok(wins >= DATA.RACE.windowWins, `第 ${g + 1} 组 20 把只有 ${wins} 胜`);
  }
  // 同一种子可复现（S 是单例，两次序列复用同一对象并手动复位种子/窗口）
  const a = base();
  a.racing.rng = 12345; a.racing.round = { n: 0, wins: 0 };
  const seqA = Array.from({ length: 20 }, () => R.rollRaceWin(a) ? 1 : 0);
  a.racing.rng = 12345; a.racing.round = { n: 0, wins: 0 };
  const seqB = Array.from({ length: 20 }, () => R.rollRaceWin(a) ? 1 : 0);
  assert.deepEqual(seqA, seqB, '胜负序列由存档种子唯一决定');
});

// ---------------------------------------------------------------- ② 解锁与购买
test('R5 P房 是全局门禁：未开时不能购车、不能参赛、赛车面板不开放', () => {
  const st = base();
  assert.equal(R.pitUnlocked(st), false);
  assert.equal(R.racesOpen(st), false);
  assert.equal(R.buyRaceCar('f4', st).ok, false);
  assert.equal(R.startRace('f4', st).ok, false);
  assert.deepEqual(R.stepRacing(0, st), { races: 0, wins: 0, ember: 0, changed: false });
  st.upgrades.pit_garage = 1;
  assert.equal(R.pitUnlocked(st), true);
  assert.equal(R.racesOpen(st), false, '还需「无限下探」');
});

test('R6 购车 / 买内存 / 解锁自动均扣 DM；内存无上限、自动参赛为全局升级', () => {
  const st = base({ dm: 1000 });
  st.upgrades.pit_garage = 1;
  const t = DATA.RACE_TIERS[0];
  assert.equal(R.buyRaceCar('f4', st).ok, true);
  assert.equal(st.dm, 1000 - t.carDm);
  assert.equal(R.raceCounts('f4', st).total, 1);
  assert.equal(R.raceCounts('f4', st).idle, 1);
  assert.equal(R.buyRaceMem(3, st).ok, true);
  assert.equal(st.dm, 1000 - t.carDm - 3 * DATA.RACE.memDmCost);
  assert.equal(R.ensureRacing(st).mem, 3, '子玩法独立资源不钳到上限');
  assert.equal(R.unlockAutoRace('f4', st).ok, true);
  assert.equal(R.autoRaceUnlocked('f4', st), true);
  assert.equal(R.autoRaceUnlocked('f3', st), true, 'v5.2.21：自动参赛是 P房升级项（全局），不再按挡位单独买');
  assert.equal(R.unlockAutoMaint(st).ok, true);
  assert.equal(R.autoMaintUnlocked(st), true);
});

test('R7 无限下探：买过赛车后才在 P房 科技区揭示（数据层 hidden 标记）', () => {
  const pit = UP.UPGRADES.find(u => u.id === 'pit_garage');
  const delve = UP.UPGRADES.find(u => u.id === 'infinite_delve');
  assert.ok(pit && !pit.hidden, 'P房 常驻可见');
  assert.ok(delve && delve.hidden === true, '无限下探是间接解锁项');
  assert.equal(pit.dmCost, DATA.RACE.pitDmCost, '价格与数值真源同源');
  assert.equal(delve.dmCost, DATA.RACE.delveDmCost);
  assert.ok(!UP.UPGRADES.some(u => ['rig_engine', 'rig_econ', 'relic_forge'].includes(u.id)), '旧转化器科技已下线');
});

test('R7b v5.3.1/v5.2.16：F3 需本局累计参赛 8 场解锁；自动维护解锁与开关分离', () => {
  const st = base({ dm: 1e6, upgrades: { pit_garage: 1, infinite_delve: 1 } });
  assert.equal(R.raceTierUnlocked('f4', st), true, 'F4 无门槛');
  assert.equal(R.raceTierUnlocked('f3', st), false, 'F3 初始锁定');
  const locked = R.buyRaceCar('f3', st);
  assert.equal(locked.ok, false);
  assert.match(locked.reason, /参赛 8 场解锁（0\/8）/, '锁定原因给出可见进度');
  // 累计场次到门槛后放行（用总参赛数，不做隐藏计数）
  R.ensureRacing(st).totalRaces = DATA.F3_UNLOCK_RACES - 1;
  assert.equal(R.buyRaceCar('f3', st).ok, false);
  R.ensureRacing(st).totalRaces = DATA.F3_UNLOCK_RACES;
  assert.equal(R.buyRaceCar('f3', st).ok, true);
  // v5.2.16：racing 随晋升重置（RUN_RESET_KEYS），门槛必须 < 半章，否则每局都要跑满整章才刚够解锁
  const gateDays = DATA.F3_UNLOCK_RACES * (DATA.RACE_TIERS[0].raceDays + DATA.RACE_TIERS[0].coolDays);
  assert.ok(gateDays >= 60 && gateDays < 360, `F3 场次门槛应落在半章内（实际 ${gateDays} 天）`);
  // 自动维护：P房项解锁 ≠ 自动执行，需滑块开启
  assert.equal(R.autoMaintUnlocked(st), false);
  assert.equal(R.setAutoMaint(true, st), false, '未解锁时滑块无效');
  assert.equal(R.unlockAutoMaint(st).ok, true);
  assert.equal(R.autoMaintUnlocked(st), true);
  assert.equal(R.autoMaintOn(st), false, '刚解锁默认不自动执行');
  assert.equal(R.setAutoMaint(true, st), true);
  assert.equal(R.autoMaintOn(st), true);
  assert.equal(R.setAutoMaint(false, st), true);
  assert.equal(R.autoMaintOn(st), false);
});

// ---------------------------------------------------------------- ③ 状态机
test('R8 手动参赛 → 比赛天 → 休息 → 冷静天 → 空闲，四态守恒', () => {
  const st = base({ dm: 1000 });
  st.upgrades.pit_garage = 1;
  st.upgrades.infinite_delve = 1;
  R.buyRaceCar('f4', st);
  const t = DATA.RACE_TIERS[0];
  const dmBefore = st.dm;
  assert.equal(R.startRace('f4', st).ok, true);
  assert.equal(st.dm, dmBefore - t.raceDm, '开赛即扣每场 DM');
  let c = R.raceCounts('f4', st);
  assert.equal(c.racing, 1); assert.equal(c.total, 1);
  assert.ok(R.raceProgress('f4', st), '比赛中应有游戏天进度条');
  // 比赛天未到点：推进一半不结算
  advance(st, t.raceDays / 2);
  assert.equal(R.raceCounts('f4', st).racing, 1, '未到点不提前结算');
  assert.ok(Math.abs(R.raceProgress('f4', st).pct - 50) < 1e-6, '进度条按游戏天走');
  const out = advance(st, t.raceDays / 2 + 0.001);
  assert.equal(out.races, 1);
  assert.equal(R.raceCounts('f4', st).rest, 1, '判胜负后进入冷静（休息）');
  assert.equal(out.ember, out.wins * t.emberPerWin, '只有胜场给余烬');
  advance(st, t.coolDays / 2);
  assert.equal(R.raceCounts('f4', st).rest, 1, '冷静期未完不提前放行');
  advance(st, t.coolDays / 2 + 0.001);
  c = R.raceCounts('f4', st);
  assert.equal(c.idle, 1, '冷静结束回空闲');
  assert.equal(c.racing + c.idle + c.rest + c.maint, c.total, '四态之和 = 购车数');
});

test('R9 计时只看游戏时钟：gameMs 冻结时推进 dt 也不推进比赛', () => {
  const st = base({ dm: 1000 });
  st.upgrades.pit_garage = 1; st.upgrades.infinite_delve = 1;
  R.buyRaceCar('f4', st);
  R.startRace('f4', st);
  const before = st.gameMs;
  const out = R.stepRacing(SEC_PER_DAY * 1000, st); // 巨大的 dt，但游戏时钟没动
  assert.equal(st.gameMs, before);
  assert.equal(out.races, 0, '暂停 / 后台期间比赛不偷跑');
  assert.equal(R.raceCounts('f4', st).racing, 1);
  assert.ok(!st.racing.cars.f4[0].task.startMs.toString().includes('e+'), '计时字段是游戏毫秒');
});

test('R10 赛满 X 场进待维护；内存不足卡住不能上场；补内存手动维护后回空闲', () => {
  const st = base({ dm: 1e6 });
  st.upgrades.pit_garage = 1; st.upgrades.infinite_delve = 1;
  R.buyRaceCar('f4', st);
  const t = DATA.RACE_TIERS[0];
  // 直接摆一辆「冷静即将结束、已赛满 X 场」的车（跳过重复 10 轮）
  const r = R.ensureRacing(st);
  r.cars.f4[0] = { s: 'rest', races: t.racesPerMaint, task: startTimed(st, 0.001) };
  advance(st, 0.002);
  let c = R.raceCounts('f4', st);
  assert.equal(c.maint, 1, '赛满 X 场 → 待维护');
  assert.equal(R.startRace('f4', st).ok, false, '待维护不能上场');
  assert.equal(R.maintainRace('f4', st).ok, false, '没有内存时不能起维护');
  assert.equal(R.raceCounts('f4', st).maint, 1, '仍卡在待维护');
  R.buyRaceMem(t.memPerMaint, st);
  assert.equal(R.maintainRace('f4', st).ok, true);
  assert.equal(R.ensureRacing(st).mem, 0, '维护扣内存');
  advance(st, t.maintDays / 2);
  assert.equal(R.raceCounts('f4', st).maint, 1, '维护工期未到点');
  advance(st, t.maintDays / 2 + 0.001);
  c = R.raceCounts('f4', st);
  assert.equal(c.idle, 1, '维护完成回空闲');
  assert.equal(c.racing + c.idle + c.rest + c.maint, c.total);
});

// ---------------------------------------------------------------- ④ 自动
test('R11 自动赛车 / 自动维护都要解锁；未解锁时只手动，解锁后自动补位与自动维护', () => {
  const st = base({ dm: 1e6 });
  st.upgrades.pit_garage = 1; st.upgrades.infinite_delve = 1;
  R.buyRaceCar('f4', st);
  assert.equal(R.autoRaceUnlocked('f4', st), false);
  // 未解锁自动：stepRacing 不会给空闲车起赛
  const out0 = R.stepRacing(0, st);
  assert.equal(out0.changed, false);
  assert.equal(R.raceCounts('f4', st).idle, 1);
  // 未解锁自动维护：赛满后停在待维护（不自动扣内存）
  const r = R.ensureRacing(st);
  const t = DATA.RACE_TIERS[0];
  R.buyRaceMem(t.memPerMaint * 2, st);
  r.cars.f4[0] = { s: 'rest', races: t.racesPerMaint, task: startTimed(st, 0.001) };
  advance(st, 0.002);
  assert.equal(R.raceCounts('f4', st).maint, 1);
  assert.equal(r.cars.f4[0].task, null, '未解锁自动维护 → 等玩家手动点');
  assert.equal(R.ensureRacing(st).mem, t.memPerMaint * 2, '内存未被自动扣掉');
  // 解锁并打开滑块后：自动维护立刻起工期，自动赛车给空闲车补位
  R.unlockAutoMaint(st);
  assert.equal(R.setAutoMaint(true, st), true, 'P房解锁后滑块可开启');
  R.unlockAutoRace('f4', st);
  const r2 = R.ensureRacing(st);
  r2.cars.f4.push({ s: 'rest', races: t.racesPerMaint, task: startTimed(st, 0.001) });
  advance(st, 0.002);
  assert.ok(r2.cars.f4.some(c => c.s === 'maint' && c.task), '自动维护已起维护工期');
  assert.ok(R.ensureRacing(st).mem < t.memPerMaint * 2, '自动维护扣了内存');
});

// ---------------------------------------------------------------- ⑤ EP 红线
test('R12 赛车链不产 EP、不新增 EP 出口：开赛与结算前后 S.ep 不变', () => {
  const st = base({ dm: 1e6, ep: 123456 });
  st.upgrades.pit_garage = 1; st.upgrades.infinite_delve = 1;
  R.buyRaceCar('f4', st);
  R.unlockAutoRace('f4', st);
  R.setAutoRaceOn(true, st); // v5.2.21：解锁 ≠ 自动执行，需开启顶栏滑块
  R.buyRaceMem(20, st);
  R.unlockAutoMaint(st);
  const t = DATA.RACE_TIERS[0];
  for (let i = 0; i < 5; i++) {
    R.stepRacing(0, st);
    advance(st, t.raceDays + t.coolDays + 0.01);
  }
  assert.equal(st.ep, 123456, 'EP 一分未动');
  assert.ok(st.dm < 1e6, 'DM 被赛车消耗');
  assert.ok((st.riftEmber || 0) > 0, '胜场产出余烬（0.1 粒度不被吞）');
  assert.equal(st.riftEmber % 0.1 >= 0, true);
  assert.ok(Number.isFinite(st.riftEmber));
});
