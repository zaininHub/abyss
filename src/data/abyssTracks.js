// v5.2.2：深渊长线升级的「按类递进揭示 + 逐项游戏天工期」数据真源。
//
// 用户口径（12-11）：裂隙强化与遗物不要一次性解锁，「一类一类触发」；
//   但「每个单独的升级项消耗游戏天，而不是一组消耗」——所以类是**可见性**边界，
//   工期是**逐项**的：每个升级项各自 startTimed，各自到点生效，组内不共享计时。
//
// 揭示规则完全由「已生效的等级」推导，不额外存解锁进度字段：
//   当前可见到第 K 类 = 已购等级所在的最大类索引 + 1（封顶）。
//   这样旧档已有高级项时自动对齐、工期未到点不会提前揭示下一类，且天然幂等。
import { S } from '../state.js';
import { startTimed, timedDone, timedPct, timedRemainDays } from '../core/timed.js';

export const ABYSS_TRACKS = Object.freeze({
  rift: Object.freeze({
    groups: Object.freeze([
      Object.freeze(['sentinel', 'lens', 'charm']),                              // 观测
      Object.freeze(['auto_seal', 'auto_embrace', 'auto_descent', 'auto_purify']), // 自动化
      Object.freeze(['echo', 'voidheart']),                                     // 虚空
      Object.freeze(['wellspring', 'gaze']),                                    // 余烬
    ]),
    baseDays: 1.0, perLvDays: 0.5,
  }),
  relic: Object.freeze({
    groups: Object.freeze([
      Object.freeze(['tome', 'prayer']),      // 基础
      Object.freeze(['compass', 'eye']),      // 研究
      Object.freeze(['tentacle', 'brand']),   // 深层
    ]),
    baseDays: 1.5, perLvDays: 0.5,
  }),
});

/** 单个升级项的工期（游戏天，精确一位小数）。 */
export function workDays(track, lv) {
  const t = ABYSS_TRACKS[track];
  if (!t) return 0;
  return Math.round((t.baseDays + t.perLvDays * Math.max(0, Number(lv) || 0)) * 10) / 10;
}

export function groupIndexOf(track, id) {
  const gs = ABYSS_TRACKS[track] ? ABYSS_TRACKS[track].groups : [];
  return gs.findIndex(g => g.includes(id));
}

/** 当前可见到第几类（0 = 只显示第一类）。 */
export function visibleGroup(track, st = S) {
  const cfg = ABYSS_TRACKS[track];
  if (!cfg) return 0;
  const lvMap = track === 'rift' ? (st.riftUpgrades || {}) : (st.relics || {});
  let maxIdx = -1;
  for (let i = 0; i < cfg.groups.length; i++) {
    if (cfg.groups[i].some(id => (Number(lvMap[id]) || 0) > 0)) maxIdx = i;
  }
  return Math.min(cfg.groups.length - 1, maxIdx + 1);
}

/** 当前可见的全部升级项 id。 */
export function visibleItems(track, st = S) {
  const cfg = ABYSS_TRACKS[track];
  if (!cfg) return [];
  const out = [];
  for (let i = 0; i <= visibleGroup(track, st); i++) out.push(...cfg.groups[i]);
  return out;
}

export function isVisible(track, id, st = S) {
  return visibleItems(track, st).includes(id);
}

// ---- 逐项工期（状态放在 S.abyssWork，纯查询/建账放在 data 层避免模块环） ----

/** 幂等建账：旧档没有 abyssWork 时补空容器，不静默造工期。 */
export function ensureWork(st = S) {
  if (!st.abyssWork || typeof st.abyssWork !== 'object') st.abyssWork = {};
  for (const track of Object.keys(ABYSS_TRACKS)) {
    if (!st.abyssWork[track] || typeof st.abyssWork[track] !== 'object') st.abyssWork[track] = {};
  }
  return st.abyssWork;
}

export function workRec(track, id, st = S) {
  return ensureWork(st)[track][id] || null;
}

/** active = 已付款等待中；done = 待帧系统结算。 */
export function workState(track, id, st = S) {
  const rec = workRec(track, id, st);
  if (!rec) return { active: false, done: false, pct: 0, remain: 0, rec: null };
  const done = timedDone(rec, st);
  return { active: !done, done, pct: timedPct(rec, st), remain: timedRemainDays(rec, st), rec };
}

/** 付款成功后起工期（资源扣费由购买函数负责）。 */
export function beginWork(track, id, lv, st = S) {
  const w = ensureWork(st);
  const rec = startTimed(st, workDays(track, lv));
  w[track][id] = rec;
  return rec;
}
