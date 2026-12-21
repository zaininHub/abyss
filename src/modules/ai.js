// v1.3 模块 A：AI 助手（基础三项 + 进阶两项自动化 + 预留线）
// 解锁：科技树「AI 管理核心」（ai_core，300 RP）。科技树为本局制——晋升会清空 tech，
//   晋升后需重新研究 ai_core 才会恢复 AI 面板；助手编制与自动化激活状态同样按本局重建。
// v3.11.0：动作元数据（开关 / 分组 / 助手单价 / 文案）下沉到 core/aiActionRegistry.js，
//   本文件只保留执行器与 UI，助手占编 / 分配 / 台账 / 日志由 tickAI 统一遍历处理。
// 规范（设计 §5）：
//   - 各开关默认全关，独立可关；关闭后无新动作
//   - 自动升级：每决策周期买「回本最短」产出项（payback = 成本 ÷ 边际 CPS 含全局乘数），EP ≥ 预留线才买
//   - 自动采购已按用户反馈删除；载具与净化节点只保留玩家手动购买入口。
//   - 自动招募：staffNetPerSec() > 0 且 EP ≥ staffCost×2（net<0 自然停）
//   - 自动领取：任务 pending 即领（EP 类奖励走 addEp 上限口径，由 claimProject 内部处理）
//   - 自动购建 / 自动研究：各自需额外解锁，开启后需 AI 助手编制
//   - AI 助手是常驻班组，采用「手动占编（绑定）」模型（对齐线程绑定到转化器岗位）：开启某动作默认占编 crewSize（1）名助手，
//     其余留在空闲池；玩家可手动 +/− 调整占编数。每动作每周期执行次数 = 该动作「绑定」的助手数（越多越强）；关闭 / 解绑即释放占编，不消耗。
//   - 预留线：EP 上限的 10% / 30% / 50% 三档（默认 30%）
//   - 所有动作走日志带 [AI] 前缀；面板底部「一键全关」由注册表派生，覆盖全部开关
import { S, save } from '../state.js';
import { BALANCE } from '../data/balance.js';
import { SEC_PER_DAY } from '../core/time.js'; // v4.6.44：自动买粮按游戏天节流
import { UPGRADES } from '../data/upgrades.js';
import {
  hasTech, computeCps, globalMult, epStorageCap, staffCost, staffNetPerSec,
  fmt, unitCost, costMult, addEp, techCostOf, researchMult, elv, spendRes, totalDrainPerSec, // v2.8.22 ②：自动研究按多资源成本购买；v3.10.5：「拟我协议」rp_ai 提升助手性价比（摊薄购买价）；v3.12.12 ⑥：永恒拟我缩短决策间隔
} from './economy.js';
import { gateOpen } from '../core/chapterGates.js';
import { claimProject } from './projects.js';
// v2.5.5：AI 自动购建（全部资源点解锁后可激活，大量 EP 激活，可调速率，严格限速防竞争）
import { V21_BUILDINGS, v21Level, v21Maxed, capOf } from '../data/buildings.js';
import { policyMult } from '../data/policies.js';
import { v21BuildingCost } from './economy.js';
import { relicLevel } from '../data/relics.js'; // v2.7.0：混沌触须——AI 决策间隔
import { accessCheck } from '../core/access.js'; // v2.3.0：AI 助手购买走访问层（ai_core 科技）
import { rollProfession, aiSuggestedProfession } from './threadBinding.js'; // v3.3.0 ⑤：AI 招募与线程职业联动
import { getTechs } from '../core/provider.js'; // v2.8.4：自动研究（科技树 RP 购买）
import { pushBoughtOrder } from './listkit.js'; // v2.8.4：自动研究（已购顺序登记）
import { buyFoodPack, petFoodCap, buySnack, buySnackSpecial, feedPet, petFeedBatch } from './pets.js'; // v4.6.31 反馈②：自动买粮；v5.6：自动买/喂零食
import { RACE } from '../data/racing.js'; // v5.2.22：自动买内存单价
import { buyRaceMem, pitUnlocked, raceMemNeed, raceMemCap } from './racing.js'; // v5.2.22：自动买内存（P房待维护车缺内存时补足）
// v3.11.0：自动化动作声明层——「哪些动作消耗助手 / 开关 / 分组 / 一键全关」的单一真源。
import {
  AI_ACTIONS, AI_ACTION_GROUPS, AI_ACTION_IDS, AI_ACTION_SWITCH_KEYS,
  AI_CREW_REQUIRED_IDS, ALL_OFF_SWITCH_KEYS, actionById, actionsByGroup,
  enabledActions, isAnyActionEnabled, emptyActionCounts, totalActionCount,
  maxCycleCrewDemand, crewSizeOf, crewMaxOf, groupRankOf,
} from '../core/aiActionRegistry.js';

let logFn = null;
let uiRefreshFn = null;
export function setAiLogFn(fn) { logFn = fn; }
// v2.6.6 ③：AI/混沌买入后单卡局部刷新（避免整面板重建导致 hover 闪烁/点击竞争）
export function setAiUiRefreshFn(fn) { uiRefreshFn = fn; }
function aiUiRefresh(pick) { if (uiRefreshFn) uiRefreshFn(pick); }
function ailog(msg, cls) { if (logFn) logFn(`[AI] ${msg}`, cls); }

const VEHICLE_IDS = BALANCE.vehicles.ids;
const DM_SKIP = ['race_auto_maint', 'race_auto']; // v5.3.1/v5.2.21：P房项由玩家/自动玩家在 P房单独处理
const THREAD_IDS = ['cpu', 'gpu']; // v3.4.8 反馈⑦：消耗优化整组已删除，AI 只再买产出强化

export function aiUnlocked() { return hasTech('ai_core'); }

