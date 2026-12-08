import { S, defaultState } from '../state.js';
import { resetRunState } from '../core/stateSchema.js';
import { MS_PER_DAY } from '../core/time.js'; // v4.2.X：时间常数单一真源
import { recordPolicyRun } from '../data/policies.js';
import { TALENTS } from '../data/talents.js';
import { crossRunUpgradeSubset } from '../data/upgrades.js'; // v3.12.3 反馈⑤：DM 计价升级跨转生保留
import { BALANCE } from '../data/balance.js'; // v4.2.X：回响/遗物传承配置单一真源
import { renderEchoShop } from './echoShop.js'; // v4.2.X：回响商店并入晋升面板（轮回已移除）
import { prestigeGain, prestigeRpGain, esGain, prestigeNeed, fmt, elv, discoverEs, addRp, clampRunResourceBalances, gainRes } from './economy.js';
import { ppQuota, esQuota, ppQuotaLeft, esQuotaLeft } from '../data/rewardCaps.js'; // v4.6.0：晋升奖励限幅与章节配额
import { spawnProject } from './projects.js';
import { resetBazaarRun } from './bazaar.js'; // v3.0.0：集市本局状态（库存/汇率/刷新次数）每轮重置
import { crewPush } from './crew.js'; // v3.1.0 反馈③：班组流水
import { chapterId, tasksFor, taskProgress, taskDone, tasksNeeded, prestigeEchoBonus, syncTasks, prestigeTasksReady, prestigeGateOpen } from './tasks.js'; // v5.0：本章任务合并计数
import { isStageUnlocked } from '../core/progressive.js'; // v4.8.12：晋升面板/晋升期内容的统一显示门控

// v4.8.12 反馈①：晋升在当前局是否已开启（与顶栏晋升 tab 同源）——研究点「晋升 RP 加成」
//   与商店「研究与事件」组都用它做显示门控，避免晋升未开启时提前露出晋升期内容。
export function prestigePanelVisible(st = S) {
  return isStageUnlocked('P3', st) && prestigeGateOpen(st);
}
import { clearLogs } from '../core/runtime.js'; // v4.8.12 反馈②：晋升后清空日志，新章节从干净面板开始

export function canPrestige() {
  // v2.9.0 优化③：深渊吞噬锁定——倒计时/抉择/崩溃期间晋升不可脱离深渊（仅命运抉择可终结；
  // 此前 collapsed 豁免门槛 + doPrestige 清除 collapsed = 转生一键逃离吞噬，与新机制冲突）
  if (S._collapseAt || S.collapsed || S._collapseChoicePending) return false;
  // v4.5.0：晋升 = 本局产出达标 + 本章职守已清（隐藏回响只加成，不阻塞）
  if (!prestigeGateOpen()) return false; // v4.6.0：本章累计产出未达经济准入门槛
  if (!prestigeTasksReady()) return false;
  return prestigeGain() >= 1;
}

// v4.2.X：轮回已移除，原「深度轮回」的回响结算 + 遗物传承并入每次晋升。
//   评分口径沿用旧 echoScore（本局晋升/深潜/余烬/信仰的加权和），但单次增益按晋升频率下调
//   （BALANCE.reincarn.echoBase 8→2、cap 100→60），避免与 PP 软递减的克制目标冲突。
function prestigeEchoScore() {
  const W = BALANCE.reincarn.scoreWeights;
  return (S.prestige || 0) * W.prestige
    + ((S.delve && S.delve.depth) || 0) * W.delve
    + (S.riftEmber || 0) * W.ember
    + (S.faith || 0) * W.faith;
}
export function prestigeEchoGain() {
  const w = BALANCE.reincarn;
  return Math.min(w.echoCap, Math.floor(w.echoBase * Math.sqrt(Math.max(0, prestigeEchoScore()))));
}
// 遗物传承：每次晋升按本局最强维度携带至多 1 座（同种 cap 3，跨晋升保留）。
function grantPrestigeLegacy() {
  const w = BALANCE.reincarn;
  S.relicLegacy = S.relicLegacy || {};
  const colonyLv = Object.values(S.colonies || {}).filter(Boolean).length;
  const vals = { delve: (S.delve && S.delve.depth) || 0, colony: colonyLv, rift: S.riftsSealed || 0 };
  const cands = (w.legacy || [])
    .filter(L => (S.relicLegacy[L.id] || 0) < w.legacyCap && vals[L.needKey] >= L.need)
    .sort((a, b) => vals[b.needKey] / b.need - vals[a.needKey] / a.need);
  if (!cands.length) return null;
  const pick = cands[0];
  S.relicLegacy[pick.id] = (S.relicLegacy[pick.id] || 0) + 1;
  return pick;
}

