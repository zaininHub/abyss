// v3.1.0 反馈③：线程拟人化「班组面板」——个人档案卡（状态灯/心情/个人产出/累计贡献）+ 班组事件流水
// 设计边界：薪资四态仍是全局状态机（wages.js），个人卡片的状态灯派生自全局态；
// 个体差异通过「个人产出基数（招募时随机）/ 心情（正交叠加）/ 累计贡献（按实际入账份额分摊）」表达。
// v3.7.2 反馈③：卡面不再展示共事时长（信息噪音，且与岗位调度无关）。
// 流水 st.crewFeed 持久化（cap 40，随存档落盘），跨刷新保留——流失的线程不会被遗忘。
import { S } from '../state.js';
import { STAR_TASKS, SECTORS } from '../data/galacticWar.js';
import { fmtMultDelta } from '../core/format.js';
import { dutyPool, orgActive, orgLineOf, loyaltyPerSecOf } from './faithChronicle.js'; // v4.6.28：宗教编制子页 // v4.6.64：宗室只读展示（操作集中在宗教面板） // v4.6.66b：班组侧宗室不再显示编制/堂口/忠诚行 // v4.8.7：分宗后只显示本线可经营组织
import { religionUnlocked } from '../data/religions.js'; // v4.6.28：宗教子 tab 显隐
import { FAITH_ORGS, FAITH_LINES, DUTY, dutyTierOf } from '../data/faithCampaigns.js'; // v4.6.28：组织/战线清单
import { ensureChron } from './faithChronicle.js'; // v4.6.28：编制子页账本
import { save } from '../state.js';
import { dirty } from '../core/runtime.js';
// v4.6.28：宗教编制失败提示走 crewPush（班组流水，crew 自有日志，不引 toast 防模块环） // v3.12.0 反馈⑮：倍率 → 带符号百分比
import { fmt, isLazy, staffSalaryFor, threadOutMult } from './economy.js'; // v4.2.7：个人消耗显示复用薪资真源（函数提升使 crew↔economy 循环 import 安全）；v4.3.18 反馈②：产线乘数补齐卡面产出口径；v4.3.23 反馈①：领导津贴下线
import { moodMultFor, CONVERTERS, HYPER_CONVERTER_ID } from '../data/threads.js';
import { BALANCE } from '../data/balance.js';
// v5.0：星际线程独立池（参考宗室，不占本职班组、不与宗室抢人）
import {
  starThreadsUnlocked, ownedStarThreads, starLineUnlocked,
  starThreadEffectiveOutput, assignStarThreadLine, starThreadRestDays, starThreadResting,
} from './starThreads.js';
import { STAR_LINES } from '../data/starLines.js';
import { starThreadDrain } from '../data/starThreads.js';
import {
  threadProfession, isLeader, isLazyProfession, threadLevel,
  autoAssignThreads, bindThread, unbindThread, releaseAllThreads, threadLevelMult, threadBindOutputFactor,
  unlockedConverterIds, converterLoad, converterCapacity, converterEnabled,
  leaderGlobalMult, leaderGlobalPercent,
} from './threadBinding.js'; // v3.3.0 线程绑定系统 // v3.3.2 反馈②：班组不再展示转化器开关（统一在快捷开关/研究点/异兽页） // v4.3.20 反馈②：未开启岗位灰显 // v4.3.23 反馈①：领导等级走普通 XP 路径（levelUpLeader/canLevelUpLeader 下线）
// v3.7.3 反馈①：班组下拉与筛选按钮只列岗位名，不再附「在岗/容量」数字。

const MOOD_ICON = { '超频': '⚡', '优化': '🔧', '高效': '✨', '正常': '🙂', '阻塞': '⏸️', '死锁': '💀', '虔诚': '🙏', '传奇': '🌟' };
const escAttr = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATE_META = {
  ok:      { label: '满薪运行', color: 'var(--good,#3fb950)' },
  debt:    { label: '欠薪降效', color: 'var(--warn,#c8a24a)' },
  dormant: { label: '强制休眠', color: '#ff9800' },
  losing:  { label: '流失预警', color: 'var(--bad,#f85149)' },
};
const PAGE_SIZE = 6; // v3.2.3 反馈①：班组档案卡分页浏览；v3.12.13 反馈#172：一页 5 条；v4.0.1 反馈③：一页 6 条
let crewPage = 1; // v4.3.6b：语义 = 已展示 chunk 数（累积加载，非翻页替换，1 起步）——已展示 = crewPage * PAGE_SIZE 条
let crewFilter = ''; // v3.4.6 反馈⑥：岗位筛选（'' = 全部；'free' = 空闲；其余 = converter id）——会话级，不落盘
let crewFilterOpen = false; // v4.6.65（用户 12-05）：岗位筛选默认收起，点「筛选」按钮展开——会话级，不落盘
// v4.6.28：线程管理平级子 tab——'crew'（班组，原样）| 'faith'（宗教编制）。会话级，不落盘。
let crewSubTab = 'crew';
// v5.0：星际子页只做「查看 + 分配航线」——每张线程卡用下拉框选空闲/航线，升级统一在星级大模块。
let starPage = 1;

// 班组流水：cap 40 滚动窗口，随存档持久化
export function crewPush(msg, cls = '', st = S) {
  if (!Array.isArray(st.crewFeed)) st.crewFeed = [];
  st.crewFeed.push({ t: Date.now(), msg, cls });
  if (st.crewFeed.length > 40) st.crewFeed.splice(0, st.crewFeed.length - 40);
}

// v3.6.2 反馈①：班组面板 ≥10 条线程后解锁。
//   达标即置持久标记（跨转生保留）：线程后来流失也不收回面板；旧档（已有 ≥10 线程）加载即自动达标。
export function crewShown(st = S) {
  if (st._crewUnlocked) return true;
  if ((st.cultists || []).length >= (BALANCE.thread.crewUnlockThreads || 10)) { st._crewUnlocked = true; return true; }
  return false;
}

