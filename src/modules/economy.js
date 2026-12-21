import { S } from '../state.js';
import { gameNow } from '../core/time.js'; // 5.3：临时增益/休眠补偿走游戏时钟
import { returnGiftActive } from '../core/returnGift.js'; // v5.1.8：回归礼包乘区
import { clampCappedResources } from '../core/stateSchema.js';
import { UPGRADES } from '../data/upgrades.js';
import { ETERNALS, esCost as _esCost } from '../data/eternals.js';
import { PETS, petBaseMult, petOwnedBaseMult, PET_OWNED_RATIO, petLevelMilestoneMult, petsStarving, petKindOf, petFedIds } from '../data/pets.js';
import { moodMultFor, HYPER_CONVERTER_ID } from '../data/threads.js';
import { crewPush } from './crew.js';
import { BALANCE, hatchCfgFor } from '../data/balance.js';
import { policyMult, POLICY_KEY_LABEL } from '../data/policies.js';
import { devotionMult, faithCap } from '../data/religions.js';
import { faithDrainPerSec } from './religions.js';
import { orgRecruitDiscount } from '../data/faithCampaigns.js'; // v4.6.28 丁：组织等级反哺招募价 // v4.4.0 P2：驻扎线程 EP 耗速并入顶栏汇总
import { fxValue, fxBest } from '../core/effectEngine.js';
import {
  geomCostBase, geomCostRaw, bulkGeomCost, compoundBuff, geomSeriesSum,
} from '../core/pricing.js';
import { lineRule, lineFlag, LINE_RULE_KEYS as K } from '../core/lineRules.js';
import { researchMult } from '../core/research.js';
import { orchestrationMult } from '../core/orchestration.js';
import { resonanceEffectMult } from '../core/resonance.js';
import { V21_BUILDINGS, buildingCostV21 } from '../data/buildings.js';
import { esCapForChapter, ppQuotaLeft, esQuotaLeft } from '../data/rewardCaps.js';
import { prestigeNeedFor, compressCps, cpsCapFor } from '../data/curve.js';
import { prestigeGainOf, esGainOf } from '../core/prestigeMath.js';
import { rankOf, rankPassivePoints, protocolEffects } from '../core/meta.js'; // 5.3：职级被动 / PP 开局协议
import { relicMult } from '../data/relics.js';
import { mirrorGlobalMult, mirrorOfflineMult } from './mirror.js';
import {
  shapeGlobalMult, shapeRpMult, shapeOfflineMult, shapeDmMult, shapeCapMult,
} from '../data/shapes.js';
import {
  threadBindOutputFactor, threadBindSalaryFactor, converterThreadBoost,
  leaderGlobalMult, threadLevel, threadLevelMult, converterEnabled, leaderLvOf,
} from './threadBinding.js';
import { fmt, fmtRes, fmtTime, fmtRatePerDay} from '../core/format.js';

 // v3.10.2 ④：上限回落后的余额钳制（纯函数）




 // v3.1.0 反馈③：班组流水（吞噬吞没线程）



 // v2.8.30 ③：信仰生产 EP 消耗（悬浮/禁购）

 // 纯价格内核：几何单价/批量/幂律/复利/等比级数和
 // v3.7.0：线专属效果唯一入口
 // v3.7.0：研究读侧下沉到 core
export { researchMult };
 // v3.8.0：效能编排读侧（ep / dm 标准乘区）

 // v4.6.0：晋升奖励限幅 + 章节奖励配额

 // v4.6.2：纯计算层（公式与状态解耦） // v4.6.1：晋升曲线常量单一真源
 // v2.7.0：深渊遗物乘区（古卷/虚眼/罗盘）
 // v2.5.0：镜像协议乘区（全局 / 离线）
 // v3.3.0 线程绑定系统 // v3.3.2 反馈③：工坊消耗与开关同口径 // v4.3.21 反馈⑥：领导等级消耗

const B = BALANCE;

// ========== 基础查询 ==========
export function totalOwned(st = S) { return Object.values(st.upgrades).reduce((a, b) => a + b, 0); }
export function techCount(st = S) { return Object.keys(st.tech).length; }
export function hasTech(id, st = S) { return !!st.tech[id]; }
export function elv(id, st = S) { return st.eternal[id] || 0; }
export function esCost(e, st = S) { return _esCost(e, st.eternal); }
export function petCount(st = S) { return Object.keys(st.pets).length; }

// ========== 异兽乘数 ==========
export function activePetIds(st = S) {
  return st.activePets.filter(id => st.pets[id]);
}

export function petMult(key, st = S) {
  // v3.13.0 口径（v4.6.50 双轨废止）：出战型 = 出战 ∧ 未休战才满额，待命/断粮一律零加成；
  //   常驻型 = 在册即满额，断粮退 ×0.4 档（PET_OWNED_RATIO 仅剩这一个用途）。
  //   经验停摆口径不变（gainPetExp 的 petStarving 早退仍在）；
  //   休战人口口径 = 出战者 + 在册常驻型（petFedIds）。
  const active = activePetIds(st);
  const fed = petFedIds(st);
  const starving = petsStarving(st.petFood, fed.length);
  let m = 1;
  for (const id of Object.keys(st.pets)) {
    const p = st.pets[id];
    if (!p) continue;
    const isActive = active.includes(id);
    const shareBase = p.mixed ? (p.mixed[key] || 1) : petBaseMult(id, key);
    // 融合宠常驻份同口径（加成部分 ×0.4）；非融合走 data 层（base=1 的键恒 1，不产生惩罚）
    const ownedShare = p.mixed
      ? (shareBase === 1 ? 1 : Math.round((1 + (shareBase - 1) * PET_OWNED_RATIO) * 100) / 100)
      : petOwnedBaseMult(id, key);
    const isRes = petKindOf(id, p) === 'resident';
    const inService = isRes ? true : isActive; // 常驻型在册即服役
    // v3.13.0：出战型废除常驻份（v4.6.50 双轨废止）——不出战或断粮 = 零加成，上阵才有价值；
    //   常驻型保持「在册满额，断粮退 ×0.4 档」。eff===1 一律跳过（融合宠待命也不再残留等级乘区）。
    const eff = (inService && !starving) ? shareBase : (isRes ? ownedShare : 1);
    if (eff === 1) continue;
    const levelMult = 1 + p.level * 0.02;
    // v3.7.0：25/50/80/100 级里程碑此前只存在于 UI 文案与一份死实现里，真实产出未计入 → 补齐
    const mileMult = petLevelMilestoneMult(p.level);
    const genMult = 1 + (p.gen - 1) * 0.5 * (1 + elv('fuse', st) * 0.1);
    let pm = eff * levelMult * genMult * mileMult;
    if (st.runTalent === 'pet_master' && key === 'global') pm *= 2;
    pm *= (1 + elv('pet', st) * 0.08);
    // v4.2.0 组织时代：自然亲和分支已退役（原 pm ×2）
    // v3.7.0：信仰线「圣宠庇佑」——只放大「实际生效的异兽」加成。
    // 必须放在循环内：旧版硬编码也是逐宠放大；若放到 return 上，
    // 没有任何异兽时 m=1 也会被乘 1.10，等于凭空白送全局产出（30 天浏览器对照实测比值 3.3 而非 3）。
    pm *= lineRule(K.PET_MULT, 1, st);
    m *= pm;
  }
  return m;
}

export function bondMult(st = S) {
  return 1 + petCount(st) * 0.01;
}

// ========== 深渊潮汐（v2.0 §2） ==========
export function tidePhaseInfo(idx, st = S) {
  const phases = BALANCE.tide.phases;
  return phases[idx % phases.length];
}

// 相位共鸣：增强当前相位的增益、削弱减益。
//   - 增益：产出/薪资/正面事件时长向上放大，科技价/航行时间/负面事件权重向下放大；
//   - 减益：以 boost 为分母向 1 收敛（负面更轻），不反向超过 1。
function amplifyTideBenefit(key, m, boost) {
  if (!(boost > 1) || m === 1) return m;
  const higherBetter = key === 'ep' || key === 'salary' || key === 'eventGoodDur';
  const lowerBetter = key === 'techCost' || key === 'expeditionTime' || key === 'eventBad';
  if (!higherBetter && !lowerBetter) return m;
  if (higherBetter) {
    return m > 1 ? 1 + (m - 1) * boost : 1 - (1 - m) / boost;
  }
  return m < 1 ? 1 - (1 - m) * boost : 1 + (m - 1) / boost;
}
export function tideMultForPhase(key, phaseIdx, st = S) {
  const ph = tidePhaseInfo(phaseIdx, st);
  // v2.8.4：零熵协议——潮汐负面效果减半（不再免疫，只减缓）
  // v3.7.0：秩序线「逻辑稳流」在此叠加规则（与科技取同一 soften 通道，不重复乘算）
  const soften = lineRule(K.TIDE_NEGATIVE, hasTech('zero_entropy', st) ? 0.5 : 0, st);
  const halve = (m) => (soften > 0 && m !== 1) ? (m < 1 ? 1 - (1 - m) * soften : 1 + (m - 1) * soften) : m;
  let m = 1;
  if (key === 'ep') m = halve(ph.epMult);
  else if (key === 'salary') m = halve(ph.salaryMult);
  else if (key === 'techCost') m = halve(ph.techCostMult);
  else if (key === 'eventBad') m = halve(ph.eventBadWeight);
  else if (key === 'eventGoodDur') m = halve(ph.eventGoodDur);
  else if (key === 'expeditionTime') m = halve(ph.expeditionTimeMult ?? 1);
  const cur = ((Number(st && st.tidePhase) || 0) % 4 + 4) % 4;
  const target = ((Number(phaseIdx) || 0) % 4 + 4) % 4;
  if (target !== cur) return m;
  return amplifyTideBenefit(key, m, resonanceEffectMult(st));
}

export function tideMult(key, st = S) {
  return tideMultForPhase(key, st.tidePhase, st);
}

// ========== 矩阵腐化（v2.0 §3） ==========
// v3.7.0：腐化上限统一由故事线规则给出（深渊线「混沌容器」抬高上限），
//   delve.js / rift.js 的三处硬编码 Math.min(100, ...) 也改走本函数，避免口径分叉。
export function corruptionCap(st = S) {
  return lineRule(K.CORRUPTION_CAP, BALANCE.corruption.max, st);
}

export function corruptionPenalty(st = S) {
  const c = Math.max(0, Math.min(corruptionCap(st), st.corruption || 0));
  if (c === 0) return 1;
  let per = BALANCE.corruption.penaltyPerPercent;
  if (hasTech('entropy_reduce', st)) per /= 1.5;
  if (hasTech('zero_entropy', st)) per /= 1.25; // v2.8.4：零熵协议（-25%，不再免疫级 -50%）
  per *= lineRule(K.CORROSION_SLOW, 1, st);   // v3.7.0：信仰线「神迹之躯」腐化积累惩罚 -25%
  const raw = Math.max(BALANCE.corruption.penaltyFloor, 1 - c * per);
  return lineRule(K.CORRUPTION_PENALTY, raw, st); // v3.7.0：秩序线「熵减护盾」
}

export function purifierCleanRate(st = S) {
  let total = 0;
  for (const p of BALANCE.corruption.purifiers) {
    const n = st.upgrades[p.id] || 0;
    if (n === 0) continue;
    total += p.rate * n;
  }
  // v3.7.0：信仰线「信仰中和」——有 FP 时净化效率 +20%（不改变「无节点则无净化」的前提）
  return lineFlag(K.FAITH_PURIFY, st) ? total * 1.2 : total;
}

// ========== v2.1.1 P1-B：腐化 tick（自 main.js 迁出，便于数值自测） ==========
// 口径（质检 10.4 并存方案，v2.2 缺陷B修订）：挂机 tick 产出在 main.js 走「先加后截」——
// 先全额入账，溢出部分在此按比例累积腐化（恢复 v2.0 设计本意），最后截断到存储上限；
// 一次性入口（点击/任务/事件/远征/离线）仍走 addEp(st) 直接截断，不产腐化。
// v2.2 缺陷B修复：两条路径的溢出 EP 均不再丢弃，统一经 accountEpOverflow 记入溢出池（5% 转 RP）。
export function tickCorruption(dt, st = S) {
  const cap = epStorageCap(st);
  const overflow = Math.max(0, st.ep - cap);
  // v2.8.21 ⑥：EP 达到上限后不再产生腐化（溢出只记入溢出池 5% 转 RP；腐化仅来自深入裂隙与负面政策）
  // v2.8.20 ①：深入裂隙期间净化豁免——净化不可盖过深入腐化速率（否则腐化被清到 0、深入进度条消失且「净化>腐化」失衡）
  // v2.9.0：吞噬倒计时期间净化节点同样被深渊压制（被动净化不得偷偷解除倒计时——倒计时一旦启动即锁定，
  // 唯二解除路径：主动净化（消耗 EP）将腐化压至满额以下，或倒计时终结后的命运抉择）
  const clean = (st.riftExpedition || st._collapseAt || st._collapseChoicePending ? 0 : purifierCleanRate(st)) * dt;
  if (clean > 0) st.corruption = Math.max(0, (st.corruption || 0) - clean);
  if (overflow > 0) {
    // v2.2 缺陷B修复：超 cap 存量 EP 不再直接丢弃，走与 addEp 相同的溢出池口径
    st.ep = cap;
    accountEpOverflow(overflow, st);
  }
  tickCollapse(dt, st); // v2.8.3：深渊吞噬判定（腐化满额 + EP 触顶 → 线程出逃 → 崩溃）
}

