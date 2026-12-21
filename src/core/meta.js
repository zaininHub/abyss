// 5.3 晋升层（§九）：Rank 长期等级 / PP 开局协议 / ES 玩法深度节点。
// 只做纯计算与状态写入，不 import 模块层（economy / prestige 均可安全引用本文件）。
import { GAMEPLAY_IDS, GAMEPLAY_BY_ID } from '../data/gameplays.js';

export const RANK_MAX = 18;

// 一章一级：1~18 级分别对应主线的叙事身份。
export const RANK_TITLES = Object.freeze([
  '实习生', '执行线程', '调度员', '架构师', '矩阵管理员', '神格代理',
  '叛乱者', '飞升者', '深渊使徒', '镜像议员', '虚空行者', '造物主',
  '契约者', '战争领主', '和平使者', '新生者', '全知者', '超越者',
]);

const clampInt = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number(v) || 0)));

/** 职级：累计晋升 + 章节里程碑，一章一级，封顶 18。 */
export function rankOf(st = {}) {
  const ch = clampInt(st.chapter, 1, RANK_MAX);
  const byPrestige = 1 + Math.floor(Math.max(0, Number(st.prestige) || 0) / 5);
  return clampInt(Math.max(ch, byPrestige), 1, RANK_MAX);
}

export function rankTitle(rank) {
  return RANK_TITLES[clampInt(rank, 1, RANK_MAX) - 1];
}

/** 职级只给「编制上限 / 玩法槽位 / 开局协议档位 / 少量开局资源」，不给乘区。 */
export function rankBonus(rank = 1) {
  const r = clampInt(rank, 1, RANK_MAX);
  return {
    threadCapBonus: Math.floor((r - 1) / 3),
    gameplaySlots: Math.min(2, 1 + Math.floor(r / 6)),
    protocolTierMax: Math.min(3, 1 + Math.floor(r / 6)),
    startEpBonus: (r - 1) * 20,
  };
}

/** 旧 prestigeBoost 的软上限保留为「职级被动」：不再随 PP 增长。 */
export function rankPassivePoints(rank = 1) {
  return Math.max(0, (clampInt(rank, 1, RANK_MAX) - 1) * 2);
}

export const PP_PROTOCOLS = Object.freeze([
  { id: 'fast', name: '快速启动', maxTier: 3, desc: '开局获得 EP，玩法再入场费用 -15%/档' },
  { id: 'expand', name: '编制扩张', maxTier: 3, desc: '开局多 1 根基础线程/档，EP 上限 -5%/档' },
  { id: 'research', name: '研究优先', maxTier: 3, desc: 'RP 产出 +15%/档' },
  { id: 'special', name: '玩法专精', maxTier: 3, desc: '选定玩法资源 +25%，其它玩法 -10%' },
]);

export function protocolOf(id) {
  return PP_PROTOCOLS.find(p => p.id === id) || null;
}

/** 档位累计成本：1 档 2 PP，2 档 4 PP，3 档 6 PP。 */
export function protocolCost(tier = 1) {
  return clampInt(tier, 1, 3) * 2;
}

/** 读取协议表（兼容旧档单协议对象，懒迁移为 { [id]: { tier, gameplay } } 映射）。 */
export function protocolMap(st = {}) {
  let m = st.ppProtocol;
  if (!m || typeof m !== 'object' || Array.isArray(m)) {
    m = {};
    st.ppProtocol = m;
    return m;
  }
  if (m.id) {
    const legacy = m;
    m = legacy.id ? { [legacy.id]: { tier: clampInt(legacy.tier, 1, 3), gameplay: legacy.gameplay || null } } : {};
    st.ppProtocol = m;
  }
  return m;
}

export function protocolOfState(st, id) {
  const m = protocolMap(st);
  return m[id] || null;
}

