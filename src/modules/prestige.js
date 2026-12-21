import { S, defaultState } from '../state.js';
import { resetRunState } from '../core/stateSchema.js';
import { MS_PER_DAY } from '../core/time.js'; // v4.2.X：时间常数单一真源
import { recordPolicyRun } from '../data/policies.js';
import { TALENTS } from '../data/talents.js';
import { crossRunUpgradeSubset } from '../data/upgrades.js'; // v3.12.3 反馈⑤：DM 计价升级跨转生保留
import { BALANCE } from '../data/balance.js'; // v4.2.X：回响/遗物传承配置单一真源
import { renderEchoShop } from './echoShop.js'; // v4.2.X：回响商店并入晋升面板（轮回已移除）
import { prestigeGain, esGain, prestigeNeed, fmt, elv, discoverEs, esDiscovered, addRp, clampRunResourceBalances, gainRes, prestigeBoost } from './economy.js';
import { ppQuota, esQuota, ppQuotaLeft, esQuotaLeft } from '../data/rewardCaps.js'; // v4.6.0：晋升奖励限幅与章节配额
import { spawnProject } from './projects.js';
import { crewPush } from './crew.js'; // v3.1.0 反馈③：班组流水
import { chapterId, tasksFor, taskProgress, taskDone, taskUnlocked, tasksNeeded, prestigeEchoBonus, syncTasks, prestigeTasksReady, prestigeGateOpen } from './tasks.js'; // v5.0：本章任务合并计数
import { isStageUnlocked } from '../core/progressive.js'; // v4.8.12：晋升面板/晋升期内容的统一显示门控
import { chapterAtLeast, SUB_CHAPTERS } from '../core/chapterGates.js'; // v5.3.3：永恒矩阵移入档案后沿用章节门禁
import { renderEternal } from './tech.js'; // v5.3.3（用户 12-16）：永恒矩阵从科技页迁入档案
// 5.3 晋升层：Rank / PP 开局协议 / ES 深度节点 / 记忆碎片与拾取记忆
import { rankOf, rankTitle, rankBonus, PP_PROTOCOLS, DEPTH_NODES, hasDepthNode, buyDepthNode, chooseProtocol, protocolUpgradeInfo, protocolEffects, protocolMap } from '../core/meta.js';
import { shardsFromRun, openMemoryPick, memoryPickActive, pickMemory, MEMORY_CHOICES, PICK_MEMORY } from '../data/prestigeRewards.js';
import { GAMEPLAYS } from '../core/gameplayRegistry.js';
import { RESOURCE_REGISTRY } from '../data/resources.js';
import { nextChapterOnPrestige, enterChapter } from './story.js';

