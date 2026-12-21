// v3.10.0 核心玩法抽象（状态生命周期层）：状态字段清单的单一真源。
//
// 背景：v3.9.0 之前，同一批状态字段的「生命周期语义」被复制成 6+ 份互不对齐的清单：
//   defaultState() 字面量 / load() 的 crossRun 白名单 / load() 的 newFields 补齐白名单 /
//   doPrestige() 与 doReincarn() 两份本局重置 / resumeGameClock() 的绝对时间戳顺延 /
//   DISCOVER_TOASTS + discStatIds + discAnchorKeys + resDiscovered 的资源发现键。
// 新增一个字段要人肉改 4~7 处，漏一处即静默 bug（弹框期间计时流逝、转生未清零、顶栏不显示）。
//
// 本模块把「清单」收敛为声明，把「消费动作」收敛为纯函数；defaultState() 仍是默认值的唯一真源
// （本模块不复制任何默认值，只复制键名），因此重构不引入任何数值漂移，SAVE_VERSION 保持 6。
//
// 接线纪律（由 tests/v3100-state-schema.test.mjs 静态审计锁死）：
//   - 清单内每个键必须存在于 defaultState() 输出（无孤儿键）；
//   - state.js / main.js / prestige.js 不得再内联同名清单，必须消费本模块；
//   - 新增状态字段时，只需在此声明一次，并用审计测试确认覆盖。
// 注意：本模块刻意不 import state.js —— state.js 需要消费本模块的清单，反向 import 会形成循环。
// 覆盖率审计由调用方传入 Object.keys(defaultState())。

// ① 跨局保留：load() 时从旧档覆盖默认值（转生/轮回不清空）
export const CROSS_RUN_KEYS = Object.freeze([
  'es', 'prestigePoints', 'eternal', 'achievements', 'religion', 'faith', 'offHistory',
  'allTimeEp', 'storylinesCompleted', 'storyline', 'crossroad', 'crossroadLockedBy',
  'familyUpgrades', 'resDiscovered', 'delve', 'vs', 'riftEmber', 'riftUpgrades',
  'riftLevelTech', '_religionHintSeen', 'relics', 'abyssGazeUnlocked',
  'mirror', // v2.5.0：镜像协议跨转生层（战功 / 战争科技 / 已坐议席）
  '_purifierSeen', // v3.12.6 ⑤：净化节点族「见过就永久可见」——熵减协议是本局科技，晋升后重置
  '_petBuys', // v4.8.9：口粮/零食分档解锁计数（跨晋升保留，一次解锁长期有效）
  // 5.3 晋升层：记忆碎片与 ES 深度节点是元资源/永久解锁，跨晋升保留
  // 开局协议是跨局元进度（可多选、独立升档），也随晋升保留；拾取窗口 memoryPick 仍随本局重置。
  'memoryShards', 'depthNodes', 'ppProtocol',
]);

