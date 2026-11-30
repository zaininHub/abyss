// v4.6.6 重构验收：商店购买事务层 —— 无 DOM、显式依赖，覆盖扣款/封顶/门禁/置脏。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopPurchase, isConversionUpgrade } from '../src/modules/shopPurchase.js';

function mk(over = {}) {
  const spent = [];
  const S = { ep: 1000, dm: 50, rp: 100, upgrades: {}, offUpgrades: {}, totalBuys: 0, lazySince: 1 };
  const deps = {
    S, save: () => {}, toast: () => {}, dirty: {}, VEHICLE_IDS: ['scooter', 'hauler'],
    accessCheck: () => ({ ok: true }),
    bulkCostCalc: u => u.cost,
    computeCps: () => 100, totalDrainPerSec: () => 0,
    spendRes: (k, n) => spent.push([k, n]), buyRes: () => {},
    refreshAfterBuy: () => spent.push(['refresh', 0]),
    ...over,
  };
  const p = createShopPurchase(deps);
  return { p, S, spent, deps };
}

test('v4.6.6 购买升级：扣 EP、记账、解除懒惰、刷新一次', () => {
  const { p, S, spent } = mk();
  assert.equal(p.buyUpgrade({ id: 'scribble', cost: 120 }), true);
  assert.equal(S.ep, 880); assert.equal(S.upgrades.scribble, 1);
  assert.equal(S.totalBuys, 1); assert.equal(S.lazySince, null);
  assert.deepEqual(spent, [['ep', 120], ['refresh', 0]]);
});

test('v4.6.6 购买升级：EP 不足 / 满级 / DM 扣款三条分支', () => {
  const { p, S } = mk();
  assert.equal(p.buyUpgrade({ id: 'a', cost: 9999 }), false, 'EP 不足');
  S.upgrades.b = 3;
  assert.equal(p.buyUpgrade({ id: 'b', cost: 1, maxLevel: 3 }), false, '满级');
  assert.equal(p.buyUpgrade({ id: 'purifier', cost: 20, dmCost: true }), true, 'DM 项走 DM');
  assert.equal(S.dm, 30); assert.equal(S.ep, 1000, 'DM 项不得扣 EP');
});

test('v4.6.6 转化类升级：产出 ≤ 总消耗时拦截并提示', () => {
  const toasts = [];
  const { p } = mk({ computeCps: () => 10, totalDrainPerSec: () => 10, toast: m => toasts.push(m) });
  assert.equal(p.drainBlocked({ id: 'atrium', produces: true }), true);
  const r = p.buyUpgrade({ id: 'atrium', cost: 1, produces: true });
  assert.equal(r.ok, false); assert.equal(r.reason, '产出不足');
  assert.match(toasts[0], /产出不足/);
  assert.equal(p.drainBlocked({ id: 'scribble' }), false, '普通升级不受消耗拦截');
  assert.equal(isConversionUpgrade({ id: 'rp_distill' }), true);
});

test('v4.6.6 线程升级：maxLevel 守卫（无封顶恒可购）', () => {
  const { p, S } = mk();
  assert.equal(p.buyThreadUpgrade({ id: 'cpu', cost: 10 }), true);
  assert.equal(S.upgrades.cpu, 1);
  S.upgrades.mem = 2;
  assert.equal(p.buyThreadUpgrade({ id: 'mem', cost: 10, maxLevel: 2 }), false);
});

test('v4.6.6 载具/深渊/离线：门禁拒绝与置脏', () => {
  const toasts = [];
  const dirty = {};
  const { p, S } = mk({
    dirty, toast: m => toasts.push(m),
    accessCheck: key => (key === 'vehicle.advanced' || key === 'shop.offline' ? { ok: false, reason: '未解锁' } : { ok: true }),
  });
  assert.equal(p.buyVehicle({ id: 'hauler', cost: 1 }), false, '高级载具被门禁拦');
  assert.match(toasts[0], /未解锁/);
  assert.equal(p.buyVehicle({ id: 'scooter', cost: 100 }), true, '基础载具放行');
  assert.equal(S.upgrades.scooter, 1);
  assert.equal(p.buyDmUpgrade({ id: 'dm1', dmCost: 25 }), true);
  assert.equal(S.dm, 25); assert.equal(dirty.shop, true, '深渊购买后置脏');
  assert.equal(p.buyOfflineUpgrade({ id: 'off1', epCost: 10, cost: 5 }), false, '离线升级被门禁拦');
});