// 全局态元信息（状态灯颜色/文案）：待招募 → 懒惰 → 四态
// v4.0.0 反馈④：面板不再渲染此状态行，但四态薪资机制仍是真实玩法，
//   此函数作为状态真源由 main.js 注册到 __qa 只读钩子（避免留下无消费的死导出）。
export function crewStateMeta(st = S) {
  if (!st.cultists.length) return { label: '待招募', color: 'var(--text-3,#6e7681)' };
  if (isLazy()) return { label: `懒惰怠工 · 产出 ${fmtMultDelta(BALANCE.lazy.prodMult)} 消耗 ${fmtMultDelta(BALANCE.lazy.costMult)}`, color: 'var(--warn,#c8a24a)' };
  return STATE_META[(st.wageState || {}).state] || STATE_META.ok;
}

// v4.6.64（用户 12-05）：班组边的「宗教」子页改为「宗室」只读总览——
//   招募/解散/停用/投喂筹码全部收归宗教面板内的宗室区块；此处与「班组」平级两 tab，选中高亮。
//   文案去掉「EP 供给换 FP 香火 · 薪资减半 · 不占本职班组」——线程=宗室，运行吃 FP、产忠诚度。
function renderFaithSub(container, st = S) {
  const chron = ensureChron();
  const duty = (st.religion && st.religion.duty) || { state: 'ok', off: {} };
  const orgs = Object.values(FAITH_ORGS)
    .map(o => ({ def: o, line: orgLineOf(o.id) ? chron.lines[orgLineOf(o.id).id] : null }))
    .filter(x => x.line && x.line.splitOrg && orgActive(x.def.id));
  const pool = dutyPool();
  const rows = orgs.map(({ def: o }) => {
    const members = pool.filter(c => c.org === o.id);
    const off = duty.off && duty.off[o.id];
    const live = orgActive(o.id);
    const active = live && !off; // v5.2.24：停用/未落成时只读卡显示 0 产出与 0 耗 FP
    // v4.6.66b（用户 12-05 第 1 条）：班组侧宗室不显示「编制/堂口/忠诚」信息行；线程卡字号颜色与班组卡对齐
    //   （数值 b 用 c-out/c-sal 着色，负消耗与班组「-Y EP/s」同式）。
    const cards = members.map(c => {
      const lvl = threadLevel(c);
      const out = active ? loyaltyPerSecOf(c) : 0;
      const fp = active ? DUTY.fpDrainPerSec * dutyTierOf(c) : 0;
      return `<div class="crew-card">
        <div class="crew-line crew-line-id">
          <span class="crew-avatar" title="${escAttr(c.name)} · Lv.${lvl} · ${escAttr(c.mood || '正常')}" aria-label="${escAttr(c.name)} Lv.${lvl}">${MOOD_ICON[c.mood] || '🙂'}</span>
          <span class="crew-name">${escAttr(c.name)}</span> <span class="crew-lv">Lv.${lvl}</span>
        </div>
        <div class="crew-line crew-line-num">
          <span class="crew-num">忠诚 +<b class="c-out">${out.toFixed(2)}</b>/s</span>
          <span class="crew-num">-<b class="c-sal">${fp.toFixed(2)}</b> FP/s</span>
        </div>
      </div>`;
    }).join('');
    // v4.6.67（用户 12-05）：不再套 .religion-seal-row 的底色罩子——与班组页一致：普通标题行 + 卡片栅格；
    //   组织名用班组卡同款 12px 加粗，字号/颜色与班组 UI 对齐。
    return `<div style="margin:2px 0 10px">
      <div style="font-size:12px;font-weight:bold;color:var(--text);margin-bottom:4px">${o.icon} ${o.name}</div>
      ${cards ? `<div class="crew-grid">${cards}</div>` : '<div style="font-size:11px;color:var(--text-3)">尚无宗室线程</div>'}
    </div>`;
  }).join('');
  const deadTip = duty.state === 'dead' ? `<div style="font-size:12px;color:var(--bad,#f85149);margin:6px 0">⚠️ 宗室断供——全部线程停产，FP 补足自动恢复</div>` : '';
  container.innerHTML = `
    ${crewTabBarHtml('faith', true, starThreadsUnlocked())}
    ${deadTip}<div>${rows}</div>`;
  if (!container._pilgrimDelegated) {
    container._pilgrimDelegated = true;
    container.addEventListener('click', (ev) => {
      const tab = ev.target.closest && ev.target.closest('[data-sub-tab]');
      if (tab) {
        const v = tab.dataset.subTab;
        crewSubTab = v === 'faith' ? 'faith' : v === 'star' ? 'star' : 'crew';
        crewFilterOpen = false; // v4.6.65：切页时筛选保持收起
        clearTimeout(container._starIdleTimer);
        container._lastSig = ''; // v4.6.65：子页互切强制整页重建
        renderCrewPanel(container, st);
      }
    });
  }
}