// v3.11.3：助手 = 常驻班组，但采用「手动占编（绑定）」模型（对齐线程绑定到转化器岗位）：
// 开启某动作时默认占编 crewSize（1）名助手，其余留在空闲池；玩家可手动 +/− 调整占编数。
// 每动作每周期执行次数 = 该动作「绑定」的助手数（越多越强）；关闭或 − 解绑即释放占编回空闲池，不消耗。
// 删除 v3.10.5 的「消耗品 + 自动补给流」，以及 v3.11.2 的「自动均分分配」（改由玩家显式绑定，见用户示例）。
export function assistantCount() { return (S.ai && S.ai.assistants) || 0; }
export function assistantCap() { return (BALANCE.ai && BALANCE.ai.assistants && BALANCE.ai.assistants.cap) || 30; }
export function assistantCost() {
  const c = BALANCE.ai.assistants;
  const n = assistantCount();
  // v3.10.5：「拟我协议」(rp_ai) 研究提升助手性价比——购买价 ÷ researchMult('ai')，数量递增仍然限购
  // v3.12.0 反馈⑥：拟我系研究满级可摊薄 20~40 倍，会把「大幅涨价」整段抹平；
  //   折扣封顶 researchDiscountCap（×3），研究仍有价值但不再抵消定价重标定。
  const discount = Math.min(researchMult('ai'), c.researchDiscountCap || 3);
  return Math.round(c.baseCost * Math.pow(c.costGrowth, n) / discount);
}
// v3.11.3：绑定（占编）模型。crew 存于 S.ai.crew[id] = 绑定到该动作的助手数。
// 与线程绑定同理：绑定是常驻、不消耗；解绑即释放。
export function crewOf(id) { return (S.ai.crew && S.ai.crew[id]) || 0; }
export function crewBoundTotal() {
  const c = S.ai.crew || {};
  return AI_ACTION_IDS.reduce((n, id) => n + (c[id] || 0), 0);
}
export function crewIdle() { return Math.max(0, assistantCount() - crewBoundTotal()); }
// 调整某动作占编数：clamp 到 [0, min(当前 + 空闲, 动作占编上限)]。
// 每个动作不设占编上限：每多绑定 1 名助手，一潮汐（150 秒）内多触发 1 次。
export function setCrew(id, n) {
  if (!actionById(id)) return false;
  if (!S.ai.crew) S.ai.crew = {};
  const cur = crewOf(id);
  const max = Math.min(cur + crewIdle(), crewMaxOf(id));
  const next = Math.max(0, Math.min(max, Math.round(n)));
  S.ai.crew[id] = next;
  // v3.12.3 反馈⑦：基础三项不再提供 ON/OFF 开关——「占编 > 0」即开启，「占编 0」即关闭。
  // 开关 key 由占编派生同步（tickAI 的总闸 / 一键全关仍读注册表里的开关，语义不变）。
  const a = actionById(id);
  // v4.6.41 用户拍板：所有动作统一「绑定后才执行」——占编派生开关恢复全域生效
  // （解绑到 0 即关闭；重新绑定即自动打开，面板无独立开关的动作也没有死档）。
  if (a && a.switchKey) S.ai[a.switchKey] = next > 0;
  save(S);
  return true;
}
// v3.12.3 反馈⑦：基础三项取消 ON/OFF 开关后，「已开启但未绑定」这个中间态不再存在
// ——占编 > 0 就是开启。新助手买入后不再自动补员，由玩家用 ＋ 手动绑定（0 助手 = 全关）。

// 本局动作台账（供面板 / 30 天推演核对「自动化是否真在跑」）；旧档无字段时惰性建槽。
export function recordAction(id, n = 1) {
  if (!actionById(id) || n <= 0) return;
  if (!S.ai.actionCounts || typeof S.ai.actionCounts !== 'object') {
    S.ai.actionCounts = emptyActionCounts();
  } else {
    // 兼容旧档 / 新增动作：补齐缺失槽位，避免 undefined + NaN
    for (const k of AI_ACTION_IDS) if (S.ai.actionCounts[k] === undefined) S.ai.actionCounts[k] = 0;
  }
  S.ai.actionCounts[id] += n;
}
export function actionCounts() {
  const base = emptyActionCounts();
  const cur = (S.ai && S.ai.actionCounts) || {};
  for (const k of AI_ACTION_IDS) base[k] = cur[k] || 0;
  return base;
}
export { totalActionCount, maxCycleCrewDemand, AI_CREW_REQUIRED_IDS, crewSizeOf, crewMaxOf, groupRankOf };

// 已开启但未绑定助手的动作（占编 0 = 未生效，等待绑定 / 购买补员）。
// v3.12.13 ⑥：移除「⚠ 已开启但未绑定助手」日志告警——未绑定态由面板 stall 盒（data-ai-stall）直接呈现，
//   不再向 [AI] 日志刷屏告警。
// 「已开启但未绑定」清单——v4.6.37 起恒为空：开启即执行（占编 0 也按 1 名隐式助手跑），
// 不再有「点击 ＋ 绑定后才会执行」的中间态，面板 data-ai-stall 盒因此不再渲染。
// 保留导出与面板读侧（v3110 一致性校验仍成立：DOM 无盒 ∧ 清单为空）。
export function stalledActions() {
  return [];
}

// v2.5.5：全部资源点解锁判定（resDiscovered 十个锚点全 true）
const ALL_RES_KEYS = ['ep', 'cps', 'run', 'tide', 'rank', 'rp', 'es', 'faith', 'pt', 'dm'];
export function allResDiscovered(S) {
  const rd = (S && S.resDiscovered) || {};
  return ALL_RES_KEYS.every(k => rd[k] === true);
}
export function autoBuildUnlocked() { return !!(S.ai && S.ai.autoBuildUnlocked); }
export function autoBuildActivateCost() { return BALANCE.ai.aiAutoBuild.activateCost; }
export function autoBuildActivable() {
  return aiUnlocked() && !autoBuildUnlocked() && allResDiscovered(S) && (S.rp || 0) >= autoBuildActivateCost();
}
// 激活：校验 + 一次性扣除研究点 RP
export function activateAutoBuild() {
  if (autoBuildUnlocked()) return { ok: false, reason: '已激活' };
  if (!allResDiscovered(S)) return { ok: false, reason: '未解锁全部资源点' };
  const cost = autoBuildActivateCost();
  if ((S.rp || 0) < cost) return { ok: false, reason: `研究点不足（需 ${fmt(cost)}）` };
  S.rp -= cost;
  S.ai.autoBuildUnlocked = true;
  S.ai.autoBuild = true;
  save(S);
  return { ok: true, cost };
}

export function reserveLine() {
  return epStorageCap() * (S.ai?.reserve ?? BALANCE.ai.defaultReserve);
}

