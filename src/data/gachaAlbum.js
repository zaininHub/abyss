// v5.0 征召图册：按「物品」收录最高级。
//   resources: { itemKey: cardId } 每个资源物品只保留已获得的最高档卡
//   threads:   { threadId: true }  已获得的线程物品（每只线程独立一项）
//   void:      number              虚空等级（后期玩法占位，当前无来源）
import { STAR_THREAD_BY_ID, STAR_RESOURCE_CARD_BY_ID } from './starThreads.js';

export const ALBUM_CATEGORIES = Object.freeze(['resource', 'thread', 'void']);

export function emptyAlbum() {
  return { resources: {}, threads: {}, void: 0 };
}

export function normalizeAlbum(a) {
  const src = a && typeof a === 'object' ? a : {};
  const out = emptyAlbum();
  if (src.resources && typeof src.resources === 'object') {
    for (const [k, v] of Object.entries(src.resources)) {
      if (typeof v === 'string' && STAR_RESOURCE_CARD_BY_ID[v]) out.resources[k] = v;
    }
  }
  if (src.threads && typeof src.threads === 'object') {
    for (const [k, v] of Object.entries(src.threads)) {
      if (v && STAR_THREAD_BY_ID[k]) out.threads[k] = true;
    }
  }
  // 旧档（v5.0 初期单条字段）：resource / thread → 新结构
  if (!Object.keys(out.resources).length && typeof src.resource === 'string' && src.resource) {
    const c = STAR_RESOURCE_CARD_BY_ID[src.resource];
    if (c) out.resources[c.item || c.id] = src.resource;
  }
  if (!Object.keys(out.threads).length && typeof src.thread === 'string' && src.thread) {
    if (STAR_THREAD_BY_ID[src.thread]) out.threads[src.thread] = true;
  }
  out.void = Number.isFinite(src.void) ? Math.max(0, src.void) : 0;
  return out;
}

/** 资源卡档位（1 小份 / 2 大份）；未知卡按 0。 */
export function resourceTierOf(id) {
  return STAR_RESOURCE_CARD_BY_ID[id]?.tier || 0;
}

/** 线程星级；未知 id 按 0。 */
export function threadRarityOf(id) {
  return STAR_THREAD_BY_ID[id]?.rarity || 0;
}

/**
 * 把一次抽卡结果并入图册，返回新的 album（不修改入参）。
 *  - thread：按线程 id 收录（每只线程一项）；
 *  - resource：按物品聚合，只保留 tier 更高的卡；
 *  - void：预留 result.tier。
 */
export function recordAlbum(album, result) {
  const next = normalizeAlbum(album);
  if (!result || typeof result !== 'object') return next;
  if (result.type === 'thread') {
    if (STAR_THREAD_BY_ID[result.id]) next.threads[result.id] = true;
  } else if (result.type === 'resource') {
    const c = STAR_RESOURCE_CARD_BY_ID[result.id];
    if (c) {
      const key = c.item || c.id;
      const prev = STAR_RESOURCE_CARD_BY_ID[next.resources[key]];
      if (!prev || (c.tier || 0) > (prev.tier || 0)) next.resources[key] = result.id;
    }
  } else if (result.type === 'void') {
    next.void = Math.max(next.void, Number(result.tier) || 0);
  }
  return next;
}
