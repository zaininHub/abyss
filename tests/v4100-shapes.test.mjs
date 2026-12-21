// v5.x 异形：并入异兽体系（组织解锁显形 / 固定加成 / 与异兽共享口粮）。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const {
  SHAPES, SHAPE_BONUS, shapeGateOpen, shapesUnlocked, shapeActive,
  shapeGlobalMult, shapeRpMult, shapeCapMult, shapeFaithMult, shapeDmMult, shapeOfflineMult,
  shapeBonusPct,
} = await import('../src/data/shapes.js');
const { BUILDINGS } = await import('../src/data/faithBuildings.js');
const { HUNGER_MAX } = await import('../src/data/pets.js');
const SH = await import('../src/modules/shapes.js');
const { FAITH_ORGS, FAITH_LINES } = await import('../src/data/faithCampaigns.js');
const { readFileSync } = await import('fs');

function base() {
  Object.assign(S, defaultState());
}

function withOrg(lineId, orgId, pages = 0) {
  base();
  S.religion.chron = { migrated: true, lines: { [lineId]: { days: 10, pages, nextAt: 0, org: orgId, steps: {}, eraState: 'active', gateMet: true } } };
  if (!S.religion.buildings) S.religion.buildings = {};
  const bDef = BUILDINGS.find(b => b.org === orgId);
  if (bDef) S.religion.buildings[bDef.id] = { lv: 3, startedAt: null, startLv: 2 };
  S.cultists = [{ id: 'duty-' + orgId, output: 2, mood: '正常', org: orgId }];
}

test('S1 数据形状：六组织各一异形，保留主题且确定加成键唯一', () => {
  assert.equal(SHAPES.length, 6);
  const byOrg = Object.fromEntries(SHAPES.map(s => [s.org, s]));
  assert.deepEqual(Object.keys(byOrg).sort(), ['guxing', 'riyue', 'shangjin', 'tianqi', 'xuanmen', 'yueying']);
  const keys = SHAPES.map(s => s.bonus.key).sort();
  assert.deepEqual(keys, ['cap', 'dm', 'faith', 'global', 'offline', 'rp'], '六体六条确定效果，互不重复');
  for (const s of SHAPES) {
    assert.ok(s.icon && s.name, `${s.org} 异形必须有图标/名字`);
    assert.equal(s.story, undefined, `${s.org} 异形不再携带剧情/说明文案`);
    assert.ok(s.bonus && s.bonus.value > 0 && s.bonus.label, `${s.org} 必须有固定加成参数`);
    assert.equal(s.bonus.perLv, undefined, '不再保留按级成长参数');
    assert.equal(s.kind, undefined, '旧心境机制字段已移除');
    assert.ok(FAITH_ORGS[s.org], `${s.org} 必须是已登记组织`);
    assert.ok(FAITH_LINES.find(l => l.id === s.line), `${s.line} 必须是已登记战线`);
  }
  assert.equal(byOrg.xuanmen.name, '拂泽');
  assert.equal(byOrg.riyue.name, '晷轮');
  assert.equal(byOrg.tianqi.name, '圣库');
  assert.equal(byOrg.yueying.name, '信条');
  assert.equal(byOrg.shangjin.name, '猎手之眼');
  assert.equal(byOrg.guxing.name, '约印');
  assert.deepEqual(Object.keys(SHAPE_BONUS).sort(), ['guxing', 'riyue', 'shangjin', 'tianqi', 'xuanmen', 'yueying']);
});

test('S2 旧 FP 显形/精进/维持接口已移除', () => {
  assert.equal(typeof SH.buyShape, 'undefined', '不再有购买显形');
  assert.equal(typeof SH.upgradeShape, 'undefined', '不再有 FP 精进');
  const dataSrc = readFileSync(new URL('../src/data/shapes.js', import.meta.url), 'utf8');
  const modSrc = readFileSync(new URL('../src/modules/shapes.js', import.meta.url), 'utf8');
  assert.ok(!/SHAPE_BUY_COST|SHAPE_MAX_LV|shapeUpgradeCost|shapeUpkeepPerSec/.test(dataSrc), '数据层不再保留 FP 价格/维持');
  assert.ok(!/st\.faith|spendRes|buyRes/.test(modSrc), '运行层不再扣 FP');
});

test('S3 模块解锁：组织归槽即开，誓约/脏数据不算', () => {
  base();
  assert.equal(shapesUnlocked(S), false, '无 chron 不解锁');
  S.religion.chron = { lines: {} };
  assert.equal(shapesUnlocked(S), false);
  S.religion.chron.lines.zhongtu = { org: 'xuanmen' };
  assert.equal(shapesUnlocked(S), true, '玄门归槽即解锁');
  base();
  S.religion.chron = { lines: { zhongtu: { org: 'tianqi' } } };
  assert.equal(shapesUnlocked(S), false, '组织 id 与战线归属不一致不算解锁');
  base();
  S.religion.oath = { history: [{ q: 'sun' }] };
  assert.equal(shapesUnlocked(S), false, '仅誓约不解锁');
});

