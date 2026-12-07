// v4.1.0 异形：组织常驻模块（宗教线 → 异兽 tab 内分区）。
// 规格（12-03 用户四条）：①首次解锁组织后解锁模块；②模块内容按组织定（六组织各一异形、机制不同）；
// ③必须完成本组织战线的「斋志 · 残页链」才可显形，未解锁前名称「??？」、图标正常显示；
// ④显形/精进消耗 FP，效果作用于线程心境（mood），常驻生效，存活维持 0.02×lv FP/s（断供→隐没，恢复→自动显形）。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { SHAPES, SHAPE_BUY_COST, SHAPE_MAX_LV, shapeUpgradeCost, shapeUpkeepPerSec, shapeGateOpen, shapesUnlocked, shapeMoodPlan, MOOD_RANK } = await import('../src/data/shapes.js');
const { BUILDINGS } = await import('../src/data/faithBuildings.js');
const SH = await import('../src/modules/shapes.js');
const { FAITH_ORGS, FAITH_LINES } = await import('../src/data/faithCampaigns.js');
const { readFileSync } = await import('fs');

function base() {
  Object.assign(S, defaultState());
}

// 给 S 造一条已归槽的战线 chron（不经 faithChronicle 迁移，直接摆状态机字段）
function withOrg(lineId, orgId, pages = 0) {
  base();
  S.religion.chron = { migrated: true, lines: { [lineId]: { days: 10, pages, nextAt: 0, org: orgId, steps: {}, eraState: 'active', gateMet: true } } };
  // v4.4.0 P3：异形解锁=发源地建成+有驻扎——夹具同步盖楼（orgId→建筑 id 反查）
  if (!S.religion.buildings) S.religion.buildings = {};
  const bDef = BUILDINGS.find(b => b.org === orgId);
  if (bDef) S.religion.buildings[bDef.id] = { lv: 3, startedAt: null, startLv: 2 };
  S.cultists = [{ id: 'duty-' + orgId, output: 2, mood: '正常', org: orgId }];
}

test('S1 数据形状：六组织各一异形，机制各异且字段完备', () => {
  assert.equal(SHAPES.length, 6);
  const byOrg = Object.fromEntries(SHAPES.map(s => [s.org, s]));
  assert.deepEqual(Object.keys(byOrg).sort(), ['guxing', 'riyue', 'shangjin', 'tianqi', 'xuanmen', 'yueying']);
  const kinds = SHAPES.map(s => s.kind).sort();
  assert.deepEqual(kinds, ['drift', 'floor', 'hunt', 'memory', 'ratchet', 'sync'], '六体六机制，无一重复');
  for (const s of SHAPES) {
    assert.ok(s.icon && s.name && s.story, `${s.org} 异形必须有图标/名字/出处志`);
    assert.ok(FAITH_ORGS[s.org], `${s.org} 必须是已登记组织`);
    assert.ok(FAITH_LINES.find(l => l.id === s.line), `${s.line} 必须是已登记战线`);
    assert.ok(['zhongtu', 'oulu', 'west'].includes(s.line), `${s.line} 战线归属在三线之内`);
  }
  assert.equal(byOrg.xuanmen.name, '拂泽');
  assert.equal(byOrg.riyue.name, '晷轮');
  assert.equal(byOrg.tianqi.name, '圣库');
  assert.equal(byOrg.yueying.name, '信条');
  assert.equal(byOrg.shangjin.name, '猎手之眼');
  assert.equal(byOrg.guxing.name, '约印');
});

test('S2 心境秩表与数值参数', () => {
  assert.equal(MOOD_RANK['死锁'], 0);
  assert.equal(MOOD_RANK['超频'], 5);
  assert.equal(shapeUpgradeCost(1), 600, '1→2 级 600 FP');
  assert.equal(shapeUpgradeCost(2), 1200, '×2/级');
  assert.equal(shapeUpgradeCost(4), 4800, '4→5 级 4800 FP');
  assert.equal(shapeUpkeepPerSec(1), 0.02, '维持 0.02 FP/s×lv');
  assert.equal(shapeUpkeepPerSec(5), 0.1);
  assert.equal(SHAPE_BUY_COST, 1500);
  assert.equal(SHAPE_MAX_LV, 5);
});

