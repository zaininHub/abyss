// v5.2.1：深渊赛车运行时——4 档赛车、比赛 / 冷静 / 维护的游戏天状态机。
//
// 状态机（每辆车一个实例，四态守恒：比赛中 + 空闲 + 休息 + 待维护 = 购车数）：
//   空闲 ──[扣 DM 开赛]──> 比赛中 ──[比赛天到点，判胜负，胜给余烬]──> 休息
//   休息 ──[冷静天到点]──> 空闲 / 待维护（已赛满 X 场）
//   待维护 ──[扣内存 + 维护天到点]──> 空闲（场数归零）
//   待维护期间不能上场；内存不足会一直卡在待维护，直到补足内存。
//
// 手动为默认：手动参赛 / 手动维护。自动赛车按挡位逐个解锁，自动维护全局解锁，
//   两者都以「P房已解锁」为前提。所有计时走 core/timed.js（gameNow 游戏时钟），
//   暂停与离线随 gameMs 自然冻结，绝不进 ABSOLUTE_CLOCK_PATHS。
import { S, save } from '../state.js';
import { startTimed, timedDone, timedElapsedDays, timedPct, timedRemainDays } from '../core/timed.js';
import { fmt, spendRes, buyRes } from './economy.js';
import { dirty } from '../core/runtime.js';
import { RACE, RACE_TIERS, raceTier, raceWinRate, raceTierUnlockRaces } from '../data/racing.js';
import { emberMul } from './rift.js'; // v5.2.2：余烬乘区（回响/政策/井喷/虚空锚）改作用于唯一余烬来源

const STATES = ['idle', 'racing', 'rest', 'maint'];

function validCar(c) {
  return !!c && typeof c === 'object' && STATES.includes(c.s)
    && Number.isFinite(c.races) && c.races >= 0
    && (c.task === null || (c.task && Number.isFinite(c.task.startMs)
      && Number.isFinite(c.task.durDays) && c.task.durDays > 0));
}

/** 幂等建账：racing 是本局字段；非法车实例直接丢弃，不静默补工期。 */
export function ensureRacing(st = S) {
  let r = st.racing;
  if (!r || typeof r !== 'object') { r = {}; st.racing = r; }
  if (!r.cars || typeof r.cars !== 'object') r.cars = {};
  if (!r.chain || typeof r.chain !== 'object') r.chain = {};
  for (const t of RACE_TIERS) {
    const arr = r.cars[t.id];
    r.cars[t.id] = Array.isArray(arr) ? arr.filter(validCar) : [];
  }
  if (!Number.isFinite(r.mem) || r.mem < 0) r.mem = 0;
  const cap = raceMemCap(st);
  if (r.mem > cap) r.mem = cap;
  if (!Number.isFinite(r.rng)) r.rng = 1;
  if (!Number.isFinite(r.totalRaces) || r.totalRaces < 0) r.totalRaces = 0;
  if (!Number.isFinite(r.totalWins) || r.totalWins < 0) r.totalWins = 0;
  if (!r.auto || typeof r.auto !== 'object') r.auto = {};
  // v5.2.21（用户 12-15 第 5 轮反馈）：自动参赛改为 P房升级项（upgrades.race_auto）+ 全局滑块（r.autoOn 布尔），
  //   与自动维护完全同构。旧档只有按档 r.auto（解锁即自动）或按档 autoOn 对象：
  //   任一档曾开启 → 补升级项，滑块沿用（开了就保持开）。
  const legacyOn = typeof r.autoOn === 'boolean'
    ? r.autoOn
    : (r.autoOn && typeof r.autoOn === 'object'
      ? Object.values(r.autoOn).some(v => v === true)
      : Object.values(r.auto).some(v => v === true));
  if (Object.values(r.auto).some(v => v === true) && !((st.upgrades && st.upgrades.race_auto) || 0)) {
    st.upgrades = st.upgrades || {};
    st.upgrades.race_auto = 1;
  }
  r.autoOn = legacyOn;
  const autoU = pitUnlocked(st) && ((st.upgrades && st.upgrades.race_auto) || 0) >= 1;
  for (const t of RACE_TIERS) r.auto[t.id] = autoU; // 旧字段保持与解锁态同步（兼容旧读数），真实判定走 upgrades.race_auto
  r.autoMaint = r.autoMaint === true;
  // v5.3.1：旧档 autoMaint 同时兼「已解锁 / 已开启」——把解锁迁到 P房升级项，
  //   原子弹状态保留为「开启」，此后 r.autoMaint 只表示滑块开关。
  if (r.autoMaint && !(st.upgrades && st.upgrades.race_auto_maint)) {
    st.upgrades = st.upgrades || {};
    st.upgrades.race_auto_maint = 1;
  }
  const rd = r.round;
  if (!rd || !Number.isFinite(rd.n) || rd.n < 0 || rd.n >= RACE.windowSize
    || !Number.isFinite(rd.wins) || rd.wins < 0) r.round = { n: 0, wins: 0 };
  return r;
}

