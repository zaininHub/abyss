// v5.2.0：深渊赛车转化器——DM → 余烬（用户 12-11 反馈 11）。
//
// 语义：
//   · 解锁条件 = 已出车（车队 ≥ 1 辆）且已见过深渊物质；
//   · 开关（S.rig.on）决定转化器是否运行；投资档位（S.rig.invest 1~10）决定每天烧多少 DM；
//   · 产出与消耗同时按游戏天推进，缺料时按实有 DM 等比折算（不埋暗值、不吞进度）；
//   · 转化器本身不碰 EP：EP 只花在漂移费（车队出车）上，科技「漂移省油」降的是这笔单价。
import { S, save } from '../state.js';
import { SEC_PER_DAY } from '../core/time.js';
import { fmt, spendRes } from './economy.js';
import { dirty, log } from '../core/runtime.js';
import { converterUnlocked } from './threadBinding.js';
import { RIG, clampInvest, rigDmPerDay, rigEmberPerDay, rigEpDiscount, rigTechDays } from '../data/rig.js';
import { startTimed, timedDone, timedPct, timedRemainDays } from '../core/timed.js'; // v5.2.0：科技研发工期统一口径

/** 幂等建账：rig 是本局字段（随晋升重置），旧档缺省补默认。 */
export function ensureRig(st = S) {
  if (!st.rig || typeof st.rig !== 'object') st.rig = { on: false, invest: 1 };
  st.rig.on = st.rig.on === true;
  st.rig.invest = clampInvest(st.rig.invest);
  if (st.rig.state !== 'run' && st.rig.state !== 'starved' && st.rig.state !== 'idle') st.rig.state = 'idle';
  // 研发记录：非法/残缺一律清空（不做「补一天工期」之类的静默兜底）。
  const rs = st.rig.research;
  const okRs = rs && typeof rs === 'object' && typeof rs.id === 'string'
    && Number.isFinite(rs.durDays) && rs.durDays > 0 && Number.isFinite(rs.startMs);
  if (!okRs && rs !== null && rs !== undefined) st.rig.research = null;
  if (!okRs && rs === undefined) st.rig.research = null;
  return st.rig;
}

export function rigUnlocked(st = S) {
  return converterUnlocked('vehicles', st) && !!(st.resDiscovered && st.resDiscovered.dm);
}

/** 引擎/省油科技的当前等级（一次性 DM 科技按 S.upgrades 计数）。 */
export function rigTechLv(id, st = S) {
  return (st.upgrades && st.upgrades[id]) || 0;
}

export function rigRates(st = S) {
  const rig = ensureRig(st);
  const engine = rigTechLv('rig_engine', st);
  return {
    invest: rig.invest,
    dmPerDay: rigDmPerDay(rig.invest),
    emberPerDay: rigEmberPerDay(rig.invest, engine),
    epDiscount: rigEpDiscount(rigTechLv('rig_econ', st)),
    engineLv: engine,
    econLv: rigTechLv('rig_econ', st),
  };
}

// v5.2.0：开关与滑块只改状态并落盘，不置 dirty——拖动滑块时整表重建会让 range 失焦，
//   界面更新由 rig 面板自己的原地刷新（refreshRigBox）负责。
export function setRigOn(on) {
  const rig = ensureRig();
  rig.on = !!on;
  if (!rig.on) rig.state = 'idle';
  save(S);
  refreshRigBox();
  return { ok: true, on: rig.on };
}

export function setRigInvest(n) {
  const rig = ensureRig();
  rig.invest = clampInvest(n);
  save(S);
  refreshRigBox();
  return { ok: true, invest: rig.invest };
}

// ---------- 科技研发（付 DM 起研 → 游戏天工期 → 到点生效）----------
export function rigResearch(st = S) {
  const rig = ensureRig(st);
  return rig.research || null;
}

export function rigResearching(id, st = S) {
  const r = rigResearch(st);
  return !!r && r.id === id;
}

/** 起研：调用方负责已扣 DM。同时只能研发一项（与星际探索「同一时间只能研读一篇」同口径）。 */
export function startRigResearch(u, lv, st = S) {
  if (!u || !rigTechDays(u.id)) return { ok: false, reason: '该科技无需研发' };
  if (rigResearch(st)) return { ok: false, reason: '已有科技在研发中' };
  const rec = startTimed(st, rigTechDays(u.id));
  if (!rec) return { ok: false, reason: '研发工期缺失' };
  ensureRig(st).research = { id: u.id, lv: Math.max(0, lv | 0), ...rec };
  save(S);
  return { ok: true, days: rec.durDays };
}

/** 研发进度（0~100 / 剩余天数），供面板与原地刷新共用。 */
export function rigResearchProgress(st = S) {
  const r = rigResearch(st);
  if (!r) return null;
  return { id: r.id, pct: timedPct(r, st), remainDays: timedRemainDays(r, st), done: timedDone(r, st) };
}

