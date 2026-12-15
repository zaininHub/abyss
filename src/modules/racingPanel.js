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
  autoMaintOn, setAutoMaint, raceTierUnlocked, raceTierUnlockProgress,
  raceCounts, raceProgress, buyRaceCar, buyRaceMem, unlockAutoRace,
  startRace, maintainRace,
} from './racing.js';

const LEGEND = Object.freeze([
  ['racing', '比赛中'], ['idle', '空闲'], ['rest', '休息'], ['maint', '待维护'],
]);

let _sig = '';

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
  const autoBtn = auto
    ? `<span class="race-auto-on">自动</span>`
    : `<button class="btn tiny" data-race-auto="${t.id}" data-race-cost="${raceAutoCost(t.id)}">自动 ${fmt(raceAutoCost(t.id))} DM</button>`;
  const unlocked = raceTierUnlocked(t.id, st);
  const lock = unlocked ? '' : (() => {
    const { need, have } = raceTierUnlockProgress(t.id, st);
    return `<div class="race-lock" data-race-lock="${t.id}" style="font-size:10.5px;color:var(--text-3);margin-bottom:4px">参赛 ${have}/${need} 场解锁</div>`;
  })();
  return `<div class="race-card" data-race-tier="${t.id}">
    <div class="race-head"><b>${t.name}</b><span class="race-price">${fmt(t.carDm)} DM</span></div>
    ${lock}
    <div class="race-nums">${LEGEND.map(([k]) =>
      `<span class="race-num ${k}" data-race-n="${t.id}:${k}">${c[k]}</span>`).join('')}</div>
    ${bar}
    <div class="race-acts">
      <button class="btn tiny${unlocked ? '' : ' cant'}" data-race-buy="${t.id}" data-race-cost="${t.carDm}"${unlocked ? '' : ' disabled'}>购车</button>
      ${canRace ? `<button class="btn tiny" data-race-start="${t.id}" data-race-cost="${t.raceDm}">参赛</button>` : ''}
      <button class="btn tiny" data-race-maint="${t.id}" data-race-cost="0">维护</button>
      ${c.total > 0 ? autoBtn : ''}
    </div>
  </div>`;
}

function buildHtml(st) {
  const r = ensureRacing(st);
  // v5.3.1：购买入口移到 P房；这里只在本项已解锁后显示统一滑块。
  const am = autoMaintUnlocked(st);
  const amOn = autoMaintOn(st);
  return `<div class="race-wrap">
    ${legendHtml()}
    <div class="race-top">
      <span class="race-mem">🧠 <b data-race-mem>${r.mem}</b></span>
      <button class="btn tiny" data-race-mem-buy="1" data-race-cost="${RACE.memDmCost}">+1 · ${fmt(RACE.memDmCost)} DM</button>
      ${am ? switchHtml({ on: amOn, attrs: 'data-race-automaint-toggle="1"', label: '自动维护', aria: '自动维护开关' }) : ''}
    </div>
    <div class="race-grid">${RACE_TIERS.map(t => cardHtml(t, st)).join('')}</div>
  </div>`;
}

/** 结构签名：只含会改变 HTML 结构的量；计时进度不计入（单独原地刷新）。 */
function signature(st) {
  const r = ensureRacing(st);
  const parts = [pitUnlocked(st) ? 1 : 0, delveUnlocked(st) ? 1 : 0,
    autoMaintUnlocked(st) ? 1 : 0, autoMaintOn(st) ? 1 : 0];
  for (const t of RACE_TIERS) {
    const c = raceCounts(t.id, st);
    parts.push(c.racing, c.idle, c.rest, c.maint, r.auto[t.id] ? 1 : 0, raceProgress(t.id, st) ? 1 : 0,
      raceTierUnlocked(t.id, st) ? 1 : 0);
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
    const lockEl = container.querySelector(`[data-race-lock="${t.id}"]`);
    if (lockEl && !raceTierUnlocked(t.id, st)) {
      const { need, have } = raceTierUnlockProgress(t.id, st);
      const txt = `参赛 ${have}/${need} 场解锁`;
      if (lockEl.textContent !== txt) lockEl.textContent = txt;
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
    renderRacingPanel(container);
  });
}

export function renderRacingPanel(container) {
  if (typeof document === 'undefined' || !container) return;
  const title = document.getElementById('race-title');
  const shown = pitUnlocked(S);
  if (title) title.style.display = shown ? '' : 'none';
  container.style.display = shown ? '' : 'none';
  if (!shown) { if (container.innerHTML) container.innerHTML = ''; _sig = ''; return; }
  bind(container);
  const sig = signature(S);
  if (sig !== _sig || !container.firstElementChild) {
    container.innerHTML = buildHtml(S);
    _sig = sig;
  }
  refreshInPlace(S, container);
}

/** QA / 自动玩家：不依赖 DOM 的点击等效入口。 */
export const racePanelActions = Object.freeze({
  buyRaceCar, buyRaceMem, unlockAutoRace, setAutoMaint, startRace, maintainRace, raceCounts,
  raceTierUnlocked, raceTierUnlockProgress, autoMaintUnlocked, autoMaintOn,
});
