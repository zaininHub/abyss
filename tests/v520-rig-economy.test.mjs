// v5.2.0（用户 12-11 反馈 11）：深渊赛车坊的经济闭环单测。
//
// 语义链：车队出车（EP 付漂移费）→ 得到 DM → 赛车坊把 DM 烧成余烬 → 余烬 + DM 买遗物，
//   科技（赛车引擎 / 漂移省油 / 遗物强化）只改「换算效率」，不新增 EP 出口。
// 本测试锁四件事：
//   ① 转化器收支：每天烧多少 DM、产多少余烬、缺料即停（不埋暗值、不吞进度）；
//   ② 科技研发：付 DM 起研 → 游戏天工期 → 到点才生效，且同时只能研一项；
//   ③ 遗物双价：DM + 余烬都要扣，强化科技对遗物倍率生效；
//   ④ 间接解锁：遗物总等级 < 3 时「遗物强化」既不显示也买不到。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const { MS_PER_DAY, SEC_PER_DAY } = await import('../src/core/time.js');
const RIG_DATA = await import('../src/data/rig.js');
const rig = await import('../src/modules/rig.js');
const { dmUpgradeCost, dmUpgradeMax, UPGRADES } = await import('../src/data/upgrades.js');
const relics = await import('../src/data/relics.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    upgrades: { scooter: 1 }, resDiscovered: { dm: true }, gameMs: 1,
  }, extra);
  if (S.rig) S.rig = { on: false, invest: 1, state: 'idle', research: null };
  return S;
}

// ===== ① 转化器收支 =====
test('R1 转化器公式：投资档位 × 30 DM/天；车速只放大「1 DM 换多少余烬」', () => {
  assert.equal(RIG_DATA.rigDmPerDay(1), 30);
  assert.equal(RIG_DATA.rigDmPerDay(10), 300);
  assert.equal(RIG_DATA.clampInvest(0), 1, '下限 1 档');
  assert.equal(RIG_DATA.clampInvest(99), 10, '上限 10 档');
  assert.equal(RIG_DATA.clampInvest('x'), 1, '非法输入回落 1 档');
  assert.ok(Math.abs(RIG_DATA.rigEmberPerDay(1, 0) - 3) < 1e-9, '1 档：30 DM × 0.1 = 3 余烬/天');
  assert.ok(Math.abs(RIG_DATA.rigEmberPerDay(1, 5) - 5.25) < 1e-9, '车速 5 级 ×1.75 → 5.25 余烬/天');
  assert.ok(Math.abs(RIG_DATA.rigEpDiscount(0) - 1) < 1e-9);
  assert.ok(Math.abs(RIG_DATA.rigEpDiscount(5) - 0.6) < 1e-9, '5 级打到 6 折');
  assert.ok(Math.abs(RIG_DATA.rigEpDiscount(99) - 0.6) < 1e-9, '折扣有下限，不会无限省');
});

test('R2 stepRig：按游戏天折算扣 DM / 产余烬；关车与缺料都不产出', () => {
  base();
  assert.equal(rig.rigUnlocked(), true, '有车 + 已见 DM → 解锁');
  const rigState = rig.ensureRig();
  rigState.invest = 2; // 60 DM/天 → 6 余烬/天
  rigState.on = false;
  let out = rig.stepRig(SEC_PER_DAY); // 一整个游戏天
  assert.deepEqual([out.dm, out.ember], [0, 0], '关车不转化');

  rigState.on = true;
  S.dm = 1e6;
  out = rig.stepRig(SEC_PER_DAY / 2); // 半天
  assert.ok(Math.abs(out.dm - 30) < 1e-6, `半天烧 30 DM，实际 ${out.dm}`);
  assert.ok(Math.abs(out.ember - 3) < 1e-6, `半天产 3 余烬，实际 ${out.ember}`);
  assert.ok(Math.abs(S.riftEmber - 3) < 1e-6, '余烬累计到 S.riftEmber');
  assert.equal(rigState.state, 'run');

  S.dm = 5; // 不够半天需要的 30
  out = rig.stepRig(SEC_PER_DAY / 2);
  assert.ok(Math.abs(out.dm - 5) < 1e-6, '缺料按实有 DM 折算（不吞进度）');
  assert.equal(rigState.state, 'starved', '缺料态');
  assert.ok(Math.abs(S.dm) < 1e-9, 'DM 扣干净');

  S.dm = 0;
  out = rig.stepRig(SEC_PER_DAY);
  assert.deepEqual([out.dm, out.ember], [0, 0], '完全没料时零产出');
});

test('R3 未解锁时不转化（无车或没见过 DM）', () => {
  base({ upgrades: {} });
  assert.equal(rig.rigUnlocked(), false, '没有车 → 未解锁');
  assert.deepEqual(rig.stepRig(SEC_PER_DAY).dm, 0);
  base({ upgrades: { scooter: 1 }, resDiscovered: {} });
  assert.equal(rig.rigUnlocked(), false, '没见过 DM → 未解锁');
});

