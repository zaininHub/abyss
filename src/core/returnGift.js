// v5.1.8 回归礼包：离线结算从「可购买的连续效率」改为「一次性礼包」。
//
// 为什么改：离线收益原来挂了 5 件升级（off_eff1~3 / off_cap1 / off_proj），
//   但离线收益在 addEp 处被 EP 存储上限截断（cap ≈ 结构性产能的 2~6 小时），
//   买「效率」「上限」在多数档位对实发毫无影响 —— 卖的是玩家看不见的数值。
//   现在删掉全部离线升级项，改为一句话讲得清的礼包：回来补一笔 EP + 一段限时产出加成。
//
// 时间口径（硬约束）：游戏里没有「分钟」，只有游戏天。
//   1 游戏天 = SEC_PER_DAY 在线秒 = MS_PER_DAY 游戏毫秒（见 core/time.js）。
//   离线真实秒 → 折算游戏天，用「若那段时间在线会走过多少游戏天」说话。

import { SEC_PER_DAY, MS_PER_DAY } from './time.js';

/** 离线真实秒 → 折算游戏天（1 游戏天 = 600 在线秒）。 */
export function offlineGameDays(dtSec) {
  const dt = Number(dtSec) || 0;
  return dt > 0 ? dt / SEC_PER_DAY : 0;
}

// 档位边界取自离线上限本身：8 小时上限 = 48 游戏天，半程 = 24 游戏天。
//   加成持续时长上限 = 5 游戏天（用户口径：离线时间的加成最多 5 天，不再更长）。
//   ≥48 天（吃满 8 小时上限） ×2.0 持续 5 天
//   ≥24 天（4~8 小时）        ×1.6 持续 3 天
//   ≥1 天（10 分钟~4 小时）   ×1.3 持续 1 天
export const RETURN_GIFT_TIERS = Object.freeze([
  { minDays: 48, mult: 2.0, days: 5 },
  { minDays: 24, mult: 1.6, days: 3 },
  { minDays: 1,  mult: 1.3, days: 1 },
]);

/**
 * 按离线长度给出礼包（未达最低档返回 null）。
 * @param {number} dtSec 离线真实秒
 * @returns {null | {mult:number, days:number, gameDays:number, tier:number}}
 */
export function returnGiftOf(dtSec) {
  const d = offlineGameDays(dtSec);
  const idx = RETURN_GIFT_TIERS.findIndex(t => d >= t.minDays);
  if (idx < 0) return null;
  const tier = RETURN_GIFT_TIERS[idx];
  return { mult: tier.mult, days: tier.days, gameDays: Math.floor(d), tier: idx };
}

/**
 * 发放礼包（已有更强礼包在生效时不覆盖，避免短离线把长离线礼包冲掉）。
 * @param {object} st 状态
 * @param {null | {mult:number, days:number}} gift returnGiftOf 的结果
 * @param {number} nowMs 游戏时钟（gameNow）
 * @returns {boolean} 是否写入
 */
export function grantReturnGift(st, gift, nowMs) {
  if (!st || !gift || !(gift.mult > 1) || !(gift.days > 0)) return false;
  const now = Number(nowMs) || 0;
  const cur = st.returnGift || { mult: 1, until: 0 };
  const curActive = Number(cur.mult) > 1 && now < Number(cur.until);
  if (curActive && Number(cur.mult) >= gift.mult) return false;
  st.returnGift = { mult: gift.mult, until: now + gift.days * MS_PER_DAY };
  return true;
}

/** 礼包剩余整游戏天（0 表示未生效）。 */
export function returnGiftLeftDays(st, nowMs) {
  const g = st && st.returnGift;
  if (!g || !(Number(g.mult) > 1)) return 0;
  if (!(Number(nowMs) < Number(g.until))) return 0;
  return Math.max(0, Math.ceil((Number(g.until) - Number(nowMs)) / MS_PER_DAY));
}

/** 礼包是否在生效（computeCps 用）。 */
export function returnGiftActive(st, nowMs) {
  const g = st && st.returnGift;
  return !!(g && Number(g.mult) > 1 && Number(nowMs) < Number(g.until));
}
