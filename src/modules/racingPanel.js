// v5.2.1：深渊「赛车」类目面板。
//
// 展示纪律（用户 12-11）：颜色含义只在类目顶部说一次；卡片内的四态只出现 4 个彩色数字，
//   不写标签、不写解释性文案。
// v5.2.21（用户 12-15 第 5 轮反馈）：
//   · 动作图标（🏁 参赛 / 🔧 维护）放大并移到卡片右上角（与档位名同一行），区分可点（亮）与不可点（灰、禁用）；
//   · 悬浮文案全部精简成一行（如「参赛：6 天 · 耗 2 DM」/ 不可点时直接写原因「无空闲车」）；
//   · 自动参赛与自动维护同构：都是 P房升级项（#dm-shop 的 race_auto / race_auto_maint），
//     买下后顶栏 .race-top 出现无文字滑块（🏁 / 🔧 + 开关，默认关），开启后对应动作图标隐藏；
//   · 卡片进度条用 .gd-bar-compact 加高到能完整显示「剩余 X 天」。
// 交互纪律：容器级一次委托 + 结构签名判定重建，避免每帧重建让按钮失焦；
//   计时进度条走 core/timed.js 原地刷新（游戏天、一位小数）。
import { S } from '../state.js';
import { fmt, fmtRes } from './economy.js';
import { gdBar, fmtRemainDays, timedRemainDays } from '../core/timed.js';
import { toast, dirty } from '../core/runtime.js';
import { switchHtml } from '../core/uiSwitch.js';
import { RACE, RACE_TIERS } from '../data/racing.js';
import { MEM_ICON } from '../data/resources.js';
import {
  ensureRacing, pitUnlocked, delveUnlocked, racesOpen, autoRaceUnlocked, autoRaceOn, setAutoRaceOn,
  autoMaintUnlocked, autoMaintOn, setAutoMaint, raceTierUnlocked, raceTierUnlockProgress, raceTierVisible,
  raceCounts, raceTotalCounts, raceProgressSummary, raceStatusList, raceExpectedEmberTotal, raceCarCost, raceActState, raceMemCap,
  buyRaceCar, buyRaceMem, unlockAutoRace,
  startRace, maintainRace,
} from './racing.js';

// v5.2.22（用户 12-15 第 6 轮反馈）：
//   · 四态图例行不再占位——说明收进标题「赛车」的悬浮窗（文案精简）；
//   · 图标按钮的置灰态改作用在内层图标（不再给 button 加 opacity/filter），
//     避免悬浮气泡跟着变半透明、被下方数字「盖住」；
//   · 内存购买按钮文案精简、去掉悬浮气泡。
let _sig = '';
let _pitSig = '';

/** 卡片四色数字依次对应的状态；说明在状态灯区常驻展示。 */
const LEGEND = Object.freeze([
  ['racing', '比赛中'], ['idle', '空闲'], ['rest', '休息'], ['maint', '待维护'],
]);
const RACE_STATE_LABEL = Object.freeze({ idle: '空闲', racing: '比赛中', rest: '休息', maint: '待维护' });

// ---- v5.2.21：悬浮文案精简成一行 ----
/** 内存说明：v5.3.2 移除括号内各档消耗，只保留用途。 */
function memTip() {
  return '内存：维护消耗';
}

function startTip(t, act) {
  return act.canStart ? `参赛：${t.raceDays} 天 · 耗 ${fmt(t.raceDm)} DM` : `参赛：${act.startReason}`;
}
function maintTip(t, act) {
  return act.canMaint ? `维护：${t.maintDays} 天 · 耗 ${t.memPerMaint} 内存` : `维护：${act.maintReason}`;
}

