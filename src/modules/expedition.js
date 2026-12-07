import { S, save } from '../state.js';
import { BALANCE } from '../data/balance.js';
import { fmt, hasTech, addEp, addRp, addDm, addPt, unitCost, researchMult, spendRes, gainRes } from './economy.js';
import { log, toast, dirty } from '../core/runtime.js'; // v3.0.0 测试性解耦：侧效工具下沉到 DOM 无关的 core
import { panelShell } from '../ui/widgets.js'; // v3.6.1 抽出共性 UI 构件（面板壳）
import { fmtLongDuration, fmtMultDelta } from '../core/format.js';
import { accessCheck } from '../core/access.js'; // v2.3.0：出发/殖民权限唯一出口
// v4.8.14：相对论论文链（纯数据/纯函数，避免与 shop 循环依赖）
import {
  RELATIVITY_PAPERS, relPaperLearned, relativityLearnedCount, nextRelativityPaper,
  relativityLegacy, warpMastered as relWarpMastered, relativityJumpBonus, relativityWarpCostMult,
} from '../data/relativity.js';
// v4.3.25 反馈④：领导全局加成接入殖民 RP 产出
import { leaderGlobalMult } from './threadBinding.js';
// v4.4：一天 = 10 分钟的唯一真源（航行时间不能再按 86400s 算）
// v4.8.13：远征改「在线游戏天」——只随在线帧 dt 推进，暂停/离线都冻结
import { SEC_PER_DAY, MS_PER_DAY } from '../core/time.js';
// v5.0 星际：独立线程池 + 抽卡 + 四线 + 战争线
import {
  starState, starCoreCount, addStarCore, gachaUnlocked,
  techLineUnlocked, deathStarRevealed,
} from './starState.js';
import { pullStarGacha, getLastGachaResults, gachaPityInfo } from './starGacha.js';
import {
  ownedStarThreads, starLineState, starLineUnlocked, starLineSlots, starLineBonusOf,
  starDrainPerSec, starLinePerSec, activeStarThreadsInLine, upgradeStarLine,
} from './starThreads.js';
import {
  warUnlocked, faction, chooseFaction, sectorState, controlledSectors,
  fleetPower, fleetCapacity, fleetUsed, shipCost, buildShip,
  pendingBuilds, attackSector, recruitHero, sectorIncomePerSec,
  taskState, startStarTask, deathStarStatus, assaultDeathStar,
} from './galacticWar.js';
import { STAR_LINES, STAR_LINE_BY_ID, MAX_LINE_LEVEL, lineUpgradeCost } from '../data/starLines.js';
import { FACTIONS, FACTION_SWITCH_COST, SECTORS, SHIPS, SHIP_IDS, HEROES, HERO_IDS, WAR, STAR_TASKS, STAR_TASK_IDS } from '../data/galacticWar.js';
export { fmtLongDuration }; // 保留原有导出路径，外部模块无需改动

// v3.6.0 方向⑤⑧：星际探索重构——
//   出发消耗 EP 起步 M 量级、按数量级递增（1e6 → 1e11），时间按「天」计（1/2/4/7/14/30 天）；
//   每个星系可单独「建立殖民地」：殖民后该星系探索消耗 ×0.1（降一数量级）、时间 ÷24（天→小时）；
//   跃迁（相对论）：researchMult('jump') 提供跃迁效率，缩短航行时间（c 为光速硬约束，见 BALANCE.jump）；
//   按星球区分探索，每个星系归属一个星系群（BALANCE.starRes.groups），返回该群专属星际资源
//   （stardust/voidmite/dmite/plasma/exo），researchMult('starres') 提升专属资源产出。
export const GALAXIES = [
  // v4.3.3 反馈⑧（CH4 修复）：moon 的 RP/PT 门槛按 ch4 经济重标定（RP 峰值 ~650、PT 上限 ~1.2e3）——
  //   原 rp:1e5/pt:8e4 与 ch4 差两个数量级，星图解锁后仍无法派出任何远征 → ch5 条件 expeditionsDone>=8 永不可达。
  //   EP 1e6 不动（数量级链 1e6→1e11 保持，v360 单测零改）；后续星系成本不变，仅首站门槛对齐。
  // v4.4.0：ch4 只开月球一站（1/6≈17%）；PT 约 300/2 日，8 趟 = 800 RP/2400 PT，按 ch4 经济重标。
  // v4.6.28 压章门（实测 ch4 驻留 321 天的元凶）：首支远征启动成本对齐 ch4 早期产能——
  //   原 pt:300 在早期 PT 产率下要攒 ~250 天（AI day570 才派出第一支远征），整个远征资源链
  //   被首站门槛卡死。ep 1e6→3e5 / rp 100→50 / pt 300→120；durDays/产出不动，中后期无感。
  // v5.0：EP 部分在 galaxyCost() 统一 ×5（数据表保留原量级，便于旧测试与逐站链条阅读）。
  { id: 'moon',      name: '月球基地',   icon: '🌙', group: 'g6', durDays: 1,  minChapter: 4, cost: { ep: 3e5,  rp: 50,   pt: 120 },   cps: 2,    starCore: 8,  res: ['stardust', 'exo'],     resBase: 20,   colonyCps: 200,   colonyRp: 0.1,  desc: '近地深空前哨' },
  { id: 'mars',      name: '火星前哨',   icon: '🔴', group: 'g1', durDays: 2,  minChapter: 5, cost: { ep: 1e7,  rp: 1e6,  pt: 8e5 },   cps: 10,   starCore: 12, res: ['stardust', 'voidmite'], resBase: 60, colonyCps: 1500,  colonyRp: 0.5,  desc: '红色行星采样' },
  { id: 'jupiter',   name: '木星轨道',   icon: '🪐', group: 'g4', durDays: 4,  minChapter: 5, cost: { ep: 1e8,  rp: 1e7,  pt: 8e6 },   cps: 40,   starCore: 18, res: ['voidmite', 'dmite'],  resBase: 200, colonyCps: 1.2e4, colonyRp: 2,    desc: '气态巨行星勘探' },
  { id: 'centauri',  name: '半人马座',   icon: '⭐', group: 'g2', durDays: 7,  minChapter: 6, cost: { ep: 1e9,  rp: 1e8,  pt: 8e7 },   cps: 200,  starCore: 28, res: ['dmite', 'plasma'],   resBase: 600, colonyCps: 1e5,   colonyRp: 10,   desc: '恒星际远航' },
  { id: 'edge',      name: '银河边缘',   icon: '🌌', group: 'g3', durDays: 14, minChapter: 6, cost: { ep: 1e10, rp: 1e9,  pt: 8e8 },   cps: 800,  es: 2, starCore: 45, res: ['exo', 'stardust'], resBase: 2000, colonyCps: 8e5, colonyRp: 50, desc: '银河边缘 · 额外 ES' },
  { id: 'andromeda', name: '仙女座',     icon: '🌠', group: 'g5', durDays: 30, minChapter: 7, cost: { ep: 1e11, rp: 1e10, pt: 8e9 },   cps: 3000, es: 10, starCore: 70, res: ['plasma', 'exo'],  resBase: 8000, colonyCps: 6e6, colonyRp: 300, desc: '河外远征 · 丰厚 ES' },
];

export const FUEL_BURN_PER_SEC = 2;   // 燃料模式：每秒燃烧 CPS
export const FUEL_GLOBAL_MULT = 1.5;  // 燃料模式：全局产出 ×1.5（globalMult 接线）
export const FUEL_UNLOCK_COST = 120;  // v4.8.13：燃料模式改为 CPS 一次性买断（不再开局免费）

