// v5.2.11：周期政策内容全线重写——保留「章 + 资产」双轴门槛与组间冷却，把 12 组全部
//   绑定到现役玩法锚点（开局任务 / 圣所与斋志 / 裂隙赛车 / 星际远征 / 编排共鸣 /
//   宗室值守 / 助手勤务 / 异兽孵化 / 镜像战功 / 深潜观测 / 探采 P房）。
// 硬约束：
//   ① chapter 决定「什么时候出现」，unlock 只读已持久化的现役资产，章节与资产两轴分开；
//   ② effect 键只用已有消费点：ep / global / thread / recruit / collab / faith / devotion /
//      ember / delve；`recruit` 是招募成本乘区（正值=更贵，负值=更便宜）；
//   ③ 深潜在第 11 章解锁，之前的组一律不写 `delve`，避免卡片写加成但 policyMult 恒 1；
//   ④ 12 组 / 36 项，幅度 ±5~30%，正负成对。
// 规则：每组单选，选定即本局锁定；组间选择间隔 1 游戏年；改选消耗跨周期资源 ×2^n。
import { S } from '../state.js';
import { researchMult } from '../core/research.js'; // v3.7.0：律令演绎走标准研究读侧，不再内联第二份公式
import { accessCheck } from '../core/access.js'; // v2.3.0：政策可见性走访问层（章节 policy）
import { chapterAtLeast, chapterNumOf } from '../core/chapterGates.js'; // v2.9.0：组章节下限走门禁单一真源
import { daysSince } from '../core/time.js'; // v4.8.12：政策选择间隔按游戏天/游戏年计