function cardHtml(t, st) {
  const arOn = autoRaceOn(st); // 全局自动参赛滑块：开启后所有卡片「参赛」图标隐藏
  const amOn = autoMaintOn(st); // 全局自动维护滑块：开启后所有卡片「维护」图标隐藏
  const act = raceActState(t.id, st);
  // v5.3.2（用户 12-16）：多车接力成一条总进度，条内只显示总剩余天数。
  const ps = raceProgressSummary(t.id, st);
  const bar = ps.cars
    ? gdBar(ps.pct, `剩余 ${fmtRemainDays(ps.remainDays)}`, 'gd-bar-compact', `data-race-bar="${t.id}"`)
    : '';
  // v5.4.3：逐车状态行——所有车（含空闲/休息/待维护/候场）都显示；每辆车用编号命名，档位由卡片标题表达。
  const carRows = raceStatusList(t.id, st).map(c => {
    const label = c.queued ? '候场' : (RACE_STATE_LABEL[c.state] || c.state);
    const eta = c.state === 'racing' && Number.isFinite(c.remainDays) ? `剩余 ${fmtRemainDays(c.remainDays)}` : '';
    return `<div class="race-car-state ${c.state}${c.queued ? ' queued' : ''}" data-race-car="${t.id}:${c.idx}">
      <i></i><span class="race-car-level">${c.idx + 1}号车</span><span class="race-car-state-label">${label}</span><span class="race-car-eta">${eta}</span>
    </div>`;
  }).join('');
  const carsHtml = carRows ? `<div class="race-cars">${carRows}</div>` : '';
  // v5.2.21：图标放大、区分可点/不可点（disabled + .cant 置灰），说明精简成一行。
  // v5.2.22：图标包进 .race-ico-ico——置灰只作用于图标本身，悬浮气泡保持不透明可读。
  const startBtn = !arOn
    ? `<button class="race-ico-btn${act.canStart ? '' : ' cant'}" data-race-start="${t.id}" data-race-cost="${t.raceDm}" data-tip="${startTip(t, act)}" aria-label="参赛"${act.canStart ? '' : ' disabled'}><span class="race-ico-ico">🏁</span></button>`
    : '';
  const maintBtn = !amOn
    ? `<button class="race-ico-btn${act.canMaint ? '' : ' cant'}" data-race-maint="${t.id}" data-race-cost="0" data-tip="${maintTip(t, act)}" aria-label="维护"${act.canMaint ? '' : ' disabled'}><span class="race-ico-ico">🔧</span></button>`
    : '';
  const acts = startBtn || maintBtn ? `<div class="race-acts">${startBtn}${maintBtn}</div>` : '';
  return `<div class="race-card" data-race-tier="${t.id}">
    <div class="race-head"><b>${t.name}</b>${acts}</div>
    ${bar}
    ${carsHtml}
  </div>`;
}

function visibleTiers(st) {
  return RACE_TIERS.filter(t => raceTierVisible(t.id, st));
}

function buildHtml(st) {
  const r = ensureRacing(st);
  const cap = raceMemCap(st);
  const memFull = r.mem >= cap;
  const tc = raceTotalCounts(st);
  const expected = raceExpectedEmberTotal(st);
  // v5.2.21：自动参赛 / 自动维护都是 P房升级项解锁后的顶栏无文字滑块（图标 + 开关，说明走悬浮气泡）。
  const arU = autoRaceUnlocked(st);
  const amU = autoMaintUnlocked(st);
  return `<div class="race-wrap">
    <div class="race-top">
      <span class="race-mem" data-tip="${memTip()}">${MEM_ICON} 内存 <b data-race-mem>${r.mem}</b>/<span data-race-mem-cap>${cap}</span></span>
      <button class="btn tiny${memFull ? ' cant' : ''}" data-race-mem-buy="1" data-race-cost="${RACE.memDmCost}" aria-label="购买 1 份内存（${fmt(RACE.memDmCost)} DM）"${memFull ? ' disabled' : ''}>${memFull ? '已满' : `+1 · ${fmt(RACE.memDmCost)} DM`}</button>
      ${arU ? `<span class="race-top-switch" data-tip="自动参赛：空闲车自动上场"><span class="race-top-ico">🏁</span>${switchHtml({ on: autoRaceOn(st), attrs: 'data-race-auto-toggle="1"', aria: '自动参赛开关' })}</span>` : ''}
      ${amU ? `<span class="race-top-switch" data-tip="自动维护：满场自动维护"><span class="race-top-ico">🔧</span>${switchHtml({ on: autoMaintOn(st), attrs: 'data-race-automaint-toggle="1"', aria: '自动维护开关' })}</span>` : ''}
    </div>
    <div class="race-dash">
      <div class="race-lights" aria-label="赛车状态灯">
        ${LEGEND.map(([k, label]) => `<span class="race-light ${k}" data-race-light="${k}" data-tip="${label}"><i></i>${label}<b data-race-light-n="${k}">${tc[k]}</b></span>`).join('')}
      </div>
      <span class="race-expected" data-tip="当前在途赛车全部胜出的期望收益（按当前胜率与余烬倍率估算）">预计余烬 <b data-race-expected>${fmtRes(expected)}</b></span>
    </div>
    <div class="race-grid">${visibleTiers(st).map(t => cardHtml(t, st)).join('')}</div>
  </div>`;
}

