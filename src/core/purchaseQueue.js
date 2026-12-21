// 5.3 建造队列：所有购买/建造按「游戏天」推进，禁止瞬时连升。
// 纯逻辑，不依赖 S / DOM；调用方负责入队时扣费、完成时应用效果。
// 状态挂在 S._purchaseQueues，形状：
//   { [gameplayId]: { size: 1, items: [{ id, itemId, days, remaining, payload }] } }

export const MIN_PURCHASE_DAYS = 0.1;
export const DEFAULT_MAX_PURCHASE_DAYS = 3;
export const DEFAULT_QUEUE_SIZE = 1;
export const MAX_QUEUE_SIZE = 3;

/** 单次购买耗时：base × growth^level，钳在 [0.1, capDays]。 */
export function purchaseDays({ baseDays = 0.5, growth = 1.35, level = 0, capDays = DEFAULT_MAX_PURCHASE_DAYS } = {}) {
  const raw = baseDays * Math.pow(growth, Math.max(0, level));
  const max = Math.max(MIN_PURCHASE_DAYS, capDays);
  return Math.min(max, Math.max(MIN_PURCHASE_DAYS, raw));
}

export function clampDays(days, capDays = DEFAULT_MAX_PURCHASE_DAYS) {
  const n = Number(days);
  if (!Number.isFinite(n)) return MIN_PURCHASE_DAYS;
  return Math.min(Math.max(MIN_PURCHASE_DAYS, n), Math.max(MIN_PURCHASE_DAYS, capDays));
}

export function queueFor(S, gameplayId, size = DEFAULT_QUEUE_SIZE) {
  if (!S._purchaseQueues) S._purchaseQueues = {};
  const slot = S._purchaseQueues[gameplayId] || (S._purchaseQueues[gameplayId] = { size: DEFAULT_QUEUE_SIZE, items: [] });
  slot.size = Math.min(MAX_QUEUE_SIZE, Math.max(1, Number(size) || DEFAULT_QUEUE_SIZE));
  if (!Array.isArray(slot.items)) slot.items = [];
  return slot;
}

export function canEnqueue(S, gameplayId, size = DEFAULT_QUEUE_SIZE) {
  const q = queueFor(S, gameplayId, size);
  return q.items.length < q.size;
}

export function pendingDays(S, gameplayId) {
  const q = queueFor(S, gameplayId);
  return q.items.reduce((sum, it) => sum + Math.max(0, it.remaining), 0);
}

/**
 * 入队。调用方必须先扣费；这里只记录耗时与完成后要执行的数据。
 * item: { id, itemId, days, payload }
 */
export function enqueue(S, gameplayId, item, { size = DEFAULT_QUEUE_SIZE } = {}) {
  const q = queueFor(S, gameplayId, size);
  if (q.items.length >= q.size) return { ok: false, reason: '队列已满' };
  const days = clampDays(item.days);
  q.items.push({
    id: item.id || `${gameplayId}:${item.itemId}:${Date.now()}`,
    itemId: item.itemId,
    days,
    remaining: days,
    payload: item.payload ?? null,
  });
  return { ok: true, days, queue: { size: q.size, length: q.items.length } };
}

/**
 * 推进游戏天：只有队首在施工；完成后依次结算余下天数。
 * onComplete(item) 返回 false 可阻止移除（例如资源不足），该队列就此暂停。
 */
export function tickQueues(S, gameDays, onComplete) {
  const completed = [];
  if (!(gameDays > 0)) return completed;
  for (const [gameplayId, q] of Object.entries(S._purchaseQueues || {})) {
    let left = gameDays;
    while (left > 0 && q.items.length) {
      const head = q.items[0];
      if (head.remaining > left) {
        head.remaining -= left;
        left = 0;
        break;
      }
      left -= head.remaining;
      head.remaining = 0;
      const ok = onComplete ? onComplete(head, gameplayId) !== false : true;
      if (!ok) break;
      q.items.shift();
      completed.push({ gameplayId, ...head });
    }
  }
  return completed;
}

export function clearQueues(S) {
  for (const q of Object.values(S._purchaseQueues || {})) q.items = [];
}

export function queueSummary(S, gameplayId) {
  const q = queueFor(S, gameplayId);
  return {
    size: q.size,
    length: q.items.length,
    etaDays: pendingDays(S, gameplayId),
    head: q.items[0] || null,
  };
}