// 章节节奏表（ch = 组下限，按章升序；unlock 用现役资产而不是 prestige 计数器）：
//   3 开局方略 / 圣所条例；4 营建条例 / 裂隙公约；5 星际远征 / 编排律令 / 共鸣纪律；
//   6 宗室值守；7 助手勤务；8 异兽孵化；10 镜像补给；11 深潜观测收尾。
export const POLICY_GROUPS = [
  {
    id: 'route', name: '开局方略', chapter: 3,
    unlock: (S) => (S.projectsDone || 0) >= 1,
    policies: [
      { id: 'order_route', name: '精简编制', effect: { ep: 0.20, recruit: 0.12 }, desc: 'EP 产出 +20%，招募成本 +12%' },
      { id: 'abyss_route', name: '扩编供给', effect: { ep: -0.06, recruit: -0.18 }, desc: 'EP 产出 -6%，招募成本 -18%' },
    ],
  },
  {
    id: 'faith', name: '圣所条例', chapter: 3,
    unlock: (S) => !!(S.religion && S.religion.unlocked),
    policies: [
      { id: 'ascetic',   name: '苦行', effect: { faith: 0.30, ep: -0.15 }, desc: 'FP 产出 +30%，EP 产出 -15%' },
      { id: 'abundant',  name: '富足', effect: { ep: 0.20, faith: -0.15 }, desc: 'EP 产出 +20%，FP 产出 -15%' },
      { id: 'sacrifice', name: '献祭', effect: { devotion: 0.5, global: -0.10 }, desc: '虔诚获取 +50%，全局产出 -10%' },
    ],
  },
  {
    id: 'deepen', name: '营建条例', chapter: 4,
    unlock: (S) => (((S.religion && S.religion.temple) || 0)) >= 3,
    policies: [
      { id: 'order_deep', name: '香火供给', effect: { faith: 0.18, ep: -0.08 }, desc: 'FP 产出 +18%，EP 产出 -8%' },
      { id: 'abyss_deep', name: '线程优先', effect: { thread: 0.16, faith: -0.08 }, desc: '线程产出 +16%，FP 产出 -8%' },
    ],
  },
  {
    id: 'rift_law', name: '裂隙公约', chapter: 4,
    unlock: (S) => (S.riftsSealed || 0) >= 1,
    policies: [
      { id: 'rift_awe',    name: '余烬敬畏', effect: { ember: 0.20, global: -0.06 }, desc: '赛车余烬 +20%，全局产出 -6%' },
      { id: 'rift_devour', name: '深渊吞噬', effect: { ember: 0.25, ep: -0.10 }, desc: '赛车余烬 +25%，EP 产出 -10%' },
      { id: 'rift_seal',   name: '封印优先', effect: { global: 0.10, ember: -0.08 }, desc: '全局产出 +10%，赛车余烬 -8%' },
    ],
  },
  {
    id: 'star', name: '星际远征', chapter: 5,
    unlock: (S) => !!(S.tech && S.tech.deep_space),
    policies: [
      { id: 'star_trade',   name: '远征贸易', effect: { ep: 0.15, collab: -0.06 }, desc: 'EP 产出 +15%，协作加成 -6%' },
      { id: 'star_pioneer', name: '星海拓荒', effect: { collab: 0.18, thread: -0.06 }, desc: '协作加成 +18%，线程产出 -6%' },
      { id: 'star_unity',   name: '征召协同', effect: { thread: 0.12, ep: -0.06 }, desc: '线程产出 +12%，EP 产出 -6%' },
    ],
  },
  {
    id: 'orchestration', name: '编排律令', chapter: 5,
    unlock: (S) => (S.projectsDone || 0) >= 20,
    policies: [
      { id: 'orch_output',   name: '产能优先', effect: { ep: 0.12, faith: -0.08 }, desc: 'EP 产出 +12%，FP 产出 -8%' },
      { id: 'orch_research', name: '推演优先', effect: { collab: 0.18, ep: -0.06 }, desc: '协作加成 +18%，EP 产出 -6%' },
      { id: 'orch_abyss',    name: '余烬优先', effect: { ember: 0.18, global: -0.06 }, desc: '赛车余烬 +18%，全局产出 -6%' },
      { id: 'orch_balance',  name: '均衡轮值', effect: { thread: 0.10, ember: -0.06 }, desc: '线程产出 +10%，赛车余烬 -6%' },
    ],
  },
  {
    id: 'resonance_law', name: '共鸣纪律', chapter: 5,
    unlock: (S) => !!(S.resonance && S.resonance.enabled),
    policies: [
      { id: 'reso_output',   name: '守相产出', effect: { ep: 0.16, faith: -0.08 }, desc: 'EP 产出 +16%，FP 产出 -8%' },
      { id: 'reso_research', name: '守相推演', effect: { collab: 0.20, ep: -0.06 }, desc: '协作加成 +20%，EP 产出 -6%' },
      { id: 'reso_balance',  name: '守相均衡', effect: { global: 0.07, thread: -0.05 }, desc: '全局产出 +7%，线程产出 -5%' },
    ],
  },
  {
    id: 'watch', name: '宗室值守', chapter: 6,
    unlock: (S) => Object.values((S.religion && S.religion.orgs) || {}).some(o => (o && o.lv || 0) >= 1),
    policies: [
      { id: 'watch_day',     name: '日班朝圣', effect: { faith: 0.14, ep: -0.08 }, desc: 'FP 产出 +14%，EP 产出 -8%' },
      { id: 'watch_night',   name: '夜班台账', effect: { devotion: 0.35, faith: -0.08 }, desc: '虔诚获取 +35%，FP 产出 -8%' },
      { id: 'watch_rift',    name: '裂隙守夜', effect: { ember: 0.20, thread: -0.06 }, desc: '赛车余烬 +20%，线程产出 -6%' },
      { id: 'watch_balance', name: '轮值均衡', effect: { global: 0.06, thread: -0.06 }, desc: '全局产出 +6%，线程产出 -6%' },
    ],
  },
  {
    id: 'assistant_duty', name: '助手勤务', chapter: 7,
    unlock: (S) => !!(S.ai && (S.ai.assistants || 0) > 0),
    policies: [
      { id: 'duty_output',  name: '代班产出', effect: { ep: 0.15, collab: -0.06 }, desc: 'EP 产出 +15%，协作加成 -6%' },
      { id: 'duty_recruit', name: '代班招募', effect: { recruit: -0.20, ep: -0.07 }, desc: '招募成本 -20%，EP 产出 -7%' },
      { id: 'duty_global',  name: '代班统筹', effect: { global: 0.08, thread: -0.06 }, desc: '全局产出 +8%，线程产出 -6%' },
    ],
  },
  {
    id: 'longnight', name: '异兽孵化', chapter: 8,
    unlock: (S) => Object.keys(S.pets || {}).length > 0,
    policies: [
      { id: 'night_ember',  name: '余烬饲料', effect: { ember: 0.24, faith: -0.08 }, desc: '赛车余烬 +24%，FP 产出 -8%' },
      { id: 'night_thread', name: '线程共育', effect: { thread: 0.16, ep: -0.06 }, desc: '线程产出 +16%，EP 产出 -6%' },
      { id: 'night_quiet',  name: '静默孵化', effect: { devotion: 0.6, global: -0.06 }, desc: '虔诚获取 +60%，全局产出 -6%' },
    ],
  },
  {
    id: 'supply_law', name: '镜像补给', chapter: 10,
    unlock: (S) => (S.mirror && (S.mirror.meritTotal || 0) > 0) || Object.keys((S.mirror && S.mirror.techs) || {}).length > 0,
    policies: [
      { id: 'supply_ember',  name: '战功补给', effect: { global: 0.12, ember: -0.06 }, desc: '全局产出 +12%，赛车余烬 -6%' },
      { id: 'supply_thread', name: '契约补给', effect: { thread: 0.15, ep: -0.06 }, desc: '线程产出 +15%，EP 产出 -6%' },
      { id: 'supply_quiet',  name: '算力归档', effect: { collab: 0.20, global: -0.05 }, desc: '协作加成 +20%，全局产出 -5%' },
    ],
  },
  {
    id: 'observe', name: '深潜观测', chapter: 11,
    unlock: (S) => !!(S.delve && S.delve.unlocked),
    policies: [
      { id: 'observe_strict', name: '严格观测', effect: { delve: 0.18, ep: -0.08 }, desc: '深潜产出 +18%，EP 产出 -8%' },
      { id: 'observe_open',   name: '开放采样', effect: { ep: 0.12, thread: -0.06 }, desc: 'EP 产出 +12%，线程产出 -6%' },
      { id: 'observe_quiet',  name: '静默归档', effect: { ember: 0.12, global: -0.05 }, desc: '赛车余烬 +12%，全局产出 -5%' },
    ],
  },
];