// ---------- 解锁（P房 = 全局门禁；无限下探 = 买过赛车后揭示的科技） ----------
export function pitUnlocked(st = S) {
  return (st.upgrades && (st.upgrades.pit_garage || 0) >= 1) || false;
}
export function delveUnlocked(st = S) {
  return (st.upgrades && (st.upgrades.infinite_delve || 0) >= 1) || false;
}
export function racesOpen(st = S) { return pitUnlocked(st) && delveUnlocked(st); }
function stOf(a, b) {
  if (a && typeof a === 'object') return a;
  if (b && typeof b === 'object') return b;
  return S;
}
// v5.3.3 反馈⑤：自动参赛 / 自动维护属于 AI 自动化，必须先解锁 AI 管理核心，
//   避免出现「自动维护已解锁、AI 助手仍未解锁」的倒挂。
function aiCoreUnlocked(st) { return !!(st.tech && st.tech.ai_core); }
/** v5.2.21：自动参赛是 P房升级项（与自动维护同构）——全局解锁，不再按挡位单独购买。
 *  兼容旧调用签名 (tierIdOrSt, st)。 */
export function autoRaceUnlocked(a = S, b = S) {
  const st = stOf(a, b);
  return pitUnlocked(st) && aiCoreUnlocked(st) && ((st.upgrades && st.upgrades.race_auto) || 0) >= 1;
}
/** 全局滑块是否开启（解锁 ≠ 自动执行）。兼容旧签名 (tierIdOrSt, st)。 */
export function autoRaceOn(a = S, b = S) {
  const st = stOf(a, b);
  return autoRaceUnlocked(st) && ensureRacing(st).autoOn === true;
}
/** 兼容 (on, st) 与旧签名 (tierId, on, st)：自动参赛全局一个开关。 */
export function setAutoRaceOn(a, b, c = S) {
  let on, st;
  if (typeof a === 'boolean') { on = a; st = stOf(b, c); }
  else { on = !!b; st = stOf(c, S); }
  if (!autoRaceUnlocked(st)) return false;
  const r = ensureRacing(st);
  if (r.autoOn === !!on) return true;
  r.autoOn = !!on;
  dirty.riftTab = true;
  save(S);
  return true;
}
export function autoMaintUnlocked(st = S) {
  return pitUnlocked(st) && aiCoreUnlocked(st) && ((st.upgrades && st.upgrades.race_auto_maint) || 0) >= 1;
}
/** 滑块当前是否开启（解锁与开启分离：买了不等于自动执行）。 */
export function autoMaintOn(st = S) {
  return autoMaintUnlocked(st) && ensureRacing(st).autoMaint === true;
}
export function setAutoMaint(on, st = S) {
  if (!autoMaintUnlocked(st)) return false;
  const r = ensureRacing(st);
  if (r.autoMaint === !!on) return true;
  r.autoMaint = !!on;
  dirty.riftTab = true;
  save(S);
  return true;
}
export function raceCarTotal(st = S) {
  const r = ensureRacing(st);
  return RACE_TIERS.reduce((n, t) => n + r.cars[t.id].length, 0);
}

