// 分章节测试体系 · 共享自动玩家层（v4.2.6 反馈②，从 tests/v3110-30day-browser.mjs 抽取）
//
// 职责：把 v3110 的自动玩家骨架（候选集收集 / __runBatch 决策循环 / __numericProbe 定点探针）
//       抽成可被 page.evaluate(playerInit, config) 注入的自包含函数，v3110 与分章节推演共用。
//
// 纪律（不可违反）：自动玩家只调用产品真实入口（window.__qa.sim.* / __qa.*），
//       不直接写 S 伪造进度。决策骨架与 v3110 原 __runBatch 逐字一致，仅做参数化：
//       - prestigeGapTicks：两次晋升的最小间隔（默认 20 tick = 1/3 游戏日，v4.4.0 按 60 tick/日换算）；
//       - goalChapter / maxDays：分章节推演的目标章与单章模拟天上限（仅记录于 __playerCfg，
//         供 run-range.mjs 超时判定与报告读取；章节推进本身由产品帧系统真实驱动）。
//
// 注入方式：await page.evaluate(playerInit, cfg) —— 函数体序列化后在页面执行，
//       因此内部只允许引用 window.* 与参数，不允许引用 Node 侧闭包 / import。

/**
 * 页面运行期初始化：__stats 统计器、升级候选集、__runBatch 决策循环、__numericProbe 探针。
 * 必须在 gotoAndSettle() 之后、第一次 __runBatch 调用之前执行。
 */