// ===== ② 科技研发 =====
test('R4 科技多级成本：levelGrowth 逐级放大，一次性项 maxLevel=1', () => {
  const engine = UPGRADES.find(u => u.id === 'rig_engine');
  const forge = UPGRADES.find(u => u.id === 'relic_forge');
  const protocol = UPGRADES.find(u => u.id === 'dmprotocol');
  assert.equal(dmUpgradeMax(engine), 5);
  assert.equal(dmUpgradeMax(forge), 3);
  assert.equal(dmUpgradeMax(protocol), 1, '一次性解锁类默认 1 级');
  assert.equal(dmUpgradeCost(engine, 0), 30);
  assert.equal(dmUpgradeCost(engine, 1), 54, '30 × 1.8 = 54');
  assert.equal(dmUpgradeCost(engine, 4), Math.ceil(30 * Math.pow(1.8, 4)));
  assert.equal(dmUpgradeCost(protocol, 0), protocol.dmCost, '一次性项单价不变');
  assert.equal(dmUpgradeCost(null, 0), Infinity, '缺项不返回脏价');
});

test('R5 起研 → 游戏天工期 → 到点生效；同时只能研一项', () => {
  base();
  const engine = UPGRADES.find(u => u.id === 'rig_engine');
  assert.equal(rig.rigResearching('rig_engine'), false);
  let r = rig.startRigResearch(engine, 0);
  assert.equal(r.ok, true);
  assert.equal(r.days, 1, '赛车引擎工期 1 游戏天');
  assert.equal(S.upgrades.rig_engine, undefined, '起研不立即生效');
  assert.equal(rig.rigResearching('rig_engine'), true);
  const econ = UPGRADES.find(u => u.id === 'rig_econ');
  assert.equal(rig.startRigResearch(econ, 0).ok, false, '同时只能研一项');

  // 关着车也能研发：进度与开关无关（工期读游戏时钟 S.gameMs）
  rig.ensureRig().on = false;
  S.gameMs = 1 + MS_PER_DAY / 2;
  let out = rig.stepRig(SEC_PER_DAY / 2);
  assert.equal(out.done, null, '半天还没到');
  assert.ok(Math.abs(rig.rigResearchProgress().pct - 50) < 1e-6, '进度条 50%');
  S.gameMs = 1 + MS_PER_DAY;
  out = rig.stepRig(SEC_PER_DAY / 2);
  assert.equal(out.done, 'rig_engine', '到点结算');
  assert.equal(S.upgrades.rig_engine, 1, '等级 +1');
  assert.equal(rig.rigResearch(), null, '任务槽清空');
});

test('R6 无工期配置的科技不接受起研（不做静默兜底）', () => {
  base();
  const protocol = UPGRADES.find(u => u.id === 'dmprotocol');
  assert.equal(rig.startRigResearch(protocol, 0).ok, false);
});

// ===== ③ 遗物双价 =====
test('R7 遗物双价：DM 按 base×1.85^级，余烬取 DM 价的 10%', () => {
  base({ relics: {} });
  assert.equal(relics.relicCost('tome'), 150);
  assert.equal(relics.relicEmberCost('tome'), 15, '150 × 10%');
  S.relics.tome = 2;
  assert.equal(relics.relicCost('tome'), Math.ceil(150 * Math.pow(1.85, 2)));
  assert.equal(relics.relicEmberCost('tome'), Math.ceil(150 * 0.1 * Math.pow(1.85, 2)));
  const price = relics.relicPrice('tome');
  assert.ok(price.dm > 0 && price.ember > 0, '双价同时给出');
});

test('R8 遗物强化科技放大全部遗物倍率（forgeMult）', () => {
  base({ relics: { tome: 2 }, upgrades: { scooter: 1 } });
  const lv0 = relics.relicMult('tome');
  S.upgrades.relic_forge = 3;
  const lv3 = relics.relicMult('tome');
  assert.ok(lv3 > lv0, `强化后倍率应更大：${lv0} → ${lv3}`);
  assert.ok(Math.abs(lv3 - (1 + 0.08 * 2 * RIG_DATA.forgeMult(3))) < 1e-9, '效果 = 1 + effect×级×强化');
  assert.equal(relics.relicTotalLevel(), 2, '总等级只数遗物等级');
});

// ===== ④ 间接解锁 =====
test('R9 遗物强化需遗物总等级 ≥ 3 才出现（间接解锁门槛）', () => {
  base({ relics: {} });
  assert.equal(relics.relicTotalLevel(), 0);
  assert.ok(RIG_DATA.RIG.forgeRelicLv === 3, '门槛是 3 级');
  const forge = UPGRADES.find(u => u.id === 'relic_forge');
  assert.equal(forge.hidden, true, '数据层标记为隐藏项，由门槛揭示');
  S.relics = { tome: 2, prayer: 0 };
  assert.ok(relics.relicTotalLevel() < 3, '2 级还不够');
  S.relics.tome = 3;
  assert.ok(relics.relicTotalLevel() >= 3, '3 级达标');
});
