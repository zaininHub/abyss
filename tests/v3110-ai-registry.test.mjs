// v3.11.2 专项单测：自动化动作声明层 + 「AI 助手是常驻班组、不消耗」模型反转
//
// 覆盖：
//   [A] 注册表双向审计（声明 ↔ tickAI 执行器 / 一键全关 / 面板渲染）
//   [B] 编制分配矩阵、执行次数 = 分配工人数、台账、编制不足挂起告警
//   [C] 产品真实入口（购买助手 / 切开关 / 一键全关）与旧档兼容
//   [D] 状态清单与存档版本（不 bump SAVE_VERSION）
//   [E] 用户明确需求：AI 助手是常驻班组，自动分配到开启动作，每动作每周期执行次数 = 分配工人数，不消耗
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Node 环境无 localStorage，save() 需要 → 注入最小桩
globalThis.localStorage = {
  _d: {}, getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};

const srcRoot = join(process.cwd(), 'src');
const read = (p) => readFileSync(join(srcRoot, p), 'utf8');
const AI_SRC = read('modules/ai.js');
const REG_SRC = read('core/aiActionRegistry.js');
const MAIN_SRC = read('main.js');
const BAL_SRC = read('data/balance.js');

const { S } = await import('../src/state.js');
const { defaultState, SAVE_VERSION } = await import('../src/state.js');
const REG = await import('../src/core/aiActionRegistry.js');
const AI = await import('../src/modules/ai.js');
const { BALANCE } = await import('../src/data/balance.js');
const { V21_BUILDINGS } = await import('../src/data/buildings.js');
const { NESTED_DEFAULT_KEYS } = await import('../src/core/stateSchema.js');

const logs = [];
AI.setAiLogFn((m, cls) => logs.push({ m, cls }));

// 每例前把状态恢复到确定值（S 是单例，避免用例互相污染）
function reset(over = {}) {
  Object.assign(S, {
    tech: { ai_core: true, auto_tech: true },
    ep: 1e12, rp: 1e9, es: 0, dm: 0, pt: 0, faith: 0,
    allTimeEp: 1e12, upgrades: {}, buildings: {}, milesDone: {}, rpTheories: {},
    cultists: [{ id: 1, name: '夹具线程', output: 10, mood: '正常', moodTimer: 60,
      level: 1, xp: 0, leader: false, boundTo: null }],
    projects: [], unlockedBuildings: {}, corruption: 0,
    delve: { up: {} }, relics: {}, policies: {},
  });
  const firstBld = V21_BUILDINGS.find(b => b.via !== 'upgrade');
  if (firstBld) S.unlockedBuildings[firstBld.id] = true;
  Object.assign(S.ai, {
    feedTimer: null, // v4.6.44：清掉跨用例的天级节流残留（null = 首次检查立即执行）
    autoUpgrade: false, autoHire: false, autoClaim: false,
    autoBuild: false, autoTech: false,
    autoBuildUnlocked: true,
    reserve: 0.1, timer: 0, assistants: 0,
    crew: {}, actionCounts: {}, _stallWarnAt: 0,
  }, over);
  logs.length = 0;
}

// ============================================================
console.log('[A] 自动化动作注册表：声明 → 占编 双向审计');
// ============================================================

test('A1 注册表结构完整：id / 开关 / 分组唯一且互相对应', () => {
  const ids = REG.AI_ACTION_IDS;
  assert.equal(ids.length, 9, '九项自动化动作（升级/招募/领取/买粮/买内存/买零食/喂零食/购建/研究）');
  assert.equal(new Set(ids).size, ids.length, 'id 不重复');
  assert.equal(new Set(REG.AI_ACTION_SWITCH_KEYS).size, ids.length, 'switchKey 不重复');
  for (const a of REG.AI_ACTIONS) {
    assert.ok(a.id && a.switchKey && a.name && a.desc, `${a.id} 字段完整`);
    assert.ok(REG.AI_ACTION_GROUP_KEYS.includes(a.group), `${a.id} 分组已声明`);
    assert.equal(typeof a.crewSize, 'number', `${a.id} 占编基准必须显式声明（禁止靠「没写」隐式表达）`);
    assert.ok(Number.isFinite(a.crewSize) && a.crewSize >= 1, `${a.id} 占编基准须 ≥ 1`);
    assert.equal(REG.actionById(a.id), a);
    assert.equal(REG.crewSizeOf(a.id), a.crewSize);
  }
  assert.equal(REG.actionById('__ghost__'), null);
  assert.equal(REG.crewSizeOf('__ghost__'), 0);
});

