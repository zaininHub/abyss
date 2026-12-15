// v5.2.1：深渊「赛车」类目面板。
//
// 展示纪律（用户 12-11）：颜色含义只在类目顶部说一次；卡片内的四态只出现 4 个彩色数字，
//   不写标签、不写解释性文案。按钮只留最短动作词（购车 / 参赛 / 维护 / 自动）。
// 交互纪律：容器级一次委托 + 结构签名判定重建，避免每帧重建让按钮失焦；
//   计时进度条走 core/timed.js 原地刷新（游戏天、一位小数）。
import { S } from '../state.js';
import { fmt } from './economy.js';
import { gdBar, fmtRemainDays } from '../core/timed.js';
import { toast, dirty } from '../core/runtime.js';
import { switchHtml } from '../core/uiSwitch.js'; // v5.3.1：自动维护解锁后用统一滑块
import { RACE, RACE_TIERS, raceAutoCost } from '../data/racing.js';
import {
  ensureRacing, pitUnlocked, delveUnlocked, racesOpen, autoRaceUnlocked, autoMaintUnlocked,
  autoMaintOn, setAutoMaint, raceTierUnlocked, raceTierUnlockProgress, raceTierVisible,
  raceCounts, raceProgress, buyRaceCar, buyRaceMem, unlockAutoRace,
  startRace, maintainRace,
} from './racing.js';

const LEGEND = Object.freeze([
  ['racing', '比赛中'], ['idle', '空闲'], ['rest', '休息'], ['maint', '待维护'],
]);

let _sig = '';
let _pitSig = '';

function legendHtml() {
  return `<div class="race-legend">${LEGEND.map(([k, label]) =>
    `<span><i class="race-dot ${k}"></i>${label}</span>`).join('')}</div>`;
}

function cardHtml(t, st) {
  const c = raceCounts(t.id, st);
  const auto = autoRaceUnlocked(t.id, st);
  const canRace = racesOpen(st);
  const pr = raceProgress(t.id, st);
  const bar = pr
    ? gdBar(pr.pct, `剩余 ${fmtRemainDays(pr.remainDays)}`, 'gd-bar-compact', `data-race-bar="${t.id}"`)
    : '';
  // v5.2.19（用户 12-15 反馈）：🧠 / 自动 / 参赛 / 维护 全部补悬浮说明——明确「是什么、点了会怎样」。
  const autoBtn = auto
    ? `<span class="race-auto-on" data-tip="自动开赛已开启：该档空闲赛车会自动上场参赛（每场照常扣 DM）">自动开赛</span>`
    : `<button class="btn tiny" data-race-auto="${t.id}" data-race-cost="${raceAutoCost(t.id)}" data-tip="开启该档自动开赛：开启后该档空闲赛车会自动上场参赛（每场照常扣 DM）；未开启需手动点「参赛」">自动开赛 ${fmt(raceAutoCost(t.id))} DM</button>`;
  // v5.2.18（用户 12-15）：解锁条件不再写在卡片里，购车按钮移入 P房（#race-car-shop）；
  //   卡片只保留已有赛车的状态、进度与参赛/维护/自动动作。
  return `<div class="race-card" data-race-tier="${t.id}">
    <div class="race-head"><b>${t.name}</b></div>
    <div class="race-nums">${LEGEND.map(([k]) =>
      `<span class="race-num ${k}" data-race-n="${t.id}:${k}">${c[k]}</span>`).join('')}</div>
    ${bar}
    <div class="race-acts">
      ${canRace ? `<button class="btn tiny" data-race-start="${t.id}" data-race-cost="${t.raceDm}" data-tip="派 1 辆空闲赛车上场：${t.raceDays} 游戏天后出结果，每场耗 ${fmt(t.raceDm)} DM，胜出得 ${t.emberPerWin} 余烬">参赛</button>` : ''}
      <button class="btn tiny" data-race-maint="${t.id}" data-race-cost="0" data-tip="让 1 辆待维护赛车进场维护：耗 1 份内存，${t.maintDays} 游戏天后恢复空闲">维护</button>
      ${c.total > 0 ? autoBtn : ''}
    </div>
  </div>`;
}

function visibleTiers(st) {
  return RACE_TIERS.filter(t => raceTierVisible(t.id, st));
}

/** v5.2.19：内存说明——档位消耗从 RACE_TIERS 现算，避免口径漂移。 */
function memTip() {
  const per = RACE_TIERS.map(t => `${t.name} 每 ${t.racesPerMaint} 场 ${t.memPerMaint} 份`).join('、');
  return `内存：赛车每跑满额定场次进入待维护，维护消耗内存（${per}）；不足时会停在「待维护」`;
}

