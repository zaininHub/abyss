// v4.6.3 重构：把 run 内 155 个 window.__qa 钩子从 main.js 抽成独立模块。
// 只注入 5 个 main.js 本地闭包 + 一个 wakeLock getter，其余函数在这里自行 import，
// 这样 QA 面成为可审查的单一文件，main.js 只剩一行装配。
import { ACHIEVEMENT_IDS, achievementProgress, achievementCatStats, evaluateAchievements } from '../core/achievementRegistry.js';
import { AI_ACTIONS, AI_ACTION_GROUPS, AI_ACTION_IDS, AI_ACTION_SWITCH_KEYS, ALL_OFF_SWITCH_KEYS } from '../core/aiActionRegistry.js';
import { FLOW_PHASES, flowErrors, flowLedger, flowStats, runFlows } from '../core/flowEngine.js';
import { epDepletionSec, fmtDepletionEta } from '../core/format.js';
import { LINE_RULE_LABELS, allLineRuleKeys, lineFlag, lineRule } from '../core/lineRules.js';
import { ORCHESTRATION_MODES, SCHEDULE_UNLOCK, TIDE_ORCHESTRATION, TIDE_PHASE_NAMES, chooseOrchestrationAutoTide, chooseOrchestrationMode, effectiveMode, effectiveModeId, orchestrationMult, orchestrationSchedule, orchestrationState, orchestrationSummary, orchestrationUnlocked, resetOrchestrationSchedule, scheduleCustomized, scheduleUnlocked, setOrchestrationAutoTide, setOrchestrationMode, setOrchestrationPhaseMode, toggleOrchestrationAutoTide } from '../core/orchestration.js';
import { PANEL_DIRTY_ON_START, PANEL_KEYS } from '../core/panelKeys.js';
import { allPanels, panelErrors } from '../core/panelRegistry.js';
import { getTechs } from '../core/provider.js';
import { researchMult } from '../core/research.js';
import { DEFAULT_RESONANCE, RESONANCE_FOCI, RESONANCE_TUNING, RESONANCE_UNLOCK, resonanceMult, resonanceEffectMult, resonanceState, resonanceSummary, resonanceUnlocked, setResonanceEnabled, setResonanceFocus, toggleResonanceEnabled, chooseResonanceOption, resonanceTideFocus, resonanceEffectiveFocus, resonanceTideRate, resonancePhaseMatches } from '../core/resonance.js';
import { RESOURCE_DISCOVERY, RUN_RUNTIME_KEYS, clampCappedResources } from '../core/stateSchema.js';
import { getStorylineEvents, getStorylinePets, validateEvent } from '../core/storylineContent.js';
import { loadStoryline } from '../core/storylineManager.js';
import { FRAME_PHASES, runSystems, systemErrors, systemStats } from '../core/systemScheduler.js';
import { ACHIEVEMENTS } from '../data/achievements.js';
import { BALANCE } from '../data/balance.js';
import { CHAPTERS } from '../data/chapters.js';
// v5.2.10（12-12 ch6）：本章 featured 玩法只读钩子——自动玩家要知道「这章主角是谁」，
//   才能像真人一样把主线资源放在经济之前（宗教章不能为了省 EP 把圣所永久关掉，
//   否则 faith / devotion / 朝圣者 / 编年史 / 超验全部停摆，本章 4 项职守永远清不掉）。
import { rhythmOf as chapterRhythmOf } from '../data/chapterRhythm.js';
import { ETERNALS } from '../data/eternals.js';
import { PETS } from '../data/pets.js';
import { POLICY_GROUPS, policyMult } from '../data/policies.js';
import { faithCap, templeCost } from '../data/religions.js';
import { chapterTasks } from '../data/tasks.js';
import { UPGRADES } from '../data/upgrades.js';
import { AI_CREW_REQUIRED_IDS, actionAvailable, actionCounts, activateAutoBuild, activateAutoFeed, autoFeedActivable, activateAutoMem, autoMemActivable, allOffActions, assistantBuyState, assistantCost, assistantCount, autoBuildActivable, buyAssistant, crewBoundTotal, crewIdle, crewOf, crewSizeOf, groupRankOf, maxCycleCrewDemand, recordAction, setAiSwitch, setCrew, stalledActions, totalActionCount } from '../modules/ai.js';
import { crewStateMeta } from '../modules/crew.js';
import { anchorDone, petsModuleUnlocked, starChartUnlocked } from '../modules/disclosure.js';
import { addEp, atriumDrainPerSec, bulkCostCalc, esCost, clampRunResourceBalances, clickMult, computeCps, corruptionCap, cpsBreakdown, dmCap, epStorageCap, esGain, prestigeGain, prestigeNeed, probeFlowPerSec, ptCap, rpCap, rpProdPerSec, staffOutputPerSec, staffSalaryPerSec, totalDrainPerSec, unitCost, vehicleEpPerDm, vehicleRateMult } from '../modules/economy.js';
import { eventPool } from '../modules/events.js';
import { GALAXIES, galaxyUnlocked, galaxyCost } from '../modules/expedition.js';
import { applyOffline } from '../modules/offline.js';
import { ptHatchUpgCost } from '../modules/pets.js';
// v5.2.9（12-12 ch4 死锁取证）：圣所 EP 消耗只读钩子——自动玩家要像真人一样判断
//   「养不养得起圣所」（收入 vs 消耗），测试侧不能复制折算公式，必须读产品真源。
import { faithDrainPerSec, templeEpPerUnit, templeDrainAtLevel } from '../modules/religions.js';
import { relicGateRate, dutyFpDrainPerSec } from '../modules/faithChronicle.js';
// v5.2.11（12-13 ch8 实锤）：船坞 6 个「建造」按钮**永远不带 disabled**（产品只在 buildShip 里校验），
//   自动玩家无法从 DOM 判断哪艘买得起 → 只能读产品真源 shipCost + SHIPS 的 power 来挑「付得起的最强舰」。
import { shipCost } from '../modules/galacticWar.js';
import { delveActive, startDelve, stopDelve } from '../modules/delve.js';
import { SHIPS } from '../data/galacticWar.js';
import { canPrestige, doPrestige } from '../modules/prestige.js';
import { claimProject, maxProjects } from '../modules/projects.js';
import { buyRiftLevelTech, riftEtaSec, riftLevelOf, riftLevelTech, riftNextSec } from '../modules/rift.js';
import { RESEARCH_RES_ANCHORS, RP_GROUPS, buyResearchUpgrade, buyUpgrade, researchResourceUnlocked, researchUpgCost } from '../modules/shop.js';
import { chapterTasksReady, prestigeTasksReady, taskProgress } from '../modules/tasks.js';
import { currentChapter as storyCurrentChapter } from '../modules/story.js';
import { buyEternal, buyTech } from '../modules/tech.js';
import { aiSuggestedProfession, autoAssignThreads, bindThread, canBind, converterCapacity, converterLoad, converterThreadBoost, converterUnlocked, leaderCount, leaderGlobalMult, leaderLvOf, releaseAllThreads, rollProfession, threadBindOutputFactor, threadBindSalaryFactor, threadLevelFromXp, tickThreads, unbindThread, unlockedConverterIds } from '../modules/threadBinding.js';
import { vehicleDmPerMin } from '../modules/vehicles.js';
import { FRAME_DEPS_KEYS } from '../systems/frameSystems.js';

