import { S } from '../state.js';
import { clampCappedResources } from '../core/stateSchema.js'; // v3.10.2 ④：上限回落后的余额钳制（纯函数）
import { UPGRADES } from '../data/upgrades.js';
import { ETERNALS, esCost as _esCost } from '../data/eternals.js';
import { PETS, petBaseMult, petLevelMilestoneMult, petsStarving } from '../data/pets.js';
import { MOOD_MULT, HYPER_CONVERTER_ID } from '../data/threads.js';
import { crewPush } from './crew.js'; // v3.1.0 反馈③：班组流水（吞噬吞没线程）
import { BALANCE } from '../data/balance.js';
import { policyMult } from '../data/policies.js';
import { devotionMult } from '../data/religions.js';
import { faithDrainPerSec } from './religions.js'; // v2.8.30 ③：信仰生产 EP 消耗（悬浮/禁购）
import { fxValue, fxBest } from '../core/effectEngine.js';
import {
  geomCostBase, geomCostRaw, bulkGeomCost, compoundBuff, geomSeriesSum,
} from '../core/pricing.js'; // 纯价格内核：几何单价/批量/幂律/复利/等比级数和
import { lineRule, lineFlag, LINE_RULE_KEYS as K } from '../core/lineRules.js'; // v3.7.0：线专属效果唯一入口
import { researchMult } from '../core/research.js'; // v3.7.0：研究读侧下沉到 core
export { researchMult };
import { orchestrationMult } from '../core/orchestration.js'; // v3.8.0：效能编排读侧（ep / dm 标准乘区）
import { V21_BUILDINGS, buildingCostV21 } from '../data/buildings.js';
import { X_EFF_CAP, PP_CAP, RP_CAP, esCapForChapter, ppQuotaLeft, esQuotaLeft } from '../data/rewardCaps.js'; // v4.6.0：晋升奖励限幅 + 章节奖励配额
import { prestigeNeedFor } from '../data/curve.js'; // v4.6.1：晋升曲线常量单一真源
import { relicMult } from '../data/relics.js'; // v2.7.0：深渊遗物乘区（古卷/虚眼/罗盘）
import { mirrorGlobalMult, mirrorOfflineMult } from './mirror.js'; // v2.5.0：镜像协议乘区（全局 / 离线）
import {
  threadBindOutputFactor, threadBindSalaryFactor, converterThreadBoost,
  leaderGlobalMult, threadLevel, threadLevelMult, converterEnabled,
} from './threadBinding.js'; // v3.3.0 线程绑定系统 // v3.3.2 反馈③：工坊消耗与开关同口径 // v4.3.21 反馈⑥：领导等级消耗

const B = BALANCE;

// ========== 基础查询 ==========
export function totalOwned() { return Object.values(S.upgrades).reduce((a, b) => a + b, 0); }
export function techCount() { return Object.keys(S.tech).length; }
export function hasTech(id) { return !!S.tech[id]; }
export function elv(id) { return S.eternal[id] || 0; }
export function esCost(e) { return _esCost(e, S.eternal); }
export function petCount() { return Object.keys(S.pets).length; }

// ========== 异兽乘数 ==========
export function activePetIds() {
  return S.activePets.filter(id => S.pets[id]);
}

export function petMult(key) {
  // v3.7.0：PT 耗尽休战 → 出战加成整体失效（与 main.js 的休战日志、异兽面板灰显同口径）
  const active = activePetIds();
  if (petsStarving(S.pt, active.length)) return 1;
  let m = 1;
  for (const id of active) {
    const p = S.pets[id];
    if (!p) continue;
    const base = petBaseMult(id, key);
    if (base === 1 && !p.mixed) continue;
    const levelMult = 1 + p.level * 0.02;
    // v3.7.0：25/50/80/100 级里程碑此前只存在于 UI 文案与一份死实现里，真实产出未计入 → 补齐
    const mileMult = petLevelMilestoneMult(p.level);
    const genMult = 1 + (p.gen - 1) * 0.5 * (1 + elv('fuse') * 0.1);
    let pm = (p.mixed ? (p.mixed[key] || 1) : base) * levelMult * genMult * mileMult;
    if (S.runTalent === 'pet_master' && key === 'global') pm *= 2;
    pm *= (1 + elv('pet') * 0.08);
    if (S.religion && S.religion.nature) pm *= 2;
    // v3.7.0：信仰线「圣宠庇佑」——只放大「实际生效的异兽」加成。
    // 必须放在循环内：旧版硬编码也是逐宠放大；若放到 return 上，
    // 没有任何异兽时 m=1 也会被乘 1.10，等于凭空白送全局产出（30 天浏览器对照实测比值 3.3 而非 3）。
    pm *= lineRule(K.PET_MULT, 1, S);
    m *= pm;
  }
  return m;
}

export function bondMult() {
  return 1 + petCount() * 0.01;
}

// ========== 深渊潮汐（v2.0 §2） ==========
export function tidePhaseInfo(idx) {
  const phases = BALANCE.tide.phases;
  return phases[idx % phases.length];
}

export function tideMult(key) {
  const ph = tidePhaseInfo(S.tidePhase);
  // v2.8.4：零熵协议——潮汐负面效果减半（不再免疫，只减缓）
  // v3.7.0：秩序线「逻辑稳流」在此叠加规则（与科技取同一 soften 通道，不重复乘算）
  const soften = lineRule(K.TIDE_NEGATIVE, hasTech('zero_entropy') ? 0.5 : 0, S);
  const halve = (m) => (soften > 0 && m !== 1) ? (m < 1 ? 1 - (1 - m) * soften : 1 + (m - 1) * soften) : m;
  if (key === 'ep') return halve(ph.epMult);
  if (key === 'salary') return halve(ph.salaryMult);
  if (key === 'techCost') return halve(ph.techCostMult);
  if (key === 'eventBad') return halve(ph.eventBadWeight);
  if (key === 'eventGoodDur') return halve(ph.eventGoodDur);
  return 1;
}

// ========== 矩阵腐化（v2.0 §3） ==========
// v3.7.0：腐化上限统一由故事线规则给出（深渊线「混沌容器」抬高上限），
//   delve.js / rift.js 的三处硬编码 Math.min(100, ...) 也改走本函数，避免口径分叉。
export function corruptionCap() {
  return lineRule(K.CORRUPTION_CAP, BALANCE.corruption.max, S);
}

export function corruptionPenalty() {
  const c = Math.max(0, Math.min(corruptionCap(), S.corruption || 0));
  if (c === 0) return 1;
  let per = BALANCE.corruption.penaltyPerPercent;
  if (hasTech('entropy_reduce')) per /= 1.5;
  if (hasTech('zero_entropy')) per /= 1.25; // v2.8.4：零熵协议（-25%，不再免疫级 -50%）
  per *= lineRule(K.CORROSION_SLOW, 1, S);   // v3.7.0：信仰线「神迹之躯」腐化积累惩罚 -25%
  const raw = Math.max(BALANCE.corruption.penaltyFloor, 1 - c * per);
  return lineRule(K.CORRUPTION_PENALTY, raw, S); // v3.7.0：秩序线「熵减护盾」
}

export function purifierCleanRate() {
  let total = 0;
  for (const p of BALANCE.corruption.purifiers) {
    const n = S.upgrades[p.id] || 0;
    if (n === 0) continue;
    total += p.rate * n;
  }
  // v3.7.0：信仰线「信仰中和」——有 FP 时净化效率 +20%（不改变「无节点则无净化」的前提）
  return lineFlag(K.FAITH_PURIFY, S) ? total * 1.2 : total;
}

// ========== v2.1.1 P1-B：腐化 tick（自 main.js 迁出，便于数值自测） ==========
// 口径（质检 10.4 并存方案，v2.2 缺陷B修订）：挂机 tick 产出在 main.js 走「先加后截」——
// 先全额入账，溢出部分在此按比例累积腐化（恢复 v2.0 设计本意），最后截断到存储上限；
// 一次性入口（点击/任务/事件/远征/离线）仍走 addEp() 直接截断，不产腐化。
// v2.2 缺陷B修复：两条路径的溢出 EP 均不再丢弃，统一经 accountEpOverflow 记入溢出池（5% 转 RP）。
export function tickCorruption(dt) {
  const cap = epStorageCap();
  const overflow = Math.max(0, S.ep - cap);
  // v2.8.21 ⑥：EP 达到上限后不再产生腐化（溢出只记入溢出池 5% 转 RP；腐化仅来自深入裂隙与负面政策）
  // v2.8.20 ①：深入裂隙期间净化豁免——净化不可盖过深入腐化速率（否则腐化被清到 0、深入进度条消失且「净化>腐化」失衡）
  // v2.9.0：吞噬倒计时期间净化节点同样被深渊压制（被动净化不得偷偷解除倒计时——倒计时一旦启动即锁定，
  // 唯二解除路径：主动净化（消耗 EP）将腐化压至满额以下，或倒计时终结后的命运抉择）
  const clean = (S.riftExpedition || S._collapseAt || S._collapseChoicePending ? 0 : purifierCleanRate()) * dt;
  if (clean > 0) S.corruption = Math.max(0, (S.corruption || 0) - clean);
  if (overflow > 0) {
    // v2.2 缺陷B修复：超 cap 存量 EP 不再直接丢弃，走与 addEp 相同的溢出池口径
    S.ep = cap;
    accountEpOverflow(overflow);
  }
  tickCollapse(dt); // v2.8.3：深渊吞噬判定（腐化满额 + EP 触顶 → 线程出逃 → 崩溃）
}

// ===== v2.8.3 深渊吞噬（轮回失败机制）=====
// v2.9.0 重做：腐化满额（≥100%）→ 60s 崩溃倒计时（稳定协议科技 180s），倒计时一旦启动即锁定——
// 倒计时期间被动净化被深渊压制（此前净化节点同帧把腐化清到 100 以下 → 倒计时秒取消 → 实际永不触发，Bug 根因）；
// 唯二解除：① 主动净化（消耗 EP）压至满额以下；② 倒计时终结 → 命运抉择（贿赂深渊 / 同归于尽）。
// 倒计时/抉择/崩溃期间，晋升与轮回均被深渊锁定（转生不可脱离深渊）。
let collapseLogFn = null, collapseToastFn = null, collapseChoiceFn = null;
// v2.8.4：深渊吞噬倒计时基准 5 分钟（稳定协议科技 +2 分钟）
export function setCollapseHooks(logFn, toastFn, choiceFn) { collapseLogFn = logFn; collapseToastFn = toastFn; collapseChoiceFn = choiceFn || null; }
export function collapseRemainMs() {
  if (S.collapsed) return 0;
  if (!S._collapseAt) return null;
  return Math.max(0, S._collapseAt - Date.now());
}