// effect 键 → 玩家可读的资源名（UI 用来标注「本局未解锁、暂不生效」）
export const POLICY_KEY_LABEL = Object.freeze({
  ep: 'EP', global: '全局产出', thread: '线程产出', recruit: '招募成本', collab: '协作加成',
  faith: 'FP', devotion: '虔诚', ember: '余烬', delve: '深潜',
});

export function groupByName(gid) { return POLICY_GROUPS.find(x => x.id === gid); }
export function groupPolicyId(groupId) { // v2.8.30 ③：政策链化——S.policies[gid] = { id, lv }（兼容旧字符串存档）
  const v = (S.policies && S.policies[groupId]) || null;
  return typeof v === 'string' ? v : (v && v.id) || null;
}
export function policyLv(groupId) { // 链位置（1 起）
  const v = (S.policies && S.policies[groupId]) || null;
  return typeof v === 'string' ? 1 : (v && v.lv) || 0;
}
export function nextPolicyInGroup(groupId, pid) { // 组内链下一项（层层解锁下一级政策）
  const g = groupByName(groupId);
  if (!g) return null;
  const idx = g.policies.findIndex(p => p.id === pid);
  if (idx < 0 || idx >= g.policies.length - 1) return null;
  return g.policies[idx + 1];
}
export function selectedPolicy(groupId) {
  const g = groupByName(groupId);
  if (!g) return null;
  const pid = groupPolicyId(groupId);
  return g.policies.find(p => p.id === pid) || null;
}

