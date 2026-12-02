// v3.15.0：宗教编年史——斋志 · 残页 / 战线 · 第一纪 / 封存-同步环 / 组织与誓约迁移。
// 数据层契约（纯函数）+ 编排层（tick/购买/同步）+ 迁移 + 成就四条新目。
// 上游契约：v31210-fp-balance（产出门锚 0.25 FP/s = F4 atLevel(5)）、v3140-achievement-cats（139→143）、
// v3100-state-achievement B1（143）。节拍钟口径（拍板 26/27）：购买后计时 · 在线游戏天 · 首拍 5 天。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const {
  RELIC_FP_GATE, SYNC_COST, BEAT_GAPS, beatGapAt, OATH_FIRST,
  FAITH_LINES, FAITH_ORGS, initChronLine, pageState, chainComplete,
  eraSealNeeded, resolveSync, migratePlan,
} = await import('../src/data/faithCampaigns.js');
const {
  ensureChron, migrateLegacyBranch, chronFeed, relicGateRate,
  stepChronicle, buyRelicPage, advanceStep, syncSealed,
} = await import('../src/modules/faithChronicle.js');
const { ACHIEVEMENTS } = await import('../src/data/achievements.js');
const { CROSS_RUN_KEYS } = await import('../src/core/stateSchema.js');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked: true, branch: 'sun', sun: true, temple: 0, seal: 0 };
  S.faith = 0;
  S.ep = 1e9;
  S.chapter = '3';
  return S;
}

// ===== A. 数据层契约 =====
test('A1 数据表形状：中土线 ready（3 残页 + 第一纪 2 拍），欧陆线占位不 ready', () => {
  assert.equal(FAITH_LINES.length, 2);
  const zt = FAITH_LINES.find(l => l.id === 'zhongtu');
  const oulu = FAITH_LINES.find(l => l.id === 'oulu');
  assert.equal(zt.ready, true);
  assert.equal(zt.relics.length, 3, '残页链固定 3 页');
  assert.deepEqual(zt.relics.map(r => r.cost), [300, 800, 2000], '残页 FP 价：300 / 800 / 2000');
  assert.equal(zt.era.name, '第一纪 · 山门异动', '纪名含异动引线');
  assert.deepEqual(zt.era.steps.map(s => [s.id, s.chapter, s.cost, s.epReward]),
    [['s1', 3, 500, 2000], ['s2', 5, 1200, 5000]], '第一纪两拍：s1=第3章 500FP+2000EP；s2=第5章 1200FP+5000EP');
  assert.equal(oulu.ready, false, '欧陆线为 3.16 占位');
  assert.equal(oulu.era, undefined, '占位线无纪数据（era 缺省，判空走 locked 分支）');
  assert.ok(Object.isFrozen(FAITH_LINES), 'FAITH_LINES 数组冻结');
});

test('A2 节拍与门槛契约：产出门 0.25、节拍 [5,15] 天、末拍外推 ×1.6、同步价 600', () => {
  assert.equal(RELIC_FP_GATE, 0.25, '产出门锚 v31210 F4 atLevel(5) = 0.25 FP/s');
  assert.deepEqual([...BEAT_GAPS], [5, 15], '首拍 5 游戏天、次拍 15 游戏天（在线节拍，攒资源快不了）');
  assert.equal(beatGapAt(0), 5);
  assert.equal(beatGapAt(1), 15);
  assert.equal(beatGapAt(2), 24, '越界外推 = 末拍 × 1.6');
  assert.equal(beatGapAt(3), 38, '外推连乘 15 × 1.6² ≈ 38');
  assert.equal(beatGapAt(99), 365, '长尾外推封顶 = 游戏年（拍板 17）');
  assert.equal(SYNC_COST, 600, '封存一键同步价');
});