// ===== v5.0：星图改名「星际」；运行时状态由 modules/starState.js 统一懒初始化 =====
export function starDay() { return starState().day; }
export function fuelUnlocked() { return starState().fuelUnlocked; }
export function fuelUnlockCost() { return FUEL_UNLOCK_COST; }
// 首次获得任一星际专属资源后，星群/跃迁等「资源相关」内容才有阅读价值
export function starResSeen() {
  const r = S.starRes || {};
  return Object.keys(r).some(k => (r[k] || 0) > 0);
}
// v4.8.14：相对论论文进度（懒初始化，不 bump SAVE_VERSION、不自动填旧档）
function ensureRelPapers() {
  const st = starState();
  if (!st.papers || typeof st.papers !== 'object') st.papers = {};
  return st.papers;
}
export function warpMastered() { return relWarpMastered(S); }
// v5.0：科技线降低相对论研究 CPS 成本（只影响星际内部，不碰大世界资源）
export function relativityPaperCost(p) {
  if (!p) return 0;
  const cut = starLineBonusOf('tech').paperCost || 0;
  return Math.round(p.cost * Math.max(0.2, 1 - cut));
}
export function buyRelativityPaper(id) {
  const idx = RELATIVITY_PAPERS.findIndex(p => p.id === id);
  if (idx < 0) return { ok: false, reason: '未知论文' };
  ensureRelPapers();
  const p = RELATIVITY_PAPERS[idx];
  if (relPaperLearned(S, p.id)) return { ok: false, reason: '该论文已完成' };
  if (idx > 0 && !relPaperLearned(S, RELATIVITY_PAPERS[idx - 1].id)) {
    return { ok: false, reason: `需先完成《${RELATIVITY_PAPERS[idx - 1].title}》` };
  }
  const cost = relativityPaperCost(p);
  if ((S.starCps || 0) < cost) return { ok: false, reason: `星际燃料 CPS 不足（需 ${fmt(cost)}）` };
  if ((S.expeditionsDone || 0) < p.flights) return { ok: false, reason: `累计远征不足（需 ${p.flights} 次，当前 ${S.expeditionsDone || 0} 次）` };
  S.starCps -= cost;
  S.starchart.papers[p.id] = 1;
  save(S);
  dirty.expedition = true;
  dirty.rp = true; // 掌握跃迁后研究点「跃迁理论」当帧显现
  log(`相对论研究完成：《${p.title}》（${p.year}，-${fmt(cost)} CPS）`, 'good');
  if (relWarpMastered(S)) toast('⚡ 已掌握跃迁：跃迁加速已开放');
  else toast(`📄 相对论研究 ${relativityLearnedCount(S)}/${RELATIVITY_PAPERS.length}`);
  return { ok: true };
}
export function buyFuelMode() {
  const gate = accessCheck('expedition.launch', S);
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const st = starState();
  if (st.fuelUnlocked) return { ok: false, reason: '燃料模式已解锁' };
  if ((S.starCps || 0) < FUEL_UNLOCK_COST) return { ok: false, reason: `星际燃料 CPS 不足（需 ${fmt(FUEL_UNLOCK_COST)}）` };
  S.starCps -= FUEL_UNLOCK_COST;
  st.fuelUnlocked = true;
  save(S);
  dirty.expedition = true;
  log(`燃料调制器安装完成：燃料模式已解锁（-${fmt(FUEL_UNLOCK_COST)} CPS）`, 'good');
  toast('🔥 燃料模式已解锁');
  return { ok: true };
}

// 远征记录以「游戏天」为准：startDay = 出发时的在线游戏天，durDays = 航行游戏天。
// 旧档的 startsAt/duration（真实毫秒）在首次 tick 时按剩余毫秒折算成剩余游戏天。
function normalizeExpedition(ex, day) {
  if (!ex || typeof ex !== 'object') return;
  if (Number.isFinite(ex.startDay) && Number.isFinite(ex.durDays)) return;
  const now = Date.now();
  const leftMs = Math.max(0, (Number(ex.duration) || 0) - (now - (Number(ex.startsAt) || now)));
  ex.durDays = leftMs / MS_PER_DAY;
  ex.startDay = day;
  delete ex.startsAt;
  delete ex.duration;
}
function remainingDays(ex, day) { return Math.max(0, (ex.durDays || 0) - (day - (ex.startDay || 0))); }
function expeditionPct(ex, day) {
  const dur = ex.durDays || 0;
  if (dur <= 0) return 100;
  return Math.min(100, Math.max(0, ((day - (ex.startDay || 0)) / dur) * 100));
}
function leftLabel(days) {
  return days <= 0 ? '即将返回' : `${Math.max(1, Math.ceil(days))} 天后返回`;
}
export function durDaysLabel(days) {
  return `${Math.max(1, Math.ceil(days || 0))} 天`;
}

// v3.6.0 方向⑤⑧：跃迁效率——研究点「跃迁理论」(+6%/级) × 相对论论文链(加法)
// v4.8.14：论文只算真正学过的；旧档的「已掌握继承」不额外白送论文加成。
export function jumpMult() {
  // v5.0：科技线追加跃迁效率（只作用于星际航行）
  return researchMult('jump') * (1 + relativityJumpBonus(S)) * (1 + (starLineBonusOf('tech').jump || 0));
}
// v3.6.0 方向⑧：星际专属资源产出倍率——researchMult('starres') 由研究点「星蕴提纯」提供（+6%/级）
export function starResMult() { return researchMult('starres'); }
export function isColonized(gid) { return !!(S.colonies && S.colonies[gid]); }

// v5.0：EP 消耗大幅提高（×5）——星际探索成为需要经营 EP 的长期投入。
export const EXPEDITION_EP_MULT = 5;
// 殖民后探索消耗 ×colonizeDiscount（降一数量级），未殖民则原价
export function galaxyCost(g) {
  const disc = isColonized(g.id) ? (BALANCE.jump.colonizeDiscount) : 1;
  return {
    ep: Math.round((g.cost.ep || 0) * disc * EXPEDITION_EP_MULT),
    rp: Math.round((g.cost.rp || 0) * disc),
    pt: Math.round((g.cost.pt || 0) * disc),
  };
}
// v5.0：探索线只影响星际内部（航行时间 / 产出），不碰大世界资源。
export function exploreLineBonus() {
  return starLineBonusOf('explore');
}
// v4.8.13：航行时间以「在线游戏天」为准（durDays ÷ 跃迁效率；殖民后 ÷colonizeTimeDiv）
export function galaxyDurDays(g) {
  const div = isColonized(g.id) ? (BALANCE.jump.colonizeTimeDiv) : 1;
  const time = Math.max(0.2, 1 - (exploreLineBonus().time || 0));
  return g.durDays / (jumpMult() * div * time);
}
// 旧导出保留「秒」口径（外部/历史测试仍在使用）；面板与内部计时一律用 galaxyDurDays。
export function galaxyDur(g) { return galaxyDurDays(g) * SEC_PER_DAY; }

// v4.4.0 反馈（ch4 星图分章开放）：星图玩法跨 ch4~ch7 四章渐次展开。
// v4.8.12 反馈（星图渐进 review）：改为「章节 ∧ 上一站已完成远征」的逐站链条——
//   刚接入星图的 ch4 只有月球；完成月球后 ch5 才露出火星，火星完成后才露出木星，
//   以此类推（半人马座 → 银河边缘 → 仙女座）。不再用「当前 CPS 余额」做解锁门槛：
//   CPS 是会被殖民/宇宙工程/燃料模式花掉的消耗货币，用余额当门槛会出现「花完就消失」，
//   且旧数值 1e5/1e6/1e8 与远征 CPS 收入（2~3000/趟）完全不在一个量级。
export function galaxyUnlocked(g) {
  const ch = parseInt(String(S.chapter || '1'), 10) || 1;
  if (ch < (g.minChapter || 1)) return false;
  const idx = GALAXIES.indexOf(g);
  if (idx <= 0) return true;
  return galaxyDone(GALAXIES[idx - 1].id) > 0;
}