// ===== v2.8.3 深渊吞噬（轮回失败机制）=====
// v2.9.0 重做：腐化满额（≥100%）→ 60s 崩溃倒计时（稳定协议科技 180s），倒计时一旦启动即锁定——
// 倒计时期间被动净化被深渊压制（此前净化节点同帧把腐化清到 100 以下 → 倒计时秒取消 → 实际永不触发，Bug 根因）；
// 唯二解除：① 主动净化（消耗 EP）压至满额以下；② 倒计时终结 → 命运抉择（贿赂深渊 / 同归于尽）。
// 倒计时/抉择/崩溃期间，晋升与轮回均被深渊锁定（转生不可脱离深渊）。
let collapseLogFn = null, collapseToastFn = null, collapseChoiceFn = null;
// v2.8.4：深渊吞噬倒计时基准 5 分钟（稳定协议科技 +2 分钟）
export function setCollapseHooks(logFn, toastFn, choiceFn, st = S) { collapseLogFn = logFn; collapseToastFn = toastFn; collapseChoiceFn = choiceFn || null; }
export function collapseRemainMs(st = S) {
  if (st.collapsed) return 0;
  if (!st._collapseAt) return null;
  return Math.max(0, st._collapseAt - gameNow(st));
}

// v2.8.4：长线科技乘数（各故事线终局研究：公理偏移/深渊意志/圣物科技 → 全局 ×1.1）
export function techGlobalMult(st = S) {
  let m = 1;
  if (hasTech('axiom_shift', st)) m *= 1.1;
  if (hasTech('abyss_will', st)) m *= 1.1;
  if (hasTech('sacred_tech', st)) m *= 1.1;
  return m;
}
// v2.8.4：虚空视界——深潜产出 +25%
export function delveTechMult(st = S) { return hasTech('void_sight', st) ? 1.25 : 1; }
// v2.8.4：神启之光——信仰产出 +25%
export function faithTechMult(st = S) { return hasTech('divine_light', st) ? 1.25 : 1; }
// v2.8.22 ⑦：深渊吞噬倒计时 60 秒基准（稳定协议 +2 分钟 → 180s）；tickCollapse 同源
// 旧 v2.8.4 语义（300s/420s）已废弃，数值同步 60s 口径
// v2.8.4：稳定协议——深渊吞噬倒计时 +2 分钟（60s → 180s）
export function collapseMs(st = S) { return hasTech('stable_protocol', st) ? 180000 : 60000; }

// v2.8.4：ES 发现锚点（首次晋升获得 ES 时点亮；未解锁前永恒矩阵区块不显示）
export function discoverEs(st = S) {
  if (!st.resDiscovered) st.resDiscovered = {};
  st.resDiscovered.es = true;
}
export function esDiscovered(st = S) {
  return !!(st.resDiscovered && st.resDiscovered.es);
}

// v3.7.0：研究点升级读侧已下沉到 core/research.js（供 policies.js 等数据层复用，避免循环依赖）。
// 此处再导出保持既有 `from './economy.js'` 的 import 兼容。

// v2.8.4：深渊遗存（跨轮回携带建筑）读侧
export function legacyLv(id, st = S) { return (st.relicLegacy && st.relicLegacy[id]) || 0; }
export function legacyGlobalMult(st = S) { return 1 + legacyLv('relic_core', st) * 0.25; }
export function legacyCapMult(st = S) { return 1 + legacyLv('relic_vault', st) * 2.0; }
export function legacyRiftMult(st = S) { return 1 + legacyLv('relic_anchor', st) * 0.25; }
export function tickCollapse(dt, st = S) {
  if (st.collapsed) return;
  if (st._collapseChoicePending) return; // 抉择弹框打开中（计时已被模态暂停冻结）
  // v2.9.0：倒计时一旦启动即锁定——腐化回落不再取消（被动净化在倒计时期间已被压制）；
  // 仅主动净化（cancelCollapse）或终结抉择可解除
  if (!st._collapseAt) {
    if ((st.corruption || 0) < (BALANCE.corruption.max || 100)) return;
    st._collapseAt = gameNow(st) + collapseMs(st); // 60 秒倒计时（稳定协议 180s），游戏时钟（暂停冻结）
    st._collapseTimer = 0;
    if (collapseLogFn) collapseLogFn('⚠️ 深渊吞噬倒计时启动：已被深渊腐化，崩溃临近——主动净化（消耗 EP）可自救，转生无法脱离', 'bad');
    if (collapseToastFn) collapseToastFn('⚠️ 深渊吞噬倒计时：已被深渊腐化——主动净化自救，或直面终结');
    return;
  }
  // 每 20s 吞没 1 线程（倒计时中的氛围压迫；不再因出逃殆尽提前崩溃——终结只由倒计时触发）
  st._collapseTimer = (st._collapseTimer || 0) + dt;
  if (st._collapseTimer >= 20 && (st.cultists || []).length > 0) {
    st._collapseTimer = 0;
    const lost = st.cultists.pop();
    if (collapseLogFn) collapseLogFn(`[深渊吞噬] 线程【${lost.name}】被深渊吞没（倒计时中）`, 'bad');
    crewPush(`【${lost.name}】被深渊吞没${lost.earned ? `（累计贡献 ${fmt(lost.earned)} EP）` : ''}`, 'bad'); // v3.1.0 反馈③：班组流水
    if (collapseToastFn) collapseToastFn(`🌊 线程【${lost.name}】被深渊吞没！`);
  }
  // 倒计时终结 → 命运抉择（贿赂深渊 / 同归于尽；弹框由 main.js 接管，期间一切计时暂停）
  if (gameNow(st) >= st._collapseAt) {
    st._collapseAt = null;
    st._collapseTimer = 0;
    st._collapseChoicePending = true;
    if (collapseLogFn) collapseLogFn('深渊吞噬倒计时终结：深渊将你拖入矩阵之底——做出你的抉择', 'bad');
    if (collapseChoiceFn) collapseChoiceFn();
  }
}

// 主动净化自救：倒计时中将腐化压至满额以下 → 解除吞噬倒计时（唯一的倒计时自救路径）
export function cancelCollapse(st = S) {
  if (!st._collapseAt) return false;
  st._collapseAt = null;
  st._collapseTimer = 0;
  return true;
}

// ===== v2.9.0 优化①：主动净化经济——消耗 EP 净化腐化，腐化越严重析出 DM 越多（平方曲线） =====
export function purgeCostFor(cutPct, st = S) { // EP 成本 = 存储上限 × 0.6% × 净化百分点（净化 50% ≈ 30% 上限）
  return Math.ceil(epStorageCap(st) * (BALANCE.corruption.purge?.epCostPerPct || 0.006) * cutPct);
}
export function purgeDmFor(cutPct, st = S) { // DM 析出 = cut² × 0.02（50% → 50 DM；10% → 2 DM——越严重越丰厚）
  return Math.round(cutPct * cutPct * (BALANCE.corruption.purge?.dmPerPctSq || 0.02) * 100) / 100;
}

// v3.12.0 反馈⑫：职级加速资源发展的唯一真源。
// v4.2.X 软递减：前 softCap 点维持 +perPoint%/点（早期手感不变），超出部分按 sqrt 减速。
// 5.3：PP 不再买永久乘区——原软上限保留为「职级被动」，入参由职级推导，PP 只做开局协议预算。
export function prestigeBoost(st = S) {
  const c = BALANCE.prestigeBoost;
  const pp = rankPassivePoints(rankOf(st));
  if (pp <= c.softCap) return 1 + pp * c.perPoint;
  const over = pp - c.softCap;
  return 1 + c.softCap * c.perPoint + c.perPoint * c.tailScale * Math.sqrt(over);
}

// ========== 全局乘数 ==========
export function globalMult(st = S) {
  let m = prestigeBoost(st);
  // v2.1 建筑驱动：全局加法（预热节点/效能尖塔/调度中枢 Σ +2%~+50%/级）
  // 与全局乘算（双倍工坊 ×1.25^级、锚链 ×1.5~1.8^级）全部来自效果引擎；科技=解锁钥匙，不再参与乘数计算
  m *= (1 + fxValue('globalAdd'));
  m *= policyMult('collab'); // v2.8.6 B2a：协作网络——协作加成 ×1.2
  m *= fxValue('globalMul');
  if (st.runTalent === 'sharp') m *= 1.5;
  m *= (1 + elv('eff', st) * 0.05);
  m *= petMult('global', st);
  m *= bondMult(st);
  // v5.3.1：P房「深渊视觉 全局 +25%」删除——P房只承载赛车链，不再改全局产出。
  // v4.2.0 组织时代：日耀/全知分支已退役（原 ×2 / ×10，全局乘区补偿=P4 世界侧 T2~T4 产线）
  // v2.5.7 宗教：圣印等级全局加成（+8%/级，线性；软上限前生效）
  const rlSeal = st.religion && st.religion.seal ? st.religion.seal : 0;
  if (rlSeal > 0) m *= (1 + 0.08 * rlSeal);
  // v2.6.0 深潜：虚空强化——全局 EP ×1.10/级（终局乘区，软上限前生效）
  if (st.delve && st.delve.up && st.delve.up.void > 0) m *= Math.pow(1.10, st.delve.up.void);
  // v4.2.0 组织时代：圣战军已退役（原全局 ×1.12/级，功能并入 P3 对抗）
  // v2.7.0 遗物：深渊古卷——全局产出 +8%/级（DM 超长线消费）
  m *= relicMult('tome');
  // v2.5.0：镜像协议——契约悬赏 / 算力回收 / 议席 / 三席齐永久加成
  m *= mirrorGlobalMult();
  if (!isFinite(m)) m = 1;
  // v2.0 §1.3 软上限：m > 5000 → 5000 + sqrt(m - 5000) * 70
  // v2.7.4 ③：深渊之心实装——腐化峰值 >100% 后每 10% 转化 +5% 全局产出
  // （峰值驱动：净化节点清除当前腐化不影响峰值，压制路线与腐化收益路线互不抵消）
  if (hasTech('abyss_heart', st) && (st.corruptionPeak || 0) > 100) {
    m *= 1 + Math.floor(((st.corruptionPeak || 0) - 100) / 10) * 0.05;
  }
  // v2.7.3 ⑤：轮回回响全局乘区（每点 +5%，跨轮回保留；克制：来源有限、升级贵）
  m *= echoMult(st);
  // v2.8.6 B1a/B2a：虔诚全局加成（软上限）+ EP 政策（集权/苦行/富足）
  m *= devotionMult();
  m *= policyMult('ep');
  m *= policyMult('global'); // v2.8.6 B2a：牺牲——全局 -10%
  m *= leaderGlobalMult(); // v4.3.25 反馈③：领导全局加成线性口径——Lv1 +1%，每级 +0.01 个百分点
  m *= researchMult('crew'); // v4.3.14 反馈②：班组扩编（rp_crew）乘区改挂全局——原只放大领导加成
  // v3.4.6 反馈③：星际燃料模式——5.3 起只在星际内部放大 CPS/航行，不再进入全局乘区。
  // v3.7.0：线专属全局乘区统一走规则表，并置于软上限「之前」。
  //   旧版信仰线 ×3 写在压缩之后，等于绕过防无限滚钳制（本次 review 修复的数值缺陷）。
  m *= lineRule(K.GLOBAL_MULT, 1, st);
  if (lineFlag(K.SYMBIOSIS, st)) m *= 1.05; // 深渊线「共生」：高腐化时的小额回报
  m *= shapeGlobalMult(st); // v5.x 异形·拂泽：随组织解锁显形，固定全局加成
  if (m > B.softCapThreshold) {
    m = B.softCapThreshold + Math.sqrt(m - B.softCapThreshold) * B.softCapFactor;
  }
  return m;
}

