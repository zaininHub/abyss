// v3.11.2 核心玩法抽象（自动化动作层）：AI 自动化动作的「声明单一真源」。
//
// 模型反转（v3.11.3）：v3.10.5 把 AI 助手改成一次性消耗品（每次动作烧 1 名 + 自动补给流回血），
// v3.11.0 把动作元数据下沉到这里。v3.11.2 收到反馈「AI 助手不是每执行一次消耗一个，而是负责自动化、
// 类似班组」先反转为「常驻班组（自动均分）」，v3.11.3 进一步按用户示例收敛为「手动占编（绑定）」：
//   - AI 助手是自动化工人池（保留购买、价格递增限购），不再是燃料；
//   - 开启某动作默认占编 crewSize（1）名助手，其余留在空闲池；玩家可手动 +/− 调整占编数（类似线程绑定到转化器岗位）；
//   - 每个动作每周期执行次数 = 该动作「绑定」的助手数（越多越强，对应班组「线程越多产出越高」）；
//   - 关闭 / 解绑即释放占编回空闲池，常驻不消耗。
// 因此 assistantCost 语义从「每次消耗」改为 crewSize（每动作占编基准，常驻、不消耗）。
//
// 本模块仍是纯数据声明 + 纯求值函数（零 import、零 DOM、零副作用，可直接 Node 单测）。
//   - AI_ACTIONS 是「id ↔ 开关 key ↔ 分组 ↔ 占编基准」的唯一真源；
//   - AI_CREW_REQUIRED_IDS / ALL_OFF_SWITCH_KEYS 是派生清单，供双向审计测试锁死「声明 → 占编」接线。
//
// 接线纪律（tests/v3110-ai-registry.test.mjs 静态审计锁死）：
//   - 新增动作只需在 AI_ACTIONS 加一行，并把执行器接进 ai.js 的 EXECUTORS 表；
//   - 占编基准为 0 时也必须显式声明（禁止靠「没写」隐式表达）；
//   - 一键全关 / 开关总闸 / 面板渲染一律消费本模块派生清单，禁止内联开关集合。

export const AI_ACTION_GROUPS = Object.freeze([
  Object.freeze({
    key: 'basic',
    name: '基础自动化',
    hint: '需 AI 助手编制',
    note: '研究「AI 管理核心」即可开启',
  }),
  Object.freeze({
    key: 'advanced',
    name: '进阶自动化',
    // v3.11.0 反馈：原 hint/note 在窄卡末行掉单字（getClientRects 实测 12px 孤字）。
    // 面板只陈述自身口径；具体解锁入口写在各自的商店/科技卡里，不在此拼一行。
    hint: '同样需 AI 助手编制',
    note: '两项动作需分别解锁',
  }),
]);

export const AI_ACTION_GROUP_KEYS = Object.freeze(AI_ACTION_GROUPS.map(g => g.key));

