// v2.8.6 B2a：政策模块——开放判定/选择/改选/渲染（每轮重选，组内互斥，正负成对）
import { S, save } from '../state.js';
import { fmt, computeCps } from './economy.js';

// 政策名/描述来自静态数据，但 title 属性仍需转义，避免描述里的引号截断标签
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
import {
  POLICY_GROUPS, groupByName, groupPolicyId, selectedPolicy,
  policyOpenGroups, policyLv, nextPolicyInGroup,
  policyDeadKeys, POLICY_KEY_LABEL, // v5.3.1：解锁条件文案整体下线，空态不再展示章节/资产提示
  policyGameDay, policyPickCooldown, // v4.8.12：组间选择间隔 1 游戏年（只做门禁，不展示倒计时）
} from '../data/policies.js';

let toastFn = null;
// v5.0 反馈：手动点击类操作全部静默——保留 setter 供装配层调用，但不再写系统日志。
export function setPolicyLogFn() { }
export function setPolicyToastFn(fn) { toastFn = fn; }

// 选择政策（v2.8.30 ③：KG 链式——选定后本局锁定，层层解锁下一级政策）
export function selectPolicy(groupId, policyId) {
  const g = groupByName(groupId);
  if (!g) return { ok: false, reason: '未知政策组' };
  const p = g.policies.find(x => x.id === policyId);
  if (!p) return { ok: false, reason: '未知政策' };
  const open = policyOpenGroups().find(x => x.id === groupId);
  if (!open) return { ok: false, reason: '政策组未开放' };
  const cur = groupPolicyId(groupId);
  if (cur === policyId) return { ok: false, reason: '已是当前政策' };
  if (cur) return { ok: false, reason: '该组已选定政策——不可改选' };
  // v4.8.12 反馈：组间选择间隔 1 游戏年——避免多组同时开放后开局就全部选完
  const cd = policyPickCooldown();
  if (cd.active) return { ok: false, reason: `距上次政策选择不足 1 游戏年（还需 ${cd.remain} 天）` };
  S.policies = S.policies || {};
  S.policies[groupId] = { id: policyId, lv: 1 };
  S.policyPickDay = policyGameDay(); // 记录本次选择的本局游戏天，作为下一次选择的冷却起点
  save(S);
  if (toastFn) toastFn(`🏛 ${g.name}·${p.name}：${p.desc}`);
  return { ok: true };
}

// 层层解锁下一级政策（组内链推进：集权 → 自治 → 协作）
export function upgradePolicy(groupId) {
  const g = groupByName(groupId);
  if (!g) return { ok: false, reason: '未知政策组' };
  const pid = groupPolicyId(groupId);
  const nxt = nextPolicyInGroup(groupId, pid);
  if (!nxt) return { ok: false, reason: '已达政策链末端' };
  S.policies = S.policies || {};
  S.policies[groupId] = { id: nxt.id, lv: policyLv(groupId) + 1 };
  save(S);
  if (toastFn) toastFn(`🏛 ${g.name} 推进至 ${nxt.name}：${nxt.desc}`);
  return { ok: true };
}

