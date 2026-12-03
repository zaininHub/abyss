// v4.1.0 异形：组织异形模块（运行层：维持 tick / 显形 / 精进 / 异兽 tab 内分区渲染）。
// 归属：挂在 religions.tickReligion 的编年史节拍之后（在线时间口径，圣所开关/满仓早退不影响维持）；
// 渲染：挂在 frameSystems 的 1s 快刷（与 renderPetGrid 同点），容器 #shape-grid（tab-pets 内）。
// 经济口径：FP 维持为直扣（与「神龛显灵」直加同先例，不经 flowEngine 台账——settleResources 只结算 ep/rp/pt）；
//   维持不计入 spendRes 任务进度（与异兽口粮同口径）。显形/精进为一次性购买，走 spendRes 三连。
import { S, save } from '../state.js';
import { dirty, log, toast } from '../core/runtime.js';
import { fmt, spendRes, buyRes } from './economy.js';
import { FAITH_ORGS } from '../data/faithCampaigns.js';
import {
  SHAPES, SHAPE_BUY_COST, SHAPE_MAX_LV,
  shapeUpgradeCost, shapeUpkeepPerSec, shapeGateOpen, shapesUnlocked, shapeMoodPlan,
} from '../data/shapes.js';

export { shapesUnlocked, shapeMoodPlan }; // 供 main.js（tab 门控）与测试复用

export function ensureShapes(st = S) {
  if (!st.religion || typeof st.religion !== 'object') st.religion = {};
  if (!st.religion.shapes || typeof st.religion.shapes !== 'object') st.religion.shapes = {};
  return st.religion.shapes;
}

// 存活维持：每帧按 0.02×lv FP/s 直扣；FP 不够一帧 → 隐没（效果暂停，不死亡、不删档）；
// FP 恢复够扣时自动显形。只打一次状态切换日志。
export function tickShapes(dt, st = S) {
  const recs = ensureShapes(st);
  for (const def of SHAPES) {
    const rec = recs[def.org];
    if (!rec) continue;
    const upkeep = shapeUpkeepPerSec(rec.lv || 1) * dt;
    if ((st.faith || 0) >= upkeep) {
      st.faith = (st.faith || 0) - upkeep;
      if (rec.dormant) {
        rec.dormant = false;
        log(`${def.icon} 异形【${def.name}】重新显形`, 'good');
        dirty.religion = true;
      }
      dirty.top = true;
    } else if (!rec.dormant) {
      rec.dormant = true;
      log(`${def.icon} 异形【${def.name}】因信仰断供而隐没（效果暂停，FP 恢复后自动显形）`, 'bad');
      dirty.top = true;
      dirty.religion = true;
    }
  }
}

// 规格 3：完成本组织所在战线的斋志残页链补全后才可显形（口径见 data/shapes.js shapeGateOpen）。
export function buyShape(orgId, st = S) {
  const def = SHAPES.find(s => s.org === orgId);
  if (!def) return false;
  const recs = ensureShapes(st);
  if (recs[orgId]) return false; // 已显形
  if (!shapeGateOpen(st, def)) return false; // 组织任务（残页链）未完成
  if ((st.faith || 0) < SHAPE_BUY_COST) return false;
  st.faith -= SHAPE_BUY_COST;
  spendRes('fp', SHAPE_BUY_COST, st);
  buyRes('fp');
  recs[orgId] = { lv: 1, dormant: false };
  log(`${def.icon} 异形【${def.name}】显形——${def.story}`, 'good');
  toast(`${def.icon} 异形【${def.name}】已显形（常驻，维持 ${fmt(shapeUpkeepPerSec(1))} FP/s）`);
  save(st);
  dirty.religion = true;
  return true;
}

export function upgradeShape(orgId, st = S) {
  const def = SHAPES.find(s => s.org === orgId);
  if (!def) return false;
  const recs = ensureShapes(st);
  const rec = recs[orgId];
  if (!rec || (rec.lv || 1) >= SHAPE_MAX_LV) return false;
  const cost = shapeUpgradeCost(rec.lv || 1);
  if ((st.faith || 0) < cost) return false;
  st.faith -= cost;
  spendRes('fp', cost, st);
  buyRes('fp');
  rec.lv = (rec.lv || 1) + 1;
  log(`${def.icon} 异形【${def.name}】精进至 ${rec.lv} 级（维持 ${fmt(shapeUpkeepPerSec(rec.lv))} FP/s）`, 'good');
  save(st);
  dirty.religion = true;
  return true;
}

// ===== 渲染（异兽 tab 内分区，#shape-grid）=====
let _shapeSig = '';