// 未解锁原因：先章节，再上一站——给 launchExpedition 与 UI 提示共用。
export function galaxyUnlockReason(g) {
  const ch = parseInt(String(S.chapter || '1'), 10) || 1;
  if (ch < (g.minChapter || 1)) return `需第 ${g.minChapter} 章解锁该星域`;
  const idx = GALAXIES.indexOf(g);
  const prev = idx > 0 ? GALAXIES[idx - 1] : null;
  return prev ? `需先完成「${prev.name}」远征` : '星图尚未开启';
}
// v3.10.2：fmtLongDuration 已下沉 core/format.js，本文件顶部 import 后 re-export。

export function petCpsBonus() {
  // 出战异兽随队加成：每只 +10%（出战位上限 3）
  const n = Math.min(3, (S.activePets || []).filter(id => S.pets && S.pets[id]).length);
  return 1 + 0.10 * n;
}
export function expeditionCpsReward(g) {
  const colonyBonus = 1 + (BALANCE.colonyExploreBonus || 0) * starColonyLevel();
  const line = 1 + (exploreLineBonus().cps || 0);
  return Math.round(g.cps * petCpsBonus() * colonyBonus * researchMult('expedition') * line); // v3.12.0 反馈⑩：远征后勤
}
// v3.6.0 方向⑧：专属星际资源奖励——每个星系按其群产出 2 种专属资源，受星蕴提纯加成与随队加成
export function expeditionResReward(g) {
  const m = starResMult() * petCpsBonus() * researchMult('expedition') * (1 + (exploreLineBonus().res || 0)); // v3.12.0 反馈⑩：远征后勤
  return g.res.map(key => ({ key, n: Math.round(g.resBase * m) }));
}
// v5.0：星核奖励（抽卡货币），受探索线加成。
export function expeditionStarCoreReward(g) {
  const base = g.starCore || 0;
  return Math.round(base * (1 + (exploreLineBonus().core || 0)));
}
export function starResLabel(key) { return (BALANCE.starRes && BALANCE.starRes.labels && BALANCE.starRes.labels[key]) || key; }
export function starResAmount(key) { return (S.starRes && S.starRes[key]) || 0; }
export function addStarRes(key, n) { S.starRes = S.starRes || {}; S.starRes[key] = (S.starRes[key] || 0) + n; }

// ===== v3.6.0 方向⑧：跃迁引擎（狭义相对论） =====
// β = v/c：基础 0.6c，研究「跃迁理论」每级 +5%c，硬顶 0.99c（光速不可超越）。
// γ = 1/√(1-β²) 洛伦兹因子：高速飞船自身固有时变慢，玩家等待的剩余航行时间按 1/γ 压缩。
// 跃迁以该星系所属星系群的专属资源为燃料——专属资源至此形成「探索产出 → 跃迁加速」闭环。
export function jumpBeta() {
  const J = BALANCE.jump;
  const lv = (S.rpTheories && S.rpTheories.rp_jump) || 0;
  return Math.min(0.99, (J.baseSpeed || 0.6) + (J.speedPerLevel || 0.05) * lv);
}
export function jumpGamma() { const b = jumpBeta(); return 1 / Math.sqrt(1 - b * b); }
export function jumpSpeedKmS() { return Math.round(jumpBeta() * (BALANCE.jump.c || 299792.458)); }
export function warpCost(g) {
  const uses = S.jumpUses || 0;
  const tech = Math.max(0.2, 1 - (starLineBonusOf('tech').warpCost || 0));
  return Math.ceil((g.resBase || 20) * 0.5 * Math.pow(1.35, uses) * relativityWarpCostMult(S) * tech);
}
export function warpExpedition(idx) {
  // v4.8.14：未掌握相对论 → 不放行跃迁（UI 不显示按钮，此处兜底防绕过）
  if (!relWarpMastered(S)) return { ok: false, reason: '尚未掌握跃迁：完成相对论论文链后开放' };
  const ex = S.expeditions[idx];
  if (!ex) return { ok: false, reason: '该探索任务已不存在' };
  const g = GALAXIES.find(x => x.id === ex.galaxyId);
  if (!g) return { ok: false, reason: '未知星系' };
  const st = starState();
  normalizeExpedition(ex, st.day);
  const key = g.res[0];
  const cost = warpCost(g);
  if (starResAmount(key) < cost) return { ok: false, reason: `${starResLabel(key)}不足（需 ${fmt(cost)}）` };
  const gamma = jumpGamma();
  const left = remainingDays(ex, st.day);
  if (left <= 1e-3) return { ok: false, reason: '即将返航，无需跃迁' };
  const newLeft = Math.max(1e-3, left / gamma);
  S.starRes[key] -= cost;
  S.jumpUses = (S.jumpUses || 0) + 1;
  ex.startDay = st.day - ((ex.durDays || 0) - newLeft); // 等效提前出发 → 剩余游戏天缩短
  save(S);
  dirty.expedition = true;
  log(`⚡ 跃迁引擎启动：${g.name} β=${jumpBeta().toFixed(2)}c / γ=${gamma.toFixed(2)}，剩余航程 ${durDaysLabel(left)} → ${durDaysLabel(newLeft)}（-${fmt(cost)} ${starResLabel(key)}）`, 'good');
  toast(`⚡ 跃迁完成：${g.name} 剩余时间压缩至 ${Math.round(100 / gamma)}%`);
  return { ok: true };
}

export function maxExpeditions() { return hasTech('deep_space') ? 2 : 1; }

/**
 * v2.3.0：远征「出发」从 renderExpeditions 的 DOM 监听器里抽成真实入口。
 * 此前这段逻辑只存在于闭包里——30 天推演/AI/QA 无法复用，只能伪造 S 绕过（v4.2.X 已因此删掉
 * aiBuyCheapestColony 那段死代码）。现在 UI 点击与自动化共用同一函数。
 */
export function launchExpedition(galaxyId) {
  const gate = accessCheck('expedition.launch', S);
  if (!gate.ok) return { ok: false, reason: gate.reason };
  const g = GALAXIES.find(x => x.id === galaxyId);
  if (!g) return { ok: false, reason: '未知星系' };
  if (!galaxyUnlocked(g)) return { ok: false, reason: galaxyUnlockReason(g) }; // v4.8.12：章节 + 上一站链条
  if (S.expeditions.length >= maxExpeditions()) return { ok: false, reason: '探索队列已满' };
  const c = galaxyCost(g);
  if ((S.ep || 0) < c.ep) return { ok: false, reason: `EP 不足（需 ${fmt(c.ep)}）` };
  if ((S.rp || 0) < c.rp) return { ok: false, reason: `RP 不足（需 ${fmt(c.rp)}）` };
  if ((S.pt || 0) < c.pt) return { ok: false, reason: `PT 不足（需 ${fmt(c.pt)}）` };
  S.ep -= c.ep; spendRes('ep', c.ep); S.rp -= c.rp; spendRes('rp', c.rp); S.pt -= c.pt; spendRes('pt', c.pt);
  const pets = Math.min(3, (S.activePets || []).filter(id => S.pets && S.pets[id]).length);
  S.expeditions.push({ galaxyId: g.id, startDay: starState().day, durDays: galaxyDurDays(g), pets });
  log(`探索出发：${g.name}${pets > 0 ? `（携带 ${pets} 只出战异兽）` : ''}（-${fmt(c.ep)} EP${c.rp ? ` / -${fmt(c.rp)} RP` : ''}${c.pt ? ` / -${fmt(c.pt)} PT` : ''}）`, 'good');
  save(S);
  return { ok: true };
}

