// v4.2.0：宗教系统模块（组织时代）——解锁 / 圣印升级 / 圣所产出 / 圣龛 / 面板渲染（八分支已退役，组织身份由编年史战线确立）
import { S, save } from '../state.js';
import { switchHtml, switchSetState } from '../core/uiSwitch.js'; // v4.3.30 反馈①：自动开关统一滑块
import { fmt, echoLv, faithTechMult, researchMult, spendRes, gainRes, buyRes, costMult } from './economy.js';
import { converterEnabled, converterThreadBoost, setConverterEnabled, leaderGlobalMult, threadLevel } from './threadBinding.js'; // v3.3.3 反馈⑦：圣所接入线程绑定（统一开关口径） // v4.3.20 反馈②：圣所关闭线程下岗 // v4.3.25 反馈④：领导全局加成接入 FP
import {
  sealMaxLevel, sealUpgradeCost, TEMPLE, templeCost, templeFaithPerSec,
  religionUnlocked, sealLevel,
  PRAISE, SECRET_SANCTUMS, transcendLevel, secretSanctumLv, secretSanctumCost, secretSanctumFactor,
  secretSanctumMax, secretSanctumMaxed,
  praiseRate, faithCap, faithCapNextDelta, devotionMult, transcendCost, vaultLvFor
} from '../data/religions.js';
import { UPGRADES } from '../data/upgrades.js'; // v3.12.18 反馈②：圣龛卡定价参数（提示用）
import { bulkGeomCost } from '../core/pricing.js'; // v3.12.18 反馈②：与商店同源的逐级定价原语
import { policyMult } from '../data/policies.js';
import { dirty } from '../core/runtime.js'; // v3.5.0：FP 越界钳回后需要立刻重渲染面板
import { ledgerTake, ledgerPeek } from '../core/flowEngine.js'; // 帧末统一结算连续 EP 消耗，避免与同帧产出错序
import { gateOpen, chapterAtLeast, SUB_CHAPTERS, chapterNumOf } from '../core/chapterGates.js'; // v4.2.0：宗教绑章节门禁（v4.3.36 起第 3 章）；v3.15.0：战线拍章节门
import { accessCheck, accessReason } from '../core/access.js'; // v2.3.0：宗教唤醒权限走访问层（章节 + 粮仓 + RP）
import { FP_BALANCE } from '../data/balance.js'; // v3.12.18：初誓赠礼数值真源
import {
  setChronNotify, ensureChron, stepChronicle, stepDuty,
  buyRelicPage, advanceStep, syncSealed, SYNC_COST,
  dutyPool, orgSlots, recruitPilgrim, pilgrimCost,
  orgLineOf, buyBuilding, upgradeOrg, feedChips, stepBuildings, stepRivalry, duelRivalry,
  ensureBuildings, dutyDays, relicDiscount, loyaltyOf, loyaltyPerSecOf,
  unityOf, chipsOf, rallyChipsOf, chipMult,
  buyCoreBuilding, splitLine, npcOf, chosenOrgOfLine, orgChosen, orgActive,
  WORLD_PRODUCERS, worldUnlocked, worldCost, worldRate, buyWorldProducer, stepWorld,
  recapCost, recapEra, recapThreadGate, campaignStepCost
} from './faithChronicle.js'; // v3.15.0 编年史 + v4.4.0 P2~P4 宗教线程/建筑组织对抗/大世界产线+回忆
import { FAITH_LINES, FAITH_ORGS, pageState, chainComplete, DUTY, dutyTierOf } from '../data/faithCampaigns.js';
import { timedPct, timedRemainDays, timedDone, startTimed, fmtRemainDays, gdBar } from '../core/timed.js'; // v5.2.0：游戏天任务进度条 // v5.2.5：宗教施工同源单一计时 // v3.15.0：编年史纯状态机（零副作用）
import { gameNow, MS_PER_DAY } from '../core/time.js'; // v5.2.5：旧队列 → 单项工地的剩余天数折算
import { BUILDINGS, buildingCost, buildingDays, ORG_UPG, RIVALRY, CORE_BUILDINGS, coreBuildingCost, coreBuildingDays, coreBuildingsByLine, coreBuildingUnlocked, splitChapterOf, coreTraitMult, orgsOfLine, coreRelicDiscount, coreLoyalBonus, CORE_SLOT_NAMES, ORG_TRAIT_NAMES, traitBlessLabel } from '../data/faithBuildings.js'; // v4.4.0 P3：发源地建筑；v4.8.7：通用建筑；v5.2.21：路线祝祷可读说明
import { moodMultFor } from '../data/threads.js'; // v4.6.65：宗室线程卡心境口径
import { tickShapes } from './shapes.js'; // v4.1.0：异形（组织常驻）维持节拍
import { purchaseDays } from '../core/purchaseQueue.js'; // v5.2.5：只保留「单价 → 工期」的纯公式，宗教不再排队

let logFn = null;
let toastFn = null;
export function setReligionLogFn(fn) { logFn = fn; }
export function setReligionToastFn(fn) { toastFn = fn; }
function rlog(msg, cls) { if (logFn) logFn(`[宗教] ${msg}`, cls); }

// v3.15.0：斋志/战线的日志与 toast 走宗教面板同一出口（faithChronicle 反向 import 本模块会成环，故注入）。
// 注意：不能在模块体直接调 setChronNotify——economy.js 反向 import 本模块（faithDrainPerSec），
// 形成既存循环；模块体执行时 faithChronicle 可能尚未初始化（TDZ）。改为惰性注入：首次 tick/渲染时装。
let _chronNotifyInstalled = false;
function ensureChronNotify() {
  if (_chronNotifyInstalled) return;
  _chronNotifyInstalled = true;
  setChronNotify((msg, cls, toastText) => { if (msg) rlog(msg, cls); if (toastText && toastFn) toastFn(toastText); });
}

// v2.8.2 解锁前提（反馈：宗教解锁过于简单——超长线功能，需中后期资源积累）：
//   ① 存储节点 ≥3 级（仓库扩建三阶，前期无法达成）
//   ② EP 库存 ≥ 存储上限 80%（深度囤积，不能只囤半仓）
//   ③ RP 已觉醒（首次溢出过——已触及效能外溢，进入研究阶段）
// v2.8.7：解锁前置条件保留（存储≥3 + RP 觉醒），但「唤醒信仰」需消耗 EP（当前上限的 20%），而非达标自动解锁
// v4.2.0：超验/隐密圣学绑第 6 章「神格」（赞颂→虔诚→超验→成神；消耗 FP/虔诚不抢 EP 出口）。
//   老玩家 S.chapter 已过 6 章恒放行；宗教本体（唤醒/圣所/分支）不受此限，第 3 章起完整可用。
export function transcendUnlocked() { return chapterAtLeast(SUB_CHAPTERS.transcend, S); }

/** 是否至少有一条战线已满足对决条件（第 6 章 + 线开放/组织齐备 + 非冷静期 + 对抗值达标）。
 *  供顶栏「宗教」大模块感叹号使用；不产生任何副作用。 */
export function religionRivalryReady(st = S) {
  if (chapterNumOf(st) < 6) return false;
  const chron = st.religion && st.religion.chron;
  const lines = chron && chron.lines;
  if (!lines) return false;
  const days = dutyDays(st);
  for (const def of FAITH_LINES) {
    const line = lines[def.id];
    if (!line) continue;
    if (!line.splitOrg && orgsOfLine(def.id).length < 2) continue;
    const r = (st.religion.rivalry && st.religion.rivalry[def.id]) || { diff: 0 };
    if (r.duel) continue;
    if ((r.coolUntil || 0) > days) continue;
    if (Math.abs(r.diff || 0) >= RIVALRY.threshold) return true;
  }
  return false;
}

export function canUnlockReligion() {
  // v4.2.0 章节门禁：宗教绑「矩阵」章（v4.3.36 起第 3 章——星图/信仰/政策同章接入）。
  //   老玩家 S.chapter 已过 3 章则恒放行（跨转生不回退），零回退。
  // v2.3.0：章节 + 备用粮仓≥3（旧档兼容存储节点≥3）+ RP 觉醒三条件收敛到 access 的 'religion.unlock'，
  //   面板可见性、购买按钮、console 直调共用同一出口。
  return accessCheck('religion.unlock', S).ok;
}

export function religionWakeCost() {
  return 120000; // v2.8.30：唤醒价格大幅上涨（50K→200K，固定值）；v4.8.10 反馈⑥：EP 获取削减后回落至 12 万
}

// ===== v5.2.5（用户 12-12）：宗教不再排队——一处工地 + 进度条 =====
// 语义沿用 5.3（付资源立刻扣、完工才生效），但对外不再是「建造队列」：同一时间只有一件在施工，
// 面板直接给星际探索同款进度条 + 「剩余 X 天」按钮。计时统一走 core/timed.js
// （S.gameMs 游戏时钟，暂停/离线冻结），与残页寻访、遗物升级、裂隙强化同源。
export function religionWork() {
  const w = S.religion && S.religion.work;
  return w && w.durDays > 0 ? w : null;
}
/** 是否有工地在施工；给 action/id 时判断「是不是这一项在施工」。 */
export function religionBusy(action = null, id = null) {
  const w = religionWork();
  if (!w) return false;
  if (!action) return true;
  if (w.action !== action) return false;
  return id === null || (w.id || null) === id;
}
/** 施工中那一行的进度条（非本行返回空串）。条内不带文字——剩余天数交给按钮。 */
export function religionWorkBar(action, id = null) {
  if (!religionBusy(action, id)) return '';
  const w = religionWork();
  return gdBar(timedPct(w, S), '', 'gd-bar-row', `data-rel-work-bar="${action}${id ? ':' + id : ''}"`);
}
/** 施工中那一行的按钮文案；其余行原样返回 fallback。 */
export function religionWorkLabel(action, id = null, fallback = '') {
  if (!religionBusy(action, id)) return fallback;
  return `剩余 ${fmtRemainDays(timedRemainDays(religionWork(), S))}`;
}
function startReligionWork(action, { cost = null, days, payload = {} } = {}) {
  if (!S.religion) S.religion = {};
  if (religionWork()) return { ok: false, reason: '另一处仍在施工' };
  const rec = startTimed(S, days);
  if (!rec) return { ok: false, reason: '工期配置异常' };
  S.religion.work = { action, id: payload.id || null, ...rec };
  save(S);
  return { ok: true, queued: true, days: rec.durDays, cost };
}

/** 旧 5.3 队列（S._purchaseQueues.religion）→ 单项工地。剩余天数按已推进量反推起点，不白送进度。 */
export function migrateReligionWork(st = S) {
  const q = st._purchaseQueues && st._purchaseQueues.religion;
  const items = q && Array.isArray(q.items) ? q.items : null;
  if (!items || !items.length) return false;
  if (!st.religion) st.religion = {};
  if (!st.religion.work) {
    const it = items[0] || {};
    const p = it.payload || {};
    const durDays = Math.max(0.1, Number(it.days) || 0.5);
    const elapsed = Math.max(0, durDays - (Number(it.remaining) || 0));
    st.religion.work = {
      action: p.action || 'unlock',
      id: p.id || null,
      startMs: gameNow(st) - elapsed * MS_PER_DAY,
      durDays,
    };
  }
  items.length = 0; // 队列随本次改版彻底退役（宗教是唯一使用者）
  return true;
}

function applyReligionPurchase(action, id) {
  if (!S.religion) S.religion = {};
  const rel = S.religion;
  switch (action) {
    case 'unlock':
      rel.unlocked = true;
      if (S.resDiscovered) S.resDiscovered.faith = true;
      S.faith = Math.max(S.faith || 0, faithCap());
      if (toastFn) toastFn(`🙏 信仰觉醒：宗教系统已解锁，初誓赠礼 +${fmt(FP_BALANCE.vowGrant)} FP`);
      break;
    case 'seal':
      rel.seal = (rel.seal || 0) + 1;
      break;
    case 'vault':
      S.upgrades = S.upgrades || {};
      S.upgrades.faith_vault = (S.upgrades.faith_vault || 0) + 1;
      break;
    case 'temple':
      rel.temple = (rel.temple || 0) + 1;
      break;
    case 'sanctum':
      if (id) {
        if (secretSanctumMaxed(id)) break;
        S.secretSanctums = S.secretSanctums || {};
        S.secretSanctums[id] = (S.secretSanctums[id] || 0) + 1;
      }
      break;
    default:
      return false;
  }
  return true;
}

/** 帧推进：到点结算（唤醒在宗教尚未解锁时也要能完工，故调用点在解锁早退之前）。 */
export function stepReligionWork(st = S) {
  const w = st.religion && st.religion.work;
  if (!w) return false;
  if (!timedDone(w, st)) return false;
  const { action, id } = w;
  st.religion.work = null;
  applyReligionPurchase(action, id);
  save(st);
  dirty.religion = true; dirty.top = true;
  return true;
}

export function unlockReligion() {
  if (religionUnlocked()) return { ok: false, reason: '已解锁' };
  if (!canUnlockReligion()) return { ok: false, reason: accessReason('religion.unlock', S) };
  // v2.8.30 ⑦：唤醒消耗大量 EP（v3.4.9 起为固定 20 万，与 cap 脱钩——旧注释「存储上限 50%」已不成立）
  const cost = religionWakeCost();
  if ((S.ep || 0) < cost) return { ok: false, reason: `EP 不足：唤醒需 ${fmt(cost)} EP` };
  S.ep -= cost;
  // 5.3：唤醒是建造项，需 0.5 游戏天；完成时才发放初誓赠礼并开放面板（v5.2.5：单项工地 + 进度条）
  const q = startReligionWork('unlock', { cost, days: 0.5 });
  if (!q.ok) { S.ep += cost; return q; }
  return q;
}

