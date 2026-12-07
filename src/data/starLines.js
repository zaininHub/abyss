// v5.0 星际线程四线：探索 / 舰队 / 战争 / 科技。
// 约束（用户定稿）：线路加成只作用于 CPS、远征与星际内部玩法，
//   绝不写 EP/RP/PT/DM/FP/余烬/VS 等大世界资源。
// 线路等级 1~5；上阵槽位 = 1 + 线路等级；升级消耗该线上阵线程产出的「进度点」。

export const MAX_LINE_LEVEL = 5;

// 线路解锁：累计完成远征次数（与星际内部渐进解锁同源）
export const STAR_LINES = Object.freeze([
  {
    id: 'explore', name: '远航', icon: '🛰', unlock: 3, chapter: 4,
    desc: '缩短远征时间，提高远征 CPS / 星核 / 星尘产出',
  },
  {
    id: 'fleet', name: '船坞', icon: '🚀', unlock: 8, chapter: 5,
    desc: '降低造舰成本，提高舰队战力与容量',
  },
  {
    id: 'war', name: '银河', icon: '⚔️', unlock: 12, chapter: 5,
    desc: '提高星区收益、任务成功率与帝国反攻防御',
  },
  {
    id: 'tech', name: '跃迁', icon: '⚛️', unlock: 16, chapter: 5,
    desc: '降低相对论研究成本，提高跃迁效率、降低跃迁燃料',
  },
]);
export const STAR_LINE_BY_ID = Object.fromEntries(STAR_LINES.map(l => [l.id, l]));
export const STAR_LINE_IDS = STAR_LINES.map(l => l.id);

// 从当前等级升到下一级所需进度点（lv=0 → 100；lv=1 → 300；…）
export const LINE_UPGRADE_COSTS = Object.freeze([100, 300, 700, 1500, 3000]);

export function lineUpgradeCost(lv) {
  return LINE_UPGRADE_COSTS[lv] ?? Infinity;
}
export function lineSlots(lv) {
  return 1 + Math.max(0, lv);
}

// 每级线路加成（相对 1 级基线的增量；1 级不加成，避免开局白送）
export const LINE_BONUS_PER_LEVEL = Object.freeze({
  explore: { time: 0.05, cps: 0.08, core: 0.10, res: 0.08 },
  fleet:   { power: 0.10, build: 0.05, capacity: 1 },
  war:     { income: 0.10, success: 0.04, defense: 0.08, deathstar: 0.10 },
  tech:    { paperCost: 0.06, warpCost: 0.05, jump: 0.06 },
});

/** 线路按等级折算的加成对象；等级 1 为基线（乘区增量 0）。 */
export function lineBonus(lineId, lv) {
  const per = LINE_BONUS_PER_LEVEL[lineId] || {};
  const steps = Math.max(0, (Number(lv) || 0) - 1);
  const out = {};
  for (const [k, v] of Object.entries(per)) out[k] = v * steps;
  return out;
}