// v4.6.33 反馈：自动买粮与自动购建同款——研究点一次性购买激活（RP 商店「AI 助手」类目），
//   未激活前动作卡不渲染、AI 不执行补粮。
export function autoFeedUnlocked() { return !!(S.ai && S.ai.autoFeedUnlocked); }
export function autoFeedActivateCost() { return BALANCE.ai.aiAutoFeed.activateCost; }
export function autoFeedActivable() {
  return aiUnlocked() && !autoFeedUnlocked() && Object.keys(S.pets || {}).length > 0 && (S.rp || 0) >= autoFeedActivateCost();
}
export function activateAutoFeed() {
  if (autoFeedUnlocked()) return { ok: false, reason: '已激活' };
  if (Object.keys(S.pets || {}).length === 0) return { ok: false, reason: '尚未拥有异兽' };
  const cost = autoFeedActivateCost();
  if ((S.rp || 0) < cost) return { ok: false, reason: `研究点不足（需 ${fmt(cost)}）` };
  S.rp -= cost;
  S.ai.autoFeedUnlocked = true;
  S.ai.autoFeed = true;
  save(S);
  return { ok: true, cost };
}

// v5.2.22（第 6 轮反馈）：自动买内存与自动买粮同款——研究点一次性购买激活（RP 商店「AI 助手」类目），
//   未激活前动作卡不渲染、AI 不执行；激活门槛 = AI 已解锁 ∧ P房已开放。
export function autoMemUnlocked() { return !!(S.ai && S.ai.autoMemUnlocked); }
export function autoMemActivateCost() { return BALANCE.ai.aiAutoMem.activateCost; }
export function autoMemActivable() {
  return aiUnlocked() && !autoMemUnlocked() && pitUnlocked(S) && (S.rp || 0) >= autoMemActivateCost();
}
export function activateAutoMem() {
  if (autoMemUnlocked()) return { ok: false, reason: '已激活' };
  if (!pitUnlocked(S)) return { ok: false, reason: 'P房未开放' };
  const cost = autoMemActivateCost();
  if ((S.rp || 0) < cost) return { ok: false, reason: `研究点不足（需 ${fmt(cost)}）` };
  S.rp -= cost;
  S.ai.autoMemUnlocked = true;
  S.ai.autoMem = true;
  save(S);
  return { ok: true, cost };
}

// v4.3.10：解锁门与主商店 shopUnlocked 同源——allTimeEp 跨局保留会让跨局玩家新局
//   AI 自动升级跳过门槛（买本局还远未企及的贵项）；换 runEarned（本局累计）对齐。
function aiShopUnlocked(u) {
  const owned = S.upgrades[u.id] || 0;
  return owned > 0 || S.ep >= u.base * 0.3 || S.runEarned >= u.base * 0.3;
}

// v5.x：自动购建改为主商店「仓储区」建筑（与商店分组同口径：排除工位 / 载具 / 线程 / DM / 净化节点 / 灵感工坊等）。
const WAREHOUSE_SKIP_IDS = [
  ...VEHICLE_IDS, ...THREAD_IDS,
  // 与主商店 DM_SKIP 同口径：P房 / 无限下探 / 自动比赛开关只在 #dm-shop 出现
  'pit_garage', 'infinite_delve', 'race_auto_maint', 'race_auto', 'race_mem_cap',
  'rp_distill', 'faith_vault', 'atrium',
];
function isWarehouseDistrictUpgrade(u) {
  if (!u || WAREHOUSE_SKIP_IDS.includes(u.id) || u.cat === 'purifier') return false;
  if (u.cps > 0 && !u.produces && !u.cat) return false; // 工位（基础产出）归自动升级
  return true;
}
// 与主商店 shopUnlocked / vaultForced 同口径：仓储区建筑必须先解锁才允许自动购买。
function aiWarehouseUnlocked(u) {
  const owned = S.upgrades[u.id] || 0;
  if (owned > 0) return true;
  if (u.id === 'reserve_bin') return true;
  if (u.id === 'rp_vault') return !!(S._rpOverflowSeen || (S.resDiscovered && S.resDiscovered.rp)) && epStorageCap() >= unitCost(u, 0);
  if (u.id === 'dm_vault') return !!((S.upgrades && S.upgrades.scooter) || (S.resDiscovered && S.resDiscovered.dm)) && epStorageCap() >= unitCost(u, 0);
  if (u.id === 'pt_vault') return (gateOpen('pets', S) || !!(S.resDiscovered && S.resDiscovered.pt) || !!(S.upgrades && S.upgrades.petland)) && epStorageCap() >= unitCost(u, 0);
  return aiShopUnlocked(u);
}

// v2.8.3：AI 自动升级白名单——仅基础产出模块（无 cat 标签的纯产出卡；资源/线程/存储/DM/净化/载具全部排除）
function isBaseProduction(u) {
  if (u.cat) return false;                 // 任何带类别的（线程/存储/DM/净化）都不是基础产出
  if (VEHICLE_IDS.includes(u.id)) return false;  // 探采平台（资源采集）不自动买
  if (DM_SKIP.includes(u.id)) return false;
  if (THREAD_IDS.includes(u.id)) return false;
  if (u.produces) return false;            // 资源产出型（RP/PT/信仰）不自动买
  return !!(u.cps && u.cps > 0);           // 必须是纯 EP 产出卡
}

// 自动升级候选：仅基础产出项，回本 = 成本 ÷ 边际 CPS（含全局乘数）
function bestPaybackItem() {
  let best = null, bestPayback = Infinity;
  for (const u of UPGRADES) {
    if (!isBaseProduction(u)) continue;
    if (!aiShopUnlocked(u)) continue;
    // v3.7.0 口径修正：unitCost(u,n) 的 n 是「价格档位偏移」，n=0 才是当前这一件的实价
    // （商店实购 bulkCostCalc(u,1) === unitCost(u,0)）。旧代码用 n=1 按 growth^(owned+1) 计价，
    // 导致 AI 自动升级/助手购买每次多扣 30%，与主商店卡面及手动购买不一致。
    const cost = unitCost(u, 0);
    const margCps = u.cps * globalMult();
    if (margCps <= 0) continue;
    const payback = cost / margCps;
    if (payback < bestPayback) { bestPayback = payback; best = u; }
  }
  return best ? { u: best, cost: unitCost(best, 0), payback: bestPayback } : null;
}

function aiHireOne() {
  // 与 main.js hireCultist 同构的最小招募（[AI] 日志口径独立，避免循环依赖）
  S.ep -= staffCost();
  const names = ['外勤干员 A','斥候','深潜者','观测员','渗透单元','信使','无面者','印斯茅斯节点','沙丘行者','门之侍者'];
  const name = names[Math.floor(Math.random() * names.length)];
  const profession = rollProfession(aiSuggestedProfession()); // v3.3.0 ⑤：AI 招募按需求建议职业
  S.cultists.push({
    id: Date.now() + Math.random(),
    name,
    profession,
    level: 1, xp: 0, leader: false, boundTo: null,
    output: BALANCE.thread.baseOutput + Math.random() * BALANCE.thread.baseOutputJitter,
    mood: '正常',
    moodTimer: 30 + Math.random() * 60,
  });
}