function shapeCard(def, rec, gateOpen, st) {
  const owned = !!rec;
  const lv = rec ? (rec.lv || 1) : 0;
  const org = FAITH_ORGS[def.org];
  const orgTag = org ? `${org.icon} ${org.name}` : def.org;
  if (!owned && !gateOpen) {
    // 规格 3：未解锁前名称「??？」、图标正常显示
    return `<div class="pet-card cant" data-shape-locked="${def.org}">
      <div class="icon">${def.icon}</div><div class="n">???</div>
      <div class="lv" style="color:var(--text-3)">${orgTag} · 常驻</div>
      <div style="font-size:11px;color:var(--text-3);margin-top:2px">完成本战线「斋志 · 残页链」后可显形</div>
    </div>`;
  }
  if (!owned) {
    const afford = (st.faith || 0) >= SHAPE_BUY_COST;
    return `<div class="pet-card" data-shape-avail="${def.org}">
      <div class="icon">${def.icon}</div><div class="n">${def.name}</div>
      <div class="lv" style="color:var(--text-3)">${orgTag} · 常驻 · 维持 ${fmt(shapeUpkeepPerSec(1))} FP/s</div>
      <div style="font-size:11px;color:var(--text-2);margin-top:2px">${def.story}</div>
      <button class="btn${afford ? '' : ' cant'}" data-shape-buy="${def.org}" style="margin-top:6px">显形（${fmt(SHAPE_BUY_COST)} FP）</button>
    </div>`;
  }
  const dorm = rec.dormant
    ? `<div style="font-size:11px;color:var(--warn,#e0a84e);margin-top:2px">💤 隐没（断供）——FP 恢复后自动显形</div>`
    : `<div style="font-size:11px;color:var(--good,#7ec27e);margin-top:2px">显形中 · 效果常驻生效</div>`;
  const maxed = lv >= SHAPE_MAX_LV;
  const upgCost = shapeUpgradeCost(lv);
  const upgBtn = maxed
    ? `<button class="btn cant" disabled style="margin-top:6px">已臻完满（Lv ${SHAPE_MAX_LV}）</button>`
    : `<button class="btn${(st.faith || 0) >= upgCost ? '' : ' cant'}" data-shape-upg="${def.org}" style="margin-top:6px">精进（${fmt(upgCost)} FP）</button>`;
  return `<div class="pet-card${rec.dormant ? ' cant' : ''}" data-shape-owned="${def.org}">
    <div class="icon">${def.icon}</div><div class="n">${def.name} <span style="color:var(--text-3)">Lv ${lv}</span></div>
    <div class="lv" style="color:var(--text-3)">${orgTag} · 常驻 · 维持 ${fmt(shapeUpkeepPerSec(lv))} FP/s</div>
    <div style="font-size:11px;color:var(--text-2);margin-top:2px">${def.story}</div>
    ${dorm}
    ${upgBtn}
  </div>`;
}

export function renderShapeGrid(container, st = S) {
  if (!container) return;
  if (!shapesUnlocked(st)) {
    if (container.childElementCount > 0 || container.innerHTML) { container.innerHTML = ''; _shapeSig = ''; }
    return;
  }
  const chron = st.religion && st.religion.chron;
  const recs = ensureShapes(st);
  const defs = SHAPES.filter(def => {
    const line = chron && chron.lines && chron.lines[def.line];
    return !!(line && line.org === def.org);
  });
  const sig = defs.map(def => {
    const rec = recs[def.org];
    return `${def.org}:${rec ? `${rec.lv || 1}${rec.dormant ? 'd' : ''}` : '-'}:${shapeGateOpen(st, def) ? 1 : 0}`;
  }).join('|');
  if (sig !== _shapeSig || container.childElementCount === 0) {
    _shapeSig = sig;
    let html = `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--purple,#b18cff);letter-spacing:1px;margin:12px 0 4px;border-top:1px solid var(--border);padding-top:8px">异形 · 组织常驻</div>`;
    html += defs.map(def => shapeCard(def, recs[def.org], shapeGateOpen(st, def), st)).join('');
    container.innerHTML = html;
  } else {
    // 可购态原地刷新（纯 class 切换，不动结构）
    for (const b of container.querySelectorAll('[data-shape-buy]')) {
      b.classList.toggle('cant', (st.faith || 0) < SHAPE_BUY_COST);
    }
    for (const b of container.querySelectorAll('[data-shape-upg]')) {
      const org = b.getAttribute('data-shape-upg');
      const rec = recs[org];
      b.classList.toggle('cant', !rec || (st.faith || 0) < shapeUpgradeCost(rec.lv || 1));
    }
  }
}

export function bindShapeGrid(container, st = S) {
  if (!container || container.dataset.shapeBound) return;
  container.dataset.shapeBound = '1';
  container.addEventListener('click', (e) => {
    const buy = e.target.closest('[data-shape-buy]');
    if (buy) { buyShape(buy.getAttribute('data-shape-buy'), st); renderShapeGrid(container, st); return; }
    const upg = e.target.closest('[data-shape-upg]');
    if (upg) { upgradeShape(upg.getAttribute('data-shape-upg'), st); renderShapeGrid(container, st); return; }
  });
}