test('S3 规格①：首次解锁组织后模块解锁（无组织=锁，任一组织归槽=开，誓约线不算）', () => {
  base();
  assert.equal(shapesUnlocked(S), false, '无 chron 不解锁');
  S.religion.chron = { lines: {} };
  assert.equal(shapesUnlocked(S), false, 'chron 无组织归槽不解锁');
  S.religion.chron.lines.zhongtu = { org: 'xuanmen' };
  assert.equal(shapesUnlocked(S), true, '玄门归槽即解锁');
  base();
  S.religion.chron = { lines: { zhongtu: { org: 'tianqi' } } };
  assert.equal(shapesUnlocked(S), false, '组织 id 与战线归属不一致（脏数据）不算解锁');
  base();
  S.religion.oath = { history: [{ q: 'sun' }] };
  assert.equal(shapesUnlocked(S), false, '仅誓约（无组织槽）不解锁——规格字面口径');
});

test('S4 拍板⑤：异形解锁谓词=对应组织有驻扎线程（v4.4.0 P2c 迁移）', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  const def = SHAPES.find(s => s.org === 'xuanmen');
  assert.equal(shapeGateOpen(S, def), true, '夹具默认有驻扎——组织身份已确立即有资格');
  S.cultists = [];
  assert.equal(shapeGateOpen(S, def), false, '撤走全部驻扎后新显形关闭');
  withOrg('oulu', 'yueying', 3);
  const y = SHAPES.find(s => s.org === 'yueying');
  S.cultists = [{ id: 'c1', output: 2, mood: '正常', org: 'xuanmen' }];
  assert.equal(shapeGateOpen(S, y), false, '驻扎在 xuanmen 不为 yueying 开门');
  S.cultists = [{ id: 'c2', output: 2, mood: '正常', org: 'yueying' }];
  assert.equal(shapeGateOpen(S, y), true, 'yueying 有驻扎即开');
});

test('S5 规格④：显形扣 FP、写档、可再购拦截', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  S.faith = SHAPE_BUY_COST;
  assert.equal(SH.buyShape('xuanmen'), true);
  assert.equal(S.faith, 0, '显形恰好耗尽 1500 FP');
  assert.equal(S.religion.shapes.xuanmen.lv, 1);
  assert.equal(S.religion.shapes.xuanmen.dormant, false);
  assert.equal(SH.buyShape('xuanmen'), false, '已显形不可重复购买');
  // 无驻扎线程（拍板⑤谓词）：余额再足也不卖
  withOrg('zhongtu', 'xuanmen', 3);
  S.cultists = [];
  S.faith = 99999;
  assert.equal(SH.buyShape('xuanmen'), false);
  assert.equal(S.faith, 99999, '未解锁不扣费');
});

test('S6 规格④：FP 不足不显形；精进逐级扣费、5 级封顶', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  S.faith = SHAPE_BUY_COST - 1;
  assert.equal(SH.buyShape('xuanmen'), false, '差 1 FP 不卖');
  assert.ok(!S.religion.shapes || !S.religion.shapes.xuanmen, '失败购买不留残档');
  S.faith = SHAPE_BUY_COST + shapeUpgradeCost(1);
  SH.buyShape('xuanmen');
  assert.equal(S.faith, shapeUpgradeCost(1));
  assert.equal(SH.upgradeShape('xuanmen'), true);
  assert.equal(S.religion.shapes.xuanmen.lv, 2);
  assert.equal(S.faith, 0);
  S.faith = 1e9;
  SH.upgradeShape('xuanmen'); SH.upgradeShape('xuanmen'); SH.upgradeShape('xuanmen');
  assert.equal(S.religion.shapes.xuanmen.lv, SHAPE_MAX_LV, '封顶 5 级');
  const f = S.faith;
  assert.equal(SH.upgradeShape('xuanmen'), false, '满级拒绝精进');
  assert.equal(S.faith, f, '满级不扣费');
});

