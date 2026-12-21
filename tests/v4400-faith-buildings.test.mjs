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
  relicDiscount, chipMult, recruitPilgrim, advanceStep, buyRelicPage,
  feedChips, stepRivalry, duelRivalry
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

test('B4 feedChips：每 4 点忠诚度 → 筹码按组织倍率入账', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1); // v4.6.66：听雪廊 lv1 chipsPerLv=1 → chipMult 1.1
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0, loyalty: 100 };
  assert.equal(feedChips('xuanmen').ok, true);
  assert.equal(S.religion.orgs.xuanmen.loyalty, 60);
  assert.ok(Math.abs(chipsOf('xuanmen') - 11) < 1e-9, '0 级堂口 + 建筑 1 点 → 40÷4×1.1');
  S.religion.orgs.xuanmen.lv = 1; // chipMult 1+0.25+0.1
  S.religion.orgs.xuanmen.loyalty = 100;
  feedChips('xuanmen');
  assert.ok(Math.abs(chipsOf('xuanmen') - (11 + 13.5)) < 1e-9, '一级 40÷4×1.35=13.5');
});

test('B5 stepRivalry：ch6 前不动；差值累计+衰减；过阈值仍需手动发起对决', () => {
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
  stepRivalry(SEC_PER_DAY); // 只累计，不自动开打
  assert.equal((S.religion.orgs.xuanmen || {}).wins || 0, 0, '过阈值不会自动对决');
  assert.equal((S.religion.orgs.riyue || {}).wins || 0, 0, '过阈值不会自动对决');
  const xuanBefore = S.cultists.filter(c => c.org === 'xuanmen').length;
  const riyueBefore = S.cultists.filter(c => c.org === 'riyue').length;
  const res = duelRivalry('zhongtu');
  assert.equal(res.ok, true, res.reason || '');
  assert.ok(S.religion.rivalry.zhongtu.duel, '发起后进入拔河阶段');
  S.religion.duty.days += RIVALRY.duelDays;
  stepRivalry(SEC_PER_DAY);
  const xu = S.religion.orgs.xuanmen || {}, ri = S.religion.orgs.riyue || {};
  assert.equal((xu.wins || 0) + (ri.wins || 0), 1, '必出一场胜者');
  assert.equal(S.cultists.filter(c => c.org === 'riyue').length, riyueBefore, '败方朝圣者保留');
  assert.equal(S.cultists.filter(c => c.org === 'xuanmen').length, xuanBefore, '胜方朝圣者保留');
  const coolOrg = (S.religion.orgs.xuanmen._coolUntil !== undefined) || (S.religion.orgs.riyue._coolUntil !== undefined);
  assert.ok(coolOrg, '败方组织进冷静期');
  assert.ok(Math.abs((S.religion.rivalry.zhongtu || {}).diff || 0) < 300, '对决后清零');
  assert.ok(S.religion.chron.feed.some(f => f.txt.includes('对决')), '对决播报');
});

test('B5b 手动对决组合：烧筹码/冷却/不逐出线程', () => {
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
  const before = S.religion.duty.days;
  const cultBefore = S.cultists.slice();
  const res = duelRivalry('zhongtu');
  assert.equal(res.ok, true, res.reason || '');
  const r = S.religion.rivalry.zhongtu;
  assert.ok(r.duel, '发起后进入拔河阶段');
  S.religion.duty.days += RIVALRY.duelDays;
  stepRivalry(SEC_PER_DAY);
  assert.equal(r.duel, null, '拔河结束后进入结算');
  // ③ 冷却写入：coolUntil = 对决时 duty.days + RIVALRY.coolDays
  assert.equal(r.coolUntil, before + RIVALRY.duelDays + RIVALRY.coolDays, `拔河 ${RIVALRY.duelDays} 天后写 ${RIVALRY.coolDays} 游戏天冷却`);
  assert.equal(r.diff, 0, '对决后 diff 清零');
  // 冷却期内不能再次发起
  S.religion.rivalry.zhongtu.diff = 599;
  const winsBefore = (S.religion.orgs.xuanmen.wins || 0) + (S.religion.orgs.riyue.wins || 0);
  const blocked = duelRivalry('zhongtu');
  assert.equal(blocked.ok, false, '冷却期内不二次对决');
  assert.match(blocked.reason, /冷静期/);
  assert.equal((S.religion.orgs.xuanmen.wins || 0) + (S.religion.orgs.riyue.wins || 0), winsBefore);
  // ② 对战果：胜方获得筹码、败方损失筹码，并记录最近结果直到冷静期结束
  const winnerId = r.lastResult.winner;
  const winOrg = winnerId === 'xuanmen' ? S.religion.orgs.xuanmen : S.religion.orgs.riyue;
  const loseOrg = winnerId === 'xuanmen' ? S.religion.orgs.riyue : S.religion.orgs.xuanmen;
  assert.ok((winOrg.chips || 0) > 100, `胜方应获得筹码，实际 ${winOrg.chips}`);
  assert.ok((loseOrg.chips || 0) < 100, `败方应损失筹码，实际 ${loseOrg.chips}`);
  assert.ok(r.lastResult && r.lastResult.winner === winnerId, '保存最近一场对决结果');
  assert.ok(r.lastResult.winDelta > 0 && r.lastResult.lossDelta > 0, '结果记录资源增减量');
  assert.equal(r.lastResult.until, r.coolUntil, '结果保留到冷静期结束');
  assert.equal(S.cultists.length, cultBefore.length, '对决不逐出任何线程');
  assert.ok(cultBefore.every(c => S.cultists.includes(c)), '原有线程对象全部保留');
});

test('B6 advanceStep 只消耗 FP（stepCost 放大）且不再发 EP', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1);
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 2 };
  const chron = ensureChron();
  S.faith = 20000;
  S.ep = 0;
  const r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(S.faith, 15000, 's1 = stepCost(500) = 5000 FP');
  assert.equal(S.ep, 0, '无 EP 奖励');
  assert.ok(!chron.feed.some(f => f.txt.includes('对决声势')), 'feed 不再注记 EP 加成');
});

test('B7 buyRelicPage 应用寻访折扣', () => {
  fresh(6);
  establishLine();
  buildUp('xuelang', 1);
  S.religion.orgs.xuanmen = { lv: 3, startedAt: null, chips: 0, wins: 0, epBonus: 0 }; // 折扣 15% 封顶
  S.religion.duty.days = 999;
  S.religion.chron.lines.zhongtu.pages = 0;
  S.religion.chron.lines.zhongtu.nextAt = 999; // 首拍也需游戏天：days 999 已到点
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
