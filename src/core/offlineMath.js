// v4.6.2 重构·纯函数化（第二刀）：离线结算算术。
//
// 为什么拆：applyOffline 里「有效时长 → 原始收益 → 受存储上限截断」三段逻辑混着状态与记账，
//   结算弹窗/未来的离线预览都要复算同一口径，容易各写一份漂移。
//   这里只做算术，入参显式；记账（runEarned/allTimeEp/任务累加器回退）仍留在 offline.js。

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @param {object} p
 * @param {number} p.dtSec   真实离线秒数
 * @param {number} p.capSec  离线上限秒数
 * @param {number} p.cps     当前产出/秒
 * @param {number} p.effRate 离线效率（0~1，含离线协议）
 * @param {number} p.ep      当前 EP
 * @param {number} p.epCap   EP 存储上限
 * @returns {{effSec:number, raw:number, gain:number, capped:boolean}}
 */
export function offlineSettleOf({ dtSec = 0, capSec = 0, cps = 0, effRate = 0, ep = 0, epCap = Infinity }) {
  const dt = Number(dtSec) || 0;
  if (!(dt >= 60)) return { effSec: 0, raw: 0, gain: 0, capped: false };
  const effSec = clamp(dt, 0, Number(capSec) || 0);
  const raw = Math.max(0, (Number(cps) || 0) * effSec * (Number(effRate) || 0));
  const room = Math.max(0, (Number(epCap) || 0) - (Number(ep) || 0));
  const gain = Math.max(0, Math.min(raw, room));
  return { effSec, raw, gain, capped: raw > room };
}
