import { S, save } from '../state.js';
import { RES_PROJECTS, MAX_PROJECTS, PENDING_EXPIRE, PROJECT_SPAWN_COOLDOWN, PROJECT_TIERS, PROJECT_PENALTY_TIERS, PROJECT_PENALTY_CHANCE } from '../data/projects.js';
import {
  computeCps, fmt, addEp, addRp, projRewardMult, epStorageCap, clickMult, staffCost,
  rpProdPerSec, rpCap, totalDrainPerSec, vehicleDmPerMin,
} from './economy.js';
import { templeFaithPerSec } from '../data/religions.js'; // 信仰圣所 FP/s（data 层定义）
import { dmCap } from './economy.js'; // v4.6.25 反馈②：DM spend 目标按上限估
import { anchorDone } from './disclosure.js'; // v3.12.13：资源未解锁不刷出对应任务（与顶栏同口径）
import { relicsUnlocked } from '../data/relics.js'; // v4.3.7 反馈⑤：DM spend/buy 任务要求遗物升级可用
import { gateOpen, chapterAtLeast, SUB_CHAPTERS } from '../core/chapterGates.js'; // v4.6.25：ES spend 任务要求永恒矩阵章节门
import { accessCheck } from '../core/access.js';    // v4.6.25：eternal.buy 的完整权限口径
import { fxValue } from '../core/effectEngine.js'; // v2.1 建筑驱动：项目平行台
import { BALANCE } from '../data/balance.js';
import { anyResearchUpgradeAvailable } from './shop.js'; // v5.7：研究全满后不再刷理论推演任务
import { MS_PER_DAY, GAME_SEC_PER_REAL, gameNow } from '../core/time.js'; // v4.6.32 反馈④：陪伴任务目标按游戏秒折算 // v4.8.12：任务限时改游戏天 // v4.8.14：现实→游戏秒换算收口到 time.js // 5.3：游戏时钟

// v3.12.13：资源驱动任务系统。
// 任务只针对「已解锁资源」生成（spawnProject 按 RES_PROJECTS + anchorDone 门控），
// 每个资源可衍生 获取 / 消耗 / 相关升级 三类（见 data/projects.js）。
// 进度统一走 economy 的 _gainRes / _spentRes / _buyRes 累加器，真实反映玩家在窗口内的增减。
//
// 进度展示约定（用户诉求）：不允许超长原始数字（如 12355333/84899337000），也不只写百分比，
// 统一用紧凑格式化 `${fmt(progress)} / ${fmt(goal)}（${pct}%）`（如 12.4M / 84.9B）。

// 各资源「保底目标」——当该资源无稳定连续速率（rate≈0）时回落到的小目标，保证任务可达。
// v4.2.9 反馈⑥：rp 保底 3→25——旧值按 RP 刚解锁（cap 2,900）时的零头设计，而首档科技
//   就要 8 RP、研究升级 50 RP 起，「消耗 3 RP」连一次最便宜的消费都覆盖不了；25 ≈ 早期
//   一仓 1% ，配合 spend 类改「上限 ×35~55%」口径仍是保底兜底值。
const MIN_GOAL = { ep: 100, rp: 25, pt: 3, dm: 1, es: 1, fp: 1 };
// 目标 = 速率 × 窗口秒 × 系数（系数 <1，保证窗口内可达）。
const GOAL_FACTOR = 0.4;

// v2.5.6 review：任务过期日志（main.js setProjectLogFn 注入）
let logFn = null;
export function setProjectLogFn(fn) { logFn = fn; }

export function maxProjects() {
  // v3.7.0 bugfix：原实现 Math.max(3, fxValue) 而建筑只给 2 → 恒等于基础 3，
  //   玩家花 4.8M EP 买的「项目平行台」完全没有效果。改为基础 3 + 建筑增量（叠加而非取大）。
  // v4.6.70（用户 12-05）：删除研究点「项目统筹」——任务本就并行，多一个「同时接取上限 +1」的
  //   研究项只是噪音；基础槽位 + 项目平行台建筑保留。
  return MAX_PROJECTS + Math.round(fxValue('maxProjects'));
}