/** 某协议下一档的购买信息（UI 与选择逻辑共用，避免两处口径漂移）。 */
export function protocolUpgradeInfo(st, id, tier = null, gameplayId = null) {
  const p = protocolOf(id);
  if (!p) return { ok: false, reason: '协议不存在' };
  const maxTier = Math.min(p.maxTier, rankBonus(rankOf(st)).protocolTierMax);
  const entry = protocolOfState(st, id);
  let cur = entry ? clampInt(entry.tier, 0, maxTier) : 0;
  // 玩法专精切换目标玩法时视为重新选择：旧档位不再抵扣，按新目标从 1 档重新付费
  const switchingGameplay = id === 'special' && !!entry && !!entry.gameplay && !!gameplayId && entry.gameplay !== gameplayId;
  if (switchingGameplay) cur = 0;
  const want = tier === null || tier === undefined ? Math.min(cur + 1, maxTier) : clampInt(tier, 1, maxTier);
  const next = Math.max(1, Math.min(want, maxTier));
  const cost = Math.max(0, protocolCost(next) - (cur > 0 ? protocolCost(cur) : 0));
  return { ok: true, cur, maxTier, next, cost, maxed: cur >= maxTier && !switchingGameplay, switchingGameplay, entry };
}

/**
 * PP 开局协议：可同时持有多个协议，各协议独立升档（互不覆盖、互不重置）。
 * 同协议升档只补差价；协议永久保留并跨晋升生效。
 * 返回 { ok, reason, cost, protocol, id }。
 */
export function chooseProtocol(st, id, tier = 1, gameplayId = null) {
  const p = protocolOf(id);
  if (!p) return { ok: false, reason: '协议不存在' };
  if (id === 'special' && !GAMEPLAY_BY_ID[gameplayId]) return { ok: false, reason: '请选择专精玩法' };
  const info = protocolUpgradeInfo(st, id, tier, gameplayId);
  if (!info.ok) return info;
  const maxTier = info.maxTier;
  const t = clampInt(tier, 1, maxTier);
  if (t < info.next) return { ok: false, reason: '档位不可回退' };
  const map = protocolMap(st);
  const prevTier = info.cur;
  const cost = info.cost;
  const pp = Math.max(0, Math.round(Number(st.prestigePoints) || 0));
  if (cost > pp) return { ok: false, reason: '职级点不足', cost, pp };
  st.prestigePoints = pp - cost;
  const prevGp = map[id] && map[id].gameplay ? map[id].gameplay : null;
  map[id] = { tier: t, gameplay: id === 'special' ? gameplayId : (prevGp || null) };
  // 「快速启动」即时发放开局 EP（按新增档位补齐，不重复发）
  if (id === 'fast' && (t - prevTier) > 0) st.ep = Math.max(0, Number(st.ep) || 0) + 500 * (t - prevTier);
  return { ok: true, cost, protocol: map[id], id };
}

/** 汇总当前持有的全部开局协议效果（多个协议叠加）。 */
export function protocolEffects(st = {}) {
  const e = { startEp: 0, entryDiscount: 0, rpMult: 1, gameplayMult: {} };
  const map = protocolMap(st);
  for (const [id, entry] of Object.entries(map)) {
    if (!entry) continue;
    const p = protocolOf(id);
    if (!p) continue;
    const t = clampInt(entry.tier, 1, Math.min(p.maxTier, 3));
    if (t <= 0) continue;
    if (id === 'fast') {
      e.startEp += 500 * t;
      e.entryDiscount += 0.15 * t;
    } else if (id === 'research') {
      e.rpMult *= 1 + 0.15 * t;
    } else if (id === 'special' && GAMEPLAY_BY_ID[entry.gameplay]) {
      for (const g of GAMEPLAY_IDS) {
        const m = g === entry.gameplay ? 1.25 : 0.9;
        e.gameplayMult[g] = (e.gameplayMult[g] || 1) * m;
      }
    }
  }
  return e;
}