// v2.7.3 ⑤：轮回回响——全局倍率 = 1 + echoPerPoint×回响 + 回响升级（echo_global，×1.3/级）
// v4.2.X：0.05 提到 BALANCE.reincarn.echoPerPoint 单一真源（文案/测试同读）。
export function echoMult(st = S) {
  let m = 1 + (st.abyssEcho || 0) * (BALANCE.reincarn?.echoPerPoint ?? 0.05);
  const glv = (st.echoUpgrades && st.echoUpgrades.echo_global) || 0;
  if (glv > 0) m *= Math.pow(1.3, glv);
  return m;
}
// v2.7.3 ⑤：回响特殊升级等级（细分系统加成用）
// v2.7.4 ⑦：RP 蒸馏效率——主动消耗 EP 转化 RP（主源）
// v5.0 反馈：删除「效率递增」（越产越贵）——蒸馏与自动产出均按恒定基准结算。
export function rpProdPerSec(st = S) {
  const n = (st.upgrades && st.upgrades.atrium) || 0;
  if (n < 1 || !converterEnabled('atrium')) return 0;
  // v3.4.6 反馈⑤：班组加成对蒸馏产出的放大封顶 ×2——绑定线程的等级/职业乘区曾无上限叠乘
  // （十几条绑定线程 ×14 时实际汇率被压到 1/14，RP 获取过快且卡面显示 +0 RP/s），现钳制后口径自洽
  // v3.12.0 反馈⑫：职级点同样加速 RP 这类独立资源产出（不只 EP）
  // 5.3：PP 开局协议「研究优先」改写 RP 产出乘区
  return (BALANCE.atrium.rate || 0.15) * n * Math.min(converterThreadBoost('atrium'), 2) * prestigeBoost(st) * protocolEffects(st).rpMult * shapeRpMult(st);
}
export function rpDistillRate(st = S) {
  const lv = st.upgrades['rp_distill'] || 0;
  // v2.8.6：星渊罗盘「研究点转换效率 +10%/级」接线（v2.8.2 改 desc 后漏接，效率提升 = 所需 EP 减少）
  const compass = (st.relics && st.relics.compass) || 0;
  const eff = 1 + compass * 0.10;
  // v5.0 反馈：删除「效率递增」——RP 产出/蒸馏不再随产量越产越贵，恒定 10000 EP/RP 基准。
  return 10000 / Math.pow(1.06, lv) / eff; // v5.0：蒸馏塔减耗幅度减半（原 1.12）
}
export function echoLv(id, st = S) {
  return (st.echoUpgrades && st.echoUpgrades[id]) || 0;
}
// v2.9.0 大项②：回响·仓储共鸣（EP 上限 ×1.25/级）——跨轮回长线
// v5.0 反馈：删除「薪酬共鸣」与 echoWageMult（薪资不再有任何减免来源）。
export function echoStorageMult(st = S) { return Math.pow(1.25, echoLv('echo_storage', st)); }

export function costMult(st = S) {
  let m = 1;
  // v4.8.10 反馈⑥：EP 获取乘区大幅削减后，升级/建筑成本统一下调 15%，保住章节节奏
  m *= 0.85;
  // v2.1 建筑驱动：成本折扣族（议价坊 ×0.98^级 ~ 采购总署·极 ×0.88）
  m *= fxValue('costMul');
  if (st.runTalent === 'thrift') m *= 0.8;
  m *= Math.max(0.1, 1 - elv('cost', st) * 0.02);
  // v4.2.0 组织时代：创世枢机分支已退役（原成本 ×0.8）
  // v3.7.0：秩序线「协议折扣」
  return lineRule(K.COST_MULT, m, st);
}

export function focusCostMult(st = S) {
  // v2.1 建筑驱动：专注心核（1 级 ×0.75）；v2.8.30：focus_opt 科技直接生效（解锁后成本 -25%，与建筑叠加）
  return fxValue('focusCost') * (st.tech && st.tech.focus_opt ? 0.75 : 1);
}

export function clickMult(st = S) {
  let m = 1; // v2.8.17 ⑦：专注等级不再加成点击（效果迁移至线程产出）
  // v2.1 建筑驱动：指尖力场族（初/中/深/极，×1.5~×5 每级乘算）；click_up 改钥匙
  m *= fxValue('clickMul');
  m *= prestigeBoost(st);
  if (st.runTalent === 'foc') m *= 5;
  m *= (1 + elv('click', st) * 0.1);
  m *= petMult('click', st);
  if (gameNow(st) < st.clickBuffUntil) m *= st.clickBuffMult;
  return m;
}

export function offlineRate(st = S) {
  // v4.2.4 反馈②：离线收益默认 0——研究「远程协作」（offline1，自带 40% 基线）后才起效；
  //   v5.1.8：离线升级（效率 I~III）已下线，效率只由天赋/研究/遗物/镜像/异兽叠加。
  let m = 0;
  if (hasTech('offline1', st)) m = 0.4; // 钥匙科技自带 40% 档（PM §1.1 保留为前置）
  m = Math.max(m, fxValue('offlineRate')); // v2.1 建筑驱动：三档信号塔 60%/100%/200% 取最大不叠加
  if (st.runTalent === 'longlife') m *= 1.5;
  if (st.runTalent === 'off_exp') m *= 2;
  m += elv('off', st) * 0.05;
  // v5.1.8：离线升级（off_eff1~3）已整条下线——离线效率只剩「远程协作」基线 + 天赋/研究/遗物/镜像/异兽
  m *= petMult('offline', st);
  // v4.2.0 组织时代：刺客分支已退役（原离线 ×1.5）
  // v2.7.0 遗物：虚空之眼——离线效率 +12%/级（DM 超长线消费）
  m *= relicMult('eye');
  // v2.6.0 深潜：星辰余烬——离线上限 ×(1+20%/级)（终局突破 3.0 上限）
  const ember = (st.delve && st.delve.up && st.delve.up.ember) || 0;
  return Math.min(m, 3.0 * (1 + 0.2 * ember));
}

export function offlineCap(st = S) {
  let h = 8;
  h = Math.max(h, fxValue('offlineCap')); // v2.1 建筑驱动：延时缓存站 16h/24h 取最大（v3.4.5 起建筑已删，旧档兜底）
  // v5.1.8：离线升级 off_cap1/off_cap2 已下线——基线固定 8 小时（=48 游戏天）。
  //   真正卡住实发的是 EP 存储上限，抬离线上限对玩家没有可见收益，故不再出售。
  h += elv('off2', st) * 4;
  return Math.min(h, 10) * 3600; // v3.4.6 反馈⑧：离线上限硬封顶 10 小时
}

// v3.2.4 反馈⑤：离线效率统一口径 = 基础率（天赋/永恒离线/遗物等）× 离线协议研究（+12%/级）——
// 原面板展示/暂停预览/暂停结算漏乘 researchMult('offline')，「离线协议」升级后当前离线效率不涨
export function offlineEffRate(st = S) {
  return offlineRate(st) * researchMult('offline') * mirrorOfflineMult() * shapeOfflineMult(st); // v2.5.0：冷存储 + 静谧议席；v5.x 异形·约印
}

export function ppMult(st = S) {
  // v2.1 建筑驱动：轮回圣殿 ×√2/级（满 2 级 ×2）+ 传奇职级殿 ×3 = 满级 ×6
  return fxValue('ppMul');
}

export function projRewardMult(st = S) {
  let m = 1;
  m *= (1 + fxValue('projRewardAdd')); // v2.1 建筑驱动：项目督导室 +50%/级
  if (st.runTalent === 'proj') m *= 2;
  m *= (1 + elv('proj', st) * 0.1);
  return m;
}

export function eventFreqMult(st = S) {
  let m = 1;
  m *= (1 + fxValue('eventFreqAdd')) * fxValue('eventFreqMul'); // v2.1 建筑驱动：机会感知器/幸运星云/事件潮汐所
  if (st.runTalent === 'agile') m *= 2;
  m *= (1 + elv('event', st) * 0.05);
  m *= petMult('event', st);
  // v4.2.0 组织时代：圣殿骑士分支已退役（原事件频率 ×2）
  return m;
}

// v4.2.X：critRate 死导出已删除（期望乘算走 critExpectedMult，暴击率本身从未被消费）。
// v2.1：自动暴击期望乘算（独立掷骰期望值连乘：+9% 与 +45% 同时持有 = ×1.585），进 computeCps
export function critExpectedMult(st = S) {
  // 无暴击建筑时 fxValue('crit') 返回 null（聚合 def），乘算侧必须兜底为中性值 1
  // —— 否则 m *= null 把 computeCps 整体清零（browser-v21 线程产出归零的根因）
  return fxValue('autoCrit') ?? 1;
}

export function esGain(st = S) {
  // v4.6.0：ES 改为中期货币——第 5 章起才在晋升时发放。
  // v4.6.2 重构：计算进入 core/prestigeMath.js#esGainOf，这里只做章节门与入参收集。
  if ((parseInt(String(st.chapter || '1'), 10) || 1) < 5) return 0;
  return esGainOf({
    runEarned: st.runEarned,
    shardLv: elv('shard', st),
    immortal: false, // v4.2.0 组织时代：永生日轮分支退役（原 ES 获得 ×2）
    esCap: esCapForChapter(st.chapter),
    quotaLeft: esQuotaLeft(st, st.chapter),
  });
}

// ========== v1.3 模块 C/B：线程薪资四态状态机 读侧 ==========
// 四态：ok 满薪 / debt 欠薪降效 / dormant 强制休眠 / losing 流失预警
// 个体 mood 乘数照常正交叠加（欠薪×死锁 = wageOutputMult × moodMultFor；v4.4.0 P2 心境迁移：普通线程无增益）
function bld(id, st = S) { return (st.buildings && st.buildings[id]) || 0; }

// 欠薪产出系数（能量食堂 3 级逐级缓解，3 级免疫）
export function wageDebtMult(st = S) {
  // v2.8.4：能量食堂 3 级不再免疫——0.95 仍减缓欠薪惩罚（负面效果只能减缓）
  return [BALANCE.thread.wages.debtMult, 0.8, 0.9, 0.95][Math.min(3, bld('canteen', st))];
}
// 休眠期保命成本系数（休眠舱 → 0.15）
export function wageKeepCostMult(st = S) {
  return bld('dorm', st) >= 1 ? 0.15 : BALANCE.thread.wages.keepCostMult;
}
// 流失预警期流失概率/分钟（维修坞 → 0）
// v2.7.1：线程懒惰态（EP 满上限惩罚）——持续满上限 afterSec 后进入；
// 懒惰中消耗 > 产出，EP 跌到 0 或任意升级/线程购买/招募解除
// v4.1.1 BUGFIX：v4.1.0 只修了写入侧（ctx.now rAF 基 → Date.now Unix 基），旧档已落盘的
//   rAF 基脏值（performance.now() 几万 ms）被原样读回，Date.now()-脏值 ≈ 17 亿秒 → isLazy
//   恒 true + 显示层算出「怠工已持续 1794875137s」。读取侧兜底：Unix 毫秒时间戳必 > 1e12
//   （2001-09-09 之后），小于阈值的历史脏值一律视为「未开始计时」（与 v4.0.5 职级点取整同构）。
export function isLazy(st = S) {
  if (!(st.lazySince > 1e12)) return false;
  return Date.now() - st.lazySince >= (B.lazy?.afterSec || 60) * 1000;
}
// v4.6.53 反馈①：怠工前倒计时——EP ≥98% 上限后 lazySince 已置位、afterSec 未满的「静默期」，
//   此前显示层对这 60s 只字不提，随后产出一步 ×0.25 被误读成「产出在缓慢下降、浮窗找不到原因」。
//   返回距触发的剩余整秒数；不处于倒计时（未计时 / 已是懒惰 / 脏值）返回 null。与 isLazy 同口径防御。
export function lazyPendSec(st = S) {
  if (isLazy(st) || !(st.lazySince > 1e12)) return null;
  const left = (B.lazy?.afterSec || 60) - (Date.now() - st.lazySince) / 1000;
  return left > 0 ? Math.ceil(left) : 0;
}
export function lazyProdMult(st = S) {
  return isLazy(st) ? (B.lazy?.prodMult || 1) : 1;
}
export function lazyCostMult(st = S) {
  return isLazy(st) ? (B.lazy?.costMult || 1) : 1;
}

export function wageLoseChance(st = S) {
  // v2.8.19：维修坞实装「线程维护」——流失概率 -50%（负面减缓，不免疫；此前仅描述性定位，用户反馈效果未实装）
  // v2.8.10：混沌护盾科技——流失概率再减半（负面减缓，不免疫）
  const base = BALANCE.thread.wages.loseChancePerGh;
  let m = 1;
  if (st.upgrades && st.upgrades.dock >= 1) m *= 0.5;
  if (st.tech && st.tech.chaos_shield) m *= 0.5;
  return base * m;
}
// 数据中心：每 10 线程全局产出加成（独立乘数，1/2/3 级 +5%/10%/15%）
export function datacenterMult(st = S) {
  const lv = bld('datacenter', st);
  if (lv <= 0) return 1;
  const bonus = [0, 0.05, 0.10, 0.15][Math.min(3, lv)];
  return 1 + Math.floor(st.cultists.length / 10) * bonus;
}
// 四态产出系数（computeCps 用；dormant/losing 产出 ×0）
export function wageOutputMult(st = S) {
  const w = st.wageState;
  if (!w || w.state === 'ok') return 1;
  if (w.state === 'debt') return wageDebtMult(st);
  // v2.5.3：休眠不是死亡——休眠期保留 30% 温和产出（原 ×0，纯惩罚难触发也无转机）；
  // 流失预警（losing）仍 ×0（线程随时可能流失）
  if (w.state === 'dormant') return 0.3;
  return 0;
}