// ② 旧档补齐：字段缺失时用默认值填上（与 ① 语义不同，允许重叠：保留 vs 补齐）
export const COMPAT_KEYS = Object.freeze([
  'tidePhase', 'tideTimer', 'corruption', 'wageState', 'buildings', 'vehCollectTimer', 'ai',
  'boughtOrder', 'unlockedBuildings', 'buildingOverflow', 'epOverflowTotal', '_overflowRpAcc',
  'delve', 'vs', 'storyline', 'storylinesCompleted', '_specialTasksDone',
  '_easterEggsFound', '_pauseCycles', 'crossroad', 'crossroadLockedBy', 'familyUpgrades',
  '_farewellBought', 'orderRewrites', 'orderCompileProgress', 'orderLogicGates',
  'abyssGazeCount', 'chaosIntuitionEnabled', 'chaosLogEnabled', 'cosmos',
  'faithTemples', 'miraclesTriggered', 'prophecyNext', '_prestigeSkips', '_idleSec',
  '_museumInvited', '_museumHintAt', // v4.3.31 反馈②：馆藏认证剧情日志节奏（邀请一次 / 每 2 小时关注）
  '_hoarderInvited', '_hoarderHintAt', // v2.0.0：囤囤鼠认证剧情日志节奏（与馆藏认证同构）
  '_catClicks', '_lastActionAt', 'resDiscovered', 'abyssGazeUnlocked',
  'keepAwake', // v4.3.1 反馈⑥：旧档无此键缺省补 false；不在 RUN_RESET_KEYS 即晋升不清（玩家偏好，不入章节快照）
  'achievementTimes', // v4.3.2 反馈②：成就解锁时间戳（与 achievements 同寿命，旧档缺省 {} 回落注册表序）
  // v3.10.0：新增状态字段一律在此声明即自动兜底，无需 bump SAVE_VERSION
  'resonance',
  'tasks', 'chapterPrestigeAt', '_taskChapter', '_echoBonus', 'chPrestigeCount', 'chPpAwarded', 'chEsAwarded', // v4.5.0：章节职守（跨晋升保留，换章重算）
  // v3.10.2 ④：本局运行时快照旧档缺省补齐（见 RUN_RUNTIME_KEYS）
  '_rpOverflowSeen', '_epCapBasisCps', '_epCapBasisSig', '_hatchEma',
  '_epRate5d', '_rpRate5d', '_chTaskBase', 'gameMs',
  '_purifierSeen',
  // v3.12.13：资源增减 / 升级购买统计（与 RUN_RUNTIME_KEYS 同源，旧档兜底补齐）
  '_gainRes', '_spentRes', '_buyRes', '_projOnce', '_petActs', '_petBuys',
  'galaxyDone', // v3.12.7 ⑦：按星系的探索回数（与 colonies 同寿命，跨本局保留）
  'expeditionAuto', // v5.6：每星球自动探索开关（旧档缺省 {}）
  'mirrorRun', // v2.5.0：镜像本局层（契约 / 议席 / 战功基准），旧档兜底补齐
  '_purchaseQueues', // v5.1 5.3：建造队列（旧档缺省由 NESTED 兜底为空对象）
  // 5.3 晋升层：协议/拾取窗口为旧档补齐（缺省 null/0）
  'ppProtocol', 'memoryPick', 'memoryShards', 'depthNodes',
  'returnGift', // v5.1.8：回归礼包（离线回来的一次性限时产出加成）
  'racing', // v5.2.1：P房 / 深渊赛车（本局制）
  'abyssWork', // v5.2.2：裂隙强化 / 遗物逐项工期（跨晋升保留，随游戏时钟结算）
]);

// ③ 深兜底：嵌套对象字段部分缺失时逐键补齐（不覆盖已有值）
export const NESTED_DEFAULT_KEYS = Object.freeze(['wageState', 'ai', 'resDiscovered', 'resonance', 'mirror', 'mirrorRun', '_projOnce', '_purchaseQueues', 'returnGift', 'racing', 'abyssWork']);

// ④ 绝对时间戳：弹框暂停恢复时整体顺延，否则 Date.now() 型计时会在弹框期间暗中流逝。
//    支持 'a.b' 路径；只对有限正数生效（与原 `if (S.x > 0)` 口径一致，且更安全）。
export const ABSOLUTE_CLOCK_PATHS = Object.freeze([
  // v4.3.29 反馈①：暂停不推进游玩天数——本局开始时间同样是「游戏钟」，
  //   暂停/弹框暂停期间必须与其它绝对时钟一起顺延，否则顶部天数与存档天数照走真实时间。
  'startedAt',
  'runStartedAt', // v4.8.12：本局天数基准（晋升归零）同样随暂停顺延
  // 5.3 修复：以下三个字段已改用 gameNow(S)（游戏时钟 S.gameMs）计算，暂停/离线期间随 gameMs 自然冻结，
  //   绝不能再按真实暂停时长顺延——否则「分母冻结、分子被推后」会让剩余时间凭空膨胀（实报：深入剩 103795s）。
  //   riftExpedition.until / activeRift.expiresAt / _collapseAt 已从本清单移除。
  // v5.2.16 口径校正（此前注释与代码相反）：本清单里剩下的仍是 **Date.now() 墙钟** 字段，
  //   暂停/弹框时必须随真实暂停时长顺延，否则它们会在弹框期间暗中流逝。
  //   · nextEventAt —— events.js / state.js 初始化 / frameSystems 全部用 Date.now() 读写；
  //   · lazySince   —— economy.js 的怠工判定与倒计时全部用 Date.now()；
  //   · pausedAt    —— 暂停机制自身的起点，由 resume 结算后清零。
  //   restBonusUntil 已于本轮改走 gameNow(S)（wages.js 写入 / economy.js 读取，此前读写双口径），
  //   故移出本清单——它和裂隙远征等游戏钟字段一样，暂停时随 gameMs 冻结、绝不顺延。
  'nextEventAt', 'lazySince', 'pausedAt',
]);
export const PROJECT_CLOCK_FIELDS = Object.freeze(['deadline', 'pendingAt', 'startsAt']);