// v4.2.0 组织时代：selectBranch 已随八分支退役删除——唤醒即入组织时代。

// 圣印升级（消耗信仰；等级上限随进度解锁）——5.3：入队扣 FP，完成时 +1 级
export function upgradeSeal() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const lv = sealLevel();
  if (lv >= sealMaxLevel()) return { ok: false, reason: `圣印已达当前进度上限（Lv.${sealMaxLevel()}，解锁更多资源点可提升）` };
  const cost = sealUpgradeCost(lv);
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  if (religionWork()) return { ok: false, reason: '另一处仍在施工' };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  const q = startReligionWork('seal', { cost, days: purchaseDays({ baseDays: 0.2, growth: 1.15, level: lv }) });
  if (!q.ok) { S.faith += cost; return q; }
  return q;
}

// v4.2.0 组织时代：圣龛（FP 容量）购买入口自商店收拢——定价与商店同源（bulkGeomCost + costMult）。
export function faithVaultNextCost() {
  const card = UPGRADES.find(u => u.id === 'faith_vault');
  if (!card) return Infinity;
  const lv = (S.upgrades && S.upgrades.faith_vault) || 0;
  return bulkGeomCost({ base: card.base, growth: card.growth, owned: lv, qty: 1, mult: costMult(S) });
}
export function buyFaithVault() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const cost = faithVaultNextCost();
  if (!isFinite(cost)) return { ok: false, reason: '圣龛定义缺失' };
  if ((S.ep || 0) < cost) return { ok: false, reason: `EP 不足（需 ${fmt(cost)}）` };
  if (religionWork()) return { ok: false, reason: '另一处仍在施工' };
  S.ep -= cost;
  const q = startReligionWork('vault', { cost, days: 0.3 });
  if (!q.ok) { S.ep += cost; return q; }
  return q;
}

// 圣所购买（EP 建筑，信仰产出）——5.3：入队扣 EP，完成时 +1 级
export function buyTemple() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const lv = (S.religion && S.religion.temple) || 0;
  // v3.4.7 反馈③：圣所不设等级上限（cost ×1.35/级 + 单位 EP 消耗随级递增，天然限速）
  const cost = templeCost();
  if (S.ep < cost) return { ok: false, reason: `EP 不足（需 ${fmt(cost)}）` };
  if (religionWork()) return { ok: false, reason: '另一处仍在施工' };
  S.ep -= cost;
  const q = startReligionWork('temple', { cost, days: purchaseDays({ baseDays: 0.5, growth: 1.08, level: lv }) });
  if (!q.ok) { S.ep += cost; return q; }
  return q;
}

// v3.0.1：圣所关闭/重启开关——关闭时停止信仰产出（不消耗 EP），但每次关闭损失信仰 30% + 虔诚 15%（冷启动代价）
// 重启无代价（仅恢复产出）。设计目的：圣所产信仰时持续烧 EP，玩家可临时关闭省 EP，但关闭有代价防滥用
export function toggleTemple() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const lv = (S.religion && S.religion.temple) || 0;
  if (lv < 1) return { ok: false, reason: '需先建造圣所' };
  const off = !!(S.religion && S.religion.templeOff);
  if (!off) {
    // 关闭：损失信仰 30%（至少 1 若有信仰）+ 虔诚 15%（至少 1 若有虔诚）
    const faithLoss = Math.max(0, Math.floor((S.faith || 0) * 0.30));
    const devLoss = Math.max(0, Math.floor((S.devotion || 0) * 0.15));
    S.faith = Math.max(0, (S.faith || 0) - faithLoss);
    S.devotion = Math.max(0, (S.devotion || 0) - devLoss);
    S.religion.templeOff = true;
    // v4.3.20 反馈②：关闭圣所 → 信仰岗位线程下岗（与快捷开关/其他岗位同口径）
    // v4.3.21 反馈⑤：下岗不再打日志（快捷开关类操作全部静默）
    setConverterEnabled('temple', false);
    save(S);
    const parts = [];
    if (faithLoss > 0) parts.push(`-${faithLoss.toFixed(2)} FP`);
    if (devLoss > 0) parts.push(`-${devLoss} 虔诚`);
    if (toastFn) toastFn(`圣所已关闭${parts.length ? '（损失 ' + parts.join('，') + '）' : ''}`);
  } else {
    // 重启：无代价，恢复产出；v3.0.2：清除自动暂停标记
    // v5.2.11（12-13 ch6 实锤）：必须走 setConverterEnabled(true) 而不是只手写 templeOff=false。
    //   关→攒够→再开 是玩家预期的回路，但 converterEnabled('temple') 的第一行是
    //   `if (st.converterOn[temple] === false) return false` —— 关闭时写进 converterOn 的 false
    //   没人清除，重启后圣所表面「运行中」、tickReligion 却因闸门 false 直接 early-return，
    //   信仰永久不涨（实测 ch6 晋升内关一次后 faith 钉死 204、整章不推进）。
    //   单入口双写：templeOff 与 converterOn.temple 永远同源。
    setConverterEnabled('temple', true);
    S.religion._templeAutoPaused = false;
    S._templeEpShortSec = 0;
    save(S);
    if (toastFn) toastFn('圣所已重启');
  }
  return { ok: true };
}

// v4.2.0 组织时代：神谕塔/圣战军已退役（功能并入 P3 对抗 / P4 产线）。

// ===== v2.8.6 B1a：赞颂 / 超验 / 隐密圣学（KG 四层转化链） =====
// 赞颂：任意非零信仰 → 消耗全部信仰 → 虔诚 += ⌊信仰 × 转化率⌋（跨周期保留）
export function praiseSun() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  if (!transcendUnlocked()) return { ok: false, reason: `赞颂与超验需推进至第 ${SUB_CHAPTERS.transcend} 章解锁` }; // v2.3.0：章号取门禁表，不再写死
  const f = S.faith || 0;
  if (f <= 0) return { ok: false, reason: '当前没有可赞颂的 FP' };
  const mult = praiseRate() * policyMult('devotion');
  const gain = Math.floor(f * mult); // v2.8.6 B2a：牺牲——虔诚获取 ×1.5
  if (gain <= 0) return { ok: false, reason: `当前 FP 不足以转化 1 虔诚（至少需要 ${Math.ceil(1 / mult)} FP）` };
  S.devotion = (S.devotion || 0) + gain;
  S.faith = 0;
  save(S);
  if (toastFn) toastFn(`🙏 赞颂完成：+${gain} 虔诚（累计 ${S.devotion}）`);
  return { ok: true, gain };
}
// 超验：消耗虔诚提升层级（成本 100×2.2^层级；提升赞颂转化率 + 解锁隐密圣学）
export function transcendNow() {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  if (!transcendUnlocked()) return { ok: false, reason: `超验需推进至第 ${SUB_CHAPTERS.transcend} 章解锁` };
  const cost = transcendCost();
  if ((S.devotion || 0) < cost) return { ok: false, reason: `虔诚不足（需 ${cost}，当前 ${S.devotion || 0}）` };
  S.devotion -= cost;
  S.transcend = (S.transcend || 0) + 1;
  save(S);
  if (toastFn) toastFn(`🌌 超验 Lv.${S.transcend}：赞颂转化率 ×${praiseRate().toFixed(2)}`);
  return { ok: true, level: S.transcend };
}
// 隐密圣学：FP + 虔诚门槛（跨周期保留；5.3：不再消耗深渊余烬）
export function buySecretSanctum(id) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  if (!transcendUnlocked()) return { ok: false, reason: `隐密圣学需推进至第 ${SUB_CHAPTERS.transcend} 章解锁` };
  const d = SECRET_SANCTUMS.find(x => x.id === id);
  if (!d) return { ok: false, reason: '未知圣学' };
  if (secretSanctumMaxed(id)) return { ok: false, reason: `已达上限（${secretSanctumMax(id)} 座）` };
  if (transcendLevel() < d.needTranscend) return { ok: false, reason: `需超验 Lv.${d.needTranscend}` };
  const cost = secretSanctumCost(id);
  if ((S.devotion || 0) < d.devGate) return { ok: false, reason: `需虔诚 ≥${d.devGate}（当前 ${S.devotion || 0}）` };
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  if (religionWork()) return { ok: false, reason: '另一处仍在施工' };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  const q = startReligionWork('sanctum', { cost, days: 0.5, payload: { id } });
  if (!q.ok) { S.faith += cost; return q; }
  return q;
}

// 每帧信仰产出（圣所确定性产出；神龛/万神殿/远征/晋升为既有源，不重复处理）
// v2.8.30 ③：信仰生产每秒 EP 消耗（与 tickReligion 同口径，供消耗悬浮/禁购检查）
// v4.8.14（用户 12-07）：圣所 EP 消耗改为指数递增——单位 FP 的 EP 价格 = 基准 ×1.18^(Lv-1)，
// 等级越高 EP/FP 比值涨得越快（FP 本身仍随等级线性增长），把成本从购买侧转到持续消耗侧。
export function templeEpPerUnit() {
  const lv = (S.religion && S.religion.temple) || 0;
  const g = TEMPLE.epPerUnitGrowth; // v4.8.14：0.18 为指数基数（旧 0.25 线性）
  return TEMPLE.faithEpPerUnit * Math.pow(1 + g, Math.max(0, lv - 1));
}
export function faithDrainPerSec() {
  if (!religionUnlocked()) return 0;
  const r = templeFaithPerSec();
  if (r <= 0) return 0;
  let mult = faithTechMult() * (1 + 0.5 * (echoLv('echo_faith') || 0));
  mult *= policyMult('faith');
  mult *= secretSanctumFactor('star_hall');
  return r * mult * templeEpPerUnit();
}
// v4.6.23 反馈：圣所头部「下一级 +0.010 FP/s · -2.70K EP」写的是名义值 + 「单位 FP 的 EP 系数」，
//   与总计行的乘区后实际值（+0.020 FP/s · -70 EP/s）对不上——用户看不出两者关系。
//   这里导出「下一级的真实边际」：临时置 Lv+1 直接读 templeFaithPerSec/faithDrainPerSec 的
//   前后差值（纯读函数、同步还原、无副作用）。注意 EP 消耗的单位 FP 系数随级递增，买一级
//   连既有产出的单位消耗都会上涨，所以「消耗将 +X」必须取前后总消耗之差，不能拿增量近似。
export function templeMarginalNext() {
  const rel = S.religion;
  if (!rel || rel.templeOff) return { fp: 0, ep: 0 };
  const savedLv = rel.temple || 0;
  const fpNow = templeFaithPerSec();
  const dNow = savedLv > 0 ? faithDrainPerSec() : 0;
  rel.temple = savedLv + 1;
  const fpAfter = templeFaithPerSec();
  const dAfter = faithDrainPerSec();
  rel.temple = savedLv;
  return { fp: fpAfter - fpNow, ep: dAfter - dNow };
}
// v5.2.11（12-13 ch6 实锤）：给定等级「假设开着」时的实付 EP 消耗（纯读探针，同步还原）。
//   为什么需要它：faithDrainPerSec() 在 templeOff 时恒返回 0（templeFaithPerSec 首行早退），
//   于是「EP 够就升圣所」的判定在**关态下永远为真**——ch6 实测被升到 Lv8（≈5.3K EP/s），
//   一开就欠供、一关就停滞，整章信仰产不出来。真人看的是「开起来养不养得起」，不是「现在是关的所以免费」。
export function templeDrainAtLevel(lv) {
  const rel = S.religion;
  if (!rel || !(lv > 0) || !religionUnlocked()) return 0;
  const savedLv = rel.temple || 0;
  const savedOff = !!rel.templeOff;
  rel.temple = lv;
  rel.templeOff = false;
  const d = faithDrainPerSec();
  rel.temple = savedLv;
  rel.templeOff = savedOff;
  return d;
}
// v3.0.2：自动暂停统一口径（与探采同）——EP 不足持续 AUTO_PAUSE_GRACE 秒才暂停；暂停后不自动恢复（需手动重启）
const AUTO_PAUSE_GRACE = 5; // 秒
export function tickReligion(dt) {
  // v3.5.0 ②：FP 上限搬到「圣龛」后，旧档（上限曾随圣所涨）可能超过新上限——
  //   钳回放在暂停/解锁判定之前，保证任何状态下「余额 ≤ 上限」这个不变量都成立
  const capNow = faithCap();
  if ((S.faith || 0) > capNow) {
    S.faith = capNow;
    dirty.top = true; dirty.religion = true; // 面板/顶栏必须跟着刷新，否则会停在旧的越界数值上
  }
  if (S.paused) return; // v2.6.5 ④：暂停期间信仰不产出，恢复结算时按同口径离线结算
  // v5.2.5：施工到点结算——放在「宗教未解锁」早退之前，唤醒那 0.5 天才能走完。
  //   计时读 gameNow（S.gameMs），暂停/离线自然冻结，所以放在 paused 之后也不影响口径。
  migrateReligionWork();
  stepReligionWork();
  if (!religionUnlocked()) return;
  ensureChronNotify(); // v3.15.0：编年史日志/toast 注入（惰性，规避模块循环 TDZ）
  stepChronicle(dt); // v3.15.0：斋志编年史（在线游戏天节拍钟；paused 已排除、后台 dt 钳 10s 天然排除挂起；
                     // 挂在圣所开关/满仓早退之前——节拍钟是「在线时间」，不随圣所停产停走）
  tickShapes(dt); // v5.x：异形口粮维持（与异兽共享口粮；断粮果腹归零休眠，补粮自动恢复）
  stepDuty(dt); // v4.4.0 P2：宗教线程驻扎（EP→FP 占用型；同在线口径，不随圣所开关停走）
  stepBuildings(dt); // v4.4.0 P3：建筑/组织升级完工（在线游戏天节拍钟）
  stepRivalry(dt); // v4.4.0 P3：线内对抗差值累计与对决（ch6 起）
  stepWorld(dt); // v4.4.0 P4：大世界 FP 产线（独立于圣所转化器——不耗 EP、不受圣所开关影响）
  S._templeStalled = false; // v4.6.52：每帧重置，仅 EP 欠供分支置 true（资源气泡定性标注用）
  const r = templeFaithPerSec();
  if (r > 0) {
    // v3.0.1：圣所关闭（手动/自动）——停止产出与 EP 消耗
    // v3.3.3 反馈⑦：开关统一口径 converterEnabled('temple')（快捷开关/班组绑定同源）
    if (!converterEnabled('temple')) { S._templeEpShortSec = 0; return; }
    let mult = faithTechMult() * (1 + 0.5 * (echoLv('echo_faith') || 0)); // v2.7.3 ⑤：回响·信仰共鸣 + v2.8.4 神启之光
    mult *= policyMult('faith'); // v2.8.6 B2a：信仰政策（苦行/虚无/实证/富足）
    mult *= secretSanctumFactor('star_hall'); // v2.8.6 B1a：星辰回廊——信仰产出 +10%/座
    mult *= researchMult('faith'); // v3.4.2：信徒训导（RP）——信仰产出 +12%/级
    // v4.3.25 反馈④：领导全局加成同样作用于圣所 FP 产出（消耗侧不乘，只放大产出）
    mult *= leaderGlobalMult();
    const boost = converterThreadBoost('temple'); // v3.3.3 反馈⑦：绑定线程参与圣所生产（祭司匹配岗位加成更高，增产出不增耗）
    // v3.3.9 反馈⑦：信仰满仓即停——不产出也不消耗 EP（开关保持开启，赞颂腾空后自动恢复）
    if ((S.faith || 0) >= faithCap() - 1e-9) { S._templeEpShortSec = 0; return; }
    // v2.8.30 ②：信仰生产消耗 EP（参考 DM 采集）// v3.3.3 反馈⑥：单位 EP 随圣所等级递增
    const epUse = r * dt * mult * templeEpPerUnit();
    // 与工资/探采相同，消费走帧内流水并允许同帧产出抵扣，避免先扣余额导致假性归零。
    const epNow = (S.ep || 0) + ledgerPeek('ep');
    if (epNow >= epUse) {
      ledgerTake('ep', epUse);
      const _bf = S.faith || 0;
      S.faith = Math.min(faithCap(), (S.faith || 0) + r * dt * mult * boost);
      gainRes('fp', Math.max(0, S.faith - _bf));
      S._templeEpShortSec = 0; // v3.0.2：EP 充足，重置缓冲计时器
      if (S.religion._templeEpNotice) S.religion._templeEpNotice = false; // v3.3.9：恢复后可再次提示
    } else {
      // v4.6.52 反馈①：欠供语义——EP 不足整轮消耗时停产，剩余 EP 照常被需求吸收（扣到 0）；
      //   不再「分文不扣」：欠供判定为纯速率比较（需求 > 供给且 EP≈0），状态钉死无横跳，
      //   EP 回升超过需求后自动恢复（开关状态不变，不自动关闭）。
      const absorbed = Math.max(0, Math.min(epNow, epUse));
      if (absorbed > 1e-12) ledgerTake('ep', absorbed);
      S._templeStalled = true;
      S._templeEpShortSec = (S._templeEpShortSec || 0) + dt;
      if (S._templeEpShortSec >= AUTO_PAUSE_GRACE && !S.religion._templeEpNotice) {
        S.religion._templeEpNotice = true;
        rlog(`圣所暂停产出：EP 不足——EP 回升后自动恢复`, 'warn');
        if (toastFn) toastFn('圣所：EP 不足，信仰停产（EP 回升后自动恢复）');
      }
    }
  }
}