test('S4 自动显形谓词：发源地建成 + 对应组织有驻扎线程', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  const def = SHAPES.find(s => s.org === 'xuanmen');
  assert.equal(shapeGateOpen(S, def), true);
  S.cultists = [];
  assert.equal(shapeGateOpen(S, def), false, '撤走全部驻扎后不可显形');
  withOrg('oulu', 'yueying', 3);
  const y = SHAPES.find(s => s.org === 'yueying');
  S.cultists = [{ id: 'c1', output: 2, mood: '正常', org: 'xuanmen' }];
  assert.equal(shapeGateOpen(S, y), false, '他组织驻扎不为 yueying 开门');
  S.cultists = [{ id: 'c2', output: 2, mood: '正常', org: 'yueying' }];
  assert.equal(shapeGateOpen(S, y), true);
});

test('S5 随组织解锁自动显形：不扣 FP、不建购买记录也立即生效，tick 后记录口粮', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  const def = SHAPES.find(s => s.org === 'xuanmen');
  S.faith = 123;
  assert.equal(shapeActive(S, def), true, '解锁即显形（无需购买/记录）');
  const g0 = shapeGlobalMult(S);
  assert.ok(g0 > 1, '解锁即提供全局加成');
  SH.tickShapes(1);
  assert.equal(S.faith, 123, '不再消耗 FP');
  assert.ok(S.religion.shapes.xuanmen, 'tick 后自动落一条口粮记录');
  assert.equal(S.religion.shapes.xuanmen.dormant, false);
  assert.equal(shapeGlobalMult(S), g0, '记录不改变已生效加成');
  assert.equal(SH.tickShapes(0), undefined, 'dt<=0 直接跳过');
});

test('S6 固定加成：不再跟随最高异兽等级', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  const def = SHAPES.find(s => s.org === 'xuanmen');
  assert.ok(Math.abs(shapeGlobalMult(S) - 1.025) < 1e-12, '拂泽：固定全局 +2.5%');
  assert.ok(Math.abs(shapeBonusPct(def) - 2.5) < 1e-9, '卡面百分比同源');
  S.pets = { a: { level: 3 }, b: { level: 12 }, c: { level: 7 } };
  assert.ok(Math.abs(shapeGlobalMult(S) - 1.025) < 1e-12, '异兽等级变化不改变异形加成');
  // 六个确定乘区各归其位
  const map = {
    xuanmen: ['zhongtu', shapeGlobalMult],
    riyue: ['zhongtu', shapeRpMult],
    tianqi: ['oulu', shapeCapMult],
    yueying: ['oulu', shapeFaithMult],
    shangjin: ['west', shapeDmMult],
    guxing: ['west', shapeOfflineMult],
  };
  for (const [org, [line, fn]] of Object.entries(map)) {
    withOrg(line, org, 3);
    S.pets = { a: { level: 5 } };
    assert.ok(fn(S) > 1, `${org} 对应乘区生效`);
    const others = [shapeGlobalMult, shapeRpMult, shapeCapMult, shapeFaithMult, shapeDmMult, shapeOfflineMult].filter(f => f !== fn);
    for (const ofn of others) assert.equal(ofn(S), 1, `${org} 不应触发其他乘区`);
  }
});

test('S7 口粮共享：吃 S.petFood，断粮果腹归零休眠并暂停加成，补粮恢复且不死亡', () => {
  withOrg('zhongtu', 'xuanmen', 3);
  const def = SHAPES.find(s => s.org === 'xuanmen');
  S.petFood = 0;
  SH.tickShapes(300); // 0.4 × 300s > 100
  const rec = S.religion.shapes.xuanmen;
  assert.equal(rec.hunger, 0);
  assert.equal(rec.dormant, true, '口粮耗尽 → 休眠');
  assert.equal(shapeActive(S, def), false, '休眠时加成暂停');
  assert.equal(shapeGlobalMult(S), 1);
  assert.ok(rec, '休眠不删记录（对比异兽饿死）');
  S.petFood = 25; // 一口吃饱正好 25 粮
  SH.tickShapes(1);
  assert.equal(S.petFood, 0, '共享粮仓扣粮');
  assert.equal(rec.hunger, HUNGER_MAX, '一口吃饱回满');
  assert.equal(rec.dormant, false, '补粮自动恢复');
  assert.ok(shapeGlobalMult(S) > 1, '恢复后加成立即回归');
  // 果腹未到阈值不进食、只缓慢下降
  SH.tickShapes(10);
  assert.ok(rec.hunger < HUNGER_MAX && rec.hunger > 0);
  assert.equal(S.petFood, 0);
});