/**
 * v5.3.2（用户 12-16）：同档赛车越买越贵——下一辆价 = 基础价 × 1.5^已拥有数。
 *   第一辆仍按基础价，便于旧测试与早期体验；之后逐辆递增。
 */
export function raceCarCost(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return Infinity;
  const owned = (ensureRacing(st).cars[tierId] || []).length;
  return Math.round(t.carDm * Math.pow(RACE.carCostGrowth, owned));
}

/** v5.2.22：待维护且尚未起工的赛车所需内存总量（自动买内存的目标水位）。 */
export function raceMemNeed(st = S) {
  const r = ensureRacing(st);
  let need = 0;
  for (const t of RACE_TIERS) {
    for (const c of (r.cars[t.id] || [])) {
      if (c && c.s === 'maint' && !c.task) need += t.memPerMaint;
    }
  }
  return need;
}

/** v5.4.0：内存上限——初始 10，内存扩容每级 +10，最高 10 级。 */
export function raceMemCap(st = S) {
  const lv = Math.min(
    Number(((st.upgrades || {}).race_mem_cap) || 0) || 0,
    RACE.memCapMaxLevel,
  );
  return RACE.memCapBase + Math.max(0, lv) * RACE.memCapStep;
}

// ---------- 四态计数 / 进度 ----------
export function raceCounts(tierId, st = S) {
  // v5.3.3 反馈⑦：排队等接力的车状态仍是 racing，但它不在跑；「比赛中」只数真正有任务的车。
  const out = { racing: 0, idle: 0, rest: 0, maint: 0, queued: 0, total: 0 };
  for (const c of (ensureRacing(st).cars[tierId] || [])) {
    if (c.s === 'racing' && !c.task) out.queued += 1;
    else out[c.s] += 1;
    out.total += 1;
  }
  return out;
}

/** 全局四态计数（顶栏四色灯用）：跨全部档位汇总。 */
export function raceTotalCounts(st = S) {
  const out = { racing: 0, idle: 0, rest: 0, maint: 0, queued: 0, total: 0 };
  for (const t of RACE_TIERS) {
    const c = raceCounts(t.id, st);
    for (const k of STATES) out[k] += c[k];
    out.queued += c.queued;
    out.total += c.total;
  }
  return out;
}

/**
 * v5.2.24：该档全部已起工车辆（比赛 / 冷静 / 维护）的进度清单，按剩余天数升序；
 *   v5.3.2 起 UI 只展示接力总进度，本清单保留给旧接口与任务读数。
 */
export function raceProgressList(tierId, st = S) {
  const out = [];
  const cars = ensureRacing(st).cars[tierId] || [];
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i];
    if (!c || !c.task) continue;
    out.push({
      idx: i,
      state: c.s,
      pct: timedPct(c.task, st),
      remainDays: timedRemainDays(c.task, st),
      done: timedDone(c.task, st),
    });
  }
  out.sort((a, b) => a.remainDays - b.remainDays || a.idx - b.idx);
  return out;
}

/** 该档最快结束的计时任务（兼容旧调用；等价于 raceProgressList 的首项）。 */
export function raceProgress(tierId, st = S) {
  return raceProgressList(tierId, st)[0] || null;
}

/** v5.4.0：逐车状态清单（空闲 / 比赛中 / 休息 / 待维护 / 候场均纳入；计时车带剩余天数）。 */
export function raceStatusList(tierId, st = S) {
  const cars = ensureRacing(st).cars[tierId] || [];
  return cars.map((c, idx) => ({
    idx,
    state: c.s,
    queued: c.s === 'racing' && !c.task,
    remainDays: c.s === 'racing' && c.task ? timedRemainDays(c.task, st) : null,
  }));
}

