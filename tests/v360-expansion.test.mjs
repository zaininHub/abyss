// v3.6.0 扩充内容单元测试：研究点接线 / 剧情 3-7 天/章 / 星际缩放 / AI 按类型分配
import test from 'node:test';
import assert from 'node:assert';

// Node 环境无 localStorage，save() 需要 → 注入最小桩
globalThis.localStorage = {
  _d: {}, getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};

const { S } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');
const { currentChapter, CHAPTERS } = await import('../src/data/chapters.js');
const { researchMult } = await import('../src/modules/economy.js');
const E = await import('../src/modules/expedition.js');
const { tickAI } = await import('../src/modules/ai.js');
const { RP_GROUPS } = await import('../src/modules/shop.js');

// ===== T1 新研究项存在且键正确 =====
test('v3.6.0 ① 现存研究项齐全且 fx.key 正确', () => {
  const want = [
    ['rp_entropy', 'ep'], ['rp_matrix', 'thread'], ['rp_singularity', 'global'],
    ['rp_delve', 'delve'], ['rp_storage', 'storage'],
    ['rp_dm', 'dm'], ['rp_crew', 'crew'], ['rp_faith', 'faith'], ['rp_ai', 'ai'],
  ];
  for (const [id, key] of want) {
    const u = BALANCE.researchUpgs.find(x => x.id === id);
    assert.ok(u, `缺少研究项 ${id}`);
    assert.equal(u.fx.key, key, `${id} 的 fx.key 应为 ${key}`);
    assert.ok(u.cap >= 5 && u.cap <= 10, `${id} cap 在 5~10 区间`);
  }
  // 5.3：只保留作用于 EP/RP 的研究，删除直接放大玩法资源的研究项
  assert.ok(BALANCE.researchUpgs.length >= 12, `研究点至少 12 项，实际 ${BALANCE.researchUpgs.length}`); // v5.3.3：删除离线协议 rp_offline
  assert.ok(!BALANCE.researchUpgs.some(u => u.id === 'rp_offline'), 'v5.3.3：离线效率研究项应删除');
  for (const gone of ['rp_jump', 'rp_starres', 'rp_colony2', 'rp_fleet', 'rp_expedition', 'rp_bazaar']) {
    assert.ok(!BALANCE.researchUpgs.some(u => u.id === gone), `5.3 应删除 ${gone}`);
  }
});

// ===== T1b 防回归：每个研究项都必须在面板分组中可见、可购买 =====
test('v3.6.0 ① 研究菜单分组与全部研究项一一对应，无遗漏/重复/幽灵 id', () => {
  const all = RP_GROUPS.flatMap(g => g.ids);
  const defined = BALANCE.researchUpgs.map(u => u.id);
  // v3.12.12 ⑧：新增「AI 助手」独立分组 → 5 组；v4.0.9 反馈⑨：rp_storage 移出深渊协议，新增「存储扩容」独立组 → 6 组
  assert.equal(RP_GROUPS.length, 6, '研究菜单 6 组（prod/store/res/abyss/ai/star）');
  assert.equal(new Set(all).size, all.length, '分组内 id 不重复');
  assert.equal(all.length, defined.length, '分组覆盖全部研究项（数量与实际表动态对齐）');
  for (const id of defined) assert.ok(all.includes(id), `研究项 ${id} 未进分组 → 面板不可见/不可购买`);
  for (const id of all) assert.ok(defined.includes(id), `分组引用了不存在的研究项 ${id}`);
  assert.ok(RP_GROUPS.some(g => g.key === 'star' && g.ids.includes('rp_sync')), '「星际」整组菜单保留同调项');
  assert.ok(RP_GROUPS.some(g => g.key === 'ai' && g.ids.includes('rp_ai_unit')), 'AI 助手独立分组含扩编协议（反馈⑧）');
});

// ===== T2 researchMult 对各新键生效 =====
test('v3.6.0 ② 新研究键经 researchMult 生效（lv8）', () => {
  const cases = [
    ['rp_policy', 'policy'], ['rp_faith', 'faith'], ['rp_ai', 'ai'],
    ['rp_delve', 'delve'], ['rp_entropy', 'ep'],
  ];
  for (const [id, key] of cases) {
    S.rpTheories = { [id]: 8 };
    const m = researchMult(key);
    assert.ok(m > 1, `${key} 在 lv8 应 >1（实际 ${m}）`);
  }
  S.rpTheories = {};
  // 5.3：全局研究不再放大星际玩法（rp_jump/rp_starres 已删除，星际内部科技线接管）
  S.rpTheories = { rp_jump: 8, rp_starres: 8 };
  assert.equal(E.jumpMult(), 1, 'jumpMult 不再吃大世界研究');
  assert.equal(E.starResMult(), 1, 'starResMult 不再吃大世界研究');
  S.rpTheories = {};
});

