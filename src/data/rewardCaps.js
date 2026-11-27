/**
 * 晋升奖励限幅（v4.6.0）
 *
 * 设计意图：晋升奖励只跟「超线倍数」有关，不跟 EP 绝对值有关。
 *  - 单次上限：超线倍数最多按 4 倍计奖，PP ≤ 12、RP ≤ 6、ES 按章节封顶；
 *  - 每章预算：一章最多计 12 次晋升奖励，第 13 次起只给 1 PP、0 ES（防同章反复刷）。
 *
 * 经济层（economy.js）只读这里，不反向依赖 tasks / prestige，避免循环引用。
 */

export const X_EFF_CAP = 4;        // 超线倍数封顶：runEarned / need 最多按 4 倍计奖
export const PP_CAP = 12;          // 单次晋升职级点上限
export const RP_CAP = 6;           // 单次晋升研究点上限
export const CHAPTER_REWARD_COUNT = 12; // 每章计奖的晋升次数

const ES_CAP_TABLE = [
  [2, 6],    // 第 1~2 章
  [4, 10],   // 第 3~4 章
  [6, 16],   // 第 5~6 章
  [8, 24],   // 第 7~8 章
  [10, 34],  // 第 9~10 章
  [Infinity, 48], // 第 11 章及以后
];

/** 单次晋升的 ES 上限（按当前章节）。 */
export function esCapForChapter(chapter) {
  const ch = Math.max(1, parseInt(String(chapter || '1'), 10) || 1);
  for (const [maxCh, cap] of ES_CAP_TABLE) if (ch <= maxCh) return cap;
  return ES_CAP_TABLE[ES_CAP_TABLE.length - 1][1];
}

/** 每章奖励配额：只跟章号有关，跟产量无关——新章节零标定，产量再膨胀也刷不出更多。 */
export function ppQuota(chapter) {
  const ch = Math.max(1, parseInt(String(chapter || '1'), 10) || 1);
  return 8 + 4 * ch;
}
export function esQuota(chapter) {
  const ch = Math.max(1, parseInt(String(chapter || '1'), 10) || 1);
  return 6 + 3 * ch;
}

/** 本章已发放的 PP / ES（state 侧维护，换章清零）。 */
export function ppAwarded(s) {
  return Math.max(0, Math.floor(Number(s && s.chPpAwarded) || 0));
}
export function esAwarded(s) {
  return Math.max(0, Math.floor(Number(s && s.chEsAwarded) || 0));
}
export function ppQuotaLeft(s, chapter) {
  return Math.max(0, ppQuota(chapter) - ppAwarded(s));
}
export function esQuotaLeft(s, chapter) {
  return Math.max(0, esQuota(chapter) - esAwarded(s));
}

/** 本章已计奖的晋升次数（state 侧维护，换章清零）。 */
export function chapterRewardCount(s) {
  return Math.max(0, Math.floor(Number(s && s.chPrestigeCount) || 0));
}

/** 本章奖励预算是否已耗尽（第 13 次起）。 */
export function rewardBudgetSpent(s) {
  return chapterRewardCount(s) >= CHAPTER_REWARD_COUNT;
}

/** 供 UI 展示：本章还剩几次全额奖励。 */
export function rewardBudgetLeft(s) {
  return Math.max(0, CHAPTER_REWARD_COUNT - chapterRewardCount(s));
}
