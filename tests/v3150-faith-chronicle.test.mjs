// v3.15.0：宗教编年史——斋志 · 残页 / 战线多纪（三线）/ 封存-同步环 / 组织与誓约迁移。
// 数据层契约（纯函数）+ 编排层（tick/购买/同步）+ 旧 shape 迁移 + 成就四条新目。
// 上游契约：v31210-fp-balance（产出门锚 0.25 FP/s = F4 atLevel(5)）、v3140-achievement-cats（139→143）、
// v3100-state-achievement B1（143）。节拍钟口径（拍板 26/27）：购买后计时 · 在线游戏天 · 首拍 5 天。
// 12-03 拍板：三线多纪（中土 2 纪 / 欧陆 1 纪 / 西部 2 纪），历史是基底、线程是主角，无大结局。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const {
  RELIC_FP_GATE, SYNC_COST, RELIC_SEARCH_DAYS, relicSearchDays, stepDays,
  FAITH_LINES, FAITH_ORGS, initChronLine, pageState, chainComplete,
  eraSealNeeded, resolveSync, eraAfterSync, eraLastCh, GATE_PROGRESS,
  DEFAULT_ORG_BY_LINE,
} = await import('../src/data/faithCampaigns.js');
const {
  ensureChron, chronFeed,
  stepChronicle, buyRelicPage, advanceStep, syncSealed,
} = await import('../src/modules/faithChronicle.js');
const { ACHIEVEMENTS } = await import('../src/data/achievements.js');
const { CROSS_RUN_KEYS } = await import('../src/core/stateSchema.js');
const { SEC_PER_DAY, MS_PER_DAY } = await import('../src/core/time.js');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked: true, branch: 'sun', sun: true, temple: 0, seal: 0 };
  S.faith = 0;
  S.ep = 1e9;
  S.chapter = '3';
  // v5.2.0：长线动作全部按游戏天计时（core/timed.js 读 gameNow = S.gameMs）。
  //   给一个正起点，测试才能确定地把游戏时钟往前拨，而不是回落到现实时间。
  S.gameMs = 1;
  return S;
}

// 把游戏时钟往前拨 n 个游戏天（1 天 = MS_PER_DAY = 600 秒在线）。
function advanceDays(n) { S.gameMs = (Number(S.gameMs) || 1) + n * MS_PER_DAY; }
function tick() { stepChronicle(0.1); }
// 起一个工期任务并结算到点（残页寻访 / 战线一步都走这套）。
function finishTask(days) { advanceDays(days); tick(); }

const ztDef = () => FAITH_LINES.find(l => l.id === 'zhongtu');
const ouluDef = () => FAITH_LINES.find(l => l.id === 'oulu');
const westDef = () => FAITH_LINES.find(l => l.id === 'west');

// ===== A. 数据层契约 =====
test('A1 三线多纪契约：中土 2 纪 / 欧陆 1 纪 / 西部 2 级（最厚），全 ready，表冻结', () => {
  assert.equal(FAITH_LINES.length, 3, '三线：中土 / 欧陆 / 西部');
  const zt = ztDef(), oulu = ouluDef(), west = westDef();
  assert.ok(zt.ready && oulu.ready && west.ready, '三线全开（12-03 拍板：加大宗教玩法）');
  for (const def of [zt, oulu, west]) {
    assert.equal(def.relics.length, 3, `${def.id} 残页链 3 页`);
    assert.ok(def.eras.length >= 1, `${def.id} 至少一纪`);
    for (const era of def.eras) {
      assert.ok(era.floorCh >= 3, `${def.id}/${era.id} 纪章节下限合理`);
      for (const st of era.steps) {
        assert.ok(st.cost > 0 && st.chapter >= era.floorCh, `${def.id}/${era.id}/${st.id} 拍字段完整`);
        assert.ok(st.story && st.title, `${def.id}/${era.id}/${st.id} 拍必须带完整故事（先写故事再贴章节）`);
      }
    }
  }
  assert.equal(zt.eras.length, 2, '中土两纪（山门异动 / 镜渊）');
  assert.equal(zt.eras[0].steps.length, 3, '中土一纪三拍（s3 廊下听雪为新增）');
  assert.equal(zt.eras[1].steps.length, 3, '中土二纪三拍（镜渊）');
  assert.equal(oulu.eras.length, 1, '欧陆一纪四拍');
  assert.equal(oulu.eras[0].steps.length, 4);
  assert.equal(west.eras.length, 2, '西部两纪（独立与远望 / 铁与电）——解锁晚体量最厚');
  assert.equal(west.eras[0].steps.length, 4);
  assert.equal(west.eras[1].steps.length, 4);
  assert.deepEqual(west.relics.map(r => r.cost), [2000, 5000, 12000], '西部残页高开一档（2k/5k/12k）');
  assert.deepEqual([zt, oulu, west].map(d => d.gateChapter), [3, 6, 9], '线级解锁章门：ch3 中土 / ch6 欧陆 / ch9 西部（12-03 拍板分批解锁）');
  assert.deepEqual([zt, oulu, west].map(d => d.gateRate), [0.25, 0.35, 0.5], '显形产出门逐线抬升（12-03 拍板：要求越来越高）');
  assert.deepEqual([...GATE_PROGRESS], [0.6, 0.7, 0.8, 0.9], '进度暗线四档 60/70/80/90%');
  for (const def of [zt, oulu, west]) {
    assert.ok(def.eras[0].floorCh >= def.gateChapter, `${def.id} 首纪 floorCh 不得早于线解锁章`);
  }
  assert.equal(west.eras[1].name, '第二纪 · 铁与电');
  assert.ok(!/终章|大结局|最终/.test(JSON.stringify(FAITH_LINES)), '无大结局概念（12-03 拍板）');
  assert.ok(Object.isFrozen(FAITH_LINES), 'FAITH_LINES 数组冻结');
});

