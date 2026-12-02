// v1.3 模块 D 第 2 层：载具持续采集 DM（每 60s 确定性到账）
// v2.4：不再概率掷骰——每 60s 按 collectVehicleDm() 确定性数值到账（小数累加，页头显示与到账同口径）
// 数值与档位表在 BALANCE.vehicles；产出 vehicleDmPerMin()/collectVehicleDm() 在 economy.js（纯读侧）
import { S } from '../state.js';
import { BALANCE } from '../data/balance.js';
import { vehicleDmPerMin, vehicleEpPerDm, dmCap } from './economy.js';
import { addDm, fmt } from './economy.js'; // v2.8.27 ②：DM 上限
import { converterEnabled } from './threadBinding.js'; // v3.3.4 反馈①：开关统一口径
import { ledgerTake, ledgerPeek } from '../core/flowEngine.js'; // v4.6.25 反馈③：探采扣费并入帧内流水

let logFn = null;
export function setVehicleLogFn(fn, st = S) { logFn = fn; }

export { vehicleDmPerMin };

// v3.3.8 反馈①：改为**连续结算**（每帧按 EP/s 扣、DM/s 入账）——不再有「周期」概念。
// v4.6.52 反馈①：欠供语义——EP 买不起整轮需求（budgetDm < wantDm）时停产：剩余 EP 被
//   需求吸收钉 0、DM 产出 0；不按比例折算，欠供/恢复由速率比较唯一决定（无横跳），
//   EP 回升超过需求自动恢复。DM 按剩余容量钳制（装不下就不买），永不为溢出量付费。
export function tickVehicleCollect(dt, st = S) {
  if (!converterEnabled('vehicles')) { st.vehCollectTimer = 0; return false; } // v3.3.4 反馈①：统一口径
  const perMin = vehicleDmPerMin(st);
  if (perMin <= 0) { st.vehCollectTimer = 0; return false; } // 无载具不采集
  if (st._probeAutoPaused) st._probeAutoPaused = false; // v3.2.2：旧档自动暂停标记清理（机制已废除）
  st.vehCollectTimer = (st.vehCollectTimer || 0) + dt; // 兼容旧档字段（仅计时展示用）
  const room = Math.max(0, dmCap(st) - (st.dm || 0));
  if (room <= 1e-9) { st._dmFull = true; return false; } // DM 满仓：停止采集也不扣 EP
  st._dmFull = false;
  const epPerDm = vehicleEpPerDm(st);
  // v4.6.25 反馈③：可动用额度 = 余额 + 帧内流水净水位——与产出同帧互抵，不再把帧中余额瞬扣到 0
  //   （此前探采在 FRAME 段直扣余额，批处理下产出要等帧尾 settle 落账 → ch4 前期 ep 恒 ≈0、
  //   scribble 永远差一步买不起，经济冻结在 cps≈7.5）。
  const epNow = (st.ep || 0) + ledgerPeek('ep');
  const budgetDm = epPerDm > 0 ? epNow / epPerDm : Infinity; // 当前 EP 还能买多少 DM
  const wantDm = Math.min((perMin / 60) * dt, room);
  if (budgetDm < wantDm - 1e-12) { // v4.6.52：欠供——吸收剩余 EP（钉 0）后停产，不折算产出
    const absorbed = Math.max(0, Math.min(epNow, wantDm * epPerDm));
    if (absorbed > 1e-12) ledgerTake('ep', absorbed);
    return false;
  }
  ledgerTake('ep', wantDm * epPerDm);
  addDm(wantDm, st); // v2.8.27 ②：DM 存储上限（星尘金库扩容）
  return true;
}
