// v4.4.0 P3：发源地建筑 + 组织发展 + 线内对抗（设计稿 §3/§5/§6）
// A 组：纯数据契约（零副作用）；B 组：机制流程（stub 环境）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── stub 环境（先于任何 src import） ──
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const { BUILDINGS, CORE_BUILDINGS, buildingCost, buildingDays, orgsOfLine, lineByOrg, ORG_UPG, RIVALRY } =
  await import('../src/data/faithBuildings.js');
const {
  ensureChron, ensureBuildings, buyBuilding, stepBuildings, upgradeOrg,
  unityOf, powerOf, chipsOf, orgLive, orgSlots, orgEfficiency,
  relicDiscount, chipMult, lineEpBonus, recruitPilgrim, advanceStep, buyRelicPage,
  feedChips, stepRivalry
 } =
  await import('../src/modules/faithChronicle.js');
const { ledgerFlush } = await import('../src/core/flowEngine.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const state = await import('../src/state.js');
const { S } = state;

// ── 测试夹具 ──
function fresh(chapter = 6) {
  const st = state.defaultState();
  for (const k of Object.keys(st)) S[k] = st[k];
  S.chapter = String(chapter);
  S.religion.unlocked = true;
  ledgerFlush();
  return S;
}
function establishLine(lineId = 'zhongtu', orgId = 'xuanmen') {
  const chron = ensureChron();
  chron.lines[lineId] = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'pending', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: orgId
  };
  return chron;
}
function mkC(id, output, extra = {}) {
  return { id, name: `线程·${id}`, output, mood: '正常', ...extra };
}
function buildUp(id = 'xuelang', lv = 1) {
  // 直接盖楼到完成态（跳过工期），用于升级/驻扎类夹具
  S.religion.buildings[id] = { lv, startedAt: null };
  return S.religion.buildings[id];
}

// ── A 组：数据契约 ──
test('A1 BUILDINGS 表契约：6 座 / 每线 2 座 / 属性点齐备 / 工期表', () => {
  assert.equal(BUILDINGS.length, 6);
  for (const line of ['zhongtu', 'oulu', 'west']) {
    assert.equal(orgsOfLine(line).length, 2, `${line} 应有 2 座发源地`);
    assert.equal(buildingDays(line), { zhongtu: 3, oulu: 5, west: 8 }[line], `${line} 工期`);
  }
  for (const b of BUILDINGS) {
    assert.ok(b.id && b.name && b.icon && b.desc, `${b.id} 字段齐备`);
    assert.ok(b.base > 0 && b.growth > 1 && b.maxLv === 10, `${b.id} 造价曲线`);
    assert.ok(b.unityPerLv >= 1 && b.chipsPerLv >= 1, `${b.id} 属性点`);
    assert.equal(lineByOrg(b.org), b.line, `${b.org} 反查一致`);
  }
  assert.equal(ORG_UPG.length, 3);
  assert.deepEqual(ORG_UPG.map(u => u.needDuty), [3, 6, 9], '驻扎门槛 3/6/9（≤槽位 3/6/9，升级链无死锁）');
  assert.deepEqual(ORG_UPG.map(u => u.days), [5, 8, 12], '工期 5/8/12');
  assert.equal(RIVALRY.winEpMult, 0.20, '胜方拍点 +20%');
  assert.equal(RIVALRY.threshold, 300); // v4.6.28 review：自然首场 3~5h
});

test('A2 buildingCost 曲线：听雪廊 2000×1.75^级（v4.6.28 包 A 放宽）', () => {
  const def = BUILDINGS.find(b => b.id === 'xuelang');
  assert.equal(buildingCost(def, 1), 2000);
  assert.equal(buildingCost(def, 2), Math.round(2000 * 1.75));
  assert.equal(buildingCost(def, 3), Math.round(2000 * 1.75 * 1.75));
});