// ===== T3 剧情推进：v4.5.0 取消天数门，只按条件逐章推进（一次一章）=====
function chS(chapter) {
  return {
    chapter: String(chapter),
    tech: Object.fromEntries(Array.from({ length: 30 }, (_, i) => ['t' + i, true])),
    unlockedBuildings: {}, es: 100, expeditionsDone: 100, faith: 100, prestige: 100,
    religion: { unlocked: true }, riftsSealed: 10, dm: 1000, buildings: {},
    // 5.3：世界指标门
    _epRate5d: 1e9, _rpRate5d: 1e8, upgrades: { warmup_node: 200 }, cultists: [{ id: 't' }],
    projectsDone: 1, _riftSeen: true, resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    delve: { unlocked: true, xp: 1 }, mirror: { techs: { recycle: 1 } }, resonance: { enabled: true },
  };
}
test('v4.5.0 ③ 章节数据不再有 minDays（禁止天数门），条件满足即逐章推进', () => {
  assert.ok(CHAPTERS.every(c => !Object.hasOwn(c, 'minDays')), '章节表不得再声明 minDays');
  // 条件满足：一次只推进一章
  assert.equal(currentChapter(chS(1)).id, 2, '第 1 章条件满足 → 第 2 章（一次一章）');
  // 条件不满足就停：第 3 章世界指标未达
  const poor = chS(2); poor._epRate5d = 0; poor._rpRate5d = 0;
  assert.equal(currentChapter(poor).id, 2, '第 3 章条件不满足 → 停在本章');
  // 不回退：已抵达章节保持权威下限
  assert.equal(currentChapter(chS(5)).id, 6, '已抵达章节不回退（条件满足则前进一章）');
  const stuck = chS(5); stuck._epRate5d = 0; stuck._rpRate5d = 0;
  assert.equal(currentChapter(stuck).id, 5, '第 6 章世界指标不满足时保持 5，不回退');
});
test('v4.5.0 ③ 每章推进都绑定本章职守（节奏由内容量决定）', async () => {
  const { gateTasks } = await import('../src/modules/tasks.js');
  for (let id = 1; id <= 18; id++) {
    assert.ok(gateTasks(id).length >= 1, `第 ${id} 章必须有晋升前置职守`);
  }
});

// ===== T4 星际探索：M 量级消耗 + 殖民降一数量级/时间转小时 =====
test('v3.6.0 ④ 星系出发消耗起步 M 量级、按数量级递增', () => {
  const eps = E.GALAXIES.map(g => g.cost.ep);
  // v4.6.28 压章门：moon 首站 1e6→3e5（ch4 早期产能对齐，实测原值卡首支远征 ~250 天），
  //   数量级链 3e5 起步、后续 1e7→1e11 递增不变。
  assert.deepEqual(eps, [3e5, 1e7, 1e8, 1e9, 1e10, 1e11], 'EP 消耗 3e5 起步→1e11 按数量级');
  for (let i = 2; i < eps.length; i++) assert.equal(eps[i] / eps[i - 1], 10, `第 ${i + 1} 个星系为前一个 10 倍`);
});
test('v3.6.0 ④ 星系时间按天计；殖民后消耗 ×0.1、时间 ÷24（天→小时）', () => {
  const moon = E.GALAXIES[0];
  // v4.4.0：1 游戏天 = 600s（src/core/time.js SEC_PER_DAY），不再是 24h
  assert.ok(Math.abs(E.galaxyDur(moon) - 600) < 1, '月球未殖民航行 = 1 游戏天 = 600s');
  // 模拟殖民
  S.colonies = { moon: true };
  assert.ok(Math.abs(E.galaxyCost(moon).ep - 7.5e5) < 1, '殖民后月球出发 EP 3e5×0.1×25=7.5e5（殖民降一数量级，v5.2.24 星际探索 EP ×25）');
  assert.ok(Math.abs(E.galaxyDur(moon) - 25) < 1, '殖民后月球航行 1 天÷24 = 25s（1 游戏小时）');
  S.colonies = {};
});
test('v3.6.0 ④ 专属星际资源按星系群产出，全局研究不再加成', () => {
  const moon = E.GALAXIES[0];
  S.rpTheories = {};
  const base = E.expeditionResReward(moon);
  assert.deepEqual(base.map(r => r.key), ['stardust', 'exo'], '月球归属 g6 群：星尘+异星遗物');
  const baseN = base[0].n;
  S.rpTheories = { rp_starres: 8 };
  const boosted = E.expeditionResReward(moon)[0].n;
  assert.equal(boosted, baseN, '5.3：子货币不吃全局研究乘区');
  S.rpTheories = {};
});

