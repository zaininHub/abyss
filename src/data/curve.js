// v4.6.1：经济曲线常量的单一真源。
//   以前 economy.js 与 devCheat.js 各写一份 9e6 / 1.12，靠注释约定同步（v4337 只能事后兜底）。
//   现在两边都从这里取——改一次全站生效，新增曲线参数也放这里。
export const PRESTIGE_NEED_BASE = 9e6;
export const PRESTIGE_NEED_GROWTH = 1.12;
// v4.6.17：终局封顶。1.12^p 在 p≈310 时把门槛推到 1.5e22，而第 18 章的产量天花板是
//   e22 量级——再往上只剩数值噪声，转生链会永久卡死（自动玩家 500 天 0 次晋升）。
//   1e21 只作用于 p>≈285 的极后期，第 1~17 章逐位不变。
export const PRESTIGE_NEED_MAX = 1e21;

/** 第 prestige 次晋升时的 EP 门槛。 */
export function prestigeNeedFor(prestige) {
  const raw = PRESTIGE_NEED_BASE * Math.pow(PRESTIGE_NEED_GROWTH, Number(prestige) || 0);
  return Math.floor(Math.min(raw, PRESTIGE_NEED_MAX));
}
