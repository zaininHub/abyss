// v2.4 族升级数据层断言（v2.2 框架延续 + KG 模式改造）
// L1 静态基线（61 栋、非扩容级制红线 ≤20 恒真、扩容类 unlimited 豁免） / L2 动态硬顶（扩容类=Infinity、产出族≤16、其余===静态） /
// L3 数值红线「任一建筑任一级价格 ≤ 该级实际可达时刻 epStorageCap()」（PM §3.4 状态感知口径）
// v2.4：扩容族（组D）随 KG 无限化移除——familyUpgradeTiers 仅保留产出族；组D 建筑 capOf 恒为 Infinity
// 白名单终稿：产出族 = 组E 非锚点 3 座（coop_hall/eco_battery/eco_battery_2）；组B 整组不开放（crit 楼期望连乘实证）
// RP 消耗：产出族两档 v22-rp-recalb.py 反解（350k/900k，两档合计 ≤ 60%×终态结余 2.13M）
import assert from 'node:assert';

// ---- 最小 DOM stub（与 v21-buildings.test.mjs 同模式） ----
global.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add(){}, remove(){} } }), body: { classList: { add(){}, remove(){} } }, addEventListener(){} };
global.window = { addEventListener(){} };
global.performance = { now: () => Date.now() };
global.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const { S } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');
const { getAllBuildings, V21_BUILDINGS, capOf, familyOfBuilding, OUTPUT_FAMILY_IDS } = await import('../src/data/buildings.js');
const { epStorageCap, v21BuildingCost, unitCost } = await import('../src/modules/economy.js');
const { UPGRADES } = await import('../src/data/upgrades.js');

let pass = 0, fail = 0, red = [];
function t(name, fn) {
  try { fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; red.push(name); console.log('  ✗ ' + name + ' :: ' + e.message); }
}
function setCapState(cache, storage, dc, pool, dim, over, miles, storyline, familyUpgrades) {
  S.upgrades = { cache, storage };
  S.buildings = { datacenter: dc, quantum_pool: pool, dim_compressor: dim, overlimit_store: over };
  S.milesDone = {};
  for (let i = 0; i < miles; i++) S.milesDone['m' + i] = true;
  S.storyline = storyline || 'default';
  S.familyUpgrades = familyUpgrades || {};
}

console.log('[L1] 静态基线');
t('getAllBuildings() 恰好 35 栋且 ID 唯一（v5.0：删晋升奖励 7 + 薪资减免 2）', () => {
  const all = getAllBuildings();
  assert.equal(all.length, 35, `实际 ${all.length} 栋`);
  assert.equal(new Set(all.map(b => b.id)).size, 35, 'ID 必须唯一');
});
t('级制红线恒真：非扩容类静态 cap ≤ 20；unlimited 扩容类豁免（v2.4 KG 无限化）', () => {
  for (const b of getAllBuildings()) {
    if (b.unlimited) continue;
    const cap = b.cap ?? b.levels;
    assert.ok(cap >= 1 && cap <= 20, `${b.id} 静态 cap=${cap} 违反 ≤20 红线`);
  }
});
t('familyUpgradeTiers 配置完整：仅产出族（v2.4 扩容族移除）', () => {
  const F = BALANCE.familyUpgradeTiers;
  assert.ok(F && !F.D && F.output, 'v2.4 应只有 output 族（D 族随扩容类无限化移除）');
  assert.deepEqual(F.output.cats, ['B', 'E'], '产出族按架构口径 cats B+E（产出族范围歧义已回传组长裁定）');
  assert.equal(F.output.tiers.length, 2);
  for (const tr of F.output.tiers) {
    assert.ok(tr.rp > 0 && tr.addCap > 0 && tr.milestone >= 5 && tr.milestone <= 9, '档位字段非法');
  }
  assert.equal(F.output.hardCap, 16, '产出族硬顶 16');
});
t('校准回填值（反解脚本）：产出族 350k/900k（PM 终稿方向 350k/900k，白名单口径）', () => {
  const F = BALANCE.familyUpgradeTiers;
  assert.deepEqual(F.output.tiers.map(x => x.rp), [350000, 900000]);
  assert.deepEqual(F.output.tiers.map(x => x.milestone), [9, 9]);
});
t('产出族满档 +7（+3→+4）；扩容族档位随 v2.4 移除', () => {
  const F = BALANCE.familyUpgradeTiers;
  assert.equal(F.output.tiers.reduce((a, x) => a + x.addCap, 0), 7);
});
t('不做清单交集空：族升级仅产出白名单(1)；v5.0 删除节能电池后仅剩协作大厅', () => {
  const all = getAllBuildings();
  const inFam = all.filter(b => familyOfBuilding(b) !== null).map(b => b.id);
  const crossIds = ['order_pillar', 'abyss_anchor', 'faith_shrine'];
  for (const id of crossIds) assert.ok(!inFam.includes(id), `定向建筑 ${id} 不得入族`);
  assert.equal(inFam.length, 1, `白名单(1) 应共 1 栋，实际 ${inFam.length}`);
  assert.ok(!all.some(b => b.cat === 'D'), 'v3.4.5：效能建筑不得再有 cat D（存储与续航整组删除）');
  for (const cat of ['A', 'B', 'C', 'F', 'G', 'H', 'I']) {
    assert.ok(!all.some(b => b.cat === cat && familyOfBuilding(b)), `组${cat} 不得入族（组B 整组不开放为 PM 终稿）`);
  }
});