test('A2 AI_CREW_REQUIRED_IDS ↔ crewSize>0 严格对齐', () => {
  const derived = REG.AI_ACTIONS.filter(a => a.crewSize > 0).map(a => a.id);
  assert.deepEqual([...REG.AI_CREW_REQUIRED_IDS], derived);
  assert.equal(REG.AI_CREW_REQUIRED_IDS.length, 9, '九项动作全部需占编');
});

test('A3 ALL_OFF_SWITCH_KEYS 覆盖全部开关（含 autoTech，修 v3.10.5 漏项）', () => {
  assert.deepEqual([...REG.ALL_OFF_SWITCH_KEYS], [...REG.AI_ACTION_SWITCH_KEYS]);
  assert.ok(REG.ALL_OFF_SWITCH_KEYS.includes('autoTech'), '一键全关必须包含自动研究');
  for (const k of ['autoUpgrade', 'autoHire', 'autoClaim', 'autoBuild', 'autoTech', 'autoFeed', 'autoMem', 'autoSnack', 'autoSnackFeed']) {
    assert.ok(REG.ALL_OFF_SWITCH_KEYS.includes(k), `缺 ${k}`);
  }
});

test('A4 双向审计：注册表 id ↔ ai.js EXECUTORS 执行器一一对应', () => {
  const execKeys = [...AI_SRC.matchAll(/^ {2}(\w+)\(ctx, workers\) \{/gm)].map(m => m[1]);
  assert.deepEqual(execKeys.sort(), [...REG.AI_ACTION_IDS].sort(),
    '每个声明动作都要有执行器，且不得有孤儿执行器');
  // tickAI 必须遍历注册表，而不是手写 5 个 if 分支
  assert.match(AI_SRC, /for \(const a of AI_ACTIONS\)/, 'tickAI 应由注册表驱动');
  assert.ok(!/if \(ai\.autoUpgrade\) \{/.test(AI_SRC), '不得再出现分支级硬编码开关');
});

test('A5 防回归：绑定（占编）模型是唯一实现，消耗 / 自动均分分配已彻底移除', () => {
  assert.equal([...AI_SRC.matchAll(/assignAssistants\(/g)].length, 0, '自动均分分配函数已彻底删除');
  assert.equal([...AI_SRC.matchAll(/consumeAssistants\(/g)].length, 0, '消耗函数已彻底删除');
  assert.ok(!/\bconsumeAssistant\(\)/.test(AI_SRC), '不得再有旧的单数扣费分支');
  assert.ok(!/S\.ai\.autoUpgrade = false; S\.ai\.autoHire = false/.test(AI_SRC),
    '一键全关不得再内联手写开关集合');
  // v3.12.7 ⑩：面板上的「一键全关」按钮已移除（占编 − 到 0 即关闭），
  //   allOffActions 保留为单一实现（自动化 / 测试 / 未来快捷入口），不再挂 UI 点击。
  assert.match(AI_SRC, /export function allOffActions\(\)/, '一键全关实现保留');
  assert.ok(!AI_SRC.includes('data-ai-alloff'), '一键全关按钮已从面板移除');
  assert.ok(!/if \(e\.target\.closest\('\[data-ai-alloff\]'\)\)/.test(AI_SRC), '点击分支同步移除');
  assert.match(MAIN_SRC, /AI_CREW_REQUIRED_IDS/, 'QA 钩子暴露占编者清单');
  assert.match(MAIN_SRC, /setCrew/, 'QA 钩子暴露绑定函数');
  assert.match(MAIN_SRC, /crewOf/, 'QA 钩子暴露占编读取');
});

test('A6 面板文案消费注册表，不再内联硬编码', () => {
  assert.match(AI_SRC, /actionsByGroup\('basic'\)/, '基础动作列表由注册表派生');
  assert.match(AI_SRC, /actionCard\(a\)/, '动作卡只由注册表条目生成（名称 + 占编步进器）');
  assert.match(AI_SRC, /a\.desc/, '卡面 title 文案取注册表 desc');
  // v3.12.3 反馈⑦⑨：分组横幅与 ON/OFF 开关整段删除（基础组不再有说明、进阶组不再有横幅）
  assert.ok(!AI_SRC.includes('data-ai-group='), '分组横幅已移除');
  assert.ok(!AI_SRC.includes('data-ai-switch='), '基础三项不再渲染开关');
  assert.ok(!AI_SRC.includes('每 5s 购买回本时间最短'),
    '旧「每 5s」文案已被会被 matrix/tentacle 缩短的「每决策周期」取代');
  assert.match(REG_SRC, /每决策周期/, '注册表文案口径准确');
});

// ============================================================
console.log('[B] 绑定（占编）矩阵 / 执行次数 = 绑定工人数 / 台账 / 未绑定挂起');
// ============================================================

test('B1 自动升级：5 名助手，仅开启自动升级 → 自动占编 1、执行 1 次、助手不消耗、台账 +1', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoUpgrade', true);
  assert.equal(AI.crewOf('upgrade'), 1, '开启自动占编 crewSize（1）');
  assert.equal(AI.crewIdle(), 4, '其余 4 名留在空闲池');
  assert.equal(AI.tickAI(150), true);
  assert.equal(AI.assistantCount(), 5, '常驻班组不消耗助手');
  assert.equal(AI.actionCounts().upgrade, 1, '执行次数 = 绑定工人数（1）');
  assert.equal(AI.totalActionCount(AI.actionCounts()), 1);
  assert.ok(logs.some(l => l.m.includes('自动升级')), '日志写出动作名');
  assert.ok(!logs.some(l => l.m.includes('消耗 1 名助手')), '不再有「消耗助手」文案');
});

// 自动领取上限 1 名助手：绑定后完成的任务仍立即全部领取
test('B2 自动领取：占编上限 1 名，任务完成立即领取全部 pending', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoClaim', true);
  AI.setCrew('claim', 2);
  assert.equal(AI.crewOf('claim'), 1, '占编上限钳制为 1');
  assert.equal(AI.crewIdle(), 4);
  S.projects = [
    { status: 'pending', name: '任务甲', reward: { kind: 'ep', amount: 1 } },
    { status: 'pending', name: '任务乙', reward: { kind: 'ep', amount: 1 } },
    { status: 'active', name: '未达标', reward: { kind: 'ep', amount: 1 } },
  ];
  assert.equal(AI.tickAI(150), true);
  assert.equal(AI.assistantCount(), 5, '常驻班组不消耗');
  assert.equal(AI.actionCounts().claim, 2, '占编 2 → 每周期领 2 个');
  assert.equal(S.projects.filter(p => p.status === 'claimed').length, 2, 'active 任务不领');
});

test('B3 执行次数受真实条件约束（pending 清空后不再累加台账）', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoClaim', true);
  AI.setCrew('claim', 5); // 实际只有 1 个 pending → 执行 1 次
  assert.equal(AI.crewOf('claim'), 1, '占编上限钳制为 1');
  S.projects = [
    { status: 'pending', name: '任务甲', reward: { kind: 'ep', amount: 1 } },
    { status: 'active', name: '未达标', reward: { kind: 'ep', amount: 1 } },
  ];
  AI.tickAI(150);
  assert.equal(AI.assistantCount(), 5, '助手不消耗');
  assert.equal(AI.actionCounts().claim, 1, '只有 1 个待领 → 只领 1 个');
  AI.tickAI(150);
  assert.equal(AI.actionCounts().claim, 1, '没有新的 pending 不再累加');
});

test('B4 自动招募：绑 2 名 → 每周期招 2 条、助手不消耗', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoHire', true);
  AI.setCrew('hire', 2);
  assert.equal(AI.crewOf('hire'), 2, '不再钳制，占编 2');
  const before = S.cultists.length;
  assert.equal(AI.tickAI(150), true);
  assert.equal(S.cultists.length, before + 2, '每周期招 2 条');
  assert.equal(AI.assistantCount(), 5, '常驻班组不消耗');
  assert.equal(AI.actionCounts().hire, 2);
});

