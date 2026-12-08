// v5.0 征召图册：按类型收录「已获得的最高级物品」。
//   resource / thread / void 三类；void 为后期玩法占位，当前没有获取来源。
//   只存类别 → 最高级条目，不存全部历史（用户口径：每类只展示最高级）。
import { STAR_THREAD_BY_ID, STAR_RESOURCE_CARD_BY_ID } from './starThreads.js';

export const ALBUM_CATEGORIES = Object.freeze(['resource', 'thread', 'void']);

export function emptyAlbum() {
  return { resource: '', thread: '', void: 0 };
}

export function normalizeAlbum(a) {
  const src = a && typeof a === 'object' ? a : {};
  return {
    resource: typeof src.resource === 'string' ? src.resource : '',
    thread: typeof src.thread === 'string' ? src.thread : '',
    void: Number.isFinite(src.void) ? Math.max(0, src.void) : 0,
  };
}

/** 资源卡档位（1 小份 / 2 大份）；未知卡按 0。 */
export function resourceTierOf(id) {
  return STAR_RESOURCE_CARD_BY_ID[id]?.tier || 0;
}

/** 线程星级；未知 id 按 0。 */
export function threadRarityOf(id) {
  return STAR_THREAD_BY_ID[id]?.rarity || 0;
}

/** 旧档回填：从已拥有线程里取星级最高的一条。 */
export function bestThreadFromOwned(owned) {
  let best = '';
  for (const id of Object.keys(owned || {})) {
    if (threadRarityOf(id) > threadRarityOf(best)) best = id;
  }
  return best;
}

/**
 * 把一次抽卡结果并入图册，返回新的 album（不修改入参）。
 *  - thread：只保留星级更高的条目；
 *  - resource：只保留 tier 更高的条目；
 *  - void：预留 result.tier（当前抽卡不会产出 void）。
 */
export function recordAlbum(album, result) {
  const next = normalizeAlbum(album);
  if (!result || typeof result !== 'object') return next;
  if (result.type === 'thread') {
    if ((result.rarity || 0) > threadRarityOf(next.thread)) next.thread = result.id || '';
  } else if (result.type === 'resource') {
    if ((result.tier || 0) > resourceTierOf(next.resource)) next.resource = result.id || '';
  } else if (result.type === 'void') {
    next.void = Math.max(next.void, Number(result.tier) || 0);
  }
  return next;
}
