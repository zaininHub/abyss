// v2.5.7：宗教系统数据——多种分支（按游戏进度解锁），产出信仰，仓库有库存后解锁
// 分支倍率钩子已在 economy.js/pets.js 消费（sun/genesis/moon/reveal/nature/immortal/omnipot），
// 本表补 UI 元数据 + 进度门控 + 圣印（升级点）/圣所（信仰产出）数值。
// 全流程衔接：新手期仓库解锁 → 中期 RP 解锁更多分支 → 后期 DM 解锁 → 终局 ES 解锁最强分支；
// 章节 6「神格」条件（faith≥1 或 religion 非空）与 line_faith 故事线直接沿用。
import { S } from '../state.js';
import { relicMult } from './relics.js'; // v2.7.0：永暗祷文——信仰产出乘区
import { FP_BALANCE } from './balance.js'; // v3.12.10 ③：FP 节奏基准（产出 / 上限同源）
import { geomSeriesSum } from '../core/pricing.js'; // 仓库逐级增量统一走几何级数原语

// 分支定义（可见性随进度；选一锁定，跨转生保留——crossRun 含 religion）
export const RELIGIONS = [
  { id: 'sun',      name: '日耀议会',   icon: '☀️', desc: '全局产出 +100%',          effect: '全局产出 +100%',          gate: () => true,
    hook: (s) => (s.religion && s.religion.sun) ? 2 : 1 },
  { id: 'genesis',  name: '创世枢机',   icon: '⚙️', desc: '所有成本 -20%',          effect: '所有成本 -20%',        gate: () => true,
    hook: (s) => (s.religion && s.religion.genesis) ? 0.8 : 1 },
  { id: 'moon',     name: '刺客',       icon: '🗡️', desc: '离线效率 +50%',          effect: '离线效率 +50%',        gate: () => !!(S.resDiscovered && S.resDiscovered.rp),
    hook: (s) => (s.religion && s.religion.moon) ? 1.5 : 1 },
  { id: 'reveal',   name: '圣殿骑士',   icon: '🛡️', desc: '项目奖励 +100%',            effect: '项目奖励 +100%',          gate: () => !!(S.resDiscovered && S.resDiscovered.rp),
    hook: (s) => (s.religion && s.religion.reveal) ? 2 : 1 },
  { id: 'nature',   name: '自然亲和',   icon: '🌿', desc: '异兽加成 +100%',            effect: '异兽加成 +100%',          gate: () => !!(S.resDiscovered && S.resDiscovered.rp),
    hook: (s) => (s.religion && s.religion.nature) ? 2 : 1 },
  { id: 'immortal', name: '永生日轮',   icon: '♾️', desc: '转生 ES 获得 +100%',        effect: 'ES 获得 +100%',           gate: () => !!(S.resDiscovered && S.resDiscovered.dm),
    hook: (s) => (s.religion && s.religion.immortal) ? 2 : 1 },
  { id: 'omnipot',  name: '全知教团',   icon: '🔱', desc: '全局产出 +900%',         effect: '全局产出 +900%',         gate: () => (S.es || 0) >= 1,
    hook: (s) => (s.religion && s.religion.omnipot) ? 10 : 1 },
  // v3.6.0 方向④：宗教↔裂隙联动分支
  { id: 'abyss',    name: '深渊崇拜',   icon: '🌑', desc: '裂隙余烬产出 +100%',      effect: '裂隙余烬产出 +100%',      gate: () => !!(S.resDiscovered && S.resDiscovered.dm),
    hook: (s) => (s.religion && s.religion.abyss) ? 2 : 1 },
];

// 圣印（升级点）：随进度解锁等级上限——基础 3 / RP 后 5 / DM 后 8 / ES 后 10
export function sealMaxLevel() {
  let max = 3;
  if (S.resDiscovered && S.resDiscovered.rp) max = 5;
  if (S.resDiscovered && S.resDiscovered.dm) max = 8;
  if ((S.es || 0) >= 1) max = 10;
  // v2.6.0 深潜：深渊共鸣——圣印上限 +2/级（终局扩展，最高 10+2×3=16）
  if (S.delve && S.delve.up && S.delve.up.resonance > 0) max += 2 * S.delve.up.resonance;
  return max;
}

// v3.12.12 反馈②：圣印 FP 消耗大幅提高——起步 500 → 4000（×2.9/级不变），压低早期连点、拔高终局门槛
export function sealUpgradeCost(level) {
  return Math.round(4000 * Math.pow(2.9, level));
}