/**
 * 每帧结算：按游戏天比例烧 DM 换余烬。
 * 返回本帧实际转化的 { dm, ember }（供调试/测试直读）。
 */
export function stepRig(dt, st = S) {
  const out = { dm: 0, ember: 0, done: null };
  if (!rigUnlocked(st)) return out;
  const rig = ensureRig(st);
  // 研发结算是独立时钟：与开关无关（关着车也能继续研发），到点即生效。
  if (rig.research && timedDone(rig.research, st)) {
    st.upgrades = st.upgrades || {};
    st.upgrades[rig.research.id] = Math.max(0, rig.research.lv | 0) + 1;
    out.done = rig.research.id;
    rig.research = null;
    dirty.shop = true;
    save(S);
  }
  if (!rig.on) return out;
  const rates = rigRates(st);
  if (!(rates.dmPerDay > 0)) return out;
  const dayShare = Math.max(0, Number(dt) || 0) / SEC_PER_DAY;
  if (!(dayShare > 0)) return out;
  const wantDm = rates.dmPerDay * dayShare;
  const haveDm = st.dm || 0;
  const takeDm = Math.min(haveDm, wantDm);
  if (!(takeDm > 0)) {
    rig.state = 'starved';
    return out;
  }
  rig.state = takeDm + 1e-9 < wantDm ? 'starved' : 'run';
  st.dm = haveDm - takeDm;
  spendRes('dm', takeDm);
  const gain = takeDm * (rates.emberPerDay / rates.dmPerDay);
  st.riftEmber = (st.riftEmber || 0) + gain;
  dirty.riftTab = true;
  out.dm = takeDm; out.ember = gain;
  return out;
}

// ---------- 面板原地刷新（不重建 DOM，避免滑块失焦）----------
export function refreshRigBox() {
  if (typeof document === 'undefined') return;
  const box = document.getElementById('rig-box');
  if (!box) return;
  const rates = rigRates();
  const rig = ensureRig();
  const set = (sel, txt) => { const el = box.querySelector(sel); if (el) el.textContent = txt; };
  set('[data-rig-out-invest]', `×${rates.invest}`);
  set('[data-rig-out-dm]', `-${fmt(rates.dmPerDay)} DM`);
  set('[data-rig-out-ember]', `+${fmt(rates.emberPerDay)} 余烬`);
  set('[data-rig-out-state]', rigStatusText());
  const sl = box.querySelector('[data-rig-invest]');
  if (sl && Number(sl.value) !== rates.invest) sl.value = String(rates.invest);
  const sw = box.querySelector('[data-rig-toggle]');
  if (sw) {
    sw.classList.toggle('on', rig.on);
    sw.setAttribute('aria-checked', rig.on ? 'true' : 'false');
    const lb = sw.querySelector('.ui-switch-label');
    if (lb) lb.textContent = rig.on ? '赛车开' : '赛车关';
  }
  const speed = box.querySelector('[data-rig-out-speed]');
  if (speed) speed.textContent = `×${(1 + RIG.enginePerLv * rates.engineLv).toFixed(2)}`;
  const fee = box.querySelector('[data-rig-out-fee]');
  if (fee) fee.textContent = `×${rates.epDiscount.toFixed(2)}`;
  // 研发进度条原地刷新
  const bar = box.querySelector('[data-rig-research-bar]');
  const pr = rigResearchProgress();
  if (bar && pr) {
    const i = bar.querySelector('i');
    if (i) i.style.width = `${pr.pct.toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', pr.pct.toFixed(1));
    const lbl = bar.querySelector('.gd-bar-label');
    if (lbl) lbl.textContent = `研发中 · 剩余 ${fmtRemainDaysClient(pr.remainDays)}`;
  }
}

function fmtRemainDaysClient(d) {
  const v = Math.max(0, Number(d) || 0);
  return `${v > 0 && v < 0.1 ? 0.1 : v.toFixed(1)} 天`;
}

/** 转化器缺料/恢复的一次性日志（只在状态翻转时写，避免刷屏）。 */
let lastStarved = false;
export function noteRigState() {
  const rig = ensureRig();
  const starved = rig.on && rig.state === 'starved';
  if (starved && !lastStarved) log(`[深渊] 赛车缺料：深渊物质不足，转化暂停（出车或补 DM 后自动恢复）`, 'warn');
  if (!starved && lastStarved) log(`[深渊] 赛车恢复运转`, 'good');
  lastStarved = starved;
}

export function rigStatusText(st = S) {
  const rig = ensureRig(st);
  if (!rig.on) return '已收车';
  if (rig.state === 'starved') return '缺料 · 暂停';
  return `运转中 · ${fmt(rigDmPerDay(rig.invest))} DM/天`;
}

export { RIG };
