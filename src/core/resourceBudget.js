// 5.3 四闸核算（纯函数）：源闸 / 转化闸 / 仓储闸 / 时间闸 + 章节门。
// 所有数值从 data/chapterRhythm.js 读取，模块只负责算，不持有状态。
import {
  GAME_SECONDS_PER_DAY, capCeilingOf, capSoftOf, chapterGateOf,
  cpsSoftCapOf, rhythmOf, rpRatioOf, slotCapOf,
} from '../data/chapterRhythm.js';

/** 源闸：饱和曲线。乘区再高也只能逼近 cap。 */
export function softCap(rawRate, cap) {
  const raw = Math.max(0, Number(rawRate) || 0);
  const lim = Number(cap);
  if (!Number.isFinite(lim) || lim <= 0) return raw;
  return (lim * raw) / (raw + lim);
}

/** 转化闸：章节槽位与玩法自身槽位取小。 */
export function throughput({ perSlotRate, slotCount, chapter, gameplayId }) {
  const cap = slotCapOf(gameplayId, chapter);
  const slots = Math.min(Math.max(0, Math.floor(slotCount || 0)), cap);
  return slots * Math.max(0, Number(perSlotRate) || 0);
}

/** 仓储闸：100% / 50% / 25% 软衰减。 */
export function storageFactor(amount, chapter) {
  const soft = capSoftOf(chapter);
  const hard = capCeilingOf(chapter);
  const v = Math.max(0, Number(amount) || 0);
  if (!Number.isFinite(soft)) return 1;
  if (v <= soft) return 1;
  if (v <= soft * 2) return 0.5;
  if (v <= hard) return 0.25;
  return 0;
}

export function storageCap(chapter) {
  return { soft: capSoftOf(chapter), ceiling: capCeilingOf(chapter) };
}

/** RP 只由 EP 转化：rpRate = epRate × rpRatio(ch)。 */
export function rpRateFromEp(epRate, chapter) {
  return Math.max(0, Number(epRate) || 0) * rpRatioOf(chapter);
}

/** 时间闸：游戏天 → 游戏秒；用于队列/冷却的 tick 换算。 */
export function daysToGameSeconds(days) {
  return Math.max(0, Number(days) || 0) * GAME_SECONDS_PER_DAY;
}

export function gameSecondsToDays(seconds) {
  return Math.max(0, Number(seconds) || 0) / GAME_SECONDS_PER_DAY;
}

/** 章节门：世界指标 + 5/7 任务，返回可直接比对的阈值。 */
export function gateOf(chapter) {
  return chapterGateOf(chapter);
}

export function rhythmMissing(chapter) {
  return !rhythmOf(chapter);
}