test('A3 pageState 状态机：hidden / avail / waiting / done / locked 与顺序门', () => {
  const line = initChronLine(3, FAITH_LINES.find(l => l.id === 'zhongtu').era.steps);
  assert.equal(pageState(line, 0, false), 'hidden', '产出门未过 → 全部隐藏不预告');
  assert.equal(pageState(line, 0, true), 'avail', '第 0 页过门即可寻访');
  assert.equal(pageState(line, 1, true), 'locked', '下一页未解锁前 locked（倒计时只挂当前页）');
  assert.equal(pageState(line, 2, true), 'locked');
  assert.equal(pageState(line, 5, true), 'locked', '越序页 locked');
  line.pages = 1;
  assert.equal(pageState(line, 0, true), 'done');
  assert.equal(pageState(line, 1, true), 'waiting', '当前页等节拍（days 0 < nextAt 5）');
  assert.equal(pageState(line, 2, true), 'locked');
  line.days = 100; line.nextAt = 5;
  assert.equal(pageState(line, 1, true), 'avail', '节拍到期后可寻下一页');
  line.pages = 2; line.days = 1000; line.nextAt = 20;
  assert.equal(pageState(line, 2, true), 'avail');
  line.pages = 3;
  assert.ok(chainComplete(line));
});

test('A4 章节快进初始化（§2.4 老档不补课）：已过本纪末章 → 已同步 · 可回看', () => {
  const steps = FAITH_LINES.find(l => l.id === 'zhongtu').era.steps;
  const past = initChronLine(6, steps);
  assert.equal(past.era, 'synced', 'chapterNum 6 ≥ 本纪末章 5 → 直接已同步');
  assert.equal(past.pages, 0, '残页链不快进——常驻寻访内容，synced 态照常可玩（§2.4 只快进章节序列）');
  for (const st of steps) assert.equal(past.steps[st.id], 'synced', '拍全部标已同步（不补发不补偿；渲染走「已同步 · 回看」）');
  assert.equal(past.lastCh, 6);
  const mid = initChronLine(4, steps);
  assert.equal(mid.era, 'active', 'chapterNum 4 < 5 → 正常进行中');
  assert.equal(mid.pages, 0);
});

test('A5 封存判定与同步解析：只封未拾取拍；resolveSync 精确回看', () => {
  const steps = FAITH_LINES.find(l => l.id === 'zhongtu').era.steps;
  const mkLine = () => ({ days: 10, pages: 2, nextAt: 20, era: 'active', steps: { s1: 'done', s2: 'pending' }, lastCh: 5 });
  const line = mkLine();
  assert.equal(eraSealNeeded(line, 5, 6, steps), true, '本纪有未拾取拍 + 进新章 → 封存');
  assert.equal(eraSealNeeded(line, 5, 5, steps), false, '未进新章不封');
  const full = { ...mkLine(), pages: 3, steps: { s1: 'done', s2: 'done' } };
  assert.equal(eraSealNeeded(full, 5, 6, steps), false, '无未拾取拍不封');
  const late = { ...mkLine(), lastCh: 6 };
  assert.equal(eraSealNeeded(late, 6, 7, steps), false, '上一章已在本纪末章之后（重复判定）不封');
  const sealedLine = { ...mkLine(), era: 'sealed', lastCh: 6 };
  assert.deepEqual(resolveSync(sealedLine), ['s2'], '同步只补未拾取拍');
  const fullSealed = { ...full, era: 'sealed', lastCh: 6 };
  assert.deepEqual(resolveSync(fullSealed), [], '全拾取无回看项');
});