// ── B 组：机制流程 ──
test('B1 buyBuilding：开工扣 FP + startedAt 落账；线未显形拒；余额不足拒', () => {
  fresh(1);
  ensureChron(); // ch1：无任何线显现
  let r = buyBuilding('xuelang');
  assert.equal(r.ok, false, '战线未显现应拒');
  establishLine('zhongtu', 'xuanmen');
  S.faith = 999;
  r = buyBuilding('xuelang');
  assert.equal(r.ok, false, 'FP 不足应拒');
  S.faith = 50000;
  S.religion.duty.days = 999; // 建筑工期锚定全局驻扎时钟
  r = buyBuilding('xuelang');
  assert.equal(r.ok, true);
  assert.equal(S.faith, 50000 - 2000, '开工即付');
  const rec = S.religion.buildings.xuelang;
  assert.equal(rec.startedAt, 999, 'startedAt = duty.days');
  assert.equal(rec.startLv, 0);
  assert.equal(buyBuilding('xuelang').ok, false, '重复开工拒');
  assert.equal(orgLive('xuanmen'), false, '未完工不可驻扎');
});

test('B2 stepBuildings：中土 3 游戏天完工 + 落成播报 + orgLive 翻真', () => {
  fresh(6);
  establishLine();
  S.faith = 50000;
  assert.equal(buyBuilding('xuelang').ok, true); // startedAt = duty.days = 0
  S.religion.duty.days = 2; // 天数由 stepDuty 累计，此处手动推进
  stepBuildings(0);
  assert.equal(S.religion.buildings.xuelang.lv, 0, '2 天未完工');
  assert.equal(orgLive('xuanmen'), false);
  S.religion.duty.days = 3.1;
  stepBuildings(0);
  assert.equal(S.religion.buildings.xuelang.lv, 1, '3 天后完工');
  assert.equal(S.religion.buildings.xuelang.startedAt, null);
  assert.equal(orgLive('xuanmen'), true, '建造即解锁组织');
  assert.equal(unityOf('xuanmen'), 1 * 2, '团结度 = lv×unityPerLv');
  assert.ok(S.religion.chron.feed.some(f => f.txt.includes('落成')), '落成应播报斋志');
});

test('B3 upgradeOrg：驻扎门槛 + 工期完工 + 槽位/效率/折扣/筹码加成', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1);
  assert.ok(orgLive('xuanmen'));
  assert.equal(orgSlots('xuanmen'), 3, '0 级槽位 3');
  S.faith = 1e9; // v4.6.66：招募改 FP 消耗
  assert.equal(recruitPilgrim('xuanmen').ok, true, 'orgLive 后可招募');
  assert.equal(recruitPilgrim('xuanmen').ok, true);
  assert.equal(upgradeOrg('xuanmen').ok, false, '编制 <3 应拒');
  assert.equal(recruitPilgrim('xuanmen').ok, true);
  assert.equal(recruitPilgrim('xuanmen').ok, false, '超出槽位拒'); // 0 级槽位 3 已满
  assert.equal(upgradeOrg('xuanmen').ok, true, '编制 ≥3 可升级'); // startedAt = 0
  S.religion.duty.days = 5.1;
  stepBuildings(0);
  const o = S.religion.orgs.xuanmen;
  assert.equal(o.lv, 1, '一级完工');
  assert.equal(o.startedAt, null);
  assert.equal(orgSlots('xuanmen'), 6, '一级槽位 3+3');
  assert.equal(recruitPilgrim('xuanmen').ok, true, '扩殿后可续招');
  assert.equal(recruitPilgrim('xuanmen').ok, true);
  assert.ok(Math.abs(orgEfficiency('xuanmen') - 1.1) < 1e-9, '效率 +10%');
  assert.ok(Math.abs(relicDiscount('xuanmen') - 0.05) < 1e-9, '寻访折扣 5%');
  // v4.6.66：发源地建筑「对抗筹码」并入 chipMult（听雪廊 lv1 chipsPerLv=1 → +10%）
  assert.ok(Math.abs(chipMult('xuanmen') - 1.35) < 1e-9, '筹码 +25%（堂口）+10%（建筑）');
  assert.equal(upgradeOrg('xuanmen').ok, false, '二级需编制 6（现 5）');
});

