// v5.2.1：P房 / 深渊赛车数值单一真源（用户 12-11 新设计）。
//
// 概念：探采平台把 EP 变成 DM；P房 开放赛车；买赛车后解锁「无限下探」，赛车消耗 DM
//   与深渊怪物比赛，胜出得余烬。超车就是超线程——绑定在超线程岗位上的线程会抬高胜率。
// 挡位：F4 / F3 / F2 / F1，越高级购车价、每场耗 DM、每胜余烬、比赛天、冷静天、
//   维护所需内存与维护天全部越高。自动开赛与自动维护都要单独解锁，否则只能手动。
//
// 数值锚：T1 单车 4 天比赛 + 5 天冷静 = 9 天一轮 ≈ 40 场 / 游戏年（365 天），前期节奏更快；
//   20 把保底 12 胜 × 0.1 余烬 ≈ 2.4 余烬 / 游戏年。更高挡位的比赛/冷静/维护时长均递增。
// 红线：赛车链只花 DM（内存也用 DM 买），不产 EP、不新增 EP 出口。
import { HYPER_CONVERTER_ID } from './threads.js';

export const RACE_TIERS = Object.freeze([
  Object.freeze({ id: 'f4', name: 'F4', carDm: 60,   raceDm: 2,   emberPerWin: 0.1, raceDays: 4,  coolDays: 5,  racesPerMaint: 10, memPerMaint: 1, maintDays: 1 }),
  Object.freeze({ id: 'f3', name: 'F3', carDm: 300,  raceDm: 8,   emberPerWin: 0.3, raceDays: 8,  coolDays: 8,  racesPerMaint: 12, memPerMaint: 2, maintDays: 3 }),
  Object.freeze({ id: 'f2', name: 'F2', carDm: 1500, raceDm: 30,  emberPerWin: 1.0, raceDays: 10, coolDays: 10, racesPerMaint: 15, memPerMaint: 4, maintDays: 5 }),
  Object.freeze({ id: 'f1', name: 'F1', carDm: 8000, raceDm: 120, emberPerWin: 3.0, raceDays: 14, coolDays: 14, racesPerMaint: 20, memPerMaint: 8, maintDays: 8 }),
]);

export function raceTier(id) {
  return RACE_TIERS.find(t => t.id === id) || null;
}

// v5.3.1（用户 12-13）：F4 参赛累计到一定场次才把 F3 摆上货架。
// v5.2.16 修正：`racing` 在 RUN_RESET_KEYS（本局决策，晋升即归零），而单车一轮 = raceDays(4)+coolDays(5)=9 天，
//   旧值 20 场 = 360 天 = 整个一章 → 每局都要跑满整章才刚够解锁、下一局又从 0 开始，F3 实际不可得。
//   改为 8 场（= 112 天，约 0.3 个章）：解锁后本局仍有大半章可跑 F3，与 F2 的 DM 价差也不再倒挂。
export const F3_UNLOCK_RACES = 8;
/** 该挡位的参赛场次门槛；F4 起跑无门槛，F3 以上仍只走 DM 价（本次只给 F3 加链）。 */
export function raceTierUnlockRaces(tierId) {
  return tierId === 'f3' ? F3_UNLOCK_RACES : 0;
}

export const RACE = Object.freeze({
  pitDmCost: 200,          // P房（科技，DM 购买）
  delveDmCost: 120,        // 无限下探（买过赛车后揭示）
  memDmCost: 40,           // 1 内存 = 40 DM
  memCapBase: 10,          // 初始内存上限
  memCapStep: 10,          // 每级内存扩容 +10
  memCapMaxLevel: 10,      // 内存扩容最多 10 级
  memCapDmCost: 150,       // 内存扩容首级 150 DM
  memCapGrowth: 1.8,       // 内存扩容每级 ×1.8
  autoMaintDmCost: 300,    // 自动维护解锁（P房升级项）
  autoRaceDmCost: 360,     // v5.2.21：自动参赛解锁（P房升级项，与自动维护同构；全局一个开关）
  carCap: 5,               // v5.7：每档赛车最多拥有 5 辆
  carCostGrowth: 1.5,      // v5.3.2：每多一辆同档赛车，下一辆购车价 ×1.5
  winRate: 0.5,            // 前期基础胜率
  hyperWinBonus: 0.02,     // 每条超线程 +2% 胜率
  winRateMax: 0.7,
  windowSize: 20,
  windowWins: 12,          // 20 把保底 12 胜
});

/** 自动赛车解锁价 = 该档购车价 ×1.5。 */
export function raceAutoCost(tierId) {
  const t = raceTier(tierId);
  return t ? Math.ceil(t.carDm * 1.5) : Infinity;
}

/** 胜率：基础 50% + 超线程岗位数 ×2%，封顶 70%。 */
export function raceWinRate(st) {
  const hyper = (st && Array.isArray(st.cultists) ? st.cultists : [])
    .filter(c => c && c.boundTo === HYPER_CONVERTER_ID).length;
  return Math.min(RACE.winRateMax, RACE.winRate + RACE.hyperWinBonus * hyper);
}