// v3.12.7 ⑦：深空殖民按星系逐级开放——必须「该星系探索回来过」才出现殖民项。
//   计数落 S.galaxyDone（跨本局保留，与 S.colonies 同寿命），旧档缺失按 0 处理。
export function galaxyDone(id) { return (S.galaxyDone && S.galaxyDone[id]) || 0; }
function markGalaxyDone(id) {
  S.galaxyDone = S.galaxyDone || {};
  S.galaxyDone[id] = (S.galaxyDone[id] || 0) + 1;
}

// ===== v3.6.0 方向⑤⑧：深空殖民改为「按星系建立殖民地」 =====
export function starColonyLevel() {
  // 殖民总级数 = 已建立殖民地数量（驱动探索收益加成与星际里程碑）
  return Object.values(S.colonies || {}).filter(Boolean).length;
}
// v4.2.0：深空殖民绑第 12 章「造物」（写自己的服务器=建殖民地）——原门控保留，AND 章节门禁。
// v2.3.0：四条件收敛到 access 的 'colony.claim'（章节 / 星图 / 深空探测），与 colonize 同一出口。
export function starColoniesUnlocked() { return accessCheck('colony.claim', S).ok; }
export function colonyRpPerSec() {
  let rp = 0;
  for (const g of GALAXIES) if (isColonized(g.id)) rp += g.colonyRp * researchMult('colony'); // v3.6.0 方向⑤：rp_colony2（星殖民拓）提升殖民 RP 产出 +8%/级
  // v4.3.25 反馈④：领导全局加成作用于殖民 RP 持续产出（与手动蒸馏/任务奖励区分开）
  return rp * leaderGlobalMult();
}
export function tickColonies(dt) {
  const rp = colonyRpPerSec();
  if (rp > 0) addRp(rp * dt); // v2.8.27 ②：RP 上限
}
function colonize(g) {
  const gate = accessCheck('colony.claim', S);
  if (!gate.ok) { toast(gate.reason); return; }
  if (isColonized(g.id)) return;
  const cost = g.colonyCps;
  if ((S.starCps || 0) < cost) { toast(`星际燃料 CPS 不足（需 ${fmt(cost)}）`); return; }
  S.starCps -= cost;
  S.colonies = S.colonies || {};
  S.colonies[g.id] = true;
  save(S);
  dirty.expedition = true;
  log(`建立殖民地：${g.name}（-${fmt(cost)} CPS → 探索消耗 ×${BALANCE.jump.colonizeDiscount}、时间 ÷${BALANCE.jump.colonizeTimeDiv}、+${g.colonyRp} RP/s）`, 'good');
  toast(`🛸 ${g.name} 殖民地已建立`);
}

// v4.2.X：删除 aiBuyCheapestColony——v3.6.0 标注「供 AI 助手自动殖民调用」但 AI 动作注册表
//   （core/aiActionRegistry.js 仅 upgrade/hire/claim/build）从未接线，全仓零调用 = 死代码。
//   玩家殖民仍走 expedition 面板的真实点击路径（见下方 [data-colonize] 绑定）。

// v3.0.5 反馈②：星图面板（深空殖民 / 宇宙探索）可购态快刷——只切 cant，不重建 DOM
export function refreshExpeditionAffordability() {
  const panel = document.getElementById('expedition-panel');
  if (!panel) return;
  // v3.12.7 ⑥：目的地行同样只切 cant（已解锁但 EP/RP/PT 不够 → 灰显）
  for (const el of panel.querySelectorAll('[data-galaxy]')) {
    const g = GALAXIES.find(x => x.id === el.dataset.galaxy);
    if (!g) continue;
    const c = galaxyCost(g);
    const ok = (S.ep || 0) >= c.ep && (S.rp || 0) >= c.rp && (S.pt || 0) >= c.pt;
    el.classList.toggle('cant', !ok);
    el.style.cursor = ok ? 'pointer' : 'not-allowed';
  }
  for (const el of panel.querySelectorAll('[data-colonize]')) {
    const g = GALAXIES.find(x => x.id === el.dataset.colonize);
    if (!g || isColonized(g.id)) continue;
    el.classList.toggle('cant', (S.starCps || 0) < g.colonyCps);
  }
  // v4.8.13：燃料模式买断按钮同样的可购态快刷
  for (const el of panel.querySelectorAll('[data-fuel-unlock]')) {
    el.classList.toggle('cant', (S.starCps || 0) < FUEL_UNLOCK_COST);
  }
  // v4.8.15：相对论论文卡的可购态快刷（CPS + 累计远征次数双门槛）
  for (const el of panel.querySelectorAll('[data-rel-paper]')) {
    const p = RELATIVITY_PAPERS.find(x => x.id === el.dataset.relPaper);
    if (p) el.classList.toggle('cant', (S.starCps || 0) < relativityPaperCost(p) || (S.expeditionsDone || 0) < p.flights);
  }
}
function renderColoniesHtml() {
  // v3.12.7 ⑦：未购「深空探测」时整块不渲染（不再输出锁定说明）；解锁后也只列
  //   「已经探索回来过」的星系——没探索过的星系连殖民入口都不出现。
  if (!starColoniesUnlocked()) return '';
  const rows = GALAXIES.filter(g => isColonized(g.id) || galaxyDone(g.id) > 0);
  if (!rows.length) return '';
  const bonus = (BALANCE.colonyExploreBonus || 0) * starColonyLevel();
  let html = `<div style="margin-top:14px;border-top:1px solid var(--line, rgba(255,255,255,.08));padding-top:10px">
    <div style="color:var(--purple);font-size:12px;font-weight:600;margin-bottom:4px">🛸 深空殖民 <span style="color:var(--text-2);font-weight:400;font-size:11px">（已殖民 ${starColonyLevel()} 个星系 · 探索收益 +${Math.round(bonus * 100)}% · 消耗星际燃料 CPS）</span></div>`;
  for (const g of rows) {
    const colonized = isColonized(g.id);
    const cost = g.colonyCps;
    html += `<div class="off-upg${!colonized && (S.starCps || 0) < cost ? ' cant' : ''}" data-colonize="${g.id}" style="${colonized ? 'opacity:.55' : ''}">
      <span>${g.icon} ${g.name} 殖民地<br><span style="color:var(--text-3);font-size:10.5px">${
        colonized
          ? `已殖民 · +${g.colonyRp} RP/s · 探索消耗 ×${BALANCE.jump.colonizeDiscount} / 时间 ÷${BALANCE.jump.colonizeTimeDiv}`
          : `建立消耗 ${fmt(cost)} CPS · 解锁后探索消耗 ×${BALANCE.jump.colonizeDiscount}、时间 ÷${BALANCE.jump.colonizeTimeDiv}`
      }</span></span>
      <span style="color:var(--cyan)">${colonized ? '✓' : '建立'}</span></div>`;
  }
  return html + `</div>`;
}