// v2.0：记录上次生成时间，配合 PROJECT_SPAWN_COOLDOWN 防止秒刷
let lastSpawnAt = 0;

// 资源连续速率估计（每秒）：用于推算 gain / spend 类任务目标。
// 无稳定速率的资源（pt/es 等）返回 0 → 目标回落 MIN_GOAL，仍保证可达。
function resRatePerSec(key, metric) {
  if (metric === 'buy') return null;
  if (key === 'ep') return metric === 'gain' ? computeCps() : totalDrainPerSec();
  if (key === 'rp') return metric === 'gain' ? rpProdPerSec() : 0; // v4.2.9 反馈⑥：spend 目标改「上限 ×35~55%」口径（消费节奏与产出速率脱钩），此处仅 gain 类用产出估计
  if (key === 'dm') return vehicleDmPerMin() / 60;        // 探采 DM/s
  if (key === 'fp') return templeFaithPerSec();           // 信仰圣所 FP/s
  return 0; // pt / es：无稳定连续速率
}

// 枚举当前已解锁资源可衍生的所有（资源, 类型）组合
export function availableResKinds() { // v2.8.0：导出供反馈测试断言「一次性 kind」

  const out = [];
  for (const [key, def] of Object.entries(RES_PROJECTS)) {
    if (def.anchor && !anchorDone(def.anchor, S)) continue; // 资源未解锁 → 不刷该类任务
    // v4.3.7 反馈⑤：kind 级独立门控——DM 的 消耗（遗物锻造）/购入（遗物收藏）实际依赖遗物系统
    // 可用（relicsUnlocked = 遗物章节开启 ∧ DM 已发现 ∧ 裂隙已触发），但资源锚点（scooter∨dm_vault）
    // 远早于遗物门达成，导致「DM 解锁了但遗物未开」时任务要求花费 DM 却无处可花。
    // gain（深渊采掘）不受影响：scooter 本身即产 DM。其余资源无 kind 级附加条件（kindGate 为空）。
    // v4.6.25：kind 级门控扩展——
    //   dm 的 消耗/购入 依赖遗物系统可用（v4.3.7 反馈⑤）；
    //   es 的 消耗 依赖永恒矩阵开放（第 6 章），否则任务无处可花。
    const kindGate = kind => {
      if (key === 'dm' && kind.metric !== 'gain') return relicsUnlocked();
      if (key === 'rp' && kind.metric === 'buy') return anyResearchUpgradeAvailable(S);
      if (kind.gate === 'eternalBuy') {
        if (!chapterAtLeast(SUB_CHAPTERS.eternals, S)) return false;
        return accessCheck('eternal.buy', S).ok;
      }
      // v4.6.32 反馈④：异兽任务只对「已拥有异兽」的玩家出现
      if (kind.gate === 'petsOwned') return Object.keys(S.pets || {}).length > 0;
      return true;
    };
    for (const kind of Object.values(def.kinds)) {
      if (!kindGate(kind)) continue;
      // v4.8.12 反馈②：晋升会清空 FP/PT/DM 等资源——余额为 0 且当前无产出/无法消费时，
      //   不再发该类货币任务（否则刚开局就会收到「消耗 DM / 消耗 FP」这类当天做不完的任务）。
      //   资源重建（载具/圣所/蒸馏）后 rate 恢复，任务会自动回到候选池。PT 由异兽体系单独门控，不在此列。
      if ((kind.metric === 'gain' || kind.metric === 'spend' || kind.metric === 'buy') &&
          (key === 'rp' || key === 'dm' || key === 'fp' || key === 'es')) {
        const bal = Number(S[key === 'fp' ? 'faith' : key]) || 0;
        const rate = resRatePerSec(key, kind.metric) || 0;
        if (bal <= 0 && rate <= 0) continue;
      }
      // v2.8.0 反馈⑥：一次性 kind 一旦刷过就不再进候选池
      if (kind.once && S._projOnce && S._projOnce[`${key}.${kind.metric}`]) continue;
      out.push({ key, metric: kind.metric, name: kind.name, desc: kind.desc, resLabel: def.label, once: !!kind.once });
    }
  }
  return out;
}