// ========== 面板 ==========
// v3.12.18 反馈②：容量门透明化——容量装不下价格时，行内追加「差 X 容量（圣龛 Lv.N · Y EP）」。
// 纯数字提示、无任何机制散文；容量/卡价只在购买后变化，而相关购买回调都会立即重渲染本面板，提示不会陈旧。
// 导出仅供单测（tests/v31218-religion-cap.test.mjs）。
export function capHint(cost) {
  if (cost === null || cost === undefined) return '';
  if (!(S.religion && S.religion.unlocked)) return ''; // 唤醒前不存在这些购买行（防御口径，不发赠礼也不提示）
  const cap = faithCap();
  if (cap >= cost) return '';
  const n = vaultLvFor(cost);
  if (n === null) return '';
  const cur = (S.upgrades && S.upgrades.faith_vault) || 0;
  if (n <= cur) return ` · 差 ${fmt(cost - cap)} 容量`;
  const card = UPGRADES.find(u => u.id === 'faith_vault');
  const price = bulkGeomCost({ base: card.base, growth: card.growth, owned: n - 1, qty: 1, mult: costMult(S) });
  return ` · 差 ${fmt(cost - cap)} 容量（圣龛 Lv.${n} · ${fmt(price)} EP）`;
}

// v2.8.26 ④：宗教面板按钮可购判定每秒同步（信仰/EP/虔诚/余烬变化即时灰显/点亮）——此前仅渲染时判定
/** v5.2.5：宗教施工条原地刷新（纯 width/textContent，不动 DOM 结构，不吞点击）。
 *  ① 购买类工地读 core/timed（游戏时钟）；② 建筑/组织升级读在线节拍钟 dutyDays，
 *  百分比由渲染时写进 data-rel-site-start / data-rel-site-total，这里只做纯计算。 */