// v4.8.14：星图内「相对论研究」区块——6 篇论文顺序学习，全部完成才掌握跃迁。
// 渐进露出：只展示已完成论文与当前下一篇，后续论文不提前剧透。
function relativityBlockHtml() {
  ensureRelPapers();
  const total = RELATIVITY_PAPERS.length;
  const learned = relativityLearnedCount(S);
  const mastered = relWarpMastered(S);
  const legacy = relativityLegacy(S);
  const next = nextRelativityPaper(S);
  let rows = '';
  for (const p of RELATIVITY_PAPERS) {
    if (relPaperLearned(S, p.id)) {
      rows += `<div style="font-size:10.5px;color:var(--text-3);line-height:1.7">✓ 《${p.title}》（${p.year}） · ${p.desc}</div>`;
      continue;
    }
    if (next && p.id === next.id) {
      const cost = relativityPaperCost(p);
      const enoughCps = (S.starCps || 0) >= cost;
      const enoughFlights = (S.expeditionsDone || 0) >= p.flights;
      const afford = enoughCps && enoughFlights;
      const tip = !enoughFlights
        ? `需累计远征 ${p.flights} 次（当前 ${S.expeditionsDone || 0} 次）`
        : (!enoughCps ? `星际燃料 CPS 不足（需 ${fmt(cost)}）` : `消耗 ${fmt(cost)} CPS 研读本篇论文`);
      rows += `<div class="rel-paper${afford ? '' : ' cant'}" data-rel-paper="${p.id}" title="${tip}" style="border:1px solid var(--border);border-radius:5px;padding:6px 8px;margin-top:6px;cursor:pointer">
        <div style="display:flex;justify-content:space-between;gap:8px;font-size:11.5px;color:var(--cyan)"><b>《${p.title}》</b><span class="mono">${p.year}</span></div>
        <div style="font-size:10.5px;color:var(--text-3);margin-top:2px;line-height:1.6">${p.desc}</div>
        <div class="mono" style="font-size:10.5px;color:var(--text-2);margin-top:3px">${fmt(cost)} CPS · 累计远征 ${S.expeditionsDone || 0}/${p.flights}</div>
      </div>`;
      break;
    }
    break; // 后续论文不提前露出
  }
  if (mastered) {
    rows += `<div style="font-size:10.5px;color:var(--good,#3fb950);margin-top:6px">⚡ 跃迁加速已开放${legacy && learned < total ? '（旧档继承；仍可继续研读论文获得加成）' : ''}</div>`;
  }
  return panelShell({
    title: `🧠 相对论研究（${learned}/${total}）${mastered ? ' · 已掌握跃迁' : ''}`,
    cls: 'relativity',
    body: rows,
  });
}

function renderExpeditionContent(container, extraHtml = '') {
  if (!container) return;
  const st = starState();
  const day = st.day;
  const fuelOn = !!S.fuelMode;
  const unlockedFuel = !!st.fuelUnlocked;
  // v4.8.13：头部只保留 CPS 余额与燃料控制；说明性散文全部移除。
  //   燃料模式需先用 CPS 买断，买断前只显示解锁按钮。
  let html = `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      <span style="font-size:12.5px;color:var(--cyan)">🛰 星际燃料（CPS）：<b class="mono">${fmt(S.starCps || 0)}</b></span>
      <span style="font-size:12.5px;color:var(--purple)">🧩 星核：<b class="mono">${fmt(starCoreCount())}</b></span>
      ${unlockedFuel
        ? `<button class="btn-mini" data-fuel-toggle title="每秒消耗 ${FUEL_BURN_PER_SEC} CPS，全局产出 ${fmtMultDelta(FUEL_GLOBAL_MULT)}" style="margin-left:auto;cursor:pointer;border:1px solid var(--border);border-radius:4px;padding:4px 14px;font-size:12px;${fuelOn ? 'color:var(--good,#3fb950);border-color:var(--good,#3fb950)' : 'color:var(--text-3)'}">${fuelOn ? '🔥 燃料模式 开' : '燃料模式 关'}</button>`
        : `<button class="btn-mini${(S.starCps || 0) < FUEL_UNLOCK_COST ? ' cant' : ''}" data-fuel-unlock style="margin-left:auto;cursor:pointer;border:1px solid var(--border);border-radius:4px;padding:4px 14px;font-size:12px;color:var(--text-3)">解锁燃料模式（${fmt(FUEL_UNLOCK_COST)} CPS）</button>`}
    </div>
  </div>`;
  // v5.0 反馈：总揽内按条件渐次插入征召 / 线路 / 相对论等核心玩法。
  html += extraHtml;
  // v4.8.13：星系分组在首次获得专属资源前没有阅读价值——延迟到有资源后再露出。
  if (starResSeen()) {
    html += panelShell({
      title: '🌌 星系分组', cls: 'star-res',
      body: (() => {
        let rows = '';
        for (const grp of (BALANCE.starRes.groups || [])) {
          // v4.8.12：未解锁的星系群不提前露出（含其专属资源）——随逐站解锁渐次出现。
          const worlds = GALAXIES.filter(x => x.group === grp.id && galaxyUnlocked(x));
          if (!worlds.length) continue;
          const inv = grp.res.map(k => `${starResLabel(k)} ${fmt(starResAmount(k))}`).join(' / ');
          rows += `<div style="border:1px solid var(--border);border-radius:5px;padding:5px 8px;font-size:10.5px;min-width:150px">
        <b style="color:var(--purple)">${grp.name}</b><br><span style="color:var(--text-3)">${worlds.map(x => x.icon + x.name).join('、')}</span><br><span style="color:var(--cyan)">${inv}</span></div>`;
        }
        return `<div style="display:flex;flex-wrap:wrap;gap:6px">${rows}</div>`;
      })(),
    });
  }
  // 当前进行中
  const masteredWarp = relWarpMastered(S);
  const relStatus = starResSeen() && !masteredWarp
    ? ` · 跃迁未掌握（相对论 ${relativityLearnedCount(S)}/${RELATIVITY_PAPERS.length}）` : '';
  html += `<div style="font-size:11px;color:var(--text-2);margin:8px 0 4px">进行中（${S.expeditions.length}/${maxExpeditions()}）${relStatus}</div>`;
  if (S.expeditions.length === 0) {
    html += `<div style="color:var(--text-3);font-size:11.5px;padding:4px 0">暂无探索任务</div>`;
  } else {
    const gamma = jumpGamma();
    const showWarp = starResSeen() && masteredWarp;
    for (let idx = 0; idx < S.expeditions.length; idx++) {
      const ex = S.expeditions[idx];
      normalizeExpedition(ex, day);
      const g = GALAXIES.find(x => x.id === ex.galaxyId) || GALAXIES[0];
      const pct = expeditionPct(ex, day);
      const left = remainingDays(ex, day);
      const wc = warpCost(g), wkey = g.res[0];
      const canWarp = starResAmount(wkey) >= wc && left > 1e-3;
      html += `<div class="proj">
        <div class="pn"><span>${g.icon || '🛰'} ${g.name}</span><span class="mono" style="color:var(--cyan)" data-exp-left="${idx}">${leftLabel(left)}</span></div>
        <div style="height:10px;background:rgba(255,255,255,.08);border-radius:5px;overflow:hidden"><div data-exp-fill="${idx}" style="height:100%;width:${pct.toFixed(1)}%;background:var(--cyan)"></div></div>
        ${showWarp ? `<div style="margin-top:5px"><button class="btn-mini" data-warp="${idx}" style="cursor:pointer;border:1px solid var(--border);border-radius:4px;padding:3px 10px;font-size:10.5px;${canWarp ? 'color:var(--cyan)' : 'opacity:.45;color:var(--text-3)'}">⚡ 跃迁加速（${fmt(wc)} ${starResLabel(wkey)} · 剩余 ×${Math.round(100 / gamma)}%）</button></div>` : ''}
      </div>`;
    }
  }
  // 可选星系列表（按星球区分；殖民后消耗/时间优化）
  // v4.8.12：只列「章节已达 ∧ 上一站已完成」的星系——刚开星图只有月球，逐站推进；
  //   已解锁但 EP/RP/PT 不够的保留行 + cant 灰显，让玩家知道「差在哪」而不是「看不见」。
  html += `<div style="font-size:11px;color:var(--text-2);margin:12px 0 4px">选择目的地</div>`;
  for (const g of GALAXIES) {
    if (!galaxyUnlocked(g)) continue;
    const busy = S.expeditions.length >= maxExpeditions();
    const c = galaxyCost(g);
    const dur = galaxyDurDays(g);
    const costParts = [];
    if (c.ep) costParts.push(`${fmt(c.ep)} EP`);
    if (c.rp) costParts.push(`${fmt(c.rp)} RP`);
    if (c.pt) costParts.push(`${fmt(c.pt)} PT`);
    const colonized = isColonized(g.id);
    const resStr = g.res.map(k => `${starResLabel(k)}×${fmt(Math.round(g.resBase * starResMult() * petCpsBonus()))}`).join(' / ');
    const rewardStr = `+${fmt(expeditionCpsReward(g))} CPS${g.es ? ` + ${g.es} ES` : ''}<br><span style="font-size:10.5px;color:var(--purple)">专属：${resStr}</span>`;
    const canAfford = (S.ep || 0) >= c.ep && (S.rp || 0) >= c.rp && (S.pt || 0) >= c.pt;
    html += `<div class="off-upg${!canAfford ? ' cant' : ''}" data-galaxy="${g.id}" style="cursor:${busy || !canAfford ? 'not-allowed' : 'pointer'}">
      <span>${g.icon} ${g.name}${colonized ? ' · 🏴 已殖民' : ''}${galaxyDone(g.id) > 0 ? ` · 已探索 ${galaxyDone(g.id)} 次` : ''}<br><span style="color:var(--text-3)">${g.desc} · ${durDaysLabel(dur)} · 出发消耗 ${costParts.join(' + ')}</span></span>
      <span style="color:var(--cyan);text-align:right">${rewardStr}</span></div>`;
  }
  html += renderColoniesHtml();
  container.innerHTML = html;
  container.querySelectorAll('[data-warp]').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = warpExpedition(parseInt(btn.dataset.warp, 10));
      if (!r.ok) toast(r.reason);
      renderExpeditions(container);
    });
  });
  container.querySelectorAll('[data-colonize]').forEach(div => {
    div.addEventListener('click', () => { colonize(GALAXIES.find(x => x.id === div.dataset.colonize)); renderExpeditions(container); });
  });
  container.querySelectorAll('[data-galaxy]').forEach(div => {
    div.addEventListener('click', () => {
      const r = launchExpedition(div.dataset.galaxy);
      if (!r.ok) { toast(r.reason); return; }
      renderExpeditions(container);
    });
  });
  container.querySelectorAll('[data-rel-paper]').forEach(div => {
    div.addEventListener('click', () => {
      const r = buyRelativityPaper(div.dataset.relPaper);
      if (!r.ok) toast(r.reason);
      renderExpeditions(container);
    });
  });
  if (!container._fuelDelegated) {
    container._fuelDelegated = true;
    container.addEventListener('click', (ev) => {
      const target = ev.target.closest ? ev.target.closest('[data-fuel-unlock],[data-fuel-toggle]') : null;
      if (!target) return;
      // v4.8.13：未解锁时先买断；已解锁才走开关。
      if (target.hasAttribute('data-fuel-unlock')) {
        const r = buyFuelMode();
        if (!r.ok) toast(r.reason);
        renderExpeditions(container);
        return;
      }
      if (!S.fuelMode && (S.starCps || 0) < FUEL_BURN_PER_SEC) { toast(`星际燃料不足（需 ≥ ${FUEL_BURN_PER_SEC} CPS）`); return; }
      S.fuelMode = !S.fuelMode;
      save(S);
      log(S.fuelMode ? `燃料模式开启：每秒 -${FUEL_BURN_PER_SEC} CPS，全局产出 ${fmtMultDelta(FUEL_GLOBAL_MULT)}` : '燃料模式关闭：CPS 停止燃烧，全局加成失效', S.fuelMode ? 'good' : '');
      renderExpeditions(container);
    });
  }
}