// v2.8.2 反馈：任务避免「同类型同时间多次触发」。
//   同一 (资源, 类型) 在列表里已有一条（进行中 active 或 已完成未领取 pending）时，不再刷第二条。
//   理由：同名任务并排出现时玩家分不清在推哪一条，进度条各走各的累加器基准，
//   面板上还会出现两张一模一样的卡；而「不同类型同时进行」是刻意的（获取/消耗/升级并行）。
function activeKindKeys() {
  const keys = new Set();
  for (const p of S.projects || []) {
    if (p.status !== 'active' && p.status !== 'pending') continue;
    if (p.type === 'click') { keys.add('click.tutorial'); continue; }
    if (p.type === 'res' && p.resKey) keys.add(`${p.resKey}.${p.metric}`);
  }
  return keys;
}

// v2.0：tickProjects 返回本帧是否有状态变化（changed），
// 由 main.js 主循环消费：changed === true 时置 dirty.projects 触发任务面板重绘。
// v4.8.12 反馈：奖励随任务等级提升——等级越高，RP 权重与奖励倍率越大，buff 持续更久。
//   惩罚性任务不再从这里产出（spawnProject 按 PROJECT_PENALTY_TIERS 单独生成）。
function rollReward(now, tier) {
  const cps = computeCps();
  const tierId = (tier && tier.id) || 1;
  const mult = (tier && tier.rewardMult) || 1;
  const hasBuff = now < S.buffUntil && S.buffMult >= 1;
  const rpP = [0.27, 0.37, 0.47, 0.57][tierId - 1] || 0.27;
  const buffP = 0.07;
  const roll = Math.random();
  let reward;
  if (roll < 1 - rpP - buffP) {
    // 奖励量级 = 窗口基线产出 × 比例；不再一次灌满整仓
    let amt = cps * 600 * (BALANCE.projEpRatio || 0.18);
    if (!isFinite(amt) || amt < 50) amt = 50;
    amt *= projRewardMult() * mult;
    amt = Math.min(amt, epStorageCap() * (BALANCE.projEpCapRatio || 0.12));
    reward = { kind: 'ep', amount: amt };
  } else if (roll < 1 - buffP) {
    // RP 奖励（已解锁才给；未解锁资源不可能出现 RP 任务，这里仅作双保险回退 EP）
    if (anchorDone('rp', S)) {
      // v4.2.9 反馈⑥：按 RP 上限进度缩放——2~5 RP 固定奖励在中后期（研究升级 50~4800 RP）
      // 形同虚设；基准 2~5 ×(上限/2500)^0.6，下限 2（早期量级不变），封顶 ×40 防爆炸。
      const sc = Math.min(40, Math.pow((rpCap() / (BALANCE.projRpScaleBase || 2500)) || 1, BALANCE.projRpScalePow ?? 0.6));
      const base = BALANCE.projRpMin + Math.floor(Math.random() * (BALANCE.projRpMax - BALANCE.projRpMin + 1));
      reward = { kind: 'rp', amount: Math.max(2, Math.ceil(base * sc * projRewardMult() * mult)) };
    } else {
      let amt = cps * 600 * (BALANCE.projEpRatio || 0.18);
      if (!isFinite(amt) || amt < 50) amt = 50;
      amt *= projRewardMult() * mult;
      amt = Math.min(amt, epStorageCap() * (BALANCE.projEpCapRatio || 0.12));
      reward = { kind: 'ep', amount: amt };
    }
  } else if (!hasBuff) {
    reward = { kind: 'buff', buffMult: 2, dur: 300 * tierId };
  } else {
    reward = { kind: 'ep', amount: 100 };
  }
  return reward;
}

