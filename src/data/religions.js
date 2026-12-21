// v2.5.7：宗教系统数据——圣印（升级点）/圣所（信仰产出）/赞颂-超验-隐密圣学转化链/FP 容量。
// v4.2.0（组织时代）：八分支一次性退役（全局乘区钩子全部摘除，见 docs/提案-宗教玩法v2-组织时代.md §九）；
// 身份=组织（发源地建筑，P3 接入）；本表只剩圣印/圣所/转化链数值。
// 章节 6「神格」条件（faith≥1 或 religion 非空）与 line_faith 故事线直接沿用。
import { S } from '../state.js';
import { relicMult } from './relics.js'; // v2.7.0：永暗祷文——信仰产出乘区
import { FP_BALANCE } from './balance.js'; // v3.12.10 ③：FP 节奏基准（产出 / 上限同源）
import { geomSeriesSum } from '../core/pricing.js'; // 仓库逐级增量统一走几何级数原语
import { coreFpPerSec } from './faithBuildings.js'; // v4.8.7：共同香火通用建筑 FP 产出
import { shapeFaithMult } from './shapes.js'; // v5.x 异形·信条：信仰产出成长加成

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
// v5.2.7（用户 12-12「先处理消耗端」）：第 2 级起成本封顶在「当前 FP 上限 × 0.85」。
//   旧式 4000×2.9^lv 在 ch4/5 是 11,600 / 33,640，而 FP 上限只有 4,745——要装下得把圣龛升到
//   15 级（8.4e8 EP，而 ch5 整章 EP 产量才 7.3e7）。结果圣印从第 2 级起结构性不可达：
//   ch3 的 FP 消耗是 0、ch4/ch5 各只花掉 4,000，其余全部贴顶。FP 成了没有出口的死资源。
//   首级仍固定 4,000：vowGrant 赠礼恰好买断首枚（v3.12.18 契约，不新增数值膨胀）。
//   上限被圣龛/虚空祭坛拉到足够大之后，成本自动回到 2.9^lv 曲线，终局门槛不受影响。
export function sealUpgradeCost(level) {
  const raw = Math.round(4000 * Math.pow(2.9, level));
  if (level <= 0) return raw;
  return Math.min(raw, Math.max(2000, Math.round(faithCap() * 0.85)));
}

// 圣所（信仰产出建筑）：EP 购买，每级 +0.01 信仰/s，无等级上限（v3.12.10 ③ 由 0.05 下调）
// v3.4.8 反馈②：升级曲线大幅变陡（growth 1.35→1.70）——Lv1 85 万 / Lv5 710 万 / Lv10 1.0 亿 / Lv15 14 亿 EP，
//   配合「单位 FP 的 EP 消耗随级递增」双管，避免无限连点堆等级（此前 1.35 每级只贵 35%，可买几十级）
// v3.12.10 ③：每级 FP 产出 0.05 → 0.01（降低获取速度）；单位 FP 的 EP 消耗保持 2000 不变，
//   于是「攒到某价格要多少 EP」没变，只是时间拉长——这正是「购买价格需要累计一段时间」的落点。
// v4.8.14（用户 12-07）：圣所经济重心从「一次性购买」转向「持续消耗」——
//   购买成本下调（base 5e5→3e5、growth 1.70→1.55），每秒 EP 消耗上调且随等级指数变陡
//   （基准 7200→8000，单位 FP 的 EP 系数改 ×1.18^(级-1)）。等级越高，每秒扣的 EP 与产出的 FP 都更多，
//   但 EP/FP 比值增长更快（Lv10 约 3.5万 EP/FP，旧线性仅 2.3万）。
export const TEMPLE = { id: 'faith_temple', name: '圣所', base: 3e5, growth: 1.55, cap: Infinity,
  faithPerSec: FP_BALANCE.ratePerTempleLv, faithEpPerUnit: 8000, epPerUnitGrowth: 0.18 }; // v4.8.14：指数基数（旧 0.25 线性）
export function templeCost() {
  const lv = (S.religion && S.religion.temple) || 0;
  return Math.round(TEMPLE.base * Math.pow(TEMPLE.growth, lv));
}
export function templeFaithPerSec() {
  if (S.religion && S.religion.templeOff) return 0; // v3.0.1：圣所关闭——停止信仰产出（不消耗 EP）
  let r = TEMPLE.faithPerSec * ((S.religion && S.religion.temple) || 0);
  // v2.6.0 深潜：深渊共鸣——信仰产出 ×1.5/级
  if (S.delve && S.delve.up && S.delve.up.resonance > 0) r *= Math.pow(1.5, S.delve.up.resonance);
  // v2.7.0 遗物：永暗祷文——信仰产出 +15%/级（DM 超长线消费）
  r *= relicMult('prayer');
  // v2.8.25 ②：圣颂研究（研究点）——信仰产出 +10%/级（内联读取，避免 religions→economy 循环依赖）
  const flv = (S.rpTheories && S.rpTheories.rp_faith) || 0;
  if (flv > 0) r *= (1 + 0.10 * flv);
  // v4.8.7：共同香火通用建筑（香堂/修道院/篝火营地）——线内固定 FP 产出，不进全局乘区
  r += coreFpPerSec(S);
  return r * shapeFaithMult(S);
}

// ===== v4.2.0 组织时代：神谕塔/圣战军已随八分支一同退役（功能并入 P3 对抗 / P4 产线） =====

