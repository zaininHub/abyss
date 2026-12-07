// v4.6.24：EP 换高级资源的单价阶梯（用户设计约束）rp < dm < pt < fp < 后续新资源。
//   三个真源必须与 EP_UNIT_COST_LADDER 一致：
//   rp  ← 灵感工坊（BALANCE.atrium：150 EP/s ÷ 0.15 RP/s）
//   dm  ← BALANCE.vehicles.epPerDm（车队基价）
//   pt  ← BALANCE.hatch.epPerPt（孵化换汇）
//   fp  ← TEMPLE.faithEpPerUnit（圣所 Lv1 单位成本）
//   新增转换资源时插入大于上一档的值，防止再次出现 DM(15K)>PT(6K)、FP(2K)<PT(6K) 的错位。
import test from 'node:test';
import assert from 'node:assert/strict';

const { BALANCE, EP_UNIT_COST_LADDER } = await import('../src/data/balance.js');
const { TEMPLE } = await import('../src/data/religions.js');

test('L1 阶梯严格递增：rp < dm < pt < fp', () => {
  const vals = Object.values(EP_UNIT_COST_LADDER);
  for (let i = 1; i < vals.length; i++) assert.ok(vals[i] > vals[i - 1], `阶梯必须递增：${vals[i - 1]} → ${vals[i]}`);
});

test('L2 阶梯与实现真源一致（改一处必须同步另一处）', () => {
  const atriumPerRp = (BALANCE.atrium.epRate || 150) / (BALANCE.atrium.rate || 0.15);
  assert.ok(Math.abs(atriumPerRp - EP_UNIT_COST_LADDER.rp) < 1e-6, `工坊隐含单价 ${atriumPerRp} ≠ rp 档 ${EP_UNIT_COST_LADDER.rp}`);
  assert.equal(BALANCE.vehicles.epPerDm, EP_UNIT_COST_LADDER.dm, 'epPerDm 基价 ≠ dm 档');
  assert.equal(BALANCE.hatch.epPerPt, EP_UNIT_COST_LADDER.pt, 'epPerPt ≠ pt 档');
  assert.equal(TEMPLE.faithEpPerUnit, EP_UNIT_COST_LADDER.fp, 'faithEpPerUnit ≠ fp 档');
});

test('L3 阶梯不影响 1~4 章节奏锚点：pt 档 20000（ch2 首宠 4 PT ≈8 万 EP）', () => {
  // v4.8.10：PT 速率降到 0.10/s/级，首宠价 10→4 PT；4 × 20000 = 8 万 EP，与旧锚点（10 × 6000 = 6 万）同量级
  assert.equal(EP_UNIT_COST_LADDER.pt, 20000);
  assert.equal(BALANCE.hatch.epPerPt, 20000);
});