/** 取本档接力链（总工期 + 已完成赛程天）；缺失时按当前在途车重建。 */
function ensureRaceChain(t, r, st) {
  let ch = r.chain[t.id];
  if (ch && Number.isFinite(ch.totalDays) && Number.isFinite(ch.doneDays) && ch.totalDays > 0) return ch;
  let totalDays = 0;
  for (const c of (r.cars[t.id] || [])) {
    if (!c || c.s !== 'racing') continue;
    totalDays += c.task ? c.task.durDays : t.raceDays;
  }
  ch = { totalDays, doneDays: 0 };
  r.chain[t.id] = ch;
  return ch;
}

/**
 * v5.3.2（用户 12-16）：多车不再各画一条进度条，而是接力成一整场：
 *   当前在途比赛进度 + 排队车每辆补一个 raceDays，总条只显示「总剩余 / 总工期」。
 *   cars 含在途与排队车；没有车在赛时 totalDays=0。
 */
export function raceProgressSummary(tierId, st = S) {
  const t = raceTier(tierId);
  const empty = { pct: 0, remainDays: 0, totalDays: 0, elapsedDays: 0, cars: 0 };
  if (!t) return empty;
  const r = ensureRacing(st);
  let cars = 0;
  let activeElapsed = 0;
  for (const c of (r.cars[tierId] || [])) {
    if (!c || c.s !== 'racing') continue;
    cars += 1;
    if (c.task) activeElapsed += Math.min(c.task.durDays, timedElapsedDays(c.task, st));
  }
  if (!cars) return empty;
  const ch = ensureRaceChain(t, r, st);
  const elapsedDays = Math.min(ch.totalDays, Math.max(0, ch.doneDays + activeElapsed));
  const remainingDays = Math.max(0, ch.totalDays - elapsedDays);
  return {
    pct: ch.totalDays > 0 ? Math.min(100, (elapsedDays / ch.totalDays) * 100) : 0,
    remainDays: remainingDays,
    totalDays: ch.totalDays,
    elapsedDays,
    cars,
  };
}

/** 当前在途（含排队）赛车全部胜出的期望余烬收入（按当前胜率与余烬倍率估算）。 */
export function raceExpectedEmber(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return 0;
  // 接力链里已上场 + 排队待上场的车都会完赛，期望收益按全部在途车计。
  const active = (ensureRacing(st).cars[tierId] || []).filter(c => c && c.s === 'racing').length;
  return active * t.emberPerWin * emberMul() * raceWinRate(st);
}

/** 全部档位当前在途赛车的期望余烬收入合计（顶栏展示）。 */
export function raceExpectedEmberTotal(st = S) {
  return RACE_TIERS.reduce((sum, t) => sum + raceExpectedEmber(t.id, st), 0);
}

// ---------- 确定性胜负（可存档、可复现；20 把保底 12 胜） ----------
function nextRand(r) {
  const v = (Math.imul(1664525, (r.rng | 0) >>> 0) + 1013904223) >>> 0;
  r.rng = v;
  return v / 4294967296;
}

/** 20 场为一组：本场判负后，若后面全胜也凑不到 12 胜，则本场强制改判为胜。 */
export function rollRaceWin(st = S) {
  const r = ensureRacing(st);
  const rd = r.round;
  const left = RACE.windowSize - rd.n;
  let win = nextRand(r) < raceWinRate(st);
  if (!win && rd.wins + (left - 1) < RACE.windowWins) win = true;
  rd.n += 1;
  if (win) rd.wins += 1;
  if (rd.n >= RACE.windowSize) r.round = { n: 0, wins: 0 };
  return win;
}

// ---------- 购买与解锁 ----------
function payDm(n, st) {
  if (!Number.isFinite(n) || n <= 0 || (Number(st.dm) || 0) < n) return false;
  st.dm -= n;
  spendRes('dm', n, st);
  return true;
}

/** v5.3.1：F3 由 F4 的累计参赛场次解锁，尚未达标时连购车入口都不放行。 */
export function raceTierUnlocked(tierId, st = S) {
  const need = raceTierUnlockRaces(tierId);
  return !need || ensureRacing(st).totalRaces >= need;
}
export function raceTierUnlockProgress(tierId, st = S) {
  const need = raceTierUnlockRaces(tierId);
  return { need, have: need ? Math.min(need, ensureRacing(st).totalRaces) : need };
}