// v2.8.4：长线科技乘数（各故事线终局研究：公理偏移/深渊意志/圣物科技 → 全局 ×1.1）
export function techGlobalMult() {
  let m = 1;
  if (hasTech('axiom_shift')) m *= 1.1;
  if (hasTech('abyss_will')) m *= 1.1;
  if (hasTech('sacred_tech')) m *= 1.1;
  return m;
}
// v2.8.4：虚空视界——深潜产出 +25%
export function delveTechMult() { return hasTech('void_sight') ? 1.25 : 1; }
// v2.8.4：神启之光——信仰产出 +25%
export function faithTechMult() { return hasTech('divine_light') ? 1.25 : 1; }
// v2.8.22 ⑦：深渊吞噬倒计时 60 秒基准（稳定协议 +2 分钟 → 180s）；tickCollapse 同源
// 旧 v2.8.4 语义（300s/420s）已废弃，数值同步 60s 口径
// v2.8.4：稳定协议——深渊吞噬倒计时 +2 分钟（60s → 180s）
export function collapseMs() { return hasTech('stable_protocol') ? 180000 : 60000; }

// v2.8.4：ES 发现锚点（首次晋升获得 ES 时点亮；未解锁前永恒矩阵区块不显示）
export function discoverEs() {
  if (!S.resDiscovered) S.resDiscovered = {};
  S.resDiscovered.es = true;
}
export function esDiscovered() {
  return !!(S.resDiscovered && S.resDiscovered.es);
}

// v3.7.0：研究点升级读侧已下沉到 core/research.js（供 policies.js 等数据层复用，避免循环依赖）。
// 此处再导出保持既有 `from './economy.js'` 的 import 兼容。

// v2.8.4：深渊遗存（跨轮回携带建筑）读侧
export function legacyLv(id) { return (S.relicLegacy && S.relicLegacy[id]) || 0; }
export function legacyGlobalMult() { return 1 + legacyLv('relic_core') * 0.25; }
export function legacyCapMult() { return 1 + legacyLv('relic_vault') * 2.0; }
export function legacyRiftMult() { return 1 + legacyLv('relic_anchor') * 0.25; }
export function tickCollapse(dt) {
  if (S.collapsed) return;
  if (S._collapseChoicePending) return; // 抉择弹框打开中（计时已被模态暂停冻结）
  // v2.9.0：倒计时一旦启动即锁定——腐化回落不再取消（被动净化在倒计时期间已被压制）；
  // 仅主动净化（cancelCollapse）或终结抉择可解除
  if (!S._collapseAt) {
    if ((S.corruption || 0) < (BALANCE.corruption.max || 100)) return;
    S._collapseAt = Date.now() + collapseMs(); // 60 秒倒计时（稳定协议 180s）
    S._collapseTimer = 0;
    if (collapseLogFn) collapseLogFn('⚠️ 深渊吞噬倒计时启动：已被深渊腐化，崩溃临近——主动净化（消耗 EP）可自救，转生无法脱离', 'bad');
    if (collapseToastFn) collapseToastFn('⚠️ 深渊吞噬倒计时：已被深渊腐化——主动净化自救，或直面终结');
    return;
  }
  // 每 20s 吞没 1 线程（倒计时中的氛围压迫；不再因出逃殆尽提前崩溃——终结只由倒计时触发）
  S._collapseTimer = (S._collapseTimer || 0) + dt;
  if (S._collapseTimer >= 20 && (S.cultists || []).length > 0) {
    S._collapseTimer = 0;
    const lost = S.cultists.pop();
    if (collapseLogFn) collapseLogFn(`[深渊吞噬] 线程【${lost.name}】被深渊吞没（倒计时中）`, 'bad');
    crewPush(`【${lost.name}】被深渊吞没${lost.earned ? `（累计贡献 ${fmt(lost.earned)} EP）` : ''}`, 'bad'); // v3.1.0 反馈③：班组流水
    if (collapseToastFn) collapseToastFn(`🌊 线程【${lost.name}】被深渊吞没！`);
  }
  // 倒计时终结 → 命运抉择（贿赂深渊 / 同归于尽；弹框由 main.js 接管，期间一切计时暂停）
  if (Date.now() >= S._collapseAt) {
    S._collapseAt = null;
    S._collapseTimer = 0;
    S._collapseChoicePending = true;
    if (collapseLogFn) collapseLogFn('深渊吞噬倒计时终结：深渊将你拖入矩阵之底——做出你的抉择', 'bad');
    if (collapseChoiceFn) collapseChoiceFn();
  }
}

// 主动净化自救：倒计时中将腐化压至满额以下 → 解除吞噬倒计时（唯一的倒计时自救路径）
export function cancelCollapse() {
  if (!S._collapseAt) return false;
  S._collapseAt = null;
  S._collapseTimer = 0;
  return true;
}

// ===== v2.9.0 优化①：主动净化经济——消耗 EP 净化腐化，腐化越严重析出 DM 越多（平方曲线） =====
export function purgeCostFor(cutPct) { // EP 成本 = 存储上限 × 0.6% × 净化百分点（净化 50% ≈ 30% 上限）
  return Math.ceil(epStorageCap() * (BALANCE.corruption.purge?.epCostPerPct || 0.006) * cutPct);
}
export function purgeDmFor(cutPct) { // DM 析出 = cut² × 0.02（50% → 50 DM；10% → 2 DM——越严重越丰厚）
  return Math.round(cutPct * cutPct * (BALANCE.corruption.purge?.dmPerPctSq || 0.02) * 100) / 100;
}

// v3.12.0 反馈⑫：职级点加速资源发展的唯一真源。
// v4.2.X 软递减：前 softCap 点维持 +perPoint%/点（早期手感不变），超出部分按 sqrt 减速，
//   压制「PP 指数滚雪球 → 晋升后产出爆炸」；参数统一读 BALANCE.prestigeBoost。
export function prestigeBoost() {
  const c = BALANCE.prestigeBoost;
  const pp = Math.max(0, Number(S.prestigePoints) || 0);
  if (pp <= c.softCap) return 1 + pp * c.perPoint;
  const over = pp - c.softCap;
  return 1 + c.softCap * c.perPoint + c.perPoint * c.tailScale * Math.sqrt(over);
}

// ========== 全局乘数 ==========
export function globalMult() {
  let m = prestigeBoost();
  // v2.1 建筑驱动：全局加法（预热节点/效能尖塔/调度中枢 Σ +2%~+50%/级）
  // 与全局乘算（双倍工坊 ×1.25^级、锚链 ×1.5~1.8^级）全部来自效果引擎；科技=解锁钥匙，不再参与乘数计算
  m *= (1 + fxValue('globalAdd'));
  m *= policyMult('collab'); // v2.8.6 B2a：协作网络——协作加成 ×1.2
  m *= fxValue('globalMul');
  if (S.runTalent === 'sharp') m *= 1.5;
  m *= (1 + elv('eff') * 0.05);
  m *= petMult('global');
  m *= bondMult();
  if (S.upgrades.dmsight) m *= 1.25;
  if (S.religion && S.religion.sun) m *= 2;
  if (S.religion && S.religion.omnipot) m *= 10;
  // v2.5.7 宗教：圣印等级全局加成（+8%/级，线性；软上限前生效）
  const rlSeal = S.religion && S.religion.seal ? S.religion.seal : 0;
  if (rlSeal > 0) m *= (1 + 0.08 * rlSeal);
  // v2.6.0 深潜：虚空强化——全局 EP ×1.10/级（终局乘区，软上限前生效）
  if (S.delve && S.delve.up && S.delve.up.void > 0) m *= Math.pow(1.10, S.delve.up.void);
  // v2.6.4 ⑤：圣战军——全局产出 ×1.12/级（信仰驱动的终局军势）
  if (S.religion && S.religion.crusade > 0) m *= Math.pow(1 + 0.12, S.religion.crusade);
  // v2.7.0 遗物：深渊古卷——全局产出 +8%/级（DM 超长线消费）
  m *= relicMult('tome');
  // v2.5.0：镜像协议——契约悬赏 / 算力回收 / 议席 / 三席齐永久加成
  m *= mirrorGlobalMult();
  if (!isFinite(m)) m = 1;
  // v2.0 §1.3 软上限：m > 5000 → 5000 + sqrt(m - 5000) * 70
  // v2.7.4 ③：深渊之心实装——腐化峰值 >100% 后每 10% 转化 +5% 全局产出
  // （峰值驱动：净化节点清除当前腐化不影响峰值，压制路线与腐化收益路线互不抵消）
  if (hasTech('abyss_heart') && (S.corruptionPeak || 0) > 100) {
    m *= 1 + Math.floor(((S.corruptionPeak || 0) - 100) / 10) * 0.05;
  }
  // v2.7.3 ⑤：轮回回响全局乘区（每点 +5%，跨轮回保留；克制：来源有限、升级贵）
  m *= echoMult();
  // v2.8.6 B1a/B2a：虔诚全局加成（软上限）+ EP 政策（集权/苦行/富足）
  m *= devotionMult();
  m *= policyMult('ep');
  m *= policyMult('global'); // v2.8.6 B2a：牺牲——全局 -10%
  m *= leaderGlobalMult(); // v4.3.25 反馈③：领导全局加成线性口径——Lv1 +1%，每级 +0.01 个百分点
  m *= researchMult('crew'); // v4.3.14 反馈②：班组扩编（rp_crew）乘区改挂全局——原只放大领导加成
  // v3.4.6 反馈③：星际燃料模式——持续燃烧 CPS 加速全局产出（星图页开关，CPS 耗尽自动熄火）
  if (S.fuelMode && (S.starCps || 0) > 0) m *= 1.5;
  // v3.7.0：线专属全局乘区统一走规则表，并置于软上限「之前」。
  //   旧版信仰线 ×3 写在压缩之后，等于绕过防无限滚钳制（本次 review 修复的数值缺陷）。
  m *= lineRule(K.GLOBAL_MULT, 1, S);
  if (lineFlag(K.SYMBIOSIS, S)) m *= 1.05; // 深渊线「共生」：高腐化时的小额回报
  if (m > B.softCapThreshold) {
    m = B.softCapThreshold + Math.sqrt(m - B.softCapThreshold) * B.softCapFactor;
  }
  return m;
}