// v2.8.0 反馈⑥：异兽等级总和（进度口径 = 当前值 − 刷出时快照，等级只增不减）
function petLevelSum() {
  let sum = 0;
  for (const p of Object.values(S.pets || {})) sum += (p && p.level) || 0;
  return sum;
}
// v4.6.32 反馈④：异兽任务进度快照——petfeed/petfood 走乐园行为计数，petcare 走陪伴时长（游戏秒）
function petActBase(metric) {
  const a = S._petActs || {};
  if (metric === 'petfeed') return a.feed || 0;
  if (metric === 'petfood') return a.food || 0;
  return a.care || 0;
}
// 进度累加器：gain/spend/buy 三张全局面板；petlv 走等级快照、pet* 走乐园计数快照（均无累加器）
function resAcc(p) {
  if (p.metric === 'gain') return S._gainRes;
  if (p.metric === 'spend') return S._spentRes;
  if (p.metric === 'petlv' || p.metric === 'petfeed' || p.metric === 'petfood' || p.metric === 'petcare') return null;
  return S._buyRes;
}
// v4.6.32 反馈④：异兽任务当前值（与 petActBase 同口径）
function petActCur(metric) {
  return petActBase(metric);
}

// v4.8.12 反馈：任务等级抽取（权重随机）与整数天时长。
function pickWeightedTier(tiers) {
  const total = tiers.reduce((a, t) => a + (t.weight || 0), 0);
  let r = Math.random() * total;
  for (const t of tiers) {
    r -= t.weight || 0;
    if (r < 0) return t;
  }
  return tiers[tiers.length - 1];
}
function tierDurationMs(tier) {
  const [lo, hi] = tier.days;
  return (lo + Math.floor(Math.random() * (hi - lo + 1))) * MS_PER_DAY;
}

