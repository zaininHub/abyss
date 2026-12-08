// 5.3 晋升奖励（§3.6.2 / §九）：记忆碎片折算、拾取记忆、再入场折扣。
// 纯函数 + 显式状态入参，不 import 模块层，避免循环依赖。
import { MS_PER_DAY } from '../core/time.js';

export const MEMORY_SHARD_CAP = 12;

/** 记忆碎片 = min(12, 2 × 本局完成玩法高潮数 + floor(保留玩法设施总等级 / 10))。 */
export function memoryShardsOf({ climaxes = 0, facilityLevels = 0 } = {}) {
  const c = Math.max(0, Math.floor(Number(climaxes) || 0));
  const f = Math.max(0, Math.floor(Number(facilityLevels) || 0));
  return Math.min(MEMORY_SHARD_CAP, 2 * c + Math.floor(f / 10));
}

// 玩法高潮判定：只看「本局是否走到该玩法的核心里程碑」，不看货币余额。
const CLIMAX_CHECKS = [
  st => (st.riftsSealed || 0) > 0,                                  // 深渊：首次封印裂隙
  st => Object.keys(st.pets || {}).length > 0,                       // 异兽：第一只孵化
  st => !!(st.religion && st.religion.unlocked),                     // 宗教：信仰唤醒
  st => (st.expeditionsDone || 0) > 0,                               // 星际：首次远征
  st => !!((st.mirrorRun && st.mirrorRun.council) || (st.mirror && st.mirror.merit > 0)), // 镜像：首份契约/议席
  st => !!((st.delve && st.delve.depth) > 0),                        // 深潜：首轮深潜
];

export function climaxCountOf(st = {}) {
  return CLIMAX_CHECKS.reduce((n, fn) => n + (fn(st) ? 1 : 0), 0);
}

function sumLevels(obj) {
  let n = 0;
  for (const v of Object.values(obj || {})) {
    if (typeof v === 'number' && Number.isFinite(v)) n += Math.max(0, v);
  }
  return n;
}

/** 跨晋升保留的玩法设施总等级（用于记忆碎片折算）。 */
export function retainedFacilityLevels(st = {}) {
  let n = 0;
  n += Object.values(st.colonies || {}).filter(Boolean).length;
  const rel = st.religion || {};
  n += ['temple', 'vault', 'sanctum', 'sealLv', 'page'].reduce((s, k) => s + Math.max(0, Number(rel[k]) || 0), 0);
  n += Object.keys(st.secretSanctums || {}).length;
  n += sumLevels(st.delve && st.delve.up);
  n += sumLevels(st.riftUpgrades);
  n += sumLevels(st.mirror && st.mirror.techs);
  n += Math.max(0, Number(st.riftsSealed) || 0);
  n += Math.max(0, Number(st.riftLevelTech) || 0);
  for (const p of Object.values(st.pets || {})) n += Math.max(0, Number(p && p.lv) || 0);
  return n;
}

export function shardsFromRun(st = {}) {
  return memoryShardsOf({ climaxes: climaxCountOf(st), facilityLevels: retainedFacilityLevels(st) });
}

export const PICK_MEMORY = Object.freeze({
  windowDays: 3,          // 晋升后开放 3 个游戏天
  costPerPick: 2,         // 每次拾取消耗 2 枚碎片
  daysPerPick: 0.5,       // 每次拾取消耗 0.5 游戏天
  maxPicks: 3,            // 每次晋升最多拾取 3 次
  fallbackPpPerShard: 2,  // 窗口结束未拾取，每枚按 2 PP 结算
});

export const MEMORY_CHOICES = Object.freeze([
  { id: 'anchor', name: '进度锚点', desc: '指定玩法再入场门槛 -40%' },
  { id: 'throughput', name: '转化槽', desc: '指定玩法本局 +1 转化槽' },
  { id: 'starter', name: '启动包', desc: '获得该玩法主资源：本章 capSoft 的 10%' },
  { id: 'path', name: '路径记忆', desc: '指定大世界模块下局解锁提前 1 个游戏天' },
]);

