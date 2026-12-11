// v5.2.0：深渊赛车坊（DM → 余烬）数值与公式单一真源。
//
// 用户 12-11 反馈 11 的口径：
//   · DM 的来源不变——车队出车（EP 付漂移费）换来深渊物质；「投资赛车坊」＝把车队规模与
//     赛车转化档位投上去。
//   · 解锁车队后，深渊赛车把 DM 转成余烬：DM 是转化器的燃料，开关决定开不开、滑块决定
//     每天投多少 DM（参考孵化工坊的「投料档位」）。
//   · 遗物强化科技不直接摆出——先在遗物上投入过（总等级 ≥ 3）才会出现在科技区。
//
// 数值锚（避免 EP 扑出来的三条红线）：
//   ① 转化器本身不产 EP、不消耗 EP——它只是把已经花过 EP 的 DM 再拆一层，绝不新增 EP 出口。
//   ② 每档投入 30 DM/天 ≈ 一辆摩托队的全天产能；最高 10 档，与车队规模同量级。
//   ③ 车速只抬「1 DM 换多少余烬」（10 DM → 1 余烬 为 1.0 车速），不抬 DM 产出，
//      所以引擎科技永远不会让 EP 需求变多。
export const RIG = Object.freeze({
  unlockVehicles: 1,     // 至少 1 辆车（= 解锁线程车队）
  stepDmPerDay: 30,      // 每档每天烧 30 DM
  maxInvest: 10,         // 投资档位 1~10
  emberPerDm: 0.1,       // 基础车速：10 DM → 1 余烬
  enginePerLv: 0.15,     // 赛车引擎：车速 +15%/级（上限 5 级 → ×1.75）
  econPerLv: 0.08,       // 漂移省油：DM 的 EP 单价 -8%/级（上限 5 级 → -40%）
  econFloor: 0.6,        // 省油折扣下限：最多把漂移费压到 6 折
  forgeRelicLv: 3,       // 遗物强化科技的间接解锁门槛：遗物总等级 ≥ 3
});

// 赛车坊科技的研发工期（游戏天）——参考星际探索：付钱只是「起研」，到点才生效。
// 同时只能研发一项，进度条与剩余天数走 core/timed.js 的统一口径。
export const RIG_TECH_DAYS = Object.freeze({ rig_engine: 1, rig_econ: 1, relic_forge: 2 });
export function rigTechDays(id) {
  const d = RIG_TECH_DAYS[id];
  return Number.isFinite(d) && d > 0 ? d : 0;
}

export function clampInvest(n) {
  const v = Math.floor(Number(n));
  if (!Number.isFinite(v)) return 1;
  return Math.min(RIG.maxInvest, Math.max(1, v));
}

/** 每天烧多少 DM（= 投资档位 × 单档额度）。 */
export function rigDmPerDay(invest) {
  return clampInvest(invest) * RIG.stepDmPerDay;
}

/** 每天产多少余烬：投入 DM × 车速（引擎科技）。 */
export function rigEmberPerDay(invest, engineLv = 0) {
  return rigDmPerDay(invest) * RIG.emberPerDm * (1 + RIG.enginePerLv * Math.max(0, engineLv | 0));
}

/** 漂移费折扣（省油科技）——只作用于 EP→DM 的单价，不作用于产量。 */
export function rigEpDiscount(econLv = 0) {
  return Math.max(RIG.econFloor, 1 - RIG.econPerLv * Math.max(0, econLv | 0));
}

/** 遗物强化倍率（科技 +8%/级）。 */
export function forgeMult(lv = 0) {
  return 1 + 0.08 * Math.max(0, lv | 0);
}