// ========== v3.11.0：执行器表（声明 → 求值 → 消费 三层中的「求值」层） ==========
// 执行器只负责「本周期实际执行了几次动作 + 日志正文」，绝不碰助手扣费 / 台账 / 日志后缀；
// 这些横切关注点统一由 tickAI 的注册表遍历处理。新增动作 = 注册表一行 + 这里一个执行器。
// budget = 当前助手余额可负担的最大动作次数（assistantCost=0 时为 Infinity）。
  const ACTION_PREREQS = {
  build: () => !!(S.ai && S.ai.autoBuildUnlocked && policyMult('aiCap') > 0),
  tech: () => !!(S.tech && S.tech.auto_tech),
  // v4.6.33 反馈：自动买粮需先在 RP 商店购买激活（与自动购建同款）；养了异兽才可用
  feed: () => !!(S.ai && S.ai.autoFeedUnlocked && Object.keys(S.pets || {}).length > 0),
  // v5.2.22：自动买内存需先购买激活，且 P房已开放
  mem: () => !!(S.ai && S.ai.autoMemUnlocked && pitUnlocked(S)),
  // v5.6：零食类动作只在已拥有异兽时出现/生效
  snack: () => Object.keys(S.pets || {}).length > 0,
  snackFeed: () => Object.keys(S.pets || {}).length > 0,
};
export function actionAvailable(id) {
  const p = ACTION_PREREQS[id];
  return p ? p() : true;
}

// v3.11.2：执行器接收「分配到本动作的工人数 workers」，每周期执行 workers 次
// （越多越强，对标班组「线程越多产出越高」）。执行器只负责「本周期实际执行了几次 + 日志正文」，
// 占编 / 分配 / 台账 / 日志由 tickAI 统一处理。新增动作 = 注册表一行 + 这里一个执行器。
const EXECUTORS = {
  // a. 自动升级：只买主商店「工位」分类里回本最短的一项；EP ≥ 预留线才买；每工人买 1 次
  upgrade(ctx, workers) {
    let count = 0; const messages = [];
    for (let i = 0; i < workers; i++) {
      const pick = bestPaybackItem();
      if (!(pick && S.ep - pick.cost >= ctx.line && S.ep >= pick.cost)) break;
      S.ep -= pick.cost;
      S.upgrades[pick.u.id] = (S.upgrades[pick.u.id] || 0) + 1;
      S.totalBuys++;
      aiUiRefresh({ kind: 'upgrade', u: pick.u }); // v2.6.6 ③：单卡原地刷新
      count++;
      messages.push({ text: `自动升级：购入 ${pick.u.name}（-${fmt(pick.cost)} EP）`, cls: 'good' });
    }
    return count > 0 ? { count, messages } : null;
  },
  // b. 自动招募：净产出为正且 EP ≥ 2×招募成本；net<0 自然停止；每工人招 1 条
  hire(ctx, workers) {
    let count = 0; const messages = [];
    for (let i = 0; i < workers; i++) {
      const cost = staffCost();
      if (!(staffNetPerSec() > 0 && S.ep >= cost * 2 && S.ep - cost >= ctx.line)) break;
      aiHireOne();
      hiredFlag = true; // v2.7.2：招募发生 → main 刷新线程区（dirty.shop）
      count++;
      messages.push({ text: `自动招募：+1 线程（-${fmt(cost)} EP）`, cls: 'good' });
    }
    return count > 0 ? { count, messages } : null;
  },
  // c. 自动领取：最多绑定 1 名助手；任务完成即领取全部 pending（不受决策周期限制）
  claim(ctx, workers) {
    const messages = []; let count = 0;
    for (const p of S.projects) {
      if (p.status !== 'pending') continue;
      claimProject(p);
      count++;
      messages.push({ text: `自动领取：任务「${p.name}」奖励到账`, cls: 'good' });
    }
    return count > 0 ? { count, messages } : null;
  },
  // c2. 自动买粮（v4.6.31 反馈②）：粮仓低于半仓时每工人补一包；满仓 / PT 不足自然停
  feed(ctx, workers) {
    // v4.6.44 用户反馈：日志只留一条「[AI] 自动买粮：干粮袋×50」（商品名×入仓量），不再逐包刷屏
    let count = 0; let added = 0; let lastName = '';
    for (let i = 0; i < workers; i++) {
      if ((S.petFood || 0) >= petFoodCap() * 0.5) break; // 半仓以上不买
      const r = buyFoodPack();
      if (!r) break;
      count++; added += (r.food != null ? (r.per || 0) : 0);
      lastName = r.name || lastName;
    }
    return count > 0 ? { count, messages: [{ text: `自动买粮：${lastName}×${added}`, cls: 'good' }] } : null;
  },
  // c2b. 自动买零食（v5.6）：每执行周期把通用零食与每只已拥有异兽的专用零食各尝试买一次
  snack(ctx, workers) {
    let total = 0;
    for (let i = 0; i < workers; i++) {
      let bought = 0;
      if (buySnack()) { total++; bought++; }
      for (const id of Object.keys(S.pets || {})) {
        if (buySnackSpecial(id)) { total++; bought++; }
      }
      if (!bought) break; // 全买不动 → 资源/库存见底，后续工人不再空转
    }
    return total > 0 ? { count: total, messages: [{ text: `自动买零食：+${total} 份`, cls: 'good' }] } : null;
  },
  // c2c. 自动喂零食（v5.6）：每执行周期给每只可投喂的异兽投喂一次（沿用 petFeedBatch 的批量规则）
  snackFeed(ctx, workers) {
    let total = 0;
    for (let i = 0; i < workers; i++) {
      let fed = 0;
      for (const id of Object.keys(S.pets || {})) {
        const n = petFeedBatch(S.pets[id], id);
        const r = feedPet(id, n);
        if (r && r.count) { total += r.count; fed += r.count; }
      }
      if (!fed) break;
    }
    return total > 0 ? { count: total, messages: [{ text: `自动喂零食：投喂 ${total} 份`, cls: 'good' }] } : null;
  },
  // c3. 自动买内存（v5.2.22 第 6 轮反馈）：P房待维护且未起工的赛车缺多少内存就补多少（DM 消耗），
  //   每名绑定助手每次最多买 1 份；DM 不足 / 不缺口自然停。
  mem(ctx, workers) {
    const r = S.racing || {};
    const room = Math.max(0, raceMemCap(S) - (Number(r.mem) || 0));
    const short = Math.min(room, Math.max(0, raceMemNeed(S) - (Number(r.mem) || 0)));
    if (short <= 0) return null;
    const count = Math.min(workers, short, Math.floor((Number(S.dm) || 0) / RACE.memDmCost));
    if (count <= 0) return null;
    const res = buyRaceMem(count);
    if (!res || !res.ok) return null;
    return { count, messages: [{ text: `自动买内存：+${count} 份（-${fmt(count * RACE.memDmCost)} DM）`, cls: 'good' }] };
  },
  // d. 自动购买仓储区建筑：节拍与自动升级一致（每个 AI 决策周期结算一次），每名助手购买 1 栋已解锁仓储区建筑（成本升序、不低于预留线）
  build(ctx, workers) {
    let built = 0; const messages = [];
    for (let i = 0; i < workers; i++) {
      const cands = UPGRADES
        .filter(isWarehouseDistrictUpgrade)
        .filter(u => (S.upgrades[u.id] || 0) < (u.maxLevel || Infinity))
        .filter(aiWarehouseUnlocked)
        .map(u => ({ u, cost: unitCost(u, 0) }))
        .sort((a, b2) => a.cost - b2.cost);
      let bought = false;
      for (const { u, cost } of cands) {
        if (S.ep < cost || S.ep - cost < ctx.line) continue;
        if (u.produces && computeCps() - totalDrainPerSec() <= 0) continue; // 转化类建筑同购买入口的禁购保护
        S.ep -= cost;
        S.upgrades[u.id] = (S.upgrades[u.id] || 0) + 1;
        S.totalBuys = (S.totalBuys || 0) + 1;
        S.lazySince = null;
        aiUiRefresh({ kind: 'upgrade', u });
        built++; bought = true;
        const lv = S.upgrades[u.id];
        messages.push({ text: `自动购建：${u.name} 升至 Lv.${lv}${u.maxLevel ? `/${u.maxLevel}` : ''}（-${fmt(cost)} EP）`, cls: 'good' });
        break;
      }
      if (!bought) break;
    }
    return built > 0 ? { count: built, messages } : null;
  },
  // e. 自动研究：每周期购买最多 workers 个最便宜可负担科技（RP 消耗）
  tech(ctx, workers) {
    const cands = (getTechs() || [])
      .filter(t => t.autoTech && !hasTech(t.id) && (!t.req || t.req.every(r => hasTech(r))))
      .map(t => ({ t, cost: techCostOf(t) }))
      .sort((a2, b2) => a2.cost.rp - b2.cost.rp);
    let bought = 0; const messages = [];
    for (const { t, cost } of cands) {
      if (bought >= workers) break;
      if ((S.rp || 0) < cost.rp || (S.ep || 0) < (cost.ep || 0)) break;
      S.rp -= cost.rp;
      spendRes('rp', cost.rp);
      S.ep -= cost.ep || 0;
      S.tech[t.id] = true;
      pushBoughtOrder(S, t.id);
      bought++;
      messages.push({ text: `自动研究：购入科技「${t.name}」（-${fmt(cost.rp)} RP${cost.ep ? ' -' + fmt(cost.ep) + ' EP' : ''}）`, cls: 'good' });
    }
    return bought > 0 ? { count: bought, messages } : null;
  },
};