test('B4 feedChips：投喂 40 忠诚度 → 筹码按组织倍率入账', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1); // v4.6.66：听雪廊 lv1 chipsPerLv=1 → chipMult 1.1
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0, loyalty: 100 };
  assert.equal(feedChips('xuanmen').ok, true);
  assert.equal(S.religion.orgs.xuanmen.loyalty, 60);
  assert.equal(chipsOf('xuanmen'), 44, '0 级堂口 + 建筑 1 点 → 40×1.1');
  S.religion.orgs.xuanmen.lv = 1; // chipMult 1+0.25+0.1
  S.religion.orgs.xuanmen.loyalty = 100;
  feedChips('xuanmen');
  assert.equal(chipsOf('xuanmen'), 44 + 54, '一级 40×1.35=54');
});

test('B5 stepRivalry：ch6 前不动；差值累计+衰减；过阈值对决裁决', () => {
  // ch6 前不动
  fresh(5);
  establishLine();
  stepRivalry(SEC_PER_DAY);
  assert.ok(!S.religion.rivalry.zhongtu, 'ch6 前不累计');
  // ch6 起：双组织不对称 → 累计 → 对决
  fresh(6);
  establishLine();
  buildUp('xuelang', 2); // xuanmen 压制
  buildUp('rigui', 1);
  S.faith = 1e9; // v4.6.66：招募改 FP 消耗
  for (let i = 0; i < 5; i++) recruitPilgrim('xuanmen');
  for (let i = 0; i < 5; i++) recruitPilgrim('riyue');
  const va = powerOf('xuanmen'), vb = powerOf('riyue');
  assert.ok(va > vb, '夹具不对称');
  stepRivalry(SEC_PER_DAY * 10); // 差值 (va-vb)×10=150 <300 不触发
  assert.ok((S.religion.rivalry.zhongtu.diff || 0) > 0, '差值累计中');
  assert.ok(Math.abs(S.religion.rivalry.zhongtu.diff) < 300, '未过阈值不对决');
  S.religion.rivalry.zhongtu.diff = 599; // 贴线
  stepRivalry(SEC_PER_DAY); // +15 -衰减 ≈ 309 ≥ 300 触发对决
  const xu = S.religion.orgs.xuanmen || {}, ri = S.religion.orgs.riyue || {};
  assert.equal((xu.wins || 0) + (ri.wins || 0), 1, '必出一场胜者');
  const totalEp = (xu.epBonus || 0) + (ri.epBonus || 0);
  assert.ok(totalEp > 0, '胜方拿拍点加成');
  const losersKicked = (S.cultists.filter(c => c.org === 'riyue').length < 5) || (S.cultists.filter(c => c.org === 'xuanmen').length < 5);
  assert.ok(losersKicked, '败方朝圣者被解散');
  const coolOrg = (S.religion.orgs.xuanmen._coolUntil !== undefined) || (S.religion.orgs.riyue._coolUntil !== undefined);
  assert.ok(coolOrg, '败方组织进冷静期');
  assert.ok(Math.abs((S.religion.rivalry.zhongtu || {}).diff || 0) < 300, '对决后清零');
  assert.ok(S.religion.chron.feed.some(f => f.txt.includes('对决')), '对决播报');
});