// v5.0：班组第三子页「星际」——抽卡获得的独立线程池，参考宗室只读/调度语义。
function renderStarSub(container, st = S) {
  if (container._crewSelectOpen) return; // 原生下拉展开时冻结重绘，避免每秒快刷把 select 重建导致秒收起
  const owned = ownedStarThreads();
  const unlockedLines = STAR_LINES.filter(l => starLineUnlocked(l.id));
  const list = owned;
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  if (starPage > pageCount) starPage = pageCount;
  const shown = list.slice(0, starPage * PAGE_SIZE);
  const bound = new Set([
    ...Object.values((st.galactic && st.galactic.tasks) || {}).flatMap(t => (t && t.threadIds) || []),
    ...Object.values((st.galactic && st.galactic.attacks) || {}).map(a => a && a.threadId).filter(Boolean),
  ]);
  const idleCount = list.filter(x => !x.t.active && !bound.has(x.def.id) && !starThreadResting(x.t)).length;
  const keep = container._starKeepScroll != null ? container._starKeepScroll : container.scrollTop;
  container._starKeepScroll = null;
  container._starTotal = list.length;

  const cards = shown.map(({ def, t }) => {
    const out = starThreadEffectiveOutput(def, t);
    const drain = starThreadDrain(def, t);
    const rest = starThreadRestDays(t);
    const lineId = t.line || '';
    const working = !!lineId && !!t.active && rest <= 0;
    const isBound = bound.has(def.id);
    const opts = [`<option value=""${lineId ? '' : ' selected'}>空闲</option>`]
      .concat(unlockedLines.map(l => `<option value="${l.id}"${lineId === l.id ? ' selected' : ''}>${l.icon} ${l.name}线</option>`))
      .join('');
    // v5.0：外框颜色与大模块征召卡一致——按线程星级（5★金 / 4★紫 / 3★青）着色。
    const lvColor = def.rarity === 5 ? 'var(--gold,#e3b341)' : def.rarity === 4 ? 'var(--purple,#bc8cff)' : 'var(--cyan,#4a9eff)';
    const taskEntry = Object.entries((st.galactic && st.galactic.tasks) || {}).find(([, tk]) => tk && (tk.threadIds || []).includes(def.id));
    const taskName = taskEntry ? ((STAR_TASKS[taskEntry[0]] && STAR_TASKS[taskEntry[0]].name) || '任务') : '';
    const attackEntry = Object.entries((st.galactic && st.galactic.attacks) || {}).find(([, a]) => a && a.threadId === def.id);
    const attackName = attackEntry ? ((SECTORS.find(s => s.id === attackEntry[0]) || {}).name || attackEntry[0]) : '';
    const gameDay = (st.starchart && st.starchart.day) || 0;
    const attackLeft = attackEntry && attackEntry[1]
      ? Math.max(0, Math.ceil((Number(attackEntry[1].durDays) || 0) - (gameDay - (Number(attackEntry[1].startDay) || 0))))
      : 0;
    return `<div class="crew-card" style="border-color:${lvColor};border-left:3px solid ${lvColor};box-shadow:inset 0 0 0 1px ${lvColor}">
      <div class="crew-line crew-line-id">
        <span class="crew-avatar" title="${escAttr(def.name)} · Lv.${t.lv}">${def.icon}</span>
        <span class="crew-name">${escAttr(def.name)}</span> <span class="crew-lv" style="color:${lvColor}">Lv.${t.lv}</span>
      </div>
      <div class="crew-line crew-line-num">
        ${isBound
          ? (attackEntry
            ? `<span class="crew-num" style="color:var(--cyan)">进攻中：${escAttr(attackName)}（${attackLeft} 天）</span>`
            : `<span class="crew-num" style="color:var(--cyan)">任务中：${escAttr(taskName)}</span>`)
          : rest > 0
          ? `<span class="crew-num" style="color:var(--warn,#d29922)">休息中 ${Math.ceil(rest)} 天</span>`
          : working
            ? `<span class="crew-num">进度 +<b class="c-out">${out.toFixed(2)}</b>/s</span>
        <span class="crew-num">-<b class="c-sal">${drain.toFixed(2)}</b> CPS/s</span>`
            : '<span class="crew-num" style="color:var(--text-3)">空闲</span>'}
      </div>
      ${isBound || rest > 0 ? '' : `<div class="crew-line crew-line-act" style="display:flex;gap:6px;align-items:center">
        <select data-star-line="${def.id}" title="分配航线">${opts}</select>
      </div>`}
    </div>`;
  }).join('');

  const deadTip = st.starchart && st.starchart.supplyCut
    ? `<div style="font-size:12px;color:var(--bad,#f85149);margin:6px 0">⚠️ 星际燃料断供——全部星际线程停产，CPS 补足自动恢复</div>` : '';

  container.innerHTML = `
    ${crewTabBarHtml('star', religionUnlocked() && faithSubReady(st), true)}
    <div style="font-size:11px;color:var(--text-3);margin-bottom:6px">空闲 ${idleCount} · 共 ${list.length}</div>
    ${deadTip}
    ${cards ? `<div class="crew-grid">${cards}</div>` : '<div style="font-size:11px;color:var(--text-3)">尚无星际线程——征召后自动出现在这里</div>'}`;

  if (keep > 0) requestAnimationFrame(() => { container.scrollTop = keep; });

  if (!container._starDelegated) {
    container._starDelegated = true;
    container.addEventListener('click', (ev) => {
      const tab = ev.target.closest && ev.target.closest('[data-sub-tab]');
      if (tab) {
        const v = tab.dataset.subTab;
        crewSubTab = v === 'faith' ? 'faith' : v === 'star' ? 'star' : 'crew';
        crewFilterOpen = false;
        clearTimeout(container._starIdleTimer);
        container._lastSig = '';
        renderCrewPanel(container, st);
      }
    });
    container.addEventListener('change', (ev) => {
      const sel = ev.target.closest && ev.target.closest('[data-star-line]');
      if (!sel) return;
      const r = assignStarThreadLine(sel.dataset.starLine, sel.value);
      if (!r.ok) crewPush(r.reason, 'bad');
      // 原生下拉仍持有焦点时延迟重绘，避免选择器刚提交就被面板重建收起。
      if (container._crewSelectOpen) container._crewSelectNeedsRender = true;
      else renderCrewPanel(container, st);
    });
    container.addEventListener('scroll', () => {
      if (crewSubTab !== 'star') return;
      clearTimeout(container._starIdleTimer);
      if (starPage > 1) {
        // 10s 无滚动回缩到第一组，与班组累积列表同款。
        container._starIdleTimer = setTimeout(() => {
          starPage = 1;
          container._starKeepScroll = null;
          renderCrewPanel(container, st);
        }, 10000);
      }
      const total = container._starTotal || 0;
      if (starPage * PAGE_SIZE >= total) return;
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 20) {
        starPage++;
        container._starKeepScroll = container.scrollTop;
        renderCrewPanel(container, st);
      }
    }, { passive: true });
  }
}

// v4.6.66（用户 12-05 第 6 条）：宗教面板「招募」成功后把班组侧自动切到「宗室」子页。
//   跨模块用自定义事件而非 import 回调——religions↔crew 经 economy 已有环，避免再加一条。
if (typeof document !== 'undefined') {
  document.addEventListener('crew:switch-subtab', (ev) => {
    const tab = ev && ev.detail && ev.detail.tab;
    crewSubTab = tab === 'faith' ? 'faith' : 'crew';
    crewFilterOpen = false;
    const host = document.getElementById('crew-panel');
    if (host) { host._lastSig = ''; renderCrewPanel(host); }
  });
}

// v4.6.64：班组/宗室两 tab（选中高亮）——班组页与宗室页共用
// v4.6.65（用户 12-05）：高亮改为实色 accent（bg-3 在深色背景上几乎看不出来）
function crewTabBarHtml(active, showFaith = true, showStar = false) {
  const sel = 'background:var(--accent,#4a9eff);color:#0b0e14;font-weight:600;border-color:var(--accent,#4a9eff)';
  return `<div class="orch-block-title crew-block-title" style="display:flex;align-items:center;gap:4px">
    <button class="btn" data-sub-tab="crew" style="padding:2px 10px${active === 'crew' ? ';' + sel : ''}">班组</button>
    ${showFaith ? `<button class="btn" data-sub-tab="faith" style="padding:2px 10px${active === 'faith' ? ';' + sel : ''}">宗室</button>` : ''}
    ${showStar ? `<button class="btn" data-sub-tab="star" style="padding:2px 10px${active === 'star' ? ';' + sel : ''}">星际</button>` : ''}
  </div>`;
}

