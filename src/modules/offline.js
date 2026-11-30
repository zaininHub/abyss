import { S } from '../state.js';
import { computeCps, offlineEffRate, offlineCap, addEp, addRp, addDm, addPt, epStorageCap } from './economy.js';
import { offlineSettleOf } from '../core/offlineMath.js'; // v4.6.2：离线算术纯函数层

export function applyOffline(st = S) {
  const now = Date.now();
  const dt = (now - (st.lastSeen || now)) / 1000;
  if (dt < 60) return null;
  // v4.6.2 重构：算术走 core/offlineMath.js，记账仍在本模块（addEp 写 runEarned/allTimeEp/任务累加器）。
  const cps = computeCps();
  const plan = offlineSettleOf({ dtSec: dt, capSec: offlineCap(), cps, effRate: offlineEffRate(), ep: st.ep, epCap: epStorageCap() });
  const eff = plan.effSec;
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
  const hours = eff / 3600;
  let bonusRp = 0;
  // v4.2.4 反馈②：离线 RP 小时奖随「远程协作」一并解锁——未研究科技时整段离线结算为 0，
  //   与「离线收益默认 0，升级后才有」口径一致（避免 EP 没了、RP 却照发的半解锁态）。
  if (st.tech && st.tech.offline1 && hours >= 1) {
    bonusRp = Math.floor(hours * 2 * (st.runTalent === 'fortunate' ? 2 : 1));
    if (bonusRp > 0) addRp(bonusRp); // v2.8.27 ②：RP 上限
  }
  // v4.0.5：把本次离线入账对任务累加器的影响整体回退（离线冻结口径，见上方 v2.6.6 注释）。
  //   放在早退判断之前——实发不足 1 EP 时也会被记一笔，不能漏。
  if (st._gainRes) {
    for (const [k, before] of Object.entries(g0)) {
      if ((st._gainRes[k] || 0) > before) st._gainRes[k] = before;
    }
  }
  if (gain < 1 && bonusRp === 0) return null;
  st.lastOfflineSec = Math.floor(eff);
  st.lastOfflineGain = gain;
  st.offHistory.unshift({ t: now, sec: Math.floor(eff), ep: gain });
  if (st.offHistory.length > 10) st.offHistory.pop();
  return { gain, projDone, bonusRp, dt };
}

export function renderOfflinePanel(container, st = S) {
  if (!container) return;
  const hours = offlineCap() / 3600;
  const effRate = offlineEffRate(); // v3.2.4 反馈⑤：含离线协议研究加成，升级后即时反映
  // v2.4.1：离线预期不再动态展示（原按当前 cps/EP 存量换算动态数字，数值跳动造成「没定数」观感）；
  // 改为静态口径说明，实际收益在回程离线结算时一次性落账（经 addEp，受 EP 存储上限约束）。
  // v4.6.1 反馈：暂停界面只保留效率/上限与离线升级——收益口径与历史明细都不在此罗列
  //   （回程结算明细属于结算弹窗职责，暂停页不重复展示）。
  container.innerHTML = `<div class="off-stat"><span>当前离线效率</span><b>${Math.round(effRate * 100)}%</b></div>
    <div class="off-stat"><span>离线上限</span><b>${hours} 小时</b></div>
    <div style="margin:10px 0 6px;font-size:11px;color:var(--text-2)">离线升级</div>
    <div id="offline-upg-list"></div>`;
}