export function doPrestige(talentId) {
  // v4.6.0：本章晋升计奖次数 +1（第 13 次起奖励降为保底），换章时由 tasks.syncTasks 清零。
  S.chPrestigeCount = Math.max(0, Math.floor(Number(S.chPrestigeCount) || 0)) + 1;
  const gain = prestigeGain();
  const rpg = prestigeRpGain();
  const esg = esGain();
  const echo = prestigeEchoGain(); // v4.2.X：回响在重置前按本局评分结算
  // v4.6.0：把本次奖励记入本章配额（换章由 tasks.syncTasks 清零）。
  const chNow = parseInt(String(S.chapter || '1'), 10) || 1;
  S.chPpAwarded = Math.min(ppQuota(chNow), Math.max(0, Number(S.chPpAwarded) || 0) + Math.max(0, gain));
  S.chEsAwarded = Math.min(esQuota(chNow), Math.max(0, Number(S.chEsAwarded) || 0) + Math.max(0, esg));
  S.prestigePoints = Math.max(0, Math.round(Number(S.prestigePoints) || 0) + gain); // v4.0.5：职级点恒为整数（结算侧再兜一层）
  S.prestige++;
  if (esg > 0) { S.es += esg; gainRes('es', esg); discoverEs(); } // v2.8.4：首次晋升获得 ES → 点亮 ES 发现锚点
  // v2.9.0：湮灭残片改由「同归于尽」抉择结算发放（main.js），晋升不再发放/清除吞噬状态
  S.runTalent = talentId;
  // v3.10.0：本局重置字段清单与重置动作收敛到 core/stateSchema.js（晋升 / 轮回共用一条路径）。
  // 两条转生路径的差异只保留为 opts：晋升保留 AI 管理核心，legacy 天赋保留专注等级。
  // v3.12.0 反馈⑪：科技树不再保留 AI 管理核心（keepAiCore 选项仅保留给历史轮回路径兼容）
  recordPolicyRun(); // 必须在重置前记录本轮政策走向（读的是清空前的 S.policies）
  resetBazaarRun(); // 集市库存/汇率/刷新次数归位（成交笔数与等级跨周期保留）
  // v3.12.3 反馈⑤：DM 计价的升级（深渊科技 / 净化节点）跨转生保留——DM 本身不清零，升级也不该清零。
  const keepUpgrades = crossRunUpgradeSubset(S.upgrades);
  const legacy = grantPrestigeLegacy(); // v4.2.X：遗物传承用「重置前」的本局维度挑选，返回项供日志
  // v4.2.X：轮回移除——晋升不保留 AI 核心，opts 不含 keepAiCore（resetRunState 会清空 tech）。
  // v3.10.2 ④：重置后上限回落到新档值，隐式保留的 RP/PT/DM 余额同步钳制。
  resetRunState(S, defaultState(), { keepFocus: talentId === 'legacy', clamp: clampRunResourceBalances });
  S.upgrades = keepUpgrades;
  // v4.8.12 反馈③：晋升后宗教圣所（EP→FP 转化）默认关闭，玩家需要手动重启；
  //   与 FP/PT/DM 本局化配套，避免带着上一章的信仰产线直接开跑。
  S.religion = S.religion || {};
  S.religion.templeOff = true;
  // v4.2.X：回响与遗物跨晋升保留（原轮回专属收益并入）——发放放在重置后，避免被清零。
  S.abyssEcho = (S.abyssEcho || 0) + echo;
  if (legacy) crewPush(`晋升传承：深渊遗存·${legacy.name}（跨晋升保留）`, 'good');
  // v3.12.0 反馈⑪：本次晋升的 RP 奖励在重置之后发放（否则会被清零），仍受新上限约束。
  addRp(rpg);
  // v3.12.12 反馈⑥：永恒摇篮——开局 RP 启动资金，提前启动研究点扩展玩法（受 RP 上限钳制）
  const smoothRp = elv('smooth') * 12;
  if (smoothRp > 0) addRp(smoothRp);
  // v3.12.0 反馈⑫：晋升推动故事线——驻留计时回拨，让「条件已满足」的下一章更快推进，
  // 但章节条件仍由 chapters.js 逐章判定，不会无条件跳章。
  // v4.1.0 F5：回拨 3→1 天。晋升节奏 3~5 天/轮，旧回拨恰好 ≥ 旧 minDays(3~4)，
  //   「晋升 = 立即跳下一章」让第 2 章之后的推进速度远超设计（用户反馈「第二章及之后速度过快」）。
  //   现在回拨只抵 1 天驻留：晋升仍能提前 ~1 天进下一章（保留推进体感），但每章 5~7 天
  //   的驻留门槛由真实游玩时间承担，「每次晋升只解锁体验、不压缩节奏」。
  S.chapterEnteredAt = Date.now() - 1 * MS_PER_DAY;
  crewPush('晋升：班组解散，下一局再聚', ''); // v3.1.0 反馈③：班组流水 // v4.0.2 反馈④：晋升转生→晋升
  // v2.9.0：晋升不再清除 collapsed/_collapseAt——转生不可脱离深渊（吞噬仅由命运抉择结算）
  let startEp = 0;
  if (talentId === 'rich') startEp = 500;
  if (talentId === 'rich2') startEp = 1500;
  startEp *= (1 + elv('start') * 0.5);
  S.ep = startEp;
  // v2.0：转生后只生成一个初始任务
  if (S.projects.length === 0) spawnProject({ fresh: true }); // v4.8.12 反馈②：晋升后资源清零，首任务只发 EP 类
  // v2.5.1 反馈⑤：命运的岔路口可多次选择——转生后重新开放（可换线或继续本线）；
  // 走过并完成一局的线记入 storylinesCompleted（多周目解锁展示）
  if (S.storyline && S.storyline !== 'default' && !(S.storylinesCompleted || []).includes(S.storyline)) {
    S.storylinesCompleted = S.storylinesCompleted || [];
    S.storylinesCompleted.push(S.storyline);
  }
  const ch = parseInt(String(S.chapter || '1'), 10);
  S.crossroad = ch >= 5 ? 'open' : 'inactive';
  S.crossroadLockedBy = null;
  // 晋升 10% 概率获得信仰
  if (Math.random() < 0.10) {
    S.faith = (S.faith || 0) + 1;
    gainRes('fp', 1);
  }
  // v4.8.12 反馈②：清空本局日志——下一章推进时，节日公告会落在干净的日志面板上。
  clearLogs();
  return { gain, rpg, esg, echo, legacy };
}