// 返回本轮是否有动作（供脏标记）
export function tickAI(dt) {
  if (!aiUnlocked()) return false;
  // v2.6.3 反馈②：混沌心智——AI 全面禁用，混沌直觉接管（每 10s 随机购买最便宜的未拥有升级）
  if (S.tech && S.tech.chaos_mind) {
    // v2.7.1 修复：仅实际买入才返回 true——原无条件 return true 使 main 每 100ms 置 dirty.shop
    // → renderShop 整面板每帧重建 → hover 卡被替换 → 闪烁 + 点击丢失（混沌心智场景实锤）
    return chaosIntuitionTick(dt);
  }
  const ai = S.ai;
  hiredFlag = false; // v2.7.2：每 tick 重置招募标志（main 消费后判定线程区刷新）
  // 自动领取：占编上限 1 名助手，不受 AI 决策周期影响；绑定后任务进入 pending 即领。
  let claimedNow = false;
  if (ai.autoClaim && actionAvailable('claim') && crewOf('claim') > 0) {
    const claimCtx = { dt, line: reserveLine() };
    const claimResult = EXECUTORS.claim(claimCtx, crewOf('claim'));
    if (claimResult && claimResult.count > 0) {
      recordAction('claim', claimResult.count);
      for (const m of claimResult.messages) ailog(m.text, m.cls);
      claimedNow = true;
    }
  }
  // v3.11.0：开关总闸由注册表派生（此前手写 5 个 key，新增动作必漏）。
  if (!isAnyActionEnabled(ai)) return claimedNow;
  ai.timer = (ai.timer || 0) + dt;
  // v2.6.0 深潜：拟态矩阵——决策间隔 -20%/级（下限 40% 原间隔）
  const matLv = (S.delve && S.delve.up && S.delve.up.matrix) || 0;
  let interval = Math.max(BALANCE.ai.interval * 0.4, BALANCE.ai.interval * (1 - 0.2 * matLv));
  // v2.7.0 遗物：混沌触须——AI 决策间隔 -10%/级（下限 50% 原间隔）
  const tentLv = relicLevel('tentacle');
  if (tentLv > 0) interval = Math.max(BALANCE.ai.interval * 0.5, interval * (1 - 0.1 * tentLv));
  // v3.12.12 反馈⑥：永恒拟我——AI 能力提升：决策间隔 -8%/级（与其他间隔缩减同口径，下限 40% 原间隔）
  const aiEt = elv('ai');
  if (aiEt > 0) interval = Math.max(BALANCE.ai.interval * 0.4, interval * (1 - 0.08 * aiEt));
  if (ai.timer < interval) return claimedNow;
  ai.timer -= interval;

  let acted = claimedNow;
  const ctx = { dt, line: reserveLine() };

  // v3.11.3：每个动作的执行次数 = 其绑定的助手数（手动占编，常驻不消耗）。
  // v4.6.41 用户拍板（此前 v4.6.37 的 implicitRun「开启即执行」废弃）：
  //   全部动作统一「绑定后才执行」——占编 0 = 该周期不跑，无任何提示文案；
  //   绑定 N 名 → 每周期执行 N 次，解绑到 0 由 setCrew 派生关掉开关。
  for (const a of AI_ACTIONS) {
    if (a.id === 'claim') continue; // 自动领取已在决策周期外即时处理
    if (!ai[a.switchKey] || !actionAvailable(a.id)) continue;
    const workers = crewOf(a.id);
    if (workers <= 0) continue;
    // v4.6.44 用户反馈「自动买粮频率过高」：买粮不再跟决策周期（5 游戏秒一次），改为
    //   每游戏天（SEC_PER_DAY 游戏秒）检查一次；检查间隔按决策实际消耗的游戏时间累计，
    //   决策间隔缩减（拟态矩阵/混沌触须/永恒拟我）不会让它变快。
    if (a.id === 'feed') {
      const feedEvery = Math.max(1, (BALANCE.ai.feedIntervalDays || 1)) * SEC_PER_DAY;
      if (ai.feedTimer == null) ai.feedTimer = feedEvery; // 首次检查立即执行（激活/绑定后不用等一天）
      ai.feedTimer += interval;
      if (ai.feedTimer < feedEvery) continue;
      ai.feedTimer = 0;
    }
    const result = EXECUTORS[a.id](ctx, workers);
    if (!result || result.count <= 0) continue;
    recordAction(a.id, result.count);
    for (const m of result.messages) ailog(m.text, m.cls);
    acted = true;
  }
  return acted;
}

