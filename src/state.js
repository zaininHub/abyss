// 游戏状态 + 存档兼容迁移（v3：新增故事线/渐进开放/特殊任务/彩蛋字段）
import { BALANCE } from './data/balance.js';
import { PROFESSION_BY_ID, LAZY_PROFESSION_ID, LEADER_PROFESSION_ID } from './data/threads.js';
// v3.10.0：状态字段生命周期清单由 core/stateSchema.js 单一真源派生（本文件不再内联白名单）
import { DEFAULT_RESONANCE } from './core/resonance.js';
import { defaultResDiscovered, mergeCrossRun, fillMissingFields, applyNestedDefaults } from './core/stateSchema.js';
// v4.6.53：常驻型异兽名单（旧档出战位迁移用）——data/pets.js 无依赖，无循环
import { PET_RESIDENT_IDS } from './data/pets.js';
import { TIDE_ORCHESTRATION } from './core/orchestration.js';
// v4.2.0：版本更新数据清洗（独立 _upgradeVer 标记，与 SAVE_VERSION 解耦）。
//   chapterGates.js 不反向依赖 state.js，无循环。
import { runUpgrades } from './core/chapterGates.js';
import { MS_PER_DAY, gameNow } from './core/time.js'; // v5.2.22：旧档限时 buff 时长清洗（游戏钟口径）

export const SAVE_KEY = 'abyss_idle_v2';
export const SAVE_VERSION = 6;

