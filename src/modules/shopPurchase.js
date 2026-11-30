// v4.6.6：商店购买事务层从 shop.js 抽出（纯购买语义 + 显式依赖注入）。
// 这里只管「能不能买 / 扣什么 / 记什么」，不做任何 DOM 读写；
// 购买后的界面刷新由调用方通过 deps.refresh 回调决定，避免 UI 反向依赖。
export const CONVERSION_IDS = ['atrium', 'rp_distill']; // 灵感工坊（自动蒸馏）/ 灵感蒸馏塔（EP→RP）

export function isConversionUpgrade(u) {
  return !!u && (!!u.produces || CONVERSION_IDS.includes(u.id));
}

export function createShopPurchase(deps) {
  const {
    S, save, toast, dirty, accessCheck, VEHICLE_IDS,
    bulkCostCalc, computeCps, totalDrainPerSec, spendRes, buyRes,
    refreshAfterBuy = () => {},
  } = deps;
  const shopToast = m => toast && toast(m);

  function drainBlocked(u) {
    if (!isConversionUpgrade(u)) return false;
    return computeCps() - totalDrainPerSec() <= 0;
  }

  function buyUpgrade(u) {
    if (drainBlocked(u)) { shopToast('产出不足：总消耗 ≥ 产出，暂不可购买「EP 换资源」类升级'); return { ok: false, reason: '产出不足' }; } // v2.8.30 ③ → v3.0.7 收窄范围
    const owned = S.upgrades[u.id] || 0;
    const maxLv = u.maxLevel || Infinity; // v2.0.2：级制封顶——满级后购买入口锁定
    if (owned >= maxLv) return false;
    const n = 1; // v2.3.1 ⑥：倍率移除，固定单件购买
    const cost = bulkCostCalc(u, n);
    if (u.dmCost) { // v2.8.21 ⑥：净化节点等 DM 消耗升级（不耗 EP）
      if ((S.dm || 0) < cost) return false;
      S.dm -= cost; spendRes('dm', cost); buyRes('dm');
    } else {
      if (S.ep < cost) return false;
      S.ep -= cost; spendRes('ep', cost); buyRes('ep');
    }
    S.upgrades[u.id] = owned + n;
    S.totalBuys += n;
    S.lazySince = null; // v2.7.1：任意升级/购买解除线程懒惰
    refreshAfterBuy();
    return true;
  }

  // v3.12.0 反馈⑨ / v3.3.7 反馈②：线程区售价曲线唯一真源（含 costMult 与 30% 防死锁钳制）
  const threadCost = u => bulkCostCalc(u, 1);

  function buyThreadUpgrade(u) {
    const owned = S.upgrades[u.id] || 0;
    const maxLv = u.maxLevel || Infinity;
    if (owned >= maxLv) return false; // v2.0.2 maxLevel：cache 20 级封顶，满级不可购
    const cost = threadCost(u);
    if (S.ep < cost) return false;
    S.ep -= cost; spendRes('ep', cost);
    S.upgrades[u.id] = owned + 1;
    S.totalBuys++;
    S.lazySince = null; // v2.7.1：线程购买解除懒惰
    return true;
  }

  function buyVehicle(u) {
    // v2.4.0 反馈②：外勤摩托队 = 裂隙已触发即可买；后三档 = 星图（探采高级）。两个门禁走访问层同一出口。
    const tierIdx = VEHICLE_IDS.indexOf(u.id);
    const gate = tierIdx > 0 ? accessCheck('vehicle.advanced', S) : accessCheck('vehicle.buy', S);
    if (!gate.ok) { shopToast(gate.reason); return false; }
    const owned = S.upgrades[u.id] || 0;
    const cost = bulkCostCalc(u, 1); // v3.12.0 反馈⑨：单一售价真源
    if (S.ep < cost) return false;
    S.ep -= cost; spendRes('ep', cost);
    S.upgrades[u.id] = owned + 1;
    S.totalBuys++;
    return true;
  }

  function buyDmUpgrade(u) {
    const gate = accessCheck('dm.shop', S); // v2.4.0 反馈②：深渊商店随星图解锁
    if (!gate.ok) { shopToast(gate.reason); return false; }
    if ((S.dm || 0) < u.dmCost) return false;
    S.dm -= u.dmCost; spendRes('dm', u.dmCost); buyRes('dm');
    S.upgrades[u.id] = 1;
    dirty.shop = true; // v2.0 修复：购买后重渲染商店
    return true;
  }

  function buyOfflineUpgrade(o) {
    // v2.7.5 ⑥：EP + RP 双消耗；v4.3.5 反馈⑩：加 offline1 科技门禁（渲染与购买双兜底）
    const gate = accessCheck('shop.offline', S);
    if (!gate.ok) return false;
    const epCost = o.epCost || 0;
    if (S.ep < epCost) return false;
    if (S.rp < o.cost) return false;
    if (o.req && !S.offUpgrades[o.req]) return false;
    S.ep -= epCost; spendRes('ep', epCost);
    S.rp -= o.cost; spendRes('rp', o.cost); buyRes('rp');
    S.offUpgrades[o.id] = true;
    save(S); // v2.7.5 ⑥：购买即落盘
    return true;
  }

  return { drainBlocked, threadCost, buyUpgrade, buyThreadUpgrade, buyVehicle, buyDmUpgrade, buyOfflineUpgrade };
}