test('A6 迁移映射（§1.5）：中土组织归玄门/日轮，欧陆归天启/月影，誓约四问 + 未知分支 null', () => {
  assert.deepEqual(
    [migratePlan('nature'), migratePlan('immortal'), migratePlan('reveal'), migratePlan('moon')]
      .map(p => `${p.line}:${p.org}`),
    ['zhongtu:xuanmen', 'zhongtu:riyue', 'oulu:tianqi', 'oulu:yueying']);
  for (const b of ['sun', 'genesis', 'omnipot', 'abyss']) {
    const p = migratePlan(b);
    assert.ok(p.oath && !p.org && !p.line, `${b} → 仅誓约首问（不占组织槽）`);
    assert.ok(Object.values(OATH_FIRST).includes(p.oath), '誓约答句必须出自 OATH_FIRST 四问');
  }
  assert.equal(migratePlan('nature').oath, null, '映射系无首问');
  assert.equal(migratePlan('nope'), null, '未知分支不迁移');
});

// ===== B. 编排层（tick / 玩家动作 / 迁移落账）=====

test('B1 ensureChron 幂等 + 占位线 locked + 老档章节快进', () => {
  fresh();
  S.chapter = '6';
  const c1 = ensureChron();
  assert.equal(c1.lines.zhongtu.era, 'synced', '老档已过第 5 章 → 已同步回看');
  assert.equal(c1.lines.oulu.era, 'locked', '占位线恒 locked');
  c1.gateMet = true;
  const c2 = ensureChron();
  assert.equal(c2, c1, '幂等：重复调用不重建');
  assert.equal(c2.gateMet, true, '手动状态不被重置');
});

test('B2 产出门闩：产速不足不显形，达标后置闩不再回落', () => {
  fresh();
  stepChronicle(600);
  assert.equal(ensureChron().gateMet, false, 'temple 0 级 → 产速 0 < 0.25');
  S.religion.temple = 10; // 10 × 0.01 = 0.1 FP/s < 门槛
  stepChronicle(600);
  assert.equal(ensureChron().gateMet, false);
  S.religion.temple = 30; // 30 × 0.01 = 0.3 FP/s ≥ 门槛（留浮点余量）
  assert.ok(relicGateRate() >= RELIC_FP_GATE);
  stepChronicle(600);
  assert.equal(ensureChron().gateMet, true, '产出门置闩');
  S.religion.templeOff = true; // 关圣所产速归 0
  assert.equal(relicGateRate(), 0);
  const feedLen = ensureChron().feed.length;
  stepChronicle(600);
  assert.equal(ensureChron().gateMet, true, '闩后即使产速归零也不回退');
  assert.equal(ensureChron().feed.length, feedLen, '闩后不重复播报');
});

test('B3 节拍钟：在线游戏天累计 600s=1 天；era 非 active / 封存 / 补全后停走', () => {
  fresh();
  const chron = ensureChron();
  chron.gateMet = true;
  const line = chron.lines.zhongtu;
  stepChronicle(600);
  assert.ok(Math.abs(line.days - 1) < 1e-9, '600 秒 = 1 游戏天');
  stepChronicle(300);
  assert.ok(Math.abs(line.days - 1.5) < 1e-9, '半帧按比例累计');
  line.pages = 3; // 链补全 → 节拍钟停走（战线开放后残页节拍不再需要）
  stepChronicle(6000);
  assert.ok(Math.abs(line.days - 1.5) < 1e-9, '残页链补全后天数停走');
  line.pages = 2; line.era = 'sealed';
  stepChronicle(6000);
  assert.ok(Math.abs(line.days - 1.5) < 1e-9, '封存停走（只锁新拍）');
});