// v5.2.0（用户 12-11 反馈 1/7）：节拍钟整条退役——残页寻访与战线推进都是
//   「付资源 → 起工期 → 到点落账」，工期是数据层必填字段（游戏天，一位小数）。
test('A2 工期与门槛契约：产出门 0.25、残页工期 [1,2,3] 天、战线每拍 1~4 天、同步价 600', () => {
  assert.equal(RELIC_FP_GATE, 0.25, '产出门锚 v31210 F4 atLevel(5) = 0.25 FP/s');
  assert.deepEqual([...RELIC_SEARCH_DAYS], [1, 2, 3], '三页残页工期 1 / 2 / 3 游戏天（越深越久）');
  assert.equal(relicSearchDays(0), 1);
  assert.equal(relicSearchDays(1), 2);
  assert.equal(relicSearchDays(2), 3);
  assert.equal(relicSearchDays(9), 3, '越界钳到末页工期（数据源只有三页，不制造第四个值）');
  for (const def of FAITH_LINES) {
    for (const era of def.eras) {
      for (const st of era.steps) {
        assert.ok(stepDays(st) > 0, `${def.id}/${era.id}/${st.id} 拍必须声明工期`);
        assert.ok(stepDays(st) <= 4, `${def.id}/${st.id} 拍工期不超过 4 游戏天`);
      }
    }
  }
  assert.equal(SYNC_COST, 600, '封存一键同步价');
});

test('A3 pageState 状态机：hidden / avail / searching / done / locked 与顺序门', () => {
  const line = initChronLine(3, ztDef().eras);
  assert.equal(pageState(line, 0, false), 'hidden', '产出门未过 → 全部隐藏不预告');
  assert.equal(pageState(line, 0, true), 'avail', '显形后第 1 页即可寻访（不再等节拍）');
  line.search = { idx: 0, startMs: 0, durDays: 1 };
  assert.equal(pageState(line, 0, true), 'searching', '寻访中（工期由进度条表达）');
  assert.equal(pageState(line, 1, true), 'locked', '下一页未解锁前 locked');
  assert.equal(pageState(line, 2, true), 'locked');
  assert.equal(pageState(line, 5, true), 'locked', '越序页 locked');
  line.search = null;
  line.pages = 1;
  assert.equal(pageState(line, 0, true), 'done');
  assert.equal(pageState(line, 1, true), 'avail', '顺序门：只有当前页码可寻访');
  assert.equal(pageState(line, 2, true), 'locked');
  line.pages = 2;
  assert.equal(pageState(line, 2, true), 'avail');
  line.pages = 3;
  assert.ok(chainComplete(line, 3));
});

test('A4 多纪章节快进（§2.4）：逐纪判越过，首个未越过纪按 floorCh 定 active/dormant', () => {
  // 中土：一纪末章 8（s3@8），二纪末章 13
  const at6 = initChronLine(6, ztDef().eras);
  assert.equal(at6.eraIdx, 0);
  assert.equal(at6.eraState, 'active', 'ch6 < 一纪末章 8 → 一纪进行中（s3 廊下听雪窗口仍开）');
  assert.equal(at6.pages, 0, '残页链不快进——常驻寻访内容，synced 态照常可玩');
  const at12 = initChronLine(12, ztDef().eras);
  assert.equal(at12.eraIdx, 1, 'ch12 > 一纪末章 8 → 一纪跳过（可回忆），二纪为当前纪');
  assert.equal(at12.eraState, 'active', 'ch12 ≥ 二纪 floorCh 12 → active（错峰：镜渊窗口 = 造物/契约章）');
  assert.equal(at12.pages, 0, '残页链不快进——常驻寻访内容，synced 态照常可玩');
  assert.equal(at12.steps.era1.s1, 'pending', 'v4.4.0 P4（§七）：跳过纪不再免费 synced——标 pending（可回忆态）');
  assert.equal(at12.steps.era2.z2s1, 'pending', '二纪拍 pending');
  const at20 = initChronLine(20, ztDef().eras);
  assert.equal(at20.eraIdx, 1);
  assert.equal(at20.eraState, 'synced', 'ch20 > 二纪末章 13 → 全线已同步（回看态）');
  assert.equal(at20.steps.era2.z2s1, 'pending', '二纪拍 pending（可回忆重开）');
  // 欧陆：一纪 floorCh 10
  const oulu8 = initChronLine(8, ouluDef().eras);
  assert.equal(oulu8.eraState, 'dormant', 'ch8 < 欧陆 floorCh 10 → 纪待章开拍');
  const oulu10 = initChronLine(10, ouluDef().eras);
  assert.equal(oulu10.eraState, 'active', 'ch10 达欧陆 floorCh → active');
  // 西部：一纪 floorCh 14（错峰后移）、二纪 floorCh 16
  const west9 = initChronLine(9, westDef().eras);
  assert.equal(west9.eraState, 'dormant', '西部 ch9 → dormant（解锁晚，体量后置到战争章起）');
  const west16 = initChronLine(16, westDef().eras);
  assert.equal(west16.eraIdx, 1, 'ch16 > 一纪末章 15 → 二纪当前');
  assert.equal(west16.eraState, 'active', 'ch16 ≥ 二纪 floorCh 16 → active');
  assert.equal(eraLastCh(westDef().eras[0]), 15, '一纪末章 = w4 章 gate 15（和平章收尾）');
});