/**
 * v5.2.18（用户 12-15）：赛车档位渐进显示——前一个档位解锁后才显示下一个档位。
 *   首个档位（F4）随 P房开放即可见；F3 需累计参赛 8 场解锁；F2/F1 本身无数值门槛，
 *   但要等前一个档位解锁后才摆上货架。卡片与 P房购车列表共用此判定。
 */
export function raceTierVisible(tierId, st = S) {
  const i = RACE_TIERS.findIndex(t => t.id === tierId);
  if (i < 0 || !raceTierUnlocked(tierId, st)) return false;
  return i === 0 || raceTierVisible(RACE_TIERS[i - 1].id, st);
}

export function buyRaceCar(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return { ok: false, reason: '未知挡位' };
  if (!pitUnlocked(st)) return { ok: false, reason: 'P房未开放' };
  if (!raceTierUnlocked(tierId, st)) {
    const { need, have } = raceTierUnlockProgress(tierId, st);
    return { ok: false, reason: `${t.name} 需参赛 ${need} 场解锁（${have}/${need}）` };
  }
  if ((ensureRacing(st).cars[tierId] || []).length >= RACE.carCap) {
    return { ok: false, reason: `每档最多 ${RACE.carCap} 辆` };
  }
  const cost = raceCarCost(tierId, st);
  if (!payDm(cost, st)) return { ok: false, reason: 'DM 不足' };
  buyRes('dm', st);
  const r = ensureRacing(st);
  r.cars[tierId].push({ s: 'idle', task: null, races: 0 });
  dirty.shop = true; dirty.riftTab = true;
  save(S);
  return { ok: true, total: r.cars[tierId].length };
}

export function buyRaceMem(n = 1, st = S) {
  if (!pitUnlocked(st)) return { ok: false, reason: 'P房未开放' };
  const r = ensureRacing(st);
  const cap = raceMemCap(st);
  const room = Math.max(0, cap - r.mem);
  if (room <= 0) return { ok: false, reason: '内存已达上限' };
  const count = Math.min(Math.max(1, Math.floor(Number(n) || 1)), room);
  if (!payDm(RACE.memDmCost * count, st)) return { ok: false, reason: 'DM 不足' };
  buyRes('dm', st);
  r.mem += count;
  dirty.riftTab = true;
  save(S);
  return { ok: true, mem: r.mem, added: count };
}

/** v5.2.21：解锁自动参赛 = 买下 P房升级项 race_auto（一次性）。
 *  与自动维护同构：解锁 ≠ 自动执行，需顶栏滑块开启（默认关），买下后自己打开。
 *  兼容旧调用签名：unlockAutoRace(st) 或 unlockAutoRace(tierId, st)。 */
export function unlockAutoRace(tierIdOrSt = S, stArg = S) {
  const st = stOf(tierIdOrSt, stArg);
  if (!pitUnlocked(st)) return { ok: false, reason: 'P房未开放' };
  if (!aiCoreUnlocked(st)) return { ok: false, reason: '需先解锁 AI 助手' };
  if (autoRaceUnlocked(st)) return { ok: false, reason: '已解锁' };
  if (!payDm(RACE.autoRaceDmCost, st)) return { ok: false, reason: 'DM 不足' };
  buyRes('dm', st);
  st.upgrades = st.upgrades || {};
  st.upgrades.race_auto = 1;
  ensureRacing(st);
  dirty.shop = true; dirty.riftTab = true;
  save(S);
  return { ok: true };
}

/** 兼容 QA/旧调用：仍可用 DM 直接买下 P房解锁项；产品 UI 走 P房 [data-buy=race_auto_maint]。 */
export function unlockAutoMaint(st = S) {
  if (!pitUnlocked(st)) return { ok: false, reason: 'P房未开放' };
  if (!aiCoreUnlocked(st)) return { ok: false, reason: '需先解锁 AI 助手' };
  if (autoMaintUnlocked(st)) return { ok: false, reason: '已解锁' };
  if (!payDm(RACE.autoMaintDmCost, st)) return { ok: false, reason: 'DM 不足' };
  buyRes('dm', st);
  st.upgrades = st.upgrades || {};
  st.upgrades.race_auto_maint = 1;
  dirty.shop = true; dirty.riftTab = true;
  save(S);
  return { ok: true };
}