test('B5 自动研究 / 自动购建（进阶动作）同样绑定、不消耗，每周期执行 = 绑定工人数', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoTech', true);
  AI.setCrew('tech', 1);
  assert.equal(AI.tickAI(150), true, '自动研究应买到科技');
  assert.equal(AI.assistantCount(), 5, '常驻班组不消耗');
  assert.ok(AI.actionCounts().tech >= 1, '至少买到 1 个科技');

  reset({ assistants: 5 });
  AI.setAiSwitch('autoBuild', true);
  AI.setCrew('build', 1);
  assert.equal(AI.tickAI(150), true, '自动购建应买到已解锁建筑');
  assert.equal(AI.assistantCount(), 5, '常驻班组不消耗');
  assert.ok(AI.actionCounts().build >= 1, '至少购建 1 栋');
});

// v4.0.3 反馈①：自动购建取消独立购买间隔（曾为 5/10/30/60s 档位 + 「下次购建 Xs」倒计时），
//   节拍与自动升级对齐——每个决策周期结算一次，因此首个 5s 周期就应发生购建。
test('B7 自动购建与自动升级同节拍：首个决策周期即购建，无独立秒数档位', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoBuild', true);
  AI.setCrew('build', 1);
  assert.equal(AI.tickAI(150), true, '首个决策周期（150s）即购建，不再等独立间隔');
  assert.equal(AI.actionCounts().build, 1, '每周期 1 栋');
  assert.equal(REG.actionById('build').cadence, 'decision', '注册表节拍声明与实现一致');
  assert.ok(!AI_SRC.includes('data-ai-build-rate'), '秒数档位按钮已移除');
  assert.ok(!AI_SRC.includes('下次购建'), '倒计时文案已移除');
  assert.ok(!('rateOptions' in BALANCE.ai.aiAutoBuild), '配置层不再保留独立间隔档位');
});