export function spawnProject(opts = {}) {
  lastSpawnAt = gameNow(S);
  const now = gameNow(S);
  // v2.7.4 ⑤：手动激活=新手任务——游戏刚开始（首次生成）必出一次，此后不再出现
  // （替代 v2.5 ② 的 80/20 随机加权；click 任务仅保留新手引导价值）
  if (!S._clickTutorialDone) {
    S._clickTutorialDone = true;
    const duration = (6 + Math.floor(Math.random() * 43)) * MS_PER_DAY; // v4.8.12：6~48 个整数游戏天
    // v3.0.4 反馈①：新手任务固定 20 次点击（原 20~49 随机，配合下方奖励精确对齐线程 1 价格）
    const goal = 20;
    const reward = { kind: 'ep', amount: Math.max(50, Math.round(staffCost() - goal * clickMult())) };
    S.projects.push({
      type: 'click', name: '深渊初探', desc: '点击深渊之心 20 次',
      goal, progress: 0,
      startsAt: now, deadline: now + duration,
      reward, status: 'active', pendingAt: 0,
      clicksAt: S.totalClicks,
    });
    return true;
  }

  // v3.12.13：资源驱动任务——只在已解锁资源里随机挑一个（资源, 类型）组合
  // v2.8.2 反馈：把「已经在列表里」的同类型剔掉（active / pending 都算占位），
  //   于是同一时刻每种任务最多一条；全都占满时不刷，等既有任务领走或过期再补。
  const occupied = activeKindKeys();
  let avail = availableResKinds().filter(k => !occupied.has(`${k.key}.${k.metric}`));
  // v4.8.12 反馈②：晋升后资源清零——新一轮首个任务只从 EP 类抽，保证开局立刻能推进；
  //   后续任务由 availableResKinds 的「余额/产出可行性」门控继续兜底。
  if (opts.fresh) avail = avail.filter(k => k.key === 'ep');
  if (!avail.length) return false;
  const pick = avail[Math.floor(Math.random() * avail.length)];

  // v4.8.12 反馈：任务分级——先判定惩罚任务，再抽等级与整数天时长。
  //   普通任务 4 级（2~30 天，越高级越稀有、奖励越高、卡框颜色不同）；惩罚任务 2 级（黄/红）。
  const hasDebuff = now < S.buffUntil && S.buffMult < 1;
  const isPenalty = !hasDebuff && Math.random() < PROJECT_PENALTY_CHANCE;
  const tier = isPenalty ? pickWeightedTier(PROJECT_PENALTY_TIERS) : pickWeightedTier(PROJECT_TIERS);
  const durationMs = tierDurationMs(tier);
  // 目标窗口 = 任务时长的 40%：短任务与旧口径接近，超长任务的目标同步放大，避免白给。
  const windowSec = durationMs / 1000 * 0.4;

  // v4.2.9 反馈⑥：spend 类目标 = 产出速率代理会严重低估 RP——玩家攒一仓 RP 是为了
  //   买几十~几千 RP 的科技/研究升级，按「产出 × 窗口 × 0.4」估目标只给 1~5 RP，
  //   与实际消费节奏（单笔 8~180 RP）差两个数量级。改按消费能力口径：
  //   rp.spend 目标 = RP 上限 ×(0.35~0.55 随机)——攒大半仓花出去是真实玩法；
  //   gain 类仍按产出速率估（连续蒸馏产出稳定）。其它资源 spend 语义不变。
  const rate = resRatePerSec(pick.key, pick.metric);
  let goal;
  if (pick.metric === 'buy') {
    // v4.6.37 用户反馈：遗物收藏（dm.buy）目标恒 1——单件遗物 150 DM 起、净化节点同页 DM 计价，
    //   限时窗口内买 2 件不现实；其余 buy 类（基建扩张/理论推演/异兽扩充）维持 1-2 次购买。
    goal = pick.key === 'dm' ? 1 : 1 + Math.floor(Math.random() * 2);
  } else if (pick.metric === 'petlv') {
    goal = 1 + Math.floor(Math.random() * 2); // 相关升级：1-2 级升级
  } else if (pick.metric === 'petfeed') {
    goal = 1 + Math.floor(Math.random() * 2); // v4.6.32 反馈④：投喂 1-2 次
  } else if (pick.metric === 'petfood') {
    goal = 1 + Math.floor(Math.random() * 3); // v4.6.32 反馈④：囤粮 1-3 次
  } else if (pick.metric === 'petcare') {
    // v4.6.32 反馈④：陪伴目标按窗口的 30%~60% 折成游戏秒（出战且粮仓有粮即自然累计）
    // v4.6.47 用户反馈「陪伴散步不好完成」改版：①出战即陪伴（pets.js 去粮仓条件）；
    //   ②目标带下修到窗口的 15%~30%——偶尔带伙计出门就能完成，不再与粮食库存挂钩
    goal = Math.max(600, Math.round(windowSec * GAME_SEC_PER_REAL * (0.15 + Math.random() * 0.15)));
  } else if (pick.key === 'rp' && pick.metric === 'spend') {
    goal = Math.max(MIN_GOAL.rp, Math.round(rpCap() * (0.35 + Math.random() * 0.2)));
  } else if (pick.key === 'dm' && pick.metric === 'spend') {
    // v4.6.25 反馈②：DM spend 目标曾回落 MIN_GOAL=1——DM 无连续产出速率（探采开关常关），
    //   est=0 → 目标恒 1，而单件遗物 150 DM 起、用户实测单次升级 50 DM，任务形同秒过。
    //   改按消费能力口径（与 rp.spend 同思路）：DM 上限 ×(0.10~0.20)，
    //   下限抬到 20——够覆盖首件遗物 150 DM 的「攒一截去花」节奏，又不至于锁死低上限期。
    goal = Math.max(20, Math.round(dmCap() * (0.10 + Math.random() * 0.10)));
  } else {
    const est = (rate || 0) * windowSec * GOAL_FACTOR;
    goal = Math.max(MIN_GOAL[pick.key] || 10, Math.round(est));
  }

  // 记录进度基准快照：窗口内「增量」= 当前累加器 − 基准
  const acc = resAcc(pick);
  // v4.6.32 反馈④：pet* 任务与 petlv 同走快照口径（无累加器）
  const isPetMetric = pick.metric === 'petlv' || pick.metric === 'petfeed' || pick.metric === 'petfood' || pick.metric === 'petcare';
  const base = isPetMetric ? (pick.metric === 'petlv' ? petLevelSum() : petActBase(pick.metric)) : ((acc && acc[pick.key]) || 0);
  // v2.8.0 反馈⑥：一次性 kind 刷出即记账，避免过期后再次出现
  if (pick.once) {
    if (!S._projOnce) S._projOnce = {};
    S._projOnce[`${pick.key}.${pick.metric}`] = true;
  }

  const reward = isPenalty
    ? { kind: 'debuff', buffMult: tier.buffMult, dur: 0 }
    : rollReward(now, tier);
  S.projects.push({
    type: 'res', resKey: pick.key, metric: pick.metric,
    name: pick.name, desc: pick.desc,
    goal, progress: 0,
    startsAt: now, deadline: now + durationMs,
    reward, status: 'active', pendingAt: 0,
    base,
    tier: tier.id, tierName: tier.name, tierColor: tier.color, penalty: isPenalty,
  });

  // debuff 任务立即生效
  if (reward.kind === 'debuff') {
    S.buffMult = reward.buffMult;
    S.buffUntil = now + durationMs;
  }
  return true;
}