export function getTalentChoices() {
  const pool = [...TALENTS];
  const picks = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return picks;
}

export function renderPrestige(container) {
  if (!container) return;
  if (!prestigeGateOpen()) { container.innerHTML = ''; return; } // v4.6.0：经济门槛未达，模块整体不出现
  syncTasks();
  const ch = chapterId();
  // 结构：换章才整体重建（避免慢速点击窗口内按钮被替换导致 click 丢失）
  if (container._prgChapter !== ch) {
    container._prgChapter = ch;
    container.innerHTML = `
      <div id="prg-tasks">
        <div id="prg-tasks-pending"></div>
        <div id="prg-tasks-done-wrap" style="display:none">
          <div class="prg-done-head" data-prg-done-fold>
            <span>已完成 <span data-prg-done-count>0</span> 项</span><span data-prg-done-arrow>▾</span>
          </div>
          <div id="prg-tasks-done" class="collapsed"></div>
        </div>
      </div>
      <div class="prestige-status no" id="prg-status">未达标</div>
      <button class="btn prestige-btn no" id="prestige-btn" title="">剩余 0 项</button>
      <div style="margin-top:6px;font-size:11px;color:var(--text-3)" id="prg-note"></div>
      <div style="margin-top:8px;font-size:11px;color:var(--text-2)" id="talent-display"></div>
      <div id="echo-shop-slot"></div>`;
    // v5.0 反馈②：取消「本章职守 / 隐藏回响」分组——所有本章任务合并为一列，隐藏任务标题统一 ???。
    // v5.0 反馈⑤：已完成任务统一收进「已完成 N 项」折叠组，单个任务不再单独收起。
    container._prgDoneSig = '';
    renderPrestigeTaskLists(container, tasksFor(ch));
  }
  // 已完成任务组默认收起，点击组标题展开/收起
  if (!container._prgFoldBound) {
    container._prgFoldBound = true;
    container.addEventListener('click', (ev) => {
      const head = ev.target && ev.target.closest ? ev.target.closest('[data-prg-done-fold]') : null;
      if (!head) return;
      const list = container.querySelector('#prg-tasks-done');
      if (list) list.classList.toggle('collapsed');
      const arrow = container.querySelector('[data-prg-done-arrow]');
      if (arrow) arrow.textContent = list && list.classList.contains('collapsed') ? '▾' : '▴';
    });
  }
  const need = prestigeNeed();
  const gain = prestigeGain();
  const abyssLock = !!(S._collapseAt || S.collapsed || S._collapseChoicePending);
  const tasksReady = prestigeTasksReady();
  const ready = !abyssLock && tasksReady && gain >= 1;
  const lack = Math.max(0, need - S.runEarned);
  const pct = Math.min(100, (S.runEarned / need) * 100);
  const set = (sel, text) => { const el = container.querySelector(sel); if (el) el.textContent = text; };
  // v5.0 反馈②：本章任务合并计数——完成 ceil(总数×5/7) 项即可晋升（7 项 → 5 项）。
  const pool = tasksFor(ch);
  renderPrestigeTaskLists(container, pool);
  const doneCount = pool.filter(t => taskDone(t)).length;
  const needCount = tasksNeeded(ch);
  const extra = Math.max(0, doneCount - needCount);
  const bonusTxt = extra > 0 ? `额外完成 ${extra} 项 · 晋升加成 +${Math.round(prestigeEchoBonus() * 100)}%` : '';
  const titleCount = container.parentElement ? container.parentElement.querySelector('#prg-title-count') : null;
  if (titleCount) titleCount.textContent = `${doneCount}/${pool.length}`;
  for (const t of tasksFor(ch)) updateTaskRow(container, t);
  const st = container.querySelector('#prg-status');
  if (st) {
    st.className = 'prestige-status ' + (ready ? 'ok' : 'no');
    st.style.display = ready || (!tasksReady && !abyssLock) ? 'none' : '';
    st.textContent = abyssLock ? '深渊吞噬：已被深渊锁定——转生不可脱离，直面命运抉择'
      : `产出未达：还差 ${fmt(lack)} EP（${pct.toFixed(0)}%）`;
  }
  const btn = container.querySelector('#prestige-btn');
  if (btn) {
    btn.className = 'btn prestige-btn' + (ready ? '' : ' no');
    btn.textContent = tasksReady ? '重写' : `剩余 ${Math.max(0, needCount - doneCount)} 项`;
    btn.title = abyssLock ? '深渊已锁定你——转生不可脱离深渊吞噬'
      : !tasksReady ? `还需完成 ${Math.max(0, needCount - doneCount)} 项本章任务`
      : ready ? '重写自己：本局产出清零，职级与永恒资产保留'
      : `晋升线未达：还差 ${fmt(lack)} EP 本局累计`;
  }
  set('#prg-note', abyssLock
    ? '深渊吞噬倒计时/崩溃期间，晋升被深渊锁定。主动净化（消耗 EP）压至满额以下可自救；否则直面终结时的抉择。'
    : ready ? `条件已满——重写前会先确认可携带资源，确认后再选天赋${bonusTxt ? ` · ${bonusTxt}` : ''}`
    : tasksReady ? `还差 ${fmt(lack)} EP 本局累计${bonusTxt ? ` · ${bonusTxt}` : ''}`
    : '');
  const td = container.querySelector('#talent-display');
  if (td) {
    const t = S.runTalent ? TALENTS.find(x => x.id === S.runTalent) : null;
    td.innerHTML = t
      ? `本局天赋：<b style="color:var(--purple)">${t.name}</b><span style="color:var(--text-2)"> —— ${t.desc}</span>`
      : '';
  }
  renderEchoShop(container.querySelector('#echo-shop-slot'));
}