// v4.8.12 反馈①：晋升在当前局是否已开启（与顶栏晋升 tab 同源）——研究点「晋升 RP 加成」
//   与商店「研究与事件」组都用它做显示门控，避免晋升未开启时提前露出晋升期内容。
export function prestigePanelVisible(st = S) {
  return isStageUnlocked('P3', st) && prestigeGateOpen(st);
}
import { clearLogs, dirty, log, toast } from '../core/runtime.js'; // v4.8.12 反馈②：晋升后清空日志，新章节从干净面板开始
import { setConverterEnabled } from './threadBinding.js'; // v5.2.11：圣所开关单入口（templeOff/converterOn 双写一致）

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
// 5.3：评分只看「进度」——封印数/深渊等级、深潜深度、宗教残页/圣所；余烬与信仰余额不再计分。
function prestigeEchoScore() {
  const W = BALANCE.reincarn.scoreWeights;
  const rel = S.religion || {};
  const religionProgress = (rel.page || 0) + (rel.temple || 0) + (rel.sealLv || 0) + Object.keys(S.secretSanctums || {}).length;
  return (S.prestige || 0) * W.prestige
    + ((S.delve && S.delve.depth) || 0) * W.delve
    + ((S.riftsSealed || 0) + (S.abyssLevel || 0)) * W.rift
    + religionProgress * W.religion;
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
  const esg = esGain();
  const echo = prestigeEchoGain(); // v4.2.X：回响在重置前按本局评分结算
  const shards = shardsFromRun(S); // 5.3：记忆碎片按本局玩法进度折算（重置前读取）
  // v4.6.0：把本次奖励记入本章配额（换章由 tasks.syncTasks 清零）。
  const chNow = parseInt(String(S.chapter || '1'), 10) || 1;
  S.chPpAwarded = Math.min(ppQuota(chNow), Math.max(0, Number(S.chPpAwarded) || 0) + Math.max(0, gain));
  S.chEsAwarded = Math.min(esQuota(chNow), Math.max(0, Number(S.chEsAwarded) || 0) + Math.max(0, esg));
  S.prestigePoints = Math.max(0, Math.round(Number(S.prestigePoints) || 0) + gain); // v4.0.5：职级点恒为整数（结算侧再兜一层）
  S.prestige++;
  if (esg > 0) { S.es += esg; gainRes('es', esg); discoverEs(); } // v2.8.4：首次晋升获得 ES → 点亮 ES 发现锚点
  // v2.9.0：湮灭残片改由「同归于尽」抉择结算发放（main.js），晋升不再发放/清除吞噬状态
  S.runTalent = talentId;
  // 章节推进改由「满足条件后点击晋升」触发：在重置前结算目标章（此时本章职守与条件仍可读），
  // 重置完成后再统一落章。条件不满足时本次晋升不推章。
  const chapterTarget = nextChapterOnPrestige(S);
  // v3.10.0：本局重置字段清单与重置动作收敛到 core/stateSchema.js（晋升 / 轮回共用一条路径）。
  // 两条转生路径的差异只保留为 opts：晋升保留 AI 管理核心，legacy 天赋保留专注等级。
  // v3.12.0 反馈⑪：科技树不再保留 AI 管理核心（keepAiCore 选项仅保留给历史轮回路径兼容）
  recordPolicyRun(); // 必须在重置前记录本轮政策走向（读的是清空前的 S.policies）
  // 5.3：净化节点按大玩法跨晋升保留；深渊科技（DM 科技树）同样保留，DM 货币清零。
  const keepUpgrades = crossRunUpgradeSubset(S.upgrades);
  const legacy = grantPrestigeLegacy(); // v4.2.X：遗物传承用「重置前」的本局维度挑选，返回项供日志
  // v4.2.X：轮回移除——晋升不保留 AI 核心，opts 不含 keepAiCore（resetRunState 会清空 tech）。
  // v3.10.2 ④：重置后上限回落到新档值，隐式保留的 RP/PT/DM 余额同步钳制。
  resetRunState(S, defaultState(), { keepFocus: talentId === 'legacy', clamp: clampRunResourceBalances });
  S.upgrades = keepUpgrades;
  // v4.8.12 反馈③：晋升后宗教圣所（EP→FP 转化）默认关闭，玩家需要手动重启；
  //   与 FP/PT/DM 本局化配套，避免带着上一章的信仰产线直接开跑。
  // v5.2.11：改走 setConverterEnabled —— 开关有两个读取口径（templeOff / converterOn.temple），
  //   只写一个会让「晋升关掉 → 玩家重启」的回路在半路卡住（详见 religions.toggleTemple 注释）。
  S.religion = S.religion || {};
  setConverterEnabled('temple', false);
  // v4.2.X：回响与遗物跨晋升保留（原轮回专属收益并入）——发放放在重置后，避免被清零。
  S.abyssEcho = (S.abyssEcho || 0) + echo;
  // 5.3：记忆碎片跨晋升累计，并开启 3 游戏天的「拾取记忆」窗口。
  S.memoryShards = Math.max(0, Math.floor(Number(S.memoryShards) || 0)) + shards;
  openMemoryPick(S);
  // 落章发生在重置之后：图鉴、章节时间戳与章节馈赠 RP 与新局其他奖励同批发放。
  const entered = chapterTarget ? enterChapter(S, chapterTarget) : null;
  if (legacy) crewPush(`晋升传承：深渊遗存·${legacy.name}（跨晋升保留）`, 'good');
  // v5.0 反馈：删除晋升赠送 RP（相对研究点价格太少，不如不送）——只保留永恒摇篮的开局 RP。
  // v3.12.12 反馈⑥：永恒摇篮——开局 RP 启动资金，提前启动研究点扩展玩法（受 RP 上限钳制）
  const smoothRp = elv('smooth') * 12;
  if (smoothRp > 0) addRp(smoothRp);
  // v3.12.0 反馈⑫：晋升推动故事线——驻留计时回拨，让「条件已满足」的下一章更快推进，
  // 但章节条件仍由 chapters.js 逐章判定，不会无条件跳章。
  // v4.1.0 F5：回拨 3→1 天。晋升节奏 3~5 天/轮，旧回拨恰好 ≥ 旧 minDays(3~4)，
  //   「晋升 = 立即跳下一章」让第 2 章之后的推进速度远超设计（用户反馈「第二章及之后速度过快」）。
  //   现在回拨只抵 1 天驻留：晋升仍能提前 ~1 天进下一章（保留推进体感），但每章 5~7 天
  //   的驻留门槛由真实游玩时间承担，「每次晋升只解锁体验、不压缩节奏」。
  // 未跨章时保留旧口径（回拨 1 天）；跨章时 enterChapter 已把计时重置到当前。
  if (!entered) S.chapterEnteredAt = Date.now() - 1 * MS_PER_DAY;
  crewPush('晋升：班组解散，下一局再聚', ''); // v3.1.0 反馈③：班组流水 // v4.0.2 反馈④：晋升转生→晋升
  // v2.9.0：晋升不再清除 collapsed/_collapseAt——转生不可脱离深渊（吞噬仅由命运抉择结算）
  let startEp = 0;
  if (talentId === 'rich') startEp = 500;
  if (talentId === 'rich2') startEp = 1500;
  startEp *= (1 + elv('start') * 0.5);
  // 5.3：职级给少量开局资源；开局协议（跨晋升保留）的快速启动在此叠加
  startEp += rankBonus(rankOf(S)).startEpBonus;
  startEp += protocolEffects(S).startEp;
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
  // v4.8.12 反馈②：清空本局日志——下一章推进时，节日公告会落在干净的日志面板上。
  clearLogs();
  if (entered) {
    const chName = entered.chapter.name || `第 ${entered.chId} 章`;
    toast(`📖 进入${chName}：章节馈赠 +${entered.gift} RP`);
    log(`章节推进：${chName}——时间线向前折叠，+${entered.gift} RP 馈赠`, 'good');
    if (entered.unlocked) log('深渊里透出一道光...', 'good');
    dirty.story = true;
    dirty.tech = true;
    dirty.rp = true;
    dirty.top = true;
  }
  return { gain, esg, echo, legacy, shards };
}

