import { S, save } from '../state.js';
import { switchHtml } from '../core/uiSwitch.js';
import { BALANCE } from '../data/balance.js';
import { fmt, hasTech, addEp, addRp, addDm, addPt, unitCost, researchMult, spendRes, gainRes, tideMult } from './economy.js';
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
  starState, starCoreCount, addStarCore, gachaUnlocked, starTasksUnlocked,
  deathStarRevealed,
} from './starState.js';
import { pullStarGacha, gachaPityInfo, upgradeStarThread } from './starGacha.js';
import {
  ownedStarThreads, starLineState, starLineUnlocked, starLineSlots, starLineBonusOf,
  starThreadLine, starDrainPerSec, starLinePerSec, activeStarThreadsInLine, upgradeStarLine,
} from './starThreads.js';
import {
  warUnlocked, faction, chooseFaction, sectorState, controlledSectors,
  fleetPower, fleetCapacity, fleetUsed, shipCost, buildShip,
  pendingBuilds, attackSector, recruitHero, sectorIncomePerSec,
  taskState, startStarTask, deathStarStatus, assaultDeathStar, freeStarThreads,
} from './galacticWar.js';
import { STAR_LINES, STAR_LINE_BY_ID, MAX_LINE_LEVEL, lineUpgradeCost } from '../data/starLines.js';
import { STAR_THREAD_BY_ID, STAR_RESOURCE_CARD_BY_ID, STAR_THREADS, STAR_RESOURCE_CARDS, STAR_THREAD_MAX_LV, starThreadUpgradeCost } from '../data/starThreads.js';
import { normalizeAlbum } from '../data/gachaAlbum.js';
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
  // v5.0：相对论只校验 CPS，不再要求累计远征次数。
  S.starCps -= cost;
  S.starchart.papers[p.id] = 1;
  save(S);
  dirty.expedition = true;
  dirty.rp = true; // 掌握跃迁后研究点「跃迁理论」当帧显现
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
// v5.0 反馈：进行中天数显示在探索按钮上
function leftLabel(days) {
  return days <= 0 ? '即将返回' : `剩余 ${Math.max(1, Math.ceil(days))} 天`;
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
// v5.0 反馈③：潮汐在出发时决定航程倍率（涨潮更快、退潮/乱流更慢）；UI 不额外解释。
export function expeditionTideTimeMult() { return tideMult('expeditionTime'); }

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
  // v5.0 反馈③：一颗星球不能同时探索——该星系已在进行中则拒绝再次派遣。
  if (S.expeditions.some(ex => ex.galaxyId === g.id)) return { ok: false, reason: '该星球正在探索中' };
  if (S.expeditions.length >= maxExpeditions()) return { ok: false, reason: '探索队列已满' };
  const c = galaxyCost(g);
  if ((S.ep || 0) < c.ep) return { ok: false, reason: `EP 不足（需 ${fmt(c.ep)}）` };
  if ((S.rp || 0) < c.rp) return { ok: false, reason: `RP 不足（需 ${fmt(c.rp)}）` };
  if ((S.pt || 0) < c.pt) return { ok: false, reason: `PT 不足（需 ${fmt(c.pt)}）` };
  S.ep -= c.ep; spendRes('ep', c.ep); S.rp -= c.rp; spendRes('rp', c.rp); S.pt -= c.pt; spendRes('pt', c.pt);
  const pets = Math.min(3, (S.activePets || []).filter(id => S.pets && S.pets[id]).length);
  S.expeditions.push({ galaxyId: g.id, startDay: starState().day, durDays: galaxyDurDays(g) * expeditionTideTimeMult(), pets });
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
    if (el.hasAttribute('data-exp-left')) continue; // 探索中：按钮显示剩余天数，不参与可购灰显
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
  // v4.8.13：燃料模式研究按钮同样的可购态快刷
  for (const el of panel.querySelectorAll('[data-fuel-unlock]')) {
    const afford = (S.starCps || 0) >= FUEL_UNLOCK_COST;
    el.classList.toggle('cant', !afford);
    el.disabled = !afford;
  }
  // v5.0：总揽燃料模式滑块的状态快刷（CPS 耗尽会自动熄火，滑块要跟着回落）
  for (const el of panel.querySelectorAll('[data-fuel-toggle]')) {
    el.classList.toggle('on', !!S.fuelMode);
    el.setAttribute('aria-checked', S.fuelMode ? 'true' : 'false');
    const lab = el.querySelector('.ui-switch-label');
    if (lab) lab.textContent = S.fuelMode ? '开启中' : '已关闭';
  }
  // v5.0：相对论只按 CPS 快刷可购态——CPS 够了必须能点（旧逻辑漏了 disabled 回写）。
  for (const el of panel.querySelectorAll('[data-rel-paper]')) {
    const p = RELATIVITY_PAPERS.find(x => x.id === el.dataset.relPaper);
    if (!p) continue;
    const afford = (S.starCps || 0) >= relativityPaperCost(p);
    el.classList.toggle('cant', !afford);
    el.disabled = !afford;
  }
}
function renderColoniesHtml() {
  // v3.12.7 ⑦：未购「深空探测」时整块不渲染（不再输出锁定说明）；解锁后也只列
  //   「已经探索回来过」的星系——没探索过的星系连殖民入口都不出现。
  if (!starColoniesUnlocked()) return '';
  const rows = GALAXIES.filter(g => isColonized(g.id) || galaxyDone(g.id) > 0);
  if (!rows.length) return '';
  const bonus = (BALANCE.colonyExploreBonus || 0) * starColonyLevel();
  let html = `<div style="margin-top:14px">
    ${starSectionHead('🛸 深空殖民', `已殖民 ${starColonyLevel()} 个星系 · 探索收益 +${Math.round(bonus * 100)}%`)}`;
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
      const afford = (S.starCps || 0) >= cost;
      rows += `<div class="off-upg${afford ? '' : ' cant'}" style="margin-top:6px;align-items:flex-start">
        <span><b style="color:var(--cyan)">《${p.title}》</b> <span class="mono" style="font-size:10.5px;color:var(--text-3)">${p.year}</span>
          <br><span style="color:var(--text-3)">获得：${p.desc}</span>
          <br><span style="color:var(--text-2)">消耗：${fmt(cost)} CPS</span>
        </span>
        <button class="btn${afford ? '' : ' disabled'}" data-rel-paper="${p.id}" ${afford ? '' : 'disabled'}>研读</button>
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
  // v5.0 反馈④：燃料模式改为总揽内的「升级项」——未升级时展示解锁卡，升级后才出现开关。
  // v5.0 反馈③：总揽顶部一次列出所有已解锁的星际资源——CPS / 星核 / 各星系群专属资源。
  const resChips = [
    `<span style="font-size:12.5px;color:var(--cyan)">🛰 星际燃料（CPS）：<b class="mono">${fmt(S.starCps || 0)}</b></span>`,
    `<span style="font-size:12.5px;color:var(--purple)">🧩 星核：<b class="mono">${fmt(starCoreCount())}</b></span>`,
  ];
  const seenRes = new Set();
  for (const grp of (BALANCE.starRes.groups || [])) {
    // 只展示「已有星系解锁」的资源，未抵达的星系群不提前露出
    if (!GALAXIES.some(x => x.group === grp.id && galaxyUnlocked(x))) continue;
    for (const k of grp.res) {
      if (seenRes.has(k)) continue;
      seenRes.add(k);
      resChips.push(`<span style="font-size:12.5px;color:var(--text-2)">${starResLabel(k)}：<b class="mono" style="color:var(--cyan)">${fmt(starResAmount(k))}</b></span>`);
    }
  }
  let html = `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
      ${resChips.join('')}
    </div>
  </div>`;
  // v5.0 反馈：取消独立的「选择目的地」区与进行中列表——每个星球卡即目的地，
  //   探索进度直接嵌在卡片底部，进行中时按钮显示剩余天数。
  html += starSectionHead('🚀 星际探索', `进行中 ${S.expeditions.length}/${maxExpeditions()}`);
  const gamma = jumpGamma();
  const showWarp = starResSeen() && relWarpMastered(S);
  for (const g of GALAXIES) {
    if (!galaxyUnlocked(g)) continue;
    const exIdx = S.expeditions.findIndex(ex => ex.galaxyId === g.id);
    const ex = exIdx >= 0 ? S.expeditions[exIdx] : null;
    if (ex) normalizeExpedition(ex, day);
    const busy = !ex && S.expeditions.length >= maxExpeditions();
    const c = galaxyCost(g);
    const dur = galaxyDurDays(g) * expeditionTideTimeMult();
    const costParts = [];
    if (c.ep) costParts.push(`${fmt(c.ep)} EP`);
    if (c.rp) costParts.push(`${fmt(c.rp)} RP`);
    if (c.pt) costParts.push(`${fmt(c.pt)} PT`);
    const colonized = isColonized(g.id);
    const core = expeditionStarCoreReward(g);
    const rewardParts = [`${fmt(expeditionCpsReward(g))} CPS`];
    if (core) rewardParts.push(`${fmt(core)} 星核`);
    if (g.es) rewardParts.push(`${g.es} ES`);
    const canAfford = (S.ep || 0) >= c.ep && (S.rp || 0) >= c.rp && (S.pt || 0) >= c.pt;
    const blocked = busy || !!ex || !canAfford;
    const pct = ex ? expeditionPct(ex, day) : 0;
    const left = ex ? remainingDays(ex, day) : 0;
    const wc = warpCost(g), wkey = g.res[0];
    const canWarp = !!ex && starResAmount(wkey) >= wc && left > 1e-3;
    html += `<div class="off-upg${!canAfford && !ex ? ' cant' : ''}" style="flex-wrap:wrap">
      <span style="line-height:1.45">${g.icon} ${g.name}${colonized ? ' · 🏴 已殖民' : ''}${galaxyDone(g.id) > 0 ? ` · 已探索 ${galaxyDone(g.id)} 次` : ''}
        <br><span style="color:var(--text-3)">${g.desc} · 用时 ${durDaysLabel(dur)}</span>
        <br><span style="color:var(--text-2)">消耗：${costParts.join(' + ')}</span>
        <br><span style="color:var(--cyan)">获得：${rewardParts.join(' · ')}</span>
      </span>
      <button class="btn${blocked ? ' disabled' : ''}" data-galaxy="${g.id}" ${ex ? `data-exp-left="${exIdx}"` : ''} ${blocked ? 'disabled' : ''}>${ex ? leftLabel(left) : busy ? '队列已满' : '派遣'}</button>
      <div style="flex-basis:100%;height:18px;margin-top:3px;display:flex;align-items:center;gap:8px${ex ? '' : ';visibility:hidden'}">
        <div style="height:8px;flex:1;background:rgba(255,255,255,.08);border-radius:4px;overflow:hidden"><div data-exp-fill="${exIdx}" style="height:100%;width:${pct.toFixed(1)}%;background:var(--cyan)"></div></div>
        ${showWarp ? `<button class="btn-mini" data-warp="${exIdx}" style="cursor:pointer;border:1px solid var(--border);border-radius:4px;padding:1px 8px;font-size:10px;${canWarp ? 'color:var(--cyan)' : 'opacity:.45;color:var(--text-3)'}">⚡ 跃迁加速（${fmt(wc)} ${starResLabel(wkey)} · 剩余 ×${Math.round(100 / gamma)}%）</button>` : ''}
      </div>
    </div>`;
  }
  html += renderColoniesHtml();
  // v5.0 反馈：总揽内按出场顺序插入任务 / 线路 / 相对论等核心玩法。
  html += extraHtml;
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
    // v5.0 反馈②：专属星资已从探索拆出，改由星际任务产出。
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
  // 按出场顺序：总揽（探索）→ 征召（首次拿到星核）→ 星球大战（战争线解锁）。
  const tabs = [{ id: 'overview', name: '总揽' }];
  if (gachaUnlocked()) tabs.push({ id: 'gacha', name: '征召' });
  // v5.0：研究解锁类内容单独成页，排在征召右侧。
  if ((S.expeditionsDone || 0) >= 1) tabs.push({ id: 'research', name: '研究' });
  if (warUnlocked()) tabs.push({ id: 'war', name: '星球大战' });
  return tabs;
}

// 总揽内的核心/基础玩法按出场顺序渐次出现，不一次性铺开。
// v5.0 反馈④：每个模块包一层统一间距容器，区块之间不再贴在一起。
function overviewExtrasHtml() {
  let html = '';
  html += fuelToggleHtml(); // v5.0：燃料模式改为研究解锁——总揽仅在掌握后显示开关
  if (starTasksUnlocked()) html += `<div class="star-overview-mod">${tasksSectionHtml()}</div>`; // 首次征召 → 星际任务
  if (ownedStarThreads().length > 0) html += `<div class="star-overview-mod">${linesSectionHtml()}</div>`; // 抽到线程 → 星际线路
  // v5.0：相对论等研究解锁类内容移入「研究」页签（征召右侧）。
  return html;
}

// v5.0：燃料模式的「学习」入口放在研究页；总揽只负责掌握后的开关。
function fuelResearchHtml() {
  const unlocked = !!starState().fuelUnlocked;
  const afford = (S.starCps || 0) >= FUEL_UNLOCK_COST;
  return `${starSectionHead('⚡ 研究')}
    <div class="off-upg${unlocked || afford ? '' : ' cant'}" style="align-items:flex-start">
      <span><b>🔥 燃料模式</b><br><span style="color:var(--text-3)">全局产出 ${fmtMultDelta(FUEL_GLOBAL_MULT)} · 开启后每秒消耗 ${FUEL_BURN_PER_SEC} CPS</span>
        ${unlocked
          ? '<br><span style="color:var(--good,#3fb950)">已掌握 · 可在总揽星际燃料处开启</span>'
          : `<br><span style="color:var(--text-2)">学习消耗：${fmt(FUEL_UNLOCK_COST)} CPS</span>`}</span>
      ${unlocked ? '' : `<button class="btn${afford ? '' : ' disabled'}" data-fuel-unlock ${afford ? '' : 'disabled'}>学习</button>`}
    </div>`;
}

function fuelToggleHtml() {
  if (!starState().fuelUnlocked) return '';
  const on = !!S.fuelMode;
  return `<div class="star-overview-mod">
    ${starSectionHead('⚡ 星际燃料')}
    <div class="off-upg" style="align-items:center">
      <span><b>🔥 燃料模式</b><br><span style="color:var(--text-3)">全局产出 ${fmtMultDelta(FUEL_GLOBAL_MULT)} · 开启后每秒消耗 ${FUEL_BURN_PER_SEC} CPS</span></span>
      ${switchHtml({ on, attrs: 'data-fuel-toggle="1"', label: on ? '开启中' : '已关闭', title: '燃料模式开关（默认关闭）', aria: '燃料模式' })}
    </div>
  </div>`;
}

// 统一区块标题（沿用宗教面板的 sec-head 样式，保持全局面板一致）
function starSectionHead(title, right = '') {
  return `<div class="religion-sec-head"><span>${title}</span>${right ? `<span class="religion-sec-total">${right}</span>` : ''}</div>`;
}

function starTabBarHtml(active) {
  const sel = 'background:var(--accent,#4a9eff);color:#0b0e14;font-weight:600;border-color:var(--accent,#4a9eff)';
  return `<div style="display:flex;gap:4px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
    ${starSubTabs().map(t => `<button class="btn" data-star-subtab="${t.id}" style="padding:2px 12px${active === t.id ? ';' + sel : ''}">${t.name}</button>`).join('')}
  </div>`;
}

function rarityColor(r) {
  return r === 5 ? 'var(--gold,#e3b341)' : r === 4 ? 'var(--purple,#bc8cff)' : 'var(--cyan,#4a9eff)';
}

// v5.0 图册：每个物品一项；资源按物品聚合只展示已获得的最高档，未获得显示 ?。
function albumEntryHtml(title, main, sub, color, locked) {
  return `<div class="gacha-album-card${locked ? ' locked' : ''}" style="--album-color:${color}">
    <div class="gacha-album-cat">${title}</div>
    <div class="gacha-album-main">${main}</div>
    <div class="gacha-album-sub">${sub}</div>
  </div>`;
}

function albumSectionHtml() {
  const album = normalizeAlbum(starState().gacha.album);
  // 资源：按物品聚合（星核/燃料各分小份与大份），每项只展示最高档。
  const seen = new Set();
  let res = '';
  for (const c of STAR_RESOURCE_CARDS) {
    const key = c.item || c.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const got = STAR_RESOURCE_CARD_BY_ID[album.resources[key]];
    res += albumEntryHtml(c.itemName || c.name,
      got ? `${got.icon} ${got.name}` : '?',
      got ? `T${got.tier} · ${got.desc || '资源卡'}` : '未解锁',
      got ? 'var(--cyan,#4a9eff)' : 'var(--text-3)', !got);
  }
  // 线程：每只线程独立一项。
  let th = '';
  for (const t of STAR_THREADS) {
    const got = !!album.threads[t.id];
    th += albumEntryHtml(`${t.rarity}★`,
      got ? `${t.icon} ${t.name}` : '?',
      got ? (STAR_LINE_BY_ID[t.line] ? `${STAR_LINE_BY_ID[t.line].name}线` : '星际线程') : '未解锁',
      got ? rarityColor(t.rarity) : 'var(--text-3)', !got);
  }
  const hasVoid = album.void > 0;
  const voidCard = albumEntryHtml('虚空', hasVoid ? `虚空 ${album.void}` : '?', hasVoid ? `等级 ${album.void}` : '未解锁',
    hasVoid ? 'var(--purple,#bc8cff)' : 'var(--text-3)', !hasVoid);
  return `${starSectionHead('📖 征召图册', '每个物品收录最高级')}
    <div class="gacha-album-group"><div class="gacha-album-group-title">资源</div><div class="gacha-album-grid">${res}</div></div>
    <div class="gacha-album-group"><div class="gacha-album-group-title">星际线程</div><div class="gacha-album-grid">${th}</div></div>
    <div class="gacha-album-group"><div class="gacha-album-group-title">虚空</div><div class="gacha-album-grid">${voidCard}</div></div>
    <div class="gacha-album-hint">资源按物品收录最高档（星核/燃料分小份与大份）；未获得的显示 ?。虚空等级为后续玩法预留，当前暂无来源。</div>`;
}

function gachaResultCardHtml(r) {
  const color = rarityColor(r.rarity || 3);
  const tag = r.isNew ? '新' : (r.type === 'thread' ? '共鸣' : '资源');
  const sub = r.type === 'thread'
    ? `${STAR_LINE_BY_ID[r.line] ? STAR_LINE_BY_ID[r.line].name + '线' : ''}`
    : (r.desc || '资源');
  return `<div class="gacha-result-card" style="--result-color:${color}">
    <div class="gacha-result-stars">${'★'.repeat(r.rarity || 3)}</div>
    <div class="gacha-result-icon">${r.icon || '❔'}</div>
    <div class="gacha-result-name">${r.name || '?'}</div>
    <div class="gacha-result-tag">${tag}</div>
    <div class="gacha-result-sub">${sub}</div>
  </div>`;
}

function ensureGachaModal() {
  if (typeof document === 'undefined') return null;
  const modal = document.getElementById('gacha-modal');
  if (!modal) return null;
  if (!modal._bound) {
    modal._bound = true;
    const close = () => { modal.style.display = 'none'; };
    document.getElementById('gacha-x')?.addEventListener('click', close);
    document.getElementById('gacha-ok')?.addEventListener('click', close);
    modal.addEventListener('click', (ev) => { if (ev.target === modal) close(); });
  }
  return modal;
}

/** v5.0：征召结果一次性弹窗展示（按星级配色）。 */
export function showGachaResults(results) {
  if (!Array.isArray(results) || !results.length) return;
  const modal = ensureGachaModal();
  const body = typeof document !== 'undefined' ? document.getElementById('gacha-modal-body') : null;
  if (!modal || !body) return;
  const five = results.filter(r => r.rarity === 5).length;
  const head = document.getElementById('gacha-modal-h');
  if (head) head.textContent = `星际征召 · ${results.length} 件${five ? ` · ${five} 个 5★` : ''}`;
  body.innerHTML = results.map(gachaResultCardHtml).join('');
  modal.style.display = 'flex';
}

function gachaSectionHtml() {
  const pity = gachaPityInfo();
  const core = starCoreCount();
  let html = starSectionHead('🧩 星际征召', `星核 ${fmt(core)}`);
  html += `<div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn${core < pity.costSingle ? ' cant' : ''}" data-gacha-pull="1"${core < pity.costSingle ? ' disabled' : ''}>单次征召 · ${pity.costSingle} 星核</button>
      <button class="btn${core < pity.costTen ? ' cant' : ''}" data-gacha-pull="10"${core < pity.costTen ? ' disabled' : ''}>十连征召 · ${pity.costTen} 星核</button>
    </div>
  </div>`;
  html += albumSectionHtml();
  return html;
}

function tasksSectionHtml() {
  const freeCount = freeStarThreads().length;
  let html = starSectionHead('📦 星际任务', `空闲线程 ${freeCount}`);
  // v5.0 反馈②：任务卡改等宽网格——此前 flex-wrap 按内容宽度排布，长短不齐。
  // v5.0 反馈⑤：任务绑定空闲线程并消耗 CPS，产出只保留星核（与探索拆分）。
  html += `<div class="star-task-grid">`;
  for (const id of STAR_TASK_IDS) {
    const def = STAR_TASKS[id];
    const task = taskState(id);
    const left = task ? Math.max(0, def.durDays - (starDay() - task.startDay)) : 0;
    const need = def.threads || 1;
    const blocked = !task && (freeCount < need || (S.starCps || 0) < def.cps);
    const resTxt = def.reward.starRes ? ` · +${fmt(def.reward.starRes.n)} ${starResLabel(def.reward.starRes.key)}` : '';
    html += `<div class="star-task-card"${task ? ' style="opacity:.7"' : ''}>
      <div><b>${def.icon} ${def.name}</b> <span style="color:var(--text-3)">· ${def.durDays} 天</span></div>
      <div class="star-task-reward">需 ${need} 线程 · -${fmt(def.cps)} CPS · +${fmt(def.reward.starCore)} 星核${resTxt} · 休 ${def.restDays} 天</div>
      ${task
        ? `<button class="btn disabled" disabled>${left <= 0 ? '即将完成' : `${Math.ceil(left)} 天`}</button>`
        : `<button class="btn star-task-btn${blocked ? ' cant' : ''}" data-star-task="${id}"${blocked ? ' disabled' : ''}>派遣</button>`}
    </div>`;
  }
  html += `</div>`;
  return html;
}

function lineBonusText(lineId, lv) {
  const b = starLineBonusOf(lineId);
  const pct = (v) => `${Math.round((v || 0) * 100)}%`;
  if (lineId === 'explore') return `航行时间 -${pct(b.time)} · CPS +${pct(b.cps)} · 星核 +${pct(b.core)}`;
  if (lineId === 'fleet') return `舰队战力 +${pct(b.power)} · 造舰成本 -${pct(b.build)} · 容量 +${b.capacity || 0}`;
  if (lineId === 'war') return `星区收益 +${pct(b.income)} · 任务成功 +${pct(b.success)} · 反攻防御 +${pct(b.defense)}`;
  return `论文成本 -${pct(b.paperCost)} · 跃迁燃料 -${pct(b.warpCost)} · 跃迁效率 +${pct(b.jump)}`;
}

function linesSectionHtml() {
  // v5.0：只展示已解锁线路——未解锁的线路不再以灰卡/解锁条件文案占位。
  const unlockedDefs = STAR_LINES.filter(d => starLineUnlocked(d.id));
  if (!unlockedDefs.length) return '';
  let html = starSectionHead('🛰 星际线路', `${starDrainPerSec().toFixed(1)} CPS/s · ${starState().supplyCut ? '断供停产' : '供能正常'}`);
  for (const def of unlockedDefs) {
    const line = starLineState(def.id);
    const slots = starLineSlots(def.id);
    const active = activeStarThreadsInLine(def.id);
    const threads = ownedStarThreads().filter(x => starThreadLine(x.def, x.t) === def.id);
    const cost = lineUpgradeCost(line.lv);
    const canUp = line.lv < MAX_LINE_LEVEL && line.points >= cost;
    html += `<div style="border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <b style="color:var(--cyan)">${def.icon} ${def.name}线 · Lv.${line.lv}</b>
        <span class="mono" style="font-size:11px;color:var(--text-3)">${Math.floor(line.points)} 进度点</span>
      </div>
      <div style="font-size:10.5px;color:var(--text-3);margin-top:2px">${def.desc}</div>
      <div style="font-size:10.5px;color:var(--purple);margin-top:2px">${lineBonusText(def.id, line.lv)}</div>
      <div style="font-size:10.5px;color:var(--text-3);margin-top:2px">上阵 ${active.length}/${slots} · ${active.length ? active.map(x => x.def.name).join('、') : '暂无线程'} · ${starLinePerSec(def.id).toFixed(1)} 进度/s</div>
      ${threads.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${threads.map(({ def: td, t }) => `<span style="font-size:10px;color:var(--text-3)">${td.icon}${td.name} Lv.${t.lv}${t.lv < STAR_THREAD_MAX_LV ? ` <button class="btn" data-star-up="${td.id}" style="font-size:10px;padding:0 6px">升级 · ${fmt(starThreadUpgradeCost(t.lv))}</button>` : ''}</span>`).join('')}</div>` : ''}
      ${line.lv < MAX_LINE_LEVEL
        ? `<button class="btn${canUp ? '' : ' cant'}" data-line-up="${def.id}"${canUp ? '' : ' disabled'} style="margin-top:6px;font-size:11px;padding:2px 10px">升级 · ${fmt(cost)} 进度点</button>`
        : ''}
    </div>`;
  }
  return html;
}