// v3.12.3 反馈⑦：面板取消 ON/OFF 开关后，「开启但没绑定」不再是正常中间态——
// v4.6.37 开启即执行：占编 0 的已开启动作按 1 名隐式助手跑（旧「0 助手 = 全关」语义废止）。
test('B6 绑定后才执行：自动买粮未绑定（占编 0）不买粮，无「已开启未绑定」提示（v4.6.41 用户拍板）', () => {
  reset({ assistants: 1 });
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  S.activePets = ['hamster'];
  S.ai.autoFeedUnlocked = true; // 购买激活（RP 商店）
  S.ai.autoFeed = true;         // 开关开但占编 0
  S.pt = 100000;
  S.petFood = 0;
  assert.equal(AI.crewOf('feed'), 0, '未绑定');
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 0, '占编 0 → 该周期不执行');
  assert.equal(S.petFood, 0, '粮仓不变');
  // 绑定 1 名 → 立即执行（首次检查不等待）
  AI.setCrew('feed', 1);
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 1, '绑定 1 名 → 买 1 包');
  assert.equal(S.petFood, 50, '粮仓 0→50');
  // v4.6.44：天级节流——紧接着的决策周期不再买（每游戏天才检查一次）
  S.petFood = 0;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 1, '节流期内不重复检查');
  assert.equal(S.petFood, 0, '粮仓未动');
  // 把计时器推到到期 → 再检查
  S.ai.feedTimer = 600;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 2, '到期后再次补粮');
  assert.equal(S.petFood, 50, '粮仓 0→50');
  // 单条聚合日志「自动买粮：干粮袋×50」
  assert.ok(logs.some(l => /自动买粮：干粮袋×50$/.test(l.m)), '日志格式 [AI] 自动买粮：干粮袋×50');
  assert.equal(logs.filter(l => l.m.includes('自动买粮')).length >= 1, true);
  assert.ok(!logs.some(l => l.m.includes('绑定')), '不刷任何绑定提示文案');
  // 面板不再渲染「已开启但未绑定助手…」提示盒（源码级守卫，v4.6.41 删除该盒）
  const src = readFileSync(join(srcRoot, 'modules', 'ai.js'), 'utf8');
  assert.ok(!/<div class="ai-stall"/.test(src), '面板「已开启但未绑定」提示盒已删除（不渲染任何此类文案）');
  assert.ok(/const workers = crewOf\(a\.id\);/.test(src), '执行次数 = 占编数（implicitRun「开启即执行」已废弃）');
});