test('S8 异形不再改写心境：wages 只使用基础游走池', () => {
  const wages = readFileSync(new URL('../src/modules/wages.js', import.meta.url), 'utf8');
  assert.ok(wages.includes("import { MOOD_POOL } from '../data/shapes.js'"));
  assert.ok(!wages.includes('shapeMoodPlan'), '不再读取异形心境参数包');
  assert.ok(!/shapeMoodPlan\s*\(/.test(wages));
  const dataSrc = readFileSync(new URL('../src/data/shapes.js', import.meta.url), 'utf8');
  assert.ok(!dataSrc.includes('shapeMoodPlan'), '数据层不再提供心境改写计划');
});

test('S9 产出接线：全局/RP/离线/DM/上限/信仰乘区都接入异形效果', () => {
  const eco = readFileSync(new URL('../src/modules/economy.js', import.meta.url), 'utf8');
  for (const token of ['shapeGlobalMult(st)', 'shapeRpMult(st)', 'shapeOfflineMult(st)', 'shapeDmMult(st)', 'shapeCapMult(st)']) {
    assert.ok(eco.includes(token), `economy 接入 ${token}`);
  }
  const rel = readFileSync(new URL('../src/data/religions.js', import.meta.url), 'utf8');
  assert.ok(rel.includes('shapeFaithMult(S)'), 'templeFaithPerSec 接入信仰乘区');
});

test('S10 渲染：未显形异形置底类目；已显形卡片用异兽同款 UI 且只显示固定加成', () => {
  withOrg('zhongtu', 'xuanmen', 2);
  const cards = [];
  const fake = {
    childElementCount: 0,
    set innerHTML(v) { cards.length = 0; cards.push(v); this._html = v; },
    get innerHTML() { return this._html || ''; },
    querySelectorAll: () => [],
  };
  S.cultists = [];
  SH.renderShapeGrid(fake, S);
  assert.ok(cards[0].includes('data-shape-locked="xuanmen"'), '未显形时在底部类目展示锁定卡');
  assert.ok(cards[0].includes('padding-top:8px">异形</div>'), '底部保留「异形」类目标题');
  S.cultists = [{ id: 'duty-xuanmen', output: 2, mood: '正常', org: 'xuanmen' }];
  S.pets = { a: { level: 8 } };
  SH.renderShapeGrid(fake, S);
  assert.ok(!cards[0].includes('data-shape-locked="xuanmen"'), '显形后从底部锁定类目移除');
  const html = SH.shapeCardHtml(SHAPES.find(s => s.org === 'xuanmen'), null);
  assert.ok(html.includes('拂泽'), '解锁后显示真名');
  assert.ok(html.includes('data-shape-owned="xuanmen"'), '自动显形卡（在册态）');
  assert.ok(html.includes('pet-card') && html.includes('pet-fx') && html.includes('pet-bar food'), '复用异兽卡片标准 UI');
  assert.ok(!html.includes('Lv 8') && !html.includes('等级跟随'), '不再显示最高异兽等级');
  assert.ok(html.includes('全局产出 +2.5'), '只显示固定加成数值');
  assert.ok(!html.includes('每级'), '不再显示每级成长规则');
  assert.ok(html.includes('果腹 100%'), '显示口粮状态');
  assert.ok(!html.includes('日轮不落') && !html.includes('组织兴盛时自动显形'), '不再显示类似剧情文案');
  assert.ok(!html.includes('data-shape-buy'), '不出现购买按钮');
  assert.ok(!html.includes('data-shape-upg'), '不出现精进按钮');
  assert.ok(!html.includes('FP'), '不再展示 FP 价格/维持');
  assert.ok(!html.includes('自动显形中'), '不再显示自动显形状态');
  const dormantHtml = SH.shapeCardHtml(SHAPES.find(s => s.org === 'xuanmen'), { hunger: 0, dormant: true });
  assert.ok(dormantHtml.includes('休战'), '休眠徽章可见');
  assert.ok(dormantHtml.includes('data-shape-owned="xuanmen"'), '休眠仍保留卡面');
  const pets = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(pets.includes("import { ownedShapeDefs, shapeCardHtml, ensureShapes } from './shapes.js'") && pets.includes('html += shapeCards'), '已显形异形并入异兽网格展示');
});

test('S11 接线源码级：religions tick / frameSystems 快刷 / index.html 容器 / tab 门控同放宽', () => {
  const rel = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
  assert.ok(rel.includes("import { tickShapes } from './shapes.js'"));
  const tickPos = rel.indexOf('tickShapes(dt)');
  const chronPos = rel.indexOf('stepChronicle(dt)');
  assert.ok(tickPos > chronPos, '异形口粮挂在编年史节拍之后');
  const frame = readFileSync(new URL('../src/systems/frameSystems.js', import.meta.url), 'utf8');
  assert.ok(frame.includes("renderShapeGrid(document_.getElementById('shape-grid'))"));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="shape-grid"'));
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes('petsModuleUnlocked(S) || shapesUnlocked(S)'));
  const router = readFileSync(new URL('../src/ui/tabRouter.js', import.meta.url), 'utf8');
  assert.ok(router.includes('petsModuleUnlocked(S) || shapesUnlocked(S)'));
  const schema = readFileSync(new URL('../src/core/stateSchema.js', import.meta.url), 'utf8');
  assert.ok(schema.includes("'religion'"));
});