// ---- v5.2.18：P房购车列表（购车按钮在 P房；自动参赛/维护已归 P房升级商店 #dm-shop） ----
function pitShopHtml(st) {
  const r = ensureRacing(st);
  const dm = Number(st.dm) || 0;
  return visibleTiers(st).map(t => {
    const owned = r.cars[t.id].length;
    const cost = raceCarCost(t.id, st);
    const full = owned >= RACE.carCap;
    const cant = dm < cost || full;
    return `<div class="item race-pit-car${cant ? ' cant' : ''}" data-pit-car="${t.id}">
      <div class="name"><span>${t.name}</span><span class="count mono">已有 ×${owned}</span></div>
      <div class="cost mono" style="color:var(--purple)">${fmt(cost)} DM</div>
      ${full
        ? `<span class="count mono">已满 ${RACE.carCap}/${RACE.carCap}</span>`
        : `<button class="btn tiny${cant ? ' cant' : ''}" data-race-buy="${t.id}" data-race-cost="${cost}"${cant ? ' disabled' : ''}>购车</button>`}
    </div>`;
  }).join('');
}

/** P房购车列表结构签名：显示档位 + 各档已购数量（DM 可负担性走原地刷新）。 */
function pitSig(st) {
  const r = ensureRacing(st);
  return RACE_TIERS.map(t => `${t.id}:${raceTierVisible(t.id, st) ? 1 : 0}:${r.cars[t.id].length}`).join('|');
}

function refreshPitShop(host, st) {
  const dm = Number(st.dm) || 0;
  const r = ensureRacing(st);
  host.querySelectorAll('[data-race-cost]').forEach(btn => {
    const tier = btn.dataset.raceBuy;
    const full = tier ? (r.cars[tier] || []).length >= RACE.carCap : false;
    const cant = dm < Number(btn.dataset.raceCost) || full;
    if (tier) btn.textContent = full ? `已满 ${RACE.carCap}/${RACE.carCap}` : '购车';
    btn.classList.toggle('cant', cant);
    btn.disabled = cant;
    if (tier) {
      const card = btn.closest('.race-pit-car');
      if (card) card.classList.toggle('cant', cant);
    }
  });
}

/** 结构签名：只含会改变 HTML 结构的量；计时进度不计入（单独原地刷新）。 */
function signature(st) {
  const r = ensureRacing(st);
  const parts = [pitUnlocked(st) ? 1 : 0, delveUnlocked(st) ? 1 : 0, raceMemCap(st),
    autoRaceUnlocked(st) ? 1 : 0, autoRaceOn(st) ? 1 : 0,
    autoMaintUnlocked(st) ? 1 : 0, autoMaintOn(st) ? 1 : 0];
  for (const t of RACE_TIERS) {
    const c = raceCounts(t.id, st);
    const act = raceActState(t.id, st);
    parts.push(c.racing, c.idle, c.rest, c.maint, raceProgressSummary(t.id, st).cars,
      raceTierVisible(t.id, st) ? 1 : 0, act.canStart ? 1 : 0, act.canMaint ? 1 : 0,
      act.startReason, act.maintReason);
  }
  return parts.join('|');
}