// v3.10.2 ①：任务终结单一真源——累计完成数 + 终止状态。
// 普通任务由 claimProject() 在玩家领取时调用；负面任务达成目标后由 tickProjects() 自动调用。
// 两条路径共用，避免「领取计数」与「自动结束」各自记一套口径。
function finishProject(p) {
  p.status = 'claimed';
  S.projectsDone = (S.projectsDone || 0) + 1;
}

// v2.0 P1 修复：tickProjects 返回本帧是否有状态变化（changed），由 main.js 主循环消费：
// changed === true 时置 dirty.projects 触发任务面板重绘。
export function tickProjects() {
  const now = gameNow(S);
  let changed = false;
  let autoDone = false; // 本帧是否有负面任务自动结束（需要落盘）
  const before = S.projects.length;
  for (const p of S.projects) {
    if (p.status !== 'active') continue;
    // v5.7（用户 12-18）：已解锁研究全部满级时，进行中的理论推演任务直接取消。
    if (p.type === 'res' && p.resKey === 'rp' && p.metric === 'buy' && !anyResearchUpgradeAvailable(S)) {
      p.status = 'expired';
      changed = true;
      if (logFn) logFn(`研究已全部满级，任务「${p.name}」已取消`, '');
      continue;
    }
    if (p.type === 'click') {
      p.progress = S.totalClicks - (p.clicksAt || 0);
    } else if (p.type === 'res') {
      // v3.12.13：进度 = 窗口内累加器增量（获取/消耗/购买）
      const acc = resAcc(p);
      // v4.6.32 反馈④：pet* 任务走乐园行为快照（投喂/囤粮/陪伴）
      const cur = p.metric === 'petlv' ? petLevelSum()
        : (p.metric === 'petfeed' || p.metric === 'petfood' || p.metric === 'petcare') ? petActCur(p.metric)
        : ((acc && acc[p.resKey]) || 0);
      p.progress = Math.max(0, cur - (p.base || 0));
    } else if (p.type === 'earn_ep') {
      // v3.12.13：旧档/测试兼容——earn_ep 进度按 earnedFull 口径（达上限后冻结）
      p.progress = p.earnedFullAt !== undefined
        ? (S.earnedFull || 0) - p.earnedFullAt
        : S.runEarned - (p.runEarnedAt || S.runEarned);
    }

    if (p.progress >= p.goal) {
      if (p.reward.kind === 'debuff') {
        // v3.10.2 ①：负面任务没有任何奖励可领，达成目标即自动结束并解除 DEBUFF。
        S.buffMult = 1; S.buffUntil = 0;
        finishProject(p);
        autoDone = true;
        if (logFn) logFn(`任务「${p.name}」已结束，产能限制解除`, 'good');
      } else {
        p.status = 'pending'; p.pendingAt = now;
      }
      changed = true;
    }
    if (now > p.deadline) {
      p.status = 'expired'; changed = true;
      if (p.reward.kind === 'debuff') { S.buffMult = 1; S.buffUntil = 0; }
      // v2.5.6 review：任务过期不再静默消失——记一条日志便于追溯（奖励作废口径不变）
      if (logFn) logFn(`任务「${p.name}」已过期（奖励作废）`, 'bad');
    }
  }
  S.projects = S.projects.filter(p => {
    if (p.status === 'claimed' || p.status === 'expired') return false;
    // v3.10.2 ① 旧档兼容：改造前遗留的 pending 负面任务一并自动终结，不再要求玩家点领取。
    if (p.status === 'pending' && p.reward && p.reward.kind === 'debuff') {
      S.buffMult = 1; S.buffUntil = 0;
      finishProject(p);
      autoDone = true;
      return false;
    }
    if (p.status === 'pending' && now - p.pendingAt > PENDING_EXPIRE) return false;
    return true;
  });
  if (autoDone) save(S); // 与手动领取 claimProject() 同口径：终结即落盘
  if (S.projects.length !== before) changed = true;
  // v2.8.28：任务版无论任务状态如何（active 进行中 / pending 完成未领取）都占位——
  // 完成多个任务但未领取奖励时不再发放新任务，领取（claimed）或过期（expired）后才腾出位置。
  const occupiedCount = S.projects.length;
  // v4.8.12 反馈②：任务刷新减速——冷却 2 游戏天 + 0.5% 概率（原 1 游戏天 + 1%）
  if (occupiedCount < maxProjects() && now - lastSpawnAt > PROJECT_SPAWN_COOLDOWN && Math.random() < 0.005) {
    if (spawnProject()) changed = true; // v2.8.2：同类型已占位时不刷，也不触发重绘
  }
  return changed;
}