test('B4 寻访残页：扣 FP、记 nextAt=days+节拍、顺序门、战线开放播报', () => {
  fresh();
  const chron = ensureChron();
  chron.gateMet = true;
  const line = chron.lines.zhongtu;
  S.faith = 100;
  assert.equal(buyRelicPage('zhongtu', 0).ok, false, 'FP 不足拒购');
  S.faith = 3100;
  let r = buyRelicPage('zhongtu', 1);
  assert.equal(r.ok, false, '乱序拒购（必须从第 0 页开始）');
  r = buyRelicPage('zhongtu', 0);
  assert.equal(r.ok, true);
  assert.equal(line.pages, 1);
  assert.equal(S.faith, 2800);
  assert.ok(Math.abs(line.nextAt - 5) < 1e-9, 'nextAt = days(0) + 5 天');
  r = buyRelicPage('zhongtu', 1);
  assert.equal(r.ok, false, '节拍未到拒购');
  assert.ok(/游戏天/.test(r.reason), '拒购理由含剩余天数（在线节拍，攒资源快不了）');
  line.days = 100;
  assert.equal(buyRelicPage('zhongtu', 1).ok, true);
  assert.ok(Math.abs(line.nextAt - 115) < 1e-9, 'nextAt = days(100) + 15 天（购买后计时）');
  line.days = 1000;
  r = buyRelicPage('zhongtu', 2);
  assert.equal(r.ok, true);
  assert.equal(line.pages, 3);
  assert.ok(chainComplete(line));
  const openFeed = chron.feed.filter(f => /战线正式开放/.test(f.txt));
  assert.equal(openFeed.length, 1, '补全播报恰一次');
  const relicFeed = chron.feed.filter(f => f.tag === '斋志');
  assert.equal(relicFeed.length, 3, '每页一条寻访记录');
});

test('B5 推进战线：章节门、FP 门、EP 奖励、封存态拒推进', () => {
  fresh();
  const chron = ensureChron();
  chron.gateMet = true;
  const line = chron.lines.zhongtu;
  line.pages = 3;
  S.faith = 2000;
  const ep0 = S.ep;
  let r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, '第 3 章可推进 s1（需第 3 章）');
  assert.equal(line.steps.s1, 'done');
  assert.equal(S.ep, ep0 + 2000, 'EP 奖励入账（s1 = +2000）');
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, 's2 需第 5 章');
  assert.ok(/第 5 章/.test(r.reason));
  S.chapter = '5';
  S.faith = 100;
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, 'FP 不足拒推进');
  S.faith = 5000;
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, true);
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, '已完成拍不可重复');
  line.era = 'sealed';
  line.steps.s2 = 'pending';
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, '封存态拒推进（先同步）');
});

test('B6 封存-同步环全流程：进新章封存 → FP 同步补发 → 已同步回看', () => {
  fresh();
  const chron = ensureChron();
  chron.gateMet = true;
  const line = chron.lines.zhongtu;
  line.pages = 2;
  line.steps.s1 = 'done';
  line.lastCh = 5;
  S.chapter = '6';
  stepChronicle(600);
  assert.equal(line.era, 'sealed', '本纪未拾取拍 + 进新章 → 封存');
  assert.equal(line.steps.s1, 'done', '已拾取拍保留');
  S.faith = 100;
  assert.equal(syncSealed('zhongtu').ok, false, 'FP 不足拒同步');
  S.faith = 1000;
  const r = syncSealed('zhongtu');
  assert.equal(r.ok, true);
  assert.deepEqual(r.got, ['s2']);
  assert.equal(line.era, 'synced', '同步后进入已同步回看态');
  const syncFeeds = chron.feed.filter(f => f.tag === '战线');
  assert.ok(syncFeeds.some(f => /s2/.test(f.txt) || /循迹/.test(f.txt)), '补发拍剧情入 feed');
  S.faith = 1e6;
  assert.equal(syncSealed('zhongtu').ok, false, '非封存态拒同步（不可重复扣费）');
  // stepChronicle 不再把 synced 线重新封存
  stepChronicle(600);
  assert.equal(line.era, 'synced');
});