// 圣所（信仰产出建筑）：EP 购买，每级 +0.01 信仰/s，无等级上限（v3.12.10 ③ 由 0.05 下调）
// v3.4.8 反馈②：升级曲线大幅变陡（growth 1.35→1.70）——Lv1 85 万 / Lv5 710 万 / Lv10 1.0 亿 / Lv15 14 亿 EP，
//   配合「单位 FP 的 EP 消耗随级递增」双管，避免无限连点堆等级（此前 1.35 每级只贵 35%，可买几十级）
// v3.12.10 ③：每级 FP 产出 0.05 → 0.01（降低获取速度）；单位 FP 的 EP 消耗保持 2000 不变，
//   于是「攒到某价格要多少 EP」没变，只是时间拉长——这正是「购买价格需要累计一段时间」的落点。
export const TEMPLE = { id: 'faith_temple', name: '信仰圣所', base: 5e5, growth: 1.70, cap: Infinity,
  faithPerSec: FP_BALANCE.ratePerTempleLv, faithEpPerUnit: 7200, epPerUnitGrowth: 0.35 }; // v4.6.24：EP 单价阶梯——FP 高于 PT（6000），信仰是比异兽更高级的 EP 消耗
export function templeCost() {
  const lv = (S.religion && S.religion.temple) || 0;
  return Math.round(TEMPLE.base * Math.pow(TEMPLE.growth, lv));
}
export function templeFaithPerSec() {
  if (S.religion && S.religion.templeOff) return 0; // v3.0.1：圣所关闭——停止信仰产出（不消耗 EP）
  let r = TEMPLE.faithPerSec * ((S.religion && S.religion.temple) || 0);
  // v2.6.0 深潜：深渊共鸣——信仰产出 ×1.5/级
  if (S.delve && S.delve.up && S.delve.up.resonance > 0) r *= Math.pow(1.5, S.delve.up.resonance);
  // v2.6.4 ⑤：神谕塔——信仰产出 ×1.15/级（超长线后期升级，消耗信仰）
  const olv = oracleLevel();
  if (olv > 0) r *= Math.pow(1 + ORACLE.effect, olv);
  // v2.7.0 遗物：永暗祷文——信仰产出 +15%/级（DM 超长线消费）
  r *= relicMult('prayer');
  // v2.8.25 ②：圣颂研究（研究点）——信仰产出 +10%/级（内联读取，避免 religions→economy 循环依赖）
  const flv = (S.rpTheories && S.rpTheories.rp_faith) || 0;
  if (flv > 0) r *= (1 + 0.10 * flv);
  return r;
}

// ===== v2.6.4 ⑤ 信仰超长线：神谕塔 / 圣战军（消耗信仰的后期升级点） =====
export const ORACLE = { id: 'oracle', name: '神谕塔', base: 2500, growth: 2.6, cap: 5, effect: 0.15, desc: '信仰产出 +15%/级' }; // v3.0.3 后续反馈⑦：600×2.2 // v3.3.7 反馈⑤：过于便宜 → 2500×2.6（到满级总投入 ×9.7）

export const CRUSADE = { id: 'crusade', name: '圣战军', base: 5000, growth: 2.7, cap: 5, effect: 0.12, desc: '全局产出 +12%/级' }; // v3.0.3 后续反馈⑦：1000×2.3 // v3.3.7 反馈⑤：过于便宜 → 5000×2.7（到满级总投入 ×8.6）
export function oracleLevel() { return (S.religion && S.religion.oracle) || 0; }
export function crusadeLevel() { return (S.religion && S.religion.crusade) || 0; }
export function oracleCost() { const lv = oracleLevel(); return Math.round(ORACLE.base * Math.pow(ORACLE.growth, lv)); }
export function crusadeCost() { const lv = crusadeLevel(); return Math.round(CRUSADE.base * Math.pow(CRUSADE.growth, lv)); }

export function religionUnlocked() { return !!(S.religion && S.religion.unlocked); }