// ⑤ 本局重置：晋升 / 轮回共用的字段集。两者的差异（AI 核心科技、天赋豁免、裂隙远征等）
//    由 resetRunState(S, defs, opts) 的 opts 显式表达，不再靠两份复制代码漂移。
export const RUN_RESET_KEYS = Object.freeze([
  'ep', 'runEarned', 'earnedFull', 'upgrades', 'tech', 'focusLevel', 'projects', 'cultists',
  'wageState', 'corruption', 'vehCollectTimer', 'pets', 'petFood', 'petSnack', 'petSilo', 'petSnackSpecial', 'activePets',
  'buffMult', 'buffUntil', 'clickBuffMult', 'clickBuffUntil', 'petXpMult', 'petXpUntil',
  'returnGift', // v5.1.8：礼包是本局限时加成，晋升/轮回一并清空
  'fuseLuckUntil', 'staffUnhappy', '_farewellBought', 'activeRift',
  'crossroad', 'crossroadLockedBy', 'policies', 'policyRerolls', 'vowPolicyBoost', 'policyPickDay',
  'cosmos', 'resDiscovered',
  // v3.12.0 反馈⑪：以下资产改为「本局制」——晋升 / 轮回一律清零，只保留跨局资产
  // （职级点 / ES / 成就 / 宗教 / 深潜 / 回响 / 永恒 / 已完成故事线）。
  'ai', 'rp', 'rpTheories', 'riftEmber', 'riftUpgrades', 'riftLevelTech', 'riftExpedition',
  // v4.8.12 反馈③：FP / PT / DM 改为本局资源——晋升后不携带到下一章节，避免跨章囤积碾压新章节奏。
  //   （faith 同时在 CROSS_RUN_KEYS：读档保留余额；晋升重置由本清单负责，二者语义不冲突。）
  'faith', 'pt', 'dm',
  'racing', // v5.2.1：赛车实例与解锁是本局决策
  // v4.8.12 反馈①：游戏天基准随晋升归零——顶栏从第 0 天重新计（模块解锁仍走账号级 startedAt）。
  'runStartedAt',
  // v4.0.9 反馈⑫：自动转化开关全套随本局重置——「晋升以后自动转化应该全部初始化」。
  // 玩家开关（converterOn / 镜像三键）回默认开启；能力解锁（ptAutoHatch，EP 购买）与
  // 级数（ptHatchLv）是本局投入，随 upgrades 同寿命；裂隙自动动作（riftAuto）与自动
  // 净化开关（autoPurify）依赖的 riftUpgrades 跨局保留，但「本局开不开」是本局决策。
  'converterOn', 'atriumOn', '_probeEnabled', 'ptDistillOn', 'ptAutoHatch', 'ptHatchLv', 'riftAuto', 'autoPurify',
  // v2.5.0：镜像契约与议席是本局承诺，晋升后重新谈——战功/科技留在 S.mirror（跨转生）
  'mirrorRun',
  // v5.1 5.3：建造队列随本局重置
  '_purchaseQueues',
  // 5.3 晋升层：拾取窗口是本局决策，随本局重置（记忆碎片/深度节点/开局协议跨局保留）
  'memoryPick',
]);

// ⑤-b 本局运行时快照：EP 上限「时间基座」与孵化消耗 EMA。
//    v3.10.2 反馈④：这些字段此前既不在跨局保留清单、也不在本局重置清单，导致「重置本局后
//    仍带着上一局的过高 EP / RP 上限」。它们描述的是本局的结构性投入与计时进度，
//    必须与 upgrades 一起清零，让 rpCap() 回到新档 3,000 再随扩容缓慢增长。
//    默认值由 defaultState() 提供（与 RUN_RESET_KEYS 同一赋值路径），不在此复制数值。
export const RUN_RUNTIME_KEYS = Object.freeze([
  '_rpOverflowSeen', '_epCapBasisCps', '_epCapBasisSig', '_hatchEma',
  '_epRate5d', '_rpRate5d',
  '_purifierSeen',
  // v3.12.13：资源增减 / 升级购买统计（任务进度口径）；晋升 / 轮回清零，避免跨局累计偏差
  '_gainRes', '_spentRes', '_buyRes', '_projOnce', '_petActs',
]);

