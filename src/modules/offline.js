import { S } from '../state.js';
import { computeCps, offlineEffRate, offlineCap, addEp, addRp, epStorageCap } from './economy.js';
import { offlineSettleOf } from '../core/offlineMath.js'; // v4.6.2：离线算术纯函数层
import { gameNow, fmtGameDaySpan, SEC_PER_DAY } from '../core/time.js';
import { returnGiftOf, grantReturnGift, returnGiftLeftDays, RETURN_GIFT_TIERS } from '../core/returnGift.js'; // v5.1.8 回归礼包

// v5.1.8：离线结算 = 「补一笔 EP」+「回归礼包（限时产出加成）」，不再有可购买的离线升级。
//   离线时长必须用真实时间（游戏钟在离线期间冻结），但所有对外展示一律折算成游戏天。
export function applyOffline(st = S) {
  const now = Date.now();
  const dt = (now - (st.lastSeen || now)) / 1000;
  if (dt < 60) return null;
  // v4.6.2 重构：算术走 core/offlineMath.js，记账仍在本模块（addEp 写 runEarned/allTimeEp/任务累加器）。
  const cps = computeCps();
  const plan = offlineSettleOf({ dtSec: dt, capSec: offlineCap(), cps, effRate: offlineEffRate(), ep: st.ep, epCap: epStorageCap() });
  const eff = plan.effSec;
  const days = eff / SEC_PER_DAY; // 折算游戏天（1 游戏天 = 600 在线秒）
  let gain = 0;
  // v4.0.5：v2.6.6 的口径「离线不增加任务进度」必须显式守住——addEp/addRp 从 v3.12.13 起
  //   会顺带记任务累加器（_gainRes），若不回退，离线一夜回来会让限时任务凭空完成/过期前爆满。
  const g0 = { ep: (st._gainRes && st._gainRes.ep) || 0, rp: (st._gainRes && st._gainRes.rp) || 0 };
  if (cps > 0) {
    const raw = cps * eff * offlineEffRate(); // v3.2.4 反馈⑤：统一口径（含离线协议研究 +12%/级）
    // v2.1 拍板口径：离线收益受 EP 存储上限约束（防止离线一夜直接爆仓），
    // 统一走 addEp 入口，实发与预览同口径
    gain = addEp(raw);
    if (gain > 0) st.gotOffline = true;
  }
  // v2.6.6 ①：离线不增加任务进度——离线期间任务冻结（剩余时间不消耗、不到期结算、不补发新任务）
  const projDone = 0;
  // v5.1.8：RP 奖改游戏天口径——每 3 游戏天 +1 RP（折算上限 48 游戏天 = 16 RP，与旧 2 RP/小时同量级）。
  //   与 EP 一并随「远程协作」解锁，避免 EP 没了、RP 却照发的半解锁态。
  let bonusRp = 0;
  if (st.tech && st.tech.offline1 && days >= 3) {
    bonusRp = Math.floor(days / 3) * (st.runTalent === 'fortunate' ? 2 : 1);
    if (bonusRp > 0) addRp(bonusRp); // v2.8.27 ②：RP 上限
  }
  // v5.1.8 回归礼包：档位按真实离线时长折算（不受 EP 截断影响），已有更强礼包时不覆盖。
  const gift = returnGiftOf(dt);
  const granted = grantReturnGift(st, gift, gameNow(st));
  // v4.0.5：把本次离线入账对任务累加器的影响整体回退（离线冻结口径，见上方 v2.6.6 注释）。
  //   放在早退判断之前——实发不足 1 EP 时也会被记一笔，不能漏。
  if (st._gainRes) {
    for (const [k, before] of Object.entries(g0)) {
      if ((st._gainRes[k] || 0) > before) st._gainRes[k] = before;
    }
  }
  if (gain < 1 && bonusRp === 0 && !granted) return null;
  st.lastOfflineSec = Math.floor(eff);
  st.lastOfflineGain = gain;
  st.offHistory.unshift({ t: now, sec: Math.floor(eff), ep: gain });
  if (st.offHistory.length > 10) st.offHistory.pop();
  return { gain, projDone, bonusRp, dt, days: Math.floor(days), gift: granted ? gift : null };
}

// v5.1.8：面板只讲三件事——当前效率、折算上限、礼包档位；离线升级列表已整条下线。
export function renderOfflinePanel(container, st = S) {
  if (!container) return;
  const capDays = Math.round(offlineCap() / SEC_PER_DAY);
  const effRate = offlineEffRate(); // v3.2.4 反馈⑤：含离线协议研究加成，升级后即时反映
  const locked = !(st.tech && st.tech.offline1);
  const leftDays = returnGiftLeftDays(st, gameNow(st));
  const giftLine = leftDays > 0
    ? `<div class="off-stat"><span>回归礼包</span><b>×${st.returnGift.mult.toFixed(1)} · 剩 ${fmtGameDaySpan(leftDays)}</b></div>`
    : '';
  container.innerHTML = `<div class="off-stat"><span>当前离线效率</span><b>${Math.round(effRate * 100)}%</b></div>
    <div class="off-stat"><span>离线折算上限</span><b>${fmtGameDaySpan(capDays)}</b></div>
    ${giftLine}
    ${locked ? '<div style="margin:8px 0;font-size:11px;color:var(--text-3)">研究「远程协作」后，离线收益才生效</div>' : ''}
    <div style="margin:10px 0 6px;font-size:11px;color:var(--text-2)">回归礼包</div>
    <div style="font-size:11px;line-height:1.9;color:var(--text-2)">
      离线满 1 游戏天起，回来额外获得限时产出加成（最长 5 游戏天）：<br>
      ${RETURN_GIFT_TIERS.slice().reverse().map(t => `${t.minDays} 游戏天 · ×${t.mult.toFixed(1)} · 持续 ${t.days} 天`).join('<br>')}
    </div>`;
}