// v3.12.0 反馈④：政策卡对齐升级商店 .shop-grid 体系（name / desc / cost 三段 + 显式状态角标）。
// 状态不再只靠 opacity / 边框颜色暗示，四态各有文字标签，解决「展示区分效果差、模糊不清」。
export function renderPolicyPanel(container) {
  if (!container) return;
  const groups = policyOpenGroups();
  if (groups.length === 0) {
    // v5.3.1（用户 12-13）：政策处不再展示「第 N 章起 · 需…」类解锁提示，空态只留一句玩法说明。
    container.innerHTML = `<div class="religion-desc">周期政策：按当前章节与跨周期资产开放政策槽位，组内互斥单选——让每次游戏周期走向不同。</div>`;
    return;
  }
  // 组间冷却倒计时显示在政策面板最顶部；卡面仍保留「冷却中」角标。
  const pickCd = policyPickCooldown();
  let html = '';
  if (pickCd.active) {
    html += `<div class="policy-cooldown" data-policy-cooldown="${pickCd.remain}">⏳ 政策冷却：还需 <b>${pickCd.remain}</b> 天可选择下一项</div>`;
  }
  const stateBadge = (kind) => {
    const M = {
      on:   ['policy-state-on', '✓ 当前生效'],
      open: ['policy-state-open', '可选用'],
      wait: ['policy-state-lock', '冷却中'],
      lock: ['policy-state-lock', '前置未满足'],
      done: ['policy-state-lock', '本组已选定'],
    };
    const [cls, label] = M[kind];
    return `<span class="policy-state ${cls}">${label}</span>`;
  };
  // v2.9.0：本局还没有的资源（如未触发裂隙时的余烬、深潜未开时的深潜）不再静默挂零——
  //   卡片直接标「未解锁，暂不生效」，省得玩家以为数值面板算错了。
  const deadNote = (p) => {
    const dead = policyDeadKeys(p);
    if (dead.length === 0) return '';
    const names = dead.map(k => POLICY_KEY_LABEL[k] || k).join('、');
    return `<span class="policy-dead" style="color:var(--text-3)">（${names}未解锁）</span>`;
  };
  // v4.6.31 反馈⑤：每个政策组一个专属色（按 POLICY_GROUPS 声明顺序取色板），已选行 / 生效卡同色。
  const hueRgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const POLICY_HUES = ['#3fb950', '#d29922', '#58a6ff', '#bc8cff', '#f778ba', '#39c5cf', '#e3b341', '#7ee787'];
  const groupHue = (gid) => {
    const idx = Math.max(0, POLICY_GROUPS.findIndex(x => x.id === gid));
    return POLICY_HUES[idx % POLICY_HUES.length];
  };
  const card = (g, p, kind) => {
    const hue = kind === 'on' ? groupHue(g.id) : null;
    const hueStyle = hue
      ? `border-color:${hueRgba(hue, 0.45)};background:linear-gradient(90deg,${hueRgba(hue, 0.13)},${hueRgba(hue, 0.03)});border-left:3px solid ${hue};`
      : '';
    const foot = kind === 'on' ? '已选定 · 本周期不可改选'
      : kind === 'done' ? '本组已选定其它政策'
      : kind === 'wait' ? '冷却中'
      : kind === 'lock' ? (p.lockText || '未满足前置')
      : '点击选定（本局锁定）';
    return `<div class="item ${kind === 'on' ? 'policy-on' : kind === 'lock' || kind === 'wait' ? 'cant' : kind === 'done' ? 'policy-done' : ''}" data-policy-group="${g.id}" data-policy="${p.id}" data-tip="${p.name}：${p.desc}" style="cursor:pointer;${hueStyle}">
      <div class="name"><span${hue ? ` style="color:${hue}"` : ''}>${kind === 'on' ? '✓ ' : ''}${p.name}</span><span class="count">${stateBadge(kind)}</span></div>
      <div class="desc">${p.desc}${kind === 'lock' ? '' : deadNote(p)}</div>
      <div class="cost mono policy-foot"${hue ? ` style="color:${hue}"` : ''}>${foot}</div>
    </div>`;
  };
  // 已选政策（v4.6.31 反馈⑤）：无外框总表，每行吃本组专属色；点行在「该行正下方」展开全部候选
  const chosenList = groups.filter(g => groupPolicyId(g.id));
  if (chosenList.length > 0) {
    const rows = chosenList.map((g) => {
      const id = groupPolicyId(g.id);
      const hit = g.policies.find(x => x.id === id) || {};
      const hue = groupHue(g.id);
      const chosenNow = id;
      const cands = g.policies.map(p => card(g, p, chosenNow === p.id ? 'on' : 'done')).join('');
      return `<div class="policy-picked-item" data-policy-item="${g.id}">
        <div class="policy-picked-row" data-policy-fold="${g.id}" title="${escAttr(hit.desc || '')}" style="--pg:${hue};border-color:${hueRgba(hue, 0.3)};background:${hueRgba(hue, 0.07)}">
          <span class="pp-group">${escAttr(g.name)}</span>
          <span class="pp-body"><span class="pp-name" style="color:${hue}">✓ ${escAttr(hit.name || id)}</span><span class="pp-eff">${escAttr(hit.desc || '')}</span></span>
          <span class="pp-state">已锁定</span>
        </div>
        <div data-fold-body="${g.id}" style="display:none"><div class="shop-grid" style="margin:4px 0 8px">${cands}</div></div>
      </div>`;
    }).join('');
    html += `<div class="policy-summary">
      <div class="policy-summary-head">本周期已选定 <b>${chosenList.length}</b> 组<span class="policy-locked-tag">已锁定</span></div>
      <div class="policy-picked-list">${rows}</div>
    </div>`;
  }
  // 当前组：第一个未选且开放的组
  const curGroup = groups.find(g => !groupPolicyId(g.id));
  if (curGroup) {
    // v4.0.9 反馈⑩：待选组标题加 NEW 角标——玩家一眼看出「有新政策可选」，
    // 不再是「玩了一阵子都不知道解锁了新的」；选定后角标自然消失
    html += `<div class="group-title" style="margin-top:10px">${curGroup.name}<span class="policy-new-badge">NEW</span></div><div class="shop-grid">`;
    for (const p of curGroup.policies) {
      const gate = p.unlock ? p.unlock() : true;
      // v4.8.12：冷却中即使前置满足也渲染为「冷却中」，避免看起来可点
      html += card(curGroup, p, gate ? (pickCd.active ? 'wait' : 'open') : 'lock');
    }
    html += `</div>`;
  } else {
    html += `<div style="color:var(--good,#3fb950);font-size:11.5px;margin-top:8px">本周期政策已全部选定 ✓</div>`;
  }
  container.innerHTML = html;
}

export function bindPolicyPanel(container) {
  if (!container || container.dataset.policyBound) return;
  container.dataset.policyBound = '1';
  container.addEventListener('click', (e) => {
    // v4.6.22 反馈③：摘要条上的 chip 直接展开对应组的候选列表
    const jump = e.target.closest('[data-policy-jump]');
    if (jump) {
      const body = container.querySelector(`[data-fold-body="${jump.dataset.policyJump}"]`);
      if (body) {
        body.style.display = '';
        body.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      return;
    }
    // v3.0.3 反馈⑤：折叠条点击展开/收起已选组
    const fold = e.target.closest('[data-policy-fold]');
    if (fold) {
      const body = container.querySelector(`[data-fold-body="${fold.dataset.policyFold}"]`);
      if (body) body.style.display = body.style.display === 'none' ? '' : 'none';
      return;
    }
    const el = e.target.closest('[data-policy-group]');
    if (!el) return;
    const gid = el.dataset.policyGroup;
    const pid = el.dataset.policy;
    const cur = groupPolicyId(gid);
    let r;
    if (el.dataset.up === '1') r = upgradePolicy(gid); // 层层解锁下一级政策
    else if (cur === pid) return;
    else if (cur) r = { ok: false, reason: '该组已选定政策——不可改选' };
    else r = selectPolicy(gid, pid);
    if (!r.ok && toastFn) toastFn(r.reason);
    renderPolicyPanel(container);
  });
}