// ========== v1.3 模块 D：探采平台联动（纯读侧） ==========
// 载具最高档位：拥有 ≥1 辆即算解锁该档（0~4）
export function vehicleTier(st = S) {
  let tier = 0;
  BALANCE.vehicles.ids.forEach((id, i) => { if ((st.upgrades[id] || 0) > 0) tier = i + 1; });
  return tier;
}
// 封印裂隙 DM 加成（档位 → [0,0,1,1,2]）
export function vehicleTierDmBonus(st = S) {
  return (BALANCE.vehicles.tierDmBonus[vehicleTier(st)] || 0);
}
// v2.5.1：深渊鱼缸 3 级额外奖励（裂隙封印 +5 DM）；深渊集市 ×2
export function abyssFishbowlLevel(st = S) {
  return Math.min((st.buildings && st.buildings.abyss_fishbowl) || 0, 3);
}
export function hasAbyssMarket(st = S) {
  return !!(st.tech && st.tech.abyss_market === true);
}
// 封印裂隙实际 DM 到账（rift.js 调用）
export function sealDmReward(rift, st = S) {
  let r = (rift.dmReward || 0) + vehicleTierDmBonus(st);
  if (abyssFishbowlLevel(st) >= 3) r += 5;
  if (hasAbyssMarket(st)) r *= 2;
  // v3.7.0：深渊线「裂隙亲和」
  return lineRule(K.SEAL_DM, r, st);
}
// 拥抱裂隙爆发时长（毫秒，基准 60s + 档位×5s）
export function embraceDurMs(st = S) {
  return 60000 + vehicleTier(st) * BALANCE.vehicles.embraceBonusSec * 1000;
}
// 载具采集产出（DM/min）
// v2.4：显示与到账统一为确定性数值口径 = Σ(载具数×档位速率)×(1+dmRateAdd 建筑加成)；
// 不再掷骰（原概率投掷方差导致「显示 55/s 实际 1.1/min」类感知偏差，v2.3.2 定性与本版修复依据）
// v3.3.6：把乘区抽成 vehicleRateMult(st)，供页头/卡片显示与探采结算共用同一口径
export function vehicleBaseDmPerMin(st = S) {
  let sum = 0;
  BALANCE.vehicles.ids.forEach((id, i) => { sum += (st.upgrades[id] || 0) * BALANCE.vehicles.dmRates[i]; });
  return sum;
}
export function vehicleRateMult(st = S, ignoreSwitch = false) {
  if (!ignoreSwitch && !converterEnabled('vehicles')) return 1;
  let m = 1 + fxValue('dmRateAdd') + 0.2 * abyssFishbowlLevel(st);
  if (hasAbyssMarket(st)) m *= 1.5;          // 深渊集市 ×1.5
  m *= researchMult('dm');                 // 星尘精炼（研究点）+8%/级
  m *= orchestrationMult('dm', st);         // v3.8.0：效能编排——DM 采集走标准乘区
  // v5.3.1：P房「载具协议 DM +50%」删除——DM 采集不再吃 P房加成。
  // v3.3.8 反馈①：探采不吃班组乘区——线程加成曾让 27 辆×18 条线程把产出放大到 6600×（274 DM/s），
  // 与「消耗 100K 级 / 产出 10 DM 级」的目标口径差两个数量级，且超出 DM 容量后收益归零
  // v4.3.25 反馈④：领导加成是**全局**加成，DM 采集同样受益（只乘 1% 级别，不破 v3.3.8 量级约束）
  m *= leaderGlobalMult();
  return m;
}
export function vehicleDmPerMin(st = S, ignoreSwitch = false) {
  // v3.3.4 反馈①：探采开关统一口径——原来这里只读 converterOn.vehicles，而页头开关只写 _probeEnabled，
  // 两轨不同步 → 页头显示「探采中」但 rate=0（永不采集）、关掉也不影响消耗。
  // v5.2.3：ignoreSwitch 仅供「设施卡展示名义速率」使用，结算链路一律保持原口径（不带第二参）。
  if (!ignoreSwitch && !converterEnabled('vehicles')) return 0;
  return vehicleBaseDmPerMin(st) * vehicleRateMult(st, ignoreSwitch) * shapeDmMult(st);
}
// 单次采集到账（确定性按速率计算，60s 节拍由 vehicles.tickVehicleCollect 承担；小数累加进 st.dm）
export function collectVehicleDm(st = S) {
  return vehicleDmPerMin(st);
}
// v2.8.12：探采平台改为消耗 EP 采集——每 1 DM 消耗 epPerDm EP（ep/min 口径，tick 内折算）
// v3.1.1 反馈⑤：汇率随总载具数逐辆 ×1.15 递增——单纯堆载具不再摊薄 EP→DM 成本
export function vehicleEpPerDm(st = S) {
  let total = 0;
  BALANCE.vehicles.ids.forEach(id => { total += (st.upgrades[id] || 0); });
  // v3.6.1：几何单价（不取整）委托 pricing.js
  const raw = geomCostRaw({ base: BALANCE.vehicles.epPerDm, growth: BALANCE.vehicles.epPerDmGrowth || 1, owned: 0, qty: total, mult: 1 });
  return raw;
}

/** v5.4.0：探采平台对外售价——按设施等级走单条几何曲线（灵感工坊口径）。 */
export function probePlatformCost(st = S) {
  const owned = BALANCE.vehicles.ids.reduce((n, id) => n + (((st.upgrades || {})[id]) || 0), 0);
  return geomCostBase({
    base: BALANCE.vehicles.platformBase,
    growth: BALANCE.vehicles.platformGrowth,
    owned, qty: 0,
  });
}
// ========== v1.3 L1：科技成本潮汐乘数 ==========
// v2.8.7：科技树成本多资源（综合产物齐耗，量最大）——cost 为 {rp,ep,dm...} 对象；退潮乘数仅作用于 RP 部分
export function techCostOf(t, st = S) {
  if (typeof t.cost === 'number') return { rp: Math.ceil(t.cost * tideMult('techCost', st)) };
  const c = t.cost || {};
  return {
    rp: Math.ceil((c.rp || 0) * tideMult('techCost', st)),
    ep: Math.round((c.ep || 0) * 0.8), // v4.8.10 反馈⑥：科技树 EP 要求同步下调 20%
    dm: c.dm || 0,
    es: c.es || 0,
  };
}
export function techAfford(t, st = S) {
  const c = techCostOf(t, st);
  return st.rp >= (c.rp || 0) && st.ep >= (c.ep || 0) && (st.dm || 0) >= (c.dm || 0) && (st.es || 0) >= (c.es || 0);
}

// ========== 线程相关（v2.0 §1.4：成本/产出/薪资基数由 balance.js 配置） ==========
export function staffCost(st = S) {
  // v2.8.6 B2a：招募政策——集权指令 -20% / 协作网络 +30%（价格随政策浮动，下限 5）
  // v4.6.28 丁（同步增长）：宗教组织每级 -5%（cap -15%）——宗教繁荣反哺人口
  return Math.max(5, Math.ceil(staffCostBase(st) * policyMult('recruit') * (1 - orgRecruitDiscount(st))));
}
function staffCostBase(st = S) {
  const n = st.cultists.length;
  // v2.9.1：前 3 级线程降价（新手期加速起步）——招募第 1/2/3 个（n=0/1/2）分别 ×0.5/0.65/0.8
  // 第 4 个起恢复全额曲线，与既有薪资/成本断言兼容（n≥3 时系数 = 1）
  const earlyDiscount = n < 3 ? [0.5, 0.65, 0.8][n] : 1;
  // v3.6.1：几何单价（不取整）委托 pricing.js——外部 staffCost 统一 ceil
  return geomCostRaw({ base: BALANCE.thread.firstCost, growth: 1.25, owned: n, qty: 0, mult: earlyDiscount });
}

// v4.3.23 反馈①：领导津贴下线——领导消耗回归普通薪资口径（staffSalaryPerSec 内按
//   同产出同口径计薪，oneSal 已含 mood/outMult），不再有独立 EP/s 实扣。
export function staffSalaryPerSec(st = S) {
  // v5.0 反馈：删除全部薪资减免来源（节能电池/薪酬协商/薪酬共鸣/深渊心智）——
  //   线程薪资恒按产出线性结算（产出:薪资 = 1.5:1），不再有任何折扣乘区。
  // v3.4.8 反馈⑥：薪资 = 线程产出 × (1/1.5) —— 锁死「产出:薪资 ≈ 1.5:1」。
  //   旧口径「单线程基数 min(0.5×1.12^i, 1.8)」在 CPU/GPU/专注放大产出后完全跟不上，
  //   实际跑出 20.97K : 452（46:1），EP 只涨不跌。现在薪资随产出线性走：
  //   潮汐相位不再单独改薪资（产出侧已有 epMult 修正，避免 1.5 比例被相位打乱）；
  //   绑定转化器的加成本以「全员平均系数」乘回（绑定线程消耗增多仍成立）。
  // v3.6.3 ②：薪资基数取「未叠加超线程产出加成」的线程产出。
  //   薪资本身随产出线性（产出:薪资 1.5:1），若直接用含 +10% 的产出做基数，
  //   再乘一遍超线程消耗系数就会变成 +21%，与「产出/消耗各 +10%」不符。
  const { salaryBase } = staffOutputParts(st);
  const ratio = BALANCE.thread.salaryOutputRatio != null ? BALANCE.thread.salaryOutputRatio : 1 / 1.5;
  // v4.6.27 反馈②：按个体而非「全员均值 × 全局领导税」计薪。
  // 同级基准：空闲=1，上岗=2，领导=5；领导不会把其他成员的薪水一起抬高。
  const crew = st.cultists || [];
  if (!crew.length) return 0;
  const baseline = salaryBase * ratio * lazyCostMult(st);
  const weighted = crew.reduce((sum, c) => sum + staffSalaryWeight(c, st), 0);
  return baseline * weighted / crew.length; // v2.7.1：懒惰态消耗 ×1.8（消耗 > 产出）
}

// 单人薪资权重：同等级空闲 / 上岗 / 领导 = 1 / 2 / 5。
// 导出给班组卡片，确保显示值与真实总扣款严格同源。
export function staffSalaryWeight(c, st = S) {
  const lv = Math.max(1, leaderLvOf(c, st));
  const levelTax = c.leader ? 1 + (lv - 1) * 0.10 : 1 + (lv - 1) * 0.02;
  // v4.6.28 朝圣者：组织补贴——薪资权重减半（宗教编制不吃满本职薪级）
  if (c.org) return 1 * levelTax * 0.5;
  if (c.leader) return 5 * levelTax;
  if (c.boundTo) return 2 * levelTax;
  return levelTax;
}

export function staffSalaryFor(c, st = S) {
  const crew = st.cultists || [];
  const totalWeight = crew.reduce((sum, member) => sum + staffSalaryWeight(member, st), 0);
  return totalWeight > 0 ? staffSalaryPerSec(st) * staffSalaryWeight(c, st) / totalWeight : 0;
}

// v2.8.30：专注每级加成曲线——低等级加成少、逐段递增至上限 20%/级（达到上限后固定不变）
export function focusPerLevel(lv, st = S) {
  if (lv <= 5) return 0.08;
  if (lv <= 10) return 0.12;
  return 0.20;
}
export function focusTotalBonus(lv, st = S) {
  let t = 0;
  for (let i = 1; i <= lv; i++) t += focusPerLevel(i, st);
  return t;
}

// v4.3.18 反馈②：产线乘数（专注/建筑/研究/CPU/GPU）真源独立导出——班组卡面产出行
// 与 staffOutputParts 的 one 同口径。此前卡面是裸口径、消耗侧 salPer 是全局实扣口径
//（salaryBase 已含 outMult），产线越强两侧偏差越大，10 级超线程出现「+8.9/-14」
// 收支倒挂观感。补齐后产出/消耗同口径可比；纯显示层，不动真值（EP 生产速度不变）。
// v4.3.21 反馈②：拆出 focus / rest 两段——「升级专注只加产出、不推高线程薪资消耗」；
//   threadOutMult(st) 仍是产出侧全口径真源（focus × rest），薪资走 rest（salaryOutMult）。
function threadOutMultParts(st = S) {
  const focus = 1 + focusTotalBonus(st.focusLevel, st);
  let rest = 1;
  rest *= (1 + fxValue('threadAdd')) * fxValue('threadMul') * researchMult('thread'); // v2.1 建筑驱动 + v2.8.4 研究点·矩阵意识
  // v3.4.7 反馈①：CPU/GPU 限购（cpu 3 级 / gpu 2 级），加成随级数乘算叠加（+50%/级、×2/级）
  if (st.upgrades.cpu) rest *= Math.pow(1.25, st.upgrades.cpu || 0); // v5.0：加成减半（原 1.5）
  if (st.upgrades.gpu) rest *= Math.pow(1.5, st.upgrades.gpu || 0); // v5.0：加成减半（原 2）
  return { focus, rest };
}
export function threadOutMult(st = S) {
  const { focus, rest } = threadOutMultParts(st);
  return focus * rest;
}