test('A5 封存判定与同步解析（嵌套 steps）：只封未拾取拍；resolveSync 精确回看', () => {
  const era1 = ztDef().eras[0];
  const mkLine = () => ({
    days: 10, pages: 2, nextAt: 20, eraIdx: 0, eraState: 'active',
    steps: { era1: { s1: 'done', s2: 'pending', s3: 'pending' } }, lastCh: 5,
  });
  const line = mkLine();
  assert.equal(eraSealNeeded(line, 5, 9, era1), true, '一纪内未拾取 + 越过末章 8 → 封存');
  assert.equal(eraSealNeeded(line, 5, 6, era1), false, '未越过末章（6 ≤ 8）不封');
  const done = mkLine();
  done.steps.era1 = { s1: 'done', s2: 'done', s3: 'done' };
  assert.equal(eraSealNeeded(done, 5, 9, era1), false, '全拾取不封');
  const late = mkLine();
  late.lastCh = 9;
  assert.equal(eraSealNeeded(late, 9, 10, era1), false, '上一章已越过末章（重复判定）不封');
  const sealedLine = { ...mkLine(), eraState: 'sealed' };
  assert.deepEqual(resolveSync(sealedLine, era1), ['s2', 's3'], '同步只补未拾取拍（顺序=声明序）');
  const allDone = { ...done, eraState: 'sealed' };
  assert.deepEqual(resolveSync(allDone, era1), [], '全拾取无回看项');
});

test('A6 组织时代映射（v4.2.0 分支退役）：默认组织按线指派，FAITH_ORGS 覆盖三线', () => {
  assert.deepEqual(DEFAULT_ORG_BY_LINE, { zhongtu: 'xuanmen', oulu: 'tianqi', west: 'shangjin' });
  for (const [lineId, orgId] of Object.entries(DEFAULT_ORG_BY_LINE)) {
    const line = FAITH_LINES.find(l => l.id === lineId);
    assert.ok(line, `线 ${lineId} 存在`);
    assert.ok(FAITH_ORGS[orgId], `线 ${lineId} 的默认组织 ${orgId} 在 FAITH_ORGS 中`);
  }
});

test('A7 eraAfterSync：同步后开下一纪（按章定 active/dormant），末纪返回 null', () => {
  const eras = ztDef().eras;
  const line = { eraIdx: 0, eraState: 'synced', steps: { era1: { s1: 'synced', s2: 'synced', s3: 'synced' } } };
  const next = eraAfterSync(line, eras, 12);
  assert.equal(next.id, 'era2');
  assert.equal(line.eraIdx, 1);
  assert.equal(line.eraState, 'active', 'ch12 ≥ 二纪 floorCh 11 → 直接开拍');
  assert.equal(line.steps.era2.z2s1, 'pending', '二纪步骤账初始化');
  const line2 = { eraIdx: 0, eraState: 'synced', steps: { era1: {} } };
  const next2 = eraAfterSync(line2, eras, 6);
  assert.equal(next2.id, 'era2');
  assert.equal(line2.eraState, 'dormant', 'ch6 < 11 → 待章开拍');
  const last = { eraIdx: 1, eraState: 'synced', steps: { era1: {}, era2: {} } };
  assert.equal(eraAfterSync(last, eras, 20), null, '末纪之后无下一纪（无大结局，故事讲完一段）');
  assert.equal(eraAfterSync({ eraIdx: 0, eraState: 'active', steps: {} }, eras, 20), null, '非 synced 态不开纪');
});