function buildHtml(st) {
  const r = ensureRacing(st);
  // v5.3.1：购买入口移到 P房；这里只在本项已解锁后显示统一滑块。
  const am = autoMaintUnlocked(st);
  const amOn = autoMaintOn(st);
  return `<div class="race-wrap">
    ${legendHtml()}
    <div class="race-top">
      <span class="race-mem" data-tip="${memTip()}">🧠 内存 <b data-race-mem>${r.mem}</b></span>
      <button class="btn tiny" data-race-mem-buy="1" data-race-cost="${RACE.memDmCost}" data-tip="花 ${fmt(RACE.memDmCost)} DM 买 1 份内存，维护赛车时消耗">+1 内存 · ${fmt(RACE.memDmCost)} DM</button>
      ${am ? switchHtml({ on: amOn, attrs: 'data-race-automaint-toggle="1" data-tip="开启后：赛车跑满场次进入「待维护」会自动开始维护并扣内存，无需手动点「维护」"', label: '自动维护', aria: '自动维护开关' }) : ''}
    </div>
    <div class="race-grid">${visibleTiers(st).map(t => cardHtml(t, st)).join('')}</div>
  </div>`;
}

// ---- v5.2.18：P房购车列表（原赛车卡片内的「购车」按钮移到这里） ----
function pitShopHtml(st) {
  const r = ensureRacing(st);
  return visibleTiers(st).map(t => {
    const owned = r.cars[t.id].length;
    const cant = (Number(st.dm) || 0) < t.carDm;
    return `<div class="item race-pit-car${cant ? ' cant' : ''}" data-pit-car="${t.id}">
      <div class="name"><span>${t.name}</span><span class="count mono">已有 ×${owned}</span></div>
      <div class="cost mono" style="color:var(--purple)">${fmt(t.carDm)} DM</div>
      <button class="btn tiny${cant ? ' cant' : ''}" data-race-buy="${t.id}" data-race-cost="${t.carDm}"${cant ? ' disabled' : ''}>购车</button>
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
  host.querySelectorAll('[data-race-buy]').forEach(btn => {
    const cant = dm < Number(btn.dataset.raceCost);
    btn.classList.toggle('cant', cant);
    btn.disabled = cant;
    const card = btn.closest('.race-pit-car');
    if (card) card.classList.toggle('cant', cant);
  });
}

/** 结构签名：只含会改变 HTML 结构的量；计时进度不计入（单独原地刷新）。 */
function signature(st) {
  const r = ensureRacing(st);
  const parts = [pitUnlocked(st) ? 1 : 0, delveUnlocked(st) ? 1 : 0,
    autoMaintUnlocked(st) ? 1 : 0, autoMaintOn(st) ? 1 : 0];
  for (const t of RACE_TIERS) {
    const c = raceCounts(t.id, st);
    parts.push(c.racing, c.idle, c.rest, c.maint, r.auto[t.id] ? 1 : 0, raceProgress(t.id, st) ? 1 : 0,
      raceTierVisible(t.id, st) ? 1 : 0);
  }
  return parts.join('|');
}

function refreshInPlace(st, container) {
  const r = ensureRacing(st);
  const memEl = container.querySelector('[data-race-mem]');
  if (memEl && memEl.textContent !== String(r.mem)) memEl.textContent = String(r.mem);
  for (const t of RACE_TIERS) {
    const c = raceCounts(t.id, st);
    for (const [k] of LEGEND) {
      const el = container.querySelector(`[data-race-n="${t.id}:${k}"]`);
      if (el && el.textContent !== String(c[k])) el.textContent = String(c[k]);
    }
    const pr = raceProgress(t.id, st);
    const bar = container.querySelector(`[data-race-bar="${t.id}"]`);
    if (bar && pr) {
      const i = bar.querySelector('i');
      if (i) i.style.width = `${pr.pct.toFixed(1)}%`;
      bar.setAttribute('aria-valuenow', pr.pct.toFixed(1));
      const lb = bar.querySelector('.gd-bar-label');
      if (lb) lb.textContent = `剩余 ${fmtRemainDays(pr.remainDays)}`;
    }
  }
  const dm = Number(st.dm) || 0;
  container.querySelectorAll('[data-race-cost]').forEach(el => {
    el.classList.toggle('cant', dm < Number(el.dataset.raceCost));
  });
}

function bind(container) {
  if (!container || container.dataset.raceBound === '1') return;
  container.dataset.raceBound = '1';
  container.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button');
    if (!b || !container.contains(b)) return;
    const d = b.dataset;
    let res = null;
    if (d.raceBuy) res = buyRaceCar(d.raceBuy);
    else if (d.raceStart) res = startRace(d.raceStart);
    else if (d.raceMaint) res = maintainRace(d.raceMaint);
    else if (d.raceAuto) res = unlockAutoRace(d.raceAuto);
    else if (d.raceMemBuy) res = buyRaceMem(1);
    else if (d.raceAutomaintToggle) res = { ok: setAutoMaint(!autoMaintOn(S)) };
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
  const title = document.getElementById('race-title');
  const shown = pitUnlocked(S);
  if (title) title.style.display = shown ? '' : 'none';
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
  buyRaceCar, buyRaceMem, unlockAutoRace, setAutoMaint, startRace, maintainRace, raceCounts,
  raceTierUnlocked, raceTierUnlockProgress, raceTierVisible, autoMaintUnlocked, autoMaintOn,
});