console.log('[L2] capOf 动态上限');
t('familyOfBuilding 映射：白名单 1 楼→output、排除集与其余组无映射（v5.0 删除节能电池）', () => {
  const find = id => getAllBuildings().find(x => x.id === id);
  for (const id of ['quantum_pool', 'dim_compressor', 'overlimit_store']) {
    assert.equal(find(id), undefined, `${id} 已随组D 删除`);
  }
  for (const id of OUTPUT_FAMILY_IDS) {
    assert.equal(familyOfBuilding(find(id)), 'output', `${id} 应属产出族白名单`);
  }
  assert.deepEqual([...OUTPUT_FAMILY_IDS].sort(), ['coop_hall'], '白名单终稿应恰为协作大厅 1 座');
  // 排除集（PM 终稿 + 组长批准）：乘算锚点 + 产出白名单外其余（B 分区 7 栋 v2.6.3 已删）
  for (const id of ['team_temple', 'super_team', 'order_pillar', 'abyss_anchor', 'faith_shrine', 'warmup_node', 'end_shrine', 'canteen']) {
    assert.equal(familyOfBuilding(find(id)), null, `排除集 ${id} 不得入产出族`);
  }
  for (const id of ['warmup_node', 'end_shrine', 'order_pillar', 'canteen']) {
    assert.equal(familyOfBuilding(find(id)), null, `${id} 不得入族`);
  }
});
t('无族升级态：非扩容建筑 capOf === 静态 cap；unlimited 扩容类 capOf = Infinity（v2.4）', () => {
  S.familyUpgrades = {}; S.buildings = {};
  for (const b of getAllBuildings()) {
    if (b.unlimited) { assert.equal(capOf(b, S), Infinity, `${b.id} unlimited 应返回 Infinity`); continue; }
    assert.equal(capOf(b, S), b.cap ?? b.levels, `${b.id} 默认 capOf 应等于静态 cap`);
  }
});
t('v3.4.5：建筑表内已无 unlimited 扩容类（仅剩 via:upgrade 的灵感蒸馏塔）', () => {
  const unlimited = getAllBuildings().filter(b => b.unlimited).map(b => b.id);
  assert.deepEqual(unlimited, ['rp_distill'], `实际 ${unlimited.join(',')}`);
  for (const b of getAllBuildings()) {
    if (b.unlimited) continue;
    assert.ok(Number.isFinite(capOf(b, { familyUpgrades: {} })), `${b.id} 上限应为有限值`);
  }
});
t('产出族 T1/T2：cap+3 → cap+7（以 coop_hall 5→8→12 为锚）', () => {
  const find = id => getAllBuildings().find(x => x.id === id);
  assert.equal(capOf(find('coop_hall'), { familyUpgrades: { output: 1 } }), 8);
  assert.equal(capOf(find('coop_hall'), { familyUpgrades: { output: 2 } }), 12);
});
t('产出族硬顶 16 恒真：白名单任意档数 capOf ≤ 16；超购档数封顶不额外加成', () => {
  const find = id => getAllBuildings().find(x => x.id === id);
  for (const id of OUTPUT_FAMILY_IDS) {
    const b = find(id);
    for (const n of [0, 1, 2, 3, 99]) {
      const c = capOf(b, { familyUpgrades: { output: n } });
      assert.ok(c <= 16, `${id} 档数 ${n} 时 capOf=${c} > 硬顶 16`);
    }
  }
  assert.equal(capOf(find('coop_hall'), { familyUpgrades: { output: 99 } }), 12, '超购档数应封在满档 +7');
});
t('乘数与概率堆叠保护（PM 终稿 + 组长批准，测试化）：排除集 8 id 任意档数 capOf 恒为静态 cap，不受族升级影响', () => {
  const find = id => getAllBuildings().find(x => x.id === id);
  // PM 终稿排除集（乘算锚点 + 组B/暴击楼 v2.6.3 已删）：任意档数 capOf 恒为静态 cap
  const anchors = [
    { id: 'team_temple' }, { id: 'super_team' },
    { id: 'order_pillar' }, { id: 'abyss_anchor' }, { id: 'faith_shrine' },
    { id: 'warmup_node' }, { id: 'end_shrine' }, { id: 'canteen' },
  ];
  for (const a of anchors) {
    const b = find(a.id);
    const cap = b.cap ?? b.levels;
    assert.ok(cap >= 1, `排除集 ${a.id} 静态 cap 应有效（基线前提）`);
    for (const n of [0, 1, 2, 3, 99]) {
      assert.equal(capOf(b, { familyUpgrades: { output: n, D: n } }), cap, `排除集 ${a.id} 档数 ${n} 时上限漂移`);
    }
  }
});
t('薪资减免建筑已全部删除：建筑表内不存在 fx.key===\'fuelMul\'（v5.0）', () => {
  const sources = getAllBuildings().filter(b => b.fx && b.fx.key === 'fuelMul');
  assert.equal(sources.length, 0, `仍有薪资减免建筑：${sources.map(b => b.id).join(',')}`);
});
t('unlimited 项无硬顶：灵感蒸馏塔任意档数 capOf = Infinity', () => {
  const find = id => getAllBuildings().find(x => x.id === id);
  for (const n of [0, 1, 2, 3, 99]) {
    assert.equal(capOf(find('rp_distill'), { familyUpgrades: { D: n } }), Infinity, `档数 ${n} 时 rp_distill 应为 Infinity`);
  }
});
t('非族建筑（A/C/F/G/H/I/X、基础 4 栋与 B/E 乘算锚点）任意档数 capOf === 静态 cap（不被族升级抬升）', () => {
  for (const b of getAllBuildings()) {
    if (familyOfBuilding(b)) continue;
    if (b.unlimited) continue; // unlimited 恒 Infinity，与下一条断言口径一致（非族抬升断言仅覆盖静态 cap 建筑）
    assert.equal(capOf(b, { familyUpgrades: { D: 3, output: 2 } }), b.cap ?? b.levels, `${b.id}(${b.cat}) 不得被族升级抬升`);
  }
});
t('familyUpgrades 缺省/空对象兼容（旧档未购族升级；unlimited 恒 Infinity）', () => {
  const b = getAllBuildings().find(x => x.id === 'rp_distill');
  assert.equal(capOf(b, {}), Infinity);
  assert.equal(capOf(b, undefined), Infinity);
  assert.equal(capOf(b, { familyUpgrades: undefined }), Infinity);
  const h = getAllBuildings().find(x => x.id === 'coop_hall');
  assert.equal(capOf(h, {}), h.cap, '旧档 familyUpgrades 缺省时按静态 cap');
});