// v2.7.2：招募标志——main 在 tickAI 返回 true 后查询，决定是否整刷新线程区（dirty.shop）
let hiredFlag = false;
export function aiHireFlag() { const h = hiredFlag; hiredFlag = false; return h; }

// v2.6.3 反馈②：混沌直觉——每 10s 从「最便宜的一批未拥有升级」中随机选一个购买（EP 够即买）
let chaosTimer = 0;
const CHAOS_INT = 10; // 秒
function chaosIntuitionTick(dt) {
  chaosTimer += dt;
  if (chaosTimer < CHAOS_INT) return;
  chaosTimer = 0;
  // v2.6.6 ③：候选 = 未拥有的商店升级 + 已解锁未满级的 v21 建筑（混沌直觉也会购建，且每次买入都有日志）
  const upgCands = UPGRADES
    .filter(u => !(S.upgrades[u.id] || 0))
    .map(u => ({ kind: 'upgrade', u, cost: unitCost(u, 0) })); // v3.7.0：与商店实购同口径，混沌直觉不再多扣 30%
  const bldCands = V21_BUILDINGS
    .filter(b => b.via !== 'upgrade' && S.unlockedBuildings && S.unlockedBuildings[b.id] && !v21Maxed(b, S))
    .map(b => ({ kind: 'building', b, cost: v21BuildingCost(b) }));
  const cands = [...upgCands, ...bldCands]
    .filter(c => S.ep >= c.cost)
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 3); // 最便宜一批随机
  if (!cands.length) return false;
  const pick = cands[Math.floor(Math.random() * cands.length)];
  S.ep -= pick.cost;
  if (pick.kind === 'upgrade') {
    S.upgrades[pick.u.id] = 1;
    aiUiRefresh({ kind: 'upgrade', u: pick.u }); // v2.6.6 ③：单卡原地刷新
    ailog(`混沌直觉：随机购入升级 ${pick.u.name}（-${fmt(pick.cost)} EP）`, 'bad');
  } else {
    S.buildings[pick.b.id] = v21Level(pick.b.id, S) + 1;
    const cap = capOf(pick.b, S);
    aiUiRefresh({ kind: 'building', b: pick.b }); // v2.6.6 ③：单卡原地刷新
    ailog(`混沌直觉：随机购建建筑 ${pick.b.name} 升至 Lv.${v21Level(pick.b.id, S)}/${isFinite(cap) ? cap : '∞'}（-${fmt(pick.cost)} EP）`, 'bad');
  }
  S.totalBuys = (S.totalBuys || 0) + 1;
  save(S);
  return true;
}

// v3.11.3：助手购买可购态（常驻班组，购买即扩编；绑定后才执行，不消耗）
export function assistantBuyState() {
  const cost = assistantCost();
  const cap = assistantCap();
  const atCap = assistantCount() >= cap;
  const afford = (S.ep || 0) >= cost;
  const gate = accessCheck('assistant.buy', S); // v2.3.0：ai_core 科技门禁与购买路径同源
  const disabled = !gate.ok || !afford || atCap;
  const label = atCap ? `助手已满（${cap}/${cap}）` : `购买助手（${fmt(cost)} EP）`;
  const title = !gate.ok ? gate.reason
    : atCap ? `AI 助手已达上限（${assistantCount()}/${cap}）`
      : afford ? `消耗 ${fmt(cost)} EP 扩编 1 名 AI 助手（常驻班组，绑定到开启的自动化动作，不消耗）`
        : `EP 不足：还需 ${fmt(Math.max(0, cost - (S.ep || 0)))} EP`;
  return { cost, afford, disabled, label, title, sig: `${disabled}|${label}|${title}` };
}

// v3.11.0：把「购买助手 / 切开关 / 一键全关」抽成产品真实入口。
// UI 点击处理器与 30 天浏览器自动玩家共用同一函数，避免推演直接写 S 伪造进度。
export function buyAssistant() {
  const st = assistantBuyState();
  if (!st.disabled) {
    S.ep -= st.cost;
    S.ai.assistants = assistantCount() + 1;
    save(S);
    return { ok: true, cost: st.cost, count: assistantCount() };
  }
  return { ok: false, reason: st.title, cost: st.cost };
}

export function setAiSwitch(key, on) {
  if (!AI_ACTION_SWITCH_KEYS.includes(key)) return false;
  const a = AI_ACTIONS.find(x => x.switchKey === key);
  S.ai[key] = !!on;
  if (!S.ai.crew) S.ai.crew = {};
  if (on) {
    // v3.11.3：开启时若尚未占编，则自动占编 crewSize（从空闲池；不足则 0 = 开启但未绑定，待补员）
    if (!(S.ai.crew[a.id] > 0)) {
      S.ai.crew[a.id] = Math.min(crewSizeOf(a.id), crewIdle());
    }
  } else {
    S.ai.crew[a.id] = 0; // 关闭释放占编
  }
  save(S);
  return true;
}

