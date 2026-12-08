// 5.3 建造队列帧推进：把 dt 换成游戏天，驱动所有模块的队列。
// 模块通过 registerQueueHandler(kind, fn) 注册「完成时生效」的回调；
// 入队只负责扣费 + 记录 days，效果统一在完成回调里应用。
import { S, save } from '../state.js';
import { GAME_SECONDS_PER_DAY } from '../data/chapterRhythm.js';
import { tickQueues } from './purchaseQueue.js';

const handlers = new Map();

export function registerQueueHandler(kind, fn) {
  if (typeof fn === 'function') handlers.set(kind, fn);
}

export function unregisterQueueHandler(kind) {
  handlers.delete(kind);
}

export function tickPurchaseQueues(dt) {
  const gameDays = Math.max(0, Number(dt) || 0) / GAME_SECONDS_PER_DAY;
  if (!(gameDays > 0)) return [];
  const done = tickQueues(S, gameDays, (item) => {
    const kind = item.payload?.kind;
    const fn = kind ? handlers.get(kind) : null;
    if (fn) return fn(item, S) !== false;
    return true;
  });
  if (done.length) save(S);
  return done;
}