// v4.8.12 反馈②：班组旁的「宗室」子页只在宗室真正可用（已分宗且组织发源地落成）后出现；
//   宗教已唤醒但还没分宗/没建发源地时，不再挂一个空的宗室页。
function faithSubReady(st = S) {
  const chron = ensureChron();
  return Object.values(FAITH_ORGS).some(o => {
    const line = orgLineOf(o.id) ? chron.lines[orgLineOf(o.id).id] : null;
    return !!(line && line.splitOrg && orgActive(o.id, st));
  });
}

export function renderCrewPanel(container, st = S) {
  if (!container) return;
  // v4.6.28：平级子 tab——宗教觉醒后显示「宗教」页（朝圣者编制管理）；未觉醒只渲染班组，零新增。
  // v4.8.12 反馈②：宗室未解锁（未分宗/发源地未落成）时不展示「宗室」子页。
  // v5.0：累计 3 次星际探索后出现第三子页「星际」。
  const faithTab = religionUnlocked() && faithSubReady(st);
  const starTab = starThreadsUnlocked();
  if (!faithTab && crewSubTab === 'faith') crewSubTab = 'crew';
  if (!starTab && crewSubTab === 'star') crewSubTab = 'crew';
  if (crewSubTab === 'faith' && faithTab) { renderFaithSub(container, st); return; }
  if (crewSubTab === 'star' && starTab) { renderStarSub(container, st); return; }
  // v3.6.3 反馈③：只展示已解锁岗位（超线程恒解锁）；筛选目标若是已隐藏的旧岗位则回到「全部」
  const visibleTypes = unlockedConverterIds();
  if (crewFilter && crewFilter !== 'free' && !visibleTypes.includes(crewFilter)) crewFilter = '';
  // v3.4.6 反馈⑥：岗位筛选——先过滤再分页（'' 全部 / 'free' 空闲 / converter id）
  // v4.6.28：朝圣者（c.org）不在班组页显示——编制管理在「宗教」子页
  const all = st.cultists.filter(c => !c.org);
  const filtered = !crewFilter ? all : all.filter(c => crewFilter === 'free' ? !c.boundTo : c.boundTo === crewFilter);
  const n = filtered.length;
  const nTotal = all.length;
  // v4.3.6b：累积加载 chunk 钳制——chunk 语义 = 已展示组数（1 起步），不超过总页数
  const pageCount = Math.max(1, Math.ceil(n / PAGE_SIZE));
  if (!Number.isFinite(crewPage) || crewPage < 1) crewPage = 1; // 初始至少展示第一组
  if (crewPage > pageCount) crewPage = pageCount;
  const start = 0, end = Math.min(crewPage * PAGE_SIZE, n); // v4.3.6b：累积渲染 0..end（旧卡保留）
  const pageCultists = filtered.slice(start, end);
  const detail = pageCultists.map(c => `${c.name}:${c.mood}:${c.profession}:${c.level}:${c.xp ? Math.floor(c.xp) : 0}:${c.boundTo || ''}:${c.leader ? 1 : 0}`).join(',');
  // v3.6.3 ③：可见岗位列表必须进签名——否则模块解锁后线程数据没变，面板会走增量刷新而不重建下拉
  // v4.0.0 反馈④：状态行已下线，签名不再因全局状态变化触发整卡重建；
  //   crewStateMeta() 仍保留导出（供其它模块/QA 读取），但面板不再渲染其文案与颜色。
  // v4.2.7 反馈③：fold 态入签名——否则点击标题时数据未变走增量刷新，折叠标题/内容体不重建（点了没反应）
  // v4.3.18 反馈①：有领导态入签名——智能分配按钮 disabled 随领导存在性切换，不入签名则
  //   晋升/卸任后 detail 未变走增量刷新，灰显不解除
  // v4.3.23 反馈①：领导等级 = 普通等级（c.level 已入 detail），独立 leadlv 段下线
  const hasLeaderNow = (st.cultists || []).some(c => isLeader(c));
  const sig = `${n}|${crewPage}|${detail}|${crewFilter}|${visibleTypes.join(',')}|lead:${hasLeaderNow ? 1 : 0}|f:${crewFilterOpen ? 1 : 0}`; // v4.6.65：筛选展开态入签名，否则点「筛选」走增量刷新不重建下拉
  // 原生 <select> 展开期间绝不能改写其所在 DOM：无论重渲染来自 1s shop-unlock
  // 还是外部 dirty，innerHTML 重建都会让浏览器立刻关闭下拉。动态数字在 refreshCrewDyn
  // 仍会更新；待 focusout 后下一帧再允许按签名重建。
  if (container._crewSelectOpen) { refreshCrewDyn(container, start, pageCultists); return; }
  if (container._lastSig === sig) { refreshCrewDyn(container, start, pageCultists); return; } // 增量：内容未变只刷新动态数值
  container._lastSig = sig;
  // v4.3.14 反馈①：卡片 HTML 生成提取为局部函数——主循环与「自动填充」共用（消除两份拷贝漂移）。
  const crewCardHtml = (c) => {
    const p = threadProfession(c);
    // v4.3.19 反馈①：擅长岗位图标悬浮说明增强——原 title 只写岗位名（懒散者写 desc 长句），且原生
    //   title 有 ~1s 显示延迟被玩家感知为「问号没有任何悬浮窗」。改 DOM 即时气泡（data-aff-tip 锚点，
    //   bindAffTipPop 委托 #crew-panel），文案三段式：职业身份 + 擅长岗位 + 机制说明。
    const affTip = p
      ? (p.affinity === 'command'
        ? `🎖️ ${p.name}：可晋升为领导者（★，全局产出 +1%），不占用生产岗位`
        : p.affinity
          ? `${p.icon} ${p.name} · 擅长「${CONVERTERS[p.affinity] ? CONVERTERS[p.affinity].name : p.affinity}」岗位——绑定该岗位无产出/消耗惩罚；绑定其他岗位：产出 ×0.6、消耗 ×1.5`
          : `😪 ${p.name}：天生怠惰——绑定任何岗位产出 ×0.4、消耗 ×2.25（惩罚更重，建议保持空闲）`)
      : '该线程暂无职业（擅长岗位图标问号光标）——绑定任何岗位都按普通惩罚计（产出 ×0.6、消耗 ×1.5）';
    const affinityName = p && p.affinity && CONVERTERS[p.affinity] ? CONVERTERS[p.affinity].name : (p ? p.desc : '无擅长岗位');
    const affinityIcon = p
      ? `<span class="crew-affinity" data-aff-tip="${escAttr(affTip)}" style="font-size:13px;cursor:help" aria-label="${escAttr(affTip)}">${p.icon}</span>`
      : `<span class="crew-affinity" data-aff-tip="${escAttr(affTip)}" style="font-size:13px;cursor:help" aria-label="${escAttr(affTip)}">·</span>`;
    const lvl = threadLevel(c);
    // v4.3.23 反馈①：领导等级 = 普通线程等级（c.level 真源，XP 自动升级）——卡面统一 Lv 显示
    const isLead = isLeader(c);
    const lvHtml = ` <span class="crew-lv">Lv.${lvl}</span>`;
    // v4.3.13 反馈⑥：领导徽章去「领导」字样只留星标——双字徽章把身份行挤出两列栅格导致错位；
    //   领导身份完整语义仍在悬浮（stateTip「 · 领导」）。
    // v4.3.25 反馈③：全局加成线性口径——Lv1 +1.00%，每级 +0.01 个百分点，无津贴
    const leaderBadge = isLead ? ` <span style="color:var(--good,#3fb950)" title="领导（全局产出 +1% 起、每级 +0.01%；等级按普通线程在岗经验自动提升）">★</span>` : '';
    // v4.0.0 反馈④：成员卡不再展示「😪怠惰」等状态文字（心情倍率仍有数值意义，保留）。
    // 下拉：空闲 + 已解锁岗位；旧档绑定到已隐藏岗位时仅为该线程保留一项，避免状态显示错乱
    // v4.3.19 反馈②：满员岗位从下拉源头移除（不止标「已满」）——用户口径「岗位满了，下拉框就
    //   应该没这个岗位」（超线程恒无上限除外）。容量 = 设施数量（灵感工坊 2 座 → 2 坑）；
    //   自身在岗岗位保留（原地重选不占新坑，bindThread 放行）；旧档隐藏岗位绑定项同保留。
    //   智能分配 / 招募增量安置本就容量感知，此处补齐手动路径的最后缺口（v4.3.15 只做了标注+拒绝）。
    // v4.3.20 反馈②：未开启转化的岗位不进 opts（灰显口径反转）——用户 v4.3.20 口径「转化开启
    //   才可以分配线程到岗，没开启转化下拉框该岗位灰显」：满员=移除，未开启=灰显 disabled，
    //   玩家仍能看见该岗位存在（知道开了开关就能分）。超线程恒可选（无转化开关）。
    const opts = visibleTypes.filter(t =>
      t === HYPER_CONVERTER_ID
      || t === c.boundTo
      || converterLoad(t) < converterCapacity(t));
    if (c.boundTo && !opts.includes(c.boundTo)) opts.push(c.boundTo);
    const bindOpts = ['<option value="">空闲</option>'].concat(
      opts.map(t => {
        const off = t !== HYPER_CONVERTER_ID && t !== c.boundTo && !converterEnabled(t);
        return `<option value="${t}" ${c.boundTo === t ? 'selected' : ''}${off ? ' disabled' : ''}>${CONVERTERS[t] ? CONVERTERS[t].name : t}${off ? '（未开启）' : ''}</option>`;
      })).join('');
    // 领导不能同时在岗位工作，但保留与岗位下拉同宽的占位，避免任命/卸任按钮横向跳位。
    // v4.6.22 反馈②：几何（宽/高/字号/内边距）全部交给 .crew-line-act 系列 CSS 统一管理
    //   （此前内联 font-size/padding 与样式表各说各话，领导占位 17px / 下拉 16px / 按钮 22px
    //   各自居中后顶点错开 1~3px，玩家看到「领导和其他线程的岗位 UI 不在一条线」）。
    const bindCtrl = isLead
      ? '<span class="crew-bind-placeholder" aria-hidden="true">领导席</span>'
      : `<select data-bind="${c.id}">${bindOpts}</select>`;
    // v4.3.15 反馈③：已有领导时其他线程不显示晋升按钮（领导唯一），卸任后恢复——
    //   「换领导」入口统一收敛到现任领导的「卸任★」，避免玩家误点直接顶替。
    // v4.3.23 反馈①：手动「升级★」按钮下线——领导等级走普通 XP 自动升级。
    const hasLeader = (st.cultists || []).some(x => isLeader(x) && x !== c);
    const leaderBtn = isLazyProfession(c) || (!isLead && hasLeader) ? '' :
      `<button class="btn" data-leader="${c.id}">${isLead ? '卸任★' : '晋升★'}</button>`; // v4.3.13 反馈⑥：去「领导」字样防错位
    // v4.2.8 反馈①②③：卡片三行紧凑栅格——
    //   ① 身份行：⚡心情图标（悬浮显示 岗位/超线程/心情/领导 完整状态）+ 线程名 + Lv + 擅长岗位图标（去文字，悬浮读名）；
    //   ② 数值行：+X EP/s -Y EP/s（带符号同式）；
    //   ③ 操作行：岗位下拉 + 晋升领导按钮 同排。
    //   保留 data-bind / data-leader / .c-out / .crew-avatar / .crew-affinity 全部既有钩子。
    const stateTip = `${c.name} · Lv.${lvl} · ${escAttr(c.boundTo ? (CONVERTERS[c.boundTo] ? CONVERTERS[c.boundTo].name : c.boundTo) : '空闲')}${c.mood ? ' · ' + c.mood : ''}${isLead ? ` · 领导（全局产出 +${leaderGlobalPercent().toFixed(2)}%）` : ''} · 擅长：${escAttr(affinityName)}`;
    return `<div class="crew-card">
      <div class="crew-line crew-line-id">
        <span class="crew-avatar" title="${stateTip}" aria-label="${stateTip}">${MOOD_ICON[c.mood] || '🙂'}</span>
        <span class="crew-name">${c.name}</span>${lvHtml}
        <span class="crew-aff-wrap">${affinityIcon}</span>${leaderBadge}
      </div>
      <div class="crew-line crew-line-num">
        ${isLead
          ? `<span class="crew-num">全局产出 +<b class="c-out">${leaderGlobalPercent().toFixed(2)}%</b></span>
        <span class="crew-num">-<b class="c-sal">0</b> EP/s</span>`
          : `<span class="crew-num">+<b class="c-out">0</b> EP/s</span>
        <span class="crew-num">-<b class="c-sal">0</b> EP/s</span>`}
      </div>
      <div class="crew-line crew-line-act">${bindCtrl}${leaderBtn}</div>
    </div>`;
  };
  let cards = '';
  for (const c of pageCultists) cards += crewCardHtml(c);
  if (!cards) cards = `<div class="crew-card more">${crewFilter ? '当前岗位暂无线程' : '暂无线程——去商店招募第一条线程'}</div>`;
  // v4.3.12 反馈①：进度文案删除——旧「已展示 N / M 条线程 · 下滑加载更多」常驻行在容器
  //   不可滚动时是死文案；改为仅列表真实可滚时显示「下滑加载更多」，否则不渲染 pager 行。
  //   可滚判定用近似（卡数 × 卡高 ~76px），渲染后由 crew-pager-maybe 二次校正（真实口径）。
  const approxH = end * 76 + 60; // 卡高 + 筛选行/标题
  const pager = end < n
    ? (approxH > container.clientHeight ? `<div class="crew-pager crew-pager-maybe"><span>下滑加载更多</span></div>` : '')
    : (pageCount > 1 ? `<div class="crew-pager"><span>已全部展示 ${n} 条线程${crewFilter && n !== nTotal ? `（筛选自全班组 ${nTotal}）` : ''}</span></div>` : '');
  // v3.3.1 反馈⑦：班组面板不再展示事件流水（日志区已承担记录；班组只保留人员与调度）
  // v4.6.64（用户 12-05）：班组/宗室平级两 tab、选中高亮；旧「班组 ▼」折叠标题退役（折叠与切页重复）。
  container.innerHTML = `
    ${(faithTab || starTab) ? crewTabBarHtml('crew', faithTab, starTab) : '<div class="orch-block-title crew-block-title"><span>班组</span></div>'}
    <div class="crew-actions" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
      <button class="btn" data-autobind="1" ${(st.cultists || []).some(c => isLeader(c)) ? '' : 'disabled'} title="${(st.cultists || []).some(c => isLeader(c)) ? '按设施容量分配：先把所有已解锁且开启的资源岗位按容量填满，放不下的才转入超线程；优先安排空闲线程，再纠正错位岗位；原本手动设定的超线程也会被拉回来优先补资源岗位' : '需先晋升一名领导（★）——领导是全局加成位、恒空闲，没有领导时全班组都在岗位上，没有可调配的全局位'}">智能分配</button>
      <button class="btn" data-release-all="1" title="把所有线程从岗位撤离，全部置为空闲（消耗恢复）">一键收回</button>
      <button class="btn" data-crew-filter-toggle="1" title="按线程类型（在岗岗位）筛选" style="font-size:12px">${crewFilter ? `筛选 · ${crewFilter === 'free' ? '空闲' : CONVERTERS[crewFilter].name}` : '筛选'} ${crewFilterOpen ? '▴' : '▾'}</button>
      ${crewFilterOpen ? `<select data-crew-filter-select title="按线程类型（在岗岗位）筛选" style="font-size:12px;padding:3px 8px;margin-left:4px;max-width:180px">
        <option value="" ${crewFilter === '' ? 'selected' : ''}>全部</option>
        <option value="free" ${crewFilter === 'free' ? 'selected' : ''}>空闲</option>
        ${visibleTypes.map(t => `<option value="${t}" ${crewFilter === t ? 'selected' : ''}>${CONVERTERS[t].name}</option>`).join('')}
      </select>` : ''}
    </div>
    <div class="crew-grid">${cards}</div>
    ${pager}
    </div>`;
  // v4.3.12 反馈①：pager 可滚判定二次校正——渲染后按真实 scrollHeight 口径，
  //   「不可滚但 pager 在」则移除（同步执行，无闪烁）。
  // v4.3.14 反馈①：滚动展开 bug 修复——班组卡是两列 grid（一行两个），首组 6 卡只占
  //   3 行，在宽视口下远不满容器（探针实测 ch=sh=600 不可滚）→ 玩家无法触底 →
  //   无法展开更多。参考成就口径补「自动填充」：渲染后若还有更多且内容不可滚，
  //   自动追加下一组（复用 crewCardHtml），循环直到可滚或全部展示（上限 pageCount 防失控）。
  {
    let guard = 0;
    while (crewPage < pageCount && container.scrollHeight <= container.clientHeight + 4 && guard++ < 50) {
      crewPage++;
      const end2 = Math.min(crewPage * PAGE_SIZE, n);
      const more = filtered.slice(pageCultists.length, end2).map(crewCardHtml).join('');
      if (!more) break;
      const grid = container.querySelector('.crew-grid');
      if (!grid) break;
      grid.insertAdjacentHTML('beforeend', more);
      pageCultists.push(...filtered.slice(pageCultists.length, end2)); // 后续 pager 文案口径
    }
    // 填充后按真实口径修正 pager（v4.3.14 反馈①：自动填充范式取代 crew-pager-maybe 二次校正——
    //   不可滚即自动追加下一组，pager 文案在填充后按真实组数回写）
    const pagerEl = container.querySelector('.crew-pager');
    if (pagerEl && crewPage >= pageCount) {
      const sp = pagerEl.querySelector('span');
      if (sp) sp.textContent = `已全部展示 ${n} 条线程${crewFilter && n !== nTotal ? `（筛选自全班组 ${nTotal}）` : ''}`;
    } else if (!pagerEl) {
      // 填充后仍不可滚且还有更多（罕见：卡高异常）→ 兜底补 pager
      if (crewPage < pageCount) container.insertAdjacentHTML('beforeend', '<div class="crew-pager crew-pager-maybe"><span>下滑加载更多</span></div>');
    }
  }
  // v3.2.3 反馈①：分页按钮事件委托（容器级，重建不丢）
  if (!container._crewDelegated) {
    container._crewDelegated = true;
    container.addEventListener('click', (ev) => {
      // v4.3.5 反馈③：移除 data-crew-page 按钮点击委托——按钮已删，滚动是唯一翻页入口
      //   （自动化脚本兼容：列表 scrollTop = scrollHeight 触发滚动翻页）
      const lb = ev.target.closest ? ev.target.closest('[data-leader]') : null;
      if (lb) {
        const c = st.cultists.find(x => String(x.id) === String(lb.dataset.leader));
        if (c) {
          // v3.3.1 反馈⑤：领导者同一时间只能有一位——晋升新人即自动卸任上一位
          if (!c.leader) {
            const prev = st.cultists.find(x => x.leader && x !== c);
            if (prev) {
              prev.leader = false;
              // v4.3.23 反馈①：卸任/任命都不动 level/xp——等级是线程自身属性，跨任命保留
              crewPush(`【${prev.name}】卸任领导者（Lv.${threadLevel(prev)} 经验保留，回归普通线程）`);
            }
            c.leader = true;
            // v4.3.23 反馈①：任命不再重置 worker 等级——领导等级 = 普通线程等级，
            //   在岗持续积 XP 自动升级（tickThreads），晋升高等级线程当领导加成更高。
            // v3.7.1 反馈①：领导者只提供全局加成，不能同时占用岗位
            if (c.boundTo) { unbindThread(c); crewPush(`【${c.name}】撤离原岗位`); }
            const pct = (leaderGlobalMult() - 1) * 100;
            crewPush(`【${c.name}】就任领导（Lv.${threadLevel(c)}，全局产出 +${pct.toFixed(2)}%，随等级提升）`, 'good');
          } else {
            // v4.3.23 反馈①：卸任保留等级（等级是线程自身属性）
            c.leader = false;
            crewPush(`【${c.name}】卸任领导者（Lv.${threadLevel(c)} 经验保留，回归普通线程）`);
          }
          renderCrewPanel(container);
        }
        return;
      }
      // v4.3.23 反馈①：手动「升级★」按钮下线——领导等级走普通 XP 自动升级，data-lead-up 处理段删除
      const ab = ev.target.closest ? ev.target.closest('[data-autobind]') : null;
      if (ab) {
        // v4.3.13 反馈⑥：智能分配前置要求已设置领导——领导是全局加成位、恒空闲，
        //   无领导时全班组都在岗位上，玩家没有可调配的全局位；先晋升一名领导再分配。
        if (!(st.cultists || []).some(c => isLeader(c))) {
          crewPush('请先晋升一名领导（★），再使用智能分配', 'bad');
          renderCrewPanel(container);
          return;
        }
        // v3.3.5 反馈①：每次点击都对当前线程做一次完整重排（不再只填空闲线程）
        const k = autoAssignThreads();
        crewPush(k > 0 ? `智能分配：调整 ${k} 条线程（先填满资源岗位，其余转入超线程）` : '智能分配：当前分配已是最优，无需调整', k > 0 ? 'good' : '');
        renderCrewPanel(container);
        return;
      }
      // v4.6.28 可玩性修复：子 tab 切换原来只挂在 _pilgrimDelegated（faith 子页渲染后才绑定），
      //   班组视图点「宗教」按钮无任何响应——编制功能从首页不可达。补班组侧分支。
      const tabBtn = ev.target.closest ? ev.target.closest('[data-sub-tab]') : null;
      if (tabBtn) {
        const v = tabBtn.dataset.subTab;
        crewSubTab = v === 'faith' ? 'faith' : v === 'star' ? 'star' : 'crew';
        crewFilterOpen = false; // v4.6.65：切页时筛选保持收起
        clearTimeout(container._starIdleTimer);
        container._lastSig = ''; // v4.6.65：子页互切必须整页重建（faith 子页不更新 _lastSig，否则切回班组被增量刷新挡掉）
        renderCrewPanel(container, st);
        return;
      }
      // v4.6.65（用户 12-05）：岗位筛选默认收起，点「筛选」展开/收起下拉框
      const fToggle = ev.target.closest ? ev.target.closest('[data-crew-filter-toggle]') : null;
      if (fToggle) {
        crewFilterOpen = !crewFilterOpen;
        renderCrewPanel(container, st);
        return;
      }
      // v3.7.2 反馈②：一键收回——所有线程撤离岗位，全部置于空闲
      const ra = ev.target.closest ? ev.target.closest('[data-release-all]') : null;
      if (ra) {
        const k = releaseAllThreads();
        crewPush(k > 0 ? `一键收回：${k} 条线程撤离岗位，全部置为空闲（消耗恢复）` : '一键收回：当前没有在岗线程', k > 0 ? 'good' : '');
        renderCrewPanel(container);
        return;
      }
    });
    // 职位 select 是原生弹层：pointerdown 的 stopPropagation 只能挡事件，却挡不住
    // frameSystems 每秒调用 renderCrewPanel() 的 innerHTML 重建；一重建浏览器就强制收起。
    // 捕获焦点期作为 DOM 冻结窗口：focusin 打开锁，change/focusout 解锁并只在真正变更后重绘。
    // v5.0：星际航线下拉与班组岗位下拉同款——原生弹层期间冻结面板重建，否则每秒帧刷会强制收起（闪退）。
    const isBindSelect = (target) => target && target.closest && (target.closest('select[data-bind]') || target.closest('select[data-star-line]'));
    const releaseBindSelectLock = () => {
      if (!container._crewSelectOpen) return;
      container._crewSelectOpen = false;
      // 下一帧才重绘，先让浏览器完成原生 select 的关闭与 change 派发。
      requestAnimationFrame(() => {
        if (container._crewSelectNeedsRender) {
          container._crewSelectNeedsRender = false;
          renderCrewPanel(container);
        }
      });
    };
    container.addEventListener('pointerdown', (ev) => {
      if (isBindSelect(ev.target)) {
        container._crewSelectOpen = true;
        ev.stopPropagation();
      }
    });
    container.addEventListener('focusin', (ev) => {
      if (isBindSelect(ev.target)) container._crewSelectOpen = true;
    });
    container.addEventListener('focusout', (ev) => {
      if (isBindSelect(ev.target)) releaseBindSelectLock();
    });
    container.addEventListener('change', (ev) => {
      // v3.12.13 反馈#172：线程类型筛选下拉框
      const fsel = ev.target.closest ? ev.target.closest('[data-crew-filter-select]') : null;
      if (fsel) {
        crewFilter = fsel.value || '';
        crewPage = 1; // v4.3.6b：筛选变更重置为初始一组（累积语义下 1 = 首组已展示）
        renderCrewPanel(container);
        return;
      }
      const sel = ev.target.closest ? ev.target.closest('[data-bind]') : null;
      if (!sel) return;
      // 下拉点击不触发班组折叠/重建；仅 change 时更新绑定，避免原生选择器被立即收起
      const c = st.cultists.find(x => String(x.id) === String(sel.dataset.bind));
      if (!c) return;
      const v = sel.value;
      if (v) {
        // v4.3.15 反馈②：bindThread 容量钳制拒绝（岗位满员）→ 回显旧值 + 提示玩家
        if (!bindThread(c, v)) {
          crewPush(`【${c.name}】分配失败：${CONVERTERS[v] ? CONVERTERS[v].name : v} 已满员（容量 = 设施数量），请先升级设施或换岗`, 'bad');
          sel.value = c.boundTo || '';
          return;
        }
        const match = threadProfession(c) && threadProfession(c).affinity === v;
        crewPush(`【${c.name}】分配至${CONVERTERS[v].name}${match ? '（擅长岗位，无 EP/消耗惩罚）' : ''}`, 'good');
      } else { unbindThread(c); crewPush(`【${c.name}】从岗位撤离（消耗恢复）`, ''); }
      // 原生下拉仍持有焦点时延迟重绘；否则立即反映岗位和按钮状态。
      if (container._crewSelectOpen) container._crewSelectNeedsRender = true;
      else renderCrewPanel(container);
    });
    // v4.3.3 反馈②：滚动触底自动翻页。判定用当前筛选后的总条数。
    // v4.3.6b：累积式加载——触底「追加」下一组（旧卡保留），重建后恢复滚动位置（不跳顶）。
    // v4.3.12 反馈②：10s 无操作回缩——与成就面板同款（累积组 10s 无滚动收起回第一页）。
    container.addEventListener('scroll', () => {
      if (crewSubTab !== 'crew') return; // 星际/宗室子页有自己的滚动节拍，不让班组分页劫持
      if (container._crewScrollLock) return;
      // 任何滚动都算「操作」：刷新回缩计时（crewPage=1 时不挂计时器）
      clearTimeout(container._crewIdleTimer);
      if (crewPage > 1) {
        container._crewIdleTimer = setTimeout(() => {
          crewPage = 1; // 收起回第一页
          container._keepScroll = null;
          renderCrewPanel(container);
        }, 10000);
      }
      const total = container._crewTotal || 0;
      if (crewPage * PAGE_SIZE >= total) return; // 已全部展示
      if (container.scrollTop + container.clientHeight >= container.scrollHeight - 20) {
        container._crewScrollLock = true;
        crewPage++; // 追加下一组
        container._keepScroll = container.scrollTop; // 保持视口（累积追加不跳顶）
        renderCrewPanel(container);
        requestAnimationFrame(() => { container._crewScrollLock = false; });
      }
    }, { passive: true });
  }
  container._crewTotal = n; // v4.3.3 反馈②：滚动翻页判定总条数（筛选后）；v4.3.14：含自动填充后的 crewPage 口径
  // v4.3.6b：重建后恢复滚动位置（累积追加时视口不跳）
  // v4.3.7 反馈⑥：fallback 实时捕获——与成就面板同根因（dirty-periodic 周期重建重置 scrollTop，
  // _keepScroll 只在触底追加时写入且读后即清，第二次周期重建即跳顶）。常规重建也捕获实时位置，
  // 周期刷新不再打断浏览；scrollTop=0 时不空耗 rAF。
  const keep = container._keepScroll != null ? container._keepScroll : container.scrollTop;
  container._keepScroll = null;
  if (keep != null && keep > 0) {
    requestAnimationFrame(() => { container.scrollTop = keep; });
  }
  refreshCrewDyn(container, start, pageCultists);
}