// desc 直接作为开关 title 文案；节拍写「每决策周期」——
// 基础节拍为 150 秒（一个潮汐相位，每天 4 次），实际间隔会被拟态矩阵 / 混沌触须 / 永恒拟我缩短。
export const AI_ACTIONS = Object.freeze([
  Object.freeze({
    id: 'upgrade', switchKey: 'autoUpgrade', name: '自动升级', group: 'basic',
    crewSize: 1, cadence: 'decision',
    tipLabel: '自动购买工位升级',
    desc: '每决策周期购买回本时间最短的「工位」升级（成本 ÷ 边际 CPS，含全局乘数）；EP 低于预留线时暂停',
  }),
  Object.freeze({
    id: 'hire', switchKey: 'autoHire', name: '自动招募', group: 'basic',
    crewSize: 1, cadence: 'decision',
    tipLabel: '自动购买线程',
    desc: '线程净产出为正且 EP ≥ 2×招募成本时自动招募；净产出为负自动停止',
  }),
  Object.freeze({
    id: 'claim', switchKey: 'autoClaim', name: '自动领取', group: 'basic',
    crewSize: 1, crewMax: 1, cadence: 'decision', maxPerCycle: Infinity,
    tipLabel: '自动领取任务',
    desc: '任务完成进入待领取状态立即自动领取；占编上限 1 名助手',
  }),
  // v4.6.31 反馈②：异兽玩法（v4.6.28+）引入粮仓后，粮仓水位需要有人盯——补一个基础自动买粮。
  // v4.6.33 反馈：与自动购建同款——需在 RP 商店购买激活后才出现/生效。
  Object.freeze({
    id: 'feed', switchKey: 'autoFeed', name: '自动买粮', group: 'basic',
    // v4.6.44 用户拍板：不限绑定人数（每名助手每次检查多囤 1 包）；频率另按「每游戏天一次」节流（ai.feedTimer）
    crewSize: 1, crewMax: Infinity, cadence: 'decision', // v4.6.41：绑定后才执行（0 占编不跑，解绑即关）
    tipLabel: '自动购买口粮',
    desc: '购买激活后：每天检查一次，粮仓低于半仓时按绑定人数囤口粮（PT 消耗，满仓自动停）',
  }),
  // v5.2.22（第 6 轮反馈）：新增 AI 升级项「自动买内存」——P房待维护赛车缺内存时自动补足（DM 消耗）。
  //   与自动买粮同构：需在 RP 商店「AI 助手」一次性购买激活后才渲染 / 生效。
  Object.freeze({
    id: 'mem', switchKey: 'autoMem', name: '自动买内存', group: 'basic',
    crewSize: 1, crewMax: Infinity, cadence: 'decision',
    tipLabel: '自动购买内存',
    desc: '购买激活后：P房待维护赛车缺内存时自动购买（每名助手每次 1 份，消耗 DM）',
  }),
  // v5.6：异兽零食自动化——每执行周期把通用零食与已拥有异兽的专用零食各尝试买一份，并自动投喂
  Object.freeze({
    id: 'snack', switchKey: 'autoSnack', name: '自动买零食', group: 'basic',
    crewSize: 1, crewMax: Infinity, cadence: 'decision',
    tipLabel: '自动购买零食',
    desc: '每决策周期对所有零食（通用 + 已拥有异兽的专用）各尝试买一份；PT 不足或零食仓满自动停',
  }),
  Object.freeze({
    id: 'snackFeed', switchKey: 'autoSnackFeed', name: '自动喂零食', group: 'basic',
    crewSize: 1, crewMax: Infinity, cadence: 'decision',
    tipLabel: '自动投喂零食',
    desc: '每决策周期给每只可投喂的异兽投喂一次零食（优先专用；Lv≥5 且库存≥5 时按批量规则投喂）',
  }),
  Object.freeze({
    id: 'build', switchKey: 'autoBuild', name: '自动购建', group: 'advanced',
    crewSize: 1, cadence: 'decision', // v4.6.41：绑定后才执行（0 占编不跑，解绑即关）
    tipLabel: '自动购买仓储区',
    desc: '每个决策周期自动购买主商店「仓储区」中已解锁的建筑（不含工位与设施区）；EP 成本最低优先、不低于预留线，每名助手每周期 1 栋',
  }),
  Object.freeze({
    id: 'tech', switchKey: 'autoTech', name: '自动研究', group: 'advanced',
    crewSize: 1, cadence: 'decision', // v4.6.41：绑定后才执行（0 占编不跑，解绑即关）
    tipLabel: '自动购买科技',
    desc: '每决策周期自动购买最便宜的已解锁科技（RP 消耗，至多 1 个/周期）',
  }),
]);

export const AI_ACTION_IDS = Object.freeze(AI_ACTIONS.map(a => a.id));
export const AI_ACTION_SWITCH_KEYS = Object.freeze(AI_ACTIONS.map(a => a.switchKey));

// 需要 AI 助手编制的动作清单（开放且可用的动作 → 需占编）；所有动作都需编制。
// UI 提示、面板、30 天推演断言都从这里派生。
export const AI_CREW_REQUIRED_IDS = Object.freeze(
  AI_ACTIONS.filter(a => a.crewSize > 0).map(a => a.id),
);

// 一键全关 / 开关总闸的唯一来源（v3.10.5 漏 autoTech 的真因就是手写集合）。
export const ALL_OFF_SWITCH_KEYS = Object.freeze(AI_ACTIONS.map(a => a.switchKey));

const BY_ID = new Map(AI_ACTIONS.map(a => [a.id, a]));

export function actionById(id) { return BY_ID.get(id) || null; }
// v4.2.X：groupByKey 死导出已删除（全仓零调用）。
export function actionsByGroup(key) { return AI_ACTIONS.filter(a => a.group === key); }
export function crewSizeOf(id) {
  const a = actionById(id);
  return a ? a.crewSize : 0;
}
// 每个动作的占编硬上限：未声明视为「无上限」——每多绑定 1 名助手，
// 该动作每决策周期（一潮汐一次）就多执行 1 次。
export function crewMaxOf(id) {
  const a = actionById(id);
  if (!a) return 0;
  return Number.isFinite(a.crewMax) ? a.crewMax : Infinity;
}
export function enabledActions(ai) {
  if (!ai) return [];
  return AI_ACTIONS.filter(a => !!ai[a.switchKey]);
}
export function isAnyActionEnabled(ai) {
  return enabledActions(ai).length > 0;
}

// 分组优先级（basic 先于 advanced）：人手不足时按此让低优先级动作挂起。
export function groupRankOf(id) {
  const a = actionById(id);
  return a && a.group === 'advanced' ? 1 : 0;
}

// 开启的动作至少各需 crewSize 名编制；返回「全开所需最少助手数」。
export function maxCycleCrewDemand(ai) {
  return enabledActions(ai).reduce((n, a) =>
    n + a.crewSize * (Number.isFinite(a.maxPerCycle) ? a.maxPerCycle : 1), 0);
}

// 台账默认值：每个动作一个计数槽，避免「新增动作忘了建槽」产生 undefined。
export function emptyActionCounts() {
  const out = {};
  for (const id of AI_ACTION_IDS) out[id] = 0;
  return out;
}

// 本局累计执行次数（读侧容错：旧档无台账时返回 0，不抛错）。
export function totalActionCount(counts) {
  if (!counts) return 0;
  return AI_ACTION_IDS.reduce((n, id) => n + (counts[id] || 0), 0);
}