export function defaultState() {
  return {
    // 基础资源
    ep: BALANCE.initialEp, rp: 0, es: 0, fa: 0, pt: 0, dm: 0,
    startedAt: Date.now(), // v3.6.0 方向⑦：模块解锁按游玩天数推进的基准（账号级，晋升不清）
    runStartedAt: Date.now(), // v4.8.12 反馈①：本局游戏天基准——晋升后归零，顶栏天数从第 0 天重新计
    gameMs: Date.now(), // 5.3 游戏时钟：只在主循环运行时累加（暂停/离线冻结）
    // 统计
    totalClicks: 0, totalBuys: 0,
    runEarned: 0, allTimeEp: 0,
    // v3.10.2 ④：本局运行时快照（EP 上限时间基座 / 孵化消耗 EMA）。
    // 显式声明默认值，转生/轮回由 RUN_RUNTIME_KEYS 统一归零，避免跨局残留过高仓容。
    _rpOverflowSeen: false, _epCapBasisCps: 0, _epCapBasisSig: '',
    // 5.3 章节门世界指标：EP/RP 的 5 游戏天滑动平均（本局运行时快照，晋升清零）
    _epRate5d: 0, _rpRate5d: 0,
    // 5.3 任务引导链：本章起点计数器快照（换章重算，晋升不清）
    _chTaskBase: {},
    _hatchEma: 0, // v4.6.27：涓流计时器 _atriumTrickle/_ptTrickle 随满仓即停语义删除
    // v5.1 5.3：建造队列（按游戏天推进；晋升清空）
    _purchaseQueues: {},
    // 线程
    cultists: [], staffUnhappy: 0,
    // 升级/建筑
    upgrades: {},
    // 科技
    tech: {},
    // 异兽
    pets: {}, activePets: [], fusesDone: 0,
    petFood: 200, // v4.6.28：乐园口粮库存（维持改耗粮食；买异兽附赠 100；v4.6.29 起受粮仓容量限制）
    petSnack: 0, petSilo: { foodLv: 0, snackLv: 0 }, // v4.6.29：零食库存 + 双仓等级（解锁 PT 同步送初始仓 200 粮/20 零食）
    petSnackSpecial: {}, // v4.6.38（m09922）：专用零食入仓（按宠物类型分格），在异兽卡上投喂才消耗
    // v3.0.3 后续反馈①：up 显式初始化（原缺省致首次 VS 升级 TypeError）
    // v3.12.6 ④：xp = 本级已注入 VS，cycleT = 当前结算周期已走过的秒数
    delve: { up: {}, xp: 0, cycleT: 0 }, vs: 0, _purifierSeen: false,
    petXpMult: 1, petXpUntil: 0, fuseLuckUntil: 0,
    // 晋升/永恒
    prestige: 0, prestigePoints: 0, runTalent: null,
    // 5.3 晋升层：PP 开局协议（本局）、记忆碎片（跨局）、拾取记忆窗口、ES 玩法深度节点
    ppProtocol: {}, memoryShards: 0, memoryPick: null, depthNodes: {},
    eternal: {},
    // v2.8.4：湮灭残片（崩溃转生 +1，暂无消费用途，仅保留）+ 深渊遗存（轮回携带）+ RP 研究升级
    abyssSplinter: 0, relicLegacy: {}, rpTheories: {},
    // 离线
    // v5.1.8：离线升级全部下线，offUpgrades 仅作旧档字段兼容（不再读取；见 core/returnGift.js）
    offUpgrades: {}, offHistory: [],
    // v5.1.8 回归礼包：离线回来的一次性限时产出加成（mult 倍率 / until 游戏时钟毫秒）
    returnGift: { mult: 1, until: 0 },
    gotOffline: false, lastOfflineSec: 0, lastOfflineGain: 0,
    // 任务版
    projects: [], projectsDone: 0,
    // v4.5.0：章节职守 / 隐藏回响（本局进度，跨晋升保留；换章后按章重新开始）
    tasks: { cleared: {}, rewarded: {}, done: {} }, chapterPrestigeAt: 0, _taskChapter: 0, _echoBonus: 0, chPrestigeCount: 0, chPpAwarded: 0, chEsAwarded: 0,
    // v3.12.13：资源增减 / 升级购买全局统计（任务进度口径，按资源键聚合；跨局由 stateSchema 兜底）
    _gainRes: {}, _spentRes: {}, _buyRes: {}, _petActs: { feed: 0, food: 0, care: 0 },
    _petBuys: {}, // v4.8.9：口粮/零食分档解锁计数（dry/meat/brew/snack，跨晋升保留）
    _projOnce: {}, // v2.8.0 反馈⑥：一次性任务 kind 的已刷记录（key = `${res}.${metric}`）
    // 探索/宗教
    expeditions: [], expeditionsDone: 0, galaxyDone: {}, expeditionAuto: {}, // v3.12.7 ⑦：按星系的探索回数（深空殖民入口门槛；星际里程碑已并入成就）
    cosmos: { lv: {} }, // v3.0.3 后续反馈④：宇宙探索工程等级（本局制，晋升重置）
    chaptersUnlocked: {}, // v2.8.5 A3：故事线章节解锁持久化（图鉴）
    devotion: 0, transcend: 0, secretSanctums: {}, // v2.8.6 B1a：虔诚/超验/隐密圣学（跨周期）
    policies: {}, policyRerolls: {}, vowPolicyBoost: false, policyRuns: [], policyPickDay: -1, // v2.8.6 B2a：周期政策（每轮重选）+ 政策走向历史；v4.8.12：上次选择的本局游戏天（-1=本局未选，组间冷却）
    // v3.12.3 反馈②：摊位（lineup）/ 品质（quality）/ 30 分钟整体刷新计时器；旧档 shuffleTimer/regenTimer 已废弃
    // v5.3：集市已删除，字段仅作旧档兼容读取，不再初始化/写入。
    bazaar: undefined,
    religion: {}, faith: 0,
    // v2.5.0：镜像协议——跨转生层（战功 / 战争科技 / 已坐议席），本局层见 mirrorRun
    // meritTotal（v5.2.0）：累计入账战功，只增不减。职守/成就用累计口径——旧口径读余额时，
    // 买一次战争科技就把「战功过千」进度打回 0，章内职守永远凑不满。
    mirror: { merit: 0, meritTotal: 0, techs: {}, seen: {}, allSeen: false },
    // v2.5.0：镜像本局层（契约 / 议席 / 战功结算基准）——晋升清零，故不在 CROSS_RUN_KEYS
    mirrorRun: { contract: null, base: 0, council: null, meritBasis: 0 },
    // 事件
    eventsSeen: 0, nextEventAt: Date.now() + 45000,
    // buff/debuff
    buffMult: 1, buffUntil: 0,
    clickBuffMult: 1, clickBuffUntil: 0,
    // 专注
    focusLevel: 0,
    // 里程碑
    milesDone: {},
    // v2.3 资源发现：顶栏首次持有才显示（开局四常显项直接 true，归零不回隐藏）
    resDiscovered: defaultResDiscovered(),
    relics: {}, // v2.7.0：深渊遗物（DM 消费，跨转生保留）
    // 成就
    achievements: {},
    achievementTimes: {}, // v4.3.2 反馈②：成就解锁时间戳（id → Date.now()），用于「最新解锁在前」倒序；旧档缺省 {} 回落注册表序
    // 剧情
    chapter: '1',
    chapterEnteredAt: Date.now(), // v3.6.0 方向⑥：章节最短驻留天数计时基准
    // 深渊
    abyssLevel: 0, abyssUnlocked: false,
    activeRift: null, riftsSealed: 0,
    riftEmber: 0, riftUpgrades: {}, riftExpedition: null,
    riftLevelTech: 0, // v3.3.9 反馈⑤：裂隙等级科技（EP+DM，科技树无限升级；跨转生保留）
    // v5.2.1：P房 / 深渊赛车（本局制）——每档车实例、内存、自动解锁、20 场胜负窗口
    racing: { cars: {}, chain: {}, mem: 0, auto: {}, autoMaint: false, rng: 1, round: { n: 0, wins: 0 }, totalRaces: 0, totalWins: 0 },
    // v5.2.2：裂隙强化 / 遗物「逐项游戏天工期」——每条记录 { startMs, durDays }，按 track:id 索引。
    abyssWork: { rift: {}, relic: {} },
    starCps: 0, fuelMode: false, // v3.4.6 反馈③：星际燃料 CPS（星图探索产出 · 宇宙探索/殖民升级货币 · 燃料模式持续燃烧加速全局）
    starRes: {}, // v3.6.0 方向⑧：按星系分组的星际专属资源（stardust/voidmite/dmite/plasma/exo）
    colonies: {}, // v3.6.0 方向⑤⑧：已建立的星系殖民地（键=星系 id，值=true → 该星系探索消耗 ×0.1、时间 ÷24）
    jumpUses: 0, // v3.6.0 方向⑧：跃迁累计次数（跃迁燃料成本随次数递增）
    _religionHintSeen: false,
    // v2.0 深渊潮汐
    tidePhase: 0,
    tideTimer: BALANCE.tide.phaseDuration,
    // v2.0 矩阵腐化
    corruption: 0,
    // v1.3 模块 C：线程薪资四态状态机（替代 staffUnhappy；旧字段保留读兼容）
    wageState: { state: 'ok', debtSec: 0, dormantSec: 0, bufferSec: 0, loseTimer: 0, _gh: 2 }, // v4.4.0：计时字段游戏时口径（_gh=2 迁移闩）
    // v1.3 模块 B：功能建筑持有等级
    buildings: {},
    // v3.3.0 线程绑定系统：转化器开关（关闭→释放绑定→线程消耗恢复、EP 产出恢复）
    converterOn: { vehicles: true, atrium: true },
    // v4.0.9 反馈⑫：自动转化开关默认值显式声明——此前 6 个开关是「未声明字段」（读侧 `!== false` 兜底），
    // 不在 RUN_RESET_KEYS 任何清单里，晋升/轮回后残留上一局的选择（用户实报「晋升以后自动转化应该
    // 全部初始化，目前晋升后还存在并且生效」）。现在 defaultState 是默认值唯一真源，重置走同一赋值路径。
    atriumOn: true,        // 灵感工坊自动蒸馏（镜像 S.converterOn.atrium，threadBinding 双读同源）
    _probeEnabled: true,   // 载具探采开关（镜像 S.converterOn.vehicles）
    ptDistillOn: true,     // 异兽孵化开关（镜像 S.converterOn.hatch；孵化能力本身看 ptAutoHatch）
    ptAutoHatch: false,    // 自动孵化能力：购「异兽孵化工坊」解锁——EP 购买属本局投入，随本局重置
    ptHatchLv: 1,          // 孵化工坊级数（懒初始化字段转正，与 ptAutoHatch 同寿命）
    riftAuto: null,        // 裂隙自动动作选择（依赖的 riftUpgrades 跨局保留，但「本轮选哪个动作」是本局决策）
    autoPurify: false,     // 历史字段：v4.6.67 起自动净化无开关（买断自动净化仪即常开），仅保留声明兼容旧档
    // v2.1 建筑驱动：已解锁建筑标记 + 旧档超封溢出记账 + 溢出池统计
    unlockedBuildings: {},
    buildingOverflow: {},
    epOverflowTotal: 0, _overflowRpAcc: 0,
    // v1.3 模块 D：载具采集计时器
    vehCollectTimer: 0,
    // v1.3 模块 A：AI 助手（解锁后生效；默认全关，预留线默认 30%）
    // v3.11.3：crew = 每个动作「绑定（占编）」的助手数；开启自动占编 crewSize，关闭/解绑释放，不消耗。
    ai: { autoUpgrade: false, autoHire: false, autoClaim: false, reserve: BALANCE.ai.defaultReserve, timer: 0,
        autoBuild: false, autoBuildUnlocked: false,
        autoTech: false, autoFeed: false, autoFeedUnlocked: false, autoMem: false, autoMemUnlocked: false,
        autoSnack: false, autoSnackFeed: false, assistants: 0, crew: {}, actionCounts: {}, _stallWarnAt: 0 },
    // v2.8.21 ③：自动研究开关默认字段；v3.10.5：alloc 改 assistants（助手=一次性消耗品，无编队/槽位/按类型分配）
    // v3.11.2：删除 assistantsSpent / supplyTimer（不再消耗 / 不再补给）；_stallWarnAt 复用于「编制不足」告警节流。
    // 随 NESTED_DEFAULT_KEYS 里的 'ai' 自动兜底旧档，SAVE_VERSION 保持 6。
    // v1.3 模块 E：一次性条目购入顺序（已升级区按此倒序展示）
    boughtOrder: [],
    // v2.0 故事线
    storyline: 'default',          // 当前故事线 ID
    storylinesCompleted: [],       // 已完成的故事线（多周目解锁用）
    earnedFull: 0,                // v2.5.1：本局 EP 产出全量（含被存储上限钳制部分；任务进度口径，晋升清零）
    // v2.2 岔路口重设计：三栋互斥定向建筑状态机（inactive → open → locked 单向）+ 族升级档位
    crossroad: 'inactive',         // 'inactive'（ch<5 不可见）/ 'open'（三栋可购，中立路径合法）/ 'locked'（已立誓）
    crossroadLockedBy: null,       // 立誓定向建筑 id（order_pillar / abyss_anchor / faith_shrine）
    familyUpgrades: {},            // 已购族升级档数 { D: 0..3, output: 0..2 }（跨转生保留）
    _specialTasksDone: {},         // 已完成的特殊任务
    _easterEggsFound: {},          // 已发现的彩蛋
    _pauseCycles: 0,               // 暂停/恢复循环次数
    _farewellBought: false,        // v2.9.2：sp3_farewell「离职礼盒」购买标记（每局可触发一次，转生重置）
    // v4.3.31 反馈②：馆藏认证「馆长来信」节奏落档——邀请只打一次、完成前每 2 小时一条关注提醒；
    //   不在 RUN_RESET_KEYS（= 跨晋升保留），避免晋升后剧情重播。
    _museumInvited: false,
    _museumHintAt: 0,
    // v2.0.0：囤囤鼠认证「仓管员来信」节奏落档（与馆藏认证同构，晋升不重播）
    _hoarderInvited: false,
    _hoarderHintAt: 0,
    // v2.0 线A 秩序重构者
    orderRewrites: {},             // 协议编辑器重写记录 {upgradeId: count}
    orderCompileProgress: 0,       // 编译进度
    orderLogicGates: [],           // 激活的逻辑门数组
    // v2.0 线B 深渊行者
    abyssGazeCount: 0,             // 深渊凝视次数
    chaosIntuitionEnabled: false,  // 混沌直觉开关
    chaosLogEnabled: true,         // 混沌日志开关
    // v4.3.1 反馈⑥：浏览器保活（Wake Lock）——防止休眠/息屏导致挂机产出中断；跨局保留的玩家偏好
    keepAwake: false,
    // v2.0 线C 信仰传播者
    faithTemples: 0,               // 圣殿数量
    miraclesTriggered: [],         // 已触发的神迹阈值
    prophecyNext: null,            // 当前预言内容
    // v2.0 彩蛋辅助字段
    _prestigeSkips: 0,             // 连续不选天赋次数
    _idleSec: 0,                   // 连续不操作秒数
    _catClicks: 0,                 // 影猫点击次数
    abyssGazeUnlocked: false,      // v3.4.2：凝视深渊彩蛋——已购裂隙「深渊凝视」升级（跨局保留）
    // v2.3.2 反馈②：_vehicleNames（载具命名记录）随命名彩蛋移除一并废除；旧档残留键无害随行
    _lastActionAt: Date.now(),     // 上次操作时间
    // v3.8.0：效能编排（本局策略偏好，跨周期保留；旧档缺字段由 orchestrationState 兜底）
    // v3.9.0：schedule 为四相位自定义排班表；旧档无此字段由 orchestrationSchedule 回落默认映射。
    // v3.10.3②：默认排班表统一取自 TIDE_ORCHESTRATION 单一真源（覆盖全部 6 策略中的 4 档，使值守/级联可用）。
    orchestration: { mode: 'balanced', autoTide: false, schedule: [...TIDE_ORCHESTRATION] },
    // v3.10.0：相位共鸣（默认关闭；旧档缺字段由 stateSchema.COMPAT_KEYS 自动兜底，无迁移成本）
    resonance: { ...DEFAULT_RESONANCE },
    // 系统
    paused: false, pausedAt: 0,
    lastSeen: Date.now(), startTime: Date.now(),
    // 版本
    _version: SAVE_VERSION,
  };
}