test('A8 高潮错峰（12-03 拍板）：各纪末拍分处不同章，单章 ≤2 拍且同章必属同一线', () => {
  // 五个纪末拍（高潮）：中土一纪@8、欧陆@11、中土二纪@13、西部一纪@15、西部二纪@17 —— 全不同章
  const finaleChs = [];
  for (const def of FAITH_LINES) {
    for (const era of def.eras) {
      finaleChs.push(era.steps[era.steps.length - 1].chapter);
    }
  }
  const sorted = [...finaleChs].sort((a, b) => a - b);
  assert.deepEqual(sorted, [8, 11, 13, 15, 17], `纪末拍章序列 ${JSON.stringify(sorted)} 应为 8/11/13/15/17`);
  assert.equal(new Set(finaleChs).size, finaleChs.length, '高潮不撞车：任何两纪的末拍不在同一章');
  // 单章压力上限：任意章节最多 2 拍；且同章两拍必属同一线（一段故事的两幕）
  const perCh = {};
  const lineByCh = {};
  for (const def of FAITH_LINES) {
    for (const era of def.eras) {
      for (const st of era.steps) {
        perCh[st.chapter] = (perCh[st.chapter] || 0) + 1;
        if (lineByCh[st.chapter] && lineByCh[st.chapter] !== def.id) {
          assert.fail(`ch${st.chapter} 出现跨线撞拍：${lineByCh[st.chapter]} 与 ${def.id}`);
        }
        lineByCh[st.chapter] = def.id;
      }
    }
  }
  assert.ok(Math.max(...Object.values(perCh)) <= 2, `单章拍数上限 2，实际 ${JSON.stringify(perCh)}`);
});

// ===== B. 编排层（tick / 玩家动作 / 迁移落账）=====

test('B1 ensureChron：线级章门建账 + 章节快进 + 幂等', () => {
  fresh();
  const c0 = ensureChron();
  assert.ok(c0.lines.zhongtu, 'ch3：中土建账（章门 3）');
  assert.ok(!c0.lines.oulu && !c0.lines.west, 'ch3：欧陆/西部未到章门，不建账');
  S.chapter = '6';
  const c1 = ensureChron();
  assert.equal(c1.lines.zhongtu.eraState, 'active', 'ch6：中土一纪进行中（s3@8 窗口仍开）');
  assert.equal(c1.lines.oulu.eraState, 'dormant', 'ch6：欧陆显现（章门 6）但 < floorCh 10 → 待章');
  assert.ok(!c1.lines.west, 'ch6 < 西部章门 9 → 未建账');
  c1.lines.zhongtu.gateMet = true;
  const c2 = ensureChron();
  assert.equal(c2, c1, '幂等：重复调用不重建');
  assert.equal(c2.lines.zhongtu.gateMet, true, '手动状态不被重置');
});

test('B1c 线级章门跨章显现：ch9 建西部线 + 播报一次（不依赖 FP 产出门、老档静默）', () => {
  fresh();
  S.chapter = '8';
  ensureChron(); // seenCh=8，west 未建账
  S.chapter = '9';
  stepChronicle(0.1); // gateMet=false：跨章建账在 ensure 层，播报与产出门解耦
  const c = ensureChron();
  assert.ok(c.lines.west, 'ch9：西部线建账');
  assert.equal(c.lines.west.eraState, 'dormant', 'ch9 < floorCh 14 → 待章');
  assert.ok(c.feed.some(f => /西部线/.test(f.txt) && /显现/.test(f.txt)), '显现播报入 feed');
  c.feed.length = 0;
  stepChronicle(0.1);
  assert.equal(c.feed.filter(f => /显现/.test(f.txt)).length, 0, '不重复播报');
  // 老档静默：seenCh 未定义的高章首次加载不误报
  fresh();
  S.chapter = '12';
  const c5 = ensureChron();
  assert.ok(c5.lines.oulu && c5.lines.west, 'ch12 首次加载：oulu/west 静默建账');
  assert.equal(c5.feed.filter(f => /显现/.test(f.txt)).length, 0, '老档/首档加载不播报显现');
});

test('B1b 旧 shape 迁移：era 字符串 + 平铺 steps → eraState + 嵌套；节拍钟字段清除', () => {
  fresh();
  const chron = ensureChron();
  // 模拟 v3.15.0 首日旧档：zhongtu era='sealed' + steps 平铺 + 节拍钟（days/nextAt/ann）
  chron.lines.zhongtu = {
    days: 50, pages: 2, nextAt: 65, ann: 2, era: 'sealed', steps: { s1: 'done', s2: 'pending' }, lastCh: 6, org: 'xuanmen',
  };
  const c2 = ensureChron();
  const zt = c2.lines.zhongtu;
  assert.equal(zt.eraState, 'sealed', 'sealed 同名直迁');
  assert.equal(zt.eraIdx, 0, '旧档无多纪概念 → 归第一纪');
  assert.deepEqual(zt.steps, { era1: { s1: 'done', s2: 'pending' } }, '平铺 steps 嵌套进第一纪 id');
  assert.equal(zt.org, 'xuanmen', '组织字段零损保留');
  assert.equal(zt.pages, 2, '残页进度零损');
  // v5.2.0：节拍钟随「寻访工期」改版退役——旧字段直接清掉，不留「不读但还在存档里」的死数据
  assert.equal(zt.days, undefined, '节拍钟 days 清除');
  assert.equal(zt.nextAt, undefined, '节拍钟 nextAt 清除');
  assert.equal(zt.ann, undefined, '节拍钟 ann 清除');
  assert.equal(zt.search, null, '寻访任务槽补建为 null');
  assert.equal(zt.stepTask, null, '战线任务槽补建为 null');
  assert.equal(zt.gateMet, true, '旧档 pages>0 → 显形闩视为已开');
  assert.equal(zt.gateAnn, 1, '旧档不补发暗线日志');
  assert.equal(zt.era, undefined, '旧字段清除');
  // locked 旧值 → 清除；过线级章门后按新表重建
  chron.lines.oulu = { days: 0, pages: 0, nextAt: 0, era: 'locked', steps: {}, lastCh: 3 };
  const c3 = ensureChron();
  assert.ok(!c3.lines.oulu, 'ch3 < 章门 6：locked 占位清除后不建账');
  S.chapter = '6';
  const c4 = ensureChron();
  assert.equal(c4.lines.oulu.eraState, 'dormant', 'ch6 过章门：按新表重建为合法态');
});