// ---------- 手动 / 自动共用的开赛与维护 ----------
function tryPayMem(t, st) {
  const r = ensureRacing(st);
  if (r.mem < t.memPerMaint) return false;
  r.mem -= t.memPerMaint;
  return true;
}

function tryStartCar(t, c, st) {
  if (!payDm(t.raceDm, st)) return false;
  const r = ensureRacing(st);
  const hasRacing = (r.cars[t.id] || []).some(x => x && x !== c && x.s === 'racing');
  if (hasRacing) {
    const ch = ensureRaceChain(t, r, st);
    ch.totalDays += t.raceDays;
  }
  c.s = 'racing';
  // v5.3.2：本档已有车在途时，新参赛车排队（先扣 DM）并把总进度条拉长；
  //   前一辆完赛后由 stepRacing 接力开跑，总条不回退。
  c.task = hasRacing ? null : startTimed(st, t.raceDays);
  if (!hasRacing) r.chain[t.id] = { totalDays: t.raceDays, doneDays: 0 };
  return true;
}

/** 手动参赛：该档找一辆空闲车，扣 DM 起赛。 */
export function startRace(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return { ok: false, reason: '未知挡位' };
  if (!racesOpen(st)) return { ok: false, reason: '尚未开放' };
  const r = ensureRacing(st);
  const c = r.cars[tierId].find(x => x.s === 'idle');
  if (!c) return { ok: false, reason: '没有空闲赛车' };
  if (!tryStartCar(t, c, st)) return { ok: false, reason: 'DM 不足' };
  dirty.riftTab = true;
  save(S);
  return { ok: true };
}

/** 手动维护：该档找一辆待维护且未起工的车，扣内存起维护。 */
export function maintainRace(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return { ok: false, reason: '未知挡位' };
  if (!pitUnlocked(st)) return { ok: false, reason: 'P房未开放' };
  const r = ensureRacing(st);
  const c = r.cars[tierId].find(x => x.s === 'maint' && !x.task);
  if (!c) return { ok: false, reason: '没有待维护赛车' };
  if (!tryPayMem(t, st)) return { ok: false, reason: '内存不足' };
  c.task = startTimed(st, t.maintDays);
  dirty.riftTab = true;
  save(S);
  return { ok: true };
}

/**
 * v5.2.21（用户 12-15 第 5 轮反馈）：手动动作可用性唯一口径——面板置灰与点击判定同源。
 *   canStart：有可上场的空闲车 + DM 足够 + 赛事已开放；canMaint：有待维护车（未起工）+ 内存足够。
 */
export function raceActState(tierId, st = S) {
  const t = raceTier(tierId);
  if (!t) return { canStart: false, canMaint: false, startReason: '未知挡位', maintReason: '未知挡位', idle: false, waitingMaint: false };
  const r = ensureRacing(st);
  const cars = r.cars[tierId] || [];
  const canRace = racesOpen(st);
  const idle = cars.some(c => c && c.s === 'idle' && !c.task);
  const dmOk = (Number(st.dm) || 0) >= t.raceDm;
  const startReason = !canRace ? '未开放' : !idle ? '无空闲车' : !dmOk ? 'DM 不足' : '';
  const waitingMaint = cars.some(c => c && c.s === 'maint' && !c.task);
  const memOk = r.mem >= t.memPerMaint;
  const pitOk = pitUnlocked(st);
  const maintReason = !pitOk ? '未开放' : !waitingMaint ? '无待维护车' : !memOk ? '内存不足' : '';
  return {
    canStart: canRace && idle && dmOk,
    canMaint: pitOk && waitingMaint && memOk,
    startReason, maintReason, idle, waitingMaint,
  };
}