function warSectionHtml() {
  const g = S.galactic || {};
  const credits = g.credits || 0;
  const kyber = g.kyber || 0;
  const cur = faction();
  let html = starSectionHead('🌌 星球大战');
  html += `<div style="border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:10px;background:var(--bg-2,#141821)">
    <div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px">
      <span style="color:var(--warn,#c8a24a)">💳 信用点：<b class="mono">${fmt(credits)}</b></span>
      <span style="color:var(--purple)">💎 凯伯：<b class="mono">${fmt(kyber)}</b></span>
      <span style="color:var(--cyan)">🚀 舰队战力：<b class="mono">${fmt(fleetPower())}</b></span>
      <span style="color:var(--text-3)">星区 ${controlledSectors().length}/${SECTORS.length} · 收益 ${sectorIncomePerSec().toFixed(2)}/s</span>
    </div>
  </div>`;
  if (!cur) {
    html += starSectionHead('🏳️ 选择阵营', `换边 ${fmt(FACTION_SWITCH_COST.ep)} EP + ${FACTION_SWITCH_COST.credits} 信用点 + ${FACTION_SWITCH_COST.cps} CPS`);
    html += `<div style="display:flex;flex-wrap:wrap;gap:8px">`;
    for (const f of Object.values(FACTIONS)) {
      html += `<div class="off-upg" style="min-width:150px">
        <span>${f.icon} ${f.name}<br><span style="color:var(--text-3)">${f.desc}</span></span>
        <button class="btn" data-faction-pick="${f.id}">加入</button>
      </div>`;
    }
    html += `</div>`;
    return html;
  }
  // 星区
  html += starSectionHead('⚔️ 星区', `${controlledSectors().length}/${SECTORS.length}`);
  html += `<div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const s of SECTORS) {
    const sec = sectorState(s.id);
    html += `<div class="off-upg" style="min-width:150px;${sec.controlled ? 'opacity:.7' : ''}">
      <span>${sec.controlled ? '🏴' : '🎯'} ${s.name}<br><span style="color:var(--text-3)">${sec.controlled ? `已控制 · +${s.income}/s` : `驻军 ${fmt(sec.garrison)} · +${s.income}/s`}</span></span>
      ${sec.controlled ? '<span style="color:var(--good,#3fb950)">✓</span>' : `<button class="btn" data-sector-attack="${s.id}">进攻</button>`}
    </div>`;
  }
  html += `</div>`;
  // 舰船
  html += starSectionHead('🚀 船坞', `${fleetUsed()}/${fleetCapacity()}`);
  html += `<div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const id of SHIP_IDS) {
    const def = SHIPS[id];
    const cost = shipCost(id);
    html += `<div class="off-upg" style="min-width:150px">
      <span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">战力 ${def.power} · ${cost.durDays} 天 · ${fmt(cost.credits)} 信用点 / ${fmt(cost.cps)} CPS</span></span>
      <button class="btn" data-ship-build="${id}">建造</button>
    </div>`;
  }
  html += `</div>`;
  const builds = pendingBuilds();
  if (builds.length) {
    html += `<div style="font-size:10.5px;color:var(--text-3);margin-top:6px">建造中：${builds.map(b => `${SHIPS[b.id].name}（${Math.max(0, Math.ceil(b.doneDay - starDay()))} 天）`).join('、')}</div>`;
  }
  // 英雄
  html += starSectionHead('🎖️ 英雄');
  html += `<div style="display:flex;flex-wrap:wrap;gap:6px">`;
  for (const id of HERO_IDS) {
    const def = HEROES[id];
    const owned = !!(S.galactic && S.galactic.heroes[id]);
    html += `<div class="off-upg" style="min-width:150px;${owned ? 'opacity:.65' : ''}">
      <span>${def.icon} ${def.name}<br><span style="color:var(--text-3)">${def.desc} · ${def.kyber} 凯伯</span></span>
      ${owned ? '<span style="color:var(--good,#3fb950)">✓</span>' : `<button class="btn" data-hero-recruit="${id}">招募</button>`}
    </div>`;
  }
  html += `</div>`;
  // 死星
  const ds = deathStarStatus();
  if (ds.revealed) {
    html += starSectionHead('💀 死星工程', `${Math.floor(ds.progress)}/${ds.goal}${ds.won ? ' · 已摧毁' : ds.penalized ? ' · 收益停摆' : ''}`);
    html += `<div style="font-size:10.5px;color:var(--text-3);margin-top:2px">${ds.phases.map(p => `${p.id}. ${p.name}（战力 ${p.power}）`).join(' → ')}</div>`;
    html += `<button class="btn${ds.canAssault ? '' : ' cant'}" data-ds-assault="1" style="margin-top:6px;font-size:11px;padding:2px 10px">死星攻坚${ds.canAssault ? '' : '（需第 9 章 + 4 星区 + 1500 战力）'}</button>`;
  } else if (deathStarRevealed()) {
    html += starSectionHead('💀 死星工程');
    html += `<div style="font-size:10.5px;color:var(--text-3)">第 ${WAR.deathStarRevealChapter} 章后进度开始增长</div>`;
  }
  return html;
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
  const body = starSubTab === 'gacha' ? gachaSectionHtml()
    : starSubTab === 'research' ? `${fuelResearchHtml()}${relativityBlockHtml()}`
    : starSubTab === 'war' ? warSectionHtml() : '';
  container.innerHTML = bar + body;
}

function ensureStarDelegation(container) {
  if (container._starDelegated) return;
  container._starDelegated = true;
  container.addEventListener('click', (ev) => {
    const t = ev.target.closest
      ? ev.target.closest('[data-star-subtab],[data-gacha-pull],[data-line-up],[data-star-up],[data-faction-pick],[data-sector-attack],[data-ship-build],[data-hero-recruit],[data-star-task],[data-ds-assault]')
      : null;
    if (!t) return;
    let r = { ok: true };
    if (t.dataset.starSubtab) {
      starSubTab = t.dataset.starSubtab;
      container._lastSig = '';
      renderExpeditions(container);
      return;
    }
    if (t.dataset.gachaPull) {
      r = pullStarGacha(parseInt(t.dataset.gachaPull, 10));
      if (r.ok) showGachaResults(r.results);
    }
    else if (t.dataset.lineUp) r = upgradeStarLine(t.dataset.lineUp);
    else if (t.dataset.starUp) r = upgradeStarThread(t.dataset.starUp);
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