export function religionUnlocked() { return !!(S.religion && S.religion.unlocked); }

// ===== v2.8.6 B1a：信仰 → 赞颂 → 虔诚 → 超验 → 隐密圣学（参考 KG Order of the Sun 四层转化） =====
// 克制原则：转化收益不设上限、超验成本指数涨、隐密圣学跨周期保留但解锁科技每轮重研
export const PRAISE = {
  rateBase: 0.1,         // 转化率基础（v5.5：FP→虔诚不再 1:1，下调为 10%）
  ratePerTranscend: 0.05,// 每超验层级 转化率 +0.05（叠乘于平方项：rate = 0.1 + 0.05×T²）
  devPerSqrt: 0.02,      // 虔诚全局加成 = √虔诚 × 0.02（虔诚本身与全局加成都无上限）
  // 超验成本大幅上调：1000 × 4.0^层级（原 100 × 3.0^层级）
  transcendBase: 1000,
  transcendGrowth: 4.0,
};
export const SECRET_SANCTUMS = [
  { id: 'black_sanctum', name: '黑曜圣所', needTranscend: 1, costFaithBase: 10, costFaithGrowth: 1.8, devGate: 10, maxLv: 10,
    fx: { key: 'devMult', v: 0.15 }, desc: '虔诚全局加成 +15%/座' },
  { id: 'star_hall',     name: '星辰回廊', needTranscend: 3, costFaithBase: 50, costFaithGrowth: 1.8, devGate: 50, maxLv: 10,
    fx: { key: 'faith', v: 0.20 }, desc: '信仰产出 +20%/座' },
  { id: 'void_altar',    name: '虚空祭坛', needTranscend: 5, costFaithBase: 200, costFaithGrowth: 1.8, devGate: 200, maxLv: 10,
    fx: { key: 'faithCap', v: 1.00 }, desc: '信仰存储上限 +100%/座' },
];
export function devotion() { return S.devotion || 0; }
export function transcendLevel() { return (S.transcend) || 0; }
export function secretSanctumLv(id) { return (S.secretSanctums && S.secretSanctums[id]) || 0; }
export function secretSanctumMax(id) { return (SECRET_SANCTUMS.find(x => x.id === id) || {}).maxLv || 0; }
export function secretSanctumMaxed(id) {
  const max = secretSanctumMax(id);
  return max > 0 && secretSanctumLv(id) >= max;
}
// 隐密圣学加成乘区（唯一真源）：按表内 fx.v × 座数生成 1 + bonus；无座数时恒为 1。
export function secretSanctumFactor(id) {
  const d = SECRET_SANCTUMS.find(x => x.id === id);
  if (!d || !d.fx) return 1;
  const lv = Math.min(secretSanctumLv(id), d.maxLv || secretSanctumLv(id));
  return lv > 0 ? 1 + d.fx.v * lv : 1;
}
// 5.3：隐密圣学改为消耗 FP（原余烬改为 ×100 的 FP 口径），不再跨玩法消耗深渊子货币
export function secretSanctumCost(id) {
  const d = SECRET_SANCTUMS.find(x => x.id === id);
  if (!d) return 0;
  const lv = Math.min(secretSanctumLv(id), d.maxLv || secretSanctumLv(id));
  return Math.round(d.costFaithBase * 100 * Math.pow(d.costFaithGrowth, lv));
}
// 赞颂转化率 = 0.1 + 0.05 × 超验层级²（KG 风格：每层平方提升）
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
  cap *= secretSanctumFactor('void_altar');
  return Math.round(cap);
}

// v4.8.7：圣龛升级后的 FP 上限增量（只显示增加量，不显示总容量）
export function faithCapNextDelta() {
  const lv = (S.upgrades && S.upgrades.faith_vault) || 0;
  const cur = geomSeriesSum({ first: FP_BALANCE.capPerVaultLv, growth: FP_BALANCE.capVaultGrowth, n: lv });
  const next = geomSeriesSum({ first: FP_BALANCE.capPerVaultLv, growth: FP_BALANCE.capVaultGrowth, n: lv + 1 });
  const mult = secretSanctumFactor('void_altar');
  return Math.round((next - cur) * mult);
}

// v3.12.18 反馈②：反解「容量装下 target 还差几级誓约圣龛」——纯读当前 S，不改任何状态。
// 返回 0 起算的圣龛等级 n（使 faithCap(n) ≥ target 的最小 n）；400 级封顶防呆。
// 虚空祭坛乘区按现有座数折算（与 faithCap 同式）；只用于 UI 提示，不参与任何购买判定。
export function vaultLvFor(target) {
  const grant = S.religion && S.religion.unlocked ? FP_BALANCE.vowGrant : 0;
  const mult = secretSanctumFactor('void_altar');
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
// 虔诚全局加成 = √虔诚 × devPerSqrt × 黑曜圣所乘区（1 + 15%/座）；不设软上限。
export function devotionMult() {
  const dev = S.devotion || 0;
  if (dev <= 0) return 1;
  let bonus = Math.sqrt(dev) * PRAISE.devPerSqrt;
  bonus *= secretSanctumFactor('black_sanctum');
  return 1 + bonus;
}
// 超验成本
export function transcendCost() {
  const t = transcendLevel();
  return Math.round(PRAISE.transcendBase * Math.pow(PRAISE.transcendGrowth, t));
}
export function sealLevel() { return (S.religion && S.religion.seal) || 0; }