// v2.7.3 ⑤：轮回回响——全局倍率 = 1 + echoPerPoint×回响 + 回响升级（echo_global，×1.3/级）
// v4.2.X：0.05 提到 BALANCE.reincarn.echoPerPoint 单一真源（文案/测试同读）。
export function echoMult() {
  let m = 1 + (S.abyssEcho || 0) * (BALANCE.reincarn?.echoPerPoint ?? 0.05);
  const glv = (S.echoUpgrades && S.echoUpgrades.echo_global) || 0;
  if (glv > 0) m *= Math.pow(1.3, glv);
  return m;
}
// v2.7.3 ⑤：回响特殊升级等级（细分系统加成用）
// v2.7.4 ⑦：RP 蒸馏效率——主动消耗 EP 转化 RP（主源）
// 基础 1 RP = 15,000 EP；灵感蒸馏塔每级 ÷1.12（效率提升）；低于 20,000 溢出转换 → 蒸馏为主源
// v3.3.3 反馈③：RP 转化效率随 RP 生产量递增——EP/RP 基准价 ×rpEffScale()（√(1+RP产出/0.15)），
// 压制中期 RP 泛滥：1 座工坊 ×1.41、5 座 ×2.45、10 座 ×3.3，产出越高换 1 RP 越贵（蒸馏/溢出同步生效）
export function rpProdPerSec() {
  const n = (S.upgrades && S.upgrades.atrium) || 0;
  if (n < 1 || !converterEnabled('atrium')) return 0;
  // v3.4.6 反馈⑤：班组加成对蒸馏产出的放大封顶 ×2——绑定线程的等级/职业乘区曾无上限叠乘
  // （十几条绑定线程 ×14 时实际汇率被压到 1/14，RP 获取过快且卡面显示 +0 RP/s），现钳制后口径自洽
  // v3.12.0 反馈⑫：职级点同样加速 RP 这类独立资源产出（不只 EP）
  return (BALANCE.atrium.rate || 0.15) * n * Math.min(converterThreadBoost('atrium'), 2) * prestigeBoost();
}
export function rpEffScale() {
  const p = rpProdPerSec();
  if (!(p > 0)) return 1;
  return Math.sqrt(1 + p / 0.15);
}
export function rpDistillRate() {
  const lv = S.upgrades['rp_distill'] || 0;
  // v2.8.6：星渊罗盘「研究点转换效率 +10%/级」接线（v2.8.2 改 desc 后漏接，效率提升 = 所需 EP 减少）
  const compass = (S.relics && S.relics.compass) || 0;
  const eff = 1 + compass * 0.10;
  // v4.3.20 反馈③：基准 30000→10000（手动蒸馏与灵感工坊自动蒸馏换汇悬殊收敛）——
  //   工坊 n=1 有效 1000 EP/RP（150 EP/s ÷ 0.15 RP/s），手动 30000 EP/RP 差 30 倍；
  //   降到 10000 后差距缩到 10 倍（手动贵在「即时、不走编排倍率」，保留合理溢价）。
  //   rp_distill 科技（÷1.12^lv）/罗盘（÷eff）/效率递增（×rpEffScale）三档口径不变。
  return (10000 / Math.pow(1.12, lv) / eff) * rpEffScale();
}
export function echoLv(id) {
  return (S.echoUpgrades && S.echoUpgrades[id]) || 0;
}
// v2.9.0 大项②：回响·仓储共鸣（EP 上限 ×1.25/级）/ 回响·薪酬共鸣（线程消耗 ×0.94/级）——跨轮回长线
export function echoStorageMult() { return Math.pow(1.25, echoLv('echo_storage')); }
export function echoWageMult() { return Math.pow(0.94, echoLv('echo_wage')); }

export function costMult() {
  let m = 1;
  // v2.1 建筑驱动：成本折扣族（议价坊 ×0.98^级 ~ 采购总署·极 ×0.88）
  m *= fxValue('costMul');
  if (S.runTalent === 'thrift') m *= 0.8;
  m *= Math.max(0.1, 1 - elv('cost') * 0.02);
  if (S.religion && S.religion.genesis) m *= 0.8;
  // v3.7.0：秩序线「协议折扣」
  return lineRule(K.COST_MULT, m, S);
}

export function focusCostMult() {
  // v2.1 建筑驱动：专注心核（1 级 ×0.75）；v2.8.30：focus_opt 科技直接生效（解锁后成本 -25%，与建筑叠加）
  return fxValue('focusCost') * (S.tech && S.tech.focus_opt ? 0.75 : 1);
}

export function clickMult() {
  let m = 1; // v2.8.17 ⑦：专注等级不再加成点击（效果迁移至线程产出）
  // v2.1 建筑驱动：指尖力场族（初/中/深/极，×1.5~×5 每级乘算）；click_up 改钥匙
  m *= fxValue('clickMul');
  m *= prestigeBoost();
  if (S.runTalent === 'foc') m *= 5;
  m *= (1 + elv('click') * 0.1);
  m *= petMult('click');
  if (Date.now() < S.clickBuffUntil) m *= S.clickBuffMult;
  return m;
}

export function offlineRate() {
  // v4.2.4 反馈②：离线收益默认 0——研究「远程协作」（offline1，自带 40% 基线）后才起效，
  //   再由离线升级（效率 I~III）逐级叠加；旧档未研究 offline1 但已购效率升级的，升级照常生效。
  let m = 0;
  if (hasTech('offline1')) m = 0.4; // 钥匙科技自带 40% 档（PM §1.1 保留为前置）
  m = Math.max(m, fxValue('offlineRate')); // v2.1 建筑驱动：三档信号塔 60%/100%/200% 取最大不叠加
  if (S.runTalent === 'longlife') m *= 1.5;
  if (S.runTalent === 'off_exp') m *= 2;
  m += elv('off') * 0.05;
  if (S.offUpgrades.off_eff1) m += 0.2;
  if (S.offUpgrades.off_eff2) m += 0.3;
  if (S.offUpgrades.off_eff3) m += 0.2; // v3.4.5：信号塔删除后由离线升级补齐 100%+ 档
  m *= petMult('offline');
  if (S.religion && S.religion.moon) m *= 1.5;
  // v2.7.0 遗物：虚空之眼——离线效率 +12%/级（DM 超长线消费）
  m *= relicMult('eye');
  // v2.6.0 深潜：星辰余烬——离线上限 ×(1+20%/级)（终局突破 3.0 上限）
  const ember = (S.delve && S.delve.up && S.delve.up.ember) || 0;
  return Math.min(m, 3.0 * (1 + 0.2 * ember));
}

export function offlineCap() {
  let h = 8;
  h = Math.max(h, fxValue('offlineCap')); // v2.1 建筑驱动：延时缓存站 16h/24h 取最大（v3.4.5 起建筑已删，旧档兜底）
  if (S.offUpgrades.off_cap1) h += 4;
  if (S.offUpgrades.off_cap2) h += 12;
  h += elv('off2') * 4;
  return Math.min(h, 10) * 3600; // v3.4.6 反馈⑧：离线上限硬封顶 10 小时
}

// v3.2.4 反馈⑤：离线效率统一口径 = 基础率（信号塔/天赋/离线升级/遗物等）× 离线协议研究（+12%/级）——
// 原面板展示/暂停预览/暂停结算漏乘 researchMult('offline')，「离线协议」升级后当前离线效率不涨
export function offlineEffRate() {
  return offlineRate() * researchMult('offline') * mirrorOfflineMult(); // v2.5.0：冷存储 + 静谧议席
}

export function rpMult() {
  // v2.1 建筑驱动：初探实验台/RP蒸馏塔/理论突破台（加法）+ 深度实验室/传奇研究所（乘算）
  return (1 + fxValue('rpAdd')) * fxValue('rpMul');
}

export function ppMult() {
  // v2.1 建筑驱动：轮回圣殿 ×√2/级（满 2 级 ×2）+ 传奇职级殿 ×3 = 满级 ×6
  return fxValue('ppMul');
}

export function projRewardMult() {
  let m = 1;
  m *= (1 + fxValue('projRewardAdd')); // v2.1 建筑驱动：项目督导室 +50%/级
  if (S.runTalent === 'proj') m *= 2;
  m *= (1 + elv('proj') * 0.1);
  return m;
}

export function eventFreqMult() {
  let m = 1;
  m *= (1 + fxValue('eventFreqAdd')) * fxValue('eventFreqMul'); // v2.1 建筑驱动：机会感知器/幸运星云/事件潮汐所
  if (S.runTalent === 'agile') m *= 2;
  m *= (1 + elv('event') * 0.05);
  m *= petMult('event');
  if (S.religion && S.religion.reveal) m *= 2;
  return m;
}

// v4.2.X：critRate 死导出已删除（期望乘算走 critExpectedMult，暴击率本身从未被消费）。
// v2.1：自动暴击期望乘算（独立掷骰期望值连乘：+9% 与 +45% 同时持有 = ×1.585），进 computeCps
export function critExpectedMult() {
  // 无暴击建筑时 fxValue('crit') 返回 null（聚合 def），乘算侧必须兜底为中性值 1
  // —— 否则 m *= null 把 computeCps 整体清零（browser-v21 线程产出归零的根因）
  return fxValue('autoCrit') ?? 1;
}

export function esGain() {
  // v4.6.0：ES 改为中期货币——第 5 章起才在晋升时发放。前 4 章完全不产出 ES，
  //   永恒矩阵（第 6 章解锁）才有真正可花的「第一桶」。
  if ((parseInt(String(S.chapter || '1'), 10) || 1) < 5) return 0;
  // v2.5.1：ES 门槛 1e10→2e7（累计 2000 万起获得 ES；原门槛前期恒 0，「可获得 ES 0」观感不合理）
  const left = esQuotaLeft(S, S.chapter); // v4.6.0：本章 ES 配额用尽后不再产出
  if (left <= 0) return 0;
  let g = Math.floor(Math.sqrt(S.runEarned / 2e5) * (1 + elv('shard') * 0.05));
  if (S.religion && S.religion.immortal) g *= 2;
  // v4.6.0：按章节封顶 + 受本章剩余配额约束，避免后期一次晋升给几万 ES。
  return Math.min(g, esCapForChapter(S.chapter), left);
}

// ========== v1.3 模块 C/B：线程薪资四态状态机 读侧 ==========
// 四态：ok 满薪 / debt 欠薪降效 / dormant 强制休眠 / losing 流失预警
// 个体 mood 乘数照常正交叠加（欠薪×死锁 = wageOutputMult × MOOD_MULT）
function bld(id) { return (S.buildings && S.buildings[id]) || 0; }

// 欠薪产出系数（能量食堂 3 级逐级缓解，3 级免疫）
export function wageDebtMult() {
  // v2.8.4：能量食堂 3 级不再免疫——0.95 仍减缓欠薪惩罚（负面效果只能减缓）
  return [BALANCE.thread.wages.debtMult, 0.8, 0.9, 0.95][Math.min(3, bld('canteen'))];
}
// 休眠期保命成本系数（休眠舱 → 0.15）
export function wageKeepCostMult() {
  return bld('dorm') >= 1 ? 0.15 : BALANCE.thread.wages.keepCostMult;
}
// 流失预警期流失概率/分钟（维修坞 → 0）
// v2.7.1：线程懒惰态（EP 满上限惩罚）——持续满上限 afterSec 后进入；
// 懒惰中消耗 > 产出，EP 跌到 0 或任意升级/线程购买/招募解除
// v4.1.1 BUGFIX：v4.1.0 只修了写入侧（ctx.now rAF 基 → Date.now Unix 基），旧档已落盘的
//   rAF 基脏值（performance.now() 几万 ms）被原样读回，Date.now()-脏值 ≈ 17 亿秒 → isLazy
//   恒 true + 显示层算出「怠工已持续 1794875137s」。读取侧兜底：Unix 毫秒时间戳必 > 1e12
//   （2001-09-09 之后），小于阈值的历史脏值一律视为「未开始计时」（与 v4.0.5 职级点取整同构）。
export function isLazy() {
  if (!(S.lazySince > 1e12)) return false;
  return Date.now() - S.lazySince >= (B.lazy?.afterSec || 60) * 1000;
}
export function lazyProdMult() {
  return isLazy() ? (B.lazy?.prodMult || 1) : 1;
}
export function lazyCostMult() {
  return isLazy() ? (B.lazy?.costMult || 1) : 1;
}