export function allOffActions() {
  for (const k of ALL_OFF_SWITCH_KEYS) S.ai[k] = false;
  // v3.12.3 反馈⑦：开关与占编同源——一键全关必须把占编一起清零，否则界面仍显示「已占编」。
  if (S.ai.crew) for (const id of AI_ACTION_IDS) S.ai.crew[id] = 0;
  save(S);
  return true;
}

// v3.10.5：EP / 单价变动时原地维护可购态（纯属性切换，不重建面板）
export function refreshAssistantAffordability() {
  const btn = document.querySelector('#ai-panel [data-assist-buy]');
  if (!btn) return;
  const st = assistantBuyState();
  if (btn.dataset.affordSig === st.sig) return;
  btn.dataset.affordSig = st.sig;
  btn.disabled = st.disabled;
  btn.classList.toggle('disabled', st.disabled);
  btn.textContent = st.label;
  btn.title = st.title;
}

  // v3.12.12 反馈⑧：删除 EP 购买按钮（「购买助手」改走研究点「助手扩编协议」rp_ai_unit）；
  // v4.0.1 反馈①：预留线从标题行移出，独立成行（data-ai-reserve-line），避免与标题挤在一行把按钮挤出面板。
  function renderAssistantSection() {
  const n = assistantCount();
  const cap = assistantCap();
  const idle = crewIdle();
  // v4.6.41 用户拍板：不再渲染「已开启但未绑定助手…」提示盒（m09707 要求不要此类文案；
  // v4.6.39 曾保留给基础三项，v4.6.41 全域统一「绑定后才执行」后无中间态可提示）。
  const unstaffedHtml = '';
  // 悬浮窗只显示当前绑定动作对应的「自动购买xx」。
  const activeBuys = AI_ACTIONS.filter(a => crewOf(a.id) > 0).map(a => a.tipLabel || a.name);
  const ledgerTip = activeBuys.length > 0 ? activeBuys.join(' / ') : '未开启自动购买';
  // v3.12.7 ⑤：助手信息收成一行——只留「空闲/总数」（4/7），落进面板标题 <h3>。
  // v3.12.13 ⑤：移除常驻「研究点扩编」提示，扩编入口说明收敛到悬浮框（见 ledgerTip）。
  // v4.3.2 反馈①：去掉 data-tip（CSS ::after 在 40px 窄锚点下 shrink-to-fit 成竖排窄条），
  //   改由 main.js bindAiTipPop 读 aria-label 渲染 fixed DOM 气泡（与 wage/flow/tide 同范式）。
  const head = `<span class="ai-assistant-head" data-ai-head aria-label="${ledgerTip} · 已拥有 ${n}/${cap} · 空闲 ${idle}">已拥有 <b style="color:var(--cyan)" data-ai-assistant-count>${n}</b><span class="ai-assist-sep">/</span><span style="color:var(--text-3)" data-ai-assistant-cap>${cap}</span><span style="color:var(--text-3);margin-left:4px" data-ai-assistant-idle>· 空闲 ${idle}</span></span>`;
  // v4.0.2 反馈⑤：预留线并入标题行 h3 内（与助手数量同处一行），百分比改为 <select> 下拉框。
  const ai = S.ai;
  const reserveOpts = BALANCE.ai.reserveOptions.map(r =>
    `<option value="${r}" ${ai.reserve === r ? 'selected' : ''}>${Math.round(r * 100)}%</option>`).join('');
  const reserveHtml = `<span class="ai-reserve-label">预留线 EP 上限</span><select class="ai-reserve-select" data-ai-reserve-sel>${reserveOpts}</select>`;
  return { headHtml: head, reserveHtml, stallHtml: unstaffedHtml, tipText: ledgerTip }; // v4.3.2 ①：台账文案透传给面板写入宿主 dataset
}

