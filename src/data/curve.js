// v4.6.1：经济曲线常量的单一真源。
//   以前 economy.js 与 devCheat.js 各写一份 9e6 / 1.12，靠注释约定同步（v4337 只能事后兜底）。
//   现在两边都从这里取——改一次全站生效，新增曲线参数也放这里。
export const PRESTIGE_NEED_BASE = 9e6;
export const PRESTIGE_NEED_GROWTH = 1.12;

/** 第 prestige 次晋升时的 EP 门槛。 */
export function prestigeNeedFor(prestige) {
  return Math.floor(PRESTIGE_NEED_BASE * Math.pow(PRESTIGE_NEED_GROWTH, Number(prestige) || 0));
}