export function getTalentChoices() {
  const pool = [...TALENTS];
  const picks = [];
  for (let i = 0; i < 3 && pool.length; i++) {
    picks.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return picks;
}

// v5.2.17（用户 12-15 第 4 条）：晋升面板内容过多——「晋升任务」留在右侧常驻「晋升」面板，
//   其余（回响商店 / 职级与开局协议 / ES 深度节点 / 拾取记忆）抽成顶栏「档案」大模块
//   （与异兽平级的独立 tab，不是晋升面板内部的折叠块）；模块内用子页签
//   （回响 / 职级 / 深度 / 记忆）分目录展示，同一时刻只展开一栏。
let prgAuxTab = 'prestige';
const PRG_AUX_TABS = [
  { id: 'prestige', name: '晋升' },
  { id: 'echo', name: '回响' },
  { id: 'rank', name: '职级' },
  { id: 'depth', name: '深度' },
  { id: 'memory', name: '记忆' },
];

/** 永恒矩阵在档案中的显示门控：ES 已发现且到达「飞升」章节（沿用原科技页口径）。 */
function eternalArchiveVisible(st = S) {
  return esDiscovered(st) && chapterAtLeast(SUB_CHAPTERS.eternals, st);
}
function prgAuxTabs(st = S) {
  return eternalArchiveVisible(st) ? [...PRG_AUX_TABS, { id: 'eternal', name: '永恒' }] : PRG_AUX_TABS;
}

function applyPrgAuxTab(container) {
  if (!container) return;
  if (!prgAuxTabs().some(t => t.id === prgAuxTab)) prgAuxTab = 'prestige';
  const bar = container.querySelector('#prg-subtabs');
  container.querySelectorAll('.prg-subpane').forEach(el => {
    el.classList.toggle('on', el.dataset.prgPane === prgAuxTab);
  });
  // 只给子页签按钮刷选中态：面板用 data-prg-pane 与按钮 data-prg-subtab 区分开，
  //   避免重演深渊子页签把当前子面板本身也当成按钮刷成高亮底色的选择器误伤。
  if (bar) {
    bar.querySelectorAll('[data-prg-subtab]').forEach(btn => {
      const on = btn.dataset.prgSubtab === prgAuxTab;
      btn.style.background = on ? 'var(--accent)' : '';
      btn.style.color = on ? '#0b0e14' : '';
      btn.style.fontWeight = on ? '600' : '';
      btn.style.borderColor = on ? 'var(--accent)' : '';
    });
  }
}

function renderPrgAuxTabs(container) {
  const bar = container.querySelector('#prg-subtabs');
  if (!bar) return;
  bar.innerHTML = prgAuxTabs().map(t =>
    `<button class="btn" data-prg-subtab="${t.id}" style="padding:2px 10px">${t.name}</button>`
  ).join('');
  applyPrgAuxTab(container);
}

export function renderPrestige(container) {
  if (!container) return;
  if (!prestigeGateOpen()) { container.innerHTML = ''; container._prgChapter = null; return; } // v4.6.0：经济门槛未达，模块整体不出现；清章签保证门槛重开后同章也能重建 DOM
  syncTasks();
  const ch = chapterId();
  // 结构：换章才整体重建（避免慢速点击窗口内按钮被替换导致 click 丢失）
  if (container._prgChapter !== ch) {
    container._prgChapter = ch;
    container.innerHTML = `
      <div id="prg-task-summary" role="status" aria-atomic="true"></div>
      <div id="prg-tasks">
        <div id="prg-tasks-pending"></div>
        <div id="prg-tasks-done-wrap" style="display:none">
          <button type="button" class="prg-done-head" data-prg-done-fold aria-expanded="false" aria-controls="prg-tasks-done">
            <span>已完成 <span data-prg-done-count>0</span> 项</span><span data-prg-done-arrow aria-hidden="true">▾</span>
          </button>
          <div id="prg-tasks-done" class="collapsed"></div>
        </div>
      </div>
      <div class="prestige-status no" id="prg-status">未达标</div>
      <button class="btn prestige-btn no" id="prestige-btn" aria-describedby="prg-task-summary prg-status prg-note" title="">剩余 0 项</button>
      <div style="margin-top:6px;font-size:12px;color:var(--text-2)" id="prg-note"></div>
      <div style="margin-top:8px;font-size:11px;color:var(--text-2)" id="talent-display"></div>`;
    // v5.0 反馈②：取消「本章职守 / 隐藏回响」分组——所有本章任务合并为一列，隐藏任务标题统一 ???。
    // v5.0 反馈⑤：已完成任务统一收进「已完成 N 项」折叠组，单个任务不再单独收起。
    container._prgDoneSig = null;
  }
  // 已完成任务组默认收起，点击组标题展开/收起
  if (!container._prgFoldBound) {
    container._prgFoldBound = true;
    container.addEventListener('click', (ev) => {
      const head = ev.target && ev.target.closest ? ev.target.closest('[data-prg-done-fold]') : null;
      if (!head) return;
      const list = container.querySelector('#prg-tasks-done');
      if (!list) return;
      const collapsed = list.classList.toggle('collapsed');
      head.setAttribute('aria-expanded', String(!collapsed));
      const arrow = container.querySelector('[data-prg-done-arrow]');
      if (arrow) arrow.textContent = collapsed ? '▾' : '▴';
    });
  }
  const need = prestigeNeed();
  const gain = prestigeGain();
  const abyssLock = !!(S._collapseAt || S.collapsed || S._collapseChoicePending);
  const tasksReady = prestigeTasksReady();
  const ready = !abyssLock && tasksReady && gain >= 1;
  const lack = Math.max(0, need - S.runEarned);
  const pct = Math.min(100, (S.runEarned / need) * 100);
  const set = (sel, text) => { const el = container.querySelector(sel); if (el && el.textContent !== text) el.textContent = text; };
  // v5.0 反馈②：本章任务合并计数——完成 ceil(总数×5/7) 项即可晋升（7 项 → 5 项）。
  const pool = tasksFor(ch);
  const pending = pool.filter(t => !taskDone(t));
  const doneCount = pool.length - pending.length;
  const needCount = tasksNeeded(ch);
  const guideLeft = pending.filter(t => t.kind === 'guide');
  const next = guideLeft[0] || (!tasksReady && pending.find(t => !t.hidden));
  renderPrestigeTaskLists(container, pool, pending, next);
  const taskStatus = tasksReady ? '晋升任务达标' : `晋升还差 ${needCount - doneCount} 项任务`;
  const guideStatus = guideLeft.length ? `推进章节还需完成 ${guideLeft.length} 项引导` : '引导已完成';
  set('#prg-task-summary', pool.length ? `${taskStatus}${pool.some(t => t.kind === 'guide') ? ` · ${guideStatus}` : ''}` : '本章无晋升任务');
  const extra = Math.max(0, doneCount - needCount);
  const bonusTxt = extra > 0 ? `额外完成 ${extra} 项 · 晋升加成 +${Math.round(prestigeEchoBonus() * 100)}%` : '';
  const titleCount = container.parentElement ? container.parentElement.querySelector('#prg-title-count') : null;
  if (titleCount) titleCount.textContent = `${doneCount}/${pool.length}`;
  for (const t of pending) updateTaskRow(container, t);
  const st = container.querySelector('#prg-status');
  if (st) {
    st.className = 'prestige-status ' + (ready ? 'ok' : 'no');
    st.style.display = !abyssLock && gain >= 1 ? 'none' : '';
    st.textContent = abyssLock ? '深渊吞噬：已被深渊锁定——转生不可脱离，直面命运抉择'
      : gain < 1 ? `本局产出还差 ${fmt(Math.ceil(lack))} EP（${Math.floor(pct)}%）` : '';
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
    : tasksReady && guideLeft.length ? '引导尚未完成，现在重写会留在本章。'
    : ready ? `重写前会先确认可携带资源，确认后再选天赋${bonusTxt ? ` · ${bonusTxt}` : ''}`
    : bonusTxt);
  const td = container.querySelector('#talent-display');
  if (td) {
    const t = S.runTalent ? TALENTS.find(x => x.id === S.runTalent) : null;
    td.innerHTML = t
      ? `本局天赋：<b style="color:var(--purple)">${t.name}</b><span style="color:var(--text-2)"> —— ${t.desc}</span>`
      : '';
  }
  // 右侧晋升面板只保留任务与晋升按钮；职守「前往」按钮的点击委托仍挂在本容器上。
  bindMetaActions(container);
}

// v5.2.17（用户 12-15 第 4 条）：顶栏「档案」大模块（#tab-archive，与异兽平级）。
//   回响商店 / 职级与开局协议 / ES 深度节点 / 拾取记忆四个子目录；
//   显示门控与晋升面板同源（prestigePanelVisible），tab 按钮显隐由 main.js 同步。
export function renderArchive(container) {
  if (!container) return;
  if (!prestigePanelVisible()) { // 与「晋升」面板、顶栏「档案」tab 同源显隐（P3 ∧ 经济门槛）
    container.innerHTML = '';
    container._arcBuilt = false;
    return;
  }
  if (!container._arcBuilt) {
    container._arcBuilt = true;
    container.innerHTML = `
      <div id="prg-meta">
        <div class="prg-aux-sum" id="prg-aux-sum"></div>
        <div id="prg-subtabs" class="prg-subtabs"></div>
        <div class="prg-subpane on" data-prg-pane="prestige">
          <div class="prg-prestige-head"><span>本章晋升任务</span><span id="prg-title-count"></span></div>
          <div id="prestige-panel"></div>
        </div>
        <div class="prg-subpane" data-prg-pane="echo">
          <div id="echo-shop-slot"></div>
          <div id="prg-echo-empty" style="font-size:11px;color:var(--text-3);line-height:1.7">首次晋升结算后开启回响商店与深渊遗存。</div>
        </div>
        <div class="prg-subpane" data-prg-pane="rank"><div id="prg-meta-rank"></div></div>
        <div class="prg-subpane" data-prg-pane="depth"><div id="prg-meta-depth"></div></div>
        <div class="prg-subpane" data-prg-pane="memory"><div id="prg-meta-memory"></div></div>
        <div class="prg-subpane" data-prg-pane="eternal"><div id="prg-meta-eternal" class="tech-grid"></div></div>
      </div>`;
    container._prgMetaSig = '';
    container._eternalSig = '';
    container._arcEternalTab = undefined;
    renderPrgAuxTabs(container);
  }
  // 子页签切换：事件委托挂在容器上，重建 innerHTML 后无需重绑。
  if (!container._arcBound) {
    container._arcBound = true;
    container.addEventListener('click', (ev) => {
      const tabBtn = ev.target && ev.target.closest ? ev.target.closest('#prg-subtabs [data-prg-subtab]') : null;
      if (!tabBtn) return;
      prgAuxTab = tabBtn.dataset.prgSubtab;
      applyPrgAuxTab(container);
    });
  }
  const prestigeEl = container.querySelector('#prestige-panel');
  if (prestigeEl) renderPrestige(prestigeEl);
  renderEchoShop(container.querySelector('#echo-shop-slot'));
  const echoEmpty = container.querySelector('#prg-echo-empty');
  if (echoEmpty) echoEmpty.style.display = ((S.abyssEcho || 0) <= 0 && (S.prestige || 0) < 1) ? '' : 'none';
  bindMetaActions(container);
  renderMetaSection(container);
  // v5.3.3：ES 发现 / 飞升章节到达后，「永恒」子页签需要即时出现；显隐变化时才重建页签条。
  const showEternalTab = eternalArchiveVisible();
  if (container._arcEternalTab !== showEternalTab) {
    container._arcEternalTab = showEternalTab;
    renderPrgAuxTabs(container);
  }
  // v5.3.3 反馈⑨：永恒矩阵并入档案（子页签随 ES 发现 + 飞升章节显现）；
  //   卡片只显示总价。仅当 ES/等级/章节变化时重建，避免普通面板刷新重绘卡片。
  const eternalEl = container.querySelector('#prg-meta-eternal');
  if (eternalEl) {
    if (!eternalArchiveVisible()) {
      eternalEl.innerHTML = '';
      container._eternalSig = '';
    } else {
      const sig = `${S.chapter || ''}|${Number(S.es) || 0}|${JSON.stringify(S.eternal || {})}`;
      if (container._eternalSig !== sig) {
        container._eternalSig = sig;
        renderEternal(eternalEl);
      }
    }
  }
}

// v5.0 反馈⑤：任务分「待完成」与「已完成」两组渲染；已完成组默认收起，单任务行不再单独折叠。
//   只有完成态集合发生变化时才重建两组列表，进度条仍由 updateTaskRow 原地刷新。
function renderPrestigeTaskLists(container, pool, pending, next) {
  const pendingEl = container.querySelector('#prg-tasks-pending');
  const doneEl = container.querySelector('#prg-tasks-done');
  const wrap = container.querySelector('#prg-tasks-done-wrap');
  if (!pendingEl || !doneEl || !wrap) return;
  const sig = pending.map(t => t.id).join('|') + ':' + (next?.id || '');
  if (container._prgDoneSig === sig) return;
  container._prgDoneSig = sig;
  const doneTasks = pool.filter(t => !pending.includes(t));
  pendingEl.innerHTML = pending.map(t => taskRowHtml(t, false, next === t)).join('');
  doneEl.innerHTML = doneTasks.map(t => taskRowHtml(t, true)).join('');
  wrap.style.display = doneTasks.length ? '' : 'none';
  const cnt = wrap.querySelector('[data-prg-done-count]');
  if (cnt) cnt.textContent = doneTasks.length;
}

function taskRowHtml(t, done, next) {
  const locked = !done && !taskUnlocked(t);
  const name = locked || (t.hidden && !done) ? '？？？' : t.name;
  const desc = locked ? '完成上一步引导后解锁。' : t.hidden && !done ? '尚未共鸣。它不会主动来找你。' : t.desc;
  const kind = t.capstone ? '里程碑' : t.hidden ? '隐藏' : t.kind === 'guide' ? '引导' : t.kind === 'daily' ? '日常' : '职守';
  const resource = t.reward && RESOURCE_REGISTRY[t.reward.res || t.reward.kind];
  const reward = resource && !locked && (!t.hidden || done) ? ` · 奖励 ${fmt(t.reward.amount)} ${resource.name}` : '';
  const dest = GAMEPLAYS.find(g => g.id === resource?.owner)?.name || '';
  const go = t.guide && !done && !locked ? `<button type="button" class="btn prg-task-go" data-task-guide="${t.id}" aria-label="前往${dest}：${t.hidden ? '隐藏任务' : name}">前往${dest}</button>` : '';
  return `<div class="prg-task${done ? ' done' : ''}${t.hidden ? ' hidden' : ''}${locked ? ' locked' : ''}${next ? ' next' : ''}" id="prg-task-${t.id}">
    <div class="prg-task-top"><span class="prg-task-tag">${next ? '下一步 · ' : ''}${kind}</span><span class="prg-task-name">${done ? '✓ ' : ''}${name}</span>${go}</div>
    <div class="prg-task-desc">${desc}</div>
    <div class="prg-task-num"><span id="prg-task-${t.id}-num">${done ? '已完成' : locked ? '未解锁' : ''}</span>${reward}</div>
    ${locked ? '' : `<div class="prg-task-bar" aria-hidden="true"><div class="prg-task-fill" id="prg-task-${t.id}-bar"></div></div>`}
  </div>`;
}

function updateTaskRow(container, t) {
  const bar = container.querySelector(`#prg-task-${t.id}-bar`);
  if (!bar) return;
  const cur = taskProgress(t);
  const num = container.querySelector(`#prg-task-${t.id}-num`);
  const text = `${fmt(cur)} / ${fmt(t.goal)}${t.goal > 1 ? ` · 还差 ${fmt(t.goal - cur)}` : ''}`;
  if (num && num.textContent !== text) num.textContent = text;
  bar.style.width = (cur / t.goal) * 100 + '%';
}

// ===== 5.3 晋升层面板：职级 / PP 开局协议 / ES 深度节点 / 拾取记忆 =====
function bindMetaActions(container) {
  if (container._prgMetaBound) return;
  container._prgMetaBound = true;
  container.addEventListener('click', (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;
    const pickGameplay = () => {
      const sel = container.querySelector('[data-prg-mgame]');
      return sel ? sel.value : null;
    };
    // 5.3：职守「前往」——切到玩法 tab 并高亮目标控件。
    const goBtn = target.closest('[data-task-guide]');
    if (goBtn) {
      // 晋升面板与外层档案都绑定了委托，避免重复切页和高亮。
      if (goBtn.closest('#prestige-panel') !== container) return;
      const task = tasksFor(chapterId()).find(t => t.id === goBtn.dataset.taskGuide);
      const guide = task && task.guide;
      if (guide) {
        const tabBtn = document.getElementById('btn-' + guide.tab);
        if (tabBtn) tabBtn.click();
        setTimeout(() => {
          const el = document.querySelector(guide.anchor);
          if (!el) return;
          el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
          if (ev.detail === 0) el.focus({ preventScroll: true });
          const old = el.style.outline;
          el.style.outline = '2px solid var(--purple)';
          setTimeout(() => { el.style.outline = old; }, 1800);
        }, 80);
      }
      return;
    }
    const pBtn = target.closest('[data-prg-protocol]');
    if (pBtn) {
      const id = pBtn.dataset.prgProtocol;
      const p = PP_PROTOCOLS.find(x => x.id === id);
      if (!p) return;
      const gpSel = id === 'special' ? container.querySelector(`[data-prg-pgame="${id}"]`) : null;
      const gameplayId = id === 'special' ? (gpSel ? gpSel.value : null) : null;
      const info = protocolUpgradeInfo(S, id, null, gameplayId);
      if (!info.ok) { crewPush(`开局协议未生效：${info.reason}`, ''); return; }
      const tier = info.next;
      const gp = id === 'special' ? GAMEPLAYS.find(g => g.id === gameplayId) : null;
      const ask = `确认选择「${p.name}」${tier} 档？\n\n消耗 ${info.cost} PP（当前 ${Math.round(Number(S.prestigePoints) || 0)} PP）\n效果：${p.desc}${gp ? `\n专精玩法：${gp.name || gp.id}` : ''}\n\n开局协议永久保留、跨晋升生效；已选其他协议不受影响。`;
      if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(ask)) return;
      const r = chooseProtocol(S, id, tier, gameplayId);
      crewPush(r.ok ? `开局协议：${p.name} 提升至 ${tier} 档（-${r.cost} PP）` : `开局协议未生效：${r.reason}`, r.ok ? 'good' : '');
      container._prgMetaSig = '';
      renderMetaSection(container);
      return;
    }
    // v5.4.3：深度节点仿研究点分组——点击分类标题折叠/展开，不再用分类 tab。
    const dFoldBtn = target.closest('[data-prg-depth-fold]');
    if (dFoldBtn) {
      const id = dFoldBtn.dataset.prgDepthFold;
      prgDepthFold[id] = !prgDepthFold[id];
      renderMetaSection(container);
      return;
    }
    const dBtn = target.closest('[data-prg-depth]');
    if (dBtn) {
      const id = dBtn.dataset.prgDepth;
      if (hasDepthNode(S, id)) return;
      const r = buyDepthNode(S, id);
      crewPush(r.ok ? `深度节点已解锁：${r.node.name}` : `深度节点未解锁：${r.reason}`, r.ok ? 'good' : '');
      container._prgMetaSig = '';
      renderMetaSection(container);
      return;
    }
    const mBtn = target.closest('[data-prg-memory]');
    if (mBtn) {
      const r = pickMemory(S, mBtn.dataset.prgMemory, pickGameplay());
      crewPush(r.ok ? '拾取记忆：已记录上一局的经验' : `拾取失败：${r.reason}`, r.ok ? 'good' : '');
      container._prgMetaSig = '';
      renderMetaSection(container);
    }
  });
}