// v4.8.13：在线游戏天累计 + 返航结算。
//   day 只在主循环运行时按 dt 推进（暂停/离线不调用本函数 → 自动冻结），
//   远征到期判定改为「在线游戏天」而不是 Date.now() 真实毫秒。
export function tickExpeditions(dt = 0) {
  const st = starState();
  st.day += Math.max(0, Number(dt) || 0) / SEC_PER_DAY;
  // 旧档若残留 fuelMode 但未标记解锁，按「已在用」视为已解锁（避免老玩家加成被吞）
  if (!st.fuelUnlocked && S.fuelMode) st.fuelUnlocked = true;
  if (S.expeditions.length === 0) return;
  const day = st.day;
  const done = [];
  S.expeditions = S.expeditions.filter(ex => {
    normalizeExpedition(ex, day);
    if (remainingDays(ex, day) <= 0) { done.push(ex); return false; }
    return true;
  });
  // v2.8.3 深空殖民：每殖民等级 探索收益 +10%
  const colonyLv = starColonyLevel();
  const expBonus = 1 + (BALANCE.colonyExploreBonus || 0) * colonyLv;
  for (const ex of done) {
    const g = GALAXIES.find(x => x.id === ex.galaxyId);
    if (!g) continue;
    // v3.4.6 反馈③：奖励改星际燃料 CPS（出战异兽随队 +10%/只，出发时快照在 ex.pets；
    // 旧档在途任务无 pets 字段按当前出战数计）；银河边缘/仙女座额外保留 ES 奖励
    const petN = Number.isFinite(ex.pets) ? ex.pets : Math.min(3, (S.activePets || []).filter(id => S.pets && S.pets[id]).length);
    const gain = Math.round(g.cps * (1 + 0.10 * Math.min(3, petN)) * expBonus);
    S.starCps = (S.starCps || 0) + gain;
    const core = expeditionStarCoreReward(g);
    if (core > 0) addStarCore(core);
    let msg = `探索返回：${g.name}，+${fmt(gain)} 星际燃料 CPS${core > 0 ? `、+${fmt(core)} 星核` : ''}`;
    if (g.es) {
      S.es += g.es;
      gainRes('es', g.es);
      msg += `、+${g.es} ES`;
    }
    // v3.6.0 方向⑧：按星系群返回专属星际资源
    const res = expeditionResReward(g);
    for (const r of res) {
      addStarRes(r.key, r.n);
      msg += `、+${fmt(r.n)} ${starResLabel(r.key)}`;
    }
    log(msg, 'good');
    S.expeditionsDone++;
    markGalaxyDone(g.id); // v3.12.7 ⑦：该星系探索过 → 深空殖民入口解锁
    // 深空探索有概率获得信仰
    if ((ex.galaxyId === 'edge' || ex.galaxyId === 'andromeda') && Math.random() < 0.15) {
      S.faith = (S.faith || 0) + 1;
      gainRes('fp', 1);
      log('探索中感受到神意：+1 FP', 'good');
    }
    toast(`探索完成：${g.name}（+${fmt(gain)} CPS）`);
  }
}

// 面板倒计时/进度条原地刷新（不重建 DOM，避免吞点击）：由帧系统每秒调用一次。
export function updateExpeditionProgress() {
  if (typeof document === 'undefined' || !document) return;
  const panel = document.getElementById('expedition-panel');
  if (!panel || !S.expeditions || !S.expeditions.length) return;
  const day = starDay();
  for (let idx = 0; idx < S.expeditions.length; idx++) {
    const ex = S.expeditions[idx];
    normalizeExpedition(ex, day);
    const leftEl = panel.querySelector(`[data-exp-left="${idx}"]`);
    if (leftEl) leftEl.textContent = leftLabel(remainingDays(ex, day));
    const fillEl = panel.querySelector(`[data-exp-fill="${idx}"]`);
    if (fillEl) fillEl.style.width = `${expeditionPct(ex, day).toFixed(1)}%`;
  }
}