test('B2 显形产出门：逐线抬升 + 60/70/80/90% 暗线日志（不点破条件）+ 闩', () => {
  fresh();
  stepChronicle(600);
  const chron = ensureChron();
  const zt = chron.lines.zhongtu;
  assert.equal(zt.gateMet, false, '产速不足不显形');
  S.religion.temple = 16; // 0.16/s = 64%
  stepChronicle(600);
  let rumor = chron.feed.filter(f => f.tag === '斋志');
  assert.equal(rumor.length, 1, '60% 一条暗线');
  assert.ok(!/产速|FP|0\.25|门槛|条件/.test(rumor[0].txt), '暗线不点破条件');
  assert.equal(zt.gateMet, false);
  S.religion.temple = 23; // 0.23/s = 92%
  stepChronicle(600);
  rumor = chron.feed.filter(f => f.tag === '斋志');
  assert.equal(rumor.length, 4, '60/70/80/90% 各一条');
  assert.ok(rumor.every(f => !/产速|FP|0\.25|门槛|条件/.test(f.txt)), '全暗线不点破');
  assert.equal(zt.gateMet, false, '90% 仍未显形');
  S.religion.temple = 25; // 0.25/s 达中土线门槛
  stepChronicle(600);
  assert.equal(zt.gateMet, true, '达标显形');
  rumor = chron.feed.filter(f => f.tag === '斋志');
  assert.equal(rumor.length, 5);
  assert.ok(/中土线/.test(rumor[4].txt) && /显形/.test(rumor[4].txt), '显形播报带线名');
  stepChronicle(600);
  assert.equal(chron.feed.filter(f => f.tag === '斋志').length, 5, '闩后不重复');
  // 欧陆 0.35：同产速不显形；跨过章门后逐线判定
  S.chapter = '6';
  S.religion.temple = 30; // 0.30 < 0.35
  stepChronicle(600);
  assert.equal(chron.lines.oulu.gateMet, false, '欧陆门槛 0.35：0.30 不显形');
  S.religion.temple = 40;
  stepChronicle(600);
  assert.equal(chron.lines.oulu.gateMet, true, '欧陆 0.40 ≥ 0.35 显形');
});

test('B3 寻访任务按游戏天推进：封存 / synced / dormant 都不冻结（残页是常驻内容）', () => {
  fresh();
  const chron = ensureChron();
  chron.lines.zhongtu.gateMet = true;
  const zt = chron.lines.zhongtu;
  S.faith = 1e9;
  assert.equal(buyRelicPage('zhongtu', 0).ok, true);
  assert.equal(zt.pages, 0, '付 FP 只是起任务，不到点不落账');
  advanceDays(0.5);
  tick();
  assert.equal(zt.pages, 0, '半途不结算');
  advanceDays(0.5);
  tick();
  assert.equal(zt.pages, 1, '满 1 游戏天到点结算');
  // 封存态：封存只锁战线新拍，残页寻访照走
  zt.eraState = 'sealed';
  assert.equal(buyRelicPage('zhongtu', 1).ok, true, '封存态也能起寻访');
  advanceDays(relicSearchDays(1));
  tick();
  assert.equal(zt.pages, 2, '封存态残页照走');
  // 回看态（synced）
  zt.eraState = 'synced';
  assert.equal(buyRelicPage('zhongtu', 2).ok, true, 'synced 态也能起寻访');
  advanceDays(relicSearchDays(2));
  tick();
  assert.equal(zt.pages, 3, 'synced 态残页照走（常驻内容）');
  // 待章态（dormant）的线同样不缺预热
  S.chapter = '9';
  ensureChron();
  const west = chron.lines.west;
  west.gateMet = true;
  assert.equal(west.eraState, 'dormant', '西部 ch9 仍待章');
  assert.equal(buyRelicPage('west', 0).ok, true);
  advanceDays(relicSearchDays(0));
  tick();
  assert.equal(west.pages, 1, 'dormant 线残页照走');
});