function migrateSave(raw) {
  const data = JSON.parse(raw);
  const fromVer = data._version || 1;

  // v1 -> v2 迁移
  if (fromVer < 2) {
    if (data.prestigeCount !== undefined) {
      data.prestige = data.prestigeCount;
      delete data.prestigeCount;
    }
    delete data.prestigeBonus;
    if (Array.isArray(data.pets)) {
      const obj = {};
      for (const p of data.pets) {
        if (p && p.id) obj[p.id] = { ...p, level: p.level || 1, exp: p.exp || 0, gen: p.gen || 1 };
      }
      data.pets = obj;
    }
    if (data.lastSave !== undefined) {
      data.lastSeen = data.lastSave;
      delete data.lastSave;
    }
    if (data.owned !== undefined) {
      data.upgrades = data.owned;
      delete data.owned;
    }
    if (data.pet && !data.activePets) {
      data.activePets = [data.pet];
    }
  }

  // v2 -> v3 迁移：添加故事线/特殊任务/彩蛋字段（14个新增字段兜底）
  if (fromVer < 3) {
    if (!data.storyline) data.storyline = 'default';
    if (!data.storylinesCompleted) data.storylinesCompleted = [];
    if (!data._specialTasksDone) data._specialTasksDone = {};
    if (!data._easterEggsFound) data._easterEggsFound = {};
    if (data._pauseCycles === undefined) data._pauseCycles = 0;
    // 线A
    if (!data.orderRewrites) data.orderRewrites = {};
    if (data.orderCompileProgress === undefined) data.orderCompileProgress = 0;
    if (!data.orderLogicGates) data.orderLogicGates = [];
    // 线B
    if (data.abyssGazeCount === undefined) data.abyssGazeCount = 0;
    if (data.chaosIntuitionEnabled === undefined) data.chaosIntuitionEnabled = false;
    if (data.chaosLogEnabled === undefined) data.chaosLogEnabled = true;
    // 线C
    if (data.faithTemples === undefined) data.faithTemples = 0;
    if (!data.miraclesTriggered) data.miraclesTriggered = [];
    if (data.prophecyNext === undefined) data.prophecyNext = null;
    // 彩蛋辅助
    if (data._prestigeSkips === undefined) data._prestigeSkips = 0;
    if (data._idleSec === undefined) data._idleSec = 0;
    if (data._catClicks === undefined) data._catClicks = 0;
    // v2.3.2 反馈②：_vehicleNames 迁移补齐随命名彩蛋移除一并废除
    if (data._lastActionAt === undefined) data._lastActionAt = Date.now();
  }


  // v3 -> v4 迁移：v2.1 建筑驱动转向（旧科技效果 -> 等效建筑等级，PM 设计文档 4.1 公式）
  if (fromVer < 4) {
    data.unlockedBuildings = data.unlockedBuildings || {};
    data.buildingOverflow = data.buildingOverflow || {};
    data.buildings = data.buildings || {};
    data.epOverflowTotal = 0; data._overflowRpAcc = 0;
    const caps = {};
    for (const b of BALANCE.buildingsV21) caps[b.id] = b.cap;
    // 逐科技 -> 目标建筑等级（同建筑多来源取 max；加法类 ceil(比值)，乘算类 ceil(log(M)/log(v))）
    const TECH_MIGRATE_V21 = {
      warmup:      { warmup_node: 5 },
      lean:        { warmup_node: 5, eff_tower: 2 },
      eff2:        { eff_tower: 3 },
      auto2:       { dispatch_hub: 1 },
      speed2:      { double_workshop: 4 },
      quantum2:    { quantum_stacker: 3 },
      singular:    { singularity_core: 4 },
      transcend:   { transcend_temple: 7 },
      ascend:      { ascend_spire: 8 },
      eternity:    { eternity_hall: 8 },
      true_end:    { end_shrine: 8 },
      click_up:    { field_1: 4 },
      extra_click: { field_1: 2 },
      click10:     { field_2: 4 },
      mega_click:  { field_3: 4 },
      grand_click: { field_4: 3 },
      crit_click:  { crit_furnace: 1 },
      cps_crit:    { crit_reactor: 1 },
      crit2:       { crit_reactor_2: 1 },
      cheap_start: { bargain_shop: 3 },
      cost_opt:    { negotiate_seat: 3 },
      cheap2:      { purchase_office: 3 },
      cost3:       { purchase_office_2: 2 },
      grand_cost:  { purchase_office_3: 3 },
      focus_opt:   { focus_core: 1 },
      teamwork:    { coop_hall: 3 },
      team2:       { team_temple: 2 },
      team3:       { super_team: 2 },
      // v5.0：节能电池 I/II 与晋升奖励建筑（初探实验台等 5 座）已删除——旧科技→建筑迁移一并下线。
      // v5.1.8：离线效率/上限改由「远程协作」基线 + 天赋/遗物/研究/镜像提供（离线升级已下线）
      patience:    { chance_sensor: 1 },
      event_boost: { chance_sensor_2: 1 },
      luck:        { lucky_nebula: 1 },
      event3:      { event_tide_lab: 1 },
      morale2:     { proj_supervisor: 1 },
      project2:    { proj_parallel: 1 },
    };
    const target = {};
    for (const [tid, map] of Object.entries(TECH_MIGRATE_V21)) {
      if (!data.tech || !data.tech[tid]) continue;
      for (const [bid, lv] of Object.entries(map)) {
        target[bid] = Math.max(target[bid] || 0, lv);
      }
    }
    for (const [bid, lv] of Object.entries(target)) {
      const cap = caps[bid] || 0;
      const cur = data.buildings[bid] || 0;
      const want = Math.max(cur, lv);
      const final = Math.min(want, cap);
      if (want > cap) data.buildingOverflow[bid] = (data.buildingOverflow[bid] || 0) + (want - cap);
      data.buildings[bid] = final;
      data.unlockedBuildings[bid] = true; // 迁移获得的建筑视为已解锁（免二次 RP 解锁）
    }
    data._v21Migrated = true; // main.js 启动时一次性 toast
  }

  // v4 -> v5 迁移（v5.2.11 岔路口下线）：仅保留 familyUpgrades 跨转生档位补齐。
  // 旧档即使带 storyline / crossroad 字段，也由启动幂等链 ensureStorylineRuntime 一律迁回 default 并清除定向建筑。
  if (fromVer < 5) {
    data.crossroad = 'inactive';
    data.crossroadLockedBy = null;
    data.familyUpgrades = data.familyUpgrades || {};
    data._v22Migrated = true;
  }

  // v5 -> v6 迁移：v2.3 资源发现标记（顶栏渐进显示）。按存量值直写，幂等 0 弹窗；
  // 开局四常显项恒 true；其余按「曾持有过」语义以存量 >0 回填（rerun 加载即恒可见，含已花光的旧资源）。
  if (fromVer < 6) {
    const D = data.resDiscovered = data.resDiscovered || {};
    D.ep = D.cps = D.run = D.tide = true;
    if ((data.rp || 0) > 0) D.rp = true;
    if ((data.prestigePoints || 0) > 0) D.rank = true;
    if ((data.prestigePoints || 0) > 0 || (data.es || 0) > 0) D.es = true;
    if ((data.faith || 0) > 0) D.faith = true;
    if ((data.pt || 0) > 0) D.pt = true;
    if ((data.dm || 0) > 0) D.dm = true;
  }

  // v4.6.53 异兽双型：常驻型（机巧兵/深渊龙/圣光蛾）不可出战——旧档若把它们排在出战位则摘下。
  //   幂等清洗（不 bump SAVE_VERSION）：在册即全额生效，摘下不损失任何加成，只是不再占 3 个出战位。
  if (Array.isArray(data.activePets)) {
    data.activePets = data.activePets.filter(id => !PET_RESIDENT_IDS.has(id));
  }

  data._version = SAVE_VERSION;
  return data;
}