function refreshInPlace(st, container) {
  const r = ensureRacing(st);
  const memEl = container.querySelector('[data-race-mem]');
  if (memEl && memEl.textContent !== String(r.mem)) memEl.textContent = String(r.mem);
  const cap = raceMemCap(st);
  const capEl = container.querySelector('[data-race-mem-cap]');
  if (capEl && capEl.textContent !== String(cap)) capEl.textContent = String(cap);
  const memBuy = container.querySelector('[data-race-mem-buy]');
  if (memBuy) {
    const full = r.mem >= cap;
    memBuy.disabled = full;
    memBuy.classList.toggle('cant', full);
    const label = full ? '已满' : `+1 · ${fmt(RACE.memDmCost)} DM`;
    if (memBuy.textContent !== label) memBuy.textContent = label;
  }
  const tc = raceTotalCounts(st);
  for (const [k] of LEGEND) {
    const el = container.querySelector(`[data-race-light-n="${k}"]`);
    if (el && el.textContent !== String(tc[k])) el.textContent = String(tc[k]);
  }
  const exEl = container.querySelector('[data-race-expected]');
  if (exEl) {
    const expected = fmtRes(raceExpectedEmberTotal(st));
    if (exEl.textContent !== expected) exEl.textContent = expected;
  }
  for (const t of RACE_TIERS) {
    const ps = raceProgressSummary(t.id, st);
    const bar = container.querySelector(`[data-race-bar="${t.id}"]`);
    if (bar) {
      const i = bar.querySelector('i');
      if (i) i.style.width = `${ps.pct.toFixed(1)}%`;
      bar.setAttribute('aria-valuenow', ps.pct.toFixed(1));
      const lb = bar.querySelector('.gd-bar-label');
      if (lb) lb.textContent = `剩余 ${fmtRemainDays(ps.remainDays)}`;
    }
    for (const row of container.querySelectorAll(`[data-race-car^="${t.id}:"]`)) {
      const idx = Number(row.dataset.raceCar.split(':')[1]);
      const car = (r.cars[t.id] || [])[idx];
      const eta = row.querySelector('.race-car-eta');
      if (!eta) continue;
      eta.textContent = car && car.s === 'racing' && car.task ? `剩余 ${fmtRemainDays(timedRemainDays(car.task, st))}` : '';
    }
  }
}

function bind(container) {
  if (!container || container.dataset.raceBound === '1') return;
  container.dataset.raceBound = '1';
  container.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (!b || !container.contains(b) || b.disabled) return;
    const d = b.dataset;
    let res = null;
    if (d.raceBuy) res = buyRaceCar(d.raceBuy);
    else if (d.raceStart) res = startRace(d.raceStart);
    else if (d.raceMaint) res = maintainRace(d.raceMaint);
    else if (d.raceAuto) res = unlockAutoRace(d.raceAuto);
    else if (d.raceAutoToggle) res = { ok: setAutoRaceOn(!autoRaceOn(S), S), reason: '自动参赛未解锁' };
    else if (d.raceMemBuy) res = buyRaceMem(1);
    else if (d.raceAutomaintToggle) res = { ok: setAutoMaint(!autoMaintOn(S)), reason: '自动维护未解锁' };
    else return;
    if (res && !res.ok) toast(res.reason);
    dirty.riftTab = true;
    _sig = '';
    _pitSig = '';
    // 赛车面板与 P房购车列表同帧重绘（事件源可能来自 P房 #race-car-shop）
    renderRacingPanel(document.getElementById('race-panel') || container);
  });
}

export function renderRacingPanel(container) {
  if (typeof document === 'undefined' || !container) return;
  const shown = pitUnlocked(S);
  container.style.display = shown ? '' : 'none';
  const pitHost = document.getElementById('race-car-shop');
  if (!shown) {
    if (container.innerHTML) container.innerHTML = '';
    _sig = '';
    if (pitHost && pitHost.innerHTML) pitHost.innerHTML = '';
    _pitSig = '';
    return;
  }
  bind(container);
  const sig = signature(S);
  if (sig !== _sig || !container.firstElementChild) {
    container.innerHTML = buildHtml(S);
    _sig = sig;
  }
  refreshInPlace(S, container);
  // v5.2.18：P房购车列表（原卡片内购车按钮迁入）；随 P房折叠显隐，不在此改写 host 的 display。
  if (pitHost) {
    bind(pitHost);
    const psig = pitSig(S);
    if (psig !== _pitSig || !pitHost.firstElementChild) {
      pitHost.innerHTML = pitShopHtml(S);
      _pitSig = psig;
    }
    refreshPitShop(pitHost, S);
  }
}

/** QA / 自动玩家：不依赖 DOM 的点击等效入口。 */
export const racePanelActions = Object.freeze({
  buyRaceCar, buyRaceMem, unlockAutoRace, autoRaceUnlocked, autoRaceOn, setAutoRaceOn, setAutoMaint,
  startRace, maintainRace, raceCounts, raceTierUnlocked, raceTierUnlockProgress, raceTierVisible,
  raceActState, autoMaintUnlocked, autoMaintOn, raceCarCost, raceProgressSummary, raceTotalCounts,
  raceExpectedEmberTotal, raceMemCap,
});
