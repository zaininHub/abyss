// 5.3 统一购买出口（纯逻辑）：渲染、点击、测试共用同一份判定结果。
// 各玩法只需提供「成本 / 已持有 / 上限 / 前置 / 队列状态 / 游戏天」，不再各写一套 if。
import { purchaseDays, queueSummary } from './purchaseQueue.js';

export const BUY_REASON = Object.freeze({
  OK: '',
  NO_RESOURCE: '资源不足',
  LOCKED: '前置未解锁',
  CHAPTER: '本章未开放',
  CAPPED: '已满级',
  QUEUE_FULL: '队列已满',
});

export function canAfford(balance, cost) {
  for (const [res, need] of Object.entries(cost || {})) {
    if ((balance?.[res] || 0) < need) return false;
  }
  return true;
}

export function deductCost(balance, cost) {
  if (!canAfford(balance, cost)) return false;
  for (const [res, need] of Object.entries(cost || {})) balance[res] = (balance[res] || 0) - need;
  return true;
}

/**
 * 统一的购买判定。
 * opts: {
 *   balance, cost, owned, maxLevel, days, chapter, needChapter,
 *   unlocked = true, queue = { size, length } | null, maxDays
 * }
 */
export function purchaseState(opts = {}) {
  const {
    balance, cost = {}, owned = 0, maxLevel = Infinity,
    days, chapter, needChapter, unlocked = true, maxDays,
  } = opts;
  const capped = owned >= maxLevel;
  const queue = opts.queue || null;
  const dayCost = purchaseDays({ baseDays: days?.baseDays ?? 0.5, growth: days?.growth ?? 1.35, level: owned, capDays: maxDays ?? days?.capDays });
  let reason = BUY_REASON.OK;
  if (needChapter != null && Number(chapter) < Number(needChapter)) reason = BUY_REASON.CHAPTER;
  else if (!unlocked) reason = BUY_REASON.LOCKED;
  else if (capped) reason = BUY_REASON.CAPPED;
  else if (queue && queue.length >= queue.size) reason = BUY_REASON.QUEUE_FULL;
  else if (!canAfford(balance, cost)) reason = BUY_REASON.NO_RESOURCE;
  return {
    ok: reason === BUY_REASON.OK,
    reason,
    cost,
    owned,
    capped,
    days: dayCost,
    queue,
  };
}

/** 点击入口：校验 → 扣费 → 入队（队列在调用方持有）。 */
export { queueSummary };