test('B7 绑定加量：占编决定每周期执行次数（feed 确定性计数），解绑到 0 关开关', () => {
  reset({ assistants: 2 });
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  S.activePets = ['hamster'];
  S.ai.autoFeedUnlocked = true; // feed 前置：v4.6.33 购买解锁 + 有异兽
  S.pt = 100000;
  S.petFood = 0; // 粮仓 cap 200、半仓线 100：每包 50
  AI.setAiSwitch('autoFeed', true); // 开关开启会自动占编默认 1 名
  S.ai.crew.feed = 0; S.ai.autoFeed = true; // 强制「开关开、占编 0」的中间态（不经 setCrew，占编派生会关开关）
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 0, '占编 0 → 不执行');
  AI.setCrew('feed', 2);
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 2, 'v4.6.44 不限绑定人数：占编 2 → 本周期 2 包（0→100）');
  assert.equal(S.petFood, 100, '50→100（达半仓线停）');
  // 天级节流：紧邻的决策周期不检查；推到到期且低于半仓才再买
  S.petFood = 0;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 2, '节流期内不重复检查');
  S.ai.feedTimer = 600;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 4, '到期后 2 名助手再囤 2 包（0→100）');
  assert.equal(S.petFood, 100);
  AI.setCrew('feed', 0);
  assert.equal(S.ai.autoFeed, false, '解绑到 0 → 开关由占编派生关闭（占编 > 0 即开启语义）');
  S.petFood = 0; S.ai.feedTimer = 600;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().feed, 4, '解绑后不再执行（计数停在 4）');
});

test('B8 关闭开关释放占编：绑定后关闭 → 占编归零、空闲恢复', () => {
  reset({ assistants: 9 });
  AI.setAiSwitch('autoUpgrade', true);
  assert.equal(AI.crewOf('upgrade'), 1);
  assert.equal(AI.crewIdle(), 8);
  AI.setAiSwitch('autoUpgrade', false);
  assert.equal(AI.crewOf('upgrade'), 0, '关闭释放占编');
  assert.equal(AI.crewIdle(), 9, '空闲池恢复');
  AI.tickAI(150);
  assert.equal(AI.actionCounts().upgrade, 0, '关闭后不执行');
});

test('B9 混沌心智旁路不消耗助手（明确的边界口径）', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoUpgrade', true);
  S.tech.chaos_mind = true;
  AI.tickAI(150);
  assert.equal(AI.assistantCount(), 5, '接管期间助手冻结不消耗');
  assert.equal(AI.totalActionCount(AI.actionCounts()), 0, '混沌直觉走独立路径，不写动作台账');
  S.tech.chaos_mind = false;
});

