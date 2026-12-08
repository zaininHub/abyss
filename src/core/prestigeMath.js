// v4.6.2 重构·纯函数化（第一刀）：晋升/回响收益的纯计算层。
//
// 为什么单独拆：economy.js 里 prestigeGain / prestigeRpGain / esGain 读全局 S，
//   既算公式又读取配额/圣物/宗教/科技，无法单测边界，也无法在浏览器外复算。
//   这里只留「输入 → 输出」的纯算术，所有状态由调用方显式传入；
//   economy.js 负责把 S 摊平成入参，行为保持逐位一致（tests/v463 做奇偶校验）。
//
// 约定：金额全部为整数；未达晋升门槛一律返回 0（不再保底）。

export const X_EFF_CAP = 4;   // 超线倍数上限：产量超门槛 4 倍后不再加速奖励
export const PP_CAP = 12;     // 单次晋升 PP 硬上限
export const RP_CAP = 6;      // 单次晋升 RP 硬上限
export const ECHO_CAP = 0.45; // 隐藏回响加成上限（3 × 15%）

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** 超线倍数 x = 本章产出 / 晋升门槛；未达门槛由调用方判 0。 */
export function overshoot(runEarned, need) {
  if (!(need > 0) || !isFinite(runEarned)) return 0;
  return Math.max(0, runEarned / need);
}

/** 单次晋升职级点（PP）。quotaLeft 为本章剩余配额，用尽后保底 1。 */
export function prestigeGainOf({ runEarned, need, ppMult = 1, echoBonus = 0, quotaLeft = Infinity, effCap = X_EFF_CAP, ppCap = PP_CAP }) {
  const x = overshoot(runEarned, need);
  if (x < 1) return 0;
  const echoMul = 1 + clamp(Number(echoBonus) || 0, 0, ECHO_CAP);
  const soft = Math.max(1, Math.round(Math.max(1, Math.round(Math.sqrt(Math.min(x, effCap)))) * (Number(ppMult) || 1) * echoMul));
  if (quotaLeft <= 0) return 1;
  return Math.max(1, Math.min(soft, ppCap, quotaLeft));
}

/** 单次晋升研究点（RP）。无配额、无保底。v5.0：提高赠送量（超线 1~4 倍 → 2~5 RP）。 */
export function prestigeRpGainOf({ runEarned, need, rpMult = 1, effCap = X_EFF_CAP, rpCap = RP_CAP }) {
  const x = overshoot(runEarned, need);
  if (x < 1) return 0;
  const soft = Math.max(1, Math.round(2 * Math.pow(Math.min(x, effCap), 0.6) * (Number(rpMult) || 1)));
  return Math.min(soft, rpCap);
}

/** 单次晋升永恒碎片（ES）。第 5 章前为 0；受章节上限与本章剩余配额双重约束。 */
export function esGainOf({ runEarned, shardLv = 0, immortal = false, esCap = Infinity, quotaLeft = Infinity, divisor = 2e5 }) {
  if (quotaLeft <= 0) return 0;
  const base = Math.floor(Math.sqrt(Math.max(0, runEarned) / divisor) * (1 + (Number(shardLv) || 0) * 0.05));
  const g = immortal ? base * 2 : base;
  return Math.max(0, Math.min(g, esCap, quotaLeft));
}