test('S7 存活维持：逐帧直扣；断供→隐没（效果暂停不死亡）；恢复→自动显形', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  S.faith = SHAPE_BUY_COST;
  SH.buyShape('xuanmen');
  S.faith = 1; // 备足维持燃料（显形把 1500 花完，这里补 1 FP 观察 0.5s 维持）
  const f0 = S.faith;
  SH.tickShapes(0.5);
  assert.ok(Math.abs(S.faith - (f0 - 0.01)) < 1e-9, '0.5s × 0.02 FP/s = 0.01 FP');
  S.faith = 0.005; // 不够下一帧
  SH.tickShapes(0.5);
  assert.equal(S.religion.shapes.xuanmen.dormant, true, '断供即隐没');
  assert.ok(S.religion.shapes.xuanmen, '隐没不删档（对比异兽饿死）');
  S.faith = 1;
  SH.tickShapes(0.5);
  assert.equal(S.religion.shapes.xuanmen.dormant, false, 'FP 恢复够扣自动显形');
});

test('S8 机制分派：六组织各出各的参数包；隐没/无组织回落基础游走', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  S.faith = 1e6; SH.buyShape('xuanmen');
  let plan = shapeMoodPlan(S);
  assert.equal(plan.kind, 'drift');
  assert.ok(plan.chance > 0.1, '拂泽：重掷概率抬升');
  // 隐没 → 回落默认
  S.religion.shapes.xuanmen.dormant = true;
  plan = shapeMoodPlan(S);
  assert.equal(plan.kind, 'none', '隐没=无效果（规格：断供效果暂停）');
  assert.equal(plan.chance, 0.1, '回落基础 10%');
  // 六组织各自分派（战线归属：riyue/tianqi 中土、tianqi 欧陆、西线两组织西线）
  const wants = { riyue: ['zhongtu', 'ratchet'], tianqi: ['oulu', 'memory'], yueying: ['oulu', 'sync'], shangjin: ['west', 'hunt'], guxing: ['west', 'floor'] };
  for (const [org, [line, kind]] of Object.entries(wants)) {
    const def = SHAPES.find(s => s.org === org);
    assert.equal(def.line, line, `${org} 战线归属检查`);
    withOrg(line, org, FAITH_LINES.find(l => l.id === line).relics.length);
    S.faith = 1e6;
    SH.buyShape(org);
    assert.equal(shapeMoodPlan(S).kind, kind, `${FAITH_ORGS[org].name} → ${kind}`);
  }
});

test('S9 机制细节：ratchet 单调不坠 / sync 同拍 / floor 托底池 / hunt 专猎低迷', () => {
  withOrg('zhongtu', 'riyue', 3);
  S.faith = 1e6; SH.buyShape('riyue');
  let plan = shapeMoodPlan(S);
  assert.ok(plan.ratchet, '晷轮带单调标记');
  for (const m of plan.pool) assert.ok((MOOD_RANK[m] || 0) > MOOD_RANK['阻塞'], '晷轮池不含下坠向');
  withOrg('oulu', 'yueying', 3);
  S.faith = 1e6; SH.buyShape('yueying');
  plan = shapeMoodPlan(S);
  assert.equal(plan.kind, 'sync');
  assert.ok(plan.chance >= 0.1, '信条同拍判定概率不低于基础');
  withOrg('west', 'guxing', 3);
  S.faith = 1e6; SH.buyShape('guxing');
  plan = shapeMoodPlan(S);
  assert.ok(plan.floor, '约印带托底标记');
  assert.deepEqual([...plan.floorPool].sort(), ['超频', '高效'].sort(), '约印游走池=高效/超频（托底双雄）');
  withOrg('west', 'shangjin', 3);
  S.faith = 1e6; SH.buyShape('shangjin');
  plan = shapeMoodPlan(S);
  assert.ok(plan.huntLow && plan.huntLow > plan.chance, '猎手之眼对低迷线程判定概率更高');
});