// =====================================================================
// v5.0 星际子页：总揽（核心/基础玩法）+ 按星际线解锁的独立页（目前只有星球大战）
// =====================================================================
let starSubTab = 'overview';

function starSubTabs() {
  const tabs = [{ id: 'overview', name: '总揽' }];
  // 参考宗室：不同星际线单独成页；目前只有星球大战线有完整玩法。
  if (warUnlocked()) tabs.push({ id: 'war', name: '星球大战' });
  return tabs;
}

// 总揽内的核心/基础玩法按条件渐次出现，不一次性铺开。
function overviewExtrasHtml() {
  let html = '';
  if (gachaUnlocked()) html += gachaSectionHtml();           // 先有星核，才有征召与基础任务
  if (ownedStarThreads().length > 0) html += linesSectionHtml(); // 先有线程，才显示线路进度
  if ((S.expeditionsDone || 0) >= 1) html += techSectionHtml();  // 首次远征返回后开放相对论
  return html;
}

function starTabBarHtml(active) {
  const sel = 'background:var(--accent,#4a9eff);color:#0b0e14;font-weight:600;border-color:var(--accent,#4a9eff)';
  return `<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
    ${starSubTabs().map(t => `<button class="btn" data-star-subtab="${t.id}" style="padding:2px 12px${active === t.id ? ';' + sel : ''}">${t.name}</button>`).join('')}
    <span style="margin-left:auto;font-size:11px;color:var(--text-3)">已探索 ${S.expeditionsDone || 0} 次</span>
  </div>`;
}

function rarityColor(r) {
  return r === 5 ? 'var(--gold,#e3b341)' : r === 4 ? 'var(--purple,#bc8cff)' : 'var(--text-3)';
}

function gachaSectionHtml() {
  const pity = gachaPityInfo();
  const core = starCoreCount();
  const results = getLastGachaResults();
  let html = `<div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-size:12px">
      <span style="color:var(--purple)">🧩 星核：<b class="mono">${fmt(core)}</b></span>
      <span style="color:var(--text-3)">5★ 保底 ${pity.pity5}/70 · 4★ 保底 ${pity.pity4}/10 · 累计 ${pity.total} 抽</span>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button class="btn${core < pity.costSingle ? ' cant' : ''}" data-gacha-pull="1">单抽 · ${pity.costSingle} 星核</button>
      <button class="btn${core < pity.costTen ? ' cant' : ''}" data-gacha-pull="10">十连 · ${pity.costTen} 星核（至少 1 个 4★）</button>
    </div>
    <div style="font-size:10.5px;color:var(--text-3);margin-top:6px">3★ 只出资源卡，不新增线程；4★/5★ 线程在「班组 → 星际」页上阵。</div>
  </div>`;
  if (results.length) {
    html += `<div style="font-size:11px;color:var(--text-2);margin:8px 0 4px">上次征召结果</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">`;
    for (const r of results) {
      html += `<div style="border:1px solid ${rarityColor(r.rarity)};border-radius:5px;padding:4px 8px;font-size:10.5px;min-width:110px">
        <div style="color:${rarityColor(r.rarity)}"><b>${'★'.repeat(r.rarity)} ${r.icon || ''} ${r.name}</b>${r.isNew ? ' · 新' : (r.type === 'thread' ? ' · 共鸣' : '')}</div>
        <div style="color:var(--text-3)">${r.type === 'thread' ? (STAR_LINE_BY_ID[r.line] ? STAR_LINE_BY_ID[r.line].name + '线' : '') : (r.desc || '资源')}</div>
      </div>`;
    }
    html += `</div>`;
  }
  // 基础星际任务（3 常驻槽）
  html += `<div style="font-size:11px;color:var(--text-2);margin:12px 0 4px">星际任务</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const id of STAR_TASK_IDS) {
    const def = STAR_TASKS[id];
    const task = taskState(id);
    if (task) {
      const left = Math.max(0, def.durDays - (starDay() - task.startDay));
      html += `<div class="off-upg" style="opacity:.7"><span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">${left <= 0 ? '即将完成' : `${Math.ceil(left)} 天后完成`}</span></span><span style="color:var(--cyan)">进行中</span></div>`;
    } else {
      html += `<div class="off-upg" data-star-task="${id}" style="cursor:pointer"><span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">${def.durDays} 天 · 星核/资源</span></span><span style="color:var(--cyan)">派遣</span></div>`;
    }
  }
  html += `</div>`;
  return html;
}

function lineBonusText(lineId, lv) {
  const b = starLineBonusOf(lineId);
  const pct = (v) => `${Math.round((v || 0) * 100)}%`;
  if (lineId === 'explore') return `航行时间 -${pct(b.time)} · CPS +${pct(b.cps)} · 星核 +${pct(b.core)} · 星尘 +${pct(b.res)}`;
  if (lineId === 'fleet') return `舰队战力 +${pct(b.power)} · 造舰成本 -${pct(b.build)} · 容量 +${b.capacity || 0}`;
  if (lineId === 'war') return `星区收益 +${pct(b.income)} · 任务成功 +${pct(b.success)} · 反攻防御 +${pct(b.defense)}`;
  return `论文成本 -${pct(b.paperCost)} · 跃迁燃料 -${pct(b.warpCost)} · 跃迁效率 +${pct(b.jump)}`;
}

function linesSectionHtml() {
  let html = `<div style="font-size:10.5px;color:var(--text-3);margin-bottom:8px">上阵线程总消耗 ${starDrainPerSec().toFixed(1)} CPS/s · ${starState().supplyCut ? '<span style="color:var(--bad,#f85149)">断供停产</span>' : '供能正常'}</div>`;
  for (const def of STAR_LINES) {
    const unlocked = starLineUnlocked(def.id);
    const line = starLineState(def.id);
    const slots = starLineSlots(def.id);
    const active = activeStarThreadsInLine(def.id);
    const cost = lineUpgradeCost(line.lv);
    const canUp = unlocked && line.lv < MAX_LINE_LEVEL && line.points >= cost;
    html += `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:8px;${unlocked ? '' : 'opacity:.55'}">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <b style="color:var(--cyan)">${def.icon} ${def.name}线 · Lv.${line.lv}</b>
        <span class="mono" style="font-size:11px;color:var(--text-3)">${unlocked ? `${Math.floor(line.points)} 进度点` : `累计 ${def.unlock} 次探索解锁`}</span>
      </div>
      <div style="font-size:10.5px;color:var(--text-3);margin-top:2px">${def.desc}</div>
      <div style="font-size:10.5px;color:var(--purple);margin-top:2px">${lineBonusText(def.id, line.lv)}</div>
      <div style="font-size:10.5px;color:var(--text-3);margin-top:2px">上阵 ${active.length}/${slots} · ${active.length ? active.map(x => x.def.name).join('、') : '暂无线程'} · ${starLinePerSec(def.id).toFixed(1)} 进度/s</div>
      ${unlocked && line.lv < MAX_LINE_LEVEL
        ? `<button class="btn${canUp ? '' : ' cant'}" data-line-up="${def.id}" style="margin-top:6px;font-size:11px;padding:2px 10px">升级 · ${fmt(cost)} 进度点</button>`
        : ''}
    </div>`;
  }
  html += `<div style="font-size:10.5px;color:var(--text-3)">线路线程在「班组 → 星际」页上阵；每个线路槽位 = 1 + 线路等级。</div>`;
  return html;
}

