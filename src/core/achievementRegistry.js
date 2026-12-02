// v3.10.0 核心玩法抽象（成就层）：声明 → 求值 → 消费 三段链的「求值」层。
//
// 纯函数，零 DOM、零闭包依赖：判定函数全部来自 data/achievements.js，外部查询函数由 ctx 注入，
// 因此可在纯 Node 下单测（v3.9.0 只能对 main.js 做字符串断言）。
// main.js 的 checkAch() 退化为薄适配：拿到新解锁列表 → 打日志 / toast / 置脏重绘。
import { ACHIEVEMENTS, ACH_CATS } from '../data/achievements.js';

export const ACHIEVEMENT_IDS = Object.freeze(ACHIEVEMENTS.map(a => a.id));
export const ACH_CAT_KEYS = Object.freeze(ACH_CATS.map(c => c.key));
const BY_ID = new Map(ACHIEVEMENTS.map(a => [a.id, a]));

// v4.2.X：achievementById / achievementCount 死导出已删除（全仓零调用；BY_ID 仍供 checkAch 使用）。

/**
 * 求值全部自动成就，写入 S.achievements 并返回本次新解锁的定义（供 UI 层播报）。
 * 单个 test 抛错被隔离，不阻断其余成就，也不击穿整帧。
 * @param {object} S 游戏状态
 * @param {object} ctx 外部查询函数：totalOwned / techCount / petCount / chapterProgress
 */
export function evaluateAchievements(S, ctx = {}) {
  if (!S) return [];
  const got = S.achievements || (S.achievements = {});
  const times = S.achievementTimes || (S.achievementTimes = {}); // v4.3.2 ②：解锁时间戳（倒序排序用）
  const fresh = [];
  for (const a of ACHIEVEMENTS) {
    if (typeof a.test !== 'function' || got[a.id]) continue;
    let ok = false;
    try { ok = !!a.test(S, ctx); } catch { ok = false; }
    if (ok) { got[a.id] = true; times[a.id] = Date.now(); fresh.push(a); }
  }
  return fresh;
}

/** 剧情手动点亮的单一入口（demon_friend / gaze_abyss / collapsed 等无 test 成就）。 */
export function unlockAchievement(S, id) {
  if (!S || !BY_ID.has(id)) return false;
  const got = S.achievements || (S.achievements = {});
  if (got[id]) return false;
  got[id] = true;
  (S.achievementTimes || (S.achievementTimes = {}))[id] = Date.now(); // v4.3.2 ②
  return true;
}

/**
 * 语义去重审计：判定函数源码去空白后逐字相同的成就视为重复定义。
 * v3.9.0 的 es1000 / es1k 正是此类；crossroad / vow 属人工审出的同义项（本轮已移除 vow）。
 */
export function duplicateAchievementTests() {
  const seen = new Map();
  for (const a of ACHIEVEMENTS) {
    if (typeof a.test !== 'function') continue;
    const key = a.test.toString().replace(/\s+/g, '');
    if (!seen.has(key)) seen.set(key, []);
    seen.get(key).push(a.id);
  }
  return [...seen.values()].filter(ids => ids.length > 1);
}

/** 面板用：已解锁数量 / 总数。 */
export function achievementProgress(S) {
  const got = (S && S.achievements) || {};
  return { unlocked: ACHIEVEMENTS.filter(a => got[a.id]).length, total: ACHIEVEMENTS.length };
}

// v3.14.0 成就分类：把 main.js 面板里的「时间倒序」排序与分类统计下沉为纯函数，
//   面板只负责渲染 chips 与筛选态（会话级），排序 / 统计口径可单测。

/**
 * 已解锁成就按「解锁时间倒序」（最新在前）。
 * 时间戳来自 achievementRegistry 解锁时写入的 S.achievementTimes；旧档无时间戳 → 回落注册表索引倒序
 * （注册表大体按早期→后期排，后期成就通常更晚解锁，退化口径仍近似倒序）。
 * v3.14.0 自 main.js renderAchievementPanel 下沉：分类筛选与全量列表共用同一排序。
 */
export function unlockedSorted(S) {
  const got = (S && S.achievements) || {};
  const times = (S && S.achievementTimes) || {};
  return ACHIEVEMENTS.filter(d => got[d.id]).slice().sort((a, b) => {
    const ta = times[a.id], tb = times[b.id];
    if (ta != null && tb != null) return tb - ta; // 都有时间戳：新的在前
    if (ta != null) return -1; // 有时间戳的优先于无时间戳的旧档
    if (tb != null) return 1;
    return ACHIEVEMENTS.indexOf(b) - ACHIEVEMENTS.indexOf(a); // 都无时间戳：注册表倒序
  });
}

/**
 * v3.14.0 面板分类 chips：13 类各「已解锁/总数」，顺序即 ACH_CATS 声明序。
 * cat 缺失的成就（理论上被 v3140 测试拦截）不计入任何分类，但总数仍被全量口径兜住。
 */
export function achievementCatStats(S) {
  const got = (S && S.achievements) || {};
  return ACH_CATS.map(c => {
    const defs = ACHIEVEMENTS.filter(a => a.cat === c.key);
    return { key: c.key, name: c.name, icon: c.icon, unlocked: defs.filter(a => got[a.id]).length, total: defs.length };
  });
}