function refreshReligionWorkBars(work = religionWork()) {
  if (typeof document === 'undefined') return;
  if (work) {
    const pct = timedPct(work, S);
    const etaText = `剩余 ${fmtRemainDays(timedRemainDays(work, S))}`;
    for (const bar of document.querySelectorAll('[data-rel-work-bar]')) {
      const i = bar.querySelector('i');
      if (i) i.style.width = `${pct.toFixed(1)}%`;
      bar.setAttribute('aria-valuenow', pct.toFixed(1));
    }
    for (const eta of document.querySelectorAll('[data-rel-work-eta]')) eta.textContent = etaText;
  }
  const days = dutyDays();
  for (const bar of document.querySelectorAll('[data-rel-site-bar]')) {
    const start = Number(bar.dataset.relSiteStart) || 0;
    const total = Number(bar.dataset.relSiteTotal) || 0;
    const p = total > 0 ? Math.min(100, Math.max(0, ((days - start) / total) * 100)) : 0;
    const i = bar.querySelector('i');
    if (i) i.style.width = `${p.toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', p.toFixed(1));
  }
  for (const eta of document.querySelectorAll('[data-rel-site-eta]')) {
    const start = Number(eta.dataset.relSiteStart) || 0;
    const total = Number(eta.dataset.relSiteTotal) || 0;
    eta.textContent = `剩余 ${fmtRemainDays(Math.max(0, total - (days - start)))}`;
  }
}

// v5.6：宗室所有按钮/摘要/进度条共用的原地刷新入口。
//   点击动作不再整块 renderReligionPanel（那会把所有按钮一起换掉造成闪烁），
//   招募/扩充/供奉/对决/运行开关统一由这里按当前状态回写。
export function refreshReligionDuty() {
  if (typeof document === 'undefined' || !religionUnlocked()) return;
  const duty = S.religion && S.religion.duty;
  if (!duty) return;
  const setD = (b, x) => { if (b) { b.disabled = x; b.classList.toggle('disabled', x); } };
  const pool = dutyPool();
  const daysNow = dutyDays();
  for (const row of document.querySelectorAll('[data-org-row]')) {
    const orgId = row.dataset.orgRow;
    const o = (S.religion.orgs && S.religion.orgs[orgId]) || { lv: 0, startedAt: null };
    const live = orgActive(orgId);
    const off = !!(duty.off && duty.off[orgId]);
    const n = pool.filter(c => c.org === orgId).length;
    const slots = orgSlots(orgId);
    const loy = loyaltyOf(orgId);
    const loyInt = Math.floor(loy);
    const chipsNow = chipsOf(orgId);
    const upgDef = ORG_UPG[o.lv];
    const building = o.startedAt !== null;

    const loyEl = document.querySelector(`[data-org-loyal="${orgId}"]`);
    if (loyEl && loyEl.textContent !== String(loyInt)) loyEl.textContent = String(loyInt);
    const chipEl = document.querySelector(`[data-org-chips="${orgId}"]`);
    const chipTxt = chipsNow.toFixed(2);
    if (chipEl && chipEl.textContent !== chipTxt) chipEl.textContent = chipTxt;

    const info = row.querySelector('[data-org-info]');
    const infoSig = `${n}/${slots}|${o.lv}`;
    if (info && info.dataset.sig !== infoSig) {
      info.dataset.sig = infoSig;
      info.innerHTML = `<div style="font-size:12px;color:var(--text-2)">编制 <b>${n}/${slots}</b> · 堂口 Lv.${o.lv}</div>`;
    }

    // 扩充按钮 + 整肃中状态/进度条
    const upgBtn = row.querySelector('[data-org-upg]');
    if (upgBtn) {
      const upgLabel = building ? '扩充（整肃中）'
        : upgDef ? `扩充（需 ${upgDef.needDuty} 线程 · ${upgDef.days} 天）`
        : '扩充（已满级）';
      const nextUpg = upgDef ? `堂口 ${o.lv}→${upgDef.lv}` : '已是最高堂口';
      if (upgBtn.textContent !== upgLabel) upgBtn.textContent = upgLabel;
      upgBtn.title = live ? `${nextUpg} · 效率+10%/级 · 寻访折扣-5%/级 · 筹码+25%/级` : '发源地尚未落成';
      setD(upgBtn, !live || building || !upgDef || n < upgDef.needDuty);
    }
    const status = row.querySelector('[data-org-upg-status]');
    if (status) {
      status.style.display = building ? '' : 'none';
      const eta = status.querySelector('[data-rel-site-eta]');
      if (eta && upgDef) {
        eta.dataset.relSiteStart = String(building ? o.startedAt : 0);
        eta.dataset.relSiteTotal = String(upgDef.days);
      }
    }
    const bar = row.querySelector('[data-rel-site-bar]');
    if (bar) {
      bar.style.display = building ? '' : 'none';
      bar.dataset.relSiteStart = String(building ? o.startedAt : 0);
      bar.dataset.relSiteTotal = String(building && upgDef ? upgDef.days : 0);
    }

    // 运行开关
    const tog = row.querySelector('[data-org-toggle]');
    if (tog) {
      tog.disabled = !live;
      switchSetState(tog, !off && live, live ? (off ? '已停用' : '运行中') : '未落成',
        live ? (off ? '已停用：不耗 FP、不产忠诚度；点击启用' : '运行中：消耗 FP、产忠诚度；点击停用') : '发源地未落成：先营建发源地');
    }
    // 供奉
    const feed = row.querySelector('[data-org-feed]');
    if (feed) {
      setD(feed, !live || loy < 1);
      feed.title = `供奉全部 ${loyInt} 忠诚 → +${(loyInt * chipMult(orgId) / RIVALRY.loyaltyPerChip).toFixed(2)} 对抗值（一次性供完）`;
    }
    // 招募（槽位/供能/冷静期/FP 同一口径）
    const recruit = row.querySelector('[data-duty-recruit]');
    const cost = pilgrimCost(orgId);
    const coolLeft = Math.max(0, Math.ceil((o._coolUntil || 0) - daysNow));
    if (recruit) {
      const recLabel = `招募 · ${cost} FP`;
      if (recruit.textContent !== recLabel) recruit.textContent = recLabel;
      recruit.title = coolLeft > 0 ? `冷静期 · 剩余 ${coolLeft} 天` : `招募一名宗室线程（${cost} FP）`;
      setD(recruit, !(!off && n < slots && live && duty.state !== 'dead' && coolLeft === 0 && (S.faith || 0) >= cost));
    }
    const cool = row.querySelector('[data-org-cool]');
    if (cool) {
      cool.style.display = coolLeft > 0 ? '' : 'none';
      const coolTxt = coolLeft > 0 ? `冷静期 · 剩余 ${coolLeft} 天` : '';
      if (cool.textContent !== coolTxt) cool.textContent = coolTxt;
    }
  }
  // 对抗区：按钮态、最近结果、胜场与声势
  for (const wrap of document.querySelectorAll('[data-religion-rival]')) {
    const lineId = wrap.dataset.religionRival;
    const mode = wrap.dataset.rivalMode;
    const r = (S.religion.rivalry || {})[lineId] || { diff: 0 };
    const d = Math.abs(r.diff || 0);
    const duelLeft = r.duel ? Math.max(0, Math.ceil((r.duel.endDay || 0) - daysNow)) : 0;
    const coolLeft = Math.max(0, Math.ceil((r.coolUntil || 0) - daysNow));
    const ready = !r.duel && coolLeft === 0 && d >= RIVALRY.threshold;
    const duelTxt = r.duel ? `对决中 · 剩余 ${duelLeft} 天`
      : coolLeft > 0 ? `冷静期中 · 剩余 ${coolLeft} 天`
      : ready ? '发起对决' : `对抗值不足 · 还差 ${Math.ceil(RIVALRY.threshold - d)}`;
    const btn = wrap.querySelector('[data-rival-duel]');
    if (btn) {
      if (btn.textContent !== duelTxt) btn.textContent = duelTxt;
      setD(btn, !ready);
    }
    const tug = wrap.querySelector('[data-rival-tug]');
    if (tug) {
      if (!r.duel) {
        if (tug.style.display !== 'none') tug.style.display = 'none';
      } else {
        const pos = Math.max(-1, Math.min(1, r.duel.pos || 0));
        const pct = 50 + pos * 50;
        const pa = tug.querySelector('[data-rival-tug-pa]');
        const pb = tug.querySelector('[data-rival-tug-pb]');
        const fa = tug.querySelector('[data-rival-tug-fill-a]');
        const fb = tug.querySelector('[data-rival-tug-fill-b]');
        const knot = tug.querySelector('[data-rival-tug-knot]');
        const dt = tug.querySelector('[data-rival-tug-days]');
        if (tug.style.display !== '') tug.style.display = '';
        if (pa) pa.textContent = `${Math.round(pct)}%`;
        if (pb) pb.textContent = `${Math.round(100 - pct)}%`;
        if (fa) fa.style.width = `${pct.toFixed(1)}%`;
        if (fb) fb.style.width = `${(100 - pct).toFixed(1)}%`;
        if (knot) knot.style.left = `${pct.toFixed(1)}%`;
        if (dt) dt.textContent = `对决中 · 剩余 ${duelLeft} 天`;
      }
    }
    const moodTxt = d < 75 ? '表面平静' : d < 150 ? '暗流涌动' : d < 280 ? '剑拔弩张' : '一触即发';
    const moodEl = wrap.querySelector('[data-rival-mood]');
    if (moodEl && moodEl.textContent !== moodTxt) moodEl.textContent = moodTxt;
    if (mode === 'split') {
      const splitOrg = chosenOrgOfLine(lineId);
      const npc = npcOf(lineId);
      if (splitOrg && npc) {
        const rival = FAITH_ORGS[npc.org] || { name: npc.org };
        const player = FAITH_ORGS[splitOrg] || { name: splitOrg };
        const po = (S.religion.orgs[splitOrg] || {});
        const powerEl = wrap.querySelector('[data-rival-power]');
        if (powerEl) powerEl.textContent = String(Math.round(npc.power || 0));
        const winsEl = wrap.querySelector('[data-rival-wins]');
        const winsTxt = `对决战绩：胜 ${po.wins || 0} · 负 ${npc.wins || 0}`;
        if (winsEl && winsEl.textContent !== winsTxt) winsEl.textContent = winsTxt;
      }
    } else {
      const a = wrap.dataset.rivalA, b = wrap.dataset.rivalB;
      const winsEl = wrap.querySelector('[data-rival-wins]');
      if (winsEl && a && b) {
        const wa = (S.religion.orgs[a] || {}).wins || 0;
        const wb = (S.religion.orgs[b] || {}).wins || 0;
        const winsTxt = `对决战绩：${(FAITH_ORGS[a] || { name: a }).name} 胜 ${wa} · ${(FAITH_ORGS[b] || { name: b }).name} 胜 ${wb}`;
        if (winsEl.textContent !== winsTxt) winsEl.textContent = winsTxt;
      }
    }
    const lr = r.lastResult && (r.coolUntil || 0) > daysNow ? r.lastResult : null;
    const lastEl = wrap.querySelector('[data-rival-last]');
    if (lastEl) {
      if (!lr) {
        lastEl.style.display = 'none';
        lastEl.innerHTML = '';
      } else {
        lastEl.style.display = '';
        const txt = mode === 'split'
          ? `最近：${lr.win ? '胜' : '负'} <b style="color:${lr.win ? 'var(--good,#3fb950)' : 'var(--red,#f85149)'}">${lr.delta >= 0 ? '+' : '-'}${fmt(Math.abs(lr.delta))}</b> 对抗`
          : `最近：胜 ${(FAITH_ORGS[lr.winner] || { name: lr.winner }).name} <b style="color:var(--good,#3fb950)">+${fmt(lr.delta)}</b> / 负 ${(FAITH_ORGS[lr.loser] || { name: lr.loser }).name} <b style="color:var(--red,#f85149)">-${fmt(lr.lossDelta || 0)}</b> 对抗`;
        if (lastEl.innerHTML !== txt) lastEl.innerHTML = txt;
      }
    }
  }
  refreshReligionWorkBars();
}

export function refreshReligionAffordability() {
  if (typeof document === 'undefined') return;
  // v5.2.5：宗教施工从「队列」改成「一处工地」——所有购买按钮只按 busy 判定，
  //   施工中那一行由 data-rel-work-bar / data-rel-work-eta 原地刷新条与剩余天数。
  const work = religionWork();
  const busy = !!work;
  // v2.8.30 ⑦：唤醒按钮（未解锁态）EP 不足实时灰显
  const w = document.querySelector('[data-religion-unlock]');
  if (w) { w.disabled = !canUnlockReligion() || (S.ep || 0) < religionWakeCost() || busy; w.classList.toggle('disabled', w.disabled); }
  if (!religionUnlocked()) {
    refreshReligionWorkBars(work);
    return;
  }
  const qFull = busy;
  const seal = sealLevel(), sealMax = sealMaxLevel();
  const sealCost = seal >= sealMax ? null : sealUpgradeCost(seal);
  const setD = (b, x) => { b.disabled = x; b.classList.toggle('disabled', x); };
  const b1 = document.querySelector('[data-religion-seal]');
  if (b1) setD(b1, sealCost === null || (S.faith || 0) < sealCost || qFull);
  const tCost = templeCost(); // v3.4.7 反馈③：圣所无上限，永远可买（EP 不足自动禁用）
  const b2 = document.querySelector('[data-religion-temple]');
  if (b2) setD(b2, S.ep < tCost || qFull);
  // v5.3.3 反馈④：赞颂按钮此前按 80% 阈值写 disabled，玩家看到的是「点不动」。
  //   改为始终可点：不足阈值时由 praiseSun() 给出明确 toast，不再静默无响应。
  const b4 = document.querySelector('[data-religion-transcend]');
  if (b4) setD(b4, (S.devotion || 0) < transcendCost());
  for (const b of document.querySelectorAll('[data-religion-sanctum]')) {
    const s2 = SECRET_SANCTUMS.find(x => x.id === b.dataset.religionSanctum);
    if (!s2) continue;
    const cost = secretSanctumCost(s2.id);
    setD(b, secretSanctumMaxed(s2.id) || transcendLevel() < s2.needTranscend || (S.devotion || 0) < s2.devGate || (S.faith || 0) < cost || qFull);
  }
  // v4.2.0 组织时代：圣龛（FP 容量）购买入口从商店收拢进宗教面板
  const bV = document.querySelector('[data-religion-vault]');
  if (bV) {
    const vCost = faithVaultNextCost();
    setD(bV, (S.ep || 0) < vCost || qFull);
  }
  refreshReligionWorkBars(work);
  // v5.2.0：编年史任务进度条每秒原地刷新（不重建 DOM：只写 width 与剩余天数文本），
  //   到点由 stepChronicle 落账并置脏重渲。
  const chron = ensureChron();
  for (const bar of document.querySelectorAll('[data-chron-bar]')) {
    const line = chron.lines[bar.dataset.chronBar];
    if (!line) continue;
    const rec = bar.dataset.chronBarKind === 'step' ? line.stepTask : line.search;
    if (!rec) continue;
    const i = bar.querySelector('i');
    if (i) i.style.width = `${timedPct(rec, S).toFixed(1)}%`;
    const lbl = bar.querySelector('.gd-bar-label');
    if (lbl) lbl.textContent = `剩余 ${fmtRemainDays(timedRemainDays(rec, S))}`;
    // v5.2.5：剩余天数挂在按钮上（星际范本的按钮口径），条内不再重复写一遍。
    const eta = document.querySelector(`[data-chron-eta="${bar.dataset.chronBar}"]`);
    if (eta) eta.textContent = `剩余 ${fmtRemainDays(timedRemainDays(rec, S))}`;
  }
  for (const b of document.querySelectorAll('[data-chron-relic]')) {
    const line = chron.lines[b.dataset.chronRelic];
    const def = FAITH_LINES.find(x => x.id === b.dataset.chronRelic);
    const relic = def && def.relics ? def.relics[Number(b.dataset.chronIdx)] : null;
    if (!line || !relic) continue;
    setD(b, !(pageState(line, Number(b.dataset.chronIdx), !!line.gateMet) === 'avail' && (S.faith || 0) >= relic.cost * (1 - relicDiscount(line.org))));
  }
  for (const b of document.querySelectorAll('[data-chron-step]')) {
    const line = chron.lines[b.dataset.chronStep];
    const def = FAITH_LINES.find(x => x.id === b.dataset.chronStep);
    const era = def && def.eras ? def.eras[line.eraIdx || 0] : null; // v3.15.0 多纪：按钮归属当前纪
    const step = era ? (era.steps || []).find(x => x.id === b.dataset.chronStepid) : null;
    if (!line || !step) continue;
    setD(b, !(line.eraState === 'active' && (line.steps[era.id] || {})[step.id] === 'pending' && chapterNumOf(S) >= step.chapter && (S.faith || 0) >= campaignStepCost(step)));
  }
  // v4.6.28：朝圣者编制按钮态（招募看 EP/槽位/冷静期，供能恒可点）
  const duty = S.religion && S.religion.duty;
  if (duty) {
    refreshReligionDuty();
    for (const b of document.querySelectorAll('[data-duty-off]')) setD(b, false);
    // v4.4.0 P3：建筑开工 / 组织扩充 / 筹码投喂——FP 灰显 + 营建倒计时每秒刷新
    ensureBuildings();
    // v4.8.7：共同香火通用建筑——FP 灰显 + 同线单工地 + 倒计时
    for (const b of document.querySelectorAll('[data-core-build]')) {
      const def = CORE_BUILDINGS.find(x => x.id === b.dataset.coreBuild);
      const rec = def && S.religion.buildings[def.id];
      if (!def || !rec) continue;
      if (rec.startedAt !== null) {
        const remain = Math.max(1, Math.ceil(rec.startedAt + coreBuildingDays(def, rec.startLv + 1) - ((S.religion.duty && S.religion.duty.days) || 0)));
        const hint = b.closest('.religion-seal-row') && b.closest('.religion-seal-row').querySelector('.b-remain');
        if (hint) hint.textContent = `剩余 ${remain} 天`;
      }
      // v5.0 反馈②：取消「同线单工地」——只按自身是否营建中/满级/FP 不足灰显。
      setD(b, rec.startedAt !== null || rec.lv >= def.maxLv || (S.faith || 0) < coreBuildingCost(def, rec.lv + 1));
    }
    for (const b of document.querySelectorAll('[data-building-build]')) {
      const def = BUILDINGS.find(x => x.id === b.dataset.buildingBuild);
      const rec = def && S.religion.buildings[def.id];
      if (!def || !rec) continue;
      if (rec.startedAt !== null) {
        const remain = Math.max(1, Math.ceil(rec.startedAt + buildingDays(def.line) - ((S.religion.duty && S.religion.duty.days) || 0)));
        const hint = b.querySelector('.b-remain');
        if (hint) hint.textContent = `剩余 ${remain} 天`;
      }
      setD(b, rec.startedAt !== null || rec.lv >= def.maxLv || (S.faith || 0) < buildingCost(def, rec.lv + 1));
    }
  }
  for (const b of document.querySelectorAll('[data-chron-sync]')) {
    const line = chron.lines[b.dataset.chronSync];
    setD(b, !line || line.eraState !== 'sealed' || (S.faith || 0) < SYNC_COST);
  }
  for (const b of document.querySelectorAll('[data-world-buy]')) {
    const w = WORLD_PRODUCERS.find(x => x.id === b.dataset.worldBuy);
    const lv = w && S.religion.world ? (S.religion.world[w.id] || 0) : 0;
    setD(b, !w || !worldUnlocked(w.id) || lv >= w.cap || S.ep < (worldCost(w.id) || Infinity));
  }
  for (const b of document.querySelectorAll('[data-chron-recap]')) {
    const line = chron.lines[b.dataset.chronRecap];
    setD(b, !line || !line.gateMet || (S.faith || 0) < (recapCost(b.dataset.chronRecap) || Infinity) || dutyPool().length < recapThreadGate(b.dataset.chronRecap));
  }
}

// v3.15.0：斋志 · 残页 / 战线 · 第一纪渲染。提案 §2.5 约束：机制散文零散落 UI——只展示状态与数值
// （进行中 / 封存 · 待同步 / 已同步 · 可回看），残页收齐后默认收起为一行已完成；feed 全量持久化、渲染最近 30 条。
function chronicleHtml(lineId) {
  if (!religionUnlocked()) return '';
  ensureChronNotify(); // v3.15.0：惰性注入（首次渲染也要装，防只点按钮不 tick 的边角）
  const chron = ensureChron();
  const chronStory = (txt) => txt ? `<div class="chron-story">${txt}</div>` : '';
  const defs = lineId ? FAITH_LINES.filter(d => d.id === lineId) : FAITH_LINES;
  const lines = defs.map(def => {
    const line = chron.lines[def.id];
    const eraState = line ? (line.eraState || 'locked') : 'locked';
    if (!line || eraState === 'locked') return ''; // v4.6.30：未建账线不渲染预告，到章自然出现
    if (!line.gateMet) {
      // 显形门未达：不显示条件，只给感应暗示（进度暗线看斋志日志）
      return `<div class="religion-seal-row" style="opacity:.55"><span>📖 残页 · 斋志微动——尚未显形</span><span class="count">感应中</span></div>`;
    }
    const relics = def.relics || [];
    const org = FAITH_ORGS[line.org];
    const orgTag = org ? `${org.icon} ${org.name} · ${org.dir}` : '';
    // 残页链（未收齐时逐页展示；收齐后默认收起为一行「已完成」）
    let chain = '';
    if (!chainComplete(line, relics.length)) {
      chain = relics.map((relic, i) => {
        const st = pageState(line, i, !!line.gateMet);
        if (st === 'done') return `<div class="off-stat"><span>✓ ${relic.title}</span><b style="color:var(--text-3)">已寻访</b></div>${chronStory(relic.clue)}`;
        if (st === 'avail') return `<div class="religion-seal-row"><span>📖 ${relic.title}（${fmt(relic.cost)} FP）</span><button class="btn" data-chron-relic="${def.id}" data-chron-idx="${i}">开始寻访</button></div>${chronStory(relic.clue)}`;
        // v5.2.0：寻访中只给进度条（剩余天数在条上），不再把「还需 N 天」写成行内文案。
        // v5.2.5（用户 12-12）：按星际探索范本——右侧按钮显示「剩余 X 天」（禁用），条在下方全宽；
        //   三页（含第三页）同一模板，逐字一致。刷新由 refreshReligionAffordability 原地做。
        if (st === 'searching') {
          const rec = line.search;
          return `<div class="religion-seal-row">
            <span>🔎 ${relic.title}</span>
            <button class="btn disabled" disabled data-chron-eta="${def.id}">剩余 ${fmtRemainDays(timedRemainDays(rec, S))}</button>
          </div>
          ${gdBar(timedPct(rec, S), '', 'gd-bar-row', `data-chron-bar="${def.id}" data-chron-bar-kind="search"`)}
          ${chronStory(relic.clue)}`;
        }
        if (st === 'locked') return `<div class="religion-seal-row" style="opacity:.45"><span>🔒 ${relic.title}</span><span class="count">需先寻访前一页</span></div>`;
        return '';
      }).join('');
    }
    // 战线多纪（12-03 拍板：三线多纪、无大结局）：过去纪折叠一行；当前纪详单；
    // 未解锁的纪与章节未到的拍点一律不展示（不再预告「第 N 章后开启」）。
    let era = '';
    if (def.eras && def.eras.length && chainComplete(line, relics.length)) {
      const curIdx = line.eraIdx || 0;
      const parts = [];
      for (let ei = 0; ei < def.eras.length; ei++) {
        const eraDef = def.eras[ei];
        if (ei < curIdx) {
          const pastDict = (line.steps || {})[eraDef.id] || {};
          const skippedAny = (eraDef.steps || []).some(st => (pastDict[st.id] || 'pending') === 'pending');
          parts.push(skippedAny
            ? `<div class="off-stat"><span>🔒 ${eraDef.name}</span><button class="btn" data-chron-recap="${def.id}" data-chron-era="${ei}" title="回忆：重开此纪按节拍推进（${fmt(recapCost(def.id))} FP）">回忆（${fmt(recapCost(def.id))} FP）</button></div>`
            : `<div class="off-stat"><span>✓ ${eraDef.name}</span><b style="color:var(--text-3)">已同步 · 回看</b></div>`);
          continue;
        }
        if (ei > curIdx) continue; // 未解锁的纪不展示
        if (eraState === 'dormant') continue; // 当前纪未到章节下限：整段不展示
        const dict = (line.steps || {})[eraDef.id] || {};
        const stNow = eraState; // active / sealed / synced
        // v5.2.11：战线拍点串行展示——同一纪只露出「当前一拍」。
        //   推进任务本身早已单条（core/faithChronicle.advanceStep），旧版把全部已到章的
        //   pending 拍一次性列出，玩家会误以为可以同时推进。现在只有前一步落账后才露出下一步。
        const eraSteps = eraDef.steps || [];
        const activeTask = line.stepTask && line.stepTask.eraId === eraDef.id ? line.stepTask : null;
        const nextPending = !activeTask && stNow === 'active'
          ? eraSteps.find(st => (dict[st.id] || 'pending') === 'pending' && chapterNumOf(S) >= st.chapter)
          : null;
        const shownStepId = activeTask ? activeTask.stepId : nextPending && nextPending.id;
        const stepsHtml = eraSteps.map(step => {
          const st = dict[step.id] || 'pending';
          if (st === 'done') return `<div class="off-stat"><span>✓ ${step.title}</span><b style="color:var(--text-3)">已完成</b></div>${chronStory(step.story)}`;
          if (stNow === 'synced') return `<div class="off-stat"><span>✓ ${step.title}</span><b style="color:var(--text-3)">已同步 · 回看</b></div>${chronStory(step.story)}`;
          if (chapterNumOf(S) < step.chapter) return ''; // 章节未解锁的拍点不展示
          if (stNow === 'sealed') return `<div class="religion-seal-row" style="opacity:.6"><span>▸ ${step.title}（${fmt(campaignStepCost(step))} FP）</span><span class="count">封存 · 待同步</span></div>${chronStory(step.story)}`;
          // v5.2.11：未轮到的 pending 拍不渲染——前一步落账后才露出下一步。
          if (st === 'pending' && shownStepId && step.id !== shownStepId) return '';
          // v5.2.0：推进中只给进度条；待推进只给「推进」按钮（工期不写进按钮文案）。
          // v5.2.5（用户 12-12）：与寻访/星际探索同模板——剩余天数进按钮，条全宽；
          //   修正 data-chron-bar-kind 误写为 search（刷新会去读 line.search，永远空 → 条不动）。
          if (activeTask && activeTask.stepId === step.id) {
            const rec = activeTask;
            return `<div class="religion-seal-row">
              <span>▸ ${step.title}</span>
              <button class="btn disabled" disabled data-chron-eta="${def.id}">剩余 ${fmtRemainDays(timedRemainDays(rec, S))}</button>
            </div>
            ${gdBar(timedPct(rec, S), '', 'gd-bar-row', `data-chron-bar="${def.id}" data-chron-bar-kind="step"`)}
            ${chronStory(step.story)}`;
          }
          return `<div class="religion-seal-row"><span>▸ ${step.title}（${fmt(campaignStepCost(step))} FP）</span><button class="btn" data-chron-step="${def.id}" data-chron-stepid="${step.id}">推进</button></div>${chronStory(step.story)}`;
        }).join('');
        const recapBanner = stNow === 'synced'
          ? `<div class="religion-seal-row" style="border:1px dashed var(--border,#444);padding:4px 6px"><span>本纪已同步——回忆可重开节拍。</span><button class="btn" data-chron-recap="${def.id}" title="付 ${fmt(recapCost(def.id))} FP 回忆重开本纪；需朝圣者编制 ≥ ${recapThreadGate(def.id)}">回忆（${fmt(recapCost(def.id))} FP）</button></div>`
          : '';
        const sealBanner = stNow === 'sealed'
          ? `<div class="religion-seal-row" style="border:1px dashed var(--border,#444);padding:4px 6px"><span>本纪已封存——新拍暂停；已获进度${orgTag ? '与组织身份' : ''}永久保留。</span><button class="btn" data-chron-sync="${def.id}" title="付 ${fmt(SYNC_COST)} FP 一键同步：补发本纪未拾取拍的剧情（不惩罚）">一键同步（${fmt(SYNC_COST)} FP）</button></div>`
          : recapBanner;
        const eraStateTxt = stNow === 'sealed' ? '封存 · 待同步'
          : stNow === 'synced' ? '已同步 · 可回看' : '进行中';
        parts.push(`
        <div class="religion-sec-head"><span>⚔️ ${eraDef.name}</span><span class="religion-sec-total">${eraStateTxt}</span></div>
        ${sealBanner}
        ${stepsHtml}`);
      }
      era = parts.join('');
    }
    if (chainComplete(line, relics.length)) {
      // 残页是后续玩法的前置线索，不存在「补全 3/3」的完成阶段；收齐后默认收起，只留一行已完成。
      return `
      <details class="religion-done-fold">
        <summary class="religion-sec-head"><span>📖 残页</span><span class="religion-sec-total">✓ 已完成</span></summary>
        ${relics.map(r => `<div class="off-stat" style="opacity:.7"><span>✓ ${r.title}</span><b style="color:var(--text-3)">已寻访</b></div>${chronStory(r.clue)}`).join('')}
      </details>
      ${era}`;
    }
    return `
    <div class="religion-sec-head"><span>📖 残页</span><span class="religion-sec-total">${orgTag}</span></div>
    ${chain}
    ${era}`;
  }).join('');
  // 斋志 feed：全量持久化，渲染最近 30 条 + 折叠更早
  const feed = chron.feed || [];
  const recent = feed.slice(-30).reverse().map(f =>
    `<div style="font-size:11px;color:var(--text-2);line-height:1.7">· ${f.tag ? `<b>[${f.tag}]</b> ` : ''}${f.txt}</div>`).join('');
  const older = feed.length > 30 ? `<div style="font-size:11px;color:var(--text-3);margin-top:2px">……更早 ${feed.length - 30} 则（已持久化）</div>` : '';
  const feedHtml = feed.length
    ? `<div class="religion-sec-head"><span>📖 斋志</span><span class="religion-sec-total">${feed.length} 则</span></div>${recent}${older}`
    : '';
  if (lineId) return lines; // 线页签：只渲染本线编年史（斋志 feed 是全局流，放总览）
  return `${lines}
    ${feedHtml}`;
}

// v5.6.x：对决拔河条——左/右两侧按当前战力把中点往一侧拉，条位置直接决定结算胜方。
function rivalTugHtml(r, aId, bId) {
  const left = (FAITH_ORGS[aId] || { name: aId }).name;
  const right = (FAITH_ORGS[bId] || { name: bId }).name;
  const d = r && r.duel;
  const pos = d ? Math.max(-1, Math.min(1, d.pos || 0)) : 0;
  const pct = 50 + pos * 50;
  const days = d ? Math.max(0, Math.ceil((d.endDay || 0) - dutyDays())) : 0;
  return `<div class="religion-tug" data-rival-tug${d ? '' : ' style="display:none"'}>
    <div class="religion-tug-head"><span data-rival-tug-a>${left} <b data-rival-tug-pa>${Math.round(pct)}%</b></span><span data-rival-tug-days>${d ? `对决中 · 剩余 ${days} 天` : ''}</span><span data-rival-tug-b><b data-rival-tug-pb>${Math.round(100 - pct)}%</b> ${right}</span></div>
    <div class="religion-tug-track"><i class="religion-tug-fill-a" data-rival-tug-fill-a style="width:${pct.toFixed(1)}%"></i><i class="religion-tug-fill-b" data-rival-tug-fill-b style="width:${(100 - pct).toFixed(1)}%"></i><em class="religion-tug-knot" data-rival-tug-knot style="left:${pct.toFixed(1)}%"></em></div>
  </div>`;
}

// v4.4.0 P2：宗室（原「宗教线程」）区块。
// v4.6.64（用户 12-05）：线程改称「宗室」；运行只吃 FP、产忠诚度；投喂筹码按钮挪到区块顶部。
// v4.6.65（用户 12-05）：汇总信息与全部操作集中到顶部（编制/堂口/忠诚/团结/对抗/运行开关/投喂/扩充/招募）。
// v4.6.66（用户 12-05）：线程明细移入班组侧「宗室」子页（班组卡样式）；本区块只留组织总览与管理操作。
function dutyHtml(lineId) {
  const chron = ensureChron();
  const rivalryUnlocked = chapterNumOf(S) >= 6;
  const orgs = Object.values(FAITH_ORGS)
    .map(o => ({ def: o, line: orgLineOf(o.id) ? chron.lines[orgLineOf(o.id).id] : null }))
    .filter(x => x.line && x.line.splitOrg && orgChosen(x.def.id))
    .filter(x => !lineId || (orgLineOf(x.def.id) || {}).id === lineId);
  if (orgs.length === 0) return '';
  const duty = (S.religion && S.religion.duty) || { state: 'ok', off: {} };
  const pool = dutyPool();
  const orgStats = [];
  const blocks = orgs.map(({ def: o }) => {
    const members = pool.filter(c => c.org === o.id);
    const n = members.length;
    const slots = orgSlots(o.id);
    const off = !!(duty.off && duty.off[o.id]);
    const live = orgActive(o.id);
    const loy = loyaltyOf(o.id);
    const unity = unityOf(o.id);        // v4.6.66：团结度总值（每点 +1% 忠诚产出）
    const chips = chipsOf(o.id);        // 对抗筹码存量
    const oRec2 = (S.religion && S.religion.orgs && S.religion.orgs[o.id]) || { lv: 0, startedAt: null };
    const upgDef = ORG_UPG[oRec2.lv];
    const upgBuilding = oRec2.startedAt !== null;
    const upgRemain = upgBuilding && upgDef ? Math.max(1, Math.ceil(oRec2.startedAt + upgDef.days - ((S.religion.duty && S.religion.duty.days) || 0))) : 0;
    const nextUpg = upgDef ? `堂口 ${oRec2.lv}→${upgDef.lv}` : '已是最高堂口';
    const cost = pilgrimCost(o.id);
    const feedOn = live && loy >= 1 && rivalryUnlocked;
    const coolLeft = Math.max(0, Math.ceil((oRec2._coolUntil || 0) - dutyDays()));
    const recruitOk = !off && n < slots && live && duty.state !== 'dead' && coolLeft === 0 && (S.faith || 0) >= cost;
    // v4.6.66b（用户 12-05 第 2/3 条）：组织名行右上角放「扩充 + 运行开关」；信息行居中；
    //   投喂/招募移到底部操作行。招募按钮显示 FP 单位；扩充按钮显示门槛与工期（价格），效果收进悬浮窗。
    const upgLabel = upgBuilding ? '扩充（整肃中）'
      : upgDef ? `扩充（需 ${upgDef.needDuty} 线程 · ${upgDef.days} 天）`
      : '扩充（已满级）';
    const upgTip = live ? `${nextUpg} · 效率+10%/级 · 寻访折扣-5%/级 · 筹码+25%/级` : '发源地尚未落成';
    const upgDays = upgDef ? upgDef.days : 0;
    const upgPct = upgBuilding && upgDays > 0
      ? Math.min(100, Math.max(0, ((dutyDays() - oRec2.startedAt) / upgDays) * 100)) : 0;
    // v5.4.1：数值与说明按解锁进度出现——先建发源地，再认识忠诚/团结；第 6 章对决开启后才显示对抗。
    const showLoyal = live || loy > 0;
    const showUnity = live || unity > 0;
    const showChips = rivalryUnlocked || chips > 0;
    // v5.4.4（用户 12-16 第 12 轮）：忠诚/团结/对抗的数值与说明统一收进宗室顶部摘要，组织块只保留管理与编制。
    const statParts = [];
    if (showLoyal) statParts.push(`忠诚 <b data-org-loyal="${o.id}">${Math.floor(loy)}</b>${rivalryUnlocked ? `（${RIVALRY.loyaltyPerChip} 忠诚 = ${chipMult(o.id).toFixed(2)} 对抗）` : ''}`);
    if (showUnity) statParts.push(`团结 <b>${unity}</b>`);
    if (showChips) statParts.push(`对抗 <b data-org-chips="${o.id}">${chips.toFixed(2)}</b>`);
    if (statParts.length) orgStats.push({ o, showLoyal, showUnity, showChips, html: statParts.join(' · ') });
    // v4.6.67（用户 12-05 第 3 条）：同一个 .religion-seal-row 罩子内用纵向布局包住名字行/信息行/操作行，
    //   此前罩子只包名字行，编制/投喂等悬在框外。
    return `<div class="religion-seal-row" data-org-row="${o.id}" style="flex-direction:column;align-items:stretch;gap:4px">
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px">
        <b>${o.icon} ${o.name}</b><span data-org-upg-status style="color:var(--warn,#e0a800);${upgBuilding ? '' : 'display:none'}"> · 整肃中 · <span data-rel-site-eta data-rel-site-start="${upgBuilding ? oRec2.startedAt : 0}" data-rel-site-total="${upgDays}">剩余 ${upgRemain} 天</span></span>
        <span style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end">
          <button class="btn ${live && !upgBuilding && upgDef ? '' : 'disabled'}" data-org-upg="${o.id}" title="${upgTip}">${upgLabel}</button>
          ${switchHtml({
            on: !off && live,
            attrs: `data-org-toggle="${o.id}"${live ? '' : ' disabled'}`,
            label: live ? (off ? '已停用' : '运行中') : '未落成',
            title: live
              ? (off ? '已停用：不耗 FP、不产忠诚度；点击启用' : '运行中：消耗 FP、产忠诚度；点击停用')
              : '发源地未落成：先营建发源地',
            aria: `${o.name}运行开关`,
          })}
        </span>
      </div>
      ${gdBar(upgPct, '', 'gd-bar-row', `data-rel-site-bar="org:${o.id}" data-rel-site-start="${upgBuilding ? oRec2.startedAt : 0}" data-rel-site-total="${upgBuilding ? upgDays : 0}"${upgBuilding ? '' : ' style="display:none"'}`)}
      <div data-org-info="${o.id}"><div style="font-size:12px;color:var(--text-2)">编制 <b>${n}/${slots}</b> · 堂口 Lv.${oRec2.lv}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;align-items:center">
        ${rivalryUnlocked ? `<button class="btn ${feedOn ? '' : 'disabled'}" data-org-feed="${o.id}" title="供奉全部 ${Math.floor(loy)} 忠诚 → +${(Math.floor(loy) * chipMult(o.id) / RIVALRY.loyaltyPerChip).toFixed(2)} 对抗值（一次性供完）">供奉</button>` : ''}
        <button class="btn ${recruitOk ? '' : 'disabled'}" data-duty-recruit="${o.id}" title="${coolLeft > 0 ? `冷静期 · 剩余 ${coolLeft} 天` : `招募一名宗室线程（${cost} FP）`}">招募 · ${cost} FP</button>
        <span data-org-cool="${o.id}" style="font-size:11px;color:var(--warn,#e0a800)${coolLeft > 0 ? '' : ';display:none'}">${coolLeft > 0 ? `冷静期 · 剩余 ${coolLeft} 天` : ''}</span>
      </div>
    </div>`;
  }).join('');
  const summaryHelp = [];
  if (orgStats.some(s => s.showLoyal)) {
    summaryHelp.push(rivalryUnlocked
      ? '忠诚：宗室线程持续产出；供奉时按上列换算率转为对抗值（无存放上限）'
      : '忠诚：宗室线程持续产出并积累，第 6 章开启对战后可转化为对抗筹码');
  }
  if (orgStats.some(s => s.showUnity)) {
    summaryHelp.push(rivalryUnlocked
      ? '团结：每点 +1% 忠诚产出；对决战力 = 团结 × 编制 + 对抗筹码'
      : '团结：每点 +1% 忠诚产出');
  }
  if (rivalryUnlocked) {
    summaryHelp.push(`对抗：筹码用于对决，累积到 ${RIVALRY.threshold} 后可手动发起；冷静期与奖惩随堂口等级变化，平时每日自然衰减 ${(RIVALRY.decayPerDay * 100).toFixed(1)}%`);
    summaryHelp.push(`对决：发起后消耗 ${RIVALRY.duelDays} 天，拔河条按双方战力逐日推进并决定胜负`);
  }
  const summaryHtml = orgStats.length ? `<div class="religion-duty-summary">
    ${summaryHelp.length ? `<div class="duty-help">${summaryHelp.join('<br>')}</div>` : ''}
    <div class="religion-duty-stats">${orgStats.map(s => `<div class="religion-duty-stat-row"><b>${s.o.icon} ${s.o.name}</b><span>${s.html}</span></div>`).join('')}</div>
  </div>` : '';
  // v4.6.66：线内对抗在两个阵营都落成前不展示；v4.8.7：分宗后改为玩家组织 vs NPC 对立组织
  // 对抗从第 6 章才开启——未解锁时整块不展示
  let rivalryHtml = '';
  const splitOrg = lineId ? chosenOrgOfLine(lineId) : null;
  if (rivalryUnlocked && lineId && splitOrg) {
    const npc = npcOf(lineId);
    const rival = FAITH_ORGS[npc.org] || { name: npc.org, icon: '' };
    const player = FAITH_ORGS[splitOrg] || { name: splitOrg, icon: '' };
    const po = (S.religion.orgs[splitOrg] || {});
    const r = (S.religion.rivalry || {})[lineId] || { diff: 0 };
    const d = Math.abs(r.diff || 0);
    const daysNow = dutyDays();
    const duelDaysLeft = r.duel ? Math.max(0, Math.ceil((r.duel.endDay || 0) - daysNow)) : 0;
    const coolLeft = Math.max(0, Math.ceil((r.coolUntil || 0) - daysNow));
    const ready = !r.duel && coolLeft === 0 && d >= RIVALRY.threshold;
    const moodTxt = d < 75 ? '表面平静' : d < 150 ? '暗流涌动' : d < 280 ? '剑拔弩张' : '一触即发';
    const duelTxt = r.duel ? `对决中 · 剩余 ${duelDaysLeft} 天`
      : coolLeft > 0 ? `冷静期中 · 剩余 ${coolLeft} 天`
      : ready ? '发起对决' : `对抗值不足 · 还差 ${Math.ceil(RIVALRY.threshold - d)}`;
    const lr = r.lastResult && (r.coolUntil || 0) > daysNow ? r.lastResult : null;
    const lastTxt = lr
      ? `最近：${lr.win ? '胜' : '负'} <b style="color:${lr.win ? 'var(--good,#3fb950)' : 'var(--red,#f85149)'}">${lr.delta >= 0 ? '+' : '-'}${fmt(Math.abs(lr.delta))}</b> 对抗`
      : '';
    rivalryHtml = `<div class="religion-sec-head"><span>对立组织</span><span class="religion-sec-total">${rival.icon} ${rival.name} · 声势 <span data-rival-power>${Math.round(npc.power || 0)}</span> · <span data-rival-mood>${moodTxt}</span></span></div>
    <div style="font-size:11px;color:var(--text-2);line-height:1.7" data-rival-wins>对决战绩：胜 ${po.wins || 0} · 负 ${npc.wins || 0}</div>
    ${rivalTugHtml(r, splitOrg, npc.org)}
    <div class="religion-rival-row"><span class="religion-rival-result" data-rival-last${lastTxt ? '' : ' style="display:none"'}>${lastTxt}</span><button class="btn ${ready ? '' : 'disabled'}" data-rival-duel="${lineId}" ${ready ? '' : 'disabled'}>${duelTxt}</button></div>`;
  } else if (rivalryUnlocked && lineId && orgs.length >= 2) {
    const winsA = (S.religion.orgs[orgs[0].def.id] || {}).wins || 0;
    const winsB = (S.religion.orgs[orgs[1].def.id] || {}).wins || 0;
    const r = (S.religion.rivalry || {})[lineId] || { diff: 0 };
    const d = Math.abs(r.diff || 0);
    const daysNow = dutyDays();
    const duelDaysLeft = r.duel ? Math.max(0, Math.ceil((r.duel.endDay || 0) - daysNow)) : 0;
    const coolLeft = Math.max(0, Math.ceil((r.coolUntil || 0) - daysNow));
    const ready = !r.duel && coolLeft === 0 && d >= RIVALRY.threshold;
    const moodTxt = d < 75 ? '表面平静' : d < 150 ? '暗流涌动' : d < 280 ? '剑拔弩张' : '一触即发';
    const duelTxt = r.duel ? `对决中 · 剩余 ${duelDaysLeft} 天`
      : coolLeft > 0 ? `冷静期中 · 剩余 ${coolLeft} 天`
      : ready ? '发起对决' : `对抗值不足 · 还差 ${Math.ceil(RIVALRY.threshold - d)}`;
    const lr = r.lastResult && (r.coolUntil || 0) > daysNow ? r.lastResult : null;
    const lastTxt = lr
      ? `最近：胜 ${FAITH_ORGS[lr.winner]?.name || lr.winner} <b style="color:var(--good,#3fb950)">+${fmt(lr.delta)}</b> / 负 ${FAITH_ORGS[lr.loser]?.name || lr.loser} <b style="color:var(--red,#f85149)">-${fmt(lr.lossDelta || 0)}</b> 对抗`
      : '';
    rivalryHtml = `<div class="religion-sec-head"><span>线内对抗</span><span class="religion-sec-total"><span data-rival-mood>${moodTxt}</span></span></div>
    <div style="font-size:11px;color:var(--text-2);line-height:1.7" data-rival-wins>对决战绩：${orgs[0].def.name} 胜 ${winsA} · ${orgs[1].def.name} 胜 ${winsB}</div>
    ${rivalTugHtml(r, orgs[0].def.id, orgs[1].def.id)}
    <div class="religion-rival-row"><span class="religion-rival-result" data-rival-last${lastTxt ? '' : ' style="display:none"'}>${lastTxt}</span><button class="btn ${ready ? '' : 'disabled'}" data-rival-duel="${lineId}" ${ready ? '' : 'disabled'}>${duelTxt}</button></div>`;
  }
  return `
    ${summaryHtml}
    ${duty.state === 'dead' ? '<div class="religion-duty-total"><span class="religion-sec-off">断供（停产）</span></div>' : ''}
    ${blocks}
    ${rivalryHtml ? `<div data-religion-rival="${lineId}" data-rival-mode="${splitOrg ? 'split' : 'line'}"${splitOrg ? ` data-rival-a="${splitOrg}" data-rival-b="${npcOf(lineId).org}"` : orgs.length >= 2 ? ` data-rival-a="${orgs[0].def.id}" data-rival-b="${orgs[1].def.id}"` : ''}>${rivalryHtml}</div>` : ''}`;
}

// v4.4.0 P3+P4（§8）：总览页的 FP 经济区（圣龛/圣印/神殿/赞颂超验/隐密圣学）
function fpEconomyHtml() {
  const seal = sealLevel();
  const sealMax = sealMaxLevel();
  const cost = seal >= sealMax ? null : sealUpgradeCost(seal);
  const templeLv = (S.religion && S.religion.temple) || 0;
  const tCost = templeCost();
  const vLv = (S.upgrades && S.upgrades.faith_vault) || 0;
  const vCost = faithVaultNextCost();
  // v5.2.5（用户 12-12）：不再有「建造队列」——同一时间一处工地，施工行给进度条 + 剩余天数按钮。
  const work = religionWork();
  const qFull = !!work;
  const overviewHead = `<div class="religion-overview-res">
    <span>🙏 FP <b>${fmt(Math.floor(S.faith || 0))}</b><span class="religion-res-cap"> / ${fmt(Math.floor(faithCap()))}</span></span>
    <span>虔诚 <b style="color:var(--purple)">${fmt(Math.floor(S.devotion || 0))}</b></span>
    <span>超验 <b style="color:var(--purple)">Lv.${transcendLevel()}</b>${seal >= 1 && transcendUnlocked() ? `<span class="religion-res-cap"> · 转化 ×${praiseRate().toFixed(2)}</span>` : ''}</span>
  </div>`;
  const busyLabel = (action, id, fallback) => {
    if (!religionBusy(action, id)) return fallback;
    return `<span data-rel-work-eta>${religionWorkLabel(action, id, fallback)}</span>`;
  };
  return `
    ${overviewHead}
    <div class="religion-sec-head"><span>圣龛</span><span class="religion-sec-total">FP上限 +${fmt(faithCapNextDelta())}</span></div>
    <div class="religion-seal-row">
      <span>Lv.${vLv}</span>
      <button class="btn ${S.ep < vCost || qFull ? 'disabled' : ''}" data-religion-vault="1"
        title="EP 扩容 FP 上限（自商店资源仓库区收拢至此）">${busyLabel('vault', null, `扩容（${fmt(vCost)} EP）`)}</button>
    </div>
    ${religionWorkBar('vault')}
    ${(() => {
      const s2 = SECRET_SANCTUMS.find(x => x.id === 'void_altar');
      if (!s2 || transcendLevel() < s2.needTranscend) return '';
      const vaLv = secretSanctumLv('void_altar');
      const vaMax = secretSanctumMax('void_altar');
      const vaMaxed = vaLv >= vaMax;
      const vaCost = secretSanctumCost('void_altar');
      const vaOk = !vaMaxed && transcendLevel() >= s2.needTranscend && (S.devotion || 0) >= s2.devGate && (S.faith || 0) >= vaCost && !qFull;
      return `<div class="religion-seal-row">
        <span>🌀 虚空祭坛 ×${vaLv}/${vaMax}（${s2.desc}）</span>
        <button class="btn ${vaOk ? '' : 'disabled'}" data-religion-sanctum="void_altar"
          title="${s2.desc}">${busyLabel('sanctum', 'void_altar', vaMaxed ? '已满级' : (vaLv > 0 ? `扩建（${fmt(vaCost)} FP）` : `建造（${fmt(vaCost)} FP）`))}</button>
      </div>${religionWorkBar('sanctum', 'void_altar')}`;
    })()}
    ${(() => {
      // v4.8.7：未解锁的产线（含圣座）不显示条件；解锁但 EP 还买不起时也不展示，避免前期出现不可能完成的目标
      const rows = WORLD_PRODUCERS.filter(w => {
        if (!worldUnlocked(w.id)) return false;
        const lv = (S.religion && S.religion.world && S.religion.world[w.id]) || 0;
        return lv > 0 || (S.ep || 0) >= worldCost(w.id);
      }).map(w => {
        const lv = (S.religion && S.religion.world && S.religion.world[w.id]) || 0;
        const cost = worldCost(w.id);
        const maxed = lv >= w.cap;
        return `<div class="religion-seal-row">
          <span>${w.icon} ${w.name} ×${lv}/${w.cap}（+${w.rate} FP/s/座）</span>
          <button class="btn ${!maxed && S.ep >= cost ? '' : 'disabled'}" data-world-buy="${w.id}"
            title="${w.desc}">${maxed ? '已满规模' : `扩建（${fmt(cost)} EP）`}</button>
        </div>`;
      }).join('');
      if (!rows) return '';
      return `<div class="religion-sec-head"><span>灯塔</span><span class="religion-sec-total" data-world-total>产线 +${worldRate().toFixed(2)} FP/s</span></div>${rows}`;
    })()}
    <div class="religion-sec-head"><span>圣印</span></div>
    <div class="religion-seal-row">
      <span>Lv.${seal}/${sealMax} · 全局产出 +8%/级</span>
      <button class="btn ${cost === null || (S.faith || 0) < cost || qFull ? 'disabled' : ''}" data-religion-seal="1"
        title="消耗 FP 升级；等级上限随资源点解锁提升">${busyLabel('seal', null, cost === null ? `已达上限（解锁更多资源点）` : `升级（${fmt(cost)} FP）`)}</button>
    </div>
    ${religionWorkBar('seal')}
    <div class="religion-sec-head">
      <span>圣所</span>
      <span class="religion-sec-total" data-religion-total>总计 +${templeFaithPerSec().toFixed(3)} FP/s -${fmt(faithDrainPerSec())} EP/s</span>
      ${templeLv >= 1 ? switchHtml({
        on: !(S.religion && S.religion.templeOff),
        attrs: 'data-religion-toggle="1" style="margin-left:6px"',
        label: (S.religion && S.religion.templeOff) ? '已关闭' : '运行中',
        aria: '圣所开关',
        title: (S.religion && S.religion.templeOff) ? '重启：恢复 FP 产出（无代价）' : '关闭：停止 FP 产出与 EP 消耗，但损失 30% FP + 15% 虔诚（冷启动代价）',
      }) : ''}
    </div>
    <div class="religion-seal-row">
      <span>Lv.${templeLv} · 下一级 +${templeMarginalNext().fp.toFixed(3)} FP/s -${fmt(templeMarginalNext().ep)} EP/s</span>
      <button class="btn ${S.ep < tCost || qFull ? 'disabled' : ''}" data-religion-temple="1"
        title="EP 购买，持续产出信仰；等级不设上限，消耗随等级递增">${busyLabel('temple', null, `建造 / 升级（${fmt(tCost)} EP）`)}</button>
    </div>
    ${religionWorkBar('temple')}
    ${seal >= 1 && transcendUnlocked() ? `
    <div class="religion-sec-head"><span>赞颂与超验</span></div>
    <div class="religion-seal-row">
      <span>赞颂：把全部 FP 转为虔诚</span>
      <button class="btn" data-religion-praise="1"
        title="随时可将全部 FP 转为虔诚（无需攒满容量）">赞颂（${fmt(Math.floor((S.faith || 0) * praiseRate() * policyMult('devotion')))} 虔诚）</button>
    </div>
    <div class="religion-seal-row">
      <span>超验（-${fmt(transcendCost())} 虔诚 · 赞颂转化率 ×${praiseRate().toFixed(2)} → ×${(1 + PRAISE.ratePerTranscend * Math.pow(transcendLevel() + 1, 2)).toFixed(2)}）</span>
      <button class="btn ${(S.devotion || 0) < transcendCost() ? 'disabled' : ''}" data-religion-transcend="1"
        title="先通过赞颂获得虔诚，再消耗虔诚升级超验；每级提升赞颂转化率并解锁更高阶隐密圣学">升级</button>
    </div>
    ` : ''}
    ${transcendLevel() >= 1 && !transcendUnlocked() ? `
    <div class="religion-sec-head"><span>隐密圣学</span><span class="religion-gated">第 6 章「神格」解锁</span></div>` : ''}
    ${transcendLevel() >= 1 && transcendUnlocked() ? (() => {
      const rows = SECRET_SANCTUMS.filter(s2 => s2.id !== 'void_altar'
        && transcendLevel() >= s2.needTranscend && (S.devotion || 0) >= s2.devGate).map(s2 => {
        const lv = secretSanctumLv(s2.id);
        const maxLv = secretSanctumMax(s2.id);
        const maxed = lv >= maxLv;
        const cost = secretSanctumCost(s2.id);
        const canBuy = !maxed && (S.faith || 0) >= cost && !qFull;
        return `<div class="religion-seal-row">
          <span>${s2.name} ×${lv}/${maxLv}（${s2.desc}）</span>
          <button class="btn ${canBuy ? '' : 'disabled'}" data-religion-sanctum="${s2.id}"
            title="${s2.desc}">${busyLabel('sanctum', s2.id, maxed ? '已满级' : (lv > 0 ? `升级（${fmt(cost)} FP）` : `建造（${fmt(cost)} FP）`))}</button>
        </div>${religionWorkBar('sanctum', s2.id)}`;
      }).join('');
      return rows ? `<div class="religion-sec-head"><span>隐密圣学</span></div>${rows}` : '';
    })() : ''}
  `;
}

export function renderReligionPanel(container) {
  if (!container) return;
  migrateReligionWork(); // v5.2.5：旧队列首项在首帧渲染前先迁成单项工地
  if (!religionUnlocked()) {
    const ok = canUnlockReligion();
    // v3.4.6 反馈⑫：前置文案「存储节点」→「备用粮仓」（曲线对调后粮仓是前期关键件）
    const granaryLv = Math.max(S.upgrades.reserve_bin || 0, S.upgrades.storage || 0);
    const waking = religionBusy('unlock');
    const wakeOk = ok && (S.ep || 0) >= religionWakeCost() && !waking;
    container.innerHTML = `
      <div class="religion-desc">矩阵底层潜伏着更古老的信仰……备用粮仓 ≥3 级且 RP 已觉醒后，需消耗大量 EP 唤醒。</div>
      <div style="font-size:12px;line-height:1.9;color:var(--text-2)">
        备用粮仓：${granaryLv}/3 级 ${granaryLv >= 3 ? '✓' : '（未达标）'}<br>
        RP 觉醒：${(S.resDiscovered && S.resDiscovered.rp) ? '✓' : '（未觉醒）'}<br>
        唤醒消耗：${fmt(religionWakeCost())} EP
      </div>
      <button class="btn ${wakeOk ? '' : 'disabled'}" data-religion-unlock="1" ${wakeOk ? '' : 'disabled'} title="${ok ? (S.ep || 0) >= religionWakeCost() ? '唤醒信仰（消耗大量 EP）' : 'EP 不足' : '前置未达标'}">${waking ? `<span data-rel-work-eta>${religionWorkLabel('unlock', null, '唤醒信仰')}</span>` : '唤醒信仰'}</button>
      ${religionWorkBar('unlock')}
      <div style="font-size:11px;color:var(--text-2);margin-top:6px">唤醒前提：备用粮仓 ≥3 级、RP 已觉醒、EP ≥ 唤醒消耗。条件未达成时入口保持可见。</div>`;
    refreshReligionAffordability();
    return;
  }
  container.innerHTML = `
    ${lineTabsHtml()}
  `;
  refreshReligionAffordability();
}

// v4.4.0 P3+P4（§8）：宗教面板四子 tab——总览（FP 经济）/ 中土 / 欧陆 / 西部。面板内局部切换，不动全局 tabRouter。
// v5.2.25：线页签内部内容过多——按游戏内容再拆二级页签（建筑 / 宗室 / 编年史），同一时刻只展开一栏。
//   三条线共用同一套二级页签；没有内容的栏（如未分宗前的宗室）不露出入口。
const RELIGION_LINE_SUBTABS = Object.freeze([
  { id: 'build', name: '建筑' },
  { id: 'duty', name: '宗室' },
  { id: 'chron', name: '编年史' },
]);
let religionLineSub = 'build';

function lineSubHtml(lineId) {
  const panes = {
    build: buildingsHtml(lineId),
    duty: dutyHtml(lineId),
    chron: chronicleHtml(lineId),
  };
  const tabs = RELIGION_LINE_SUBTABS.filter(t => panes[t.id]);
  if (!tabs.length) return '';
  if (!tabs.some(t => t.id === religionLineSub)) religionLineSub = tabs[0].id;
  const head = `<div class="religion-subtabs">${tabs.map(t => {
    const active = t.id === religionLineSub;
    return `<button class="religion-subtab${active ? ' on' : ''}" data-religion-subtab="${t.id}" aria-pressed="${active}">${t.name}</button>`;
  }).join('')}</div>`;
  return `${head}<div class="religion-subpane">${panes[religionLineSub]}</div>`;
}

function lineTabsHtml() {
  // v4.6.30：线页签按章自然出现——未到章/未建账的线不显示，不再有「第 N 章后显现」预告
  const cur = (S.religion && S.religion._tab) || 'overview';
  const chron = ensureChron();
  // 旧档可能留有未到章的账（旧版本全建账）——显示以章门为准，未到章不显示
  const chNow = chapterNumOf(S);
  const shown = FAITH_LINES.filter(d => chron.lines && chron.lines[d.id] && chNow >= (d.gateChapter || 0));
  const tabs = [{ id: 'overview', label: '总览' }].concat(shown.map(d => ({ id: d.id, label: (d.name || d.id).replace(/线$/, '') })));
  const curOk = tabs.some(t => t.id === cur);
  // v5.4.1：一级线页签与下方二级分类（建筑/宗室/编年史）拉开视觉层级——一级是实底胶囊，二级是下划线页签。
  const head = `<div class="religion-tabs">${tabs.map(t => {
    const active = t.id === (curOk ? cur : 'overview');
    return `<button class="religion-tab${active ? ' on' : ''}" data-religion-tab="${t.id}" aria-pressed="${active}">${t.label}</button>`;
  }).join('')}</div>`;
  if (!curOk || cur === 'overview') return head + overviewHtml();
  return head + `<div class="religion-line-tab">${lineSubHtml(cur)}</div>`;
}

function overviewHtml() {
  return `${fpEconomyHtml()}`;
}

// v4.4.0 P3：发源地建筑区块（开工-完工制；团结/对抗属性线内生效）
// v4.8.7：分三阶段——共同香火（通用建筑，分宗前共用）→ 分宗（一次性二选一）→ 组织发源地（互斥）
function buildingsHtml(lineId) {
  ensureBuildings();
  const ch = chapterNumOf(S);
  const splitCh = splitChapterOf(lineId);
  const line = S.religion && S.religion.chron && S.religion.chron.lines && S.religion.chron.lines[lineId];
  const splitOrg = (line && line.splitOrg) || null;
  const coreRows = coreBuildingsByLine(lineId).filter(b => coreBuildingUnlocked(b, S)).map(b => {
    const rec = S.religion.buildings[b.id];
    const building = rec.startedAt !== null;
    const nextLv = rec.lv + 1;
    const days = coreBuildingDays(b, nextLv);
    const remain = building ? Math.max(1, Math.ceil(rec.startedAt + coreBuildingDays(b, rec.startLv + 1) - dutyDays())) : 0;
    const cost = coreBuildingCost(b, nextLv);
    const maxed = rec.lv >= b.maxLv;
    // v5.2.21（用户 12-15 第 5 轮反馈）：「路线祝祷 +20%」不再不明所以——
    //   每一行直接写出实际效果（含祝祷后的当前值）、是哪条路线、倍率多少。
    const splitDef = splitOrg ? BUILDINGS.find(x => x.org === splitOrg) : null;
    const traitName = splitDef ? (ORG_TRAIT_NAMES[splitDef.trait] || splitDef.trait) : '';
    const mult = coreTraitMult(b.line, b.slot, S);
    const blessed = mult > 1;
    const blessNote = blessed ? `，含${traitName}祝祷 ×${mult.toFixed(1)}` : '';
    const slotName = CORE_SLOT_NAMES[b.slot] || '';
    let fxText = b.fx;
    if (b.slot === 'fp') {
      const base = 0.01 * rec.lv;
      const fpTotal = base * mult;
      fxText = `+${Number(fpTotal.toFixed(3))}/s FP${blessed ? `（基础 ${Number(base.toFixed(3))}，含${traitName}祝祷 ×${mult.toFixed(1)}）` : ''}`;
    } else if (b.slot === 'relic') {
      fxText = `${b.fx}（当前共 -${Math.round(coreRelicDiscount(b.line, S) * 100)}%${blessNote}，上限 20%）`;
    } else if (b.slot === 'loyal') {
      fxText = `${b.fx}（当前共 +${Math.round(coreLoyalBonus(b.line, S) * 100)}%${blessNote}）`;
    }
    // v5.2.5（用户 12-12）：营建中也给进度条——百分比 =（在线游戏天 - 开工天）/ 本项工期，
    //   由 refreshReligionWorkBars 每帧原地刷新；按钮仍是星际范本的「剩余 X 天」。
    const siteTotal = coreBuildingDays(b, rec.startLv + 1);
    const sitePct = building ? Math.min(100, Math.max(0, ((dutyDays() - rec.startedAt) / siteTotal) * 100)) : 0;
    return `<div class="religion-seal-row">
      <span>${b.icon} ${b.name} <span style="font-size:11px;color:var(--text-2)">· ${slotName} Lv.${rec.lv}/${b.maxLv}</span>
        <div style="font-size:11px;color:var(--text-2)">${b.desc}<br>${fxText}</div>
      </span>
      <button class="btn ${building || maxed ? 'disabled' : ''}" data-core-build="${b.id}"
        title="${maxed ? '已达最高规模' : building ? '已在营建中' : `支付 ${fmt(cost)} FP 开工，${days} 天完工`}">${maxed ? '满级' : building ? `<span class="b-remain" data-rel-site-eta data-rel-site-start="${rec.startedAt}" data-rel-site-total="${siteTotal}">剩余 ${remain} 天</span>` : `${rec.lv === 0 ? '建造' : '升级'}（${fmt(cost)} FP）`}</button>
    </div>
    ${building ? gdBar(sitePct, '', 'gd-bar-row', `data-rel-site-bar="${b.id}" data-rel-site-start="${rec.startedAt}" data-rel-site-total="${siteTotal}"`) : ''}`;
  }).join('');

  // ── 分宗：一次性二选一 ──
  let splitHtml = '';
  if (!splitOrg) {
    if (ch >= splitCh) {
      const orgPicks = orgsOfLine(lineId).map(oid => {
        const o = FAITH_ORGS[oid] || { name: oid, icon: '' };
        const bd = BUILDINGS.find(x => x.org === oid);
        return { oid, o, bd, label: bd ? traitBlessLabel(bd.trait) : '' };
      });
      splitHtml = `<div class="religion-sec-head"><span>分宗</span></div>
        <div style="font-size:11px;color:var(--text-2);line-height:1.7;margin:2px 0 6px">本线已到分宗节点。择定一条路线后，另一条发源地将永久封存。<br>通用建筑按路线获得祝祷：${orgPicks.map(p => `${p.o.name}「${p.label}」`).join('；')}。</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">${orgPicks.map(p => `<button class="btn" data-split-org="${lineId}:${p.oid}" style="flex:1;min-width:130px" title="择定后另一路线永久封存">${p.o.icon} ${p.o.name}<br><span style="font-size:10px;color:var(--text-2)">${p.bd ? p.bd.name : ''}<br>${p.label}</span></button>`).join('')}</div>`;
    } else {
      // 分宗未开启：整段不显示，避免前期出现无法操作的入口
      splitHtml = '';
    }
  } else {
    const o = FAITH_ORGS[splitOrg] || { name: splitOrg, icon: '' };
    const splitDef = BUILDINGS.find(x => x.org === splitOrg);
    splitHtml = `<div class="religion-sec-head"><span>分宗</span><span class="religion-sec-total">${o.icon} ${o.name}</span></div>
      <div style="font-size:11px;color:var(--text-2);line-height:1.7">本线已归 ${o.name}：${splitDef ? traitBlessLabel(splitDef.trait) : ''}（已生效）。</div>`;
  }

  // ── 组织发源地：只在分宗后显示所选路线（v5.2.22 用户反馈：封存项直接不展示） ──
  const showOrg = !!splitOrg;
  const orgRows = showOrg ? BUILDINGS.filter(b => b.line === lineId && b.org === splitOrg).map(b => {
    const rec = S.religion.buildings[b.id];
    const building = rec.startedAt !== null;
    const days = buildingDays(b.line);
    const remain = building ? Math.max(1, Math.ceil(rec.startedAt + days - dutyDays())) : 0;
    const cost = buildingCost(b, rec.lv + 1);
    const maxed = rec.lv >= b.maxLv;
    const org = FAITH_ORGS[b.org] || { name: b.org, icon: '' };
    const sitePct = building ? Math.min(100, Math.max(0, ((dutyDays() - rec.startedAt) / days) * 100)) : 0;
    return `<div class="religion-seal-row">
      <span>${b.icon} ${b.name} · ${org.name} Lv.${rec.lv}/${b.maxLv}
        <div style="font-size:11px;color:var(--text-2)">${b.desc}<br>团结 +${b.unityPerLv}/级 · 对抗筹码 +${b.chipsPerLv}/级</div>
      </span>
      <button class="btn ${building || maxed ? 'disabled' : ''}" data-building-build="${b.id}"
        title="${maxed ? '已达最高规模' : building ? '已在营建中' : `支付 ${fmt(cost)} FP 开工，${days} 天完工`}">${maxed ? '满级' : building ? `<span class="b-remain" data-rel-site-eta data-rel-site-start="${rec.startedAt}" data-rel-site-total="${days}">剩余 ${remain} 天</span>` : `${rec.lv === 0 ? '建造' : '升级'}（${fmt(cost)} FP）`}</button>
    </div>
    ${building ? gdBar(sitePct, '', 'gd-bar-row', `data-rel-site-bar="${b.id}" data-rel-site-start="${rec.startedAt}" data-rel-site-total="${days}"`) : ''}`;
  }).join('') : '';

  return `<div class="religion-sec-head"><span>通用建筑</span></div>${coreRows}
    ${splitHtml}
    ${showOrg ? `<div class="religion-sec-head"><span>发源地建筑</span></div>${orgRows}` : ''}`;
}

