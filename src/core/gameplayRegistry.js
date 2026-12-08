// 5.3 玩法注册表：统一入口/再入场、保留清单、主/子资源查询。
// 不重写现有玩法逻辑，只做声明层收口。
import { GAMEPLAYS, GAMEPLAY_BY_ID, primaryOf, subResourcesOf } from '../data/gameplays.js';
import { cpsSoftCapOf, GAME_SECONDS_PER_DAY } from '../data/chapterRhythm.js';

export { GAMEPLAYS, GAMEPLAY_BY_ID, primaryOf, subResourcesOf };

export function listGameplays() {
  return GAMEPLAYS.slice();
}

export function gameplayOf(id) {
  return GAMEPLAY_BY_ID[id] || null;
}

/** 再入场「基础达标」：约本章 0.5 个游戏天的 EP 产量。 */
export function needRunEarnedOf(gameplayId, chapter) {
  const g = gameplayOf(gameplayId);
  if (!g?.entry) return 0;
  return cpsSoftCapOf(chapter) * GAME_SECONDS_PER_DAY * (g.entry.needRunEarnedRatio || 0.5);
}

/**
 * 统一再入场判定：
 *   mode='earned'  本局累计 EP 达标
 *   mode='pay'     支付 EP/RP
 *   mode='memory'  记忆锚点抵扣（最多 60%）
 * 返回 { ok, mode, need, cost, reason }
 */
export function entryState({ gameplayId, chapter, runEarned = 0, memoryRatio = 0, resources = {} }) {
  const g = gameplayOf(gameplayId);
  if (!g) return { ok: false, reason: '玩法不存在' };
  if (g.shell === 'permanent') return { ok: true, mode: 'permanent', need: 0, cost: {}, reason: '' };
  if (Number(chapter) < g.chapter) return { ok: false, reason: '本章未开放' };
  const need = needRunEarnedOf(gameplayId, chapter);
  const discount = Math.min(0.6, Math.max(0, Number(memoryRatio) || 0));
  const needAfterMemory = need * (1 - discount);
  if (runEarned >= needAfterMemory) return { ok: true, mode: discount > 0 ? 'memory' : 'earned', need: needAfterMemory, cost: {}, reason: '' };
  const cost = { ep: needAfterMemory * 0.01, rp: needAfterMemory * 0.001 };
  const canPay = (resources.ep || 0) >= cost.ep && (resources.rp || 0) >= cost.rp;
  if (canPay) return { ok: true, mode: 'pay', need: needAfterMemory, cost, reason: '' };
  return { ok: false, mode: 'pay', need: needAfterMemory, cost, reason: '资源不足' };
}

export function resetCurrencyKeys(gameplayId) {
  return gameplayOf(gameplayId)?.reset || [];
}

export function retainKeys(gameplayId) {
  return gameplayOf(gameplayId)?.retain || [];
}