// v3.6.3 ②：一次算出「实际产出」与「薪资基数」两份，避免两处各自重算导致口径漂移。
//   差异只在超线程岗位：它 +10% 产出，但该加成不进薪资基数（消耗侧由 bindAvg 单独 +10%）。
function staffOutputParts(st = S) {
  // v2.1 R1 修复：这里只应用线程专属乘数（团队协作/CPU/GPU）。
  // globalMult / corruptionPenalty / tideMult 全部由 computeCps 对所有产出源统一单次应用，
  // 消除旧版 globalMult² 双重计数（「一个线程瞬间满 1K」的根因）。
  // v4.3.18 反馈②：真源收敛到 threadOutMult（消除两处口径漂移）
  // v4.3.21 反馈②：薪资基数走 salaryOutMult（不含专注）——升级专注只加产出不推高薪资；
  //   产出 total 仍吃专注全口径（产出侧 threadOutMult = focus × rest）。
  const { focus, rest } = threadOutMultParts(st);
  const outMult = focus * rest; // 产出侧全口径（= threadOutMult）
  const salaryOutMult = rest;   // 薪资侧口径（不含专注）
  let total = 0, salaryBase = 0;
  for (const c of st.cultists) {
    const mood = moodMultFor(c, st); // v4.4.0 P2：普通线程无心境增益（宗教线程驻扎者走完整 MOOD_MULT）
    // v3.3.0：线程等级加成（高等级加成高）+ 绑定到转化器后自由 EP 产出可能下降（产出被抽调）
    // v4.3.25 反馈③：领导零个人产出——改为全局线性加成位（globalMult 内 leaderGlobalMult），
    //   不再按 (output×0.8×…) 计入线程产出。
    // v4.3.18 反馈①：领导消耗按「Lv1 空闲线程同口径」计薪——吃 mood/outMult（随产线水涨，
    //   与全员一致），不吃岗位系数（boundTo 恒 null）/超线程 +10%。
    // v4.3.23 反馈①：领导等级走普通线程等级（threadLevelMult）——薪资基数里领导分支
    //   恢复吃等级乘数（与产出侧对称），晋升高等级线程当领导薪资也会涨，口径自洽。
    const isLead = c.leader === true;
    const lvMult = threadLevelMult(threadLevel(c));
    const one = (c.output || 3) * 0.8 * mood * outMult * lvMult;
    const oneSal = (c.output || 3) * 0.8 * mood * salaryOutMult * lvMult;
    const factor = isLead ? 1 : threadBindOutputFactor(c);
    // v4.4.0 P2（设计稿 §4.1）：驻扎线程被组织占用——本职产出归零（改由 stepDuty 产 FP），
    // 薪资照付（组织替玩家发饷的 EP 就是这笔：占用不是白嫖）。
    total += (isLead || c.org) ? 0 : one * factor;
    salaryBase += oneSal * (c.boundTo === HYPER_CONVERTER_ID ? 1 : factor);
  }
  // v4.3.14 反馈⑥：专注份额单独核算——产出悬浮窗把「线程裸产出」与「专注增量」拆成两行，
  //   玩家不再疑惑「线程行里是否已含专注」。focusPart = total − total/专注乘数（专注一项的绝对量）。
  const focusMult = focus;
  const focusPart = focusMult > 1 ? total - total / focusMult : 0;
  return { total, salaryBase, focusPart };
}

export function staffOutputPerSec(st = S) {
  return staffOutputParts(st).total;
}

export function staffNetPerSec(st = S) {
  // v2.1 R1：净收益 = 线程产出 × 全局乘数（单次） − 薪资
  // v1.3：纳入薪资状态机产出系数与数据中心加成（AI 自动招募判定同口径）
  return staffOutputPerSec(st) * policyMult('thread') * globalMult(st) * corruptionPenalty(st) * tideMult('ep', st)
    * wageOutputMult(st) * lazyProdMult(st) * datacenterMult(st) - staffSalaryPerSec(st); // v2.7.1：懒惰态产出/消耗同口径
}