export function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return defaultState();
    const migrated = migrateSave(raw);
    // v4.8.12 反馈①：旧档没有本局天数基准时沿用账号级 startedAt——更新后不因缺字段瞬间归零，
    //   只有之后的晋升才把 runStartedAt 重置到第 0 天。
    if (migrated.runStartedAt === undefined) migrated.runStartedAt = migrated.startedAt;
    // v3.10.0：跨局保留 / 缺失补齐 / 嵌套兜底三份清单全部由 core/stateSchema.js 单一真源派生，
    // 不再在 load() 内联白名单（新增字段只需在 schema 声明一次）。
    const base = defaultState();
    // v3.10.0 修复：mergeCrossRun 会把旧档的 resDiscovered 直接赋给 defs，若再用 defs 作为
    // 嵌套兜底源就成了「拿残缺对象补自己」，旧档缺子键时 rp / faith 等会是 undefined。
    // 嵌套兜底必须用未被旧档覆盖的纯净默认值。
    const defs = mergeCrossRun({ ...base }, migrated);
    fillMissingFields(migrated, defs);
    applyNestedDefaults(migrated, base);
    // v2.5 ①：裂隙门控旧档兼容标记——v2.4 及以前已有 DM/RP 锚点进度（已购载具/灵感工坊
    // 或对应 resDiscovered 已写）的旧档视为已解锁探采平台/深渊商店，不回退；
    // v2.5 起新档不再因「购入载具」解锁（解锁前提改为触发深渊裂隙）。
    if (!migrated._riftSeen && migrated._v25Legacy === undefined) {
      const up = migrated.upgrades || {};
      const rd = migrated.resDiscovered || {};
      if ((up.scooter || 0) >= 1 || rd.dm === true || (up.atrium || 0) >= 1 || rd.rp === true) {
        migrated._v25Legacy = true;
      }
    }
    const out = { ...defs, ...normalizeCrew(migrated), _version: SAVE_VERSION };
    // 5.3 开局协议多选：旧档的单协议 { id, tier, gameplay } 迁移为映射表；空值归一为 {}
    if (out.ppProtocol && typeof out.ppProtocol === 'object' && out.ppProtocol.id) {
      const legacy = out.ppProtocol;
      out.ppProtocol = legacy.id ? { [legacy.id]: { tier: Math.max(1, Math.floor(Number(legacy.tier) || 1)), gameplay: legacy.gameplay || null } } : {};
    } else if (!out.ppProtocol || typeof out.ppProtocol !== 'object' || Array.isArray(out.ppProtocol)) {
      out.ppProtocol = {};
    }
    // v4.0.5：职级点必须是整数。历史版本 ppMult() 的 √2 / ×3 曾写出 1.41421356…，
    //   只在结算侧 round 挡不住已经落盘的旧档小数（顶栏会一直显示长小数），
    //   所以读取侧再收敛一次：旧档一次性变整数，新档本就不会产生小数。
    out.prestigePoints = Math.max(0, Math.round(Number(out.prestigePoints) || 0));
    // v4.1.1 BUGFIX：清理旧档 rAF 基计时脏值。v4.1.0 前 resourceFlows 用 ctx.now
    //   （performance.now() 毫秒 ~1e5）写 lazySince/lazyLowSince，而 isLazy() 与显示层用
    //   Date.now()（Unix ~1.7e12）做差 → 「怠工已持续 1794875137s」且 isLazy 恒 true。
    //   v4.1.0 只修了写入侧、存量未迁移；这里按时间戳量级兜底（Unix 毫秒必 > 1e12），
    //   旧档一次性归零，新档本就不会产生脏值。0/null/未声明一律归零（本就是「未计时」语义）。
    if (!(out.lazySince > 1e12)) out.lazySince = null;
    if (!(out.lazyLowSince > 1e12)) out.lazyLowSince = null;
    // v4.2.0：版本更新一次性清洗——清掉旧档宗教早解锁残留标记（_religionHintSeen），
    //   使宗教入口回到「章节门禁 + 真实解锁态」判定。独立 _upgradeVer 保证只清一次，
    //   玩家后续自己触发的标记不会被反复误删。
    // v5.2.2：裂隙不再产余烬，余烬改由深渊赛车独家供给（约 1.2 / 游戏年），价格同步降到 1~5 量级。
    //   旧档从封印/拥抱/深入攒下的余烬（实测可达 160+）若原样带入，会一次买穿全部强化，
    //   前期长线节奏直接失效。按 10:1 折算并封顶 5（约 4 游戏年自然产量），一次性幂等迁移。
    if (!out._emberV522) {
      const legacy = Number(out.riftEmber) || 0;
      if (legacy > 5) out.riftEmber = Math.min(5, Math.round(legacy) / 10);
      out._emberV522 = true;
    }
    // v5.2.11：岔路口三选一立誓与三条故事线分支整体下线。
    // 所有旧档（含已是 v6 的选线档）一律迁回默认线；三栋定向建筑 fx:null 本无数值，直接移除；
    // 幂等：迁移后 crossroad=inactive / storyline=default，重复读取不再变化。
    out.storyline = 'default';
    out.crossroad = 'inactive';
    out.crossroadLockedBy = null;
    out.vowPolicyBoost = false;
    if (out.buildings) {
      for (const bid of ['order_pillar', 'abyss_anchor', 'faith_shrine']) delete out.buildings[bid];
    }
    // v5.2.22 反馈④：旧版事件曾用 Date.now() 墙钟写 buffUntil（与 v5.3 起的游戏钟 gameMs 双口径），
    //   离线/暂停越久剩余时间被放大得越离谱（实报「产出-40%（196.18 游戏天）」）。
    //   合法限时增益/减益上限 ≤ 9 游戏天（事件/任务/裂隙），超出 30 游戏天必为旧口径残留 → 直接到期清空。
    const __gn = gameNow(out);
    const __maxBuffMs = 30 * MS_PER_DAY;
    if (Number(out.buffUntil) > __gn + __maxBuffMs) { out.buffUntil = 0; out.buffMult = 1; }
    if (Number(out.clickBuffUntil) > __gn + __maxBuffMs) { out.clickBuffUntil = 0; out.clickBuffMult = 1; }
    runUpgrades(out);
    return out;
  } catch (err) {
    // v4.0.5：加载失败绝不静默丢档——先把手上的原始串备份到独立键（玩家仍可从备份导出/回滚），
    //   再回落默认值；错误进控制台，便于定位是哪一段迁移把存档读崩的。
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) localStorage.setItem(SAVE_KEY + '_broken_backup', raw);
    } catch { /* 备份失败不影响启动 */ }
    if (typeof console !== 'undefined' && console.error) {
      console.error(`[存档] 读取失败，已备份到 ${SAVE_KEY}_broken_backup（进度未被删除）`, err);
    }
    return defaultState();
  }
}