export function claimProject(p) {
  if (p.status !== 'pending') return { ok: false };
  const r = p.reward;
  let epGained = 0;
  // v2.1 D1：EP 奖励走统一入口 addEp（受存储上限约束 + 统一记账）
  if (r.kind === 'ep') epGained = addEp(r.amount);
  else if (r.kind === 'rp') {
    // v2.8.27 ②：RP 上限；v2.8.28 修复：统一用 anchorDone 口径（resDiscovered.rp 无写入点曾导致 RP 奖励永远走回退）
    if (anchorDone('rp', S)) addRp(r.amount);
    else epGained = addEp(Math.min(r.amount * 100, epStorageCap()));
  }
  else if (r.kind === 'buff') { S.buffMult = r.buffMult; S.buffUntil = gameNow(S) + r.dur * 1000; }
  // v3.8.0 review 修复：领取成功才计入累计完成数（此前只有暂停回程会 ++，在线正常游玩
  // 达成目标 → 手动领取永远为 0，章节 25 / 政策 observe / 成就 projects50 / 编排解锁全部不可达）。
  // v3.10.2 ①：收敛到 finishProject()，与负面任务自动结束共用同一计数入口。
  finishProject(p);
  save(S); // v2.8.28 修复：领取即落盘——消除 5s 节流保存窗口（领取后刷新不再丢失奖励）
  return { ok: true, epGained, amount: r.kind === 'ep' ? r.amount : 0 };
}

// v2.4.1：任务目标规范化——启动时对存量 earn_ep 任务重算（旧档/旧公式产生的
// 百万级目标与长小数按新基准 ≤10 分钟半程产出收敛；进度保持，不越界不误判）。
// v3.12.13：res / click 任务自带合理目标，仅旧 earn_ep 遗留任务需要规范化。
export function normalizeProjectGoals() {
  const cps = computeCps();
  const capGoal = Math.max(100, Math.round(cps * 600 * 0.5));
  for (const p of S.projects) {
    if (p.type !== 'earn_ep' || p.status === 'claimed' || p.status === 'expired') continue;
    if (!Number.isInteger(p.goal) || p.goal > capGoal) {
      p.goal = capGoal;
      if (p.progress > p.goal) p.progress = p.goal;
    }
  }
}

export function rewardText(r) {
  if (r.kind === 'ep') return `+${fmt(r.amount)} EP`;
  if (r.kind === 'rp') return `+${r.amount} RP`;
  if (r.kind === 'buff') return `${r.dur / 60}分钟全局+${Math.round((r.buffMult - 1) * 100)}%`;
  return `任务期间产出-${Math.round((1 - r.buffMult) * 100)}%`;
}