test('B4 寻访残页：扣 FP、每页按游戏天工期、顺序门、收齐播报', () => {
  fresh();
  const chron = ensureChron();
  chron.lines.zhongtu.gateMet = true;
  const zt = chron.lines.zhongtu;
  S.faith = 100;
  assert.equal(buyRelicPage('zhongtu', 0).ok, false, 'FP 不足拒购');
  S.faith = 3200;
  let r = buyRelicPage('zhongtu', 1);
  assert.equal(r.ok, false, '乱序拒购（必须从第 0 页开始）');
  r = buyRelicPage('zhongtu', 0);
  assert.equal(r.ok, true, '第 1 页起寻访');
  assert.equal(r.days, 1, '第 1 页工期 1 游戏天');
  assert.ok(/天/.test(r.text), '返回值带剩余天数文案（面板进度条同源）');
  assert.equal(S.faith, 2900, '扣 300 FP（寻访成本即时扣除）');
  assert.equal(zt.pages, 0, '未到点：页数不动');
  assert.equal(zt.search.idx, 0, '寻访任务记录当前页');
  assert.equal(buyRelicPage('zhongtu', 0).ok, false, '上一页仍在寻访中');
  advanceDays(1);
  tick();
  assert.equal(zt.pages, 1, '到点落账第 1 页');
  assert.equal(zt.search, null, '完成后任务槽清空');
  r = buyRelicPage('zhongtu', 1);
  assert.equal(r.ok, true);
  assert.equal(r.days, 2, '第 2 页工期 2 天');
  advanceDays(2);
  tick();
  assert.equal(zt.pages, 2);
  r = buyRelicPage('zhongtu', 2);
  assert.equal(r.ok, true);
  assert.equal(r.days, 3, '第 3 页工期 3 天');
  advanceDays(3);
  tick();
  assert.equal(zt.pages, 3);
  assert.ok(chainComplete(zt, 3));
  const openFeed = chron.feed.filter(f => /残页寻访完成/.test(f.txt));
  assert.equal(openFeed.length, 1, '收齐播报恰一次');
  assert.ok(/山门异动/.test(openFeed[0].txt), '播报带当前纪名');
  const relicFeed = chron.feed.filter(f => f.tag === '斋志' && /寻访完成/.test(f.txt));
  assert.equal(relicFeed.length, 3, '每页一条寻访记录');
});

test('B4b 封存态下寻访任务照走：第 3 页不会因战线封存被永久卡住', () => {
  fresh();
  const chron = ensureChron();
  const zt = chron.lines.zhongtu;
  zt.gateMet = true;
  zt.pages = 2;
  zt.eraState = 'sealed';
  zt.lastCh = 3;
  S.faith = 1e9;
  assert.equal(pageState(zt, 2, true), 'avail', '封存态下第 3 页仍可起寻访');
  assert.equal(buyRelicPage('zhongtu', 2).ok, true);
  advanceDays(relicSearchDays(2));
  tick();
  assert.equal(zt.pages, 3, '封存不应冻结寻访工期');
});

test('B4c 旧档节拍字段不再残留：超长 nextAt 随改版清除，第 3 页立即解锁', () => {
  fresh();
  const chron = ensureChron();
  const zt = chron.lines.zhongtu;
  zt.gateMet = true;
  zt.pages = 2;
  zt.days = 5;
  zt.nextAt = 30; // 旧 25 天档遗物
  ensureChron();
  assert.equal(zt.nextAt, undefined, '旧 nextAt 清零（不再有人读它）');
  assert.equal(zt.days, undefined, '旧 days 清零');
  assert.equal(zt.pages, 2, '残页进度零损');
  assert.equal(pageState(zt, 2, true), 'avail', '第 3 页立即可起寻访，不再被旧 nextAt 卡住');
});

test('B5 推进战线：章节门、纪门（dormant）、FP 门、只耗 FP、付 FP 起工期、封存/回看态拒推进', () => {
  fresh();
  const chron = ensureChron();
  chron.lines.zhongtu.gateMet = true;
  const zt = chron.lines.zhongtu;
  zt.pages = 3;
  S.faith = 5000;
  const ep0 = S.ep;
  let r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, '第 3 章可起 s1');
  assert.equal(r.days, 0.5, 's1 工期 0.5 游戏天（数据层声明）');
  assert.equal(zt.steps.era1.s1, 'pending', '付 FP 只起任务，未到点不落账');
  assert.equal(zt.stepTask && zt.stepTask.stepId, 's1', '任务槽记录当前拍');
  assert.equal(S.faith, 0, 's1 消耗 stepCost(500)=5000 FP');
  assert.equal(S.ep, ep0, '推进不再发放 EP');
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, '本纪已有一拍在推进中');
  finishTask(0.5);
  assert.equal(zt.steps.era1.s1, 'done', '到点落账');
  assert.equal(zt.stepTask, null, '任务槽清空');
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, 's2 需第 5 章');
  assert.ok(/第 5 章/.test(r.reason));
  S.chapter = '5';
  S.faith = 100;
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, false, 'FP 不足拒推进');
  S.faith = 20000;
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, true);
  finishTask(r.days);
  assert.equal(zt.steps.era1.s2, 'done');
  r = advanceStep('zhongtu', 's3');
  assert.equal(r.ok, false, 's3 廊下听雪需第 8 章');
  zt.eraState = 'sealed';
  zt.steps.era1.s3 = 'pending';
  r = advanceStep('zhongtu', 's3');
  assert.equal(r.ok, false, '封存态拒推进（先同步）');
  // 纪门：oulu 在 ch6（刚过线章门）仍 dormant
  S.chapter = '6';
  ensureChron();
  const oulu = chron.lines.oulu;
  oulu.pages = 3;
  S.faith = 1e6;
  r = advanceStep('oulu', 'o1');
  assert.equal(r.ok, false, 'dormant 纪拒推进');
  assert.ok(/第 10 章/.test(r.reason), '拒因带纪下限章');
});