console.log('[L3] 数值红线延续（族升级后「任一建筑任一级价格 ≤ epStorageCap()」）');
t('组D 三梯满档 35 级态：v21BuildingCost 仍受 30% 防死锁钳制（价格 ≤ 30%×cap ≤ cap）', () => {
  for (const [cache, storage, dc, pool, dim, over, miles, fam] of [
    [20, 20, 3, 20, 10, 5, 9, { D: 1 }],
    [20, 20, 3, 25, 15, 10, 9, { D: 2 }],
    [20, 20, 3, 35, 35, 35, 9, { D: 3 }],
  ]) {
    setCapState(cache, storage, dc, pool, dim, over, miles, 'default', fam);
    const cap = epStorageCap();
    for (const id of BALANCE.v21CapClampIds) {
      const b = V21_BUILDINGS.find(x => x.id === id);
      const cost = v21BuildingCost(b);
      assert.ok(cost <= Math.floor(cap * 0.3) + 1e-9, `${id}（族档 ${JSON.stringify(fam)}）价格 ${cost} > 30%×cap=${Math.floor(cap * 0.3)}`);
      assert.ok(cost <= cap, `${id} 价格 ${cost} > cap ${cap}（红线）`);
    }
  }
});
t('EP 上限曲线（v3.4.6 ⑫ 对调后）：粮仓 20 级封顶 588K，存储节点 20/40/80 → 242K/482K/962K 单调递增；深井大宗叠加', () => {
  setCapState(20, 20, 3, 0, 0, 0, 9, 'default', {});
  const cap20 = epStorageCap();
  setCapState(20, 40, 3, 0, 0, 0, 9, 'default', {});
  const cap40 = epStorageCap();
  setCapState(20, 80, 3, 0, 0, 0, 9, 'default', {});
  const cap80 = epStorageCap();
  assert.ok(cap40 > cap20 && cap80 > cap40, `应单调上升：${cap20}/${cap40}/${cap80}`);
  // 存储节点无限级 + 30% 防死锁钳制 → 任意级数下一级始终买得起（自增长阶梯，中期购买力保障）
  setCapState(20, 0, 3, 0, 0, 0, 9, 'default', {});
  for (let lv = 0; lv <= 60; lv += 10) {
    S.upgrades.storage = lv;
    const cost = unitCost(UPGRADES.find(u => u.id === 'storage'), 0);
    assert.ok(cost <= epStorageCap() * 0.3 + 1e-9, `storage Lv.${lv} 下一级价 ${cost} > 30%×cap`);
  }
  // 深井仓储大宗：10 级 +8M（后期上限量级）
  setCapState(20, 40, 3, 0, 0, 0, 9, 'default', {});
  S.upgrades.deep_bin = 10;
  const capDeep = epStorageCap();
  assert.ok(capDeep > 2e7, `storage40+deep10 上限应 >2e7（实际 ${capDeep}）`);
  S.upgrades.deep_bin = 0;
});
t('产出族扩展级价格红线（PM §3.4 状态感知口径）：按该级实际可达时刻的上限判，全部 ≤ m=9 期上限', () => {
  // v5.6 反馈②：线程与职级组基础价 ×5；L8/L12 = 38,125,329 / 138,270,630
  const M9_CAP = 1.5e8;
  const anchors = [
    { id: 'coop_hall', lv: 8, price: 38125329 }, { id: 'coop_hall', lv: 12, price: 138270630 },
  ];
  for (const a of anchors) {
    const b = V21_BUILDINGS.find(x => x.id === a.id);
    const price = b.base * Math.pow(b.growth, a.lv - 1);
    assert.ok(Math.abs(price - a.price) / a.price < 0.01, `${a.id} L${a.lv} 价 ${Math.round(price)} 与 PM 锚点 ${a.price} 偏差 >1%`);
    assert.ok(price <= M9_CAP, `${a.id} L${a.lv} 价 ${price} > m=9 期上限 ${M9_CAP}`);
  }
  // 满档全级逐级复核（含中间级）：均 ≤ m=9 期上限
  for (const id of OUTPUT_FAMILY_IDS) {
    const b = V21_BUILDINGS.find(x => x.id === id);
    const dynCap = capOf(b, { familyUpgrades: { output: 2 } });
    for (let n = 0; n < dynCap; n++) {
      const price = b.base * Math.pow(b.growth, n);
      assert.ok(price <= M9_CAP, `${id} 第 ${n + 1} 级价 ${price.toExponential(3)} > m=9 期上限 ${M9_CAP}`);
    }
  }
});
t('产出族满档 12 级：白名单楼全级价 ≤ storage40+deep10 上限 ×5.5（v5.6 反馈② 涨价后）', () => {
  setCapState(20, 40, 3, 0, 0, 0, 9, 'line_abyss', {});
  S.upgrades.deep_bin = 10; // 后期大宗补上限量级（存储节点改 +12K/级 恒定后）
  const cap = epStorageCap();
  for (const id of OUTPUT_FAMILY_IDS) {
    const b = V21_BUILDINGS.find(x => x.id === id);
    const dynCap = capOf(b, { familyUpgrades: { output: 2 } });
    for (let n = 0; n < dynCap; n++) {
      const price = b.base * Math.pow(b.growth, n);
      assert.ok(price <= cap * 5.5, `${id} 第 ${n + 1} 级价 ${price.toExponential(3)} > 终局上限×5.5 ${cap * 5.5}`);
    }
  }
  S.upgrades.deep_bin = 0;
});

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
if (fail > 0) { console.log('失败项:', red.join(' | ')); process.exit(1); }