export function wageLoseChance() {
  // v2.8.19：维修坞实装「线程维护」——流失概率 -50%（负面减缓，不免疫；此前仅描述性定位，用户反馈效果未实装）
  // v2.8.10：混沌护盾科技——流失概率再减半（负面减缓，不免疫）
  const base = BALANCE.thread.wages.loseChancePerMin;
  let m = 1;
  if (S.upgrades && S.upgrades.dock >= 1) m *= 0.5;
  if (S.tech && S.tech.chaos_shield) m *= 0.5;
  return base * m;
}
// 数据中心：每 10 线程全局产出加成（独立乘数，1/2/3 级 +5%/10%/15%）
export function datacenterMult() {
  const lv = bld('datacenter');
  if (lv <= 0) return 1;
  const bonus = [0, 0.05, 0.10, 0.15][Math.min(3, lv)];
  return 1 + Math.floor(S.cultists.length / 10) * bonus;
}
// 四态产出系数（computeCps 用；dormant/losing 产出 ×0）
export function wageOutputMult() {
  const w = S.wageState;
  if (!w || w.state === 'ok') return 1;
  if (w.state === 'debt') return wageDebtMult();
  // v2.5.3：休眠不是死亡——休眠期保留 30% 温和产出（原 ×0，纯惩罚难触发也无转机）；
  // 流失预警（losing）仍 ×0（线程随时可能流失）
  if (w.state === 'dormant') return 0.3;
  return 0;
}

// ========== v1.3 模块 D：探采平台联动（纯读侧） ==========
// 载具最高档位：拥有 ≥1 辆即算解锁该档（0~4）
export function vehicleTier() {
  let tier = 0;
  BALANCE.vehicles.ids.forEach((id, i) => { if ((S.upgrades[id] || 0) > 0) tier = i + 1; });
  return tier;
}
// 封印裂隙 DM 加成（档位 → [0,0,1,1,2]）
export function vehicleTierDmBonus() {
  return (BALANCE.vehicles.tierDmBonus[vehicleTier()] || 0);
}
// v2.5.1：深渊鱼缸 3 级额外奖励（裂隙封印 +5 DM）；深渊集市 ×2
export function abyssFishbowlLevel() {
  return Math.min((S.buildings && S.buildings.abyss_fishbowl) || 0, 3);
}
export function hasAbyssMarket() {
  return !!(S.tech && S.tech.abyss_market === true);
}
// 封印裂隙实际 DM 到账（rift.js 调用）
export function sealDmReward(rift) {
  let r = (rift.dmReward || 0) + vehicleTierDmBonus();
  if (abyssFishbowlLevel() >= 3) r += 5;
  if (hasAbyssMarket()) r *= 2;
  // v3.7.0：深渊线「裂隙亲和」
  return lineRule(K.SEAL_DM, r, S);
}
// 拥抱裂隙爆发时长（毫秒，基准 60s + 档位×5s）
export function embraceDurMs() {
  return 60000 + vehicleTier() * BALANCE.vehicles.embraceBonusSec * 1000;
}
// 载具采集产出（DM/min）
// v2.4：显示与到账统一为确定性数值口径 = Σ(载具数×档位速率)×(1+dmRateAdd 建筑加成)；
// 不再掷骰（原概率投掷方差导致「显示 55/s 实际 1.1/min」类感知偏差，v2.3.2 定性与本版修复依据）
// v3.3.6：把乘区抽成 vehicleRateMult()，供页头/卡片显示与探采结算共用同一口径
export function vehicleBaseDmPerMin() {
  let sum = 0;
  BALANCE.vehicles.ids.forEach((id, i) => { sum += (S.upgrades[id] || 0) * BALANCE.vehicles.dmRates[i]; });
  return sum;
}
export function vehicleRateMult() {
  if (!converterEnabled('vehicles')) return 1;
  let m = 1 + fxValue('dmRateAdd') + 0.2 * abyssFishbowlLevel();
  if (hasAbyssMarket()) m *= 1.5;          // 深渊集市 ×1.5
  m *= researchMult('dm');                 // 星尘精炼（研究点）+8%/级
  m *= orchestrationMult('dm', S);         // v3.8.0：效能编排——DM 采集走标准乘区
  if (S.upgrades.dmprotocol) m *= BALANCE.vehicles.protocolMult; // v3.7.3 ⑥：载具协议的 +50% 语义落到此乘区
  // v3.3.8 反馈①：探采不吃班组乘区——线程加成曾让 27 辆×18 条线程把产出放大到 6600×（274 DM/s），
  // 与「消耗 100K 级 / 产出 10 DM 级」的目标口径差两个数量级，且超出 DM 容量后收益归零
  // v4.3.25 反馈④：领导加成是**全局**加成，DM 采集同样受益（只乘 1% 级别，不破 v3.3.8 量级约束）
  m *= leaderGlobalMult();
  return m;
}
export function vehicleDmPerMin() {
  // v3.3.4 反馈①：探采开关统一口径——原来这里只读 converterOn.vehicles，而页头开关只写 _probeEnabled，
  // 两轨不同步 → 页头显示「探采中」但 rate=0（永不采集）、关掉也不影响消耗
  if (!converterEnabled('vehicles')) return 0;
  return vehicleBaseDmPerMin() * vehicleRateMult();
}
// 单次采集到账（确定性按速率计算，60s 节拍由 vehicles.tickVehicleCollect 承担；小数累加进 S.dm）
export function collectVehicleDm() {
  return vehicleDmPerMin();
}
// v2.8.12：探采平台改为消耗 EP 采集——每 1 DM 消耗 epPerDm EP（ep/min 口径，tick 内折算）
// v3.1.1 反馈⑤：汇率随总载具数逐辆 ×1.15 递增——单纯堆载具不再摊薄 EP→DM 成本
export function vehicleEpPerDm() {
  let total = 0;
  BALANCE.vehicles.ids.forEach(id => { total += (S.upgrades[id] || 0); });
  // v3.6.1：几何单价（不取整）委托 pricing.js
  return geomCostRaw({ base: BALANCE.vehicles.epPerDm, growth: BALANCE.vehicles.epPerDmGrowth || 1, owned: 0, qty: total, mult: 1 });
}
// ========== v1.3 L1：科技成本潮汐乘数 ==========
// v2.8.7：科技树成本多资源（综合产物齐耗，量最大）——cost 为 {rp,ep,dm...} 对象；退潮乘数仅作用于 RP 部分
export function techCostOf(t) {
  if (typeof t.cost === 'number') return { rp: Math.ceil(t.cost * tideMult('techCost')) };
  const c = t.cost || {};
  return {
    rp: Math.ceil((c.rp || 0) * tideMult('techCost')),
    ep: c.ep || 0,
    dm: c.dm || 0,
    es: c.es || 0,
  };
}
export function techAfford(t) {
  const c = techCostOf(t);
  return S.rp >= (c.rp || 0) && S.ep >= (c.ep || 0) && (S.dm || 0) >= (c.dm || 0) && (S.es || 0) >= (c.es || 0);
}

// ========== 线程相关（v2.0 §1.4：成本/产出/薪资基数由 balance.js 配置） ==========
export function staffCost() {
  // v2.8.6 B2a：招募政策——集权指令 -20% / 协作网络 +30%（价格随政策浮动，下限 5）
  return Math.max(5, Math.ceil(staffCostBase() * policyMult('recruit')));
}
function staffCostBase() {
  const n = S.cultists.length;
  // v2.9.1：前 3 级线程降价（新手期加速起步）——招募第 1/2/3 个（n=0/1/2）分别 ×0.5/0.65/0.8
  // 第 4 个起恢复全额曲线，与既有薪资/成本断言兼容（n≥3 时系数 = 1）
  const earlyDiscount = n < 3 ? [0.5, 0.65, 0.8][n] : 1;
  // v3.6.1：几何单价（不取整）委托 pricing.js——外部 staffCost 统一 ceil
  return geomCostRaw({ base: BALANCE.thread.firstCost, growth: 1.25, owned: n, qty: 0, mult: earlyDiscount });
}

// v4.3.23 反馈①：领导津贴下线——领导消耗回归普通薪资口径（staffSalaryPerSec 内按
//   同产出同口径计薪，oneSal 已含 mood/outMult），不再有独立 EP/s 实扣。
export function staffSalaryPerSec() {
  let m = 1;
  // v3.4.8 反馈⑦：能量合剂/循环供氧/生物打印餐/内存扩容/缓存优化（消耗优化整组）已删除——
  //   旧档里残留的 upgrades.subsist*/mem/cache 字段不再产生减耗效果（模块整体下线，字段仅作存档兼容保留）
  if (S.upgrades.dmmind) m *= 0.6;
  m *= fxValue('fuelMul'); // v2.1 建筑驱动：节能电池 ×0.90^级 / ·II ×0.85^级
  m *= researchMult('wage'); // v2.8.25 ②：薪酬协商（研究点）线程消耗 -4%/级
  m *= echoWageMult(); // v2.9.0：回响·薪酬共鸣 ×0.94/级（跨晋升）
  // v3.4.8 反馈⑥：薪资 = 线程产出 × (1/1.5) —— 锁死「产出:薪资 ≈ 1.5:1」。
  //   旧口径「单线程基数 min(0.5×1.12^i, 1.8)」在 CPU/GPU/专注放大产出后完全跟不上，
  //   实际跑出 20.97K : 452（46:1），EP 只涨不跌。现在薪资随产出线性走：
  //   潮汐相位不再单独改薪资（产出侧已有 epMult 修正，避免 1.5 比例被相位打乱）；
  //   绑定转化器的加成本以「全员平均系数」乘回（绑定线程消耗增多仍成立）。
  // v3.6.3 ②：薪资基数取「未叠加超线程产出加成」的线程产出。
  //   薪资本身随产出线性（产出:薪资 1.5:1），若直接用含 +10% 的产出做基数，
  //   再乘一遍超线程消耗系数就会变成 +21%，与「产出/消耗各 +10%」不符。
  const { salaryBase } = staffOutputParts();
  const ratio = BALANCE.thread.salaryOutputRatio != null ? BALANCE.thread.salaryOutputRatio : 1 / 1.5;
  let bindAvg = 1;
  const n = S.cultists.length;
  if (n > 0) {
    let sum = 0;
    for (const c of S.cultists) sum += threadBindSalaryFactor(c);
    bindAvg = sum / n;
  }
  return salaryBase * ratio * m * bindAvg * lazyCostMult(); // v2.7.1：懒惰态消耗 ×1.8（消耗 > 产出）
}