test('B6 封存-同步环全流程：进新章封存 → 同步补发 → 开下一纪 → dormant 激活 → 推进二纪', () => {
  fresh();
  const chron = ensureChron();
  chron.lines.zhongtu.gateMet = true;
  const zt = chron.lines.zhongtu;
  zt.pages = 3;
  zt.steps.era1.s1 = 'done';
  zt.lastCh = 5;
  S.chapter = '6';
  tick();
  assert.equal(zt.eraState, 'active', 'ch6 未越过一纪末章 8 → 不封存（s3 窗口仍开）');
  // 越过末章 8 → 封存
  S.chapter = '9';
  tick();
  assert.equal(zt.eraState, 'sealed', '本纪未拾取拍 + 越过末章 → 封存');
  assert.equal(zt.steps.era1.s1, 'done', '已拾取拍保留');
  S.faith = 100;
  assert.equal(syncSealed('zhongtu').ok, false, 'FP 不足拒同步');
  S.faith = 1000;
  let r = syncSealed('zhongtu');
  assert.equal(r.ok, true);
  assert.deepEqual(r.got.sort(), ['s2', 's3'], '同步补发全部未拾取拍');
  assert.equal(zt.eraState, 'dormant', '同步后开二纪：ch9 < 二纪 floorCh 12 → 待章');
  assert.equal(zt.steps.era2.z2s1, 'pending', '二纪步骤账就绪');
  const syncFeeds = chron.feed.filter(f => f.tag === '战线');
  assert.ok(syncFeeds.some(f => /循迹/.test(f.txt) || /廊下听雪/.test(f.txt)), '补发拍剧情入 feed');
  assert.ok(chron.feed.some(f => /排上日程/.test(f.txt)), '下一纪待章播报');
  S.faith = 1e6;
  assert.equal(syncSealed('zhongtu').ok, false, '非封存态拒同步（不可重复扣费）');
  // dormant → active：达到二纪 floorCh 12（造物章开拍）
  S.chapter = '12';
  tick();
  assert.equal(zt.eraState, 'active', '跨过第 11 章 → 二纪激活');
  assert.ok(chron.feed.some(f => /镜渊/.test(f.txt) && /现世/.test(f.txt)), '二纪现世播报');
  tick();
  assert.equal(zt.eraState, 'active', '不重复激活');
  // 推进二纪（付 FP 起工期 → 到点落账）
  r = advanceStep('zhongtu', 'z2s1');
  assert.equal(r.ok, true, '二纪拍可推进（ch12 ≥ gate 11）');
  finishTask(r.days);
  assert.equal(zt.steps.era2.z2s1, 'done');
  // 二纪也越过末章 → 封存 → 同步 → 末纪之后 eraIdx 不再前进
  S.chapter = '14';
  tick();
  assert.equal(zt.eraState, 'sealed', '二纪未拾取拍 + 越过末章 13 → 封存');
  syncSealed('zhongtu');
  assert.equal(zt.eraState, 'synced', '末纪同步 → 全线回看态（无大结局，故事讲完一段）');
  assert.equal(zt.eraIdx, 1, '无下一纪，eraIdx 停在末纪');
});

test('B6b 纪内全拍亲手完成 → 直接已同步（无需封存付款）→ 下一纪按章开拍（A1）', () => {
  fresh();
  const chron = ensureChron();
  const zt = chron.lines.zhongtu;
  zt.gateMet = true; zt.pages = 3;
  zt.steps.era1 = { s1: 'pending', s2: 'pending', s3: 'pending' };
  S.chapter = '8'; S.faith = 1e6;
  let r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true); finishTask(r.days);
  r = advanceStep('zhongtu', 's2');
  assert.equal(r.ok, true); finishTask(r.days);
  assert.equal(zt.eraState, 'active', '未打完仍 active');
  r = advanceStep('zhongtu', 's3');
  assert.equal(r.ok, true); finishTask(r.days);
  // 全拍亲手完成 → 不经封存付款直接开下一纪（eraAfterSync：ch8 < era2 floorCh 12 → dormant 待章）
  assert.equal(zt.eraState, 'dormant', '全 done 免封存费开二纪；ch8 < 12 → 待章');
  assert.equal(zt.eraIdx, 1, 'eraAfterSync 已推进游标');
  assert.equal(zt.steps.era2.z2s1, 'pending', '二纪账就绪');
  assert.ok(chron.feed.some(f => /内容齐备/.test(f.txt) && /镜渊/.test(f.txt)), '齐备播报点名下一纪');
  assert.equal(syncSealed('zhongtu').ok, false, '非封存态拒同步');
  S.chapter = '12';
  tick();
  assert.equal(zt.eraState, 'active', 'ch12 达 floorCh → 二纪激活');
  // 二纪全打完（末纪）→ synced 且游标停住（z2s2/z2s3 章门 13）
  S.faith = 1e6;
  r = advanceStep('zhongtu', 'z2s1'); assert.equal(r.ok, true); finishTask(r.days);
  S.chapter = '13';
  r = advanceStep('zhongtu', 'z2s2'); assert.equal(r.ok, true); finishTask(r.days);
  r = advanceStep('zhongtu', 'z2s3'); assert.equal(r.ok, true); finishTask(r.days);
  assert.equal(zt.eraState, 'synced', '末纪全完成 → synced');
  assert.equal(zt.eraIdx, 1, '无下一纪，游标停住');
});