function warSectionHtml() {
  const g = S.galactic || {};
  const credits = g.credits || 0;
  const kyber = g.kyber || 0;
  const cur = faction();
  let html = `<div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px">
      <span style="color:var(--warn,#c8a24a)">💳 信用点：<b class="mono">${fmt(credits)}</b></span>
      <span style="color:var(--purple)">💎 凯伯：<b class="mono">${fmt(kyber)}</b></span>
      <span style="color:var(--cyan)">🚀 舰队战力：<b class="mono">${fmt(fleetPower())}</b></span>
      <span style="color:var(--text-3)">星区 ${controlledSectors().length}/${SECTORS.length} · 收益 ${sectorIncomePerSec().toFixed(2)}/s</span>
    </div>
  </div>`;
  if (!cur) {
    html += `<div style="font-size:11px;color:var(--text-2);margin-bottom:6px">选择阵营（首次免费，之后换边需 ${fmt(FACTION_SWITCH_COST.ep)} EP + ${FACTION_SWITCH_COST.credits} 信用点 + ${FACTION_SWITCH_COST.cps} CPS）</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px">`;
    for (const f of Object.values(FACTIONS)) {
      html += `<div class="off-upg" data-faction-pick="${f.id}" style="cursor:pointer;min-width:150px"><span>${f.icon} ${f.name}<br><span style="color:var(--text-3)">${f.desc}</span></span><span style="color:var(--cyan)">加入</span></div>`;
    }
    html += `</div>`;
    return html;
  }
  // 星区
  html += `<div style="font-size:11px;color:var(--text-2);margin:10px 0 4px">星区</div><div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const s of SECTORS) {
    const sec = sectorState(s.id);
    html += `<div class="off-upg${sec.controlled ? '' : ''}" style="min-width:150px;${sec.controlled ? 'opacity:.7' : ''}">
      <span>${sec.controlled ? '🏴' : '🎯'} ${s.name}<br><span style="color:var(--text-3)">${sec.controlled ? `已控制 · +${s.income}/s` : `驻军 ${fmt(sec.garrison)} · +${s.income}/s`}</span></span>
      ${sec.controlled ? '<span style="color:var(--good,#3fb950)">✓</span>' : `<span data-sector-attack="${s.id}" style="color:var(--cyan);cursor:pointer">进攻</span>`}
    </div>`;
  }
  html += `</div>`;
  // 舰船
  html += `<div style="font-size:11px;color:var(--text-2);margin:12px 0 4px">船坞（${fleetUsed()}/${fleetCapacity()}）</div><div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const id of SHIP_IDS) {
    const def = SHIPS[id];
    const cost = shipCost(id);
    html += `<div class="off-upg" data-ship-build="${id}" style="cursor:pointer;min-width:140px">
      <span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">战力 ${def.power} · ${cost.durDays} 天</span></span>
      <span style="color:var(--cyan);text-align:right">${fmt(cost.credits)} 信用点<br><span style="font-size:10.5px">${fmt(cost.cps)} CPS</span></span>
    </div>`;
  }
  html += `</div>`;
  const builds = pendingBuilds();
  if (builds.length) {
    html += `<div style="font-size:10.5px;color:var(--text-3);margin-top:6px">建造中：${builds.map(b => `${SHIPS[b.id].name}（${Math.max(0, Math.ceil(b.doneDay - starDay()))} 天）`).join('、')}</div>`;
  }
  // 英雄
  html += `<div style="font-size:11px;color:var(--text-2);margin:12px 0 4px">英雄</div><div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const id of HERO_IDS) {
    const def = HEROES[id];
    const owned = !!(S.galactic && S.galactic.heroes[id]);
    html += `<div class="off-upg" data-hero-recruit="${id}" style="cursor:pointer;min-width:140px;${owned ? 'opacity:.65' : ''}">
      <span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">${def.desc}</span></span>
      <span style="color:var(--cyan)">${owned ? '✓' : `${def.kyber} 凯伯`}</span>
    </div>`;
  }
  html += `</div>`;
  // 死星
  const ds = deathStarStatus();
  if (ds.revealed) {
    html += `<div style="border-top:1px solid var(--border);margin-top:12px;padding-top:8px">
      <div style="font-size:11px;color:var(--bad,#f85149)">💀 死星工程 · 进度 ${Math.floor(ds.progress)}/${ds.goal}${ds.won ? ' · 已摧毁' : ds.penalized ? ' · 收益停摆' : ''}</div>
      <div style="font-size:10.5px;color:var(--text-3);margin-top:2px">${ds.phases.map(p => `${p.id}. ${p.name}（战力 ${p.power}）`).join(' → ')}</div>
      <button class="btn${ds.canAssault ? '' : ' cant'}" data-ds-assault="1" style="margin-top:6px;font-size:11px;padding:2px 10px">死星攻坚${ds.canAssault ? '' : '（需第 9 章 + 4 星区 + 1500 战力）'}</button>
    </div>`;
  } else if (deathStarRevealed()) {
    html += `<div style="font-size:10.5px;color:var(--text-3);margin-top:10px">死星工程已揭示：第 ${WAR.deathStarRevealChapter} 章后进度开始增长。</div>`;
  }
  return html;
}

function techSectionHtml() {
  const line = starLineState('tech');
  const head = techLineUnlocked()
    ? `<div style="font-size:11px;color:var(--text-2);margin-bottom:6px">${STAR_LINE_BY_ID.tech.icon} 科技线 · Lv.${line.lv} · ${lineBonusText('tech', line.lv)}</div>`
    : `<div style="font-size:10.5px;color:var(--text-3);margin-bottom:6px">累计 ${STAR_LINE_BY_ID.tech.unlock} 次探索后开放科技线与跃迁；相对论论文仍可提前研读。</div>`;
  return head + relativityBlockHtml();
}

export function renderExpeditions(container) {
  if (!container) return;
  const tabs = starSubTabs();
  if (!tabs.some(t => t.id === starSubTab)) starSubTab = 'overview';
  ensureStarDelegation(container);
  const bar = starTabBarHtml(starSubTab);
  if (starSubTab === 'overview') {
    renderExpeditionContent(container, overviewExtrasHtml());
    container.insertAdjacentHTML('afterbegin', bar);
    return;
  }
  container.innerHTML = bar + (starSubTab === 'war' ? warSectionHtml() : '');
}

function ensureStarDelegation(container) {
  if (container._starDelegated) return;
  container._starDelegated = true;
  container.addEventListener('click', (ev) => {
    const t = ev.target.closest
      ? ev.target.closest('[data-star-subtab],[data-gacha-pull],[data-line-up],[data-faction-pick],[data-sector-attack],[data-ship-build],[data-hero-recruit],[data-star-task],[data-ds-assault]')
      : null;
    if (!t) return;
    let r = { ok: true };
    if (t.dataset.starSubtab) {
      starSubTab = t.dataset.starSubtab;
      container._lastSig = '';
      renderExpeditions(container);
      return;
    }
    if (t.dataset.gachaPull) r = pullStarGacha(parseInt(t.dataset.gachaPull, 10));
    else if (t.dataset.lineUp) r = upgradeStarLine(t.dataset.lineUp);
    else if (t.dataset.factionPick) r = chooseFaction(t.dataset.factionPick);
    else if (t.dataset.sectorAttack) r = attackSector(t.dataset.sectorAttack);
    else if (t.dataset.shipBuild) r = buildShip(t.dataset.shipBuild);
    else if (t.dataset.heroRecruit) r = recruitHero(t.dataset.heroRecruit);
    else if (t.dataset.starTask) r = startStarTask(t.dataset.starTask);
    else if (t.dataset.dsAssault) r = assaultDeathStar();
    if (!r.ok) toast(r.reason);
    renderExpeditions(container);
  });
}