// ========== 面板 ==========
export function renderAiPanel(container) {
  if (!container) return;
  if (!aiUnlocked()) {
    container.innerHTML = '';
    container.style.display = 'none';
    const s0 = container.parentElement && container.parentElement.querySelector('[data-ai-assist-slot]');
    if (s0) s0.innerHTML = '';
    return;
  }
  container.style.display = '';
  // v2.6.3 反馈②：混沌心智生效中 → 面板整体表达 AI 已禁用
  if (S.tech && S.tech.chaos_mind) {
    container.innerHTML = `
      <div style="font-size:13px;line-height:1.9;color:var(--text-2)">
        <b style="color:var(--red,#f85149)">混沌心智已接管</b>：AI 自动化全面禁用，混沌直觉每 10 秒随机购入最便宜的未拥有升级（深渊行者科技线）。<b style="color:var(--warn,#c8a24a)">永久生效，不可取消</b>——勾选混沌心智后 AI 无法恢复，请谨慎选择。<br>接管期间已购助手不再消耗，也不会退还。</div>`;
    return;
  }
  const line = reserveLine();
  // v3.12.3 反馈⑦⑨：面板只保留「动作名 + 占编步进器」。
  //   ① 基础自动化整段说明（分组横幅）删除；② ±两侧「占编 / 空闲 N」文案删除；
  //   ③ 基础三项不再有 ON/OFF 开关——占编 0 就是关闭（0 助手时自然全关）；
  //   ④ 进阶两项解锁前整卡不渲染（不再出现「未解锁 / 需科技树研究…」的锁定卡与文案），解锁后自动出现。
  // v3.12.5 反馈②：名称与占编步进器同处一行（原为上下两行，卡片被白白拉高一倍）；
  // 有硬上限的动作显示 n/上限，到顶后 ＋ 直接禁用。
  const crewRow = (id, disabled = false) => {
    const n = crewOf(id); const idle = crewIdle();
    const cap = crewMaxOf(id);
    const capTxt = Number.isFinite(cap) ? '/' + cap : '';
    const atCap = n >= cap;
    return `<div class="ai-crew" data-ai-crew="${id}">
      <button class="btn ai-crew-btn" data-ai-crew-dec="${id}" ${n <= 0 || disabled ? 'disabled' : ''} title="解绑 1 名（释放回空闲池）">−</button>
      <b data-ai-crew-count="${id}">${n}${capTxt}</b>
      <button class="btn ai-crew-btn" data-ai-crew-inc="${id}" ${idle <= 0 || atCap || disabled ? 'disabled' : ''} title="${atCap ? `该动作占编上限 ${cap} 名` : '再绑定 1 名助手到本动作'}">＋</button>
    </div>`;
  };
  const actionCard = (a, extra = '') => `
    <div class="ai-action ${crewOf(a.id) > 0 ? 'on' : ''}" data-ai-action="${a.id}" title="${a.tipLabel ? (a.desc ? `${a.tipLabel}：${a.desc}` : a.tipLabel) : (a.desc || a.name)}">
      <div class="ai-action-row">
        <span class="ai-action-name">${a.name}</span>
        ${crewRow(a.id)}
      </div>
      ${extra}
    </div>`;

  // 进阶：自动研究（科技树「自动研究」）/ 自动购建（激活入口 v4.0.9 反馈⑧ 迁至研究点「AI 助手」类目）
  // v3.12.3 反馈⑨：两项都在「真正解锁后」才渲染，未解锁既不显示卡片、也不显示任何锁定文案。
  // v4.0.3 反馈①：自动购建取消独立秒数档位与面板底部的购建倒计时——与自动升级同一节拍（每决策周期结算）。
  // v4.0.9 反馈⑧：面板不再渲染「激活自动购建」卡——一次性激活（消耗研究点）是购买期望，
  //   归入研究点「AI 助手」类目与扩编协议同区；面板只保留已激活后的动作卡（占编步进器）。
  const techAction = actionById('tech');
  const buildAction = actionById('build');
  const techHtml = actionAvailable('tech') ? actionCard(techAction) : '';
  const buildHtml = autoBuildUnlocked() ? actionCard(buildAction) : '';
  // v4.6.33 反馈：自动买粮卡片只在购买激活后出现（与自动购建同款；激活入口在 RP 商店「AI 助手」类目）
  // v5.4.7：所有动作共用一个两列网格，按注册表顺序从左到右、从上到下排——
  // 删掉自动采购后，基础 / 进阶分成两个网格会让「自动买内存」右侧空出来。
  const basics = actionsByGroup('basic')
    .filter(a => (a.id !== 'feed' || autoFeedUnlocked()) && (a.id !== 'mem' || autoMemUnlocked())
      && (a.id !== 'snack' || actionAvailable('snack')) && (a.id !== 'snackFeed' || actionAvailable('snackFeed')))
    .map(a => actionCard(a)).join('');
  const actionCards = `${basics}${buildHtml}${techHtml}`;
  const section = renderAssistantSection();
  // v3.12.7 ⑤：助手行（4/7 + 购买）落进面板标题行，卡片区只留动作卡与未绑定提示
  const card = container.parentElement && container.parentElement.classList.contains('ai-card')
    ? container.parentElement : document.getElementById('ai-card');
  const slot = card && card.querySelector('[data-ai-assist-slot]');
  if (slot) slot.innerHTML = section.headHtml;
  // v4.3.2 反馈①：台账文案写进稳定宿主 dataset（head 每次重建，气泡读宿主不被缓存节点失效影响）
  if (card && section.tipText) card.dataset.aiLedgerTip = section.tipText;
  // v4.0.2 反馈⑤：预留线下拉框注入标题行 h3 内的 [data-ai-reserve-slot]（与助手数量同处一行）。
  const rslot = card && card.querySelector('[data-ai-reserve-slot]');
  if (rslot) rslot.innerHTML = section.reserveHtml;
  container.innerHTML = `
    ${(S.tech && S.tech.prophecy && S.prophecyNext) ? `<div style="margin-bottom:8px;padding:8px 10px;border:1px solid var(--purple,#9c27b0);border-radius:6px;background:rgba(156,39,176,.12);font-size:12px;line-height:1.6">🔮 <b>神谕广播</b>：下一个事件将是「${S.prophecyNext.name}」<span style="color:var(--text-2)">——${S.prophecyNext.desc || '效果未知'}</span></div>` : ''}
    <div class="ai-action-grid">${actionCards}</div>
    ${section.stallHtml}`;

  // 点击委托挂在 #ai-card 上（助手行 + 标题行预留线下拉框都在 #ai-card 内，不在 #ai-panel 内，否则收不到事件）
  const delegateHost = card || container;
  if (!delegateHost.dataset.v13Delegated) {
    delegateHost.dataset.v13Delegated = '1';
    delegateHost.addEventListener('click', (e) => {
      const swEl = e.target.closest('[data-ai-switch]');
      if (swEl) {
        // v2.8.21 ③：不再要求 key 预存在 S.ai（旧档无 autoTech 字段 → 点击无效）
        setAiSwitch(swEl.dataset.aiSwitch, !S.ai[swEl.dataset.aiSwitch]);
        renderAiPanel(container);
        return;
      }
      const crewInc = e.target.closest('[data-ai-crew-inc]');
      if (crewInc) {
        // v3.11.3：手动再绑定 1 名助手到该动作（clamp 由 setCrew 处理）
        setCrew(crewInc.dataset.aiCrewInc, crewOf(crewInc.dataset.aiCrewInc) + 1);
        renderAiPanel(container);
        return;
      }
      const crewDec = e.target.closest('[data-ai-crew-dec]');
      if (crewDec) {
        setCrew(crewDec.dataset.aiCrewDec, crewOf(crewDec.dataset.aiCrewDec) - 1);
        renderAiPanel(container);
        return;
      }
      // v4.0.2 反馈⑤：预留线改为 <select>，点击委托不再处理按钮；选中变化走下面的 change 监听
      const selEl = e.target.closest('[data-ai-reserve-sel]');
      if (selEl) { // 点击下拉框本身不立即改值，等 change 事件
        return;
      }
      // v3.12.7 ⑩：面板上的「一键全关」按钮已移除（占编 − 到 0 就是关闭）。
      //   allOffActions() 保留为自动化 / 测试 / 未来快捷入口的单一实现，不再挂 UI。
      // v4.0.9 反馈⑧：「激活自动购建」按钮随激活卡迁至研究点「AI 助手」类目，
      //   面板内不再有该入口（旧 data-ai-build-activate 分支删除）。
      const assistBuy = e.target.closest('[data-assist-buy]');
      if (assistBuy) {
        buyAssistant();
        renderAiPanel(container);
        return;
      }
    });
    // v4.0.2 反馈⑤：预留线下拉框选中变化 → 写回 S.ai.reserve（select 触发 change，而非 click）
    delegateHost.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-ai-reserve-sel]');
      if (sel) {
        S.ai.reserve = Number(sel.value);
        save(S);
        renderAiPanel(container);
      }
    });
  }
}