export function save(S) {
  S.lastSeen = Date.now();
  localStorage.setItem(SAVE_KEY, JSON.stringify(S));
}

export function reset() {
  localStorage.removeItem(SAVE_KEY);
  return defaultState();
}

export let S = load();

// v3.3.0 线程绑定系统：旧档兼容——补全线程职业/等级/绑定字段，确保转化器开关存在
function normalizeCrew(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  if (raw.converterOn === undefined) raw.converterOn = { vehicles: true, atrium: true };
  if (!Array.isArray(raw.cultists)) return raw;
  const normals = Object.values(PROFESSION_BY_ID).filter(p => p.id !== LAZY_PROFESSION_ID && p.id !== LEADER_PROFESSION_ID);
  for (const c of raw.cultists) {
    if (c.profession === undefined) c.profession = normals[Math.floor(Math.random() * normals.length)].id;
    if (c.level === undefined) c.level = 1;
    if (c.xp === undefined) c.xp = 0;
    // v4.3.23 反馈①：独立 leaderLv 字段下线——领导等级走普通 c.level。旧档迁移：
    //   取 max(level, leaderLv-1) 合并（Lv10 领导旧档 → 普通等级至少 9 级；levelCap=10，
    //   薪资随等级涨、全局加成不倒退；XP 置该级阈值，后续按普通路径继续积累）。
    if (c.leaderLv !== undefined && Number(c.leaderLv) > 1) {
      const mergedLv = Math.max(c.level || 1, Math.min(9, (Math.floor(Number(c.leaderLv)) || 1) - 1));
      c.level = mergedLv;
      // XP 阈值内联计算（100×lv^1.8，与 threadBinding.xpThreshold 同式；state.js 不 import 模块层防成环）
      c.xp = mergedLv <= 1 ? 0 : Math.floor(100 * Math.pow(mergedLv, 1.8));
    }
    delete c.leaderLv;
    if (c.boundTo !== undefined && c.boundTo !== null && raw.converterOn && raw.converterOn[c.boundTo] === false) c.boundTo = null;
  }
  // v3.3.1 反馈⑤：领导者唯一——旧档若存在多位领导者，只保留第一位
  // v3.7.1 反馈①：领导者是全局加成位（与 threadBinding.canBind 同口径），
  //   旧档残留的岗位绑定在加载时一并清除，避免旧档继续占用岗位吃转化加成
  let seenLeader = false;
  for (const c of raw.cultists) {
    if (!c.leader) continue;
    c.boundTo = null;
    if (seenLeader) c.leader = false; else seenLeader = true;
  }
  return raw;
}