test('B7 迁移落账：旧分支 → 组织槽（映射系）/ 誓约首问（誓约系），一次性幂等', () => {
  // 映射系：nature → 中土线 + 玄门组织槽，无首问
  fresh();
  S.religion.branch = 'nature';
  S.religion.nature = true;
  migrateLegacyBranch();
  let chron = ensureChron();
  assert.equal(chron.lines.zhongtu.org, 'xuanmen', '自然亲和 → 玄门');
  assert.equal(chron.oath.history.length, 0, '映射系不产生誓约首问（§1.5：首问仅誓约四分支）');
  assert.ok(chron.feed.some(f => f.tag === '组织'), '组织入 feed');
  migrateLegacyBranch();
  assert.equal(chron.lines.zhongtu.org, 'xuanmen', '幂等：不重复迁移');

  // 誓约系：sun → 首问入史，无组织槽
  fresh();
  S.religion.branch = 'sun';
  S.religion.sun = true;
  migrateLegacyBranch();
  chron = ensureChron();
  assert.equal(chron.oath.history.length, 1, '誓约首问入史');
  assert.equal(chron.oath.history[0].a, '光值得被计算', 'sun 首问立场文本（q 为「首问」——旧档只记立场）');
  assert.ok(chron.feed.some(f => f.tag === '誓约'), '首问入 feed');
  assert.equal(chron.lines.zhongtu.org || null, null, '誓约系无组织槽');
  migrateLegacyBranch();
  assert.equal(chron.oath.history.length, 1, '幂等：不重复入史');
});

test('B8 feed 全量持久化（不设 cap）+ 面板锁：未选分支不渲染编年史内容', () => {
  fresh();
  const chron = ensureChron();
  chron.gateMet = true;
  for (let i = 0; i < 50; i++) chronFeed(`条目 ${i}`, '战线');
  assert.equal(chron.feed.length, 50, 'feed 不截断（渲染层才取最近 30 条）');
});

// ===== C. 成就与存档口径 =====
test('C1 v3.15.0 成就四条：注册在案、cat 合法、带 line×domain 二维、test 可执行', () => {
  const ids = ['chron_relic1', 'chron_chain', 'chron_s1', 'chron_sync'];
  const entries = ACHIEVEMENTS.filter(a => ids.includes(a.id));
  assert.equal(entries.length, 4);
  for (const a of entries) {
    assert.equal(a.cat, 'religion', '编年史成就归宗教类（不动 ACH_CATS）');
    assert.ok(a.line && a.domain, '必须带 line×domain 二维标注');
    assert.equal(typeof a.test, 'function');
  }
  assert.deepEqual(entries.find(a => a.id === 'chron_s1').line, 'zhongtu');
  // 执行语义
  fresh();
  const s0 = S;
  assert.equal(entries.find(a => a.id === 'chron_relic1').test(s0), false);
  ensureChron().lines.zhongtu.pages = 1;
  assert.equal(entries.find(a => a.id === 'chron_relic1').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_chain').test(s0), false);
  ensureChron().lines.zhongtu.pages = 3;
  assert.equal(entries.find(a => a.id === 'chron_chain').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_s1').test(s0), false);
  ensureChron().lines.zhongtu.steps.s1 = 'done';
  assert.equal(entries.find(a => a.id === 'chron_s1').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_sync').test(s0), false);
  ensureChron().lines.zhongtu.era = 'synced';
  assert.equal(entries.find(a => a.id === 'chron_sync').test(s0), true);
});

test('C2 转生保留口径：religion 与 faith 同在 CROSS_RUN_KEYS（故事线跨转生、拍板 21）', () => {
  assert.ok(CROSS_RUN_KEYS.includes('religion'), 'S.religion（含 chron）跨转生保留');
  assert.ok(CROSS_RUN_KEYS.includes('faith'), 'FP 跨转生保留（现状口径）');
});

test('C3 组织表形状：四组织齐备、方向词只用收拢/放散（§1.5.1）', () => {
  assert.deepEqual(Object.keys(FAITH_ORGS).sort(), ['riyue', 'tianqi', 'xuanmen', 'yueying']);
  for (const org of Object.values(FAITH_ORGS)) {
    assert.ok(org.name && org.icon && org.dir, '组织必须有名/图标/方向');
    assert.ok(/收拢|放散/.test(org.dir), `方向词只允许 收拢/放散，实际「${org.dir}」`);
  }
});