export function bindReligionPanel(container) {
  if (!container || container.dataset.religionBound) return;
  container.dataset.religionBound = '1';
  container.addEventListener('click', (e) => {
    if (e.target.closest('[data-religion-unlock]')) {
      const r = unlockReligion();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    // v4.4.0 P3：面板内子 tab 切换（S.religion._tab 记忆）
    const tabEl = e.target.closest('[data-religion-tab]');
    if (tabEl) {
      if (S.religion) S.religion._tab = tabEl.getAttribute('data-religion-tab');
      renderReligionPanel(container);
      return;
    }
    // v5.2.25：线页签内二级页签（建筑 / 宗室 / 编年史）切换
    const subEl = e.target.closest('[data-religion-subtab]');
    if (subEl) {
      religionLineSub = subEl.getAttribute('data-religion-subtab');
      renderReligionPanel(container);
      return;
    }
    const bEl = e.target.closest('[data-building-build]');
    if (bEl) {
      const r = buyBuilding(bEl.getAttribute('data-building-build'));
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    // v4.8.7：共同香火通用建筑开工
    const cbEl = e.target.closest('[data-core-build]');
    if (cbEl) {
      const r = buyCoreBuilding(cbEl.getAttribute('data-core-build'));
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    // v4.8.7：分宗——一次性二选一，确认后另一路线永久封存
    const spEl = e.target.closest('[data-split-org]');
    if (spEl) {
      const raw = spEl.getAttribute('data-split-org').split(':');
      const lineId = raw[0];
      const orgId = raw[1];
      const o = FAITH_ORGS[orgId] || { name: orgId };
      const bd = BUILDINGS.find(x => x.org === orgId);
      const ask = `确认让「${o.name}」成为本线正统？\n\n${bd ? traitBlessLabel(bd.trait) : ''}\n另一条路线将永久封存。`;
      if (typeof window === 'undefined' || typeof window.confirm !== 'function' || window.confirm(ask)) {
        const r = splitLine(lineId, orgId);
        if (!r.ok && toastFn) toastFn(r.reason);
        else if (toastFn) toastFn(`已分宗：${o.name}`);
      }
      renderReligionPanel(container);
      return;
    }
    const uEl = e.target.closest('[data-org-upg]');
    if (uEl) {
      const r = upgradeOrg(uEl.getAttribute('data-org-upg'));
      if (!r.ok && toastFn) toastFn(r.reason);
      refreshReligionDuty();
      return;
    }
    const fEl = e.target.closest('[data-org-feed]');
    if (fEl) {
      const orgId = fEl.getAttribute('data-org-feed');
      const r = feedChips(orgId, 'all');
      if (!r.ok) { if (toastFn) toastFn(r.reason); return; }
      refreshReligionDuty();
      return;
    }
    // v4.2.0 组织时代：圣龛扩容（FP 容量，自商店收拢）
    const vEl = e.target.closest('[data-religion-vault]');
    if (vEl) {
      const r = buyFaithVault();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    if (e.target.closest('[data-religion-seal]')) {
      const r = upgradeSeal();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    if (e.target.closest('[data-religion-toggle]')) {
      const r = toggleTemple();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    if (e.target.closest('[data-religion-temple]')) {
      const r = buyTemple();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    if (e.target.closest('[data-religion-praise]')) {
      const r = praiseSun();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    if (e.target.closest('[data-religion-transcend]')) {
      const r = transcendNow();
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    const sEl = e.target.closest('[data-religion-sanctum]');
    if (sEl) {
      const r = buySecretSanctum(sEl.dataset.religionSanctum);
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    // 手动发起宗室对决
    const duelEl = e.target.closest('[data-rival-duel]');
    if (duelEl) {
      const r = duelRivalry(duelEl.dataset.rivalDuel);
      if (!r.ok) { if (toastFn) toastFn(r.reason); return; }
      refreshReligionDuty();
      return;
    }
    // v4.6.28：朝圣者招募 / 停供（v4.6.66：解散入口移除——停用开关已覆盖停用需求）
    const asgEl = e.target.closest('[data-duty-recruit]');
    if (asgEl) {
      const r = recruitPilgrim(asgEl.dataset.dutyRecruit);
      if (!r.ok && toastFn) toastFn(r.reason);
      // v4.6.66（用户 12-05 第 6 条）：招募后左侧班组自动切到「宗室」子页
      if (r.ok && typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('crew:switch-subtab', { detail: { tab: 'faith' } }));
      }
      if (r.ok) refreshReligionDuty();
      return;
    }
    // v4.6.65（用户 12-05）：宗室运行开关（圣所同款滑块）——data-org-toggle；data-duty-off 旧钩子兼容
    const togEl = e.target.closest('[data-org-toggle],[data-duty-off]');
    if (togEl) {
      const duty = S.religion && S.religion.duty;
      if (duty) {
        const orgId = togEl.dataset.orgToggle || togEl.dataset.dutyOff;
        if (!orgActive(orgId)) { // v5.2.24：发源地未落成不可切换运行态
          if (toastFn) toastFn('发源地尚未落成');
          return;
        }
        duty.off[orgId] = !duty.off[orgId];
        save(S);
        // 原地更新滑块，不重建整块宗室面板，避免点击切换时闪烁
        refreshReligionDuty();
      }
      return;
    }
    // v3.15.0：斋志 · 残页寻访 / 战线推进 / 封存一键同步
    const rEl = e.target.closest('[data-chron-relic]');
    if (rEl) {
      const r = buyRelicPage(rEl.dataset.chronRelic, Number(rEl.dataset.chronIdx));
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    const stEl = e.target.closest('[data-chron-step]');
    if (stEl) {
      const r = advanceStep(stEl.dataset.chronStep, stEl.dataset.chronStepid);
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    const syEl = e.target.closest('[data-chron-sync]');
    if (syEl) {
      const r = syncSealed(syEl.dataset.chronSync);
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    const rpEl = e.target.closest('[data-chron-recap]');
    if (rpEl) {
      const eraAttr = rpEl.dataset.chronEra;
      const r = recapEra(rpEl.dataset.chronRecap, eraAttr !== undefined ? parseInt(eraAttr, 10) : null);
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
    const wbEl = e.target.closest('[data-world-buy]');
    if (wbEl) {
      const r = buyWorldProducer(wbEl.dataset.worldBuy);
      if (!r.ok && toastFn) toastFn(r.reason);
      renderReligionPanel(container);
      return;
    }
  });
}