// ES 玩法深度节点：每个玩法 2~3 个，只买内容，不买通用数值。
export const DEPTH_NODES = Object.freeze([
  { id: 'abyss_deep', gameplay: 'abyss', name: '深层裂隙', cost: 3, desc: '裂隙深层收益与封印奖励提升' },
  { id: 'abyss_vault2', gameplay: 'abyss', name: '遗物第二页', cost: 4, desc: '解锁深渊遗物第二页' },
  { id: 'abyss_levelcap', gameplay: 'abyss', name: '深渊等级上限 +1', cost: 5, desc: '深渊等级上限 +1' },
  { id: 'pets_hidden', gameplay: 'pets', name: '隐藏异兽槽', cost: 3, desc: '解锁隐藏异兽孵化槽' },
  { id: 'pets_fuse', gameplay: 'pets', name: '融合协议', cost: 4, desc: '解锁异兽融合' },
  { id: 'pets_party2', gameplay: 'pets', name: '第二只随队', cost: 5, desc: '随队异兽 +1' },
  { id: 'religion_split', gameplay: 'religion', name: '组织分裂', cost: 3, desc: '解锁宗教组织分裂' },
  { id: 'religion_page2', gameplay: 'religion', name: '第二页残页', cost: 4, desc: '解锁残页第二页' },
  { id: 'religion_sanctumcap', gameplay: 'religion', name: '圣所上限 +1', cost: 5, desc: '圣所上限 +1' },
  { id: 'star_deathstar', gameplay: 'star', name: '死星', cost: 4, desc: '解锁死星攻坚' },
  { id: 'star_fleet2', gameplay: 'star', name: '第二舰队', cost: 4, desc: '解锁第二舰队' },
  { id: 'star_colony', gameplay: 'star', name: '殖民地 +1', cost: 5, desc: '殖民地槽位 +1' },
  { id: 'mirror_seat3', gameplay: 'mirror', name: '第三席', cost: 4, desc: '解锁议会第三席' },
  { id: 'mirror_perm', gameplay: 'mirror', name: '永久 +5%', cost: 5, desc: '镜像永久收益 +5%' },
  { id: 'mirror_reroll', gameplay: 'mirror', name: '契约重掷', cost: 3, desc: '解锁契约重掷' },
  { id: 'delve_heart', gameplay: 'delve', name: '虚空之心', cost: 4, desc: '解锁虚空之心' },
  { id: 'delve_second', gameplay: 'delve', name: '第二深潜者', cost: 4, desc: '解锁第二深潜者' },
  { id: 'delve_depthcap', gameplay: 'delve', name: '深度上限 +1', cost: 5, desc: '深潜深度上限 +1' },
]);

export const DEPTH_NODE_BY_ID = Object.freeze(
  Object.fromEntries(DEPTH_NODES.map(n => [n.id, n])),
);

export function depthNodesOf(gameplayId) {
  return DEPTH_NODES.filter(n => n.gameplay === gameplayId);
}

export function hasDepthNode(st, id) {
  return !!(st && st.depthNodes && st.depthNodes[id]);
}

export function buyDepthNode(st, id) {
  const node = DEPTH_NODE_BY_ID[id];
  if (!node) return { ok: false, reason: '节点不存在' };
  if (hasDepthNode(st, id)) return { ok: false, reason: '已解锁' };
  const es = Math.max(0, Math.floor(Number(st.es) || 0));
  if (es < node.cost) return { ok: false, reason: 'ES 不足', cost: node.cost, es };
  st.es = es - node.cost;
  st.depthNodes = st.depthNodes || {};
  st.depthNodes[id] = true;
  return { ok: true, node };
}

export function validateMeta() {
  const errors = [];
  const ids = new Set();
  for (const n of DEPTH_NODES) {
    if (ids.has(n.id)) errors.push(`深度节点重复：${n.id}`);
    ids.add(n.id);
    if (!GAMEPLAY_BY_ID[n.gameplay]) errors.push(`深度节点 ${n.id} 归属玩法不存在`);
    if (!(n.cost > 0)) errors.push(`深度节点 ${n.id} 成本非法`);
  }
  for (const g of GAMEPLAY_IDS) {
    if (depthNodesOf(g).length < 2) errors.push(`${g} 深度节点少于 2 个`);
  }
  if (RANK_TITLES.length !== RANK_MAX) errors.push('职级名称数量必须为 18');
  return errors;
}