// v5.0 反馈⑤：任务分「待完成」与「已完成」两组渲染；已完成组默认收起，单任务行不再单独折叠。
//   只有完成态集合发生变化时才重建两组列表，进度条仍由 updateTaskRow 原地刷新。
function renderPrestigeTaskLists(container, pool) {
  const pendingEl = container.querySelector('#prg-tasks-pending');
  const doneEl = container.querySelector('#prg-tasks-done');
  const wrap = container.querySelector('#prg-tasks-done-wrap');
  if (!pendingEl || !doneEl || !wrap) return;
  const doneTasks = pool.filter(t => taskDone(t));
  const sig = pool.map(t => taskDone(t) ? 1 : 0).join('');
  if (container._prgDoneSig === sig) return;
  container._prgDoneSig = sig;
  pendingEl.innerHTML = pool.filter(t => !taskDone(t)).map(t => taskRowHtml(t, t.hidden)).join('');
  doneEl.innerHTML = doneTasks.map(t => taskRowHtml(t, t.hidden)).join('');
  wrap.style.display = doneTasks.length ? '' : 'none';
  const cnt = wrap.querySelector('[data-prg-done-count]');
  if (cnt) cnt.textContent = doneTasks.length;
}

function taskRowHtml(t, hidden) {
  const done = taskDone(t);
  const name = hidden && !done ? '？？？' : t.name;
  const desc = hidden && !done ? '尚未共鸣。它不会主动来找你。' : t.desc;
  const tag = t.capstone ? '<span class="prg-task-tag">里程碑</span>' : '';
  return `<div class="prg-task${done ? ' done' : ''}${hidden ? ' hidden' : ''}" id="prg-task-${t.id}">
    <div class="prg-task-top"><span class="prg-task-name">${done ? '✓ ' : ''}${name}</span>${tag}<span class="prg-task-num" id="prg-task-${t.id}-num"></span></div>
    <div class="prg-task-desc">${desc}</div>
    <div class="prg-task-bar"><div class="prg-task-fill" id="prg-task-${t.id}-bar"></div></div>
  </div>`;
}

