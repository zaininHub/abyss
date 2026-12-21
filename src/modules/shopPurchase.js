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
    dmUpgradeCost = u => (u && Number.isFinite(u.dmCost) ? u.dmCost : Infinity),
    dmUpgradeMax = u => (u && u.maxLevel > 0 ? u.maxLevel : 1), dmUpgradeGate = () => ({ ok: true }),
    dmResearchDays = () => 0, dmStartResearch = () => ({ ok: false, reason: '研发不可用' }),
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

  function buyVehicle(u, costOverride) {
    // v2.4.0 反馈②：外勤摩托队 = 裂隙已触发即可买；后三档 = 星图（探采高级）。两个门禁走访问层同一出口。
    const tierIdx = VEHICLE_IDS.indexOf(u.id);
    const gate = tierIdx > 0 ? accessCheck('vehicle.advanced', S) : accessCheck('vehicle.buy', S);
    if (!gate.ok) { shopToast(gate.reason); return false; }
    const owned = S.upgrades[u.id] || 0;
    // v5.4.0：探采平台传入设施曲线价；旧的通用购买入口仍可按档位价调用。
    const cost = Number.isFinite(costOverride) ? costOverride : bulkCostCalc(u, 1);
    if (S.ep < cost) return false;
    S.ep -= cost; spendRes('ep', cost);
    S.upgrades[u.id] = owned + 1;
    S.totalBuys++;
    return true;
  }

  function buyDmUpgrade(u) {
    if (!u) return false;
    const gate = accessCheck('dm.shop', S); // v2.4.0 反馈②：深渊商店随星图解锁
    if (!gate.ok) { shopToast(gate.reason); return false; }
    // v5.2.0（反馈 11）：深渊科技改为多级（maxLevel），一次性解锁类仍为 1 级。
    //   「遗物强化」是间接解锁项：遗物总等级不够时既不显示也买不了（Gate 与渲染同源）。
    const g2 = dmUpgradeGate(u, S);
    if (!g2.ok) { shopToast(g2.reason); return false; }
    const lv = (S.upgrades[u.id] || 0);
    const maxLv = dmUpgradeMax(u);
    if (lv >= maxLv) return false;
    const cost = dmUpgradeCost(u, lv);
    if (!((S.dm || 0) >= cost)) return false;
    S.dm -= cost; spendRes('dm', cost); buyRes('dm');
    // v5.2.0（反馈 7/11）：有工期的科技付钱只是「起研」，到点才生效（参考星际探索）。
    //   起研失败原路退回，不吞玩家的 DM。
    if (dmResearchDays(u) > 0) {
      const r = dmStartResearch(u, lv);
      if (!r.ok) { S.dm += cost; return false; }
    } else {
      S.upgrades[u.id] = lv + 1;
    }
    dirty.shop = true; // v2.0 修复：购买后重渲染商店
    return true;
  }

  // v5.1.8：离线升级（buyOfflineUpgrade）随回归礼包改造整条下线，见 core/returnGift.js
  return { drainBlocked, threadCost, buyUpgrade, buyThreadUpgrade, buyVehicle, buyDmUpgrade };
}