export function memoryChoiceOf(id) {
  return MEMORY_CHOICES.find(c => c.id === id) || null;
}

/** 本局已过的游戏天（runStartedAt 为本局基准）。 */
export function runGameDay(st = {}, now = Date.now()) {
  const base = Number(st.runStartedAt) || 0;
  if (!(base > 0)) return 0;
  return Math.max(0, (now - base) / MS_PER_DAY);
}

/** 晋升后开启拾取记忆窗口（随机 3 个残片，每天刷新由 UI 层读取同一池）。 */
export function openMemoryPick(st, rand = Math.random) {
  if (!st) return;
  const pool = MEMORY_CHOICES.slice();
  const choices = [];
  while (pool.length && choices.length < 3) {
    choices.push(pool.splice(Math.floor(rand() * pool.length), 1)[0].id);
  }
  st.memoryPick = {
    openedAt: Number(st.runStartedAt) || Date.now(),
    picks: [],
    choices,
    settled: false,
  };
}

export function memoryPickActive(st, now = Date.now()) {
  const mp = st && st.memoryPick;
  if (!mp || mp.settled) return false;
  const base = Number(mp.openedAt) || 0;
  if (!(base > 0)) return false;
  return (now - base) / MS_PER_DAY <= PICK_MEMORY.windowDays;
}

/**
 * 拾取一次记忆。返回 { ok, reason, shardLeft }。
 * choiceId ∈ MEMORY_CHOICES；gameplayId 仅对 anchor/throughput/starter 必填。
 */
export function pickMemory(st, choiceId, gameplayId = null) {
  const mp = st && st.memoryPick;
  const choice = memoryChoiceOf(choiceId);
  if (!mp || mp.settled) return { ok: false, reason: '拾取窗口未开启' };
  if (!choice) return { ok: false, reason: '未知的记忆残片' };
  if (mp.picks.length >= PICK_MEMORY.maxPicks) return { ok: false, reason: '本次晋升拾取次数已用尽' };
  const shards = Math.max(0, Math.floor(Number(st.memoryShards) || 0));
  if (shards < PICK_MEMORY.costPerPick) return { ok: false, reason: '记忆碎片不足' };
  st.memoryShards = shards - PICK_MEMORY.costPerPick;
  mp.picks.push({ choice: choiceId, gameplay: gameplayId || null });
  return { ok: true, shardLeft: st.memoryShards };
}

/** 窗口结束结算：未拾取的碎片按每枚 2 PP 折算，不浪费。 */
export function settleMemoryPick(st) {
  const mp = st && st.memoryPick;
  if (!mp || mp.settled) return 0;
  mp.settled = true;
  const left = Math.max(0, Math.floor(Number(st.memoryShards) || 0));
  if (left > 0) {
    st.prestigePoints = Math.max(0, Math.round((Number(st.prestigePoints) || 0) + left * PICK_MEMORY.fallbackPpPerShard));
    st.memoryShards = 0;
  }
  return left;
}

/** 再入场折扣：拾取「进度锚点」的玩法，needRunEarned -40%。 */
export function memoryEntryDiscount(st, gameplayId) {
  const mp = st && st.memoryPick;
  if (!mp) return 0;
  return mp.picks.some(p => p.choice === 'anchor' && p.gameplay === gameplayId) ? 0.4 : 0;
}

/** 转化槽 +1：本局指定玩法多 1 个转化槽。 */
export function memorySlotBonus(st, gameplayId) {
  const mp = st && st.memoryPick;
  if (!mp) return 0;
  return mp.picks.some(p => p.choice === 'throughput' && p.gameplay === gameplayId) ? 1 : 0;
}

/** 路径记忆：指定大世界模块下局解锁提前的游戏天数。 */
export function memoryPathSpeedup(st, moduleId) {
  const mp = st && st.memoryPick;
  if (!mp) return 0;
  return mp.picks.some(p => p.choice === 'path' && p.gameplay === moduleId) ? 1 : 0;
}