function updateTaskRow(container, t) {
  const row = container.querySelector('#prg-task-' + t.id);
  if (!row) return;
  const cur = taskProgress(t);
  const pct = Math.min(100, (cur / t.goal) * 100);
  const done = cur >= t.goal;
  row.classList.toggle('done', done);
  // v5.0：隐藏任务完成后揭晓真实标题（紫色区分普通任务）
  if (t.hidden && done) {
    const nameEl = row.querySelector('.prg-task-name');
    const descEl = row.querySelector('.prg-task-desc');
    if (nameEl) nameEl.textContent = '✓ ' + t.name;
    if (descEl) descEl.textContent = t.desc;
  }
  const num = container.querySelector(`#prg-task-${t.id}-num`);
  if (num) num.textContent = done ? '已完成' : `${fmt(cur)} / ${fmt(t.goal)}`;
  const bar = container.querySelector(`#prg-task-${t.id}-bar`);
  if (bar) bar.style.width = pct + '%';
  // 隐藏回响未完成时，一旦完成需要把「？？？」换成真名
  if (t.hidden && done) {
    const nameEl = row.querySelector('.prg-task-name');
    if (nameEl && nameEl.textContent.includes('？？？')) {
      nameEl.textContent = '✓ ' + t.name;
      const descEl = row.querySelector('.prg-task-desc');
      if (descEl) descEl.textContent = t.desc;
    }
  }
}

export function renderTalentModal(container) {
  if (!container) return;
  const choices = getTalentChoices();
  let html = `<h3>选择本局天赋</h3><div style="display:flex;flex-direction:column;gap:8px;margin-top:10px">`;
  for (const t of choices) {
    html += `<div class="talent-option" data-talent="${t.id}" style="border:1px solid var(--border);border-radius:6px;padding:10px 12px;cursor:pointer">
      <div style="font-weight:600;color:var(--purple)">${t.name}</div>
      <div style="color:var(--text-2);font-size:12px;margin-top:2px">${t.desc}</div>
    </div>`;
  }
  html += `</div>`;
  container.innerHTML = html;
  return choices;
}