// v4.2.0 反馈②：政策效果只对「已解锁资源」生效（与 wiki「未解锁资源」口径一致）。
//   旧实现里 route/delve 等组的 delve/ember/faith 加成会落到尚未解锁的资源上——
//   玩家还没开深潜就吃到「深潜 +25%」的死加成，既无实际产出又误导数值面板。
//   这里在读侧按资源锚点过滤：未解锁资源 key 恒返回 1（基础产出 ep/global/thread/recruit/collab 恒解锁）。
//   只读 S 字段（不 import modules，避免 data ← modules 反向依赖），与 economy/delve 的锚点判定同源。
// v2.9.0：本函数导出给 UI/测试——卡片据此标注「本局未解锁（暂不生效）」，不再让死加成静默挂着。
export function policyEffectLive(key, state = S) {
  switch (key) {
    case 'faith': case 'devotion':
      return !!(state.religion && state.religion.unlocked) || !!(state.resDiscovered && state.resDiscovered.faith) || (state.faith || 0) > 0;
    case 'delve':
      return !!(state.delve && state.delve.unlocked) || (state.vs || 0) > 0;
    case 'ember':
      // v4.2.X：旧实现读 state.ember——该字段从不在 defaultState 声明（真实字段是 riftEmber），
      //   OR 分支恒 false。改为读真源 riftEmber，与 economy/rift 模块同口径。
      return !!state._riftSeen || (state.riftsSealed || 0) > 0 || (state.riftEmber || 0) > 0;
    default:
      return true; // ep/global/thread/recruit/collab/corruption/aiCap 等基础或机制键恒生效
  }
}

// 本局未解锁、当前不会生效的 effect 键（UI 标注用）
export function policyDeadKeys(policy, state = S) {
  return Object.keys((policy && policy.effect) || {}).filter(k => !policyEffectLive(k, state));
}

// 读侧乘区：policyMult(key) → 1 + Σ(已选政策 effect[key])
export function policyMult(key, state = S) {
  if (!policyEffectLive(key, state)) return 1;
  if (!state.policies) return 1;
  let sum = 0;
  for (const g of POLICY_GROUPS) {
    const v = (state.policies && state.policies[g.id]) || null;
    const pid = typeof v === 'string' ? v : (v && v.id) || null;
    if (!pid) continue;
    const p = g.policies.find(x => x.id === pid);
    if (p && p.effect[key] !== undefined) sum += p.effect[key];
  }
  // v5.1.0-alpha 五补修复「律令演绎」：原式 (1 + sum) * researchMult('policy') 把基线 1 也乘了
  //   研究加成——没选任何政策时律令演绎也凭空给全产出加成（Lv8 达 +48%），选了政策又过度放大。
  //   正确语义是「政策效果 +6%/级」：只放大政策增量的幅度，基线恒为 1。
  //   无政策（sum=0）→ 1；精简编制 ep +20% × 律令 Lv1(×1.06) → 1 + 0.20×1.06 = 1.212。
  return 1 + sum * researchMult('policy');
}

// 组是否开放：章节下限（组自带）AND 组资产门槛。
// 章节门统一走 chapterGates 单一真源；资产门槛 g.unlock 只读已持久化字段。
export function policyGroupAvailable(g, state = S) {
  if (!g) return false;
  if (!chapterAtLeast(g.chapter || 3, state)) return false;
  try { return !!g.unlock(state); } catch { return false; }
}

// 「AI 自动采纳每组最优政策」入口此前定义在此处，但全库无调用点，且内部调用了只存在于
// modules/policies.js 的 selectPolicy —— data 层反向依赖 modules 层，一旦触发即抛 ReferenceError。
// 该功能从未生效，故移除；如需启用，应在 modules/policies.js 内实现并显式接线，避免破坏分层。
// v2.9.0：政策门禁在第 3 章（宗教玩法门禁）——这里仍统一 AND accessCheck，
//   各组再用自带 chapter 排序（2.9.0 之前所有组都是第 7 章开门，门槛里塞 prestige 阶梯，
//   现在改为「章 + 资产」两条轴）。
export function policyOpenGroups() {
  if (!accessCheck('policy.open', S).ok) return [];
  return POLICY_GROUPS.filter(g => policyGroupAvailable(g, S));
}