// ⑥ 资源发现：顶栏统计条 id ↔ 锚点 key ↔ toast 文案，三处此前各自手写一份。
export const ALWAYS_VISIBLE_RESOURCES = Object.freeze(['ep', 'cps', 'run', 'tide']);
export const RESOURCE_DISCOVERY = Object.freeze([
  { key: 'rp',    statId: 'h-rp',    anchorKey: 'rp',    toast: '新资源：研究点 RP——科技树货币' },
  // v5.1 5.3：顶栏只展示 EP/RP 可兑换资源；ES / 职级 / 回响 / 子货币一律不上顶栏。
  { key: 'faith', statId: 'h-faith', anchorKey: 'faith', toast: '新资源：信仰（FP）' },
  { key: 'pt',    statId: 'h-pt',    anchorKey: 'pt',    toast: '新资源：PT' },
  { key: 'dm',    statId: 'h-dm',    anchorKey: 'dm',    toast: '新资源：深渊物质 DM' },
]);

/** 资源发现标记默认值：开局四常显项恒 true，其余按锚点完成点亮。 */
export function defaultResDiscovered() {
  const d = {};
  for (const k of ALWAYS_VISIBLE_RESOURCES) d[k] = true;
  for (const r of RESOURCE_DISCOVERY) d[r.key] = false;
  return d;
}

function clone(v) {
  return (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
}

/** load()：跨局字段从旧档覆盖默认值。 */
export function mergeCrossRun(defs, migrated) {
  for (const k of CROSS_RUN_KEYS) {
    if (migrated[k] !== undefined) defs[k] = migrated[k];
  }
  return defs;
}

/** load()：旧档缺失字段用默认值补齐。 */
export function fillMissingFields(migrated, defs) {
  for (const k of COMPAT_KEYS) {
    if (migrated[k] === undefined) migrated[k] = clone(defs[k]);
  }
  return migrated;
}

/** load()：嵌套对象部分缺失时逐键补齐（不覆盖已写值）。 */
export function applyNestedDefaults(migrated, defs) {
  for (const key of NESTED_DEFAULT_KEYS) {
    const d = defs[key], cur = migrated[key];
    if (!d || typeof d !== 'object' || !cur || typeof cur !== 'object') continue;
    for (const k of Object.keys(d)) if (cur[k] === undefined) cur[k] = clone(d[k]);
  }
  return migrated;
}

function resolvePath(obj, path) {
  const parts = path.split('.');
  let host = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!host || typeof host !== 'object') return null;
    host = host[parts[i]];
  }
  return (host && typeof host === 'object') ? { host, key: parts[parts.length - 1] } : null;
}

/**
 * 任务时钟顺延：暂停 / 离线期间任务冻结（剩余时间不消耗、不到期、不需补发奖励）。
 * 与 applyOffline() 的「离线期间任务冻结」同口径；单独导出便于暂停结算复用与单测。
 */
export function shiftProjectClocks(S, ms) {
  if (!S || !Number.isFinite(ms) || ms <= 0) return 0;
  let n = 0;
  for (const p of (S.projects || [])) {
    if (!p || typeof p !== 'object') continue;
    for (const f of PROJECT_CLOCK_FIELDS) {
      if (Number.isFinite(p[f]) && p[f] > 0) { p[f] += ms; n++; }
    }
  }
  return n;
}

/** 弹框暂停恢复：把全部绝对时间戳整体顺延 ms 毫秒。返回实际顺延的字段数。 */
export function shiftAbsoluteClocks(S, ms) {
  if (!S || !Number.isFinite(ms) || ms <= 0) return 0;
  let n = 0;
  for (const path of ABSOLUTE_CLOCK_PATHS) {
    const slot = resolvePath(S, path);
    if (!slot) continue;
    const v = slot.host[slot.key];
    if (Number.isFinite(v) && v > 0) { slot.host[slot.key] = v + ms; n++; }
  }
  return n + shiftProjectClocks(S, ms);
}