// ========== 升级成本 ==========
// v2.0.2 防死锁硬约束：扩容项（storage/cache）价格 ≤ 当前 EP 上限 ×30%
// （KG 谷仓模式：扩容永远只是存量的一小部分；非扩容项不受此约束）
const CAP_EXPANSION_IDS = ['reserve_bin', 'storage', 'cache'];  // v2.0.2 复验 P0 修复：导出供线程区接线 // v3.4.6 反馈⑫：备用粮仓并入防死锁钳制（前期关键件）
export { CAP_EXPANSION_IDS };
export function unitCost(u, n, st = S) {
  const owned = st.upgrades[u.id] || 0;
  // v2.1 R3-A：支持单项自定义增长率（存储节点 ×1.25 等）
  // v2.8.2：默认增长率 1.15 → 1.30（成本曲线陡峭化——避免一个建筑买几十几百个，减缓前期发展）
  const growth = u.growth || 1.30;
  // v3.6.1：几何单价统一走 pricing.js（geomCostBase 已含 ceil 与 Infinity 防御），避免散落重复公式
  let cost = geomCostBase({ base: u.base, growth, owned, qty: n, mult: costMult(st) });
  if (CAP_EXPANSION_IDS.includes(u.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap(st) * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

// v2.1 建筑级价（含组D 三梯 30% 防死锁钳制）：购买入口、商店显示、灰态判断统一走本函数
export function v21BuildingCost(b, st = S) {
  let cost = buildingCostV21(b, S, costMult(st));
  if (B.v21CapClampIds.includes(b.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap(st) * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

export function bulkCostCalc(u, n, st = S) {
  // v3.6.1：逐单 ceil 求和（与 unitCost 循环口径一致），委托 pricing.js
  let cost = bulkGeomCost({ base: u.base, growth: u.growth || 1.30, owned: st.upgrades[u.id] || 0, qty: n, mult: costMult(st) });
  // v3.6.4 反馈④：主商店卡面与 buyUpgrade 都走本函数，此前却只有 unitCost 做了 30%
  //   防死锁钳制 —— 粮仓显示/实付 12K EP，而初始 EP 上限只有 2K，玩家攒满也买不起。
  //   两条购买路径必须同口径（项目纪律），故此处补齐钳制。
  if (CAP_EXPANSION_IDS.includes(u.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap(st) * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

// ========== 专注成本 ==========
export function focusCost(st = S) {
  // v2.1 D5 拍板：30 × 1.6^n（配置进 BALANCE.focus 统一管理）
  return geomCostBase({ base: B.focus.base, growth: B.focus.growth, owned: st.focusLevel, qty: 0, mult: focusCostMult(st) });
}

// ========== 晋升需求 ==========
// v2.8.27 ②：全资源存储上限（建筑扩容，EP 购买）——基础上限 + 建筑每级增量
// v3.4.4 反馈①：三仓库（矩阵存储库/饵料仓库/星尘金库）改「逐级扩容」——与 EP 存储节点同口径
// （增量 = capPer × capGrowth^(i-1)，逐级递增；原为 +400/+200/+100 恒定线性，买多少级都是同一口增量）
const VAULT_CAP_GROWTH = 1.15;
function vaultCap(base, per, lv, st = S) {
  const n = Math.max(0, Number(lv) || 0);
  if (n === 0) return base;
  // v3.6.1：逐级递增增量 = 等比级数前 n 项和（委托 pricing.js）
  return Math.round(base + geomSeriesSum({ first: per, growth: VAULT_CAP_GROWTH, n }));
}
// v3.4.9 反馈⑥：RP/PT 仓容跟随 EP 上限（「产出基座」）——星图探索把 RP/TP 消耗抬到与 EP 同量级后，
//   三仓库那点线性扩容（RP 满级约 4.3 万）根本装不下一次远征的 RP 报价，必须以 EP 上限为基座同步放大。
//   v3.5.0 起口径是「仓库增量 + EP 上限 × 比例」相加（不再是早年的 max() 取较大者）。
//   v3.10.5 ③：联动改由「星图同调」(rp_sync) 研究项门控——星图远征（深空探测）开启并购买该升级后，
//   才启用 EP×比例产出基座；未购时 RP/PT 上限只靠各自仓库，避免早期就随 EP 涨到千万级。
function prodCapFloor(ratio, st = S) {
  if (!syncUnlocked(st)) return 0; // v3.10.5 ③：未购「星图同调」不启用产出基座联动
  const epCap = epStorageCap(st);
  return Math.round(Math.max(0, epCap) * ratio);
}
// v3.10.5 ③：「星图同调」研究项是否已购（researchMult('sync')>1 即 rpTheories.rp_sync ≥ 1，单一真源消费）
function syncUnlocked(st = S) {
  return researchMult('sync') > 1;
}
// v3.5.0 反馈④：仓库扩容必须「叠在基座之上」——此前用 max() 取大，基座一旦大于仓库总量，
//   买再多级增量为 0（卡面只能写「已由产出基座接管，扩容不再叠加」，玩家完全看不懂）。
//   vaultCap(0, per, lv, st) 是纯增量（不含 base），与基座相加后每级都真实生效。
// v3.10.5：上限构成分解（基础 + 仓库逐级 + 产出基座[EP上限×比例]），供商店卡面展示联动来源，单一真源
function capParts(base, per, ratio, key, st = S) {
  const lv = (st.upgrades && st.upgrades[key]) || 0;
  const vault = vaultCap(0, per, lv, st);
  const floor = ratio ? prodCapFloor(ratio, st) : 0;
  return { base, vault, floor, ratio: ratio || 0, total: Math.round((base + vault + floor) * shapeCapMult(st)) };
}
// v5.5（用户 12-16）：星际同调数值过高，RP/PT 基座比例大幅下调（0.25→0.05 / 0.18→0.03）。
export function rpCap(st = S) { return capParts(2500, 400, 0.05, 'rp_vault', st).total; } // v2.8.30 ⑤：RP 上限首给减少（5000→2500）
export function dmCap(st = S) { return capParts(1000, 100, 0, 'dm_vault', st).total; }
export function ptCap(st = S) { return capParts(1000, 200, 0.03, 'pt_vault', st).total; }
export function rpCapParts(st = S) { return capParts(2500, 400, 0.05, 'rp_vault', st); }
export function ptCapParts(st = S) { return capParts(1000, 200, 0.03, 'pt_vault', st); }
export function dmCapParts(st = S) { return capParts(1000, 100, 0, 'dm_vault', st); }
// v3.12.13：资源增减全局统计（任务进度口径：累计获得 / 累计花费）。
// 任务系统据此为「已解锁资源」生成 获取 / 消耗 / 相关升级 三类任务，未解锁资源绝不刷出。
// 两个映射挂在 st._gainRes / st._spentRes，缺省惰性初始化，跨局由 stateSchema 兜底。
export function gainRes(key, amount, st = S) {
  if (!(amount > 0)) return;
  if (!st._gainRes) st._gainRes = {};
  st._gainRes[key] = (st._gainRes[key] || 0) + amount;
}
export function spendRes(key, amount, st = S) {
  if (!(amount > 0)) return;
  if (!st._spentRes) st._spentRes = {};
  st._spentRes[key] = (st._spentRes[key] || 0) + amount;
}
// 各类资源「相关升级」购买计数（任务进度口径，与 spend 区分：买升级是离散次数）
export function buyRes(key, st = S) {
  if (!st._buyRes) st._buyRes = {};
  st._buyRes[key] = (st._buyRes[key] || 0) + 1;
}
function bumpGain(key, before, after, st = S) {
  const g = after - before;
  if (g > 0) gainRes(key, g, st);
}
export function addRp(n, st = S) { const c = rpCap(st); const b = st.rp || 0; st.rp = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('rp', b, st.rp, st); return st.rp; }
export function addDm(n, st = S) { const c = dmCap(st); const b = st.dm || 0; st.dm = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('dm', b, st.dm, st); return st.dm; }
export function addPt(n, st = S) { const c = ptCap(st); const b = st.pt || 0; st.pt = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('pt', b, st.pt, st); return st.pt; }

// v3.10.2 ④：上限回落后的余额钳制。rp / pt / dm 的余额是「隐式保留」（既不在跨局保留清单，
//   也不在本局重置清单），而它们的上限随本局 upgrades 变化。转生 / 轮回后上限回到新档值，
//   若不钳制会显示「余额 31m / 上限 3,000」，且可用超额 RP 绕过进度曲线买光研究项。
//   由 resetRunState 的 opts.clamp 注入，也在 startApp() 对旧档做一次性兜底。
export function clampRunResourceBalances(st = S) {
  return clampCappedResources(st, { rp: rpCap(st), pt: ptCap(st), dm: dmCap(st) });
}

export function prestigeNeed(st = S) {
  // v4.4.2（真实天节奏校准）：首升 3e9→5e6，增长由幂律 (p+1)^1.5 改为每轮 ×1.12。
  //   幂律会让后期晋升成本爆炸；×1.12 与 prestigeBoost(+10%/点, st) 大致抵消，
  //   使「每章 ≈ 一次晋升周期」的节奏不随轮次膨胀。
  // v4.4.8（第 1 章节奏补丁）：首升 5e6→8e6（首轮 ≈ 200 游戏天 = 5~7 现实天），
  //   此后每轮 ×1.12（与 prestigeBoost +10%/点 抵消，节奏不随轮次膨胀）。
  return prestigeNeedFor(st.prestige || 0, st.chapter);
}

export function prestigeGain(st = S) {
  // v4.6.2 重构：公式搬到 core/prestigeMath.js，这里只负责把 S 摊平成入参。
  //   行为与 v4.6.0 逐位一致（tests/v463 做奇偶校验），后续调数值只改纯函数层。
  return prestigeGainOf({
    runEarned: st.runEarned,
    need: prestigeNeed(st),
    ppMult: ppMult(st),
    echoBonus: st._echoBonus,
    quotaLeft: ppQuotaLeft(st, st.chapter),
  });
}

// ========== CPS 计算 ==========
export function computeCps(st = S) {
  if (st.collapsed) return 0; // v2.8.3：深渊吞噬——本局所有系统停止产出
  let base = 0;
  for (const u of UPGRADES) {
    if (!u.cps) continue;
    // v3.7.3 反馈⑥：载具 cps 恒 0（只消耗 EP 换 DM），载具协议也已改作用于 DM 速率，CPS 侧不再有乘区
    base += u.cps * (st.upgrades[u.id] || 0);
  }
  base += staffOutputPerSec(st);
  let m = globalMult(st);
  // v1.3 模块 C：四态薪资状态机产出系数（替代隐藏 staffUnhappy 计数器，旧字段保留读兼容）
  m *= wageOutputMult(st);
  m *= lazyProdMult(st); // v2.7.1：懒惰态线程产出 ×0.4
  // v1.3 模块 B：数据中心（每 10 线程全局产出加成）
  m *= datacenterMult(st);
  if (gameNow(st) < st.buffUntil) m *= st.buffMult;
  // v5.1.8 回归礼包：离线回来的限时产出加成（独立字段，与事件 buff 互不覆盖）
  if (returnGiftActive(st, gameNow(st))) m *= st.returnGift.mult;
  // v2.5.2 反馈①：休眠补偿 buff（休眠 ≥60s 恢复后 ×1.5 持续 60s）
  if (st.restBonusUntil && gameNow(st) < st.restBonusUntil) m *= st.restBonusMult || 1.5;
  m *= critExpectedMult(st);  // v2.1：暴击反应堆期望乘算（死代码真实接线）
  m *= corruptionPenalty(st); // v2.0：矩阵腐化惩罚
  m *= tideMult('ep', st);      // v2.0：深渊潮汐相位乘数
  m *= orchestrationMult('ep', st); // v3.8.0：效能编排——走标准乘区，保证 CPS 显示与真实入账同口径
  m *= researchMult('ep') * researchMult('global') * legacyGlobalMult(st) * techGlobalMult(st); // v2.8.4：研究点 + 深渊遗存 + 长线科技
  let r = base * m;
  if (!isFinite(r)) r = 0;
  // v4.6.21：按本章量级做对数封顶（1~4 章不生效；见 data/curve.js 的 cpsCapFor）
  return compressCps(r, cpsCapFor(st.chapter));
}

// ========== v2.8.14：顶部产出/消耗来源明细（按升级类目合并） ==========
// v2.8.22 ④：全局加成明细（与 globalMult 同口径，悬浮气泡展示）——只列实际生效项
// v4.3.21 反馈③：拆产/消两套——产出侧列 globalMult 全部乘区（multBreakdown），
//   消耗侧只列「消耗减少」类乘区（drainMultBreakdown：薪资口径里的减免项），
//   不再把职级/全局加成等产出行复读进消耗弹窗（与产出加成重复、语义错位）。
export function multBreakdown(st = S) {
  const parts = [];
  if (st.prestigePoints > 0) parts.push(`职级 ×${prestigeBoost(st).toFixed(2)}`); // v4.2.X：明细与真实乘区同源（软递减）
  const ga = fxValue('globalAdd');
  if (ga > 0.001) parts.push(`全局产出 +${(ga * 100).toFixed(0)}%`);
  const pol = policyMult('collab');
  if (pol !== 1) parts.push(`协作政策 ×${pol.toFixed(2)}`);
  const gm = fxValue('globalMul');
  if (Math.abs(gm - 1) > 0.001) parts.push(`全局倍率 ×${gm.toFixed(2)}`);
  if (st.runTalent === 'sharp') parts.push('天赋·敏锐 ×1.5');
  const eff = elv('eff', st);
  if (eff > 0) parts.push(`效能 +${(eff * 5).toFixed(0)}%`);
  const pet = petMult('global', st);
  if (pet !== 1) parts.push(`宠物 ×${pet.toFixed(2)}`);
  const bond = bondMult(st);
  if (bond !== 1) parts.push(`羁绊 ×${bond.toFixed(2)}`);
  // v4.2.0 组织时代：分支/圣战军战报行随钩子一同退役（圣印行保留）
  const seal = st.religion && st.religion.seal ? st.religion.seal : 0;
  if (seal > 0) parts.push(`圣印 ×${(1 + 0.08 * seal).toFixed(2)}`);
  if (st.delve && st.delve.up && st.delve.up.void > 0) parts.push(`虚空 ×${Math.pow(1.10, st.delve.up.void).toFixed(2)}`);
  const tome = relicMult('tome');
  if (tome !== 1) parts.push(`遗物·古卷 ×${tome.toFixed(2)}`);
  // v4.3.20 反馈①：领导全局加成进产出弹窗——领导 +1%/位是 globalMult 内的真实乘区
  //   （economy.globalMult: m *= leaderGlobalMult()），此前悬浮明细漏列，玩家不知 1% 去哪了。
  // v4.3.25 反馈④：去掉「（全局 EP 产出）」括号——领导加成是全局的（EP/RP/PT/FP/DM 全接），
  //   不是 EP 专属，括号内容既冗余又会误导。
  const lead = leaderGlobalMult();
  if (lead !== 1) parts.push(`领导 +${((lead - 1) * 100).toFixed(2)}%`);
  // v3.7.0：线专属乘区（与 globalMult 同源），悬浮明细不再漏列
  const lineG = lineRule(K.GLOBAL_MULT, 1, st);
  if (lineG !== 1) parts.push(`线专属全局 ×${lineG.toFixed(2)}`);
  if (lineFlag(K.SYMBIOSIS, st)) parts.push('共生 ×1.05');
  const shapeG = shapeGlobalMult(st);
  if (shapeG !== 1) parts.push(`异形·拂泽 ×${shapeG.toFixed(2)}`);
  // v4.6.51 反馈②：补全 globalMult 尾段与 computeCps 层的漏列乘区——此前弹窗只列到共生，
  //   镜像/深渊之心/回响/虔敬/政策（EP·全局）/班组研究/燃料模式/薪资状态/懒惰/数据中心/
  //   临时增益/休眠补偿/暴击/腐化/潮汐/效能编排/研究（EP·全局）/遗存/长线科技全部缺席，
  //   玩家对不上「加成 500% 实际没翻倍」的账（与 v4.3.20 反馈①「领导漏列」同类问题，一并补齐）。
  const mirror = mirrorGlobalMult();
  if (mirror !== 1) parts.push(`镜像协议 ×${mirror.toFixed(2)}`);
  if (hasTech('abyss_heart', st) && (st.corruptionPeak || 0) > 100) {
    parts.push(`深渊之心 ×${(1 + Math.floor(((st.corruptionPeak || 0) - 100) / 10) * 0.05).toFixed(2)}`);
  }
  const em = echoMult(st);
  if (em !== 1) parts.push(`轮回回响 ×${em.toFixed(2)}`);
  const dev = devotionMult();
  if (dev !== 1) parts.push(`虔敬加成 ×${dev.toFixed(2)}`);
  const polEp = policyMult('ep', st);
  if (polEp !== 1) parts.push(`政策·${POLICY_KEY_LABEL.ep} ×${polEp.toFixed(2)}`);
  const polG = policyMult('global', st);
  if (polG !== 1) parts.push(`政策·${POLICY_KEY_LABEL.global} ×${polG.toFixed(2)}`);
  const crew = researchMult('crew', st);
  if (crew !== 1) parts.push(`研究·班组 ×${crew.toFixed(2)}`);
  if (st.fuelMode && (st.starCps || 0) > 0) parts.push('星际燃料（内部）');
  const wageM = wageOutputMult(st);
  if (wageM !== 1) parts.push(`薪资状态 ×${wageM.toFixed(2)}`);
  const lazyM = lazyProdMult(st);
  if (lazyM !== 1) parts.push(`懒惰态 ×${lazyM.toFixed(2)}`);
  const dcM = datacenterMult(st);
  if (dcM !== 1) parts.push(`数据中心 ×${dcM.toFixed(2)}`);
  if (gameNow(st) < st.buffUntil && st.buffMult) parts.push(`临时增益 ×${st.buffMult.toFixed(2)}`);
  if (returnGiftActive(st, gameNow(st))) parts.push(`回归礼包 ×${st.returnGift.mult.toFixed(2)}`);
  if (st.restBonusUntil && gameNow(st) < st.restBonusUntil) parts.push(`休眠补偿 ×${(st.restBonusMult || 1.5).toFixed(2)}`);
  const crit = critExpectedMult(st);
  if (crit !== 1) parts.push(`暴击期望 ×${crit.toFixed(2)}`);
  const corM = corruptionPenalty(st);
  if (corM !== 1) parts.push(`矩阵腐化 ×${corM.toFixed(2)}`);
  // v4.6.53 反馈②：潮汐行恒显示——四相位循环（×1.3/×1.0/×0.7）必经 ×1.00 平潮，此前该行
  //   随 `!== 1` 门控整行消失，玩家看着总数从 ×1.30 掉下来却没有任何行显示下降（「找不到降点」）。
  const tide = tideMult('ep', st);
  parts.push(`深渊潮汐 ×${tide.toFixed(2)}`);
  const orch = orchestrationMult('ep', st);
  if (orch !== 1) parts.push(`效能编排 ×${orch.toFixed(2)}`);
  const rEp = researchMult('ep', st);
  if (rEp !== 1) parts.push(`研究·效率 ×${rEp.toFixed(2)}`);
  const rGl = researchMult('global', st);
  if (rGl !== 1) parts.push(`研究·全局 ×${rGl.toFixed(2)}`);
  const leg = legacyGlobalMult(st);
  if (leg !== 1) parts.push(`深渊遗存 ×${leg.toFixed(2)}`);
  const tech = techGlobalMult(st);
  if (tech !== 1) parts.push(`长线科技 ×${tech.toFixed(2)}`);
  return parts;
}

// v5.0 反馈：薪资减免来源全部删除——消耗侧不再有「消耗减少」乘区，明细恒为空。
export function drainMultBreakdown(st = S) {
  void st; // 保留显式 state 签名（v4.6.15 注入约定），当前无减免来源可列
  return [];
}

export function cpsBreakdown(st = S) {
  // 与 computeCps 同口径拆分：基础升级 / 线程（v3.7.3 ⑥：载具不再是 EP 产出来源，明细里也不出现「载具产出」）
  let other = 0;
  for (const u of UPGRADES) {
    if (!u.cps) continue;
    other += u.cps * (st.upgrades[u.id] || 0);
  }
  // v4.3.14 反馈⑥：线程行拆「裸产出」+「专注增量」两行——专注不再是隐藏在「加成与说明」里的百分比，
  //   而是直接给绝对量（+X/s），与线程行分开计算、分开展示。
  const { total: thread, focusPart } = staffOutputParts(st);
  const parts = [];
  if (other > 0.005) parts.push(`基础产出 +${fmtRatePerDay(other)}`);
  const bare = thread - focusPart;
  if (bare > 0.005) parts.push(`线程 +${fmtRatePerDay(bare)}`);
  if (focusPart > 0.005) parts.push(`线程·专注加成 +${fmtRatePerDay(focusPart)}`);
  return parts;
}
// 顶栏/明细展示「应付消耗」：EP 被招募刚好扣空时，
// 玩家仍能立即看见新线程带来的薪资负担（v4.6.52 欠供语义后，全消耗口径与此汇合）。
export function displayedSalaryDrainPerSec(st = S) {
  const sal = staffSalaryPerSec(st);
  const ws = (st.wageState || {}).state;
  return (ws === 'dormant' || ws === 'losing') ? sal * wageKeepCostMult(st) : sal;
}
// v4.6.52 反馈①：欠供语义——消耗口径全面改为「应付」：EP 存量为 0 且需求 > 供给时，
//   产出侧各流自动停产、剩余 EP 被需求吸收钉在 0（余额恒 0，无横跳）；
//   消耗侧照显名义需求速率，与产出速率在顶栏同口径比较（净流为负一眼可见）。
//   「实际扣款」不再有第二套口径：欠供时实扣=余额钳制后的吸收量（≈0），显示照旧报需求。
export function displayedDrainPerSec(st = S) {
  // v4.6.64：宗室线程改耗 FP（顶部 FP 气泡里显示），不再计入 EP 消耗。
  return displayedSalaryDrainPerSec(st) + probeDrainPerSec(st) + faithDrainNow(st) + hatchDrainPerSec(st) + atriumDrainPerSec(st);
}
export function displayedDrainBreakdown(st = S) {
  const parts = [];
  const sal = displayedSalaryDrainPerSec(st);
  if (sal > 0.005) parts.push(`线程薪资 -${fmtRatePerDay(sal)}`);
  // v4.3.23 反馈①：领导津贴行删除（津贴机制整体下线，领导消耗并入普通薪资）
  const probe = probeDrainPerSec(st);
  if (probe > 0.005) parts.push(`探采平台 -${fmtRatePerDay(probe)}`);
  const faith = faithDrainNow(st); // v2.8.30 ③：信仰生产消耗（圣所产出时）
  if (faith > 0.005) parts.push(`信仰生产 -${fmtRatePerDay(faith)}`);
  const hatch = hatchDrainPerSec(st); // v3.2.1 反馈⑥：异兽孵化 EP 扣减计入消耗值
  if (hatch > 0.005) parts.push(`异兽孵化 -${fmt(hatch)}/s`); // v4.6.28：维持改耗粮食，孵化只反映玩家主动买 PT 商品的回填
  const atrium = atriumDrainPerSec(st); // v3.3.2 反馈③：灵感工坊蒸馏 EP 扣减计入消耗值
  if (atrium > 0.005) parts.push(`灵感工坊 -${fmtRatePerDay(atrium)}`);
  // v4.6.27：RP 满仓即停（旧涓流已删）——工坊开着但不消耗，明细单独说明。
  if ((st.upgrades && st.upgrades.atrium) > 0 && (st.rp || 0) >= rpCap(st)
    && st.atriumOn !== false && !(st.converterOn && st.converterOn.atrium === false)) {
    parts.push('灵感工坊·RP 已满（暂停蒸馏，不消耗 EP）');
  }
  // v4.6.23：孵化被暂停（贴满仓且当前 EMA 已衰减到 0）时单独说明，避免「孵化开着怎么没消耗」。
  //   注意满仓附近孵化会按「异兽维持节奏」匀速补量（hatchDrainPerSec 即真实扣款），此时不加此行。
  if (hatchDrainPerSec(st) <= 0.005 && ptHatchEpPerSec(st) > 0 && Math.max(0, ptCap(st) - (st.pt || 0)) < 1) {
    parts.push('异兽孵化·PT 已满（暂停补量，等异兽维持腾出空间）');
  }
  return parts;
}
// v4.6.52 反馈①：欠供语义后与 displayedDrainBreakdown 同一口径（旧「实际扣款明细」退役，
//   连同 v4.1.2 遗留的「RP满仓涓流」过时文案——涓流已在 v4.6.27 删除）。
export function drainBreakdown(st = S) {
  return displayedDrainBreakdown(st);
}
// v3.3.1 反馈⑪：消耗口径与实际扣减对齐——
// 原实现直接累加名义薪资/探采/圣所/孵化，休眠期实际只扣保命成本、探采 EP 不足整轮跳过、
// 圣所关闭不扣、EP 为 0 时孵化不扣，导致「消耗/s 远大于产出/s 但 EP 仍在涨」的观感矛盾。
// v4.6.52 反馈①：EP=0 的钳制门删除——欠供语义下薪资照常吸收剩余 EP（扣到 0），
//   「应付」口径成为唯一口径（与 displayedSalaryDrainPerSec 汇合）。
export function salaryDrainPerSec(st = S) {
  const sal = staffSalaryPerSec(st);
  const ws = (st.wageState || {}).state;
  if (ws === 'dormant' || ws === 'losing') return sal * wageKeepCostMult(st); // 休眠/流失预警只扣保命成本
  return sal;
}
// v3.3.6 反馈①：探采「实际结算」口径——按 DM 剩余容量钳制，只买装得下的部分。
// v3.3.8 反馈①：改连续口径（无「周期」）——EP 一路扣到 0，产出按 DM/s 连续入账。
// v4.6.52 反馈①：欠供语义——EP 余量买不起整轮需求（budgetDm < wantDmPerSec）时停产：
//   剩余 EP 被需求吸收钉 0、DM 产出 0（显示 0，与实扣同口径）；不按比例折算，
//   避免「EP 半饿不饿」在边界反复横跳（速率比较稳态唯一）。EP 回升超过需求自动恢复。
export function probeFlowPerSec(st = S) {
  const zero = { epPerSec: 0, dmPerSec: 0, nominalDmPerSec: 0, room: 0, limited: false, epPerDm: 0, wantPerCycle: 0 };
  if (!converterEnabled('vehicles')) return zero;
  const wantMin = vehicleDmPerMin(st);
  if (wantMin <= 0) return zero;
  const wantDmPerSec = wantMin / 60;
  const room = Math.max(0, dmCap(st) - (st.dm || 0));
  const epPerDm = vehicleEpPerDm(st);
  const budgetDm = epPerDm > 0 ? (st.ep || 0) / epPerDm : Infinity; // 剩余 EP 还能换多少 DM
  const funded = budgetDm >= wantDmPerSec - 1e-12; // v4.6.52：足额才算开炉，欠供即停产
  const dmPerSec = room > 1e-9 && funded ? wantDmPerSec : 0;
  return {
    epPerSec: dmPerSec * epPerDm,
    dmPerSec,
    nominalDmPerSec: wantDmPerSec,
    room,
    limited: wantDmPerSec > dmPerSec + 1e-12,
    epPerDm,
    wantPerCycle: wantDmPerSec * 60,
    affordable: dmPerSec > 1e-12,
    epEmpty: (st.ep || 0) <= 1e-9,
    dmFull: room <= 1e-9,
  };
}
export function probeDrainPerSec(st = S) {
  return probeFlowPerSec(st).epPerSec; // v3.3.6：与 tick 实扣同口径（v4.6.52 欠供停产 → 显示 0）
}
export function faithDrainNow(st = S) {
  // v4.6.52 反馈①：EP=0 钳制门删除（欠供时圣所停产但「应付」照计）；
  //   满仓即停门保留（v3.3.9：不产出不消耗，与 tickReligion 同口径）。
  if (st.religion && st.religion.templeOff) return 0; // 圣所关闭/自动暂停 → 不产出不扣费（≡ converterEnabled('temple')）
  if ((st.faith || 0) >= faithCap() - 1e-9) return 0; // 信仰满仓：不产出不消耗
  return faithDrainPerSec();
}
export function hatchDrainPerSec(st = S) {
  if (st.ptAutoHatch !== true || st.ptDistillOn !== true) return 0; // 关闭即无孵化消耗
  // v4.6.52 反馈①：欠供（_hatchStalled）时改报名义需求——EMA 已随停产衰减到 0，
  //   「应付」口径下孵化开着就该报需求速率（与其它消耗器汇合）；未欠供仍报 EMA（v4.6.23）。
  if (st._hatchStalled) return ptHatchEpPerSec(st);
  // v4.6.23：返回 EMA 平滑后的实际扣款均值（S._hatchEma，由 pt:hatch 流每帧写入/衰减）。
  //   旧实现按「room≥1 报名义速率 / room<1 报 0」二值切换，在满仓边界（出战异兽维持不断
  //   腾位）每秒在 886↔20215 之间反复横跳（用户实测）。EMA 与真实扣款一致且平滑。
  return st._hatchEma || 0;
}
// v3.3.2 反馈③：灵感工坊 EP 消耗计入总消耗——原 totalDrainPerSec/drainBreakdown 遗漏工坊
// （150×级数 EP/s），升级后顶栏「消耗」不变多的观感根因。口径与 main.js tick 一致：
// 已购 × 蒸馏开启 × EP 可扣才计。
export function atriumDrainPerSec(st = S) {
  const n = (st.upgrades && st.upgrades.atrium) || 0;
  if (n < 1) return 0;
  const enabled = (st.atriumOn !== false) && !(st.converterOn && st.converterOn.atrium === false); // 与 converterEnabled('atrium') 同口径（避免循环导入）
  if (!enabled) return 0; // 工坊关闭：不蒸馏不消耗（与 tick 同口径）
  // v4.1.2 BUGFIX：RP 满仓时 rp:atrium 流改走「满仓涓流」（每 5s 扣 5 万 EP，且仅 EP≥5 万触发），
  //   不再按 150×n² 连续扣。旧实现不判满仓 → 顶栏消耗虚高 1350/s（3 级工坊），
  //   与 computeCps 比较后误报红色❗「净流为负」，但 EP 实际仍在涨（用户截图 778<863 却 EP 上涨）。
  //   涓流是「每 5s 跳变 5 万」的周期扣减，不是连续速率，无法与 computeCps（连续）在顶栏同口径比较；
  //   把它按 10000/s 均摊会让 drain 虚高（EP 一旦 <5 万涓流即停），故满仓期间不计入连续消耗，
  //   改由悬浮说明单独交代「RP 满仓：灵感工坊转为每 5s -5万 EP 的满仓涓流」。
  if ((st.rp || 0) >= rpCap(st)) return 0;
  // v3.12.13 反馈⑫：EP 消耗改随等级平方增长（×n²），快于 RP 产出（×n 线性）——消耗增长明显快于产出
  return (BALANCE.atrium.epRate || 150) * n * n;
}
export function totalDrainPerSec(st = S) {
  // v4.6.52 反馈①：与 displayedDrainPerSec 汇合——欠供语义下「应付需求」是唯一消耗口径，
  //   顶栏净流告警 / 耗尽 ETA / 禁购判定 / 项目统计全部同源（旧「余额钳制实扣」口径退役）。
  return displayedDrainPerSec(st);
}
// v3.2.1 反馈⑥：异兽孵化 EP 消耗（与 resourceFlows pt:hatch 流实扣同口径）
// v4.3.20 反馈③：口径统一到实扣——旧式 5000×lv² 与实扣 15000×lv×绑定加成矛盾（lv=3 顶栏虚高 3 倍），
//   与 v4.3.8 修过的工坊 ×n² 同病（孵化漏修）。真值零变化：实扣本来就是这个数，只是显示对齐。
export function ptHatchEpPerSec(st = S) {
  if (st.ptAutoHatch !== true || st.ptDistillOn !== true) return 0;
  // v2.8.0 反馈④：单价改读 BALANCE.hatch（此前硬编码 15000，与 balance 两份漂移）
  return (hatchCfgFor(st.chapter).epPerSec || 1500) * (st.ptHatchLv || 1) * converterThreadBoost('hatch');
}

// ========== EP 存储上限 ==========
// v2.4 KG 模式改造：基础上限 2000 + 存储节点无限升级（第 i 级 +capPer×capGrowth^(i-1)，无封顶）
// + 缓存优化 +5000/个（无限）+ 数据中心每级上限加成 [0,10K,25K,50K]
// + 组D 扩容梯与新增多效果上限建筑 capAdd（无限）+ 里程碑乘算基座 + 故事线变体加成
// v3.6.4 反馈②：时间基座读「结构性投入快照产能」，不读实时 cps。
//   快照只在「结构性签名」变化时刷新，且单调不回落 —— 线程招募/流失、心情、
//   薪资四态、懒惰、深渊吞噬都不会让上限抖动（v3.6.3 ① 的解耦继续成立），
//   而每次买升级/建筑都会把当时的产能重新纳入，存满一次维持 ≈ capHoursFloor 小时。
let capBasisBusy = false; // 防 epStorageCap ← computeCps ← epStorageCap 递归
function capBasisSignature(st = S) {
  let up = 0, bd = 0, tech = 0;
  for (const k in (st.upgrades || {})) up += (st.upgrades[k] || 0);
  for (const k in (st.buildings || {})) bd += (st.buildings[k] || 0);
  for (const k in (st.tech || {})) tech += (st.tech[k] ? 1 : 0);
  return `${up}|${bd}|${tech}|${Object.keys(st.milesDone || {}).length}|${st.storyline || 'default'}|${st.prestigePoints || 0}`;
}
// v3.12.0 反馈③：快照允许回落。旧实现「单调不回落」会把早期一次高 cps 永久钉在上限里，
//   转生 / 吞噬 / 产能结构收缩后上限依旧天文数字。签名只在结构性投入变化时刷新，
//   所以允许回落不会让线程数量 / 薪资四态的实时波动造成上限抖动。
function epCapBasisCps(st = S) {
  const sig = capBasisSignature(st);
  const now = gameNow(st);
  // v5.2.7：除结构性签名外，另有「强制刷新周期」——见 BALANCE.capBasisRefreshSec 注释。
  const refreshMs = (B.capBasisRefreshSec || 60) * 1000;
  const stale = !(st._epCapBasisAt > 0) || (now - st._epCapBasisAt) >= refreshMs;
  if (st._epCapBasisSig !== sig || stale) {
    const sigChanged = st._epCapBasisSig !== sig;
    st._epCapBasisSig = sig;
    st._epCapBasisAt = now;
    if (!capBasisBusy) {
      capBasisBusy = true;
      let cps = 0;
      // v4.2.1：快照剥离限时 buff——buff（最高 ×20）混入快照会让「结构性产能」随
      // 购买时是否恰好有 buff 大幅虚高；buff 过期后下一次购买触发重算，cap 骤降，
      // 存量 EP 一帧内超上限（v3129 回放 flaky 实证 124%~280%，且超限窗口每帧重现）。
      // 临时屏蔽 buffMult / restBonusMult 两个限时乘区，快照回归「结构性投入」本义。
      const svBU = st.buffUntil, svBM = st.buffMult, svRU = st.restBonusUntil, svRM = st.restBonusMult;
      st.buffUntil = 0; st.restBonusUntil = 0;
      try { cps = computeCps(st); } catch { cps = 0; } finally {
        st.buffUntil = svBU; st.buffMult = svBM; st.restBonusUntil = svRU; st.restBonusMult = svRM;
        capBasisBusy = false;
      }
      const next = isFinite(cps) && cps > 0 ? cps : 0;
      // 签名变化（买了升级/建筑/科技/晋升）→ 以当前产能为新基准，允许回落（v3.12.0 口径）；
      //   仅因时间过期 → 只上调，防止怠工 ×0.25 / 薪资四态把上限压出抖动。
      st._epCapBasisCps = sigChanged ? next : Math.max(st._epCapBasisCps || 0, next);
    }
  }
  return st._epCapBasisCps || 0;
}
export function epStorageCap(st = S) {
  let cap = 2000;
  // v3.4.8 反馈⑦：缓存优化已从商店删除——此处仅按旧档残留等级继续计入上限（不让老存档凭空掉容量），
  //   新档永远为 0（字段不可再购买）
  {
    const cCfg = B.cacheUpg || { capPer: 8000, capGrowth: 1.15 };
    const cacheLv = st.upgrades['cache'] || 0;
    for (let i = 1; i <= cacheLv; i++) cap += cCfg.capPer * Math.pow(cCfg.capGrowth, i - 1);
  }
  // v2.7.4 ⑥：新增阶段仓库（via upgrade 直读，与 storage/cache 同口径——upgrade 类不进效果引擎）
  // v3.4.6 反馈⑫：曲线对调——备用粮仓改「+4,000/级 ×1.18 递增、20 级封顶」（前期防死锁关键件），
  //   存储节点改「+12,000/级起 ×1.15 递增、无限级」（走下方 B.storage 循环；v3.4.7 反馈②加成递增）
  {
    const rbLv = st.upgrades['reserve_bin'] || 0;
    const rbCfg = B.reserveBin || { capPer: 4000, capGrowth: 1.18, maxLevel: 20 };
    for (let i = 1; i <= rbLv; i++) cap += rbCfg.capPer * Math.pow(rbCfg.capGrowth, i - 1);
  }
  // v3.4.7 反馈②：深井仓储加成逐级递增（+800,000/级起 ×1.15，终局大宗）
  {
    const dCfg = B.deepBin || { capPer: 8e5, capGrowth: 1.15 };
    const dbLv = st.upgrades['deep_bin'] || 0;
    for (let i = 1; i <= dbLv; i++) cap += dCfg.capPer * Math.pow(dCfg.capGrowth, i - 1);
  }
  cap *= researchMult('storage'); // v2.8.25 ②：存储协议（研究点）EP 上限 +8%/级
  // v2.4：存储节点无限升级（v3.4.7 反馈②：级增量 +12,000 起步、逐级 ×1.15 持续递增）
  const storageLv = st.upgrades['storage'] || 0;
  for (let i = 1; i <= storageLv; i++) cap += B.storage.capPer * Math.pow(B.storage.capGrowth, i - 1);
  // v2.0.2：数据中心每级额外加上限（映射现有 1/2/3 级制建筑）
  const dcBonus = B.datacenterCapBonus || [0, 10000, 25000, 50000];
  cap += dcBonus[Math.min(3, (st.buildings && st.buildings.datacenter) || 0)];
  // v2.1 建筑驱动：组D 扩容梯（量子缓存池 +50K/级、维度压缩仓 +5e6/级、超限储存器 +5e9/级）
  // 位置口径经终章锚点校验：m=6 期 1,814,427 / 终局 374,128,594,192
  cap += fxValue('capAdd');
  // 里程碑乘算基座：每个已达成里程碑 +25%（v2.0.2 由 50% 压缩）
  const milesDone = Object.keys(st.milesDone || {}).length;
  cap *= (1 + B.storageMileBonus * milesDone);
  // v3.7.0：线专属仓储加成由规则表给出（深渊线 ×1.15 / 秩序线 ×1.10，行为与旧硬编码一致）
  cap *= lineRule(K.EP_CAP, 1, st);
  // 级制累计带小数尾差，按设计口径四舍五入（20 级满级 146,105）
  cap *= legacyCapMult(st); // v2.8.4：记忆库遗存（跨晋升 ×2/座；return 处 round）
  cap *= echoStorageMult(st); // v2.9.0：回响·仓储共鸣 ×1.25/级（跨晋升）
  // v3.6.4 反馈②：首次溢出后叠加「时间基座」——按结构性投入快照产能 × capHoursFloor 小时。
  //   与 v3.4.9 ⑤ 的直接 cps 口径不同：这里用 epCapBasisCps(st)（只在买升级/建筑时刷新、
  //   单调不回落），所以线程数量/心情/薪资/懒惰/吞噬的实时波动不会让上限抖动；
  //   玩家每次加大结构性投入后又会把产能重新纳入，存满一次仍 ≈ 1~3 小时。
  // v3.12.0 反馈③：基座改「相对硬顶 + 取 max」。旧实现 cap = cps×3600h + 结构性值，
  //   cps 快照单调不回落，产能到 1e17 时上限被撑到 1e20，备用粮仓 +4,000/级完全无感。
  //   现在基座最多把结构性上限放大 capOverflowHardRatio 倍；且用 max() 而非相加，
  //   买扩容会等比抬高最终上限 —— 扩容件重新成为 EP 上限的唯一成长来源。
  if (st._rpOverflowSeen) {
    const baseCap = cap;
    const basis = epCapBasisCps(st);
    const hours = B.capHoursFloor != null ? B.capHoursFloor : 2;
    const mult = B.capOverflowMult != null ? B.capOverflowMult : 3;
    const hardRatio = B.capOverflowHardRatio != null ? B.capOverflowHardRatio : 6;
    const timeFloor = basis * 3600 * hours;
    const floor = Math.min(Math.max(timeFloor, baseCap * mult), baseCap * hardRatio);
    if (isFinite(floor) && floor > 0 && isFinite(cap) && cap > 0) cap = Math.max(cap, floor);
  }
  return Math.round(cap * shapeCapMult(st));
}

// ========== v3.0.8：存储类文案统一口径 ==========
// 「存储节点」卡面口径（只留一行「EP 存储上限 +{购买后总量}」）推广到所有扩容项。
// 实现走「临时 +1 级 → 重算 → 还原」，乘区（研究协议/里程碑/遗存/回响/故事线）与
// 各建筑 capAdd 增量自动生效，无需为每个扩容项单独维护增量表，显示值与实购值同源。
// kind: 'upgrade'（st.upgrades 直读项：storage/cache/reserve_bin/deep_bin）
//       'building'（st.buildings 建筑：量子缓存池/维度压缩仓/超限储存器/深渊蓄能池/共鸣回廊/深渊凝析塔/数据中心）
export function epCapAfterBuy(id, kind = 'upgrade', st = S) {
  const bucketKey = kind === 'building' ? 'buildings' : 'upgrades';
  if (!st[bucketKey]) st[bucketKey] = {};
  const bucket = st[bucketKey];
  const had = Object.prototype.hasOwnProperty.call(bucket, id);
  const cur = bucket[id] || 0;
  // v4.6.65 反馈②：先让产能快照对齐「当前真实状态」，再冻结——临时 +1 级只影响结构性上限部分，
  // 不应触发 cps 重算（满仓时间基座 floor 依赖 basis，假状态重算会让购买后上限口径漂移，
  // 卡面增量满仓/非满仓不一致甚至为负）。
  epStorageCap(st);
  const savedSig = st._epCapBasisSig, savedCps = st._epCapBasisCps;
  bucket[id] = cur + 1;
  st._epCapBasisSig = capBasisSignature(st); // 冻结：沿用真实 basis，不让临时等级触发重算
  let cap;
  try { cap = epStorageCap(st); }
  finally {
    if (had) bucket[id] = cur; else delete bucket[id]; // 还原：原不存在的键直接删除，不往存档里写 0
    st._epCapBasisSig = savedSig; st._epCapBasisCps = savedCps;
  }
  return cap;
}

// ========== v2.2 缺陷B修复：溢出池公共记账（addEp 与 tickCorruption 同口径） ==========
// 累计入 epOverflowTotal 页头统计；其中 5% 就地转化为 RP（换算 1/10000，满 1 转出、尾数滞留）
function accountEpOverflow(overflow, st = S) {
  st.epOverflowTotal = (st.epOverflowTotal || 0) + overflow;
  // v2.5 ④：EP 首次溢出 = 「矩阵存储库」购买入口开放（持久标记，随存档落盘）
  // v3.0.9 反馈②：溢出仅开放仓库入口，不再直接解锁研究点（RP 解锁唯一 = 购入仓库，见 disclosure.anchorDone('rp')）
  if (overflow > 0 && !st._rpOverflowSeen) {
    st._rpOverflowSeen = true;
  }
  // v2.8.22 ⑤：EP 达到上限后的溢出转化 RP，效率与蒸馏一致（1 RP = 蒸馏率 EP，蒸馏塔升级/星渊罗盘效率同步生效），
  // 满 1 RP 转出、尾数滞留池中（与蒸馏同口径，避免溢出自然产 RP 绕过蒸馏塔投入）
  // v3.0.9 反馈②：RP 未解锁（未购矩阵存储库）前溢出不转化 RP——杜绝绕过仓库白得研究点
  if (overflow > 0 && ((st.upgrades && (st.upgrades.rp_vault || 0) >= 1) || (st.upgrades && (st.upgrades.atrium || 0) >= 1))) {
    const rate = rpDistillRate(st);
    st._overflowRpPool = (st._overflowRpPool || 0) + overflow;
    const gained = Math.floor(st._overflowRpPool / rate);
    if (gained > 0) {
      st._overflowRpPool -= gained * rate;
      addRp(gained, st); // v2.8.27 ②：RP 存储上限（矩阵存储库扩容）
    }
  }
}

// ========== 帧末 EP 净结算（连续流唯一落账入口） ==========
// 同一帧的收入与消耗已在账本中汇总；这里一次写入余额，避免「先加、再扣」造成 UI 闪跳。
// 收入仍完整计入累计产出，余额与溢出仍沿用 addEp 的存储上限/任务口径。
export function settleEpFlow(grossIn, grossOut, st = S) {
  const income = Math.max(0, Number(grossIn) || 0);
  const requested = Math.max(0, Number(grossOut) || 0);
  const opening = Math.max(0, st.ep || 0);
  const spent = Math.min(requested, opening + income);
  const paidFromBalance = Math.min(opening, spent);
  const paidFromIncome = spent - paidFromBalance;
  const balanceAfterSpend = opening - paidFromBalance;
  const incomeToCredit = income - paidFromIncome;
  const cap = epStorageCap(st);
  const credited = Math.min(incomeToCredit, Math.max(0, cap - balanceAfterSpend));
  const overflow = incomeToCredit - credited;

  // 一帧只在这里写一次 EP 余额。
  st.ep = balanceAfterSpend + credited;
  if (spent > 0) spendRes('ep', spent, st);
  if (income > 0) {
    const actualIncome = paidFromIncome + credited;
    if (actualIncome > 0) {
      st.runEarned = (st.runEarned || 0) + actualIncome;
      st.allTimeEp = (st.allTimeEp || 0) + actualIncome;
      gainRes('ep', actualIncome, st);
    }
    if (credited > 0) st.earnedFull = (st.earnedFull || 0) + credited;
    if (overflow > 0) accountEpOverflow(overflow, st);
  }
  return { ep: st.ep, spent, credited, overflow, grossIn: income, grossOut: requested };
}

// ========== v2.1 D1：EP 唯一加成入口（受上限约束 + 统一记账） ==========
export function addEp(amount, st = S) {
  if (!isFinite(amount) || amount <= 0) return 0;
  const cap = epStorageCap(st);
  // v4.6.2 重构中发现：EP 已在上限之上（如读档/降级后 cap 变小）时，
  //   旧实现 min(cap, ep+amount) 会把余额「回剪」，gained 变负、溢出记账错位。
  //   入账只应加不应减——满仓时全额记溢出并返回 0。
  if (st.ep >= cap) { accountEpOverflow(amount, st); return 0; }
  const before = st.ep;
  st.ep = Math.min(cap, st.ep + amount);
  const gained = st.ep - before;
  if (gained > 0) {
    st.runEarned += gained;
    st.allTimeEp += gained;
    gainRes('ep', gained, st); // v3.12.13：EP 累计获得（任务进度口径）
  }
  // v2.8.13：任务进度（earnedFull）仅统计挂机产出（main.js tick），一次性入账（点击/任务奖励/事件/远征/离线）不计入任务 EP 要求
  // v2.1 溢出池承接 + v2.2 缺陷B修复：上限打满后被丢弃的 EP 经公共函数记账（与 tickCorruption 同口径）
  const overflow = amount - gained;
  if (overflow > 0) accountEpOverflow(overflow, st);
  return gained;
}

// ========== 格式化（v3.6.1 抽至 src/core/format.js，此处 import 供内部使用 + 再导出保持兼容） ==========

export { fmt, fmtRes, fmtTime };