// 每秒原地更新动态数值（个人产出），不重建 DOM（v2.6.7 防闪烁纪律）
// v3.2.3 反馈①：索引跟随当前分页切片（原全量前 24 条直读）
// v3.6.3 反馈④：累计贡献已从卡面移除，动态刷新不再维护 c-earned
function refreshCrewDyn(container, start = 0, pageCultists = null, st = S) {
  // v4.6.19：默认参数在模块作用域求值，不能引用函数内的 st（曾写成 `= st.cultists` → 每次调用抛
  // `st is not defined`，shop-unlock 帧系统每秒失败、班组面板不刷新）。改为 null 兜底 + 显式 st 参数。
  const page = pageCultists || st.cultists.slice(0, PAGE_SIZE);
  // v4.2.7 反馈③：班组产出/薪资行已删除（顶栏同口径），此处不再刷新 .crew-sum
  const outEls = container.querySelectorAll('.c-out');
  const salEls = container.querySelectorAll('.c-sal');
  // 卡面逐人显示真实薪资权重，避免领导（5×）与同级在岗线程（2×）看起来相同。
  // 产出行仍按完整产线倍率显示，确保与实际生产口径一致。
  const outLine = threadOutMult();
  for (let i = 0; i < outEls.length && i < page.length; i++) {
    const c = page[i];
    // v4.3.21 反馈⑥：领导卡产出行由 crewCardHtml 模板直出（+X% 全局），
    //   动态刷新只跳产出行；普通线程产出行照刷（同 staffOutputParts 口径）。
    if (c.leader !== true) {
      // v4.3.18 反馈②：与 staffOutputParts 的 one×factor 同式（outMult 口径对齐），显示=实扣
      const out = (c.output || 3) * 0.8 * moodMultFor(c, st) * outLine * threadLevelMult(threadLevel(c)) * threadBindOutputFactor(c); // v4.4.0 P2 心境迁移
      outEls[i].textContent = fmt(out);
    }
    // 个人消耗与 economy.staffSalaryPerSec 的同一权重算法对齐（空闲1 / 上岗2 / 领导5）。
    if (salEls[i]) salEls[i].textContent = fmt(staffSalaryFor(c, st));
  }
}