test('B5b 组合拳（v4.6.28 review）：烧筹码/冷却/空池没收/拍点封顶', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 2);
  buildUp('rigui', 1);
  S.ep = 1e9;
  for (let i = 0; i < 5; i++) recruitPilgrim('xuanmen'); // 只给 xuanmen 人——riyue 空池
  for (const o of ['xuanmen', 'riyue']) S.religion.orgs[o] = Object.assign({ lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0 }, S.religion.orgs[o]);
  S.religion.orgs.xuanmen.chips = 100;
  S.religion.orgs.riyue.chips = 100;
  S.religion.rivalry.zhongtu = { diff: 599 }; // rivalry 键由 stepRivalry 惰性建，直接贴线用整对象赋值
  stepRivalry(SEC_PER_DAY); // 触发对决（胜方大概率 xuanmen：va 20+ vs vb 4）
  const before = S.religion.duty.days;
  const r = S.religion.rivalry.zhongtu;
  // ③ 冷却写入：coolUntil = 对决时 duty.days + 10
  assert.equal(r.coolUntil, before + 10, '对决后写 10 游戏天冷却');
  // 冷却期内 diff 不累计：贴线也不触发第二场
  S.religion.rivalry.zhongtu.diff = 599;
  const winsBefore = (S.religion.orgs.xuanmen.wins || 0) + (S.religion.orgs.riyue.wins || 0);
  stepRivalry(SEC_PER_DAY * 5);
  assert.equal((S.religion.orgs.xuanmen.wins || 0) + (S.religion.orgs.riyue.wins || 0), winsBefore, '冷却期内不二次对决');
  const dAfter = Math.abs(S.religion.rivalry.zhongtu.diff || 0);
  assert.ok(dAfter > 0 && dAfter < 599, `冷却期 diff 只衰减不累计（599→衰减 ~5%/5 天），实际 ${dAfter}`);
  // ② 筹码消耗：胜方 ×0.75 = 75
  const chipsSum = (S.religion.orgs.xuanmen.chips || 0) + (S.religion.orgs.riyue.chips || 0);
  assert.ok(chipsSum < 200, `对决应烧筹码（双方各 25%），实际合计 ${chipsSum}`);
  // ① 封顶：lineEpBonus ≤ 0.6
  S.religion.orgs.xuanmen.epBonus = 5;
  S.religion.orgs.riyue.epBonus = 5;
  assert.equal(lineEpBonus('zhongtu'), 0.6, 'lineEpBonus 封顶 +60%');
  // ④ 空池没收：riyue 空池方 chips ×0.5（另一场：双方都无人）
  fresh(6);
  establishLine();
  buildUp('xuelang', 2);
  buildUp('rigui', 1);
  for (const o of ['xuanmen', 'riyue']) S.religion.orgs[o] = Object.assign({ lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0 }, S.religion.orgs[o]);
  S.religion.orgs.xuanmen.chips = 100;
  S.religion.orgs.riyue.chips = 100;
  S.religion.rivalry.zhongtu = { diff: 599 }; // rivalry 键由 stepRivalry 惰性建，直接贴线用整对象赋值
  stepRivalry(SEC_PER_DAY);
  const chipsSum2 = (S.religion.orgs.xuanmen.chips || 0) + (S.religion.orgs.riyue.chips || 0);
  assert.ok(chipsSum2 <= 175, `空池败方应没收 50%（100×0.75+100×0.5=125 最坏），实际 ${chipsSum2}`);
});

test('B6 lineEpBonus 与 advanceStep 联动：胜场 ×(1+20%)', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1);
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 2, epBonus: 0.4 };
  assert.ok(Math.abs(lineEpBonus('zhongtu') - 0.4) < 1e-9, 'lineEpBonus = Σ组织 epBonus');
  const chron = ensureChron();
  S.faith = 10000;
  S.ep = 0;
  const r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, r.reason || '');
  assert.ok(Math.abs(S.ep - 2000 * 1.4) < 1e-6, 's1 奖励 2800（含对决声势 +40%）');
  assert.ok(chron.feed.some(f => f.txt.includes('对决声势')), 'feed 注记');
});

test('B7 buyRelicPage 应用寻访折扣', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1);
  S.religion.orgs.xuanmen = { lv: 3, startedAt: null, chips: 0, wins: 0, epBonus: 0 }; // 折扣 15% 封顶
  S.religion.duty.days = 999;
  S.religion.chron.lines.zhongtu.pages = 0;
  S.faith = 10000;
  const r = buyRelicPage('zhongtu', 0);
  assert.equal(r.ok, true, r.reason || '');
  const pay = 300 * (1 - 0.15);
  assert.ok(Math.abs(S.faith - (10000 - pay)) < 1e-6, `折扣价 ${pay}`);
});

test('B8 ensureBuildings 幂等 + 老档兼容', () => {
  fresh(6);
  establishLine();
  ensureChron();
  assert.ok(S.religion.buildings && S.religion.orgs && S.religion.rivalry, '三账本齐备（S.religion 下）');
  assert.equal(BUILDINGS.length + CORE_BUILDINGS.length, Object.keys(S.religion.buildings).length, '组织发源地 + 共同香火全建档');
  S.religion.buildings.xuelang.lv = 4;
  ensureBuildings();
  assert.equal(S.religion.buildings.xuelang.lv, 4, '幂等不覆盖');
});
