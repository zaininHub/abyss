// v4.6.1：经济曲线常量的单一真源。
//   以前 economy.js 与 devCheat.js 各写一份 9e6 / 1.12，靠注释约定同步（v4337 只能事后兜底）。
//   现在两边都从这里取——改一次全站生效，新增曲线参数也放这里。
// v4.6.28 调晋升曲线（用户拍板）：BASE 9e6→6e6——主线每章「至少晋升一次」的门槛降 1/3，
//   低 prestige 段（ch3~6 各只晋升 1 次）感知最明显；GROWTH 1.12 不动，后期由指数项主导不失控。
export const PRESTIGE_NEED_BASE = 6e6;
export const PRESTIGE_NEED_GROWTH = 1.12;
// v4.6.17：终局封顶。1.12^p 在 p≈310 时把门槛推到 1.5e22，而第 18 章的产量天花板是
//   e22 量级——再往上只剩数值噪声，转生链会永久卡死（自动玩家 500 天 0 次晋升）。
//   1e21 只作用于 p>≈285 的极后期，第 1~17 章逐位不变。
export const PRESTIGE_NEED_MAX = 1e21;

/** 第 prestige 次晋升时的 EP 门槛。 */
// 旧档可带着数百次晋升进入后半程。按章限制单局门槛，避免历史次数压过本章产能。
const RUN_LIMIT = Object.freeze({
  9: 2e9, 10: 2.4e9, 11: 3.2e9, 12: 5e9,
  13: 7e9, 14: 1e10, 15: 1.3e10, 16: 1.6e10, 17: 2e10, 18: 2.5e10,
});
export function prestigeNeedFor(prestige, chapter) {
  const raw = PRESTIGE_NEED_BASE * Math.pow(PRESTIGE_NEED_GROWTH, Number(prestige) || 0);
  return Math.floor(Math.min(raw, RUN_LIMIT[Number(chapter)] ?? PRESTIGE_NEED_MAX));
}

// v4.6.21：CPS 通胀封顶（对数压缩）。
//   背景：第 4 章末 maxCps ≈ 1.5e5，第 5 章末冲到 3e11、第 10 章 1.9e16——六七个数量级/章，
//   基础数值膨胀到后续章节无法设计（用户目标：膨胀的应是玩法，不是数字）。
//   做法：给「本章应有的产量量级」一个上限，超出部分按对数压缩；低于上限完全不变（第 1~4 章逐位不变）。
//   上限每章 ×10，第 5 章 1e6、第 6 章 1e7 … 第 12 章 1e13、第 18 章 1e19。
//   压缩后仍是严格单调：r' = cap * (1 + ln(1 + r/cap))，r=cap → cap，r=1e5*cap → cap*(1+11.5)。
export const CPS_CAP_BASE = 1e6;
export const CPS_CAP_GROWTH = 10;
export const CPS_CAP_FROM_CHAPTER = 5;

/** 第 chapter 章的 CPS 上限；1~4 章返回 Infinity（不压缩）。 */
export function cpsCapFor(chapter) {
  const ch = Number(chapter) || 1;
  if (ch < CPS_CAP_FROM_CHAPTER) return Infinity;
  return CPS_CAP_BASE * Math.pow(CPS_CAP_GROWTH, ch - CPS_CAP_FROM_CHAPTER);
}

/** 对数压缩：r <= cap 时原样返回；超出部分按 log 压缩，保证单调且连续。 */
export function compressCps(r, cap) {
  if (!Number.isFinite(r) || r <= 0) return 0;
  if (!Number.isFinite(cap) || cap <= 0 || r <= cap) return r;
  return cap * (1 + Math.log(1 + r / cap));
}