// v2.9.0：空态/锁定提示的单一数据源——把「章节已到、资产未满足」与「还没到章节」分开，
//   面板不再硬编码「路线/信仰/集市」三条（那份文案在第 3 章开门后就过期了）。
export function policyLockedHint(state = S) {
  const chapter = chapterNumOf(state);
  const ready = [];   // 章节已到，差资产
  const next = [];    // 章节还没到
  let nextChapter = null;
  for (const g of POLICY_GROUPS) {
    if (!chapterAtLeast(g.chapter, state)) {
      next.push(g);
      if (nextChapter === null || g.chapter < nextChapter) nextChapter = g.chapter;
    } else if (!policyGroupAvailable(g, state)) {
      ready.push(g);
    }
  }
  return { chapter, ready, next, nextChapter };
}

// v4.2.0 反馈②：有「开放但尚未选定」的政策组 → tab 上挂感叹号提示；全部选定后消失。
// v4.8.12：选择冷却期间不可操作，不挂感叹号（等冷却结束再重新提示）。
export function hasPendingPolicy() {
  if (policyPickCooldown().active) return false;
  return policyOpenGroups().some(g => !groupPolicyId(g.id));
}

// v4.8.12 反馈：政策选择节奏——任意一组选定后，需间隔 1 个游戏年（365 游戏天）才能再选下一组，
//   避免多组同时开放时玩家在开局阶段一口气把政策全部选完。
export const POLICY_PICK_GAP_DAYS = 365;

// 当前本局游戏天（浮点）：与顶栏天数同源（runStartedAt；暂停用 pausedAt），晋升后从 0 起算。
export function policyGameDay(state = S) {
  const start = state.runStartedAt || state.startedAt;
  const now = state.paused ? (state.pausedAt || Date.now()) : Date.now();
  return daysSince(start, now);
}

// 距上次选择是否仍在冷却：返回 { active, remain }（remain = 还需多少游戏天）。
//   policyPickDay 用 -1 表示「本局尚未选过」；第 0 天选择也必须是有效起点，不能用 0 作为空值。
export function policyPickCooldown(state = S) {
  const last = state.policyPickDay;
  if (typeof last !== 'number' || last < 0) return { active: false, remain: 0 };
  const remain = POLICY_PICK_GAP_DAYS - (policyGameDay(state) - last);
  return remain > 0 ? { active: true, remain: Math.ceil(remain) } : { active: false, remain: 0 };
}

// 改选成本：基础 1 回响/虔诚 × 2^次数（v5.2.11：岔路口下线，不再按分支区别定价）
export function policyRerollCost(groupId) {
  const n = (S.policyRerolls && S.policyRerolls[groupId]) || 0;
  return 1 * Math.pow(2, n);
}
// v2.8.6 B2a：本轮政策走向记入历史（跨周期保留；晋升/轮回时调用）
export function recordPolicyRun() {
  // v3.7.0 bugfix：S.policies[gid] 自 v2.8.30 起是 { id, lv } 对象（groupPolicyId 已适配），
  //   此处却仍把整个对象当字符串 id 去比对 → picks 恒空 → 政策历史永远不增长、
  //   成就 policyruns3 与 wiki「历史周期走向」均不可达。
  const picks = Object.entries(S.policies || {}).map(([gid]) => {
    const g = groupByName(gid);
    const pid = groupPolicyId(gid);
    const p = g && pid && g.policies.find(x => x.id === pid);
    return p ? `${g.name}·${p.name}` : null;
  }).filter(Boolean);
  if (picks.length === 0) return;
  S.policyRuns = S.policyRuns || [];
  S.policyRuns.push({ picks, at: Date.now() });
}
export function payReroll(groupId) {
  const cost = policyRerollCost(groupId);
  if ((S.abyssEcho || 0) >= cost) { S.abyssEcho -= cost; return 'echo'; }
  if ((S.devotion || 0) >= cost) { S.devotion -= cost; return 'devotion'; }
  return null;
}