test('B10 maxCycleCrewDemand 随开启动作数线性变化（= 全开默认占编总数）', () => {
  assert.equal(REG.maxCycleCrewDemand({ autoUpgrade: true }), 1);
  assert.equal(REG.maxCycleCrewDemand({ autoUpgrade: true, autoClaim: true }), 2);
  assert.equal(REG.maxCycleCrewDemand({}), 0);
  assert.equal(REG.maxCycleCrewDemand(null), 0);
});

// ============================================================
console.log('[C] 产品真实入口 / 定价 / 旧档兼容');
// ============================================================

test('C1 buyAssistant：扣 EP + 助手 +1；EP 不足返回 ok:false', () => {
  reset({ assistants: 3 });
  const ep0 = S.ep;
  const r = AI.buyAssistant();
  assert.equal(r.ok, true);
  assert.equal(AI.assistantCount(), 4, '购买即扩编 1 名');
  assert.ok(S.ep < ep0);
  S.ep = 0;
  const r2 = AI.buyAssistant();
  assert.equal(r2.ok, false);
  assert.equal(AI.assistantCount(), 4);
});

test('C2 setAiSwitch 只认注册表开关；非法 key 拒绝', () => {
  reset();
  assert.equal(AI.setAiSwitch('autoUpgrade', true), true);
  assert.equal(S.ai.autoUpgrade, true);
  assert.equal(AI.setAiSwitch('__hack__', true), false);
  assert.equal(S.ai.__hack__, undefined);
});

test('C3 allOffActions 关闭全部 5 个开关（一键全关不再漏 autoTech）', () => {
  reset({ autoUpgrade: true, autoHire: true, autoClaim: true, autoBuild: true, autoTech: true });
  AI.allOffActions();
  for (const k of REG.ALL_OFF_SWITCH_KEYS) assert.equal(S.ai[k], false, `${k} 应关闭`);
  assert.equal(REG.isAnyActionEnabled(S.ai), false);
});

test('C4 助手定价显著涨价但长期可负担、上限 30', () => {
  const cfg = BALANCE.ai.assistants;
  assert.equal(cfg.costGrowth, 1.28, 'v3.12.0 反馈⑥：助手大幅涨价（1.12 → 1.28）');
  assert.equal(cfg.baseCost, 8e6, 'v3.12.0 反馈⑥：首价 2e6 → 8e6（×4）；5e7 经 30 天实测会把首购推到 D20');
  reset({ assistants: 0 });
  const c0 = AI.assistantCost();
  S.ai.assistants = 40;
  const c40 = AI.assistantCost();
  assert.ok(c40 > c0 && c40 < c0 * 1e5, '递增但不会指数爆炸到不可购买');
  assert.equal(AI.assistantCap(), 30, 'v5.6：助手上限统一为 30');
  S.ai.assistants = 30;
  S.ep = 1e15;
  assert.equal(AI.assistantBuyState().disabled, true, '达到上限后禁止继续购买');
  assert.match(AI.assistantBuyState().label, /30\/30/);
});

test('C5 旧档无 actionCounts 时惰性建槽，不产生 undefined/NaN', () => {
  reset();
  delete S.ai.actionCounts;
  AI.recordAction('upgrade', 2);
  const c = AI.actionCounts();
  assert.equal(c.upgrade, 2);
  for (const id of REG.AI_ACTION_IDS) assert.ok(Number.isFinite(c[id]), `${id} 计数有限`);
  assert.equal(AI.totalActionCount(c), 2);
  assert.equal(AI.recordAction('__ghost__', 1), undefined);
});

test('C6 actionCounts / totalActionCount / emptyActionCounts 五槽齐全', () => {
  const empty = REG.emptyActionCounts();
  assert.deepEqual(Object.keys(empty).sort(), [...REG.AI_ACTION_IDS].sort());
  assert.equal(REG.totalActionCount(null), 0);
  assert.equal(REG.totalActionCount(empty), 0);
});

// ============================================================
console.log('[D] 状态清单 / 存档版本');
// ============================================================