// ===== v2.8.6 B1a：信仰 → 赞颂 → 虔诚 → 超验 → 隐密圣学（参考 KG Order of the Sun 四层转化） =====
// 克制原则：转化收益软上限、超验成本指数涨、隐密圣学跨周期保留但解锁科技每轮重研
export const PRAISE = {
  thresholdRatio: 0.8,   // 信仰 ≥ 容量 80% 才可赞颂
  rateBase: 1,           // 转化率基础
  ratePerTranscend: 0.25,// 每超验层级 转化率 +0.25（叠乘于平方项：rate = 1 + 0.25×T²）
  devPerSqrt: 0.02,      // 虔诚全局加成 = √虔诚 × 0.02（软上限）
  devSoftCap: 0.40,      // 软上限 40%
  devSoftAfter: 500,     // 虔诚 > 500 后衰减 50%
  transcendBase: 100,    // 超验成本 100 × 2.2^层级
  transcendGrowth: 3.0, // v2.8.30 ⑤：超验涨价（2.2→3.0，后期虔诚消耗更重）
};
export const SECRET_SANCTUMS = [
  { id: 'black_sanctum', name: '黑曜圣所', needTranscend: 1, costEmberBase: 10, costEmberGrowth: 1.8, devGate: 10,
    fx: { key: 'devCap', v: 0.10 }, desc: '虔诚加成软上限 +10%/座' },
  { id: 'star_hall',     name: '星辰回廊', needTranscend: 3, costEmberBase: 50, costEmberGrowth: 1.8, devGate: 50,
    fx: { key: 'faith', v: 0.10 }, desc: '信仰产出 +10%/座' },
  { id: 'void_altar',    name: '虚空祭坛', needTranscend: 5, costEmberBase: 200, costEmberGrowth: 1.8, devGate: 200,
    fx: { key: 'faithCap', v: 0.50 }, desc: '信仰存储上限 +50%/座' },
];
export function devotion() { return S.devotion || 0; }
export function transcendLevel() { return (S.transcend) || 0; }
export function secretSanctumLv(id) { return (S.secretSanctums && S.secretSanctums[id]) || 0; }
export function secretSanctumCost(id) {
  const d = SECRET_SANCTUMS.find(x => x.id === id);
  if (!d) return 0;
  return Math.round(d.costEmberBase * Math.pow(d.costEmberGrowth, secretSanctumLv(id)));
}
// 赞颂转化率 = 1 + 0.25 × 超验层级²（KG 风格：每层平方提升）
export function praiseRate() {
  const t = transcendLevel();
  return PRAISE.rateBase + PRAISE.ratePerTranscend * t * t;
}
// 信仰存储上限：基础 100 + 誓约圣龛逐级扩容 + 圣印×20，虚空祭坛 ×(1+0.5/座)
// v3.5.0 反馈②：FP 上限拆成独立建筑「誓约圣龛」（升级商店，EP 购买）——
//   圣所只负责产出信仰，不再顺带给上限；圣印仍按每级 +20 提供少量上限。
// v3.12.10 ③：首级增量 50 → 180，且改从 FP_BALANCE / 升级卡 fx.value 同一真源派生，
//   不再在两处各写一遍 50；级数求和委托 pricing.geomSeriesSum（与其它仓库同口径）。
export function faithVaultBonus() {
  const lv = (S.upgrades && S.upgrades.faith_vault) || 0;
  return geomSeriesSum({ first: FP_BALANCE.capPerVaultLv, growth: FP_BALANCE.capVaultGrowth, n: lv });
}
export function faithCap() {
  // v3.12.18：初誓赠礼——解锁即得 FP_BALANCE.vowGrant 容量（不进圣龛/圣印曲线，老档免迁移）。
  //   直接读 S.religion.unlocked：data 层反向 import modules 的 religionUnlocked() 会成环。
  const grant = S.religion && S.religion.unlocked ? FP_BALANCE.vowGrant : 0;
  let cap = FP_BALANCE.capBase + grant + faithVaultBonus() + sealLevel() * FP_BALANCE.sealCapPerLv;
  const va = secretSanctumLv('void_altar');
  if (va > 0) cap *= (1 + 0.5 * va);
  return Math.round(cap);
}

// v3.12.18 反馈②：反解「容量装下 target 还差几级誓约圣龛」——纯读当前 S，不改任何状态。
// 返回 0 起算的圣龛等级 n（使 faithCap(n) ≥ target 的最小 n）；400 级封顶防呆。
// 虚空祭坛乘区按现有座数折算（与 faithCap 同式）；只用于 UI 提示，不参与任何购买判定。
export function vaultLvFor(target) {
  const grant = S.religion && S.religion.unlocked ? FP_BALANCE.vowGrant : 0;
  const va = secretSanctumLv('void_altar');
  const mult = va > 0 ? (1 + 0.5 * va) : 1;
  const fixed = FP_BALANCE.capBase + grant + sealLevel() * FP_BALANCE.sealCapPerLv;
  for (let n = 0; n <= 400; n++) {
    const cap = Math.round((fixed + geomSeriesSum({ first: FP_BALANCE.capPerVaultLv, growth: FP_BALANCE.capVaultGrowth, n })) * mult);
    if (cap >= target) return n;
  }
  return null;
}
// 当前产出下从空仓到满仓的秒数（面板用；圣所未建或已关闭时返回 Infinity）。
// 与 FP_BALANCE.targetFillSec 对照，即可一眼看出「上限是不是 1 小时量级」。
export function fpCapFillSec() {
  const r = templeFaithPerSec();
  return r > 0 ? faithCap() / r : Infinity;
}
// 虔诚全局加成（软上限：≤40% 线性，超出部分 50% 衰减；黑曜圣所抬高软上限 +10%/座）
export function devotionMult() {
  const dev = S.devotion || 0;
  if (dev <= 0) return 1;
  let bonus = Math.sqrt(dev) * PRAISE.devPerSqrt;
  let cap = PRAISE.devSoftCap * (1 + 0.10 * secretSanctumLv('black_sanctum'));
  if (bonus > cap) bonus = cap + (bonus - cap) * 0.5; // 软上限后 50% 衰减
  return 1 + bonus;
}
// 超验成本
export function transcendCost() {
  const t = transcendLevel();
  return Math.round(PRAISE.transcendBase * Math.pow(PRAISE.transcendGrowth, t));
}
export function branchOf() { return S.religion && S.religion.branch ? S.religion.branch : null; }
export function sealLevel() { return (S.religion && S.religion.seal) || 0; }

export function visibleReligions() { return RELIGIONS.filter(r => r.gate()); }