export function playerInit(cfg = {}) {
  const PRESTIGE_GAP = Number(cfg.prestigeGapTicks || 20);
  window.__playerCfg = { skipChapterTick: !!cfg.skipChapterTick,
    prestigeGapTicks: PRESTIGE_GAP,
    goalChapter: cfg.goalChapter != null ? String(cfg.goalChapter) : null,
    maxDays: Number(cfg.maxDays || 0) || null,
    label: cfg.label || 'default',
    // v4.2.6 校准③：分章节推演传 true = 未推进到目标章前憋晋升（真人冲章节策略）；
    // v3110 不传（falsy）= canPrestige 即升，行为不变。
    holdPrestigeUntilAdvanced: !!cfg.holdPrestigeUntilAdvanced,
    // v4.3.5：rush 章（晋升门槛章）保持 8 游戏小时 gap 快速晋升（见 __runBatch 晋升段注释）
    rushCfg: !!cfg.rushCfg,
    // v4.3.6：目标章（N+1）进入门槛 minDays——hold gap 自适应依据（run-range 从
    //   产品 chapters.js 读入；v3110 不传 → 默认 5 保持旧行为 300）。
    nextMinDays: Number(cfg.nextMinDays || 5),
    // v5.2.7：给子玩法预留的 EP 比例（按上限算）。0 = 旧行为（产能优先，子玩法自生自灭）。
    subReserveRatio: cfg.subReserveRatio == null ? 0 : Number(cfg.subReserveRatio),
  };
  // v4.3.6：hold gap 自适应拉伸（晋升驻留死锁修复）。晋升回拨 chapterEnteredAt=now-1d
  //   （prestige.js）→ daysIn 峰值 = gap/60 + 1（v4.4.0：1 游戏日 = 60 tick）；旧固定
  //   300（5 游戏日）峰值 6.0，进 minDays 7 的章（ch16/17/18）永不推进。
  //   公式：gap = max(300, minDays·60 + 20) 保证峰值 = minDays + 1.33 天 ≥ minDays
  //   （+1/3 游戏日缓冲防边界 tick 抖动）。
  const HOLD_GAP = Math.max(300, Math.ceil(window.__playerCfg.nextMinDays * 60) + 20);
  const S = window.S, q = window.__qa;
  window.__prodCands = q.UPGRADES.filter(u => u.cps > 0 && /^基础产出\+/.test(u.desc || ''));
  window.__capCands = q.UPGRADES.filter(u => ['reserve_bin', 'storage'].includes(u.id));
  window.__tickCount = 0;
  window.__lastPrestigeTick = -9999;
  window.__orchSeq = ['output', 'research', 'abyss', 'balanced'];
  window.__orchIdx = 0;
  window.__scheduleEdits = 0;
  window.__resFoci = ['ep', 'rp', 'pt', 'dm'];
  window.__resFocusIdx = 0;
  window.__lastResLayers = 0;
  window.__lastResPhase = -1;
  window.__stats = { buys: 0, clicks: 0, buyFails: 0, capStalls: 0, errors: [],
    orchSwitches: 0, orchChecks: [], claims: 0, scheduleEdits: 0, scheduleChecks: [],
    resonanceEnables: 0, focusSwitches: 0, resonanceChecks: [], layerSamples: [],
    phaseDecays: 0,
    // v3.11.0：AI 自动化长期推演统计（全部经产品真实入口产生）
    aiBuys: 0, aiBuyFails: 0, aiSwitchToggles: 0, aiStallTicks: 0,
    aiBuildActivations: 0, aiTechBought: 0, aiLedgerSamples: [],
    // v4.4.0：章节内容覆盖采样（只读产品真实状态，用于报告「本章新系统是否被玩到」）
    content: { techCount: 0, unlockedBuildings: 0, techTotal: 0, pets: 0, policyPicks: 0,
      expeditionsDone: 0, eternals: 0, relics: 0, vehicles: 0, purifiers: 0, ptHatchLv: 1,
      maxPrestige: 0, maxEs: 0, maxCps: 0, maxEp: 0, religion: false, branch: null,
      resonanceEnabled: false, bazaarTrades: 0, mirrorContract: false, crossroad: null,
      transcendLevel: 0, eventsSeen: 0, totalBuys: 0, totalClicks: 0, projectsDone: 0,
      aiAssistants: 0, aiActions: 0, riftsSealed: 0, petsBought: 0, petsEver: 0, hatchBought: false,
      religionWake: false, templeBuys: 0, eternalBuys: 0, expeditionLaunches: 0 },
  };

  // v4.4.0：把「这一章真实玩到了哪些系统」采样进 __stats.content。
  // 只在每批末尾调用一次（天粒度足够），不参与任何决策 —— 纯观测，不写 S。
  const sampleContent = () => {
    try {
      const S2 = window.S, qq = window.__qa, c = window.__stats.content;
      c.techCount = Object.keys((S2 && S2.tech) || {}).length;
      c.unlockedBuildings = Object.keys((S2 && S2.unlockedBuildings) || {}).length;
      c.techTotal = c.techCount + c.unlockedBuildings;
      c.pets = Object.keys((S2 && S2.pets) || {}).length;
      c.petsEver = Math.max(c.petsEver || 0, c.pets); // 覆盖判定：曾养过即算本节内容被真实游玩
      c.policyPicks = Object.keys((S2 && S2.policies) || {}).length;
      c.expeditionsDone = (S2 && S2.expeditionsDone) || 0;
      c.eternals = Object.keys((S2 && S2.eternal) || {}).length;
      c.eternalBuys = window.__stats.eternalBuys || 0; // v4.6.33：报告读真实购买计数（此前恒 0）
      c.relics = Object.keys((S2 && S2.relics) || {}).length;
      const up = (S2 && S2.upgrades) || {};
      c.vehicles = (up.scooter || 0) + (up.convoy || 0) + (up.orbital || 0) + (up.submersible || 0);
      c.purifiers = (up.purifier1 || 0) + (up.purifier2 || 0) + (up.purifier3 || 0);
      c.ptHatchLv = (S2 && S2.ptHatchLv) || 1;
      // v4.4.4 诊断：星图链（线程→裂隙→DM→深空→远征）
      c.dm = Math.round((S2 && S2.dm) || 0);
      c.pt = Math.round((S2 && S2.pt) || 0);
      c.cultists = ((S2 && S2.cultists) || []).length;
      c.deepSpace = !!(S2 && S2.tech && S2.tech.deep_space);
      c.hiresDiag = window.__stats.hires || 0;
      c.sealsDiag = window.__stats.riftSeals || 0;
      // v4.5.0：本章职守进度（诊断用；章节推进 = 职守全清 + 本章晋升一次）
      try {
        c.duties = (qq.chapterTasks ? qq.chapterTasks(S2.chapter) : []).map(t => ({
          id: t.id, hidden: !!t.hidden, goal: t.goal,
          p: qq.taskProgress ? qq.taskProgress(t, S2) : null,
          done: qq.taskProgress ? qq.taskProgress(t, S2) >= t.goal : false,
        }));
      } catch (e) { c.duties = []; }
      c.maxPrestige = Math.max(c.maxPrestige, (S2 && S2.prestige) || 0);
      c.maxEs = Math.max(c.maxEs, (S2 && S2.es) || 0);
      c.maxCps = Math.max(c.maxCps, qq.computeCps ? qq.computeCps() : 0);
      c.maxEp = Math.max(c.maxEp, (S2 && S2.ep) || 0);
      c.religion = !!(S2 && S2.religion && S2.religion.unlocked);
      c.branch = (S2 && S2.religion && S2.religion.branch) || c.branch;
      c.templeBuys = Math.max(c.templeBuys, (S2 && S2.religion && S2.religion.temple) || 0);
      if (qq.resonanceUnlocked && qq.resonanceState) {
        c.resonanceEnabled = c.resonanceEnabled || !!(qq.resonanceUnlocked(S2) && qq.resonanceState(S2).enabled);
      }
      c.bazaarTrades = (S2 && S2.bazaar && S2.bazaar.trades) || 0;
      c.mirrorContract = !!(S2 && S2.mirrorRun && S2.mirrorRun.contract);
      c.crossroad = (S2 && S2.crossroad) || null;
      c.transcendLevel = (S2 && S2.religion && S2.religion.transcend) || 0;
      // v4.6.19：8~18 章覆盖采样（镜像科技 / 议会席位 / 深潜 / 信仰）
      c.mirrorTech = Object.values(((S2 && S2.mirror && S2.mirror.techs) || {})).reduce((a, v) => a + (v || 0), 0);
      c.council = !!(S2 && S2.mirrorRun && S2.mirrorRun.council);
      c.delveXp = (S2 && S2.delve && S2.delve.xp) || 0;
      c.faith = Math.max(c.faith || 0, (S2 && S2.faith) || 0);
      c.eventsSeen = (S2 && S2.eventsSeen) || 0;
      c.totalBuys = (S2 && S2.totalBuys) || 0;
      c.totalClicks = (S2 && S2.totalClicks) || 0;
      c.projectsDone = (S2 && S2.projectsDone) || 0;
      c.riftsSealed = (S2 && S2.riftsSealed) || 0;
      c.aiAssistants = qq.assistantCount ? qq.assistantCount() : 0;
      c.aiActions = qq.totalActionCount && qq.actionCounts ? qq.totalActionCount(qq.actionCounts()) : 0;
    } catch (e) { /* 观测失败不影响推演 */ }
  };

  window.__runBatch = (ticks) => {
    const S = window.S, q = window.__qa, sim = q.sim, st = window.__stats;
    for (let i = 0; i < ticks; i++) {
      window.__tickCount++;
      window.__vt += 10000;
      window.__simT += 10000;
      window.__tick(window.__simT);
      // v4.3.5 rush 驻留臂：晋升门槛刚冲线的第一个 tick 武器化驻留期（自适应天数）——
      //   此期间 rushHoldForResidency 生效，自动玩家停晋升让 chapterEnteredAt 驻留计时
      //   走完 minDays，章节推进后 run-range 的完成判据（章内再晋升 1 次）由恢复的
      //   rush 快升在 8h gap 内完成。臂只在首次跨过门槛时装填一次（防反复重置）。
      //   v4.3.6：驻留时长读 nextMinDays（与 HOLD_GAP 同源），不再是硬编码 300。
      if (window.__playerCfg.rushCfg && window.__residencyUntilTick == null) {
        const pr = S.prestige || 0;
        const goal = Number(window.__playerCfg.goalChapter) || 0;
        // 下一章晋升类门槛（与 chapters.js 同源的最小内联：7→40 / 13→130 / 14→260 顺延链）
        const RUSH_GATES = { 8: 40, 14: 130, 15: 260 };
        const gate = RUSH_GATES[goal];
        if (gate != null && pr >= gate) {
          const resid = Math.ceil(window.__playerCfg.nextMinDays * 60) + 20; // minDays 驻留 + 1/3 游戏日缓冲
          window.__residencyUntilTick = window.__tickCount + resid;
        }
      }
      if (S.ep >= q.epStorageCap() * 0.999) st.capStalls++;

      // 每 6 tick（= 1 游戏分钟）做一次玩家决策
      // v5.2.7：节拍改读全局 tick 计数（原先读批内下标 i）——这样子玩家可以按 tick 逐帧插入
      //   （__runBatch(1) × 60 + __subTick()），决策频率与整批 60 tick 完全一致，不会因拆批变成 6 倍决策。
      if (window.__tickCount % 6 === 0) {
        // v4.4.0 时间基座修正后：1 游戏日 = 60 tick（10 分钟）。真人 10 分钟点击/购买
        //   远不止 1 次——每决策点做 6 次点击/购买，约合 60 次/游戏日，贴近活跃玩家强度。
        for (let k = 0; k < 6; k++) {
          try { sim.doClick(); st.clicks++; } catch (e) { if (st.errors.length < 12) st.errors.push('click:' + e.message); }
        }
        // v4.2.6 分章节补充：科技/建筑解锁/远征（全部产品真实入口；v3110 共用时行为不变——
        // 这些动作只在「买得起/点得动」时产生副作用，30 天推演同样受益）
        if (!window.__playerCfg.skipChapterTick) { try { window.__chapterTick && window.__chapterTick(); } catch (e) { /* 已在内部 catch */ } }
        // v3.8.0：真实玩家会领取已完成（pending）的任务；只走产品真实入口 claimProject
        try {
          for (const p of (S.projects || [])) {
            if (p.status === 'pending' && sim.claimProject(p)?.ok) st.claims++;
          }
        } catch (e) { if (st.errors.length < 12) st.errors.push('claim:' + e.message); }
        // v4.4.2 RP 农场（真人策略）：ch3 门槛是 5 科技 + 3 建筑 = 231 RP，
        //   RP 的唯一早期来源是「EP 溢出 → 蒸馏」（需 rp_vault）。真玩家会主动把 EP 顶在上限
        //   让溢出转 RP，而不是把 EP 全部花光。否则 rp 永远 0~1，techCount 卡死。
        const farmCap = q.epStorageCap();
        const needTechRp = window.__playerCfg.goalChapter >= 3 && Object.keys(S.tech || {}).length < 8 && (S.rp || 0) < 240;
        const haveVault = ((S.upgrades && S.upgrades.rp_vault) || 0) >= 1;
        // 农场前置：必须先买到矩阵存储库（RP 唯一入口），否则 EP 顶在 1.2 万小上限里
        // 既存不到 15 万买库、也换不到 RP，会锁死在原地（v4.4.3 实测 400 天 cps 5）。
        // 先把 EP 上限养到 70 万（够买最贵早期科技 6e5），再在满仓时农场 RP：
        // 否则会在 16 万小上限里农 160 天，RP 够了却买不起科技（v4.4.3 实测 techs 只到 2）。
        // v5.2.7（12-12 ch4/5 校准）：农场期仍允许在贴近上限时买仓储。
        //   旧注释（见上）本来就写着「农场期只停生产件，仍允许买仓储」，但代码里 capCands 分支
        //   带着 !rpFarming 守卫，导致农场期一个仓储都不买 —— 实测 ch4 D300~D372 buys 冻在 100、
        //   EP 长期贴顶、溢出的产量全部作废（3.99e6≈5.5% 产量）。仓储是唯一能抬高上限的合法消费，
        //   不买它等于把「EP 溢出」诊断项固定在 FAIL。
        const rpFarming = needTechRp && haveVault && farmCap >= 7e5 && S.ep >= farmCap * 0.9;
        // v5.2.11（12-13 ch8 实锤 · **星战线整章哑火的总开关**）：
        //   `unlocks.hasAnchor('pt')` = `pt > 0 || upgrades.pt_vault >= 1`，它是「异兽」与「星图」
        //   两个 tab 的**唯一**入口开关（switchTab 里对 expedition 直接 return）。
        //   而 pt 是本局资源、`pt_vault` 又在 RUN_RESET_KEYS 里 —— **每次晋升两个 tab 同时消失**。
        //   现场：ch8 跑到 D438，pt=0 / pt_vault=undefined / resDiscovered.pt=false，
        //   子玩家的星际驱动每帧 switchTab('expedition') 被静默拒绝（tabMiss），
        //   faction 恒 null、星区只有 local、raidsRepelled=0 → 3 条引导一条都动不了 → 整章判死
        //   （旧报告 ch7~9 advancedDay=null 也是这条）。
        //   产品给的复原路径：买「饵料仓库」pt_vault（EP 计价，1.6e5 起）→ 锚点回来。
        //   真人一定会点（不然异兽/星图都进不去），所以这里按「每次晋升后重建锚点」处理。
        try {
          const ptOk = (S.pt || 0) > 0 || (((S.upgrades && S.upgrades.pt_vault) || 0) > 0);
          const goalCh = Number(window.__playerCfg && window.__playerCfg.goalChapter) || 0;
          if (!ptOk && goalCh >= 4) {
            const u = (q.UPGRADES || []).find(x => x.id === 'pt_vault');
            const c = u && q.bulkCostCalc(u, 1);
            if (u && Number.isFinite(c) && c <= S.ep) {
              const r = q.sim.buyUpgrade(u);
              if (!(r === false || (r && r.ok === false))) st.chapBuys++;
            }
          }
        } catch (e) { if (st.errors.length < 12) st.errors.push('ptAnchor:' + e.message); }
        // 农场期只停生产件，仍允许在贴近上限时买仓储：否则 EP 上限冻在 1.2 万，
        // rp_vault（15 万）与科技（EP 5 万起）永远买不起，RP 满了也没法换科技。
        for (let k = 0; k < 6; k++) try {
          const cap = q.epStorageCap();
          let pick = null;
          // v5.2.12：星图门票（下一站星系 EP 票价）。声明在 for 块顶层——下方 `if (!rpFarming)`
          //   块内赋值、块外的 wantBigEp 段引用（上一版写在块内 → 块外 TDZ/未定义 → 购买段全抛）。
          let ticketEp = 0;
          // v4.4.2 真人策略修正：**先生产、后扩容**。
          //   旧逻辑 EP>60% 上限就优先买仓，结果 EP 被反复压回 60% 以下，
          //   生产件（成本 ~55% 上限）永远差一点买不起 → cps 线性爬、购买停摆。
          //   真人只在「快到上限 / 什么都买不起」时才扩容，其余时间 EP 攒着买产能。
          if (!rpFarming) {
            let bestScore = Infinity;
            for (const u of window.__prodCands) {
              if ((S.upgrades[u.id] || 0) >= (u.maxLevel || Infinity)) continue;
              const c = q.bulkCostCalc(u, 1);
              // 留 3 分钟工资 + 5% 上限底仓，避免「买光 EP → 欠薪 → 线程流失 → 产能崩塌」
              const salary = q.staffSalaryPerSec ? q.staffSalaryPerSec() : 0;
              // v5.3：裂隙在场且 EP 已过封印成本 55% 时，把封印费当预留——
              //   否则「见钱就买产能」会把 EP 永远压在 sealCost 之下，首次封印永不发生
              //   （第 1~2 章引导链第 3 项 = 封印 1 次，直接卡死章节推进）。
              const sealReserve = (S.activeRift && (S.ep || 0) >= (S.activeRift.sealCost || Infinity) * 0.55)
                ? (S.activeRift.sealCost || 0) : 0;
              // v5.2.7（用户 12-12「自动玩家要像真人」）：给本章子玩法留一份预算。
              //   旧逻辑「见钱就买产能」会把 EP 压到 5% 底仓，子玩法按钮永远点不动——
              //   ch4 的 featured 是星际，实测 expeditionsDone=0、techs=1，等于本章主玩法没被玩。
              //   真人会把「本章要推进的那件事」的钱单独留出来，所以这里按上限比例预留，
              //   由子玩家（_subplayer.mjs）在同一 tick 内先花掉。
              // v5.2.9 补修（ch5 首轮实锤）：预留不能是「上限的固定比例」无脑生效——
              //   ch5 开局 EP 上限被扩容件推到 54211、cps 只有 3.95/s，0.15 比例的预留
              //   = 8132 EP ≈ 34 分钟收入，于是「攒不到预留 → 不买任何东西 → cps 不涨 →
              //   更攒不到」自我锁死（实测 D8~D12 EP 涨到 6669 仍 0 购买、cps 恒 3.95）。
              //   真人不会为「还不知道能不能凑齐的远征门票」无限死等：钱连预留线都摸不到时，
              //   先把 15% 降回 5% 底仓买产能；等 EP 真的攒过预留线，再恢复 15% 子玩法预算。
              let subRatio = window.__playerCfg.subReserveRatio == null
                ? 0 : window.__playerCfg.subReserveRatio;
              let subReserve = subRatio > 0 ? q.epStorageCap() * subRatio : 0;
              if (subRatio > 0 && (S.ep || 0) < subReserve * 1.05) subReserve = q.epStorageCap() * 0.05;
              // v5.2.12（12-14 ch5 实锤 · **星图门票与 EP 上限的结构矛盾**）：
              //   ch5 跑到 D437 时远征一次都没完成（expTotal 恒 16）→「本章远征三次」硬引导环死锁。
              //   现场：下一站火星票 ep:1e7，而 ch5 的 EP **上限峰值只有 6.42e6** ——
              //   上限都装不下票价，且子玩家「见钱就买产线」把余额长期压在 40~60% 水位。
              //   真人会为「本章新玩法」先扩容再攒钱，所以这里做两件事：
              //     ① ticketEp 并入 wantBigEp（下方）→ capStuck 驱动扩容，上限最终能超过票价；
              //     ② 上限已装得下票价时，把余额预留到票价（带滞回：够了就买票、不够不锁死产线）。
              //   逐站链（expedition.galaxyUnlocked）决定了「第一个未完成的星系」就是下一站。
              // 注意：此段在 `const chapNumEarly`（函数后段的星图段）声明之前执行，
              //   直接引用会命中 TDZ → 整段抛错被 catch 吞掉（本文件 624 行已记录同类坑）。
              //   这里就地取章号，不复用后段变量。
              const chNumTicket = parseInt(String(S.chapter), 10) || 1;
              try {
                for (const g of (q.GALAXIES || [])) {
                  if ((g.minChapter || 1) > chNumTicket) continue;
                  if ((S.galaxyDone || {})[g.id]) continue;
                  ticketEp = q.galaxyCost ? q.galaxyCost(g).ep : ((g.cost && g.cost.ep) || 0); // v5.2.24：读产品成本读侧（含倍率）
                  break; // 逐站链：按 GALAXIES 顺序，第一个未完成的就是下一站
                }
              } catch (e) { /* 星图未解锁时忽略 */ }
              // 只有上限真能装下票价时才预留，否则先靠 wantBigEp 扩容（防「攒不到→不买→cps 不涨」自锁）
              const ticketReserve = (ticketEp > 0 && q.epStorageCap() >= ticketEp * 1.02 && (S.ep || 0) < ticketEp)
                ? ticketEp : 0;
              // v5.2.12（12-14 ch3 链式实锤 · 第二例「本章主线按钮比子玩法预算贵」）：
              //   宗教章 guide2「立起圣所」是硬引导环，而圣所一级实价 3e5 EP，
              //   ch3 的 EP 上限被压到 1.03e6 → 给子玩法的 15% 预算只有 1.5e5，**永远买不起**；
              //   实测整章 560 天 subPlay.temples 恒 0、guideDone 断链（chain-4 ch3 卡死）。
              //   真人会为「本章主线的一个按钮」单独攒钱：上限装得下造价时把余额预留到造价，
              //   装不下就不预留（交给正常扩容路径，防「攒不到→不买→cps 不涨」自锁）。
              let templeReserve = 0;
              try {
                const featNow = typeof q.chapterFeatured === 'function' ? q.chapterFeatured(S.chapter) : null;
                const tLv = (S.religion && S.religion.temple) || 0;
                if (featNow === 'religion' && tLv < 1 && typeof q.templeCost === 'function') {
                  const tc = q.templeCost();
                  if (tc > 0 && q.epStorageCap() >= tc * 1.02 && (S.ep || 0) < tc) templeReserve = tc;
                }
              } catch (e) { /* 宗教未解锁时忽略 */ }
              const reserve = Math.max(q.epStorageCap() * 0.05, salary * 180, sealReserve, subReserve, ticketReserve, templeReserve);
              if (!Number.isFinite(c) || c > S.ep * 0.95 || S.ep - c < reserve) continue;
              const score = c / Math.max(u.cps, 1e-9);
              if (score < bestScore) { bestScore = score; pick = u; }
            }
          }
          // v5.2.9（12-12 ch4 实测）：真人「想买的东西比上限还贵 → 先扩容」。
          //   ch4 的深空探测要 5e6 EP，而 EP 上限被「结构性扩容 ×6 硬顶」压在 3.75M
          //   （economy.epStorageCap 时间基座口径）→ 净攒到上限也永远付不起，
          //   旧条件「EP ≥ 90% 上限才扩容」下 EP 长期在 40~50% 水位 → 一次都不扩 → 整章卡死。
          //   这里把「上限 < 某个还没买的关键 EP 目标」也算扩容信号，门槛降到 55% 水位。
          let wantBigEp = 0;
          try {
            for (const t of q.getTechs()) {
              if (S.tech && S.tech[t.id]) continue;
              const e = (t.cost && t.cost.ep) || 0;
              if (e > wantBigEp) wantBigEp = e;
            }
          } catch (e) { /* 科技表未就绪时忽略 */ }
          // v5.2.12（12-14 ch5）：下一站星图门票（火星 1e7）也是「想买但 EP 上限装不下」的大件，
          //   并入扩容信号 → capStuck 在 55% 水位就触发扩容，上限能长过票价（storage 无限级）。
          if (ticketEp > wantBigEp) wantBigEp = ticketEp;
          // v5.2.9：试过把「圣所下一级价」并入 wantBigEp（想让 ch3 早点扩容买圣所三级），
          //   实测无效且有害——扩容件本身也贵，capStuck 仍要求 EP 过 55% 上限，而主玩家
          //   「见钱就买产线」把 EP 长期压在 40~60% 水位，触发不了；反而让后续章节多扩了一次。
          //   结论：ch3 的节奏问题属于「职守目标超过了当章 EP 上限」的定价矛盾，按用户
          //   v5.2.8 口径「改职守、不动门控」处理（见 data/tasks.js 的 religion[0].guide3）。
          const capStuck = wantBigEp > cap && (S.ep || 0) >= cap * 0.55;
          if (!pick && (S.ep >= cap * 0.9 || capStuck)) {
            let best = Infinity;
            for (const u of window.__capCands) {
              if ((S.upgrades[u.id] || 0) >= (u.maxLevel || Infinity)) continue;
              const c = q.bulkCostCalc(u, 1);
              if (Number.isFinite(c) && c <= S.ep && c < best) { best = c; pick = u; }
            }
          }
          if (pick) {
            const r = sim.buyUpgrade(pick);
            if (r === false || (r && r.ok === false)) st.buyFails++; else st.buys++;
            // v4.4.3 真人化：穷时批量购买（×10 有 10% 折扣，真人会用），且一次决策最多连买 5 次，
            //   避免「每个决策点只买 1 件、产能被决策频率锁死」。
            if (r && r.ok !== false && (S.ep || 0) < q.epStorageCap() * 0.9) {
              for (let b = 0; b < 4; b++) {
                const r2 = sim.buyUpgrade(pick, 10);
                if (!r2 || r2.ok === false) break;
                st.buys++;
              }
            }
          }
        } catch (e) { if (st.errors.length < 12) st.errors.push('buy:' + e.message); }
        try {
          // v4.2.6 校准⑥（第五轮推翻「憋晋升」伪需求）：晋升只在 canPrestige 时发生，
          // 憋住不禁——真正的杠杆是晋升间隔（PRESTIGE_GAP）：间隔 8h 会在 need 刚过线就升，
          // 重置损失 > 收益（CPS 从百级重爬）；拉到 5 游戏天让 runEarned 攒到 need 的数倍
          // 再升，单次 ES 按 sqrt 曲线提升且不打断 CPS 里程碑冲刺（真人「攒一波再升」策略）。
          // holdPrestigeUntilAdvanced 语义随之修正为「间隔拉大开关」，v3110 不传=20 tick 行为不变。
          // v4.3.5：rushCfg=true（晋升门槛章 ch7/13/14 冲 prestige 40/130/260）时保持 20 tick
          //   快速晋升——5 游戏天 gap 下 130/260 级门槛数学不可达；重建随 unlockedBuildings
          //   跨局保留加快，快速攒 need 冲线后由后续章恢复正常 gap。
          // v4.3.6：hold gap 不再是字面量——HOLD_GAP 按 nextMinDays 自适应
          //   （v4.4.0：max(300, minDays·60+20)），晋升回拨 1 天后 daysIn 峰值必然跨过
          //   目标章 minDays 门槛（ch16/17/18 的 7 天驻留死锁修复）。
          const gap = window.__playerCfg.rushCfg ? PRESTIGE_GAP
            : window.__playerCfg.holdPrestigeUntilAdvanced ? HOLD_GAP : PRESTIGE_GAP;
          // v4.3.5 驻留死锁修复：晋升回拨 chapterEnteredAt=now-1d（prestige.js:86），
          // rush gap 8h 下每天晋升 3 次 → daysIn 恒 ~1.3 < minDays 5 → 章节永不推进
          // （ch7 实测 D46 pr149 远超门槛 40 仍卡 chapter=7）。修复：rush 模式下
          // 「本局已推进到目标章（条件已过）」后停 5 天晋升让驻留走完，再恢复快升收尾。
          const rushHoldForResidency = window.__playerCfg.rushCfg
            && window.__residencyUntilTick != null
            && window.__tickCount < window.__residencyUntilTick;
          // v4.4.2 真人策略：晋升会清空 RP/科技，而 ch2 的门槛正是「5 科技+3 建筑」。
          //   真人不会在「再攒几天就能推进」时晋升；只有当前章门槛必须靠晋升
          //   （ch1 的 pp、ch3 的 es）或卡住 20 游戏天才允许先晋升。
          const chapNow = parseInt(String(S.chapter || '1'), 10);
          const goalNow = Number(window.__playerCfg.goalChapter) || 0;
          const goalReached = goalNow > 0 && chapNow >= goalNow;
          const gateNeedsPrestige = chapNow === 1 || (S.es || 0) <= 0;
          // v4.4.3 真人策略修正：chapter>=2 时里程碑=晋升（ES/PP），与产品 gate 同向；
          //   章内晋升会清空 RP/科技，但 ch2 的 231 RP 若不晋升要 ≥76 线性天，超出 5~7 天目标，
          //   故 ch2+ 改为「攒够 need 就升」，由晋升后的高 cps 快跑内容门槛。
          const contentGate = false; // v4.4.4：ch2+ 不再强制晋升——晋升会清空仓储上限/科技/RP，
          //   长局攒 techCount 才是产品设计路径；300 天 stall 兜底防止真死锁。
          const stalled = (window.__stallTicks || 0) > 300 * 60;
          // v4.5.0：章节推进要求「本章职守全清 + 本章内至少晋升一次」。
          //   职守已清时不能再憋着——这一升正是打开下一章的那一下。
          const dutiesReady = !!(q.prestigeTasksReady && q.prestigeTasksReady());
          // v4.5.0 关键：本章已晋升过一次后，若章节条件还不满足（多在攒 tech/建筑），
          //   再晋升只会把进度清零（晋升清 tech/upgrades），必须停手等条件。
          //   例外：章节 cond 本身就吃 prestige（如第 7 章 prestige>=15）→ 继续晋升。
          const prestigedThisChapter = (S.prestige || 0) > (S.chapterPrestigeAt || 0);
          let condNow = false, condAfterPrestige = false;
          try {
            const cur = (q.CHAPTERS || []).find(c => String(c.id) === String(S.chapter));
            if (cur && typeof cur.cond === 'function') {
              condNow = !!cur.cond(S);
              if (!condNow) {
                const probe = Object.assign(Object.create(Object.getPrototypeOf(S)), S, { prestige: (S.prestige || 0) + 1 });
                condAfterPrestige = !!cur.cond(probe);
              }
            }
          } catch (e) { /* 条件求值失败按「不需要晋升」处理 */ }
          const gateNeedsMorePrestige = !condNow && condAfterPrestige;
          // v4.6.28 修复：condNow 已满足时不得 hold——晋升正是「打开下一章的那一下」
          //   （v4.5.0 注释本意）。原逻辑在「职守清+已晋升+cond 真」时仍 hold，推章只在
          //   晋升瞬间发生 → AI 死锁到 stalled 300 游戏天兜底（ch4 实测 688 天=晋升+300）。
          //   加 !condNow：条件已真时放行晋升，晋升瞬间即推章。
          // v5.2.8：**到达目标章之后也停晋升**——旧逻辑 goalReached 时放行，导致 ch2 推进到
          //   ch3 后又晋升 3 次；晋升清空 upgrades（RUN_RESET_KEYS 的本局投入）→ ch3 开局
          //   upgrades={}、EP 上限只剩 35K，而 8 条线程工资 9.6 EP/s 吃掉全部产出（点击 +1/次
          //   只有 0.1/s）→ EP 恒 8、购买 0 次、cps 从 3.5 掉到 0 → 整章 560 天死锁（实测）。
          //   语义：目标章已交付 = 本章内容已玩完，再晋升只是把刚建好的产能清零。
          const holdForGate = window.__playerCfg.holdPrestigeUntilAdvanced
            && (goalReached
              || (!gateNeedsPrestige && !contentGate && !stalled
                && dutiesReady && prestigedThisChapter && !gateNeedsMorePrestige && !condNow));
          if (window.__playerCfg.__pcProbe && window.__tickCount % 600 === 0) {
            try {
              const __st = (window.__stats = window.__stats || {});
              __st.pcProbe = __st.pcProbe || [];
              __st.pcProbe.push({ t: window.__tickCount,
                can: !!q.canPrestige(), hold: !!holdForGate, gap,
                duty: q.prestigeTasksReady ? !!q.prestigeTasksReady() : null,
                gate: q.prestigeGateOpen ? !!q.prestigeGateOpen() : null,
                gain: q.prestigeGain ? q.prestigeGain() : null,
                prestige: S.prestige || 0, cpa: S.chapterPrestigeAt || 0,
                chap: String(S.chapter || ''), collapsed: !!(S.collapsed || S._collapseAt || S._collapseChoicePending) });
            } catch (e) { /* probe */ }
          }
          if (q.canPrestige() && !rushHoldForResidency && !holdForGate
            && window.__tickCount - window.__lastPrestigeTick >= gap) {
            const esBefore = q.esGain ? q.esGain() : 0; // 本章该次晋升的 ES 奖励（esGain 为纯读函数）
            sim.doPrestige(null);
            window.__lastPrestigeTick = window.__tickCount;
            st.prestiges = (st.prestiges || 0) + 1;
            st.prestigeEsGain = (st.prestigeEsGain || 0) + esBefore; // v4.2.6 校准①：余额差不反映奖励（永恒消费），按晋升时点瞬时值累计
          }
        } catch (e) { if (st.errors.length < 12) st.errors.push('prestige:' + e.message); }
        // v3.11.0：AI 自动化长期覆盖——五项开关常开（只在被关掉时经产品入口补开），
        // 余额偏低且 EP 可负担时买 1 名助手；逐分钟采样台账用于守恒与可玩性评估。
        try {
          // v3.12.3 反馈⑦：面板取消 ON/OFF 开关，「占编 > 0」即开启——
          // 自动玩家改走同一产品入口 setCrew 绑定 1 名助手（不再直接写开关）。
          for (const id of q.AI_ACTION_IDS) {
            if (q.crewOf(id) > 0 || q.crewIdle() <= 0) continue;
            if (!q.actionAvailable(id)) continue;
            q.setCrew(id, 1); st.aiSwitchToggles++;
          }
          // 进阶动作不是默认解锁：经产品真实入口激活自动购建 / 购买「自动研究」科技，
          // 让长期推演真实覆盖到进阶自动化，而不是只跑基础三项。
          if (q.autoBuildActivable()) {
            const r = sim.activateAutoBuild();
            if (r && r.ok) st.aiBuildActivations = (st.aiBuildActivations || 0) + 1;
          }
          if (!S.tech.auto_tech) {
            const t = q.getTechs().find(x => x.id === 'auto_tech');
            if (t) {
              q.buyTech(t, null); // 产品入口内部自行判定前置与可负担，未满足时无副作用
              if (S.tech.auto_tech) st.aiTechBought = (st.aiTechBought || 0) + 1;
            }
          }
          // AI 购员也服从产品预留线（EP 上限比例），不能把自动化买到余额跌破保底。
          const aiBuy = q.assistantBuyState();
          const aiReserve = q.reserveLine ? q.reserveLine() : 0;
          if (q.assistantCount() < 24 && aiBuy.afford && S.ep - aiBuy.cost >= aiReserve) {
            const r = sim.buyAssistant();
            if (r && r.ok) st.aiBuys++; else st.aiBuyFails++;
          }
          if (q.stalledActions().length) st.aiStallTicks++;
          if (st.aiLedgerSamples.length < 240) {
            st.aiLedgerSamples.push({ t: window.__tickCount, assistants: q.assistantCount(),
              total: q.totalActionCount(q.actionCounts()),
              bound: q.crewBoundTotal() });
          }
        } catch (e) { if (st.errors.length < 12) st.errors.push('ai:' + e.message); }
      }

      // 效能编排：解锁后每 6 游戏小时轮换一次策略，同步核对 CPS 与倍率严格同口径
      if (q.orchestrationUnlocked(S) && window.__tickCount % 15 === 0) {
        const next = window.__orchSeq[window.__orchIdx % window.__orchSeq.length];
        window.__orchIdx++;
        const before = q.computeCps();
        const oldMode = q.effectiveModeId(S);
        q.setOrchestrationAutoTide(S, false);
        q.setOrchestrationMode(S, next);
        const after = q.computeCps();
        const oldMult = q.orchestrationMult('ep', { ...S, orchestration: { mode: oldMode, autoTide: false } });
        const newMult = q.orchestrationMult('ep', S);
        st.orchSwitches++;
        if (before > 0 && st.orchChecks.length < 200) {
          st.orchChecks.push({ from: oldMode, to: next, ratio: after / before, expect: newMult / oldMult });
        }
      }
      // v3.9.0「潮汐预案」：解锁后每 12 游戏小时经产品入口真实改写某一相位，
      // 随后开启随潮汐排班，让 tide-schedule 帧系统真实驱动生效策略翻转。
      if (q.scheduleUnlocked(S) && window.__tickCount % 30 === 0) {
        const phase = window.__scheduleEdits % 4;
        const modeId = window.__orchSeq[(window.__scheduleEdits + 4) % window.__orchSeq.length];
        const before = q.orchestrationSchedule(S).slice();
        if (q.setOrchestrationPhaseMode(S, phase, modeId)) {
          const after = q.orchestrationSchedule(S);
          st.scheduleEdits++;
          if (st.scheduleChecks.length < 60) {
            st.scheduleChecks.push({ phase, modeId, hit: after[phase] === modeId,
              othersKept: before.every((m, i) => i === phase || m === after[i]) });
          }
          window.__scheduleEdits++;
        }
        q.setOrchestrationAutoTide(S, true);
      }
      // v3.10.0「相位共鸣」：解锁后经产品真实入口开启、轮换焦点；
      // 逐帧由 tide-schedule 系统推进叠层，记录相位切换减半与四管线倍率同口径。
      if (q.resonanceUnlocked(S)) {
        const rs = q.resonanceState(S);
        if (!rs.enabled && q.toggleResonanceEnabled(S)) st.resonanceEnables++;
        if (window.__tickCount % 15 === 0) {
          const want = window.__resFoci[window.__resFocusIdx % window.__resFoci.length];
          window.__resFocusIdx++;
          if (q.setResonanceFocus(S, want)) st.focusSwitches++;
        }
        const cur = q.resonanceSummary(S);
        if (window.__lastResPhase >= 0 && rs.phase !== window.__lastResPhase
            && cur.layers < window.__lastResLayers) st.phaseDecays++;
        if (window.__tickCount % 720 === 0 && st.layerSamples.length < 200) {
          st.layerSamples.push({ t: window.__tickCount, phase: rs.phase, layers: cur.layers,
            focus: cur.focus, ep: q.resonanceMult('ep', S), side: q.resonanceMult('rp', S) });
        }
        if (window.__tickCount % 15 === 0 && st.resonanceChecks.length < 100) {
          // 对照组只关闭共鸣，不能动 projectsDone / prestige —— 否则会把编排解锁也一起关掉，
          // orchestrationMult 回落为 1，基准倍率消失（v3.10.0 灰度实测踩过）。
          const off = { ...S, resonance: { ...rs, enabled: false } };
          st.resonanceChecks.push(['ep', 'rp', 'pt', 'dm'].map(k => ({
            key: k, got: q.orchestrationMult(k, S),
            expect: q.orchestrationMult(k, off) * q.resonanceMult(k, S),
          })));
        }
        window.__lastResLayers = cur.layers;
        window.__lastResPhase = rs.phase;
      }
    }
    try { sim.render(); } catch (e) { if (st.errors.length < 12) st.errors.push('render:' + e.message); }
    // 章节停留计时（用于「别在该推进时晋升」的真人策略）
    {
      const chNow = parseInt(String(S.chapter || '1'), 10);
      if (window.__lastChapterSeen !== chNow) { window.__lastChapterSeen = chNow; window.__stallTicks = 0; }
      else window.__stallTicks = (window.__stallTicks || 0) + ticks;
    }
    sampleContent(); // v4.4.0：天末采样本章真实内容覆盖（只读）
    const S2 = window.S;
    const st2 = q.flowStats();
    // v5.2.2：CH 判定改为「主子资源不溢出 / 不不足 + 产出的子资源能推动本章子玩法」。
    //   逐日回传余额、上限、累计消耗与子玩法计数，全部只读 S / QA 真源，不伪造玩家进度。
    const capOf = (fn) => (typeof fn === 'function' ? Number(fn.call(q)) || 0 : 0);
    const sumObj = (o) => Object.values(o || {}).reduce((a, v) => a + (Number(v) || 0), 0);
    return {
      content: { ...st.content },
      res: { ep: S2.ep || 0, rp: S2.rp || 0, pt: S2.pt || 0, dm: S2.dm || 0, faith: S2.faith || 0 },
      resCap: { ep: capOf(q.epStorageCap), rp: capOf(q.rpCap), pt: capOf(q.ptCap),
        dm: capOf(q.dmCap), faith: capOf(q.faithCap) },
      spent: { ...(S2._spentRes || {}) },
      gain: { ...(S2._gainRes || {}) },
      discovered: { ...(S2.resDiscovered || {}) },
      subPlay: {
        tech: Object.keys(S2.tech || {}).length,
        relics: sumObj(S2.relics), riftUpgrades: sumObj(S2.riftUpgrades),
        racing: (S2.racing && S2.racing.totalRaces) || 0,
        purifiers: ['purifier1', 'purifier2', 'purifier3'].reduce((a, k) => a + ((S2.upgrades || {})[k] || 0), 0),
        pets: Object.keys(S2.pets || {}).length,
        // v5.2.7（用户 12-12「自动玩家要像真人」）：旧口径只数 5 项，宗教/星际/镜像/深潜的动作
        //   在报告里完全看不见——ch4 的 featured 是星际，实测 expeditionsDone=0 却显示「子玩法+0 类」，
        //   分不清是「没玩」还是「没统计」。四类补齐后，报告的「子玩法+N 类」才代表真的推动了玩法。
        temples: (S2.religion && S2.religion.temple) || 0,
        seal: (S2.religion && S2.religion.sealLv) || 0,
        devotion: Math.round(S2.devotion || 0),
        transcend: S2.transcend || 0,
        expeditions: S2.expeditionsDone || 0,
        colonies: sumObj(S2.colonies),
        merit: Math.round(S2.merit || 0),
        delveDepth: (S2.delve && S2.delve.depth) || 0,
      },
      ep: S2.ep, cps: q.computeCps(), cap: q.epStorageCap(),
      chapter: String(S2.chapter || '1'), corruption: S2.corruption || 0,
      rp: S2.rp || 0, dm: S2.dm || 0, faith: S2.faith || 0, es: S2.es || 0,
      totalBuys: S2.totalBuys || 0, totalClicks: S2.totalClicks || 0,
      upgradeKinds: Object.keys(S2.upgrades || {}).length,
      upgrades: { ...(S2.upgrades || {}) },
      prestige: S2.prestige || 0, canPrestige: !!q.canPrestige(),
      // v4.4.1：runEarned/need 必须逐日回传，否则无法标定「本局多久能攒满一次晋升」的曲线
      runEarned: S2.runEarned || 0, need: q.prestigeNeed(),
      // v4.5.2：章节体量标定用——allTimeEp 不清零，chEp = 本章起点以来的累计产出
      allTimeEp: S2.allTimeEp || 0, chEp: Math.max(0, (S2.allTimeEp || 0) - (S2.chEpStart || 0)),
      ovf: S2.epOverflowTotal || 0, // v5.2.7：真实溢出累计（与 chEp 同源、只在 addEp 截断时累加）——判定「产量是否真的大于仓储」的唯一硬证据
      // v5.2.9：章节推进自检——职守是否真的「按 5/7 判定」放行。
      //   ch4 实测出现「职守只亮 4 项却推进了」的疑点（chEp 闸 4400 万 / 目标 8400 万），
      //   这三项把 product 的判定口径与采样口径同时暴露出来，避免再靠猜。
      tasksReady: typeof q.chapterTasksReady === 'function' ? !!q.chapterTasksReady() : null,
      tasksDone: (() => {
        try {
          const list = q.chapterTasks(S2.chapter) || [];
          return list.filter(t => q.taskProgress(t, S2) >= t.goal).length + '/' + list.length;
        } catch { return null; }
      })(),
      chEpStart: S2.chEpStart || 0,
      // v4.4.2：诊断——为什么买不动（成本/上限/持有量三条线一起看）
      eci: typeof q.epCostIndex === 'function' ? q.epCostIndex() : null,
      upgrades: Object.entries(S2.upgrades || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6),
      prestigeEsGain: st.prestigeEsGain || 0, // v4.2.6 校准①：本章晋升 ES 奖励累计（esGain 瞬时值求和）
      storyEvents: q.getStorylineEvents().length, linePets: q.getStorylinePets().length,
      eventsSeen: S2.eventsSeen || 0,
      projectsDone: S2.projectsDone || 0,
      orchMode: q.effectiveModeId(S2), orchUnlocked: q.orchestrationUnlocked(S2),
      flowErrors: Object.values(st2).reduce((n, s) => n + (s.errors || 0), 0),
      flowCount: Object.keys(st2).length,
      flowTicks: st2['ep:main'] ? st2['ep:main'].ticks : 0,
      sysStats: q.systemStats(), sysErrors: q.systemErrors().length,
      panelErrs: q.panelErrors().length, panelCount: q.allPanels().length,
      renderTicks: (q.systemStats().render || {}).ticks || 0,
      scheduleUnlocked: q.scheduleUnlocked(S2), schedule: q.orchestrationSchedule(S2),
      scheduleCustomized: q.scheduleCustomized(S2),
      // v3.11.3：AI 助手（常驻班组，手动绑定占编）/ 动作台账逐日快照
      ai: { assistants: q.assistantCount(), bound: q.crewBoundTotal(), idle: q.crewIdle(),
        counts: q.actionCounts(), total: q.totalActionCount(q.actionCounts()),
        stalled: q.stalledActions().map(a => a.id),
        cost: q.assistantCost(),
        switches: q.AI_ACTION_SWITCH_KEYS.filter(k => !!S2.ai[k]) },
      resonance: (() => { const r = q.resonanceSummary(S2); return {
        unlocked: r.unlocked, enabled: r.enabled, layers: r.layers, focus: r.focus,
        maxLayers: r.maxLayers, rows: r.rows.map(x => ({ key: x.key, mult: x.mult })),
      }; })(),
      stats: { ...st, errors: st.errors.slice(), orchChecks: st.orchChecks.slice(),
        scheduleChecks: st.scheduleChecks.slice(),
        resonanceChecks: st.resonanceChecks.slice(), layerSamples: st.layerSamples.slice() },
    };
  };

  // 数值准确性定点校验：单 tick 产出入账量 = computeCps() × 10s
  window.__numericProbe = () => {
    const S = window.S, q = window.__qa;
    const cap = q.epStorageCap();
    S.ep = Math.min(S.ep, cap * 0.1);
    const earnedBefore = S.earnedFull || 0, cps = q.computeCps();
    window.__vt += 10000; window.__simT += 10000; window.__tick(window.__simT);
    return { earnedBefore, earnedAfter: S.earnedFull || 0, gross: (S.earnedFull || 0) - earnedBefore,
      cps, cap, dt: 10, orchMult: q.orchestrationMult('ep', S),
      resMult: q.resonanceMult('ep', S), resLayers: q.resonanceSummary(S).layers };
  };

  // ---- v4.2.6 分章节推演补充动作（全部产品真实入口）----
  // 章节条件不只是晋升：ch3/ch10 要 techCount>=8/38（v4.2.8：科技 + unlockedBuildings 数，
  // ch3 = 5 科技（deep_space 需 1000 DM 属载具内容不入门槛）+ 4 栋无门槛建筑，需 m3/cps 1e4）、
  // ch5/ch9 要 expeditionsDone>=8/20、ch16/ch17 要信仰、ch18 要 end_shrine/true_end。
  // 自动玩家每决策周期（6 tick）除基础购买外，按「当前可负担」推进这些维度；
  // 所有动作都走产品入口（buyTech / buyUnlockV21+buyV21Building 的 DOM 委托等效 /
  // 星图卡真实 DOM click），不直接写 S。
  // v4.4.6：孵化开关是「切换」语义且旧档缺省 = undefined（等价 ON）。
  //   直接点一次在 undefined 时会把状态写成 true（仍为 ON），导致「想关却关不掉」——
  //   ch4 实测 EP 被 12K/s 抽干、cps 永久停在 6k。这里按目标态收敛。
  window.__setHatch = (on) => {
    const S = window.S, q = window.__qa;
    const cur = S.ptDistillOn; // undefined / true => 视为 ON；false => OFF
    const isOn = cur !== false;
    if (on === isOn) return;
    try {
      q.sim.switchTab('pets'); q.sim.render();
      const tog = document.querySelector('[data-pt-distill-toggle]');
      if (!tog) return;
      tog.click();
      if (!on && S.ptDistillOn !== false) tog.click(); // undefined→true 的第一次点击只把状态显式化
      q.sim.switchTab('shop');
    } catch (e) { /* 面板未解锁时静默 */ }
  };

  window.__chapterTick = () => {
    const S = window.S, q = window.__qa, st = window.__stats;
    st.chapBuys = st.chapBuys || 0; st.chapTechs = st.chapTechs || [];
    // v4.4.6：星图/远征保留线必须在使用前定义（① 科技购买段也要用；原先定义在 ③ 星图段，
    //   科技段引用时处于 TDZ → 整段抛错被 catch 吞掉 → 一个科技都买不到，deep_space 永远缺失）。
    const chapNumEarly = parseInt(String(S.chapter), 10);
    const expTarget = chapNumEarly >= 5 ? 26 : (chapNumEarly >= 4 ? 24 : 8);
    const expsNeeded = [4, 8].includes(chapNumEarly + 1) || (chapNumEarly >= 4 && (S.expeditionsDone || 0) < Math.max(24, expTarget));
    // v4.6.18：星图第 4 章才解锁，第 3 章不要为远征保留 RP——旧条件在第 3 章也成立，
    //   keepRp=620 把全部科技挡在门外（实测 ch3 只能买到 2 个科技、techCount 卡 5/7）。
    const needLaunchEarly = chapNumEarly >= 4 && expsNeeded
      && (S.expeditionsDone || 0) < (chapNumEarly >= 5 ? 26 : 24);
    const RES_PT_E = 620, RES_RP_E = 620;
    // v4.4.6：第 2 章的主内容是异兽（PT），但 PT 锚点只能靠孵化工坊产出——旧玩家只在
    //   wantExps 章买工坊，ch2 永远 pt=0、异兽面板锁死（覆盖 1/2）。真玩家会为「本章新玩法」投入。
    const ch2Pet = chapNumEarly === 2; // 第 2 章整章都维护异兽（买 + 维持）
    const wantPetEarly = ch2Pet && !Object.keys(S.pets || {}).length;
    // ⓪ 入口升级：晋升重置清空 upgrades（RUN_RESET_KEYS 语义：仓库是本局投入），
    //   anchorDone('rp') 随之回落 false → 效能建筑分区（v21）锁死，
    //   techCount 卡在 5 科技无法过 ch3 gate（v4.2.8 校准二轮探针实锤：bld=[无] 恒 130 天）。
    //   修复 = 经产品真实入口重购「矩阵存储库」rp_vault（RP 解锁唯一入口）。
    //   只买 rp_vault 不买 atrium：蒸馏满仓涓流每 5s 烧 50K EP（三轮探针实锤——
    //   低 CPS 阶段 ep 永远卡在 0~50K 区间，产出升级 60% 水位永不触发，CPS 恒 88 死锁）。
    //   不设 cap 水位门槛：rp_vault 15 万固定价在 ep 百万级时占比极小，但它是 techCount
    //   唯一增长路径（四轮探针实锤——60% 水位被 capCands 仓储循环压制，永不触发）。
    try {
      const epCap = q.epStorageCap();
      // v4.2.8 六轮探针抓坑：upgrades.rp_vault 是 undefined（晋升重置清空后未写过），
      //   `undefined < 1` === false —— 入口购买从未触发。必须 `|| 0` 归一后比较。
      if (((S.upgrades && S.upgrades.rp_vault) || 0) < 1 && window.__playerCfg.goalChapter >= 3 && S.ep >= 150000 * 1.02) {
        const u = q.UPGRADES.find(x => x.id === 'rp_vault');
        const c = u && q.bulkCostCalc(u, 1);
        if (u && Number.isFinite(c) && c <= S.ep * 0.9) {
          const r = q.sim.buyUpgrade(u);
          if (!(r === false || (r && r.ok === false))) st.chapBuys++;
        }
      }
      // RP 满仓时的蒸馏开关（真人：RP 满了就关蒸馏，花掉一半再开，不该继续烧 EP 换溢出的 RP）。
      // v5.2.11（12-13 ch7 实测）：旧逻辑第三个分支是 `rpFull && epOk && off → 开`——
      //   意思是「RP 满仓 + EP 充裕就把蒸馏开回来」。这正是 ch7 实测 RP 贴顶仍进账 134 天
      //   （wasteDays=134、健康 WARN、整章 FAIL）的来源：开着蒸馏持续把 EP 换成被上限截断的 RP。
      //   改成带滞回的两态：≥98% cap 关、<60% cap 且 EP 充裕才开回来。
      try {
        const qs = document.querySelector('#quick-switches [data-qs="atrium"]');
        if (qs) {
          const capRp = q.rpCap();
          const rpNearly = (S.rp || 0) >= capRp * 0.98;
          const rpRoom = (S.rp || 0) < capRp * 0.6;
          const epOk = S.ep > epCap * 0.8;
          if (rpNearly && S.atriumOn !== false) { qs.click(); st.atriumToggles = (st.atriumToggles || 0) + 1; }
          else if (rpRoom && epOk && S.atriumOn === false) { qs.click(); st.atriumToggles = (st.atriumToggles || 0) + 1; }
        }
      } catch (e) { if (st.errors.length < 12) st.errors.push('atriumQs:' + e.message); }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapEntry:' + e.message); }
    // ⓪b 圣所止损（v5.2.9，用户 12-12 口径：信仰消耗是「子玩法软限制」，真人会自己处置）
    //   现场：第 3 章建起圣所后 religion 跨局保留 → 第 4 章开局 upgrades 清空、cps 0，
    //   而圣所 Lv3 的消耗 ≈ 0.01×3 FP/s × 8000×1.18² ≈ 334 EP/s，收入只有点击 0.16 EP/s。
    //   modules/religions.js 的欠供语义（v4.6.52「pay affordable, produce 0」）会把
    //   「余额 + 帧内水位」整帧吸收到 0 → EP 恒 0 → 第一件升级永远买不起 → 整章 0 购买
    //   0 推进（实测 ch4 D1~D560 ep 恒 9.6、cps 恒 0、buys 0）。
    //   真人处置：看到「EP 不足，信仰停产」就把圣所关掉，产能够了再开回来。
    //   判定只用产品真源：_templeStalled（帧级欠供信号）+ faithDrainPerSec（圣所实际 EP 消耗），
    //   关态读不到消耗（关了就不产出）→ 记下「上次开着时的消耗」当基准；
    //   重开条件 cps ≥ 3× 该基准（真人「现在养得起了」），3 倍滞回防开关横跳；
    //   连续 20 个决策点（≈20 游戏分钟）才关，避免「刚买完升级瞬间见底」的误关。
    try {
      const qs = document.querySelector('#quick-switches [data-qs="temple"]');
      if (qs) {
        // v5.2.10g（12-13 ch3 回归根因）：判「开/关」只能认**转化器**（converterOn.temple）。
        //   快捷开关 [data-qs=temple] 只翻 converterOn，不动 S.religion.templeOff（那是面板
        //   toggleTemple 的私有标记）；产品真正的生产闸是 converterEnabled('temple')。
        //   旧写法取 OR：关一次（converter off）→ 再开（converter on，但 templeOff 仍 false）…
        //   反过来若面板标记过 templeOff=true，之后用快捷开关开回来 → converter on、templeOff
        //   还挂着 true → 玩家以为「已关」不再止损 → 圣所一直吃 416 EP/s（ch3 实测 EP 被钉在
        //   8.4、cps 200 天不涨、整章 373 → 484 天）。
        // v5.2.11（12-13 ch6 实锤修正）：判「开/关」必须**两个口径都看**，任一为「关」即不产出。
        //   读源码定论：templeFaithPerSec() 首行 `if (templeOff) return 0`（r=0 → 不产不耗）；
        //   tickReligion 又另判 converterEnabled('temple')，其首行 `converterOn.temple === false → false`。
        //   所以「templeOff || converterOn.temple===false」是唯一与产品一致的关态定义。
        //   上一版只认 converterOn，被晋升路径（prestige 只写 templeOff）整崩：ch6 内晋升一次
        //   → 圣所关、玩家看不见 → faith 钉死 204、赞颂攒不到、整章 D615 不推进。
        //   产品侧已同步修成单入口 setConverterEnabled（两标记永远同写），OR 读法此后恒等价。
        const off = !!((S.religion && S.religion.templeOff) || (S.converterOn && S.converterOn.temple === false));
        const drainNow = q.faithDrainPerSec ? q.faithDrainPerSec() : 0;
        const capNow = q.epStorageCap();
        const chKey = String(S.chapter);
        // v5.2.10（12-12 ch6 实锤）：本章 featured === 'religion' 时圣所是**主线唯一 FP 来源**，
        //   停转 = faith / devotion / 朝圣者 / 编年史 / 超验全停 → 4 项职守永远清不掉
        //   （实测 ch6 跑到 D814：templeOff=true、faith 66、devotion 0、pages 0、只清 2/6 项）。
        //   真人不会为了省 EP 把本章主角关掉——宁可产线慢一点。所以宗教章一律：不主动关、
        //   已关则立刻开回来（不等 4× 产能门槛，只要不是当场欠供）。
        const relChapter = q.chapterFeatured ? q.chapterFeatured(S.chapter) === 'religion' : false;
        // 换章（晋升后）重置「本章放弃重开」标记——真人每章重新评估一次
        if (st.templeGiveUpCh !== chKey) { st.templeGiveUpCh = chKey; st.templeGiveUp = false; st.templeRetries = 0; st.templeCloses = 0; }
        // 关态读不到消耗（关了就不产出）→ 用「开着时见过的最大值」当基准（圣所升级只会更贵）
        if (!off && drainNow > 0) st.templeDrainSeen = Math.max(st.templeDrainSeen || 0, drainNow);
        if (!off) {
          st.templeStarveStreak = S._templeStalled ? (st.templeStarveStreak || 0) + 1 : 0;
          // v5.2.10f（12-13 ch3 回归实锤）：**不设关闭次数上限**。
          //   试过「宗教章最多关 1~3 次」，结果第 3 次之后圣所永远开着、永远欠供：
          //   圣所 Lv1 在信仰乘区（storyline ×2 + 政策 + 科技 ⇒ mult ≈ 5.2）下实付 416 EP/s，
          //   而 ch3 的 cps 只有 ~194/s → EP 被钉死在 8.4、cps 240 天不涨、圣所 2 级拖到 D336、
          //   整章 373 → 484 天。真人不会让一个「永远付不起」的转化器一直开着。
          //   关闭会扣 30% 信仰，但反复关闭=反复止损，远比「整章卡死」便宜。
          const maxCloses = 99;
          if (st.templeStarveStreak >= 20 && (S.ep || 0) < capNow * 0.02 && (st.templeCloses || 0) < maxCloses) {
            qs.click();
            st.templeToggles = (st.templeToggles || 0) + 1;
            st.templeStarveStreak = 0;
            st.templeStarveOff = true;
            st.templeCloses = (st.templeCloses || 0) + 1;
            // v5.2.9：第二次「开回来又欠供」→ 本章不再开（真人试过不行就等产能真的起来）
            if ((st.templeRetries || 0) > 0) st.templeGiveUp = true;
          }
        } else if ((!st.templeGiveUp || relChapter) && ((st.templeDrainSeen || 0) > 0 || relChapter) && (S.religion && (S.religion.temple || 0) > 0)) {
          // 重开从严：产能 ≥ 4× 上次实付消耗，且余额 ≥ 25% 上限（真人「攒出底子再开」）。
          //   旧 3× + 不看余额 → 实测把 Lv4 的圣所（445 EP/s）在 cps 1061 时就开回去，
          //   两游戏天后又欠供关掉，来回横跳、期间 EP 归零买不了任何东西。
          // 宗教章放宽：本章主线就靠 FP，等到 4× 产能才开 = 大半章 faith/devotion 全 0。
          //   真人做法是「有现金流就开、见底就关」（宁可在 EP 边缘反复，也不让主线停摆）。
          // 宗教章 + 从未见过消耗（本章开局就是关态，关态读不到 drain）→ 先打开一次「看看要多少钱」，
          //   真人就是这么试探的；打开后本帧就记下 drainSeen，后续按正常滞回走。
          const probe = relChapter && !(st.templeDrainSeen > 0);
          // v5.2.10：宗教章门槛从 1.5× 提到 2×——1.5× 只是「勉强付得起」，剩下的现金流
          //   还不够买一件产线，EP 长期贴在 0 附近，整章既没信仰也没成长。
          const okCps = probe ? 0 : (relChapter ? st.templeDrainSeen * 1.5 : st.templeDrainSeen * 4);
          const okEp = relChapter || probe ? capNow * 0.1 : capNow * 0.25;
          if (q.computeCps() >= okCps && (S.ep || 0) >= okEp) {
            qs.click();
            st.templeToggles = (st.templeToggles || 0) + 1;
            st.templeStarveOff = false;
            st.templeStarveStreak = 0;
            st.templeRetries = (st.templeRetries || 0) + 1;
          }
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('templeQs:' + e.message); }
    // ⓪c 灵感工坊（RP 产能）——第 4 章起星图链是真吃 RP 的：
    //   深空探测 180 RP + 每趟远征 500 RP（ch4 要 3 趟 + 跃迁），而 RP 唯一可规模化来源
    //   就是灵感工坊蒸馏（0.15 RP/s/级，450 EP/s/级）。旧注释「只买 rp_vault 不买 atrium」
    //   针对的是 v4.6.23 之前的「满仓涓流（每 5s 烧 50K EP）」机制，该机制已下线
    //   （现在欠供即停、吃多少扣多少），所以真人在需要 RP 的章节一定会买。
    //   买入门槛：产能 ≥ 工坊消耗 2 倍、余额 ≥ 2 分钟消耗（真人不会买了就欠供）。
    try {
      const chN = parseInt(String(S.chapter), 10) || 1;
      const lv = (S.upgrades && S.upgrades.atrium) || 0;
      const cpsNow = q.computeCps();
      const capNow = q.epStorageCap();
      const atmEp = q.BALANCE && q.BALANCE.atrium ? q.BALANCE.atrium.epRate : 450;
      const rpFull = (S.rp || 0) >= q.rpCap();
      // v5.2.9 补修：门槛必须按「**新等级**的实付消耗 vs 当前 cps」算，不能只按 Lv1 的 450。
      //   旧写法 `lv < 2 && cps >= 450*2` 在 ch4 后半段（cps 1307）命中了 Lv2 买入——
      //   而 Lv2 消耗 = 450×2² = 1800 EP/s > cps 1307，买了当帧就欠供，EP 从此恒 0（ch4 结束
      //   ep=10.8 / templeOff=false / atrium=2 的实锤状态），并把这个死局整体带进 ch5。
      //   真人不会买「消耗吃掉三分之一以上产能」的转化器：门槛 = 新级消耗 ≤ cps×0.35。
      const nextDrain = atmEp * (lv + 1) * (lv + 1);
      if (chN >= 4 && lv < 2 && !rpFull && cpsNow >= nextDrain / 0.35) {
        const u = q.UPGRADES.find(x => x.id === 'atrium');
        const c = u && q.bulkCostCalc(u, 1);
        if (u && Number.isFinite(c) && c <= (S.ep || 0) * 0.5
          && (S.ep || 0) > nextDrain * 120 && (S.ep || 0) > capNow * 0.15) {
          const r = q.sim.buyUpgrade(u);
          if (!(r === false || (r && r.ok === false))) st.chapBuys++;
        }
      }
      const qs = document.querySelector('#quick-switches [data-qs="atrium"]');
      if (qs && lv > 0) {
        const off = (S.atriumOn === false) || !!(S.converterOn && S.converterOn.atrium === false);
        const drainNow = q.atriumDrainPerSec ? q.atriumDrainPerSec() : 0;
        if (!off && drainNow > 0) st.atriumDrainSeen = Math.max(st.atriumDrainSeen || 0, drainNow);
        if (!off) {
          st.atriumStarveStreak = S._atriumStalled ? (st.atriumStarveStreak || 0) + 1 : 0;
          if (st.atriumStarveStreak >= 20 && (S.ep || 0) < capNow * 0.02) {
            qs.click(); st.atriumToggles = (st.atriumToggles || 0) + 1; st.atriumStarveStreak = 0;
          }
        } else if (!rpFull && (st.atriumDrainSeen || 0) > 0
          && q.computeCps() >= st.atriumDrainSeen * 3 && (S.ep || 0) >= capNow * 0.15) {
          qs.click(); st.atriumToggles = (st.atriumToggles || 0) + 1; st.atriumStarveStreak = 0;
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('atriumBuy:' + e.message); }
    // ⓪b2 深渊腐化守则（v5.2.11 · ch11 首跑实锤：**经济被自己的子玩法拖死**）
    //   深潜每周期按产出比例吃 EP（10 分钟产出 × (0.12+0.03×层深)），且每周期 +0.6%×层深的腐化；
    //   自动玩家把「下潜」当常开开关 → 腐化顶到 100 → 崩溃倒计时 + 反复主动净化（0.6%×上限/百分点）
    //   → EP 被抽干。实测 ch11 跑满 750 天：cps 卡在 6K、chEp≈0、职守 2/6、升 6 级就再也买不起。
    //   真人做法：够钱才下潜、腐化过半就上浮、平时先买净化节点把腐化压住。
    try {
      const capD = q.epStorageCap();
      const corrupt = S.corruption || 0;
      const diving = !!(S.delve && S.delve.active);
      // v5.2.11 二跑（ch11 450 天）：阈值太保守 → 下潜在上限 75%/腐化 45% 处来回卡，
      //   深度 6→10 花了 350 天（深度十层成了唯一瓶颈）。真人容忍度更宽：
      //   上浮条件放到 EP < 45% 上限 或 腐化 ≥ 65（腐化罚则下限只有 -30%，留足余量）。
      if (diving && ((S.ep || 0) < capD * 0.45 || corrupt >= 65)) {
        q.sim.delveToggle(); st.delveStops = (st.delveStops || 0) + 1;
      }
      // 净化节点：DM 计价（purifier1 = 50 DM 起），腐化过半且没满载才买，撑住后再下潜。
      if (corrupt >= 45 && (window.__tickCount || 0) % 60 === 0) {
        for (const id of ['purifier1', 'purifier2', 'purifier3']) {
          const u = q.UPGRADES.find(x => x.id === id);
          if (!u) continue;
          if ((S.upgrades[id] || 0) >= (u.maxLevel || 3)) continue;
          const c = q.bulkCostCalc(u, 1);
          if (!Number.isFinite(c)) break;
          if (u.dmCost ? (S.dm || 0) < c : (S.ep || 0) < c) continue;
          const r = q.sim.buyUpgrade(u);   // 注意：此段没有局部 sim 变量，必须走 q.sim
          if (r && r.ok !== false) st.purifierBuys = (st.purifierBuys || 0) + 1;
          break;
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('delveSteward:' + e.message); }
    // ⓪c2 RP 满仓出口（v5.2.9）：RP 上限在 ch5 被「神谕所」被动产出 + 蒸馏顶满（实测 cap 2900
    //   贴顶），满仓后 addRp 一律被截断 → 资源健康判「贴顶仍进账 11 天」溢出 → 整章 WARN/FAIL。
    //   真人满仓会去研究点页把 RP 花掉（这是 RP 的唯一正常出口），所以这里按「买得起的最贵一项」
    //   消费，既消掉溢出，又符合「贵=高价值」的真实取舍。入口走产品函数 buyResearchUpgrade。
    try {
      if ((S.rp || 0) >= q.rpCap() * 0.98) {
        const upgs = (q.BALANCE && q.BALANCE.researchUpgs) || [];
        let best = null, bestCost = -1;
        for (const u of upgs) {
          if (!u || !u.id) continue;
          const lv = (S.rpTheories && S.rpTheories[u.id]) || 0;
          if (lv >= (u.cap || Infinity)) continue;
          try { if (!q.researchResourceUnlocked(u)) continue; } catch (e) { continue; }
          const c = q.researchUpgCost(u.id);
          if (!Number.isFinite(c) || c > (S.rp || 0) || c <= 0) continue;
          if (c > bestCost) { bestCost = c; best = u; }
        }
        if (best) {
          const r = q.sim.buyResearchUpgrade(best.id);
          if (!(r === false || (r && r.ok === false))) st.chapBuys++;
        } else {
          // v5.2.11（12-13 ch7 实测）：**研究升级比 RP 上限贵**时（rp_crew 首级 9,600 RP，
          //   而 ch7 的 rpCap 只有 2,900），满仓 RP 根本花不出去 → 永久溢出。
          //   真人这时会去商店扩容（矩阵存储库 rp_vault，EP 计价），而不是让 RP 一直爆仓。
          //   「想买的东西比上限贵 → 先扩容」与圣所那条判据同源。
          const vault = (q.UPGRADES || []).find(x => x.id === 'rp_vault');
          if (vault) {
            const c = q.bulkCostCalc(vault, 1);
            if (Number.isFinite(c) && c <= (S.ep || 0)) {
              const r = q.sim.buyUpgrade(vault);
              if (!(r === false || (r && r.ok === false))) st.chapBuys++;
            }
          }
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('rpSink:' + e.message); }
    // ⓪d EP 窒息急救（v5.2.9，用户 12-12 口径：转化器欠供 → 这是子玩法软限制，真人自己处置）
    //   现场（ch5 首轮实锤，跑了 560 天白跑）：ch4 收尾时的资产 = 圣所 Lv5（0.05 FP/s ×
    //   8000×1.18⁴ ≈ 777 EP/s）+ 工坊 Lv2（1800 EP/s）+ 载具探采 全部跨章/本局保留，
    //   而新章 upgrades 被 RUN_RESET_KEYS 清空、cps≈0 —— 三处「pay affordable, produce 0」
    //   的欠供语义把每帧 EP 吸到 0：D1~D560 ep 恒 10.8、cps 恒 0、buys 0、upgrades {}、
    //   advancedDay=null。圣所/工坊各自的止损都关了（templeOff=true），但探采的旧止损被
    //   「expeditionsDone>=1 → 远征优先」豁免，于是它单独把现金流吸干。
    //   真人处置：把烧钱的自动化全关掉，靠点击攒出第一条产线，再逐个开回来。
    //   判据只用产品真源：ep < 上限 2% ∧（cps < 5 ∨ 总消耗 > cps×1.5），连续 45 决策点
    //   （≈7.5 游戏分钟，避开「刚买完升级瞬间见底」的误判）；触发后一次性全关，整数记 st.chokeFixes。
    try {
      const chokeEp = S.ep || 0, chokeCap = q.epStorageCap(), chokeCps = q.computeCps();
      const chokeDrain = q.totalDrainPerSec ? q.totalDrainPerSec() : 0;
      const choking = chokeEp < chokeCap * 0.02 && (chokeCps < 5 || chokeDrain > chokeCps * 1.5);
      st.chokeStreak = choking ? (st.chokeStreak || 0) + 1 : 0;
      if (st.chokeStreak >= 45) {
        st.chokeStreak = 0;
        let off_ = 0;
        // ① 快捷开关（圣所 / 蒸馏）——converterOn 是产品真源
        //   v5.2.10：宗教章不关圣所（关了 faith/devotion/编年史全停，本章主线直接死）；
        //     宁可慢一点买产线，也不能断主线——真人在自己主角章会这么做。
        const relCh = q.chapterFeatured ? q.chapterFeatured(S.chapter) === 'religion' : false;
        for (const key of ['temple', 'atrium']) {
          if (key === 'temple' && relCh) continue;
          const sw = document.querySelector(`#quick-switches [data-qs="${key}"]`);
          if (!sw) continue;
          const isOff = !!(S.converterOn && S.converterOn[key] === false)
            || (key === 'atrium' && S.atriumOn === false);
          if (!isOff) { sw.click(); off_++; }
        }
        // ② 探采（深渊页开关）/ 孵化（异兽页开关）——不在快捷列表里，按需切页再点
        let switched = false;
        if (((S.upgrades && S.upgrades.scooter) || 0) > 0 && !(S.converterOn && S.converterOn.vehicles === false)) {
          try {
            q.sim.switchTab('rift-tab'); q.sim.render(); switched = true;
            const pb = document.querySelector('[data-probe-switch]');
            if (pb) { pb.click(); off_++; }
          } catch (e) { /* 面板未解锁时静默 */ }
        }
        if (S.ptAutoHatch === true && S.ptDistillOn !== false) {
          try {
            q.sim.switchTab('pets'); q.sim.render(); switched = true;
            const hb = document.querySelector('[data-pt-distill-toggle]');
            if (hb) { hb.click(); off_++; }
          } catch (e) { /* 面板未解锁时静默 */ }
        }
        if (switched) q.sim.switchTab('shop'); // 后续升级/建造走商店页 DOM
        // 关掉至少一项 → 留 15 个决策点观察（EP 是否开始回血），之后再判定；
        //   一项都没关成（全已在关态 / DOM 未就绪）→ 清零，避免每个决策点空转切页。
        st.chokeFixes = (st.chokeFixes || 0) + off_;
        st.chokeStreak = off_ > 0 ? 15 : 0;
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('choke:' + e.message); }
    // ① 钥匙科技：买得起就买（deep_space 180 RP + 5e6 EP + 1000 DM 是远征前置；
    //    offline1 顺带解锁离线；entropy_reduce/chaos_shield 补 techCount）
    // v4.2.8 校准根因修复：自动玩家从不切 tech tab → dirty.tech 恒 false → renderTech 从未跑
    //   → #tech-tree 恒空 → el.click() 永远找不到目标，科技一个都没买（ch2 推演全程 chapter=2，
    //   RP 攒到 301 也无法推进 gate 8）。改走产品购买函数 q.buyTech（与 v3110 买 auto_tech 同一入口，
    //   main.js QA 钩子原样导出玩家购买函数），并在前置检查里自行判定可负担。
    try {
      for (const t of q.getTechs()) {
        if (S.tech[t.id]) continue;
        // v4.5.0：auto_tech 也计入 techCount 职守（ch3「矩阵的钥匙 8」），不再跳过；
        //   AI 段重复购买无副作用（已拥有即跳过）。
        const c = t.cost || {};
        const rp = Math.ceil((c.rp || 0) * 1), ep = c.ep || 0, dm = c.dm || 0, es = c.es || 0;
        // v4.4.6：远征章为下一趟 look 留 620 RP（moon 单趟 500 RP）；deep_space 是远征前置，优先买。
        const keepRp = (needLaunchEarly && t.id !== 'deep_space') ? RES_RP_E : 0;
        if (S.rp >= rp && (S.rp - rp) >= keepRp && S.ep >= ep && (S.dm || 0) >= dm && (S.es || 0) >= es) {
          const before = Object.keys(S.tech).length;
          q.buyTech(t, null); // 产品入口内部自行判定前置与可负担，未满足时无副作用
          if (Object.keys(S.tech).length > before) {
            st.chapBuys++;
            if (!st.chapTechs.includes(t.id)) st.chapTechs.push(t.id);
          }
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapTech:' + e.message); }
    // ①′ 岔路口立誓（第 5 章职守「岔路口」/ 第 6-7 章命运线内容）：open 时三选一，
    //   真人会挑一栋 3e5 EP 的奠基石；不买则永远停在 open，职守无法完成。
    try {
      if (S.crossroad === 'open' && (S.ep || 0) >= 3e5 * 1.02) {
        try { q.sim.switchTab('upgrades'); } catch (e) { /* ignore */ }
        q.sim.render();
        const cr = document.getElementById('crossroad-list');
        const opt = cr && cr.querySelector('[data-crossroad]:not(.cant)');
        if (opt) { opt.click(); st.chapBuys++; }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('crossroad:' + e.message); }
    // ② 效能建筑解锁（RP 买断解锁 + EP 首级）：techCount 由 unlockedBuildings 累计；
    //    优先解锁便宜的无钥匙建筑（warmup_node 6e4 EP 起），里程碑到了继续往下解锁
    try {
      let list = document.getElementById('v21-building-list');
      if (!list || !list.dataset.v21Delegated) {
        // v4.4.0 修复：渲染器未跑（tab 未打开）时列表为 null，原代码 render 后仍用旧 null
        //   引用 → for..of 抛错被 catch 吞掉，建筑永远 0 解锁（ch3 techCount 门槛因此不可达）。
        //   先切到升级页再 render，然后重新取引用。
        try { q.sim.switchTab('upgrades'); } catch (e) { /* ignore */ }
        q.sim.render();
        list = document.getElementById('v21-building-list');
      }
      if (!list) throw new Error('v21 list missing');
      for (const el of list.querySelectorAll('[data-v21]')) {
        const b = (q.BALANCE && q.BALANCE.buildingsV21 || []).find(x => x.id === el.dataset.v21);
        if (!b) continue;
        const locked = !(S.unlockedBuildings && S.unlockedBuildings[b.id]);
        const lv = (S.buildings && S.buildings[b.id]) || 0;
        // 只解锁不升级（升级走自动玩家基础购买评分，不在此扩散预算）
        if (locked && !el.classList.contains('locked')) { el.click(); st.chapBuys++; }
        else if (!locked && lv === 0) { el.click(); st.chapBuys++; }
        else if (!locked && !el.classList.contains('cant') && !el.classList.contains('locked')) {
          // v4.4.3 真人化：建筑等级是全局 EP 乘区（double_workshop ×1.12/级），真玩家会持续升级。
          //   每 tick 最多升 1 级，避免瞬间抽干 EP；优先升最便宜的（乘区同价时更划算）。
          el.click(); st.chapBuys++;
          st.content.buildingLv = (st.content.buildingLv || 0) + 1;
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapBld:' + e.message); }
    // ③ 星图远征：切到星图 tab 点最便宜可负担目的地（真实 DOM click，与玩家路径一致）；
    //    探索返回由产品 tick 结算（expeditionsDone++ 在 expedition.js 内）
    // v4.3.1 ch4 校准：星图三前置 = PT 锚点 ∧ RP 锚点 ∧ deep_space 科技（disclosure.starChartUnlocked）。
    //   ch1~ch3 晋升链只攒 ES/RP，PT 锚点未解 → 星图 tab 锁定 → expeditionsDone 恒 0 → ch5 条件永不可达。
    //   真玩家在 ch4（cps ~1e4）会买「饵料仓库」解 PT 锚点——补上这个产品真实入口（30 万 EP，占比极小）。
    //   deep_space 还需 1000 DM；ch4 种子 dm=0 → 经产品真实入口封裂拿 DM（裂隙门槛 8 线程，v4.3.0 后首裂 10 分钟）。
    try {
      // v4.4.0 修正：原条件 `expeditionsDone<24` 在第 1 章恒真 → 自动玩家开局就买孵化
      //   工坊（8e4 EP），而孵化每秒烧 12K EP（ptAutoHatch 常开）。cps<12K 时等于把
      //   全部收入倒进 PT：实测 92 天 EP 恒 0、cps 冻在 82、runEarned 1.5M 再不动。
      //   只有「下一章是星图/远征章」或「已到第 4 章且远征未满」才需要 PT。
      const chapNow = parseInt(String(S.chapter), 10);
      // v5.2.11（12-13 ch12 实锤）：旧条件只覆盖「下一章是 4/8」或「累计远征 < 24」，
      //   而 expeditionsDone 是跨章累计数（ch8 就到 307）→ ch12 的 wantExps 恒 false，
      //   于是**再也没派过探测队**：本局 galaxyDone 空、colonies 空、starCps 只有 5。
      //   第 12 章的主内容就是「造物（殖民地）」，必须持续派遣；另外星图在解锁章也应保持
      //   一路在飞（星际燃料只有远征返航才会产出）。
      const wantExps = [4, 8].includes(chapNow + 1) || chapNow >= 12
        || (chapNow >= 4 && (S.expeditionsDone || 0) < 24);
      // v4.4.6：ch4 远征启动成本 = 1e6 EP + 500 RP + 500 PT（moon）。旧玩家把 PT 花在异兽、
      //   RP 花在科技，PT 恒 0 → 星图目的地永远 `.cant` → expeditionsDone 卡在 0~2。
      //   真玩家会为“下一趟远征”留资源：低于保留线时不买宠物/不抽科技，孵化开关按需补 PT。
      const needLaunch = needLaunchEarly;
      const RES_PT = RES_PT_E, RES_RP = RES_RP_E;
      if ((wantExps || wantPetEarly) && ((S.upgrades && S.upgrades.pt_vault) || 0) < 1) {
        const u = q.UPGRADES.find(x => x.id === 'pt_vault');
        const c = u && q.bulkCostCalc(u, 1);
        if (u && Number.isFinite(c) && c <= S.ep) { q.sim.buyUpgrade(u); st.chapBuys++; }
      }
      // v4.3.3 反馈⑧（CH4 修复）：PT 锚点解了但 pt=0 时 moon 远征仍派不出（rp/pt 门槛）。
      //   PT 唯一稳定来源是「异兽孵化工坊」（[data-hatch-upg]，2 万 EP 首购即解锁 ptAutoHatch），
      //   自动玩家此前从未点它 → PT 恒 0 → 远征恒 0。补真实 DOM 入口：解锁后开箱（ptDistillOn 默认 true）。
      st.hatchDiag = { wantExps, ch2Pet, auto: !!S.ptAutoHatch, cps: Math.round(q.computeCps()), ep: Math.round(S.ep), disc: !!(S.resDiscovered && S.resDiscovered.pt), pt: Math.round(S.pt || 0) };
      if ((wantExps || ch2Pet) && !S.ptAutoHatch && q.computeCps() >= (needLaunch ? 12000 : (ch2Pet ? 0 : 30000)) && (S.resDiscovered && S.resDiscovered.pt || (S.pt || 0) > 0 || ((S.upgrades && S.upgrades.pt_vault) || 0) >= 1)) {
        // v4.4.4：孵化工坊每秒烧 12K EP，cps 不到 3 万时买入 = EP 永久归零（ch4 实测 D81~D320 ep=0、cps 冻在 673）。
        q.sim.switchTab('shop'); q.sim.render();
        const hatch = document.querySelector('[data-hatch-upg]');
        // v2.8.0 反馈④：首级 2e4→8e4，旧硬编码 20000 会「EP 够 2 万就点」——点击被产品
        //   `S.ep < 8e4` 静默吞掉，玩家误以为买过。改为只信产品卡面状态：`.cant` 由
        //   ptHatchUpgCost(lv) 实时计算，价格再变也不会漂；升级成功才计数。
        if (hatch && !hatch.classList.contains('disabled') && !hatch.classList.contains('cant')) {
          const beforeLv = S.ptHatchLv || 1;
          hatch.click();
          if ((S.ptHatchLv || 1) > beforeLv) { st.chapBuys++; st.hatchBought = true; st.content.hatchBought = true; }
        }
      }
      // v4.4.0 CH2 内容覆盖：异兽是第 2 章主角（chapterGates.pets=2），旧玩家从不打开宠物面板。
      //   只买第一只（仓鼠 10 PT），不抢星图/远征的 PT 锚点；价格以卡面 .cant 为准。
      try {
        // v5.2.8：ch2 guide3 改为「第二只异兽」→ 要买到 2 只（旧条件只在 0 只时买 1 只）。
        if (parseInt(String(S.chapter), 10) >= 2 && Object.keys(S.pets || {}).length < 2 && (S.pt || 0) >= 10
          && !(needLaunch && (S.pt || 0) < RES_PT + 10)) {
          q.sim.switchTab('pets'); q.sim.render();
          const pc = document.querySelector('#pet-grid [data-pet-buy]:not(.cant)');
          if (pc) {
            const before = Object.keys(S.pets || {}).length;
            pc.click();
            if (Object.keys(S.pets || {}).length > before) { st.chapBuys++; st.content.petsBought++; }
          }
          q.sim.switchTab('shop');
        }
      } catch (e) { if (st.errors.length < 12) st.errors.push('pet:' + e.message); }
      // v5.2.0：ch2 daily「喂养三次」+ guide「喂下第一口」需要真点投喂（零食仓有货才可喂）。
      //   旧玩家只买不喂，ch2 只能凑 guide1+body = 2/7 → 章内永不推进。
      try {
        const ownedPetIds = Object.keys(S.pets || {});
        const feedBase = (S._chTaskBase && S._chTaskBase.petFeed) || 0;
        const feedNow = (S._petActs && S._petActs.feed) || 0;
        const needFeed = parseInt(String(S.chapter), 10) >= 2 && ownedPetIds.length > 0 && (feedNow - feedBase) < 3;
        if (needFeed) {
          q.sim.switchTab('pets'); q.sim.render();
          if (((S.petSnack || 0) < 1) && (S.pt || 0) >= 32) {
            const sb = document.querySelector('[data-pet-snack-buy]:not(.cant)');
            if (sb) sb.click();
          }
          // 投喂按钮只在「本级经验未满」时渲染；连点直到本章增量够 3 次或按钮消失。
          for (let i = 0; i < 4; i++) {
            const fb = document.querySelector('[data-pet-feed]:not(.disabled):not(.cant)');
            if (!fb) break;
            const b = (S._petActs && S._petActs.feed) || 0;
            fb.click();
            if (((S._petActs && S._petActs.feed) || 0) <= b) break;
            st.chapBuys++;
          }
          q.sim.switchTab('shop');
        }
      } catch (e) { if (st.errors.length < 12) st.errors.push('petfeed:' + e.message); }
      // v4.6.28：乐园补粮——出战宠物粮食 <30 时买一包（50 PT），保住异兽加成不因断粮休战
      try {
        const needFood = Object.keys(S.pets || {}).length > 0 && (S.activePets || []).length > 0
          && (S.petFood || 0) < 30 && (S.pt || 0) >= 30 && !(needLaunch && (S.pt || 0) < RES_PT + 30); // v5.2.8：干粮袋 30 PT / 50 粮，旧 60 门槛让 PT 常年 0~30 的早期章永远补不上粮
        if (needFood) {
          q.sim.switchTab('pets'); q.sim.render();
          const fb = document.querySelector('#pet-grid [data-pet-food-buy]:not(.cant)');
          if (fb) { fb.click(); st.chapBuys++; }
          q.sim.switchTab('shop');
        }
      } catch (e) { if (st.errors.length < 12) st.errors.push('petfood:' + e.message); }
      // v4.4.0 CH3 内容覆盖：政策组第 3 章开放（chapterGates.policy=3），每组只能选一次。
      //   只点「该组还没有 .policy-on」的第一张可用卡；route 组 DOM 首张即 order_route（EP+20%/线程+10%）。
      try {
        if (parseInt(String(S.chapter), 10) >= 3) {
          q.sim.switchTab('policy'); q.sim.render();
          const chosen = new Set([...document.querySelectorAll('#policy-panel .policy-on')].map(el => el.dataset.policyGroup));
          const pick = [...document.querySelectorAll('#policy-panel [data-policy-group]:not(.cant)')]
            .find(el => !chosen.has(el.dataset.policyGroup));
          if (pick) {
            const before = Object.keys(S.policies || {}).length;
            pick.click();
            if (Object.keys(S.policies || {}).length > before) st.chapBuys++;
          }
          q.sim.switchTab('shop');
        }
      } catch (e) { if (st.errors.length < 12) st.errors.push('policy:' + e.message); }
      // v4.3.3 CH4：PT 满仓后孵化走「满仓涓流」每 5s 烧 5 万 EP，把 EP 压在 cap 60% 以下，
      //   扩容决策（__capCands，需 ep>cap*0.6）永不触发 → storage 卡 2 级 → EP cap 65568 < moon 1e6，
      //   远征死锁（与 v4.2.8 atrium 蒸馏满仓涓流同款）。真玩家会先关孵化让 EP 回涨买扩容：
      //   经产品真实入口 [data-pt-distill-toggle] 关/开（只在满仓且 EP 低时关，回升后开回）。
      // v4.4.0：孵化烧 12K EP/s，cps 撑不住时必须关掉（否则 EP 永为 0，见上）
      if (ch2Pet && S.ptAutoHatch) {
        // 只为点亮 PT 锚点/买第一只异兽：PT 够 20 就关，避免在 ch2 低 cps 段长期抽 EP。
        const cpsP = q.computeCps ? q.computeCps() : 0;
        // 有宠物时维持低档孵化（宠物维持费按 PT 计），否则 PT 池被吃空变饥饿
        // v5.2.8：门槛从硬编码 60000 改成「按当前产能留 2 分钟缓冲」——
        //   hatchCfgFor 已按实测 CPS 标定（ch2 只有 ~81 EP/s），旧 60000 门槛让孵化永远开不起来，
        //   PT 全年只产出 586（一只干粮袋 30 PT）→ 宠物断粮饿死（实测 D300 pets 2→0）。
        //   150 PT 缓冲：够买 2 只兽 + 2 包粮 + 若干零食，到量就关，EP 留给产能。
        const keepEp = Math.max(12000, cpsP * 120);
        const wantOn = (S.pt || 0) < 150 && (S.ep || 0) > keepEp;
        window.__setHatch(wantOn);
      } else if (needLaunch && S.ptAutoHatch) {
        // 远征保留线：孵化是 EP→PT 的转换器（12K EP/秒），cps 撑不住时开着会把 EP 锁死在 0
        //   （ch4 实测 D125~D150 EP 恒 0、cps 停在 8k，永远买不起 1e6 的船票）。
        //   真实玩家会「先让 EP 涨到能付船票，再开孵化攒 PT」：EP 水位 + cps 双门槛。
        const cpsNow2 = q.computeCps ? q.computeCps() : 0;
        const ptNow = S.pt || 0;
        const epNow2 = S.ep || 0;
        // v4.6.28 压章门：25k 门槛让 ch4 早期（cps 几百）PT 恒 0、首支远征拖到 day500+。
        //   补「首票专用档」：船票钱（moon ep）已在手且 PT 未达标时，允许占空比孵化——
        //   EP>3 万开、<1.5 万关，烧 EP 存量换 PT（hatch 3000 EP/s→0.5 PT/s，120 PT≈满 EP 烧 40s）。
        const moonTicket = (q.galaxyCost && q.GALAXIES && q.GALAXIES[0]) ? q.galaxyCost(q.GALAXIES[0]).ep : 3e5 * 25; // v5.2.24：与 expedition.js 成本读侧对齐
        const wantDistillOn = ptNow < RES_PT && (cpsNow2 > 25000
          || (ptNow < 130 && (S.ep || 0) > Math.min(moonTicket, q.epStorageCap() * 0.5) && (S.ep || 0) > 3e4));
        window.__setHatch(wantDistillOn);
      } else if (S.ptAutoHatch && q.computeCps() < 30000) {
        window.__setHatch(false);
      }
      // PT 满仓只需关（开由上面 needLaunch 保留线统一决策——旧实现在这里无条件「不足 90% 就开」，
      //   会把刚因 cps 不足而关掉的孵化又打开，ch4 EP 因此被抽干）。
      if (wantExps && S.ptAutoHatch && q.ptCap && (S.pt || 0) >= q.ptCap() * 0.999) {
        window.__setHatch(false);
        st.hatchPauses = (st.hatchPauses || 0) + 1;
      }
      // v4.3.2 反馈④：deep_space DM 1000→50 后 ch4 只需少量 DM——经真实裂隙封印获取。
      //   纪律修正（v4.3.1 曾塞 2501 次无效点击）：只在「裂隙在场 ∧ EP 足够付 sealCost」时才点封印，
      //   避免 EP 不足时 sealRift() 静默失败但计数已加。裂隙需 8 线程门槛，故先经 hire-btn 招募。
      // v4.3.6：补 ch19 封裂分支——ch19 cond riftsSealed>=8，而 riftsSealed 不在
      //   SNAPSHOT_KEYS（晋升重置清零且不入快照），链式种子恒 0 → ch18 内必须真实封满
      //   8 道。触发条件：ch17 起预攒（ch18 推进即用）；EP 水位守卫 = 封完后仍留
      //   cap·18% 底仓（hold 驻留期 EP 攒量充足；首裂 10 分钟必出保供给）。
      const needSeals = ((S.riftsSealed || 0) < 8)
        && parseInt(String(S.chapter), 10) >= 17;
      // v4.4.5：真实玩家会在解锁星图后先买最便宜载具（外勤摩托队 1500 EP）开探采——
      //   DM 采集是 deep_space（dm:50）唯一可持续来源，旧玩家从不买载具，ch4 永远卡在 dm 35~42。
      //   v4.6.25：探采是 EP 负资产（每 1 DM 烧 epPerDm≈15900 EP，0.045DM/min ≈ 12EP/s），
      //   cps < 税率×2 时买/开探采会把经济拖死（实测 ch4 前期 ep 恒≈0、scribble 冻结）。
      //   门槛：cps ≥ 2×探采 EP 税（12EP/s→24/s）才买载具；已买但 cps 不足时关探采开关，
      //   攒到 cps 达标再开（真实玩家行为：先关着，等有钱了再开）。
      {
        const hasVeh = !!(S.upgrades && S.upgrades.scooter);
        // v4.6.25：税率用「静态满额口径」——vehicleDmPerMin 在探采关闭时返回 0，
        // 若直接用它算税，关掉后税=0 → probeAffordable 恒 true → 立刻重开 → 又关……抖动。
        // nominal perMin = 摩托队每分钟 DM 产出 × 载具加成（v5.2.5：0.05→0.1 DM/min）。
        // 或简单取「上一帧观测到的税」缓存（首帧用固定 0.1/scooter 近似）。
        const scooters = (S.upgrades && S.upgrades.scooter) || 0;
        const nominalPerMin = q.vehicleRateMult ? 0.1 * q.vehicleRateMult() * scooters : 0.1 * scooters;
        const vehTax = q.vehicleEpPerDm ? (nominalPerMin / 60) * q.vehicleEpPerDm() : 0;
        const probeAffordable = q.computeCps() >= vehTax * 2;
        // v5.3-ch1：第 1~2 章的 featured 玩法就是深渊——职守「探采之手」要求 dm>0，
        //   而 DM 唯一入口是载具。旧门槛 chapNow>=4 让 1~3 章永远拿不到 DM（裂隙/遗物链断头）。
        const wantVehicle = chapNow >= 4 || !(S.resDiscovered && S.resDiscovered.dm);
        // v5.2.8：DM 没有出口时关探采止损（真人行为，不是兜底）——
        //   第 1~3 章 P房（dm.shop）锁在星图后，DM 只能囤不能花；探采是纯负资产（烧 EP 换 DM），
        //   DM 攒到上限还开着 = 每秒白烧 EP 换被截断的 DM（实测 ch1 wasteDays=10 → CH 判 WARN）。
        //   闸门 = P房未解锁 ∧ DM ≥ 上限 95%；P房解锁后（[data-buy=pit_garage] 可购）自动恢复。
        const dmCapNow = q.dmCap ? q.dmCap() : 0;
        const dmSinkless = !(S.upgrades && S.upgrades.pit_garage);
        const dmChoked = dmSinkless && dmCapNow > 0 && (S.dm || 0) >= dmCapNow * 0.95;
        if (wantVehicle && !hasVeh && (S.ep || 0) > 1500 * 1.1 && probeAffordable) {
          try { const sc = (q.UPGRADES || []).find(u => u.id === 'scooter'); if (sc) q.sim.buyUpgrade(sc); } catch (e) { window.__stats.errors.push('scooter: ' + e.message); }
        } else if (hasVeh && S._probeEnabled !== false && (dmChoked || !probeAffordable)) {
          // 已有载具但养不起 / DM 无处可花：关掉探采。
          // v5.2.9 补修（ch5 首轮实锤）：旧条件在「已经有远征记录」时整体豁免（原意是
          //   「远征优先，别为省钱断 DM」），结果 ch5 开局 cps 0.47、探采每秒烧 26.5 EP
          //   把 EP 恒钉在 12，连续 9 天 cps 不动、一件升级都买不起。探采欠供时产出本来就是
          //   0（pay affordable, produce 0），关掉不会少一枚 DM —— 所以「养不起就关」是纯止损，
          //   与是否有远征记录无关。cps 一旦回到 2× 税率就由下面的分支自动开回来。
          try {
            q.sim.switchTab('rift-tab'); q.sim.render(); // v5.2.5：探采开关已移入深渊页
            const pb = document.querySelector('[data-probe-switch]');
            if (pb) { pb.click(); st.probeToggles = (st.probeToggles || 0) + 1; }
          } catch (e) { /* 面板未解锁时静默 */ }
        } else if (hasVeh && S._probeEnabled === false && probeAffordable && !dmChoked) {
          try {
            q.sim.switchTab('rift-tab'); q.sim.render(); // v5.2.5：探采开关已移入深渊页
            const pb = document.querySelector('[data-probe-switch]');
            if (pb) { pb.click(); st.probeToggles = (st.probeToggles || 0) + 1; }
          } catch (e) { /* ignore */ }
        }
      }
      // v4.5.0：第 1 章职守「别一个人扛」要求至少 1 名线程——真人开局就会招 1~2 名。
      //   星图（ch4+）/封裂（ch17+）仍需招满 8 名，沿用原门槛。
      // v5.3：裂隙门槛仍是 8 条线程（BALANCE.rift.threadUnlock），而第 1~2 章的引导职守
      //   就是深渊链（裂隙初现 → 载具 → 首次封印）。未见过裂隙时必须招满 8 名，否则
      //   tickRift 的 _riftT 恒 0、裂隙永不出生、本章职守永不可达 → 章内不晋升 → 死锁。
      const needRift = !S._riftSeen;
      const hireGoal = (wantExps || needSeals || needRift) ? 8 : 2;
      const wantCrew = (st.hires || 0) < hireGoal;
      if (wantCrew) {
        // v4.4.0 修复：原实现只要 cultists<8 就点招募，欠薪流失后无限重招 → EP 被
        //   staffCost 连续抽干（4000 游戏日实测 EP=0、cps 卡 138、购买停在 83 次）。
        //   限一次性名额（总招募 ≤8），并把 EP 留给工资。
        // v4.4.0：线程是「产出 − 工资」的净额项，净额为负时招募=永久 EP 抽血
        //   （300 日实测 D181 起 EP 恒 0、购买冻结在 83 次）。净额≤0 时不再招。
        // v4.4.4：QA 没有导出 staffNetPerSec（之前恒 undefined→0→ch2+ 一个线程都招不到，
        //   ch4 因此拿不到 DM、星图永锁）。改为 EP 水位门槛 + 全程最多 8 次招募（防欠薪重招抽血）。
        // v4.6.25 复盘：水位门槛挡不住「招了之后净额转负」——ch4 前期 scribble 未起量时
        //   线程产出 < 薪资，招满 8 人即自锁（dormant→流失→只剩保命成本）。改为用工资产出比
        //   门槛：下一名线程的薪资 ≤ 当前产出的 1/4 才招（真人不会在入不敷出时扩编）。
        const outNow = q.staffOutputPerSec ? q.staffOutputPerSec() : 0;
        const salaryNow = q.staffSalaryPerSec ? q.staffSalaryPerSec() : 0;
        const nextSalary = (q.BALANCE && q.BALANCE.thread && q.BALANCE.thread.salaryPerSec) || 1.2;
        const netOk = (outNow - salaryNow) > nextSalary * 2 || (S.cultists || []).length === 0;
        // v5.3-ch0：裂隙门槛 8 线程是硬需求（第 1 章引导职守），此时允许「入不敷出也扩编」——
        //   只要求总收入（cps 含线程产出）≥ 2× 满编薪资，避免把 EP 抽成 0 的老问题。
        const cpsAll = q.computeCps ? q.computeCps() : 0;
        const eightOk = needRift && cpsAll >= nextSalary * 8 * 2;
        const canAffordHire = (S.ep || 0) > Math.max(q.epStorageCap() * 0.12, salaryNow * 120);
        if ((netOk || eightOk) && canAffordHire && (S.cultists || []).length < 8 && (st.hires || 0) < hireGoal) {
          try { q.sim.switchTab('shop'); q.sim.render(); } catch (e) { /* ignore */ }
          const before = (S.cultists || []).length;
          const hb = document.getElementById('hire-btn');
          if (hb) try { hb.click(); } catch { /* 钱不够自然不招 */ }
          if ((S.cultists || []).length > before) st.hires = (st.hires || 0) + 1;
        }
      }
      const sealKeepFloor = needSeals ? q.epStorageCap() * 0.18 : 0; // 封完后须余的底仓
      if (S.activeRift && S.ep >= (S.activeRift.sealCost || Infinity)
        && S.ep - (S.activeRift.sealCost || 0) >= sealKeepFloor) {
        q.sim.switchTab('rift-tab'); q.sim.render();
        const sealBtn = document.getElementById('seal-rift');
        if (sealBtn && !sealBtn.disabled) { sealBtn.click(); st.riftSeals = (st.riftSeals || 0) + 1; }
        q.sim.switchTab('shop');
      }
      // ⑤ v5.3 深渊职守链（第 1~2 章 featured = abyss；遗物/裂隙升级吃「DM + 余烬」）：
      //   载具 → DM → P房 / 赛车（比赛产余烬）→ 裂隙升级（余烬）/ 遗物（DM+余烬）。
      //   旧自动玩家只买载具、从不进深渊面板 → 引导链 3 项 + 日常 2 项永不完成 → 章内不晋升。
      {
        const upNow = S.upgrades || {};
        const hasVeh5 = !!(upNow.scooter);
        const dmSeen5 = !!(S.resDiscovered && S.resDiscovered.dm);
        // ⑤a v5.2.1 P房 / 赛车链：P房 → 买车 → 无限下探 → 自动开赛 / 自动维护 → 内存 → 参赛。
        //   赛车链只花 DM，不新增 EP 出口；CH 经济审计靠这段把 EP→DM→余烬的转化跑起来。
        //   v5.2.8：旧实现有三个「点了等于没点」的坑，实测 ch1 372 天 racing.totalRaces 恒 0、
        //   riftEmber 恒 0 → 职守 daily1（裂隙升级 2 级）/ daily2（遗物 1 件）两项永不可达 →
        //   3/6 < 5/7 → 章节永不推进（advancedDay 全 null）。三坑：
        //     ① 购车 minDm 写成 200（车价 60）→ 只有 DM>200 才点，早期整车队起不来；
        //     ② 只点一次购车 → 单车 18 天/场、胜率 50%、0.1 余烬/胜 ≈ 1 余烬/游戏年，
        //        而本章职守要 3 余烬（裂隙升级 2 级 1+2 + 遗物首级 1）→ 必须铺 3~4 辆车；
        //     ③ 没买「自动开赛」→ 每次决策只手动开 1 辆车，4 辆车要 4 个决策点才全上场。
        if (hasVeh5 && dmSeen5) {
          try {
            q.sim.switchTab('rift-tab'); q.sim.render();
            // 只信产品卡面态（.cant 由 racingPanel.refreshInPlace 按 DM 实时刷新），不自己算价
            const clickIf = (sel, minDm) => {
              const el = document.querySelector(sel);
              if (el && !el.classList.contains('cant') && !el.disabled && (S.dm || 0) >= (minDm || 0)) {
                el.click(); st.chapBuys++; return true;
              }
              return false;
            };
            // ① 总门禁：P房（200 DM）→ 买过任意赛车才揭示「无限下探」（120 DM）
            clickIf('#dm-shop [data-buy="pit_garage"]', 0);
            // ② 车队：余烬产出 = 车数 × 场次，单车撑不起职守；每决策点最多补 1 辆（防一次抽干 DM）
            clickIf('[data-race-buy="f4"]', 60);
            clickIf('#dm-shop [data-buy="infinite_delve"]', 0);
            // ③ 内存：每 racesPerMaint(10) 场耗 1，不足会永久卡在待维护
            if (((S.racing && S.racing.mem) || 0) < 6) clickIf('[data-race-mem-buy]', 40);
            // ④ 手动兜底（未开自动参赛滑块时）：参赛 / 维护各点一次（不可用时按钮 disabled，clickIf 自动跳过）
            if (!(S.racing && S.racing.autoOn === true)) clickIf('[data-race-start="f4"]', 2);
            clickIf('[data-race-maint="f4"]', 0);
            // ⑤ P房自动升级（v5.2.21 自动参赛 = P房升级项，与自动维护同构）：
            //   自动维护 300 DM 先摆上货架，买下并打开滑块 → 下一项自动参赛 360 DM 才揭示。
            const amBought = !!((S.upgrades || {}).race_auto_maint);
            const arBought = !!((S.upgrades || {}).race_auto);
            if ((S.dm || 0) > 600 && !amBought) clickIf('#dm-shop [data-buy="race_auto_maint"]', 300);
            else if (amBought && !(S.racing && S.racing.autoMaint)) clickIf('[data-race-automaint-toggle]', 0);
            else if (amBought && (S.dm || 0) > 600 && !arBought) clickIf('#dm-shop [data-buy="race_auto"]', 360);
            else if (arBought && !(S.racing && S.racing.autoOn === true)) clickIf('[data-race-auto-toggle]', 0);
          } catch (e) { /* 面板未解锁时静默 */ }
        }
        // ⑤a′ v5.2.8：裂隙等级（EP 2e5 + DM 10 起）——第 1 章职守「裂隙等级 1 级」的唯一入口。
        //   与余烬升级在同一面板；卡面 data-rift-level-buy 自带 disabled（EP/DM 不足即灰），
        //   所以只信按钮态，不自己算价。只升到 1 级（本章职守目标），不与余烬升级抢预算。
        if (((S.riftLevelTech) || 0) < 1) {
          try {
            q.sim.switchTab('rift-tab'); q.sim.render();
            const lvBuy = document.querySelector('[data-rift-level-buy]');
            if (lvBuy && !lvBuy.disabled) {
              const before = S.riftLevelTech || 0;
              lvBuy.click();
              if ((S.riftLevelTech || 0) > before) st.chapBuys++;
            }
          } catch (e) { /* 面板未解锁时静默 */ }
        }
        // ⑤b 裂隙升级（余烬）：余烬升级树——只点产品真实按钮，不写 S。
        const upSum = Object.values(S.riftUpgrades || {}).reduce((a, v) => a + (Number(v) || 0), 0);
        if (upSum < 3 && (S.riftEmber || 0) > 0) {
          try {
            q.sim.switchTab('rift-tab'); q.sim.render();
            const lvBtn = document.querySelector('[data-rift-upg] button[data-rift-buy]:not(.disabled)');
            if (lvBtn && !lvBtn.disabled) {
              const before = Object.values(S.riftUpgrades || {}).reduce((a, v) => a + (Number(v) || 0), 0);
              lvBtn.click();
              const after = Object.values(S.riftUpgrades || {}).reduce((a, v) => a + (Number(v) || 0), 0);
              if (after > before) { st.chapBuys++; st.riftUpgs = (st.riftUpgs || 0) + (after - before); }
            }
          } catch (e) { /* 面板未解锁时静默 */ }
        }
        // ⑤c 遗物（DM + 余烬）：v5.2.8 起 ch1 职守不再要求遗物（余烬在 P房解锁前恒 0），
        //   这里只作为「余烬够了才买」的长线动作保留——没有余烬就不切 tab，省一次全量渲染。
        if (!Object.keys(S.relics || {}).length && (S.riftEmber || 0) >= 1 && (S.dm || 0) >= 150) {
          try {
            q.sim.switchTab('relics'); q.sim.render();
            const rb = document.querySelector('[data-relic-buy]:not(.disabled):not([disabled])');
            if (rb) {
              const before = Object.keys(S.relics || {}).length;
              rb.click();
              if (Object.keys(S.relics || {}).length > before) { st.chapBuys++; st.relicBuys = (st.relicBuys || 0) + 1; }
            }
          } catch (e) { /* 面板未解锁时静默 */ }
        }
      }
      if (wantExps && (S.expeditions || []).length < 2 && (S.starCps || 0) >= 0) {
        q.sim.switchTab('expedition');
        q.sim.render();
        const panel = document.getElementById('expedition-panel');
        if (panel) {
          for (const el of panel.querySelectorAll('[data-galaxy]')) {
            if (el.classList.contains('cant')) continue;
            el.click(); st.chapBuys++;
            break; // 每周期只派一路（远征队列上限由产品控制）
          }
        }
        q.sim.switchTab('shop');
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapExp:' + e.message); }
    // ④′ 宗教线（v4.3.5）：ch6 门槛 faith>=5 || 宗教已立、ch16/17 门槛 faith 60/90——
    //   自动玩家此前无任何宗教动作（faith 只来自晋升 10%/深空 15% 随机），链式到 ch6 必卡死。
    //   补产品真实入口最小动作集：唤醒（religionWakeCost 固定 20 万 EP）→ 信奉第一可见分支
    //   → 圣所升级（EP>cap·50% 水位才买，防抽干远征探采资金；EP 不足停产由产品自动恢复）。
    //   赞颂/超验/神谕塔消耗 faith 不补——ch16/17 要 faith 余额，清仓动作与门槛互逆。
    try {
      if (!S.religion || !S.religion.unlocked) {
        // 唤醒前置 = canUnlockReligion：粮仓/仓储 ≥3 ∧ RP 已发现 ∧ 章节门禁（ch4 起）
        const granaryOk = ((S.upgrades && S.upgrades.reserve_bin) || 0) >= 3
          || ((S.upgrades && S.upgrades.storage) || 0) >= 3;
        const rpOk = !!(S.resDiscovered && S.resDiscovered.rp);
        if (granaryOk && rpOk && (S.ep || 0) >= 200000) {
          q.sim.switchTab('religion'); q.sim.render();
          const w = document.querySelector('[data-religion-unlock]');
          if (w && !w.disabled && !w.classList.contains('disabled')) { w.click(); st.chapBuys++; st.religionWake = true; }
          q.sim.switchTab('shop');
        }
      } else if ((S.religion.temple || 0) < 8
        && S.ep > Math.max(q.epStorageCap() * 0.25, 5e5 * Math.pow(1.7, S.religion.temple || 0) * 1.5)) {
        // 圣所升级（信仰唯一稳定产能 0.01/lv/s × 乘区）：目标 8 级（faith 60/90 需要稳定流）。
        // v4.6.25 复盘：原水位 cap×0.5 在心境拉平（产出减半）后永不可达——主购买循环在 EP≥cap×0.9
        //   时持续买 storage 抬高 cap，EP 恒卡水下（ch6 900 天实测 EP 1.74e11 < cap/2 1.93e11，
        //   ch6_temple「立起圣所3」职守永不清 → 章推进死锁）。改为 max(cap×0.25, 下级价×1.5)：
        //   圣所是产线投资，按「下级价 1.5 倍现金冗余」判断，而非按总仓水位。
        q.sim.switchTab('religion'); q.sim.render();
        const t = document.querySelector('[data-religion-temple]');
        if (t && !t.disabled && !t.classList.contains('disabled')) { t.click(); st.chapBuys++; st.templeBuys = (st.templeBuys || 0) + 1; }
        q.sim.switchTab('shop');
      } else {
        // v4.4.0 组织时代：分支信奉已退役——自动玩家改走内容主链（残页寻访 → 派驻 → 建筑开工），
        // 覆盖 FP 侧消费与组织玩法（旧 data-religion-branch 选择器已随八分支下线）。
        // 节流：无可点按钮时每 36 tick（≈6 游戏天）才重试一次——链尾每 tick 双 tab 切换+全量渲染会把
        // 模拟墙钟拖慢 2.4×（ch3 实测 480 天跑不完 111s 上限 → 假超时）。
        if (window.__tickCount - (st._lastChronTry ?? -99) >= 36) {
          st._lastChronTry = window.__tickCount;
          q.sim.switchTab('religion'); q.sim.render();
          const relic = document.querySelector('#religion-panel [data-chron-relic]:not(.disabled)');
          if (relic) { relic.click(); st.chapBuys++; st.relicBuys = (st.relicBuys || 0) + 1; }
          else {
            const assign = document.querySelector('#religion-panel [data-duty-assign]:not(.disabled)');
            if (assign) { assign.click(); st.chapBuys++; st.dutyAssigns = (st.dutyAssigns || 0) + 1; }
            else {
              const bld = document.querySelector('#religion-panel [data-building-build]:not(.disabled)');
              if (bld) { bld.click(); st.chapBuys++; st.buildStarts = (st.buildStarts || 0) + 1; }
            }
          }
          q.sim.switchTab('shop');
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapReligion:' + e.message); }
    // ④ 永恒矩阵：ES 闲着就是浪费——链式推演的 carry ES 必须被真实消费才能复利到 CPS
    //    （ch2/ch3 校准实测：es=93/262 全程闲置；v4.2.8 后 techCount>=16 需 CPS>=1e6
    //    过 m5 解锁建筑，永恒「eff」等级是爬坡主力）。优先买最便宜的永久增益项，跳过皮肤（一次性，不入战力）。
    // v4.6.33：buyEternal 被 access 门禁拒绝时返回 {ok:false}（不再静默）——标记本局封停，
    //    不再每周期空转重试、也不再虚增计数（ch5 实锤：门禁 6 章时 400 天白点 4000 次）。
    try {
      if (!st.eternalBlocked && (S.es || 0) > 0 && q.ETERNALS && q.buyEternal) {
        const eternal = S.eternal = S.eternal || {}; // 手造种子缺键兜底（load 语义等价）
        // 留 10% ES 底仓：下一章起点仍带跨局资产；每周期只买 1 级（决策节拍 6 tick，足够频）
        const keep = S.es * 0.1;
        let pick = null, best = Infinity;
        for (const e of q.ETERNALS) {
          if (e.id.startsWith('skin_')) continue;
          if (e.cap && (eternal[e.id] || 0) >= e.cap) continue;
          const c = q.esCost(e);
          if (c <= S.es - keep && c < best) { best = c; pick = e; }
        }
        if (pick) {
          const r = q.buyEternal(pick);
          if (r && r.ok === false) { st.eternalBlocked = true; }
          else { st.chapBuys++; st.eternalBuys = (st.eternalBuys || 0) + 1; }
        }
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapEternal:' + e.message); }
    const chapZ = parseInt(String(S.chapter || '1'), 10) || 1;
    // ⑤ 深渊集市（第 7 章解锁，5 PP 买断）：关掉二次确认后真实成交，攒 trades
    try {
      if (chapZ >= 7 && S.bazaar) {
        q.sim.switchTab('bazaar'); q.sim.render();
        if (!S.bazaar.unlocked) {
          const un = document.querySelector('[data-bazaar-unlock], [data-module-unlock="bazaar"]');
          if (un && !un.disabled) { un.click(); q.sim.render(); st.chapBuys++; }
        }
        if (!S.bazaar.unlocked) { q.sim.switchTab('shop'); return; }
        const toggle = document.querySelector('[data-bazaar-confirm-toggle]');
        if (toggle && toggle.getAttribute('aria-checked') === 'true') toggle.click();
        q.sim.render();
        const deal = document.querySelector('[data-bazaar-dealer]:not(.cant)');
        if (deal) {
          const before = (S.bazaar.trades || 0);
          deal.click(); q.sim.render();
          if ((S.bazaar.trades || 0) > before) st.chapBuys++;
        }
        q.sim.switchTab('shop');
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapBazaar:' + e.message); }
    // ⑥ 镜像：签契约 → 选议会席位（第 8/10 章职守入口）
    try {
      if (chapZ >= 7) {
        q.sim.switchTab('mirror'); q.sim.render();
        if (!document.querySelector('[data-mirror-contract], [data-mirror-council]')) { q.sim.switchTab('shop'); return; }
        if (!(S.mirrorRun && S.mirrorRun.contract)) {
          const c = document.querySelector('[data-mirror-contract]:not([disabled])');
          if (c) { c.click(); q.sim.render(); if (S.mirrorRun && S.mirrorRun.contract) st.chapBuys++; }
        }
        const war = document.querySelector('[data-mirror-war]:not([disabled])');
        if (war) { war.click(); q.sim.render(); st.chapBuys++; }
        if ((S.mirrorRun && S.mirrorRun.contract) && !(S.mirrorRun && S.mirrorRun.council)) {
          const seat = document.querySelector('[data-mirror-council]:not([disabled])');
          if (seat) { seat.click(); q.sim.render(); if (S.mirrorRun && S.mirrorRun.council) st.chapBuys++; }
        }
        q.sim.switchTab('shop');
      }
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapMirror:' + e.message); }
    // ⑦ 深潜（第 12 章职守）：先唤醒深渊之眼，再注资一轮
    try {
      if (chapZ >= 12) {
        q.sim.switchTab('delve'); q.sim.render();
        const un = document.querySelector('[data-delve-unlock]');
        if (un && !un.disabled) { un.click(); q.sim.render(); st.chapBuys++; }
        const inj = document.querySelector('[data-delve-inject]:not([disabled])');
        if (inj) { inj.click(); q.sim.render(); st.chapBuys++; }
      }
      if (chapZ >= 12) q.sim.switchTab('shop');
    } catch (e) { if (st.errors.length < 12) st.errors.push('chapDelve:' + e.message); }
  };
  return window.__playerCfg;
}

/** Node 侧默认配置：v3110 30 天推演（与抽取前行为完全一致）。 */
export const v3110PlayerCfg = { prestigeGapTicks: 20, label: 'v3110-30day' };