test('D1 defaultState().ai 补齐字段，嵌套清单含 ai（不再有 supplyTimer）', () => {
  const def = defaultState();
  for (const k of ['actionCounts', '_stallWarnAt', 'assistants']) {
    assert.ok(Object.prototype.hasOwnProperty.call(def.ai, k), `缺默认字段 ${k}`);
  }
  assert.ok(!('supplyTimer' in def.ai), 'v3.11.2 已删除 supplyTimer');
  assert.ok(NESTED_DEFAULT_KEYS.includes('ai'), '旧档由嵌套补齐清单兜底');
});

test('D2 SAVE_VERSION 保持 6（仅删字段，无存档结构变更）', () => {
  assert.equal(SAVE_VERSION, 6);
});

test('D3 面板源码：编制不足提示已废除（v4.6.41），台账 DOM 由读侧派生，无 undefined 风险', () => {
  assert.doesNotMatch(AI_SRC, /<div class="ai-stall"/, '「已开启但未绑定助手」提示盒已删除');
  // v4.3.2 反馈①：台账从 data-tip::after（窄锚点竖排）改 fixed DOM 气泡——
  //   head 保留 data-ai-head/aria-label，文案写进宿主 dataset.aiLedgerTip 供气泡读取；常驻班组说明仍只留 Wiki。
  assert.match(AI_SRC, /data-ai-head[^>]*aria-label=/, '台账数值挂在助手行 aria-label 上');
  assert.match(AI_SRC, /dataset\.aiLedgerTip/, '台账文案写入稳定宿主供气泡读取');
  assert.ok(!/data-ai-head[^>]*data-tip=/.test(AI_SRC), '旧 data-tip 竖排气泡已移除');
  assert.match(AI_SRC, /自动购买/, '助手悬浮窗只显示自动购买项');
  assert.match(AI_SRC, /stalledActions\(\)/, '编制不足提示由派生谓词驱动');
  assert.match(AI_SRC, /actionCounts\(\)/, '台账读侧容错');
  assert.ok(!AI_SRC.includes('ai-assistant-note'), '面板不再有「常驻班组/涨价」整段说明');
  assert.ok(!AI_SRC.includes('supply.intervalSec'), '已无自动补给文案残留');
});

// ============================================================
console.log('[E] 用户明确需求');
// ============================================================

test('E1 自动升级 / 自动招募 / 自动领取：占编、常驻、每周期执行次数 = 分配工人数', () => {
  for (const id of ['upgrade', 'hire', 'claim']) {
    assert.equal(REG.crewSizeOf(id), 1, `${id} 占编基准必须为 1`);
  }
  for (const id of ['upgrade', 'hire', 'claim']) {
    assert.equal(REG.actionById(id).group, 'basic');
  }
});

test('E2 进阶动作（自动购建 / 自动研究）同样占编，口径统一', () => {
  for (const id of ['build', 'tech']) {
    assert.equal(REG.crewSizeOf(id), 1, `${id} 也应占编 1`);
    assert.equal(REG.actionById(id).group, 'advanced');
  }
});

test('E3 一次决策周期内：三个开启动作各自动占编 1，执行 1 次，余额不变', () => {
  reset({ assistants: 5 });
  AI.setAiSwitch('autoUpgrade', true);
  AI.setAiSwitch('autoHire', true);
  AI.setAiSwitch('autoTech', true);
  assert.equal(AI.crewOf('upgrade'), 1);
  assert.equal(AI.crewOf('hire'), 1);
  assert.equal(AI.crewOf('tech'), 1);
  assert.equal(AI.crewIdle(), 2, '开启 3 动作各占编 1，剩 2 空闲');
  AI.tickAI(150);
  const c = AI.actionCounts();
  const executed = AI.totalActionCount(c);
  assert.equal(AI.assistantCount(), 5, '常驻班组余额不变');
  assert.equal(executed, 3, '三个开启动作各自动占编 1 并执行 1 次');
});