test('B6c 回忆回滚的纪重玩全 done → 游标推回原进度（A4 死锁修复）', () => {
  fresh();
  S.chapter = '20';
  const chron = ensureChron(); // 快进：两纪全 synced
  const zt = chron.lines.zhongtu;
  assert.equal(zt.eraState, 'synced');
  assert.equal(zt.eraIdx, 1);
  // 回滚一纪重玩（pages=3 过 chainComplete 前置）
  zt.pages = 3;
  zt.gateMet = true; // 到点结算走 stepChronicle，需显形闩已开
  S.faith = 1e6;
  zt.steps = { era1: { s1: 'pending', s2: 'pending', s3: 'pending' }, era2: { z2s1: 'synced', z2s2: 'synced', z2s3: 'synced' } };
  zt.eraIdx = 0; zt.eraState = 'active'; // 模拟 recapEra 回滚后的账面（recapEra 自身行为已在 v4500 B5 验证）
  S.faith = 1e6;
  for (const id of ['s1', 's2', 's3']) {
    const r = advanceStep('zhongtu', id);
    assert.equal(r.ok, true, `${id} 应可重放`);
    finishTask(r.days);
  }
  assert.equal(zt.eraState, 'active', '重放全 done → 游标推回 era2（ch20 ≥ floorCh 11 → active）');
  assert.equal(zt.eraIdx, 1, 'eraAfterSync 把游标推回原进度');
  assert.equal(zt.steps.era2.z2s1, 'synced', 'era2 原账保留');
});

test('B7 组织身份落账（v4.2.0 分支退役）：残页链补全时按 DEFAULT_ORG_BY_LINE 指派组织槽', () => {
  // buyRelicPage 3/3 时 line.org 为空 → 指派该线默认组织（组织时代：身份由战线确立）
  fresh();
  S.chapter = '3';
  const chron0 = ensureChron();
  const zt = chron0.lines.zhongtu;
  zt.gateMet = true; // 中土显形门槛最低，直接放行
  S.faith = 3200;
  for (let i = 0; i < 3; i++) {
    const r = buyRelicPage('zhongtu', i);
    assert.ok(r.ok, `寻访第 ${i + 1} 页应成功：${r.reason || ''}`);
    finishTask(r.days); // v5.2.0：每页都要走完自己的游戏天工期
  }
  const line = chron0.lines.zhongtu;
  assert.equal(line.pages, 3, '残页链 3/3');
  assert.equal(line.org, DEFAULT_ORG_BY_LINE.zhongtu, '玄门组织槽已指派（DEFAULT_ORG_BY_LINE.zhongtu）');
  assert.ok(chron0.feed.some(f => f.tag === '组织'), '组织确立入 feed');
});

test('B8 feed 全量持久化（不设 cap）', () => {
  fresh();
  const chron = ensureChron();
  chron.lines.zhongtu.gateMet = true;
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
  // 执行语义（嵌套 steps 口径）
  fresh();
  const s0 = S;
  assert.equal(entries.find(a => a.id === 'chron_relic1').test(s0), false);
  ensureChron().lines.zhongtu.pages = 1;
  assert.equal(entries.find(a => a.id === 'chron_relic1').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_chain').test(s0), false);
  ensureChron().lines.zhongtu.pages = 3;
  assert.equal(entries.find(a => a.id === 'chron_chain').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_s1').test(s0), false);
  ensureChron().lines.zhongtu.steps.era1.s1 = 'done';
  assert.equal(entries.find(a => a.id === 'chron_s1').test(s0), true);
  assert.equal(entries.find(a => a.id === 'chron_sync').test(s0), false);
  ensureChron().lines.zhongtu.eraState = 'synced';
  assert.equal(entries.find(a => a.id === 'chron_sync').test(s0), true);
});

test('C2 转生保留口径：religion 与 faith 同在 CROSS_RUN_KEYS（故事线跨转生、拍板 21）', () => {
  assert.ok(CROSS_RUN_KEYS.includes('religion'), 'S.religion（含 chron）跨转生保留');
  assert.ok(CROSS_RUN_KEYS.includes('faith'), 'FP 跨转生保留（现状口径）');
});

test('C3 组织表形状：六组织齐备、方向词只用收拢/放散（§1.5.1；v4.1.0 欧陆定名「圣殿骑士/刺客」+ 西线补两组织）', () => {
  assert.deepEqual(Object.keys(FAITH_ORGS).sort(), ['guxing', 'riyue', 'shangjin', 'tianqi', 'xuanmen', 'yueying']);
  assert.equal(FAITH_ORGS.tianqi.name, '圣殿骑士');
  assert.equal(FAITH_ORGS.yueying.name, '刺客');
  for (const org of Object.values(FAITH_ORGS)) {
    assert.ok(org.name && org.icon && org.dir, '组织必须有名/图标/方向');
    assert.ok(/收拢|放散/.test(org.dir), `方向词只允许 收拢/放散，实际「${org.dir}」`);
  }
});