// v5.2.24（第 7 轮反馈⑤）：深度节点按玩法分类 + 随章节逐类显现。
// v5.4.3：分类不再用 tab 切换，改为研究点式可折叠分组（会话级折叠状态，不落盘）。
let prgDepthFold = {};

function renderMetaSection(container) {
  const rankEl = container.querySelector('#prg-meta-rank');
  const depthEl = container.querySelector('#prg-meta-depth');
  const memEl = container.querySelector('#prg-meta-memory');
  if (!rankEl || !depthEl || !memEl) return;
  const rank = rankOf(S);
  const rb = rankBonus(rank);
  const mp = S.memoryPick;
  const chNow = parseInt(String(S.chapter || '1'), 10) || 1;
  const activeGames = GAMEPLAYS.filter(g => g.entry && chNow >= g.chapter);
  // 深度节点分类：只显示当前章节已到达的玩法（已有已解锁节点的玩法始终保留，防分类消失）
  const depthCats = GAMEPLAYS.filter(g => g.chapter <= chNow
    || DEPTH_NODES.some(n => n.gameplay === g.id && hasDepthNode(S, n.id)));
  const sig = [
    rank, rankTitle(rank), S.prestigePoints, S.es, S.memoryShards, Number(S.abyssEcho) || 0,
    JSON.stringify(S.ppProtocol || {}),
    JSON.stringify(S.depthNodes || {}), chNow, JSON.stringify(prgDepthFold),
    mp ? `${mp.picks.length}:${mp.choices.join(',')}:${memoryPickActive(S) ? 1 : 0}` : '-',
  ].join('|');
  if (container._prgMetaSig === sig) return;
  container._prgMetaSig = sig;

  const pp = Math.max(0, Math.round(Number(S.prestigePoints) || 0));
  const sumEl = container.querySelector('#prg-aux-sum');
  if (sumEl) sumEl.textContent = `职级 ${rank} · PP ${pp} · ES ${S.es || 0} · 回响 ${fmt(Number(S.abyssEcho) || 0)}`;

  // ---- 职级 / PP 开局协议 ----
  // v5.4.4：逐行拆开职级效果并加行距，数值等宽对齐，避免三项挤在一行。
  let rankHtml = `<div class="prg-rank-title">职级 <b style="color:var(--purple)">${rank} · ${rankTitle(rank)}</b></div>
    <div class="prg-rank-effects">
      <div class="prg-rank-label">职级效果</div>
      <div class="prg-rank-effect"><span>全局产出</span><b style="color:var(--green)">×${prestigeBoost(S).toFixed(2)}</b></div>
      <div class="prg-rank-effect"><span>下一局开局</span><b>+${fmt(rb.startEpBonus)} EP</b></div>
      <div class="prg-rank-effect"><span>开局协议上限</span><b>${rb.protocolTierMax} 档</b></div>
    </div>`;

  const pMap = protocolMap(S);
  rankHtml += `<div style="margin-top:8px;font-size:12px;color:var(--text-2)">开局协议 · 持有 PP <b>${pp}</b></div>
    <div style="font-size:11px;color:var(--text-3);margin-top:2px;line-height:1.7">可同时选择多个协议，各自独立升档、互不覆盖；协议永久保留并跨晋升生效。</div>`;
  for (const p of PP_PROTOCOLS) {
    const entry = pMap[p.id] || null;
    const gpId = p.id === 'special'
      ? ((entry && entry.gameplay) || (GAMEPLAYS[0] && GAMEPLAYS[0].id) || '')
      : null;
    const info = protocolUpgradeInfo(S, p.id, null, gpId);
    const cur = info.cur;
    const next = info.next;
    const cost = info.cost;
    const canPick = !info.maxed && pp >= cost;
    const label = info.maxed ? `已满 ${cur} 档`
      : (cur > 0 && !info.switchingGameplay) ? `升 ${next} 档（-${cost} PP）` : `选择（-${cost} PP）`;
    // v5.4.1：专精玩法下拉框只在「还能选且尚未选过」时可改；PP 不足或协议已选后灰显锁定。
    const gpLocked = p.id === 'special' && (!!entry || !canPick);
    const gpSel = p.id === 'special'
      ? `<select data-prg-pgame="${p.id}" ${gpLocked ? 'disabled' : ''} title="${gpLocked ? (entry ? '专精玩法已选定' : 'PP 不足') : '选择专精玩法'}" style="font-size:11px${gpLocked ? ';opacity:.45;cursor:not-allowed' : ''}">${GAMEPLAYS.map(g => `<option value="${g.id}" ${g.id === gpId ? 'selected' : ''}>${g.name || g.id}</option>`).join('')}</select>`
      : '';
    rankHtml += `<div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-size:11px">
      <span style="flex:1;color:${cur ? 'var(--purple)' : 'var(--text-2)'}">${p.name}${cur ? ` ${cur}档` : ''} —— ${p.desc}</span>
      ${gpSel}
      <button class="btn" data-prg-protocol="${p.id}" ${canPick ? '' : 'disabled'}>${label}</button>
    </div>`;
  }
  rankEl.innerHTML = rankHtml;

  // ---- ES 玩法深度节点：研究点式可折叠分组（标题 + 卡片网格），随章节逐类显现 ----
  //   节点只显示名字（说明收进 title），避免长文铺满整页；显示「ES 玩法深度节点」标题已删。
  let depthHtml = '';
  for (const g of depthCats) {
    const nodes = DEPTH_NODES.filter(x => x.gameplay === g.id);
    if (!nodes.length) continue;
    const folded = !!prgDepthFold[g.id];
    depthHtml += `<div class="rp-group-title" data-prg-depth-fold="${g.id}"><span class="rp-fold-arrow">${folded ? '▶' : '▼'}</span><b>${g.name}</b></div>`;
    if (folded) continue;
    depthHtml += `<div class="shop-grid">`;
    for (const n of nodes) {
      const owned = hasDepthNode(S, n.id);
      const afford = (S.es || 0) >= n.cost;
      depthHtml += `<div class="item${owned ? ' v21 owned-item' : (afford ? '' : ' cant')}" data-prg-depth="${n.id}" title="${n.desc}">
        <div class="name"><span title="${n.desc}">${n.name}</span><span class="count mono">${owned ? '已解锁' : ''}</span></div>
        <div class="desc">${n.desc}</div>
        <div class="cost mono">${owned ? '✦ 已解锁' : `${n.cost} ES`}</div>
      </div>`;
    }
    depthHtml += `</div>`;
  }
  if (!depthHtml) depthHtml = `<div style="font-size:11px;color:var(--text-3)">暂无可显示的深度节点</div>`;
  depthEl.innerHTML = depthHtml;

  // ---- 拾取记忆 ----
  let memHtml = '';
  if (mp) {
    const left = (S.memoryShards || 0);
    memHtml += `<div style="font-size:12px;color:var(--text-2)">拾取记忆${memoryPickActive(S) ? '' : '（窗口已结束）'} · 剩余碎片 ${left}</div>`;
    if (memoryPickActive(S) && mp.picks.length < PICK_MEMORY.maxPicks) {
      memHtml += `<div style="font-size:11px;color:var(--text-3);margin-bottom:4px">每次消耗 ${PICK_MEMORY.costPerPick} 碎片 + ${PICK_MEMORY.daysPerPick} 天</div>`;
      if (activeGames.length) {
        memHtml += `<select data-prg-mgame style="font-size:11px;margin-bottom:4px">${activeGames.map(g => `<option value="${g.id}">${g.name}</option>`).join('')}</select>`;
      }
      for (const id of mp.choices) {
        const c = MEMORY_CHOICES.find(x => x.id === id);
        if (!c) continue;
        const can = left >= PICK_MEMORY.costPerPick;
        memHtml += `<div style="display:flex;align-items:center;gap:8px;margin:4px 0;font-size:11px">
          <span style="flex:1;color:var(--text-2)">${c.name} —— ${c.desc}</span>
          <button class="btn" data-prg-memory="${c.id}" ${can ? '' : 'disabled'}>拾取</button>
        </div>`;
      }
    } else {
      memHtml += `<div style="font-size:11px;color:var(--text-3)">${mp.picks.length >= PICK_MEMORY.maxPicks ? '本次晋升拾取次数已用尽' : '窗口已结束，剩余碎片将按每枚 2 PP 结算'}</div>`;
    }
  } else {
    memHtml = `<div style="font-size:11px;color:var(--text-3);line-height:1.7">首次晋升结算后开启「拾取记忆」：每次晋升有 3 天窗口期，最多拾取 3 次。</div>`;
  }
  memEl.innerHTML = memHtml;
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