/** 是否有任一已显示档位可手动参赛或维护（与面板按钮置灰同源）。
 *  供顶栏「深渊」与「赛车」子页签感叹号使用；不产生任何副作用。 */
export function racingActionable(st = S) {
  if (!pitUnlocked(st)) return false;
  return RACE_TIERS.some(t => {
    if (!raceTierVisible(t.id, st)) return false;
    const a = raceActState(t.id, st);
    return a.canStart || a.canMaint;
  });
}

// ---------- 每帧结算 ----------
/**
 * @param {number} dt 本帧在线秒（保留形参以对齐帧系统签名；到点判定只看游戏时钟）
 * @returns {{races:number,wins:number,ember:number,changed:boolean}}
 */
export function stepRacing(dt, st = S) {
  const out = { races: 0, wins: 0, ember: 0, changed: false };
  if (!pitUnlocked(st)) return out;
  const r = ensureRacing(st);
  const canRace = racesOpen(st);
  for (const t of RACE_TIERS) {
    const cars = r.cars[t.id];
    for (const c of cars) {
      // v5.2.22：自动维护滑块开启时，待维护且内存已补足的赛车立即起工（此前只在休息结束那一帧判定，
      //   当时内存不足的车即使后来买到内存也不会自动恢复维护）。
      if (c.s === 'maint' && !c.task && autoMaintOn(st) && tryPayMem(t, st)) {
        c.task = startTimed(st, t.maintDays);
        out.changed = true;
      }
      if (!c.task || !timedDone(c.task, st)) continue;
      out.changed = true;
      if (c.s === 'racing') {
        const ch = ensureRaceChain(t, r, st);
        ch.doneDays = Math.min(ch.totalDays, ch.doneDays + c.task.durDays);
        const win = rollRaceWin(st);
        out.races += 1; r.totalRaces += 1;
        if (win) {
          out.wins += 1; r.totalWins += 1;
          // v5.2.2：余烬只从这里产出；乘区沿用原裂隙余烬倍率，避免回响/政策/井喷/虚空锚变死数据。
          const ember = t.emberPerWin * emberMul();
          st.riftEmber = (Number(st.riftEmber) || 0) + ember;
          out.ember += ember;
        }
        c.races += 1;
        c.task = startTimed(st, t.coolDays);
        c.s = 'rest';
      } else if (c.s === 'rest') {
        if (c.races >= t.racesPerMaint) {
          c.s = 'maint';
          c.task = null;
          // 自动维护「已解锁且滑块开启」且内存够 → 立刻起工期；否则停在待维护等玩家手动点。
          if (autoMaintOn(st) && tryPayMem(t, st)) c.task = startTimed(st, t.maintDays);
        } else {
          c.s = 'idle'; c.task = null;
        }
      } else if (c.s === 'maint') {
        c.s = 'idle'; c.task = null; c.races = 0;
      }
    }
    // v5.3.2：本档没有在途比赛车时，让排队车按购入顺序接力上场。
    if (!cars.some(c => c.s === 'racing' && c.task)) {
      const next = cars.find(c => c.s === 'racing' && !c.task);
      if (next) {
        next.task = startTimed(st, t.raceDays);
        out.changed = true;
      }
    }
    if (canRace && autoRaceOn(st)) {
      for (const c of cars) {
        if (c.s !== 'idle') continue;
        if (!tryStartCar(t, c, st)) break;
        out.changed = true;
      }
    }
    if (!cars.some(c => c.s === 'racing')) delete r.chain[t.id];
  }
  if (out.changed) { dirty.riftTab = true; dirty.top = true; }
  return out;
}

/** 供日志 / QA 读取的简明读数（不进 UI 文案）。 */
export function raceSummary(st = S) {
  const r = ensureRacing(st);
  return {
    cars: raceCarTotal(st), mem: r.mem,
    races: r.totalRaces, wins: r.totalWins,
    ember: Number(st.riftEmber) || 0,
    fmt: fmt(Number(st.riftEmber) || 0),
  };
}