export function buildQaSurface(local) {
  const { WAKE_LOCK_SUPPORTED, doClick, prestigePanelVisible, render, switchTab } = local;
  return {
 applyOffline, doPrestige, canPrestige, prestigeTasksReady, chapterTasksReady, chapterTasks, taskProgress, storyCurrentChapter, computeCps, cpsBreakdown, epStorageCap, prestigeNeed, prestigeGain, totalDrainPerSec, staffSalaryPerSec, staffOutputPerSec,
    rpCap, dmCap, ptCap, // v3.4.4 反馈①：三仓库上限（逐级扩容）测试钩子
    faithCap, // v3.5.0 ②：FP 上限（已从圣所搬到誓约圣龛）测试钩子
    faithDrainPerSec, templeEpPerUnit, // v5.2.9：圣所 EP 消耗 / 单位 FP 折算（自动玩家判断养不养得起）
    templeDrainAtLevel, // v5.2.11：关态下「假设开着」的实付 EP 消耗（关着不等于免费）
    templeCost, // v5.2.9：圣所下一级实价（自动玩家「想买的东西比上限贵 → 先扩容」的真源）
    // v5.2.10（12-13 ch6）：FP 经济两条只读钩子——自动玩家判断「招得起朝圣者吗」。
    //   relicGateRate = 圣所+香火的潜在 FP 产率（残页显形门就是拿它比 gateRate）；
    //   dutyFpDrainPerSec = 现有宗室线程每秒吃的 FP（每名朝圣者 0.1/s，见 data/faithCampaigns DUTY）。
    relicGateRate, dutyFpDrainPerSec, shipCost, SHIPS,
    chapterFeatured: (ch) => (chapterRhythmOf(ch) || {}).featured || null, // v5.2.10：本章主角玩法（节奏表同源）
    atriumDrainPerSec, // v5.2.9：灵感工坊 EP 消耗（同口径：判断 RP 产能养不养得起）
    crewStateMeta, // v4.0.0 ④：全局薪资状态真源转为只读 QA 钩子（面板不再展示状态行，但机制仍可查询）
    rpProdPerSec,
    riftEtaSec, riftNextSec, // v3.3.5 反馈③：裂隙倒计时/下次间隔（测试钩子）
    vehicleEpPerDm, vehicleRateMult, probeFlowPerSec, vehicleDmPerMin, // v3.3.6：探采汇率/乘区/结算口径（测试钩子）
    bulkCostCalc, unitCost, // v3.6.4 ④：粮仓首购价（卡面/实付同口径）
    riftLevelOf, riftLevelTech, buyRiftLevelTech, // v3.6.4 ①：裂隙等级只认科技
    // v3.3.0 线程绑定系统 QA 钩子
    petsModuleUnlocked, // v3.7.2 ①：异兽模块与顶栏 PT 同口径的唯一解锁判定
    starChartUnlocked, // v3.12.9：星图解锁唯一判定源（宠物在前）
    prestigePanelVisible, // v3.7.3 ⑤：晋升模块与 P3 阶段门控同源
    threadBind: { bindThread, unbindThread, autoAssignThreads, releaseAllThreads, leaderCount, leaderGlobalMult, leaderLvOf, canBind, converterThreadBoost, threadLevelFromXp, rollProfession, aiSuggestedProfession, tickThreads,
      converterUnlocked, unlockedConverterIds, threadBindOutputFactor, threadBindSalaryFactor, converterCapacity, converterLoad }, // v3.6.3 ②③ / v3.6.5 ①~③：岗位解锁/系数/容量 QA 钩子 // v4.3.23 反馈①：levelUpLeader/leaderSalaryPerSec 下线
    // v3.7.0：核心抽象接线与 30 天浏览器推演所需的只读/纯函数钩子（不改变玩法）
    lineRule, lineFlag, allLineRuleKeys, LINE_RULE_LABELS,
    // v3.8.0：资源流引擎与效能编排（QA / 30 天推演数值守恒核对）
    runFlows, flowStats, flowLedger, flowErrors, FLOW_PHASES,
    // v3.9.0：控制流层（30 天推演核对「零异常 / 无漏帧 / 声明完整」）
    runSystems, systemStats, systemErrors, FRAME_PHASES, allPanels, panelErrors,
    orchestrationUnlocked, orchestrationState, effectiveModeId, effectiveMode,
    orchestrationMult, orchestrationSummary, setOrchestrationMode,
    chooseOrchestrationMode, chooseOrchestrationAutoTide,
    setOrchestrationAutoTide, toggleOrchestrationAutoTide, ORCHESTRATION_MODES, TIDE_ORCHESTRATION,
    // v3.9.0：潮汐预案（自定义排班表）QA / 30 天推演钩子
    TIDE_PHASE_NAMES, SCHEDULE_UNLOCK, scheduleUnlocked, orchestrationSchedule,
    scheduleCustomized, setOrchestrationPhaseMode, resetOrchestrationSchedule,
    getStorylineEvents, getStorylinePets, validateEvent, eventPool,
    loadStoryline, maxProjects, corruptionCap, policyMult, researchMult,
    // v3.10.2：反馈清单 QA 钩子（净流预估 / 资源门控 / 上限重置）
    fmtDepletionEta, epDepletionSec, clampRunResourceBalances, researchResourceUnlocked,
    RESEARCH_RES_ANCHORS, RUN_RUNTIME_KEYS, clampCappedResources, anchorDone,
    researchUpgCost, RP_GROUPS, UPGRADES, BALANCE, PETS, POLICY_GROUPS,
    // v3.10.0：成就注册表 / 状态清单 / 相位共鸣 QA 钩子
    // v3.14.0：补成就分类统计（面板 chips 同口径，QA 可直接核对各类 x/y）
    ACHIEVEMENTS, ACHIEVEMENT_IDS, evaluateAchievements, achievementProgress, achievementCatStats,
    RESOURCE_DISCOVERY, PANEL_KEYS, PANEL_DIRTY_ON_START, FRAME_DEPS_KEYS,
    // v3.11.0：自动化动作声明层 / 助手占编（30 天浏览器推演核对「声明→占编」与长期续航）
    AI_ACTIONS, AI_ACTION_IDS, AI_ACTION_SWITCH_KEYS, AI_CREW_REQUIRED_IDS,
    ALL_OFF_SWITCH_KEYS, AI_ACTION_GROUPS, maxCycleCrewDemand, crewSizeOf, groupRankOf,
    crewOf, crewBoundTotal, crewIdle, setCrew,
    assistantCount, assistantCost, assistantBuyState, actionCounts, totalActionCount,
    stalledActions, actionAvailable, autoBuildActivable, getTechs, buyTech,
    ETERNALS, esCost, buyEternal, esGain, // v4.2.6：分章节推演自动玩家消费 ES 的产品真实入口（esCost 为 economy 单参包装，读 S.eternal 同产品读侧）；v4.2.8：esGain 供推演按晋升时点累计 ES 奖励（原来 QA 未导出，prestigeEsGain 恒 0，预算校验 esDelta 失真）
    GALAXIES, galaxyUnlocked, galaxyCost, ptHatchUpgCost, // v4.6.1：中期系统（星图/异兽）只读 QA 钩子；v5.2.24 暴露成本读侧
    CHAPTERS, // v4.2.6：分章节推演读「下一章 cond 已满足」判定憋晋升恢复点（产品真源，不复制条件）
    RESONANCE_FOCI, RESONANCE_TUNING, RESONANCE_UNLOCK, DEFAULT_RESONANCE,
    resonanceUnlocked, resonanceState, resonanceSummary, resonanceMult, resonanceEffectMult, resonanceTideRate, resonancePhaseMatches,
    setResonanceEnabled, toggleResonanceEnabled, setResonanceFocus, chooseResonanceOption, resonanceTideFocus, resonanceEffectiveFocus,
    // v4.3.1 反馈⑥：浏览器保活开关状态 QA 钩子（只读，行为走按钮真实点击）
    WAKE_LOCK_SUPPORTED, keepAwakeActive: () => !!local.getWakeLock(),
    // v3.7.0 30 天 mock 推演：自动玩家只调用产品真实入口，禁止直接写 S 伪造进度
    sim: { doClick, buyUpgrade, switchTab, render, clickMult, addEp, canPrestige, doPrestige,
      claimProject,
      // v5.2.11（12-13 ch11 实锤）：深潜「下潜 / 上浮」的产品真实入口。
      //   深潜每周期按产出比例吃 EP（0.12+0.03×层深），并每周期 +0.6%×层深的腐化；
      //   自动玩家如果一直开着下潜，经济会被腐化罚则 + 反复主动净化拖死（实测 ch11
      //   750 天 cps 卡在 6K、chEp≈0）。真人会「够钱才下潜、腐化高了就上浮」。
      delveToggle: () => (delveActive() ? stopDelve() : startDelve()),
      buyResearchUpgrade, // v5.2.9：研究点升级的产品真实入口（RP 满仓时的正常出口，自动玩家要用）
      // v3.11.0：AI 自动化的产品真实入口（推演不直接写 S 伪造进度）
      buyAssistant, setAiSwitch, allOffActions, recordAction, activateAutoBuild, activateAutoFeed, autoFeedActivable, activateAutoMem, autoMemActivable }, // v3.8.0：30 天推演自动玩家经产品真实入口领取任务，验证任务链路可达
  
  };
}