// v2.8.30：专注每级加成曲线——低等级加成少、逐段递增至上限 20%/级（达到上限后固定不变）
export function focusPerLevel(lv) {
  if (lv <= 5) return 0.08;
  if (lv <= 10) return 0.12;
  return 0.20;
}
export function focusTotalBonus(lv) {
  let t = 0;
  for (let i = 1; i <= lv; i++) t += focusPerLevel(i);
  return t;
}

// v4.3.18 反馈②：产线乘数（专注/建筑/研究/CPU/GPU）真源独立导出——班组卡面产出行
// 与 staffOutputParts 的 one 同口径。此前卡面是裸口径、消耗侧 salPer 是全局实扣口径
//（salaryBase 已含 outMult），产线越强两侧偏差越大，10 级超线程出现「+8.9/-14」
// 收支倒挂观感。补齐后产出/消耗同口径可比；纯显示层，不动真值（EP 生产速度不变）。
// v4.3.21 反馈②：拆出 focus / rest 两段——「升级专注只加产出、不推高线程薪资消耗」；
//   threadOutMult() 仍是产出侧全口径真源（focus × rest），薪资走 rest（salaryOutMult）。
function threadOutMultParts() {
  const focus = 1 + focusTotalBonus(S.focusLevel);
  let rest = 1;
  rest *= (1 + fxValue('threadAdd')) * fxValue('threadMul') * researchMult('thread'); // v2.1 建筑驱动 + v2.8.4 研究点·矩阵意识
  // v3.4.7 反馈①：CPU/GPU 限购（cpu 3 级 / gpu 2 级），加成随级数乘算叠加（+50%/级、×2/级）
  if (S.upgrades.cpu) rest *= Math.pow(1.5, S.upgrades.cpu || 0);
  if (S.upgrades.gpu) rest *= Math.pow(2, S.upgrades.gpu || 0);
  return { focus, rest };
}
export function threadOutMult() {
  const { focus, rest } = threadOutMultParts();
  return focus * rest;
}

// v3.6.3 ②：一次算出「实际产出」与「薪资基数」两份，避免两处各自重算导致口径漂移。
//   差异只在超线程岗位：它 +10% 产出，但该加成不进薪资基数（消耗侧由 bindAvg 单独 +10%）。
function staffOutputParts() {
  // v2.1 R1 修复：这里只应用线程专属乘数（团队协作/CPU/GPU）。
  // globalMult / corruptionPenalty / tideMult 全部由 computeCps 对所有产出源统一单次应用，
  // 消除旧版 globalMult² 双重计数（「一个线程瞬间满 1K」的根因）。
  // v4.3.18 反馈②：真源收敛到 threadOutMult（消除两处口径漂移）
  // v4.3.21 反馈②：薪资基数走 salaryOutMult（不含专注）——升级专注只加产出不推高薪资；
  //   产出 total 仍吃专注全口径（产出侧 threadOutMult = focus × rest）。
  const { focus, rest } = threadOutMultParts();
  const outMult = focus * rest; // 产出侧全口径（= threadOutMult）
  const salaryOutMult = rest;   // 薪资侧口径（不含专注）
  let total = 0, salaryBase = 0;
  for (const c of S.cultists) {
    const mood = MOOD_MULT[c.mood] || 1;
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
    total += isLead ? 0 : one * factor;
    salaryBase += oneSal * (c.boundTo === HYPER_CONVERTER_ID ? 1 : factor);
  }
  // v4.3.14 反馈⑥：专注份额单独核算——产出悬浮窗把「线程裸产出」与「专注增量」拆成两行，
  //   玩家不再疑惑「线程行里是否已含专注」。focusPart = total − total/专注乘数（专注一项的绝对量）。
  const focusMult = focus;
  const focusPart = focusMult > 1 ? total - total / focusMult : 0;
  return { total, salaryBase, focusPart };
}

export function staffOutputPerSec() {
  return staffOutputParts().total;
}

export function staffNetPerSec() {
  // v2.1 R1：净收益 = 线程产出 × 全局乘数（单次） − 薪资
  // v1.3：纳入薪资状态机产出系数与数据中心加成（AI 自动招募判定同口径）
  return staffOutputPerSec() * policyMult('thread') * globalMult() * corruptionPenalty() * tideMult('ep')
    * wageOutputMult() * lazyProdMult() * datacenterMult() - staffSalaryPerSec(); // v2.7.1：懒惰态产出/消耗同口径
}