test('S10 渲染：未解锁「??？」图标正常；可显形/在册/隐没三态卡面', () => {
  withOrg('zhongtu', 'xuanmen', 2);
  const cards = [];
  const fake = {
    childElementCount: 0,
    set innerHTML(v) { cards.length = 0; cards.push(v); this._html = v; },
    get innerHTML() { return this._html || ''; },
    querySelectorAll: () => [],
  };
  S.cultists = []; // 拍板⑤：无驻扎=锁定
  SH.renderShapeGrid(fake, S);
  assert.ok(/<div class="icon">🍃<\/div>/.test(cards[0]), '锁定卡图标正常显示');
  assert.ok(cards[0].includes('<div class="n">???</div>'), '锁定卡名称为 ???');
  assert.ok(!cards[0].includes('拂泽'), '无驻扎不剧透异形名');
  assert.ok(cards[0].includes('派驻线程后可显形'), '锁定卡给出口径提示');
  S.cultists = [{ id: 'duty-xuanmen', output: 2, mood: '正常', org: 'xuanmen' }];
  SH.renderShapeGrid(fake, S);
  assert.ok(cards[0].includes('拂泽'), '补全后显示真名');
  assert.ok(cards[0].includes('data-shape-buy="xuanmen"'), '出现显形按钮');
  assert.ok(cards[0].includes('1.50K'), '按钮含价格（fmt 紧凑格式）');
  S.faith = SHAPE_BUY_COST;
  SH.buyShape('xuanmen');
  S.religion.shapes.xuanmen.dormant = true;
  SH.renderShapeGrid(fake, S);
  assert.ok(cards[0].includes('data-shape-owned="xuanmen"'), '在册卡');
  assert.ok(cards[0].includes('隐没'), '隐没徽章可见');
  assert.ok(cards[0].includes('data-shape-upg="xuanmen"'), '隐没仍可精进（续 FP 前提下）');
});

test('S11 接线源码级： Religions tick / frameSystems 快刷 / index.html 容器 / tab 门控三处同放宽', () => {
  const rel = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
  assert.ok(rel.includes("import { tickShapes } from './shapes.js'"), 'religions 引入 tickShapes');
  const tickPos = rel.indexOf('tickShapes(dt)');
  const chronPos = rel.indexOf('stepChronicle(dt)');
  assert.ok(tickPos > chronPos, '异形维持挂在编年史节拍之后（同在线时间口径）');
  const frame = readFileSync(new URL('../src/systems/frameSystems.js', import.meta.url), 'utf8');
  assert.ok(frame.includes("renderShapeGrid(document_.getElementById('shape-grid'))"), '1s 快刷渲染异形分区');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="shape-grid"'), 'tab-pets 内有异形容器');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes('petsModuleUnlocked(S) || shapesUnlocked(S)'), 'tab 三态谓词放宽（异形例外）');
  const router = readFileSync(new URL('../src/ui/tabRouter.js', import.meta.url), 'utf8');
  assert.ok(router.includes('petsModuleUnlocked(S) || shapesUnlocked(S)'), '程序化切换同口径放行');
  const wages = readFileSync(new URL('../src/modules/wages.js', import.meta.url), 'utf8');
  assert.ok(wages.includes("from '../data/shapes.js'"), 'wages 引入异形心境参数包');
  assert.ok(!wages.includes("const moods = ['超频', '优化', '高效', '正常']"), '心境池已收口到 data/shapes.js（不再内联）');
  const schema = readFileSync(new URL('../src/core/stateSchema.js', import.meta.url), 'utf8');
  assert.ok(schema.includes("'religion'"), 'religion 在 CROSS_RUN_KEYS（异形随 religion 跨晋升保留）');
});

test('S12 心境作用点：economy 产出式读 c.mood（异形改 mood 即改产出，间接生效；v4.4.0 走 moodMultFor）', () => {
  const eco = readFileSync(new URL('../src/modules/economy.js', import.meta.url), 'utf8');
  assert.ok(/moodMultFor\(c, st\)/.test(eco), '产出乘区包含线程心境（moodMultFor：宗教线程全表/普通线程拉平）');
});
