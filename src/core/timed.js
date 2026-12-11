// v5.2.0：游戏天计时任务的单一真源。
//
// 背景（用户 12-11 反馈 1/7/9）：残页寻访、战线问询、遗迹升级等「长线动作」此前要么即时到账，
//   要么用自己的一套节拍钟（line.days / nextAt）各写一份判定与文案；玩家看到的是「还需 N 天」
//   这类散落文案，而不是看得见的进度。统一后：付资源 → 记 { startMs, durDays } → 游戏时钟推进
//   → 到点结算，面板一律用同一条进度条 + 一位小数的剩余天数。
//
// 时间口径：一律用 gameNow(S)（S.gameMs 游戏时钟，暂停/离线冻结），与星际探索、相对论研读同源；
//   绝不把计时字段放进 ABSOLUTE_CLOCK_PATHS（否则暂停期间分子被顺延、分母冻结 → 剩余时间膨胀）。
import { gameNow, MS_PER_DAY, SEC_PER_DAY } from './time.js';

export const DAY_MS = MS_PER_DAY;
export const DAY_SEC = SEC_PER_DAY;

/**
 * 起一个游戏天任务。durDays 必须是数据层给出的正数（调用方负责），
 * 这里不做「缺省 1 天」之类的静默兜底——脏值应当在数据源被修掉，而不是在结算时被掩盖。
 * 返回新记录（调用方负责挂到状态上并落盘）。
 */
export function startTimed(st, durDays) {
  if (!(Number.isFinite(durDays) && durDays > 0)) return null;
  return { startMs: gameNow(st), durDays };
}

/** 已推进的游戏天。 */
export function timedElapsedDays(rec, st) {
  if (!rec) return 0;
  return Math.max(0, (gameNow(st) - rec.startMs) / MS_PER_DAY);
}

/** 剩余游戏天（浮点，展示时按一位小数）。 */
export function timedRemainDays(rec, st) {
  if (!rec) return 0;
  return Math.max(0, rec.durDays - timedElapsedDays(rec, st));
}

/** 进度百分比 0~100。 */
export function timedPct(rec, st) {
  if (!rec || !(rec.durDays > 0)) return 0;
  return Math.min(100, Math.max(0, (timedElapsedDays(rec, st) / rec.durDays) * 100));
}

/** 是否到点（到点即结算；不做「差一帧」之类的容差兜底）。 */
export function timedDone(rec, st) {
  return !!rec && timedElapsedDays(rec, st) >= rec.durDays - 1e-9;
}

/** 剩余天数展示：不足 0.1 天按 0.1 天显示，避免「剩余 0.0 天」这种失义文案。 */
export function fmtRemainDays(days) {
  const d = Math.max(0, Number(days) || 0);
  return `${d > 0 && d < 0.1 ? 0.1 : d.toFixed(1)} 天`;
}

/**
 * 统一进度条 HTML。进度条只承担「时间」语义，文案由调用方给（剩余 X 天 / 已完成百分比）。
 * label 为空时只画条。cls 允许附加修饰类（如 gd-bar-compact），attrs 供面板挂 data-* 做原地刷新。
 */
export function gdBar(pct, label = '', cls = '', attrs = '') {
  const p = Math.min(100, Math.max(0, Number(pct) || 0));
  return `<div class="gd-bar ${cls}" ${attrs} role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.toFixed(1)}">
    <i style="width:${p.toFixed(1)}%"></i>${label ? `<span class="gd-bar-label">${label}</span>` : ''}
  </div>`;
}

/** 任务记录 → 进度条 HTML（剩余天数文案统一口径）。 */
export function timedBar(rec, st, cls = '', attrs = '') {
  return gdBar(timedPct(rec, st), `剩余 ${fmtRemainDays(timedRemainDays(rec, st))}`, cls, attrs);
}