// ========== 升级成本 ==========
// v2.0.2 防死锁硬约束：扩容项（storage/cache）价格 ≤ 当前 EP 上限 ×30%
// （KG 谷仓模式：扩容永远只是存量的一小部分；非扩容项不受此约束）
const CAP_EXPANSION_IDS = ['reserve_bin', 'storage', 'cache'];  // v2.0.2 复验 P0 修复：导出供线程区接线 // v3.4.6 反馈⑫：备用粮仓并入防死锁钳制（前期关键件）
export { CAP_EXPANSION_IDS };
export function unitCost(u, n) {
  const owned = S.upgrades[u.id] || 0;
  // v2.1 R3-A：支持单项自定义增长率（存储节点 ×1.25 等）
  // v2.8.2：默认增长率 1.15 → 1.30（成本曲线陡峭化——避免一个建筑买几十几百个，减缓前期发展）
  const growth = u.growth || 1.30;
  // v3.6.1：几何单价统一走 pricing.js（geomCostBase 已含 ceil 与 Infinity 防御），避免散落重复公式
  let cost = geomCostBase({ base: u.base, growth, owned, qty: n, mult: costMult() });
  if (CAP_EXPANSION_IDS.includes(u.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap() * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

// v2.1 建筑级价（含组D 三梯 30% 防死锁钳制）：购买入口、商店显示、灰态判断统一走本函数
export function v21BuildingCost(b) {
  let cost = buildingCostV21(b, S, costMult());
  if (B.v21CapClampIds.includes(b.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap() * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

export function bulkCostCalc(u, n) {
  // v3.6.1：逐单 ceil 求和（与 unitCost 循环口径一致），委托 pricing.js
  let cost = bulkGeomCost({ base: u.base, growth: u.growth || 1.30, owned: S.upgrades[u.id] || 0, qty: n, mult: costMult() });
  // v3.6.4 反馈④：主商店卡面与 buyUpgrade 都走本函数，此前却只有 unitCost 做了 30%
  //   防死锁钳制 —— 粮仓显示/实付 12K EP，而初始 EP 上限只有 2K，玩家攒满也买不起。
  //   两条购买路径必须同口径（项目纪律），故此处补齐钳制。
  if (CAP_EXPANSION_IDS.includes(u.id)) {
    cost = Math.min(cost, Math.floor(epStorageCap() * (B.storageAntiDeadlockRatio || 0.3)));
  }
  return cost;
}

// ========== 专注成本 ==========
export function focusCost() {
  // v2.1 D5 拍板：30 × 1.6^n（配置进 BALANCE.focus 统一管理）
  return geomCostBase({ base: B.focus.base, growth: B.focus.growth, owned: S.focusLevel, qty: 0, mult: focusCostMult() });
}

// ========== 晋升需求 ==========
// v2.8.27 ②：全资源存储上限（建筑扩容，EP 购买）——基础上限 + 建筑每级增量
// v3.4.4 反馈①：三仓库（矩阵存储库/饵料仓库/星尘金库）改「逐级扩容」——与 EP 存储节点同口径
// （增量 = capPer × capGrowth^(i-1)，逐级递增；原为 +400/+200/+100 恒定线性，买多少级都是同一口增量）
const VAULT_CAP_GROWTH = 1.15;
function vaultCap(base, per, lv) {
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
function prodCapFloor(ratio) {
  if (!syncUnlocked()) return 0; // v3.10.5 ③：未购「星图同调」不启用产出基座联动
  const epCap = epStorageCap();
  return Math.round(Math.max(0, epCap) * ratio);
}
// v3.10.5 ③：「星图同调」研究项是否已购（researchMult('sync')>1 即 rpTheories.rp_sync ≥ 1，单一真源消费）
function syncUnlocked() {
  return researchMult('sync') > 1;
}
// v3.5.0 反馈④：仓库扩容必须「叠在基座之上」——此前用 max() 取大，基座一旦大于仓库总量，
//   买再多级增量为 0（卡面只能写「已由产出基座接管，扩容不再叠加」，玩家完全看不懂）。
//   vaultCap(0, per, lv) 是纯增量（不含 base），与基座相加后每级都真实生效。
// v3.10.5：上限构成分解（基础 + 仓库逐级 + 产出基座[EP上限×比例]），供商店卡面展示联动来源，单一真源
function capParts(base, per, ratio, key) {
  const lv = (S.upgrades && S.upgrades[key]) || 0;
  const vault = vaultCap(0, per, lv);
  const floor = ratio ? prodCapFloor(ratio) : 0;
  return { base, vault, floor, ratio: ratio || 0, total: Math.round(base + vault + floor) };
}
export function rpCap() { return capParts(2500, 400, 0.25, 'rp_vault').total; } // v2.8.30 ⑤：RP 上限首给减少（5000→2500）
export function dmCap() { return capParts(1000, 100, 0, 'dm_vault').total; }
export function ptCap() { return capParts(1000, 200, 0.18, 'pt_vault').total; }
export function rpCapParts() { return capParts(2500, 400, 0.25, 'rp_vault'); }
export function ptCapParts() { return capParts(1000, 200, 0.18, 'pt_vault'); }
export function dmCapParts() { return capParts(1000, 100, 0, 'dm_vault'); }
// v3.12.13：资源增减全局统计（任务进度口径：累计获得 / 累计花费）。
// 任务系统据此为「已解锁资源」生成 获取 / 消耗 / 相关升级 三类任务，未解锁资源绝不刷出。
// 两个映射挂在 S._gainRes / S._spentRes，缺省惰性初始化，跨局由 stateSchema 兜底。
export function gainRes(key, amount) {
  if (!(amount > 0)) return;
  if (!S._gainRes) S._gainRes = {};
  S._gainRes[key] = (S._gainRes[key] || 0) + amount;
}
export function spendRes(key, amount) {
  if (!(amount > 0)) return;
  if (!S._spentRes) S._spentRes = {};
  S._spentRes[key] = (S._spentRes[key] || 0) + amount;
}
// 各类资源「相关升级」购买计数（任务进度口径，与 spend 区分：买升级是离散次数）
export function buyRes(key) {
  if (!S._buyRes) S._buyRes = {};
  S._buyRes[key] = (S._buyRes[key] || 0) + 1;
}
function bumpGain(key, before, after) {
  const g = after - before;
  if (g > 0) gainRes(key, g);
}
export function addRp(n) { const c = rpCap(); const b = S.rp || 0; S.rp = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('rp', b, S.rp); return S.rp; }
export function addDm(n) { const c = dmCap(); const b = S.dm || 0; S.dm = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('dm', b, S.dm); return S.dm; }
export function addPt(n) { const c = ptCap(); const b = S.pt || 0; S.pt = Math.max(0, Math.min(c, b + (n || 0))); bumpGain('pt', b, S.pt); return S.pt; }

// v3.10.2 ④：上限回落后的余额钳制。rp / pt / dm 的余额是「隐式保留」（既不在跨局保留清单，
//   也不在本局重置清单），而它们的上限随本局 upgrades 变化。转生 / 轮回后上限回到新档值，
//   若不钳制会显示「余额 31m / 上限 3,000」，且可用超额 RP 绕过进度曲线买光研究项。
//   由 resetRunState 的 opts.clamp 注入，也在 startApp() 对旧档做一次性兜底。
export function clampRunResourceBalances() {
  return clampCappedResources(S, { rp: rpCap(), pt: ptCap(), dm: dmCap() });
}

export function prestigeNeed() {
  // v4.4.2（真实天节奏校准）：首升 3e9→5e6，增长由幂律 (p+1)^1.5 改为每轮 ×1.12。
  //   幂律会让后期晋升成本爆炸；×1.12 与 prestigeBoost(+10%/点) 大致抵消，
  //   使「每章 ≈ 一次晋升周期」的节奏不随轮次膨胀。
  // v4.4.8（第 1 章节奏补丁）：首升 5e6→8e6（首轮 ≈ 200 游戏天 = 5~7 现实天），
  //   此后每轮 ×1.12（与 prestigeBoost +10%/点 抵消，节奏不随轮次膨胀）。
  return prestigeNeedFor(S.prestige || 0);
}

export function prestigeGain() {
  // v2.5.1：奖励合理化——round 而非 floor（27.68M/需求 10M → 2 PP，原 1 PP）；未达标仍为 0
  const x = S.runEarned / prestigeNeed();
  if (x < 1) return 0;
  // v3.12.0 反馈⑦：ppMult() 含 √2 / ×3 等倍率，旧实现返回小数，顶栏职级点显示 1.41421356…。
  //   倍率先乘、最终统一取整，保证任何来源的职级点都是整数。
  // v4.5.0：隐藏回响加成（每个 +15%，最多计 3 个）——由 tasks.syncTasks 预写入 S._echoBonus，
  //   经济层只读不依赖任务模块，避免 economy ↔ tasks 循环依赖。
  const echoMul = 1 + Math.max(0, Math.min(0.45, Number(S._echoBonus) || 0));
  // v4.6.0：奖励只认「超线倍数」，且倍数与单次收益双重封顶——本章超线再多也不会滚成指数。
  // 本章 PP 配额用尽后只给保底 1 点（仍可晋升，但不再产生额外收益）。
  const left = ppQuotaLeft(S, S.chapter);
  const xEff = Math.min(x, X_EFF_CAP);
  const soft = Math.max(1, Math.round(Math.max(1, Math.round(Math.sqrt(xEff))) * ppMult() * echoMul));
  if (left <= 0) return 1;
  return Math.max(1, Math.min(soft, PP_CAP, left));
}

export function prestigeRpGain() {
  // v2.5.1：与职级点同口径（round）；未达标不保底（晋升门槛由 prestigeGain 承担）
  const x = S.runEarned / prestigeNeed();
  if (x < 1) return 0;
  const soft = Math.max(1, Math.round(Math.pow(Math.min(x, X_EFF_CAP), 0.45) * rpMult())); // v2.8.30 ⑤：首次晋升后节奏放缓（sqrt→x^0.45）
  return Math.min(soft, RP_CAP);
}

// ========== CPS 计算 ==========
export function computeCps() {
  if (S.collapsed) return 0; // v2.8.3：深渊吞噬——本局所有系统停止产出
  let base = 0;
  for (const u of UPGRADES) {
    if (!u.cps) continue;
    // v3.7.3 反馈⑥：载具 cps 恒 0（只消耗 EP 换 DM），载具协议也已改作用于 DM 速率，CPS 侧不再有乘区
    base += u.cps * (S.upgrades[u.id] || 0);
  }
  base += staffOutputPerSec();
  let m = globalMult();
  // v1.3 模块 C：四态薪资状态机产出系数（替代隐藏 staffUnhappy 计数器，旧字段保留读兼容）
  m *= wageOutputMult();
  m *= lazyProdMult(); // v2.7.1：懒惰态线程产出 ×0.4
  // v1.3 模块 B：数据中心（每 10 线程全局产出加成）
  m *= datacenterMult();
  if (Date.now() < S.buffUntil) m *= S.buffMult;
  // v2.5.2 反馈①：休眠补偿 buff（休眠 ≥60s 恢复后 ×1.5 持续 60s）
  if (S.restBonusUntil && Date.now() < S.restBonusUntil) m *= S.restBonusMult || 1.5;
  m *= critExpectedMult();  // v2.1：暴击反应堆期望乘算（死代码真实接线）
  m *= corruptionPenalty(); // v2.0：矩阵腐化惩罚
  m *= tideMult('ep');      // v2.0：深渊潮汐相位乘数
  m *= orchestrationMult('ep', S); // v3.8.0：效能编排——走标准乘区，保证 CPS 显示与真实入账同口径
  m *= researchMult('ep') * researchMult('global') * legacyGlobalMult() * techGlobalMult(); // v2.8.4：研究点 + 深渊遗存 + 长线科技
  let r = base * m;
  if (!isFinite(r)) r = 0;
  return r;
}

// ========== v2.8.14：顶部产出/消耗来源明细（按升级类目合并） ==========
// v2.8.22 ④：全局加成明细（与 globalMult 同口径，悬浮气泡展示）——只列实际生效项
// v4.3.21 反馈③：拆产/消两套——产出侧列 globalMult 全部乘区（multBreakdown），
//   消耗侧只列「消耗减少」类乘区（drainMultBreakdown：薪资口径里的减免项），
//   不再把职级/全局加成等产出行复读进消耗弹窗（与产出加成重复、语义错位）。
export function multBreakdown() {
  const parts = [];
  if (S.prestigePoints > 0) parts.push(`职级 ×${prestigeBoost().toFixed(2)}`); // v4.2.X：明细与真实乘区同源（软递减）
  const ga = fxValue('globalAdd');
  if (ga > 0.001) parts.push(`全局产出 +${(ga * 100).toFixed(0)}%`);
  const pol = policyMult('collab');
  if (pol !== 1) parts.push(`协作政策 ×${pol.toFixed(2)}`);
  const gm = fxValue('globalMul');
  if (Math.abs(gm - 1) > 0.001) parts.push(`全局倍率 ×${gm.toFixed(2)}`);
  if (S.runTalent === 'sharp') parts.push('天赋·敏锐 ×1.5');
  const eff = elv('eff');
  if (eff > 0) parts.push(`效能 +${(eff * 5).toFixed(0)}%`);
  const pet = petMult('global');
  if (pet !== 1) parts.push(`宠物 ×${pet.toFixed(2)}`);
  const bond = bondMult();
  if (bond !== 1) parts.push(`羁绊 ×${bond.toFixed(2)}`);
  if (S.upgrades.dmsight) parts.push('深渊视界 ×1.25');
  if (S.religion && S.religion.sun) parts.push('宗教·日 ×2');
  if (S.religion && S.religion.omnipot) parts.push('宗教·全能 ×10');
  const seal = S.religion && S.religion.seal ? S.religion.seal : 0;
  if (seal > 0) parts.push(`圣印 ×${(1 + 0.08 * seal).toFixed(2)}`);
  if (S.delve && S.delve.up && S.delve.up.void > 0) parts.push(`虚空 ×${Math.pow(1.10, S.delve.up.void).toFixed(2)}`);
  if (S.religion && S.religion.crusade > 0) parts.push(`圣战军 ×${Math.pow(1.12, S.religion.crusade).toFixed(2)}`);
  const tome = relicMult('tome');
  if (tome !== 1) parts.push(`遗物·古卷 ×${tome.toFixed(2)}`);
  // v4.3.20 反馈①：领导全局加成进产出弹窗——领导 +1%/位是 globalMult 内的真实乘区
  //   （economy.globalMult: m *= leaderGlobalMult()），此前悬浮明细漏列，玩家不知 1% 去哪了。
  // v4.3.25 反馈④：去掉「（全局 EP 产出）」括号——领导加成是全局的（EP/RP/PT/FP/DM 全接），
  //   不是 EP 专属，括号内容既冗余又会误导。
  const lead = leaderGlobalMult();
  if (lead !== 1) parts.push(`领导 +${((lead - 1) * 100).toFixed(2)}%`);
  // v3.7.0：线专属乘区（与 globalMult 同源），悬浮明细不再漏列
  const lineG = lineRule(K.GLOBAL_MULT, 1, S);
  if (lineG !== 1) parts.push(`线专属全局 ×${lineG.toFixed(2)}`);
  if (lineFlag(K.SYMBIOSIS, S)) parts.push('共生 ×1.05');
  return parts;
}

// v4.3.21 反馈③：消耗侧减免明细——只列「全局消耗减少」类乘区（与 staffSalaryPerSec 的 m 段同源），
//   不再复读产出侧全局加成（职级/全局加成/宠物/遗物等）。
export function drainMultBreakdown() {
  const parts = [];
  if (S.upgrades.dmmind) parts.push('深渊心智 消耗 -40%');
  const fuel = fxValue('fuelMul');
  if (fuel < 0.999) parts.push(`节能建筑 消耗 -${((1 - fuel) * 100).toFixed(0)}%`);
  const wageTech = researchMult('wage');
  if (wageTech < 0.999) parts.push(`薪酬协商 消耗 -${((1 - wageTech) * 100).toFixed(0)}%`);
  const echo = echoWageMult();
  if (echo < 0.999) parts.push(`回响·薪酬共鸣 消耗 -${((1 - echo) * 100).toFixed(0)}%`);
  return parts;
}

export function cpsBreakdown() {
  // 与 computeCps 同口径拆分：基础升级 / 线程（v3.7.3 ⑥：载具不再是 EP 产出来源，明细里也不出现「载具产出」）
  let other = 0;
  for (const u of UPGRADES) {
    if (!u.cps) continue;
    other += u.cps * (S.upgrades[u.id] || 0);
  }
  // v4.3.14 反馈⑥：线程行拆「裸产出」+「专注增量」两行——专注不再是隐藏在「加成与说明」里的百分比，
  //   而是直接给绝对量（+X/s），与线程行分开计算、分开展示。
  const { total: thread, focusPart } = staffOutputParts();
  const parts = [];
  if (other > 0.005) parts.push(`基础产出 +${fmt(other)}/s`);
  const bare = thread - focusPart;
  if (bare > 0.005) parts.push(`线程 +${fmt(bare)}/s`);
  if (focusPart > 0.005) parts.push(`线程·专注加成 +${fmt(focusPart)}/s`);
  return parts;
}
// 顶栏/明细展示「应付消耗」而非本帧余额钳制后的实际扣款：EP 被招募刚好扣空时，
// 玩家仍能立即看见新线程带来的薪资负担；真实净流/实际扣款继续使用 totalDrainPerSec。
export function displayedSalaryDrainPerSec() {
  const sal = staffSalaryPerSec();
  const st = (S.wageState || {}).state;
  return (st === 'dormant' || st === 'losing') ? sal * wageKeepCostMult() : sal;
}
export function displayedDrainPerSec() {
  // 其它消耗器在 EP 为 0 时无法实际运行；这里仅把线程薪资换成应付口径，避免重复制造理论值。
  return displayedSalaryDrainPerSec() + probeDrainPerSec() + faithDrainNow() + hatchDrainPerSec() + atriumDrainPerSec();
}
export function displayedDrainBreakdown() {
  const parts = [];
  const sal = displayedSalaryDrainPerSec();
  if (sal > 0.005) parts.push(`线程薪资 -${fmt(sal)}/s`);
  // v4.3.23 反馈①：领导津贴行删除（津贴机制整体下线，领导消耗并入普通薪资）
  const probe = probeDrainPerSec();
  if (probe > 0.005) parts.push(`载具探采 -${fmt(probe)}/s`);
  const faith = faithDrainNow(); // v2.8.30 ③：信仰生产消耗（圣所产出时）
  if (faith > 0.005) parts.push(`信仰生产 -${fmt(faith)}/s`);
  const hatch = hatchDrainPerSec(); // v3.2.1 反馈⑥：异兽孵化 EP 扣减计入消耗值
  if (hatch > 0.005) parts.push(`异兽孵化 -${fmt(hatch)}/s`);
  const atrium = atriumDrainPerSec(); // v3.3.2 反馈③：灵感工坊蒸馏 EP 扣减计入消耗值
  if (atrium > 0.005) parts.push(`灵感工坊 -${fmt(atrium)}/s`);
  // v4.1.2：RP 满仓时工坊转满仓涓流（每 5s -5万 EP，非连续速率），不进连续消耗数值，
  //   但在明细里单独说明，避免玩家疑惑「工坊开着怎么消耗没变」。
  if ((S.upgrades && S.upgrades.atrium) > 0 && (S.rp || 0) >= rpCap()
    && S.atriumOn !== false && !(S.converterOn && S.converterOn.atrium === false)) {
    parts.push('灵感工坊·RP满仓涓流（每 5s -5万 EP，非连续）');
  }
  return parts;
}
// 兼容既有消费方：drainBreakdown 是实际扣款明细；顶栏/浮窗显式使用 displayedDrainBreakdown。
export function drainBreakdown() {
  const parts = [];
  const sal = salaryDrainPerSec();
  if (sal > 0.005) parts.push(`线程薪资 -${fmt(sal)}/s`);
  const probe = probeDrainPerSec();
  if (probe > 0.005) parts.push(`载具探采 -${fmt(probe)}/s`);
  const faith = faithDrainNow();
  if (faith > 0.005) parts.push(`信仰生产 -${fmt(faith)}/s`);
  const hatch = hatchDrainPerSec();
  if (hatch > 0.005) parts.push(`异兽孵化 -${fmt(hatch)}/s`);
  const atrium = atriumDrainPerSec();
  if (atrium > 0.005) parts.push(`灵感工坊 -${fmt(atrium)}/s`);
  if ((S.upgrades && S.upgrades.atrium) > 0 && (S.rp || 0) >= rpCap()
    && S.atriumOn !== false && !(S.converterOn && S.converterOn.atrium === false)) {
    parts.push('灵感工坊·RP满仓涓流（每 5s -5万 EP，非连续）');
  }
  return parts;
}
// v3.3.1 反馈⑪：消耗口径与实际扣减对齐——
// 原实现直接累加名义薪资/探采/圣所/孵化，休眠期实际只扣保命成本、探采 EP 不足整轮跳过、
// 圣所关闭不扣、EP 为 0 时孵化不扣，导致「消耗/s 远大于产出/s 但 EP 仍在涨」的观感矛盾。
export function salaryDrainPerSec() {
  if ((S.ep || 0) <= 0) return 0; // EP 已空：扣费被钳到 0（与 tickWages 的 min(S.ep, 薪资) 同口径）
  const sal = staffSalaryPerSec();
  const st = (S.wageState || {}).state;
  if (st === 'dormant' || st === 'losing') return sal * wageKeepCostMult(); // 休眠/流失预警只扣保命成本
  return sal;
}
// v3.3.6 反馈①：探采「实际结算」口径——按 DM 剩余容量钳制，只买装得下的部分。
// v3.3.8 反馈①：改连续口径（无「周期」）——EP 一路扣到 0，产出按 DM/s 连续入账；
// EP 余量不足时按剩余 EP 折算，绝不出现「本周期跳过」的中断。
export function probeFlowPerSec() {
  const zero = { epPerSec: 0, dmPerSec: 0, nominalDmPerSec: 0, room: 0, limited: false, epPerDm: 0, wantPerCycle: 0 };
  if (!converterEnabled('vehicles')) return zero;
  const wantMin = vehicleDmPerMin();
  if (wantMin <= 0) return zero;
  const wantDmPerSec = wantMin / 60;
  const room = Math.max(0, dmCap() - (S.dm || 0));
  const epPerDm = vehicleEpPerDm();
  const budgetDm = epPerDm > 0 ? (S.ep || 0) / epPerDm : Infinity; // 剩余 EP 还能换多少 DM
  const dmPerSec = room > 1e-9 ? Math.min(wantDmPerSec, budgetDm) : 0;
  return {
    epPerSec: dmPerSec * epPerDm,
    dmPerSec,
    nominalDmPerSec: wantDmPerSec,
    room,
    limited: wantDmPerSec > dmPerSec + 1e-12,
    epPerDm,
    wantPerCycle: wantDmPerSec * 60,
    affordable: dmPerSec > 1e-12,
    epEmpty: (S.ep || 0) <= 1e-9,
    dmFull: room <= 1e-9,
  };
}
export function probeDrainPerSec() {
  return probeFlowPerSec().epPerSec; // v3.3.6：与 tick 实扣同口径（含容量钳制/EP 不足跳过）
}
export function faithDrainNow() {
  if ((S.ep || 0) <= 0) return 0; // EP 已空：圣所本轮不扣费
  if (S.religion && S.religion.templeOff) return 0; // 圣所关闭/自动暂停 → 不产出不扣费
  return faithDrainPerSec();
}
export function hatchDrainPerSec() {
  const h = ptHatchEpPerSec();
  return (S.ep || 0) > 0 ? h : 0; // EP 为 0 时孵化取不到 EP，不产生消耗
}
// v3.3.2 反馈③：灵感工坊 EP 消耗计入总消耗——原 totalDrainPerSec/drainBreakdown 遗漏工坊
// （150×级数 EP/s），升级后顶栏「消耗」不变多的观感根因。口径与 main.js tick 一致：
// 已购 × 蒸馏开启 × EP 可扣才计。
export function atriumDrainPerSec() {
  const n = (S.upgrades && S.upgrades.atrium) || 0;
  if (n < 1) return 0;
  const enabled = (S.atriumOn !== false) && !(S.converterOn && S.converterOn.atrium === false); // 与 converterEnabled('atrium') 同口径（避免循环导入）
  if (!enabled) return 0; // 工坊关闭：不蒸馏不消耗（与 tick 同口径）
  if ((S.ep || 0) <= 0) return 0; // EP 已空：扣费被钳到 0
  // v4.1.2 BUGFIX：RP 满仓时 rp:atrium 流改走「满仓涓流」（每 5s 扣 5 万 EP，且仅 EP≥5 万触发），
  //   不再按 150×n² 连续扣。旧实现不判满仓 → 顶栏消耗虚高 1350/s（3 级工坊），
  //   与 computeCps 比较后误报红色❗「净流为负」，但 EP 实际仍在涨（用户截图 778<863 却 EP 上涨）。
  //   涓流是「每 5s 跳变 5 万」的周期扣减，不是连续速率，无法与 computeCps（连续）在顶栏同口径比较；
  //   把它按 10000/s 均摊会让 drain 虚高（EP 一旦 <5 万涓流即停），故满仓期间不计入连续消耗，
  //   改由悬浮说明单独交代「RP 满仓：灵感工坊转为每 5s -5万 EP 的满仓涓流」。
  if ((S.rp || 0) >= rpCap()) return 0;
  // v3.12.13 反馈⑫：EP 消耗改随等级平方增长（×n²），快于 RP 产出（×n 线性）——消耗增长明显快于产出
  return (BALANCE.atrium.epRate || 150) * n * n;
}
export function totalDrainPerSec() {
  return salaryDrainPerSec() + probeDrainPerSec() + faithDrainNow() + hatchDrainPerSec() + atriumDrainPerSec();
}
// v3.2.1 反馈⑥：异兽孵化 EP 消耗（与 resourceFlows pt:hatch 流实扣同口径）
// v4.3.20 反馈③：口径统一到实扣——旧式 5000×lv² 与实扣 15000×lv×绑定加成矛盾（lv=3 顶栏虚高 3 倍），
//   与 v4.3.8 修过的工坊 ×n² 同病（孵化漏修）。真值零变化：实扣本来就是这个数，只是显示对齐。
export function ptHatchEpPerSec() {
  if (S.ptAutoHatch !== true || S.ptDistillOn !== true) return 0;
  // v2.8.0 反馈④：单价改读 BALANCE.hatch（此前硬编码 15000，与 balance 两份漂移）
  return (BALANCE.hatch?.epPerSec || 3000) * (S.ptHatchLv || 1) * converterThreadBoost('hatch');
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
function capBasisSignature() {
  let up = 0, bd = 0, tech = 0;
  for (const k in (S.upgrades || {})) up += (S.upgrades[k] || 0);
  for (const k in (S.buildings || {})) bd += (S.buildings[k] || 0);
  for (const k in (S.tech || {})) tech += (S.tech[k] ? 1 : 0);
  return `${up}|${bd}|${tech}|${Object.keys(S.milesDone || {}).length}|${S.storyline || 'default'}|${S.prestigePoints || 0}`;
}
// v3.12.0 反馈③：快照允许回落。旧实现「单调不回落」会把早期一次高 cps 永久钉在上限里，
//   转生 / 吞噬 / 产能结构收缩后上限依旧天文数字。签名只在结构性投入变化时刷新，
//   所以允许回落不会让线程数量 / 薪资四态的实时波动造成上限抖动。
function epCapBasisCps() {
  const sig = capBasisSignature();
  if (S._epCapBasisSig !== sig) {
    S._epCapBasisSig = sig;
    if (!capBasisBusy) {
      capBasisBusy = true;
      let cps = 0;
      // v4.2.1：快照剥离限时 buff——buff（最高 ×20）混入快照会让「结构性产能」随
      // 购买时是否恰好有 buff 大幅虚高；buff 过期后下一次购买触发重算，cap 骤降，
      // 存量 EP 一帧内超上限（v3129 回放 flaky 实证 124%~280%，且超限窗口每帧重现）。
      // 临时屏蔽 buffMult / restBonusMult 两个限时乘区，快照回归「结构性投入」本义。
      const svBU = S.buffUntil, svBM = S.buffMult, svRU = S.restBonusUntil, svRM = S.restBonusMult;
      S.buffUntil = 0; S.restBonusUntil = 0;
      try { cps = computeCps(); } catch { cps = 0; } finally {
        S.buffUntil = svBU; S.buffMult = svBM; S.restBonusUntil = svRU; S.restBonusMult = svRM;
        capBasisBusy = false;
      }
      S._epCapBasisCps = isFinite(cps) && cps > 0 ? cps : 0;
    }
  }
  return S._epCapBasisCps || 0;
}
export function epStorageCap() {
  let cap = 2000;
  // v3.4.8 反馈⑦：缓存优化已从商店删除——此处仅按旧档残留等级继续计入上限（不让老存档凭空掉容量），
  //   新档永远为 0（字段不可再购买）
  {
    const cCfg = B.cacheUpg || { capPer: 8000, capGrowth: 1.15 };
    const cacheLv = S.upgrades['cache'] || 0;
    for (let i = 1; i <= cacheLv; i++) cap += cCfg.capPer * Math.pow(cCfg.capGrowth, i - 1);
  }
  // v2.7.4 ⑥：新增阶段仓库（via upgrade 直读，与 storage/cache 同口径——upgrade 类不进效果引擎）
  // v3.4.6 反馈⑫：曲线对调——备用粮仓改「+4,000/级 ×1.18 递增、20 级封顶」（前期防死锁关键件），
  //   存储节点改「+12,000/级起 ×1.15 递增、无限级」（走下方 B.storage 循环；v3.4.7 反馈②加成递增）
  {
    const rbLv = S.upgrades['reserve_bin'] || 0;
    const rbCfg = B.reserveBin || { capPer: 4000, capGrowth: 1.18, maxLevel: 20 };
    for (let i = 1; i <= rbLv; i++) cap += rbCfg.capPer * Math.pow(rbCfg.capGrowth, i - 1);
  }
  // v3.4.7 反馈②：深井仓储加成逐级递增（+800,000/级起 ×1.15，终局大宗）
  {
    const dCfg = B.deepBin || { capPer: 8e5, capGrowth: 1.15 };
    const dbLv = S.upgrades['deep_bin'] || 0;
    for (let i = 1; i <= dbLv; i++) cap += dCfg.capPer * Math.pow(dCfg.capGrowth, i - 1);
  }
  cap *= researchMult('storage'); // v2.8.25 ②：存储协议（研究点）EP 上限 +8%/级
  // v2.4：存储节点无限升级（v3.4.7 反馈②：级增量 +12,000 起步、逐级 ×1.15 持续递增）
  const storageLv = S.upgrades['storage'] || 0;
  for (let i = 1; i <= storageLv; i++) cap += B.storage.capPer * Math.pow(B.storage.capGrowth, i - 1);
  // v2.0.2：数据中心每级额外加上限（映射现有 1/2/3 级制建筑）
  const dcBonus = B.datacenterCapBonus || [0, 10000, 25000, 50000];
  cap += dcBonus[Math.min(3, (S.buildings && S.buildings.datacenter) || 0)];
  // v2.1 建筑驱动：组D 扩容梯（量子缓存池 +50K/级、维度压缩仓 +5e6/级、超限储存器 +5e9/级）
  // 位置口径经终章锚点校验：m=6 期 1,814,427 / 终局 374,128,594,192
  cap += fxValue('capAdd');
  // 里程碑乘算基座：每个已达成里程碑 +25%（v2.0.2 由 50% 压缩）
  const milesDone = Object.keys(S.milesDone || {}).length;
  cap *= (1 + B.storageMileBonus * milesDone);
  // v3.7.0：线专属仓储加成由规则表给出（深渊线 ×1.15 / 秩序线 ×1.10，行为与旧硬编码一致）
  cap *= lineRule(K.EP_CAP, 1, S);
  // 级制累计带小数尾差，按设计口径四舍五入（20 级满级 146,105）
  cap *= legacyCapMult(); // v2.8.4：记忆库遗存（跨晋升 ×2/座；return 处 round）
  cap *= echoStorageMult(); // v2.9.0：回响·仓储共鸣 ×1.25/级（跨晋升）
  // v3.6.4 反馈②：首次溢出后叠加「时间基座」——按结构性投入快照产能 × capHoursFloor 小时。
  //   与 v3.4.9 ⑤ 的直接 cps 口径不同：这里用 epCapBasisCps()（只在买升级/建筑时刷新、
  //   单调不回落），所以线程数量/心情/薪资/懒惰/吞噬的实时波动不会让上限抖动；
  //   玩家每次加大结构性投入后又会把产能重新纳入，存满一次仍 ≈ 1~3 小时。
  // v3.12.0 反馈③：基座改「相对硬顶 + 取 max」。旧实现 cap = cps×3600h + 结构性值，
  //   cps 快照单调不回落，产能到 1e17 时上限被撑到 1e20，备用粮仓 +4,000/级完全无感。
  //   现在基座最多把结构性上限放大 capOverflowHardRatio 倍；且用 max() 而非相加，
  //   买扩容会等比抬高最终上限 —— 扩容件重新成为 EP 上限的唯一成长来源。
  if (S._rpOverflowSeen) {
    const baseCap = cap;
    const basis = epCapBasisCps();
    const hours = B.capHoursFloor != null ? B.capHoursFloor : 2;
    const mult = B.capOverflowMult != null ? B.capOverflowMult : 3;
    const hardRatio = B.capOverflowHardRatio != null ? B.capOverflowHardRatio : 6;
    const timeFloor = basis * 3600 * hours;
    const floor = Math.min(Math.max(timeFloor, baseCap * mult), baseCap * hardRatio);
    if (isFinite(floor) && floor > 0 && isFinite(cap) && cap > 0) cap = Math.max(cap, floor);
  }
  return Math.round(cap);
}

// ========== v3.0.8：存储类文案统一口径 ==========
// 「存储节点」卡面口径（只留一行「EP 存储上限 +{购买后总量}」）推广到所有扩容项。
// 实现走「临时 +1 级 → 重算 → 还原」，乘区（研究协议/里程碑/遗存/回响/故事线）与
// 各建筑 capAdd 增量自动生效，无需为每个扩容项单独维护增量表，显示值与实购值同源。
// kind: 'upgrade'（S.upgrades 直读项：storage/cache/reserve_bin/deep_bin）
//       'building'（S.buildings 建筑：量子缓存池/维度压缩仓/超限储存器/深渊蓄能池/共鸣回廊/深渊凝析塔/数据中心）
export function epCapAfterBuy(id, kind = 'upgrade') {
  const bucketKey = kind === 'building' ? 'buildings' : 'upgrades';
  if (!S[bucketKey]) S[bucketKey] = {};
  const bucket = S[bucketKey];
  const had = Object.prototype.hasOwnProperty.call(bucket, id);
  const cur = bucket[id] || 0;
  // v3.6.4 ②：临时 +1 级会改变「结构性投入签名」，若不保护就会用假状态刷新产能快照
  const savedSig = S._epCapBasisSig, savedCps = S._epCapBasisCps;
  bucket[id] = cur + 1;
  let cap;
  try { cap = epStorageCap(); }
  finally {
    if (had) bucket[id] = cur; else delete bucket[id]; // 还原：原不存在的键直接删除，不往存档里写 0
    S._epCapBasisSig = savedSig; S._epCapBasisCps = savedCps;
  }
  return cap;
}

// ========== v2.2 缺陷B修复：溢出池公共记账（addEp 与 tickCorruption 同口径） ==========
// 累计入 epOverflowTotal 页头统计；其中 5% 就地转化为 RP（换算 1/10000，满 1 转出、尾数滞留）
function accountEpOverflow(overflow) {
  S.epOverflowTotal = (S.epOverflowTotal || 0) + overflow;
  // v2.5 ④：EP 首次溢出 = 「矩阵存储库」购买入口开放（持久标记，随存档落盘）
  // v3.0.9 反馈②：溢出仅开放仓库入口，不再直接解锁研究点（RP 解锁唯一 = 购入仓库，见 disclosure.anchorDone('rp')）
  if (overflow > 0 && !S._rpOverflowSeen) {
    S._rpOverflowSeen = true;
  }
  // v2.8.22 ⑤：EP 达到上限后的溢出转化 RP，效率与蒸馏一致（1 RP = 蒸馏率 EP，蒸馏塔升级/星渊罗盘效率同步生效），
  // 满 1 RP 转出、尾数滞留池中（与蒸馏同口径，避免溢出自然产 RP 绕过蒸馏塔投入）
  // v3.0.9 反馈②：RP 未解锁（未购矩阵存储库）前溢出不转化 RP——杜绝绕过仓库白得研究点
  if (overflow > 0 && ((S.upgrades && (S.upgrades.rp_vault || 0) >= 1) || (S.upgrades && (S.upgrades.atrium || 0) >= 1))) {
    const rate = rpDistillRate();
    S._overflowRpPool = (S._overflowRpPool || 0) + overflow;
    const gained = Math.floor(S._overflowRpPool / rate);
    if (gained > 0) {
      S._overflowRpPool -= gained * rate;
      addRp(gained); // v2.8.27 ②：RP 存储上限（矩阵存储库扩容）
    }
  }
}

// ========== v2.1 D1：EP 唯一加成入口（受上限约束 + 统一记账） ==========
export function addEp(amount) {
  if (!isFinite(amount) || amount <= 0) return 0;
  const cap = epStorageCap();
  const before = S.ep;
  S.ep = Math.min(cap, S.ep + amount);
  const gained = S.ep - before;
  if (gained > 0) {
    S.runEarned += gained;
    S.allTimeEp += gained;
    gainRes('ep', gained); // v3.12.13：EP 累计获得（任务进度口径）
  }
  // v2.8.13：任务进度（earnedFull）仅统计挂机产出（main.js tick），一次性入账（点击/任务奖励/事件/远征/离线）不计入任务 EP 要求
  // v2.1 溢出池承接 + v2.2 缺陷B修复：上限打满后被丢弃的 EP 经公共函数记账（与 tickCorruption 同口径）
  const overflow = amount - gained;
  if (overflow > 0) accountEpOverflow(overflow);
  return gained;
}

// ========== 格式化（v3.6.1 抽至 src/core/format.js，此处 import 供内部使用 + 再导出保持兼容） ==========
import { fmt, fmtRes, fmtTime } from '../core/format.js';
export { fmt, fmtRes, fmtTime };