// ===== T4b 跃迁引擎：相对论 β/γ 硬顶 + 专属资源燃料闭环 =====
test('v3.6.0 ⑧ 跃迁 β 恒为相对论基线且 <c（5.3：不再吃 rp_jump；v5.4.6 γ=2）', () => {
  S.rpTheories = {};
  assert.ok(Math.abs(E.jumpBeta() - Math.sqrt(3) / 2) < 1e-9, '基础巡航 √3/2 c');
  assert.ok(Math.abs(E.jumpGamma() - 2) < 1e-9, 'γ = 2');
  S.rpTheories = { rp_jump: 8 };
  assert.ok(Math.abs(E.jumpBeta() - Math.sqrt(3) / 2) < 1e-9, '大世界研究不再改变 β（星际科技线接管）');
  assert.ok(E.jumpSpeedKmS() < 299792.458, '跃迁速度恒低于真空光速');
  S.rpTheories = {};
});
test('v3.6.0 ⑧ 跃迁消耗专属资源并压缩在途等待（γ 倍，游戏天口径）', () => {
  const moon = E.GALAXIES[0];
  S.rpTheories = { rp_jump: 4 }; // v4.8.14：旧档已掌握跃迁（有跃迁理论等级）→ 跃迁放行
  S.jumpUses = 0;
  S.starRes = { stardust: 1000 };
  S.starchart = { day: 0, fuelUnlocked: false };
  const durDays = E.galaxyDurDays(moon); // v4.8.13：内部按在线游戏天存
  S.expeditions = [{ galaxyId: 'moon', startDay: E.starDay(), durDays, pets: 0 }];
  const beforeRes = E.starResAmount('stardust');
  const cost = E.warpCost(moon);
  const r = E.warpExpedition(0);
  assert.equal(r.ok, true, '跃迁成功');
  assert.equal(E.starResAmount('stardust'), beforeRes - cost, '扣除该星系群专属资源');
  const left = durDays - (E.starDay() - S.expeditions[0].startDay);
  assert.ok(left < durDays / 1.8 && left > 0, `剩余等待由 γ=2 减半（${left.toFixed(3)}天 < ${durDays}天）`);
  assert.ok(E.warpCost(moon) > cost, '跃迁次数递增使燃料成本上涨');
  S.starRes = { stardust: 0 };
  assert.equal(E.warpExpedition(0).ok, false, '专属资源不足时拒绝跃迁');
  S.expeditions = []; S.starRes = {}; S.jumpUses = 0; S.starchart = undefined;
});

// ===== T5 AI 助手（v3.10.5 改为一次性消耗品）=====
function seedAiBase() {
  Object.assign(S, {
    tech: { ai_core: true, deep_space: true }, ai: { autoUpgrade: false, autoHire: false, autoClaim: false, autoBuild: false, autoTech: false, assistants: 0 },
    starCps: 0, ep: 1e9, allTimeEp: 1e9, upgrades: {}, totalBuys: 0, colonies: {},
  });
}
test('v3.11.2 ④ AI：无助手时自动升级/招募/领取不执行（基础三项占编 0 = 关闭；implicitRun 仅限购买解锁型）', () => {
  seedAiBase();
  S.ai.autoUpgrade = true;
  const before = S.totalBuys || 0;
  const acted = tickAI(150);
  assert.equal(acted, false, '基础动作（upgrade）占编 0 不执行');
  assert.equal(S.totalBuys || 0, before, '无占编时不应购入任何升级');
});
test('v3.11.2 ④ AI：有助手时自动升级买入且不消耗助手', () => {
  seedAiBase();
  S.ai.autoUpgrade = true;
  S.ai.assistants = 3;
  S.ai.crew = { upgrade: 3 };
  const before = S.totalBuys || 0;
  const acted = tickAI(150);
  assert.equal(acted, true, '有助手（有编制）时 tickAI 返回 true');
  assert.ok((S.totalBuys || 0) > before, '至少自动购入 1 个升级项');
  assert.equal(S.ai.assistants || 0, 3, '自动升级不消耗助手（常驻班组）');
});
test('v3.10.5 ④ AI：无开关 → tickAI 返回 false（不动作）', () => {
  seedAiBase();
  S.ai.assistants = 5;
  assert.equal(tickAI(150), false, '无开关 → 不动作，助手不消耗');
});