/**
 * 晋升用的本局重置（v4.2.X：轮回已移除，重置只剩这一条路径）。
 * @param {object} S 当前状态
 * @param {object} defs defaultState() 的输出（默认值唯一真源）
 * @param {{keepAiCore?:boolean, keepFocus?:boolean}} opts 两条转生路径的差异
 */
export function resetRunState(S, defs, opts = {}) {
  const prevDiscovered = S.resDiscovered;
  const prevFocus = S.focusLevel;
  for (const k of RUN_RESET_KEYS) S[k] = clone(defs[k]);
  // v3.10.2 ④：本局运行时快照（EP 上限时间基座 / 孵化 EMA）与 upgrades 一起归零。
  // 不清会让「转生/轮回后 RP 上限仍停在上一局的千万级」，与「新局从 3,000 缓慢扩容」的预期相反。
  for (const k of RUN_RUNTIME_KEYS) S[k] = clone(defs[k]);
  // 资源发现：只保留跨周期锚点，其余重新发现（与 v3.9.0 两份实现的逐字口径一致）
  // v3.12.3 反馈⑤：DM 一旦发现即永久保留——它由深渊裂隙给出、且 DM 本身是跨转生资产，
  //   若晋升后 dm 锚点回落 false，遗物页 / 深渊商店 / 净化节点会整块变回「???」（用户实报）。
  S.resDiscovered = {
    ep: true,
    es: !!(prevDiscovered && prevDiscovered.es),
    faith: !!(prevDiscovered && prevDiscovered.faith),
    rp: !!(prevDiscovered && prevDiscovered.rp),
    dm: !!(prevDiscovered && prevDiscovered.dm),
  };
  // 晋升保留 AI 管理核心科技，轮回不保留
  S.tech = opts.keepAiCore ? { ai_core: true } : {};
  // legacy 天赋保留本局专注等级
  if (opts.keepFocus) S.focusLevel = prevFocus;
  // 重置后上限回落，隐式保留的余额必须同步钳到新上限，避免「31m / 3,000」与超上限购买。
  // clamp 由调用方注入（economy.clampRunResourceBalances），避免 stateSchema 反向依赖玩法模块。
  if (typeof opts.clamp === 'function') opts.clamp(S);
  return S;
}

/**
 * 纯函数：把余额钳到各自上限，返回被钳制的字段数。
 * caps 由调用方在「重置完成后」计算，确保用的是新上限而非旧上限。
 */
export function clampCappedResources(S, caps) {
  if (!S || !caps) return 0;
  let n = 0;
  for (const [key, cap] of Object.entries(caps)) {
    if (!Number.isFinite(cap) || cap < 0) continue;
    const v = S[key];
    if (Number.isFinite(v) && v > cap) { S[key] = cap; n++; }
  }
  return n;
}

/** 审计用：全部被声明的顶层状态字段名（含路径首段），供单测与 defaultState() 全集比对。 */
export function declaredFieldNames() {
  const out = new Set([
    ...CROSS_RUN_KEYS, ...COMPAT_KEYS, ...NESTED_DEFAULT_KEYS,
    ...RUN_RESET_KEYS, ...RUN_RUNTIME_KEYS,
    ...ABSOLUTE_CLOCK_PATHS.map(p => p.split('.')[0]),
  ]);
  return [...out];
}

/**
 * 审计用：resDiscovered 命名空间下的键。
 * 注意：cps / run / tide / rank 是「资源发现标记」的子键，不是顶层状态字段，
 * v3.10.0 初版把它们混进 declaredFieldNames() 导致孤儿键误报，此处拆成独立命名空间。
 */
export function declaredDiscoveryKeys() {
  return [...new Set([...ALWAYS_VISIBLE_RESOURCES, ...RESOURCE_DISCOVERY.map(r => r.key)])];
}

/** 审计用：声明中是否存在 defaultState() 里没有的孤儿键。 */
export function orphanFieldNames(actualKeys) {
  const actual = new Set(actualKeys || []);
  // 绝对时间戳中的运行时字段（旧档可缺省）不要求出现在 defaultState()
  const runtimeOnly = new Set(['_collapseAt', 'restBonusUntil', 'lazySince', 'collapsed']);
  return declaredFieldNames().filter(k => !actual.has(k) && !runtimeOnly.has(k));
}
